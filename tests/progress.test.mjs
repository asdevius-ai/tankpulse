// Progress of a linked game (Phase 09): the rules of docs/js/progress.js and the whole way from the
// real poll and POST /battle to GET /api/me/achievements, on the real SQL in node:sqlite. The WG API
// is a local double, so nothing here proves the real WG API or workerd behave the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';
import { poll } from '../worker/src/poll.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';
import { counter } from '../worker/src/auth/guard.js';
import { BADGES, RULES, SUMS, WEEK, levelOf, levelStart, progress, weekOf, xpOf } from '../docs/js/progress.js';
import { makeD1, migrations as allMigrations } from './d1-sqlite.mjs';
import { origin, setup } from './harness.mjs';

const DAY = 86400;
const HOUR = 3600;
const ACC = 700;
const TANKS = [1, 17, 33, 49, 65, 81, 97, 113, 129];
const COLS = ['battles', 'wins', 'damage', 'spotted', 'frags', 'def', 'survived', 'xp'];
const BEST = ['damage', 'frags', 'spotted', 'xp'];

// One clock for the Worker: it starts ahead of the real one, which the triggers use, and only moves on.
let T = weekOf(Math.floor(Date.now() / 1000)) + WEEK + 2 * DAY;
Date.now = () => T * 1000;
const advance = (s) => { T += s; };
const jumpTo = (at) => { assert.ok(at >= T, 'the clock cannot go back'); T = at; };
// Keeps the meaning of "next Monday" whatever earlier tests did to the clock.
const monday = () => weekOf(T) + WEEK;

// --- world: the WG double with several tanks --------------------------------------------------------

function world(t) {
  const accounts = {};
  const auth = globalThis.fetch;
  const zero = () => ({ battles: 0, wins: 0, losses: 0, damage_dealt: 0, spotted: 0, frags: 0, dropped_capture_points: 0, survived_battles: 0, xp: 0 });
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (!url.searchParams.has('extra')) return auth(input, init);
    const data = {};
    for (const id of url.searchParams.get('account_id').split(',')) {
      const a = accounts[id];
      if (!a) continue;
      data[id] = url.pathname.endsWith('/account/info/')
        ? { nickname: 'P' + id, last_battle_time: a.last, updated_at: a.last, statistics: { random: { battles: a.battles } } }
        : Object.entries(a.tanks).map(([tank_id, random]) => ({ tank_id: Number(tank_id), random: { ...random } }));
    }
    return Response.json({ status: 'ok', data });
  };
  const env = () => ({ ...t.env, WG_APP_ID: 'wgid', WG_BASE: 'https://wg.test/wot' });
  return {
    add(id) { accounts[id] = { battles: 100, last: T - 7200, tanks: { 1: { ...zero(), battles: 100 } } }; },
    // Plays one battle and returns what the mod would report of it.
    play(id, o = {}) {
      const b = { tank_id: 1, win: 1, damage: 1000, spotted: 1, frags: 1, def: 0, survived: 1, xp: 500, at: T, ...o };
      const a = accounts[id];
      const r = (a.tanks[b.tank_id] ||= zero());
      a.battles++;
      a.last = Math.max(a.last, b.at);
      r.battles++;
      r.wins += b.win;
      r.losses += 1 - b.win;
      r.damage_dealt += b.damage;
      r.spotted += b.spotted;
      r.frags += b.frags;
      r.dropped_capture_points += b.def;
      r.survived_battles += b.survived;
      r.xp += b.xp;
      return { tank_id: b.tank_id, ts: b.at, wins: b.win, losses: 1 - b.win, damage: b.damage, spotted: b.spotted, frags: b.frags,
        def: b.def, survived: b.survived, xp: b.xp, account: id };
    },
    async poll() {
      const summary = await poll(env(), T);
      assert.deepEqual(summary.stats.errors, []);
      advance(1);
    },
  };
}

// --- people and requests -------------------------------------------------------------------------------

async function person(t, sub, games = []) {
  const store = userStore(t.env);
  const reg = store.registration({ provider: 'google', issuer: 'https://accounts.google.com', sub });
  await t.env.DB.batch(reg.statements);
  const who = { userId: reg.userId };
  for (const id of games) await link(t, who, id);
  return who;
}
const link = (t, who, id) => t.env.DB.batch(userStore(t.env).linkGame(who.userId, { provider: 'wg', region: 'eu', accountId: id, nickname: 'P' + id }));

// The clock jumps by days, so every request signs in anew.
async function request(t, who, path, { method = 'GET', body } = {}) {
  const headers = {};
  if (who) {
    headers.Cookie = (await issueSession(t.env, who.userId)).split(';')[0];
    if (method !== 'GET') {
      const s = await worker.fetch(new Request(origin + '/api/auth/session', { headers: { Cookie: headers.Cookie } }), t.env, {});
      headers['X-CSRF-Token'] = (await s.json()).csrf;
    }
  }
  if (method !== 'GET') headers.Origin = origin;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await worker.fetch(new Request(origin + path, { method, headers, body: body && JSON.stringify(body) }), t.env, {});
  return { status: res.status, json: await res.json().catch(() => null) };
}
const path = (game) => `/api/me/achievements?game=${game}`;
async function read(t, who, game = ACC) {
  const res = await request(t, who, path(game));
  advance(2);
  assert.equal(res.status, 200, JSON.stringify(res.json));
  return res.json;
}
async function token(t, who, game = ACC) {
  const res = await request(t, who, '/api/auth/games/tokens/create', { method: 'POST', body: { region: 'eu', account_id: game } });
  assert.equal(res.status, 201);
  return res.json.token;
}
let arenas = 1000;
async function send(t, tok, played, { arena = ++arenas, wait = 1 } = {}) {
  const { account, ...summary } = played;
  const res = await worker.fetch(new Request(origin + '/battle', { method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(tok && { Authorization: 'Bearer ' + tok }) },
    body: JSON.stringify({ schema: 1, mod: '0.4.0', key: { arena_unique_id: String(arena), account_id: account }, summary: { bonus_type: 1, ...summary } }) }), t.env, {});
  advance(wait);
  return { status: res.status, body: await res.json() };
}

