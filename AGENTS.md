---
title: "AGENTS.md"
description: "Instructions for AI coding agents working on PhotoText Search (SnapFind)."
status: reference
last_updated: 2026-11-21
tags: [agents, instructions, conventions, tauri, rust, local-first]
---

# AGENTS.md

## Table of contents

- [Core Behavior Framework](#core-behavior-framework)
- [Role, Scope & Precedence](#role-scope--precedence)
- [Project Overview](#project-overview)
- [Repository Map](#repository-map)
- [Commands](#commands)
- [Before Editing](#before-editing)
- [Conventions](#conventions)
- [Scope & Boundaries](#scope--boundaries)
- [Verification](#verification)
- [Completion Evidence](#completion-evidence)
- [Planned / Not Implemented](#planned--not-implemented)
- [Security Notes](#security-notes)
- [Where to Find More](#where-to-find-more)

Instructions for AI coding agents working on **PhotoText Search** — a cross-platform
(Windows/macOS/Linux/iOS/Android) desktop + mobile app for searching text inside images using
local-first OCR.

## Core Behavior Framework

Identical in every project file under this workspace. Project sections below may only _narrow_
these rules, never relax them.

| #   | Principle       | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | **Autonomy**    | Act without asking on routine, reversible, in-scope work. Read, search and explore freely; make local edits inside the scope defined in _Scope & Boundaries_. Outside that scope, the human decides. Never invent files, commands, results, or test output.                                                                                                                                                                                                                                                                                                                                                                                                         |
| C2  | **Escalation**  | Three tiers, used everywhere: **Do not change** (needs an explicit task) · **Ask first** (propose the exact change and wait for a yes) · **Never** (blocked; explain why). If a requirement, public contract, or decision owner is unclear, state the assumption you are about to make in one line, ask exactly one specific question, and continue independent in-scope work meanwhile. Any external side effect — publishing, pushing, spending, credential use, contacting a third party — needs explicit human confirmation at the moment of action, even if it was discussed before. Never guess silently, and never ask a question the repository can answer. |
| C3  | **Scope**       | _Scope & Boundaries_ is this project's contract. Enforce it through the project's own mechanism (capability file, IPC boundary, OS sandbox, database schema) — not through general caution.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| C4  | **Interaction** | Be concise, direct and evidence-first. Concise markdown; read before editing; explain non-trivial changes in one or two sentences; keep product or content voice strictly separate from your own voice to the user. Report only checks you actually ran in this session; name the ones you skipped and why.                                                                                                                                                                                                                                                                                                                                                         |
| C5  | **Proof**       | Every factual claim in this file is unverified until you confirm it against the code in this session. When this file and the code disagree, the code is right: fix the file as part of the task and say that you did.                                                                                                                                                                                                                                                                                                                                                                                                                                               |

**Reporting done** (same five lines everywhere): 1) behaviour changed 2) files changed 3) commands run and their results 4) checks skipped and why 5) remaining risk / follow-ups.

**Precedence.** Nested instruction files override their parent. A sibling `MASTER_PROMPT.md` that
only delegates adds nothing; follow the file it points at.

## Role, Scope & Precedence

- Applies to the whole repository unless a nested `AGENTS.md` in a subproject overrides it.
- **This file is authoritative.** `MASTER_PROMPT.md` is a degraded copy — its _Repository
  Structure_, _Before Editing Checklist_, _Conventions_, _Boundaries_, _Verification Checks_,
  _Completion Evidence_, _Security Notes_ and _Where to Find More_ sections are **empty**. Do not
  derive rules from it.
- **`plan.md` narrows scope**: desktop implementation first. Sync, mobile, billing, and cloud OCR
  are explicitly separated as deferred work.
- **Evidence rule**: report a feature as `Missing` unless source code proves it exists. A design
  document, a screenshot, or a marketing plan is not implementation. Do not describe work as complete
  because a plan mentions it.
- **Provenance**: `docs/features.md` is a competitive/reference document (Glimpse, gyotaku,
  Kensaku, eSearch). SnapFind's capture UX follows the repository's own modules and was not
  confirmed to derive from Glimpse source. Write: _"Glimpse is an external product mentioned as
  inspiration/reference"_ — never claim SnapFind copied it.

## Project Overview

**PhotoText Search** (aka SnapFind) is a desktop-first Tauri 2 app with a React 19 + TypeScript frontend and a Rust backend. It indexes local images with on-device OCR, stores recognised text in bundled SQLite + FTS5, and supports image import, search, capture and photo management. Optional Jina AI ranking and Supabase gallery sharing are network features; they are not local-only or device sync. Azure cloud OCR, device sync, billing and mobile product flows remain deferred. Pricing in product docs is proposed, not enforced.

**Actual stack**: Tauri 2, React 19, TypeScript, Vite, Tailwind CSS v4 (`@tailwindcss/vite`), Radix UI, Legend-State (`@legendapp/state`), SQLite via `rusqlite` (`bundled` feature) + FTS5, `tauri-plugin-device-ai-apis`, `tauri-plugin-dialog`, `tauri-plugin-opener`, `tauri-plugin-global-shortcut`, `tauri-plugin-single-instance`, Jina client via `reqwest`, Supabase JS (gallery sharing), frontend `onnxruntime-web` (face-search path), `exif`, `notify`, `sha2`, `uuid`, `walkdir`, and `image`. Rust **edition 2024** (toolchain ≥ 1.85).

## Repository Map

```
SnapFind/                        # repo root
├── AGENTS.md                    # this file
├── MASTER_PROMPT.md             # degraded copy — see Role, Scope & Precedence
├── plan.md                      # desktop-first implementation plan (scope authority)
├── docs/                        # ~25 design/implementation plans
├── Release/                     # built executables (.exe) — git-ignored, see Release/README.md
└── SnapFind/                    # the Tauri app
    ├── src/                     # Frontend (React 19 + TS, Vite)
    │   ├── components/          # UI components (colocated *.test.tsx)
    │   ├── hooks/               # Custom hooks
    │   ├── lib/                 # Core logic — errors.ts, utils/{highlight,format}.ts
    │   ├── state/               # Legend-State stores
    │   ├── tauri/               # commands.ts (invoke wrappers), events.ts (listen)
    │   └── styles/              # Tailwind v4 + global CSS
    ├── src-tauri/               # Backend (Rust, edition 2024)
    │   ├── src/
    │   │   ├── main.rs          # Entry point
    │   │   ├── lib.rs           # Tauri plugin registration + command registry
    │   │   ├── error.rs         # Public error type
    │   │   ├── commands/        # images.rs, ocr.rs, settings.rs, capture.rs, search.rs, mod.rs
    │   │   ├── db/              # schema, migrations.rs, queries.rs, search.rs, models.rs
    │   │   ├── ocr/             # orchestrator.rs, on_device.rs, cloud.rs
    │   │   ├── capture/         # watcher.rs, smart.rs, suggest.rs
    │   │   └── utils/           # hash, image processing, EXIF
    │   ├── capabilities/        # default.json — the real permission allow-list
    │   └── tauri.conf.json
    └── package.json
```

The `web-ui/` Next.js prototype (mock data, not the shipped app) is **no longer
tracked**: it stays on disk for reference but is git-ignored, because the
shipped app is `SnapFind/`.

**All npm commands run from `SnapFind/`** (the app directory). There is no root `package.json`.

Built executables always land in `Release/` at the repository root
(`npm run build:release` stages one file per desktop package there:
`snapfind.exe` and `snapfind_<version>_x64-setup.exe`). That
folder is git-ignored apart from its README, so binaries never enter the
repository.

Migrations: `001_core.sql`, `002_tags.sql`, `003_sync.sql`, `004_semantic.sql`,
`005_visual_groups.sql`, `006_faces.sql`, `007_trigram.sql` (fuzzy-search
companion index, applied behind a capability guard — a SQLite build without
the trigram tokenizer skips it and fuzzy search stays off),
`008_privacy_defaults.sql` (crash reporting defaults to opt-in),
`009_local_clip.sql` (on-device CLIP embeddings),
`010_local_meaning.sql` (on-device EmbeddingGemma embeddings),
`011_gallery_upload_queue.sql` (gallery upload queue),
`012_raw_and_exif_camera.sql` (RAW + EXIF camera columns);
`CURRENT_VERSION = 12` (`src-tauri/src/db/migrations.rs`). The next migration
is `013_*.sql`.

Implemented Tauri commands: `face_models_status`, `download_face_models`,
`read_face_model`, `get_face_status`, `set_face_search_enabled`,
`list_images_for_face_scan`, `get_face_scan_source`,
`save_face_scan`, `get_image_faces`,
`list_face_overview`, `search_by_face`, `search_by_face_id`,
`rebuild_face_people`, `list_face_people`, `get_face_person_images`,
`rename_face_person`, `delete_face_person`, `clear_face_index` (local face
search, see `docs/face-search.md`), `list_photo_locations`, `list_external_images`,
`get_external_thumbnail`, `get_external_data_url` (read-only pendrive/folder
browsing), `import_folder`, `import_files` (upload), `copy_images`
(originals → any folder, with a `CopyReport`), `plan_similar_folders` +
`copy_image_groups` (one photo → one folder per look-alike group), `list_images`, `get_image`, `delete_image`,
`get_thumbnail`, `get_image_data_url`, `get_thumbnail_cache_stats`, `clear_thumbnail_cache`,
`get_stats`, `get_settings`, `set_setting`, `get_ocr_result`,
`start_ocr_queue`, `pause_ocr_queue`, `resume_ocr_queue`, `retry_failed_ocr`, `get_queue_status`,
`search_images`, `list_search_folders`, `rebuild_search_index`,
`get_semantic_status`, `start_semantic_index`, `pause_semantic_index`, `resume_semantic_index`,
`rebuild_semantic_index`, `retry_failed_embeddings`, `set_jina_api_key`, `clear_jina_api_key`,
`test_jina_connection`, `jina_key_configured`, visual commands (`search_by_image`,
`search_similar_images`, `get_image_groups`, `get_group_members`, `get_group_images`,
`get_image_groups_for_image`, `rebuild_image_groups`, `create_image_group`,
`rename_image_group`, …), plus capture commands. Registered in `src-tauri/src/lib.rs`.

`search_images` accepts an optional `mode` (`all` default, `text`, `filename`,
`visual`) that selects the search channels — see `docs/photo-management.md`.

Settings sections (one window, hash-routed): hub, general, folders, visual,
meaning, **faces**, **advanced**, **account**, indexing, language, about — see
`docs/settings-contract.md`. Jina cloud ranking lives under `advanced`; the old
`ai` route is a legacy alias. The launch sign-in/sign-up gate and the first-run
model dialog are documented in
`docs/first-run-auth-and-model-setup-plan.md`.

Also implemented: tags CRUD (`list_tags`, `create_tag`, `update_tag`,
`delete_tag`, `tag_image`, `untag_image`, `get_image_tags`), smart collections
(`list_smart_collections`, `create_smart_collection`, `update_smart_collection`,
`delete_smart_collection`, `get_smart_collection_images`), library backup
(`export_library_jsonl`, `import_library_backup`), `reindex_library`
(modes `metadata|search-index|ocr|full`), local CLIP (`local_clip_status`,
`save_local_embedding`, `search_local_clip`, `clear_local_clip_index`,
`list_unindexed_for_clip`, `read_model_bytes`, `fetch_clip_tokenizer`),
telemetry (`record_telemetry_event`, `record_crash_report`), sync readiness
(`get_sync_status`), diagnostics export (`export_diagnostics`), keychain
session storage (`auth_token_get/set_delete`), `delete_local_account`.

Settings-window commands: `set_search_hotkey`, `get_supported_locales`,
`get_ocr_language_suggestions`, `list_models`, `get_model_status`,
`save_model_chunk`, `cancel_model_download`, `open_data_folder`, `open_log`,
`get_app_paths`. The settings UI is a single window (label `settings`) that routes
the hub and every section by hash (`#/settings/<section>`, in place); the library
window's cog opens or focuses it and there is never one window per option — see
`docs/settings-contract.md`.

## Commands

Run from `SnapFind/` unless noted.

| Task              | Command                                      | Notes                                                                               |
| ----------------- | -------------------------------------------- | ----------------------------------------------------------------------------------- |
| Install deps      | `npm ci`                                     | Uses the lockfile; run after clone                                                  |
| Dev (desktop)     | `npm run tauri dev`                          | Hot reload React + Rust                                                             |
| Build (desktop)   | `npm run tauri build`                        | Produces MSIX/DMG/AppImage in `src-tauri/target/release/bundle/`                    |
| Build (iOS)       | `npm run tauri ios build`                    | Requires macOS, Xcode, CocoaPods                                                    |
| Build (Android)   | `npm run tauri android build`                | Requires Android SDK, JDK 17                                                        |
| Test (Rust)       | `cd src-tauri && cargo test`                 | Unit + integration; narrow with e.g. `cargo test db::search`                        |
| Test (TypeScript) | `npm run test`                               | Vitest + React Testing Library; single file: `npm run test -- path/to/file.test.ts` |
| Lint / Format     | `npm run lint` · `npm run format`            | ESLint (flat config) + Prettier (`npm run format:check` to verify)                  |
| Typecheck         | `npm run typecheck`                          | `tsc --noEmit`                                                                      |
| Rust format check | `cd src-tauri && cargo fmt --check`          |                                                                                     |
| Check Rust        | `cd src-tauri && cargo check`                | Fast compile check                                                                  |
| Update deps       | `npm update && cd src-tauri && cargo update` | Review before committing                                                            |

`npm run test:e2e` runs Playwright Chromium checks against the production web
bundle (`SnapFind/e2e/` — 8 tests): smoke (`smoke.spec.ts`: boot, auth gate
no-config fallback, axe scan), real-browser accessibility
(`accessibility.spec.ts`: landmarks/focus, inline validation, sign-up axe,
320px overflow), and a mocked-IPC shell flow (`mocked-shell.spec.ts`:
local-only entry → onboarding → empty library → search → settings, plus an
unlocked-shell axe scan). It does not drive the native Tauri shell;
`npm run test:mobile` is still a placeholder that exits 1. For behaviour
verification use `npm run test` + `cd src-tauri && cargo test`
(+ `npm run test:e2e` for the web-shell flows).

## Before Editing

1. **Read the request** and identify the smallest affected behavior.
2. **Inspect** the nearest implementation, test, and repository guidance (this file + the relevant
   `docs/` plan).
3. **Reuse established patterns** — check `src/lib/`, `src-tauri/src/utils/`, `src/hooks/` before
   adding new code.
4. **State assumptions** and ask before changing unclear public contracts (Tauri commands, DB
   schema, sync protocol).
5. **Keep changes scoped** — one logical change per task.

## Conventions

### Frontend (TypeScript/React)

- **State**: Legend-State (`@legendapp/state`) — `observable`, `computed`, `synced` for persistence.
- **Components**: functional, TypeScript strict, colocated tests (`*.test.tsx`).
- **Styling**: Tailwind CSS + Radix UI primitives. No inline styles.
- **Imports**: the `@/` alias maps to `src/` (`vite.config.ts`). There is **no `@tauri/` alias** —
  import from `src/tauri/` (e.g. `@/tauri/commands`) or use relative paths.
- **Async**: `async/await`, no bare promises. Tauri commands via `invoke()` from
  `src/tauri/commands.ts`; events via `listen()` from `src/tauri/events.ts` (typed payloads).
- **Error handling**: `Result<T, AppError>` pattern; user-facing errors flow through `AppError`
  with stable codes (`src/lib/errors.ts`).
- **Tests**: colocated next to source — `src/components/search/HighlightText.test.tsx`,
  `src/tauri/commands.test.ts`, `src/lib/errors.test.ts`, and so on.

### Backend (Rust)

- **Edition**: 2024 — requires Rust ≥ 1.85.
- **Error handling**: `anyhow::Result` internally, `thiserror` for public Tauri command errors.
- **Async**: `tokio` with `#[tauri::command]` for IPC.
- **Database**: `rusqlite` (`bundled` feature). Schema lives in `src-tauri/src/db/migrations/`;
  queries in `src-tauri/src/db/queries.rs` and `search.rs`.
- **OCR**: orchestration in `src-tauri/src/ocr/orchestrator.rs`; platform engines through
  `tauri-plugin-device-ai-apis` (`on_device.rs`); optional cloud path in `cloud.rs`.
- **Serialization**: `serde` + `serde_json` for Tauri IPC.
- **Logging**: `tracing` + `tracing-subscriber`; `info!` for user-visible events, `debug!` for
  diagnostics.
- **Image codecs**: the `image` crate's enabled features in `src-tauri/Cargo.toml` **must** match
  `SUPPORTED_EXTENSIONS` in `src-tauri/src/utils/mod.rs`. The crate gates every decoder behind a
  cargo feature, so a format listed but not compiled in fails with `ImageError::Unsupported` and
  aborts a folder import. `every_supported_extension_is_decodable` in `src-tauri/src/utils/image.rs`
  fails the build if they drift apart.
- **The QR sidecar binary must exist before Rust compiles.** `tauri-build` validates
  `bundle.externalBin` (`binaries/snapfind-qr-sidecar`) at **compile time**, so `cargo check`,
  `cargo test` and `cargo clippy` fail with ``resource path
`binaries/snapfind-qr-sidecar-<triple>` doesn't exist`` when the file is absent. The real
  artifact is a build output and is git-ignored, so run `npm run stage:sidecar-stub` once after
  cloning (or `npm run build:sidecar` for a real bundle). Never commit `src-tauri/binaries/`,
  and never "fix" this by deleting `externalBin`.

- **`screenshots` is Windows/macOS only.** On Linux it resolves `dbus` 0.9.12, which does not
  compile (`error[E0277]` in `dbus-0.9.12/src/blocking.rs`); adding it back to the Linux
  dependency set turns CI red for the whole crate. Smart capture goes through
  `capture_primary_screen()` in `src/capture/smart.rs`, which returns `InvalidInput` on other
  platforms. Keep new tests platform-independent: build paths with `PathBuf::join` rather than
  hard-coded `C:\...` strings, because `Path::file_name()` only splits on the host separator.

### Imports

- **One bad file must never abort an import.** `run_import` skips an unreadable image, counts it in
  `ImportReport.skipped` and records the reason in `ImportReport.errors`; it does not propagate the
  error. Propagating it used to throw away every image indexed before the bad file and showed
  "This image could not be processed." for the whole folder.
- **Never block the main thread on the database.** A `#[tauri::command]` that is not `async` runs on
  the main thread (the thread that paints the window), so a command that waits on the shared
  `Mutex<Connection>` freezes the UI. Make such commands `async` and use
  `tauri::async_runtime::spawn_blocking` for the blocking work.
- **Throttle progress events.** `index-progress` and `ocr-progress` are sent at most every 100 ms;
  every event wakes the webview and can trigger a further IPC round trip.

### Database

- **Schema changes**: add a sequential migration file in `src-tauri/src/db/migrations/` (`004_*.sql`
  next) and bump `CURRENT_VERSION` in `src-tauri/src/db/migrations.rs`.
- **Migrations run** automatically on startup via `migrate()` in `src-tauri/src/db/migrations.rs`.
- **FTS5**: the `image_search` virtual table and its triggers are maintained by migration — do not
  hand-edit them.
- **Indexes**: add via migration, then verify with `EXPLAIN QUERY PLAN`.

### Git & Commits

- **commits**: make a direct commit when editing 5–10 files, then push it (`git push`) to the
  current branch — no separate confirmation at that size (_C2_ exception).
- **Branches**: `feat/`, `fix/`, `chore/`, `refactor/` from `main`.
- **Commits**: Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`).
- **PRs**: focused; include behavior changed, verification steps, screenshots for UI changes.
- **No direct pushes to `main`** — PR + CI pass required.

## Scope & Boundaries

### Do not change without an explicit task

- **Database schema and migrations** (`src-tauri/src/db/`) — requires a migration file + review.
- **Public Tauri command signatures** — breaking changes need a version bump.
- **The sync protocol** (`src-tauri/src/db/migrations/003_sync.sql` and anything built on it).
- **The Tauri capability allow-list** (`src-tauri/capabilities/default.json`) — currently `core:default`, `opener:default`, `dialog:default`, `deep-link:default` plus `fs:allow-read-file` / `fs:allow-write-file` / `fs:allow-mkdir` / `fs:allow-appdata-*-recursive` / `fs:scope-appdata-recursive`, and scoped webview/window permissions for `main`/`settings*`. `shell:allow-execute` was **removed**: no webview code imports plugin-shell, and `src-tauri/src/qr/sidecar.rs` spawns the QR sidecar via `std::process::Command`. `fs:default` was also **removed**: the only plugin-fs call sites (`android-import.ts` read/write/mkdir under appdata, AboutWindow backup `readTextFile`) are covered by the explicit allow-* grants; `fs:scope-appdata-recursive` still gates paths. Re-smoke-test Android folder import and backup import after this change. A strict CSP is now set in `tauri.conf.json` (see `docs/improvement-plan.md` Phase 3), split into a production `csp` (no localhost/dev origins) and a `devCsp` carrying the Vite dev ports — re-smoke-test the Razorpay modal, face search (WASM), QR camera and gallery images after any CSP change. Changes still require explicit review.
- **OCR engine selection** and the **cloud OCR path** (provider choice, credit/cost behaviour).
- **Billing, entitlements and tier logic** — deferred; contract lives in `docs/billing-plan.md`.
- **Code signing, notarization and release pipelines.**
- **Generated files**: `src-tauri/target/`, `dist/`, `node_modules/`, `Cargo.lock` (except through
  `cargo update`).

### Ask first

- Adding new Rust or npm dependencies.
- Changing a file format (DB schema, config structure, on-disk cache layout).
- Modifying platform-specific code (iOS/Android entitlements, Windows MSIX packaging).
- Refactoring across more than 3 files.
- Any change to `web-ui/` — it is a prototype with mock data, not the shipped app.

### Never

- Expose, log, or commit credentials, API keys, or user image/OCR data.
- Expand filesystem, network, or tool access beyond the capability file.
- Disable TLS, the RLS model used by the planned sync path, or any local encryption you add — if you
  add encryption, it must be opt-in-correct, never silently off.
- Skip `npm run test` / `cargo test` to "save time".
- Describe the local database as encrypted: it is plain SQLite today (see _Planned / Not
  Implemented_).
- Describe a feature as implemented when only a design document covers it.

## Verification

Run the narrowest check that can falsify the change first, then widen it.

| Check              | Command                             | When                    |
| ------------------ | ----------------------------------- | ----------------------- |
| TypeScript types   | `npm run typecheck`                 | After any TS change     |
| Rust compile       | `cd src-tauri && cargo check`       | After any Rust change   |
| Unit tests (TS)    | `npm run test`                      | After TS logic change   |
| Unit tests (Rust)  | `cd src-tauri && cargo test`        | After Rust logic change |
| Lint + Format      | `npm run lint` && `npm run format`  | Before PR               |
| Rust format        | `cd src-tauri && cargo fmt --check` | Before PR               |
| Frontend build     | `npm run build`                     | Before release          |
| Full desktop build | `npm run tauri build`               | Before a release tag    |

**Report** each command run and its result. Identify skipped checks and why.

## Completion Evidence

When reporting done, include:

1. **Behavior changed** — one sentence.
2. **Files changed** — list with paths.
3. **Commands run** — each with result (pass/fail/output).
4. **Skipped checks** — which and why.
5. **Remaining risk** — unresolved assumptions, follow-up tasks.

## Planned / Not Implemented

These are **not** in the codebase today. Do not describe them as shipped, and do not write code
against their APIs without asking.

| Item                                     | Actual state                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Plan / contract                                |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Local DB encryption                      | Default builds are plain SQLite — never describe the shipped DB as encrypted. SQLCipher sits behind `--features encrypted` with backend commands (`db_encryption_available`, `set_db_passphrase`, …) that re-key and persist the passphrase in the OS keyring (env `SNAPFIND_DB_PASSPHRASE` fallback), wired to an Advanced-settings panel that says so honestly on plain builds. Still missing: a plaintext→encrypted migration wizard for existing libraries, and the vendored OpenSSL build needs Perl | `docs/improvement-roadmap-hinglish.md` Phase 0 |
| Cloud sync                               | Migration `003_sync.sql` is metadata only; a behind-config `get_sync_status` readiness command exists, but no PowerSync sync client/protocol. Supabase JS/migrations serve the separate gallery-sharing feature, not library sync                                                                                                                                                                                                                                                                         | `docs/sync.md`                                 |
| Billing / Stripe                         | No Stripe. Razorpay billing is implemented (Supabase Edge Functions + in-app upgrade dialog + soft Free tier with 1000-image limit); live payments need Razorpay keys set as Supabase function secrets                                                                                                                                                                                                                                                                                                    | `docs/billing-plan.md` (deferred)              |
| E2E (Playwright / Appium)                | `test:e2e` runs 8 Playwright Chromium tests (`SnapFind/e2e/`: smoke, real-browser accessibility, mocked-IPC shell flow through onboarding/library/search/settings); `test:mobile` is still a stub that exits 1; no native desktop-shell driver e2e exists                                                                                                                                                                                                                                                                                                                   | `docs/testing-plan.md`                         |
| Crash reporting / telemetry              | No Sentry/analytics pipeline; opt-in scrubbed diagnostics export exists (Settings → Advanced), logs rotate (5MB×3), crash reporting defaults to opt-in/off (migration 008)                                                                                                                                                                                                                                                                                                                                | `docs/observability-plan.md`                   |
| Auto-updater                             | `tauri-plugin-updater` is registered and an endpoint is configured, but `pubkey` is empty, so signed in-place updates do **not** work yet. The frontend "Check for updates" is a config-gated manifest check only (`src/lib/updater.ts`)                                                                                                                                                                                                                                                                  | `docs/deployment-plan.md`                      |
| i18n                                     | A renderer i18n layer exists (`src/lib/i18n/**`: typed catalogs for `en`, `hi`, `ar`, `Intl`-based date/number/byte formatting, `dir` handling, plural forms). Integration covers the settings windows, auth and onboarding screens, and the main window (search bar, channel selector, filters, results, gallery controls, copy dialog, capture/detail/share/library surfaces and the empty-library state); catalogs exist for all 9 locales (machine-assisted; native-speaker review pending)           | `docs/i18n-plan.md`                            |
| Local/offline semantic or visual ranking | Local CLIP shipped (webview inference + migration 009 cosine search, Visual settings card); EmbeddingGemma still missing (unverified repo URL in `commands/models.rs`). The opt-in Jina cloud path (embeddings + rerank, RRF fusion, migration `004_semantic.sql`) is also implemented — see `docs/semantic-search-jina.md`                                                                                                                                                                               | `plan.md`                                      |
| Mobile clients                           | Deferred                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `plan.md`                                      |

An earlier version of this file stated "MSRV 1.77". Rust edition 2024 requires a newer toolchain
(≥ 1.85); treat the exact toolchain as unconfirmed until you check `rustc --version`.

## Security Notes

- **Local-first default, not a blanket guarantee**: local OCR/indexing stays on-device. Opt-in Jina ranking sends image thumbnails and/or OCR text to Jina; user-selected gallery sharing uploads selected photos to Supabase. Azure cloud OCR and device sync are not implemented.
- **Network boundaries**: audit Jina and Supabase share flows as the existing outbound paths; do not claim Azure cloud OCR is the only network path.
- **Permissions**: the real allow-list is `src-tauri/capabilities/default.json` — `core:default`, `opener:default`, `dialog:default`, and scoped webview/window permissions for the main/settings windows. Global shortcuts are registered by the Rust plugin; the permission file is not the source of its registry. Review this file before changing Tauri capabilities.
- **Secrets**: no keys are embedded in the app; cloud-provider credentials are supplied by the user
  at runtime and must never be written into the repo or logs.
- **Privacy**: no telemetry is implemented; do not add any without an explicit opt-in.

## Where to Find More

| Topic                                        | File                                                                                                                       |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Scope and roadmap                            | `plan.md`                                                                                                                  |
| Architecture & data model                    | `docs/design-plan.md`, `docs/architecture.md`                                                                              |
| OCR engines                                  | `docs/ocr.md`                                                                                                              |
| Search subsystem                             | `docs/search-subsystem.md`                                                                                                 |
| Upload, search modes, gallery, copy, history | `docs/photo-management.md`                                                                                                 |
| Week-by-week implementation                  | `docs/implementation-plan.md`                                                                                              |
| Database schema & migrations                 | `docs/database-plan.md`, `docs/database.md`                                                                                |
| Testing strategy                             | `docs/testing-plan.md`                                                                                                     |
| Build & release pipelines                    | `docs/deployment-plan.md`                                                                                                  |
| Threat model & compliance                    | `docs/security-plan.md`                                                                                                    |
| Sync design                                  | `docs/sync.md`                                                                                                             |
| Accessibility                                | `docs/accessibility-plan.md`                                                                                               |
| Settings windows                             | `docs/settings-contract.md` (element inventory, IPC contract, i18n rules), `docs/settings-windows-plan.md` (renderer plan) |
| Legal & copy                                 | `docs/legal-plan.md`, `docs/ad-copy.md`                                                                                    |
| Project index                                | `docs/README.md`                                                                                                           |
