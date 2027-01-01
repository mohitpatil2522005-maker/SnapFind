//! Fast Camera RAW embedded-JPEG preview extraction (`.cr2`, `.cr3`, `.nef`,
//! `.arw`, `.dng`, `.raf`, `.orf`, `.rw2`).
//!
//! Why this exists: professional photographers shoot DSLR/mirrorless RAW files
//! whose sensor data is proprietary and 25–80 MB each. Almost every camera
//! embeds one or more full-resolution JPEG previews inside the RAW container
//! (TIFF/ISO-BMFF/RIFF). Extracting that largest valid JPEG in pure Rust lets
//! SnapFind display thumbnails, read EXIF camera settings, and upload web-safe
//! previews without adding heavy C dependencies or modifying the original RAW
//! file on disk.

use std::io::Cursor;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::error::AppError;

/// Supported camera RAW extensions handled by this module.
/// Kept separate from `SUPPORTED_EXTENSIONS` (which must match the `image`
/// crate's compiled decoders — guarded by `every_supported_extension_is_decodable`).
pub const RAW_EXTENSIONS: &[&str] = &["cr2", "cr3", "nef", "arw", "dng", "raf", "orf", "rw2"];

/// Safety ceiling when scanning a RAW file for embedded JPEG previews.
const MAX_RAW_SCAN_BYTES: u64 = 128 * 1024 * 1024;

/// Returns true when `path` has a recognized camera RAW extension.
pub fn is_raw_file(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| RAW_EXTENSIONS.contains(&ext.to_lowercase().as_str()))
        .unwrap_or(false)
}

/// Read embedded JPEG bytes from a camera RAW container (in memory slice).
/// Scans for JPEG SOI (`FF D8 FF`) markers followed by valid decodable JPEG
/// streams, returning the largest decodable JPEG payload found.
pub fn find_largest_embedded_jpeg(bytes: &[u8]) -> Option<Vec<u8>> {
    let len = bytes.len();
    if len < 16 {
        return None;
    }

    let mut best: Option<Vec<u8>> = None;
    let mut best_len: usize = 0;
    let mut i = 0usize;

    while i + 3 < len {
        // JPEG SOI (0xFF 0xD8) + valid marker prefix (0xFF)
        if bytes[i] == 0xFF && bytes[i + 1] == 0xD8 && bytes[i + 2] == 0xFF {
            if let Some(jpeg_end) = find_jpeg_eoi(bytes, i) {
                let candidate_len = jpeg_end - i;
                if candidate_len > best_len && candidate_len >= 1024 {
                    let slice = &bytes[i..jpeg_end];
                    // Confirm the image crate can decode this candidate before
                    // treating it as the camera preview.
                    let decodable = ::image::ImageReader::new(Cursor::new(slice))
                        .with_guessed_format()
                        .ok()
                        .and_then(|r| r.into_dimensions().ok())
                        .is_some_and(|(w, h)| w >= 64 && h >= 64);
                    if decodable {
                        best_len = candidate_len;
                        best = Some(slice.to_vec());
                    }
                }
                // Advance past this candidate to keep scanning for a larger preview.
                i = jpeg_end;
                continue;
            }
        }
        i += 1;
    }

    best
}

/// Walk JPEG markers from `start` (pointing at `FF D8`) to find the matching
/// EOI (`FF D9`) without being fooled by `FF D9` inside Huffman entropy data.
fn find_jpeg_eoi(bytes: &[u8], start: usize) -> Option<usize> {
    let len = bytes.len();
    let mut pos = start + 2;

    while pos + 1 < len {
        // Scan markers until SOS (FF DA)
        while pos < len && bytes[pos] != 0xFF {
            pos += 1;
        }
        while pos < len && bytes[pos] == 0xFF {
            pos += 1;
        }
        if pos >= len {
            return None;
        }
        let marker = bytes[pos];
        pos += 1;

        // EOI before SOS
        if marker == 0xD9 {
            return Some(pos);
        }
        // Standalone markers (TEM, RST0..RST7, SOI)
        if marker == 0x01 || (0xD0..=0xD8).contains(&marker) {
            continue;
        }
        if pos + 2 > len {
            return None;
        }
        let seg_len = u16::from_be_bytes([bytes[pos], bytes[pos + 1]]) as usize;
        if seg_len < 2 || pos + seg_len > len {
            return None;
        }
        pos += seg_len;

        // Start of Scan (FF DA): scan entropy-coded bytes until non-stuffed FF Dx/D9.
        if marker == 0xDA {
            while pos + 1 < len {
                if bytes[pos] == 0xFF
                    && bytes[pos + 1] != 0x00
                    && !(0xD0..=0xD7).contains(&bytes[pos + 1])
                {
                    if bytes[pos + 1] == 0xD9 {
                        return Some(pos + 2);
                    }
                    // Next marker segment (e.g. progressive JPEG DHT/DAC between scans)
                    break;
                }
                pos += 1;
            }
        }
    }

    None
}

