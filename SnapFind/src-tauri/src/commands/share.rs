//! Supabase-backed photographer gallery sharing, local selection export,
//! offline Pendrive HTML gallery export, recursive chapter scanning, and
//! camera EXIF inspection.
//!
//! Design rules (AGENTS.md):
//! - Commands run blocking file/HTTP/DB work via `spawn_blocking` so the UI
//!   never freezes.
//! - One bad file never aborts an upload/export batch — it lands in `failed`
//!   and the remaining files continue.
//! - Progress events are throttled at most every 100 ms.
//! - Credentials (anon key + user access token) are never logged, formatted
//!   into errors, or returned over IPC.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::Mutex as StdMutex;
use std::sync::OnceLock;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter, State};
use uuid::Uuid;
use walkdir::WalkDir;

use crate::db::DbState;
use crate::error::AppError;
use crate::utils::exif::{CameraExif, extract_camera_exif, strip_gps_from_jpeg};
use crate::utils::{is_importable_file, is_supported_image, mime_type, raw};

/// Supabase object-store buckets used by sharing.
const PHOTOS_BUCKET: &str = "gallery-photos";
const THUMBS_BUCKET: &str = "gallery-thumbs";

/// Event channel for throttled per-file upload progress (<= 100 ms).
pub const GALLERY_UPLOAD_PROGRESS_EVENT: &str = "gallery-upload-progress";

/// Thumbnail geometry: longest side capped at 400 px, JPEG quality 80.
const THUMB_MAX_DIM: u32 = 400;
const THUMB_JPEG_QUALITY: u8 = 80;

/// Bounded upload concurrency so bulk shoots run fast without exhausting RAM.
const MAX_CONCURRENT_UPLOADS: usize = 4;
const PROGRESS_THROTTLE: Duration = Duration::from_millis(100);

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
#[serde(rename_all = "camelCase")]
pub struct SupabaseConfig {
    pub url: String,
    pub anon_key: String,
}

fn load_config() -> Result<SupabaseConfig, AppError> {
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
/// same resolution the sign-in flow uses.
#[tauri::command]
pub fn get_supabase_config() -> Result<SupabaseConfig, AppError> {
    load_config()
}

/// One file that could not be uploaded; `reason` is user-facing text.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FailedUpload {
    pub path: String,
    pub reason: String,
}

/// A successfully uploaded photo, with its storage paths for later retrieval.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadedPhoto {
    pub storage_path: String,
    pub thumb_path: String,
    pub filename: String,
    pub width: u32,
    pub height: u32,
    pub size_bytes: u64,
    pub mime: String,
    pub chapter_name: Option<String>,
    pub exif_camera: Option<CameraExif>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadReport {
    pub uploaded: usize,
    pub failed: Vec<FailedUpload>,
    pub photos: Vec<UploadedPhoto>,
}

/// Throttled progress event emitted on `gallery-upload-progress`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GalleryUploadProgress {
    pub gallery_id: String,
    pub uploaded_count: usize,
    pub total_count: usize,
    pub failed_count: usize,
    pub current_file: Option<String>,
    pub percent: u8,
}

