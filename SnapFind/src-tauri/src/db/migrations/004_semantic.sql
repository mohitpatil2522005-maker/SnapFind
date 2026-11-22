-- 004_semantic.sql — version 4: Jina semantic + visual embeddings
-- See docs/semantic-search-jina.md. Local-only: no row here is synced.
INSERT INTO schema_version (version, description)
VALUES (4, 'Semantic + visual embeddings and their indexing queue');

CREATE TABLE image_embeddings (
    image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('text', 'image')),
    model TEXT NOT NULL,
    dimensions INTEGER NOT NULL,
    source_hash TEXT NOT NULL,              -- sha256 of the embedded content
    vector BLOB NOT NULL,                   -- little-endian f32[], L2-normalised
    created_at INTEGER NOT NULL,
    PRIMARY KEY (image_id, kind)
);

CREATE INDEX idx_image_embeddings_kind ON image_embeddings(kind);

-- One row per (image, kind). Re-enqueueing refreshes 'done'/'failed' rows
-- without disturbing a job that is already pending or in flight.
CREATE TABLE embedding_queue (
    image_id TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('text', 'image')),
    priority INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',  -- pending|processing|done|failed
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER,
    PRIMARY KEY (image_id, kind)
);

CREATE INDEX idx_embedding_queue_status
    ON embedding_queue(status, priority DESC, created_at ASC);

INSERT OR IGNORE INTO settings (key, value) VALUES
    ('jina_api_key', ''),
    ('jina_base_url', 'https://api.jina.ai/v1'),
    ('jina_text_model', 'jina-embeddings-v5-text-small'),
    ('jina_omni_model', 'jina-embeddings-v5-omni-nano'),
    ('jina_reranker_model', 'jina-reranker-v3.5'),
    ('jina_rerank_enabled', 'true'),
    ('jina_rerank_top_n', '20'),
    ('jina_last_error', '');
