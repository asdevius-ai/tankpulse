-- WN8 tracker — D1 schema.
-- Run: npx wrangler d1 execute wn8 --remote --file=worker/schema.sql

-- Players being tracked.
CREATE TABLE IF NOT EXISTS players (
  account_id        INTEGER PRIMARY KEY,
  nickname          TEXT    NOT NULL,
  active            INTEGER NOT NULL DEFAULT 1,
  -- Random-battle counter (account/info) that is already accounted for in records.
  -- NULL = baseline not taken yet (first poll will snapshot all tanks without recording).
  random_battles    INTEGER,
  last_battle_time  INTEGER,
  -- When account/info first showed battles that tanks/stats did not explain yet.
  pending_since     INTEGER,
  baseline_at       INTEGER,
  last_record_at    INTEGER,
  -- Counters for the site (avoid scanning records).
  rec_battles       INTEGER NOT NULL DEFAULT 0,
  rec_single        INTEGER NOT NULL DEFAULT 0,
  rec_records       INTEGER NOT NULL DEFAULT 0,
  -- Client mod: mod_token_hash is unused (the mod sends without tokens); last battle received.
  mod_token_hash    TEXT,
  mod_last_seen     INTEGER,
  added_at          INTEGER NOT NULL
);

-- Last known random-battle stats per tank (cumulative), used for diffs.
CREATE TABLE IF NOT EXISTS tank_snapshots (
  account_id INTEGER NOT NULL,
  tank_id    INTEGER NOT NULL,
  battles    INTEGER NOT NULL,
  wins       INTEGER NOT NULL,
  losses     INTEGER NOT NULL,
  damage     INTEGER NOT NULL,
  spotted    INTEGER NOT NULL,
  frags      INTEGER NOT NULL,
  def        INTEGER NOT NULL,
  survived   INTEGER NOT NULL,
  xp         INTEGER NOT NULL,
  PRIMARY KEY (account_id, tank_id)
) WITHOUT ROWID;

-- Recorded battles. battles = 1 → a single battle with exact stats;
-- battles > 1 → "N battles together" on that tank.
CREATE TABLE IF NOT EXISTS records (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id      INTEGER NOT NULL,
  tank_id         INTEGER NOT NULL,
  ts              INTEGER NOT NULL,          -- battle end time (account last_battle_time)
  battles         INTEGER NOT NULL,
  wins            INTEGER NOT NULL,
  losses          INTEGER NOT NULL,
  damage          INTEGER NOT NULL,
  spotted         INTEGER NOT NULL,
  frags           INTEGER NOT NULL,
  def             INTEGER NOT NULL,
  survived        INTEGER NOT NULL,
  xp              INTEGER NOT NULL,
  acct_seen_at    INTEGER,                   -- when account/info first showed the battle(s)
  detected_at     INTEGER NOT NULL,          -- when tanks/stats showed the diff (record written)
  source          TEXT    NOT NULL DEFAULT 'api',   -- 'api' | 'mod'
  arena_unique_id TEXT,                      -- mod: unique battle id
  status          TEXT    NOT NULL DEFAULT 'final'  -- 'final' | 'pending' (mod, not matched yet) | 'unmatched'
);
CREATE INDEX IF NOT EXISTS records_acc_ts ON records (account_id, ts DESC, id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS records_arena ON records (arena_unique_id, account_id)
  WHERE arena_unique_id IS NOT NULL;

-- Diagnostics: mismatches, timeouts, errors (kept short).
CREATE TABLE IF NOT EXISTS events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  ts         INTEGER NOT NULL,
  account_id INTEGER,
  kind       TEXT NOT NULL,
  detail     TEXT
);

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT
);

-- Client mod (BattleSync). Everything below is additive and safe to re-run.

-- Every battle the mod sent, any battle type. `detail` is zlib-compressed JSON
-- {normalized, raw}: the mod's normalized battle (with the in-battle timeline)
-- and the full results object from the client.
CREATE TABLE IF NOT EXISTS mod_battles (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  arena_unique_id TEXT    NOT NULL,
  account_id      INTEGER NOT NULL,
  ts              INTEGER NOT NULL,          -- battle end (arenaCreateTime + duration)
  bonus_type      INTEGER,
  tank_id         INTEGER,
  received_at     INTEGER NOT NULL,
  mod_version     TEXT,
  schema_version  INTEGER,
  summary         TEXT    NOT NULL,          -- JSON: the fields that go into records
  detail          BLOB
);
CREATE UNIQUE INDEX IF NOT EXISTS mod_battles_key ON mod_battles (arena_unique_id, account_id);
CREATE INDEX IF NOT EXISTS mod_battles_acc_ts ON mod_battles (account_id, ts DESC);
CREATE INDEX IF NOT EXISTS mod_battles_acc_received ON mod_battles (account_id, received_at);

-- Random battles from the mod wait in records with status 'pending' until the
-- matching API record is found; then the API record is replaced (battles = 1) or
-- reduced (battles > 1) and the mod record becomes 'final'.
CREATE INDEX IF NOT EXISTS records_pending ON records (account_id) WHERE status = 'pending';

-- Scratch row for one matching step (inside a single D1 batch).
CREATE TABLE IF NOT EXISTS mod_match (
  mod_id INTEGER NOT NULL,
  api_id INTEGER NOT NULL
);
