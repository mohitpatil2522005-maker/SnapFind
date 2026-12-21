//! Tauri commands for the user-facing visual model features:
//!
//! 1. **Search with an image** — embed the query image in the same Jina
//!    multimodal space as the stored image vectors, then rank the library by
//!    cosine similarity. Byte-identical files (same SHA-256) are flagged
//!    `exact` and pinned first.
//! 2. **Virtual photo groups** — SnapFind-only "folders" of look-alike
//!    images that the user can name. Membership lives in SQLite, never on
//!    disk. See `db/groups.rs` and
//!    `docs/visual-groups-and-image-search.md`.
//!
//! Everything degrades gracefully: with no Jina key the search reports a
//! clear message instead of failing silently, and grouping explains that the
//! visual index is empty.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::db::DbState;
use crate::db::groups::{self, GroupMember, GroupingReport, VisualGroup};
use crate::db::models::ImageRecord;
use crate::db::queries;
use crate::db::semantic_models::EmbeddingKind;
use crate::error::AppError;
use crate::jina::client::{self, JinaError};
use crate::jina::load_config;
use crate::jina::vector::{EmbeddingCache, dot, normalize};

/// Query image is downscaled to this size before upload (matches the
/// indexer's fallback payload size).
const QUERY_IMAGE_MAX_DIM: u32 = 448;
/// Above this cosine similarity an image is treated as the same picture.
const EXACT_SIMILARITY: f32 = 0.995;
const DEFAULT_LIMIT: u32 = 60;
const MAX_LIMIT: u32 = 200;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VisualMatch {
    pub image_id: String,
    /// Cosine similarity to the query image, clamped to 0..1.
    pub similarity: f32,
    /// Same bytes (SHA-256) or visually indistinguishable (`>= 0.995`).
    pub exact: bool,
    pub image: ImageRecord,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupImage {
    pub image: ImageRecord,
    pub similarity: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VisualSearchResponse {
    /// What the user searched with: file name or library image id.
    pub query_label: String,
    /// Library id of the exact copy when the query image is already imported.
    pub exact_image_id: Option<String>,
    pub matches: Vec<VisualMatch>,
    /// Images that have a visual vector and could be compared.
    pub searched: u32,
    /// Library images still waiting for a visual embedding.
    pub unindexed: u32,
}

// ---------------------------------------------------------------------------
// Search with an image
// ---------------------------------------------------------------------------

fn visual_config(conn: &rusqlite::Connection) -> Result<crate::jina::JinaConfig, AppError> {
    let config = load_config(conn);
    if !config.key_configured() {
        return Err(AppError::InvalidInput(
            "Image search needs a Jina API key. Add one in Settings → AI ranking.".into(),
        ));
    }
    Ok(config)
}

fn jina_error(err: JinaError) -> AppError {
    match err {
        JinaError::MissingKey => AppError::InvalidInput(
            "Image search needs a Jina API key. Add one in Settings → AI ranking.".into(),
        ),
        other => AppError::Internal(other.user_message()),
    }
}

/// Downscale to a small JPEG data URL so the upload stays cheap; fall back to
/// the original bytes when the format cannot be decoded locally.
fn query_image_data_url(bytes: &[u8], path: &Path) -> Option<String> {
    if let Ok(image) = ::image::load_from_memory(bytes) {
        let thumb = image.thumbnail(QUERY_IMAGE_MAX_DIM, QUERY_IMAGE_MAX_DIM);
        let mut out = std::io::Cursor::new(Vec::new());
        let encoder = ::image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 82);
        if thumb.to_rgb8().write_with_encoder(encoder).is_ok() {
            return Some(client::image_data_url(&out.into_inner(), "image/jpeg"));
        }
    }
    let mime = crate::utils::mime_type(path);
    if mime == "application/octet-stream" {
        return None;
    }
    Some(client::image_data_url(bytes, mime))
}

/// Rank the library against `query`, annotating each hit with its record.
fn rank_library(
    conn: &rusqlite::Connection,
    cache: &EmbeddingCache,
    query: &[f32],
    limit: usize,
    query_hash: Option<&str>,
    exact_image_id: Option<String>,
) -> Result<(Vec<VisualMatch>, u32), AppError> {
    cache
        .ensure_loaded(conn, EmbeddingKind::Image)
        .map_err(AppError::Internal)?;

    let candidates = cache.top_k(
        EmbeddingKind::Image,
        query,
        limit.saturating_mul(3).max(limit),
    );
    if candidates.is_empty() {
        return Ok((Vec::new(), 0));
    }

    let ids: Vec<String> = candidates.iter().map(|(id, _)| id.clone()).collect();
    let records: HashMap<String, ImageRecord> = queries::get_images(conn, &ids)?
        .into_iter()
        .map(|image| (image.id.clone(), image))
        .collect();

    let total_indexed = cache.len(EmbeddingKind::Image) as u32;
    let mut matches: Vec<VisualMatch> = Vec::new();
    for (image_id, score) in candidates {
        let Some(image) = records.get(&image_id) else {
            continue;
        };
        if image.is_deleted {
            continue;
        }
        let similarity = if score.is_finite() {
            score.clamp(0.0, 1.0)
        } else {
            0.0
        };
        let sha_match = query_hash
            .map(|hash| hash == image.file_hash)
            .unwrap_or(false);
        matches.push(VisualMatch {
            image_id,
            similarity,
            exact: sha_match || similarity >= EXACT_SIMILARITY,
            image: image.clone(),
        });
        if matches.len() >= limit {
            break;
        }
    }

    // Byte-identical copies first, then by similarity.
    //
    // The `exact` flag cannot drive this order: it also covers "visually
    // identical" hits (similarity above the threshold), so a look-alike with a
    // marginally higher similarity used to outrank the very file the user
    // searched with. Rank the SHA match on its own, then fall back to
    // similarity.
    let is_same_file = |m: &VisualMatch| -> bool {
        query_hash
            .map(|hash| hash == m.image.file_hash)
            .unwrap_or(false)
    };
    matches.sort_by(|a, b| {
        is_same_file(b)
            .cmp(&is_same_file(a))
            .then_with(|| {
                b.similarity
                    .partial_cmp(&a.similarity)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
            .then_with(|| a.image_id.cmp(&b.image_id))
    });

    if let Some(exact_id) = exact_image_id {
        if let Some(pos) = matches.iter().position(|m| m.image_id == exact_id) {
            let hit = matches.remove(pos);
            matches.insert(0, hit);
        }
    }

    Ok((matches, total_indexed))
}

/// One folder the user can copy into: a look-alike cluster (or the leftovers).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoFolderPlan {
    pub name: String,
    pub image_ids: Vec<String>,
}

/// How the current matches would be split into per-group folders on disk.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SimilarFoldersPlan {
    pub folders: Vec<PhotoFolderPlan>,
    pub threshold: f32,
    /// Matches with no visual embedding (e.g. byte-identical duplicates that
    /// were never indexed); they land in the "Other photos" folder.
    pub ungrouped: u32,
}

/// Cluster the photos currently on screen into folders of look-alikes.
///
/// Uses the same greedy seed/centroid clustering and threshold as the virtual
/// photo groups (`db::groups`), so what the user sees here matches what
/// "Group look-alike photos" produces. Nothing is written to disk.
#[tauri::command]
pub async fn plan_similar_folders(
    image_ids: Vec<String>,
    db: State<'_, DbState>,
    cache: State<'_, Arc<EmbeddingCache>>,
) -> Result<SimilarFoldersPlan, AppError> {
    let db = db.inner().clone();
    let cache = cache.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        plan_similar_folders_blocking(image_ids, &db, &cache)
    })
    .await
    .map_err(|err| AppError::Internal(format!("plan similar folders task failed: {err}")))?
}

