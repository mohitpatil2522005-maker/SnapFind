//! Android folder sheet: lists persisted SAF folders and their actions.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const listAndroidFolders = vi.fn();
const removeLibraryFolder = vi.fn();
const forgetAndroidFolder = vi.fn();
const rescanAndroidFolder = vi.fn();

vi.mock('@/tauri/commands', () => ({
  listAndroidFolders: (...a: unknown[]) => listAndroidFolders(...a),
  removeLibraryFolder: (...a: unknown[]) => removeLibraryFolder(...a),
  forgetAndroidFolder: (...a: unknown[]) => forgetAndroidFolder(...a),
  rescanAndroidFolder: (...a: unknown[]) => rescanAndroidFolder(...a),
}));

import { I18nProvider } from '@/lib/i18n';
import { AndroidFoldersSheet } from './AndroidFoldersSheet';

function renderSheet(onClose: () => void, onChanged?: () => void) {
  return render(
    <I18nProvider locale="en">
      <AndroidFoldersSheet onClose={onClose} onChanged={onChanged} />
    </I18nProvider>,
  );
}

function setAndroid(android: boolean): void {
  Object.defineProperty(navigator, 'userAgent', {
    configurable: true,
    value: android ? 'Mozilla/5.0 (Linux; Android 14)' : 'Mozilla/5.0 (Windows NT 10.0)',
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  setAndroid(true);
  listAndroidFolders.mockResolvedValue([
    {
      uri: 'content://tree/camera',
      name: 'Camera',
      folder: 'Camera',
      count: 12,
    },
  ]);
  removeLibraryFolder.mockResolvedValue({ removed: 12, filesDeleted: 12, thumbnailsDeleted: 12 });
  forgetAndroidFolder.mockResolvedValue(undefined);
  rescanAndroidFolder.mockResolvedValue({ added: 1, duplicates: 0, skipped: 0, errors: [] });
});

describe('AndroidFoldersSheet', () => {
  it('is hidden outside Android', () => {
    setAndroid(false);
    renderSheet(vi.fn());
    expect(screen.queryByTestId('android-folders-sheet')).toBeNull();
  });

  it('lists folders with counts', async () => {
    renderSheet(vi.fn());
    expect(await screen.findByText('Camera')).toBeTruthy();
    expect(screen.getByText('12 photos')).toBeTruthy();
  });

  it('rescans using the stored staging folder, not the display name', async () => {
    const onChanged = vi.fn();
    renderSheet(vi.fn(), onChanged);
    fireEvent.click(await screen.findByRole('button', { name: 'Rescan' }));
    await waitFor(() => {
      expect(rescanAndroidFolder).toHaveBeenCalledWith('content://tree/camera', 'Camera');
    });
    expect(onChanged).toHaveBeenCalled();
  });

  it('removes a folder, forgets it and refreshes', async () => {
    const onChanged = vi.fn();
    renderSheet(vi.fn(), onChanged);
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() => {
      expect(removeLibraryFolder).toHaveBeenCalledWith('Camera', 'content://tree/camera');
    });
    expect(forgetAndroidFolder).toHaveBeenCalledWith('Camera');
    expect(onChanged).toHaveBeenCalled();
  });
});
