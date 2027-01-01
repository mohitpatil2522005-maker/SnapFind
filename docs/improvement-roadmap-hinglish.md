# SnapFind Improvement Roadmap (Hinglish) — Sirf Text-Find Se Aage

**Date:** 2026-12-24 · **Base:** v0.2.0 (`main` @ `4ee1156`)
**Kaise banaya:** Live code audit (`SnapFind/`, `src-tauri/capabilities/`, `tauri.conf.json`,
migrations 001–012) + repo ke apne docs (`features.md`, `security-plan.md`,
`MISSING NOT IMPLEMENTED...md`, `improvement-plan.md`, `research-summary.md`) +
bahar ke competitors (Eagle, Immich/Ente, Glimpse, gyotaku, Kensaku, eSearch, Recall).

> **Ek line ka positioning:** SnapFind ko "OCR app" nahi banna hai. Banna hai —
> **"Private, cross-device memory search engine — tumhari photos/screenshots/docs me
> likha text, matlab aur dikhai dene wali cheez, sab kuch tumhare device par dhundho."**
> Eagle organize karta hai, Immich/Ente backup karta hai, Glimpse sirf Windows hai,
> Recall OS-locked hai. SnapFind ka khali hissa (wedge) hai: **bikri hui (bikhri)
> local library + Hindi/Hinglish + privacy + AI-assistant access.**

---

## 0. Implementation Progress (live — har step ke baad update hoga)

| Step | Kaam                                                                                                                                                                                                                                                                                                                                                            | Status                                | Verification                                                                                                                                                    |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | SQLCipher backend zinda karo: missing `KEYRING_SERVICE/USER` constants define kiye, galat `keyring::set_password/delete_password` free-functions ko keyring v3 `Entry` API se badla, `stored_db_passphrase()` ab keyring padhta hai (env fallback), `verify_db_passphrase` ko live connection par `PRAGMA key` chalane wale corrupt-karne-wale version se badla | ✅ Code done (`commands/settings.rs`) | ✅ **PR #27 CI par verify**: `cargo check --features encrypted` SUCCESS + default `cargo check` + `cargo test` + `cargo fmt` sab SUCCESS (Step 8 wala naya job) |
| 2    | Frontend encryption panel (Settings → Advanced): plain build par honest "DB unencrypted hai" copy, encrypted build par passphrase set/change + two-step remove, saare strings 9 locales me                                                                                                                                                                      | ✅ Done (`DbEncryptionSettings.tsx`)  | ✅ Vitest 4/4 naye tests + i18n parity 29/29 + typecheck clean                                                                                                  |
| 3    | Security CI gates: naya `.github/workflows/security.yml` (gitleaks, cargo-audit, npm audit high app+sidecar, weekly schedule) + maujooda `.github/dependabot.yml` ko extend kiya (sidecar npm lockfile + minor/patch grouping add; app/cargo/actions pehle se covered the)                                                                                      | ✅ Config done                        | ✅ YAML parse validated; pehla GitHub run pending                                                                                                               |
| 4    | CSP prod/dev split: production `csp` se localhost:1420 hata diya, dev ports sirf `devCsp` me                                                                                                                                                                                                                                                                    | ✅ Done (`tauri.conf.json`)           | ⚠️ `tauri info` ne config parse kiya; on-device smoke (Razorpay modal, WASM face search, QR camera) baki hai — AGENTS rule                                      |
| 5    | Input limits: search text ≤1000 chars + page limit ≤500 (`commands/search.rs` guard + unit test); image ≤50MP aur ≤256MB file size probe/thumbnail se pehle (`utils/image.rs` + unit test)                                                                                                                                                                      | ✅ Code done                          | ✅ `cargo test` PR #27 CI par SUCCESS (naye tests pass)                                                                                                         |

