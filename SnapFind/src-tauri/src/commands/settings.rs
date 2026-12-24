//! Tauri commands for the generic key/value settings table.
//! See `src/tauri/commands.ts` for the typed frontend wrappers.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

use crate::db::DbState;
use crate::db::queries::set_setting as persist_setting;
use crate::error::AppError;
use crate::i18n::{self, LocaleInfo};

#[tauri::command]
pub fn get_settings(db: State<'_, DbState>) -> Result<HashMap<String, String>, AppError> {
    let conn = db.lock()?;
    let mut settings = crate::db::queries::get_all_settings(&conn)?;
    // Report the accelerator that is actually registered, even when the user
    // never changed it, so the settings window cannot show a binding that the
    // backend does not use.
    settings
        .entry(SEARCH_HOTKEY_SETTING.to_string())
        .or_insert_with(|| crate::capture::smart::DEFAULT_SEARCH_HOTKEY.to_string());
    Ok(settings)
}

#[tauri::command]
pub fn set_setting(key: String, value: String, db: State<'_, DbState>) -> Result<(), AppError> {
    if key.trim().is_empty() {
        return Err(AppError::InvalidInput("setting key cannot be empty".into()));
    }
    // Reserved keys (API keys, local-account credential rows) are written
    // only by their dedicated Rust commands, never through this generic door.
    if crate::db::queries::is_reserved_setting_key(&key) {
        return Err(AppError::InvalidInput("setting key is reserved".into()));
    }
    let conn = db.lock()?;
    persist_setting(&conn, &key, &value)
}

/// Settings key that stores the global "summon SnapFind" accelerator.
pub const SEARCH_HOTKEY_SETTING: &str = "search_hotkey";

/// Change the global shortcut that summons SnapFind.
///
/// The accelerator is validated first, then persisted under
/// `search_hotkey` (so `get_settings` already returns it) and finally
/// re-registered, so the new shortcut works without restarting the app.
#[tauri::command]
#[cfg(not(target_os = "android"))]
pub fn set_search_hotkey(
    shortcut: String,
    app: AppHandle,
    db: State<'_, DbState>,
) -> Result<(), AppError> {
    let accelerator = shortcut.trim();
    if accelerator.is_empty() {
        return Err(AppError::InvalidInput(
            "the shortcut cannot be empty".into(),
        ));
    }
    crate::capture::smart::validate_shortcut(accelerator).map_err(AppError::InvalidInput)?;

    {
        let conn = db.lock()?;
        persist_setting(&conn, SEARCH_HOTKEY_SETTING, accelerator)?;
    }

    crate::capture::smart::register_search_hotkey(&app, accelerator)
        .map_err(AppError::InvalidInput)?;
    Ok(())
}

/// The UI locales the app knows about, with their direction and regional
/// formatting tag.
///
/// The settings window uses this for the language picker so the writing
/// direction and the `Intl` locale never disagree between processes.
#[tauri::command]
pub fn get_supported_locales() -> Result<Vec<LocaleInfo>, AppError> {
    Ok(i18n::SUPPORTED_LOCALES
        .iter()
        .filter_map(|spec| i18n::locale_info(spec.code))
        .collect())
}

/// OCR engine languages suggested for a UI locale.
///
/// The UI locale never changes OCR languages silently — the suggestion is
/// shown in the settings window and the user confirms it.
#[tauri::command]
pub fn get_ocr_language_suggestions(ui_locale: String) -> Result<Vec<String>, AppError> {
    Ok(i18n::ocr_language_suggestions(&ui_locale))
}

/// OS-keyring location of the SQLCipher database passphrase. Defined only
/// for `--features encrypted` builds; the plain build never touches the
/// keyring for the database (the auth session token in `auth.rs` uses its
/// own service name either way).
#[cfg(feature = "encrypted")]
const KEYRING_SERVICE: &str = "com.mohit.snapfind.db";

#[cfg(feature = "encrypted")]
const KEYRING_USER: &str = "snapfind-db-passphrase";

#[cfg(feature = "encrypted")]
fn db_keyring_entry() -> Result<keyring::Entry, AppError> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER)
        .map_err(|err| AppError::InvalidInput(format!("OS keyring unavailable: {err}")))
}

/// The passphrase saved in the OS keyring, if any. `None` on headless
/// machines without a secret service — callers fall back to the
/// `SNAPFIND_DB_PASSPHRASE` environment variable.
#[cfg(feature = "encrypted")]
fn keyring_passphrase() -> Option<String> {
    let entry = db_keyring_entry().ok()?;
    match entry.get_password() {
        Ok(value) if !value.is_empty() => Some(value),
        _ => None,
    }
}

