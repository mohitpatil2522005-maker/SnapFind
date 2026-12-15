//! Settings store reset: "Reset all settings" (Advanced) restores preference
//! defaults without touching folder aliases or identity keys (theme/language).

import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('@/tauri/commands', () => ({
  getSettings: vi.fn(async () => ({})),
  setSetting: vi.fn(async () => undefined),
}));

import { setSetting } from '@/tauri/commands';
import { resetSettingsToDefaults, settings } from './settings';

const setSettingMock = vi.mocked(setSetting);

describe('resetSettingsToDefaults', () => {
  beforeEach(() => {
    setSettingMock.mockClear();
    settings.set((current) => ({
      ...current,
      visual_search_enabled: 'true',
      search_hotkey: 'Ctrl+Shift+X',
      parallel_workers: '2',
      folder_options: '{"C:/Photos":{"name":"photos","includeSubfolders":true}}',
      theme: 'dark',
      language: 'hi',
    }));
  });

  it('restores preference keys to their defaults in store and backend', () => {
    resetSettingsToDefaults();

    expect(settings.visual_search_enabled.get()).toBe('false');
    expect(settings.search_hotkey.get()).toBe('CmdOrCtrl+Shift+F');
    expect(setSettingMock).toHaveBeenCalledWith('visual_search_enabled', 'false');
    expect(setSettingMock).toHaveBeenCalledWith('search_hotkey', 'CmdOrCtrl+Shift+F');
    expect(setSettingMock).toHaveBeenCalledWith('parallel_workers', expect.any(String));
  });

  it('leaves folder aliases, theme and language untouched', () => {
    resetSettingsToDefaults();

    expect(settings.folder_options.get()).toContain('C:/Photos');
    expect(settings.theme.get()).toBe('dark');
    expect(settings.language.get()).toBe('hi');
    expect(setSettingMock).not.toHaveBeenCalledWith('folder_options', expect.anything());
    expect(setSettingMock).not.toHaveBeenCalledWith('theme', expect.anything());
    expect(setSettingMock).not.toHaveBeenCalledWith('language', expect.anything());
  });
});
