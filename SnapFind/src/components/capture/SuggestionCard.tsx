//! Single filename suggestion card: clickable name + reason + score badge.

import type { FilenameSuggestion } from '@/lib/db/types';
import { Button } from '@/components/ui/button';

export interface SuggestionCardProps {
  suggestion: FilenameSuggestion;
  index: number;
  onSelect: (index: number) => void;
}

export function SuggestionCard({
  suggestion,
  index,
  onSelect,
}: SuggestionCardProps) {
  const scorePct = Math.round(suggestion.score * 100);
  return (
    <Button
      variant="ghost"
      size="sm"
      className="w-full flex items-center justify-between gap-2 text-left border border-slate-200 rounded-lg bg-white hover:bg-indigo-50 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700/50"
      onClick={() => onSelect(index)}
      aria-label={`Use suggestion: ${suggestion.name}`}
    >
      <div className="flex-1 min-w-0">
        <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
          {suggestion.name}
        </p>
        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
          {suggestion.reason}
        </p>
      </div>
      <span
        className="inline-flex items-center justify-center min-w-5 h-5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-bold dark:bg-indigo-900/30 dark:text-indigo-300"
      >
        {scorePct}%
      </span>
    </Button>
  );
}