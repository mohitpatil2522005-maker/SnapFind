//! Thumbnail generation (256px max, JPEG) and cheap dimension probing.
//!
//! The module is named `image`, so the external crate is referenced with a
//! leading `::` to avoid ambiguity.

use std::path::Path;

use ::image::ImageFormat;

use crate::error::AppError;

pub const THUMBNAIL_MAX_DIM: u32 = 256;

/// (width, height, file_size) without decoding the full image.
pub fn probe(path: &Path) -> Result<(u32, u32, u64), AppError> {
    let (width, height) = ::image::image_dimensions(path)?;
    let size = std::fs::metadata(path)?.len();
    Ok((width, height, size))
}

/// Write a JPEG thumbnail (max dimension `max_dim`, aspect preserved).
pub fn generate_thumbnail(path: &Path, dest: &Path, max_dim: u32) -> Result<(), AppError> {
    let img = ::image::open(path)?;
    let thumb = img.thumbnail(max_dim, max_dim);
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent)?;
    }
    thumb.save_with_format(dest, ImageFormat::Jpeg)?;
    Ok(())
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
}
