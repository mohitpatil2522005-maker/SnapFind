//! Cloud-placeholder file detection (docs/plan.md Workstream K).
//!
//! OneDrive "online-only" files are reparse-point stubs: their bytes live
//! in the cloud until something reads them, and reading triggers a
//! download. SnapFind must never hydrate them as a side effect of
//! indexing, so import checks this *before* hashing/probing (both read
//! content). Detection uses metadata only — `stat` does not hydrate.

use std::path::Path;

/// `FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS`: the file is a cloud placeholder
/// whose data is not resident locally. Defined on every platform so the
/// pure attribute test compiles (and is tested) off Windows too.
const FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS: u32 = 0x0040_0000;

/// Pure attribute test (unit-tested on every platform).
pub fn placeholder_attrs(attributes: u32) -> bool {
    attributes & FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS != 0
}

/// Whether `path` is an online-only cloud placeholder. Always `false` off
/// Windows today (no equivalent stub mechanism is targeted yet).
pub fn is_cloud_placeholder(path: &Path) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt as _;
        match std::fs::metadata(path) {
            Ok(meta) => placeholder_attrs(meta.file_attributes()),
            Err(_) => false,
        }
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        false
    }
}

/// Stable dedupe hash for a placeholder row, derived from identity fields
/// that do not require reading content (path + size + modification time).
/// When the file later hydrates and is imported for real, its content hash
/// differs and the real row takes over; the placeholder row is name-only.
pub fn placeholder_hash(path: &Path, size: u64, modified_ms: i64) -> String {
    let basis = format!(
        "snapfind-placeholder:{}:{}:{}",
        path.to_string_lossy(),
        size,
        modified_ms
    );
    crate::utils::hash::sha256_bytes(basis.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recall_bit_marks_placeholders() {
        #[cfg(windows)]
        {
            assert!(placeholder_attrs(FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS));
            assert!(placeholder_attrs(
                FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS | 0x1000 /* OFFLINE */
            ));
        }
        assert!(!placeholder_attrs(0));
        assert!(
            !placeholder_attrs(0x1000),
            "OFFLINE alone (pinned stub) is resident"
        );
        assert!(!placeholder_attrs(0x20), "ARCHIVE is an ordinary file");
    }

    #[test]
    fn placeholder_hash_is_stable_and_content_free() {
        let path = Path::new("/photos/cloud.jpg");
        let a = placeholder_hash(path, 1234, 1700000000000);
        let b = placeholder_hash(path, 1234, 1700000000000);
        assert_eq!(a, b);
        assert_eq!(a.len(), 64, "sha256 hex");
        assert_ne!(a, placeholder_hash(path, 1235, 1700000000000));
    }

    #[test]
    fn ordinary_files_are_not_placeholders() {
        // A real file in the temp dir must never be misclassified.
        let path = std::env::temp_dir().join(format!("snapfind-fs-test-{}", std::process::id()));
        std::fs::write(&path, b"x").unwrap();
        assert!(!is_cloud_placeholder(&path));
        std::fs::remove_file(&path).ok();
    }
}
