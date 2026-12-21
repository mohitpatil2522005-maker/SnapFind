//! Search state: query, filters, results, pagination (Legend-State).

import { observable } from '@legendapp/state';
import * as commands from '@/tauri/commands';
import { toAppError } from '@/lib/errors';
import { meaningModelReady } from '@/lib/embeddinggemma/engine';
import { embedMeaningQuery } from '@/state/local-meaning';
import { settings as settingsStore } from '@/state/settings';
import {
  DEFAULT_FILTERS,
  type SearchCursor,
  type SearchFilters,
  type SearchMode,
  type SearchResult,
  type VisualMatch,
  type VisualSearchResponse,
} from '@/lib/db/types';

const PAGE_SIZE = 50;
const RECENT_LIMIT = 8;
const RECENT_KEY = 'snapfind.recent-searches';

interface SearchState {
  query: string;
  filters: SearchFilters;
  mode: SearchMode;
  results: SearchResult[];
  nextCursor: SearchCursor | null;
  loading: boolean;
  error: string | null;
  searched: boolean;
  recent: string[];
  semantic: boolean;
  reranked: boolean;
  /**
   * On-device EmbeddingGemma vector produced for the query that created
   * `nextCursor`, so page 2+ ranks against the exact same vector.
   */
  queryEmbedding: Uint8Array | null;
}

export const search$ = observable<SearchState>({
  query: '',
  filters: { ...DEFAULT_FILTERS },
  mode: 'all',
  results: [],
  nextCursor: null,
  loading: false,
  error: null,
  searched: false,
  recent: readRecent(),
  semantic: false,
  reranked: false,
  queryEmbedding: null,
});

/**
 * On-device meaning provider: when the meaning toggle is on, the local
 * EmbeddingGemma model is downloaded and no cloud (Jina) key is
 * configured, embed the query here — Rust then ranks against the local
 * `local_meaning_embeddings` index with no network involved. Any failure
 * falls back to lexical-only search: the semantic channel must never
 * break a search (same contract as the Jina channel).
 */
async function localQueryEmbedding(text: string): Promise<Uint8Array | null> {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (settingsStore.get().meaning_search_enabled !== 'true') return null;
  try {
    const semantic = await commands.getSemanticStatus();
    if (semantic.keyConfigured) return null; // the cloud provider owns the channel
    if (!(await meaningModelReady())) return null;
    return await embedMeaningQuery(trimmed);
  } catch {
    return null;
  }
}

/**
 * Image-as-query search ("show me photos like this one"). Kept separate from
 * the text search so neither overwrites the other's results.
 */
interface VisualSearchState {
  active: boolean;
  loading: boolean;
  error: string | null;
  queryLabel: string;
  exactImageId: string | null;
  matches: VisualMatch[];
  searched: number;
  unindexed: number;
}

export const visualSearch$ = observable<VisualSearchState>({
  active: false,
  loading: false,
  error: null,
  queryLabel: '',
  exactImageId: null,
  matches: [],
  searched: 0,
  unindexed: 0,
});

// Request-sequence guards: a slow earlier query (e.g. local embedding takes
// seconds) must never overwrite a newer query's results when it resolves.
let searchSeq = 0;
let visualSeq = 0;

function applyVisualPage(page: VisualSearchResponse): void {
  visualSearch$.queryLabel.set(page.queryLabel);
  visualSearch$.exactImageId.set(page.exactImageId);
  visualSearch$.matches.set(page.matches);
  visualSearch$.searched.set(page.searched);
  visualSearch$.unindexed.set(page.unindexed);
  visualSearch$.active.set(true);
  visualSearch$.error.set(null);
}

/** Search with an image file the user picked from disk. */
export async function searchWithImageFile(path: string): Promise<void> {
  const seq = ++visualSeq;
  visualSearch$.loading.set(true);
  visualSearch$.error.set(null);
  try {
    const page = await commands.searchByImage(path);
    if (seq !== visualSeq) return;
    applyVisualPage(page);
  } catch (err) {
    if (seq !== visualSeq) return;
    visualSearch$.active.set(true);
    visualSearch$.matches.set([]);
    visualSearch$.queryLabel.set(fileName(path));
    visualSearch$.error.set(toAppError(err).userMessage);
  } finally {
    if (seq === visualSeq) visualSearch$.loading.set(false);
  }
}

/** "Find similar" for an image that is already in the library. */
export async function searchWithLibraryImage(imageId: string): Promise<void> {
  const seq = ++visualSeq;
  visualSearch$.loading.set(true);
  visualSearch$.error.set(null);
  try {
    const page = await commands.searchSimilarImages(imageId);
    if (seq !== visualSeq) return;
    applyVisualPage(page);
  } catch (err) {
    if (seq !== visualSeq) return;
    visualSearch$.active.set(true);
    visualSearch$.matches.set([]);
    visualSearch$.error.set(toAppError(err).userMessage);
  } finally {
    if (seq === visualSeq) visualSearch$.loading.set(false);
  }
}

