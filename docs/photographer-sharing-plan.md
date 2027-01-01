---
title: "SnapFind — Photographer Sharing & Client Delivery Detailed Plan (Hinglish + Technical Spec)"
description: "Phase-wise implementation plan to upgrade SnapFind's sharing system for professional photographers: security fixes, private expiring galleries, client selections dashboard, RAW/HEIC support, Face-to-Gallery AI delivery, Studio LAN Wi-Fi browser share, BYOS storage, and Studio billing tier."
status: planned
last_updated: 2026-12-25
tags: [plan, sharing, photographers, supabase, gallery, raw, heic, lan-share, billing]
---

# SnapFind Photographer Sharing & Client Delivery — Detailed Implementation Plan

> **Uddeshya (Goal):** SnapFind ke maujooda sharing system (Supabase Cloud Gallery + QR Transfer + Local Copy) ko ek complete, secure, aur professional **Photographer Client Delivery & Proofing Platform** me upgrade karna — bina SnapFind ke **local-first privacy** promise ko toda.
>
> **Base Repository State (Verified in Code):**
> - Local SQLite migrations: `001_core.sql` .. `012_raw_and_exif_camera.sql` (`CURRENT_VERSION = 12` in `SnapFind/src-tauri/src/db/migrations.rs`)
> - Supabase migrations: `0001_init.sql` .. `0006_entitlement_integrity.sql`
> - Existing sharing modules: `SnapFind/src/components/share/*`, `SnapFind/src-tauri/src/commands/share.rs`, `SnapFind/src/components/qr/*`, `SnapFind/src-tauri/src/qr/*`, `SnapFind/sidecar/*`, `supabase/functions/{gallery,select-photo,track-visit}/*`
> - Repo rules honored: `AGENTS.md` (Rust 2024 ≥ 1.85, async + `spawn_blocking`, 100ms throttled events, codec ↔ `SUPPORTED_EXTENSIONS` sync, Legend-State, 9-locale i18n, strict CSP & narrowed capabilities).

---

## Table of Contents

