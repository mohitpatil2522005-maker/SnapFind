---
title: Technical Implementation Plan — Week-by-Week
description: 12-week delivery roadmap for PhotoText Search / SnapFind, tracking implemented vs deferred work.
status: historical-reference
last_updated: 2026-11-27
tags: [roadmap, implementation, tauri, rust, react]
---

# Technical Implementation Plan — Week-by-Week

> **Historical roadmap, not current task authority.** This week-based plan predates the desktop features now present in source and includes deferred mobile, sync and billing tracks. For current source-backed status, scope and implementation order, use [`plan.md`](./plan.md); do not interpret unchecked historical boxes as current missing-feature claims.

## Table of contents

- [Week 0: Foundation & Prototypes (Days 1–7)](#week-0-foundation--prototypes-days-1-7)
- [Week 1: Image Import & Indexing Core (Days 8–14)](#week-1-image-import--indexing-core-days-8-14)
- [Week 2: On-Device OCR Pipeline (Days 15–21)](#week-2-on-device-ocr-pipeline-days-15-21)
- [Week 3: Search & Results UI (Days 22–28)](#week-3-search--results-ui-days-22-28)
- [Week 4: Image Detail & Polish (Days 29–35)](#week-4-image-detail--polish-days-29-35)
- [Week 5: Android MVP (Days 36–42)](#week-5-android-mvp-days-36-42)
- [Week 6: iOS MVP (Days 43–49)](#week-6-ios-mvp-days-43-49)
- [Week 7: Sync Foundation (Days 50–56)](#week-7-sync-foundation-days-50-56)
- [Week 8: Load Testing & Beta Prep (Days 57–63)](#week-8-load-testing--beta-prep-days-57-63)
- [Week 9–10: Closed Beta (20 Users)](#week-910-closed-beta-20-users)
- [Week 11: Paid Beta & Billing](#week-11-paid-beta--billing)
- [Week 12: Launch Prep](#week-12-launch-prep)
- [Parallel Tracks (Ongoing)](#parallel-tracks-ongoing)
- [Definition of Done (Per Task)](#definition-of-done-per-task)

---

## Week 0: Foundation & Prototypes (Days 1–7)

### Day 1–2: Tauri 2.0 Hello World + Mobile

- [x] `npm create tauri-app@latest phototext-search -- --template react-ts`
- [x] Verify desktop build: `npm run tauri build`
- [ ] iOS: `npm run tauri ios init` → open Xcode → run on simulator
- [ ] Android: `npm run tauri android init` → `npm run tauri android dev`
- [ ] Confirm: app launches on Win/macOS/Linux/iOS/Android (desktop confirmed; iOS/Android not implemented)

> The scaffolded app lives under `SnapFind/` (frontend `SnapFind/src/`, backend `SnapFind/src-tauri/`). Desktop builds produce MSIX/DMG/AppImage. Mobile (iOS/Android) is **deferred** per the project status.

### Day 3: OCR Plugin Prototype

- [x] Add `tauri-plugin-device-ai-apis` to `Cargo.toml`
- [x] Register in `lib.rs`
- [x] Frontend: `import { vision } from '@hypothesi/tauri-plugin-device-ai-apis'`
- [ ] Test: `vision.recognizeText({ base64: imageData })` on each platform (Linux Tesseract and mobile backends not implemented)
- [x] Document: engine per platform, confidence format, latency ([`docs/ocr.md`](./ocr.md))

### Day 4: SQLite + FTS5 Prototype

- [x] Add `rusqlite` + `libsqlite3-sys` (sqlcipher feature available but not enabled; plaintext DB today — see [`docs/database-plan.md`](./database-plan.md))
- [x] Create schema (see [Database Plan](./database-plan.md))
- [ ] Benchmark: INSERT 10K rows, FTS5 search 100 queries
- [ ] Target: <50ms p95 search on 10K rows

### Day 5: PowerSync Prototype (Optional — can defer to Week 7)

- [ ] `npm i @powersync/web @powersync/sqlite3` — DEFERRED (no PowerSync sync client; Supabase gallery sharing is separate)
- [ ] Configure schema from generated types — DEFERRED
- [ ] Test local-only sync (no backend) — DEFERRED

### Day 6–7: Project Structure & CI

- [x] ESLint + Prettier + TypeScript strict
- [ ] GitHub Actions: lint, typecheck, test, build (desktop)
- [ ] Conventional commits + changelog automation

---

## Week 1: Image Import & Indexing Core (Days 8–14)

### Backend (Rust)

| Task                  | File                                                                                 | Details                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Folder picker command | [`src-tauri/src/commands/images.rs`](../SnapFind/src-tauri/src/commands/images.rs)   | `dialog::open` with directory mode, recursive walk                                                         |
| File walker           | [`src-tauri/src/db/queries.rs`](../SnapFind/src-tauri/src/db/queries.rs)             | `walkdir` crate, filter by mime (image/*, application/pdf)                                                 |
| SHA256 hash           | [`src-tauri/src/utils/hash.rs`](../SnapFind/src-tauri/src/utils/hash.rs)             | `sha2::Sha256`, streaming read (1MB chunks)                                                                |
| Thumbnail generator   | [`src-tauri/src/utils/image.rs`](../SnapFind/src-tauri/src/utils/image.rs)           | `image` crate, resize to 256px max, save as WebP                                                           |
| EXIF extractor        | [`src-tauri/src/utils/exif.rs`](../SnapFind/src-tauri/src/utils/exif.rs)             | `exif` crate, parse GPS, datetime, orientation (auto-rotate before OCR not implemented)                    |
| DB insert (dedup)     | [`src-tauri/src/db/queries.rs`](../SnapFind/src-tauri/src/db/queries.rs)             | upsert on `(device_id, file_hash)`; duplicates skipped, soft-deleted rows restored under their original id |
| Incremental indexer   | [`src-tauri/src/ocr/orchestrator.rs`](../SnapFind/src-tauri/src/ocr/orchestrator.rs) | Queue unprocessed images; priority queue (screenshots=10); batch-of-10 processing not implemented          |

### Frontend (React)

| Task             | File                                                                             | Details                                                                     |
| ---------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Folder select UI | [`src/components/ImportFolder.tsx`](../SnapFind/src/components/ImportFolder.tsx) | Drag-drop zone + "Choose Folder" button                                     |
| Progress overlay | `src/components/IndexProgress.tsx`                                               | Shows: scanning, hashing, thumbnailing, OCR queue (`index-progress` events) |
| Image grid       | `src/components/ImageGrid.tsx`                                                   | Virtualized, lazy thumbnails                                                |
| Empty state      | `src/components/EmptyLibrary.tsx`                                                | Illustration + "Import your first folder"                                   |

### Acceptance Criteria

- [ ] Import 1,000 mixed images in <3 min (M1 Mac / Ryzen 7) — not yet measured
- [ ] Thumbnails generate for all supported formats — [`get_thumbnail`](../SnapFind/src-tauri/src/commands/images.rs) implemented
- [x] Duplicates (same hash) skipped, not re-indexed — SHA256 dedup implemented
- [x] Pause/resume works mid-index — `pause_ocr_queue` / `resume_ocr_queue` implemented
- [ ] No memory leak after 10K images — not yet measured

---

## Week 2: On-Device OCR Pipeline (Days 15–21)

### Rust OCR Orchestrator

```rust
// src-tauri/src/ocr/orchestrator.rs
pub struct OcrEngine {
    pub name: &'static str,
    pub platform: Platform,
    pub supports_handwriting: bool,
    pub languages: Vec<&'static str>,
}

pub async fn process_image(
    image_path: &Path,
    options: OcrOptions,
) -> Result<OcrResult, OcrError> {
    // 1. Load + preprocess (EXIF auto-rotate before OCR not implemented)
    // 2. Select engine: platform default (WindowsOCR / AppleVision / MLKit / Tesseract)
    // 3. Call tauri-plugin-device-ai-apis
    // 4. Normalize: blocks[] with {text, bbox: [x,y,w,h], confidence, language}
    // 5. Compute avg confidence, detected languages
    // 6. Upsert into ocr_results + trigger FTS5
}
```

### Platform-Specific Config

| Platform | Engine       | Plugin Feature | Languages (Default)                | Status                            |
| -------- | ------------ | -------------- | ---------------------------------- | --------------------------------- |
| Windows  | Windows OCR  | `windows-ocr`  | en, hi, 20+                        | Implemented                       |
| macOS    | Apple Vision | `apple-vision` | en, hi, 30+                        | Implemented                       |
| iOS      | Apple Vision | `apple-vision` | en, hi, 30+                        | Not implemented (mobile deferred) |
| Android  | ML Kit       | `ml-kit`       | en, hi, 15+ (script-specific deps) | Not implemented (mobile deferred) |
| Linux    | Tesseract    | `tesseract`    | en, hi (tessdata required)         | Not implemented                   |

### Android ML Kit Script Dependencies

```kotlin
// build.gradle.kts
dependencies {
    implementation("com.google.mlkit:text-recognition:16.0.1")      // Latin
    implementation("com.google.mlkit:text-recognition-devanagari:16.0.0")
    implementation("com.google.mlkit:text-recognition-chinese:16.0.0")
    implementation("com.google.mlkit:text-recognition-japanese:16.0.1")
    implementation("com.google.mlkit:text-recognition-korean:16.0.0")
}
```

### Frontend OCR Queue UI

- [x] `useOcrQueue` hook: subscribes to `ocr-progress` Tauri events ([`src/hooks/use-ocr.ts`](../SnapFind/src/hooks/use-ocr.ts))
- [x] Shows: pending count, current file, throughput (img/min)
- [x] "Pause" / "Resume" / "Retry failed" buttons
- [x] Per-image status: pending → processing → done / error

### Acceptance Criteria

- [ ] OCR 500 screenshots in <10 min (background, non-blocking UI) — not yet measured
- [ ] English printed text: ≥95% char accuracy on test set — benchmarks not built
- [ ] Hindi printed: ≥90% on test set — benchmarks not built
- [ ] Handwriting: ≥70% on clear samples (Plus tier only) — DEFERRED
- [x] Failed images logged with error, retryable — `retry_failed_ocr` implemented
- [ ] Zero crashes on corrupt/unsupported images — not yet fuzzed

---

## Week 3: Search & Results UI (Days 22–28)

### Search Backend

| Component           | Implementation                                                                                 | Status                          |
| ------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------- |
| FTS5 query builder  | [`src-tauri/src/db/search.rs`](../SnapFind/src-tauri/src/db/search.rs) — tokenize, boost, rank | Implemented                     |
| Snippet highlighter | Rust: `fts5` `highlight()` function or custom token match                                      | Implemented (`<mark>` snippets) |
| Filters             | SQL WHERE clauses: date range, folder, confidence, source                                      | Implemented                     |
| Pagination          | `LIMIT page+1` with cursor-based next page                                                     | Implemented                     |

### Search Frontend

| Component     | File                               | Details                                                     | Status      |
| ------------- | ---------------------------------- | ----------------------------------------------------------- | ----------- |
| Search bar    | `src/components/SearchBar.tsx`     | Debounced 150ms, Cmd/Ctrl+K focus, recent searches dropdown | Implemented |
| Results grid  | `src/components/SearchResults.tsx` | Virtualized, thumbnail + snippet + badges                   | Implemented |
| Result card   | `src/components/ResultCard.tsx`    | Click → detail view; hover → copy text button               | Implemented |
| Highlight     | `src/components/HighlightText.tsx` | `<mark>` wrapping matched tokens in snippet                 | Implemented |
| Filters panel | `src/components/SearchFilters.tsx` | Date picker, folder multi-select, confidence slider         | Implemented |

### Keyboard Shortcuts

| Shortcut     | Action                |
| ------------ | --------------------- |
| Cmd/Ctrl + K | Focus search          |
| Enter        | Open selected result  |
| Escape       | Clear search          |
| ←/→          | Navigate results      |
| Cmd/Ctrl + C | Copy highlighted text |

### Acceptance Criteria

- [ ] Search 10K images: p95 < 100ms — not yet measured
- [ ] Exact phrase "wifi password" ranks exact matches first — not yet measured
- [ ] Snippet shows 160 chars with match centered — not yet measured
- [x] Date filter: "last 7 days", "Jan 2025", custom range — filters implemented
- [x] Folder filter: multi-select with typeahead — `list_search_folders` implemented
- [ ] Results persist on navigation (back button works) — not yet verified

---

## Week 4: Image Detail & Polish (Days 29–35)

### Detail View

| Feature            | Implementation                                                  | Status                          |
| ------------------ | --------------------------------------------------------------- | ------------------------------- |
| Full-screen viewer | `react-medium-image-zoom` or custom pan/zoom                    | Implemented (image detail view) |
| OCR text panel     | Collapsible sidebar, full text with block highlights            | Implemented                     |
| Metadata panel     | EXIF, file info, OCR engine, confidence, processing time        | Implemented                     |
| Actions            | Copy full text, open in external editor, show in folder, delete | Implemented                     |
| Navigation         | Prev/Next within search results                                 | Implemented                     |

### Settings & Preferences

| Section  | Controls                                                         | Status                                                          |
| -------- | ---------------------------------------------------------------- | --------------------------------------------------------------- |
| General  | Theme (light/dark/system), language, startup behavior            | Not built (settings UI deferred)                                |
| OCR      | Auto-process on import, default languages, confidence threshold  | `get_settings`/`set_setting` commands implemented; UI not built |
| Indexing | Watched folders, exclude patterns, screenshot folder auto-detect | Captured via capture module; UI not built                       |
| Privacy  | Telemetry opt-out, crash reporting, local-only mode              | Not built                                                       |
| Advanced | Database location, log level, reset index                        | Not built                                                       |

### Platform Polish

| Platform | Tasks                                                                            | Status                                                      |
| -------- | -------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Windows  | MSIX installer, file associations (.jpg/.png), Start menu, auto-updater          | Builds produce bundles; signing/notarization not configured |
| macOS    | DMG + notarization, Sparkle updates, menu bar mode (optional), Quick Look plugin | Not implemented                                             |
| Linux    | AppImage, .deb, .rpm, desktop entry, Wayland fixes                               | Builds produce AppImage; rest not implemented               |

### Acceptance Criteria

- [ ] Detail view opens in <200ms — not yet measured
- [ ] Pan/zoom smooth at 60fps — not yet measured
- [ ] Settings persist across restarts — settings UI not built
- [ ] Installers pass SmartScreen / Gatekeeper / AppImage validation — not configured
- [ ] Auto-update checks on startup, downloads in background — not implemented

---

## Week 5: Android MVP (Days 36–42)

### Android-Specific

| Task                | File                                                                           | Details                                                         | Status          |
| ------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------- | --------------- |
| Permissions         | `AndroidManifest.xml`                                                          | `READ_MEDIA_IMAGES`, `READ_EXTERNAL_STORAGE` (API 33+)          | Not implemented |
| Media picker        | `src/components/AndroidImport.tsx`                                             | `MediaStore` query, album selection, screenshots album priority | Not implemented |
| Background indexing | `WorkManager`                                                                  | `CoroutineWorker`, 15-min periodic, battery-aware               | Not implemented |
| ML Kit integration  | [`src-tauri/src/ocr/on_device.rs`](../SnapFind/src-tauri/src/ocr/on_device.rs) | Plugin handles; verify Devanagari model loads                   | Not implemented |
| Search UI           | Reuse desktop components                                                       | Responsive: single-column, touch-friendly                       | Not implemented |
| Share target        | `AndroidManifest.xml`                                                          | Receive `ACTION_SEND` images from other apps                    | Not implemented |

### Testing

- [ ] Pixel 7 / Samsung Galaxy S23 / budget device (Redmi)
- [ ] 5K images: index time, battery impact, memory
- [ ] Offline search works after app kill
- [ ] Share from WhatsApp/Chrome → PhotoText Search → searchable

---

## Week 6: iOS MVP (Days 43–49)

### iOS-Specific

| Task                | File                        | Details                                                               | Status          |
| ------------------- | --------------------------- | --------------------------------------------------------------------- | --------------- |
| Permissions         | `Info.plist`                | `NSPhotoLibraryUsageDescription`, `NSPhotoLibraryAddUsageDescription` | Not implemented |
| Photo picker        | `PHPickerViewController`    | Multi-select, album filter, screenshots smart album                   | Not implemented |
| Background indexing | `BGProcessingTask`          | Requires `BGProcessing` capability, 30-min budget                     | Not implemented |
| Vision Framework    | Plugin handles              | Verify `VNRecognizeTextRequest` revision 3 (iOS 16+)                  | Not implemented |
| TestFlight          | `tauri ios build --release` | Upload via Transporter, internal testing                              | Not implemented |

### Testing

- [ ] iPhone 15 Pro / iPhone 13 / iPad
- [ ] 5K images: index time, thermal throttling
- [ ] Live Text parity check (same images)
- [ ] Background refresh behavior

---

## Week 7: Sync Foundation (Days 50–56)

### PowerSync + Supabase Setup

| Task             | Details                                           | Status              |
| ---------------- | ------------------------------------------------- | ------------------- |
| Supabase project | Create, enable Auth (email + Google + Apple)      | DEFERRED (boundary) |
| Database schema  | Run migrations from Database Plan                 | DEFERRED            |
| RLS policies     | `user_id = auth.uid()` on all tables              | DEFERRED            |
| Storage bucket   | `user-thumbnails` (private, 256KB max per file)   | DEFERRED            |
| Edge Functions   | `sync-status`, `pair-device` (QR code generation) | DEFERRED            |
| PowerSync config | `powersync.yml` with buckets per user_id          | DEFERRED            |

### Sync Client

| Component           | Implementation                                 | Status   |
| ------------------- | ---------------------------------------------- | -------- |
| Auth connector      | Supabase JWT → PowerSync token                 | DEFERRED |
| Bucket subscription | `user_images`, `user_ocr_results`, `user_tags` | DEFERRED |
| Conflict resolution | Last-write-wins on `updated_at`; tags = union  | DEFERRED |
| Offline queue       | PowerSync handles; UI shows pending count      | DEFERRED |
| Manual sync button  | `powerSync.flush()` + pull                     | DEFERRED |

### Device Pairing

1. Desktop: Settings → Sync → "Add Device" → shows QR code — DEFERRED
2. Mobile: Settings → Sync → "Scan QR" → pairs via Edge Function — DEFERRED
3. Both: Subscribe to same buckets, initial pull — DEFERRED

> Device sync (PowerSync) is **deferred** per AGENTS.md boundary: no local-library `user_id` column or sync commands. Supabase gallery sharing is a separate implemented feature.

---

## Week 8: Load Testing & Beta Prep (Days 57–63)

### Load Tests

| Scenario                     | Target                            | Status                         |
| ---------------------------- | --------------------------------- | ------------------------------ |
| 10K images cold index        | <2 hours desktop, <4 hours mobile | Not measured                   |
| 10K images search p95        | <100ms                            | Not measured                   |
| 50K images memory            | <500MB RSS                        | Not measured                   |
| Concurrent search (10 users) | <200ms p95                        | Not applicable (sync deferred) |
| Sync 1K changes              | <5 seconds                        | DEFERRED                       |

### Beta Infrastructure

- [ ] Sentry project (crash + performance)
- [ ] Feedback form (in-app + email)
- [ ] Analytics: Plausible (privacy-friendly) or custom events
- [ ] Update channels: `stable`, `beta`, `nightly` (Tauri updater)
- [ ] Documentation: Mintlify or GitBook

---

## Week 9–10: Closed Beta (20 Users)

### Recruitment

- [ ] 10 from waitlist (screenshot-heavy)
- [ ] 5 privacy/self-host advocates
- [ ] 5 general users (mixed devices)

### Metrics to Collect

| Metric                 | Tool                         | Target               |
| ---------------------- | ---------------------------- | -------------------- |
| 7-day retention        | PowerSync `last_sync_at`     | ≥40% (sync deferred) |
| Searches/day/user      | Custom event                 | ≥3                   |
| Successful search rate | Click result / search        | ≥80%                 |
| Index completion       | `images.count / total_files` | ≥90%                 |
| Crash-free sessions    | Sentry                       | >99.5%               |
| NPS                    | In-app survey (day 7)        | ≥40                  |

### Feedback Loop

- [ ] Daily: review crashes, errors
- [ ] Weekly: user interviews (15 min each)
- [ ] Bi-weekly: release beta update

---

## Week 11: Paid Beta & Billing

### Stripe Integration

| Component | Implementation                                                          | Status   |
| --------- | ----------------------------------------------------------------------- | -------- |
| Products  | `personal_plus_monthly`, `personal_plus_yearly`, `professional_monthly` | DEFERRED |
| Prices    | ₹299, ₹2499, ₹899 (INR)                                                 | DEFERRED |
| Checkout  | Stripe Checkout Session (client-only)                                   | DEFERRED |
| Webhook   | `customer.subscription.updated` → update `profiles.tier`                | DEFERRED |
| Credits   | `cloud_ocr_credits` decrement on use                                    | DEFERRED |
| Portal    | Stripe Billing Portal for self-service                                  | DEFERRED |

### Upgrade UI

- [ ] Settings → Account → "Upgrade" button — DEFERRED
- [ ] Pricing table with feature comparison — DEFERRED
- [ ] Trial: 5 cloud OCR credits on first upgrade click — DEFERRED
- [ ] Graceful downgrade: keep local features, disable sync — DEFERRED

> Billing/Stripe/entitlements are **deferred** per AGENTS.md boundary.

---

## Week 12: Launch Prep

### Launch Checklist

| Item                                             | Status |
| ------------------------------------------------ | ------ |
| Privacy Policy & ToS                             | [ ]    |
| App Store metadata (screenshots, desc, keywords) | [ ]    |
| Play Store metadata                              | [ ]    |
| Landing page (Vercel + Astro)                    | [ ]    |
| Documentation (getting started, FAQ, API)        | [ ]    |
| Support email + Discord                          | [ ]    |
| Press kit (logos, screenshots, founder bio)      | [ ]    |
| Beta → stable promotion                          | [ ]    |
| Waitlist email sequence                          | [ ]    |

### Release Process

1. Tag `v1.0.0` → GitHub Actions builds all platforms
2. Upload: GitHub Releases (desktop), TestFlight (iOS), Play Console (Android)
3. Announce: blog post, Twitter, LinkedIn, Reddit, HN, Product Hunt
4. Monitor: Sentry, analytics, support inbox for 72 hours

---

## Parallel Tracks (Ongoing)

### Documentation

- [x] `docs/architecture.md` — system diagram, data flow
- [x] `docs/database.md` — schema, migrations, queries (implementation quick reference)
- [x] `docs/ocr.md` — engine details, accuracy benchmarks
- [x] `docs/sync.md` — PowerSync config, conflict resolution (design only; deferred)
- [x] `docs/contributing.md` — dev setup, code style, PR process
- [x] `docs/search-subsystem.md` — search IPC contract and integration steps
- [x] `docs/onboarding-plan.md` — first-run flow and activation metrics (not built)
- [x] `docs/accessibility-plan.md` — WCAG 2.2 AA plan (not implemented)
- [x] `docs/i18n-plan.md` — en/hi localization plan (not implemented)
- [x] `docs/observability-plan.md` — privacy-preserving telemetry and alerts (not implemented)
- [x] `docs/support-plan.md` — FAQ, SLAs, diagnostics bundle (not built)
- [x] `docs/billing-plan.md` — pricing/entitlements design (implementation requires explicit task)
- [x] `docs/legal-plan.md` — privacy policy, compliance, store disclosures (not built)

> Note: documentation files exist, but several describe features that are deferred (sync, billing, i18n, accessibility, observability). Those plans are design-only until explicitly scheduled.

### Accessibility (Week 4+)

- [ ] ARIA labels on all interactive elements
- [ ] Keyboard navigation: Tab order, focus visible
- [ ] Screen reader: NVDA (Win), VoiceOver (Mac/iOS), TalkBack (Android)
- [ ] Color contrast: WCAG AA minimum
- [ ] Reduced motion: respect `prefers-reduced-motion`

### Internationalization (Week 8+)

- [ ] `react-i18next` setup
- [ ] Locales: en, hi, es, fr, de, ja, zh
- [ ] RTL support for future Arabic/Hebrew
- [ ] Date/number formatting per locale

---

## Definition of Done (Per Task)

| Criterion                                  | Required | Status |
| ------------------------------------------ | -------- | ------ |
| Code compiles (cargo check + tsc --noEmit) | ✅       | [x]    |
| Unit tests pass (cargo test + vitest run)  | ✅       | [x]    |
| Integration test passes (Playwright)       | ✅       | [ ]    |
| No new Sentry errors in staging            | ✅       | [ ]    |
| Bundle size within budget                  | ✅       | [ ]    |
| Accessibility audit passes                 | ✅       | [ ]    |
| Documentation updated                      | ✅       | [x]    |
| Changelog entry written                    | ✅       | [ ]    |

> `cargo check` passes and 50/50 Rust tests pass after the recent fix. Playwright e2e and Sentry/bundle-size gates are not yet wired up.

---

## Related Documents

| Topic                             | File                                             |
| --------------------------------- | ------------------------------------------------ |
| Product definition & scope        | [`./design-plan.md`](./design-plan.md)           |
| Database schema & migrations      | [`./database-plan.md`](./database-plan.md)       |
| Database implementation reference | [`./database.md`](./database.md)                 |
| OCR engines & benchmarks          | [`./ocr.md`](./ocr.md)                           |
| Search subsystem contract         | [`./search-subsystem.md`](./search-subsystem.md) |
| System context & IPC contract     | [`./architecture.md`](./architecture.md)         |
| Testing strategy                  | [`./testing-plan.md`](./testing-plan.md)         |
| Security & threat model           | [`./security-plan.md`](./security-plan.md)       |
| Build & release                   | [`./deployment-plan.md`](./deployment-plan.md)   |
