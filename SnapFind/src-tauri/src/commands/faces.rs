//! Face search IPC: model files, scan results, similarity search and People.
//!
//! The heavy numerics (SCRFD detection + ArcFace descriptors) run in the webview
//! through ONNX Runtime Web, so the app ships no native inference runtime. Rust
//! owns the model download/caching, the SQLite storage and the clustering — see
//! `db/faces.rs` and `docs/face-search.md`.
//!
//! Face templates are biometric data: the feature is opt-in and can be wiped
//! with `clear_face_index`. Nothing leaves the machine.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use base64::Engine;
use image::ImageFormat;
use serde::Serialize;
use tauri::ipc::Response;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::db::DbState;
use crate::db::faces::{
    self, FaceBox, FaceMatch, FaceStatus, NewFace, PeopleReport, PersonSummary,
};
use crate::db::models::ImageRecord;
use crate::db::queries::{get_image as get_image_q, set_setting};
use crate::error::AppError;

/// Event stream for the model download (one payload per progress step).
pub const FACE_MODEL_EVENT: &str = "face-model-progress";
/// Model version stored with every descriptor; a mismatch means "re-scan".
pub const FACE_MODEL_NAME: &str = "insightface-buffalo-l";

/// Where the two ONNX files come from. Sizes are the upstream Git-LFS blobs.
const SCRFD_URL: &str =
    "https://huggingface.co/globalnebula/insightface-buffalo-l-onnx/resolve/main/scrfd_10g.onnx";
const SCRFD_BYTES: u64 = 16_923_827;
const ARCFACE_URL: &str = "https://huggingface.co/globalnebula/insightface-buffalo-l-onnx/resolve/main/arcface_w600k_r50.onnx";
const ARCFACE_BYTES: u64 = 174_383_860;

/// Long edge of the copy handed to the face scanner.
///
/// The scanner only needs faces: a 1024 px copy keeps faces readable by ArcFace
/// 112 px crop while making the IPC payload ~1 MB instead of the 10–40 MB a
/// full-resolution screenshot costs once base64-encoded. The webview also spends
/// much less time decoding, which is what made indexing a 4K library crawl.
const SCAN_SOURCE_MAX_DIM: u32 = 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceModelStatus {
    pub kind: String,
    pub installed: bool,
    pub bytes: u64,
    pub expected_bytes: u64,
    pub license: String,
    pub source_url: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceModelsStatus {
    pub detector: FaceModelStatus,
    pub recognizer: FaceModelStatus,
    /// Both files are present: the webview may create its inference sessions.
    pub ready: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceModelProgress {
    pub kind: String,
    pub downloaded: u64,
    pub total: u64,
    pub done: bool,
    pub error: Option<String>,
}

fn models_dir(app: &AppHandle) -> Result<PathBuf, AppError> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|err| AppError::Io(format!("no app data folder: {err}")))?
        .join("models")
        .join("face");
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

fn file_name(kind: &str) -> Result<&'static str, AppError> {
    match kind {
        "detector" => Ok("scrfd_10g.onnx"),
        "recognizer" => Ok("arcface_w600k_r50.onnx"),
        other => Err(AppError::InvalidInput(format!(
            "unknown face model {other}"
        ))),
    }
}

fn model_path(app: &AppHandle, kind: &str) -> Result<PathBuf, AppError> {
    Ok(models_dir(app)?.join(file_name(kind)?))
}

fn model_status(
    app: &AppHandle,
    kind: &str,
    expected: u64,
    license: &str,
    url: &str,
) -> FaceModelStatus {
    let (installed, bytes) = match model_path(app, kind) {
        Ok(path) => match std::fs::metadata(&path) {
            Ok(meta) if meta.len() == expected => (true, meta.len()),
            Ok(meta) => (false, meta.len()),
            Err(_) => (false, 0),
        },
        Err(_) => (false, 0),
    };
    FaceModelStatus {
        kind: kind.to_string(),
        installed,
        bytes,
        expected_bytes: expected,
        license: license.to_string(),
        source_url: url.to_string(),
    }
}

