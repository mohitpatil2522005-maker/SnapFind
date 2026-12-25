//! Data access layer. All SQL lives here and in `search.rs`.

use rusqlite::{Connection, OptionalExtension, Row, params};
use uuid::Uuid;

use crate::db::models::*;
use crate::error::AppError;
use crate::utils::exif::CameraExif;

/// Unix time in milliseconds.
pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

// ---------------------------------------------------------------------------
// Device
// ---------------------------------------------------------------------------

/// Ensure this installation has a device record; returns its id.
pub fn ensure_device(conn: &Connection, name: &str, platform: &str) -> Result<String, AppError> {
    if let Some(id) = get_setting(conn, "device_id")? {
        conn.execute(
            "UPDATE devices SET last_seen_at = ?1 WHERE id = ?2",
            params![now_ms(), id],
        )?;
        return Ok(id);
    }
    let id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO devices (id, name, platform, created_at, last_seen_at) VALUES (?1, ?2, ?3, ?4, ?4)",
        params![id, name, platform, now_ms()],
    )?;
    set_setting(conn, "device_id", &id)?;
    Ok(id)
}

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------

fn row_to_image(row: &Row<'_>) -> rusqlite::Result<ImageRecord> {
    Ok(ImageRecord {
        id: row.get("id")?,
        device_id: row.get("device_id")?,
        file_hash: row.get("file_hash")?,
        file_path: row.get("file_path")?,
        thumbnail_path: row.get("thumbnail_path")?,
        width: row.get("width")?,
        height: row.get("height")?,
        mime_type: row.get("mime_type")?,
        file_size: row.get("file_size")?,
        created_at: row.get("created_at")?,
        modified_at: row.get("modified_at")?,
        imported_at: row.get("imported_at")?,
        source: row.get("source")?,
        folder: row.get("folder")?,
        metadata: row.get("metadata")?,
        is_deleted: row.get::<_, i64>("is_deleted")? != 0,
        deleted_at: row.get("deleted_at")?,
    })
}

const IMAGE_COLUMNS: &str = "id, device_id, file_hash, file_path, thumbnail_path, width, height, \
     mime_type, file_size, created_at, modified_at, imported_at, source, folder, metadata, \
     is_deleted, deleted_at";

/// Insert an image; returns `false` when it is a duplicate (same device + hash).
///
/// `UNIQUE(device_id, file_hash)` also matches rows the user soft-deleted, and
/// a soft-deleted row used to win the conflict silently: re-importing a folder
/// the user had cleared reported "duplicates" while the library stayed empty.
/// A deleted row is therefore *resurrected* in place (same id, so its OCR text
/// and embeddings stay valid) and `true` is returned — the caller must resolve
/// the stored id with [`image_id_for_hash`]. Live rows are never touched.
pub fn insert_image(conn: &Connection, image: &ImageRecord) -> Result<bool, AppError> {
    let changed = conn.execute(
        "INSERT INTO images (id, device_id, file_hash, file_path, thumbnail_path, \
         width, height, mime_type, file_size, created_at, modified_at, imported_at, source, \
         folder, metadata, is_deleted, deleted_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17) \
         ON CONFLICT(device_id, file_hash) DO UPDATE SET \
           file_path = excluded.file_path, \
           thumbnail_path = excluded.thumbnail_path, \
           width = excluded.width, \
           height = excluded.height, \
           mime_type = excluded.mime_type, \
           file_size = excluded.file_size, \
           created_at = excluded.created_at, \
           modified_at = excluded.modified_at, \
           imported_at = excluded.imported_at, \
           source = excluded.source, \
           folder = excluded.folder, \
           metadata = excluded.metadata, \
           is_deleted = 0, \
           deleted_at = NULL \
         WHERE images.is_deleted = 1",
        params![
            image.id,
            image.device_id,
            image.file_hash,
            image.file_path,
            image.thumbnail_path,
            image.width,
            image.height,
            image.mime_type,
            image.file_size,
            image.created_at,
            image.modified_at,
            image.imported_at,
            image.source,
            image.folder,
            image.metadata,
            image.is_deleted as i64,
            image.deleted_at,
        ],
    )?;
    Ok(changed > 0)
}

