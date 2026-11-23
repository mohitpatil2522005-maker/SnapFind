//! Smart capture / filename-suggestion state (Legend-State).
//!
//! Two origins:
//!   - `watch`  → toast-style cards in a fixed bottom-right stack (`pending`).
//!   - `smart`  → modal dialog (`smart`). Only one smart capture is active at a time.

import { observable } from '@legendapp/state';
import * as commands from '@/tauri/commands';
import { toAppError } from '@/lib/errors';
import type { CaptureError, CaptureRequest, CaptureSettings, ImageRecord } from '@/lib/db/types';

interface CaptureState {
  pending: CaptureRequest[];
  smart: CaptureRequest | null;
  error: string | null;
  settings: CaptureSettings | null;
  settingsLoading: boolean;
}

export const capture$ = observable<CaptureState>({
  pending: [],
  smart: null,
  error: null,
  settings: null,
  settingsLoading: false,
});

/**
 * Ids whose request is terminal (saved / renamed / discarded / dismissed).
 * A background analysis can emit a late `filename-suggestions` event that
 * raced with settlement; those must never resurrect a closed toast or modal.
 * The backend suppresses most of them — this is the frontend backstop.
 */
const settledIds = new Set<string>();

function settle(id: string): void {
  settledIds.add(id);
}

/** Reset store + settled-id memory. Used by tests. */
export function resetCaptureState(): void {
  settledIds.clear();
  capture$.pending.set([]);
  capture$.smart.set(null);
  capture$.error.set(null);
  capture$.settings.set(null);
  capture$.settingsLoading.set(false);
}

/**
 * Route a backend request to the watch toast stack or the smart modal.
 * Requests are upserted by `id`: a second event with the same id is a
 * background-analysis update and patches the entry in place instead of
 * spawning a duplicate toast.
 */
export function enqueueSuggestion(request: CaptureRequest): void {
  if (settledIds.has(request.id)) return; // late event after settlement
  if (request.origin === 'watch') {
    const pending = capture$.pending.get();
    const exists = pending.some((r) => r.id === request.id);
    if (exists) {
      patchSuggestions(request);
    } else {
      // The watcher can see one screenshot more than once (create + modify
      // events while the file is still being written) and it then arrives with
      // a fresh id. Match on the file path too, so a single screenshot can
      // never stack three identical toasts — the newest request replaces the
      // older one in place, keeping its position in the stack.
      const sameFile = request.imagePath
        ? pending.findIndex((r) => r.imagePath === request.imagePath)
        : -1;
      if (sameFile >= 0) {
        capture$.pending.set((prev) => prev.map((r, index) => (index === sameFile ? request : r)));
      } else {
        // Cap the toast stack: a fast folder import would otherwise pile up
        // un-dismissed toasts.
        const MAX_PENDING = 3;
        capture$.pending.set((prev) => {
          const next = [...prev, request];
          return next.length > MAX_PENDING ? next.slice(next.length - MAX_PENDING) : next;
        });
      }
    }
  } else {
    const current = capture$.smart.get();
    if (current && current.id === request.id) {
      patchSuggestions(request);
    } else {
      capture$.smart.set(request);
    }
  }
  capture$.error.set(null);
}

export function removePending(id: string): void {
  settle(id);
  capture$.pending.set((prev) => prev.filter((r) => r.id !== id));
}

export function clearSmart(): void {
  const smart = capture$.smart.get();
  if (smart) settle(smart.id);
  capture$.smart.set(null);
}

export function clearError(): void {
  capture$.error.set(null);
}

export async function loadSettings(): Promise<void> {
  capture$.settingsLoading.set(true);
  try {
    capture$.settings.set(await commands.getCaptureSettings());
    capture$.error.set(null);
  } catch (err) {
    capture$.error.set(toAppError(err).userMessage);
  } finally {
    capture$.settingsLoading.set(false);
  }
}

export async function refreshSettings(): Promise<void> {
  return loadSettings();
}

export async function dismiss(id: string): Promise<void> {
  try {
    await commands.dismissSuggestion(id);
    removePending(id);
    capture$.error.set(null);
  } catch (err) {
    capture$.error.set(toAppError(err).userMessage);
  }
}

export async function apply(id: string, name: string): Promise<ImageRecord> {
  try {
    const record = await commands.applyFilenameSuggestion(id, name);
    removePending(id);
    capture$.error.set(null);
    return record;
  } catch (err) {
    capture$.error.set(toAppError(err).userMessage);
    throw err;
  }
}

export async function saveSmart(id: string, name: string): Promise<ImageRecord> {
  try {
    const record = await commands.saveCapturedScreenshot(id, name);
    settle(id);
    capture$.smart.set(null);
    capture$.error.set(null);
    return record;
  } catch (err) {
    capture$.error.set(toAppError(err).userMessage);
    throw err;
  }
}

export async function discardSmart(id: string): Promise<void> {
  try {
    await commands.discardCaptured(id);
    settle(id);
    capture$.smart.set(null);
    capture$.error.set(null);
  } catch (err) {
    capture$.error.set(toAppError(err).userMessage);
  }
}

export async function captureNow(): Promise<CaptureRequest> {
  try {
    const request = await commands.captureScreenNow();
    capture$.error.set(null);
    return request;
  } catch (err) {
    capture$.error.set(toAppError(err).userMessage);
    throw err;
  }
}

/**
 * Patch an existing request with a background-analysis update (same `id`):
 * new suggestions/OCR text/status, keeping the preview when the update omits
 * it. No-op when the request is unknown or already settled.
 */
export function patchSuggestions(update: CaptureRequest): void {
  if (settledIds.has(update.id)) return;
  capture$.pending.set((prev) =>
    prev.map((r) => (r.id === update.id ? mergeRequest(r, update) : r)),
  );
  const smart = capture$.smart.get();
  if (smart && smart.id === update.id) {
    capture$.smart.set(mergeRequest(smart, update));
  }
}

/** Merge an analysis update into an existing request, keeping the preview
 *  (and paths) when the update omits them. */
function mergeRequest(current: CaptureRequest, update: CaptureRequest): CaptureRequest {
  return {
    ...current,
    ...update,
    previewDataUrl: update.previewDataUrl ?? current.previewDataUrl,
    imagePath: update.imagePath ?? current.imagePath,
    tempPath: update.tempPath ?? current.tempPath,
  };
}

/** Record a backend-emitted capture error into the store. */
export function setCaptureError(err: CaptureError): void {
  capture$.error.set(err.message);
}

/** Handle tray menu capture click - triggers smart capture flow */
export async function handleTrayCapture(): Promise<void> {
  try {
    const request = await captureNow();
    enqueueSuggestion(request);
  } catch (err) {
    capture$.error.set(toAppError(err).userMessage);
  }
}
