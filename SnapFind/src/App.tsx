//! PhotoText Search (SnapFind) — app shell.
//!
//! Library grid (browse), search view (FTS5 results), import via native
//! folder dialog, OCR queue status and the image detail dialog.

import { useCallback, useEffect, useRef, useState } from 'react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import type { UnlistenFn } from '@tauri-apps/api/event';

import {
  listenIndexProgress,
  listenSearchSummoned,
  listenSettingsSummoned,
  listenTrayCapture,
  listenTrayReindex,
} from '@/tauri/events';
import {
  addWatchedFolder,
  clearThumbnailCache,
  getImage,
  getStats,
  getThumbnailCacheStats,
  listSearchFolders,
  listWatchedFolders,
  rebuildSearchIndex,
  removeWatchedFolder,
} from '@/tauri/commands';
import type { FolderInfo, ImageRecord, LibraryStats, SearchResult } from '@/lib/db/types';
import { toAppError } from '@/lib/errors';

import { useImages } from '@/hooks/use-images';
import { useSearch } from '@/hooks/use-search';
import { useOcrQueue } from '@/hooks/use-ocr';
import { useCapture } from '@/hooks/use-capture';

import { Button } from '@/components/ui/button';
import { SearchBar } from '@/components/search/SearchBar';
import { SearchFiltersPanel } from '@/components/search/SearchFilters';
import { SearchResults } from '@/components/search/SearchResults';
import { ImageGrid } from '@/components/image-grid/ImageGrid';
import { EmptyLibrary } from '@/components/image-grid/EmptyLibrary';
import { ImageDetail } from '@/components/image-detail/ImageDetail';
import { OcrQueuePanel } from '@/components/settings/OcrQueuePanel';
import { SuggestionToast } from '@/components/capture/SuggestionToast';
import { CaptureModal } from '@/components/capture/CaptureModal';

export function DesktopSettingsAvailability() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-slate-500 dark:text-slate-400">
        Parallel OCR: unavailable in this runtime
      </span>
      {(['visual_search_enabled', 'meaning_search_enabled'] as const).map((key) => (
        <label key={key} className="flex items-center gap-2">
          <input type="checkbox" checked={false} disabled aria-describedby={`${key}-unavailable`} />
          <span id={`${key}-unavailable`}>
            {key === 'visual_search_enabled' ? 'Visual search' : 'Meaning search'} (local model
            unavailable)
          </span>
        </label>
      ))}
    </div>
  );
}

