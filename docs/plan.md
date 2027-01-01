# SnapFind Implementation-Ready Plan

**Repository:** `mohitpatil2522005-maker/SnapFind`  
**Plan scope:** Full roadmap, including desktop reliability, accessibility/localization, advanced search, offline AI, device sync, billing, mobile flows, Azure cloud OCR, and release engineering. Work is sequenced into milestones rather than treated as a single release.

**Scope decision:** The user explicitly expanded scope to include items previously deferred. Provider/account configuration and secrets remain deployment prerequisites and must never be committed.

**Evidence date:** 2027-01-01 (source and verification re-audit)

## 1. Executive Summary

SnapFind is a Tauri 2 desktop application that imports local images, computes SHA-256 hashes, generates thumbnails, runs on-device OCR, stores OCR text in SQLite with FTS5, and displays highlighted search results. The implemented frontend is React 19 and TypeScript; the backend is Rust 2024; the app shell and typed Tauri IPC are in `SnapFind/src/` and `SnapFind/src-tauri/src/`.

The repository contains substantially more than the original desktop core: the current source includes the settings window flow, tray menu, smart capture, watched folders, photo groups, local face search, opt-in Jina text/image embeddings and reranking, image-as-query search, a Supabase-backed sharing/gallery flow, thumbnail-cache controls, and FTS5 rebuild controls. Earlier plan revisions predating these implementations contained incorrect “missing” labels; this re-audit corrects those labels and the implementation order.

This is the active scope authority: desktop-first. Build on the shipped local library without conflating opt-in remote Jina ranking or Supabase photo sharing with offline AI, encrypted device sync, or cloud OCR. Current source evidence and fresh verification in this session are summarized in the revised inventory and phase checklist. Features stay **Partial** until their failure paths and platform support are covered, and a plan or screenshot alone never counts as implementation.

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

## 3. Feature Inventory (re-audited 2026-11-27)

Legend: **Implemented** means executable source is wired into the app; **Partial** means a usable path exists but important platform/failure/coverage work remains; **Missing** means no working implementation was found; **Deferred** is intentionally outside the current desktop scope; **Reference-only** is design/research material.

