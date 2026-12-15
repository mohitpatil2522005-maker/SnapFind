//! OCR queue orchestration (docs/implementation-plan.md Week 2).
//!
//! The worker claims jobs from `ocr_queue` in priority order, runs them
//! through the platform engine (`on_device.rs`, backed by
//! `tauri-plugin-device-ai-apis`), normalizes results, upserts `ocr_results`
//! (which feeds the FTS5 index via triggers) and emits `ocr-progress` events
//! consumed by `src/hooks/use-ocr.ts`.
//!
//! To avoid memory leaks in platform OCR engines (Windows OCR, Apple Vision,
//! ML Kit) when processing many images, the worker pauses briefly every
//! `ENGINE_RECYCLE_INTERVAL` jobs so the engine can release native resources.

use std::sync::Arc;
use std::sync::atomic::Ordering;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_device_ai_apis::{
    DeviceAiApisExt, ImageSource, OcrOptions, TextRecognitionResult,
};

use crate::capture::CaptureState;
use crate::db::DbState;
use crate::db::models::OcrProgress;
use crate::db::queries::{
    claim_next_job, complete_job, fail_job, get_setting, queue_status, upsert_ocr,
};
use crate::jina::indexer::{EmbeddingControl, start_worker as start_embedding_worker};
use crate::jina::vector::EmbeddingCache;
use crate::ocr::on_device::{normalize_result, platform_engine};
use crate::ocr::{OcrControl, build_record};

/// Give the platform OCR engine a breather every N jobs.
///
/// Windows OCR, Apple Vision, and ML Kit can accumulate native resources
/// while decoding hundreds of images back to back.
const ENGINE_RECYCLE_INTERVAL: u32 = 100;

/// Minimum gap between two `ocr-progress` events.
///
/// The worker emitted one event per job. The frontend refreshes the queue
/// status on every event, so a 900-image library produced ~900 status reads
/// (each one scanning the growing `ocr_queue` table) while the worker was
/// still trying to claim the next job — the main thread spent all its time
/// waiting on the database mutex and the window stopped responding.
const PROGRESS_MIN_INTERVAL: Duration = Duration::from_millis(100);

/// Rate-limits progress events so a large queue cannot flood the webview.
struct ProgressThrottle {
    last: Option<std::time::Instant>,
    interval: Duration,
}

impl ProgressThrottle {
    fn new(interval: Duration) -> Self {
        Self {
            last: None,
            interval,
        }
    }

    /// `true` when an event should be sent now. The first call always sends.
    fn ready(&mut self) -> bool {
        match self.last {
            Some(last) if last.elapsed() < self.interval => false,
            _ => {
                self.last = Some(std::time::Instant::now());
                true
            }
        }
    }
}

pub const OCR_PROGRESS_EVENT: &str = "ocr-progress";

/// Path handed to the platform engine.
///
/// On Android, ML Kit decodes with `BitmapFactory`, which returns null for some
/// HEIC/huge originals. A re-encoded JPEG at up to 1600 px is reliably
/// decodable, much smaller than the original, and still far above the 256 px
/// gallery thumbnail, so on-screen text remains readable. Desktop keeps the
/// original path — no extra decode pass there.
fn ocr_source_path(app: &AppHandle, image_id: &str, file_path: &str) -> String {
    #[cfg(target_os = "android")]
    {
        let dir = match app.path().app_data_dir() {
            Ok(dir) => dir.join("ocr-cache"),
            Err(_) => return file_path.to_string(),
        };
        let dest = dir.join(format!("{image_id}.jpg"));
        if dest.is_file() {
            return dest.to_string_lossy().into_owned();
        }
        let prepared = (|| -> Result<(), Box<dyn std::error::Error>> {
            std::fs::create_dir_all(&dir)?;
            let image = ::image::open(file_path)?;
            image.thumbnail(1600, 1600).save(&dest)?;
            Ok(())
        })();
        match prepared {
            Ok(()) => dest.to_string_lossy().into_owned(),
            Err(err) => {
                tracing::warn!(image_id = %image_id, error = %err, "could not prepare OCR JPEG; using original");
                file_path.to_string()
            }
        }
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, image_id);
        file_path.to_string()
    }
}

