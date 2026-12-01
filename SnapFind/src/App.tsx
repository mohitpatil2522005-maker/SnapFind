//! PhotoText Search (SnapFind) — app shell.
//!
//! Library grid (browse), search view (FTS5 results), photo upload plus folder
//! import via native dialogs, copy-to-folder for selected photos, OCR queue
//! status and the image detail dialog.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSelector } from '@legendapp/state/react';
import { open as openDialog, confirm as confirmDialog } from '@tauri-apps/plugin-dialog';
import type { UnlistenFn } from '@tauri-apps/api/event';
import { isAndroid, pickAndCopyAndroidFolder } from '@/lib/android-import';

import {
  listenIndexProgress,
  listenSearchSummoned,
  listenSettingsSummoned,
  listenTrayCapture,
  listenTrayReindex,
} from '@/tauri/events';
import {
  getImage,
  getStats,
  listExternalImages,
  listSearchFolders,
  rebuildSearchIndex,
  rememberAndroidFolder,
} from '@/tauri/commands';
import { openSettingsWindow } from '@/tauri/settings-windows';
import type { FolderInfo, ImageRecord, LibraryStats, SearchResult } from '@/lib/db/types';
import { toAppError } from '@/lib/errors';

import { useImages } from '@/hooks/use-images';
import { useSearch } from '@/hooks/use-search';
import { useOcrQueue } from '@/hooks/use-ocr';
import { useCapture } from '@/hooks/use-capture';

import {
  AppLogo,
  CameraIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  QrIcon,
  ShareIcon,
} from '@/components/ui/icons';
import { HeaderActions, HeaderIconButton } from '@/components/app/HeaderActions';
import { QrSharingView } from '@/components/qr/QrSharingView';
import { useTheme } from '@/lib/use-theme';
import { useI18n } from '@/lib/i18n';
import { SearchBar } from '@/components/search/SearchBar';
import { SearchFiltersPanel } from '@/components/search/SearchFilters';
import { SearchResults } from '@/components/search/SearchResults';
import { VisualResults } from '@/components/search/VisualResults';
import { GroupsPanel } from '@/components/groups/GroupsPanel';
import { ImageGrid } from '@/components/image-grid/ImageGrid';
import { EmptyLibrary } from '@/components/image-grid/EmptyLibrary';
import { PhotoSelectionBar } from '@/components/library/PhotoSelectionBar';
import { CopyPhotosDialog } from '@/components/library/CopyPhotosDialog';
import { GroupCopyDialog } from '@/components/library/GroupCopyDialog';
import { ExternalBrowser, OpenExternalBrowserButton } from '@/components/library/ExternalBrowser';
import { FacesView } from '@/components/faces/FacesView';
import { SharePage } from '@/components/share/SharePage';
import { autoLoadFaceEngine, faces$, searchByFaceId } from '@/state/faces';
import { openCopyDialog } from '@/state/copy';
import { images$, setLibraryError, loadImages } from '@/state/images';
import { closeExternalBrowser } from '@/state/external';
import { openGroupCopy } from '@/state/group-copy';
import { ImageDetail } from '@/components/image-detail/ImageDetail';
import { OcrQueuePanel } from '@/components/settings/OcrQueuePanel';
import { SuggestionToast } from '@/components/capture/SuggestionToast';
import { ImportStatus } from '@/components/library/ImportStatus';
import { AndroidFoldersSheet } from '@/components/library/AndroidFoldersSheet';
import { CaptureModal } from '@/components/capture/CaptureModal';
import { ModelSetupDialog } from '@/components/setup/ModelSetupDialog';
import { useFirstRunSetup } from '@/components/setup/use-first-run-setup';