| 6 | **App Lock**: backend commands (`get/set/verify/clear_app_lock_pin`, salted stretched hash auth.rs se reuse, credentials reserved secret key, `delete_setting` helper) + frontend gate (`AppLockGate` main window par, idle auto-lock 0/1/5/15 min, fail-open sirf backend-na-hone par) + Advanced settings panel (set/change/disable-with-current-PIN, timeout select) — saare strings 9 locales me | ✅ Code done | ✅ Vitest: gate 3/3, settings 4/4, state 5/5, i18n parity pass; ✅ `cargo test` PR #27 CI par SUCCESS (pin-bounds + credentials round-trip tests pass). Honest limit: ye window-lock hai, encryption nahi |
| 7 | **Privacy Dashboard** (Settings → Advanced top): local library, Jina sending state, cloud OCR toggle, Supabase configured state, telemetry/crash, DB encryption, app lock — sab existing status commands/settings se, koi toggle nahi | ✅ Done (`PrivacyDashboard.tsx`) | ✅ Vitest 2/2 |
| 8 | **CI encrypted compile check**: `security.yml` me `cargo check --locked --features encrypted` job (perl + Tauri deps + sidecar stub) taaki Step 1 ka backend phir se silently na toote | ✅ Config done | ✅ PR #27 par **SUCCESS run** (encrypted backend compile hota hai); `cargo-audit` job ne pre-existing advisories pakdi — neeche note dekho |
| 9 | **Capability narrowing**: `fs:default` hata diya (frontend plugin-fs usage sirf readFile/writeFile/mkdir/readTextFile hai, explicits cover karte hain); `capabilities/default.json` description + AGENTS paragraph update | ✅ Code done | ⚠️ JSON valid; **on-device smoke baki hai** — Android folder import + backup import (About) device par test zaroor karein |

> **⚠️ cargo-audit finding (pre-existing, is PR se pehle se):** naya `security.yml` audit job chalte hi `Cargo.lock` me kuch RUSTSEC advisories mili — `serde_json` (RUSTSEC-2026-0194), `quick-xml` (RUSTSEC-2026-0195, RUSTSEC-2026-0187), `lopdf` (RUSTSEC-2026-0459), `libsqlite3-sys`. Is PR me **zero dependency changes** hain (Cargo.toml/lock diff khaali hai) — ye purane lockfile ki advisories hain jo pehle kabhi scan nahi hui. Fix owner ke machine par: `cargo update -p serde_json -p quick-xml -p lopdf -p libsqlite3-sys` phir `cargo test`; ya Dependabot ke cargo PRs merge karke. Tab tak audit job jaan-bujh kar RED rahega (chhupana sahi nahi).

**Agla queue (order me):** (a) App Lock biometric unlock (Windows Hello/Touch ID — platform plugin + device testing chahiye; PIN gate pehle se live hai),
(b) plaintext→encrypted **migration wizard** (purani library ko bina data khoye SQLCipher me convert karna — encrypted build + device par test chahiye),
(c) per-folder dynamic fs scope + capability/CSP on-device smoke,
(d) QR sidecar ka Node dependency khatm (Rust port ya Node runtime bundle — bada kaam),
(e) Privacy Dashboard me live network activity log (status snapshot pehle se live hai),
(f) code-signing certs + updater Minisign key — **ye dono owner credentials maangte
hain, isliye inke bina sirf code-ready rakh sakte hain, complete nahi.**
Uske baad Phase 1 (HEIC/video/scanned-PDF/duplicates) roadmap me pehle se detail me hai.

---

## 1. Aaj SnapFind Kahan Hai (sach, live code se)

**Majbootiyan (preserve karo, ye tumhari culture hai):**
Honest docs ("Planned ≠ Implemented"), 74 TS test files + 263 Rust `#[test]`,
FTS5 trigram + `in:/after:/before:/~/like:` syntax, local CLIP (009) + local
EmbeddingGemma meaning (010), face search (SCRFD+ArcFace), tags, smart collections,
smart capture, watched folders, PDF text-layer, backup JSONL, Jina hybrid RRF,
Supabase gallery sharing, QR (AlterSend) sharing, 9-language i18n, CI (festival +
typecheck + Rust) aur v0.2.0 me password-hash leak / path-safety / race fixes.

**Asli kamiyaan (code me verify ki hui):**

