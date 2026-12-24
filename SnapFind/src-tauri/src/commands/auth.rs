//! Cloud sign-in configuration (Supabase) for the auth flow.
//!
//! Resolution order (docs/login-signup-resolution-plan.md, Phase 1):
//! 1. `SNAPFIND_SUPABASE_URL` / `SNAPFIND_SUPABASE_ANON_KEY` env (dev override)
//! 2. Build-time baked `option_env!` values (release builds; never hardcoded)
//! 3. Otherwise `configured: false` — the frontend shows a "not configured"
//!    state and no network request is attempted.
//!
//! The legacy `get_supabase_config` command in `share.rs` is untouched; this is
//! the additive config path used by the sign-in UI.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::Manager;

use crate::db::DbState;
use crate::db::queries::{get_setting, set_setting};

/// Supabase auth config resolved for this build.
///
/// `url` / `anon_key` are `None` when `configured` is `false`. The anon key is
/// public-by-design (RLS is the control), but it is still never logged.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AuthConfig {
    pub configured: bool,
    pub url: Option<String>,
    pub anon_key: Option<String>,
}

impl AuthConfig {
    fn unconfigured() -> Self {
        Self {
            configured: false,
            url: None,
            anon_key: None,
        }
    }

    fn from_parts(url: String, anon_key: String) -> Self {
        Self {
            configured: true,
            url: Some(url),
            anon_key: Some(anon_key),
        }
    }
}

/// Pure resolution: env pair first, then baked pair, else unconfigured.
///
/// Split from the command so the order is unit-testable without mutating
/// process-global environment variables (which would race parallel tests).
fn resolve(env: Option<(String, String)>, baked: Option<(String, String)>) -> AuthConfig {
    match env.or(baked) {
        Some((url, anon_key)) => AuthConfig::from_parts(url, anon_key),
        None => AuthConfig::unconfigured(),
    }
}

/// Build-time baked credentials (`option_env!`), if the release build was
/// compiled with them. Never hardcoded in the repository.
fn baked_config() -> Option<(String, String)> {
    let url = option_env!("SNAPFIND_SUPABASE_URL")?;
    let anon_key = option_env!("SNAPFIND_SUPABASE_ANON_KEY")?;
    Some((url.to_string(), anon_key.to_string()))
}

pub(crate) fn load_auth_config() -> AuthConfig {
    // Both env vars must be present to count as a dev override; a half-set
    // environment falls through to the baked values instead of half-configuring.
    // The legacy SUPABASE_* names (gallery sharing) are accepted as aliases.
    let pair = |url_key: &str, key_key: &str| match (std::env::var(url_key), std::env::var(key_key))
    {
        (Ok(url), Ok(anon_key)) if !url.is_empty() && !anon_key.is_empty() => Some((url, anon_key)),
        _ => None,
    };
    let env = pair("SNAPFIND_SUPABASE_URL", "SNAPFIND_SUPABASE_ANON_KEY")
        .or_else(|| pair("SUPABASE_URL", "SUPABASE_ANON_KEY"));
    resolve(env, baked_config())
}

/// Resolve the Supabase auth config for this build.
///
/// Environment reads and `option_env!` are trivial (no I/O, no network), so
/// this runs sync on the IPC thread.
#[tauri::command]
pub fn get_auth_config() -> AuthConfig {
    load_auth_config()
}

// ---------------------------------------------------------------------------
// Local on-device accounts
//
// Cloud sign-in needs a configured Supabase project; when a build has none
// (the shipped Android APK before any credentials are baked in), the launch
// gate previously offered only "continue without an account", so login /
// sign-up simply did not work. Local accounts fix that offline: username +
// password verified against salted, stretched SHA-256 hashes stored in the
// existing settings table. This is a device profile lock, not encryption —
// the database file itself is plain SQLite (see AGENTS.md).

pub const LOCAL_USERS_SETTING: &str = "local_account_users";
pub const LOCAL_SESSION_SETTING: &str = "local_account_session";
const HASH_ITERATIONS: usize = 100_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
struct LocalUser {
    username: String,
    salt: String,
    hash: String,
}

pub(crate) fn hash_password(salt: &str, password: &str) -> String {
    let mut state = Sha256::new();
    state.update(salt.as_bytes());
    state.update(b":");
    state.update(password.as_bytes());
    let mut digest = state.finalize();
    for _ in 1..HASH_ITERATIONS {
        let mut next = Sha256::new();
        next.update(digest);
        next.update(salt.as_bytes());
        digest = next.finalize();
    }
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn valid_username(username: &str) -> bool {
    (3..=32).contains(&username.len())
        && username
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '-'))
}

fn load_users(conn: &rusqlite::Connection) -> Vec<LocalUser> {
    get_setting(conn, LOCAL_USERS_SETTING)
        .ok()
        .flatten()
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .unwrap_or_default()
}

fn find_user<'a>(users: &'a [LocalUser], username: &str) -> Option<&'a LocalUser> {
    users
        .iter()
        .find(|user| user.username.eq_ignore_ascii_case(username))
}

