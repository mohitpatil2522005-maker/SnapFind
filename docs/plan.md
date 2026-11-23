# SnapFind Implementation-Ready Plan

**Repository:** `mohitpatil2522005-maker/SnapFind`  
**Plan scope:** Desktop implementation first; sync, mobile, billing, and cloud OCR are explicitly separated as deferred work.  
**Evidence date:** 2026-11-21

## 1. Executive Summary

SnapFind is a Tauri 2 desktop application that imports local images, computes SHA-256 hashes, generates thumbnails, runs on-device OCR, stores OCR text in SQLite with FTS5, and displays highlighted search results. The implemented frontend is React 19 and TypeScript; the backend is Rust 2024; the app shell and typed Tauri IPC are in `SnapFind/src/` and `SnapFind/src-tauri/src/`.

The repository already contains a usable desktop core: recursive folder import, thumbnail and EXIF handling, file deduplication, an OCR queue with pause/resume/retry, FTS5 prefix and phrase search, cursor pagination, image detail, settings storage commands, smart capture, watched folders, and filename suggestions. It does not yet implement the advanced Glimpse-like experience suggested by the screenshots or comparative feature documents. Visual search, EmbeddingGemma semantic search, DirectML, reciprocal rank fusion, the requested search syntax, a system tray, OneDrive placeholder handling, SQLCipher encryption, sync, billing, and mobile clients are missing or deferred.

This plan first establishes correctness and measurement for the existing desktop core, then adds search and UX extensions as isolated subsystems. It does not describe implementation work as complete merely because a design document mentions it. Status is based on source files, registrations, dependencies, migrations, tests, and git history.

---

## 2. Creator/Provenance and Limits of Screenshot Evidence

### Provenance established by repository evidence

- Git remote: `https://github.com/mohitpatil2522005-maker/SnapFind.git`.
- Main branch: `main`.
- Relevant commits identify `Mohit Patil` (`269384779+mohitpatil2522005-maker@users.noreply.github.com`) as author/committer.
- Representative implementation commits:
  - `22f9d73` — `feat: implement screenshot filename suggestions feature`
  - `5636a6c` — `refactor: streamline capture modal and suggestion handling`
  - `ebbe548` — `feat: add image library commands for folder import, listing, and OCR integration`
  - `32cff775` — documentation updates
- Earlier foundation commit: `224e254` — UI components.

These facts establish repository ownership and implementation authorship. They do not establish authorship of third-party UI patterns or models.

### Reference/inspiration boundaries

`docs/features.md` is a competitive and implementation-reference document about Glimpse, gyotaku, Kensaku, eSearch, and other projects. In particular:

- Its Glimpse section describes cgranier/glimpse architecture and behavior.
- Its performance figures are those projects' reported figures, not benchmarks from this repository.
- It contains no evidence that SnapFind copied cgranier/glimpse code, assets, branding, or UI.
- SnapFind's implemented capture UX follows the repository's own modules and was not confirmed to derive from Glimpse source.

Do not state that SnapFind copied Glimpse. Use wording such as: “Glimpse is an external product mentioned as inspiration/reference for possible advanced search behavior.”

### Limits of screenshot evidence

The screenshots show desired or observed UI ideas, but they do not prove:

- that a setting is persisted,
- that GPU acceleration is available,
- that a model is downloaded or loaded,
- that search results came from the implementation,
- that OneDrive/cloud placeholders are scanned,
- that workers are real parallel workers,
- or that re-index and cache actions operate in the backend.

Use source-backed status labels below. Any screenshot-only item remains **Missing** unless an implementation file proves it.

---

## 3. Feature Inventory

Legend: **Implemented**, **Partial**, **Missing**, **Deferred**, **Reference-only**.

| Observed behavior or proposed feature | Status | Existing evidence | Remaining work |
|---|---|---|---|
| Tauri desktop window and React UI shell | Implemented | `SnapFind/src/App.tsx`, `SnapFind/src-tauri/src/lib.rs`, `SnapFind/src-tauri/tauri.conf.json` | Add tray/close behavior and complete settings shell |
| Folder selection and recursive import | Implemented | `SnapFind/src-tauri/src/commands/images.rs`, `SnapFind/src/App.tsx` | Drag/drop parity, incremental watch import, excludes, import ledger |
| Watched folders | Partial | `SnapFind/src-tauri/src/capture/watcher.rs`, `.../commands/capture.rs`, capture settings | Real-time retry, startup recovery, folder remove/watch lifecycle, UI |
| SHA-256 deduplication | Implemented | `SnapFind/src-tauri/src/utils/hash.rs`, `SnapFind/src-tauri/src/db/queries.rs`, `SnapFind/src-tauri/src/commands/images.rs` | Benchmark, collision handling, changed-file policy, duplicate UX |
| Thumbnail cache | Partial | `SnapFind/src-tauri/src/utils/image.rs`, `thumbnail_path` schema | Cache invalidation/versioning, background backfill, cache size cleanup |
| EXIF metadata | Partial | `SnapFind/src-tauri/src/utils/exif.rs` | EXIF orientation correction before OCR, PDF support, 50 MP guard |
| On-device OCR and queue | Implemented/partial | `SnapFind/src-tauri/src/ocr/`, `ocr_queue` migration | Linux Tesseract, stuck-job reclaim, throughput workers, accuracy benchmarks |
| Pause/resume/retry OCR | Implemented | `SnapFind/src-tauri/src/commands/ocr.rs`, `SnapFind/src-tauri/src/ocr/orchestrator.rs` | Persist pause state and recover processing rows |
| OCR settings | Partial | `SnapFind/src-tauri/src/commands/settings.rs`, `SnapFind/src-tauri/src/db/migrations/002_tags.sql` | Settings UI and active language/confidence controls |
| Exact/phrase search | Implemented | `SnapFind/src-tauri/src/db/search.rs` | Improve exact-match ranking tests and syntax parser |
| Prefix/partial text search | Partial | FTS5 prefix in `db/search.rs` | Trigram fault-tolerant search and near-match folding |
| Search filters | Implemented | `SearchFilters`, `search.rs` | Date presets, source/folder UI hardening, multi-folder |
| Highlighted snippets | Implemented | FTS5 `snippet()`, `SnapFind/src/components/search/HighlightText.tsx` | BBox-based highlights and drag-box copy |
| Copy text | Implemented | `SnapFind/src/components/search/ResultCard.tsx` | Copy full OCR text/selected region and feedback state |
| Drag copy from image | Implemented | `SnapFind/src/lib/utils/selection.ts`, `SnapFind/src/components/image-detail/ImageDetail.tsx` | Overlay handles resized images; rotated-image verification pending |
| Global shortcut for search/capture | Partial | capture hotkey in `SnapFind/src-tauri/src/capture/smart.rs` | Register search summon, configurable hotkey, conflict handling |
| System tray | Missing | No tray plugin or TrayIcon setup in `lib.rs` | Add tray/menu and preserve app state |
| Smart capture modal | Implemented | `SnapFind/src-tauri/src/capture/smart.rs`, `SnapFind/src/components/capture/CaptureModal.tsx` | Region capture, Wayland, permissions, capture cancellation |
| Watcher rename toast | Implemented | `SnapFind/src-tauri/src/capture/watcher.rs`, `SuggestionToast.tsx` | Collision/directory edge cases and learning |
| EmbeddingGemma semantic search | Missing | No model/runtime dependency or embedding table | Implement optional model pipeline and embedding migration |
| CLIP visual search | Missing | No ONNX/DirectML dependency or vector table | Implement model download, image embeddings, CPU fallback |
| GPU device settings | Missing | No backend query or settings UI | Implement DirectML/CPU/CUDA/MPS capability reporting |
| Reciprocal Rank Fusion | Missing | Search currently has one ranking formula | Implement independent lexical/semantic/visual result channels |
| `~` visual-only syntax | Missing | Raw text parser only | Add parser and visual branch |
| `like:` more-like-this | Missing | No visual similarity index | Add image vector lookup |
| `in:` folder/source syntax | Missing | UI filter and exact folder WHERE only | Parse source/folder aliases |
| `after:` / `before:` syntax | Missing | Date range UI filters only | Parse ISO dates/durations |
| Quoted phrases | Implemented | `db/search.rs` `Token::Phrase` | Include in unified advanced parser |
| Trigram/fuzzy near-match | Missing | Porter Unicode FTS5; no trigram index | Add FTS5 trigram migration and verified near-match pass |
| Re-index button | Partial | `rebuild_search_index` command | Full re-OCR, changed-file detection, cache purge modes |
| Cache clear/sizes | Missing | Thumbnail path exists; no cache UI/API | Add cache metrics and clear commands |
| OneDrive placeholders | Missing | No OneDrive API or placeholder detection | Implement Windows placeholder metadata only; no hydration |
| Worker settings | Missing | One queue worker controlled by atomics | Add configurable OCR/thumbnail/vector worker counts |
| SQLCipher encryption | Missing | Feature flag exists but no SQLCipher crate/key flow | Implement passphrase/keychain migration |
| Sync | Deferred | only `powersync_metadata` migration exists | Add Supabase/PowerSync client and device protocol |
| Billing | Deferred | docs only | Add entitlements, checkout, webhooks, SQLCipher/Plus boundaries |
| Mobile | Deferred | Tauri config lacks initialized mobile projects | Create platform projects, permissions, background jobs |
| CI/CD and releases | Missing | no `.github/workflows` | Add test/build/sign/update pipelines |

