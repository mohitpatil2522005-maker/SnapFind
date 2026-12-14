//! Smart capture: the app captures the screen itself (global hotkey or
//! button), buffers it to a temp PNG, and offers suggestions *before* the
//! file is written to its final location — the true "name before save" path.
//!
//! Content analysis runs in the background: the request is emitted
//! immediately with provisional (date-based) suggestions and
//! `analysis_status: "pending"`, then re-emitted with the same `id` once the
//! bounded OCR step finishes (`analysis_status: "complete"` with
//! content-based suggestions) — or `"failed"` with fallback names on
//! error/timeout.

use std::path::{Path, PathBuf};
use std::sync::mpsc::{RecvTimeoutError, channel};
use std::time::{Duration, SystemTime};

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use tauri::{AppHandle, Emitter};

#[cfg(not(target_os = "android"))]
use tauri::Manager;
use tauri_plugin_device_ai_apis::{DeviceAiApisExt, ImageSource, OcrOptions};

#[cfg(not(target_os = "android"))]
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

#[cfg(not(target_os = "android"))]
#[cfg(target_os = "macos")]
const CMD_MOD: Modifiers = Modifiers::SUPER;
#[cfg(not(target_os = "android"))]
#[cfg(not(target_os = "macos"))]
const CMD_MOD: Modifiers = Modifiers::CONTROL;
use uuid::Uuid;

use crate::capture::suggest::generate_suggestions;
use crate::capture::{
    AnalysisStatus, CAPTURE_ERROR_EVENT, CaptureError, CaptureRequest, CaptureState,
    ERR_ANALYSIS_FAILED, ERR_OCR_TIMEOUT, FILENAME_SUGGESTIONS_EVENT, PendingCapture,
    emit_if_active, finalize_request,
};
use crate::db::DbState;
use crate::db::queries::now_ms;
use crate::error::AppError;
use crate::ocr::on_device::normalize_result;

/// Upper bound for the background OCR step. On expiry the user keeps the
/// fallback names and the request is finalized as `failed`.
pub const ANALYSIS_TIMEOUT: Duration = Duration::from_secs(5);

/// Orphaned capture buffers (`snapfind-captures/*.png`) older than this are
/// deleted on startup (crash between capture and save/discard).
pub const ORPHAN_MAX_AGE: Duration = Duration::from_secs(24 * 60 * 60);

/// Grab the primary display.
///
/// The `screenshots` crate is only a dependency on Windows and macOS: on Linux it
/// pulls `dbus` 0.9.12, which fails to compile against its own zbus `Proxy` API
/// (`error[E0277]` in `dbus-0.9.12/src/blocking.rs`). That single dependency broke
/// `cargo check` for the whole Linux build, so screen capture is Windows/macOS
/// only for now and returns a clear, actionable error elsewhere.
#[cfg(any(target_os = "windows", target_os = "macos"))]
fn capture_primary_screen() -> Result<(image::RgbaImage, u32, u32), AppError> {
    let screens = screenshots::Screen::all().map_err(|e| AppError::Image(e.to_string()))?;
    let screen = screens
        .first()
        .ok_or_else(|| AppError::Image("no display found".into()))?;
    let captured = screen
        .capture()
        .map_err(|e| AppError::Image(e.to_string()))?;
    let (width, height) = (captured.width(), captured.height());
    // `screenshots` 0.8 depends on `image` 0.24 while this crate uses 0.25, so
    // the captured buffer is a different (layout-identical) RGBA8 type.
    // Convert through the raw bytes instead of pinning two crate versions.
    let image = image::RgbaImage::from_raw(width, height, captured.into_raw())
        .ok_or_else(|| AppError::Image("capture buffer size mismatch".into()))?;
    Ok((image, width, height))
}

#[cfg(not(any(target_os = "windows", target_os = "macos")))]
fn capture_primary_screen() -> Result<(image::RgbaImage, u32, u32), AppError> {
    Err(AppError::InvalidInput(
        "smart capture is only supported on Windows and macOS".into(),
    ))
}

