//! Android library-folder management (main window; Android has no settings
//! window). Imported folders are persisted as JSON in the existing settings
//! table by the frontend; these commands operate on the indexed photos.

use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::android_folder;
use crate::db::DbState;
use crate::db::queries::{get_setting, set_setting, soft_delete_image};
use crate::error::AppError;

/// Settings key holding the JSON array of persisted SAF folders.
const FOLDERS_SETTING: &str = "android_folders";

/// One imported folder as shown in the Android "Folders" sheet.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AndroidFolderInfo {
    pub uri: String,
    pub name: String,
    pub folder: String,
    /// Non-deleted photos currently indexed from this folder.
    pub count: u32,
}

#[derive(Debug, Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredFolder {
    uri: String,
    name: String,
    folder: String,
}

fn read_stored(conn: &rusqlite::Connection) -> Result<Vec<StoredFolder>, AppError> {
    match get_setting(conn, FOLDERS_SETTING)? {
        Some(raw) if !raw.trim().is_empty() => serde_json::from_str(&raw)
            .map_err(|e| AppError::InvalidInput(format!("invalid folder list: {e}"))),
        _ => Ok(Vec::new()),
    }
}

/// List persisted folders with their current photo counts.
#[tauri::command]
pub async fn list_android_folders(
    db: State<'_, DbState>,
) -> Result<Vec<AndroidFolderInfo>, AppError> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let stored = read_stored(&conn)?;
        let mut out = Vec::with_capacity(stored.len());
        for item in stored {
            let count: i64 = conn.query_row(
                "SELECT COUNT(*) FROM images WHERE folder = ?1 AND is_deleted = 0",
                [&item.folder],
                |row| row.get(0),
            )?;
            out.push(AndroidFolderInfo {
                uri: item.uri,
                name: item.name,
                folder: item.folder,
                count: count.max(0) as u32,
            });
        }
        Ok(out)
    })
    .await
    .map_err(|err| AppError::Internal(format!("folder list task failed: {err}")))?
}

/// Persist a newly imported folder (deduped by tree URI) in the settings table.
#[tauri::command]
pub async fn remember_android_folder(
    uri: String,
    name: String,
    folder: String,
    db: State<'_, DbState>,
) -> Result<(), AppError> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let mut stored = read_stored(&conn)?;
        if !stored.iter().any(|item| item.uri == uri) {
            stored.push(StoredFolder { uri, name, folder });
            set_setting(
                &conn,
                FOLDERS_SETTING,
                &serde_json::to_string(&stored).map_err(|e| AppError::Internal(e.to_string()))?,
            )?;
        }
        Ok(())
    })
    .await
    .map_err(|err| AppError::Internal(format!("folder save task failed: {err}")))?
}

/// Drop a folder from the persisted list after removal.
#[tauri::command]
pub async fn forget_android_folder(folder: String, db: State<'_, DbState>) -> Result<(), AppError> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let stored: Vec<StoredFolder> = read_stored(&conn)?
            .into_iter()
            .filter(|item| item.folder != folder)
            .collect();
        set_setting(
            &conn,
            FOLDERS_SETTING,
            &serde_json::to_string(&stored).map_err(|e| AppError::Internal(e.to_string()))?,
        )
    })
    .await
    .map_err(|err| AppError::Internal(format!("folder forget task failed: {err}")))?
}

/// Outcome of removing one imported SAF folder.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemovedFolderReport {
    /// Photos soft-deleted from the library.
    pub removed: u32,
    /// Staged originals deleted from app-private storage.
    pub files_deleted: u32,
    /// Thumbnail files deleted from the cache.
    pub thumbnails_deleted: u32,
}