---

## 4. Technology Stack with Manifest Evidence

### Implemented desktop application

| Layer | Evidence | Notes |
|---|---|---|
| Desktop runtime | `SnapFind/src-tauri/Cargo.toml`: Tauri `2`; Rust edition `2024` | Desktop is the only implementation target |
| Frontend | `SnapFind/package.json`: React `^19.1.0`, React DOM, Vite `^8.0.16`, TypeScript `~6.0.3` | Strict typecheck in scripts |
| Styling/state | Tailwind `^4`, `@tailwindcss/vite`, Radix Dialog/Slider, Legend-State `^2.1.15` | State files are under `SnapFind/src/state/` |
| Database | `rusqlite` `0.31` bundled; SQLite FTS5 external-content index | Plain SQLite today; SQLCipher feature is declared but inactive |
| OCR | `tauri-plugin-device-ai-apis` `0.3` and `@hypothesi/tauri-plugin-device-ai-apis` `^0.3.0` | Platform adapter exists; Linux/mobile not complete |
| Import/watch/capture | `notify`, `screenshots`, `walkdir`, `sha2`, `image`, `exif`, `tauri-plugin-global-shortcut` | `notify` watcher is currently non-recursive |
| IPC | Tauri commands and typed wrappers | All frontend invoke calls should stay behind `SnapFind/src/tauri/commands.ts` |
| Testing | Vitest `^3`, Testing Library; Rust `#[test]` | No Playwright/Appium setup and no `.github/workflows` |

### Demonstrated but not installed

The following appear in documentation or screenshots but are absent from manifests:

- ONNX Runtime, DirectML, CUDA, CoreML/MPS
- EmbeddingGemma
- CLIP
- Tantivy or a second search index
- SQLCipher linked as an actual dependency/build
- PowerSync or Supabase packages
- Stripe
- Tray/plugin dependency
- OneDrive SDK or Graph integration

Do not add these dependencies simultaneously. Add a benchmarkable feature behind a migration and a capability flag.

---

## 5. Current Architecture and Data Flows

### Component ownership

```text
SnapFind/src/
  App.tsx                         # desktop shell
  components/                     # library, search, detail, capture, settings/OCR
  hooks/                          # reactive hooks
  state/                          # Legend-State stores
  tauri/commands.ts               # sole frontend invoke surface
  tauri/events.ts                 # typed progress/event listeners
  lib/db/types.ts                 # mirror of Rust serde contracts

SnapFind/src-tauri/src/
  main.rs                         # native entry
  lib.rs                          # plugin setup, state, command registration
  commands/                       # thin IPC wrappers
  db/migrations/                  # schema versions 1-3
  db/models.rs                    # persisted IPC models
  db/queries.rs                   # CRUD/settings/queue SQL
  db/search.rs                    # FTS5 query/ranking
  ocr/                            # queue, platform OCR, stats
  capture/                        # capture, watcher, filename suggestions
  utils/                          # SHA-256, EXIF, thumbnails
```

### Import flow

```text
Native folder dialog
  -> import_folder
  -> enumerate files recursively
  -> SHA-256 stream
  -> insert by (device_id, file_hash); soft-deleted rows are restored, not skipped
  -> probe image/EXIF
  -> generate 256px thumbnail
  -> enqueue ocr_queue (priority 0)
  -> background OCR worker
  -> upsert ocr_results
  -> FTS5 triggers update image_search
  -> emit ocr-progress
  -> frontend search refresh
```

Exact source: `SnapFind/src-tauri/src/commands/images.rs::import_folder/import_one`.

### Capture flow

```text
Hotkey/in-app smart-capture
  -> screenshots capture
  -> temporary PNG
  -> OCR or filename/date suggestions
  -> CaptureModal
  -> save_captured_screenshot
  -> Pictures/SnapFind destination
  -> SHA-256/hash insert
  -> priority-10 OCR queue
```

