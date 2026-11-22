//! Tauri commands for the Jina semantic/visual search pipeline: status,
//! indexing control, API-key management and key validation.
//!
//! The API key is stored in the local `settings` table and is never returned
//! to the frontend (`get_settings` filters it), logged, or synced.
//! See `docs/semantic-search-jina.md`.

use std::sync::Arc;
use std::sync::atomic::Ordering;

use tauri::{AppHandle, State};

use crate::db::DbState;
use crate::db::queries::{get_setting, set_setting};
use crate::db::semantic::{
    counts, enqueue_all, prune_orphans, purge, reset_failed, set_last_error,
};
use crate::db::semantic_models::{EmbeddingKind, JinaTestResult, SemanticStatus};
use crate::error::AppError;
use crate::jina::client;
use crate::jina::indexer::{EmbeddingControl, start_worker};
use crate::jina::load_config;
use crate::jina::vector::EmbeddingCache;

/// Build the status payload from settings, counters and worker flags.
fn build_status(
    db: &DbState,
    control: &EmbeddingControl,
) -> Result<SemanticStatus, AppError> {
    let conn = db.lock()?;
    let config = load_config(&conn);
    let counts = counts(&conn)?;
    let last_error = crate::db::semantic::last_error(&conn)?;
    let text_on = config.text_channel_on();
    let visual_on = config.visual_channel_on();
    Ok(SemanticStatus {
        enabled: text_on || visual_on,
        key_configured: config.key_configured(),
        meaning_enabled: config.meaning_enabled,
        visual_enabled: config.visual_enabled,
        rerank_enabled: config.rerank_enabled,
        text_model: config.text_model.clone(),
        image_model: config.omni_model.clone(),
        reranker_model: config.reranker_model.clone(),
        text_indexed: counts.text_indexed,
        image_indexed: counts.image_indexed,
        pending: counts.pending_for(text_on, visual_on),
        failed: counts.failed_for(text_on, visual_on),
        is_running: control.running.load(Ordering::SeqCst),
        is_paused: control.paused.load(Ordering::SeqCst),
        last_error,
    })
}

fn status_from(
    db: &State<'_, DbState>,
    control: &State<'_, Arc<EmbeddingControl>>,
) -> Result<SemanticStatus, AppError> {
    build_status(db.inner(), control.inner())
}

#[tauri::command]
pub fn get_semantic_status(
    db: State<'_, DbState>,
    cache: State<'_, Arc<EmbeddingCache>>,
    control: State<'_, Arc<EmbeddingControl>>,
) -> Result<SemanticStatus, AppError> {
    status_from(&db, &control)
}

#[tauri::command]
pub fn start_semantic_index(
    db: State<'_, DbState>,
    cache: State<'_, Arc<EmbeddingCache>>,
    control: State<'_, Arc<EmbeddingControl>>,
    app: AppHandle,
) -> Result<SemanticStatus, AppError> {
    start_worker(&app, db.inner(), cache.inner(), control.inner());
    status_from(&db, &control)
}

#[tauri::command]
pub fn pause_semantic_index(
    db: State<'_, DbState>,
    cache: State<'_, Arc<EmbeddingCache>>,
    control: State<'_, Arc<EmbeddingControl>>,
) -> Result<SemanticStatus, AppError> {
    control.paused.store(true, Ordering::SeqCst);
    status_from(&db, &control)
}

#[tauri::command]
pub fn resume_semantic_index(
    db: State<'_, DbState>,
    cache: State<'_, Arc<EmbeddingCache>>,
    control: State<'_, Arc<EmbeddingControl>>,
    app: AppHandle,
) -> Result<SemanticStatus, AppError> {
    control.paused.store(false, Ordering::SeqCst);
    start_worker(&app, db.inner(), cache.inner(), control.inner());
    status_from(&db, &control)
}

