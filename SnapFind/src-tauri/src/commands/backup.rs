//! Library backup: Export My Data / restore as JSONL
//! (docs/security-plan.md, docs/legal-plan.md portability, docs/database-plan.md).
//!
//! One JSON object per image per line:
//! `{"v":1,"image":{...},"ocr":{...}|null,"tags":["name",...]}` — metadata
//! only, never image bytes. Restore inserts rows (deduped by
//! `(device, file_hash)` through the resurrect-aware `insert_image`),
//! re-attaches OCR text and tags, and rebuilds the FTS indexes. Originals
//! are not copied: re-import the folders to regenerate thumbnails for
//! files whose local copies are missing. All writes run in one savepoint;
//! malformed lines are skipped and counted, never fatal.

use rusqlite::{Connection, params};
use tauri::State;

use crate::db::DbState;
use crate::db::models::{ImageRecord, OcrRecord};
use crate::db::queries::{ensure_device, insert_image, now_ms, upsert_ocr};
use crate::error::AppError;

/// Hard cap on one imported backup payload.
const MAX_BACKUP_BYTES: usize = 64 * 1024 * 1024;
/// Hard cap on one backup line (a huge full_text must not OOM the restore).
const MAX_BACKUP_LINE_BYTES: usize = 4 * 1024 * 1024;

/// Outcome of a restore import.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupReport {
    pub images_restored: u32,
    pub ocr_restored: u32,
    pub tags_restored: u32,
    pub skipped: u32,
    pub errors: Vec<String>,
}

fn note_error(report: &mut BackupReport, message: String) {
    report.skipped += 1;
    if report.errors.len() < 20 {
        report.errors.push(message);
    }
}

/// Serialize the whole live library (images + OCR + tag names) as JSONL.
fn export_jsonl(conn: &Connection) -> Result<String, AppError> {
    let mut lines: Vec<String> = Vec::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, file_hash, file_path, width, height, mime_type, file_size, \
             created_at, modified_at, source, folder, metadata \
             FROM images WHERE is_deleted = 0 ORDER BY created_at, id",
        )?;
        let images = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                serde_json::json!({
                    "id": row.get::<_, String>(0)?,
                    "fileHash": row.get::<_, String>(1)?,
                    "filePath": row.get::<_, String>(2)?,
                    "width": row.get::<_, i64>(3)?,
                    "height": row.get::<_, i64>(4)?,
                    "mimeType": row.get::<_, String>(5)?,
                    "fileSize": row.get::<_, i64>(6)?,
                    "createdAt": row.get::<_, i64>(7)?,
                    "modifiedAt": row.get::<_, i64>(8)?,
                    "source": row.get::<_, String>(9)?,
                    "folder": row.get::<_, Option<String>>(10)?,
                    "metadata": row.get::<_, Option<String>>(11)?,
                }),
            ))
        })?;
        for image in images {
            let (id, image_json) = image?;
            let ocr = match conn.query_row(
                "SELECT engine, engine_version, full_text, blocks, languages, processed_at, \
                 processing_time_ms, confidence_avg, confidence_min, word_count, line_count, \
                 is_handwriting, is_structured, error FROM ocr_results WHERE image_id = ?1",
                params![id],
                |row| {
                    Ok(serde_json::json!({
                        "engine": row.get::<_, String>(0)?,
                        "engineVersion": row.get::<_, Option<String>>(1)?,
                        "fullText": row.get::<_, String>(2)?,
                        "blocks": serde_json::from_str::<serde_json::Value>(&row.get::<_, String>(3)?).unwrap_or(serde_json::Value::Array(vec![])),
                        "languages": serde_json::from_str::<serde_json::Value>(&row.get::<_, String>(4)?).unwrap_or(serde_json::json!([])),
                        "processedAt": row.get::<_, i64>(5)?,
                        "processingTimeMs": row.get::<_, i64>(6)?,
                        "confidenceAvg": row.get::<_, f64>(7)?,
                        "confidenceMin": row.get::<_, f64>(8)?,
                        "wordCount": row.get::<_, i64>(9)?,
                        "lineCount": row.get::<_, i64>(10)?,
                        "isHandwriting": row.get::<_, i64>(11)? != 0,
                        "isStructured": row.get::<_, i64>(12)? != 0,
                        "error": row.get::<_, Option<String>>(13)?,
                    }))
                },
            ) {
                Ok(value) => value,
                Err(rusqlite::Error::QueryReturnedNoRows) => serde_json::Value::Null,
                Err(err) => return Err(AppError::from(err)),
            };
            let mut tag_stmt = conn.prepare(
                "SELECT t.name FROM tags t JOIN image_tags it ON it.tag_id = t.id \
                 WHERE it.image_id = ?1 ORDER BY t.name COLLATE NOCASE",
            )?;
            let tag_rows = tag_stmt.query_map(params![id], |row| row.get::<_, String>(0))?;
            let mut tags = Vec::new();
            for tag in tag_rows {
                tags.push(tag?);
            }
            lines.push(
                serde_json::json!({ "v": 1, "image": image_json, "ocr": ocr, "tags": tags })
                    .to_string(),
            );
        }
    }
    Ok(lines.join("\n"))
}