Watch flow: OS writes a file -> `notify` event -> 300 ms debounce -> classify image -> hash -> thumbnail -> DB insert -> OCR -> filename-suggestion event. It does not pre-save an OS-native screenshot.

### Search flow

```text
Frontend 150 ms debounce
  -> SearchQuery { text, filters, limit, cursor }
  -> tokenize quoted phrases/bare terms
  -> escaped FTS5 MATCH expression
  -> JOIN ocr_results/images
  -> score formula
  -> filters and soft-delete check
  -> cursor pagination
  -> snippet with <mark> tags
```

Current formula: exact phrase +50, multiple terms +30, recent 7 days +10, screenshot folder +15, confidence ×5, minus BM25 ×5. Source: `SnapFind/src-tauri/src/db/search.rs`.

### Current trust and persistence boundaries

- Rust owns filesystem and SQLite access.
- Webview calls no filesystem APIs directly.
- Database file is at Tauri app data as `snapfind.db`.
- WAL, foreign keys, mmap and cache are configured in `SnapFind/src-tauri/src/db/mod.rs`.
- Schema migrations are forward-only, versions 1-3.
- Sync metadata exists but no sync backend exists.
- SQLCipher is currently a no-op unless a future encrypted build supplies a real SQLCipher implementation.

---

## 6. Implementation-Ready Workstreams

## Workstream A: Global shortcut, tray, and window lifecycle

**Objective:** Make search and capture summon reliable and keep the app warm in the tray.

**Status:** Capture hotkey implemented; tray/window toggle missing.

### Exact file changes

1. `SnapFind/src-tauri/Cargo.toml`
   - Keep `tauri-plugin-global-shortcut`.
   - Add Tauri tray feature only if not already enabled: `tauri = { version = "2", features = ["tray-icon"] }`; verify feature availability in the resolved Tauri version before adding.
2. `SnapFind/src-tauri/src/lib.rs`
   - Register `TrayIcon`, tray menu (Open Search, Re-index, Settings, Quit), and window close interception policy.
3. `SnapFind/src-tauri/src/capture/smart.rs`
   - Split `parse_shortcut`; add named search and capture registrations.
   - On conflict, emit a typed `shortcut-error` event or mark setting invalid.
4. `SnapFind/src-tauri/src/commands/settings.rs`
   - Validate `search_hotkey`, `capture_hotkey`, `close_to_tray`, and `start_minimized`.
5. `SnapFind/src-tauri/src/commands/capture.rs`
   - Return setting state without exposing OS internals.
6. `SnapFind/src-tauri/src/lib.rs`
   - Register `show_search_window`/`toggle_search_window` commands.
7. `SnapFind/src/tauri/commands.ts`, `SnapFind/src/tauri/events.ts`
   - Add typed wrappers and events.
8. `SnapFind/src/components/settings/` — new settings panel.

### Implementation guidance

```rust
// Guidance for lib.rs setup. Names and imports are illustrative of ownership,
// not a claim that Tauri tray APIs have already been compiled.
#[derive(Clone, serde::Serialize)]
pub struct ShortcutStatus {
    pub action: &'static str,
    pub registered: bool,
    pub shortcut: String,
    pub error: Option<String>,
}
```

Keep shortcuts in settings and register from one `shortcut_registry.rs` module. On macOS, window activation may require `app.show()` and `set_focus()`. Linux Wayland may not allow forced focus; open with normal activation.

### Acceptance tests

- Capture shortcut no-op or conflicts visibly with an active capture.
- Search shortcut opens the existing window or creates a hidden one.
- Left-click tray toggles the window; right-click menu has Open, Re-index, Settings, Quit.
- Closing the main window hides to tray when enabled; Quit exits.
- Invalid or conflicted shortcut produces a stable error, not a panic.
- Shortcuts are remembered and restored after restart.

### Risks/rollback

- OS-specific registration conflicts.
- macOS access and Linux Wayland activation limits.
- Tray close semantics surprise users.
- Rollback: add `close_to_tray=false` default and disable tray setup behind `tray_enabled`.

---

## Workstream B: Folder/watch/import

**Objective:** Make import incremental and deterministic.

**Status:** Recursive import and basic `notify` watcher are implemented.

### Exact file changes

1. `SnapFind/src-tauri/src/commands/images.rs`
   - Extract `walk_folder` and accept an exclude list.
   - Track changed files by `(file_hash, modified_at, file_size)`, not path only.
2. `SnapFind/src-tauri/src/db/queries.rs`
   - Add `get_indexed_file_state(path)` and `update_image_path`.
   - Use a migration for `indexed_roots`, `excluded_paths`, and index status.
3. `SnapFind/src-tauri/src/capture/watcher.rs`
   - Support RecursiveMode and startup watcher rebuild.
   - Exclude thumbnails, temp files, and capture destination.
   - Persist pending events across restart.
4. `SnapFind/src-tauri/src/db/migrations/004_index_roots.sql` — new migration.
5. `SnapFind/src-tauri/src/db/migrations.rs` — raise `CURRENT_VERSION` to 4.
6. `SnapFind/src/App.tsx` and `SnapFind/src/components/settings/`
   - Add roots/excludes/watch controls.

### SQL sketch

```sql
CREATE TABLE indexed_roots (
  id TEXT PRIMARY KEY,
  root_path TEXT NOT NULL UNIQUE,
  recursive INTEGER NOT NULL DEFAULT 1,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_scan_at INTEGER,
  state TEXT NOT NULL DEFAULT 'idle'
);

CREATE TABLE excluded_paths (
  path TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('folder', 'glob'))
);
```

### Acceptance tests

- Import 1,000 mixed images in a benchmark fixture.
- A second import reports only changed/new files.
- Moving a file updates `file_path`/folder without duplicate image insertion.
- Restart does not lose watchers or create OCR duplicate jobs.
- Temporary and thumbnail files are not imported.
- Watcher ignores its own rename and capture writes.

### Risks/rollback

- Watching every folder can create resource/permission issues.
- Incremental state migration can misclassify changed files.
- Rollback: keep current one-shot import; disable recursive watch setting.

---

## Workstream C: SHA-256 deduplication and re-index

**Objective:** Guarantee stable dedupe and safe re-index modes.

**Status:** SHA-256 insert dedupe is implemented within `(device_id, file_hash)`.

### Exact file changes

1. `SnapFind/src-tauri/src/utils/hash.rs`
   - Verify all reads are streaming and no full-file allocation.
   - Add tests for identical bytes and empty files.
2. `SnapFind/src-tauri/src/db/queries.rs`
   - Implement `find_by_hash`, `mark_missing`, `replace_changed_path`.
3. `SnapFind/src-tauri/src/commands/search.rs`
   - Add `reindex_library(mode)` while preserving the current `rebuild_search_index` compatibility command.
