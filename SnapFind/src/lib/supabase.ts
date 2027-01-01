import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import type { SupabaseClient } from '@supabase/supabase-js';

import { AUTH_DEEP_LINK } from '@/lib/auth-deeplink';

/** Supabase project config (legacy sharing API). */
export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

/** Auth config resolved by the Rust `get_auth_config` command.
 *  `configured: false` means this build has no cloud sign-in credentials —
 *  callers must surface a "not configured" state instead of attempting a call.
 */
export interface AuthConfig {
  configured: boolean;
  url: string | null;
  anonKey: string | null;
}

/** Typed error thrown when the build has no cloud sign-in credentials. */
export class AuthNotConfiguredError extends Error {
  constructor() {
    super('This build is not configured for cloud sign-in.');
    this.name = 'AuthNotConfiguredError';
  }
}

/** Resolve the auth config for this build.
 *
 *  Resolution order (Phase 1, login-signup-resolution-plan.md):
 *  1. `SNAPFIND_SUPABASE_URL` / `SNAPFIND_SUPABASE_ANON_KEY` env (dev override)
 *  2. Build-time baked `option_env!` values (release builds, never hardcoded)
 *  3. `configured: false` — no network attempted; frontend shows explicit state.
 *
 *  Environment reads and `option_env!` are trivial, so this runs sync.
 */
export function getAuthConfig(): Promise<AuthConfig> {
  return invoke<AuthConfig>('get_auth_config');
}

// --- Local on-device accounts (offline username/password, see commands/auth.rs) ---

/** Create a local account and sign in with it. Resolves to the stored username. */
export function localRegisterAccount(username: string, password: string): Promise<string> {
  return invoke<string>('local_register', { username, password });
}

/** Sign in with a local account. Resolves to the stored username. */
export function localLoginAccount(username: string, password: string): Promise<string> {
  return invoke<string>('local_login', { username, password });
}

/** The signed-in local username, if a session exists. */
export function localSessionAccount(): Promise<string | null> {
  return invoke<string | null>('local_session');
}

/** Clear the local account session. */
export function localLogoutAccount(): Promise<void> {
  return invoke<void>('local_logout');
}

/** Permanently delete the signed-in on-device account (record + session). */
export function deleteLocalAccount(): Promise<void> {
  return invoke<void>('delete_local_account');
}

let cached: Promise<SupabaseClient> | null = null;

/** Legacy: read raw Supabase URL/anon key from env (for sharing). */
export function getSupabaseConfig(): Promise<SupabaseConfig> {
  return invoke<SupabaseConfig>('get_supabase_config');
}

function hasTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function keychainGet(key: string): Promise<string | null> {
  try {
    return await invoke<string | null>('auth_token_get', { key });
  } catch {
    return null;
  }
}

async function keychainSet(key: string, value: string): Promise<boolean> {
  try {
    await invoke('auth_token_set', { key, value });
    return true;
  } catch {
    return false;
  }
}

async function keychainDelete(key: string): Promise<void> {
  try {
    await invoke('auth_token_delete', { key });
  } catch {
    // Mobile/browser: nothing stored in a keychain to delete.
  }
}

/**
 * Supabase auth storage backed by the OS keychain (desktop), migrating
 * any legacy localStorage session on first read. Falls back to
 * localStorage whenever the keychain is unavailable, so sign-in never
 * depends on a secret service being present.
 */
export const authStorage = {
  async getItem(key: string): Promise<string | null> {
    const fromKeychain = await keychainGet(key);
    if (fromKeychain !== null) return fromKeychain;
    try {
      const legacy = window.localStorage.getItem(key);
      if (legacy !== null) {
        void keychainSet(key, legacy).then((stored) => {
          if (stored) {
            try {
              window.localStorage.removeItem(key);
            } catch {
              // Private-mode storage: keep the legacy copy.
            }
          }
        });
        return legacy;
      }
    } catch {
      // localStorage unavailable (private mode): treat as no session.
    }
    return null;
  },
  async setItem(key: string, value: string): Promise<void> {
    if (await keychainSet(key, value)) {
      try {
        window.localStorage.removeItem(key);
      } catch {
        // Non-fatal: keychain value wins on read.
      }
      return;
    }
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Storage full/unavailable: session simply won't persist.
    }
  },
  async removeItem(key: string): Promise<void> {
    await keychainDelete(key);
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Nothing else to clean up.
    }
  },
};

/** Create a Supabase client; throws `AuthNotConfiguredError` when the
 *  build lacks cloud sign-in credentials. */
export function getSupabase(): Promise<SupabaseClient> {
  if (!cached) {
    cached = getAuthConfig().then(async (cfg) => {
      if (!cfg.configured || !cfg.url || !cfg.anonKey) {
        throw new AuthNotConfiguredError();
      }
      // The Supabase SDK is heavy and only needed when cloud sign-in/sharing
      // is actually configured and used; keep it out of the boot chunk.
      const { createClient } = await import('@supabase/supabase-js');
      return createClient(cfg.url, cfg.anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          flowType: 'pkce',
          // OS keychain on desktop (with localStorage migration/fallback);
          // default webview storage elsewhere.
          ...(hasTauriRuntime() ? { storage: authStorage } : {}),
        },
      });
    });
    // A failed resolution (unconfigured build, IPC error) must not poison
    // the cache: the next call retries instead of replaying the same
    // rejection.
    cached.catch(() => {
      cached = null;
    });
  }
  return cached;
}

export type OAuthProvider = 'google' | 'github';

/**
 * Start an OAuth flow in the system browser and return via the
 * `snapfind://auth/callback` deep link (handled in AuthProvider).
 * The webview itself never navigates away from the app.
 */
export async function startOAuth(provider: OAuthProvider): Promise<void> {
  const sb = await getSupabase();
  const { data, error } = await sb.auth.signInWithOAuth({
    provider,
    options: { redirectTo: AUTH_DEEP_LINK, skipBrowserRedirect: true },
  });
  if (error) throw error;
  if (!data.url) throw new Error('OAuth provider returned no authorization URL.');
  await openUrl(data.url);
}
