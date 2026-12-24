//! Typed wrappers around Tauri `invoke()` (AGENTS.md: all IPC goes through
//! `src/tauri/commands.ts`). Arguments are camelCase on the wire.

import { invoke } from '@tauri-apps/api/core';
import type {
  CaptureRequest,
  CaptureSettings,
  CacheStats,
  CopyGroupsReport,
  CopyGroupsRequest,
  CopyReport,
  CopyRequest,
  DriveInfo,
  SimilarFoldersPlan,
  FolderInfo,
  ImageRecord,
  ExternalListing,
  AndroidFolderInfo,
  FolderImportReport,
  FolderPick,
  FreeSpace,
  RemovedFolderReport,
  ImportReport,
  JinaTestResult,
  LibraryStats,
  OcrFailure,
  OcrRecord,
  PhotoLocation,
  QueueStatus,
  SearchPage,
  SearchQuery,
  SemanticStatus,
  GroupImage,
  GroupMember,
  GroupingReport,
  VisualGroup,
  FaceMatch,
  FaceModelsStatus,
  FaceOverview,
  FacePerson,
  FaceBox,
  FaceStatus,
  NewFace,
  PeopleReport,
  QrDownloadReport,
  QrDownloadRequest,
  QrOfferReport,
  QrShareSession,
  VisualSearchResponse,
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
// Local database encryption (SQLCipher builds only; see db/mod.rs).
// The passphrase itself never comes back — only availability/configured
// booleans cross the IPC boundary.
// ---------------------------------------------------------------------------

/** True only on builds compiled with `--features encrypted`. */
export function dbEncryptionAvailable(): Promise<boolean> {
  return invoke<boolean>('db_encryption_available');
}

/** True when a passphrase is stored (OS keyring or environment variable). */
export function dbPassphraseConfigured(): Promise<boolean> {
  return invoke<boolean>('db_passphrase_configured');
}

/** Re-key the database and save the passphrase in the OS keyring. */
export function setDbPassphrase(passphrase: string): Promise<void> {
  return invoke('set_db_passphrase', { passphrase });
}

/** Decrypt the database in place and delete the keyring entry. */
export function removeDbPassphrase(): Promise<void> {
  return invoke('remove_db_passphrase');
}

// ---------------------------------------------------------------------------
// App lock (PIN gate over the window; see commands/settings.rs). Only the
// configured boolean and timeout cross the IPC boundary — never the PIN
// or its hash.
// ---------------------------------------------------------------------------

export interface AppLockStatus {
  configured: boolean;
  /** Auto-lock after this many idle minutes; 0 = lock on restart only. */
  timeoutMinutes: number;
}

export function getAppLockStatus(): Promise<AppLockStatus> {
  return invoke<AppLockStatus>('get_app_lock_status');
}

export function setAppLockPin(pin: string): Promise<void> {
  return invoke('set_app_lock_pin', { pin });
}

export function verifyAppLockPin(pin: string): Promise<boolean> {
  return invoke<boolean>('verify_app_lock_pin', { pin });
}

export function clearAppLockPin(pin: string): Promise<void> {
  return invoke('clear_app_lock_pin', { pin });
}

// ---------------------------------------------------------------------------
// Settings windows / on-device models (optional backend contract —
// docs/settings-contract.md). Every wrapper may reject while the command is
// unimplemented; callers degrade instead of assuming success.
// ---------------------------------------------------------------------------

/** One file of a model (multi-file models stream each file in turn). */
export interface ModelFileStatus {
  /** On-disk file name inside the model folder. */
  fileName: string;
  /** Direct file URL to stream from, when verified. */
  downloadUrl: string | null;
  totalBytes: number;
  downloadedBytes: number;
  installed: boolean;
}

export interface ModelStatus {
  id: string;
  displayName: string;
  totalBytes: number;
  downloadedBytes: number;
  installed: boolean;
  /** Source page, when verified; `null` for models without a verified repo. */
  sourceUrl: string | null;
  /** Direct file URL of the primary file, when verified. */
  downloadUrl: string | null;
  /** Per-file state, in download order. */
  files: ModelFileStatus[];
  license: string;
  /** Whether the UI may start a download for this model. */
  downloadAvailable: boolean;
}

export function getModelStatus(modelId: string): Promise<ModelStatus> {
  return invoke<ModelStatus>('get_model_status', { modelId });
}

export function listModels(): Promise<ModelStatus[]> {
  return invoke<ModelStatus[]>('list_models');
}

export interface AppPaths {
  dataDir: string;
  logFile: string;
}

export function getAppPaths(): Promise<AppPaths> {
  return invoke<AppPaths>('get_app_paths');
}

export interface SupportedLocale {
  code: string;
  englishName: string;
  nativeName: string;
  dir: 'ltr' | 'rtl';
  intlLocale: string;
  suggestedOcrLanguages: string[];
}

export function getSupportedLocales(): Promise<SupportedLocale[]> {
  return invoke<SupportedLocale[]>('get_supported_locales');
}

/**
 * Append one downloaded chunk to the on-disk model file. Raw body upload:
 * the chunk travels as `application/octet-stream`, metadata as headers (the
 * `tauri::ipc::Request` form allows only one parameter).
 */
export function saveModelChunk(
  modelId: string,
  offset: number,
  chunk: Uint8Array,
  fileName?: string,
): Promise<number> {
  const headers: Record<string, string> = {
    'x-model-id': modelId,
    'x-offset': String(offset),
  };
  // Multi-file models (EmbeddingGemma) name which file the chunk belongs
  // to; single-file models omit it and get the primary file.
  if (fileName) headers['x-file-name'] = fileName;
  return invoke<number>('save_model_chunk', chunk, { headers });
}

export function setSearchHotkey(shortcut: string): Promise<void> {
  return invoke('set_search_hotkey', { shortcut });
}

export function openDataFolder(): Promise<void> {
  return invoke('open_data_folder');
}

export function openLog(): Promise<void> {
  return invoke('open_log');
}

/**
 * Build the opt-in diagnostics bundle (counts, redacted settings, scrubbed
 * log tail) as a JSON string. Generated locally; the caller decides whether
 * to save/share it (docs/support-plan.md).
 */
export function exportDiagnostics(): Promise<string> {
  return invoke<string>('export_diagnostics');
}

/** Device-sync readiness (docs/sync.md). The token itself is never returned. */
export interface SyncStatus {
  enabled: boolean;
  mode: string;
  endpointConfigured: boolean;
  tokenConfigured: boolean;
  configured: boolean;
}

export function getSyncStatus(): Promise<SyncStatus> {
  return invoke<SyncStatus>('get_sync_status');
}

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

/** Re-arm embedding jobs that exhausted their retries. */
export function retryFailedEmbeddings(): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('retry_failed_embeddings');
}

