use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, named_params};

use super::hybrid::{self, ChannelRanks, FusedCandidate};
use super::search_models::{
    FolderInfo, SearchCursor, SearchError, SearchFilters, SearchMode, SearchPage, SearchQuery,
    SearchResult,
};
use super::semantic_models::EmbeddingKind;
use crate::jina::client;
use crate::jina::vector::{EmbeddingCache, normalize};
use crate::jina::{IMAGE_DIMENSIONS, JinaConfig, TEXT_DIMENSIONS};

/// How many candidates each channel contributes before fusion. Independent of
/// the page size so pagination is stable.
pub const CHANNEL_WINDOW: usize = 200;
/// Characters of OCR text sent to the reranker per candidate.
const RERANK_DOC_CHARS: usize = 1200;

/// Tauri-managed state for the search commands: a dedicated read connection so
/// a slow semantic query never blocks the OCR/import writer. Registered in
/// `lib.rs` setup with `.manage(SearchState { db: Arc::new(Mutex::new(conn)) })`.
pub struct SearchState {
    pub db: std::sync::Arc<Mutex<Connection>>,
}

/// Everything the hybrid path needs from the Jina subsystem.
pub struct SemanticContext<'a> {
    pub config: &'a JinaConfig,
    pub cache: &'a EmbeddingCache,
}

const RECENT_WINDOW_MS: i64 = 7 * 24 * 60 * 60 * 1000;

/// A user token, either an explicit quoted phrase or a bare word.
#[derive(Debug, Clone)]
enum Token {
    Phrase(String),
    Term(String),
}

/// Split user input into tokens while respecting double-quoted phrases.
fn tokenize(input: &str) -> Vec<Token> {
    let chars: Vec<char> = input.chars().collect();
    let mut tokens = Vec::new();
    let mut i = 0;

    while i < chars.len() {
        if chars[i].is_whitespace() {
            i += 1;
            continue;
        }

        if chars[i] == '"' {
            i += 1;
            let mut phrase = String::new();
            while i < chars.len() && chars[i] != '"' {
                phrase.push(chars[i]);
                i += 1;
            }
            if i < chars.len() {
                i += 1; // consume closing quote
            }
            if !phrase.trim().is_empty() {
                tokens.push(Token::Phrase(phrase.trim().to_string()));
            }
        } else {
            let mut term = String::new();
            while i < chars.len() && !chars[i].is_whitespace() && chars[i] != '"' {
                term.push(chars[i]);
                i += 1;
            }
            if i < chars.len() && chars[i] == '"' {
                term.push('"');
                i += 1;
                while i < chars.len() && chars[i] != '"' {
                    term.push(chars[i]);
                    i += 1;
                }
                if i < chars.len() {
                    term.push('"');
                    i += 1;
                }
            }
            if !term.is_empty() {
                tokens.push(Token::Term(term));
            }
        }
    }

    tokens
}

/// Build the individual FTS5 MATCH terms. Bare words become prefix queries so
/// `invoi` matches `invoice`; quoted phrases stay exact. Everything is quoted,
/// so FTS5 operators (`OR`, `NEAR`, `-`, etc.) in user input are treated as
/// literal text rather than syntax.
fn match_parts(text: &str) -> Vec<String> {
    let mut parts = Vec::new();

    for token in tokenize(text) {
        match token {
            Token::Phrase(phrase) => {
                let escaped = phrase.replace('"', "\"\"");
                parts.push(format!("\"{}\"", escaped));
            }
            Token::Term(term) => {
                for word in term.split(|c: char| !(c.is_alphanumeric() || c == '_')) {
                    if word.is_empty() {
                        continue;
                    }
                    parts.push(format!("\"{}\"*", word));
                }
            }
        }
    }

    parts
}

/// Public FTS5 MATCH expression for a raw query string.
pub fn build_match_query(text: &str) -> String {
    match_parts(text).join(" AND ")
}

fn exact_phrase(text: &str) -> Option<String> {
    tokenize(text).into_iter().find_map(|token| match token {
        Token::Phrase(phrase) => Some(format!("\"{}\"", phrase.replace('"', "\"\""))),
        Token::Term(_) => None,
    })
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

/// Result of parsing the desktop search language (docs/plan.md Workstream H
/// parser contract).
#[derive(Debug, Clone)]
pub struct ParsedQuery {
    /// Remaining lexical text (operators stripped).
    pub text: String,
    pub filters: SearchFilters,
    /// A `~` operator was present: visual channel(s) only, no text ranking.
    pub visual_only: bool,
    /// A `like:<id>` operator with a plausible image id: rank by similarity
    /// to that image's stored visual embedding.
    pub like_image_id: Option<String>,
}

/// `like:` values that look like image ids (uuids in production, short
/// fixture ids in tests): no whitespace, at least four word characters.
fn is_like_image_id(value: &str) -> bool {
    value.len() >= 4
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Parse the desktop search language without allowing filter syntax to leak
/// into FTS. `~term` marks the query visual-only; `like:<id>` selects
/// more-like-this by stored embedding. A `like:` value that is not a
/// plausible id (e.g. `like:"total amount"`) falls back to lexical text,
/// matching the pre-existing behaviour for quoted phrases.
pub fn parse_query(input: &str, mut filters: SearchFilters) -> ParsedQuery {
    let mut text = Vec::new();
    let mut visual_only = false;
    let mut like_image_id: Option<String> = None;
    for token in tokenize(input) {
        let raw = match token {
            Token::Phrase(value) => {
                text.push(format!("\"{value}\""));
                continue;
            }
            Token::Term(value) => value,
        };
        let lower = raw.to_ascii_lowercase();
        if lower.starts_with("in:") {
            let value = raw[3..].trim().trim_matches('"').trim();
            if !value.is_empty() {
                filters.folder = Some(value.to_string());
            }
        } else if lower.starts_with("after:") {
            let value = raw[6..].trim_matches('"').trim();
            if let Some(date) = parse_date(value, false) {
                filters.date_from = Some(date);
            }
        } else if lower.starts_with("before:") {
            let value = raw[7..].trim_matches('"').trim();
            if let Some(date) = parse_date(value, true) {
                filters.date_to = Some(date);
            }
        } else if lower.starts_with("like:") {
            let value = raw[5..].trim().trim_matches('"').trim();
            if is_like_image_id(value) {
                like_image_id = Some(value.to_string());
            } else if !value.is_empty() {
                text.push(value.to_string());
            }
        } else if raw.starts_with('~') && raw.len() > 1 {
            visual_only = true;
            text.push(raw[1..].to_string());
        } else {
            text.push(raw.to_string());
        }
    }
    ParsedQuery {
        text: text.join(" "),
        filters,
        visual_only,
        like_image_id,
    }
}

/// Parse `YYYY-MM-DD`, or month-only `YYYY-MM` (the first day for `after:`,
/// the last day for `before:`) into epoch milliseconds.
fn parse_date(value: &str, end_of_day: bool) -> Option<i64> {
    let mut parts = value.split('-').map(|p| p.parse::<i64>().ok());
    let (year, month) = (parts.next()??, parts.next()??);
    let day_part = parts.next();
    if parts.next().is_some() {
        return None;
    }
    // Bound the year so the era math in `days_from_civil` and the millisecond
    // arithmetic below cannot overflow on absurd user input.
    if !(-999_999..=999_999).contains(&year) {
        return None;
    }
    let max_day = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) {
                29
            } else {
                28
            }
        }
        _ => return None,
    };
    // Month-only input resolves to the month's first (or last) day.
    let day = match day_part {
        Some(Some(day)) => day,
        Some(None) => return None,
        None if end_of_day => max_day,
        None => 1,
    };
    if !(1..=max_day).contains(&day) {
        return None;
    }
    let days = days_from_civil(year, month, day)?;
    let millis = days.checked_mul(86_400_000)?;
    millis.checked_add(if end_of_day { 86_399_999 } else { 0 })
}

fn days_from_civil(year: i64, month: i64, day: i64) -> Option<i64> {
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let y = year - i64::from(month <= 2);
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = month + if month > 2 { -3 } else { 9 };
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some(era * 146097 + doe - 719468)
}

/// Search OCR text with FTS5, plus optional semantic/visual channels and
/// reranking. Everything is local unless a `SemanticContext` is supplied.
///
/// Kept as the context-free entry point for tests and future callers.
#[allow(dead_code)]
pub fn search(conn: &Connection, query: &SearchQuery) -> Result<SearchPage, SearchError> {
    search_with(conn, query, None)
}

