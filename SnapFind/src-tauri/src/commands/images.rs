//! Tauri commands for the image library: recursive folder import, file
//! ("upload") import, listing, thumbnail/full-image access, library stats,
//! OCR result retrieval and copying originals out to another folder.
//! See `src/tauri/commands.ts` for the typed frontend wrappers.

use std::collections::{HashMap, HashSet};
use std::ffi::OsStr;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use base64::Engine;
use serde::{Deserialize, Serialize};
use sysinfo::Disks;
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;
use walkdir::WalkDir;

use crate::db::DbState;
use crate::db::models::{
    ImageRecord, ImportReport, IndexProgress, LibraryStats, OcrBlock, OcrRecord,
};
use crate::db::queries::{
    enqueue_ocr, ensure_device, get_image as get_image_q, get_ocr, get_setting, image_id_for_hash,
    insert_image, library_stats, list_images as list_images_q, now_ms, set_thumbnail_path,
    soft_delete_image, update_image_camera_exif, upsert_ocr,
};
use crate::error::AppError;
use crate::ocr::OcrControl;
use crate::utils::exif::{created_at_ms, extract_camera_exif, extract_metadata};
use crate::utils::hash::sha256_file;
use crate::utils::image::{THUMBNAIL_MAX_DIM, generate_thumbnail, probe};
use crate::utils::{
    classify_source, is_importable_file, is_pdf, is_supported_image, mime_type, raw,
};

/// Event emitted with [`IndexProgress`] while a folder import runs.
pub const INDEX_PROGRESS_EVENT: &str = "index-progress";

/// Import every supported image under `path` ("Import folder").
///
/// Async on purpose: Tauri runs sync commands on the main thread, so hashing
/// and thumbnailing a folder of photos froze the whole window (no painting, no
/// progress events, buttons unresponsive) until the last file was done — which
/// reads exactly like "Import folder does nothing". The walk and the per-file
/// work now run on the blocking pool and the UI stays live.
#[tauri::command]
pub async fn import_folder(
    path: String,
    app: AppHandle,
    db: State<'_, DbState>,
) -> Result<ImportReport, AppError> {
    let db = db.inner().clone();
    let app_clone = app.clone();

    // Log the import attempt for debugging
    tracing::info!("Starting folder import: {}", path);

    let result =
        tauri::async_runtime::spawn_blocking(move || import_folder_blocking(&app_clone, &db, path))
            .await;

    match result {
        Ok(report) => {
            tracing::info!("Folder import completed successfully");
            report
        }
        Err(join_err) => {
            // JoinError means the task panicked or was cancelled
            tracing::error!("Folder import task failed: {}", join_err);
            Err(AppError::Internal(format!(
                "import task failed: {join_err}"
            )))
        }
    }
}

fn import_folder_blocking(
    app: &AppHandle,
    db: &DbState,
    path: String,
) -> Result<ImportReport, AppError> {
    let root = PathBuf::from(&path);
    if !root.is_dir() {
        return Err(AppError::InvalidInput(format!("{path} is not a directory")));
    }

    // First pass: enumerate supported image files so the progress events can
    // report accurate totals.
    let mut files: Vec<PathBuf> = Vec::new();
    for entry in WalkDir::new(&root).follow_links(false) {
        match entry {
            Ok(e) => {
                if e.file_type().is_file() && is_importable_file(e.path()) {
                    files.push(e.path().to_path_buf());
                }
            }
            Err(err) => tracing::warn!("failed to walk {path}: {err}"),
        }
    }
    run_import(app, db, files, None)
}

/// Add user-picked files or folders ("upload"). Images are indexed where they
/// already live and never moved or rewritten, so the original file is the
/// source of truth and stays byte-identical.
///
/// Async for the same reason as [`import_folder`]: the hash/thumbnail work must
/// not run on the main thread.
#[tauri::command]
pub async fn import_files(
    paths: Vec<String>,
    folder: Option<String>,
    app: AppHandle,
    db: State<'_, DbState>,
) -> Result<ImportReport, AppError> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || import_files_blocking(&app, &db, paths, folder))
        .await
        .map_err(|err| AppError::Internal(format!("import task failed: {err}")))?
}

fn import_files_blocking(
    app: &AppHandle,
    db: &DbState,
    paths: Vec<String>,
    folder: Option<String>,
) -> Result<ImportReport, AppError> {
    if paths.is_empty() {
        return Err(AppError::InvalidInput("no files were selected".into()));
    }

    let mut files: Vec<PathBuf> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut push = |path: &Path, files: &mut Vec<PathBuf>| {
        let key = path
            .canonicalize()
            .unwrap_or_else(|_| path.to_path_buf())
            .to_string_lossy()
            .into_owned();
        if seen.insert(key) {
            files.push(path.to_path_buf());
        }
    };

    for raw in &paths {
        let path = PathBuf::from(raw);
        if path.is_file() {
            if is_importable_file(&path) {
                push(&path, &mut files);
            }
        } else if path.is_dir() {
            for entry in WalkDir::new(&path)
                .follow_links(false)
                .into_iter()
                .flatten()
            {
                if entry.file_type().is_file() && is_importable_file(entry.path()) {
                    push(entry.path(), &mut files);
                }
            }
        } else {
            tracing::warn!("skipping unreadable selection: {raw}");
        }
    }

    if files.is_empty() {
        return Err(AppError::InvalidInput(
            "none of the selected files are supported images".into(),
        ));
    }
    run_import(app, db, files, folder.as_deref())
}

/// Import already-staged local paths (used by the Android folder re-scan).
/// Exposed so the Android command can share the exact same pipeline as
/// `import_files` without duplicating hashing/thumbnail/OCR logic.
pub fn import_paths_with_folder(
    app: &AppHandle,
    db: &DbState,
    paths: Vec<String>,
    folder: Option<String>,
) -> Result<ImportReport, AppError> {
    import_files_blocking(app, db, paths, folder)
}

/// Minimum gap between two progress events.
///
/// The import used to emit two events per file. A folder with 900 images
/// produced ~1800 IPC messages, each waking the webview and re-rendering the
/// progress strip — the window stopped repainting long before the scan was
/// over. Throttling keeps the strip live without flooding it.
const PROGRESS_MIN_INTERVAL: Duration = Duration::from_millis(100);

