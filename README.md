<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f172a,55:1e293b,100:f59e0b&height=140&section=header" width="100%" alt="" />

<div align="center">

<img src="assets/readme/icon.png" alt="SnapFind app icon" width="120" />

# SnapFind

### Find any text inside your photos.

Local-first OCR search for screenshots, photos, receipts and scans - your image library stays on your machine.

[![CI](https://github.com/mohitpatil2522005-maker/SnapFind/actions/workflows/ci.yml/badge.svg)](https://github.com/mohitpatil2522005-maker/SnapFind/actions/workflows/ci.yml)
[![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white&style=flat-square)](https://tauri.app)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black&style=flat-square)](https://react.dev)
[![Rust](https://img.shields.io/badge/Rust-edition%202024-DEA584?logo=rust&logoColor=black&style=flat-square)](https://www.rust-lang.org)
[![SQLite](https://img.shields.io/badge/SQLite-FTS5-003B57?logo=sqlite&logoColor=white&style=flat-square)](https://sqlite.org/fts5.html)
[![Platforms](https://img.shields.io/badge/platforms-Windows%20%7C%20macOS%20%7C%20Linux-0078D6?style=flat-square)](#platforms)
[![License](https://img.shields.io/badge/license-Proprietary-red?style=flat-square)](#license)

[Features](#-features) · [Screenshots](#-screenshots--demo) · [How it works](#-how-it-works) · [Getting started](#-getting-started) · [Docs](#-documentation)

</div>

---

**SnapFind** (PhotoText Search) is a desktop-first [Tauri 2](https://tauri.app) app that indexes your local images with on-device OCR, stores the recognised text in SQLite + FTS5, and lets you search it instantly. It is built with a React 19 + TypeScript frontend and a Rust backend.

> [!NOTE]
> SnapFind is at **v0.1.0** - early development. Desktop (Windows/macOS/Linux) is the current focus; mobile targets, cloud sync and billing are deferred. See the [roadmap](#-status--roadmap).

## 📖 Table of contents

- [✨ Features](#-features)
- [🖼️ Screenshots & demo](#-screenshots--demo)
- [🚀 How it works](#-how-it-works)
- [🧱 Tech stack](#-tech-stack)
- [📂 Project structure](#-project-structure)
- [🛠️ Getting started](#-getting-started)
- [✅ Testing & quality](#-testing--quality)
- [🔒 Privacy & network boundaries](#-privacy--network-boundaries)
- [🗺️ Status & roadmap](#-status--roadmap)
- [📚 Documentation](#-documentation)
- [🤝 Contributing](#-contributing)
- [📄 License](#license)

## ✨ Features

SnapFind turns your image folder into a searchable text database.

| | Feature | What it does |
| --- | --- | --- |
| 🔎 | **Text search inside images** | OCR runs on your machine, results land in SQLite + FTS5, and matches are highlighted in the result list. |
| 🧭 | **Search modes** | Search everything (`all`), OCR text only (`text`), file names only (`filename`), or visually similar images (`visual`). |
| 🖼️ | **Similar photos & groups** | Query with an image, find look-alikes, and auto-organise them into groups you can rename and browse. |
| 👤 | **Face search & People** | Local face detection and matching (SCRFD + ArcFace via ONNX Runtime Web) with a People view - no face data leaves the device. |
| 🧠 | **Optional AI ranking** | Bring your own Jina API key for cloud embeddings + reranking with reciprocal-rank fusion. Off unless you configure it. |
| 📥 | **Import anything** | Import folders or individual files, or browse a pendrive/external folder read-only before importing. |
| 📤 | **Copy results out** | Copy originals to any folder, or one folder per look-alike group, with a copy report. |
| ⚡ | **OCR queue** | Background indexing with pause / resume / retry-failed, plus live progress events. |
| 📸 | **Capture & share** | Smart screenshot capture, QR-based sharing, and an optional Supabase-backed gallery share flow. |
| 🔐 | **Local-first** | OCR and indexing run on-device. Network features (Jina ranking, gallery sharing) are opt-in and clearly separated. |
| 🌍 | **i18n-ready UI** | Typed catalogs with English, Hindi and Arabic, `Intl` date/number formatting and RTL direction support (partially wired). |
| 💾 | **Fast + native** | Bundled SQLite, thumbnail cache, and a Rust backend - no server, no Electron. |

## 🖼️ Screenshots & demo

> [!TIP]
> No screenshots are committed yet. Drop real captures into `assets/readme/` and uncomment the block below - please use real app screenshots, never mockups presented as the product.

<!--
<p align="center">
  <img src="assets/readme/search.png" alt="Search results with highlighted matches" width="800" />
  <br />
  <em>Search text across your library - matches highlighted.</em>
</p>

<p align="center">
  <img src="assets/readme/gallery.png" alt="Photo gallery with filters" width="800" />
  <br />
  <em>Browse, filter and copy results.</em>
</p>

<p align="center">
  <img src="assets/readme/demo.gif" alt="SnapFind demo" width="820" />
</p>
-->

A short demo GIF beats a long video here - GitHub renders GIFs inline, while an `.mp4` only shows as a download link.

## 🚀 How it works

1. **Import** a folder (or individual images) - SnapFind reads EXIF metadata, hashes files and builds thumbnails.
2. **Index** - the OCR queue recognises text on-device and stores it in SQLite with an FTS5 index.
3. **Search** - type a word or file name, or drop in an image for visual search. Hits come back ranked with highlighted text.
4. **Use it** - open an image, copy the matching originals to a folder, group look-alikes, or search faces.

```mermaid
flowchart LR
    A["Your image folders<br/>screenshots · photos · receipts"] --> B["Import pipeline<br/>hash · EXIF · thumbnails"]
    B --> C["OCR queue<br/>on-device engine"]
    C --> D[("SQLite + FTS5")]
    B --> D
    D --> E["Search<br/>text · filename · visual · face"]
    E --> F["React UI<br/>results · gallery · groups"]
    F --> G["Optional network features<br/>Jina ranking · Supabase sharing"]
    D --> G
```

## 🧱 Tech stack

| Layer | Technology |
| --- | --- |
| App shell | [Tauri 2](https://tauri.app) |
| Frontend | [React 19](https://react.dev) · TypeScript · [Vite](https://vite.dev) |
| Styling / UI | [Tailwind CSS v4](https://tailwindcss.com) · [Radix UI](https://www.radix-ui.com) |
| State | [Legend-State](https://legendapp.com/open-source/state/) |
| Backend | Rust (edition 2024, toolchain ≥ 1.85) |
| Database | SQLite via `rusqlite` (`bundled`) + FTS5 |
| OCR | `tauri-plugin-device-ai-apis` (platform engines) |
| Face search | `onnxruntime-web` (SCRFD detection + ArcFace embeddings) |
| Optional cloud | Jina (embeddings + rerank) · Supabase (gallery sharing) |

## 📂 Project structure

```
SnapFind/
├── SnapFind/                 # The Tauri app
│   ├── src/                  # React frontend
│   │   ├── components/       # UI components (+ colocated *.test.tsx)
│   │   ├── hooks/            # Custom hooks
│   │   ├── lib/              # Core logic (errors, utils, i18n)
│   │   ├── state/            # Legend-State stores
│   │   ├── tauri/            # invoke() wrappers + typed events
│   │   └── styles/           # Tailwind v4 + global CSS
│   ├── src-tauri/            # Rust backend
│   │   ├── src/commands/     # images · ocr · settings · capture · search
│   │   ├── src/db/           # schema, migrations, queries, search
│   │   ├── src/ocr/          # orchestrator · on_device · cloud
│   │   ├── src/capture/      # watcher · smart · suggest
│   │   ├── src/utils/        # hashing, image processing, EXIF
│   │   ├── capabilities/     # Tauri permission allow-list
│   │   └── tauri.conf.json
│   ├── sidecar/              # QR code sidecar (Node)
│   └── package.json
├── docs/                     # Design & implementation documentation
├── supabase/                 # Supabase edge functions
├── assets/readme/            # README images
└── README.md
```

## 🛠️ Getting started

### Prerequisites

- **Node.js 22+** and npm
- **Rust ≥ 1.85** (the backend uses edition 2024)
- Platform build dependencies for Tauri 2 - see the [Tauri prerequisites guide](https://v2.tauri.app/start/prerequisites/) (Windows: WebView2 + MSVC build tools · macOS: Xcode Command Line Tools · Linux: `webkit2gtk-4.1`, `libayatana-appindicator`, etc.)

### Run it

All npm commands run from the app directory:

```bash
git clone https://github.com/mohitpatil2522005-maker/SnapFind.git
cd SnapFind/SnapFind

npm ci                 # install frontend + sidecar dependencies
npm run stage:sidecar-stub   # once after clone - tauri-build validates externalBin at compile time
npm run tauri dev      # hot-reload React + Rust
```

### Build it

```bash
npm run tauri build        # bundles in src-tauri/target/release/bundle/
npm run build:release      # Windows NSIS installer + portable-capable snapfind.exe staged in Release/
npm run build:portable     # alias of build:nsis — the release binary is already portable-capable
```

> [!WARNING]
> `cargo check`, `cargo test` and `cargo clippy` fail with a "resource path `binaries/snapfind-qr-sidecar-<triple>` doesn't exist" error until the sidecar binary is staged. Run `npm run stage:sidecar-stub` once (or `npm run build:sidecar` for a real bundle).

## ✅ Testing & quality

| Check | Command |
| --- | --- |
| TypeScript types | `npm run typecheck` |
| Unit tests (TS) | `npm run test` |
| Lint / format | `npm run lint` · `npm run format:check` |
| Frontend build | `npm run build` |
| Rust compile | `cd src-tauri && cargo check` |
| Rust tests | `cd src-tauri && cargo test` |
| Rust format | `cd src-tauri && cargo fmt --check` |

CI runs the frontend, QR sidecar and Rust checks on every push and pull request to `main` (see [`.github/workflows/ci.yml`](.github/workflows/ci.yml)). `npm run test:e2e` runs Playwright Chromium checks against the production web bundle — smoke, real-browser accessibility, and a mocked-IPC shell flow (8 tests). Native desktop-driver E2E and mobile Appium flows are not set up yet (`test:mobile` is a placeholder that exits 1).

## 🔒 Privacy & network boundaries

> [!IMPORTANT]
> SnapFind is **local-first by default, not a blanket guarantee**. OCR and indexing run on-device, but two optional features use the network:
>
> - **Jina AI ranking** - when you add your own API key, image thumbnails and/or OCR text may be sent to Jina for embeddings and reranking.
> - **Gallery sharing** - when you choose to share, the selected photos are uploaded to Supabase.
>
> No telemetry is built in. The local database is plain SQLite - it is **not** SQLCipher-encrypted yet. Credentials are supplied by you at runtime and are never committed.

## 🗺️ Status & roadmap

What the codebase actually contains today:

| Area | Status |
| --- | --- |
| Desktop app (Windows/macOS/Linux) | ✅ Implemented |
| OCR indexing + full-text search | ✅ Implemented |
| Visual search, similar images, groups | ✅ Implemented |
| Local face search + People | ✅ Implemented |
| Optional Jina semantic ranking | ✅ Implemented (opt-in, needs your key) |
| Supabase gallery sharing | ✅ Implemented (opt-in) |
| Capture, QR sharing, copy-to-folder | ✅ Implemented |
| i18n (en / hi / ar) | 🟡 Partial - settings windows and parts of the main window |
| Mobile clients (iOS/Android) | ⛔ Deferred |
| Device sync (PowerSync) | ⛔ Deferred - migration metadata only |
| Billing / subscriptions | ⛔ Deferred - design only |
| Azure cloud OCR | ⛔ Stub only |
| Local DB encryption (SQLCipher) | ⛔ Not implemented - plain SQLite today |
| E2E tests, telemetry, auto-updater | ⛔ Not implemented |

Scope and priorities live in [`docs/plan.md`](docs/plan.md).

## 📚 Documentation

| Topic | Document |
| --- | --- |
| Project index | [`docs/README.md`](docs/README.md) |
| Architecture & data model | [`docs/architecture.md`](docs/architecture.md) · [`docs/design-plan.md`](docs/design-plan.md) |
| OCR | [`docs/ocr.md`](docs/ocr.md) |
| Search subsystem | [`docs/search-subsystem.md`](docs/search-subsystem.md) |
| Photo management | [`docs/photo-management.md`](docs/photo-management.md) |
| Face search | [`docs/face-search.md`](docs/face-search.md) |
| Semantic search (Jina) | [`docs/semantic-search-jina.md`](docs/semantic-search-jina.md) |
| Database | [`docs/database.md`](docs/database.md) · [`docs/database-plan.md`](docs/database-plan.md) |
| Security & threat model | [`docs/security-plan.md`](docs/security-plan.md) |
| Contributing | [`docs/contributing.md`](docs/contributing.md) |
| Agent instructions | [`AGENTS.md`](AGENTS.md) |

## 🤝 Contributing

Contributions, bug reports and feature ideas are welcome - please open an [issue](https://github.com/mohitpatil2522005-maker/SnapFind/issues) first for anything larger than a fix. Read [`docs/contributing.md`](docs/contributing.md) for setup, conventions and the PR checklist.

Conventional Commits (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`) are used on `main` via focused PRs.

<a id="platforms"></a>

## Platforms

Desktop-first: **Windows**, **macOS** and **Linux**. iOS and Android targets exist in the Tauri scaffold, but the mobile product flow is deferred.

## License

**Proprietary.** Copyright © 2026 SnapFind. All rights reserved. No permission is granted to use, copy, modify or distribute this software without prior written consent. See the repository owner for licensing inquiries.

---

<div align="center">
  <sub>Built with Tauri 2 · React 19 · Rust · SQLite/FTS5</sub>
  <br />
  <sub>Made for people with 50,000 screenshots and no way to search them.</sub>
</div>

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0f172a,55:1e293b,100:f59e0b&height=100&section=footer&reversal=true" width="100%" alt="" />
