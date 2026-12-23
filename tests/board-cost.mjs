// What the rating of all players costs (Phase 07.3), and the CPU of every request that shows ratings.
// It fails when a threshold of the plan is missed. Usage: node tests/board-cost.mjs <path-to-miniflare>,
// about a minute, with nothing else running. Rows are those that the local D1 reports, without the two
// of the session. CPU is measured on this computer over answers of D1 recorded in their transport form;
// Cloudflare was about five times slower in 07.2. Nothing here measures Cloudflare itself.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { issueSession } from '../worker/src/sessions.js';
import { refreshMembers } from '../worker/src/members.js';
import { counter } from '../worker/src/auth/guard.js';
import { EDITION, MAX_GAMES, dayOf } from '../worker/src/ratings.js';

const LIMITS = {
  perMember: 10, // rows read per member with ready sums
  limitRows: 5, // rows of auth_limits per request
  visits: 50, // of the rating of all players with 1000 members, all out of date, that leave the own pages open
  search: 8, // rows per member for one search of the cron step
  // Median of a whole request on this computer. It only guards against getting slower: eight games a
  // request took 1.3 here and were too slow on Cloudflare. Whether a pack fits there, staging decides.
  cpuMs: 1.2,
};
const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const origin = 'https://app.test';
const DAY = 86400;
// Late in the day of UTC, when the windows hold the most battles.
const time = Math.floor(Date.now() / 1000 / DAY) * DAY + DAY - 900;
let clock = time;
Date.now = () => clock * 1000;
// Without a charge by chance, except where the most a request can write is counted.
let chance = 0.999999;
Math.random = () => chance;
const tanks = Object.keys(JSON.parse(readFileSync(new URL('../docs/data/expected.json', import.meta.url))).data).slice(0, 60).map(Number);

