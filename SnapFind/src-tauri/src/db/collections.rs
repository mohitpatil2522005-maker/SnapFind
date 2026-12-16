//! Smart collections (migration 002 schema): saved searches that stay
//! alive — membership is evaluated live from the stored query instead of
//! snapshot at creation time (docs/database-plan.md smart_collections).

use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};

use crate::db::queries::now_ms;
use crate::db::search::{SemanticContext, search_with};
use crate::db::search_models::{SearchFilters, SearchMode, SearchQuery};
use crate::error::AppError;

/// Query stored in `smart_collections.query_json`. All fields optional;
/// empty query matches everything (scoped by the filters below).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SmartQuery {
    pub text: Option<String>,
    pub date_from: Option<i64>,
    pub date_to: Option<i64>,
    pub folder: Option<String>,
    pub tags: Vec<String>,
    pub confidence_min: Option<f64>,
    pub sources: Vec<String>,
}

/// One smart collection with a live match count.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartCollectionInfo {
    pub id: String,
    pub name: String,
    pub query: SmartQuery,
    pub match_count: u32,
    pub created_at: i64,
    pub updated_at: i64,
}

fn clean_name(name: &str) -> Result<String, AppError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput(
            "collection name cannot be empty".into(),
        ));
    }
    if trimmed.chars().count() > 64 {
        return Err(AppError::InvalidInput(
            "collection name must be at most 64 characters".into(),
        ));
    }
    Ok(trimmed.to_string())
}

fn name_taken(conn: &Connection, device_id: &str, name: &str, except_id: Option<&str>) -> bool {
    conn.query_row(
        "SELECT COUNT(*) FROM smart_collections \
         WHERE device_id = ?1 AND name = ?2 AND (?3 IS NULL OR id != ?3)",
        params![device_id, name, except_id],
        |row| row.get::<_, i64>(0),
    )
    .map(|count| count > 0)
    .unwrap_or(false)
}

fn parse_query(raw: &str) -> SmartQuery {
    serde_json::from_str(raw).unwrap_or_default()
}

/// Evaluate a stored query to the ids of currently matching live images.
/// Text queries go through the normal hybrid search (page cap 200);
/// filter-only queries use a direct SQL path so large libraries are not
/// truncated by the page limit.
pub fn evaluate_query(
    conn: &Connection,
    device_id: &str,
    query: &SmartQuery,
) -> Result<Vec<String>, AppError> {
    let has_text = query
        .text
        .as_deref()
        .map(|text| !text.trim().is_empty())
        .unwrap_or(false);

    if !has_text {
        let mut sql =
            String::from("SELECT i.id FROM images i WHERE i.is_deleted = 0 AND i.device_id = ?1");
        let mut values: Vec<Box<dyn rusqlite::ToSql>> = vec![Box::new(device_id.to_string())];
        if let Some(from) = query.date_from {
            sql.push_str(" AND i.created_at >= ?");
            values.push(Box::new(from));
        }
        if let Some(to) = query.date_to {
            sql.push_str(" AND i.created_at <= ?");
            values.push(Box::new(to));
        }
        if let Some(folder) = &query.folder {
            sql.push_str(" AND i.folder = ?");
            values.push(Box::new(folder.clone()));
        }
        if let Some(min) = query.confidence_min {
            sql.push_str(
                " AND EXISTS (SELECT 1 FROM ocr_results o WHERE o.image_id = i.id AND o.confidence_avg >= ?)",
            );
            values.push(Box::new(min));
        }
        if !query.sources.is_empty() {
            let start = values.len();
            let placeholders = (0..query.sources.len())
                .map(|index| format!("?{}", start + index + 1))
                .collect::<Vec<_>>()
                .join(", ");
            sql.push_str(&format!(" AND i.source IN ({placeholders})"));
            for source in &query.sources {
                values.push(Box::new(source.clone()));
            }
        }
        for tag in &query.tags {
            sql.push_str(
                " AND EXISTS (SELECT 1 FROM image_tags it JOIN tags t ON t.id = it.tag_id \
                 WHERE it.image_id = i.id AND t.name = ?)",
            );
            values.push(Box::new(tag.clone()));
        }
        sql.push_str(" ORDER BY i.created_at DESC, i.id DESC");
        let params: Vec<&dyn rusqlite::ToSql> = values.iter().map(|v| v.as_ref()).collect();
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map(params.as_slice(), |row| row.get::<_, String>(0))?;
        let mut ids = Vec::new();
        for row in rows {
            ids.push(row?);
        }
        return Ok(ids);
    }

    // Text path: the normal hybrid search, then tag/source post-filters
    // the search language itself cannot express.
    let filters = SearchFilters {
        date_from: query.date_from,
        date_to: query.date_to,
        folder: query.folder.clone(),
        confidence_min: query.confidence_min,
        source: if query.sources.len() == 1 {
            Some(query.sources[0].clone())
        } else {
            None
        },
        // Smart collections post-filter tags themselves (the search
        // language cannot express them), so the hybrid path stays unfiltered.
        tag_ids: None,
    };
    let page = search_with(
        conn,
        &SearchQuery {
            text: query.text.clone().unwrap_or_default(),
            filters,
            mode: SearchMode::All,
            limit: 200,
            cursor: None,
            query_embedding: None,
        },
        None::<&SemanticContext<'_>>,
    )
    .map_err(|err| AppError::Database(err.to_string()))?;

    let mut ids: Vec<String> = page
        .results
        .into_iter()
        .map(|result| result.image_id)
        .collect();
    if !query.sources.is_empty() && query.sources.len() > 1 {
        ids.retain(|id| {
            conn.query_row(
                "SELECT source FROM images WHERE id = ?1",
                params![id],
                |row| row.get::<_, String>(0),
            )
            .map(|source| query.sources.contains(&source))
            .unwrap_or(false)
        });
    }
    for tag in &query.tags {
        ids.retain(|id| {
            conn.query_row(
                "SELECT COUNT(*) FROM image_tags it JOIN tags t ON t.id = it.tag_id \
                 WHERE it.image_id = ?1 AND t.name = ?2",
                params![id, tag],
                |row| row.get::<_, i64>(0),
            )
            .map(|count| count > 0)
            .unwrap_or(false)
        });
    }
    Ok(ids)
}

