-- Phase 07.1 (ADR-022, ADR-023, ADR-024): ready sums for ratings and private starting levels.
-- History is not touched: game_ratings only repeats what records already say and can be
-- computed again at any time. The one change of existing rows is the reset of privacy levels.
--
-- Recovery: take a D1 backup before applying. worker/rollback/0008_down.sql removes the new
-- objects. It does not bring back the levels, which stay private.

-- One row per linked game: sums for the last 7 and 30 UTC days and for the last 100 battles.
-- Rows appear and are filled when a rating is read (worker/src/ratings.js).
CREATE TABLE game_ratings (
  account_id INTEGER PRIMARY KEY,
  -- A new UUID for every link, so a row belongs to one link of one owner and goes with it.
  game_id TEXT NOT NULL UNIQUE REFERENCES game_accounts(id) ON DELETE CASCADE,
  rev INTEGER NOT NULL DEFAULT 1,     -- grows with every change of the records of the game
  stale INTEGER NOT NULL DEFAULT 1 CHECK (stale IN (0,1)),
  edition TEXT NOT NULL DEFAULT '',   -- expected values table used; '' means not computed yet
  day INTEGER NOT NULL DEFAULT 0,     -- start of the UTC day the windows were computed for
  d7_first INTEGER,                   -- oldest battle inside the window, NULL without battles
  d30_first INTEGER,
  last_ts INTEGER,                    -- newest battle, also one after the end of the windows
  d7_battles REAL, d7_wins REAL, d7_damage REAL, d7_spotted REAL, d7_frags REAL,
  d7_def REAL, d7_survived REAL, d7_xp REAL, d7_wn8 REAL,
  d30_battles REAL, d30_wins REAL, d30_damage REAL, d30_spotted REAL, d30_frags REAL,
  d30_def REAL, d30_survived REAL, d30_xp REAL, d30_wn8 REAL,
  b100_battles REAL, b100_wins REAL, b100_damage REAL, b100_spotted REAL, b100_frags REAL,
  b100_def REAL, b100_survived REAL, b100_xp REAL, b100_wn8 REAL
) STRICT;

-- The poll and the matching of BattleSync battles both set rec_records whenever they change the
-- records of a game, also to the same number. rev grows for a row that is stale already, too:
-- otherwise a computation that is under way would mark the row fresh without the new battle.
CREATE TRIGGER rating_stale AFTER UPDATE OF rec_records ON players BEGIN
  UPDATE game_ratings SET stale = 1, rev = rev + 1 WHERE account_id = NEW.account_id;
END;

-- Members of the global rating.
CREATE INDEX privacy_board ON user_privacy(user_id) WHERE category = 'leaderboard' AND level = 'public';

-- A level chosen before anybody could read the category opened nothing, so it is not consent.
UPDATE user_privacy SET level = 'private', updated_at = unixepoch() WHERE level <> 'private';

-- New users start with everything private. Keep in step with DEFAULT_LEVELS in auth/me.js.
DROP TRIGGER user_defaults;
CREATE TRIGGER user_defaults AFTER INSERT ON users BEGIN
  INSERT INTO user_profiles(user_id, created_at, updated_at) VALUES (NEW.id, NEW.created_at, NEW.created_at);
  INSERT INTO user_privacy(user_id, category, level, updated_at)
    SELECT NEW.id, column1, column2, NEW.created_at FROM (VALUES
      ('profile','private'),('games','private'),('stats','private'),('battles','private'),
      ('battle_details','private'),('friends','private'),('achievements','private'),
      ('leaderboard','private'));
END;