| #   | Kami                                                                                                                                                                          | Evidence                                                  |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| 1   | DB plaintext SQLite by default; SQLCipher sirf feature-flag ke peeche, passphrase sirf `SNAPFIND_DB_PASSPHRASE` env var se, koi UX nahi                                       | `Cargo.toml: encrypted`, `db/mod.rs` comment, MISSING doc |
| 2   | "Local-first" claim vs Jina (OCR text/photo bhejta hai) aur Supabase (photo upload) — consent granularity kamzor                                                              | `security-plan.md` re-audit note                          |
| 3   | Updater half-configured: `tauri.conf.json` me updater `active:true` par `pubkey:""` khaali; frontend wala sirf version-check hai, real in-place update nahi                   | `tauri.conf.json`, `src/lib/updater.ts`                   |
| 4   | Windows binary unsigned (SmartScreen), macOS notarization nahi; signing workflow secret-gated hai par certs configured nahi                                                   | `release.yml`, v0.2.0 notes                               |
| 5   | QR sidecar user machine par Node 20+ maangta hai — normal user par QR sharing fail                                                                                            | `externalBin: snapfind-qr-sidecar`, MISSING doc           |
| 6   | Capabilities abhi bhi broad: `fs:default` + `allow-read/write-file` + `allow-mkdir`; CSP me `'wasm-unsafe-eval'`, `unsafe-inline`, localhost dev ports prod me bhi            | `capabilities/default.json`, `tauri.conf.json` CSP        |
| 7   | Security CI adhura: `gitleaks` aur `cargo audit/deny` CI me nahi the (Dependabot app/cargo/actions ke liye pehle se tha, sidecar lockfile cover nahi karta tha); fuzzing nahi | `.github/workflows/ci.yml`                                |
| 8   | ~~Input limits kamzor jagah-jagah~~ **FIXED:** search text ≤1000 chars + page ≤500 (`commands/search.rs`), image ≤50MP / file ≤256MB (`utils/image.rs`), backup ≤64MB (`commands/backup.rs`) — sabke unit tests hain | `commands/search.rs`, `utils/image.rs`, `commands/backup.rs` |
| 9   | HEIC nahi (iPhone users ke liye deal-breaker), video nahi, scanned-PDF OCR nahi (sirf text-layer, scanned PDF name-only)                                                      | `SUPPORTED_EXTENSIONS`, `utils/pdf.rs`, MISSING doc       |
| 10  | GPU toggle settings me persist-only label hai, asal GPU path nahi (DirectML/CoreML/CUDA)                                                                                      | MISSING doc §1                                            |
| 11  | Device sync nahi (sirf `003_sync.sql` metadata + `get_sync_status`), mobile product flow nahi (Flutter app alag hai, desktop se juda nahi; `test:mobile` exit-1 stub)         | MISSING doc §1                                            |
| 12  | CLI nahi, MCP server nahi, PowerToys/Raycast/Spotlight integration nahi (code me 0 hits)                                                                                      | grep: `mcp/powertoys/raycast` = absent                    |
| 13  | Context exact cosine scan hai (meaning+CLIP), koi ANN nahi — 20k–50k library par dheere hoga                                                                                  | mig 009/010 comments                                      |
| 14  | Perceptual duplicate finder / burst grouping UI nahi (sirf exact SHA-256 dedupe)                                                                                              | —                                                         |
| 15  | Entity extraction (email/phone/amount/date) aur knowledge-graph nahi                                                                                                          | —                                                         |
| 16  | Backup JSONL plaintext hai — andar OCR text yani passwords/OTP bhi hain, koi encrypted backup format nahi                                                                     | `commands/backup.rs`                                      |
| 17  | Koi measured baseline nahi: OCR accuracy (CER per language), recall@5, 10k-image latency — sab unmeasured (repo khud kehta hai)                                               | `testing-plan.md`, MISSING doc §3                         |
| 18  | README me screenshots/demo nahi; pehli impression kamzor                                                                                                                      | README #screenshots                                       |

---

## 2. Security: Weak Points (Human Soch: "Laptop chori ho gaya to?")

**Threat model seedhi hai:** SnapFind ka DB asal me ek _text-diary_ hai — screenshots me
Wi-Fi password, OTP, bank SMS, Aadhaar/PAN photo, WhatsApp chat sab OCR ho kar DB me
baitha hai. Microsoft Recall ke saath exactly yehi hua tha: shuru me screenshots
predictable path par SQLite me bina encryption pade the, researchers ne dikhaya ki
sirf index padh kar password nikaal sakte ho, Microsoft ko Recall rokna pada, phir
Windows Hello + encrypted storage + opt-in ke saath wapas laya. **SnapFind ko wahi
galti repeat nahi karni.**

