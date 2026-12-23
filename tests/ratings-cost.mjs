// What refreshRatings() costs, with the thresholds of the Phase 07 plan: it fails when one is missed.
// Usage: node tests/ratings-cost.mjs <path-to-miniflare>, about half a minute. Rows are those that the
// local D1 reports, CPU is that of this computer. Nothing here measures Cloudflare itself.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import { withReadBudget } from '../worker/src/auth/quota.js';
import { MAX_GAMES, dayOf, refreshRatings } from '../worker/src/ratings.js';

const LIMITS = {
  friendsRead: 600_000, // rows for 200 friends of 40 battles a day, all sums out of date
  packCpuMs: 1, // MAX_GAMES of them, with the parsing of the answer
  written: 1, // rows of game_ratings per game, 3 for the very first time
  limitRows: 5, // rows of auth_limits per request
};
const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const DAY = 86400;
const time = Math.floor(Date.now() / 1000);
const tanks = Object.keys(JSON.parse(readFileSync(new URL('../docs/data/expected.json', import.meta.url))).data).slice(0, 60).map(Number);

function counting(DB) {
  const total = { read: 0, written: 0, calls: 0 };
  const note = (r) => { total.read += r.meta.rows_read; total.written += r.meta.rows_written; return r; };
  const statement = (inner) => ({
    inner,
    bind: (...args) => statement(inner.bind(...args)),
    all: async () => { total.calls++; return note(await inner.all()); },
    run: async () => { total.calls++; return note(await inner.run()); },
    first: async (column) => { total.calls++; const row = note(await inner.all()).results[0] ?? null; return row && column ? row[column] : row; },
  });
  return { total, prepare: (sql) => statement(DB.prepare(sql)),
    batch: async (list) => { total.calls++; return (await DB.batch(list.map((s) => s.inner))).map(note); } };
}

