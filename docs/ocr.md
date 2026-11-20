# OCR Plan — Engines, Pipeline & Benchmarks

> **Purpose**: specify how pixels become normalized, searchable text on every
> platform. Queue/state ownership is in `architecture.md`; the destination
> schema is in `database-plan.md`; delivery weeks are in
> `implementation-plan.md` (Week 2).

---

## 1. Goals & non-goals

**Goals**
- Read text on-device by default — zero image uploads in normal use.
- One normalized result shape regardless of engine.
- Non-blocking, resumable, retryable background processing.
- Meet measurable accuracy and latency targets per language/script.

**Non-goals**
- Handwriting recognition on Free (Plus/Pro only).
- Semantic/visual search (not in MVP).
- Changing cloud OCR pricing or credit deduction (owned by billing work).
- Bundling large models in the desktop app; on-device engines are OS-provided.

---

## 2. Engine matrix

| Platform | Engine | Integration | Default languages | Handwriting | Notes |
|----------|--------|-------------|-------------------|-------------|-------|
| Windows | Windows OCR | `tauri-plugin-device-ai-apis` | en, hi | ❌ | Available on Windows 10+; no model download |
| macOS | Apple Vision | plugin → `VNRecognizeTextRequest` rev 3 | en, hi, 30+ | ❌ | Revision 3 requires macOS 13+ |
| iOS | Apple Vision | plugin → `VNRecognizeTextRequest` rev 3 | en, hi, 30+ | ❌ | Compare against Live Text parity |
| Android | ML Kit Text Recognition | plugin → ML Kit | en, hi, 15+ scripts | ❌ | Script-specific deps in `build.gradle.kts` |
| Linux | Tesseract | local process / `tesseract` crate | en, hi | ❌ | Requires `tessdata`; optional system package |
| Any (opt-in) | Azure AI Vision Read | `ocr/cloud.rs` + Edge Function | 20+ | ⚠️ | Paid, explicit consent, image deleted after processing |

Engine selection is centralized in `ocr/on_device.rs::platform_engine()` and
recorded verbatim in `ocr_results.engine` (`windows_ocr`, `apple_vision`,
`ml_kit`, `tesseract`, `azure_read`).

### Android script dependencies

```kotlin
dependencies {
    implementation("com.google.mlkit:text-recognition:16.0.1")
    implementation("com.google.mlkit:text-recognition-devanagari:16.0.0")
    implementation("com.google.mlkit:text-recognition-chinese:16.0.0")
    implementation("com.google.mlkit:text-recognition-japanese:16.0.1")
    implementation("com.google.mlkit:text-recognition-korean:16.0.0")
}
```

---

## 3. Pipeline

```mermaid
flowchart TD
  A[Claim job from ocr_queue] --> B[Load image via plugin ImageSource]
  B --> C[Preprocess: EXIF auto-rotate, downscale >50MP]
  C --> D[Platform engine recognizeText]
  D --> E[Normalize blocks + confidence]
  E --> F[compute_stats: avg/min confidence, words, lines, structured]
  F --> G[build_record → OcrRecord]
  G --> H[upsert_ocr into ocr_results]
  H --> I[FTS5 triggers update image_search]
  I --> J[complete_job + emit ocr-progress]
  D -->|error| K[build_record with error] --> L[fail_job + retry]
```

### 3.1 Preprocessing

1. Read EXIF orientation and rotate before recognition (`utils/exif.rs`).
2. Reject images >50 MP (documented limit; avoids OOM).
3. Keep aspect ratio; do not upscale small text beyond 2×.
4. For PDFs, rasterize page-by-page (up to 20 pages; Tesseract up to 6).

### 3.2 Normalized block contract

```rust
pub struct OcrBlock {
    pub text: String,
    pub bbox: [f64; 4],      // [x, y, w, h], normalized 0.0–1.0
    pub confidence: f64,     // 0.0–1.0; missing → 1.0
    pub language: Option<String>,
    pub reading_order: u32,
}
```

`full_text` is the engine's text when present; otherwise blocks are joined with
`\n` in reading order (`ocr/on_device.rs::normalize_result`).

### 3.3 Aggregate stats (`ocr/mod.rs::compute_stats`)

