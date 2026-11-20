# Technical Implementation Plan — Week-by-Week

## Week 0: Foundation & Prototypes (Days 1–7)

### Day 1–2: Tauri 2.0 Hello World + Mobile
- [ ] `npm create tauri-app@latest phototext-search -- --template react-ts`
- [ ] Verify desktop build: `npm run tauri build`
- [ ] iOS: `npm run tauri ios init` → open Xcode → run on simulator
- [ ] Android: `npm run tauri android init` → `npm run tauri android dev`
- [ ] Confirm: app launches on Win/macOS/Linux/iOS/Android

### Day 3: OCR Plugin Prototype
- [ ] Add `tauri-plugin-device-ai-apis` to `Cargo.toml`
- [ ] Register in `lib.rs`
- [ ] Frontend: `import { vision } from '@hypothesi/tauri-plugin-device-ai-apis'`
- [ ] Test: `vision.recognizeText({ base64: imageData })` on each platform
- [ ] Document: engine per platform, confidence format, latency

### Day 4: SQLite + FTS5 Prototype
- [ ] Add `rusqlite` + `libsqlite3-sys` (with `sqlcipher` feature for encryption)
- [ ] Create schema (see Database Plan)
- [ ] Benchmark: INSERT 10K rows, FTS5 search 100 queries
- [ ] Target: <50ms p95 search on 10K rows

### Day 5: PowerSync Prototype (Optional — can defer to Week 7)
- [ ] `npm i @powersync/web @powersync/sqlite3`
- [ ] Configure schema from generated types
- [ ] Test local-only sync (no backend)

### Day 6–7: Project Structure & CI
- [ ] ESLint + Prettier + TypeScript strict
- [ ] GitHub Actions: lint, typecheck, test, build (desktop)
- [ ] Conventional commits + changelog automation

---

## Week 1: Image Import & Indexing Core (Days 8–14)

