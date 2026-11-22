//! Pure filename suggestion engine. No IO, no external date crates — all
//! date math is Howard Hinnant's `civil_from_days` (inverse of
//! `utils/exif.rs::days_from_civil`). Fully unit-tested below.

use std::collections::HashSet;

use super::{FilenameSuggestion, MAX_SUGGESTIONS};

/// Lowercase, replace any run of non `[a-z0-9]` with `-`, collapse dashes,
/// trim, cap at 48 chars, and fall back to `"image"` when empty.
pub fn sanitize_slug(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut last_dash = false;
    for ch in input.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            last_dash = false;
        } else if !out.is_empty() && !last_dash {
            out.push('-');
            last_dash = true;
        }
    }
    while out.ends_with('-') {
        out.pop();
    }
    if out.len() > 48 {
        out.truncate(48);
        while out.ends_with('-') {
            out.pop();
        }
    }
    if out.is_empty() {
        "image".to_string()
    } else {
        out
    }
}

/// Convert Unix epoch milliseconds to `(year, month, day, hour, minute, second)`.
///
/// Uses Howard Hinnant's `civil_from_days`; see
/// <https://howardhinnant.github.io/date_algorithms.html>.
pub fn epoch_ms_to_ymd_hms(ms: i64) -> (i64, u32, u32, u32, u32, u32) {
    let seconds = ms.div_euclid(1000) as i64;
    let days = seconds.div_euclid(86_400);
    let secs_of_day = seconds.rem_euclid(86_400);
    let (year, month, day) = civil_from_days(days);
    let hour = secs_of_day / 3_600;
    let minute = (secs_of_day % 3_600) / 60;
    let second = secs_of_day % 60;
    (
        year,
        month as u32,
        day as u32,
        hour as u32,
        minute as u32,
        second as u32,
    )
}

/// Days since 1970-01-01 → `(year, month, day)` (Howard Hinnant).
fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097; // [0, 146096]
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365; // [0, 399]
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); // [0, 365]
    let mp = (5 * doy + 2) / 153; // [0, 11]
    let d = doy - (153 * mp + 2) / 5 + 1; // [1, 31]
    let m = if mp < 10 { mp + 3 } else { mp - 9 }; // [1, 12]
    (if m <= 2 { y + 1 } else { y }, m, d)
}

/// Generate EXACTLY [`MAX_SUGGESTIONS`] distinct, sanitized filename suggestions.
///
/// Strategy:
/// 1. If `ocr_text` has a meaningful first line, slug it (reason includes the
///    source line).
/// 2. Slug the `file_stem`, stripping common screenshot noise.
/// 3. Date/source-based fallbacks (`screenshot-YYYY-MM-DD`, …).
pub fn generate_suggestions(
    source: &str,
    file_stem: &str,
    created_at_ms: i64,
    ocr_text: Option<&str>,
) -> Vec<FilenameSuggestion> {
    let (year, month, day, hour, minute, second) = epoch_ms_to_ymd_hms(created_at_ms);
    let date = format!("{year:04}-{month:02}-{day:02}");
    let datetime = format!("{year:04}-{month:02}-{day:02}-{hour:02}{minute:02}{second:02}");
    let src = if source.trim().is_empty() {
        "screenshot"
    } else {
        source.trim()
    };

    let candidates: Vec<(String, String, f64)> = {
        let mut out = Vec::with_capacity(5);
        if let Some(line) = ocr_text.and_then(first_meaningful_line) {
            let slug = sanitize_slug(&line);
            if is_meaningful_slug(&slug) {
                out.push((slug, format!("From image text: {line}"), 0.95));
            }
        }
        if let Some(stem_slug) = stem_slug(file_stem) {
            out.push((stem_slug, "From filename".into(), 0.75));
        }
        out.push((format!("{src}-{date}"), format!("Captured {date}"), 0.5));
        out.push((
            format!("{src}-{datetime}"),
            format!("Captured {date} at {hour:02}:{minute:02}:{second:02}"),
            0.4,
        ));
        out.push((
            format!("capture-{datetime}"),
            "Fallback capture name".into(),
            0.3,
        ));
        out
    };

    let mut seen = HashSet::new();
    let mut suggestions = Vec::with_capacity(MAX_SUGGESTIONS as usize);
    for (name, reason, score) in candidates {
        if name.is_empty() {
            continue;
        }
        let mut unique = name.clone();
        let mut counter = 2;
        while !seen.insert(unique.clone()) {
            unique = format!("{name}-{counter}");
            counter += 1;
        }
        suggestions.push(FilenameSuggestion {
            name: sanitize_slug(&unique),
            reason,
            score,
        });
        if suggestions.len() == MAX_SUGGESTIONS as usize {
            break;
        }
    }

    // Defensive padding (unreachable in practice: the three fallbacks always
    // produce three entries).
    while suggestions.len() < MAX_SUGGESTIONS as usize {
        let name = format!("capture-{datetime}-{}", suggestions.len() + 1);
        suggestions.push(FilenameSuggestion {
            name,
            reason: "Fallback capture name".into(),
            score: 0.2,
        });
    }
    suggestions
}

