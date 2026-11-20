//! Typed wrappers around Tauri events (AGENTS.md: events via
//! `src/tauri/events.ts` with typed payloads).

import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  CaptureRequest,
  CaptureError,
  IndexProgress,
  OcrProgress,
} from '@/lib/db/types';

export const INDEX_PROGRESS_EVENT = 'index-progress';
export const OCR_PROGRESS_EVENT = 'ocr-progress';
export const FILENAME_SUGGESTIONS_EVENT = 'filename-suggestions';
export const CAPTURE_ERROR_EVENT = 'capture-error';

export function listenIndexProgress(
  handler: (payload: IndexProgress) => void,
): Promise<UnlistenFn> {
  return listen<IndexProgress>(INDEX_PROGRESS_EVENT, (event) => handler(event.payload));
}

export function listenOcrProgress(handler: (payload: OcrProgress) => void): Promise<UnlistenFn> {
  return listen<OcrProgress>(OCR_PROGRESS_EVENT, (event) => handler(event.payload));
}

export function listenFilenameSuggestions(
  handler: (payload: CaptureRequest) => void,
): Promise<UnlistenFn> {
  return listen<CaptureRequest>(
    FILENAME_SUGGESTIONS_EVENT,
    (event) => handler(event.payload),
  );
}

export function listenCaptureError(
  handler: (payload: CaptureError) => void,
): Promise<UnlistenFn> {
  return listen<CaptureError>(CAPTURE_ERROR_EVENT, (event) => handler(event.payload));
}
