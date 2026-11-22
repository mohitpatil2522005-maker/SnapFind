//! Jina AI integration: semantic text embeddings, multimodal image
//! embeddings and reranking for the search pipeline.
//!
//! Everything here is opt-in. When `jina_api_key` is empty or the matching
//! `settings` toggles are off, no request leaves the machine and search stays
//! purely lexical. See `docs/semantic-search-jina.md`.

pub mod client;
pub mod indexer;
pub mod vector;

use std::collections::HashMap;

use rusqlite::Connection;

use crate::db::queries::{get_all_settings, get_setting};

/// Default API root (Jina's documented base URL).
pub const DEFAULT_BASE_URL: &str = "https://api.jina.ai/v1";
pub const DEFAULT_TEXT_MODEL: &str = "jina-embeddings-v5-text-small";
pub const DEFAULT_OMNI_MODEL: &str = "jina-embeddings-v5-omni-nano";
pub const DEFAULT_RERANKER_MODEL: &str = "jina-reranker-v3.5";

/// Matryoshka truncation: keeps the in-memory matrix ~1 KB per image while
/// preserving most retrieval quality.
pub const TEXT_DIMENSIONS: usize = 256;
pub const IMAGE_DIMENSIONS: usize = 256;

/// Task hints understood by `POST /embeddings`.
pub const TASK_QUERY: &str = "retrieval.query";
pub const TASK_PASSAGE: &str = "retrieval.passage";

#[derive(Debug, Clone)]
pub struct JinaConfig {
    pub api_key: String,
    pub base_url: String,
    pub text_model: String,
    pub omni_model: String,
    pub reranker_model: String,
    pub rerank_enabled: bool,
    pub rerank_top_n: usize,
    /// User explicitly allowed OCR text to be sent for embeddings.
    pub meaning_enabled: bool,
    /// User explicitly allowed thumbnails to be sent for embeddings.
    pub visual_enabled: bool,
}

impl Default for JinaConfig {
    fn default() -> Self {
        Self {
            api_key: String::new(),
            base_url: DEFAULT_BASE_URL.to_string(),
            text_model: DEFAULT_TEXT_MODEL.to_string(),
            omni_model: DEFAULT_OMNI_MODEL.to_string(),
            reranker_model: DEFAULT_RERANKER_MODEL.to_string(),
            rerank_enabled: true,
            rerank_top_n: 20,
            meaning_enabled: false,
            visual_enabled: false,
        }
    }
}

impl JinaConfig {
    pub fn from_settings(map: &HashMap<String, String>) -> Self {
        let defaults = Self::default();
        Self {
            api_key: map
                .get("jina_api_key")
                .map(|v| v.trim().to_string())
                .unwrap_or_default(),
            base_url: non_empty(map, "jina_base_url", &defaults.base_url),
            text_model: non_empty(map, "jina_text_model", &defaults.text_model),
            omni_model: non_empty(map, "jina_omni_model", &defaults.omni_model),
            reranker_model: non_empty(map, "jina_reranker_model", &defaults.reranker_model),
            rerank_enabled: flag(map, "jina_rerank_enabled", true),
            rerank_top_n: map
                .get("jina_rerank_top_n")
                .and_then(|v| v.parse::<usize>().ok())
                .unwrap_or(defaults.rerank_top_n)
                .clamp(1, 50),
            meaning_enabled: flag(map, "meaning_search_enabled", false),
            visual_enabled: flag(map, "visual_search_enabled", false),
        }
    }

    pub fn key_configured(&self) -> bool {
        !self.api_key.is_empty()
    }

    /// Text channel is active: key present + explicit "search by meaning" opt-in.
    pub fn text_channel_on(&self) -> bool {
        self.key_configured() && self.meaning_enabled
    }

    /// Visual channel is active: key present + explicit "visual search" opt-in.
    pub fn visual_channel_on(&self) -> bool {
        self.key_configured() && self.visual_enabled
    }