/// All collections on this device with live match counts.
pub fn list_collections(
    conn: &Connection,
    device_id: &str,
) -> Result<Vec<SmartCollectionInfo>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT id, name, query_json, created_at, updated_at FROM smart_collections \
         WHERE device_id = ?1 ORDER BY name COLLATE NOCASE",
    )?;
    let rows: Vec<(String, String, String, i64, i64)> = stmt
        .query_map(params![device_id], |row| {
            Ok((
                row.get(0)?,
                row.get(1)?,
                row.get(2)?,
                row.get(3)?,
                row.get(4)?,
            ))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    drop(stmt);

    let mut out = Vec::new();
    for (id, name, raw_query, created_at, updated_at) in rows {
        let query = parse_query(&raw_query);
        let match_count = evaluate_query(conn, device_id, &query)
            .map(|ids| ids.len() as u32)
            .unwrap_or(0);
        out.push(SmartCollectionInfo {
            id,
            name,
            query,
            match_count,
            created_at,
            updated_at,
        });
    }
    Ok(out)
}

/// Create a collection with a stored query.
pub fn create_collection(
    conn: &Connection,
    device_id: &str,
    name: &str,
    query: &SmartQuery,
) -> Result<SmartCollectionInfo, AppError> {
    let name = clean_name(name)?;
    if name_taken(conn, device_id, &name, None) {
        return Err(AppError::InvalidInput(format!(
            "a collection named '{name}' already exists"
        )));
    }
    let id = uuid::Uuid::new_v4().to_string();
    let now = now_ms();
    conn.execute(
        "INSERT INTO smart_collections (id, device_id, name, query_json, created_at, updated_at) \
         VALUES (?1, ?2, ?3, ?4, ?5, ?5)",
        params![id, device_id, name, serde_json::to_string(query)?, now],
    )?;
    Ok(SmartCollectionInfo {
        match_count: evaluate_query(conn, device_id, query)
            .map(|ids| ids.len() as u32)
            .unwrap_or(0),
        id,
        name,
        query: query.clone(),
        created_at: now,
        updated_at: now,
    })
}

/// Rename/replace the query of a collection.
pub fn update_collection(
    conn: &Connection,
    device_id: &str,
    id: &str,
    name: &str,
    query: &SmartQuery,
) -> Result<SmartCollectionInfo, AppError> {
    let name = clean_name(name)?;
    if name_taken(conn, device_id, &name, Some(id)) {
        return Err(AppError::InvalidInput(format!(
            "a collection named '{name}' already exists"
        )));
    }
    let now = now_ms();
    let changed = conn.execute(
        "UPDATE smart_collections SET name = ?1, query_json = ?2, updated_at = ?3 \
         WHERE id = ?4 AND device_id = ?5",
        params![name, serde_json::to_string(query)?, now, id, device_id],
    )?;
    if changed == 0 {
        return Err(AppError::InvalidInput("collection not found".into()));
    }
    Ok(SmartCollectionInfo {
        match_count: evaluate_query(conn, device_id, query)
            .map(|ids| ids.len() as u32)
            .unwrap_or(0),
        id: id.to_string(),
        name,
        query: query.clone(),
        created_at: now,
        updated_at: now,
    })
}

/// Delete a collection. Returns whether it existed.
pub fn delete_collection(conn: &Connection, device_id: &str, id: &str) -> Result<bool, AppError> {
    let deleted = conn.execute(
        "DELETE FROM smart_collections WHERE id = ?1 AND device_id = ?2",
        params![id, device_id],
    )?;
    Ok(deleted > 0)
}

/// Live member ids of one collection.
pub fn collection_images(
    conn: &Connection,
    device_id: &str,
    id: &str,
) -> Result<Vec<String>, AppError> {
    let raw: String = conn.query_row(
        "SELECT query_json FROM smart_collections WHERE id = ?1 AND device_id = ?2",
        params![id, device_id],
        |row| row.get(0),
    )?;
    evaluate_query(conn, device_id, &parse_query(&raw))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::models::OcrRecord;
    use crate::db::queries::{ensure_device, upsert_ocr};

    fn test_conn() -> (Connection, String) {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::configure(&conn).unwrap();
        crate::db::migrations::migrate(&conn).unwrap();
        let device = ensure_device(&conn, "Test", "windows").unwrap();
        for (id, folder, created, source, text) in [
            ("img1", "Receipts", 1000i64, "import", "invoice total"),
            ("img2", "Receipts", 2000, "import", "invoice copy"),
            ("img3", "Trips", 3000, "screenshot", "sunset beach"),
        ] {
            conn.execute(
                "INSERT INTO images (id, device_id, file_hash, file_path, width, height, \
                 mime_type, file_size, created_at, modified_at, source, folder) \
                 VALUES (?1, ?2, ?3, '/p/x.jpg', 1, 1, 'image/jpeg', 1, ?4, ?4, ?5, ?6)",
                params![id, device, format!("h-{id}"), created, source, folder],
            )
            .unwrap();
            upsert_ocr(
                &conn,
                &OcrRecord {
                    image_id: id.into(),
                    engine: "test".into(),
                    engine_version: None,
                    full_text: text.into(),
                    blocks: vec![],
                    languages: vec!["en".into()],
                    processed_at: created,
                    processing_time_ms: 1,
                    confidence_avg: 0.9,
                    confidence_min: 0.9,
                    word_count: 2,
                    line_count: 1,
                    is_handwriting: false,
                    is_structured: false,
                    error: None,
                },
            )
            .unwrap();
        }
        (conn, device)
    }

    #[test]
    fn filter_only_query_evaluates_by_folder_and_date() {
        let (conn, device) = test_conn();
        let query = SmartQuery {
            folder: Some("Receipts".into()),
            date_from: Some(1500),
            ..Default::default()
        };
        assert_eq!(
            evaluate_query(&conn, &device, &query).unwrap(),
            vec!["img2"]
        );
    }

    #[test]
    fn text_query_uses_search_then_postfilters() {
        let (conn, device) = test_conn();
        let tag = crate::db::tags::create_tag(&conn, &device, "Bills", None).unwrap();
        crate::db::tags::tag_image(&conn, "img1", &tag.id).unwrap();
        let query = SmartQuery {
            text: Some("invoice".into()),
            tags: vec!["Bills".into()],
            ..Default::default()
        };
        assert_eq!(
            evaluate_query(&conn, &device, &query).unwrap(),
            vec!["img1"]
        );
    }

    #[test]
    fn crud_round_trip_with_live_counts() {
        let (conn, device) = test_conn();
        let created = create_collection(
            &conn,
            &device,
            "Receipts 2024",
            &SmartQuery {
                folder: Some("Receipts".into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(created.match_count, 2);

        let query = SmartQuery {
            text: Some("sunset".into()),
            ..Default::default()
        };
        let updated = update_collection(&conn, &device, &created.id, "Beach", &query).unwrap();
        assert_eq!(updated.match_count, 1);
        assert_eq!(
            collection_images(&conn, &device, &created.id).unwrap(),
            vec!["img3"]
        );

        assert!(create_collection(&conn, &device, "Beach", &query).is_err());
        assert!(delete_collection(&conn, &device, &created.id).unwrap());
        assert!(list_collections(&conn, &device).unwrap().is_empty());
    }
}
