// What progress (Phase 09) costs, and that collecting battles costs exactly what it did before the
// phase. Usage: node tests/progress-cost.mjs <path-to-miniflare> [-v], under a minute.
// Rows are those that the local D1 reports, CPU is that of this computer. Nothing here measures
// Cloudflare itself. Time is frozen on a Tuesday, 23:59 UTC: the open weeks are then the longest (16 days).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { poll } from '../worker/src/poll.js';
import { issueSession } from '../worker/src/sessions.js';
import { sha256hex } from '../worker/src/auth/common.js';
import { records, refreshProgress } from '../worker/src/progress.js';
import { progress, weekOf } from '../docs/js/progress.js';

const DAY = 86400;
const T = Date.UTC(2026, 11, 22, 23, 59) / 1000;
Date.now = () => T * 1000;
// The read budget is then charged only from 5000 rows on, never by chance.
Math.random = () => 0.999999;

// Most rows read / written, about 15 % above what was measured. `alone` is refreshProgress(), `get`
// the whole GET /api/me/achievements with session and budget counters.
// history: [battles, a day, limits per step as [alone read, alone written, get read, get written]]
const HISTORIES = [
  [300, 3, {
    'first': [734, 22, 771, 22],
    'one new battle': [163, 9, 221, 9],
    'current': [undefined, undefined, 26, 0],
    'new battle, last seen 29 days ago': [370, 18, 428, 18],
    'change in an old week (2 runs)': [948, 45, 1007, 45],
  }],
  [3_000, 10, {
    'first': [6978, 56, 7050, 61],
    'one new battle': [454, 9, 579, 9],
    'current': [undefined, undefined, 59, 0],
    'new battle, last seen 29 days ago': [1111, 18, 1237, 18],
    'change in an old week (2 runs)': [7549, 112, 7676, 114],
  }],
  [20_000, 40, {
    'first': [46111, 89, 46217, 95],
    'one new battle': [1591, 9, 1783, 9],
    'current': [undefined, undefined, 92, 0],
    'new battle, last seen 29 days ago': [4181, 18, 4373, 18],
    'change in an old week (2 runs)': [47886, 179, 48080, 181],
  }],
  [20_000, 100, {
    'first': [46061, 40, 46118, 45],
    'one new battle': [3749, 9, 3843, 9],
    'current': [undefined, undefined, 43, 0],
    'new battle, last seen 29 days ago': [10203, 18, 10298, 20],
    'change in an old week (2 runs)': [49897, 80, 49991, 82],
  }],
  [60_000, 40, {
    'first': [138274, 252, 138543, 258],
    'one new battle': [1754, 9, 2273, 9],
    'current': [undefined, undefined, 256, 0],
    'new battle, last seen 29 days ago': [4344, 18, 4863, 18],
    'change in an old week (2 runs)': [140540, 505, 141059, 508],
  }],
];
// What the collection costs: [statements, rows read, rows written], the same before and after.
const COLLECTION = {
  'poll, nothing new': [3, 5, 1],
  'poll, one new battle': [37, 72, 10],
  'POST /battle, matched': [35, 95, 21],
  'POST /battle, pending': [35, 101, 16],
  'poll that matches it': [37, 95, 15],
};
const CPU_LIMIT_MS = 2;

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB', 'OLD', 'NEW'] }));
const origin = 'https://app.test';
const print = console.log;
console.log = () => {}; // the poll reports every run
const show = (data) => {
  const quiet = console.log;
  console.log = print;
  console.table(data);
  console.log = quiet;
};

// Counts statements, rows and the refresh batches.
function counting(DB) {
  const total = {};
  const reset = () => Object.assign(total, { statements: 0, read: 0, written: 0, refreshes: 0 });
  reset();
  const note = (r) => { total.statements++; total.read += r.meta.rows_read; total.written += r.meta.rows_written; return r; };
  const statement = (sql, inner) => ({
    sql, inner,
    bind: (...args) => statement(sql, inner.bind(...args)),
    all: async () => note(await inner.all()),
    run: async () => note(await inner.run()),
    first: async (column) => { const row = note(await inner.all()).results[0] ?? null; return row && column ? row[column] : row; },
  });
  return { total, reset, prepare: (sql) => statement(sql, DB.prepare(sql)),
    batch: async (list) => {
      if (list.some((s) => /INSERT INTO progress_weeks/.test(s.sql))) total.refreshes++;
      return (await DB.batch(list.map((s) => s.inner))).map(note);
    } };
}

