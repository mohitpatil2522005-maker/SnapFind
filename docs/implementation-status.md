---
title: "SnapFind implementation status — docs vs code audit"
description: "Every plan in docs/ checked against source (initial audit 2026-12-15, updated 2027-01-01), with what was implemented in response and what remains blocked or deferred."
status: reference
last_updated: 2027-01-01
tags: [audit, status, roadmap]
---

# Implementation Status — docs vs code audit (initial 2026-12-15, updated 2027-01-01)

Method: each document in `docs/` (41 files) was read in full and its
concrete requirements checked against source code (`SnapFind/` app,
`SnapFind/src-tauri/`, `supabase/`). Code wins over doc labels
(`AGENTS.md` C5) — several plans' own status snapshots were stale in both
directions. Verdicts: **Implemented** (wired into the app),
**Partial** (usable path exists, gaps remain), **Missing** (no working
implementation), **Doc-only** (the document itself is the deliverable),
**Blocked** (needs owner accounts/keys/certs to complete).

## Per-document verdicts

| Doc | Verdict | Implemented (evidence) | Remaining gap |
| --- | --- | --- | --- |
| `plan.md` | Reference | Desktop core, search, OCR queue, faces, visual groups, Jina, sharing, capture all real | §3 labels updated for trigram, advanced syntax, billing, Azure, e2e/axe (2026-12-15) |
| `accessibility-plan.md` | Partial → improved | Radix focus, Ctrl+K, Enter/Esc, Ctrl+C copy, `role=status` regions | **This session:** arrow-key grid nav, polite result-count live region, slider `aria-valuetext`, reduced-motion CSS, axe-core gate test. Still missing: manual NVDA/VoiceOver/TalkBack passes, contrast audit |
| `ad-copy.md` | Doc-only (marketing) | Core claims true (local search, highlights, filters, dedupe) | HEIC/PDF unsupported; testimonials/landing absent by design |
| `architecture.md` | Implemented | Tauri/React/Rust/SQLite layers, IPC registry, queue recovery (`recover_interrupted_ocr_jobs`) | Event name is `index-progress`, not `import-progress` (doc fix pending trivial) |
| `auth-gate-plan.md` | Partial (superseded) | Gate, email sign-in/up, verify/resend, local-only + local accounts | **This session:** password reset + recovery state. OAuth deep link + keychain storage + delete-account code shipped in session 2 (dashboard allowlist + Edge Function deploy remain owner steps); suspended/offline states still absent |
| `billing-plan.md` | Partial (provider changed) | Razorpay (not Stripe): plans, Edge Functions, 3-day trial, upgrade dialog mounted, Free 1000-image limit enforced, Account plan row | **This session:** Supabase 0006 trigger stops clients writing their own tier. Blocked: Razorpay keys in Supabase secrets. No webhook/cancel/subscription portal |
| `contributing.md` | Implemented | Conventions/scripts accurate; Rust 1.85+ MSRV; sidecar scripts documented | Native review of docs prose still a human task |
| `database-plan.md` | Historical | 001–006 schema, FTS5 triggers, dedupe | Tags commands + backup/restore JSONL + maintenance (ANALYZE/VACUUM/retention) + SQLCipher feature shipped across sessions; PowerSync schema still absent |
| `database.md` | Implemented | Matches code 001–012, FTS gotchas, tag + local-model channels in search contract | Refreshed 2026-12-30 for migrations 011–012 and `CURRENT_VERSION = 12` |
| `deployment-plan.md` | Partial | Windows NSIS + Android APK builds (`build:release` / `build:apk`), CI checks, `release.yml` (tag/manual Windows+APK, signing-secret gated) | Updater plugin registered with endpoint but `pubkey` empty; signing still blocked on owner certs; duplicate `portable.exe`/`setup.exe` aliases removed |
| `design-plan.md` | Historical proposal | Core promise shipped (import → OCR → highlighted search) | HEIC/PDF, mobile MVP, sync, benchmarks all absent/deferred |
| `face-search.md` | Implemented | SCRFD-10G + ArcFace local pipeline, People clustering, 18 IPC commands, opt-in default off | Model licence review is a legal task; perf unverified at scale |
| `feature-screenshot-suggestions.md` | Implemented | 3-suggestion name-before-save, watcher, background upgrade | Linux Wayland capture; perf targets unmeasured |
| `features.md` | Reference-only | Competitor research (Glimpse = external inspiration, not copied) | `after:` month-only dates **implemented this session**; `~`/`like:` remain lexical fallbacks; trigram **implemented this session** |
| `first-run-auth-and-model-setup-plan.md` | Implemented | Gate + model dialog + Advanced Jina relocation; EmbeddingGemma downloads and runs locally | GPU selection still has no inference path (labelled persist-only toggle) |
| `i18n-plan.md` | Partial → improved | 9 locales (en/hi/ar/es/fr/de/ja/zh/he), Intl formatting, OCR-language suggestions, parity tests (29), bundled Devanagari font, lazy-loaded non-English catalogs | Still: native-speaker review; react-i18next mentioned in plan not used |
| `implementation-plan.md` | Historical | Weeks 1–9 desktop core shipped | iOS, SQLCipher, PowerSync, load tests, beta infra absent |
| `improvement-plan.md` | Partially executed | Phase 0 done; sidecar CI job exists; ImportReport errors surfaced; entry bundle ~755 kB after lazy-loading ONNX/QR/Supabase/locales; 8 Playwright E2E tests | **This session:** Phase 3 CSP set, `shell:allow-execute` removed, About plaintext disclosure, log rotation. Still: QR sidecar needs user Node, `exhaustive-deps` warn-level |
| `jina-semantic-search.md` | Implemented | Channels, RRF, rerank, consent gates, key filtering | Token-bucket/circuit-breaker absent; live round-trip blocked on user key; nDCG unmeasured |
| `legal-plan.md` | Partial → improved | Privacy-first architecture true | **This session:** `docs/PRIVACY.md` + `docs/TERMS.md` drafts written from real architecture. Still: counsel review, publication, DPIA, store labels |
| `login-signup-plan.md` | Partial (superseded) | Email auth, verify/resend, `get_auth_config` | **This session:** password reset. Still: OAuth deep-link (plugin + dashboard allowlist — Blocked), share LoginScreen trial copy |
| `login-signup-resolution-plan.md` | Partial | `get_auth_config`, AuthScreen flow, error codes | Same OAuth/reset residuals; **reset implemented this session** |
| `monetization-plan-hinglish.md` | Partial | Razorpay code + trial model per doc §§3/5/7 (soft Free tier chosen over hard paywall) | Blocked: Razorpay keys; hard-paywall decision contradicts doc default |
| `observability-plan.md` | Partial → improved further | Local file logging, telemetry/crash settings | **Session 2:** local telemetry (`record_telemetry_event`, allow-listed, settings-gated) + crash capture (scrubbed) shipped. Still: no Sentry/Plausible uplink (Blocked: DSN/accounts), metrics/alerts absent |
| `ocr.md` | Partial → improved | Win/macOS/Android engines, queue, recovery | **This session:** Linux Tesseract adapter (external binary), EXIF orientation applied to thumbnails/probe, 50MP guard on Tesseract path. Still: accuracy unmeasured; scanned-image PDFs index name-only (no rasterizer) |
| `onboarding-plan.md` | Implemented (compact) | 5-screen flow in `components/onboarding/` (Welcome→Privacy→Folders→First search→Done), resumable via `onboarding_step`, replay from About; folder step runs a real import, search step a real query | Activation metrics unmeasured (telemetry is local-only, see observability row) |
| `photo-management.md` | Implemented | Upload, modes, gallery paging, copy/groups, external browsing, history | Capability surface narrowed this session (shell removed) |
| `qr-sharing-integration.md` | Implemented | Vendored AlterSend sidecar, NDJSON bridge, 7 commands, bundle wiring | **This session:** sidecar killed on app exit (`ExitRequested`). Still: requires user-installed Node 20+; two-instance live transfer unverified |
| `research-summary.md` | Reference | MVP scope validated by shipped core | Business model enforcement = billing item; quality targets unmeasured |
| `search-subsystem.md` | Implemented | Commands, FTS channels, hybrid RRF, cursor paging | Trigram channel **added this session** (migration 007) |
| `security-plan.md` | Partial → improved | Local-first boundary, opt-in network features, RLS gallery | **This session:** CSP set, shell capability removed, Android `allowBackup=false`, entitlement-integrity trigger (0006), Dependabot added. Input limits now enforced (`commands/search.rs` text ≤1000 chars / page ≤500; `utils/image.rs` ≤50MP / ≤256MB; `commands/backup.rs` ≤64MB). Still: SQLCipher shipped behind `--features encrypted` (vendored OpenSSL needs Perl to build; passphrase via env) — default builds remain plaintext by design; cert pinning, encrypted backup format, cargo-audit/gitleaks absent |
| `semantic-search-jina.md` | Implemented | As `jina-semantic-search.md` | Stale `CURRENT_VERSION=4` claim corrected — schema is now `CURRENT_VERSION = 12` (migrations 001–012) |
| `settings-contract.md` | Partial | One routed window, all sections, IPC table | Autostart, OneDrive name-only indexing, parallel workers and cloud OCR toggle+endpoint are now wired to real behavior; GPU toggle remains labelled intent-only (no GPU inference path exists) |
| `settings-windows-plan.md` | Implemented | Hash routing, hub, model state machine, typed i18n | Same persist-only residuals as contract |
| `support-plan.md` | Partial → improved | FAQ content defined | **This session:** Settings → Advanced diagnostics export (scrubbed). Still: support channels/tracker not configured (owner task) |
| `sync.md` | Missing (by design) | `003_sync.sql` metadata only | **This session:** behind-config readiness command (`get_sync_status`) + secret-key filtering. Blocked: user's PowerSync instance; no client ships yet |
| `testing-plan.md` | Partial → improved | 529 TS tests (1 skipped) + 278 Rust tests, CI fmt/check/test/audit | `npm run test:e2e` passes 8 Playwright Chromium tests: `e2e/smoke.spec.ts` (2), `e2e/accessibility.spec.ts` (4: keyboard/focus, inline validation, sign-up axe, 320px overflow), and `e2e/mocked-shell.spec.ts` (2: local-only entry → onboarding → empty library → search → settings with mocked Tauri IPC, plus unlocked-shell axe scan). Still: native desktop Tauri-driver e2e, Appium (`test:mobile` exit-1 stub), perf benches, coverage gates |
| `visual-groups-and-image-search.md` | Implemented | Jina visual search, groups CRUD/clustering, header split | On-device CLIP index shipped in session 2 (webview inference + Rust cosine search, migration 009) as the offline counterpart; Jina visual search remains the default remote path |
| `README.md` (root) / `BUILD_GUIDE.md` | Accurate | Roadmap table honest; build scripts real; face model names corrected to SCRFD/ArcFace | — |
| `MASTER_PROMPT.md` | Degraded copy | — | Empty sections; `AGENTS.md` is authoritative (per its own header) |
| `prompts-figma-desing.md` | Reference | Design prompt; most components exist | Prompt overstates unbuilt surfaces (Revoke/Delete/Check-for-Updates) |
| `supabase-setup-hinglish.md` | Guide | Setup steps vs code largely accurate | Blocked: creating the actual Supabase project (owner) |
| `figma/` | Reference | Design assets folder | `docs/prompts-figma-desing.md` is the prompt source |

