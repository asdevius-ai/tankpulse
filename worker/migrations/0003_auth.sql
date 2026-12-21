-- Phase 03: one-time authentication attempts, rate-limit counters and the audit log.
-- Attempts store only hashes of browser-held or emailed secrets.
CREATE TABLE auth_attempts (
  id_hash TEXT PRIMARY KEY NOT NULL CHECK (length(id_hash) = 64),
  purpose TEXT NOT NULL CHECK (purpose IN ('login','link','register','reset','link_email')),
  provider TEXT NOT NULL CHECK (provider IN ('email','google','wg')),
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  browser_hash TEXT CHECK (browser_hash IS NULL OR length(browser_hash) = 64),
  subject TEXT CHECK (subject IS NULL OR (subject = lower(trim(subject)) AND instr(subject,'@') > 1)),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  CHECK (created_at < expires_at),
  CHECK (purpose NOT IN ('link','link_email','reset') OR user_id IS NOT NULL),
  CHECK (provider <> 'email' OR (subject IS NOT NULL AND browser_hash IS NULL
    AND purpose IN ('register','reset','link_email'))),
  CHECK (provider = 'email' OR (subject IS NULL AND browser_hash IS NOT NULL
    AND purpose IN ('login','link')))
) STRICT;
CREATE INDEX auth_attempts_expiry ON auth_attempts(expires_at);
CREATE UNIQUE INDEX auth_attempts_browser ON auth_attempts(browser_hash) WHERE browser_hash IS NOT NULL;

-- Fixed-window counters keyed by an HMAC of action and dimension (IP, email, global).
CREATE TABLE auth_limits (
  bucket TEXT PRIMARY KEY NOT NULL CHECK (length(bucket) = 64),
  window_start INTEGER NOT NULL,
  hits INTEGER NOT NULL CHECK (hits > 0)
) STRICT, WITHOUT ROWID;
CREATE INDEX auth_limits_window ON auth_limits(window_start);

-- No secrets, tokens, passwords, emails or raw IP addresses.
CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY NOT NULL,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (length(action) BETWEEN 1 AND 40),
  provider TEXT CHECK (provider IS NULL OR provider IN ('email','google','wg','session','stage')),
  outcome TEXT NOT NULL CHECK (outcome IN ('ok','denied','error')),
  reason TEXT CHECK (reason IS NULL OR length(reason) <= 40),
  ip_hash TEXT CHECK (ip_hash IS NULL OR length(ip_hash) = 16),
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX audit_actor ON audit_logs(actor_id, created_at);
CREATE INDEX audit_time ON audit_logs(created_at);

-- A reset or a lost email login must not leave live sessions for that user.
CREATE TRIGGER revoke_on_password_change AFTER UPDATE OF password_hash ON auth_identities
WHEN OLD.password_hash IS NOT NEW.password_hash
BEGIN
  UPDATE sessions SET revoked_at = unixepoch()
  WHERE user_id = NEW.user_id AND revoked_at IS NULL;
END;
