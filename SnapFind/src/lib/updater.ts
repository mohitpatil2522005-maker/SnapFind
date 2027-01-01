//! "Check for updates" — a version *manifest check*, not an auto-updater.
//!
//! ## Why this is not auto-update
//!
//! Real in-place updating needs `tauri-plugin-updater` plus a signing key, a
//! published `latest.json` and an endpoint the owner controls. None of that
//! exists in this repository, and inventing it would produce a button that
//! silently can never work. So this module answers exactly one honest
//! question — *is a newer version published than the one I am running?* — and
//! reports `not_configured` when no endpoint was baked in. That keeps the About
//! screen truthful (design spec §4.7 asks for "Check for Updates") without
//! claiming an install path that isn't there.
//!
//! ## Configuration
//!
//! Set `VITE_SNAPFIND_UPDATE_ENDPOINT` at build time to the URL of a JSON
//! manifest:
//!
//! ```json
//! { "version": "0.2.0", "notes": "Faster indexing", "url": "https://example.com/snapfind_0.2.0_x64-setup.exe" }
//! ```
//!
//! Unset (the default, and the case for every build made from this repo today)
//! → [`checkForUpdates`] resolves to `not_configured` and performs **no network
//! request at all**.
//!
//! Note: the rest of this codebase bakes owner secrets through Rust
//! `option_env!` (see `src-tauri/src/commands/auth.rs`). This check reads a
//! Vite env var instead because it is a pure frontend, non-secret concern and
//! is verifiable in unit tests; if an owner later wants the Rust route for
//! consistency, only [`updateEndpoint`] has to change.

/** Outcome of a manifest check. `not_configured` is a normal, expected state. */
export type UpdateCheckResult =
  | { state: 'not_configured' }
  | { state: 'up_to_date'; version: string }
  | { state: 'available'; version: string; currentVersion: string; notes?: string; url?: string }
  | { state: 'error'; message: string };

/** Shape of the manifest the endpoint must serve. */
export interface UpdateManifest {
  version: string;
  notes?: string;
  url?: string;
}

/** The configured manifest URL, or `''` when this build has no updater. */
export function updateEndpoint(): string {
  const raw = import.meta.env.VITE_SNAPFIND_UPDATE_ENDPOINT;
  return typeof raw === 'string' ? raw.trim() : '';
}

/** True when a manifest endpoint was baked into this build. */
export function isUpdaterConfigured(): boolean {
  return updateEndpoint() !== '';
}

/**
 * Compare two dotted versions numerically. Returns `1` when `a > b`, `-1` when
 * `a < b`, `0` when equal. Pre-release/build suffixes (`1.2.3-beta.1`) are
 * ignored — this is an "is there something newer" check, not a resolver.
 */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string): number[] =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((part) => {
        const n = Number.parseInt(part, 10);
        return Number.isFinite(n) ? n : 0;
      });

  const left = parse(a);
  const right = parse(b);
  const len = Math.max(left.length, right.length);
  for (let i = 0; i < len; i += 1) {
    const l = left[i] ?? 0;
    const r = right[i] ?? 0;
    if (l > r) return 1;
    if (l < r) return -1;
  }
  return 0;
}

export interface CheckForUpdatesOptions {
  /** Version currently running (from `useSettingsData().version`). */
  currentVersion: string;
  /** Override the endpoint (tests, or a future settings-driven URL). */
  endpoint?: string;
  /** Injectable fetch so the check is unit-testable. */
  fetchImpl?: typeof fetch;
  /** Abort the request after this many ms. */
  timeoutMs?: number;
}

/**
 * Ask the manifest endpoint whether a newer version exists.
 *
 * Never throws: transport, HTTP and parse failures all come back as
 * `{ state: 'error' }`, and a missing endpoint short-circuits to
 * `{ state: 'not_configured' }` **before** any network access.
 */
export async function checkForUpdates({
  currentVersion,
  endpoint = updateEndpoint(),
  fetchImpl,
  timeoutMs = 8000,
}: CheckForUpdatesOptions): Promise<UpdateCheckResult> {
  if (!endpoint) return { state: 'not_configured' };

  const doFetch = fetchImpl ?? (typeof fetch === 'function' ? fetch : undefined);
  if (!doFetch) return { state: 'error', message: 'fetch is unavailable' };

  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const response = await doFetch(endpoint, {
      headers: { accept: 'application/json' },
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });

    if (!response.ok) {
      return { state: 'error', message: `manifest returned ${response.status}` };
    }

    const manifest = (await response.json()) as Partial<UpdateManifest> | null;
    const latest = typeof manifest?.version === 'string' ? manifest.version.trim() : '';
    if (!latest) return { state: 'error', message: 'manifest has no version' };

    if (compareVersions(latest, currentVersion) > 0) {
      return {
        state: 'available',
        version: latest,
        currentVersion,
        ...(manifest?.notes ? { notes: manifest.notes } : {}),
        ...(manifest?.url ? { url: manifest.url } : {}),
      };
    }
    return { state: 'up_to_date', version: currentVersion };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { state: 'error', message };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