| Feature                                                           | Status                               | Source evidence                                                                                                  | Remaining work / boundary                                                                                                                                                                                           |
| ----------------------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tauri desktop shell, library, settings hub/sections               | Implemented                          | `SnapFind/src/App.tsx`, `src/main.tsx`, `src/components/settings/`, `src/tauri/settings-windows.ts`              | Desktop integration/smoke coverage; settings are one routed window, not a window per option                                                                                                                         |
| Tray menu and single-instance handling                            | Implemented                          | `SnapFind/src-tauri/src/lib.rs` (`setup_tray`, `TrayIconBuilder`, `tauri-plugin-single-instance`)                | Verify lifecycle and menu behavior on each supported desktop OS; do not re-add tray as a missing feature                                                                                                            |
| Folder/file import, thumbnailing, SHA-256 dedupe                  | Implemented                          | `src-tauri/src/commands/images.rs`, `utils/{hash,image}.rs`, `src/hooks/use-images.ts`                           | Import recovery, changed-file policy, scale/performance benchmarks                                                                                                                                                  |
| Watched folders and screenshot naming suggestions                 | Partial                              | `src-tauri/src/capture/{watcher,suggest}.rs`, `commands/capture.rs`, `src/components/capture/`                   | Startup and overflow/error reconciliation now scans direct watched-folder files; OS-specific overflow delivery, recursive behavior and lifecycle still need runtime tests                                           |
| OCR queue, pause/resume/retry and queue UI                        | Partial                              | `src-tauri/src/ocr/`, `commands/ocr.rs`, `src/components/settings/OcrQueuePanel.tsx`, `db/queries.rs`            | Startup recovery now requeues orphaned `processing` rows without a schema change; Rust test/compile is pending toolchain availability. Single worker, Linux engine/platform coverage and accuracy benchmarks remain |
| EXIF/image handling                                               | Partial                              | `src-tauri/src/utils/{exif,image}.rs`                                                                            | Orientation before OCR, oversized-image guard and platform corpus coverage require verification                                                                                                                     |
| FTS5 text search, quoted phrases, filters, cursor paging          | Implemented                          | `src-tauri/src/db/search.rs`, `src/components/search/`, `src/hooks/use-search.ts`                                | Advanced query operators and typo-tolerant matching are not implemented                                                                                                                                             |
| Jina text/image embedding, hybrid RRF and optional reranking      | Implemented (opt-in remote service)  | `src-tauri/src/jina/`, `db/{hybrid,semantic}.rs`, migration `004_semantic.sql`, `docs/semantic-search-jina.md`   | Clearly disclose remote text/thumbnail processing; graceful offline/quota behavior and quality benchmarks                                                                                                           |
| Search by image and find-similar                                  | Implemented (opt-in remote service)  | `commands/visual.rs`, `src/state/search.ts`, `src/components/search/VisualResults.tsx`                           | Requires Jina key/connectivity; this is not an offline CLIP model                                                                                                                                                   |
| Photo groups                                                      | Implemented                          | `src-tauri/src/db/groups.rs`, migration `005_visual_groups.sql`, `src/components/groups/`                        | User data/edge-case tests and clustering quality limits                                                                                                                                                             |
| Local face search and People groups                               | Implemented (opt-in; model-backed)   | `src-tauri/src/commands/faces.rs`, `src-tauri/src/db/faces.rs`, `src/lib/faces/`, migration `006_faces.sql`      | Model/platform compatibility, privacy review and larger-library performance tests                                                                                                                                   |
| Search-result text highlight, copy and image-region selection     | Implemented                          | `src/components/search/`, `src/components/image-detail/ImageDetail.tsx`, `src/lib/utils/selection.ts`            | Verify rotated/resized image coordinate edge cases                                                                                                                                                                  |
| Thumbnail cache statistics and clear action                       | Implemented                          | `commands/images.rs`, `src/lib/thumbnail-cache.ts`, `src/components/settings/windows/IndexingWindow.tsx`         | Cache eviction/versioning policy and destructive-action tests                                                                                                                                                       |
| Search-index rebuild                                              | Implemented (narrow)                 | `commands/search.rs::rebuild_search_index`, settings indexing window                                             | Rebuilds the search index; it is not a full re-scan/re-OCR/recovery mode                                                                                                                                            |
| Shortcut editing and capture/search summoning                     | Partial                              | `src-tauri/src/capture/smart.rs`, `commands/settings.rs`, `src/tauri/events.ts`                                  | Conflict handling and OS-specific hotkey/lifecycle verification                                                                                                                                                     |
| Supabase photo gallery sharing/upload                             | Implemented (separate cloud feature) | `src/components/share/`, `src/lib/supabase.ts`, `src-tauri/src/commands/share.rs`, `supabase/migrations/`        | Verify consent, auth/RLS, upload limits and deletion semantics; this is not device sync                                                                                                                             |
| i18n                                                              | Partial                              | `src/lib/i18n/`: 9 locales (`en`, `hi`, `ar`, `es`, `fr`, `de`, `ja`, `zh`, `he`), Intl formatting, parity tests (machine-assisted) | Native-speaker review pending; Devanagari font bundled |
| Accessibility                                                     | Partial                              | Semantic controls, arrow-key navigation, live regions, reduced-motion CSS; axe unit gate + Playwright real-browser axe (contrast) e2e | Manual NVDA/VoiceOver/TalkBack release pass still not evidenced |
| Advanced search syntax (`in:`, `after:`, `before:`, `~`, `like:`) | Implemented (partial)                              | Parser implemented in `db/search.rs::parse_query` (`in:`/`after:` incl. month-only/`before:` work; `~`/`like:` degrade to lexical fallback — visual search exists as UI commands instead)                                                                   | Plan parser separately from UI filter controls; do not claim operators from equivalent UI controls                                                                                                                  |
| Trigram/fuzzy near-match                                          | Implemented                              | Implemented 2026-12-15: migration `007_trigram.sql` + verified fuzzy channel in `db/search.rs` (substring/typo within edit budget, RRF weight 0.6; capability-guarded fallback when the tokenizer is absent)                                                     | Requires compatibility/performance tests before a migration                                                                                                                                                         |
| Local/offline semantic or CLIP visual models, GPU selection       | Implemented (local, opt-in)          | `src/lib/clip/`, `src/lib/meaning/` webview ONNX inference (onnxruntime-web); Rust cosine search (migrations `009_local_clip.sql`, `010_local_meaning.sql`); `commands/local_clip.rs`, `commands/local_meaning.rs` | GPU selection is still a persist-only toggle (no GPU inference path); native DirectML/CUDA/MPS not implemented |
| OneDrive placeholder handling                                     | Implemented                          | `utils/file_state.rs` (reparse-point detection), `commands/images.rs` skeleton import; placeholders are indexed name-only and never hydrated | Keep the no-hydration promise; Windows-specific runtime validation still advisable |
| SQLCipher local DB encryption                                     | Partial (opt-in feature)             | `Cargo.toml` `encrypted` feature (`rusqlite/bundled-sqlcipher-vendored-openssl`), `db_encryption_available` / passphrase commands; wired to Advanced settings | Default builds are plain SQLite; plaintext→encrypted migration wizard and passphrase prompt still missing |
| Device sync / PowerSync                                           | Missing (roadmap approved)           | `003_sync.sql` contains metadata only; behind-config readiness command shipped (`get_sync_status`), no sync client/protocol yet                                                   | Design conflict, encryption, privacy, consent, deletion and recovery semantics before implementation; distinct from Supabase gallery sharing                                                                        |
| Billing / entitlements                                            | Partial (live keys blocked)           | Razorpay (not Stripe) implemented: plans, Supabase Edge Functions, 3-day trial, in-app upgrade dialog, soft Free-tier limit; live payments blocked on owner-set Razorpay secrets                                                                     | Define tiers, trusted entitlement enforcement, billing lifecycle, tax/refunds and legal requirements before provider integration                                                                                    |
| Azure cloud OCR                                                   | Partial (behind-config)           | Behind-config client implemented 2026-12-15 (`ocr/cloud.rs`, orchestrator fallback, Settings UI); live use needs the user's own endpoint/Azure tenant                                                    | Privacy consent, residency, retention, deletion, quota and Azure tenant/region configuration required; never upload without explicit opt-in                                                                         |
| Mobile clients                                                    | Missing (roadmap approved)           | Some Tauri platform scaffolding exists, but no supported mobile product flow is verified                         | Define supported import, storage, background OCR, permissions and accessibility flows per Android/iOS before product implementation                                                                                 |
| CI/CD and release signing                                         | Partial                              | `.github/workflows/ci.yml` (frontend + Linux Rust gates), `release.yml` (tagged Windows NSIS + Android APK, signing-secret gated), `security.yml` | Signing certs and updater pubkey still blocked on owner; no store releases |
| Automated e2e / accessibility suite                               | Partial                              | `npm run test:e2e` runs 8 Playwright Chromium tests (smoke, real-browser accessibility, mocked-IPC shell flow through onboarding/library/search/settings + unlocked-shell axe scan); axe unit gate (`SearchResults.test.tsx`); `test:mobile` is still the exit-1 Appium stub; no native desktop-driver e2e | Current Vitest suite is unit/component coverage; native desktop/mobile-driver e2e still missing |

