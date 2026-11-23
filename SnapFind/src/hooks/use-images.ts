//! `useImages` — reactive library access + import/delete/pagination actions.

import { useCallback } from 'react';
import { useSelector } from '@legendapp/state/react';
import {
  images$,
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
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  importFolder: (path: string) => Promise<ImportReport>;
  /** Add photos picked from disk ("upload"); originals stay in place. */
  importFiles: (paths: string[]) => Promise<ImportReport>;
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

  const refresh = useCallback(() => loadImages(), []);
  const loadMore = useCallback(() => loadMoreImages(), []);
  const importFolder = useCallback((path: string) => importFromFolder(path), []);
  const importFiles = useCallback((paths: string[]) => importFromFiles(paths), []);
  const deleteImage = useCallback((id: string) => removeImage(id), []);
  const onImportProgress = useCallback(
    (progress: IndexProgress | null) => setImportProgress(progress),
    [],
  );

  return {
    items,
    loading,
    loadingMore,
    hasMore,
    importing,
    error,
    importProgress,
    refresh,
    loadMore,
    importFolder,
    importFiles,
    deleteImage,
    onImportProgress,
  };
}
