-- Run only against an explicitly selected database after backing it up.
-- This removes all social data. Existing tables are preserved.
-- Roll the Worker back to a version before 0007 FIRST. The current one reads these tables in
-- cleanup() and in profile edits, so without them sign-in and registration answer 503.
DROP TRIGGER social_reactivation_guard;
DROP TRIGGER block_cleanup;
DROP TRIGGER block_immutable;
DROP TRIGGER friendship_update_guard;
DROP TRIGGER friendship_insert_guard;
DROP TRIGGER friendship_immutable;
DROP TRIGGER social_invalidate_search_key;
DROP TRIGGER social_defaults;
DROP VIEW social_active_friendships;
DROP TABLE user_blocks;
DROP TABLE friendships;
DROP TABLE user_social_settings;
