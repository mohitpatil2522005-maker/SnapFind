//! SQL for semantic/visual embeddings (`image_embeddings`, `embedding_queue`).
//! See migration `004_semantic.sql` and `docs/semantic-search-jina.md`.

use rusqlite::{Connection, params};

use super::semantic_models::{EmbeddingJob, EmbeddingKind, SemanticCounts};
use crate::db::queries::{get_setting, now_ms};
use crate::error::AppError;

/// Maximum failed attempts before a job is left in `failed` (retryable from
/// the settings panel).
const MAX_ATTEMPTS: i64 = 3;

/// Queue one image for embedding. Idempotent: a `pending`/`processing` row is
/// left alone so a second OCR pass does not restart an in-flight job.
pub fn enqueue_embedding(
    conn: &Connection,
    image_id: &str,
    kind: EmbeddingKind,
) -> Result<(), AppError> {
    enqueue_embedding_with_priority(conn, image_id, kind, 0)
}

pub fn enqueue_embedding_with_priority(
    conn: &Connection,
    image_id: &str,
    kind: EmbeddingKind,
    priority: i64,
) -> Result<(), AppError> {
    conn.execute(
        "INSERT INTO embedding_queue (image_id, kind, priority, status, created_at, updated_at) \
         VALUES (?1, ?2, ?3, 'pending', ?4, ?4) \
         ON CONFLICT(image_id, kind) DO UPDATE SET \
           priority = MAX(embedding_queue.priority, excluded.priority), \
           status = CASE WHEN embedding_queue.status IN ('pending', 'processing') \
                         THEN embedding_queue.status ELSE 'pending' END, \
           last_error = NULL, \
           updated_at = excluded.updated_at",
        params![image_id, kind.as_str(), priority, now_ms()],
    )?;
    Ok(())
}

/// Queue every image that can be embedded. Returns the number of rows
/// inserted or refreshed.
pub fn enqueue_all(conn: &Connection, kind: EmbeddingKind) -> Result<u32, AppError> {
    let sql = match kind {
        EmbeddingKind::Text => {
            "INSERT INTO embedding_queue (image_id, kind, priority, status, created_at, updated_at) \
             SELECT i.id, 'text', 0, 'pending', ?1, ?1 \
             FROM images AS i JOIN ocr_results AS o ON o.image_id = i.id \
             WHERE i.is_deleted = 0 AND TRIM(o.full_text) <> '' \
             ON CONFLICT(image_id, kind) DO UPDATE SET \
               status = 'pending', last_error = NULL, attempts = 0, updated_at = excluded.updated_at"
        }
        EmbeddingKind::Image => {
            "INSERT INTO embedding_queue (image_id, kind, priority, status, created_at, updated_at) \
             SELECT id, 'image', 0, 'pending', ?1, ?1 FROM images WHERE is_deleted = 0 \
             ON CONFLICT(image_id, kind) DO UPDATE SET \
               status = 'pending', last_error = NULL, attempts = 0, updated_at = excluded.updated_at"
        }
    };
    let changed = conn.execute(sql, params![now_ms()])?;
    Ok(changed as u32)
}

/// Atomically claim up to `limit` pending jobs of one kind.
pub fn claim_jobs(
    conn: &mut Connection,
    kind: EmbeddingKind,
    limit: usize,
) -> Result<Vec<EmbeddingJob>, AppError> {
    let tx = conn.transaction()?;

    let jobs = {
        let mut stmt = tx.prepare(
            "SELECT q.image_id, i.file_path, i.thumbnail_path, COALESCE(o.full_text, '') \
             FROM embedding_queue AS q \
             JOIN images AS i ON i.id = q.image_id \
             LEFT JOIN ocr_results AS o ON o.image_id = i.id \
             WHERE q.kind = ?1 AND q.status = 'pending' AND i.is_deleted = 0 \
               AND (?1 = 'image' OR TRIM(COALESCE(o.full_text, '')) <> '') \
             ORDER BY q.priority DESC, q.created_at ASC \
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![kind.as_str(), limit as i64], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, String>(3)?,
            ))
        })?;
        rows.collect::<rusqlite::Result<Vec<_>>>()?
    };

    let mut claimed = Vec::with_capacity(jobs.len());
    for (image_id, file_path, thumbnail_path, full_text) in jobs {
        tx.execute(
            "UPDATE embedding_queue SET status = 'processing', updated_at = ?3 \
             WHERE image_id = ?1 AND kind = ?2",
            params![image_id, kind.as_str(), now_ms()],
        )?;
        claimed.push(EmbeddingJob {
            image_id,
            kind,
            file_path,
            thumbnail_path,
            full_text,
        });
    }

    tx.commit()?;
    Ok(claimed)
}

