-- 007_trigram.sql — version 7: trigram companion index for substring/fuzzy
-- search (docs/plan.md Workstream E). The main image_search table stays the
-- exact/prefix channel; this table only feeds the verified fuzzy channel in
-- db/search.rs, so a missing trigram tokenizer degrades to exact search
-- instead of breaking the app (migrations.rs applies this file guarded).
INSERT INTO schema_version (version, description) VALUES (7, 'Trigram FTS5 companion index for fuzzy search');

CREATE VIRTUAL TABLE image_search_trigram USING fts5(
    full_text,
    image_id UNINDEXED,
    content='ocr_results',
    content_rowid='rowid',
    tokenize='trigram'
);

-- Same external-content trigger pattern as image_search (see 001_core.sql).
CREATE TRIGGER ocr_tri_ai AFTER INSERT ON ocr_results BEGIN
    INSERT INTO image_search_trigram(rowid, full_text, image_id) VALUES (new.rowid, new.full_text, new.image_id);
END;

CREATE TRIGGER ocr_tri_ad AFTER DELETE ON ocr_results BEGIN
    INSERT INTO image_search_trigram(image_search_trigram, rowid, full_text, image_id) VALUES ('delete', old.rowid, old.full_text, old.image_id);
END;

CREATE TRIGGER ocr_tri_au AFTER UPDATE ON ocr_results BEGIN
    INSERT INTO image_search_trigram(image_search_trigram, rowid, full_text, image_id) VALUES ('delete', old.rowid, old.full_text, old.image_id);
    INSERT INTO image_search_trigram(rowid, full_text, image_id) VALUES (new.rowid, new.full_text, new.image_id);
END;

INSERT INTO image_search_trigram(image_search_trigram) VALUES('rebuild');
