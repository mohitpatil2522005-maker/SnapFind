//! EXIF extraction (`images.metadata` JSON), camera shooting parameters,
//! GPS privacy stripping, and file-date resolution.

use std::path::Path;

use exif::{Context, In, Tag};
use serde::{Deserialize, Serialize};

/// Non-GPS camera shooting parameters extracted from EXIF for photographers.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CameraExif {
    pub make: Option<String>,
    pub model: Option<String>,
    pub lens: Option<String>,
    pub focal_length: Option<String>,
    pub aperture: Option<f64>,
    pub shutter_speed: Option<String>,
    pub iso: Option<u32>,
    pub taken_at: Option<String>,
    pub has_gps: bool,
}

fn clean_display(value: String) -> Option<String> {
    let trimmed = value
        .trim()
        .trim_matches('"')
        .trim_matches('\0')
        .trim()
        .to_string();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}

/// Extract photographer camera settings (Make, Model, Lens, Focal Length,
/// Aperture, Shutter Speed, ISO, DateTimeOriginal, and whether GPS is present).
/// Missing EXIF is not an error — returns default empty `CameraExif`.
pub fn extract_camera_exif(path: &Path) -> CameraExif {
    let Ok(file) = std::fs::File::open(path) else {
        return CameraExif::default();
    };
    let mut reader = std::io::BufReader::new(file);
    let Ok(exif) = exif::Reader::new().read_from_container(&mut reader) else {
        return CameraExif::default();
    };

    let ascii_field = |tag: Tag| -> Option<String> {
        exif.get_field(tag, In::PRIMARY)
            .and_then(|f| datetime_string(&f.value))
            .and_then(clean_display)
    };

    let make = ascii_field(Tag::Make);
    let model = ascii_field(Tag::Model);
    let lens = exif
        .get_field(Tag::LensModel, In::PRIMARY)
        .and_then(|f| clean_display(f.display_value().to_string()));

    let focal_length = exif
        .get_field(Tag::FocalLength, In::PRIMARY)
        .and_then(|f| clean_display(f.display_value().to_string()));

    let aperture = exif.get_field(Tag::FNumber, In::PRIMARY).and_then(|f| {
        let raw = f.display_value().to_string();
        let cleaned = raw.trim().trim_start_matches(['f', 'F']).trim();
        cleaned
            .split_whitespace()
            .next()
            .and_then(|part| part.parse::<f64>().ok())
    });

    let shutter_speed = exif
        .get_field(Tag::ExposureTime, In::PRIMARY)
        .and_then(|f| {
            let raw = f.display_value().to_string();
            let cleaned = raw.trim().trim_end_matches(" s").trim().to_string();
            if cleaned.is_empty() {
                None
            } else {
                Some(cleaned)
            }
        });

    let iso = exif
        .get_field(Tag::PhotographicSensitivity, In::PRIMARY)
        .or_else(|| exif.get_field(Tag::ISOSpeed, In::PRIMARY))
        .and_then(|f| f.value.get_uint(0))
        .and_then(|v| u32::try_from(v).ok());

    let taken_at = ascii_field(Tag::DateTimeOriginal);
    // `Tag::GPSInfoIFDPointer` is internal and never returned by the reader, so
    // detect GPS by looking for any decoded field in the GPS context instead.
    let has_gps = exif.fields().any(|f| f.tag.context() == Context::Gps);

    CameraExif {
        make,
        model,
        lens,
        focal_length,
        aperture,
        shutter_speed,
        iso,
        taken_at,
        has_gps,
    }
}

