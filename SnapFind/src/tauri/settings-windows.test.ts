import { beforeEach, describe, expect, it, vi } from 'vitest';

const windowApiMock = vi.hoisted(() => ({
  getCurrentWindow: vi.fn(),
}));

const webviewWindowMock = vi.hoisted(() => ({
  WebviewWindow: vi.fn(),
  getAllWebviewWindows: vi.fn(),
  /** Mirrors the real window registry so a created window becomes visible. */
  registry: [] as {
    label: string;
    setFocus: ReturnType<typeof vi.fn>;
    unminimize: ReturnType<typeof vi.fn>;
    show: ReturnType<typeof vi.fn>;
    setTitle: ReturnType<typeof vi.fn>;
  }[],
}));

vi.mock('@tauri-apps/api/window', () => windowApiMock);
vi.mock('@tauri-apps/api/webviewWindow', () => webviewWindowMock);

import {
  currentSettingsKind,
  openExternal,
  openSettingsWindow,
  parseSettingsRoute,
  settingsHash,
} from './settings-windows';

const TITLES: Record<string, string> = {
  hub: '#/settings/hub',
  general: '#/settings/general',
  folders: '#/settings/folders',
  visual: '#/settings/visual',
  meaning: '#/settings/meaning',
  faces: '#/settings/faces',
  advanced: '#/settings/advanced',
  account: '#/settings/account',
  indexing: '#/settings/indexing',
  language: '#/settings/language',
  about: '#/settings/about',
};

function stubTauriInternals(): void {
  Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });
}

function clearTauriInternals(): void {
  Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
}

function resetHash(hash: string): void {
  // An empty relative URL keeps the current fragment, so clear the hash by
  // rewriting the path instead.
  const target = hash === '' ? window.location.pathname + window.location.search : hash;
  history.replaceState({}, '', target);
}

describe('parseSettingsRoute', () => {
  it('parses the hub route', () => {
    expect(parseSettingsRoute('#/settings/hub')).toEqual({ kind: 'hub' });
    expect(parseSettingsRoute('#/settings/hub/')).toEqual({ kind: 'hub' });
  });

  it('parses every section route', () => {
    for (const [kind, hash] of Object.entries(TITLES)) {
      expect(parseSettingsRoute(hash)).toEqual({ kind });
    }
  });

  it('parses section routes with a focusId', () => {
    expect(parseSettingsRoute('#/settings/folders/add-folder')).toEqual({
      kind: 'folders',
      focusId: 'add-folder',
    });
    expect(parseSettingsRoute('#/settings/visual/GPU%20row')).toEqual({
      kind: 'visual',
      focusId: 'GPU row',
    });
  });

  it('returns null for empty hashes', () => {
    expect(parseSettingsRoute('')).toBeNull();
    expect(parseSettingsRoute('#')).toBeNull();
    expect(parseSettingsRoute('/')).toBeNull();
  });

  it('returns null for non-settings routes', () => {
    expect(parseSettingsRoute('#/other')).toBeNull();
    expect(parseSettingsRoute('#/settings')).toBeNull();
    expect(parseSettingsRoute('#/settings/')).toBeNull();
    expect(parseSettingsRoute('settings/general/extra/deep')).toBeNull();
  });

  it('returns null for unknown sections', () => {
    expect(parseSettingsRoute('#/settings/nope')).toBeNull();
    expect(parseSettingsRoute('#/settings/hub-extra')).toBeNull();
  });

  it('redirects the legacy ai route to advanced', () => {
    expect(parseSettingsRoute('#/settings/ai')).toEqual({ kind: 'advanced' });
    expect(parseSettingsRoute('#/settings/ai/jina-key')).toEqual({
      kind: 'advanced',
      focusId: 'jina-key',
    });
  });
});

describe('settingsHash', () => {
  it('builds hub and section hashes', () => {
    expect(settingsHash('hub')).toBe('#/settings/hub');
    expect(settingsHash('indexing')).toBe('#/settings/indexing');
  });

  it('appends an encoded focusId', () => {
    expect(settingsHash('visual', 'GPU row')).toBe('#/settings/visual/GPU%20row');
    expect(settingsHash('folders', 'add-folder')).toBe('#/settings/folders/add-folder');
  });

  it('omits empty focusIds', () => {
    expect(settingsHash('general', '')).toBe('#/settings/general');
    expect(settingsHash('general', undefined)).toBe('#/settings/general');
  });

  it('round-trips with parseSettingsRoute', () => {
    for (const [kind, hash] of Object.entries(TITLES)) {
      expect(settingsHash(kind as never)).toBe(hash);
      expect(parseSettingsRoute(hash)).toEqual({ kind });
    }
    expect(parseSettingsRoute(settingsHash('visual', 'GPU row'))).toEqual({
      kind: 'visual',
      focusId: 'GPU row',
    });
  });
});

