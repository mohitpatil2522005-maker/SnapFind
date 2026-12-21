//! Tauri commands for the generic key/value settings table.
//! See `src/tauri/commands.ts` for the typed frontend wrappers.

use std::collections::HashMap;

use keyring;
use tauri::{AppHandle, State};

use crate::db::DbState;
use crate::db::queries::set_setting as persist_setting;
use crate::error::AppError;
use crate::i18n::{self, LocaleInfo};

/// Keyring service/account used to persist the database passphrase across
/// restarts so the user is not prompted on every launch.
const KEYRING_SERVICE: &str = "snapfind";
const KEYRING_USER: &str = "db_passphrase";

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

/// Check whether a passphrase is stored in the OS keyring for this app.
#[tauri::command]
pub fn db_passphrase_configured() -> bool {
    keyring::get_password(KEYRING_SERVICE, KEYRING_USER).is_ok()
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
                .map_err(|e| {
                    AppError::InvalidInput(format!("failed to re-key database: {e}"))
                })?;
            // Force a read so a wrong passphrase fails immediately.
            conn.query_row("SELECT COUNT(*) FROM sqlite_master", [], |_| Ok(()))
                .map_err(|_| {
                    AppError::InvalidInput("could not re-key the database".into())
                })?;
        }
        keyring::Keyring::new(KEYRING_SERVICE, KEYRING_USER)
            .set_password(&passphrase)
            .map_err(|e| AppError::InvalidInput(format!("keyring store failed: {e}")))?;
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

/// Verify that a passphrase can decrypt the database without changing it.
#[tauri::command]
pub fn verify_db_passphrase(
    passphrase: String,
    db: State<'_, DbState>,
) -> Result<bool, AppError> {
    #[cfg(feature = "encrypted")]
    {
        let conn = db.lock()?;
        let escaped = passphrase.replace('\'', "''");
        let result = conn
            .execute_batch(&format!("PRAGMA key = '{escaped}'"))
            .and_then(|_| {
                conn.query_row("SELECT COUNT(*) FROM sqlite_master", [], |_| Ok(()))
            });
        Ok(result.is_ok())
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
        keyring::Keyring::new(KEYRING_SERVICE, KEYRING_USER)
            .delete_password()
            .ok();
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

/// Retrieve the stored passphrase from the OS keyring, if any.
/// Used at startup to unlock the database without prompting the user.
pub fn stored_db_passphrase() -> Option<String> {
    keyring::Keyring::new(KEYRING_SERVICE, KEYRING_USER)
        .get_password()
        .ok()
}

#[cfg(test)]
mod tests {
    use super::*;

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