// A linked, collected and ready game.
async function start(sub = 'a', games = [ACC]) {
  const t = await setup();
  const w = world(t);
  for (const id of games) w.add(id);
  const who = await person(t, sub, games);
  await w.poll();
  advance(60);
  return { t, w, who };
}

// --- what the stored weeks must be --------------------------------------------------------------------

const all = (t, sql, ...a) => t.db.prepare(sql).all(...a).map((r) => ({ ...r }));
const weekRows = (t, game = ACC) => all(t, `SELECT w.* FROM progress_weeks w JOIN game_progress h ON h.game_id = w.game_id
  WHERE h.account_id = ? ORDER BY w.week`, game).map(({ game_id, ...r }) => r);
const progressRow = (t, game = ACC) => all(t, 'SELECT * FROM game_progress WHERE account_id = ?', game)[0];
// Computed here from the records, apart from the Worker's SQL: the weeks of the owner's own battles.
function expectedWeeks(t, who, game = ACC) {
  const epochs = new Set(all(t, 'SELECT id FROM game_ownership_epochs WHERE user_id = ? AND account_id = ?', who.userId, game).map((e) => e.id));
  const protectedAt = all(t, 'SELECT protected_at p FROM player_state WHERE account_id = ?', game)[0].p;
  const weeks = new Map();
  for (const r of all(t, "SELECT * FROM records WHERE account_id = ? AND status = 'final'", game)) {
    const own = epochs.has(r.epoch_id);
    const before = r.epoch_id === null && (r.source === 'mod' || r.arena_unique_id === null) && r.detected_at < protectedAt;
    if (!own && !before) continue;
    const week = weekOf(r.ts);
    if (!weeks.has(week)) weeks.set(week, { week, ...Object.fromEntries(COLS.map((c) => [c, 0])), ...Object.fromEntries(BEST.map((c) => ['best_' + c, null])) });
    const row = weeks.get(week);
    for (const c of COLS) row[c] += r[c];
    // Single battles of before the link may be anybody's, so they are never a best battle.
    if (r.battles === 1 && own) for (const c of BEST) row['best_' + c] = Math.max(row['best_' + c] ?? 0, r[c] * 2 ** 24 + r.tank_id);
  }
  return [...weeks.values()].sort((x, y) => x.week - y.week);
}
function bestOf(rows) {
  return Object.fromEntries(BEST.map((c) => {
    let best = null;
    for (const r of rows) {
      const value = Math.floor((r['best_' + c] ?? 0) / 2 ** 24);
      if (value > (best?.value ?? 0)) best = { value, tank_id: r['best_' + c] % 2 ** 24, week: r.week };
    }
    return [c, best];
  }));
}
function correct(t, who, answer, game = ACC, label = '') {
  const rows = expectedWeeks(t, who, game);
  assert.deepEqual(weekRows(t, game), rows, 'stored weeks ' + label);
  assert.deepEqual(answer, { game, stale: false, ...progress(rows), records: bestOf(rows) }, 'answer ' + label);
}
// The answer of a reading that starts from nothing.
async function fullRead(t, who, game = ACC) {
  t.db.prepare('DELETE FROM game_progress WHERE account_id = ?').run(game);
  return read(t, who, game);
}
async function sameAsFull(t, who, label) {
  const kept = await read(t, who);
  correct(t, who, kept, ACC, label);
  assert.deepEqual(await fullRead(t, who), kept, 'full recompute ' + label);
  return kept;
}
const core = ({ xp, level, badges }) => ({ xp, level, badges: badges.map(({ code, value, tier }) => ({ code, value, tier })) });
// How often the weeks were filled: once per refresh, twice when the open weeks did not add up.
function fills(t) {
  const count = { n: 0 };
  const { DB } = t.env;
  t.env.DB = { ...DB, prepare: (sql) => { const s = DB.prepare(sql); if (/INSERT INTO progress_weeks/.test(sql)) count.n++; return s; } };
  return count;
}
function random(seed) {
  let x = seed;
  return (n) => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor((x / 2147483648) * n); };
}
const sumRow = (o = {}) => ({ week: 0, ...Object.fromEntries(SUMS.map((k) => [k, 0])), ...o });

// === 1. rules ==========================================================================================

test('levels 1..300 begin exactly at levelStart; huge XP stays inside its level', () => {
  assert.equal(levelOf(0), 1);
  assert.deepEqual([1, 2, 3, 5, 10, 20, 50].map(levelStart), [0, 1000, 3000, 10_000, 45_000, 190_000, 1_225_000]);
  for (let l = 1; l <= 300; l++) {
    assert.equal(levelOf(levelStart(l)), l, 'start of ' + l);
    if (l > 1) assert.equal(levelOf(levelStart(l) - 1), l - 1, 'below ' + l);
  }
  for (const xp of [1e9, 1e12, 1e15, Number.MAX_SAFE_INTEGER, levelStart(1_000_000), levelStart(1_000_000) - 1]) {
    const l = levelOf(xp);
    assert.ok(levelStart(l) <= xp && xp < levelStart(l + 1), String(xp));
  }
});

test('every badge step is taken at its threshold and not one below, in the week that passed it', () => {
  for (const [code, steps] of BADGES) {
    steps.forEach((step, i) => {
      const below = progress([sumRow({ week: 7, [code]: step - 1 })]).badges.find((b) => b.code === code);
      assert.deepEqual([below.value, below.tier, below.reached.length], [step - 1, i, i], code + ' below ' + step);
      // The step is passed by the second week only.
      const at = progress([sumRow({ week: 7, [code]: step - 1 }), sumRow({ week: 14, [code]: 1 })]).badges.find((b) => b.code === code);
      assert.deepEqual([at.value, at.tier, at.reached[i]], [step, i + 1, 14], code + ' at ' + step);
    });
  }
  assert.deepEqual(progress([]), { xp: 0, level: 1, weeks: [], badges: BADGES.map(([code]) => ({ code, value: 0, tier: 0, reached: [] })) });
});