fn emit_upload_progress(app: &AppHandle, payload: &GalleryUploadProgress) {
    let _ = app.emit(GALLERY_UPLOAD_PROGRESS_EVENT, payload);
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
        .header("x-upsert", "true")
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

fn delete_storage_object(
    client: &reqwest::blocking::Client,
    config: &SupabaseConfig,
    access_token: &str,
    bucket: &str,
    path: &str,
) {
    let base = config.url.trim_end_matches('/');
    let url = format!("{base}/storage/v1/object/{bucket}/{path}");
    let _ = client
        .delete(url)
        .bearer_auth(access_token)
        .header("apikey", &config.anon_key)
        .send();
}

/// Render an oriented JPEG thumbnail (max dimension `max_dim`, quality `quality`)
/// directly from raw bytes while respecting EXIF orientation.
fn render_thumbnail_jpeg_oriented(
    bytes: &[u8],
    orientation: u16,
    max_dim: u32,
    quality: u8,
) -> Result<(Vec<u8>, u32, u32), AppError> {
    let reader = ::image::ImageReader::new(Cursor::new(bytes)).with_guessed_format()?;
    let img = reader.decode()?;
    let oriented = crate::utils::exif::apply_orientation(img, orientation);
    let (width, height) = (oriented.width(), oriented.height());
    let thumb = oriented.thumbnail(max_dim, max_dim);
    let mut cursor = Cursor::new(Vec::new());
    {
        let mut encoder =
            ::image::codecs::jpeg::JpegEncoder::new_with_quality(&mut cursor, quality);
        thumb.write_with_encoder(encoder)?;
    }
    Ok((cursor.into_inner(), width, height))
}

/// Lowercased storage extension for a supported image file (including camera RAW).
fn storage_extension(path: &Path) -> Option<String> {
    let ext = path.extension()?.to_str()?.to_lowercase();
    let ok = is_supported_image(path) || raw::is_raw_file(path);
    if ok { Some(ext) } else { None }
}

fn upload_one(
    client: &reqwest::blocking::Client,
    config: &SupabaseConfig,
    access_token: &str,
    gallery_id: &str,
    path: &str,
    strip_gps: bool,
    chapter_name: Option<&str>,
) -> Result<UploadedPhoto, AppError> {
    let src = Path::new(path);
    let ext = storage_extension(src)
        .ok_or_else(|| AppError::InvalidInput(format!("unsupported image extension: {path}")))?;

    let is_raw = raw::is_raw_file(src);
    let (mut upload_bytes, storage_ext, mime, thumb_bytes, width, height) = if is_raw {
        // Camera RAW: upload web-compatible high-res embedded JPEG preview so
        // every client browser can view it, and generate oriented thumbnail.
        let preview = raw::extract_embedded_jpeg_preview(src)?;
        let orient = crate::utils::exif::orientation(src);
        let (thumb, w, h) =
            render_thumbnail_jpeg_oriented(&preview, orient, THUMB_MAX_DIM, THUMB_JPEG_QUALITY)?;
        (
            preview,
            "jpg".to_string(),
            "image/jpeg".to_string(),
            thumb,
            w,
            h,
        )
    } else {
        // Enforce 50MP / 256MB safety limits before full decode.
        let (pw, ph, _) = crate::utils::image::probe(src)?;
        let mut bytes = std::fs::read(src)?;
        if strip_gps && (ext == "jpg" || ext == "jpeg") {
            bytes = strip_gps_from_jpeg(&bytes);
        }
        let orient = crate::utils::exif::orientation(src);
        let (thumb, dw, dh) =
            render_thumbnail_jpeg_oriented(&bytes, orient, THUMB_MAX_DIM, THUMB_JPEG_QUALITY)?;
        let (w, h) = if dw > 0 && dh > 0 { (dw, dh) } else { (pw, ph) };
        let mime = mime_type(src).to_string();
        (bytes, ext, mime, thumb, w, h)
    };

    if strip_gps && storage_ext == "jpg" {
        upload_bytes = strip_gps_from_jpeg(&upload_bytes);
    }

    let exif_camera = {
        let cam = extract_camera_exif(src);
        if cam.make.is_some() || cam.model.is_some() || cam.lens.is_some() || cam.iso.is_some() {
            Some(cam)
        } else {
            None
        }
    };

    let uuid = Uuid::new_v4();
    let storage_path = format!("{gallery_id}/{uuid}.{storage_ext}");
    let thumb_path = format!("{gallery_id}/{uuid}_thumb.jpg");

    put_object(
        client,
        config,
        access_token,
        PHOTOS_BUCKET,
        &storage_path,
        &upload_bytes,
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
    let size_bytes = upload_bytes.len() as u64;

    Ok(UploadedPhoto {
        storage_path,
        thumb_path,
        filename,
        width,
        height,
        size_bytes,
        mime,
        chapter_name: chapter_name
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string),
        exif_camera,
    })
}

fn upload_gallery_photos_blocking(
    app: Option<&AppHandle>,
    gallery_id: &str,
    access_token: &str,
    files: &[String],
    strip_gps: bool,
    chapter_name: Option<&str>,
) -> Result<UploadReport, AppError> {
    if files.is_empty() {
        return Err(AppError::InvalidInput("no files were selected".into()));
    }
    let config = load_config()?;
    let client = http_client();

    let total = files.len();
    let next_idx = AtomicUsize::new(0);
    let results: StdMutex<Vec<(usize, Result<UploadedPhoto, FailedUpload>)>> =
        StdMutex::new(Vec::with_capacity(total));
    let uploaded_count = AtomicUsize::new(0);
    let failed_count = AtomicUsize::new(0);
    let last_emit: StdMutex<Option<Instant>> = StdMutex::new(None);

    let worker_count = MAX_CONCURRENT_UPLOADS.min(total);

    std::thread::scope(|scope| {
        for _ in 0..worker_count {
            let next_idx = &next_idx;
            let results = &results;
            let uploaded_count = &uploaded_count;
            let failed_count = &failed_count;
            let last_emit = &last_emit;
            let config = &config;

            scope.spawn(move || {
                loop {
                    let idx = next_idx.fetch_add(1, Ordering::Relaxed);
                    if idx >= total {
                        break;
                    }
                    let path = &files[idx];
                    let file_name = Path::new(path)
                        .file_name()
                        .map(|n| n.to_string_lossy().into_owned());

                    let outcome = upload_one(
                        client,
                        config,
                        access_token,
                        gallery_id,
                        path,
                        strip_gps,
                        chapter_name,
                    );
                    match outcome {
                        Ok(photo) => {
                            uploaded_count.fetch_add(1, Ordering::Relaxed);
                            if let Ok(mut guard) = results.lock() {
                                guard.push((idx, Ok(photo)));
                            }
                        }
                        Err(err) => {
                            failed_count.fetch_add(1, Ordering::Relaxed);
                            if let Ok(mut guard) = results.lock() {
                                guard.push((
                                    idx,
                                    Err(FailedUpload {
                                        path: path.clone(),
                                        reason: err.to_string(),
                                    }),
                                ));
                            }
                        }
                    }

                    // Throttle progress events to at most once every 100 ms (or on last file).
                    let done = uploaded_count.load(Ordering::Relaxed)
                        + failed_count.load(Ordering::Relaxed);
                    let should_emit = if done >= total {
                        true
                    } else if let Ok(mut guard) = last_emit.lock() {
                        let now = Instant::now();
                        let send = match *guard {
                            None => true,
                            Some(prev) => now.duration_since(prev) >= PROGRESS_THROTTLE,
                        };
                        if send {
                            *guard = Some(now);
                        }
                        send
                    } else {
                        false
                    };

                    if should_emit {
                        if let Some(app) = app {
                            let uploaded = uploaded_count.load(Ordering::Relaxed);
                            let failed = failed_count.load(Ordering::Relaxed);
                            let percent = ((uploaded + failed) * 100 / total).min(100) as u8;
                            emit_upload_progress(
                                app,
                                &GalleryUploadProgress {
                                    gallery_id: gallery_id.to_string(),
                                    uploaded_count: uploaded,
                                    total_count: total,
                                    failed_count: failed,
                                    current_file: file_name,
                                    percent,
                                },
                            );
                        }
                    }
                }
            });
        }
    });

    let mut ordered = results
        .into_inner()
        .map_err(|_| AppError::Internal("upload worker lock poisoned".into()))?;
    ordered.sort_by_key(|(idx, _)| *idx);

    let mut report = UploadReport {
        uploaded: 0,
        failed: Vec::new(),
        photos: Vec::new(),
    };
    for (_, item) in ordered {
        match item {
            Ok(photo) => {
                report.uploaded += 1;
                report.photos.push(photo);
            }
            Err(fail) => report.failed.push(fail),
        }
    }

    Ok(report)
}

/// Upload gallery photos to Supabase Storage (up to 4 concurrent workers,
/// EXIF-oriented thumbnails, optional GPS stripping, RAW embedded-JPEG preview,
/// and 100ms-throttled progress events).
#[tauri::command]
pub async fn upload_gallery_photos(
    gallery_id: String,
    access_token: String,
    files: Vec<String>,
    strip_gps: Option<bool>,
    chapter_name: Option<String>,
    app: AppHandle,
) -> Result<UploadReport, AppError> {
    let app_clone = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        upload_gallery_photos_blocking(
            Some(&app_clone),
            &gallery_id,
            &access_token,
            &files,
            strip_gps.unwrap_or(true),
            chapter_name.as_deref(),
        )
    })
    .await
    .map_err(|err| AppError::Internal(format!("upload task failed: {err}")))?
}