// ---------------------------------------------------------------------------
// Visual model: search with an image + virtual photo groups
// ---------------------------------------------------------------------------

/** Search the library with an image from disk (exact + look-alike matches). */
export function searchByImage(path: string, limit?: number): Promise<VisualSearchResponse> {
  return invoke<VisualSearchResponse>('search_by_image', { path, limit: limit ?? null });
}

/** Re-use an imported image's stored visual vector ("Find similar"). */
export function searchSimilarImages(
  imageId: string,
  limit?: number,
): Promise<VisualSearchResponse> {
  return invoke<VisualSearchResponse>('search_similar_images', {
    imageId,
    limit: limit ?? null,
  });
}

export function getImageGroups(): Promise<VisualGroup[]> {
  return invoke<VisualGroup[]>('get_image_groups');
}

export function getGroupMembers(groupId: string): Promise<GroupMember[]> {
  return invoke<GroupMember[]>('get_group_members', { groupId });
}

export function getGroupImages(groupId: string): Promise<GroupImage[]> {
  return invoke<GroupImage[]>('get_group_images', { groupId });
}

export function getImageGroupsForImage(imageId: string): Promise<VisualGroup[]> {
  return invoke<VisualGroup[]>('get_image_groups_for_image', { imageId });
}

export function rebuildImageGroups(): Promise<GroupingReport> {
  return invoke<GroupingReport>('rebuild_image_groups');
}

export function createImageGroup(name: string): Promise<VisualGroup> {
  return invoke<VisualGroup>('create_image_group', { name });
}

export function renameImageGroup(groupId: string, name: string): Promise<VisualGroup> {
  return invoke<VisualGroup>('rename_image_group', { groupId, name });
}

export function deleteImageGroup(groupId: string): Promise<void> {
  return invoke('delete_image_group', { groupId });
}

export function addImageToGroup(groupId: string, imageId: string): Promise<void> {
  return invoke('add_image_to_group', { groupId, imageId });
}

export function removeImageFromGroup(groupId: string, imageId: string): Promise<void> {
  return invoke('remove_image_from_group', { groupId, imageId });
}

// ---------------------------------------------------------------------------
// Face search (local InsightFace buffalo_l)
// ---------------------------------------------------------------------------

/** Are the ONNX model files already on disk? */
export function faceModelsStatus(): Promise<FaceModelsStatus> {
  return invoke<FaceModelsStatus>('face_models_status');
}

