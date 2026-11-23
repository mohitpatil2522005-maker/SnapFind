//! In-memory image caches shared by every grid/list and by the face crops.
//!
//! The library grid, search results, group panel and People view all ask the
//! backend for the same 256 px data URL. Without a cache each mount re-sends the
//! base64 image over IPC (tens of kilobytes per tile, hundreds of tiles per
//! scroll page) and re-decodes it — the main reason scrolling a big library felt
//! heavy. One entry per image, bounded LRU, null results are not kept (a
//! thumbnail that failed once may exist after the next import).

import { getFaceScanSource, getThumbnail } from '@/tauri/commands';

/** ~400 × 30 KB ≈ 12 MB of data URLs; well under a scroll page of 4K photos. */
const CACHE_LIMIT = 400;

const cache = new Map<string, Promise<string | null>>();

/**
 * Thumbnail data URL for one image, from the cache when possible.
 *
 * Never rejects: a failed read resolves to `null` (the tile shows its
 * placeholder) and the entry is dropped so a later mount can retry.
 */
export function loadThumbnail(id: string): Promise<string | null> {
  const cached = cache.get(id);
  if (cached) {
    // Refresh recency: Map keeps insertion order, so re-insert for LRU.
    cache.delete(id);
    cache.set(id, cached);
    return cached;
  }

  const pending = getThumbnail(id)
    .catch(() => null)
    .then((url) => {
      if (url === null) cache.delete(id);
      return url;
    });
  cache.set(id, pending);
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  return pending;
}

/** Drop one image (deleted, re-imported, new thumbnail generated). */
export function forgetThumbnail(id: string): void {
  cache.delete(id);
}

/** Drop everything (the backend thumbnail cache was cleared). */
export function clearThumbnailMemoryCache(): void {
  cache.clear();
  faceSourceCache.clear();
}

/**
 * Bounded cache for the downscaled photo a face crop is drawn from.
 *
 * `FaceThumb` used to call `getImageDataUrl`, i.e. the untouched original: a
 * People page with twenty people held twenty full-resolution JPEG/PNG data URLs
 * in memory (hundreds of megabytes) to paint 96 px avatars. The ≤1024 px scan
 * source is plenty for a crop, and it is shared per photo.
 */
const FACE_SOURCE_LIMIT = 48;

const faceSourceCache = new Map<string, Promise<string | null>>();

/** Downscaled (≤1024 px) photo for face crops, cached per image. */
export function loadFaceSource(id: string): Promise<string | null> {
  const cached = faceSourceCache.get(id);
  if (cached) {
    faceSourceCache.delete(id);
    faceSourceCache.set(id, cached);
    return cached;
  }
  const pending = getFaceScanSource(id)
    .catch(() => null)
    .then((url) => {
      if (url === null) faceSourceCache.delete(id);
      return url;
    });
  faceSourceCache.set(id, pending);
  while (faceSourceCache.size > FACE_SOURCE_LIMIT) {
    const oldest = faceSourceCache.keys().next().value;
    if (oldest === undefined) break;
    faceSourceCache.delete(oldest);
  }
  return pending;
}