pub fn search_with(
    conn: &Connection,
    query: &SearchQuery,
    semantic: Option<&SemanticContext<'_>>,
) -> Result<SearchPage, SearchError> {
    let parsed = parse_query(&query.text, query.filters.clone());
    let search_text = parsed.text.clone();
    let parsed_filters = parsed.filters.clone();
    let parts = match_parts(&search_text);
    let terms = hybrid::query_terms(&search_text);
    let limit = query.limit.clamp(1, 200);
    let mode = query.mode;
    // `~` (or the Visual mode) suppresses every text ranking channel;
    // `like:<id>` ranks by the source image's stored visual embedding.
    let effective_visual_only = parsed.visual_only || mode.visual_only();
    let like_image_id = parsed.like_image_id.as_deref();

    let lexical = if mode.uses_text() && !parts.is_empty() && !parsed.visual_only {
        lexical_channel(conn, &parts, &search_text, &parsed_filters)?
    } else {
        Vec::new()
    };
    let lexical_ranks: Vec<String> = lexical.iter().map(|(id, _)| id.clone()).collect();

    // Fuzzy substring/typo recall over the trigram index. Quoted phrases are
    // exact-only intent, so fuzzy term matching must not second-guess them.
    let fuzzy_ranks = if mode.uses_text()
        && !parts.is_empty()
        && !parsed.visual_only
        && exact_phrase(&search_text).is_none()
    {
        fuzzy_channel(conn, &terms, &parsed_filters)
    } else {
        Vec::new()
    };

    // File-name matches work for photos that were never OCR'd, so they are a
    // channel of their own rather than part of the FTS query.
    let filename_ranks = if mode.uses_filename() && !parsed.visual_only && like_image_id.is_none() {
        filename_channel(conn, &terms, &parsed_filters)?
    } else {
        Vec::new()
    };

    // Semantic channels run for the modes that allow them, and whenever the
    // query text itself asks for visual ranking (`~` / `like:<id>`).
    // An injected on-device EmbeddingGemma vector (little-endian f32 bytes)
    // selects the local meaning channel; see `commands/local_meaning.rs`.
    let local_query = query
        .query_embedding
        .as_deref()
        .map(crate::db::local_meaning::blob_to_vec);
    let wants_semantic = mode.uses_semantic() || parsed.visual_only || like_image_id.is_some();
    let (text_ranks, visual_ranks, semantic_used, visual_used) = if wants_semantic {
        semantic_channels(
            conn,
            &search_text,
            &parsed_filters,
            semantic,
            effective_visual_only,
            like_image_id,
            local_query.as_deref(),
        )
    } else {
        (Vec::new(), Vec::new(), false, false)
    };

    let ranks = ChannelRanks {
        lexical: lexical_ranks,
        text: text_ranks,
        visual: visual_ranks,
        filename: filename_ranks,
        fuzzy: fuzzy_ranks,
    };
    if ranks.is_empty() {
        return Ok(SearchPage {
            results: Vec::new(),
            next_cursor: None,
            query: build_match_query(&search_text),
            semantic: false,
            reranked: false,
        });
    }

    let fused = hybrid::fuse(&ranks);

    // A file-name search must not be reordered by the OCR-text reranker.
    let (ordered, reranked) = if mode == SearchMode::Filename {
        (hybrid::apply_rerank(&fused, &[]), false)
    } else {
        rerank(
            conn,
            &search_text,
            &fused,
            semantic,
            semantic_used || visual_used,
        )
    };

    // Pagination needs `created_at` for every candidate, but full rows only for
    // the page that is actually returned.
    let created = created_at_map(conn, ordered.iter().map(|(id, _)| id.as_str()))?;
    let cursor = query.cursor.as_ref();

    let mut page_ids: Vec<(String, f64, i64)> = Vec::with_capacity(limit as usize + 1);
    for (image_id, score) in ordered {
        let Some(created_at) = created.get(&image_id).copied() else {
            continue; // deleted between indexing and search
        };
        if let Some(cursor) = cursor {
            if !is_after_cursor(score, created_at, &image_id, cursor) {
                continue;
            }
        }
        page_ids.push((image_id, score, created_at));
        if page_ids.len() > limit as usize {
            break;
        }
    }

    let has_more = page_ids.len() > limit as usize;
    if has_more {
        page_ids.truncate(limit as usize);
    }

    let snippets: HashMap<String, String> = lexical.into_iter().collect();
    let ids: Vec<String> = page_ids.iter().map(|(id, _, _)| id.clone()).collect();
    let mut rows = fetch_rows(conn, &ids)?;

    let mut results = Vec::with_capacity(page_ids.len());
    for (image_id, score, created_at) in &page_ids {
        let Some(row) = rows.remove(image_id) else {
            continue;
        };
        let snippet = snippets
            .get(image_id)
            .cloned()
            .unwrap_or_else(|| hybrid::best_snippet(&row.full_text, &terms, 140));
        results.push(SearchResult {
            image_id: row.image_id,
            file_path: row.file_path,
            thumbnail_path: row.thumbnail_path,
            folder: row.folder,
            source: row.source,
            created_at: *created_at,
            engine: row.engine,
            confidence: row.confidence,
            score: *score,
            snippet,
            full_text: row.full_text,
        });
    }

    let next_cursor = if has_more {
        results.last().map(|result| SearchCursor {
            score: result.score,
            created_at: result.created_at,
            image_id: result.image_id.clone(),
        })
    } else {
        None
    };

    Ok(SearchPage {
        results,
        next_cursor,
        query: build_match_query(&search_text),
        semantic: semantic_used || visual_used,
        reranked,
    })
}

/// Statement shared by the lexical channel. Filters are optional named params.
const LEXICAL_SQL: &str = r#"
    WITH matched AS (
        SELECT
            f.rowid AS fts_rowid,
            f.image_id AS image_id,
            snippet(image_search, 1, '<mark>', '</mark>', '…', 24) AS snippet,
            bm25(image_search, 0.0, 1.0) AS relevance
        FROM image_search AS f
        WHERE f.full_text MATCH :match_query
    )
    SELECT
        m.image_id AS image_id,
        m.snippet AS snippet,
        (
            CASE WHEN :phrase IS NOT NULL AND EXISTS (
                SELECT 1 FROM image_search AS p
                WHERE p.rowid = f.rowid AND p.full_text MATCH :phrase
            ) THEN 50 ELSE 0 END
            + CASE WHEN :term_count > 1 THEN 30 ELSE 0 END
            + CASE WHEN i.created_at >= :recent_cutoff THEN 10 ELSE 0 END
            + CASE WHEN i.folder LIKE '%screenshot%' THEN 15 ELSE 0 END
            + (o.confidence_avg * 5)
            - (m.relevance * 5)
        ) AS score
    FROM matched AS m
    JOIN image_search AS f ON f.rowid = m.fts_rowid
    JOIN images AS i ON i.id = m.image_id
    JOIN ocr_results AS o ON o.image_id = i.id
    WHERE i.is_deleted = 0
      AND (:date_from IS NULL OR i.created_at >= :date_from)
      AND (:date_to IS NULL OR i.created_at <= :date_to)
      AND (:folder IS NULL OR i.folder = :folder)
      AND (:confidence_min IS NULL OR o.confidence_avg >= :confidence_min)
      AND (:source IS NULL OR i.source = :source)
      AND (:tag_ids IS NULL OR EXISTS (
            SELECT 1 FROM image_tags AS it, json_each(:tag_ids) AS je
            WHERE it.image_id = i.id AND it.tag_id = je.value))
    ORDER BY score DESC, i.created_at DESC, m.image_id DESC
    LIMIT :limit
"#;