/** Download the InsightFace buffalo_l detector and recognizer. */
export function downloadFaceModels(): Promise<FaceModelsStatus> {
  return invoke<FaceModelsStatus>('download_face_models');
}

/** Raw ONNX bytes for ONNX Runtime Web. */
export function readFaceModel(kind: 'detector' | 'recognizer'): Promise<ArrayBuffer> {
  return invoke<ArrayBuffer>('read_face_model', { kind });
}

export function getFaceStatus(): Promise<FaceStatus> {
  return invoke<FaceStatus>('get_face_status');
}

export function setFaceSearchEnabled(enabled: boolean): Promise<FaceStatus> {
  return invoke<FaceStatus>('set_face_search_enabled', { enabled });
}

/** Photos that have never been analysed, so the indexer can chew through them. */
export function listImagesForFaceScan(limit = 24): Promise<ImageRecord[]> {
  return invoke<ImageRecord[]>('list_images_for_face_scan', { limit });
}

/**
 * Downscaled (long edge ≤ 1024 px) JPEG of one photo, as a data URL.
 *
 * The scanner deliberately does not use `getImageDataUrl`: a full phone photo
 * is 10–40 MB once base64-encoded, and decoding it for every photo dominated
 * indexing time.
 */
export function getFaceScanSource(imageId: string): Promise<string> {
  return invoke<string>('get_face_scan_source', { id: imageId });
}

/** Store the faces the webview found in one photo (replaces older results). */
export function saveFaceScan(imageId: string, faces: NewFace[]): Promise<string[]> {
  return invoke<string[]>('save_face_scan', { imageId, faces });
}

export function getImageFaces(imageId: string): Promise<FaceBox[]> {
  return invoke<FaceBox[]>('get_image_faces', { imageId });
}

export function listFaceOverview(limit = 40, offset = 0): Promise<FaceOverview[]> {
  return invoke<FaceOverview[]>('list_face_overview', { limit, offset });
}

/** Photos of the same person, by descriptor. */
export function searchByFace(
  embedding: number[],
  threshold?: number,
  limit = 60,
): Promise<FaceMatch[]> {
  return invoke<FaceMatch[]>('search_by_face', { embedding, threshold, limit });
}

/** Photos of the same person, by a face already in the index. */
export function searchByFaceId(
  faceId: string,
  threshold?: number,
  limit = 60,
): Promise<FaceMatch[]> {
  return invoke<FaceMatch[]>('search_by_face_id', { faceId, threshold, limit });
}

export function rebuildFacePeople(): Promise<PeopleReport> {
  return invoke<PeopleReport>('rebuild_face_people');
}

export function listFacePeople(): Promise<FacePerson[]> {
  return invoke<FacePerson[]>('list_face_people');
}

export function getFacePersonImages(
  personId: string,
  limit = 60,
  offset = 0,
): Promise<ImageRecord[]> {
  return invoke<ImageRecord[]>('get_face_person_images', { personId, limit, offset });
}

export function renameFacePerson(personId: string, name: string): Promise<void> {
  return invoke<void>('rename_face_person', { personId, name });
}

export function deleteFacePerson(personId: string): Promise<void> {
  return invoke<void>('delete_face_person', { personId });
}

/** Delete every face template and person. Library photos stay untouched. */
export function clearFaceIndex(): Promise<FaceStatus> {
  return invoke<FaceStatus>('clear_face_index');
}

// ---------------------------------------------------------------------------
// QR sharing (AlterSend sidecar)
// ---------------------------------------------------------------------------

export function qrShareHost(): Promise<QrShareSession> {
  return invoke<QrShareSession>('qr_share_host');
}

export function qrShareJoin(topic: string): Promise<QrShareSession> {
  return invoke<QrShareSession>('qr_share_join', { topic });
}

export function qrShareOffer(paths: string[]): Promise<QrOfferReport> {
  return invoke<QrOfferReport>('qr_share_offer', { paths });
}

export function qrShareDownload(
  files: QrDownloadRequest[],
  targetDir: string,
): Promise<QrDownloadReport> {
  return invoke<QrDownloadReport>('qr_share_download', { files, targetDir });
}

export function qrShareDisconnect(): Promise<void> {
  return invoke<void>('qr_share_disconnect');
}

export function qrSharePause(fileId: string): Promise<void> {
  return invoke<void>('qr_share_pause', { fileId });
}

export function qrShareStatus(): Promise<QrShareSession> {
  return invoke<QrShareSession>('qr_share_status');
}
