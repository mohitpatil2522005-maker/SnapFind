//! Tauri commands for the image library: recursive folder import, listing,
//! thumbnail/full-image access, library stats, and OCR result retrieval.
//! See `src/tauri/commands.ts` for the typed frontend wrappers.

use std::path::{Path, PathBuf};
use std::sync::Arc;

use base64::Engine;
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;
use walkdir::WalkDir;

use crate::db::DbState;
use crate::db::models::{ImageRecord, ImportReport, IndexProgress, LibraryStats, OcrRecord};
use crate::db::queries::{
    enqueue_ocr, ensure_device, get_image as get_image_q, get_ocr, insert_image, library_stats,
    list_images as list_images_q, now_ms, set_thumbnail_path, soft_delete_image,
};
use crate::error::AppError;
use crate::ocr::OcrControl;
use crate::utils::exif::{created_at_ms, extract_metadata};
use crate::utils::hash::sha256_file;
use crate::utils::image::{THUMBNAIL_MAX_DIM, generate_thumbnail, probe};
use crate::utils::{classify_source, is_supported_image, mime_type};

/// Event emitted with [`IndexProgress`] while a folder import runs.
pub const INDEX_PROGRESS_EVENT: &str = "index-progress";

#[tauri::command]
pub fn import_folder(
    path: String,
    app: AppHandle,
    db: State<'_, DbState>,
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
                if e.file_type().is_file() && is_supported_image(e.path()) {
                    files.push(e.path().to_path_buf());
                }
            }
            Err(err) => tracing::warn!("failed to walk {path}: {err}"),
        }
    }
    let total = files.len() as u32;
    emit_progress(&app, "scanning", 0, total, None);

    let device_id = {
        let conn = db.lock()?;
        ensure_device(
            &conn,
            &crate::capture::device_name(),
            crate::capture::platform_name(),
        )?
    };
    let thumb_dir = thumbnail_dir(&app)?;

    let mut report = ImportReport {
        added: 0,
        duplicates: 0,
        skipped: 0,
        errors: Vec::new(),
    };

    for (idx, file) in files.iter().enumerate() {
        let processed = idx as u32 + 1;
        let current = file.to_string_lossy().into_owned();
        emit_progress(&app, "hashing", processed, total, Some(current.clone()));

        // Hashing/probing run outside the DB lock so a large scan does not
        // block OCR/search writers.
        let record = prepare_record(file, &device_id)?;

        let outcome = {
            let conn = db.lock()?;
            persist_record(&conn, file, &record, &thumb_dir)
        };
        match outcome {
            Ok(true) => {
                emit_progress(&app, "thumbnail", processed, total, Some(current));
                report.added += 1;
            }
            Ok(false) => report.duplicates += 1,
            Err(err) => {
                report.skipped += 1;
                report.errors.push(format!("{}: {err}", file.display()));
            }
        }
    }

    emit_progress(&app, "done", total, total, None);

    let control = app.state::<Arc<OcrControl>>().inner().clone();
    let capture_state = app.state::<crate::capture::CaptureState>().inner().clone();
    crate::ocr::orchestrator::start_worker(&app, &db, &control, &capture_state);
    Ok(report)
}

/// Hash/probe/metadata for one file: pure file work, run outside the DB lock.
fn prepare_record(file: &Path, device_id: &str) -> Result<ImageRecord, AppError> {
    let id = Uuid::new_v4().to_string();
    let hash = sha256_file(file)?;
    let (width, height, size) = probe(file)?;
    let created_at = created_at_ms(file);
    let metadata = extract_metadata(file);
    let source = classify_source(file);
    let folder = file
        .parent()
        .and_then(|p| p.file_name())
        .map(|n| n.to_string_lossy().into_owned());

    Ok(ImageRecord {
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
    })
}

/// Insert + thumbnail + enqueue, under the caller's DB lock. Returns `true`
/// when the image was inserted, `false` when it was a duplicate.
fn persist_record(
    conn: &rusqlite::Connection,
    file: &Path,
    record: &ImageRecord,
    thumb_dir: &Path,
) -> Result<bool, AppError> {
    if !insert_image(conn, record)? {
        return Ok(false);
    }

    let dest = thumb_dir.join(format!("{}.jpg", record.id));
    // Thumbnail generation is best-effort: the row must stay searchable via
    // OCR even when the thumbnail fails.
    if generate_thumbnail(file, &dest, THUMBNAIL_MAX_DIM).is_ok() {
        set_thumbnail_path(conn, &record.id, &dest.to_string_lossy())?;
    } else {
        tracing::warn!("thumbnail generation failed for {}", record.file_path);
    }
    // Visual search needs the thumbnail; the worker ignores this job while the
    // visual-search toggle is off.
    crate::db::semantic::enqueue_embedding(
        conn,
        &record.id,
        crate::db::semantic_models::EmbeddingKind::Image,
    )?;
    enqueue_ocr(conn, &record.id, 0)?;
    Ok(true)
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

#[tauri::command]
pub fn get_thumbnail(
    id: String,
    db: State<'_, DbState>,
    app: AppHandle,
) -> Result<Option<String>, AppError> {
    let (thumbnail_path, file_path) = {
        let conn = db.lock()?;
        match get_image_q(&conn, &id)? {
            Some(image) => (image.thumbnail_path, image.file_path),
            None => return Ok(None),
        }
    };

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
    let dest = dir.join(format!("{id}.jpg"));
    thumb.save(&dest).map_err(AppError::from)?;
    let conn = db.lock()?;
    set_thumbnail_path(&conn, id, &dest.to_string_lossy())?;
    Ok(buf)
}

#[tauri::command]
pub fn get_image_data_url(id: String, db: State<'_, DbState>) -> Result<String, AppError> {
    let conn = db.lock()?;
    let image =
        get_image_q(&conn, &id)?.ok_or_else(|| AppError::NotFound(format!("image {id}")))?;
    if image.is_deleted {
        return Err(AppError::NotFound(format!("image {id} is deleted")));
    }
    let source = Path::new(&image.file_path);
    let bytes = std::fs::read(source)?;
    Ok(data_url(mime_type(source), &bytes))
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
}
