//! Import feedback strip for the library (`Import folder` / `Add photos`).
//!
//! Importing is a long, quiet job: the backend walks the folder, hashes every
//! file and generates thumbnails. Previously the only trace was a button label,
//! so a folder that added nothing (already indexed, no supported images) looked
//! exactly like a broken button. This strip shows live progress while the
//! import runs and a summary with counts when it ends.

import { useI18n } from '@/lib/i18n';
import type { ImportReport, IndexProgress } from '@/lib/db/types';
import { Button } from '@/components/ui/button';

export interface ImportStatusProps {
  progress: IndexProgress | null;
  report: ImportReport | null;
  onDismissReport: () => void;
}

export function ImportStatus({ progress, report, onDismissReport }: ImportStatusProps) {
  const { t, fmt } = useI18n();

  if (progress) {
    const label =
      progress.phase === 'scanning'
        ? t('library.import.scanning')
        : t('library.import.progress', {
            processed: fmt.number(progress.processed),
            total: fmt.number(progress.total),
          });
    const percent =
      progress.total > 0 ? Math.min(100, (progress.processed / progress.total) * 100) : 0;
    return (
      <section
        data-testid="import-progress"
        role="status"
        aria-live="polite"
        className="mb-3 rounded-xl border border-indigo-200 bg-indigo-50 p-3 dark:border-indigo-900 dark:bg-indigo-950/40"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs font-medium text-indigo-800 dark:text-indigo-200">{label}</p>
          {progress.currentFile ? (
            <p className="max-w-[55ch] truncate text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
              {progress.currentFile}
            </p>
          ) : null}
        </div>
        <progress
          className="sf-progress mt-2"
          max={Math.max(progress.total, 1)}
          value={progress.processed}
          aria-label={label}
          data-percent={Math.round(percent)}
        />
      </section>
    );
  }

  if (!report) return null;

  const processed = report.added + report.duplicates + report.skipped;
  const failed = report.errors.length;
  const summary =
    processed === 0
      ? t('library.import.empty')
      : t('library.import.summary', {
          added: fmt.number(report.added),
          duplicates: fmt.number(report.duplicates),
          skipped: fmt.number(report.skipped),
        });

  return (
    <section
      data-testid="import-report"
      role="status"
      aria-live="polite"
      className="mb-3 flex items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="min-w-0">
        <p className="text-xs font-medium text-slate-800 dark:text-slate-100">{summary}</p>
        {failed > 0 ? (
          <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
            {t('library.import.errors', { count: fmt.number(failed) })}
          </p>
        ) : null}
        {report.added > 0 ? (
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {t('library.import.addedHint')}
          </p>
        ) : null}
      </div>
      <Button
        variant="ghost"
        size="sm"
        onClick={onDismissReport}
        aria-label={t('library.import.dismiss')}
      >
        ✕
      </Button>
    </section>
  );
}