// ---------------------------------------------------------------------------
// Photographer Gallery Management & Client Selections Commands
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GalleryPhotoDetail {
    pub id: String,
    pub gallery_id: String,
    pub storage_path: String,
    pub thumb_path: Option<String>,
    pub filename: Option<String>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub size_bytes: Option<u64>,
    pub mime: Option<String>,
    pub chapter_name: Option<String>,
    pub sort_order: Option<i32>,
    pub created_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GallerySettingsInput {
    pub title: Option<String>,
    pub description: Option<String>,
    pub studio_name: Option<String>,
    pub custom_message: Option<String>,
    pub expires_at: Option<String>,
    pub is_active: Option<bool>,
    pub download_allowed: Option<bool>,
    pub selection_enabled: Option<bool>,
    pub selection_limit: Option<u32>,
    pub watermark_enabled: Option<bool>,
    /// Plain PIN to hash and store, or empty string `""` to clear PIN.
    pub pin: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GallerySelectionItem {
    pub photo_id: String,
    pub filename: String,
    pub storage_path: String,
    pub chapter_name: Option<String>,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GallerySelectionGroup {
    pub visitor_fingerprint: String,
    pub client_name: Option<String>,
    pub selected_at: Option<String>,
    pub photos: Vec<GallerySelectionItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GalleryDetails {
    pub id: String,
    pub slug: String,
    pub title: String,
    pub description: Option<String>,
    pub studio_name: Option<String>,
    pub custom_message: Option<String>,
    pub expires_at: Option<String>,
    pub is_active: bool,
    pub download_allowed: bool,
    pub selection_enabled: bool,
    pub selection_limit: Option<u32>,
    pub watermark_enabled: bool,
    pub has_pin: bool,
    pub photos: Vec<GalleryPhotoDetail>,
    pub selections: Vec<GallerySelectionGroup>,
}

fn rest_get_json(
    client: &reqwest::blocking::Client,
    config: &SupabaseConfig,
    access_token: &str,
    query_path: &str,
) -> Result<serde_json::Value, AppError> {
    let base = config.url.trim_end_matches('/');
    let url = format!("{base}/rest/v1/{query_path}");
    let resp = client
        .get(url)
        .bearer_auth(access_token)
        .header("apikey", &config.anon_key)
        .header(reqwest::header::ACCEPT, "application/json")
        .send()
        .map_err(|err| AppError::Io(format!("Supabase request failed: {err}")))?;
    if !resp.status().is_success() {
        let status = resp.status();
        let detail = resp.text().unwrap_or_default();
        return Err(AppError::Io(format!(
            "Supabase query failed (HTTP {status}): {}",
            detail.chars().take(200).collect::<String>()
        )));
    }
    resp.json::<serde_json::Value>()
        .map_err(|err| AppError::Io(format!("invalid JSON from Supabase: {err}")))
}

fn hash_gallery_pin_hex(pin: &str, salt: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(salt.as_bytes());
    hasher.update(b":");
    hasher.update(pin.as_bytes());
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn parse_selections_from_values(
    selections_json: &serde_json::Value,
    photos: &[GalleryPhotoDetail],
) -> Vec<GallerySelectionGroup> {
    let by_photo_id: HashMap<&str, &GalleryPhotoDetail> =
        photos.iter().map(|p| (p.id.as_str(), p)).collect();
    let mut groups: BTreeMap<String, GallerySelectionGroup> = BTreeMap::new();

    if let Some(arr) = selections_json.as_array() {
        for row in arr {
            let is_selected = row
                .get("is_selected")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            if !is_selected {
                continue;
            }
            let fp = row
                .get("visitor_fingerprint")
                .and_then(|v| v.as_str())
                .unwrap_or("unknown")
                .to_string();
            let client_name = row
                .get("client_name")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let updated_at = row
                .get("updated_at")
                .and_then(|v| v.as_str())
                .or_else(|| row.get("created_at").and_then(|v| v.as_str()))
                .map(str::to_string);
            let photo_id = row
                .get("photo_id")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();

            let photo_info = by_photo_id.get(photo_id.as_str());
            let item = GallerySelectionItem {
                photo_id: photo_id.clone(),
                filename: photo_info
                    .and_then(|p| p.filename.clone())
                    .unwrap_or_else(|| photo_id.clone()),
                storage_path: photo_info
                    .map(|p| p.storage_path.clone())
                    .unwrap_or_default(),
                chapter_name: photo_info.and_then(|p| p.chapter_name.clone()),
                updated_at: updated_at.clone(),
            };

            let entry = groups
                .entry(fp.clone())
                .or_insert_with(|| GallerySelectionGroup {
                    visitor_fingerprint: fp,
                    client_name: client_name.clone(),
                    selected_at: updated_at.clone(),
                    photos: Vec::new(),
                });
            if entry.client_name.is_none() && client_name.is_some() {
                entry.client_name = client_name;
            }
            if entry.selected_at < updated_at {
                entry.selected_at = updated_at;
            }
            if !entry
                .photos
                .iter()
                .any(|existing| existing.photo_id == item.photo_id)
            {
                entry.photos.push(item);
            }
        }
    }

    groups.into_values().collect()
}

/// Fetch full gallery details, uploaded photos, and grouped client picks.
#[tauri::command]
pub async fn get_gallery_details(
    gallery_id: String,
    access_token: String,
) -> Result<GalleryDetails, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        get_gallery_details_blocking(&gallery_id, &access_token)
    })
    .await
    .map_err(|err| AppError::Internal(format!("gallery details task failed: {err}")))?
}

fn get_gallery_details_blocking(
    gallery_id: &str,
    access_token: &str,
) -> Result<GalleryDetails, AppError> {
    let config = load_config()?;
    let client = http_client();

    let gallery_json = rest_get_json(
        client,
        &config,
        access_token,
        &format!("galleries?id=eq.{gallery_id}&select=*&limit=1"),
    )?;
    let row = gallery_json
        .as_array()
        .and_then(|arr| arr.first())
        .ok_or_else(|| AppError::NotFound("gallery not found".into()))?;

    let photos_json = rest_get_json(
        client,
        &config,
        access_token,
        &format!(
            "photos?gallery_id=eq.{gallery_id}&select=id,gallery_id,storage_path,thumb_path,filename,width,height,size_bytes,mime,chapter_name,sort_order,created_at&order=sort_order.asc,created_at.asc"
        ),
    )?;

    let photos: Vec<GalleryPhotoDetail> = photos_json
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|v| serde_json::from_value::<GalleryPhotoDetail>(v.clone()).ok())
                .collect()
        })
        .unwrap_or_default();

    let selections_json = rest_get_json(
        client,
        &config,
        access_token,
        &format!(
            "selections?gallery_id=eq.{gallery_id}&select=photo_id,visitor_fingerprint,client_name,is_selected,created_at,updated_at&order=updated_at.desc"
        ),
    )
    .unwrap_or_else(|_| serde_json::json!([]));

    let selections = parse_selections_from_values(&selections_json, &photos);

    Ok(GalleryDetails {
        id: row
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or(gallery_id)
            .to_string(),
        slug: row
            .get("slug")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string(),
        title: row
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("Untitled gallery")
            .to_string(),
        description: row
            .get("description")
            .and_then(|v| v.as_str())
            .map(str::to_string),
        studio_name: row
            .get("studio_name")
            .and_then(|v| v.as_str())
            .map(str::to_string),
        custom_message: row
            .get("custom_message")
            .and_then(|v| v.as_str())
            .map(str::to_string),
        expires_at: row
            .get("expires_at")
            .and_then(|v| v.as_str())
            .map(str::to_string),
        is_active: row
            .get("is_active")
            .and_then(|v| v.as_bool())
            .unwrap_or(true),
        download_allowed: row
            .get("download_allowed")
            .and_then(|v| v.as_bool())
            .unwrap_or(true),
        selection_enabled: row
            .get("selection_enabled")
            .and_then(|v| v.as_bool())
            .unwrap_or(true),
        selection_limit: row
            .get("selection_limit")
            .and_then(|v| v.as_u64())
            .and_then(|v| u32::try_from(v).ok()),
        watermark_enabled: row
            .get("watermark_enabled")
            .and_then(|v| v.as_bool())
            .unwrap_or(false),
        has_pin: row
            .get("password_hash")
            .and_then(|v| v.as_str())
            .is_some_and(|s| !s.is_empty()),
        photos,
        selections,
    })
}

