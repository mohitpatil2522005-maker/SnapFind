//! Shared read-only data for the settings hub and section windows: watched
//! folders, library/index stats, thumbnail cache size, processor count and the
//! app version. Every lookup degrades to a safe default when a backend command
//! is unavailable.

import { useCallback, useEffect, useState } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import { useSelector } from '@legendapp/state/react';

import {
  getStats,
  getThumbnailCacheStats,
  listSearchFolders,
} from '@/tauri/commands';
import type { CacheStats, FolderInfo, LibraryStats } from '@/lib/db/types';
import { loadSettings } from '@/state/settings';
import {
  MODEL_REGISTRY,
  modelDownloads,
  refreshModel,
  type ModelDownloadState,
} from '@/state/model-downloads';

export interface SettingsData {
  folders: FolderInfo[];
  folderCount: number;
  indexedImages: number;
  stats: LibraryStats | null;
  cache: CacheStats | null;
  /** `navigator.hardwareConcurrency`, or 4 when the platform hides it. */
  logicalProcessors: number;
  version: string | null;
  models: Record<string, ModelDownloadState>;
  refresh(): void;
}

export function useSettingsData(): SettingsData {
  const [folders, setFolders] = useState<FolderInfo[]>([]);
  const [stats, setStats] = useState<LibraryStats | null>(null);
  const [cache, setCache] = useState<CacheStats | null>(null);
  const [version, setVersion] = useState<string | null>(null);
  const models = useSelector(() => modelDownloads.get());

  const refresh = useCallback(() => {
    void loadSettings();
    void listSearchFolders()
      .then(setFolders)
      .catch(() => setFolders([]));
    void getStats()
      .then(setStats)
      .catch(() => setStats(null));
    void getThumbnailCacheStats()
      .then(setCache)
      .catch(() => setCache(null));
    void getVersion()
      .then(setVersion)
      .catch(() => setVersion(null));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    for (const model of MODEL_REGISTRY) {
      void refreshModel(model.id);
    }
  }, []);

  const indexedImages =
    folders.reduce((total, folder) => total + folder.count, 0) ||
    (stats?.totalImages ?? 0);

  return {
    folders,
    folderCount: folders.length,
    indexedImages,
    stats,
    cache,
    logicalProcessors: navigator.hardwareConcurrency ?? 4,
    version,
    models,
    refresh,
  };
}