/// Soft-delete every indexed photo from one folder, delete its staged copies
/// and thumbnails, and release the persisted SAF grant (when a URI is given).
///
/// Only files under `<app_data>/imports/<folder>` are removed: a photo the user
/// imported from elsewhere but labelled with the same folder is never touched.
#[tauri::command]
pub async fn remove_library_folder(
    folder: String,
    uri: Option<String>,
    app: AppHandle,
    db: State<'_, DbState>,
) -> Result<RemovedFolderReport, AppError> {
    let db_inner = db.inner().clone();
    let app_inner = app.clone();
    let folder_inner = folder.clone();
    let report = tauri::async_runtime::spawn_blocking(move || {
        remove_blocking(&app_inner, &db_inner, &folder_inner)
    })
    .await
    .map_err(|err| AppError::Internal(format!("folder removal task failed: {err}")))??;

    if let Some(uri) = uri {
        // Best effort: an already-revoked grant is not an error for the user.
        let _ = android_folder::release_android_folder(app.clone(), uri).await;
    }
    Ok(report)
}

fn remove_blocking(
    app: &AppHandle,
    db: &DbState,
    folder: &str,
) -> Result<RemovedFolderReport, AppError> {
    let rows: Vec<(String, Option<String>, Option<String>)> = {
        let conn = db.lock()?;
        let mut stmt = conn.prepare(
            "SELECT id, file_path, thumbnail_path FROM images \
             WHERE folder = ?1 AND is_deleted = 0",
        )?;
        let found = stmt.query_map([folder], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, Option<String>>(2)?,
            ))
        })?;
        found.collect::<Result<Vec<_>, _>>()?
    };

    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| AppError::Io(e.to_string()))?;
    // The Kotlin plugin stages copies under Android's `filesDir`, i.e.
    // `app_data_dir()/files/imports`. The second path covers builds that staged
    // directly under `app_data_dir()`; checking both keeps upgrades clean.
    let import_roots = [
        data_dir.join("files").join("imports").join(folder),
        data_dir.join("imports").join(folder),
    ];
    let thumb_dir = data_dir.join("thumbnails");

    let mut report = RemovedFolderReport {
        removed: 0,
        files_deleted: 0,
        thumbnails_deleted: 0,
    };

    for (id, file_path, thumbnail_path) in rows {
        // Delete the staged original only when it really lives in this folder's
        // import directory. `starts_with` is component-aware, so a similarly
        // named sibling (`Camera2`) cannot match `Camera`.
        if let Some(path) = file_path {
            let path = std::path::PathBuf::from(path);
            if import_roots.iter().any(|root| path.starts_with(root))
                && path.is_file()
                && std::fs::remove_file(&path).is_ok()
            {
                report.files_deleted += 1;
            }
        }
        if let Some(path) = thumbnail_path {
            let path = std::path::PathBuf::from(path);
            if path.starts_with(&thumb_dir) && path.is_file() && std::fs::remove_file(&path).is_ok()
            {
                report.thumbnails_deleted += 1;
            }
        }

        let conn = db.lock()?;
        soft_delete_image(&conn, &id)?;
        drop(conn);
        report.removed += 1;
    }

    // Best effort: drop the ownership marker and the now-empty staging folder.
    for root in &import_roots {
        let _ = std::fs::remove_file(root.join(".snapfind-tree"));
        let _ = std::fs::remove_dir(root);
    }

    Ok(report)
}

/// Re-scan a persisted SAF tree and index any new photos under `folder_name`.
#[tauri::command]
pub async fn rescan_android_folder(
    uri: String,
    folder_name: String,
    app: AppHandle,
    db: State<'_, DbState>,
) -> Result<crate::db::models::ImportReport, AppError> {
    let copied = android_folder::copy_folder(&app, uri, Some(folder_name.clone()), None, None)
        .await
        .map_err(AppError::Internal)?;
    let db_inner = db.inner().clone();
    let app_inner = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        crate::commands::images::import_paths_with_folder(
            &app_inner,
            &db_inner,
            copied.paths,
            Some(copied.folder),
        )
    })
    .await
    .map_err(|err| AppError::Internal(format!("folder rescan task failed: {err}")))?
}
