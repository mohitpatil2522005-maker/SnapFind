//! The update check must be honest: with no endpoint it reports
//! `not_configured` and makes **no network request at all**, and every failure
//! mode comes back as a state instead of throwing into the About window.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkForUpdates, compareVersions, isUpdaterConfigured, updateEndpoint } from './updater';

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('compareVersions', () => {
  it('orders numerically, not lexically', () => {
    // "0.10.0" > "0.9.0" lexically-false but numerically true.
    expect(compareVersions('0.10.0', '0.9.0')).toBe(1);
    expect(compareVersions('0.9.0', '0.10.0')).toBe(-1);
  });

  it('treats a missing segment as zero', () => {
    expect(compareVersions('1.2', '1.2.0')).toBe(0);
    expect(compareVersions('1.2.1', '1.2')).toBe(1);
  });

  it('ignores a leading v and pre-release suffixes', () => {
    expect(compareVersions('v1.4.2', '1.4.2')).toBe(0);
    expect(compareVersions('1.4.3-beta.1', '1.4.2')).toBe(1);
  });
});

describe('configuration', () => {
  it('reports unconfigured when the env var is empty', () => {
    vi.stubEnv('VITE_SNAPFIND_UPDATE_ENDPOINT', '');
    expect(updateEndpoint()).toBe('');
    expect(isUpdaterConfigured()).toBe(false);
  });

  it('trims a configured endpoint', () => {
    vi.stubEnv('VITE_SNAPFIND_UPDATE_ENDPOINT', '  https://example.test/latest.json  ');
    expect(updateEndpoint()).toBe('https://example.test/latest.json');
    expect(isUpdaterConfigured()).toBe(true);
  });
});

describe('checkForUpdates', () => {
  it('does no network work at all when unconfigured', async () => {
    vi.stubEnv('VITE_SNAPFIND_UPDATE_ENDPOINT', '');
    const fetchImpl = vi.fn();

    const result = await checkForUpdates({ currentVersion: '0.1.0', fetchImpl });

    expect(result).toEqual({ state: 'not_configured' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('reports up_to_date when the manifest is not newer', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ version: '0.1.0' }));

    const result = await checkForUpdates({
      currentVersion: '0.1.0',
      endpoint: 'https://example.test/latest.json',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({ state: 'up_to_date', version: '0.1.0' });
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('reports an available version with notes and url', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        version: '0.2.0',
        notes: 'Faster indexing',
        url: 'https://example.test/x.exe',
      }),
    );

    const result = await checkForUpdates({
      currentVersion: '0.1.0',
      endpoint: 'https://example.test/latest.json',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({
      state: 'available',
      version: '0.2.0',
      currentVersion: '0.1.0',
      notes: 'Faster indexing',
      url: 'https://example.test/x.exe',
    });
  });

  it('turns a non-2xx response into an error, not a throw', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({}, 503));

    const result = await checkForUpdates({
      currentVersion: '0.1.0',
      endpoint: 'https://example.test/latest.json',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({ state: 'error', message: 'manifest returned 503' });
  });

  it('rejects a manifest with no version', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ notes: 'oops' }));

    const result = await checkForUpdates({
      currentVersion: '0.1.0',
      endpoint: 'https://example.test/latest.json',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({ state: 'error', message: 'manifest has no version' });
  });

  it('catches a transport failure', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('network down');
    });

    const result = await checkForUpdates({
      currentVersion: '0.1.0',
      endpoint: 'https://example.test/latest.json',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toEqual({ state: 'error', message: 'network down' });
  });

  it('sends no cache and asks for JSON', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ version: '0.1.0' }));

    await checkForUpdates({
      currentVersion: '0.1.0',
      endpoint: 'https://example.test/latest.json',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(fetchImpl).toHaveBeenCalledWith(
      'https://example.test/latest.json',
      expect.objectContaining({ cache: 'no-store', headers: { accept: 'application/json' } }),
    );
  });
});
