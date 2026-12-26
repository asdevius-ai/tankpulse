// What one opening of «Огляд» (#/me/overview) costs in D1, before and after its new set of cards, through
// the real routes of the Worker, with thresholds from the existing limits: it fails when one is missed.
// Usage: node tests/overview-cost.mjs <path-to-miniflare>, about a minute. Rows are those that the local
// D1 reports, the session and the limit counters included. Nothing here measures Cloudflare itself.
// Time is frozen at 23:00 UTC, so that «today» holds almost a whole day of battles (local midnight is
// taken to be the midnight of UTC).
// The thresholds hold for a page that asks for the rating of the friends ONCE per opening. A card that
// asks again while the answer says `updating` is measured and printed below, not asserted.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { issueSession } from '../worker/src/sessions.js';
import { LIMITS as RATE } from '../worker/src/auth/guard.js';
import { HALF } from '../worker/src/auth/quota.js';
import { MAX_GAMES, refreshRatings } from '../worker/src/ratings.js';

const DAY = 86400;
const T = Date.UTC(2026, 11, 22, 23) / 1000;
Date.now = () => T * 1000;
// A request below 5000 rows is charged by chance. Never here, so that rows compare; the expected write of
// such a charge is added to the written rows instead.
Math.random = () => 0.999999;

const FREE_READS = 5_000_000; // D1 Free, a day, the whole site
const USER_READS = RATE['reads:user'][0]; // rows of one person a day (quota.js)
const PER_DAY = 30; // openings of one person a day
const READS_A_MINUTE = 120; // softLimit of quota.js
const MOST_REPEATS = 50; // REPEATS of docs/js/ranking.js
const LIMITS = { // all for one ask of the rating per opening, but catchUp
  ratingWarm: 1760, // GET ratings/friends with 200 friends and ready sums (tests/friends-cost.mjs)
  catchUp: 530_000, // one viewer of 200 friends until current or half of the budget (tests/friends-cost.mjs)
  warmDay: USER_READS, // PER_DAY openings with nothing new
  coldDay: USER_READS, // PER_DAY openings that each find everybody out of date, asking for the rating once
  coldOpening: 17_500, // rows of one such opening of the new page: about 15 % above what was measured
};
const HISTORIES = [['typical', 2000, 20], ['big', 20_000, 40]];
const FRIENDS = [0, 3, 20, 200];

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const origin = 'https://app.test';
const tanks = Object.keys(JSON.parse(readFileSync(new URL('../docs/data/expected.json', import.meta.url))).data).slice(0, 60).map(Number);

// Each opening gets a fresh wrapper, and with it fresh in-memory windows of the Worker.
function counting(DB) {
  const log = [];
  let calls = 0;
  const note = (sql, r) => { log.push({ sql, read: r.meta.rows_read, written: r.meta.rows_written, changes: r.meta.changes }); return r; };
  const statement = (sql, inner) => ({
    sql, inner,
    bind: (...args) => statement(sql, inner.bind(...args)),
    all: async () => { calls++; return note(sql, await inner.all()); },
    run: async () => { calls++; return note(sql, await inner.run()); },
    first: async (column) => { calls++; const row = note(sql, await inner.all()).results[0] ?? null; return row && column ? row[column] : row; },
  });
  return { log, get calls() { return calls; }, prepare: (sql) => statement(sql, DB.prepare(sql)),
    batch: async (list) => { calls++; return (await DB.batch(list.map((s) => s.inner))).map((r, i) => note(list[i].sql, r)); } };
}

// What the Worker writes to its own counters after the answer is not part of what it charges.
const isCharge = (sql) => /^\s*UPDATE auth_limits SET hits = max/.test(sql) || /RETURNING hits/.test(sql);

