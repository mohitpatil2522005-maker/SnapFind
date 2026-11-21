//! Tauri commands for the generic key/value settings table.
//! See `src/tauri/commands.ts` for the typed frontend wrappers.

use std::collections::HashMap;

use tauri::State;

use crate::db::queries::set_setting as persist_setting;
use crate::db::DbState;
use crate::error::AppError;

#[tauri::command]
pub fn get_settings(db: State<'_, DbState>) -> Result<HashMap<String, String>, AppError> {
    let conn = db.lock()?;
    crate::db::queries::get_all_settings(&conn)
}

#[tauri::command]
pub fn set_setting(
    key: String,
    value: String,
    db: State<'_, DbState>,
) -> Result<(), AppError> {
    if key.trim().is_empty() {
        return Err(AppError::InvalidInput("setting key cannot be empty".into()));
    }
    let conn = db.lock()?;
    persist_setting(&conn, &key, &value)
}
