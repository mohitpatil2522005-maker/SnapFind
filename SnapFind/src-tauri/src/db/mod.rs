pub mod collections;
pub mod faces;
pub mod groups;
pub mod hybrid;
pub mod local_clip;
pub mod local_meaning;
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

/// Apply the SQLCipher key. On builds without the `encrypted` feature this
/// is a no-op (with a loud warning if a passphrase was supplied, so nobody
/// believes the database is encrypted when it is not).
fn apply_key(conn: &Connection, passphrase: Option<&str>) -> Result<(), AppError> {
    #[cfg(feature = "encrypted")]
    {
        if let Some(key) = passphrase {
            let escaped = key.replace('\'', "''");
            conn.execute_batch(&format!("PRAGMA key = '{escaped}'"))
                .map_err(AppError::from)?;
            // Force header decryption now so a wrong passphrase (or a
            // plaintext database opened by an encrypted build) fails with
            // a clear message instead of a cryptic SQLite error later.
            conn.query_row("SELECT COUNT(*) FROM sqlite_master", [], |_| Ok(()))
                .map_err(|_| {
                    AppError::InvalidInput(
                        "could not decrypt the library database (wrong passphrase, \
                         or a plaintext database opened by an encrypted build)"
                            .into(),
                    )
                })?;
        }
    }
    #[cfg(not(feature = "encrypted"))]
    {
        if passphrase.is_some() {
            tracing::warn!(
                "a database passphrase was supplied but this build has no \
                 `encrypted` feature — the database is NOT encrypted"
            );
        }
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

    #[cfg(feature = "encrypted")]
    #[test]
    fn encrypted_database_round_trips_and_rejects_wrong_passphrase() {
        let path =
            std::env::temp_dir().join(format!("snapfind-sqlcipher-test-{}.db", std::process::id()));
        let _ = std::fs::remove_file(&path);

        // Create + populate under the right passphrase.
        {
            let conn = open(&path, Some("correct horse battery")).unwrap();
            crate::db::queries::ensure_device(&conn, "Test", "windows").unwrap();
        }
        // Raw bytes must not contain a plaintext SQLite header.
        let bytes = std::fs::read(&path).unwrap();
        assert!(
            !bytes.starts_with(b"SQLite format 3"),
            "encrypted file must not carry a plaintext header"
        );
        // Reopen with the right passphrase: data visible.
        {
            let conn = open(&path, Some("correct horse battery")).unwrap();
            let devices: i64 = conn
                .query_row("SELECT COUNT(*) FROM devices", [], |r| r.get(0))
                .unwrap();
            assert_eq!(devices, 1);
        }
        // Wrong passphrase: clear error, no silent empty database.
        let wrong = open(&path, Some("wrong passphrase"));
        assert!(wrong.is_err(), "wrong passphrase must be rejected");

        let _ = std::fs::remove_file(&path);
    }
}
