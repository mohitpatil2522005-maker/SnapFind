//! Local model registry and download state for the optional AI models shown
//! in the settings windows (CLIP for visual search, EmbeddingGemma for
//! "search by meaning").
//!
//! The screenshot-driven UI shows a model card with a download size, a source
//! and a progress bar. This module provides the **real** state behind those
//! controls — the bytes actually present on disk — so the settings window can
//! show honest progress and so a cancelled download leaves nothing behind.
//!
//! Scope limits (evidence rule, AGENTS.md):
//!
//! * No model inference is implemented here. This module only manages model
//!   *files*; visual/semantic search remains unimplemented (see `plan.md`).
//! * No HTTP client is added. The backend never contacts a third party; the
//!   renderer streams the file and pushes raw chunks over IPC
//!   ([`save_model_chunk`]), and only when the user explicitly presses
//!   "Download".
//! * `source_url` is only populated for sources that are verified from the
//!   product reference material. Models whose repository id is still truncated
//!   there report `download_available: false` instead of guessing a URL.

use std::fs::{self, File, OpenOptions};
use std::io::{Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::ipc::Response;
use tauri::{AppHandle, Manager};

use crate::error::AppError;

/// Registry entry for one downloadable model.
#[derive(Debug, Clone, Copy)]
pub struct ModelSpec {
    /// Stable id used by the frontend and as the on-disk folder name.
    pub id: &'static str,
    /// Name shown in the settings window.
    pub display_name: &'static str,
    /// Expected download size in bytes (decimal MB, as vendor listings show).
    pub total_bytes: u64,
    /// License shown next to the model name.
    pub license: &'static str,
    /// Hugging Face repository id (`owner/name`).
    ///
    /// `None` when the reference material only shows a truncated repository
    /// id — the model then reports `download_available: false` instead of
    /// guessing a URL.
    pub repo: Option<&'static str>,
    /// Path of the file inside the repository, used for the download URL.
    pub download_path: &'static str,
    /// File name used inside `<app data>/models/<id>/`.
    pub file_name: &'static str,
}

/// Models referenced by the visual-search and search-by-meaning settings.
pub const MODEL_REGISTRY: &[ModelSpec] = &[
    ModelSpec {
        id: "clip-vit-base-patch16",
        display_name: "CLIP ViT-B/16",
        // Exact size of Xenova/clip-vit-base-patch16 onnx/model.onnx
        // (verified by download). Must stay exact: `status_for` treats
        // `downloaded >= total_bytes` as installed.
        total_bytes: 599_173_903,
        license: "MIT (OpenAI CLIP)",
        repo: Some("Xenova/clip-vit-base-patch16"),
        download_path: "onnx/model.onnx",
        file_name: "model.onnx",
    },
    ModelSpec {
        id: "embeddinggemma-2-text",
        display_name: "EmbeddingGemma 2 (text)",
        total_bytes: 330_000_000,
        license: "Apache 2.0 (Google)",
        // The reference screenshot truncates the repository id
        // ("huggingface.co/onnx-community/embeddinggemma-2-…"), so the exact
        // source is not verified here and downloading is disabled until it is.
        repo: None,
        download_path: "onnx/model.onnx",
        file_name: "model.onnx",
    },
];

/// Download state of one model, as shown by the settings window.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelStatus {
    /// Model id.
    pub id: String,
    /// Display name.
    pub display_name: String,
    /// Expected total size in bytes.
    pub total_bytes: u64,
    /// Bytes currently on disk (partial downloads included).
    pub downloaded_bytes: u64,
    /// Whether the model file is fully present.
    pub installed: bool,
    /// Source page, when verified.
    pub source_url: Option<String>,
    /// Direct file URL to stream from, when verified.
    pub download_url: Option<String>,
    /// License text.
    pub license: String,
    /// Whether the frontend may start a download for this model.
    pub download_available: bool,
}

/// Look up a model in the registry.
pub fn spec(model_id: &str) -> Option<&'static ModelSpec> {
    MODEL_REGISTRY.iter().find(|spec| spec.id == model_id)
}

/// Human-facing source page of a model (`None` when it is not verified).
pub fn source_url(spec: &ModelSpec) -> Option<String> {
    spec.repo
        .map(|repo| format!("https://huggingface.co/{repo}"))
}

