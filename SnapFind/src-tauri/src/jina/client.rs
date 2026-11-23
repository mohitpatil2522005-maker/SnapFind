//! Blocking Jina AI client for `POST /embeddings` and `POST /rerank`.
//!
//! Design rules:
//! - the API key is never logged, formatted into an error, or returned over IPC;
//! - one batch per request, with exponential backoff on 429/5xx and a hard
//!   stop on 401/403 (a bad key should not burn the user's quota);
//! - responses are validated for count and dimension consistency before any
//!   caller writes them to SQLite.

use std::sync::OnceLock;
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::{Value, json};

use super::{IMAGE_DIMENSIONS, JinaConfig, TASK_PASSAGE, TASK_QUERY, TEXT_DIMENSIONS};

const CONNECT_TIMEOUT: Duration = Duration::from_secs(6);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(20);
const RERANK_TIMEOUT: Duration = Duration::from_secs(8);
const MAX_ATTEMPTS: u32 = 3;
/// Hard cap so a programming mistake cannot send a huge payload.
pub const MAX_INPUTS_PER_REQUEST: usize = 64;

#[derive(Debug, thiserror::Error)]
pub enum JinaError {
    #[error("Jina API key is not configured")]
    MissingKey,
    #[error("Jina request failed: {0}")]
    Network(String),
    #[error("Jina API error ({status}): {message}")]
    Api { status: u16, message: String },
    #[error("Jina rate limit reached")]
    RateLimited,
    #[error("invalid Jina response: {0}")]
    Decode(String),
}

impl JinaError {
    /// Safe, short text for the settings panel.
    pub fn user_message(&self) -> String {
        match self {
            JinaError::MissingKey => "Add a Jina API key first.".into(),
            JinaError::RateLimited => "Jina rate limit reached — retry in a minute.".into(),
            JinaError::Api {
                status: 401 | 403, ..
            } => "Jina rejected the API key. Check it and try again.".into(),
            other => other.to_string(),
        }
    }
}

/// One entry of the `input` array.
#[derive(Debug, Clone)]
pub enum EmbedInput {
    Text(String),
    ImageDataUrl(String),
}

fn client() -> &'static reqwest::blocking::Client {
    static CLIENT: OnceLock<reqwest::blocking::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::blocking::Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(REQUEST_TIMEOUT)
            .user_agent("SnapFind/0.1")
            .build()
            .expect("failed to build HTTP client")
    })
}

#[derive(Debug, Deserialize)]
struct EmbeddingResponse {
    data: Vec<EmbeddingItem>,
}

#[derive(Debug, Deserialize)]
struct EmbeddingItem {
    index: usize,
    embedding: Vec<f32>,
}

#[derive(Debug, Deserialize)]
struct RerankResponse {
    results: Vec<RerankItem>,
}

#[derive(Debug, Deserialize)]
struct RerankItem {
    index: usize,
    relevance_score: f32,
}

/// Embed a batch with one model/task. Returns vectors in input order.
pub fn embed(
    config: &JinaConfig,
    model: &str,
    task: &str,
    inputs: &[EmbedInput],
    dimensions: usize,
) -> Result<Vec<Vec<f32>>, JinaError> {
    if !config.key_configured() {
        return Err(JinaError::MissingKey);
    }
    if inputs.is_empty() {
        return Ok(Vec::new());
    }
    if inputs.len() > MAX_INPUTS_PER_REQUEST {
        return Err(JinaError::Decode(format!(
            "batch of {} exceeds the {MAX_INPUTS_PER_REQUEST}-input limit",
            inputs.len()
        )));
    }

    let payload: Vec<Value> = inputs
        .iter()
        .map(|input| match input {
            EmbedInput::Text(text) => Value::String(text.clone()),
            EmbedInput::ImageDataUrl(url) => json!({ "image": url }),
        })
        .collect();

    let body = json!({
        "model": model,
        "task": task,
        "dimensions": dimensions,
        "input": payload,
    });

    let response = send(config, &config.endpoint("embeddings"), &body)?;
    let parsed: EmbeddingResponse = serde_json::from_str(&response)
        .map_err(|err| JinaError::Decode(format!("embeddings: {err}")))?;

    if parsed.data.len() != inputs.len() {
        return Err(JinaError::Decode(format!(
            "expected {} embeddings, received {}",
            inputs.len(),
            parsed.data.len()
        )));
    }

    let mut ordered: Vec<Option<Vec<f32>>> = vec![None; inputs.len()];
    let mut dimensions_seen: Option<usize> = None;
    for item in parsed.data {
        if item.index >= ordered.len() {
            return Err(JinaError::Decode(format!(
                "response index {} is out of range",
                item.index
            )));
        }
        if item.embedding.is_empty() {
            return Err(JinaError::Decode("empty embedding".into()));
        }
        match dimensions_seen {
            Some(expected) if expected != item.embedding.len() => {
                return Err(JinaError::Decode(format!(
                    "inconsistent embedding dimensions: {expected} vs {}",
                    item.embedding.len()
                )));
            }
            None => dimensions_seen = Some(item.embedding.len()),
            _ => {}
        }
        ordered[item.index] = Some(item.embedding);
    }

    ordered
        .into_iter()
        .map(|vector| vector.ok_or_else(|| JinaError::Decode("missing embedding index".into())))
        .collect()
}

