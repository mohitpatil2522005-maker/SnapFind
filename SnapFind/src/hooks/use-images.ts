//! `useImages` — reactive library access + import/delete actions.

import { useCallback } from 'react';
import { useSelector } from '@legendapp/state/react';
import {
  images$,
  importFromFolder,
  loadImages,
  removeImage,
  setImportProgress,
} from '@/state/images';
import type { ImageRecord, ImportReport, IndexProgress } from '@/lib/db/types';

export interface UseImages {
  items: ImageRecord[];
  loading: boolean;
  importing: boolean;
  error: string | null;
  importProgress: IndexProgress | null;
  refresh: () => Promise<void>;
  importFolder: (path: string) => Promise<ImportReport>;
  deleteImage: (id: string) => Promise<void>;
  onImportProgress: (progress: IndexProgress | null) => void;
}

export function useImages(): UseImages {
  const items = useSelector(() => images$.items.get());
  const loading = useSelector(() => images$.loading.get());
  const importing = useSelector(() => images$.importing.get());
  const error = useSelector(() => images$.error.get());
  const importProgress = useSelector(() => images$.importProgress.get());

  const refresh = useCallback(() => loadImages(), []);
  const importFolder = useCallback((path: string) => importFromFolder(path), []);
  const deleteImage = useCallback((id: string) => removeImage(id), []);
  const onImportProgress = useCallback(
    (progress: IndexProgress | null) => setImportProgress(progress),
    [],
  );

  return {
    items,
    loading,
    importing,
    error,
    importProgress,
    refresh,
    importFolder,
    deleteImage,
    onImportProgress,
  };
}
