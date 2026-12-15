//! Logging setup: every log line goes to stdout **and** to a file inside the
//! app data folder, so the "Open log" action in the About settings window can
//! reveal a real log file.

use std::fs::{File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tracing_subscriber::fmt::MakeWriter;

/// Name of the log file inside `<app data>/logs`.
pub const LOG_FILE_NAME: &str = "snapfind.log";

/// Folder that holds the log file, relative to the app data folder.
pub const LOG_DIR_NAME: &str = "logs";

/// Rotate the log file once it passes this size (docs/observability-plan.md:
/// 5 MB × 3 retained files, so logging can never grow without bound).
pub const MAX_LOG_BYTES: u64 = 5 * 1024 * 1024;

/// Number of rotated files kept (`snapfind.log.1` … `snapfind.log.3`).
pub const MAX_ROTATED_LOGS: u32 = 3;

/// Path of the i-th rotated sibling of `path` (`snapfind.log.1`, …).
fn rotated_path(path: &Path, index: u32) -> PathBuf {
    let mut name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| LOG_FILE_NAME.to_string());
    name.push('.');
    name.push_str(&index.to_string());
    path.with_file_name(name)
}

/// Shift `path` → `.1`, `.1` → `.2`, … dropping anything past the retention
/// limit. Best-effort: every failure is ignored (logging must never break
/// the app).
fn rotate_log_files(path: &Path) {
    for index in (1..MAX_ROTATED_LOGS).rev() {
        let from = rotated_path(path, index);
        let to = rotated_path(path, index + 1);
        let _ = std::fs::remove_file(&to);
        let _ = std::fs::rename(&from, &to);
    }
    let _ = std::fs::remove_file(rotated_path(path, 1));
    let _ = std::fs::rename(path, rotated_path(path, 1));
}

/// Writer that mirrors log output to stdout and to a file.
pub struct TeeWriter {
    file: Mutex<Option<File>>,
    path: PathBuf,
    max_bytes: u64,
}

impl TeeWriter {
    /// Wrap a log file so writes are mirrored to stdout as well, rotating at
    /// `MAX_LOG_BYTES`.
    pub fn new(file: File, path: PathBuf) -> Self {
        Self::with_limit(file, path, MAX_LOG_BYTES)
    }

    /// Like `new`, with an explicit rotation threshold (tests).
    pub fn with_limit(file: File, path: PathBuf, max_bytes: u64) -> Self {
        Self {
            file: Mutex::new(Some(file)),
            path,
            max_bytes,
        }
    }

    /// Rotate the underlying file when it has grown past the limit, then
    /// reopen the fresh path. Called with the file lock held.
    fn rotate_if_needed(&self, guard: &mut Option<File>) {
        let over_limit = guard
            .as_ref()
            .and_then(|file| file.metadata().ok())
            .map(|meta| meta.len() > self.max_bytes)
            .unwrap_or(false);
        if !over_limit {
            return;
        }
        *guard = None;
        rotate_log_files(&self.path);
        if let Ok(file) = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.path)
        {
            *guard = Some(file);
        }
    }
}

impl Write for TeeWriter {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let stdout = io::stdout();
        let mut handle = stdout.lock();
        let written = handle.write(buf)?;
        if let Ok(mut guard) = self.file.lock() {
            self.rotate_if_needed(&mut guard);
            if let Some(file) = guard.as_mut() {
                // A failing log file must never break the app.
                let _ = file.write_all(buf);
            }
        }
        Ok(written)
    }

    fn flush(&mut self) -> io::Result<()> {
        io::stdout().flush()?;
        if let Ok(mut guard) = self.file.lock() {
            if let Some(file) = guard.as_mut() {
                let _ = file.flush();
            }
        }
        Ok(())
    }
}

impl<'a> MakeWriter<'a> for TeeWriter {
    type Writer = TeeWriter;

