//! Cloud OCR fallback — opt-in and off by default (docs/security-plan.md,
//! docs/ocr.md).
//!
//! The app never talks to Azure directly and ships no credentials. The user
//! points `cloud_ocr_endpoint` at their own Supabase Edge Function, which
//! holds the Azure key in Vault/secrets and calls the Azure AI Vision Read
//! API. Wire contract:
//!
//! ```text
//! POST {cloud_ocr_endpoint}
//!   {"image_base64": "<base64 image bytes>", "languages": ["en"]}
//! → 200 {"text": "...",
//!        "blocks": [{"text": "...", "bbox": [x, y, w, h], "confidence": 0.9}]}
//! ```
//!
//! `bbox` values are normalized 0.0-1.0 like every other engine's output.
//! The orchestrator only calls this after the local engine has failed, only
//! when `cloud_ocr_enabled` is `true` and an endpoint is configured, and a
//! cloud failure surfaces the original local error (the job stays retryable
//! with the local reason). Images are capped at 20 MB per request.

use std::path::Path;
use std::time::Duration;

use base64::Engine as _;
use rusqlite::Connection;
use tauri_plugin_device_ai_apis::{BoundingBox, TextBlock, TextLine, TextRecognitionResult};

use crate::db::queries::get_setting;

/// Marker for the cloud engine name stored in `ocr_results.engine`.
pub const CLOUD_ENGINE: &str = "azure_read";

/// Settings key: master switch for the cloud fallback (`"true"` enables).
pub const CLOUD_OCR_ENABLED_SETTING: &str = "cloud_ocr_enabled";
/// Settings key: full URL of the user's OCR Edge Function endpoint.
pub const CLOUD_OCR_ENDPOINT_SETTING: &str = "cloud_ocr_endpoint";

/// Largest image sent to the endpoint, in bytes.
const MAX_UPLOAD_BYTES: usize = 20 * 1024 * 1024;
/// Per-request timeout for the cloud call (Azure Read is usually seconds).
const REQUEST_TIMEOUT: Duration = Duration::from_secs(60);

/// Resolved cloud-OCR configuration from the settings table.
#[derive(Debug, Clone, Default)]
pub struct CloudOcrConfig {
    pub enabled: bool,
    pub endpoint: String,
}

impl CloudOcrConfig {
    /// The fallback runs only with the explicit opt-in *and* an endpoint.
    pub fn is_configured(&self) -> bool {
        self.enabled && !self.endpoint.trim().is_empty()
    }
}

/// Read the cloud configuration. Missing/broken rows mean "off".
pub fn config_from_conn(conn: &Connection) -> CloudOcrConfig {
    let enabled = get_setting(conn, CLOUD_OCR_ENABLED_SETTING)
        .ok()
        .flatten()
        .map(|value| value == "true")
        .unwrap_or(false);
    let endpoint = get_setting(conn, CLOUD_OCR_ENDPOINT_SETTING)
        .ok()
        .flatten()
        .unwrap_or_default()
        .trim()
        .to_string();
    CloudOcrConfig { enabled, endpoint }
}

/// Request body for the endpoint contract documented above.
fn build_request_json(image_bytes: &[u8], languages: &[String]) -> serde_json::Value {
    serde_json::json!({
        "image_base64": base64::engine::general_purpose::STANDARD.encode(image_bytes),
        "languages": languages,
    })
}

fn bbox_from_value(value: Option<&serde_json::Value>) -> BoundingBox {
    let components = value
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .take(4)
                .map(|n| n.as_f64().unwrap_or(0.0) as f32)
                .collect::<Vec<_>>()
        })
        .filter(|arr| arr.len() == 4);
    match components.as_deref() {
        Some([x, y, w, h]) => BoundingBox {
            x: *x,
            y: *y,
            width: *w,
            height: *h,
        },
        _ => BoundingBox {
            x: 0.0,
            y: 0.0,
            width: 0.0,
            height: 0.0,
        },
    }
}

