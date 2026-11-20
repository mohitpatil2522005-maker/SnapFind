//! SuggestionToast — non-intrusive toast for watch-origin (OS-native)
//! screenshot detections. Auto-dismisses after 5 s unless the user acts.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSelector } from '@legendapp/state/react';
import { capture$ } from '@/state/capture';
import { SuggestionCard } from '@/components/capture/SuggestionCard';
import { Button } from '@/components/ui/button';

export interface SuggestionToastProps {
  onClose: () => void;
  onSave: (name: string) => void;
}

export function SuggestionToast({ onClose, onSave }: SuggestionToastProps) {
  const request = useSelector(() => capture$.request.get());
  const [customName, setCustomName] = useState('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Only show for watch-origin requests (OS-native screenshots).
  const visible = !!request && request.origin === 'watch';

  // Auto-dismiss after 5 seconds.
  useEffect(() => {
    if (!visible) {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    timerRef.current = setTimeout(() => {
      onClose();
    }, 5000);
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [visible, onClose]);

  const handleSuggestion = useCallback(
    (index: number) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      onSave(request!.suggestions[index].name);
    },
    [onSave, request],
  );

  const handleCustom = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const name = customName.trim() || request!.suggestions[0].name;
      onSave(name);
    },
    [customName, onSave, request],
  );

  if (!visible || !request) return null;

  return (
    <div
      role="alert"
      aria-live="polite"
      aria-atomic="true"
      className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 flex w-full max-w-md flex-col gap-2 rounded-xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
    >
      <div className="flex items-start gap-3">
        <span className="flex shrink-0 items-center justify-center h-6 w-6 rounded-full bg-indigo-100 text-indigo-600 text-xs font-bold dark:bg-indigo-900/30 dark:text-indigo-400">
          📷
        </span>
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Screenshot detected
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Choose a name before the file is saved.
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="h-6 w-6 p-0"
          onClick={onClose}
          aria-label="Dismiss suggestions"
        >
          ✕
        </Button>
      </div>

      <div className="mt-3 flex flex-col gap-2">
        {request.suggestions.map((s, i) => (
          <SuggestionCard
            key={i}
            suggestion={s}
            index={i}
            onSelect={handleSuggestion}
          />
        ))}

        <form onSubmit={handleCustom} className="mt-2 flex gap-2">
          <input
            autoFocus
            className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:outline-indigo-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-500"
            placeholder="Custom name…"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={handleCustom}
            disabled={!customName.trim()}
          >
            Use
          </Button>
        </form>

        <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
          Auto-dismissing in 5 seconds…
        </p>
      </div>
    </div>
  );
}