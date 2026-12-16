//! TypeScript mirror of the Rust IPC shapes (`src-tauri/src/db/models.rs` and
//! `src-tauri/src/db/search_models.rs`). All fields are camelCase on the wire.

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------

export interface ImageRecord {
  id: string;
  deviceId: string;
  fileHash: string;
  filePath: string;
  thumbnailPath: string | null;
  width: number;
  height: number;
  mimeType: string;
  fileSize: number;
  createdAt: number;
  modifiedAt: number;
  importedAt: number;
  source: string;
  folder: string | null;
  metadata: string | null;
  isDeleted: boolean;
  deletedAt: number | null;
}

export interface ImportReport {
  added: number;
  duplicates: number;
  skipped: number;
  errors: string[];
}

/** Result of an Android `ACTION_OPEN_DOCUMENT_TREE` folder pick + copy. */
export interface FolderPick {
  /** Persistable `content://` tree URI granted by the Storage Access Framework. */
  uri: string;
  /** Display name of the picked folder (Camera, WhatsApp, …). */
  name: string;
}

/** Outcome of copying a picked folder into app-private storage. */
export interface FolderImportReport {
  folder: string;
  paths: string[];
  skipped: number;
  bytes: number;
  availableBytes: number;
}

/** Free bytes in the app-private storage directory. */
export interface FreeSpace {
  availableBytes: number;
}

/** An imported SAF folder as shown in the Android "Folders" sheet. */
export interface AndroidFolderInfo {
  uri: string;
  name: string;
  folder: string;
  count: number;
}

/** Outcome of removing an imported folder from the library. */
export interface RemovedFolderReport {
  removed: number;
  filesDeleted: number;
  thumbnailsDeleted: number;
}

/** A failed OCR job with the real engine error string. */
export interface OcrFailure {
  imageId: string;
  filePath: string;
  error: string;
}

export interface IndexProgress {
  /** `skipped` means the file could not be read and was passed over. */
  phase: 'scanning' | 'hashing' | 'thumbnail' | 'skipped' | 'done';
  processed: number;
  total: number;
  currentFile: string | null;
}

/**
 * Copying photos out of the library. The originals are only ever read, so a
 * copy never changes, moves or renames `ImageRecord.filePath`.
 */
export interface CopiedFile {
  imageId: string;
  sourcePath: string;
  destinationPath: string;
  /** The name was already taken, so ` (1)`-style suffix was added. */
  renamed: boolean;
  /** False if the original changed size/timestamp while it was being copied. */
  sourceUnchanged: boolean;
}

export type CopyIssueReason =
  'missing_photo' | 'missing_source' | 'already_in_destination' | 'copy_failed' | 'size_mismatch';

export interface CopyIssue {
  imageId: string;
  sourcePath: string;
  reason: CopyIssueReason;
  detail: string | null;
}

export interface CopyReport {
  destinationDir: string;
  /** Nothing was copied: the UI must confirm before retrying. */
  requiresConfirmation: boolean;
  restrictedReason: 'drive_root' | 'system_directory' | null;
  copied: CopiedFile[];
  failed: CopyIssue[];
  skipped: CopyIssue[];
}

export interface CopyRequest {
  ids: string[];
  destination: string;
  /** Replace a file with the same name instead of adding ` (1)`. */
  overwrite: boolean;
  /** Set only after the user confirmed a system folder / drive root. */
  allowSystemDirs: boolean;
}

/** One look-alike cluster: the folder that would be created for it. */
export interface PhotoFolderPlan {
  name: string;
  imageIds: string[];
}

/** How the current matches split into per-group folders (nothing written yet). */
export interface SimilarFoldersPlan {
  folders: PhotoFolderPlan[];
  threshold: number;
  /** Matches without a visual embedding; they land in "Other photos". */
  ungrouped: number;
}

export interface CopiedFolder {
  name: string;
  path: string;
  copied: CopiedFile[];
  failed: CopyIssue[];
  skipped: CopyIssue[];
}

export interface CopyGroupsReport {
  destinationDir: string;
  requiresConfirmation: boolean;
  restrictedReason: 'drive_root' | 'system_directory' | null;
  folders: CopiedFolder[];
}

