//! Thumbnail generation (256px max, JPEG) and cheap dimension probing.
//!
//! The module is named `image`, so the external crate is referenced with a
//! leading `::` to avoid ambiguity.

use std::path::Path;

use ::image::{ImageFormat, ImageReader};

use crate::error::AppError;

pub const THUMBNAIL_MAX_DIM: u32 = 256;

/// Safety ceilings enforced before any full decode (see Phase 0 input
/// limits in docs/improvement-roadmap-hinglish.md). A tiny file can claim
/// gigapixel dimensions (a decompression bomb), so the pixel count — not
/// just the byte size — is bounded. Import reports these files as
/// per-file failures instead of aborting the whole folder.
pub const MAX_IMAGE_PIXELS: u64 = 50_000_000;
pub const MAX_IMAGE_FILE_BYTES: u64 = 256 * 1024 * 1024;

fn ensure_within_limits(width: u32, height: u32, file_size: Option<u64>) -> Result<(), AppError> {
    if (width as u64) * (height as u64) > MAX_IMAGE_PIXELS {
        return Err(AppError::InvalidInput(format!(
            "image dimensions {width}x{height} exceed the 50-megapixel safety limit"
        )));
    }
    if let Some(size) = file_size {
        if size > MAX_IMAGE_FILE_BYTES {
            return Err(AppError::InvalidInput(format!(
                "image file is too large ({size} bytes, limit {MAX_IMAGE_FILE_BYTES})"
            )));
        }
    }
    Ok(())
}

/// (width, height, file_size) without decoding the full image.
///
/// The format is taken from the file's *content* when the content can be
/// identified, and from the extension otherwise. Real photo folders routinely
/// contain files whose extension lies about their bytes (a HEIC or AVIF
/// payload saved as `.jpg`, a PNG saved as `.jpeg`, a screenshot exported as
/// `.tif`). Decoding strictly by extension rejected those with
/// `ImageError::Unsupported`, which — because the caller propagated the error
/// with `?` — aborted the *entire* folder import with "This image could not
/// be processed.".
pub fn probe(path: &Path) -> Result<(u32, u32, u64), AppError> {
    if crate::utils::raw::is_raw_file(path) {
        let info = crate::utils::raw::probe_raw_file(path)?;
        ensure_within_limits(info.width, info.height, Some(info.file_size))?;
        return Ok((info.width, info.height, info.file_size));
    }
    let (width, height) = probe_dimensions(path)?;
    let size = std::fs::metadata(path)?.len();
    ensure_within_limits(width, height, Some(size))?;
    Ok((width, height, size))
}

/// (width, height) without decoding the full image.
fn probe_dimensions(path: &Path) -> Result<(u32, u32), AppError> {
    let reader = ImageReader::open(path)
        .map_err(AppError::from)?
        // Content-based detection wins; `with_guessed_format` keeps the
        // extension-based format when the bytes are not recognised.
        .with_guessed_format()
        .map_err(AppError::from)?;
    let (width, height) = reader.into_dimensions()?;
    // Display dimensions honour EXIF orientation: values 5-8 transpose the
    // image, swapping width and height.
    if (5..=8).contains(&crate::utils::exif::orientation(path)) {
        Ok((height, width))
    } else {
        Ok((width, height))
    }
}

/// Write a JPEG thumbnail (max dimension `max_dim`, aspect preserved).
pub fn generate_thumbnail(path: &Path, dest: &Path, max_dim: u32) -> Result<(), AppError> {
    if crate::utils::raw::is_raw_file(path) {
        let (thumb_bytes, _, _) =
            crate::utils::raw::generate_raw_thumbnail_jpeg(path, max_dim, 82)?;
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(dest, thumb_bytes)?;
        return Ok(());
    }
    // Cheap header probe first: never decode an oversized image just to
    // shrink it (the import path probes too, but external-image thumbnail
    // requests arrive without one).
    let (width, height) = probe_dimensions(path)?;
    ensure_within_limits(width, height, None)?;
    let reader = ImageReader::open(path)
        .map_err(AppError::from)?
        .with_guessed_format()
        .map_err(AppError::from)?;
    let img = reader.decode()?;
    // Phone photos store pixels sideways with an EXIF orientation tag;
    // thumbnails must apply it or the library grid shows rotated photos.
    let img = crate::utils::exif::apply_orientation(img, crate::utils::exif::orientation(path));
    let thumb = img.thumbnail(max_dim, max_dim);
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent)?;
    }
    thumb.save_with_format(dest, ImageFormat::Jpeg)?;
    Ok(())
}