describe('currentSettingsKind', () => {
  beforeEach(() => {
    clearTauriInternals();
    resetHash('');
    windowApiMock.getCurrentWindow.mockReset();
  });

  it('prefers the location hash', () => {
    resetHash('#/settings/meaning');
    expect(currentSettingsKind()).toBe('meaning');
  });

  it('returns null outside Tauri when the hash is unhelpful', () => {
    resetHash('#/other');
    expect(currentSettingsKind()).toBeNull();
  });

  it('maps the hub label to the hub section', () => {
    stubTauriInternals();
    resetHash('#/other');
    windowApiMock.getCurrentWindow.mockReturnValue({ label: 'settings' } as never);
    expect(currentSettingsKind()).toBe('hub');
  });

  it('maps settings-<section> labels to sections', () => {
    stubTauriInternals();
    resetHash('#/other');
    windowApiMock.getCurrentWindow.mockReturnValue({ label: 'settings-indexing' } as never);
    expect(currentSettingsKind()).toBe('indexing');
  });

  it('returns null for main or unknown labels', () => {
    stubTauriInternals();
    resetHash('#/other');
    windowApiMock.getCurrentWindow.mockReturnValue({ label: 'main' } as never);
    expect(currentSettingsKind()).toBeNull();
    windowApiMock.getCurrentWindow.mockReturnValue({ label: 'settings-nope' } as never);
    expect(currentSettingsKind()).toBeNull();
  });

  it('returns null when the label lookup throws', () => {
    stubTauriInternals();
    resetHash('#/other');
    windowApiMock.getCurrentWindow.mockImplementation(() => {
      throw new Error('not in tauri');
    });
    expect(currentSettingsKind()).toBeNull();
  });
});