fn verify_password(user: &LocalUser, password: &str) -> bool {
    hash_password(&user.salt, password) == user.hash
}

/// Create a local account and sign in with it. Returns the stored username.
/// Errors are stable codes the frontend maps to localized copy:
/// `invalid_username` | `weak_password` | `username_taken`.
#[tauri::command]
pub async fn local_register(
    app: tauri::AppHandle,
    username: String,
    password: String,
) -> Result<String, String> {
    let username = username.trim().to_string();
    if !valid_username(&username) {
        return Err("invalid_username".to_string());
    }
    if password.len() < 8 {
        return Err("weak_password".to_string());
    }
    let db = app.state::<DbState>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock().map_err(|_| "database unavailable".to_string())?;
        let mut users = load_users(&conn);
        if find_user(&users, &username).is_some() {
            return Err("username_taken".to_string());
        }
        let salt = uuid::Uuid::new_v4().to_string();
        let hash = hash_password(&salt, &password);
        users.push(LocalUser {
            username: username.clone(),
            salt,
            hash,
        });
        let raw = serde_json::to_string(&users).map_err(|err| err.to_string())?;
        set_setting(&conn, LOCAL_USERS_SETTING, &raw).map_err(|err| err.to_string())?;
        set_setting(&conn, LOCAL_SESSION_SETTING, &username).map_err(|err| err.to_string())?;
        Ok(username)
    })
    .await
    .map_err(|err| err.to_string())?
}

/// Verify a local account and start its session. Returns the stored username.
#[tauri::command]
pub async fn local_login(
    app: tauri::AppHandle,
    username: String,
    password: String,
) -> Result<String, String> {
    let username = username.trim().to_string();
    let db = app.state::<DbState>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock().map_err(|_| "database unavailable".to_string())?;
        let users = load_users(&conn);
        let user = find_user(&users, &username).ok_or("invalid_credentials")?;
        if !verify_password(user, &password) {
            return Err("invalid_credentials".to_string());
        }
        let stored = user.username.clone();
        set_setting(&conn, LOCAL_SESSION_SETTING, &stored).map_err(|err| err.to_string())?;
        Ok(stored)
    })
    .await
    .map_err(|err| err.to_string())?
}

/// The signed-in local username, if a session exists and still names a user.
#[tauri::command]
pub async fn local_session(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let db = app.state::<DbState>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock().map_err(|_| "database unavailable".to_string())?;
        let session = get_setting(&conn, LOCAL_SESSION_SETTING)
            .map_err(|err| err.to_string())?
            .filter(|value| !value.is_empty());
        Ok(match session {
            Some(name) if find_user(&load_users(&conn), &name).is_some() => Some(name),
            _ => None,
        })
    })
    .await
    .map_err(|err| err.to_string())?
}

/// Remove one user from the stored list; returns whether they existed.
fn remove_user(conn: &rusqlite::Connection, username: &str) -> Result<bool, String> {
    let users = load_users(conn);
    let kept: Vec<LocalUser> = users
        .into_iter()
        .filter(|user| !user.username.eq_ignore_ascii_case(username))
        .collect();
    let existed = kept.len() != load_users(conn).len();
    let raw = serde_json::to_string(&kept).map_err(|err| err.to_string())?;
    set_setting(conn, LOCAL_USERS_SETTING, &raw).map_err(|err| err.to_string())?;
    Ok(existed)
}

/// Delete the signed-in local account permanently: removes the user record
/// and clears the session. The photo library itself is untouched.
#[tauri::command]
pub async fn delete_local_account(app: tauri::AppHandle) -> Result<(), String> {
    let db = app.state::<DbState>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock().map_err(|_| "database unavailable".to_string())?;
        let session = get_setting(&conn, LOCAL_SESSION_SETTING)
            .map_err(|err| err.to_string())?
            .filter(|value| !value.is_empty())
            .ok_or("no_local_session")?;
        if !remove_user(&conn, &session)? {
            return Err("no_local_session".to_string());
        }
        set_setting(&conn, LOCAL_SESSION_SETTING, "").map_err(|err| err.to_string())?;
        Ok(())
    })
    .await
    .map_err(|err| err.to_string())?
}

/// OS-keychain session storage for the Supabase client (desktop).
///
/// The webview storage adapter in `src/lib/supabase.ts` prefers these
/// commands and falls back to localStorage when they are unavailable
/// (mobile, browser preview, or a headless Linux box with no secret
/// service). Values are session tokens — they must never be logged.
#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn keychain_entry(key: &str) -> Result<keyring::Entry, String> {
    if key.is_empty() || key.len() > 256 {
        return Err("invalid_storage_key".to_string());
    }
    keyring::Entry::new("com.mohit.snapfind.auth", key).map_err(|err| err.to_string())
}