try {
  const DB = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  await DB.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all().map(({ sql }) => DB.prepare(sql)));
  schema.close();
  const env = { DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40) };
  const run = (sql, ...args) => DB.prepare(sql).bind(...args).run();

  // ------------------------------------------------------------------ people and their battles

  const publicId = (i) => `${i.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
  async function people(ids) {
    const list = JSON.stringify(ids.map((i) => [i, publicId(i)]));
    const each = "SELECT json_extract(value, '$[0]') AS i, json_extract(value, '$[1]') AS p FROM json_each(?1)";
    await DB.batch([
      `INSERT INTO players(account_id,nickname,added_at) SELECT 1000 + i, 'P' || i, 1 FROM (${each})`,
      `INSERT INTO users(id,public_id,status,created_at,updated_at) SELECT 'u' || i, p, 'active', 1, 1 FROM (${each})`,
      `INSERT INTO game_accounts(id,user_id,region,account_id,slot,is_primary,tracked_account_id,verified_at,created_at)
        SELECT 'g' || i, 'u' || i, 'eu', 1000 + i, 1, 1, 1000 + i, 1, 1 FROM (${each})`,
      `UPDATE user_profiles SET display_name = 'Person ' || user_id WHERE user_id IN (SELECT 'u' || i FROM (${each}))`,
      `UPDATE user_privacy SET level = 'friends' WHERE category = 'stats' AND user_id IN (SELECT 'u' || i FROM (${each}))`,
    ].map((sql) => DB.prepare(sql).bind(list)));
  }
  // `total` battles of each of the players, `perDay` a day back from now, and their counters.
  async function battles(ids, total, perDay) {
    for (let at = 0; at < ids.length; at += 10) {
      const list = JSON.stringify(ids.slice(at, at + 10));
      await DB.batch([DB.prepare(`WITH RECURSIVE n(k) AS (SELECT 0 UNION ALL SELECT k + 1 FROM n WHERE k < ?1 - 1),
          p(i) AS (SELECT value FROM json_each(?2))
        INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
        SELECT 1000 + i, (SELECT value FROM json_each(?3) WHERE key = (k * 7) % 60), ?4 - 120 - k * ${DAY} / ?5, 1, k % 2, 1 - k % 2,
          900 + (k * 37) % 1800, k % 4, k % 3, (k * 13) % 80, k % 2, 500 + k % 700, ?4 - 90 - k * ${DAY} / ?5, 'api', 'final' FROM p, n`)
        .bind(total, list, JSON.stringify(tanks), T, perDay),
      DB.prepare('UPDATE players SET rec_battles = ?1, rec_records = ?1, rec_single = ?1 WHERE account_id IN (SELECT 1000 + value FROM json_each(?2))')
        .bind(total, list)]);
    }
  }
  // Everybody of the list plays one more battle, as the poll stores it: their sums go out of date.
  let played = 0;
  async function play(ids) {
    const list = JSON.stringify(ids);
    played++;
    await DB.batch([
      DB.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
        SELECT 1000 + value, ${tanks[0]}, ?1, 1, 1, 0, 1500, 1, 1, 0, 1, 800, ?2, 'api', 'final' FROM json_each(?3)`).bind(T - 110 + played, T, list),
      DB.prepare('UPDATE players SET rec_battles = rec_battles + 1, rec_records = rec_records + 1, rec_single = rec_single + 1 WHERE account_id IN (SELECT 1000 + value FROM json_each(?))').bind(list),
    ]);
  }

  // 200 friends of 20 to 40 battles a day, 32 days of them: older ones cost the ratings nothing.
  const friends = Array.from({ length: 200 }, (_, k) => 1000 + k);
  const senders = Array.from({ length: 5 }, (_, k) => 2000 + k);
  await people([...friends, ...senders]);
  for (const perDay of [20, 30, 40]) await battles(friends.filter((i) => 20 + 10 * (i % 3) === perDay), 32 * perDay, perDay);

  const viewers = [];
  let next = 1;
  for (const [history, total, perDay] of HISTORIES) {
    for (const count of FRIENDS) {
      const i = next++;
      await people([i]);
      await battles([i], total, perDay);
      await run(`INSERT INTO tank_snapshots(account_id,tank_id,battles,wins,losses,damage,spotted,frags,def,survived,xp)
        SELECT ?1, value, 100, 50, 50, 150000, 100, 90, 40, 30, 70000 FROM json_each(?2)`, 1000 + i, JSON.stringify(tanks));
      if (count) {
        await run(`INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at,accepted_at)
          SELECT min(?1, 'u' || value), max(?1, 'u' || value), 'accepted', ?1, 1, 1, 1 FROM json_each(?2)`, 'u' + i, JSON.stringify(friends.slice(0, count)));
      }
      viewers.push({ i, history, total, perDay, count, friends: friends.slice(0, count), cookie: (await issueSession(env, 'u' + i)).split(';')[0] });
    }
  }
  await run('DELETE FROM notifications');

  // Sums of everybody as current ones, without a budget: only those missing or out of date are computed.
  const everybody = JSON.stringify([...viewers.map((v) => v.i), ...friends]);
  async function refreshAll() {
    const { results } = await DB.prepare(`SELECT value AS i FROM json_each(?) WHERE NOT EXISTS
      (SELECT 1 FROM game_ratings r WHERE r.game_id = 'g' || value AND r.stale = 0)`).bind(everybody).all();
    for (let at = 0; at < results.length; at += MAX_GAMES) {
      const games = results.slice(at, at + MAX_GAMES).map(({ i }) => ({ id: 'g' + i, account_id: 1000 + i, user_id: 'u' + i }));
      await refreshRatings({ DB }, null, games, T);
    }
  }

  // ------------------------------------------------------------------ the requests of one opening

  async function ask(viewer, counted, path) {
    const from = counted.log.length;
    const calls = counted.calls;
    const pending = [];
    const res = await worker.fetch(new Request(origin + path, { headers: { Cookie: viewer.cookie, 'CF-Connecting-IP': '203.0.113.9' } }),
      { ...env, DB: counted }, { waitUntil: (p) => pending.push(p) });
    const json = await res.json();
    await Promise.all(pending);
    assert.equal(res.status, 200, `${path}: ${res.status} ${JSON.stringify(json)}`);
    const own = counted.log.slice(from);
    const sum = (list, key) => list.reduce((n, s) => n + s[key], 0);
    // As charge() of quota.js: a place in the budget or a kept sum costs at least 1000 rows.
    const heavy = own.some((s) => (/SELECT \?4, \?5, e\.rows/.test(s.sql) && s.changes) || /INSERT INTO progress_weeks/.test(s.sql));
    const charged = Math.max(sum(own.filter((s) => !isCharge(s.sql)), 'read'), heavy ? 1000 : 0);
    return { json, read: sum(own, 'read'), written: sum(own, 'written') + (charged < 5000 ? charged / 5000 : 0), calls: counted.calls - calls, charged };
  }

  const midnight = T - (T % DAY);
  const session = ['session', () => '/api/auth/session'];
  const frame = [session,
    ['profile', () => '/api/me/profile'],
    ['games', () => '/api/me/games'],
    session,
    ['social/summary', () => '/api/me/social/summary'],
    ['stats (last 100)', (g) => `/api/me/stats?game=${g}`],
    ['lifetime', (g) => `/api/me/lifetime?game=${g}`]];
  const progress = ['achievements', (g) => `/api/me/achievements?game=${g}`];
  const PAGES = {
    before: [...frame,
      ['stats 30 d daily', (g) => `/api/me/stats?game=${g}&from=${T + 1 - 30 * DAY}&to=${T + 1}&daily=1`],
      ['stats 30 d before', (g) => `/api/me/stats?game=${g}&from=${T + 1 - 60 * DAY}&to=${T + 1 - 30 * DAY}`],
      ['battles', (g) => `/api/me/battles?game=${g}&limit=8`],
      progress],
    after: [...frame,
      ['stats today', (g) => `/api/me/stats?game=${g}&from=${midnight}&to=${T + 1}`],
      ['battles', (g) => `/api/me/battles?game=${g}&limit=7`],
      progress,
      ['ratings/friends', () => '/api/me/ratings/friends']],
  };

  const total = () => ({ read: 0, written: 0, calls: 0, charged: 0 });
  const add = (sum, one) => { for (const k of Object.keys(sum)) sum[k] += one[k]; return sum; };
  async function open(viewer, page, counted = counting(DB), detail) {
    const sum = total();
    let unread = 0;
    for (const [name, path] of [...PAGES[page], ...(page === 'after' ? [['notifications', () => '/api/me/notifications']] : [])]) {
      if (name === 'notifications' && !unread) continue;
      const one = await ask(viewer, counted, path(1000 + viewer.i));
      if (name === 'social/summary') unread = one.json.unread;
      if (name === 'ratings/friends') assert.equal(one.json.rows.length, viewer.count + 1);
      detail?.push([name, one]);
      add(sum, one);
    }
    return { ...sum, unread };
  }
  const clear = () => run('DELETE FROM auth_limits');

  // ------------------------------------------------------------------ measure

  await refreshAll();
  // The first counting of the progress of the whole history is paid once, not at every opening.
  for (const v of viewers) await ask(v, counting(DB), `/api/me/achievements?game=${1000 + v.i}`);

  const openings = [];
  const requests = {};
  const result = [];
  for (const v of viewers) {
    const one = { viewer: v };
    for (const state of ['warm', 'cold']) {
      for (const page of ['before', 'after']) {
        await clear();
        if (state === 'cold') await play([v.i, ...v.friends]);
        const detail = [];
        one[`${state} ${page}`] = await open(v, page, counting(DB), detail);
        if (v.count === 200) {
          const used = {};
          for (const [name, cost] of detail) {
            const label = name === 'session' ? 'session (x2)' : name;
            add(used[label] ??= total(), cost);
          }
          for (const [name, cost] of Object.entries(used)) {
            (requests[`${v.history} ${name}`] ??= {})[`${state} ${page}`] = `${cost.read}/${Math.round(cost.written * 10) / 10}/${cost.calls}`;
          }
        }
      }
      // Everything counted again, the viewer's progress included.
      if (state === 'cold') {
        await refreshAll();
        await clear();
        await ask(v, counting(DB), `/api/me/achievements?game=${1000 + v.i}`);
      }
    }
    result.push(one);
  }
  const short = (c) => `${c.read}/${Math.round(c.written * 10) / 10}/${c.calls}`;
  console.log('One opening, 200 friends, by request: rows read / written / D1 calls');
  console.table(requests);
  console.log('One whole opening: rows read / written / D1 calls, no unread notifications');
  for (const r of result) {
    openings.push({ history: r.viewer.history, friends: r.viewer.count, 'warm before': short(r['warm before']), 'warm after': short(r['warm after']),
      'cold before': short(r['cold before']), 'cold after': short(r['cold after']) });
  }
  console.table(openings);

  // --- five unread notifications -----------------------------------------------------------------
  const unread = [];
  for (const v of viewers.filter((x) => x.count === 20)) {
    await run('DELETE FROM notifications');
    await run(`INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at)
      SELECT min(?1, 'u' || value), max(?1, 'u' || value), 'pending', 'u' || value, ?3, ?3 FROM json_each(?2)`, 'u' + v.i, JSON.stringify(senders), T - 60);
    const out = { history: v.history };
    for (const page of ['before', 'after']) {
      await clear();
      const cost = await open(v, page);
      assert.equal(cost.unread, 5);
      out[`${page}, 5 unread`] = short(cost);
    }
    unread.push(out);
    await run(`DELETE FROM friendships WHERE status = 'pending'`);
  }
  console.log('20 friends, warm, with 5 unread notifications (their own request included after)');
  console.table(unread);
  await run('DELETE FROM notifications');

  // --- ten openings in a row, nothing changed ----------------------------------------------------
  const inARow = [];
  for (const v of viewers.filter((x) => x.count === 200)) {
    const out = { history: v.history };
    for (const page of ['before', 'after']) {
      await clear();
      const counted = counting(DB);
      const sum = total();
      for (let k = 0; k < 10; k++) add(sum, await open(v, page, counted));
      out[`10x ${page}`] = short(sum);
      const gets = PAGES[page].filter(([name]) => name !== 'session').length;
      assert.ok(10 * gets <= READS_A_MINUTE, `10 openings are ${10 * gets} reads`);
    }
    inARow.push(out);
  }
  console.log('Ten openings in a row, 200 friends, nothing changed');
  console.table(inARow);

  // --- the card asks again while the answer says `updating`, as «Рейтинги» does ------------------
  const catchUp = [];
  // One visit of the section: reads until the answer is current or the repeats of the visit are over.
  async function visit(v) {
    const counted = counting(DB); // fresh: the frozen clock would run into the 120 reads of a minute
    const sum = total();
    let asked = 0;
    let updating = true;
    while (updating && asked <= MOST_REPEATS) {
      const one = await ask(v, counted, '/api/me/ratings/friends');
      updating = one.json.updating;
      asked++;
      add(sum, one);
    }
    return { history: v.history, friends: v.count, requests: asked, 'rows read': sum.read, written: Math.round(sum.written), charged: sum.charged, 'still updating': updating };
  }
  let later;
  for (const v of viewers.filter((x) => x.count === 20 || (x.count === 200 && x.history === 'big'))) {
    await refreshAll();
    await clear();
    await ask(v, counting(DB), `/api/me/achievements?game=${1000 + v.i}`);
    await play([v.i, ...v.friends]);
    const first = await visit(v);
    catchUp.push({ visit: 'first', ...first });
    assert.ok(first['rows read'] <= LIMITS.catchUp, `${first['rows read']} rows until current`);
    // The next opening of the same day, with the counters of the budget kept.
    if (first['still updating']) {
      later = await visit(v);
      catchUp.push({ visit: 'next', ...later });
      later.more = Math.floor((USER_READS - first.charged) / later.charged);
    }
  }
  console.log(`GET ratings/friends repeated while «updating» (at most ${MOST_REPEATS} repeats, half of the budget is ${HALF})`);
  console.table(catchUp);
  console.log(`After the first visit, ${later.more} more such visits use up the ${USER_READS} rows of the person`);

  // --- shares of the daily limits ----------------------------------------------------------------
  const percent = (rows) => +(100 * rows / USER_READS).toFixed(2);
  const shares = [];
  for (const r of result.filter((x) => x.viewer.count !== 3)) {
    for (const state of ['warm', 'cold']) {
      const [before, after] = [r[`${state} before`], r[`${state} after`]];
      shares.push({ history: r.viewer.history, friends: r.viewer.count, state,
        '1 opening % before': percent(before.charged), '1 opening % after': percent(after.charged),
        [`${PER_DAY} % before`]: percent(PER_DAY * before.charged), [`${PER_DAY} % after`]: percent(PER_DAY * after.charged),
        'people/day before': Math.floor(FREE_READS / (PER_DAY * before.read)), 'people/day after': Math.floor(FREE_READS / (PER_DAY * after.read)) });
    }
  }
  console.log(`Share of the ${USER_READS} rows of one person (charged) and people with ${PER_DAY} openings in ${FREE_READS} rows of D1 Free`);
  console.table(shares);

  // --- thresholds ----------------------------------------------------------------------------------
  for (const r of result) {
    const label = `${r.viewer.history}, ${r.viewer.count} friends`;
    assert.ok(PER_DAY * r['warm after'].charged <= LIMITS.warmDay, `${label}: ${PER_DAY} warm openings charge ${PER_DAY * r['warm after'].charged}`);
    assert.ok(PER_DAY * r['cold after'].charged <= LIMITS.coldDay, `${label}: ${PER_DAY} cold openings charge ${PER_DAY * r['cold after'].charged}`);
    assert.ok(r['cold after'].read <= LIMITS.coldOpening, `${label}: ${r['cold after'].read} rows in a cold opening`);
  }
  for (const v of viewers.filter((x) => x.count === 200)) {
    await refreshAll();
    await clear();
    const one = await ask(v, counting(DB), '/api/me/ratings/friends');
    assert.equal(one.json.updating, false);
    assert.ok(one.read <= LIMITS.ratingWarm, `${one.read} rows of a ready rating`);
  }
  console.log('All thresholds hold.');
} finally {
  await mf.dispose();
}