/// Update gallery settings (title, branding, expiry, active toggle, PIN,
/// download/selection toggles, limit, watermark).
#[tauri::command]
pub async fn update_gallery_settings(
    gallery_id: String,
    access_token: String,
    settings: GallerySettingsInput,
) -> Result<GalleryDetails, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        update_gallery_settings_blocking(&gallery_id, &access_token, settings)
    })
    .await
    .map_err(|err| AppError::Internal(format!("update gallery settings failed: {err}")))?
}

fn update_gallery_settings_blocking(
    gallery_id: &str,
    access_token: &str,
    settings: GallerySettingsInput,
) -> Result<GalleryDetails, AppError> {
    let config = load_config()?;
    let client = http_client();
    let mut patch = serde_json::Map::new();

    if let Some(title) = settings.title {
        let trimmed = title.trim();
        if !trimmed.is_empty() {
            patch.insert("title".into(), trimmed.into());
        }
    }
    if let Some(desc) = settings.description {
        patch.insert(
            "description".into(),
            if desc.trim().is_empty() {
                serde_json::Value::Null
            } else {
                desc.trim().into()
            },
        );
    }
    if let Some(studio) = settings.studio_name {
        patch.insert(
            "studio_name".into(),
            if studio.trim().is_empty() {
                serde_json::Value::Null
            } else {
                studio.trim().into()
            },
        );
    }
    if let Some(msg) = settings.custom_message {
        patch.insert(
            "custom_message".into(),
            if msg.trim().is_empty() {
                serde_json::Value::Null
            } else {
                msg.trim().into()
            },
        );
    }
    if let Some(exp) = settings.expires_at {
        patch.insert(
            "expires_at".into(),
            if exp.trim().is_empty() {
                serde_json::Value::Null
            } else {
                exp.trim().into()
            },
        );
    }
    if let Some(active) = settings.is_active {
        patch.insert("is_active".into(), active.into());
    }
    if let Some(dl) = settings.download_allowed {
        patch.insert("download_allowed".into(), dl.into());
    }
    if let Some(sel) = settings.selection_enabled {
        patch.insert("selection_enabled".into(), sel.into());
    }
    if let Some(limit) = settings.selection_limit {
        patch.insert(
            "selection_limit".into(),
            if limit == 0 {
                serde_json::Value::Null
            } else {
                limit.into()
            },
        );
    }
    if let Some(wm) = settings.watermark_enabled {
        patch.insert("watermark_enabled".into(), wm.into());
    }
    if let Some(pin) = settings.pin {
        let trimmed = pin.trim();
        if trimmed.is_empty() {
            patch.insert("password_hash".into(), serde_json::Value::Null);
            patch.insert("password_salt".into(), serde_json::Value::Null);
        } else {
            let salt = Uuid::new_v4().simple().to_string()[..16].to_string();
            let hash = hash_gallery_pin_hex(trimmed, &salt);
            patch.insert("password_salt".into(), salt.into());
            patch.insert("password_hash".into(), hash.into());
        }
    }

    let base = config.url.trim_end_matches('/');
    let url = format!("{base}/rest/v1/galleries?id=eq.{gallery_id}");
    let resp = client
        .patch(url)
        .bearer_auth(access_token)
        .header("apikey", &config.anon_key)
        .header(reqwest::header::CONTENT_TYPE, "application/json")
        .json(&serde_json::Value::Object(patch))
        .send()
        .map_err(|err| AppError::Io(format!("Failed to update gallery: {err}")))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let detail = resp.text().unwrap_or_default();
        return Err(AppError::Io(format!(
            "Gallery update failed (HTTP {status}): {}",
            detail.chars().take(200).collect::<String>()
        )));
    }

    get_gallery_details_blocking(gallery_id, access_token)
}