/// Are the InsightFace buffalo_l model files on disk?
#[tauri::command]
pub fn face_models_status(app: AppHandle) -> FaceModelsStatus {
    let detector = model_status(&app, "detector", SCRFD_BYTES, "InsightFace MIT", SCRFD_URL);
    let recognizer = model_status(
        &app,
        "recognizer",
        ARCFACE_BYTES,
        "InsightFace MIT",
        ARCFACE_URL,
    );
    let ready = detector.installed && recognizer.installed;
    FaceModelsStatus {
        detector,
        recognizer,
        ready,
    }
}

/// Download both model files (≈39 MB) into the app data folder.
#[tauri::command]
pub async fn download_face_models(app: AppHandle) -> Result<FaceModelsStatus, AppError> {
    let app_for_download = app.clone();
    tauri::async_runtime::spawn_blocking(move || download_all(&app_for_download))
        .await
        .map_err(|err| AppError::Internal(format!("face model download failed: {err}")))?
}

fn download_all(app: &AppHandle) -> Result<FaceModelsStatus, AppError> {
    let dir = models_dir(app)?;
    let client = reqwest::blocking::Client::builder()
        .user_agent("SnapFind/0.1 (local face search)")
        .build()
        .map_err(|err| AppError::Io(format!("cannot create download client: {err}")))?;

    for (kind, url, expected) in [
        ("detector", SCRFD_URL, SCRFD_BYTES),
        ("recognizer", ARCFACE_URL, ARCFACE_BYTES),
    ] {
        let target = dir.join(file_name(kind)?);
        if let Ok(meta) = std::fs::metadata(&target) {
            if meta.len() == expected {
                let _ = app.emit(
                    FACE_MODEL_EVENT,
                    FaceModelProgress {
                        kind: kind.to_string(),
                        downloaded: expected,
                        total: expected,
                        done: true,
                        error: None,
                    },
                );
                continue;
            }
        }

        let result = download_one(app, &client, kind, url, expected, &dir);
        if let Err(err) = result {
            let _ = app.emit(
                FACE_MODEL_EVENT,
                FaceModelProgress {
                    kind: kind.to_string(),
                    downloaded: 0,
                    total: expected,
                    done: false,
                    error: Some(err.to_string()),
                },
            );
            return Err(err);
        }
    }

    Ok(face_models_status(app.clone()))
}

fn download_one(
    app: &AppHandle,
    client: &reqwest::blocking::Client,
    kind: &str,
    url: &str,
    expected: u64,
    dir: &Path,
) -> Result<(), AppError> {
    let mut response = client
        .get(url)
        .send()
        .map_err(|err| AppError::Io(format!("cannot download the {kind} model: {err}")))?;
    if !response.status().is_success() {
        return Err(AppError::Io(format!(
            "cannot download the {kind} model: server returned {}",
            response.status()
        )));
    }

    let total = response.content_length().unwrap_or(expected);
    let partial = dir.join(format!("{kind}.onnx.part"));
    {
        let mut file = std::fs::File::create(&partial)?;
        let mut buffer = vec![0u8; 64 * 1024];
        let mut downloaded = 0u64;
        let mut last_emit = 0u64;
        loop {
            let read = response
                .read(&mut buffer)
                .map_err(|err| AppError::Io(format!("{kind} download stopped: {err}")))?;
            if read == 0 {
                break;
            }
            file.write_all(&buffer[..read])?;
            downloaded += read as u64;
            if downloaded - last_emit >= 512 * 1024 {
                last_emit = downloaded;
                let _ = app.emit(
                    FACE_MODEL_EVENT,
                    FaceModelProgress {
                        kind: kind.to_string(),
                        downloaded,
                        total,
                        done: false,
                        error: None,
                    },
                );
            }
        }
        file.flush()?;
    }

    let written = std::fs::metadata(&partial)?.len();
    if written < expected {
        let _ = std::fs::remove_file(&partial);
        return Err(AppError::Io(format!(
            "the {kind} model download is incomplete ({written} of {expected} bytes)"
        )));
    }

    std::fs::rename(&partial, dir.join(file_name(kind)?))?;
    let _ = app.emit(
        FACE_MODEL_EVENT,
        FaceModelProgress {
            kind: kind.to_string(),
            downloaded: written,
            total: written,
            done: true,
            error: None,
        },
    );
    Ok(())
}

