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
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

/// Event emitted with a [`CaptureRequest`] when filename suggestions are ready.
pub const FILENAME_SUGGESTIONS_EVENT: &str = "filename-suggestions";

/// Event emitted with a [`CaptureError`] when a capture fails.
pub const CAPTURE_ERROR_EVENT: &str = "capture-error";

/// Number of suggestions the engine always produces (fixed contract).
pub const MAX_SUGGESTIONS: usize = 3;

/// Stable `CaptureError.code` values (mirrored by `src/lib/db/types.ts`).
pub const ERR_CAPTURE_FAILED: &str = "CAPTURE_FAILED";
pub const ERR_OCR_TIMEOUT: &str = "OCR_TIMEOUT";
pub const ERR_ANALYSIS_FAILED: &str = "ANALYSIS_FAILED";

/// Cap for the settled-id guard set. Ids only guard against late/racy event
/// emission after a request is saved, renamed or dismissed; stale ids are
/// harmless, so the set is simply cleared when it grows past this bound.
const MAX_SETTLED_IDS: usize = 1024;

/// Background-analysis lifecycle of a [`CaptureRequest`].
///
/// A request is emitted first with [`AnalysisStatus::Pending`] and provisional
/// (content-free) suggestions, then re-emitted with the same `id` once the
/// background analysis finishes — the frontend patches it in place.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AnalysisStatus {
    /// Suggestions already reflect image content (or no analysis is wanted).
    #[default]
    Complete,
    /// Analysis is running; suggestions are provisional.
    Pending,
    /// Analysis failed or timed out; suggestions are fallback (stem/date).
    Failed,
}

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
    /// Background-analysis lifecycle. `pending` means the suggestions are
    /// provisional and will be upgraded by a later event with the same `id`.
    #[serde(default)]
    pub analysis_status: AnalysisStatus,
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
    /// Watch subfolders of watched roots recursively (default off:
    /// screenshots-style direct watching only).
    #[serde(default)]
    pub watch_recursive: bool,
    /// Folder/file paths the watcher skips (component-prefix match).
    #[serde(default)]
    pub excluded_paths: Vec<String>,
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
            watch_recursive: false,
            excluded_paths: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureError {
    pub id: Option<String>,
    /// Stable machine-readable code (`CAPTURE_FAILED`, `OCR_TIMEOUT`,
    /// `ANALYSIS_FAILED`). Empty for legacy payloads.
    #[serde(default)]
    pub code: String,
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
    /// Requests awaiting (or undergoing) background content analysis.
    /// Both origins use it: smart requests are upgraded by the analysis
    /// thread, watch requests by the OCR queue worker (`on_ocr_completed`).
    tracked: Mutex<HashMap<String, CaptureRequest>>,
    /// Terminal ids (saved / renamed / discarded / dismissed). Guards against
    /// late event emission racing with settlement.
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

    pub fn store_pending(&self, id: &str, capture: PendingCapture) {
        if let Ok(mut guard) = self.inner.pending.lock() {
            guard.insert(id.to_string(), capture);
        }
    }

    pub fn take_pending(&self, id: &str) -> Option<PendingCapture> {
        self.inner
            .pending
            .lock()
            .ok()
            .and_then(|mut guard| guard.remove(id))
    }

    /// Register a request awaiting background analysis/enrichment.
    pub fn track(&self, request: CaptureRequest) {
        if let Ok(mut guard) = self.inner.tracked.lock() {
            guard.insert(request.id.clone(), request);
        }
    }

    /// Remove and return a tracked request. `None` when the request was never
    /// tracked or has already been settled/taken.
    pub fn take_tracked(&self, id: &str) -> Option<CaptureRequest> {
        self.inner
            .tracked
            .lock()
            .ok()
            .and_then(|mut guard| guard.remove(id))
    }

    /// Mark a request terminal (saved, renamed, discarded or dismissed):
    /// drop any tracked analysis and suppress late event emission.
    pub fn dismiss(&self, id: &str) {
        if let Ok(mut guard) = self.inner.tracked.lock() {
            guard.remove(id);
        }
        if let Ok(mut guard) = self.inner.dismissed.lock() {
            if guard.len() >= MAX_SETTLED_IDS {
                guard.clear();
            }
            guard.insert(id.to_string());
        }
    }

    /// True once [`CaptureState::dismiss`] has seen this id.
    pub fn is_dismissed(&self, id: &str) -> bool {
        self.inner
            .dismissed
            .lock()
            .map(|guard| guard.contains(id))
            .unwrap_or(false)
    }
}

/// Merge background-analysis results into a request: regenerate
/// content-based suggestions from the OCR text (keeping the provisional ones
/// when there is no text) and stamp the analysis status. Pure — unit-tested.
pub fn finalize_request(
    mut request: CaptureRequest,
    ocr_text: Option<String>,
    status: AnalysisStatus,
) -> CaptureRequest {
    let text = ocr_text
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map(str::to_string);
    if let Some(text) = text.as_deref() {
        let stem = request
            .image_path
            .as_deref()
            .and_then(|p| Path::new(p).file_stem())
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default();
        let stem = if stem.is_empty() { "capture" } else { &stem };
        request.suggestions =
            suggest::generate_suggestions(&request.source, stem, request.created_at, Some(text));
    }
    request.ocr_text = text;
    request.analysis_status = status;
    request
}

