//! Smart-collection IPC surface (db/collections.rs data layer).
//! Thin async wrappers; all work runs in `spawn_blocking` off the main
//! thread because evaluation runs searches (AGENTS.md DB rule).

use tauri::State;

use crate::db::DbState;
use crate::db::collections::{SmartCollectionInfo, SmartQuery};
use crate::error::AppError;

fn device_id(conn: &rusqlite::Connection) -> Result<String, AppError> {
    crate::db::queries::ensure_device(
        conn,
        &crate::capture::device_name(),
        crate::capture::platform_name(),
    )
}

#[tauri::command]
pub async fn list_smart_collections(
    state: State<'_, DbState>,
) -> Result<Vec<SmartCollectionInfo>, AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let device = device_id(&conn)?;
        crate::db::collections::list_collections(&conn, &device)
    })
    .await
    .map_err(|err| AppError::Internal(format!("list_smart_collections task failed: {err}")))?
}

#[tauri::command]
pub async fn create_smart_collection(
    name: String,
    query: SmartQuery,
    state: State<'_, DbState>,
) -> Result<SmartCollectionInfo, AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let device = device_id(&conn)?;
        crate::db::collections::create_collection(&conn, &device, &name, &query)
    })
    .await
    .map_err(|err| AppError::Internal(format!("create_smart_collection task failed: {err}")))?
}

#[tauri::command]
pub async fn update_smart_collection(
    id: String,
    name: String,
    query: SmartQuery,
    state: State<'_, DbState>,
) -> Result<SmartCollectionInfo, AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let device = device_id(&conn)?;
        crate::db::collections::update_collection(&conn, &device, &id, &name, &query)
    })
    .await
    .map_err(|err| AppError::Internal(format!("update_smart_collection task failed: {err}")))?
}

#[tauri::command]
pub async fn delete_smart_collection(
    id: String,
    state: State<'_, DbState>,
) -> Result<bool, AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let device = device_id(&conn)?;
        crate::db::collections::delete_collection(&conn, &device, &id)
    })
    .await
    .map_err(|err| AppError::Internal(format!("delete_smart_collection task failed: {err}")))?
}

#[tauri::command]
pub async fn get_smart_collection_images(
    id: String,
    state: State<'_, DbState>,
) -> Result<Vec<String>, AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let device = device_id(&conn)?;
        crate::db::collections::collection_images(&conn, &device, &id)
    })
    .await
    .map_err(|err| AppError::Internal(format!("get_smart_collection_images task failed: {err}")))?
}
