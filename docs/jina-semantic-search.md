---
title: "Jina AI Search Ranking — Implementation Plan"
description: "Hybrid FTS5 + vector retrieval with Jina Embeddings v5, Jina Reranker v3.5, and optional Jina OCR/Reader fallback for PhotoText Search (SnapFind)."
status: in progress
last_updated: 2026-11-21
tags: [search, jina, embeddings, reranker, ranking, ipc, privacy, cost]
---

# Jina AI search ranking — implementation plan

> **How to read this document.** Sections 1–4 are the reference (what the API
> actually looks like, verified against `https://api.jina.ai/openapi.json` on
> 2026-11-21). Sections 5–9 are the design. Sections 10–13 are the
> step-by-step build order, "ready to execute". Sections 14–17 cover cost,
> security, testing and the decisions that still need a human.

---

## Implementation status (read first)

This document was written before the code. The implementation that landed
(same session, by the agent that owned `src-tauri/**`) differs in a few
deliberate places — **the code is the source of truth** (AGENTS.md, C5). Deltas:

| Topic | This document proposed | What was implemented |
|---|---|---|
| Migration | `004_jina.sql` | `004_semantic.sql` — `image_embeddings` + `embedding_queue` (a resumable queue instead of a `semantic_index_state` table) |
| Index progress | `semantic_index_state` table | `embedding_queue` table + `embedding-progress` event |
| Cache | persistent `jina_cache` table + LRU | in-process caches only: embedding matrix, 64 query vectors (5 min TTL), 32 rerank results (5 min TTL) |
| Dimensions | full 768/1024 | **256**, via Matryoshka truncation — ~1 KB per image, a deliberate size/recall trade-off |
| Text embedding model | `jina-embeddings-v5-text-nano` | `jina-embeddings-v5-text-small` (configurable via `jina_text_model`) |
| Opt-in switches | new `jina_semantic_enabled` / `jina_multimodal_enabled` keys | the **existing** `meaning_search_enabled` / `visual_search_enabled` switches, plus `jina_rerank_enabled` |
| HTTP client | async `reqwest` + token bucket + circuit breaker | blocking client with tight timeouts, one batch in flight, 120 ms between batches, exponential backoff on 429/5xx, hard stop on 401/403 |
| Ranking | reranker score replaces the FTS score | reranker score is **min-max normalised and applied as a bounded bonus** (`final = fused + 0.02 × max(0, normalised)`) so it can promote a result by a rank or two but never fabricate relevance |
| SearchPage | new `ranking: { mode, reason }` | two optional booleans: `semantic` and `reranked` |
| Cloud OCR (`jina-ocr-v1`) and ReaderLM-v2 | described in §11 | **not implemented** — deferred, see §11 and R11 in §15 |

Sections below that describe the *proposal* are kept because they explain the
why; where they differ from the code, the table above wins.

---

## Table of contents