export function clearVisualSearch(): void {
  visualSeq += 1;
  visualSearch$.active.set(false);
  visualSearch$.loading.set(false);
  visualSearch$.error.set(null);
  visualSearch$.queryLabel.set('');
  visualSearch$.exactImageId.set(null);
  visualSearch$.matches.set([]);
  visualSearch$.searched.set(0);
  visualSearch$.unindexed.set(0);
}

function fileName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

/** Recent searches survive restarts: they are small and purely local. */
function readRecent(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .slice(0, RECENT_LIMIT);
  } catch {
    return [];
  }
}

function storeRecent(next: string[]): void {
  search$.recent.set(next);
  if (typeof window === 'undefined') return;
  try {
    if (next.length === 0) window.localStorage.removeItem(RECENT_KEY);
    else window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Storage can be full or disabled: history is a convenience, not data.
  }
}

function rememberQuery(text: string): void {
  const trimmed = text.trim();
  if (!trimmed) return;
  storeRecent(
    [trimmed, ...search$.recent.get().filter((q) => q !== trimmed)].slice(0, RECENT_LIMIT),
  );
}

/** Drop one entry from the recent-search list (the × in the search field). */
export function forgetQuery(text: string): void {
  storeRecent(search$.recent.get().filter((query) => query !== text));
}

/** Drop the whole recent-search list (the "Clear all" button). */
export function clearRecent(): void {
  storeRecent([]);
}

/** Execute the current query (first page). */
export async function runSearch(): Promise<void> {
  const seq = ++searchSeq;
  const text = search$.query.get().trim();
  const filters = search$.filters.get();
  if (!text && Object.values(filters).every((v) => v === null)) {
    search$.results.set([]);
    search$.nextCursor.set(null);
    search$.searched.set(false);
    return;
  }
  clearVisualSearch();
  search$.loading.set(true);
  search$.error.set(null);
  try {
    const queryEmbedding = await localQueryEmbedding(text);
    if (seq !== searchSeq) return;
    const page = await commands.searchImages({
      text,
      filters,
      mode: search$.mode.get(),
      limit: PAGE_SIZE,
      cursor: null,
      queryEmbedding,
    });
    if (seq !== searchSeq) return;
    search$.results.set(page.results);
    search$.nextCursor.set(page.nextCursor);
    search$.queryEmbedding.set(queryEmbedding);
    search$.semantic.set(page.semantic ?? false);
    search$.reranked.set(page.reranked ?? false);
    search$.searched.set(true);
    rememberQuery(text);
  } catch (err) {
    if (seq !== searchSeq) return;
    search$.error.set(toAppError(err).userMessage);
  } finally {
    if (seq === searchSeq) search$.loading.set(false);
  }
}

/** Load the next page (cursor pagination). */
export async function loadMoreResults(): Promise<void> {
  const cursor = search$.nextCursor.get();
  if (!cursor || search$.loading.get()) return;
  const seq = searchSeq;
  search$.loading.set(true);
  try {
    const page = await commands.searchImages({
      text: search$.query.get().trim(),
      filters: search$.filters.get(),
      mode: search$.mode.get(),
      limit: PAGE_SIZE,
      cursor,
      // The same vector that produced this cursor: page 2+ must rank
      // against the identical embedding, not a re-embedded query.
      queryEmbedding: search$.queryEmbedding.get(),
    });
    if (seq !== searchSeq) return;
    search$.results.set((results) => [...results, ...page.results]);
    search$.nextCursor.set(page.nextCursor);
    rememberQuery(search$.query.get().trim());
  } catch (err) {
    if (seq !== searchSeq) return;
    search$.error.set(toAppError(err).userMessage);
  } finally {
    if (seq === searchSeq) search$.loading.set(false);
  }
}

export function setQuery(text: string): void {
  search$.query.set(text);
}

export function setFilter<K extends keyof SearchFilters>(key: K, value: SearchFilters[K]): void {
  search$.filters.set((filters) => ({ ...filters, [key]: value }));
}

/** Pick which channels the next query uses (text / file name / visual). */
export function setMode(mode: SearchMode): void {
  search$.mode.set(mode);
}

export function clearSearch(): void {
  searchSeq += 1;
  search$.loading.set(false);
  search$.query.set('');
  search$.filters.set({ ...DEFAULT_FILTERS });
  search$.mode.set('all');
  search$.results.set([]);
  search$.nextCursor.set(null);
  search$.searched.set(false);
  search$.error.set(null);
  search$.semantic.set(false);
  search$.reranked.set(false);
  search$.queryEmbedding.set(null);
}
