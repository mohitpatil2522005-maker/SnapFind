//! Android folder import: SAF folder pick + copy into app-private storage.

import { describe, expect, it, vi, beforeEach } from 'vitest';

const pickAndroidFolderMock = vi.fn();
const importAndroidFolderMock = vi.fn();
const androidFreeSpaceMock = vi.fn();
const openMock = vi.fn();
const readFileMock = vi.fn();
const writeFileMock = vi.fn();
const mkdirMock = vi.fn();

vi.mock('@/tauri/commands', () => ({
  pickAndroidFolder: (...a: unknown[]) => pickAndroidFolderMock(...a),
  importAndroidFolder: (...a: unknown[]) => importAndroidFolderMock(...a),
  androidFreeSpace: (...a: unknown[]) => androidFreeSpaceMock(...a),
}));
vi.mock('@tauri-apps/plugin-dialog', () => ({ open: (...a: unknown[]) => openMock(...a) }));
vi.mock('@tauri-apps/plugin-fs', () => ({
  readFile: (...a: unknown[]) => readFileMock(...a),
  writeFile: (...a: unknown[]) => writeFileMock(...a),
  mkdir: (...a: unknown[]) => mkdirMock(...a),
  BaseDirectory: { AppData: 0 },
}));
vi.mock('@tauri-apps/api/path', () => ({
  appDataDir: vi.fn(async () => '/data/app'),
  join: vi.fn(async (a: string, b: string) => `${a.replace(/\/+$/, '')}/${b}`),
}));

import { isAndroid, pickAndCopyAndroidFolder, pickAndCopyAndroidImages } from './android-import';

beforeEach(() => {
  vi.clearAllMocks();
  readFileMock.mockResolvedValue(new Uint8Array([1, 2, 3]));
  writeFileMock.mockResolvedValue(undefined);
  mkdirMock.mockResolvedValue(undefined);
  androidFreeSpaceMock.mockResolvedValue({ availableBytes: 2 * 1024 * 1024 * 1024 });
});

describe('pickAndCopyAndroidFolder', () => {
  it('refuses to copy when free storage is below the safety floor', async () => {
    androidFreeSpaceMock.mockResolvedValue({ availableBytes: 20 * 1024 * 1024 });
    pickAndroidFolderMock.mockResolvedValue({ uri: 'content://tree/1', name: 'Camera' });
    await expect(pickAndCopyAndroidFolder()).rejects.toThrow(/Not enough free storage/);
    expect(importAndroidFolderMock).not.toHaveBeenCalled();
  });

  it('returns cancelled when the user backs out of the folder picker', async () => {
    pickAndroidFolderMock.mockResolvedValue(null);
    expect(await pickAndCopyAndroidFolder()).toEqual({ kind: 'cancelled' });
  });

  it('fails clearly when the picked folder produced no images', async () => {
    pickAndroidFolderMock.mockResolvedValue({ uri: 'content://tree/1', name: 'Camera' });
    importAndroidFolderMock.mockResolvedValue({
      folder: 'Camera',
      paths: [],
      skipped: 0,
      bytes: 0,
      availableBytes: 1024,
    });
    await expect(pickAndCopyAndroidFolder()).rejects.toThrow(/No supported images/);
  });

  it('continues when the platform cannot report free space (0)', async () => {
    androidFreeSpaceMock.mockResolvedValue({ availableBytes: 0 });
    pickAndroidFolderMock.mockResolvedValue({ uri: 'content://tree/1', name: 'Camera' });
    importAndroidFolderMock.mockResolvedValue({
      folder: 'Camera',
      paths: ['/data/app/imports/Camera/a.jpg'],
      skipped: 0,
      bytes: 1,
      availableBytes: 0,
    });

    const result = await pickAndCopyAndroidFolder();
    expect(result.kind).toBe('localCopies');
    expect(importAndroidFolderMock).toHaveBeenCalled();
  });

  it('returns staged local copies with the folder label', async () => {
    pickAndroidFolderMock.mockResolvedValue({ uri: 'content://tree/1', name: 'Camera' });
    importAndroidFolderMock.mockResolvedValue({
      folder: 'Camera',
      paths: ['/data/app/imports/Camera/2026_11_29_1_photo.jpg'],
      skipped: 0,
      bytes: 4123456,
      availableBytes: 940_000_000,
    });

    const result = await pickAndCopyAndroidFolder();

    expect(result).toEqual({
      kind: 'localCopies',
      paths: ['/data/app/imports/Camera/2026_11_29_1_photo.jpg'],
      folder: 'Camera',
      uri: 'content://tree/1',
      name: 'Camera',
      bytes: 4123456,
      skipped: 0,
    });
    expect(importAndroidFolderMock).toHaveBeenCalledWith({
      uri: 'content://tree/1',
      folderName: 'Camera',
      maxDimension: 2048,
      quality: 85,
    });
  });

  it('propagates real picker failures', async () => {
    pickAndroidFolderMock.mockRejectedValue(new Error('plugin crashed'));
    await expect(pickAndCopyAndroidFolder()).rejects.toThrow('plugin crashed');
  });
});

describe('pickAndCopyAndroidImages', () => {
  it('returns no paths when the user cancels the multi-image picker', async () => {
    openMock.mockResolvedValue(null);
    expect(await pickAndCopyAndroidImages()).toEqual([]);
  });

  it('returns one local path per picked image', async () => {
    openMock.mockResolvedValue(['content://media/1/1', 'content://media/2/2']);
    const { appDataDir } = await import('@tauri-apps/api/path');

    (appDataDir as unknown as ReturnType<typeof vi.fn>).mockResolvedValue('/data/app');

    const paths = await pickAndCopyAndroidImages();
    expect(paths).toHaveLength(2);
    expect(paths[0]).toContain('/imports/');
  });
});

describe('isAndroid', () => {
  it('is false when the user agent has no Android token', () => {
    expect(isAndroid()).toBe(false);
  });
});