/// First non-empty line that slugs into something meaningful.
fn first_meaningful_line(text: &str) -> Option<String> {
    text.lines()
        .map(str::trim)
        .find(|line| !line.is_empty() && is_meaningful_slug(&sanitize_slug(line)))
        .map(str::to_string)
}

/// True when the slug is usable as a suggestion: at least 3 chars and not
/// purely digits.
fn is_meaningful_slug(slug: &str) -> bool {
    slug.len() >= 3 && slug.chars().any(|c| c.is_ascii_alphabetic())
}

/// Slug a filename stem after stripping common screenshot noise: noise words
/// (`screenshot`, `snipping tool`, `capture`, …) and pure-digit tokens (dates,
/// timestamps). Returns `None` when nothing meaningful remains.
fn stem_slug(stem: &str) -> Option<String> {
    const NOISE: &[&str] = &[
        "screenshot",
        "screen",
        "shot",
        "snipping",
        "snip",
        "tool",
        "capture",
        "win",
        "printscreen",
        "print",
        "windows",
        "imac",
        "ps",
    ];

    let tokens: Vec<String> = stem
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|t| !t.is_empty())
        .map(|t| t.to_ascii_lowercase())
        .filter(|t| !NOISE.contains(&t.as_str()) && !t.chars().all(|c| c.is_ascii_digit()))
        .collect();

    if tokens.is_empty() {
        return None;
    }
    let slug = sanitize_slug(&tokens.join("-"));
    if is_meaningful_slug(&slug) {
        Some(slug)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TS: i64 = 1_700_000_000_000; // 2023-11-14T22:13:20Z

    fn only_slug_chars(name: &str) -> bool {
        name.chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
    }

    #[test]
    fn returns_exactly_three_distinct_sanitized_names() {
        let suggestions =
            generate_suggestions("screenshot", "Screenshot 2026-11-20 123456", TS, None);
        assert_eq!(suggestions.len(), 3);
        let mut seen = HashSet::new();
        for s in &suggestions {
            assert!(only_slug_chars(&s.name), "unclean name: {}", s.name);
            assert!(!s.name.is_empty());
            assert!((0.0..=1.0).contains(&s.score));
            assert!(seen.insert(&s.name), "duplicate name: {}", s.name);
        }
    }

    #[test]
    fn empty_inputs_still_yield_three_valid_names() {
        let suggestions = generate_suggestions("", "", 0, None);
        assert_eq!(suggestions.len(), 3);
        for s in &suggestions {
            assert!(only_slug_chars(&s.name));
            assert!(!s.name.is_empty());
        }
    }

    #[test]
    fn ocr_text_influences_top_result() {
        let suggestions = generate_suggestions(
            "capture",
            "Screenshot 2026-11-20 123456",
            TS,
            Some("Wifi password hunter2\nsomething else"),
        );
        assert_eq!(suggestions[0].name, "wifi-password-hunter2");
        assert!(suggestions[0].reason.starts_with("From image text:"));
        assert_eq!(suggestions[0].score, 0.95);
    }

    #[test]
    fn screenshot_stem_is_stripped_and_date_fallback_used() {
        let suggestions =
            generate_suggestions("screenshot", "Screenshot 2026-11-20 123456", TS, None);
        assert_eq!(suggestions[0].name, "screenshot-2023-11-14");
    }

    #[test]
    fn meaningful_stem_survives_noise_stripping() {
        let suggestions = generate_suggestions("import", "receipt-2026-11-20", TS, None);
        assert_eq!(suggestions[0].name, "receipt");
    }

    #[test]
    fn sanitize_slug_rules() {
        assert_eq!(sanitize_slug("Hello World!! 2026"), "hello-world-2026");
        assert_eq!(sanitize_slug("---a--b---"), "a-b");
        assert_eq!(sanitize_slug("!!!"), "image");
        assert_eq!(sanitize_slug("  "), "image");
        let long = "x".repeat(100);
        assert_eq!(sanitize_slug(&long).len(), 48);
        assert_eq!(sanitize_slug("All Caps Name"), "all-caps-name");
    }

    #[test]
    fn epoch_ms_to_ymd_hms_matches_known_value() {
        assert_eq!(epoch_ms_to_ymd_hms(TS), (2023, 11, 14, 22, 13, 20));
        assert_eq!(epoch_ms_to_ymd_hms(0), (1970, 1, 1, 0, 0, 0));
        // 2024-01-01T00:00:00Z
        assert_eq!(
            epoch_ms_to_ymd_hms(1_704_067_200_000),
            (2024, 1, 1, 0, 0, 0)
        );
    }

    #[test]
    fn distinctification_appends_suffixes_when_colliding() {
        // OCR and stem produce the same slug; the second must be suffixed.
        let suggestions = generate_suggestions(
            "screenshot",
            "wifi-password-hunter2",
            TS,
            Some("Wifi password hunter2"),
        );
        assert_eq!(suggestions.len(), 3);
        let names: Vec<&str> = suggestions.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(names[0], "wifi-password-hunter2");
        assert!(
            names[1].starts_with("wifi-password-hunter2-"),
            "got {names:?}"
        );
        assert_ne!(names[0], names[1]);
        assert_ne!(names[1], names[2]);
    }
}
