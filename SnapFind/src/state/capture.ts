//! Capture state: filename suggestions from smart capture + watcher
//! (Legend-State). Consumes the `filename-suggestions` Tauri event.

import { observable } from '@legendapp/state';
import * as commands from '@/tauri/commands';
import { toAppError } from '@/lib/errors';
import type { CaptureRequest, CaptureSettings } from '@/lib/db/types';

interface CaptureState {
  /** The most-recently received suggestion set (null when none pending). */
  request: CaptureRequest | null;
  /** Whether a suggestion bar/modal is currently visible. */
  showing: boolean;
  /** Capture settings from the backend. */
  settings: CaptureSettings | null;
  /** Last error, if any. */
  error: string | null;
}

export const capture$ = observable<CaptureState>({
  request: null,
  showing: false,
  settings: null,
  error: null,
});

export function setCaptureRequest(request: CaptureRequest | null): void {
  capture$.request.set(request);
  capture$.showing.set(request !== null);
}

export function dismissCurrent(): void {
  const id = capture$.request.get()?.id;
  if (id) {
    void commands.dismissSuggestion(id);
  }
  capture$.request.set(null);
  capture$.showing.set(false);
}

export async function acceptSuggestion(
  index: number,
): Promise<{ filePath: string } | null> {
  const request = capture$.request.get();
  if (!request) return null;
  const suggestion = request.suggestions[index];
  if (!suggestion) return null;

  try {
    if (request.origin === 'watch') {
      // Rename an already-indexed file in place.
      return await commands.applyFilenameSuggestion(request.id, suggestion.name);
    }
    // Smart capture: move temp file to final location with chosen name.
    return await commands.saveCapturedScreenshot(
      request.id,
      suggestion.name,
    );
  } catch (err) {
    capture$.error.set(toAppError(err).userMessage);
    return null;
  }
}

export async function acceptCustomName(
  name: string,
): Promise<{ filePath: string } | null> {
  const request = capture$.request.get();
  if (!request) return null;

  try {
    if (request.origin === 'watch') {
      return await commands.applyFilenameSuggestion(request.id, name);
    }
    return await commands.saveCapturedScreenshot(request.id, name);
  } catch (err) {
    capture$.error.set(toAppError(err).userMessage);
    return null;
  }
}

export async function loadSettings(): Promise<void> {
  try {
    const settings = await commands.getCaptureSettings();
    capture$.settings.set(settings);
  } catch (err) {
    capture$.error.set(toAppError(err).userMessage);
  }
}

export async function updateSetting(
  key: string,
  value: string,
): Promise<void> {
  try {
    await commands.setCaptureSetting(key, value);
    await loadSettings();
  } catch (err) {
    capture$.error.set(toAppError(err).userMessage);
  }
}

export async function startSmartCapture(
  region?: { x: number; y: number; width: number; height: number },
): Promise<CaptureRequest | null> {
  try {
    const request = await commands.captureScreenNow(region);
    capture$.request.set(request);
    capture$.showing.set(true);
    return request;
  } catch (err) {
    capture$.error.set(toAppError(err).userMessage);
    return null;
  }
}

export async function discardSmartCapture(): Promise<void> {
  const id = capture$.request.get()?.id;
  if (id) {
    try {
      await commands.discardCaptured(id);
    } catch {
      // Ignore errors on discard — best effort.
    }
  }
  capture$.request.set(null);
  capture$.showing.set(false);
}