//! "Copy photos" dialog: pick a destination folder, then copy the originals
//! there. The originals are never moved — the backend only reads them — and
//! system folders (drive roots, `C:\Windows`, …) need an explicit second
//! confirmation before anything is written.

import { useSelector } from '@legendapp/state/react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';

import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils/cn';
import {
  cancelSystemCopy,
  closeCopyDialog,
  confirmSystemCopy,
  copy$,
  runCopy,
  setCopyDestination,
  setCopyOverwrite,
} from '@/state/copy';
import type { CopyIssue } from '@/lib/db/types';

function issueLabel(t: ReturnType<typeof useI18n>['t'], issue: CopyIssue): string {
  const name = issue.sourcePath.split(/[\\/]/).pop() ?? issue.sourcePath;
  const reason = t(`copy.reason.${issue.reason}`);
  return issue.detail ? `${name} — ${reason} (${issue.detail})` : `${name} — ${reason}`;
}

export interface CopyPhotosDialogProps {
  /** Called when at least one file was copied (the selection is spent). */
  onCopied?: (count: number) => void;
}

export function CopyPhotosDialog({ onCopied }: CopyPhotosDialogProps) {
  const { t } = useI18n();
  const open = useSelector(() => copy$.open.get());
  const ids = useSelector(() => copy$.ids.get());
  const destination = useSelector(() => copy$.destination.get());
  const overwrite = useSelector(() => copy$.overwrite.get());
  const busy = useSelector(() => copy$.busy.get());
  const error = useSelector(() => copy$.error.get());
  const report = useSelector(() => copy$.report.get());
  const needsConfirmation = useSelector(() => copy$.needsConfirmation.get());
  const restrictedReason = useSelector(() => copy$.restrictedReason.get());

  if (!open) return null;

  const chooseDestination = async (): Promise<void> => {
    const picked = await openDialog({
      directory: true,
      multiple: false,
      title: t('copy.chooseFolder'),
    });
    if (typeof picked === 'string') setCopyDestination(picked);
  };

  const close = (): void => {
    const copied = report?.copied.length ?? 0;
    closeCopyDialog();
    if (copied > 0) onCopied?.(copied);
  };

  const destinationName = destination?.split(/[\\/]/).filter(Boolean).slice(-1)[0] ?? null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="copy-photos-title"
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/50 p-4"
    >
      <div className="flex w-full max-w-lg flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="copy-photos-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              {t('copy.title')}
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              {t('copy.desc', { count: ids.length })}
            </p>
          </div>
          <button
            type="button"
            aria-label={t('copy.cancel')}
            onClick={close}
            className="rounded p-1 text-slate-400 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:hover:text-slate-200"
          >
            ✕
          </button>
        </div>

        <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            {t('copy.destination')}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="copy-destination"
              className="min-w-0 flex-1 truncate text-sm text-slate-700 dark:text-slate-200"
              title={destination ?? undefined}
            >
              {destination ?? t('copy.noDestination')}
            </span>
            <Button size="sm" variant="secondary" onClick={() => void chooseDestination()}>
              {t('copy.chooseFolder')}
            </Button>
          </div>
          {destinationName ? <p className="text-[11px] text-slate-400">{destinationName}</p> : null}
          <label className="mt-1 flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={overwrite}
              onChange={(event) => setCopyOverwrite(event.target.checked)}
              className="mt-0.5 size-4 accent-indigo-600"
            />
            <span>
              {t('copy.overwrite')}
              <span className="mt-0.5 block text-[11px] text-slate-400">
                {t('copy.overwriteHint')}
              </span>
            </span>
          </label>
        </div>

        {needsConfirmation ? (
          <div
            role="alertdialog"
            aria-labelledby="copy-confirm-title"
            className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <strong id="copy-confirm-title" className="text-sm font-semibold">
              {t('copy.confirmTitle')}
            </strong>
            <p>
              {restrictedReason === 'drive_root'
                ? t('copy.confirm.drive_root')
                : t('copy.confirm.system_directory')}{' '}
              {t('copy.confirmBody', { path: destination ?? '' })}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="danger" onClick={() => void confirmSystemCopy()}>
                {t('copy.confirmYes')}
              </Button>
              <Button size="sm" variant="secondary" onClick={cancelSystemCopy}>
                {t('copy.cancel')}
              </Button>
            </div>
          </div>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {t('copy.error', { message: error })}
          </p>
        ) : null}

        {report ? (
          <div
            data-testid="copy-report"
            className="flex flex-col gap-1 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700"
          >
            <strong className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('copy.done')}
            </strong>
            <p className="text-slate-600 dark:text-slate-300">
              {t('copy.summary', {
                copied: report.copied.length,
                failed: report.failed.length,
                skipped: report.skipped.length,
              })}
            </p>
            {report.failed.length > 0 || report.skipped.length > 0 ? (
              <div className="mt-1">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {t('copy.partialFailures')}
                </p>
                <ul className="mt-1 max-h-32 overflow-auto text-xs text-slate-500 dark:text-slate-400">
                  {[...report.failed, ...report.skipped].map((issue) => (
                    <li key={`${issue.reason}-${issue.imageId}`} className="truncate">
                      {issueLabel(t, issue)}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            {report.copied.some((file) => !file.sourceUnchanged) ? (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                {t('copy.sourceChanged')}
              </p>
            ) : (
              <p className="text-xs text-slate-400">{t('copy.originalsIntact')}</p>
            )}
            {report.copied.some((file) => file.renamed) ? (
              <p className="text-xs text-slate-400">
                {t('copy.renamed', {
                  name:
                    report.copied
                      .find((file) => file.renamed)
                      ?.destinationPath.split(/[\\/]/)
                      .pop() ?? '',
                })}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className={cn('flex justify-end gap-2')}>
          <Button size="sm" variant="secondary" onClick={close}>
            {report ? t('copy.close') : t('copy.cancel')}
          </Button>
          {!report && !needsConfirmation ? (
            <Button
              size="sm"
              data-testid="copy-start"
              onClick={() => void runCopy()}
              disabled={busy || ids.length === 0 || !destination}
            >
              {busy ? t('copy.working') : t('copy.start')}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