/// Check whether the `encrypted` Cargo feature is compiled into this build.
/// Returns `false` on default plaintext builds so the UI can show a
/// "encryption not available" message instead of a cryptic error.
#[tauri::command]
pub fn db_encryption_available() -> bool {
    #[cfg(feature = "encrypted")]
    {
        true
    }
    #[cfg(not(feature = "encrypted"))]
    {
        false
    }
}

/// Check whether a passphrase is configured. On encrypted builds this is
/// true when one is stored in the OS keyring or supplied through the
/// `SNAPFIND_DB_PASSPHRASE` environment variable; on plain builds this
/// always returns false.
#[tauri::command]
pub fn db_passphrase_configured() -> bool {
    #[cfg(feature = "encrypted")]
    {
        stored_db_passphrase().is_some()
    }
    #[cfg(not(feature = "encrypted"))]
    {
        false
    }
}

/// Set (or change) the database encryption passphrase.
///
/// Only available on builds compiled with `--features encrypted`. On success
/// the database is re-keyed with the new passphrase and the passphrase is
/// stored in the OS keyring so future launches can unlock automatically.
#[tauri::command]
pub fn set_db_passphrase(passphrase: String, db: State<'_, DbState>) -> Result<(), AppError> {
    #[cfg(feature = "encrypted")]
    {
        if passphrase.len() < 8 {
            return Err(AppError::InvalidInput(
                "passphrase must be at least 8 characters".into(),
            ));
        }
        let escaped = passphrase.replace('\'', "''");
        {
            let conn = db.lock()?;
            conn.execute_batch(&format!("PRAGMA rekey = '{escaped}'"))
                .map_err(|e| AppError::InvalidInput(format!("failed to re-key database: {e}")))?;
            // Force a read so a wrong passphrase fails immediately.
            conn.query_row("SELECT COUNT(*) FROM sqlite_master", [], |_| Ok(()))
                .map_err(|_| AppError::InvalidInput("could not re-key the database".into()))?;
        }
        // Persist for future launches. A keyring failure must not fail the
        // re-key that already succeeded; warn loudly instead (the
        // environment-variable fallback in `stored_db_passphrase` applies).
        if let Err(err) = db_keyring_entry().and_then(|entry| {
            entry
                .set_password(&passphrase)
                .map_err(|err| AppError::InvalidInput(err.to_string()))
        }) {
            tracing::warn!(
                "database passphrase re-keyed but could not be saved to the OS keyring: {err}"
            );
        }
        Ok(())
    }
    #[cfg(not(feature = "encrypted"))]
    {
        let _ = (passphrase, db);
        Err(AppError::InvalidInput(
            "database encryption is not available in this build (compile with --features encrypted)".into(),
        ))
    }
}

/// Verify a passphrase against the stored one without changing anything.
///
/// This deliberately does NOT run `PRAGMA key` on the live connection:
/// applying a wrong candidate key there would leave the shared connection
/// unreadable until restart. `set_db_passphrase` only stores a passphrase
/// after a successful re-key, so comparing with the stored value (keyring
/// first, then the environment variable) is an exact check for the
/// keyring-managed flow this command exists for.
#[tauri::command]
pub fn verify_db_passphrase(passphrase: String, db: State<'_, DbState>) -> Result<bool, AppError> {
    #[cfg(feature = "encrypted")]
    {
        let _ = db;
        Ok(stored_db_passphrase()
            .map(|stored| stored == passphrase)
            .unwrap_or(false))
    }
    #[cfg(not(feature = "encrypted"))]
    {
        let _ = (passphrase, db);
        Err(AppError::InvalidInput(
            "database encryption is not available in this build".into(),
        ))
    }
}

/// Remove the database passphrase, decrypting the database in place.
///
/// Only available on encrypted builds. After this call the database is
/// plaintext and the keyring entry is deleted.
#[tauri::command]
pub fn remove_db_passphrase(db: State<'_, DbState>) -> Result<(), AppError> {
    #[cfg(feature = "encrypted")]
    {
        {
            let conn = db.lock()?;
            // Empty re-key decrypts the database.
            conn.execute_batch("PRAGMA rekey = ''")
                .map_err(|e| AppError::InvalidInput(format!("failed to decrypt database: {e}")))?;
        }
        // Best-effort: a missing entry (or no secret service) is fine, the
        // database is already decrypted at this point.
        if let Ok(entry) = db_keyring_entry() {
            let _ = entry.delete_credential();
        }
        Ok(())
    }
    #[cfg(not(feature = "encrypted"))]
    {
        let _ = db;
        Err(AppError::InvalidInput(
            "database encryption is not available in this build".into(),
        ))
    }
}