test('weeks start on Monday 00:00 UTC', () => {
  const start = weekOf(T);
  assert.equal(new Date(start * 1000).getUTCDay(), 1);
  assert.equal(start % DAY, 0);
  assert.equal(weekOf(start), start);
  assert.equal(weekOf(start - 1), start - WEEK);
  assert.equal(weekOf(start + WEEK - 1), start);
});

test('XP is linear: any split of the records gives the same total, and the weeks add up to it', () => {
  const pick = random(5);
  for (let round = 0; round < 200; round++) {
    const records = Array.from({ length: 1 + pick(20) }, () => {
      const battles = 1 + pick(4);
      return sumRow({ week: pick(5), battles, wins: pick(battles + 1), xp: pick(3000) });
    });
    const sum = (list) => list.reduce((a, r) => { for (const k of SUMS) a[k] += r[k]; return a; }, sumRow());
    const merged = [...new Set(records.map((r) => r.week))].sort().map((week) => ({ ...sum(records.filter((r) => r.week === week)), week }));
    const whole = progress(merged);
    assert.equal(whole.xp, xpOf(sum(records)));
    assert.equal(whole.weeks.reduce((a, w) => a + w.xp, 0), whole.xp);
    assert.equal(progress([sum(records)]).xp, whole.xp);
    assert.equal(progress([...records].sort((x, y) => x.week - y.week)).xp, whole.xp, 'one row per record');
  }
});