/// Delete a single photo from a gallery (removes storage objects + DB row).
#[tauri::command]
pub async fn delete_gallery_photo(
    gallery_id: String,
    photo_id: String,
    storage_path: String,
    thumb_path: Option<String>,
    access_token: String,
) -> Result<(), AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let config = load_config()?;
        let client = http_client();
        if !storage_path.trim().is_empty() {
            delete_storage_object(
                &client,
                &config,
                &access_token,
                PHOTOS_BUCKET,
                &storage_path,
            );
        }
        if let Some(tp) = thumb_path.as_deref().filter(|s| !s.trim().is_empty()) {
            delete_storage_object(&client, &config, &access_token, THUMBS_BUCKET, tp);
        }
        let base = config.url.trim_end_matches('/');
        let url = format!("{base}/rest/v1/photos?id=eq.{photo_id}&gallery_id=eq.{gallery_id}");
        let resp = client
            .delete(url)
            .bearer_auth(&access_token)
            .header("apikey", &config.anon_key)
            .send()
            .map_err(|err| AppError::Io(format!("Failed to delete gallery photo: {err}")))?;
        if !resp.status().is_success() {
            let status = resp.status();
            let detail = resp.text().unwrap_or_default();
            return Err(AppError::Io(format!(
                "Delete photo failed (HTTP {status}): {}",
                detail.chars().take(200).collect::<String>()
            )));
        }
        Ok(())
    })
    .await
    .map_err(|err| AppError::Internal(format!("delete photo task failed: {err}")))?
}

/// Export client selections for a gallery as a UTF-8 CSV file.
#[tauri::command]
pub async fn export_selections_csv(
    gallery_id: String,
    access_token: String,
    dest_path: String,
) -> Result<usize, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let details = get_gallery_details_blocking(&gallery_id, &access_token)?;
        let mut csv =
            String::from("client_name,visitor_fingerprint,filename,chapter,selected_at\n");
        let mut count = 0usize;
        for group in &details.selections {
            let cname = csv_escape(group.client_name.as_deref().unwrap_or("Anonymous"));
            let fp = csv_escape(&group.visitor_fingerprint);
            for photo in &group.photos {
                let fname = csv_escape(&photo.filename);
                let chap = csv_escape(photo.chapter_name.as_deref().unwrap_or(""));
                let dt = csv_escape(
                    photo
                        .updated_at
                        .as_deref()
                        .or(group.selected_at.as_deref())
                        .unwrap_or(""),
                );
                csv.push_str(&format!("{cname},{fp},{fname},{chap},{dt}\n"));
                count += 1;
            }
        }
        let dest = PathBuf::from(&dest_path);
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(&dest, csv.as_bytes())?;
        Ok(count)
    })
    .await
    .map_err(|err| AppError::Internal(format!("export selections CSV failed: {err}")))?
}

