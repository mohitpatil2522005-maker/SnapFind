//! OCR queue state: progress events + queue control (Legend-State).

import { observable } from '@legendapp/state';
import * as commands from '@/tauri/commands';
import { toAppError } from '@/lib/errors';
import type { OcrProgress, QueueStatus } from '@/lib/db/types';

interface OcrState {
  progress: OcrProgress | null;
  queue: QueueStatus | null;
  error: string | null;
}

export const ocr$ = observable<OcrState>({
  progress: null,
  queue: null,
  error: null,
});

export function setOcrProgress(progress: OcrProgress): void {
  ocr$.progress.set(progress);
}

export async function refreshQueue(): Promise<void> {
  try {
    ocr$.queue.set(await commands.getQueueStatus());
    ocr$.error.set(null);
  } catch (err) {
    ocr$.error.set(toAppError(err).userMessage);
  }
}

async function runQueueAction(action: () => Promise<QueueStatus>): Promise<void> {
  try {
    ocr$.queue.set(await action());
    ocr$.error.set(null);
  } catch (err) {
    ocr$.error.set(toAppError(err).userMessage);
  }
}

export const startOcrQueue = () => runQueueAction(() => commands.startOcrQueue());
export const pauseOcrQueue = () => runQueueAction(() => commands.pauseOcrQueue());
export const resumeOcrQueue = () => runQueueAction(() => commands.resumeOcrQueue());
export const retryFailedOcr = () => runQueueAction(() => commands.retryFailedOcr());
