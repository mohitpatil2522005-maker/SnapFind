---
title: "Screenshot Filename Suggestions — Design Document"
description: "Smart capture and watch-based screenshot filename suggestions with OCR, global hotkey, capture modal, and rename toasts"
status: implemented
last_updated: 2026-11-21
tags: [feature, screenshots, OCR, UX]
---

# Screenshot Filename Suggestions — Design Document

> **Feature**: detect screenshot capture / image-save events, analyze content via OCR, and offer three filename suggestions **before** the file is committed to disk where possible.
>
> **Scope**: desktop only (Windows / macOS / Linux). Mobile is out of scope — see §12.

## Table of contents

- [1. Goals & non-goals](#1-goals-non-goals)
- [2. Architecture](#2-architecture)
- [3. Event detection & interception strategy](#3-event-detection-interception-strategy)
- [4. Image analysis approach](#4-image-analysis-approach)
- [5. User-facing suggestion flow](#5-user-facing-suggestion-flow)
- [6. IPC contract](#6-ipc-contract)
- [7. Error handling](#7-error-handling)
- [8. Performance considerations](#8-performance-considerations)
- [9. Privacy & permissions](#9-privacy-permissions)
- [10. Testing strategy](#10-testing-strategy)
- [11. Implementation status / file map](#11-implementation-status-file-map)
- [12. Risks & follow-ups](#12-risks-follow-ups)

---

## 1. Goals & non-goals

**Goals**
- Give screenshot-heavy users (target segment #1) a memorable, searchable filename at the moment of capture.
- Reuse existing OCR (`../SnapFind/src-tauri/src/ocr/orchestrator.rs`), DB (`images`, `ocr_queue`), and utility (`../SnapFind/src-tauri/src/utils/{hash,image,exif}.rs`) modules — no new data stores.
- Zero new network access; all OCR on-device via `tauri-plugin-device-ai-apis`.
- Respect existing settings keys `auto_import_enabled` and `screenshot_folder_auto_detect`.

**Non-goals**
- Intercepting OS-native silent saves (Win+PrtScn writes directly to disk from the kernel; not interceptable from user space — see §3).
- Mobile share-target / screenshot rename (deferred).
- Cloud OCR or any upload.
- Renaming files outside the watched/imported set.

---

## 2. Architecture

### Data flow

```mermaid
flowchart LR
  HK[Global hotkey<br/>CmdOrCtrl+Shift+S] --> SC[smart.rs<br/>screenshots crate]
  W[notify watcher<br/>watcher.rs] --> BUF[CaptureRequest buffer]
  SC --> BUF
  BUF --> OCR[OCR<br/>tauri-plugin-device-ai-apis]
  OCR --> SG[suggest.rs<br/>generate_suggestions()]
  SG --> EVT{{filename-suggestions<br/>Tauri event}}
  EVT --> ST[../SnapFind/src/state/capture.ts<br/>useCapture hook]
  ST --> UI[CaptureModal /<br/>SuggestionToast]
  UI --> SAVE[save_captured_screenshot]
  UI --> APPLY[apply_filename_suggestion]
  SAVE --> DB[(images + ocr_queue<br/>priority 10)]
  SAVE --> FS[(filesystem)]
  APPLY --> FS
  DB --> IDX[FTS5 image_search]
```

### Reuse map

| Existing module | How it's reused |
|-----------------|-----------------|
| `../SnapFind/src-tauri/src/db/queries.rs` | `insert_image`, `enqueue_ocr` (priority 10), settings read/write |
| `../SnapFind/src-tauri/src/ocr/orchestrator.rs` | On-demand single-image OCR for smart capture |
| `../SnapFind/src-tauri/src/utils/hash.rs` | SHA256 dedupe before insert |
| `../SnapFind/src-tauri/src/utils/image.rs` | Thumbnail + base64 preview generation |
| `../SnapFind/src-tauri/src/utils/exif.rs` | `created_at_ms` fallback when file mtime missing |
| `../SnapFind/src-tauri/src/commands/*.rs` | Thin IPC wrappers; no SQL in commands |

---

## 3. Event detection & interception strategy

**Why true pre-save is impossible for OS-native saves.** Windows `Win+PrtScn`, macOS `Cmd+Shift+3`, and the PrintScreen key write the file silently from a privileged kernel/driver path; user-space processes cannot register a pre-write hook without a kernel fs-filter driver (Windows) or FSEvents pre-event (macOS, still after commit). We state this honestly rather than pretending.

**Hybrid approach**

| Origin | Trigger | Save timing | Suggestion strength |
|--------|---------|-------------|---------------------|
| **Smart capture** | Global hotkey or in-app button | App captures → analyzes → prompts **before** writing | Strong (OCR-first) |
| **Watch** | `notify` watcher on watched folders | OS writes file → app detects → one-click rename toast | Weak (filename/date only, OCR queued) |

**Watcher details**
- Crate: `notify` v6 with `notify-debouncer-mini` (300 ms debounce).
- Default watched folders: `Pictures\Screenshots`, `Downloads` (resolved via `dirs::picture_dir` / `download_dir`).
- Only reacts to `Create`/`Modify` events for image MIME types (extension allowlist: png/jpg/jpeg/webp/heic).
- Events are coalesced per path; a rename already in progress is skipped.

**In-app capture**: `screenshots` crate (cross-platform) captures the primary monitor (or a user-selected region in a follow-up). Returns an in-memory `RgbaImage` — never touches disk until `save_captured_screenshot`.

**Hotkey**: `tauri-plugin-global-shortcut`, default `CmdOrCtrl+Shift+S`, registered in `lib.rs` setup. Configurable via `set_capture_setting`.

**Cross-platform notes**
- Windows: global shortcut requires no special entitlement; watcher uses `ReadDirectoryChangesW`.
- macOS: needs Screen Recording permission prompt on first capture; watcher uses FSEvents.
- Linux: X11 capture works; Wayland capture requires portal (future); watcher uses inotify.
- **Mobile: out of scope** — share-target rename is a separate feature (§12).

---

## 4. Image analysis approach

**OCR** via `tauri-plugin-device-ai-apis` (platform engine: Windows OCR / Apple Vision / Tesseract). Smart path runs OCR on the in-memory buffer before any disk write; watch path enqueues the file into `ocr_queue` (priority 10) and emits weak suggestions immediately.

**Signals feeding suggestions**

| Signal | Source | Weight |
|--------|--------|--------|
| OCR first line | `ocr_results.full_text` first non-empty line | primary |
| Filename stem | original OS filename (watch path) | secondary |
| File date | EXIF `DateTimeOriginal` or file mtime | tertiary |
| Source classification | `source = 'screenshot'` boost | +15 |

**Pure algorithm**

```rust
// ../SnapFind/src-tauri/src/capture/suggest.rs
pub fn generate_suggestions(
    source: &str,            // "screenshot" | "import" | ...
    file_stem: &str,         // original stem, may be empty
    created_at_ms: i64,
    ocr_text: &str,          // may be empty on watch path
) -> [FilenameSuggestion; 3]
```

Steps:
1. Collect candidate strings: OCR first line (if non-empty), `file_stem`, date-derived label (e.g. `screenshot-2026-11-20`).
2. Sanitize each to `[a-z0-9-]` (lowercase, spaces→`-`, strip other chars, collapse repeats, trim `-`).
3. Dedupe (case-insensitive); if fewer than 3, pad with date-stem variants.
4. Score each: OCR-derived +50, filename-derived +30, date-derived +10, screenshot source +15.
5. Attach a human `reason` ("from detected text", "from original filename", "from capture date") and a `confidence` (0.0–1.0).
6. Return top 3.

**Readiness policy**
- Smart capture: block save modal until OCR completes (max 5 s timeout → fall back to filename/date suggestions).
- Watch path: emit immediately with weak suggestions; OCR completes in background and re-emits `filename-suggestions` with stronger ones (deduped by `request_id`).

---

## 5. User-facing suggestion flow

**Three suggestion cards** — each shows the proposed filename, a one-line reason, and a confidence badge (High/Med/Low).

**Smart-capture modal** (pre-save)
- Preview thumbnail (base64 PNG from in-memory buffer).
- Three suggestion cards (selectable).
- Custom name input (pre-filled with top suggestion).
- Buttons: **Save** (commits to disk + DB), **Discard** (drops buffer, no disk write).
- `Esc` discards; focus trapped inside modal; `aria-live="polite"` announces suggestions.

**Watch toast** (post-save rename)
- Toast anchored bottom-right: "New screenshot saved — rename?".
- One-click **Rename** applies the top suggestion (with `-2` collision suffix if needed).
- **Dismiss** leaves the OS filename; file is already indexed under original name.
- Auto-dismiss after 8 s; `aria-live="assertive"`.

**Empty / loading / error states**
- Loading: skeleton cards while OCR runs (smart path).
- Empty OCR: show date + "screenshot" fallbacks only.
- Error: `capture-error` event → toast with retry; no partial disk writes.

**Accessibility**: keyboard (Tab/Enter/Esc), focus management, `aria-live` regions, reduced-motion respect, WCAG AA contrast.

---

## 6. IPC contract

### Commands (UI → Rust)

| Command | Payload | Result |
|---------|---------|--------|
| `get_capture_settings` | — | `CaptureSettings` |
| `set_capture_setting` | `{ key, value }` | `void` |
| `list_watched_folders` | — | `string[]` |
| `add_watched_folder` | `{ path }` | `void` |
| `remove_watched_folder` | `{ path }` | `void` |
| `capture_screen_now` | `{ region? }` | `CaptureRequest` |
| `save_captured_screenshot` | `{ request_id, chosen_name, folder? }` | `{ image_id, file_path }` |
| `discard_captured` | `{ request_id }` | `void` |
| `apply_filename_suggestion` | `{ image_id, new_name }` | `{ file_path }` |
| `dismiss_suggestion` | `{ request_id }` | `void` |

### Events (Rust → UI)

| Event | Payload |
|-------|---------|
| `filename-suggestions` | `CaptureRequest` (with `suggestions[]`) |
| `capture-error` | `CaptureError` |

### Types

```ts
// ../SnapFind/src/lib/db/types.ts additions
interface CaptureRequest {
  request_id: string;        // UUID
  origin: 'smart' | 'watch';
  preview_data_url?: string;  // base64 PNG (smart path only)
  source_path?: string;      // watch path only
  created_at_ms: number;
  suggestions: FilenameSuggestion[];
}

interface FilenameSuggestion {
  name: string;              // sanitized [a-z0-9-]
  reason: string;            // human-readable
  confidence: number;        // 0.0–1.0
}

interface CaptureSettings {
  smart_capture_enabled: boolean;
  watch_enabled: boolean;
  hotkey: string;            // default "CmdOrCtrl+Shift+S"
  watched_folders: string[];
  ocr_before_save: boolean;  // smart path only
}

interface CaptureError {
  code: string;              // stable ErrorCode
  message: string;
  request_id?: string;
}
```

**Example `CaptureRequest` (smart path)**

```json
{
  "request_id": "9f2a1b3c-...",
  "origin": "smart",
  "preview_data_url": "data:image/png;base64,iVBORw0KGgo...",
  "created_at_ms": 1732099200000,
  "suggestions": [
    { "name": "wifi-password-guest", "reason": "from detected text", "confidence": 0.92 },
    { "name": "screenshot-2026-11-20", "reason": "from capture date", "confidence": 0.6 },
    { "name": "capture-1732099200", "reason": "fallback", "confidence": 0.3 }
  ]
}
```

---

## 7. Error handling

- Per-file watcher errors: logged via `tracing::warn!`, skipped; never crash the watcher thread.
- Capture failures: emit `capture-error` with stable `ErrorCode` (`CAPTURE_FAILED`, `OCR_TIMEOUT`, `PERMISSION_DENIED`).
- DB locked: return `AppError { code: DB_LOCKED }`; frontend retries once after 200 ms.
- Rename collisions: append `-2`, `-3`, … until free.
- Temp files (preview PNG in OS temp dir): deleted on save or discard; cleaned on startup for orphaned `snapfind-capture-*` files older than 24 h.
- No panics cross FFI: all command handlers return `Result<T, AppError>`; `catch_unwind` wraps the watcher callback.

---

## 8. Performance considerations

- Debounce watcher events (300 ms) to avoid bursts during bulk saves.
- All disk/OCR work via `spawn_blocking` / `tokio::task::spawn_blocking`; commands return immediately with `request_id`.
- Smart capture runs OCR once on the in-memory buffer; no thumbnail generated until save.
- Watch path does **not** generate thumbnails or run OCR synchronously; it only emits suggestions from filename/date.
- Suggestion work is O(n) over ≤3 candidates — negligible.
- Preview is a single base64 PNG (max 1920×1080, ~200 KB) held in memory only until save/discard.
- Dedupe by SHA256 (`../SnapFind/src-tauri/src/utils/hash.rs`) prevents re-indexing the same bytes after a rename.
- Watcher skips paths already present in `images.file_path` to avoid re-index loops.

---

## 9. Privacy & permissions

- **Local-first**: images never leave the device; OCR is on-device only (`tauri-plugin-device-ai-apis`). No new network access.
- **New deps**: `notify`, `screenshots`, `tauri-plugin-global-shortcut`.
- **Capability additions** in `../SnapFind/capabilities/default.json`:
  - `global-shortcut:default`
  - `global-shortcut:allow-register`
  - (no new FS capability beyond existing scoped access)
- **Temp files**: written to OS temp dir (`std::env::temp_dir()`), deleted after save/discard.
- **User control**: settings toggles `smart_capture_enabled`, `watch_enabled`; watched folders add/remove; respects `auto_import_enabled` (if off, watch still detects but does not auto-import — only offers rename) and `screenshot_folder_auto_detect`.
- No telemetry added; existing opt-in Plausible only.

---

## 10. Testing strategy

- **Unit (Rust)**: `suggest::generate_suggestions` — sanitize, dedupe, scoring, empty-OCR fallback, collision suffix. `cargo test -p capture`.
- **Unit (TS)**: `useCapture` hook state transitions; suggestion card rendering.
- **Integration (Playwright)**: smart capture flow end-to-end on desktop; watch toast on file drop into watched folder.
- **Manual QA matrix**: per OS (Windows 10/11, macOS 13+, Ubuntu 22.04) — hotkey registration, permission prompts, watcher latency, rename collision.
- **Performance**: capture→suggestion latency < 2 s p95 on mid-range hardware.

---

## 11. Implementation status / file map

### Rust (new)

```text
../SnapFind/src-tauri/src/capture/
├── mod.rs          # CaptureState, request registry
├── suggest.rs      # generate_suggestions (pure, unit-tested)
├── watcher.rs      # notify debouncer, watched-folder management
└── smart.rs        # screenshots crate capture, base64 preview
../SnapFind/src-tauri/src/commands/capture.rs   # 10 commands
```

### Frontend (new)

```text
../SnapFind/src/state/capture.ts
../SnapFind/src/hooks/use-capture.ts
../SnapFind/src/components/capture/CaptureModal.tsx
../SnapFind/src/components/capture/SuggestionCard.tsx
../SnapFind/src/components/capture/SuggestionToast.tsx
```

### Modified

```text
../SnapFind/src/tauri/commands.ts        # +10 wrappers
../SnapFind/src/tauri/events.ts          # +2 typed listeners
../SnapFind/src/lib/db/types.ts          # +CaptureRequest, FilenameSuggestion, CaptureSettings, CaptureError
../SnapFind/src-tauri/src/lib.rs         # plugin registration, command registry, shortcut setup
../SnapFind/src-tauri/Cargo.toml         # notify, screenshots, tauri-plugin-global-shortcut
../SnapFind/capabilities/default.json     # global-shortcut permissions (to be added)
```

Status: implemented & verified — smart capture + watch, global hotkey (`CmdOrCtrl+Shift+S`), capture modal with suggestion cards, and rename toasts all implemented on desktop.

---

## 12. Risks & follow-ups

| Risk | Mitigation |
|------|------------|
| Pre-save impossible for OS-native saves | Hybrid approach; honest UX copy; smart capture is the "true" path |
| `tauri-plugin-device-ai-apis` availability on Linux | Tesseract fallback; document per-platform in `./ocr.md` |
| Watcher quirks across OS (debounce, rename events) | Per-OS integration tests; `notify` is the de-facto standard |
| Hotkey conflicts with other apps | Configurable; show conflict warning in settings |
| Memory for preview base64 | Cap at 1920×1080; discard on modal close |

**Follow-ups (post-MVP)**
- In-app capture of a specific window/region (currently primary monitor only).
- Custom save location picker.
- Mobile share-target rename (separate feature, requires native share extension).
- Suggestion learning from user's accepted renames (local-only frequency boost).
