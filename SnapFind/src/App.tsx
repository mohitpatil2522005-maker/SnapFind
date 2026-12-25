//! PhotoText Search (SnapFind) — Responsive Cross-Platform App Shell.
//!
//! Mobile-First (< md): Safe-area header, [04] Smart Search Bar, 2-col/3-col
//! grid, [14] Live Indexing Pill, and [11] 5-tab Bottom Navigation Bar.
//! Desktop (>= md): [12] Collapsible 240px/72px Left Navigation Rail, Ctrl+K
//! shortcut badge, expanded 4-5 col grid, and in-app split Settings Hub
//! (Page 3, no separate OS popup windows).

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSelector } from '@legendapp/state/react';
import { open as openDialog, confirm as confirmDialog } from '@tauri-apps/plugin-dialog';
import type { UnlistenFn } from '@tauri-apps/api/event';
import {
  isAndroid,
  pickAndCopyAndroidFolder,
  pickAndCopyAndroidImages,
} from '@/lib/android-import';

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
import type { FolderInfo, ImageRecord, LibraryStats, SearchResult } from '@/lib/db/types';
import { toAppError } from '@/lib/errors';
import { cn } from '@/lib/utils/cn';

import { useImages } from '@/hooks/use-images';
import { useSearch } from '@/hooks/use-search';
import { useOcrQueue } from '@/hooks/use-ocr';
import { useCapture } from '@/hooks/use-capture';

import {
  AppLogo,
  CameraIcon,
  ChevronLeftIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  GearIcon,
  GridIcon,
  MoonIcon,
  PlusIcon,
  QrIcon,
  SearchIcon,
  ShareIcon,
  ShieldIcon,
  SunIcon,
  UsersIcon,
} from '@/components/ui/icons';
import { QrSharingView } from '@/components/qr/QrSharingView';
import { useTheme } from '@/lib/use-theme';
import { useI18n } from '@/lib/i18n';
import { useAuth } from '@/components/auth/AuthProvider';
import { canImportMore } from '@/lib/billing';
import { openUpgradeDialog } from '@/state/upgrade';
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
import { ShareChooserDialog, type ShareChooserMode } from '@/components/share/ShareChooserDialog';
import { autoLoadFaceEngine, faces$, searchByFaceId } from '@/state/faces';
import { closeShareChooser, openShareChooser, shareChooser$ } from '@/state/share-chooser';
import { setShareMode, type ShareMode } from '@/state/share';
import { qr$ } from '@/state/qr';
import { collectFolderForGallery } from '@/tauri/share';
import { openCopyDialog } from '@/state/copy';
import { images$, setLibraryError, loadImages } from '@/state/images';
import { closeExternalBrowser } from '@/state/external';
import { openGroupCopy } from '@/state/group-copy';
import { ImageDetail } from '@/components/image-detail/ImageDetail';
import { OcrQueuePanel } from '@/components/settings/OcrQueuePanel';
import {
  InAppSettingsView,
  type InAppSettingsSection,
} from '@/components/settings/InAppSettingsView';
import { SuggestionToast } from '@/components/capture/SuggestionToast';
import { ImportStatus } from '@/components/library/ImportStatus';
import { AndroidFoldersSheet } from '@/components/library/AndroidFoldersSheet';
import { CaptureModal } from '@/components/capture/CaptureModal';
import { ModelSetupDialog } from '@/components/setup/ModelSetupDialog';
import { useFirstRunSetup } from '@/components/setup/use-first-run-setup';

