//! Image tags (migration 002 schema): named labels attached to images.
//! The tables existed since v2 with no commands behind them; this is the
//! data layer the `commands::tags` IPC surface wraps.

use rusqlite::{Connection, params};

use crate::error::AppError;

/// One tag with its use count.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TagInfo {
    pub id: String,
    pub name: String,
    pub color: Option<String>,
    pub image_count: i64,
}

fn clean_name(name: &str) -> Result<String, AppError> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput("tag name cannot be empty".into()));
    }
    if trimmed.chars().count() > 64 {
        return Err(AppError::InvalidInput(
            "tag name must be at most 64 characters".into(),
        ));
    }
    Ok(trimmed.to_string())
}

fn name_taken(conn: &Connection, device_id: &str, name: &str, except_id: Option<&str>) -> bool {
    conn.query_row(
        "SELECT COUNT(*) FROM tags WHERE device_id = ?1 AND name = ?2 AND (?3 IS NULL OR id != ?3)",
        params![device_id, name, except_id],
        |row| row.get::<_, i64>(0),
    )
    .map(|count| count > 0)
    .unwrap_or(false)
}

const TAG_COLUMNS: &str = "t.id, t.name, t.color, COUNT(it.image_id)";

fn row_to_tag(row: &rusqlite::Row<'_>) -> rusqlite::Result<TagInfo> {
    Ok(TagInfo {
        id: row.get(0)?,
        name: row.get(1)?,
        color: row.get(2)?,
        image_count: row.get(3)?,
    })
}