test('the SQL week of the Worker is weekOf() for any time, also on the border', async () => {
  const { t, who } = await start();
  const pick = random(11);
  const insert = t.db.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
    VALUES (${ACC},1,?,1,0,1,0,0,0,0,0,0,?,'api','final')`);
  const times = [monday() - WEEK, monday() - WEEK - 1, T, T - 9 * DAY];
  for (let i = 0; i < 300; i++) {
    const at = 3 * DAY + pick(T - 3 * DAY);
    times.push(at, weekOf(at), weekOf(at) - 1);
  }
  for (const at of times.filter((x) => x >= 4 * DAY)) insert.run(at, T);
  const answer = await read(t, who);
  const count = new Map();
  for (const at of times.filter((x) => x >= 4 * DAY)) count.set(weekOf(at), (count.get(weekOf(at)) ?? 0) + 1);
  assert.deepEqual(answer.weeks.map((w) => [w.week, w.battles]), [...count].sort((x, y) => x[0] - y[0]));
});

// === 2. equal to the owner's own statistics ============================================================

test('the badge values are the totals of the owner\'s own statistics', async () => {
  const { t, w, who } = await start();
  const tok = await token(t, who);
  const pick = random(3);
  for (let i = 0; i < 12; i++) {
    const played = [];
    for (let k = 0; k <= pick(3); k++) played.push(w.play(ACC, { tank_id: TANKS[pick(3)], win: pick(2), damage: pick(3000), spotted: pick(4), frags: pick(3), def: pick(90), survived: pick(2), xp: pick(1500) }));
    await w.poll();
    if (pick(2)) await send(t, tok, played[0]);
    advance(2 * DAY);
  }
  const answer = await read(t, who);
  const stats = (await request(t, who, `/api/me/stats?game=${ACC}&from=0`)).json;
  const total = Object.fromEntries(COLS.map((c) => [c, stats.tanks.reduce((a, r) => a + r[c], 0)]));
  assert.ok(total.battles >= 12);
  for (const b of answer.badges) assert.equal(b.value, total[b.code], b.code);
  assert.equal(answer.xp, xpOf(total));
});

// === 3. stability under the real poll and POST /battle ================================================

test('XP, level and badges do not move when mod battles replace, split, precede or repeat API records', async () => {
  const { t, w, who } = await start();
  const tok = await token(t, who);
  await read(t, who);

  // A single API record replaced by the mod battle.
  const one = w.play(ACC, { damage: 4000, frags: 4 });
  await w.poll();
  let before = await sameAsFull(t, who, 'api record');
  assert.equal((await send(t, tok, one)).status, 200);
  assert.equal(all(t, "SELECT count(*) n FROM records WHERE source='api' AND account_id=700")[0].n, 0, 'replaced');
  let after = await sameAsFull(t, who, 'replaced');
  assert.deepEqual(core(after), core(before));

  // A merged record of three split by two mod battles.
  const many = [w.play(ACC, { damage: 100, win: 0 }), w.play(ACC, { damage: 5000, xp: 900 }), w.play(ACC, { damage: 300, survived: 0 })];
  await w.poll();
  before = await sameAsFull(t, who, 'merged');
  for (const [i, m] of many.slice(0, 2).entries()) {
    assert.equal((await send(t, tok, m)).status, 200);
    after = await sameAsFull(t, who, 'split ' + i);
    assert.deepEqual(core(after), core(before));
  }
  assert.equal(all(t, "SELECT battles FROM records WHERE source='api' AND account_id=700")[0].battles, 1, 'the rest of the merged record');

  // The mod battle first: nothing moves until the API confirms it, and then it counts once.
  advance(10);
  const early = w.play(ACC, { damage: 700 });
  const kept = await read(t, who);
  const arena = ++arenas;
  assert.equal((await send(t, tok, early, { arena })).status, 200);
  assert.deepEqual(await sameAsFull(t, who, 'pending'), kept);
  await w.poll();
  const confirmed = await sameAsFull(t, who, 'mod before api');
  assert.equal(confirmed.badges[0].value, kept.badges[0].value + 1);

  // The same battle again, and the reading again and again.
  assert.equal((await send(t, tok, early, { arena })).body.duplicate, true);
  assert.deepEqual(await sameAsFull(t, who, 'repeated post'), confirmed);
  for (let i = 0; i < 3; i++) assert.deepEqual(await read(t, who), confirmed, 'repeat ' + i);
});

test('a mod battle sent six days late still changes the week it was played in', async () => {
  const { t, w, who } = await start();
  const tok = await token(t, who);
  const week = monday();
  jumpTo(week + 4 * DAY);
  const played = [w.play(ACC, { damage: 100 }), w.play(ACC, { damage: 7000 })];
  await w.poll();
  await read(t, who);
  // A reading in the following week: the week of the battles must still be open.
  jumpTo(week + 10 * DAY);
  w.play(ACC, { tank_id: 17 });
  await w.poll();
  await read(t, who);
  assert.equal((await send(t, tok, played[1])).status, 200);
  const answer = await sameAsFull(t, who, 'late split');
  assert.equal(answer.records.damage.value, 7000);
});

test('battles of the last hour of a week, sent at the very end of the next one, still change their week', async () => {
  const { t, w, who } = await start();
  const tok = await token(t, who);
  const week = monday();
  jumpTo(week + WEEK - HOUR);
  const played = [w.play(ACC, { damage: 100 }), w.play(ACC, { damage: 7000 })];
  await w.poll();
  await read(t, who);
  jumpTo(week + 2 * WEEK - 3 * HOUR);
  w.play(ACC, { tank_id: 17 });
  await w.poll();
  await read(t, who);
  assert.equal((await send(t, tok, played[1])).status, 200);
  const answer = await sameAsFull(t, who, 'split at the end of the following week');
  assert.equal(answer.records.damage.value, 7000);
});

// === 4. random oracle =================================================================================

for (const seed of [1, 7, 2024]) {
  test(`random history, seed ${seed}: after every reading the stored weeks equal a computation from the records`, async () => {
    const { t, w, who } = await start();
    const tok = await token(t, who);
    const pick = random(seed);
    const queue = []; // battles the mod has not sent yet
    const sent = [];
    let incremental = 0;
    let readings = 0;
    const started = T;
    let late = 0; // battles sent more than three days after they were played
    const check = async (step) => {
      const fullBefore = progressRow(t)?.full_at;
      const answer = await read(t, who);
      correct(t, who, answer, ACC, `seed ${seed} step ${step}`);
      readings++;
      if (fullBefore && progressRow(t).full_at === fullBefore) incremental++;
    };
    for (let step = 0; step < 130; step++) {
      const span = pick(20);
      advance(span === 0 ? 5 * DAY + pick(9 * DAY) : span < 4 ? DAY + pick(2 * DAY) : 30 + pick(3 * HOUR));
      // Near a border of weeks now and then.
      if (pick(12) === 0 && monday() - 120 > T) jumpTo(monday() - 120);
      const action = pick(12);
      if (action >= 10) {
        // A merged record read in its week, read again in the next one, and then split by the mod: only
        // the best battles of the older week can tell whether it was read once more.
        jumpTo(monday() + 4 * DAY + pick(2 * DAY));
        const merged = [];
        for (let k = 0; k < 2 + pick(2); k++) { merged.push(w.play(ACC, { tank_id: TANKS[3], damage: 100 + pick(9000), xp: pick(2000) })); advance(60); }
        await w.poll();
        await check(step);
        advance(4 * DAY + pick(2 * DAY));
        w.play(ACC, { tank_id: TANKS[pick(3)] });
        await w.poll();
        await check(step);
        const best = merged.reduce((x, y) => (y.damage > x.damage ? y : x));
        assert.ok(T - best.ts > 3 * DAY && T - best.ts < 7 * DAY);
        assert.equal((await send(t, tok, best)).status, 200);
        assert.equal(all(t, "SELECT status FROM records WHERE arena_unique_id = ?", String(arenas))[0].status, 'final');
        sent.push([best, arenas]);
        late++;
        await check(step);
      } else if (action < 4) {
        for (let k = 0; k <= pick(3); k++) {
          queue.push(w.play(ACC, { tank_id: TANKS[pick(3)], win: pick(2), damage: pick(3000), spotted: pick(3), frags: pick(3), def: pick(60), survived: pick(2), xp: pick(1500) }));
          advance(60);
        }
        // Sometimes the mod is first.
        if (pick(3) === 0) { const m = queue.shift(); if (m && m.ts > T - 7 * DAY + 60) { await send(t, tok, m); sent.push([m, arenas]); } }
        if (pick(5) !== 0) await w.poll();
      } else if (action < 7) {
        const usable = queue.filter((m) => m.ts > T - 7 * DAY + 60);
        if (usable.length) {
          // Old ones first more often: they are the ones that reach into closed weeks.
          const m = usable[pick(2) ? 0 : pick(usable.length)];
          queue.splice(queue.indexOf(m), 1);
          assert.equal((await send(t, tok, m)).status, 200);
          sent.push([m, arenas]);
        }
      } else if (action === 7) {
        const again = sent.filter(([m]) => m.ts > T - 7 * DAY + 60);
        if (again.length) { const [m, arena] = again[pick(again.length)]; assert.equal((await send(t, tok, m, { arena })).body.duplicate, true); }
      } else await w.poll();
      if (pick(3) === 0) await check(step);
    }
    await w.poll();
    await check('end');
    assert.ok(T - started > 60 * DAY, 'more than 60 days');
    assert.ok(late >= 5, `${late} late sends`);
    assert.ok(readings >= 25 && incremental >= 10, `${readings} readings, ${incremental} incremental`);
    const kept = await read(t, who);
    assert.deepEqual(await fullRead(t, who), kept);
  });
}

// === 5. a single record replaced by a battle of another week ==========================================

// A battle that started on Sunday evening and whose API record carries a Monday time.
async function acrossTheBorder({ t, w, who }, n = 1) {
  const border = monday();
  jumpTo(border - 300);
  const played = TANKS.slice(0, n).map((tank_id) => w.play(ACC, { tank_id, at: border - 240 }));
  for (const p of played) p.ts = border - 300; // the mod's time of the battle: the week before
  const tok = await token(t, who);
  jumpTo(border + 60);
  w.play(ACC, { tank_id: 145, at: border + 30 });
  return { border, tok, played };
}

test('a single API record replaced by a mod battle in another week leaves the counters equal; seen_mod catches it', async () => {
  const s = await start();
  const { t, w, who } = s;
  const { border, tok, played } = await acrossTheBorder(s);
  await w.poll();
  const before = await read(t, who);
  assert.deepEqual(before.weeks.map((x) => [x.week, x.battles]), [[border, 2]]);
  const counters = () => all(t, 'SELECT rec_battles, rec_records, rec_single FROM players WHERE account_id = ?', ACC)[0];
  const old = counters();
  assert.equal((await send(t, tok, played[0])).status, 200);
  assert.deepEqual(counters(), old, 'the three counters do not see the replacement');
  const after = await read(t, who);
  correct(t, who, after, ACC, 'after the replacement');
  assert.deepEqual(after.weeks.map((x) => [x.week, x.battles]), [[border - WEEK, 1], [border, 1]]);
});

// Accepted in the plan (section 5): two replacements that no counter shows. The sums stay right, only the week and
// the best battles wait for the next battle or for the full reading after 30 days.
async function lateButHealed({ t, w, who }, label) {
  const late = await read(t, who);
  const right = progress(expectedWeeks(t, who));
  assert.deepEqual(core(late), core(right), label + ': XP, level and steps');
  assert.notDeepEqual(late.weeks, right.weeks, label + ': the case is there');
  advance(60);
  w.play(ACC, { tank_id: 177 });
  await w.poll();
  correct(t, who, await read(t, who), ACC, label + ': after the next battle');
}

test('a replacement in the same second as an earlier post and a reading: the sums hold, the week heals', async () => {
  const s = await start();
  const { t, w, who } = s;
  const { tok, played } = await acrossTheBorder(s);
  await w.poll();
  // A battle that matches nothing, then a reading, then the matching one, all within one second.
  const other = { ...played[0], tank_id: 161 };
  await send(t, tok, other, { wait: 0 });
  const res = await request(t, who, path(ACC));
  assert.equal(res.status, 200);
  await send(t, tok, played[0], { wait: 0 });
  advance(5);
  await lateButHealed(s, 'same second');
});

test('each of the four counters alone makes a row old', async () => {
  const { t, w, who } = await start();
  w.play(ACC);
  await w.poll();
  await read(t, who);
  const count = fills(t);
  for (const change of ['rec_battles = rec_battles + 1', 'rec_records = rec_records + 1', 'rec_single = rec_single + 1', 'mod_last_seen = COALESCE(mod_last_seen, 0) + 1']) {
    t.db.prepare(`UPDATE players SET ${change} WHERE account_id = ?`).run(ACC);
    count.n = 0;
    await read(t, who);
    assert.ok(count.n > 0, change);
    count.n = 0;
    // A changed number of battles does not add up with the records and is put back.
    if (change.startsWith('rec_battles')) t.db.prepare('UPDATE players SET rec_battles = rec_battles - 1 WHERE account_id = ?').run(ACC);
    await read(t, who);
    count.n = 0;
    await read(t, who);
    assert.equal(count.n, 0, 'current again after ' + change);
  }
});

test('a week stays open for nine whole days after its end', async () => {
  const { t, w, who } = await start();
  const week = monday();
  const settledAt = async () => { w.play(ACC); await w.poll(); await read(t, who); return progressRow(t).settled; };
  jumpTo(week + WEEK + 9 * DAY - HOUR);
  assert.equal(await settledAt(), week);
  jumpTo(week + WEEK + 9 * DAY + HOUR);
  assert.equal(await settledAt(), week + WEEK);
});

test('a merged record split only by the matching after a later poll is noticed by the counters', async () => {
  const { t, w, who } = await start();
  const tok = await token(t, who);
  // Ten battles in one tank, nine of them sent: one poll takes eight out of the merged record.
  const played = Array.from({ length: 10 }, (_, i) => w.play(ACC, { damage: 1000 + 500 * i }));
  for (const p of played.slice(1)) assert.equal((await send(t, tok, p)).status, 200);
  await w.poll();
  const pending = () => all(t, "SELECT count(*) n FROM records WHERE status = 'pending' AND account_id=700")[0].n;
  assert.equal(pending(), 1);
  const before = await read(t, who);
  assert.equal(before.records.damage.value, 5000);
  await w.poll();
  assert.equal(pending(), 0);
  const answer = await sameAsFull(t, who, 'the ninth split');
  assert.deepEqual([answer.records.damage.value, answer.xp], [5500, before.xp]);
});

test('a replacement made only by the matching after a later poll: the sums hold, the week heals', async () => {
  const s = await start();
  const { t, w, who } = s;
  const { tok, played } = await acrossTheBorder(s, 9);
  // All nine are sent before the API has them; one poll matches eight (4 with its records, 4 after).
  for (const p of played) assert.equal((await send(t, tok, p)).status, 200);
  await w.poll();
  assert.equal(all(t, "SELECT count(*) n FROM records WHERE status = 'pending' AND account_id=700")[0].n, 1);
  correct(t, who, await read(t, who), ACC, 'eight matched');
  await w.poll(); // nothing new: the ninth is matched alone and no counter moves
  assert.equal(all(t, "SELECT count(*) n FROM records WHERE status = 'pending' AND account_id=700")[0].n, 0);
  await lateButHealed(s, 'ninth matched');
});

// === 6. what is not confirmed gives nothing ===========================================================

test('pending, unmatched, tokenless and paused battles give nothing', async () => {
  const { t, w, who } = await start();
  const tok = await token(t, who);
  const nothing = await read(t, who);
  assert.deepEqual([nothing.xp, nothing.level, nothing.weeks], [0, 1, []]);
  // What the API never confirms.
  const fake = { account: ACC, tank_id: 1, ts: T - 30, wins: 1, losses: 0, damage: 90_000, spotted: 9, frags: 9, def: 900, survived: 1, xp: 90_000 };
  assert.equal((await send(t, tok, fake)).status, 200);
  assert.deepEqual(await read(t, who), nothing, 'pending');
  advance(7 * HOUR);
  await w.poll();
  assert.equal(all(t, 'SELECT status FROM records WHERE account_id = 700')[0].status, 'unmatched');
  assert.deepEqual(await read(t, who), nothing, 'unmatched');
  assert.equal((await send(t, null, fake)).status, 403);
  assert.deepEqual(await fullRead(t, who), nothing, 'tokenless post for a linked account');

  // Paused: the poll does not look and the mod is ignored; the resume takes a new baseline.
  const game = { region: 'eu', account_id: ACC };
  assert.equal((await request(t, who, '/api/auth/games/pause', { method: 'POST', body: game })).status, 200);
  advance(60);
  const inPause = w.play(ACC);
  assert.equal((await send(t, tok, inPause)).body.ignored, 'paused');
  await w.poll();
  assert.deepEqual(await read(t, who), nothing, 'during the pause');
  assert.equal((await request(t, who, '/api/auth/games/resume', { method: 'POST', body: game })).status, 200);
  await w.poll();
  assert.deepEqual(await fullRead(t, who), nothing, 'after the resume');
  advance(60);
  w.play(ACC);
  await w.poll();
  assert.equal((await read(t, who)).badges[0].value, 1);
});

// === 7. owners and access =============================================================================

function legacy(t, { ts, damage, detected, battles = 1 }) {
  t.db.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
    VALUES (${ACC},1,?,?,0,?,?,0,0,0,0,100,?,'api','final')`).run(ts, battles, battles, damage, detected);
  t.db.prepare('UPDATE players SET rec_battles = rec_battles + ?, rec_records = rec_records + 1 WHERE account_id = ?').run(battles, ACC);
}

