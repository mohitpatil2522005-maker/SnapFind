---
title: PhotoText Search — Design Plan
description: Product definition, MVP scope, technical architecture, data model, search logic, quality targets, and business model for PhotoText Search / SnapFind.
status: historical-reference
last_updated: 2026-11-27
tags: [design, product, mvp, architecture, data-model, business-model]
---

# PhotoText Search — Design Plan

> **Historical product/design proposal.** Its week-based scope, cross-device positioning and implementation snapshots predate the current source. Use [`plan.md`](./plan.md) for current implemented/deferred status; optional Jina and Supabase gallery features are remote paths, not offline sync.

## Table of contents

- [Product Definition](#product-definition)
- [Target Users (Priority Order)](#target-users-priority-order)
- [Problem Statement](#problem-statement)
- [MVP Scope (12 Weeks)](#mvp-scope-12-weeks)
- [Technical Architecture](#technical-architecture)
- [Data Model (SQLite)](#data-model-sqlite)
- [Search Logic](#search-logic)
- [Quality Targets (Measurable)](#quality-targets-measurable)
- [Business Model](#business-model)
- [Validation Gates (Must Pass Before Next Phase)](#validation-gates-must-pass-before-next-phase)
- [Risks & Mitigations](#risks--mitigations)
- [File Structure (Tauri 2.0)](#file-structure-tauri-20)
- [Success Metrics (MVP Launch)](#success-metrics-mvp-launch)
- [Name Ideas (from Research)](#name-ideas-from-research)
- [Related Documents](#related-documents)

---

## Product Definition

**Name**: PhotoText Search (aka SnapFind)

**Long-term vision**: A private memory search engine for text and moments found inside your images. Cross-device sync is deferred; the current product is desktop-first.

**Core promise**: You remember text, a number, or a thing — not the filename or date. The app finds the original image instantly.

**Example queries**:

- "₹1499 receipt January"
- "password wifi guest"
- "railway ticket Pune"
- "meeting agenda action items"
- "Amazon order ID"
- "blue building with café sign"

---

## Target Users (Priority Order)

1. **Screenshot-heavy users** — developers, designers, support folks with 10K+ screenshots
2. **Privacy-conscious self-hosters** — won't upload images to Google/Apple cloud
3. **Freelancers/creators** — invoices, client briefs, reference images across devices
4. **Students/researchers** — notes, slides, handwritten material, book photos
5. **General users** — family photos, utility bills, old memories

**Not targeting**: Casual users who only need occasional OCR (Google Photos/Apple Live Text already serve them).

---

## Problem Statement

Existing tools fail at **searchable library + cross-device + privacy** simultaneously:

| Tool                   | Library Search    | Cross-Device    | Privacy            | Desktop + Mobile |
| ---------------------- | ----------------- | --------------- | ------------------ | ---------------- |
| Google Photos          | ✅                | ✅              | ❌ Cloud           | Mobile + Web     |
| Apple Live Text        | ✅                | ✅ (Apple only) | ✅ On-device       | Apple only       |
| Microsoft Recall       | ✅                | ❌ Windows only | ❌ Cloud snapshots | Windows only     |
| Google Lens            | ❌ Single image   | ❌              | ❌ Cloud           | Mobile + Chrome  |
| CamScanner/Adobe       | ❌ Document-only  | ✅              | ❌ Cloud           | Mobile only      |
| TextSniper/OwlOCR      | ❌ Clipboard only | ❌              | ✅                 | Mac only         |
| Glimpse/Kensaku/DocDex | ✅                | ❌              | ✅                 | Desktop only     |

**Gap**: No product offers local-first indexing across Windows/macOS/Linux + iOS/Android with text+date+folder search, highlighted results, and original image restore — all offline.

### Closest Competitors (Local-First Desktop Apps)

| Tool         | Source                        | Features                                        |
| ------------ | ----------------------------- | ----------------------------------------------- |
| **Glimpse**  | GitHub: cgranier/glimpse      | Local indexing, offline OCR, screenshots/search |
| **Kensaku**  | everydev.ai/tools/kensaku     | Text + date + visual search                     |
| **DocDex**   | GitHub: gpt151/docdex         | Windows/Linux/macOS support                     |
| **SeekShot** | Microsoft Store: 9ngxr2k2gh8g | Local indexing, offline OCR                     |

These are desired search examples, not measured acceptance results. Current differentiators include local library indexing and highlighted text; mobile and sync are deferred, and optional Jina/gallery features are remote.

---

## MVP Scope (12 Weeks)

### Phase 1: Desktop MVP (Weeks 1–4)

- Folder selection (drag-drop, recursive watch)
- Formats: JPG, PNG, HEIC, WEBP, PDF pages
- On-device OCR: Windows OCR / macOS Vision / Tesseract (Linux)
- SQLite + FTS5 index (local-only)
- Search box with debounced results
- Result cards: thumbnail, highlighted snippet, date, folder
- Filters: date range, folder, OCR confidence
- Open original image in default viewer
- Copy extracted text
- Duplicate detection (SHA256)
- Incremental indexing (pause/resume, battery-aware)

> Implementation status: use the current source-backed inventory in [`plan.md`](./plan.md); this historical week-based plan is not status authority. Mobile remains deferred.

### Phase 2: Mobile MVP (Weeks 5–6)

- Camera roll / selected albums permission
- Screenshots album priority
- ML Kit (Android) / Vision Framework (iOS) OCR
- Same search UI, same filters
- Local processing only
- Share result (image + text)

> Mobile (iOS/Android) is **deferred**; not implemented.

### Phase 3: Sync & Polish (Weeks 7–10)

- Optional encrypted index sync (not original images)
- Manual device linking via QR/code
- 1K–10K image load testing
- Crash/memory profiling
- Beta: 20 users, 500–50K images each

> Device sync and SQLCipher encryption are **deferred**. Supabase gallery sharing exists separately and does not sync the local index.

### Phase 4: Launch Prep (Weeks 11–12)

- Paid beta with Stripe
- Onboarding flow
- Landing page
- Waitlist → public release

> Billing/Stripe/entitlements are **deferred** per AGENTS.md boundary.

---

## Technical Architecture

### Desktop

| Layer            | Choice                                   | Rationale                                                            |
| ---------------- | ---------------------------------------- | -------------------------------------------------------------------- |
| Framework        | **Tauri 2.0**                            | 600KB–10MB bundle, system WebView, Rust backend, iOS/Android support |
| UI               | React 19 + TypeScript + Tailwind + Radix | Familiar, accessible, small                                          |
| State            | Legend-State                             | Local-first reactive, Supabase sync built-in                         |
| DB               | SQLite (native via rusqlite)             | Zero-dep, FTS5, works offline                                        |
| OCR              | tauri-plugin-device-ai-apis              | Apple Vision, ML Kit, Windows OCR via single API                     |
| Image processing | Rust `image` crate                       | Thumbnails, EXIF, rotation correction                                |

### Mobile

| Platform | OCR                        | Background       |
| -------- | -------------------------- | ---------------- |
| Android  | ML Kit Text Recognition    | WorkManager      |
| iOS      | Vision Framework + Core ML | BGProcessingTask |

> Mobile is **deferred**; the shipping build is desktop-only (Windows/macOS/Linux).

### Sync (Post-MVP)

- PowerSync + Supabase (PostgreSQL source of truth)
- Bucket per user_id
- Sync index + thumbnails only — never original images
- Last-write-wins conflict resolution
- Optional cloud backup (user-controlled)

> Device sync is **deferred**: a `supabase/` directory now supports photo-gallery sharing, but no PowerSync client, local-library sync commands or local-image `user_id` column exists.

---

## Data Model (SQLite)

```sql
-- Images table
CREATE TABLE images (
  id TEXT PRIMARY KEY,           -- UUID
  file_hash TEXT NOT NULL,       -- SHA256 for dedup
  file_path TEXT NOT NULL,       -- Local absolute path
  thumbnail_path TEXT,           -- 256px max
  width INTEGER, height INTEGER,
  mime_type TEXT,
  created_at INTEGER,            -- Unix ms (file creation)
  modified_at INTEGER,           -- Unix ms (file modified)
  imported_at INTEGER DEFAULT (strftime('%s','now')*1000),
  source TEXT,                   -- 'camera', 'import', 'screenshot', 'share'
  folder TEXT,                   -- Relative folder for filtering
  device_id TEXT,                -- For cross-device dedup
  metadata TEXT                  -- JSON: EXIF, GPS, etc.
);
CREATE UNIQUE INDEX idx_dedup ON images(file_hash, device_id);

-- OCR results (one per image)
CREATE TABLE ocr_results (
  image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,
  engine TEXT NOT NULL,          -- 'windows_ocr', 'apple_vision', 'ml_kit', 'tesseract'
  full_text TEXT NOT NULL,
  blocks TEXT NOT NULL,          -- JSON: [{text, bbox, confidence, language}]
  languages TEXT,                -- JSON array
  processed_at INTEGER DEFAULT (strftime('%s','now')*1000),
  processing_time_ms INTEGER,
  confidence_avg REAL
);

-- FTS5 search index
CREATE VIRTUAL TABLE image_search USING fts5(
  image_id UNINDEXED,
  full_text,
  content='ocr_results',
  content_rowid='rowid'
);

-- Triggers to keep FTS5 in sync
CREATE TRIGGER ocr_ai AFTER INSERT ON ocr_results BEGIN
  INSERT INTO image_search(rowid, image_id, full_text) VALUES (new.rowid, new.image_id, new.full_text);
END;
CREATE TRIGGER ocr_ad AFTER DELETE ON ocr_results BEGIN
  DELETE FROM image_search WHERE image_id = old.image_id;
END;
CREATE TRIGGER ocr_au AFTER UPDATE ON ocr_results BEGIN
  UPDATE image_search SET full_text = new.full_text WHERE image_id = new.image_id;
END;
```

> Runtime schema is migrations 001–010 (`CURRENT_VERSION = 10`); see [`database.md`](./database.md) and source. [`database-plan.md`](./database-plan.md) is a historical v3 design baseline. Several settings/tags/collections have since been implemented; confirm each against current code.

---

## Search Logic

1. Normalize query (trim, lowercase, split tokens)
2. Exact phrase match in FTS5 → score +50
3. Token match (all tokens present) → score +30
4. Partial token match → score +10
5. Date filter boost → +20 if within range
6. Folder filter boost → +15 if in folder
7. Screenshot folder boost → +15
8. Recent image boost → +10 (last 30 days)
9. OCR confidence bonus → +5 per 0.1 avg confidence
10. Duplicate penalty → -100 (hide dupes, show best)
11. Sort by score DESC, then created_at DESC
12. Return top 50 with highlighted snippets

> The shipped contract (ranking, filters, cursor pagination, `<mark>` snippets) is implemented; see [`search-subsystem.md`](./search-subsystem.md).

---

## Quality Targets (Measurable)

| Metric                        | Target                    | Test Method                                    | Status                                                                                                |
| ----------------------------- | ------------------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| English printed text accuracy | ≥95%                      | 100 screenshots + 100 receipts                 | Not measured                                                                                          |
| Screenshot OCR accuracy       | ≥98%                      | 200 synthetic screenshots                      | Not measured                                                                                          |
| Search latency (10K images)   | <100ms p95                | Automated benchmark                            | Not measured                                                                                          |
| 10K images indexing time      | <2 hours                  | Cold start on M1/ryzen                         | Not measured                                                                                          |
| Top-5 recall                  | ≥85%                      | Labeled test set                               | Not measured                                                                                          |
| Hindi printed text            | ≥90%                      | 100 mixed Hindi/English images                 | Not measured                                                                                          |
| Duplicate merge rate          | 100%                      | SHA256 collision test                          | Implemented (dedup)                                                                                   |
| Zero image uploads            | Not a universal guarantee | Verify each enabled network feature separately | Local indexing/OCR stays local; optional Jina and gallery sharing send user-selected content remotely |

---

## Business Model

| Tier              | Price                                                   | Limits                                                                                                                                                    |
| ----------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Free**          | ₹0                                                      | 1,000 images, 1 device, English OCR, basic date/folder filters, recent 30 days indexing                                                                   |
| **Personal Plus** | ₹299/mo or ₹2,499/yr (lifetime: ₹1,500–₹2,500 optional) | Unlimited images, mobile+desktop sync, Hindi+English+5 languages, full date ranges, exact highlighting, handwriting, smart collections, auto index backup |
| **Professional**  | ₹899/mo                                                 | Team search, shared folders, audit log, document categories, invoice/receipt extraction, export, API                                                      |

**Note**: Lifetime plan optional at launch — indexing/AI costs are recurring. Test as experiment only.

> Billing/Stripe/entitlements are **deferred** per AGENTS.md boundary.

---

## Validation Gates (Must Pass Before Next Phase)

| Gate                                  | Criteria                                                                               |
| ------------------------------------- | -------------------------------------------------------------------------------------- |
| **Week 1: 15 Interviews**             | ≥10 users describe a specific past image search failure; ≥8 willing to test 100 images |
| **Week 2: 20 Closed Beta**            | 7-day retention ≥40%; successful search rate ≥80%; ≥5 users ask "how do I pay?"        |
| **Week 4: Desktop Alpha**             | 5 users index 1K+ images; ≥3 searches/day avg; <5% crash rate                          |
| **Week 7: 20 Closed Beta (Extended)** | Same as Week 2 + 30-day retention ≥25%                                                 |
| **Week 10: Paid Beta**                | 10% free→paid conversion; NPS ≥40; <2% refund rate                                     |

### Interview Script (Week 1)

- "Sabse purani image search kab mushkil hui?"
- "Text yaad hai ya date?"
- "Kitni images ke liye index karenge?"
- "Built-in search already use ki?"
- "Existing solution kyun enough nahi?"
- "Privacy ke liye kya maanenge?"
- "Kitni fee denge?"

**Good signals**: Actual problem faced multiple times + immediate example + willing for 100-image trial + returns in 7 days.
**Bad signals**: "Nice app hai" / "Demo pasand hai" / no repeated use / "Google Photos already enough."

### Beta Metrics (Week 2+)

- First useful search
- Searches per week
- Successful search rate (click result / search)
- Index setup completion
- Average result count
- 7-day / 30-day retention
- Uninstall reason
- Willingness to pay

---

## Risks & Mitigations

| Risk                                 | Likelihood     | Impact | Mitigation                                                                                  |
| ------------------------------------ | -------------- | ------ | ------------------------------------------------------------------------------------------- |
| Google/Apple "good enough"           | High           | High   | Focus on cross-device + folders outside camera roll + privacy + highlighted results         |
| Indexing too slow                    | Medium         | High   | Incremental, screenshots-first, pause/resume, native OCR, thumbnail-only UI during indexing |
| Search inaccurate                    | Medium         | High   | Confidence scoring, exact-match-first, manual correction, "did this help?" feedback loop    |
| Cloud sync expensive                 | Low (post-MVP) | Medium | Sync index only, manual linking, encrypted thumbnails, user controls bandwidth              |
| Tauri mobile unstable                | Medium         | High   | Prototype hello-world mobile in Week 0; fallback to Electron + Capacitor if needed          |
| Payment objection ("Photos does it") | High           | High   | Demo cross-device workflow, folder indexing, offline, highlighted text — not just OCR       |

---

## File Structure (Tauri 2.0)

```
SnapFind/
├── src/                          # Frontend (React + TypeScript)
│   ├── components/               # UI components (ui/, image-grid/, image-detail/, search/, settings/, onboarding/)
│   ├── hooks/                    # Custom hooks (use-images.ts, use-ocr.ts, use-search.ts, use-sync.ts)
│   ├── lib/                      # Core logic (db/, ocr/, sync/, utils/)
│   ├── state/                    # Legend-State stores (images.ts, ocr.ts, search.ts, sync.ts)
│   ├── tauri/                    # Tauri IPC wrappers (commands.ts, events.ts)
│   ├── styles/                   # Tailwind + global CSS
│   ├── App.tsx
│   └── main.tsx
├── src-tauri/                    # Backend (Rust)
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   ├── icons/
│   └── src/
│       ├── main.rs               # Entry point
│       ├── lib.rs                # Tauri plugin registration, command registry
│       ├── ocr/                  # OCR orchestration (orchestrator.rs, on_device.rs, cloud.rs)
│       ├── db/                   # SQLite schema, migrations, queries (models.rs, queries.rs, migrations/)
│       ├── commands/             # Tauri commands (images.rs, ocr.rs, search.rs, sync.rs, settings.rs, capture.rs)
│       └── utils/                # Hash, image processing, EXIF
├── supabase/                     # Supabase photo-gallery sharing schema/config (not device sync)
│   ├── migrations/               # PostgreSQL schema
│   └── functions/                # Edge Functions (ocr-proxy, stripe-webhook, pair-device)
├── docs/                         # Design, implementation, database, testing, deployment, security plans
├── package.json
├── tsconfig.json
├── tailwind.config.js
└── README.md
```

> The app code lives under `SnapFind/`; `supabase/` contains gallery-sharing assets. Device sync remains deferred.

---

## Success Metrics (MVP Launch)

| Metric                        | Target                      |
| ----------------------------- | --------------------------- |
| Activation (import ≥5 images) | 40% of signups              |
| 7-day retention               | 25%                         |
| Searches/user/day             | 3                           |
| Free→Paid conversion          | 5%                          |
| Crash-free sessions           | >99.5%                      |
| App size                      | <50MB desktop, <30MB mobile |
| Indexed images (beta total)   | 100,000+                    |

---

## Name Ideas (from Research)

- **LocalLens** — privacy-first positioning
- **FindSnap** — privacy-first positioning
- **SnapTrace** — privacy-first positioning
- SnapFind
- Recallix
- MemoryLens
- ImageText
- PicSeeker
- TextTrace
- ArchiveLens
- SnapRecall
- PixelSearch
- SearchShot

**Current working name**: PhotoText Search (aka SnapFind)

---

## Related Documents

| Topic                                  | File                                                   |
| -------------------------------------- | ------------------------------------------------------ |
| Week-by-week implementation            | [`./implementation-plan.md`](./implementation-plan.md) |
| Database schema & migrations           | [`./database-plan.md`](./database-plan.md)             |
| Database implementation reference      | [`./database.md`](./database.md)                       |
| Testing strategy                       | [`./testing-plan.md`](./testing-plan.md)               |
| Build & release pipelines              | [`./deployment-plan.md`](./deployment-plan.md)         |
| Threat model & compliance              | [`./security-plan.md`](./security-plan.md)             |
| Marketing copy                         | [`./ad-copy.md`](./ad-copy.md)                         |
| Research summary (idea-refine session) | [`./research-summary.md`](./research-summary.md)       |
| Architecture & data flow               | [`./architecture.md`](./architecture.md)               |
| OCR engines & benchmarks               | [`./ocr.md`](./ocr.md)                                 |
| Sync design                            | [`./sync.md`](./sync.md)                               |
| Search subsystem contract              | [`./search-subsystem.md`](./search-subsystem.md)       |
| Contributing                           | [`./contributing.md`](./contributing.md)               |
| Onboarding                             | [`./onboarding-plan.md`](./onboarding-plan.md)         |
| Accessibility                          | [`./accessibility-plan.md`](./accessibility-plan.md)   |
| Internationalization                   | [`./i18n-plan.md`](./i18n-plan.md)                     |
| Observability                          | [`./observability-plan.md`](./observability-plan.md)   |
| Support & FAQ                          | [`./support-plan.md`](./support-plan.md)               |
| Billing (design)                       | [`./billing-plan.md`](./billing-plan.md)               |
| Legal & compliance                     | [`./legal-plan.md`](./legal-plan.md)                   |
| Project index                          | [`./README.md`](./README.md)                           |