/// Clear all vectors and re-queue everything the active toggles cover.
#[tauri::command]
pub fn rebuild_semantic_index(
    db: State<'_, DbState>,
    cache: State<'_, Arc<EmbeddingCache>>,
    control: State<'_, Arc<EmbeddingControl>>,
    app: AppHandle,
) -> Result<SemanticStatus, AppError> {
    {
        let conn = db.lock()?;
        let config = load_config(&conn);
        purge(&conn)?;
        prune_orphans(&conn)?;
        if config.text_channel_on() {
            enqueue_all(&conn, EmbeddingKind::Text)?;
        }
        if config.visual_channel_on() {
            enqueue_all(&conn, EmbeddingKind::Image)?;
        }
        set_last_error(&conn, None)?;
    }
    cache.invalidate(EmbeddingKind::Text);
    cache.invalidate(EmbeddingKind::Image);
    control.paused.store(false, Ordering::SeqCst);
    start_worker(&app, db.inner(), cache.inner(), control.inner());
    status_from(&db, &control)
}

/// Retry jobs that exhausted their attempts.
#[tauri::command]
pub fn retry_failed_embeddings(
    db: State<'_, DbState>,
    cache: State<'_, Arc<EmbeddingCache>>,
    control: State<'_, Arc<EmbeddingControl>>,
    app: AppHandle,
) -> Result<SemanticStatus, AppError> {
    {
        let conn = db.lock()?;
        reset_failed(&conn)?;
        set_last_error(&conn, None)?;
    }
    start_worker(&app, db.inner(), cache.inner(), control.inner());
    status_from(&db, &control)
}

/// Store the API key. Trims whitespace; an empty value clears it. The key is
/// not echoed back in the response.
#[tauri::command]
pub fn set_jina_api_key(
    key: String,
    db: State<'_, DbState>,
    cache: State<'_, Arc<EmbeddingCache>>,
    control: State<'_, Arc<EmbeddingControl>>,
) -> Result<SemanticStatus, AppError> {
    let trimmed = key.trim();
    {
        let conn = db.lock()?;
        set_setting(&conn, "jina_api_key", trimmed)?;
        set_last_error(&conn, None)?;
    }
    // The cached vectors stay valid: the key does not change the vector space.
    status_from(&db, &control)
}

#[tauri::command]
pub fn clear_jina_api_key(
    db: State<'_, DbState>,
    cache: State<'_, Arc<EmbeddingCache>>,
    control: State<'_, Arc<EmbeddingControl>>,
) -> Result<SemanticStatus, AppError> {
    {
        let conn = db.lock()?;
        set_setting(&conn, "jina_api_key", "")?;
        set_last_error(&conn, None)?;
    }
    status_from(&db, &control)
}

/// Validate the key against the live API without uploading any image or OCR
/// text. Runs on a blocking thread so the UI never stalls.
#[tauri::command]
pub async fn test_jina_connection(db: State<'_, DbState>) -> Result<JinaTestResult, AppError> {
    let db = db.inner().clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let config = {
            let conn = db.lock()?;
            load_config(&conn)
        };
        let (ok, latency_ms, text_dim, image_dim, message) = client::test_connection(&config);
        if ok {
            if let Ok(conn) = db.lock() {
                let _ = set_last_error(&conn, None);
            }
        } else if let Ok(conn) = db.lock() {
            let _ = set_last_error(&conn, Some(&message));
        }
        Ok(JinaTestResult {
            ok,
            latency_ms,
            text_dim,
            image_dim,
            message,
        })
    })
    .await
    .map_err(|err| AppError::Internal(format!("jina test task failed: {err}")))?;

    result
}

/// Whether the stored key looks configured, used by the settings panel without
/// revealing the value. Kept here so `get_settings` can stay generic.
#[tauri::command]
pub fn jina_key_configured(db: State<'_, DbState>) -> Result<bool, AppError> {
    let conn = db.lock()?;
    Ok(get_setting(&conn, "jina_api_key")?
        .map(|value| !value.trim().is_empty())
        .unwrap_or(false))
}