/// Embed the user query in the text channel.
pub fn embed_query_text(config: &JinaConfig, text: &str) -> Result<Vec<f32>, JinaError> {
    let mut vectors = embed(
        config,
        &config.text_model,
        TASK_QUERY,
        &[EmbedInput::Text(text.to_string())],
        TEXT_DIMENSIONS,
    )?;
    vectors
        .pop()
        .ok_or_else(|| JinaError::Decode("no query embedding returned".into()))
}

/// Embed the user query in the multimodal channel (text input, image space).
pub fn embed_query_visual(config: &JinaConfig, text: &str) -> Result<Vec<f32>, JinaError> {
    let mut vectors = embed(
        config,
        &config.omni_model,
        TASK_QUERY,
        &[EmbedInput::Text(text.to_string())],
        IMAGE_DIMENSIONS,
    )?;
    vectors
        .pop()
        .ok_or_else(|| JinaError::Decode("no visual query embedding returned".into()))
}

/// Embed a user-supplied image as the query, in the same multimodal space as
/// the stored image vectors. This is what powers "search with an image": the
/// query image itself is sent to Jina once.
pub fn embed_query_image(config: &JinaConfig, data_url: &str) -> Result<Vec<f32>, JinaError> {
    let mut vectors = embed(
        config,
        &config.omni_model,
        TASK_QUERY,
        &[EmbedInput::ImageDataUrl(data_url.to_string())],
        IMAGE_DIMENSIONS,
    )?;
    vectors
        .pop()
        .ok_or_else(|| JinaError::Decode("no image query embedding returned".into()))
}

/// Embed stored OCR passages.
pub fn embed_passages(config: &JinaConfig, texts: &[String]) -> Result<Vec<Vec<f32>>, JinaError> {
    let inputs: Vec<EmbedInput> = texts
        .iter()
        .map(|text| EmbedInput::Text(text.clone()))
        .collect();
    embed(
        config,
        &config.text_model,
        TASK_PASSAGE,
        &inputs,
        TEXT_DIMENSIONS,
    )
}

/// Embed stored images (thumbnail or downscaled copy) as data URLs.
pub fn embed_images(config: &JinaConfig, data_urls: &[String]) -> Result<Vec<Vec<f32>>, JinaError> {
    let inputs: Vec<EmbedInput> = data_urls
        .iter()
        .map(|url| EmbedInput::ImageDataUrl(url.clone()))
        .collect();
    embed(
        config,
        &config.omni_model,
        TASK_PASSAGE,
        &inputs,
        IMAGE_DIMENSIONS,
    )
}

/// Rerank `documents` for `query`. Returns `(document_index, score)` best
/// first, capped to `top_n`.
pub fn rerank(
    config: &JinaConfig,
    query: &str,
    documents: &[String],
    top_n: usize,
) -> Result<Vec<(usize, f32)>, JinaError> {
    if !config.key_configured() {
        return Err(JinaError::MissingKey);
    }
    if documents.is_empty() {
        return Ok(Vec::new());
    }

    let body = json!({
        "model": config.reranker_model,
        "query": query,
        "documents": documents,
        "top_n": top_n.clamp(1, documents.len()),
    });

    let response = send_with_timeout(config, &config.endpoint("rerank"), &body, RERANK_TIMEOUT)?;
    let parsed: RerankResponse = serde_json::from_str(&response)
        .map_err(|err| JinaError::Decode(format!("rerank: {err}")))?;

    let mut hits: Vec<(usize, f32)> = parsed
        .results
        .into_iter()
        .filter(|hit| hit.index < documents.len())
        .map(|hit| (hit.index, hit.relevance_score))
        .collect();
    hits.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    hits.truncate(top_n.max(1));
    Ok(hits)
}