/// Persist extracted camera EXIF fields and RAW flag (migration 012 columns).
pub fn update_image_camera_exif(
    conn: &Connection,
    image_id: &str,
    is_raw: bool,
    exif: &CameraExif,
) -> Result<(), AppError> {
    conn.execute(
        "UPDATE images SET is_raw = ?1, camera_make = ?2, camera_model = ?3, \
         lens_model = ?4, iso = ?5, aperture = ?6, shutter_speed = ?7, focal_length = ?8 \
         WHERE id = ?9",
        params![
            is_raw as i64,
            exif.make,
            exif.model,
            exif.lens,
            exif.iso,
            exif.aperture,
            exif.shutter_speed,
            exif.focal_length,
            image_id,
        ],
    )?;
    Ok(())
}

/// Id of a live image stored at `file_path`, if the library already knows it.
///
/// The watched-folder scanner uses this to recognise a file it has already
/// indexed: Windows reports `Create` *and* `Modify` events for a screenshot that
/// is still being written, and hashing each partial write produced a new row
/// (and a duplicate "Screenshot detected" toast) per event.
pub fn image_id_for_path(conn: &Connection, file_path: &str) -> Result<Option<String>, AppError> {
    let id = conn
        .query_row(
            "SELECT id FROM images
              WHERE file_path = ?1 AND is_deleted = 0
              ORDER BY imported_at DESC LIMIT 1",
            params![file_path],
            |row| row.get::<_, String>(0),
        )
        .optional()?;
    Ok(id)
}

/// Id of the row holding this content (live **or** soft-deleted).
///
/// [`insert_image`] resolves a hash conflict on an existing id, so callers that
/// need to attach thumbnails, OCR jobs or embeddings must ask for the stored id
/// instead of assuming the freshly generated uuid was used.
pub fn image_id_for_hash(
    conn: &Connection,
    device_id: &str,
    file_hash: &str,
) -> Result<Option<String>, AppError> {
    let id = conn
        .query_row(
            "SELECT id FROM images WHERE device_id = ?1 AND file_hash = ?2 LIMIT 1",
            params![device_id, file_hash],
            |row| row.get::<_, String>(0),
        )
        .optional()?;
    Ok(id)
}

pub fn get_image(conn: &Connection, id: &str) -> Result<Option<ImageRecord>, AppError> {
    let sql = format!("SELECT {IMAGE_COLUMNS} FROM images WHERE id = ?1");
    let image = conn.query_row(&sql, params![id], row_to_image).optional()?;
    Ok(image)
}

/// Fetch several images by id in one round trip. Missing ids are skipped, so
/// callers get a result no longer than `ids`. Order is not guaranteed.
pub fn get_images(conn: &Connection, ids: &[String]) -> Result<Vec<ImageRecord>, AppError> {
    // Stay well under SQLITE_MAX_VARIABLE_NUMBER on older builds.
    const CHUNK: usize = 400;
    let mut out = Vec::with_capacity(ids.len());
    for chunk in ids.chunks(CHUNK) {
        if chunk.is_empty() {
            continue;
        }
        let placeholders = std::iter::repeat("?")
            .take(chunk.len())
            .collect::<Vec<_>>()
            .join(", ");
        let sql = format!("SELECT {IMAGE_COLUMNS} FROM images WHERE id IN ({placeholders})");
        let mut stmt = conn.prepare(&sql)?;
        let params: Vec<&dyn rusqlite::ToSql> =
            chunk.iter().map(|id| id as &dyn rusqlite::ToSql).collect();
        let rows = stmt.query_map(params.as_slice(), row_to_image)?;
        out.extend(rows.collect::<rusqlite::Result<Vec<_>>>()?);
    }
    Ok(out)
}

pub fn list_images(
    conn: &Connection,
    limit: u32,
    offset: u32,
) -> Result<Vec<ImageRecord>, AppError> {
    let sql = format!(
        "SELECT {IMAGE_COLUMNS} FROM images WHERE is_deleted = 0 \
         ORDER BY created_at DESC LIMIT ?1 OFFSET ?2"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![limit, offset], row_to_image)?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn count_images(conn: &Connection) -> Result<u64, AppError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM images WHERE is_deleted = 0",
        [],
        |r| r.get(0),
    )?;
    Ok(count as u64)
}

/// Soft delete (kept for sync tombstones; see docs/database-plan.md).
pub fn soft_delete_image(conn: &Connection, id: &str) -> Result<(), AppError> {
    conn.execute(
        "UPDATE images SET is_deleted = 1, deleted_at = ?1 WHERE id = ?2",
        params![now_ms(), id],
    )?;
    Ok(())
}

