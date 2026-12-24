//! App-lock state (Phase 0): a PIN gate over the main window.
//!
//! The PIN hash lives only in Rust (reserved `app_lock_credentials`
//! setting); this store only knows whether a PIN is configured, whether
//! the window is currently locked, and the idle timeout. Verification
//! always goes through the `verify_app_lock_pin` command.

import { observable } from '@legendapp/state';

import { getAppLockStatus, verifyAppLockPin } from '@/tauri/commands';

export interface AppLockState {
  /** Startup status has been asked from the backend at least once. */
  checked: boolean;
  configured: boolean;
  locked: boolean;
  /** Idle minutes before auto-lock; 0 = lock on restart/manual only. */
  timeoutMinutes: number;
  lastActivityAt: number;
}

const INITIAL: AppLockState = {
  checked: false,
  configured: false,
  locked: false,
  timeoutMinutes: 5,
  lastActivityAt: 0,
};

export const appLock$ = observable<AppLockState>(INITIAL);

/** Pure auto-lock rule, split out so tests can drive the clock. */
export function isAutoLockDue(
  state: Pick<AppLockState, 'configured' | 'locked' | 'timeoutMinutes' | 'lastActivityAt'>,
  nowMs: number,
): boolean {
  if (!state.configured || state.locked) return false;
  if (state.timeoutMinutes <= 0) return false;
  if (state.lastActivityAt <= 0) return false;
  return nowMs - state.lastActivityAt >= state.timeoutMinutes * 60_000;
}

let initInFlight: Promise<void> | null = null;
let initCompleted = false;

/**
 * Ask the backend once whether a PIN is configured (and lock immediately
 * if so). Backend unavailable (browser preview/tests) fails open with no
 * lock, matching the settings store's degrade-to-defaults behaviour.
 * Concurrent calls share one in-flight request; a completed check is
 * reused only while the store still says "checked" (a reset store — tests,
 * remount after a settings change — re-asks). `force` always re-asks.
 */
export function initAppLock(force = false): Promise<void> {
  if (!force && initCompleted && appLock$.checked.get()) return Promise.resolve();
  if (!force && initInFlight) return initInFlight;
  initInFlight = (async () => {
    try {
      const status = await getAppLockStatus();
      appLock$.set({
        checked: true,
        configured: status.configured,
        locked: status.configured,
        timeoutMinutes: status.timeoutMinutes,
        lastActivityAt: Date.now(),
      });
    } catch {
      appLock$.set({ ...INITIAL, checked: true, lastActivityAt: Date.now() });
    } finally {
      initCompleted = true;
      initInFlight = null;
    }
  })();
  return initInFlight;
}

/** Verify a PIN attempt; unlocks on success only. */
export async function unlockApp(pin: string): Promise<boolean> {
  try {
    const ok = await verifyAppLockPin(pin);
    if (ok) {
      appLock$.set({ ...appLock$.get(), locked: false, lastActivityAt: Date.now() });
    }
    return ok;
  } catch {
    return false;
  }
}

/** Lock now (no-op when no PIN is configured). */
export function lockAppNow(): void {
  if (appLock$.configured.get()) {
    appLock$.set({ ...appLock$.get(), locked: true });
  }
}

/** Record user activity for the idle timer. Callers throttle writes. */
export function noteAppActivity(nowMs = Date.now()): void {
  appLock$.set({ ...appLock$.get(), lastActivityAt: nowMs });
}

/** Reflect a settings change (set/cleared PIN) in the gate state. */
export function setAppLockConfigured(configured: boolean, timeoutMinutes?: number): void {
  appLock$.set({
    ...appLock$.get(),
    configured,
    locked: false,
    timeoutMinutes: timeoutMinutes ?? appLock$.timeoutMinutes.get(),
    lastActivityAt: Date.now(),
  });
}