/// Parse a 200 response body into the shared recognition shape. Pure — the
/// HTTP layer is a thin wrapper around this and `build_request_json`.
fn parse_response(body: &str) -> Result<TextRecognitionResult, String> {
    let value: serde_json::Value = serde_json::from_str(body)
        .map_err(|err| format!("cloud OCR returned invalid JSON: {err}"))?;
    let text = value
        .get("text")
        .and_then(|v| v.as_str())
        .unwrap_or_default()
        .to_string();
    let mut blocks = Vec::new();
    if let Some(items) = value.get("blocks").and_then(|v| v.as_array()) {
        for item in items {
            let Some(block_text) = item.get("text").and_then(|v| v.as_str()) else {
                continue;
            };
            if block_text.trim().is_empty() {
                continue;
            }
            let bbox = bbox_from_value(item.get("bbox"));
            let confidence = item
                .get("confidence")
                .and_then(|v| v.as_f64())
                .map(|c| (c as f32).clamp(0.0, 1.0));
            blocks.push(TextBlock {
                text: block_text.to_string(),
                bounding_box: bbox,
                lines: vec![TextLine {
                    text: block_text.to_string(),
                    bounding_box: bbox,
                }],
                confidence,
            });
        }
    }
    if text.trim().is_empty() && blocks.is_empty() {
        return Err("cloud OCR returned no text".to_string());
    }
    Ok(TextRecognitionResult { text, blocks })
}

/// POST one image to the configured endpoint and normalize the response.
pub fn recognize_cloud(
    source: &str,
    languages: &[String],
    endpoint: &str,
) -> Result<TextRecognitionResult, String> {
    let bytes = std::fs::read(Path::new(source))
        .map_err(|err| format!("could not read image for cloud OCR: {err}"))?;
    if bytes.len() > MAX_UPLOAD_BYTES {
        return Err(format!(
            "image is {} MB, over the 20 MB cloud OCR upload limit",
            bytes.len() / (1024 * 1024)
        ));
    }
    let client = reqwest::blocking::Client::builder()
        .timeout(REQUEST_TIMEOUT)
        .build()
        .map_err(|err| format!("could not build cloud OCR client: {err}"))?;
    let response = client
        .post(endpoint)
        .json(&build_request_json(&bytes, languages))
        .send()
        .map_err(|err| truncate(&format!("cloud OCR request failed: {err}"), 300))?;
    let status = response.status();
    let body = response
        .text()
        .map_err(|err| format!("could not read cloud OCR response: {err}"))?;
    if !status.is_success() {
        return Err(format!(
            "cloud OCR endpoint returned HTTP {status}: {}",
            truncate(body.trim(), 200)
        ));
    }
    parse_response(&body)
}

fn truncate(text: &str, max_chars: usize) -> String {
    if text.chars().count() <= max_chars {
        text.to_string()
    } else {
        let kept: String = text.chars().take(max_chars).collect();
        format!("{kept}…")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn request_json_carries_base64_and_languages() {
        let body = build_request_json(b"hello", &["en".to_string(), "hi".to_string()]);
        assert_eq!(body["image_base64"], "aGVsbG8=");
        assert_eq!(body["languages"], serde_json::json!(["en", "hi"]));
    }

    #[test]
    fn parse_response_normalizes_blocks() {
        let body = r#"{
            "text": "Wifi password\nhunter2",
            "blocks": [
                {"text": "Wifi password", "bbox": [0.1, 0.2, 0.5, 0.1], "confidence": 0.92},
                {"text": "hunter2", "bbox": [0.1, 0.35, 0.3, 0.08]},
                {"text": "  "}
            ]
        }"#;
        let result = parse_response(body).unwrap();
        assert_eq!(result.blocks.len(), 2, "whitespace-only block dropped");
        assert_eq!(result.blocks[0].confidence, Some(0.92));
        assert_eq!(result.blocks[1].confidence, None);
        let bbox = result.blocks[0].bounding_box;
        assert!((bbox.x - 0.1).abs() < 1e-6 && (bbox.height - 0.1).abs() < 1e-6);
        assert_eq!(result.blocks[0].lines[0].text, "Wifi password");
    }

    #[test]
    fn parse_response_rejects_empty_and_malformed_bodies() {
        assert!(parse_response("not json").is_err());
        assert!(parse_response(r#"{"text": "  ", "blocks": []}"#).is_err());
        // Text without blocks is a valid (block-less) result.
        let result = parse_response(r#"{"text": "plain text"}"#).unwrap();
        assert_eq!(result.text, "plain text");
        assert!(result.blocks.is_empty());
    }

    #[test]
    fn config_requires_opt_in_and_endpoint() {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::configure(&conn).unwrap();
        crate::db::migrations::migrate(&conn).unwrap();

        assert!(!config_from_conn(&conn).is_configured(), "off by default");

        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('cloud_ocr_enabled', 'true')",
            [],
        )
        .unwrap();
        assert!(
            !config_from_conn(&conn).is_configured(),
            "opt-in without endpoint stays off"
        );

        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('cloud_ocr_endpoint', ' https://example.functions/ocr ')",
            [],
        )
        .unwrap();
        let config = config_from_conn(&conn);
        assert!(config.is_configured());
        assert_eq!(config.endpoint, "https://example.functions/ocr");
    }
}
