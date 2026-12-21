import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { makeD1, migrations } from './d1-sqlite.mjs';
import { userStore } from '../worker/src/users.js';

const forward = migrations().find(({ name }) => name === '0007_social.sql').sql;
const rollback = readFileSync(new URL('../worker/rollback/0007_down.sql', import.meta.url), 'utf8');

function baseline() {
  const db = makeD1();
  for (const { sql } of migrations().filter(({ name }) => name < '0007')) db.raw.exec(sql);
  return db;
}

function user(db, id) {
  db.prepare("INSERT INTO users(id, public_id, status, created_at, updated_at) VALUES (?, ?, 'active', 1, 1)").run(id, id);
}

function pair(db, sender, peer, status = 'pending') {
  const [lo, hi] = [sender, peer].sort();
  db.prepare(`INSERT INTO friendships VALUES (?, ?, ?, ?, 1, 1, ?, ?, ?)`).run(
    lo, hi, status, sender, status === 'accepted' ? 1 : null, status === 'declined' ? 1 : null,
    status === 'declined' ? 604801 : null,
  );
}

function socialDB(count = 0) {
  const db = baseline().raw;
  db.exec(forward);
  user(db, 'main');
  for (let i = 0; i < count; i++) user(db, `peer-${i}`);
  return db;
}

function integrity(db) {
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(db.prepare('PRAGMA quick_check').get().quick_check, 'ok');
}