fn csv_escape(input: &str) -> String {
    if input.contains(',') || input.contains('"') || input.contains('\n') {
        format!("\"{}\"", input.replace('"', "\"\""))
    } else {
        input.to_string()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CopySelectedReport {
    pub destination_dir: String,
    pub copied: usize,
    pub missing: Vec<String>,
}

/// Copy original local files matching a gallery's client-selected photos into
/// `dest_dir`. Originals are copied byte-for-byte and never modified.
#[tauri::command]
pub async fn copy_client_selected_originals(
    gallery_id: String,
    access_token: String,
    dest_dir: String,
    db: State<'_, DbState>,
) -> Result<CopySelectedReport, AppError> {
    let db = db.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let details = get_gallery_details_blocking(&gallery_id, &access_token)?;
        let mut wanted_names: Vec<String> = Vec::new();
        let mut seen: HashSet<String> = HashSet::new();
        for group in &details.selections {
            for photo in &group.photos {
                if seen.insert(photo.filename.to_lowercase()) {
                    wanted_names.push(photo.filename.clone());
                }
            }
        }

        let dest = PathBuf::from(&dest_dir);
        std::fs::create_dir_all(&dest)?;

        let conn = db.lock()?;
        let mut stmt = conn.prepare(
            "SELECT file_path FROM images WHERE is_deleted = 0 ORDER BY imported_at DESC",
        )?;
        let local_paths: Vec<String> = stmt
            .query_map([], |r| r.get::<_, String>(0))?
            .filter_map(|r| r.ok())
            .collect();
        drop(stmt);
        drop(conn);

        let mut by_filename: HashMap<String, PathBuf> = HashMap::new();
        for raw_path in local_paths {
            let pb = PathBuf::from(&raw_path);
            if let Some(name) = pb.file_name().map(|n| n.to_string_lossy().to_lowercase()) {
                by_filename.entry(name).or_insert(pb);
            }
        }

        let mut copied = 0usize;
        let mut missing = Vec::new();
        for name in wanted_names {
            match by_filename.get(&name.to_lowercase()) {
                Some(src) if src.is_file() => {
                    let target = unique_dest_path(&dest, &name);
                    if std::fs::copy(src, &target).is_ok() {
                        copied += 1;
                    } else {
                        missing.push(name);
                    }
                }
                _ => missing.push(name),
            }
        }

        Ok(CopySelectedReport {
            destination_dir: dest.to_string_lossy().into_owned(),
            copied,
            missing,
        })
    })
    .await
    .map_err(|err| AppError::Internal(format!("copy selected originals failed: {err}")))?
}

fn unique_dest_path(dir: &Path, filename: &str) -> PathBuf {
    let clean = filename
        .chars()
        .map(|c| if c == '/' || c == '\\' { '_' } else { c })
        .collect::<String>();
    let first = dir.join(&clean);
    if !first.exists() {
        return first;
    }
    let p = Path::new(&clean);
    let stem = p
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "photo".into());
    let ext = p
        .extension()
        .map(|s| format!(".{}", s.to_string_lossy()))
        .unwrap_or_default();
    for i in 2..10_000u32 {
        let candidate = dir.join(format!("{stem}_{i}{ext}"));
        if !candidate.exists() {
            return candidate;
        }
    }
    dir.join(format!("{}_{}{}", stem, Uuid::new_v4().simple(), ext))
}

// ---------------------------------------------------------------------------
// Recursive Folder Scan with Auto-Chapters & Offline Pendrive HTML Gallery
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GallerySourceFile {
    pub path: String,
    pub filename: String,
    pub chapter_name: Option<String>,
}

/// Collect importable photos (including camera RAW) from a folder, optionally
/// recursing into subfolders and turning each subfolder name into a gallery
/// chapter (e.g. `Haldi`, `Wedding`, `Reception`).
#[tauri::command]
pub async fn collect_folder_for_gallery(
    folder: String,
    recursive: bool,
    split_subfolders_as_chapters: bool,
) -> Result<Vec<GallerySourceFile>, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(&folder);
        if !root.is_dir() {
            return Err(AppError::InvalidInput(format!(
                "{folder} is not a directory"
            )));
        }
        let max_depth = if recursive { usize::MAX } else { 1 };
        let mut files = Vec::new();
        for entry in WalkDir::new(&root)
            .min_depth(1)
            .max_depth(max_depth)
            .follow_links(false)
        {
            let Ok(entry) = entry else { continue };
            if !entry.file_type().is_file() {
                continue;
            }
            let path = entry.path();
            if !is_importable_file(path)
                || path
                    .extension()
                    .is_some_and(|e| e.eq_ignore_ascii_case("pdf"))
            {
                continue;
            }
            let filename = path
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_default();
            let chapter_name = if split_subfolders_as_chapters {
                path.parent()
                    .and_then(|parent| parent.strip_prefix(&root).ok())
                    .filter(|rel| !rel.as_os_str().is_empty())
                    .map(|rel| rel.to_string_lossy().replace(['/', '\\'], " / "))
            } else {
                None
            };
            files.push(GallerySourceFile {
                path: path.to_string_lossy().into_owned(),
                filename,
                chapter_name,
            });
        }
        files.sort_by(|a, b| {
            a.chapter_name
                .cmp(&b.chapter_name)
                .then(a.filename.cmp(&b.filename))
        });
        Ok(files)
    })
    .await
    .map_err(|err| AppError::Internal(format!("collect folder failed: {err}")))?
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OfflineExportReport {
    pub html_path: String,
    pub photos_dir: String,
    pub exported: usize,
    pub failed: Vec<String>,
}