export default function App() {
  const {
    items,
    loading,
    importing,
    error: libraryError,
    refresh,
    importFolder,
    deleteImage,
    onImportProgress,
  } = useImages();
  const search = useSearch();
  const ocr = useOcrQueue();
  const capture = useCapture();

  const [selected, setSelected] = useState<ImageRecord | null>(null);
  const [folders, setFolders] = useState<FolderInfo[]>([]);
  const [stats, setStats] = useState<LibraryStats | null>(null);
  const [watched, setWatched] = useState<string[]>([]);
  const [cache, setCache] = useState<{ files: number; bytes: number } | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void refresh();
    void getStats()
      .then(setStats)
      .catch(() => setStats(null));
    void listSearchFolders()
      .then(setFolders)
      .catch(() => setFolders([]));
    void listWatchedFolders()
      .then(setWatched)
      .catch(() => undefined);
    void getThumbnailCacheStats()
      .then(setCache)
      .catch(() => undefined);
  }, [refresh]);

  // Import progress events from the backend scanner.
  useEffect(() => {
    let unlisten: UnlistenFn | undefined;
    let cancelled = false;
    void listenIndexProgress((payload) => {
      onImportProgress(payload.phase === 'done' ? null : payload);
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [onImportProgress]);

  useEffect(() => {
    const unlisteners: UnlistenFn[] = [];
    let cancelled = false;
    const register = (registration: Promise<UnlistenFn>) => {
      void registration.then((unlisten) => {
        if (cancelled) unlisten();
        else unlisteners.push(unlisten);
      });
    };
    register(
      listenTrayCapture(() => {
        void capture.captureNow().catch(() => undefined);
      }),
    );
    register(
      listenTrayReindex(() => {
        void rebuildSearchIndex();
      }),
    );
    register(
      listenSearchSummoned(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }),
    );
    register(listenSettingsSummoned(() => setSettingsOpen(true)));
    return () => {
      cancelled = true;
      unlisteners.forEach((unlisten) => unlisten());
    };
  }, [capture, searchInputRef]);

  const chooseFolder = useCallback(async () => {
    const selectedPath = await openDialog({
      directory: true,
      multiple: false,
      title: 'Choose a folder to index',
    });
    if (typeof selectedPath === 'string') {
      try {
        await importFolder(selectedPath);
        void getStats()
          .then(setStats)
          .catch(() => undefined);
        void listSearchFolders()
          .then(setFolders)
          .catch(() => undefined);
      } catch (err) {
        // Error already recorded in the images store.
        toAppError(err);
      }
    }
  }, [importFolder]);

  const openSearchResult = useCallback(async (result: SearchResult) => {
    try {
      setSelected(await getImage(result.imageId));
    } catch {
      setSelected(null);
    }
  }, []);

  const searchActive = search.searched || search.query.trim().length > 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
          <h1 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
            <span aria-hidden="true">🔍</span>
            PhotoText Search
          </h1>
          {stats ? (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {stats.totalImages.toLocaleString()} images · {stats.ocrDone.toLocaleString()}{' '}
              searchable
            </span>
          ) : null}
          <div className="ml-auto flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setSettingsOpen((open) => !open)}>
              Settings
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void capture.captureNow().catch(() => undefined)}
              disabled={capture.settingsLoading}
            >
              Smart capture
            </Button>
            <Button size="sm" onClick={() => void chooseFolder()} disabled={importing}>
              {importing ? 'Importing…' : 'Import folder'}
            </Button>
          </div>
        </div>
        <div className="mx-auto flex w-full max-w-7xl flex-col gap-2 px-4 pb-3">
          <SearchBar
            ref={searchInputRef}
            value={search.query}
            onChange={search.setQuery}
            onSearchNow={() => void search.searchNow()}
            onClear={search.clear}
            recent={search.recent}
            onSelectRecent={(query) => search.setQuery(query)}
            loading={search.loading}
          />
          <SearchFiltersPanel
            filters={search.filters}
            folders={folders}
            onChange={search.setFilter}
          />
        </div>
        {settingsOpen ? (
          <div className="mx-auto w-full max-w-7xl border-t border-slate-200 px-4 py-3 text-sm dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-3">
              <DesktopSettingsAvailability />
              <Button size="sm" variant="secondary" onClick={() => void rebuildSearchIndex()}>
                Rebuild index
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  void clearThumbnailCache().then(() => getThumbnailCacheStats().then(setCache))
                }
              >
                Clear thumbnails ({cache?.files ?? 0})
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  void openDialog({ directory: true, multiple: false }).then((path) => {
                    if (typeof path === 'string') {
                      void addWatchedFolder(path).then(() => listWatchedFolders().then(setWatched));
                    }
                  })
                }
              >
                Add watched folder
              </Button>
            </div>
            {watched.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-2 text-xs text-slate-500">
                {watched.map((folder) => (
                  <button
                    key={folder}
                    className="rounded bg-slate-100 px-2 py-1 dark:bg-slate-800"
                    onClick={() =>
                      void removeWatchedFolder(folder).then(() =>
                        setWatched(watched.filter((item) => item !== folder)),
                      )
                    }
                  >
                    {folder} ×
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 overflow-auto px-4 py-4">
        {searchActive ? (
          <SearchResults
            results={search.results}
            loading={search.loading}
            error={search.error}
            searched={search.searched}
            hasMore={search.nextCursor !== null}
            onLoadMore={() => void search.loadMore()}
            onSelect={(result) => void openSearchResult(result)}
          />
        ) : items.length === 0 && !loading ? (
          <EmptyLibrary onImportFolder={(path) => void importFolder(path)} importing={importing} />
        ) : (
          <div className="flex flex-col gap-4">
            {libraryError ? (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
              >
                {libraryError}
              </div>
            ) : null}
            <ImageGrid images={items} loading={loading} onOpen={(image) => setSelected(image)} />
          </div>
        )}
      </main>

      <footer className="mx-auto w-full max-w-7xl px-4 pb-4">
        <OcrQueuePanel
          progress={ocr.progress}
          queue={ocr.queue}
          onStart={() => void ocr.start()}
          onPause={() => void ocr.pause()}
          onResume={() => void ocr.resume()}
          onRetryFailed={() => void ocr.retryFailed()}
        />
      </footer>

      <ImageDetail
        image={selected}
        onClose={() => setSelected(null)}
        onDeleted={(id) => {
          void deleteImage(id);
          void getStats()
            .then(setStats)
            .catch(() => undefined);
        }}
      />

      <SuggestionToast />
      <CaptureModal />
    </div>
  );
}