4. `SnapFind/src-tauri/src/commands/images.rs`
   - Emit phase progress for scan/hash/thumb/OCR.
5. `SnapFind/src-tauri/src/db/migrations/005_index_metadata.sql`
   - Store hash, size, mtime, index state, OCR engine/version, vector/embedding state if needed.

### Re-index modes

| Mode | Behavior | Expected use |
|---|---|---|
| `metadata` | Scans changed paths and fixes thumbnails only | New folder or missing thumbnail |
| `search-index` | Rebuilds FTS5 and embeddings tables | Corrupt search index |
| `ocr` | Re-runs OCR for stale/missing engine results | Engine upgrade |
| `full` | Re-scans, re-hashes, re-OCR, rebuilds derived caches | Reset/recovery |

### Acceptance tests

- Same bytes in two paths produce one logical row.
- Re-index does not duplicate rows or OCR queue entries.
- FTS5 rebuild leaves soft-deleted images excluded.
- Changed file at the same path gets a new hash and OCR job.
- Failing thumbnail does not prevent OCR from starting.

### Risks/rollback

- Full re-index consumes time/storage.
- Stale OCR version is not detectable until engine/version is recorded.
- Rollback: rebuild FTS5 only (`INSERT INTO image_search(image_search) VALUES('rebuild')`) and retain original rows.

---

## Workstream D: OCR queue, parallelism, and platform coverage

**Objective:** Make OCR durable, observable, throughput-oriented, and platform-accurate.

**Status:** Basic queue is implemented; Linux/mobile, stuck-job reclaim, preprocessing and benchmarking are missing.

### Exact file changes

1. `SnapFind/src-tauri/src/db/queries.rs`
   - Add `reclaim_stuck_jobs(now_ms, timeout)`.
   - Add engine/model version fields.
   - Add batch claim in a single transaction if worker count >1.
2. `SnapFind/src-tauri/src/ocr/orchestrator.rs`
   - Configure worker count from settings (default 1; use 1 for simple/low-memory).
   - Reclaim stale `processing` jobs at startup.
   - Use bounded channel/semaphore and avoid mutating queue while paused.
   - Apply EXIF orientation before recognition.
   - Reject >50 MP unless explicit deep mode.
3. `SnapFind/src-tauri/src/ocr/on_device.rs`
   - Normalize all engines to `OcrBlock`.
   - Implement Linux Tesseract adapter or clearly mark unsupported.
4. `SnapFind/src-tauri/src/utils/image.rs`
   - Add orientation-aware decode and PDF page support only after a raster dependency decision.
5. `SnapFind/src-tauri/src/commands/settings.rs`
   - Validate `ocr_worker_count`, `ocr_languages`, `ocr_confidence_threshold`, `ocr_mode`.
6. `SnapFind/src/components/settings/OcrQueuePanel.tsx`
   - Add workers and throughput setting only after backend exists.

### Queue claim sketch

```rust
// Pseudocode to guide db/queries.rs implementation.
pub fn reclaim_stuck_jobs(conn: &Connection, cutoff_ms: i64) -> Result<u32, AppError> {
    // UPDATE ocr_queue
    // SET status='pending', started_at=NULL
    // WHERE status='processing' AND started_at < cutoff
}
```

### Acceptance tests

- Worker pause stops starting new OCR jobs within 300 ms.
- Stuck processing row is reclaimed on restart.
- Failed image retries up to 3 and then remains failed.
- OCR engine upgrades do not silently reuse stale results.
- 500-image benchmark reports p50/p95 and throughput.
- Linux builds compile and either use Tesseract or return a stable unsupported-engine result.

### Risks/rollback

- Parallel OCR increases memory and reduces platform stability.
- Tesseract packaging is platform-specific.
- Rollback default to 1 worker and plugin OCR only.

---

## Workstream E: Exact, near-match, and trigram search

**Objective:** Add substrings and typo-resistant OCR matches without replacing FTS5 ranking.

**Status:** Exact phrase, prefix, filters and cursor paging exist; trigram and near-match are missing.

### Exact file changes

1. Add migration `SnapFind/src-tauri/src/db/migrations/004_search_indexes.sql` or next available migration:
   - `CREATE VIRTUAL TABLE image_search_trigram USING fts5(full_text, image_id UNINDEXED, tokenize='trigram')`
   - Synchronize via triggers or rebuild explicitly.
2. `SnapFind/src-tauri/src/db/search.rs`
   - Keep exact FTS5 channel.
   - Add trigram channel for 3+ character substrings.
   - Parse only safe bare terms and quoted phrases.
   - Merge hits by image ID.
3. `SnapFind/src-tauri/src/db/search_models.rs`
   - Add channel score metadata for diagnostics only.

### SQL fallback pattern

```sql
CREATE VIRTUAL TABLE image_search_trigram USING fts5(
  full_text,
  image_id UNINDEXED,
  tokenize='trigram'
);
```

Do not enable `trigram` until all supported SQLite builds confirm it. Add a startup capability check and fallback to prefix exact FTS5.

Near-match folding must verify against OCR text. Do not retrieve look-alike variants and return them blindly:

```text
candidate = OCR text contains folded variant
for each candidate:
  compute edit distance or conservative character equivalence
  keep only max 1 substitution for 4-7 characters and 2 for 8+
```

### Acceptance tests

- `invoi` finds `invoice`.
- `nutsmp` finds `donutsmp.net`.
- `wifi password` only requires terms; `"wifi password"` requires the exact phrase.
- A 1-character OCR look-alike in a 6-character word is considered.
- No false near-match for short 1-2 character terms.
- Cursor remains stable across a rebuild.

### Risks/rollback

- Trigram can increase index size and rebuild cost.
- Search ranking can become unstable.
- Rollback: disable trigram branch and retain existing FTS5 table.

---

## Workstream F: Semantic EmbeddingGemma search

**Objective:** Add meaning retrieval for Plus or opt-in mode.

**Status:** Missing. No model, ONNX runtime, embedding column/table, or UI exists.

### Exact file changes

1. `SnapFind/src-tauri/Cargo.toml`
   - Add pinned ONNX Runtime/ort crate only after platform evaluation.
2. `SnapFind/src-tauri/src/model/` — new module.
   - `manifest.rs`, `download.rs`, `text_embed.rs`, `image_embed.rs` (visual separately).
3. `SnapFind/src-tauri/src/db/migrations/004_embeddings.sql`
   - Store model ID/version, image ID, embedding BLOB, content hash, engine/dimension.
4. `SnapFind/src-tauri/src/db/queries.rs`
   - Queue and persist text embeddings.
5. `SnapFind/src-tauri/src/db/search.rs`
   - Encode a query and scan embeddings for exact similarity at desktop scale.
   - Start with exact dot/cosine scan, as `Kensaku` does, until an ANN requirement is measured.
