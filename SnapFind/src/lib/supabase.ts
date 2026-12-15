import { invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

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

/** Create a Supabase client; throws `AuthNotConfiguredError` when the
 *  build lacks cloud sign-in credentials. */
export function getSupabase(): Promise<SupabaseClient> {
  if (!cached) {
    cached = getAuthConfig().then((cfg) => {
      if (!cfg.configured || !cfg.url || !cfg.anonKey) {
        throw new AuthNotConfiguredError();
      }
      return createClient(cfg.url, cfg.anonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          flowType: 'pkce',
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