/// Retrieve the stored database passphrase, if any.
/// Used at startup to unlock the database without prompting the user.
///
/// On `--features encrypted` builds the OS keyring is consulted first (it
/// is where `set_db_passphrase` saves the passphrase), then the
/// `SNAPFIND_DB_PASSPHRASE` environment variable as a fallback for
/// headless/testing setups. Plain builds only ever see the environment
/// variable, which `db::apply_key` ignores with a loud warning.
pub fn stored_db_passphrase() -> Option<String> {
    #[cfg(feature = "encrypted")]
    if let Some(value) = keyring_passphrase() {
        return Some(value);
    }
    std::env::var("SNAPFIND_DB_PASSPHRASE")
        .ok()
        .filter(|value| !value.is_empty())
}

// ---------------------------------------------------------------------------
// App lock (Phase 0, docs/improvement-roadmap-hinglish.md)
//
// A PIN gate over the app window: shoulder-surfing / shared-PC deterrent,
// NOT encryption. The PIN hash never leaves Rust (`app_lock_credentials`
// is a reserved secret key), verification happens here, and the frontend
// only learns configured/locked booleans. Hashing reuses the local-account
// stretched-SHA256 helper in auth.rs (100k iterations, per-device salt).
// ---------------------------------------------------------------------------

pub const APP_LOCK_CREDENTIALS_SETTING: &str = "app_lock_credentials";
pub const APP_LOCK_TIMEOUT_SETTING: &str = "app_lock_timeout_minutes";
const APP_LOCK_MIN_CHARS: usize = 4;
const APP_LOCK_MAX_CHARS: usize = 64;
const APP_LOCK_TIMEOUT_DEFAULT: i64 = 5;

#[derive(Debug, Clone, Serialize, Deserialize)]
struct AppLockCredentials {
    salt: String,
    hash: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppLockStatus {
    pub configured: bool,
    pub timeout_minutes: i64,
}

fn load_app_lock_credentials(
    conn: &rusqlite::Connection,
) -> Option<AppLockCredentials> {
    crate::db::queries::get_setting(conn, APP_LOCK_CREDENTIALS_SETTING)
        .ok()
        .flatten()
        .and_then(|raw| serde_json::from_str(&raw).ok())
}

fn app_lock_timeout(conn: &rusqlite::Connection) -> i64 {
    crate::db::queries::get_setting(conn, APP_LOCK_TIMEOUT_SETTING)
        .ok()
        .flatten()
        .and_then(|raw| raw.trim().parse::<i64>().ok())
        .map(|minutes| minutes.clamp(0, 1440))
        .unwrap_or(APP_LOCK_TIMEOUT_DEFAULT)
}

fn check_app_lock_pin(pin: &str) -> Result<(), AppError> {
    let chars = pin.chars().count();
    if !(APP_LOCK_MIN_CHARS..=APP_LOCK_MAX_CHARS).contains(&chars) {
        return Err(AppError::InvalidInput(format!(
            "app lock PIN must be {APP_LOCK_MIN_CHARS}..={APP_LOCK_MAX_CHARS} characters"
        )));
    }
    Ok(())
}

/// Whether an app-lock PIN is set, plus the auto-lock timeout in minutes
/// (0 = lock only on restart/manual). Safe to expose: no credential data.
#[tauri::command]
pub fn get_app_lock_status(db: State<'_, DbState>) -> Result<AppLockStatus, AppError> {
    let conn = db.lock()?;
    Ok(AppLockStatus {
        configured: load_app_lock_credentials(&conn).is_some(),
        timeout_minutes: app_lock_timeout(&conn),
    })
}

/// Set or change the app-lock PIN. Runs the 100k-iteration hash on the
/// blocking pool, never the main thread.
#[tauri::command]
pub async fn set_app_lock_pin(
    pin: String,
    app: AppHandle,
) -> Result<(), AppError> {
    check_app_lock_pin(&pin)?;
    let db = app.state::<DbState>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let salt = uuid::Uuid::new_v4().to_string();
        let credentials = AppLockCredentials {
            hash: crate::commands::auth::hash_password(&salt, &pin),
            salt,
        };
        let raw = serde_json::to_string(&credentials)
            .map_err(|_| AppError::Internal("could not serialize credentials".into()))?;
        let conn = db.lock()?;
        persist_setting(&conn, APP_LOCK_CREDENTIALS_SETTING, &raw)
    })
    .await
    .map_err(|err| AppError::Internal(format!("app lock task failed: {err}")))?
}

/// Verify a PIN against the stored credentials. Returns false (never an
/// error) for a wrong PIN or when no PIN is configured, so the lock screen
/// can show one uniform "incorrect" message.
#[tauri::command]
pub async fn verify_app_lock_pin(
    pin: String,
    app: AppHandle,
) -> Result<bool, AppError> {
    let db = app.state::<DbState>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        Ok(match load_app_lock_credentials(&conn) {
            Some(credentials) => {
                crate::commands::auth::hash_password(&credentials.salt, &pin) == credentials.hash
            }
            None => false,
        })
    })
    .await
    .map_err(|err| AppError::Internal(format!("app lock task failed: {err}")))?
}

