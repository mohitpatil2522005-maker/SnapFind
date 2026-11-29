//! `useImages` — reactive library access + import/delete/pagination actions.

import { useCallback } from 'react';
import { useSelector } from '@legendapp/state/react';
import {
  images$,
  clearImportReport,
  importFromFiles,
  importFromFolder,
  loadImages,
  loadMoreImages,
  removeImage,
  setImportProgress,
} from '@/state/images';
import type { ImageRecord, ImportReport, IndexProgress } from '@/lib/db/types';

export interface UseImages {
  items: ImageRecord[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  importing: boolean;
  error: string | null;
  importProgress: IndexProgress | null;
  /** Result of the last finished import (null when nothing ran yet). */
  lastReport: ImportReport | null;
  clearImportReport: () => void;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  importFolder: (path: string) => Promise<ImportReport>;
  /** Add photos picked from disk ("upload"); originals stay in place. */
  importFiles: (paths: string[], folder?: string) => Promise<ImportReport>;
  deleteImage: (id: string) => Promise<void>;
  onImportProgress: (progress: IndexProgress | null) => void;
}

export function useImages(): UseImages {
  const items = useSelector(() => images$.items.get());
  const loading = useSelector(() => images$.loading.get());
  const loadingMore = useSelector(() => images$.loadingMore.get());
  const hasMore = useSelector(() => images$.hasMore.get());
  const importing = useSelector(() => images$.importing.get());
  const error = useSelector(() => images$.error.get());
  const importProgress = useSelector(() => images$.importProgress.get());
  const lastReport = useSelector(() => images$.lastReport.get());

  const refresh = useCallback(() => loadImages(), []);
  const loadMore = useCallback(() => loadMoreImages(), []);
  const importFolder = useCallback((path: string) => importFromFolder(path), []);
  const importFiles = useCallback(
    (paths: string[], folder?: string) => importFromFiles(paths, folder),
    [],
  );
  const deleteImage = useCallback((id: string) => removeImage(id), []);
  const onImportProgress = useCallback(
    (progress: IndexProgress | null) => setImportProgress(progress),
    [],
  );
  const clearReport = useCallback(() => clearImportReport(), []);

  return {
    items,
    loading,
    loadingMore,
    hasMore,
    importing,
    error,
    importProgress,
    lastReport,
    clearImportReport: clearReport,
    refresh,
    loadMore,
    importFolder,
    importFiles,
    deleteImage,
    onImportProgress,
  };
}