/// Rate-limits progress events so a large import cannot flood the webview.
struct ProgressThrottle {
    last: Option<Instant>,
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
                self.last = Some(Instant::now());
                true
            }
        }
    }
}

/// Shared import pipeline: hash/probe/metadata outside the DB lock, then
/// insert + thumbnail + OCR queue under it.
fn run_import(
    app: &AppHandle,
    db: &DbState,
    files: Vec<PathBuf>,
    folder_override: Option<&str>,
) -> Result<ImportReport, AppError> {
    let total = files.len() as u32;
    emit_progress(app, "scanning", 0, total, None);

    let device_id = {
        let conn = db.lock()?;
        ensure_device(
            &conn,
            &crate::capture::device_name(),
            crate::capture::platform_name(),
        )?
    };
    // OneDrive placeholders are indexed name-only (never downloaded) when
    // the Indexing toggle is on; otherwise they are skipped untouched.
    // Excluded paths (settings `excluded_paths`, JSON array) are skipped
    // before any hashing — Workstream B exclusion controls.
    let (index_placeholders, excluded_paths, pdf_languages) = {
        let conn = db.lock()?;
        let placeholders = get_setting(&conn, "one_drive_placeholders_enabled")
            .ok()
            .flatten()
            .map(|value| value == "true")
            .unwrap_or(false);
        let excluded: Vec<PathBuf> = get_setting(&conn, "excluded_paths")
            .ok()
            .flatten()
            .and_then(|raw| serde_json::from_str::<Vec<String>>(&raw).ok())
            .unwrap_or_default()
            .iter()
            .map(|p| {
                PathBuf::from(p)
                    .canonicalize()
                    .unwrap_or_else(|_| PathBuf::from(p))
            })
            .collect();
        let languages: Vec<String> = get_setting(&conn, "ocr_languages")
            .ok()
            .flatten()
            .and_then(|raw| serde_json::from_str::<Vec<String>>(&raw).ok())
            .filter(|list| !list.is_empty())
            .unwrap_or_else(|| vec!["en".to_string()]);
        (placeholders, excluded, languages)
    };
    let thumb_dir = thumbnail_dir(app)?;

    let mut report = ImportReport {
        added: 0,
        duplicates: 0,
        skipped: 0,
        errors: Vec::new(),
    };
    let mut throttle = ProgressThrottle::new(PROGRESS_MIN_INTERVAL);

    for (idx, file) in files.iter().enumerate() {
        let processed = idx as u32 + 1;
        let current = file.to_string_lossy().into_owned();
        if throttle.ready() {
            emit_progress(app, "hashing", processed, total, Some(current.clone()));
        }

        if !excluded_paths.is_empty() {
            let canon = file.canonicalize().unwrap_or_else(|_| file.clone());
            if excluded_paths.iter().any(|ex| canon.starts_with(ex)) {
                report.skipped += 1;
                report
                    .errors
                    .push(format!("{}: excluded by settings", file.display()));
                continue;
            }
        }

        // PDFs index through their text layer, never the OCR queue. Cloud
        // placeholders keep the name-only path below (prepare_record checks
        // placeholder state before any content read).
        if is_pdf(file) && !crate::utils::file_state::is_cloud_placeholder(file) {
            let outcome = prepare_pdf(file, &device_id, folder_override).and_then(|prepared| {
                let conn = db.lock()?;
                persist_prepared_pdf(&conn, prepared, &pdf_languages)
            });
            match outcome {
                Ok(true) => {
                    report.added += 1;
                    if throttle.ready() {
                        emit_progress(app, "thumbnail", processed, total, Some(current));
                    }
                }
                Ok(false) => report.duplicates += 1,
                Err(err) => {
                    tracing::warn!("skipping unreadable PDF {}: {err}", file.display());
                    report.skipped += 1;
                    report.errors.push(format!("{}: {err}", file.display()));
                }
            }
            continue;
        }

        // Hashing/probing run outside the DB lock so a large scan does not
        // block OCR/search writers.
        //
        // A file that cannot be read must NOT abort the whole import. This
        // used to be `?`, which turned one bad file (a GIF the codec could not
        // decode, a truncated download, a mislabelled image) into "This image
        // could not be processed." and discarded every image indexed before
        // it. The file is skipped and the reason is reported instead.
        let (record, is_placeholder) =
            match prepare_record(file, &device_id, folder_override, index_placeholders) {
                Ok(record) => record,
                Err(err) => {
                    tracing::warn!("skipping unreadable image {}: {err}", file.display());
                    report.skipped += 1;
                    report.errors.push(format!("{}: {err}", file.display()));
                    if throttle.ready() {
                        emit_progress(app, "skipped", processed, total, Some(current));
                    }
                    continue;
                }
            };

        // Cloud placeholders stop here: name-only row, no thumbnail, no OCR
        // or embedding queue — reading the bytes would download them.
        if is_placeholder {
            let outcome = {
                let conn = db.lock()?;
                insert_image(&conn, &record)
            };
            match outcome {
                Ok(true) => {
                    report.added += 1;
                    if throttle.ready() {
                        emit_progress(app, "thumbnail", processed, total, Some(current));
                    }
                }
                Ok(false) => report.duplicates += 1,
                Err(err) => {
                    report.skipped += 1;
                    report.errors.push(format!("{}: {err}", file.display()));
                }
            }
            continue;
        }

        // Generate the thumbnail outside the DB lock: decoding a full image
        // into memory while holding the single write mutex blocks the OCR
        // worker and search for every photo, and the retained allocations grow
        // until the process stalls or runs out of memory after hundreds of
        // images. The temp file is keyed by the generated id; the stored id is
        // resolved under the lock below.
        let temp_dest = thumb_dir.join(format!("{}.jpg", record.id));
        let thumb_ok = generate_thumbnail(file, &temp_dest, THUMBNAIL_MAX_DIM).is_ok();

        let outcome = {
            let conn = db.lock()?;
            persist_record(&conn, &record, &thumb_dir, &temp_dest, thumb_ok)
        };
        match outcome {
            Ok(true) => {
                if throttle.ready() {
                    emit_progress(app, "thumbnail", processed, total, Some(current));
                }
                report.added += 1;
            }
            Ok(false) => report.duplicates += 1,
            Err(err) => {
                // The row was not written, so the pre-generated thumbnail is
                // dead weight on disk.
                let _ = std::fs::remove_file(&temp_dest);
                report.skipped += 1;
                report.errors.push(format!("{}: {err}", file.display()));
            }
        }
    }

    emit_progress(app, "done", total, total, None);

    let control = app.state::<Arc<OcrControl>>().inner().clone();
    let capture_state = app.state::<crate::capture::CaptureState>().inner().clone();
    crate::ocr::orchestrator::start_worker(app, db, &control, &capture_state);
    Ok(report)
}

