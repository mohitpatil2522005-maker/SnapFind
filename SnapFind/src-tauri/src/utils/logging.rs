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

/// Writer that mirrors log output to stdout and to a file.
pub struct TeeWriter {
    file: Mutex<Option<File>>,
}

impl TeeWriter {
    /// Wrap a log file so writes are mirrored to stdout as well.
    pub fn new(file: File) -> Self {
        Self {
            file: Mutex::new(Some(file)),
        }
    }
}

impl Write for TeeWriter {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let stdout = io::stdout();
        let mut handle = stdout.lock();
        let written = handle.write(buf)?;
        if let Ok(mut guard) = self.file.lock() {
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
    let file = match OpenOptions::new().create(true).append(true).open(&path) {
        Ok(file) => file,
        Err(err) => {
            tracing::warn!(error = %err, "could not open the log file; logging to stdout only");
            return None;
        }
    };

    let _ = tracing_subscriber::fmt()
        .with_writer(TeeWriter::new(file))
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
        let file = OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(dir.join("test.log"))
            .unwrap();
        let mut writer = TeeWriter::new(file);
        writer.write_all(b"hello\n").unwrap();
        writer.flush().unwrap();
        let content = std::fs::read_to_string(dir.join("test.log")).unwrap();
        assert_eq!(content, "hello\n");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