/// Perform a smart capture: screen → temp PNG → preview data URL → provisional
/// suggestions → background analysis. Returns as soon as the buffer and
/// preview exist; content-based suggestions arrive later via a second
/// `filename-suggestions` event with the same `id` (see [`spawn_analysis`]).
/// The file is only written to its final location once the user picks a name
/// via `save_captured_screenshot`.
#[cfg(not(target_os = "android"))]
pub fn capture_now(
    app: &AppHandle,
    _db: &DbState,
    state: &CaptureState,
) -> Result<CaptureRequest, AppError> {
    let settings = state.settings();
    if !settings.enabled || !settings.smart_capture_enabled {
        return Err(AppError::InvalidInput("smart capture is disabled".into()));
    }

    let (image, width, height) = capture_primary_screen()?;

    let id = Uuid::new_v4().to_string();
    let dir = std::env::temp_dir().join("snapfind-captures");
    std::fs::create_dir_all(&dir)?;
    let temp_path = dir.join(format!("{id}.png"));
    image
        .save(&temp_path)
        .map_err(|e| AppError::Image(e.to_string()))?;

    let bytes = std::fs::read(&temp_path)?;
    let preview_data_url = format!("data:image/png;base64,{}", BASE64.encode(bytes));

    let created_at = now_ms();
    // Provisional, content-free suggestions; the OCR-derived ones replace them
    // when the background analysis completes.
    let suggestions = generate_suggestions("capture", "capture", created_at, None);

    let request = CaptureRequest {
        id: id.clone(),
        origin: "smart".into(),
        image_path: None,
        temp_path: Some(temp_path.to_string_lossy().into_owned()),
        preview_data_url: Some(preview_data_url),
        width,
        height,
        created_at,
        source: "capture".into(),
        suggestions,
        ocr_text: None,
        analysis_status: AnalysisStatus::Pending,
    };

    state.store_pending(
        &id,
        PendingCapture {
            temp_path: temp_path.clone(),
            width,
            height,
            created_at,
            source: "capture".into(),
        },
    );
    state.track(request.clone());
    spawn_analysis(app.clone(), state.clone(), id, temp_path);

    Ok(request)
}

/// Why the background analysis produced no OCR text.
enum AnalysisError {
    Timeout,
    Failed(String),
}

/// Run content analysis in the background and upgrade the provisional
/// suggestions in place. Never panics the app; results for settled requests
/// (saved / discarded / dismissed while analyzing) are dropped.
pub fn spawn_analysis(app: AppHandle, state: CaptureState, id: String, temp_path: PathBuf) {
    std::thread::spawn(move || {
        let outcome = analyze_with_timeout(&app, &temp_path);
        let Some(request) = state.take_tracked(&id) else {
            return; // settled while analyzing — nothing to update
        };
        let (ocr_text, status) = match outcome {
            Ok(text) => (text, AnalysisStatus::Complete),
            Err(AnalysisError::Timeout) => {
                tracing::warn!(image_id = %id, "smart-capture analysis timed out");
                emit_error(
                    &app,
                    &id,
                    ERR_OCR_TIMEOUT,
                    "text analysis timed out; showing date-based names",
                );
                (None, AnalysisStatus::Failed)
            }
            Err(AnalysisError::Failed(message)) => {
                tracing::warn!(image_id = %id, "smart-capture analysis failed: {message}");
                emit_error(
                    &app,
                    &id,
                    ERR_ANALYSIS_FAILED,
                    "text analysis failed; showing date-based names",
                );
                (None, AnalysisStatus::Failed)
            }
        };
        let finalized = finalize_request(request, ocr_text, status);
        emit_if_active(&app, &state, &finalized);
    });
}

/// OCR the buffered capture, bounded by [`ANALYSIS_TIMEOUT`]. The OCR call
/// itself cannot be cancelled, so on timeout the worker thread is detached
/// and its (ignored) result is dropped.
fn analyze_with_timeout(app: &AppHandle, path: &Path) -> Result<Option<String>, AnalysisError> {
    let app = app.clone();
    let path = path.to_path_buf();
    let (tx, rx) = channel();
    std::thread::spawn(move || {
        let _ = tx.send(recognize_text(&app, &path));
    });
    match rx.recv_timeout(ANALYSIS_TIMEOUT) {
        Ok(text) => Ok(text),
        Err(RecvTimeoutError::Timeout) => Err(AnalysisError::Timeout),
        Err(RecvTimeoutError::Disconnected) => {
            Err(AnalysisError::Failed("analysis worker crashed".into()))
        }
    }
}