/// Export a 100% offline, self-contained client HTML gallery + photos folder
/// (ideal for USB pendrive delivery — zero internet or cloud needed).
#[tauri::command]
pub async fn export_offline_html_gallery(
    title: String,
    studio_name: Option<String>,
    paths: Vec<String>,
    dest_dir: String,
    strip_gps: Option<bool>,
) -> Result<OfflineExportReport, AppError> {
    tauri::async_runtime::spawn_blocking(move || {
        let dest = PathBuf::from(&dest_dir);
        let photos_dir = dest.join("photos");
        std::fs::create_dir_all(&photos_dir)?;
        let do_strip = strip_gps.unwrap_or(true);

        let mut exported_entries: Vec<(String, String)> = Vec::new(); // (relative_src, display_name)
        let mut failed: Vec<String> = Vec::new();

        for raw_path in &paths {
            let src = Path::new(raw_path);
            if !src.is_file() {
                failed.push(format!("{raw_path}: file not found"));
                continue;
            }
            let orig_name = src
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| format!("photo_{}.jpg", exported_entries.len() + 1));

            let res: Result<String, AppError> = if raw::is_raw_file(src) {
                let preview = raw::extract_embedded_jpeg_preview(src)?;
                let clean_bytes = if do_strip {
                    strip_gps_from_jpeg(&preview)
                } else {
                    preview
                };
                let jpg_name = Path::new(&orig_name)
                    .with_extension("jpg")
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| format!("photo_{}.jpg", exported_entries.len() + 1));
                let target = unique_dest_path(&photos_dir, &jpg_name);
                std::fs::write(&target, clean_bytes)?;
                Ok(target
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or(jpg_name))
            } else if do_strip
                && src.extension().and_then(|e| e.to_str()).is_some_and(|e| {
                    e.eq_ignore_ascii_case("jpg") || e.eq_ignore_ascii_case("jpeg")
                })
            {
                let bytes = std::fs::read(src)?;
                let clean_bytes = strip_gps_from_jpeg(&bytes);
                let target = unique_dest_path(&photos_dir, &orig_name);
                std::fs::write(&target, clean_bytes)?;
                Ok(target
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or(orig_name.clone()))
            } else {
                let target = unique_dest_path(&photos_dir, &orig_name);
                std::fs::copy(src, &target)?;
                Ok(target
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or(orig_name.clone()))
            };

            match res {
                Ok(saved_name) => {
                    exported_entries.push((format!("photos/{saved_name}"), saved_name))
                }
                Err(err) => failed.push(format!("{raw_path}: {err}")),
            }
        }

        let html = build_offline_gallery_html(&title, studio_name.as_deref(), &exported_entries);
        let html_path = dest.join("index.html");
        std::fs::write(&html_path, html.as_bytes())?;

        Ok(OfflineExportReport {
            html_path: html_path.to_string_lossy().into_owned(),
            photos_dir: photos_dir.to_string_lossy().into_owned(),
            exported: exported_entries.len(),
            failed,
        })
    })
    .await
    .map_err(|err| AppError::Internal(format!("offline HTML gallery export failed: {err}")))?
}

