//! Background embedding worker.
//!
//! Mirrors the OCR worker (`ocr/orchestrator.rs`): a blocking task that claims
//! queued jobs, keeps the SQLite lock only around reads/writes, and always
//! degrades to "do nothing" when the feature is off or the key is missing.

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{AppHandle, Emitter};

use super::client::{self, MAX_INPUTS_PER_REQUEST};
use super::vector::{EmbeddingCache, normalize};
use super::{JinaConfig, load_config};
use crate::db::DbState;
use crate::db::semantic::{
    claim_jobs, counts, mark_failed, reset_processing, set_last_error, upsert_embedding,
};
use crate::db::semantic_models::{EmbeddingJob, EmbeddingKind, EmbeddingProgress};
use crate::utils::hash::sha256_bytes;

pub const EMBEDDING_PROGRESS_EVENT: &str = "embedding-progress";

const TEXT_BATCH: usize = 32;
const IMAGE_BATCH: usize = 6;
/// ~1k tokens: plenty of context for a screenshot, keeps cost predictable.
const MAX_EMBED_CHARS: usize = 4000;
/// Image side for the base64 payload when no thumbnail exists.
const FALLBACK_IMAGE_MAX_DIM: u32 = 448;
const PAUSE_POLL: Duration = Duration::from_millis(300);
/// Politeness delay between batches.
const BATCH_DELAY: Duration = Duration::from_millis(120);

/// Shared worker flags, managed as Tauri state.
#[derive(Debug, Default)]
pub struct EmbeddingControl {
    pub paused: AtomicBool,
    pub running: AtomicBool,
}

impl EmbeddingControl {
    pub fn new() -> Self {
        Self::default()
    }
}

/// Start the worker if it is not already running. Returns `true` when a new
/// worker was spawned.
pub fn start_worker(
    app: &AppHandle,
    db: &DbState,
    cache: &Arc<EmbeddingCache>,
    control: &Arc<EmbeddingControl>,
) -> bool {
    if control.running.swap(true, Ordering::SeqCst) {
        return false;
    }
    {
        let Ok(conn) = db.lock() else {
            control.running.store(false, Ordering::SeqCst);
            return false;
        };
        if let Ok(requeued) = reset_processing(&conn) {
            if requeued > 0 {
                tracing::info!(requeued, "requeued interrupted embedding jobs");
            }
        }
    }

    let app = app.clone();
    let db = db.clone();
    let cache = Arc::clone(cache);
    let control = Arc::clone(control);
    tauri::async_runtime::spawn_blocking(move || run(app, db, cache, control));
    true
}

fn run(app: AppHandle, db: DbState, cache: Arc<EmbeddingCache>, control: Arc<EmbeddingControl>) {
    let config = {
        let Ok(conn) = db.lock() else {
            control.running.store(false, Ordering::SeqCst);
            return;
        };
        load_config(&conn)
    };

    let Some(kinds) = active_kinds(&config) else {
        control.running.store(false, Ordering::SeqCst);
        emit(
            &app,
            EmbeddingProgress {
                status: "disabled".into(),
                kind: "text".into(),
                processed: 0,
                total: 0,
                failed: 0,
            },
        );
        return;
    };

    let total = pending_total(&db, &kinds);
    emit(
        &app,
        EmbeddingProgress {
            status: "started".into(),
            kind: kinds[0].as_str().into(),
            processed: 0,
            total,
            failed: 0,
        },
    );

    let mut processed = 0u32;
    let mut failed = 0u32;
    let mut stop_reason: Option<String> = None;
    let mut paused_emitted = false;

    'outer: loop {
        if control.paused.load(Ordering::SeqCst) {
            if !paused_emitted {
                emit(
                    &app,
                    EmbeddingProgress {
                        status: "paused".into(),
                        kind: kinds[0].as_str().into(),
                        processed,
                        total,
                        failed,
                    },
                );
                paused_emitted = true;
            }
            std::thread::sleep(PAUSE_POLL);
            continue;
        }
        paused_emitted = false;

        let mut did_work = false;

        for kind in &kinds {
            let batch_size = match kind {
                EmbeddingKind::Text => TEXT_BATCH,
                EmbeddingKind::Image => IMAGE_BATCH,
            }
            .min(MAX_INPUTS_PER_REQUEST);

            let jobs = {
                let Ok(mut conn) = db.lock() else {
                    stop_reason = Some("database lock poisoned".into());
                    break 'outer;
                };
                match claim_jobs(&mut conn, *kind, batch_size) {
                    Ok(jobs) => jobs,
                    Err(err) => {
                        stop_reason = Some(format!("could not read the embedding queue: {err}"));
                        break 'outer;
                    }
                }
            };
            if jobs.is_empty() {
                continue;
            }
            did_work = true;

            let outcome = match kind {
                EmbeddingKind::Text => embed_text_batch(&db, &cache, &config, &jobs),
                EmbeddingKind::Image => embed_image_batch(&db, &cache, &config, &jobs),
            };

            match outcome {
                Ok(count) => {
                    processed += count;
                    let _ = record_error(&db, None);
                }
                Err(err) => {
                    failed += jobs.len() as u32;
                    let _ = record_error(&db, Some(&err));
                    emit(
                        &app,
                        EmbeddingProgress {
                            status: "error".into(),
                            kind: kind.as_str().into(),
                            processed,
                            total,
                            failed,
                        },
                    );
                    // A rejected key will fail every batch; stop instead of
                    // burning attempts on the rest of the library.
                    stop_reason = Some(err);
                    break 'outer;
                }
            }

            emit(
                &app,
                EmbeddingProgress {
                    status: "processing".into(),
                    kind: kind.as_str().into(),
                    processed,
                    total,
                    failed,
                },
            );
            std::thread::sleep(BATCH_DELAY);
        }

        if !did_work {
            break;
        }
    }

    if let Some(reason) = &stop_reason {
        tracing::warn!(reason, "embedding worker stopped");
        let _ = record_error(&db, Some(reason));
    }

    control.running.store(false, Ordering::SeqCst);
    emit(
        &app,
        EmbeddingProgress {
            status: if stop_reason.is_some() {
                "error"
            } else {
                "done"
            }
            .into(),
            kind: kinds[0].as_str().into(),
            processed,
            total,
            failed,
        },
    );
    tracing::info!(processed, failed, "embedding queue drained");
}

