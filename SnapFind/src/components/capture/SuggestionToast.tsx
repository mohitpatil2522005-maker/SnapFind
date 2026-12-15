//! SuggestionToast — watch-origin (OS-native) screenshot rename suggestions,
//! plus the capture/analysis error strip. A request with
//! `analysisStatus: 'pending'` is patched in place when the background OCR
//! finishes (same request id, stronger suggestions).

import { useSelector } from '@legendapp/state/react';
import { useI18n } from '@/lib/i18n';
import { apply, capture$, clearError, dismiss } from '@/state/capture';
import { SuggestionCard } from '@/components/capture/SuggestionCard';
import { Button } from '@/components/ui/button';

export function SuggestionToast() {
  const { t } = useI18n();
  const pending = useSelector(() => capture$.pending.get());
  const error = useSelector(() => capture$.error.get());

  if (pending.length === 0 && !error) return null;

  return (
    <div
      aria-live="polite"
      // Scrolls instead of growing past the window: a burst of screenshots used
      // to push the newest card below the taskbar, where it could not be read
      // or dismissed.
      className="fixed bottom-4 right-4 z-50 flex max-h-[calc(100vh-2rem)] w-96 max-w-[calc(100vw-2rem)] flex-col gap-2 overflow-y-auto overscroll-contain"
    >
      {error ? (
        <section
          role="alert"
          className="flex items-start justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 shadow-2xl dark:border-amber-700 dark:bg-amber-950"
        >
          <p className="text-xs text-amber-800 dark:text-amber-200">{error}</p>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => clearError()}
            aria-label={t('capture.dismissError')}
          >
            ✕
          </Button>
        </section>
      ) : null}
      {pending.map((request) => (
        <section
          key={request.id}
          role="alert"
          className="rounded-xl border border-slate-200 bg-white p-3 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {t('capture.screenshotDetected')}
              </h3>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {request.imagePath ?? request.source}
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void dismiss(request.id)}
              aria-label={t('capture.dismissSuggestions')}
            >
              ✕
            </Button>
          </div>
          <div className="mt-2 flex flex-col gap-2">
            {request.suggestions.slice(0, 3).map((suggestion, index) => (
              <SuggestionCard
                key={`${request.id}-${index}`}
                suggestion={suggestion}
                index={index}
                onSelect={(name) => void apply(request.id, name).catch(() => undefined)}
              />
            ))}
          </div>
          {request.analysisStatus === 'pending' ? (
            <p role="status" className="mt-2 text-xs text-indigo-500 dark:text-indigo-400">
              {t('capture.analysing')}
            </p>
          ) : null}
        </section>
      ))}
    </div>
  );
}
