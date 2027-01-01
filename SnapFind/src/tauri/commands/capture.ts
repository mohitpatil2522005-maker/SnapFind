//! Smart screen capture and filename suggestions.

import { invoke } from '@tauri-apps/api/core';
import type { CaptureRequest, CaptureSettings, ImageRecord } from '@/lib/db/types';

// ---------------------------------------------------------------------------
// Smart capture / filename suggestions
// ---------------------------------------------------------------------------

export function getCaptureSettings(): Promise<CaptureSettings> {
  return invoke<CaptureSettings>('get_capture_settings');
}

export function setCaptureSetting(key: string, value: string): Promise<void> {
  return invoke('set_capture_setting', { key, value });
}

export function listWatchedFolders(): Promise<string[]> {
  return invoke<string[]>('list_watched_folders');
}

export function addWatchedFolder(path: string): Promise<void> {
  return invoke('add_watched_folder', { path });
}

export function removeWatchedFolder(path: string): Promise<void> {
  return invoke('remove_watched_folder', { path });
}

export function captureScreenNow(): Promise<CaptureRequest> {
  return invoke<CaptureRequest>('capture_screen_now');
}

export function saveCapturedScreenshot(id: string, name: string): Promise<ImageRecord> {
  return invoke<ImageRecord>('save_captured_screenshot', { id, name });
}

export function discardCaptured(id: string): Promise<void> {
  return invoke('discard_captured', { id });
}

export function applyFilenameSuggestion(id: string, name: string): Promise<ImageRecord> {
  return invoke<ImageRecord>('apply_filename_suggestion', { id, name });
}

export function dismissSuggestion(id: string): Promise<void> {
  return invoke('dismiss_suggestion', { id });
}