try {
  const DB = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  await DB.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all().map(({ sql }) => DB.prepare(sql)));
  schema.close();

  // Users u<from>.. with one linked game each and `total` battles, `perDay` a day back from now.
  async function players(from, count, total, perDay) {
    const people = `WITH RECURSIVE n(i) AS (SELECT ${from} UNION ALL SELECT i + 1 FROM n WHERE i < ${from + count - 1})`;
    await DB.batch([
      `INSERT INTO players(account_id,nickname,added_at,rec_records) ${people} SELECT 1000 + i, 'P' || i, 1, ${total} FROM n`,
      `INSERT INTO users(id,public_id,status,created_at,updated_at) ${people} SELECT 'u' || i, 'p' || i, 'active', 1, 1 FROM n`,
      `INSERT INTO game_accounts(id,user_id,region,account_id,slot,tracked_account_id,verified_at,created_at) ${people}
        SELECT 'g' || i, 'u' || i, 'eu', 1000 + i, 1, 1000 + i, 1, 1 FROM n`,
    ].map((sql) => DB.prepare(sql)));
    for (let i = from; i < from + count; i += 10) {
      await DB.prepare(`WITH RECURSIVE n(k) AS (SELECT 0 UNION ALL SELECT k + 1 FROM n WHERE k < ?1 - 1),
          p(i) AS (SELECT ?2 UNION ALL SELECT i + 1 FROM p WHERE i < ?3)
        INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
        SELECT 1000 + i, (SELECT value FROM json_each(?4) WHERE key = (k * 7) % 60), ?5 - 60 - k * ${DAY} / ?6, 1, k % 2, 1 - k % 2,
          900 + (k * 37) % 1800, k % 4, k % 3, (k * 13) % 80, k % 2, 500 + k % 700, ?5, 'api', 'final' FROM p, n`)
        .bind(total, i, Math.min(i + 9, from + count - 1), JSON.stringify(tanks), time, perDay).run();
    }
    return Array.from({ length: count }, (_, k) => ({ id: 'g' + (from + k), account_id: 1000 + from + k, user_id: 'u' + (from + k) }));
  }

  // One request of a viewer as the routes will make it: budget, refresh, charge.
  const req = new Request('https://app.test/', { headers: { 'CF-Connecting-IP': '203.0.113.1' } });
  async function request(viewer, games, at) {
    const counted = counting(DB);
    let written;
    await withReadBudget({ DB: counted, AUTH_SECRET: 'x'.repeat(40) }, req, null, async (env) => {
      env.reads.userId = viewer;
      written = await refreshRatings(env, req, games, at);
      return new Response();
    });
    assert.equal(written, games.length);
    return counted.total;
  }
  const add = (a, b) => ({ read: a.read + b.read, written: a.written + b.written, calls: a.calls + b.calls });

  // --- one player: the cost follows the battles of 30 days, not the length of the history ---------
  const rows = [];
  let next = 1;
  for (const [total, perDay] of [[300, 3], [3000, 10], [20_000, 10], [20_000, 40], [3000, 100]]) {
    const [game] = await players(next++, 1, total, perDay);
    const counted = counting(DB);
    await refreshRatings({ DB: counted }, null, [game], time);
    const first = { ...counted.total };
    await refreshRatings({ DB: counted }, null, [game], time);
    rows.push({ battles: total, perDay, read: first.read, written: first.written, writtenAgain: counted.total.written - first.written });
    assert.deepEqual([first.written, counted.total.written - first.written], [3 * LIMITS.written, LIMITS.written]);
  }
  console.table(rows);
  assert.ok(Math.abs(rows[1].read - rows[2].read) <= 5, 'a longer history costs more');

  // A new battle writes one more row for a game with a rating, none for the others.
  const bump = async (account) => (await DB.prepare('UPDATE players SET rec_records = rec_records + 1 WHERE account_id = ?').bind(account).run()).meta.rows_written;
  assert.equal(await bump(1001), 2);
  await DB.prepare("DELETE FROM game_ratings WHERE game_id = 'g1'").run();
  assert.equal(await bump(1001), 1);

  // --- 200 friends of 40 battles a day ------------------------------------------------------------
  const friends = await players(1000, 200, 1400, 40);
  const requests = Math.ceil(friends.length / MAX_GAMES);
  for (const [label, viewer, at, perGame] of [['the very first time', 'u1000', time, 3], ['first visit of the next day', 'u1001', time + DAY, 1]]) {
    let sum = { read: 0, written: 0, calls: 0 };
    // Two viewers with these friends: one alone may refresh others with half of the budget only.
    for (let i = 0; i < friends.length; i += MAX_GAMES) sum = add(sum, await request(viewer + (i < friends.length / 2), friends.slice(i, i + MAX_GAMES), at));
    const limits = (sum.written - friends.length * perGame * LIMITS.written) / requests;
    console.log(`200 friends, ${label}: ${sum.read} rows read, ${sum.written} written (${limits} a request for the budget), ${requests} requests`);
    assert.ok(sum.read <= LIMITS.friendsRead, `${sum.read} rows read`);
    assert.ok(limits <= LIMITS.limitRows, `${limits} rows of limits a request`);
  }

  // --- CPU of one full request ------------------------------------------------------------------------
  const pack = friends.slice(0, MAX_GAMES);
  const answers = [];
  await refreshRatings({ DB: { prepare: (sql) => DB.prepare(sql), batch: async (list) => {
    const result = await DB.batch(list);
    answers.push(JSON.stringify(result));
    return result;
  } } }, null, pack, time);
  assert.equal(answers.length, 2);
  let at = 0;
  const bound = { bind: () => bound };
  const replay = { DB: { prepare: () => bound, batch: async () => JSON.parse(answers[at++ % 2]) } };
  const run = async (n) => { for (let i = 0; i < n; i++) assert.equal(await refreshRatings(replay, null, pack, time), MAX_GAMES); };
  const cpu = async (n) => {
    const from = process.cpuUsage();
    await run(n);
    const used = process.cpuUsage(from);
    return (used.user + used.system) / 1000 / n;
  };
  const started = performance.now();
  await run(1);
  const cold = performance.now() - started;
  await run(300);
  // Other programs share the cores and their clock and can only make a block look slower, by half and
  // more. So the fastest of many short blocks is closest to what the code itself needs.
  const blocks = [];
  for (let i = 0; i < 20; i++) blocks.push(await cpu(100));
  const [best] = blocks.sort((a, b) => a - b);
  console.log(`${MAX_GAMES} games, ${(answers[0].length / 1024).toFixed(0)} KB of answers: ${best.toFixed(2)} ms CPU (median of the blocks ${blocks[10].toFixed(2)}, slowest ${blocks[19].toFixed(2)}), first call ${cold.toFixed(1)} ms`);
  assert.ok(best <= LIMITS.packCpuMs, `${best} ms`);
  console.log('All thresholds hold.');
} finally {
  await mf.dispose();
}
