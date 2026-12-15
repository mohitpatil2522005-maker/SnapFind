//! Platform OCR engines via `tauri-plugin-device-ai-apis`.
//!
//! Engine per platform (docs/design-plan.md "Technical Architecture"):
//! Windows → Windows OCR, macOS/iOS → Apple Vision, Android → ML Kit.
//! Linux has no plugin backend, so `recognize_with_tesseract` runs the
//! external `tesseract` binary (PATH or `$TESSERACT_PATH`) and parses its
//! TSV output; a missing binary fails jobs with a clear, retryable error.

use std::path::Path;
use std::process::Command;

use tauri_plugin_device_ai_apis::{BoundingBox, TextBlock, TextLine, TextRecognitionResult};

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

/// Hard pixel ceiling for the Tesseract path (docs/plan.md Workstream D):
/// beyond 50 MP a single OCR job can exhaust memory on low-end machines.
const TESSERACT_MAX_PIXELS: u64 = 50_000_000;

/// Map UI/OCR language codes to Tesseract language names (`en` → `eng`).
/// Unknown codes are skipped; an empty result falls back to English.
fn tesseract_languages(languages: &[String]) -> String {
    fn map(code: &str) -> Option<&'static str> {
        let primary = code
            .split(['-', '_'])
            .next()
            .unwrap_or(code)
            .to_ascii_lowercase();
        Some(match primary.as_str() {
            "en" => "eng",
            "hi" => "hin",
            "ar" => "ara",
            "ja" => "jpn",
            "ko" => "kor",
            "zh" => "chi_sim",
            "de" => "deu",
            "fr" => "fra",
            "es" => "spa",
            "it" => "ita",
            "pt" => "por",
            "ru" => "rus",
            _ => return None,
        })
    }
    let mut seen: Vec<&str> = Vec::new();
    for language in languages {
        if let Some(mapped) = map(language) {
            if !seen.contains(&mapped) {
                seen.push(mapped);
            }
        }
    }
    if seen.is_empty() {
        "eng".to_string()
    } else {
        seen.join("+")
    }
}