/// Record the generated thumbnail path (relative to the app data dir).
pub fn set_thumbnail_path(
    conn: &Connection,
    id: &str,
    thumbnail_path: &str,
) -> Result<(), AppError> {
    conn.execute(
        "UPDATE images SET thumbnail_path = ?1 WHERE id = ?2",
        params![thumbnail_path, id],
    )?;
    Ok(())
}

/// Update the on-disk path of an image (after a rename). Also refreshes
/// `modified_at` so downstream consumers notice the change.
pub fn update_image_path(conn: &Connection, id: &str, new_path: &str) -> Result<(), AppError> {
    conn.execute(
        "UPDATE images SET file_path = ?1, modified_at = ?2 WHERE id = ?3",
        params![new_path, now_ms(), id],
    )?;
    Ok(())
}

// ---------------------------------------------------------------------------
// OCR results
// ---------------------------------------------------------------------------

fn row_to_ocr(row: &Row<'_>) -> rusqlite::Result<OcrRecord> {
    let blocks_json: String = row.get("blocks")?;
    let languages_json: String = row.get("languages")?;
    let is_handwriting: i64 = row.get("is_handwriting")?;
    let is_structured: i64 = row.get("is_structured")?;
    let image_id: String = row.get("image_id")?;
    let blocks = serde_json::from_str::<Vec<OcrBlock>>(&blocks_json).unwrap_or_else(|err| {
        tracing::warn!(image_id = %image_id, "corrupt blocks JSON, using empty blocks: {err}");
        Vec::new()
    });
    let languages = serde_json::from_str::<Vec<String>>(&languages_json).unwrap_or_else(|err| {
        tracing::warn!(image_id = %image_id, "corrupt languages JSON, using empty: {err}");
        Vec::new()
    });
    Ok(OcrRecord {
        image_id,
        engine: row.get("engine")?,
        engine_version: row.get("engine_version")?,
        full_text: row.get("full_text")?,
        blocks,
        languages,
        processed_at: row.get("processed_at")?,
        processing_time_ms: row.get("processing_time_ms")?,
        confidence_avg: row.get("confidence_avg")?,
        confidence_min: row.get("confidence_min")?,
        word_count: row.get("word_count")?,
        line_count: row.get("line_count")?,
        is_handwriting: is_handwriting != 0,
        is_structured: is_structured != 0,
        error: row.get("error")?,
    })
}

/// Insert or replace the OCR result for an image. The FTS5 triggers on
/// `ocr_results` keep `image_search` in sync.
pub fn upsert_ocr(conn: &Connection, ocr: &OcrRecord) -> Result<(), AppError> {
    let blocks = serde_json::to_string(&ocr.blocks)?;
    let languages = serde_json::to_string(&ocr.languages)?;
    conn.execute(
        "INSERT INTO ocr_results (image_id, engine, engine_version, full_text, blocks, languages, \
         processed_at, processing_time_ms, confidence_avg, confidence_min, word_count, line_count, \
         is_handwriting, is_structured, error) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15) \
         ON CONFLICT(image_id) DO UPDATE SET \
           engine = excluded.engine, engine_version = excluded.engine_version, \
           full_text = excluded.full_text, blocks = excluded.blocks, \
           languages = excluded.languages, processed_at = excluded.processed_at, \
           processing_time_ms = excluded.processing_time_ms, \
           confidence_avg = excluded.confidence_avg, confidence_min = excluded.confidence_min, \
           word_count = excluded.word_count, line_count = excluded.line_count, \
           is_handwriting = excluded.is_handwriting, is_structured = excluded.is_structured, \
           error = excluded.error",
        params![
            ocr.image_id,
            ocr.engine,
            ocr.engine_version,
            ocr.full_text,
            blocks,
            languages,
            ocr.processed_at,
            ocr.processing_time_ms,
            ocr.confidence_avg,
            ocr.confidence_min,
            ocr.word_count,
            ocr.line_count,
            ocr.is_handwriting as i64,
            ocr.is_structured as i64,
            ocr.error,
        ],
    )?;
    Ok(())
}

pub fn get_ocr(conn: &Connection, image_id: &str) -> Result<Option<OcrRecord>, AppError> {
    let ocr = conn
        .query_row(
            "SELECT image_id, engine, engine_version, full_text, blocks, languages, processed_at, \
             processing_time_ms, confidence_avg, confidence_min, word_count, line_count, \
             is_handwriting, is_structured, error FROM ocr_results WHERE image_id = ?1",
            params![image_id],
            row_to_ocr,
        )
        .optional()?;
    Ok(ocr)
}

