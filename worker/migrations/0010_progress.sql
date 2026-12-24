-- Phase 09 (ADR-028, ADR-029): progress of a linked game. Additive. Both tables only repeat what records already say and
-- can be computed again at any time (worker/src/progress.js); nothing is awarded or stored apart.
-- The collection of battles is not touched: no trigger and no column on records or players.
--
-- Recovery: take a D1 backup before applying. worker/rollback/0010_down.sql removes the new objects.

-- One row per linked game: what its weeks were computed from.
CREATE TABLE game_progress (
  account_id INTEGER PRIMARY KEY,
  -- A new UUID for every link, so the rows belong to one link of one owner and go with it.
  game_id TEXT NOT NULL UNIQUE REFERENCES game_accounts(id) ON DELETE CASCADE,
  rules INTEGER NOT NULL DEFAULT 0,        -- edition of the computation; 0 means: compute everything
  settled INTEGER NOT NULL DEFAULT 0,      -- weeks before this moment are not read again
  full_at INTEGER NOT NULL DEFAULT 0,      -- when the whole history was last read
  battles INTEGER NOT NULL DEFAULT 0,      -- sum of the weeks
  seen_battles INTEGER NOT NULL DEFAULT 0, -- players.rec_* at that moment
  seen_records INTEGER NOT NULL DEFAULT 0,
  seen_single INTEGER NOT NULL DEFAULT 0,
  seen_mod INTEGER                         -- players.mod_last_seen: a match may leave the three equal
) STRICT;

-- Sums of one week, which starts on Monday 00:00 UTC.
CREATE TABLE progress_weeks (
  game_id TEXT NOT NULL REFERENCES game_progress(game_id) ON DELETE CASCADE,
  week INTEGER NOT NULL,
  battles INTEGER NOT NULL,
  wins INTEGER NOT NULL,
  damage INTEGER NOT NULL,
  spotted INTEGER NOT NULL,
  frags INTEGER NOT NULL,
  def INTEGER NOT NULL,
  survived INTEGER NOT NULL,
  xp INTEGER NOT NULL,
  -- Best single battle of the week as value * 2^24 + tank_id, NULL without one.
  best_damage INTEGER,
  best_frags INTEGER,
  best_spotted INTEGER,
  best_xp INTEGER,
  PRIMARY KEY (game_id, week)
) STRICT, WITHOUT ROWID;

-- A level chosen before anybody could read the category opened nothing, so it is not consent.
UPDATE user_privacy SET level = 'private', updated_at = unixepoch()
  WHERE category = 'achievements' AND level <> 'private';