describe('openSettingsWindow', () => {
  beforeEach(() => {
    clearTauriInternals();
    resetHash('');
    webviewWindowMock.registry.length = 0;
    webviewWindowMock.getAllWebviewWindows.mockReset();
    // The real API lists the window shortly after it is constructed; the
    // registry mirrors that so "the window exists" is a real fact in tests.
    webviewWindowMock.getAllWebviewWindows.mockImplementation(async () =>
      webviewWindowMock.registry.slice(),
    );
    webviewWindowMock.WebviewWindow.mockReset();
    windowApiMock.getCurrentWindow.mockReset();
    windowApiMock.getCurrentWindow.mockReturnValue({
      label: 'main',
      setTitle: vi.fn().mockResolvedValue(undefined),
    } as never);
    webviewWindowMock.WebviewWindow.mockImplementation(function (
      this: { label: string; options: unknown },
      label: string,
      options?: unknown,
    ) {
      this.label = label;
      this.options = options;
      webviewWindowMock.registry.push({
        label,
        setFocus: vi.fn().mockResolvedValue(undefined),
        unminimize: vi.fn().mockResolvedValue(undefined),
        show: vi.fn().mockResolvedValue(undefined),
        setTitle: vi.fn().mockResolvedValue(undefined),
      });
    });
  });

  it('navigates in-page when outside Tauri', async () => {
    await openSettingsWindow('general', { focusId: 'shortcut' });
    expect(parseSettingsRoute(window.location.hash)).toEqual({
      kind: 'general',
      focusId: 'shortcut',
    });
    await openSettingsWindow('hub');
    expect(parseSettingsRoute(window.location.hash)).toEqual({ kind: 'hub' });
    expect(webviewWindowMock.WebviewWindow).not.toHaveBeenCalled();
  });

  it('creates the single settings window with hub dimensions', async () => {
    stubTauriInternals();
    await openSettingsWindow('hub');
    expect(webviewWindowMock.WebviewWindow).toHaveBeenCalledTimes(1);
    expect(webviewWindowMock.WebviewWindow).toHaveBeenCalledWith(
      'settings',
      expect.objectContaining({
        url: 'index.html#/settings/hub',
        width: 1000,
        height: 860,
        minWidth: 680,
        minHeight: 520,
        center: true,
        title: 'SnapFind Settings',
      }),
    );
  });

  it('opens a section in that same window instead of a second one', async () => {
    stubTauriInternals();
    await openSettingsWindow('visual', { focusId: 'gpu' });
    // Same label for every section: one window, routed by hash.
    expect(webviewWindowMock.WebviewWindow).toHaveBeenCalledTimes(1);
    expect(webviewWindowMock.WebviewWindow).toHaveBeenCalledWith(
      'settings',
      expect.objectContaining({
        url: 'index.html#/settings/visual/gpu',
        width: 920,
        height: 760,
        minWidth: 680,
        minHeight: 520,
        center: true,
        title: 'SnapFind Settings - Visual search',
      }),
    );
  });

  it('switches section in place when already inside the settings window', async () => {
    stubTauriInternals();
    const setTitle = vi.fn().mockResolvedValue(undefined);
    windowApiMock.getCurrentWindow.mockReturnValue({ label: 'settings', setTitle } as never);
    webviewWindowMock.getAllWebviewWindows.mockResolvedValue([]);

    await openSettingsWindow('advanced');

    expect(parseSettingsRoute(window.location.hash)).toEqual({ kind: 'advanced' });
    expect(setTitle).toHaveBeenCalledWith('SnapFind Settings - Advanced');
    expect(webviewWindowMock.WebviewWindow).not.toHaveBeenCalled();
  });

  it('treats legacy settings-<section> labels as the settings window', async () => {
    stubTauriInternals();
    windowApiMock.getCurrentWindow.mockReturnValue({
      label: 'settings-indexing',
      setTitle: vi.fn().mockResolvedValue(undefined),
    } as never);
    webviewWindowMock.getAllWebviewWindows.mockResolvedValue([]);

    await openSettingsWindow('general');

    expect(parseSettingsRoute(window.location.hash)).toEqual({ kind: 'general' });
    expect(webviewWindowMock.WebviewWindow).not.toHaveBeenCalled();
  });

  it('focuses, unminimizes and re-targets an existing settings window', async () => {
    stubTauriInternals();
    const setFocus = vi.fn().mockResolvedValue(undefined);
    const unminimize = vi.fn().mockResolvedValue(undefined);
    const show = vi.fn().mockResolvedValue(undefined);
    const setTitle = vi.fn().mockResolvedValue(undefined);
    webviewWindowMock.getAllWebviewWindows.mockResolvedValue([
      { label: 'settings', setFocus, unminimize, show, setTitle },
    ] as never);
    await openSettingsWindow('folders');
    expect(setFocus).toHaveBeenCalled();
    expect(unminimize).toHaveBeenCalled();
    expect(show).toHaveBeenCalled();
    expect(setTitle).toHaveBeenCalledWith('SnapFind Settings - Folders');
    expect(webviewWindowMock.WebviewWindow).not.toHaveBeenCalled();
  });

  it('never opens a second settings window for concurrent requests', async () => {
    stubTauriInternals();
    // Two clicks in quick succession: the second must reuse the window the
    // first one is still creating, not start a parallel creation.
    await Promise.all([openSettingsWindow('hub'), openSettingsWindow('general')]);
    expect(webviewWindowMock.WebviewWindow).toHaveBeenCalledTimes(1);
    expect(webviewWindowMock.registry).toHaveLength(1);
  });

  it('reuses a window that appeared while the first one was being created', async () => {
    stubTauriInternals();
    let listed = 0;
    webviewWindowMock.getAllWebviewWindows.mockImplementation(async () => {
      listed += 1;
      // The window only shows up in the list on the second poll.
      return listed === 1
        ? []
        : [
            {
              label: 'settings',
              setFocus: vi.fn().mockResolvedValue(undefined),
              unminimize: vi.fn().mockResolvedValue(undefined),
              show: vi.fn().mockResolvedValue(undefined),
              setTitle: vi.fn().mockResolvedValue(undefined),
            },
          ];
    });
    await openSettingsWindow('hub');
    expect(webviewWindowMock.WebviewWindow).toHaveBeenCalledTimes(1);
  });

  it('degrades to in-page routing only inside a settings window', async () => {
    stubTauriInternals();
    windowApiMock.getCurrentWindow.mockReturnValue({
      label: 'settings',
      setTitle: vi.fn().mockImplementation(() => {
        throw new Error('permission denied');
      }),
    } as never);
    // The in-place branch never consults the window list, so navigation still
    // happens even when the title permission is missing.
    webviewWindowMock.getAllWebviewWindows.mockRejectedValue(new Error('permission denied'));
    await openSettingsWindow('about');
    expect(parseSettingsRoute(window.location.hash)).toEqual({ kind: 'about' });
  });

  it('never puts a settings hash on the library window when the API fails', async () => {
    stubTauriInternals();
    webviewWindowMock.getAllWebviewWindows.mockRejectedValue(new Error('permission denied'));
    await openSettingsWindow('about');
    // A settings hash on `main` would boot the library window into the
    // settings SPA after a reload.
    expect(parseSettingsRoute(window.location.hash)).toBeNull();
  });
});

describe('openExternal', () => {
  beforeEach(() => {
    clearTauriInternals();
  });

  it('falls back to window.open outside Tauri', async () => {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
    await openExternal('https://example.com/licence');
    expect(openSpy).toHaveBeenCalledWith(
      'https://example.com/licence',
      '_blank',
      'noopener,noreferrer',
    );
    openSpy.mockRestore();
  });
});
