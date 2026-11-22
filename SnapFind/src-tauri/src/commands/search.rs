//! Tauri commands for the search subsystem. `search_images` is async because
//! the hybrid path may call the Jina API for query embeddings and reranking;
//! the work runs on a blocking thread and uses its own SQLite connection
//! (`SearchState`) so a slow query never blocks OCR/import writes.

use std::sync::Arc;

use tauri::State;

use crate::db::search::{self as search_db, SearchState, SemanticContext};
use crate::db::search_models::{FolderInfo, SearchPage, SearchQuery};
use crate::error::AppError;
use crate::jina::load_config;
use crate::jina::vector::EmbeddingCache;

#[tauri::command]
pub async fn search_images(
    query: SearchQuery,
    state: State<'_, SearchState>,
    cache: State<'_, Arc<EmbeddingCache>>,
) -> Result<SearchPage, AppError> {
    let db = Arc::clone(&state.inner().db);
    let cache = Arc::clone(cache.inner());
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db
            .lock()
            .map_err(|_| AppError::Database("database lock poisoned".into()))?;
        let config = load_config(&conn);
        let context = SemanticContext {
            config: &config,
            cache: cache.as_ref(),
        };
        search_db::search_with(&conn, &query, Some(&context))
            .map_err(|e| AppError::Database(e.to_string()))
    })
    .await
    .map_err(|err| AppError::Internal(format!("search task failed: {err}")))?
}

#[tauri::command]
pub fn list_search_folders(state: State<'_, SearchState>) -> Result<Vec<FolderInfo>, AppError> {
    let conn = state
        .inner()
        .db
        .lock()
        .map_err(|_| AppError::Database("database lock poisoned".into()))?;
    search_db::list_folders(&conn).map_err(|e| AppError::Database(e.to_string()))
}

#[tauri::command]
pub fn rebuild_search_index(state: State<'_, SearchState>) -> Result<(), AppError> {
    let conn = state
        .inner()
        .db
        .lock()
        .map_err(|_| AppError::Database("database lock poisoned".into()))?;
    search_db::rebuild_index(&conn).map_err(|e| AppError::Database(e.to_string()))
}