// ---------------------------------------------------------------------------
// OCR queue
// ---------------------------------------------------------------------------

/// Queue an image for OCR. Screenshots get priority 10 (see implementation plan).
pub fn enqueue_ocr(conn: &Connection, image_id: &str, priority: i64) -> Result<(), AppError> {
    // Idempotent: an image that is already queued, being processed, or already
    // has readable text must not get another row — re-importing a folder used to
    // stack duplicate jobs (and re-OCR text it already had).
    conn.execute(
        "INSERT INTO ocr_queue (image_id, priority, status, created_at) \
         SELECT ?1, ?2, 'pending', ?3 \
         WHERE NOT EXISTS ( \
           SELECT 1 FROM ocr_queue WHERE image_id = ?1 AND status IN ('pending', 'processing') \
         ) \
         AND NOT EXISTS ( \
           SELECT 1 FROM ocr_results \
            WHERE image_id = ?1 AND (error IS NULL OR error = '') \
         )",
        params![image_id, priority, now_ms()],
    )?;
    Ok(())
}

/// Re-queue OCR jobs left in `processing` by a prior app process.
///
/// Call once after opening the database and before starting the queue worker.
/// The app enforces a single instance, so any `processing` row at this point
/// belongs to a worker that no longer exists. This immediate startup recovery
/// avoids leaving a fresh-looking row stuck until the 15-minute claim timeout.
pub fn recover_interrupted_ocr_jobs(conn: &Connection) -> Result<u32, AppError> {
    let recovered = conn.execute(
        "UPDATE ocr_queue SET status = 'pending', started_at = NULL \
         WHERE status = 'processing'",
        [],
    )?;
    Ok(recovered as u32)
}

/// A claimed OCR job: queue row + the image file to process.
#[derive(Debug, Clone)]
pub struct OcrJob {
    pub queue_id: i64,
    pub image_id: String,
    pub file_path: String,
    pub languages: Vec<String>,
}

/// Atomically claim the highest-priority pending job. Returns `None` when the
/// queue is empty. Jobs stuck in `processing` (crash mid-run) are reclaimed.
pub fn claim_next_job(
    conn: &mut Connection,
    languages: Vec<String>,
) -> Result<Option<OcrJob>, AppError> {
    let tx = conn.transaction()?;
    // A process can exit after claiming a row. Reclaim stale work before
    // selecting the next item so a crash never strands the queue.
    tx.execute(
        "UPDATE ocr_queue SET status = 'pending', started_at = NULL
         WHERE status = 'processing' AND started_at < ?1",
        params![now_ms() - 15 * 60 * 1000],
    )?;
    let job: Option<(i64, String, String)> = tx
        .query_row(
            "SELECT q.id, q.image_id, i.file_path FROM ocr_queue q \
             JOIN images i ON i.id = q.image_id \
             WHERE q.status = 'pending' AND i.is_deleted = 0 \
             ORDER BY q.priority DESC, q.created_at ASC LIMIT 1",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()?;
    match job {
        Some((queue_id, image_id, file_path)) => {
            tx.execute(
                "UPDATE ocr_queue SET status = 'processing', started_at = ?1, \
                 attempts = attempts + 1 WHERE id = ?2",
                params![now_ms(), queue_id],
            )?;
            tx.commit()?;
            Ok(Some(OcrJob {
                queue_id,
                image_id,
                file_path,
                languages,
            }))
        }
        None => {
            tx.rollback()?;
            Ok(None)
        }
    }
}

pub fn complete_job(conn: &Connection, queue_id: i64) -> Result<(), AppError> {
    conn.execute(
        "UPDATE ocr_queue SET status = 'done', completed_at = ?1, error = NULL WHERE id = ?2",
        params![now_ms(), queue_id],
    )?;
    Ok(())
}

/// Mark a job failed. Retries until `max_attempts` is exhausted.
pub fn fail_job(conn: &Connection, queue_id: i64, error: &str) -> Result<(), AppError> {
    conn.execute(
        "UPDATE ocr_queue SET status = CASE WHEN attempts >= max_attempts THEN 'failed' ELSE 'pending' END, \
         completed_at = ?1, error = ?2 WHERE id = ?3",
        params![now_ms(), error, queue_id],
    )?;
    Ok(())
}

/// Re-queue all failed jobs for another pass.
pub fn reset_failed_jobs(conn: &Connection) -> Result<u32, AppError> {
    let changed = conn.execute(
        "UPDATE ocr_queue SET status = 'pending', attempts = 0, error = NULL WHERE status = 'failed'",
        [],
    )?;
    Ok(changed as u32)
}

pub fn queue_status(conn: &Connection) -> Result<QueueStatus, AppError> {
    let mut pending = 0u32;
    let mut processing = 0u32;
    let mut done = 0u32;
    let mut failed = 0u32;
    let mut stmt = conn.prepare("SELECT status, COUNT(*) FROM ocr_queue GROUP BY status")?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
    })?;
    for row in rows {
        let (status, count) = row?;
        match status.as_str() {
            "pending" => pending = count as u32,
            "processing" => processing = count as u32,
            "done" => done = count as u32,
            "failed" => failed = count as u32,
            _ => {}
        }
    }
    Ok(QueueStatus {
        pending,
        processing,
        done,
        failed,
        is_running: false,
        is_paused: false,
    })
}