/// Raw ONNX bytes for the InsightFace buffalo_l webview engine.
#[tauri::command]
pub async fn read_face_model(kind: String, app: AppHandle) -> Result<Response, AppError> {
    tauri::async_runtime::spawn_blocking(move || read_face_model_blocking(kind, app))
        .await
        .map_err(|err| AppError::Internal(format!("read face model task failed: {err}")))?
}

fn read_face_model_blocking(kind: String, app: AppHandle) -> Result<Response, AppError> {
    let path = model_path(&app, &kind)?;
    let bytes = std::fs::read(&path)
        .map_err(|_| AppError::NotFound(format!("the {kind} face model is not downloaded yet")))?;
    Ok(Response::new(bytes))
}

// ---------------------------------------------------------------------------
// Index / search / people
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn get_face_status(db: State<'_, DbState>) -> Result<FaceStatus, AppError> {
    let conn = db.lock()?;
    faces::status(&conn)
}

/// Turn face search on or off (off by default: biometric data).
#[tauri::command]
pub fn set_face_search_enabled(
    enabled: bool,
    db: State<'_, DbState>,
) -> Result<FaceStatus, AppError> {
    let conn = db.lock()?;
    set_setting(
        &conn,
        faces::SETTING_ENABLED,
        if enabled { "true" } else { "false" },
    )?;
    faces::status(&conn)
}

/// Next batch of images that have never been analysed for faces.
#[tauri::command]
pub fn list_images_for_face_scan(
    limit: Option<u32>,
    db: State<'_, DbState>,
) -> Result<Vec<ImageRecord>, AppError> {
    let conn = db.lock()?;
    faces::pending_images(&conn, limit.unwrap_or(24))
}

/// Downscaled JPEG of one photo, for the webview face scanner.
///
/// `get_image_data_url` returns the untouched file (tens of megabytes for a
/// phone photo or a 4K screenshot): decoding that in the webview for every photo
/// dominated the indexing time and could balloon memory. This command decodes
/// and re-encodes off the main thread at [`SCAN_SOURCE_MAX_DIM`] instead.
#[tauri::command]
pub async fn get_face_scan_source(id: String, db: State<'_, DbState>) -> Result<String, AppError> {
    let path = {
        let conn = db.lock()?;
        match get_image_q(&conn, &id)? {
            Some(image) if !image.is_deleted => image.file_path,
            _ => return Err(AppError::NotFound(format!("image {id}"))),
        }
    };

    tauri::async_runtime::spawn_blocking(move || -> Result<String, AppError> {
        let source = image::open(Path::new(&path))?;
        let scaled = source.thumbnail(SCAN_SOURCE_MAX_DIM, SCAN_SOURCE_MAX_DIM);
        let mut buf: Vec<u8> = Vec::new();
        scaled.write_to(&mut std::io::Cursor::new(&mut buf), ImageFormat::Jpeg)?;
        Ok(format!(
            "data:image/jpeg;base64,{}",
            base64::engine::general_purpose::STANDARD.encode(&buf)
        ))
    })
    .await
    .map_err(|err| AppError::Io(format!("face scan source failed: {err}")))?
}

/// Store the faces the webview detected in one image (replaces older results).
#[tauri::command]
pub fn save_face_scan(
    image_id: String,
    faces: Vec<NewFace>,
    db: State<'_, DbState>,
) -> Result<Vec<String>, AppError> {
    let conn = db.lock()?;
    faces::save_scan(&conn, &image_id, FACE_MODEL_NAME, &faces)
}

#[tauri::command]
pub fn get_image_faces(image_id: String, db: State<'_, DbState>) -> Result<Vec<FaceBox>, AppError> {
    let conn = db.lock()?;
    faces::faces_for_image(&conn, &image_id)
}