/// Which channels should be indexed right now. `None` means "nothing to do".
fn active_kinds(config: &JinaConfig) -> Option<Vec<EmbeddingKind>> {
    let mut kinds = Vec::new();
    if config.text_channel_on() {
        kinds.push(EmbeddingKind::Text);
    }
    if config.visual_channel_on() {
        kinds.push(EmbeddingKind::Image);
    }
    if kinds.is_empty() { None } else { Some(kinds) }
}

fn pending_total(db: &DbState, kinds: &[EmbeddingKind]) -> u32 {
    let text = kinds.contains(&EmbeddingKind::Text);
    let image = kinds.contains(&EmbeddingKind::Image);
    db.lock()
        .ok()
        .and_then(|conn| counts(&conn).ok())
        .map(|counts| counts.pending_for(text, image) as u32)
        .unwrap_or(0)
}

fn record_error(db: &DbState, error: Option<&str>) -> Result<(), String> {
    let conn = db
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    set_last_error(&conn, error).map_err(|err| err.to_string())
}

fn embed_text_batch(
    db: &DbState,
    cache: &EmbeddingCache,
    config: &JinaConfig,
    jobs: &[EmbeddingJob],
) -> Result<u32, String> {
    let passages: Vec<String> = jobs
        .iter()
        .map(|job| truncate_chars(job.full_text.trim(), MAX_EMBED_CHARS))
        .collect();

    // Empty passages would embed the model's "blank" vector; skip them.
    let (keep, texts): (Vec<&EmbeddingJob>, Vec<String>) = jobs
        .iter()
        .zip(passages)
        .filter(|(_, text)| !text.is_empty())
        .map(|(job, text)| (job, text))
        .unzip();

    if texts.is_empty() {
        let conn = db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        for job in jobs {
            mark_failed(&conn, &job.image_id, job.kind, "no OCR text to embed")
                .map_err(|err| err.to_string())?;
        }
        return Ok(0);
    }

    let vectors = client::embed_passages(config, &texts).map_err(|err| {
        mark_all_failed(db, jobs, &err.to_string());
        err.user_message()
    })?;

    write_vectors(db, cache, &keep, &texts, vectors, &config.text_model)?;
    // Report the jobs actually written: empty-text jobs were marked failed.
    Ok(texts.len() as u32)
}

fn embed_image_batch(
    db: &DbState,
    cache: &EmbeddingCache,
    config: &JinaConfig,
    jobs: &[EmbeddingJob],
) -> Result<u32, String> {
    let mut keep: Vec<&EmbeddingJob> = Vec::new();
    let mut data_urls: Vec<String> = Vec::new();
    let mut sources: Vec<String> = Vec::new();

    for job in jobs {
        match load_image_data_url(job) {
            Some((data_url, bytes)) => {
                keep.push(job);
                data_urls.push(data_url);
                sources.push(sha256_bytes(&bytes));
            }
            None => {
                if let Ok(conn) = db.lock() {
                    let _ = mark_failed(
                        &conn,
                        &job.image_id,
                        job.kind,
                        "image could not be read or decoded",
                    );
                }
            }
        }
    }

    if data_urls.is_empty() {
        return Ok(0);
    }

    let vectors = client::embed_images(config, &data_urls).map_err(|err| {
        mark_all_failed(db, jobs, &err.to_string());
        err.user_message()
    })?;

    write_vectors(db, cache, &keep, &sources, vectors, &config.omni_model)?;
    // Report the jobs actually written: unreadable images were marked failed.
    Ok(keep.len() as u32)
}

