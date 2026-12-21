CREATE TABLE user_social_settings (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  discoverability TEXT NOT NULL DEFAULT 'code' CHECK (discoverability IN ('hidden', 'code', 'search')),
  request_policy TEXT NOT NULL DEFAULT 'everyone' CHECK (request_policy IN ('everyone', 'nobody')),
  friend_code TEXT NOT NULL UNIQUE CHECK (length(friend_code) = 12 AND friend_code NOT GLOB '*[^0-9A-F]*'),
  search_key TEXT CHECK (search_key IS NULL OR length(search_key) BETWEEN 2 AND 640),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX social_search ON user_social_settings(search_key) WHERE discoverability = 'search';

CREATE TABLE friendships (
  user_lo TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_hi TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'declined')),
  requested_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  accepted_at INTEGER,
  declined_at INTEGER,
  retry_after INTEGER,
  PRIMARY KEY (user_lo, user_hi),
  CHECK (user_lo < user_hi),
  CHECK (requested_by IN (user_lo, user_hi)),
  CHECK ((status = 'accepted') = (accepted_at IS NOT NULL)),
  CHECK ((status = 'declined') = (declined_at IS NOT NULL)),
  CHECK ((status = 'declined') = (retry_after IS NOT NULL))
) STRICT, WITHOUT ROWID;
CREATE INDEX friendships_hi ON friendships(user_hi, status);
CREATE INDEX friendships_sender ON friendships(requested_by) WHERE status = 'pending';
CREATE INDEX friendships_retry_after ON friendships(retry_after) WHERE status = 'declined';

CREATE TABLE user_blocks (
  blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX user_blocks_reverse ON user_blocks(blocked_id, blocker_id);

CREATE VIEW social_active_friendships AS
SELECT f.user_lo AS user_id, f.user_hi AS peer_id, f.status, f.requested_by
FROM friendships f JOIN users p ON p.id = f.user_hi AND p.status = 'active'
UNION ALL
SELECT f.user_hi, f.user_lo, f.status, f.requested_by
FROM friendships f JOIN users p ON p.id = f.user_lo AND p.status = 'active';

CREATE TRIGGER social_defaults
AFTER INSERT ON users
BEGIN
  INSERT INTO user_social_settings(user_id, friend_code, created_at, updated_at)
  VALUES (NEW.id, upper(hex(randomblob(6))), NEW.created_at, NEW.created_at);
END;

INSERT INTO user_social_settings(user_id, friend_code, created_at, updated_at)
SELECT id, upper(hex(randomblob(6))), unixepoch(), unixepoch() FROM users;

-- Old Workers may still edit a profile after a code rollback. A stale key must not keep
-- that profile searchable under its previous name. Current Workers refresh it in the same batch.
CREATE TRIGGER social_invalidate_search_key
AFTER UPDATE OF display_name ON user_profiles
WHEN OLD.display_name IS NOT NEW.display_name
BEGIN
  UPDATE user_social_settings SET search_key = NULL WHERE user_id = NEW.user_id;
END;

CREATE TRIGGER friendship_immutable
BEFORE UPDATE ON friendships
WHEN NEW.user_lo <> OLD.user_lo OR NEW.user_hi <> OLD.user_hi OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'social_pair_immutable');
END;

-- AFTER checks apply to the actual INSERT/UPDATE arm of an UPSERT and include the new row.
CREATE TRIGGER friendship_insert_guard
AFTER INSERT ON friendships
BEGIN
  SELECT RAISE(ABORT, 'social_inactive')
  WHERE (SELECT count(*) FROM users WHERE id IN (NEW.user_lo, NEW.user_hi) AND status = 'active') <> 2;

  SELECT RAISE(ABORT, 'social_blocked')
  WHERE NEW.status IN ('pending', 'accepted') AND EXISTS (
    SELECT 1 FROM user_blocks
    WHERE (blocker_id = NEW.user_lo AND blocked_id = NEW.user_hi)
       OR (blocker_id = NEW.user_hi AND blocked_id = NEW.user_lo)
  );

  SELECT RAISE(ABORT, 'social_friend_limit')
  WHERE NEW.status = 'accepted' AND EXISTS (
    SELECT 1 FROM social_active_friendships
    WHERE user_id IN (NEW.user_lo, NEW.user_hi) AND status = 'accepted'
    GROUP BY user_id HAVING count(*) > 200
  );

  SELECT RAISE(ABORT, 'social_outgoing_limit')
  WHERE NEW.status = 'pending' AND (
    SELECT count(*) FROM social_active_friendships
    WHERE user_id = NEW.requested_by AND status = 'pending' AND requested_by = user_id
  ) > 30;

  SELECT RAISE(ABORT, 'social_incoming_limit')
  WHERE NEW.status = 'pending' AND (
    SELECT count(*) FROM social_active_friendships
    WHERE user_id = CASE WHEN NEW.requested_by = NEW.user_lo THEN NEW.user_hi ELSE NEW.user_lo END
      AND status = 'pending' AND requested_by = peer_id
  ) > 100;
END;