fn emit_error(app: &AppHandle, id: &str, code: &str, message: &str) {
    let payload = CaptureError {
        id: Some(id.to_string()),
        code: code.to_string(),
        message: message.to_string(),
    };
    if let Err(err) = app.emit(CAPTURE_ERROR_EVENT, &payload) {
        tracing::warn!("failed to emit capture-error: {err}");
    }
}

/// Best-effort synchronous OCR for the pre-save flow. Returns `None` when the
/// engine is unavailable, recognize fails, or no text is found — suggestions
/// then fall back to stem/date names.
fn recognize_text(app: &AppHandle, path: &Path) -> Option<String> {
    let options = OcrOptions::new().with_languages(vec!["en".to_string()]);
    match app.device_ai_apis().vision_recognize_text(
        ImageSource::from_path(path.to_string_lossy().into_owned()),
        options,
    ) {
        Ok(result) => {
            let (full_text, _blocks) = normalize_result(&result);
            let full_text = full_text.trim();
            if full_text.is_empty() {
                None
            } else {
                Some(full_text.to_string())
            }
        }
        Err(err) => {
            tracing::warn!("OCR during smart capture failed: {err}");
            None
        }
    }
}

/// Delete leftover capture buffers under `dir` older than `max_age`.
/// Returns the number of files removed. Never fails the caller.
pub fn cleanup_orphaned_captures(dir: &Path, max_age: Duration) -> u32 {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    let mut removed = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() || path.extension().map(|e| e != "png").unwrap_or(true) {
            continue;
        }
        let old = entry
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|mtime| SystemTime::now().duration_since(mtime).ok())
            .map(|age| age > max_age)
            .unwrap_or(false);
        if old && std::fs::remove_file(&path).is_ok() {
            removed += 1;
        }
    }
    removed
}

/// Startup housekeeping: drop orphaned `snapfind-captures` buffers from
/// earlier runs (crash between capture and save/discard).
pub fn cleanup_temp_captures() {
    let dir = std::env::temp_dir().join("snapfind-captures");
    let removed = cleanup_orphaned_captures(&dir, ORPHAN_MAX_AGE);
    if removed > 0 {
        tracing::info!(removed, "cleaned up orphaned capture buffers");
    }
}

/// Register the configured global hotkey (default `CmdOrCtrl+Shift+S`).
/// On press, runs `capture_now` and emits `filename-suggestions` (or
/// `capture-error` when the capture itself fails).
#[cfg(not(target_os = "android"))]
pub fn register_hotkey(app: &AppHandle, state: CaptureState, db: DbState) {
    let settings = state.settings();
    let Some(shortcut) = parse_shortcut(&settings.hotkey) else {
        tracing::warn!("could not parse configured hotkey {:?}", settings.hotkey);
        return;
    };
    tracing::info!(?shortcut, "registering global smart-capture hotkey");
    let capture_db = db.clone();
    let result = app
        .global_shortcut()
        .on_shortcut(shortcut, move |app, _sc, event| {
            if event.state != ShortcutState::Pressed {
                return;
            }
            match capture_now(app, &capture_db, &state) {
                Ok(request) => {
                    if let Err(err) = app.emit(FILENAME_SUGGESTIONS_EVENT, &request) {
                        tracing::warn!("failed to emit filename-suggestions: {err}");
                    }
                }
                Err(err) => {
                    let payload = CaptureError {
                        id: None,
                        code: crate::capture::ERR_CAPTURE_FAILED.to_string(),
                        message: err.to_string(),
                    };
                    if let Err(emit_err) = app.emit(CAPTURE_ERROR_EVENT, &payload) {
                        tracing::warn!("failed to emit capture-error: {emit_err}");
                    }
                }
            }
        });
    if let Err(err) = result {
        tracing::error!("failed to register hotkey {shortcut:?}: {err}");
    }
    let search_key = db
        .lock()
        .ok()
        .and_then(|conn| {
            crate::db::queries::get_setting(&conn, "search_hotkey")
                .ok()
                .flatten()
        })
        .unwrap_or_else(|| DEFAULT_SEARCH_HOTKEY.into());
    if let Err(err) = register_search_hotkey(app, &search_key) {
        tracing::error!(error = %err, "failed to register the search hotkey");
    }
}

