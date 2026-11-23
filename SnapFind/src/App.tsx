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
  listenTrayCapture,
  listenTrayReindex,
} from '@/tauri/events';
import { getImage, getStats, listSearchFolders, rebuildSearchIndex } from '@/tauri/commands';
import { openSettingsWindow } from '@/tauri/settings-windows';
import type { FolderInfo, ImageRecord, LibraryStats, SearchResult } from '@/lib/db/types';
import { toAppError } from '@/lib/errors';

import { useImages } from '@/hooks/use-images';
import { useSearch } from '@/hooks/use-search';
import { useOcrQueue } from '@/hooks/use-ocr';
import { useCapture } from '@/hooks/use-capture';

import { Button } from '@/components/ui/button';
import { GearIcon, MoonIcon, SunIcon } from '@/components/ui/icons';
import { useTheme } from '@/lib/use-theme';
import { SearchBar } from '@/components/search/SearchBar';
import { SearchFiltersPanel } from '@/components/search/SearchFilters';
import { SearchResults } from '@/components/search/SearchResults';
import { ImageGrid } from '@/components/image-grid/ImageGrid';
import { EmptyLibrary } from '@/components/image-grid/EmptyLibrary';
import { ImageDetail } from '@/components/image-detail/ImageDetail';
import { OcrQueuePanel } from '@/components/settings/OcrQueuePanel';
import { SuggestionToast } from '@/components/capture/SuggestionToast';
import { CaptureModal } from '@/components/capture/CaptureModal';

export default function App() {
  const {
    items,
    loading,
    importing,
    error: libraryError,
    refresh,
    importFolder,
    onImportProgress,
  } = useImages();
  const search = useSearch();
  const ocr = useOcrQueue();
  const capture = useCapture();
  const { theme, resolved, toggleTheme } = useTheme();

  const [selected, setSelected] = useState<ImageRecord | null>(null);
  const [folders, setFolders] = useState<FolderInfo[]>([]);
  const [stats, setStats] = useState<LibraryStats | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void refresh();
    void getStats()
      .then(setStats)
      .catch(() => setStats(null));
    void listSearchFolders()
      .then(setFolders)
      .catch(() => setFolders([]));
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
    // Settings open in a separate hub window (gear button in the header).
    return () => {
      cancelled = true;
      unlisteners.forEach((unlisten) => unlisten());
    };
  }, [capture, searchInputRef]);

  // When the OCR queue drains, newly indexed images change the header's
  // "X images · Y searchable" counts — refresh the stats.
  useEffect(() => {
    if (ocr.progress?.status === 'done') {
      void getStats()
        .then(setStats)
        .catch(() => undefined);
    }
  }, [ocr.progress]);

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
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void toggleTheme()}
              aria-label={
                theme === 'system'
                  ? 'Use system theme'
                  : `Switch to ${resolved === 'dark' ? 'light' : 'dark'} theme`
              }
              title={theme === 'system' ? 'Theme: system' : `Theme: ${theme}`}
            >
              {resolved === 'dark' ? (
                <SunIcon className="size-4" />
              ) : (
                <MoonIcon className="size-4" />
              )}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void openSettingsWindow('hub')}
              aria-label="Settings"
            >
              <GearIcon className="size-4" />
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
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 overflow-auto px-4 py-4">
        {/* Library errors are shown even while a search is active — they are
            not search results. */}
        {libraryError ? (
          <div
            role="alert"
            className="mb-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {libraryError}
          </div>
        ) : null}
        {searchActive ? (
          <SearchResults
            query={search.query}
            results={search.results}
            loading={search.loading}
            error={search.error}
            searched={search.searched}
            hasMore={search.nextCursor !== null}
            semantic={search.semantic}
            reranked={search.reranked}
            onLoadMore={() => void search.loadMore()}
            onSelect={(result) => void openSearchResult(result)}
          />
        ) : items.length === 0 && !loading ? (
          <EmptyLibrary onImportFolder={(path) => void importFolder(path)} importing={importing} />
        ) : (
          <div className="flex flex-col gap-4">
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
        onDeleted={() => {
          // ImageDetail performs the delete; refresh the stats and the
          // folder list (no double delete here).
          void getStats()
            .then(setStats)
            .catch(() => undefined);
          void listSearchFolders()
            .then(setFolders)
            .catch(() => setFolders([]));
        }}
      />

      <SuggestionToast />
      <CaptureModal />
    </div>
  );
}
