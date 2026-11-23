-- 006_faces.sql — version 6: face detection, face embeddings and people clusters
--
-- Face templates are biometric data: they only ever live in this local SQLite
-- file, are opt-in (`face_search_enabled`), and can be wiped from Settings
-- ("Delete face index"). See docs/face-search.md.
INSERT INTO schema_version (version, description)
VALUES (6, 'Face detection, face embeddings and People clusters');

-- One row per analysed image, including images where no face was found. Without
-- this the indexer would re-scan the whole library on every run.
CREATE TABLE face_scans (
    image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,
    faces_found INTEGER NOT NULL DEFAULT 0,
    model TEXT NOT NULL,
    scanned_at INTEGER NOT NULL
);

CREATE TABLE faces (
    id TEXT PRIMARY KEY,
    image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    -- Face box normalized to the image (0..1), so it survives re-thumbnailing.
    x REAL NOT NULL,
    y REAL NOT NULL,
    w REAL NOT NULL,
    h REAL NOT NULL,
    det_score REAL NOT NULL,
    -- L2-normalized little-endian f32 vector (SFace: 128 dims).
    embedding BLOB NOT NULL,
    dims INTEGER NOT NULL,
    model TEXT NOT NULL,
    created_at INTEGER NOT NULL
);

CREATE INDEX idx_faces_image ON faces(image_id);

CREATE TABLE face_people (
    id TEXT PRIMARY KEY,
    -- User-chosen name; NULL for an automatically numbered person.
    name TEXT,
    cover_face_id TEXT,
    -- 'auto' people are rebuilt by the clusterer (names are preserved by
    -- overlap, unmatched ones are deleted). 'manual' people are never deleted;
    -- a rebuild only refreshes their members when the cluster still matches.
    kind TEXT NOT NULL DEFAULT 'auto' CHECK (kind IN ('auto', 'manual')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE face_person_members (
    person_id TEXT NOT NULL REFERENCES face_people(id) ON DELETE CASCADE,
    face_id TEXT NOT NULL REFERENCES faces(id) ON DELETE CASCADE,
    similarity REAL,
    PRIMARY KEY (person_id, face_id)
);

CREATE INDEX idx_face_person_members_face ON face_person_members(face_id);

INSERT OR IGNORE INTO settings (key, value) VALUES
    ('face_search_enabled', 'false'),
    ('face_person_threshold', '0.36');