type PrimaryNav = 'library' | 'search' | 'groups' | 'settings';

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
  const captureNow = capture.captureNow;
  const { resolved, toggleTheme } = useTheme();
  const { t } = useI18n();
  const auth = useAuth();
  const firstRunSetup = useFirstRunSetup();

  const [selected, setSelected] = useState<ImageRecord | null>(null);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [activeNav, setActiveNav] = useState<PrimaryNav>('library');
  const [groupsSubTab, setGroupsSubTab] = useState<'groups' | 'people'>('groups');
  const [settingsSection, setSettingsSection] = useState<InAppSettingsSection>('hub');
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [showImportSheet, setShowImportSheet] = useState(false);
  const [gridCompact, setGridCompact] = useState(false);
  const [showShare, setShowShare] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [sharePaths, setSharePaths] = useState<string[]>([]);
  const [shareInitialMode, setShareInitialMode] = useState<ShareMode>('cloud');
  const [showAndroidFolders, setShowAndroidFolders] = useState(false);
  const faceSearchEnabled = useSelector(() => faces$.enabled.get());
  const shareChooserOpen = useSelector(() => shareChooser$.open.get());
  const shareChooserPaths = useSelector(() => shareChooser$.paths.get());
  const shareChooserTitle = useSelector(() => shareChooser$.title.get());
  const pendingQrJoinTopic = useSelector(() => qr$.pendingJoinTopic.get());
  const [folders, setFolders] = useState<FolderInfo[]>([]);
  const [stats, setStats] = useState<LibraryStats | null>(null);

  // Billing gates (docs/billing-plan.md): Free tier stops *new* indexing at
  // 1,000 images and gallery sharing needs a trial/paid tier. Local photos
  // and search are never blocked. While a cloud entitlement is still
  // loading, don't gate yet (avoids a false block right after login).
  const tierLoaded = !auth.userId || auth.entitlementLoaded;
  const importBlocked =
    tierLoaded && !canImportMore(auth.tier ?? 'free', stats?.totalImages ?? items.length);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void refresh();
    void getStats()
      .then(setStats)
      .catch(() => setStats(null));
    void listSearchFolders()
      .then(setFolders)
      .catch(() => setFolders([]));
    void autoLoadFaceEngine();
  }, [refresh]);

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
        void captureNow().catch(() => undefined);
      }),
    );
    register(
      listenTrayReindex(() => {
        void rebuildSearchIndex();
      }),
    );
    register(
      listenSearchSummoned(() => {
        setActiveNav('search');
        setShowShare(false);
        setShowQr(false);
        window.setTimeout(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }, 20);
      }),
    );
    register(
      listenSettingsSummoned(() => {
        setSettingsSection('hub');
        setActiveNav('settings');
      }),
    );
    return () => {
      cancelled = true;
      unlisteners.forEach((unlisten) => unlisten());
    };
  }, [captureNow]);

  const refreshStats = useCallback(() => {
    void getStats()
      .then(setStats)
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshStats();
  }, [items.length, refreshStats]);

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
    if (importBlocked) {
      openUpgradeDialog();
      setLibraryError(t('billing.freeLimit'));
      return;
    }
    if (isAndroid()) {
      images$.importing.set(true);
      images$.error.set(null);
      try {
        const pickedFolder = await pickAndCopyAndroidFolder();
        if (pickedFolder.kind === 'path') {
          await importFolder(pickedFolder.path);
        } else if (pickedFolder.kind === 'localCopies') {
          await importFiles(pickedFolder.paths, pickedFolder.folder);
          await rememberAndroidFolder(pickedFolder.uri, pickedFolder.name, pickedFolder.folder);
        } else {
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
      selectedPath = typeof picked === 'string' ? picked : null;
    } catch (err) {
      setLibraryError(toAppError(err).userMessage);
      return;
    }
    if (!selectedPath) return;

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
      if (!confirmed) return;
    } catch {
      // Proceed if confirmation dialog fails.
    }

    try {
      images$.importing.set(true);
      images$.error.set(null);
      await importFolder(selectedPath);
      await loadImages();
      await listSearchFolders();
      images$.importing.set(false);
    } catch (err) {
      images$.importing.set(false);
      images$.error.set(toAppError(err).userMessage);
      throw err;
    }
  }, [importFolder, importFiles, importBlocked, t]);

  const choosePhotos = useCallback(async () => {
    if (importBlocked) {
      openUpgradeDialog();
      setLibraryError(t('billing.freeLimit'));
      return;
    }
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
      setLibraryError(toAppError(err).userMessage);
      return;
    }
    const paths = Array.isArray(picked) ? picked : typeof picked === 'string' ? [picked] : [];
    if (paths.length === 0) return;
    try {
      await importFiles(paths);
      void getStats()
        .then(setStats)
        .catch(() => undefined);
      void listSearchFolders()
        .then(setFolders)
        .catch(() => undefined);
    } catch {
      // Error surfaced via library store.
    }
  }, [importFiles, importBlocked, t]);

  const clearSelection = useCallback(() => setSelectedIds(new Set()), []);

  const shareSelected = useCallback(() => {
    const paths = [...selectedIds]
      .map((id) => items.find((image) => image.id === id)?.filePath)
      .filter((path): path is string => Boolean(path));
    if (paths.length === 0) return;
    openShareChooser(paths);
    clearSelection();
  }, [selectedIds, items, clearSelection]);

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
      let paths: string[] = [];
      try {
        const collected = await collectFolderForGallery(folder, true, true);
        paths = collected.map((entry) => entry.path);
      } catch {
        const listing = await listExternalImages(folder, 1000, 0);
        paths = listing.images.map((image) => image.path);
      }
      if (paths.length === 0) {
        setLibraryError(t('library.import.empty'));
        return;
      }
      openShareChooser(paths);
    } catch (err) {
      setLibraryError(toAppError(err).userMessage);
    }
  }, [t]);

  const handleSelectShareMode = useCallback((mode: ShareChooserMode, paths: string[]) => {
    if (mode === 'qr') {
      setSharePaths(paths);
      setShowShare(false);
      setShowQr(true);
      return;
    }
    setShareInitialMode(mode);
    setShareMode(mode);
    setSharePaths(paths);
    setShowQr(false);
    setShowShare(true);
  }, []);

  useEffect(() => {
    if (pendingQrJoinTopic) {
      setShowShare(false);
      setShowQr(true);
    }
  }, [pendingQrJoinTopic]);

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

  const openImage = useCallback((image: ImageRecord) => setSelected(image), []);
  const loadMoreImages = useCallback(() => void loadMore(), [loadMore]);
  const selectAll = useCallback(() => {
    setSelectedIds(new Set(items.map((image) => image.id)));
  }, [items]);

  const searchWithImage = search.searchWithImage;
  const findSimilar = search.findSimilar;
  const chooseImageForSearch = useCallback(async () => {
    if (isAndroid()) {
      // The dialog plugin returns a content:// URI, which Rust cannot open.
      // Copy the pick into app storage first (same path as photo import).
      const copies = await pickAndCopyAndroidImages();
      if (copies.length > 0) await searchWithImage(copies[0]);
      return;
    }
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

  const goNav = (nav: PrimaryNav) => {
    setShowShare(false);
    setShowQr(false);
    if (nav !== 'search' && nav !== 'library') search.clearVisual();
    setActiveNav(nav);
    if (nav === 'search') {
      window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 20);
    }
  };

  const searchActive = search.searched || search.query.trim().length > 0;

  // Android hardware/gesture Back: the WebView has no router history, so the
  // platform back callback would finish the Activity from any screen (the app
  // "goes back" to the launcher). Seed one history entry and consume Back in
  // app-state order, re-seeding after each handled press. At the library root
  // with no active search the press falls through and exits normally.
  useEffect(() => {
    window.history.pushState({ snapfind: true }, '');
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const consume = () => window.history.pushState({ snapfind: true }, '');
      if (showImportSheet) {
        setShowImportSheet(false);
        consume();
      } else if (showShare) {
        setShowShare(false);
        consume();
      } else if (showQr) {
        setShowQr(false);
        consume();
      } else if (selected) {
        setSelected(null);
        consume();
      } else if (activeNav === 'settings' && settingsSection !== 'hub') {
        setSettingsSection('hub');
        consume();
      } else if (activeNav !== 'library') {
        goNav('library');
        consume();
      } else if (searchActive) {
        search.clear();
        consume();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
    // goNav/search are re-created per render; re-registering is harmless.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showImportSheet, showShare, showQr, selected, activeNav, settingsSection, searchActive]);
  const visualActive = search.visual.active;
  const themeTarget = resolved === 'dark' ? t('header.theme.light') : t('header.theme.dark');
  const indexedCount = stats?.ocrDone ?? 0;
  const totalCount = stats?.totalImages ?? items.length;

  return (
    <div className="flex h-full min-h-0 bg-sf-canvas text-sf-text">
      {/* [12] Desktop Left Navigation Rail (240px expanded / 72px collapsed) */}
      <aside
        aria-label="Primary navigation"
        className={cn(
          'hidden shrink-0 flex-col justify-between border-r border-sf-line bg-sf-card p-3 transition-[width] duration-200 md:flex',
          railCollapsed ? 'w-[72px]' : 'w-60',
        )}
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex min-w-0 items-center gap-2.5">
              <AppLogo className="size-8 shrink-0 rounded-lg object-contain" alt="" />
              {!railCollapsed ? (
                <span className="truncate text-base font-semibold tracking-tight text-sf-text">
                  SnapFind
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setRailCollapsed((prev) => !prev)}
              aria-label={railCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="flex size-8 shrink-0 items-center justify-center rounded-lg text-sf-muted hover:bg-sf-card-hover hover:text-sf-text"
            >
              <ChevronLeftIcon
                className={cn('size-4 transition-transform', railCollapsed && 'rotate-180')}
              />
            </button>
          </div>

          <nav className="space-y-1">
            {(
              [
                ['library', 'Library', <GridIcon key="grid" className="size-[18px]" />],
                ['search', 'Search', <SearchIcon key="search" className="size-[18px]" />],
                ['groups', 'Groups & People', <UsersIcon key="users" className="size-[18px]" />],
                ['settings', 'Settings', <GearIcon key="gear" className="size-[18px]" />],
              ] as const
            ).map(([key, label, icon]) => {
              const active = activeNav === key && !showShare && !showQr;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => goNav(key)}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-11 w-full items-center gap-3 rounded-[10px] px-3 text-sm font-medium transition-colors',
                    railCollapsed && 'justify-center px-0',
                    active
                      ? 'bg-sf-accent-soft text-sf-accent'
                      : 'text-sf-secondary hover:bg-sf-card-hover hover:text-sf-text',
                  )}
                >
                  <span className="shrink-0">{icon}</span>
                  {!railCollapsed ? <span className="truncate">{label}</span> : null}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setShowQr(false);
                setShowShare(true);
              }}
              className={cn(
                'flex h-11 w-full items-center gap-3 rounded-[10px] px-3 text-sm font-medium transition-colors',
                railCollapsed && 'justify-center px-0',
                showShare
                  ? 'bg-sf-accent-soft text-sf-accent'
                  : 'text-sf-secondary hover:bg-sf-card-hover hover:text-sf-text',
              )}
            >
              <ShareIcon className="size-[18px] shrink-0" />
              {!railCollapsed ? <span className="truncate">{t('share.title')}</span> : null}
            </button>
            <button
              type="button"
              onClick={() => setShowImportSheet(true)}
              className={cn(
                'flex h-11 w-full items-center gap-3 rounded-[10px] px-3 text-sm font-medium text-sf-secondary transition-colors hover:bg-sf-card-hover hover:text-sf-text',
                railCollapsed && 'justify-center px-0',
              )}
            >
              <PlusIcon className="size-[18px] shrink-0 text-sf-accent" />
              {!railCollapsed ? <span className="truncate">Import &amp; Capture</span> : null}
            </button>
          </nav>
        </div>

        {/* Quick Storage / Index Status Footer */}
        <div className="space-y-2">
          <div className="rounded-xl border border-sf-line bg-sf-elevated p-3">
            {railCollapsed ? (
              <div
                className="flex justify-center"
                title={`${indexedCount} / ${totalCount} indexed`}
              >
                <ShieldIcon className="size-4 text-sf-positive" />
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-sf-text">Local Index Ready</span>
                  <span className="size-2 rounded-full bg-sf-positive" />
                </div>
                <p className="mt-0.5 font-mono text-[11px] text-sf-muted">
                  {totalCount.toLocaleString()} photos · {indexedCount.toLocaleString()} OCR
                </p>
              </>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* [01] Brand Lockup & App Header */}
        <header className="border-b border-sf-line bg-sf-canvas pt-[env(safe-area-inset-top)]">
          <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-3 px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex items-center gap-2 md:hidden">
                <AppLogo className="size-7 shrink-0 rounded-lg object-contain" alt="" />
                <span className="truncate text-base font-semibold text-sf-text">SnapFind</span>
              </div>
              <h1 className="hidden text-base font-semibold text-sf-text md:block">
                {activeNav === 'settings'
                  ? 'Settings'
                  : activeNav === 'groups'
                    ? 'Groups & People'
                    : activeNav === 'search'
                      ? 'Search Library'
                      : 'PhotoText Search'}
              </h1>
              {stats ? (
                <span className="rounded-full border border-sf-line bg-sf-card px-2.5 py-0.5 font-mono text-[11px] text-sf-secondary">
                  <span className="hidden sm:inline">
                    {stats.totalImages.toLocaleString()} images ·{' '}
                  </span>
                  {stats.ocrDone.toLocaleString()} searchable
                </span>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void capture.captureNow().catch(() => undefined)}
                aria-label="Smart Screen Capture"
                title="Smart Screen Capture"
                className="hidden size-11 items-center justify-center rounded-[10px] border border-sf-line bg-sf-card text-sf-secondary hover:bg-sf-card-hover hover:text-sf-text lg:flex"
              >
                <CameraIcon className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => goNav('settings')}
                aria-label={t('header.settings')}
                title={t('header.settings')}
                className="hidden size-11 items-center justify-center rounded-[10px] border border-sf-line bg-sf-card text-sf-secondary hover:bg-sf-card-hover hover:text-sf-text lg:flex"
              >
                <GearIcon className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => void toggleTheme()}
                aria-label={themeTarget}
                title={themeTarget}
                data-testid="theme-toggle"
                className="flex size-11 items-center justify-center rounded-[10px] border border-sf-line bg-sf-card text-sf-secondary hover:bg-sf-card-hover hover:text-sf-text"
              >
                {resolved === 'dark' ? (
                  <SunIcon className="size-4" />
                ) : (
                  <MoonIcon className="size-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowImportSheet(true)}
                aria-label="Import or Capture"
                className="inline-flex h-11 items-center gap-1.5 rounded-[10px] bg-sf-accent px-3.5 text-xs font-medium text-sf-on-accent hover:bg-sf-accent-strong"
              >
                <PlusIcon className="size-4" />
                <span className="hidden sm:inline">Import</span>
              </button>
            </div>
          </div>

          {activeNav !== 'settings' && activeNav !== 'groups' && !showShare && !showQr ? (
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
                <SearchFiltersPanel
                  filters={search.filters}
                  folders={folders}
                  onChange={search.setFilter}
                />
              </SearchBar>
            </div>
          ) : null}
        </header>

        {/* Scrollable Workspace */}
        <main className="mx-auto w-full max-w-7xl flex-1 overflow-auto px-4 py-4 pb-24 md:pb-6">
          <ImportStatus
            progress={importProgress}
            report={lastReport}
            onDismissReport={clearImportReport}
          />
          {libraryError ? (
            <div
              role="alert"
              className="mb-3 rounded-xl border border-sf-danger/45 bg-sf-danger/14 p-3 text-sm text-sf-danger"
            >
              {libraryError}
            </div>
          ) : null}

          {activeNav === 'settings' ? (
            <InAppSettingsView
              key={settingsSection}
              initialSection={settingsSection}
              gridCompact={gridCompact}
              onChangeGridCompact={setGridCompact}
              ocr={ocr}
            />
          ) : showShare ? (
            <SharePage initialPaths={sharePaths} initialMode={shareInitialMode} />
          ) : showQr ? (
            <QrSharingView />
          ) : activeNav === 'groups' ? (
            <div className="space-y-4">
              {/* 2.9 Groups & People Segmented Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-xl border border-sf-line bg-sf-card p-1">
                  <button
                    type="button"
                    onClick={() => setGroupsSubTab('groups')}
                    className={cn(
                      'rounded-lg px-4 py-1.5 text-xs font-medium transition-colors',
                      groupsSubTab === 'groups'
                        ? 'bg-sf-accent text-sf-on-accent'
                        : 'text-sf-secondary hover:text-sf-text',
                    )}
                  >
                    Smart Groups
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupsSubTab('people')}
                    className={cn(
                      'rounded-lg px-4 py-1.5 text-xs font-medium transition-colors',
                      groupsSubTab === 'people'
                        ? 'bg-sf-accent text-sf-on-accent'
                        : 'text-sf-secondary hover:text-sf-text',
                    )}
                  >
                    People
                  </button>
                </div>
              </div>
              {groupsSubTab === 'groups' ? (
                <GroupsPanel
                  refreshToken={stats?.totalImages ?? 0}
                  onOpenImage={(image) => void setSelected(image)}
                />
              ) : (
                <FacesView
                  refreshToken={stats?.totalImages ?? 0}
                  onOpenImage={(image) => void setSelected(image)}
                />
              )}
            </div>
          ) : visualActive ? (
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
              onCopyFolders={() =>
                openGroupCopy(search.visual.matches.map((match) => match.imageId))
              }
              onConfigureAi={() => {
                search.clearVisual();
                setSettingsSection('advanced');
                setActiveNav('settings');
              }}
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
          ) : items.length === 0 && !loading ? (
            <EmptyLibrary onImportFolder={() => void chooseFolder()} importing={importing} />
          ) : (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-sm font-semibold text-sf-text">{t('library.allPhotos')}</h2>
                <span className="font-mono text-xs text-sf-muted">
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
                compact={gridCompact}
              />
            </div>
          )}

          {/* [14] Live OCR Queue Status Pill (auto-hides when 0 pending/running) */}
          {activeNav !== 'settings' ? (
            <div className="mt-4">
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
            </div>
          ) : null}
        </main>

        {/* [11] Mobile 5-tab Bottom Navigation Bar with Safe Area */}
        <nav
          aria-label="Mobile navigation"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-sf-line bg-sf-card/95 backdrop-blur-md pb-[env(safe-area-inset-bottom)] md:hidden"
        >
          <div className="mx-auto grid h-16 max-w-md grid-cols-5 items-center px-2">
            {(
              [
                ['library', 'Library', <GridIcon key="g" className="size-5" />],
                ['search', 'Search', <SearchIcon key="s" className="size-5" />],
              ] as const
            ).map(([key, label, icon]) => {
              const active = activeNav === key && !showShare && !showQr;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => goNav(key)}
                  className={cn(
                    'flex min-h-12 flex-col items-center justify-center gap-0.5 text-[11px] font-medium',
                    active ? 'text-sf-accent' : 'text-sf-muted',
                  )}
                >
                  {icon}
                  <span>{label}</span>
                </button>
              );
            })}

            <div className="flex items-center justify-center">
              <button
                type="button"
                onClick={() => setShowImportSheet(true)}
                aria-label="Import or Smart Capture"
                className="flex size-12 items-center justify-center rounded-2xl bg-sf-accent text-sf-on-accent shadow-md"
              >
                <PlusIcon className="size-6" />
              </button>
            </div>

            {(
              [
                ['groups', 'Groups', <UsersIcon key="u" className="size-5" />],
                ['settings', 'Settings', <GearIcon key="c" className="size-5" />],
              ] as const
            ).map(([key, label, icon]) => {
              const active = activeNav === key && !showShare && !showQr;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => goNav(key)}
                  className={cn(
                    'flex min-h-12 flex-col items-center justify-center gap-0.5 text-[11px] font-medium',
                    active ? 'text-sf-accent' : 'text-sf-muted',
                  )}
                >
                  {icon}
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>

      {/* [13] Import & Capture Bottom Sheet (Mobile) / Modal (Desktop) */}
      {showImportSheet ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 md:items-center md:p-4"
          onClick={() => setShowImportSheet(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Import and capture actions"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-3 rounded-t-2xl border border-sf-line bg-sf-elevated p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl md:rounded-2xl"
          >
            <div className="mx-auto h-1 w-9 rounded-full bg-sf-muted/40 md:hidden" />
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-sf-text">Import &amp; Capture</h2>
              <button
                type="button"
                onClick={() => setShowImportSheet(false)}
                className="rounded-lg px-2 py-1 text-sm text-sf-muted hover:text-sf-text"
              >
                ✕
              </button>
            </div>
            <div className="grid gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowImportSheet(false);
                  void chooseFolder();
                }}
                className="flex min-h-12 items-center gap-3 rounded-xl border border-sf-line bg-sf-card px-4 py-3 text-left text-sm font-medium text-sf-text hover:bg-sf-card-hover"
              >
                <FolderIcon className="size-5 text-sf-accent" />
                <span>Import Folder</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowImportSheet(false);
                  void choosePhotos();
                }}
                className="flex min-h-12 items-center gap-3 rounded-xl border border-sf-line bg-sf-card px-4 py-3 text-left text-sm font-medium text-sf-text hover:bg-sf-card-hover"
              >
                <FolderPlusIcon className="size-5 text-sf-accent" />
                <span>Add Individual Photos</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowImportSheet(false);
                  void capture.captureNow().catch(() => undefined);
                }}
                className="flex min-h-12 items-center gap-3 rounded-xl border border-sf-line bg-sf-card px-4 py-3 text-left text-sm font-medium text-sf-text hover:bg-sf-card-hover"
              >
                <CameraIcon className="size-5 text-sf-accent" />
                <span>Smart Screen Capture</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowImportSheet(false);
                  setShowQr(true);
                }}
                className="flex min-h-12 items-center gap-3 rounded-xl border border-sf-line bg-sf-card px-4 py-3 text-left text-sm font-medium text-sf-text hover:bg-sf-card-hover"
              >
                <QrIcon className="size-5 text-sf-accent" />
                <span>QR Transfer</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowImportSheet(false);
                  void shareFolder();
                }}
                className="flex min-h-12 items-center gap-3 rounded-xl border border-sf-line bg-sf-card px-4 py-3 text-left text-sm font-medium text-sf-text hover:bg-sf-card-hover"
              >
                <FolderOpenIcon className="size-5 text-sf-accent" />
                <span>Share a Folder</span>
              </button>
              {isAndroid() ? (
                <button
                  type="button"
                  onClick={() => {
                    setShowImportSheet(false);
                    setShowAndroidFolders(true);
                  }}
                  className="flex min-h-12 items-center gap-3 rounded-xl border border-sf-line bg-sf-card px-4 py-3 text-left text-sm font-medium text-sf-text hover:bg-sf-card-hover"
                >
                  <ShareIcon className="size-5 text-sf-accent" />
                  <span>Manage Imported Android Folders</span>
                </button>
              ) : (
                <div className="pt-1">
                  <OpenExternalBrowserButton />
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <ImageDetail
        image={selected}
        onClose={() => setSelected(null)}
        onFindSimilar={(image) => {
          setSelected(null);
          setActiveNav('library');
          void findSimilar(image.id);
        }}
        faceSearchEnabled={faceSearchEnabled}
        onSearchFace={(faceId) => {
          setSelected(null);
          setGroupsSubTab('people');
          setActiveNav('groups');
          void searchByFaceId(faceId);
        }}
        onDeleted={() => {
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
      {!isAndroid() ? (
        <ExternalBrowser
          onUseDriveForCopy={(path) => {
            closeExternalBrowser();
            if (selectedIds.size > 0) openCopyDialog([...selectedIds], path);
          }}
        />
      ) : null}
      <SuggestionToast />
      <CaptureModal />
      <ModelSetupDialog open={firstRunSetup.open} onDismiss={firstRunSetup.dismiss} />
      <ShareChooserDialog
        open={shareChooserOpen}
        paths={shareChooserPaths}
        title={shareChooserTitle}
        onClose={closeShareChooser}
        onSelectMode={handleSelectShareMode}
      />
    </div>
  );
}