// ---------------------------------------------------------------------------
// Settings & stats
// ---------------------------------------------------------------------------

pub fn get_setting(conn: &Connection, key: &str) -> Result<Option<String>, AppError> {
    let value = conn
        .query_row(
            "SELECT value FROM settings WHERE key = ?1",
            params![key],
            |r| r.get(0),
        )
        .optional()?;
    Ok(value)
}

pub fn set_setting(conn: &Connection, key: &str, value: &str) -> Result<(), AppError> {
    conn.execute(
        "INSERT INTO settings (key, value, updated_at) VALUES (?1, ?2, ?3) \
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        params![key, value, now_ms()],
    )?;
    Ok(())
}

/// Delete a setting row outright (used for the app-lock credentials when the
/// user disables the lock — an empty value would linger as dead state).
pub fn delete_setting(conn: &Connection, key: &str) -> Result<(), AppError> {
    conn.execute("DELETE FROM settings WHERE key = ?1", params![key])?;
    Ok(())
}

pub fn get_all_settings(
    conn: &Connection,
) -> Result<std::collections::HashMap<String, String>, AppError> {
    let mut stmt = conn.prepare("SELECT key, value FROM settings")?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut settings = std::collections::HashMap::new();
    for row in rows {
        let (key, value) = row?;
        // Secrets are never sent to the frontend. The UI learns whether a key
        // is configured from `get_semantic_status`.
        if is_reserved_setting_key(&key) {
            continue;
        }
        settings.insert(key, value);
    }
    Ok(settings)
}

/// Setting keys whose value must never cross the IPC boundary or be logged.
/// Includes the on-device local-account rows: `local_account_users` holds
/// salted password hashes and `local_account_session` the signed-in user.
pub const SECRET_SETTING_KEYS: &[&str] = &[
    "jina_api_key",
    "powersync_token",
    "local_account_users",
    "local_account_session",
    // App-lock PIN credentials (salt + stretched hash JSON). The timeout
    // preference (`app_lock_timeout_minutes`) is NOT secret and stays a
    // normal readable setting.
    "app_lock_credentials",
];

/// Whether a settings key is secret or reserved: it must not be returned to
/// the frontend by `get_all_settings`, nor be writable through the generic
/// `set_setting` command (internal Rust code writes these keys directly via
/// [`set_setting`] in this module, which stays unguarded on purpose).
pub fn is_reserved_setting_key(key: &str) -> bool {
    SECRET_SETTING_KEYS.contains(&key)
        || key.starts_with("local_account_")
        || key.starts_with("local_user")
}

