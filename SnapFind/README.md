---
title: 'SnapFind README'
description: 'Project README for the SnapFind Tauri 2.0 desktop app: what it is, layout, dev/build/test commands, and doc links.'
status: implemented
last_updated: 2026-11-21
tags: [readme, tauri, react, rust]
---

# SnapFind (PhotoText Search)

A cross-platform (Windows/macOS/Linux/iOS/Android) desktop + mobile app for searching text inside images using local-first OCR. Indexes local images (screenshots, photos, receipts) with on-device OCR, stores results in SQLite + FTS5, and enables instant text/date/folder search. Optional encrypted sync via PowerSync + Supabase. Freemium: Free (1K images), Plus (₹299/mo), Pro (₹899/mo).

## Table of contents

- [Layout](#layout)
- [Dev / build / test](#dev--build--test)
- [Documentation](#documentation)

## Layout

```
SnapFind/
├── src/                  # Frontend (React 19 + TypeScript, Vite)
│   ├── components/       # UI components
│   ├── hooks/            # Custom hooks
│   ├── lib/              # Core logic
│   ├── state/            # Legend-State stores
│   ├── tauri/            # Tauri IPC wrappers
│   └── styles/           # Tailwind v4 + global CSS
├── src-tauri/            # Backend (Rust, Tauri 2.0)
│   ├── src/
│   │   ├── commands/     # Tauri commands (images, ocr, settings, capture, search)
│   │   ├── db/           # SQLite schema, migrations, queries
│   │   ├── ocr/          # OCR orchestration
│   │   └── utils/        # Hash, image processing, EXIF
│   ├── Cargo.toml
│   └── tauri.conf.json
├── public/
└── package.json
```

## Dev / build / test

```bash
# Dev (desktop, hot reload)
npm run tauri dev

# Build (desktop)
npm run tauri build

# Typecheck
npm run typecheck

# Unit tests (TS)
npm run test

# Rust compile check
cd src-tauri && cargo check

# Rust tests
cd src-tauri && cargo test
```

## Documentation

- [../docs/README.md](../docs/README.md) — project index
- [../docs/architecture.md](../docs/architecture.md) — architecture
- [../docs/implementation-plan.md](../docs/implementation-plan.md) — week-by-week implementation
- [../docs/database-plan.md](../docs/database-plan.md) — schema & migrations
- [../docs/testing-plan.md](../docs/testing-plan.md) — testing strategy
- [../docs/deployment-plan.md](../docs/deployment-plan.md) — build & release
- [../docs/security-plan.md](../docs/security-plan.md) — threat model
- [../docs/ad-copy.md](../docs/ad-copy.md) — marketing copy
- [../AGENTS.md](../AGENTS.md) — agent instructions
