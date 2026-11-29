//! Android folder import: SAF `content://` trees vs real filesystem paths.

import { describe, expect, it, vi, beforeEach } from 'vitest';

const openMock = vi.fn();
const readDirMock = vi.fn();
const readFileMock = vi.fn();
const writeFileMock = vi.fn();
const mkdirMock = vi.fn();

vi.mock('@tauri-apps/plugin-dialog', () => ({ open: (...a: unknown[]) => openMock(...a) }));
vi.mock('@tauri-apps/plugin-fs', () => ({
  readFile: (...a: unknown[]) => readFileMock(...a),
  writeFile: (...a: unknown[]) => writeFileMock(...a),
  mkdir: (...a: unknown[]) => mkdirMock(...a),
  readDir: (...a: unknown[]) => readDirMock(...a),
  BaseDirectory: { AppData: 0 },
}));
vi.mock('@tauri-apps/api/path', () => ({
  appDataDir: async () => '/data/app',
  join: async (a: string, b: string) => `${a.replace(/\/+$/, '')}/${b}`,
}));

import { pickAndCopyAndroidFolder } from './android-import';

beforeEach(() => {
  vi.clearAllMocks();
  readFileMock.mockResolvedValue(new Uint8Array([1, 2, 3]));
  writeFileMock.mockResolvedValue(undefined);
  mkdirMock.mockResolvedValue(undefined);
});

describe('pickAndCopyAndroidFolder', () => {
  it('returns null when the user cancels', async () => {
    openMock.mockResolvedValue(null);
    expect(await pickAndCopyAndroidFolder()).toBeNull();
  });

  it('returns null when no folder picker is available', async () => {
    openMock.mockRejectedValue(new Error('FolderPickerNotImplemented'));
    expect(await pickAndCopyAndroidFolder()).toBeNull();
  });

  it('returns a real filesystem path for non-content:// picks', async () => {
    openMock.mockResolvedValue('file:///storage/emulated/0/DCIM');
    expect(await pickAndCopyAndroidFolder()).toEqual({
      kind: 'path',
      path: '/storage/emulated/0/DCIM',
    });
  });

  it('passes a plain absolute path straight through', async () => {
    openMock.mockResolvedValue('/storage/emulated/0/Pictures');
    expect(await pickAndCopyAndroidFolder()).toEqual({
      kind: 'path',
      path: '/storage/emulated/0/Pictures',
    });
  });

  it('copies supported images out of a content:// tree recursively', async () => {
    openMock.mockResolvedValue('content://com.android.providers/tree/primary');
    readDirMock.mockImplementation(async (uri: string) => {
      if (uri === 'content://com.android.providers/tree/primary') {
        return [
          { name: 'a.jpg', isFile: true, isDirectory: false, isSymlink: false },
          { name: 'notes.txt', isFile: true, isDirectory: false, isSymlink: false },
          { name: 'sub', isFile: false, isDirectory: true, isSymlink: false },
        ];
      }
      if (uri.endsWith('/sub')) {
        return [{ name: 'b.PNG', isFile: true, isDirectory: false, isSymlink: false }];
      }
      return [];
    });

    const result = await pickAndCopyAndroidFolder();

    expect(result?.kind).toBe('localCopies');
    if (result?.kind !== 'localCopies') throw new Error('unreachable');
    // a.jpg + sub/b.PNG copied; notes.txt skipped.
    expect(result.paths).toHaveLength(2);
    expect(writeFileMock).toHaveBeenCalledTimes(2);
    expect(result.paths.every((p) => p.startsWith('/data/app/imports/'))).toBe(true);
    expect(result.paths.some((p) => p.toLowerCase().endsWith('.png'))).toBe(true);
  });

  it('falls back to null when the content tree cannot be read', async () => {
    openMock.mockResolvedValue('content://com.android.providers/tree/primary');
    readDirMock.mockRejectedValue(new Error('EACCES'));
    expect(await pickAndCopyAndroidFolder()).toBeNull();
  });
});