pub fn library_stats(conn: &Connection) -> Result<LibraryStats, AppError> {
    let total_images = count_images(conn)?;
    let (ocr_done, avg_confidence): (i64, Option<f64>) = conn.query_row(
        "SELECT COUNT(*), AVG(confidence_avg) FROM ocr_results o \
         JOIN images i ON i.id = o.image_id WHERE i.is_deleted = 0",
        [],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    let (ocr_pending, ocr_failed): (i64, i64) = conn.query_row(
        "SELECT \
           SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), \
           SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) \
         FROM ocr_queue",
        [],
        |row| {
            Ok((
                row.get::<_, Option<i64>>(0)?.unwrap_or(0),
                row.get::<_, Option<i64>>(1)?.unwrap_or(0),
            ))
        },
    )?;
    Ok(LibraryStats {
        total_images,
        ocr_done: ocr_done as u64,
        ocr_pending: ocr_pending as u64,
        ocr_failed: ocr_failed as u64,
        avg_confidence,
    })
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::migrations::migrate;
    use crate::db::open_in_memory;

    fn setup() -> Connection {
        let conn = open_in_memory().unwrap();
        migrate(&conn).unwrap();
        ensure_device(&conn, "Test Device", "linux").unwrap();
        conn
    }

    pub fn test_image(id: &str, hash: &str, path: &str) -> ImageRecord {
        ImageRecord {
            id: id.into(),
            device_id: get_device_id(),
            file_hash: hash.into(),
            file_path: path.into(),
            thumbnail_path: None,
            width: 100,
            height: 50,
            mime_type: "image/png".into(),
            file_size: 1024,
            created_at: 1_700_000_000_000,
            modified_at: 1_700_000_000_000,
            imported_at: 1_700_000_000_000,
            source: "import".into(),
            folder: Some("screenshots".into()),
            metadata: None,
            is_deleted: false,
            deleted_at: None,
        }
    }

    fn get_device_id() -> String {
        "test-device".into()
    }

    fn test_ocr(image_id: &str, text: &str, confidence: f64) -> OcrRecord {
        OcrRecord {
            image_id: image_id.into(),
            engine: "windows_ocr".into(),
            engine_version: None,
            full_text: text.into(),
            blocks: vec![OcrBlock {
                text: text.into(),
                bbox: [0.1, 0.1, 0.5, 0.2],
                confidence,
                language: Some("en".into()),
                reading_order: 0,
            }],
            languages: vec!["en".into()],
            processed_at: now_ms(),
            processing_time_ms: 42,
            confidence_avg: confidence,
            confidence_min: confidence,
            word_count: text.split_whitespace().count() as i64,
            line_count: 1,
            is_handwriting: false,
            is_structured: false,
            error: None,
        }
    }

    #[test]
    fn image_id_for_path_finds_one_row_per_path() {
        let conn = setup();
        let mut img = test_image("img-path", "hash-path", "/shots/Screenshot 1.png");
        img.device_id = ensure_device(&conn, "Test Device", "linux").unwrap();
        assert!(insert_image(&conn, &img).unwrap());

        assert_eq!(
            image_id_for_path(&conn, "/shots/Screenshot 1.png")
                .unwrap()
                .as_deref(),
            Some("img-path")
        );
        assert!(
            image_id_for_path(&conn, "/shots/Screenshot 2.png")
                .unwrap()
                .is_none()
        );

        // A soft-deleted image no longer counts: re-saving the file is allowed.
        conn.execute("UPDATE images SET is_deleted = 1 WHERE id = 'img-path'", [])
            .unwrap();
        assert!(
            image_id_for_path(&conn, "/shots/Screenshot 1.png")
                .unwrap()
                .is_none()
        );
    }

    #[test]
    fn insert_image_dedup_works() {
        let conn = setup();
        let mut img = test_image("img-1", "hash1", "/p/1.png");
        img.device_id = ensure_device(&conn, "Test Device", "linux").unwrap();
        assert!(insert_image(&conn, &img).unwrap());
        assert!(!insert_image(&conn, &img).unwrap(), "same hash must dedup");
        assert_eq!(count_images(&conn).unwrap(), 1);
    }

    #[test]
    fn reimporting_a_soft_deleted_image_brings_it_back() {
        let conn = setup();
        let device = ensure_device(&conn, "Test Device", "linux").unwrap();
        let mut img = test_image("img-1", "hash1", "/p/1.png");
        img.device_id = device.clone();
        assert!(insert_image(&conn, &img).unwrap());

        soft_delete_image(&conn, "img-1").unwrap();
        assert_eq!(count_images(&conn).unwrap(), 0, "deleted photos are hidden");

        // Re-import (the user picks the same folder again): same content hash,
        // new uuid, different path. The photo must come back instead of being
        // reported as a duplicate forever.
        let mut again = test_image("img-2", "hash1", "/moved/1.png");
        again.device_id = device.clone();
        assert!(
            insert_image(&conn, &again).unwrap(),
            "a soft-deleted photo must be restored on re-import"
        );
        assert_eq!(count_images(&conn).unwrap(), 1);
        assert_eq!(
            image_id_for_hash(&conn, &device, "hash1")
                .unwrap()
                .as_deref(),
            Some("img-1"),
            "the restored row keeps its id so its OCR text stays attached"
        );
        let restored = get_image(&conn, "img-1").unwrap().unwrap();
        assert_eq!(restored.file_path, "/moved/1.png");
        assert!(!restored.is_deleted);

        // A live row is still deduplicated.
        assert!(!insert_image(&conn, &again).unwrap());
        assert_eq!(count_images(&conn).unwrap(), 1);
    }

    #[test]
    fn enqueue_ocr_is_idempotent_while_a_job_is_pending() {
        let conn = setup();
        let device = ensure_device(&conn, "Test Device", "linux").unwrap();
        let mut img = test_image("img-1", "hash1", "/p/1.png");
        img.device_id = device;
        insert_image(&conn, &img).unwrap();

        enqueue_ocr(&conn, "img-1", 0).unwrap();
        enqueue_ocr(&conn, "img-1", 10).unwrap();
        let rows: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM ocr_queue WHERE image_id = 'img-1'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(rows, 1, "re-importing must not stack duplicate OCR jobs");

        // Once the image has readable text, a re-import must not queue it again.
        upsert_ocr(&conn, &test_ocr("img-1", "hello", 0.9)).unwrap();
        conn.execute("UPDATE ocr_queue SET status = 'done'", [])
            .unwrap();
        enqueue_ocr(&conn, "img-1", 0).unwrap();
        let pending: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM ocr_queue WHERE image_id = 'img-1' AND status = 'pending'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(pending, 0, "an image with OCR text needs no new job");
    }

    #[test]
    fn fts5_triggers_fire_on_insert_update_delete() {
        let conn = setup();
        let mut img = test_image("img-1", "hash1", "/p/1.png");
        img.device_id = ensure_device(&conn, "Test Device", "linux").unwrap();
        insert_image(&conn, &img).unwrap();

        upsert_ocr(&conn, &test_ocr("img-1", "hello world from wifi", 0.95)).unwrap();
        let hits: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM image_search WHERE image_search MATCH 'hello'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(hits, 1);

        // Update re-indexes old terms away.
        upsert_ocr(&conn, &test_ocr("img-1", "goodbye world", 0.9)).unwrap();
        let hello: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM image_search WHERE image_search MATCH 'hello'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(hello, 0, "old terms must be removed on update");
        let goodbye: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM image_search WHERE image_search MATCH 'goodbye'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(goodbye, 1);

        // Delete clears the index row.
        conn.execute("DELETE FROM ocr_results WHERE image_id = 'img-1'", [])
            .unwrap();
        let after: i64 = conn
            .query_row("SELECT COUNT(*) FROM image_search", [], |r| r.get(0))
            .unwrap();
        assert_eq!(after, 0);
    }

    #[test]
    fn queue_claims_by_priority_and_completes() {
        let mut conn = setup();
        let device = ensure_device(&conn, "Test Device", "linux").unwrap();
        for (id, hash, path) in [
            ("img-1", "h1", "/p/1.png"),
            ("img-2", "h2", "/p/2.png"),
            ("img-3", "h3", "/p/3.png"),
        ] {
            let mut img = test_image(id, hash, path);
            img.device_id = device.clone();
            insert_image(&conn, &img).unwrap();
        }
        enqueue_ocr(&conn, "img-1", 0).unwrap();
        enqueue_ocr(&conn, "img-2", 10).unwrap();
        enqueue_ocr(&conn, "img-3", 5).unwrap();

        let first = claim_next_job(&mut conn, vec!["en".into()])
            .unwrap()
            .unwrap();
        assert_eq!(first.image_id, "img-2", "highest priority first");
        complete_job(&conn, first.queue_id).unwrap();

        // img-3 (priority 5) is retried before img-1 (priority 0) until its
        // attempts are exhausted.
        for expected_failures in 1..=3 {
            let job = claim_next_job(&mut conn, vec!["en".into()])
                .unwrap()
                .unwrap();
            assert_eq!(job.image_id, "img-3", "failure {expected_failures}");
            fail_job(&conn, job.queue_id, "engine unavailable").unwrap();
        }
        assert_eq!(queue_status(&conn).unwrap().failed, 1);

        let last = claim_next_job(&mut conn, vec!["en".into()])
            .unwrap()
            .unwrap();
        assert_eq!(last.image_id, "img-1");
        complete_job(&conn, last.queue_id).unwrap();
        assert!(
            claim_next_job(&mut conn, vec!["en".into()])
                .unwrap()
                .is_none()
        );

        let status = queue_status(&conn).unwrap();
        assert_eq!(status.done, 2);
        assert_eq!(status.pending, 0);
    }

    #[test]
    fn stale_processing_row_is_recovered() {
        let mut conn = setup();
        let device = ensure_device(&conn, "Test Device", "linux").unwrap();
        let mut img = test_image("stale-1", "stale-hash", "/p/stale.png");
        img.device_id = device;
        insert_image(&conn, &img).unwrap();
        enqueue_ocr(&conn, "stale-1", 0).unwrap();

        let queued = claim_next_job(&mut conn, vec!["en".into()])
            .unwrap()
            .unwrap();
        conn.execute(
            "UPDATE ocr_queue SET started_at = ?1 WHERE id = ?2",
            params![now_ms() - 16 * 60 * 1000, queued.queue_id],
        )
        .unwrap();

        let recovered = claim_next_job(&mut conn, vec!["en".into()])
            .unwrap()
            .expect("stale row should be reclaimed");
        assert_eq!(recovered.image_id, "stale-1");
    }

    #[test]
    fn startup_recovery_requeues_recent_interrupted_jobs_only() {
        let conn = setup();
        let device = ensure_device(&conn, "Test Device", "linux").unwrap();
        for (id, hash) in [
            ("interrupted", "hash-interrupted"),
            ("pending", "hash-pending"),
            ("done", "hash-done"),
            ("failed", "hash-failed"),
        ] {
            let mut img = test_image(id, hash, &format!("/p/{id}.png"));
            img.device_id = device.clone();
            insert_image(&conn, &img).unwrap();
            enqueue_ocr(&conn, id, 0).unwrap();
        }

        // Simulate a process crash very recently. Startup recovery must not
        // depend on the stale-claim timeout elapsed by the next invocation.
        conn.execute(
            "UPDATE ocr_queue SET status = 'processing', started_at = ?1 WHERE image_id = 'interrupted'",
            params![now_ms()],
        )
        .unwrap();
        conn.execute(
            "UPDATE ocr_queue SET status = 'done' WHERE image_id = 'done'",
            [],
        )
        .unwrap();
        conn.execute(
            "UPDATE ocr_queue SET status = 'failed' WHERE image_id = 'failed'",
            [],
        )
        .unwrap();

        assert_eq!(recover_interrupted_ocr_jobs(&conn).unwrap(), 1);
        assert_eq!(recover_interrupted_ocr_jobs(&conn).unwrap(), 0);

        let (recovered_status, started_at): (String, Option<i64>) = conn
            .query_row(
                "SELECT status, started_at FROM ocr_queue WHERE image_id = 'interrupted'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(recovered_status, "pending");
        assert_eq!(started_at, None);

        for (image_id, expected_status) in [
            ("pending", "pending"),
            ("done", "done"),
            ("failed", "failed"),
        ] {
            let status: String = conn
                .query_row(
                    "SELECT status FROM ocr_queue WHERE image_id = ?1",
                    params![image_id],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(status, expected_status);
        }
    }

    #[test]
    fn soft_delete_hides_from_listing() {
        let conn = setup();
        let mut img = test_image("img-1", "hash1", "/p/1.png");
        img.device_id = ensure_device(&conn, "Test Device", "linux").unwrap();
        insert_image(&conn, &img).unwrap();
        soft_delete_image(&conn, "img-1").unwrap();
        assert!(list_images(&conn, 10, 0).unwrap().is_empty());
        assert!(get_image(&conn, "img-1").unwrap().unwrap().is_deleted);
    }

    #[test]
    fn update_image_path_changes_path_and_modified_at() {
        let conn = setup();
        let mut img = test_image("img-1", "hash1", "/p/1.png");
        img.device_id = ensure_device(&conn, "Test Device", "linux").unwrap();
        insert_image(&conn, &img).unwrap();

        update_image_path(&conn, "img-1", "/p/renamed.png").unwrap();
        let updated = get_image(&conn, "img-1").unwrap().unwrap();
        assert_eq!(updated.file_path, "/p/renamed.png");
        assert!(updated.modified_at >= img.modified_at);
    }
}