fn str_field<'a>(value: &'a serde_json::Value, key: &str) -> Option<&'a str> {
    value.get(key).and_then(|v| v.as_str())
}

fn i64_field(value: &serde_json::Value, key: &str, default: i64) -> i64 {
    value.get(key).and_then(|v| v.as_i64()).unwrap_or(default)
}

/// Restore one parsed line. Returns Err(message) for a skippable line.
fn restore_line(
    conn: &Connection,
    device_id: &str,
    value: &serde_json::Value,
    report: &mut BackupReport,
) -> Result<(), String> {
    let image = value
        .get("image")
        .ok_or_else(|| "missing image object".to_string())?;
    let id = str_field(image, "id")
        .filter(|s| !s.is_empty())
        .ok_or("missing image id")?;
    // The id becomes a thumbnail filename (`<id>.jpg`); a crafted backup must
    // not be able to traverse out of the thumbnail directory.
    if id.contains('/')
        || id.contains('\\')
        || id.contains('\0')
        || id == "."
        || id == ".."
        || id.contains("..")
    {
        return Err("invalid image id".to_string());
    }
    let file_hash = str_field(image, "fileHash")
        .filter(|s| !s.is_empty())
        .ok_or("missing fileHash")?;
    let file_path = str_field(image, "filePath").unwrap_or_default();

    let record = ImageRecord {
        id: id.to_string(),
        device_id: device_id.to_string(),
        file_hash: file_hash.to_string(),
        file_path: file_path.to_string(),
        thumbnail_path: None,
        width: i64_field(image, "width", 0),
        height: i64_field(image, "height", 0),
        mime_type: str_field(image, "mimeType")
            .unwrap_or("image/jpeg")
            .to_string(),
        file_size: i64_field(image, "fileSize", 0),
        created_at: i64_field(image, "createdAt", now_ms()),
        modified_at: i64_field(image, "modifiedAt", now_ms()),
        imported_at: now_ms(),
        source: str_field(image, "source").unwrap_or("import").to_string(),
        folder: str_field(image, "folder").map(str::to_string),
        metadata: str_field(image, "metadata").map(str::to_string),
        is_deleted: false,
        deleted_at: None,
    };
    match insert_image(conn, &record) {
        Ok(true) => report.images_restored += 1,
        Ok(false) => {
            // Live duplicate on this device: resolve stored id, still
            // restore OCR/tags onto it below via fileHash lookup.
        }
        Err(err) => return Err(format!("image {id}: {err}")),
    }
    // The stored row id: our id when inserted, the existing row's id when
    // the (device, hash) conflict kept the live row.
    let stored_id = conn
        .query_row(
            "SELECT id FROM images WHERE device_id = ?1 AND file_hash = ?2 AND is_deleted = 0",
            params![device_id, file_hash],
            |row| row.get::<_, String>(0),
        )
        .map_err(|err| format!("image {id}: lookup failed: {err}"))?;

    if let Some(ocr) = value.get("ocr").filter(|v| !v.is_null()) {
        let blocks: Vec<crate::db::models::OcrBlock> =
            serde_json::from_value(ocr.get("blocks").cloned().unwrap_or(serde_json::json!([])))
                .unwrap_or_default();
        let languages: Vec<String> = serde_json::from_value(
            ocr.get("languages")
                .cloned()
                .unwrap_or(serde_json::json!([])),
        )
        .unwrap_or_default();
        let ocr_record = OcrRecord {
            image_id: stored_id.clone(),
            engine: str_field(ocr, "engine").unwrap_or("restore").to_string(),
            engine_version: str_field(ocr, "engineVersion").map(str::to_string),
            full_text: str_field(ocr, "fullText").unwrap_or_default().to_string(),
            blocks,
            languages,
            processed_at: i64_field(ocr, "processedAt", now_ms()),
            processing_time_ms: i64_field(ocr, "processingTimeMs", 0),
            confidence_avg: ocr
                .get("confidenceAvg")
                .and_then(|v| v.as_f64())
                .unwrap_or(1.0),
            confidence_min: ocr
                .get("confidenceMin")
                .and_then(|v| v.as_f64())
                .unwrap_or(0.0),
            word_count: i64_field(ocr, "wordCount", 0),
            line_count: i64_field(ocr, "lineCount", 0),
            is_handwriting: ocr
                .get("isHandwriting")
                .and_then(|v| v.as_bool())
                .unwrap_or(false),
            is_structured: ocr
                .get("isStructured")
                .and_then(|v| v.as_bool())
                .unwrap_or(false),
            error: str_field(ocr, "error").map(str::to_string),
        };
        upsert_ocr(conn, &ocr_record).map_err(|err| format!("ocr for {id}: {err}"))?;
        report.ocr_restored += 1;
    }

    if let Some(tags) = value.get("tags").and_then(|v| v.as_array()) {
        for tag in tags.iter().filter_map(|v| v.as_str()) {
            let tag = tag.trim();
            if tag.is_empty() || tag.chars().count() > 64 {
                continue;
            }
            let tag_id = match conn.query_row(
                "SELECT id FROM tags WHERE device_id = ?1 AND name = ?2",
                params![device_id, tag],
                |row| row.get::<_, String>(0),
            ) {
                Ok(existing) => existing,
                Err(_) => {
                    let fresh = uuid::Uuid::new_v4().to_string();
                    conn.execute(
                        "INSERT INTO tags (id, device_id, name, color) VALUES (?1, ?2, ?3, NULL)",
                        params![fresh, device_id, tag],
                    )
                    .map_err(|err| format!("tag {tag}: {err}"))?;
                    fresh
                }
            };
            crate::db::tags::tag_image(conn, &stored_id, &tag_id)
                .map_err(|err| format!("tag {tag} on {id}: {err}"))?;
            report.tags_restored += 1;
        }
    }
    Ok(())
}

