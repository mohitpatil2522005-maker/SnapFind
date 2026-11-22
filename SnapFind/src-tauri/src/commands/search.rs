//! Tauri commands for the search subsystem.

use tauri::State;

use crate::db::DbState;
use crate::db::search as search_db;
use crate::db::search_models::{FolderInfo, SearchPage, SearchQuery};
use crate::error::AppError;

#[tauri::command]
pub fn search_images(
    query: SearchQuery,
    state: State<'_, DbState>,
) -> Result<SearchPage, AppError> {
    let conn = state.lock()?;
    search_db::search(&conn, &query).map_err(|e| AppError::Database(e.to_string()))
}

#[tauri::command]
pub fn list_search_folders(state: State<'_, DbState>) -> Result<Vec<FolderInfo>, AppError> {
    let conn = state.lock()?;
    search_db::list_folders(&conn).map_err(|e| AppError::Database(e.to_string()))
}

#[tauri::command]
pub fn rebuild_search_index(state: State<'_, DbState>) -> Result<(), AppError> {
    let conn = state.lock()?;
    search_db::rebuild_index(&conn).map_err(|e| AppError::Database(e.to_string()))
}
