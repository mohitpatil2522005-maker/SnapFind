//! One-time "set up on-device models" dialog.
//!
//! Two entry points, one component: the first-run popup after the auth gate
//! unlocks, and Settings → Advanced → "Open model setup". It downloads the
//! models that actually have a verified source (CLIP and the InsightFace pair)
//! and says plainly when a model is not available in this build instead of
//! faking a download (docs/first-run-auth-and-model-setup-plan.md D5).

import { useEffect, useState, type ReactNode } from 'react';
import { useSelector } from '@legendapp/state/react';

import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ProgressBar } from '@/components/settings/controls/ProgressBar';
import { AlertTriangleIcon, CheckIcon, EyeIcon, FaceIcon, TypeIcon } from '@/components/ui/icons';
import {
  MODEL_REGISTRY,
  modelDownloads,
  modelState,
  refreshModel,
  startModelDownload,
} from '@/state/model-downloads';
import { downloadFaceModels, faces$, refreshFaceModels } from '@/state/faces';

const CLIP_ID = 'clip-vit-base-patch16';
const EMBEDDING_ID = 'embeddinggemma-2-text';

export interface ModelSetupDialogProps {
  open: boolean;
  /** Skip, Close or Done. The caller persists `model_setup_done`. */
  onDismiss: () => void;
}

type RowStatus = 'installed' | 'downloading' | 'unavailable' | 'missing';