/// Validate the key and both models without uploading an image or OCR text.
pub fn test_connection(config: &JinaConfig) -> (bool, u64, usize, usize, String) {
    let started = Instant::now();

    if !config.key_configured() {
        return (false, 0, 0, 0, JinaError::MissingKey.user_message());
    }

    let text = match embed(
        config,
        &config.text_model,
        TASK_QUERY,
        &[EmbedInput::Text("snapfind connection test".into())],
        TEXT_DIMENSIONS,
    ) {
        Ok(vectors) => vectors
            .first()
            .map(|v| v.len())
            .ok_or_else(|| JinaError::Decode("no text embedding returned".into())),
        Err(err) => Err(err),
    };

    let visual = match embed(
        config,
        &config.omni_model,
        TASK_QUERY,
        &[EmbedInput::Text("snapfind visual test".into())],
        IMAGE_DIMENSIONS,
    ) {
        Ok(vectors) => vectors
            .first()
            .map(|v| v.len())
            .ok_or_else(|| JinaError::Decode("no visual embedding returned".into())),
        Err(err) => Err(err),
    };

    let latency_ms = started.elapsed().as_millis() as u64;
    match (text, visual) {
        (Ok(text_dim), Ok(image_dim)) => (
            true,
            latency_ms,
            text_dim,
            image_dim,
            format!("Connected. Text {text_dim}-dim, visual {image_dim}-dim."),
        ),
        (Err(err), _) | (_, Err(err)) => (false, latency_ms, 0, 0, err.user_message()),
    }
}

/// Encode an image as a data URL accepted by the multimodal endpoint.
pub fn image_data_url(bytes: &[u8], mime: &str) -> String {
    use base64::Engine;
    format!(
        "data:{};base64,{}",
        mime,
        base64::engine::general_purpose::STANDARD.encode(bytes)
    )
}

fn send(config: &JinaConfig, url: &str, body: &Value) -> Result<String, JinaError> {
    send_with_timeout(config, url, body, REQUEST_TIMEOUT)
}

fn send_with_timeout(
    config: &JinaConfig,
    url: &str,
    body: &Value,
    timeout: Duration,
) -> Result<String, JinaError> {
    let mut last_error: Option<JinaError> = None;

    for attempt in 0..MAX_ATTEMPTS {
        if attempt > 0 {
            let backoff = Duration::from_millis(400 * u64::from(1u32 << (attempt - 1)));
            std::thread::sleep(backoff);
        }

        let request = client()
            .post(url)
            .timeout(timeout)
            .header("Authorization", format!("Bearer {}", config.api_key))
            .json(body);

        let response = match request.send() {
            Ok(response) => response,
            Err(err) => {
                last_error = Some(JinaError::Network(network_message(&err)));
                continue;
            }
        };

        let status = response.status().as_u16();
        let retry_after = response
            .headers()
            .get("retry-after")
            .and_then(|value| value.to_str().ok())
            .and_then(|value| value.parse::<u64>().ok());
        let text = response.text().unwrap_or_default();

        if (200..300).contains(&status) {
            return Ok(text);
        }

        if status == 429 {
            last_error = Some(JinaError::RateLimited);
            if let Some(seconds) = retry_after {
                std::thread::sleep(Duration::from_secs(seconds.min(5)));
            }
            continue;
        }

        if status >= 500 {
            last_error = Some(JinaError::Api {
                status,
                message: provider_message(&text),
            });
            continue;
        }

        return Err(JinaError::Api {
            status,
            message: provider_message(&text),
        });
    }

    Err(last_error.unwrap_or_else(|| JinaError::Network("request failed".into())))
}

fn network_message(err: &reqwest::Error) -> String {
    if err.is_timeout() {
        return "request timed out".into();
    }
    if err.is_connect() {
        return "could not reach api.jina.ai".into();
    }
    "network error".into()
}