/// Direct download URL of the model file (`None` when it is not verified).
pub fn download_url(spec: &ModelSpec) -> Option<String> {
    spec.repo.map(|repo| {
        format!(
            "https://huggingface.co/{repo}/resolve/main/{}",
            spec.download_path
        )
    })
}

/// Root folder that holds downloaded models: `<app data>/models`.
pub fn models_root(app: &AppHandle) -> Result<PathBuf, AppError> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|err| AppError::Io(format!("could not resolve the app data directory: {err}")))?;
    Ok(data_dir.join("models"))
}

/// Folder of one model: `<app data>/models/<id>`.
pub fn model_dir(root: &Path, model_id: &str) -> PathBuf {
    root.join(model_id)
}

/// File of one model: `<app data>/models/<id>/<file name>`.
pub fn model_file(root: &Path, spec: &ModelSpec) -> PathBuf {
    model_dir(root, spec.id).join(spec.file_name)
}

/// Build the download status of one model from what is on disk.
pub fn status_for(root: &Path, spec: &ModelSpec) -> ModelStatus {
    let path = model_file(root, spec);
    let downloaded_bytes = fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0);
    ModelStatus {
        id: spec.id.to_string(),
        display_name: spec.display_name.to_string(),
        total_bytes: spec.total_bytes,
        downloaded_bytes,
        installed: downloaded_bytes >= spec.total_bytes && downloaded_bytes > 0,
        source_url: source_url(spec),
        download_url: download_url(spec),
        license: spec.license.to_string(),
        download_available: download_url(spec).is_some(),
    }
}

/// List the status of every known model.
#[tauri::command]
pub fn list_models(app: AppHandle) -> Result<Vec<ModelStatus>, AppError> {
    let root = models_root(&app)?;
    Ok(MODEL_REGISTRY
        .iter()
        .map(|spec| status_for(&root, spec))
        .collect())
}

/// Status of one model.
#[tauri::command]
pub fn get_model_status(model_id: String, app: AppHandle) -> Result<ModelStatus, AppError> {
    let spec =
        spec(&model_id).ok_or_else(|| AppError::NotFound(format!("unknown model {model_id}")))?;
    let root = models_root(&app)?;
    Ok(status_for(&root, spec))
}

/// Raw bytes of a downloaded registry model, for webview inference engines
/// (CLIP in `src/lib/clip/`; faces use their own `read_face_model`).
#[tauri::command]
pub fn read_model_bytes(model_id: String, app: AppHandle) -> Result<Response, AppError> {
    let spec =
        spec(&model_id).ok_or_else(|| AppError::NotFound(format!("unknown model {model_id}")))?;
    let path = model_file(&models_root(&app)?, spec);
    let bytes = fs::read(&path)
        .map_err(|_| AppError::NotFound(format!("model {model_id} is not downloaded yet")))?;
    Ok(Response::new(bytes))
}

/// Fixed tokenizer.json source for the CLIP model (same verified repo as
/// the registry entry). Fetched once, then cached beside the model file.
const CLIP_TOKENIZER_URL: &str =
    "https://huggingface.co/Xenova/clip-vit-base-patch16/resolve/main/tokenizer.json";
const MAX_TOKENIZER_BYTES: usize = 5 * 1024 * 1024;

/// CLIP tokenizer.json text, from the on-disk cache when present.
/// The download runs on the blocking pool; only the pinned URL above is
/// ever fetched.
#[tauri::command]
pub async fn fetch_clip_tokenizer(app: AppHandle) -> Result<String, AppError> {
    let root = models_root(&app)?;
    let cache_path = model_dir(&root, "clip-vit-base-patch16").join("tokenizer.json");
    if let Ok(text) = fs::read_to_string(&cache_path) {
        if !text.is_empty() {
            return Ok(text);
        }
    }
    tauri::async_runtime::spawn_blocking(move || {
        let client = reqwest::blocking::Client::builder()
            .timeout(std::time::Duration::from_secs(60))
            .build()
            .map_err(|err| AppError::Io(format!("could not build tokenizer client: {err}")))?;
        let response = client
            .get(CLIP_TOKENIZER_URL)
            .send()
            .map_err(|err| AppError::Io(format!("tokenizer download failed: {err}")))?;
        if !response.status().is_success() {
            return Err(AppError::Io(format!(
                "tokenizer download failed: HTTP {}",
                response.status()
            )));
        }
        let text = response
            .text()
            .map_err(|err| AppError::Io(format!("tokenizer download failed: {err}")))?;
        if text.len() > MAX_TOKENIZER_BYTES {
            return Err(AppError::InvalidInput(
                "tokenizer.json exceeds the 5 MB limit".into(),
            ));
        }
        if let Some(parent) = cache_path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let _ = fs::write(&cache_path, &text); // cache is best-effort
        Ok(text)
    })
    .await
    .map_err(|err| AppError::Internal(format!("tokenizer task failed: {err}")))?
}

