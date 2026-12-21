//! On-device EmbeddingGemma text embeddings (migration 010): storage +
//! exact cosine scan.
//!
//! The webview computes the prefixed, MRL-truncated, normalized vectors
//! (see `src/lib/embeddinggemma/`); this module owns persistence and
//! ranking so no second model runtime is needed in Rust. Blobs are
//! little-endian f32 vectors, L2-normalized at write time, so cosine
//! similarity is a plain dot product. This is the offline counterpart of
//! the Jina text channel — same fusion path, no network.

use rusqlite::{Connection, params};

use crate::db::queries::now_ms;
use crate::error::AppError;

/// One ranked hit from a local meaning search.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalMeaningMatch {
    pub image_id: String,
    pub score: f32,
}

/// Bytes → f32 slice (little-endian). Length must be a multiple of 4.
pub fn blob_to_vec(blob: &[u8]) -> Vec<f32> {
    blob.chunks_exact(4)
        .map(|chunk| f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]))
        .collect()
}

/// f32 slice → little-endian bytes.
fn vec_to_blob(vector: &[f32]) -> Vec<u8> {
    let mut out = Vec::with_capacity(vector.len() * 4);
    for value in vector {
        out.extend_from_slice(&value.to_le_bytes());
    }
    out
}

/// L2-normalize in place; returns the norm (0 for an all-zero vector).
fn normalize(vector: &mut [f32]) -> f32 {
    let norm = vector.iter().map(|v| v * v).sum::<f32>().sqrt();
    if norm > 0.0 {
        for value in vector.iter_mut() {
            *value /= norm;
        }
    }
    norm
}

/// Store (or replace) one image's meaning embedding. The vector is
/// normalized here so callers cannot persist unnormalized rows by accident.
pub fn save_embedding(
    conn: &Connection,
    image_id: &str,
    model_id: &str,
    embedding: &[f32],
    content_sha256: &str,
) -> Result<(), AppError> {
    if embedding.is_empty() || embedding.len() > 8192 {
        return Err(AppError::InvalidInput(
            "embedding dimensions out of range".into(),
        ));
    }
    let mut normalized = embedding.to_vec();
    if normalize(&mut normalized) == 0.0 {
        return Err(AppError::InvalidInput(
            "embedding vector is all zeros".into(),
        ));
    }
    conn.execute(
        "INSERT INTO local_meaning_embeddings (image_id, model_id, dimensions, embedding, content_sha256, updated_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?6) \
         ON CONFLICT(image_id) DO UPDATE SET model_id = excluded.model_id, \
           dimensions = excluded.dimensions, embedding = excluded.embedding, \
           content_sha256 = excluded.content_sha256, updated_at = excluded.updated_at",
        params![
            image_id,
            model_id,
            normalized.len() as i64,
            vec_to_blob(&normalized),
            content_sha256,
            now_ms()
        ],
    )?;
    Ok(())
}

/// Exact cosine scan: top `limit` live images by dot product with the
/// (normalized internally) query vector. Rows whose dimensions differ from
/// the query (a different model generation) are skipped, never compared
/// across spaces.
pub fn search_by_embedding(
    conn: &Connection,
    query: &[f32],
    limit: usize,
) -> Result<Vec<LocalMeaningMatch>, AppError> {
    if query.is_empty() {
        return Ok(Vec::new());
    }
    let mut needle = query.to_vec();
    if normalize(&mut needle) == 0.0 {
        return Ok(Vec::new());
    }
    let mut stmt = conn.prepare(
        "SELECT le.image_id, le.embedding, le.dimensions FROM local_meaning_embeddings le \
         JOIN images i ON i.id = le.image_id WHERE i.is_deleted = 0",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, Vec<u8>>(1)?,
            row.get::<_, i64>(2)?,
        ))
    })?;
    let mut scored: Vec<LocalMeaningMatch> = Vec::new();
    for row in rows {
        let (image_id, blob, dimensions) = row?;
        if dimensions as usize != needle.len() {
            continue; // a different model's vectors are not comparable
        }
        let vector = blob_to_vec(&blob);
        if vector.len() != needle.len() {
            continue;
        }
        let score: f32 = vector.iter().zip(&needle).map(|(a, b)| a * b).sum();
        scored.push(LocalMeaningMatch { image_id, score });
    }
    scored.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.image_id.cmp(&b.image_id))
    });
    scored.truncate(limit.max(1));
    Ok(scored)
}

/// How many live images have a local meaning embedding.
pub fn indexed_count(conn: &Connection) -> Result<i64, AppError> {
    Ok(conn.query_row(
        "SELECT COUNT(*) FROM local_meaning_embeddings le \
         JOIN images i ON i.id = le.image_id WHERE i.is_deleted = 0",
        [],
        |row| row.get(0),
    )?)
}

/// Delete every local meaning embedding. Returns rows removed.
pub fn clear_embeddings(conn: &Connection) -> Result<i64, AppError> {
    Ok(conn.execute("DELETE FROM local_meaning_embeddings", [])? as i64)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::queries::ensure_device;

    fn test_conn() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::configure(&conn).unwrap();
        crate::db::migrations::migrate(&conn).unwrap();
        let device = ensure_device(&conn, "Test", "windows").unwrap();
        for id in ["a", "b", "c"] {
            conn.execute(
                "INSERT INTO images (id, device_id, file_hash, file_path, width, height, \
                 mime_type, file_size, created_at, modified_at, source) \
                 VALUES (?1, ?2, ?3, '/p/x.jpg', 1, 1, 'image/jpeg', 1, 1000, 1000, 'import')",
                params![id, device, format!("h-{id}")],
            )
            .unwrap();
        }
        conn
    }

    #[test]
    fn cosine_scan_ranks_by_direction_and_skips_soft_deleted() {
        let conn = test_conn();
        save_embedding(&conn, "a", "embeddinggemma", &[1.0, 0.0], "ha").unwrap();
        save_embedding(&conn, "b", "embeddinggemma", &[0.0, 5.0], "hb").unwrap(); // normalized on write
        save_embedding(&conn, "c", "embeddinggemma", &[0.71, 0.71], "hc").unwrap();
        conn.execute("UPDATE images SET is_deleted = 1 WHERE id = 'b'", [])
            .unwrap();

        let hits = search_by_embedding(&conn, &[2.0, 0.0], 10).unwrap();
        let ids: Vec<&str> = hits.iter().map(|hit| hit.image_id.as_str()).collect();
        assert_eq!(ids, vec!["a", "c"]);
        assert!((hits[0].score - 1.0).abs() < 1e-6);
        assert_eq!(indexed_count(&conn).unwrap(), 2, "soft-deleted b excluded");
    }

    #[test]
    fn mismatched_dimensions_and_bad_vectors_are_rejected() {
        let conn = test_conn();
        save_embedding(&conn, "a", "embeddinggemma", &[1.0, 0.0, 0.0], "ha").unwrap();
        // Query in a different dimension space never matches.
        assert!(
            search_by_embedding(&conn, &[1.0, 0.0], 10)
                .unwrap()
                .is_empty()
        );
        assert!(save_embedding(&conn, "a", "embeddinggemma", &[0.0, 0.0], "h").is_err());
        assert!(save_embedding(&conn, "a", "embeddinggemma", &[], "h").is_err());
    }

    #[test]
    fn clear_removes_everything() {
        let conn = test_conn();
        save_embedding(&conn, "a", "embeddinggemma", &[1.0, 0.0], "ha").unwrap();
        assert_eq!(clear_embeddings(&conn).unwrap(), 1);
        assert_eq!(indexed_count(&conn).unwrap(), 0);
    }
}
