//! Request/response types for the search subsystem. Kept separate from the
//! shared `models.rs` so the search work stays self-contained.

use serde::{Deserialize, Serialize};

/// All timestamps are Unix milliseconds.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchFilters {
    pub date_from: Option<i64>,
    pub date_to: Option<i64>,
    pub folder: Option<String>,
    pub confidence_min: Option<f64>,
    pub source: Option<String>,
    /// Keep only images carrying at least one of these tags (OR semantics).
    /// `None` or an empty list disables the filter.
    #[serde(default)]
    pub tag_ids: Option<Vec<String>>,
}

/// Which channels one search may use. `All` is the default hybrid path.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SearchMode {
    /// File name + OCR text + semantic/visual channels.
    #[default]
    All,
    /// OCR text only: FTS5 plus the meaning (text embedding) channel.
    Text,
    /// File name / path only — works for photos that contain no text at all.
    Filename,
    /// Visual content only: the query text is embedded in the image space.
    Visual,
}

impl SearchMode {
    /// OCR text channels (FTS5 + text embeddings) may run.
    pub fn uses_text(self) -> bool {
        matches!(self, SearchMode::All | SearchMode::Text)
    }

    /// File-name matching may run.
    pub fn uses_filename(self) -> bool {
        matches!(self, SearchMode::All | SearchMode::Filename)
    }

    /// Any embedding channel may run.
    pub fn uses_semantic(self) -> bool {
        matches!(
            self,
            SearchMode::All | SearchMode::Text | SearchMode::Visual
        )
    }

    /// Only the image-space channel may run.
    pub fn visual_only(self) -> bool {
        matches!(self, SearchMode::Visual)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchQuery {
    pub text: String,
    #[serde(default)]
    pub filters: SearchFilters,
    /// Which channels to search; omitted means `all`.
    #[serde(default)]
    pub mode: SearchMode,
    #[serde(default = "default_limit")]
    pub limit: i64,
    #[serde(default)]
    pub cursor: Option<SearchCursor>,
    /// On-device EmbeddingGemma query vector (little-endian f32 bytes,
    /// 256 dims, model-card prefix applied by the frontend). When present
    /// the meaning channel runs against `local_meaning_embeddings` instead
    /// of the Jina API — see `commands/local_meaning.rs`.
    #[serde(default)]
    pub query_embedding: Option<Vec<u8>>,
}

fn default_limit() -> i64 {
    50
}

/// Opaque cursor for cursor-based pagination. Pass the previous page's
/// nextCursor back unchanged.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchCursor {
    pub score: f64,
    pub created_at: i64,
    pub image_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub image_id: String,
    pub file_path: String,
    pub thumbnail_path: Option<String>,
    pub folder: Option<String>,
    pub source: String,
    pub created_at: i64,
    pub engine: String,
    pub confidence: f64,
    pub score: f64,
    /// FTS5 snippet with `<mark>` tags around matched terms.
    pub snippet: String,
    pub full_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchPage {
    pub results: Vec<SearchResult>,
    pub next_cursor: Option<SearchCursor>,
    /// Normalized FTS5 MATCH expression, useful for debugging queries.
    pub query: String,
    /// At least one semantic/visual channel contributed to this page.
    #[serde(default)]
    pub semantic: bool,
    /// The Jina reranker ordered the top window of this page.
    #[serde(default)]
    pub reranked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FolderInfo {
    pub folder: String,
    pub count: i64,
}

#[derive(Debug, thiserror::Error)]
pub enum SearchError {
    #[error("database error: {0}")]
    Database(#[from] rusqlite::Error),
}
