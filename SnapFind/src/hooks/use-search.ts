//! `useSearch` — debounced query (150ms) + filters + cursor pagination.

import { useCallback, useEffect, useRef } from 'react';
import { useSelector } from '@legendapp/state/react';
import {
  clearRecent,
  clearSearch,
  clearVisualSearch,
  forgetQuery,
  loadMoreResults,
  runSearch,
  search$,
  searchWithImageFile,
  searchWithLibraryImage,
  setFilter,
  setMode,
  setQuery,
  visualSearch$,
} from '@/state/search';
import type {
  SearchCursor,
  SearchFilters,
  SearchMode,
  SearchResult,
  VisualMatch,
} from '@/lib/db/types';
import { track } from '@/lib/telemetry';

const DEBOUNCE_MS = 150;

export interface UseSearch {
  query: string;
  setQuery: (text: string) => void;
  searchNow: () => Promise<void>;
  results: SearchResult[];
  loading: boolean;
  error: string | null;
  searched: boolean;
  filters: SearchFilters;
  setFilter: <K extends keyof SearchFilters>(key: K, value: SearchFilters[K]) => void;
  /** Channel selection: all / text / filename / visual. */
  mode: SearchMode;
  setMode: (mode: SearchMode) => void;
  nextCursor: SearchCursor | null;
  loadMore: () => Promise<void>;
  clear: () => void;
  recent: string[];
  removeRecent: (query: string) => void;
  clearRecent: () => void;
  semantic: boolean;
  reranked: boolean;
  /** Image-as-query search state ("show me photos like this one"). */
  visual: VisualSearchState;
  searchWithImage: (path: string) => Promise<void>;
  findSimilar: (imageId: string) => Promise<void>;
  clearVisual: () => void;
}

export interface VisualSearchState {
  active: boolean;
  loading: boolean;
  error: string | null;
  queryLabel: string;
  exactImageId: string | null;
  matches: VisualMatch[];
  searched: number;
  unindexed: number;
}

export function useSearch(): UseSearch {
  const query = useSelector(() => search$.query.get());
  const results = useSelector(() => search$.results.get());
  const loading = useSelector(() => search$.loading.get());
  const error = useSelector(() => search$.error.get());
  const searched = useSelector(() => search$.searched.get());
  const filters = useSelector(() => search$.filters.get());
  const mode = useSelector(() => search$.mode.get());
  const nextCursor = useSelector(() => search$.nextCursor.get());
  const recent = useSelector(() => search$.recent.get());
  const semantic = useSelector(() => search$.semantic.get());
  const reranked = useSelector(() => search$.reranked.get());
  const visual = useSelector(() => visualSearch$.get()) as VisualSearchState;

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const setQueryDebounced = useCallback((text: string) => {
    setQuery(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (text.trim().length > 0) track('search_performed');
      void runSearch();
    }, DEBOUNCE_MS);
  }, []);

  const searchNow = useCallback(() => {
    // An explicit search (Enter, filter change) supersedes any pending
    // debounce — otherwise the timer fires a second search for the same text.
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (search$.query.get().trim().length > 0) track('search_performed');
    return runSearch();
  }, []);

  const setFilterDebounced = useCallback(
    (key: keyof SearchFilters, value: SearchFilters[keyof SearchFilters]) => {
      setFilter(key, value);
      // Filters are search criteria, not just display state: search after the
      // same debounce as typing (the search re-reads the fresh filter state).
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        void searchNow();
      }, DEBOUNCE_MS);
    },
    [searchNow],
  );

  const setModeDebounced = useCallback((next: SearchMode) => {
    setMode(next);
    // A different channel set changes the results, so re-run the query the
    // user already typed (if there is one).
    if (search$.query.get().trim().length === 0) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void runSearch();
    }, DEBOUNCE_MS);
  }, []);

  return {
    query,
    setQuery: setQueryDebounced,
    searchNow,
    results,
    loading,
    error,
    searched,
    filters,
    setFilter: setFilterDebounced,
    mode,
    setMode: setModeDebounced,
    nextCursor,
    loadMore: loadMoreResults,
    clear: clearSearch,
    recent,
    removeRecent: forgetQuery,
    clearRecent,
    semantic,
    reranked,
    visual,
    searchWithImage: searchWithImageFile,
    findSimilar: searchWithLibraryImage,
    clearVisual: clearVisualSearch,
  };
}