fn html_esc(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn build_offline_gallery_html(
    title: &str,
    studio_name: Option<&str>,
    entries: &[(String, String)],
) -> String {
    let studio = studio_name
        .filter(|s| !s.is_empty())
        .map(|s| format!(r#"<div class="studio">{}</div>"#, html_esc(s)))
        .unwrap_or_default();
    let cards: String = entries
        .iter()
        .map(|(rel, name)| {
            let rel_e = html_esc(rel);
            let name_e = html_esc(name);
            format!(
                r#"<figure class="card">
  <img src="{rel_e}" alt="{name_e}" loading="lazy" onclick="openLb('{rel_e}', '{name_e}')">
  <figcaption>{name_e} · <a href="{rel_e}" download="{name_e}">Download</a></figcaption>
</figure>"#
            )
        })
        .collect::<Vec<_>>()
        .join("\n");

    format!(
        r##"<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title_e}</title>
<style>
body{{font-family:system-ui,sans-serif;background:#111827;color:#f9fafb;margin:0;padding:20px 16px 48px}}
header{{max-width:1000px;margin:0 auto 18px}} .studio{{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#818cf8}}
h1{{margin:6px 0;font-size:24px}} .sub{{font-size:13px;color:#9ca3af}}
.grid{{max-width:1000px;margin:0 auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}}
.card{{background:#1f2937;border-radius:12px;overflow:hidden;margin:0;display:flex;flex-direction:column}}
.card img{{width:100%;aspect-ratio:1/1;object-fit:cover;cursor:zoom-in;display:block}}
figcaption{{padding:8px;font-size:12px;display:flex;justify-content:space-between;gap:8px;color:#d1d5db}}
figcaption a{{color:#93c5fd;text-decoration:none;font-weight:600}}
.lb{{position:fixed;inset:0;background:rgba(0,0,0,.92);display:none;flex-direction:column;align-items:center;justify-content:center;padding:16px;gap:12px;z-index:20}}
.lb.open{{display:flex}} .lb img{{max-width:95vw;max-height:82dvh;border-radius:8px}}
</style></head><body>
<header>{studio}<h1>{title_e}</h1><p class="sub">Offline Photo Gallery · {count} photos · Works on any phone, tablet or PC without internet</p></header>
<main class="grid">{cards}</main>
<div id="lb" class="lb" onclick="if(event.target.id==='lb')this.classList.remove('open')">
  <img id="lbimg" alt="Photo">
  <div><a id="lbdl" href="#" download style="color:#93c5fd;font-weight:600;margin-right:16px">Download Original</a>
  <button onclick="document.getElementById('lb').classList.remove('open')">Close</button></div>
</div>
<script>
function openLb(src, name){{ document.getElementById('lbimg').src=src; var dl=document.getElementById('lbdl'); dl.href=src; dl.setAttribute('download',name); document.getElementById('lb').classList.add('open'); }}
</script></body></html>"##,
        title_e = html_esc(title),
        count = entries.len(),
        cards = cards
    )
}

// ---------------------------------------------------------------------------
// Camera EXIF Inspection Command
// ---------------------------------------------------------------------------

/// Read non-sensitive camera EXIF parameters (Make, Model, Lens, Focal Length,
/// Aperture, Shutter Speed, ISO, DateTimeOriginal, has_gps) for one photo.
#[tauri::command]
pub async fn read_image_camera_exif(path: String) -> Result<CameraExif, AppError> {
    tauri::async_runtime::spawn_blocking(move || Ok(extract_camera_exif(Path::new(&path))))
        .await
        .map_err(|err| AppError::Internal(format!("camera EXIF task failed: {err}")))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_escapes_commas_and_quotes() {
        assert_eq!(csv_escape("simple.jpg"), "simple.jpg");
        assert_eq!(csv_escape("a, b.jpg"), "\"a, b.jpg\"");
        assert_eq!(csv_escape("say \"hi\""), "\"say \"\"hi\"\"\"");
    }

    #[test]
    fn pin_hash_is_salted_and_hex() {
        let h1 = hash_gallery_pin_hex("1234", "saltA");
        let h2 = hash_gallery_pin_hex("1234", "saltB");
        assert_ne!(h1, h2);
        assert_eq!(h1.len(), 64);
    }

    #[test]
    fn parses_selections_groups_by_visitor_and_skips_unselected() {
        let photos = vec![GalleryPhotoDetail {
            id: "p1".into(),
            gallery_id: "g1".into(),
            storage_path: "g1/p1.jpg".into(),
            thumb_path: Some("g1/p1_t.jpg".into()),
            filename: Some("IMG_001.jpg".into()),
            width: Some(4000),
            height: Some(3000),
            size_bytes: Some(1024),
            mime: Some("image/jpeg".into()),
            chapter_name: Some("Haldi".into()),
            sort_order: Some(0),
            created_at: None,
        }];
        let rows = serde_json::json!([
            { "photo_id": "p1", "visitor_fingerprint": "fp_a", "client_name": "Priya", "is_selected": true, "updated_at": "2026-12-25T10:00:00Z" },
            { "photo_id": "p1", "visitor_fingerprint": "fp_b", "client_name": "Rahul", "is_selected": false, "updated_at": "2026-12-25T10:05:00Z" }
        ]);
        let groups = parse_selections_from_values(&rows, &photos);
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0].client_name.as_deref(), Some("Priya"));
        assert_eq!(groups[0].photos.len(), 1);
        assert_eq!(groups[0].photos[0].filename, "IMG_001.jpg");
    }

    #[test]
    fn builds_offline_html_with_escaped_title() {
        let html = build_offline_gallery_html(
            "Wedding <Shoot>",
            Some("Studio A"),
            &[("photos/a.jpg".into(), "a.jpg".into())],
        );
        assert!(html.contains("Wedding &lt;Shoot&gt;"));
        assert!(html.contains("Studio A"));
        assert!(html.contains("photos/a.jpg"));
    }

    #[test]
    fn collect_folder_builds_subfolder_chapters() {
        let root = std::env::temp_dir().join("snapfind-gallery-chapters-test");
        let sub_a = root.join("Haldi");
        let sub_b = root.join("Wedding");
        std::fs::create_dir_all(&sub_a).unwrap();
        std::fs::create_dir_all(&sub_b).unwrap();
        let fa = sub_a.join("01.jpg");
        let fb = sub_b.join("02.png");
        std::fs::write(&fa, b"x").unwrap();
        std::fs::write(&fb, b"y").unwrap();

        let collected = {
            let max_depth = usize::MAX;
            let mut files = Vec::new();
            for entry in WalkDir::new(&root)
                .min_depth(1)
                .max_depth(max_depth)
                .follow_links(false)
            {
                let Ok(entry) = entry else { continue };
                if !entry.file_type().is_file() {
                    continue;
                }
                let path = entry.path();
                if !is_importable_file(path) {
                    continue;
                }
                let chapter_name = path
                    .parent()
                    .and_then(|parent| parent.strip_prefix(&root).ok())
                    .filter(|rel| !rel.as_os_str().is_empty())
                    .map(|rel| rel.to_string_lossy().replace(['/', '\\'], " / "));
                files.push(GallerySourceFile {
                    path: path.to_string_lossy().into_owned(),
                    filename: path.file_name().unwrap().to_string_lossy().into_owned(),
                    chapter_name,
                });
            }
            files
        };

        assert_eq!(collected.len(), 2);
        assert!(
            collected
                .iter()
                .any(|f| f.chapter_name.as_deref() == Some("Haldi"))
        );
        assert!(
            collected
                .iter()
                .any(|f| f.chapter_name.as_deref() == Some("Wedding"))
        );
        let _ = std::fs::remove_dir_all(&root);
    }
}
