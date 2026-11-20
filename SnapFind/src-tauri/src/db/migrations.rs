use rusqlite::{Connection, Result};

/// Highest schema version this binary knows how to apply.
pub const CURRENT_VERSION: i32 = 3;

/// Bring a connection up to CURRENT_VERSION. Each SQL file records its own
/// version row, so no extra inserts are needed here. Forward-only.
pub fn migrate(conn: &Connection) -> Result<()> {
    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='schema_version'",
        [],
        |r| r.get(0),
    )?;

    let current: i32 = if exists == 0 {
        0
    } else {
        conn.query_row(
            "SELECT COALESCE(MAX(version), 0) FROM schema_version",
            [],
            |r| r.get(0),
        )?
    };

    if current >= CURRENT_VERSION {
        return Ok(());
    }

    let tx = conn.transaction()?;
    if current < 1 {
        tx.execute_batch(include_str!("migrations/001_core.sql"))?;
    }
    if current < 2 {
        tx.execute_batch(include_str!("migrations/002_tags.sql"))?;
    }
    if current < 3 {
        tx.execute_batch(include_str!("migrations/003_sync.sql"))?;
    }
    tx.commit()?;
    Ok(())
}
