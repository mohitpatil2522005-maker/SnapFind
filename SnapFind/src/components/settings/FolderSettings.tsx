//! Folder settings: manage indexed folders, names, subfolders toggle.

import { useCallback, useEffect, useState } from 'react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import {
  addWatchedFolder,
  listWatchedFolders,
  removeWatchedFolder,
  listSearchFolders,
} from '@/tauri/commands';
import { Button } from '@/components/ui/button';
import { SettingsSection } from './SettingsSection';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import type { FolderInfo } from '@/lib/db/types';

interface FolderRow {
  path: string;
  name: string;
  imageCount: number;
  subfolders: boolean;
}

export function FolderSettings() {
  const [folders, setFolders] = useState<FolderRow[]>([]);
  const [subfolderToggles, setSubfolderToggles] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    try {
      const watched = await listWatchedFolders();
      const searchFolders = await listSearchFolders();
      const countMap = new Map(searchFolders.map((f) => [f.folder, f.count]));

      const rows: FolderRow[] = watched.map((p) => ({
        path: p,
        name: p.split(/[\\/]/).pop() || p,
        imageCount: countMap.get(p) ?? 0,
        subfolders: true,
      }));
      setFolders(rows);
      setSubfolderToggles(
        Object.fromEntries(rows.map((r) => [r.path, r.subfolders]))
      );
    } catch {
      // Ignore load errors; folders will be empty.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const addFolder = async () => {
    try {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        title: 'Choose a folder to index',
      });
      if (typeof selected === 'string') {
        await addWatchedFolder(selected);
        void load();
      }
    } catch {
      // Handled by command layer
    }
  };

  const removeFolder = async (path: string) => {
    try {
      await removeWatchedFolder(path);
      void load();
    } catch {
      // Handled by command layer
    }
  };

  const totalImages = folders.reduce((sum, f) => sum + f.imageCount, 0);

  return (
    <SettingsSection
      title="Folders"
      description="Images in these folders are indexed and watched for new ones. Renaming or removing a folder takes its images out of the index."
    >
      <div className="space-y-3">
        {folders.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <p className="text-sm text-slate-500">No folders indexed yet.</p>
            <Button
              size="sm"
              variant="secondary"
              onClick={addFolder}
              className="mt-3"
            >
              Add folder
            </Button>
          </div>
        ) : (
          <>
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              {folders.map((folder) => (
                <div
                  key={folder.path}
                  className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 dark:border-slate-800/50 last:border-0"
                >
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <svg
                      className="w-4 h-4 text-slate-400 shrink-0"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"
                      />
                    </svg>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate" title={folder.path}>
                        {folder.path}
                      </div>
                      <div className="text-xs text-slate-500 truncate" title={folder.name}>
                        {folder.name} · {folder.imageCount} images
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Label className="text-xs text-slate-500 shrink-0">
                      Subfolders
                    </Label>
                    <Switch
                      checked={subfolderToggles[folder.path] ?? true}
                      onCheckedChange={(checked) => {
                        setSubfolderToggles((prev) => ({
                          ...prev,
                          [folder.path]: checked,
                        }));
                      }}
                      className="shrink-0"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => removeFolder(folder.path)}
                      className="text-rose-600 hover:bg-rose-50 dark:text-rose-400"
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              ))}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800/50 text-xs font-medium text-slate-500">
                {folders.length} folders · {totalImages.toLocaleString()} images indexed
              </div>
            </div>

            <div className="flex justify-end">
              <Button size="sm" variant="secondary" onClick={addFolder}>
                + Add folder
              </Button>
            </div>
          </>
        )}
      </div>
    </SettingsSection>
  );
}