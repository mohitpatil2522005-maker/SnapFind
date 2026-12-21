//! Read-only photo browsing **outside** the library: pendrives, other drives and
//! any local folder the user points at.
//!
//! Nothing here indexes anything. The library only changes when the user presses
//! "Add to library" in the UI, which calls `commands::images::import_files`. That
//! keeps the promise of the rest of the app: photos stay where they are until the
//! user says otherwise.

use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use base64::Engine;
use serde::Serialize;

use crate::error::AppError;
use crate::utils::{is_supported_image, mime_type};

use ::image::ImageFormat;

/// Default number of previews returned per folder.
const DEFAULT_LIMIT: u32 = 200;
/// Hard cap so a huge camera folder cannot flood the UI.
const MAX_LIMIT: u32 = 500;
const THUMBNAIL_MAX_DIM: u32 = 256;
/// Decoding is the expensive part; refuse absurd files instead of thrashing.
const MAX_DECODE_BYTES: u64 = 60 * 1024 * 1024;
const MAX_DATA_URL_BYTES: u64 = 40 * 1024 * 1024;

/// A place the user can browse: a drive, a removable mount, or a home folder.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoLocation {
    pub path: String,
    /// Short human label (`E:`, `Pictures`, `USB`, …).
    pub label: String,
    /// `drive` | `removable` | `pictures` | `desktop` | `downloads`.
    pub kind: String,
}

/// One image file found outside the library.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalImage {
    pub path: String,
    pub name: String,
    pub size: i64,
    pub modified_at: i64,
}

/// One folder of an external location: sub-folders plus a page of images.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalListing {
    pub folder: String,
    pub parent: Option<String>,
    pub folders: Vec<String>,
    pub images: Vec<ExternalImage>,
    /// Total images in this folder (before paging).
    pub total: u32,
}

fn path_string(path: &Path) -> String {
    let text = path.to_string_lossy().into_owned();
    // `canonicalize` returns Windows verbatim paths (`\\?\C:\...`); users should
    // see normal paths in the breadcrumb and in file dialogs.
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{rest}");
    }
    text.strip_prefix(r"\\?\")
        .map(str::to_string)
        .unwrap_or(text)
}

fn label_for(path: &Path, kind: &str) -> String {
    if kind == "drive" {
        return path
            .to_string_lossy()
            .trim_end_matches(['\\', '/'])
            .to_string();
    }
    path.file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_else(|| path_string(path))
}

fn push_location(out: &mut Vec<PhotoLocation>, path: PathBuf, kind: &str) {
    if !path.is_dir() {
        return;
    }
    let text = path_string(&path);
    if out.iter().any(|known| known.path == text) {
        return;
    }
    out.push(PhotoLocation {
        label: label_for(&path, kind),
        path: text,
        kind: kind.to_string(),
    });
}

fn home_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    let key = "USERPROFILE";
    #[cfg(not(windows))]
    let key = "HOME";
    std::env::var_os(key).map(PathBuf::from)
}

#[cfg(windows)]
fn drive_roots() -> Vec<PathBuf> {
    (b'A'..=b'Z')
        .map(|letter| PathBuf::from(format!("{}:\\", letter as char)))
        .filter(|path| path.is_dir())
        .collect()
}

#[cfg(not(windows))]
fn drive_roots() -> Vec<PathBuf> {
    // Unix has no drive letters: removable media is covered by `removable_roots`.
    Vec::new()
}

/// Removable media mounts. Windows pendrives are drive letters, so this is
/// Linux/macOS only.
#[cfg(not(windows))]
fn removable_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    let mut bases: Vec<PathBuf> = vec![
        PathBuf::from("/media"),
        PathBuf::from("/run/media"),
        PathBuf::from("/Volumes"),
        PathBuf::from("/mnt"),
    ];
    if let Some(home) = home_dir() {
        let user = home
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        if !user.is_empty() {
            bases.push(PathBuf::from("/media").join(&user));
            bases.push(PathBuf::from("/run/media").join(&user));
        }
    }

    for base in bases {
        if !base.is_dir() {
            continue;
        }
        let Ok(entries) = std::fs::read_dir(&base) else {
            continue;
        };
        for entry in entries.flatten() {
            if entry.path().is_dir() {
                roots.push(entry.path());
            }
        }
    }
    roots
}

#[cfg(windows)]
fn removable_roots() -> Vec<PathBuf> {
    Vec::new()
}

