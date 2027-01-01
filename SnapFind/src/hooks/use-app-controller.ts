//! App renderer state coordinator.
//!
//! Owns the library/search/OCR hooks, shell navigation and dialog state,
//! Tauri event subscriptions, import/share actions and the Android back
//! handler. `App.tsx` is the view that renders this state.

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

import { useImages } from '@/hooks/use-images';
import { useSearch } from '@/hooks/use-search';
import { useOcrQueue } from '@/hooks/use-ocr';
import { useCapture } from '@/hooks/use-capture';

import { useTheme } from '@/lib/use-theme';
import { useI18n } from '@/lib/i18n';
import { useAuth } from '@/components/auth/AuthProvider';
import { canImportMore } from '@/lib/billing';
import { openUpgradeDialog } from '@/state/upgrade';
import { autoLoadFaceEngine, faces$ } from '@/state/faces';
import { openShareChooser, shareChooser$ } from '@/state/share-chooser';
import { setShareMode, type ShareMode } from '@/state/share';
import { qr$ } from '@/state/qr';
import { collectFolderForGallery } from '@/tauri/share';
import { images$, loadImages, setLibraryError } from '@/state/images';
import type { InAppSettingsSection } from '@/components/settings/InAppSettingsView';
import type { ShareChooserMode } from '@/components/share/ShareChooserDialog';
import { useFirstRunSetup } from '@/components/setup/use-first-run-setup';

export type PrimaryNav = 'library' | 'search' | 'groups' | 'settings';

export function useAppController() {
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

  const refreshFolders = useCallback((clearOnError = false) => {
    void listSearchFolders()
      .then(setFolders)
      .catch(() => {
        if (clearOnError) setFolders([]);
      });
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

  return {
    items,
    loading,
    loadingMore,
    hasMore,
    importing,
    libraryError,
    importProgress,
    lastReport,
    clearImportReport,
    refresh,
    loadMoreImages,
    importBlocked,
    search,
    ocr,
    capture,
    resolved,
    toggleTheme,
    t,
    firstRunSetup,
    selected,
    setSelected,
    selectedIds,
    activeNav,
    setActiveNav,
    groupsSubTab,
    setGroupsSubTab,
    settingsSection,
    setSettingsSection,
    railCollapsed,
    setRailCollapsed,
    showImportSheet,
    setShowImportSheet,
    gridCompact,
    setGridCompact,
    showShare,
    setShowShare,
    showQr,
    setShowQr,
    sharePaths,
    shareInitialMode,
    showAndroidFolders,
    setShowAndroidFolders,
    faceSearchEnabled,
    shareChooserOpen,
    shareChooserPaths,
    shareChooserTitle,
    folders,
    stats,
    searchInputRef,
    refreshStats,
    refreshFolders,
    copyOcrDiagnostics,
    chooseFolder,
    choosePhotos,
    clearSelection,
    shareSelected,
    shareFolder,
    handleSelectShareMode,
    toggleSelect,
    openImage,
    selectAll,
    findSimilar,
    chooseImageForSearch,
    openSearchResult,
    goNav,
    searchActive,
    visualActive,
    themeTarget,
    indexedCount,
    totalCount,
  };
}
