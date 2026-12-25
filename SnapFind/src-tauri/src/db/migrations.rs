use rusqlite::{Connection, Result};

/// Highest schema version this binary knows how to apply.
pub const CURRENT_VERSION: i32 = 12;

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

    if current > CURRENT_VERSION {
        // A database written by a newer build: running this binary against
        // an unknown schema risks corrupting it, so refuse instead of
        // silently proceeding.
        return Err(rusqlite::Error::InvalidQuery);
    }
    if current == CURRENT_VERSION {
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
        if current < 7 {
            apply_trigram_migration(conn)?;
        }
        if current < 8 {
            conn.execute_batch(include_str!("migrations/008_privacy_defaults.sql"))?;
        }
        if current < 9 {
            conn.execute_batch(include_str!("migrations/009_local_clip.sql"))?;
        }
        if current < 10 {
            conn.execute_batch(include_str!("migrations/010_local_meaning.sql"))?;
        }
        if current < 11 {
            conn.execute_batch(include_str!("migrations/011_gallery_upload_queue.sql"))?;
        }
        if current < 12 {
            conn.execute_batch(include_str!("migrations/012_raw_and_exif_camera.sql"))?;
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

/// Apply 007_trigram.sql behind a nested savepoint. Builds whose bundled
/// SQLite lacks the FTS5 trigram tokenizer must not fail startup: the fuzzy
/// channel simply stays off (db/search.rs checks for the table) and exact
/// search keeps working. The version row is still recorded so the migration
/// is not retried on every launch.
fn apply_trigram_migration(conn: &Connection) -> Result<()> {
    conn.execute_batch("SAVEPOINT snapfind_trigram")?;
    match conn.execute_batch(include_str!("migrations/007_trigram.sql")) {
        Ok(()) => conn.execute_batch("RELEASE SAVEPOINT snapfind_trigram"),
        Err(err) => {
            tracing::warn!(
                "trigram index unavailable in this SQLite build, fuzzy search disabled: {err}"
            );
            conn.execute_batch("ROLLBACK TO SAVEPOINT snapfind_trigram")?;
            conn.execute_batch("RELEASE SAVEPOINT snapfind_trigram")?;
            conn.execute(
                "INSERT INTO schema_version (version, description) VALUES (7, ?1)",
                rusqlite::params![
                    "Trigram index skipped: tokenizer unavailable in this SQLite build"
                ],
            )
            .map(|_| ())
        }
    }
}