### Verification snapshot

Re-verified on 2027-01-01 from `SnapFind/`: `npm run typecheck` (0 errors), `npm run lint` (0 problems), `npm run format:check` (pass), `npx vitest run --maxWorkers=2` (529 passed, 1 skipped; default worker pool hit Windows startup timeouts), `npm run test:e2e` (8/8 Playwright Chromium: smoke, accessibility, mocked-IPC shell), `npm run build` (passes; entry chunk 755.49 kB, gzip 205.38 kB after lazy-loading ONNX, QR, Supabase SDK and non-English locales), `npm run build:release` (Windows NSIS + `Release/` staging; see `Release/README.md`). Rust side ran on the host: `cargo fmt --check`, `cargo check --locked`, and `cargo test --locked` (278 passed, 0 failed, 1 ignored). Earlier 2026-12-30 Android verification built a signed aarch64 APK staged in `Release/`; no physical Android device/emulator was attached, so runtime OCR or provider round-trips on-device were not verified, and no credentials were used for provider acceptance runs.

## 4. Technology Stack with Manifest Evidence

| Layer           | Source evidence                                                                    | Current boundary                                                                                                         |
| --------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Desktop runtime | `SnapFind/src-tauri/Cargo.toml`: Tauri 2, Rust edition 2024                        | Desktop-first; platform-specific builds still require native verification                                                |
| Frontend        | `SnapFind/package.json`: React 19, TypeScript, Vite 8                      | Vitest/Testing Library suite; Playwright web-bundle smoke + accessibility + mocked-IPC shell (`npm run test:e2e`), no native desktop-driver e2e |
| UI/state        | Tailwind CSS v4, Radix, Legend-State                                               | i18n covers the main window in 9 locales (machine-assisted); keyboard nav + axe gates exist |
| Local DB        | `rusqlite` 0.31 `bundled`; FTS5; migrations 001–012                                | SQLCipher opt-in via `--features encrypted`; default builds are plaintext SQLite                          |
| OCR             | Rust `tauri-plugin-device-ai-apis` + frontend plugin                               | Windows/macOS engines via plugin; Linux uses a Tesseract binary adapter; accuracy unmeasured |
| Remote search   | Rust `reqwest` Jina client; Jina embeddings/reranker                               | Opt-in network feature; sends text and/or image previews as described in `docs/semantic-search-jina.md`                  |
| Photo sharing   | `@supabase/supabase-js`, `supabase/` SQL migrations, Rust storage upload command   | User-selected gallery uploads; separate from local indexing and device sync                                              |
| Tray/capture    | Tauri tray icon, global shortcut, single-instance plugins, `screenshots`, `notify` | Implemented desktop paths; behavior needs OS-specific QA                                                                 |
| Face search     | `onnxruntime-web`, frontend face pipeline, model download/status IPC               | Local opt-in feature, distinct from the absent native CLIP/EmbeddingGemma pipelines                                      |
| Image handling  | Rust `image`, `exif`, `sha2`, `walkdir`                                            | Decoder features must stay aligned with `SUPPORTED_EXTENSIONS`                                                           |
| Test/release    | Vitest + Rust unit tests; Playwright web-bundle smoke/accessibility/mocked-IPC shell (`test:e2e`); Appium stub | CI gates frontend + Linux Rust; release workflow exists; release signing, updater pubkey and native desktop/mobile-driver e2e remain unimplemented |