/// Extract a metadata JSON object: orientation, datetime, GPS when present,
/// plus non-sensitive camera shooting parameters (make/model/lens/ISO/etc.).
/// Missing EXIF is not an error — photos without EXIF simply yield `{}`.
pub fn extract_metadata(path: &Path) -> serde_json::Value {
    let mut meta = serde_json::Map::new();
    let Ok(file) = std::fs::File::open(path) else {
        return serde_json::Value::Object(meta);
    };
    let mut reader = std::io::BufReader::new(file);
    let Ok(exif) = exif::Reader::new().read_from_container(&mut reader) else {
        return serde_json::Value::Object(meta);
    };

    if let Some(field) = exif.get_field(Tag::Orientation, In::PRIMARY) {
        if let Some(value) = field.value.get_uint(0) {
            meta.insert("orientation".into(), value.into());
        }
    }
    if let Some(field) = exif.get_field(Tag::DateTimeOriginal, In::PRIMARY) {
        let raw = datetime_string(&field.value);
        if let Some(raw) = raw {
            meta.insert("dateTimeOriginal".into(), raw.into());
        }
    }
    if let Some(field) = exif.get_field(Tag::Make, In::PRIMARY) {
        if let Some(v) = datetime_string(&field.value).and_then(clean_display) {
            meta.insert("cameraMake".into(), v.into());
        }
    }
    if let Some(field) = exif.get_field(Tag::Model, In::PRIMARY) {
        if let Some(v) = datetime_string(&field.value).and_then(clean_display) {
            meta.insert("cameraModel".into(), v.into());
        }
    }
    if let Some(field) = exif.get_field(Tag::LensModel, In::PRIMARY) {
        if let Some(v) = clean_display(field.display_value().to_string()) {
            meta.insert("lensModel".into(), v.into());
        }
    }
    if let Some(field) = exif.get_field(Tag::FocalLength, In::PRIMARY) {
        if let Some(v) = clean_display(field.display_value().to_string()) {
            meta.insert("focalLength".into(), v.into());
        }
    }
    if let Some(field) = exif.get_field(Tag::FNumber, In::PRIMARY) {
        let raw = field.display_value().to_string();
        let cleaned = raw.trim().trim_start_matches(['f', 'F']).trim();
        if let Some(num) = cleaned
            .split_whitespace()
            .next()
            .and_then(|part| part.parse::<f64>().ok())
        {
            meta.insert("aperture".into(), serde_json::json!(num));
        }
    }
    if let Some(field) = exif.get_field(Tag::ExposureTime, In::PRIMARY) {
        let raw = field.display_value().to_string();
        let cleaned = raw.trim().trim_end_matches(" s").trim().to_string();
        if !cleaned.is_empty() {
            meta.insert("shutterSpeed".into(), cleaned.into());
        }
    }
    if let Some(field) = exif
        .get_field(Tag::PhotographicSensitivity, In::PRIMARY)
        .or_else(|| exif.get_field(Tag::ISOSpeed, In::PRIMARY))
    {
        if let Some(iso) = field.value.get_uint(0) {
            meta.insert("iso".into(), iso.into());
        }
    }
    if let (Some(lat), Some(lon)) = (
        exif.get_field(Tag::GPSLatitude, In::PRIMARY),
        exif.get_field(Tag::GPSLongitude, In::PRIMARY),
    ) {
        let lat_ref = exif
            .get_field(Tag::GPSLatitudeRef, In::PRIMARY)
            .map(|f| f.display_value().to_string())
            .unwrap_or_default();
        let lon_ref = exif
            .get_field(Tag::GPSLongitudeRef, In::PRIMARY)
            .map(|f| f.display_value().to_string())
            .unwrap_or_default();
        meta.insert(
            "gps".into(),
            serde_json::json!({
                "latitude": format!("{} {}", lat.display_value(), lat_ref),
                "longitude": format!("{} {}", lon.display_value(), lon_ref),
            }),
        );
    }
    serde_json::Value::Object(meta)
}

/// Remove GPS EXIF metadata from JPEG bytes (APP1 `Exif\0\0` TIFF IFD0 tag
/// 0x8825 = GPSInfo pointer). Non-JPEG inputs or malformed segments are
/// returned unchanged so this can never corrupt a valid photo.
pub fn strip_gps_from_jpeg(bytes: &[u8]) -> Vec<u8> {
    if bytes.len() < 4 || bytes[0] != 0xFF || bytes[1] != 0xD8 {
        return bytes.to_vec();
    }
    let mut out = bytes.to_vec();
    let mut pos = 2usize;
    while pos + 4 <= out.len() {
        if out[pos] != 0xFF {
            break;
        }
        let marker = out[pos + 1];
        // Standalone markers without length
        if marker == 0xD9 || marker == 0xDA {
            break;
        }
        if (0xD0..=0xD8).contains(&marker) || marker == 0x01 || marker == 0x00 {
            pos += 2;
            continue;
        }
        let seg_len = u16::from_be_bytes([out[pos + 2], out[pos + 3]]) as usize;
        if seg_len < 2 || pos + 2 + seg_len > out.len() {
            break;
        }
        // APP1 Exif segment
        if marker == 0xE1 && seg_len >= 8 {
            let payload_start = pos + 4;
            let payload_end = pos + 2 + seg_len;
            let payload = &mut out[payload_start..payload_end];
            if payload.len() >= 14 && &payload[0..6] == b"Exif\0\0" {
                strip_gps_in_tiff(&mut payload[6..]);
            }
        }
        pos += 2 + seg_len;
    }
    out
}

