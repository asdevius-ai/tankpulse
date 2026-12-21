CREATE TABLE sessions (
  family TEXT NOT NULL UNIQUE,
  id_hash TEXT PRIMARY KEY NOT NULL CHECK (length(id_hash) = 64),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  issued_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  CHECK (issued_at <= last_seen_at AND last_seen_at < expires_at)
) STRICT;
CREATE INDEX sessions_owner ON sessions(user_id, revoked_at);
CREATE INDEX sessions_expiry ON sessions(expires_at);

CREATE TRIGGER revoke_inactive_sessions AFTER UPDATE OF status ON users
WHEN NEW.status <> 'active'
BEGIN
  UPDATE sessions SET revoked_at = unixepoch()
  WHERE user_id = NEW.id AND revoked_at IS NULL;
END;