test('owners A, B, A: each sees only what is theirs, progress returns, and nobody else gets anything', async () => {
  const t = await setup();
  const w = world(t);
  w.add(ACC);
  w.add(ACC + 1);
  // Collected before anybody linked it, with a huge single battle that must never be a best one.
  t.db.prepare('INSERT INTO players(account_id,nickname,added_at,active) VALUES (?,?,1,1)').run(ACC, 'P' + ACC);
  legacy(t, { ts: T - 20 * DAY, detected: T - 20 * DAY, damage: 60_000 });
  advance(60);
  const a = await person(t, 'a', [ACC]);
  const b = await person(t, 'b', [ACC + 1]);
  await w.poll();
  advance(60);
  w.play(ACC, { damage: 2000 });
  await w.poll();
  const mine = await read(t, a);
  assert.equal(mine.badges[0].value, 2);
  assert.equal(mine.records.damage.value, 2000);
  correct(t, a, mine);

  // Two accounts are separate.
  w.play(ACC + 1, { damage: 8000 });
  await w.poll();
  assert.deepEqual([(await read(t, a)).records.damage.value, (await read(t, b, ACC + 1)).records.damage.value], [2000, 8000]);
  assert.equal((await read(t, b, ACC + 1)).badges[0].value, 1);

  // Foreign, unknown: one answer.
  const gone = { status: 404, json: { error: 'not_found' } };
  assert.deepEqual(await request(t, b, path(ACC)), gone, 'foreign');
  assert.deepEqual(await request(t, a, path(999_999)), gone, 'unknown');

  advance(HOUR);
  const game = { region: 'eu', account_id: ACC };
  assert.equal((await request(t, a, '/api/auth/games/unlink', { method: 'POST', body: game })).status, 200);
  assert.deepEqual(await request(t, a, path(ACC)), gone, 'unlinked');
  assert.equal(progressRow(t), undefined);

  advance(HOUR);
  await link(t, b, ACC);
  await w.poll();
  advance(60);
  w.play(ACC, { damage: 3000 });
  await w.poll();
  const theirs = await read(t, b);
  assert.equal(theirs.badges[0].value, 2, 'the battle of before the first link and their own');
  assert.equal(theirs.badges.find((x) => x.code === 'damage').value, 63_000);
  assert.equal(theirs.records.damage.value, 3000);
  correct(t, b, theirs);
  assert.deepEqual(await request(t, a, path(ACC)), gone);

  advance(HOUR);
  assert.equal((await request(t, b, '/api/auth/games/unlink', { method: 'POST', body: game })).status, 200);
  advance(HOUR);
  await link(t, a, ACC);
  await w.poll();
  const back = await read(t, a);
  assert.deepEqual(back, mine, 'the progress of A is back, without the battles of B');
  correct(t, a, back);
});

