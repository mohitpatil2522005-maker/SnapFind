//! `useSearch` — debounced query (150ms) + filters + cursor pagination.

import { useCallback, useEffect, useRef } from 'react';
import { useSelector } from '@legendapp/state/react';
import {
  clearSearch,
  loadMoreResults,
  runSearch,
  search$,
  setFilter,
  setQuery,
} from '@/state/search';
import type { SearchCursor, SearchFilters, SearchResult } from '@/lib/db/types';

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
  nextCursor: SearchCursor | null;
  loadMore: () => Promise<void>;
  clear: () => void;
  recent: string[];
  semantic: boolean;
  reranked: boolean;
}

export function useSearch(): UseSearch {
  const query = useSelector(() => search$.query.get());
  const results = useSelector(() => search$.results.get());
  const loading = useSelector(() => search$.loading.get());
  const error = useSelector(() => search$.error.get());
  const searched = useSelector(() => search$.searched.get());
  const filters = useSelector(() => search$.filters.get());
  const nextCursor = useSelector(() => search$.nextCursor.get());
  const recent = useSelector(() => search$.recent.get());
  const semantic = useSelector(() => search$.semantic.get());
  const reranked = useSelector(() => search$.reranked.get());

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
      void runSearch();
    }, DEBOUNCE_MS);
  }, []);

  return {
    query,
    setQuery: setQueryDebounced,
    searchNow: runSearch,
    results,
    loading,
    error,
    searched,
    filters,
    setFilter,
    nextCursor,
    loadMore: loadMoreResults,
    clear: clearSearch,
    recent,
    semantic,
    reranked,
  };
}