| Sev          | Weak point                                              | Real-world scenario                                                                                    | Fix (Phase 0)                                                                                                                                                                                |
| ------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Critical** | Plaintext DB + thumbnails + embeddings                  | Laptop/phone chori, repair shop, shared family PC — koi bhi `snapfind.db` khol kar saara OCR padh lega | SQLCipher default ON, passphrase UX + OS keychain (DPAPI/Keychain/Secret Service) + Windows Hello/Touch ID unlock, recovery-key print flow, plaintext→encrypted migration wizard (backup se) |
| **High**     | Koi App Lock nahi (PIN/biometric gate)                  | PC khula chhoda, koi SnapFind khol kar "password" search kar dega                                      | App Lock setting (PIN + biometric), auto-lock timeout, hide-sensitive-results toggle                                                                                                         |
| **High**     | Updater pubkey khaali + endpoint `update.snapfind.app`  | Ya to update kabhi nahi ayega, ya bina signature ke aaya to supply-chain attack ka darwaza             | Real `tauri-plugin-updater` + Minisign, key offline (YubiKey/GitHub secret nahi), taaki jab tak key owner ke paas hai update sign nahi ho sakta                                              |
| **High**     | Unsigned Windows/macOS builds                           | SmartScreen "Windows ne app ko rok diya" — maa/papa turant uninstall; malware bhi isi tarah dikhta hai | Windows Authenticode cert + macOS notarization; jab tak nahi, README me hash-verify steps screenshot ke saath                                                                                |
| **High**     | Broad `fs:*` capabilities + `opener:default`            | Webview XSS ho to file read/write aur external URL kholna aasan                                        | Scope sirf user-selected folders + appdata; `fs:default` hatao, per-folder dynamic scope; opener ko sirf kuch schemes par                                                                    |
| **Medium**   | CSP me `wasm-unsafe-eval` + `unsafe-inline` + localhost | onnxruntime-web ko zaroorat hai, par policy aur kamzor hoti hai                                        | `worker-src`/`script-src` ko model origin tak seemit karo, prod CSP se localhost hatao (build-time alag dev/prod config)                                                                     |
| **Medium**   | Backup export plaintext JSONL                           | "Backup le lo" bol kar user apni saari password-wali OCR duniya ek `.jsonl` file me de deta hai        | Encrypted backup format (`.snapfind-backup.enc`, passphrase/Age) + plaintext export par laal warning                                                                                         |
| **Medium**   | Face embeddings = biometric data, DB me plain           | GDPR/biometric rules, galat person match, bacchon ke chehre                                            | Face index alag encryption key, per-person delete, face search default OFF taaki opt-in saaf ho                                                                                              |
| **Medium**   | Model downloads (HF) mimic/poisoning                    | Tampered ONNX model = arbitrary code wasm me                                                           | Pinned revision + SHA-256 verify UI me dikhao, mismatch par hard-fail (abhi sizes verify hote hain, isko user-visible banao)                                                                 |
| **Medium**   | Jina/Supabase network boundary dhundli                  | User samjhega "sab local hai", asal me text/thumbnail cloud gaya                                       | Privacy Dashboard: per-feature consent, "kya bhej rahe ho" preview (thumbnail/text dikhao), network activity log, retention/deletion buttons                                                 |
| **Medium**   | Malicious files (image bomb, crafted PDF, QR peer path) | Kisi ne galat folder import karaya / QR se file bheji — parser crash ya path escape                    | Size/MP/page limits, timeout, fuzz targets (`cargo fuzz` image+pdf+query parser), v0.2.0 path fixes ko regression tests me lock karo                                                         |
| **Low**      | No secret-scan / cargo audit in CI                      | API key galti se commit = public                                                                       | `gitleaks` PR gate, `cargo audit`+`cargo deny`, Dependabot, `npm audit --audit-level=high` gate                                                                                              |

**Achhi baatein jo hai (burglar alarm pehle se laga hai):** v0.2.0 me password-hash
leak band, reserved settings keys, auth deep-link sirf `snapfind://auth/callback`,
system-folder path guard, newer-schema DB reject. Inko tests me lock rakho — security
sprint me inka regression test-suite banao, warna fix dheere-dheere wapas kharab hoga.

---

## 3. Competitors Se Seekho (copy nahi, samjho)

### GitHub / niche local-first friends (tumhare sabse kareeb)