6. `SnapFind/src-tauri/src/commands/search.rs`
   - Request semantic channel only when settings enable it and model is ready.
7. `SnapFind/src/components/settings/` and `SnapFind/src/state/search.ts`
   - Model status, download, enable/disable.

### Schema sketch

```sql
CREATE TABLE image_text_embeddings (
  image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,
  model_id TEXT NOT NULL,
  model_sha256 TEXT NOT NULL,
  dimensions INTEGER NOT NULL,
  embedding BLOB NOT NULL,
  content_sha256 TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
```

### Implementation guidance

- Verify model checksum before loading.
- Store only embeddings, never a cloud upload.
- Re-generate if OCR text hash or model version changes.
- Normalize vectors and calculate cosine or dot product consistently.
- Run model work on a dedicated semaphore, not the UI thread.
- CPU first. GPU is not required for the MVP.

### Acceptance tests

- “contraseña del wifi” finds an English Wi-Fi password OCR record.
- “to-do list” finds task-list text without the exact words.
- Missing model returns `model_not_ready`, never a crash.
- Tampered model download is rejected.
- Embedding change invalidates prior vectors.

### Risks/rollback

- Model size and license must be independently approved.
- ONNX Runtime complexity varies on macOS/Linux/Windows.
- Rollback: semantic branch disabled; FTS5-only search remains.

---

## Workstream G: Visual CLIP, DirectML/CPU fallback

**Objective:** Add visual-only and combined visual similarity.

**Status:** Missing. No model, embedding, GPU, or vector implementation exists.

### Exact file changes

1. `SnapFind/src-tauri/Cargo.toml`
   - Add pinned ONNX Runtime/DirectML-compatible dependency after native smoke test.
2. `SnapFind/src-tauri/src/model/` — new `clip.rs`, `download.rs`, `device.rs`.
3. `SnapFind/src-tauri/src/db/migrations/005_visual_embeddings.sql`
   - Store CLIP embeddings and model metadata.
4. `SnapFind/src-tauri/src/capture/`/import
   - Enqueue visual embedding jobs after image decode/thumbnail.
5. `SnapFind/src-tauri/src/db/search.rs`
   - Encode text query or compare image ID to vectors.
6. `SnapFind/src-tauri/src/commands/settings.rs`
   - Add `visual_search_enabled`, `model_device=auto|cpu|directml|cuda|mps`.
7. `SnapFind/src-tauri/src/commands/search.rs`
   - Add visual diagnostic/channel output only if needed.

### Provider selection

```text
auto:
  Windows -> DirectML if usable, else CPU
  macOS -> CoreML/MPS if adopted and available, else CPU
  Linux -> CUDA if adopted and usable, else CPU

Never fail the whole app if a provider is unavailable.
```

### Schema sketch

```sql
CREATE TABLE image_visual_embeddings (
  image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,
  model_id TEXT NOT NULL,
  model_sha256 TEXT NOT NULL,
  dimensions INTEGER NOT NULL,
  embedding BLOB NOT NULL,
  thumbnail_sha256 TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
```

### Acceptance tests

- “network diagram” finds visual network-diagram images.
- More-like-this returns the source first or an explicitly labelled exclusion.
- DirectML unavailable falls back to CPU in one launch.
- No model is downloaded unless user enables visual search.
- App remains usable if visual worker crashes or model is corrupt.

### Risks/rollback

- 392 MB model and license/distribution cost.
- GPU API and runtime incompatibility.
- Rollback: visual worker off and visual commands report unavailable.

---

## Workstream H: Reciprocal Rank Fusion and advanced syntax

**Objective:** Combine exact, fuzzy, semantic, and visual ranking into one stable result.

**Status:** Missing. Current search is one FTS5 formula.

### Exact file changes

1. `SnapFind/src-tauri/src/db/search.rs`
   - Introduce `SearchChannel` and channel result `{ image_id, rank }`.
   - Add RRF: `score(image) = Σ weight/channel/(K + rank)`.
   - Use K=60 unless measured.
2. `SnapFind/src-tauri/src/db/search_models.rs`
   - Add optional channel breakdown for debug/build only.
3. `SnapFind/src-tauri/src/db/search.rs`
   - Unified parser for quoted phrases and operators.
4. `SnapFind/src/lib/db/types.ts`, `SnapFind/src-tauri/src/db/search_models.rs`
   - Preserve public `SearchQuery` compatibility.

### Parser contract

| Input | Interpretation |
|---|---|
| `moca network` | combined lexical terms and visual/semantic channels |
| `"network map"` | exact phrase channel; exact phrase boost |
| `~network diagram` | visual-only channel |
| `like:1234` | compare visual embedding for image ID 1234 |
| `in:notes` | source/folder prefix filter |
| `after:2026-05` | created or modified on/after (document exact field in UI) |
| `before:2026-06-15` | created or modified before |

Operator rules:

- Reject/escape operators without treating an entire query as SQL/FTS5 syntax.
- `in:` values are prefix-matched against source/folder names only.
- Date values accept ISO date or month; invalid values produce `INVALID_SEARCH_SYNTAX`.
- A quote missing its close quote should become one unclosed phrase token, not leak FTS5 operators.
- `like:<id>` requires a valid image ID and visual embedding.
- No visual channel when visual-only cannot execute; return a stable no-model state.

### RRF sketch

```rust
const RRF_K: f64 = 60.0;

fn rrf(weights: &[(&str, f64)], rankings: &[(&str, Vec<String>)]) -> Vec<(String, f64)> {
    // For each channel and rank r (1-based):
    // score += channel_weight / (K + r)
    vec![]
}
```

### Acceptance tests

- Quoted phrase is exact and not split.
- `~network diagram` never sends text-only-only rankings.
- `like:` uses the same source image vector.
- `in:screen` matches both source/folder values according to the documented prefix contract.
- Invalid dates/IDs do not execute broad wildcard queries.
- RRF ranking is deterministic at equal result ranks.

### Risks/rollback

- Multiple channels can drown lexical relevance.
- Metadata fields must define modified vs created semantics.
- Rollback: parser retains existing FTS5-only behavior.

---

## Workstream I: Highlights, drag copy, and image detail

**Objective:** Complete the screenshot-result interaction.

**Status:** Highlighted OCR snippets and copy full/snippet text are implemented; drag-region copy is missing.

### Exact file changes

1. `SnapFind/src/components/search/ResultCard.tsx`
   - Add keyboard copy and copy status.
   - Pass full text if no snippet.
2. `SnapFind/src/components/image-detail/ImageDetail.tsx`
   - Implement pointer selection overlay using OCR normalized bboxes.
   - Use normalized `[x,y,w,h]` and translate to displayed image dimensions.