#[tauri::command]
pub async fn auth_token_get(key: String) -> Result<Option<String>, String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        tauri::async_runtime::spawn_blocking(move || match keychain_entry(&key) {
            Ok(entry) => match entry.get_password() {
                Ok(value) => Ok(Some(value)),
                Err(keyring::Error::NoEntry) => Ok(None),
                Err(err) => Err(err.to_string()),
            },
            Err(err) => Err(err),
        })
        .await
        .map_err(|err| err.to_string())?
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = key;
        Ok(None)
    }
}

#[tauri::command]
pub async fn auth_token_set(key: String, value: String) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        if value.len() > 64 * 1024 {
            return Err("value_too_large".to_string());
        }
        tauri::async_runtime::spawn_blocking(move || {
            keychain_entry(&key)?
                .set_password(&value)
                .map_err(|err| err.to_string())
        })
        .await
        .map_err(|err| err.to_string())?
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (key, value);
        Err("keychain_unavailable".to_string())
    }
}

#[tauri::command]
pub async fn auth_token_delete(key: String) -> Result<(), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        tauri::async_runtime::spawn_blocking(move || match keychain_entry(&key) {
            Ok(entry) => match entry.delete_credential() {
                Ok(()) => Ok(()),
                Err(keyring::Error::NoEntry) => Ok(()),
                Err(err) => Err(err.to_string()),
            },
            Err(err) => Err(err),
        })
        .await
        .map_err(|err| err.to_string())?
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = key;
        Ok(())
    }
}

/// Clear the local account session (sign out).
#[tauri::command]
pub async fn local_logout(app: tauri::AppHandle) -> Result<(), String> {
    let db = app.state::<DbState>().inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock().map_err(|_| "database unavailable".to_string())?;
        set_setting(&conn, LOCAL_SESSION_SETTING, "").map_err(|err| err.to_string())
    })
    .await
    .map_err(|err| err.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn env_overrides_baked() {
        let cfg = resolve(
            Some(("https://env.example".into(), "env-key".into())),
            Some(("https://baked.example".into(), "baked-key".into())),
        );
        assert!(cfg.configured);
        assert_eq!(cfg.url.as_deref(), Some("https://env.example"));
        assert_eq!(cfg.anon_key.as_deref(), Some("env-key"));
    }

    #[test]
    fn falls_back_to_baked_when_env_missing() {
        let cfg = resolve(
            None,
            Some(("https://baked.example".into(), "baked-key".into())),
        );
        assert!(cfg.configured);
        assert_eq!(cfg.url.as_deref(), Some("https://baked.example"));
        assert_eq!(cfg.anon_key.as_deref(), Some("baked-key"));
    }

    #[test]
    fn unconfigured_when_neither_present() {
        let cfg = resolve(None, None);
        assert!(!cfg.configured);
        assert_eq!(cfg.url, None);
        assert_eq!(cfg.anon_key, None);
    }

    #[test]
    fn serializes_with_camel_case_key() {
        let cfg = AuthConfig::from_parts("https://x.example".into(), "key".into());
        let json = serde_json::to_value(&cfg).unwrap();
        assert_eq!(json["configured"], true);
        assert_eq!(json["url"], "https://x.example");
        assert_eq!(json["anon_key"], "key");
    }

    #[test]
    fn local_username_rules() {
        assert!(valid_username("mohit"));
        assert!(valid_username("mohit.patil-1"));
        assert!(!valid_username("ab"));
        assert!(!valid_username("has space"));
        assert!(!valid_username(""));
    }

    #[test]
    fn local_password_hash_verifies_and_rejects() {
        let user = LocalUser {
            username: "mohit".into(),
            salt: "fixed-salt".into(),
            hash: hash_password("fixed-salt", "correct horse"),
        };
        assert!(verify_password(&user, "correct horse"));
        assert!(!verify_password(&user, "wrong horse"));
        // Same password, different salt -> different stored hash.
        assert_ne!(hash_password("salt-a", "pw"), hash_password("salt-b", "pw"));
    }

    #[test]
    fn local_find_user_is_case_insensitive() {
        let users = vec![LocalUser {
            username: "Mohit".into(),
            salt: "s".into(),
            hash: "h".into(),
        }];
        assert!(find_user(&users, "mohit").is_some());
        assert!(find_user(&users, "other").is_none());
    }

    #[test]
    fn remove_user_deletes_only_the_named_account() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        crate::db::configure(&conn).unwrap();
        crate::db::migrations::migrate(&conn).unwrap();
        let users = vec![
            LocalUser {
                username: "Mohit".into(),
                salt: "s1".into(),
                hash: "h1".into(),
            },
            LocalUser {
                username: "partner".into(),
                salt: "s2".into(),
                hash: "h2".into(),
            },
        ];
        set_setting(
            &conn,
            LOCAL_USERS_SETTING,
            &serde_json::to_string(&users).unwrap(),
        )
        .unwrap();

        assert!(
            remove_user(&conn, "mohit").unwrap(),
            "case-insensitive removal"
        );
        let remaining = load_users(&conn);
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].username, "partner");
        assert!(
            !remove_user(&conn, "ghost").unwrap(),
            "unknown user reports false"
        );
    }
}