### Planned, not implemented

- GPU-accelerated inference selection (DirectML/CUDA/CoreML/MPS) and a native non-webview ONNX pipeline — the local CLIP/EmbeddingGemma paths run in the webview via onnxruntime-web.
- SQLCipher plaintext→encrypted migration wizard and a user-facing passphrase prompt (`--features encrypted` builds exist; passphrase comes from env/keyring).
- PowerSync device sync client/protocol (readiness command only) and complete iOS/Android product flows.
- Hard-paywall billing, live Razorpay/Azure/Supabase/Jina credentials, signed releases and a working updater pubkey (endpoint is configured, `pubkey` is empty).
- Desktop-driver / Appium e2e (the Playwright web-build smoke and axe checks exist).

These workstreams are now in the approved full roadmap, but remain unimplemented until their own design, security review, tests, provider configuration and platform acceptance criteria are complete. Do not commit credentials. Supabase and Jina remain distinct existing network features; do not repurpose gallery sharing as device sync.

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
  db/migrations/                  # schema versions 1–12
  db/models.rs                    # persisted IPC models
  db/queries.rs                   # CRUD/settings/queue SQL
  db/search.rs                    # FTS5 retrieval; db/hybrid.rs fuses channels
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
Frontend debounced SearchQuery { text, filters, limit, cursor }
  -> lexical FTS5 candidate retrieval and filename channel
  -> optional Jina semantic-text/image channels when enabled/configured
  -> reciprocal-rank fusion; optional Jina reranking
  -> filters, soft-delete check, cursor paging and snippets