/// Restore a whole backup payload inside one savepoint, then rebuild the
/// search indexes so restored OCR text is findable immediately.
fn restore_jsonl(
    conn: &Connection,
    device_id: &str,
    payload: &str,
) -> Result<BackupReport, AppError> {
    let mut report = BackupReport {
        images_restored: 0,
        ocr_restored: 0,
        tags_restored: 0,
        skipped: 0,
        errors: Vec::new(),
    };
    conn.execute_batch("SAVEPOINT snapfind_restore")?;
    let outcome = (|| -> Result<(), AppError> {
        for (index, line) in payload.lines().enumerate() {
            let line = line.trim();
            if line.is_empty() {
                continue;
            }
            if line.len() > MAX_BACKUP_LINE_BYTES {
                note_error(
                    &mut report,
                    format!("line {}: exceeds per-line limit", index + 1),
                );
                continue;
            }
            let value: serde_json::Value = match serde_json::from_str(line) {
                Ok(value) => value,
                Err(err) => {
                    note_error(
                        &mut report,
                        format!("line {}: invalid JSON ({err})", index + 1),
                    );
                    continue;
                }
            };
            if let Err(message) = restore_line(conn, device_id, &value, &mut report) {
                note_error(&mut report, format!("line {}: {message}", index + 1));
            }
        }
        Ok(())
    })();
    match outcome {
        Ok(()) => {
            conn.execute_batch("RELEASE SAVEPOINT snapfind_restore")?;
            crate::db::search::rebuild_index(conn)
                .map_err(|err| AppError::Database(err.to_string()))?;
            Ok(report)
        }
        Err(err) => {
            let _ = conn.execute_batch("ROLLBACK TO SAVEPOINT snapfind_restore");
            Err(err)
        }
    }
}

