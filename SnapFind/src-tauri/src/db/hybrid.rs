//! Hybrid ranking: merges the lexical FTS channel with the semantic and
//! visual channels (RRF), then optionally lets the Jina reranker order the top
//! window.
//!
//! Everything in this module is pure so it can be tested without a database or
//! network. `db/search.rs` does the I/O and calls these functions.

use std::collections::HashMap;

use crate::jina::vector::rrf;

/// Relative weight of the visual channel (image embeddings are noisier than
/// OCR text for document-style screenshots).
pub const VISUAL_WEIGHT: f64 = 0.8;

/// File-name matches are precise user intent ("IMG_2043"), so they outrank the
/// fuzzy text channels slightly.
pub const FILENAME_WEIGHT: f64 = 1.2;

/// Fused score of the reranked window stays in `[RERANK_FLOOR, 1.0]`; every
/// other candidate stays below `RERANK_CEILING`, so the reranker can reorder
/// the top window but never drags an unrelated image to the top.
pub const RERANK_FLOOR: f64 = 0.55;
pub const RERANK_SPAN: f64 = 0.45;
pub const REST_CEILING: f64 = 0.5;

#[derive(Debug, Clone, PartialEq)]
pub struct FusedCandidate {
    pub image_id: String,
    pub fused: f64,
    /// 1-based positions, for debugging/tests.
    pub lexical_rank: Option<usize>,
    pub text_rank: Option<usize>,
    pub visual_rank: Option<usize>,
    pub filename_rank: Option<usize>,
}

/// One channel's ranked ids, best first.
#[derive(Debug, Clone, Default)]
pub struct ChannelRanks {
    pub lexical: Vec<String>,
    pub text: Vec<String>,
    pub visual: Vec<String>,
    /// Images whose file name/path matched the query tokens.
    pub filename: Vec<String>,
}

impl ChannelRanks {
    pub fn is_empty(&self) -> bool {
        self.lexical.is_empty()
            && self.text.is_empty()
            && self.visual.is_empty()
            && self.filename.is_empty()
    }
}

/// Reciprocal rank fusion over the four channels. Result is sorted by score
/// (desc), with the id as a deterministic tie-breaker.
pub fn fuse(ranks: &ChannelRanks) -> Vec<FusedCandidate> {
    let mut merged: HashMap<String, FusedCandidate> = HashMap::new();

    let channels: [(Channel, &[String], f64); 4] = [
        (Channel::Lexical, &ranks.lexical, 1.0),
        (Channel::Text, &ranks.text, 1.0),
        (Channel::Visual, &ranks.visual, VISUAL_WEIGHT),
        (Channel::Filename, &ranks.filename, FILENAME_WEIGHT),
    ];

    for (channel, ids, weight) in channels {
        for (index, id) in ids.iter().enumerate() {
            let entry = merged.entry(id.clone()).or_insert_with(|| FusedCandidate {
                image_id: id.clone(),
                fused: 0.0,
                lexical_rank: None,
                text_rank: None,
                visual_rank: None,
                filename_rank: None,
            });
            entry.fused += rrf(index + 1) * weight;
            match channel {
                Channel::Lexical => entry.lexical_rank = Some(index + 1),
                Channel::Text => entry.text_rank = Some(index + 1),
                Channel::Visual => entry.visual_rank = Some(index + 1),
                Channel::Filename => entry.filename_rank = Some(index + 1),
            }
        }
    }

    let mut out: Vec<FusedCandidate> = merged.into_values().collect();
    out.sort_by(|a, b| {
        b.fused
            .partial_cmp(&a.fused)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then_with(|| a.image_id.cmp(&b.image_id))
    });
    out
}

#[derive(Clone, Copy)]
enum Channel {
    Lexical,
    Text,
    Visual,
    Filename,
}

