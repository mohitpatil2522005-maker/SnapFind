//! Local CLIP IPC surface: status, embedding persistence, cosine search.
//! Inference itself runs in the webview (`src/lib/clip/`); this module is
//! the storage/ranking half (db/local_clip.rs).

use tauri::{AppHandle, State};

use crate::db::DbState;
use crate::db::local_clip::{self, LocalClipMatch, blob_to_vec};
use crate::error::AppError;

/// Registry id of the CLIP model whose vectors we store.
pub const CLIP_MODEL_ID: &str = "clip-vit-base-patch16";

/// Local-CLIP readiness snapshot for the Visual settings card.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalClipStatus {
    /// clip-vit-base-patch16/model.onnx fully downloaded.
    pub model_installed: bool,
    /// Images with a stored local embedding.
    pub indexed: i64,
    /// Live images total.
    pub total: i64,
}

#[tauri::command]
pub async fn local_clip_status(
    app: AppHandle,
    state: State<'_, DbState>,
) -> Result<LocalClipStatus, AppError> {
    let root = crate::commands::models::models_root(&app)?;
    let model_installed = crate::commands::models::spec(CLIP_MODEL_ID)
        .map(|spec| crate::commands::models::status_for(&root, spec).installed)
        .unwrap_or(false);
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let indexed = local_clip::indexed_count(&conn)?;
        let total: i64 = conn.query_row(
            "SELECT COUNT(*) FROM images WHERE is_deleted = 0",
            [],
            |row| row.get(0),
        )?;
        Ok(LocalClipStatus {
            model_installed,
            indexed,
            total,
        })
    })
    .await
    .map_err(|err| AppError::Internal(format!("local_clip_status task failed: {err}")))?
}

/// Persist one computed embedding (raw little-endian f32 bytes from JS).
#[tauri::command]
pub async fn save_local_embedding(
    image_id: String,
    embedding: Vec<u8>,
    content_sha256: String,
    state: State<'_, DbState>,
) -> Result<(), AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let vector = blob_to_vec(&embedding);
        local_clip::save_embedding(&conn, &image_id, CLIP_MODEL_ID, &vector, &content_sha256)
    })
    .await
    .map_err(|err| AppError::Internal(format!("save_local_embedding task failed: {err}")))?
}

/// Rank the local index by cosine similarity to a query embedding.
#[tauri::command]
pub async fn search_local_clip(
    query_embedding: Vec<u8>,
    limit: Option<i64>,
    state: State<'_, DbState>,
) -> Result<Vec<LocalClipMatch>, AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let vector = blob_to_vec(&query_embedding);
        let limit = limit.unwrap_or(50).clamp(1, 200) as usize;
        local_clip::search_by_embedding(&conn, &vector, limit)
    })
    .await
    .map_err(|err| AppError::Internal(format!("search_local_clip task failed: {err}")))?
}

/// Ids of live images that have no local embedding yet (indexing queue).
#[tauri::command]
pub async fn list_unindexed_for_clip(
    state: State<'_, DbState>,
) -> Result<Vec<String>, AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let mut stmt = conn.prepare(
            "SELECT i.id FROM images i \
             LEFT JOIN local_embeddings le ON le.image_id = i.id \
             WHERE i.is_deleted = 0 AND le.image_id IS NULL \
             ORDER BY i.created_at DESC",
        )?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(0))?;
        let mut ids = Vec::new();
        for row in rows {
            ids.push(row?);
        }
        Ok(ids)
    })
    .await
    .map_err(|err| AppError::Internal(format!("list_unindexed_for_clip task failed: {err}")))?
}

/// Delete every local embedding.
#[tauri::command]
pub async fn clear_local_clip_index(
    state: State<'_, DbState>,
) -> Result<i64, AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        local_clip::clear_embeddings(&conn)
    })
    .await
    .map_err(|err| AppError::Internal(format!("clear_local_clip_index task failed: {err}")))?
}
