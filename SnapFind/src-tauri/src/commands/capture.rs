//! Tauri commands for the smart-capture / filename-suggestion subsystem.
//! See `src/tauri/commands.ts` for the typed frontend wrappers.

use std::path::{Path, PathBuf};

use rusqlite::Connection;
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

use crate::capture::suggest::sanitize_slug;
use crate::capture::{CaptureRequest, CaptureSettings, CaptureState, FILENAME_SUGGESTIONS_EVENT};
use crate::db::DbState;
use crate::db::models::ImageRecord;
use crate::db::queries::{
    enqueue_ocr, ensure_device, get_image, get_setting, insert_image, now_ms, set_setting,
    update_image_path,
};
use crate::error::AppError;
use crate::utils::exif::extract_metadata;
use crate::utils::hash::sha256_file;
use crate::utils::image::probe;
use crate::utils::mime_type;

#[tauri::command]
pub fn get_capture_settings(state: State<'_, CaptureState>) -> Result<CaptureSettings, AppError> {
    Ok(state.settings())
}

pub fn load_settings(state: &CaptureState, conn: &Connection) {
    reload_settings(state, conn);
}

#[tauri::command]
pub fn set_capture_setting(
    key: String,
    value: String,
    state: State<'_, CaptureState>,
    db: State<'_, DbState>,
) -> Result<(), AppError> {
    let conn = db.lock()?;
    validate_setting(&key, &value)?;
    set_setting(&conn, &key, &value)?;
    reload_settings(&state, &conn);
    Ok(())
}

fn validate_setting(key: &str, value: &str) -> Result<(), AppError> {
    match key {
        "capture_enabled" | "watch_enabled" | "smart_capture_enabled" | "watch_recursive" => {
            value
                .parse::<bool>()
                .map_err(|_| AppError::InvalidInput(format!("{key} expects a boolean")))?;
        }
        "hotkey" => {
            if value.trim().is_empty() {
                return Err(AppError::InvalidInput("hotkey cannot be empty".into()));
            }
        }
        "watched_folders" => {
            serde_json::from_str::<Vec<String>>(value).map_err(|_| {
                AppError::InvalidInput("watched_folders expects a JSON array of paths".into())
            })?;
        }
        "excluded_paths" => {
            serde_json::from_str::<Vec<String>>(value).map_err(|_| {
                AppError::InvalidInput("excluded_paths expects a JSON array of paths".into())
            })?;
        }
        "max_suggestions" => {
            value
                .parse::<u32>()
                .map_err(|_| AppError::InvalidInput("max_suggestions expects a number".into()))?;
        }
        _ => {
            return Err(AppError::InvalidInput(format!(
                "unknown capture setting: {key}"
            )));
        }
    }
    Ok(())
}

/// Rebuild the in-memory settings cache from the settings table, falling back
/// to per-key defaults when a key has never been written.
fn reload_settings(state: &CaptureState, conn: &Connection) {
    let mut s = CaptureSettings::default();
    if let Some(v) = get_setting(conn, "capture_enabled").ok().flatten() {
        s.enabled = v.parse().unwrap_or(true);
    }
    if let Some(v) = get_setting(conn, "watch_enabled").ok().flatten() {
        s.watch_enabled = v.parse().unwrap_or(true);
    }
    if let Some(v) = get_setting(conn, "smart_capture_enabled").ok().flatten() {
        s.smart_capture_enabled = v.parse().unwrap_or(true);
    }
    if let Some(v) = get_setting(conn, "hotkey").ok().flatten() {
        if !v.trim().is_empty() {
            s.hotkey = v;
        }
    }
    if let Some(v) = get_setting(conn, "watched_folders").ok().flatten() {
        if let Ok(folders) = serde_json::from_str::<Vec<String>>(&v) {
            s.watched_folders = folders;
        }
    }
    if let Some(v) = get_setting(conn, "watch_recursive").ok().flatten() {
        s.watch_recursive = v.parse().unwrap_or(false);
    }
    if let Some(v) = get_setting(conn, "excluded_paths").ok().flatten() {
        if let Ok(paths) = serde_json::from_str::<Vec<String>>(&v) {
            s.excluded_paths = paths;
        }
    }
    if let Some(v) = get_setting(conn, "max_suggestions").ok().flatten() {
        if let Ok(n) = v.parse::<u32>() {
            s.max_suggestions = n.clamp(1, 5);
        }
    }
    state.replace_settings(s);
}

