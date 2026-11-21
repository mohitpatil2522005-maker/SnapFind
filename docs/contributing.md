---
title: "Contributing — Setup, Conventions & Review"
description: "Contributor walkthrough: dev setup, conventions, branching, commits, and PR review"
status: partial
last_updated: 2026-11-21
tags: [contributing, setup, conventions]
---

# Contributing — Setup, Conventions & Review

> **Purpose**: everything a new contributor needs to make a safe, reviewable
> change. Repository-wide rules live in `../AGENTS.md`; this file is the
> walkthrough. Architecture is in `./architecture.md`.

## Table of contents

- [1. Prerequisites](#1-prerequisites)
- [2. First run](#2-first-run)
- [3. Repository layout (quick map)](#3-repository-layout-quick-map)
- [4. Conventions](#4-conventions)
- [5. Common tasks](#5-common-tasks)
- [6. Branching, commits & PRs](#6-branching-commits--prs)
- [7. Debugging](#7-debugging)
- [8. Implementation status (snapshot)](#8-implementation-status-snapshot)
- [9. Related documents](#9-related-documents)

---

## 1. Prerequisites

| Tool | Version | Notes |
|------|---------|-------|
| Node.js | 20 LTS+ | `npm ci` uses the committed lockfile |
| Rust | 1.77+ (MSRV) | `rustup` recommended; edition 2024 target |
| Tauri CLI | 2.x | `npm run tauri` (installed as dev dep) |
| Windows | VS Build Tools (C++) or GNU toolchain | required for linking |
| macOS | Xcode command-line tools | plus CocoaPods for iOS |
| Linux | `webkit2gtk-4.1`, `libayatana-appindicator3` | distro packages |
| Android | Android SDK, JDK 17 | `npm run tauri android dev` |
| iOS | macOS + Xcode 15+ | `npm run tauri ios dev` |

---

## 2. First run

Run all npm/Tauri commands from `../SnapFind/` (the Tauri app directory):

```bash
npm ci              # frontend dependencies
npm run tauri dev   # hot reload React + Rust
```

Useful checks (run before every PR, from `../SnapFind/`):

```bash
npm run typecheck                    # tsc --noEmit
npm run lint && npm run format       # ESLint + Prettier
npm run test                         # Vitest + RTL
(cd src-tauri && cargo check)         # fast Rust compile check
(cd src-tauri && cargo test)          # Rust unit + integration tests
npm run tauri build                   # release bundle (before release tags)
```

The standalone UI prototype lives in `../web-ui/` and has its own `npm install`
and `npm run dev` (see `../web-ui/README.md`).

---

## 3. Repository layout (quick map)

```text
../SnapFind/src/             React 19 + TypeScript webview
  components/                ui/, image-grid/, image-detail/, search/, settings/, onboarding/
  hooks/                     use-images, use-ocr, use-search, use-sync
  lib/                       db/, ocr/, sync/, utils/, errors.ts
  state/                     Legend-State observables
  tauri/                     commands.ts (invoke), events.ts (listen)
../SnapFind/src-tauri/src/   Rust core (commands, db, ocr, utils)
../SnapFind/src-tauri/src/db/migrations/  SQL migrations (001, 002, 003)
(no `supabase/` yet — PowerSync + Supabase sync is deferred)
./                          plans and references (this directory; start at ./README.md)
../SnapFind/web-ui/          standalone Next.js UI prototype (shadcn-studio patterns)
```

---

## 4. Conventions

### Frontend
- Functional components, TypeScript strict, colocated `*.test.tsx`.
- State via Legend-State (`observable`, `computed`, `synced`).
- Styling via Tailwind + Radix primitives; no inline styles in the Tauri app.
- All IPC goes through `../SnapFind/src/tauri/commands.ts`; events through `../SnapFind/src/tauri/events.ts`.
- Wire format is camelCase; errors are `AppError` with stable codes.

### Backend
- Edition 2024 target; `anyhow::Result` internally, `thiserror` for IPC errors.
- `#[tauri::command]` functions are thin: validate → delegate → map error.
- All SQL lives in `../SnapFind/src-tauri/src/db/queries.rs` or `../SnapFind/src-tauri/src/db/search.rs`, never in commands.
- Logging: `tracing`; `info!` for user-visible, `debug!` for diagnostics.

### Database
- Schema changes require a new sequential migration file and review.
- FTS5 triggers are owned by migrations — never edit them ad hoc.
- Timestamps are Unix milliseconds; soft deletes use `is_deleted/deleted_at`.

---

## 5. Common tasks

### Add a Tauri command

1. Add the function to the right `../SnapFind/src-tauri/src/commands/*.rs` module.
2. Register it in `../SnapFind/src-tauri/src/lib.rs::generate_handler!`.
3. Add a typed wrapper in `../SnapFind/src/tauri/commands.ts` (camelCase args).
4. Add a mirror type in `../SnapFind/src/lib/db/types.ts` if the payload is new.
5. Add a Rust unit test and a frontend test for the wrapper.

### Add a migration

1. Create `../SnapFind/src-tauri/src/db/migrations/004_<name>.sql`.
2. Bump `CURRENT_VERSION` in `../SnapFind/src-tauri/src/db/migrations.rs` and add a guarded block.
3. Document the change in `./database-plan.md`.
4. Test fresh DB, 1→N upgrade, and rollback policy (downgrades unsupported).

### Add a UI component (shadcn copy-in style)

1. Copy the primitive into `../SnapFind/src/components/ui/` (or `../web-ui/src/components/ui/`).
2. Keep CVA variants and `cn()` from `@/lib/utils`.
3. Ensure labels, focus states, and `aria-*` attributes (`./accessibility-plan.md`).
4. Add a colocated test with one default and one edge-case render.

---

## 6. Branching, commits & PRs

- Branches: `feat/`, `fix/`, `chore/`, `refactor/` from `main`.
- Commits: Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).
- Never push directly to `main`; PR + CI pass required.
- PR description must include: behavior changed, verification steps, screenshots
  for UI changes, and any follow-up tasks.

### Review checklist

- [ ] Smallest possible change; no unrelated refactors
- [ ] Tests added/updated; full suite + lint + typecheck pass
- [ ] No secrets, API keys, user data, or generated files committed
- [ ] No capability expansion beyond `tauri.conf.json`
- [ ] Security features (SQLCipher, TLS, RLS, CSP) unchanged
- [ ] Docs updated when contracts or schemas change
- [ ] Accessibility checked for UI changes

---

## 7. Debugging

| Symptom | First check |
|---------|-------------|
| `invoke()` returns `undefined` | command registered in `generate_handler!`? args camelCase? |
| Search returns nothing | FTS5 triggers present? `ocr_results` row written? |
| Hydration mismatch | N/A — no SSR; check date/random values in state |
| Rust linker error on Windows | MSVC Build Tools or GNU toolchain installed |
| OCR events missing | `ocr-progress` listener in `../SnapFind/src/tauri/events.ts`; worker running? |

---

## 8. Implementation status (snapshot)

| Item | State | Notes |
|------|-------|-------|
| `AGENTS.md` conventions | [x] | authoritative |
| CI workflow (lint/typecheck/test/build) | [ ] | planned in Week 0 `./implementation-plan.md` — not yet present |
| Conventional commit automation | [ ] | not configured |
| PR template | [ ] | not created |
| `web-ui/` prototype conventions | [x] | see `../web-ui/README.md` |

Legend: [x] done · [ ] not done.

---

## 9. Related documents

| Topic | File |
|-------|------|
| Authoritative rules | `../AGENTS.md` |
| Project index | `./README.md` |
| Architecture | `./architecture.md` |
| Database quick reference | `./database.md` |
| Testing | `./testing-plan.md` |
| Release process | `./deployment-plan.md` |
