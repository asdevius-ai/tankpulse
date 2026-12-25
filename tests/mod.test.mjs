// POST /battle and matching mod battles with API records, on a real SQLite
// database with the Worker's own schema and SQL.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { makeD1 } from './d1-sqlite.mjs';
import { handleRequest } from '../worker/src/api.js';
import { poll } from '../worker/src/poll.js';
import { CHECKED_UP_TO, detailError } from '../worker/src/detail.js';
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


// What the mod sends as detail: zlib JSON {normalized, raw}, here only the parts the server reads.
const zip = (v) => deflateSync(Buffer.from(typeof v === 'string' ? v : JSON.stringify(v))).toString('base64');
const normalizedOf = (key, s) => ({
  key,
  battle: { start_time: s.ts - 300, duration: 300, bonus_type: s.bonus_type, result: s.wins ? 'win' : s.losses ? 'loss' : 'draw', team: 1 },
  tank: { tank_id: s.tank_id },
  me: { damage_dealt: s.damage, spotted: s.spotted, frags: s.frags, dropped_capture_points: s.def, survived: s.survived === 1 },
  economy: { xp_subtotal: s.xp },
  players: [{ vehicle_id: 1, account_id: key.account_id, name: 'Me' }],
  targets: [],
  timeline: { meta: {}, events: [], tracks: {} },
});

