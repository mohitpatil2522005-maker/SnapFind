---
title: Search Subsystem — Integration Notes
description: FTS5 search IPC contract, query builder, ranking, filters, snippets, and cursor pagination for PhotoText Search / SnapFind.
status: implemented
last_updated: 2026-11-21
tags: [search, fts5, ipc, rust, typescript, ranking, pagination]
---

# Search subsystem — integration notes

The search subsystem is implemented and wired into the app. Commands
`search_images`, `list_search_folders`, and `rebuild_search_index` are
registered in [`SnapFind/src-tauri/src/lib.rs`](../SnapFind/src-tauri/src/lib.rs).
It does not modify `Cargo.toml` or the migration files (FTS5 tables and
triggers are created by `001_core.sql`).

## Table of contents

- [Files owned by this subsystem](#files-owned-by-this-subsystem)
- [Integration steps (reference)](#integration-steps-reference)
- [IPC contract](#ipc-contract)
- [Behavior notes](#behavior-notes)
- [Related documents](#related-documents)

---

## Files owned by this subsystem

| File | Purpose |
|------|---------|
| [`src-tauri/src/db/search.rs`](../SnapFind/src-tauri/src/db/search.rs) | FTS5 query builder, ranking, filters, snippets, pagination, `SearchState`, unit tests |
| [`src-tauri/src/db/search_models.rs`](../SnapFind/src-tauri/src/db/search_models.rs) | Request/response types and `SearchError` |
| [`src-tauri/src/commands/search.rs`](../SnapFind/src-tauri/src/commands/search.rs) | Tauri commands |

---

## Integration steps (reference)

These steps have been applied to the codebase; they are retained here as a
reference for how the subsystem was integrated.

1. `rusqlite` and `thiserror` are already dependencies of `Cargo.toml`.
2. Modules are declared:
   - `pub mod search;` and `pub mod search_models;` in
     [`src-tauri/src/db/mod.rs`](../SnapFind/src-tauri/src/db/mod.rs)
   - `pub mod commands;` in `lib.rs`
   - `pub mod search;` in `src-tauri/src/commands/mod.rs`
3. The search state shares the same connection used by the rest of the app (the
   search tables are created by migration `001_core.sql`). A single `DbState`
   connection is used rather than managing a second connection.
4. Commands are registered in `lib.rs` `invoke_handler`:
   ```rust
   .invoke_handler(tauri::generate_handler![
       commands::search::search_images,
       commands::search::list_search_folders,
       commands::search::rebuild_search_index,
   ])
   ```

---

## IPC contract

`search_images(query)` — `query` is camelCase JSON:

```ts
type SearchQuery = {
  text: string;
  filters?: {
    dateFrom?: number | null;   // Unix ms
    dateTo?: number | null;
    folder?: string | null;     // exact folder match
    confidenceMin?: number | null; // 0.0–1.0
    source?: string | null;
    tagIds?: string[] | null;   // OR across selected tag ids; null/empty = off
  };
  limit?: number;     // default 50, clamped to 1–200
  cursor?: { score: number; createdAt: number; imageId: string } | null;
  // On-device EmbeddingGemma query vector (LE f32 bytes, 256 dims, model
  // prefixes applied) — powers the local meaning channel without a cloud key.
  queryEmbedding?: Uint8Array | null;
};
```

Returns `SearchPage { results, nextCursor, query, semantic, reranked }`. Each `SearchResult`
contains `imageId`, `filePath`, `thumbnailPath`, `folder`, `source`,
`createdAt`, `engine`, `confidence`, `score`, `snippet` (with `<mark>` tags)
and `fullText`. Pass `nextCursor` back unchanged to fetch the next page;
`nextCursor === null` means the last page.

Other commands: `list_search_folders()` → `FolderInfo[]`;
`rebuild_search_index()` → `void`.

All commands live in [`src-tauri/src/commands/search.rs`](../SnapFind/src-tauri/src/commands/search.rs).

## Behavior notes

- Bare words become FTS5 **prefix** queries (`invoi` matches `invoice`).
- Double-quoted phrases are exact; an exact phrase boosts rank by 50.
- All terms are ANDed. FTS5 operators in user input (`OR`, `NEAR`, `-`, `*`,
  quotes) are escaped, so they cannot break the query.
- Score = exact phrase (50) + multi-term (30) + recent-7-days (10) +
  screenshot folder (15) + confidence×5 − bm25×5.
- Soft-deleted images (`is_deleted = 1`) are always excluded.
- The FTS index is external-content over `ocr_results`; triggers in
  `001_core.sql` keep it in sync. `rebuild_search_index()` repairs it.

### Hybrid ranking (Jina, opt-in)

When an API key is configured and the matching setting is on, `search_images`
adds channels on top of FTS5 and fuses them with Reciprocal Rank Fusion
(`K = 60`): lexical (FTS5 rank), semantic text (`jina-embeddings-v5-text-small`
over OCR text), and visual (`jina-embeddings-v5-omni-nano` over thumbnails).
The top `jina_rerank_top_n` candidates are then ordered by
`jina-reranker-v3.5`; reranked candidates score in `[0.55, 1.0]` and the rest
stay below `0.5`, so reranking reorders the top window but cannot invent
relevance. Semantic-only hits get a locally built `<mark>` snippet.

Everything is gated on explicit consent, and any network failure degrades to
lexical-only results (`semantic`/`reranked` report what was actually used):

| Setting | Effect |
|---|---|
| `jina_api_key` | enables the pipeline; never returned by `get_settings` |
| `meaning_search_enabled` | OCR text is sent for embeddings + semantic channel |
| `visual_search_enabled` | thumbnails are sent for embeddings + visual channel |
| `jina_rerank_enabled` | query + top candidates' text are sent to the reranker |

The search command uses its own SQLite connection (`SearchState`) so a slow
semantic query never blocks OCR/import writes. Indexing runs in a background
worker (`src/jina/indexer.rs`) that emits `embedding-progress`.
See [`semantic-search-jina.md`](./semantic-search-jina.md) for the full plan,
costs and failure modes.

Verification: `cd SnapFind/src-tauri && cargo test db::search db::hybrid jina`.

---

## Related documents

| Topic | File |
|-------|------|
| Database implementation reference | [`./database.md`](./database.md) |
| Database schema & migrations | [`./database-plan.md`](./database-plan.md) |
| System context & IPC contract | [`./architecture.md`](./architecture.md) |
| Week 3 delivery tasks | [`./implementation-plan.md`](./implementation-plan.md) |
