//! Search state: query, filters, results, pagination (Legend-State).

import { observable } from '@legendapp/state';
import * as commands from '@/tauri/commands';
import { toAppError } from '@/lib/errors';
import {
  DEFAULT_FILTERS,
  type SearchCursor,
  type SearchFilters,
  type SearchResult,
} from '@/lib/db/types';

const PAGE_SIZE = 50;

interface SearchState {
  query: string;
  filters: SearchFilters;
  results: SearchResult[];
  nextCursor: SearchCursor | null;
  loading: boolean;
  error: string | null;
  searched: boolean;
  recent: string[];
  semantic: boolean;
  reranked: boolean;
}

export const search$ = observable<SearchState>({
  query: '',
  filters: { ...DEFAULT_FILTERS },
  results: [],
  nextCursor: null,
  loading: false,
  error: null,
  searched: false,
  recent: [],
  semantic: false,
  reranked: false,
});

function rememberQuery(text: string): void {
  const trimmed = text.trim();
  if (!trimmed) return;
  search$.recent.set((recent) => [trimmed, ...recent.filter((q) => q !== trimmed)].slice(0, 8));
}

/** Execute the current query (first page). */
export async function runSearch(): Promise<void> {
  const text = search$.query.get().trim();
  const filters = search$.filters.get();
  if (!text && Object.values(filters).every((v) => v === null)) {
    search$.results.set([]);
    search$.nextCursor.set(null);
    search$.searched.set(false);
    return;
  }
  search$.loading.set(true);
  search$.error.set(null);
  try {
    const page = await commands.searchImages({
      text,
      filters,
      limit: PAGE_SIZE,
      cursor: null,
    });
    search$.results.set(page.results);
    search$.nextCursor.set(page.nextCursor);
    search$.semantic.set(page.semantic ?? false);
    search$.reranked.set(page.reranked ?? false);
    search$.searched.set(true);
    rememberQuery(text);
  } catch (err) {
    search$.error.set(toAppError(err).userMessage);
  } finally {
    search$.loading.set(false);
  }
}

/** Load the next page (cursor pagination). */
export async function loadMoreResults(): Promise<void> {
  const cursor = search$.nextCursor.get();
  if (!cursor || search$.loading.get()) return;
  search$.loading.set(true);
  try {
    const page = await commands.searchImages({
      text: search$.query.get().trim(),
      filters: search$.filters.get(),
      limit: PAGE_SIZE,
      cursor,
    });
    search$.results.set((results) => [...results, ...page.results]);
    search$.nextCursor.set(page.nextCursor);
    rememberQuery(search$.query.get().trim());
  } catch (err) {
    search$.error.set(toAppError(err).userMessage);
  } finally {
    search$.loading.set(false);
  }
}

export function setQuery(text: string): void {
  search$.query.set(text);
}

export function setFilter<K extends keyof SearchFilters>(key: K, value: SearchFilters[K]): void {
  search$.filters.set((filters) => ({ ...filters, [key]: value }));
}

export function clearSearch(): void {
  search$.query.set('');
  search$.filters.set({ ...DEFAULT_FILTERS });
  search$.results.set([]);
  search$.nextCursor.set(null);
  search$.searched.set(false);
  search$.error.set(null);
  search$.semantic.set(false);
  search$.reranked.set(false);
}
