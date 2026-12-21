// POST /battle and matching mod battles with API records, on a real SQLite
// database with the Worker's own schema and SQL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeD1 } from './d1-sqlite.mjs';
import { readFileSync } from 'node:fs';
import { handleRequest } from '../worker/src/api.js';
import { poll } from '../worker/src/poll.js';
import { LIMIT_HOUR, MAX_AGE, UNMATCHED_AFTER, matchPending } from '../worker/src/mod.js';

const ACC = 594820217;
const OTHER = 1002;
// Battles must be recent (MAX_AGE), so the test clock is the real one.
const T0 = Math.floor(Date.now() / 1000) - 3600;
const ADMIN = 'admin-secret';

// --- a tiny Wargaming API ---------------------------------------------------------

function wgState() {
  const z = () => ({ battles: 0, wins: 0, losses: 0, damage_dealt: 0, spotted: 0, frags: 0, dropped_capture_points: 0, survived_battles: 0, xp: 0 });
  const accounts = {
    [ACC]: { nickname: 'Me', battles: 100, last: T0 - 1000, tanks: { 7281: { ...z(), battles: 100, wins: 50, losses: 50 } } },
    [OTHER]: { nickname: 'Friend', battles: 10, last: T0 - 1000, tanks: { 1: { ...z(), battles: 10 } } },
  };
  return {
    accounts,
    play(acc, tank, x, end) {
      const a = accounts[acc];
      const t = (a.tanks[tank] ||= z());
      a.battles++;
      a.last = end + 46;
      t.battles++;
      t.wins += x.wins;
      t.losses += x.losses;
      t.damage_dealt += x.damage;
      t.spotted += x.spotted;
      t.frags += x.frags;
      t.dropped_capture_points += x.def;
      t.survived_battles += x.survived;
      t.xp += x.xp;
    },
  };
}

function installFetch(state) {
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    const ids = (u.searchParams.get('account_id') || '').split(',').filter(Boolean);
    let data = {};
    if (u.pathname.endsWith('/account/info/')) {
      for (const id of ids) {
        const a = state.accounts[id];
        data[id] = { nickname: a.nickname, last_battle_time: a.last, updated_at: a.last, statistics: { random: { battles: a.battles } } };
      }
    } else if (u.pathname.endsWith('/tanks/stats/')) {
      for (const id of ids) data[id] = Object.entries(state.accounts[id].tanks).map(([tank_id, r]) => ({ tank_id: Number(tank_id), random: r }));
    } else data = null;
    return new Response(JSON.stringify({ status: 'ok', data }), { headers: { 'Content-Type': 'application/json' } });
  };
}

// --- helpers -------------------------------------------------------------------------

async function setup() {
  const DB = makeD1();
  if (process.env.TEST_USER_CORE === '1') {
    DB.raw.exec(readFileSync(new URL('../worker/migrations/0001_user_core.sql', import.meta.url), 'utf8'));
  }
  const env = { DB, ADMIN_TOKEN: ADMIN, WG_APP_ID: 'x', WG_BASE: 'http://wg.test/wot' };
  const state = wgState();
  installFetch(state);
  for (const [id, a] of Object.entries(state.accounts)) {
    DB.raw.prepare('INSERT INTO players (account_id, nickname, active, added_at) VALUES (?,?,1,?)').run(Number(id), a.nickname, T0 - 5000);
  }
  await poll(env, T0 - 900); // baseline
  return { env, DB, state };
}

