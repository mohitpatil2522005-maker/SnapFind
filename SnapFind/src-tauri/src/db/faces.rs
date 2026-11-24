//! Face storage, similarity search and "People" clustering (migration 006).
//!
//! The app never computes embeddings in Rust: the webview runs InsightFace
//! buffalo_l detection plus ArcFace 512-d recognition through ONNX Runtime Web.
//! to `commands::faces::save_face_scan`. This module is the storage and maths
//! layer: vectors, cosine similarity, nearest-neighbour lookup and the greedy
//! seed/centroid clustering that turns faces into named people.
//!
//! Face templates are biometric data. Everything stays in the local database and
//! `face_search_enabled` (default `false`) gates the whole feature.

use std::collections::HashMap;

use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::models::ImageRecord;
use super::queries::{get_images, get_setting, list_images, now_ms};
use crate::error::AppError;

/// Setting that turns the feature on (opt-in, like the other AI features).
pub const SETTING_ENABLED: &str = "face_search_enabled";
/// Cosine threshold for "same person". ArcFace uses configurable cosine similarity;
/// clustering uses it as a floor and the setting can raise it.
pub const SETTING_THRESHOLD: &str = "face_person_threshold";
pub const DEFAULT_THRESHOLD: f32 = 0.36;
/// A person needs at least two faces before we show them in the People list.
pub const MIN_PERSON_FACES: usize = 2;
/// Embedding length written by ArcFace buffalo_l.
pub const EMBEDDING_DIMS: usize = 512;
pub const FACE_MODEL_NAME: &str = "insightface-buffalo-l";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceBox {
    pub id: String,
    pub image_id: String,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    pub det_score: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewFace {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    pub det_score: f32,
    /// L2-normalized ArcFace descriptor (512 values).
    pub embedding: Vec<f32>,
}

#[derive(Debug, Clone)]
pub struct StoredFace {
    pub box_: FaceBox,
    pub embedding: Vec<f32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceMatch {
    pub face_id: String,
    pub image_id: String,
    pub similarity: f32,
    pub image: ImageRecord,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceStatus {
    pub enabled: bool,
    pub threshold: f32,
    pub total_images: u64,
    pub scanned_images: u64,
    pub pending_images: u64,
    pub faces: u64,
    pub people: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonSummary {
    pub id: String,
    pub name: Option<String>,
    pub kind: String,
    pub faces: u32,
    pub images: u32,
    pub cover_face_id: Option<String>,
    pub cover_image_id: Option<String>,
    /// Box of the cover face, so the UI can crop it out of `cover_image_id`.
    pub cover: Option<FaceBox>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PeopleReport {
    pub threshold: f32,
    pub people: u32,
    pub faces_grouped: u32,
    pub faces_alone: u32,
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

pub fn enabled(conn: &Connection) -> bool {
    get_setting(conn, SETTING_ENABLED)
        .ok()
        .flatten()
        .map(|value| value == "true" || value == "1")
        .unwrap_or(false)
}

pub fn threshold(conn: &Connection) -> f32 {
    get_setting(conn, SETTING_THRESHOLD)
        .ok()
        .flatten()
        .and_then(|value| value.parse::<f32>().ok())
        .map(clamp_threshold)
        .unwrap_or(DEFAULT_THRESHOLD)
}

pub fn clamp_threshold(value: f32) -> f32 {
    if value.is_finite() {
        value.clamp(0.20, 0.70)
    } else {
        DEFAULT_THRESHOLD
    }
}

// ---------------------------------------------------------------------------
// Vectors
// ---------------------------------------------------------------------------

pub fn cosine(a: &[f32], b: &[f32]) -> f32 {
    if a.len() != b.len() || a.is_empty() {
        return 0.0;
    }
    let mut dot = 0.0f32;
    let mut na = 0.0f32;
    let mut nb = 0.0f32;
    for (x, y) in a.iter().zip(b.iter()) {
        dot += x * y;
        na += x * x;
        nb += y * y;
    }
    if na <= 0.0 || nb <= 0.0 {
        return 0.0;
    }
    (dot / (na.sqrt() * nb.sqrt())).clamp(-1.0, 1.0)
}

pub fn normalize(vector: &mut [f32]) -> bool {
    let norm = vector.iter().map(|v| v * v).sum::<f32>().sqrt();
    if !norm.is_finite() || norm <= 0.0 {
        return false;
    }
    for value in vector.iter_mut() {
        *value /= norm;
    }
    true
}

fn encode(vector: &[f32]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(vector.len() * 4);
    for value in vector {
        bytes.extend_from_slice(&value.to_le_bytes());
    }
    bytes
}

fn decode(bytes: &[u8]) -> Vec<f32> {
    bytes
        .chunks_exact(4)
        .map(|chunk| f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]))
        .collect()
}

// ---------------------------------------------------------------------------
// Indexing
// ---------------------------------------------------------------------------

/// Images that have never been analysed for faces, newest first.
pub fn pending_images(conn: &Connection, limit: u32) -> Result<Vec<ImageRecord>, AppError> {
    let limit = limit.clamp(1, 200);
    let mut stmt = conn.prepare(
        "SELECT id FROM images AS i
          WHERE i.is_deleted = 0
            AND NOT EXISTS (
                SELECT 1 FROM face_scans s
                WHERE s.image_id = i.id AND s.model = ?2
            )
          ORDER BY i.created_at DESC
          LIMIT ?1",
    )?;
    let ids: Vec<String> = stmt
        .query_map(params![limit, FACE_MODEL_NAME], |row| {
            row.get::<_, String>(0)
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(get_images(conn, &ids)?)
}

/// Replace the faces of one image and remember that it was analysed.
pub fn save_scan(
    conn: &Connection,
    image_id: &str,
    model: &str,
    faces: &[NewFace],
) -> Result<Vec<String>, AppError> {
    let now = now_ms();
    conn.execute("DELETE FROM faces WHERE image_id = ?1", params![image_id])?;

    let mut ids = Vec::with_capacity(faces.len());
    for face in faces {
        let mut embedding = face.embedding.clone();
        // Never store a degenerate vector: cosine against it would be noise.
        if embedding.len() != EMBEDDING_DIMS || !normalize(&mut embedding) {
            continue;
        }
        let id = Uuid::new_v4().to_string();
        conn.execute(
            "INSERT INTO faces (id, image_id, x, y, w, h, det_score, embedding, dims, model, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                id,
                image_id,
                face.x,
                face.y,
                face.w,
                face.h,
                face.det_score,
                encode(&embedding),
                EMBEDDING_DIMS as i64,
                model,
                now
            ],
        )?;
        ids.push(id);
    }

    conn.execute(
        "INSERT INTO face_scans (image_id, faces_found, model, scanned_at)
         VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(image_id) DO UPDATE SET
             faces_found = excluded.faces_found,
             model = excluded.model,
             scanned_at = excluded.scanned_at",
        params![image_id, ids.len() as i64, model, now],
    )?;

    Ok(ids)
}

pub fn faces_for_image(conn: &Connection, image_id: &str) -> Result<Vec<FaceBox>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT id, image_id, x, y, w, h, det_score FROM faces
          WHERE image_id = ?1 ORDER BY det_score DESC",
    )?;
    let rows = stmt.query_map(params![image_id], |row| {
        Ok(FaceBox {
            id: row.get(0)?,
            image_id: row.get(1)?,
            x: row.get(2)?,
            y: row.get(3)?,
            w: row.get(4)?,
            h: row.get(5)?,
            det_score: row.get(6)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

/// Stored descriptor of one face, so the UI can search "more like this face"
/// without shipping vectors back and forth.
pub fn embedding_of(conn: &Connection, face_id: &str) -> Result<Vec<f32>, AppError> {
    let (blob, dims): (Vec<u8>, i64) = conn
        .query_row(
            "SELECT embedding, dims FROM faces WHERE id = ?1",
            params![face_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(|err| match err {
            rusqlite::Error::QueryReturnedNoRows => AppError::NotFound(format!("face {face_id}")),
            other => other.into(),
        })?;
    if dims as usize != EMBEDDING_DIMS {
        return Err(AppError::InvalidInput(format!(
            "face {face_id} was stored with {dims} values, this build expects {EMBEDDING_DIMS}"
        )));
    }
    Ok(decode(&blob))
}

pub fn status(conn: &Connection) -> Result<FaceStatus, AppError> {
    let total: i64 = conn.query_row(
        "SELECT COUNT(*) FROM images WHERE is_deleted = 0",
        [],
        |row| row.get(0),
    )?;
    let scanned: i64 = conn.query_row(
        "SELECT COUNT(*) FROM face_scans s
           JOIN images i ON i.id = s.image_id
          WHERE i.is_deleted = 0",
        [],
        |row| row.get(0),
    )?;
    let faces: i64 = conn.query_row("SELECT COUNT(*) FROM faces", [], |row| row.get(0))?;
    let people: i64 = conn.query_row("SELECT COUNT(*) FROM face_people", [], |row| row.get(0))?;

    Ok(FaceStatus {
        enabled: enabled(conn),
        threshold: threshold(conn),
        total_images: total as u64,
        scanned_images: scanned as u64,
        pending_images: (total - scanned).max(0) as u64,
        faces: faces as u64,
        people: people as u64,
    })
}

/// Wipe every face, scan marker and person. Library photos are untouched.
pub fn clear_index(conn: &Connection) -> Result<(), AppError> {
    conn.execute_batch(
        "DELETE FROM face_person_members;
         DELETE FROM face_people;
         DELETE FROM faces;
         DELETE FROM face_scans;",
    )?;
    Ok(())
}

fn load_all_faces(conn: &Connection) -> Result<Vec<StoredFace>, AppError> {
    let mut stmt = conn
        .prepare("SELECT id, image_id, x, y, w, h, det_score, embedding FROM faces ORDER BY id")?;
    let rows = stmt.query_map([], |row| {
        let bytes: Vec<u8> = row.get(7)?;
        Ok(StoredFace {
            box_: FaceBox {
                id: row.get(0)?,
                image_id: row.get(1)?,
                x: row.get(2)?,
                y: row.get(3)?,
                w: row.get(4)?,
                h: row.get(5)?,
                det_score: row.get(6)?,
            },
            embedding: decode(&bytes),
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

/// Faces whose descriptor is closest to `query`, best first.
pub fn search_similar(
    conn: &Connection,
    query: &[f32],
    maybe_threshold: Option<f32>,
    limit: u32,
) -> Result<Vec<FaceMatch>, AppError> {
    if query.len() != EMBEDDING_DIMS {
        return Err(AppError::InvalidInput(format!(
            "a face descriptor has {EMBEDDING_DIMS} values, got {}",
            query.len()
        )));
    }
    let mut probe = query.to_vec();
    if !normalize(&mut probe) {
        return Err(AppError::InvalidInput(
            "the face descriptor is empty".into(),
        ));
    }
    let effective_threshold = clamp_threshold(maybe_threshold.unwrap_or_else(|| threshold(conn)));
    let limit = limit.clamp(1, 200) as usize;
    let limit = limit.clamp(1, 200) as usize;

    let mut stmt = conn.prepare(
        "SELECT f.id, f.image_id, f.embedding FROM faces AS f
           JOIN images AS i ON i.id = f.image_id
          WHERE i.is_deleted = 0",
    )?;
    let rows = stmt.query_map([], |row| {
        let bytes: Vec<u8> = row.get(2)?;
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            decode(&bytes),
        ))
    })?;

    // Best face per image: several faces of the same photo must not flood the grid.
    let mut best: HashMap<String, (String, f32)> = HashMap::new();
    for row in rows {
        let (face_id, image_id, embedding) = row?;
        let score = cosine(&probe, &embedding);
        if score < effective_threshold {
            continue;
        }
        match best.get(&image_id) {
            Some((_, current)) if *current >= score => {}
            _ => {
                best.insert(image_id, (face_id, score));
            }
        }
    }

    let mut ranked: Vec<(String, String, f32)> = best
        .into_iter()
        .map(|(image_id, (face_id, score))| (face_id, image_id, score))
        .collect();
    ranked.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap_or(std::cmp::Ordering::Equal));
    ranked.truncate(limit);

    let ids: Vec<String> = ranked
        .iter()
        .map(|(_, image_id, _)| image_id.clone())
        .collect();
    let images: HashMap<String, ImageRecord> = get_images(conn, &ids)?
        .into_iter()
        .map(|image| (image.id.clone(), image))
        .collect();

    Ok(ranked
        .into_iter()
        .filter_map(|(face_id, image_id, similarity)| {
            images.get(&image_id).map(|image| FaceMatch {
                face_id,
                image_id: image_id.clone(),
                similarity,
                image: image.clone(),
            })
        })
        .collect())
}

// ---------------------------------------------------------------------------
// People (clustering)
// ---------------------------------------------------------------------------

/// Greedy seed + centroid clustering tuned for face descriptors.
///
/// `db::groups::cluster` is written for image embeddings (threshold 0.55–0.99);
/// face thresholds live around 0.3–0.5, so the maths is duplicated here with its
/// own range instead of widening that module's contract.
pub fn cluster(
    vectors: &[(String, Vec<f32>)],
    threshold: f32,
) -> Vec<(String, Vec<(String, f32)>)> {
    let threshold = clamp_threshold(threshold);
    let mut items: Vec<(String, Vec<f32>)> = vectors
        .iter()
        .filter(|(_, vector)| vector.len() == EMBEDDING_DIMS)
        .cloned()
        .collect();
    items.sort_by(|a, b| a.0.cmp(&b.0));

    let mut assigned = vec![false; items.len()];
    let mut clusters: Vec<(String, Vec<(String, f32)>)> = Vec::new();

    for seed in 0..items.len() {
        if assigned[seed] {
            continue;
        }
        let mut members: Vec<usize> = (0..items.len())
            .filter(|j| !assigned[*j] && cosine(&items[seed].1, &items[*j].1) >= threshold)
            .collect();
        if members.len() < MIN_PERSON_FACES {
            continue;
        }

        // Refine around the centroid so a chain of near-duplicates cannot drift.
        let centroid = centroid_of(&items, &members);
        let refined: Vec<usize> = (0..items.len())
            .filter(|j| !assigned[*j] && cosine(&centroid, &items[*j].1) >= threshold)
            .collect();
        if refined.len() >= MIN_PERSON_FACES {
            members = refined;
        }

        for j in &members {
            assigned[*j] = true;
        }

        let mut scored: Vec<(String, f32)> = members
            .iter()
            .map(|j| (items[*j].0.clone(), cosine(&items[seed].1, &items[*j].1)))
            .collect();
        scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        clusters.push((items[seed].0.clone(), scored));
    }

    clusters.sort_by(|a, b| b.1.len().cmp(&a.1.len()).then_with(|| a.0.cmp(&b.0)));
    clusters
}

fn centroid_of(items: &[(String, Vec<f32>)], members: &[usize]) -> Vec<f32> {
    let mut sum = vec![0.0f32; EMBEDDING_DIMS];
    for j in members {
        for (index, value) in items[*j].1.iter().enumerate() {
            sum[index] += value;
        }
    }
    if !members.is_empty() {
        for value in sum.iter_mut() {
            *value /= members.len() as f32;
        }
    }
    normalize(&mut sum);
    sum
}

/// Recompute the automatic People clusters, keeping the names users gave.
pub fn rebuild_people(conn: &Connection) -> Result<PeopleReport, AppError> {
    let threshold = threshold(conn);
    let faces = load_all_faces(conn)?;
    let vectors: Vec<(String, Vec<f32>)> = faces
        .iter()
        .map(|face| (face.box_.id.clone(), face.embedding.clone()))
        .collect();
    let clusters = cluster(&vectors, threshold);

    // Existing auto people, keyed by their member faces, so a rebuild keeps the
    // names users gave them.
    let mut previous: HashMap<String, Vec<String>> = HashMap::new();
    {
        let mut stmt = conn.prepare("SELECT id FROM face_people")?;
        let ids: Vec<String> = stmt
            .query_map([], |row| row.get::<_, String>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        for id in ids {
            let mut member_stmt =
                conn.prepare("SELECT face_id FROM face_person_members WHERE person_id = ?1")?;
            let members: Vec<String> = member_stmt
                .query_map(params![id], |row| row.get::<_, String>(0))?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            previous.insert(id, members);
        }
    }

    let mut previous_by_face: HashMap<String, String> = HashMap::new();
    for (person_id, members) in &previous {
        for face_id in members {
            previous_by_face.insert(face_id.clone(), person_id.clone());
        }
    }

    // A person can only absorb one cluster; a second cluster that votes for the
    // same person must become a new person instead of stealing its members.
    let mut claimed: Vec<String> = Vec::new();
    let mut kept_ids: Vec<String> = Vec::new();
    let mut report = PeopleReport {
        threshold,
        people: 0,
        faces_grouped: 0,
        faces_alone: faces.len() as u32,
    };

    for (seed, members) in &clusters {
        // Which previous person do most of these faces belong to?
        let mut votes: HashMap<String, usize> = HashMap::new();
        for (face_id, _) in members {
            if let Some(person_id) = previous_by_face.get(face_id) {
                *votes.entry(person_id.clone()).or_insert(0) += 1;
            }
        }
        let matched = votes
            .into_iter()
            .filter(|(person_id, _)| !claimed.contains(person_id))
            .max_by_key(|(person_id, count)| (*count, person_id.clone()));

        let now = now_ms();
        let person_id = match matched {
            Some((person_id, _)) => {
                conn.execute(
                    "UPDATE face_people SET cover_face_id = ?1, updated_at = ?2 WHERE id = ?3",
                    params![seed, now, person_id],
                )?;
                claimed.push(person_id.clone());
                person_id
            }
            _ => {
                let id = Uuid::new_v4().to_string();
                conn.execute(
                    "INSERT INTO face_people (id, name, cover_face_id, kind, created_at, updated_at)
                     VALUES (?1, NULL, ?2, 'auto', ?3, ?3)",
                    params![id, seed, now],
                )?;
                id
            }
        };

        conn.execute(
            "DELETE FROM face_person_members WHERE person_id = ?1",
            params![person_id],
        )?;
        for (face_id, similarity) in members {
            conn.execute(
                "INSERT OR REPLACE INTO face_person_members (person_id, face_id, similarity)
                 VALUES (?1, ?2, ?3)",
                params![person_id, face_id, similarity],
            )?;
        }
        kept_ids.push(person_id);
        report.people += 1;
        report.faces_grouped += members.len() as u32;
    }

    // Drop auto people that no longer have a cluster.
    for person_id in previous.keys() {
        if !kept_ids.contains(person_id) {
            conn.execute(
                "DELETE FROM face_people WHERE id = ?1 AND kind = 'auto'",
                params![person_id],
            )?;
        }
    }

    report.faces_alone = report.faces_alone.saturating_sub(report.faces_grouped);
    Ok(report)
}

pub fn list_people(conn: &Connection) -> Result<Vec<PersonSummary>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT p.id, p.name, p.kind, p.cover_face_id,
                (SELECT COUNT(*) FROM face_person_members m WHERE m.person_id = p.id) AS faces,
                (SELECT COUNT(DISTINCT f.image_id) FROM face_person_members m
                   JOIN faces f ON f.id = m.face_id
                   JOIN images i ON i.id = f.image_id AND i.is_deleted = 0
                  WHERE m.person_id = p.id) AS images,
                (SELECT f.image_id FROM face_person_members m
                   JOIN faces f ON f.id = m.face_id
                   JOIN images i ON i.id = f.image_id AND i.is_deleted = 0
                  WHERE m.person_id = p.id
                  ORDER BY m.similarity DESC LIMIT 1) AS cover_image,
                cf.x, cf.y, cf.w, cf.h, cf.det_score, cf.image_id
           FROM face_people p
           LEFT JOIN faces cf ON cf.id = p.cover_face_id
          ORDER BY faces DESC, p.created_at ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        let faces: i64 = row.get(4)?;
        let images: i64 = row.get(5)?;
        let cover_face_id: Option<String> = row.get(3)?;
        let cover_image_id: Option<String> = row.get(6)?;
        let cover_box: Option<f32> = row.get(7)?;
        let cover = match (&cover_face_id, cover_box) {
            (Some(id), Some(x)) => Some(FaceBox {
                id: id.clone(),
                image_id: row
                    .get::<_, Option<String>>(12)?
                    .or_else(|| cover_image_id.clone())
                    .unwrap_or_default(),
                x,
                y: row.get::<_, Option<f32>>(8)?.unwrap_or(0.0),
                w: row.get::<_, Option<f32>>(9)?.unwrap_or(0.0),
                h: row.get::<_, Option<f32>>(10)?.unwrap_or(0.0),
                det_score: row.get::<_, Option<f32>>(11)?.unwrap_or(0.0),
            }),
            _ => None,
        };
        Ok(PersonSummary {
            id: row.get(0)?,
            name: row.get(1)?,
            kind: row.get(2)?,
            cover_face_id,
            faces: faces as u32,
            images: images as u32,
            cover_image_id,
            cover,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

/// Distinct photos of one person, newest first.
pub fn person_images(
    conn: &Connection,
    person_id: &str,
    limit: u32,
    offset: u32,
) -> Result<Vec<ImageRecord>, AppError> {
    let limit = limit.clamp(1, 200);
    let mut stmt = conn.prepare(
        "SELECT DISTINCT f.image_id
           FROM face_person_members m
           JOIN faces f ON f.id = m.face_id
           JOIN images i ON i.id = f.image_id AND i.is_deleted = 0
          WHERE m.person_id = ?1
          ORDER BY i.created_at DESC
          LIMIT ?2 OFFSET ?3",
    )?;
    let ids: Vec<String> = stmt
        .query_map(params![person_id, limit, offset], |row| {
            row.get::<_, String>(0)
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(get_images(conn, &ids)?)
}

pub fn rename_person(conn: &Connection, person_id: &str, name: &str) -> Result<(), AppError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput("enter a name first".into()));
    }
    if trimmed.chars().count() > 60 {
        return Err(AppError::InvalidInput("that name is too long".into()));
    }
    conn.execute(
        "UPDATE face_people SET name = ?1, kind = 'manual', updated_at = ?2 WHERE id = ?3",
        params![trimmed, now_ms(), person_id],
    )?;
    Ok(())
}

pub fn delete_person(conn: &Connection, person_id: &str) -> Result<(), AppError> {
    conn.execute("DELETE FROM face_people WHERE id = ?1", params![person_id])?;
    Ok(())
}

/// Total number of photos for the People panel header.
pub fn people_with_images(conn: &Connection) -> Result<u64, AppError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(DISTINCT p.id) FROM face_people p
           JOIN face_person_members m ON m.person_id = p.id",
        [],
        |row| row.get(0),
    )?;
    Ok(count as u64)
}

/// Image ids for the gallery preview of one person (used by tests).
pub fn person_image_count(conn: &Connection, person_id: &str) -> Result<u64, AppError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(DISTINCT f.image_id) FROM face_person_members m
           JOIN faces f ON f.id = m.face_id
           JOIN images i ON i.id = f.image_id AND i.is_deleted = 0
          WHERE m.person_id = ?1",
        params![person_id],
        |row| row.get(0),
    )?;
    Ok(count as u64)
}

/// Convenience for the command layer: one page of the library (newest first).
pub fn library_page(
    conn: &Connection,
    limit: u32,
    offset: u32,
) -> Result<Vec<ImageRecord>, AppError> {
    list_images(conn, limit, offset)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    fn unit(seed: f32, dims: usize) -> Vec<f32> {
        let mut vector: Vec<f32> = (0..dims).map(|i| ((i as f32 + 1.0) * seed).sin()).collect();
        normalize(&mut vector);
        vector
    }

    fn near(base: &[f32], noise: f32) -> Vec<f32> {
        let mut vector: Vec<f32> = base
            .iter()
            .enumerate()
            .map(|(index, value)| value + noise * ((index as f32).cos()) * 0.01)
            .collect();
        normalize(&mut vector);
        vector
    }

    fn db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        super::super::migrations::migrate(&conn).unwrap();
        conn.execute(
            "INSERT INTO devices (id, name, platform, created_at) VALUES ('dev1', 'pc', 'windows', 1)",
            [],
        )
        .unwrap();
        for (id, created) in [("img1", 1_700_000_000_000i64), ("img2", 1_700_000_100_000)] {
            conn.execute(
                "INSERT INTO images (
                    id, device_id, file_hash, file_path, width, height,
                    mime_type, file_size, created_at, modified_at, source, folder
                 ) VALUES (?1, 'dev1', ?2, ?3, 100, 100, 'image/png', 100, ?4, ?4, 'import', 'Faces')",
                params![id, format!("hash-{id}"), format!("/photos/{id}.png"), created],
            )
            .unwrap();
        }
        conn
    }

    fn face(seed: f32, noise: f32) -> NewFace {
        NewFace {
            x: 0.1,
            y: 0.1,
            w: 0.2,
            h: 0.2,
            det_score: 0.95,
            embedding: near(&unit(seed, EMBEDDING_DIMS), noise),
        }
    }

    #[test]
    fn cosine_is_normalized_and_symmetric() {
        let a = unit(1.0, EMBEDDING_DIMS);
        let b = unit(2.0, EMBEDDING_DIMS);
        assert!((cosine(&a, &a) - 1.0).abs() < 1e-5);
        assert!((cosine(&a, &b) - cosine(&b, &a)).abs() < 1e-6);
        assert_eq!(cosine(&a, &[]), 0.0);
    }

    #[test]
    fn scans_store_faces_and_ignore_bad_descriptors() {
        let conn = db();
        let mut faces = vec![face(1.0, 0.0), face(2.0, 0.0)];
        faces.push(NewFace {
            embedding: vec![0.0; 8],
            ..face(1.0, 0.0)
        });

        let ids = save_scan(&conn, "img1", FACE_MODEL_NAME, &faces).unwrap();
        assert_eq!(ids.len(), 2);
        assert_eq!(faces_for_image(&conn, "img1").unwrap().len(), 2);

        let status = status(&conn).unwrap();
        assert_eq!(status.scanned_images, 1);
        assert_eq!(status.faces, 2);
        assert_eq!(pending_images(&conn, 10).unwrap().len(), 1);

        // Re-scanning replaces, never duplicates.
        save_scan(&conn, "img1", FACE_MODEL_NAME, &[face(1.0, 0.0)]).unwrap();
        assert_eq!(faces_for_image(&conn, "img1").unwrap().len(), 1);
    }

    #[test]
    fn similar_faces_are_found_and_dissimilar_ones_are_not() {
        let conn = db();
        save_scan(&conn, "img1", FACE_MODEL_NAME, &[face(1.0, 0.0)]).unwrap();
        save_scan(&conn, "img2", FACE_MODEL_NAME, &[face(9.0, 0.0)]).unwrap();

        let probe = near(&unit(1.0, EMBEDDING_DIMS), 0.5);
        let matches = search_similar(&conn, &probe, Some(0.36), 10).unwrap();
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].image_id, "img1");
        assert!(matches[0].similarity > 0.9);

        // A descriptor of the wrong length is rejected instead of compared.
        assert!(search_similar(&conn, &[0.0; 3], None, 10).is_err());
    }

    #[test]
    fn people_cluster_by_face_and_keep_names_on_rebuild() {
        let conn = db();
        let base = unit(3.0, EMBEDDING_DIMS);
        save_scan(
            &conn,
            "img1",
            FACE_MODEL_NAME,
            // Two photos of the same person + one unrelated face.
            &[NewFace {
                embedding: base.clone(),
                ..face(1.0, 0.0)
            }],
        )
        .unwrap();
        save_scan(
            &conn,
            "img2",
            FACE_MODEL_NAME,
            &[
                NewFace {
                    embedding: near(&base, 0.1),
                    ..face(1.0, 0.0)
                },
                face(7.0, 0.0),
            ],
        )
        .unwrap();

        let report = rebuild_people(&conn).unwrap();
        assert_eq!(report.people, 1, "only the pair becomes a person");
        assert_eq!(report.faces_grouped, 2);

        let people = list_people(&conn).unwrap();
        assert_eq!(people.len(), 1);
        assert_eq!(people[0].images, 2);
        assert_eq!(people[0].faces, 2);

        rename_person(&conn, &people[0].id, "Anita").unwrap();
        let report = rebuild_people(&conn).unwrap();
        assert_eq!(report.people, 1);
        let people = list_people(&conn).unwrap();
        assert_eq!(people[0].name.as_deref(), Some("Anita"));
        assert_eq!(people[0].kind, "manual");

        assert_eq!(person_image_count(&conn, &people[0].id).unwrap(), 2);
        assert_eq!(person_images(&conn, &people[0].id, 10, 0).unwrap().len(), 2);

        delete_person(&conn, &people[0].id).unwrap();
        assert!(list_people(&conn).unwrap().is_empty());
    }

    #[test]
    fn clearing_the_index_keeps_the_library() {
        let conn = db();
        save_scan(&conn, "img1", FACE_MODEL_NAME, &[face(1.0, 0.0)]).unwrap();
        rebuild_people(&conn).unwrap();

        clear_index(&conn).unwrap();

        let status = status(&conn).unwrap();
        assert_eq!(status.faces, 0);
        assert_eq!(status.scanned_images, 0);
        assert_eq!(status.people, 0);
        // Photos themselves are untouched.
        assert_eq!(library_page(&conn, 10, 0).unwrap().len(), 2);
    }

    #[test]
    fn feature_is_off_until_enabled() {
        let conn = db();
        assert!(!enabled(&conn));
        super::super::queries::set_setting(&conn, SETTING_ENABLED, "true").unwrap();
        assert!(enabled(&conn));
    }

    #[test]
    fn thresholds_are_clamped_to_the_face_range() {
        assert!((clamp_threshold(0.01) - 0.20).abs() < 1e-6);
        assert!((clamp_threshold(5.0) - 0.70).abs() < 1e-6);
        assert!((clamp_threshold(f32::NAN) - DEFAULT_THRESHOLD).abs() < 1e-6);
    }
}