fn lexical_channel(
    conn: &Connection,
    parts: &[String],
    search_text: &str,
    filters: &SearchFilters,
) -> Result<Vec<(String, String)>, SearchError> {
    let match_query = parts.join(" AND ");
    let phrase = exact_phrase(search_text);
    let recent_cutoff = now_ms() - RECENT_WINDOW_MS;

    let mut stmt = conn.prepare(LEXICAL_SQL)?;
    let rows = stmt.query_map(
        named_params! {
            ":match_query": match_query.as_str(),
            ":phrase": phrase.as_deref(),
            ":term_count": parts.len() as i64,
            ":recent_cutoff": recent_cutoff,
            ":date_from": filters.date_from,
            ":date_to": filters.date_to,
            ":folder": filters.folder.as_deref(),
            ":confidence_min": filters.confidence_min,
            ":source": filters.source.as_deref(),
            ":tag_ids": tag_ids_param(filters),
            ":limit": CHANNEL_WINDOW as i64,
        },
        |row| {
            Ok((
                row.get::<_, String>("image_id")?,
                row.get::<_, String>("snippet")?,
            ))
        },
    )?;

    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// Whether migration 007 created the trigram companion table. Builds whose
/// SQLite lacks the trigram tokenizer skip 007 (see migrations.rs) and the
/// fuzzy channel stays off instead of failing every search.
fn trigram_available(conn: &Connection) -> bool {
    conn.query_row(
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'image_search_trigram'",
        [],
        |row| row.get::<_, i64>(0),
    )
    .map(|count| count > 0)
    .unwrap_or(false)
}

/// Per-word verification for one query term. Terms of 1-2 characters keep the
/// lexical prefix rule (a word must *start* with the term), so `or` cannot
/// substring-match inside `password`; terms of 3+ characters may match as a
/// substring or within the typo budget from `hybrid::term_word_distance`.
fn fuzzy_term_distance(word_lower: &str, term_lower: &str) -> Option<usize> {
    if term_lower.chars().count() < 3 {
        return word_lower.starts_with(term_lower).then_some(0);
    }
    hybrid::term_word_distance(word_lower, term_lower)
}

/// Trigram candidate rows for one term: distinct character trigrams OR-ed,
/// so a typo'd term still retrieves documents sharing most of its trigrams.
/// The caller verifies every candidate word before trusting it — this query
/// is recall only.
const TRIGRAM_SQL: &str = r#"
    SELECT t.image_id AS image_id, o.full_text AS full_text, bm25(image_search_trigram) AS relevance
    FROM image_search_trigram AS t
    JOIN ocr_results AS o ON o.image_id = t.image_id
    JOIN images AS i ON i.id = t.image_id
    WHERE t.full_text MATCH :match_query
      AND i.is_deleted = 0
      AND (:date_from IS NULL OR i.created_at >= :date_from)
      AND (:date_to IS NULL OR i.created_at <= :date_to)
      AND (:folder IS NULL OR i.folder = :folder)
      AND (:confidence_min IS NULL OR o.confidence_avg >= :confidence_min)
      AND (:source IS NULL OR i.source = :source)
      AND (:tag_ids IS NULL OR EXISTS (
            SELECT 1 FROM image_tags AS it, json_each(:tag_ids) AS je
            WHERE it.image_id = i.id AND it.tag_id = je.value))
    LIMIT 500
"#;

#[derive(Default)]
struct FuzzyAcc {
    satisfied: usize,
    total_distance: usize,
    relevance_sum: f64,
}

/// Fuzzy substring/typo channel over the trigram index. Every query term
/// must verify against some OCR word of the image (implicit AND, like the
/// lexical channel); results rank by total edit distance, then trigram
/// relevance. Never fails the search: any problem just yields no channel,
/// matching the semantic channels' degrade-to-lexical contract.
fn fuzzy_channel(conn: &Connection, terms: &[String], filters: &SearchFilters) -> Vec<String> {
    if !trigram_available(conn) {
        return Vec::new();
    }
    // Short terms still gate the AND (see fuzzy_term_distance) but cannot
    // seed trigram candidates on their own.
    let seed_terms: Vec<&String> = terms
        .iter()
        .filter(|term| term.chars().count() >= 3)
        .collect();
    if seed_terms.is_empty() {
        return Vec::new();
    }

    let mut accs: HashMap<String, FuzzyAcc> = HashMap::new();
    for term in &seed_terms {
        let trigrams: Vec<String> = term
            .chars()
            .collect::<Vec<_>>()
            .windows(3)
            .filter_map(|window| {
                let tri: String = window.iter().collect();
                (!tri.is_empty()).then_some(tri)
            })
            .collect::<HashSet<_>>()
            .into_iter()
            .map(|tri| format!("\"{}\"", tri.replace('"', "\"\"")))
            .collect();
        if trigrams.is_empty() {
            continue;
        }
        let match_query = trigrams.join(" OR ");

        let mut stmt = match conn.prepare(TRIGRAM_SQL) {
            Ok(stmt) => stmt,
            Err(err) => {
                tracing::warn!("fuzzy channel unavailable: {err}");
                return Vec::new();
            }
        };
        let rows = stmt.query_map(
            named_params! {
                ":match_query": match_query.as_str(),
                ":date_from": filters.date_from,
                ":date_to": filters.date_to,
                ":folder": filters.folder.as_deref(),
                ":confidence_min": filters.confidence_min,
                ":source": filters.source.as_deref(),
                ":tag_ids": tag_ids_param(filters),
            },
            |row| {
                Ok((
                    row.get::<_, String>("image_id")?,
                    row.get::<_, String>("full_text")?,
                    row.get::<_, f64>("relevance")?,
                ))
            },
        );
        let rows = match rows {
            Ok(rows) => rows,
            Err(err) => {
                tracing::warn!("fuzzy channel query failed: {err}");
                return Vec::new();
            }
        };

        for row in rows {
            let (image_id, full_text, relevance) = match row {
                Ok(row) => row,
                Err(err) => {
                    tracing::warn!("fuzzy channel row failed: {err}");
                    continue;
                }
            };
            let words: Vec<String> = full_text
                .split(|c: char| !c.is_alphanumeric())
                .filter(|word| !word.is_empty())
                .map(|word| word.to_lowercase())
                .collect();
            if let Some(distance) = words
                .iter()
                .filter_map(|word| fuzzy_term_distance(word, term))
                .min()
            {
                let acc = accs.entry(image_id).or_default();
                acc.satisfied += 1;
                acc.total_distance += distance;
                acc.relevance_sum += relevance;
            }
        }
    }

    // Short (1-2 char) terms cannot seed candidates, but they still gate:
    // keep only images whose OCR text also satisfies them under the prefix
    // rule. Their full text comes from the lexical tables in one lookup.
    let short_terms: Vec<&String> = terms
        .iter()
        .filter(|term| term.chars().count() < 3)
        .collect();
    if !short_terms.is_empty() {
        let mut stmt = match conn.prepare("SELECT full_text FROM ocr_results WHERE image_id = ?1") {
            Ok(stmt) => stmt,
            Err(_) => return Vec::new(),
        };
        accs.retain(|image_id, _| {
            let full_text: Option<String> = stmt.query_row([image_id], |row| row.get(0)).ok();
            let Some(full_text) = full_text else {
                return false;
            };
            let words: Vec<String> = full_text
                .split(|c: char| !c.is_alphanumeric())
                .filter(|word| !word.is_empty())
                .map(|word| word.to_lowercase())
                .collect();
            short_terms.iter().all(|term| {
                words
                    .iter()
                    .any(|word| fuzzy_term_distance(word, term).is_some())
            })
        });
    }

    let mut ranked: Vec<(String, FuzzyAcc)> = accs
        .into_iter()
        .filter(|(_, acc)| acc.satisfied == seed_terms.len())
        .collect();
    ranked.sort_by(|a, b| {
        a.1.total_distance
            .cmp(&b.1.total_distance)
            .then_with(|| {
                a.1.relevance_sum
                    .partial_cmp(&b.1.relevance_sum)
                    .unwrap_or(std::cmp::Ordering::Equal)
            })
            .then_with(|| a.0.cmp(&b.0))
    });
    ranked.truncate(CHANNEL_WINDOW);
    ranked.into_iter().map(|(id, _)| id).collect()
}

/// The image path with every word separator turned into a space.
///
/// The file-name channel matches a token at a *word start* in the path, the
/// same way the text channel matches a term at the start of a word. The path
/// is normalised first so "Beach_Sunset.jpg" and "C:\photos\Beach Sunset"
/// both expose their words.
const NORMALIZED_PATH_SQL: &str = "replace(replace(replace(replace(replace(replace(replace(\
     i.file_path, '\\', ' '), '/', ' '), '_', ' '), '-', ' '), '.', ' '), ',', ' '), '(', ' ')";

/// File-name / path channel: every query token must appear somewhere in the
/// image path (case-insensitive), newest first. Needs no OCR row, so photos and
/// screenshots that were never analysed are still findable by name.
fn filename_channel(
    conn: &Connection,
    tokens: &[String],
    filters: &SearchFilters,
) -> Result<Vec<String>, SearchError> {
    if tokens.is_empty() {
        return Ok(Vec::new());
    }

    let mut conditions: Vec<String> = vec!["i.is_deleted = 0".to_string()];
    let mut values: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

    for token in tokens {
        // The token has to start a word in the path. A plain substring test
        // matched it anywhere, so searching for "or" (a literal word, since
        // SnapFind's search language has no OR operator) returned
        // "wifi-password.png" — the "or" inside "password". Prefixes are
        // still fine ("pass" matches "password.png"), which keeps this
        // channel consistent with the prefix matching of the text channel.
        conditions.push(format!(
            "instr(lower(' ' || {}), ' ' || lower(?{})) > 0",
            NORMALIZED_PATH_SQL,
            values.len() + 1
        ));
        values.push(Box::new(token.clone()));
    }
    if let Some(from) = filters.date_from {
        conditions.push(format!("i.created_at >= ?{}", values.len() + 1));
        values.push(Box::new(from));
    }
    if let Some(to) = filters.date_to {
        conditions.push(format!("i.created_at <= ?{}", values.len() + 1));
        values.push(Box::new(to));
    }
    if let Some(folder) = &filters.folder {
        conditions.push(format!("i.folder = ?{}", values.len() + 1));
        values.push(Box::new(folder.clone()));
    }
    if let Some(source) = &filters.source {
        conditions.push(format!("i.source = ?{}", values.len() + 1));
        values.push(Box::new(source.clone()));
    }
    if let Some(min) = filters.confidence_min {
        conditions.push(format!(
            "(SELECT o.confidence_avg FROM ocr_results AS o WHERE o.image_id = i.id) >= ?{}",
            values.len() + 1
        ));
        values.push(Box::new(min));
    }
    if let Some(tag_ids) = filters.tag_ids.as_ref().filter(|ids| !ids.is_empty()) {
        // OR semantics: any of the selected tags matches. Placeholders are
        // positional (`?N`) and continue after the params already pushed.
        let start = values.len() + 1;
        let placeholders: Vec<String> = (0..tag_ids.len())
            .map(|offset| format!("?{}", start + offset))
            .collect();
        conditions.push(format!(
            "EXISTS (SELECT 1 FROM image_tags AS it WHERE it.image_id = i.id \
             AND it.tag_id IN ({}))",
            placeholders.join(", ")
        ));
        for id in tag_ids {
            values.push(Box::new(id.clone()));
        }
    }

    let sql = format!(
        "SELECT i.id FROM images AS i WHERE {} \
         ORDER BY i.created_at DESC, i.id DESC LIMIT {}",
        conditions.join(" AND "),
        CHANNEL_WINDOW
    );

    let params: Vec<&dyn rusqlite::ToSql> = values.iter().map(|value| value.as_ref()).collect();
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params.as_slice(), |row| row.get::<_, String>(0))?;
    let mut out = Vec::new();
    for row in rows {
        out.push(row?);
    }
    Ok(out)
}

/// Image ids allowed by the active filters (also the semantic channel universe).
/// `require_ocr = false` keeps photos that have no OCR row at all.
/// Tag filter for the named-param channels: a JSON array consumed by
/// `json_each(:tag_ids)` (SQLite's JSON support is built in), or `NULL`
/// when no tag filter is active. `json_each(NULL)` yields no rows, so the
/// `IS NULL OR EXISTS(...)` guard is safe either way.
fn tag_ids_param(filters: &SearchFilters) -> Option<String> {
    filters
        .tag_ids
        .as_ref()
        .filter(|ids| !ids.is_empty())
        .map(|ids| serde_json::to_string(ids).unwrap_or_else(|_| "[]".into()))
}

/// Shared SQL fragment: keep the row when it carries at least one of the
/// requested tags (OR semantics, like every multi-select filter here).
const TAG_FILTER_SQL: &str = "AND (:tag_ids IS NULL OR EXISTS (
           SELECT 1 FROM image_tags AS it, json_each(:tag_ids) AS je
           WHERE it.image_id = i.id AND it.tag_id = je.value))";

