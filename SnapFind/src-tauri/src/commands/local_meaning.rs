//! Local EmbeddingGemma IPC surface: status, embedding persistence, cosine
//! search. Inference itself runs in the webview (`src/lib/embeddinggemma/`);
//! this module is the storage/ranking half (db/local_meaning.rs).
//!
//! The query side is wired into the hybrid search: the frontend embeds the
//! search text with the same engine (model-card prefixes applied) and passes
//! the vector in `SearchQuery.query_embedding`, so Rust never needs a model
//! runtime and no OCR text leaves the device.

use tauri::{AppHandle, State};

use crate::db::DbState;
use crate::db::local_meaning::{self, LocalMeaningMatch};
use crate::error::AppError;

/// Registry id of the EmbeddingGemma model whose vectors we store.
pub const MEANING_MODEL_ID: &str = "embeddinggemma-2-text";

/// Local-meaning readiness snapshot for the Meaning settings card.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMeaningStatus {
    /// embeddinggemma-2-text model fully downloaded (all files).
    pub model_installed: bool,
    /// Indexable images with a stored local embedding.
    pub indexed: i64,
    /// Live images that have OCR text (the indexable universe).
    pub total: i64,
}

#[tauri::command]
pub async fn local_meaning_status(
    app: AppHandle,
    state: State<'_, DbState>,
) -> Result<LocalMeaningStatus, AppError> {
    let root = crate::commands::models::models_root(&app)?;
    let model_installed = crate::commands::models::spec(MEANING_MODEL_ID)
        .map(|spec| crate::commands::models::status_for(&root, spec).installed)
        .unwrap_or(false);
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let indexed = local_meaning::indexed_count(&conn)?;
        let total: i64 = conn.query_row(
            "SELECT COUNT(*) FROM images i \
             JOIN ocr_results o ON o.image_id = i.id \
             WHERE i.is_deleted = 0 AND TRIM(o.full_text) != ''",
            [],
            |row| row.get(0),
        )?;
        Ok(LocalMeaningStatus {
            model_installed,
            indexed,
            total,
        })
    })
    .await
    .map_err(|err| AppError::Internal(format!("local_meaning_status task failed: {err}")))?
}

/// Persist one computed embedding (raw little-endian f32 bytes from JS).
#[tauri::command]
pub async fn save_local_meaning_embedding(
    image_id: String,
    embedding: Vec<u8>,
    content_sha256: String,
    state: State<'_, DbState>,
) -> Result<(), AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let vector = local_meaning::blob_to_vec(&embedding);
        local_meaning::save_embedding(&conn, &image_id, MEANING_MODEL_ID, &vector, &content_sha256)
    })
    .await
    .map_err(|err| AppError::Internal(format!("save_local_meaning_embedding task failed: {err}")))?
}

/// Rank the local meaning index by cosine similarity to a query embedding.
#[tauri::command]
pub async fn search_local_meaning(
    query_embedding: Vec<u8>,
    limit: Option<i64>,
    state: State<'_, DbState>,
) -> Result<Vec<LocalMeaningMatch>, AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let vector = local_meaning::blob_to_vec(&query_embedding);
        let limit = limit.unwrap_or(50).clamp(1, 200) as usize;
        local_meaning::search_by_embedding(&conn, &vector, limit)
    })
    .await
    .map_err(|err| AppError::Internal(format!("search_local_meaning task failed: {err}")))?
}

/// Ids of live images with OCR text that have no local embedding yet
/// (the indexing queue). Images without OCR text cannot be embedded and
/// are excluded — they would otherwise be retried forever.
#[tauri::command]
pub async fn list_unindexed_for_meaning(
    state: State<'_, DbState>,
) -> Result<Vec<String>, AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let mut stmt = conn.prepare(
            "SELECT i.id FROM images i \
             JOIN ocr_results o ON o.image_id = i.id \
             LEFT JOIN local_meaning_embeddings lm ON lm.image_id = i.id \
             WHERE i.is_deleted = 0 AND lm.image_id IS NULL \
               AND TRIM(o.full_text) != '' \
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
    .map_err(|err| AppError::Internal(format!("list_unindexed_for_meaning task failed: {err}")))?
}

/// Delete every local meaning embedding (forces a full rebuild).
#[tauri::command]
pub async fn clear_local_meaning_index(state: State<'_, DbState>) -> Result<i64, AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        local_meaning::clear_embeddings(&conn)
    })
    .await
    .map_err(|err| AppError::Internal(format!("clear_local_meaning_index task failed: {err}")))?
}