/// Spawn the queue worker if it is not already running.
/// Returns `true` when a new worker was started.
///
/// `capture_state` lets completed jobs upgrade watch-origin filename
/// suggestions (see `capture::on_ocr_completed`).
pub fn start_worker(
    app: &AppHandle,
    db: &DbState,
    control: &Arc<OcrControl>,
    capture_state: &CaptureState,
) -> bool {
    if control.running.swap(true, Ordering::SeqCst) {
        return false;
    }
    // Parallel workers: the Indexing stepper (`parallel_workers` setting,
    // clamped 1-8, default 1). Job claiming is serialized by the DB lock,
    // so threads never claim the same job twice.
    let workers = worker_count(db);
    control.active_workers.store(workers, Ordering::SeqCst);
    let app = app.clone();
    let db = db.clone();
    let control = control.clone();
    let capture_state = capture_state.clone();
    for _ in 0..workers {
        let app = app.clone();
        let db = db.clone();
        let control = control.clone();
        let capture_state = capture_state.clone();
        tauri::async_runtime::spawn_blocking(move || {
            run_queue(app, db, control, capture_state);
        });
    }
    true
}

/// Parse the `parallel_workers` setting: missing/invalid → 1 (the historic
/// single-worker behavior), clamped to 1..=8.
fn worker_count_from_setting(raw: Option<&str>) -> usize {
    raw.and_then(|value| value.trim().parse::<usize>().ok())
        .map(|count| count.clamp(1, 8))
        .unwrap_or(1)
}

fn worker_count(db: &DbState) -> usize {
    let raw = db
        .lock()
        .ok()
        .and_then(|conn| get_setting(&conn, "parallel_workers").ok().flatten());
    worker_count_from_setting(raw.as_deref())
}

/// Decrement the active-worker count; the last finisher clears `running`
/// and (on the normal drain path) emits the final progress event.
fn finish_worker(
    app: &AppHandle,
    db: &DbState,
    control: &Arc<OcrControl>,
    processed: u32,
    total: u32,
    emit_done: bool,
) {
    if control.active_workers.fetch_sub(1, Ordering::SeqCst) == 1 {
        control.running.store(false, Ordering::SeqCst);
        if emit_done {
            emit(
                app,
                OcrProgress {
                    status: "done".into(),
                    processed,
                    total,
                    failed: failed_count(db),
                    current_file: None,
                },
            );
            tracing::info!(processed, "OCR queue drained");
        }
    }
}