fn plan_similar_folders_blocking(
    image_ids: Vec<String>,
    db: &DbState,
    cache: &Arc<EmbeddingCache>,
) -> Result<SimilarFoldersPlan, AppError> {
    if image_ids.is_empty() {
        return Err(AppError::InvalidInput("no photos to group".into()));
    }
    let conn = db.lock()?;
    cache
        .ensure_loaded(&conn, EmbeddingKind::Image)
        .map_err(AppError::Internal)?;
    let threshold = groups::threshold(&conn);

    let mut vectors: Vec<(String, Vec<f32>)> = Vec::new();
    for id in &image_ids {
        if let Some(vector) = cache.get_vector(EmbeddingKind::Image, id) {
            if !vector.is_empty() {
                vectors.push((id.clone(), (*vector).clone()));
            }
        }
    }

    let clusters = groups::cluster(&vectors, threshold);
    let mut grouped: HashSet<String> = HashSet::new();
    let mut folders: Vec<PhotoFolderPlan> = Vec::new();
    for (index, cluster) in clusters.iter().enumerate() {
        let ids: Vec<String> = cluster.members.iter().map(|(id, _)| id.clone()).collect();
        for id in &ids {
            grouped.insert(id.clone());
        }
        folders.push(PhotoFolderPlan {
            name: format!("Group {}", index + 1),
            image_ids: ids,
        });
    }

    // Clustering drops singletons, and a photo may have no vector at all. Those
    // must still be copyable, so they get one shared folder instead of being
    // silently left out.
    let mut rest: Vec<String> = Vec::new();
    for id in &image_ids {
        if grouped.contains(id) || rest.contains(id) {
            continue;
        }
        rest.push(id.clone());
    }
    let ungrouped = rest.len() as u32;
    if !rest.is_empty() {
        folders.push(PhotoFolderPlan {
            name: "Other photos".to_string(),
            image_ids: rest,
        });
    }

    Ok(SimilarFoldersPlan {
        folders,
        threshold,
        ungrouped,
    })
}

