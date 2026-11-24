//! Thumbnail generation (256px max, JPEG) and cheap dimension probing.
//!
//! The module is named `image`, so the external crate is referenced with a
//! leading `::` to avoid ambiguity.

use std::path::Path;

use ::image::{ImageFormat, ImageReader};

use crate::error::AppError;

pub const THUMBNAIL_MAX_DIM: u32 = 256;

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
    let (width, height) = probe_dimensions(path)?;
    let size = std::fs::metadata(path)?.len();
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
    Ok((width, height))
}

/// Write a JPEG thumbnail (max dimension `max_dim`, aspect preserved).
pub fn generate_thumbnail(path: &Path, dest: &Path, max_dim: u32) -> Result<(), AppError> {
    let reader = ImageReader::open(path)
        .map_err(AppError::from)?
        .with_guessed_format()
        .map_err(AppError::from)?;
    let img = reader.decode()?;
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
