//! Typed wrappers around Tauri `invoke()` (AGENTS.md: all IPC goes through
//! `src/tauri/commands.ts`). Arguments are camelCase on the wire.

import { invoke } from '@tauri-apps/api/core';
import type {
  CaptureRequest,
  CaptureSettings,
  CacheStats,
  FolderInfo,
  ImageRecord,
  ImportReport,
  JinaTestResult,
  LibraryStats,
  OcrRecord,
  QueueStatus,
  SearchPage,
  SearchQuery,
  SemanticStatus,
} from '@/lib/db/types';

// ---------------------------------------------------------------------------
// Images & import
// ---------------------------------------------------------------------------

export function importFolder(path: string): Promise<ImportReport> {
  return invoke<ImportReport>('import_folder', { path });
}

export function listImages(limit: number, offset: number): Promise<ImageRecord[]> {
  return invoke<ImageRecord[]>('list_images', { limit, offset });
}

export function getImage(id: string): Promise<ImageRecord | null> {
  return invoke<ImageRecord | null>('get_image', { id });
}

export function deleteImage(id: string): Promise<void> {
  return invoke('delete_image', { id });
}

/** 256px thumbnail as a data URL (`data:image/jpeg;base64,…`). */
export function getThumbnail(id: string): Promise<string | null> {
  return invoke<string | null>('get_thumbnail', { id });
}

/** Full-size image as a data URL (detail view; no filesystem capability). */
export function getImageDataUrl(id: string): Promise<string> {
  return invoke<string>('get_image_data_url', { id });
}

export function getStats(): Promise<LibraryStats> {
  return invoke<LibraryStats>('get_stats');
}

export function getThumbnailCacheStats(): Promise<CacheStats> {
  return invoke<CacheStats>('get_thumbnail_cache_stats');
}

export function clearThumbnailCache(): Promise<void> {
  return invoke('clear_thumbnail_cache');
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export function getSettings(): Promise<Record<string, string>> {
  return invoke<Record<string, string>>('get_settings');
}

export function setSetting(key: string, value: string): Promise<void> {
  return invoke('set_setting', { key, value });
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export function searchImages(query: SearchQuery): Promise<SearchPage> {
  return invoke<SearchPage>('search_images', { query });
}

export function listSearchFolders(): Promise<FolderInfo[]> {
  return invoke<FolderInfo[]>('list_search_folders');
}

export function rebuildSearchIndex(): Promise<void> {
  return invoke('rebuild_search_index');
}

export function getOcrResult(imageId: string): Promise<OcrRecord | null> {
  return invoke<OcrRecord | null>('get_ocr_result', { imageId });
}

// ---------------------------------------------------------------------------
// OCR queue
// ---------------------------------------------------------------------------

export function startOcrQueue(): Promise<QueueStatus> {
  return invoke<QueueStatus>('start_ocr_queue');
}

export function pauseOcrQueue(): Promise<QueueStatus> {
  return invoke<QueueStatus>('pause_ocr_queue');
}

export function resumeOcrQueue(): Promise<QueueStatus> {
  return invoke<QueueStatus>('resume_ocr_queue');
}

export function retryFailedOcr(): Promise<QueueStatus> {
  return invoke<QueueStatus>('retry_failed_ocr');
}

export function getQueueStatus(): Promise<QueueStatus> {
  return invoke<QueueStatus>('get_queue_status');
}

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

// ---------------------------------------------------------------------------
// Semantic ranking with Jina AI (see docs/jina-semantic-search.md)
// ---------------------------------------------------------------------------

export function getSemanticStatus(): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('get_semantic_status');
}

export function setJinaApiKey(key: string): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('set_jina_api_key', { key });
}

export function clearJinaApiKey(): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('clear_jina_api_key');
}

export function testJinaConnection(): Promise<JinaTestResult> {
  return invoke<JinaTestResult>('test_jina_connection');
}

export function startSemanticIndex(): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('start_semantic_index');
}

export function pauseSemanticIndex(): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('pause_semantic_index');
}

export function resumeSemanticIndex(): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('resume_semantic_index');
}

export function rebuildSemanticIndex(): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('rebuild_semantic_index');
}