/// Zero out the GPSInfo (tag 0x8825) entry inside a little-endian or big-endian
/// TIFF header of an Exif APP1 segment, then blank the referenced GPS IFD bytes
/// so coordinates are never sent to cloud galleries.
fn strip_gps_in_tiff(tiff: &mut [u8]) {
    if tiff.len() < 8 {
        return;
    }
    let le = match &tiff[0..2] {
        b"II" => true,
        b"MM" => false,
        _ => return,
    };
    let read_u16 = |buf: &[u8], off: usize| -> Option<u16> {
        let b = buf.get(off..off + 2)?;
        Some(if le {
            u16::from_le_bytes([b[0], b[1]])
        } else {
            u16::from_be_bytes([b[0], b[1]])
        })
    };
    let read_u32 = |buf: &[u8], off: usize| -> Option<u32> {
        let b = buf.get(off..off + 4)?;
        Some(if le {
            u32::from_le_bytes([b[0], b[1], b[2], b[3]])
        } else {
            u32::from_be_bytes([b[0], b[1], b[2], b[3]])
        })
    };
    let write_u16 = |buf: &mut [u8], off: usize, val: u16| {
        let bytes = if le {
            val.to_le_bytes()
        } else {
            val.to_be_bytes()
        };
        if let Some(dst) = buf.get_mut(off..off + 2) {
            dst.copy_from_slice(&bytes);
        }
    };
    let write_u32 = |buf: &mut [u8], off: usize, val: u32| {
        let bytes = if le {
            val.to_le_bytes()
        } else {
            val.to_be_bytes()
        };
        if let Some(dst) = buf.get_mut(off..off + 4) {
            dst.copy_from_slice(&bytes);
        }
    };

    let Some(ifd0_off) = read_u32(tiff, 4).map(|v| v as usize) else {
        return;
    };
    let Some(entry_count) = read_u16(tiff, ifd0_off).map(|v| v as usize) else {
        return;
    };

    for i in 0..entry_count {
        let entry_off = ifd0_off + 2 + i * 12;
        let Some(tag) = read_u16(tiff, entry_off) else {
            break;
        };
        if tag == 0x8825 {
            // Zero out GPSInfo pointer and the GPS IFD block it points to.
            if let Some(gps_off) = read_u32(tiff, entry_off + 8).map(|v| v as usize) {
                if gps_off + 2 < tiff.len() {
                    if let Some(gps_count) = read_u16(tiff, gps_off).map(|v| v as usize) {
                        let gps_end = (gps_off + 2 + gps_count * 12 + 4).min(tiff.len());
                        for b in &mut tiff[gps_off..gps_end] {
                            *b = 0;
                        }
                    }
                }
            }
            write_u16(tiff, entry_off, 0x0000);
            write_u16(tiff, entry_off + 2, 0x0000);
            write_u32(tiff, entry_off + 4, 0);
            write_u32(tiff, entry_off + 8, 0);
            break;
        }
    }
}

/// EXIF orientation tag (1-8), or 1 ("as stored") when absent/unreadable.
pub fn orientation(path: &Path) -> u16 {
    let Ok(file) = std::fs::File::open(path) else {
        return 1;
    };
    let mut reader = std::io::BufReader::new(file);
    let Ok(exif) = exif::Reader::new().read_from_container(&mut reader) else {
        return 1;
    };
    exif.get_field(Tag::Orientation, In::PRIMARY)
        .and_then(|field| field.value.get_uint(0))
        .and_then(|value| u16::try_from(value).ok())
        .filter(|value| (1..=8).contains(value))
        .unwrap_or(1)
}

/// Rotate/flip decoded pixels so they display as the camera intended.
/// EXIF orientation values describe where stored row 0 / column 0 belong
/// visually; the compositions below are the standard corrections:
/// 5 = transpose (x,y)→(y,x), 6 = 90° CW, 7 = anti-transpose, 8 = 90° CCW.
pub fn apply_orientation(img: ::image::DynamicImage, orientation: u16) -> ::image::DynamicImage {
    use ::image::DynamicImage;
    match orientation {
        1 => img,
        2 => img.fliph(),
        3 => img.rotate180(),
        4 => img.flipv(),
        5 => img.rotate90().fliph(),
        6 => img.rotate90(),
        7 => img.rotate90().flipv(),
        8 => img.rotate270(),
        _ => img,
    }
}

