//! Android folder import (Storage Access Framework).

import { invoke } from '@tauri-apps/api/core';
import type {
  AndroidFolderInfo,
  FolderImportReport,
  FolderPick,
  FreeSpace,
  ImportReport,
  RemovedFolderReport,
} from '@/lib/db/types';

// ---------------------------------------------------------------------------
// Android folder import (Storage Access Framework)
// ---------------------------------------------------------------------------

export function pickAndroidFolder(): Promise<FolderPick | null> {
  return invoke<FolderPick | null>('pick_android_folder', {});
}

export interface ImportAndroidFolderInput {
  uri: string;
  folderName?: string;
  maxDimension?: number;
  quality?: number;
}

export function importAndroidFolder(input: ImportAndroidFolderInput): Promise<FolderImportReport> {
  return invoke<FolderImportReport>('import_android_folder', {
    uri: input.uri,
    folderName: input.folderName,
    maxDimension: input.maxDimension,
    quality: input.quality,
  });
}

export function releaseAndroidFolder(uri: string): Promise<void> {
  return invoke('release_android_folder', { uri });
}

export function androidFreeSpace(): Promise<FreeSpace> {
  return invoke<FreeSpace>('android_free_space', {});
}

/** Persisted SAF folders with their indexed photo counts. */
export function listAndroidFolders(): Promise<AndroidFolderInfo[]> {
  return invoke<AndroidFolderInfo[]>('list_android_folders');
}

export function rememberAndroidFolder(uri: string, name: string, folder: string): Promise<void> {
  return invoke('remember_android_folder', { uri, name, folder });
}

export function forgetAndroidFolder(folder: string): Promise<void> {
  return invoke('forget_android_folder', { folder });
}

/** Soft-delete the folder's photos, remove its copies and release the SAF grant. */
export function removeLibraryFolder(folder: string, uri?: string): Promise<RemovedFolderReport> {
  return invoke<RemovedFolderReport>('remove_library_folder', { folder, uri: uri ?? null });
}

/** Re-copy a persisted SAF tree and index any new photos. */
export function rescanAndroidFolder(uri: string, folderName: string): Promise<ImportReport> {
  return invoke<ImportReport>('rescan_android_folder', { uri, folderName });
}
