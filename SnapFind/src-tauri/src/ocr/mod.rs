//! OCR pipeline. Platform engines are reached through
//! `tauri-plugin-device-ai-apis` (Windows OCR, Apple Vision, ML Kit); results
//! are normalized into the `ocr_results` schema (docs/database-plan.md).

pub mod cloud;
pub mod on_device;
pub mod orchestrator;

use std::sync::atomic::{AtomicBool, AtomicUsize};

use crate::db::models::{OcrBlock, OcrRecord};
use crate::db::queries::now_ms;

/// Shared OCR worker control, managed as Tauri state.
pub struct OcrControl {
    pub paused: AtomicBool,
    pub running: AtomicBool,
    /// Worker threads in the current session; the last one to finish
    /// clears `running` and emits the queue-drained event.
    pub active_workers: AtomicUsize,
}

impl OcrControl {
    pub fn new() -> Self {
        Self {
            paused: AtomicBool::new(false),
            running: AtomicBool::new(false),
            active_workers: AtomicUsize::new(0),
        }
    }
}

impl Default for OcrControl {
    fn default() -> Self {
        Self::new()
    }
}

/// Summary statistics computed from normalized blocks.
#[derive(Debug, Clone, Copy, Default)]
pub struct OcrStats {
    pub confidence_avg: f64,
    pub confidence_min: f64,
    pub word_count: i64,
    pub line_count: i64,
    pub is_handwriting: bool,
    pub is_structured: bool,
}

/// Compute aggregate stats for a set of blocks + full text.
///
/// `is_structured` is a lightweight heuristic (receipts/tables/forms): at
/// least three lines each carrying two or more numeric runs.
pub fn compute_stats(full_text: &str, blocks: &[OcrBlock]) -> OcrStats {
    let count = blocks.len();
    let (confidence_avg, confidence_min) = if count == 0 {
        (1.0, 1.0)
    } else {
        let sum: f64 = blocks.iter().map(|b| b.confidence).sum();
        let min = blocks
            .iter()
            .map(|b| b.confidence)
            .fold(f64::INFINITY, f64::min);
        (sum / count as f64, min)
    };
    let word_count = full_text.split_whitespace().count() as i64;
    let line_count = full_text.lines().filter(|l| !l.trim().is_empty()).count() as i64;
    let numeric_lines = full_text
        .lines()
        .filter(|line| count_numeric_runs(line) >= 2)
        .count();
    OcrStats {
        confidence_avg,
        confidence_min,
        word_count,
        line_count,
        is_handwriting: false, // engines do not report handwriting yet (Plus tier)
        is_structured: numeric_lines >= 3,
    }
}

/// Count runs of consecutive digits (optionally with one decimal separator).
fn count_numeric_runs(line: &str) -> usize {
    let mut runs = 0;
    let mut in_run = false;
    for c in line.chars() {
        if c.is_ascii_digit() {
            if !in_run {
                runs += 1;
                in_run = true;
            }
        } else {
            in_run = false;
        }
    }
    runs
}

/// Assemble a full `OcrRecord` from normalized blocks.
pub fn build_record(
    image_id: &str,
    engine: &str,
    full_text: String,
    blocks: Vec<OcrBlock>,
    languages: Vec<String>,
    processing_time_ms: i64,
    error: Option<String>,
) -> OcrRecord {
    let stats = compute_stats(&full_text, &blocks);
    OcrRecord {
        image_id: image_id.to_string(),
        engine: engine.to_string(),
        engine_version: None,
        full_text,
        blocks,
        languages,
        processed_at: now_ms(),
        processing_time_ms,
        confidence_avg: stats.confidence_avg,
        confidence_min: stats.confidence_min,
        word_count: stats.word_count,
        line_count: stats.line_count,
        is_handwriting: stats.is_handwriting,
        is_structured: stats.is_structured,
        error,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn block(text: &str, confidence: f64) -> OcrBlock {
        OcrBlock {
            text: text.into(),
            bbox: [0.0, 0.0, 1.0, 0.1],
            confidence,
            language: Some("en".into()),
            reading_order: 0,
        }
    }

    #[test]
    fn stats_average_and_min_confidence() {
        let blocks = vec![block("a", 0.8), block("b", 0.6)];
        let stats = compute_stats("a b", &blocks);
        assert!((stats.confidence_avg - 0.7).abs() < 1e-9);
        assert!((stats.confidence_min - 0.6).abs() < 1e-9);
        assert_eq!(stats.word_count, 2);
        assert_eq!(stats.line_count, 1);
    }

    #[test]
    fn empty_blocks_default_confidence() {
        let stats = compute_stats("", &[]);
        assert_eq!(stats.confidence_avg, 1.0);
        assert_eq!(stats.word_count, 0);
    }

    #[test]
    fn structured_heuristic_detects_tabular_lines() {
        let receipt = "Item A 2 x 100\nItem B 1 x 50\nTotal 250 00";
        let blocks = vec![block(receipt, 0.9)];
        assert!(compute_stats(receipt, &blocks).is_structured);

        let prose = "Hello world\nThis is a plain note about stuff";
        assert!(!compute_stats(prose, &blocks).is_structured);
    }
}
