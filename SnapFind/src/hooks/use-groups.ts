//! `useGroups` — virtual photo groups ("folders" that only exist inside
//! SnapFind) plus the rebuild action that clusters look-alike photos.
//!
//! The backend stores membership in SQLite; nothing on disk is moved, renamed
//! or copied. See `src-tauri/src/db/groups.rs`.

import { useCallback, useEffect, useState } from 'react';
import {
  createImageGroup,
  deleteImageGroup,
  getGroupImages,
  getImageGroups,
  rebuildImageGroups,
  removeImageFromGroup,
  renameImageGroup,
} from '@/tauri/commands';
import type { GroupImage, GroupingReport, VisualGroup } from '@/lib/db/types';
import { toAppError } from '@/lib/errors';

export interface UseGroups {
  groups: VisualGroup[];
  loading: boolean;
  busy: boolean;
  error: string | null;
  report: GroupingReport | null;
  refresh: () => Promise<void>;
  rebuild: () => Promise<void>;
  create: (name: string) => Promise<VisualGroup | null>;
  rename: (groupId: string, name: string) => Promise<void>;
  remove: (groupId: string) => Promise<void>;
  loadImages: (groupId: string) => Promise<GroupImage[]>;
  dropImage: (groupId: string, imageId: string) => Promise<void>;
}

export function useGroups(): UseGroups {
  const [groups, setGroups] = useState<VisualGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<GroupingReport | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setGroups(await getImageGroups());
      setError(null);
    } catch (err) {
      setError(toAppError(err).userMessage);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const rebuild = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await rebuildImageGroups();
      setReport(result);
      setGroups(await getImageGroups());
    } catch (err) {
      setError(toAppError(err).userMessage);
    } finally {
      setBusy(false);
    }
  }, []);

  const create = useCallback(async (name: string) => {
    setBusy(true);
    setError(null);
    try {
      const group = await createImageGroup(name);
      setGroups(await getImageGroups());
      return group;
    } catch (err) {
      setError(toAppError(err).userMessage);
      return null;
    } finally {
      setBusy(false);
    }
  }, []);

  const rename = useCallback(async (groupId: string, name: string) => {
    setBusy(true);
    setError(null);
    try {
      await renameImageGroup(groupId, name);
      setGroups(await getImageGroups());
    } catch (err) {
      setError(toAppError(err).userMessage);
    } finally {
      setBusy(false);
    }
  }, []);

  const remove = useCallback(async (groupId: string) => {
    setBusy(true);
    setError(null);
    try {
      await deleteImageGroup(groupId);
      setGroups(await getImageGroups());
    } catch (err) {
      setError(toAppError(err).userMessage);
    } finally {
      setBusy(false);
    }
  }, []);

  const loadImages = useCallback(async (groupId: string) => {
    try {
      return await getGroupImages(groupId);
    } catch (err) {
      setError(toAppError(err).userMessage);
      return [];
    }
  }, []);

  const dropImage = useCallback(async (groupId: string, imageId: string) => {
    try {
      await removeImageFromGroup(groupId, imageId);
      setGroups(await getImageGroups());
    } catch (err) {
      setError(toAppError(err).userMessage);
    }
  }, []);

  return {
    groups,
    loading,
    busy,
    error,
    report,
    refresh,
    rebuild,
    create,
    rename,
    remove,
    loadImages,
    dropImage,
  };
}