```

The current query pipeline is hybrid: FTS5 lexical results are combined with optional Jina embedding channels and filename matches through RRF in `SnapFind/src-tauri/src/db/hybrid.rs`; optional Jina reranking is implemented. Do not treat the pre-hybrid single-formula description from earlier plan revisions as current.

### Current trust and persistence boundaries

- Rust owns filesystem and SQLite access.
- Webview calls no filesystem APIs directly.
- Database file is at Tauri app data as `snapfind.db`.
- WAL, foreign keys, mmap and cache are configured in `SnapFind/src-tauri/src/db/mod.rs`.
- Schema migrations are forward-only, versions 1–12 (`CURRENT_VERSION = 12`).
- Sync metadata exists but no sync backend exists (`get_sync_status` readiness command only).
- SQLCipher is opt-in behind `--features encrypted`; default builds remain plaintext SQLite.

---

## 6. Implementation-Ready Workstreams

> **Status precedence:** The re-audited inventory in §3 and priority checklist in §8 supersede any conflicting older status or “exact file changes” note in the original workstream drafts below. Re-check the named source before starting a task; several draft recipes describe work that is already present.

## Workstream A: Global shortcut, tray, and window lifecycle

**Objective:** Make search and capture summon reliable and keep the app warm in the tray.

**Status (re-audited):** Tray menu and single-instance handling are implemented in `src-tauri/src/lib.rs`; capture/search summoning and settings routing exist. Remaining work is desktop OS lifecycle/shortcut conflict testing, not initial tray implementation.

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

**Status (re-audited):** Recursive folder/file import and a non-recursive `notify` watcher are implemented. The watcher now reconciles direct watched-folder files at startup and after backend errors/overflow signals. Incremental-root management, automatic watcher recreation after folder removal, recursive watching and exclusion controls remain incomplete; runtime-test backend overflow semantics before extending recovery.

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

| Mode           | Behavior                                             | Expected use                    |
| -------------- | ---------------------------------------------------- | ------------------------------- |
| `metadata`     | Scans changed paths and fixes thumbnails only        | New folder or missing thumbnail |
| `search-index` | Rebuilds FTS5 and embeddings tables                  | Corrupt search index            |
| `ocr`          | Re-runs OCR for stale/missing engine results         | Engine upgrade                  |
| `full`         | Re-scans, re-hashes, re-OCR, rebuilds derived caches | Reset/recovery                  |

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

**Status (re-audited):** OCR queue controls and a single worker are implemented. Existing claim-timeout recovery is supplemented by immediate startup recovery in `db/queries.rs` + `lib.rs`; a recent-row/idempotence regression test was added. Host `cargo fmt --check`, `cargo check --locked` and `cargo test --locked` pass (278 passed, 1 ignored on 2027-01-01). Verified EXIF preprocessing, Linux support and representative accuracy/throughput benchmarks remain incomplete or unverified.

### Exact file changes

1. `SnapFind/src-tauri/src/db/queries.rs`
   - **Implemented in this change:** `recover_interrupted_ocr_jobs` resets orphaned `processing` rows to `pending` and clears `started_at`; no schema change is needed.
   - Added a regression test for recent rows, unaffected states and idempotence (must still pass in Rust CI).
   - Engine/model version fields and multi-worker batch claiming remain future work.
2. `SnapFind/src-tauri/src/lib.rs`
   - **Implemented in this change:** call recovery after opening/managing the DB and before starting the OCR worker; log the recovered count.
3. `SnapFind/src-tauri/src/ocr/orchestrator.rs`
   - Configurable worker count, bounded channels and throughput/resource controls remain future work; default stays one worker.
   - Apply EXIF orientation before recognition.
   - Reject >50 MP unless explicit deep mode.
4. `SnapFind/src-tauri/src/ocr/on_device.rs`
   - Normalize all engines to `OcrBlock`.
   - Implement Linux Tesseract adapter or clearly mark unsupported.
5. `SnapFind/src-tauri/src/utils/image.rs`
   - Add orientation-aware decode and PDF page support only after a raster dependency decision.
6. `SnapFind/src-tauri/src/commands/settings.rs`
   - Validate `ocr_worker_count`, `ocr_languages`, `ocr_confidence_threshold`, `ocr_mode`.
7. `SnapFind/src/components/settings/OcrQueuePanel.tsx`
   - Add workers and throughput setting only after backend exists.

### Recovery behavior

`claim_next_job` retains a 15-minute stale-row sweep as a fallback. The startup path now calls `recover_interrupted_ocr_jobs` before spawning the worker, so normal restarts do not wait for that timeout. Both paths reset only `processing` rows to `pending` and clear `started_at`; pending, done and failed jobs are left unchanged.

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

**Status (re-audited):** FTS5 phrase/prefix search, filters, cursor paging, hybrid ranking, the trigram companion index (migration 007, applied behind a capability guard so a build without the trigram tokenizer skips it) and advanced textual query operators (`in:`, `after:`, `before:`, `~`, `like:`) exist. Near-match ranking quality at scale remains unmeasured.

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

**Status:** Local/offline EmbeddingGemma meaning search is implemented (migration 010 `local_meaning_embeddings`, webview `onnxruntime-web` engine under `src/lib/embeddinggemma/`, Rust query-embedding injection into the meaning search channel, Meaning settings section, 9 locales). The separate opt-in Jina remote text-embedding path also exists. A native Rust ONNX pipeline and local GPU inference selection remain missing; accuracy/ranking quality is unmeasured.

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

**Status:** Local/offline CLIP visual search is implemented (migration 009, webview inference in `src/lib/clip/`, Rust cosine search, Visual settings card). GPU-accelerated inference selection (DirectML/CUDA/CoreML/MPS) and a native Rust pipeline remain missing, and 20k–50k-library latency is unmeasured. The separate opt-in Jina remote image-embedding and image-query paths are also implemented.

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

**Status (re-audited):** RRF is implemented for lexical, semantic-text, visual and filename result channels in `src-tauri/src/db/hybrid.rs`; Jina reranking can reorder its candidate window. The unified `in:`, `after:`, `before:`, `~`, and `like:` query syntax is implemented; rank/quality tests and tuning of weights remain follow-ups.

### Remaining work

1. Keep `db/hybrid.rs` and the existing four-channel RRF implementation as the baseline; add rank/quality tests before changing weights.
2. Implement the unified textual parser for the missing operators listed in the parser contract; keep it independent from SQL/FTS syntax.
3. Preserve `SearchQuery` compatibility and distinguish stable syntax errors from a valid query that has no configured remote channel.

### Parser contract

| Input               | Interpretation                                            |
| ------------------- | --------------------------------------------------------- |
| `moca network`      | combined lexical terms and visual/semantic channels       |
| `"network map"`     | exact phrase channel; exact phrase boost                  |
| `~network diagram`  | visual-only channel                                       |
| `like:1234`         | compare visual embedding for image ID 1234                |
| `in:notes`          | source/folder prefix filter                               |
| `after:2026-05`     | created or modified on/after (document exact field in UI) |
| `before:2026-06-15` | created or modified before                                |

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

**Status (re-audited):** Highlighted snippets, copy actions and drag-region selection/copy are implemented. Remaining work is rotated/resized-image edge-case verification.

### Remaining work

1. Add regression tests for selection coordinates on resized and rotated image presentations.
2. Verify OCR bounding-box availability and reading order across supported OCR engines.
3. Keep copy behavior local and provide a clear fallback when OCR boxes are unavailable.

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

**Status (re-audited):** Settings UI is implemented as one routed settings window (`#/settings/<section>`) with hub, General, Folders, Visual, Meaning, Faces, Advanced (Jina lives here; old `ai` route is a legacy alias), Account, Indexing, Language and About sections. Remaining work is finishing platform-specific behaviors and verifying settings that currently persist intent only.

