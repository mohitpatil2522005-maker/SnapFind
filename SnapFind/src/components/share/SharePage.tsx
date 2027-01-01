import { useEffect, useMemo, useState } from 'react';
import { useSelector } from '@legendapp/state/react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';

import { Button } from '@/components/ui/button';
import { CloudIcon, DriveIcon, FolderOpenIcon } from '@/components/ui/icons';
import { Switch } from '@/components/ui/switch';
import { useOptionalAuth } from '@/components/auth/AuthProvider';
import { LoginScreen } from '@/components/share/LoginScreen';
import { GalleryList, normalizeGalleryRow } from '@/components/share/GalleryList';
import { GalleryDetailPanel } from '@/components/share/GalleryDetailPanel';
import { StudioLanSharePanel } from '@/components/share/StudioLanSharePanel';
import { useI18n } from '@/lib/i18n';
import { getAuthConfig, getSupabase } from '@/lib/supabase';
import { canShareCloudGalleries, daysRemaining } from '@/lib/billing';
import { buildOfflineGalleryHtml } from '@/lib/share/offline-html';
import { filenameFromPath, type GalleryRecord } from '@/lib/share/gallery';
import { clearPendingSharePaths, setShareMode, share$, type ShareMode } from '@/state/share';
import { openUpgradeDialog } from '@/state/upgrade';
import { collectFolderForGallery, exportOfflineHtmlGallery } from '@/tauri/share';

export interface SharePageProps {
  initialPaths?: string[];
  initialMode?: ShareMode;
}

