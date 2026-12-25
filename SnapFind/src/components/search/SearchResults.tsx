//! Search results grid with loading, empty and error states + cursor paging.
//!
//! Keyboard contract (docs/accessibility-plan.md): ←/→ move between cards,
//! ↑/↓ move by a grid row, Home/End jump to the ends, Enter/Space open.
//! The result count lives in a polite live region so screen readers announce
//! how many matches a search produced.

import type { KeyboardEvent } from 'react';

import type { SearchResult } from '@/lib/db/types';
import { useI18n } from '@/lib/i18n';
import { ResultCard } from '@/components/search/ResultCard';
import { Button } from '@/components/ui/button';
import { ShareIcon } from '@/components/ui/icons';
import { openShareChooser } from '@/state/share-chooser';

export interface SearchResultsProps {
  query: string;
  results: SearchResult[];
  loading: boolean;
  error: string | null;
  searched: boolean;
  hasMore: boolean;
  semantic?: boolean;
  reranked?: boolean;
  onLoadMore: () => void;
  onSelect: (result: SearchResult) => void;
}

/** Next card index for a navigation key. Pure — unit-tested directly. */
export function nextCardIndex(
  current: number,
  key: string,
  total: number,
  columns: number,
): number {
  if (total <= 0) return 0;
  const delta =
    key === 'ArrowRight'
      ? 1
      : key === 'ArrowLeft'
        ? -1
        : key === 'ArrowDown'
          ? Math.max(1, columns)
          : key === 'ArrowUp'
            ? -Math.max(1, columns)
            : 0;
  if (key === 'Home') return 0;
  if (key === 'End') return total - 1;
  return Math.min(total - 1, Math.max(0, current + delta));
}

const NAV_KEYS = new Set(['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End']);

export function SearchResults({
  query,
  results,
  loading,
  error,
  searched,
  hasMore,
  semantic,
  reranked,
  onLoadMore,
  onSelect,
}: SearchResultsProps) {
  const { t } = useI18n();

  const handleGridKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!NAV_KEYS.has(event.key)) return;
    // Focus lives on each card's open button (see ResultCard semantics).
    const openButtons = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>('[data-testid="result-card-open"]'),
    );
    const target = event.target as HTMLElement;
    const currentButton =
      target.closest<HTMLElement>('[data-testid="result-card-open"]') ??
      target
        .closest<HTMLElement>('[data-testid="result-card"]')
        ?.querySelector<HTMLElement>('[data-testid="result-card-open"]');
    if (!currentButton) return;
    const current = openButtons.indexOf(currentButton);
    if (current < 0) return;
    event.preventDefault();
    const firstTop = openButtons[0]?.offsetTop ?? 0;
    const columns = Math.max(
      1,
      openButtons.filter((candidate) => candidate.offsetTop === firstTop).length,
    );
    const next = nextCardIndex(current, event.key, openButtons.length, columns);
    openButtons[next]?.focus();
  };

  if (error) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
      >
        {error}
      </div>
    );
  }
  if (!searched && !loading) {
    // A typed-but-unsearched query means the debounce is still running.
    return (
      <p role="status" className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
        {query ? t('search.results.searching') : t('search.results.typeToSearch')}
      </p>
    );
  }
  if (searched && results.length === 0 && !loading) {
    return (
      <p role="status" className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
        {t('search.results.empty')}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {searched && results.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <p
            role="status"
            aria-live="polite"
            className="text-xs text-slate-500 dark:text-slate-400"
          >
            {t('search.results.count', { count: results.length })}
          </p>
          <Button
            size="sm"
            variant="secondary"
            data-testid="search-share-all"
            onClick={() =>
              openShareChooser(
                results.map((result) => result.filePath).filter(Boolean),
                query,
              )
            }
          >
            <ShareIcon className="size-3.5" />
            {t('share.title')}
          </Button>
        </div>
      )}
      {searched && results.length > 0 && (reranked || semantic) && (
        <div className="flex items-center gap-2 px-1 text-xs text-indigo-600 dark:text-indigo-400">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/80 px-2.5 py-0.5 font-medium shadow-xs">
            <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 animate-pulse" />
            {reranked ? t('search.results.reranked') : t('search.results.semantic')}
          </span>
        </div>
      )}
      <div
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
        onKeyDown={handleGridKeyDown}
      >
        {results.map((result) => (
          <ResultCard key={result.imageId} result={result} onSelect={onSelect} />
        ))}
      </div>
      <div className="flex items-center justify-center gap-3">
        {loading ? (
          <span
            role="status"
            aria-label={t('search.results.loading')}
            className="text-sm text-slate-500"
          >
            {t('search.results.searching')}
          </span>
        ) : hasMore ? (
          <Button variant="secondary" onClick={onLoadMore}>
            {t('search.results.loadMore')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
