---
title: Database Quick Reference (Implementation)
description: Implementation-facing map of the local SQLite/FTS5 layer: connection pragmas, schema, migrations, code map, search contract, recipes, gotchas, and status.
status: partial
last_updated: 2026-11-21
tags: [database, sqlite, fts5, rusqlite, implementation, reference]
---

# Database Quick Reference (Implementation)

> **Purpose**: a short, implementation-facing map of the local SQLite layer.
> The authoritative schema, migration SQL, remote schema and PowerSync config
> are in [`database-plan.md`](./database-plan.md). This file answers "where is
> X implemented?"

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

| Object | Purpose | Defined in |
|--------|---------|------------|
| `schema_version` | migration ledger | `001_core.sql` |
| `devices` | per-installation identity | `001_core.sql` |
| `images` | file metadata, hash, folder, soft delete | `001_core.sql` |
| `ocr_results` | one OCR result per image (text + JSON blocks) | `001_core.sql` |
| `image_search` | FTS5 external-content index over `ocr_results.full_text` | `001_core.sql` |
| `ocr_ai/ad/au` | triggers keeping FTS5 in sync | `001_core.sql` |
| `tags`, `image_tags`, `smart_collections`, `settings` | organization + prefs | `002_tags.sql` |
| `powersync_metadata`, `ocr_queue` | sync state + OCR work queue | `003_sync.sql` |
| `image_embeddings`, `embedding_queue` | Jina semantic/visual vectors + work queue | `004_semantic.sql` |
| `image_groups`, `image_group_members` | SnapFind-only photo groups (virtual folders) | `005_visual_groups.sql` |

Indexes: device/folder, created_at, source, soft-delete partial index, OCR
engine/processed/confidence, queue status/image, tag lookups.

Migration SQL files live in
[`SnapFind/src-tauri/src/db/migrations/`](../SnapFind/src-tauri/src/db/migrations/).

---

## 3. Migrations

`db/migrations.rs` is forward-only with `CURRENT_VERSION = 5`:

```text
fresh DB → 001_core.sql (creates schema_version + version 1 row)
         → 002_tags.sql (version 2 row)
         → 003_sync.sql (version 3 row)
         → 004_semantic.sql (version 4 row: Jina embeddings + queue)
         → 005_visual_groups.sql (version 5 row: photo groups + grouping settings)
```

Each SQL file records its own `schema_version` row. Downgrades are not
supported. When adding `006_*`, bump `CURRENT_VERSION` and add a guarded block.
See [`SnapFind/src-tauri/src/db/migrations.rs`](../SnapFind/src-tauri/src/db/migrations.rs).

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
> image_search WHERE image_id = …` / `UPDATE …`. That form is **superseded** —
> use the form above (already in `001_core.sql`).

Repair: `INSERT INTO image_search(image_search) VALUES('rebuild');`

---

## 5. Code map

| Concern | File | Key functions |
|---------|------|---------------|
| Image CRUD, dedup, soft delete | [`db/queries.rs`](../SnapFind/src-tauri/src/db/queries.rs) | `insert_image`, `get_image`, `list_images`, `soft_delete_image` |
| OCR result upsert/read | [`db/queries.rs`](../SnapFind/src-tauri/src/db/queries.rs) | `upsert_ocr`, `get_ocr` |
| OCR queue | [`db/queries.rs`](../SnapFind/src-tauri/src/db/queries.rs) | `enqueue_ocr`, `claim_next_job`, `complete_job`, `fail_job`, `reset_failed_jobs`, `queue_status` |
| Settings & stats | [`db/queries.rs`](../SnapFind/src-tauri/src/db/queries.rs) | `get_setting`, `set_setting`, `library_stats` |
| Search, filters, snippets | [`db/search.rs`](../SnapFind/src-tauri/src/db/search.rs) | `search`, `list_folders`, `rebuild_index`, `build_match_query` |
| Row types | [`db/models.rs`](../SnapFind/src-tauri/src/db/models.rs) | `ImageRecord`, `OcrRecord`, `OcrBlock`, `QueueStatus`, `LibraryStats` |
| Search contracts | [`db/search_models.rs`](../SnapFind/src-tauri/src/db/search_models.rs) | `SearchQuery`, `SearchPage`, `SearchCursor`, `SearchFilters` |

All commands above are exposed via [`src-tauri/src/commands/`](../SnapFind/src-tauri/src/commands/)
and registered in
[`src-tauri/src/lib.rs`](../SnapFind/src-tauri/src/lib.rs).

---

## 6. Search query contract

```text
query text → quoted phrases stay exact; bare words become "word"* prefix
           → all terms ANDed; FTS5 operators in input are escaped
rank       → exact phrase +50 | multi-term +30 | recent 7d +10
             screenshot folder +15 | confidence×5 | −bm25×5
filters    → is_deleted = 0, date_from/to, folder, confidence_min, source
order      → score DESC, created_at DESC, image_id DESC
pagination → fetch limit+1 rows; emit cursor only if the extra row exists
snippet    → snippet(image_search, 1, '<mark>', '</mark>', '…', 24)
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
8. SQLCipher is stubbed; the local DB is **plaintext today**. Do not assume
   at-rest encryption is active.

---

## 9. Testing checklist (from `database-plan.md`)

- [x] Migrations 1→2→3 and 1→3 run clean on fresh DB
- [x] FTS5 triggers fire on INSERT/UPDATE/DELETE
- [x] WAL mode enabled; no lock errors under concurrent load
- [x] Cursor pagination has no gaps/duplicates
- [ ] 100K images: search <100 ms, index <2 h — not yet measured
- [ ] Backup/restore roundtrip preserves row counts and FTS index — not implemented

---

## 10. Status

| Item | State | Notes |
|------|-------|-------|
| Migrations 001–003 | ✅ | SQL files present; `CURRENT_VERSION = 3` |
| `queries.rs` CRUD + queue | ✅ | unit tests present; all queue ops implemented |
| FTS5 search engine | ✅ | implemented in `db/search.rs`; commands registered |
| SQLCipher enablement | ⬜ | plaintext DB today; `encrypted` feature stub |
| Backup/restore command | ⬜ | designed in `database-plan.md` |

Legend: ✅ implemented · 🟡 partial · ⬜ not started.

---

## 11. Related documents

| Topic | File |
|-------|------|
| Full schema, remote DB, PowerSync | [`./database-plan.md`](./database-plan.md) |
| Migrations policy | [`./../AGENTS.md`](./../AGENTS.md), [`./contributing.md`](./contributing.md) |
| Search subsystem | [`./search-subsystem.md`](./search-subsystem.md) |
| Testing | [`./testing-plan.md`](./testing-plan.md) |
| Security/encryption | [`./security-plan.md`](./security-plan.md) |
| Week-by-week delivery | [`./implementation-plan.md`](./implementation-plan.md) |
