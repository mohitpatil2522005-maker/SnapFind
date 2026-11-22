//! IPC + domain types for the Jina semantic/visual search pipeline.
//! Kept separate from `search_models.rs` so the FTS contract stays small.

use serde::{Deserialize, Serialize};

/// Which content a vector was built from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EmbeddingKind {
    /// OCR text of the image (`ocr_results.full_text`).
    Text,
    /// The image itself (thumbnail, or a downscaled copy of the file).
    Image,
}

impl EmbeddingKind {
    pub fn as_str(self) -> &'static str {
        match self {
            EmbeddingKind::Text => "text",
            EmbeddingKind::Image => "image",
        }
    }

    pub fn from_str(value: &str) -> Option<Self> {
        match value {
            "text" => Some(EmbeddingKind::Text),
            "image" => Some(EmbeddingKind::Image),
            _ => None,
        }
    }
}

/// One row of `embedding_queue` claimed by the indexer.
#[derive(Debug, Clone)]
pub struct EmbeddingJob {
    pub image_id: String,
    pub kind: EmbeddingKind,
    pub file_path: String,
    pub thumbnail_path: Option<String>,
    pub full_text: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SemanticCounts {
    pub text_indexed: i64,
    pub image_indexed: i64,
    pub text_pending: i64,
    pub image_pending: i64,
    pub text_failed: i64,
    pub image_failed: i64,
}

impl SemanticCounts {
    /// Pending work for the channels that are currently switched on.
    pub fn pending_for(&self, text: bool, image: bool) -> i64 {
        (if text { self.text_pending } else { 0 }) + (if image { self.image_pending } else { 0 })
    }

    pub fn failed_for(&self, text: bool, image: bool) -> i64 {
        (if text { self.text_failed } else { 0 }) + (if image { self.image_failed } else { 0 })
    }
}

/// Aggregate state surfaced to the settings panel.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SemanticStatus {
    /// At least one channel is on and a key is configured.
    pub enabled: bool,
    pub key_configured: bool,
    pub meaning_enabled: bool,
    pub visual_enabled: bool,
    pub rerank_enabled: bool,
    pub text_model: String,
    pub image_model: String,
    pub reranker_model: String,
    pub text_indexed: i64,
    pub image_indexed: i64,
    pub pending: i64,
    pub failed: i64,
    pub is_running: bool,
    pub is_paused: bool,
    pub last_error: Option<String>,
}

/// Result of validating a key/model pair against the live API.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JinaTestResult {
    pub ok: bool,
    pub latency_ms: u64,
    pub text_dim: usize,
    pub image_dim: usize,
    pub message: String,
}

/// Payload of the `embedding-progress` event.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmbeddingProgress {
    /// 'started' | 'processing' | 'paused' | 'done' | 'error'
    pub status: String,
    pub kind: String,
    pub processed: u32,
    pub total: u32,
    pub failed: u32,
}
