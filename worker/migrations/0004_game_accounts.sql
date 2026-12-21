-- Phase 04: game account management. Privacy that outlives unlink, a per-game pause that
-- survives re-linking, one primary game per user and revocable BattleSync tokens.

-- One row per tracker player that has ever been linked to a TankPulse user. Unlink never
-- removes it, so the history stays off the legacy read routes (ADR-006, ADR-012).
-- paused_at stops polling and BattleSync for the game; pause_reason tells a manual pause
-- from the system pause that unlink sets.
CREATE TABLE player_state (
  account_id INTEGER PRIMARY KEY NOT NULL REFERENCES players(account_id) ON DELETE RESTRICT,
  protected_at INTEGER NOT NULL,
  paused_at INTEGER,
  pause_reason TEXT CHECK (pause_reason IN ('manual','unlinked')),
  paused_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  CHECK ((paused_at IS NULL) = (pause_reason IS NULL))
) STRICT;
CREATE INDEX player_state_paused ON player_state(account_id) WHERE paused_at IS NOT NULL;

INSERT INTO player_state(account_id, protected_at)
  SELECT tracked_account_id, created_at FROM game_accounts WHERE true
  ON CONFLICT(account_id) DO NOTHING;

-- Every user with games gets exactly one primary: the lowest slot.
UPDATE game_accounts SET is_primary = 1 WHERE is_primary = 0
  AND slot = (SELECT min(g.slot) FROM game_accounts g WHERE g.user_id = game_accounts.user_id)
  AND NOT EXISTS (SELECT 1 FROM game_accounts g WHERE g.user_id = game_accounts.user_id AND g.is_primary = 1);

-- Linking a game protects its history at once, starts collection and makes the first game
-- primary. A manual pause of the same user survives re-linking; the system pause of unlink,
-- or any pause left by a previous owner, ends with a fresh baseline so that battles played
-- while nobody collected are never merged into one record.
DROP TRIGGER activate_tracker;
CREATE TRIGGER link_game AFTER INSERT ON game_accounts BEGIN
  INSERT INTO player_state(account_id, protected_at) VALUES (NEW.tracked_account_id, NEW.created_at)
    ON CONFLICT(account_id) DO NOTHING;
  UPDATE players SET random_battles = NULL, pending_since = NULL
    WHERE account_id = NEW.tracked_account_id AND EXISTS (SELECT 1 FROM player_state s
      WHERE s.account_id = NEW.tracked_account_id AND s.paused_at IS NOT NULL
        AND (s.pause_reason = 'unlinked' OR s.paused_by IS NOT NEW.user_id));
  UPDATE player_state SET paused_at = NULL, pause_reason = NULL, paused_by = NULL
    WHERE account_id = NEW.tracked_account_id AND paused_at IS NOT NULL
      AND (pause_reason = 'unlinked' OR paused_by IS NOT NEW.user_id);
  UPDATE players SET active = 1 WHERE account_id = NEW.tracked_account_id;
  UPDATE game_accounts SET is_primary = 1 WHERE id = NEW.id
    AND NOT EXISTS (SELECT 1 FROM game_accounts WHERE user_id = NEW.user_id AND is_primary = 1);
END;

-- Unlink: the remaining game becomes primary and collection stops. A manual pause is kept
-- as it is, so the same user re-linking finds the game still paused.
CREATE TRIGGER unlink_game AFTER DELETE ON game_accounts BEGIN
  UPDATE game_accounts SET is_primary = 1
    WHERE OLD.is_primary = 1 AND user_id = OLD.user_id
      AND slot = (SELECT min(slot) FROM game_accounts WHERE user_id = OLD.user_id)
      AND NOT EXISTS (SELECT 1 FROM game_accounts WHERE user_id = OLD.user_id AND is_primary = 1);
  UPDATE player_state SET paused_at = unixepoch(), pause_reason = 'unlinked', paused_by = OLD.user_id
    WHERE account_id = OLD.tracked_account_id AND paused_at IS NULL;
END;

-- The only game of a user stays primary; switching clears the old one only for another game.
CREATE TRIGGER keep_primary BEFORE UPDATE OF is_primary ON game_accounts
WHEN OLD.is_primary = 1 AND NEW.is_primary = 0
  AND NOT EXISTS (SELECT 1 FROM game_accounts WHERE user_id = OLD.user_id AND id <> OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'primary required');
END;

-- BattleSync tokens: random, shown once, stored as SHA-256 only. A token belongs to one
-- linked game; unlink or a change of owner deletes the game row and with it every token.
CREATE TABLE battlesync_tokens (
  id TEXT PRIMARY KEY NOT NULL,
  game_id TEXT NOT NULL REFERENCES game_accounts(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  revoked_at INTEGER
) STRICT;
CREATE INDEX battlesync_tokens_game ON battlesync_tokens(game_id, revoked_at);

CREATE TRIGGER battlesync_token_limit BEFORE INSERT ON battlesync_tokens
WHEN (SELECT count(*) FROM battlesync_tokens WHERE game_id = NEW.game_id AND revoked_at IS NULL) >= 2
BEGIN
  SELECT RAISE(ABORT, 'token limit');
END;

CREATE TRIGGER battlesync_token_key BEFORE UPDATE OF id, game_id, token_hash, created_at ON battlesync_tokens
BEGIN
  SELECT RAISE(ABORT, 'immutable token');
END;

-- Abort a batch whose preconditions changed: INSERT ... SELECT 0 WHERE <changed> fails the
-- CHECK and rolls the whole batch back. No row is ever stored. The poll uses it so that a
-- pause, a resume or a parallel poll between its read and its write cancels the write.
CREATE TABLE write_guards (ok INTEGER NOT NULL CHECK (ok = 1)) STRICT;
