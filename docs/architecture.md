---
title: Architecture — System Context, Boundaries & Data Flow
description: System architecture, process model, module ownership, data flows, and IPC contract for PhotoText Search / SnapFind.
status: partial
last_updated: 2026-11-27
tags: [architecture, tauri, rust, react, ipc, data-flow, adr]
---

# Architecture — System Context, Boundaries & Data Flow

> **Purpose**: the single reference for _how the pieces fit together_. Product
> intent lives in `design-plan.md`, schemas in `database-plan.md`, week-by-week
> delivery in `plan.md` (the week-based `implementation-plan.md` is historical). This document answers "which process
> owns what, and how does data move between them?"

## Table of contents

- [1. System context](#1-system-context)
- [2. Process & threading model](#2-process--threading-model)
- [3. Module ownership map](#3-module-ownership-map)
- [4. Data flows](#4-data-flows)
- [5. IPC surface (contract)](#5-ipc-surface-contract)
- [6. Cross-cutting decisions](#6-cross-cutting-decisions)
- [7. Implementation status (snapshot)](#7-implementation-status-snapshot)
- [8. Related documents](#8-related-documents)

---

## 1. System context

```mermaid
flowchart LR
  User([User])
  subgraph Device["User device (desktop-first; mobile deferred)"]
    UI["React 19 webview<br/>SnapFind/src/"]
    IPC["Tauri IPC<br/>invoke() + events"]
    Core["Rust core<br/>SnapFind/src-tauri/"]
    DB[("SQLite + FTS5<br/>plaintext today; SQLCipher stub")]
    FS[("Local image files<br/>& thumbnails")]
    OCR["On-device OCR<br/>plugin / native engine"]
  end
  subgraph Remote["Optional remote features"]
    J["Jina<br/>embeddings + reranking (implemented)"]
    SB["Supabase<br/>gallery sharing (implemented)"]
  end
  subgraph Deferred["Deferred services"]
    PS["PowerSync<br/>device sync"]
    AZ["Azure AI Vision<br/>cloud OCR"]
  end

  User --> UI
  UI <--> IPC
  IPC <--> Core
  Core <--> DB
  Core <--> FS
  Core --> OCR
  OCR --> Core
  Core -. "opt-in text/image ranking" .-> J
  UI -. "user-selected gallery sharing" .-> SB
  Core -. "deferred device sync" .-> PS
  Core -. "deferred cloud OCR" .-> AZ
```

**Trust boundary**: local library indexing and OCR are the default. Jina ranking and Supabase sharing are live network features and must be described separately; Jina can receive text/image previews, and Supabase receives the photos the user selects to share. Device sync, Azure cloud OCR, billing and mobile product flows are deferred. Desktop runtime behavior still needs target-OS verification.

---

## 2. Process & threading model

| Context                  | Responsibility                                                             | Constraint                                                   |
| ------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------ |
| **Webview (JS)**         | Rendering, Legend-State stores, debounced UI, typed IPC wrappers           | Never touches SQLite or the filesystem directly              |
| **Tauri command worker** | Short-lived `#[tauri::command]` calls (CRUD, search, settings)             | Holds the connection mutex only for the duration of the call |
| **OCR worker thread**    | `spawn_blocking` queue consumer (`ocr/orchestrator.rs`)                    | Long-running, pause/resume via atomics, never blocks the UI  |
| **Rust core**            | Image walking, hashing, thumbnailing, EXIF, FTS5, Jina/share HTTP commands | Single writer connection; WAL enables concurrent readers     |

`AppState` (connection behind `std::sync::Mutex`) and `OcrControl`
(`AtomicBool` pause/running flags) are registered with `app.manage()` at
startup. Search uses a thin `SearchState` wrapper so the search subsystem can
be developed independently (see [`search-subsystem.md`](./search-subsystem.md)).

---

## 3. Module ownership map

```
SnapFind/src-tauri/src/
├── main.rs                  # native entry point
├── lib.rs                   # Tauri builder, plugins, state, command registry
├── error.rs                 # AppError + stable ErrorCode (IPC errors)
├── commands/                # thin IPC surface — no business logic
│   ├── images.rs            # import_folder, list_images, get_image, delete_image,
│   │                        # get_stats, get_thumbnail, get_image_data_url, get_ocr_result
│   ├── ocr.rs               # get_queue_status, start/pause/resume/retry OCR queue
│   ├── search.rs            # search_images, list_search_folders, rebuild_search_index
│   ├── settings.rs          # get_settings, set_setting
│   └── capture.rs           # smart capture, watched folders, filename suggestions
│                              sync.rs exists as a readiness command (`get_sync_status`); no PowerSync client (deferred)
├── db/
│   ├── mod.rs               # configure(), open(), module roots
│   ├── migrations.rs        # forward-only 001–012 (CURRENT_VERSION = 12)
│   ├── migrations/*.sql     # schema versions 1–12, FTS5, groups, faces, trigram, CLIP/meaning, camera RAW
│   ├── models.rs            # persisted row types (ImageRecord, OcrRecord…)
│   ├── queries.rs           # all non-search SQL (CRUD, queue, settings)
│   ├── search_models.rs     # search-only request/response contracts
│   └── search.rs            # lexical retrieval; hybrid.rs does channel fusion/ranking
├── ocr/
│   ├── mod.rs               # OcrControl, compute_stats(), build_record()
│   ├── on_device.rs         # platform engine selection + result normalization
│   ├── orchestrator.rs      # queue worker + `ocr-progress` events
│   └── cloud.rs             # opt-in Azure fallback (stub — deferred)
└── utils/
    ├── hash.rs              # streaming SHA-256
    ├── image.rs             # EXIF orientation, resize, WebP/JPEG thumbnails
    └── exif.rs              # EXIF/GPS/date extraction

SnapFind/src/
├── tauri/commands.ts        # ONLY place that calls invoke(); facade re-exporting
│                            #   the domain modules in tauri/commands/ (android, capture, images,
│                            #   library, qr, search, semantic, settings, visual)
├── tauri/events.ts          # typed listen() wrappers
├── lib/db/types.ts          # TS mirror of Rust serde contracts
├── state/                   # Legend-State observable stores
├── hooks/                   # use-images, use-ocr, use-search, use-groups
└── components/              # ui/, image-grid/, image-detail/, search/, …
```

**Rule**: a layer may only call downward. `commands/` delegates to `db/` or
`ocr/`; it never contains SQL. The webview never constructs SQL or file paths.

> `sync.rs` does not exist in `commands/`; sync commands (`pair_device`,
> `sync_now`, `sync_status`) are **deferred**. `ocr/cloud.rs` implements the
> opt-in, off-by-default cloud fallback: when `cloud_ocr_enabled` is true and
> `cloud_ocr_endpoint` points at the user's own Supabase Edge Function (which
> holds the Azure key server-side), it is called only after the local engine
> fails. Nothing is uploaded without explicit opt-in + endpoint; live use
> needs the user's endpoint, and billing/credit deduction is deferred.

---

## 4. Data flows

### 4.1 Import → index → searchable (happy path)

```mermaid
sequenceDiagram
  participant U as User
  participant UI as Webview
  participant C as import_folder command
  participant W as File walker + utils
  participant DB as SQLite/FTS5
  participant Q as ocr_queue

  U->>UI: Choose folder / drop files
  UI->>C: invoke('import_folder', { path })
  C->>W: recursive walk, filter image/* + PDF (blocking pool, never the UI thread)
  W->>W: SHA-256 hash (1 MiB chunks)
  W->>DB: insert images (device_id, file_hash); a soft-deleted row is restored in place
  W->>W: generate 256px thumbnail, read EXIF
  W->>Q: enqueue OCR job (screenshots priority 10)
  C-->>UI: ImportReport { found, added, duplicates, failed }
  Note over Q,DB: OCR worker claims jobs → upserts ocr_results → FTS5 triggers fire
  UI->>DB: invoke('search_images', { query }) → SearchPage
```

`import_folder` / `import_files` are async commands: the walk, hashing and
thumbnailing run on Tauri's blocking pool so the window keeps painting and the
`index-progress` events reach the UI. Re-importing a folder resurrects rows the
user had soft-deleted (same id, so their OCR text stays attached) instead of
reporting the whole folder as duplicates.

Key invariant: **a row becomes searchable only when `ocr_results` is written**;
the FTS5 triggers (`ocr_ai/ocr_ad/ocr_au`) maintain `image_search`. Rebuilding
the index is `INSERT INTO image_search(image_search) VALUES('rebuild')`.

### 4.2 OCR queue

```mermaid
stateDiagram-v2
  [*] --> pending: enqueue_ocr()
  pending --> processing: claim_next_job() (priority DESC)
  processing --> done: upsert_ocr() + complete_job()
  processing --> pending: fail_job() && attempts < max_attempts
  pending --> failed: attempts >= max_attempts
  failed --> pending: retry_failed_ocr()
```

Progress is pushed to the UI as `ocr-progress` events
(`started | processing | paused | done`) with `{ processed, total, failed,
current_file }`. Pause/resume flip `OcrControl.paused`.

> Stuck `processing` job reclaim on next launch is **not implemented**;
> `retry_failed_ocr()` resets attempts and re-queues failed jobs.

### 4.3 Search query path

```text
raw query → tokenize (quoted phrases vs terms)
          → FTS5 MATCH expression ("term"* AND "phrase")
          → ranked CTE (phrase +50, multi-term +30, recent +10,
            screenshot folder +15, confidence×5, −bm25×5)
          → filters (date, folder, confidence, source, is_deleted=0)
          → ORDER BY score DESC, created_at DESC, image_id DESC
          → LIMIT page+1 → cursor pagination
          → snippet()/highlight() with <mark> tags → SearchPage
```

Exact contract: [`search-subsystem.md`](./search-subsystem.md).

### 4.4 Optional sync (post-MVP, deferred)

```mermaid
sequenceDiagram
  participant A as Device A
  participant PS as PowerSync
  participant SB as Supabase Postgres
  participant B as Device B

  A->>SB: Supabase Auth → JWT (user-scoped)
  A->>PS: connect(JWT) → subscribe user_* buckets
  A->>PS: push local changes (images, ocr_results, tags)
  PS->>SB: write via bucket definitions (RLS: user_id = auth.uid())
  SB-->>PS: changes for same user_id
  PS-->>B: pull deltas → local SQLite mirror
  Note over A,B: Original image bytes are never synced; only index + thumbnails
```

> Device sync is **deferred**: `003_sync.sql` is metadata only; there is no PowerSync client or local-library sync protocol. A `supabase/` directory exists for the separate photo-gallery sharing feature. The diagram above remains a sync design, not shipped behavior.

---

## 5. IPC surface (contract)

| Command                                                                         | Direction | Payload → Result                                   | Status                         |
| ------------------------------------------------------------------------------- | --------- | -------------------------------------------------- | ------------------------------ |
| `import_folder`                                                                 | UI→Rust   | `{ path }` → `ImportReport`                        | Implemented                    |
| `list_images` / `get_image` / `delete_image`                                    | UI→Rust   | ids/limit/offset → `ImageRecord[]` / `ImageRecord` | Implemented                    |
| `get_thumbnail` / `get_image_data_url`                                          | UI→Rust   | `{ id }` → base64 data URL                         | Implemented                    |
| `get_ocr_result`                                                                | UI→Rust   | `{ image_id }` → `OcrRecord`                       | Implemented                    |
| `search_images`                                                                 | UI→Rust   | `SearchQuery` → `SearchPage`                       | Implemented                    |
| `list_search_folders` / `rebuild_search_index`                                  | UI→Rust   | — → `FolderInfo[]` / `void`                        | Implemented                    |
| `get_queue_status`                                                              | UI→Rust   | — → `QueueStatus`                                  | Implemented                    |
| `start_ocr_queue` / `pause_ocr_queue` / `resume_ocr_queue` / `retry_failed_ocr` | UI→Rust   | — → `QueueStatus`                                  | Implemented                    |
| `get_settings` / `set_setting`                                                  | UI→Rust   | key/value → map / `void`                           | Implemented                    |
| `get_stats`                                                                     | UI→Rust   | — → `LibraryStats`                                 | Implemented                    |
| `pair_device` / `sync_now` / `sync_status`                                      | UI→Rust   | QR/JWT → pairing + status                          | **Not implemented (deferred)** |

**Events (Rust→UI)**: `ocr-progress`, `import-progress`. All payloads are
typed in [`SnapFind/src/tauri/events.ts`](../SnapFind/src/tauri/events.ts);
wire format is camelCase.

> `sync-progress` is not emitted; sync is deferred.

**Errors**: Rust returns `AppError` serialized as `{ code, message }` with a
stable `ErrorCode` enum; the frontend maps codes via
[`SnapFind/src/lib/errors.ts`](../SnapFind/src/lib/errors.ts).

All commands are registered in
[`SnapFind/src-tauri/src/lib.rs`](../SnapFind/src-tauri/src/lib.rs)
`invoke_handler`.

---

## 6. Cross-cutting decisions

| #      | Decision                               | Why                                                        | Alternative rejected                               |
| ------ | -------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------- |
| ADR-01 | Tauri 2 over Electron                  | Small bundle, system WebView, one codebase for 5 platforms | Electron bundle size, separate mobile stack        |
| ADR-02 | SQLite + FTS5 external-content index   | Offline, transactional, no external service                | Tantivy (extra native dep), cloud search (privacy) |
| ADR-03 | Rust owns all filesystem/DB access     | Single security boundary, easier auditing                  | FS capability granted to webview                   |
| ADR-04 | On-device OCR first, cloud opt-in      | Core privacy promise                                       | Cloud-only OCR (uploads by default)                |
| ADR-05 | Sync index + thumbnails only           | Keeps originals private, reduces bandwidth                 | Syncing original images                            |
| ADR-06 | Cursor pagination over OFFSET          | Stable results while indexing continues                    | `LIMIT/OFFSET` (drift on inserts)                  |
| ADR-07 | SQLCipher for local DB                 | AES-256 at rest (Plus tier requires passphrase)            | Plain SQLite                                       |
| ADR-08 | Copy-in UI components (shadcn pattern) | Full control of code and styling                           | Published component package                        |

> ADR-07 status: SQLCipher sits behind the opt-in `encrypted` Cargo feature
> with backend passphrase/re-key commands and an Advanced-settings panel; the
> default build's local DB is **plaintext today** (never describe it as
> encrypted). Plus-tier enablement, the plaintext→encrypted migration wizard,
> and passphrase UX remain pending.

---

## 7. Implementation status (snapshot)

> Historical status snapshot. Use `../plan.md` as the current source-backed inventory; the week-based `implementation-plan.md` is historical.

| Area                               | State                        | Notes                                                                              |
| ---------------------------------- | ---------------------------- | ---------------------------------------------------------------------------------- |
| Tauri scaffold + React/Vite        | ✅                           | `SnapFind/`; frontend build verified, desktop runtime not verified in this session |
| DB migrations 001–012, CRUD, queue | ✅                           | `CURRENT_VERSION = 12`; commands registered in `lib.rs`                             |
| FTS5 + Jina hybrid ranking         | ✅                           | lexical retrieval + optional remote Jina channels; see `semantic-search-jina.md`   |
| OCR orchestrator + plugin adapter  | ✅                           | Worker started in `lib.rs`; `ocr-progress` events emitted                          |
| Frontend state/hooks/components    | ✅                           | Library grid, import, search, filters, image detail, OCR queue, capture UI         |
| Optional device sync               | ⬜                           | Deferred; no PowerSync client/protocol. Supabase gallery sharing is separate       |
| Standalone UI prototype            | Reference-only / not tracked | `web-ui/` is not part of the current checkout                                      |
| Cloud OCR (Azure)                  | 🟡                           | `ocr/cloud.rs` behind-config fallback (`cloud_ocr_enabled` + `cloud_ocr_endpoint`); live use needs the user's own endpoint |
| SQLCipher encryption               | 🟡                           | Behind `--features encrypted` (bundled-sqlcipher-vendored-openssl); default builds remain plaintext SQLite |
| Mobile (iOS/Android)               | ⬜                           | Not implemented                                                                    |

Legend: ✅ implemented · 🟡 partial/in progress · ⬜ planned/deferred.

---

## 8. Related documents

| Topic                             | File                                                   |
| --------------------------------- | ------------------------------------------------------ |
| Product definition & scope        | [`./design-plan.md`](./design-plan.md)                 |
| Week-by-week implementation       | [`./implementation-plan.md`](./implementation-plan.md) |
| Schema, migrations, queries       | [`./database-plan.md`](./database-plan.md)             |
| Database implementation reference | [`./database.md`](./database.md)                       |
| OCR engines & benchmarks          | [`./ocr.md`](./ocr.md)                                 |
| Sync design                       | [`./sync.md`](./sync.md)                               |
| Search subsystem contract         | [`./search-subsystem.md`](./search-subsystem.md)       |
| Testing strategy                  | [`./testing-plan.md`](./testing-plan.md)               |
| Security & threat model           | [`./security-plan.md`](./security-plan.md)             |
| Build & release                   | [`./deployment-plan.md`](./deployment-plan.md)         |