#[tauri::command]
pub async fn search_by_image(
    path: String,
    limit: Option<u32>,
    db: State<'_, DbState>,
    cache: State<'_, Arc<EmbeddingCache>>,
) -> Result<VisualSearchResponse, AppError> {
    let db = db.inner().clone();
    let cache = cache.inner().clone();
    tauri::async_runtime::spawn_blocking(move || search_by_image_blocking(path, limit, &db, &cache))
        .await
        .map_err(|err| AppError::Internal(format!("search by image task failed: {err}")))?
}

fn search_by_image_blocking(
    path: String,
    limit: Option<u32>,
    db: &DbState,
    cache: &Arc<EmbeddingCache>,
) -> Result<VisualSearchResponse, AppError> {
    let limit = limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT) as usize;
    let file = PathBuf::from(path.trim());
    if !file.is_file() {
        return Err(AppError::InvalidInput(
            "That file no longer exists. Pick an image again.".into(),
        ));
    }
    if !crate::utils::is_supported_image(&file) {
        return Err(AppError::InvalidInput(
            "That file type cannot be analysed. Use JPG, PNG, WebP, GIF, BMP or TIFF.".into(),
        ));
    }
    let bytes = std::fs::read(&file)?;
    if bytes.is_empty() {
        return Err(AppError::InvalidInput("That image file is empty.".into()));
    }

    let label = file
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("image")
        .to_string();
    let hash = crate::utils::hash::sha256_bytes(&bytes);

    // Load the config and the exact-match id under a short lock, then
    // release it before the blocking network call so the embedding request
    // (up to ~20s) does not stall every other database user.
    let (config, exact_id) = {
        let conn = db.lock()?;
        let config = visual_config(&conn)?;
        // If these exact bytes are already in the library, surface that copy
        // as the primary exact match.
        let exact_id: Option<String> = conn
            .query_row(
                "SELECT id FROM images WHERE file_hash = ?1 AND is_deleted = 0 LIMIT 1",
                rusqlite::params![hash],
                |row| row.get::<_, String>(0),
            )
            .ok();
        (config, exact_id)
    };

    let data_url = query_image_data_url(&bytes, &file).ok_or_else(|| {
        AppError::InvalidInput("That image could not be decoded for analysis.".into())
    })?;
    let mut query = client::embed_query_image(&config, &data_url).map_err(jina_error)?;
    if !normalize(&mut query) {
        return Err(AppError::Internal(
            "The visual model returned an unusable vector.".into(),
        ));
    }

    let conn = db.lock()?;
    let (matches, searched) =
        rank_library(&conn, cache, &query, limit, Some(&hash), exact_id.clone())?;

    if searched == 0 {
        return Err(AppError::InvalidInput(
            "The visual index is empty. Turn on \"Search by what images look like\" \
             and let indexing finish, then try again."
                .into(),
        ));
    }

    let unindexed = count_unindexed(&conn, searched)?;

    Ok(VisualSearchResponse {
        query_label: label,
        exact_image_id: exact_id,
        matches,
        searched,
        unindexed,
    })
}