test('routes: 400 without a proper game, 401 without a session, other methods are refused', async () => {
  const { t, who } = await start();
  for (const q of ['', '?game=', '?game=abc', '?game=0', '?game=-1', '?game=1.5', `?game=${'9'.repeat(20)}`]) {
    assert.equal((await request(t, who, '/api/me/achievements' + q)).status, 400, q);
  }
  assert.equal((await request(t, null, path(ACC))).status, 401);
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await request(t, who, path(ACC), { method })).status, 405, method);
  // The router of /api/me answers an unknown PATCH with 404, as for every read route.
  assert.equal((await request(t, who, path(ACC), { method: 'PATCH' })).status, 404);
  assert.equal(all(t, 'SELECT count(*) n FROM game_progress')[0].n, 0, 'none of these computed anything');
});

// === 8. best battles, 11. fields ======================================================================

test('best battles: single ones of the own epochs, the earliest week wins a tie, none is null', async () => {
  const { t, w, who } = await start();
  let answer = await read(t, who);
  assert.deepEqual(answer.records, { damage: null, frags: null, spotted: null, xp: null });
  // Two battles in one record are not a single battle.
  w.play(ACC, { damage: 9000, tank_id: 17 });
  w.play(ACC, { damage: 9000, tank_id: 17 });
  await w.poll();
  answer = await read(t, who);
  assert.deepEqual(answer.records, { damage: null, frags: null, spotted: null, xp: null });
  w.play(ACC, { damage: 3000, tank_id: 33, frags: 0 });
  await w.poll();
  const first = weekOf(T);
  jumpTo(monday() + HOUR);
  w.play(ACC, { damage: 3000, tank_id: 1, frags: 0 });
  await w.poll();
  answer = await read(t, who);
  assert.deepEqual(answer.records.damage, { value: 3000, tank_id: 33, week: first });
  assert.equal(answer.records.frags, null, 'a value of zero is no record');
  correct(t, who, answer);
});