/// Best creation timestamp (Unix ms): EXIF DateTimeOriginal → file creation
/// → file modified.
pub fn created_at_ms(path: &Path) -> i64 {
    if let Some(meta) = extract_metadata(path).get("dateTimeOriginal") {
        if let Some(text) = meta.as_str() {
            if let Some(ms) = parse_exif_datetime(text) {
                return ms;
            }
        }
    }
    let Ok(stat) = std::fs::metadata(path) else {
        return 0;
    };
    let to_ms = |t: std::io::Result<std::time::SystemTime>| {
        t.ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0)
    };
    let created = to_ms(stat.created());
    if created > 0 {
        created
    } else {
        to_ms(stat.modified())
    }
}

fn datetime_string(value: &exif::Value) -> Option<String> {
    match value {
        exif::Value::Ascii(items) => items.first().map(|bytes| {
            String::from_utf8_lossy(bytes)
                .trim_end_matches('\0')
                .to_string()
        }),
        _ => None,
    }
}

/// Parse `"YYYY:MM:DD HH:MM:SS"` (or with `-` separators) as UTC → Unix ms.
pub fn parse_exif_datetime(text: &str) -> Option<i64> {
    let numbers: Vec<i64> = text
        .split(|c: char| !c.is_ascii_digit())
        .filter(|part| !part.is_empty())
        .filter_map(|part| part.parse().ok())
        .collect();
    if numbers.len() < 6 {
        return None;
    }
    let (year, month, day, hour, minute, second) = (
        numbers[0], numbers[1], numbers[2], numbers[3], numbers[4], numbers[5],
    );
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    // EXIF years are 4-digit; bound the range so the era math in
    // `days_from_civil` and the arithmetic below cannot overflow on
    // crafted files.
    if !(-9999..=9999).contains(&year) {
        return None;
    }
    let days = days_from_civil(year, month, day);
    let seconds = days
        .checked_mul(86_400)?
        .checked_add(hour.saturating_mul(3_600))?
        .checked_add(minute.saturating_mul(60))?
        .checked_add(second)?;
    seconds.checked_mul(1_000)
}

