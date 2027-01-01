---
title: "Screenshot Filename Suggestions — Engineering Specification"
description: "Interception of screenshot-capture and image-save events, background image analysis, and the three-suggestion name-before-save flow (smart capture + watch rename)"
status: implemented
last_updated: 2026-11-21
tags: [feature, screenshots, OCR, UX, spec]
---

# Screenshot Filename Suggestions — Engineering Specification

> **Feature**: detect screenshot-capture and image-save events, run a background
> analysis on the captured image content, and present **three filename
> suggestions before the file is committed to disk** wherever the platform
> allows it.
>
> **Scope**: desktop only (Windows / macOS / Linux). Mobile is out of scope —
> see §12. This document describes the implementation in
> `../SnapFind/src-tauri/src/capture/` and `../SnapFind/src/components/capture/`.

## Table of contents

- [1. Goals & non-goals](#1-goals--non-goals)
- [2. Architecture and component breakdown](#2-architecture-and-component-breakdown)
- [3. Event detection & interception strategy](#3-event-detection--interception-strategy)
- [4. Image analysis approach](#4-image-analysis-approach)
- [5. User-facing suggestion flow](#5-user-facing-suggestion-flow)
- [6. IPC contract](#6-ipc-contract)
- [7. Error handling](#7-error-handling)
- [8. Performance considerations](#8-performance-considerations)
- [9. Privacy & permissions](#9-privacy--permissions)
- [10. Testing strategy](#10-testing-strategy)
- [11. Implementation status / file map](#11-implementation-status--file-map)
- [12. Risks & follow-ups](#12-risks--follow-ups)

---

## 1. Goals & non-goals

**Goals**

- Give screenshot-heavy users a memorable, searchable filename at the moment of
  capture — three candidates, always exactly three (`MAX_SUGGESTIONS = 3`).
- **Name before save** for app-owned capture: the file is not written to its
  final location until the user picks a name.
- **Instant rename** for OS-owned saves: the OS writes the file first (this
  cannot be intercepted from user space — §3), the app detects it and offers
  one-click rename.
- Analysis runs **in the background**: the UI is never blocked on OCR; the
  suggestion list is upgraded in place when analysis finishes.
- Reuse existing modules — OCR (`../SnapFind/src-tauri/src/ocr/`), DB
  (`images`, `ocr_queue`), utilities (`../SnapFind/src-tauri/src/utils/`) —
  no new data stores, no new dependencies.
- Zero new network access; all analysis is on-device.

**Non-goals**

- Kernel-level interception of OS-native silent saves (Win+PrtScn writes the
  file from a privileged path; see §3).
- Mobile share-target / screenshot rename (deferred).
- Cloud OCR or any upload.
- Renaming files outside the watched/imported set.
- ML captioning/embedding models for naming (see §4 for the algorithm choice
  and the upgrade path).

---

## 2. Architecture and component breakdown

### Component ownership

| Layer | Component                                    | Responsibility                                                                                                                                    |
| ----- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rust  | `capture/smart.rs`                           | App-owned capture: screen → temp PNG → preview → **background analysis thread** (bounded OCR)                                                     |
| Rust  | `capture/watcher.rs`                         | `notify` watcher for OS-owned image saves; indexes the file and emits provisional rename suggestions                                              |
| Rust  | `capture/suggest.rs`                         | **Pure** suggestion engine (slug + scoring + dedupe); no IO; fully unit-tested                                                                    |
| Rust  | `capture/mod.rs`                             | IPC payloads (`CaptureRequest`, `FilenameSuggestion`, `CaptureError`), request registry (tracked/settled), `finalize_request`, `on_ocr_completed` |
| Rust  | `ocr/orchestrator.rs`                        | OCR queue worker; after persisting `ocr_results` it upgrades tracked watch-origin requests                                                        |
| Rust  | `commands/capture.rs`                        | Thin Tauri command wrappers (10 commands; no SQL in commands)                                                                                     |
| TS    | `src/state/capture.ts`                       | Legend-State store; routes events to toast/modal; patches requests in place by `id`; settled-id guard                                             |
| TS    | `src/hooks/use-capture.ts`                   | Subscribes to `filename-suggestions` / `capture-error` with cleanup                                                                               |
| TS    | `src/components/capture/CaptureModal.tsx`    | Smart-origin pre-save dialog (preview, 3 cards, custom name, Save/Discard)                                                                        |
| TS    | `src/components/capture/SuggestionToast.tsx` | Watch-origin rename toasts + analysis/error strip                                                                                                 |
| TS    | `src/components/capture/SuggestionCard.tsx`  | One suggestion: name, reason, confidence bar                                                                                                      |

### Data flow

```mermaid
flowchart LR
  HK[Global hotkey<br/>CmdOrCtrl+Shift+S] --> SC[smart.rs<br/>screenshots crate]
  SC --> TMP[temp PNG + base64 preview]
  TMP --> EVT1{{filename-suggestions<br/>analysisStatus: pending}}
  TMP --> AN[background analysis thread<br/>OCR ≤ 5 s]
  AN --> EVT2{{filename-suggestions<br/>same id, upgraded}}
  W[notify watcher<br/>watcher.rs] --> IDX[SHA-256 + insert +<br/>enqueue ocr_queue]
  IDX --> EVT3{{filename-suggestions<br/>analysisStatus: pending}}
  IDX --> Q[OCR queue worker<br/>orchestrator.rs]
  Q --> UP[capture::on_ocr_completed]
  UP --> EVT4{{filename-suggestions<br/>same id, upgraded}}
  EVT1 & EVT2 & EVT3 & EVT4 --> ST[state/capture.ts<br/>upsert by id]
  ST --> UI[CaptureModal / SuggestionToast]
  UI -->|smart: Save| SAVE[save_captured_screenshot<br/>→ Pictures/SnapFind + DB]
  UI -->|watch: Rename| APPLY[apply_filename_suggestion<br/>→ fs::rename + DB path update]
```

Both origins converge on one event (`filename-suggestions`) and one UI
vocabulary. The difference is only **when the file hits its final path**:
smart-origin files are committed by `save_captured_screenshot`; watch-origin
files are already on disk and are renamed in place.

---

## 3. Event detection & interception strategy

**Why true pre-save is impossible for OS-native saves.** Windows `Win+PrtScn`,
the Snipping Tool's own save, macOS `Cmd+Shift+3`, and the PrintScreen key
write the file silently from a privileged kernel/driver path. User-space
processes cannot register a pre-write hook without a kernel fs-filter driver
(Windows) or an FSEvents pre-event (macOS — and even there the event is
post-commit). We state this honestly instead of pretending.

**Hybrid strategy** (matches the platform reality):

| Origin    | Trigger                                                     | Save timing                                                          | Suggestion strength                                         |
| --------- | ----------------------------------------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------- |
| **smart** | Global hotkey `CmdOrCtrl+Shift+S`, in-app button, tray menu | App captures → analyzes → prompts → **then** writes                  | Strong (OCR-first), true name-before-save                   |
| **watch** | `notify` watcher on watched folders (image-save events)     | OS writes first → app detects (≤ 500 ms debounce) → one-click rename | Provisional (stem/date), upgraded when queued OCR completes |

**Watcher details** (`capture/watcher.rs`)

- Crate: `notify` (platform backend: `ReadDirectoryChangesW` / FSEvents /
  inotify), non-recursive per folder, 500 ms batch debounce.
- Default folder: `Pictures/Screenshots` (falling back to `Pictures`) via
  `app.path().picture_dir()`; configurable via `watched_folders`.
- Only `Create` / `Modify(Data|Name)` events for supported image extensions;
  batches are deduplicated by canonical path.
- Every arriving image is hashed (SHA-256), inserted into `images`
  (duplicate-safe by `(device_id, file_hash)`), and enqueued into `ocr_queue`
  at priority 10. A duplicate (already-indexed bytes) produces **no** toast.

**Interception boundary**: the watcher never mutates an OS-owned file until
the user explicitly clicks a suggestion (`fs::rename` via
`apply_filename_suggestion`). No file is moved to a staging area, so other
apps always see the OS filename first.

**Cross-platform notes**

- Windows: global shortcut needs no entitlement; `notify` uses
  `ReadDirectoryChangesW`.
- macOS: Screen Recording permission is prompted on first capture
  (`PERMISSION_DENIED` surfaces as `capture-error`); watcher uses FSEvents.
- Linux: X11 capture works via the `screenshots` crate; Wayland capture
  requires a portal (follow-up); watcher uses inotify.
- **Mobile: out of scope** (§12).

---

## 4. Image analysis approach

### Algorithm choice

The analysis is **on-device OCR + a deterministic naming algorithm**, not a
generative model:

| Signal                    | Source                                                                         | Effect on score                     |
| ------------------------- | ------------------------------------------------------------------------------ | ----------------------------------- |
| OCR first meaningful line | `tauri-plugin-device-ai-apis` (Windows OCR / Apple Vision / Tesseract)         | 0.95, reason `"From image text: …"` |
| Original filename stem    | watch path only, noise-stripped (`screenshot`, `snipping tool`, timestamps, …) | 0.75, reason `"From filename"`      |
| Capture date              | `YYYY-MM-DD` label                                                             | 0.5                                 |
| Date + time               | `YYYY-MM-DD-HHMMSS` label                                                      | 0.4                                 |
| Generic fallback          | `capture-<datetime>`                                                           | 0.3                                 |

Rationale: the repo's scope rules (`plan.md`, `AGENTS.md`) require any model
runtime (ONNX/CLIP/EmbeddingGemma) to land behind an explicit, benchmarkable
feature with a user-approved dependency — that is planned search work
(Workstreams F/G), not this feature. OCR is already integrated, runs
on-device, is fast on a single image, and its output doubles as the FTS5
search index, so the filename also improves search recall. A future upgrade
path is noted in §12.

### The naming algorithm (`capture/suggest.rs`)

Pure function, no IO, no date crates (epoch→civil conversion is Howard
Hinnant's algorithm, shared with `utils/exif.rs`):

```rust
// ../SnapFind/src-tauri/src/capture/suggest.rs
pub fn generate_suggestions(
    source: &str,            // "screenshot" | "capture" | "import" | ...
    file_stem: &str,         // original stem; may be empty / noisy
    created_at_ms: i64,
    ocr_text: Option<&str>,  // None on the provisional pass
) -> Vec<FilenameSuggestion> // ALWAYS exactly MAX_SUGGESTIONS (3)
```

Steps:

1. Take the first OCR line that slugs into something meaningful (≥ 3 chars,
   contains a letter); slug it with `sanitize_slug` — lowercase, non
   `[a-z0-9]` runs → `-`, dashes collapsed/trimmed, capped at 48 chars,
   `"image"` when empty.
2. Slug the file stem after removing screenshot noise words and pure-digit
   tokens; drop it when nothing meaningful remains.
3. Append date/source fallbacks (`screenshot-2026-11-20`,
   `screenshot-2026-11-20-124530`, `capture-<datetime>`).
4. Deduplicate case-insensitively, appending `-2`, `-3`, … on collision.
5. Return the first **3** entries in score order — each with `name`,
   human-readable `reason`, and `score` (0.0–1.0; the UI renders it as a
   percentage + High/Med/Low color).

### How it runs as a background process

Two background paths, one contract: **provisional request now, upgraded
request later under the same `id`.**

**Smart path** — `capture/smart.rs::capture_now` returns as soon as the temp
PNG and preview exist. It stores the request in `CaptureState`, then spawns a
thread:

```rust
// ../SnapFind/src-tauri/src/capture/smart.rs (abridged)
pub fn spawn_analysis(app: AppHandle, state: CaptureState, id: String, temp_path: PathBuf) {
    std::thread::spawn(move || {
        let outcome = analyze_with_timeout(&app, &temp_path); // OCR ≤ ANALYSIS_TIMEOUT (5 s)
        let Some(request) = state.take_tracked(&id) else {
            return; // saved / discarded / dismissed while analyzing
        };
        let (ocr_text, status) = match outcome {
            Ok(text) => (text, AnalysisStatus::Complete),
            Err(AnalysisError::Timeout) => (None, AnalysisStatus::Failed), // emits OCR_TIMEOUT
            Err(AnalysisError::Failed(_)) => (None, AnalysisStatus::Failed), // ANALYSIS_FAILED
        };
        let finalized = finalize_request(request, ocr_text, status);
        emit_if_active(&app, &state, &finalized);
    });
}
```

The timeout is enforced with an `mpsc` channel + `recv_timeout`: the OCR call
itself cannot be cancelled, so on expiry the worker thread is detached and its
late result is dropped.

**Watch path** — no dedicated thread: the file is already indexed and its
`ocr_queue` job (priority 10) _is_ the background analysis. The watcher
registers the request in `CaptureState::track`, and the queue worker upgrades
it when the result is persisted:

```rust
// ../SnapFind/src-tauri/src/ocr/orchestrator.rs (abridged)
if outcome.is_ok() && record.error.is_none() {
    processed += 1;
    crate::capture::on_ocr_completed(&app, &capture_state, &job.image_id, &record.full_text);
}
```

`capture::on_ocr_completed` regenerates suggestions with
`finalize_request(request, Some(text), Complete)` and re-emits
`filename-suggestions`. Requests are tracked by image id and taken exactly
once, so imports (which never register) are unaffected.

**Frontend upgrade** — `state/capture.ts` upserts by `id`: a second event for
the same id patches suggestions/OCR text/status in place (keeping the preview
image), and a settled id (saved/renamed/dismissed) is ignored entirely.

---

## 5. User-facing suggestion flow

### Trigger → presentation → selection

**Smart capture (name before save)**

1. Trigger: `CmdOrCtrl+Shift+S`, the **Smart capture** button, or tray
   _Smart capture_.
2. Backend captures the primary monitor, writes
   `%TEMP%/snapfind-captures/<id>.png`, builds a base64 preview (≤ ~200 KB),
   emits `filename-suggestions` with `analysisStatus: 'pending'` and
   provisional suggestions — **no final-location write happens**.
3. `CaptureModal` opens immediately: preview, **three suggestion cards**
   (selectable), a custom-name input, _Discard capture_, and the hint
   _"File is not saved until you choose a name"_. While
   `analysisStatus === 'pending'` a live region announces
   _"Analyzing screenshot text — suggestions will update in place…"_.
4. Background analysis completes → same-id event → cards upgrade in place
   (top card becomes the OCR-derived name). On failure the modal shows
   _"Text analysis unavailable — showing date-based names."_
5. Selection: click a card or submit a custom name (falls back to the top
   suggestion when empty). `save_captured_screenshot(id, name)` sanitizes the
   name to `[a-z0-9-]`, resolves `Pictures/SnapFind/<name>.png` with `-2`, `-3`
   collision suffixes, moves the temp file, inserts into `images` and
   enqueues priority-10 OCR. _Discard_ (or `Esc`) deletes the temp buffer.

**Watch toast (rename after OS save)**

1. Trigger: an image lands in a watched folder (OS screenshot or save).
   _One file, one toast_: a watcher can report the same path several times while
   Windows is still writing it (`Create` + `Modify`). The backend now skips a
   path that is already indexed (`image_id_for_path`), and the frontend replaces
   an older toast with the same `imagePath` instead of stacking duplicates.
2. After the 500 ms debounce the file is hashed/indexed and a toast appears
   bottom-right: _"Screenshot detected"_ + path + three cards +
   _"Analyzing screenshot text — suggestions will update…"_.
3. When queued OCR finishes, the same toast is patched with content-based
   suggestions.
4. Selection: clicking a card calls `apply_filename_suggestion(id, name)` →
   `fs::rename` (collision suffixes) + `images.file_path` update. **✕**
   dismisses; the file keeps its OS name and stays indexed.

**Empty / loading / error states**

- Loading: provisional date-based cards + `aria-live` analyzing hint (both
  origins).
- Empty OCR: fallbacks only, `analysisStatus: 'failed'`.
- Error: `capture-error` → amber strip in the toast stack with the stable
  message; no partial disk writes (§7).

**Accessibility**: keyboard operable (Tab/Enter/Esc), Radix Dialog focus trap
for the modal, `aria-live="polite"` for suggestion updates,
`role="alert"`/`role="status"` markers, confidence exposed via
`aria-valuenow`, WCAG AA contrast, Tailwind-only styling (no inline styles
except the width of the confidence bar).

---

## 6. IPC contract

### Commands (UI → Rust) — registered in `lib.rs`, wrapped in

`src/tauri/commands.ts`

| Command                     | Payload          | Result                                  |
| --------------------------- | ---------------- | --------------------------------------- |
| `get_capture_settings`      | —                | `CaptureSettings`                       |
| `set_capture_setting`       | `{ key, value }` | `void`                                  |
| `list_watched_folders`      | —                | `string[]`                              |
| `add_watched_folder`        | `{ path }`       | `void`                                  |
| `remove_watched_folder`     | `{ path }`       | `void`                                  |
| `capture_screen_now`        | —                | `CaptureRequest` (also emits the event) |
| `save_captured_screenshot`  | `{ id, name }`   | `ImageRecord`                           |
| `discard_captured`          | `{ id }`         | `void`                                  |
| `apply_filename_suggestion` | `{ id, name }`   | `ImageRecord`                           |
| `dismiss_suggestion`        | `{ id }`         | `void`                                  |

### Events (Rust → UI) — wrapped in `src/tauri/events.ts`

| Event                  | Payload          | When                                                                          |
| ---------------------- | ---------------- | ----------------------------------------------------------------------------- |
| `filename-suggestions` | `CaptureRequest` | First emission (`analysisStatus: 'pending'`) and the upgraded one (same `id`) |
| `capture-error`        | `CaptureError`   | Capture failure, analysis timeout/failure                                     |

### Types (`src/lib/db/types.ts`, mirrored from `capture/mod.rs`, camelCase wire)

```ts
type AnalysisStatus = "pending" | "complete" | "failed";

interface FilenameSuggestion {
  name: string; // sanitized [a-z0-9-], ≤ 48 chars
  reason: string; // human-readable provenance
  score: number; // 0.0–1.0
}

interface CaptureRequest {
  id: string;
  origin: "watch" | "smart";
  imagePath: string | null; // watch: on-disk file
  tempPath: string | null; // smart: %TEMP% buffer before commit
  previewDataUrl: string | null; // smart: base64 PNG
  width: number;
  height: number;
  createdAt: number; // epoch ms
  source: string;
  suggestions: FilenameSuggestion[]; // always 3
  ocrText: string | null;
  analysisStatus: AnalysisStatus;
}

interface CaptureSettings {
  enabled: boolean;
  watchEnabled: boolean;
  smartCaptureEnabled: boolean;
  hotkey: string; // default "CmdOrCtrl+Shift+S"
  watchedFolders: string[];
  maxSuggestions: number; // clamped 1–5; the engine still emits 3
}

interface CaptureError {
  id: string | null;
  code: string; // 'CAPTURE_FAILED' | 'OCR_TIMEOUT' | 'ANALYSIS_FAILED' | ''
  message: string;
}
```

**Example pair (smart path)**

```json
// 1. immediate — nothing on disk yet
{ "id": "9f2a1b3c…", "origin": "smart", "tempPath": "…/snapfind-captures/9f2a1b3c….png",
  "previewDataUrl": "data:image/png;base64,iVBORw0KGgo…", "createdAt": 1732099200000,
  "analysisStatus": "pending",
  "suggestions": [
    { "name": "capture-2026-11-20", "reason": "Captured 2026-11-20", "score": 0.5 },
    { "name": "capture-2026-11-20-124530", "reason": "Captured 2026-11-20 at 12:45:30", "score": 0.4 },
    { "name": "capture-2026-11-20-124530", "reason": "Fallback capture name", "score": 0.3 }
  ] }

// 2. upgraded — same id, patched in place
{ "id": "9f2a1b3c…", "analysisStatus": "complete", "ocrText": "Wifi password hunter2",
  "suggestions": [
    { "name": "wifi-password-hunter2", "reason": "From image text: Wifi password hunter2", "score": 0.95 },
    { "name": "capture-2026-11-20", "reason": "Captured 2026-11-20", "score": 0.5 },
    { "name": "capture-2026-11-20-124530", "reason": "Captured 2026-11-20 at 12:45:30", "score": 0.4 }
  ] }
```

All command signatures are unchanged from the shipped surface; the only wire
change is **additive** (`CaptureRequest.analysisStatus`,
`CaptureError.code`, both `#[serde(default)]`), so older payloads still parse.

---

## 7. Error handling

| Failure                                            | Behavior                                                                               | Stable code       |
| -------------------------------------------------- | -------------------------------------------------------------------------------------- | ----------------- |
| Screen capture fails (no display, permission)      | `capture-error` toast; nothing buffered                                                | `CAPTURE_FAILED`  |
| OCR engine unavailable / recognize fails           | Provisional suggestions finalized as `failed`; warn log                                | `ANALYSIS_FAILED` |
| Analysis exceeds 5 s (`ANALYSIS_TIMEOUT`)          | Fallback names kept; request finalized as `failed`                                     | `OCR_TIMEOUT`     |
| Analysis result arrives after save/discard/dismiss | Dropped: registry take fails or `emit_if_active` suppresses                            | —                 |
| Watcher per-file error (hash/probe/insert)         | `tracing::warn!`, skip file, watcher keeps running                                     | —                 |
| Watcher thread panics                              | `catch_unwind` logs it; the app survives                                               | —                 |
| Rename collision                                   | `-2`, `-3`, … suffix appended until free (both save and rename paths)                  | —                 |
| DB locked                                          | `AppError { code: "database" }` across IPC; frontend shows a retryable message         | `database`        |
| Temp buffer orphaned by a crash                    | `cleanup_temp_captures()` on startup removes `snapfind-captures/*.png` older than 24 h | —                 |

Invariants: no partial disk writes (smart saves are a single `rename`/
copy+delete), every command returns `Result<T, AppError>` (no panics across
FFI), and all analysis failures degrade to usable date-based names rather
than blocking the save.

---

## 8. Performance considerations

- **Latency**: capture → modal is one screen grab + PNG encode + base64
  (target < 500 ms); the modal never waits for OCR. The upgraded suggestions
  land within `ANALYSIS_TIMEOUT` (5 s) or the request finalizes as `failed`.
- **CPU**: one extra thread per smart capture only while analyzing; the OCR
  call runs on the platform engine (Windows OCR / Apple Vision are
  system-managed and cheap for one image). Watch-path analysis reuses the
  single OCR queue worker (priority 10 jobs) — no extra threads at all.
- **GPU**: none. This feature performs no inference that a GPU would
  accelerate; the platform OCR engines may use their own acceleration
  internally.
- **Memory**: the base64 preview is capped by the captured monitor size
  (~200 KB at 1080p) and lives only until save/discard; suggestion generation
  is O(n) over ≤ 5 candidates.
- **Watcher**: 500 ms debounce + per-batch path dedupe prevents event storms
  during bulk saves; duplicates (same SHA-256) short-circuit before any toast.
- **Bounded work**: the analysis timeout detaches a stuck OCR call instead of
  queueing retries; settled requests are dropped early (registry take), so
  abandoned captures cost nothing after settlement.
- **Dedupe**: SHA-256 insert dedupe means a rename never re-indexes the same
  bytes.

---

## 9. Privacy & permissions

- **Local-first**: images and OCR text never leave the device. Analysis is
  on-device OCR only (`tauri-plugin-device-ai-apis`); this feature adds **no
  network access and no dependencies**.
- **Capabilities** (`../SnapFind/src-tauri/capabilities/default.json`):
  `core:default`, `opener:default`, `dialog:default`,
  `global-shortcut:default`. No filesystem capability is exposed to the
  webview — all file access is Rust-side and scoped to watched folders,
  the capture buffer, and the save destination.
- **Platform permission prompts**: macOS Screen Recording for capture; on
  Windows the global shortcut and directory watching need no elevation. A
  denial surfaces as `capture-error` (`CAPTURE_FAILED`), never a silent retry.
- **Temp buffers**: written to `std::env::temp_dir()/snapfind-captures`,
  deleted on save or discard, and swept on startup when older than 24 h.
- **User control**: `enabled`, `smart_capture_enabled`, `watch_enabled`
  toggles; watched folders are user-configurable; dismissing a toast never
  touches the file.
- **Telemetry**: none. Nothing in this feature reports anything anywhere.
- **Data retention**: suggestions themselves are not persisted — only the
  final filename, the indexed image row, and the OCR text that folder import
  would have produced anyway.

---

## 10. Testing strategy

**Unit (Rust)** — `cargo test capture::` (18 tests)

- `suggest.rs`: three-distinct-sanitized invariant, empty-input fallback,
  OCR top-result influence, noise-stripping of stems, slug rules, collision
  suffixes, date math.
- `capture/mod.rs`: `finalize_request` upgrade + whitespace-OCR fallback,
  lowercase `AnalysisStatus` serde + legacy default, `CaptureError` code
  round-trip, tracked-take-once and dismissal suppression, pending-key
  registry.
- `capture/smart.rs`: hotkey parsing, orphan cleanup (old PNG only, missing
  dir no-op).

**Unit (TS)** — `npm run test` (65 tests)

- `src/state/capture.test.ts`: routing watch/smart, in-place patching of
  pending watch requests, smart upgrade keeping the preview, settled-id
  guard after dismiss and save, error state transitions.
- `src/tauri/events.test.ts`: typed event names and payload delivery for
  `filename-suggestions` / `capture-error` / tray + window events.
- `src/tauri/capture-commands.test.ts`: snake_case command names and payload
  shape.

**Not yet automated**: native end-to-end desktop flows (the repo's `test:e2e`
covers web-bundle smoke, real-browser accessibility, and a mocked-IPC shell
flow, but no desktop-driver e2e exists — see `testing-plan.md`); the manual QA
matrix remains: per OS
(Windows 10/11, macOS 13+, Ubuntu 22.04) — hotkey registration, permission
prompts, watcher latency, rename collision, analysis upgrade timing.

---

## 11. Implementation status / file map

### Rust

```text
../SnapFind/src-tauri/src/capture/
├── mod.rs          # CaptureState registry (pending/tracked/dismissed),
│                   # CaptureRequest/FilenameSuggestion/CaptureError,
│                   # finalize_request, on_ocr_completed, emit_if_active
├── suggest.rs      # generate_suggestions (pure, unit-tested)
├── watcher.rs      # notify watcher + watch-origin request tracking
└── smart.rs        # capture_now (fast), spawn_analysis (≤ 5 s OCR),
                    # cleanup_temp_captures, hotkey registration
../SnapFind/src-tauri/src/commands/capture.rs   # 10 commands
../SnapFind/src-tauri/src/ocr/orchestrator.rs   # on_ocr_completed hook
```

### Frontend

```text
../SnapFind/src/state/capture.ts        # upsert-by-id store + settled guard
../SnapFind/src/hooks/use-capture.ts    # typed event subscriptions
../SnapFind/src/components/capture/
├── CaptureModal.tsx    # pre-save dialog with live suggestion upgrades
├── SuggestionToast.tsx # rename toasts + analysis/error strip
└── SuggestionCard.tsx  # name / reason / confidence
../SnapFind/src/tauri/{commands,events}.ts   # typed wrappers
../SnapFind/src/lib/db/types.ts              # wire types
```

Status: **implemented & verified on desktop** — smart capture with
name-before-save, watch-based rename toasts, background analysis with live
suggestion upgrades, bounded OCR timeout, stable error codes, and startup
buffer cleanup. Verified with `cargo test`, `npm run test`,
`npm run typecheck`, `npm run lint`, `npm run format:check`, `npm run build`
(2026-11-21).

---

## 12. Risks & follow-ups

| Risk                                                  | Mitigation                                                                                                  |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Pre-save impossible for OS-native saves               | Hybrid design; honest UX copy ("rename" not "name")                                                         |
| OCR call cannot be cancelled on timeout               | Detach the worker thread; drop its late result                                                              |
| Save racing a running analysis (temp file moved away) | Registry take + `emit_if_active`; worst case the analysis fails silently and the request is already settled |
| `tauri-plugin-device-ai-apis` availability on Linux   | `ANALYSIS_FAILED` fallback keeps the flow usable; see `./ocr.md`                                            |
| Watcher quirks across OS (debounce, rename events)    | Bounded debounce + path dedupe; per-OS manual QA matrix                                                     |
| Hotkey conflicts with other apps                      | Configurable `hotkey`; parse failure logs and skips registration                                            |
| `dismissed` id set growth                             | Capped at 1024 entries, then cleared (it only guards emission races)                                        |

**Follow-ups (post-MVP)**

- In-app capture of a specific window/region (currently primary monitor only).
- Custom save location picker.
- Auto-dismiss timers for toasts and pre-filling the custom-name input with
  the top suggestion.
- Suggestion learning from accepted renames (local-only frequency boost).
- Optional ML-based naming (captioning/embedding similarity) behind the
  model-runtime feature-flag path planned in `plan.md` Workstreams F/G —
  must stay local, checksum-pinned and opt-in.
- Mobile share-target rename (separate feature, requires native share
  extension).
- Deviation note: the watcher currently indexes and offers rename for every
  arriving image; gating on `auto_import_enabled` (detect-only when off) is
  not implemented and tracked as follow-up.
