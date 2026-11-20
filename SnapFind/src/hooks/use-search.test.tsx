import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const searchImages = vi.fn();

vi.mock('@/tauri/commands', () => ({
  searchImages: (...args: unknown[]) => searchImages(...args),
}));

import { useSearch } from './use-search';

describe('useSearch', () => {
  beforeEach(() => {
    searchImages.mockReset();
    searchImages.mockResolvedValue({ results: [], nextCursor: null, query: '' });
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('debounces queries at 150ms', async () => {
    const { result } = renderHook(() => useSearch());
    act(() => {
      result.current.setQuery('test');
    });
    expect(result.current.query).toBe('test');
    expect(searchImages).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    expect(searchImages).toHaveBeenCalledTimes(1);
    expect(searchImages.mock.calls[0][0]).toMatchObject({ text: 'test', cursor: null });
  });

  it('collapses rapid keystrokes into one search', async () => {
    const { result } = renderHook(() => useSearch());
    act(() => {
      result.current.setQuery('w');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    act(() => {
      result.current.setQuery('wifi');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(searchImages).toHaveBeenCalledTimes(1);
    expect(searchImages.mock.calls[0][0]).toMatchObject({ text: 'wifi' });
  });

  it('searchNow runs immediately', async () => {
    const { result } = renderHook(() => useSearch());
    act(() => {
      result.current.setQuery('receipt');
    });
    await act(async () => {
      await result.current.searchNow();
    });
    expect(searchImages).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    // The pending debounce fires a second search with the same text.
    expect(searchImages.mock.calls[1][0]).toMatchObject({ text: 'receipt' });
  });

  it('clear resets query and results', async () => {
    const { result } = renderHook(() => useSearch());
    act(() => {
      result.current.setQuery('tmp');
    });
    act(() => {
      result.current.clear();
    });
    expect(result.current.query).toBe('');
    expect(result.current.results).toEqual([]);
  });
});
