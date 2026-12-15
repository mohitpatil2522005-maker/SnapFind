//! Opt-in local telemetry + crash capture (docs/observability-plan.md).
//!
//! Events are allow-listed names only — never queries, paths or text — and
//! the Rust side (`commands/telemetry.rs`) enforces both the allow-list and
//! the `telemetry_enabled` / `crash_reporting_enabled` settings before
//! writing anything. Writes are local files only; there is no network
//! uplink in this build.

import { invoke } from '@tauri-apps/api/core';

export const TELEMETRY_EVENTS = [
  'app_started',
  'search_performed',
  'import_completed',
  'oauth_signin',
  'password_reset_sent',
] as const;

export type TelemetryEvent = (typeof TELEMETRY_EVENTS)[number];

/** Fire-and-forget event record; a no-op outside Tauri (browser/tests). */
export function track(event: TelemetryEvent): void {
  try {
    void invoke('record_telemetry_event', { event }).catch(() => undefined);
  } catch {
    // No Tauri runtime (browser preview): nothing to record into.
  }
}

/**
 * Report uncaught errors/rejections to the local crash log. The Rust side
 * scrubs paths/tokens and truncates before writing.
 */
export function initCrashReporting(): void {
  if (typeof window === 'undefined') return;
  const report = (message: string): void => {
    try {
      void invoke('record_crash_report', { message: message.slice(0, 1000) }).catch(
        () => undefined,
      );
    } catch {
      // No Tauri runtime: crash logging is unavailable, by design.
    }
  };
  window.addEventListener('error', (event) => {
    report(event.message || 'window error');
  });
  window.addEventListener('unhandledrejection', (event) => {
    report(event.reason instanceof Error ? event.reason.message : String(event.reason));
  });
}
