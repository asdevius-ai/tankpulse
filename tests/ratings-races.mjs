// Optional integration suite: what may happen between the read and the write of refreshRatings().
// Usage: node tests/ratings-races.mjs <path-to-miniflare>. Battles come from the real poll and the
// real POST /battle, games leave through the real route; only the WG API is a local double.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { poll } from '../worker/src/poll.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';
import { EDITION, dayOf, isCurrent, refreshRatings } from '../worker/src/ratings.js';
import { summarize } from '../docs/js/wn8.js';

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const expected = JSON.parse(readFileSync(new URL('../docs/data/expected.json', import.meta.url)));
const origin = 'https://app.test';
const DAY = 86400;
const print = console.log;
console.log = () => {}; // the poll reports every run
const live = () => Math.floor(Date.now() / 1000);
const STORED = ['battles', 'wins', 'damage', 'spotted', 'frags', 'def', 'survived', 'xp', 'wn8'];

try {
  const DB = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  await DB.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all().map(({ sql }) => DB.prepare(sql)));
  schema.close();
  const env = { DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40) };

  // --- the world: WG accounts, people, battles --------------------------------------------
  const wg = {};
  globalThis.fetch = async (input) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    assert.equal(url.origin, 'https://wg.test');
    const data = {};
    for (const id of url.searchParams.get('account_id').split(',')) {
      data[id] = url.pathname.endsWith('/account/info/')
        ? { nickname: 'P' + id, last_battle_time: wg[id].last, updated_at: wg[id].last, statistics: { random: { battles: wg[id].random.battles } } }
        : [{ tank_id: 1, random: { ...wg[id].random } }];
    }
    return Response.json({ status: 'ok', data });
  };
  const polls = (id, now = live()) => poll({ ...env, WG_APP_ID: 'wgid', WG_BASE: 'https://wg.test/wot', POLL_ACCOUNTS: String(id) }, now)
    .then((s) => { assert.deepEqual(s.stats.errors, []); return s; });
  // `damages`: battles since the last poll, so several of them become one record.
  function play(id, ...damages) {
    const a = wg[id];
    for (const damage of damages) {
      a.random.battles++;
      a.random.wins++;
      a.random.damage_dealt += damage;
      a.random.xp += 500;
    }
    a.last = ++a.clock;
  }
  let ip = 0;
  async function call(who, method, path, body) {
    const headers = { Cookie: who.cookie, 'CF-Connecting-IP': `203.0.113.${1 + (ip++ % 250)}` };
    if (body) Object.assign(headers, { Origin: origin, 'X-CSRF-Token': who.csrf, 'Content-Type': 'application/json' });
    const res = await worker.fetch(new Request(origin + path, { method, headers, body: body && JSON.stringify(body) }), env, {});
    return { status: res.status, json: await res.json() };
  }
  const link = (who, id) => DB.batch(userStore(env).linkGame(who.userId, { provider: 'wg', region: 'eu', accountId: id, nickname: 'P' + id }));
  const unlink = async (who, id) => assert.equal((await call(who, 'POST', '/api/auth/games/unlink', { region: 'eu', account_id: id })).status, 200);
  async function person(name) {
    const reg = userStore(env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name });
    await DB.batch(reg.statements);
    const who = { userId: reg.userId, cookie: (await issueSession(env, reg.userId)).split(';')[0] };
    who.csrf = (await call(who, 'GET', '/api/auth/session')).json.csrf;
    return who;
  }
  let nextId = 5000;
  // A person with a game, its baseline and a key, and one recorded battle of 10 damage.
  async function player() {
    const id = ++nextId;
    wg[id] = { last: 1, clock: live(), random: { battles: 10, wins: 0, losses: 0, damage_dealt: 0, spotted: 0, frags: 0, dropped_capture_points: 0, survived_battles: 0, xp: 0 } };
    const who = await person('player-' + id);
    await link(who, id);
    await polls(id, live() - 100);
    who.token = (await call(who, 'POST', '/api/auth/games/tokens/create', { region: 'eu', account_id: id })).json.token;
    play(id, 10);
    await polls(id);
    return { id, who };
  }
  let arena = 0;
  async function sendBattle({ id, who }, damage) {
    const res = await worker.fetch(new Request(origin + '/battle', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + who.token },
      body: JSON.stringify({ schema: 1, mod: '0.4.0', key: { arena_unique_id: String(++arena), account_id: id },
        summary: { tank_id: 1, ts: wg[id].clock + 1, bonus_type: 1, wins: 1, losses: 0, damage, spotted: 0, frags: 0, def: 0, survived: 0, xp: 500 } }) }), env, {});
    assert.deepEqual([res.status, (await res.json()).recorded], [200, true]);
    return DB.prepare('SELECT status FROM records WHERE arena_unique_id = ?').bind(String(arena)).first('status');
  }

  // --- ratings ----------------------------------------------------------------------------
  const gameOf = (id) => DB.prepare('SELECT id, account_id, user_id FROM game_accounts WHERE account_id = ?').bind(id).first();
  const rowOf = (id) => DB.prepare('SELECT * FROM game_ratings WHERE account_id = ?').bind(id).first();
  const current = (id, time) => DB.prepare(`SELECT ${isCurrent('r', 1, 2)} AS ok FROM game_ratings r WHERE r.account_id = ?3`)
    .bind(dayOf(time), EDITION, id).first('ok');
  // One refresh with something happening after its first transaction, before the write.
  async function interrupted(game, time, between) {
    let batches = 0;
    const batch = async (list) => {
      const result = await DB.batch(list);
      if (++batches === 1) await between();
      return result;
    };
    const written = await refreshRatings({ ...env, DB: { prepare: (sql) => DB.prepare(sql), batch } }, null, [game], time);
    assert.equal(batches, 2);
    return written;
  }
  const refresh = async (id, time) => refreshRatings(env, null, [await gameOf(id)], time);
  // The row holds what the owner reads in his own statistics, and `damage` in all.
  async function right({ id, who }, time, damage) {
    const row = await rowOf(id);
    const to = dayOf(time) + DAY;
    for (const [w, query] of [['d7', `from=${to - 7 * DAY}&to=${to}`], ['d30', `from=${to - 30 * DAY}&to=${to}`], ['b100', 'n=100']]) {
      const { status, json } = await call(who, 'GET', `/api/me/stats?game=${id}&${query}`);
      assert.equal(status, 200);
      const own = summarize(json.tanks, expected.data);
      for (const c of STORED) assert.ok(row[`${w}_${c}`] === own[c] || Math.abs(row[`${w}_${c}`] - own[c]) <= 1e-6, `${w}_${c}: ${row[`${w}_${c}`]} and ${own[c]}`);
    }
    if (damage !== undefined) assert.equal(row.b100_damage, damage);
  }

  // --- a battle between the read and the write ------------------------------------------------
  // prepare() runs before the refresh, land() inside it. The number is the damage in all afterwards.
  const events = {
    'new battle from the poll': { async land(p) { play(p.id, 1000); await polls(p.id); }, damage: 1010 },
    'POST /battle replaces a single record': {
      async prepare(p) { play(p.id, 1000); await polls(p.id); },
      async land(p) { assert.equal(await sendBattle(p, 1000), 'final'); }, damage: 1010 },
    'POST /battle splits a record of three': {
      async prepare(p) { play(p.id, 1000, 1500, 2000); await polls(p.id); },
      async land(p) { assert.equal(await sendBattle(p, 1500), 'final'); }, damage: 4510 },
    'the poll matches a waiting battle': {
      async prepare(p) { assert.equal(await sendBattle(p, 1000), 'pending'); },
      async land(p) { play(p.id, 1000); await polls(p.id);
        assert.equal(await DB.prepare("SELECT count(*) n FROM records WHERE account_id=? AND status='pending'").bind(p.id).first('n'), 0); }, damage: 1010 },
  };
  for (const [name, { prepare, land, damage }] of Object.entries(events)) {
    for (const start of ['no row', 'fresh', 'stale']) {
      const label = `${name}, ${start}`;
      const p = await player();
      const time = live();
      if (start === 'stale') await refresh(p.id, time);
      await prepare?.(p);
      if (start === 'fresh') await refresh(p.id, time);
      if (start === 'stale' && await current(p.id, time)) { play(p.id, 0); await polls(p.id); }
      const before = await rowOf(p.id);
      assert.deepEqual(before && before.stale, { 'no row': null, fresh: 0, stale: 1 }[start], label);
      const recorded = () => DB.prepare('SELECT rec_records n FROM players WHERE account_id=?').bind(p.id).first('n');
      const records = await recorded();
      assert.equal(await interrupted(await gameOf(p.id), time, () => land(p)), 0, label);
      if (name.includes('single')) assert.equal(await recorded(), records, 'the number of records does not show this change');
      const row = await rowOf(p.id);
      assert.equal(row.stale, 1, label);
      assert.equal(await current(p.id, time), 0, label);
      if (before) assert.deepEqual({ ...row, stale: before.stale, rev: before.rev }, before, 'the numbers of before stay');
      else assert.equal(row.edition, '');
      assert.equal(await refresh(p.id, time), 1, label);
      assert.equal(await current(p.id, time), 1, label);
      await right(p, time, damage);
    }
  }
  print(`Passed: ${Object.keys(events).length} kinds of battles against a refresh without a row, with a fresh and with a stale one`);

  // --- the game leaves ----------------------------------------------------------------------------
  for (const start of ['no row', 'fresh']) {
    const p = await player();
    const time = live();
    if (start === 'fresh') await refresh(p.id, time);
    assert.equal(await interrupted(await gameOf(p.id), time, () => unlink(p.who, p.id)), 0);
    assert.equal(await rowOf(p.id), null);
  }
  {
    // The old owner's sums arrive after the new owner's row was computed. Both have revision 1, so
    // only the id of the link keeps them apart.
    const p = await player();
    const next = await person('next-owner');
    const time = live();
    const game = await gameOf(p.id);
    let theirs;
    assert.equal(await interrupted(game, time, async () => {
      assert.equal((await rowOf(p.id)).rev, 1);
      await unlink(p.who, p.id);
      await link(next, p.id);
      assert.equal(await refresh(p.id, time), 1);
      theirs = await rowOf(p.id);
    }), 0);
    assert.equal(theirs.rev, 1);
    assert.notEqual(theirs.game_id, game.id);
    assert.deepEqual(await rowOf(p.id), theirs);
    await right({ id: p.id, who: next }, time, 0);
    // A list made before the change of the owner finds nothing either.
    assert.equal(await refreshRatings(env, null, [game], time), 0);
    assert.deepEqual(await rowOf(p.id), theirs);

    // Back to the first owner in the middle of a refresh for the second.
    assert.equal(await interrupted(await gameOf(p.id), time, async () => { await unlink(next, p.id); await link(p.who, p.id); }), 0);
    assert.equal(await rowOf(p.id), null);
    assert.equal(await refresh(p.id, time), 1);
    await right(p, time, 10);
  }
  print('Passed: unlink, link by another person and back during a refresh');

  // --- two refreshes --------------------------------------------------------------------------------
  {
    const p = await player();
    const time = live();
    const game = await gameOf(p.id);
    const both = await Promise.all([refreshRatings(env, null, [game], time), refreshRatings(env, null, [game], time)]);
    assert.deepEqual(both, [1, 1]);
    await right(p, time, 10);

    // The first one read before a battle, the second one after it and wrote first.
    let second;
    assert.equal(await interrupted(game, time, async () => {
      play(p.id, 1000);
      await polls(p.id);
      assert.equal(await refresh(p.id, time), 1);
      second = await rowOf(p.id);
    }), 0);
    assert.deepEqual(await rowOf(p.id), second);
    assert.equal(await current(p.id, time), 1);
    await right(p, time, 1010);

    // The first one began before midnight a week later and writes after a refresh of the new day.
    const oldest = await DB.prepare('SELECT min(ts) ts FROM records WHERE account_id = ?').bind(p.id).first('ts');
    const eve = dayOf(oldest) + 7 * DAY - 5;
    assert.equal(await interrupted(game, eve, async () => assert.equal(await refreshRatings(env, null, [game], eve + 10), 1)), 1);
    assert.equal(await current(p.id, eve), 1);
    assert.equal(await current(p.id, eve + 10), 0, 'yesterday\'s windows are not taken for today\'s');
    await right(p, eve, 1010);
  }
  print('Passed: two refreshes at once, with a battle between them and over midnight');

  // --- everything at once ----------------------------------------------------------------------------
  let fresh = 0;
  let p, damage;
  for (let round = 0; round < 25; round++) {
    // One person may read 120 times a minute, and a round takes up to six reads.
    if (round % 10 === 0) { p = await player(); damage = 10; }
    const time = live();
    const game = await gameOf(p.id);
    play(p.id, 100 + round);
    damage += 100 + round;
    const soon = (ms, work) => new Promise((done) => setTimeout(done, ms)).then(work);
    // From round to round the refreshes start later: at first all before the battles, at the end after them.
    // On a slow computer none of them may win, so in every fifth round one more waits for both battles.
    const battles = [polls(p.id), soon(round, () => sendBattle(p, 100 + round))];
    await Promise.all([...battles, ...(round % 5 === 4 ? [Promise.all(battles).then(() => refreshRatings(env, null, [game], time))] : []),
      ...[4, 9, 16].map((step) => soon(round * step, () => refreshRatings(env, null, [game], time)))]);
    if (await current(p.id, time)) { fresh++; await right(p, time, damage); }
    await refresh(p.id, time);
    await right(p, time, damage);
  }
  assert.deepEqual((await DB.prepare('PRAGMA foreign_key_check').all()).results, []);
  assert.ok(fresh >= 5, 'the check of current rows hardly ran');
  print(`Passed: 25 rounds of poll, POST /battle and three refreshes at once; a row called current was always right (${fresh} rounds)`);
} finally {
  await mf.dispose();
}