| Project                    | Unse kya seekhna hai                                                                                                                                                                                | SnapFind me hai?                                                |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| **Glimpse** (Windows, MIT) | Windows native OCR, GPU DirectML CLIP, PowerToys Command Palette extension, 64 img/s OCR, 1.8ms search — **speed hi marketing hai**                                                                 | Speed numbers nahi; PowerToys integration nahi                  |
| **gyotaku** (GPL)          | CLI pura (`search/ocr/stats/index/watch`), 37MB idle RAM, 120ms summon, burst grouping (pHash+OCR overlap), Ctrl+Z trash-undo, systemd service                                                      | CLI nahi; burst grouping nahi                                   |
| **Kensaku** (MIT, Tauri)   | **MCP read-only agent access**, 3 OCR engines selectable, scanned PDF page-by-page OCR, natural-language intent → filter chips, `.gitignore` respect, sensitive-path default-deny, CJK tokenization | MCP nahi; intent compiler nahi; scanned PDF nahi                |
| **eSearch** (GPL)          | Capture toolkit: scrolling screenshot, pin overlay, screen-translate, Anki export, proofreading editor — par ye feature-creep ka jaal bhi hai                                                       | SnapFind capture basic hai (achhi baat hai, recorder mat banao) |
| **FrameScout**             | Video scene-detection frames + OCR, SigLIP 2, smart folders                                                                                                                                         | Video nahi; SigLIP nahi (CLIP hai)                              |
| **ocr-image-search**       | Entity extraction (PERSON/ORG/DATE/EMAIL/URL/MONEY) + **knowledge graph** co-occurrence view                                                                                                        | Entity/graph nahi                                               |
| **SnapSearch**             | Har image ka **caption** bana kar search karna ("blue chart" jaisi queries) — OCR-text se aage "image me hai kya"                                                                                   | Caption index nahi (CLIP visual kuch had tak cover karta hai)   |

### Bade khiladi (ecosystem se ladna hai, features se nahi)

| Competitor                                                       | Unki taakat                                                                                                                                   | Unki kamzori = tumhara mauka                                                                                                                              |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Eagle** ($34.95 one-time) / **Billfish** (free)                | Designers ke DAM: color/shape search, rating, notes, browser clipper (drag-save), nested tags, duplicate finder, font manager, plugins        | Ye "organize" karte hain, "dhundho" nahi. Tum search-engine ho. Unse organize-lite (color, rating, notes, clipper) lo, DAM mat bano                       |
| **Immich** (~120k stars), **PhotoPrism** (~40k), **Ente** (~29k) | Mobile auto-backup, NAS/self-host, web access, albums, map, video, RAW/HEIC — aur **Ente E2E encrypted** hai, server photo padh hi nahi sakta | Ye photo-backup hain, tumhari library PC folders me pehle se hai. Unse ladna server-cost ka kuan hai. **Index-only encrypted sync** lo, photo-upload nahi |
| **Google Photos / Apple Live Text**                              | Zero setup, phone ecosystem, hamesha on                                                                                                       | PC ke purane folders, WhatsApp downloads, pen-drive — wahan ye nahi pahunchte. Tum wahi ho                                                                |
| **Microsoft Recall**                                             | OS-level continuous capture, timeline, Windows Hello lock, app-exclusion list                                                                 | Sirf Copilot+ Windows, privacy controversy. Tumhare liye seekh: **lock + exclusion + retention** hi trust hai                                             |
| **ABBYY / Adobe**                                                | Pro OCR accuracy, document workflow                                                                                                           | Mehenga, document-centric. Tum casual+screenshot user ke liye ho                                                                                          |

**Market sach:** Idea original nahi hai (repo ki `research-summary.md` khud bolti hai).
Jeet execution + wedge se milegi: **Windows+macOS+Linux+Android ek saath, Hindi/Hinglish
OCR, MCP/CLI for AI era, aur grocery-bill se lekar OTP tak sab kuch dhundhne wala
bharosa.**

---

## 4. Real Human Ki Tarah Socho — Aaj User Fasega Kahan?

1. **"Mom ko app diya, SmartScreen bola 'Windows ne rok diya' — uninstall kar diya."**
   Unsigned binary = adoption ki deewar #1.
2. **"iPhone se HEIC photos import kiye, aadhe gayab."** HEIC nahi hai to
   sabse bada photo source hi band hai.
3. **"WhatsApp wali blurry receipt me ₹1,499 ko OCR ne ₹21499 padha, search fail."**
   Correction editor nahi hai to user khud theek bhi nahi kar sakta.
4. **"Laptop repair shop me diya, saara search history khula rakha tha."**
   Plaintext DB + no app-lock = real darr, khaas kar India me shared devices aam hain.
