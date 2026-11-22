//! Platform OCR engines via `tauri-plugin-device-ai-apis`.
//!
//! Engine per platform (docs/design-plan.md "Technical Architecture"):
//! Windows → Windows OCR, macOS/iOS → Apple Vision, Android → ML Kit.
//! Linux has no plugin backend yet; jobs fail with a clear error and remain
//! retryable (Tesseract integration is a follow-up — docs/implementation-plan.md
//! Week 2).

use tauri_plugin_device_ai_apis::{BoundingBox, TextRecognitionResult};

use crate::db::models::OcrBlock;

/// Name recorded in `ocr_results.engine` for the current platform.
pub fn platform_engine() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows_ocr"
    } else if cfg!(any(target_os = "macos", target_os = "ios")) {
        "apple_vision"
    } else if cfg!(target_os = "android") {
        "ml_kit"
    } else {
        "tesseract"
    }
}

/// Normalize plugin output into schema blocks.
///
/// Bounding boxes are already normalized 0.0–1.0 by the plugin and map to
/// `[x, y, w, h]`. Engines that do not report per-block confidence are
/// treated as fully confident (1.0).
pub fn normalize_result(result: &TextRecognitionResult) -> (String, Vec<OcrBlock>) {
    let full_text = if result.text.trim().is_empty() {
        result
            .blocks
            .iter()
            .map(|b| b.text.as_str())
            .collect::<Vec<_>>()
            .join("\n")
    } else {
        result.text.clone()
    };
    let blocks = result
        .blocks
        .iter()
        .enumerate()
        .map(|(order, b)| OcrBlock {
            text: b.text.clone(),
            bbox: bbox_to_array(b.bounding_box),
            confidence: b.confidence.unwrap_or(1.0).clamp(0.0, 1.0) as f64,
            language: None,
            reading_order: order as u32,
        })
        .collect();
    (full_text, blocks)
}

fn bbox_to_array(b: BoundingBox) -> [f64; 4] {
    [b.x as f64, b.y as f64, b.width as f64, b.height as f64]
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri_plugin_device_ai_apis::{TextBlock, TextLine};

    fn sample_result() -> TextRecognitionResult {
        TextRecognitionResult {
            text: String::new(), // engine returned only blocks
            blocks: vec![
                TextBlock {
                    text: "Wifi password".into(),
                    bounding_box: BoundingBox {
                        x: 0.1,
                        y: 0.2,
                        width: 0.5,
                        height: 0.1,
                    },
                    lines: vec![TextLine {
                        text: "Wifi password".into(),
                        bounding_box: BoundingBox {
                            x: 0.1,
                            y: 0.2,
                            width: 0.5,
                            height: 0.1,
                        },
                    }],
                    confidence: Some(0.9),
                },
                TextBlock {
                    text: "hunter2".into(),
                    bounding_box: BoundingBox {
                        x: 0.1,
                        y: 0.3,
                        width: 0.3,
                        height: 0.1,
                    },
                    lines: vec![],
                    confidence: None, // engine omits confidence
                },
            ],
        }
    }

    #[test]
    fn normalize_falls_back_to_block_join_for_full_text() {
        let (full_text, blocks) = normalize_result(&sample_result());
        assert_eq!(full_text, "Wifi password\nhunter2");
        assert_eq!(blocks.len(), 2);
    }

    #[test]
    fn normalize_maps_bbox_and_confidence() {
        let (_, blocks) = normalize_result(&sample_result());
        let bbox = blocks[0].bbox;
        let expected_bbox = [0.1, 0.2, 0.5, 0.1];
        for (got, expected) in bbox.iter().zip(expected_bbox.iter()) {
            assert!(
                (got - expected).abs() < 1e-6,
                "got {got}, expected {expected}"
            );
        }
        assert!((blocks[0].confidence - 0.9).abs() < 1e-6);
        assert_eq!(
            blocks[1].confidence, 1.0,
            "missing confidence defaults to 1.0"
        );
        assert_eq!(blocks[1].reading_order, 1);
    }
}