CREATE TRIGGER friendship_update_guard
AFTER UPDATE ON friendships
BEGIN
  SELECT RAISE(ABORT, 'social_inactive')
  WHERE (SELECT count(*) FROM users WHERE id IN (NEW.user_lo, NEW.user_hi) AND status = 'active') <> 2;

  SELECT RAISE(ABORT, 'social_blocked')
  WHERE NEW.status IN ('pending', 'accepted') AND EXISTS (
    SELECT 1 FROM user_blocks
    WHERE (blocker_id = NEW.user_lo AND blocked_id = NEW.user_hi)
       OR (blocker_id = NEW.user_hi AND blocked_id = NEW.user_lo)
  );

  SELECT RAISE(ABORT, 'social_friend_limit')
  WHERE NEW.status = 'accepted' AND EXISTS (
    SELECT 1 FROM social_active_friendships
    WHERE user_id IN (NEW.user_lo, NEW.user_hi) AND status = 'accepted'
    GROUP BY user_id HAVING count(*) > 200
  );

  SELECT RAISE(ABORT, 'social_outgoing_limit')
  WHERE NEW.status = 'pending' AND (
    SELECT count(*) FROM social_active_friendships
    WHERE user_id = NEW.requested_by AND status = 'pending' AND requested_by = user_id
  ) > 30;

  SELECT RAISE(ABORT, 'social_incoming_limit')
  WHERE NEW.status = 'pending' AND (
    SELECT count(*) FROM social_active_friendships
    WHERE user_id = CASE WHEN NEW.requested_by = NEW.user_lo THEN NEW.user_hi ELSE NEW.user_lo END
      AND status = 'pending' AND requested_by = peer_id
  ) > 100;
END;

CREATE TRIGGER block_immutable
BEFORE UPDATE ON user_blocks
WHEN NEW.blocker_id <> OLD.blocker_id OR NEW.blocked_id <> OLD.blocked_id OR NEW.created_at <> OLD.created_at
BEGIN
  SELECT RAISE(ABORT, 'social_block_immutable');
END;

CREATE TRIGGER block_cleanup
AFTER INSERT ON user_blocks
BEGIN
  SELECT RAISE(ABORT, 'social_inactive')
  WHERE (SELECT count(*) FROM users WHERE id IN (NEW.blocker_id, NEW.blocked_id) AND status = 'active') <> 2;

  SELECT RAISE(ABORT, 'social_block_limit')
  WHERE (
    SELECT count(*) FROM user_blocks b JOIN users u ON u.id = b.blocked_id AND u.status = 'active'
    WHERE b.blocker_id = NEW.blocker_id
  ) > 200;

  DELETE FROM friendships
  WHERE user_lo = min(NEW.blocker_id, NEW.blocked_id) AND user_hi = max(NEW.blocker_id, NEW.blocked_id)
    AND status IN ('pending', 'accepted');
END;

-- Inactive counterparts free slots. Restoring one must not overfill any affected list.
CREATE TRIGGER social_reactivation_guard
AFTER UPDATE OF status ON users
WHEN OLD.status <> 'active' AND NEW.status = 'active'
BEGIN
  SELECT RAISE(ABORT, 'social_friend_limit')
  WHERE EXISTS (
    SELECT 1 FROM social_active_friendships
    WHERE user_id IN (
      SELECT peer_id FROM social_active_friendships WHERE user_id = NEW.id AND status = 'accepted'
      UNION ALL SELECT NEW.id
    ) AND status = 'accepted'
    GROUP BY user_id HAVING count(*) > 200
  );

  SELECT RAISE(ABORT, 'social_outgoing_limit')
  WHERE EXISTS (
    SELECT 1 FROM social_active_friendships
    WHERE user_id IN (
      SELECT peer_id FROM social_active_friendships WHERE user_id = NEW.id AND status = 'pending' AND requested_by = peer_id
      UNION ALL SELECT NEW.id
    ) AND status = 'pending' AND requested_by = user_id
    GROUP BY user_id HAVING count(*) > 30
  );

  SELECT RAISE(ABORT, 'social_incoming_limit')
  WHERE EXISTS (
    SELECT 1 FROM social_active_friendships
    WHERE user_id IN (
      SELECT peer_id FROM social_active_friendships WHERE user_id = NEW.id AND status = 'pending' AND requested_by = NEW.id
      UNION ALL SELECT NEW.id
    ) AND status = 'pending' AND requested_by = peer_id
    GROUP BY user_id HAVING count(*) > 100
  );

  SELECT RAISE(ABORT, 'social_block_limit')
  WHERE EXISTS (
    SELECT 1 FROM user_blocks b JOIN users u ON u.id = b.blocked_id AND u.status = 'active'
    WHERE b.blocker_id IN (
      SELECT b2.blocker_id FROM user_blocks b2 JOIN users u2 ON u2.id = b2.blocker_id AND u2.status = 'active'
      WHERE b2.blocked_id = NEW.id
      UNION ALL SELECT NEW.id
    )
    GROUP BY b.blocker_id HAVING count(*) > 200
  );
END;
