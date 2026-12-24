-- Run only against an explicitly selected database after backing it up.
-- Roll the Worker back to a version before Phase 09 FIRST: later ones read these tables. Only sums that
-- can be computed again are lost. The privacy level of achievements stays as it is.
DROP TABLE progress_weeks;
DROP TABLE game_progress;
