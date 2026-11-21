//! SuggestionToast — watch-origin (OS-native) screenshot rename suggestions.

import { useSelector } from '@legendapp/state/react';
import { apply, capture$, dismiss } from '@/state/capture';
import { SuggestionCard } from '@/components/capture/SuggestionCard';
import { Button } from '@/components/ui/button';

export function SuggestionToast() {
  const pending = useSelector(() => capture$.pending.get());

  if (pending.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2"
    >
      {pending.map((request) => (
        <section
          key={request.id}
          role="alert"
          className="rounded-xl border border-slate-200 bg-white p-3 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Screenshot detected
              </h3>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {request.imagePath ?? request.source}
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void dismiss(request.id)}
              aria-label="Dismiss suggestions"
            >
              ✕
            </Button>
          </div>
          <div className="mt-2 flex flex-col gap-2">
            {request.suggestions.slice(0, 3).map((suggestion, index) => (
              <SuggestionCard
                key={suggestion.name}
                suggestion={suggestion}
                index={index}
                onSelect={(name) => void apply(request.id, name).catch(() => undefined)}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
