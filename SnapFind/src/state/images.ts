//! Library state: indexed images + import progress (Legend-State).

import { observable } from '@legendapp/state';
import * as commands from '@/tauri/commands';
import { toAppError } from '@/lib/errors';
import type { ImageRecord, ImportReport, IndexProgress } from '@/lib/db/types';

interface ImagesState {
  items: ImageRecord[];
  loading: boolean;
  error: string | null;
  importProgress: IndexProgress | null;
  importing: boolean;
}

export const images$ = observable<ImagesState>({
  items: [],
  loading: false,
  error: null,
  importProgress: null,
  importing: false,
});

export async function loadImages(limit = 200, offset = 0): Promise<void> {
  images$.loading.set(true);
  images$.error.set(null);
  try {
    const items = await commands.listImages(limit, offset);
    images$.items.set(items);
  } catch (err) {
    images$.error.set(toAppError(err).userMessage);
  } finally {
    images$.loading.set(false);
  }
}

export function setImportProgress(progress: IndexProgress | null): void {
  images$.importProgress.set(progress);
}

/** Import all images under a folder (path comes from the native dialog). */
export async function importFromFolder(path: string): Promise<ImportReport> {
  images$.importing.set(true);
  images$.error.set(null);
  try {
    const report = await commands.importFolder(path);
    await loadImages();
    return report;
  } catch (err) {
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
  } catch (err) {
    images$.error.set(toAppError(err).userMessage);
  }
}