fn write_vectors(
    db: &DbState,
    cache: &EmbeddingCache,
    jobs: &[&EmbeddingJob],
    source_hashes: &[String],
    vectors: Vec<Vec<f32>>,
    model: &str,
) -> Result<(), String> {
    if vectors.len() != jobs.len() || source_hashes.len() != jobs.len() {
        // Never write a partial batch: mark the whole batch retryable instead.
        mark_all_failed(db, jobs, "embedding response count mismatch");
        return Err("embedding response count mismatch".into());
    }

    {
        let conn = db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        for ((job, source_hash), vector) in jobs.iter().zip(source_hashes).zip(vectors) {
            let mut vector = vector;
            if !normalize(&mut vector) {
                mark_failed(&conn, &job.image_id, job.kind, "zero-length embedding")
                    .map_err(|err| err.to_string())?;
                continue;
            }
            upsert_embedding(&conn, &job.image_id, job.kind, model, source_hash, &vector)
                .map_err(|err| err.to_string())?;
        }
    }

    cache.invalidate(EmbeddingKind::Text);
    cache.invalidate(EmbeddingKind::Image);
    Ok(())
}

fn mark_all_failed(db: &DbState, jobs: &[impl std::borrow::Borrow<EmbeddingJob>], error: &str) {
    if let Ok(conn) = db.lock() {
        for job in jobs {
            let job = job.borrow();
            let _ = mark_failed(&conn, &job.image_id, job.kind, error);
        }
    }
}

/// Thumbnail if present, otherwise a downscaled re-encode, otherwise the raw
/// file when the format is not decodable locally.
fn load_image_data_url(job: &EmbeddingJob) -> Option<(String, Vec<u8>)> {
    if let Some(path) = job.thumbnail_path.as_deref() {
        if let Ok(bytes) = std::fs::read(path) {
            if !bytes.is_empty() {
                return Some((client::image_data_url(&bytes, "image/jpeg"), bytes));
            }
        }
    }

    let path = std::path::Path::new(&job.file_path);
    let bytes = std::fs::read(path).ok()?;
    if bytes.is_empty() {
        return None;
    }

    match downscale_to_jpeg(&bytes) {
        Some(jpeg) => Some((client::image_data_url(&jpeg, "image/jpeg"), bytes)),
        None => {
            let path = std::path::Path::new(&job.file_path);
            let mime = crate::utils::mime_type(path);
            if mime == "application/octet-stream" {
                return None;
            }
            Some((client::image_data_url(&bytes, mime), bytes))
        }
    }
}

fn downscale_to_jpeg(bytes: &[u8]) -> Option<Vec<u8>> {
    let image = ::image::load_from_memory(bytes).ok()?;
    let thumb = image.thumbnail(FALLBACK_IMAGE_MAX_DIM, FALLBACK_IMAGE_MAX_DIM);
    let mut out = std::io::Cursor::new(Vec::new());
    let encoder = ::image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 80);
    thumb.to_rgb8().write_with_encoder(encoder).ok()?;
    Some(out.into_inner())
}

fn truncate_chars(value: &str, max_chars: usize) -> String {
    if value.chars().count() <= max_chars {
        return value.to_string();
    }
    value.chars().take(max_chars).collect()
}

fn emit(app: &AppHandle, progress: EmbeddingProgress) {
    if let Err(err) = app.emit(EMBEDDING_PROGRESS_EVENT, &progress) {
        tracing::debug!("embedding-progress emit failed: {err}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn truncation_counts_characters_not_bytes() {
        assert_eq!(truncate_chars("abcdef", 3), "abc");
        assert_eq!(truncate_chars("हिन्दी", 2), "हि");
        assert_eq!(truncate_chars("short", 10), "short");
    }

    #[test]
    fn active_kinds_requires_key_and_toggle() {
        let mut config = JinaConfig {
            api_key: "jina_x".into(),
            ..JinaConfig::default()
        };
        assert!(active_kinds(&config).is_none());

        config.meaning_enabled = true;
        assert_eq!(active_kinds(&config), Some(vec![EmbeddingKind::Text]));

        config.visual_enabled = true;
        assert_eq!(
            active_kinds(&config),
            Some(vec![EmbeddingKind::Text, EmbeddingKind::Image])
        );

        config.meaning_enabled = false;
        assert_eq!(active_kinds(&config), Some(vec![EmbeddingKind::Image]));
    }

    #[test]
    fn downscale_rejects_non_images() {
        assert!(downscale_to_jpeg(b"not an image").is_none());
    }
}
