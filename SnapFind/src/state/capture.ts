//! Smart capture / filename-suggestion state (Legend-State).
//!
//! Two origins:
//!   - `watch`  → toast-style cards in a fixed bottom-right stack (`pending`).
//!   - `smart`  → modal dialog (`smart`). Only one smart capture is active at a time.

import { observable } from '@legendapp/state';
import * as commands from '@/tauri/commands';
import { toAppError } from '@/lib/errors';
import type {
  CaptureError,
  CaptureRequest,
  CaptureSettings,
  FilenameSuggestion,
  ImageRecord,
} from '@/lib/db/types';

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

export function enqueueSuggestion(request: CaptureRequest): void {
  if (request.origin === 'watch') {
    capture$.pending.set((prev) => [...prev, request]);
  } else {
    capture$.smart.set(request);
  }
  capture$.error.set(null);
}

export function removePending(id: string): void {
  capture$.pending.set((prev) => prev.filter((r) => r.id !== id));
}

export function clearSmart(): void {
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

/** Update the suggestion list for an existing request (watch or smart). */
export function patchSuggestions(id: string, suggestions: FilenameSuggestion[]): void {
  capture$.pending.set((prev) => prev.map((r) => (r.id === id ? { ...r, suggestions } : r)));
  const smart = capture$.smart.get();
  if (smart && smart.id === id) {
    capture$.smart.set({ ...smart, suggestions });
  }
}

/** Record a backend-emitted capture error into the store. */
export function setCaptureError(err: CaptureError): void {
  capture$.error.set(err.message);
}
