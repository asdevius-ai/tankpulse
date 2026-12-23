// What the friends rating and the friend page cost (Phase 07.2), with the thresholds of the plan: it
// fails when one is missed. Usage: node tests/friends-cost.mjs <path-to-miniflare>, about a minute.
// Rows are those that the local D1 reports, without the two of the session. The CPU of these requests
// is in tests/board-cost.mjs. Nothing here measures Cloudflare itself.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { issueSession } from '../worker/src/sessions.js';
import { HALF } from '../worker/src/auth/quota.js';
import { EDITION, MAX_GAMES, dayOf } from '../worker/src/ratings.js';

const LIMITS = {
  rating: 1760, // rows read for 200 friends with ready sums: the search for stale rows is part of it
  firstVisits: 530_000, // rows of one viewer of 200 friends until nothing is out of date, or until half of the budget
    // is used: that half, one refresh of the busiest and the reading of the table
  page: 50, // the friend page without the list of friends: rights are part of each statement
  list: 1600, // the same with a list of 200 people
  limitRows: 5, // rows of auth_limits per request
};
const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const origin = 'https://app.test';
const DAY = 86400;
// Late in the day of UTC, when 7 and 30 days hold the most battles: the numbers must not depend on
// the hour of the run.
const realNow = Date.now;
const late = DAY * 1000 - 15 * 60_000 - (realNow() % (DAY * 1000));
Date.now = () => realNow() + late;
// The budget charges a small read by chance. Never while rows read are compared, always in the first
// visits, which so show the most a request can write.
let chance = 0.999999;
Math.random = () => chance;
const tanks = Object.keys(JSON.parse(readFileSync(new URL('../docs/data/expected.json', import.meta.url))).data).slice(0, 60).map(Number);

function counting(DB) {
  const log = [];
  const note = (sql, r) => { log.push({ sql, result: r, read: r.meta.rows_read, written: r.meta.rows_written }); return r; };
  const statement = (sql, inner) => ({
    sql, inner,
    bind: (...args) => statement(sql, inner.bind(...args)),
    all: async () => note(sql, await inner.all()),
    run: async () => note(sql, await inner.run()),
    first: async (column) => { const row = note(sql, await inner.all()).results[0] ?? null; return row && column ? row[column] : row; },
  });
  return { log, prepare: (sql) => statement(sql, DB.prepare(sql)),
    batch: async (list) => (await DB.batch(list.map((s) => s.inner))).map((r, i) => note(list[i].sql, r)) };
}