export function ModelSetupDialog({ open, onDismiss }: ModelSetupDialogProps) {
  const { t, fmt } = useI18n();
  const models = useSelector(() => modelDownloads.get());
  const faceModels = useSelector(() => faces$.models.get());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clip = models[CLIP_ID] ?? modelState(CLIP_ID);
  const embedding = models[EMBEDDING_ID] ?? modelState(EMBEDDING_ID);
  const embeddingAvailable = embedding.downloadAvailable;
  const embeddingInstalled = embedding.status === 'installed';
  const clipInstalled = clip.status === 'installed';
  const faceInstalled = faceModels.ready;

  const availableGroups = 2 + (embeddingAvailable ? 1 : 0);
  const installedGroups =
    (clipInstalled ? 1 : 0) + (faceInstalled ? 1 : 0) + (embeddingInstalled ? 1 : 0);
  const allDone = availableGroups > 0 && installedGroups >= availableGroups;

  useEffect(() => {
    if (!open) return;
    setError(null);
    void refreshModel(CLIP_ID);
    void refreshModel(EMBEDDING_ID);
    void refreshFaceModels();
  }, [open]);

  const downloadAll = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    let firstFailure: string | null = null;

    try {
      await refreshModel(CLIP_ID);
      if (modelState(CLIP_ID).status !== 'installed') {
        await startModelDownload(CLIP_ID);
        const after = modelState(CLIP_ID);
        if (after.status !== 'installed') {
          firstFailure = after.error ?? t('setup.failed');
        }
      }

      await refreshFaceModels();
      if (!faces$.models.ready.get()) {
        const ok = await downloadFaceModels();
        if (!ok) firstFailure ??= faces$.models.error.get() ?? t('setup.failed');
      }

      await refreshModel(EMBEDDING_ID);
      const emb = modelState(EMBEDDING_ID);
      if (emb.downloadAvailable && emb.status !== 'installed') {
        await startModelDownload(EMBEDDING_ID);
        const afterEmb = modelState(EMBEDDING_ID);
        if (afterEmb.status !== 'installed') {
          firstFailure ??= afterEmb.error ?? t('setup.failed');
        }
      }
    } catch (err) {
      firstFailure ??= err instanceof Error ? err.message : String(err);
    } finally {
      setBusy(false);
      if (firstFailure) setError(t('setup.error', { message: firstFailure }));
    }
  };

  const clipStatus: RowStatus = clipInstalled
    ? 'installed'
    : clip.status === 'downloading'
      ? 'downloading'
      : 'missing';
  const faceStatus: RowStatus = faceInstalled
    ? 'installed'
    : faceModels.downloading
      ? 'downloading'
      : 'missing';
  const embeddingStatus: RowStatus = embeddingInstalled
    ? 'installed'
    : embeddingAvailable
      ? embedding.status === 'downloading'
        ? 'downloading'
        : 'missing'
      : 'unavailable';

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Never dismiss mid-download: the transfers keep running and a closed
        // dialog would hide whether they succeeded.
        if (!next && !busy) onDismiss();
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-xl gap-0 overflow-y-auto p-0">
        <DialogHeader className="border-b border-slate-200 p-6 dark:border-slate-800">
          <DialogTitle className="text-xl">{t('setup.title')}</DialogTitle>
          <DialogDescription className="leading-relaxed">{t('setup.subtitle')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3 p-6">
          <ModelRow
            icon={<EyeIcon />}
            title={t('setup.clipTitle')}
            description={t('setup.clipDesc')}
            size={fmt.bytes(clip.totalBytes || MODEL_REGISTRY[0].fallbackTotalBytes)}
            status={clipStatus}
            progress={
              clipStatus === 'downloading'
                ? { value: clip.downloadedBytes, max: Math.max(1, clip.totalBytes) }
                : null
            }
            progressLabel={t('setup.downloading')}
          />
          <ModelRow
            icon={<TypeIcon />}
            title={t('setup.embeddingTitle')}
            description={t('setup.embeddingDesc')}
            size={fmt.bytes(embedding.totalBytes || MODEL_REGISTRY[1].fallbackTotalBytes)}
            status={embeddingStatus}
            progress={
              embeddingStatus === 'downloading'
                ? { value: embedding.downloadedBytes, max: Math.max(1, embedding.totalBytes) }
                : null
            }
            progressLabel={t('setup.downloading')}
          />
          <ModelRow
            icon={<FaceIcon />}
            title={t('setup.faceTitle')}
            description={t('setup.faceDesc')}
            size={
              faceModels.totalBytes > 0
                ? fmt.bytes(faceModels.totalBytes)
                : fmt.bytes(16_923_827 + 174_383_860)
            }
            status={faceStatus}
            progress={
              faceStatus === 'downloading'
                ? { value: faceModels.downloadedBytes, max: Math.max(1, faceModels.totalBytes) }
                : null
            }
            progressLabel={t('setup.downloading')}
          />

          {allDone ? (
            <p
              role="status"
              className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
            >
              <CheckIcon className="size-4 shrink-0" />
              {t('setup.allDone')}
            </p>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/40 dark:text-rose-300"
            >
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
              {error}
            </p>
          ) : null}
        </div>

        <div className="space-y-3 border-t border-slate-200 p-6 dark:border-slate-800">
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {t('setup.localNote')}
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {!allDone ? (
              <Button variant="secondary" onClick={onDismiss} disabled={busy}>
                {t('setup.skip')}
              </Button>
            ) : null}
            {allDone ? (
              <Button onClick={onDismiss}>{t('setup.done')}</Button>
            ) : (
              <Button onClick={() => void downloadAll()} disabled={busy}>
                {busy ? t('setup.downloadingAll') : t('setup.downloadAll')}
              </Button>
            )}
          </div>
          <p className="text-center text-xs text-slate-400 sm:text-end dark:text-slate-500">
            {t('setup.manageHint')}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ModelRow({
  icon,
  title,
  description,
  size,
  status,
  progress,
  progressLabel,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  size: string;
  status: RowStatus;
  progress: { value: number; max: number } | null;
  progressLabel: string;
}) {
  const { t } = useI18n();
  const statusLabel =
    status === 'installed'
      ? t('setup.installed')
      : status === 'downloading'
        ? t('setup.downloading')
        : status === 'unavailable'
          ? t('setup.unavailable')
          : t('setup.notInstalled');

  const statusClass =
    status === 'installed'
      ? 'text-emerald-600 dark:text-emerald-400'
      : status === 'unavailable'
        ? 'text-slate-400 dark:text-slate-500'
        : status === 'downloading'
          ? 'text-indigo-600 dark:text-indigo-400'
          : 'text-slate-500 dark:text-slate-400';

  return (
    <div className="rounded-xl border border-slate-200 p-4 dark:border-slate-800">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 shrink-0 text-slate-400">{icon}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <p className="text-sm font-medium">{title}</p>
            <p className={`text-xs font-medium ${statusClass}`}>
              {status === 'installed' ? (
                <span className="inline-flex items-center gap-1">
                  <CheckIcon className="size-3.5" />
                  {statusLabel}
                </span>
              ) : (
                statusLabel
              )}
            </p>
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            {description}
          </p>
          <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">{size}</p>
          {progress ? (
            <div className="mt-2">
              <ProgressBar value={progress.value} max={progress.max} label={progressLabel} />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
