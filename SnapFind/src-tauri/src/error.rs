//! Application error type exposed across the Tauri IPC boundary.
//!
//! Public Tauri command errors use `thiserror` (see AGENTS.md conventions);
//! internal fallible code uses `anyhow::Result` and converts at the edge.

use serde::Serialize;

/// Stable, user-facing error codes. Keep these constant — the frontend
/// maps them to localized messages in `src/lib/errors.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    Database,
    Io,
    Image,
    Ocr,
    InvalidInput,
    NotFound,
    Internal,
}

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("database error: {0}")]
    Database(String),
    #[error("io error: {0}")]
    Io(String),
    #[error("image error: {0}")]
    Image(String),
    #[error("ocr error: {0}")]
    Ocr(String),
    #[error("invalid input: {0}")]
    InvalidInput(String),
    #[error("not found: {0}")]
    NotFound(String),
    #[error("internal error: {0}")]
    Internal(String),
}

impl AppError {
    pub fn code(&self) -> ErrorCode {
        match self {
            AppError::Database(_) => ErrorCode::Database,
            AppError::Io(_) => ErrorCode::Io,
            AppError::Image(_) => ErrorCode::Image,
            AppError::Ocr(_) => ErrorCode::Ocr,
            AppError::InvalidInput(_) => ErrorCode::InvalidInput,
            AppError::NotFound(_) => ErrorCode::NotFound,
            AppError::Internal(_) => ErrorCode::Internal,
        }
    }
}

/// Tauri command errors must be serializable: send `{ code, message }`.
impl Serialize for AppError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeStruct;
        let mut state = serializer.serialize_struct("AppError", 2)?;
        state.serialize_field("code", &self.code())?;
        state.serialize_field("message", &self.to_string())?;
        state.end()
    }
}

impl From<rusqlite::Error> for AppError {
    fn from(err: rusqlite::Error) -> Self {
        AppError::Database(err.to_string())
    }
}

impl From<std::io::Error> for AppError {
    fn from(err: std::io::Error) -> Self {
        AppError::Io(err.to_string())
    }
}

impl From<image::ImageError> for AppError {
    fn from(err: image::ImageError) -> Self {
        AppError::Image(err.to_string())
    }
}

impl From<serde_json::Error> for AppError {
    fn from(err: serde_json::Error) -> Self {
        AppError::Internal(err.to_string())
    }
}

impl From<anyhow::Error> for AppError {
    fn from(err: anyhow::Error) -> Self {
        AppError::Internal(err.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_match_variants() {
        assert_eq!(AppError::Database("x".into()).code(), ErrorCode::Database);
        assert_eq!(AppError::Ocr("x".into()).code(), ErrorCode::Ocr);
        assert_eq!(
            AppError::InvalidInput("x".into()).code(),
            ErrorCode::InvalidInput
        );
    }

    #[test]
    fn serializes_with_code_and_message() {
        let err = AppError::NotFound("image 42".into());
        let json = serde_json::to_value(&err).unwrap();
        assert_eq!(json["code"], "not_found");
        assert_eq!(json["message"], "not found: image 42");
    }
}