async function setup(name, last) {
  const DB = await mf.getD1Database(name);
  const schema = makeD1().raw;
  for (const m of migrations().filter((m) => m.name.slice(0, 4) <= last)) schema.exec(m.sql);
  await DB.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all().map(({ sql }) => DB.prepare(sql)));
  schema.close();
  return DB;
}
const envOf = (DB) => ({ DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40) });

try {
  // =============================== cost of reading ================================================
  const DB = await setup('DB', '0010');
  const env = envOf(DB);
  const run = (sql, ...args) => DB.prepare(sql).bind(...args).run();
  // People u<i> with one linked game 1000+i each, linked before the oldest battle.
  async function people(from, count) {
    const n = `WITH RECURSIVE n(i) AS (SELECT ${from} UNION ALL SELECT i + 1 FROM n WHERE i < ${from + count - 1})`;
    await DB.batch([
      `INSERT INTO players(account_id,nickname,added_at) ${n} SELECT 1000 + i, 'P' || i, 1 FROM n`,
      `INSERT INTO users(id,public_id,status,created_at,updated_at) ${n} SELECT 'u' || i, 'p' || i, 'active', 1, 1 FROM n`,
      `INSERT INTO game_accounts(id,user_id,region,account_id,slot,is_primary,tracked_account_id,verified_at,created_at) ${n}
        SELECT 'g' || i, 'u' || i, 'eu', 1000 + i, 1, 1, 1000 + i, 1, 1 FROM n`,
    ].map((sql) => DB.prepare(sql)));
  }
  // `total` single battles of each of the players, `perDay` a day back from now, and their counters.
  async function battles(from, to, total, perDay) {
    await run(`WITH RECURSIVE n(k) AS (SELECT 0 UNION ALL SELECT k + 1 FROM n WHERE k < ?1 - 1),
        p(i) AS (SELECT ?2 UNION ALL SELECT i + 1 FROM p WHERE i < ?3)
      INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
      SELECT 1000 + i, 1 + 16 * ((k * 7) % 60), ?4 - 120 - k * ${DAY} / ?5, 1, k % 2, 1 - k % 2, 900 + (k * 37) % 1800, k % 4, k % 3,
        (k * 13) % 80, k % 2, 500 + k % 700, ?4 - 90 - k * ${DAY} / ?5, 'api', 'final' FROM p, n`, total, from, to, T, perDay);
    await run('UPDATE players SET rec_battles = ?1, rec_records = ?1, rec_single = ?1 WHERE account_id BETWEEN ?2 AND ?3', total, 1000 + from, 1000 + to);
  }
  // One more battle as the poll stores it.
  let extra = 0;
  async function oneMore(i, ago = 30) {
    await DB.batch([
      DB.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
        VALUES (?,1,?,1,1,0,1500,1,1,0,1,800,?,'api','final')`).bind(1000 + i, T - ago - (++extra % 20), T),
      DB.prepare('UPDATE players SET rec_battles = rec_battles + 1, rec_records = rec_records + 1, rec_single = rec_single + 1 WHERE account_id = ?').bind(1000 + i),
    ]);
  }

  // 500 others with 100 battles each and computed progress.
  await people(100, 500);
  for (let i = 100; i < 600; i += 50) await battles(i, i + 49, 100, 5);
  await run(`INSERT INTO game_progress(account_id,game_id,rules,full_at) SELECT account_id, id, 1, ?1 FROM game_accounts`, T);
  await run(`INSERT INTO progress_weeks(game_id,week,battles,wins,damage,spotted,frags,def,survived,xp)
    SELECT game_id, ?1 - k.value * ${7 * DAY}, 1,1,1,1,1,1,1,1 FROM game_progress, json_each('[0,1,2,3,4]') k`, weekOf(T));

  const counted = counting(DB);
  const counter = { ...env, DB: counted };
  const rows = [];
  const failures = [];
  const hold = (ok, text) => { if (!ok) failures.push(text); };

  let next = 1;
  for (const [total, perDay, limits] of HISTORIES) {
    const i = next++;
    await people(i, 1);
    await battles(i, i, total, perDay);
    const cookie = (await issueSession(env, 'u' + i)).split(';')[0];
    const game = { id: 'g' + i, account_id: 1000 + i, user_id: 'u' + i };
    const forget = () => run('DELETE FROM game_progress WHERE game_id = ?', game.id);
    const alone = async (open) => {
      counted.reset();
      assert.equal(await refreshProgress({ DB: counted }, null, { ...game, open }, { time: T }), true);
      return { ...counted.total };
    };
    const get = async () => {
      await run('DELETE FROM auth_limits');
      counted.reset();
      const pending = [];
      const res = await worker.fetch(new Request(`${origin}/api/me/achievements?game=${1000 + i}`, { headers: { Cookie: cookie, 'CF-Connecting-IP': '203.0.113.9' } }),
        { ...counter, DB: { prepare: counted.prepare, batch: counted.batch } }, { waitUntil: (p) => pending.push(p) });
      const json = await res.json();
      await Promise.all(pending);
      assert.equal(res.status, 200, JSON.stringify(json));
      assert.equal(json.stale, false);
      assert.equal(json.badges[0].value, await DB.prepare('SELECT SUM(battles) n FROM records WHERE account_id = ?').bind(1000 + i).first('n'));
      assert.ok(json.records.damage.value > 0, 'own single battles give the best ones');
      return { ...counted.total };
    };
    const steps = {};
    const put = (step, a, g) => {
      steps[step] = [a?.read, a?.written, g.read, g.written];
      rows.push({ battles: total, 'a day': perDay, step, 'alone read': a?.read ?? '-', 'alone written': a?.written ?? '-', 'GET read': g.read, 'GET written': g.written });
    };

    let a = await alone(false);
    await forget();
    let g = await get();
    assert.deepEqual([a.refreshes, g.refreshes], [1, 1]);
    put('first', a, g);

    await oneMore(i);
    a = await alone(true);
    await oneMore(i);
    g = await get();
    assert.deepEqual([a.refreshes, g.refreshes], [1, 1], 'the open weeks added up');
    put('one new battle', a, g);

    g = await get();
    assert.equal(g.refreshes, 0);
    put('current', null, g);

    // Not opened for 29 days: the open part reaches back to the last visit.
    const settledBack = () => run('UPDATE game_progress SET settled = ?1 WHERE game_id = ?2', weekOf(T - 38 * DAY), game.id);
    await oneMore(i);
    await settledBack();
    a = await alone(true);
    await oneMore(i);
    await settledBack();
    g = await get();
    assert.deepEqual([a.refreshes, g.refreshes], [1, 1]);
    put('new battle, last seen 29 days ago', a, g);

    // A change in a settled week: the open weeks do not add up and everything is read again.
    await oneMore(i, 60 * DAY);
    a = await alone(true);
    await oneMore(i, 60 * DAY);
    g = await get();
    assert.deepEqual([a.refreshes, g.refreshes], [2, 2]);
    put('change in an old week (2 runs)', a, g);

    for (const [step, values] of Object.entries(steps)) {
      values.forEach((v, k) => {
        const limit = limits[step]?.[k];
        if (v !== undefined) hold(limit !== undefined && v <= limit, `${total}/${perDay} ${step} [${['alone read', 'alone written', 'GET read', 'GET written'][k]}]: ${v}, at most ${limit}`);
      });
    }
    if (process.argv.includes('-v')) print(total, perDay, JSON.stringify(steps));
  }
  show(rows);

  // ============================ cost of collecting, before and after ================================
  const wg = { id: 5000, clock: T - 5000, random: { battles: 10, wins: 0, losses: 0, damage_dealt: 0, spotted: 0, frags: 0, dropped_capture_points: 0, survived_battles: 0, xp: 0 } };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (url.origin !== 'https://wg.test') return realFetch(input, init);
    const data = {};
    for (const id of url.searchParams.get('account_id').split(',')) {
      data[id] = url.pathname.endsWith('/account/info/')
        ? { nickname: 'P' + id, last_battle_time: wg.clock, updated_at: wg.clock, statistics: { random: { battles: wg.random.battles } } }
        : [{ tank_id: 1, random: { ...wg.random } }];
    }
    return Response.json({ status: 'ok', data });
  };
  const play = (damage = 1000) => {
    wg.random.battles++;
    wg.random.wins++;
    wg.random.damage_dealt += damage;
    wg.random.xp += 500;
    wg.clock += 100;
  };
  const token = 'bs1_' + 'A'.repeat(43);
  const start = { clock: wg.clock, random: { ...wg.random } };

  async function collection(db, withProgress) {
    Object.assign(wg, { clock: start.clock, random: { ...start.random } });
    const counted = counting(db);
    const env = { ...envOf(db), DB: counted, WG_APP_ID: 'wgid', WG_BASE: 'https://wg.test/wot' };
    await db.batch([
      db.prepare("INSERT INTO players(account_id,nickname,added_at) VALUES (5000,'P5000',1)"),
      db.prepare("INSERT INTO users(id,public_id,status,created_at,updated_at) VALUES ('c','c','active',1,1)"),
      db.prepare(`INSERT INTO game_accounts(id,user_id,region,account_id,slot,is_primary,tracked_account_id,verified_at,created_at)
        VALUES ('gc','c','eu',5000,1,1,5000,1,1)`),
      db.prepare('INSERT INTO battlesync_tokens(id,game_id,token_hash,created_at) VALUES (?,?,?,1)').bind('t', 'gc', await sha256hex('battlesync:' + token)),
    ]);
    const polls = async (at = T) => { const s = await poll(env, at); assert.deepEqual(s.stats.errors, []); return s; };
    await polls(wg.clock + 1); // baseline
    play();
    await polls();
    if (withProgress) {
      assert.equal(await refreshProgress({ DB: db }, null, { id: 'gc', account_id: 5000, user_id: 'c' }, { time: T }), true);
      assert.equal(await db.prepare('SELECT COUNT(*) n FROM progress_weeks').first('n'), 1);
    }
    let arena = 0;
    const send = async (status, damage = 1000) => {
      const res = await worker.fetch(new Request(origin + '/battle', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ schema: 1, mod: '0.4.0', key: { arena_unique_id: String(++arena), account_id: 5000 },
          summary: { tank_id: 1, ts: wg.clock, bonus_type: 1, wins: 1, losses: 0, damage, spotted: 0, frags: 0, def: 0, survived: 0, xp: 500 } }) }), env, {});
      assert.deepEqual([res.status, (await res.json()).recorded], [200, true]);
      assert.equal(await db.prepare('SELECT status FROM records WHERE arena_unique_id = ?').bind(String(arena)).first('status'), status);
    };
    const out = {};
    const measure = async (name, work) => {
      counted.reset();
      await work();
      const { statements, read, written } = counted.total;
      out[name] = [statements, read, written];
    };
    await measure('poll, nothing new', polls);
    play();
    await measure('poll, one new battle', polls);
    await measure('POST /battle, matched', () => send('final'));
    play(2000); // other numbers, so that no earlier API record pairs with it
    await measure('POST /battle, pending', () => send('pending', 2000));
    await measure('poll that matches it', polls);
    assert.equal(await db.prepare("SELECT COUNT(*) n FROM records WHERE status = 'pending'").first('n'), 0);
    return out;
  }
  const before = await collection(await setup('OLD', '0009'), false);
  const after = await collection(await setup('NEW', '0010'), true);
  show(Object.fromEntries(Object.keys(before).map((k) => [k, {
    'statements 0009': before[k][0], 'read 0009': before[k][1], 'written 0009': before[k][2],
    'statements 0010': after[k][0], 'read 0010': after[k][1], 'written 0010': after[k][2] }])));
  assert.deepEqual(after, before, 'the collection costs something else on 0010');
  if (process.argv.includes('-v')) print(JSON.stringify(after));
  assert.deepEqual(after, COLLECTION, 'the collection costs something else than it did');

  // ======================================= CPU of the Worker ========================================
  const weeks = Array.from({ length: 260 }, (_, k) => ({ week: weekOf(T) - (259 - k) * 7 * DAY, battles: 200, wins: 100, damage: 300_000, spotted: 200, frags: 180, def: 900,
    survived: 60, xp: 130_000, best_damage: (4000 + k) * 2 ** 24 + 1, best_frags: 5 * 2 ** 24 + 17, best_spotted: 7 * 2 ** 24 + 33, best_xp: (1800 + k) * 2 ** 24 + 49 }));
  let size = 0;
  const one = () => {
    const from = performance.now();
    size = JSON.stringify({ game: 1, stale: false, ...progress(weeks), records: records(weeks) }).length;
    return performance.now() - from;
  };
  const cold = one();
  const times = Array.from({ length: 2000 }, one).sort((x, y) => x - y);
  const median = times[1000];
  print(`260 weeks: ${(size / 1024).toFixed(1)} KB, CPU median ${median.toFixed(3)} ms (p99 ${times[1980].toFixed(3)}, first call ${cold.toFixed(2)})`);
  assert.ok(median < CPU_LIMIT_MS, `${median} ms`);

  assert.deepEqual(failures, [], 'rows above their limits');
  print('All thresholds hold.');
} finally {
  await mf.dispose();
}