/// Apply reranker output to the fused list.
///
/// `hits` are `(candidate_index, relevance_score)` as returned by the API.
/// The reranked window is ranked by score and placed above the rest; the
/// remaining candidates keep their fused order. Ties are stable.
pub fn apply_rerank(fused: &[FusedCandidate], hits: &[(usize, f32)]) -> Vec<(String, f64)> {
    if fused.is_empty() {
        return Vec::new();
    }
    let max_fused = fused.first().map(|c| c.fused).unwrap_or(0.0);

    if hits.is_empty() {
        return fused
            .iter()
            .map(|candidate| {
                let normalized = if max_fused > 0.0 {
                    candidate.fused / max_fused
                } else {
                    0.0
                };
                (candidate.image_id.clone(), REST_CEILING * normalized)
            })
            .collect();
    }

    let mut rerank_scores: HashMap<usize, f32> = HashMap::new();
    let (mut min, mut max) = (f32::MAX, f32::MIN);
    for (index, score) in hits {
        if *index >= fused.len() {
            continue;
        }
        rerank_scores.insert(*index, *score);
        min = min.min(*score);
        max = max.max(*score);
    }
    if rerank_scores.is_empty() {
        return apply_rerank(fused, &[]);
    }

    let mut ranked: Vec<(usize, f64)> = Vec::with_capacity(fused.len());
    let mut rest: Vec<(usize, f64)> = Vec::new();

    for (index, candidate) in fused.iter().enumerate() {
        if let Some(score) = rerank_scores.get(&index) {
            let normalized = if (max - min).abs() < f32::EPSILON {
                1.0
            } else {
                f64::from((score - min) / (max - min))
            };
            ranked.push((index, RERANK_FLOOR + RERANK_SPAN * normalized));
        } else {
            let normalized = if max_fused > 0.0 {
                candidate.fused / max_fused
            } else {
                0.0
            };
            rest.push((index, REST_CEILING * normalized));
        }
    }

    // Highest rerank score first; `ranked` was built in fused order, so a
    // stable sort keeps fused order for equal scores.
    ranked.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

    ranked
        .into_iter()
        .chain(rest)
        .map(|(index, score)| (fused[index].image_id.clone(), score))
        .collect()
}

/// Build a `<mark>`-highlighted snippet locally for semantic-only hits, which
/// have no FTS5 snippet.
pub fn best_snippet(full_text: &str, terms: &[String], width: usize) -> String {
    let text = full_text.trim();
    if text.is_empty() {
        return String::new();
    }
    let lower = text.to_lowercase();

    let mut hit: Option<(usize, usize)> = None;
    for term in terms {
        let term = term.trim().to_lowercase();
        if term.is_empty() {
            continue;
        }
        if let Some(byte_pos) = lower.find(&term) {
            // Convert the byte offset in `lower` to a char offset in `text`.
            // ASCII-ish OCR text keeps both equal; non-ASCII is handled below.
            let char_start = lower[..byte_pos].chars().count();
            let char_len = term.chars().count();
            let better = match hit {
                Some((current, _)) => char_start < current,
                None => true,
            };
            if better {
                hit = Some((char_start, char_len));
            }
        }
    }

    let chars: Vec<char> = text.chars().collect();
    let (start, len) = hit.unwrap_or((0, 0));
    let window_start = start.saturating_sub(width / 3);
    let window_end = (start + len + width).min(chars.len());
    let prefix = if window_start > 0 { "…" } else { "" };
    let suffix = if window_end < chars.len() { "…" } else { "" };

    let before: String = chars[window_start..start].iter().collect();
    let marked: String = chars[start..(start + len).min(chars.len())]
        .iter()
        .collect();
    let after: String = chars[(start + len).min(chars.len())..window_end]
        .iter()
        .collect();

    if marked.is_empty() {
        format!("{prefix}{before}{after}{suffix}")
    } else {
        format!("{prefix}{before}<mark>{marked}</mark>{after}{suffix}")
    }
}