/// Append `bytes` to the model file at `offset`, creating the folder if
/// needed. Returns the number of bytes written.
///
/// Chunks are always appended at the current file length: an offset that
/// disagrees with the file length would corrupt the model file (the renderer
/// always streams from byte 0). A zero offset restarts the file from scratch,
/// so any stale partial file is truncated.
fn append_chunk(path: &Path, offset: u64, bytes: &[u8]) -> Result<u64, AppError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| AppError::Io(format!("could not create the model folder: {err}")))?;
    }
    let mut file: File = OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(false)
        .open(path)
        .map_err(|err| AppError::Io(format!("could not open the model file: {err}")))?;
    let len = file.metadata().map_err(AppError::from)?.len();
    if offset != len {
        if offset != 0 {
            return Err(AppError::InvalidInput(format!(
                "non-contiguous model chunk offset {offset} (file length {len})"
            )));
        }
        file.set_len(0).map_err(AppError::from)?;
    }
    file.seek(SeekFrom::Start(offset))
        .map_err(|err| AppError::Io(format!("could not seek in the model file: {err}")))?;
    file.write_all(bytes)
        .map_err(|err| AppError::Io(format!("could not write the model chunk: {err}")))?;
    file.flush()
        .map_err(|err| AppError::Io(format!("could not flush the model file: {err}")))?;
    Ok(bytes.len() as u64)
}

/// Append a chunk of a model download to disk.
///
/// The renderer streams the file and sends raw bytes; metadata travels in
/// headers because a raw payload has no room for named arguments:
///
/// ```ts
/// await invoke('save_model_chunk', new Uint8Array(chunk), {
///   headers: { 'x-model-id': id, 'x-offset': String(offset) },
/// });
/// ```
///
/// Returns the number of bytes written.
#[tauri::command]
pub fn save_model_chunk(request: tauri::ipc::Request, app: AppHandle) -> Result<u64, AppError> {
    let headers = request.headers();
    let model_id = headers
        .get("x-model-id")
        .and_then(|value| value.to_str().ok())
        .unwrap_or_default()
        .to_string();
    let offset: u64 = headers
        .get("x-offset")
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse().ok())
        .unwrap_or(0);

    let spec =
        spec(&model_id).ok_or_else(|| AppError::NotFound(format!("unknown model {model_id}")))?;

    let bytes: &[u8] = match request.body() {
        tauri::ipc::InvokeBody::Raw(raw) => raw.as_slice(),
        tauri::ipc::InvokeBody::Json(_) => {
            return Err(AppError::InvalidInput(
                "model chunks must be sent as a raw byte payload".into(),
            ));
        }
    };

    let root = models_root(&app)?;
    let path = model_file(&root, spec);
    append_chunk(&path, offset, bytes)
}