3. `SnapFind/src-tauri/src/utils/ocr.rs` — new helper module if needed
   - Intersect selection rectangle with OCR blocks.
   - Return lines and preserve reading order.
4. `SnapFind/src/tauri/events.ts`
   - No backend IPC needed for selection; clipboard remains browser/Tauri permission boundary.

### Selection algorithm

```text
normalized point from image bounds
  -> for each OcrBlock bbox
  -> calculate intersection area
  -> accept if area intersection / block area >= threshold
  -> sort by reading_order
  -> join line text with '\n'
```

### Acceptance tests

- Selection copy includes only blocks in the selected rectangle.
- Blocks outside retain no text.
- Overlay handles resized and rotated images.
- Ctrl/Cmd+C copies selection, and Copy Text copies full OCR.
- Keyboard navigation and Enter open detail.

### Risks/rollback

- OCR bboxes may be inaccurate or missing.
- Browser clipboard permissions vary.
- Rollback: retain snippet copy/full text and hide region UI.

---

## Workstream J: Settings and device controls

**Objective:** Replace backend-only settings with a comprehensive desktop settings UI.

**Status:** Settings DB table and get/set IPC exist; settings UI is missing.

### Exact file changes

1. `SnapFind/src/components/settings/SettingsModal.tsx` — new.
2. `SnapFind/src/components/settings/SettingsSection.tsx` — new.
3. `SnapFind/src/App.tsx`
   - Add settings entry point and state.
4. `SnapFind/src-tauri/src/commands/settings.rs`
   - Keep typed key allowlist.
   - Add validation and reset-to-default.
5. `SnapFind/src-tauri/src/db/migrations/006_settings_contract.sql`
   - Optional; no new settings table needed unless typed schema is required.

### Required settings groups

| Group | Controls |
|---|---|
| General | Theme, language, startup, close-to-tray |
| Folders | Add/remove roots, exclude paths, watch enabled |
| OCR | Languages, auto-process, confidence threshold, workers |
| Search | Visual/semantic enabled, visual-only default, date semantics |
| Capture | Hotkey, watched folders, smart capture, screen recording permission |
| GPU | Auto/CPU/DirectML/CUDA/MPS, model status |
| Cache | Thumbnail size, cache location, clear/rebuild |
| Privacy | Telemetry/crash opt-in, cloud/sync boundaries |
| Advanced | DB location, log level, reset index |

Do not expose cloud credentials or raw database file encryption passphrases in UI text/log files.

### Acceptance tests

- All settings round-trip across restart.
- Invalid boolean/number/JSON values return `INVALID_INPUT`.
- Reset restores safe defaults.
- Disabled telemetry produces no network call.
- GPU unavailable displays CPU fallback.

### Risks/rollback

- Changing setting names breaks existing DB values.
- Reset must not delete images or OCR accidentally.
- Rollback: settings UI can remain partially hidden with existing keys.

---

## Workstream K: OneDrive placeholders and external cloud boundaries

**Objective:** Add index/name-only handling for OneDrive placeholder files.

**Status:** Missing. The Kensaku/OneDrive behavior appears only in `docs/features.md` reference content.

### Exact file changes

1. `SnapFind/src-tauri/src/db/migrations/006_placeholder_metadata.sql`
   - Add placeholder kind and hydration state to index metadata.
2. `SnapFind/src-tauri/src/utils/file_state.rs` — new.
   - Windows OneDrive placeholder detection (pinned/fetched/offline attributes).
   - Detect reparse-point/placeholder status without downloading.
3. `SnapFind/src-tauri/src/commands/images.rs`
   - Skip OCR/hydration for placeholders.
   - Index filename/folder metadata only.
4. `SnapFind/src-tauri/src/capture/watcher.rs`
   - Ignore placeholder hydration transitions unless user requests index.
5. `SnapFind/src-tauri/src/commands/settings.rs`
   - Add `one_drive_placeholders_enabled`, `placeholder_hydration_mode=never`.

### Acceptance tests

- Placeholder is indexed by filename only and shows placeholder status.
- Opening/rehydrating a placeholder does not start network access silently.
- When user enables hydration, app never outsizes documented limits.
- No OneDrive file bytes leave the device; no graph API dependency is introduced.

### Risks/rollback

- OS APIs and cloud placeholder semantics vary.
- Naming-only records can change when placeholder is hydrated.
- Rollback: placeholder list excluded completely.

---

## Workstream L: Workers and cache controls

**Objective:** Separate OCR, thumbnail, embedding, and visual workers with resource limits.

**Status:** OCR has one worker; no worker settings, cache metrics, or vector workers exist.

### Exact file changes

1. `SnapFind/src-tauri/src/worker/` — new module:
   - `pool.rs`, `semaphore.rs`, `control.rs`, `job.rs`.
2. `SnapFind/src-tauri/src/db/migrations/007_job_states.sql`
   - Generic job state for OCR/thumb/embedding/visual.
3. `SnapFind/src-tauri/src/commands/settings.rs`
   - `worker_count`, `max_memory_mb`, `power_mode`.
4. `SnapFind/src-tauri/src/commands/images.rs`
   - Batch thumbnail jobs and cache backfill.
5. `SnapFind/src-tauri/src/commands/search.rs`
   - Rebuild derived indexes only.
6. `SnapFind/src/components/settings/`
   - Worker/caches UI.

### Cache policy

- Thumbnail cache in app data.
- Cache key: image ID + thumbnail max size + format version.
- Clear cache removes derived thumbnails only, not `images`, OCR or vectors.
- Clear embeddings removes vector rows, but not OCR/text.
- Model cache is separate and checksum-pinned.
- Maximum cache budget can evict least-used thumbnails.

### Acceptance tests

- Worker count 1 remains safe on low-memory machines.
- Pause stops new derived work, current job may finish or stop safely.
- Restart resumes pending jobs.
- Clear cache deletes only thumbnails.
- Cache size UI matches filesystem bytes with a defined tolerance.

### Risks/rollback

- Generic queues increase migration complexity.
- Cross-platform memory limits differ.
- Rollback: one existing OCR worker and existing thumbnails.

---

## Workstream M: SQLCipher

**Objective:** Encrypt the local database for Plus or explicit opt-in.

**Status:** Missing. `encrypted` feature and passphrase apply function exist, but no SQLCipher crate/key implementation is active.

### Exact file changes

1. `SnapFind/src-tauri/Cargo.toml`
   - Replace or augment `rusqlite` with a compatible SQLCipher-enabled build.
   - Keep one SQLite ABI consistent across the binary and tests.
2. `SnapFind/src-tauri/src/db/mod.rs`
   - Re-enable key setup after migration compatibility is proven.
   - Apply key immediately after opening, before any migration/pragma.