## Implemented in the 2026-12-15 session (one by one)

1. **Razorpay billing completed** (parallel WIP verified/finished): checkout
   dialog mounted, Free-tier 1000-image import limit enforced, billing
   tests; plus new Supabase migration `0006_entitlement_integrity.sql`
   (service-role-only tier writes) and pull-request template + Dependabot.
2. **Trigram fuzzy search** (migration `007_trigram.sql`, capability-guarded):
   substring + typo-tolerant channel verified by edit distance, fused via
   RRF at weight 0.6; quoted-phrase queries stay exact; month-only
   `after:`/`before:` dates. 7 new Rust tests.
3. **Privacy defaults + DB hygiene:** crash reporting defaults to opt-in
   everywhere (seed fix + migration `008_privacy_defaults.sql`), `page_size`
   pragma, 5 MB × 3 log rotation.
4. **QR sidecar lifecycle:** killed on `ExitRequested` (was orphaned).
5. **Security hardening:** strict CSP in `tauri.conf.json`;
   `shell:allow-execute` capability removed (unused by webview);
   Android `allowBackup=false`; About window discloses unencrypted DB.
6. **Diagnostics export:** Settings → Advanced builds a scrubbed,
   secret-free JSON bundle (support-plan/observability-plan).
7. **Password reset:** forgot-password flow with anti-enumeration notice
   and 30 s cooldown, `PASSWORD_RECOVERY` gate state, set-new-password
   screen (3 new tests). Deep-link return path remains blocked on the
   Supabase dashboard allowlist.