export interface CopyGroupsRequest {
  groups: PhotoFolderPlan[];
  destination: string;
  overwrite: boolean;
  allowSystemDirs: boolean;
}

// ---------------------------------------------------------------------------
// External browsing (pendrive / any folder, read-only)
// ---------------------------------------------------------------------------

export type PhotoLocationKind = 'drive' | 'removable' | 'pictures' | 'desktop' | 'downloads';

export interface PhotoLocation {
  path: string;
  label: string;
  kind: PhotoLocationKind;
}

export interface ExternalImage {
  path: string;
  name: string;
  size: number;
  modifiedAt: number;
}

export interface ExternalListing {
  folder: string;
  parent: string | null;
  folders: string[];
  images: ExternalImage[];
  /** Total images in the folder, before paging. */
  total: number;
}

// ---------------------------------------------------------------------------
// OCR
// ---------------------------------------------------------------------------

export interface OcrBlock {
  text: string;
  /** `[x, y, w, h]` normalized 0.0–1.0. */
  bbox: [number, number, number, number];
  confidence: number;
  language: string | null;
  readingOrder: number;
}

export interface OcrRecord {
  imageId: string;
  engine: string;
  engineVersion: string | null;
  fullText: string;
  blocks: OcrBlock[];
  languages: string[];
  processedAt: number;
  processingTimeMs: number;
  confidenceAvg: number;
  confidenceMin: number;
  wordCount: number;
  lineCount: number;
  isHandwriting: boolean;
  isStructured: boolean;
  error: string | null;
}

export interface OcrProgress {
  status: 'started' | 'processing' | 'paused' | 'done' | 'error';
  processed: number;
  total: number;
  failed: number;
  currentFile: string | null;
}