/// Disable the app lock. Requires the current PIN; a wrong PIN is a refusal,
/// not a silent no-op.
#[tauri::command]
pub async fn clear_app_lock_pin(
    pin: String,
    app: AppHandle,
) -> Result<(), AppError> {
    let db = app.state::<DbState>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        let valid = match load_app_lock_credentials(&conn) {
            Some(credentials) => {
                crate::commands::auth::hash_password(&credentials.salt, &pin) == credentials.hash
            }
            None => false,
        };
        if !valid {
            return Err(AppError::InvalidInput(
                "current app lock PIN is incorrect".into(),
            ));
        }
        crate::db::queries::delete_setting(&conn, APP_LOCK_CREDENTIALS_SETTING)
    })
    .await
    .map_err(|err| AppError::Internal(format!("app lock task failed: {err}")))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_lock_pin_length_is_bounded() {
        assert!(check_app_lock_pin("abc").is_err());
        assert!(check_app_lock_pin("abcd").is_ok());
        assert!(check_app_lock_pin(&"x".repeat(APP_LOCK_MAX_CHARS)).is_ok());
        assert!(check_app_lock_pin(&"x".repeat(APP_LOCK_MAX_CHARS + 1)).is_err());
    }

    #[test]
    fn app_lock_credentials_round_trip_and_stay_reserved() {
        let conn = crate::db::open_in_memory().unwrap();
        crate::db::migrations::migrate(&conn).unwrap();
        assert!(load_app_lock_credentials(&conn).is_none());
        assert_eq!(app_lock_timeout(&conn), APP_LOCK_TIMEOUT_DEFAULT);

        let salt = "test-salt".to_string();
        let credentials = AppLockCredentials {
            hash: crate::commands::auth::hash_password(&salt, "pin-1234"),
            salt,
        };
        let raw = serde_json::to_string(&credentials).unwrap();
        persist_setting(&conn, APP_LOCK_CREDENTIALS_SETTING, &raw).unwrap();

        let loaded = load_app_lock_credentials(&conn).unwrap();
        assert_eq!(
            crate::commands::auth::hash_password(&loaded.salt, "pin-1234"),
            loaded.hash
        );
        assert_ne!(
            crate::commands::auth::hash_password(&loaded.salt, "pin-9999"),
            loaded.hash
        );
        // Reserved: never returned by get_all_settings, never writable via
        // the generic set_setting command guard.
        assert!(crate::db::queries::is_reserved_setting_key(
            APP_LOCK_CREDENTIALS_SETTING
        ));
        let all = crate::db::queries::get_all_settings(&conn).unwrap();
        assert!(!all.contains_key(APP_LOCK_CREDENTIALS_SETTING));

        crate::db::queries::delete_setting(&conn, APP_LOCK_CREDENTIALS_SETTING).unwrap();
        assert!(load_app_lock_credentials(&conn).is_none());
    }

    #[test]
    fn known_locale_returns_metadata() {
        let locales = get_supported_locales().unwrap();
        assert!(locales.iter().any(|locale| locale.code == "hi"));
        let hindi = locales.iter().find(|locale| locale.code == "hi").unwrap();
        assert_eq!(hindi.dir, "ltr");
        assert_eq!(hindi.intl_locale, "hi-IN");
    }

    #[test]
    fn suggestions_follow_the_locale() {
        assert_eq!(
            get_ocr_language_suggestions("hi".into()).unwrap(),
            vec!["en", "hi"]
        );
        assert_eq!(
            get_ocr_language_suggestions("ar".into()).unwrap(),
            vec!["en", "ar"]
        );
        assert_eq!(
            get_ocr_language_suggestions("klingon".into()).unwrap(),
            vec!["en"]
        );
    }

    #[test]
    fn default_accelerator_is_reported_when_none_is_stored() {
        let conn = crate::db::open_in_memory().unwrap();
        crate::db::migrations::migrate(&conn).unwrap();
        crate::db::queries::set_setting(&conn, "theme", "dark").unwrap();
        let mut settings = crate::db::queries::get_all_settings(&conn).unwrap();
        assert!(!settings.contains_key(SEARCH_HOTKEY_SETTING));
        settings
            .entry(SEARCH_HOTKEY_SETTING.to_string())
            .or_insert_with(|| crate::capture::smart::DEFAULT_SEARCH_HOTKEY.to_string());
        assert_eq!(
            settings.get(SEARCH_HOTKEY_SETTING).map(String::as_str),
            Some(crate::capture::smart::DEFAULT_SEARCH_HOTKEY)
        );
    }
}
