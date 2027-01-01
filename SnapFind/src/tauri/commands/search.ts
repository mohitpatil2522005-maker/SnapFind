//! Local CLIP/EmbeddingGemma indexes, search and the OCR queue.

import { invoke } from '@tauri-apps/api/core';
import type {
  FolderInfo,
  OcrFailure,
  OcrRecord,
  QueueStatus,
  SearchPage,
  SearchQuery,
} from '@/lib/db/types';

// ---------------------------------------------------------------------------
// Local CLIP (on-device embeddings, src/lib/clip/)
// ---------------------------------------------------------------------------

export function readModelBytes(modelId: string, fileName?: string): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>('read_model_bytes', fileName ? { modelId, fileName } : { modelId });
}

export function fetchClipTokenizer(): Promise<string> {
  return invoke<string>('fetch_clip_tokenizer');
}

export interface LocalClipStatus {
  modelInstalled: boolean;
  indexed: number;
  total: number;
}

export interface LocalClipMatch {
  imageId: string;
  score: number;
}

export function localClipStatus(): Promise<LocalClipStatus> {
  return invoke<LocalClipStatus>('local_clip_status');
}

export function saveLocalEmbedding(
  imageId: string,
  embedding: Uint8Array,
  contentSha256: string,
): Promise<void> {
  return invoke('save_local_embedding', { imageId, embedding, contentSha256 });
}

export function searchLocalClip(queryEmbedding: Uint8Array, limit = 24): Promise<LocalClipMatch[]> {
  return invoke<LocalClipMatch[]>('search_local_clip', { queryEmbedding, limit });
}

export function clearLocalClipIndex(): Promise<number> {
  return invoke<number>('clear_local_clip_index');
}

export function listUnindexedForClip(): Promise<string[]> {
  return invoke<string[]>('list_unindexed_for_clip');
}

// ---------------------------------------------------------------------------
// Local EmbeddingGemma meaning index (webview inference, Rust cosine rank)
// ---------------------------------------------------------------------------

export interface LocalMeaningStatus {
  /** embeddinggemma-2-text model fully downloaded (all files). */
  modelInstalled: boolean;
  /** Indexable images with a stored local embedding. */
  indexed: number;
  /** Live images that have OCR text (the indexable universe). */
  total: number;
}

export interface LocalMeaningMatch {
  imageId: string;
  score: number;
}

export function localMeaningStatus(): Promise<LocalMeaningStatus> {
  return invoke<LocalMeaningStatus>('local_meaning_status');
}

export function saveLocalMeaningEmbedding(
  imageId: string,
  embedding: Uint8Array,
  contentSha256: string,
): Promise<void> {
  return invoke('save_local_meaning_embedding', { imageId, embedding, contentSha256 });
}

export function searchLocalMeaning(
  queryEmbedding: Uint8Array,
  limit = 24,
): Promise<LocalMeaningMatch[]> {
  return invoke<LocalMeaningMatch[]>('search_local_meaning', { queryEmbedding, limit });
}

export function clearLocalMeaningIndex(): Promise<number> {
  return invoke<number>('clear_local_meaning_index');
}

export function listUnindexedForMeaning(): Promise<string[]> {
  return invoke<string[]>('list_unindexed_for_meaning');
}

export function getOcrLanguageSuggestions(uiLocale: string): Promise<string[]> {
  return invoke<string[]>('get_ocr_language_suggestions', { uiLocale });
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

/** Failed OCR jobs with the engine's real error string. */
export function getOcrFailures(limit = 20): Promise<OcrFailure[]> {
  return invoke<OcrFailure[]>('get_ocr_failures', { limit });
}