export interface QueueStatus {
  pending: number;
  processing: number;
  done: number;
  failed: number;
  isRunning: boolean;
  isPaused: boolean;
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export interface SearchFilters {
  dateFrom: number | null;
  dateTo: number | null;
  folder: string | null;
  confidenceMin: number | null;
  source: string | null;
  /**
   * Keep only images carrying at least one of these tags (OR semantics).
   * `null` or an empty list disables the filter.
   */
  tagIds: string[] | null;
}

/**
 * Which channels a query may use:
 * - `all` — OCR text, file name and meaning/visual embeddings
 * - `text` — OCR text only (what was written in the image)
 * - `filename` — file/folder names only, works before OCR has run
 * - `visual` — the meaning of the words compared against the pictures
 */
export type SearchMode = 'all' | 'text' | 'filename' | 'visual';

export interface SearchQuery {
  text: string;
  filters: SearchFilters;
  /** Defaults to `all` when omitted. */
  mode?: SearchMode;
  limit: number;
  cursor: SearchCursor | null;
  /**
   * On-device EmbeddingGemma query vector (little-endian f32 bytes,
   * 256 dims, model-card prefix applied). When present the Rust backend
   * runs the meaning channel against the local index instead of the Jina
   * API — see `commands/local_meaning.rs`.
   */
  queryEmbedding?: Uint8Array | null;
}

export interface SearchCursor {
  score: number;
  createdAt: number;
  imageId: string;
}

export interface SearchResult {
  imageId: string;
  filePath: string;
  thumbnailPath: string | null;
  folder: string | null;
  source: string;
  createdAt: number;
  engine: string;
  confidence: number;
  score: number;
  /** FTS5 snippet with `<mark>` tags around matched terms. */
  snippet: string;
  fullText: string;
}

export interface SearchPage {
  results: SearchResult[];
  nextCursor: SearchCursor | null;
  query: string;
  /** True when semantic (embedding) channels contributed to the ranking. */
  semantic?: boolean;
  /** True when the Jina reranker reordered the candidates. */
  reranked?: boolean;
}

export interface FolderInfo {
  folder: string;
  count: number;
}

// ---------------------------------------------------------------------------
// Visual model: search with an image + virtual photo groups
// (`src-tauri/src/commands/visual.rs`, `src-tauri/src/db/groups.rs`)
// ---------------------------------------------------------------------------

export interface VisualMatch {
  imageId: string;
  /** Cosine similarity to the query image, 0..1. */
  similarity: number;
  /** Same bytes (SHA-256) or visually indistinguishable. */
  exact: boolean;
  image: ImageRecord;
}

export interface VisualSearchResponse {
  queryLabel: string;
  exactImageId: string | null;
  matches: VisualMatch[];
  /** Images with a visual vector that could be compared. */
  searched: number;
  /** Library images still waiting for a visual embedding. */
  unindexed: number;
}

export type GroupKind = 'visual' | 'manual';

export interface VisualGroup {
  id: string;
  name: string;
  kind: GroupKind;
  memberCount: number;
  coverImageId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface GroupMember {
  imageId: string;
  /** Similarity to the group's seed image; null for manual adds. */
  similarity: number | null;
}

export interface GroupImage {
  image: ImageRecord;
  similarity: number | null;
}

export interface GroupingReport {
  groupsCreated: number;
  groupsKept: number;
  imagesGrouped: number;
  imagesSkipped: number;
  threshold: number;
}

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------

export interface LibraryStats {
  totalImages: number;
  ocrDone: number;
  ocrPending: number;
  ocrFailed: number;
  avgConfidence: number | null;
}

export interface CacheStats {
  files: number;
  bytes: number;
}

// ---------------------------------------------------------------------------
// Drives
// ---------------------------------------------------------------------------

export interface DriveInfo {
  path: string;
  name: string;
  totalSpace: number;
  availableSpace: number;
  isRemovable: boolean;
  fileSystem: string | null;
}

export const DEFAULT_FILTERS: SearchFilters = {
  dateFrom: null,
  dateTo: null,
  folder: null,
  confidenceMin: null,
  source: null,
  tagIds: null,
};

// ---------------------------------------------------------------------------
// Smart capture / filename suggestions
// ---------------------------------------------------------------------------

export interface FilenameSuggestion {
  name: string;
  reason: string;
  score: number;
}

/** Background-analysis lifecycle; `pending` suggestions are upgraded in place
 *  by a later `filename-suggestions` event with the same `id`. */
export type AnalysisStatus = 'pending' | 'complete' | 'failed';

export interface CaptureRequest {
  id: string;
  origin: 'watch' | 'smart';
  imagePath: string | null;
  tempPath: string | null;
  previewDataUrl: string | null;
  width: number;
  height: number;
  createdAt: number;
  source: string;
  suggestions: FilenameSuggestion[];
  ocrText: string | null;
  analysisStatus: AnalysisStatus;
}

export interface CaptureSettings {
  enabled: boolean;
  watchEnabled: boolean;
  smartCaptureEnabled: boolean;
  hotkey: string;
  watchedFolders: string[];
  maxSuggestions: number;
}

export interface CaptureError {
  id: string | null;
  /** Stable machine-readable code: `CAPTURE_FAILED`, `OCR_TIMEOUT`, `ANALYSIS_FAILED`. */
  code: string;
  message: string;
}

// ---------------------------------------------------------------------------
// Semantic ranking with Jina AI (see docs/jina-semantic-search.md)
// ---------------------------------------------------------------------------

export interface SemanticStatus {
  /** Master switch for the semantic pipeline. */
  enabled: boolean;
  /** True when an API key is stored. The key itself is never sent here. */
  keyConfigured: boolean;
  /** Text channel: OCR text is sent to Jina for embeddings. */
  meaningEnabled: boolean;
  /** Visual channel: thumbnails are sent to Jina for embeddings. */
  visualEnabled: boolean;
  rerankEnabled: boolean;
  textModel: string;
  imageModel: string;
  rerankerModel: string;
  textIndexed: number;
  imageIndexed: number;
  pending: number;
  failed: number;
  isRunning: boolean;
  isPaused: boolean;
  lastError: string | null;
}

export interface JinaTestResult {
  ok: boolean;
  latencyMs: number;
  textDim: number;
  imageDim: number;
  message: string;
}

export interface EmbeddingProgress {
  status: 'started' | 'processing' | 'paused' | 'done' | 'error';
  kind: 'text' | 'image';
  processed: number;
  total: number;
  failed: number;
}

// ---------------------------------------------------------------------------
// Face search (local InsightFace buffalo_l, see docs/face-search.md)
// ---------------------------------------------------------------------------

/** One detected face, box and landmarks normalised to 0..1 of the image. */
export interface FaceBox {
  id: string;
  imageId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  detScore: number;
}

/** A face as sent from the webview to be stored. */
export interface NewFace {
  x: number;
  y: number;
  w: number;
  h: number;
  detScore: number;
  /** 128 numbers, L2-normalised. */
  embedding: number[];
}

export interface FaceStatus {
  enabled: boolean;
  threshold: number;
  totalImages: number;
  scannedImages: number;
  pendingImages: number;
  faces: number;
  people: number;
}

export interface FaceMatch {
  faceId: string;
  imageId: string;
  similarity: number;
  image: ImageRecord;
}

export interface FacePerson {
  id: string;
  /** Null until the user names the person. */
  name: string | null;
  /** `auto` clusters get renamed as the collection grows, `manual` are pinned. */
  kind: string;
  faces: number;
  images: number;
  coverFaceId: string | null;
  coverImageId: string | null;
  /** Box of the cover face inside `coverImageId`, for the crop preview. */
  cover: FaceBox | null;
}

export interface PeopleReport {
  threshold: number;
  people: number;
  facesGrouped: number;
  facesAlone: number;
}

export interface FaceModelInfo {
  kind: string;
  installed: boolean;
  bytes: number;
  expectedBytes: number;
  license: string;
  sourceUrl: string;
}

export interface FaceModelsStatus {
  detector: FaceModelInfo;
  recognizer: FaceModelInfo;
  ready: boolean;
}

export interface FaceModelProgress {
  kind: string;
  downloaded: number;
  total: number;
  done: boolean;
  error: string | null;
}

/** Result of `list_face_overview`: a photo plus the faces found in it. */
export interface FaceOverview {
  image: ImageRecord;
  faces: FaceBox[];
}

// ---------------------------------------------------------------------------
// QR photo sharing (AlterSend sidecar)
// ---------------------------------------------------------------------------

/** A connected peer in a QR sharing session. */
export interface QrPeer {
  id: string;
  connectedAt: number;
  /** True when the connection is going through a relay rather than directly. */
  relayed: boolean;
}

/** State of a QR sharing session. Mirrors the Rust `QrShareSession`. */
export interface QrShareSession {
  /** 64-character hex join code. Empty when no session is active. */
  topic: string;
  /** 'idle' | 'hosting' | 'joining' | 'connected' | 'error' */
  status: string;
  /** 'sender' | 'receiver' | null */
  role: 'sender' | 'receiver' | null;
  peers: QrPeer[];
}

/** A file the sender has offered. */
export interface QrOffer {
  id: string;
  /** Sidecar transfer id from the `transfer-ready` offer; required to download. */
  transferId: string;
  name: string;
  path: string;
  size: number;
  kind: 'file' | 'text';
}

/** Result of offering files to a session. */
export interface QrOfferReport {
  accepted: number;
  /** Paths that were rejected, e.g. unsupported extensions. */
  rejected: string[];
}

/** One file the receiver wants. */
export interface QrDownloadRequest {
  transferId: string;
  fileId: string;
  path: string;
  name?: string;
  size?: number;
  targetDir?: string;
}

/** Per-file download outcome. */
export interface QrDownloadResult {
  fileId?: string;
  fileName: string;
  ok: boolean;
  savedTo?: string;
  message?: string;
}

/** Result of a download batch. */
export interface QrDownloadReport {
  files: QrDownloadResult[];
}

/** Progress/status event emitted by the sidecar on `qr-share-event`. */
export type QrShareEvent =
  | {
      type: 'status';
      state: string;
      peer?: string;
      file?: string;
      savedTo?: string;
      transferId?: string;
      fileId?: string;
      totalBytes?: number;
      bytesTransferred?: number;
      message?: string;
      connectionType?: 'direct' | 'relay' | 'own-relay';
    }
  | { type: 'role'; role: 'sender' | 'receiver' | null }
  | { type: 'error'; message: string; code?: string }
  | { type: 'ready' };
