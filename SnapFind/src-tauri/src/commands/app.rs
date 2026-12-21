//! Commands that reveal app locations in the operating system's file manager.
//!
//! Used by the About settings window ("Open data folder" / "Open log").

use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

use crate::db::DbState;
use crate::db::queries::SECRET_SETTING_KEYS;
use crate::error::AppError;
use crate::utils::logging;

/// Resolve the app data folder, creating it when missing.
fn app_data_dir(app: &AppHandle) -> Result<PathBuf, AppError> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|err| AppError::Io(format!("could not resolve the app data directory: {err}")))?;
    std::fs::create_dir_all(&dir)
        .map_err(|err| AppError::Io(format!("could not create the app data directory: {err}")))?;
    Ok(dir)
}

/// Open the app data folder (database, models, logs) in the file manager.
#[tauri::command]
pub fn open_data_folder(app: AppHandle) -> Result<(), AppError> {
    let dir = app_data_dir(&app)?;
    app.opener()
        .open_path(dir.to_string_lossy().to_string(), None::<String>)
        .map_err(|err| AppError::Io(format!("could not open the data folder: {err}")))
}

/// Reveal the log file in the file manager.
///
/// When no log file exists yet, the log folder is opened instead.
#[tauri::command]
pub fn open_log(app: AppHandle) -> Result<(), AppError> {
    let dir = app_data_dir(&app)?;
    let log_file = logging::log_path(&dir);
    let opener = app.opener();
    if log_file.exists() {
        opener
            .reveal_item_in_dir(&log_file)
            .map_err(|err| AppError::Io(format!("could not reveal the log file: {err}")))
    } else {
        let logs_dir = dir.join(logging::LOG_DIR_NAME);
        std::fs::create_dir_all(&logs_dir)
            .map_err(|err| AppError::Io(format!("could not create the log folder: {err}")))?;
        opener
            .open_path(logs_dir.to_string_lossy().to_string(), None::<String>)
            .map_err(|err| AppError::Io(format!("could not open the log folder: {err}")))
    }
}

/// The paths the About window shows (data folder and log file).
#[tauri::command]
pub fn get_app_paths(app: AppHandle) -> Result<AppPaths, AppError> {
    let dir = app_data_dir(&app)?;
    Ok(AppPaths {
        data_dir: dir.to_string_lossy().to_string(),
        log_file: logging::log_path(&dir).to_string_lossy().to_string(),
    })
}

/// Build the opt-in diagnostics bundle (docs/support-plan.md,
/// docs/observability-plan.md): version/platform, library and queue counts,
/// settings with secrets removed, and a scrubbed log tail. The bundle is
/// generated locally and only leaves the device when the user shares it.
#[tauri::command]
pub async fn export_diagnostics(
    app: AppHandle,
    state: State<'_, DbState>,
) -> Result<String, AppError> {
    let dir = app_data_dir(&app)?;
    let log_file = logging::log_path(&dir);
    let db = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        Ok(build_diagnostics_json(&conn, &log_file))
    })
    .await
    .map_err(|err| AppError::Internal(format!("diagnostics task failed: {err}")))?
}

/// Bytes of log tail considered for the bundle.
const LOG_TAIL_BYTES: u64 = 512 * 1024;
/// Log lines kept in the bundle.
const LOG_TAIL_LINES: usize = 200;

/// Whether a settings key must never leave the device in a diagnostics
/// bundle: known secrets, anything credential-shaped, and local-account
/// rows (which hold password hashes under `local_account_users`).
fn is_secret_setting_key(key: &str) -> bool {
    if SECRET_SETTING_KEYS.contains(&key) {
        return true;
    }
    let lower = key.to_ascii_lowercase();
    lower.starts_with("local_account")
        || lower.starts_with("local_user")
        || lower.contains("password")
        || lower.contains("token")
        || lower.contains("secret")
        || lower.contains("hash")
        || lower.ends_with("_key")
        || lower == "key"
}

