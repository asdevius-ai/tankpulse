// What the battle history of a friend costs (Phase 07.5), with the thresholds of the plan: it fails
// when one is missed. Usage: node tests/history-cost.mjs <path-to-miniflare> [-v], under a minute.
// Rows are those that the local D1 reports, without the two of the session. CPU is measured on this
// computer over answers of D1 recorded in their transport form and only printed: nothing here measures
// Cloudflare itself.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { issueSession } from '../worker/src/sessions.js';

const LIMITS = {
  page: 60, // rows read for a page of 25 without a filter
  closed: 15, // for a history that is closed, or of a stranger
  empty: 30, // for an open one without battles
  perRecord: 5, // for each battle of the history when a filter reads all of it: ROWS_PER_RECORD of quota.js
};
const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const origin = 'https://app.test';
const DAY = 86400;
const time = Math.floor(Date.now() / 1000);
Date.now = () => time * 1000;
// Without a charge by chance.
Math.random = () => 0.999999;

try {
  const DB = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  await DB.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all().map(({ sql }) => DB.prepare(sql)));
  schema.close();
  const env = { DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40) };
  const run = (...sql) => DB.batch(sql.map((x) => DB.prepare(x)));

  const publicId = (i) => `${i.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
  const person = (i) => run(`INSERT INTO users(id,public_id,status,created_at,updated_at) VALUES ('u${i}','${publicId(i)}','active',1,1)`,
    `INSERT INTO players(account_id,nickname,added_at) VALUES (${100 + i}, 'P${i}', 1)`);
  const link = (i, at, owner = i, id = `g${i}`) => run(`INSERT INTO game_accounts(id,user_id,region,account_id,slot,is_primary,tracked_account_id,verified_at,created_at)
    VALUES ('${id}','u${owner}','eu',${100 + i},1,1,${100 + i},1,${at})`);
  const battles = (i, count) => DB.prepare(`WITH RECURSIVE n(k) AS (SELECT 0 UNION ALL SELECT k + 1 FROM n WHERE k < ?1 - 1)
    INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
    SELECT ?2, 1 + 16 * ((k * 7) % 60), ?3 - 60 - k * 2160, 1, k % 2, 1 - k % 2, 900 + (k * 37) % 1800, k % 4, k % 3, (k * 13) % 80, k % 2,
      500 + k % 700, ?3 - 30 - k * 2160, 'api', 'final' FROM n`).bind(count, 100 + i, time).run();
  const known = (i, count) => run(`UPDATE players SET rec_records = ${count} WHERE account_id = ${100 + i}`);
  const open = (i) => run(`UPDATE user_privacy SET level = 'friends' WHERE category = 'battles' AND user_id = 'u${i}'`);
  const befriend = (i) => run(`INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at,accepted_at) VALUES ('u1','u${i}','accepted','u1',1,1,1)`);

  // 1 is the viewer. All others have 5000 battles, 40 a day, except 5 and 6.
  // 2: recorded after the link. 3: before it. 4: closed. 5: no battle. 6: no account. 7: a stranger.
  // 8: 5000 battles of an earlier owner that nobody else sees, and 100 own ones that are older.
  for (let i = 1; i <= 8; i++) await person(i);
  for (const i of [2, 4, 5, 7]) await link(i, 1);
  for (const i of [2, 3, 4, 7]) { await battles(i, 5000); await known(i, 5000); }
  await link(3, time);
  await link(8, 1, 1, 'earlier');
  await battles(8, 5000);
  await run("DELETE FROM game_accounts WHERE id = 'earlier'");
  await link(8, time + 1);
  await run(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
      SELECT 108, tank_id, ts - 5000 * 2160, battles, wins, losses, damage, spotted, frags, def, survived, xp, ${time}, 'api', 'final' FROM records WHERE account_id = 102 LIMIT 100`);
  await known(8, 5100);
  for (const i of [2, 3, 5, 6, 7, 8]) await open(i);
  for (const i of [2, 3, 4, 5, 6, 8]) await befriend(i);
  const cookie = (await issueSession(env, 'u1')).split(';')[0];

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

  const rows = [];
  async function measure(label, path, { most, status = 200, cpu = false }) {
    // One request after another: the soft limit of a minute is not what is measured.
    tape = [];
    log = [];
    const request = () => new Request(origin + path, { headers: { Cookie: cookie, 'CF-Connecting-IP': '203.0.113.9' } });
    const res = await worker.fetch(request(), { ...env, DB: recorder }, {});
    const text = await res.text();
    assert.equal(res.status, status, label + text);
    const own = log.filter(({ sql }) => !/\bsessions\b/.test(sql));
    const read = own.reduce((n, r) => n + r.read, 0);
    const row = { request: label, read, written: own.reduce((n, r) => n + r.written, 0), KB: +(text.length / 1024).toFixed(1) };
    if (process.argv.includes('-v')) console.log(label, own.map((r) => [r.sql.replace(/\s+/g, ' ').slice(0, 60), r.read]));
    if (cpu) {
      const blocks = [];
      for (let block = 0; block < 9; block++) {
        const before = process.cpuUsage();
        for (let i = 0; i < 300; i++) {
          at = 0;
          await (await worker.fetch(request(), { ...env, DB: { prepare: (sql) => played(sql), batch: play } }, {})).text();
        }
        const { user, system } = process.cpuUsage(before);
        blocks.push((user + system) / 300_000);
      }
      row['CPU median, ms'] = +blocks.slice(2).sort((a, b) => a - b)[3].toFixed(2);
    }
    rows.push(row);
    assert.ok(read <= most, `${label}: ${read} rows read, at most ${most}`);
    return JSON.parse(text);
  }

  const history = (i, query = '') => `/api/me/social/friends/${publicId(i)}/battles${query}`;
  const whole = 5000 * LIMITS.perRecord;
  for (const [i, what] of [[2, 'after the link'], [3, 'before the link']]) {
    const page = LIMITS.page;
    const first = await measure(`5000 battles ${what}, first page`, history(i), { most: page + 99, cpu: i === 2 });
    assert.equal(first.items.length, 25);
    const next = await measure('  next page', history(i, `?cursor=${first.next}`), { most: page + 99, cpu: i === 2 });
    assert.ok(next.items[0].ts < first.items[24].ts);
    // Far down the list, in both directions: the position comes from the index.
    for (const sort of ['recent', 'oldest']) {
      let at = await measure(`  ${sort} first`, history(i, `?limit=100&sort=${sort}`), { most: 160 });
      for (let n = 0; n < 8; n++) {
        at = await measure('', history(i, `?limit=100&sort=${sort}&cursor=${at.next}`), { most: 160 });
        rows.pop();
      }
      await measure(`  ${sort} first, after 900 battles`, history(i, `?sort=${sort}&cursor=${at.next}`), { most: page });
    }
    await measure('  30 days', history(i, `?from=${time - 30 * DAY}`), { most: page });
    await measure('  a page of 100', history(i, '?limit=100'), { most: 160, cpu: i === 2 });
    const damage = await measure('  by damage', history(i, '?sort=damage'), { most: whole });
    await measure('  by damage, next page', history(i, `?sort=damage&cursor=${damage.next}`), { most: whole });
    await measure('  one tank', history(i, '?tank=1'), { most: whole });
    await measure('  a tank that is not there', history(i, '?tank=2'), { most: whole });
    await measure('  losses', history(i, '?result=loss'), { most: whole });
    await measure('  draws, there are none', history(i, '?result=draw'), { most: whole });
    const { tanks } = await measure('  the tanks', history(i, '/tanks'), { most: whole, cpu: i === 2 });
    assert.equal(tanks.length, 60);
  }
  // Reads the battles nobody may see as well: the one page that has no bound of its own.
  assert.equal((await measure('5000 battles of an earlier owner before the own ones', history(8), { most: whole })).items.length, 25);

  const cursor = (await measure('a cursor for later', history(2), { most: LIMITS.page })).next;
  for (const [i, what, status] of [[4, 'closed', 200], [5, 'empty', 200], [6, 'no account', 200], [7, 'a stranger', 404], [99, 'nobody', 404]]) {
    for (const [name, query] of [['', ''], [', damage', '?sort=damage'], [', one tank', '?tank=1'], [', the tanks', '/tanks']]) {
      const answer = await measure(what + name, history(i, query), { most: i === 5 ? LIMITS.empty : LIMITS.closed, status, cpu: i === 4 && !name });
      if (status === 200) assert.deepEqual(answer, query === '/tanks' ? { tanks: [] } : { items: [], next: null });
    }
  }
  await run("UPDATE user_privacy SET level = 'private' WHERE user_id = 'u2'");
  assert.deepEqual(await measure('closed, the next page', history(2, `?cursor=${cursor}`), { most: LIMITS.closed }), { items: [], next: null });
  console.table(rows);
  console.log('All thresholds hold.');
} finally {
  await mf.dispose();
}
