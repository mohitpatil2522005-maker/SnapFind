//! Streaming SHA-256 hashing for deduplication (`images.file_hash`).

use std::io;
use std::path::Path;

use sha2::{Digest, Sha256};

use crate::error::AppError;

/// Hash a file in streaming fashion (1MB chunks via `io::copy`).
pub fn sha256_file(path: &Path) -> Result<String, AppError> {
    let mut file = std::fs::File::open(path)?;
    let mut hasher = Sha256::new();
    io::copy(&mut file, &mut hasher)?;
    Ok(to_hex(&hasher.finalize()))
}

pub fn sha256_bytes(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    to_hex(&hasher.finalize())
}

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn known_vector() {
        // sha256("abc")
        assert_eq!(
            sha256_bytes(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn streaming_matches_oneshot() {
        let dir = std::env::temp_dir().join("snapfind-hash-test");
        std::fs::create_dir_all(&dir).unwrap();
        let file_path = dir.join("data.bin");
        let data = vec![7u8; 3 * 1024 * 1024 + 17]; // several chunks
        std::fs::write(&file_path, &data).unwrap();
        assert_eq!(sha256_file(&file_path).unwrap(), sha256_bytes(&data));
        std::fs::remove_file(&file_path).ok();
    }

    #[test]
    fn missing_file_is_io_error() {
        let err = sha256_file(Path::new("/definitely/not/here.bin")).unwrap_err();
        assert!(matches!(err, AppError::Io(_)));
    }
}