/// Parse `tesseract … tsv` output into normalized blocks. Word rows
/// (level 5) are grouped by (block, paragraph, line); every other row is
/// structural noise for our purposes. Pure function — unit-tested without
/// a tesseract binary present.
fn parse_tesseract_tsv(tsv: &str, width: u32, height: u32) -> Vec<TextBlock> {
    use std::collections::HashMap;

    if width == 0 || height == 0 {
        return Vec::new();
    }
    let norm = |px: f32, total: u32| px / total as f32;

    // (block, par, line) -> word texts in reading order, per block index.
    let mut block_order: Vec<(i64, i64, i64)> = Vec::new();
    let mut lines: HashMap<(i64, i64, i64), (Vec<String>, BoundingBox, Vec<f32>)> = HashMap::new();

    for line in tsv.lines() {
        let mut cols = line.splitn(12, '\t');
        let level = cols.next().and_then(|c| c.parse::<i64>().ok());
        if level != Some(5) {
            continue; // header + page/block/par/line rows
        }
        let fields: Vec<&str> = cols.collect();
        if fields.len() < 11 {
            continue;
        }
        let (Ok(block_no), Ok(par_no), Ok(line_no)) = (
            fields[1].parse::<i64>(),
            fields[2].parse::<i64>(),
            fields[3].parse::<i64>(),
        ) else {
            continue;
        };
        let text = fields[10].trim();
        if text.is_empty() {
            continue;
        }
        let parse_px = |s: &str| s.parse::<f32>().unwrap_or(0.0);
        let left = parse_px(fields[5]);
        let top = parse_px(fields[6]);
        let w = parse_px(fields[7]);
        let h = parse_px(fields[8]);
        let conf: Option<f32> = fields[9].parse::<f32>().ok().filter(|c| *c >= 0.0);
        let bbox = BoundingBox {
            x: norm(left, width),
            y: norm(top, height),
            width: norm(w, width),
            height: norm(h, height),
        };
        let key = (block_no, par_no, line_no);
        let entry = lines.entry(key).or_insert_with(|| {
            block_order.push(key);
            (Vec::new(), bbox, Vec::new())
        });
        // Union the line box as words accumulate.
        let (words, line_box, confs) = entry;
        let right = (line_box.x + line_box.width).max(bbox.x + bbox.width);
        let bottom = (line_box.y + line_box.height).max(bbox.y + bbox.height);
        line_box.x = line_box.x.min(bbox.x);
        line_box.y = line_box.y.min(bbox.y);
        line_box.width = right - line_box.x;
        line_box.height = bottom - line_box.y;
        words.push(text.to_string());
        if let Some(conf) = conf {
            confs.push(conf);
        }
    }

    let mean_conf = |confs: &[f32]| -> Option<f32> {
        if confs.is_empty() {
            None
        } else {
            Some((confs.iter().sum::<f32>() / confs.len() as f32).clamp(0.0, 100.0) / 100.0)
        }
    };

    // Group lines back into blocks, preserving first-seen order.
    let mut blocks: Vec<TextBlock> = Vec::new();
    let mut block_index: HashMap<i64, usize> = HashMap::new();
    for key in block_order {
        let (words, bbox, confs) = lines.remove(&key).expect("line queued above");
        let line = TextLine {
            text: words.join(" "),
            bounding_box: bbox,
        };
        let idx = *block_index.entry(key.0).or_insert_with(|| {
            blocks.push(TextBlock {
                text: String::new(),
                bounding_box: bbox,
                lines: Vec::new(),
                confidence: None,
            });
            blocks.len() - 1
        });
        let block = &mut blocks[idx];
        let right = (block.bounding_box.x + block.bounding_box.width).max(bbox.x + bbox.width);
        let bottom = (block.bounding_box.y + block.bounding_box.height).max(bbox.y + bbox.height);
        block.bounding_box.x = block.bounding_box.x.min(bbox.x);
        block.bounding_box.y = block.bounding_box.y.min(bbox.y);
        block.bounding_box.width = right - block.bounding_box.x;
        block.bounding_box.height = bottom - block.bounding_box.y;
        if !block.text.is_empty() {
            block.text.push('\n');
        }
        block.text.push_str(&line.text);
        block.lines.push(line);
        block.confidence = match (block.confidence, mean_conf(&confs)) {
            (Some(a), Some(b)) => Some((a + b) / 2.0),
            (Some(a), None) => Some(a),
            (None, b) => b,
        };
    }
    blocks
}

