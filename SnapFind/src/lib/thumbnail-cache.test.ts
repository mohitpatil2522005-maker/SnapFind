//! Shared thumbnail cache: one IPC read per photo, not one per mounted tile.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const getThumbnail = vi.fn();
const getFaceScanSource = vi.fn();

vi.mock('@/tauri/commands', () => ({
  getThumbnail: (...args: unknown[]) => getThumbnail(...args),
  getFaceScanSource: (...args: unknown[]) => getFaceScanSource(...args),
}));

import {
  clearThumbnailMemoryCache,
  forgetThumbnail,
  loadFaceSource,
  loadThumbnail,
} from '@/lib/thumbnail-cache';

describe('thumbnail cache', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearThumbnailMemoryCache();
    getThumbnail.mockResolvedValue('data:image/jpeg;base64,AAAA');
    getFaceScanSource.mockResolvedValue('data:image/jpeg;base64,SMALL');
  });

  it('reads one photo once however many tiles ask for it', async () => {
    const [a, b] = await Promise.all([loadThumbnail('img-1'), loadThumbnail('img-1')]);

    expect(a).toBe('data:image/jpeg;base64,AAAA');
    expect(b).toBe(a);
    expect(getThumbnail).toHaveBeenCalledTimes(1);

    // Later mounts hit the cache too.
    await loadThumbnail('img-1');
    expect(getThumbnail).toHaveBeenCalledTimes(1);
  });

  it('drops failures so the next mount can retry', async () => {
    getThumbnail.mockRejectedValueOnce(new Error('no backend'));

    expect(await loadThumbnail('img-2')).toBeNull();

    await loadThumbnail('img-2');
    expect(getThumbnail).toHaveBeenCalledTimes(2);
  });

  it('forgets one photo on delete and everything on a cache clear', async () => {
    await loadThumbnail('img-3');
    forgetThumbnail('img-3');
    await loadThumbnail('img-3');
    expect(getThumbnail).toHaveBeenCalledTimes(2);

    clearThumbnailMemoryCache();
    await loadThumbnail('img-3');
    expect(getThumbnail).toHaveBeenCalledTimes(3);
  });

  it('keeps the cache bounded (oldest read evicted first)', async () => {
    for (let index = 0; index < 401; index += 1) {
      await loadThumbnail(`img-${index}`);
    }
    expect(getThumbnail).toHaveBeenCalledTimes(401);

    // The first id was evicted; the most recent one is still cached.
    await loadThumbnail('img-0');
    expect(getThumbnail).toHaveBeenCalledTimes(402);
    await loadThumbnail('img-400');
    expect(getThumbnail).toHaveBeenCalledTimes(402);
  });

  it('shares the downscaled photo between the face crops of one image', async () => {
    // A People page used to hold one full-resolution original per card.
    const [first, second] = await Promise.all([loadFaceSource('img-9'), loadFaceSource('img-9')]);

    expect(first).toBe('data:image/jpeg;base64,SMALL');
    expect(second).toBe(first);
    expect(getFaceScanSource).toHaveBeenCalledTimes(1);
    expect(getThumbnail).not.toHaveBeenCalled();
  });
});