- [1. Current Code Audit (Kya Abhi Hai aur Kya Missing Hai)](#1-current-code-audit-kya-abhi-hai-aur-kya-missing-hai)
- [2. Target Architecture (Poora System Kaise Dikhega)](#2-target-architecture-poora-system-kaise-dikhega)
- [3. Phase-wise Detailed Implementation Plan](#3-phase-wise-detailed-implementation-plan)
  - [Phase 1: Gallery Bug Fixes, Security & Private Expiring Storage](#phase-1-gallery-bug-fixes-security--private-expiring-storage-12-din)
  - [Phase 2: Client Portal Upgrade & Photographer Selections Dashboard](#phase-2-client-portal-upgrade--photographer-selections-dashboard-23-din)
  - [Phase 3: Fast Parallel Resumable Bulk Upload & Deep App Integration](#phase-3-fast-parallel-resumable-bulk-upload--deep-app-integration-23-din)
  - [Phase 4: Camera RAW & HEIC/HEIF Support + Photographer Local Utilities](#phase-4-camera-raw--heicheif-support--photographer-local-utilities-35-din)
  - [Phase 5: Killer Differentiators — Face-to-Gallery AI Delivery & Studio Wi-Fi Browser Share](#phase-5-killer-differentiators--face-to-gallery-ai-delivery--studio-wi-fi-browser-share-45-din)
  - [Phase 6: Photographer Studio Plan, Storage Quotas & BYOS (R2 / S3 / Drive)](#phase-6-photographer-studio-plan-storage-quotas--byos-r2--s3--drive-24-din)
- [4. Database Schema Plan (Supabase + Local SQLite)](#4-database-schema-plan-supabase--local-sqlite)
- [5. Security, Privacy & Repo Rules Compliance](#5-security-privacy--repo-rules-compliance)
- [6. Testing, Verification Gates & Rollout Order](#6-testing-verification-gates--rollout-order)
- [7. Estimated Timeline & Priority Matrix](#7-estimated-timeline--priority-matrix)

---

## 1. Current Code Audit (Kya Abhi Hai aur Kya Missing Hai)

Codebase ko line-by-line audit karne par ye exact gaps mile hain jinhe ye plan solve karega:

| # | Current Issue in Code | Exact File / Location | Impact on Photographers |
|---|---|---|---|
| 1 | `gallery-photos` aur `gallery-thumbs` buckets `public = true` hain; gallery delete karne par storage files delete nahi hoti | `supabase/migrations/0003_storage.sql`, `GalleryList.tsx` | Expired/deleted client photos direct URL se hamesha accessible rehti hain |
| 2 | Paid Plus/Pro subscriber ka `SharePage` sirf `trial_ends_at` check karta hai (`current_period_end` nahi) → trial ke baad paid user block ho jata hai | `SnapFind/src/components/share/SharePage.tsx` (L31–42, L77) | Paid photographers share hi nahi kar paate |
| 3 | Gallery slug bina unique suffix ke banta hai (`title.toLowerCase().replace(/\s+/g, '-')`) | `SnapFind/src/components/share/GalleryList.tsx` (L33) | Do clients ki gallery ka naam same hone par 2nd gallery fail |
| 4 | Gallery banate waqt `expires_at`, `description`, PIN, studio branding, download toggle ka UI nahi hai | `GalleryList.tsx`, `SharePage.tsx` | Professional client delivery controls missing |
| 5 | Public gallery page par single/ZIP download button nahi, select unselect nahi ho sakta, reload par selection gayab | `supabase/functions/gallery/index.ts`, `select-photo/index.ts` | Client photos download/sahi select nahi kar pata |
| 6 | Client ne kaunsi photos select ki — ye SnapFind app me dekhne ka koi UI/command nahi hai | `SnapFind/src/components/share/*`, `commands/share.rs` | Photographer ko manually client picks export karne padte hain |
| 7 | Thumbnail upload me EXIF orientation apply nahi hoti + poori full-res image RAM me decode hoti hai + sequential upload | `SnapFind/src-tauri/src/commands/share.rs` (L113–122) | Portrait photos sideways dikhti hain; 50MP photos par RAM spike; slow bulk upload |
| 8 | RAW (`.CR2/.CR3/.NEF/.ARW/.DNG`) aur HEIC/HEIF supported nahi hain | `SnapFind/src-tauri/src/utils/mod.rs` | DSLR/Mirrorless aur iPhone photos import/share hi nahi hoti |
| 9 | EXIF me camera/lens/ISO/shutter/aperture nahi padhe jate; share karte waqt GPS strip karne ka option nahi | `SnapFind/src-tauri/src/utils/exif.rs` | Camera metadata aur client privacy control missing |
| 10 | Share button sirf Library grid aur Import menu me hai (Search, Visual, Groups, Faces, Detail me nahi); QR Share Node.js 20+ maangta hai aur library selection se juda nahi | `App.tsx`, `PhotoSelectionBar.tsx`, `qr/sidecar.rs`, `SendPanel.tsx`, `ReceivePanel.tsx` | Workflow toota hua hai; client normal phone browser se QR transfer receive nahi kar sakta |

---

## 2. Target Architecture (Poora System Kaise Dikhega)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ SnapFind Desktop App (Tauri 2 · React 19 · Rust 2024)                        │
│                                                                              │
│  Local Library (SQLite + FTS5 + OCR + Local CLIP + SCRFD/ArcFace Faces)      │
│  ├─ Camera RAW Preview Extractor (utils/raw.rs — embedded JPEG, zero modify) │
│  ├─ HEIC/HEIF Decoder + EXIF Camera/Lens Reader + GPS Stripper               │
│  └─ Upload Queue (SQLite migration 011 — pause/resume/retry, 4x parallel)    │
│                                                                              │
│  4 Unified Share Entry Points (Library, Search, Groups, People/Faces, Detail)│
│  ├─ [1] Cloud Client Gallery (Supabase Private Storage / Optional BYOS R2/S3)│
│  │      ├─ Multi-Chapter Galleries (Haldi, Wedding, Reception...)            │
│  │      ├─ AI "Face-to-Gallery" Delivery (1-click client person share)      │
│  │      └─ Client Picks Dashboard (view, CSV export, Copy Selected Originals)│
│  ├─ [2] Studio Local Wi-Fi Browser Share (Pure Rust LAN server + QR — no app)│
│  ├─ [3] P2P Laptop-to-Laptop Transfer (QR / Rust core — optional)            │
│  └─ [4] Offline Copy to Folder / Pendrive (Custom rename rules + GPS strip)  │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │ HTTPS (TLS 1.3) / Local LAN Wi-Fi
┌───────────────────────────────▼──────────────────────────────────────────────┐
│ Client Experience (Kisi bhi Phone / Tablet / PC Browser — No App Needed)     │
│  ├─ Cloud Gallery Portal (Edge Functions `gallery` + `gallery-assets`):      │
│  │   Studio Logo/Branding · Optional PIN Gate · Chapters/Tabs · Watermark   │
│  │   Persistent Select/Unselect + Selection Limit · Single & ZIP Download   │
│  └─ Studio Wi-Fi Local Page (`http://<local-ip>:<port>`):                    │
│      QR Scan → Instant Full-Res View & Single/ZIP Download on Local Network │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Phase-wise Detailed Implementation Plan

---

### Phase 1: Gallery Bug Fixes, Security & Private Expiring Storage (1–2 Din)

**Uddeshya:** Existing gallery sharing flow ke saare bugs fix karna aur storage ko private + expiring banana.

#### 1.1 Frontend Bug Fixes & Gallery Controls
- **`SnapFind/src/components/share/SharePage.tsx`:**
  - Apne local `useAuth.ts` ke bajaye central `AuthProvider` (`useAuth` from `@/components/auth/AuthProvider`) se `entitlement` & `tier` read karo (local-only user ko clean sign-in prompt + email/password + Google + GitHub dono login options milenge).
  - `expired` check ko fix karo: `effectiveTier(entitlement) === 'free' && trialExpired` (paid `Plus`/`Pro` users kabhi "Trial expired" na dekhein).
  - `shareUrl` me `encodeURIComponent(selectedGallery.slug)` lagao.
- **`SnapFind/src/components/share/GalleryList.tsx` → `GalleryManager.tsx`:**
  - Unique slug generator: lowercase + ASCII-safe sanitize + 4–6 char random suffix (`wedding-a7f3`).
  - **"New Gallery" Form** me naye fields:
    - Title (required), Studio Name / Client Label (optional), Description (optional)
    - Expiry Preset: `7 days`, `15 days`, `30 days`, `Never`, ya `Custom date` (`expires_at` ISO)
    - Optional **Client PIN / Password** (4–8 digits/chars, client se sirf hash store hoga)
    - Toggles: `Allow Original Downloads`, `Enable Photo Selection` + `Max Selection Limit` (e.g. 30), `Watermark Preview`
- **`SnapFind/src/components/share/GalleryQr.tsx`:**
  - Hardcoded `'Copied'` / `'Copy link'` ko `useI18n()` (`share.copied`, `share.copyLink`) me move karo.
  - QR ko PNG image ke roop me **Download QR PNG** button add karo (photographer print card par chap sake).
- **`SnapFind/src/components/share/GalleryUpload.tsx`:**
  - Pre-selected paths aane par turant auto-upload karne ke bajaye **Preview & Confirm Screen** dikhao: total photos count, total size (MB/GB), warning for unsupported extensions, optional chapter name input, aur **"Upload N Photos"** button.
  - Upload finish hone par **"Copy Share Link"** aur **"Open Preview in Browser"** actions dikhao.

#### 1.2 Rust Upload Pipeline Fixes (`SnapFind/src-tauri/src/commands/share.rs`)
- `render_thumbnail_jpeg` me **EXIF orientation** apply karo (`crate::utils::exif::apply_orientation(img, crate::utils::exif::orientation(path))`) — portrait photos ke thumbnails ab sahi seedhe banenge.
- Decode se pehle `crate::utils::image::probe(src)` call karke `MAX_IMAGE_PIXELS` (50MP) aur `MAX_IMAGE_FILE_BYTES` (256MB) safety checks lagao (decompression bomb & OOM prevention).
- Full-resolution image ko bina zaroorat baar-baar decode karne ke bajaye `image::ImageReader::open(src)` se probe karke bounded memory decode karo.
- **Throttled Per-File Progress Event:** `gallery-upload-progress` event (max every 100ms, `AGENTS.md` rule) emit karo: `{ gallery_id, uploaded_count, total_count, current_file, failed_count, bytes_uploaded, total_bytes }`.
- **Bounded Concurrency:** `std::thread::scope` se max **4 concurrent uploads** (original + thumb per file) taaki 200 photos ka upload 3–4x tez ho, aur ek fail hone par batch abort na ho.
- **GPS EXIF Strip Option:** Upload request me `strip_gps: bool` option — jab true ho aur file JPEG ho, to JPEG se GPS EXIF IFD tag remove karke upload karo (photographer privacy control).

#### 1.3 Supabase Security & Private Storage (`supabase/migrations/0007_photographer_galleries.sql`)
- **Private Buckets + Signed Asset Access:**
  - `gallery-photos` aur `gallery-thumbs` ko `public = false` set karo (nayi migration me policy update).
  - Nayi Edge Function **`supabase/functions/gallery-asset/index.ts`** (`verify_jwt = false`, lekin gallery PIN session / active+unexpired check karti hai):
    - Request: `GET /functions/v1/gallery-asset?slug=<slug>&photo_id=<id>&size=thumb|full&token=<optional-pin-token>`
    - Check karti hai: gallery `is_active = true`, `expires_at` valid, agar PIN protected hai to valid HMAC `token` ho, `size === 'full'` aur `download=1` hai to `download_allowed === true`.
    - Supabase Storage se **60-second signed URL** generate karke redirect (`302`) ya direct stream karta hai. Isse gallery expire ya inactive hote hi **har direct photo link turant dead ho jata hai!**
- **Gallery Delete Cleanup (`supabase/functions/delete-gallery/index.ts`):**
  - Authenticated owner JWT verify karke pehle `gallery-photos` aur `gallery-thumbs` ke saare objects `storage.objects` se delete karti hai, phir `galleries` row delete karti hai — zero orphan public photos!
- **`tauri.conf.json` CSP Check:**
  - Verify `img-src` aur `connect-src` production CSP me naye storage/asset URLs allow hon, bina broad `*` lagaye.

---

### Phase 2: Client Portal Upgrade & Photographer Selections Dashboard (2–3 Din)

**Uddeshya:** Client ko professional gallery viewing + selection + download experience dena, aur photographer ko app ke andar hi client picks dekhne aur export karne ka UI dena.

#### 2.1 Public Client Gallery Portal (`supabase/functions/gallery/index.ts` + nayi functions)
1. **PIN Verification (`supabase/functions/gallery-verify-pin/index.ts`):**
   - Agar gallery par `password_hash` set hai, to `gallery/index.ts` pehle ek clean PIN entry screen render karta hai.
   - Client PIN submit kare → server `SHA-256(salt + pin)` verify kare → 24-hour valid **HMAC-SHA256 token** issue kare (`GALLERY_PIN_SECRET` Supabase secret) jo URL query / sessionStorage me store ho.
2. **Upgraded Gallery UI (`supabase/functions/gallery/index.ts`):**
   - **Branding Header:** Studio Name, Gallery Title, Custom Message, Cover Photo, Expiry countdown ("Available until 15 Jan 2026"), Photo count.
   - **Chapters / Tabs:** Agar photos me `chapter_name` hai (e.g. `All`, `Haldi`, `Wedding`, `Reception`), to filter tabs render hon.
   - **Watermark Mode:** Agar `watermark_enabled = true`, to thumbnail/lightbox par CSS diagonal overlay (`© Studio Name`) dikhe.
   - **Persistent Select / Unselect (`select-photo/index.ts` update):**
     - `select-photo` ab `{ gallery_id, photo_id, fingerprint, selected: true|false, client_name?, pin_token? }` accept kare.
     - `selections` table me `(gallery_id, photo_id, visitor_fingerprint)` par `UNIQUE` index + `is_selected boolean` update hoga (dobara select karne par duplicate rows na banein, unselect bhi ho sake!).
     - Page reload par client ki purani selected photos green (`Selected ✓`) restore hon (`GET /functions/v1/gallery-selections?gallery_id=...&fingerprint=...`).
     - Agar `selection_limit` set hai (e.g. 30), to UI bataye `12 / 30 selected` aur limit cross hone par softly roke.
   - **Download Original & Download All ZIP (`supabase/functions/download-zip/index.ts`):**
     - Har photo ke lightbox me **"Download Original"** button (sirf jab `download_allowed = true`).
     - Header me **"Download All (ZIP)"** button (sirf jab `download_allowed = true`) — Deno Edge Function streaming ZIP (`npm:fflate` / `npm:jszip`) return kare, ya bahut badi gallery (>500 MB) ke liye chunked ZIP (`Part 1`, `Part 2`) generate kare taaki Edge Function memory limit cross na ho.

#### 2.2 Photographer App me Gallery Detail & "Client Selections" Dashboard
- **Naye Rust Commands (`SnapFind/src-tauri/src/commands/share.rs` + `lib.rs`):**
  - `get_gallery_details(gallery_id, access_token)` → gallery settings + photo list + total selections count
  - `update_gallery_settings(gallery_id, access_token, settings)` → title, description, expires_at, is_active, download_allowed, selection_limit, pin, studio_name, watermark_enabled
  - `list_gallery_selections(gallery_id, access_token)` → grouped by client (`visitor_fingerprint`, `client_name`, `selected_at`, selected `photo_id`s, matched local `filename` + `storage_path`)
  - `delete_gallery_photo(gallery_id, photo_id, storage_path, thumb_path, access_token)` → storage + DB dono se delete
  - `export_selections_csv(gallery_id, access_token, dest_path)` → CSV / `.txt` report (`filename`, `chapter`, `client_name`, `fingerprint`, `selected_at`)
  - `copy_client_selected_originals(gallery_id, access_token, dest_dir)` → **sabse useful feature**: client ne jo photos select ki unke original files ko local SnapFind library se dhoondh kar `dest_dir/Client_Selected/` me byte-for-byte copy karo (existing `copy_rows_into` reuse karke — verified copies, originals untouched!).
- **Naye Frontend Components (`SnapFind/src/components/share/`):**
  - `GalleryDetailPanel.tsx` — 4 clean tabs:
    1. **Upload & Manage Photos** (photo grid, delete individual photo, set cover photo, assign chapter)
    2. **Settings & Branding** (expiry extend/revoke, PIN set/clear, download toggle, selection limit, watermark toggle, QR download)
    3. **Client Picks (Selections)** — cards showing har client ki selected photos, "Copy Selected Originals to Folder", "Export CSV", "Mark Gallery Final / Inactive".
  - `src/tauri/share.ts` aur `src/state/share.ts` (Legend-State store for active gallery, selections, upload queue) add karo.

---

### Phase 3: Fast Parallel Resumable Bulk Upload & Deep App Integration (2–3 Din)

**Uddeshya:** Photographers ke bade shoots (500–2,000 photos) bina ruke upload hon, aur SnapFind ke har view se 1-click share mile.

#### 3.1 Deep Share Integration Across the Whole App
- **`SnapFind/src/App.tsx` & `PhotoSelectionBar.tsx`:**
  - `PhotoSelectionBar` me **"Share"** click karne par chhota action picker aaye: **Cloud Client Gallery** ya **QR / Local Transfer**.
  - `SearchResults.tsx`, `VisualResults.tsx`, `GroupsPanel.tsx`, `FacesView.tsx`, aur `ImageDetail.tsx` sabme **"Select & Share"** / **"Share to Gallery"** button wire karo (ek hi pre-selected gallery picker modal `ShareToGalleryModal.tsx` reuse hoga).
  - **`Share a Folder` (Recursive + Chapters):** `App.tsx` ke `shareFolder` me `list_external_images` (jo sirf non-recursive 1,000 files tak tha) ki jagah naya recursive Rust command `collect_folder_for_gallery(folder, recursive, split_subfolders_as_chapters)` — subfolder names (e.g. `01_Haldi`, `02_Wedding`) automatically photo `chapter_name` ban jayenge!

#### 3.2 Background Resumable Upload Queue (Local SQLite Migration `011_gallery_upload_queue.sql`)
- **`SnapFind/src-tauri/src/db/migrations/011_gallery_upload_queue.sql`** + `CURRENT_VERSION = 11` in `db/migrations.rs`:
  - Nayi tables:
    - `gallery_upload_jobs (id, gallery_id, status, total_files, uploaded_files, failed_files, created_at, updated_at)`
    - `gallery_upload_items (id, job_id, local_path, filename, chapter_name, file_size, status, storage_path, thumb_path, error, attempts)`
  - Upload ab background job ban jata hai: app me kahin bhi browse karte raho, upload background me chalta rahega!
  - **Controls:** Pause, Resume (app restart hone par bhi pending items wahi se continue!), Cancel, Retry Failed Only, Duplicate Skip (SHA-256 / filename+size check within same gallery).

---

### Phase 4: Camera RAW & HEIC/HEIF Support + Photographer Local Utilities (3–5 Din)

**Uddeshya:** Photographers ke DSLR/Mirrorless cameras aur iPhone users ke formats directly support karna.

#### 4.1 HEIC / HEIF Support
- `SnapFind/src-tauri/Cargo.toml` & `SnapFind/src-tauri/src/utils/mod.rs`:
  - **Decision Point (AGENTS.md rule C2 — explicit dependency approval needed):** HEIC/HEIF decoding ke liye `libheif` binding (`libheif-rs` / `heic-decoder` ya macOS native + Windows WIC / libheif) integrate karna.
  - `SUPPORTED_EXTENSIONS` me `heic`, `heif` add karo aur `mime_type` me `image/heic` / `image/heif` add karo.
  - `every_supported_extension_is_decodable` test (`utils/image.rs`) ko update karke verify karo ki har platform (Win/macOS/Linux) par `.heic` decode pass ho.
  - Share/upload ke waqt HEIC photos ka web-compatible JPEG preview version generate ho sake (kyunki Chrome/bahut saare browsers `.heic` directly display nahi kar paate — client browser ke liye JPEG + optional original download!).

#### 4.2 Camera RAW Preview Extraction (`SnapFind/src-tauri/src/utils/raw.rs`)
- **Supported RAW Formats:** `cr2`, `cr3`, `nef`, `arw`, `dng`, `raf`, `orf`, `rw2`.
- **Approach:** `rawler` (ya embedded-JPEG extractor parser) use karke RAW file ke andar se:
  1. **Fast embedded JPEG preview** extract karo (full decode ki zaroorat nahi — 45MP RAW ka thumbnail 20–50ms me ban jata hai!).
  2. **EXIF metadata** (camera, lens, date, ISO, shutter, aperture) padho.
  3. Local DB migration `012_raw_and_exif_camera.sql` (`CURRENT_VERSION = 12`): `images` table me `camera_make`, `camera_model`, `lens_model`, `iso`, `aperture`, `shutter_speed`, `focal_length`, `is_raw INTEGER DEFAULT 0` columns add karo (ya existing `metadata` JSON me store karke indexed columns for fast filtering).
  4. **Important Rule:** RAW files kabhi convert/modify nahi hongi — original RAW disk par untouched rehti hai, aur share karte waqt photographer choose kar sakta hai **"Upload Full-Res JPEG Preview from RAW"** (default, browser-friendly!) ya **"Original File"** (Studio LAN / Copy).

#### 4.3 EXIF Camera Panel, GPS Stripper & Custom Rename Rules
- **`SnapFind/src-tauri/src/utils/exif.rs`:** `extract_camera_exif(path)` extend karo (Make, Model, Lens, FocalLength, FNumber, ExposureTime, ISO).
- **`SnapFind/src/components/image-detail/ImageDetail.tsx`:** Details section me Camera/Lens/ISO/Aperture/Shutter/Focal Length rows dikhao + **"Share This Photo"** button.
- **Copy & Export Rename Rules (`CopyPhotosDialog.tsx`, `commands/images.rs`):** Photographer template choose sake: `{original}`, `{date}_{original}`, `{prefix}_{seq:03}`, `{folder}_{seq:03}`.
- **Perceptual Duplicate / Burst Finder (`utils/phash.rs` + `BurstDuplicatesModal.tsx`):** 64-bit difference hash (dHash) se local near-duplicate / burst photos group karke dikhana (optional cleanup tool before gallery upload).

---

### Phase 5: Killer Differentiators — Face-to-Gallery AI Delivery & Studio Wi-Fi Browser Share (4–5 Din)

**Uddeshya:** Aise 2 unique features jo SnapFind ko market me alag khada karein aur Indian studio/wedding photographers ki daily problem solve karein.

#### 5.1 AI "Face-to-Gallery" Client Delivery
- SnapFind ke paas local **SCRFD + ArcFace** face search (`FacesView.tsx`, `commands/faces.rs`) pehle se implemented hai!
- **Naya Flow:**
  1. Photographer wedding/event folder import kare aur People/Face scan chalaye.
  2. `FacesView.tsx` me kisi bhi Person card (jaise `Bride`, `Groom`, `Guest #4`) ko kholne par naya button: **"Create Private Client Gallery from Person"**.
  3. Click karte hi:
     - Us person ki saari matched photos (current similarity threshold ke hisaab se) ek preview selection list me dikhen (photographer galat false-positive photos uncheck kar sake).
     - **"Create & Upload Gallery"** dabate hi ek nayi private gallery (title e.g. `Wedding — Bride`, expiry 30 din, optional PIN, selection enabled) bane aur sirf wahi filtered photos parallel upload ho jayen!
     - Photographer ko ek ready **WhatsApp message + Link + QR Code** mil jaye!
  - **Privacy Note:** Face embeddings hamesha 100% local PC par hi rehti hain — sirf selected photo files cloud gallery me upload hoti hain, biometric vectors kabhi device se bahar nahi jate!

#### 5.2 Zero-Cloud "Studio Local Wi-Fi Browser Share" (Pure Rust LAN Server — No Node.js!)
- **Problem jo solve hogi:** Studio me client saamne baitha ho aur use turant 2–5 GB full-resolution photos chahiye — na cloud upload ka time, na internet data kharch, aur client ke phone me SnapFind app ya Node.js ki zaroorat nahi!
- **Architecture (`SnapFind/src-tauri/src/lan_share/`):**
  - Lightweight Rust HTTP server (e.g. `tiny_http` ya `tokio::net::TcpListener` + minimal router — zero heavy dependencies).
  - Bind hota hai `0.0.0.0:<ephemeral-port>` par, sirf jab user **"Start Studio Wi-Fi Share"** dabaye, aur **"Stop"** ya app exit hote hi turant band ho jaye.
  - Security:
    - Random 6-char token / optional PIN required URL me (`http://<lan-ip>:<port>/s/<token>`).
    - Read-only access: **sirf wahi specific shared files/gallery** serve hoti hain (arbitrary filesystem read strictly blocked!).
    - Path traversal zero, range requests supported (video/large photo smooth download), CORS strict, auto-shutdown timer (e.g. 30 min inactivity).
  - Client apne phone ka camera QR code par maare → phone ke Chrome/Safari browser me seedha clean mobile-friendly page khule → full-res photos dekhe, select kare, ya single/ZIP download kare — **full Wi-Fi speed par (50–100 MB/s)!**
  - **Bonus:** Existing QR Transfer view me bhi **"Share via Local Wi-Fi Browser"** tab aa jayega, jisse bina Node.js 20+ wale clients bhi normal browser se transfer receive kar sakenge!

---

### Phase 6: Photographer Studio Plan, Storage Quotas & BYOS (R2 / S3 / Drive) (2–4 Din)

**Uddeshya:** Storage cost control karna aur professional photographers ko flexible storage + pricing dena.

#### 6.1 Photographer / Studio Plan & Server-Side Storage Quotas
- **Tier & Pricing (`src/lib/billing.ts`, `UpgradeDialog.tsx`, `create-payment-order`, `verify-payment`):**
  - Current tiers (`free`, `plus`, `pro`) ke saath **`studio`** (Photographer) tier add karo (ya `pro` ko studio limits ke saath upgrade karo):
    - **Free:** 1,000 local images, 0 cloud gallery storage (ya limited 100 MB preview demo)
    - **Plus (₹299/mo · ₹2,499/yr):** Personal library + 5 GB cloud gallery storage
    - **Pro (₹899/mo):** 25 GB cloud gallery storage, PIN + ZIP download
    - **Photographer Studio (₹1,299/mo · ₹11,999/yr — owner approve kare):** 150 GB cloud storage, unlimited galleries, zero watermark, custom studio branding, Face-to-Gallery, priority support
- **Server-Side Quota Enforcement (`supabase/migrations/0008_storage_quotas.sql`):**
  - `profiles` table me `storage_quota_bytes bigint`, `storage_used_bytes bigint default 0`, `monthly_download_bytes bigint default 0` add karo (aur `protect_billing_columns` trigger me inko protect karo taaki client inhe kabhi tamper na kar sake!).
  - `photos` insert/delete trigger automatically owner ka `storage_used_bytes` update kare.
  - Upload se pehle `share.rs` / `GalleryUpload.tsx` live usage bar dikhaye (`14.2 GB / 150 GB used`) aur quota cross hone par clear message de.

#### 6.2 Bring Your Own Storage (BYOS — Cloudflare R2 / S3 Compatible)
- **`SnapFind/src-tauri/src/commands/storage_backend.rs` + Settings → Sharing:**
  - Photographer Settings me choose kare:
    1. **SnapFind Cloud (Supabase Storage)** — default, zero setup
    2. **My Own S3 / Cloudflare R2 Bucket** — user apna `endpoint_url`, `bucket`, `region`, `access_key_id`, `secret_access_key`, `public_cdn_url` (ya presigned credentials) de.
  - Credentials desktop OS Keychain (`keyring`) me store hon — kabhi SQLite DB ya logs me plain na likhe jayen.
  - Jab BYOS selected ho, to Rust uploader `aws-sigv4` / `reqwest` PUT se seedha user ke R2/S3 bucket me upload kare (zero egress cost for SnapFind!) aur `gallery` Edge Function us bucket ki signed/CDN URL serve kare.

---

## 4. Database Schema Plan (Supabase + Local SQLite)

### 4.1 Supabase Migration: `supabase/migrations/0007_photographer_galleries.sql`
```sql
-- galleries upgrades
alter table public.galleries
  add column if not exists studio_name text,
  add column if not exists custom_message text,
  add column if not exists password_hash text,
  add column if not exists password_salt text,
  add column if not exists download_allowed boolean not null default true,
  add column if not exists selection_enabled boolean not null default true,
  add column if not exists selection_limit int,
  add column if not exists watermark_enabled boolean not null default false,
  add column if not exists cover_photo_id uuid;

-- photos upgrades
alter table public.photos
  add column if not exists sort_order int not null default 0,
  add column if not exists chapter_name text,
  add column if not exists exif_camera jsonb,
  add column if not exists checksum_sha256 text;

-- selections upgrades (select + unselect + client_name + dedupe)
alter table public.selections
  add column if not exists client_name text,
  add column if not exists is_selected boolean not null default true,
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists selections_unique_visitor_photo_idx
  on public.selections (gallery_id, photo_id, visitor_fingerprint);
```
*(Aur `0008_storage_quotas.sql` me `profiles.storage_quota_bytes`, `storage_used_bytes`, `monthly_download_bytes` + triggers.)*

### 4.2 Local SQLite Migrations (`SnapFind/src-tauri/src/db/migrations/`)
1. **`011_gallery_upload_queue.sql`** (`CURRENT_VERSION = 11`):
   - `gallery_upload_jobs` aur `gallery_upload_items` (resumable bulk upload queue).
2. **`012_raw_and_exif_camera.sql`** (`CURRENT_VERSION = 12`):
   - `images` table me `is_raw`, `camera_make`, `camera_model`, `lens_model`, `iso`, `aperture`, `shutter_speed`, `focal_length` columns + optional index on `camera_model` / `is_raw`.

---

## 5. Security, Privacy & Repo Rules Compliance (`AGENTS.md`)

Har phase me ye non-negotiable rules follow honge:
1. **Local-first intact:** Face embeddings, OCR index, local RAW files kabhi cloud par upload nahi honge — sirf user-selected share action par hi photos bahar jayengi, aur consent/preview screen hamesha dikhega.
2. **Zero secret leaks:** Supabase service-role key, `GALLERY_PIN_SECRET`, Razorpay secret, aur S3/R2 secret keys kabhi client code, repo, ya logs me nahi aayenge.
3. **Strict Storage Security:** Public bucket access hatakar time-limited signed URLs (`gallery-asset` Edge Function) — gallery expire/inactive hote hi assets unreachable.
4. **Main thread & Memory safety:** Saari nayi Tauri commands `async` + `spawn_blocking`; upload/import me per-file failure kabhi poora batch abort na kare; progress events max 100ms throttled; image decode se pehle 50MP / 256MB limit check.
5. **Tauri Capabilities & CSP (`capabilities/default.json`, `tauri.conf.json`):** Minimum required permissions (LAN server Rust process me chalega, webview se arbitrary port access nahi chahiye), CSP me sirf zaroori domains — har change ke baad smoke test.
6. **i18n (9 Locales):** Saare naye UI strings `en.ts` me add hokar saare 9 catalogs (`en`, `hi`, `ar`, `de`, `es`, `fr`, `he`, `ja`, `zh`) aur `i18n.test.tsx` parity test pass karne chahiye.

---

## 6. Testing, Verification Gates & Rollout Order

Har phase khatam hone ke baad ye verification commands run honge (`AGENTS.md` standard):
```bash
# From SnapFind/
npm run typecheck
npm run test
npm run lint
npm run format:check
npm run build
cd src-tauri && cargo fmt --check && cargo check && cargo test
```

### Test Coverage Per Phase
| Phase | Unit & Integration Tests (TS + Rust + Edge) | Manual / E2E Acceptance Criteria |
|---|---|---|
| **Phase 1** | `SharePage.test.tsx` (paid tier unblocked), `GalleryList.test.tsx` (unique slug + settings), `GalleryUpload.test.tsx` (confirm screen + progress), Rust `share::tests` (EXIF orientation, GPS strip, limits), Deno tests for `gallery-asset` & `delete-gallery` | Gallery expire/delete hone par purana direct URL 403/404 de; portrait photo ka thumbnail seedha dikhe; do same-title galleries bane |
| **Phase 2** | `GalleryDetailPanel.test.tsx` (Client Picks + CSV export), Deno tests for `gallery` PIN gate, `select-photo` unselect + limit, `download-zip` valid/inactive | Client phone browser par PIN daal kar photos select/unselect kare, ZIP download kare; photographer app me Client Picks dekhe aur "Copy Selected Originals" chalaye |
| **Phase 3** | `ShareToGalleryModal.test.tsx`, Rust `upload_queue` resume test (`011_gallery_upload_queue.sql`), recursive chapter splitter test | 200+ photos upload ke beech app band-kholne par wahi se resume ho; Search/Groups/Faces se direct gallery share ho |
| **Phase 4** | Rust `every_supported_extension_is_decodable` (HEIC), `utils::raw` fixture test (DNG/RAW embedded JPEG + EXIF), GPS strip test, custom rename test | Camera RAW folder import par 50ms/thumbnail speed; iPhone HEIC photo clean render; EXIF camera details panel dikhe |
| **Phase 5** | `FacesView.test.tsx` ("Create Gallery from Person" filter & uncheck), Rust `lan_share` HTTP server + path traversal block + auto-shutdown tests | 2,000 wedding photos me se 1 person ki photos ka private link bane; phone browser se studio Wi-Fi QR scan karke full-res photo download ho |
| **Phase 6** | `billing.test.ts` (`studio` tier + quota math), Deno `create-payment-order` / `verify-payment` / quota trigger tests | Storage usage bar exact dikhe; quota cross hone par upload clean block ho; R2/S3 BYOS test upload pass ho |

---

## 7. Estimated Timeline & Priority Matrix

| Priority | Phase | Kya Milega | Est. Time |
|---|---|---|---|
| **P0 (Sabse Pehle)** | **Phase 1** — Bug Fixes, Private Expiring Storage, Upload Speed & Orientation | Existing gallery sharing tikaak, fast, aur secure ban jayega | **1–2 Din** |
| **P0 (Core Value)** | **Phase 2** — Client Portal (PIN, ZIP Download, Persistent Select) + Client Picks Dashboard | Photographer-client ka poora proofing loop complete ho jayega | **2–3 Din** |
| **P1 (Workflow)** | **Phase 3** — Deep App Share Buttons + Recursive Chapters + Resumable Upload Queue | Bade shoots (500–2,000 photos) bina tension share honge | **2–3 Din** |
| **P1 (Camera Formats)** | **Phase 4** — Camera RAW + HEIC/HEIF + EXIF Camera Panel + GPS Strip | DSLR/Mirrorless aur iPhone photographers ki poori library chalegi | **3–5 Din** |
| **P2 (Unique Edge)** | **Phase 5** — Face-to-Gallery AI Delivery + Studio Local Wi-Fi Browser Share | Market me sabse alag & Indian photographers ka favorite feature | **4–5 Din** |
| **P2 (Scale & Revenue)** | **Phase 6** — Studio Plan + Storage Quotas + BYOS (R2/S3) | Sustainable storage cost aur photographers se revenue | **2–4 Din** |

> **Kul Anumanit Samay:** Agar step-by-step cleanly implement karein to **Phase 1 + Phase 2 milakar (~3–5 din)** me hi ek photographer apne clients ko professional, PIN-protected, expiring galleries bhej kar unki selections app ke andar dekh aur export kar payega! Uske baad Phase 3–6 sequentially add hote jayenge.