fn allowed_ids(
    conn: &Connection,
    filters: &SearchFilters,
    require_ocr: bool,
) -> Result<HashSet<String>, SearchError> {
    let sql = if require_ocr {
        format!(
            "SELECT i.id FROM images AS i JOIN ocr_results AS o ON o.image_id = i.id
         WHERE i.is_deleted = 0
           AND (:date_from IS NULL OR i.created_at >= :date_from)
           AND (:date_to IS NULL OR i.created_at <= :date_to)
           AND (:folder IS NULL OR i.folder = :folder)
           AND (:confidence_min IS NULL OR o.confidence_avg >= :confidence_min)
           AND (:source IS NULL OR i.source = :source)
           {}",
            TAG_FILTER_SQL
        )
    } else {
        format!(
            "SELECT i.id FROM images AS i
         WHERE i.is_deleted = 0
           AND (:date_from IS NULL OR i.created_at >= :date_from)
           AND (:date_to IS NULL OR i.created_at <= :date_to)
           AND (:folder IS NULL OR i.folder = :folder)
           AND (:source IS NULL OR i.source = :source)
           AND (:confidence_min IS NULL OR EXISTS (
                 SELECT 1 FROM ocr_results AS o
                 WHERE o.image_id = i.id AND o.confidence_avg >= :confidence_min))
           {}",
            TAG_FILTER_SQL
        )
    };
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(
        named_params! {
            ":date_from": filters.date_from,
            ":date_to": filters.date_to,
            ":folder": filters.folder.as_deref(),
            ":confidence_min": filters.confidence_min,
            ":source": filters.source.as_deref(),
            ":tag_ids": tag_ids_param(filters),
        },
        |row| row.get::<_, String>(0),
    )?;
    let mut ids = HashSet::new();
    for row in rows {
        ids.insert(row?);
    }
    Ok(ids)
}

/// Compute the semantic text and visual channels. Never fails the search:
/// network/model errors just leave that channel empty.
///
/// `local_query` is an optional on-device EmbeddingGemma vector computed by
/// the frontend. When present it drives the text channel against the
/// `local_meaning_embeddings` index (no network, no API key) and the Jina
/// text channel is skipped for this query — the frontend only injects it
/// when the local model is the active provider (meaning toggle on, model
/// downloaded, no cloud key configured).
#[allow(clippy::too_many_arguments)]
fn semantic_channels(
    conn: &Connection,
    search_text: &str,
    filters: &SearchFilters,
    semantic: Option<&SemanticContext<'_>>,
    visual_only: bool,
    like_image_id: Option<&str>,
    local_query: Option<&[f32]>,
) -> (Vec<String>, Vec<String>, bool, bool) {
    let Some(ctx) = semantic else {
        return (Vec::new(), Vec::new(), false, false);
    };
    if search_text.trim().is_empty() && like_image_id.is_none() {
        // Filters-only query: nothing to embed, and an empty query vector would
        // match arbitrary images. (`like:<id>` needs no query text.)
        return (Vec::new(), Vec::new(), false, false);
    }
    // Visual-only mode must find photos that have never had OCR text, so the
    // allowed universe comes from `images` instead of the OCR join.
    // The text channel runs when either provider is active: the Jina cloud
    // channel (key + opt-in) or an injected local query vector.
    let text_on = (local_query.is_some() || ctx.config.text_channel_on())
        && !visual_only
        && like_image_id.is_none();
    let visual_on = ctx.config.visual_channel_on();
    if !text_on && !visual_on {
        return (Vec::new(), Vec::new(), false, false);
    }

    // `like:` searches the visual universe too: look-alikes may lack OCR.
    let allowed = match allowed_ids(conn, filters, !visual_only && like_image_id.is_none()) {
        Ok(allowed) => allowed,
        Err(err) => {
            tracing::warn!("semantic filters failed: {err}");
            return (Vec::new(), Vec::new(), false, false);
        }
    };
    if allowed.is_empty() {
        return (Vec::new(), Vec::new(), text_on, visual_on);
    }

    let mut text_ids = Vec::new();
    let mut text_ok = false;
    if text_on {
        if let Some(local) = local_query {
            // On-device EmbeddingGemma channel: exact cosine scan over the
            // local index, same window + allowed-filter as the Jina path.
            if local.is_empty() {
                tracing::warn!("local meaning query embedding is empty");
            } else {
                match crate::db::local_meaning::search_by_embedding(conn, local, CHANNEL_WINDOW) {
                    Ok(hits) => {
                        text_ok = true;
                        text_ids = hits
                            .into_iter()
                            .map(|hit| hit.image_id)
                            .filter(|id| allowed.contains(id))
                            .collect();
                    }
                    Err(err) => tracing::warn!("local meaning channel: {err}"),
                }
            }
        } else if let Some(vector) = query_vector(ctx, EmbeddingKind::Text, search_text) {
            if let Err(err) = ctx.cache.ensure_loaded(conn, EmbeddingKind::Text) {
                tracing::warn!("text embedding cache: {err}");
            } else {
                text_ok = true;
                text_ids = ctx
                    .cache
                    .top_k(EmbeddingKind::Text, &vector, CHANNEL_WINDOW)
                    .into_iter()
                    .map(|(id, _)| id)
                    .filter(|id| allowed.contains(id))
                    .collect();
            }
        }
    }

    let mut visual_ids = Vec::new();
    let mut visual_ok = false;
    if visual_on {
        // `like:<id>` ranks against the source image's own stored vector;
        // otherwise the query text is embedded in the image space.
        let vector = match like_image_id {
            Some(source_id) => {
                if let Err(err) = ctx.cache.ensure_loaded(conn, EmbeddingKind::Image) {
                    tracing::warn!("visual embedding cache: {err}");
                    None
                } else {
                    ctx.cache
                        .get_vector(EmbeddingKind::Image, source_id)
                        .map(|stored| (*stored).clone())
                }
            }
            None => query_vector(ctx, EmbeddingKind::Image, search_text),
        };
        if let Some(vector) = vector {
            if let Err(err) = ctx.cache.ensure_loaded(conn, EmbeddingKind::Image) {
                tracing::warn!("visual embedding cache: {err}");
            } else {
                visual_ok = true;
                visual_ids = ctx
                    .cache
                    .top_k(EmbeddingKind::Image, &vector, CHANNEL_WINDOW)
                    .into_iter()
                    .map(|(id, _)| id)
                    .filter(|id| allowed.contains(id))
                    // The source image is not its own look-alike.
                    .filter(|id| Some(id.as_str()) != like_image_id)
                    .collect();
            }
        }
    }

    (
        text_ids,
        visual_ids,
        text_on && text_ok,
        visual_on && visual_ok,
    )
}

fn query_vector(
    ctx: &SemanticContext<'_>,
    kind: EmbeddingKind,
    search_text: &str,
) -> Option<Vec<f32>> {
    let model = match kind {
        EmbeddingKind::Text => &ctx.config.text_model,
        EmbeddingKind::Image => &ctx.config.omni_model,
    };
    let cache_key = format!("{kind:?}|{model}|{search_text}");
    if let Some(cached) = ctx.cache.query_embedding(&cache_key) {
        return Some((*cached).clone());
    }

    let embedded = match kind {
        EmbeddingKind::Text => client::embed_query_text(ctx.config, search_text),
        EmbeddingKind::Image => client::embed_query_visual(ctx.config, search_text),
    };
    let mut vector = match embedded {
        Ok(vector) => vector,
        Err(err) => {
            tracing::debug!("semantic query embedding skipped: {}", err.user_message());
            return None;
        }
    };
    let expected = match kind {
        EmbeddingKind::Text => TEXT_DIMENSIONS,
        EmbeddingKind::Image => IMAGE_DIMENSIONS,
    };
    if vector.len() != expected {
        tracing::warn!(
            "semantic query embedding has {} dims, expected {expected}",
            vector.len()
        );
        return None;
    }
    if !normalize(&mut vector) {
        return None;
    }
    ctx.cache.store_query_embedding(cache_key, vector.clone());
    Some(vector)
}

/// Rerank the top of the fused list. Returns `(ordered (id, score), reranked)`.
fn rerank(
    conn: &Connection,
    search_text: &str,
    fused: &[FusedCandidate],
    semantic: Option<&SemanticContext<'_>>,
    channels_used: bool,
) -> (Vec<(String, f64)>, bool) {
    let Some(ctx) = semantic else {
        return (hybrid::apply_rerank(fused, &[]), false);
    };
    if !channels_used && fused.is_empty() {
        return (Vec::new(), false);
    }
    if !ctx.config.rerank_enabled || !ctx.config.key_configured() {
        return (hybrid::apply_rerank(fused, &[]), false);
    }
    // One or two characters cannot produce a meaningful relevance judgement;
    // skipping keeps typing snappy and avoids pointless requests.
    if search_text.trim().chars().count() < 3 {
        return (hybrid::apply_rerank(fused, &[]), false);
    }

    let window = ctx.config.rerank_top_n.min(fused.len());
    if window < 2 {
        return (hybrid::apply_rerank(fused, &[]), false);
    }

    let ids: Vec<String> = fused
        .iter()
        .take(window)
        .map(|c| c.image_id.clone())
        .collect();
    let texts = match fetch_texts(conn, &ids) {
        Ok(texts) => texts,
        Err(err) => {
            tracing::debug!("rerank candidate texts unavailable: {err}");
            return (hybrid::apply_rerank(fused, &[]), false);
        }
    };

    // Keep `(candidate_index, document)` pairs so empty OCR rows are skipped
    // without shifting indexes.
    let documents: Vec<(usize, String)> = texts
        .into_iter()
        .filter_map(|(candidate_index, text)| {
            let text = text.trim();
            if text.is_empty() {
                None
            } else {
                Some((
                    candidate_index,
                    text.chars().take(RERANK_DOC_CHARS).collect::<String>(),
                ))
            }
        })
        .collect();
    if documents.len() < 2 {
        return (hybrid::apply_rerank(fused, &[]), false);
    }

    let key = rerank_cache_key(ctx, search_text, &documents);
    let hits = if let Some(cached) = ctx.cache.rerank_result(&key) {
        cached
    } else {
        let docs: Vec<String> = documents.iter().map(|(_, text)| text.clone()).collect();
        match client::rerank(ctx.config, search_text, &docs, docs.len()) {
            Ok(hits) => {
                let mapped: Vec<(usize, f32)> = hits
                    .into_iter()
                    .filter_map(|(doc_index, score)| {
                        documents
                            .get(doc_index)
                            .map(|(candidate, _)| (*candidate, score))
                    })
                    .collect();
                ctx.cache.store_rerank_result(key, mapped.clone());
                mapped
            }
            Err(err) => {
                tracing::debug!("rerank skipped: {}", err.user_message());
                return (hybrid::apply_rerank(fused, &[]), false);
            }
        }
    };

    (hybrid::apply_rerank(fused, &hits), true)
}

