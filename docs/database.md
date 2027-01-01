---
title: Database Quick Reference (Implementation)
description: Implementation-facing map of the local SQLite/FTS5 layer: connection pragmas, schema, migrations, code map, search contract, recipes, gotchas, and status.
status: partial
last_updated: 2026-12-16
tags: [database, sqlite, fts5, rusqlite, implementation, reference]
---

# Database Quick Reference (Implementation)

> **Purpose**: implementation-facing map of the local SQLite layer. Runtime migration SQL under `SnapFind/src-tauri/src/db/migrations/` is authoritative. `database-plan.md` is an earlier design baseline (v3) with deferred sync proposals; do not use its schema snippets as current runtime state.

## Table of contents

- [1. Connection setup](#1-connection-setup)
- [2. Schema map](#2-schema-map)
- [3. Migrations](#3-migrations)
- [4. FTS5 index & triggers](#4-fts5-index--triggers)
- [5. Code map](#5-code-map)
- [6. Search query contract](#6-search-query-contract)
- [7. Common recipes](#7-common-recipes)
- [8. Gotchas](#8-gotchas)
- [9. Testing checklist](#9-testing-checklist)
- [10. Status](#10-status)
- [11. Related documents](#11-related-documents)

---

## 1. Connection setup

```rust
// SnapFind/src-tauri/src/db/mod.rs
pub fn configure(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA cache_size = -32768;
         PRAGMA temp_store = MEMORY;
         PRAGMA mmap_size = 268435456;
         PRAGMA foreign_keys = ON;",
    )
}
```

One connection per app, owned by `DbState`/`AppState` (mutex-guarded). Tests use
`open_in_memory()` with the same pragmas. The DB is opened plaintext
(`open(&data_dir.join("snapfind.db"), None)`) — SQLCipher is stubbed and not
enabled today.

---

## 2. Schema map

| Object                                                 | Purpose                                                  | Defined in              |
| ------------------------------------------------------ | -------------------------------------------------------- | ----------------------- |
| `schema_version`                                       | migration ledger                                         | `001_core.sql`          |
| `devices`                                              | per-installation identity                                | `001_core.sql`          |
| `images`                                               | file metadata, hash, folder, soft delete                 | `001_core.sql`          |
| `ocr_results`                                          | one OCR result per image (text + JSON blocks)            | `001_core.sql`          |
| `image_search`                                         | FTS5 external-content index over `ocr_results.full_text` | `001_core.sql`          |
| `ocr_ai/ad/au`                                         | triggers keeping FTS5 in sync                            | `001_core.sql`          |
| `tags`, `image_tags`, `smart_collections`, `settings`  | organization + prefs                                     | `002_tags.sql`          |
| `powersync_metadata`, `ocr_queue`                      | sync state + OCR work queue                              | `003_sync.sql`          |
| `image_embeddings`, `embedding_queue`                  | Jina semantic/visual vectors + work queue                | `004_semantic.sql`      |
| `image_groups`, `image_group_members`                  | SnapFind-only photo groups (virtual folders)             | `005_visual_groups.sql` |
| Face tables (`face_scans`, faces, people, memberships) | Opt-in local face search and People clustering           | `006_faces.sql`         |
| `image_search_trgm`                                    | trigram FTS5 index for fuzzy/typo-tolerant matching      | `007_trigram.sql`       |
| settings seed (crash reporting)                        | privacy default: crash reporting opt-in                  | `008_privacy_defaults.sql` |
| `local_embeddings`                                     | on-device CLIP vectors (exact cosine scan)               | `009_local_clip.sql`    |
| `local_meaning_embeddings`                             | on-device EmbeddingGemma vectors (meaning channel)       | `010_local_meaning.sql` |

Indexes: device/folder, created_at, source, soft-delete partial index, OCR
engine/processed/confidence, queue status/image, tag lookups.

Migration SQL files live in
[`SnapFind/src-tauri/src/db/migrations/`](../SnapFind/src-tauri/src/db/migrations/).

---

## 3. Migrations

`db/migrations.rs` is forward-only with `CURRENT_VERSION = 12`:

```text
fresh DB → 001_core.sql (creates schema_version + version 1 row)
         → 002_tags.sql (version 2 row: tags + smart collections)
         → 003_sync.sql (version 3 row: PowerSync metadata + OCR queue)
         → 004_semantic.sql (version 4 row: Jina embeddings + queue)
         → 005_visual_groups.sql (version 5 row: photo groups + grouping settings)
         → 006_faces.sql (version 6 row: local face search data)
         → 007_trigram.sql (version 7 row: trigram FTS5 for fuzzy matching)
         → 008_privacy_defaults.sql (version 8 row: crash reporting opt-in)
         → 009_local_clip.sql (version 9 row: local CLIP embeddings)
         → 010_local_meaning.sql (version 10 row: local EmbeddingGemma embeddings)
         → 011_gallery_upload_queue.sql (version 11 row: resumable cloud gallery upload queue)
         → 012_raw_and_exif_camera.sql (version 12 row: camera RAW flag + EXIF camera columns)
```

Each SQL file records its own `schema_version` row. Downgrades are not
supported. When adding the next migration (`013_*`), bump `CURRENT_VERSION` and add a guarded block. See [`SnapFind/src-tauri/src/db/migrations.rs`](../SnapFind/src-tauri/src/db/migrations.rs).

---

## 4. FTS5 index & triggers

```sql
CREATE VIRTUAL TABLE image_search USING fts5(
    image_id UNINDEXED,
    full_text,
    content='ocr_results',
    content_rowid='rowid',
    tokenize='porter unicode61 remove_diacritics 1'
);
```

For an **external-content** FTS5 table, delete/update must use the special
`delete` command keyed by rowid (the canonical SQLite pattern):

```sql
CREATE TRIGGER ocr_ad AFTER DELETE ON ocr_results BEGIN
    INSERT INTO image_search(image_search, rowid, image_id, full_text)
    VALUES ('delete', old.rowid, old.image_id, old.full_text);
END;
CREATE TRIGGER ocr_au AFTER UPDATE ON ocr_results BEGIN
    INSERT INTO image_search(image_search, rowid, image_id, full_text)
    VALUES ('delete', old.rowid, old.image_id, old.full_text);
    INSERT INTO image_search(rowid, image_id, full_text)
    VALUES (new.rowid, new.image_id, new.full_text);
END;
```

> Note: the older trigger snippet in `design-plan.md` uses `DELETE FROM
image_search WHERE image_id = …` / `UPDATE …`. That form is **superseded** —
> use the form above (already in `001_core.sql`).

Repair: `INSERT INTO image_search(image_search) VALUES('rebuild');`

---

## 5. Code map

| Concern                        | File                                                                   | Key functions                                                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Image CRUD, dedup, soft delete | [`db/queries.rs`](../SnapFind/src-tauri/src/db/queries.rs)             | `insert_image`, `get_image`, `list_images`, `soft_delete_image`                                                                  |
| OCR result upsert/read         | [`db/queries.rs`](../SnapFind/src-tauri/src/db/queries.rs)             | `upsert_ocr`, `get_ocr`                                                                                                          |
| OCR queue                      | [`db/queries.rs`](../SnapFind/src-tauri/src/db/queries.rs)             | `enqueue_ocr`, `claim_next_job`, `recover_interrupted_ocr_jobs`, `complete_job`, `fail_job`, `reset_failed_jobs`, `queue_status` |
| Settings & stats               | [`db/queries.rs`](../SnapFind/src-tauri/src/db/queries.rs)             | `get_setting`, `set_setting`, `library_stats`                                                                                    |
| Search, filters, snippets      | [`db/search.rs`](../SnapFind/src-tauri/src/db/search.rs)               | `search`, `list_folders`, `rebuild_index`, `build_match_query`                                                                   |
| Row types                      | [`db/models.rs`](../SnapFind/src-tauri/src/db/models.rs)               | `ImageRecord`, `OcrRecord`, `OcrBlock`, `QueueStatus`, `LibraryStats`                                                            |
| Search contracts               | [`db/search_models.rs`](../SnapFind/src-tauri/src/db/search_models.rs) | `SearchQuery`, `SearchPage`, `SearchCursor`, `SearchFilters`                                                                     |

All commands above are exposed via [`src-tauri/src/commands/`](../SnapFind/src-tauri/src/commands/)
and registered in
[`src-tauri/src/lib.rs`](../SnapFind/src-tauri/src/lib.rs).

---

## 6. Search query contract

```text
query text → FTS5 lexical retrieval; quoted phrases and bare terms are escaped
channels   → lexical + trigram + filename; optional Jina text/image channels;
              on-device CLIP/EmbeddingGemma meaning when the local model is ready
rank       → RRF in db/hybrid.rs; optional Jina rerank for the candidate window
filters    → soft-delete, dates, folder, confidence, source and tags (OR across
             selected tag ids; see SearchQuery)
pagination → cursor/limit contract is defined in db/search_models.rs
snippet    → FTS5 snippet for lexical hits; local best-effort snippet for semantic hits
```

Full contract and integration steps: [`search-subsystem.md`](./search-subsystem.md).

---

## 7. Common recipes

```sql
-- Library stats
SELECT COUNT(*) AS total, COUNT(o.image_id) AS ocr_done, AVG(o.confidence_avg)
FROM images i LEFT JOIN ocr_results o ON o.image_id = i.id
WHERE i.is_deleted = 0;

-- Duplicates across devices
SELECT file_hash, COUNT(*) AS n, GROUP_CONCAT(device_id) AS devices
FROM images WHERE is_deleted = 0 GROUP BY file_hash HAVING n > 1;

-- Queue backlog
SELECT status, COUNT(*) FROM ocr_queue GROUP BY status;
```

---

## 8. Gotchas

1. **FTS5 helpers need the real table name**, not an alias:
   `snippet(image_search, …)` / `bm25(image_search, …)`.
2. `MATCH` cannot be used inside a `CASE` expression — use a correlated
   `EXISTS (SELECT 1 FROM image_search … WHERE … MATCH :phrase)`.
3. External-content FTS columns are read from the content table by name —
   `image_id` and `full_text` both come from `ocr_results`.
4. Timestamps are **milliseconds** everywhere; the SQL defaults use
   `strftime('%s','now')*1000`.
5. Soft deletes never hard-delete rows (sync tombstones); filter
   `is_deleted = 0` in every user-facing query.
6. `LIMIT` uses a bound `fetch_limit` (page size + 1) for cursor pagination.
7. Proc-macro build scripts need a working linker on Windows even for
   `cargo check`.
8. SQLCipher is opt-in behind `--features encrypted` (bundled SQLCipher + vendored OpenSSL); default builds are **plaintext today**. Do not assume at-rest encryption is active.

---

## 9. Testing checklist (from `database-plan.md`)

- [x] Migrations 001–012 are wired for fresh DBs (Rust suite: 278 passed, 1 ignored)
- [x] FTS5 triggers fire on INSERT/UPDATE/DELETE
- [x] WAL mode enabled; no lock errors under concurrent load
- [x] Cursor pagination has no gaps/duplicates
- [ ] 100K images: search <100 ms, index <2 h — not yet measured
- [x] Backup/restore roundtrip preserves row counts and FTS index (JSONL export/import in `commands/backup.rs`)

---

## 10. Status

| Item                      | State | Notes                                                                              |
| ------------------------- | ----- | ---------------------------------------------------------------------------------- |
| Migrations 001–012        | ✅    | SQL files present; `CURRENT_VERSION = 12`                                           |
| `queries.rs` CRUD + queue | ✅    | unit tests present; all queue ops implemented                                      |
| FTS5 + hybrid search      | ✅    | lexical retrieval in `db/search.rs`; RRF in `db/hybrid.rs`; optional Jina channels |
| SQLCipher enablement      | 🟡    | opt-in `--features encrypted` (bundled-sqlcipher-vendored-openssl); default builds remain plaintext |
| Backup/restore command    | ✅    | JSONL export/restore in `commands/backup.rs` (metadata only, no image bytes)       |

Legend: ✅ implemented · 🟡 partial · ⬜ not started.

---

## 11. Related documents

| Topic                                  | File                                                                         |
| -------------------------------------- | ---------------------------------------------------------------------------- |
| Historical schema design baseline (v3) | [`./database-plan.md`](./database-plan.md)                                   |
| Migrations policy                      | [`./../AGENTS.md`](./../AGENTS.md), [`./contributing.md`](./contributing.md) |
| Search subsystem                       | [`./search-subsystem.md`](./search-subsystem.md)                             |
| Testing                                | [`./testing-plan.md`](./testing-plan.md)                                     |
| Security/encryption                    | [`./security-plan.md`](./security-plan.md)                                   |
| Current delivery order                 | [`./plan.md`](./plan.md)                                                     |
