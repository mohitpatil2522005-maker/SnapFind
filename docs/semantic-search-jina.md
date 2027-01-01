---
title: "Semantic + Visual Search with Jina AI — Implementation Plan"
description: "Hybrid ranking plan (FTS5 + Jina embeddings + Jina reranker) for SnapFind, with data model, IPC contract, failure modes and verification."
status: implemented
last_updated: 2026-11-22
tags: [search, semantic, embeddings, rerank, jina, rrf, sqlite]
---

# Semantic + visual search with Jina AI

Goal: the image the user means should be the first result, not just *a* result.
Lexical FTS5 finds documents containing the query tokens; it cannot rank
`wifi password is hunter2` above `network password notes` when both match, and
it cannot find a receipt for `"bill"` when the screenshot says `"invoice total"`.
This plan adds two recall channels and a precision stage on top of the existing
FTS5 search:

| Channel | Source | Model |
|---|---|---|
| lexical | `image_search` (FTS5, already implemented) | — |
| semantic text | OCR text of each image | `jina-embeddings-v5-text-small` (256-dim Matryoshka) |
| visual | image thumbnail / file | `jina-embeddings-v5-omni-nano` (256-dim Matryoshka) |
| precision | top-N fused candidates | `jina-reranker-v3.5` |

Fusion uses Reciprocal Rank Fusion (RRF); reranking is a bounded bonus on the
top window. Everything degrades to today's lexical search when the key is
missing, the network is down, or the toggles are off.

## Verified API facts (checked against api.jina.ai in this session)

- Base URL `https://api.jina.ai/v1`, bearer auth.
- `GET /models` lists the live catalogue. Relevant ids:
  - `jina-embeddings-v5-text-small` (1024-dim, `dimensions` param supported)
  - `jina-embeddings-v5-text-nano` (cheaper, 8192 ctx)
  - `jina-embeddings-v5-omni-nano` (text+image+video+audio, 768-dim default)
  - `jina-embeddings-v5-omni-small` (1024-dim)
  - `jina-reranker-v3.5`, `jina-reranker-v3`
  - `jina-clip-v2` (1024-dim, image input accepted)
- `POST /embeddings`:
  ```json
  {
    "model": "jina-embeddings-v5-text-small",
    "task": "retrieval.query",
    "dimensions": 256,
    "input": ["wifi password"]
  }
  ```
  Image input is mixed into the same `input` array:
  ```json
  { "model": "jina-embeddings-v5-omni-nano", "task": "retrieval.passage",
    "dimensions": 256, "input": [{"image": "data:image/jpeg;base64,..."}, "receipt total"] }
  ```
  Response: `{"model":..., "usage":{...}, "data":[{"index":0,"embedding":[...]}]}`.
  `task` values used here: `retrieval.query` for the user query,
  `retrieval.passage` for stored OCR text and images.
- `POST /rerank`:
  ```json
  { "model": "jina-reranker-v3.5", "query": "wifi password",
    "documents": ["...", "..."], "top_n": 20 }
  ```
  Response: `{"results":[{"index":0,"relevance_score":0.405,"document":{"text":"..."}}]}`.
  Scores are unbounded (negative is common), so they are min-max normalised
  before being used as a bonus, never compared to FTS scores directly.
- Measured cost shape: a 1×1 test image costs 256 image tokens on
  `v5-omni-nano`; text is ~3–8 tokens per short passage. At list price that is
  roughly ₹0.05 per 1,000 thumbnails — cheap enough to index once per image.
- No rate-limit headers were returned for this key, so the client stays
  conservative: one batch in flight, 120 ms between batches, exponential
  backoff on 429/5xx, and a hard stop on 401/403.

## Privacy / consent model (hard requirement)

OCR text and thumbnails leave the machine **only** when the matching toggle is
on. This is explicit in the UI copy:

| Setting | What is uploaded | Default |
|---|---|---|
| `meaning_search_enabled` | OCR text of indexed images (batched) | `false` |
| `visual_search_enabled` | 256 px thumbnails (batched) | `false` |
| `jina_rerank_enabled` | the query + OCR text of the top ~20 candidates | `true` (only used when a key is configured) |

- The API key is stored in the local `settings` table and is **never** returned
  by `get_settings` (filtered server-side), never logged, never synced.
- Turning a toggle off stops future uploads; `rebuild_semantic_index` with only
  text enabled re-embeds text only.
- No key → no network call at all; search behaves exactly as before.

## Data model (migration `004_semantic.sql`; schema now at `CURRENT_VERSION = 12`)

```sql
CREATE TABLE image_embeddings (
    image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('text','image')),
    model TEXT NOT NULL,
    dimensions INTEGER NOT NULL,
    source_hash TEXT NOT NULL,   -- sha256 of embedded content (stale detection)
    vector BLOB NOT NULL,        -- little-endian f32[], L2-normalised
    created_at INTEGER NOT NULL,
    PRIMARY KEY (image_id, kind)
);

CREATE TABLE embedding_queue (
    image_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    priority INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',  -- pending|processing|done|failed
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER,
    PRIMARY KEY (image_id, kind)
);
```

