-- Apply once through D1 migrations after the tracker baseline.
CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  public_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('pending','active','suspended','deleting')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0)
) STRICT;

CREATE TABLE game_accounts (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  region TEXT NOT NULL CHECK (region = 'eu'),
  account_id INTEGER NOT NULL CHECK (account_id BETWEEN 1 AND 9007199254740991),
  slot INTEGER NOT NULL CHECK (slot IN (1,2)),
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0,1)),
  tracked_account_id INTEGER NOT NULL REFERENCES players(account_id) ON DELETE RESTRICT
    CHECK (tracked_account_id = account_id),
  verified_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (region, account_id),
  UNIQUE (user_id, slot),
  UNIQUE (tracked_account_id),
  UNIQUE (user_id, region, account_id)
) STRICT;
CREATE UNIQUE INDEX game_primary ON game_accounts(user_id) WHERE is_primary = 1;

-- A WG login must reference the same owner's verified game.
CREATE TABLE auth_identities (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL,
  namespace TEXT NOT NULL,
  subject TEXT NOT NULL CHECK (length(trim(subject)) > 0 AND instr(subject,char(0)) = 0),
  verified_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  disabled_at INTEGER,
  password_hash TEXT,
  wg_account_id INTEGER,
  UNIQUE (provider, namespace, subject),
  FOREIGN KEY (user_id, namespace, wg_account_id)
    REFERENCES game_accounts(user_id, region, account_id) ON DELETE RESTRICT,
  CHECK (
    (provider = 'wg' AND namespace = 'eu' AND wg_account_id IS NOT NULL
      AND subject = CAST(wg_account_id AS TEXT) AND password_hash IS NULL)
    OR (provider = 'google' AND namespace = 'https://accounts.google.com'
      AND wg_account_id IS NULL AND password_hash IS NULL)
    OR (provider = 'email' AND namespace = 'local' AND subject = lower(trim(subject))
      AND instr(subject,'@') > 1 AND wg_account_id IS NULL
      AND password_hash IS NOT NULL AND length(trim(password_hash)) > 0)
  )
) STRICT;
CREATE INDEX identity_user ON auth_identities(user_id, disabled_at);

CREATE TRIGGER identity_key BEFORE UPDATE OF id,user_id,provider,namespace,subject,wg_account_id
ON auth_identities BEGIN
  SELECT RAISE(ABORT, 'immutable identity');
END;

CREATE TRIGGER game_key BEFORE UPDATE OF id,user_id,region,account_id,tracked_account_id
ON game_accounts BEGIN
  SELECT RAISE(ABORT, 'immutable game');
END;

CREATE TRIGGER last_login_disable BEFORE UPDATE OF disabled_at ON auth_identities
WHEN OLD.disabled_at IS NULL AND NEW.disabled_at IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM auth_identities WHERE user_id = OLD.user_id
    AND disabled_at IS NULL AND id <> OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'last login');
END;

CREATE TRIGGER last_login_delete BEFORE DELETE ON auth_identities
WHEN OLD.disabled_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM auth_identities WHERE user_id = OLD.user_id
    AND disabled_at IS NULL AND id <> OLD.id)
BEGIN
  SELECT RAISE(ABORT, 'last login');
END;

CREATE TRIGGER activate_tracker AFTER INSERT ON game_accounts BEGIN
  UPDATE players SET active = 1 WHERE account_id = NEW.tracked_account_id;
END;
