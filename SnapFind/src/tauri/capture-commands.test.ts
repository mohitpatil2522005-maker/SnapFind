import { describe, expect, it, vi, beforeEach } from 'vitest';

const invoke = vi.fn();

vi.mock('@tauri-apps/api/core', () => ({
  invoke: (...args: unknown[]) => invoke(...args),
}));

import {
  getCaptureSettings,
  captureScreenNow,
  saveCapturedScreenshot,
  applyFilenameSuggestion,
  addWatchedFolder,
} from './commands';

describe('capture tauri command wrappers', () => {
  beforeEach(() => {
    invoke.mockReset();
    invoke.mockResolvedValue(undefined);
  });

  it('getCaptureSettings expects snake_case command name', async () => {
    await getCaptureSettings();
    expect(invoke).toHaveBeenCalledWith('get_capture_settings');
  });

  it('captureScreenNow expects snake_case command name', async () => {
    await captureScreenNow();
    expect(invoke).toHaveBeenCalledWith('capture_screen_now');
  });

  it('saveCapturedScreenshot passes id and name', async () => {
    await saveCapturedScreenshot('id1', 'my-shot');
    expect(invoke).toHaveBeenCalledWith('save_captured_screenshot', {
      id: 'id1',
      name: 'my-shot',
    });
  });

  it('applyFilenameSuggestion passes id and name', async () => {
    await applyFilenameSuggestion('id1', 'nm');
    expect(invoke).toHaveBeenCalledWith('apply_filename_suggestion', {
      id: 'id1',
      name: 'nm',
    });
  });

  it('addWatchedFolder passes the path', async () => {
    await addWatchedFolder('/p');
    expect(invoke).toHaveBeenCalledWith('add_watched_folder', { path: '/p' });
  });
});
