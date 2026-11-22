import { beforeEach, describe, expect, it, vi } from 'vitest';

const windowApiMock = vi.hoisted(() => ({
  getCurrentWindow: vi.fn(),
}));

const webviewWindowMock = vi.hoisted(() => ({
  WebviewWindow: vi.fn(),
  getAllWebviewWindows: vi.fn(),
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
  history.replaceState({}, '', hash);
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
    webviewWindowMock.getAllWebviewWindows.mockReset();
    webviewWindowMock.WebviewWindow.mockReset();
    webviewWindowMock.WebviewWindow.mockImplementation(function (
      this: { label: string; options: unknown },
      label: string,
      options?: unknown,
    ) {
      this.label = label;
      this.options = options;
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

  it('creates a hub window with hub dimensions', async () => {
    stubTauriInternals();
    webviewWindowMock.getAllWebviewWindows.mockResolvedValue([]);
    await openSettingsWindow('hub');
    expect(webviewWindowMock.WebviewWindow).toHaveBeenCalledWith(
      'settings',
      expect.objectContaining({
        url: 'index.html#/settings/hub',
        width: 1000,
        height: 860,
        minWidth: 680,
        minHeight: 520,
        center: true,
      }),
    );
  });

  it('creates a section window with section dimensions and title', async () => {
    stubTauriInternals();
    webviewWindowMock.getAllWebviewWindows.mockResolvedValue([]);
    await openSettingsWindow('visual', { focusId: 'gpu' });
    expect(webviewWindowMock.WebviewWindow).toHaveBeenCalledWith(
      'settings-visual',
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

  it('focuses and unminimizes an existing window', async () => {
    stubTauriInternals();
    const setFocus = vi.fn().mockResolvedValue(undefined);
    const unminimize = vi.fn().mockResolvedValue(undefined);
    webviewWindowMock.getAllWebviewWindows.mockResolvedValue([
      { label: 'settings-general', setFocus, unminimize },
    ] as never);
    await openSettingsWindow('general');
    expect(setFocus).toHaveBeenCalled();
    expect(unminimize).toHaveBeenCalled();
    expect(webviewWindowMock.WebviewWindow).not.toHaveBeenCalled();
  });

  it('degrades to in-page navigation when the window API fails', async () => {
    stubTauriInternals();
    webviewWindowMock.getAllWebviewWindows.mockRejectedValue(new Error('permission denied'));
    await openSettingsWindow('about');
    expect(parseSettingsRoute(window.location.hash)).toEqual({ kind: 'about' });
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