try {
  const DB = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  await DB.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all().map(({ sql }) => DB.prepare(sql)));
  schema.close();
  const env = { DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40) };
  const time = Math.floor(Date.now() / 1000);

  // People i = from.. with two linked games each. Their ids sort on both sides of the viewers' ids.
  const id = (i) => `${i % 2 ? 'a' : 'z'}${i}`;
  const uid = (e) => `(CASE WHEN (${e}) % 2 THEN 'a' ELSE 'z' END || (${e}))`;
  const publicId = (i) => `${i.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
  const N = (from, count) => `WITH RECURSIVE n(i) AS (SELECT ${from} UNION ALL SELECT i + 1 FROM n WHERE i < ${from + count - 1})`;
  const run = (...sql) => DB.batch(sql.map((x) => DB.prepare(x)));
  async function people(from, count, open) {
    await run(
      `INSERT INTO users(id,public_id,status,created_at,updated_at) ${N(from, count)}
        SELECT ${uid('i')}, printf('%08x-0000-4000-8000-000000000000', i), 'active', 1, 1 FROM n`,
      `UPDATE user_profiles SET display_name = 'Person ' || user_id, bio = 'Synthetic' WHERE display_name IS NULL`,
      `UPDATE user_privacy SET level = 'friends' WHERE category IN (${open.map((c) => `'${c}'`).join(',')})
        AND user_id IN (${N(from, count)} SELECT ${uid('i')} FROM n)`,
      ...[0, 1].flatMap((second) => [
        `INSERT INTO players(account_id,nickname,added_at) ${N(from, count)} SELECT ${second ? 500_000 : 100_000} + i, 'P' || i, 1 FROM n`,
        `INSERT INTO game_accounts(id,user_id,region,account_id,slot,tracked_account_id,verified_at,created_at) ${N(from, count)}
          SELECT 'g${second}-' || i, ${uid('i')}, 'eu', ${second ? 500_000 : 100_000} + i, ${second + 1}, ${second ? 500_000 : 100_000} + i, 1, 1 FROM n`,
      ]));
  }
  const edges = (who, from, count, status = 'accepted', sender = 'viewer') => run(`INSERT INTO friendships
      (user_lo,user_hi,status,requested_by,created_at,updated_at,accepted_at,declined_at,retry_after) ${N(from, count)}
    SELECT min('${who}', ${uid('i')}), max('${who}', ${uid('i')}), '${status}', ${sender === 'viewer' ? `'${who}'` : uid('i')}, 1, 1,
      ${status === 'accepted' ? 1 : 'NULL'}, ${status === 'declined' ? 1 : 'NULL'}, ${status === 'declined' ? 1 : 'NULL'} FROM n`);
  // Sums that are current, as after a refresh today.
  const ready = (from, count) => run(`INSERT OR REPLACE INTO game_ratings(account_id, game_id, stale, edition, day, last_ts,
      ${['d7', 'd30', 'b100'].flatMap((w) => ['battles', 'wins', 'damage', 'spotted', 'frags', 'def', 'survived', 'xp', 'wn8'].map((c) => `${w}_${c}`)).join(',')})
    ${N(from, count)} SELECT 100000 + i, 'g0-' || i, 0, '${EDITION}', ${dayOf(time)}, ${dayOf(time) - 60},
      ${Array(3).fill('100, 53 + i % 7, 187654.0 + i, 120, 97, 4321, 33, 71234.5, 1234.56789012 + i').join(', ')} FROM n`);
  async function battles(from, count, total, perDay) {
    for (let i = from; i < from + count; i += 10) {
      await DB.prepare(`WITH RECURSIVE n(k) AS (SELECT 0 UNION ALL SELECT k + 1 FROM n WHERE k < ?1 - 1),
          p(i) AS (SELECT ?2 UNION ALL SELECT i + 1 FROM p WHERE i < ?3)
        INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
        SELECT 100000 + i, (SELECT value FROM json_each(?4) WHERE key = (k * 7) % 60), ?5 - 60 - k * ${DAY} / ?6, 1, k % 2, 1 - k % 2,
          900 + (k * 37) % 1800, k % 4, k % 3, (k * 13) % 80, k % 2, 500 + k % 700, ?5, 'api', 'final' FROM p, n`)
        .bind(total, i, Math.min(i + 9, from + count - 1), JSON.stringify(tanks), time, perDay).run();
    }
    await run(`UPDATE players SET rec_records = ${total} WHERE account_id BETWEEN ${100_000 + from} AND ${100_000 + from + count - 1}`);
  }
  async function viewer(name) {
    await run(`INSERT INTO users(id,public_id,status,created_at,updated_at) VALUES ('${name}','${crypto.randomUUID()}','active',1,1)`);
    return { id: name, cookie: (await issueSession(env, name)).split(';')[0] };
  }

  let at = time;
  async function ask(who, path) {
    const counted = counting(DB);
    const clock = Date.now;
    Date.now = () => at * 1000;
    try {
      const res = await worker.fetch(new Request(`${origin}/api/me/${path}`, { headers: { Cookie: who.cookie, 'CF-Connecting-IP': '203.0.113.9' } }),
        { ...env, DB: counted }, {});
      const json = await res.json();
      // The session is not part of the route.
      const log = counted.log.filter(({ sql }) => !/\bsessions\b/.test(sql));
      const sum = (list, key) => list.reduce((n, r) => n + r[key], 0);
      const limits = log.filter(({ sql }) => /^\s*(INSERT INTO|UPDATE) (auth_limits|audit_logs)/.test(sql));
      return { status: res.status, json, log: counted.log, read: sum(log, 'read'), written: sum(log, 'written'), limits: sum(limits, 'written'),
        statements: log.map(({ sql, read }) => [sql.replace(/\s+/g, ' ').slice(0, 50), read]) };
    } finally {
      Date.now = clock;
    }
  }
  const rows = [];
  const note = (label, r) => { rows.push({ request: label, read: r.read, written: r.written, KB: +(JSON.stringify(r.json).length / 1024).toFixed(1) }); return r; };
  const all = ['stats', 'games', 'profile', 'friends'];

  // --- ready sums ------------------------------------------------------------------------------
  await people(1, 200, all);
  await ready(1, 200);
  const main = await viewer('m');
  await edges('m', 1, 200);
  const alone = note('rating, 200 friends, ready sums', await ask(main, 'ratings/friends'));
  if (process.argv.includes('-v')) console.log(alone.statements);
  assert.equal(alone.status, 200);
  assert.deepEqual([alone.json.rows.length, alone.json.updating], [201, false]);
  assert.ok(alone.read <= LIMITS.rating, `${alone.read} rows read`);

  // Other people, requests that wait and requests that were declined.
  await people(1000, 600, all);
  await ready(1000, 600);
  await run(`INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at,accepted_at) ${N(1000, 599)}
    SELECT min(${uid('i')}, ${uid('i + 1')}), max(${uid('i')}, ${uid('i + 1')}), 'accepted', ${uid('i')}, 1, 1, 1 FROM n`);
  assert.equal((await ask(main, 'ratings/friends')).read, alone.read, 'the cost grows with strangers');
  await edges('m', 1000, 30, 'pending');
  await edges('m', 1100, 100, 'pending', 'other');
  const busy = note('the same with 130 open requests', await ask(main, 'ratings/friends'));
  assert.ok(busy.read <= LIMITS.rating, `${busy.read} rows read`);

  // --- the friend page ---------------------------------------------------------------------------
  // The friend 1 has 200 friends besides the viewer's: 60 of them are known to the viewer.
  await edges(id(1), 2, 59);
  await edges(id(1), 1100, 139);
  const page = note('friend page with a list of 200', await ask(main, 'social/friends/' + publicId(1)));
  if (process.argv.includes('-v')) console.log(page.statements);
  assert.equal(page.json.friends.length, 198);
  assert.ok(page.read <= LIMITS.list, `${page.read} rows read`);
  await run(`UPDATE user_privacy SET level = 'private' WHERE category = 'friends' AND user_id = '${id(1)}'`);
  const short = note('friend page, list closed', await ask(main, 'social/friends/' + publicId(1)));
  assert.equal(short.json.friends, null);
  assert.ok(short.json.stats && short.json.bio && short.json.games.length === 2);
  assert.ok(short.read <= LIMITS.page, `${short.read} rows read`);

  // --- nobody pays for a closed friend ---------------------------------------------------------
  // The same people out of date: open ones are computed, closed ones cost nothing at all.
  await run(`UPDATE user_privacy SET level = 'private' WHERE category = 'stats' AND user_id = '${id(1)}'`,
    `UPDATE game_ratings SET stale = 1 WHERE game_id = 'g0-1'`);
  const closed = note('friend page, all closed and out of date', await ask(main, 'social/friends/' + publicId(1)));
  assert.deepEqual([closed.json.stats, closed.json.updating], [null, false]);
  assert.equal(closed.written - closed.limits, 0, 'a closed friend was computed');
  assert.ok(!closed.log.some(({ sql }) => /FROM records/.test(sql)));
  const other = await ask(main, 'ratings/friends');
  assert.deepEqual([other.json.rows.length, other.json.updating, other.written - other.limits], [200, false, 0]);
  note('friend page of a stranger', await ask(main, 'social/friends/' + publicId(1500)));
  note('friend page of nobody', await ask(main, 'social/friends/' + publicId(999_999)));

  // --- the first visits: nothing is computed yet, and the next day ---------------------------------
  chance = 0;
  const plain = await ask(main, 'ratings/friends');
  assert.ok(plain.limits <= LIMITS.limitRows, `${plain.limits} rows of limits without a refresh`);
  console.log('Rows of limits: %d without a refresh', plain.limits);
  await people(3000, 200, all);
  await battles(3000, 200, 1400, 10);
  await people(4000, 200, all);
  await battles(4000, 200, 1400, 40);
  for (const [from, perDay] of [[3000, 10], [4000, 40]]) for (const [label, days] of [['the very first time', 0], ['the next day', 1]]) {
    at = time + days * DAY;
    // One viewer after another until nothing is out of date: whoever has used half of the budget of the
    // day refreshes nobody else, and the next viewer of the same friends goes on.
    let updating = true;
    let requests = 0;
    for (let person = 1; updating; person++) {
      assert.ok(person <= (perDay > 10 ? 2 : 1), 'more viewers than the plan says');
      const who = await viewer(`v${from}-${days}-${person}`);
      await edges(who.id, from, 200);
      await run(`UPDATE sessions SET last_seen_at = ${at}, issued_at = ${at}, expires_at = ${at + DAY} WHERE user_id = '${who.id}'`);
      const sum = { requests: 0, read: 0, written: 0, most: 0 };
      for (let computed = true; updating && computed;) {
        const r = await ask(who, 'ratings/friends');
        assert.equal(r.status, 200);
        assert.equal(r.json.rows.length, 201);
        ({ updating } = r.json);
        computed = r.written > r.limits;
        sum.most = Math.max(sum.most, r.limits);
        sum.read += r.read;
        sum.written += r.written;
        if (computed) sum.requests++;
      }
      assert.ok(sum.most <= LIMITS.limitRows, `${sum.most} rows of limits`);
      assert.ok(sum.read <= LIMITS.firstVisits, `${sum.read} rows read`);
      if (updating) assert.ok(sum.read >= HALF, `stopped after ${sum.read} rows`);
      requests += sum.requests;
      rows.push({ request: `200 friends, ${perDay} battles a day, ${label}, viewer ${person}: ${sum.requests} requests with a refresh${updating ? ', then half of the budget is used' : ''}`, read: sum.read, written: sum.written });
    }
    assert.equal(requests, Math.ceil(200 / MAX_GAMES));
  }
  console.table(rows);

  console.log('All thresholds hold.');
} finally {
  await mf.dispose();
}