    pub fn endpoint(&self, path: &str) -> String {
        format!(
            "{}/{}",
            self.base_url.trim_end_matches('/'),
            path.trim_start_matches('/')
        )
    }
}

pub fn load_config(conn: &Connection) -> JinaConfig {
    let mut config = match get_all_settings(conn) {
        Ok(map) => JinaConfig::from_settings(&map),
        Err(_) => JinaConfig::default(),
    };
    // The API key is a secret: `get_all_settings` filters `jina_api_key`
    // (see `SECRET_SETTING_KEYS` in `db/queries.rs`), so the in-memory
    // config must read it separately — otherwise every Jina channel
    // (semantic search, visual search, reranking, connection tests)
    // stays off.
    if let Ok(Some(key)) = get_setting(conn, "jina_api_key") {
        config.api_key = key.trim().to_string();
    }
    config
}

fn non_empty(map: &HashMap<String, String>, key: &str, fallback: &str) -> String {
    map.get(key)
        .map(|v| v.trim())
        .filter(|v| !v.is_empty())
        .unwrap_or(fallback)
        .to_string()
}

fn flag(map: &HashMap<String, String>, key: &str, fallback: bool) -> bool {
    match map.get(key).map(|v| v.trim()) {
        Some("true") | Some("1") => true,
        Some("false") | Some("0") => false,
        _ => fallback,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn map(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs
            .iter()
            .map(|(k, v)| ((*k).to_string(), (*v).to_string()))
            .collect()
    }

    #[test]
    fn load_config_reads_the_api_key_from_the_settings_table() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        crate::db::migrations::migrate(&conn).unwrap();
        crate::db::queries::set_setting(&conn, "jina_api_key", "  jina_test  ").unwrap();
        crate::db::queries::set_setting(&conn, "meaning_search_enabled", "true").unwrap();
        crate::db::queries::set_setting(&conn, "visual_search_enabled", "true").unwrap();

        let config = load_config(&conn);
        assert!(config.key_configured());
        assert_eq!(config.api_key, "jina_test");
        assert!(config.text_channel_on());
        assert!(config.visual_channel_on());
    }

    #[test]
    fn defaults_have_no_key_and_no_channels() {
        let config = JinaConfig::from_settings(&HashMap::new());
        assert!(!config.key_configured());
        assert!(!config.text_channel_on());
        assert!(!config.visual_channel_on());
        assert!(config.rerank_enabled);
        assert_eq!(config.text_model, DEFAULT_TEXT_MODEL);
    }

    #[test]
    fn channels_need_both_key_and_toggle() {
        let mut settings = map(&[
            ("jina_api_key", "  jina_x  "),
            ("meaning_search_enabled", "true"),
        ]);
        let config = JinaConfig::from_settings(&settings);
        assert_eq!(config.api_key, "jina_x");
        assert!(config.text_channel_on());
        assert!(!config.visual_channel_on());

        settings.insert("visual_search_enabled".into(), "true".into());
        assert!(JinaConfig::from_settings(&settings).visual_channel_on());
    }

    #[test]
    fn endpoint_joins_without_double_slashes() {
        let mut settings = map(&[("jina_base_url", "https://example.test/v1/")]);
        let config = JinaConfig::from_settings(&settings);
        assert_eq!(
            config.endpoint("/embeddings"),
            "https://example.test/v1/embeddings"
        );
        settings.insert("jina_base_url".into(), "".into());
        assert_eq!(
            JinaConfig::from_settings(&settings).base_url,
            DEFAULT_BASE_URL
        );
    }

    #[test]
    fn rerank_top_n_is_clamped() {
        assert_eq!(
            JinaConfig::from_settings(&map(&[("jina_rerank_top_n", "999")])).rerank_top_n,
            50
        );
        assert_eq!(
            JinaConfig::from_settings(&map(&[("jina_rerank_top_n", "0")])).rerank_top_n,
            1
        );
        assert_eq!(
            JinaConfig::from_settings(&map(&[("jina_rerank_top_n", "nope")])).rerank_top_n,
            20
        );
    }
}
