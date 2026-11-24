//! Shared domain models (IPC shapes). Search has its own request/response
//! types in `search_models.rs`.
//!
//! Field names serialize as camelCase on the IPC boundary; the frontend mirror
//! lives in `src/lib/db/types.ts`. Keep the two in sync.

use serde::{Deserialize, Serialize};

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageRecord {
    pub id: String,
    pub device_id: String,
    pub file_hash: String,
    pub file_path: String,
    pub thumbnail_path: Option<String>,
    pub width: i64,
    pub height: i64,
    pub mime_type: String,
    pub file_size: i64,
    pub created_at: i64,
    pub modified_at: i64,
    pub imported_at: i64,
    pub source: String,
    pub folder: Option<String>,
    pub metadata: Option<String>,
    pub is_deleted: bool,
    pub deleted_at: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    pub added: u32,
    pub duplicates: u32,
    pub skipped: u32,
    pub errors: Vec<String>,
}

/// Progress event payload emitted on channel `index-progress`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexProgress {
    /// 'scanning' | 'hashing' | 'thumbnail' | 'skipped' | 'done'
    pub phase: String,
    pub processed: u32,
    pub total: u32,
    pub current_file: Option<String>,
}

// ---------------------------------------------------------------------------
// OCR
// ---------------------------------------------------------------------------

/// Normalized text block (see docs/database-plan.md `ocr_results.blocks`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrBlock {
    pub text: String,
    /// `[x, y, w, h]` normalized 0.0–1.0.
    pub bbox: [f64; 4],
    pub confidence: f64,
    pub language: Option<String>,
    pub reading_order: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrRecord {
    pub image_id: String,
    pub engine: String,
    pub engine_version: Option<String>,
    pub full_text: String,
    pub blocks: Vec<OcrBlock>,
    pub languages: Vec<String>,
    pub processed_at: i64,
    pub processing_time_ms: i64,
    pub confidence_avg: f64,
    pub confidence_min: f64,
    pub word_count: i64,
    pub line_count: i64,
    pub is_handwriting: bool,
    pub is_structured: bool,
    pub error: Option<String>,
}

/// Progress event payload emitted on channel `ocr-progress`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrProgress {
    /// 'started' | 'processing' | 'paused' | 'done' | 'error'
    pub status: String,
    pub processed: u32,
    pub total: u32,
    pub failed: u32,
    pub current_file: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueStatus {
    pub pending: u32,
    pub processing: u32,
    pub done: u32,
    pub failed: u32,
    pub is_running: bool,
    pub is_paused: bool,
}

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryStats {
    pub total_images: u64,
    pub ocr_done: u64,
    pub ocr_pending: u64,
    pub ocr_failed: u64,
    pub avg_confidence: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheStats {
    pub files: u64,
    pub bytes: u64,
}