/// Extract the largest embedded JPEG preview from a camera RAW file on disk.
pub fn extract_embedded_jpeg_preview(path: &Path) -> Result<Vec<u8>, AppError> {
    let meta = std::fs::metadata(path)?;
    if meta.len() > MAX_RAW_SCAN_BYTES {
        return Err(AppError::InvalidInput(format!(
            "RAW file exceeds {} MB safety limit",
            MAX_RAW_SCAN_BYTES / (1024 * 1024)
        )));
    }
    let bytes = std::fs::read(path)?;
    find_largest_embedded_jpeg(&bytes).ok_or_else(|| {
        AppError::Image(format!(
            "no embedded JPEG preview found in RAW file {}",
            path.display()
        ))
    })
}

/// Summary returned when inspecting a camera RAW file.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RawPreviewInfo {
    pub width: u32,
    pub height: u32,
    pub preview_bytes: u64,
    pub file_size: u64,
    pub is_raw: bool,
}

/// Probe dimensions and preview size of a camera RAW file without full demosaic.
pub fn probe_raw_file(path: &Path) -> Result<RawPreviewInfo, AppError> {
    let file_size = std::fs::metadata(path)?.len();
    let jpeg = extract_embedded_jpeg_preview(path)?;
    let (width, height) = ::image::ImageReader::new(Cursor::new(&jpeg))
        .with_guessed_format()?
        .into_dimensions()?;
    let orient = crate::utils::exif::orientation(path);
    let (dw, dh) = if (5..=8).contains(&orient) {
        (height, width)
    } else {
        (width, height)
    };
    Ok(RawPreviewInfo {
        width: dw,
        height: dh,
        preview_bytes: jpeg.len() as u64,
        file_size,
        is_raw: true,
    })
}

/// Render a JPEG thumbnail from a camera RAW file's embedded preview.
pub fn generate_raw_thumbnail_jpeg(
    path: &Path,
    max_dim: u32,
    quality: u8,
) -> Result<(Vec<u8>, u32, u32), AppError> {
    let jpeg = extract_embedded_jpeg_preview(path)?;
    let reader = ::image::ImageReader::new(Cursor::new(&jpeg)).with_guessed_format()?;
    let img = reader.decode()?;
    let orient = crate::utils::exif::orientation(path);
    let oriented = crate::utils::exif::apply_orientation(img, orient);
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

#[cfg(test)]
mod tests {
    use super::*;
    use ::image::{ImageFormat, Rgb, RgbImage};

    #[test]
    fn identifies_camera_raw_extensions() {
        assert!(is_raw_file(Path::new("DSC_0001.NEF")));
        assert!(is_raw_file(Path::new("IMG_4201.CR2")));
        assert!(is_raw_file(Path::new("DSC8842.ARW")));
        assert!(is_raw_file(Path::new("shot.dng")));
        assert!(!is_raw_file(Path::new("photo.jpg")));
    }

    #[test]
    fn extracts_embedded_jpeg_from_synthetic_raw_container() {
        let mut jpeg_buf = Vec::new();
        let img = RgbImage::from_fn(128, 96, |x, _| Rgb([(x as u8).wrapping_mul(2), 100, 150]));
        ::image::DynamicImage::ImageRgb8(img)
            .write_to(&mut Cursor::new(&mut jpeg_buf), ImageFormat::Jpeg)
            .unwrap();
        assert!(jpeg_buf.len() >= 100);

        // Pad above 1024 bytes with dummy comment/container header like a TIFF RAW.
        let mut fake_raw = vec![0u8; 2048];
        fake_raw.extend_from_slice(b"FUJIFILMCCD-RAW");
        fake_raw.extend_from_slice(&jpeg_buf);
        fake_raw.extend_from_slice(&[0u8; 128]);

        let extracted =
            find_largest_embedded_jpeg(&fake_raw).expect("should extract embedded JPEG");
        let (w, h) = ::image::ImageReader::new(Cursor::new(&extracted))
            .with_guessed_format()
            .unwrap()
            .into_dimensions()
            .unwrap();
        assert_eq!((w, h), (128, 96));
    }
}
