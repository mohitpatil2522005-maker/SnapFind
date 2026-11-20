//! Smart capture / screenshot filename-suggestion subsystem.
//!
//! Two origins feed the same `filename-suggestions` event:
//!
//! 1. **watch** — OS-native screenshots (Win+PrtScn, Snipping Tool, macOS
//!    Cmd+Shift+3/4) land in watched folders; a filesystem watcher detects the
//!    new file, indexes it, and offers a rename.
//! 2. **smart** — the user presses a global hotkey (default
//!    `CmdOrCtrl+Shift+S`) or a button; the app captures the screen itself,
//!    buffers it to a temp file, runs OCR, and offers suggestions *before*
//!    the file is written to its final location.

pub mod smart;
pub mod suggest;
pub mod watcher;

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};

/// Event emitted with a [`CaptureRequest`] when filename suggestions are ready.
pub const FILENAME_SUGGESTIONS_EVENT: &str = "filename-suggestions";

/// Event emitted with a [`CaptureError`] when a capture fails.
pub const CAPTURE_ERROR_EVENT: &str = "capture-error";

/// Number of suggestions the engine always produces (fixed contract).
pub const MAX_SUGGESTIONS: usize = 3;

// ---------------------------------------------------------------------------
// IPC payloads (serde camelCase on the wire; frontend mirrors in
// `src/tauri/commands.ts`).
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilenameSuggestion {
    pub name: String,
    pub reason: String,
    pub score: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureRequest {
    pub id: String,
    /// "watch" | "smart"
    pub origin: String,
    /// Set for watch-origin captures (the on-disk file).
    pub image_path: Option<String>,
    /// Set for smart-origin captures (temp buffer before the user picks a name).
    pub temp_path: Option<String>,
    /// `data:image/png;base64,...` preview for smart-origin captures.
    pub preview_data_url: Option<String>,
    pub width: u32,
    pub height: u32,
    pub created_at: i64,
    pub source: String,
    pub suggestions: Vec<FilenameSuggestion>,
    pub ocr_text: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureSettings {
    pub enabled: bool,
    pub watch_enabled: bool,
    pub smart_capture_enabled: bool,
    pub hotkey: String,
    pub watched_folders: Vec<String>,
    pub max_suggestions: u32,
}

impl Default for CaptureSettings {
    fn default() -> Self {
        Self {
            enabled: true,
            watch_enabled: true,
            smart_capture_enabled: true,
            hotkey: "CmdOrCtrl+Shift+S".into(),
            watched_folders: Vec::new(),
            max_suggestions: 3,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureError {
    pub id: Option<String>,
    pub message: String,
}

// ---------------------------------------------------------------------------
// Internal state
// ---------------------------------------------------------------------------

/// A smart capture buffered in temp before the user names it.
#[derive(Debug, Clone)]
pub struct PendingCapture {
    pub temp_path: PathBuf,
    pub width: u32,
    pub height: u32,
    pub created_at: i64,
    pub source: String,
}

#[derive(Debug, Default)]
struct CaptureStateInner {
    settings: Mutex<CaptureSettings>,
    pending: Mutex<HashMap<String, PendingCapture>>,
    dismissed: Mutex<HashSet<String>>,
}

/// Shared per-app capture state, managed by Tauri (`app.manage`).
#[derive(Debug, Default)]
pub struct CaptureState {
    inner: Arc<CaptureStateInner>,
}

impl Clone for CaptureState {
    fn clone(&self) -> Self {
        Self {
            inner: Arc::clone(&self.inner),
        }
    }
}

impl CaptureState {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn settings(&self) -> CaptureSettings {
        self.inner
            .settings
            .lock()
            .map(|guard| guard.clone())
            .unwrap_or_default()
    }

    pub fn replace_settings(&self, settings: CaptureSettings) {
        if let Ok(mut guard) = self.inner.settings.lock() {
            *guard = settings;
        }
    }

    pub fn store_pending(&self, capture: PendingCapture) {
        if let Ok(mut guard) = self.inner.pending.lock() {
            guard.insert(capture.temp_path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default(), capture);
        }
    }

    pub fn take_pending(&self, id: &str) -> Option<PendingCapture> {
        self.inner.pending.lock().ok().and_then(|mut guard| guard.remove(id))
    }

    pub fn dismiss(&self, id: &str) {
        if let Ok(mut guard) = self.inner.dismissed.lock() {
            guard.insert(id.to_string());
        }
    }
}

/// Best-effort device name for the `devices` table.
pub(crate) fn device_name() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "snapfind-device".into())
}

/// Platform slug stored in `devices.platform`.
pub(crate) fn platform_name() -> &'static str {
    if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "linux") {
        "linux"
    } else {
        "unknown"
    }
}
