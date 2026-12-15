-- 008_privacy_defaults.sql — version 8: crash reporting is opt-in.
-- Migration 002 seeded crash_reporting_enabled='true', which contradicts the
-- opt-in principle in docs/observability-plan.md (and the frontend default of
-- 'false'). Nothing consumes the setting yet, so flipping the stored seed
-- value changes no behaviour today; it makes the DB agree with the UI copy.
INSERT INTO schema_version (version, description) VALUES (8, 'Crash reporting defaults to opt-in (false)');

UPDATE settings SET value = 'false', updated_at = (strftime('%s','now')*1000)
WHERE key = 'crash_reporting_enabled';
