import { describe, expect, it, vi, beforeEach } from 'vitest';

const searchByImage = vi.fn();
const searchSimilarImages = vi.fn();
const searchImages = vi.fn();

vi.mock('@/tauri/commands', () => ({
  searchByImage: (...args: unknown[]) => searchByImage(...args),
  searchSimilarImages: (...args: unknown[]) => searchSimilarImages(...args),
  searchImages: (...args: unknown[]) => searchImages(...args),
}));

import {
  clearVisualSearch,
  runSearch,
  searchWithImageFile,
  searchWithLibraryImage,
  setQuery,
  visualSearch$,
} from './search';
import type { VisualSearchResponse } from '@/lib/db/types';

const page: VisualSearchResponse = {
  queryLabel: 'cat.png',
  exactImageId: 'img-exact',
  matches: [],
  searched: 4,
  unindexed: 1,
};

describe('image-as-query search state', () => {
  beforeEach(() => {
    clearVisualSearch();
    searchByImage.mockReset();
    searchSimilarImages.mockReset();
    searchImages.mockReset();
    searchImages.mockResolvedValue({ results: [], nextCursor: null, query: '' });
  });

  it('stores the visual results for a picked file', async () => {
    searchByImage.mockResolvedValue(page);
    await searchWithImageFile('/photos/cat.png');

    expect(searchByImage).toHaveBeenCalledWith('/photos/cat.png');
    expect(visualSearch$.active.get()).toBe(true);
    expect(visualSearch$.queryLabel.get()).toBe('cat.png');
    expect(visualSearch$.exactImageId.get()).toBe('img-exact');
    expect(visualSearch$.searched.get()).toBe(4);
    expect(visualSearch$.unindexed.get()).toBe(1);
  });

  it('reuses a library image id for "find similar"', async () => {
    searchSimilarImages.mockResolvedValue({ ...page, exactImageId: 'img-1' });
    await searchWithLibraryImage('img-1');

    expect(searchSimilarImages).toHaveBeenCalledWith('img-1');
    expect(visualSearch$.exactImageId.get()).toBe('img-1');
  });

  it('reports a friendly error and falls back to the file name', async () => {
    searchByImage.mockRejectedValue({
      code: 'invalid_input',
      message: 'Image search needs a Jina API key.',
    });
    await searchWithImageFile('C:\\photos\\trip photo.jpg');

    expect(visualSearch$.error.get()).toBe('Image search needs a Jina API key.');
    expect(visualSearch$.queryLabel.get()).toBe('trip photo.jpg');
    expect(visualSearch$.active.get()).toBe(true);
  });

  it('a text search takes over from a visual search', async () => {
    searchByImage.mockResolvedValue(page);
    await searchWithImageFile('/photos/cat.png');
    expect(visualSearch$.active.get()).toBe(true);

    setQuery('receipt');
    await runSearch();
    expect(visualSearch$.active.get()).toBe(false);
    expect(visualSearch$.matches.get()).toEqual([]);
  });

  it('clearing a visual search keeps the text query untouched', () => {
    visualSearch$.active.set(true);
    visualSearch$.queryLabel.set('cat.png');
    setQuery('wifi');
    clearVisualSearch();

    expect(visualSearch$.active.get()).toBe(false);
    expect(visualSearch$.queryLabel.get()).toBe('');
  });
});