/// Drives, removable media and the usual picture folders, in browsing order.
#[tauri::command]
pub fn list_photo_locations() -> Vec<PhotoLocation> {
    let mut out = Vec::new();

    // Pendrives first: they are the reason this view exists.
    for path in removable_roots() {
        push_location(&mut out, path, "removable");
    }
    for path in drive_roots() {
        push_location(&mut out, path, "drive");
    }
    if let Some(home) = home_dir() {
        for (name, kind) in [
            ("Pictures", "pictures"),
            ("Desktop", "desktop"),
            ("Downloads", "downloads"),
        ] {
            push_location(&mut out, home.join(name), kind);
        }
    }
    out
}

fn is_hidden_entry(name: &str) -> bool {
    let lowered = name.to_ascii_lowercase();
    name.starts_with('.')
        || matches!(
            lowered.as_str(),
            "$recycle.bin"
                | "system volume information"
                | "recovery"
                | "perflogs"
                | "config.msi"
                | "lost+found"
        )
}

fn modified_ms(meta: &std::fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as i64)
        .unwrap_or(0)
}

/// List the photos (and sub-folders) of one external folder, without indexing.
#[tauri::command]
pub fn list_external_images(
    folder: String,
    limit: Option<u32>,
    offset: Option<u32>,
) -> Result<ExternalListing, AppError> {
    let requested = PathBuf::from(folder.trim());
    if requested.as_os_str().is_empty() {
        return Err(AppError::InvalidInput("choose a folder first".into()));
    }
    if !requested.is_dir() {
        return Err(AppError::InvalidInput(format!(
            "{} is not a folder",
            requested.display()
        )));
    }
    let dir = requested
        .canonicalize()
        .map_err(|err| AppError::Io(format!("cannot open {}: {err}", requested.display())))?;

    let limit = limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT) as usize;
    let offset = offset.unwrap_or(0) as usize;

    let entries = std::fs::read_dir(&dir)
        .map_err(|err| AppError::Io(format!("cannot read {}: {err}", dir.display())))?;

    let mut images: Vec<ExternalImage> = Vec::new();
    let mut folders: Vec<String> = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if is_hidden_entry(&name) {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            folders.push(path_string(&path));
            continue;
        }
        if !is_supported_image(&path) {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        images.push(ExternalImage {
            name,
            path: path_string(&path),
            size: meta.len() as i64,
            modified_at: modified_ms(&meta),
        });
    }

    images.sort_by_key(|image| image.name.to_lowercase());
    folders.sort_by_key(|folder| folder.to_lowercase());
    let total = images.len() as u32;
    let images: Vec<ExternalImage> = images.into_iter().skip(offset).take(limit).collect();

    Ok(ExternalListing {
        folder: path_string(&dir),
        parent: dir.parent().map(path_string),
        folders,
        images,
        total,
    })
}

/// Validate a path the user asked us to preview.
fn checked_image_path(raw: &str) -> Result<PathBuf, AppError> {
    let path = PathBuf::from(raw.trim());
    if path.as_os_str().is_empty() {
        return Err(AppError::InvalidInput("no file was given".into()));
    }
    if !path.is_file() {
        return Err(AppError::NotFound(format!("{} is not a file", raw.trim())));
    }
    if !is_supported_image(&path) {
        return Err(AppError::InvalidInput(
            "that file type cannot be shown".into(),
        ));
    }
    let meta = std::fs::metadata(&path).map_err(|err| AppError::Io(err.to_string()))?;
    if meta.len() > MAX_DECODE_BYTES {
        return Err(AppError::InvalidInput(
            "that image is too large to preview".into(),
        ));
    }
    path.canonicalize()
        .map_err(|err| AppError::Io(err.to_string()))
}

fn data_url(mime: &str, bytes: &[u8]) -> String {
    let encoded = base64::engine::general_purpose::STANDARD.encode(bytes);
    format!("data:{mime};base64,{encoded}")
}

/// 256px JPEG thumbnail of an external file, as a data URL.
#[tauri::command]
pub async fn get_external_thumbnail(path: String) -> Result<String, AppError> {
    tauri::async_runtime::spawn_blocking(move || get_external_thumbnail_blocking(path))
        .await
        .map_err(|err| AppError::Internal(format!("external thumbnail task failed: {err}")))?
}

