import { useEffect, useMemo, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { CheckIcon, ShareIcon, TrashIcon } from '@/components/ui/icons';
import { Switch } from '@/components/ui/switch';
import { useI18n } from '@/lib/i18n';
import { getSupabase } from '@/lib/supabase';
import { filenameFromPath } from '@/lib/share/gallery';
import { GALLERY_UPLOAD_PROGRESS_EVENT, listenGalleryUploadProgress } from '@/tauri/events';
import { uploadGalleryPhotos } from '@/tauri/share';

export interface GalleryUploadProps {
  galleryId: string;
  accessToken: string;
  galleryTitle?: string;
  shareUrl?: string;
  paths?: string[];
  /** When true, shows explicit Review & Confirm UI before uploading. */
  requireConfirmation?: boolean;
  /** Initial GPS-strip toggle state (privacy-safe default: true). */
  defaultStripGps?: boolean;
  onUploaded?: () => void;
}

export function GalleryUpload({
  galleryId,
  accessToken,
  galleryTitle,
  shareUrl,
  paths,
  requireConfirmation = false,
  defaultStripGps = true,
  onUploaded,
}: GalleryUploadProps) {
  const { t } = useI18n();
  const [queue, setQueue] = useState<string[]>(() => paths ?? []);
  const [stripGps, setStripGps] = useState(defaultStripGps);
  const [chapterName, setChapterName] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{
    uploaded: number;
    total: number;
    percent: number;
  } | null>(null);
  const [uploadedCount, setUploadedCount] = useState(0);
  const [failed, setFailed] = useState<Array<{ path: string; reason: string }>>([]);
  const [copiedLink, setCopiedLink] = useState(false);
  const autoUploadedRef = useRef(false);

  useEffect(() => {
    setQueue(paths ?? []);
    autoUploadedRef.current = false;
    setUploadedCount(0);
    setFailed([]);
    setProgress(null);
  }, [paths, galleryId]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    void listenGalleryUploadProgress((payload) => {
      if (!active) return;
      if (payload.galleryId && payload.galleryId !== galleryId) return;
      setProgress({
        uploaded: payload.uploadedCount,
        total: payload.totalCount,
        percent: payload.percent,
      });
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [galleryId]);

  const runUpload = async (targetPaths: string[]) => {
    if (targetPaths.length === 0) return;
    setBusy(true);
    setFailed([]);
    setProgress({ uploaded: 0, total: targetPaths.length, percent: 0 });
    try {
      const cleanChapter = chapterName.trim() || undefined;
      const hasCustomOptions = !stripGps || cleanChapter !== undefined;
      const result = hasCustomOptions
        ? await uploadGalleryPhotos(galleryId, accessToken, targetPaths, {
            stripGps,
            chapterName: cleanChapter,
          })
        : await uploadGalleryPhotos(galleryId, accessToken, targetPaths);

      const newPhotos = result.photos ?? [];
      const newFailed = result.failed ?? [];
      setUploadedCount((prev) => prev + (result.uploaded || newPhotos.length));
      setFailed(newFailed);
      setProgress({
        uploaded: result.uploaded || newPhotos.length,
        total: targetPaths.length,
        percent: 100,
      });

      if (newPhotos.length > 0) {
        try {
          const supabase = await getSupabase();
          await supabase.from('photos').insert(
            newPhotos.map((p) => ({
              gallery_id: galleryId,
              storage_path: p.storage_path,
              thumb_path: p.thumb_path,
              filename: p.filename,
              chapter_name: p.chapterName ?? cleanChapter ?? null,
              file_size_bytes: p.size_bytes ?? null,
              width: p.width ?? null,
              height: p.height ?? null,
              mime: p.mime ?? null,
            })),
          );
        } catch {
          // Storage upload succeeded; metadata sync failure is non-fatal for UI confirmation.
        }
        setQueue([]);
        onUploaded?.();
      }
    } finally {
      setBusy(false);
    }
  };

  // Auto-upload pre-selected paths once when confirmation is not required.
  useEffect(() => {
    if (!paths || paths.length === 0 || requireConfirmation) return;
    if (autoUploadedRef.current) return;
    autoUploadedRef.current = true;
    void runUpload(paths);
    // Deliberately omit `busy` so settling never triggers a second upload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paths, galleryId, accessToken, requireConfirmation]);

  const removeQueued = (path: string) => {
    setQueue((prev) => prev.filter((p) => p !== path));
  };

  const retryFailed = () => {
    const retryPaths = failed.map((f) => f.path);
    void runUpload(retryPaths);
  };

  const copyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard unavailable.
    }
  };

  const summaryLabel = useMemo(() => {
    if (busy && progress) {
      return t('share.uploadCount', { uploaded: progress.uploaded, total: progress.total });
    }
    if (uploadedCount > 0 && queue.length === 0 && failed.length === 0) {
      return t('share.photosReady', { count: uploadedCount });
    }
    return null;
  }, [busy, progress, uploadedCount, queue.length, failed.length, t]);

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-sf-line bg-sf-card p-5 text-sf-text">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{t('share.uploadPhotos')}</h2>
        {galleryTitle ? (
          <span className="truncate text-xs text-sf-muted">{galleryTitle}</span>
        ) : null}
      </div>

      {queue.length > 0 ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium text-sf-secondary">
            {t('share.reviewPhotos', { count: queue.length })}
          </p>
          <ul className="max-h-48 divide-y divide-sf-line overflow-y-auto rounded-xl border border-sf-line bg-sf-field">
            {queue.map((filePath) => (
              <li
                key={filePath}
                className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
              >
                <span className="truncate font-mono text-sf-text">
                  {filenameFromPath(filePath)}
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => removeQueued(filePath)}
                  aria-label={`${t('share.removePhoto')}: ${filenameFromPath(filePath)}`}
                  className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-sf-muted hover:bg-sf-card-hover hover:text-sf-danger"
                >
                  <TrashIcon className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>

          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              value={chapterName}
              disabled={busy}
              onChange={(e) => setChapterName(e.target.value)}
              placeholder={t('share.chapterPlaceholder')}
              aria-label={t('share.chapterPlaceholder')}
              className="rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-sm text-sf-text placeholder:text-sf-muted"
            />
            <label className="flex items-center justify-between gap-2 rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-xs text-sf-secondary">
              <span>{t('share.stripGps')}</span>
              <Switch checked={stripGps} onCheckedChange={setStripGps} disabled={busy} />
            </label>
          </div>

          {requireConfirmation ? (
            <Button disabled={busy || queue.length === 0} onClick={() => void runUpload(queue)}>
              <ShareIcon className="size-4" />
              {t('share.confirmUpload', { count: queue.length })}
            </Button>
          ) : null}
        </div>
      ) : null}

      {summaryLabel ? (
        <div className="space-y-2 rounded-xl border border-sf-line bg-sf-field p-3">
          <p aria-live="polite" className="text-sm font-medium text-sf-text">
            {summaryLabel}
          </p>
          {busy && progress && progress.total > 0 ? (
            <progress
              value={progress.uploaded}
              max={progress.total}
              aria-label={GALLERY_UPLOAD_PROGRESS_EVENT}
              className="h-2 w-full overflow-hidden rounded-full accent-sf-accent"
            />
          ) : null}
          {!busy && uploadedCount > 0 && failed.length === 0 && shareUrl ? (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="inline-flex items-center gap-1 text-xs text-sf-positive">
                <CheckIcon className="size-3.5" />
                {t('share.copied')}
              </span>
              <Button variant="secondary" size="sm" onClick={() => void copyLink()}>
                {copiedLink ? t('share.copied') : t('share.copyLink')}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {failed.length > 0 ? (
        <div className="space-y-2 rounded-xl border border-sf-danger/40 bg-sf-danger/10 p-3">
          <p className="text-sm font-medium text-sf-danger">
            {t('share.uploadCount', {
              uploaded: uploadedCount,
              total: uploadedCount + failed.length,
            })}
          </p>
          <ul className="max-h-32 space-y-1 overflow-y-auto text-xs text-sf-secondary">
            {failed.map((item) => (
              <li key={item.path} className="truncate">
                <span className="font-mono">{filenameFromPath(item.path)}</span>: {item.reason}
              </li>
            ))}
          </ul>
          <Button variant="secondary" size="sm" disabled={busy} onClick={retryFailed}>
            {t('share.retryFailed')}
          </Button>
        </div>
      ) : null}

      {queue.length === 0 && !busy && uploadedCount === 0 && failed.length === 0 ? (
        <p className="text-sm text-sf-muted">{t('share.intro')}</p>
      ) : null}
    </div>
  );
}