### Remaining work

1. Use the existing `SettingsWindowHost`, `settings-windows.ts` and section components; do not add another settings modal or one window per setting.
2. Audit controls whose backend behavior is not implemented (for example, platform autostart or placeholder handling) and label them honestly instead of persisting intent as if the behavior were active.
3. Validate settings persistence, defaults and errors; add tests for controls that call real backend operations.

### Required settings groups

This table is a desired-control checklist, not proof that every control has an active backend effect. Verify the row against source before exposing it.

| Group    | Controls                                                            |
| -------- | ------------------------------------------------------------------- |
| General  | Theme, language, startup, close-to-tray                             |
| Folders  | Add/remove roots, exclude paths, watch enabled                      |
| OCR      | Languages, auto-process, confidence threshold, workers              |
| Search   | Visual/semantic enabled, visual-only default, date semantics        |
| Capture  | Hotkey, watched folders, smart capture, screen recording permission |
| GPU      | Auto/CPU/DirectML/CUDA/MPS, model status                            |
| Cache    | Thumbnail size, cache location, clear/rebuild                       |
| Privacy  | Telemetry/crash opt-in, cloud/sync boundaries                       |
| Advanced | DB location, log level, reset index                                 |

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

**Status (re-audited):** OneDrive/cloud placeholder handling is implemented in `utils/file_state.rs` (reparse-point detection) and import paths: placeholders are indexed by filename only and never hydrated. Keep the no-hydration promise; Windows-specific runtime validation is still advisable.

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

**Status (re-audited):** OCR uses one worker; thumbnail-cache statistics and clear controls exist. Configurable OCR/vector worker pools and cache eviction/backfill policy remain missing.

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

**Status:** SQLCipher exists behind the opt-in `encrypted` Cargo feature with backend commands (`db_encryption_available`, `set_db_passphrase`, …) that re-key and persist the passphrase in the OS keyring (env `SNAPFIND_DB_PASSPHRASE` fallback), wired to the Advanced-settings encryption panel. Default builds remain plaintext SQLite by design (never describe them as encrypted). Missing: plaintext→encrypted migration wizard and the vendored OpenSSL build needs Perl.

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

**Status (re-audited):** Device sync, billing and mobile are in the expanded roadmap but remain unimplemented; migration `003_sync.sql` is metadata, not a sync client. Supabase-backed photo gallery sharing/upload exists separately and must not be called device sync.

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

**Status (re-audited 2027-01-01):** Vitest unit/component tests (529 pass) and Rust tests (278 pass) exist; `npm run test:e2e` runs 8 Playwright Chromium tests (smoke, real-browser accessibility, mocked-IPC shell flow + unlocked-shell axe scan); `test:mobile` is still the exit-1 placeholder; `.github/workflows/release.yml` builds tagged Windows NSIS + Android APK (signing-secret gated); updater plugin is configured with an endpoint but `pubkey` is empty.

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
- Implemented behavior: exact/partial text search, filename matching, optional Jina semantic/visual channels, RRF ranking, snippets and UI filters.
- Future work: define an explicit parser for folder/date/visual-only/more-like-this syntax; the channels themselves already exist.

### Query examples

| Query               | Current behavior          | Future channel               |
| ------------------- | ------------------------- | ---------------------------- |
| `mohit`             | Prefix term match         | Exact/near/semantic          |
| `"mohit hack"`      | Exact phrase boost        | Exact lexical                |
| `wifi password`     | AND terms                 | Exact + semantic             |
| `~network diagram`  | Not implemented           | Visual-only                  |
| `like:1234`         | Not implemented           | More-like-this visual        |
| `in:screen`         | Not implemented as syntax | Folder/source prefix         |
| `after:2026-05`     | Not implemented as syntax | Created/modified date filter |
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

## 8. Phase Plan and Task Checklist (source-ordered, not calendar estimates)