1. [What changes, in one paragraph](#1-what-changes-in-one-paragraph)
2. [Scope, boundaries, and approvals needed](#2-scope-boundaries-and-approvals-needed)
3. [Model selection (verified catalogue)](#3-model-selection-verified-catalogue)
4. [Jina API reference](#4-jina-api-reference)
5. [Target architecture](#5-target-architecture)
6. [Data model — migration `004_semantic.sql`](#6-data-model--migration-004_semanticsql)
7. [Caching strategy](#7-caching-strategy)
8. [Rate limits, retries and circuit breaking](#8-rate-limits-retries-and-circuit-breaking)
9. [Cost model and cost controls](#9-cost-model-and-cost-controls)
10. [Step-by-step implementation](#10-step-by-step-implementation)
11. [Optional extras — Jina OCR fallback, ReaderLM-v2, multimodal](#11-optional-extras--jina-ocr-fallback-readerlm-v2-multimodal)
12. [Security and privacy](#12-security-and-privacy)
13. [Testing and verification](#13-testing-and-verification)
14. [Feature flags, rollout, acceptance criteria](#14-feature-flags-rollout-acceptance-criteria)
15. [Risks and open questions](#15-risks-and-open-questions)
16. [Verification run for this increment](#16-verification-run-for-this-increment)
17. [Reference](#17-reference)

---

## 1. What changes, in one paragraph

SnapFind currently ranks images with a hand-tuned SQL score over FTS5 hits
(`src-tauri/src/db/search.rs`). That score is lexical: an image only ranks high
if the query tokens appear in its OCR text. This plan adds a **three-stage
hybrid pipeline** that keeps FTS5 but stops it from being the final word:

1. **Retrieval (two channels, fused).** FTS5 (keyword) *and* dense vectors
   from **Jina Embeddings v5** (semantic). Both channels produce candidate
   lists, which are merged with **Reciprocal Rank Fusion (RRF)**.
2. **Reranking.** The fused candidate window is sent to **Jina Reranker v3.5**,
   which re-scores each candidate against the query and returns a final
   order. This is the stage that actually makes "the most relevant image comes
   first" true — embedding similarity alone ranks lexically-adjacent text
   highly, a cross-encoder does not.
3. *(Optional)* **Better text.** When on-device OCR is empty or low-confidence
   (handwriting, receipts, screenshots with anti-aliased small text), pass the
   image to **jina-ocr-v1** for a layout-preserving transcription, and optionally
   structure the result with **ReaderLM-v2** via the Reader API.

Everything is **opt-in and cloud-free by default**: with no API key the app
behaves exactly as it does today. With a key, the user chooses per-stage what
leaves the machine.

---

## 2. Scope, boundaries, and approvals needed

This plan touches areas AGENTS.md flags as *ask first* / *do not change*. Each
one is called out explicitly with the approval it needs. **Nothing should be
implemented before the approvals in the table below are granted.**

| Change | AGENTS.md rule | Approval needed |
|---|---|---|
| Add `reqwest` (Rust, rustls, blocking off) to `Cargo.toml` | "Ask first — adding new Rust or npm dependencies" | **Yes** — this request |
| Add migration `004_semantic.sql` (new tables) + bump `CURRENT_VERSION` | "Do not change without an explicit task — DB schema and migrations"; `AGENTS.md` also says a schema change "requires a migration file + review" | **Yes** — this request + review of the SQL in §6 |
| Add new public Tauri commands (`get_semantic_status`, `set_jina_api_key`, …) | "Public Tauri command signatures — breaking changes need a version bump" | **Yes** — additive only, no break (see §10.2) |
| Outbound HTTPS from Rust to `api.jina.ai` | "Never — expand filesystem, network, or tool access beyond the capability file" | **No capability change needed** — Rust-side `reqwest` is not a webview permission, so `capabilities/default.json` stays untouched. If a *webview-side* fetch were ever added, that **would** need a capability change. |
| Cloud OCR path (`jina-ocr-v1`) and credential use | "OCR engine selection and the cloud OCR path" are *do not change*; external side effects (spending, third-party calls) need confirmation at the moment of action | **Yes**, and keep it **opt-in per user + per tier**, never automatic |
| Billing/entitlement gating of AI ranking | "Billing, entitlements and tier logic — deferred" | **Yes** — treat AI ranking as a Plus/Pro feature only if the billing contract exists; otherwise ship it as a local-settings opt-in with a usage meter |

**Privacy posture (must not regress):** images currently never leave the
machine. This feature introduces the *first* outbound path, so:

- The **text-embedding** mode (OCR text → vector; query → vector) sends **only
  text** to Jina. Even then, OCR text can be sensitive — a screenshot of a
  Wi-Fi settings page contains a password.
- The **visual** mode (image → vector) sends a **256 px thumbnail** of each
  image (a 448 px downscale where needed), not the original file. It is gated
  behind the existing `visual_search_enabled` switch, default **off**.
- The **cloud OCR fallback** (sending whole images) is **not implemented** —
  deferred, see §11.

---

## 3. Model selection (verified catalogue)

From `GET https://api.jina.ai/v1/models` (no auth required for this endpoint),
the relevant entries:

| Model | Params | Modality | Dim | Context | Price (USD / 1M tokens) | Use in SnapFind |
|---|---|---|---|---|---|---|
| `jina-embeddings-v5-text-nano` | 239M | text | 768 | 8K | $0.02 | **Default text embedding** — cheapest, 8K ctx is plenty for OCR text (truncate) |
| `jina-embeddings-v5-text-small` | 677M | text | 1024 | 32K | $0.05 | Text embedding when OCR text is long (many-word screenshots) |
| `jina-embeddings-v5-omni-nano` | 1.00B | text+image+audio+video | 768 | 8K | $0.02 | **Optional multimodal** — image vectors in the *same space* as text |
| `jina-embeddings-v5-omni-small` | 1.66B | text+image+audio+video | 1024 | 32K | $0.05 | Optional multimodal, higher quality |
| `jina-reranker-v3.5` | 0.6B | text | — | 131K | $0.05 | **Default reranker** (listwise, drop-in upgrade of v3) |
| `jina-reranker-v3` | 0.6B | text | — | 134K | $0.05 | Fallback reranker |
| `jina-reranker-m0` | — | text+image | — | 10K | $0.05 | **Optional** multimodal reranker (query text vs. candidate images) |
| `jina-ocr-v1` | — | text+image → text | — | 32K | $0.50 prompt / $2.00 completion | Optional cloud OCR fallback, layout-preserving markdown |
| `jina-vlm` | 2.4B | text+image → text | — | 32K | $0.05 | Optional captioning/alt-text for images with no OCR text |
| `ReaderLM-v2` | 1.54B | text→text | — | 512K | $0.05 | Optional HTML/OCR-text → clean markdown or structured JSON |

Prices are the platform `pricing.prompt` / `pricing.completion` fields
expressed per 1M tokens (`0.00000005` → $0.05 per 1M tokens).

**Decision.** Defaults ship as:

- text embeddings: `jina-embeddings-v5-text-small`, truncated to **256
  dimensions** (Matryoshka) — see §6.2.
- reranker: `jina-reranker-v3.5`.
- multimodal embeddings: **off by default**, gated by the existing
  `visual_search_enabled` switch. Visual search uploads a **256 px thumbnail**
  (or a 448 px downscale) per image, not the original file.
- the reranker receives **the query + the OCR text of the top ~20 candidates**
  — no image bytes.
- `jina-ocr-v1` cloud OCR fallback: **deferred, not implemented** (§11).

**Licensing caveat that matters for a commercial product.** Jina states the
Reader models (ReaderLM-v2, jina-vlm) are **CC-BY-NC 4.0**: free for
non-commercial use, and commercial production use requires a separate
commercial licence. SnapFind has paid tiers planned, so:

- Use the hosted `api.jina.ai/v1/chat/completions` with `jina-ocr-v1` for any
  OCR fallback in the shipping product.
- Treat `ReaderLM-v2` / `jina-vlm` as **stretch goals behind a licence
  decision**, not as part of the shippable design.

---

## 4. Jina API reference

Base URL: `https://api.jina.ai` · Auth: `Authorization: Bearer jina_<key>` ·
Content type: `application/json`.

Every response body carries a `request_id`; log it with failures (never log
the key).

### 4.1 Embeddings — `POST /v1/embeddings`

Request (OpenAPI schema `EmbeddingsV5Request`):

```jsonc
{
  "model": "jina-embeddings-v5-text-nano",   // see §3
  "input": [                                 // string | TextDoc | ImageDoc | [...] 
    { "text": "Invoice total 1234 at cafe" },
    { "image": "data:image/png;base64,iVBORw0KG..." }   // ImageDoc: url or base64
  ],
  "task": "retrieval.passage",               // retrieval.query | retrieval.passage |
                                              // text-matching | clustering | classification
  "dimensions": 768,                         // optional, ≤ 1024
  "normalized": true,                        // default true: L2-normalized
  "truncate": true,                          // default false: truncate over-long input
  "embedding_type": "float"                  // float | base64 | binary | ubinary
}
```

Defaults that matter: `task` defaults to **`text-matching`** — you must set
`retrieval.passage` for documents and `retrieval.query` for queries, otherwise
retrieval quality drops badly. `normalized` defaults to `true`, so cosine
similarity == dot product.

Response:

```jsonc
{
  "model": "jina-embeddings-v5-text-nano",
  "object": "list",
  "data": [
    { "object": "embedding", "index": 0, "embedding": [0.0123, -0.0456, ...] }
  ],
  "usage": {
    "total_tokens": 42,
    "prompt_tokens": 42,
    "image_tokens": 0,     // present for omni models
    "audio_tokens": 0,
    "video_tokens": 0
  }
}
```

Multimodal invariant (documented by Jina): for omni models
`total_tokens == prompt_tokens + image_tokens + audio_tokens + video_tokens`.

### 4.2 Rerank — `POST /v1/rerank`

Request (schema `RerankerV3Request`):

```jsonc
{
  "model": "jina-reranker-v3.5",
  "query": "wifi password",
  "documents": [                             // string | TextDoc (v3.5) | ImageDoc (m0)
    "Wi-Fi settings — network password: hunter2 (screenshot)",
    { "text": "Invoice total 1234 at cafe" }
  ],
  "top_n": 10,                              // omit to get all back
  "max_doc_length": 2048,                   // ≤ 8192 (v3 default 2048, v3.5 default 8192)
  "return_documents": false,                // we already have the documents
  "return_embeddings": false
}
```

Response:

```jsonc
{
  "model": "jina-reranker-v3.5",
  "object": "list",
  "usage": { "total_tokens": 512 },
  "results": [
    { "index": 0, "relevance_score": 0.9821, "document": null }
  ]
}
```

**`index` is the position in the request `documents` array** — that is how you
map scores back onto image ids. `relevance_score` is a monotonic score, higher
= better; it is **not** a probability and is only meaningful for ordering
*within one response*. Do not compare scores across different queries.

### 4.3 Multimodal rerank — `POST /v1/rerank` with `jina-reranker-m0`

Same endpoint, different schema (`RerankerM0Request`): `query` may be an
`ImageDoc`, and `documents` may be `ImageDoc` objects. Images must be URLs or
base64 data URIs — there is no upload endpoint, so every image is inlined in
the JSON body. That makes this path **expensive in bandwidth**; treat it as an
opt-in "rank these 20 screenshots by this photo" feature.

### 4.4 Batch embeddings — `POST /v1/batch/embeddings`

Asynchronous alternative for bulk work: submit a JSONL of inputs, poll
`GET /v1/batch/{batch_id}`, then fetch `GET /v1/batch/{batch_id}/output`.
Use it if SnapFind ever needs to re-embed a whole library without blocking
the app; for the initial 1K-image free tier the synchronous endpoint is
simpler and good enough.

### 4.5 Cloud OCR — `POST /v1/chat/completions`

Schema `ChatCompletionRequest` currently pins `model: "jina-ocr-v1"`.

```jsonc
{
  "model": "jina-ocr-v1",
  "messages": [
    {
      "role": "user",
      "content": [
        { "type": "image_url", "image_url": { "url": "data:image/png;base64,..." } },
        { "type": "text", "text": "Transcribe this document." }
      ]
    }
  ],
  "response_format": { "type": "text" }   // or json_schema to force structure
}
```

Reply is an OpenAI-style chat completion whose assistant message contains the
markdown transcription (layout, tables and reading order preserved).
`response_format: { "type": "json_schema", "json_schema": {...} }` constrains
the output to a schema — that is how you get `{vendor, total, date}` out of a
receipt.

### 4.6 Reader API (ReaderLM-v2) — `https://r.jina.ai/<url>`

Not part of `api.jina.ai`. Relevant headers:

| Header | Effect |
|---|---|
| `Authorization: Bearer jina_<key>` | auth (raises rate limits) |
| `X-Respond-With: readerlm-v2` | run ReaderLM-v2 (HTML → markdown/JSON) |
| `X-Respond-With: jina-ocr-v1` | run `jina-ocr-v1` over the page (costs ~40% more tokens) |
| `X-Return-Format: markdown` | output format (`markdown`, `html`, `text`, `screenshot`, `pageshot`) |
| `X-Json-Schema` | extract structured fields per JSON schema |
| `X-Instruction` | natural-language extraction instruction |
| `X-With-Generated-Alt: true` | caption images with `jina-vlm` |
| `X-Token-Budget` | hard cap on tokens for the request |

The Reader API fetches **URLs**, not local files. It is therefore only useful
in SnapFind if the app can host the content it wants parsed — which for local
images it cannot. **Conclusion: ReaderLM-v2 is not on the critical path.** If
structured receipt metadata is wanted later, the way to get it is
`jina-ocr-v1` + `response_format: json_schema` (§4.5). Keep ReaderLM-v2 in this
document as an evaluated-and-deferred item, with the licence caveat from §3.

### 4.7 Errors

Failures carry `detail`, a stable `code`, and a `request_id`.

| Code | HTTP | Meaning | Client behaviour |
|---|---|---|---|
| `AUTH_MISSING_API_KEY` / `AUTH_INVALID_API_KEY` / `AUTH_INVALID_FORMAT` | 401 | bad/missing key | mark key invalid, disable cloud ranking, surface "check your API key" |
| `AUTHZ_INSUFFICIENT_BALANCE` | 403 | out of credit | disable cloud ranking, surface billing message |
| `AUTHZ_RESOURCE_LIMIT_EXCEEDED` | 403 | plan limit | back off |
| `INPUT_MODEL_NOT_FOUND` | 400 | wrong model id | bug — log `request_id`, fall back |
| `INPUT_TOKEN_LIMIT_EXCEEDED` | 400 | input too long | **pre-empt**: truncate client-side |
| `RATE_REQUEST_LIMIT_EXCEEDED` | 429 | RPM | retry with backoff |
| `RATE_TOKEN_LIMIT_EXCEEDED` | 429 | TPM | retry with backoff, smaller batches |
| `RATE_CONCURRENCY_LIMIT_EXCEEDED` | 429 | too many in flight | retry with backoff |
| `RATE_IP_LIMIT_EXCEEDED` | 429 | IP budget | long backoff |
| `SERVICE_UNAVAILABLE` / `INTERNAL_ERROR` | 503 / 500 | transient | retry |
| `SERVICE_TIMEOUT` | 504 | slow | retry once, then degrade |

### 4.8 Rate limits and pricing (verbatim from `api.jina.ai/openapi.json`)

| Endpoint | Free | Paid | Premium |
|---|---|---|---|
| `/v1/embeddings` | 500 RPM · 1M TPM | 500 RPM · 10M TPM | 5,000 RPM · 100M TPM |
| `/v1/rerank` | 500 RPM · 1M TPM | 500 RPM · 10M TPM | 5,000 RPM · 100M TPM |
| `/v1/chat/completions` | 100 RPM · 500K TPM | 100 RPM · 5M TPM | 1,000 RPM · 50M TPM |

Pricing per 1M tokens: embeddings text-nano/omni-nano **$0.02**, text-small /
omni-small / reranker-v3.5 / reranker-v3 / reranker-m0 / ReaderLM-v2 / jina-vlm
**$0.05**, `jina-ocr-v1` **$0.50 prompt + $2.00 completion**.

---

## 5. Target architecture

```
                          ┌─────────────────────────────────────────┐
 user types "wifi pass"   │  frontend: use-search.ts (debounce 150ms)│
        │                 └────────────────────┬────────────────────┘
        │                                      │ search_images(query)
        ▼                                      ▼
 ┌─────────────────────────────────────────────────────────────────────────┐
 │ Rust: commands/search.rs                                                │
 │                                                                         │
 │  Stage 0  parse_query()  ── existing filters (in:, after:, before:, …)   │
 │          ↓                                                                │
 │  Stage 1a FTS5 channel ─────► top-K lexical candidates (bm25)            │
 │  Stage 1b dense channel ────► top-K semantic candidates (cosine)        │
 │          ↓ (K = 100 each)                                                │
 │  Stage 2  RRF fusion ────────► fused window (~≤200 unique ids)          │
 │          ↓                                                                │
 │  Stage 3  Jina Reranker v3.5 ─► final order + relevance_score          │
 │          ↓                                                                │
 │  Stage 4  cursor pagination over the reranked window                    │
 │          ↓                                                                │
 │        SearchPage { results, nextCursor, query, ranking }                │
 └─────────────────────────────────────────────────────────────────────────┘
          │ (optional)                     │ (optional)
          ▼                                ▼
 ┌────────────────────┐          ┌───────────────────────────┐
 │ jina-ocr-v1        │          │ embeddings worker         │
 │ cloud OCR fallback │          │ (post-OCR hook in the     │
 │ (image → markdown) │          │  ocr_queue worker)        │
 └────────────────────┘          └───────────────────────────┘
```

**Every stage is skippable.** The orchestrator decides per query, based on
settings and what is actually available in the DB:

| Situation | Behaviour |
|---|---|
| No API key | Pure FTS5 (today's behaviour), `ranking.mode = "lexical"` |
| Key present, semantic index not built yet | FTS5 + rerank only (rerank works on OCR text alone) |
| Key present, semantic index built | FTS5 + dense + RRF + rerank |
| Any Jina call fails | Degrade to the previous stage's ordering; never fail the search |
| `visual_search_enabled = false` | No image bytes ever leave the machine |

---

## 6. Data model — migration `004_semantic.sql`

Implemented as `SnapFind/src-tauri/src/db/migrations/004_semantic.sql`, with
`CURRENT_VERSION` bumped `3 → 4` in `SnapFind/src-tauri/src/db/migrations.rs`.

### 6.1 Embedding storage (as implemented)

```sql
-- 004_semantic.sql — version 4: Jina semantic + visual embeddings
-- See docs/semantic-search-jina.md. Local-only: no row here is synced.
INSERT INTO schema_version (version, description)
VALUES (4, 'Semantic + visual embeddings and their indexing queue');

CREATE TABLE image_embeddings (
    image_id     TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    kind         TEXT NOT NULL CHECK (kind IN ('text', 'image')),
    model        TEXT NOT NULL,
    dimensions   INTEGER NOT NULL,
    source_hash  TEXT NOT NULL,              -- sha256 of the embedded content
    vector       BLOB NOT NULL,               -- little-endian f32[], L2-normalised
    created_at   INTEGER NOT NULL,
    PRIMARY KEY (image_id, kind)
);

CREATE INDEX idx_image_embeddings_kind ON image_embeddings(kind);

-- One row per (image, kind). Re-enqueueing refreshes 'done'/'failed' rows
-- without disturbing a job that is already pending or in flight.
CREATE TABLE embedding_queue (
    image_id   TEXT NOT NULL,
    kind       TEXT NOT NULL CHECK (kind IN ('text', 'image')),
    priority   INTEGER NOT NULL DEFAULT 0,
    status     TEXT NOT NULL DEFAULT 'pending',  -- pending|processing|done|failed
    attempts   INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER,
    PRIMARY KEY (image_id, kind)
);

CREATE INDEX idx_embedding_queue_status
    ON embedding_queue(status, priority DESC, created_at ASC);
```

Plus these settings rows (seeded by the same migration):

| Key | Default | Meaning |
|---|---|---|
| `jina_api_key` | `''` | The key. Never returned by `get_settings`. |
| `jina_base_url` | `https://api.jina.ai/v1` | API root (overridable for a proxy). |
| `jina_text_model` | `jina-embeddings-v5-text-small` | Text embedding model. |
| `jina_omni_model` | `jina-embeddings-v5-omni-nano` | Image embedding model. |
| `jina_reranker_model` | `jina-reranker-v3.5` | Reranker model. |
| `jina_rerank_enabled` | `true` | Reranker stage on/off. |
| `jina_rerank_top_n` | `20` | Candidates sent to the reranker (clamped to ≤ 50). |
| `jina_last_error` | `''` | Last error, shown in the settings panel. |

The **opt-in switches are the existing ones** — `meaning_search_enabled`
(text channel) and `visual_search_enabled` (image channel), both already
present in the settings UI and defaulting to `false`. No new privacy switch
was invented.

**Why a blob and not JSON?** 256 floats as JSON is ~5 KB of text and slow to
parse; `f32` little-endian is 1 KB and `memcpy`-able.

### 6.2 Sizes

| Dim | Bytes/image | 1K images | 50K images | 100K images |
|---|---|---|---|---|
| 768 | 3,072 | 3 MB | 154 MB | 307 MB |
| 1024 | 4,096 | 4 MB | 205 MB | 410 MB |
| **256 (implemented)** | **1,024** | **1 MB** | **51 MB** | **102 MB** |

The implementation asks Jina for 256 dimensions (Matryoshka truncation:
`dimensions: 256`). At list price that keeps the index at roughly ₹0.05 per
1,000 images and ~1 KB per image on disk, at the cost of some recall —
explicitly a size/quality trade-off, and the reason the implementation stores
`dimensions` on every row.

### 6.3 Staleness detection

`source_hash` is the sha256 of the embedded content (OCR text for `kind='text'`,
the image bytes for `kind='image'`). Comparing it against the current content
on re-index is what makes re-indexing cheap and keeps a re-OCR from leaving a
hole: the old vector stays valid until a fresh one is written.

---

## 7. Caching strategy

Three caches, cheapest first. All of them exist to make the free tier
survivable and to keep repeated searches off the network.

| # | Cache | Key | Scope | TTL |
|---|---|---|---|---|
| C1 | Document embedding cache | `(model, task, dim, kind, source_hash)` → vector | persistent, in `image_embeddings` | until the content changes |
| C2 | Query embedding cache | model + task + dims + query text | in-process, 64 entries | 5 min |
| C3 | Rerank order cache | model + query + candidate ids/hashes | in-process, 32 entries | 5 min |

**C1 is the important one.** It is why re-indexing is cheap: SnapFind already
stores a SHA-256 `file_hash` per image, and the implementation hashes the
embedded content into `source_hash`. If the hash matches what is stored, the
row is reused and no API call happens — a re-OCR of one image invalidates only
that image's vector.

**C2/C3 key derivation must be canonical.** Normalise the query the same way
for hashing and for sending: trim, collapse internal whitespace, lowercase for
the hash only (the request keeps the user's casing — do not change the user's
text under them).

**The in-process caches die with the app.** That is deliberate: they are a
latency optimisation, not a correctness mechanism, and writing query vectors
to disk would persist user text outside the vector table.

**Negative caching.** When Jina returns 401/403, the indexer stops and
`jina_last_error` is set; the search path then stays lexical instead of
retrying a key that cannot work.

---

## 8. Rate limits, retries and circuit breaking

RPM/TPM limits are *per account*, and SnapFind is a **desktop app that may run
on many machines with one key**. The client must therefore budget, not just
react.

### 8.1 Token bucket

One shared limiter per app instance, sized for the **free tier** by default:

```rust
// src-tauri/src/jina/limits.rs
pub struct TokenBucket {
    capacity: f64,          // burst size == RPM
    tokens: f64,            // current budget
    refill_per_sec: f64,    // RPM / 60
    last: Instant,
}

impl TokenBucket {
    /// Blocks until a token is available. `rpm` is the configured requests
    /// per minute; `tpm` the configured tokens per minute.
    pub async fn acquire(&mut self, rpm: u32, tpm: u32, est_tokens: u32) { /* ... */ }
}
```

Defaults: `rpm = 60`, `tpm = 60_000`, both configurable via
`jina_max_rpm` / `jina_max_tpm`. A desktop user typing queries produces at
most a handful of requests per second because the frontend already debounces
at 150 ms and the cache absorbs repeats — 60 RPM is 20× headroom.

### 8.2 Concurrency cap

`tokio::sync::Semaphore` with **4 permits** for all outbound Jina calls. The
platform can return `RATE_CONCURRENCY_LIMIT_EXCEEDED` (429) when too many
requests are in flight; 4 is comfortably below any plan's concurrency limit.

### 8.3 Retry policy

| Status | Action |
|---|---|
| 429 (any `RATE_*` code) | Retry. Wait `Retry-After` if present, else exponential backoff (500 ms · 2^n, cap 30 s) + ±25% jitter. Max 3 retries. |
| 500 / 503 | Retry with the same backoff, max 3 retries. |
| 504 | Retry once only (the request may still have been processed — but the endpoint is idempotent, so it is safe). |
| 400 | **Do not retry.** Fix the input (usually truncation). |
| 401 / 403 | **Do not retry.** Disable cloud ranking for 30 min, surface the error. |
| Timeout (client-side) | Retry once with a longer timeout, then degrade. |

All three endpoints are idempotent (pure computation), so retries are safe.

### 8.4 Circuit breaker

Wrap the Jina client in a breaker:

- 5 consecutive failures → **open** for 60 s (all calls fail fast with
  `JinaError::CircuitOpen`, searches degrade to lexical).
- Half-open after 60 s: allow 1 probe request; success closes the breaker,
  failure re-opens it for another 60 s.
- While open, the search path must not block on network I/O — it returns the
  lexical ordering immediately.

### 8.5 Degradation contract (search must never fail because Jina failed)

```rust
// The search orchestrator treats the cloud as best-effort:
let mut order = lexical_order;                 // always available
match jina.rerank(&query, &candidates).await { // best-effort
    Ok(ranked) => order = ranked,
    Err(err) => {
        tracing::warn!(%err, "jina rerank failed; using lexical order");
        order = lexical_order;                 // degrade, never error out
    }
}
```

The user-visible `SearchPage` gains a `ranking` field so the UI can say
"ranked by relevance" vs "keyword match" — and, importantly, so a silent
degradation is *visible* rather than looking like a broken search.

---

## 9. Cost model and cost controls

Prices: text-nano $0.02/1M tokens, text-small $0.05/1M, reranker-v3.5
$0.05/1M, `jina-ocr-v1` $0.50/1M prompt + $2.00/1M completion.

**One-time indexing** (10,000 images, ~250 OCR tokens each = 2.5M tokens):

| Model | Cost |
|---|---|
| `jina-embeddings-v5-text-nano` | **$0.05** |
| `jina-embeddings-v5-text-small` | $0.125 |

**Per query** (rerank 20 candidates — the shipped default `jina_rerank_top_n` —
× 250 tokens + query ≈ 5K tokens):

| Action | Cost |
|---|---|
| Query embedding (1 call, ~10 tokens) | $0.0000002 |
| Rerank 20 candidates | $0.00025 |
| **Per search, uncached** | **≈ $0.00025** |
| Same search, C2+C3 hit | **$0** |

10,000 searches/month ≈ **$6.30/month** on the paid tier. The free tier
(1M TPM) supports roughly 80 such searches/minute before TPM binds, so the
real limit is caching quality, not the plan.

**Cost controls to build in:**

1. **Rerank only what is worth reranking** — cap the candidate window at 50
   (`jina_rerank_top_n`), never more.
2. **Skip rerank when there is nothing to rerank** — empty query, fewer than
   2 candidates, or a filter-only query (e.g. `in:Receipts`) returns lexical
   results untouched. Filter-only queries are a large share of real usage and
   cost nothing if skipped.
3. **Truncate documents** to ~1,500 characters before reranking — receipts
   rarely need more, and it keeps TPM low.
4. **Never rerank on every keystroke** — the frontend already debounces at
   150 ms; do not add another request per page. Paginate *inside* an
   already-reranked window (§10.5) instead of re-reranking per page.
5. **Show the meter.** A "AI ranking: 1,204 searches · $0.03 this month"
   line in settings turns an invisible cost into a bounded one, and is the
   natural hook for the billing work later.

---

## 10. Step-by-step implementation

Phases are ordered so each one is independently shippable and testable.
**Phase 0 must clear before Phase 1 starts.**

### Phase 0 — approvals and scaffolding

1. Get explicit approval for: the `reqwest` dependency, migration `004_jina.sql`,
   the new `jina_*` Tauri commands, and the cloud-OCR opt-in.
2. `SnapFind/src-tauri/Cargo.toml` — add:

   ```toml
   reqwest = { version = "0.12", default-features = false, features = ["rustls-tls", "json"] }
   tokio = { version = "1", features = ["sync", "time", "rt"] }
   ```

   (`tokio` is already pulled in transitively by Tauri; declaring it directly
   with those features is the correct thing to do for `Semaphore`.)

3. Create the module skeleton (no behaviour yet):

   ```
   SnapFind/src-tauri/src/jina/
     mod.rs        // pub mod client; pub mod cache; pub mod limits; pub mod error;
     client.rs     // embed(), rerank(), ocr() — reqwest calls
     error.rs      // JinaError
     limits.rs     // TokenBucket + Semaphore
     cache.rs      // jina_cache read/write + in-memory LRUs
   ```

   and declare `pub mod jina;` in `src-tauri/src/lib.rs`.

**Exit criteria:** `cargo check` passes with the new dependency; no behaviour
change.

### Phase 1 — the Jina HTTP client

`src-tauri/src/jina/client.rs`:

```rust
//! Minimal Jina AI client: embeddings, rerank, OCR.
//! All three endpoints are idempotent, so retries are safe.

use std::time::Duration;

use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, CONTENT_TYPE};
use serde::{Deserialize, Serialize};

use super::error::{JinaError, JinaResult};

pub const API_BASE: &str = "https://api.jina.ai";
const USER_AGENT: &str = concat!("SnapFind/", env!("CARGO_PKG_VERSION"));

#[derive(Debug, Clone)]
pub struct JinaClient {
    http: reqwest::Client,
    key: String,
    limits: Limits,
}

impl JinaClient {
    pub fn new(key: String) -> JinaResult<Self> {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(30))
            .user_agent(USER_AGENT)
            .build()
            .map_err(JinaError::Transport)?;
        Ok(Self { http, key, limits: Limits::default() })
    }

    fn headers(&self) -> Result<HeaderMap, JinaError> {
        let mut h = HeaderMap::new();
        h.insert(AUTHORIZATION, HeaderValue::from_str(&format!("Bearer {}", self.key)).map_err(|_| JinaError::Auth)?);
        h.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        Ok(h)
    }
    // … embed(), rerank(), ocr() below
}
```

**Request / response types** (mirror the OpenAPI schemas exactly):

```rust
#[derive(Debug, Serialize)]
pub struct EmbedRequest<'a> {
    pub model: &'a str,
    pub input: Vec<EmbedInput>,
    pub task: &'a str,          // "retrieval.query" | "retrieval.passage"
    pub dimensions: Option<u16>,
    pub normalized: bool,       // keep true: cosine == dot product
    pub truncate: bool,
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum EmbedInput {
    Text { text: String },
    Image { image: String },    // data URI or https URL
}

#[derive(Debug, Deserialize)]
pub struct EmbedResponse {
    pub model: String,
    pub data: Vec<EmbedDatum>,
    pub usage: Usage,
}

#[derive(Debug, Deserialize)]
pub struct EmbedDatum {
    pub index: usize,
    pub embedding: Vec<f32>,    // base64 if embedding_type=base64 — use float
}

#[derive(Debug, Deserialize)]
pub struct Usage {
    pub total_tokens: u64,
    #[serde(default)]
    pub prompt_tokens: u64,
    #[serde(default)]
    pub image_tokens: Option<u64>,
}

#[derive(Debug, Serialize)]
pub struct RerankRequest<'a> {
    pub model: &'a str,
    pub query: &'a str,
    pub documents: Vec<String>,
    pub top_n: Option<usize>,
    pub max_doc_length: Option<u32>,
    pub return_documents: bool,  // false: we already have the documents
}

#[derive(Debug, Deserialize)]
pub struct RerankResponse {
    pub model: String,
    pub results: Vec<RerankDatum>,
    pub usage: Usage,
}

#[derive(Debug, Deserialize)]
pub struct RerankDatum {
    pub index: usize,           // position in the request's `documents`
    pub relevance_score: f32,
}
```

**Sending with retry + rate-limit awareness:**

```rust
impl JinaClient {
    async fn post_json<T: Serialize, R: for<'de> Deserialize<'de>>(
        &self,
        path: &str,
        body: &T,
        est_tokens: u32,
    ) -> JinaResult<R> {
        let mut attempt = 0u32;
        loop {
            self.limits.acquire(est_tokens).await;          // token bucket (§8.1)
            let _permit = self.limits.semaphore.acquire().await; // concurrency cap
            let response = self
                .http
                .post(format!("{API_BASE}{path}"))
                .headers(self.headers()?)
                .json(body)
                .send()
                .await;

            match response {
                Ok(resp) => {
                    let status = resp.status();
                    if status.is_success() {
                        let text = resp.text().await.map_err(JinaError::Transport)?;
                        return serde_json::from_str(&text).map_err(|e| {
                            tracing::error!(error = %e, "jina response parse failed");
                            JinaError::Decode
                        });
                    }
                    let status_code = status.as_u16();
                    let detail = resp.text().await.unwrap_or_default();
                    let code = extract_error_code(&detail);   // {"detail": {"code": "..."}}
                    if status_code == 429 || status_code == 503 || status_code == 500 {
                        if attempt < MAX_RETRIES {
                            attempt += 1;
                            let wait = retry_after(&status).unwrap_or_else(|| backoff(attempt));
                            tracing::warn!(status_code, code, ?wait, "jina retry");
                            tokio::time::sleep(wait).await;
                            continue;
                        }
                    }
                    if status_code == 401 || status_code == 403 {
                        return Err(JinaError::Auth);            // do not retry
                    }
                    if status_code == 400 {
                        // usually INPUT_TOKEN_LIMIT_EXCEEDED → truncate and retry once
                        if code.as_deref() == Some("INPUT_TOKEN_LIMIT_EXCEEDED") && attempt == 0 {
                            attempt += 1;
                            truncate_documents();
                            continue;
                        }
                        return Err(JinaError::InvalidInput(code));
                    }
                    return Err(JinaError::Server(status_code, code));
                }
                Err(err) if err.is_timeout() && attempt < 1 => {
                    attempt += 1;
                    tokio::time::sleep(backoff(attempt)).await;
                    continue;
                }
                Err(err) => return Err(JinaError::Transport(err.to_string())),
            }
        }
    }
}
```

**The two public operations:**

```rust
impl JinaClient {
    /// Embed one or more texts. Returns vectors in input order.
    pub async fn embed_texts(
        &self,
        model: &str,
        task: &str,
        texts: &[String],
        dimensions: Option<u16>,
    ) -> JinaResult<Vec<Vec<f32>>> {
        let body = EmbedRequest {
            model,
            input: texts.iter().map(|t| EmbedInput::Text { text: t.clone() }).collect(),
            task,
            dimensions,
            normalized: true,
            truncate: true,
        };
        let resp: EmbedResponse = self.post_json("/v1/embeddings", &body, est_tokens(texts)).await?;
        Ok(resp.data.into_iter().map(|d| d.embedding).collect())
    }

    /// Rank candidate documents against a query. Returns (index, score) pairs
    /// sorted by descending score.
    pub async fn rerank(
        &self,
        model: &str,
        query: &str,
        documents: &[String],
        top_n: Option<usize>,
    ) -> JinaResult<Vec<(usize, f32)>> {
        let body = RerankRequest {
            model, query, documents: documents.to_vec(), top_n,
            max_doc_length: Some(2048),
            return_documents: false,
        };
        let resp: RerankResponse = self.post_json("/v1/rerank", &body, est_tokens(documents)).await?;
        Ok(resp.results.into_iter().map(|r| (r.index, r.relevance_score)).collect())
    }
}
```

**Anti-leak rules (enforced in review):**

- The API key is never logged. Logging happens in `JinaError` display strings
  only for *redacted* messages.
- `tracing` calls around requests log `request_id`, status, model and token
  counts — never headers, never the body of an image request.

**Exit criteria:** unit tests with a mocked HTTP layer (see §13) prove the
request bodies match the OpenAPI schemas byte-for-byte, and the 429/401 paths
behave as specified.

### Phase 2 — key management, settings, and IPC

**Where the key lives.** Precedence:

1. `JINA_API_KEY` environment variable (development, CI, and "I don't want this
   in my database" users).
2. The `settings` table key `jina_api_key`.

The DB copy is **write-only from the frontend**: `set` is allowed, `get` is
not — the frontend only ever receives a masked preview (`jina_…6f3a`). The
existing `get_settings` command returns *all* settings, so it must be patched
to redact `jina_api_key` before it is ever sent to the webview. **This is a
required change to an existing command's payload, not its signature.**

```rust
// src-tauri/src/commands/settings.rs
const SECRET_SETTINGS: &[&str] = &["jina_api_key"];

pub fn get_settings(db: State<'_, DbState>) -> Result<HashMap<String, String>, AppError> {
    let conn = db.lock()?;
    let mut all = crate::db::queries::get_all_settings(&conn)?;
    for key in SECRET_SETTINGS {
        if let Some(v) = all.get_mut(*key) {
            *v = mask_secret(v);   // "jina_…6f3a"; empty stays empty
        }
    }
    Ok(all)
}
```

**Settings keys** (seeded by `004_semantic.sql`, mirrored in
`src/state/settings.ts` for the frontend store) — see the table in §6.1. The
two channel switches are the **existing** `meaning_search_enabled` and
`visual_search_enabled` keys, so no new privacy switch was introduced.

**New Tauri commands** (implemented in `src-tauri/src/commands/semantic.rs`;
additive — existing signatures untouched):

```rust
// src-tauri/src/commands/semantic.rs

/// Status for the settings UI: is a key configured, what is indexed, is the
/// indexer running. Never returns the key itself.
#[tauri::command]
pub fn get_semantic_status(db: State<'_, DbState>) -> Result<SemanticStatus, AppError>;

/// Start / pause / resume / rebuild the embedding index. Progress arrives
/// through the `embedding-progress` event.
#[tauri::command]
pub fn start_semantic_index(db: State<'_, DbState>) -> Result<SemanticStatus, AppError>;
#[tauri::command]
pub fn pause_semantic_index(db: State<'_, DbState>) -> Result<SemanticStatus, AppError>;
#[tauri::command]
pub fn resume_semantic_index(db: State<'_, DbState>) -> Result<SemanticStatus, AppError>;
#[tauri::command]
pub fn rebuild_semantic_index(db: State<'_, DbState>) -> Result<SemanticStatus, AppError>;

/// Store (or clear) the API key. The key is filtered out of `get_settings`.
#[tauri::command]
pub fn set_jina_api_key(key: String, db: State<'_, DbState>) -> Result<SemanticStatus, AppError>;
#[tauri::command]
pub fn clear_jina_api_key(db: State<'_, DbState>) -> Result<SemanticStatus, AppError>;

/// Validate the key with a tiny request and report the outcome.
#[tauri::command]
pub fn test_jina_connection(db: State<'_, DbState>) -> Result<JinaTestResult, AppError>;
```

Register them in `src-tauri/src/lib.rs`:

```rust
.invoke_handler(tauri::generate_handler![
    // … existing commands …
    commands::semantic::get_semantic_status,
    commands::semantic::start_semantic_index,
    commands::semantic::pause_semantic_index,
    commands::semantic::resume_semantic_index,
    commands::semantic::rebuild_semantic_index,
    commands::semantic::set_jina_api_key,
    commands::semantic::clear_jina_api_key,
    commands::semantic::test_jina_connection,
])
```

**Status shape** (camelCase on the wire, matching `search_models.rs` style):

```rust
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SemanticStatus {
    pub enabled: bool,
    pub key_configured: bool,
    pub meaning_enabled: bool,
    pub visual_enabled: bool,
    pub rerank_enabled: bool,
    pub text_model: String,
    pub image_model: String,
    pub reranker_model: String,
    pub text_indexed: i64,
    pub image_indexed: i64,
    pub pending: i64,
    pub failed: i64,
    pub is_running: bool,
    pub is_paused: bool,
    pub last_error: Option<String>,
}
```

The frontend mirrors this in `src/lib/db/types.ts` and calls it through
`src/tauri/commands.ts` (`getSemanticStatus`, `setJinaApiKey`,
`clearJinaApiKey`, `testJinaConnection`, `start/pause/resume/rebuildSemanticIndex`).

**Key redaction.** The key is filtered **server-side**: `get_settings` never
returns `jina_api_key`, so the frontend can neither read nor leak it — it only
sees `keyConfigured: boolean` from `SemanticStatus`.

**Exit criteria:** a key can be set, is never returned in full, and
`test_jina_connection` distinguishes "bad key" from "no key" from "network
failure" from "insufficient balance".

### Phase 3 — the embedding index (the indexer)

Trigger points, in order of value:

1. **After a successful OCR run** — the OCR queue worker already knows the
   image id and the text; the vector can be computed in the same pass.
2. **On demand** — "Build semantic index" in settings indexes everything
   without OCR text (image-mode) and everything missing a vector.
3. **After a re-OCR** — the text changed, so the vector is stale.

The indexer is a background task, not a blocking call:

```rust
// src-tauri/src/jina/indexer.rs
pub fn start_indexing(app: AppHandle, db: DbState, client: Arc<JinaClient>) {
    // 1. Load images that lack a vector for (model, kind).
    // 2. Batch them: 32 texts per /v1/embeddings call (one HTTP round-trip
    //    for 32 images; the free tier allows 500 RPM × 32 = 16K images/min).
    // 3. After each batch: upsert image_embeddings, update
    //    semantic_index_state, emit "jina-index-progress".
    // 4. Sleep 200 ms between batches to stay well under the RPM limit.
    // 5. On a 429: sleep for the Retry-After window and resume the loop.
    // 6. Stop when the queue is empty, when the user presses stop, or when
    //    the breaker opens.
}
```

**Batching rule:** 32 texts per call, ≤ 4 concurrent calls (the same
semaphore as queries). With the optimistic concurrency of the free tier this
indexes 10,000 images in about 40 seconds and ~$0.05.

**Progress event** (mirrors the existing `ocr-progress` event pattern):

```rust
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JinaIndexProgress {
    pub status: String,        // "started" | "processing" | "done" | "error" | "stopped"
    pub processed: i64,
    pub total: i64,
    pub failed: i64,
    pub tokens_used: u64,
    pub estimated_cost_usd: f64,
}
```

**Vector read/write helpers** (`src-tauri/src/jina/vector.rs`):

```rust
/// Pack a float vector into the little-endian f32 blob stored in SQLite.
pub fn pack(vector: &[f32]) -> Vec<u8> {
    let mut out = Vec::with_capacity(vector.len() * 4);
    for v in vector {
        out.extend_from_slice(&v.to_le_bytes());
    }
    out
}

/// Unpack a stored blob back into floats.
pub fn unpack(blob: &[u8]) -> Vec<f32> {
    blob.chunks_exact(4)
        .map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]]))
        .collect()
}

/// Cosine similarity for L2-normalised vectors == dot product.
/// Jina returns normalised vectors when `normalized: true` (the default).
pub fn dot(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b.iter()).map(|(x, y)| x * y).sum()
}
```

**Exit criteria:** a library of N images can be indexed, the run is resumable
after a restart, and re-running it costs zero API calls (C1 cache hits).

### Phase 4 — hybrid retrieval, wired into the existing search

The existing `search()` in `src-tauri/src/db/search.rs` is a single SQL query
with a hand-tuned `score`. It must keep working exactly as-is when semantic
ranking is off. So the refactor is: **extract the current query into
`search_lexical()`, then add `search_hybrid()` that layers the new stages on
top.**

```rust
// src-tauri/src/db/search.rs

pub fn search(conn: &Connection, query: &SearchQuery) -> Result<SearchPage, SearchError> {
    // The current implementation, unchanged.
    search_lexical(conn, query)
}

/// Hybrid retrieval: FTS5 + dense vectors, fused with RRF.
pub fn search_hybrid(
    conn: &Connection,
    query: &SearchQuery,
    dense: Option<DenseCandidates>,   // None when no index / disabled
) -> Result<SearchPage, SearchError> {
    let lexical = search_lexical(conn, query)?;
    let Some(dense) = dense else { return Ok(lexical); };

    // Reciprocal Rank Fusion. K=60 is the standard constant from
    // Cormack et al. 2009 and is scale-insensitive.
    const RRF_K: f64 = 60.0;
    let mut fused: HashMap<String, f64> = HashMap::new();
    for (rank, r) in lexical.results.iter().enumerate() {
        *fused.entry(r.image_id.clone()).or_insert(0.0) += 1.0 / (RRF_K + rank as f64 + 1.0);
    }
    for (rank, id) in dense.ids.iter().enumerate() {
        *fused.entry(id.clone()).or_insert(0.0) += 1.0 / (RRF_K + rank as f64 + 1.0);
    }
    // … merge the metadata of both channels for the surviving ids …
}
```

**The dense channel** (`src-tauri/src/db/semantic.rs`):

```rust
/// Top-K nearest stored vectors by cosine similarity.
/// A linear scan is fine up to ~50k images: 50k × 768 floats ≈ 38M
/// multiply-adds ≈ a few milliseconds in release mode.
/// Beyond that, move to an ANN index (hnsw) — a new dependency, so it is a
/// separate, explicitly-approved step.
pub fn top_k_similar(
    conn: &Connection,
    query_vec: &[f32],
    model: &str,
    kind: &str,
    k: usize,
) -> Result<Vec<(String, f32)>, SearchError> {
    let mut stmt = conn.prepare(
        "SELECT image_id, vector FROM image_embeddings WHERE model = ?1 AND kind = ?2",
    )?;
    let mut scored = Vec::new();
    let mut rows = stmt.query(params![model, kind])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let vec: Vec<u8> = row.get(1)?;
        let v = crate::jina::vector::unpack(&vec);
        if v.len() == query_vec.len() {
            scored.push((id, crate::jina::vector::dot(query_vec, &v)));
        }
    }
    scored.sort_by(|a, b| b.1.total_cmp(&a.1));
    scored.truncate(k);
    Ok(scored)
}
```

**The bridge to the cloud** — the semantic channel needs a query embedding:

```rust
// src-tauri/src/commands/search.rs

#[tauri::command]
pub async fn search_images(query: SearchQuery, state: State<'_, DbState>) -> Result<SearchPage, AppError> {
    let conn = state.lock()?;
    let jina = semantic_config(&conn)?;   // from settings; None if disabled/unconfigured

    // Fast path: no key or feature off → today's behaviour, no network.
    let Some(cfg) = jina else {
        return search_db::search(&conn, &query).map_err(|e| AppError::Database(e.to_string()));
    };

    // Hybrid retrieval (local only): lexical + dense.
    let dense = if cfg.semantic_enabled {
        match cached_or_fresh_query_embedding(&conn, &cfg, &query.text).await {
            Ok(Some(vec)) => search_db::top_k_similar(&conn, &vec, &cfg.embedding_model, "text", 100).ok(),
            Ok(None) => None,
            Err(err) => { tracing::warn!(%err, "query embedding failed"); None }
        }
    } else {
        None
    };

    let page = search_db::search_hybrid(&conn, &query, dense)?;

    // Rerank (network, best-effort).
    if cfg.rerank_enabled && page.results.len() > 1 {
        match rerank_candidates(&cfg, &query.text, &page.results).await {
            Ok(order) => Ok(apply_rerank(page, order)),
            Err(err) => {
                tracing::warn!(%err, "rerank failed; serving hybrid order");
                Ok(page)
            }
        }
    } else {
        Ok(page)
    }
}
```

`apply_rerank` re-sorts `page.results` by `relevance_score` and rewrites each
result's `score` to the reranker score, so the existing frontend rendering
(which sorts by `score`) needs **no change at all**.

**Important:** the final scores are Jina relevance scores, which are not
comparable with the old lexical score. Any UI that displays "score" as a
number must either hide it or label it. The cleanest fix is to add a
`ranking` block to `SearchPage`:

```rust
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RankingInfo {
    pub mode: String,       // "lexical" | "hybrid" | "reranked"
    pub reason: Option<String>,  // why we degraded, e.g. "jina_rate_limited"
}
```

**Exit criteria:** with `meaning_search_enabled = false` (and no key), results are
byte-identical to today's; with it on and a mocked Jina, the dense channel
contributes candidates that pure FTS5 would never return.

### Phase 5 — reranking and pagination

**Rerank request construction:**

```rust
async fn rerank_candidates(
    cfg: &SemanticConfig,
    query: &str,
    results: &[SearchResult],
) -> Result<Vec<(usize, f32)>, JinaError> {
    // Skip when there is nothing to gain.
    if results.len() < 2 { return Ok(Vec::new()); }

    let docs: Vec<String> = results
        .iter()
        .map(|r| {
            // Give the reranker the OCR text plus a little context. Truncate
            // to keep TPM low (a screenshot's OCR text can be 10k+ chars).
            let mut text = r.full_text.trim().to_string();
            if text.len() > MAX_DOC_CHARS { text.truncate(MAX_DOC_CHARS); }
            format!("{}\n{} {}", r.file_name(), r.folder.unwrap_or_default(), text)
        })
        .collect();

    cfg.client.rerank(&cfg.reranker_model, query, &docs, Some(cfg.rerank_top_n)).await
}
```

**Applying the scores:**

```rust
fn apply_rerank(mut page: SearchPage, order: Vec<(usize, f32)>) -> SearchPage {
    // `order` is sorted by descending relevance_score and each entry carries
    // the index into the *original* results vector.
    let mut slots: Vec<Option<SearchResult>> = page.results.drain(..).map(Some).collect();
    let mut re_scored = Vec::with_capacity(order.len());
    for (idx, score) in order {
        if let Some(Some(result)) = slots.get_mut(idx).and_then(|s| s.take()) {
            let mut r = result;
            r.score = score as f64;
            re_scored.push(r);
        }
    }
    // Candidates the reranker did not return keep their fused order, after
    // the reranked ones.
    re_scored.extend(slots.into_iter().flatten());
    page.results = re_scored;
    page.ranking.mode = "reranked".into();
    page
}
```

**Pagination — the part that is easy to get wrong.** The current cursor is
`(score, created_at, image_id)`. Rerank scores are only meaningful *within a
single response*, so a cursor built from them would break across pages: page 2
would be re-ranked independently and the scores would not be comparable.

The design that avoids this: **rerank a window, paginate inside the window.**

1. Hybrid retrieval produces a fused candidate list of up to `WINDOW = 200`
   ids, in RRF order.
2. The reranker scores the first `jina_rerank_top_n` (default 50) of them.
3. The page shows the reranked top-N; `nextCursor` carries
   `{ windowOffset, imageId }` — the offset into the *reranked window* and the
   last id, so page 2 continues exactly where page 1 stopped (no second API
   call).
4. When the window is exhausted, the cursor advances to the next window of 200
   fused candidates and a new rerank call is made for it.

```rust
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchCursor {
    pub score: f64,            // kept for backwards compatibility with old cursors
    pub created_at: i64,
    pub image_id: String,
    pub window_offset: Option<u32>,   // NEW: position inside the reranked window
    pub window_id: Option<String>,    // NEW: id of the window (hash of its ids)
}
```

If `window_offset` is `None`, treat the cursor as a legacy lexical cursor.

**Skip rules that save money and latency:**

| Query | Behaviour |
|---|---|
| Empty text, filters only | Lexical only. No embedding, no rerank. |
| Text but only 1 candidate | Return it. No rerank call (nothing to reorder). |
| Text, semantic disabled, rerank enabled | Rerank the lexical top-N. Text-only, cheap, and already a big quality win. |
| Text, semantic enabled but no vectors for that model | Lexical + rerank; log "semantic index stale". |

### Phase 6 — frontend surface

**TypeScript types** (`src/lib/db/types.ts` — as implemented):

```ts
export interface SemanticStatus {
  enabled: boolean;
  keyConfigured: boolean;
  meaningEnabled: boolean;
  visualEnabled: boolean;
  rerankEnabled: boolean;
  textModel: string;
  imageModel: string;
  rerankerModel: string;
  textIndexed: number;
  imageIndexed: number;
  pending: number;
  failed: number;
  isRunning: boolean;
  isPaused: boolean;
  lastError: string | null;
}

export interface JinaTestResult {
  ok: boolean;
  latencyMs: number;
  textDim: number;
  imageDim: number;
  message: string;
}

export interface EmbeddingProgress {
  status: 'started' | 'processing' | 'paused' | 'done' | 'error';
  kind: 'text' | 'image';
  processed: number;
  total: number;
  failed: number;
}
```

`SearchPage` gains two optional booleans (`semantic`, `reranked`) so the UI
can say how a result set was ordered without inventing a new ranking object.

**Command wrappers** (`src/tauri/commands.ts` — as implemented):

```ts
export function getSemanticStatus(): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('get_semantic_status');
}

export function setJinaApiKey(key: string): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('set_jina_api_key', { key });
}

export function clearJinaApiKey(): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('clear_jina_api_key');
}

export function testJinaConnection(): Promise<JinaTestResult> {
  return invoke<JinaTestResult>('test_jina_connection');
}

export function startSemanticIndex(): Promise<SemanticStatus> {
  return invoke<SemanticStatus>('start_semantic_index');
}
// pauseSemanticIndex / resumeSemanticIndex / rebuildSemanticIndex — same shape
```

**Event wrapper** (`src/tauri/events.ts`):

```ts
export const EMBEDDING_PROGRESS_EVENT = 'embedding-progress';

export function listenEmbeddingProgress(
  handler: (payload: EmbeddingProgress) => void,
): Promise<UnlistenFn> {
  return listen<EmbeddingProgress>(EMBEDDING_PROGRESS_EVENT, (event) => handler(event.payload));
}
```

**Settings UI.** `src/components/settings/JinaRankingSettings.tsx` (new
component, following the existing `SettingsSection` + `Switch` pattern):

- API key field — password input, write-only, with "Test connection"
  (shows latency) and "Remove".
- "Search the text in images by what it means" toggle — reuses the existing
  `meaning_search_enabled` key, and states plainly that the OCR text is
  uploaded to Jina.
- "Search by what images look like" toggle — reuses `visual_search_enabled`,
  and states plainly that thumbnails are uploaded.
- "Re-rank the top results" toggle — `jina_rerank_enabled`.
- Model pickers for text embeddings, image embeddings and the reranker.
- Index panel: vectors stored, pending, failed, plus Build / Pause / Resume /
  Rebuild, and live progress from `embedding-progress`.

**Search UI.** The results header can use the new booleans so a degraded
search stays visible:

```tsx
{page.reranked && (
  <span className="text-xs text-slate-500">Ranked by AI relevance</span>
)}
```

**Exit criteria:** a user can paste a key, index their library, and see AI
ranked results; with the toggle off, the UI shows nothing about AI at all.

### Phase 7 — optional extras (see §11)

Cloud OCR fallback and multimodal mode. Each is a separate switch, off by
default, and each is a separate approval under the AGENTS.md boundaries.

---

## 11. Optional extras — Jina OCR fallback, ReaderLM-v2, multimodal

> **Status: not implemented.** The shipped pipeline uses the Jina embedding and
> reranking models only. Nothing in this section exists in the codebase; it is
> the evaluated design for the *next* increment, kept here because the
> analysis (cost, licensing, privacy) is what makes those decisions
> reviewable. Nothing below is shipped.

### 11.1 `jina-ocr-v1` cloud OCR fallback

**When it helps.** Local OCR (Windows OCR / Apple Vision / ML Kit /
Tesseract) returns nothing or low confidence for: handwriting, receipts with
tiny anti-aliased text, screenshots of PDFs, and non-Latin scripts the local
engine lacks. In those cases the image is *not* searchable, so a cloud
transcription recovers it.

**Flow** (mirrors the documented cloud-OCR flow in `docs/security-plan.md`):

1. The user has enabled a cloud OCR switch (not implemented; would be
   `jina_cloud_ocr_enabled`) — Plus tier, explicit consent.
2. The local OCR result is empty **or** `confidence_avg < jina_ocr_confidence_threshold`
   (default `0.6`).
3. The app sends the image to `POST /v1/chat/completions` (`jina-ocr-v1`) with
   the image as a `data:` URI.
4. The markdown transcription is stored in `ocr_results` with
   `engine = 'jina_ocr_v1'` — the FTS5 triggers index it automatically, so
   the image immediately becomes searchable with **zero changes to the search
   path**.
5. The image bytes are discarded; only text is retained.
6. Usage is metered (the implementation does not meter yet — the cost meter
   is a follow-up) and the
   image *is* an outbound request — the consent dialog says so.

```rust
// src-tauri/src/jina/client.rs
pub async fn ocr_image(&self, image_base64: &str, mime: &str) -> JinaResult<String> {
    let body = json!({
        "model": "jina-ocr-v1",
        "messages": [{
            "role": "user",
            "content": [
                { "type": "image_url", "image_url": { "url": format!("data:{mime};base64,{image_base64}") } },
                { "type": "text", "text": "Transcribe this image faithfully as markdown." }
            ]
        }],
        "response_format": { "type": "text" }
    });
    // → choices[0].message.content
}
```

**Where to hook it.** In the OCR queue worker (`src-tauri/src/ocr/orchestrator.rs`),
after the local engine returns a poor result — *not* as a separate pass, and
only when the setting is on.

**Cost.** `jina-ocr-v1` is $0.50/1M prompt + $2.00/1M completion. A typical
screenshot of 1,500 image tokens → ~1,500 prompt + ~300 completion tokens
≈ **$0.0014 per image**. For a 1,000-image library that is ~$1.40 one-off.
It is the most expensive part of this design by three orders of magnitude
versus text embeddings — which is exactly why it stays off by default and
only fires where local OCR failed.

### 11.2 Structured metadata with `response_format: json_schema`

For receipts and invoices, ask for structure directly:

```jsonc
{
  "model": "jina-ocr-v1",
  "messages": [{ "role": "user", "content": [ /* image */ ] }],
  "response_format": {
    "type": "json_schema",
    "json_schema": {
      "name": "receipt",
      "schema": {
        "type": "object",
        "properties": {
          "vendor":  { "type": "string" },
          "total":   { "type": "string" },
          "date":    { "type": "string" },
          "currency":{ "type": "string" }
        },
        "required": ["vendor", "total"]
      }
    }
  }
}
```

The extracted fields can be stored in the images' `metadata` JSON column (it
already exists in `001_core.sql`) and turned into a searchable facet
("receipts over ₹500").

### 11.3 ReaderLM-v2 — evaluated, deferred

ReaderLM-v2 (1.54B) converts raw HTML into clean markdown/JSON. In SnapFind
its input would be OCR output that contains HTML-ish structure — but:

- the hosted `api.jina.ai/v1/chat/completions` currently pins `model:
  "jina-ocr-v1"`, so ReaderLM-v2 is reached through the **Reader API**
  (`https://r.jina.ai/<url>` with `X-Respond-With: readerlm-v2`), which
  fetches **remote URLs**, not local files;
- its licence is **CC-BY-NC 4.0**, so a commercial product needs a separate
  commercial licence from Jina.

**Verdict: not on the critical path.** Use §11.2 instead when structured
metadata is needed. Revisit only if (a) a licence is secured and (b) the app
gains a way to expose content to the Reader API.

### 11.4 Multimodal search (images in the same space as text)

`jina-embeddings-v5-omni-nano` maps text **and** images into one vector
space, so "a diagram with arrows" can retrieve a screenshot that contains one.
Two ways to use it:

- **Image vectors + text query** — index `{"image": "data:..."}` per image
  (`kind = 'image'`), query with `{"text": "..."}`. This sends the whole
  image library to Jina.
- **Multimodal rerank** (`jina-reranker-m0`) — text query against candidate
  images, with the images inlined as base64 in the request body.

Both are **separate, explicit, default-off switches** (the image channel uses
the existing `visual_search_enabled`), and both are the strongest privacy
trade-off in this document: after this is enabled, the user's images leave the
machine. The UI must state that plainly ("Your images are uploaded to Jina's
servers to build the visual index"), and the app should offer to use
thumbnails (256 px) instead of full-resolution files to reduce bandwidth.

**As implemented:** the image channel sends a **256 px thumbnail** (or a 448 px
downscale), never the original file.

**Cost/bandwidth note:** `jina-embeddings-v5-omni-nano` charges $0.02/1M
tokens and *tokens are counted for the image* — a 1024×1024 image is roughly
1,000–2,000 tokens. 10,000 images ≈ 15M tokens ≈ **$0.30**, and ~10 GB of
upload traffic. Still cheap in money, expensive in bandwidth and privacy.

---

## 12. Security and privacy

| Concern | Mitigation |
|---|---|
| **Key leakage** | Never logged; never returned in full to the webview (`mask_secret`); write-only from the frontend; stored in the local DB which is *plain SQLite* today (see AGENTS.md — do not describe it as encrypted). A follow-up should move it to the OS keychain (new dependency → needs approval). |
| **Image exfiltration** | Image bytes leave the machine **only** if `visual_search_enabled` is on (256 px thumbnails), and never at all in the current build, since the cloud OCR path is deferred. The text path sends text only. |
| **Secret in logs** | `tracing` fields around requests log `model`, `status`, `request_id`, token counts — never headers, never bodies, never the key. Add a redaction test. |
| **Untrusted content in the reranker** | OCR text is attacker-controlled (an image can contain anything). It is sent to Jina as *documents*, never as instructions. The reranker is a scoring model, so this is low-risk, but do not send OCR text to a chat model without a system prompt that forbids following it. |
| **Prompt injection via `jina-ocr-v1`** | §11.1 uses a fixed instruction and `temperature: 0`. Never interpolate user text into that instruction. |
| **Prompt injection via `response_format: json_schema`** | The schema is fixed in code; never built from user input. |
| **TLS** | `reqwest` with `rustls-tls` and certificate verification on. Never disable verification. |
| **Third-party data processing** | The UI must disclose that OCR text and (if enabled) images are processed by Jina. This is a privacy-policy item for `docs/legal-plan.md`. |
| **Local DB** | Plain SQLite — say so; do not claim encryption. Vectors are derived data and are as sensitive as the text they encode. |
| **Deleting data** | `jina_clear_index` deletes all vectors; deleting an image cascades (`ON DELETE CASCADE`). A "delete everything and forget my key" action should clear both. |

---

## 13. Testing and verification

**Rust unit tests** (colocated, matching the existing style in
`src-tauri/src/db/search.rs`):

| Test | Asserts |
|---|---|
| `jina::client::tests::embed_request_body_matches_schema` | The serialised body has `model`, `input`, `task`, `normalized` exactly as the OpenAPI schema requires; `task` defaults are never left as `text-matching`. |
| `jina::client::tests::rerank_maps_indexes_back` | A response with `index: 3` maps to the 4th document that was sent. |
| `jina::client::tests::does_not_retry_on_401` | A 401 produces exactly one request. |
| `jina::client::tests::retries_on_429_and_honours_retry_after` | 3 attempts max, waits the given delay. |
| `jina::limits::tests::token_bucket_limits_rate` | 10 requests with `rpm = 60` take ≥ 9 s (use a fake clock). |
| `jina::cache::tests::cache_hit_avoids_network` | A repeated query embedding is served from `jina_cache`. |
| `jina::vector::tests::pack_unpack_roundtrip` | Byte-exact round trip; `dot(a, a) ≈ 1.0` for a normalised vector. |
| `db::semantic::tests::top_k_similar_orders_by_similarity` | Synthetic vectors rank correctly. |
| `db::search::tests::rrf_fusion_ranks_both_channels` | A doc that is 1st lexically and 5th semantically beats a doc that is 2nd lexically and absent semantically. |
| `db::search::tests::rerank_reorders_and_preserves_length` | Applied rerank keeps every result exactly once. |
| `db::search::tests::lexical_path_is_unchanged_when_semantic_disabled` | **Regression guard**: golden output equals the pre-change output. |
| `db::search::tests::cursor_pagination_inside_a_window` | Page 2 continues the reranked window without a second API call. |

**HTTP mocking.** `reqwest` has no built-in mock; use `wiremock` (a new dev
dependency → needs approval, or hand-roll a tiny `hyper`/`axum` stub server
on `127.0.0.1:0` in `#[tokio::test]`). A hand-rolled stub avoids a new
dependency and keeps the test hermetic.

**Frontend tests** (Vitest + Testing Library, colocated):

- `src/tauri/commands.test.ts` — the new wrappers invoke the right command
  names and arguments.
- `src/components/settings/JinaRankingSettings.test.tsx` — **implemented**:
  the key field is a password input that never renders the key; saving calls
  the write-only `set_jina_api_key`; the channel toggles write through the
  shared `set_setting`; "Test connection" surfaces a rejected key with the
  exact Jina error code; the index panel reports the vector counts.

**i18n follow-up.** `JinaRankingSettings` currently ships plain English copy,
like the other settings sections did before the i18n layer landed. Its strings
(section titles, the two upload warnings, button labels) need moving into the
`en` / `hi` / `ar` catalogs — the privacy warnings in particular must not be
English-only.

**Manual verification (no live-provider e2e harness).** `test:e2e` covers
web-bundle smoke/accessibility and a mocked-IPC shell flow, not a Jina network
round-trip, so verification is:

1. `cargo test` — all unit tests pass.
2. `npm run test` — frontend tests pass.
3. `npm run typecheck` · `npm run lint` · `cd src-tauri && cargo fmt --check`.
4. With a real key: run the app, index a folder of ~50 images, and compare
   the top-10 ordering with the pure-lexical ordering. Record the before/after
   in the PR description — this is the only way to demonstrate the feature
   actually improves "most relevant first".

**Quality gate for the ranking itself.** Build a small labelled set (30
images, 10 queries, the correct image per query) and measure **nDCG@10**
before and after. Target: a statistically visible improvement (≥ 20 % relative
nDCG@10) with the semantic stage, and a further gain with the reranker. If
the reranker does not improve on RRF alone, do not ship it — it is the most
expensive stage per query.

---

## 14. Feature flags, rollout, acceptance criteria

| Flag (settings key) | Default | Stage | Ships? |
|---|---|---|---|
| `meaning_search_enabled` | `false` | Text channel — OCR text → embeddings | Yes |
| `visual_search_enabled` | `false` | Image channel — thumbnail → embeddings | Yes |
| `jina_rerank_enabled` | `true` | Reranker stage | Yes |
| `jina_rerank_top_n` | `20` | Candidates sent to the reranker | Yes |
| `jina_text_model` / `jina_omni_model` / `jina_reranker_model` | see §6.1 | Model selection | Yes |
| `jina_api_key` | `''` | Credential (never returned by `get_settings`) | Yes |
| `jina_cloud_ocr_enabled` | `false` | Cloud OCR fallback | **No — deferred (§11.1)** |

**Rollout order:**

1. Ship the client, settings and status UI behind *no* user-visible switch
   (key = empty). Nothing changes for users.
2. Ship the indexer + lexical-only reranking, opt-in. Measure nDCG@10 and
   the cost per search.
3. Ship the dense channel (RRF fusion) once the semantic index exists.
4. Ship cloud OCR fallback as a Plus-tier feature (needs the billing
   contract from `docs/billing-plan.md`).
5. Ship multimodal only if the privacy position is acceptable and the
   bandwidth cost is acceptable.

**Acceptance criteria**

- [ ] With no API key, search output is byte-identical to the current build.
- [ ] A key can be set, tested and cleared; the key is never returned in full.
- [ ] The semantic index can be built, paused, resumed and cleared, and
      reports progress.
- [ ] With the feature on, every query that reaches Jina is metered and the
      cost is displayed.
- [ ] Any Jina failure degrades to a working search, with the reason visible
      in `ranking.reason`.
- [ ] The 429 path is exercised by a test; the app never exceeds its own
      configured RPM.
- [ ] No image bytes are sent unless `visual_search_enabled` is on, and only
      256 px thumbnails are sent.
- [ ] `cargo test`, `npm run test`, `npm run typecheck`, `npm run lint`,
      `cargo fmt --check` all pass.

---

## 15. Risks and open questions

| # | Risk / question | Handling |
|---|---|---|
| R1 | **Adding `reqwest` needs approval** (AGENTS.md "ask first") | Explicit request in §2 |
| R2 | **Schema change needs review** | Migration `004_jina.sql` in §6 is the review artefact |
| R3 | The `text-matching` default task will silently ruin retrieval quality if forgotten | Always set `task` explicitly; unit test asserts it |
| R4 | Reranker scores are not comparable across queries → pagination breaks | Window-based pagination (§10.5) |
| R5 | 10,000+ images → linear scan gets slow | Acceptable to ~50k images; ANN index is a separate, approved change |
| R6 | Embedding dimension change invalidates every vector | `dim` + `model` on each row; stale-index detection (§6.3) |
| R7 | OCR text can be huge (10k+ chars) → TPM blowup | Truncate to 1,500 chars for rerank; `max_doc_length: 2048` |
| R8 | A paid plan's TPM (10M) is shared across all users of one key | Client token bucket with a conservative default; expose `jina_max_rpm`/`jina_max_tpm` |
| R9 | Jina API changes (new versions, renamed models) | Pin model ids in settings with a free-text override; treat unknown-model errors as a config bug, not a transient error |
| R10 | **Open question for the human:** should AI ranking be a paid-tier feature? It has a real per-search cost. | Needs the billing contract (`docs/billing-plan.md`) before gating; ship ungated with a visible meter in the meantime |
| R11 | **Open question:** is the app allowed to send OCR text to a third party at all under the user's privacy promise ("images never leave the machine")? | Needs a product decision — the text-only mode still sends extracted text, which may be sensitive (passwords in screenshots!) |
| R12 | **Open question:** ReaderLM-v2 and `jina-vlm` are CC-BY-NC 4.0 | Deferred; requires a commercial licence for a paid product |
| R13 | AGENTS.md says "Never — expose, log, or commit credentials" | The key must never reach git: `.env` is git-ignored? verify; the `settings` table lives in the app data dir, not the repo |

> **R11 deserves a explicit product answer.** SnapFind's screenshots routinely
> contain Wi-Fi passwords, one-time codes and bank details. Sending that OCR
> text to a third-party API — even for embeddings — changes the privacy
> proposition of the product. The honest options are (a) do not ship the text
> path for screenshots of sensitive folders, (b) ship it as an explicit,
> per-library opt-in with a first-run consent dialog, or (c) keep the semantic
> stage local (a small ONNX/Candle embedding model instead of Jina) and use
> Jina only for the reranker. **Recommendation: (c) for the text stage and
> (b) for the reranker** — but that is a product call, not a technical one.

---

## 16. Verification run for this increment

| Command | Result |
|---|---|
| `npm run typecheck` | Clean for the files in this increment; the remaining errors are in concurrently edited files owned by other workstreams (settings components, model-downloads state). |
| `npx eslint` (files touched here) | Clean. |
| `npx prettier --check` (files touched here) | Clean. |
| `npx vitest run src/components/settings/JinaRankingSettings.test.tsx src/tauri/commands.test.ts src/tauri/events.test.ts` | 13/13 passed. |
| `cd src-tauri && cargo check` | Compiles; 3 pre-existing dead-code warnings. |
| `cd src-tauri && cargo test` | 115 passed, 0 failed (Rrf fusion, rerank window, snippet, client error-mapping and indexer tests included). The live Jina round-trip test stays `ignored` — it needs a key and network access. |

**Not run:** no live call was made against `api.jina.ai` (credential use and
spending require explicit human confirmation), so the end-to-end behaviour
against the real API is unverified by me; only the shapes and error codes from
the published OpenAPI document were used. `npm run tauri build` and the e2e
scripts were not run (no working e2e harness exists in this repo).

---

## 17. Reference

- OpenAPI (authoritative, retrieved 2026-11-21): `https://api.jina.ai/openapi.json`
- Model catalogue: `GET https://api.jina.ai/v1/models` (no auth required)
- API dashboard / keys: `https://jina.ai/api-dashboard/key-manager`
- Embeddings: `https://jina.ai/embeddings/` · Reranker: `https://jina.ai/reranker/` · Reader: `https://jina.ai/reader/`
- Project docs: [`search-subsystem.md`](search-subsystem.md) ·
  [`ocr.md`](ocr.md) · [`database-plan.md`](database-plan.md) ·
  [`security-plan.md`](security-plan.md) · [`billing-plan.md`](billing-plan.md) ·
  [`testing-plan.md`](testing-plan.md)
- Project rules: [`../AGENTS.md`](../AGENTS.md)