8. **EXIF orientation:** applied to thumbnails and probe dimensions
   (all 8 values pixel-tested) — phone photos no longer render sideways.
9. **Linux OCR:** Tesseract binary adapter with EXIF-oriented decode,
   50 MP guard, TSV word-box parsing, clear missing-binary error.
10. **Cloud OCR behind config:** opt-in fallback to the user's own Edge
    Function endpoint (`cloud_ocr_enabled`/`cloud_ocr_endpoint`),
    documented wire contract, Settings UI; local error stays authoritative.
11. **Device sync behind config:** `get_sync_status` readiness command +
    secret-filtered token setting. No client until an owner PowerSync
    instance exists (see `docs/sync.md`).
12. **Search/accessibility:** arrow-key card navigation, polite
    result-count live region, localized filters/results/cards,
    slider `aria-valuetext`, card focus rings + correct button semantics
    (axe nested-interactive fixed), reduced-motion CSS, axe-core test gate.
13. **Tags backend + UI:** full CRUD/attach/detach commands over the 002
    schema, tag filter dropdown with inline rename/delete, per-image tags in
    ImageDetail, and search-by-tag across every search channel (OR semantics).
14. **Legal drafts:** `docs/PRIVACY.md`, `docs/TERMS.md` from the real
    architecture (counsel review still required).
