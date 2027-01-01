---
title: Database Schema & Migration Plan
description: Historical SQLite schema design baseline (version 3) plus deferred PowerSync design. Current runtime schema is migrations 001–012; verify against source and database.md.
status: historical-reference
last_updated: 2026-11-27
tags: [database, sqlite, fts5, migration, schema, sqlcipher, queries]
---

# Database Schema & Migration Plan

> **Historical design baseline, not current schema authority.** This plan describes an earlier schema version and contains deferred sync designs. Runtime migrations are `001_core.sql` through `012_raw_and_exif_camera.sql` (`CURRENT_VERSION = 12`). Verify actual schema and query behavior in `SnapFind/src-tauri/src/db/migrations/` and `docs/database.md` before making any database change. Device sync remains deferred; Supabase gallery sharing is separate.

## Table of contents

- [Overview](#overview)
- [Schema (Current Version: 3)](#schema-current-version-3)
- [Migration System (Rust)](#migration-system-rust)
- [Migration Files](#migration-files)
- [Query Patterns (Optimized)](#query-patterns-optimized)
- [Performance Tuning](#performance-tuning)
- [Backup & Restore](#backup--restore)
- [Supabase Schema (Post-MVP Sync)](#supabase-schema-post-mvp-sync)
- [PowerSync Config (`powersync.yml`)](#powersync-config-powersyncyml)
- [Data Retention & Cleanup](#data-retention--cleanup)
- [Testing Checklist](#testing-checklist)
- [Related Documents](#related-documents)

---

## Overview

- **Engine**: SQLite 3.45+ (native via `rusqlite` on desktop/mobile). There is no web build, so `sql.js` WASM is not used.
- **Full-text**: FTS5 (built-in).
- **Encryption**: SQLCipher (AES-256) support is stubbed (`encrypted` feature); the local DB is **plaintext today**. Encryption is planned for the Plus tier and is deferred.
- **Migrations**: Rust-based, versioned, run on startup.

---

## Schema (Current Version: 3)

### Core Tables

```sql
-- Version tracking
CREATE TABLE schema_version (
    version INTEGER PRIMARY KEY,
    applied_at INTEGER DEFAULT (strftime('%s','now')*1000),
    description TEXT
);
INSERT INTO schema_version (version, description) VALUES (3, 'Add tags and sync metadata');

-- Devices (for cross-device dedup)
CREATE TABLE devices (
    id TEXT PRIMARY KEY,                    -- UUID v4
    name TEXT NOT NULL,                     -- "Mohit's MacBook Pro"
    platform TEXT NOT NULL,                 -- 'windows', 'macos', 'linux', 'ios', 'android'
    created_at INTEGER DEFAULT (strftime('%s','now')*1000),
    last_seen_at INTEGER
);

-- Images (immutable after insert, except thumbnail_path)
CREATE TABLE images (
    id TEXT PRIMARY KEY,                    -- UUID v4
    device_id TEXT NOT NULL REFERENCES devices(id),
    file_hash TEXT NOT NULL,                -- SHA256 hex (64 chars)
    file_path TEXT NOT NULL,                -- Absolute local path
    thumbnail_path TEXT,                    -- Relative to app data dir
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    mime_type TEXT NOT NULL,                -- 'image/jpeg', 'image/png', 'image/heic', 'image/webp', 'application/pdf'
    file_size INTEGER NOT NULL,             -- Bytes
    created_at INTEGER NOT NULL,            -- File creation time (Unix ms)
    modified_at INTEGER NOT NULL,           -- File modified time (Unix ms)
    imported_at INTEGER DEFAULT (strftime('%s','now')*1000),
    source TEXT NOT NULL,                   -- 'camera', 'import', 'screenshot', 'share', 'download'
    folder TEXT,                            -- Relative folder from watch root
    metadata TEXT,                          -- JSON: EXIF, GPS, orientation, color_profile
    is_deleted INTEGER DEFAULT 0,           -- Soft delete for sync
    deleted_at INTEGER,
    UNIQUE(device_id, file_hash)
);

CREATE INDEX idx_images_device_folder ON images(device_id, folder);
CREATE INDEX idx_images_created_at ON images(created_at DESC);
CREATE INDEX idx_images_source ON images(source);
CREATE INDEX idx_images_deleted ON images(is_deleted) WHERE is_deleted = 0;

-- OCR Results (one per image, updated on re-process)
CREATE TABLE ocr_results (
    image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,
    engine TEXT NOT NULL,                   -- 'windows_ocr', 'apple_vision', 'ml_kit', 'tesseract', 'azure_read'
    engine_version TEXT,                    -- e.g., '10.0.19041', 'VNRecognizeTextRequestRevision3'
    full_text TEXT NOT NULL,                -- Concatenated text for FTS5
    blocks TEXT NOT NULL,                   -- JSON array: [{text, bbox: [x,y,w,h], confidence, language, reading_order}]
    languages TEXT NOT NULL,                -- JSON array: ['en', 'hi']
    processed_at INTEGER DEFAULT (strftime('%s','now')*1000),
    processing_time_ms INTEGER NOT NULL,
    confidence_avg REAL NOT NULL,           -- 0.0–1.0
    confidence_min REAL NOT NULL,
    word_count INTEGER NOT NULL,
    line_count INTEGER NOT NULL,
    is_handwriting INTEGER DEFAULT 0,       -- Detected handwriting blocks > 0 (Plus tier)
    is_structured INTEGER DEFAULT 0,        -- Tables, forms, receipts detected
    error TEXT                              -- Null if success
);

CREATE INDEX idx_ocr_engine ON ocr_results(engine);
CREATE INDEX idx_ocr_processed_at ON ocr_results(processed_at DESC);
CREATE INDEX idx_ocr_confidence ON ocr_results(confidence_avg);
CREATE INDEX idx_ocr_handwriting ON ocr_results(is_handwriting) WHERE is_handwriting = 1;

-- FTS5 Search Index (contentless, external content)
CREATE VIRTUAL TABLE image_search USING fts5(
    image_id UNINDEXED,
    full_text,
    content='ocr_results',
    content_rowid='rowid',
    tokenize='porter unicode61 remove_diacritics 1'
);

-- Triggers to keep FTS5 in sync
CREATE TRIGGER ocr_ai AFTER INSERT ON ocr_results BEGIN
    INSERT INTO image_search(rowid, image_id, full_text) VALUES (new.rowid, new.image_id, new.full_text);
END;

CREATE TRIGGER ocr_ad AFTER DELETE ON ocr_results BEGIN
    DELETE FROM image_search WHERE image_id = old.image_id;
END;

CREATE TRIGGER ocr_au AFTER UPDATE ON ocr_results BEGIN
    UPDATE image_search SET full_text = new.full_text WHERE image_id = new.image_id;
END;

-- Tags (user-defined organization)
CREATE TABLE tags (
    id TEXT PRIMARY KEY,                    -- UUID v4
    device_id TEXT NOT NULL REFERENCES devices(id),
    name TEXT NOT NULL,
    color TEXT,                             -- Hex: '#3B82F6'
    created_at INTEGER DEFAULT (strftime('%s','now')*1000),
    UNIQUE(device_id, name)
);

CREATE TABLE image_tags (
    image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    applied_at INTEGER DEFAULT (strftime('%s','now')*1000),
    PRIMARY KEY (image_id, tag_id)
);

CREATE INDEX idx_image_tags_tag ON image_tags(tag_id);

-- Smart Collections (saved searches)
CREATE TABLE smart_collections (
    id TEXT PRIMARY KEY,                    -- UUID v4
    device_id TEXT NOT NULL REFERENCES devices(id),
    name TEXT NOT NULL,
    query_json TEXT NOT NULL,               -- JSON: {text, date_range, folder, tags, confidence_min, sources}
    created_at INTEGER DEFAULT (strftime('%s','now')*1000),
    updated_at INTEGER DEFAULT (strftime('%s','now')*1000)
);

-- Sync Metadata (PowerSync)
CREATE TABLE powersync_metadata (
    key TEXT PRIMARY KEY,
    value TEXT
);

-- Default: last_synced_at, schema_version, device_id

-- Processing Queue (for background OCR)
CREATE TABLE ocr_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    priority INTEGER DEFAULT 0,             -- Higher = first (screenshots = 10)
    status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'processing', 'done', 'failed'
    attempts INTEGER DEFAULT 0,
    max_attempts INTEGER DEFAULT 3,
    engine_override TEXT,                   -- Force specific engine
    created_at INTEGER DEFAULT (strftime('%s','now')*1000),
    started_at INTEGER,
    completed_at INTEGER,
    error TEXT
);

CREATE INDEX idx_ocr_queue_status ON ocr_queue(status, priority DESC);
CREATE INDEX idx_ocr_queue_image ON ocr_queue(image_id);

-- App Settings (key-value, per device)
CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER DEFAULT (strftime('%s','now')*1000)
);

-- Default settings keys:
-- theme: 'system' | 'light' | 'dark'
-- language: 'en' | 'hi' | ...
-- auto_import_enabled: 'true' | 'false'
-- auto_import_folders: JSON array of paths
-- ocr_languages: JSON array ['en', 'hi']
-- ocr_confidence_threshold: '0.7'
-- screenshot_folder_auto_detect: 'true'
-- telemetry_enabled: 'true'
-- crash_reporting_enabled: 'true'
-- sync_enabled: 'false'
-- sync_mode: 'manual' | 'wifi' | 'always'
-- max_thumbnail_size: '256'
```

Tags, smart collections, and the settings UI have tables but **no commands or UI code yet** (deferred). `azure_read` engine and `user_id`/`sync` columns are part of deferred cloud/sync work.

---

## Migration System (Rust)

```rust
// SnapFind/src-tauri/src/db/migrations.rs
use rusqlite::{Connection, Result};

pub const CURRENT_VERSION: i32 = 3;

pub fn migrate(conn: &Connection) -> Result<()> {
    let current: i32 = conn.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_version",
        [],
        |row| row.get(0),
    )?;

    if current >= CURRENT_VERSION {
        return Ok(());
    }

    let tx = conn.transaction()?;

    // Version 1 → 2: Add tags, smart_collections, settings
    if current < 2 {
        tx.execute_batch(include_str!("migrations/002_tags.sql"))?;
        tx.execute(
            "INSERT INTO schema_version (version, description) VALUES (2, 'Add tags and collections')",
            [],
        )?;
    }

    // Version 2 → 3: Add sync metadata, ocr_queue, device tracking
    if current < 3 {
        tx.execute_batch(include_str!("migrations/003_sync.sql"))?;
        tx.execute(
            "INSERT INTO schema_version (version, description) VALUES (3, 'Add sync and queue')",
            [],
        )?;
    }

    tx.commit()?;
    Ok(())
}
```

Migration files live in
[`SnapFind/src-tauri/src/db/migrations/`](../SnapFind/src-tauri/src/db/migrations/):
`001_core.sql`, `002_tags.sql`, `003_sync.sql`. Downgrades are not supported.
When adding `004_*`, bump `CURRENT_VERSION` and add a guarded block.

---

## Migration Files

**`migrations/002_tags.sql`**

```sql
CREATE TABLE tags (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL REFERENCES devices(id),
    name TEXT NOT NULL,
    color TEXT,
    created_at INTEGER DEFAULT (strftime('%s','now')*1000),
    UNIQUE(device_id, name)
);

CREATE TABLE image_tags (
    image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    applied_at INTEGER DEFAULT (strftime('%s','now')*1000),
    PRIMARY KEY (image_id, tag_id)
);

CREATE INDEX idx_image_tags_tag ON image_tags(tag_id);

CREATE TABLE smart_collections (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL REFERENCES devices(id),
    name TEXT NOT NULL,
    query_json TEXT NOT NULL,
    created_at INTEGER DEFAULT (strftime('%s','now')*1000),
    updated_at INTEGER DEFAULT (strftime('%s','now')*1000)
);

CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER DEFAULT (strftime('%s','now')*1000)
);

-- Default settings
INSERT INTO settings (key, value) VALUES
    ('theme', 'system'),
    ('language', 'en'),
    ('auto_import_enabled', 'false'),
    ('auto_import_folders', '[]'),
    ('ocr_languages', '["en", "hi"]'),
    ('ocr_confidence_threshold', '0.7'),
    ('screenshot_folder_auto_detect', 'true'),
    ('telemetry_enabled', 'true'),
    ('crash_reporting_enabled', 'true'),
    ('sync_enabled', 'false'),
    ('sync_mode', 'manual'),
    ('max_thumbnail_size', '256');
```

**`migrations/003_sync.sql`**

```sql
CREATE TABLE powersync_metadata (
    key TEXT PRIMARY KEY,
    value TEXT
);

CREATE TABLE ocr_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    priority INTEGER DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER DEFAULT 0,
    max_attempts INTEGER DEFAULT 3,
    engine_override TEXT,
    created_at INTEGER DEFAULT (strftime('%s','now')*1000),
    started_at INTEGER,
    completed_at INTEGER,
    error TEXT
);

CREATE INDEX idx_ocr_queue_status ON ocr_queue(status, priority DESC);
CREATE INDEX idx_ocr_queue_image ON ocr_queue(image_id);
```

> The `ocr_queue` and `powersync_metadata` tables exist, but sync itself
> (PowerSync + Supabase) is **deferred**.

---

## Query Patterns (Optimized)

### Search (Core)

```sql
-- Exact phrase + filters + ranking
WITH ranked AS (
    SELECT
        i.id,
        i.thumbnail_path,
        i.created_at,
        i.folder,
        i.source,
        o.full_text,
        o.confidence_avg,
        o.engine,
        -- Ranking
        (CASE WHEN image_search.full_text MATCH 'wifi password' THEN 50 ELSE 0 END) +
        (CASE WHEN image_search.full_text MATCH 'wifi' AND image_search.full_text MATCH 'password' THEN 30 ELSE 0 END) +
        (CASE WHEN i.created_at > strftime('%s','now','-7 days')*1000 THEN 10 ELSE 0 END) +
        (CASE WHEN i.folder LIKE '%screenshot%' THEN 15 ELSE 0 END) +
        (o.confidence_avg * 5) AS score
    FROM image_search
    JOIN images i ON i.id = image_search.image_id
    JOIN ocr_results o ON o.image_id = i.id
    WHERE i.is_deleted = 0
      AND image_search.full_text MATCH 'wifi password'  -- FTS5 MATCH
      AND (:date_from IS NULL OR i.created_at >= :date_from)
      AND (:date_to IS NULL OR i.created_at <= :date_to)
      AND (:folder IS NULL OR i.folder = :folder)
      AND (:confidence_min IS NULL OR o.confidence_avg >= :confidence_min)
)
SELECT * FROM ranked
ORDER BY score DESC, created_at DESC
LIMIT 50;
```

### Snippet Generation (Rust-side)

```rust
// Use FTS5 highlight() function or custom
// SELECT highlight(image_search, 1, '<mark>', '</mark>') FROM image_search WHERE ...
```

### Pagination (Cursor-based)

```sql
-- First page
SELECT * FROM ranked ORDER BY score DESC, created_at DESC LIMIT 50;

-- Next page (cursor = last item's score, created_at)
SELECT * FROM ranked
WHERE (score < :cursor_score) OR (score = :cursor_score AND created_at < :cursor_created_at)
ORDER BY score DESC, created_at DESC LIMIT 50;
```

### Duplicate Detection

```sql
-- Find dupes across devices
SELECT file_hash, COUNT(*) as count, GROUP_CONCAT(device_id) as devices
FROM images
WHERE is_deleted = 0
GROUP BY file_hash
HAVING COUNT(*) > 1;
```

### Stats (Dashboard)

```sql
-- Total images, OCR coverage, languages
SELECT
    COUNT(*) as total_images,
    COUNT(o.image_id) as ocr_done,
    AVG(o.confidence_avg) as avg_confidence,
    COUNT(CASE WHEN o.is_handwriting = 1 THEN 1 END) as handwriting_count
FROM images i
LEFT JOIN ocr_results o ON o.image_id = i.id
WHERE i.is_deleted = 0;
```

---

## Performance Tuning

| Setting                        | Value    | Reason                      |
| ------------------------------ | -------- | --------------------------- |
| `PRAGMA journal_mode = WAL`    | Required | Concurrent readers + writer |
| `PRAGMA synchronous = NORMAL`  | Required | Safe + fast                 |
| `PRAGMA cache_size = -32768`   | 32MB     | Larger cache for search     |
| `PRAGMA temp_store = MEMORY`   | Required | FTS5 temp tables in RAM     |
| `PRAGMA mmap_size = 268435456` | 256MB    | Memory-mapped I/O           |
| `PRAGMA page_size = 4096`      | Default  | Optimal for SSD             |

Pragmas are applied in [`SnapFind/src-tauri/src/db/mod.rs`](../SnapFind/src-tauri/src/db/mod.rs)
`configure()`.

### Index Maintenance

- `ANALYZE` after bulk inserts (run weekly via background job)
- `VACUUM` monthly (reclaims space from soft deletes)
- FTS5 `integrity-check` on startup (dev only)

---

## Backup & Restore

### Export (User-Initiated)

```sql
-- Full backup: images + ocr + tags + collections
-- Format: JSONL (streaming, memory-efficient)
SELECT json_group_array(json_object(
    'images', (SELECT json_group_array(json_object(...)) FROM images),
    'ocr', (SELECT json_group_array(json_object(...)) FROM ocr_results),
    'tags', (SELECT json_group_array(json_object(...)) FROM tags),
    'collections', (SELECT json_group_array(json_object(...)) FROM smart_collections)
)) FROM (SELECT 1);
```

### Restore

- Transactional: `BEGIN; DELETE FROM ...; INSERT ...; COMMIT;`
- Verify row counts match
- Rebuild FTS5: `INSERT INTO image_search(image_search) VALUES('rebuild');`

> Backup/restore is designed here but not yet exposed as a Tauri command (deferred).

---

## Supabase Schema (Post-MVP Sync)

> Deferred: a `supabase/` directory exists for gallery sharing, but there are no device-sync commands or PowerSync client. This schema
> is an earlier design for the optional cloud sync tier.

```sql
-- profiles (extends auth.users)
CREATE TABLE profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id),
    email TEXT UNIQUE NOT NULL,
    tier TEXT DEFAULT 'free',           -- 'free', 'personal_plus', 'professional'
    cloud_ocr_credits INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- images (synced subset)
CREATE TABLE images (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES profiles(id),
    device_id TEXT NOT NULL,            -- Links to local device
    file_hash TEXT NOT NULL,
    file_path TEXT,                     -- Supabase Storage path (optional)
    thumbnail_path TEXT,                -- Supabase Storage path
    width INTEGER, height INTEGER,
    mime_type TEXT,
    file_size BIGINT,
    created_at TIMESTAMPTZ NOT NULL,    -- Original file creation
    modified_at TIMESTAMPTZ NOT NULL,
    imported_at TIMESTAMPTZ DEFAULT NOW(),
    source TEXT,
    folder TEXT,
    metadata JSONB DEFAULT '{}',
    is_deleted BOOLEAN DEFAULT FALSE,
    deleted_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(user_id, file_hash)
);

CREATE INDEX idx_images_user_created ON images(user_id, created_at DESC);
CREATE INDEX idx_images_user_folder ON images(user_id, folder);
CREATE INDEX idx_images_user_deleted ON images(user_id) WHERE is_deleted = FALSE;

-- ocr_results
CREATE TABLE ocr_results (
    image_id UUID PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES profiles(id),
    engine TEXT NOT NULL,
    engine_version TEXT,
    full_text TEXT NOT NULL,
    blocks JSONB NOT NULL,
    languages JSONB NOT NULL,
    processed_at TIMESTAMPTZ DEFAULT NOW(),
    processing_time_ms INTEGER,
    confidence_avg REAL,
    confidence_min REAL,
    word_count INTEGER,
    line_count INTEGER,
    is_handwriting BOOLEAN DEFAULT FALSE,
    is_structured BOOLEAN DEFAULT FALSE,
    error TEXT
);

-- tags
CREATE TABLE tags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES profiles(id),
    name TEXT NOT NULL,
    color TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(user_id, name)
);

CREATE TABLE image_tags (
    image_id UUID REFERENCES images(id) ON DELETE CASCADE,
    tag_id UUID REFERENCES tags(id) ON DELETE CASCADE,
    applied_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (image_id, tag_id)
);

-- RLS Policies
ALTER TABLE images ENABLE ROW LEVEL SECURITY;
ALTER TABLE ocr_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE image_tags ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users see own images" ON images
    FOR ALL USING (user_id = auth.uid());

CREATE POLICY "Users see own OCR" ON ocr_results
    FOR ALL USING (user_id = auth.uid());

CREATE POLICY "Users see own tags" ON tags
    FOR ALL USING (user_id = auth.uid());

CREATE POLICY "Users see own image_tags" ON image_tags
    FOR ALL USING (EXISTS (
        SELECT 1 FROM images i WHERE i.id = image_tags.image_id AND i.user_id = auth.uid()
    ));
```

---

## PowerSync Config (`powersync.yml`)

> Deferred: no `powersync.yml` exists in the repo; sync is not implemented.

```yaml
config:
  edition: 2

buckets:
  user_images:
    query: |
      SELECT id, user_id, device_id, file_hash, file_path, thumbnail_path,
             width, height, mime_type, file_size, created_at, modified_at,
             imported_at, source, folder, metadata, is_deleted, deleted_at, updated_at
      FROM images
      WHERE user_id = $user_id AND is_deleted = FALSE
    params:
      - user_id
    tables:
      - images

  user_ocr_results:
    query: |
      SELECT image_id, user_id, engine, engine_version, full_text, blocks,
             languages, processed_at, processing_time_ms, confidence_avg,
             confidence_min, word_count, line_count, is_handwriting,
             is_structured, error
      FROM ocr_results
      WHERE user_id = $user_id
    params:
      - user_id
    tables:
      - ocr_results

  user_tags:
    query: |
      SELECT id, user_id, name, color, created_at
      FROM tags
      WHERE user_id = $user_id
    params:
      - user_id
    tables:
      - tags

  user_image_tags:
    query: |
      SELECT it.image_id, it.tag_id, it.applied_at
      FROM image_tags it
      JOIN tags t ON t.id = it.tag_id
      WHERE t.user_id = $user_id
    params:
      - user_id
    tables:
      - image_tags
```

---

## Data Retention & Cleanup

| Data                | Retention                  | Cleanup Job                                                                      |
| ------------------- | -------------------------- | -------------------------------------------------------------------------------- |
| Soft-deleted images | 30 days                    | Weekly: `DELETE FROM images WHERE is_deleted=1 AND deleted_at < now()-30d`       |
| OCR queue failed    | 7 days                     | Daily: `DELETE FROM ocr_queue WHERE status='failed' AND completed_at < now()-7d` |
| Powersync metadata  | Forever                    | N/A                                                                              |
| Settings            | Forever                    | N/A                                                                              |
| Supabase thumbnails | 90 days after image delete | Via Storage lifecycle policy (deferred)                                          |

---

## Testing Checklist

- [x] Migration 1→2→3 runs clean on fresh DB
- [x] Migration 1→3 runs clean (skip intermediate)
- [x] Downgrade not supported (documented)
- [x] FTS5 triggers fire on INSERT/UPDATE/DELETE
- [x] WAL mode enabled, no locking issues under concurrent load
- [ ] 100K images: search <100ms, index <2h — not yet measured
- [ ] Backup/restore roundtrip preserves all data — command not implemented
- [ ] RLS policies block cross-user access (Supabase) — deferred
- [ ] PowerSync buckets sync correct subsets — deferred

---

## Related Documents

| Topic                             | File                                                                         |
| --------------------------------- | ---------------------------------------------------------------------------- |
| Database implementation reference | [`./database.md`](./database.md)                                             |
| Migration policy                  | [`./../AGENTS.md`](./../AGENTS.md), [`./contributing.md`](./contributing.md) |
| Search subsystem                  | [`./search-subsystem.md`](./search-subsystem.md)                             |
| System context & IPC              | [`./architecture.md`](./architecture.md)                                     |
| Testing strategy                  | [`./testing-plan.md`](./testing-plan.md)                                     |
| Security/encryption               | [`./security-plan.md`](./security-plan.md)                                   |
| Week-by-week delivery             | [`./implementation-plan.md`](./implementation-plan.md)                       |
