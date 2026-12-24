// Migration 0010 (ready sums of progress, private starting level of achievements) on the real SQL in
// node:sqlite. The previous Worker is stood in for by the collection, linking and unlinking, which
// 0010 must not change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeD1, migrations } from './d1-sqlite.mjs';
import { userStore } from '../worker/src/users.js';
import { matchStatements } from '../worker/src/mod.js';
import { DEFAULT_LEVELS } from '../worker/src/auth/me.js';

const all = migrations();
const forward = all.find((m) => m.name.startsWith('0010')).sql;
const rollback = readFileSync(new URL('../worker/rollback/0010_down.sql', import.meta.url), 'utf8');
const rows = (d, sql, ...a) => d.prepare(sql).all(...a).map((r) => ({ ...r }));
const count = (d, table) => rows(d, `SELECT count(*) n FROM ${table}`)[0].n;
const schemaOf = (d) => rows(d, "SELECT name, type, tbl_name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name");
function integrity(d) {
  assert.deepEqual(rows(d, 'PRAGMA foreign_key_check'), []);
  assert.equal(rows(d, 'PRAGMA quick_check')[0].quick_check, 'ok');
}
function before() {
  const db = makeD1();
  for (const m of all.filter(({ name }) => name < '0010')) db.raw.exec(m.sql);
  return db;
}
function user(d, id) {
  d.prepare("INSERT INTO users(id,public_id,status,created_at,updated_at) VALUES (?,?,'active',7,7)").run(id, 'p-' + id);
}
const link = (db, userId, account) => db.batch(userStore({ DB: db, USER_CORE: 'enabled' })
  .linkGame(userId, { provider: 'wg', region: 'eu', accountId: account, nickname: 'P' + account }));
const api = (d, account, ts) => d.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
  VALUES (?,1,?,1,1,0,1000,1,1,0,1,500,?,'api','final')`).run(account, ts, ts);

// A database in use, with a level of achievements that was chosen before anybody could read it.
async function filled() {
  const db = before();
  const d = db.raw;
  for (const id of ['a', 'b', 'c']) user(d, id);
  await link(db, 'a', 100);
  await link(db, 'b', 200);
  api(d, 100, 2e9);
  api(d, 200, 2e9);
  d.exec(`UPDATE user_privacy SET level = 'friends', updated_at = 11 WHERE user_id = 'a' AND category IN ('achievements','stats');
    UPDATE user_privacy SET level = 'public', updated_at = 12 WHERE user_id = 'b' AND category IN ('achievements','games')`);
  return db;
}
const data = (d) => Object.fromEntries(rows(d, "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .map(({ name }) => [name, JSON.stringify(rows(d, `SELECT * FROM "${name}"`), (k, v) => (v instanceof Uint8Array ? [...v] : v))]));
const progressRows = (d, account, id) => {
  d.prepare('INSERT INTO game_progress(account_id, game_id) VALUES (?,?)').run(account, id);
  d.prepare('INSERT INTO progress_weeks(game_id,week,battles,wins,damage,spotted,frags,def,survived,xp) VALUES (?,0,1,1,1,1,1,1,1,1)').run(id);
};
const gameId = (d, account) => rows(d, 'SELECT id FROM game_accounts WHERE account_id = ?', account)[0].id;

test('0010 up, down, up gives the same schema and leaves the earlier objects alone', async () => {
  const db = await filled();
  const d = db.raw;
  const schema = schemaOf(d);
  d.exec(forward);
  const up = schemaOf(d);
  const known = new Set(schema.map((o) => o.name));
  assert.deepEqual(up.filter((o) => known.has(o.name)), schema);
  assert.deepEqual(up.filter((o) => !known.has(o.name)).map((o) => `${o.type} ${o.name}`), ['table game_progress', 'table progress_weeks']);
  integrity(d);
  d.exec(rollback);
  assert.deepEqual(schemaOf(d), schema);
  integrity(d);
  d.exec(forward);
  assert.deepEqual(schemaOf(d), up);
  assert.throws(() => d.exec(forward), /already exists/);
  integrity(d);
});

test('0010 resets only the levels of achievements; the rollback does not open them again', async () => {
  const { raw: d } = await filled();
  const was = data(d);
  const levels = () => rows(d, 'SELECT user_id, category, level, updated_at FROM user_privacy ORDER BY user_id, category');
  const old = levels();
  d.exec(forward);
  const now = data(d);
  for (const [table, content] of Object.entries(was)) if (table !== 'user_privacy') assert.equal(now[table], content, table);
  for (const [i, r] of levels().entries()) {
    if (r.category === 'achievements') assert.equal(r.level, DEFAULT_LEVELS.achievements);
    else assert.deepEqual(r, old[i]);
    // A level that was private already is not touched, not even its time.
    if (old[i].level === 'private') assert.deepEqual(r, old[i]);
  }
  assert.ok(old.filter((r) => r.category === 'achievements' && r.level !== 'private').length === 2);
  const reset = levels();
  d.exec(rollback);
  assert.deepEqual(levels(), reset);
  integrity(d);
});

test('the rows belong to one link: unlinking removes both, the rows of other games stay', async () => {
  const db = await filled();
  const d = db.raw;
  d.exec(forward);
  const first = gameId(d, 100);
  progressRows(d, 100, first);
  progressRows(d, 200, gameId(d, 200));
  assert.throws(() => d.prepare('INSERT INTO game_progress(account_id, game_id) VALUES (300, ?)').run('g-missing'), /FOREIGN KEY/);
  assert.throws(() => d.prepare('INSERT INTO progress_weeks(game_id,week,battles,wins,damage,spotted,frags,def,survived,xp) VALUES (?,0,1,1,1,1,1,1,1,1)')
    .run('g-missing'), /FOREIGN KEY/);
  assert.throws(() => progressRows(d, 100, first), /UNIQUE/);
  d.prepare("DELETE FROM game_accounts WHERE account_id = 100").run();
  assert.deepEqual([count(d, 'game_progress'), count(d, 'progress_weeks')], [1, 1]);
  await link(db, 'c', 100);
  assert.equal(count(d, 'game_progress'), 1);
  // Deleting the cache of a game takes its weeks with it.
  d.prepare('DELETE FROM game_progress').run();
  assert.equal(count(d, 'progress_weeks'), 0);
  integrity(d);
});

test('what a Worker before Phase 09 does still works on the new schema, also with rows of progress', async () => {
  const db = await filled();
  const d = db.raw;
  d.exec(forward);
  progressRows(d, 100, gameId(d, 100));
  // Registration, a record of the poll, its counters, matching, privacy choice, unlink and relink.
  const store = userStore({ DB: db, USER_CORE: 'enabled' });
  await db.batch(store.registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: 'new' }).statements);
  api(d, 100, 2e9 + 100);
  d.exec('UPDATE players SET rec_battles = rec_battles + 1, rec_records = rec_records + 1, mod_last_seen = 1 WHERE account_id = 100');
  await db.batch(matchStatements(db, 100, 2e9 + 200, true));
  d.exec("UPDATE user_privacy SET level = 'friends' WHERE user_id = 'a' AND category = 'stats'");
  d.prepare('DELETE FROM game_accounts WHERE account_id = 100').run();
  await link(db, 'a', 100);
  assert.equal(count(d, 'game_progress'), 0);
  integrity(d);
});