/// Linux OCR via the external `tesseract` binary (docs/plan.md Workstream D).
/// The device-AI plugin has no Linux backend, so without this every Linux
/// job failed. Decodes with the `image` crate (EXIF orientation applied,
/// 50 MP ceiling), writes a temp PNG, and parses TSV word boxes back into
/// normalized blocks. Missing binary is a clear, retryable error — it never
/// panics and never silently stores empty text as success.
pub fn recognize_with_tesseract(
    source: &str,
    languages: &[String],
) -> Result<TextRecognitionResult, String> {
    let path = Path::new(source);
    let reader = ::image::ImageReader::open(path)
        .map_err(|err| format!("could not open OCR source: {err}"))?
        .with_guessed_format()
        .map_err(|err| format!("could not open OCR source: {err}"))?;
    let img = reader
        .decode()
        .map_err(|err| format!("could not decode OCR source: {err}"))?;
    let img = crate::utils::exif::apply_orientation(img, crate::utils::exif::orientation(path));
    let (width, height) = (img.width(), img.height());
    if u64::from(width) * u64::from(height) > TESSERACT_MAX_PIXELS {
        return Err(format!(
            "image {width}x{height} exceeds the 50 MP OCR limit"
        ));
    }

    let temp = std::env::temp_dir().join(format!("snapfind-ocr-{}.png", uuid::Uuid::new_v4()));
    img.save(&temp)
        .map_err(|err| format!("could not stage OCR temp image: {err}"))?;
    let cleanup = |result: Result<TextRecognitionResult, String>| {
        let _ = std::fs::remove_file(&temp);
        result
    };

    let binary = std::env::var("TESSERACT_PATH").unwrap_or_else(|_| "tesseract".to_string());
    let run = |langs: &str| {
        Command::new(&binary)
            .args([
                temp.to_string_lossy().as_ref(),
                "stdout",
                "--psm",
                "1",
                "-l",
                langs,
                "tsv",
            ])
            .output()
    };

    let langs = tesseract_languages(languages);
    let output = match run(&langs) {
        Ok(out) if out.status.success() => out,
        Ok(out) => {
            let stderr = String::from_utf8_lossy(&out.stderr).to_string();
            if stderr.contains("Failed loading language") && langs != "eng" {
                // Requested traineddata is not installed; English usually is.
                match run("eng") {
                    Ok(retry) if retry.status.success() => retry,
                    _ => {
                        return cleanup(Err(format!(
                            "tesseract failed for languages {langs} (and eng fallback): {}",
                            stderr.trim()
                        )));
                    }
                }
            } else {
                return cleanup(Err(format!("tesseract failed: {}", stderr.trim())));
            }
        }
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            return cleanup(Err(format!(
                "tesseract binary not found (looked for {binary:?}); install tesseract-ocr \
                 or set TESSERACT_PATH — see docs/ocr.md Linux setup"
            )));
        }
        Err(err) => return cleanup(Err(format!("could not run tesseract: {err}"))),
    };

    let tsv = String::from_utf8_lossy(&output.stdout).to_string();
    let blocks = parse_tesseract_tsv(&tsv, width, height);
    cleanup(Ok(TextRecognitionResult {
        text: blocks
            .iter()
            .map(|b| b.text.as_str())
            .collect::<Vec<_>>()
            .join("\n"),
        blocks,
    }))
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

    #[test]
    fn tesseract_languages_map_and_dedupe() {
        assert_eq!(tesseract_languages(&["en".into()]), "eng");
        assert_eq!(
            tesseract_languages(&["en-US".into(), "hi".into(), "en".into()]),
            "eng+hin"
        );
        assert_eq!(tesseract_languages(&["xx".into()]), "eng");
        assert_eq!(tesseract_languages(&[]), "eng");
    }

    #[test]
    fn parse_tsv_groups_words_into_lines_and_blocks() {
        // level,page,block,par,line,word,left,top,width,height,conf,text
        let tsv = "\
level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n\
1\t1\t1\t0\t0\t0\t0\t0\t800\t600\t-1\t\n\
5\t1\t1\t1\t1\t1\t100\t50\t60\t20\t96.0\tWifi\n\
5\t1\t1\t1\t1\t2\t170\t50\t80\t20\t88.0\tpassword\n\
5\t1\t1\t1\t2\t1\t100\t90\t50\t20\t-1\thunter2\n\
5\t1\t2\t1\t1\t1\t100\t200\t70\t20\t92.0\tSecond\n\
5\t1\t2\t1\t1\t2\t180\t200\t60\t20\t92.0\tblock\n";
        let blocks = parse_tesseract_tsv(tsv, 800, 600);
        assert_eq!(blocks.len(), 2);
        assert_eq!(blocks[0].text, "Wifi password\nhunter2");
        assert_eq!(blocks[0].lines[0].text, "Wifi password");
        assert_eq!(blocks[1].text, "Second block");
        // Normalized union box of line 1: x=100/800, width=(250-100)/800.
        let bb = blocks[0].lines[0].bounding_box;
        assert!((bb.x - 0.125).abs() < 1e-6, "x={}", bb.x);
        assert!((bb.width - 0.1875).abs() < 1e-6, "width={}", bb.width);
        // Mean word confidence of line 1+2 averages into the block score.
        let conf = blocks[0].confidence.expect("confidence present");
        assert!(
            (conf - ((96.0 + 88.0) / 2.0 / 100.0)).abs() < 1e-6,
            "conf={conf}"
        );
    }

    #[test]
    fn parse_tsv_ignores_non_word_rows_and_empty_output() {
        assert!(parse_tesseract_tsv("", 800, 600).is_empty());
        assert!(
            parse_tesseract_tsv(
                "level\tpage_num\n1\t1\t0\t0\t0\t0\t0\t0\t9\t9\t-1\t\n",
                800,
                600
            )
            .is_empty()
        );
        assert!(parse_tesseract_tsv("5\t1\t1\t1\t1\t1\t0\t0\t9\t9\t90.0\tword\n", 0, 0).is_empty());
    }
}
