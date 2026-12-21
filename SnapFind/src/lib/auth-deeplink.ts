//! Auth deep-link handling (OAuth + password-reset return path).
//!
//! Supabase redirects back to `snapfind://auth/callback` after OAuth or a
//! reset-email click. The pending piece on the deployment side is adding
//! that URL to the Supabase Redirect URL allowlist (dashboard, owner
//! task — see docs/login-signup-resolution-plan.md Phase 4); everything
//! on the app side lives here and in `AuthProvider`'s onOpenUrl wiring.

import type { SupabaseClient, User } from '@supabase/supabase-js';

/** Redirect target registered with Supabase + the deep-link plugin. */
export const AUTH_DEEP_LINK = 'snapfind://auth/callback';

export type AuthDeepLink =
  | { kind: 'code'; code: string; type: string | null }
  | {
      kind: 'tokens';
      accessToken: string;
      refreshToken: string;
      type: string | null;
    };

/**
 * Parse an incoming deep-link URL into the auth payload it carries.
 * PKCE flow delivers `?code=…` (plus `type=recovery` for reset emails);
 * implicit fallback delivers `#access_token=…&refresh_token=…`.
 * Returns null for anything that is not an auth callback.
 */
export function parseAuthDeepLink(url: string): AuthDeepLink | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'snapfind:') return null;
  // Only the registered callback host/path may establish a session: tokens
  // arriving on any other snapfind:// host (e.g. from another app) are not
  // trusted — that is a login-CSRF/session-fixation path.
  if (parsed.hostname !== 'auth' || parsed.pathname !== '/callback') return null;

  const code = parsed.searchParams.get('code');
  if (code) {
    return { kind: 'code', code, type: parsed.searchParams.get('type') };
  }

  const fragment = new URLSearchParams(parsed.hash.replace(/^#/, ''));
  const accessToken = fragment.get('access_token');
  const refreshToken = fragment.get('refresh_token');
  if (accessToken && refreshToken) {
    return {
      kind: 'tokens',
      accessToken,
      refreshToken,
      type: fragment.get('type'),
    };
  }
  return null;
}

export interface AuthDeepLinkOutcome {
  user: User;
  recovery: boolean;
}

/**
 * Exchange/set the session carried by a deep link. Throws on Supabase
 * errors; callers map to the provider's stable error handling.
 */
export async function handleAuthDeepLink(
  sb: SupabaseClient,
  url: string,
): Promise<AuthDeepLinkOutcome | null> {
  const link = parseAuthDeepLink(url);
  if (!link) return null;

  if (link.kind === 'code') {
    const { data, error } = await sb.auth.exchangeCodeForSession(link.code);
    if (error) throw error;
    if (!data.user) return null;
    return { user: data.user, recovery: link.type === 'recovery' };
  }

  const { data, error } = await sb.auth.setSession({
    access_token: link.accessToken,
    refresh_token: link.refreshToken,
  });
  if (error) throw error;
  if (!data.user) return null;
  return { user: data.user, recovery: link.type === 'recovery' };
}
