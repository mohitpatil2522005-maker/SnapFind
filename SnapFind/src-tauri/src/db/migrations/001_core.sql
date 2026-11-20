-- 001_core.sql — version 1: core schema (see docs/database-plan.md)
CREATE TABLE schema_version (
    version INTEGER PRIMARY KEY,
    applied_at INTEGER DEFAULT (strftime('%s','now')*1000),
    description TEXT
);

INSERT INTO schema_version (version, description) VALUES (1, 'Core schema: devices, images, ocr_results, FTS5 index');

-- Devices (for cross-device dedup)
CREATE TABLE devices (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    platform TEXT NOT NULL,                 -- 'windows', 'macos', 'linux', 'ios', 'android'
    created_at INTEGER DEFAULT (strftime('%s','now')*1000),
    last_seen_at INTEGER
);

-- Images (immutable after insert, except thumbnail_path)
CREATE TABLE images (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL REFERENCES devices(id),
    file_hash TEXT NOT NULL,                -- SHA256 hex (64 chars)
    file_path TEXT NOT NULL,                -- Absolute local path
    thumbnail_path TEXT,                    -- Relative to app data dir
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    mime_type TEXT NOT NULL,
    file_size INTEGER NOT NULL,             -- Bytes
    created_at INTEGER NOT NULL,            -- Unix ms (file creation)
    modified_at INTEGER NOT NULL,           -- Unix ms (file modified)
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
    engine_version TEXT,
    full_text TEXT NOT NULL,
    blocks TEXT NOT NULL,                   -- JSON array: [{text, bbox, confidence, language, reading_order}]
    languages TEXT NOT NULL,                -- JSON array: ['en', 'hi']
    processed_at INTEGER DEFAULT (strftime('%s','now')*1000),
    processing_time_ms INTEGER NOT NULL,
    confidence_avg REAL NOT NULL,
    confidence_min REAL NOT NULL,
    word_count INTEGER NOT NULL,
    line_count INTEGER NOT NULL,
    is_handwriting INTEGER DEFAULT 0,
    is_structured INTEGER DEFAULT 0,
    error TEXT
);

CREATE INDEX idx_ocr_engine ON ocr_results(engine);
CREATE INDEX idx_ocr_processed_at ON ocr_results(processed_at DESC);
CREATE INDEX idx_ocr_confidence ON ocr_results(confidence_avg);
CREATE INDEX idx_ocr_handwriting ON ocr_results(is_handwriting) WHERE is_handwriting = 1;

-- FTS5 Search Index (external content: text lives once in ocr_results)
CREATE VIRTUAL TABLE image_search USING fts5(
    image_id UNINDEXED,
    full_text,
    content='ocr_results',
    content_rowid='rowid',
    tokenize='porter unicode61 remove_diacritics 1'
);

-- Triggers keep FTS5 in sync. External-content tables must use the special
-- 'delete' command so FTS5 can remove old terms without re-reading the
-- (already deleted/updated) content row — see SQLite FTS5 docs, "External
-- Content Tables".
CREATE TRIGGER ocr_ai AFTER INSERT ON ocr_results BEGIN
    INSERT INTO image_search(rowid, image_id, full_text) VALUES (new.rowid, new.image_id, new.full_text);
END;

CREATE TRIGGER ocr_ad AFTER DELETE ON ocr_results BEGIN
    INSERT INTO image_search(image_search, rowid, image_id, full_text) VALUES ('delete', old.rowid, old.image_id, old.full_text);
END;

CREATE TRIGGER ocr_au AFTER UPDATE ON ocr_results BEGIN
    INSERT INTO image_search(image_search, rowid, image_id, full_text) VALUES ('delete', old.rowid, old.image_id, old.full_text);
    INSERT INTO image_search(rowid, image_id, full_text) VALUES (new.rowid, new.image_id, new.full_text);
END;