fn run_queue(app: AppHandle, db: DbState, control: Arc<OcrControl>, capture_state: CaptureState) {
    let mut processed = 0u32;
    let mut emitted_pause = false;
    let mut jobs_since_recycle = 0u32;
    let mut throttle = ProgressThrottle::new(PROGRESS_MIN_INTERVAL);

    let total = {
        let Ok(conn) = db.lock() else {
            finish_worker(&app, &db, &control, 0, 0, false);
            return;
        };
        queue_status(&conn).map(|s| s.pending).unwrap_or(0)
    };

    emit(
        &app,
        OcrProgress {
            status: "started".into(),
            processed: 0,
            total,
            failed: 0,
            current_file: None,
        },
    );

    loop {
        // Periodically recycle the OCR engine to avoid native memory leaks
        // in platform engines (Windows OCR, Apple Vision, ML Kit).
        if jobs_since_recycle >= ENGINE_RECYCLE_INTERVAL {
            tracing::info!("Recycling OCR engine after {jobs_since_recycle} jobs");
            jobs_since_recycle = 0;
            // Force a small delay to allow native resources to be released
            std::thread::sleep(Duration::from_millis(50));
        }

        if control.paused.load(Ordering::SeqCst) {
            if !emitted_pause {
                emit(
                    &app,
                    OcrProgress {
                        status: "paused".into(),
                        processed,
                        total,
                        failed: failed_count(&db),
                        current_file: None,
                    },
                );
                emitted_pause = true;
            }
            std::thread::sleep(Duration::from_millis(300));
            continue;
        }
        emitted_pause = false;

        let languages = languages_from_settings(&db);
        let job = {
            let Ok(mut conn) = db.lock() else { break };
            match claim_next_job(&mut conn, languages.clone()) {
                Ok(job) => job,
                Err(err) => {
                    tracing::error!("failed to claim OCR job: {err}");
                    break;
                }
            }
        };
        let Some(job) = job else { break }; // queue drained

        // Throttle the per-job event. Every event made the frontend read the
        // queue status again, and that read blocked the main thread on the
        // very mutex this worker needs to claim the next job.
        if throttle.ready() {
            emit(
                &app,
                OcrProgress {
                    status: "processing".into(),
                    processed,
                    total,
                    failed: failed_count(&db),
                    current_file: Some(job.file_path.clone()),
                },
            );
        }

        // Record exactly what the engine is being asked to read. When ML Kit
        // returns null on Android the path and file metadata are the difference
        // between "3 failed" and a diagnosable cause (missing file, 0 bytes,
        // unsupported format).
        match std::fs::metadata(&job.file_path) {
            Ok(meta) => tracing::info!(
                image_id = %job.image_id,
                file_path = %job.file_path,
                size = meta.len(),
                "OCR source metadata",
            ),
            Err(err) => tracing::warn!(
                image_id = %job.image_id,
                file_path = %job.file_path,
                error = %err,
                "OCR source is unreadable before engine call",
            ),
        }

        tracing::info!(image_id = %job.image_id, "processing OCR");
        let started = std::time::Instant::now();
        let source = ocr_source_path(&app, &job.image_id, &job.file_path);
        tracing::debug!(image_id = %job.image_id, ocr_source = %source, "using OCR source");
        let result = recognize(&app, &source, &languages);

        // Cloud fallback: only after a local failure, only when the user
        // opted in and configured an endpoint (docs/ocr.md). A cloud
        // failure surfaces the original local error, not the cloud one.
        let (result, engine) = match result {
            Ok(recognized) => (Ok(recognized), platform_engine()),
            Err(local_err) => match cloud_fallback(&app, &source, &languages) {
                Some(Ok(recognized)) => (Ok(recognized), crate::ocr::cloud::CLOUD_ENGINE),
                Some(Err(cloud_err)) => {
                    tracing::warn!(image_id = %job.image_id, "cloud OCR fallback failed: {cloud_err}");
                    (Err(local_err), platform_engine())
                }
                None => (Err(local_err), platform_engine()),
            },
        };

        let record = match result {
            Ok(recognized) => {
                let (full_text, blocks) = normalize_result(&recognized);
                build_record(
                    &job.image_id,
                    engine,
                    full_text,
                    blocks,
                    job.languages.clone(),
                    started.elapsed().as_millis() as i64,
                    None,
                )
            }
            Err(err) => {
                tracing::warn!(image_id = %job.image_id, "OCR failed: {err}");
                build_record(
                    &job.image_id,
                    engine,
                    String::new(),
                    Vec::new(),
                    job.languages.clone(),
                    started.elapsed().as_millis() as i64,
                    Some(err.to_string()),
                )
            }
        };

        let outcome = {
            let Ok(conn) = db.lock() else { break };
            if record.error.is_some() {
                fail_job(
                    &conn,
                    job.queue_id,
                    record.error.as_deref().unwrap_or("unknown"),
                )
            } else {
                let result = upsert_ocr(&conn, &record)
                    .and_then(|_| {
                        // Fresh OCR text changes the semantic vector for this
                        // image, so re-queue it for the embedding worker.
                        crate::db::semantic::enqueue_embedding(
                            &conn,
                            &job.image_id,
                            crate::db::semantic_models::EmbeddingKind::Text,
                        )
                    })
                    .and_then(|_| complete_job(&conn, job.queue_id));
                if result.is_err() {
                    // Leave the job retryable instead of stranding it in
                    // `processing` (the stale-job sweep only fires after 15 min).
                    let _ = fail_job(&conn, job.queue_id, "persist failed");
                }
                result
            }
        };
        match &outcome {
            Ok(()) if record.error.is_none() => {
                processed += 1;
                jobs_since_recycle += 1;
                // Pick up the text embedding job queued above. The embedding
                // worker exits when its queue drains, so nudge it per success.
                let cache = app.state::<Arc<EmbeddingCache>>();
                let embedding_control = app.state::<Arc<EmbeddingControl>>();
                start_embedding_worker(&app, &db, cache.inner(), embedding_control.inner());
                // Watch-origin filename suggestions can now be upgraded from
                // provisional (stem/date) to content-based ones.
                crate::capture::on_ocr_completed(
                    &app,
                    &capture_state,
                    &job.image_id,
                    &record.full_text,
                );
            }
            Ok(()) => {
                jobs_since_recycle += 1;
            }
            Err(err) => tracing::error!("failed to persist OCR result: {err}"),
        }
    }

    finish_worker(&app, &db, &control, processed, total, true);
}