fn rerank_cache_key(
    ctx: &SemanticContext<'_>,
    search_text: &str,
    documents: &[(usize, String)],
) -> String {
    use sha2::{Digest, Sha256};
    let mut hasher = Sha256::new();
    hasher.update(ctx.config.reranker_model.as_bytes());
    hasher.update(search_text.as_bytes());
    for (index, text) in documents {
        hasher.update(index.to_le_bytes());
        hasher.update(text.as_bytes());
    }
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn created_at_map<'a>(
    conn: &Connection,
    ids: impl Iterator<Item = &'a str>,
) -> Result<HashMap<String, i64>, SearchError> {
    let ids: Vec<&str> = ids.collect();
    if ids.is_empty() {
        return Ok(HashMap::new());
    }
    let placeholders = placeholders(ids.len());
    let sql = format!(
        "SELECT id, created_at FROM images WHERE is_deleted = 0 AND id IN ({placeholders})"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(ids), |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
    })?;
    let mut map = HashMap::new();
    for row in rows {
        let (id, created_at) = row?;
        map.insert(id, created_at);
    }
    Ok(map)
}

/// Full text for the rerank window, in fused order.
fn fetch_texts(conn: &Connection, ids: &[String]) -> Result<Vec<(usize, String)>, SearchError> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let placeholders = placeholders(ids.len());
    let sql = format!(
        "SELECT o.image_id, o.full_text FROM ocr_results AS o WHERE o.image_id IN ({placeholders})"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(ids.iter()), |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut by_id: HashMap<String, String> = HashMap::new();
    for row in rows {
        let (id, text) = row?;
        by_id.insert(id, text);
    }
    Ok(ids
        .iter()
        .enumerate()
        .filter_map(|(index, id)| by_id.get(id).map(|text| (index, text.clone())))
        .collect())
}

#[derive(Debug)]
struct ResultRow {
    image_id: String,
    file_path: String,
    thumbnail_path: Option<String>,
    folder: Option<String>,
    source: String,
    engine: String,
    confidence: f64,
    full_text: String,
}

fn fetch_rows(
    conn: &Connection,
    ids: &[String],
) -> Result<HashMap<String, ResultRow>, SearchError> {
    if ids.is_empty() {
        return Ok(HashMap::new());
    }
    let placeholders = placeholders(ids.len());
    let sql = format!(
        // LEFT JOIN: a photo that has never been OCR'd still deserves a result
        // row (file-name and visual search must be able to return it).
        "SELECT i.id, i.file_path, i.thumbnail_path, i.folder, i.source, \
                COALESCE(o.engine, ''), COALESCE(o.confidence_avg, 0.0), \
                COALESCE(o.full_text, '') \
         FROM images AS i LEFT JOIN ocr_results AS o ON o.image_id = i.id \
         WHERE i.is_deleted = 0 AND i.id IN ({placeholders})"
    );
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(rusqlite::params_from_iter(ids.iter()), |row| {
        Ok(ResultRow {
            image_id: row.get(0)?,
            file_path: row.get(1)?,
            thumbnail_path: row.get(2)?,
            folder: row.get(3)?,
            source: row.get(4)?,
            engine: row.get(5)?,
            confidence: row.get(6)?,
            full_text: row.get(7)?,
        })
    })?;
    let mut map = HashMap::new();
    for row in rows {
        let row = row?;
        map.insert(row.image_id.clone(), row);
    }
    Ok(map)
}

fn placeholders(count: usize) -> String {
    (1..=count)
        .map(|index| format!("?{index}"))
        .collect::<Vec<_>>()
        .join(",")
}

fn is_after_cursor(score: f64, created_at: i64, image_id: &str, cursor: &SearchCursor) -> bool {
    score < cursor.score
        || (score == cursor.score && created_at < cursor.created_at)
        || (score == cursor.score
            && created_at == cursor.created_at
            && image_id < cursor.image_id.as_str())
}

/// Distinct folders with their image counts, for the folder filter UI.
pub fn list_folders(conn: &Connection) -> Result<Vec<FolderInfo>, SearchError> {
    let mut stmt = conn.prepare(
        "SELECT COALESCE(folder, '') AS folder, COUNT(*) AS count
         FROM images
         WHERE is_deleted = 0
         GROUP BY folder
         ORDER BY count DESC, folder ASC",
    )?;

    let rows = stmt.query_map([], |row| {
        Ok(FolderInfo {
            folder: row.get(0)?,
            count: row.get(1)?,
        })
    })?;

    let mut folders = Vec::new();
    for row in rows {
        folders.push(row?);
    }
    Ok(folders)
}

