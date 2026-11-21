//! Smart capture: the app captures the screen itself (global hotkey or
//! button), buffers it to a temp PNG, runs OCR for content-based filename
//! suggestions, and emits `filename-suggestions` with `origin: "smart"`.
//! The file is only written to its final location once the user picks a name
//! via `save_captured_screenshot` — the true "name before save" path.

use std::path::Path;

use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine as _;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_device_ai_apis::{DeviceAiApisExt, ImageSource, OcrOptions};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

#[cfg(target_os = "macos")]
const CMD_MOD: Modifiers = Modifiers::SUPER;
#[cfg(not(target_os = "macos"))]
const CMD_MOD: Modifiers = Modifiers::CONTROL;
use uuid::Uuid;

use crate::capture::suggest::generate_suggestions;
use crate::capture::{
    CaptureError, CaptureRequest, CaptureState, PendingCapture, CAPTURE_ERROR_EVENT,
    FILENAME_SUGGESTIONS_EVENT,
};
use crate::db::queries::now_ms;
use crate::db::DbState;
use crate::error::AppError;
use crate::ocr::on_device::normalize_result;

/// Perform a smart capture: screen → temp PNG → preview data URL → OCR →
/// suggestions. Emits nothing; the caller is responsible for emitting the
/// returned [`CaptureRequest`] (hotkey handler or `capture_screen_now`).
pub fn capture_now(
    app: &AppHandle,
    _db: &DbState,
    state: &CaptureState,
) -> Result<CaptureRequest, AppError> {
    let settings = state.settings();
    if !settings.enabled || !settings.smart_capture_enabled {
        return Err(AppError::InvalidInput("smart capture is disabled".into()));
    }

    let screens = screenshots::Screen::all().map_err(|e| AppError::Image(e.to_string()))?;
    let screen = screens
        .first()
        .ok_or_else(|| AppError::Image("no display found".into()))?;
    let image = screen.capture().map_err(|e| AppError::Image(e.to_string()))?;
    let (width, height) = (image.width(), image.height());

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
    let ocr_text = recognize_text(app, &temp_path);
    let suggestions = generate_suggestions("capture", "capture", created_at, ocr_text.as_deref());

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
        ocr_text: ocr_text.clone(),
    };

    state.store_pending(PendingCapture {
        temp_path,
        width,
        height,
        created_at,
        source: "capture".into(),
    });

    Ok(request)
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

/// Register the configured global hotkey (default `CmdOrCtrl+Shift+S`).
/// On press, runs `capture_now` and emits `filename-suggestions` (or
/// `capture-error` when the capture itself fails).
pub fn register_hotkey(app: &AppHandle, state: CaptureState, db: DbState) {
    let settings = state.settings();
    let Some(shortcut) = parse_shortcut(&settings.hotkey) else {
        tracing::warn!("could not parse configured hotkey {:?}", settings.hotkey);
        return;
    };
    tracing::info!(?shortcut, "registering global smart-capture hotkey");
    let capture_db = db.clone();
    let result = app.global_shortcut().on_shortcut(shortcut, move |app, _sc, event| {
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
    let search_key = db.lock().ok()
        .and_then(|conn| crate::db::queries::get_setting(&conn, "search_hotkey").ok().flatten())
        .unwrap_or_else(|| "CmdOrCtrl+Shift+F".into());
    if let Some(search_shortcut) = parse_shortcut(&search_key) {
        let _ = app.global_shortcut().on_shortcut(search_shortcut, move |app, _, event| {
            if event.state == ShortcutState::Pressed {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
                let _ = app.emit("search-summoned", ());
            }
        });
    }
}

/// Parse `"CmdOrCtrl+Shift+S"`-style accelerators into a `Shortcut`.
fn parse_shortcut(s: &str) -> Option<Shortcut> {
    let mut mods = Modifiers::empty();
    let mut code = None;
    for part in s.split('+') {
        let p = part.trim().to_ascii_lowercase();
        match p.as_str() {
            "ctrl" | "control" => mods |= Modifiers::CONTROL,
            "shift" => mods |= Modifiers::SHIFT,
            "alt" | "option" => mods |= Modifiers::ALT,
            "cmd" | "command" | "meta" | "super" | "cmdorctrl" => mods |= CMD_MOD,
            "" => {}
            _ => code = Some(code_from_key(&p)?),
        }
    }
    Some(Shortcut::new(Some(mods), code?))
}

fn code_from_key(k: &str) -> Option<Code> {
    use Code::*;
    Some(match k {
        "a" => KeyA,
        "b" => KeyB,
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

#[cfg(test)]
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
}
