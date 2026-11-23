use rusqlite::{Connection, Result};

/// Highest schema version this binary knows how to apply.
pub const CURRENT_VERSION: i32 = 6;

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

    // Use a savepoint instead of `Connection::transaction` so the public
    // signature stays `&Connection` (rusqlite 0.31 requires `&mut` for
    // transactions, which would ripple into `db/search.rs` tests).
    conn.execute_batch("SAVEPOINT snapfind_migration")?;
    let result = (|| -> Result<()> {
        if current < 1 {
            conn.execute_batch(include_str!("migrations/001_core.sql"))?;
        }
        if current < 2 {
            conn.execute_batch(include_str!("migrations/002_tags.sql"))?;
        }
        if current < 3 {
            conn.execute_batch(include_str!("migrations/003_sync.sql"))?;
        }
        if current < 4 {
            conn.execute_batch(include_str!("migrations/004_semantic.sql"))?;
        }
        if current < 5 {
            conn.execute_batch(include_str!("migrations/005_visual_groups.sql"))?;
        }
        if current < 6 {
            conn.execute_batch(include_str!("migrations/006_faces.sql"))?;
        }
        Ok(())
    })();
    match result {
        Ok(()) => conn.execute_batch("RELEASE SAVEPOINT snapfind_migration")?,
        Err(err) => {
            let _ = conn.execute_batch("ROLLBACK TO SAVEPOINT snapfind_migration");
            return Err(err);
        }
    }
    Ok(())
}
