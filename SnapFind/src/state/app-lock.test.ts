//! App-lock state: the pure idle rule plus init/unlock transitions against
//! mocked IPC. The PIN itself is never stored here (Rust owns the hash).

import { beforeEach, describe, expect, it, vi } from 'vitest';

const getAppLockStatus = vi.fn();
const verifyAppLockPin = vi.fn();

vi.mock('@/tauri/commands', () => ({
  getAppLockStatus: () => getAppLockStatus(),
  verifyAppLockPin: (pin: string) => verifyAppLockPin(pin),
}));

import { appLock$, initAppLock, isAutoLockDue, lockAppNow, unlockApp } from './app-lock';

const BASE = { configured: true, locked: false, timeoutMinutes: 5, lastActivityAt: 1_000_000 };

describe('isAutoLockDue', () => {
  it('locks only after the idle timeout fully elapses', () => {
    expect(isAutoLockDue(BASE, BASE.lastActivityAt + 4 * 60_000)).toBe(false);
    expect(isAutoLockDue(BASE, BASE.lastActivityAt + 5 * 60_000)).toBe(true);
  });

  it('never locks when unconfigured, already locked, or timeout is 0', () => {
    expect(isAutoLockDue({ ...BASE, configured: false }, BASE.lastActivityAt + 999_000_000)).toBe(
      false,
    );
    expect(isAutoLockDue({ ...BASE, locked: true }, BASE.lastActivityAt + 999_000_000)).toBe(false);
    expect(isAutoLockDue({ ...BASE, timeoutMinutes: 0 }, BASE.lastActivityAt + 999_000_000)).toBe(
      false,
    );
    expect(isAutoLockDue({ ...BASE, lastActivityAt: 0 }, 999_000_000)).toBe(false);
  });
});

describe('init and unlock flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appLock$.set({
      checked: false,
      configured: false,
      locked: false,
      timeoutMinutes: 5,
      lastActivityAt: 0,
    });
  });

  it('starts locked when a PIN is configured and unlocks only on a correct PIN', async () => {
    getAppLockStatus.mockResolvedValue({ configured: true, timeoutMinutes: 15 });
    verifyAppLockPin.mockResolvedValue(false);
    await initAppLock(true);
    expect(appLock$.get()).toMatchObject({ checked: true, configured: true, locked: true });

    expect(await unlockApp('wrong-pin')).toBe(false);
    expect(appLock$.locked.get()).toBe(true);

    verifyAppLockPin.mockResolvedValue(true);
    expect(await unlockApp('right-pin')).toBe(true);
    expect(appLock$.locked.get()).toBe(false);

    lockAppNow();
    expect(appLock$.locked.get()).toBe(true);
  });

  it('starts unlocked and stays unlocked when no PIN is configured', async () => {
    getAppLockStatus.mockResolvedValue({ configured: false, timeoutMinutes: 5 });
    await initAppLock(true);
    expect(appLock$.get()).toMatchObject({ checked: true, configured: false, locked: false });
    lockAppNow();
    expect(appLock$.locked.get()).toBe(false);
  });

  it('fails open (no lock) when the backend is unavailable', async () => {
    getAppLockStatus.mockRejectedValue(new Error('no backend'));
    await initAppLock(true);
    expect(appLock$.get()).toMatchObject({ checked: true, configured: false, locked: false });
  });
});
