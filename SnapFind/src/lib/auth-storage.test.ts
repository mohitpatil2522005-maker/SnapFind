//! Keychain-first auth storage: keychain hits win, legacy localStorage
//! sessions migrate on first read, and keychain failures fall back.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const invokeMock = vi.hoisted(() => vi.fn());

vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }));

import { authStorage } from './supabase';

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('authStorage', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    window.localStorage.clear();
  });

  it('returns the keychain value without touching localStorage', async () => {
    invokeMock.mockResolvedValue('keychain-token');
    window.localStorage.setItem('k', 'stale-local');
    await expect(authStorage.getItem('k')).resolves.toBe('keychain-token');
  });

  it('migrates a legacy localStorage session into the keychain', async () => {
    invokeMock.mockImplementation(async (command: string) => {
      if (command === 'auth_token_get') return null;
      return undefined; // auth_token_set
    });
    window.localStorage.setItem('k', 'legacy-token');

    await expect(authStorage.getItem('k')).resolves.toBe('legacy-token');
    await tick();
    expect(invokeMock).toHaveBeenCalledWith('auth_token_set', {
      key: 'k',
      value: 'legacy-token',
    });
    expect(window.localStorage.getItem('k')).toBeNull();
  });

  it('falls back to localStorage when the keychain write fails', async () => {
    invokeMock.mockRejectedValue(new Error('secret service unavailable'));
    await authStorage.setItem('k', 'local-token');
    expect(window.localStorage.getItem('k')).toBe('local-token');
  });

  it('removeItem clears both stores', async () => {
    invokeMock.mockResolvedValue(undefined);
    window.localStorage.setItem('k', 'local-token');
    await authStorage.removeItem('k');
    expect(invokeMock).toHaveBeenCalledWith('auth_token_delete', { key: 'k' });
    expect(window.localStorage.getItem('k')).toBeNull();
  });
});