export default function App() {
  const {
    items,
    loading,
    loadingMore,
    hasMore,
    importing,
    error: libraryError,
    importProgress,
    lastReport,
    clearImportReport,
    refresh,
    loadMore,
    importFolder,
    importFiles,
    onImportProgress,
  } = useImages();
  const search = useSearch();
  const ocr = useOcrQueue();
  const capture = useCapture();
  const { resolved, toggleTheme } = useTheme();
  const { t } = useI18n();
  // One-time offer to download the on-device models after the launch gate
  // unlocks. Skipping persists `model_setup_done`; the same dialog is available
  // any time from Settings → Advanced.
  const firstRunSetup = useFirstRunSetup();

  const [selected, setSelected] = useState<ImageRecord | null>(null);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [showGroups, setShowGroups] = useState(false);
  const [showFaces, setShowFaces] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [sharePaths, setSharePaths] = useState<string[]>([]);
  const [showAndroidFolders, setShowAndroidFolders] = useState(false);
  const faceSearchEnabled = useSelector(() => faces$.enabled.get());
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
    // Face search is opt-in; a cheap status read tells the UI whether the
    // "People" view has anything to work with. If the user already downloaded
    // the two model files *and* turned the feature on, the ONNX sessions are
    // loaded here — nothing is downloaded at startup, and nothing is read while
    // the feature is off.
    void autoLoadFaceEngine();
  }, [refresh]);

  // Import progress events from the backend scanner.
  useEffect(() => {
    let unlisten: UnlistenFn | undefined;
    let cancelled = false;
    void listenIndexProgress((payload) => {
      console.log('[Import Progress] Received:', payload);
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
    // Tray menu "Settings" and the header cog both open (or focus) the one
    // settings window instead of stacking a new one per click.
    register(listenSettingsSummoned(() => void openSettingsWindow('hub')));
    return () => {
      cancelled = true;
      unlisteners.forEach((unlisten) => unlisten());
    };
  }, [capture, searchInputRef]);

  // The header's "X images · Y searchable" counts must follow reality: a folder
  // import or the watcher can add thousands of photos while the window is open.
  // Refresh when the library size changes and, while OCR is chewing through the
  // queue, every 25 images instead of on every single event.
  const refreshStats = useCallback(() => {
    void getStats()
      .then(setStats)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshStats();
  }, [items.length, refreshStats]);

  // Fetch real OCR error strings so the queue panel can show a cause instead
  // of only a failed count.
  const { refreshFailures } = ocr;
  useEffect(() => {
    void refreshFailures();
  }, [refreshFailures]);

  const copyOcrDiagnostics = useCallback(async () => {
    const failures = ocr.failures;
    const text = failures.map((f) => `${f.imageId} — ${f.error}`).join('\n');
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(text);
      setLibraryError('OCR diagnostics copied to clipboard.');
    } catch {
      setLibraryError('Could not copy OCR diagnostics.');
    }
  }, [ocr.failures]);

  const chooseFolder = useCallback(async () => {
    // Android: "Import folder". Storage Access Framework returns `content://`,
    // which Rust `walkdir` can't read, so `pickAndCopyAndroidFolder` either
    // returns a real filesystem path (`import_folder`) or copies a `content://`
    // tree into app data (`import_files`). Fall back to multi-image picking if
    // no folder picker / unreadable tree.
    if (isAndroid()) {
      images$.importing.set(true);
      images$.error.set(null);
      try {
        const pickedFolder = await pickAndCopyAndroidFolder();
        if (pickedFolder.kind === 'path') {
          await importFolder(pickedFolder.path);
        } else if (pickedFolder.kind === 'localCopies') {
          await importFiles(pickedFolder.paths, pickedFolder.folder);
          // Persist the SAF grant so the folder can be re-scanned or removed
          // later without asking the user to pick it again.
          await rememberAndroidFolder(pickedFolder.uri, pickedFolder.name, pickedFolder.folder);
        } else {
          // User backed out of the folder picker: stay on the library.
          images$.importing.set(false);
          return;
        }
        await loadImages();
        await listSearchFolders();
        images$.importing.set(false);
      } catch (err) {
        images$.importing.set(false);
        images$.error.set(toAppError(err).userMessage);
      }
      return;
    }

    let selectedPath: string | null = null;
    try {
      const picked = await openDialog({
        directory: true,
        multiple: false,
        title: t('library.import.chooseFolder'),
      });
      // `open()` resolves a path (or null when cancelled); it never resolves a
      // button label.
      selectedPath = typeof picked === 'string' ? picked : null;
    } catch (err) {
      // Dialog failed to open - show error and return
      const msg = toAppError(err).userMessage;
      console.error('[Import Folder] Dialog error:', msg);
      setLibraryError(msg);
      return;
    }
    if (!selectedPath) {
      console.log('[Import Folder] User cancelled folder selection');
      return; // User cancelled
    }
    console.log('[Import Folder] Selected folder:', selectedPath);

    // Confirm before indexing.
    //
    // This used to call `open({type:'info', title, text, buttons})` — the
    // plugin-dialog v1 *message* shape. plugin-dialog v2's `open()` ignores
    // `type`/`text`/`buttons` and resolves a *path* (or null), so the result
    // could never equal the string 'import' and the import silently aborted
    // every single time. v2's `confirm()` is the API that resolves a boolean.
    try {
      const confirmed = await confirmDialog(
        t('library.import.confirmText', { folder: selectedPath }),
        {
          title: t('library.import.confirmTitle'),
          kind: 'info',
          okLabel: t('library.import.confirmAction'),
          cancelLabel: t('common.cancel'),
        },
      );
      if (!confirmed) {
        console.log('[Import Folder] User cancelled at confirmation');
        return; // User cancelled
      }
    } catch (dialogErr) {
      // If the confirmation dialog fails (e.g. the confirm permission is
      // missing), proceed anyway — a broken dialog must never block an import.
      console.warn('[Import Folder] Confirmation dialog failed, proceeding anyway:', dialogErr);
    }

    try {
      console.log('[Import Folder] Starting import...');
      images$.importing.set(true);
      images$.error.set(null);
      await importFolder(selectedPath);
      console.log('[Import Folder] Import completed');
      // lastReport will be set by importFromFolder inside the command
      await loadImages();
      await listSearchFolders();
      images$.importing.set(false);
      // Show success report - lastReport will be displayed by ImportStatus component
    } catch (err) {
      console.error('[Import Folder] Import failed:', err);
      images$.importing.set(false);
      images$.error.set(toAppError(err).userMessage);
      throw err;
    }
  }, [importFolder, importFiles, t]);

  // Photo upload: pick files from disk and index them in place (they are never
  // moved or rewritten, so the originals stay untouched).
  const choosePhotos = useCallback(async () => {
    let picked: string | string[] | null = null;
    try {
      picked = await openDialog({
        multiple: true,
        directory: false,
        title: t('library.upload'),
        filters: [
          {
            name: 'Images',
            extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'tif', 'tiff'],
          },
        ],
      });
    } catch (err) {
      const msg = toAppError(err).userMessage;
      console.error('[Import Photos] Dialog error:', msg);
      setLibraryError(msg);
      return;
    }
    const paths = Array.isArray(picked) ? picked : typeof picked === 'string' ? [picked] : [];
    if (paths.length === 0) {
      console.log('[Import Photos] No files selected');
      return;
    }
    console.log('[Import Photos] Selected', paths.length, 'files');
    try {
      await importFiles(paths);
      console.log('[Import Photos] Import completed');
      void getStats()
        .then(setStats)
        .catch(() => undefined);
      void listSearchFolders()
        .then(setFolders)
        .catch(() => undefined);
    } catch (err) {
      console.error('[Import Photos] Import failed:', err);
      // The library store already holds the localized error.
    }
  }, [importFiles, t]);

  // Declared before `shareSelected` on purpose: it is listed in that hook's
  // dependency array, and a `const` read before its declaration throws a
  // ReferenceError (temporal dead zone) on every render of the library view.
  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);

  // Share selected library photos: resolve their on-disk paths and open the
  // share view so they can be uploaded to a gallery and reached via QR.
  const shareSelected = useCallback(() => {
    const paths = [...selectedIds]
      .map((id) => items.find((image) => image.id === id)?.filePath)
      .filter((path): path is string => Boolean(path));
    if (paths.length === 0) return;
    setSharePaths(paths);
    setShowShare(true);
    clearSelection();
  }, [selectedIds, items, clearSelection]);

  // Share an entire folder: pick a folder, enumerate its images, then open the
  // share view to upload them to a gallery and reach them via QR.
  const shareFolder = useCallback(async () => {
    let picked: string | null = null;
    try {
      picked = await openDialog({
        directory: true,
        multiple: false,
        title: t('library.import.chooseFolder'),
      });
    } catch {
      return;
    }
    const folder = typeof picked === 'string' ? picked : null;
    if (!folder) return;
    try {
      const listing = await listExternalImages(folder, 1000, 0);
      const paths = listing.images.map((image) => image.path);
      if (paths.length === 0) {
        setLibraryError(t('library.import.empty'));
        return;
      }
      setSharePaths(paths);
      setShowShare(true);
    } catch (err) {
      setLibraryError(toAppError(err).userMessage);
    }
    // `listExternalImages` is a module-level import, not component state, so
    // listing it here is a no-op that the hooks linter flags.
  }, [t]);

  // Drop the pending share paths whenever the share view is closed so a stale
  // selection is never re-uploaded.
  useEffect(() => {
    if (!showShare) setSharePaths([]);
  }, [showShare]);

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Stable callbacks for the grid: an inline arrow here would be a new
  // function on every render, which defeats the grid's `React.memo` and
  // re-renders every thumbnail in a large library on every state change.
  const openImage = useCallback((image: ImageRecord) => setSelected(image), []);
  const loadMoreImages = useCallback(() => void loadMore(), [loadMore]);

  const selectAll = useCallback(() => {
    setSelectedIds(new Set(items.map((image) => image.id)));
  }, [items]);

  // Image-as-query search: pick a file from disk and let the visual model
  // compare it against the library (exact match first, then look-alikes).
  const searchWithImage = search.searchWithImage;
  const findSimilar = search.findSimilar;
  const chooseImageForSearch = useCallback(async () => {
    const picked = await openDialog({
      multiple: false,
      directory: false,
      title: t('search.withImage'),
      filters: [
        {
          name: 'Images',
          extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'tif', 'tiff'],
        },
      ],
    });
    if (typeof picked === 'string') {
      await searchWithImage(picked);
    }
  }, [searchWithImage, t]);

  const openSearchResult = useCallback(async (result: SearchResult) => {
    try {
      setSelected(await getImage(result.imageId));
    } catch {
      setSelected(null);
    }
  }, []);

  const searchActive = search.searched || search.query.trim().length > 0;
  const visualActive = search.visual.active;
  const themeTarget = resolved === 'dark' ? t('header.theme.light') : t('header.theme.dark');

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-2 px-3 py-2 sm:gap-3 sm:px-4 sm:py-3">
          <h1 className="flex w-full min-w-0 items-center gap-2 text-base font-semibold text-slate-900 sm:w-auto dark:text-slate-100">
            <AppLogo
              className="size-7 shrink-0 rounded-lg object-contain"
              aria-hidden="true"
              alt=""
            />
            <span className="truncate">PhotoText Search</span>
          </h1>
          {stats ? (
            <span className="hidden shrink-0 whitespace-nowrap text-xs text-slate-500 xl:inline dark:text-slate-400">
              {stats.totalImages.toLocaleString()} images · {stats.ocrDone.toLocaleString()}{' '}
              searchable
            </span>
          ) : null}
          <HeaderActions
            isDark={resolved === 'dark'}
            themeTarget={themeTarget}
            onToggleTheme={() => void toggleTheme()}
            onOpenSettings={() => void openSettingsWindow('hub')}
            groupsOpen={showGroups}
            onToggleGroups={() => {
              // Photo groups are their own view; leave any search first.
              search.clearVisual();
              setShowFaces(false);
              setShowShare(false);
              setShowQr(false);
              setShowGroups((value) => !value);
            }}
            facesOpen={showFaces}
            onToggleFaces={() => {
              search.clearVisual();
              setShowGroups(false);
              setShowShare(false);
              setShowQr(false);
              setShowFaces((value) => !value);
            }}
          >
            <HeaderIconButton
              data-testid="smart-capture"
              label="Smart capture"
              variant="secondary"
              onClick={() => void capture.captureNow().catch(() => undefined)}
              disabled={capture.settingsLoading}
            >
              <CameraIcon className="size-4" />
            </HeaderIconButton>
            <HeaderIconButton
              data-testid="add-photos"
              label={importing ? t('library.uploading') : t('library.upload')}
              variant="secondary"
              onClick={() => void choosePhotos()}
              disabled={importing}
              title={t('library.uploadHint')}
            >
              <FolderPlusIcon className="size-4" />
            </HeaderIconButton>
            {!isAndroid() ? <OpenExternalBrowserButton /> : null}
            {isAndroid() ? (
              <HeaderIconButton
                data-testid="imported-folders"
                label="Imported folders"
                variant="secondary"
                onClick={() => setShowAndroidFolders(true)}
              >
                <FolderIcon className="size-4" />
              </HeaderIconButton>
            ) : null}
            <HeaderIconButton
              data-testid="import-folder"
              label={importing ? 'Importing…' : 'Import folder'}
              variant="primary"
              onClick={() => void chooseFolder()}
              disabled={importing}
            >
              <FolderIcon className="size-4" />
            </HeaderIconButton>
            {!isAndroid() ? null : (
              <HeaderIconButton
                data-testid="android-folders"
                label="Imported folders"
                variant="secondary"
                onClick={() => setShowAndroidFolders(true)}
              >
                <FolderIcon className="size-4" />
              </HeaderIconButton>
            )}
            <HeaderIconButton
              data-testid="toggle-share"
              label="Share photos"
              pressed={showShare}
              onClick={() => {
                search.clearVisual();
                setShowGroups(false);
                setShowFaces(false);
                setShowQr(false);
                setShowShare((value) => !value);
              }}
            >
              <ShareIcon className="size-4" />
            </HeaderIconButton>
            <HeaderIconButton
              data-testid="toggle-qr"
              label={t('qr.title')}
              pressed={showQr}
              onClick={() => {
                search.clearVisual();
                setShowGroups(false);
                setShowFaces(false);
                setShowShare(false);
                setShowQr((value) => !value);
              }}
            >
              <QrIcon className="size-4" />
            </HeaderIconButton>
            <HeaderIconButton
              data-testid="share-folder"
              label="Share folder"
              onClick={() => {
                search.clearVisual();
                setShowGroups(false);
                setShowFaces(false);
                setShowShare(false);
                setShowQr(false);
                void shareFolder();
              }}
            >
              <FolderOpenIcon className="size-4" />
            </HeaderIconButton>
          </HeaderActions>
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
            onRemoveRecent={search.removeRecent}
            onClearRecent={search.clearRecent}
            mode={search.mode}
            onChangeMode={search.setMode}
            loading={search.loading}
            onSearchWithImage={() => void chooseImageForSearch()}
          >
            {/* Compact filters sit on the channel row, next to "Visual". */}
            <SearchFiltersPanel
              filters={search.filters}
              folders={folders}
              onChange={search.setFilter}
            />
          </SearchBar>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 overflow-auto px-4 py-4">
        {/* Library errors are shown even while a search is active — they are
            not search results. */}
        <ImportStatus
          progress={importProgress}
          report={lastReport}
          onDismissReport={clearImportReport}
        />
        {libraryError ? (
          <div
            role="alert"
            className="mb-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {libraryError}
          </div>
        ) : null}
        {visualActive ? (
          <VisualResults
            queryLabel={search.visual.queryLabel}
            matches={search.visual.matches}
            loading={search.visual.loading}
            error={search.visual.error}
            searched={search.visual.searched}
            unindexed={search.visual.unindexed}
            onSelect={(image) => void setSelected(image)}
            onClear={search.clearVisual}
            onPickAnother={() => void chooseImageForSearch()}
            onCopyFolders={() => openGroupCopy(search.visual.matches.map((match) => match.imageId))}
          />
        ) : searchActive ? (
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
            onSelect={openSearchResult}
          />
        ) : showShare ? (
          <SharePage initialPaths={sharePaths} />
        ) : showQr ? (
          <QrSharingView />
        ) : showFaces ? (
          <FacesView
            refreshToken={stats?.totalImages ?? 0}
            onOpenImage={(image) => void setSelected(image)}
          />
        ) : showGroups ? (
          <GroupsPanel
            refreshToken={stats?.totalImages ?? 0}
            onOpenImage={(image) => void setSelected(image)}
          />
        ) : items.length === 0 && !loading ? (
          <EmptyLibrary onImportFolder={() => void chooseFolder()} importing={importing} />
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t('library.allPhotos')}
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {t('library.photoCount', { count: stats?.totalImages ?? items.length })}
              </span>
            </div>
            <PhotoSelectionBar
              count={selectedIds.size}
              available={items.length}
              onCopy={() => openCopyDialog([...selectedIds])}
              onShare={shareSelected}
              onSelectAll={selectAll}
              onClear={clearSelection}
            />
            <ImageGrid
              images={items}
              loading={loading}
              onOpen={openImage}
              selectedIds={selectedIds}
              onToggleSelect={toggleSelect}
              hasMore={hasMore}
              loadingMore={loadingMore}
              onLoadMore={loadMoreImages}
            />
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
          failures={ocr.failures}
          onCopyDiagnostics={() => void copyOcrDiagnostics()}
        />
      </footer>

      <ImageDetail
        image={selected}
        onClose={() => setSelected(null)}
        onFindSimilar={(image) => {
          setSelected(null);
          setShowGroups(false);
          void findSimilar(image.id);
        }}
        faceSearchEnabled={faceSearchEnabled}
        onSearchFace={(faceId) => {
          // "Show me every photo of this face": leave the dialog and switch to
          // the People view with the matches already loaded.
          setSelected(null);
          setShowGroups(false);
          setShowFaces(true);
          void searchByFaceId(faceId);
        }}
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

      <CopyPhotosDialog onCopied={() => clearSelection()} />
      <GroupCopyDialog />
      {isAndroid() && showAndroidFolders ? (
        <AndroidFoldersSheet
          onClose={() => setShowAndroidFolders(false)}
          onChanged={() => void refresh()}
        />
      ) : null}
      {/* "Photos on this PC" is a desktop-only concept (local drives); the
          Android library has the SAF folder import instead. */}
      {!isAndroid() ? (
        <ExternalBrowser
          onUseDriveForCopy={(path) => {
            // Same promise as the drive panel's "Use for copy": the photos ticked
            // in the library are copied to this drive.
            closeExternalBrowser();
            if (selectedIds.size > 0) openCopyDialog([...selectedIds], path);
          }}
        />
      ) : null}
      {showAndroidFolders ? (
        <AndroidFoldersSheet
          onClose={() => setShowAndroidFolders(false)}
          onChanged={() => {
            void refresh();
            void refreshStats();
          }}
        />
      ) : null}
      <SuggestionToast />
      <CaptureModal />
      <ModelSetupDialog open={firstRunSetup.open} onDismiss={firstRunSetup.dismiss} />
    </div>
  );
}