/// Emit a request unless it has already been settled. Returns whether the
/// event was emitted.
pub fn emit_if_active(app: &AppHandle, state: &CaptureState, request: &CaptureRequest) -> bool {
    if state.is_dismissed(&request.id) {
        return false;
    }
    match app.emit(FILENAME_SUGGESTIONS_EVENT, request) {
        Ok(()) => true,
        Err(err) => {
            tracing::warn!("failed to emit filename-suggestions: {err}");
            false
        }
    }
}

/// Called by the OCR queue worker after `ocr_results` for `image_id` is
/// persisted. When a watch-origin request is still awaiting content
/// analysis, regenerate its suggestions from the OCR text and re-emit
/// `filename-suggestions` with the same `id` (the frontend patches the toast
/// in place). No-op for any other image.
pub fn on_ocr_completed(app: &AppHandle, state: &CaptureState, image_id: &str, full_text: &str) {
    let Some(request) = state.take_tracked(image_id) else {
        return;
    };
    if request.origin != "watch" {
        // Smart-origin requests are finalized by their own analysis thread.
        state.track(request);
        return;
    }
    let finalized = finalize_request(
        request,
        Some(full_text.to_string()),
        AnalysisStatus::Complete,
    );
    emit_if_active(app, state, &finalized);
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

#[cfg(test)]
mod tests {
    use super::*;

    fn request(id: &str, origin: &str, image_path: Option<&str>) -> CaptureRequest {
        CaptureRequest {
            id: id.into(),
            origin: origin.into(),
            image_path: image_path.map(str::to_string),
            temp_path: None,
            preview_data_url: None,
            width: 100,
            height: 50,
            created_at: 1_700_000_000_000,
            source: "screenshot".into(),
            suggestions: vec![FilenameSuggestion {
                name: "provisional".into(),
                reason: "Captured 2023-11-14".into(),
                score: 0.5,
            }],
            ocr_text: None,
            analysis_status: AnalysisStatus::Pending,
        }
    }

    #[test]
    fn finalize_request_upgrades_suggestions_from_ocr_text() {
        let req = finalize_request(
            request("a", "watch", Some("/shots/wifi password.png")),
            Some("Wifi password hunter2".into()),
            AnalysisStatus::Complete,
        );
        assert_eq!(req.analysis_status, AnalysisStatus::Complete);
        assert_eq!(req.ocr_text.as_deref(), Some("Wifi password hunter2"));
        assert_eq!(req.suggestions.len(), MAX_SUGGESTIONS);
        assert_eq!(req.suggestions[0].name, "wifi-password-hunter2");
        assert!(req.suggestions[0].reason.starts_with("From image text:"));
    }

    #[test]
    fn finalize_request_keeps_provisional_suggestions_without_text() {
        let req = finalize_request(
            request("a", "smart", None),
            Some("   ".into()), // whitespace-only counts as no text
            AnalysisStatus::Failed,
        );
        assert_eq!(req.analysis_status, AnalysisStatus::Failed);
        assert_eq!(req.ocr_text, None);
        assert_eq!(req.suggestions[0].name, "provisional");
    }

    #[test]
    fn analysis_status_serializes_lowercase_and_defaults_to_complete() {
        assert_eq!(
            serde_json::to_string(&AnalysisStatus::Pending).unwrap(),
            "\"pending\""
        );
        let json = r#"{
            "id": "x", "origin": "watch", "imagePath": null, "tempPath": null,
            "previewDataUrl": null, "width": 1, "height": 1, "createdAt": 0,
            "source": "screenshot", "suggestions": [], "ocrText": null
        }"#;
        let parsed: CaptureRequest = serde_json::from_str(json).unwrap();
        assert_eq!(parsed.analysis_status, AnalysisStatus::Complete);
    }

    #[test]
    fn capture_error_carries_stable_code() {
        let err = CaptureError {
            id: Some("x".into()),
            code: ERR_OCR_TIMEOUT.into(),
            message: "timed out".into(),
        };
        let json = serde_json::to_string(&err).unwrap();
        assert!(json.contains("\"code\":\"OCR_TIMEOUT\""));
        // Legacy payloads without a code still deserialize.
        let legacy: CaptureError = serde_json::from_str(r#"{"id":null,"message":"boom"}"#).unwrap();
        assert_eq!(legacy.code, "");
    }

    #[test]
    fn tracked_requests_are_taken_once_and_dismissal_suppresses_them() {
        let state = CaptureState::new();
        state.track(request("a", "watch", Some("/x.png")));
        assert!(state.take_tracked("a").is_some());
        assert!(state.take_tracked("a").is_none(), "second take must miss");

        state.track(request("b", "watch", Some("/y.png")));
        state.dismiss("b");
        assert!(state.is_dismissed("b"));
        assert!(
            state.take_tracked("b").is_none(),
            "dismissed request is dropped"
        );
    }

    #[test]
    fn pending_captures_are_keyed_by_request_id() {
        let state = CaptureState::new();
        state.store_pending(
            "id-1",
            PendingCapture {
                temp_path: PathBuf::from("/tmp/snapfind-captures/id-1.png"),
                width: 1,
                height: 1,
                created_at: 0,
                source: "capture".into(),
            },
        );
        assert!(state.take_pending("id-1").is_some());
        assert!(state.take_pending("id-1").is_none());
        assert!(state.take_pending("other").is_none());
    }
}