/// Try the opt-in cloud OCR endpoint for one image. `None` when cloud OCR
/// is disabled or unconfigured — the common case, and the default.
fn cloud_fallback(
    app: &AppHandle,
    source: &str,
    languages: &[String],
) -> Option<Result<TextRecognitionResult, String>> {
    use tauri::Manager as _;

    let db = app.state::<DbState>();
    let conn = db.lock().ok()?;
    let config = crate::ocr::cloud::config_from_conn(&conn);
    drop(conn);
    config
        .is_configured()
        .then(|| crate::ocr::cloud::recognize_cloud(source, languages, &config.endpoint))
}

/// Run the platform OCR engine for one prepared source image.
///
/// Android uses the bundled ML Kit plugin (`android_folder::recognize_text_mlkit`):
/// `tauri-plugin-device-ai-apis` failed every job with a generic platform
/// error on device (2026-12-15), so indexing never progressed. All other
/// platforms keep the device-AI APIs path (Windows OCR / Apple Vision).
fn recognize(
    app: &AppHandle,
    source: &str,
    languages: &[String],
) -> Result<TextRecognitionResult, String> {
    #[cfg(target_os = "android")]
    {
        use tauri_plugin_device_ai_apis::{BoundingBox, TextBlock, TextLine};

        let recognized = tauri::async_runtime::block_on(
            crate::android_folder::recognize_text_mlkit(app, source, languages),
        )?;
        return Ok(TextRecognitionResult {
            text: recognized.text,
            blocks: recognized
                .blocks
                .into_iter()
                .map(|b| {
                    let bbox = BoundingBox {
                        x: b.x as f32,
                        y: b.y as f32,
                        width: b.w as f32,
                        height: b.h as f32,
                    };
                    TextBlock {
                        text: b.text.clone(),
                        bounding_box: bbox,
                        lines: vec![TextLine {
                            text: b.text,
                            bounding_box: bbox,
                        }],
                        confidence: b.confidence.map(|c| c as f32),
                    }
                })
                .collect(),
        });
    }
    #[cfg(not(target_os = "android"))]
    {
        // The device-AI plugin has no Linux backend: run the external
        // `tesseract` binary instead (docs/ocr.md). Runtime cfg! keeps the
        // adapter compiled on every platform so CI type-checks it.
        if cfg!(target_os = "linux") {
            return super::on_device::recognize_with_tesseract(source, languages);
        }
        let options = OcrOptions::new().with_languages(languages.to_vec());
        app.device_ai_apis()
            .vision_recognize_text(ImageSource::from_path(source), options)
            .map_err(|err| err.to_string())
    }
}

fn failed_count(db: &DbState) -> u32 {
    db.lock()
        .and_then(|conn| queue_status(&conn))
        .map(|s| s.failed)
        .unwrap_or(0)
}

fn languages_from_settings(db: &DbState) -> Vec<String> {
    let Ok(conn) = db.lock() else {
        return vec!["en".into()];
    };
    let raw = get_setting(&conn, "ocr_languages")
        .ok()
        .flatten()
        .unwrap_or_else(|| "[\"en\"]".into());
    serde_json::from_str::<Vec<String>>(&raw).unwrap_or_else(|_| vec!["en".into()])
}

fn emit(app: &AppHandle, progress: OcrProgress) {
    if let Err(err) = app.emit(OCR_PROGRESS_EVENT, &progress) {
        tracing::debug!("ocr-progress emit failed: {err}");
    }
}

#[cfg(test)]
mod tests {
    use super::worker_count_from_setting;

    #[test]
    fn worker_count_defaults_to_one_and_clamps() {
        assert_eq!(worker_count_from_setting(None), 1);
        assert_eq!(worker_count_from_setting(Some("")), 1);
        assert_eq!(worker_count_from_setting(Some("junk")), 1);
        assert_eq!(worker_count_from_setting(Some("0")), 1);
        assert_eq!(worker_count_from_setting(Some("3")), 3);
        assert_eq!(worker_count_from_setting(Some(" 4 ")), 4);
        assert_eq!(worker_count_from_setting(Some("64")), 8);
    }
}
