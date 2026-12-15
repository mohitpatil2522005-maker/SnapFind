//! OCR queue panel: progress + pause / resume / retry controls.

import { useI18n } from '@/lib/i18n';
import type { OcrFailure, OcrProgress, QueueStatus } from '@/lib/db/types';
import { Button } from '@/components/ui/button';

export interface OcrQueuePanelProps {
  progress: OcrProgress | null;
  queue: QueueStatus | null;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onRetryFailed: () => void;
  /** Failed OCR jobs with their real engine error strings. */
  failures?: OcrFailure[];
  onCopyDiagnostics?: () => void;
}

export function OcrQueuePanel({
  progress,
  queue,
  onStart,
  onPause,
  onResume,
  onRetryFailed,
  failures = [],
  onCopyDiagnostics,
}: OcrQueuePanelProps) {
  const { t } = useI18n();
  if (
    !queue ||
    (queue.pending === 0 && queue.processing === 0 && queue.failed === 0 && queue.done === 0)
  ) {
    return null;
  }

  const active = queue.isRunning && !queue.isPaused;
  const processed = progress?.processed ?? queue.done;
  const total = progress?.total ?? queue.pending + queue.done + queue.failed;
  const percent = total > 0 ? Math.round((processed / total) * 100) : 0;

  return (
    <section
      aria-label={t('ocr.progressLabel')}
      className="rounded-xl border border-sf-line bg-sf-card p-3"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm text-sf-text">
            {active ? t('ocr.reading') : queue.isPaused ? t('ocr.paused') : t('ocr.queueTitle')}
            {progress?.currentFile ? ` — ${progress.currentFile.split(/[\\/]/).pop()}` : ''}
          </p>
          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-sf-line"
          >
            <div
              className="h-full rounded-full bg-sf-accent transition-all"
              style={{ width: `${percent}%` }}
            />
          </div>
          <p className="mt-1 text-xs text-sf-muted">
            {t('ocr.counts', {
              processed,
              total,
              failed: queue.failed,
              queued: queue.pending,
            })}
          </p>
          {failures.length > 0 ? (
            <p
              data-testid="ocr-failure"
              role="status"
              className="mt-1 truncate text-xs text-sf-warning"
              title={failures[0].error}
            >
              {failures[0].filePath.split(/[\\/]/).pop()}: {failures[0].error}
            </p>
          ) : null}
        </div>
        <div className="flex gap-2">
          {active ? (
            <Button variant="secondary" size="sm" onClick={onPause}>
              {t('ocr.pause')}
            </Button>
          ) : (
            <Button variant="secondary" size="sm" onClick={queue.pending > 0 ? onResume : onStart}>
              {queue.isPaused ? t('ocr.resume') : t('ocr.start')}
            </Button>
          )}
          {queue.failed > 0 ? (
            <Button variant="ghost" size="sm" onClick={onRetryFailed}>
              {t('ocr.retryFailed')}
            </Button>
          ) : null}
          {queue.failed > 0 && onCopyDiagnostics ? (
            <Button variant="ghost" size="sm" onClick={onCopyDiagnostics}>
              {t('ocr.copyDiagnostics')}
            </Button>
          ) : null}
        </div>
      </div>
    </section>
  );
}