test('migration 0007 preserves baseline and existing data, backfills settings, and can be reverted and reapplied', () => {
  const db = baseline().raw;
  user(db, 'existing');
  db.exec("INSERT INTO players (account_id, nickname, added_at) VALUES (710000001, 'Synthetic', 1)");
  const schema = db.prepare("SELECT name, type, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all();
  const checksum = () => createHash('sha256').update(JSON.stringify(schema.map(({ name, type }) => {
    return type === 'table' ? db.prepare(`SELECT * FROM "${name}"`).all() : name;
  }))).digest('hex');
  const before = checksum();
  db.exec(forward);
  const settings = db.prepare('SELECT * FROM user_social_settings').get();
  assert.equal(settings.user_id, 'existing');
  assert.equal(settings.discoverability, 'code');
  assert.equal(settings.request_policy, 'everyone');
  assert.match(settings.friend_code, /^[0-9A-F]{12}$/);
  assert.equal(settings.search_key, null);
  assert.equal(checksum(), before);
  integrity(db);

  db.exec(rollback);
  assert.equal(checksum(), before);
  assert.deepEqual(db.prepare("SELECT name, type, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all(), schema);
  db.exec(forward);
  assert.equal(db.prepare('SELECT count(*) AS count FROM user_social_settings').get().count, 1);
  integrity(db);
});

test('registration creates exactly one settings row with a unique well-formed code for each provider', async () => {
  const db = baseline();
  db.raw.exec(forward);
  const store = userStore({ DB: db, USER_CORE: 'enabled' });
  const identities = [
    { provider: 'email', email: 'synthetic@example.test', passwordHash: 'synthetic-hash' },
    { provider: 'google', issuer: 'https://accounts.google.com', sub: 'synthetic-google' },
    { provider: 'wg', region: 'eu', accountId: 710000001, nickname: 'Synthetic' },
  ];
  for (const identity of identities) await db.batch(store.registration(identity).statements);
  const codes = db.raw.prepare('SELECT friend_code FROM user_social_settings').all().map(row => row.friend_code);
  assert.equal(codes.length, 3);
  assert.equal(new Set(codes).size, 3);
  for (const code of codes) assert.match(code, /^[0-9A-F]{12}$/);
  integrity(db.raw);
});

test('a profile rename by a pre-0007 writer invalidates the old search key', () => {
  const db = socialDB();
  db.exec(`UPDATE user_profiles SET display_name = 'Before' WHERE user_id = 'main';
    UPDATE user_social_settings SET discoverability = 'search', search_key = 'before' WHERE user_id = 'main';
    UPDATE user_profiles SET display_name = 'After' WHERE user_id = 'main';`);
  const { search_key, discoverability } = db.prepare('SELECT search_key, discoverability FROM user_social_settings').get();
  assert.equal(search_key, null);
  assert.equal(discoverability, 'search');
});

test('schema validates pair constraints, state timestamps, settings bounds and unique codes', () => {
  const db = socialDB(2);
  assert.throws(() => pair(db, 'main', 'main'), /CHECK constraint failed/);
  pair(db, 'main', 'peer-0');
  assert.throws(() => pair(db, 'peer-0', 'main'), /UNIQUE constraint failed/);
  assert.throws(() => db.exec("UPDATE friendships SET requested_by = 'peer-1'"), /CHECK constraint failed/);
  assert.throws(() => db.exec("UPDATE friendships SET status = 'accepted'"), /CHECK constraint failed/);
  assert.throws(() => db.exec("UPDATE friendships SET status = 'declined', declined_at = 1"), /CHECK constraint failed/);
  assert.throws(() => db.exec("UPDATE friendships SET accepted_at = 1"), /CHECK constraint failed/);
  assert.throws(() => db.exec("UPDATE friendships SET created_at = 2"), /social_pair_immutable/);
  assert.throws(() => db.exec("UPDATE user_social_settings SET discoverability = 'anything'"), /CHECK constraint failed/);
  assert.throws(() => db.exec("UPDATE user_social_settings SET request_policy = 'anything'"), /CHECK constraint failed/);
  assert.throws(() => db.exec("UPDATE user_social_settings SET search_key = 'x'"), /CHECK constraint failed/);
  assert.throws(() => db.exec("UPDATE user_social_settings SET friend_code = 'abc012345678'"), /CHECK constraint failed/);
  assert.throws(() => db.exec("UPDATE user_social_settings SET friend_code = 'ABC012345678'"), /UNIQUE constraint failed/);
});

test('blocks remove pending and accepted edges in both directions, preserve decline and reject new cross-block edges', () => {
  const db = socialDB(4);
  pair(db, 'main', 'peer-0', 'accepted');
  pair(db, 'peer-1', 'main');
  pair(db, 'main', 'peer-2', 'declined');
  for (let i = 0; i < 3; i++) db.prepare("INSERT INTO user_blocks VALUES (?, 'main', 1)").run(`peer-${i}`);
  const remaining = db.prepare('SELECT status, updated_at, retry_after FROM friendships').all().map(row => ({ ...row }));
  assert.deepEqual(remaining, [{ status: 'declined', updated_at: 1, retry_after: 604801 }]);
  assert.throws(() => pair(db, 'main', 'peer-0'), /social_blocked/);
  assert.throws(() => pair(db, 'peer-1', 'main'), /social_blocked/);
  assert.throws(() => db.exec("UPDATE friendships SET status = 'pending', retry_after = NULL, declined_at = NULL"), /social_blocked/);
  assert.throws(() => db.exec("UPDATE user_blocks SET blocked_id = 'peer-3'"), /social_block_immutable/);
  assert.throws(() => db.exec("INSERT INTO user_blocks VALUES ('main', 'main', 1)"), /CHECK constraint failed/);
  db.exec("UPDATE users SET status = 'suspended' WHERE id = 'peer-3'");
  assert.throws(() => pair(db, 'main', 'peer-3'), /social_inactive/);
  assert.throws(() => db.exec("INSERT INTO user_blocks VALUES ('main', 'peer-3', 1)"), /social_inactive/);
  db.exec("UPDATE users SET status = 'suspended' WHERE id = 'peer-2'");
  assert.throws(() => db.exec("UPDATE friendships SET retry_after = 604802"), /social_inactive/);
});

test('social foreign keys cascade when other profile dependencies have been removed', () => {
  const db = socialDB(2);
  pair(db, 'main', 'peer-0');
  db.exec("INSERT INTO user_blocks VALUES ('peer-1', 'main', 1)");
  db.exec("DELETE FROM user_profiles WHERE user_id = 'main'; DELETE FROM user_privacy WHERE user_id = 'main'");
  db.exec("DELETE FROM users WHERE id = 'main'");
  for (const table of ['friendships', 'user_blocks']) assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n, 0);
  assert.equal(db.prepare("SELECT count(*) AS n FROM user_social_settings WHERE user_id = 'main'").get().n, 0);
  integrity(db);
});

const limits = [
  ['friend', 200, (db, id) => pair(db, 'main', id, 'accepted')],
  ['outgoing', 30, (db, id) => pair(db, 'main', id)],
  ['incoming', 100, (db, id) => pair(db, id, 'main')],
  ['block', 200, (db, id) => db.prepare("INSERT INTO user_blocks VALUES ('main', ?, 1)").run(id)],
];
for (const [kind, cap, add] of limits) {
  test(`database enforces active ${kind} limit on new edges and status restoration`, () => {
    const db = socialDB(cap + 1);
    for (let i = 0; i < cap; i++) add(db, `peer-${i}`);
    const limitError = new RegExp(`social_${kind}_limit`);
    assert.throws(() => add(db, `peer-${cap}`), limitError);
    db.exec("UPDATE users SET status = 'suspended' WHERE id = 'peer-0'");
    add(db, `peer-${cap}`);
    assert.throws(() => db.exec("UPDATE users SET status = 'active' WHERE id = 'peer-0'"), limitError);
    if (kind === 'block') db.prepare('DELETE FROM user_blocks WHERE blocked_id = ?').run(`peer-${cap}`);
    else db.prepare('DELETE FROM friendships WHERE user_hi = ?').run(`peer-${cap}`);
    db.exec("UPDATE users SET status = 'active' WHERE id = 'peer-0'");
    integrity(db);
  });
}

test('database rejects acceptance that exceeds the limit, retaining the pending edge and request time', () => {
  const db = socialDB(201);
  for (let i = 0; i < 200; i++) pair(db, 'main', `peer-${i}`, 'accepted');
  pair(db, 'peer-200', 'main');
  assert.throws(() => db.exec(`UPDATE friendships SET status = 'accepted', accepted_at = 2, updated_at = 2
    WHERE user_hi = 'peer-200'`), /social_friend_limit/);
  const edge = db.prepare("SELECT status, updated_at FROM friendships WHERE user_hi = 'peer-200'").get();
  assert.equal(edge.status, 'pending');
  assert.equal(edge.updated_at, 1);
});