### Backend (Rust)
| Task | File | Details |
|------|------|---------|
| Folder picker command | `src-tauri/src/commands/images.rs` | `dialog::open` with directory mode, recursive walk |
| File walker | `src-tauri/src/db/queries.rs` | `walkdir` crate, filter by mime (image/*, application/pdf) |
| SHA256 hash | `src-tauri/src/utils/hash.rs` | `sha2::Sha256`, streaming read (1MB chunks) |
| Thumbnail generator | `src-tauri/src/utils/image.rs` | `image` crate, resize to 256px max, save as WebP |
| EXIF extractor | `src-tauri/src/utils/exif.rs` | `exif` crate, parse GPS, datetime, orientation |
| DB insert (dedup) | `src-tauri/src/db/queries.rs` | `INSERT OR IGNORE ON CONFLICT(file_hash, device_id)` |
| Incremental indexer | `src-tauri/src/ocr/orchestrator.rs` | Queue unprocessed images, process in batches of 10 |

### Frontend (React)
| Task | File | Details |
|------|------|---------|
| Folder select UI | `src/components/ImportFolder.tsx` | Drag-drop zone + "Choose Folder" button |
| Progress overlay | `src/components/IndexProgress.tsx` | Shows: scanning, hashing, thumbnailing, OCR queue |
| Image grid | `src/components/ImageGrid.tsx` | `react-window` virtualized, lazy thumbnails |
| Empty state | `src/components/EmptyLibrary.tsx` | Illustration + "Import your first folder" |

### Acceptance Criteria
- [ ] Import 1,000 mixed images in <3 min (M1 Mac / Ryzen 7)
- [ ] Thumbnails generate for all supported formats
- [ ] Duplicates (same hash) skipped, not re-indexed
- [ ] Pause/resume works mid-index
- [ ] No memory leak after 10K images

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
    // 1. Load + preprocess (auto-rotate via EXIF orientation)
    // 2. Select engine: platform default (WindowsOCR / AppleVision / MLKit / Tesseract)
    // 3. Call tauri-plugin-device-ai-apis
    // 4. Normalize: blocks[] with {text, bbox: [x,y,w,h], confidence, language}
    // 5. Compute avg confidence, detected languages
    // 6. Upsert into ocr_results + trigger FTS5
}
```

### Platform-Specific Config
| Platform | Engine | Plugin Feature | Languages (Default) |
|----------|--------|----------------|---------------------|
| Windows | Windows OCR | `windows-ocr` | en, hi, 20+ |
| macOS | Apple Vision | `apple-vision` | en, hi, 30+ |
| iOS | Apple Vision | `apple-vision` | en, hi, 30+ |
| Android | ML Kit | `ml-kit` | en, hi, 15+ (script-specific deps) |
| Linux | Tesseract | `tesseract` | en, hi (tessdata required) |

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
- [ ] `useOcrQueue` hook: subscribes to `ocr-progress` Tauri events
- [ ] Shows: pending count, current file, throughput (img/min)
- [ ] "Pause" / "Resume" / "Retry failed" buttons
- [ ] Per-image status: pending → processing → done / error

### Acceptance Criteria
- [ ] OCR 500 screenshots in <10 min (background, non-blocking UI)
- [ ] English printed text: ≥95% char accuracy on test set
- [ ] Hindi printed: ≥90% on test set
- [ ] Handwriting: ≥70% on clear samples (Plus tier only)
- [ ] Failed images logged with error, retryable
- [ ] Zero crashes on corrupt/unsupported images

---

## Week 3: Search & Results UI (Days 22–28)

### Search Backend
| Component | Implementation |
|-----------|----------------|
| FTS5 query builder | `src-tauri/src/db/search.rs` — tokenize, boost, rank |
| Snippet highlighter | Rust: `fts5` `highlight()` function or custom token match |
| Filters | SQL WHERE clauses: date range, folder, confidence, source |
| Pagination | `LIMIT 50 OFFSET ?` with cursor-based next page |

### Search Frontend
| Component | File | Details |
|-----------|------|---------|
| Search bar | `src/components/SearchBar.tsx` | Debounced 150ms, Cmd/Ctrl+K focus, recent searches dropdown |
| Results grid | `src/components/SearchResults.tsx` | Virtualized, thumbnail + snippet + badges (date, folder, confidence) |
| Result card | `src/components/ResultCard.tsx` | Click → detail view; hover → copy text button |
| Highlight | `src/components/HighlightText.tsx` | `<mark>` wrapping matched tokens in snippet |
| Filters panel | `src/components/SearchFilters.tsx` | Date picker, folder multi-select, confidence slider |

### Keyboard Shortcuts
| Shortcut | Action |
|----------|--------|
| Cmd/Ctrl + K | Focus search |
| Enter | Open selected result |
| Escape | Clear search |
| ←/→ | Navigate results |
| Cmd/Ctrl + C | Copy highlighted text |

### Acceptance Criteria
- [ ] Search 10K images: p95 < 100ms
- [ ] Exact phrase "wifi password" ranks exact matches first
- [ ] Snippet shows 160 chars with match centered
- [ ] Date filter: "last 7 days", "Jan 2025", custom range
- [ ] Folder filter: multi-select with typeahead
- [ ] Results persist on navigation (back button works)

---

## Week 4: Image Detail & Polish (Days 29–35)

### Detail View
| Feature | Implementation |
|---------|----------------|
| Full-screen viewer | `react-medium-image-zoom` or custom pan/zoom |
| OCR text panel | Collapsible sidebar, full text with block highlights |
| Metadata panel | EXIF, file info, OCR engine, confidence, processing time |
| Actions | Copy full text, open in external editor, show in folder, delete |
| Navigation | Prev/Next within search results |

### Settings & Preferences
| Section | Controls |
|---------|----------|
| General | Theme (light/dark/system), language, startup behavior |
| OCR | Auto-process on import, default languages, confidence threshold |
| Indexing | Watched folders, exclude patterns, screenshot folder auto-detect |
| Privacy | Telemetry opt-out, crash reporting, local-only mode |
| Advanced | Database location, log level, reset index |

### Platform Polish
| Platform | Tasks |
|----------|-------|
| Windows | MSIX installer, file associations (.jpg/.png), Start menu, auto-updater |
| macOS | DMG + notarization, Sparkle updates, menu bar mode (optional), Quick Look plugin |
| Linux | AppImage, .deb, .rpm, desktop entry, Wayland fixes |

### Acceptance Criteria
- [ ] Detail view opens in <200ms
- [ ] Pan/zoom smooth at 60fps
- [ ] Settings persist across restarts
- [ ] Installers pass SmartScreen / Gatekeeper / AppImage validation
- [ ] Auto-update checks on startup, downloads in background

---

## Week 5: Android MVP (Days 36–42)

### Android-Specific
| Task | File | Details |
|------|------|---------|
| Permissions | `AndroidManifest.xml` | `READ_MEDIA_IMAGES`, `READ_EXTERNAL_STORAGE` (API 33+) |
| Media picker | `src/components/AndroidImport.tsx` | `MediaStore` query, album selection, screenshots album priority |
| Background indexing | `WorkManager` | `CoroutineWorker`, 15-min periodic, battery-aware |
| ML Kit integration | `src-tauri/src/ocr/on_device.rs` | Plugin handles; verify Devanagari model loads |
| Search UI | Reuse desktop components | Responsive: single-column, touch-friendly |
| Share target | `AndroidManifest.xml` | Receive `ACTION_SEND` images from other apps |

### Testing
- [ ] Pixel 7 / Samsung Galaxy S23 / budget device (Redmi)
- [ ] 5K images: index time, battery impact, memory
- [ ] Offline search works after app kill
- [ ] Share from WhatsApp/Chrome → PhotoText Search → searchable

---

## Week 6: iOS MVP (Days 43–49)

### iOS-Specific
| Task | File | Details |
|------|------|---------|
| Permissions | `Info.plist` | `NSPhotoLibraryUsageDescription`, `NSPhotoLibraryAddUsageDescription` |
| Photo picker | `PHPickerViewController` | Multi-select, album filter, screenshots smart album |
| Background indexing | `BGProcessingTask` | Requires `BGProcessing` capability, 30-min budget |
| Vision Framework | Plugin handles | Verify `VNRecognizeTextRequest` revision 3 (iOS 16+) |
| TestFlight | `tauri ios build --release` | Upload via Transporter, internal testing |

### Testing
- [ ] iPhone 15 Pro / iPhone 13 / iPad
- [ ] 5K images: index time, thermal throttling
- [ ] Live Text parity check (same images)
- [ ] Background refresh behavior

---

## Week 7: Sync Foundation (Days 50–56)

### PowerSync + Supabase Setup
| Task | Details |
|------|---------|
| Supabase project | Create, enable Auth (email + Google + Apple) |
| Database schema | Run migrations from Database Plan |
| RLS policies | `user_id = auth.uid()` on all tables |
| Storage bucket | `user-thumbnails` (private, 256KB max per file) |
| Edge Functions | `sync-status`, `pair-device` (QR code generation) |
| PowerSync config | `powersync.yml` with buckets per user_id |

### Sync Client
| Component | Implementation |
|-----------|----------------|
| Auth connector | Supabase JWT → PowerSync token |
| Bucket subscription | `user_images`, `user_ocr_results`, `user_tags` |
| Conflict resolution | Last-write-wins on `updated_at`; tags = union |
| Offline queue | PowerSync handles; UI shows pending count |
| Manual sync button | `powerSync.flush()` + pull |

### Device Pairing
1. Desktop: Settings → Sync → "Add Device" → shows QR code
2. Mobile: Settings → Sync → "Scan QR" → pairs via Edge Function
3. Both: Subscribe to same buckets, initial pull

---

## Week 8: Load Testing & Beta Prep (Days 57–63)

### Load Tests
| Scenario | Target |
|----------|--------|
| 10K images cold index | <2 hours desktop, <4 hours mobile |
| 10K images search p95 | <100ms |
| 50K images memory | <500MB RSS |
| Concurrent search (10 users) | <200ms p95 |
| Sync 1K changes | <5 seconds |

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
| Metric | Tool | Target |
|--------|------|--------|
| 7-day retention | PowerSync `last_sync_at` | ≥40% |
| Searches/day/user | Custom event | ≥3 |
| Successful search rate | Click result / search | ≥80% |
| Index completion | `images.count / total_files` | ≥90% |
| Crash-free sessions | Sentry | >99.5% |
| NPS | In-app survey (day 7) | ≥40 |

### Feedback Loop
- [ ] Daily: review crashes, errors
- [ ] Weekly: user interviews (15 min each)
- [ ] Bi-weekly: release beta update

---

## Week 11: Paid Beta & Billing

### Stripe Integration
| Component | Implementation |
|-----------|----------------|
| Products | `personal_plus_monthly`, `personal_plus_yearly`, `professional_monthly` |
| Prices | ₹299, ₹2499, ₹899 (INR) |
| Checkout | Stripe Checkout Session (client-only) |
| Webhook | `customer.subscription.updated` → update `profiles.tier` |
| Credits | `cloud_ocr_credits` decrement on use |
| Portal | Stripe Billing Portal for self-service |

### Upgrade UI
- [ ] Settings → Account → "Upgrade" button
- [ ] Pricing table with feature comparison
- [ ] Trial: 5 cloud OCR credits on first upgrade click
- [ ] Graceful downgrade: keep local features, disable sync

---

## Week 12: Launch Prep

### Launch Checklist
| Item | Status |
|------|--------|
| Privacy Policy & ToS | [ ] |
| App Store metadata (screenshots, desc, keywords) | [ ] |
| Play Store metadata | [ ] |
| Landing page (Vercel + Astro) | [ ] |
| Documentation (getting started, FAQ, API) | [ ] |
| Support email + Discord | [ ] |
| Press kit (logos, screenshots, founder bio) | [ ] |
| Beta → stable promotion | [ ] |
| Waitlist email sequence | [ ] |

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
- [x] `docs/sync.md` — PowerSync config, conflict resolution
- [x] `docs/contributing.md` — dev setup, code style, PR process
- [x] `docs/search-subsystem.md` — search IPC contract and integration steps
- [x] `docs/onboarding-plan.md` — first-run flow and activation metrics
- [x] `docs/accessibility-plan.md` — WCAG 2.2 AA plan
- [x] `docs/i18n-plan.md` — en/hi localization plan
- [x] `docs/observability-plan.md` — privacy-preserving telemetry and alerts
- [x] `docs/support-plan.md` — FAQ, SLAs, diagnostics bundle
- [x] `docs/billing-plan.md` — pricing/entitlements design (implementation requires explicit task)
- [x] `docs/legal-plan.md` — privacy policy, compliance, store disclosures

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

| Criterion | Required |
|-----------|----------|
| Code compiles (cargo check + tsc --noEmit) | ✅ |
| Unit tests pass (cargo test + vitest run) | ✅ |
| Integration test passes (Playwright) | ✅ |
| No new Sentry errors in staging | ✅ |
| Bundle size within budget | ✅ |
| Accessibility audit passes | ✅ |
| Documentation updated | ✅ |
| Changelog entry written | ✅ |