/// Export the live library as JSONL text (metadata + OCR + tag names).
#[tauri::command]
pub async fn export_library_jsonl(state: State<'_, DbState>) -> Result<String, AppError> {
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        export_jsonl(&conn)
    })
    .await
    .map_err(|err| AppError::Internal(format!("export task failed: {err}")))?
}

/// Restore a backup payload produced by `export_library_jsonl`.
#[tauri::command]
pub async fn import_library_backup(
    jsonl: String,
    state: State<'_, DbState>,
) -> Result<BackupReport, AppError> {
    if jsonl.len() > MAX_BACKUP_BYTES {
        return Err(AppError::InvalidInput(format!(
            "backup is {} MB, over the 64 MB import limit",
            jsonl.len() / (1024 * 1024)
        )));
    }
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let device = ensure_device(
            &conn,
            &crate::capture::device_name(),
            crate::capture::platform_name(),
        )?;
        restore_jsonl(&conn, &device, &jsonl)
    })
    .await
    .map_err(|err| AppError::Internal(format!("restore task failed: {err}")))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn seed(conn: &Connection, device: &str) {
        conn.execute(
            "INSERT INTO images (id, device_id, file_hash, file_path, width, height, \
             mime_type, file_size, created_at, modified_at, source, folder) \
             VALUES ('img1', ?1, 'hash1', '/photos/receipt.jpg', 800, 600, 'image/jpeg', \
             12345, 1700000000000, 1700000000000, 'import', 'Receipts')",
            params![device],
        )
        .unwrap();
        let ocr = OcrRecord {
            image_id: "img1".into(),
            engine: "windows_ocr".into(),
            engine_version: None,
            full_text: "invoice total 42".into(),
            blocks: vec![],
            languages: vec!["en".into()],
            processed_at: 1700000001000,
            processing_time_ms: 12,
            confidence_avg: 0.95,
            confidence_min: 0.8,
            word_count: 3,
            line_count: 1,
            is_handwriting: false,
            is_structured: false,
            error: None,
        };
        upsert_ocr(conn, &ocr).unwrap();
        let tag = crate::db::tags::create_tag(conn, device, "Receipts", None).unwrap();
        crate::db::tags::tag_image(conn, "img1", &tag.id).unwrap();
    }

    fn fresh_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::configure(&conn).unwrap();
        crate::db::migrations::migrate(&conn).unwrap();
        conn
    }

    #[test]
    fn export_then_restore_round_trips_into_a_fresh_database() {
        let source = fresh_conn();
        let source_device = ensure_device(&source, "Test", "windows").unwrap();
        seed(&source, &source_device);
        let exported = export_jsonl(&source).unwrap();
        assert!(exported.contains("invoice total 42"));
        assert!(exported.contains("\"Receipts\""));

        let target = fresh_conn();
        let target_device = ensure_device(&target, "Other", "linux").unwrap();
        let report = restore_jsonl(&target, &target_device, &exported).unwrap();
        assert_eq!(report.images_restored, 1);
        assert_eq!(report.ocr_restored, 1);
        assert_eq!(report.tags_restored, 1);
        assert_eq!(report.skipped, 0);

        // Restored OCR text is searchable (FTS rebuilt after restore).
        let page = crate::db::search::search(
            &target,
            &crate::db::search_models::SearchQuery {
                text: "invoice".into(),
                filters: Default::default(),
                mode: crate::db::search_models::SearchMode::All,
                limit: 10,
                cursor: None,
                query_embedding: None,
            },
        )
        .unwrap();
        assert_eq!(page.results.len(), 1);
        assert_eq!(page.results[0].full_text, "invoice total 42");

        // Restoring again dedupes by (device, hash): nothing new inserted.
        let again = restore_jsonl(&target, &target_device, &exported).unwrap();
        assert_eq!(again.images_restored, 0);
    }

    #[test]
    fn malformed_lines_are_skipped_not_fatal() {
        let conn = fresh_conn();
        let device = ensure_device(&conn, "Test", "windows").unwrap();
        let payload =
            "not json\n{\"image\":{}}\n\n{\"v\":1,\"image\":{\"id\":\"x\",\"fileHash\":\"h\"}}\n";
        let report = restore_jsonl(&conn, &device, payload).unwrap();
        assert_eq!(report.images_restored, 1);
        assert_eq!(report.skipped, 2);
        assert_eq!(report.errors.len(), 2);
    }
}