/// "Show me photos of this face": cosine search over the stored descriptors.
#[tauri::command]
pub fn search_by_face(
    embedding: Vec<f32>,
    threshold: Option<f32>,
    limit: Option<u32>,
    db: State<'_, DbState>,
) -> Result<Vec<FaceMatch>, AppError> {
    let conn = db.lock()?;
    faces::search_similar(&conn, &embedding, threshold, limit.unwrap_or(60))
}

/// Same as `search_by_face`, but the query is a face already in the index.
#[tauri::command]
pub fn search_by_face_id(
    face_id: String,
    threshold: Option<f32>,
    limit: Option<u32>,
    db: State<'_, DbState>,
) -> Result<Vec<FaceMatch>, AppError> {
    let conn = db.lock()?;
    let embedding = faces::embedding_of(&conn, &face_id)?;
    faces::search_similar(&conn, &embedding, threshold, limit.unwrap_or(60))
}

#[tauri::command]
pub async fn rebuild_face_people(db: State<'_, DbState>) -> Result<PeopleReport, AppError> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let conn = db.lock()?;
        faces::rebuild_people(&conn)
    })
    .await
    .map_err(|err| AppError::Internal(format!("rebuild face people task failed: {err}")))?
}

#[tauri::command]
pub fn list_face_people(db: State<'_, DbState>) -> Result<Vec<PersonSummary>, AppError> {
    let conn = db.lock()?;
    faces::list_people(&conn)
}

#[tauri::command]
pub fn get_face_person_images(
    person_id: String,
    limit: Option<u32>,
    offset: Option<u32>,
    db: State<'_, DbState>,
) -> Result<Vec<ImageRecord>, AppError> {
    let conn = db.lock()?;
    faces::person_images(&conn, &person_id, limit.unwrap_or(60), offset.unwrap_or(0))
}

#[tauri::command]
pub fn rename_face_person(
    person_id: String,
    name: String,
    db: State<'_, DbState>,
) -> Result<(), AppError> {
    let conn = db.lock()?;
    faces::rename_person(&conn, &person_id, &name)
}

#[tauri::command]
pub fn delete_face_person(person_id: String, db: State<'_, DbState>) -> Result<(), AppError> {
    let conn = db.lock()?;
    faces::delete_person(&conn, &person_id)
}

/// Remove every face template and person. Library photos are untouched.
#[tauri::command]
pub fn clear_face_index(db: State<'_, DbState>) -> Result<FaceStatus, AppError> {
    let conn = db.lock()?;
    faces::clear_index(&conn)?;
    faces::status(&conn)
}

/// One page of photos together with the faces found in each of them.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceOverview {
    pub image: ImageRecord,
    pub faces: Vec<FaceBox>,
}

#[tauri::command]
pub fn list_face_overview(
    limit: Option<u32>,
    offset: Option<u32>,
    db: State<'_, DbState>,
) -> Result<Vec<FaceOverview>, AppError> {
    let conn = db.lock()?;
    let images = faces::library_page(&conn, limit.unwrap_or(40), offset.unwrap_or(0))?;
    let mut out = Vec::with_capacity(images.len());
    for image in images {
        let boxes = faces::faces_for_image(&conn, &image.id)?;
        out.push(FaceOverview {
            image,
            faces: boxes,
        });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn model_file_names_are_validated() {
        assert_eq!(file_name("detector").unwrap(), "scrfd_10g.onnx");
        assert_eq!(file_name("recognizer").unwrap(), "arcface_w600k_r50.onnx");
        assert!(file_name("yunet").is_err());
        assert!(file_name("sface").is_err());
    }

    #[test]
    fn scan_source_stays_small_but_keeps_faces_readable() {
        // ArcFace crops 112×112 around each detection: downscaling the photo must
        // leave a face well above that, while the base64 payload stays ~1 MB
        // instead of the tens of megabytes a full screenshot costs.
        assert!(SCAN_SOURCE_MAX_DIM >= 640);
        assert!(SCAN_SOURCE_MAX_DIM <= 1536);
    }

    #[test]
    fn expected_sizes_match_the_upstream_blobs() {
        assert_eq!(SCRFD_BYTES, 16_923_827);
        assert_eq!(ARCFACE_BYTES, 174_383_860);
    }
}