/// Re-use the stored vector of an already-imported image ("Find similar").
#[tauri::command]
pub async fn search_similar_images(
    image_id: String,
    limit: Option<u32>,
    db: State<'_, DbState>,
    cache: State<'_, Arc<EmbeddingCache>>,
) -> Result<VisualSearchResponse, AppError> {
    let db = db.inner().clone();
    let cache = cache.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        search_similar_images_blocking(image_id, limit, &db, &cache)
    })
    .await
    .map_err(|err| AppError::Internal(format!("search similar images task failed: {err}")))?
}

fn search_similar_images_blocking(
    image_id: String,
    limit: Option<u32>,
    db: &DbState,
    cache: &Arc<EmbeddingCache>,
) -> Result<VisualSearchResponse, AppError> {
    let limit = limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT) as usize;
    let conn = db.lock()?;
    let source = queries::get_image(&conn, &image_id)?
        .ok_or_else(|| AppError::NotFound(format!("image {image_id}")))?;
    if source.is_deleted {
        return Err(AppError::NotFound(format!("image {image_id} is deleted")));
    }

    cache
        .ensure_loaded(&conn, EmbeddingKind::Image)
        .map_err(AppError::Internal)?;
    let stored = cache
        .get_vector(EmbeddingKind::Image, &image_id)
        .ok_or_else(|| {
            AppError::InvalidInput(
                "This image has no visual embedding yet. Wait for visual indexing to finish."
                    .into(),
            )
        })?;

    let (matches, searched) = rank_library(
        &conn,
        cache,
        stored.as_slice(),
        limit,
        None,
        Some(image_id.clone()),
    )?;
    let unindexed = count_unindexed(&conn, searched)?;

    Ok(VisualSearchResponse {
        query_label: source
            .file_path
            .rsplit(['/', '\\'])
            .next()
            .unwrap_or("image")
            .to_string(),
        exact_image_id: Some(image_id),
        matches,
        searched,
        unindexed,
    })
}

fn count_unindexed(conn: &rusqlite::Connection, indexed: u32) -> Result<u32, AppError> {
    let total: i64 = conn.query_row(
        "SELECT COUNT(*) FROM images WHERE is_deleted = 0",
        [],
        |row| row.get(0),
    )?;
    Ok((total.max(0) as u32).saturating_sub(indexed))
}

// ---------------------------------------------------------------------------
// Virtual groups
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn get_image_groups(db: State<'_, DbState>) -> Result<Vec<VisualGroup>, AppError> {
    let conn = db.lock()?;
    groups::list_groups(&conn)
}

#[tauri::command]
pub fn get_group_members(
    group_id: String,
    db: State<'_, DbState>,
) -> Result<Vec<GroupMember>, AppError> {
    let conn = db.lock()?;
    groups::list_members(&conn, &group_id)
}

/// Full records for a group's photos, most similar first, so the group view
/// does not need one IPC round trip per thumbnail.
#[tauri::command]
pub fn get_group_images(
    group_id: String,
    db: State<'_, DbState>,
) -> Result<Vec<GroupImage>, AppError> {
    let conn = db.lock()?;
    let members = groups::list_members(&conn, &group_id)?;
    let ids: Vec<String> = members.iter().map(|m| m.image_id.clone()).collect();
    let records: HashMap<String, ImageRecord> = queries::get_images(&conn, &ids)?
        .into_iter()
        .map(|image| (image.id.clone(), image))
        .collect();
    Ok(members
        .into_iter()
        .filter_map(|member| {
            records.get(&member.image_id).map(|image| GroupImage {
                image: image.clone(),
                similarity: member.similarity,
            })
        })
        .collect())
}