/// All tags on this device with use counts, alphabetical.
pub fn list_tags(conn: &Connection, device_id: &str) -> Result<Vec<TagInfo>, AppError> {
    let sql = format!(
        "SELECT {TAG_COLUMNS} FROM tags t
         LEFT JOIN image_tags it ON it.tag_id = t.id
         WHERE t.device_id = ?1
         GROUP BY t.id ORDER BY t.name COLLATE NOCASE"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![device_id], row_to_tag)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// Create a tag. Duplicate names (per device) are a validation error.
pub fn create_tag(
    conn: &Connection,
    device_id: &str,
    name: &str,
    color: Option<&str>,
) -> Result<TagInfo, AppError> {
    let name = clean_name(name)?;
    if name_taken(conn, device_id, &name, None) {
        return Err(AppError::InvalidInput(format!(
            "a tag named '{name}' already exists"
        )));
    }
    let id = uuid::Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO tags (id, device_id, name, color) VALUES (?1, ?2, ?3, ?4)",
        params![id, device_id, name, color],
    )?;
    Ok(TagInfo {
        id,
        name,
        color: color.map(str::to_string),
        image_count: 0,
    })
}

/// Rename/recolor a tag.
pub fn update_tag(
    conn: &Connection,
    device_id: &str,
    id: &str,
    name: &str,
    color: Option<&str>,
) -> Result<TagInfo, AppError> {
    let name = clean_name(name)?;
    if name.is_empty() || id.is_empty() {
        return Err(AppError::InvalidInput("tag id cannot be empty".into()));
    }
    if name_taken(conn, device_id, &name, Some(id)) {
        return Err(AppError::InvalidInput(format!(
            "a tag named '{name}' already exists"
        )));
    }
    let changed = conn.execute(
        "UPDATE tags SET name = ?1, color = ?2 WHERE id = ?3 AND device_id = ?4",
        params![name, color, id, device_id],
    )?;
    if changed == 0 {
        return Err(AppError::InvalidInput("tag not found".into()));
    }
    Ok(TagInfo {
        id: id.to_string(),
        name,
        color: color.map(str::to_string),
        image_count: 0, // filled by list_tags for callers that need it
    })
}

/// Delete a tag; its image links cascade away. Returns whether it existed.
pub fn delete_tag(conn: &Connection, device_id: &str, id: &str) -> Result<bool, AppError> {
    let deleted = conn.execute(
        "DELETE FROM tags WHERE id = ?1 AND device_id = ?2",
        params![id, device_id],
    )?;
    Ok(deleted > 0)
}

/// Attach a tag to an image (idempotent).
pub fn tag_image(conn: &Connection, image_id: &str, tag_id: &str) -> Result<(), AppError> {
    if image_id.is_empty() || tag_id.is_empty() {
        return Err(AppError::InvalidInput(
            "image and tag ids cannot be empty".into(),
        ));
    }
    conn.execute(
        "INSERT OR IGNORE INTO image_tags (image_id, tag_id) VALUES (?1, ?2)",
        params![image_id, tag_id],
    )?;
    Ok(())
}

/// Detach a tag from an image (idempotent).
pub fn untag_image(conn: &Connection, image_id: &str, tag_id: &str) -> Result<(), AppError> {
    conn.execute(
        "DELETE FROM image_tags WHERE image_id = ?1 AND tag_id = ?2",
        params![image_id, tag_id],
    )?;
    Ok(())
}

/// Tags attached to one image.
pub fn image_tags(conn: &Connection, image_id: &str) -> Result<Vec<TagInfo>, AppError> {
    let sql = format!(
        "SELECT {TAG_COLUMNS} FROM tags t
         JOIN image_tags it ON it.tag_id = t.id
         WHERE it.image_id = ?1
         GROUP BY t.id ORDER BY t.name COLLATE NOCASE"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params![image_id], row_to_tag)?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::queries::ensure_device;

    fn test_conn() -> (Connection, String) {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::configure(&conn).unwrap();
        crate::db::migrations::migrate(&conn).unwrap();
        let device = ensure_device(&conn, "Test Device", "windows").unwrap();
        conn.execute(
            "INSERT INTO images (id, device_id, file_hash, file_path, width, height, \
             mime_type, file_size, created_at, modified_at, source) \
             VALUES ('img1', ?1, 'h1', '/p/a.jpg', 10, 10, 'image/jpeg', 100, 1000, 1000, 'import')",
            params![device],
        )
        .unwrap();
        (conn, device)
    }

    #[test]
    fn tag_lifecycle_create_list_attach_count_detach_delete() {
        let (conn, device) = test_conn();
        let tag = create_tag(&conn, &device, "Receipts", Some("#3366ff")).unwrap();
        assert_eq!(tag.image_count, 0);

        tag_image(&conn, "img1", &tag.id).unwrap();
        tag_image(&conn, "img1", &tag.id).unwrap(); // idempotent

        let list = list_tags(&conn, &device).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].image_count, 1);

        let attached = image_tags(&conn, "img1").unwrap();
        assert_eq!(attached.len(), 1);
        assert_eq!(attached[0].name, "Receipts");

        untag_image(&conn, "img1", &tag.id).unwrap();
        assert_eq!(list_tags(&conn, &device).unwrap()[0].image_count, 0);

        assert!(delete_tag(&conn, &device, &tag.id).unwrap());
        assert!(
            !delete_tag(&conn, &device, &tag.id).unwrap(),
            "second delete is a no-op"
        );
        assert!(list_tags(&conn, &device).unwrap().is_empty());
    }

    #[test]
    fn duplicate_and_blank_names_are_rejected() {
        let (conn, device) = test_conn();
        create_tag(&conn, &device, "Work", None).unwrap();
        assert!(matches!(
            create_tag(&conn, &device, "Work", None),
            Err(AppError::InvalidInput(_))
        ));
        assert!(matches!(
            create_tag(&conn, &device, "  ", None),
            Err(AppError::InvalidInput(_))
        ));
        let long = "x".repeat(65);
        assert!(create_tag(&conn, &device, &long, None).is_err());
    }

    #[test]
    fn update_tag_renames_and_rejects_conflicts() {
        let (conn, device) = test_conn();
        let a = create_tag(&conn, &device, "Alpha", None).unwrap();
        let b = create_tag(&conn, &device, "Beta", None).unwrap();
        let renamed = update_tag(&conn, &device, &a.id, "Alpha 2", Some("#000000")).unwrap();
        assert_eq!(renamed.name, "Alpha 2");
        assert!(update_tag(&conn, &device, &b.id, "Alpha 2", None).is_err());
        assert!(update_tag(&conn, &device, "missing", "Nope", None).is_err());
        assert_eq!(list_tags(&conn, &device).unwrap().len(), 2);
    }
}