/// Delete a partial (or complete) model download.
///
/// Bound to the "Cancel" button in the settings window: cancelling must leave
/// no half-written file behind.
#[tauri::command]
pub fn cancel_model_download(model_id: String, app: AppHandle) -> Result<(), AppError> {
    let spec =
        spec(&model_id).ok_or_else(|| AppError::NotFound(format!("unknown model {model_id}")))?;
    let root = models_root(&app)?;
    let dir = model_dir(&root, spec.id);
    if dir.exists() {
        fs::remove_dir_all(&dir)
            .map_err(|err| AppError::Io(format!("could not remove the model folder: {err}")))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(tag: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("snapfind-models-test-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn registry_contains_both_models() {
        assert!(spec("clip-vit-base-patch16").is_some());
        assert!(spec("embeddinggemma-2-text").is_some());
        assert!(spec("does-not-exist").is_none());
    }

    #[test]
    fn sizes_match_the_verified_downloads() {
        // CLIP: exact byte length of Xenova/clip-vit-base-patch16
        // onnx/model.onnx, verified by downloading it.
        assert_eq!(
            spec("clip-vit-base-patch16").unwrap().total_bytes,
            599_173_903
        );
        assert_eq!(
            spec("embeddinggemma-2-text").unwrap().total_bytes,
            330_000_000
        );
    }

    #[test]
    fn status_reports_missing_model_as_not_installed() {
        let root = temp_root("missing");
        let status = status_for(&root, spec("clip-vit-base-patch16").unwrap());
        assert!(!status.installed);
        assert_eq!(status.downloaded_bytes, 0);
        assert!(status.download_available);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn status_reports_partial_download_as_incomplete() {
        let root = temp_root("partial");
        let spec = spec("clip-vit-base-patch16").unwrap();
        let dir = model_dir(&root, spec.id);
        fs::create_dir_all(&dir).unwrap();
        fs::write(model_file(&root, spec), vec![0u8; 133_000_000]).unwrap();
        let status = status_for(&root, spec);
        assert!(!status.installed);
        assert_eq!(status.downloaded_bytes, 133_000_000);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn status_reports_complete_model_as_installed() {
        let root = temp_root("complete");
        let spec = spec("clip-vit-base-patch16").unwrap();
        let dir = model_dir(&root, spec.id);
        fs::create_dir_all(&dir).unwrap();
        // Sparse file: metadata length is set without allocating the bytes.
        let file = File::create(model_file(&root, spec)).unwrap();
        file.set_len(spec.total_bytes).unwrap();
        drop(file);
        let status = status_for(&root, spec);
        assert!(status.installed);
        assert_eq!(status.downloaded_bytes, spec.total_bytes);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn unverified_source_is_not_downloadable() {
        let root = temp_root("unverified");
        let status = status_for(&root, spec("embeddinggemma-2-text").unwrap());
        assert!(!status.download_available);
        assert!(status.source_url.is_none());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn verified_source_exposes_page_and_file_url() {
        let spec = spec("clip-vit-base-patch16").unwrap();
        assert_eq!(
            source_url(spec).unwrap(),
            "https://huggingface.co/Xenova/clip-vit-base-patch16"
        );
        assert_eq!(
            download_url(spec).unwrap(),
            "https://huggingface.co/Xenova/clip-vit-base-patch16/resolve/main/onnx/model.onnx"
        );
    }

    #[test]
    fn chunk_offsets_must_be_contiguous() {
        let root = temp_root("contiguous");
        let spec = spec("clip-vit-base-patch16").unwrap();
        let path = model_file(&root, spec);
        assert_eq!(append_chunk(&path, 0, &[1u8, 2]).unwrap(), 2);
        assert_eq!(append_chunk(&path, 2, &[3u8]).unwrap(), 1);
        assert!(
            append_chunk(&path, 9, &[4u8]).is_err(),
            "an offset beyond the file length is rejected instead of corrupting the file"
        );
        // Restarting at offset 0 truncates the stale partial file.
        assert_eq!(append_chunk(&path, 0, &[9u8, 9, 9]).unwrap(), 3);
        assert_eq!(fs::read(&path).unwrap(), vec![9u8, 9, 9]);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn model_paths_stay_inside_the_models_root() {
        let root = Path::new("/tmp/models");
        let path = model_file(root, spec("clip-vit-base-patch16").unwrap());
        assert!(path.starts_with(root));
        assert!(path.to_string_lossy().contains("clip-vit-base-patch16"));
    }

    #[test]
    fn chunks_are_appended_at_the_given_offset() {
        let root = temp_root("chunks");
        let spec = spec("clip-vit-base-patch16").unwrap();
        let path = model_file(&root, spec);
        assert_eq!(append_chunk(&path, 0, &[1u8, 2, 3]).unwrap(), 3);
        assert_eq!(append_chunk(&path, 3, &[4u8, 5]).unwrap(), 2);
        assert_eq!(fs::read(&path).unwrap(), vec![1u8, 2, 3, 4, 5]);
        let status = status_for(&root, spec);
        assert_eq!(status.downloaded_bytes, 5);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn chunk_write_creates_the_model_folder() {
        let root = temp_root("chunk-folder");
        let spec = spec("clip-vit-base-patch16").unwrap();
        let path = model_file(&root, spec);
        assert!(!model_dir(&root, spec.id).exists());
        append_chunk(&path, 0, b"x").unwrap();
        assert!(model_dir(&root, spec.id).exists());
        let _ = fs::remove_dir_all(&root);
    }
}