/// Write a small image in `format` to `path` (test helper).
#[cfg(test)]
fn write_fixture(path: &Path, format: ImageFormat) {
    use ::image::DynamicImage;

    let file = std::fs::File::create(path).unwrap();
    let mut writer = std::io::BufWriter::new(file);
    DynamicImage::new_rgb8(8, 6)
        .write_to(&mut writer, format)
        .unwrap();
}

#[cfg(test)]
mod tests {
    use super::*;
    use ::image::{Rgb, RgbImage};

    fn temp_dir() -> std::path::PathBuf {
        let dir = std::env::temp_dir().join("snapfind-image-test");
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn thumbnail_respects_max_dimension() {
        let dir = temp_dir();
        let src = dir.join("big.png");
        let dest = dir.join("thumb.jpg");
        RgbImage::from_fn(2000, 1000, |_, _| Rgb([200u8, 100, 50]))
            .save(&src)
            .unwrap();

        generate_thumbnail(&src, &dest, THUMBNAIL_MAX_DIM).unwrap();
        let (w, h) = ::image::image_dimensions(&dest).unwrap();
        assert!(w <= THUMBNAIL_MAX_DIM && h <= THUMBNAIL_MAX_DIM);
        assert_eq!(w, THUMBNAIL_MAX_DIM, "long edge hits the max dimension");
        assert_eq!(h, THUMBNAIL_MAX_DIM / 2);

        std::fs::remove_file(&src).ok();
        std::fs::remove_file(&dest).ok();
    }

    #[test]
    fn probe_reports_dimensions_and_size() {
        let dir = temp_dir();
        let src = dir.join("small.png");
        RgbImage::from_fn(64, 32, |_, _| Rgb([0, 0, 0]))
            .save(&src)
            .unwrap();
        let (w, h, size) = probe(&src).unwrap();
        assert_eq!((w, h), (64, 32));
        assert!(size > 0);
        std::fs::remove_file(&src).ok();
    }

    #[test]
    fn corrupt_image_is_image_error() {
        let dir = temp_dir();
        let src = dir.join("corrupt.png");
        std::fs::write(&src, b"not an image").unwrap();
        let err = generate_thumbnail(&src, &dir.join("x.jpg"), 256).unwrap_err();
        assert!(matches!(err, AppError::Image(_)) || matches!(err, AppError::Io(_)));
        std::fs::remove_file(&src).ok();
    }

    /// Regression test for the import that died with "This image could not be
    /// processed." after ~900 files.
    ///
    /// `SUPPORTED_EXTENSIONS` advertised gif/bmp/tif/tiff while the `image`
    /// crate was compiled with png/jpeg/webp only. The `image` crate gates its
    /// decoders behind cargo features, so `probe()` failed with
    /// `ImageError::Unsupported` on the first GIF or TIFF in a folder — and
    /// because the import propagated that error with `?`, one such file threw
    /// away every image indexed before it.
    ///
    /// This test fails whenever the extension list and the crate's codec
    /// features drift apart again.
    #[test]
    fn every_supported_extension_is_decodable() {
        for ext in crate::utils::SUPPORTED_EXTENSIONS {
            let format = ImageFormat::from_extension(ext)
                .unwrap_or_else(|| panic!("no image format is known for extension .{ext}"));
            let dir = temp_dir();
            let path = dir.join(format!("probe-test.{ext}"));
            write_fixture(&path, format);
            let probed = probe(&path);
            std::fs::remove_file(&path).ok();
            let (width, height, size) =
                probed.unwrap_or_else(|err| panic!("the image crate cannot decode .{ext}: {err}"));
            assert_eq!((width, height), (8, 6), "wrong dimensions for .{ext}");
            assert!(size > 0, "wrong file size for .{ext}");
        }
    }

    /// Build a JPEG whose EXIF orientation tag says 6 (rotate 90° CW to
    /// display). The image crate ignores APP1 segments, so inserting one
    /// after SOI yields a stored-sideways photo like a phone camera writes.
    fn jpeg_with_orientation(path: &Path, orientation: u16, width: u32, height: u32) {
        let mut jpeg = Vec::new();
        RgbImage::from_fn(width, height, |_, _| Rgb([10, 20, 30]))
            .write_to(&mut std::io::Cursor::new(&mut jpeg), ImageFormat::Jpeg)
            .unwrap();
        assert_eq!(&jpeg[0..2], &[0xFF, 0xD8], "expected SOI");
        let mut app1: Vec<u8> = Vec::new();
        app1.extend_from_slice(b"Exif\0\0");
        app1.extend_from_slice(&[0x49, 0x49, 0x2A, 0x00]); // II, magic 42
        app1.extend_from_slice(&8u32.to_le_bytes()); // IFD offset
        app1.extend_from_slice(&1u16.to_le_bytes()); // one entry
        app1.extend_from_slice(&0x0112u16.to_le_bytes()); // Orientation tag
        app1.extend_from_slice(&3u16.to_le_bytes()); // SHORT
        app1.extend_from_slice(&1u32.to_le_bytes()); // count
        app1.extend_from_slice(&orientation.to_le_bytes());
        app1.extend_from_slice(&[0, 0]); // value padding
        app1.extend_from_slice(&0u32.to_le_bytes()); // next IFD
        let seg_len = (app1.len() + 2) as u16;
        let mut out = Vec::new();
        out.extend_from_slice(&jpeg[0..2]);
        out.extend_from_slice(&[0xFF, 0xE1]);
        out.extend_from_slice(&seg_len.to_be_bytes());
        out.extend_from_slice(&app1);
        out.extend_from_slice(&jpeg[2..]);
        std::fs::write(path, out).unwrap();
    }

    #[test]
    fn exif_orientation_applies_to_thumbnail_and_probe() {
        let dir = temp_dir();
        let src = dir.join("sideways.jpg");
        jpeg_with_orientation(&src, 6, 200, 100);
        assert_eq!(crate::utils::exif::orientation(&src), 6);

        // Stored 200x100 rotated 90° CW displays as 100x200.
        let (w, h, _) = probe(&src).unwrap();
        assert_eq!((w, h), (100, 200));

        let dest = dir.join("sideways-thumb.jpg");
        generate_thumbnail(&src, &dest, THUMBNAIL_MAX_DIM).unwrap();
        let (tw, th) = ::image::image_dimensions(&dest).unwrap();
        // thumbnail() scales the long edge to 256 preserving aspect:
        // oriented 100x200 -> 128x256 (stored-sideways would be 256x128).
        assert_eq!((tw, th), (128, 256), "thumbnail must be display-oriented");

        std::fs::remove_file(&src).ok();
        std::fs::remove_file(&dest).ok();
    }

    #[test]
    fn oversized_dimensions_and_files_are_rejected() {
        // 8000x8000 = 64MP: over the 50MP ceiling even though the file
        // itself could be a few hundred KB (decompression-bomb shape).
        assert!(ensure_within_limits(8000, 8000, None).is_err());
        // 8000x6000 = 48MP: a large phone photo, allowed.
        assert!(ensure_within_limits(8000, 6000, Some(1024)).is_ok());
        assert!(ensure_within_limits(100, 100, Some(MAX_IMAGE_FILE_BYTES + 1)).is_err());
        assert!(ensure_within_limits(100, 100, Some(MAX_IMAGE_FILE_BYTES)).is_ok());
    }

    /// A file whose extension lies about its content must still be usable:
    /// user folders are full of PNGs named `.jpg` and vice versa.
    #[test]
    fn probe_detects_format_from_content() {
        let dir = temp_dir();
        let path = dir.join("mislabelled.jpg");
        write_fixture(&path, ImageFormat::Png);
        let probed = probe(&path);
        std::fs::remove_file(&path).ok();
        let (width, height, _) = probed.expect("a PNG named .jpg must still be probed");
        assert_eq!((width, height), (8, 6));
    }
}