/// Hash/probe/metadata for one file: pure file work, run outside the DB lock.
/// Returns `(record, is_cloud_placeholder)`. Placeholder detection happens
/// before any content read — hashing or probing a OneDrive stub would
/// download the file (docs/plan.md Workstream K).
fn prepare_record(
    file: &Path,
    device_id: &str,
    folder_override: Option<&str>,
    index_placeholders: bool,
) -> Result<(ImageRecord, bool), AppError> {
    // Android SAF copies land under `imports/<folder>/…`; an explicit folder
    // override keeps the gallery name (Camera, WhatsApp, …) instead of the
    // physical parent directory.
    let folder = folder_override.map(str::to_string).or_else(|| {
        file.parent()
            .and_then(|p| p.file_name())
            .map(|n| n.to_string_lossy().into_owned())
    });

    if crate::utils::file_state::is_cloud_placeholder(file) {
        if !index_placeholders {
            return Err(AppError::InvalidInput(
                "online-only (cloud) file skipped; enable 'Include OneDrive \
                 online-only files' in Indexing settings to index it by name \
                 without downloading"
                    .into(),
            ));
        }
        let meta = std::fs::metadata(file)?;
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let metadata = serde_json::json!({
            "placeholder": true,
            "kind": "onedrive_placeholder",
        })
        .to_string();
        return Ok((
            ImageRecord {
                id: Uuid::new_v4().to_string(),
                device_id: device_id.to_string(),
                file_hash: crate::utils::file_state::placeholder_hash(
                    file,
                    meta.len(),
                    modified_ms,
                ),
                file_path: file.to_string_lossy().into_owned(),
                thumbnail_path: None,
                width: 0,
                height: 0,
                mime_type: mime_type(file).to_string(),
                file_size: meta.len() as i64,
                created_at: modified_ms,
                modified_at: now_ms(),
                imported_at: now_ms(),
                source: classify_source(file).to_string(),
                folder,
                metadata: Some(metadata),
                is_deleted: false,
                deleted_at: None,
            },
            true,
        ));
    }

    let id = Uuid::new_v4().to_string();
    let hash = sha256_file(file)?;
    let (width, height, size) = probe(file)?;
    let created_at = created_at_ms(file);
    let metadata = extract_metadata(file);
    let source = classify_source(file);

    Ok((
        ImageRecord {
            id,
            device_id: device_id.to_string(),
            file_hash: hash,
            file_path: file.to_string_lossy().into_owned(),
            thumbnail_path: None,
            width: width as i64,
            height: height as i64,
            mime_type: mime_type(file).to_string(),
            file_size: size as i64,
            created_at,
            modified_at: now_ms(),
            imported_at: now_ms(),
            source: source.to_string(),
            folder,
            metadata: Some(metadata.to_string()),
            is_deleted: false,
            deleted_at: None,
        },
        false,
    ))
}

/// Insert + thumbnail + enqueue, under the caller's DB lock. Returns `true`
/// when the image was inserted, `false` when it was a duplicate.
///
/// `temp_dest` holds a thumbnail that was already generated outside the lock
/// (see [`run_import`]); this function only moves it into place and stores its
/// path, so the lock is never held during full-image decode/encode.
fn persist_record(
    conn: &rusqlite::Connection,
    record: &ImageRecord,
    thumb_dir: &Path,
    temp_dest: &Path,
    thumb_ok: bool,
) -> Result<bool, AppError> {
    if !insert_image(conn, record)? {
        // A duplicate was not inserted: the temp thumbnail is not needed.
        let _ = std::fs::remove_file(temp_dest);
        return Ok(false);
    }
    let file_path = Path::new(&record.file_path);
    let cam_exif = extract_camera_exif(file_path);
    let _ = update_image_camera_exif(conn, &record.id, raw::is_raw_file(file_path), &cam_exif);

    // A resurrected (previously soft-deleted) row keeps its own id, so every
    // follow-up write must use the id the database actually holds.
    let stored_id = image_id_for_hash(conn, &record.device_id, &record.file_hash)?
        .unwrap_or_else(|| record.id.clone());

    let dest = thumb_dir.join(format!("{stored_id}.jpg"));
    // Thumbnail generation is best-effort: the row must stay searchable via
    // OCR even when the thumbnail fails.
    if thumb_ok && temp_dest.exists() {
        // Move the pre-generated thumbnail into place under the stored id.
        // A resurrected row kept a different id than the temp file was keyed
        // by, so rename when they differ.
        if dest != temp_dest {
            let _ = std::fs::rename(temp_dest, &dest);
        }
        set_thumbnail_path(conn, &stored_id, &dest.to_string_lossy())?;
    } else {
        tracing::warn!("thumbnail generation failed for {}", record.file_path);
    }
    // Visual search needs the thumbnail; the worker ignores this job while the
    // visual-search toggle is off.
    crate::db::semantic::enqueue_embedding(
        conn,
        &stored_id,
        crate::db::semantic_models::EmbeddingKind::Image,
    )?;
    enqueue_ocr(conn, &stored_id, 0)?;
    Ok(true)
}

/// A PDF ready to persist: the image row plus its extracted text layer.
#[derive(Clone)]
struct PreparedPdf {
    record: ImageRecord,
    pages: Vec<String>,
    text_extracted: bool,
}