    fn make_writer(&'a self) -> Self::Writer {
        let file = self
            .file
            .lock()
            .ok()
            .and_then(|guard| guard.as_ref().and_then(|file| file.try_clone().ok()));
        TeeWriter {
            file: Mutex::new(file),
            path: self.path.clone(),
            max_bytes: self.max_bytes,
        }
    }
}

/// Full path of the log file for an app data folder.
pub fn log_path(data_dir: &Path) -> PathBuf {
    data_dir.join(LOG_DIR_NAME).join(LOG_FILE_NAME)
}

/// Initialize tracing so that logs are written to stdout and to
/// `<data dir>/logs/snapfind.log`.
///
/// Returns the path of the log file. Logging initialization never fails the
/// app: if the file cannot be opened, stdout logging is used instead.
pub fn init_logging(data_dir: &Path) -> Option<PathBuf> {
    let path = log_path(data_dir);
    if let Some(parent) = path.parent() {
        if std::fs::create_dir_all(parent).is_err() {
            return None;
        }
    }
    // Start clean when a previous run left an oversized log behind.
    if std::fs::metadata(&path)
        .map(|m| m.len() > MAX_LOG_BYTES)
        .unwrap_or(false)
    {
        rotate_log_files(&path);
    }
    let file = match OpenOptions::new().create(true).append(true).open(&path) {
        Ok(file) => file,
        Err(err) => {
            tracing::warn!(error = %err, "could not open the log file; logging to stdout only");
            return None;
        }
    };

    let _ = tracing_subscriber::fmt()
        .with_writer(TeeWriter::new(file, path.clone()))
        .with_ansi(false)
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .try_init();

    Some(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn log_path_lives_in_the_logs_folder() {
        let path = log_path(Path::new("/data"));
        assert!(path.ends_with("logs/snapfind.log") || path.ends_with(r"logs\snapfind.log"));
    }

    #[test]
    fn tee_writer_writes_to_the_file() {
        let dir = std::env::temp_dir().join(format!("snapfind-log-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("test.log");
        let file = OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&path)
            .unwrap();
        let mut writer = TeeWriter::new(file, path.clone());
        writer.write_all(b"hello\n").unwrap();
        writer.flush().unwrap();
        let content = std::fs::read_to_string(&path).unwrap();
        assert_eq!(content, "hello\n");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn tee_writer_rotates_past_the_size_limit() {
        let dir = std::env::temp_dir().join(format!("snapfind-log-rot-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("test.log");
        let file = OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&path)
            .unwrap();
        let mut writer = TeeWriter::with_limit(file, path.clone(), 1024);
        // 2 KiB in 256-byte chunks: rotation must kick in and keep `.1`.
        for _ in 0..8 {
            writer.write_all(&[b'x'; 256]).unwrap();
        }
        writer.flush().unwrap();
        let rotated = rotated_path(&path, 1);
        assert!(rotated.exists(), "expected a rotated log at {rotated:?}");
        let rotated_len = std::fs::metadata(&rotated).unwrap().len();
        assert!(
            rotated_len >= 1024,
            "rotated file holds the overflow: {rotated_len}"
        );
        let current_len = std::fs::metadata(&path).unwrap().len();
        assert!(
            current_len < 1024 + 256,
            "current log must stay bounded, was {current_len}"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rotate_log_files_keeps_at_most_three_backups() {
        let dir = std::env::temp_dir().join(format!("snapfind-log-chain-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("snapfind.log");
        for generation in 0..5 {
            std::fs::write(&path, format!("generation-{generation}")).unwrap();
            rotate_log_files(&path);
        }
        assert_eq!(
            std::fs::read_to_string(rotated_path(&path, 1)).unwrap(),
            "generation-4"
        );
        assert_eq!(
            std::fs::read_to_string(rotated_path(&path, 2)).unwrap(),
            "generation-3"
        );
        assert_eq!(
            std::fs::read_to_string(rotated_path(&path, 3)).unwrap(),
            "generation-2"
        );
        assert!(!rotated_path(&path, 4).exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
