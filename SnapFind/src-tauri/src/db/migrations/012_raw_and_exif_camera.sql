-- 012_raw_and_exif_camera.sql — version 12: camera RAW flag and EXIF camera metadata.
-- Originals stay untouched on disk; these columns store extracted non-sensitive
-- camera shooting parameters for photographer filtering and EXIF detail display.

INSERT INTO schema_version (version, description) VALUES (12, 'Camera RAW & EXIF camera metadata');

ALTER TABLE images ADD COLUMN is_raw INTEGER NOT NULL DEFAULT 0;
ALTER TABLE images ADD COLUMN camera_make TEXT;
ALTER TABLE images ADD COLUMN camera_model TEXT;
ALTER TABLE images ADD COLUMN lens_model TEXT;
ALTER TABLE images ADD COLUMN iso INTEGER;
ALTER TABLE images ADD COLUMN aperture REAL;
ALTER TABLE images ADD COLUMN shutter_speed TEXT;
ALTER TABLE images ADD COLUMN focal_length TEXT;

CREATE INDEX IF NOT EXISTS images_is_raw_idx ON images (is_raw);
CREATE INDEX IF NOT EXISTS images_camera_model_idx ON images (camera_model);
