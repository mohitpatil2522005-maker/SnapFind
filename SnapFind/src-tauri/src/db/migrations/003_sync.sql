-- 003_sync.sql — version 3: sync metadata and OCR processing queue
INSERT INTO schema_version (version, description) VALUES (3, 'Add sync and queue');

CREATE TABLE powersync_metadata (
    key TEXT PRIMARY KEY,
    value TEXT
);

CREATE TABLE ocr_queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    priority INTEGER DEFAULT 0,             -- Higher = first (screenshots = 10)
    status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'processing', 'done', 'failed'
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
