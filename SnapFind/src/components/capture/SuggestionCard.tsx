//! `SuggestionCard` — one filename suggestion button (name + reason + confidence).

import { useI18n } from '@/lib/i18n';
import type { FilenameSuggestion } from '@/lib/db/types';

function confidenceColor(score: number): string {
  if (score >= 0.75) return 'bg-emerald-500';
  if (score >= 0.5) return 'bg-amber-500';
  return 'bg-slate-400 dark:bg-slate-600';
}

export interface SuggestionCardProps {
  suggestion: FilenameSuggestion;
  index: number;
  onSelect: (name: string) => void;
  disabled?: boolean;
}

export function SuggestionCard({
  suggestion,
  index,
  onSelect,
  disabled = false,
}: SuggestionCardProps) {
  const { t } = useI18n();
  const pct = Math.max(0, Math.min(1, suggestion.score)) * 100;
  return (
    <button
      type="button"
      onClick={() => onSelect(suggestion.name)}
      disabled={disabled}
      aria-label={t('capture.useFilename', {
        name: suggestion.name,
        pct: Math.round(pct),
      })}
      className="group flex w-full flex-col gap-1 rounded-lg border border-slate-200 bg-slate-50 p-2 text-left transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-mono text-xs text-slate-900 dark:text-slate-100">
          {suggestion.name}
        </span>
        <span className="shrink-0 text-[10px] font-medium text-slate-500 dark:text-slate-400">
          {Math.round(pct)}%
        </span>
      </div>
      <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">{suggestion.reason}</p>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        aria-label={t('capture.suggestionConfidence', { index: index + 1 })}
        className="h-1 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
      >
        <div
          className={`h-full ${confidenceColor(suggestion.score)}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </button>
  );
}
