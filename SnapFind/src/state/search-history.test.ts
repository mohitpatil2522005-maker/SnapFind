import { beforeEach, describe, expect, it, vi } from 'vitest';

const searchImages = vi.fn();

vi.mock('@/tauri/commands', () => ({
  searchImages: (...args: unknown[]) => searchImages(...args),
}));

import {
  clearRecent,
  clearSearch,
  forgetQuery,
  runSearch,
  search$,
  setMode,
  setQuery,
} from './search';

describe('search history and channel selection', () => {
  beforeEach(() => {
    searchImages.mockReset();
    searchImages.mockResolvedValue({ results: [], nextCursor: null, query: '"x"*' });
    window.localStorage.clear();
    clearSearch();
    clearRecent();
  });

  it('remembers a search and persists it', async () => {
    setQuery('wifi');
    await runSearch();

    expect(search$.recent.get()).toEqual(['wifi']);
    expect(JSON.parse(window.localStorage.getItem('snapfind.recent-searches') ?? '[]')).toEqual([
      'wifi',
    ]);
  });

  it('keeps the newest eight searches, newest first, without duplicates', async () => {
    for (const term of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'c']) {
      setQuery(term);
      await runSearch();
    }

    const recent = search$.recent.get();
    expect(recent).toHaveLength(8);
    expect(recent[0]).toBe('c');
    expect(recent.filter((query) => query === 'c')).toHaveLength(1);
    expect(recent).not.toContain('a');
  });

  it('removes one entry and keeps the rest', async () => {
    setQuery('wifi');
    await runSearch();
    setQuery('receipt');
    await runSearch();

    forgetQuery('wifi');

    expect(search$.recent.get()).toEqual(['receipt']);
    expect(JSON.parse(window.localStorage.getItem('snapfind.recent-searches') ?? '[]')).toEqual([
      'receipt',
    ]);
  });

  it('clears the whole history and the stored copy', async () => {
    setQuery('wifi');
    await runSearch();

    clearRecent();

    expect(search$.recent.get()).toEqual([]);
    expect(window.localStorage.getItem('snapfind.recent-searches')).toBeNull();
  });

  it('sends the selected channel with the query', async () => {
    setMode('filename');
    setQuery('beach');

    await runSearch();

    expect(searchImages).toHaveBeenCalledWith(expect.objectContaining({ mode: 'filename' }));
  });

  it('clearing the search resets the channel to "all"', () => {
    setMode('visual');
    clearSearch();
    expect(search$.mode.get()).toBe('all');
  });
});
