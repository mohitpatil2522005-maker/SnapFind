//! Tag IPC surface (docs/database-plan.md tags; db/tags.rs data layer).
//! Thin async wrappers: every command touches the shared connection, so
//! the work runs in `spawn_blocking` off the main thread (AGENTS.md).

use tauri::State;

use crate::db::DbState;
use crate::db::tags::TagInfo;
use crate::error::AppError;

fn device_id(conn: &rusqlite::Connection) -> Result<String, AppError> {
    crate::db::queries::ensure_device(
        conn,
        &crate::capture::device_name(),
        crate::capture::platform_name(),
    )
}

#[tauri::command]
pub async fn list_tags(state: State<'_, DbState>) -> Result<Vec<TagInfo>, AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let device = device_id(&conn)?;
        crate::db::tags::list_tags(&conn, &device)
    })
    .await
    .map_err(|err| AppError::Internal(format!("list_tags task failed: {err}")))?
}

#[tauri::command]
pub async fn create_tag(
    name: String,
    color: Option<String>,
    state: State<'_, DbState>,
) -> Result<TagInfo, AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let device = device_id(&conn)?;
        crate::db::tags::create_tag(&conn, &device, &name, color.as_deref())
    })
    .await
    .map_err(|err| AppError::Internal(format!("create_tag task failed: {err}")))?
}

#[tauri::command]
pub async fn update_tag(
    id: String,
    name: String,
    color: Option<String>,
    state: State<'_, DbState>,
) -> Result<TagInfo, AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let device = device_id(&conn)?;
        crate::db::tags::update_tag(&conn, &device, &id, &name, color.as_deref())
    })
    .await
    .map_err(|err| AppError::Internal(format!("update_tag task failed: {err}")))?
}

#[tauri::command]
pub async fn delete_tag(id: String, state: State<'_, DbState>) -> Result<bool, AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let device = device_id(&conn)?;
        crate::db::tags::delete_tag(&conn, &device, &id)
    })
    .await
    .map_err(|err| AppError::Internal(format!("delete_tag task failed: {err}")))?
}

#[tauri::command]
pub async fn tag_image(
    image_id: String,
    tag_id: String,
    state: State<'_, DbState>,
) -> Result<(), AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        crate::db::tags::tag_image(&conn, &image_id, &tag_id)
    })
    .await
    .map_err(|err| AppError::Internal(format!("tag_image task failed: {err}")))?
}

#[tauri::command]
pub async fn untag_image(
    image_id: String,
    tag_id: String,
    state: State<'_, DbState>,
) -> Result<(), AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        crate::db::tags::untag_image(&conn, &image_id, &tag_id)
    })
    .await
    .map_err(|err| AppError::Internal(format!("untag_image task failed: {err}")))?
}

#[tauri::command]
pub async fn get_image_tags(
    image_id: String,
    state: State<'_, DbState>,
) -> Result<Vec<TagInfo>, AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        crate::db::tags::image_tags(&conn, &image_id)
    })
    .await
    .map_err(|err| AppError::Internal(format!("get_image_tags task failed: {err}")))?
}