/// Extract lowercase alphanumeric terms from the parsed query, for local
/// snippet highlighting.
pub fn query_terms(search_text: &str) -> Vec<String> {
    search_text
        .split(|c: char| !c.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(|word| word.to_lowercase())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ranks(lexical: &[&str], text: &[&str], visual: &[&str]) -> ChannelRanks {
        ChannelRanks {
            lexical: lexical.iter().map(|s| s.to_string()).collect(),
            text: text.iter().map(|s| s.to_string()).collect(),
            visual: visual.iter().map(|s| s.to_string()).collect(),
            filename: Vec::new(),
        }
    }

    #[test]
    fn fuse_prefers_images_ranked_by_several_channels() {
        let fused = fuse(&ranks(&["a", "b", "c"], &["b", "a", "d"], &["b"]));
        assert_eq!(fused[0].image_id, "b");
        assert_eq!(fused[0].lexical_rank, Some(2));
        assert_eq!(fused[0].text_rank, Some(1));
        assert_eq!(fused[0].visual_rank, Some(1));
        assert!(fused.len() == 4);
        assert!(fused[0].fused > fused[1].fused);
    }

    #[test]
    fn filename_matches_outrank_text_only_matches() {
        let ranks = ChannelRanks {
            lexical: vec!["text-only".into()],
            text: Vec::new(),
            visual: Vec::new(),
            filename: vec!["named".into()],
        };
        let fused = fuse(&ranks);
        assert_eq!(fused[0].image_id, "named");
        assert_eq!(fused[0].filename_rank, Some(1));
        assert_eq!(fused[1].lexical_rank, Some(1));
    }

    #[test]
    fn fuse_is_deterministic_for_equal_scores() {
        let first = fuse(&ranks(&["x"], &["y"], &[]));
        let second = fuse(&ranks(&["x"], &["y"], &[]));
        assert_eq!(first[0].image_id, "x");
        assert_eq!(first[1].image_id, "y");
        assert_eq!(
            first.iter().map(|c| &c.image_id).collect::<Vec<_>>(),
            second.iter().map(|c| &c.image_id).collect::<Vec<_>>()
        );
    }

    #[test]
    fn visual_channel_weighs_less_than_text() {
        let fused = fuse(&ranks(&[], &["t"], &["v"]));
        assert_eq!(fused[0].image_id, "t");
    }

    #[test]
    fn rerank_reorders_only_the_window_and_keeps_rest_below() {
        let fused = fuse(&ranks(&["a", "b", "c", "d"], &[], &[]));
        // Reranker flips the first three candidates.
        let scored = apply_rerank(&fused, &[(2, 0.9), (1, 0.4), (0, -0.2)]);
        assert_eq!(
            scored.iter().map(|(id, _)| id.as_str()).collect::<Vec<_>>(),
            vec!["c", "b", "a", "d"]
        );
        let last = scored.last().unwrap().1;
        assert!(last < RERANK_FLOOR, "non-reranked candidate stays below");
        assert!(scored[0].1 >= RERANK_FLOOR && scored[0].1 <= 1.0);
    }

    #[test]
    fn rerank_without_hits_keeps_fused_order() {
        let fused = fuse(&ranks(&["a", "b"], &["c"], &[]));
        let expected: Vec<&str> = fused.iter().map(|c| c.image_id.as_str()).collect();
        let scored = apply_rerank(&fused, &[]);
        assert_eq!(
            scored.iter().map(|(id, _)| id.as_str()).collect::<Vec<_>>(),
            expected
        );
        assert!(scored[0].1 <= REST_CEILING);
    }

    #[test]
    fn equal_rerank_scores_keep_fused_order() {
        let fused = fuse(&ranks(&["a", "b", "c"], &[], &[]));
        let scored = apply_rerank(&fused, &[(0, 0.5), (1, 0.5), (2, 0.5)]);
        assert_eq!(
            scored.iter().map(|(id, _)| id.as_str()).collect::<Vec<_>>(),
            vec!["a", "b", "c"]
        );
    }

    #[test]
    fn best_snippet_marks_the_first_term() {
        let snippet = best_snippet("Invoice total 1234 at cafe", &["invoice".to_string()], 40);
        assert!(snippet.contains("<mark>Invoice</mark>"));
    }

    #[test]
    fn best_snippet_handles_missing_terms_and_empty_text() {
        assert_eq!(best_snippet("", &["x".into()], 40), "");
        let snippet = best_snippet("plain text", &["absent".into()], 40);
        assert_eq!(snippet, "plain text");
        assert!(!snippet.contains("<mark>"));
    }

    #[test]
    fn best_snippet_is_unicode_safe() {
        let snippet = best_snippet("वाईफाई पासवर्ड यहाँ है", &["पासवर्ड".into()], 20);
        assert!(snippet.contains("<mark>पासवर्ड</mark>"));
    }

    #[test]
    fn query_terms_lowercase_and_split() {
        assert_eq!(
            query_terms("WiFi \"password\" 123"),
            vec!["wifi", "password", "123"]
        );
        assert!(query_terms("   ").is_empty());
    }
}
