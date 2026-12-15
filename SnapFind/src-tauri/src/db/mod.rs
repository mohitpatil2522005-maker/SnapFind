pub mod faces;
pub mod groups;
pub mod collections;
pub mod hybrid;
pub mod maintenance;
pub mod migrations;
pub mod models;
pub mod queries;
pub mod search;
pub mod search_models;
pub mod semantic;
pub mod semantic_models;
pub mod tags;

use std::sync::{Arc, Mutex, MutexGuard};

use rusqlite::Connection;

use crate::error::AppError;

/// Shared database handle managed by Tauri state.
#[derive(Clone)]
pub struct DbState(pub Arc<Mutex<Connection>>);

impl DbState {
    /// Lock the connection, mapping lock poisoning to an app error.
    pub fn lock(&self) -> Result<MutexGuard<'_, Connection>, AppError> {
        self.0
            .lock()
            .map_err(|_| AppError::Database("database lock poisoned".into()))
    }
}

/// Apply the production pragmas from docs/database-plan.md. Call once per
/// connection, before running migrations.
pub fn configure(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "PRAGMA page_size = 4096;
         PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA cache_size = -32768;
         PRAGMA temp_store = MEMORY;
         PRAGMA mmap_size = 268435456;
         PRAGMA busy_timeout = 5000;
         PRAGMA foreign_keys = ON;",
    )
}

/// Open (creating if needed) the database at `path`, apply pragmas and run
/// migrations.
///
/// `passphrase` enables SQLCipher encryption when the `encrypted` feature is
/// compiled in (Plus tier — see docs/security-plan.md). It is ignored on
/// non-encrypted builds; release builds for paying users must be compiled
/// with `--features encrypted`.
pub fn open(path: &std::path::Path, passphrase: Option<&str>) -> Result<Connection, AppError> {
    let conn = Connection::open(path).map_err(AppError::from)?;
    configure(&conn).map_err(AppError::from)?;
    apply_key(&conn, passphrase)?;
    migrations::migrate(&conn)?;
    Ok(conn)
}

/// Open an isolated in-memory database (tests).
pub fn open_in_memory() -> Result<Connection, AppError> {
    let conn = Connection::open_in_memory().map_err(AppError::from)?;
    configure(&conn).map_err(AppError::from)?;
    Ok(conn)
}

/// Apply the SQLCipher key. On builds without the `encrypted` feature this is
/// a no-op so the same code paths work in development.
fn apply_key(conn: &Connection, passphrase: Option<&str>) -> Result<(), AppError> {
    #[cfg(feature = "encrypted")]
    {
        if let Some(key) = passphrase {
            conn.pragma_update(None, "key", key)
                .map_err(AppError::from)?;
        }
    }
    #[cfg(not(feature = "encrypted"))]
    {
        let _ = (conn, passphrase);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn in_memory_db_applies_pragmas() {
        let conn = open_in_memory().unwrap();
        let fk: i64 = conn
            .query_row("PRAGMA foreign_keys", [], |r| r.get(0))
            .unwrap();
        assert_eq!(fk, 1);
    }
}
