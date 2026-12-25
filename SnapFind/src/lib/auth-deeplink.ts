//! Auth & QR deep-link handling (OAuth, password-reset return path, and
//! `snapfind://join/<64hex>` QR transfer invites).

import type { SupabaseClient, User } from '@supabase/supabase-js';
import { parseQrJoinInput } from '@/lib/share/gallery';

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

/**
 * Parse a `snapfind://join/<64hex>` QR transfer deep link into its 64-hex
 * session topic. Returns null for non-join or malformed URLs.
 */
export function parseJoinDeepLink(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'snapfind:') return null;
  if (parsed.hostname !== 'join') return null;
  const candidate = `${parsed.pathname.replace(/^\/+/, '')}${parsed.searchParams.get('code') ?? ''}`;
  return parseQrJoinInput(candidate);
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