test('the answer has exactly the documented fields', async () => {
  const { t, w, who } = await start();
  w.play(ACC);
  await w.poll();
  const a = await read(t, who);
  const keys = (o) => Object.keys(o).sort();
  assert.deepEqual(keys(a), ['badges', 'game', 'level', 'records', 'stale', 'weeks', 'xp']);
  assert.deepEqual(a.badges.map((b) => b.code), ['battles', 'wins', 'damage', 'frags', 'spotted', 'survived', 'def']);
  for (const b of a.badges) assert.deepEqual(keys(b), ['code', 'reached', 'tier', 'value']);
  for (const week of a.weeks) assert.deepEqual(keys(week), ['battles', 'week', 'xp']);
  assert.deepEqual(keys(a.records), ['damage', 'frags', 'spotted', 'xp']);
  assert.deepEqual(keys(a.records.damage), ['tank_id', 'value', 'week']);
});

// === 9. healing ========================================================================================

test('a battle deleted by hand is noticed after 30 days, or at once when the row is deleted', async () => {
  const { t, w, who } = await start();
  w.play(ACC, { damage: 5000 });
  await w.poll();
  advance(15 * DAY);
  w.play(ACC, { damage: 100 });
  await w.poll();
  const kept = await read(t, who);
  const fullAt = progressRow(t).full_at;
  t.db.prepare('DELETE FROM records WHERE account_id = 700 AND damage = 5000').run();
  assert.deepEqual(await read(t, who), kept, 'the counters did not move');
  jumpTo(fullAt + 30 * DAY - 1);
  assert.deepEqual((await request(t, who, path(ACC))).json, kept, 'a second before the 30 days');
  advance(1);
  const healed = await read(t, who);
  assert.equal(healed.badges[0].value, 1);
  correct(t, who, healed);
  t.db.prepare('DELETE FROM records WHERE account_id = 700').run();
  assert.equal((await fullRead(t, who)).badges[0].value, 0);
});

test('a late API record older than the open weeks is noticed at once by the sum check', async () => {
  const { t, w, who } = await start();
  w.play(ACC);
  await w.poll();
  await read(t, who);
  const fullAt = progressRow(t).full_at;
  advance(DAY);
  legacy(t, { ts: T - 40 * DAY, detected: T, damage: 1234, battles: 3 });
  const count = fills(t);
  const answer = await read(t, who);
  assert.equal(count.n, 2, 'the open weeks did not add up, so everything was read');
  assert.equal(answer.badges[0].value, 4);
  assert.equal(progressRow(t).rules, RULES);
  assert.ok(progressRow(t).full_at > fullAt);
  correct(t, who, answer);

  // An ordinary new battle reads the open weeks once.
  advance(60);
  w.play(ACC);
  await w.poll();
  count.n = 0;
  correct(t, who, await read(t, who));
  assert.equal(count.n, 1);
});

