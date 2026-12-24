//! Tauri commands for the search subsystem. `search_images` is async because
//! the hybrid path may call the Jina API for query embeddings and reranking;
//! the work runs on a blocking thread and uses its own SQLite connection
//! (`SearchState`) so a slow query never blocks OCR/import writes.

use std::path::Path;
use std::sync::Arc;

use tauri::{AppHandle, Manager, State};

use crate::db::DbState;
use crate::db::search::{self as search_db, SearchState, SemanticContext};
use crate::db::search_models::{FolderInfo, SearchPage, SearchQuery};
use crate::error::AppError;
use crate::jina::load_config;
use crate::jina::vector::EmbeddingCache;

/// Input ceilings for the public search command (Phase 0 input limits in
/// docs/improvement-roadmap-hinglish.md). The frontend pages at 50 rows;
/// 500 leaves generous headroom for other callers while keeping a single
/// request from materialising an unbounded result set.
const MAX_QUERY_CHARS: usize = 1000;
const MAX_PAGE_LIMIT: i64 = 500;

fn validate_search_query(query: &SearchQuery) -> Result<(), AppError> {
    if query.text.chars().count() > MAX_QUERY_CHARS {
        return Err(AppError::InvalidInput(format!(
            "search text exceeds {MAX_QUERY_CHARS} characters"
        )));
    }
    if !(0..=MAX_PAGE_LIMIT).contains(&query.limit) {
        return Err(AppError::InvalidInput(format!(
            "page limit out of range (0..={MAX_PAGE_LIMIT})"
        )));
    }
    Ok(())
}

#[tauri::command]
pub async fn search_images(
    query: SearchQuery,
    state: State<'_, SearchState>,
    cache: State<'_, Arc<EmbeddingCache>>,
) -> Result<SearchPage, AppError> {
    validate_search_query(&query)?;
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

/// Folder facets are cheap and must not queue behind a slow semantic search,
/// so they use the main (writer) connection.
#[tauri::command]
pub fn list_search_folders(state: State<'_, DbState>) -> Result<Vec<FolderInfo>, AppError> {
    let conn = state.lock()?;
    search_db::list_folders(&conn).map_err(|e| AppError::Database(e.to_string()))
}

/// Rebuilding FTS writes to the content table, so it belongs on the writer.
/// Runs on the blocking pool: a full-library rebuild must not freeze the UI.
#[tauri::command]
pub async fn rebuild_search_index(state: State<'_, DbState>) -> Result<(), AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        search_db::rebuild_index(&conn).map_err(|e| AppError::Database(e.to_string()))
    })
    .await
    .map_err(|err| AppError::Internal(format!("rebuild search index task failed: {err}")))?
}

/// Outcome of a [`reindex_library`] run.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReindexReport {
    pub mode: String,
    pub images_scanned: u32,
    pub thumbnails_regenerated: u32,
    pub ocr_enqueued: u32,
    pub index_rebuilt: bool,
}

/// Re-index modes (docs/plan.md Workstream C). `metadata` regenerates
/// missing thumbnails, `search-index` rebuilds FTS (+ trigram), `ocr`
/// enqueues missing/failed OCR, `full` does all three. Cloud placeholders
/// are always skipped: touching their bytes would download them.
const REINDEX_MODES: [&str; 4] = ["metadata", "search-index", "ocr", "full"];

fn pending_ocr_count(conn: &rusqlite::Connection) -> i64 {
    conn.query_row(
        "SELECT COUNT(*) FROM ocr_queue WHERE status = 'pending'",
        [],
        |row| row.get(0),
    )
    .unwrap_or(0)
}

fn reindex_blocking(
    conn: &rusqlite::Connection,
    mode: &str,
    thumb_dir: &Path,
) -> Result<ReindexReport, AppError> {
    if !REINDEX_MODES.contains(&mode) {
        return Err(AppError::InvalidInput(format!(
            "unknown reindex mode '{mode}' (expected metadata|search-index|ocr|full)"
        )));
    }
    let mut report = ReindexReport {
        mode: mode.to_string(),
        images_scanned: 0,
        thumbnails_regenerated: 0,
        ocr_enqueued: 0,
        index_rebuilt: false,
    };

    let run_metadata = mode == "metadata" || mode == "full";
    let run_ocr = mode == "ocr" || mode == "full";
    let run_index = mode == "search-index" || mode == "full";

    if run_metadata {
        let mut stmt = conn.prepare(
            "SELECT id, file_path, thumbnail_path FROM images \
             WHERE is_deleted = 0 \
             AND (metadata IS NULL OR metadata NOT LIKE '%onedrive_placeholder%')",
        )?;
        let rows: Vec<(String, String, Option<String>)> = stmt
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);
        for (id, file_path, thumbnail_path) in rows {
            report.images_scanned += 1;
            let source = Path::new(&file_path);
            let needs_thumb = match &thumbnail_path {
                None => true,
                Some(existing) => !Path::new(existing).exists(),
            };
            if !needs_thumb || !source.exists() {
                continue;
            }
            let dest = thumb_dir.join(format!("{id}.jpg"));
            if crate::utils::image::generate_thumbnail(
                source,
                &dest,
                crate::utils::image::THUMBNAIL_MAX_DIM,
            )
            .is_ok()
            {
                crate::db::queries::set_thumbnail_path(conn, &id, &dest.to_string_lossy())?;
                report.thumbnails_regenerated += 1;
            }
        }
    } else {
        report.images_scanned = conn.query_row(
            "SELECT COUNT(*) FROM images WHERE is_deleted = 0",
            [],
            |row| row.get::<_, i64>(0),
        )? as u32;
    }

    if run_ocr {
        let before = pending_ocr_count(conn);
        let mut stmt = conn.prepare(
            "SELECT id FROM images WHERE is_deleted = 0 \
             AND (metadata IS NULL OR metadata NOT LIKE '%onedrive_placeholder%')",
        )?;
        let ids: Vec<String> = stmt
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<Result<Vec<_>, _>>()?;
        drop(stmt);
        for id in &ids {
            crate::db::queries::enqueue_ocr(conn, id, 0)?;
        }
        report.ocr_enqueued = (pending_ocr_count(conn) - before).max(0) as u32;
    }

    if run_index {
        search_db::rebuild_index(conn).map_err(|e| AppError::Database(e.to_string()))?;
        report.index_rebuilt = true;
    }
    Ok(report)
}

