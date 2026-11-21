---
title: "AGENTS.md"
description: "Instructions for AI coding agents working on PhotoText Search (SnapFind)."
status: reference
last_updated: 2026-11-21
tags: [agents, instructions, conventions]
---

# AGENTS.md

## Table of contents

- [Project Overview](#project-overview)
- [Repository Map](#repository-map)
- [Commands](#commands)
- [Before Editing](#before-editing)
- [Conventions](#conventions)
- [Boundaries](#boundaries)
- [Verification](#verification)
- [Completion Evidence](#completion-evidence)
- [Security Notes](#security-notes)
- [Where to Find More](#where-to-find-more)

Instructions for AI coding agents working on **PhotoText Search** — a cross-platform (Windows/macOS/Linux/iOS/Android) desktop + mobile app for searching text inside images using local-first OCR.

Applies to the whole repository unless a nested AGENTS.md in a subproject overrides it.

---

## Project Overview

**PhotoText Search** (aka SnapFind) is a Tauri 2.0 app with React 19 + TypeScript frontend and Rust backend. It indexes local images (screenshots, photos, receipts) with on-device OCR (Windows OCR, Apple Vision, ML Kit, Tesseract), stores results in SQLite + FTS5, and enables instant text/date/folder search. Optional encrypted sync via PowerSync + Supabase. Freemium: Free (1K images), Plus (₹299/mo), Pro (₹899/mo).

**Stack**: Tauri 2.0, React 19, TypeScript, Tailwind CSS v4 (via `@tailwindcss/vite`), Radix UI, Legend-State, SQLite (rusqlite + SQLCipher), FTS5, tauri-plugin-device-ai-apis, PowerSync, Supabase, Azure AI Vision (cloud OCR fallback). Rust edition 2024.

---

## Repository Map

```
SnapFind/                        # Tauri app (frontend + Rust backend)
├── src/                         # Frontend (React 19 + TypeScript, Vite)
│   ├── components/              # UI components
│   ├── hooks/                   # Custom hooks
│   ├── lib/                     # Core logic
│   ├── state/                   # Legend-State stores
│   ├── tauri/                   # Tauri IPC wrappers
│   └── styles/                  # Tailwind v4 + global CSS
├── src-tauri/                   # Backend (Rust)
│   ├── src/
│   │   ├── main.rs              # Entry point
│   │   ├── lib.rs               # Tauri plugin registration
│   │   ├── commands/            # images.rs, ocr.rs, settings.rs, capture.rs, search.rs
│   │   ├── db/                  # SQLite schema, migrations, queries
│   │   ├── ocr/                 # OCR orchestration
│   │   └── utils/               # Hash, image processing, EXIF
│   ├── Cargo.toml
│   └── tauri.conf.json
├── docs/                        # Design, implementation, database, testing, deployment, security plans (at repo root)
├── web-ui/                      # Next.js 15 + React 19 prototype (mock data)
├── AGENTS.md                    # This file
└── MASTER_PROMPT.md             # Master prompt for AI agents
```

Migrations: `001_core.sql`, `002_tags.sql`, `003_sync.sql`; `CURRENT_VERSION = 3`.

---

## Commands

Run from repo root unless noted.

| Task | Command | Notes |
|------|---------|-------|
| **Install deps** | `npm ci` | Uses lockfile; run after clone |
| **Dev (desktop)** | `npm run tauri dev` | Hot reload React + Rust |
| **Build (desktop)** | `npm run tauri build` | Produces MSIX/DMG/AppImage in `src-tauri/target/release/bundle/` |
| **Build (iOS)** | `npm run tauri ios build` | Requires macOS, Xcode, CocoaPods |
| **Build (Android)** | `npm run tauri android build` | Requires Android SDK, JDK 17 |
| **Test (Rust)** | `cd src-tauri && cargo test` | Unit + integration tests |
| **Test (TypeScript)** | `npm run test` | Vitest + React Testing Library |
| **Test (single file)** | `npm run test -- path/to/file.test.ts` | Fast feedback loop |
| **Lint + Format** | `npm run lint && npm run format` | ESLint + Prettier |
| **Typecheck** | `npm run typecheck` | `tsc --noEmit` |
| **Run e2e** | `npm run test:e2e` | Playwright (desktop) |
| **Run mobile e2e** | `npm run test:mobile` | Appium (requires emulator/simulator) |
| **Check Rust** | `cd src-tauri && cargo check` | Fast compile check |
| **Update deps** | `npm update && cd src-tauri && cargo update` | Review before committing |

Implemented Tauri commands: `import_folder`, `list_images`, `get_image`, `delete_image`, `get_thumbnail`, `get_image_data_url`, `get_stats`, `get_settings`, `set_setting`, `get_ocr_result`, `start_ocr_queue`, `pause_ocr_queue`, `resume_ocr_queue`, `retry_failed_ocr`, `get_queue_status`, plus capture + search commands. Registered in `src-tauri/src/lib.rs`.

---

## Before Editing

1. **Read the request** and identify the smallest affected behavior.
2. **Inspect** the nearest implementation, test, and repository guidance (this file + relevant `docs/` plan).
3. **Reuse established patterns** — check `src/lib/`, `src-tauri/src/utils/`, `src/hooks/` before adding new code.
4. **State assumptions** and ask before changing unclear public contracts (Tauri commands, DB schema, sync protocol).
5. **Keep changes scoped** — one logical change per task.

---

## Conventions

### Frontend (TypeScript/React)

- **State**: Legend-State (`@legendapp/state`) — use `observable`, `computed`, `synced` for persistence.
- **Components**: Functional, TypeScript strict, colocated tests (`*.test.tsx`).
- **Styling**: Tailwind CSS + Radix UI primitives. No inline styles.
- **Imports**: `@/` alias for `src/`, `@tauri/` for `src-tauri/` bindings.
- **Async**: `async/await`, no bare promises. Tauri commands via `invoke()` from `src/tauri/commands.ts`.
- **Events**: Listen via `listen()` from `src/tauri/events.ts` (typed payloads).
- **Error handling**: `Result<T, AppError>` pattern; user-facing errors through `AppError` with stable codes.

### Backend (Rust)

- **Edition**: 2024, MSRV 1.77.
- **Error handling**: `anyhow::Result` for internal, `thiserror` for public Tauri command errors.
- **Async**: `tokio` with `#[tauri::command]` for IPC.
- **Database**: `rusqlite` with `sqlcipher` feature. Migrations in `src-tauri/src/db/migrations/`.
- **OCR**: Orchestrator in `src-tauri/src/ocr/orchestrator.rs` — platform engines via `tauri-plugin-device-ai-apis`.
- **Serialization**: `serde` with `serde_json` for Tauri IPC.
- **Logging**: `tracing` with `tracing-subscriber`; `info!` for user-visible, `debug!` for diagnostics.

### Database

- **Schema changes**: Add migration file in `src-tauri/src/db/migrations/` (sequential: `004_*.sql`).
- **Run migrations**: Automatically on app startup via `migrate()` in `src-tauri/src/db/migrations.rs`.
- **FTS5**: Triggers in `image_search` virtual table — do not edit manually.
- **Indexes**: Add via migration; verify with `EXPLAIN QUERY PLAN`.

### Testing

- **Unit**: Colocated `*.test.ts` / `*.test.tsx` next to source.
- **Integration**: Playwright (desktop) in `tests/integration/`, Appium (mobile) in `tests/mobile/`.
- **Fixtures**: `tests/fixtures/` — images, OCR results, search queries.
- **Run before done**: Full test suite + lint + typecheck.

### Git & Commits

- **Branches**: `feat/`, `fix/`, `chore/`, `refactor/` from `main`.
- **Commits**: Conventional (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`).
- **PRs**: Focused, include behavior changed, verification steps, screenshots for UI.
- **No direct pushes** to `main` — require PR + CI pass.

---

## Boundaries

### Do Not Change Without Explicit Task

- **Authentication / billing / payments** (Supabase Auth, Stripe webhooks, tier logic)
- **Database migrations** (schema changes require migration file + review)
- **Public Tauri command signatures** (breaking changes need version bump)
- **Sync protocol** (PowerSync buckets, conflict resolution)
- **Cloud OCR pricing / credit deduction**
- **Code signing / notarization / release pipelines**
- **Generated files**: `src-tauri/target/`, `dist/`, `node_modules/`, `Cargo.lock` (except via `cargo update`)
- **Secrets**: Never commit `.env`, API keys, certificates. Use OS keychain / Supabase Vault.

### Ask First

- Adding new Rust / npm dependencies
- Changing file format (e.g., DB schema, config structure)
- Modifying platform-specific code (iOS/Android entitlements, Windows MSIX)
- Refactoring across >3 files

### Never

- Expose, log, or commit credentials, API keys, or user data
- Expand filesystem, network, or tool access beyond `tauri.conf.json` capabilities
- Disable security features (SQLCipher, TLS, RLS, CSP)
- Skip tests or lint to "save time"

---

## Verification

Run the narrowest check that can falsify the change first.

| Check | Command | When |
|-------|---------|------|
| **Rust compile** | `cd src-tauri && cargo check` | After any Rust change |
| **TypeScript types** | `npm run typecheck` | After any TS change |
| **Lint + Format** | `npm run lint && npm run format` | Before PR |
| **Unit tests (Rust)** | `cd src-tauri && cargo test` | After Rust logic change |
| **Unit tests (TS)** | `npm run test` | After TS logic change |
| **Integration (desktop)** | `npm run test:e2e` | After UI/flow change |
| **Full build** | `npm run tauri build` | Before release tag |

**Report**: List each command run and its result. Identify skipped checks and why.

---

## Completion Evidence

When reporting done, include:

1. **Behavior changed** — one sentence.
2. **Files changed** — list with paths.
3. **Commands run** — each with result (pass/fail/output).
4. **Skipped checks** — which and why.
5. **Remaining risk** — unresolved assumptions, follow-up tasks.

---

## Security Notes

- **Local-first**: Images never upload unless user enables cloud OCR (opt-in, paid) or sync (opt-in, Plus).
- **Encryption**: SQLCipher (AES-256) for local DB; TLS 1.3 for all network; Minisign for updater signatures.
- **Secrets**: Supabase keys in Vault; Azure key in Vault; code signing certs offline (YubiKey).
- **RLS**: All Supabase tables enforce `user_id = auth.uid()`.
- **Privacy**: Telemetry opt-in only (Plausible, no PII); crash reports scrubbed (Sentry, no paths/text).

---

## Where to Find More

| Topic | File |
|-------|------|
| Architecture & data model | `docs/design-plan.md` |
| Week-by-week implementation | `docs/implementation-plan.md` |
| Database schema & migrations | `docs/database-plan.md` |
| Testing strategy | `docs/testing-plan.md` |
| Build & release pipelines | `docs/deployment-plan.md` |
| Threat model & compliance | `docs/security-plan.md` |
| Marketing copy | `docs/ad-copy.md` |
| Project index | `docs/README.md` |

---

## Tool-Specific Setup (if needed)

### Claude Code
No extra config — reads `AGENTS.md` automatically.

### Gemini CLI
Create `.gemini/settings.json`:
```json
{ "context": { "fileName": "AGENTS.md" } }
```

### Aider
Create `.aider.conf.yml`:
```yaml
read: AGENTS.md
```

### Cursor / VS Code / Zed / Warp / Copilot Agent
Read `AGENTS.md` automatically from repo root.

---

*Keep this file under ~150 lines. Long procedures belong in `docs/` with a one-line link here.*