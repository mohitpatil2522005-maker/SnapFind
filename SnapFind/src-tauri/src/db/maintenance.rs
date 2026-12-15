//! Periodic database maintenance (docs/database-plan.md "Index maintenance"):
//! query-planner statistics (ANALYZE, weekly), file reclaim (VACUUM,
//! monthly), and purging soft-deleted images older than 30 days.
//!
//! Scheduling is timestamp-in-settings: `last_maintenance_at` /
//! `last_vacuum_at` (Unix ms). `run_due_maintenance` is called once at
//! startup on the primary connection, before the search connection opens,
//! and never fails startup — every step is best-effort with a warning.

use rusqlite::Connection;

use crate::db::queries::{get_setting, now_ms, set_setting};
use crate::error::AppError;

const ANALYZE_INTERVAL_MS: i64 = 7 * 24 * 60 * 60 * 1000;
const VACUUM_INTERVAL_MS: i64 = 30 * ANALYZE_INTERVAL_MS;
/// Soft-deleted images older than this are purged for good.
const SOFT_DELETE_RETENTION_MS: i64 = 30 * 24 * 60 * 60 * 1000;

const LAST_MAINTENANCE_SETTING: &str = "last_maintenance_at";
const LAST_VACUUM_SETTING: &str = "last_vacuum_at";

#[derive(Debug, Clone, Default, PartialEq)]
pub struct MaintenanceReport {
    pub analyzed: bool,
    pub vacuumed: bool,
    pub purged_soft_deleted: i64,
}

fn setting_ms(conn: &Connection, key: &str) -> Option<i64> {
    get_setting(conn, key)
        .ok()
        .flatten()
        .and_then(|value| value.parse::<i64>().ok())
}

fn due(last: Option<i64>, interval: i64, now: i64) -> bool {
    match last {
        None => true,
        Some(at) => now - at >= interval,
    }
}

/// Permanently delete soft-deleted images whose deletion is older than the
/// retention window. Their OCR/embedding rows cascade; thumbnail files on
/// disk are left for the orphaned-file sweep (none exists yet — the rows
/// are the index of record and re-import recreates them cleanly).
pub fn purge_soft_deleted(conn: &Connection, now_ms: i64) -> Result<i64, AppError> {
    let cutoff = now_ms - SOFT_DELETE_RETENTION_MS;
    let deleted = conn.execute(
        "DELETE FROM images WHERE is_deleted = 1 AND deleted_at IS NOT NULL AND deleted_at < ?1",
        rusqlite::params![cutoff],
    )?;
    Ok(deleted as i64)
}

/// Run whichever maintenance steps are due. Best-effort per step.
pub fn run_due_maintenance(conn: &Connection) -> MaintenanceReport {
    let now = now_ms();
    let mut report = MaintenanceReport::default();

    if due(
        setting_ms(conn, LAST_MAINTENANCE_SETTING),
        ANALYZE_INTERVAL_MS,
        now,
    ) {
        match conn.execute_batch("ANALYZE") {
            Ok(()) => {
                report.analyzed = true;
                let _ = set_setting(conn, LAST_MAINTENANCE_SETTING, &now.to_string());
            }
            Err(err) => tracing::warn!("ANALYZE failed (continuing): {err}"),
        }
    }

    match purge_soft_deleted(conn, now) {
        Ok(count) => report.purged_soft_deleted = count,
        Err(err) => tracing::warn!("soft-delete purge failed (continuing): {err}"),
    }

    if due(
        setting_ms(conn, LAST_VACUUM_SETTING),
        VACUUM_INTERVAL_MS,
        now,
    ) {
        // VACUUM cannot run inside a transaction; startup calls this on a
        // fresh connection before serving queries, so that holds.
        match conn.execute_batch("VACUUM") {
            Ok(()) => {
                report.vacuumed = true;
                let _ = set_setting(conn, LAST_VACUUM_SETTING, &now.to_string());
            }
            Err(err) => tracing::warn!("VACUUM failed (continuing): {err}"),
        }
    }

    report
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::queries::ensure_device;

    fn test_conn() -> (Connection, String) {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::configure(&conn).unwrap();
        crate::db::migrations::migrate(&conn).unwrap();
        let device = ensure_device(&conn, "Test", "windows").unwrap();
        (conn, device)
    }

    fn insert_image(conn: &Connection, device: &str, id: &str, deleted_at: Option<i64>) {
        conn.execute(
            "INSERT INTO images (id, device_id, file_hash, file_path, width, height, \
             mime_type, file_size, created_at, modified_at, source, is_deleted, deleted_at) \
             VALUES (?1, ?2, ?3, '/p/x.jpg', 1, 1, 'image/jpeg', 1, 1000, 1000, 'import', ?4, ?5)",
            rusqlite::params![
                id,
                device,
                format!("hash-{id}"),
                if deleted_at.is_some() { 1 } else { 0 },
                deleted_at
            ],
        )
        .unwrap();
    }

    #[test]
    fn first_run_analyzes_and_stamps_then_is_quiet() {
        let (conn, _device) = test_conn();
        let first = run_due_maintenance(&conn);
        assert!(first.analyzed, "fresh DB has no stamp: ANALYZE is due");
        assert!(
            first.vacuumed,
            "fresh DB has no vacuum stamp: VACUUM is due"
        );
        let second = run_due_maintenance(&conn);
        assert!(
            !second.analyzed && !second.vacuumed,
            "stamps make run 2 a no-op"
        );
    }

    #[test]
    fn backdated_stamp_makes_analyze_due_again() {
        let (conn, _device) = test_conn();
        let _ = run_due_maintenance(&conn);
        let stale = (now_ms() - ANALYZE_INTERVAL_MS - 1).to_string();
        set_setting(&conn, LAST_MAINTENANCE_SETTING, &stale).unwrap();
        let report = run_due_maintenance(&conn);
        assert!(report.analyzed);
        assert!(!report.vacuumed, "vacuum stamp is still fresh");
    }

    #[test]
    fn purge_removes_only_expired_soft_deletes() {
        let (conn, device) = test_conn();
        let now = now_ms();
        insert_image(
            &conn,
            &device,
            "old",
            Some(now - SOFT_DELETE_RETENTION_MS - 1000),
        );
        insert_image(&conn, &device, "recent", Some(now - 1000));
        insert_image(&conn, &device, "live", None);
        let purged = purge_soft_deleted(&conn, now).unwrap();
        assert_eq!(purged, 1);
        let remaining: i64 = conn
            .query_row("SELECT COUNT(*) FROM images", [], |row| row.get(0))
            .unwrap();
        assert_eq!(remaining, 2);
    }
}
