1) Bilkul Missing (code hi nahi hai abhi)
Device sync (PowerSync client) — sirf 003_sync.sql metadata + get_sync_status readiness command hai; asal sync client/protocol bana hi nahi hai. Owner ka PowerSync instance milega tabhi shuru hoga.
Local EmbeddingGemma inference — DONE (commit eec5756). Multi-file q8 registry (onnx-community/embeddinggemma-300m-ONNX: 4 model files + tokenizer), ORT-web engine (externalData, numThreads=1), migration 010 (local_meaning_embeddings), Rust injection in search (query_embedding → meaning channel, no cloud key needed), MeaningSearchWindow UI, i18n ×9. Tests: engine 5/5, model-downloads 7/7, local-meaning + search-meaning 12/12, Rust channel tests in db/search.rs (cargo test on dev machine se verify karein).
HEIC / video ingestion — pure-Rust HEIC decoder exist nahi karta; libheif native dependency ka decision pending hai. PDF sirf text-layer import hota hai, scanned PDF name-only rehta hai.
Auto-updater — tauri.conf.json mein updater plugin configured hi nahi hai.
Mobile clients (iOS/Android product flows) — deferred hain; test:mobile abhi bhi exit-1 stub hai.
Desktop driver e2e (tauri-driver/Appium) — sirf web-build smoke test hai; asal desktop shell ka e2e missing hai.
GPU inference selection — Settings mein toggle persist-only label hai, koi GPU path exist nahi karta.
2) Code Ready Hai, Lekin Owner Keys/Credentials Bina Live Nahi Chalega
Yeh sab is session mein behind-config bana diya gaya hai — bina keys ke graceful "not configured" state dikhta hai, fake implemented claim nahi hai:

Supabase project (URL + anon key) → cloud auth round-trip, gallery sharing, billing Edge Functions deploy, OAuth redirect allowlist (snapfind://auth/callback), password-reset email return path
Razorpay keys (Supabase secrets) → live payments; abhi payments_not_configured hai. Webhook, cancel/subscription portal bhi abhi missing hain
Jina API key → semantic/visual ranking ka live use
Azure endpoint (tumhara apna Edge Function deploy) → cloud OCR live use
Code-signing certs / Apple + Google accounts → signed releases, notarization, store submission
3) Partial — Kaam Karta Hai, Lekin Gaps Hain
SQLCipher encryption — feature ke peeche hai (--features encrypted), default build plain SQLite hai; build ke liye Perl chahiye, aur user-facing passphrase prompt abhi nahi bana (sirf SNAPFIND_DB_PASSPHRASE env var)
Billing — Razorpay soft Free tier (1000-image limit) shipped hai; hard paywall decision deferred hai, Stripe by design nahi hai
Tags — DONE: backend CRUD (7 commands) + UI dono complete. SearchFilters dropdown multi-select + inline tag manager (rename Enter/Escape, two-step delete), ImageDetail per-image tags (chips + add-existing + create-and-apply), search-by-tag filter Rust har channel mein (lexical, trigram, filename positional IN, semantic allowed_ids) — OR semantics, empty = off. Frontend SearchFilters.test 4/4; Rust test tag_filter_narrows_lexical_filename_and_semantic_channels (cargo test se verify karein).
Accessibility — axe automated tests hain, lekin manual NVDA/VoiceOver/TalkBack screen-reader passes aur contrast audit pending hain
i18n — 9 locales ke catalogs aa gaye (machine-assisted); native-speaker review pending hai
Legal — docs/PRIVACY.md/TERMS.md drafts ready hain; counsel review, publication, DPIA, store labels baki hain
Observability — local opt-in telemetry/crash capture hai; Sentry/Plausible uplink (DSN/accounts chahiye), metrics/alerts missing hain
Security extras — cert pinning, kuch input validators (50MB/500-char) abhi absent hain
QR sidecar — user ke machine par Node 20+ installed hona chahiye, warna nahi chalega; two-instance live transfer unverified hai
Linux Wayland capture missing hai (smart capture Windows/macOS par hai)
Unmeasured cheezein — OCR accuracy, Jina nDCG ranking quality, face-search perf at scale, perf benchmarks/coverage gates — code hai, measurements nahi
Documentation drift — DONE: contributing.md Rust 1.85+ MSRV + sidecar scripts, README/docs face-model names SCRFD/ArcFace (YuNet/SFace theek kiye), database.md refreshed to 001–010 (schema map, migration ledger, search contract, status), plus saare docs mein "CURRENT_VERSION = 6" claims → 10 sweep. Baaki: native review of docs prose (human task).
Summary: Core app (import → OCR → search → faces → CLIP → tags/backup) properly implemented aur tested hai. Jo baaki hai woh zyadaatar owner-side setup hai (keys, accounts, certs, legal review) — code unke liye ready hai. Asli coding gaps mein sync client, HEIC/video ingestion, auto-updater, desktop e2e, GPU path, aur SQLCipher passphrase UX hain (EmbeddingGemma aur tags ab done hain).

