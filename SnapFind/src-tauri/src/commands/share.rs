//! Supabase-backed photo sharing: upload gallery photos (originals +
//! thumbnails) to Supabase Storage.
//!
//! Design rules:
//! - commands run their file/HTTP work on the blocking pool so the UI never
//!   freezes (same rule as folder import);
//! - one bad file never aborts the batch — it lands in `UploadReport.failed`
//!   and the rest continue;
//! - credentials (anon key + user access token) are never logged, formatted
//!   into errors, or returned over IPC.

use std::io::Cursor;
use std::path::Path;
use std::sync::OnceLock;
use std::time::Duration;

use serde::Serialize;
use uuid::Uuid;

use crate::error::AppError;
use crate::utils::{SUPPORTED_EXTENSIONS, mime_type};

/// Supabase object-store buckets used by sharing.
const PHOTOS_BUCKET: &str = "gallery-photos";
const THUMBS_BUCKET: &str = "gallery-thumbs";

/// Thumbnail geometry: longest side capped at 400 px, JPEG quality 80.
const THUMB_MAX_DIM: u32 = 400;
const THUMB_JPEG_QUALITY: u8 = 80;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);

fn http_client() -> &'static reqwest::blocking::Client {
    static CLIENT: OnceLock<reqwest::blocking::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::blocking::Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(REQUEST_TIMEOUT)
            .build()
            .expect("failed to build HTTP client")
    })
}

/// Supabase project config used by the sharing commands.
#[derive(Debug, Clone, Serialize)]
pub struct SupabaseConfig {
    pub url: String,
    pub anon_key: String,
}

fn load_config() -> Result<SupabaseConfig, AppError> {
    // One resolution path for auth + sharing: runtime env (SNAPFIND_* or the
    // legacy SUPABASE_* names), then build-time baked values. The previous
    // runtime-only SUPABASE_* read could never be set inside an installed
    // Android app, so gallery sharing was dead on mobile.
    let resolved = crate::commands::auth::load_auth_config();
    match (resolved.configured, resolved.url, resolved.anon_key) {
        (true, Some(url), Some(anon_key)) => Ok(SupabaseConfig { url, anon_key }),
        _ => Err(AppError::InvalidInput(
            "Supabase is not configured in this build (set SNAPFIND_SUPABASE_URL and \
             SNAPFIND_SUPABASE_ANON_KEY at build time)"
                .into(),
        )),
    }
}

/// Read the Supabase config (env override or build-time baked values), the
/// same resolution the sign-in flow uses. Runs sync: env reads only.
#[tauri::command]
pub fn get_supabase_config() -> Result<SupabaseConfig, AppError> {
    load_config()
}

/// One file that could not be uploaded; `reason` is user-facing text.
#[derive(Debug, Clone, Serialize)]
pub struct FailedUpload {
    pub path: String,
    pub reason: String,
}