test('the full reading after a failed sum check takes its own place in the budget', async () => {
  const { t, w, who } = await start();
  w.play(ACC);
  await w.poll();
  // A long history by the counter that sizes the reservation; the open weeks alone need no place.
  t.db.prepare('UPDATE players SET rec_records = 5000 WHERE account_id = ?').run(ACC);
  const kept = await read(t, who);
  advance(DAY);
  legacy(t, { ts: T - 40 * DAY, detected: T, damage: 1234, battles: 3 });
  const c = await counter(t.env, 'reads_open:user', who.userId);
  t.db.prepare('INSERT OR REPLACE INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start, c.max);
  const count = fills(t);
  const refused = await read(t, who);
  assert.deepEqual([count.n, refused.stale, refused.xp], [1, true, kept.xp]);
  assert.equal(progressRow(t).rules, 0);
  t.db.prepare('DELETE FROM auth_limits WHERE bucket = ?').run(c.bucket);
  correct(t, who, await read(t, who));
  assert.equal(count.n, 2);
});

test('a refresh is charged at least a thousand rows, so its writes end with the read budget; a ready reading is not', async () => {
  const { t, w, who } = await start();
  w.play(ACC);
  await w.poll();
  const c = await counter(t.env, 'reads:user', who.userId);
  const hits = () => t.db.prepare('SELECT hits FROM auth_limits WHERE bucket = ?').get(c.bucket)?.hits ?? 0;
  const real = Math.random;
  Math.random = () => 0.19; // below 1000 / 5000: every such request is charged a step
  try {
    const answers = await Promise.all([1, 2, 3].map(() => request(t, who, path(ACC))));
    assert.ok(answers.every((r) => r.status === 200));
    const charged = hits();
    assert.ok(charged >= 5000 && charged % 5000 === 0, 'the refresh is charged: ' + charged);
    await read(t, who);
    assert.equal(hits(), charged, 'nothing was refreshed');
  } finally {
    Math.random = real;
  }
});

test('a row of another edition of the rules is computed from the whole history', async () => {
  const { t, w, who } = await start();
  w.play(ACC);
  await w.poll();
  advance(15 * DAY);
  await w.poll();
  await read(t, who);
  // Old numbers in a week that an ordinary refresh does not open.
  t.db.prepare('UPDATE progress_weeks SET damage = 777').run();
  t.db.prepare('UPDATE game_progress SET rules = ?').run(RULES + 98);
  const count = fills(t);
  const answer = await read(t, who);
  assert.equal(count.n, 1);
  assert.equal(progressRow(t).rules, RULES);
  correct(t, who, answer);
});

// === 10. read budget ===================================================================================

test('with the read budget used up: the old numbers with stale, or 429 without older ones', async () => {
  const { t, w, who } = await start('a', [ACC, ACC + 1]);
  w.play(ACC);
  await w.poll();
  const kept = await read(t, who);
  advance(60);
  w.play(ACC);
  w.play(ACC + 1);
  await w.poll();
  const fill = async () => {
    const c = await counter(t.env, 'reads:user', who.userId);
    t.db.prepare('INSERT OR REPLACE INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start, c.max);
  };
  // A new environment each time: an isolate that does not yet know the budget is spent.
  const fresh = () => { const DB = { ...t.env.DB }; t.env.DB = DB; };
  await fill();
  fresh();
  assert.deepEqual(await request(t, who, path(ACC)), { status: 200, json: { ...kept, stale: true } });
  advance(2);
  fresh();
  assert.deepEqual(await request(t, who, path(ACC + 1)), { status: 429, json: { error: 'rate_limited' } });
});

test('once the server knows that the daily budget is used up, this route refuses like every other reading', async () => {
  const { t, w, who } = await start();
  w.play(ACC);
  await w.poll();
  const kept = await read(t, who);
  advance(60);
  w.play(ACC);
  await w.poll();
  const c = await counter(t.env, 'reads:user', who.userId);
  t.db.prepare('INSERT OR REPLACE INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start, c.max);
  t.env.DB = { ...t.env.DB };
  const stale = { status: 200, json: { ...kept, stale: true } };
  assert.deepEqual(await request(t, who, path(ACC)), stale, 'the first reading');
  advance(2);
  const refused = { status: 429, json: { error: 'rate_limited' } };
  assert.deepEqual(await request(t, who, path(ACC)), refused, 'the second reading of the same isolate');
  assert.deepEqual(await request(t, who, `/api/me/stats?game=${ACC}`), refused, 'and the statistics');
});

// === 12. collection unchanged ==========================================================================

const TABLE = /\b(?:FROM|INTO|UPDATE|JOIN)\s+([a-z_]+)/g;
// Counts what the Worker asks of D1: batches, single statements and how often each table is named.
function watch(t) {
  const { DB } = t.env;
  const tables = new Set(all(t, "SELECT name FROM sqlite_schema WHERE type = 'table'").map((r) => r.name));
  const seen = { batches: 0, single: 0, statements: 0, tables: {} };
  const note = (sql) => {
    seen.statements++;
    for (const [, name] of sql.matchAll(TABLE)) if (tables.has(name)) seen.tables[name] = (seen.tables[name] ?? 0) + 1;
  };
  const wrap = (sql, inner) => ({
    sql, inner,
    bind: (...a) => wrap(sql, inner.bind(...a)),
    all: () => { seen.single++; note(sql); return inner.all(); },
    run: () => { seen.single++; note(sql); return inner.run(); },
    first: (c) => { seen.single++; note(sql); return inner.first(c); },
  });
  t.env.DB = {
    prepare: (sql) => wrap(sql, DB.prepare(sql)),
    batch: (list) => { seen.batches++; for (const s of list) note(s.sql); return DB.batch(list.map((s) => s.inner)); },
  };
  return async (work) => {
    Object.assign(seen, { batches: 0, single: 0, statements: 0, tables: {} });
    await work();
    return { ...seen, tables: Object.fromEntries(Object.entries(seen.tables).sort()) };
  };
}

// The numbers of commit e919f74, the last before Phase 09, measured with this scenario. A difference
// means the collection of battles now does more or other work: ADR-028 says Phase 09 must not.
// The check for a repeated battle added one look into battlesync_tokens, mod_battles and player_state.
const POST = { batches: 2, single: 2, statements: 35, tables: { battlesync_tokens: 7, events: 1, game_accounts: 1,
  mod_battles: 3, mod_match: 33, player_state: 14, players: 7, records: 35, users: 1 } };
const COLLECTION = {
  'poll with a new battle': { batches: 2, single: 3, statements: 37, tables: { events: 3, meta: 1, mod_match: 33,
    player_state: 10, players: 7, records: 36, tank_snapshots: 2, write_guards: 1 } },
  'poll with nothing new': { batches: 1, single: 2, statements: 3, tables: { meta: 1, player_state: 1, players: 1, records: 1 } },
  'battle post, matched': POST,
  'battle post, pending': POST,
};

test('the collection of battles asks D1 for exactly what it did before Phase 09', async () => {
  const { t, w, who } = await start();
  const tok = await token(t, who);
  const measure = watch(t);
  const played = w.play(ACC);
  const got = {};
  got['poll with a new battle'] = await measure(() => w.poll());
  got['poll with nothing new'] = await measure(() => w.poll());
  got['battle post, matched'] = await measure(async () => assert.equal((await send(t, tok, played)).status, 200));
  const unpolled = w.play(ACC, { tank_id: 17 });
  got['battle post, pending'] = await measure(async () => assert.equal((await send(t, tok, unpolled)).status, 200));
  assert.deepEqual(all(t, `SELECT status, count(*) n FROM records WHERE account_id = ${ACC} GROUP BY status ORDER BY status`), [{ status: 'final', n: 1 }, { status: 'pending', n: 1 }]);
  assert.deepEqual(got, COLLECTION);
});

test('Phase 09 adds no trigger, index or column to the tables that the collection writes', () => {
  const schema = (before) => {
    const d = makeD1().raw;
    for (const m of allMigrations().filter(({ name }) => name < before)) d.exec(m.sql);
    return d.prepare(`SELECT type, name, tbl_name, sql FROM sqlite_schema
      WHERE tbl_name IN ('records', 'players', 'mod_battles', 'tank_snapshots', 'player_state') ORDER BY type, name`).all().map((r) => ({ ...r }));
  };
  const old = schema('0010');
  assert.ok(old.some((o) => o.type === 'trigger') && old.some((o) => o.type === 'index'));
  assert.deepEqual(schema('0011'), old);
});
