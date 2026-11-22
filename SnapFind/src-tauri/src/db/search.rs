use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, named_params};

use super::search_models::{
    FolderInfo, SearchCursor, SearchError, SearchPage, SearchQuery, SearchResult,
};

/// Tauri-managed state for the search commands. The integrator should register
/// this in `lib.rs` setup with `.manage(SearchState { db: Mutex::new(conn) })`.
pub struct SearchState {
    pub db: Mutex<Connection>,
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

/// Parse the desktop search language without allowing filter syntax to leak
/// into FTS. Unsupported visual/semantic operators intentionally fall back to
/// lexical search until an optional local model provider is available.
pub fn parse_query(
    input: &str,
    mut filters: super::search_models::SearchFilters,
) -> (String, super::search_models::SearchFilters) {
    let mut text = Vec::new();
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
            let value = raw[5..].trim_matches('"').trim();
            if !value.is_empty() {
                text.push(value.to_string());
            }
        } else if raw.starts_with('~') && raw.len() > 1 {
            text.push(raw[1..].to_string());
        } else {
            text.push(raw.to_string());
        }
    }
    (text.join(" "), filters)
}

fn parse_date(value: &str, end_of_day: bool) -> Option<i64> {
    let mut parts = value.split('-').map(|p| p.parse::<i64>().ok());
    let (year, month, day) = (parts.next()??, parts.next()??, parts.next()??);
    if parts.next().is_some() {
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
    if !(1..=max_day).contains(&day) {
        return None;
    }
    let days = days_from_civil(year, month, day)?;
    Some((days * 86_400_000) + if end_of_day { 86_399_999 } else { 0 })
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

/// Search OCR text with FTS5 ranking, optional filters, snippets and
/// cursor-based pagination.
pub fn search(conn: &Connection, query: &SearchQuery) -> Result<SearchPage, SearchError> {
    let (search_text, parsed_filters) = parse_query(&query.text, query.filters.clone());
    let parts = match_parts(&search_text);
    if parts.is_empty() {
        return Ok(SearchPage {
            results: Vec::new(),
            next_cursor: None,
            query: String::new(),
        });
    }

    let match_query = parts.join(" AND ");
    let phrase = exact_phrase(&search_text);
    let term_count = parts.len() as i64;
    let recent_cutoff = now_ms() - RECENT_WINDOW_MS;
    let limit = query.limit.clamp(1, 200);
    // Fetch one extra row so we know whether another page exists.
    let fetch_limit = limit + 1;
    let cursor = query.cursor.as_ref();

    let sql = r#"
        WITH matched AS (
            SELECT
                f.rowid AS fts_rowid,
                f.image_id AS image_id,
                snippet(image_search, 1, '<mark>', '</mark>', '…', 24) AS snippet,
                bm25(image_search, 0.0, 1.0) AS relevance
            FROM image_search AS f
            WHERE f.full_text MATCH :match_query
        ),
        ranked AS (
            SELECT
                m.image_id AS image_id,
                i.file_path AS file_path,
                i.thumbnail_path AS thumbnail_path,
                i.folder AS folder,
                i.source AS source,
                i.created_at AS created_at,
                o.engine AS engine,
                o.confidence_avg AS confidence,
                o.full_text AS full_text,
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
        )
        SELECT
            image_id, file_path, thumbnail_path, folder, source, created_at,
            engine, confidence, score, snippet, full_text
        FROM ranked
        WHERE :cursor_score IS NULL
           OR score < :cursor_score
           OR (score = :cursor_score AND created_at < :cursor_created_at)
           OR (score = :cursor_score AND created_at = :cursor_created_at
               AND image_id < :cursor_image_id)
        ORDER BY score DESC, created_at DESC, image_id DESC
        LIMIT :fetch_limit
        "#;

    let mut stmt = conn.prepare(sql)?;
    let rows = stmt.query_map(
        named_params! {
            ":match_query": match_query.as_str(),
            ":phrase": phrase.as_deref(),
            ":term_count": term_count,
            ":recent_cutoff": recent_cutoff,
            ":date_from": parsed_filters.date_from,
            ":date_to": parsed_filters.date_to,
            ":folder": parsed_filters.folder.as_deref(),
            ":confidence_min": parsed_filters.confidence_min,
            ":source": parsed_filters.source.as_deref(),
            ":cursor_score": cursor.map(|c| c.score),
            ":cursor_created_at": cursor.map(|c| c.created_at),
            ":cursor_image_id": cursor.map(|c| c.image_id.as_str()),
            ":fetch_limit": fetch_limit,
        },
        |row| {
            Ok(SearchResult {
                image_id: row.get("image_id")?,
                file_path: row.get("file_path")?,
                thumbnail_path: row.get("thumbnail_path")?,
                folder: row.get("folder")?,
                source: row.get("source")?,
                created_at: row.get("created_at")?,
                engine: row.get("engine")?,
                confidence: row.get("confidence")?,
                score: row.get("score")?,
                snippet: row.get::<_, Option<String>>("snippet")?.unwrap_or_default(),
                full_text: row.get("full_text")?,
            })
        },
    )?;

    let mut results = Vec::new();
    for row in rows {
        results.push(row?);
    }

    let has_more = results.len() as i64 > limit;
    if has_more {
        results.truncate(limit as usize);
    }
    let next_cursor = if has_more {
        results.last().map(|r| SearchCursor {
            score: r.score,
            created_at: r.created_at,
            image_id: r.image_id.clone(),
        })
    } else {
        None
    };

    Ok(SearchPage {
        results,
        next_cursor,
        query: match_query,
    })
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
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::search_models::SearchFilters;
    use crate::db::{configure, migrations::migrate};

    fn query(text: &str) -> SearchQuery {
        SearchQuery {
            text: text.to_string(),
            filters: SearchFilters::default(),
            limit: 50,
            cursor: None,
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
    fn parser_extracts_desktop_filters_and_keeps_lexical_fallback() {
        let (text, filters) = parse_query(
            "invoice in:Receipts after:2024-01-02 before:2024-01-03 ~scan",
            SearchFilters::default(),
        );
        assert_eq!(text, "invoice scan");
        assert_eq!(filters.folder.as_deref(), Some("Receipts"));
        assert!(filters.date_from.is_some());
        assert!(filters.date_to.unwrap() > filters.date_from.unwrap());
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
        // No phrase was quoted, so the +50 bonus must not be applied.
        assert!(page.results[0].score < 60.0);
    }

    #[test]
    fn recent_images_get_recency_boost() {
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
        assert!(page.results[0].score - page.results[1].score >= 9.9);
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
    fn parser_handles_quoted_filters_and_malformed_dates() {
        let (text, filters) = parse_query(
            r#"invoice in:"Tax Receipts" after:2024-02-30 before:2024-13-01 like:"total amount""#,
            SearchFilters::default(),
        );
        assert_eq!(text, "invoice total amount");
        assert_eq!(filters.folder.as_deref(), Some("Tax Receipts"));
        assert!(filters.date_from.is_none());
        assert!(filters.date_to.is_none());

        let (text, filters) = parse_query("~scan after:2024-02-29", SearchFilters::default());
        assert_eq!(text, "scan");
        assert!(filters.date_from.is_some());
    }
}
