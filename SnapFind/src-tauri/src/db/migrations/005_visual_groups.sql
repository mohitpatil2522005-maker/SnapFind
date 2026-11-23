-- 005_visual_groups.sql — version 5: virtual photo groups + visual grouping settings
-- Groups are SnapFind-only "virtual folders": membership lives in this
-- database, never as files on disk. See docs/visual-groups.md.
INSERT INTO schema_version (version, description)
VALUES (5, 'Virtual photo groups (look-alike clusters) and grouping settings');

CREATE TABLE image_groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    -- 'visual' = created by the image-similarity clusterer and regenerated on
    -- rebuild; 'manual' = created by the user and never touched by rebuilds.
    kind TEXT NOT NULL DEFAULT 'visual' CHECK (kind IN ('visual', 'manual')),
    -- Image the 'visual' cluster was seeded from. Lets a rebuild keep the
    -- name the user gave the group.
    seed_image_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE INDEX idx_image_groups_kind ON image_groups(kind);

CREATE TABLE image_group_members (
    group_id TEXT NOT NULL REFERENCES image_groups(id) ON DELETE CASCADE,
    image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    -- Cosine similarity to the cluster seed (0..1); NULL for manual adds.
    similarity REAL,
    added_at INTEGER NOT NULL,
    PRIMARY KEY (group_id, image_id)
);

CREATE INDEX idx_image_group_members_image ON image_group_members(image_id);

INSERT OR IGNORE INTO settings (key, value) VALUES
    ('visual_grouping_enabled', 'false'),
    ('visual_group_threshold', '0.80');
