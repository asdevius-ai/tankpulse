-- Phase 05.3 (ADR-014, ADR-015): private profile, privacy settings and ownership epochs.
-- Additive only: no existing row of records, mod_battles or any other table is changed except
-- the new nullable epoch_id column, which the backfill fills for rows whose owner is provable.
-- Rows without a provable owner keep epoch_id NULL and stay hidden or legacy (see
-- project-docs/LEGACY_HISTORY_PROPOSAL.md). Nothing is deleted.
--
-- Recovery: take a D1 backup (export or Time Travel bookmark) before applying. After a failed
-- apply D1 rolls the file back as one unit; a bad apply is undone by restoring that backup.
-- The file never drops or rewrites 0001-0004 objects, so restoring is the only rollback needed.

-- --- profile (private, owner only) -------------------------------------------------
-- display_name NULL means "use the initials of the primary game nickname". No handle, no
-- uploaded image: avatar is the initials mode or an id from the built-in set (1..16).
CREATE TABLE user_profiles (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  display_name TEXT CHECK (display_name IS NULL OR (
    length(display_name) BETWEEN 1 AND 32 AND display_name = trim(display_name)
    AND instr(display_name,'<') = 0 AND instr(display_name,'>') = 0
    AND instr(display_name,char(0)) = 0 AND instr(display_name,char(10)) = 0
    AND instr(display_name,char(13)) = 0 AND instr(display_name,char(9)) = 0)),
  bio TEXT NOT NULL DEFAULT '' CHECK (length(bio) <= 280
    AND instr(bio,'<') = 0 AND instr(bio,'>') = 0 AND instr(bio,char(0)) = 0),
  avatar_kind TEXT NOT NULL DEFAULT 'initials' CHECK (avatar_kind IN ('initials','builtin')),
  avatar_id INTEGER CHECK (avatar_id IS NULL OR avatar_id BETWEEN 1 AND 16),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK ((avatar_kind = 'builtin') = (avatar_id IS NOT NULL))
) STRICT;

-- --- privacy (ADR-006, eight categories; no public read route exists in Phase 05) -----
CREATE TABLE user_privacy (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  category TEXT NOT NULL CHECK (category IN
    ('profile','games','stats','battles','battle_details','friends','achievements','leaderboard')),
  level TEXT NOT NULL CHECK (level IN ('public','friends','private')),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, category)
) STRICT, WITHOUT ROWID;

-- Defaults for every new user, in the same statement as the user row.
CREATE TRIGGER user_defaults AFTER INSERT ON users BEGIN
  INSERT INTO user_profiles(user_id, created_at, updated_at) VALUES (NEW.id, NEW.created_at, NEW.created_at);
  INSERT INTO user_privacy(user_id, category, level, updated_at)
    SELECT NEW.id, column1, column2, NEW.created_at FROM (VALUES
      ('profile','private'),('games','private'),('stats','private'),('battles','private'),
      ('battle_details','private'),('friends','friends'),('achievements','private'),
      ('leaderboard','private'));
END;

-- Backfill for users that exist already.
INSERT INTO user_profiles(user_id, created_at, updated_at)
  SELECT id, created_at, created_at FROM users;
INSERT INTO user_privacy(user_id, category, level, updated_at)
  SELECT u.id, d.column1, d.column2, u.created_at FROM users u, (VALUES
      ('profile','private'),('games','private'),('stats','private'),('battles','private'),
      ('battle_details','private'),('friends','friends'),('achievements','private'),
      ('leaderboard','private')) d;

-- --- ownership epochs (ADR-015) ----------------------------------------------------
-- One row per period in which one user held one game. Half-open interval
-- [linked_at, unlinked_at); unlinked_at NULL means the epoch is open. game_id is the
-- game_accounts.id of that link (the row itself is deleted on unlink). Rows are never deleted.
CREATE TABLE game_ownership_epochs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  region TEXT NOT NULL CHECK (region = 'eu'),
  account_id INTEGER NOT NULL CHECK (account_id BETWEEN 1 AND 9007199254740991),
  game_id TEXT NOT NULL UNIQUE,
  linked_at INTEGER NOT NULL,
  unlinked_at INTEGER,
  CHECK (unlinked_at IS NULL OR unlinked_at >= linked_at)
) STRICT;
-- At most one open epoch per game, whoever holds it.
CREATE UNIQUE INDEX epoch_open ON game_ownership_epochs(region, account_id) WHERE unlinked_at IS NULL;
CREATE INDEX epoch_account ON game_ownership_epochs(account_id, linked_at);
CREATE INDEX epoch_user ON game_ownership_epochs(user_id, account_id);

-- One epoch per link that exists now. linked_at is the link time, so records detected before it
-- are not assigned.
INSERT INTO game_ownership_epochs(user_id, region, account_id, game_id, linked_at)
  SELECT user_id, region, account_id, id, created_at FROM game_accounts;

ALTER TABLE records ADD COLUMN epoch_id INTEGER REFERENCES game_ownership_epochs(id) ON DELETE RESTRICT;
ALTER TABLE mod_battles ADD COLUMN epoch_id INTEGER REFERENCES game_ownership_epochs(id) ON DELETE RESTRICT;

-- Backfill, only where the owner is provable. API rows: detected after the open epoch began.
-- BattleSync rows: since 0004 an ever-linked account takes battles only with its owner's token,
-- so a row received after the link came from that owner; the battle itself must also have ended
-- after the link. Receipt time alone is never enough. Everything else stays NULL:
--   before the first link -> legacy (class B for API rows, class C for BattleSync rows)
--   after the first link but outside every known epoch -> orphan (class E/F), hidden.
UPDATE records SET epoch_id = (
  SELECT e.id FROM game_ownership_epochs e
  WHERE e.account_id = records.account_id AND e.unlinked_at IS NULL AND records.detected_at >= e.linked_at
    AND (records.source = 'api' OR records.ts >= e.linked_at))
