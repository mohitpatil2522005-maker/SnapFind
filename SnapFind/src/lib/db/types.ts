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

export interface IndexProgress {
  phase: 'scanning' | 'hashing' | 'thumbnail' | 'done';
  processed: number;
  total: number;
  currentFile: string | null;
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
}

export interface SearchQuery {
  text: string;
  filters: SearchFilters;
  limit: number;
  cursor: SearchCursor | null;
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

export const DEFAULT_FILTERS: SearchFilters = {
  dateFrom: null,
  dateTo: null,
  folder: null,
  confidenceMin: null,
  source: null,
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