/// Hash + text extraction for one PDF: pure file work, outside the DB lock.
fn prepare_pdf(
    file: &Path,
    device_id: &str,
    folder_override: Option<&str>,
) -> Result<PreparedPdf, AppError> {
    let hash = sha256_file(file)?;
    let extracted = crate::utils::pdf::extract_pdf_text(file)?;
    let size = std::fs::metadata(file)?.len();
    let full_text = extracted.full_text();
    let text_extracted = !full_text.trim().is_empty();
    let metadata = serde_json::json!({
        "pdf": true,
        "pages": extracted.total_pages,
        "textExtracted": text_extracted,
        "placeholder": false,
    })
    .to_string();
    let folder = folder_override.map(str::to_string).or_else(|| {
        file.parent()
            .and_then(|p| p.file_name())
            .map(|n| n.to_string_lossy().into_owned())
    });
    Ok(PreparedPdf {
        record: ImageRecord {
            id: Uuid::new_v4().to_string(),
            device_id: device_id.to_string(),
            file_hash: hash,
            file_path: file.to_string_lossy().into_owned(),
            thumbnail_path: None,
            width: 0,
            height: 0,
            mime_type: "application/pdf".to_string(),
            file_size: size as i64,
            created_at: created_at_ms(file),
            modified_at: now_ms(),
            imported_at: now_ms(),
            source: classify_source(file).to_string(),
            folder,
            metadata: Some(metadata),
            is_deleted: false,
            deleted_at: None,
        },
        pages: extracted.pages,
        text_extracted,
    })
}

/// Insert a prepared PDF and write its text layer as an OCR-equivalent row
/// (engine `pdf_text`). Returns `false` for a live duplicate.
fn persist_prepared_pdf(
    conn: &rusqlite::Connection,
    prepared: PreparedPdf,
    languages: &[String],
) -> Result<bool, AppError> {
    if !insert_image(conn, &prepared.record)? {
        return Ok(false);
    }
    let stored_id =
        image_id_for_hash(conn, &prepared.record.device_id, &prepared.record.file_hash)?
            .unwrap_or_else(|| prepared.record.id.clone());
    if prepared.text_extracted {
        let full_text = prepared
            .pages
            .iter()
            .filter(|page| !page.trim().is_empty())
            .cloned()
            .collect::<Vec<_>>()
            .join("\n\n");
        let blocks: Vec<OcrBlock> = prepared
            .pages
            .iter()
            .filter(|page| !page.trim().is_empty())
            .enumerate()
            .map(|(index, page)| OcrBlock {
                text: page.clone(),
                bbox: [0.0, 0.0, 1.0, 1.0],
                confidence: 1.0,
                language: None,
                reading_order: index as u32,
            })
            .collect();
        upsert_ocr(
            conn,
            &OcrRecord {
                image_id: stored_id,
                engine: "pdf_text".to_string(),
                engine_version: None,
                full_text: full_text.clone(),
                blocks,
                languages: languages.to_vec(),
                processed_at: now_ms(),
                processing_time_ms: 0,
                confidence_avg: 1.0,
                confidence_min: 1.0,
                word_count: full_text.split_whitespace().count() as i64,
                line_count: full_text.lines().count() as i64,
                is_handwriting: false,
                is_structured: false,
                error: None,
            },
        )?;
    }
    Ok(true)
}

/// One file copied out of the library by [`copy_images`].
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopiedFile {
    pub image_id: String,
    pub source_path: String,
    pub destination_path: String,
    /// `true` when the file was renamed because the name was already taken.
    pub renamed: bool,
    /// Safety guard: the original still reports the same size and timestamp.
    pub source_unchanged: bool,
}

/// A photo that could not be copied (or was deliberately skipped).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyIssue {
    pub image_id: String,
    pub source_path: String,
    /// Stable code the UI localizes: `missing_photo`, `missing_source`,
    /// `already_in_destination`, `copy_failed`, `size_mismatch`, `folder_failed`.
    pub reason: String,
    pub detail: Option<String>,
}

/// Result of a copy request. When `requires_confirmation` is set nothing was
/// copied: the UI asks the user, then retries with `allow_system_dirs = true`.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyReport {
    pub destination_dir: String,
    pub requires_confirmation: bool,
    /// `drive_root` or `system_directory` when confirmation is required.
    pub restricted_reason: Option<String>,
    pub copied: Vec<CopiedFile>,
    pub failed: Vec<CopyIssue>,
    pub skipped: Vec<CopyIssue>,
}

/// Copy the selected photos (originals, byte for byte) into `destination`.
///
/// The source files are only ever read: `image.file_path` stays the original,
/// the library row is untouched, and every copy is size-verified afterwards.
#[tauri::command]
pub async fn copy_images(
    ids: Vec<String>,
    destination: String,
    overwrite: bool,
    allow_system_dirs: bool,
    db: State<'_, DbState>,
) -> Result<CopyReport, AppError> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        copy_images_blocking(ids, destination, overwrite, allow_system_dirs, &db)
    })
    .await
    .map_err(|err| AppError::Internal(format!("copy images task failed: {err}")))?
}

fn copy_images_blocking(
    ids: Vec<String>,
    destination: String,
    overwrite: bool,
    allow_system_dirs: bool,
    db: &DbState,
) -> Result<CopyReport, AppError> {
    if ids.is_empty() {
        return Err(AppError::InvalidInput("no photos were selected".into()));
    }
    let dir = prepare_destination(&destination)?;

    let mut report = CopyReport {
        destination_dir: clean_path(&dir),
        requires_confirmation: false,
        restricted_reason: None,
        copied: Vec::new(),
        failed: Vec::new(),
        skipped: Vec::new(),
    };

    if let Some(reason) = restricted_destination(&dir) {
        if !allow_system_dirs {
            report.requires_confirmation = true;
            report.restricted_reason = Some(reason.to_string());
            return Ok(report);
        }
    }

    let rows = read_rows(&db, &ids)?;
    let outcome = copy_rows_into(&dir, rows, overwrite);
    report.copied = outcome.copied;
    report.failed = outcome.failed;
    report.skipped = outcome.skipped;
    Ok(report)
}

/// One folder of copied photos: a single destination folder in [`CopyReport`],
/// one look-alike cluster in [`CopyGroupsReport`].
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyOutcome {
    pub copied: Vec<CopiedFile>,
    pub failed: Vec<CopyIssue>,
    pub skipped: Vec<CopyIssue>,
}