15. **E2E smoke:** Playwright web-build smoke replaces the exit-1 stub
    (`npm run test:e2e`), plus a CI `e2e` job.

16. **Session 2 (same day, follow-up pass):** Export-My-Data JSONL + transactional restore; proper `~` visual-only and `like:<id>` search semantics; DB maintenance at startup (ANALYZE/VACUUM/30-day retention); OneDrive placeholder skipping (name-only, never hydrated) + recursive watcher + excluded paths; reindex modes (`metadata|search-index|ocr|full`); OCR worker count wired to real threads (default 1); login-autostart plugin wiring; PDF text-layer import (`lopdf`, scanned PDFs name-only); OAuth deep-link return path (plugin + Android intent + PKCE handling; dashboard allowlist remains the owner's step); account deletion (Edge Function + local command + UI); OS-keychain session storage with localStorage migration; opt-in local telemetry + crash capture; i18n sweep (capture/detail/share/library surfaces) completing main-window coverage; `es/fr/de/ja/zh/he` catalogs + bundled Devanagari font + placeholder/pseudo-locale parity tests; compact onboarding flow with replay; smart collections (saved live searches, backend + panel UI); SQLCipher behind `--features encrypted`; release workflow; real-browser axe (contrast) e2e; on-device CLIP index (migration 009, webview inference, Rust cosine search, Visual settings card).

17. **Real-model CLIP verification (final pass):** downloaded the actual
    `Xenova/clip-vit-base-patch16` `onnx/model.onnx` (599,173,903 bytes) and
    ran `src/lib/clip/engine-verify.test.ts` against it. The opt-in test
    caught a real bug the mocked suites could not: the full CLIPModel graph
    requires `pixel_values`, `input_ids` **and** `attention_mask` on every
    run, so single-tower embeds failed. `engine.ts` now feeds dummy tensors
    for the unused tower plus a mask derived from the tokenizer's zero
    padding; the verify test mirrors that and asserts finite 512-dim
    `text_embeds`/`image_embeds`. The model registry sizes in
    `commands/models.rs` and `src/state/model-downloads.ts` were corrected
    from 391,000,000 to the exact 599,173,903 (the installed check is
    `downloaded >= total_bytes`, so the old value marked partial downloads
    installed).

18. **Session 3 (2027-01-01 hardening pass):** Removed duplicate desktop
    artifact aliases from the release pipeline (canonical outputs are only
    `snapfind.exe`, `snapfind_<version>_x64-setup.exe`, `SHA256SUMS.txt`).
    Split the IPC facade (`src/tauri/commands.ts` re-exports 9 domain modules
    under `src/tauri/commands/`) and extracted renderer state/effects into
    `src/hooks/use-app-controller.ts`. Reduced the production entry chunk from
    1,562.28 kB to ~755 kB (gzip ~205 kB) by lazy-loading ONNX Runtime, the QR
    library, the Supabase SDK, and non-English locale catalogs. Added a
    mocked-IPC Playwright shell flow and unlocked-shell axe scan (8 E2E tests
    total). Reconciled docs against source (input limits, release artifacts,
    E2E/a11y status, validation snapshot).

## Blocked on owner credentials / external setup

Exact items needed, in the order features unlock:

1. **Supabase project** (URL + anon key baked via env): cloud auth
   round-trip, gallery sharing, billing Edge Functions deploy,
   OAuth redirect allowlist, password-reset email return path.
2. **Razorpay keys** (`RAZORPAY_KEY_ID/SECRET` in Supabase secrets):
   live payments (`payments_not_configured` until then).
3. **Jina API key** (in-app setting): semantic/visual ranking live use.
4. **PowerSync instance** (endpoint + token): device sync client work.
5. **Azure** via the user's own Edge Function: cloud OCR live use
   (client + UI shipped; endpoint is the user's to deploy).
6. **Code-signing certs / Apple+Google developer accounts**: signed
   releases, notarization, store submission, auto-updater keys.

## Deferred by explicit decision (not silently dropped)

- **SQLCipher passphrase UX**: engine + env-var passphrase shipped behind
  `--features encrypted`; a user-facing passphrase prompt is future work.
- **Local EmbeddingGemma inference**: shipped — multi-file q8 registry,
  ORT-web engine, migration 010, Rust meaning-channel injection, and the
  MeaningSearchWindow UI (commit eec5756). GPU selection still has no
  inference path to select for and remains a labelled persist-only toggle.
- **Desktop (tauri-driver) e2e + Appium**: web smoke shipped; native
  driver e2e needs WebView2 driver setup per-OS.
- **Hard paywall** (`monetization-plan-hinglish.md` default): shipped
  behaviour is the soft Free tier (1,000-image limit, search keeps working).
- **HEIC/video ingestion**: no pure-Rust HEIC decoder exists and libheif
  is a native dependency decision; PDF text-layer import shipped instead.
