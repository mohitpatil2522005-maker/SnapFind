//! Typed wrappers around Tauri events (AGENTS.md: events via
//! `src/tauri/events.ts` with typed payloads).

import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  CaptureRequest,
  CaptureError,
  EmbeddingProgress,
  FaceModelProgress,
  IndexProgress,
  OcrProgress,
  QrShareEvent,
} from '@/lib/db/types';
import type { GalleryUploadProgress } from '@/tauri/share';

export const INDEX_PROGRESS_EVENT = 'index-progress';
export const FACE_MODEL_PROGRESS_EVENT = 'face-model-progress';
export const OCR_PROGRESS_EVENT = 'ocr-progress';
export const EMBEDDING_PROGRESS_EVENT = 'embedding-progress';
export const FILENAME_SUGGESTIONS_EVENT = 'filename-suggestions';
export const CAPTURE_ERROR_EVENT = 'capture-error';
export const TRAY_CAPTURE_EVENT = 'tray-capture';
export const TRAY_REINDEX_EVENT = 'tray-reindex';
export const SEARCH_SUMMONED_EVENT = 'search-summoned';
export const SETTINGS_SUMMONED_EVENT = 'settings-summoned';
/** Settings asks the library window to build its face engine. */
export const FACE_LOAD_ENGINE_EVENT = 'face://load-engine';
export const GALLERY_UPLOAD_PROGRESS_EVENT = 'gallery-upload-progress';

export function listenIndexProgress(
  handler: (payload: IndexProgress) => void,
): Promise<UnlistenFn> {
  return listen<IndexProgress>(INDEX_PROGRESS_EVENT, (event) => handler(event.payload));
}

export function listenOcrProgress(handler: (payload: OcrProgress) => void): Promise<UnlistenFn> {
  return listen<OcrProgress>(OCR_PROGRESS_EVENT, (event) => handler(event.payload));
}

/** Progress of the Jina embedding index (text and image channels). */
export function listenEmbeddingProgress(
  handler: (payload: EmbeddingProgress) => void,
): Promise<UnlistenFn> {
  return listen<EmbeddingProgress>(EMBEDDING_PROGRESS_EVENT, (event) => handler(event.payload));
}

export function listenFilenameSuggestions(
  handler: (payload: CaptureRequest) => void,
): Promise<UnlistenFn> {
  return listen<CaptureRequest>(FILENAME_SUGGESTIONS_EVENT, (event) => handler(event.payload));
}

export function listenCaptureError(handler: (payload: CaptureError) => void): Promise<UnlistenFn> {
  return listen<CaptureError>(CAPTURE_ERROR_EVENT, (event) => handler(event.payload));
}

export function listenTrayCapture(handler: () => void): Promise<UnlistenFn> {
  return listen(TRAY_CAPTURE_EVENT, () => handler());
}

export function listenTrayReindex(handler: () => void): Promise<UnlistenFn> {
  return listen(TRAY_REINDEX_EVENT, () => handler());
}

export function listenSearchSummoned(handler: () => void): Promise<UnlistenFn> {
  return listen(SEARCH_SUMMONED_EVENT, () => handler());
}

export function listenSettingsSummoned(handler: () => void): Promise<UnlistenFn> {
  return listen(SETTINGS_SUMMONED_EVENT, () => handler());
}

/**
 * The Settings window asked for the face models to be loaded. Only the library
 * window (where the People view lives) answers it, because the ONNX sessions
 * belong to a webview.
 */
export function listenFaceLoadEngine(handler: () => void): Promise<UnlistenFn> {
  return listen(FACE_LOAD_ENGINE_EVENT, () => handler());
}

/** Download progress of the InsightFace buffalo_l model files. */
export function listenFaceModelProgress(
  handler: (payload: FaceModelProgress) => void,
): Promise<UnlistenFn> {
  return listen<FaceModelProgress>(FACE_MODEL_PROGRESS_EVENT, (event) => handler(event.payload));
}

/** Progress and status events from the QR sharing sidecar. */
export const QR_SHARE_EVENT = 'qr-share-event';

export function listenQrShare(handler: (payload: QrShareEvent) => void): Promise<UnlistenFn> {
  return listen<QrShareEvent>(QR_SHARE_EVENT, (event) => handler(event.payload));
}

/** Throttled per-file progress during cloud gallery upload. */
export async function listenGalleryUploadProgress(
  handler: (payload: GalleryUploadProgress) => void,
): Promise<UnlistenFn> {
  if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window)) {
    return () => {};
  }
  try {
    return await listen<GalleryUploadProgress>(GALLERY_UPLOAD_PROGRESS_EVENT, (event) =>
      handler(event.payload),
    );
  } catch {
    return () => {};
  }
}