#[tauri::command]
pub fn list_watched_folders(state: State<'_, CaptureState>) -> Result<Vec<String>, AppError> {
    Ok(state.settings().watched_folders)
}

#[tauri::command]
pub fn add_watched_folder(
    path: String,
    state: State<'_, CaptureState>,
    db: State<'_, DbState>,
) -> Result<(), AppError> {
    let trimmed = path.trim().to_string();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput("folder path cannot be empty".into()));
    }
    let conn = db.lock()?;
    let mut settings = state.settings();
    if !settings.watched_folders.contains(&trimmed) {
        settings.watched_folders.push(trimmed);
    }
    state.replace_settings(settings.clone());
    set_setting(
        &conn,
        "watched_folders",
        &serde_json::to_string(&settings.watched_folders)?,
    )?;
    Ok(())
}

#[tauri::command]
pub fn remove_watched_folder(
    path: String,
    state: State<'_, CaptureState>,
    db: State<'_, DbState>,
) -> Result<(), AppError> {
    let conn = db.lock()?;
    let mut settings = state.settings();
    settings.watched_folders.retain(|p| p != &path);
    state.replace_settings(settings.clone());
    set_setting(
        &conn,
        "watched_folders",
        &serde_json::to_string(&settings.watched_folders)?,
    )?;
    Ok(())
}

#[tauri::command]
#[cfg(not(target_os = "android"))]
pub fn capture_screen_now(
    app: AppHandle,
    db: State<'_, DbState>,
    state: State<'_, CaptureState>,
) -> Result<CaptureRequest, AppError> {
    let request = crate::capture::smart::capture_now(&app, &db, &state)?;
    app.emit(FILENAME_SUGGESTIONS_EVENT, &request)
        .map_err(|e| AppError::Internal(e.to_string()))?;
    Ok(request)
}

#[tauri::command]
pub fn save_captured_screenshot(
    id: String,
    name: String,
    app: AppHandle,
    state: State<'_, CaptureState>,
    db: State<'_, DbState>,
) -> Result<ImageRecord, AppError> {
    let pending = state
        .take_pending(&id)
        .ok_or_else(|| AppError::NotFound(format!("pending capture {id}")))?;

    let dest_dir = final_images_dir(&app)?;
    let safe_name = sanitize_slug(&name);
    let dest = unique_path(dest_dir.join(format!("{safe_name}.png")));
    move_file(&pending.temp_path, &dest)?;

    let conn = db.lock()?;
    let device_id = ensure_device(
        &conn,
        &crate::capture::device_name(),
        crate::capture::platform_name(),
    )?;
    let image_id = Uuid::new_v4().to_string();
    let hash = sha256_file(&dest)?;
    let (_, _, size) = probe(&dest)?;
    let created = if pending.created_at > 0 {
        pending.created_at
    } else {
        now_ms()
    };
    let metadata = extract_metadata(&dest);

    let mut record = ImageRecord {
        id: image_id.clone(),
        device_id,
        file_hash: hash,
        file_path: dest.to_string_lossy().into_owned(),
        thumbnail_path: None,
        width: pending.width as i64,
        height: pending.height as i64,
        mime_type: mime_type(&dest).to_string(),
        file_size: size as i64,
        created_at: created,
        modified_at: now_ms(),
        imported_at: now_ms(),
        source: pending.source.clone(),
        folder: Some("SnapFind".into()),
        metadata: Some(metadata.to_string()),
        is_deleted: false,
        deleted_at: None,
    };
    let added = insert_image(&conn, &record)?;
    if !added {
        // Duplicate of an existing device + hash: drop the moved file so it
        // is not orphaned, and return the saved record.
        let _ = std::fs::remove_file(&dest);
        state.dismiss(&id);
        return Ok(record);
    }
    // The hash may have resolved onto a soft-deleted row, which keeps its own
    // id; the queue rows must point at the id the database holds.
    let stored_id =
        crate::db::queries::image_id_for_hash(&conn, &record.device_id, &record.file_hash)?
            .unwrap_or_else(|| image_id.clone());
    if stored_id != record.id {
        record.id = stored_id.clone();
    }
    crate::db::semantic::enqueue_embedding(
        &conn,
        &stored_id,
        crate::db::semantic_models::EmbeddingKind::Image,
    )?;
    enqueue_ocr(&conn, &stored_id, 10)?;

    state.dismiss(&id);
    Ok(record)
}

