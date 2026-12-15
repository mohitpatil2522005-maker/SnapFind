//! Android-only "Imported folders" sheet. Settings cannot open on mobile, so
//! folder management lives in the main window: pick a folder, rescan it, or
//! remove it (photos, staged copies, thumbnails and the SAF grant).

import { useCallback, useEffect, useState } from 'react';

import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { isAndroid } from '@/lib/android-import';
import type { AndroidFolderInfo } from '@/lib/db/types';
import {
  forgetAndroidFolder,
  listAndroidFolders,
  removeLibraryFolder,
  rescanAndroidFolder,
} from '@/tauri/commands';

export interface AndroidFoldersSheetProps {
  onClose: () => void;
  /** Called after a rescan or removal so the library grid can refresh. */
  onChanged?: () => void;
}

export function AndroidFoldersSheet({ onClose, onChanged }: AndroidFoldersSheetProps) {
  const { t } = useI18n();
  const [folders, setFolders] = useState<AndroidFolderInfo[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setFolders(await listAndroidFolders());
    } catch {
      setFolders([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!isAndroid()) return null;

  const rescan = async (folder: AndroidFolderInfo): Promise<void> => {
    setBusy(folder.folder);
    setError(null);
    try {
      await rescanAndroidFolder(folder.uri, folder.folder);
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (folder: AndroidFolderInfo): Promise<void> => {
    setBusy(folder.folder);
    setError(null);
    try {
      await removeLibraryFolder(folder.folder, folder.uri);
      await forgetAndroidFolder(folder.folder);
      await load();
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t('android.importedFolders')}
      data-testid="android-folders-sheet"
      className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/70 p-4"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white p-4 shadow-2xl dark:bg-slate-900">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {t('android.importedFolders')}
          </h2>
          <button
            type="button"
            aria-label={t('common.close')}
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40"
          >
            ✕
          </button>
        </div>

        {error ? (
          <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">
            {error}
          </p>
        ) : null}

        {folders.length === 0 ? (
          <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
            {t('android.empty')}
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {folders.map((folder) => (
              <li
                key={folder.uri}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm text-slate-800 dark:text-slate-100">
                    {folder.name}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('android.photosCount', { count: folder.count })}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy !== null}
                    onClick={() => void rescan(folder)}
                  >
                    {t('android.rescan')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy !== null}
                    onClick={() => void remove(folder)}
                  >
                    {t('android.remove')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
