//! Tags, backup/restore, reindexing and smart collections.

import { invoke } from '@tauri-apps/api/core';

// ---------------------------------------------------------------------------
// Tags
// ---------------------------------------------------------------------------

export interface TagInfo {
  id: string;
  name: string;
  color: string | null;
  imageCount: number;
}

export function listTags(): Promise<TagInfo[]> {
  return invoke<TagInfo[]>('list_tags');
}

export function createTag(name: string, color: string | null = null): Promise<TagInfo> {
  return invoke<TagInfo>('create_tag', { name, color });
}

export function updateTag(id: string, name: string, color: string | null = null): Promise<TagInfo> {
  return invoke<TagInfo>('update_tag', { id, name, color });
}

export function deleteTag(id: string): Promise<boolean> {
  return invoke<boolean>('delete_tag', { id });
}

export function tagImage(imageId: string, tagId: string): Promise<void> {
  return invoke('tag_image', { imageId, tagId });
}

export function untagImage(imageId: string, tagId: string): Promise<void> {
  return invoke('untag_image', { imageId, tagId });
}

export function getImageTags(imageId: string): Promise<TagInfo[]> {
  return invoke<TagInfo[]>('get_image_tags', { imageId });
}

// ---------------------------------------------------------------------------
// Backup (Export My Data / restore as JSONL)
// ---------------------------------------------------------------------------

export interface BackupReport {
  imagesRestored: number;
  ocrRestored: number;
  tagsRestored: number;
  skipped: number;
  errors: string[];
}

/** Serialize the live library (metadata + OCR text + tag names) as JSONL. */
export function exportLibraryJsonl(): Promise<string> {
  return invoke<string>('export_library_jsonl');
}

/** Restore a backup payload produced by `exportLibraryJsonl`. */
export function importLibraryBackup(jsonl: string): Promise<BackupReport> {
  return invoke<BackupReport>('import_library_backup', { jsonl });
}

export type ReindexMode = 'metadata' | 'search-index' | 'ocr' | 'full';

export interface ReindexReport {
  mode: string;
  imagesScanned: number;
  thumbnailsRegenerated: number;
  ocrEnqueued: number;
  indexRebuilt: boolean;
}

/** Re-index the library: metadata | search-index | ocr | full (Workstream C). */
export function reindexLibrary(mode: ReindexMode): Promise<ReindexReport> {
  return invoke<ReindexReport>('reindex_library', { mode });
}

// ---------------------------------------------------------------------------
// Smart collections (saved live-evaluated searches)
// ---------------------------------------------------------------------------

export interface SmartQuery {
  text?: string | null;
  dateFrom?: number | null;
  dateTo?: number | null;
  folder?: string | null;
  tags: string[];
  confidenceMin?: number | null;
  sources: string[];
}

export interface SmartCollectionInfo {
  id: string;
  name: string;
  query: SmartQuery;
  matchCount: number;
  createdAt: number;
  updatedAt: number;
}

export function listSmartCollections(): Promise<SmartCollectionInfo[]> {
  return invoke<SmartCollectionInfo[]>('list_smart_collections');
}

export function createSmartCollection(
  name: string,
  query: SmartQuery,
): Promise<SmartCollectionInfo> {
  return invoke<SmartCollectionInfo>('create_smart_collection', { name, query });
}

export function updateSmartCollection(
  id: string,
  name: string,
  query: SmartQuery,
): Promise<SmartCollectionInfo> {
  return invoke<SmartCollectionInfo>('update_smart_collection', { id, name, query });
}

export function deleteSmartCollection(id: string): Promise<boolean> {
  return invoke<boolean>('delete_smart_collection', { id });
}

export function getSmartCollectionImages(id: string): Promise<string[]> {
  return invoke<string[]>('get_smart_collection_images', { id });
}
