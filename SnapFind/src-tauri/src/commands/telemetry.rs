//! Opt-in local telemetry + crash capture (docs/observability-plan.md).
//!
//! Both writers are **off by default** and file-local: events append to
//! `<app data>/logs/telemetry.jsonl`, crashes to `<app data>/logs/crashes.log`.
//! Nothing here touches the network — a future Sentry/Plausible uplink
//! would read these same files, behind the same settings. Event names are
//! allow-listed so free-form payloads (queries, paths, text) can never be
//! recorded by accident.

use std::io::Write;
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use tauri::{AppHandle, Manager, State};

use crate::db::DbState;
use crate::db::queries::{get_setting, now_ms};
use crate::error::AppError;

/// The only event names the frontend may record.
pub const TELEMETRY_EVENTS: &[&str] = &[
    "app_started",
    "search_performed",
    "import_completed",
    "oauth_signin",
    "password_reset_sent",
];

fn setting_enabled(conn: &Connection, key: &str) -> bool {
    get_setting(conn, key)
        .ok()
        .flatten()
        .map(|value| value == "true")
        .unwrap_or(false)
}

fn append_line(path: &Path, line: &str) -> Result<(), AppError> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)?;
    writeln!(file, "{line}")?;
    Ok(())
}

/// Record one allow-listed event if telemetry is enabled. Returns whether
/// anything was written.
fn record_event(conn: &Connection, log_dir: &Path, event: &str) -> Result<bool, AppError> {
    if !TELEMETRY_EVENTS.contains(&event) || !setting_enabled(conn, "telemetry_enabled") {
        return Ok(false);
    }
    let line = serde_json::json!({ "ts": now_ms(), "event": event }).to_string();
    append_line(&log_dir.join("telemetry.jsonl"), &line)?;
    Ok(true)
}

/// Append a scrubbed crash line if crash reporting is enabled.
fn record_crash(conn: &Connection, log_dir: &Path, message: &str) -> Result<bool, AppError> {
    if !setting_enabled(conn, "crash_reporting_enabled") {
        return Ok(false);
    }
    let scrubbed = crate::commands::app::scrub_log_line(message.trim());
    let truncated: String = scrubbed.chars().take(1000).collect();
    append_line(
        &log_dir.join("crashes.log"),
        &format!("{} {truncated}", now_ms()),
    )?;
    Ok(true)
}

fn logs_dir(app: &AppHandle) -> Result<PathBuf, AppError> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|err| AppError::Io(format!("could not resolve the app data directory: {err}")))?
        .join(crate::utils::logging::LOG_DIR_NAME);
    Ok(dir)
}

#[tauri::command]
pub async fn record_telemetry_event(
    event: String,
    app: AppHandle,
    state: State<'_, DbState>,
) -> Result<bool, AppError> {
    let dir = logs_dir(&app)?;
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        record_event(&conn, &dir, &event)
    })
    .await
    .map_err(|err| AppError::Internal(format!("telemetry task failed: {err}")))?
}

#[tauri::command]
pub async fn record_crash_report(
    message: String,
    app: AppHandle,
    state: State<'_, DbState>,
) -> Result<bool, AppError> {
    let dir = logs_dir(&app)?;
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        record_crash(&conn, &dir, &message)
    })
    .await
    .map_err(|err| AppError::Internal(format!("crash report task failed: {err}")))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_conn(telemetry: bool, crash: bool) -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::configure(&conn).unwrap();
        crate::db::migrations::migrate(&conn).unwrap();
        crate::db::queries::set_setting(
            &conn,
            "telemetry_enabled",
            if telemetry { "true" } else { "false" },
        )
        .unwrap();
        crate::db::queries::set_setting(
            &conn,
            "crash_reporting_enabled",
            if crash { "true" } else { "false" },
        )
        .unwrap();
        conn
    }

    fn temp_logs(tag: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("snapfind-telemetry-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn events_are_written_only_when_enabled_and_allowlisted() {
        let dir = temp_logs("events");
        let off = test_conn(false, false);
        assert!(!record_event(&off, &dir, "app_started").unwrap());
        assert!(!dir.join("telemetry.jsonl").exists());

        let on = test_conn(true, false);
        assert!(!record_event(&on, &dir, "made_up_event").unwrap());
        assert!(record_event(&on, &dir, "search_performed").unwrap());
        let content = std::fs::read_to_string(dir.join("telemetry.jsonl")).unwrap();
        assert!(
            content.contains("\"event\":\"search_performed\""),
            "got: {content}"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn crashes_are_scrubbed_and_gated() {
        let dir = temp_logs("crash");
        let off = test_conn(true, false);
        assert!(!record_crash(&off, &dir, "boom at C:\\Users\\me\\photo.jpg").unwrap());

        let on = test_conn(true, true);
        assert!(record_crash(&on, &dir, "boom at C:\\Users\\me\\photo.jpg").unwrap());
        let content = std::fs::read_to_string(dir.join("crashes.log")).unwrap();
        assert!(
            !content.contains("C:\\Users"),
            "paths must be scrubbed: {content}"
        );
        assert!(content.contains("<path>"), "got: {content}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