/// A named group of photos to copy into its own sub-folder.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyGroupInput {
    pub name: String,
    pub image_ids: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopiedFolder {
    pub name: String,
    pub path: String,
    pub copied: Vec<CopiedFile>,
    pub failed: Vec<CopyIssue>,
    pub skipped: Vec<CopyIssue>,
}

/// Result of copying look-alike clusters into per-group sub-folders.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CopyGroupsReport {
    pub destination_dir: String,
    pub requires_confirmation: bool,
    pub restricted_reason: Option<String>,
    pub folders: Vec<CopiedFolder>,
}

/// Copy each look-alike group into its own sub-folder of `destination`.
///
/// Same safety rules as [`copy_images`]: originals are only read, names never
/// clobber silently, system destinations need confirmation, and nothing is
/// written before that confirmation arrives.
#[tauri::command]
pub async fn copy_image_groups(
    groups: Vec<CopyGroupInput>,
    destination: String,
    overwrite: bool,
    allow_system_dirs: bool,
    db: State<'_, DbState>,
) -> Result<CopyGroupsReport, AppError> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        copy_image_groups_blocking(groups, destination, overwrite, allow_system_dirs, &db)
    })
    .await
    .map_err(|err| AppError::Internal(format!("copy image groups task failed: {err}")))?
}

fn copy_image_groups_blocking(
    groups: Vec<CopyGroupInput>,
    destination: String,
    overwrite: bool,
    allow_system_dirs: bool,
    db: &DbState,
) -> Result<CopyGroupsReport, AppError> {
    let total: usize = groups.iter().map(|group| group.image_ids.len()).sum();
    if total == 0 {
        return Err(AppError::InvalidInput("no photos were selected".into()));
    }
    let dir = prepare_destination(&destination)?;

    let mut report = CopyGroupsReport {
        destination_dir: clean_path(&dir),
        requires_confirmation: false,
        restricted_reason: None,
        folders: Vec::new(),
    };

    if let Some(reason) = restricted_destination(&dir) {
        if !allow_system_dirs {
            report.requires_confirmation = true;
            report.restricted_reason = Some(reason.to_string());
            return Ok(report);
        }
    }

    let all_ids: Vec<String> = groups
        .iter()
        .flat_map(|group| group.image_ids.iter().cloned())
        .collect();
    let rows = read_rows(&db, &all_ids)?;
    let by_id: HashMap<String, Option<String>> = rows.into_iter().collect();
    let mut used_names: HashSet<String> = HashSet::new();

    for group in groups {
        let name = unique_folder_name(&sanitize_folder_name(&group.name), &mut used_names);
        let folder = dir.join(&name);
        let created = std::fs::create_dir_all(&folder);
        let mut outcome = CopyOutcome::default();
        match created {
            Ok(()) => {
                let group_rows: Vec<(String, Option<String>)> = group
                    .image_ids
                    .iter()
                    .map(|id| (id.clone(), by_id.get(id).cloned().flatten()))
                    .collect();
                outcome = copy_rows_into(&folder, group_rows, overwrite);
            }
            Err(err) => {
                for id in &group.image_ids {
                    let source = by_id.get(id).cloned().flatten().unwrap_or_default();
                    outcome
                        .failed
                        .push(issue(id, "folder_failed", &source, Some(err.to_string())));
                }
            }
        }
        report.folders.push(CopiedFolder {
            name,
            path: clean_path(&folder),
            copied: outcome.copied,
            failed: outcome.failed,
            skipped: outcome.skipped,
        });
    }

    Ok(report)
}

/// Validate the destination folder and return its canonical path.
fn prepare_destination(destination: &str) -> Result<PathBuf, AppError> {
    let requested = PathBuf::from(destination.trim());
    if requested.as_os_str().is_empty() {
        return Err(AppError::InvalidInput("choose a destination folder".into()));
    }
    if !requested.is_dir() {
        return Err(AppError::InvalidInput(format!(
            "{} is not a folder",
            requested.display()
        )));
    }
    requested
        .canonicalize()
        .map_err(|err| AppError::Io(format!("cannot open {}: {err}", requested.display())))
}

/// Look up the original path for every id, under one short DB lock.
fn read_rows(db: &DbState, ids: &[String]) -> Result<Vec<(String, Option<String>)>, AppError> {
    let conn = db.lock()?;
    ids.iter()
        .map(|id| {
            let record = get_image_q(&conn, id)?;
            Ok((id.clone(), record.map(|image| image.file_path)))
        })
        .collect::<Result<Vec<_>, AppError>>()
}

/// Copy every row into `dir`, verifying each copy and never touching the source.
fn copy_rows_into(dir: &Path, rows: Vec<(String, Option<String>)>, overwrite: bool) -> CopyOutcome {
    let mut outcome = CopyOutcome::default();

    for (image_id, file_path) in rows {
        let Some(file_path) = file_path else {
            outcome.failed.push(CopyIssue {
                image_id,
                source_path: String::new(),
                reason: "missing_photo".into(),
                detail: None,
            });
            continue;
        };

        let source = PathBuf::from(&file_path);
        let Some(file_name) = source.file_name().map(OsStr::to_os_string) else {
            outcome.failed.push(issue(
                &image_id,
                "missing_source",
                &file_path,
                Some("the path has no file name".into()),
            ));
            continue;
        };
        let Ok(source_path) = source.canonicalize() else {
            outcome.failed.push(issue(
                &image_id,
                "missing_source",
                &file_path,
                Some("the original file is no longer there".into()),
            ));
            continue;
        };
        if !source_path.is_file() {
            outcome.failed.push(issue(
                &image_id,
                "missing_source",
                &file_path,
                Some("the original file is no longer there".into()),
            ));
            continue;
        }
        if source_path.parent() == Some(dir) {
            outcome
                .skipped
                .push(issue(&image_id, "already_in_destination", &file_path, None));
            continue;
        }

        let before = match std::fs::metadata(&source_path) {
            Ok(meta) => meta,
            Err(err) => {
                outcome.failed.push(issue(
                    &image_id,
                    "missing_source",
                    &file_path,
                    Some(err.to_string()),
                ));
                continue;
            }
        };

        let target = unique_destination_path(dir, &file_name, overwrite);
        let renamed = target.file_name() != Some(file_name.as_os_str());

        match std::fs::copy(&source_path, &target) {
            Ok(bytes) => {
                if bytes != before.len() {
                    let _ = std::fs::remove_file(&target);
                    outcome.failed.push(issue(
                        &image_id,
                        "size_mismatch",
                        &file_path,
                        Some(format!("copied {bytes} of {} bytes", before.len())),
                    ));
                    continue;
                }
                let after = std::fs::metadata(&source_path).ok();
                let source_unchanged = after.as_ref().is_some_and(|meta| {
                    meta.len() == before.len() && meta.modified().ok() == before.modified().ok()
                });
                outcome.copied.push(CopiedFile {
                    image_id,
                    source_path: file_path,
                    destination_path: clean_path(&target),
                    renamed,
                    source_unchanged,
                });
            }
            Err(err) => outcome.failed.push(issue(
                &image_id,
                "copy_failed",
                &file_path,
                Some(err.to_string()),
            )),
        }
    }

    outcome
}

