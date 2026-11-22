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
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchQuery {
    pub text: String,
    #[serde(default)]
    pub filters: SearchFilters,
    #[serde(default = "default_limit")]
    pub limit: i64,
    #[serde(default)]
    pub cursor: Option<SearchCursor>,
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