/// Default accelerator that summons SnapFind from anywhere.
pub const DEFAULT_SEARCH_HOTKEY: &str = "CmdOrCtrl+Shift+F";

/// Shortcut currently bound to "summon SnapFind".
///
/// Tracked so the settings window can replace the binding at runtime instead
/// of requiring a restart.
#[cfg(not(target_os = "android"))]
static SEARCH_HOTKEY: std::sync::Mutex<Option<Shortcut>> = std::sync::Mutex::new(None);

/// Register (or replace) the global shortcut that summons SnapFind.
///
/// `shortcut` uses the accelerator syntax accepted by [`parse_shortcut`],
/// e.g. `"Ctrl+Alt+Shift+S"`. The previous binding is unregistered first, so
/// the user can change the shortcut in Settings and use it immediately.
#[cfg(not(target_os = "android"))]
pub fn register_search_hotkey(app: &AppHandle, shortcut: &str) -> Result<(), String> {
    let parsed = parse_shortcut(shortcut)
        .ok_or_else(|| format!("could not parse the shortcut {shortcut:?}"))?;

    // Re-selecting the binding that is already active is a no-op: the global
    // hotkey manager would report it as a duplicate registration.
    if SEARCH_HOTKEY
        .lock()
        .ok()
        .and_then(|current| *current)
        .is_some_and(|current| current == parsed)
    {
        return Ok(());
    }

    // Register the new binding first: the global hotkey manager refuses a
    // shortcut that another app already owns, which is exactly the conflict
    // check the settings window advertises. Only after the new binding is
    // accepted is the old one released, so a rejected change leaves the
    // previous shortcut working.
    app.global_shortcut()
        .on_shortcut(parsed, move |app, _, event| {
            if event.state == ShortcutState::Pressed {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
                let _ = app.emit("search-summoned", ());
            }
        })
        .map_err(|err| err.to_string())?;

    if let Ok(mut current) = SEARCH_HOTKEY.lock() {
        if let Some(previous) = current.take() {
            if previous != parsed {
                if let Err(err) = app.global_shortcut().unregister(previous) {
                    tracing::warn!(error = %err, "could not unregister the previous search hotkey");
                }
            }
        }
        *current = Some(parsed);
    }
    tracing::info!(?parsed, "registered the search hotkey");
    Ok(())
}

/// Validate an accelerator string without registering it.
///
/// Used by the settings command so an invalid shortcut is rejected before it
/// is persisted.
#[cfg(not(target_os = "android"))]
pub fn validate_shortcut(shortcut: &str) -> Result<(), String> {
    parse_shortcut(shortcut)
        .map(|_| ())
        .ok_or_else(|| format!("could not parse the shortcut {shortcut:?}"))
}

/// Parse `"CmdOrCtrl+Shift+S"`-style accelerators into a `Shortcut`.
#[cfg(not(target_os = "android"))]
pub fn parse_shortcut(s: &str) -> Option<Shortcut> {
    let mut mods = Modifiers::empty();
    let mut code = None;
    for part in s.split('+') {
        let p = part.trim().to_ascii_lowercase();
        match p.as_str() {
            "ctrl" | "control" => mods |= Modifiers::CONTROL,
            "shift" => mods |= Modifiers::SHIFT,
            "alt" | "option" => mods |= Modifiers::ALT,
            "cmd" | "command" | "meta" | "super" | "cmdorctrl" => mods |= CMD_MOD,
            // The settings window shows a "Win" chip (the Windows key).
            "win" | "windows" => mods |= Modifiers::SUPER,
            "" => {}
            _ => code = Some(code_from_key(&p)?),
        }
    }
    Some(Shortcut::new(Some(mods), code?))
}

