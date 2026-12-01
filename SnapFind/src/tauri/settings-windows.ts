//! Settings window infrastructure (see docs/settings-windows-plan.md §3).
//!
//! One SPA, **one** settings window: `index.html` boots the same bundle
//! everywhere, and `SettingsWindowHost` routes on `location.hash`
//! (`#/settings/<section>`), falling back to the webview label (`settings` ->
//! hub, `settings-<section>` -> section).
//!
//! Sections used to open a window each (`settings-general`, `settings-ai`, …),
//! so walking through the hub left a stack of taskbar entries behind. Opening a
//! section now navigates the existing settings window instead: the hub, every
//! section and "All settings" share the window labelled `settings`, and the OS
//! title follows the section. The main library window still opens that one
//! window (and focuses it when it is already open). Outside Tauri
//! (browser/tests) every window operation degrades to in-page hash navigation.

import { getCurrentWindow } from '@tauri-apps/api/window';

export type SettingsSection =
  | 'hub'
  | 'general'
  | 'folders'
  | 'visual'
  | 'meaning'
  | 'faces'
  | 'advanced'
  | 'account'
  | 'indexing'
  | 'language'
  | 'about';

const SECTIONS: readonly SettingsSection[] = [
  'hub',
  'general',
  'folders',
  'visual',
  'meaning',
  'faces',
  'advanced',
  'account',
  'indexing',
  'language',
  'about',
];

/**
 * Old routes that still have to resolve. `#/settings/ai` used to be the Jina
 * panel; it now lives in Advanced, so old links, labels and bookmarks land
 * there instead of falling back to the hub.
 */
const LEGACY_SECTIONS: Readonly<Record<string, SettingsSection>> = {
  ai: 'advanced',
};

const HUB_TITLE = 'SnapFind Settings';

/** Label of the single settings webview (hub and every section share it). */
export const SETTINGS_WINDOW_LABEL = 'settings';

/** Guard against concurrent openSettingsWindow calls creating duplicate windows. */
let openingSettings: Promise<void> | null = null;

/** Acquire the settings window mutex. Returns a release function. */
async function acquireSettingsMutex(): Promise<() => void> {
  // Wait for any in-progress open to complete
  while (openingSettings) {
    try {
      await openingSettings;
    } catch {
      // Ignore errors from previous attempts
    }
  }

  // Create a new mutex holder
  let release: () => void;
  openingSettings = new Promise((resolve) => {
    release = () => {
      openingSettings = null;
      resolve();
    };
  });

  return release!;
}

/** Cross-window event: ask an open settings window to scroll to one row. */
export const SETTINGS_FOCUS_EVENT = 'settings://focus';

/**
 * Cross-window event: ask the open settings window to show another section
 * (`{ hash }`). Used when the library window re-opens settings while it is
 * already open, so a second window is never created.
 */
export const SETTINGS_NAVIGATE_EVENT = 'settings://navigate';

/** How long to wait for a freshly requested settings window to really exist. */
const WINDOW_CREATION_TIMEOUT_MS = 2500;

