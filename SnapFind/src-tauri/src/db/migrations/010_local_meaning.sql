-- 010_local_meaning.sql — version 10: on-device EmbeddingGemma text embeddings.
-- Vectors are computed in the webview (onnxruntime-web,
-- src/lib/embeddinggemma/engine.ts) with the model-card query/document
-- prefixes and stored here: normalized f32 little-endian BLOBs, one per
-- image, 256 dims (MRL truncation of the model's 768-dim output — the same
-- per-image budget the Jina channel uses). Search is an exact cosine scan
-- in db/local_meaning.rs (desktop scale), like local CLIP in 009.
INSERT INTO schema_version (version, description) VALUES (10, 'Local EmbeddingGemma meaning index');

CREATE TABLE local_meaning_embeddings (
    image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,
    model_id TEXT NOT NULL,
    dimensions INTEGER NOT NULL,
    embedding BLOB NOT NULL,
    content_sha256 TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