| Field | Rule |
|-------|------|
| `confidence_avg` | mean of block confidences; 1.0 when no blocks |
| `confidence_min` | min of block confidences; 1.0 when no blocks |
| `word_count` | whitespace-separated tokens in `full_text` |
| `line_count` | non-empty lines in `full_text` |
| `is_handwriting` | `false` until an engine reports handwriting (Plus tier) |
| `is_structured` | ≥3 lines each containing ≥2 numeric runs (receipt/table heuristic) |

---

## 4. Queue & concurrency

`ocr_queue` rows carry `priority`, `status`, `attempts`, `max_attempts = 3`,
`engine_override`, and timestamps. Screenshots get priority 10.

- `claim_next_job()` atomically picks `pending` jobs ordered by priority DESC,
  created_at ASC inside a transaction.
- Success: `upsert_ocr()` then `complete_job()`.
- Failure: `fail_job()` sets `pending` while `attempts < max_attempts`, else
  `failed`; `retry_failed_ocr()` resets attempts and re-queues.
- `OcrControl` atomics provide pause/resume without killing the worker;
  a stuck `processing` job is reclaimed on next launch.

**Events**: `ocr-progress` with
`{ status, processed, total, failed, current_file }`; statuses are
`started | processing | paused | done`. UI hook: `src/hooks/use-ocr.ts`.

---

## 5. Cloud OCR fallback (opt-in)

```text
User toggles cloud OCR (paid) and confirms batch
  → image uploaded to Supabase Storage (SSE-AES256, user_id scoped)
  → Edge Function calls Azure Read API (key in Vault, TLS 1.3)
  → text returned; Storage object deleted immediately
  → result stored locally, optionally synced (encrypted)
```

Rules: never upload without explicit per-batch consent; never retain the image
in Storage; failures remain local and retryable. Credits/pricing are a billing
concern and are not defined here.

---

## 6. Quality targets & measurement

| Metric | Target | Test set / method |
|--------|--------|-------------------|
| English printed text | ≥95% char accuracy | 100 screenshots + 100 receipts |
| Screenshot text | ≥98% | 200 synthetic screenshots with known ground truth |
| Hindi printed | ≥90% | 100 mixed Hindi/English images |
| Handwriting (Plus) | ≥70% | Clear handwriting samples only |
| OCR throughput | 500 screenshots <10 min | Background run, UI stays responsive |
| Corrupt/unsupported images | 0 crashes | Fuzz corpus, assert error + retryable queue row |
| Top-5 search recall | ≥85% | Labeled query→image set |

**Method**: normalize both ground truth and engine output (NFKC, collapse
whitespace, strip punctuation), then compute character error rate
`(S + D + I) / N` via Levenshtein alignment. Report per-script and per-engine
breakdowns, not just a blended average. Record latency p50/p95 and peak RSS on
the reference devices (M1 Mac, Ryzen 7, Pixel 7, iPhone 13).

---

## 7. Test plan pointers

- Rust unit tests: `compute_stats`, `normalize_result`, queue priority/retry
  (`testing-plan.md` §Unit Tests (Rust)).
- Integration: enqueue 100 images → assert `ocr_results` rows + FTS5 hit counts.
- Platform matrix: run the same fixture set on Win/macOS/Linux/iOS/Android and
  diff normalized output.
- Network monitor during indexing: zero outbound requests unless cloud OCR or
  sync is enabled (see `security-plan.md`).

---

## 8. Implementation status (snapshot)

| Component | State | Notes |
|-----------|-------|-------|
| `ocr/mod.rs` (stats, build_record, control) | ✅ | Unit tests present |
| `ocr/on_device.rs` (platform engine, normalization) | 🟡 | Plugin adapter present; per-platform validation pending |
| `ocr/orchestrator.rs` (queue worker, events) | 🟡 | Present; command registration in progress |
| `ocr/cloud.rs` (Azure fallback) | ⬜ | Opt-in, paid — billing boundary |
| Android ML Kit script deps | ⬜ | `build.gradle.kts` not generated yet |
| Accuracy benchmarks | ⬜ | Fixtures + harness not built |

Legend: ✅ implemented · 🟡 partial · ⬜ planned.

---

## 9. Related documents

| Topic | File |
|-------|------|
| System boundaries & queue ownership | `docs/architecture.md` |
| Week 2 delivery tasks | `docs/implementation-plan.md` |
| `ocr_results` schema & FTS5 triggers | `docs/database-plan.md` |
| Cloud OCR threat model | `docs/security-plan.md` |
| OCR test cases | `docs/testing-plan.md` |