fn get_external_thumbnail_blocking(path: String) -> Result<String, AppError> {
    let file = checked_image_path(&path)?;
    let image = ::image::open(&file)?;
    let thumb = image.thumbnail(THUMBNAIL_MAX_DIM, THUMBNAIL_MAX_DIM);
    let mut buffer: Vec<u8> = Vec::new();
    thumb.write_to(&mut Cursor::new(&mut buffer), ImageFormat::Jpeg)?;
    Ok(data_url("image/jpeg", &buffer))
}

/// Full-size preview of an external file, as a data URL.
#[tauri::command]
pub async fn get_external_data_url(path: String) -> Result<String, AppError> {
    tauri::async_runtime::spawn_blocking(move || get_external_data_url_blocking(path))
        .await
        .map_err(|err| AppError::Internal(format!("external data url task failed: {err}")))?
}

fn get_external_data_url_blocking(path: String) -> Result<String, AppError> {
    let file = checked_image_path(&path)?;
    let bytes = std::fs::read(&file)?;
    if bytes.len() as u64 > MAX_DATA_URL_BYTES {
        return Err(AppError::InvalidInput(
            "that image is too large to preview".into(),
        ));
    }
    Ok(data_url(mime_type(&file), &bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use ::image::{Rgb, RgbImage};

    fn temp_dir(tag: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("snapfind-external-{tag}-{}", std::process::id()));
        std::fs::remove_dir_all(&dir).ok();
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_png(path: &Path) {
        RgbImage::from_fn(40, 30, |_, _| Rgb([10u8, 20, 30]))
            .save(path)
            .unwrap();
    }

    #[test]
    fn listing_keeps_images_and_folders_but_skips_noise() {
        let dir = temp_dir("list");
        write_png(&dir.join("b-photo.png"));
        write_png(&dir.join("A-photo.png"));
        std::fs::write(dir.join("notes.txt"), b"not a photo").unwrap();
        std::fs::write(dir.join(".hidden.png"), b"hidden").unwrap();
        std::fs::create_dir_all(dir.join("Trip")).unwrap();
        std::fs::create_dir_all(dir.join("$RECYCLE.BIN")).unwrap();

        let listing = list_external_images(path_string(&dir), None, None).unwrap();
        assert_eq!(listing.total, 2);
        let names: Vec<&str> = listing
            .images
            .iter()
            .map(|image| image.name.as_str())
            .collect();
        assert_eq!(names, vec!["A-photo.png", "b-photo.png"]);
        assert_eq!(listing.folders.len(), 1);
        assert!(listing.folders[0].ends_with("Trip"));
        assert!(listing.parent.is_some());

        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn listing_pages_and_rejects_non_folders() {
        let dir = temp_dir("page");
        for index in 0..5 {
            write_png(&dir.join(format!("p{index}.png")));
        }

        let page = list_external_images(path_string(&dir), Some(2), Some(2)).unwrap();
        assert_eq!(page.total, 5);
        assert_eq!(page.images.len(), 2);
        assert_eq!(page.images[0].name, "p2.png");

        // A regular file is not a folder.
        assert!(list_external_images(path_string(&dir.join("p0.png")), None, None).is_err());

        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn thumbnails_and_previews_come_back_as_data_urls() {
        let dir = temp_dir("thumb");
        let file = dir.join("photo.png");
        write_png(&file);

        let thumb = get_external_thumbnail_blocking(path_string(&file)).unwrap();
        assert!(thumb.starts_with("data:image/jpeg;base64,"));

        let preview = get_external_data_url_blocking(path_string(&file)).unwrap();
        assert!(preview.starts_with("data:image/png;base64,"));

        assert!(get_external_thumbnail_blocking(path_string(&dir.join("missing.png"))).is_err());

        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn windows_verbatim_paths_are_displayed_plainly() {
        if cfg!(windows) {
            assert_eq!(path_string(Path::new(r"\\?\E:\Trip")), r"E:\Trip");
            assert_eq!(
                path_string(Path::new(r"\\?\UNC\nas\photos")),
                r"\\nas\photos"
            );
        }
        assert_eq!(path_string(Path::new("/Volumes/USB")), "/Volumes/USB");
    }

    #[test]
    fn picture_folders_are_only_listed_when_they_exist() {
        let locations = list_photo_locations();
        for location in &locations {
            assert!(Path::new(&location.path).is_dir());
            assert!(!location.label.is_empty());
        }
    }
}