try {
  const DB = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  await DB.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all().map(({ sql }) => DB.prepare(sql)));
  schema.close();
  const env = { DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40) };
  const run = (...sql) => DB.batch(sql.map((x) => DB.prepare(x)));
  const N = (from, to) => `WITH RECURSIVE n(i) AS (SELECT ${from} UNION ALL SELECT i + 1 FROM n WHERE i < ${to})`;
  const game = (i) => `printf('%08x-1111-4000-8000-000000000000', ${i})`;
  const ready = (from, to) => run(`INSERT OR REPLACE INTO game_ratings(account_id, game_id, stale, edition, day, last_ts,
      ${['d7', 'd30', 'b100'].flatMap((w) => ['battles', 'wins', 'damage', 'spotted', 'frags', 'def', 'survived', 'xp', 'wn8'].map((c) => `${w}_${c}`)).join(',')})
    ${N(from, to)} SELECT 100000 + i, ${game('i')}, 0, '${EDITION}', ${dayOf(time)}, ${dayOf(time) - 60},
      ${Array(3).fill('100, 53 + i % 7, 187654.0 + i * 7 % 1000, 120, 97, 4321, 33, 71234.5, 1234.56789012 + i * 13 % 977').join(', ')} FROM n`);
  // People i = from..to, everything open, members with ready sums.
  async function people(from, to) {
    await run(`INSERT INTO users(id,public_id,status,created_at,updated_at) ${N(from, to)} SELECT 'u' || i, printf('%08x-0000-4000-8000-000000000000', i), 'active', 1, 1 FROM n`,
      "UPDATE user_profiles SET display_name = 'Person ' || user_id WHERE display_name IS NULL",
      "UPDATE user_privacy SET level = CASE category WHEN 'leaderboard' THEN 'public' ELSE 'friends' END WHERE category IN ('stats','profile','games','friends','leaderboard')",
      `INSERT INTO players(account_id,nickname,added_at) ${N(from, to)} SELECT 100000 + i, 'P' || i, 1 FROM n`,
      `INSERT INTO game_accounts(id,user_id,region,account_id,slot,tracked_account_id,verified_at,created_at) ${N(from, to)}
        SELECT ${game('i')}, 'u' || i, 'eu', 100000 + i, 1, 100000 + i, 1, 1 FROM n`);
    await ready(from, to);
  }
  // 1400 battles, 40 a day, for each of the first forty.
  async function busy() {
    for (let i = 1; i <= 40; i += 10) {
      await DB.prepare(`WITH RECURSIVE n(k) AS (SELECT 0 UNION ALL SELECT k + 1 FROM n WHERE k < 1399), p(i) AS (SELECT ?1 UNION ALL SELECT i + 1 FROM p WHERE i < ?1 + 9)
        INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
        SELECT 100000 + i, (SELECT value FROM json_each(?2) WHERE key = (k * 7) % 60), ?3 - 60 - k * 2160, 1, k % 2, 1 - k % 2,
          900 + (k * 37 + i) % 1800, k % 4, k % 3, (k * 13) % 80, k % 2, 500 + k % 700, ?3, 'api', 'final' FROM p, n`)
        .bind(i, JSON.stringify(tanks), time).run();
    }
    await run('UPDATE players SET rec_records = 1400 WHERE account_id <= 100040');
    await ready(1, 40);
  }

  // Records every answer of D1 as it travels, and its rows.
  const pack = (r) => { const columns = Object.keys(r.results[0] ?? {}); return { ...r, results: { columns, rows: r.results.map((x) => columns.map((c) => x[c])) } }; };
  const unpack = (r) => ({ ...r, results: r.results.rows.map((row) => Object.fromEntries(row.map((cell, i) => [r.results.columns[i], cell]))) });
  let tape = [];
  let log = [];
  const record = (list, results) => {
    tape.push(JSON.stringify(results.map(pack)));
    results.forEach((r, i) => log.push({ sql: list[i].sql, read: r.meta.rows_read, written: r.meta.rows_written }));
    return results;
  };
  const taped = (sql, inner) => {
    const s = { sql, inner, bind: (...args) => taped(sql, inner.bind(...args)) };
    s.all = s.run = async () => record([s], [await inner.all()])[0];
    s.first = async (column) => { const row = (await s.all()).results[0] ?? null; return row && column ? row[column] : row; };
    return s;
  };
  const recorder = { prepare: (sql) => taped(sql, DB.prepare(sql)), batch: async (list) => record(list, await DB.batch(list.map((s) => s.inner))) };
  let at = 0;
  const play = async (list) => { JSON.stringify(list.map(({ sql, params }) => ({ sql, params }))); return JSON.parse(tape[at++]).map(unpack); };
  const played = (sql, params = []) => {
    const s = { sql, params, bind: (...args) => played(sql, args) };
    s.all = s.run = async () => (await play([s]))[0];
    s.first = async (column) => { const row = (await s.all()).results[0] ?? null; return row && column ? row[column] : row; };
    return s;
  };

  await people(1, 100);
  await busy();
  const cookie = (await issueSession(env, 'u1')).split(';')[0];
  const request = (path) => new Request(origin + path, { headers: { Cookie: cookie, 'CF-Connecting-IP': '203.0.113.9' } });
  const rows = [];
  async function measure(label, path, { stale = 0, cpu = true } = {}) {
    await run('UPDATE game_ratings SET stale = 0', `UPDATE game_ratings SET stale = 1 WHERE account_id BETWEEN 100001 AND ${100_000 + stale}`);
    tape = [];
    log = [];
    const res = await worker.fetch(request(path), { ...env, DB: recorder }, {});
    const text = await res.text();
    assert.equal(res.status, 200, text);
    const own = log.filter(({ sql }) => !/\bsessions\b/.test(sql));
    const sum = (list, key) => list.reduce((n, r) => n + r[key], 0);
    const out = { json: JSON.parse(text), read: sum(own, 'read'), written: sum(own, 'written'), limits: sum(own.filter(({ sql }) => /^\s*(INSERT INTO|UPDATE) auth_limits/.test(sql)), 'written') };
    assert.equal(out.json.updating, stale > MAX_GAMES);
    const row = { request: label, read: out.read, written: out.written, KB: +(text.length / 1024).toFixed(1) };
    if (cpu) {
      const blocks = [];
      for (let block = 0; block < 16; block++) {
        const before = process.cpuUsage();
        for (let i = 0; i < 200; i++) {
          at = 0;
          // Another object each time: nothing may be remembered from the request before.
          const r = await worker.fetch(request(path), { ...env, DB: { prepare: (sql) => played(sql), batch: play } }, {});
          assert.equal(r.status, 200);
          await r.text();
        }
        const { user, system } = process.cpuUsage(before);
        blocks.push((user + system) / 200_000);
      }
      const sorted = blocks.slice(4).sort((a, b) => a - b); // the first ones warm up
      Object.assign(row, { 'CPU best, ms': +sorted[0].toFixed(2), 'CPU median, ms': +sorted[6].toFixed(2) });
      assert.ok(sorted[6] <= LIMITS.cpuMs, `${label}: ${sorted[6]} ms`);
    }
    rows.push(row);
    return out;
  }

  const GLOBAL = '/api/me/ratings/global?window=d30&sort=wn8';
  let members = 100;
  for (const size of [100, 400, 1000]) {
    if (size > members) await people(members + 1, size);
    members = size;
    const ready_ = await measure(`all players, ${size} members, ready`, GLOBAL, { cpu: size > 100 });
    assert.equal(ready_.json.rows.length, 100);
    assert.ok(ready_.read <= LIMITS.perMember * size, `${ready_.read} rows for ${size} members`);
    rows.at(-1)['read per member'] = +(ready_.read / size).toFixed(2);
    // Every window and sort costs the same.
    for (const w of ['d7', 'd30', 'b100']) for (const s of ['wn8', 'winrate', 'damage', 'battles']) {
      const r = await measure('', `/api/me/ratings/global?window=${w}&sort=${s}`, { cpu: false });
      rows.pop();
      assert.ok(r.read <= LIMITS.perMember * size, `${w} ${s}: ${r.read} rows for ${size} members`);
    }
    chance = 0;
    const most = await measure(`all players, ${size} members, ${MAX_GAMES} of 40 refreshed`, GLOBAL, { stale: 40, cpu: false });
    chance = 0.999999;
    assert.ok(most.limits <= LIMITS.limitRows, `${most.limits} rows of limits`);
    if (size > 100) await measure(`the same, without a charge by chance`, GLOBAL, { stale: 40 });
    // The cron step: a search that finds nothing, and a pack.
    for (const stale of [0, 40]) {
      await run('UPDATE game_ratings SET stale = 0', `UPDATE game_ratings SET stale = 1 WHERE account_id BETWEEN 100001 AND ${100_000 + stale}`, "DELETE FROM meta WHERE key = 'rating_cron'");
      log = [];
      await refreshMembers({ ...env, DB: recorder, RATING_CRON: 'enabled' }, time, () => {});
      const read = log.reduce((n, r) => n + r.read, 0);
      rows.push({ request: `cron step, ${size} members, ${stale ? `${MAX_GAMES} computed` : 'nothing to do'}`, read, written: log.reduce((n, r) => n + r.written, 0) });
      if (!stale) assert.ok(read <= LIMITS.search * size + 20, `${read} rows for a search`);
    }
  }

  // The requests of 07.2, whose CPU is measured here the same way.
  await run(`INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at,accepted_at) ${N(2, 201)} SELECT min('u1','u'||i), max('u1','u'||i), 'accepted', 'u1', 1, 1, 1 FROM n`,
    `INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at,accepted_at) ${N(3, 201)} SELECT min('u2','u'||i), max('u2','u'||i), 'accepted', 'u2', 1, 1, 1 FROM n`);
  const FRIENDS = '/api/me/ratings/friends';
  const PAGE = '/api/me/social/friends/00000002-0000-4000-8000-000000000000';
  await measure('200 friends, ready', FRIENDS);
  await measure(`200 friends, ${MAX_GAMES} of 40 refreshed`, FRIENDS, { stale: 40 });
  await measure('friend page with a list of 200, ready', PAGE);
  await measure('friend page, both sums refreshed', PAGE, { stale: 2 });
  // A long stay on the rating of all players: everybody else is out of date again before every request,
  // and the ones with the most battles come first. The viewer's own statistics must stay open. Once in
  // one isolate and once with a new one for every request, which remembers nothing. A new isolate does
  // not know of a used-up budget either, so the row in D1 counts.
  clock = time - 40_000;
  const daily = await counter(env, 'reads:user', 'u1');
  const spent = async () => (await DB.prepare('SELECT hits FROM auth_limits WHERE bucket = ?').bind(daily.bucket).first('hits')) ?? 0;
  const newIsolate = () => ({ prepare: (sql) => DB.prepare(sql), batch: (list) => DB.batch(list) });
  const isolate = newIsolate();
  for (const [label, next] of [['one isolate', () => isolate], ['a new isolate each time', newIsolate]]) {
    await run('DELETE FROM auth_limits', `UPDATE sessions SET last_seen_at = ${clock}, issued_at = ${clock}`);
    let visits = 0;
    let others = 0;
    for (; visits < 500 && await spent() < daily.max; visits++) {
      await run('UPDATE game_ratings SET stale = 1 WHERE account_id <> 100001', 'UPDATE game_ratings SET day = 0 WHERE account_id BETWEEN 100002 AND 100040');
      clock += 1;
      const DBofVisit = next();
      const visit = await worker.fetch(request(GLOBAL), { ...env, DB: DBofVisit }, {});
      assert.equal(visit.status, 200);
      assert.equal((await visit.json()).updating, true);
      if ((await DB.prepare('SELECT count(*) n FROM game_ratings WHERE stale = 0').first('n')) > 1) others++;
      if (await spent() >= daily.max) break;
      const statistics = await worker.fetch(request('/api/me/stats?game=100001&n=100'), { ...env, DB: DBofVisit }, {});
      assert.equal(statistics.status, 200);
      await statistics.text();
    }
    console.log('A long stay with 1000 stale members, %s: %d requests refresh others, the own statistics answer after %d', label, others, visits);
    assert.ok(visits >= LIMITS.visits, `the own pages close after ${visits} requests`);
  }
  console.table(rows);
  console.log('All thresholds hold.');
} finally {
  await mf.dispose();
}
