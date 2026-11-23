//! "Copy look-alike photos into folders" dialog.
//!
//! Starts from a visual search: the backend plans how the matches split into
//! look-alike folders (dry run), the user picks a top folder, confirms it if it
//! is a system location, and each group is then copied into its own sub-folder.
//! Originals are never moved.

import { useSelector } from '@legendapp/state/react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';

import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import {
  cancelGroupConfirm,
  closeGroupCopy,
  confirmGroupCopy,
  groupCopy$,
  runGroupCopy,
  setGroupDestination,
  setGroupOverwrite,
} from '@/state/group-copy';

export interface GroupCopyDialogProps {
  /** Called after a run that copied at least one file. */
  onCopied?: (count: number) => void;
}

export function GroupCopyDialog({ onCopied }: GroupCopyDialogProps) {
  const { t, fmt } = useI18n();
  const open = useSelector(() => groupCopy$.open.get());
  const imageIds = useSelector(() => groupCopy$.imageIds.get());
  const destination = useSelector(() => groupCopy$.destination.get());
  const overwrite = useSelector(() => groupCopy$.overwrite.get());
  const planning = useSelector(() => groupCopy$.planning.get());
  const plan = useSelector(() => groupCopy$.plan.get());
  const planError = useSelector(() => groupCopy$.planError.get());
  const busy = useSelector(() => groupCopy$.busy.get());
  const report = useSelector(() => groupCopy$.report.get());
  const error = useSelector(() => groupCopy$.error.get());
  const needsConfirmation = useSelector(() => groupCopy$.needsConfirmation.get());
  const restrictedReason = useSelector(() => groupCopy$.restrictedReason.get());

  if (!open) return null;

  const chooseDestination = async (): Promise<void> => {
    const picked = await openDialog({
      directory: true,
      multiple: false,
      title: t('copy.chooseFolder'),
    });
    if (typeof picked === 'string') setGroupDestination(picked);
  };

  const copiedTotal = report?.folders.reduce((sum, folder) => sum + folder.copied.length, 0) ?? 0;
  const failedTotal =
    report?.folders.reduce(
      (sum, folder) => sum + folder.failed.length + folder.skipped.length,
      0,
    ) ?? 0;

  const close = (): void => {
    closeGroupCopy();
    if (copiedTotal > 0) onCopied?.(copiedTotal);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="group-copy-title"
      data-testid="group-copy-dialog"
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/50 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-xl flex-col gap-4 overflow-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="group-copy-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              {t('groupcopy.title')}
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              {t('groupcopy.desc', { count: imageIds.length })}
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
              data-testid="group-copy-destination"
              className="min-w-0 flex-1 truncate text-sm text-slate-700 dark:text-slate-200"
              title={destination ?? undefined}
            >
              {destination ?? t('copy.noDestination')}
            </span>
            <Button size="sm" variant="secondary" onClick={() => void chooseDestination()}>
              {t('copy.chooseFolder')}
            </Button>
          </div>
          <label className="mt-1 flex items-start gap-2 text-sm text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={overwrite}
              onChange={(event) => setGroupOverwrite(event.target.checked)}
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

        <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
            {t('groupcopy.preview')}
          </span>
          {planning ? (
            <p role="status" className="text-slate-500 dark:text-slate-400">
              {t('groupcopy.planning')}
            </p>
          ) : null}
          {planError ? (
            <p role="alert" className="text-rose-700 dark:text-rose-300">
              {t('groupcopy.planFailed', { message: planError })}
            </p>
          ) : null}
          {plan ? (
            <>
              <ul data-testid="group-copy-plan" className="flex flex-col gap-1">
                {plan.folders.map((folder) => (
                  <li
                    key={folder.name}
                    className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2 py-1.5 dark:bg-slate-800/60"
                  >
                    <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                      {folder.name}
                    </span>
                    <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">
                      {t('groupcopy.photoCount', { count: folder.imageIds.length })}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-slate-400">
                {t('groupcopy.threshold', { percent: fmt.percent(plan.threshold) })}
              </p>
              {plan.ungrouped > 0 ? (
                <p className="text-[11px] text-slate-400">{t('groupcopy.otherHint')}</p>
              ) : null}
            </>
          ) : null}
        </div>

        {needsConfirmation ? (
          <div
            role="alertdialog"
            aria-labelledby="group-copy-confirm"
            className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <strong id="group-copy-confirm" className="text-sm font-semibold">
              {t('copy.confirmTitle')}
            </strong>
            <p>
              {restrictedReason === 'drive_root'
                ? t('copy.confirm.drive_root')
                : t('copy.confirm.system_directory')}{' '}
              {t('copy.confirmBody', { path: destination ?? '' })}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="danger" onClick={() => void confirmGroupCopy()}>
                {t('copy.confirmYes')}
              </Button>
              <Button size="sm" variant="secondary" onClick={cancelGroupConfirm}>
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
            {t('groupcopy.error', { message: error })}
          </p>
        ) : null}

        {report ? (
          <div
            data-testid="group-copy-report"
            className="flex flex-col gap-1 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700"
          >
            <strong className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('groupcopy.done')}
            </strong>
            <p className="text-slate-600 dark:text-slate-300">
              {t('groupcopy.summary', {
                folders: report.folders.length,
                copied: copiedTotal,
                failed: failedTotal,
              })}
            </p>
            <ul className="mt-1 max-h-40 overflow-auto text-xs text-slate-500 dark:text-slate-400">
              {report.folders.map((folder) => (
                <li key={folder.name} className="truncate">
                  {folder.name} — {t('groupcopy.photoCount', { count: folder.copied.length })} ·{' '}
                  {folder.path}
                </li>
              ))}
            </ul>
            <p className="text-xs text-slate-400">{t('copy.originalsIntact')}</p>
          </div>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button size="sm" variant="secondary" onClick={close}>
            {report ? t('copy.close') : t('copy.cancel')}
          </Button>
          {!report && !needsConfirmation ? (
            <Button
              size="sm"
              data-testid="group-copy-start"
              onClick={() => void runGroupCopy()}
              disabled={busy || planning || !plan || plan.folders.length === 0 || !destination}
            >
              {busy ? t('groupcopy.working') : t('groupcopy.start')}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