/// Days since 1970-01-01 (Howard Hinnant's civil-from-days, inverted).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn days_from_civil_epoch() {
        assert_eq!(days_from_civil(1970, 1, 1), 0);
        assert_eq!(days_from_civil(2024, 1, 1), 19723);
    }

    #[test]
    fn parses_exif_datetime() {
        assert_eq!(
            parse_exif_datetime("2024:01:02 03:04:05"),
            Some(1_704_164_645_000)
        );
        assert_eq!(
            parse_exif_datetime("2024-01-02 03:04:05"),
            Some(1_704_164_645_000)
        );
        assert_eq!(parse_exif_datetime("nonsense"), None);
        assert_eq!(parse_exif_datetime("2024:13:02 03:04:05"), None);
    }

    #[test]
    fn parses_exif_datetime_rejects_absurd_years() {
        // Crafted EXIF years must not overflow the era math or the ×1000 scaling.
        assert_eq!(parse_exif_datetime("999999999999-01-01 00:00:00"), None);
        assert_eq!(parse_exif_datetime("-999999999999-01-01 00:00:00"), None);
        assert_eq!(parse_exif_datetime("10000-01-01 00:00:00"), None);
        assert_eq!(
            parse_exif_datetime("2024:01:02 03:04:05"),
            Some(1_704_164_645_000)
        );
    }

    fn pattern_image() -> ::image::DynamicImage {
        // 3x2, every pixel distinct: row0 = 1,2,3 ; row1 = 11,12,13.
        let mut img = ::image::RgbImage::new(3, 2);
        for y in 0..2u32 {
            for x in 0..3u32 {
                let v = (y * 10 + x + 1) as u8;
                img.put_pixel(x, y, ::image::Rgb([v, v, v]));
            }
        }
        ::image::DynamicImage::ImageRgb8(img)
    }

    fn rows(img: &::image::DynamicImage) -> Vec<Vec<u8>> {
        let rgb = img.to_rgb8();
        (0..rgb.height())
            .map(|y| (0..rgb.width()).map(|x| rgb.get_pixel(x, y)[0]).collect())
            .collect()
    }

    #[test]
    fn apply_orientation_matches_the_exif_table() {
        let src = pattern_image();
        assert_eq!(
            rows(&apply_orientation(src.clone(), 1)),
            vec![vec![1, 2, 3], vec![11, 12, 13]]
        );
        assert_eq!(
            rows(&apply_orientation(src.clone(), 2)),
            vec![vec![3, 2, 1], vec![13, 12, 11]]
        );
        assert_eq!(
            rows(&apply_orientation(src.clone(), 3)),
            vec![vec![13, 12, 11], vec![3, 2, 1]]
        );
        assert_eq!(
            rows(&apply_orientation(src.clone(), 4)),
            vec![vec![11, 12, 13], vec![1, 2, 3]]
        );
        // 5: transpose — (x, y) -> (y, x), dimensions swap.
        assert_eq!(
            rows(&apply_orientation(src.clone(), 5)),
            vec![vec![1, 11], vec![2, 12], vec![3, 13]]
        );
        // 6: rotate 90° CW.
        assert_eq!(
            rows(&apply_orientation(src.clone(), 6)),
            vec![vec![11, 1], vec![12, 2], vec![13, 3]]
        );
        // 7: anti-transpose — (x, y) -> (H-1-y, W-1-x).
        assert_eq!(
            rows(&apply_orientation(src.clone(), 7)),
            vec![vec![13, 3], vec![12, 2], vec![11, 1]]
        );
        // 8: rotate 90° CCW.
        assert_eq!(
            rows(&apply_orientation(src.clone(), 8)),
            vec![vec![3, 13], vec![2, 12], vec![1, 11]]
        );
        // Out-of-range values are identity, never a panic.
        assert_eq!(
            rows(&apply_orientation(src.clone(), 0)),
            vec![vec![1, 2, 3], vec![11, 12, 13]]
        );
        assert_eq!(
            rows(&apply_orientation(src, 9)),
            vec![vec![1, 2, 3], vec![11, 12, 13]]
        );
    }

    #[test]
    fn metadata_without_exif_is_empty_object() {
        let dir = std::env::temp_dir().join("snapfind-exif-test");
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("plain.png");
        // A PNG without EXIF: extract_metadata must not error.
        std::fs::write(&path, b"\x89PNG\r\n\x1a\nnot-a-real-png").unwrap();
        assert_eq!(extract_metadata(&path), serde_json::json!({}));
        assert_eq!(extract_camera_exif(&path), CameraExif::default());
        std::fs::remove_file(&path).ok();
    }

    #[test]
    fn strip_gps_from_jpeg_zeroes_gps_ifd_pointer_and_preserves_jpeg_body() {
        // Minimal JPEG: SOI + APP1 Exif with 1 IFD0 entry (tag 0x8825 GPSInfo -> offset 26) + EOI
        let mut app1 = Vec::new();
        app1.extend_from_slice(b"Exif\0\0");
        app1.extend_from_slice(&[0x49, 0x49, 0x2A, 0x00]); // II, 42
        app1.extend_from_slice(&8u32.to_le_bytes()); // IFD0 offset
        app1.extend_from_slice(&1u16.to_le_bytes()); // 1 entry
        app1.extend_from_slice(&0x8825u16.to_le_bytes()); // GPSInfo tag
        app1.extend_from_slice(&4u16.to_le_bytes()); // LONG
        app1.extend_from_slice(&1u32.to_le_bytes()); // count
        app1.extend_from_slice(&26u32.to_le_bytes()); // GPS IFD offset
        app1.extend_from_slice(&0u32.to_le_bytes()); // next IFD
        // Fake GPS IFD containing coordinate bytes
        app1.extend_from_slice(&1u16.to_le_bytes());
        app1.extend_from_slice(&[
            0xAB, 0xCD, 0xEF, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09,
        ]);
        app1.extend_from_slice(&0u32.to_le_bytes());

        let seg_len = (app1.len() + 2) as u16;
        let mut jpeg = vec![0xFF, 0xD8, 0xFF, 0xE1];
        jpeg.extend_from_slice(&seg_len.to_be_bytes());
        jpeg.extend_from_slice(&app1);
        jpeg.extend_from_slice(&[0xFF, 0xDA, 0x00, 0x02, 0x11, 0x22, 0xFF, 0xD9]);

        let stripped = strip_gps_from_jpeg(&jpeg);
        assert_eq!(&stripped[0..2], &[0xFF, 0xD8]);
        assert_eq!(
            &stripped[stripped.len() - 8..],
            &[0xFF, 0xDA, 0x00, 0x02, 0x11, 0x22, 0xFF, 0xD9]
        );
        assert!(
            !stripped.windows(2).any(|w| w == [0x25, 0x88]),
            "GPSInfo tag 0x8825 should be zeroed"
        );
    }

    #[test]
    fn strip_gps_leaves_non_jpeg_untouched() {
        let png = b"\x89PNG\r\n\x1a\nhello";
        assert_eq!(strip_gps_from_jpeg(png), png);
    }
}
