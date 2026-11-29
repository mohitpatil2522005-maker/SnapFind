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

use serde::Serialize;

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

fn load_auth_config() -> AuthConfig {
    // Both env vars must be present to count as a dev override; a half-set
    // environment falls through to the baked values instead of half-configuring.
    let env = match (
        std::env::var("SNAPFIND_SUPABASE_URL"),
        std::env::var("SNAPFIND_SUPABASE_ANON_KEY"),
    ) {
        (Ok(url), Ok(anon_key)) => Some((url, anon_key)),
        _ => None,
    };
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
}
