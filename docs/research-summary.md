---
title: "Research Summary — Idea Refine Session"
description: "Output from the idea-refine session for PhotoText Search / SnapFind: product definition, market, MVP scope, architecture, and validation plan."
status: reference
last_updated: 2026-11-21
tags: [research, product, market]
---

# Research Summary — Idea Refine Session

## Table of contents

- [1. Product Definition](#1-product-definition)
- [2. Problem Statement](#2-problem-statement)
- [3. Competitive Landscape](#3-competitive-landscape-detailed)
- [4. Market Demand Analysis](#4-market-demand-analysis)
- [5. Business Model](#5-business-model-from-research)
- [6. MVP Scope](#6-mvp-scope-from-research)
- [7. Technical Architecture](#7-technical-architecture-from-research)
- [8. Indexing Business Logic](#8-indexing-business-logic-from-research)
- [9. Quality Targets](#9-quality-targets-measurable)
- [10. Validation Plan](#10-validation-plan-from-research)
- [11. 12-Week MVP Plan](#11-12-week-mvp-plan-from-research)
- [12. Risks & Mitigations](#12-risks--mitigations-from-research)
- [13. Name Ideas](#13-name-ideas)
- [14. Recommended Starting Direction](#14-recommended-starting-direction)
- [15. Final Decision Framework](#15-final-decision-framework)
- [Action Items from Session](#action-items-from-session)

## Session Output
This document captures the output from the `idea-refine` skill session (2026-11-19) for **PhotoText Search / SnapFind**.

---

## 1. Product Definition

**Core Promise**: Phone aur PC ki images ko scan kare, andar likha text OCR se identify kare, aur user ko date, folder, text ya visual context ke basis par original image tak pahunchaye.

**User remembers**: text/number/thing — not filename or date.

**Example Queries**:
- `"₹1499 receipt January"`
- `"password wifi guest"`
- `"railway ticket Pune"`
- `"meeting agenda action items"`
- `"Amazon order ID"`
- `"blue building with café sign"`

---

## 2. Problem Statement

**Main problem is NOT OCR** — many apps do OCR.

**Actual gap**: Pahli baar ek searchable library banana jo saari local images ko ek jagah index kare.

Current pain points:
- Purani 50,000 images mein text search nahi hota
- Screenshots alag folders mein bikhre hain
- PC aur mobile ka index ek saath nahi milta
- Result dekhne ke baad original image tak navigate karna mushkil
- Date aur extracted text combine nahi ho pata
- Image privacy ke baare mein clear guarantee nahi milti

---

## 3. Competitive Landscape (Detailed)

### Built-in Alternatives

| Tool | Strengths | Weaknesses |
|------|-----------|------------|
| **Google Photos** | Text search in photos/screenshots/docs; mobile+web ecosystem | PC-specific folders limited; cross-platform offline indexing limited |
| **Apple Live Text / Photos** | On-device; Safari/Photos/QuickLook integration; excellent UX | Apple-only; no Windows/Android |
| **Microsoft Recall** | Snapshots + searchable timeline; wider scope (app activity, docs, browser) | Windows-specific; hardware requirements |

### OCR-Based Competitors

| Tool | Focus | Weakness |
|------|-------|----------|
| **Google Lens / Microsoft Lens** | Single image text extraction, translation | No persistent searchable library of existing gallery |
| **CamScanner / Adobe Scan** | Receipts, documents, scans | Document-optimized; weak for arbitrary photos/screenshots; cloud subscription |
| **ABBYY FineReader** | Professional desktop document OCR | Expensive; scan workflow; overkill for casual use |

### Closest Competitors (Local-First)

| Tool | Platform | Notes |
|------|----------|-------|
| **Glimpse** | GitHub: cgranier/glimpse | Local indexing, offline OCR, screenshots/search |
| **Kensaku** | everydev.ai/tools/kensaku | Text + date + visual search |
| **DocDex** | GitHub: gpt151/docdex | Windows/Linux/macOS support |
| **SeekShot** | Microsoft Store: 9ngxr2k2gh8g | Local indexing, offline OCR |

**Key Insight**: Idea technically original nahi hai, lekin **execution original ho sakti hai**.

---

## 4. Market Demand Analysis

| User Group | Demand | Reason |
|------------|--------|--------|
| Casual users | Medium | Problem occasionally aata hai |
| **Screenshot-heavy users** | **High** | Bahut saare ephemeral screenshots accumulate |
| **Developers/creators** | **High** | Error messages, UI references, receipts, snippets |
| Students/researchers | Medium-high | Notes, books, slides, handwritten |
| **Freelancers** | **High** | Invoices, client briefs, screenshots |
| Businesses | High niche | Contracts, approvals, archived docs |
| Normal family users | Medium | Old memories, utility bills |

**Best First Audience**: Screenshot-heavy users, privacy-conscious self-hosters, freelancers, people with large PC/mobile photo archives.

**Positioning**: Not "another OCR app" → **A private, cross-device memory search engine for text and moments found inside your images.**

**7 Pillars**:
1. Text search
2. Date search
3. Folder/album search
4. Exact original image result
5. Privacy
6. Cross-device sync
7. Highlighted text preview

---

## 5. Business Model (from Research)

### Free Version
- 1,000 images
- 1 device
- English OCR
- Local text search
- Basic date filters
- Recent 30 days indexing

### Personal Plus
- ₹199–₹299/month or ₹1,500–₹2,500 lifetime
- Unlimited images
- Mobile + desktop sync
- Hindi, English + additional languages
- Date ranges
- Exact text highlighting
- Handwriting recognition
- Smart collections
- Automatic backup of index

### Professional
- ₹899–₹1,499/month
- Team search
- Shared folders
- Audit log
- Document categories
- Invoice/receipt extraction
- Export
- API

**Note**: Lifetime plan risky at launch (indexing/AI costs recurring).

---

## 6. MVP Scope (from Research)

### Desktop MVP
- Folder select
- Formats: JPG, PNG, HEIC, WEBP, PDF pages
- Background OCR
- SQLite FTS5 index
- Search box + result cards
- Date filter + folder filter
- Open original image
- Text highlight + copy
- Delete result
- Offline mode

### Mobile MVP
- Camera roll permission
- Selected folders/index
- Screenshot folder priority
- Query search + date filter
- Image preview
- Copy text + share result
- Local processing only

### Explicitly NOT in MVP
- Handwriting
- AI chat
- Cloud sync
- Face/object search
- Translation
- Team sharing
- Video OCR
- Social media import

---

## 7. Technical Architecture (from Research)

### Desktop
| Component | Choice |
|-----------|--------|
| UI | Electron, Tauri, or Flutter Desktop |
| OCR | Windows OCR / macOS Vision / Tesseract |
| Database | SQLite |
| Full-text search | SQLite FTS5 |
| Image metadata | EXIF extraction |
| File watcher | Native folder watcher |
| Offline AI | PaddleOCR / Tesseract |

### Mobile
- **Android**: ML Kit Text Recognition, WorkManager, Room/SQLite
- **iOS**: Vision Framework, Core ML, Photos framework, Background processing

### Backend
- **Not needed for MVP** — privacy-first, processing on device, encrypted DB, cloud sync optional, no original image upload

---

## 8. Indexing Business Logic (from Research)

**Per Image Store**:
- image path, thumbnail, creation/modification date
- OCR extracted text, text bounding boxes, confidence, language
- folder, device ID, hash, duplicate status, last indexed timestamp

**Search Logic** (Scoring):
1. Normalized query
2. Exact text match first (+50)
3. Partial match (+30)
4. Token match (+10)
5. Date/range filter (+20)
6. Folder filter (+15)
7. OCR confidence filter
8. Duplicate merging
9. Sort by relevance + recent date
10. Open original image path

---

## 9. Quality Targets (Measurable)

| Metric | Target |
|--------|--------|
| English printed text accuracy | 95%+ |
| Screenshot OCR accuracy | 98%+ |
| Result search latency | <100ms |
| 10,000 images indexing | <2 hours |
| Top-5 result recall | 85%+ |
| Hindi mobile readability | 90% printed text |
| Duplicate images | Correctly merged |
| Private processing | Zero image uploads |

**Test Library**: 100 each of screenshots, receipts, photos, handwritten, blur/angle, Hindi-English mixed, WhatsApp images.

---

## 10. Validation Plan (from Research)

### Week 1: 15 Interviews
**Questions**:
- Sabse purani image search kab mushkil hui?
- Text yaad hai ya date?
- Kitni images ke liye index karenge?
- Built-in search already use ki?
- Existing solution kyun enough nahi?
- Privacy ke liye kya maanenge?
- Kitni fee denge?

**Good Signs**:
- User ne actual problem multiple times face kiya
- Immediately past image ka example diya
- Willing 100 images trial ke liye
- 7 din baad wapas aaya

**Bad Signs**:
- "Nice app hai" / "Demo pasand hai"
- Repeated use nahi karta
- "Google Photos already enough"

### Week 2: 20 Closed Beta Users
**Tasks**:
- 500–50,000 existing images dena
- 5 searches complete karna
- 7 din baad usage measure

**Metrics**:
- First useful search
- Searches per week
- Successful search rate
- Index setup completion
- Average result count
- 7-day / 30-day retention
- Uninstall reason
- Willingness to pay

---

## 11. 12-Week MVP Plan (from Research)

| Weeks | Focus |
|-------|-------|
| 1–2 | Desktop prototype: folder selection, OCR, SQLite index, basic search, image preview, date filter |
| 3–4 | Windows performance, duplicate detection, thumbnail cache, folder watcher, highlighted OCR text, export/copy |
| 5–6 | Android MVP: select albums, mobile OCR, search UI, desktop sync prototype, privacy mode |
| 7–8 | iOS or web sync, 1K–10K image testing, indexing optimization, crash/memory testing, beta analytics |
| 9–10 | 20-user beta, collect feedback, fix false positives, improve language support, improve date/album ranking |
| 11–12 | Paid beta, onboarding, pricing, landing page, feedback loop, public waitlist |

---

## 12. Risks & Mitigations (from Research)

| Risk | Counter/Mitigation |
|------|-------------------|
| Google/Apple "good enough" | Cross-platform, personal folder indexing, offline-first, date+text+original source, screenshots/archival photos |
| Processing slow | Incremental indexing, screenshots priority, thumbnails, text confidence, pause/resume, battery-aware, OS-native OCR |
| Search inaccurate | Confidence scoring, exact match vs semantic, manual correction, "did this help?" feedback, image preview with highlight |
| Cloud sync expensive | Local index sync, manual device linking, optional cloud backup, encrypted thumbnails |
| Payment objection ("Photos does it") | Prove cross-device workflow, folders outside camera gallery, offline/privacy, exact highlighted text, one high-value use case |

---

## 13. Name Ideas

- SnapFind
- Recallix
- MemoryLens
- ImageText
- PicSeeker
- TextTrace
- FindSnap
- ArchiveLens
- SnapRecall
- **LocalLens** (privacy-first)
- **FindSnap** (privacy-first)
- **SnapTrace** (privacy-first)
- PixelSearch
- SearchShot

---

## 14. Recommended Starting Direction

**Don't build for "all users"** — too broad.

**Start with**:
> PC aur phone ke screenshots + personal images ko local index karna, text search plus date/folder filters dena aur privacy-first original-image preview provide karna.

**Desktop first** (easier indexing, larger data, faster AI debugging, dev/user screenshot use cases)

**Mobile immediately saath** (existing photos, screenshots, camera capture)

**Web later**

**Initial Pricing**:
- Free: 1,000 images
- Pro: ₹299/month or ₹2,499/year
- Lifetime: optional experiment only

**Success Metrics**:
- 100 users
- 80% first search success
- 40% 7-day active
- 10% paid conversion
- 100,000 images indexed across beta

---

## 15. Final Decision Framework

**Don't reject** because "kuchh naya nahi hai" — but **don't build basic OCR** either.

**Defensible Version**:
- Private
- Cross-device
- Local-first
- Screenshot archive specific
- Date + text + folder search
- Original image restore
- Fast desktop indexing
- Mobile extension

**Validation First**: 15 interviews → 20-person closed beta → if 12/20 users search 10+ times and 5 willing to pay → build seriously.

---

## Action Items from Session

| Task | Status | Dependency |
|------|--------|------------|
| Validate core demand (15 interviews) | Pending | — |
| Test OCR MVP (Windows + Android prototype) | Pending | Validate demand |
| Validate willingness to pay ($5/mo or lifetime) | Pending | Test OCR MVP |
| Launch focused beta (privacy-first desktop/mobile) | Pending | Validate business |

---

*Generated from `idea-refine` skill session | 2026-11-19*