/// Make a user-facing group name safe to use as one folder name.
fn sanitize_folder_name(raw: &str) -> String {
    let mut cleaned = String::with_capacity(raw.len());
    for ch in raw.chars() {
        let blocked =
            matches!(ch, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || ch.is_control();
        cleaned.push(if blocked { ' ' } else { ch });
    }
    let cleaned = cleaned.trim().trim_matches('.').trim();
    let mut cleaned: String = cleaned.chars().take(60).collect();
    if cleaned.is_empty() {
        cleaned = "Photos".to_string();
    }
    // Windows reserves these names for devices.
    const RESERVED: &[&str] = &[
        "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
        "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
    ];
    if RESERVED.contains(&cleaned.to_ascii_lowercase().as_str()) {
        cleaned.push('_');
    }
    cleaned
}

/// Keep folder names unique inside one copy run: `Group 1`, `Group 1 (2)`, …
fn unique_folder_name(name: &str, used: &mut HashSet<String>) -> String {
    if used.insert(name.to_ascii_lowercase()) {
        return name.to_string();
    }
    for index in 2..=999 {
        let candidate = format!("{name} ({index})");
        if used.insert(candidate.to_ascii_lowercase()) {
            return candidate;
        }
    }
    let fallback = format!("{name} ({})", now_ms());
    used.insert(fallback.to_ascii_lowercase());
    fallback
}

fn issue(image_id: &str, reason: &str, source_path: &str, detail: Option<String>) -> CopyIssue {
    CopyIssue {
        image_id: image_id.to_string(),
        source_path: source_path.to_string(),
        reason: reason.to_string(),
        detail,
    }
}

/// Destinations that need an explicit confirmation: filesystem roots (drive
/// roots such as `C:` and `/`) and the top-level system folders of the host OS.
fn restricted_destination(dir: &Path) -> Option<&'static str> {
    if dir.parent().is_none() {
        return Some("drive_root");
    }

    const WINDOWS: &[&str] = &[
        "windows",
        "program files",
        "program files (x86)",
        "programdata",
        "$recycle.bin",
        "system volume information",
        "recovery",
        "perflogs",
    ];
    const UNIX: &[&str] = &[
        "bin", "boot", "dev", "etc", "lib", "proc", "sbin", "sys", "usr", "var", "private",
    ];

    for component in dir.components() {
        let Component::Normal(name) = component else {
            continue;
        };
        let name = name.to_string_lossy().to_ascii_lowercase();
        let blocked = if cfg!(windows) {
            WINDOWS.contains(&name.as_str())
        } else {
            UNIX.contains(&name.as_str())
        };
        if blocked {
            return Some("system_directory");
        }
    }
    None
}

/// Never clobber silently: keep the name, add ` (n)` before the extension.
fn unique_destination_path(dir: &Path, file_name: &OsStr, overwrite: bool) -> PathBuf {
    let first = dir.join(file_name);
    if overwrite || !first.exists() {
        return first;
    }

    let name = Path::new(file_name);
    let stem = name
        .file_stem()
        .map(|part| part.to_string_lossy().into_owned())
        .filter(|part| !part.is_empty())
        .unwrap_or_else(|| "photo".to_string());
    let extension = name
        .extension()
        .map(|part| part.to_string_lossy().into_owned())
        .filter(|part| !part.is_empty());

    for index in 1..=999 {
        let candidate = match &extension {
            Some(extension) => dir.join(format!("{stem} ({index}).{extension}")),
            None => dir.join(format!("{stem} ({index})")),
        };
        if !candidate.exists() {
            return candidate;
        }
    }

    match &extension {
        Some(extension) => dir.join(format!("{stem} ({}).{extension}", now_ms())),
        None => dir.join(format!("{stem} ({})", now_ms())),
    }
}