const SECTION_TITLES: Record<Exclude<SettingsSection, 'hub'>, string> = {
  general: 'General',
  folders: 'Folders',
  visual: 'Visual search',
  meaning: 'Search by meaning',
  faces: 'Face search',
  advanced: 'Advanced',
  account: 'Account',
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

/** Resolve a section name, following the legacy `ai` → `advanced` alias. */
function normalizeSection(value: string): SettingsSection | null {
  if (isSettingsSection(value)) return value;
  return LEGACY_SECTIONS[value] ?? null;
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
  const kind = normalizeSection(parts[1]);
  if (!kind) return null;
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
  return match ? normalizeSection(match[1]) : null;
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

function windowLabelForKind(_kind: SettingsSection): string {
  // Every settings surface lives in the same webview; the hash decides what it
  // renders. Keeping one label is what stops the taskbar from filling up with
  // one window per option.
  return SETTINGS_WINDOW_LABEL;
}

/** OS window title for a settings route (`SnapFind Settings`, `… - AI ranking`). */
export function settingsWindowTitle(kind: SettingsSection, override?: string): string {
  if (override) return override;
  return kind === 'hub' ? HUB_TITLE : `${HUB_TITLE} - ${SECTION_TITLES[kind]}`;
}

/** True for the hub label and the legacy `settings-<section>` labels. */
export function isSettingsWindowLabel(label: string): boolean {
  return label === SETTINGS_WINDOW_LABEL || label.startsWith(`${SETTINGS_WINDOW_LABEL}-`);
}

/**
 * Keep the settings window's title in step with the section it shows: the OS
 * window title (taskbar/Alt-Tab) and `document.title` (browser preview).
 * Best-effort — a missing `set-title` permission only costs the title.
 */
export async function setCurrentSettingsTitle(
  kind: SettingsSection,
  override?: string,
): Promise<void> {
  const title = settingsWindowTitle(kind, override);
  if (typeof document !== 'undefined') document.title = title;
  if (!isTauri()) return;
  try {
    await getCurrentWindow().setTitle(title);
  } catch {
    // Cosmetic only.
  }
}

/**
 * Subscribe the current window to cross-window section requests (sent by the
 * library window when it re-opens an already-open settings window).
 * Resolves to a no-op unlisten outside Tauri or when the event API fails.
 */
export async function listenSettingsNavigate(handler: (hash: string) => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  try {
    const { listen } = await import('@tauri-apps/api/event');
    return await listen<{ hash?: string }>(SETTINGS_NAVIGATE_EVENT, (event) => {
      const hash = event.payload?.hash;
      if (typeof hash === 'string' && hash.length > 0) handler(hash);
    });
  } catch {
    return () => {};
  }
}

/**
 * Open the settings surface on `kind`. There is exactly one settings window:
 *
 * - inside a settings window, the section changes in place (hash + title);
 * - from the library window, the existing settings window is focused and told
 *   to navigate, or the window is created when none is open yet.
 *
 * Outside Tauri this navigates in-page.
 */
export async function openSettingsWindow(
  kind: SettingsSection,
  opts?: { focusId?: string; title?: string },
): Promise<void> {
  const release = await acquireSettingsMutex();
  try {
    return await openSettingsWindowUnlocked(kind, opts);
  } finally {
    release();
  }
}

async function openSettingsWindowUnlocked(
  kind: SettingsSection,
  opts?: { focusId?: string; title?: string },
): Promise<void> {
  const hash = settingsHash(kind, opts?.focusId);
  if (!isTauri()) {
    window.location.hash = hash;
    return;
  }
  // Which window are we in? A settings window can route in place; the library
  // window must never carry a settings hash (a reload would boot it into the
  // settings SPA and hide the library).
  let currentLabel: string | null = null;
  try {
    currentLabel = getCurrentWindow().label;
  } catch {
    currentLabel = null;
  }
  const inSettingsWindow = currentLabel !== null && isSettingsWindowLabel(currentLabel);
  try {
    const { WebviewWindow, getAllWebviewWindows } = await import('@tauri-apps/api/webviewWindow');
    const title = settingsWindowTitle(kind, opts?.title);

    // Already inside the settings window: switch sections here, never open a
    // second window for the new section.
    if (inSettingsWindow) {
      if (window.location.hash !== hash) window.location.hash = hash;
      await setCurrentSettingsTitle(kind, opts?.title);
      return;
    }

    const label = windowLabelForKind(kind);
    const windows = await getAllWebviewWindows();
    const existing = windows.find((win) => win.label === label);
    if (existing) {
      await focusSettingsWindow(existing, hash, title, opts?.focusId);
      return;
    }

    const hub = kind === 'hub';
    // `new WebviewWindow(...)` returns *before* the window exists: the create
    // IPC is still in flight. Releasing the settings mutex at that moment let
    // a second "open settings" call start a parallel creation; the duplicate
    // label made one of the two fail and the failure was swallowed, so the
    // user just saw extra windows appear. Wait until the window really exists
    // before letting the next caller in, and re-use it if one showed up in
    // the meantime.
    try {
      new WebviewWindow(label, {
        url: 'index.html' + hash,
        width: hub ? 1000 : 920,
        height: hub ? 860 : 760,
        minWidth: 680,
        minHeight: 520,
        center: true,
        title,
      });
    } catch (err) {
      // Creating a window can fail (permissions, duplicate label). The window
      // list below decides what happens next; do not crash the caller.
      console.error('[settings] could not create the settings window:', err);
    }

    const created = await waitForSettingsWindow(label, getAllWebviewWindows);
    if (created) {
      // The new window already carries the right hash in its URL, so it only
      // needs focusing — no navigate event required.
      await focusSettingsWindow(created, hash, title, opts?.focusId, false);
    }
  } catch {
    // Window API unavailable (e.g. permission missing). Only the settings
    // window can degrade to in-page routing; the library window has no
    // settings surface to route to.
    if (inSettingsWindow) window.location.hash = hash;
  }
}

/** Focus (and re-title) the one settings window; optionally re-route it. */
async function focusSettingsWindow(
  win: {
    label: string;
    setFocus: () => Promise<void>;
    unminimize: () => Promise<void>;
    show: () => Promise<void>;
    setTitle: (t: string) => Promise<void>;
  },
  hash: string,
  title: string,
  focusId: string | undefined,
  navigate = true,
): Promise<void> {
  await Promise.allSettled([win.setFocus(), win.unminimize(), win.show()]);
  await Promise.allSettled([win.setTitle(title)]);
  if (!navigate) return;
  try {
    const { emitTo } = await import('@tauri-apps/api/event');
    await emitTo(win.label, SETTINGS_NAVIGATE_EVENT, { hash });
    if (focusId) {
      await emitTo(win.label, SETTINGS_FOCUS_EVENT, { focusId });
    }
  } catch {
    // Navigation/focus requests are best-effort.
  }
}

/**
 * Wait until a webview window with `label` exists.
 *
 * The window list is the source of truth (the create IPC is asynchronous), so
 * polling it is what makes "the settings window is open" a real fact rather
 * than an assumption. Returns the window, or null when it never showed up.
 */
async function waitForSettingsWindow(
  label: string,
  getAllWebviewWindows: () => Promise<{ label: string }[]>,
): Promise<{
  label: string;
  setFocus: () => Promise<void>;
  unminimize: () => Promise<void>;
  show: () => Promise<void>;
  setTitle: (t: string) => Promise<void>;
} | null> {
  const deadline = Date.now() + WINDOW_CREATION_TIMEOUT_MS;
  for (;;) {
    const found = (await getAllWebviewWindows()).find((win) => win.label === label);
    if (found) return found as never;
    if (Date.now() >= deadline) return null;
    await new Promise((resolve) => setTimeout(resolve, 50));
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
