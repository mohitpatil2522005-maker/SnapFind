//! EXIF extraction (`images.metadata` JSON) and file-date resolution.

use std::path::Path;

use exif::{In, Tag};

/// Extract a metadata JSON object: orientation, datetime, GPS when present.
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

    #[test]
    fn metadata_without_exif_is_empty_object() {
        let dir = std::env::temp_dir().join("snapfind-exif-test");
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("plain.png");
        // A PNG without EXIF: extract_metadata must not error.
        std::fs::write(&path, b"\x89PNG\r\n\x1a\nnot-a-real-png").unwrap();
        assert_eq!(extract_metadata(&path), serde_json::json!({}));
        std::fs::remove_file(&path).ok();
    }
}