WHERE epoch_id IS NULL AND account_id IN (SELECT account_id FROM game_ownership_epochs);
UPDATE mod_battles SET epoch_id = (
  SELECT e.id FROM game_ownership_epochs e
  WHERE e.account_id = mod_battles.account_id AND e.unlinked_at IS NULL
    AND mod_battles.received_at >= e.linked_at AND mod_battles.ts >= e.linked_at)
WHERE epoch_id IS NULL AND account_id IN (SELECT account_id FROM game_ownership_epochs);

CREATE INDEX records_epoch ON records(epoch_id) WHERE epoch_id IS NOT NULL;
CREATE INDEX mod_battles_epoch ON mod_battles(epoch_id) WHERE epoch_id IS NOT NULL;

-- Open on link, close on unlink, in the same statement and transaction as the game row.
-- linked_at never precedes the end of the previous epoch of the same game, so epochs never
-- overlap even when the Worker and the database clock differ by a few seconds.
CREATE TRIGGER epoch_open AFTER INSERT ON game_accounts BEGIN
  INSERT INTO game_ownership_epochs(user_id, region, account_id, game_id, linked_at)
  VALUES (NEW.user_id, NEW.region, NEW.account_id, NEW.id, max(NEW.created_at, COALESCE(
    (SELECT max(unlinked_at) FROM game_ownership_epochs WHERE region = NEW.region AND account_id = NEW.account_id), 0)));
END;

CREATE TRIGGER epoch_close AFTER DELETE ON game_accounts BEGIN
  UPDATE game_ownership_epochs SET unlinked_at = max(unixepoch(), linked_at)
  WHERE game_id = OLD.id AND unlinked_at IS NULL;
END;

-- A new epoch may not start before an earlier one of the same game ended.
CREATE TRIGGER epoch_no_overlap BEFORE INSERT ON game_ownership_epochs
WHEN EXISTS (SELECT 1 FROM game_ownership_epochs e WHERE e.region = NEW.region AND e.account_id = NEW.account_id
  AND (e.unlinked_at IS NULL OR e.unlinked_at > NEW.linked_at))
BEGIN
  SELECT RAISE(ABORT, 'epoch overlap');
END;

CREATE TRIGGER epoch_key BEFORE UPDATE OF id, user_id, region, account_id, game_id, linked_at
ON game_ownership_epochs BEGIN
  SELECT RAISE(ABORT, 'immutable epoch');
END;
CREATE TRIGGER epoch_closed BEFORE UPDATE OF unlinked_at ON game_ownership_epochs
WHEN OLD.unlinked_at IS NOT NULL BEGIN
  SELECT RAISE(ABORT, 'closed epoch');
END;
CREATE TRIGGER epoch_keep BEFORE DELETE ON game_ownership_epochs BEGIN
  SELECT RAISE(ABORT, 'epoch history is kept');
END;

-- Stamp every new row with the open epoch of its game. A battle that ended before the epoch
-- began (client time) stays unassigned. No open epoch (unlinked game, legacy player) leaves NULL.
CREATE TRIGGER records_epoch_stamp AFTER INSERT ON records WHEN NEW.epoch_id IS NULL BEGIN
  UPDATE records SET epoch_id = (
    SELECT e.id FROM game_ownership_epochs e
    WHERE e.account_id = NEW.account_id AND e.region = 'eu' AND e.unlinked_at IS NULL
      AND (NEW.source = 'api' OR NEW.ts >= e.linked_at))
  WHERE id = NEW.id;
END;
CREATE TRIGGER mod_battles_epoch_stamp AFTER INSERT ON mod_battles WHEN NEW.epoch_id IS NULL BEGIN
  UPDATE mod_battles SET epoch_id = (
    SELECT e.id FROM game_ownership_epochs e
    WHERE e.account_id = NEW.account_id AND e.region = 'eu' AND e.unlinked_at IS NULL
      AND NEW.ts >= e.linked_at)
  WHERE id = NEW.id;
END;

-- An assigned row belongs to the epoch of its own account and never moves to another epoch.
CREATE TRIGGER records_epoch_check BEFORE UPDATE OF epoch_id ON records
WHEN NEW.epoch_id IS NOT OLD.epoch_id AND (OLD.epoch_id IS NOT NULL OR NOT EXISTS (
  SELECT 1 FROM game_ownership_epochs e WHERE e.id = NEW.epoch_id AND e.account_id = OLD.account_id))
BEGIN
  SELECT RAISE(ABORT, 'epoch mismatch');
END;
CREATE TRIGGER mod_battles_epoch_check BEFORE UPDATE OF epoch_id ON mod_battles
WHEN NEW.epoch_id IS NOT OLD.epoch_id AND (OLD.epoch_id IS NOT NULL OR NOT EXISTS (
  SELECT 1 FROM game_ownership_epochs e WHERE e.id = NEW.epoch_id AND e.account_id = OLD.account_id))
BEGIN
  SELECT RAISE(ABORT, 'epoch mismatch');
END;
CREATE TRIGGER records_epoch_insert BEFORE INSERT ON records
WHEN NEW.epoch_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM game_ownership_epochs e WHERE e.id = NEW.epoch_id AND e.account_id = NEW.account_id)
BEGIN
  SELECT RAISE(ABORT, 'epoch mismatch');
END;
CREATE TRIGGER mod_battles_epoch_insert BEFORE INSERT ON mod_battles
WHEN NEW.epoch_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM game_ownership_epochs e WHERE e.id = NEW.epoch_id AND e.account_id = NEW.account_id)
BEGIN
  SELECT RAISE(ABORT, 'epoch mismatch');
END;
