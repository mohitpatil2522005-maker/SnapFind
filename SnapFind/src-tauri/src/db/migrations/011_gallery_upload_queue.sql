-- 011_gallery_upload_queue.sql — version 11: resumable cloud gallery upload queue.
-- Stores background upload jobs and per-file items so large photographer shoots
-- can pause, retry failed files, or resume cleanly after an app restart.

INSERT INTO schema_version (version, description) VALUES (11, 'Cloud gallery upload queue');

CREATE TABLE IF NOT EXISTS gallery_upload_jobs (
    id TEXT PRIMARY KEY,
    gallery_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    total_files INTEGER NOT NULL DEFAULT 0,
    uploaded_files INTEGER NOT NULL DEFAULT 0,
    failed_files INTEGER NOT NULL DEFAULT 0,
    strip_gps INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS gallery_upload_items (
    id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL REFERENCES gallery_upload_jobs(id) ON DELETE CASCADE,
    local_path TEXT NOT NULL,
    filename TEXT NOT NULL,
    chapter_name TEXT,
    file_size INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    storage_path TEXT,
    thumb_path TEXT,
    error TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS gallery_upload_items_job_status_idx
    ON gallery_upload_items (job_id, status);