/// Persist one vector. `vector` is expected to be L2-normalised already.
pub fn upsert_embedding(
    conn: &Connection,
    image_id: &str,
    kind: EmbeddingKind,
    model: &str,
    source_hash: &str,
    vector: &[f32],
) -> Result<(), AppError> {
    let blob = super::super::jina::vector::to_blob(vector);
    conn.execute(
        "INSERT INTO image_embeddings \
           (image_id, kind, model, dimensions, source_hash, vector, created_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) \
         ON CONFLICT(image_id, kind) DO UPDATE SET \
           model = excluded.model, dimensions = excluded.dimensions, \
           source_hash = excluded.source_hash, vector = excluded.vector, \
           created_at = excluded.created_at",
        params![
            image_id,
            kind.as_str(),
            model,
            vector.len() as i64,
            source_hash,
            blob,
            now_ms(),
        ],
    )?;
    mark_done(conn, image_id, kind)?;
    Ok(())
}

pub fn mark_done(conn: &Connection, image_id: &str, kind: EmbeddingKind) -> Result<(), AppError> {
    conn.execute(
        "UPDATE embedding_queue SET status = 'done', last_error = NULL, updated_at = ?3 \
         WHERE image_id = ?1 AND kind = ?2",
        params![image_id, kind.as_str(), now_ms()],
    )?;
    Ok(())
}

/// Record a failure. Jobs below `MAX_ATTEMPTS` return to `pending` so the next
/// run retries them; after that they stay `failed` until retried manually.
pub fn mark_failed(
    conn: &Connection,
    image_id: &str,
    kind: EmbeddingKind,
    error: &str,
) -> Result<(), AppError> {
    conn.execute(
        "UPDATE embedding_queue SET \
           attempts = attempts + 1, \
           status = CASE WHEN attempts + 1 >= ?4 THEN 'failed' ELSE 'pending' END, \
           last_error = ?3, updated_at = ?5 \
         WHERE image_id = ?1 AND kind = ?2",
        params![
            image_id,
            kind.as_str(),
            truncate(error, 500),
            MAX_ATTEMPTS,
            now_ms()
        ],
    )?;
    Ok(())
}

/// Crash recovery: jobs left in `processing` go back to `pending`.
pub fn reset_processing(conn: &Connection) -> Result<u32, AppError> {
    let changed = conn.execute(
        "UPDATE embedding_queue SET status = 'pending' WHERE status = 'processing'",
        [],
    )?;
    Ok(changed as u32)
}

/// Re-arm failed jobs (settings panel "Retry failed").
pub fn reset_failed(conn: &Connection) -> Result<u32, AppError> {
    let changed = conn.execute(
        "UPDATE embedding_queue SET status = 'pending', attempts = 0, last_error = NULL \
         WHERE status = 'failed'",
        [],
    )?;
    Ok(changed as u32)
}

pub fn counts(conn: &Connection) -> Result<SemanticCounts, AppError> {
    let row = conn.query_row(
        "SELECT \
           (SELECT COUNT(*) FROM image_embeddings WHERE kind = 'text'), \
           (SELECT COUNT(*) FROM image_embeddings WHERE kind = 'image'), \
           (SELECT COUNT(*) FROM embedding_queue \
              WHERE status IN ('pending', 'processing') AND kind = 'text'), \
           (SELECT COUNT(*) FROM embedding_queue \
              WHERE status IN ('pending', 'processing') AND kind = 'image'), \
           (SELECT COUNT(*) FROM embedding_queue WHERE status = 'failed' AND kind = 'text'), \
           (SELECT COUNT(*) FROM embedding_queue WHERE status = 'failed' AND kind = 'image')",
        [],
        |row| {
            Ok(SemanticCounts {
                text_indexed: row.get(0)?,
                image_indexed: row.get(1)?,
                text_pending: row.get(2)?,
                image_pending: row.get(3)?,
                text_failed: row.get(4)?,
                image_failed: row.get(5)?,
            })
        },
    )?;
    Ok(row)
}

/// All vectors of one kind, decoded. Used to hydrate the in-memory cache.
pub fn load_vectors(
    conn: &Connection,
    kind: EmbeddingKind,
) -> Result<Vec<(String, Vec<f32>)>, AppError> {
    let mut stmt = conn.prepare("SELECT image_id, vector FROM image_embeddings WHERE kind = ?1")?;
    let rows = stmt.query_map(params![kind.as_str()], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, Vec<u8>>(1)?))
    })?;
    let mut out = Vec::new();
    for row in rows {
        let (image_id, blob) = row?;
        if let Ok(vector) = super::super::jina::vector::from_blob(&blob) {
            out.push((image_id, vector));
        }
    }
    Ok(out)
}