/// Scrub one log line for sharing: absolute paths, JWT-shaped tokens and
/// long hex blobs (file hashes, user ids) become placeholders; `key=value`
/// pairs with credential-shaped keys lose their value.
pub(crate) fn scrub_log_line(line: &str) -> String {
    line.split_whitespace()
        .map(|token| {
            let lower = token.to_ascii_lowercase();
            if (lower.contains("password")
                || lower.contains("token")
                || lower.contains("secret")
                || lower.contains("api_key")
                || lower.contains("hash")
                || lower.contains("authorization"))
                && token.contains('=')
            {
                let key = token.split('=').next().unwrap_or(token);
                return format!("{key}=<redacted>");
            }
            if token.contains("eyJ") && token.matches('.').count() >= 2 {
                return "<token>".to_string();
            }
            if token.contains(":\\")
                || token.contains(":/")
                || (token.starts_with('/') && token.matches('/').count() >= 3)
            {
                return "<path>".to_string();
            }
            let bare = token.trim_matches(|c: char| !c.is_alphanumeric());
            if bare.len() >= 32 && bare.chars().all(|c| c.is_ascii_hexdigit()) {
                return "<redacted>".to_string();
            }
            token.to_string()
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Read at most the last `max_bytes` of `path` as UTF-8 (lossy).
fn read_tail_text(path: &Path, max_bytes: u64) -> String {
    let Ok(mut file) = std::fs::File::open(path) else {
        return String::new();
    };
    let len = file.metadata().map(|m| m.len()).unwrap_or(0);
    if len > max_bytes {
        let _ = file.seek(SeekFrom::End(-(max_bytes as i64)));
    }
    let mut buf = String::new();
    let _ = file.read_to_string(&mut buf);
    buf
}

fn count_or_zero(conn: &Connection, sql: &str) -> i64 {
    conn.query_row(sql, [], |row| row.get(0)).unwrap_or(0)
}

/// Assemble the bundle JSON from an open database and the log file path.
fn build_diagnostics_json(conn: &Connection, log_file: &Path) -> String {
    let mut queue_by_status = serde_json::Map::new();
    if let Ok(mut stmt) = conn.prepare("SELECT status, COUNT(*) FROM ocr_queue GROUP BY status") {
        if let Ok(rows) = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        }) {
            for row in rows.flatten() {
                queue_by_status.insert(row.0, serde_json::json!(row.1));
            }
        }
    }

    let mut settings = serde_json::Map::new();
    if let Ok(mut stmt) = conn.prepare("SELECT key, value FROM settings ORDER BY key") {
        if let Ok(rows) = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
        }) {
            for row in rows.flatten() {
                if !is_secret_setting_key(&row.0) {
                    settings.insert(row.0, serde_json::json!(row.1));
                }
            }
        }
    }

    let tail = read_tail_text(log_file, LOG_TAIL_BYTES);
    let mut lines: Vec<&str> = tail.lines().collect();
    if lines.len() > LOG_TAIL_LINES {
        lines.drain(..lines.len() - LOG_TAIL_LINES);
    }
    let log_tail: Vec<String> = lines.iter().map(|line| scrub_log_line(line)).collect();

    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);

    serde_json::json!({
        "app": "SnapFind",
        "version": env!("CARGO_PKG_VERSION"),
        "platform": std::env::consts::OS,
        "arch": std::env::consts::ARCH,
        "generated_at_ms": now_ms,
        "note": "Local diagnostics only: no file paths, image text, credentials or tokens are included.",
        "library": {
            "images": count_or_zero(conn, "SELECT COUNT(*) FROM images WHERE is_deleted = 0"),
            "ocr_results": count_or_zero(conn, "SELECT COUNT(*) FROM ocr_results"),
            "ocr_queue_by_status": queue_by_status,
            "embeddings": count_or_zero(conn, "SELECT COUNT(*) FROM image_embeddings"),
            "faces": count_or_zero(conn, "SELECT COUNT(*) FROM faces"),
        },
        "settings": settings,
        "log_tail": log_tail,
    })
    .to_string()
}

/// Locations shown in the About settings window.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppPaths {
    /// Folder that holds the database, the models and the logs.
    pub data_dir: String,
    /// Full path of the log file.
    pub log_file: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scrub_removes_paths_tokens_and_secrets() {
        let line = r#"2026-12-15 INFO import path="C:\Users\me\Photos\img.png" hash=9f86d081884c7d659a2feaa0c55ad015a3bf4f1b870c6c54a05 jina_api_key=sk-secret-123 done"#;
        let scrubbed = scrub_log_line(line);
        assert!(!scrubbed.contains("C:\\Users"), "got: {scrubbed}");
        assert!(!scrubbed.contains("sk-secret-123"), "got: {scrubbed}");
        assert!(
            !scrubbed.contains("9f86d081884c7d659a2feaa0c55ad015"),
            "got: {scrubbed}"
        );
        assert!(
            scrubbed.contains("done"),
            "ordinary words survive: {scrubbed}"
        );

        let jwt = scrub_log_line(
            "auth eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.signature failed",
        );
        assert!(!jwt.contains("eyJ"), "got: {jwt}");

        let unix = scrub_log_line("read /home/mohit/Pictures/a.jpg ok");
        assert!(!unix.contains("/home/mohit"), "got: {unix}");
    }

    #[test]
    fn bundle_excludes_secret_settings_and_local_accounts() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::configure(&conn).unwrap();
        crate::db::migrations::migrate(&conn).unwrap();
        for (key, value) in [
            ("jina_api_key", "jina_live_SECRETVALUE"),
            ("local_user:alice", "pbkdf2$SECRETVALUE"),
            ("local_account_users", "pbkdf2$HASHLEAKVALUE"),
            ("local_account_session", "session$HASHLEAKVALUE"),
            ("theme", "dark"),
        ] {
            conn.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
                rusqlite::params![key, value],
            )
            .unwrap();
        }
        let json = build_diagnostics_json(&conn, Path::new("does-not-exist.log"));
        assert!(!json.contains("SECRETVALUE"), "secret leaked: {json}");
        assert!(!json.contains("HASHLEAKVALUE"), "hash leaked: {json}");
        assert!(
            json.contains("\"theme\":\"dark\""),
            "public setting kept: {json}"
        );
        assert!(json.contains("\"images\":0"), "counts present: {json}");
    }

    #[test]
    fn secret_key_detection_covers_credential_shapes() {
        assert!(is_secret_setting_key("jina_api_key"));
        assert!(is_secret_setting_key("local_user:bob"));
        assert!(is_secret_setting_key("local_account_users"));
        assert!(is_secret_setting_key("local_account_session"));
        assert!(is_secret_setting_key("sync_token"));
        assert!(is_secret_setting_key("azure_ocr_secret"));
        assert!(!is_secret_setting_key("theme"));
        assert!(!is_secret_setting_key("ocr_languages"));
    }
}