/// Strip the Windows verbatim prefix (`\\?\C:\...`) from reported paths.
fn clean_path(path: &Path) -> String {
    let text = path.to_string_lossy().into_owned();
    text.strip_prefix(r"\\?\")
        .map(str::to_string)
        .unwrap_or(text)
}

#[tauri::command]
pub fn list_images(
    limit: u32,
    offset: u32,
    db: State<'_, DbState>,
) -> Result<Vec<ImageRecord>, AppError> {
    let conn = db.lock()?;
    list_images_q(&conn, limit, offset)
}

#[tauri::command]
pub fn get_image(id: String, db: State<'_, DbState>) -> Result<Option<ImageRecord>, AppError> {
    let conn = db.lock()?;
    get_image_q(&conn, &id)
}

#[tauri::command]
pub fn delete_image(id: String, db: State<'_, DbState>) -> Result<(), AppError> {
    let conn = db.lock()?;
    soft_delete_image(&conn, &id)
}

#[tauri::command]
pub fn get_stats(db: State<'_, DbState>) -> Result<LibraryStats, AppError> {
    let conn = db.lock()?;
    library_stats(&conn)
}

/// 256px thumbnail for a tile, as a data URL.
///
/// Async on purpose: decoding a 40 MP phone photo to make its thumbnail takes
/// hundreds of milliseconds, and a sync command runs on the main thread — a
/// grid of tiles opening at once used to stutter the whole window. The DB lookup
/// stays on the caller's thread (a short lock), the decode runs on the blocking
/// pool.
#[tauri::command]
pub async fn get_thumbnail(
    id: String,
    app: AppHandle,
    db: State<'_, DbState>,
) -> Result<Option<String>, AppError> {
    let (thumbnail_path, file_path) = {
        let conn = db.lock()?;
        match get_image_q(&conn, &id)? {
            Some(image) => (image.thumbnail_path, image.file_path),
            None => return Ok(None),
        }
    };
    let db = db.inner().clone();

    tauri::async_runtime::spawn_blocking(move || -> Result<Option<String>, AppError> {
        // Decode + thumbnail generation happen outside the writer lock: opening
        // large screenshots is slow and must not block OCR/import.
        let buf: Vec<u8> = match &thumbnail_path {
            Some(path) => match std::fs::read(path) {
                Ok(bytes) if !bytes.is_empty() => bytes,
                // Missing or unreadable thumbnail: generate from the source below.
                _ => generate_thumbnail_buf(&db, &id, &app, &file_path)?,
            },
            None => generate_thumbnail_buf(&db, &id, &app, &file_path)?,
        };
        Ok(Some(data_url("image/jpeg", &buf)))
    })
    .await
    .map_err(|err| AppError::Internal(format!("thumbnail task failed: {err}")))?
}

/// Decode the source image outside the DB lock, re-encode as a 256px JPEG
/// thumbnail, and record its path.
fn generate_thumbnail_buf(
    db: &DbState,
    id: &str,
    app: &AppHandle,
    file_path: &str,
) -> Result<Vec<u8>, AppError> {
    let img = ::image::open(Path::new(file_path))?;
    let thumb = img.thumbnail(THUMBNAIL_MAX_DIM, THUMBNAIL_MAX_DIM);
    let mut buf = Vec::new();
    thumb.write_to(
        &mut std::io::Cursor::new(&mut buf),
        ::image::ImageFormat::Jpeg,
    )?;
    let dir = thumbnail_dir(app)?;
    std::fs::create_dir_all(&dir)?;
    // Defense in depth: never let an id (e.g. restored from a crafted
    // backup) escape the thumbnail directory via path separators.
    if id.contains('/')
        || id.contains('\\')
        || id.contains('\0')
        || id == "."
        || id == ".."
        || id.contains("..")
    {
        return Err(AppError::InvalidInput("invalid image id".into()));
    }
    let dest = dir.join(format!("{id}.jpg"));
    thumb.save(&dest).map_err(AppError::from)?;
    let conn = db.lock()?;
    set_thumbnail_path(&conn, id, &dest.to_string_lossy())?;
    Ok(buf)
}

/// Full-size image as a data URL (detail view; no filesystem capability).
///
/// Async for the same reason as [`get_thumbnail`]: reading and base64-encoding a
/// 20–40 MB screenshot on the main thread froze the viewer while it opened.
#[tauri::command]
pub async fn get_image_data_url(id: String, db: State<'_, DbState>) -> Result<String, AppError> {
    let file_path = {
        let conn = db.lock()?;
        let image =
            get_image_q(&conn, &id)?.ok_or_else(|| AppError::NotFound(format!("image {id}")))?;
        if image.is_deleted {
            return Err(AppError::NotFound(format!("image {id} is deleted")));
        }
        image.file_path
    };

    tauri::async_runtime::spawn_blocking(move || -> Result<String, AppError> {
        let source = Path::new(&file_path);
        let bytes = std::fs::read(source)?;
        Ok(data_url(mime_type(source), &bytes))
    })
    .await
    .map_err(|err| AppError::Internal(format!("image read task failed: {err}")))?
}

#[tauri::command]
pub fn get_ocr_result(
    image_id: String,
    db: State<'_, DbState>,
) -> Result<Option<OcrRecord>, AppError> {
    let conn = db.lock()?;
    get_ocr(&conn, &image_id)
}

#[tauri::command]
pub fn get_thumbnail_cache_stats(
    app: AppHandle,
) -> Result<crate::db::models::CacheStats, AppError> {
    let dir = thumbnail_dir(&app)?;
    Ok(cache_metrics(&dir)?)
}

fn cache_metrics(dir: &Path) -> Result<crate::db::models::CacheStats, AppError> {
    let mut files = 0;
    let mut bytes = 0;
    if !dir.exists() {
        return Ok(crate::db::models::CacheStats { files, bytes });
    }
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        if entry.file_type()?.is_file() {
            files += 1;
            bytes += entry.metadata()?.len();
        }
    }
    Ok(crate::db::models::CacheStats { files, bytes })
}

#[tauri::command]
pub fn clear_thumbnail_cache(app: AppHandle, db: State<'_, DbState>) -> Result<(), AppError> {
    let dir = thumbnail_dir(&app)?;
    clear_cache_dir(&dir)?;
    let conn = db.lock()?;
    conn.execute("UPDATE images SET thumbnail_path = NULL", [])?;
    Ok(())
}

fn clear_cache_dir(dir: &Path) -> Result<(), AppError> {
    if dir.exists() {
        std::fs::remove_dir_all(&dir)?;
    }
    std::fs::create_dir_all(&dir)?;
    Ok(())
}

fn thumbnail_dir(app: &AppHandle) -> Result<PathBuf, AppError> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| AppError::Io(e.to_string()))?
        .join("thumbnails");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

fn emit_progress(
    app: &AppHandle,
    phase: &str,
    processed: u32,
    total: u32,
    current_file: Option<String>,
) {
    let _ = app.emit(
        INDEX_PROGRESS_EVENT,
        &IndexProgress {
            phase: phase.to_string(),
            processed,
            total,
            current_file,
        },
    );
}

fn data_url(mime: &str, bytes: &[u8]) -> String {
    format!(
        "data:{mime};base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    )
}

/// Information about a storage drive.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveInfo {
    /// The drive letter or mount point (e.g., "C:", "E:", "/media/user/USB").
    pub path: String,
    /// Human-readable name (e.g., "Windows (C:)", "USB Drive (E:)").
    pub name: String,
    /// Total space in bytes.
    pub total_space: u64,
    /// Available space in bytes.
    pub available_space: u64,
    /// Whether this is a removable drive (USB, SD card, etc.).
    pub is_removable: bool,
    /// File system type (e.g., "NTFS", "FAT32", "exFAT", "ext4").
    pub file_system: Option<String>,
}