/// A successfully uploaded photo, with its storage paths for later retrieval.
#[derive(Debug, Clone, Serialize)]
pub struct UploadedPhoto {
    pub storage_path: String,
    pub thumb_path: String,
    pub filename: String,
    pub width: u32,
    pub height: u32,
    pub size_bytes: u64,
    pub mime: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct UploadReport {
    pub uploaded: usize,
    pub failed: Vec<FailedUpload>,
    pub photos: Vec<UploadedPhoto>,
}

fn put_object(
    client: &reqwest::blocking::Client,
    config: &SupabaseConfig,
    access_token: &str,
    bucket: &str,
    path: &str,
    bytes: &[u8],
    content_type: &str,
) -> Result<(), AppError> {
    let base = config.url.trim_end_matches('/');
    let url = format!("{base}/storage/v1/object/{bucket}/{path}");
    let response = client
        .put(url)
        .bearer_auth(access_token)
        .header("apikey", &config.anon_key)
        .header(reqwest::header::CONTENT_TYPE, content_type)
        .body(bytes.to_vec())
        .send()
        .map_err(|err| AppError::Io(format!("Storage request failed: {err}")))?;
    if !response.status().is_success() {
        let status = response.status();
        let detail = response.text().unwrap_or_default();
        return Err(AppError::Io(format!(
            "Storage upload failed (HTTP {status}): {}",
            detail.chars().take(200).collect::<String>()
        )));
    }
    Ok(())
}

/// Render a JPEG thumbnail (max dimension `max_dim`, quality `quality`) from
/// raw image bytes.
fn render_thumbnail_jpeg(bytes: &[u8], max_dim: u32, quality: u8) -> Result<Vec<u8>, AppError> {
    let reader = ::image::ImageReader::new(Cursor::new(bytes)).with_guessed_format()?;
    let img = reader.decode()?;
    let thumb = img.thumbnail(max_dim, max_dim);
    let mut cursor = Cursor::new(Vec::new());
    {
        let mut encoder =
            ::image::codecs::jpeg::JpegEncoder::new_with_quality(&mut cursor, quality);
        thumb.write_with_encoder(encoder)?;
    }
    Ok(cursor.into_inner())
}

/// Lowercased storage extension for a supported image file, if any.
fn storage_extension(path: &Path) -> Option<String> {
    let ext = path.extension()?.to_str()?.to_lowercase();
    if SUPPORTED_EXTENSIONS.contains(&ext.as_str()) {
        Some(ext)
    } else {
        None
    }
}

fn upload_one(
    client: &reqwest::blocking::Client,
    config: &SupabaseConfig,
    access_token: &str,
    gallery_id: &str,
    path: &str,
) -> Result<UploadedPhoto, AppError> {
    let src = Path::new(path);
    let ext = storage_extension(src)
        .ok_or_else(|| AppError::InvalidInput(format!("unsupported image extension: {path}")))?;

    let bytes = std::fs::read(src)?;
    let reader = ::image::ImageReader::new(Cursor::new(&bytes)).with_guessed_format()?;
    let img = reader.decode()?;
    let (width, height) = (img.width(), img.height());
    let mime = mime_type(src).to_string();

    let thumb_bytes = render_thumbnail_jpeg(&bytes, THUMB_MAX_DIM, THUMB_JPEG_QUALITY)?;

    let uuid = Uuid::new_v4();
    let storage_path = format!("{gallery_id}/{uuid}.{ext}");
    let thumb_path = format!("{gallery_id}/{uuid}_thumb.jpg");

    put_object(
        client,
        config,
        access_token,
        PHOTOS_BUCKET,
        &storage_path,
        &bytes,
        &mime,
    )?;
    put_object(
        client,
        config,
        access_token,
        THUMBS_BUCKET,
        &thumb_path,
        &thumb_bytes,
        "image/jpeg",
    )?;

    let filename = src
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string());
    let size_bytes = std::fs::metadata(src)?.len();

    Ok(UploadedPhoto {
        storage_path,
        thumb_path,
        filename,
        width,
        height,
        size_bytes,
        mime,
    })
}

fn upload_gallery_photos_blocking(
    gallery_id: &str,
    access_token: &str,
    files: &[String],
) -> Result<UploadReport, AppError> {
    if files.is_empty() {
        return Err(AppError::InvalidInput("no files were selected".into()));
    }
    let config = load_config()?;
    let client = http_client();

    let mut report = UploadReport {
        uploaded: 0,
        failed: Vec::new(),
        photos: Vec::new(),
    };

    for path in files {
        match upload_one(&client, &config, access_token, gallery_id, path) {
            Ok(photo) => {
                report.uploaded += 1;
                report.photos.push(photo);
            }
            Err(err) => report.failed.push(FailedUpload {
                path: path.clone(),
                reason: err.to_string(),
            }),
        }
    }

    Ok(report)
}

/// Upload gallery photos to Supabase Storage: the original goes to bucket
/// `gallery-photos` at `{gallery_id}/{uuid}.{ext}`, and a 400px JPEG
/// thumbnail goes to `gallery-thumbs` at `{gallery_id}/{uuid}_thumb.jpg`.
/// Runs on the blocking pool so the UI never freezes; one bad file never
/// aborts the batch.
#[tauri::command]
pub async fn upload_gallery_photos(
    gallery_id: String,
    access_token: String,
    files: Vec<String>,
) -> Result<UploadReport, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        upload_gallery_photos_blocking(&gallery_id, &access_token, &files)
    })
    .await
    .map_err(|err| AppError::Internal(format!("upload task failed: {err}")))?
}
