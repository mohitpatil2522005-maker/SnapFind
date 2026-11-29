import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const { listenOcrProgress, refreshQueue, refreshFailures, emitProgress, resetHandlers } =
  vi.hoisted(() => {
    const handlers: Array<(payload: unknown) => void> = [];
    return {
      listenOcrProgress: vi.fn((handler: (payload: unknown) => void) => {
        handlers.push(handler);
        return Promise.resolve(() => undefined);
      }),
      refreshQueue: vi.fn(async (_args?: unknown) => undefined),
      refreshFailures: vi.fn(async () => undefined),
      emitProgress: (payload: unknown) => {
        handlers.forEach((handler) => handler(payload));
      },
      resetHandlers: () => {
        handlers.length = 0;
      },
    };
  });

vi.mock('@/tauri/events', () => ({
  listenOcrProgress: (handler: (payload: unknown) => void) => listenOcrProgress(handler),
}));

vi.mock('@/state/ocr', async () => {
  const { observable } = await import('@legendapp/state');
  return {
    ocr$: observable({ progress: null, queue: null, error: null, failures: [] }),
    setOcrProgress: () => undefined,
    refreshQueue: () => refreshQueue(),
    refreshFailures: () => refreshFailures(),
    startOcrQueue: () => undefined,
    pauseOcrQueue: () => undefined,
    resumeOcrQueue: () => undefined,
    retryFailedOcr: () => undefined,
  };
});

import { useOcrQueue } from './use-ocr';

function progress(processed: number) {
  return {
    status: 'processing',
    processed,
    total: 900,
    failed: 0,
    currentFile: `/photos/${processed}.png`,
  };
}

describe('useOcrQueue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    refreshQueue.mockClear();
    listenOcrProgress.mockClear();
    // Every test mounts its own hook; drop the handlers of previous ones so
    // an emitted event is only delivered to the hook under test.
    resetHandlers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('collapses a burst of progress events into a single queue refresh', async () => {
    renderHook(() => useOcrQueue());

    // The initial read when the hook mounts.
    expect(refreshQueue).toHaveBeenCalledTimes(1);

    // The backend emits one event per processed image. Every one of them used
    // to trigger its own status read, which blocked the main thread.
    act(() => {
      emitProgress(progress(1));
      emitProgress(progress(2));
      emitProgress(progress(3));
      emitProgress(progress(4));
    });
    expect(refreshQueue).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(refreshQueue).toHaveBeenCalledTimes(2);
  });

  it('keeps refreshing the queue for later events', async () => {
    renderHook(() => useOcrQueue());
    refreshQueue.mockClear();

    act(() => {
      emitProgress(progress(1));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(refreshQueue).toHaveBeenCalledTimes(1);

    act(() => {
      emitProgress(progress(2));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(refreshQueue).toHaveBeenCalledTimes(2);
  });
});