Vectors are stored L2-normalised so cosine similarity is a dot product.
An existing image keeps its old vector until a fresh one is written, so a
re-OCR never leaves a hole. The queue is idempotent per `(image_id, kind)`.

## Backend modules

| Path | Responsibility |
|---|---|
| `src/jina/mod.rs` | config loaded from `settings`, re-exports |
| `src/jina/client.rs` | blocking HTTP: `embed`, `rerank`, `test_connection`; retry/backoff/timeouts; no key logging |
| `src/jina/vector.rs` | blob encode/decode, normalise, cosine, RRF, `EmbeddingCache` |
| `src/jina/indexer.rs` | background embedding worker + `embedding-progress` events |
| `src/db/semantic.rs` | queue/embedding SQL, enqueue hooks, status counts |
| `src/db/semantic_models.rs` | IPC types (`SemanticStatus`, `JinaTestResult`, `EmbeddingProgress`) |
| `src/db/hybrid.rs` | channels, fusion, rerank stage, snippet fallback |
| `src/commands/semantic.rs` | `get_semantic_status`, `start/pause/resume_semantic_index`, `rebuild_semantic_index`, `set_jina_api_key`, `clear_jina_api_key`, `test_jina_connection` |

Search stays synchronous from the IPC caller's point of view (`search_images`),
using a blocking HTTP client with tight timeouts. The indexer reuses the
existing OCR-worker pattern (`tauri::async_runtime::spawn_blocking` + atomics).

## Ranking

Window: `W = 200` candidates (respecting filters), independent of the page
size, so pagination is stable.

```
fused(image) = 1/(60 + rank_lex) * 1.0
             + 1/(60 + rank_text) * 1.0
             + 1/(60 + rank_visual) * 0.8        (0 when a channel is off)

normalised  = (rerank_score - min) / (max - min)       over the rerank batch
final       = fused + 0.02 * max(0, normalised)        (top N only)
```

- RRF keeps the channels comparable without score calibration.
- The rerank bonus is bounded to ~one rank-1 channel weight: it can promote a
  document across a full rank position or two, but cannot fabricate relevance.
- Ties break on `created_at DESC, image_id DESC` (same rule as today), so the
  cursor remains deterministic.
- Semantic-only hits (no FTS match) get a local snippet built around the first
  matching query term, so result cards still show highlighted evidence.

## Caching and rate limits

| Cache | Key | Bound |
|---|---|---|
| embedding matrix | `kind` + `MAX(created_at)` stamp | reloaded only when the indexer writes |
| query vector | model + task + dims + text | 64 entries, 5 min TTL |
| rerank result | model + query + doc ids/hash | 32 entries, 5 min TTL |

The matrix cache is invalidated by the indexer (same process). Embeddings are
requested at 256 dimensions to keep the cache at ~1 KB/image (~100 MB for
100k images) while losing little retrieval quality.

## IPC contract

```ts
type SemanticStatus = {
  enabled: boolean; keyConfigured: boolean;
  meaningEnabled: boolean; visualEnabled: boolean; rerankEnabled: boolean;
  textModel: string; imageModel: string; rerankerModel: string;
  textIndexed: number; imageIndexed: number;
  pending: number; failed: number;
  isRunning: boolean; isPaused: boolean; lastError: string | null;
};

type JinaTestResult = { ok: boolean; latencyMs: number; textDim: number;
  imageDim: number; message: string };

type EmbeddingProgress = { status: 'started'|'processing'|'paused'|'done'|'error';
  kind: 'text'|'image'; processed: number; total: number; failed: number };
```

`SearchPage` gains two optional booleans, `semantic` and `reranked`, so the UI
can show which channels produced the page. Existing clients ignore them.

## Failure modes

| Situation | Behaviour |
|---|---|
| no key / toggles off | lexical search only, zero network calls |
| 401/403 | indexer stops, `jina_last_error` set, status shows "key rejected"; search stays lexical |
| 429 / 5xx | 3 attempts with backoff, then the batch is marked failed and search stays lexical |
| timeout (>8 s embed, >6 s rerank) | channel skipped for that query, lexical results returned |
| model returns wrong count/dims | channel skipped, indexer marks the batch failed (no partial writes) |
| deleted image | embeddings cascade-delete with `images` |

## Verification

```bash
cd SnapFind/src-tauri && cargo test          # vector math, RRF, client parsing, semantic SQL
cd SnapFind/src-tauri && cargo check
cd SnapFind && npm run test                  # command wrappers + settings panel
cd SnapFind && npm run typecheck
```

## Deliberately out of scope

- ReaderLM-v2 HTML parsing and `jina-ocr-v1` OCR: SnapFind already has
  on-device OCR; sending raw pages would duplicate it and add upload surface.
- Streaming/async clients, ANN indexes (brute force is fine at desktop scale).
- Sync/billing: the embeddings table is local-only and is excluded from the
  planned sync schema.
