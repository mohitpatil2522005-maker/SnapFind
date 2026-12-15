-- 002_tags.sql — version 2: tags, smart collections, settings
INSERT INTO schema_version (version, description) VALUES (2, 'Add tags and collections');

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
    query_json TEXT NOT NULL,               -- JSON: {text, date_range, folder, tags, confidence_min, sources}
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
    ('ocr_languages', '["en"]'),
    ('ocr_confidence_threshold', '0.7'),
    ('screenshot_folder_auto_detect', 'true'),
    ('telemetry_enabled', 'false'),
    ('crash_reporting_enabled', 'false'),
    ('sync_enabled', 'false'),
    ('sync_mode', 'manual'),
    ('max_thumbnail_size', '256');