async function call(env, method, path, { body, headers = {} } = {}) {
  const h = { ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const req = new Request(`http://w.test${path}`, { method, headers: h, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
  const res = await handleRequest(req, env, {}, { poll: () => poll(env) });
  return { status: res.status, body: await res.json() };
}


let arenaSeq = 2_347_748_951_083_979_000n;
function battle(stats, { tank = 7281, end = T0, bonus = 1, acc = ACC } = {}) {
  arenaSeq += 1n;
  const s = { wins: 0, losses: 1, damage: 0, spotted: 0, frags: 0, def: 0, survived: 0, xp: 0, ...stats };
  return {
    schema: 1,
    mod: '0.2.0',
    key: { arena_unique_id: String(arenaSeq), account_id: acc },
    summary: { tank_id: tank, ts: end, bonus_type: bonus, ...s },
    detail: Buffer.from('compressed detail').toString('base64'),
    stats: s,
  };
}

const send = (env, b) => call(env, 'POST', '/battle', { body: { ...b, stats: undefined } });

function rows(DB, sql, ...p) {
  return DB.raw.prepare(sql).all(...p).map((r) => ({ ...r }));
}
const records = (DB) => rows(DB, 'SELECT source, status, battles, damage, xp, wins, survived FROM records WHERE account_id=? ORDER BY ts, id', ACC);
const counters = (DB) => ({ ...DB.raw.prepare('SELECT rec_battles, rec_single, rec_records FROM players WHERE account_id=?').get(ACC) });

// --- tests -------------------------------------------------------------------------------

test('mod first: the API record is replaced by the exact mod battle', async () => {
  const { env, DB, state } = await setup();
  const b = battle({ wins: 1, losses: 0, damage: 3183, spotted: 1, frags: 3, xp: 1413 }, { end: T0 });
  const r = await send(env, b);
  assert.equal(r.status, 200);
  assert.deepEqual([r.body.duplicate, r.body.recorded], [false, true]);
  assert.deepEqual(records(DB).map((x) => x.status), ['pending']);

  state.play(ACC, 7281, b.stats, T0);
  await poll(env, T0 + 60);
  assert.deepEqual(records(DB), [{ source: 'mod', status: 'final', battles: 1, damage: 3183, xp: 1413, wins: 1, survived: 0 }]);
  assert.deepEqual(counters(DB), { rec_battles: 1, rec_single: 1, rec_records: 1 });
  const p = DB.raw.prepare('SELECT mod_last_seen FROM players WHERE account_id=?').get(ACC);
  assert.ok(p.mod_last_seen > 0);
});

test('API first: the POST itself does the matching', async () => {
  const { env, DB, state } = await setup();
  const b = battle({ damage: 3951, xp: 530 }, { tank: 41745 });
  state.play(ACC, 41745, b.stats, T0);
  await poll(env, T0 + 60);
  assert.deepEqual(records(DB).map((x) => x.source), ['api']);
  await send(env, b);
  assert.deepEqual(records(DB).map((x) => [x.source, x.status, x.damage]), [['mod', 'final', 3951]]);
  assert.deepEqual(counters(DB), { rec_battles: 1, rec_single: 1, rec_records: 1 });
});

test('resending the same battle is harmless', async () => {
  const { env, DB, state } = await setup();
  const b = battle({ damage: 1000, xp: 500 });
  state.play(ACC, 7281, b.stats, T0);
  await send(env, b);
  await poll(env, T0 + 60);
  const again = await send(env, b);
  assert.equal(again.status, 200);
  assert.equal(again.body.duplicate, true);
  assert.equal(records(DB).length, 1);
  assert.equal(rows(DB, 'SELECT COUNT(*) AS n FROM mod_battles')[0].n, 1);
  assert.deepEqual(counters(DB), { rec_battles: 1, rec_single: 1, rec_records: 1 });
});

test('three battles the API lumped together are split into exact battles', async () => {
  const { env, DB, state } = await setup();
  // The real case from 2026-12-20: three Dravec battles, one API record.
  const bs = [
    battle({ wins: 1, losses: 0, damage: 1909, spotted: 1, frags: 2, survived: 1, xp: 1341 }, { end: T0 }),
    battle({ wins: 1, losses: 0, damage: 4166, spotted: 4, frags: 1, survived: 1, xp: 1509 }, { end: T0 + 323 }),
    battle({ damage: 1745, spotted: 1, xp: 645 }, { end: T0 + 735 }),
  ];
  for (const b of bs) state.play(ACC, 7281, b.stats, b.summary.ts);
  await poll(env, T0 + 800);
  assert.deepEqual(records(DB).map((x) => [x.source, x.battles, x.damage]), [['api', 3, 7820]]);
  assert.deepEqual(counters(DB), { rec_battles: 3, rec_single: 0, rec_records: 1 });

  await send(env, bs[1]);
  assert.deepEqual(
    records(DB).map((x) => [x.source, x.status, x.battles, x.damage]),
    [['mod', 'final', 1, 4166], ['api', 'final', 2, 3654]],
  );
  for (const b of [bs[0], bs[2]]) await send(env, b);
  assert.deepEqual(records(DB).map((x) => [x.source, x.status, x.battles, x.damage]), [
    ['mod', 'final', 1, 1909],
    ['mod', 'final', 1, 4166],
    ['mod', 'final', 1, 1745],
  ]);
  assert.deepEqual(counters(DB), { rec_battles: 3, rec_single: 3, rec_records: 3 });
});

test('a POST between the poller reading and writing is matched by the poll that follows', async () => {
  const { env, DB, state } = await setup();
  const b = battle({ damage: 2500, xp: 900 });
  state.play(ACC, 7281, b.stats, T0);
  // The POST's own matching runs before the API record exists...
  await send(env, b);
  assert.deepEqual(records(DB).map((x) => x.status), ['pending']);
  // ...and the poll writes the API record, then matches.
  await poll(env, T0 + 60);
  assert.deepEqual(records(DB).map((x) => [x.source, x.status]), [['mod', 'final']]);
});

test('stats that do not match leave the mod battle out of the stats', async () => {
  const { env, DB, state } = await setup();
  const b = battle({ damage: 2000, xp: 700 });
  state.play(ACC, 7281, { ...b.stats, damage: 1999 }, T0); // the API shows something else
  await send(env, b);
  await poll(env, T0 + 60);
  assert.deepEqual(records(DB).map((x) => [x.source, x.status]), [['mod', 'pending'], ['api', 'final']]);
  await matchPending(env, Math.floor(Date.now() / 1000) + UNMATCHED_AFTER + 120);
  assert.deepEqual(records(DB).map((x) => [x.source, x.status]), [['mod', 'unmatched'], ['api', 'final']]);
  assert.equal(rows(DB, "SELECT COUNT(*) AS n FROM events WHERE kind='mod_unmatched'")[0].n, 1);
  assert.deepEqual(counters(DB), { rec_battles: 1, rec_single: 1, rec_records: 1 });
});

test('a non-random battle is stored but never touches records', async () => {
  const { env, DB } = await setup();
  const r = await send(env, battle({ damage: 500 }, { bonus: 2 }));
  assert.equal(r.status, 200);
  assert.equal(r.body.recorded, false);
  assert.equal(records(DB).length, 0);
  const mb = rows(DB, 'SELECT bonus_type, length(detail) AS n FROM mod_battles');
  assert.deepEqual(mb, [{ bonus_type: 2, n: 17 }]);
});

test('no tokens: only tracked players, recent battles, sane bodies, limited rate', async () => {
  const { env, DB } = await setup();
  // A player the site does not track, or no longer tracks.
  assert.equal((await send(env, battle({}, { acc: 777 }))).status, 403);
  DB.raw.prepare('UPDATE players SET active=0 WHERE account_id=?').run(OTHER);
  assert.equal((await send(env, battle({}, { acc: OTHER }))).status, 403);
  // Bad bodies.
  assert.equal((await call(env, 'POST', '/battle', { body: '{not json' })).status, 400);
  const bad = battle({});
  bad.summary.wins = 1; // wins and losses both 1
  assert.equal((await send(env, bad)).status, 400);
  assert.equal((await send(env, battle({}, { end: Math.floor(Date.now() / 1000) - MAX_AGE - 60 }))).status, 400);
  assert.equal((await send(env, battle({}, { end: Math.floor(Date.now() / 1000) + 3600 }))).status, 400);
  const big = battle({});
  big.detail = 'A'.repeat(300_000);
  assert.equal((await send(env, big)).status, 413);
  assert.equal((await call(env, 'POST', '/battle', { body: 'x'.repeat(300_001) })).status, 413);
  assert.equal(rows(DB, 'SELECT COUNT(*) AS n FROM mod_battles')[0].n, 0);
  // Rate: LIMIT_HOUR new battles an hour, then 429 (the mod keeps it and retries later).
  for (let i = 0; i < LIMIT_HOUR; i++) assert.equal((await send(env, battle({}, { bonus: 2 }))).status, 200);
  assert.equal((await send(env, battle({}, { bonus: 2 }))).status, 429);
  // Old admin route for tokens is gone.
  assert.equal((await call(env, 'POST', `/api/admin/players/${ACC}/mod-token`, { headers: { Authorization: `Bearer ${ADMIN}` } })).status, 404);
});

test('an unverified battle shows in the history at once, but no stats count it', async () => {
  const { env, DB, state } = await setup();
  const b1 = battle({ wins: 1, losses: 0, damage: 3000, xp: 1000 });
  const b2 = battle({ damage: 1000, xp: 400 }, { end: T0 + 400 });
  state.play(ACC, 7281, b1.stats, T0);
  await poll(env, T0 + 60);
  await send(env, b1); // matched
  await send(env, b2); // the API has not seen it yet
  const hist = async () => (await call(env, 'GET', `/api/records?account_id=${ACC}`)).body.records.map((x) => [x.source, x.status, x.damage]);
  assert.deepEqual(await hist(), [['mod', 'pending', 1000], ['mod', 'final', 3000]]);
  const agg = await call(env, 'GET', `/api/aggregate?account_id=${ACC}&n=100`);
  assert.equal(agg.body.players[0].battles, 1);
  assert.equal(agg.body.players[0].tanks[0].damage, 3000);
  // The site learns about it from /api/players.
  const pl = async () => (await call(env, 'GET', '/api/players')).body.players.find((x) => x.account_id === ACC);
  assert.equal((await pl()).unverified, 1);
  // The API catches up: the same row turns final, and it is there once.
  state.play(ACC, 7281, b2.stats, T0 + 400);
  await poll(env, T0 + 500);
  assert.deepEqual(await hist(), [['mod', 'final', 1000], ['mod', 'final', 3000]]);
  assert.equal((await pl()).unverified, 0);
  assert.equal((await call(env, 'GET', `/api/aggregate?account_id=${ACC}&n=100`)).body.players[0].battles, 2);
});

test('a battle the API shows differently is never in the history twice', async () => {
  const { env, DB, state } = await setup();
  const b = battle({ damage: 2000, xp: 700 });
  await send(env, b);
  const hist = async () => (await call(env, 'GET', `/api/records?account_id=${ACC}`)).body.records.map((x) => [x.source, x.status]);
  assert.deepEqual(await hist(), [['mod', 'pending']]);
  state.play(ACC, 7281, { ...b.stats, damage: 1999 }, T0);
  await poll(env, T0 + 60);
  // The mod battle stays pending in the table, but the history shows only the API record.
  assert.deepEqual(records(DB).map((x) => [x.source, x.status]), [['mod', 'pending'], ['api', 'final']]);
  assert.deepEqual(await hist(), [['api', 'final']]);
});

test('a player the poller has not seen play yet still gets unverified battles shown', async () => {
  const { env, DB } = await setup();
  DB.raw.prepare('UPDATE players SET last_battle_time = NULL WHERE account_id=?').run(ACC);
  await send(env, battle({ damage: 900 }));
  const r = await call(env, 'GET', `/api/records?account_id=${ACC}`);
  assert.deepEqual(r.body.records.map((x) => [x.status, x.damage]), [['pending', 900]]);
});

test('the site can read back the full results of a mod battle, and only those', async () => {
  const { env, state } = await setup();
  const { deflateSync } = await import('node:zlib');
  const full = { normalized: { battle: { map: { display: 'Малинівка' } }, me: { damage_dealt: 3187 } }, raw: { personal: {} } };
  const b = battle({ damage: 3187, xp: 501 });
  b.detail = deflateSync(Buffer.from(JSON.stringify(full))).toString('base64'); // what the mod sends: zlib, as Python's zlib.compress
  state.play(ACC, 7281, b.stats, T0);
  await poll(env, T0 + 60);
  await send(env, b);
  const other = battle({ damage: 10, xp: 5 }, { end: T0 + 900 }); // API-only battle: never sent by the mod
  state.play(ACC, 7281, other.stats, T0 + 900);
  await poll(env, T0 + 960);

  const recs = (await call(env, 'GET', `/api/records?account_id=${ACC}`)).body.records;
  assert.deepEqual(recs.map((r) => [r.source, r.arena_unique_id]), [['api', null], ['mod', b.key.arena_unique_id]]);

  const get = (q) => handleRequest(new Request(`http://w.test/api/battle?${q}`), env, {}, { poll: () => poll(env) });
  const res = await get(`account_id=${ACC}&arena=${b.key.arena_unique_id}`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('Cache-Control'), /immutable/);
  // The browser inflates it with DecompressionStream('deflate').
  const text = await new Response(new Blob([await res.arrayBuffer()]).stream().pipeThrough(new DecompressionStream('deflate'))).text();
  assert.deepEqual(JSON.parse(text), full);

  assert.equal((await get(`account_id=${OTHER}&arena=${b.key.arena_unique_id}`)).status, 404);
  assert.equal((await get(`account_id=${ACC}&arena=123`)).status, 404);
  assert.equal((await get(`account_id=${ACC}&arena=1;drop`)).status, 400);
  assert.equal((await get(`arena=${b.key.arena_unique_id}`)).status, 400);
});