The old week-based roadmap is superseded. These items are ordered by correctness and risk for the desktop product. Do not start a lower phase while a higher-priority data-integrity or build-verification blocker remains.

### Phase 0 — Reproducible verification and release gates

- [x] Install JS dependencies from the lockfile; run typecheck, Vitest and frontend build.
- [ ] Run Rust formatting, `cargo check` and `cargo test` locally/on CI and resolve any failures; local toolchain is unavailable in this environment.
- [x] Add `.github/workflows/ci.yml` for dependency audit, frontend checks and Linux Rust formatting/check/tests; verify its first GitHub run before relying on it.
- [x] Remove the obsolete skipped `DesktopSettingsAvailability` placeholder; real settings-routing coverage exists in `src/tauri/settings-windows.test.ts`.
- [x] Resolve the GalleryList hook warning and frontend formatting failures; direct format checks for changed Markdown pass.
- [ ] Add representative fixtures and measured baseline for import/OCR/search; label all measurements with hardware and dataset.

### Phase 1 — Desktop data integrity and recovery

- [ ] Run the new startup-recovery regression test and full Rust suite in a Rust-enabled environment; no migration was needed because `ocr_queue.started_at` already exists.
- [ ] Verify bad/corrupt/unsupported files are isolated and do not abort a bulk import; include supported decoder extension regression tests.
- [ ] Run the new direct-folder reconciliation unit test; exercise watcher startup, actual overflow/error retry, folder removal, rename and shutdown on supported desktop OSes. Startup scan and error/overflow-triggered reconciliation are implemented, but Rust CI/runtime verification is pending.
- [ ] Verify EXIF orientation and oversized-image behavior before OCR; add regression fixtures.
- [ ] Clarify index rebuild semantics in UI: current search-index rebuild is not full re-scan/re-OCR.

### Phase 2 — Desktop UX quality and accessibility

- [ ] Test settings, tray, single-instance, global shortcuts and window focus/lifecycle on Windows/macOS/Linux; document OS limitations.
- [ ] Complete keyboard and screen-reader audit; add automated accessibility checks only after tool/dependency approval.
- [ ] Finish translation coverage for the main library and verify RTL; do not claim full localization based on the settings UI alone.
- [ ] Add tests for thumbnail cache clear/statistics and image-region selection on resized/rotated sources.
- [ ] Add import/watch status, recovery/error affordances where users cannot currently tell work has stalled.

### Phase 3 — Search quality (incremental, preserving current channels)

- [ ] Add benchmark corpus and relevance tests for current FTS5 + Jina hybrid ranking before changing weights.
- [ ] Specify and implement one safe query parser for quoted phrases and chosen operators (`in:`, `after:`, `before:`); do not duplicate UI filters silently.
- [ ] Evaluate SQLite trigram support on bundled/runtime builds before adding any migration; provide a tested fallback.
- [ ] Implement typo/near-match only with candidate verification and measured false-positive rates.
- [ ] Preserve the existing Jina opt-in disclosure and graceful behavior when key/network/quota is unavailable.

### Phase 4 — Optional local AI research (not a desktop correctness prerequisite)

- [ ] Evaluate local text/image models, license, size, CPU/runtime compatibility and update/checksum policy independently.
- [ ] Prototype on a separate branch/feature flag only after approval of new native dependencies and any schema migration.
- [ ] Do not describe Jina cloud ranking as offline/local inference, and do not download a model without explicit opt-in.

### Phase 5 — Privacy, encryption and cross-device sync

- [ ] Threat-model local key storage, recovery, migration, backup and loss scenarios before enabling SQLCipher; document rollback and recovery behavior.
- [ ] Select and prototype PowerSync-compatible replication only after schema ownership, conflict policy, deletion semantics, tenant isolation and data-retention decisions are reviewed.
- [ ] Implement opt-in sync with explicit account/device consent, progress, retry/offline behavior and end-to-end tests; keep Supabase gallery sharing separate.
- [ ] Harden gallery sharing consent, auth, RLS, data deletion and account teardown independently of device sync.

### Phase 6 — Cloud OCR and paid entitlements

- [ ] Define cloud OCR privacy consent, residency, retention, deletion, timeout/quota and data-processing disclosures before connecting Azure; never upload unless user explicitly opts in.
- [ ] Add a provider-neutral OCR adapter and mocked contract tests; integrate Azure only after tenant/region/credential configuration is supplied through deployment secrets.
- [ ] Define product tiers, billing lifecycle, tax/refund/cancellation and offline grace behavior before Stripe integration; enforce entitlements in trusted backend paths, not only frontend UI.
- [ ] Keep tests credential-free and never commit provider keys or customer data.

