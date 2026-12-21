-- Fresh authentication is distinct from session activity and absolute expiry.
ALTER TABLE sessions ADD COLUMN reauth_at INTEGER;

-- Keep step-up proofs separate so an older Worker cannot interpret one as a link.
CREATE TABLE reauth_attempts (
  id_hash TEXT PRIMARY KEY NOT NULL CHECK (length(id_hash) = 64),
  browser_hash TEXT NOT NULL UNIQUE CHECK (length(browser_hash) = 64),
  provider TEXT NOT NULL CHECK (provider IN ('google', 'wg')),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family TEXT NOT NULL,
  identity_id TEXT NOT NULL REFERENCES auth_identities(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at > created_at),
  used_at INTEGER
) STRICT;
CREATE INDEX reauth_attempts_expiry ON reauth_attempts(expires_at);