5. **"Phone par hai, PC par chahiye."** Sync nahi = main use-case adhoora. User
   foto PC folder me daalta hai, phone par nahi milta.
6. **"20,000 screenshots me same window 40 baar hai, result bhar gaya."**
   Burst/duplicate grouping nahi to relevance mar jata hai.
7. **"Model download 400MB — ghar ka data pack khatm."** Download-all me kya-kya
   ja raha hai, kitna lagega, kab rukna hai — control user ke paas hona chahiye
   (per-model toggle + size + resume).
8. **"QR se bhejna tha, dusre PC par Node nahi mila, feature fail."** Sidecar Node
   dependency = QR feature asal me aadha hai.
9. **"AI assistant (Claude/Cursor) se poochna tha 'meri railway ticket dhundho'."**
   MCP/CLI nahi to 2026 ka user wahan rukta hai.
10. **"OTP wala screenshot search me aaya, shoulder-surfing ho gaya office me."**
    Sensitive-result masking (blur/lock) chahiye — India use-case special hai.

---

## 5. Detail Roadmap — Phase-wise Plan (kya, kyun, kitna bada, done kab)

### Phase 0 — Trust & Security Foundation (v0.3, "Safe Release") · Effort: bada par zaroori

_Goal: user aankh band karke apni asal library de sake._

1. **SQLCipher default ON + UX** — first-create par passphrase, OS keychain me key,
   Windows Hello/Touch ID/Face unlock, recovery key (print/download), plaintext DB
   ka migration wizard (pehle encrypted backup banake, phir switch). **Done jab:**
   bina key DB na khule, restart par biometric unlock, galat passphrase par saaf error.
2. **App Lock** — PIN/biometric gate, auto-lock (1/5/15 min), sensitive search
   results par lock/blur option (OTP/password pattern detect → mask).
3. **Real updater** — `tauri-plugin-updater` + Minisign pubkey, signed manifests,
   rollback. Jab tak nahi banta, `pubkey:""` wala half-config hatao ya frontend
   check ko hi official rakho (dhokha nahi).
4. **Code signing** — Windows Authenticode + macOS notarization pipeline (secret-gated
   hai, certs lo), SmartScreen reputation build.
5. **Security CI gates** — `gitleaks`, `cargo audit`, `cargo deny`, Dependabot,
   high-audit gate; image/PDF/query-parser fuzz targets.
6. **Capability narrowing** — user-selected folders ka dynamic fs scope, `fs:default`
   hatao, prod CSP se localhost hatao.
7. **Sidecar death-row se bahar** — Node bundle karo (Tauri resource) YA QR ko Rust
   me port karo. **Done jab:** bina Node wali clean Windows par QR transfer chal jaye.
8. **Input limits + encrypted backup** — **Input limits DONE:** search ≤1000 chars /
   page ≤500, image ≤50MP / ≤256MB, backup ≤64MB with tests. **Pending:** PDF
   timeout/page limit, deliverable encrypted backup format, plaintext warning on export.
9. **Privacy Dashboard** — Jina/Supabase consent per-feature, "kya jayega" preview,
   network log viewer, telemetry off-by-default ki guarantee test.

### Phase 1 — Poori Library Import Karo (v0.4, "Sab Kuch Andar") · Effort: bada

_Goal: user ki asal zindagi (phone + WhatsApp + documents) bina rukavat index ho._

1. **HEIC/HEIF** (libheif decision) + AVIF; iPhone Live Photo ka poster frame.
2. **Scanned PDF OCR** — page rasterize karke OCR (Kensaku style, page limit + timeout).
3. **Video ingestion (lite)** — scene-detection frames nikaal kar OCR+CLIP (FrameScout
   style), audio-speech transcript Phase 2 me. "Video me wo slide kab aayi?"
4. **Docs indexing** — `.docx/.pptx/.xlsx/.txt/.md/.zip` text extraction; SnapFind
   sirf image-search se **file-memory-search** banega.
5. **Watch folders sahi karo** — recursive watcher, OneDrive/iCloud/Google Drive
   placeholder **name-only index (hydrate kabhi nahi)**, `.gitignore` respect,
   sensitive folders (browser profile, `.ssh`, password-manager vaults) default-deny
   list UI ke saath.