3. `SnapFind/src-tauri/src/security/` — new keychain module.
   - Windows DPAPI, macOS Keychain, Linux Secret Service/libsecret.
4. `SnapFind/src-tauri/src/commands/settings.rs`
   - Enable/disable encryption only through an explicit migration command.
5. `docs/security-plan.md`
   - Update status after implementation.

### Migration guidance

```text
1. Verify backup.
2. Create encrypted temporary DB.
3. Export logical data from plaintext DB.
4. Import into encrypted DB.
5. Run migrations and integrity_check.
6. Reopen encrypted DB and verify.
7. Atomically replace only after checksum/backup success.
```

Never log or include the passphrase in error strings or IPC events.

### Acceptance tests

- Encrypted database rejects query without key.
- Database key survives app restart.
- Backup/restore migration leaves data valid.
- SQLCipher build and plain build do not share incompatible ABI.
- App reports encryption status and failure clearly.

### Risks/rollback

- Key loss means permanent data loss unless recovery flow exists.
- Replacing SQLite ABI can break migrations and FTS5.
- Rollback: retain plaintext only until real SQLCipher integration passes backup/recovery tests.

---

## Workstream N: Sync, billing, and mobile boundaries

**Objective:** Keep future cloud work isolated behind the local-first MVP.

**Status:** Deferred. `powersync_metadata` exists only as migration metadata.

### Sync

No implementation should begin before:

- `SnapFind/src-tauri/src/db/queries.rs` has `user_id`/conflict fields via migration.
- New `SnapFind/src-tauri/src/sync/` module owns pairing and conflict resolution.
- Supabase Auth/RLS and PowerSync buckets are created.
- Original images remain device-only.
- Billing entitlements are independent of sync transport.

### Billing

No Stripe integration until products, tax, refund, and entitlement policy are approved. Use local `entitlements` and server-verified subscription status; do not trust frontend-only tier flags.

### Mobile

Mobile requires separate:

- Tauri iOS/Android initialization.
- permission manifests.
- PHPicker/MediaStore import.
- BGProcessingTask/WorkManager jobs.
- platform OCR implementations.
- responsive mobile UI.

### Acceptance tests

- No outbound sync network in local-only mode.
- RLS prevents cross-user access.
- Pairing/revoke is auditable.
- Billing downgrade does not corrupt data.
- Mobile background jobs remain bounded and battery-aware.

### Risks/rollback

- Sync conflicts can corrupt or overwrite data.
- Store billing policy changes by platform.
- Rollback: disable sync/billing/mobile at feature flag and retain desktop-only build.

---

## Workstream O: Testing, build, and release

**Objective:** Establish reproducible verification and release evidence.

**Status:** Unit tests exist; Playwright/Appium scripts are placeholders; no workflows or signing/updater configuration.

### Exact file changes

1. `.github/workflows/ci.yml` — new.
2. `.github/workflows/release.yml` — new.
3. `SnapFind/tests/e2e/` — new Playwright desktop configuration and fixtures.
4. `SnapFind/tests/mobile/` — new Appium only after mobile init.
5. `SnapFind/src-tauri/tests/` — new DB/command/integration tests.
6. `SnapFind/src-tauri/fixtures/` or `tests/fixtures/` — new OCR/image corpus.
7. `SnapFind/src-tauri/tauri.conf.json`
   - Add CSP after UI/audio/clipboard integration is audited.
   - Configure updater signing only after Minisign key setup.

### CI stages

```yaml
# Suggested stage order
- npm ci
- npm run typecheck
- npm run lint
- npm run format:check
- npm run test
- cd SnapFind/src-tauri && cargo fmt --check
- cd SnapFind/src-tauri && cargo test
- cd SnapFind/src-tauri && cargo check
- npm run tauri build
```

Do not commit real signing keys or credentials.

### Acceptance tests

- Pull requests require unit, lint, typecheck and desktop build.
- Release builds generate Windows/macOS/Linux bundles in configured targets.
- CSP and capabilities are reviewed against actual plugin usage.
- OCR fixtures run per engine and report CER.
- 10K-image benchmark is recorded in CI or artifact storage.

### Risks/rollback

- Building all desktop targets on one OS requires hosted runners.
- Signing and notarization credentials are a release boundary.
- Rollback: preserve local CI/build and mark release signing deferred.

---

## 7. Example Flows and Query Examples

### Folder import

```text
User selects C:\Users\<user>\Pictures\Screenshots
  found=2,438
  new=1,991
  duplicates=447
  failed=0
  OCR pending=1,991
  screenshots priority=10
```

Frontend flow:

```ts
const report = await importFolder(selectedPath);
console.log(report.added, report.duplicates, report.failed);
```

### Search "mohit/hack"

- `mohit/hack` is split by the current bare-term tokenizer. It will need to be verified against actual OCR text and filename behavior.
- Current FTS5 search treats `mohit/hack` as a term fragment and does not implement slash semantics.
- Implemented behavior: return exact/partial text matches with `<mark>` snippets and filters.
- Future desired behavior can include filename/source/visual channels only after an explicit parser and RRF implementation.

### Query examples

| Query | Current behavior | Future channel |
|---|---|---|
| `mohit` | Prefix term match | Exact/near/semantic |
| `"mohit hack"` | Exact phrase boost | Exact lexical |
| `wifi password` | AND terms | Exact + semantic |
| `~network diagram` | Not implemented | Visual-only |
| `like:1234` | Not implemented | More-like-this visual |
| `in:screen` | Not implemented as syntax | Folder/source prefix |
| `after:2026-05` | Not implemented as syntax | Created/modified date filter |
| `before:2026-06-15` | Not implemented as syntax | Created/modified date filter |

### Smart capture

```text
Ctrl+Shift+S
  -> capture primary monitor
  -> OCR preview
  -> suggestions
  -> Save or Discard
  -> if save: Pictures/SnapFind/<slug>.png
  -> insert and enqueue
```

The watch path is intentionally not advertised as pre-save capture.

---

## 8. Phase Plan and Task Checklist

## Phase 0: Verify and measure (1-2 weeks)

- [ ] Run all existing TS/Rust tests.
- [ ] Build desktop app on Windows.
- [ ] Add 10K-image fixture and benchmark.
- [ ] Reclaim stuck OCR jobs.
- [ ] Fix corrupt/unsupported image handling.
- [ ] Record search latency and OCR accuracy.
- [ ] Document actual Windows/macOS/Linux plugin behavior.

## Phase 1: Correct desktop UX (2-3 weeks)

- [ ] Complete settings UI.
- [ ] Add tray/search/capture window lifecycle.
- [ ] Add incremental roots/excludes.
- [ ] Add cache clear metrics.
- [ ] Add drag-box copy and full-text copy.
- [ ] Add re-index modes.
- [ ] Add close-to-tray and start settings.

