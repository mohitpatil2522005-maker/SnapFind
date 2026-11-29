import { beforeEach, describe, expect, it, vi } from 'vitest';

const listImages = vi.fn();
const importFiles = vi.fn();
const importFolder = vi.fn();
const deleteImage = vi.fn();

vi.mock('@/tauri/commands', () => ({
  listImages: (...args: unknown[]) => listImages(...args),
  importFiles: (...args: unknown[]) => importFiles(...args),
  importFolder: (...args: unknown[]) => importFolder(...args),
  deleteImage: (...args: unknown[]) => deleteImage(...args),
}));

import {
  LIBRARY_PAGE_SIZE,
  clearImportReport,
  images$,
  importFromFiles,
  importFromFolder,
  loadImages,
  loadMoreImages,
} from './images';
import type { ImageRecord } from '@/lib/db/types';

function image(id: string): ImageRecord {
  return {
    id,
    deviceId: 'dev',
    fileHash: `hash-${id}`,
    filePath: `/photos/${id}.png`,
    thumbnailPath: null,
    width: 10,
    height: 10,
    mimeType: 'image/png',
    fileSize: 1,
    createdAt: 1,
    modifiedAt: 1,
    importedAt: 1,
    source: 'import',
    folder: null,
    metadata: null,
    isDeleted: false,
    deletedAt: null,
  };
}

function page(count: number, prefix: string): ImageRecord[] {
  return Array.from({ length: count }, (_, index) => image(`${prefix}${index}`));
}

describe('library pagination and upload', () => {
  beforeEach(() => {
    listImages.mockReset();
    importFiles.mockReset();
    images$.items.set([]);
    images$.hasMore.set(false);
    window.localStorage.clear();
  });

  it('marks more pages when the first page is full', async () => {
    listImages.mockResolvedValue(page(LIBRARY_PAGE_SIZE, 'a'));
    await loadImages();

    expect(images$.items.get()).toHaveLength(LIBRARY_PAGE_SIZE);
    expect(images$.hasMore.get()).toBe(true);
  });

  it('stops paging when a page is short', async () => {
    listImages.mockResolvedValue(page(3, 'a'));
    await loadImages();

    expect(images$.hasMore.get()).toBe(false);
  });

  it('appends the next page without duplicating rows', async () => {
    listImages
      .mockResolvedValueOnce(page(2, 'a'))
      .mockResolvedValueOnce([image('a1'), image('b0')]);
    await loadImages(2, 0);
    await loadMoreImages();

    expect(images$.items.get().map((item) => item.id)).toEqual(['a0', 'a1', 'b0']);
    expect(listImages).toHaveBeenLastCalledWith(LIBRARY_PAGE_SIZE, 2);
  });

  it('does not page when there is nothing more to load', async () => {
    listImages.mockResolvedValueOnce(page(1, 'a'));
    await loadImages();
    await loadMoreImages();

    expect(listImages).toHaveBeenCalledTimes(1);
  });

  it('uploads picked files by indexing them in place', async () => {
    importFiles.mockResolvedValue({ added: 2, duplicates: 0, skipped: 0, errors: [] });
    listImages.mockResolvedValue(page(2, 'up'));

    const report = await importFromFiles(['/photos/one.png', '/photos/two.png']);

    expect(importFiles).toHaveBeenCalledWith(['/photos/one.png', '/photos/two.png'], undefined);
    expect(report.added).toBe(2);
    expect(images$.items.get()).toHaveLength(2);
  });

  it('does nothing when no files were picked', async () => {
    const report = await importFromFiles([]);
    expect(importFiles).not.toHaveBeenCalled();
    expect(report.added).toBe(0);
  });
});

describe('import feedback', () => {
  beforeEach(() => {
    listImages.mockReset();
    importFiles.mockReset();
    importFolder.mockReset();
    listImages.mockResolvedValue([]);
    images$.importing.set(false);
    images$.importProgress.set(null);
    images$.lastReport.set(null);
    images$.error.set(null);
  });

  it('keeps the report of a finished folder import for the status strip', async () => {
    const report = { added: 3, duplicates: 1, skipped: 0, errors: [] };
    importFolder.mockResolvedValue(report);

    const result = await importFromFolder('/photos');

    expect(importFolder).toHaveBeenCalledWith('/photos');
    expect(result).toEqual(report);
    expect(images$.lastReport.get()).toEqual(report);
    expect(images$.importing.get()).toBe(false);
    expect(images$.importProgress.get()).toBeNull();
  });

  it('reports a failed folder import instead of failing silently', async () => {
    importFolder.mockRejectedValue(new Error('not a directory'));

    await expect(importFromFolder('/nope')).rejects.toThrow('not a directory');

    expect(images$.error.get()).toBeTruthy();
    expect(images$.importing.get()).toBe(false);
    expect(images$.lastReport.get()).toBeNull();
  });

  it('reloads the library after a failed import so indexed photos show up', async () => {
    // A folder import can index hundreds of images and then fail. The library
    // must not stay empty next to the error banner.
    importFolder.mockRejectedValue(new Error('This image could not be processed.'));
    listImages.mockResolvedValue(page(4, 'kept'));

    await expect(importFromFolder('/photos')).rejects.toThrow();

    expect(listImages).toHaveBeenCalled();
    expect(images$.items.get()).toHaveLength(4);
    expect(images$.error.get()).toBeTruthy();
  });

  it('clears the summary when dismissed', async () => {
    importFolder.mockResolvedValue({ added: 1, duplicates: 0, skipped: 0, errors: [] });
    await importFromFolder('/photos');
    expect(images$.lastReport.get()).not.toBeNull();

    clearImportReport();
    expect(images$.lastReport.get()).toBeNull();
  });
});