6. **Duplicates + bursts** — pHash duplicate finder (Eagle style) + screenshot-burst
   grouping (ek hi app window ke versions ek card me, count badge, expand karo).
7. **Organize-lite** — dominant-color search/filter, star rating, per-image notes,
   nested tags, bulk tag-edit, export par rename-rules. (Smart Collections pehle se
   hain — unhe templates ke saath discoverable banao: Receipts, Tickets, OTPs, IDs.)
8. **OCR correction editor** — galat text theek karo, bbox highlight rotated photos
   par verified, region-copy pehle se hai usko polish karo.

### Phase 2 — Dimag Wala Search (v0.5, "Matlab Samjho") · Effort: medium-bada

_Goal: exact word nahi pata tab bhi sahi result, pehli baar me._

1. **Benchmarks publish karo** — corpus banao (100 screenshots, receipts, Hindi-mixed,
   WhatsApp blur) aur CER + recall@5 + latency p95 (10k images) CI/report me daalo.
   Bina measurement ke "accuracy" marketing jhoot hoga.
2. **OCR engine choice + Linux parity** — OS OCR (Windows/macOS/Android) ke saath
   PaddleOCR (PP-OCRv6) fallback/selectable, language-routing (Devanagari models).
   **Done jab:** teeno desktop OS par ek hi quality-bar test pass ho.
3. **SigLIP 2 evaluation** — CLIP ViT-B/16 (392MB, English-centric) vs SigLIP 2
   multilingual (Hinglish queries: "neele rang ki building wali photo"). Chhota
   model jeete to migrate, nahi to CLIP rakho — data se faisla.
4. **Caption/object auto-tags (on-device)** — SnapSearch ka GPT-caption idea, par
   local chhote VLM se optional pack; "image me kya hai" bhi searchable.
5. **Entity chips + Knowledge Graph lite** — OCR se EMAIL/PHONE/AMOUNT/DATE/URL
   nikaal kar filter chips; v2 me co-occurrence graph (kis image me kaun banda/org).
6. **Natural-language intent** — "pichle hafte wali railway ticket" type karo →
   saamne chips banein (date filter, tag) jinhe hata/edit kar sako (Kensaku style).
7. **Near-match folding second-pass** — 0↔O, 1↔l, 5↔S, m↔rn jaise OCR look-alikes
   sirf tab jab exact result kam aaye, actual text se verify karke (Glimpse method).
8. **ANN jab scale mange** — 20k+ vectors par sqlite-vec/HNSW + SIMD scan; pehle
   benchmark, phir index.
9. **GPU asal me** — DirectML (Windows) / CoreML-MPS (macOS) / CUDA (Linux) auto-fallback
   CPU par. Fake toggle hatao ya asal banao — beech wala jhoot sabse bura hai.

### Phase 3 — Ecosystem (v0.6, "Jahan User Hai Wahan SnapFind") · Effort: medium

_Goal: app kholne ki zaroorat hi kam kar do._

1. **CLI** — `snapfind search "invoice" --json`, `ocr <file> --boxes`, `index <folder>`,
   `stats` (gyotaku/Glimpse pattern). Devs aur scripts ke liye darwaza.
2. **MCP server (read-only)** — Claude/Cursor/ChatGPT type agents tumhari library
   local search kar sakein, bounded results, default OFF, explicit enable + audit log.
   **2026 me yehi sabse bada differentiator hai — Kensaku ke paas hai, bade khiladiyon ke paas nahi.**
3. **OS integrations** — Windows PowerToys Command Palette + Windows Search,
   macOS Spotlight/Raycast/Alfred, Linux launcher (KDE/GNOME). Global hotkey to hai
   hi, ab doosron ke search box me bhi SnapFind.
4. **Browser clipper + share-sheet** — Chrome/Edge extension: page ki image drag
   karke save (tags ke saath); Android/Windows share target se seedha import.
5. **Cross-device encrypted sync (index-only)** — original photos device par hi rahein;
   OCR text/tags/vectors E2E-encrypted sync hon (Ente wala zero-knowledge model:
   server kabhi padh hi na sake). Pehle LAN/QR sync (AlterSend par), phir optional cloud.
6. **Mobile faisla: ek stack** — Flutter app aur Tauri-Android dono rakhna matlab
   aadha-aadha. Ek ko chunna padega: Flutter (agar mobile-first UX chahiye) YA
   Tauri mobile (agar desktop code-share chahiye). Faisle ke baad: share-sheet import,
   WorkManager/BGProcessingTask background indexing, battery-aware scheduling.