/// Cheap change stamp: the newest embedding write of a kind.
pub fn vector_stamp(conn: &Connection, kind: EmbeddingKind) -> Result<i64, AppError> {
    let stamp: i64 = conn.query_row(
        "SELECT COALESCE(MAX(created_at), 0) FROM image_embeddings WHERE kind = ?1",
        params![kind.as_str()],
        |row| row.get(0),
    )?;
    Ok(stamp)
}

pub fn purge(conn: &Connection) -> Result<(), AppError> {
    conn.execute("DELETE FROM image_embeddings", [])?;
    conn.execute("DELETE FROM embedding_queue", [])?;
    Ok(())
}

pub fn set_last_error(conn: &Connection, error: Option<&str>) -> Result<(), AppError> {
    let value = error.unwrap_or("");
    conn.execute(
        "INSERT INTO settings (key, value, updated_at) VALUES ('jina_last_error', ?1, ?2) \
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        params![truncate(value, 500), now_ms()],
    )?;
    Ok(())
}

pub fn last_error(conn: &Connection) -> Result<Option<String>, AppError> {
    let value = get_setting(conn, "jina_last_error")?;
    Ok(value.filter(|v| !v.trim().is_empty()))
}

fn truncate(value: &str, max_chars: usize) -> String {
    value.chars().take(max_chars).collect()
}

