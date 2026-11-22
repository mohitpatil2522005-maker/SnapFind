//! Commands that reveal app locations in the operating system's file manager.
//!
//! Used by the About settings window ("Open data folder" / "Open log").

use std::path::PathBuf;

use tauri::{AppHandle, Manager};
use tauri_plugin_opener::OpenerExt;

use crate::error::AppError;
use crate::utils::logging;

/// Resolve the app data folder, creating it when missing.
fn app_data_dir(app: &AppHandle) -> Result<PathBuf, AppError> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|err| AppError::Io(format!("could not resolve the app data directory: {err}")))?;
    std::fs::create_dir_all(&dir)
        .map_err(|err| AppError::Io(format!("could not create the app data directory: {err}")))?;
    Ok(dir)
}

/// Open the app data folder (database, models, logs) in the file manager.
#[tauri::command]
pub fn open_data_folder(app: AppHandle) -> Result<(), AppError> {
    let dir = app_data_dir(&app)?;
    app.opener()
        .open_path(dir.to_string_lossy().to_string(), None::<String>)
        .map_err(|err| AppError::Io(format!("could not open the data folder: {err}")))
}

/// Reveal the log file in the file manager.
///
/// When no log file exists yet, the log folder is opened instead.
#[tauri::command]
pub fn open_log(app: AppHandle) -> Result<(), AppError> {
    let dir = app_data_dir(&app)?;
    let log_file = logging::log_path(&dir);
    let opener = app.opener();
    if log_file.exists() {
        opener
            .reveal_item_in_dir(&log_file)
            .map_err(|err| AppError::Io(format!("could not reveal the log file: {err}")))
    } else {
        let logs_dir = dir.join(logging::LOG_DIR_NAME);
        std::fs::create_dir_all(&logs_dir)
            .map_err(|err| AppError::Io(format!("could not create the log folder: {err}")))?;
        opener
            .open_path(logs_dir.to_string_lossy().to_string(), None::<String>)
            .map_err(|err| AppError::Io(format!("could not open the log folder: {err}")))
    }
}

/// The paths the About window shows (data folder and log file).
#[tauri::command]
pub fn get_app_paths(app: AppHandle) -> Result<AppPaths, AppError> {
    let dir = app_data_dir(&app)?;
    Ok(AppPaths {
        data_dir: dir.to_string_lossy().to_string(),
        log_file: logging::log_path(&dir).to_string_lossy().to_string(),
    })
}

/// Locations shown in the About settings window.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppPaths {
    /// Folder that holds the database, the models and the logs.
    pub data_dir: String,
    /// Full path of the log file.
    pub log_file: String,
}