/// Pull a readable message out of Jina's error envelope without echoing the
/// request (which contains the key in a header, never in the body).
fn provider_message(body: &str) -> String {
    let value: Option<Value> = serde_json::from_str(body).ok();
    let message = value
        .as_ref()
        .and_then(|value| {
            value
                .get("detail")
                .and_then(|detail| {
                    detail
                        .get("message")
                        .and_then(Value::as_str)
                        .or_else(|| detail.as_str())
                })
                .or_else(|| value.get("message").and_then(Value::as_str))
                .or_else(|| value.get("error").and_then(Value::as_str))
        })
        .unwrap_or(body);
    message.chars().take(300).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::jina::vector::{dot, normalize};

    #[test]
    fn provider_message_extracts_detail_and_truncates() {
        let body = r#"{"detail":{"message":"Model is not available"}}"#;
        assert_eq!(provider_message(body), "Model is not available");
        assert_eq!(provider_message("plain text"), "plain text");
        assert_eq!(provider_message(&"x".repeat(400)).len(), 300);
    }

    #[test]
    fn auth_errors_hide_the_provider_message() {
        let err = JinaError::Api {
            status: 401,
            message: "nope".into(),
        };
        assert!(!err.user_message().contains("nope"));
        assert!(err.user_message().contains("rejected"));
        assert!(
            JinaError::Api {
                status: 500,
                message: "boom".into()
            }
            .user_message()
            .contains("boom")
        );
    }

    #[test]
    fn data_url_encodes_bytes() {
        assert_eq!(
            image_data_url(b"hi", "image/jpeg"),
            "data:image/jpeg;base64,aGk="
        );
    }

    #[test]
    fn empty_batches_short_circuit() {
        let config = JinaConfig {
            api_key: "jina_test".into(),
            ..JinaConfig::default()
        };
        assert!(
            embed(&config, "m", TASK_QUERY, &[], TEXT_DIMENSIONS)
                .unwrap()
                .is_empty()
        );
        assert!(rerank(&config, "q", &[], 5).unwrap().is_empty());
    }

    #[test]
    fn missing_key_fails_fast_without_network() {
        let config = JinaConfig::default();
        let err = embed(
            &config,
            "m",
            TASK_QUERY,
            &[EmbedInput::Text("x".into())],
            TEXT_DIMENSIONS,
        )
        .unwrap_err();
        assert!(matches!(err, JinaError::MissingKey));
        assert!(!test_connection(&config).0);
    }

    /// Live check against api.jina.ai. Ignored by default so `cargo test` stays
    /// offline; run with:
    /// `JINA_API_KEY=jina_... cargo test --lib live_jina -- --ignored`
    #[test]
    #[ignore = "requires JINA_API_KEY and network access"]
    fn live_jina_embedding_and_rerank_roundtrip() {
        let key = std::env::var("JINA_API_KEY").expect("JINA_API_KEY must be set");
        let config = JinaConfig {
            api_key: key,
            ..JinaConfig::default()
        };

        let query = embed_query_text(&config, "wifi password").expect("query embedding");
        assert_eq!(query.len(), TEXT_DIMENSIONS);

        let passages = embed_passages(
            &config,
            &[
                "wifi password is hunter2".to_string(),
                "Invoice total 1234 at cafe".to_string(),
            ],
        )
        .expect("passage embeddings");
        assert_eq!(passages.len(), 2);
        assert_eq!(passages[0].len(), TEXT_DIMENSIONS);

        let mut query_norm = query.clone();
        assert!(normalize(&mut query_norm));
        let mut passage_norm = passages[0].clone();
        assert!(normalize(&mut passage_norm));
        assert!(dot(&query_norm, &passage_norm) > 0.3);

        let hits = rerank(
            &config,
            "wifi password",
            &[
                "wifi password is hunter2".to_string(),
                "Invoice total 1234 at cafe".to_string(),
            ],
            2,
        )
        .expect("rerank");
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].0, 0, "the matching passage must rank first");

        // Visual channel: a tiny generated JPEG in the image vector space.
        let image = ::image::RgbImage::from_fn(96, 96, |x, y| {
            ::image::Rgb([(x % 256) as u8, (y % 256) as u8, 120])
        });
        let mut jpeg = std::io::Cursor::new(Vec::new());
        image
            .write_with_encoder(::image::codecs::jpeg::JpegEncoder::new_with_quality(
                &mut jpeg, 80,
            ))
            .expect("encode jpeg");
        let data_url = image_data_url(jpeg.get_ref(), "image/jpeg");
        let images =
            embed_images(&config, std::slice::from_ref(&data_url)).expect("image embedding");
        assert_eq!(images.len(), 1);
        assert_eq!(images[0].len(), IMAGE_DIMENSIONS);
        let visual_query = embed_query_visual(&config, "colourful gradient").expect("visual query");
        assert_eq!(visual_query.len(), IMAGE_DIMENSIONS);
    }

    #[test]
    fn oversized_batch_is_rejected_before_network() {
        let config = JinaConfig {
            api_key: "jina_test".into(),
            ..JinaConfig::default()
        };
        let inputs: Vec<EmbedInput> = (0..=MAX_INPUTS_PER_REQUEST)
            .map(|i| EmbedInput::Text(format!("t{i}")))
            .collect();
        let err = embed(&config, "m", TASK_QUERY, &inputs, TEXT_DIMENSIONS).unwrap_err();
        assert!(matches!(err, JinaError::Decode(_)));
    }
}
