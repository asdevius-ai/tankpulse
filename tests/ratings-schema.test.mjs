// Migration 0008 (ready sums for ratings, private starting levels) on the real SQL in node:sqlite.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { makeD1, migrations } from './d1-sqlite.mjs';
import { DEFAULT_LEVELS } from '../worker/src/auth/me.js';
import { EDITION, dayOf, isCurrent } from '../worker/src/ratings.js';

const all = migrations();
const forward = all.find((m) => m.name.startsWith('0008')).sql;
const rollback = readFileSync(new URL('../worker/rollback/0008_down.sql', import.meta.url), 'utf8');
const rows = (d, sql, ...a) => d.prepare(sql).all(...a).map((r) => ({ ...r }));
const one = (d, sql, ...a) => rows(d, sql, ...a)[0];

function before() {
  const d = makeD1().raw;
  for (const m of all.filter(({ name }) => name < '0008')) d.exec(m.sql);
  return d;
}
const schemaOf = (d) => rows(d, "SELECT name, type, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name");
const user = (d, id) => d.prepare("INSERT INTO users(id,public_id,status,created_at,updated_at) VALUES (?,?,'active',7,7)").run(id, 'p-' + id);
const levels = (d, id) => Object.fromEntries(rows(d, 'SELECT category, level FROM user_privacy WHERE user_id = ?', id).map((r) => [r.category, r.level]));
function integrity(d) {
  assert.deepEqual(rows(d, 'PRAGMA foreign_key_check'), []);
  assert.equal(one(d, 'PRAGMA quick_check').quick_check, 'ok');
}
function link(d, userId, account, id) {
  d.prepare('INSERT OR IGNORE INTO players(account_id,nickname,added_at) VALUES (?,?,1)').run(account, 'P' + account);
  d.prepare("INSERT INTO game_accounts(id,user_id,region,account_id,slot,tracked_account_id,verified_at,created_at) VALUES (?,?,'eu',?,1,?,1,1)")
    .run(id, userId, account, account);
}
const place = (d, account, id) => d.prepare('INSERT INTO game_ratings(account_id, game_id) VALUES (?,?)').run(account, id);

