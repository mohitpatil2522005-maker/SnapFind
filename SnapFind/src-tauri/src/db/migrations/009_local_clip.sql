-- 009_local_clip.sql — version 9: on-device CLIP embeddings.
-- Vectors are computed in the webview (onnxruntime-web, like face search)
-- and stored here: normalized f32 little-endian BLOBs, one per image.
-- Search is an exact cosine scan in db/local_clip.rs (desktop scale).
INSERT INTO schema_version (version, description) VALUES (9, 'Local CLIP embeddings table');

CREATE TABLE local_embeddings (
    image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,
    model_id TEXT NOT NULL,
    dimensions INTEGER NOT NULL,
    embedding BLOB NOT NULL,
    content_sha256 TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