#[tauri::command]
pub fn get_image_groups_for_image(
    image_id: String,
    db: State<'_, DbState>,
) -> Result<Vec<VisualGroup>, AppError> {
    let conn = db.lock()?;
    groups::groups_for_image(&conn, &image_id)
}

#[tauri::command]
pub async fn rebuild_image_groups(
    db: State<'_, DbState>,
    cache: State<'_, Arc<EmbeddingCache>>,
) -> Result<GroupingReport, AppError> {
    let db = db.inner().clone();
    let cache = cache.inner().clone();
    tauri::async_runtime::spawn_blocking(move || rebuild_image_groups_blocking(&db, &cache))
        .await
        .map_err(|err| AppError::Internal(format!("rebuild image groups task failed: {err}")))?
}

fn rebuild_image_groups_blocking(
    db: &DbState,
    cache: &Arc<EmbeddingCache>,
) -> Result<GroupingReport, AppError> {
    let conn = db.lock()?;
    cache
        .ensure_loaded(&conn, EmbeddingKind::Image)
        .map_err(AppError::Internal)?;
    let vectors = cache.snapshot(EmbeddingKind::Image);
    if vectors.is_empty() {
        return Err(AppError::InvalidInput(
            "No visual embeddings yet. Turn on \"Search by what images look like\" \
             in Settings → AI ranking and let indexing finish."
                .into(),
        ));
    }
    // Only cluster images that still exist in the library.
    let ids: Vec<String> = vectors.iter().map(|(id, _)| id.clone()).collect();
    let live: std::collections::HashSet<String> = queries::get_images(&conn, &ids)?
        .into_iter()
        .filter(|image| !image.is_deleted)
        .map(|image| image.id)
        .collect();
    let vectors: Vec<(String, Vec<f32>)> = vectors
        .into_iter()
        .filter(|(id, _)| live.contains(id))
        .collect();
    if vectors.is_empty() {
        return Err(AppError::InvalidInput(
            "No visual embeddings yet. Turn on \"Search by what images look like\" \
             in Settings → AI ranking and let indexing finish."
                .into(),
        ));
    }
    groups::rebuild(&conn, &vectors)
}

#[tauri::command]
pub fn create_image_group(name: String, db: State<'_, DbState>) -> Result<VisualGroup, AppError> {
    let conn = db.lock()?;
    groups::create_group(&conn, &name)
}

#[tauri::command]
pub fn rename_image_group(
    group_id: String,
    name: String,
    db: State<'_, DbState>,
) -> Result<VisualGroup, AppError> {
    let conn = db.lock()?;
    groups::rename_group(&conn, &group_id, &name)
}

#[tauri::command]
pub fn delete_image_group(group_id: String, db: State<'_, DbState>) -> Result<(), AppError> {
    let conn = db.lock()?;
    groups::delete_group(&conn, &group_id)
}

#[tauri::command]
pub fn add_image_to_group(
    group_id: String,
    image_id: String,
    db: State<'_, DbState>,
) -> Result<(), AppError> {
    let conn = db.lock()?;
    groups::add_member(&conn, &group_id, &image_id, None)
}

#[tauri::command]
pub fn remove_image_from_group(
    group_id: String,
    image_id: String,
    db: State<'_, DbState>,
) -> Result<(), AppError> {
    let conn = db.lock()?;
    groups::remove_member(&conn, &group_id, &image_id)
}