// A database in use: history of both sources, a user who had opened two categories, friends.
function filled() {
  const d = before();
  user(d, 'a');
  user(d, 'b');
  link(d, 'a', 100, 'g-a');
  d.exec(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,arena_unique_id,status)
      VALUES (100,1,50,1,1,0,1000,1,1,0,1,500,50,'api',NULL,'final'), (100,1,60,1,0,1,900,1,0,0,0,400,60,'mod','7','pending');
    INSERT INTO mod_battles(arena_unique_id,account_id,ts,received_at,summary,detail) VALUES ('7',100,60,60,'{}',x'00ff');
    INSERT INTO tank_snapshots VALUES (100,1,5,3,2,5000,5,5,5,2,2500);
    INSERT INTO friendships VALUES ('a','b','accepted','a',1,1,1,NULL,NULL);
    UPDATE user_privacy SET level='friends' WHERE user_id='a' AND category IN ('stats','battles');
    UPDATE user_privacy SET level='public' WHERE user_id='b' AND category='stats'`);
  return d;
}
const checksum = (d, tables) => Object.fromEntries(tables.map((t) => [t,
  createHash('sha256').update(JSON.stringify(rows(d, `SELECT * FROM "${t}"`), (k, v) => (v instanceof Uint8Array ? [...v] : v))).digest('hex')]));

test('0008 on an empty database: objects, and the levels of a new user are DEFAULT_LEVELS', () => {
  const d = before();
  d.exec(forward);
  integrity(d);
  user(d, 'u');
  assert.deepEqual(levels(d, 'u'), DEFAULT_LEVELS);
  assert.ok(Object.values(DEFAULT_LEVELS).every((level) => level === 'private'));
  assert.equal(one(d, 'SELECT created_at c FROM user_profiles').c, 7);
  assert.match(one(d, "EXPLAIN QUERY PLAN SELECT user_id FROM user_privacy WHERE category='leaderboard' AND level='public'").detail, /privacy_board/);
  integrity(d);
});

test('0008 on a database in use: other tables keep every byte, all levels are reset, rollback and repeat', () => {
  const d = filled();
  const schema = schemaOf(d);
  const tables = schema.filter((s) => s.type === 'table').map((s) => s.name);
  const others = tables.filter((t) => t !== 'user_privacy');
  assert.ok(others.length >= 20 && others.includes('records'));
  const old = checksum(d, others);
  const kept = "SELECT user_id, category, updated_at FROM user_privacy WHERE level = 'private' ORDER BY 1, 2";
  const untouched = rows(d, kept);

  d.exec(forward);
  assert.deepEqual(checksum(d, others), old);
  for (const id of ['a', 'b']) assert.deepEqual(levels(d, id), DEFAULT_LEVELS);
  // What was private already did not change, not even its time.
  const now = new Map(rows(d, kept).map((r) => [r.user_id + r.category, r]));
  for (const r of untouched) assert.deepEqual(now.get(r.user_id + r.category), r);
  assert.equal(one(d, 'SELECT count(*) n FROM game_ratings').n, 0);
  integrity(d);

  // The rollback restores the schema to the letter. It does not open the levels again.
  place(d, 100, 'g-a');
  const privacy = checksum(d, ['user_privacy']);
  d.exec(rollback);
  assert.deepEqual(schemaOf(d), schema);
  assert.deepEqual(checksum(d, others), old);
  assert.deepEqual(checksum(d, ['user_privacy']), privacy);
  d.exec('UPDATE players SET rec_records = rec_records + 1'); // the poll works on without the table
  integrity(d);

  d.exec("UPDATE user_privacy SET level='friends' WHERE user_id='a' AND category='friends'");
  d.exec(forward);
  assert.deepEqual(levels(d, 'a'), DEFAULT_LEVELS);
  assert.throws(() => d.exec(forward), /already exists/);
  integrity(d);
});

test('every change of rec_records grows rev, also of a stale row and to the same number', () => {
  const d = filled();
  d.exec(forward);
  link(d, 'b', 200, 'g-b');
  place(d, 100, 'g-a');
  place(d, 200, 'g-b');
  const state = (account) => { const r = one(d, 'SELECT stale, rev FROM game_ratings WHERE account_id=?', account); return [r.stale, r.rev]; };
  d.exec('UPDATE game_ratings SET stale = 0');
  assert.deepEqual(state(100), [0, 1]);
  d.exec('UPDATE players SET rec_records = rec_records WHERE account_id = 100');
  assert.deepEqual(state(100), [1, 2]);
  d.exec('UPDATE players SET rec_records = rec_records + 1 WHERE account_id = 100');
  assert.deepEqual(state(100), [1, 3]);
  // What does not change the records does not touch the row, nor does another game.
  d.exec("UPDATE players SET nickname = 'New', random_battles = 5, mod_last_seen = 9, active = 0 WHERE account_id = 100");
  assert.deepEqual(state(100), [1, 3]);
  assert.deepEqual(state(200), [0, 1]);
});

test('a row belongs to one link: it goes with the game and cannot point to a missing one', () => {
  const d = filled();
  d.exec(forward);
  place(d, 100, 'g-a');
  assert.throws(() => place(d, 100, 'g-a'), /UNIQUE/);
  assert.throws(() => place(d, 300, 'g-missing'), /FOREIGN KEY/);
  assert.throws(() => d.exec('UPDATE game_ratings SET stale = 2'), /CHECK/);
  d.exec("DELETE FROM game_accounts WHERE id = 'g-a'");
  assert.equal(one(d, 'SELECT count(*) n FROM game_ratings').n, 0);
  link(d, 'b', 100, 'g-new');
  assert.equal(one(d, 'SELECT count(*) n FROM game_ratings').n, 0);
  integrity(d);
});

test('isCurrent: day, edition, windows without battles, battles that leave and that enter', () => {
  const d = filled();
  d.exec(forward);
  const DAY = 86400;
  const today = dayOf(1_797_984_000 + 5);
  assert.equal(today % DAY, 0);
  assert.equal(dayOf(today), today);
  assert.equal(dayOf(today - 1), today - DAY);
  const query = d.prepare(`SELECT ${isCurrent('r', 1, 2)} AS ok FROM game_accounts g LEFT JOIN game_ratings r ON r.game_id = g.id WHERE g.id = 'g-a'`);
  assert.equal(query.get(today, EDITION).ok, 0, 'no row yet');
  place(d, 100, 'g-a');
  assert.equal(query.get(today, EDITION).ok, 0, 'never computed');
  const check = (row, expected, why) => {
    const r = { stale: 0, edition: EDITION, day: today, d7_first: null, d30_first: null, last_ts: null, ...row };
    const keys = Object.keys(r);
    d.prepare(`UPDATE game_ratings SET ${keys.map((k) => k + '=?').join(',')}`).run(...Object.values(r));
    assert.equal(query.get(today, EDITION).ok, expected, why);
  };
  const week = today - 6 * DAY;
  const month = today - 29 * DAY;
  const past = { day: today - 3 * DAY };
  check({}, 1, 'computed today');
  check({ stale: 1 }, 0, 'a battle came');
  check({ edition: 'older' }, 0, 'other expected values');
  check({ ...past }, 1, 'nobody played: nothing to compute');
  check({ ...past, last_ts: 5 }, 1, 'only old battles');
  check({ ...past, d30_first: month, last_ts: month }, 1, 'on the border of 30 days');
  check({ ...past, d30_first: month - 1, last_ts: month - 1 }, 0, 'left the 30 days');
  check({ ...past, d7_first: week, d30_first: week, last_ts: week }, 1, 'on the border of 7 days');
  check({ ...past, d7_first: week - 1, d30_first: week - 1, last_ts: week }, 0, 'left the 7 days');
  // The windows of that day ended before this battle, the windows of today include it.
  check({ ...past, last_ts: past.day + DAY }, 0, 'a battle after the end of the windows');
  check({ ...past, last_ts: past.day + DAY - 1 }, 1, 'the last second of the windows');
  check({ day: today, last_ts: today + DAY }, 1, 'today it is still outside');
  check({ day: today + DAY }, 0, 'computed by a clock that runs ahead');
});

test('after a time with a Worker before 07.3 only a consent that nothing has touched since stays', () => {
  const again = readFileSync(new URL('../worker/rollback/before_0703_again.sql', import.meta.url), 'utf8');
  const d = before();
  d.exec(forward);
  const BACK = 1000;
  // stats, when they were changed, name, when the profile was changed, whether the consent stays
  const people = {
    untouched: ['friends', 999, 'Ann', 999, true], closed: ['private', 999, 'Bob', 999, false], nameless: ['friends', 999, null, 999, false],
    reopened: ['friends', 1000, 'Cid', 999, false], renamed: ['friends', 999, 'Dan', 1001, false], both: ['private', 1000, null, 1000, false],
  };
  for (const [id, [stats, statsAt, name, nameAt]] of Object.entries(people)) {
    user(d, id);
    d.prepare("UPDATE user_privacy SET level = ?, updated_at = ? WHERE user_id = ? AND category = 'stats'").run(stats, statsAt, id);
    d.prepare("UPDATE user_privacy SET level = 'public', updated_at = 900 WHERE user_id = ? AND category = 'leaderboard'").run(id);
    d.prepare('UPDATE user_profiles SET display_name = ?, updated_at = ? WHERE user_id = ?').run(name, nameAt, id);
  }
  user(d, 'outsider');
  const others = () => JSON.stringify([rows(d, "SELECT * FROM user_privacy WHERE category <> 'leaderboard' OR user_id = 'outsider'"), rows(d, 'SELECT * FROM user_profiles')]);
  const kept = others();
  const consent = () => JSON.stringify(rows(d, "SELECT * FROM user_privacy WHERE category = 'leaderboard'"));
  const start = consent();
  assert.throws(() => d.exec(again), /ROLLED_BACK_AT/, 'the time must be filled in');
  assert.equal(consent(), start);
  const sql = again.replace(/^--.*$/gm, '').replaceAll('ROLLED_BACK_AT', String(BACK));
  d.exec(sql);
  assert.deepEqual(Object.keys(people).map((id) => [id, levels(d, id).leaderboard === 'public']), Object.entries(people).map(([id, p]) => [id, p[4]]));
  assert.equal(others(), kept);
  const after = consent();
  d.exec(sql);
  assert.equal(consent(), after, 'a repeat changes nothing');
  integrity(d);
});
