//! Utility modules: hashing, image processing, EXIF metadata.

pub mod exif;
pub mod file_state;
pub mod hash;
pub mod image;
pub mod logging;
pub mod pdf;
pub mod raw;

use std::path::Path;

/// Extensions we can decode (`image` crate). HEIC/HEIF needs a platform
/// binding and is a follow-up (docs/implementation-plan.md Week 1).
///
/// The crate's codec features in `Cargo.toml` must match this list. They
/// drifted once: the list advertised gif/bmp/tif/tiff while the crate was
/// compiled with png/jpeg/webp only, and the first GIF or TIFF in an
/// imported folder aborted the whole import with "This image could not be
/// processed." `every_supported_extension_is_decodable` in `utils/image.rs`
/// fails the build if they ever drift apart again.
pub const SUPPORTED_EXTENSIONS: &[&str] =
    &["jpg", "jpeg", "png", "webp", "gif", "bmp", "tif", "tiff"];

pub fn is_supported_image(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| {
            let ext = ext.to_lowercase();
            SUPPORTED_EXTENSIONS.contains(&ext.as_str())
        })
        .unwrap_or(false)
}

/// PDFs index through their text layer (`utils/pdf.rs`), not the image
/// codecs, so they are deliberately absent from `SUPPORTED_EXTENSIONS`.
pub fn is_pdf(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.eq_ignore_ascii_case("pdf"))
        .unwrap_or(false)
}

/// Everything folder/file import accepts: decodable images, camera RAW
/// (via embedded JPEG preview), plus PDFs.
pub fn is_importable_file(path: &Path) -> bool {
    is_supported_image(path) || raw::is_raw_file(path) || is_pdf(path)
}

pub fn mime_type(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default()
        .as_str()
    {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "tif" | "tiff" => "image/tiff",
        "heic" => "image/heic",
        "heif" => "image/heif",
        "cr2" => "image/x-canon-cr2",
        "cr3" => "image/x-canon-cr3",
        "nef" => "image/x-nikon-nef",
        "arw" => "image/x-sony-arw",
        "dng" => "image/x-adobe-dng",
        "raf" => "image/x-fuji-raf",
        "orf" => "image/x-olympus-orf",
        "rw2" => "image/x-panasonic-rw2",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    }
}

/// Classify the source of an image from its path (docs/database-plan.md
/// `images.source`): screenshot folders win, everything else is an import.
pub fn classify_source(path: &Path) -> &'static str {
    let looks_like_screenshot = path.components().any(|component| {
        component
            .as_os_str()
            .to_string_lossy()
            .to_lowercase()
            .contains("screenshot")
    });
    if looks_like_screenshot {
        "screenshot"
    } else {
        "import"
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn supported_extensions() {
        assert!(is_supported_image(Path::new("/a/b.PNG")));
        assert!(is_supported_image(Path::new("/a/b.jpeg")));
        assert!(!is_supported_image(Path::new("/a/b.heic")));
        assert!(!is_supported_image(Path::new("/a/b.txt")));
    }

    #[test]
    fn mime_types() {
        assert_eq!(mime_type(Path::new("x.jpg")), "image/jpeg");
        assert_eq!(mime_type(Path::new("x.PNG")), "image/png");
        assert_eq!(mime_type(Path::new("x")), "application/octet-stream");
    }

    #[test]
    fn classifies_screenshots() {
        assert_eq!(
            classify_source(&PathBuf::from("C:/Users/x/Pictures/Screenshots/a.png")),
            "screenshot"
        );
        assert_eq!(
            classify_source(&PathBuf::from("/home/x/Downloads/a.png")),
            "import"
        );
    }
}