#[cfg(not(target_os = "android"))]
fn code_from_key(k: &str) -> Option<Code> {
    use Code::*;
    Some(match k {
        "a" => KeyA,
        "c" => KeyC,
        "d" => KeyD,
        "e" => KeyE,
        "f" => KeyF,
        "g" => KeyG,
        "h" => KeyH,
        "i" => KeyI,
        "j" => KeyJ,
        "k" => KeyK,
        "l" => KeyL,
        "m" => KeyM,
        "n" => KeyN,
        "o" => KeyO,
        "p" => KeyP,
        "q" => KeyQ,
        "r" => KeyR,
        "s" => KeyS,
        "t" => KeyT,
        "u" => KeyU,
        "v" => KeyV,
        "w" => KeyW,
        "x" => KeyX,
        "y" => KeyY,
        "z" => KeyZ,
        "0" => Digit0,
        "1" => Digit1,
        "2" => Digit2,
        "3" => Digit3,
        "4" => Digit4,
        "5" => Digit5,
        "6" => Digit6,
        "7" => Digit7,
        "8" => Digit8,
        "9" => Digit9,
        "f1" => F1,
        "f2" => F2,
        "f3" => F3,
        "f4" => F4,
        "f5" => F5,
        "f6" => F6,
        "f7" => F7,
        "f8" => F8,
        "f9" => F9,
        "f10" => F10,
        "f11" => F11,
        "f12" => F12,
        "space" => Space,
        "enter" => Enter,
        "escape" => Escape,
        _ => return None,
    })
}

#[cfg(all(test, not(target_os = "android")))]
mod tests {
    use super::*;

    #[test]
    fn parses_default_hotkey() {
        let sc = parse_shortcut("CmdOrCtrl+Shift+S").expect("default hotkey must parse");
        assert!(sc.mods.contains(CMD_MOD));
        assert!(sc.mods.contains(Modifiers::SHIFT));
        assert_eq!(sc.key, Code::KeyS);
    }

    #[test]
    fn parse_is_case_and_space_insensitive() {
        let sc = parse_shortcut(" ctrl + Alt + F5 ").expect("must parse");
        assert!(sc.mods.contains(Modifiers::CONTROL));
        assert!(sc.mods.contains(Modifiers::ALT));
        assert_eq!(sc.key, Code::F5);
    }

    #[test]
    fn unknown_key_fails_gracefully() {
        assert!(parse_shortcut("Ctrl+NotAKey").is_none());
    }

    #[test]
    fn windows_key_parses_as_the_super_modifier() {
        let sc = parse_shortcut("Win+Ctrl+Alt+Shift+S").expect("must parse");
        assert!(sc.mods.contains(Modifiers::SUPER));
        assert!(sc.mods.contains(Modifiers::CONTROL));
        assert!(sc.mods.contains(Modifiers::ALT));
        assert!(sc.mods.contains(Modifiers::SHIFT));
        assert_eq!(sc.key, Code::KeyS);
    }

    #[test]
    fn validate_shortcut_accepts_valid_and_rejects_invalid() {
        assert!(validate_shortcut("Ctrl+Alt+Shift+S").is_ok());
        assert!(validate_shortcut("Ctrl+NotAKey").is_err());
    }

    #[test]
    fn default_search_hotkey_parses() {
        let sc = parse_shortcut(DEFAULT_SEARCH_HOTKEY).expect("default must parse");
        assert!(sc.mods.contains(CMD_MOD));
        assert!(sc.mods.contains(Modifiers::SHIFT));
        assert_eq!(sc.key, Code::KeyF);
    }

    fn temp_subdir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("snapfind-test-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn cleanup_removes_only_old_png_files() {
        let dir = temp_subdir("cleanup");
        let old_png = dir.join("old.png");
        let new_png = dir.join("new.png");
        let old_txt = dir.join("old.txt");
        std::fs::write(&old_png, b"x").unwrap();
        std::fs::write(&new_png, b"x").unwrap();
        std::fs::write(&old_txt, b"x").unwrap();

        // Everything is fresh: nothing may be removed with a large max age.
        assert_eq!(
            cleanup_orphaned_captures(&dir, Duration::from_secs(3600)),
            0
        );
        assert!(old_png.exists() && new_png.exists() && old_txt.exists());

        // Zero max age treats every file as orphaned, but only PNGs go.
        assert_eq!(cleanup_orphaned_captures(&dir, Duration::ZERO), 2);
        assert!(!old_png.exists() && !new_png.exists());
        assert!(old_txt.exists());

        // Missing dir is a no-op.
        assert_eq!(
            cleanup_orphaned_captures(&dir.join("nope"), Duration::ZERO),
            0
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
}
