import { useEffect, useRef, useState } from 'react';
import { useSelector } from '@legendapp/state/react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { openUrl } from '@tauri-apps/plugin-opener';

import { Button } from '@/components/ui/button';
import { CopyIcon, FolderOpenIcon, ShareIcon, UsersIcon } from '@/components/ui/icons';
import { Switch } from '@/components/ui/switch';
import { useI18n } from '@/lib/i18n';
import { drawQr } from '@/lib/qr';
import { filenameFromPath } from '@/lib/share/gallery';
import { haltStudioLanShare, launchStudioLanShare, share$ } from '@/state/share';
import { getLanShareStatus, type LanShareStatus } from '@/tauri/share';

export interface StudioLanSharePanelProps {
  initialPaths?: string[];
}

export function StudioLanSharePanel({ initialPaths }: StudioLanSharePanelProps) {
  const { t } = useI18n();
  const pendingPaths = useSelector(() => share$.pendingPaths.get());
  const pendingTitle = useSelector(() => share$.pendingTitle.get());
  const pendingStudioName = useSelector(() => share$.pendingStudioName.get());
  const lanStatus = useSelector(() => share$.lanStatus.get());
  const lanBusy = useSelector(() => share$.lanBusy.get());
  const lanError = useSelector(() => share$.lanError.get());

  const [paths, setPaths] = useState<string[]>(() =>
    initialPaths && initialPaths.length > 0 ? initialPaths : pendingPaths,
  );
  const [title, setTitle] = useState(() => pendingTitle);
  const [studioName, setStudioName] = useState(() => pendingStudioName);
  const [pin, setPin] = useState('');
  const [allowSelection, setAllowSelection] = useState(true);
  const [copied, setCopied] = useState(false);
  const [runningStatus, setRunningStatus] = useState<LanShareStatus | null>(lanStatus);
  const qrCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (initialPaths && initialPaths.length > 0) {
      setPaths(initialPaths);
    } else if (pendingPaths.length > 0) {
      setPaths(pendingPaths);
    }
  }, [initialPaths, pendingPaths]);

  useEffect(() => {
    if (pendingTitle) setTitle(pendingTitle);
  }, [pendingTitle]);

  useEffect(() => {
    if (pendingStudioName) setStudioName(pendingStudioName);
  }, [pendingStudioName]);

  useEffect(() => {
    setRunningStatus(lanStatus);
  }, [lanStatus]);

  useEffect(() => {
    if (runningStatus?.running && runningStatus.url && qrCanvasRef.current) {
      void drawQr(qrCanvasRef.current, runningStatus.url, { width: 168, margin: 2 }).catch(
        () => undefined,
      );
    }
  }, [runningStatus?.running, runningStatus?.url]);

  // Poll live client picks while LAN server is running.
  useEffect(() => {
    if (!runningStatus?.running) return;
    const timer = window.setInterval(() => {
      void getLanShareStatus()
        .then((status) => {
          setRunningStatus(status);
          share$.lanStatus.set(status);
        })
        .catch(() => undefined);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [runningStatus?.running]);

  const addFiles = async () => {
    try {
      const picked = await openDialog({
        multiple: true,
        title: t('share.uploadPhotos'),
      });
      if (Array.isArray(picked)) {
        setPaths((prev) => Array.from(new Set([...prev, ...picked])));
      } else if (typeof picked === 'string' && picked) {
        setPaths((prev) => Array.from(new Set([...prev, picked])));
      }
    } catch {
      // Dialog cancelled or unavailable in browser mode.
    }
  };

  const startServer = async () => {
    if (paths.length === 0) return;
    const status = await launchStudioLanShare({
      paths,
      title: title.trim() || 'Studio Gallery',
      studioName: studioName.trim() || undefined,
      pin: pin.trim() || undefined,
      ttlMinutes: 240,
    });
    if (status) setRunningStatus(status);
  };

  const stopServer = async () => {
    await haltStudioLanShare();
    setRunningStatus(null);
  };

  const copyUrl = async () => {
    const url = runningStatus?.url;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable.
    }
  };

  const openInBrowser = async () => {
    const url = runningStatus?.url;
    if (!url) return;
    try {
      await openUrl(url);
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const selections = runningStatus?.selections ?? [];

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-sf-line bg-sf-card p-5 text-sf-text">
      <div>
        <h2 className="text-lg font-semibold">{t('share.lanTitle')}</h2>
        <p className="mt-1 text-sm text-sf-muted">{t('share.lanIntro')}</p>
      </div>

      {lanError ? (
        <p role="alert" className="rounded-lg bg-sf-danger/15 px-3 py-2 text-sm text-sf-danger">
          {lanError}
        </p>
      ) : null}

      {!runningStatus?.running ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium text-sf-secondary">
              {t('share.reviewPhotos', { count: paths.length })}
            </span>
            <Button variant="secondary" size="sm" onClick={() => void addFiles()}>
              <FolderOpenIcon className="size-3.5" />
              {t('share.uploadPhotos')}
            </Button>
          </div>

          {paths.length > 0 ? (
            <ul className="max-h-40 divide-y divide-sf-line overflow-y-auto rounded-xl border border-sf-line bg-sf-field">
              {paths.map((p) => (
                <li key={p} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs">
                  <span className="truncate font-mono text-sf-text">{filenameFromPath(p)}</span>
                  <button
                    type="button"
                    aria-label={t('share.removePhoto')}
                    onClick={() => setPaths((prev) => prev.filter((x) => x !== p))}
                    className="text-sf-muted hover:text-sf-danger"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          <div className="grid gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('gallery.newTitlePlaceholder')}
              aria-label={t('gallery.newTitlePlaceholder')}
              className="rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
            />
            <input
              type="text"
              value={studioName}
              onChange={(e) => setStudioName(e.target.value)}
              placeholder={t('share.studioNamePlaceholder')}
              aria-label={t('share.studioNamePlaceholder')}
              className="rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
            />
          </div>

          <input
            type="password"
            inputMode="numeric"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, '').slice(0, 8))}
            placeholder={t('share.pinPlaceholder')}
            aria-label={t('share.pinPlaceholder')}
            className="rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
          />

          <label className="flex items-center justify-between gap-2 text-xs text-sf-secondary">
            <span>{t('share.allowSelection')}</span>
            <Switch checked={allowSelection} onCheckedChange={setAllowSelection} />
          </label>

          <Button disabled={lanBusy || paths.length === 0} onClick={() => void startServer()}>
            <ShareIcon className="size-4" />
            {t('share.lanStart')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col items-center gap-4 rounded-xl border border-sf-positive/40 bg-sf-positive/10 p-4 sm:flex-row sm:items-start">
            <div className="rounded-xl bg-white p-2">
              <canvas
                ref={qrCanvasRef}
                role="img"
                aria-label={t('share.scanHint')}
                className="block rounded-lg"
              />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-2.5">
              <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-sf-positive/20 px-2.5 py-0.5 text-xs font-semibold text-sf-positive">
                {t('share.lanRunning')} · {runningStatus.fileCount}
              </span>
              <p className="break-all rounded-lg border border-sf-line bg-sf-card px-3 py-2 font-mono text-xs text-sf-text">
                {runningStatus.url}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => void copyUrl()}>
                  <CopyIcon className="size-3.5" />
                  {copied ? t('share.copied') : t('share.copyLink')}
                </Button>
                <Button variant="secondary" size="sm" onClick={() => void openInBrowser()}>
                  {t('share.lanOpenBrowser')}
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  disabled={lanBusy}
                  onClick={() => void stopServer()}
                >
                  {t('share.lanStop')}
                </Button>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-sf-line bg-sf-field p-4">
            <div className="mb-2 flex items-center gap-2">
              <UsersIcon className="size-4 text-sf-accent" />
              <h3 className="text-sm font-semibold text-sf-text">{t('share.tabSelections')}</h3>
            </div>
            {selections.length === 0 ? (
              <p className="text-xs text-sf-muted">{t('share.lanWaitingPicks')}</p>
            ) : (
              <div className="space-y-2">
                <ul className="max-h-40 space-y-1 overflow-y-auto text-xs text-sf-secondary">
                  {selections.map((s) => (
                    <li
                      key={s.clientName}
                      className="rounded-lg border border-sf-line bg-sf-card px-3 py-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sf-text">{s.clientName}</span>
                        <span className="text-sf-muted">{s.selectedFilenames.length}</span>
                      </div>
                      <p className="mt-1 truncate font-mono text-[11px]">
                        {s.selectedFilenames.join(', ')}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