/// Delete stale vectors whose source no longer exists (image deleted, OCR
/// text cleared). Called before a rebuild.
pub fn prune_orphans(conn: &Connection) -> Result<u32, AppError> {
    let changed = conn.execute(
        "DELETE FROM image_embeddings WHERE image_id NOT IN (SELECT id FROM images WHERE is_deleted = 0)",
        [],
    )?;
    Ok(changed as u32)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{configure, migrations::migrate};

    fn db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        configure(&conn).unwrap();
        migrate(&conn).unwrap();
        conn.execute(
            "INSERT INTO devices (id, name, platform) VALUES ('dev1', 'Test', 'windows')",
            [],
        )
        .unwrap();
        for (id, text) in [("img_text", Some("invoice total 42")), ("img_empty", None)] {
            conn.execute(
                "INSERT INTO images (
                    id, device_id, file_hash, file_path, width, height, mime_type,
                    file_size, created_at, modified_at, source, folder
                 ) VALUES (?1, 'dev1', ?2, ?3, 10, 10, 'image/png', 100, 1, 1, 'import', 'Docs')",
                params![id, format!("hash_{id}"), format!("{id}.png")],
            )
            .unwrap();
            if let Some(text) = text {
                conn.execute(
                    "INSERT INTO ocr_results (
                        image_id, engine, full_text, blocks, languages,
                        processing_time_ms, confidence_avg, confidence_min,
                        word_count, line_count
                     ) VALUES (?1, 'tesseract', ?2, '[]', '[\"en\"]', 1, 0.9, 0.9, 3, 1)",
                    params![id, text],
                )
                .unwrap();
            }
        }
        conn
    }

    fn enqueued(conn: &Connection) -> Vec<(String, String)> {
        let mut stmt = conn
            .prepare("SELECT image_id, kind FROM embedding_queue ORDER BY image_id, kind")
            .unwrap();
        let rows = stmt
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .unwrap();
        rows.collect::<rusqlite::Result<_>>().unwrap()
    }

    #[test]
    fn queue_is_idempotent_and_keeps_inflight_jobs() {
        let conn = db();
        enqueue_embedding(&conn, "img_text", EmbeddingKind::Text).unwrap();
        enqueue_embedding(&conn, "img_text", EmbeddingKind::Text).unwrap();
        assert_eq!(enqueued(&conn).len(), 1);

        conn.execute(
            "UPDATE embedding_queue SET status = 'processing' WHERE image_id = 'img_text'",
            [],
        )
        .unwrap();
        enqueue_embedding_with_priority(&conn, "img_text", EmbeddingKind::Text, 9).unwrap();
        let status: String = conn
            .query_row(
                "SELECT status FROM embedding_queue WHERE image_id = 'img_text'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(status, "processing", "an in-flight job must not restart");
        let priority: i64 = conn
            .query_row(
                "SELECT priority FROM embedding_queue WHERE image_id = 'img_text'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(priority, 9, "priority is raised, never lowered");
    }

    #[test]
    fn enqueue_all_skips_images_without_ocr_text() {
        let conn = db();
        enqueue_all(&conn, EmbeddingKind::Text).unwrap();
        assert_eq!(
            enqueued(&conn),
            vec![("img_text".to_string(), "text".to_string())]
        );

        enqueue_all(&conn, EmbeddingKind::Image).unwrap();
        let image_jobs = enqueued(&conn)
            .into_iter()
            .filter(|(_, kind)| kind == "image")
            .count();
        assert_eq!(image_jobs, 2, "every live image gets an image vector job");
    }

    #[test]
    fn claim_moves_jobs_to_processing_and_hydrates_paths() {
        let mut conn = db();
        enqueue_embedding(&conn, "img_text", EmbeddingKind::Text).unwrap();
        enqueue_embedding(&conn, "img_empty", EmbeddingKind::Text).unwrap();

        let jobs = claim_jobs(&mut conn, EmbeddingKind::Text, 10).unwrap();
        assert_eq!(jobs.len(), 1, "the empty-text image is not claimable");
        assert_eq!(jobs[0].image_id, "img_text");
        assert_eq!(jobs[0].full_text, "invoice total 42");
        assert_eq!(jobs[0].file_path, "img_text.png");

        let pending: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM embedding_queue WHERE status = 'processing'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(pending, 1);
        assert!(
            claim_jobs(&mut conn, EmbeddingKind::Text, 10)
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn upsert_writes_vectors_and_counts() {
        let conn = db();
        enqueue_embedding(&conn, "img_text", EmbeddingKind::Text).unwrap();
        upsert_embedding(
            &conn,
            "img_text",
            EmbeddingKind::Text,
            "jina-embeddings-v5-text-small",
            "hash",
            &[0.6, 0.8],
        )
        .unwrap();

        let counts = counts(&conn).unwrap();
        assert_eq!(counts.text_indexed, 1);
        assert_eq!(counts.image_indexed, 0);
        assert_eq!(counts.text_pending, 0, "upsert marks the job done");
        assert_eq!(counts.pending_for(true, true), 0);

        let vectors = load_vectors(&conn, EmbeddingKind::Text).unwrap();
        assert_eq!(vectors.len(), 1);
        assert_eq!(vectors[0].0, "img_text");
        assert!((vectors[0].1[0] - 0.6).abs() < 1e-6);
        assert!(vector_stamp(&conn, EmbeddingKind::Text).unwrap() > 0);
    }

    #[test]
    fn failures_retry_then_stick_until_reset() {
        let conn = db();
        enqueue_embedding(&conn, "img_text", EmbeddingKind::Text).unwrap();

        for attempt in 1..=MAX_ATTEMPTS {
            mark_failed(&conn, "img_text", EmbeddingKind::Text, "boom").unwrap();
            let (status, attempts): (String, i64) = conn
                .query_row(
                    "SELECT status, attempts FROM embedding_queue WHERE image_id = 'img_text'",
                    [],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .unwrap();
            assert_eq!(attempts, attempt);
            if attempt < MAX_ATTEMPTS {
                assert_eq!(status, "pending");
            } else {
                assert_eq!(status, "failed");
            }
        }
        assert_eq!(counts(&conn).unwrap().text_failed, 1);

        assert_eq!(reset_failed(&conn).unwrap(), 1);
        let counts = counts(&conn).unwrap();
        assert_eq!(counts.text_failed, 0);
        assert_eq!(counts.text_pending, 1);
    }

    #[test]
    fn reset_processing_recovers_interrupted_jobs() {
        let conn = db();
        enqueue_embedding(&conn, "img_text", EmbeddingKind::Text).unwrap();
        conn.execute("UPDATE embedding_queue SET status = 'processing'", [])
            .unwrap();
        assert_eq!(reset_processing(&conn).unwrap(), 1);
        assert_eq!(counts(&conn).unwrap().text_pending, 1);
    }

    #[test]
    fn purge_and_prune_clear_vectors() {
        let conn = db();
        enqueue_embedding(&conn, "img_text", EmbeddingKind::Text).unwrap();
        upsert_embedding(&conn, "img_text", EmbeddingKind::Text, "m", "h", &[1.0]).unwrap();

        assert_eq!(prune_orphans(&conn).unwrap(), 0, "img_text still exists");
        purge(&conn).unwrap();
        let counts = counts(&conn).unwrap();
        assert_eq!(counts.text_indexed, 0);
        assert_eq!(counts.pending_for(true, true), 0);
    }
}