/// Similarity of one library image to a group's cover — used by the UI to
/// label manual adds. Kept simple: dot product against the cover vector.
#[tauri::command]
pub fn image_group_similarity(
    group_id: String,
    image_id: String,
    db: State<'_, DbState>,
    cache: State<'_, Arc<EmbeddingCache>>,
) -> Result<Option<f32>, AppError> {
    let conn = db.lock()?;
    let group = groups::get_group(&conn, &group_id)?
        .ok_or_else(|| AppError::NotFound(format!("group {group_id}")))?;
    let Some(cover) = group.cover_image_id else {
        return Ok(None);
    };
    cache
        .ensure_loaded(&conn, EmbeddingKind::Image)
        .map_err(AppError::Internal)?;
    let (Some(a), Some(b)) = (
        cache.get_vector(EmbeddingKind::Image, &cover),
        cache.get_vector(EmbeddingKind::Image, &image_id),
    ) else {
        return Ok(None);
    };
    let score = dot(a.as_slice(), b.as_slice());
    Ok(score.is_finite().then(|| score.clamp(0.0, 1.0)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{configure, migrations::migrate};
    use rusqlite::Connection;

    fn db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        configure(&conn).unwrap();
        migrate(&conn).unwrap();
        conn.execute(
            "INSERT INTO devices (id, name, platform) VALUES ('dev1', 'Test', 'windows')",
            [],
        )
        .unwrap();
        for (id, hash) in [("img1", "h1"), ("img2", "h2"), ("img3", "h3")] {
            conn.execute(
                "INSERT INTO images (id, device_id, file_hash, file_path, width, height, \
                  mime_type, file_size, created_at, modified_at, source) \
                 VALUES (?1, 'dev1', ?2, ?3, 100, 100, 'image/png', 1, 1, 1, 'import')",
                rusqlite::params![id, hash, format!("/photos/{id}.png")],
            )
            .unwrap();
        }
        conn
    }

    fn cache_with(vectors: &[(&str, [f32; 2])]) -> EmbeddingCache {
        let cache = EmbeddingCache::new();
        for (id, vector) in vectors {
            cache.put_for_test(EmbeddingKind::Image, id, vector.to_vec());
        }
        cache
    }

    #[test]
    fn rank_library_orders_by_similarity_and_flags_exact() {
        let conn = db();
        let cache = cache_with(&[
            ("img1", [1.0, 0.0]),
            ("img2", [0.9, 0.1]),
            ("img3", [0.0, 1.0]),
        ]);

        let (matches, searched) =
            rank_library(&conn, &cache, &[1.0, 0.0], 10, Some("h2"), None).unwrap();

        assert_eq!(searched, 3);
        assert_eq!(matches.len(), 3);
        assert_eq!(matches[0].image_id, "img2");
        assert!(matches[0].exact);
        assert_eq!(matches[1].image_id, "img1");
        assert!(matches[1].similarity >= matches[2].similarity);
    }

    #[test]
    fn rank_library_skips_deleted_and_missing_images() {
        let conn = db();
        conn.execute("UPDATE images SET is_deleted = 1 WHERE id = 'img3'", [])
            .unwrap();
        let cache = cache_with(&[
            ("img1", [1.0, 0.0]),
            ("img3", [1.0, 0.0]),
            ("ghost", [1.0, 0.0]),
        ]);

        let (matches, _) = rank_library(&conn, &cache, &[1.0, 0.0], 10, None, None).unwrap();
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].image_id, "img1");
    }

    #[test]
    fn rank_library_pins_the_exact_image_first() {
        let conn = db();
        let cache = cache_with(&[("img1", [1.0, 0.0]), ("img2", [1.0, 0.0])]);
        let (matches, _) =
            rank_library(&conn, &cache, &[1.0, 0.0], 10, None, Some("img2".into())).unwrap();
        assert_eq!(matches[0].image_id, "img2");
        assert!(matches[0].exact);
    }

    #[test]
    fn unindexed_counts_library_minus_indexed() {
        let conn = db();
        assert_eq!(count_unindexed(&conn, 1).unwrap(), 2);
        assert_eq!(count_unindexed(&conn, 9).unwrap(), 0);
    }

    #[test]
    fn query_payload_rejects_undecodable_bytes() {
        assert!(query_image_data_url(b"not an image", Path::new("x.bin")).is_none());
    }
}