/// Re-index the library in one of the modes in [`REINDEX_MODES`]. Runs on
/// the blocking pool: thumbnail regeneration decodes full images.
#[tauri::command]
pub async fn reindex_library(
    mode: String,
    app: AppHandle,
    state: State<'_, DbState>,
) -> Result<ReindexReport, AppError> {
    let thumb_dir = app
        .path()
        .app_data_dir()
        .map_err(|err| AppError::Io(err.to_string()))?
        .join("thumbnails");
    std::fs::create_dir_all(&thumb_dir)?;
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        reindex_blocking(&conn, &mode, &thumb_dir)
    })
    .await
    .map_err(|err| AppError::Internal(format!("reindex task failed: {err}")))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_conn() -> rusqlite::Connection {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        crate::db::configure(&conn).unwrap();
        crate::db::migrations::migrate(&conn).unwrap();
        let device = crate::db::queries::ensure_device(&conn, "Test", "windows").unwrap();
        conn.execute(
            "INSERT INTO images (id, device_id, file_hash, file_path, width, height, \
             mime_type, file_size, created_at, modified_at, source) \
             VALUES ('img1', ?1, 'h1', '/photos/a.jpg', 10, 10, 'image/jpeg', 100, 1000, 1000, 'import')",
            rusqlite::params![device],
        )
        .unwrap();
        conn
    }

    #[test]
    fn validate_search_query_enforces_input_ceilings() {
        let query = |text: String, limit: i64| SearchQuery {
            text,
            filters: Default::default(),
            mode: Default::default(),
            limit,
            cursor: None,
            query_embedding: None,
        };
        assert!(validate_search_query(&query("invoice".into(), 50)).is_ok());
        assert!(validate_search_query(&query("x".repeat(MAX_QUERY_CHARS), 50)).is_ok());
        assert!(validate_search_query(&query("x".repeat(MAX_QUERY_CHARS + 1), 50)).is_err());
        assert!(validate_search_query(&query("invoice".into(), MAX_PAGE_LIMIT)).is_ok());
        assert!(validate_search_query(&query("invoice".into(), MAX_PAGE_LIMIT + 1)).is_err());
        assert!(validate_search_query(&query("invoice".into(), -1)).is_err());
    }

    #[test]
    fn ocr_mode_enqueues_missing_and_is_idempotent() {
        let conn = test_conn();
        let dir = std::env::temp_dir().join(format!("snapfind-reindex-{}", std::process::id()));
        let first = reindex_blocking(&conn, "ocr", &dir).unwrap();
        assert_eq!(first.ocr_enqueued, 1);
        let second = reindex_blocking(&conn, "ocr", &dir).unwrap();
        assert_eq!(
            second.ocr_enqueued, 0,
            "already pending: enqueue is idempotent"
        );
    }

    #[test]
    fn search_index_mode_rebuilds_and_unknown_mode_is_rejected() {
        let conn = test_conn();
        let dir = std::env::temp_dir().join(format!("snapfind-reindex-{}", std::process::id()));
        let report = reindex_blocking(&conn, "search-index", &dir).unwrap();
        assert!(report.index_rebuilt);
        assert_eq!(report.ocr_enqueued, 0);
        assert!(matches!(
            reindex_blocking(&conn, "everything", &dir),
            Err(AppError::InvalidInput(_))
        ));
    }

    #[test]
    fn metadata_mode_regenerates_only_missing_thumbnails() {
        let conn = test_conn();
        let dir =
            std::env::temp_dir().join(format!("snapfind-reindex-meta-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        // Point img1 at a real tiny PNG so thumbnail generation can succeed.
        let src = dir.join("a.png");
        ::image::RgbImage::from_fn(20, 10, |_, _| ::image::Rgb([200u8, 30, 30]))
            .save(&src)
            .unwrap();
        conn.execute(
            "UPDATE images SET file_path = ?1 WHERE id = 'img1'",
            rusqlite::params![src.to_string_lossy()],
        )
        .unwrap();

        let report = reindex_blocking(&conn, "metadata", &dir).unwrap();
        assert_eq!(report.images_scanned, 1);
        assert_eq!(report.thumbnails_regenerated, 1);
        assert!(dir.join("img1.jpg").exists());

        let again = reindex_blocking(&conn, "metadata", &dir).unwrap();
        assert_eq!(again.thumbnails_regenerated, 0, "thumbnail now exists");

        let _ = std::fs::remove_dir_all(&dir);
    }
}
