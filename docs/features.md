---
title: Features Comparison — Local-First OCR Image Search Projects
description: Competitive feature comparison of local-first OCR image search products and gaps/opportunities for PhotoText Search / SnapFind.
status: reference
last_updated: 2026-11-21
tags: [comparison, competitors, features, gap-analysis, reference]
---

# Features Comparison — Local-First OCR Image Search Projects

Organized by source repository/product. Overlapping features listed once per project; noted where implementation/scope differs.

## Table of contents

- [1. Glimpse (cgranier/glimpse)](#1-glimpse-cgranierglimpse)
- [2. gyotaku (xevrion/gyotaku)](#2-gyotaku-xevriongyotaku)
- [3. Kensaku (yjid/kensaku)](#3-kensaku-yjidkensaku)
- [4. eSearch (xushengfeng/eSearch)](#4-esearch-xushengfengesearch)
- [5. macos-visual-search (AmandaClarke61/macos-visual-search)](#5-macos-visual-search-amandaclarke61macos-visual-search)
- [6. ocr-image-search (brayvid/ocr-image-search)](#6-ocr-image-search-brayvidocr-image-search)
- [7. SnapSearch (nascenture-official/SnapSearch)](#7-snapsearch-nascenture-officialsnapsearch)
- [8. FrameScout (bobgsning/FrameScout)](#8-framescout-bobgsningframescout)
- [9. Commercial / Built-in Alternatives (Reference)](#9-commercial--built-in-alternatives-reference)
- [Feature Matrix Summary](#feature-matrix-summary)
- [Notable Implementation Differences](#notable-implementation-differences)
- [Gaps / Opportunities for PhotoText Search](#gaps--opportunities-for-phototext-search)
- [Sources](#sources)

---

## 1. Glimpse (cgranier/glimpse)

**Platform**: Windows only (WinUI 3, .NET 9)  
**License**: MIT  
**Core Philosophy**: "Find any screenshot by the text in it, by what that text means, or by what it looks like. Everything runs on the PC."

### OCR & Text Extraction
- **Engine**: Windows.Media.Ocr (native Windows OCR, no model download)
- **Parallel workers** for OCR throughput (~64 images/sec on RTX 2080)
- **Trigram tokenizer** (FTS5): any 3+ character fragment matches anywhere in a word
- **Misread handling**: near-match folding (0↔O, 1↔l↔I↔|, 5↔S, 8↔B, m↔rn, w↔vv, d↔cl) searched only when exact matches don't fill limit; verified against actual text
- **Search by meaning**: EmbeddingGemma 2 text embeddings (int8 ONNX, CPU) — semantic search: "contraseña del wifi" finds English "Wi-Fi password" screenshot; "to-do list" finds task list without those words

### Visual Search
- **CLIP ViT-B/16** (ONNX, DirectML GPU, CPU fallback) — 392 MB model download
- **Similarity search**: "network diagram", "bar chart", "dark dashboard"
- **Reciprocal Rank Fusion**: exact text hits → loose text → meaning → visual matches interleaved
- **Visual-only toggle**: Ctrl+T or `~` prefix
- **More-like-this**: Ctrl+M on selected image (`like:<id>`)

### Indexing & Storage
- **SQLite + FTS5** (trigram tokenizer)
- **In-memory CLIP/EmbeddingGemma vectors** with SIMD comparison
- **Incremental indexing**: startup scans new/changed files; folder watcher (Windows FileSystemWatcher)
- **Index size**: ~10 KB per image
- **Thumbnail cache**: 256px thumbnails served as bytes over named pipe (packaged app virtualization)

### Search Syntax

| Syntax | Meaning |
|--------|---------|
| `moca network` | both fragments (text or filename) + visual |
| `~network diagram` | visual only |
| `like:1234` | images visually similar to ID 1234 |
| `"network map"` | exact phrase |
| `in:notes` | source name prefix (`in:screen` = both screenshot folders) |
| `after:2026-05` | modified on/after |
| `before:2026-06-15` | modified before |

### UI & UX
- **Global hotkey**: Win+Alt+S (toggle window)
- **System tray app**: left-click toggle, right-click menu (Re-index, Settings, Quit)
- **WinUI 3 window**: Mica backdrop, unpackaged, pipe server for extensions
- **PowerToys Command Palette extension** (MSIX COM server, named pipe IPC)
- **Highlighted matches** on preview (matched words outlined)
- **Keyboard shortcuts**: arrow nav, Enter=open, Ctrl+C=copy text, Ctrl+T=visual toggle, Ctrl+M=more-like-this

### Architecture
- **4 projects**: `Glimpse.Core` (OCR, index, watcher), `Glimpse.Cli` (index/embed/model/search/ocr/stats/sources), `Glimpse.App` (WinUI 3), `Glimpse.CmdPal` (PowerToys extension)
- **Named pipe IPC** between extension and app
- **One-time model downloads** to `%LOCALAPPDATA%\Glimpse\models\`

### Performance (10,038 images, i9-10980HK + RTX 2080 Super Max-Q)

| Metric | Value |
|--------|-------|
| Text search median | 1.8 ms |
| Visual search median | 21 ms |
| Hybrid (text + look) | 27 ms |
| All three (with meaning) | 54 ms |
| OCR throughput | ~64 img/sec |
| Visual indexing | ~95 img/sec (GPU) |
| Memory (tray) | ~250 MB |

---

## 2. gyotaku (xevrion/gyotaku)

**Platform**: Linux (native), Windows, macOS (GPUI)  
**License**: GPL-3.0  
**Core Philosophy**: "Search every screenshot you've ever taken by the text inside it. Native on Linux, fully offline, fast on any hardware."

### OCR & Text Extraction
- **Engine**: PaddleOCR PP-OCRv6 (tiny detector + small recognizer) via ONNX Runtime (ort crate)
- **Pipeline**: text box extraction → line cropping → batch recognizer → CTC decoding (implemented in `crates/ocr`)
- **ONNX Runtime**: dynamically loaded at runtime from Microsoft releases (glibc 2.27+), SHA-256 pinned
- **Trigram FTS5** (rusqlite): substring matching — `nutsmp` finds `donutsmp.net`
- **Near matches** (second trigram index): look-alike folding (0/O, 1/l/I/|, 5/S/$, 8/B, m/rn, w/vv, d/cl) — allowed 1 misread in 4-7 char words, 2 in 8+, verified against actual OCR text
- **Language support**: Devanagari optional (Hindi/Marathi/Nepali); other scripts unsupported
- **Rotation**: horizontal lines + vertical columns only

### Indexing & Storage
- **SQLite + FTS5** (trigram tokenizer)
- **Inotify** for folder watching (idle priority)
- **Per-line text + bounding boxes** in separate table
- **Screenshot grouping**: burst detection (shared sidebar = same app, different content kept apart); grouped at query time via `burst` column; perceptual hash on thumbnails (~2.4 ms each)
- **Lazy highlighting**: matched lines fetched only for visible thumbnails

### Search Features
- **Partial matching**: any substring (`invoi` → `invoice`)
- **All words must appear** (any order, any line): `invoice march`
- **Case-insensitive**
- **Special chars treated literally**: `c++`, `NOT`, unbalanced quotes
- **Short words (1-2 chars)**: supported via scanning other terms' results
- **Filters**: `otp in:discord date:week`
- **Drag-box copy**: select region on open screenshot → copy only lines inside

### UI & UX
- **GPUI framework** (Zed's UI framework) — 144 fps with GPU, software rendering fallback
- **Global shortcut**: configurable per DE (GNOME/KDE/sway/i3/Hyprland/niri)
- **Summon time**: ~120 ms
- **Search latency**: 1-10 ms/keystroke (5,000+ screenshots)
- **Memory idle**: 37 MB
- **Disk**: ~28 MB per 1,000 screenshots
- **Keyboard shortcuts** (search grid / open screenshot):
  - Type / Arrow keys / Enter / Ctrl+C (copy text/selection) / Ctrl+Shift+C (copy image) / Ctrl+O (open in viewer) / Ctrl+Shift+O (show in folder) / Ctrl+, (settings) / Ctrl+E (show folded similar) / Ctrl+Shift+A + Ctrl+Delete (mark all → trash) / Ctrl+Z (undo trash)
- **On open screenshot**: drag box to copy selected lines only

### CLI

| Command | Description |
|---------|-------------|
| `gyotaku search <words>` | matching paths + matched lines; filters: `in:"my shots"`, `-n/--limit` |
| `gyotaku stats` | file locations + indexed count |
| `gyotaku ocr ` | read one image; `--boxes` = bounding boxes + confidence |
| `gyotaku index [folders]` | index then exit |
| `gyotaku watch [folders]` | index + monitor |

### Architecture
- **Rust crate structure**: `crates/app` (GPUI window), `crates/ocr` (PaddleOCR pipeline), `crates/indexer` (SQLite + FTS5 + grouping), `crates/cli`
- **systemd user service** for background watching (`gyotaku-watch`)
- **Model downloads** at runtime (PaddleOCR + ONNX Runtime), SHA-256 verified

### Performance

| Metric | Value |
|--------|-------|
| Search latency (5K+) | 1-10 ms/keystroke |
| Screenshot → searchable | 0.77 s |
| Window summon | ~120 ms |
| Frame rate (GPU) | 144 fps |
| Memory idle | 37 MB |
| Disk/1K screenshots | ~28 MB |

---

## 3. Kensaku (yjid/kensaku)

**Platform**: Windows, macOS, Linux (Tauri 2 + React)  
**License**: MIT  
**Core Philosophy**: "Search inside documents, code, and even screenshots — instantly and locally. Free, open-source file launcher with OCR, semantic search, and MCP agent access."

### OCR & Text Extraction
- **Three engines** (user-selectable):
  - **PP-OCRv6 tiny** (default, `accurate-ocr` feature): ~6.1 MB pack (det 1.7 MB, rec 4.3 MB, dict 27 KB), bundled ONNX Runtime 1.31, in-process
  - **Indra** (`indra`): ~27 MB (8 models), deskew, orientation, multi-script routing (Latin/CJK/RTL/World)
  - **Tesseract** (`tesseract`): system binary + tessdata; fallback for Intel Macs / `--no-default-features`
- **Scanned PDFs**: OCR'd page-by-page (PP-OCR up to 20 pages, Tesseract up to 6); JPEG/Flate/1-bit scans supported; JPEG2000/CCITT/JBIG2/exotic color spaces rejected
- **Images >50 MP rejected**; small PDF images skipped as likely icons
- **Tesseract languages** configurable in Settings; `eng.traineddata` (~4 MB) downloadable in setup
- **Perceptual near-duplicate grouping** (screenshot bursts: compare OCR line overlap so shared sidebar doesn't merge distinct pages)

### Search & Retrieval
- **Four retrieval paths** (reciprocal rank fusion):
  1. **Exact lexical** (Tantivy, custom tokenizer: unigram+bigram for CJK)
  2. **Fuzzy/Typo-tolerant** (Levenshtein on Tantivy)
  3. **Semantic/meaning** (static embedding table ~7.3 MiB i8, no GPU/ONNX at query time; `potion-base-8M` style)
  4. **Natural-language intent** (local compiler: "screenshots from last week" → `type:image modified:<7d` as removable chips)
- **Filters**: `type:pdf`, `modified:<7d`, `size:>10m`, directory scopes (`@`), command menu (`/`)
- **CJK tokenization**: custom unigram+bigram (Hanzi/Bopomofo, Kanji/Kana, Hangul) + mixed-script boundaries
- **Content depth presets**: quick/balanced/deep (up to 100 MB/file, 4 MB text, 48 semantic chunks)

### Indexing & Storage
- **SQLite WAL** (metadata, config) + **Tantivy** (full-text index) + **in-memory arena** (filename search)
- **Incremental indexing**: `jwalk` walker, honors `.gitignore`/`.cursorignore`, skips hidden, default-deny sensitive paths/credential extensions
- **Cloud placeholders** (OneDrive/iCloud): indexed by name only, no hydration
- **Per-file limits**: 100 MB, 4 MB text, 48 semantic chunks (default balanced)
- **Extraction timeout**: 45 s for dense images/scanned PDFs; retries ×3, resets on file/OCR change
- **Index location**: `~/.config/kensaku/` (Linux), `~/Library/Application Support/kensaku/` (macOS), `%APPDATA%\kensaku\` (Windows)

### AI Agent Access (MCP)
- **Read-only MCP tools**: agents search index locally, no cloud
- **Bounded results**: controlled context window
- **No write ops** unless `reindex` explicitly enabled

### UI & UX
- **Two window modes**: tray launcher (global summon keystroke) or desktop app; closing keeps index warm
- **Grid/list results**, infinite scroll, 240px thumbnails, hover details, right-click actions
- **Sort**: Best match, Newest, Oldest, Largest, Name
- **Recent files** on home screen (ranked by actual opens, persisted)
- **Interface languages**: English, Simplified Chinese, Russian (auto-detected)
- **Global shortcut**: recorded via key-combo capture (Esc cancels)

### Architecture
- **Rust crate** (indexer, query pipeline, extractors) + **React frontend** (Tauri 2)
- **Bundled ONNX Runtime 1.31** for OCR (Windows, Apple Silicon, Linux x64)
- **No native macOS/Windows OCR** (PP-OCRv6/Indra/Tesseract only)
- **No ANN index** (exact scan faster at desktop scale)
- **No visual search in 1.0 path** (Beta tab downloads CLIP but encoder disabled)

---

## 4. eSearch (xushengfeng/eSearch)

**Platform**: Windows, macOS, Linux (Electron + Vue/React)  
**License**: GPL-3.0  
**Core Philosophy**: "Screenshot + OCR + Search + Translate + Pin + Screen Translate + Image Search + Scrolling Screenshot + Screen Recorder" — cross-platform 截屏工具.

### Screenshot & Capture
- **Region select**: crop, color picker, freehand brush, geometry, mosaic, blur
- **Arithmetic expressions** for selection adjustment (e.g., `100+50`)
- **Auto-action on capture**: configurable (OCR, translate, pin, etc.)
- **Scrolling screenshot**: horizontal, vertical, any direction stitching
- **Screen recording**: custom size, camera, cursor/keystroke indicators, virtual background
- **Super recording**: auto-zoom to mouse, frame-level edit, accelerate/delete
- **Screen overlay (pin)**: scroll zoom, opacity, auto-reposition, mouse transparency, CSS filters/transforms

### OCR & Text Extraction
- **Offline OCR**: `eSearch-OCR` (PaddleOCR v4/v5/v6 → ONNX, ONNX Runtime Web/WASM)
  - Models: v6 tiny/small/medium; v5 mobile/server; v4 high-precision; Chinese traditional, English, Korean, Japanese, Telugu, Kannada, Tamil, Latin, Arabic, Slavic, Sanskrit (downloadable in settings)
  - **Paragraph recognition** (column detection + punctuation-based segmentation)
  - **Vertical text** + rotated image recognition
  - **Layout analysis**: column merging (y-coordinate proximity), gutter detection, paragraph segmentation (blank line frequency derivative)
  - **AI backends**: CPU / WebGPU / CUDA (Linux) / CoreML (macOS) / DirectML (Windows)
- **Online OCR**: Baidu, Youdao, custom multimodal LLM APIs
- **Proofreading**: bidirectional sync (image selection ↔ editor selection), Chrome spell-check, AI spell-check (configurable), diff algorithm preserves sync after edits
- **Auto-remove line breaks**: punctuation-aware, Latin adds space
- **QR code recognition**

### Search & Translation
- **Main page editor**: search/translate full text or selection
- **Search window**: embedded browser (tabbed, scrollable tabs, middle-click close) or system browser
- **Translation engines**: Google, DeepL, Baidu, custom AI (ChatGPT, local), multi-engine simultaneous with best-result selection
- **Save to Anki/local files**
- **Screen translation**: overlay window replacing image text with translation; timed translation for video/games

### Image Search
- **Engines**: Google, Baidu, Yandex
- **Custom multimodal LLM** interfaces for image chat

### UI & UX
- **Tray app**: Alt+C (configurable) opens capture
- **Multiple windows**: capture, main editor, recorder, overlay, screen translate, advanced edit, settings
- **Portable mode**: config in `./config` (relative path), one-click toggle in settings
- **CLI**: `e-search --save --path /dir --clipboard -n 3 --dt 500`, `--ocr --engine`, `--img`, `--ding`, `--text`
- **Internationalization**: 10+ languages (zh-CN, zh-TW, Esperanto, Spanish, Arabic, English, French, Russian)
- **Developer mode**: console, hidden features, beta flags

### Architecture
- **Electron** (v15+), pnpm workspace, Vite, Biome
- **eSearch-OCR** separate npm package (10 KB gz + ONNX, supports browser/Node/Electron)
- **ONNX Runtime backends**: WebGPU, CUDA, CoreML, DirectML, CPU
- **Large bundle**: ONNX runtime + offline OCR models + recording models + object removal models

---

## 5. macos-visual-search (AmandaClarke61/macos-visual-search)

**Platform**: macOS only (Apple Silicon recommended)  
**License**: MIT  
**Core Philosophy**: "Search your local Mac images by natural language — all offline."

### OCR & Text Extraction
- **Apple Vision** (native, via pyobjc) — English + Chinese
- **SigLIP 2** (Google 2025, 768-dim, multilingual) for semantic visual search
- **MPS-accelerated** (Apple Silicon GPU)

### Indexing & Storage
- **LanceDB** (columnar vector store, local files)
- **Roots**: default `$HOME`, repeatable `--root /path`
- **Smart filtering**: skips `.app` bundles, Photos derivatives, `Library/`, caches
- **Incremental**: re-encodes only new/changed files

### Search
- **Natural language**: "a red bicycle on cobblestone", "that screenshot about immich", "日落"
- **Combined search**: image content (SigLIP 2) + OCR text (Apple Vision) searched together
- **CLI**: `visual-search search "query" [--limit N]`
- **Web UI** (FastAPI + vanilla HTML/CSS/JS): darkroom contact sheet, lightbox preview, "Reveal in Finder"
- **Commands**: `scan` (dry-run), `index [--batch-size]`, `ocr`, `prune`, `serve [--port 8765]`

### Requirements
- macOS (Apple Silicon recommended)
- Python 3.11+, `uv` package manager
- ~1.5 GB disk (model + index for 10K images)

---

## 6. ocr-image-search (brayvid/ocr-image-search)

**Platform**: Cross-platform (Python Flask)  
**License**: MIT  
**Core Philosophy**: "Locally search for OCR text in a folder of images + Knowledge Graph."

### OCR & Text Extraction
- **Tesseract** engine
- **Entity extraction**: PERSON, ORG, LOCATION, DATE, EMAIL, URL, MONEY, CONCEPT from raw OCR text (no cloud/GPU)
- **Smart content headings**: labels screenshots by headline content vs generic filenames

### Knowledge Graph
- **Interactive graph** (`/graph`): vis-network (ForceAtlas2 + anti-overlap)
- **Nodes**: entities (people, orgs, locations, concepts, dates, emails) + images
- **Edges**: co-occurrence in same image
- **Exploration**: filter by connection strength, adjust cluster spacing, search entities, double-click → jump to images

### Search
- **Text search**: broad substring or exact whole-word
- **Entity filter**: filter by specific entity types
- **Sort**: creation date (newest/oldest)
- **Frequent term analysis**: top terms/entities by unique image count

### UI
- **Lightbox viewer**: fullscreen, keyboard nav (arrows, Escape)
- **Copy**: full extracted text or absolute file path
- **100% local**: SQLite storage, no cloud

---

## 7. SnapSearch (nascenture-official/SnapSearch)

**Platform**: Cross-platform (Python FastAPI)  
**License**: MIT  
**Core Philosophy**: "AI-powered image & screenshot search engine. Describe what you remember in plain English."

### Multi-Index Hybrid Search
- **Three FAISS indices** (L2-normalized, IndexFlatIP) + SQLite metadata:
  1. **OCR text embeddings**: EasyOCR → MiniLM all-MiniLM-L6-v2 (384-dim)
  2. **Caption embeddings**: GPT-4o-mini vision caption → MiniLM (384-dim)
  3. **Visual embeddings**: CLIP ViT-B/32 (512-dim) on raw pixels
- **Fusion at query time**: query encoded by both text + CLIP; weights configurable (`text_weight` 0.55 default; OCR 36.4%, Caption 63.6% of text weight)

### OCR & Captioning
- **EasyOCR** for embedded text
- **GPT-4o-mini** captions every image (requires `OPENAI_API_KEY`)
- **Natural language search**: "error message in VS Code", "blue chart from sales report"

### Configuration

| Parameter | Default | Effect |
|-----------|---------|--------|
| `top_k` | 9 | Results returned (1-50) |
| `text_weight` | 0.55 | Combined text weight; CLIP = 1 - text_weight |
| `force_reindex` | false | Clear all data, reprocess |

---

## 8. FrameScout (bobgsning/FrameScout)

**Platform**: Desktop (multi-platform implied)  
**License**: Apache-2.0  
**Core Philosophy**: "Fully-offline, privacy-first, multi-modal desktop search for local images and videos."

### Features (v3.2.0)
- **Core search**: text + image + OCR + notes
- **SigLIP 2** migration (768D embeddings, ONNX Runtime)
- **Normalized hybrid scoring** (semantic not drowned by filename)
- **Visual clustering**: medoid representative, sampled for large libraries
- **Smart folders**: persistent, renamable, real counts, delete confirmation (single-query scope)
- **Show All mode**: flat listing without pagination
- **Index-time sorting**: new files first
- **RwLock optimization**: non-blocking search during scan
- **Query preprocessing**: trim + NFKC + tokenization + negative terms
- **Scene-detection video frame extraction** + adjacent-frame dedup
- **FTS5 trigram** fault-tolerant text search (text entries only)
- **Lightbox preview**: zoom/rotate/fullscreen/OCR hit red-boxes
- **Right-click**: open / reveal in explorer / copy path
- **Drag-and-drop image-to-search**

### Models
- SigLIP 2 + RapidOCR + BGE-M3 (load at startup)

---

## 9. Commercial / Built-in Alternatives (Reference)

| Product | Platform | OCR | Visual Search | Cross-Device | Privacy | Notable Limits |
|---------|----------|-----|---------------|--------------|---------|----------------|
| **Google Photos** | Mobile, Web | Cloud (Vision) | Yes (CLIP-like) | Yes (cloud) | Cloud upload required | No local folder indexing; PC folders limited |
| **Apple Live Text / Photos** | iOS, iPadOS, macOS | On-device (Vision) | Limited | Apple ecosystem only | On-device | No Windows/Android; no cross-platform sync |
| **Microsoft Recall** | Windows (Copilot+ PCs) | On-device + cloud snapshots | Timeline-based | Windows only | Cloud snapshots | Hardware reqs; wider scope (app activity, browser) |
| **Google Lens** | Android, iOS, Chrome | Cloud | Yes | No persistent library | Cloud | Single-image; no gallery index |
| **CamScanner / Adobe Scan** | Mobile | Cloud | No | Cloud sync | Cloud | Document-optimized; watermarks/limits on free |
| **ABBYY FineReader** | Desktop | On-device (pro) | No | No | Local | Expensive; document workflow; overkill for photos |
| **TextSniper / OwlOCR** | macOS | On-device | No | No | Local | Clipboard-only; no library/search |
| **Raycast OCR** | macOS | On-device | No | No | Local | Extensible; macOS only |

---

## Feature Matrix Summary

| Feature | Glimpse | gyotaku | Kensaku | eSearch | macos-vs | ocr-img-srch | SnapSearch | FrameScout |
|---------|---------|---------|---------|---------|----------|--------------|------------|------------|
| **Platforms** | Win | Lin/Win/Mac | Win/Mac/Lin | Win/Mac/Lin | macOS | Cross (Py) | Cross (Py) | Desktop |
| **License** | MIT | GPL-3 | MIT | GPL-3 | MIT | MIT | MIT | Apache-2 |
| **Local-only** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ⚠️ (GPT-4o-mini) | ✅ |
| **OCR Engine** | Win.Media.Ocr | PaddleOCR v6 | PP-OCRv6/Indra/Tess | PaddleOCR v4-6 | Apple Vision | Tesseract | EasyOCR | RapidOCR |
| **Visual Search** | CLIP ViT-B/16 | ❌ | ❌ (Beta only) | ❌ | SigLIP 2 | ❌ | CLIP ViT-B/32 | SigLIP 2 |
| **Semantic/Meaning** | EmbeddingGemma 2 | ❌ | Static embedding (7.3 MiB) | ❌ | SigLIP 2 | ❌ | GPT-4o-mini captions | BGE-M3 |
| **FTS5 Trigram** | ✅ | ✅ | Tantivy (custom) | ❌ | LanceDB | SQLite | FAISS | FTS5 |
| **Incremental Index** | ✅ | ✅ (inotify) | ✅ (jwalk) | ✅ | ✅ | Folder sync | ✅ | ✅ |
| **Screenshot Burst Grouping** | ❌ | ✅ (perceptual + OCR overlap) | ✅ (pHash + OCR overlap) | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Near-match Folding** | ✅ (0/O,1/l,etc) | ✅ (same set) | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Global Hotkey** | Win+Alt+S | Config/DE | Configurable | Alt+C | ❌ | ❌ | ❌ | ❌ |
| **Tray/Background** | ✅ (pipe server) | ✅ (systemd) | ✅ (two modes) | ✅ | ❌ | ❌ | ❌ | ✅ |
| **PowerToys/Cmd Palette** | ✅ (MSIX COM) | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| **MCP Agent Access** | ❌ | ❌ | ✅ (read-only) | ❌ | ❌ | ❌ | ❌ | ❌ |
| **PDF OCR** | ❌ | ❌ | ✅ (scanned, page-by-page) | ❌ | ❌ | ❌ | ❌ | ❌ |
| **Video Support** | ❌ | ❌ | ❌ | Screen recording | ❌ | ❌ | ❌ | ✅ (scene detection) |
| **Translation** | ❌ | ❌ | ❌ | ✅ (multi-engine) | ❌ | ❌ | ❌ | ❌ |
| **Screen Translation** | ❌ | ❌ | ❌ | ✅ (overlay, timed) | ❌ | ❌ | ❌ | ❌ |
| **Knowledge Graph** | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ (vis-network) | ❌ | ❌ |
| **CLI** | `glimpse-cli` | `gyotaku` CLI | ❌ | `e-search` CLI | `visual-search` | ❌ | ❌ | ❌ |

---

## Notable Implementation Differences

| Feature | Glimpse | gyotaku | Kensaku | eSearch |
|---------|---------|---------|---------|---------|
| **Trigram FTS5** | SQLite FTS5 + SIMD vectors in-memory | SQLite FTS5 (rusqlite) + second near-match index | Tantivy (custom tokenizer) | Not used (elastic-like) |
| **Near-match handling** | Folding in reciprocal rank fusion | Separate trigram index; verified against OCR text | Not implemented | Not implemented |
| **Screenshot grouping** | Not mentioned | Perceptual hash + OCR line overlap (burst column) | pHash + OCR line overlap (sidebar-aware) | Not mentioned |
| **Visual search model** | CLIP ViT-B/16 (DirectML) | None | Beta only (CLIP pack downloaded, encoder disabled) | None |
| **Semantic search** | EmbeddingGemma 2 (int8 ONNX, CPU) | None | Static embedding table (7.3 MiB i8, no GPU) | None |
| **OCR parallelism** | Multiple workers (~64 img/s) | ONNX Runtime batching | Single-threaded per file (configurable threads) | WebGPU/CUDA/CoreML/DirectML backends |
| **Model distribution** | One-time download (~392 MB CLIP, 330 MB Gemma) | Runtime download (SHA-256 pinned) | Bundled ONNX Runtime + model packs (PP-OCR 6 MB, Indra 27 MB) | ONNX models in releases; v6 small default |
| **Cross-device sync** | Not implemented | Not implemented | Not implemented (deliberate non-goal) | Portable config only |
| **MCP / Agent API** | Named pipe (PowerToys only) | None | Read-only MCP tools (bounded) | None |

---

## Gaps / Opportunities for PhotoText Search

Based on the above, underserved areas:

1. **True cross-platform (Win/Mac/Lin + iOS/Android)** — only Kensaku + eSearch do desktop cross-platform; none do mobile
2. **Hybrid OCR (OS-native + PaddleOCR fallback)** — Glimpse uses only Windows OCR; gyotaku/Kensaku/eSearch use only PaddleOCR/Tesseract
3. **Encrypted index sync (optional, user-controlled)** — no project implements this; all are strictly local
4. **Freemium with cloud OCR fallback** — SnapSearch uses GPT-4o-mini but requires API key; no tiered local→cloud
5. **Screenshot-burst grouping + near-match folding combined** — gyotaku + Glimpse have pieces; none combine both
6. **PowerToys/Raycast/Alfred/Spotlight integration** — only Glimpse has PowerToys; no Alfred/Spotlight/Raycast plugins
7. **Natural-language date/folder filters** — Kensaku has intent compiler; others use explicit syntax
8. **Video frame extraction + OCR** — only FrameScout; others images-only
9. **Highlighted match overlay on original image** — Glimpse outlines; gyotaku drag-box; others text-only
10. **Perceptual dedup across devices** — none (no cross-device sync exists)

These gaps map to the PhotoText Search differentiation described in [`design-plan.md`](./design-plan.md) (cross-platform desktop + mobile, privacy-first sync, highlighted snippets).

---

## Sources

- Glimpse: https://github.com/cgranier/glimpse, https://cgranier.com/projects/glimpse
- gyotaku: https://github.com/xevrion/gyotaku, docs/architecture.md, docs/usage.md
- Kensaku: https://github.com/yjid/kensaku, docs/ARCHITECTURE.md, docs/FAQ.md, docs/USAGE.md, docs/INSTALL.md
- eSearch: https://github.com/xushengfeng/eSearch, README_en.md, docs/use/*.md, docs/develop/ocr.md
- macos-visual-search: https://github.com/AmandaClarke61/macos-visual-search
- ocr-image-search: https://github.com/brayvid/ocr-image-search
- SnapSearch: https://github.com/nascenture-official/SnapSearch
- FrameScout: https://github.com/bobgsning/FrameScout
