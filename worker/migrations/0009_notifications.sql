-- Phase 08: notifications, their settings, invitation links and limits of invitation letters.
-- Additive. Rows hold ids only; names are read live. No backfill: a request that is pending
-- when this is applied stays in the counter of incoming requests.

-- One row per recipient, kind and actor. It stays after the event is taken back: hidden, but it
-- remembers when the person was last alerted. New kinds need no change of the table.
CREATE TABLE notifications (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (length(kind) BETWEEN 1 AND 40),
  actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  raised_at INTEGER NOT NULL,
  read_at INTEGER,
  mailed_at INTEGER,
  PRIMARY KEY (user_id, kind, actor_id),
  CHECK (user_id <> actor_id)
) STRICT, WITHOUT ROWID;

-- 'off', on the site, or on the site and by mail. No row means the defaults: on the site.
CREATE TABLE notification_settings (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requests TEXT NOT NULL DEFAULT 'site' CHECK (requests IN ('off', 'site', 'mail')),
  accepted TEXT NOT NULL DEFAULT 'site' CHECK (accepted IN ('off', 'site', 'mail')),
  joined TEXT NOT NULL DEFAULT 'site' CHECK (joined IN ('off', 'site', 'mail')),
  unsubscribe_token TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(32)))) CHECK (length(unsubscribe_token) = 64),
  updated_at INTEGER NOT NULL
) STRICT;

-- A row means that the link is on. Turning it off deletes the row, so an old link never revives.
CREATE TABLE invite_links (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE CHECK (length(code) = 22),
  created_at INTEGER NOT NULL
) STRICT;

-- One person joins by one invitation, once.
CREATE TABLE invite_joins (
  joined_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  inviter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  CHECK (joined_id <> inviter_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX invite_joins_inviter ON invite_joins(inviter_id);

-- A keyed hash of an address, never the address: when it last got an invitation and whether it
-- asked for no more. A refusal has no end.
CREATE TABLE invite_addresses (
  address_hash TEXT PRIMARY KEY NOT NULL CHECK (length(address_hash) = 64),
  sent_at INTEGER,
  blocked_at INTEGER,
  CHECK (sent_at IS NOT NULL OR blocked_at IS NOT NULL)
) STRICT, WITHOUT ROWID;
CREATE INDEX invite_addresses_sent ON invite_addresses(sent_at) WHERE blocked_at IS NULL;

-- A request arrives as an INSERT, or as an UPDATE of a declined pair. The same pair alerts at most
-- once in 30 days (2592000): meanwhile a request sent again leaves the row as it is.
CREATE TRIGGER notify_request_insert AFTER INSERT ON friendships
WHEN NEW.status = 'pending'
BEGIN
  DELETE FROM notifications WHERE user_id = iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo)
    AND kind = 'friend_request' AND actor_id = NEW.requested_by
    AND EXISTS (SELECT 1 FROM invite_joins j WHERE j.joined_id = NEW.requested_by
      AND j.inviter_id = iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo));
  INSERT INTO notifications(user_id, kind, actor_id, raised_at)
  SELECT iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo),
    iif(EXISTS (SELECT 1 FROM invite_joins j WHERE j.joined_id = NEW.requested_by
      AND j.inviter_id = iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo)), 'invite_joined', 'friend_request'),
    NEW.requested_by, NEW.updated_at
  WHERE true
  ON CONFLICT(user_id, kind, actor_id) DO UPDATE SET raised_at = excluded.raised_at, read_at = NULL
    WHERE raised_at <= excluded.raised_at - 2592000;
END;

CREATE TRIGGER notify_request_update AFTER UPDATE OF status ON friendships
WHEN NEW.status = 'pending' AND OLD.status <> 'pending'
BEGIN
  DELETE FROM notifications WHERE user_id = iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo)
    AND kind = 'friend_request' AND actor_id = NEW.requested_by
    AND EXISTS (SELECT 1 FROM invite_joins j WHERE j.joined_id = NEW.requested_by
      AND j.inviter_id = iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo));
  INSERT INTO notifications(user_id, kind, actor_id, raised_at)
  SELECT iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo),
    iif(EXISTS (SELECT 1 FROM invite_joins j WHERE j.joined_id = NEW.requested_by
      AND j.inviter_id = iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo)), 'invite_joined', 'friend_request'),
    NEW.requested_by, NEW.updated_at
  WHERE true
  ON CONFLICT(user_id, kind, actor_id) DO UPDATE SET raised_at = excluded.raised_at, read_at = NULL
    WHERE raised_at <= excluded.raised_at - 2592000;
END;

-- Whoever answers a request has seen it. Whoever sent it learns only of a yes.
CREATE TRIGGER notify_answer AFTER UPDATE OF status ON friendships
WHEN OLD.status = 'pending' AND NEW.status IN ('accepted', 'declined')
BEGIN
  UPDATE notifications SET read_at = NEW.updated_at
  WHERE user_id = iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo)
    AND kind IN ('friend_request', 'invite_joined') AND actor_id = NEW.requested_by AND read_at IS NULL;
  INSERT INTO notifications(user_id, kind, actor_id, raised_at)
  SELECT NEW.requested_by, 'friend_accepted',
    iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo), NEW.updated_at
  WHERE NEW.status = 'accepted'
  ON CONFLICT(user_id, kind, actor_id) DO UPDATE SET raised_at = excluded.raised_at, read_at = NULL;
END;

-- The newest 100 rows of a person for 90 days (7776000). Runs only when a new row is added.
CREATE TRIGGER notification_bounds AFTER INSERT ON notifications
BEGIN
  DELETE FROM notifications WHERE user_id = NEW.user_id AND (raised_at <= NEW.raised_at - 7776000
    OR (kind, actor_id) IN (SELECT kind, actor_id FROM notifications WHERE user_id = NEW.user_id
      ORDER BY raised_at DESC, kind, actor_id LIMIT -1 OFFSET 100));
END;

-- Consent to letters belongs to the address they go to, the oldest one: when it goes, consent ends and
-- does not pass to another address.
CREATE TRIGGER notification_mail_off AFTER DELETE ON auth_identities
WHEN OLD.provider = 'email' AND NOT EXISTS (SELECT 1 FROM auth_identities
  WHERE user_id = OLD.user_id AND provider = 'email' AND verified_at IS NOT NULL AND disabled_at IS NULL
    AND (created_at, id) < (OLD.created_at, OLD.id))
BEGIN
  UPDATE notification_settings SET requests = replace(requests, 'mail', 'site'),
    accepted = replace(accepted, 'mail', 'site'), joined = replace(joined, 'mail', 'site')
  WHERE user_id = OLD.user_id AND 'mail' IN (requests, accepted, joined);
END;