## Phase 2: Search depth (3-5 weeks)

- [ ] Add trigram and near-match.
- [ ] Implement unified parser.
- [ ] Add `in:`, `after:`, `before:` and quoted phrases.
- [ ] Add candidate ranking and RRF framework.
- [ ] Benchmark 10K and 50K images.

## Phase 3: AI extensions (4-8 weeks)

- [ ] Download/pin EmbeddingGemma.
- [ ] Build text embedding table and semantic channel.
- [ ] Download/pin CLIP.
- [ ] Build visual embedding table and visual channel.
- [ ] Implement CPU fallback and GPU capability display.
- [ ] Add `~` and `like:` syntax.

## Phase 4: Platform hardening (varies)

- [ ] Real SQLCipher/keychain.
- [ ] Linux Tesseract packaging.
- [ ] macOS/Linux capture permissions and Wayland.
- [ ] CI for Windows/macOS/Linux.
- [ ] Signing/notarization/updater.

## Phase 5: Deferred

- [ ] OneDrive placeholder policy.
- [ ] Supabase/PowerSync sync.
- [ ] Stripe/billing.
- [ ] iOS/Android.
- [ ] MCP and agent APIs.

## Definition of Done

A workstream is done only when:

1. Source files, migrations and Tauri commands match the implementation.
2. Frontend, Rust and database types are synchronized.
3. Unit/integration tests cover success and failure.
4. No credential/secret/user path is committed or logged.
5. New setting or migration has a default and rollback.
6. Status is changed from missing/deferred only if executable code proves it.
7. Accuracy/performance claims include the test fixture and hardware.
8. `cargo check`, relevant `cargo test`, npm typecheck/test/lint/build pass.
9. Documentation and plan inventory are updated.

---

## 9. Verification Commands

Run from repository root unless stated.

```powershell
# Git and repository state
git remote -v
git --no-pager status
git --no-pager log --oneline --decorate -20

# Frontend
Set-Location .\SnapFind
npm ci
npm run typecheck
npm run test
npm run lint
npm run format:check
npm run build

# Rust
Set-Location .\src-tauri
cargo fmt --check
cargo check
cargo test

# Tauri desktop build
Set-Location ..\
npm run tauri build
```

Additional verification:

```powershell
# Search subsystem only
Set-Location .\SnapFind\src-tauri
cargo test db::search

# Capture module tests
cargo test capture::

# Database/index spot checks
sqlite3 .\snapfind.db "PRAGMA integrity_check;"
sqlite3 .\snapfind.db "SELECT MAX(version) FROM schema_version;"
sqlite3 .\snapfind.db "SELECT COUNT(*) FROM ocr_queue;"
```

The SQLite CLI may not exist on every machine; use the app DB or a test connection rather than assuming the binary is installed.

---

## 10. Source/Evidence Section

### Repository-relative source paths

| Area | Evidence |
|---|---|
| Agent and repository rules | `AGENTS.md` |
| Project documentation index | `docs/README.md` |
| Architecture | `docs/architecture.md` |
| Implementation roadmap | `docs/implementation-plan.md` |
| Product/design scope | `docs/design-plan.md` |
| Search contract | `docs/search-subsystem.md` |
| Database design | `docs/database-plan.md`, `docs/database.md` |
| OCR | `docs/ocr.md` |
| Capture/smart screenshot | `docs/feature-screenshot-suggestions.md` |
| Reference competitor comparison | `docs/features.md` |
| Sync boundary | `docs/sync.md` |
| Testing | `docs/testing-plan.md` |
| Deployment | `docs/deployment-plan.md` |
| Security | `docs/security-plan.md` |
| NPM manifest | `SnapFind/package.json` |
| Rust manifest | `SnapFind/src-tauri/Cargo.toml` |
| Tauri setup/IPC registration | `SnapFind/src-tauri/src/lib.rs` |
| App shell | `SnapFind/src/App.tsx` |
| Typed commands | `SnapFind/src/tauri/commands.ts` |
| Search implementation | `SnapFind/src-tauri/src/db/search.rs` |
| Search types | `SnapFind/src-tauri/src/db/search_models.rs` |
| Folder import | `SnapFind/src-tauri/src/commands/images.rs` |
| DB queries | `SnapFind/src-tauri/src/db/queries.rs` |
| OCR queue | `SnapFind/src-tauri/src/ocr/orchestrator.rs` |
| OCR platform adapter | `SnapFind/src-tauri/src/ocr/on_device.rs` |
| Smart capture | `SnapFind/src-tauri/src/capture/smart.rs` |
| Watcher | `SnapFind/src-tauri/src/capture/watcher.rs` |
| Capture UI | `SnapFind/src/components/capture/CaptureModal.tsx`, `SuggestionToast.tsx` |
| Search UI | `SnapFind/src/components/search/SearchBar.tsx`, `SearchResults.tsx`, `ResultCard.tsx`, `HighlightText.tsx` |
| Image detail | `SnapFind/src/components/image-detail/ImageDetail.tsx` |
| SQL migrations | `SnapFind/src-tauri/src/db/migrations/001_core.sql`, `002_tags.sql`, `003_sync.sql` |
| Tauri config | `SnapFind/src-tauri/tauri.conf.json` |
| Tauri capabilities | `SnapFind/src-tauri/capabilities/default.json` |

### Reference-only external repository evidence

The following are cited only because `docs/features.md` mentions them; no source is present in this repository to prove SnapFind implementation:

- `cgranier/glimpse`
- `xevrion/gyotaku`
- `yjid/kensaku`
- `xushengfeng/eSearch`
- `AmandaClarke61/macos-visual-search`
- `brayvid/ocr-image-search`
- `nascenture-official/SnapSearch`
- `bobgsning/FrameScout`

### Git evidence

| Commit | Evidence |
|---|---|
| `224e2549dd9e7b62e8d72eed481c8f6a1528253d` | UI component foundation commit |
| `e874af5a339a45a2a3da598161d6812fdd5c50b3` | UI components commit |
| `22f9d73f985d7136ffa9ccdf61d42a5e023055c3` | Screenshot filename-suggestion implementation |
| `5636a6c68baa63347ea07d1e86bdb5382f0754ea` | Capture modal/suggestion refactor |
| `ebbe54856722dabdcd9d0aace44c88430a5521e6` | Folder import/listing/OCR integration |
| `32cff775a30c7a500b6db0ef2656d25ba56071ce` | Support/sync/testing documentation |

No source evidence in the repository confirms third-party UI/code copying. The external projects named in `docs/features.md` remain reference-only until source imports or licensing evidence are added to SnapFind itself.