/// List all mounted drives, with extra detail for removable ones.
#[tauri::command]
pub fn list_drives() -> Result<Vec<DriveInfo>, AppError> {
    let mut drives = Vec::new();
    let disks = Disks::new_with_refreshed_list();
    for disk in &disks {
        let path = disk.mount_point().to_string_lossy().to_string();
        let name = disk.name().to_string_lossy().to_string();
        let total_space = disk.total_space();
        let available_space = disk.available_space();
        let is_removable = disk.is_removable();
        let file_system = disk.file_system().to_string_lossy().to_string();
        let file_system = if file_system.is_empty() {
            None
        } else {
            Some(file_system)
        };

        // On Windows, sysinfo returns drive letters like "C:\\", normalize to "C:"
        let display_path = if cfg!(windows) {
            path.trim_end_matches('\\').to_string()
        } else {
            path
        };

        drives.push(DriveInfo {
            path: display_path,
            name,
            total_space,
            available_space,
            is_removable,
            file_system,
        });
    }
    Ok(drives)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cache_metrics_and_clear_are_accurate() {
        let dir = std::env::current_dir()
            .unwrap()
            .join(format!(".snapfind-cache-test-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("one.jpg"), vec![1, 2, 3]).unwrap();
        std::fs::write(dir.join("two.jpg"), vec![4, 5, 6, 7]).unwrap();

        let stats = cache_metrics(&dir).unwrap();
        assert_eq!(stats.files, 2);
        assert_eq!(stats.bytes, 7);

        clear_cache_dir(&dir).unwrap();
        let stats = cache_metrics(&dir).unwrap();
        assert_eq!(stats.files, 0);
        assert_eq!(stats.bytes, 0);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn copy_renames_instead_of_clobbering() {
        let dir = std::env::current_dir()
            .unwrap()
            .join(format!(".snapfind-copy-test-{}", Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("photo.jpg"), b"one").unwrap();

        // Without overwrite the existing file is never replaced.
        let target = unique_destination_path(&dir, OsStr::new("photo.jpg"), false);
        assert_eq!(target, dir.join("photo (1).jpg"));
        assert!(dir.join("photo.jpg").exists());
        assert!(!target.exists());

        // With overwrite the caller explicitly accepts replacing it.
        assert_eq!(
            unique_destination_path(&dir, OsStr::new("photo.jpg"), true),
            dir.join("photo.jpg")
        );

        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn group_folder_names_are_safe_and_unique() {
        assert_eq!(sanitize_folder_name("Group 1"), "Group 1");
        assert_eq!(sanitize_folder_name("Trip/Day: 2025"), "Trip Day  2025");
        assert_eq!(sanitize_folder_name(".."), "Photos");
        assert_eq!(sanitize_folder_name("CON"), "CON_");

        let mut used = HashSet::new();
        assert_eq!(unique_folder_name("Group 1", &mut used), "Group 1");
        assert_eq!(unique_folder_name("group 1", &mut used), "group 1 (2)");
        assert_eq!(unique_folder_name("Group 2", &mut used), "Group 2");
    }

    #[test]
    fn system_destinations_need_confirmation() {
        let root = if cfg!(windows) {
            Path::new("C:\\")
        } else {
            Path::new("/")
        };
        assert_eq!(restricted_destination(root), Some("drive_root"));

        let system = if cfg!(windows) {
            Path::new("C:\\Windows\\System32")
        } else {
            Path::new("/etc/snapfind")
        };
        assert_eq!(restricted_destination(system), Some("system_directory"));

        let user = if cfg!(windows) {
            Path::new("C:\\Users\\me\\Pictures")
        } else {
            Path::new("/home/me/Pictures")
        };
        assert_eq!(restricted_destination(user), None);

        // A system directory name anywhere in the path counts, not only as
        // the first component.
        let nested_system = if cfg!(windows) {
            Path::new("C:\\Users\\me\\Windows\\Pictures")
        } else {
            Path::new("/home/me/etc/Pictures")
        };
        assert_eq!(
            restricted_destination(nested_system),
            Some("system_directory")
        );
    }

    #[test]
    fn pdf_import_indexes_text_layer_and_dedupes() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        crate::db::configure(&conn).unwrap();
        crate::db::migrations::migrate(&conn).unwrap();
        let device = crate::db::queries::ensure_device(&conn, "Test", "windows").unwrap();
        let dir = std::env::temp_dir().join(format!("snapfind-pdf-import-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("invoice.pdf");
        std::fs::write(
            &path,
            crate::utils::pdf::fixture_pdf_bytes(&["Invoice total 42"]),
        )
        .unwrap();

        let prepared = prepare_pdf(&path, &device, None).unwrap();
        assert!(prepared.text_extracted);
        assert!(persist_prepared_pdf(&conn, prepared.clone(), &["en".into()]).unwrap());
        // Second import of the same bytes is a duplicate, not a new row.
        let prepared_again = prepare_pdf(&path, &device, None).unwrap();
        assert!(!persist_prepared_pdf(&conn, prepared_again, &["en".into()]).unwrap());

        let stored: (String, String, String) = conn
            .query_row(
                "SELECT i.mime_type, o.engine, o.full_text FROM images i \
                 JOIN ocr_results o ON o.image_id = i.id",
                [],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .unwrap();
        assert_eq!(stored.0, "application/pdf");
        assert_eq!(stored.1, "pdf_text");
        assert!(stored.2.contains("Invoice total 42"), "got: {}", stored.2);

        // Searchable through the normal FTS path.
        let page = crate::db::search::search(
            &conn,
            &crate::db::search_models::SearchQuery {
                text: "invoice".into(),
                filters: Default::default(),
                mode: crate::db::search_models::SearchMode::All,
                limit: 10,
                cursor: None,
                query_embedding: None,
            },
        )
        .unwrap();
        assert_eq!(page.results.len(), 1);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn windows_verbatim_paths_are_cleaned_for_display() {
        let verbatim = r"\\?\C:\Users\me\photo.jpg";
        assert_eq!(clean_path(Path::new(verbatim)), r"C:\Users\me\photo.jpg");
        assert_eq!(
            clean_path(Path::new("/home/me/photo.jpg")),
            "/home/me/photo.jpg"
        );
    }
}