let arenaSeq = 2_347_748_951_083_979_000n;
function battle(stats, { tank = 7281, end = T0, bonus = 1, acc = ACC } = {}) {
  arenaSeq += 1n;
  const s = { wins: 0, losses: 1, damage: 0, spotted: 0, frags: 0, def: 0, survived: 0, xp: 0, ...stats };
  const key = { arena_unique_id: String(arenaSeq), account_id: acc };
  const summary = { tank_id: tank, ts: end, bonus_type: bonus, ...s };
  return { schema: 1, mod: '0.2.0', key, summary, detail: zip({ normalized: normalizedOf(key, summary), raw: {} }), stats: s };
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

test('a battle the site already has costs no write, even when the hourly limit is reached', async () => {
  const { env, DB } = await setup();
  const b = battle({ damage: 1000, xp: 500 });
  assert.equal((await send(env, b)).status, 200);
  const written = () => DB.raw.prepare('SELECT total_changes() AS n').get().n;
  const before = written();
  for (let i = 0; i < 5; i++) {
    const again = await send(env, b);
    assert.deepEqual([again.status, again.body], [200, { ok: true, duplicate: true, arena_unique_id: b.key.arena_unique_id, recorded: true }]);
  }
  assert.equal(written(), before);
  // Once an hour a repeat still counts as a sign of life.
  DB.raw.exec('UPDATE players SET mod_last_seen = 5');
  await send(env, b);
  assert.ok(DB.raw.prepare('SELECT mod_last_seen AS s FROM players WHERE account_id=?').get(ACC).s > 5);
  // The same battle of another tracked player is a new row.
  assert.equal((await send(env, { ...b, detail: null, key: { ...b.key, account_id: OTHER } })).body.duplicate, false);
  for (let i = 1; i < LIMIT_HOUR; i++) await send(env, battle({}, { bonus: 2 }));
  assert.equal((await send(env, battle({}))).status, 429);
  assert.deepEqual([(await send(env, b)).status, (await send(env, b)).body.duplicate], [200, true]);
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
  const b = battle({ damage: 500 }, { bonus: 2 });
  const r = await send(env, b);
  assert.equal(r.status, 200);
  assert.equal(r.body.recorded, false);
  assert.equal(records(DB).length, 0);
  const mb = rows(DB, 'SELECT bonus_type, length(detail) AS n FROM mod_battles');
  assert.deepEqual(mb, [{ bonus_type: 2, n: Buffer.from(b.detail, 'base64').length }]);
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
  const b = battle({ damage: 3187, xp: 501 });
  const full = { normalized: normalizedOf(b.key, b.summary), raw: { personal: {} } };
  full.normalized.battle.map = { display: 'Малинівка' };
  b.detail = zip(full); // what the mod sends: zlib, as Python's zlib.compress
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

// --- what the server refuses -----------------------------------------------------------------

test('numbers no battle can have are refused, high but possible ones are not', async () => {
  const { env, DB } = await setup();
  const refused = [
    [{ damage: 999_999_999_999 }], [{ damage: 100_001 }], [{ frags: 61 }], [{ spotted: 61 }], [{ def: 10_001 }], [{ xp: 100_001 }],
    [{}, { tank: 123_456_789 }], [{}, { tank: 7282 }], [{}, { tank: 2 ** 24 + 1 }],
    [{ damage: 100_000_001 }, { bonus: 2 }], [{ xp: 10_000_001 }, { bonus: 2 }], [{}, { bonus: 100_001 }], [{}, { bonus: 2, tank: 5 }],
    [{ damage: 1.5 }], [{ damage: -1 }], [{ damage: '5' }], [{ damage: null }], [{ damage: [5] }],
  ];
  for (const [stats, opts] of refused) assert.equal((await send(env, battle(stats, opts))).status, 400, JSON.stringify([stats, opts]));
  assert.equal(rows(DB, 'SELECT COUNT(*) AS n FROM mod_battles')[0].n, 0);
  assert.equal(records(DB).length, 0);
  const accepted = [
    [{ damage: 45_000, frags: 15, spotted: 15, def: 500, xp: 15_000 }],
    [{}, { tank: 2 ** 20 + 1 }], // a vehicle no list knows yet
    [{ losses: 0 }], // a draw
    [{ damage: 3_000_000, frags: 200, spotted: 90 }, { bonus: 40 }], // an event mode
    [{}, { tank: 0 }], // no vehicle of the player in the results
    [{ damage: 0 }],
  ];
  for (const [stats, opts] of accepted) assert.equal((await send(env, battle(stats, opts))).status, 200, JSON.stringify([stats, opts]));
  // Without details, as the API always allowed.
  assert.equal((await send(env, { ...battle({ damage: 7 }), detail: undefined })).status, 200);
});

test('details that are not this battle are refused', async () => {
  const { env, DB } = await setup();
  const status = async (change, stats = { damage: 1000 }) => {
    const b = battle(stats);
    const n = normalizedOf(b.key, b.summary);
    b.detail = change(n, b) ?? zip({ normalized: n, raw: {} });
    return (await send(env, b)).status;
  };
  const refused = {
    'not zlib': () => Buffer.from('plain text').toString('base64'),
    empty: () => '',
    'cut off': (n) => Buffer.from(zip({ normalized: n }), 'base64').subarray(0, -20).toString('base64'),
    'not JSON': () => zip('<html>'),
    'JSON of another kind': () => zip('null'),
    'no normalized part': () => zip({ raw: {} }),
    'normalized is a list': () => zip({ normalized: [] }),
    'no key': (n) => void delete n.key,
    'another arena': (n) => void (n.key = { ...n.key, arena_unique_id: '1' }),
    'another player': (n) => void (n.key = { ...n.key, account_id: OTHER }),
    'unknown result': (n) => void (n.battle.result = '<b>won</b>'),
    'tank is a list': (n) => void (n.tank = [n.tank]),
    'economy is a list': (n) => void (n.economy = [n.economy]),
    'result is a list': (n) => void (n.battle.result = ['loss']),
    'another result': (n) => void (n.battle.result = 'win'),
    'another damage': (n) => void (n.me.damage_dealt = 1001),
    'another tank': (n) => void (n.tank.tank_id = 1),
    'another time': (n) => void (n.battle.duration += 1),
    'another xp': (n) => void (n.economy = null),
    'me is a string': (n) => void (n.me = 'x'),
    'players is an object': (n) => void (n.players = {}),
    'a player is a string': (n) => void (n.players = ['x']),
    'targets is a string': (n) => void (n.targets = 'x'),
    'timeline is a list': (n) => void (n.timeline = []),
    'events is an object': (n) => void (n.timeline.events = {}),
    'tracks is a list': (n) => void (n.timeline.tracks = []),
  };
  for (const [name, change] of Object.entries(refused)) assert.equal(await status(change, { damage: 1000, xp: 10 }), 400, name);
  // The result itself, when the summary (a draw) has nothing against it.
  for (const v of ['<b>won</b>', ['draw'], 0]) assert.equal(await status((n) => void (n.battle.result = v), { losses: 0 }), 400, String(v));
  assert.equal(rows(DB, 'SELECT COUNT(*) AS n FROM mod_battles')[0].n, 0);

  // What the mod does send: no winner known, no recording, new fields and names, numbers it rounds.
  const accepted = {
    'no winner': [(n) => void (n.battle.result = null), { losses: 0 }],
    'no timeline': [(n) => void ((n.timeline = null), (n.timeline_missing = true))],
    'no economy': [(n) => void (n.economy = {})],
    'missing numbers': [(n) => void ((n.me.damage_dealt = null), delete n.me.spotted), {}],
    'new fields': [(n) => void ((n.battle.weather = { rain: [1] }), (n.players[0].tank = { class: 'hoverTank' }))],
    'a fraction': [(n) => void (n.me.damage_dealt = 1000.7)],
  };
  for (const [name, [change, stats]] of Object.entries(accepted)) assert.equal(await status(change, stats), 200, name);
});

test('every number of the summary must be the one in the details', async () => {
  const { env, DB } = await setup();
  const stats = { damage: 1000, spotted: 2, frags: 1, def: 5, xp: 700, survived: 1 };
  const other = { tank_id: 33, ts: 1, bonus_type: 2, wins: 1, losses: 0, damage: 1, spotted: 1, frags: 2, def: 1, survived: 0, xp: 1 };
  const b = battle(stats);
  assert.deepEqual(Object.keys(other).sort(), Object.keys(b.summary).sort());
  for (const [k, v] of Object.entries(other)) {
    const changed = { ...b.summary, [k]: k === 'ts' ? b.summary.ts - v : v };
    if (k === 'wins') changed.losses = 0; // both at once is refused before the details are read
    const res = await send(env, { ...b, summary: changed });
    assert.equal(res.status, 400, k);
    assert.match(res.body.error, /does not agree/, k);
  }
  assert.equal(rows(DB, 'SELECT COUNT(*) AS n FROM mod_battles')[0].n, 0);
  assert.equal((await send(env, b)).status, 200);
  // The mod reads a number written as text as a number.
  const c = battle(stats);
  const n = normalizedOf(c.key, c.summary);
  n.me.damage_dealt = String(n.me.damage_dealt);
  n.tank.tank_id = String(n.tank.tank_id);
  assert.equal((await send(env, { ...c, detail: zip({ normalized: n }) })).status, 200);
});

test('damaged base64 is refused, not an error', async () => {
  const { env } = await setup();
  for (const detail of ['A', 'AA=', '=', '==', 'AAAAA', 'AA==AA==', 'AA A']) assert.equal((await send(env, { ...battle(), detail })).status, 400, detail);
});

test('large details are stored without the check, which would cost too much CPU', async () => {
  const { env, DB } = await setup();
  const status = async (text) => (await send(env, { ...battle({ damage: 10 }), detail: zip(text) })).status;
  // Not a battle: refused as long as it is small enough to check.
  assert.equal(await status(' '.repeat(CHECKED_UP_TO)), 400);
  assert.equal(await status(' '.repeat(CHECKED_UP_TO + 1)), 200);
  // A real battle is never refused for its size, however well it compresses.
  const b = battle({ damage: 10 });
  const n = normalizedOf(b.key, b.summary);
  n.players = Array.from({ length: 5000 }, (_, i) => ({ vehicle_id: i + 1, account_id: i + 1, name: 'p' + i, damage: 0, frags: 0, spotted: 0, blocked: 0, xp: 0 }));
  assert.equal((await send(env, { ...b, detail: zip({ normalized: n, raw: {} }) })).status, 200);
  assert.equal(rows(DB, 'SELECT COUNT(*) AS n FROM mod_battles')[0].n, 2);
});

test('the check stops inflating at its limit', async () => {
  const bomb = new Uint8Array(deflateSync(Buffer.alloc(90_000_000, 32)));
  assert.ok(bomb.length > 50_000);
  assert.equal(await detailError({ detail: bomb }), null);
  // How far the real stream of Node runs ahead depends on the speed of the computer. This one gives the
  // output of a slice at once, as Workers do, so the slices that went in can be counted exactly.
  let written = 0;
  const Real = globalThis.DecompressionStream;
  globalThis.DecompressionStream = class {
    constructor() {
      let out;
      this.readable = new ReadableStream({ start(controller) { out = controller; } });
      this.writable = new WritableStream({
        write(slice) { written += slice.length; out.enqueue(new Uint8Array(slice.length * 1000).fill(32)); },
        close() { out.close(); },
      });
    }
  };
  try {
    assert.equal(await detailError({ detail: bomb }), null);
    assert.equal(written, 4096);
  } finally {
    globalThis.DecompressionStream = Real;
  }
});

test('untracked players and the rate limit are answered before the details are read', async () => {
  const { env } = await setup();
  const junk = Buffer.from('junk').toString('base64');
  assert.equal((await send(env, { ...battle({}, { acc: 777 }), detail: junk })).status, 403);
  for (let i = 0; i < LIMIT_HOUR; i++) await send(env, battle({}, { bonus: 2 }));
  assert.equal((await send(env, { ...battle({}), detail: junk })).status, 429);
});