7. **Timeline + Map views** — calendar strip (date-grouped saari library) aur
   EXIF-GPS map (opt-in privacy ke saath) — Google Photos walo ki aadat hai.

### Phase 4 — Paisa & Team (v1.0 ke baad) · Effort: medium, par pehle nahi

1. **Freemium saaf karo** — Free: 1,000 images, local search. Plus (~₹199–299/mo ya
   ₹1,499/yr India pricing): unlimited, sync, encryption, sabhi OCR languages,
   smart collections zyada. Lifetime plan mat do (repo khud warn karta hai —
   indexing/AI cost recurring hai, lifetime = ghata).
2. **Razorpay live** (keys owner ke paas hain) — webhook, refund/cancel portal,
   entitlement server-check (frontend flag par bharosa nahi).
3. **Pro/Team** — shared folders (freelancer use-case), audit log, invoice/receipt
   extraction export (CSV), API keys CLI/MCP ke liye.
4. **Web viewer (sirf apni library, local server)** — Immich jaisi full server mat banao;
   LAN par "phone browser se PC library dekho" lite mode pehle.

### KYA NAHI BANANA — Scope Taal Dene Wale Feature (honest list)

- ❌ Screen recorder, scrolling screenshot, video editor (eSearch ka jaal — tum
  search company ho, capture company nahi)
- ❌ "AI Chat with your photos" gimmick pehle — chat baad me, sirf citations
  (exact image+highlight) ke saath, aur wo bhi local model se
- ❌ Cloud photo backup (Immich/Ente se takkar = server cost + trust war) —
  index-sync karo, photo-upload nahi
- ❌ Social feed, sharing-bazaar, ads — privacy brand mar jayega
- ❌ Fake toggles ("GPU on" jo kuch na kare, "encrypted" jo plain ho) — SnapFind
  ki sabse badi taakat honest docs hain, use mat todo

---

## 6. Success Kaise Napenge (vanity metrics nahi, kaam ke numbers)

| Metric                                                          | Target (12 mahine)                                      | Kyun                                          |
| --------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------------- |
| First-search success (onboarding me 2 min me pehla sahi result) | >80% beta users                                         | Activation hi sab kuch hai                    |
| Weekly successful finds per active user                         | >5 ("did this help?" button se napo)                    | Download nahi, dhundhna asliyat hai           |
| OCR CER (English screenshot / Hindi mixed / receipt)            | <5% / <12% / <8% corpus par                             | Quality ka jhoot khatm                        |
| Search latency p95 @ 10k images                                 | <100ms text, <300ms hybrid                              | Glimpse ke 1.8ms se compare karne layak banna |
| Indexing throughput                                             | >20 img/min purane laptop par, progress + pause hamesha | "50k photo index kab hoga" darr khatm         |
| Crash-free sessions                                             | >99.5% opt-in telemetry se                              | Trust                                         |
| Security: critical vuln open                                    | 0, release gate par gitleaks+audit clean                | Recall-wali galti nahi                        |
| Support me "SmartScreen roka" tickets                           | signing ke baad ~0                                      | Pehli impression                              |

---

## 7. Meri Seedhi Salah (ek developer dusre ko)

1. **Agla version (v0.3) feature nahi, bharosa lao:** SQLCipher + App Lock + signing +
   Sidecar-Node khatm. Ye sexy nahi hai, par yehi woh cheez hai jo decide karegi ki
   log apni asal (password-wali) library denge ya nahi.
2. **Phir library poori karo (HEIC/video/scanned-PDF/duplicates)** — kyunki user ki
   asal duniya text-image se badi hai.
3. **Phir MCP/CLI se AI-era me ghuso** — ye woh ek feature hai jo Glimpse (Windows-only),
   Eagle (no OCR search core) aur Google (cloud) teeno ke paas nahi hai, aur 2026 ke
   devs/creators isi par SnapFind ko "motor" bana lenge.
4. **Mobile ek stack par lao aur sync index-only E2E rakho.** Photo-upload wali ladai
   mat lado.
5. **Har claim ke peeche number rakho:** benchmark corpus banao, numbers README me
   likho. Honest docs tumhari pehchan hai — competitors se tez hona zaroori nahi,
   sachcha aur tez hona zaroori hai.