export function SharePage({ initialPaths, initialMode }: SharePageProps = {}) {
  const { t } = useI18n();
  const auth = useOptionalAuth();
  const storeMode = useSelector(() => share$.mode.get());
  const storePendingPaths = useSelector(() => share$.pendingPaths.get());

  const [mode, setLocalMode] = useState<ShareMode>(() => initialMode ?? storeMode);
  const [galleries, setGalleries] = useState<GalleryRecord[]>([]);
  const [selectedGalleryId, setSelectedGalleryId] = useState<string | null>(null);
  const [loadingGalleries, setLoadingGalleries] = useState(false);
  const [accessToken, setAccessToken] = useState('');
  const [supabaseConfigured, setSupabaseConfigured] = useState(!(auth?.configMissing ?? false));
  const [supabaseUrl, setSupabaseUrl] = useState<string>(() => {
    const envUrl = (import.meta as { env?: Record<string, string | undefined> }).env
      ?.VITE_SUPABASE_URL;
    return envUrl ?? '';
  });

  // Offline Pendrive HTML Gallery state
  const activePaths = useMemo(() => {
    if (initialPaths && initialPaths.length > 0) return initialPaths;
    return storePendingPaths;
  }, [initialPaths, storePendingPaths]);
  const [offlinePaths, setOfflinePaths] = useState<string[]>(activePaths);
  const [offlineTitle, setOfflineTitle] = useState('');
  const [offlineStudioName, setOfflineStudioName] = useState('');
  const [offlineStripGps, setOfflineStripGps] = useState(true);
  const [offlineBusy, setOfflineBusy] = useState(false);
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null);
  const [offlineError, setOfflineError] = useState<string | null>(null);

  useEffect(() => {
    if (initialMode) setLocalMode(initialMode);
    else if (storeMode) setLocalMode(storeMode);
  }, [initialMode, storeMode]);

  useEffect(() => {
    if (activePaths.length > 0) {
      setOfflinePaths(activePaths);
    }
  }, [activePaths]);

  useEffect(() => {
    setSupabaseConfigured(!(auth?.configMissing ?? false));
  }, [auth?.configMissing]);

  useEffect(() => {
    void getAuthConfig()
      .then((cfg) => {
        setSupabaseConfigured(cfg.configured);
        if (cfg.url) setSupabaseUrl(cfg.url);
      })
      .catch(() => undefined);
  }, []);

  const changeMode = (next: ShareMode) => {
    setLocalMode(next);
    setShareMode(next);
  };

  const userId = auth?.userId ?? null;
  const cloudAllowed = canShareCloudGalleries(auth?.entitlement ?? null);

  useEffect(() => {
    if (!userId || !supabaseConfigured || mode !== 'cloud') return;
    let cancelled = false;
    setLoadingGalleries(true);
    void getSupabase()
      .then(async (supabase) => {
        const { data: sessionData } = await supabase.auth.getSession();
        if (!cancelled) {
          setAccessToken(sessionData.session?.access_token ?? '');
        }
        const { data, error } = await supabase
          .from('galleries')
          .select('*')
          .eq('user_id', userId)
          .order('created_at', { ascending: false });
        if (cancelled) return;
        if (!error && Array.isArray(data)) {
          const mapped = data.map((row) => normalizeGalleryRow(row as Record<string, unknown>));
          setGalleries(mapped);
          if (mapped.length > 0 && !selectedGalleryId) {
            setSelectedGalleryId(mapped[0].id);
          }
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoadingGalleries(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, supabaseConfigured, mode]);

  const selectedGallery = useMemo(
    () => galleries.find((g) => g.id === selectedGalleryId) ?? null,
    [galleries, selectedGalleryId],
  );

  const entitlementBanner = useMemo(() => {
    if (!userId || !auth?.entitlement) return null;
    const ent = auth.entitlement;
    const now = Date.now();
    const trialDays = daysRemaining(ent.trialEndsAt, now);
    const paidDays = daysRemaining(ent.currentPeriodEnd, now);
    if (ent.subscriptionStatus === 'active' && ent.tier !== 'free' && (paidDays ?? 0) > 0) {
      return ent.tier.toUpperCase();
    }
    if (trialDays !== null && trialDays > 0) {
      return t('share.trialDays', { days: trialDays });
    }
    return null;
  }, [userId, auth?.entitlement, t]);

  const addOfflineFiles = async () => {
    try {
      const picked = await openDialog({
        multiple: true,
        title: t('share.uploadPhotos'),
      });
      if (Array.isArray(picked)) {
        setOfflinePaths((prev) => Array.from(new Set([...prev, ...picked])));
      } else if (typeof picked === 'string' && picked) {
        setOfflinePaths((prev) => Array.from(new Set([...prev, picked])));
      }
    } catch {
      // Cancelled or browser mode.
    }
  };

  const addOfflineFolder = async () => {
    try {
      const folder = await openDialog({
        directory: true,
        multiple: false,
        title: t('library.import.chooseFolder'),
      });
      if (typeof folder === 'string' && folder) {
        const collected = await collectFolderForGallery(folder, true, true);
        setOfflinePaths((prev) => Array.from(new Set([...prev, ...collected.map((c) => c.path)])));
      }
    } catch {
      // Cancelled or browser mode.
    }
  };

  const runOfflineExport = async () => {
    if (offlinePaths.length === 0) return;
    setOfflineBusy(true);
    setOfflineNotice(null);
    setOfflineError(null);
    const resolvedTitle = offlineTitle.trim() || 'Studio Photo Gallery';
    const resolvedStudio = offlineStudioName.trim() || null;
    try {
      let destDir: string | null = null;
      try {
        const picked = await openDialog({
          directory: true,
          title: t('share.chooseDestination'),
        });
        if (typeof picked === 'string' && picked) {
          destDir = picked;
        }
      } catch {
        destDir = null;
      }

      if (destDir) {
        const report = await exportOfflineHtmlGallery(
          resolvedTitle,
          resolvedStudio,
          offlinePaths,
          destDir,
          offlineStripGps,
        );
        setOfflineNotice(
          t('share.offlineExported', { count: report.exported, path: report.htmlPath }),
        );
        clearPendingSharePaths();
      } else if (typeof document !== 'undefined') {
        const html = buildOfflineGalleryHtml(
          resolvedTitle,
          resolvedStudio,
          offlinePaths.map((p) => ({ filename: filenameFromPath(p), relativePath: p })),
        );
        const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'index.html';
        a.click();
        URL.revokeObjectURL(url);
        setOfflineNotice(
          t('share.offlineExported', { count: offlinePaths.length, path: 'index.html' }),
        );
      }
    } catch (err) {
      setOfflineError(err instanceof Error ? err.message : t('share.signInFailed'));
    } finally {
      setOfflineBusy(false);
    }
  };

  const hasPendingPaths = activePaths.length > 0;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4 text-sf-text">
      {/* Top Mode Switcher: Cloud Gallery | Studio Wi-Fi Share | Offline Pendrive */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label={t('share.title')}
          className="inline-flex flex-wrap gap-1 rounded-xl border border-sf-line bg-sf-card p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'cloud'}
            onClick={() => changeMode('cloud')}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-colors ${
              mode === 'cloud'
                ? 'bg-sf-accent text-sf-on-accent'
                : 'text-sf-secondary hover:text-sf-text'
            }`}
          >
            <CloudIcon className="size-3.5" />
            <span>{t('share.modeCloud')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'lan'}
            onClick={() => changeMode('lan')}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-colors ${
              mode === 'lan'
                ? 'bg-sf-accent text-sf-on-accent'
                : 'text-sf-secondary hover:text-sf-text'
            }`}
          >
            <DriveIcon className="size-3.5" />
            <span>{t('share.modeLan')}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'offline'}
            onClick={() => changeMode('offline')}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition-colors ${
              mode === 'offline'
                ? 'bg-sf-accent text-sf-on-accent'
                : 'text-sf-secondary hover:text-sf-text'
            }`}
          >
            <FolderOpenIcon className="size-3.5" />
            <span>{t('share.modeOffline')}</span>
          </button>
        </div>

        {entitlementBanner && mode === 'cloud' ? (
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-sf-positive/15 px-3 py-1 text-xs font-medium text-sf-positive">
              {entitlementBanner}
            </span>
            <Button variant="ghost" size="sm" onClick={() => void auth?.signOut()}>
              {t('share.signOut')}
            </Button>
          </div>
        ) : null}
      </div>

      {/* MODE 1: STUDIO LOCAL WI-FI BROWSER SHARE */}
      {mode === 'lan' ? <StudioLanSharePanel initialPaths={activePaths} /> : null}

      {/* MODE 2: OFFLINE PENDRIVE / USB HTML GALLERY */}
      {mode === 'offline' ? (
        <div className="flex flex-col gap-4 rounded-2xl border border-sf-line bg-sf-card p-5">
          <div>
            <h2 className="text-lg font-semibold">{t('share.offlineTitle')}</h2>
            <p className="mt-1 text-sm text-sf-muted">{t('share.offlineIntro')}</p>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              value={offlineTitle}
              onChange={(e) => setOfflineTitle(e.target.value)}
              placeholder={t('gallery.newTitlePlaceholder')}
              aria-label={t('gallery.newTitlePlaceholder')}
              className="rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
            />
            <input
              type="text"
              value={offlineStudioName}
              onChange={(e) => setOfflineStudioName(e.target.value)}
              placeholder={t('share.studioNamePlaceholder')}
              aria-label={t('share.studioNamePlaceholder')}
              className="rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-sf-secondary">
              {t('share.reviewPhotos', { count: offlinePaths.length })}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => void addOfflineFiles()}>
                {t('share.uploadPhotos')}
              </Button>
              <Button variant="outline" size="sm" onClick={() => void addOfflineFolder()}>
                <FolderOpenIcon className="size-3.5" />
                {t('library.import.chooseFolder')}
              </Button>
            </div>
          </div>

          {offlinePaths.length > 0 ? (
            <ul className="max-h-40 divide-y divide-sf-line overflow-y-auto rounded-xl border border-sf-line bg-sf-field">
              {offlinePaths.map((p) => (
                <li key={p} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs">
                  <span className="truncate font-mono text-sf-text">{filenameFromPath(p)}</span>
                  <button
                    type="button"
                    aria-label={t('share.removePhoto')}
                    onClick={() => setOfflinePaths((prev) => prev.filter((x) => x !== p))}
                    className="text-sf-muted hover:text-sf-danger"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          <label className="flex items-center justify-between gap-2 text-xs text-sf-secondary">
            <span>{t('share.stripGps')}</span>
            <Switch checked={offlineStripGps} onCheckedChange={setOfflineStripGps} />
          </label>

          {offlineNotice ? (
            <p className="rounded-lg bg-sf-positive/15 px-3 py-2 text-sm text-sf-positive">
              {offlineNotice}
            </p>
          ) : null}
          {offlineError ? (
            <p role="alert" className="rounded-lg bg-sf-danger/15 px-3 py-2 text-sm text-sf-danger">
              {offlineError}
            </p>
          ) : null}

          <Button
            disabled={offlineBusy || offlinePaths.length === 0}
            onClick={() => void runOfflineExport()}
          >
            <FolderOpenIcon className="size-4" />
            {t('share.offlineExportBtn')}
          </Button>
        </div>
      ) : null}

      {/* MODE 3: CLOUD PHOTOGRAPHER GALLERIES */}
      {mode === 'cloud' ? (
        !supabaseConfigured ? (
          <div className="space-y-3 rounded-2xl border border-sf-line bg-sf-card p-5">
            <h2 className="text-lg font-semibold">{t('share.notConfigured')}</h2>
            <p className="text-sm text-sf-muted">{t('share.notConfiguredDesc')}</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => changeMode('lan')}>{t('share.modeLan')}</Button>
              <Button variant="secondary" onClick={() => changeMode('offline')}>
                {t('share.modeOffline')}
              </Button>
            </div>
          </div>
        ) : !userId ? (
          <LoginScreen onUseLocalShare={() => changeMode('lan')} />
        ) : !cloudAllowed ? (
          <div className="space-y-3 rounded-2xl border border-sf-line bg-sf-card p-5">
            <h2 className="text-lg font-semibold">{t('share.trialExpired')}</h2>
            <p className="text-sm text-sf-muted">{t('share.trialExpiredDesc')}</p>
            <div className="flex flex-wrap gap-2">
              <Button onClick={openUpgradeDialog}>{t('billing.subscribe')}</Button>
              <Button variant="secondary" onClick={() => changeMode('lan')}>
                {t('share.modeLan')}
              </Button>
              <Button variant="outline" onClick={() => changeMode('offline')}>
                {t('share.modeOffline')}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-sf-muted">{t('share.intro')}</p>
            <div className="grid gap-4 lg:grid-cols-12">
              <div className="lg:col-span-5">
                <GalleryList
                  galleries={galleries}
                  selectedId={selectedGalleryId}
                  userId={userId}
                  supabaseUrl={supabaseUrl}
                  loading={loadingGalleries}
                  onSelect={(id) => setSelectedGalleryId(id)}
                  onCreated={(gallery) => {
                    setGalleries((prev) => [gallery, ...prev]);
                    setSelectedGalleryId(gallery.id);
                  }}
                  onDeleted={(id) => {
                    setGalleries((prev) => prev.filter((g) => g.id !== id));
                    if (selectedGalleryId === id) setSelectedGalleryId(null);
                  }}
                  onUpdated={(updated) => {
                    setGalleries((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
                  }}
                />
              </div>
              <div className="lg:col-span-7">
                {selectedGallery ? (
                  <GalleryDetailPanel
                    gallery={selectedGallery}
                    accessToken={accessToken}
                    supabaseUrl={supabaseUrl}
                    pendingUploadPaths={hasPendingPaths ? activePaths : undefined}
                    requireConfirmation={hasPendingPaths}
                    onPendingConsumed={() => clearPendingSharePaths()}
                    onGalleryUpdated={(updated) => {
                      setGalleries((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
                    }}
                  />
                ) : (
                  <div className="space-y-2 rounded-2xl border border-sf-line bg-sf-card p-5">
                    <h3 className="text-base font-semibold">{t('gallery.create')}</h3>
                    <p className="text-sm text-sf-muted">
                      {hasPendingPaths
                        ? t('share.reviewPhotos', { count: activePaths.length })
                        : t('gallery.newTitlePlaceholder')}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )
      ) : null}
    </div>
  );
}