#[tauri::command]
pub fn discard_captured(id: String, state: State<'_, CaptureState>) -> Result<(), AppError> {
    if let Some(pending) = state.take_pending(&id) {
        if pending.temp_path.exists() {
            std::fs::remove_file(&pending.temp_path)
                .map_err(|e| AppError::Io(format!("failed to delete temp capture: {e}")))?;
        }
    }
    state.dismiss(&id);
    Ok(())
}

#[tauri::command]
pub fn apply_filename_suggestion(
    id: String,
    name: String,
    state: State<'_, CaptureState>,
    db: State<'_, DbState>,
) -> Result<ImageRecord, AppError> {
    let conn = db.lock()?;
    let record = get_image(&conn, &id)?.ok_or_else(|| AppError::NotFound(format!("image {id}")))?;
    if record.is_deleted {
        return Err(AppError::NotFound(format!("image {id} is deleted")));
    }

    let old = PathBuf::from(&record.file_path);
    let Some(parent) = old.parent() else {
        return Err(AppError::InvalidInput(format!(
            "image has no parent directory: {}",
            record.file_path
        )));
    };
    let ext = old
        .extension()
        .map(|e| e.to_string_lossy().into_owned())
        .unwrap_or_default();
    let stem = sanitize_slug(&name);
    let mut new_name = if ext.is_empty() {
        stem.clone()
    } else {
        format!("{stem}.{ext}")
    };
    let mut new_path = parent.join(&new_name);

    if new_path == old {
        return Ok(record);
    }

    let mut counter = 2;
    while new_path.exists() {
        new_name = if ext.is_empty() {
            format!("{stem}-{counter}")
        } else {
            format!("{stem}-{counter}.{ext}")
        };
        new_path = parent.join(&new_name);
        counter += 1;
    }

    std::fs::rename(&old, &new_path)?;
    update_image_path(&conn, &id, &new_path.to_string_lossy())?;
    // Rename is terminal: drop any pending analysis so no late
    // `filename-suggestions` update resurrects the toast.
    state.dismiss(&id);
    get_image(&conn, &id)?.ok_or_else(|| AppError::NotFound(format!("image {id}")))
}

#[tauri::command]
pub fn dismiss_suggestion(id: String, state: State<'_, CaptureState>) -> Result<(), AppError> {
    state.dismiss(&id);
    Ok(())
}

/// Where smart captures are saved: `<Pictures>/SnapFind` (falling back to the
/// app data dir when the platform has no Pictures directory).
fn final_images_dir(app: &AppHandle) -> Result<PathBuf, AppError> {
    let base = app
        .path()
        .picture_dir()
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| AppError::Io(e.to_string()))?;
    let dir = base.join("SnapFind");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

/// If `path` exists, return `path` with a `-2`, `-3`, … suffix before the
/// extension.
fn unique_path(path: PathBuf) -> PathBuf {
    if !path.exists() {
        return path;
    }
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().into_owned())
        .unwrap_or_default();
    let parent = path.parent().map(|p| p.to_path_buf()).unwrap_or_default();
    let mut counter = 2;
    loop {
        let name = if ext.is_empty() {
            format!("{stem}-{counter}")
        } else {
            format!("{stem}-{counter}.{ext}")
        };
        let candidate = parent.join(name);
        if !candidate.exists() {
            return candidate;
        }
        counter += 1;
    }
}

/// Move a temp file to its final location, falling back to copy+delete when
/// the filesystem refuses a rename (e.g. cross-device moves on Windows).
fn move_file(from: &Path, to: &Path) -> Result<(), AppError> {
    match std::fs::rename(from, to) {
        Ok(()) => Ok(()),
        Err(_) => {
            std::fs::copy(from, to)?;
            std::fs::remove_file(from)?;
            Ok(())
        }
    }
}
