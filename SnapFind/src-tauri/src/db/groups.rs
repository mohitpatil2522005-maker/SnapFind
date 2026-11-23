//! Virtual photo groups — SnapFind-only "folders" of look-alike images.
//!
//! Nothing here touches the filesystem: group membership lives in
//! `image_groups` / `image_group_members` and is only ever shown inside
//! SnapFind. Grouping is driven by the visual (image) embedding channel the
//! Jina indexer already fills in, so no separate ML model has to ship.
//!
//! Clustering is a deterministic greedy seed + centroid pass: every image
//! becomes a candidate seed, and an unassigned image joins the seed whose
//! centroid it is most similar to (cosine, unit vectors) above the user's
//! threshold. Groups smaller than [`MIN_GROUP_SIZE`] are dropped so single
//! screenshots never show up as one-item folders.

use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::db::queries::{get_setting, now_ms};
use crate::error::AppError;

/// A cluster needs at least this many images to become a group.
pub const MIN_GROUP_SIZE: usize = 2;

/// Similarity used when the user has not picked one.
pub const DEFAULT_THRESHOLD: f32 = 0.80;

pub const SETTING_ENABLED: &str = "visual_grouping_enabled";
pub const SETTING_THRESHOLD: &str = "visual_group_threshold";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VisualGroup {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub member_count: u32,
    pub cover_image_id: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GroupMember {
    pub image_id: String,
    /// Cosine similarity to the group's seed image (1.0 = the seed itself).
    pub similarity: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GroupingReport {
    pub groups_created: u32,
    pub groups_kept: u32,
    pub images_grouped: u32,
    pub images_skipped: u32,
    pub threshold: f32,
}

/// One look-alike cluster produced by [`cluster`].
#[derive(Debug, Clone, PartialEq)]
pub struct Cluster {
    /// Image the cluster is keyed by; stable across rebuilds.
    pub seed: String,
    /// `(image_id, similarity to seed)`, most similar first.
    pub members: Vec<(String, f32)>,
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

pub fn grouping_enabled(conn: &Connection) -> bool {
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
        value.clamp(0.55, 0.99)
    } else {
        DEFAULT_THRESHOLD
    }
}

// ---------------------------------------------------------------------------
// Clustering
// ---------------------------------------------------------------------------

fn cosine(a: &[f32], b: &[f32]) -> f32 {
    if a.len() != b.len() || a.is_empty() {
        return 0.0;
    }
    let (mut dot, mut na, mut nb) = (0.0f64, 0.0f64, 0.0f64);
    for (x, y) in a.iter().zip(b) {
        let (x, y) = (f64::from(*x), f64::from(*y));
        dot += x * y;
        na += x * x;
        nb += y * y;
    }
    if na < 1e-12 || nb < 1e-12 {
        return 0.0;
    }
    let sim = dot / (na.sqrt() * nb.sqrt());
    if sim.is_finite() { sim as f32 } else { 0.0 }
}

fn centroid(vectors: &[(String, Vec<f32>)], indexes: &[usize]) -> Vec<f32> {
    let dims = indexes
        .iter()
        .map(|i| vectors[*i].1.len())
        .max()
        .unwrap_or(0);
    let mut sum = vec![0.0f64; dims];
    for index in indexes {
        let vector = &vectors[*index].1;
        if vector.len() != dims {
            continue;
        }
        for (slot, value) in sum.iter_mut().zip(vector) {
            *slot += f64::from(*value);
        }
    }
    let norm = sum.iter().map(|v| v * v).sum::<f64>().sqrt();
    if norm < 1e-12 {
        return vec![0.0; dims];
    }
    sum.iter().map(|v| (v / norm) as f32).collect()
}

/// Greedy seed + centroid clustering. Deterministic: identical input always
/// yields identical groups, in descending size order.
pub fn cluster(vectors: &[(String, Vec<f32>)], threshold: f32) -> Vec<Cluster> {
    let threshold = clamp_threshold(threshold);

    let mut items: Vec<(String, Vec<f32>)> = vectors
        .iter()
        .filter(|(_, vector)| !vector.is_empty())
        .cloned()
        .collect();
    items.sort_by(|a, b| a.0.cmp(&b.0));

    let mut assigned = vec![false; items.len()];
    let mut clusters: Vec<Cluster> = Vec::new();

    for seed in 0..items.len() {
        if assigned[seed] {
            continue;
        }

        // Pass 1: everyone close to the seed. Start at 0 so a photo that was
        // skipped earlier as a lone seed can still join this cluster.
        let mut picked: Vec<usize> = (0..items.len())
            .filter(|j| !assigned[*j] && cosine(&items[seed].1, &items[*j].1) >= threshold)
            .collect();
        if picked.len() < MIN_GROUP_SIZE {
            continue;
        }

        // Pass 2: re-select around the centroid so a chain of near-duplicates
        // cannot drag the group away from the seed.
        let centre = centroid(&items, &picked);
        let picked_centroid: Vec<usize> = (0..items.len())
            .filter(|j| !assigned[*j] && cosine(&centre, &items[*j].1) >= threshold)
            .collect();
        if picked_centroid.len() >= MIN_GROUP_SIZE {
            picked = picked_centroid;
        }

        for j in &picked {
            assigned[*j] = true;
        }

        let mut members: Vec<(String, f32)> = picked
            .iter()
            .map(|j| (items[*j].0.clone(), cosine(&items[seed].1, &items[*j].1)))
            .collect();
        members.sort_by(|a, b| {
            b.1.partial_cmp(&a.1)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| a.0.cmp(&b.0))
        });

        clusters.push(Cluster {
            seed: items[seed].0.clone(),
            members,
        });
    }

    clusters.sort_by(|a, b| {
        b.members
            .len()
            .cmp(&a.members.len())
            .then_with(|| a.seed.cmp(&b.seed))
    });
    clusters
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

fn default_name(ordinal: u32) -> String {
    format!("Group {ordinal}")
}

/// Recompute the visual groups from the current image embeddings.
///
/// Names the user gave to a cluster are preserved by matching on the seed
/// image. `manual` groups are never touched.
pub fn rebuild(
    conn: &Connection,
    vectors: &[(String, Vec<f32>)],
) -> Result<GroupingReport, AppError> {
    let threshold = threshold(conn);
    let clusters = cluster(vectors, threshold);

    // Existing visual groups keyed by seed image.
    let mut existing: HashMap<String, (String, String)> = HashMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT id, name, COALESCE(seed_image_id, '') FROM image_groups WHERE kind = 'visual'",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })?;
        for row in rows {
            let (id, name, seed) = row?;
            if !seed.is_empty() {
                existing.insert(seed, (id, name));
            }
        }
    }

    let mut report = GroupingReport {
        threshold,
        images_skipped: vectors.len() as u32,
        ..GroupingReport::default()
    };
    let mut kept_seeds: Vec<String> = Vec::new();
    let mut ordinal = existing.len() as u32;

    for cluster in &clusters {
        let now = now_ms();
        let (id, name, created) = match existing.get(&cluster.seed) {
            Some((id, name)) => {
                report.groups_kept += 1;
                (id.clone(), name.clone(), false)
            }
            None => {
                ordinal += 1;
                (Uuid::new_v4().to_string(), default_name(ordinal), true)
            }
        };

        if created {
            conn.execute(
                "INSERT INTO image_groups (id, name, kind, seed_image_id, created_at, updated_at) \
                 VALUES (?1, ?2, 'visual', ?3, ?4, ?4)",
                params![id, name, cluster.seed, now],
            )?;
            report.groups_created += 1;
        } else {
            conn.execute(
                "UPDATE image_groups SET seed_image_id = ?1, updated_at = ?2 WHERE id = ?3",
                params![cluster.seed, now, id],
            )?;
        }

        conn.execute(
            "DELETE FROM image_group_members WHERE group_id = ?1",
            params![id],
        )?;
        for (image_id, similarity) in &cluster.members {
            conn.execute(
                "INSERT OR REPLACE INTO image_group_members \
                 (group_id, image_id, similarity, added_at) VALUES (?1, ?2, ?3, ?4)",
                params![id, image_id, *similarity, now],
            )?;
        }

        report.images_grouped += cluster.members.len() as u32;
        kept_seeds.push(cluster.seed.clone());
    }

    // Drop visual groups that no longer exist in the new clustering, and
    // empty visual groups whose images were all removed.
    let stale: Vec<(String, String)> = existing
        .iter()
        .filter(|(seed, _)| !kept_seeds.contains(seed))
        .map(|(seed, (id, _))| (id.clone(), seed.clone()))
        .collect();
    for (id, _) in stale {
        conn.execute("DELETE FROM image_groups WHERE id = ?1", params![id])?;
    }

    report.images_skipped = report.images_skipped.saturating_sub(report.images_grouped);

    Ok(report)
}

pub fn list_groups(conn: &Connection) -> Result<Vec<VisualGroup>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT g.id, g.name, g.kind, g.created_at, g.updated_at,
                (SELECT COUNT(*) FROM image_group_members m WHERE m.group_id = g.id) AS members,
                (SELECT m.image_id FROM image_group_members m
                  WHERE m.group_id = g.id AND m.image_id IN (SELECT id FROM images WHERE is_deleted = 0)
                  ORDER BY m.similarity DESC, m.added_at ASC LIMIT 1) AS cover
           FROM image_groups g
          ORDER BY members DESC, g.updated_at DESC, g.name ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(VisualGroup {
            id: row.get(0)?,
            name: row.get(1)?,
            kind: row.get(2)?,
            created_at: row.get(3)?,
            updated_at: row.get(4)?,
            member_count: row.get::<_, i64>(5)?.max(0) as u32,
            cover_image_id: row.get(6)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

pub fn get_group(conn: &Connection, group_id: &str) -> Result<Option<VisualGroup>, AppError> {
    Ok(list_groups(conn)?.into_iter().find(|g| g.id == group_id))
}

/// Members of one group, most similar first. Soft-deleted images are skipped.
pub fn list_members(conn: &Connection, group_id: &str) -> Result<Vec<GroupMember>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT m.image_id, m.similarity
           FROM image_group_members m
           JOIN images i ON i.id = m.image_id
          WHERE m.group_id = ?1 AND i.is_deleted = 0
          ORDER BY COALESCE(m.similarity, 0) DESC, m.added_at ASC",
    )?;
    let rows = stmt.query_map(params![group_id], |row| {
        Ok(GroupMember {
            image_id: row.get(0)?,
            similarity: row.get(1)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
}

/// Groups that contain a given image (library grid badges).
pub fn groups_for_image(conn: &Connection, image_id: &str) -> Result<Vec<VisualGroup>, AppError> {
    let ids: Vec<String> = {
        let mut stmt =
            conn.prepare("SELECT group_id FROM image_group_members WHERE image_id = ?1")?;
        let rows = stmt.query_map(params![image_id], |row| row.get::<_, String>(0))?;
        rows.collect::<rusqlite::Result<Vec<_>>>()?
    };
    let all = list_groups(conn)?;
    Ok(all.into_iter().filter(|g| ids.contains(&g.id)).collect())
}

pub fn create_group(conn: &Connection, name: &str) -> Result<VisualGroup, AppError> {
    let name = validate_name(name)?;
    let now = now_ms();
    let id = Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO image_groups (id, name, kind, seed_image_id, created_at, updated_at) \
         VALUES (?1, ?2, 'manual', NULL, ?3, ?3)",
        params![id, name, now],
    )?;
    get_group(conn, &id)?.ok_or_else(|| AppError::Internal("group vanished after insert".into()))
}

pub fn rename_group(
    conn: &Connection,
    group_id: &str,
    name: &str,
) -> Result<VisualGroup, AppError> {
    let name = validate_name(name)?;
    let changed = conn.execute(
        "UPDATE image_groups SET name = ?1, updated_at = ?2 WHERE id = ?3",
        params![name, now_ms(), group_id],
    )?;
    if changed == 0 {
        return Err(AppError::NotFound(format!("group {group_id}")));
    }
    get_group(conn, group_id)?.ok_or_else(|| AppError::NotFound(format!("group {group_id}")))
}

pub fn add_member(
    conn: &Connection,
    group_id: &str,
    image_id: &str,
    similarity: Option<f32>,
) -> Result<(), AppError> {
    if get_group(conn, group_id)?.is_none() {
        return Err(AppError::NotFound(format!("group {group_id}")));
    }
    let exists: Option<i64> = conn
        .query_row(
            "SELECT 1 FROM images WHERE id = ?1 AND is_deleted = 0",
            params![image_id],
            |row| row.get(0),
        )
        .optional()?;
    if exists.is_none() {
        return Err(AppError::NotFound(format!("image {image_id}")));
    }
    conn.execute(
        "INSERT OR REPLACE INTO image_group_members (group_id, image_id, similarity, added_at) \
         VALUES (?1, ?2, ?3, ?4)",
        params![group_id, image_id, similarity, now_ms()],
    )?;
    conn.execute(
        "UPDATE image_groups SET updated_at = ?1 WHERE id = ?2",
        params![now_ms(), group_id],
    )?;
    Ok(())
}

pub fn remove_member(conn: &Connection, group_id: &str, image_id: &str) -> Result<(), AppError> {
    conn.execute(
        "DELETE FROM image_group_members WHERE group_id = ?1 AND image_id = ?2",
        params![group_id, image_id],
    )?;
    conn.execute(
        "UPDATE image_groups SET updated_at = ?1 WHERE id = ?2",
        params![now_ms(), group_id],
    )?;
    Ok(())
}

pub fn delete_group(conn: &Connection, group_id: &str) -> Result<(), AppError> {
    let changed = conn.execute("DELETE FROM image_groups WHERE id = ?1", params![group_id])?;
    if changed == 0 {
        return Err(AppError::NotFound(format!("group {group_id}")));
    }
    Ok(())
}

fn validate_name(name: &str) -> Result<String, AppError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput("group name is empty".into()));
    }
    if trimmed.chars().count() > 80 {
        return Err(AppError::InvalidInput(
            "group name must be 80 characters or fewer".into(),
        ));
    }
    Ok(trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{configure, migrations::migrate};

    fn unit(values: &[f32]) -> Vec<f32> {
        let norm = values.iter().map(|v| v * v).sum::<f32>().sqrt();
        values.iter().map(|v| v / norm).collect()
    }

    fn db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        configure(&conn).unwrap();
        migrate(&conn).unwrap();
        conn.execute(
            "INSERT INTO devices (id, name, platform) VALUES ('dev1', 'Test', 'windows')",
            [],
        )
        .unwrap();
        for id in ["img1", "img2", "img3", "img4", "img5"] {
            conn.execute(
                "INSERT INTO images (id, device_id, file_hash, file_path, width, height, \
                  mime_type, file_size, created_at, modified_at, source) \
                 VALUES (?1, 'dev1', ?1, ?1, 100, 100, 'image/png', 1, 1, 1, 'import')",
                params![id],
            )
            .unwrap();
        }
        conn
    }

    #[test]
    fn cluster_groups_look_alikes_and_skips_singletons() {
        let vectors = vec![
            ("a".to_string(), unit(&[1.0, 0.0, 0.0])),
            ("b".to_string(), unit(&[0.98, 0.1, 0.0])),
            ("c".to_string(), unit(&[0.97, -0.1, 0.05])),
            ("d".to_string(), unit(&[0.0, 1.0, 0.0])),
        ];
        let clusters = cluster(&vectors, 0.9);
        assert_eq!(clusters.len(), 1);
        assert_eq!(clusters[0].members.len(), 3);
        assert_eq!(clusters[0].seed, "a");
        assert!(clusters[0].members[0].1 > 0.99);
        // The odd one out is never swallowed into the group.
        assert!(clusters[0].members.iter().all(|(id, _)| id != "d"));
    }

    #[test]
    fn cluster_is_deterministic_and_size_ordered() {
        let vectors = vec![
            ("z".to_string(), unit(&[1.0, 0.0])),
            ("y".to_string(), unit(&[0.99, 0.01])),
            ("x".to_string(), unit(&[0.0, 1.0])),
            ("w".to_string(), unit(&[0.01, 0.99])),
            ("v".to_string(), unit(&[0.7, 0.7])),
        ];
        let first = cluster(&vectors, 0.85);
        let mut shuffled = vectors.clone();
        shuffled.reverse();
        assert_eq!(first, cluster(&shuffled, 0.85));
        assert!(first.len() >= 2);
        assert!(first[0].members.len() >= first[1].members.len());
    }

    #[test]
    fn cluster_ignores_empty_and_mismatched_vectors() {
        let vectors = vec![
            ("a".to_string(), vec![]),
            ("b".to_string(), vec![1.0, 0.0]),
            ("c".to_string(), vec![1.0, 0.0, 0.0]),
        ];
        assert!(cluster(&vectors, 0.8).is_empty());
    }

    #[test]
    fn threshold_is_clamped_to_a_useful_range() {
        assert!((clamp_threshold(0.1) - 0.55).abs() < 1e-6);
        assert!((clamp_threshold(2.0) - 0.99).abs() < 1e-6);
        assert!((clamp_threshold(f32::NAN) - DEFAULT_THRESHOLD).abs() < 1e-6);
    }

    #[test]
    fn rebuild_writes_groups_and_preserves_user_names() {
        let conn = db();
        let vectors = vec![
            ("img1".to_string(), unit(&[1.0, 0.0])),
            ("img2".to_string(), unit(&[0.99, 0.05])),
            ("img3".to_string(), unit(&[0.0, 1.0])),
            ("img4".to_string(), unit(&[0.05, 0.99])),
            ("img5".to_string(), unit(&[0.0, 0.0, 1.0])),
        ];

        let report = rebuild(&conn, &vectors).unwrap();
        assert_eq!(report.groups_created, 2);
        assert_eq!(report.images_grouped, 4);
        assert_eq!(report.images_skipped, 1);
        assert_eq!(report.threshold, 0.8);

        let groups = list_groups(&conn).unwrap();
        assert_eq!(groups.len(), 2);
        assert!(groups.iter().all(|g| g.kind == "visual"));
        assert!(groups.iter().all(|g| g.member_count == 2));

        // Rename the group seeded by img1, then rebuild with the same data.
        let img1_group = groups_for_image(&conn, "img1").unwrap().remove(0);
        rename_group(&conn, &img1_group.id, "Passport photos").unwrap();

        let report = rebuild(&conn, &vectors).unwrap();
        assert_eq!(report.groups_created, 0);
        assert_eq!(report.groups_kept, 2);
        let names: Vec<String> = list_groups(&conn)
            .unwrap()
            .into_iter()
            .map(|g| g.name)
            .collect();
        assert!(names.contains(&"Passport photos".to_string()));
    }

    #[test]
    fn rebuild_drops_groups_that_disappeared() {
        let conn = db();
        let vectors = vec![
            ("img1".to_string(), unit(&[1.0, 0.0])),
            ("img2".to_string(), unit(&[0.99, 0.05])),
        ];
        rebuild(&conn, &vectors).unwrap();
        assert_eq!(list_groups(&conn).unwrap().len(), 1);

        let report = rebuild(&conn, &[]).unwrap();
        assert_eq!(report.groups_created, 0);
        assert!(list_groups(&conn).unwrap().is_empty());
    }

    #[test]
    fn manual_groups_survive_rebuild_and_support_membership() {
        let conn = db();
        let group = create_group(&conn, "  Receipts  ").unwrap();
        assert_eq!(group.name, "Receipts");
        assert_eq!(group.kind, "manual");

        add_member(&conn, &group.id, "img1", None).unwrap();
        add_member(&conn, &group.id, "img3", None).unwrap();
        assert_eq!(list_members(&conn, &group.id).unwrap().len(), 2);
        assert_eq!(groups_for_image(&conn, "img1").unwrap().len(), 1);

        remove_member(&conn, &group.id, "img1").unwrap();
        assert_eq!(list_members(&conn, &group.id).unwrap().len(), 1);
        assert!(groups_for_image(&conn, "img1").unwrap().is_empty());

        rebuild(&conn, &[]).unwrap();
        assert_eq!(
            get_group(&conn, &group.id).unwrap().unwrap().name,
            "Receipts"
        );

        delete_group(&conn, &group.id).unwrap();
        assert!(get_group(&conn, &group.id).unwrap().is_none());
    }

    #[test]
    fn names_are_validated() {
        let conn = db();
        assert!(create_group(&conn, "   ").is_err());
        assert!(create_group(&conn, &"x".repeat(81)).is_err());
        let group = create_group(&conn, "ok").unwrap();
        assert!(rename_group(&conn, &group.id, "").is_err());
        assert!(rename_group(&conn, "missing", "name").is_err());
        assert!(add_member(&conn, &group.id, "nope", None).is_err());
    }

    #[test]
    fn grouping_settings_default_to_off() {
        let conn = db();
        assert!(!grouping_enabled(&conn));
        assert!((threshold(&conn) - DEFAULT_THRESHOLD).abs() < 1e-6);
    }
}
