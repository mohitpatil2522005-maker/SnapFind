//! Multi-window settings infrastructure (see docs/settings-windows-plan.md §3).
//! One SPA, many windows: `index.html` boots the same bundle everywhere, and the
//! `SettingsWindowHost` routes on `location.hash` (`#/settings/<section>`), falling
//! back to the webview label (`settings` -> hub, `settings-<section>` -> section).
//! Outside Tauri (browser/tests) every window operation degrades to in-page hash
//! navigation.

import { getCurrentWindow } from '@tauri-apps/api/window';

export type SettingsSection =
  'hub' | 'general' | 'folders' | 'visual' | 'meaning' | 'ai' | 'indexing' | 'language' | 'about';

const SECTIONS: readonly SettingsSection[] = [
  'hub',
  'general',
  'folders',
  'visual',
  'meaning',
  'ai',
  'indexing',
  'language',
  'about',
];

const HUB_TITLE = 'SnapFind Settings';

/** Cross-window event: ask an open settings window to scroll to one row. */
export const SETTINGS_FOCUS_EVENT = 'settings://focus';

const SECTION_TITLES: Record<Exclude<SettingsSection, 'hub'>, string> = {
  general: 'General',
  folders: 'Folders',
  visual: 'Visual search',
  meaning: 'Search by meaning',
  ai: 'AI ranking',
  indexing: 'Indexing',
  language: 'Language & region',
  about: 'About',
};

export interface SettingsRoute {
  kind: SettingsSection;
  focusId?: string;
}

function isSettingsSection(value: string): value is SettingsSection {
  return (SECTIONS as readonly string[]).includes(value);
}

function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

/**
 * Parse a settings hash like `#/settings/hub`, `#/settings/<section>` or
 * `#/settings/<section>/<focusId>`. Returns null for empty or unrelated hashes.
 * Trailing and repeated slashes are tolerated.
 */
export function parseSettingsRoute(hash: string): SettingsRoute | null {
  const parts = hash
    .replace(/^#/, '')
    .split('/')
    .filter((part) => part.length > 0);
  if (parts.length < 2 || parts[0] !== 'settings') return null;
  const kind = parts[1];
  if (!isSettingsSection(kind)) return null;
  if (parts.length > 3) return null;
  const route: SettingsRoute = { kind };
  if (parts.length === 3) {
    try {
      route.focusId = decodeURIComponent(parts[2]);
    } catch {
      route.focusId = parts[2];
    }
  }
  return route;
}

/** Inverse of {@link parseSettingsRoute}: build the hash for a section window. */
export function settingsHash(kind: SettingsSection, focusId?: string): string {
  const base = `#/settings/${kind}`;
  return focusId === undefined || focusId === '' ? base : `${base}/${encodeURIComponent(focusId)}`;
}

function kindFromWindowLabel(label: string): SettingsSection | null {
  if (label === 'settings') return 'hub';
  const match = /^settings-(.+)$/.exec(label);
  return match && isSettingsSection(match[1]) ? match[1] : null;
}

/**
 * The settings section this window is showing: reads `location.hash` first, then
 * falls back to the Tauri webview label. Safe outside Tauri (returns null).
 */
export function currentSettingsKind(): SettingsSection | null {
  if (typeof window !== 'undefined') {
    const parsed = parseSettingsRoute(window.location.hash);
    if (parsed) return parsed.kind;
  }
  if (!isTauri()) return null;
  try {
    return kindFromWindowLabel(getCurrentWindow().label);
  } catch {
    return null;
  }
}

function windowLabelForKind(kind: SettingsSection): string {
  return kind === 'hub' ? 'settings' : `settings-${kind}`;
}

/**
 * Open the settings hub (label `settings`) or a section window (label
 * `settings-<section>`). Re-uses an existing window (focus + unminimize) or
 * creates a new centred `WebviewWindow`. Outside Tauri this navigates in-page.
 */
export async function openSettingsWindow(
  kind: SettingsSection,
  opts?: { focusId?: string; title?: string },
): Promise<void> {
  const hash = settingsHash(kind, opts?.focusId);
  if (!isTauri()) {
    window.location.hash = hash;
    return;
  }
  try {
    const { WebviewWindow, getAllWebviewWindows } = await import('@tauri-apps/api/webviewWindow');
    const label = windowLabelForKind(kind);
    const windows = await getAllWebviewWindows();
    const existing = windows.find((win) => win.label === label);
    if (existing) {
      await Promise.allSettled([existing.setFocus(), existing.unminimize()]);
      if (opts?.focusId) {
        try {
          const { emitTo } = await import('@tauri-apps/api/event');
          await emitTo(label, SETTINGS_FOCUS_EVENT, { focusId: opts.focusId });
        } catch {
          // Focus request is best-effort.
        }
      }
      return;
    }
    const hub = kind === 'hub';
    new WebviewWindow(label, {
      url: 'index.html' + hash,
      width: hub ? 1000 : 920,
      height: hub ? 860 : 760,
      minWidth: 680,
      minHeight: 520,
      center: true,
      title: opts?.title ?? (hub ? HUB_TITLE : `${HUB_TITLE} - ${SECTION_TITLES[kind]}`),
    });
  } catch {
    // Window API unavailable (e.g. permission missing): degrade to in-page routing.
    window.location.hash = hash;
  }
}

/** Open a URL in the default browser via the opener plugin (fallback: `window.open`). */
export async function openExternal(url: string): Promise<void> {
  if (!isTauri()) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  try {
    const { openUrl } = await import('@tauri-apps/plugin-opener');
    await openUrl(url);
  } catch {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
