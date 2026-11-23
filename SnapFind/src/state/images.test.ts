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

import { LIBRARY_PAGE_SIZE, images$, importFromFiles, loadImages, loadMoreImages } from './images';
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

    expect(importFiles).toHaveBeenCalledWith(['/photos/one.png', '/photos/two.png']);
    expect(report.added).toBe(2);
    expect(images$.items.get()).toHaveLength(2);
  });

  it('does nothing when no files were picked', async () => {
    const report = await importFromFiles([]);
    expect(importFiles).not.toHaveBeenCalled();
    expect(report.added).toBe(0);
  });
});
