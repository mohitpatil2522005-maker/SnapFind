import { describe, expect, it, vi } from 'vitest';

import { handleAuthDeepLink, parseAuthDeepLink, parseJoinDeepLink } from './auth-deeplink';

describe('parseAuthDeepLink', () => {
  it('parses PKCE code callbacks', () => {
    expect(parseAuthDeepLink('snapfind://auth/callback?code=abc123')).toEqual({
      kind: 'code',
      code: 'abc123',
      type: null,
    });
  });

  it('marks recovery codes from reset emails', () => {
    expect(parseAuthDeepLink('snapfind://auth/callback?code=xyz&type=recovery')).toEqual({
      kind: 'code',
      code: 'xyz',
      type: 'recovery',
    });
  });

  it('parses implicit token fragments', () => {
    expect(
      parseAuthDeepLink(
        'snapfind://auth/callback#access_token=aaa&refresh_token=bbb&type=recovery',
      ),
    ).toEqual({
      kind: 'tokens',
      accessToken: 'aaa',
      refreshToken: 'bbb',
      type: 'recovery',
    });
  });

  it('ignores foreign schemes and malformed urls', () => {
    expect(parseAuthDeepLink('https://example.com/?code=x')).toBeNull();
    expect(parseAuthDeepLink('not a url')).toBeNull();
    expect(parseAuthDeepLink('snapfind://auth/callback')).toBeNull();
    expect(parseAuthDeepLink('snapfind://auth/callback#access_token=only')).toBeNull();
  });
});

describe('parseJoinDeepLink', () => {
  it('parses valid snapfind://join/<64hex> deep links', () => {
    const topic = 'a1b2c3d4'.repeat(8);
    expect(parseJoinDeepLink(`snapfind://join/${topic}`)).toBe(topic);
    expect(parseJoinDeepLink(`snapfind://join/${topic.toUpperCase()}`)).toBe(topic);
  });

  it('rejects non-join schemes or invalid topics', () => {
    expect(parseJoinDeepLink('snapfind://auth/callback?code=123')).toBeNull();
    expect(parseJoinDeepLink('snapfind://join/short')).toBeNull();
    expect(parseJoinDeepLink('https://example.com/join/' + 'a'.repeat(64))).toBeNull();
  });
});

describe('handleAuthDeepLink', () => {
  it('exchanges codes and flags recovery sessions', async () => {
    const user = { id: 'u1', email: 'a@b.c' };
    const sb = {
      auth: {
        exchangeCodeForSession: vi.fn().mockResolvedValue({
          data: { user, session: {} },
          error: null,
        }),
        setSession: vi.fn(),
      },
    } as never;
    const outcome = await handleAuthDeepLink(sb, 'snapfind://auth/callback?code=xyz&type=recovery');
    expect(outcome).toEqual({ user, recovery: true });
  });

  it('sets sessions from token fragments without a recovery flag', async () => {
    const user = { id: 'u2' };
    const sb = {
      auth: {
        exchangeCodeForSession: vi.fn(),
        setSession: vi.fn().mockResolvedValue({ data: { user }, error: null }),
      },
    } as never;
    const outcome = await handleAuthDeepLink(
      sb,
      'snapfind://auth/callback#access_token=a&refresh_token=r',
    );
    expect(outcome).toEqual({ user, recovery: false });
  });

  it('returns null for unrelated urls without touching Supabase', async () => {
    const sb = {
      auth: { exchangeCodeForSession: vi.fn(), setSession: vi.fn() },
    } as never;
    expect(await handleAuthDeepLink(sb, 'https://example.com')).toBeNull();
  });
});