/// Rebuild the FTS index from the content table (used after restore/repair).
pub fn rebuild_index(conn: &Connection) -> Result<(), SearchError> {
    conn.execute(
        "INSERT INTO image_search(image_search) VALUES('rebuild')",
        [],
    )?;
    if trigram_available(conn) {
        conn.execute(
            "INSERT INTO image_search_trigram(image_search_trigram) VALUES('rebuild')",
            [],
        )?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::semantic::upsert_embedding;
    use crate::db::{configure, migrations::migrate};

    fn query(text: &str) -> SearchQuery {
        SearchQuery {
            text: text.to_string(),
            filters: SearchFilters::default(),
            mode: SearchMode::All,
            limit: 50,
            cursor: None,
            query_embedding: None,
        }
    }

    fn query_in(text: &str, mode: SearchMode) -> SearchQuery {
        SearchQuery {
            mode,
            ..query(text)
        }
    }

    fn db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        configure(&conn).unwrap();
        migrate(&conn).unwrap();

        conn.execute(
            "INSERT INTO devices (id, name, platform) VALUES ('dev1', 'Test', 'windows')",
            [],
        )
        .unwrap();

        let fixtures = [
            (
                "img1",
                "wifi-password.png",
                "wifi password is hunter2",
                0.95,
                1_700_000_000_000i64,
                "Screenshots",
                "screenshot",
            ),
            (
                "img2",
                "receipt.png",
                "Invoice total 1234 at cafe",
                0.8,
                1_699_000_000_000,
                "Receipts",
                "import",
            ),
            (
                "img3",
                "notes.png",
                "wifi settings and network password notes",
                0.7,
                1_698_000_000_000,
                "Screenshots",
                "screenshot",
            ),
        ];

        for (id, path, text, confidence, created, folder, source) in fixtures {
            conn.execute(
                "INSERT INTO images (
                    id, device_id, file_hash, file_path, width, height,
                    mime_type, file_size, created_at, modified_at, source, folder
                 ) VALUES (?1, 'dev1', ?2, ?3, 100, 100, 'image/png', 1000, ?4, ?4, ?5, ?6)",
                rusqlite::params![id, format!("hash_{}", id), path, created, source, folder],
            )
            .unwrap();

            conn.execute(
                "INSERT INTO ocr_results (
                    image_id, engine, full_text, blocks, languages,
                    processing_time_ms, confidence_avg, confidence_min,
                    word_count, line_count
                 ) VALUES (?1, 'tesseract', ?2, '[]', '[\"en\"]', 10, ?3, 0.5, 5, 1)",
                rusqlite::params![id, text, confidence],
            )
            .unwrap();
        }

        conn
    }

    #[test]
    fn build_match_query_quotes_terms_and_escapes_operators() {
        assert_eq!(
            build_match_query("wifi password"),
            "\"wifi\"* AND \"password\"*"
        );
        assert_eq!(
            build_match_query("\"wifi password\" notes"),
            "\"wifi password\" AND \"notes\"*"
        );
        assert_eq!(
            build_match_query("wifi OR password"),
            "\"wifi\"* AND \"OR\"* AND \"password\"*"
        );
        assert_eq!(build_match_query("   "), "");
    }

    #[test]
    fn parser_extracts_desktop_filters_and_visual_operator() {
        let parsed = parse_query(
            "invoice in:Receipts after:2024-01-02 before:2024-01-03 ~scan",
            SearchFilters::default(),
        );
        assert_eq!(parsed.text, "invoice scan");
        assert_eq!(parsed.filters.folder.as_deref(), Some("Receipts"));
        assert!(parsed.filters.date_from.is_some());
        assert!(parsed.filters.date_to.unwrap() > parsed.filters.date_from.unwrap());
        assert!(parsed.visual_only, "`~scan` marks the query visual-only");
        assert_eq!(parsed.like_image_id, None);
    }

    #[test]
    fn parser_like_operator_extracts_ids_but_not_phrases() {
        let parsed = parse_query(
            "like:550e8400-e29b-b41d-a4d4-446655440000",
            SearchFilters::default(),
        );
        assert_eq!(
            parsed.like_image_id.as_deref(),
            Some("550e8400-e29b-b41d-a4d4-446655440000")
        );
        assert_eq!(parsed.text, "");
        assert!(!parsed.visual_only);

        let quoted = parse_query(r#"like:"total amount""#, SearchFilters::default());
        assert_eq!(quoted.like_image_id, None);
        assert_eq!(quoted.text, "total amount");
    }

    #[test]
    fn fts_triggers_keep_index_in_sync() {
        let conn = db();
        assert_eq!(search(&conn, &query("Invoice")).unwrap().results.len(), 1);

        conn.execute(
            "UPDATE ocr_results SET full_text = 'wifi updated' WHERE image_id = 'img2'",
            [],
        )
        .unwrap();
        assert!(search(&conn, &query("Invoice")).unwrap().results.is_empty());
        assert_eq!(search(&conn, &query("updated")).unwrap().results.len(), 1);

        conn.execute("DELETE FROM ocr_results WHERE image_id = 'img2'", [])
            .unwrap();
        assert!(search(&conn, &query("updated")).unwrap().results.is_empty());
    }

    #[test]
    fn exact_phrase_ranks_first() {
        let conn = db();
        // A quoted phrase is a *required* FTS5 match, so only img1 (whose
        // text contains the exact phrase "wifi password") matches; img3 has
        // the two words separated and is correctly excluded.
        let page = search(&conn, &query("\"wifi password\" wifi")).unwrap();
        assert_eq!(page.results.len(), 1);
        assert_eq!(page.results[0].image_id, "img1");
    }

    #[test]
    fn multi_term_query_without_phrase_still_works() {
        let conn = db();
        let page = search(&conn, &query("wifi password")).unwrap();
        assert_eq!(page.results.len(), 2);
        assert_eq!(page.results[0].image_id, "img1");
        assert!(!page.semantic, "no semantic context was provided");
        assert!(!page.reranked);
    }

    #[test]
    fn recent_images_rank_first() {
        let conn = db();
        let now = now_ms();

        for (id, created) in [("img_old", 1_690_000_000_000i64), ("img_new", now)] {
            conn.execute(
                "INSERT INTO images (
                    id, device_id, file_hash, file_path, width, height,
                    mime_type, file_size, created_at, modified_at, source, folder
                 ) VALUES (?1, 'dev1', ?2, ?3, 100, 100, 'image/png', 1000, ?4, ?4, 'import', 'Notes')",
                rusqlite::params![id, format!("hash_{}", id), format!("{}.png", id), created],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO ocr_results (
                    image_id, engine, full_text, blocks, languages,
                    processing_time_ms, confidence_avg, confidence_min,
                    word_count, line_count
                 ) VALUES (?1, 'tesseract', 'uniqueword here', '[]', '[\"en\"]', 10, 0.5, 0.5, 2, 1)",
                rusqlite::params![id],
            )
            .unwrap();
        }

        let page = search(&conn, &query("uniqueword")).unwrap();
        assert_eq!(page.results.len(), 2);
        assert_eq!(page.results[0].image_id, "img_new");
        assert!(page.results[0].score > page.results[1].score);
    }

    #[test]
    fn snippet_contains_highlight_tags() {
        let conn = db();
        let page = search(&conn, &query("wifi")).unwrap();
        assert!(page.results[0].snippet.contains("<mark>"));
    }

    #[test]
    fn filters_are_applied() {
        let conn = db();

        let mut q = query("wifi");
        q.filters.folder = Some("Receipts".to_string());
        assert!(search(&conn, &q).unwrap().results.is_empty());

        let mut q = query("wifi");
        q.filters.confidence_min = Some(0.9);
        let page = search(&conn, &q).unwrap();
        assert_eq!(page.results.len(), 1);
        assert_eq!(page.results[0].image_id, "img1");

        let mut q = query("wifi");
        q.filters.source = Some("import".to_string());
        assert!(search(&conn, &q).unwrap().results.is_empty());

        let mut q = query("wifi");
        q.filters.date_to = Some(1_699_000_000_000);
        let page = search(&conn, &q).unwrap();
        assert_eq!(page.results.len(), 1);
        assert_eq!(page.results[0].image_id, "img3");
    }

    #[test]
    fn pagination_returns_distinct_pages() {
        let conn = db();

        let mut first = query("wifi");
        first.limit = 1;
        let page1 = search(&conn, &first).unwrap();
        assert_eq!(page1.results.len(), 1);
        let cursor = page1.next_cursor.clone().expect("expected a next cursor");

        let mut second = query("wifi");
        second.limit = 1;
        second.cursor = Some(cursor);
        let page2 = search(&conn, &second).unwrap();
        assert_eq!(page2.results.len(), 1);
        assert_ne!(page1.results[0].image_id, page2.results[0].image_id);
        assert!(
            page2.next_cursor.is_none(),
            "last page must not have a cursor"
        );
    }

    #[test]
    fn empty_query_returns_empty_page() {
        let conn = db();
        let page = search(&conn, &query("   ")).unwrap();
        assert!(page.results.is_empty());
        assert!(page.next_cursor.is_none());
        assert!(!page.semantic);
    }

    #[test]
    fn list_folders_and_rebuild_index_work() {
        let conn = db();
        let folders = list_folders(&conn).unwrap();
        assert_eq!(folders.len(), 2);
        assert_eq!(folders[0].folder, "Screenshots");
        assert_eq!(folders[0].count, 2);

        rebuild_index(&conn).unwrap();
        assert_eq!(search(&conn, &query("wifi")).unwrap().results.len(), 2);
    }

    #[test]
    fn fts_operators_in_input_are_literal_text() {
        let conn = db();
        // "OR" must be treated as a term, not as an FTS5 operator.
        let page = search(&conn, &query("wifi OR password")).unwrap();
        assert!(page.results.is_empty());
        assert_eq!(page.query, "\"wifi\"* AND \"OR\"* AND \"password\"*");
    }

    fn insert_image(conn: &Connection, id: &str, text: &str) {
        conn.execute(
            "INSERT INTO images (
                id, device_id, file_hash, file_path, width, height,
                mime_type, file_size, created_at, modified_at, source, folder
             ) VALUES (?1, 'dev1', ?2, ?3, 100, 100, 'image/png', 1000, 1700000000000, 1700000000000, 'import', 'Notes')",
            rusqlite::params![id, format!("hash_{}", id), format!("{}.png", id)],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO ocr_results (
                image_id, engine, full_text, blocks, languages,
                processing_time_ms, confidence_avg, confidence_min,
                word_count, line_count
             ) VALUES (?1, 'tesseract', ?2, '[]', '[\"en\"]', 10, 0.9, 0.5, 5, 1)",
            rusqlite::params![id, text],
        )
        .unwrap();
    }

    #[test]
    fn fuzzy_finds_substring_inside_a_word() {
        let conn = db();
        insert_image(&conn, "img_fuzzy", "visit donutsmp.net for deals");
        // Lexical prefix search cannot find "nutsmp" (not a word prefix);
        // the trigram channel must.
        let page = search(&conn, &query("nutsmp")).unwrap();
        assert_eq!(page.results.len(), 1);
        assert_eq!(page.results[0].image_id, "img_fuzzy");
    }

    #[test]
    fn fuzzy_finds_a_one_typo_word() {
        let conn = db();
        let page = search(&conn, &query("invoise")).unwrap();
        assert!(
            page.results.iter().any(|r| r.image_id == "img2"),
            "invoise should fuzzy-match img2's Invoice: {:?}",
            page.results.iter().map(|r| &r.image_id).collect::<Vec<_>>()
        );
    }

    #[test]
    fn fuzzy_requires_every_term_to_verify() {
        let conn = db();
        // img3 has "wifi" but no "hunter2"; only img1 satisfies both terms.
        let page = search(&conn, &query("wifo hunter2")).unwrap();
        let ids: Vec<&str> = page.results.iter().map(|r| r.image_id.as_str()).collect();
        assert_eq!(ids, vec!["img1"]);
    }

    #[test]
    fn fuzzy_short_terms_keep_prefix_semantics() {
        let conn = db();
        // "or" is a literal term: it must not substring-match inside
        // "password" via the fuzzy channel.
        let page = search(&conn, &query("wifi or password")).unwrap();
        assert!(page.results.is_empty());
        // A 2-char query alone never seeds the fuzzy channel.
        let page = search(&conn, &query("or")).unwrap();
        assert!(page.results.is_empty());
    }

    #[test]
    fn fuzzy_triggers_stay_in_sync_with_ocr_results() {
        let conn = db();
        conn.execute(
            "UPDATE ocr_results SET full_text = 'completely different words' WHERE image_id = 'img2'",
            [],
        )
        .unwrap();
        let page = search(&conn, &query("invoise")).unwrap();
        assert!(page.results.is_empty(), "stale trigram row must be gone");
        let page = search(&conn, &query("diferent")).unwrap();
        assert!(page.results.iter().any(|r| r.image_id == "img2"));
    }

    #[test]
    fn fuzzy_respects_filters() {
        let conn = db();
        let mut q = query("invoise");
        q.filters.folder = Some("Screenshots".to_string());
        let page = search(&conn, &q).unwrap();
        assert!(
            page.results.iter().all(|r| r.image_id != "img2"),
            "img2 lives in Receipts, so the folder filter must exclude it"
        );
    }

    #[test]
    fn crash_reporting_defaults_to_opt_in() {
        let conn = db();
        let value: String = conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'crash_reporting_enabled'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(value, "false", "migration 008 flips the 002 seed to opt-in");
        let version: i32 = conn
            .query_row(
                "SELECT COALESCE(MAX(version), 0) FROM schema_version",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(version, crate::db::migrations::CURRENT_VERSION);
    }

    #[test]
    fn month_only_dates_resolve_to_month_bounds() {
        // after:YYYY-MM is the first of the month; before:YYYY-MM is the
        // month's last day (2024 is a leap year, so Feb ends on the 29th).
        assert_eq!(
            parse_date("2024-01", false),
            parse_date("2024-01-01", false)
        );
        assert_eq!(parse_date("2024-02", true), parse_date("2024-02-29", true));
        assert_eq!(parse_date("2024-13", false), None);
        assert_eq!(parse_date("2024-00", true), None);
        assert_eq!(parse_date("2024-02-x", false), None);
        let parsed = parse_query(
            "invoice after:2024-01 before:2024-02",
            SearchFilters::default(),
        );
        assert_eq!(parsed.filters.date_from, parse_date("2024-01-01", false));
        assert_eq!(parsed.filters.date_to, parse_date("2024-02-29", true));
    }

    #[test]
    fn unicode_terms_match() {
        let conn = db();
        conn.execute(
            "INSERT INTO images (
                id, device_id, file_hash, file_path, width, height,
                mime_type, file_size, created_at, modified_at, source, folder
             ) VALUES ('img_hi', 'dev1', 'hash_hi', '/p/hi.png', 100, 100,
                       'image/png', 1000, 1700000000000, 1700000000000,
                       'import', 'Notes')",
            [],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO ocr_results (
                image_id, engine, full_text, blocks, languages,
                processing_time_ms, confidence_avg, confidence_min,
                word_count, line_count
             ) VALUES ('img_hi', 'tesseract', 'वाईफाई पासवर्ड यहाँ है', '[]', '[\"hi\"]', 10, 0.9, 0.9, 4, 1)",
            [],
        )
        .unwrap();

        let page = search(&conn, &query("पासवर्ड")).unwrap();
        assert_eq!(page.results.len(), 1);
        assert_eq!(page.results[0].image_id, "img_hi");
    }

    #[test]
    fn limit_is_clamped_to_supported_range() {
        let conn = db();

        let mut q = query("wifi");
        q.limit = 0;
        assert_eq!(search(&conn, &q).unwrap().results.len(), 1);

        let mut q = query("wifi");
        q.limit = 500;
        assert_eq!(search(&conn, &q).unwrap().results.len(), 2);
    }

    #[test]
    fn date_from_filter_is_applied() {
        let conn = db();
        let mut q = query("wifi");
        q.filters.date_from = Some(1_699_000_000_000);
        let page = search(&conn, &q).unwrap();
        assert_eq!(page.results.len(), 1);
        assert_eq!(page.results[0].image_id, "img1");
    }

    #[test]
    fn parse_date_rejects_absurd_years() {
        // `days * 86_400_000` overflows i64 around year ~2.9e8; user input
        // like `after:999999999-01-01` used to panic in debug builds.
        assert_eq!(parse_date("99999999999-01-01", false), None);
        assert_eq!(parse_date("999999999999-01-01", false), None);
        assert_eq!(parse_date("2024-01-01", false), Some(1_704_067_200_000));
        assert_eq!(parse_date("2024-02-29", false), Some(1_709_164_800_000));
        assert_eq!(parse_date("2023-02-29", false), None);
    }

    #[test]
    fn parser_handles_quoted_filters_and_malformed_dates() {
        let parsed = parse_query(
            r#"invoice in:"Tax Receipts" after:2024-02-30 before:2024-13-01 like:"total amount""#,
            SearchFilters::default(),
        );
        assert_eq!(parsed.text, "invoice total amount");
        assert_eq!(parsed.filters.folder.as_deref(), Some("Tax Receipts"));
        assert!(parsed.filters.date_from.is_none());
        assert!(parsed.filters.date_to.is_none());
        assert_eq!(parsed.like_image_id, None, "phrases are not image ids");

        let parsed = parse_query("~scan after:2024-02-29", SearchFilters::default());
        assert_eq!(parsed.text, "scan");
        assert!(parsed.visual_only);
        assert!(parsed.filters.date_from.is_some());
    }

    /// Semantic-only recall: the query word is absent from the image text but
    /// the stored vector says the image is relevant. No network is involved —
    /// the query vector is seeded into the cache directly.
    #[test]
    fn semantic_channel_adds_images_the_lexical_index_cannot_find() {
        let conn = db();
        let config = JinaConfig {
            api_key: "jina_test".into(),
            meaning_enabled: true,
            rerank_enabled: false,
            ..JinaConfig::default()
        };
        let cache = EmbeddingCache::new();

        // img2 ("Invoice total 1234 at cafe") is close to the query vector.
        let mut vector = vec![0.0f32; TEXT_DIMENSIONS];
        vector[0] = 1.0;
        upsert_embedding(
            &conn,
            "img2",
            EmbeddingKind::Text,
            &config.text_model,
            "h",
            &vector,
        )
        .unwrap();

        let text = "bill";
        let key = format!("Text|{}|{text}", config.text_model);
        cache.store_query_embedding(key, vector);

        let ctx = SemanticContext {
            config: &config,
            cache: &cache,
        };
        let page = search_with(&conn, &query(text), Some(&ctx)).unwrap();

        assert!(page.semantic, "semantic channel must report as used");
        assert!(!page.reranked);
        assert_eq!(page.results.len(), 1);
        assert_eq!(page.results[0].image_id, "img2");
        assert!(page.results[0].snippet.contains("Invoice"));
    }

    #[test]
    fn semantic_channel_respects_filters() {
        let conn = db();
        let config = JinaConfig {
            api_key: "jina_test".into(),
            meaning_enabled: true,
            rerank_enabled: false,
            ..JinaConfig::default()
        };
        let cache = EmbeddingCache::new();

        let mut vector = vec![0.0f32; TEXT_DIMENSIONS];
        vector[0] = 1.0;
        upsert_embedding(
            &conn,
            "img1",
            EmbeddingKind::Text,
            &config.text_model,
            "h",
            &vector,
        )
        .unwrap();
        cache.store_query_embedding(format!("Text|{}|bill", config.text_model), vector);

        let ctx = SemanticContext {
            config: &config,
            cache: &cache,
        };
        let mut q = query("bill");
        q.filters.folder = Some("Receipts".into());

        let page = search_with(&conn, &q, Some(&ctx)).unwrap();
        assert!(
            page.results.is_empty(),
            "img1 lives in Screenshots, so the folder filter must exclude it"
        );
    }

    #[test]
    fn semantic_channels_stay_off_without_a_key() {
        let conn = db();
        let config = JinaConfig {
            meaning_enabled: true,
            ..JinaConfig::default()
        };
        let cache = EmbeddingCache::new();
        let ctx = SemanticContext {
            config: &config,
            cache: &cache,
        };

        let page = search_with(&conn, &query("wifi"), Some(&ctx)).unwrap();
        assert!(!page.semantic);
        assert_eq!(page.results.len(), 2);
    }

    /// The injected on-device EmbeddingGemma vector powers the meaning
    /// channel with no Jina key configured: a photo whose OCR text lacks the
    /// query word is recalled because its local vector matches. No network
    /// is involved — the vector travels in `SearchQuery.query_embedding`.
    #[test]
    fn local_meaning_channel_works_without_a_cloud_key() {
        let conn = db();
        // img2 ("Invoice total 1234 at cafe") never says "wifi".
        let local_vector: Vec<f32> = {
            let mut v = vec![0.0f32; 4];
            v[0] = 1.0;
            v
        };
        crate::db::local_meaning::save_embedding(
            &conn,
            "img2",
            "embeddinggemma-2-text",
            &local_vector,
            "sha-img2",
        )
        .unwrap();

        let mut q = query("wifi");
        q.query_embedding = Some(
            local_vector
                .iter()
                .flat_map(|value| value.to_le_bytes())
                .collect(),
        );
        // No API key, meaning toggle irrelevant: the local vector itself
        // selects the channel.
        let config = JinaConfig::default();
        let cache = EmbeddingCache::new();
        let ctx = SemanticContext {
            config: &config,
            cache: &cache,
        };

        let page = search_with(&conn, &q, Some(&ctx)).unwrap();
        let ids: Vec<&str> = page
            .results
            .iter()
            .map(|result| result.image_id.as_str())
            .collect();
        assert!(
            ids.contains(&"img2"),
            "local meaning channel must recall img2, got {ids:?}"
        );
        assert!(ids.contains(&"img1"), "lexical recall still works");
        assert!(page.semantic, "the local channel counts as semantic");
        assert!(!page.reranked, "no key means no rerank");
    }

    /// A query embedding without any local rows behaves like an empty
    /// channel: lexical results survive and nothing crashes.
    #[test]
    fn local_meaning_channel_is_empty_without_index_rows() {
        let conn = db();
        let mut q = query("wifi");
        q.query_embedding = Some(vec![0u8, 0, 128, 63]); // 1.0f32, one dim
        let config = JinaConfig::default();
        let cache = EmbeddingCache::new();
        let ctx = SemanticContext {
            config: &config,
            cache: &cache,
        };
        let page = search_with(&conn, &q, Some(&ctx)).unwrap();
        assert_eq!(page.results.len(), 2, "lexical results unchanged");
    }

    fn tag(conn: &Connection, id: &str, name: &str) {
        conn.execute(
            "INSERT INTO tags (id, device_id, name) VALUES (?1, 'dev1', ?2)",
            rusqlite::params![id, name],
        )
        .unwrap();
    }

    fn tag_image_row(conn: &Connection, image_id: &str, tag_id: &str) {
        conn.execute(
            "INSERT INTO image_tags (image_id, tag_id) VALUES (?1, ?2)",
            rusqlite::params![image_id, tag_id],
        )
        .unwrap();
    }

    /// The tag filter narrows the lexical, filename and semantic-universe
    /// channels alike (OR semantics across selected tags, empty = off).
    #[test]
    fn tag_filter_narrows_lexical_filename_and_semantic_channels() {
        let conn = db();
        tag(&conn, "tag-wifi", "wifi");
        tag(&conn, "tag-receipt", "receipts");
        tag_image_row(&conn, "img1", "tag-wifi");

        // Lexical baseline: unfiltered "wifi" matches img1 and img3 (both
        // OCR texts contain it). The assertions below narrow that baseline.
        let page = search(&conn, &query("wifi")).unwrap();
        assert_eq!(page.results.len(), 2);
        let mut q = query("wifi");
        q.filters.tag_ids = Some(vec!["tag-receipt".into()]);
        assert!(
            search(&conn, &q).unwrap().results.is_empty(),
            "img1 is not tagged tag-receipt"
        );
        q.filters.tag_ids = Some(vec!["tag-wifi".into()]);
        assert_eq!(search(&conn, &q).unwrap().results.len(), 1);

        // Filename mode filters too: "wifi-password.png" matches by name,
        // but only while its tag is selected.
        let mut by_name = query_in("wifi", SearchMode::Filename);
        by_name.filters.tag_ids = Some(vec!["tag-receipt".into()]);
        assert!(search(&conn, &by_name).unwrap().results.is_empty());
        by_name.filters.tag_ids = Some(vec!["tag-wifi".into()]);
        assert_eq!(search(&conn, &by_name).unwrap().results.len(), 1);

        // Semantic universe (allowed_ids): img1 has a local meaning vector
        // that matches the query, but it sits outside the tag filter — the
        // channel must not surface it (lexical/filename are filtered too,
        // so an empty page proves allowed_ids applied the tag filter).
        // One-dim vector so it matches the 1-dim query below (dimension
        // mismatch is skipped by the cosine scan, as a different model's
        // vectors would be).
        crate::db::local_meaning::save_embedding(
            &conn,
            "img1",
            "embeddinggemma-2-text",
            &[1.0],
            "sha-img1",
        )
        .unwrap();
        let mut local = query("wifi");
        local.query_embedding = Some(vec![0u8, 0, 128, 63]);
        local.filters.tag_ids = Some(vec!["tag-receipt".into()]);
        let config = JinaConfig::default();
        let cache = EmbeddingCache::new();
        let ctx = SemanticContext {
            config: &config,
            cache: &cache,
        };
        let page = search_with(&conn, &local, Some(&ctx)).unwrap();
        assert!(
            page.results.is_empty(),
            "img1 matches lexically and semantically but sits outside the tag filter"
        );

        // Tagging img1 lets it back in (img3 stays filtered out).
        tag_image_row(&conn, "img1", "tag-receipt");
        let page = search_with(&conn, &local, Some(&ctx)).unwrap();
        assert_eq!(page.results.len(), 1);
        // An empty tag list disables the filter entirely: lexical "wifi"
        // matches img1+img3 again and the semantic img1 hit dedupes into it.
        local.filters.tag_ids = Some(Vec::new());
        let page = search_with(&conn, &local, Some(&ctx)).unwrap();
        assert_eq!(page.results.len(), 2);
        assert!(
            page.results.iter().any(|r| r.image_id == "img1"),
            "img1 returns once the tag filter is off"
        );
    }

    #[test]
    fn filename_mode_finds_photos_without_any_ocr_text() {
        let conn = db();
        conn.execute(
            "INSERT INTO images (
                id, device_id, file_hash, file_path, width, height,
                mime_type, file_size, created_at, modified_at, source, folder
             ) VALUES ('img_photo', 'dev1', 'hash_photo',
                       '/photos/Holiday/Beach_Sunset.jpg', 4000, 3000,
                       'image/jpeg', 5000, 1700000000000, 1700000000000,
                       'import', 'Holiday')",
            [],
        )
        .unwrap();

        let page = search(&conn, &query_in("beach sunset", SearchMode::Filename)).unwrap();
        assert_eq!(page.results.len(), 1);
        assert_eq!(page.results[0].image_id, "img_photo");
        assert!(!page.semantic, "filename mode must not use embeddings");

        // The OCR channel cannot see a photo that was never analysed.
        assert!(
            search(&conn, &query_in("beach sunset", SearchMode::Text))
                .unwrap()
                .results
                .is_empty()
        );
    }

    #[test]
    fn filename_mode_requires_every_token() {
        let conn = db();
        assert_eq!(
            search(&conn, &query_in("wifi", SearchMode::Filename))
                .unwrap()
                .results
                .len(),
            1
        );
        assert!(
            search(&conn, &query_in("wifi receipt", SearchMode::Filename))
                .unwrap()
                .results
                .is_empty()
        );
    }

    #[test]
    fn filename_mode_ignores_ocr_text_matches() {
        let conn = db();
        // img3 has "wifi" only inside its OCR text, not in its file name.
        let page = search(&conn, &query_in("wifi", SearchMode::Filename)).unwrap();
        assert_eq!(page.results.len(), 1);
        assert_eq!(page.results[0].image_id, "img1");
    }

    #[test]
    fn visual_mode_finds_photos_without_ocr() {
        let conn = db();
        conn.execute(
            "INSERT INTO images (
                id, device_id, file_hash, file_path, width, height,
                mime_type, file_size, created_at, modified_at, source, folder
             ) VALUES ('img_photo', 'dev1', 'hash_photo',
                       '/photos/Holiday/img_0001.jpg', 4000, 3000,
                       'image/jpeg', 5000, 1700000000000, 1700000000000,
                       'import', 'Holiday')",
            [],
        )
        .unwrap();

        let config = JinaConfig {
            api_key: "jina_test".into(),
            visual_enabled: true,
            meaning_enabled: false,
            rerank_enabled: false,
            ..JinaConfig::default()
        };
        let cache = EmbeddingCache::new();
        let mut vector = vec![0.0f32; IMAGE_DIMENSIONS];
        vector[0] = 1.0;
        upsert_embedding(
            &conn,
            "img_photo",
            EmbeddingKind::Image,
            &config.omni_model,
            "h",
            &vector,
        )
        .unwrap();
        cache.store_query_embedding(format!("Image|{}|sunset", config.omni_model), vector);

        let ctx = SemanticContext {
            config: &config,
            cache: &cache,
        };
        let page = search_with(&conn, &query_in("sunset", SearchMode::Visual), Some(&ctx)).unwrap();
        assert_eq!(page.results.len(), 1);
        assert_eq!(page.results[0].image_id, "img_photo");
        assert!(page.semantic, "the visual channel ran");
    }

    fn visual_ctx<'a>(cache: &'a EmbeddingCache, config: &'a JinaConfig) -> SemanticContext<'a> {
        SemanticContext { config, cache }
    }

    fn seed_image_vector(conn: &Connection, config: &JinaConfig, image_id: &str, axis: usize) {
        let mut vector = vec![0.0f32; IMAGE_DIMENSIONS];
        vector[axis] = 1.0;
        upsert_embedding(
            conn,
            image_id,
            EmbeddingKind::Image,
            &config.omni_model,
            "h",
            &vector,
        )
        .unwrap();
    }

    #[test]
    fn like_operator_ranks_by_source_embedding_and_excludes_source() {
        let conn = db();
        let config = JinaConfig {
            api_key: "jina_test".into(),
            visual_enabled: true,
            meaning_enabled: false,
            rerank_enabled: false,
            ..JinaConfig::default()
        };
        let cache = EmbeddingCache::new();
        seed_image_vector(&conn, &config, "img3", 0);
        seed_image_vector(&conn, &config, "img1", 0);
        // img2 is orthogonal: present in the table but not a look-alike.
        seed_image_vector(&conn, &config, "img2", 1);

        let ctx = visual_ctx(&cache, &config);
        let page = search_with(&conn, &query("like:img1"), Some(&ctx)).unwrap();
        let ids: Vec<&str> = page.results.iter().map(|r| r.image_id.as_str()).collect();
        assert!(ids.contains(&"img3"), "img3 shares img1's axis: {ids:?}");
        assert!(!ids.contains(&"img1"), "source must be excluded: {ids:?}");
        assert!(page.semantic, "visual channel ran for like:");
    }

    #[test]
    fn tilde_operator_suppresses_lexical_ranking() {
        let conn = db();
        let config = JinaConfig {
            api_key: "jina_test".into(),
            visual_enabled: true,
            meaning_enabled: false,
            rerank_enabled: false,
            ..JinaConfig::default()
        };
        let cache = EmbeddingCache::new();
        seed_image_vector(&conn, &config, "img3", 0);
        let mut query_vector = vec![0.0f32; IMAGE_DIMENSIONS];
        query_vector[0] = 1.0;
        cache.store_query_embedding(format!("Image|{}|invoice", config.omni_model), query_vector);

        let ctx = visual_ctx(&cache, &config);
        // "invoice" appears verbatim in img2's OCR text, but `~` is
        // visual-only: img2 must not surface through the text channels.
        let page = search_with(&conn, &query("~invoice"), Some(&ctx)).unwrap();
        let ids: Vec<&str> = page.results.iter().map(|r| r.image_id.as_str()).collect();
        assert_eq!(ids, vec!["img3"]);
    }

    #[test]
    fn text_mode_skips_filename_and_visual_channels() {
        let conn = db();
        conn.execute(
            "INSERT INTO images (
                id, device_id, file_hash, file_path, width, height,
                mime_type, file_size, created_at, modified_at, source, folder
             ) VALUES ('img_quokka', 'dev1', 'hash_quokka',
                       '/photos/Quokka.png', 100, 100, 'image/png', 1000,
                       1700000000000, 1700000000000, 'import', 'Notes')",
            [],
        )
        .unwrap();

        // "Quokka" only exists in the file name, so the text channel misses it.
        assert!(
            search(&conn, &query_in("quokka", SearchMode::Text))
                .unwrap()
                .results
                .is_empty()
        );
        assert_eq!(
            search(&conn, &query_in("quokka", SearchMode::Filename))
                .unwrap()
                .results[0]
                .image_id,
            "img_quokka"
        );
    }

    #[test]
    fn cursor_helper_matches_sql_ordering() {
        let cursor = SearchCursor {
            score: 0.5,
            created_at: 100,
            image_id: "m".into(),
        };
        assert!(is_after_cursor(0.4, 999, "z", &cursor));
        assert!(is_after_cursor(0.5, 99, "z", &cursor));
        assert!(is_after_cursor(0.5, 100, "a", &cursor));
        assert!(!is_after_cursor(0.5, 100, "z", &cursor));
        assert!(!is_after_cursor(0.6, 1, "a", &cursor));
    }
}
