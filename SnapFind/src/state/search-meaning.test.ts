//! Search → local meaning injection: the query embedding rides in
//! `SearchQuery.queryEmbedding` only when the on-device provider is the
//! active one (meaning toggle on, no cloud key, model downloaded), and
//! pagination reuses the exact vector that produced the cursor.

import { beforeEach, describe, expect, it, vi } from 'vitest';

const commandsMock = vi.hoisted(() => ({
  searchImages: vi.fn(),
  getSemanticStatus: vi.fn(),
  getModelStatus: vi.fn(),
  // Named imports of `@/state/settings` (it persists through these).
  getSettings: vi.fn(),
  setSetting: vi.fn(),
}));

vi.mock('@/tauri/commands', () => commandsMock);

vi.mock('@/lib/embeddinggemma/engine', () => ({
  meaningModelReady: vi.fn(async () => true),
}));

vi.mock('@/state/local-meaning', () => ({
  embedMeaningQuery: vi.fn(async (text: string) => new TextEncoder().encode(`q:${text}`)),
}));

import { clearSearch, loadMoreResults, runSearch, search$, setQuery } from './search';
import { settings } from './settings';

const EMBEDDED = new TextEncoder().encode('q:invoice');

function page(overrides: Record<string, unknown> = {}) {
  return {
    results: [],
    nextCursor: null,
    query: '',
    semantic: false,
    reranked: false,
    ...overrides,
  };
}

describe('local meaning query injection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearSearch();
    settings.set((current) => ({ ...current, meaning_search_enabled: 'true' }));
    commandsMock.searchImages.mockResolvedValue(page());
    commandsMock.getSemanticStatus.mockResolvedValue({ keyConfigured: false });
    commandsMock.getModelStatus.mockResolvedValue({ installed: true });
    setQuery('invoice');
  });

  it('embeds the query when the local provider is active', async () => {
    await runSearch();
    expect(commandsMock.searchImages).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'invoice', queryEmbedding: EMBEDDED }),
    );
    expect(search$.queryEmbedding.get()).toEqual(EMBEDDED);
    expect(search$.semantic.get()).toBe(false);
  });

  it('stays lexical when a cloud key owns the channel', async () => {
    commandsMock.getSemanticStatus.mockResolvedValue({ keyConfigured: true });
    await runSearch();
    expect(commandsMock.searchImages).toHaveBeenCalledWith(
      expect.objectContaining({ queryEmbedding: null }),
    );
  });

  it('stays lexical when the meaning toggle is off', async () => {
    settings.set((current) => ({ ...current, meaning_search_enabled: 'false' }));
    await runSearch();
    expect(commandsMock.searchImages).toHaveBeenCalledWith(
      expect.objectContaining({ queryEmbedding: null }),
    );
  });

  it('stays lexical when the model is not downloaded', async () => {
    const { meaningModelReady } = await import('@/lib/embeddinggemma/engine');
    vi.mocked(meaningModelReady).mockResolvedValueOnce(false);
    await runSearch();
    expect(commandsMock.searchImages).toHaveBeenCalledWith(
      expect.objectContaining({ queryEmbedding: null }),
    );
  });

  it('falls back to lexical when embedding fails', async () => {
    const { meaningModelReady } = await import('@/lib/embeddinggemma/engine');
    vi.mocked(meaningModelReady).mockRejectedValueOnce(new Error('wasm crashed'));
    await runSearch();
    expect(search$.error.get()).toBeNull();
    expect(commandsMock.searchImages).toHaveBeenCalledWith(
      expect.objectContaining({ queryEmbedding: null }),
    );
  });

  it('reuses the cursor vector for page 2 instead of re-embedding', async () => {
    commandsMock.searchImages.mockResolvedValueOnce(
      page({ nextCursor: { score: 0.5, createdAt: 1, imageId: 'img1' } }),
    );
    await runSearch();
    commandsMock.searchImages.mockClear();

    await loadMoreResults();
    expect(commandsMock.searchImages).toHaveBeenCalledWith(
      expect.objectContaining({
        cursor: { score: 0.5, createdAt: 1, imageId: 'img1' },
        queryEmbedding: EMBEDDED,
      }),
    );
  });

  it('drops the vector on clearSearch', async () => {
    await runSearch();
    expect(search$.queryEmbedding.get()).toEqual(EMBEDDED);
    clearSearch();
    expect(search$.queryEmbedding.get()).toBeNull();
  });
});