### Phase 7 — Mobile product flows and release engineering

- [ ] Audit Tauri Android/iOS capabilities and permissions; define import, background OCR, storage, sharing and accessibility flows separately per platform.
- [ ] Add device/emulator integration tests and platform-specific CI only after native toolchains, entitlements and signing constraints are configured.
- [ ] Add desktop release build, signing/notarization, updater metadata, rollback and artifact provenance as a separate protected workflow.
- [ ] Ship no mobile or signed public release until store/legal/privacy review and platform acceptance checks pass.

Supabase gallery sharing is an existing separate feature; it is not sync. SQLCipher, OneDrive placeholder hydration and public signed releases have explicit security/platform prerequisites and must not be represented as complete based on a stub or UI toggle.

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

| Area                            | Evidence                                                                                                   |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Agent and repository rules      | `AGENTS.md`                                                                                                |
| Project documentation index     | `docs/README.md`                                                                                           |
| Architecture                    | `docs/architecture.md`                                                                                     |
| Implementation roadmap          | `docs/implementation-plan.md`                                                                              |
| Product/design scope            | `docs/design-plan.md`                                                                                      |
| Search contract                 | `docs/search-subsystem.md`                                                                                 |
| Database design                 | `docs/database-plan.md`, `docs/database.md`                                                                |
| OCR                             | `docs/ocr.md`                                                                                              |
| Capture/smart screenshot        | `docs/feature-screenshot-suggestions.md`                                                                   |
| Reference competitor comparison | `docs/features.md`                                                                                         |
| Sync boundary                   | `docs/sync.md`                                                                                             |
| Testing                         | `docs/testing-plan.md`                                                                                     |
| Deployment                      | `docs/deployment-plan.md`                                                                                  |
| Security                        | `docs/security-plan.md`                                                                                    |
| NPM manifest                    | `SnapFind/package.json`                                                                                    |
| Rust manifest                   | `SnapFind/src-tauri/Cargo.toml`                                                                            |
| Tauri setup/IPC registration    | `SnapFind/src-tauri/src/lib.rs`                                                                            |
| App shell                       | `SnapFind/src/App.tsx`                                                                                     |
| Typed commands                  | `SnapFind/src/tauri/commands.ts`                                                                           |
| Search implementation           | `SnapFind/src-tauri/src/db/search.rs`                                                                      |
| Search types                    | `SnapFind/src-tauri/src/db/search_models.rs`                                                               |
| Folder import                   | `SnapFind/src-tauri/src/commands/images.rs`                                                                |
| DB queries                      | `SnapFind/src-tauri/src/db/queries.rs`                                                                     |
| OCR queue                       | `SnapFind/src-tauri/src/ocr/orchestrator.rs`                                                               |
| OCR platform adapter            | `SnapFind/src-tauri/src/ocr/on_device.rs`                                                                  |
| Smart capture                   | `SnapFind/src-tauri/src/capture/smart.rs`                                                                  |
| Watcher                         | `SnapFind/src-tauri/src/capture/watcher.rs`                                                                |
| Capture UI                      | `SnapFind/src/components/capture/CaptureModal.tsx`, `SuggestionToast.tsx`                                  |
| Search UI                       | `SnapFind/src/components/search/SearchBar.tsx`, `SearchResults.tsx`, `ResultCard.tsx`, `HighlightText.tsx` |
| Image detail                    | `SnapFind/src/components/image-detail/ImageDetail.tsx`                                                     |
| SQL migrations                  | `SnapFind/src-tauri/src/db/migrations/001_core.sql`, `002_tags.sql`, `003_sync.sql`                        |
| Tauri config                    | `SnapFind/src-tauri/tauri.conf.json`                                                                       |
| Tauri capabilities              | `SnapFind/src-tauri/capabilities/default.json`                                                             |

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

| Commit                                     | Evidence                                      |
| ------------------------------------------ | --------------------------------------------- |
| `224e2549dd9e7b62e8d72eed481c8f6a1528253d` | UI component foundation commit                |
| `e874af5a339a45a2a3da598161d6812fdd5c50b3` | UI components commit                          |
| `22f9d73f985d7136ffa9ccdf61d42a5e023055c3` | Screenshot filename-suggestion implementation |
| `5636a6c68baa63347ea07d1e86bdb5382f0754ea` | Capture modal/suggestion refactor             |
| `ebbe54856722dabdcd9d0aace44c88430a5521e6` | Folder import/listing/OCR integration         |
| `32cff775a30c7a500b6db0ef2656d25ba56071ce` | Support/sync/testing documentation            |

No source evidence in the repository confirms third-party UI/code copying. The external projects named in `docs/features.md` remain reference-only until source imports or licensing evidence are added to SnapFind itself.
