//! Images, import, previews, copy and library stats.

import { invoke } from '@tauri-apps/api/core';
import type {
  CacheStats,
  CopyGroupsReport,
  CopyGroupsRequest,
  CopyReport,
  CopyRequest,
  DriveInfo,
  ExternalListing,
  ImageRecord,
  ImportReport,
  LibraryStats,
  PhotoLocation,
  SimilarFoldersPlan,
} from '@/lib/db/types';

// ---------------------------------------------------------------------------
// Images & import
// ---------------------------------------------------------------------------

export function importFolder(path: string): Promise<ImportReport> {
  return invoke<ImportReport>('import_folder', { path });
}

/**
 * Add user-picked files ("upload"). Images are indexed where they already live;
 * nothing is moved or rewritten.
 *
 * `folder` is an optional display label for imported photos (used by the
 * Android folder import, which stages copies into app-private storage).
 */
export function importFiles(paths: string[], folder?: string | null): Promise<ImportReport> {
  return invoke<ImportReport>('import_files', { paths, folder });
}

/**
 * Drives, pendrives and picture folders that can be browsed read-only
 * ("Photos on this PC").
 */
export function listPhotoLocations(): Promise<PhotoLocation[]> {
  return invoke<PhotoLocation[]>('list_photo_locations');
}

/** List photos inside an external folder without importing anything. */
export function listExternalImages(
  folder: string,
  limit?: number,
  offset?: number,
): Promise<ExternalListing> {
  return invoke<ExternalListing>('list_external_images', { folder, limit, offset });
}

/** 256px preview of a file outside the library. */
export function getExternalThumbnail(path: string): Promise<string> {
  return invoke<string>('get_external_thumbnail', { path });
}

/** Full-size preview of a file outside the library. */
export function getExternalDataUrl(path: string): Promise<string> {
  return invoke<string>('get_external_data_url', { path });
}

/**
 * Copy the originals of the selected photos into `destination`. The backend
 * reports `requiresConfirmation` for system folders instead of failing, so the
 * caller shows a confirm dialog and retries with `allowSystemDirs: true`.
 */
export function copyImages(request: CopyRequest): Promise<CopyReport> {
  return invoke<CopyReport>('copy_images', { ...request });
}

/**
 * Split the given photos into look-alike folders (dry run, nothing written):
 * the same clustering that powers SnapFind's virtual photo groups.
 */
export function planSimilarFolders(imageIds: string[]): Promise<SimilarFoldersPlan> {
  return invoke<SimilarFoldersPlan>('plan_similar_folders', { imageIds });
}

/**
 * Copy each look-alike group into its own sub-folder of `destination`.
 * Originals are only read; system destinations return `requiresConfirmation`.
 */
export function copyImageGroups(request: CopyGroupsRequest): Promise<CopyGroupsReport> {
  return invoke<CopyGroupsReport>('copy_image_groups', { ...request });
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

/**
 * List all mounted drives with details (removable flag, space, file system).
 */
export function listDrives(): Promise<DriveInfo[]> {
  return invoke<DriveInfo[]>('list_drives');
}
