//! Search results grid with loading, empty and error states + cursor paging.

import type { SearchResult } from '@/lib/db/types';
import { ResultCard } from '@/components/search/ResultCard';
import { Button } from '@/components/ui/button';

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
        {query ? 'Searching…' : 'Type to search the text inside your images.'}
      </p>
    );
  }
  if (searched && results.length === 0 && !loading) {
    return (
      <p className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
        No images matched your search.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {searched && results.length > 0 && (reranked || semantic) && (
        <div className="flex items-center gap-2 px-1 text-xs text-indigo-600 dark:text-indigo-400">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/80 px-2.5 py-0.5 font-medium shadow-xs">
            <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 animate-pulse" />
            {reranked ? 'Jina Reranker v3.5 precision order' : 'Jina AI semantic matches'}
          </span>
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {results.map((result) => (
          <ResultCard key={result.imageId} result={result} onSelect={onSelect} />
        ))}
      </div>
      <div className="flex items-center justify-center gap-3">
        {loading ? (
          <span role="status" aria-label="Loading results" className="text-sm text-slate-500">
            Searching…
          </span>
        ) : hasMore ? (
          <Button variant="secondary" onClick={onLoadMore}>
            Load more
          </Button>
        ) : null}
      </div>
    </div>
  );
}
