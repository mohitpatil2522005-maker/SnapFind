//! Device-sync configuration status (docs/sync.md).
//!
//! **No sync client exists yet.** Library sync needs the user's own
//! PowerSync instance (endpoint + service credentials) and a deployed
//! bucket schema — see docs/sync.md for the deployment steps. This module
//! is the readiness surface that slice will plug into: it reports whether
//! the opt-in is on and whether endpoint/token are configured, and never
//! returns the token itself (write-only, like `jina_api_key`).
//!
//! Gallery sharing over Supabase (commands/share.rs) is a separate feature
//! and is not device sync; nothing here touches it.

use tauri::State;

use crate::db::DbState;
use crate::db::queries::get_setting;
use crate::error::AppError;

/// Settings key: PowerSync service endpoint URL (not secret).
pub const POWERSYNC_ENDPOINT_SETTING: &str = "powersync_endpoint";
/// Settings key: PowerSync auth token (secret — filtered from get_settings).
pub const POWERSYNC_TOKEN_SETTING: &str = "powersync_token";

/// Readiness snapshot for the sync settings UI.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    /// User opted in (`sync_enabled == "true"`).
    pub enabled: bool,
    /// Sync mode from settings (`manual` unless changed).
    pub mode: String,
    /// An endpoint URL is present.
    pub endpoint_configured: bool,
    /// A token is present (value never leaves the backend).
    pub token_configured: bool,
    /// Ready to sync once a client ships: opt-in + endpoint + token.
    pub configured: bool,
}

fn bool_setting(conn: &rusqlite::Connection, key: &str) -> bool {
    get_setting(conn, key)
        .ok()
        .flatten()
        .map(|value| value == "true")
        .unwrap_or(false)
}

fn non_empty_setting(conn: &rusqlite::Connection, key: &str) -> bool {
    get_setting(conn, key)
        .ok()
        .flatten()
        .map(|value| !value.trim().is_empty())
        .unwrap_or(false)
}

/// Resolve readiness from the settings table. Pure over the connection so
/// the gating logic is testable without a PowerSync instance.
fn status_from_conn(conn: &rusqlite::Connection) -> SyncStatus {
    let enabled = bool_setting(conn, "sync_enabled");
    let endpoint_configured = non_empty_setting(conn, POWERSYNC_ENDPOINT_SETTING);
    let token_configured = non_empty_setting(conn, POWERSYNC_TOKEN_SETTING);
    SyncStatus {
        enabled,
        mode: get_setting(conn, "sync_mode")
            .ok()
            .flatten()
            .filter(|value| !value.is_empty())
            .unwrap_or_else(|| "manual".to_string()),
        endpoint_configured,
        token_configured,
        configured: enabled && endpoint_configured && token_configured,
    }
}

/// Current device-sync readiness. Never fails on missing settings — absent
/// rows simply mean "not configured".
#[tauri::command]
pub fn get_sync_status(db: State<'_, DbState>) -> Result<SyncStatus, AppError> {
    let conn = db.lock()?;
    Ok(status_from_conn(&conn))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conn_with(settings: &[(&str, &str)]) -> rusqlite::Connection {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        crate::db::configure(&conn).unwrap();
        crate::db::migrations::migrate(&conn).unwrap();
        for (key, value) in settings {
            conn.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?1, ?2)",
                rusqlite::params![key, value],
            )
            .unwrap();
        }
        conn
    }

    #[test]
    fn status_defaults_to_disabled_and_unconfigured() {
        let status = status_from_conn(&conn_with(&[]));
        assert!(!status.enabled);
        assert!(!status.configured);
        assert_eq!(status.mode, "manual");
    }

    #[test]
    fn status_requires_opt_in_endpoint_and_token() {
        let endpoint_only = status_from_conn(&conn_with(&[
            ("sync_enabled", "true"),
            ("powersync_endpoint", "https://demo.powersync.com"),
        ]));
        assert!(endpoint_only.enabled && endpoint_only.endpoint_configured);
        assert!(!endpoint_only.token_configured && !endpoint_only.configured);

        let ready = status_from_conn(&conn_with(&[
            ("sync_enabled", "true"),
            ("powersync_endpoint", "https://demo.powersync.com"),
            ("powersync_token", "token-value"),
        ]));
        assert!(ready.configured);

        let opted_out = status_from_conn(&conn_with(&[
            ("powersync_endpoint", "https://demo.powersync.com"),
            ("powersync_token", "token-value"),
        ]));
        assert!(!opted_out.enabled && !opted_out.configured);
    }
}
