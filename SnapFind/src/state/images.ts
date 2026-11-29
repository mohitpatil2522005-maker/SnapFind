//! Library state: indexed images + import progress + paged loading
//! (Legend-State).

import { observable } from '@legendapp/state';
import * as commands from '@/tauri/commands';
import { toAppError } from '@/lib/errors';
import { forgetThumbnail } from '@/lib/thumbnail-cache';
import type { ImageRecord, ImportReport, IndexProgress } from '@/lib/db/types';

/** Thumbnails are cheap to request but each page mounts its own fetches. */
export const LIBRARY_PAGE_SIZE = 100;

interface ImagesState {
  items: ImageRecord[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  error: string | null;
  importProgress: IndexProgress | null;
  importing: boolean;
  /** Result of the last finished import, shown until dismissed. */
  lastReport: ImportReport | null;
}

export const images$ = observable<ImagesState>({
  items: [],
  loading: false,
  loadingMore: false,
  hasMore: false,
  error: null,
  importProgress: null,
  importing: false,
  lastReport: null,
});

function appendUnique(current: ImageRecord[], incoming: ImageRecord[]): ImageRecord[] {
  const seen = new Set(current.map((image) => image.id));
  return [...current, ...incoming.filter((image) => !seen.has(image.id))];
}

/** Load the first page (or reload from the top). */
export async function loadImages(limit = LIBRARY_PAGE_SIZE, offset = 0): Promise<void> {
  images$.loading.set(true);
  images$.error.set(null);
  try {
    const items = await commands.listImages(limit, offset);
    images$.items.set(items);
    images$.hasMore.set(items.length === limit);
  } catch (err) {
    images$.error.set(toAppError(err).userMessage);
  } finally {
    images$.loading.set(false);
  }
}

/** Append the next page of the gallery (grid pagination). */
export async function loadMoreImages(): Promise<void> {
  if (images$.loading.get() || images$.loadingMore.get() || !images$.hasMore.get()) return;
  images$.loadingMore.set(true);
  images$.error.set(null);
  try {
    const offset = images$.items.get().length;
    const items = await commands.listImages(LIBRARY_PAGE_SIZE, offset);
    images$.items.set((current) => appendUnique(current, items));
    images$.hasMore.set(items.length === LIBRARY_PAGE_SIZE);
  } catch (err) {
    images$.error.set(toAppError(err).userMessage);
  } finally {
    images$.loadingMore.set(false);
  }
}

export function setImportProgress(progress: IndexProgress | null): void {
  images$.importProgress.set(progress);
}

/** Surface a library-level message (dialog failures, import errors). */
export function setLibraryError(message: string | null): void {
  images$.error.set(message);
}

/** Hide the "import finished" summary. */
export function clearImportReport(): void {
  images$.lastReport.set(null);
}

/** Import all images under a folder (path comes from the native dialog). */
export async function importFromFolder(path: string): Promise<ImportReport> {
  images$.importing.set(true);
  images$.error.set(null);
  images$.lastReport.set(null);
  try {
    const report = await commands.importFolder(path);
    // The report is what tells the user the import actually ran: a folder of
    // already-indexed photos adds nothing visible, and a silent no-op looks
    // exactly like a broken button.
    images$.lastReport.set(report);
    await loadImages();
    return report;
  } catch (err) {
    // A failed import can still have indexed hundreds of images before it
    // stopped. Reload so the library shows what actually landed instead of an
    // empty grid next to the error banner.
    await loadImages();
    images$.error.set(toAppError(err).userMessage);
    throw err;
  } finally {
    images$.importing.set(false);
    images$.importProgress.set(null);
  }
}

/**
 * Add the photos the user picked ("upload"). The files are indexed in place,
 * so the original stays exactly where it is on disk.
 */
export async function importFromFiles(
  paths: string[],
  folder?: string | null,
): Promise<ImportReport> {
  if (paths.length === 0) {
    return { added: 0, duplicates: 0, skipped: 0, errors: [] };
  }
  images$.importing.set(true);
  images$.error.set(null);
  images$.lastReport.set(null);
  try {
    const report = await commands.importFiles(paths, folder);
    images$.lastReport.set(report);
    await loadImages();
    return report;
  } catch (err) {
    await loadImages();
    images$.error.set(toAppError(err).userMessage);
    throw err;
  } finally {
    images$.importing.set(false);
    images$.importProgress.set(null);
  }
}

export async function removeImage(id: string): Promise<void> {
  try {
    await commands.deleteImage(id);
    images$.items.set((items) => items.filter((img) => img.id !== id));
    // Do not keep a deleted photo's thumbnail in memory.
    forgetThumbnail(id);
  } catch (err) {
    images$.error.set(toAppError(err).userMessage);
  }
}
