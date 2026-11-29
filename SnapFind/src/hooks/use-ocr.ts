//! `useOcrQueue` — subscribes to `ocr-progress` events and exposes queue
//! controls (start / pause / resume / retry).

import { useCallback, useEffect, useRef } from 'react';
import { useSelector } from '@legendapp/state/react';
import type { UnlistenFn } from '@tauri-apps/api/event';
import { listenOcrProgress } from '@/tauri/events';
import {
  ocr$,
  pauseOcrQueue,
  refreshFailures,
  refreshQueue,
  resumeOcrQueue,
  retryFailedOcr,
  setOcrProgress,
  startOcrQueue,
} from '@/state/ocr';
import type { OcrFailure, OcrProgress, QueueStatus } from '@/lib/db/types';

/** How long to wait for the progress events to settle before reading the queue. */
const QUEUE_REFRESH_DEBOUNCE_MS = 250;

export interface UseOcrQueue {
  progress: OcrProgress | null;
  queue: QueueStatus | null;
  error: string | null;
  failures: OcrFailure[];
  start: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  retryFailed: () => Promise<void>;
  refresh: () => Promise<void>;
  refreshFailures: () => Promise<void>;
}

export function useOcrQueue(): UseOcrQueue {
  const progress = useSelector(() => ocr$.progress.get());
  const queue = useSelector(() => ocr$.queue.get());
  const error = useSelector(() => ocr$.error.get());
  const failures = useSelector(() => ocr$.failures.get());

  // The backend emits an `ocr-progress` event per processed image. Reading
  // the queue status on every one of them produced hundreds of round trips
  // for a single import, and each read blocked the main thread on the same
  // database mutex the OCR worker needs — the window stopped responding once
  // the library grew. Coalesce a burst of events into one refresh.
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleQueueRefresh = useCallback(() => {
    if (refreshTimer.current !== null) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = null;
      void refreshQueue();
      void refreshFailures();
    }, QUEUE_REFRESH_DEBOUNCE_MS);
  }, []);

  useEffect(() => {
    let unlisten: UnlistenFn | undefined;
    let cancelled = false;
    void listenOcrProgress((payload) => {
      setOcrProgress(payload);
      scheduleQueueRefresh();
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    void refreshQueue();
    void refreshFailures();
    return () => {
      cancelled = true;
      unlisten?.();
      if (refreshTimer.current !== null) {
        clearTimeout(refreshTimer.current);
        refreshTimer.current = null;
      }
    };
  }, [scheduleQueueRefresh]);

  return {
    progress,
    queue,
    error,
    failures,
    start: startOcrQueue,
    pause: pauseOcrQueue,
    resume: resumeOcrQueue,
    retryFailed: retryFailedOcr,
    refresh: refreshQueue,
    refreshFailures,
  };
}
