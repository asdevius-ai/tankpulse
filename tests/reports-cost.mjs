// What reports and their decisions cost (Phase 11.2 and 11.3), and that the batches which rely on D1
// behave there as in node:sqlite. Usage: node tests/reports-cost.mjs <path-to-miniflare>, about a minute.
// Rows are those that the local D1 reports for a whole request with its session and limits. Nothing
// here measures Cloudflare itself, and the CPU time of this computer says nothing about it.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { cleanupModeration } from '../worker/src/auth/guard.js';
import { EDITION, dayOf } from '../worker/src/ratings.js';
import { issueSession } from '../worker/src/sessions.js';

// Most rows read / written, about 15 % above what was measured.
const LIMITS = {
  'decision with three sanctions': [316, 63],
  'cleanup, nothing due': [35, 0],
  'report of a friend, new case': [61, 19],
  'report of a friend, repeat': [44, 7],
  'report of an unknown profile': [29, 9],
  'report from the rating, 500 members': [5250, 22],
  'report from the rating, 5000 members': [51900, 24],
  'rating changed, 5000 members': [51800, 7],
  'report, the fifty-second of a case': [121, 15],
  'queue, 300 open cases': [340, 3],
  'queue of the administrator': [1310, 3],
  'decided cases': [545, 3],
  'case with 52 reports': [2870, 8],
  'the same case again': [2870, 3],
  'summary of a person': [135, 0],
  'summary of a moderator': [120, 0],
  'own sanctions, none': [4, 0],
  'decision on a stale page': [78, 3],
  'hand-over with a suspension': [192, 29],
  'administrator decides it': [215, 36],
  'sanction refused by a trigger': [20, 3],
};
const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const origin = 'https://app.test';
const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);
// The read budget is then charged only from 5000 rows on, never by chance.
Math.random = () => 0.999999;

// Counts the rows of every statement of a request.
function counting(DB) {
  const total = { read: 0, written: 0 };
  const note = (r) => { total.read += r.meta.rows_read; total.written += r.meta.rows_written; return r; };
  const statement = (inner) => ({
    inner,
    bind: (...args) => statement(inner.bind(...args)),
    all: async () => note(await inner.all()),
    run: async () => note(await inner.run()),
    first: async (column) => { const row = note(await inner.all()).results[0] ?? null; return row && column ? row[column] : row; },
  });
  return { total, prepare: (sql) => statement(DB.prepare(sql)),
    batch: async (list) => (await DB.batch(list.map((s) => s.inner))).map(note) };
}

try {
  const DB = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  await DB.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all().map(({ sql }) => DB.prepare(sql)));
  schema.close();
  const env = { DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40), MODERATION: 'enabled' };
  const run = (...sql) => DB.batch(sql.map((s) => DB.prepare(s)));
  const one = async (sql) => (await DB.prepare(sql).first());
  const N = (from, to) => `WITH RECURSIVE n(i) AS (SELECT ${from} UNION ALL SELECT i + 1 FROM n WHERE i < ${to})`;
  const publicId = (i) => `${i.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
  const game = (i) => `printf('%08x-1111-4000-8000-000000000000', ${i})`;

  // People u<i> = from..to with a name and a linked game; `ranked` of them take part in the rating.
  async function people(from, to) {
    await run(`INSERT INTO users(id,public_id,status,created_at,updated_at) ${N(from, to)}
        SELECT 'u' || i, printf('%08x-0000-4000-8000-000000000000', i), 'active', 1, 1 FROM n`,
      "UPDATE user_profiles SET display_name = 'Person ' || user_id WHERE display_name IS NULL",
      `INSERT INTO players(account_id,nickname,added_at) ${N(from, to)} SELECT 100000 + i, 'P' || i, 1 FROM n`,
      `INSERT INTO game_accounts(id,user_id,region,account_id,slot,tracked_account_id,verified_at,created_at) ${N(from, to)}
        SELECT ${game('i')}, 'u' || i, 'eu', 100000 + i, 1, 100000 + i, 1, 1 FROM n`);
  }
  // Takes part with ready sums: WN8 grows with i.
  async function ranked(from, to) {
    await run("UPDATE user_privacy SET level = CASE category WHEN 'leaderboard' THEN 'public' ELSE 'friends' END WHERE category IN ('stats','leaderboard')",
      `INSERT OR REPLACE INTO game_ratings(account_id, game_id, stale, edition, day, last_ts,
        ${['d7', 'd30', 'b100'].flatMap((w) => ['battles', 'wins', 'damage', 'wn8'].map((c) => `${w}_${c}`)).join(',')})
        ${N(from, to)} SELECT 100000 + i, ${game('i')}, 0, '${EDITION}', ${dayOf(now())}, ${now() - 60},
          ${Array(3).fill('200, 100, 200000.0, 1000.0 + i').join(', ')} FROM n`);
  }
  async function signedIn(id) {
    const cookie = (await issueSession(env, id)).split(';')[0];
    const csrf = (await (await worker.fetch(new Request(origin + '/api/auth/session', { headers: { Cookie: cookie } }), env, {})).json()).csrf;
    await DB.prepare('UPDATE sessions SET staff_at = unixepoch() WHERE user_id = ?').bind(id).run();
    return { id, cookie, csrf };
  }
  async function role(id, by) {
    await DB.prepare(`INSERT INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at)
      VALUES ('g' || ?1, ?1, 'google', 'https://accounts.google.com', ?1, 1, 1)`).bind(id).run();
    await DB.prepare("INSERT INTO staff(user_id,role,identity_id,granted_by,granted_at) VALUES (?1, ?2, 'g' || ?1, ?3, unixepoch())")
      .bind(id, by ? 'moderator' : 'admin', by).run();
  }
  // One request: status, answer and the rows of all its statements.
  async function request(who, method, path, body) {
    const counted = counting(DB);
    const headers = { Cookie: who.cookie, 'CF-Connecting-IP': '203.0.113.9' };
    if (method !== 'GET') Object.assign(headers, { Origin: origin, 'X-CSRF-Token': who.csrf, 'Content-Type': 'application/json' });
    const res = await worker.fetch(new Request(origin + path, { method, headers, body: body && JSON.stringify(body) }),
      { ...env, DB: { prepare: counted.prepare, batch: counted.batch } }, {});
    return { status: res.status, json: await res.json(), ...counted.total };
  }
  const rows = [];
  const failures = [];
  function hold(step, r) {
    rows.push({ step, read: r.read, written: r.written });
    const limit = LIMITS[step];
    if (!limit || r.read > limit[0] || r.written > limit[1]) failures.push(`${step}: ${r.read} / ${r.written}, limit ${limit}`);
  }
  async function measure(step, status, who, method, path, body) {
    await run('DELETE FROM auth_limits');
    const r = await request(who, method, path, body);
    assert.equal(r.status, status, `${step}: ${JSON.stringify(r.json)}`);
    hold(step, r);
    return r;
  }
  const reportOf = (i) => ({ to: publicId(i), rule: 1, text: 'text' });
  const fromBoard = (place, i) => ({ board: { period: 'd30', sort: 'wn8', place, name: `Person u${i}` }, rule: 1 });

  // 1 admin, 2 moderator, 3 the reporter, 4..499 others; all but the team take part.
  await people(1, 500);
  await role('u1', null);
  await role('u2', 'u1');
  await ranked(1, 500);
  await run(`INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at,accepted_at) ${N(4, 60)}
    SELECT min('u3', 'u' || i), max('u3', 'u' || i), 'accepted', 'u3', 1, 1, 1 FROM n`);
  const [admin, mod, reporter] = [await signedIn('u1'), await signedIn('u2'), await signedIn('u3')];

  await measure('report of a friend, new case', 202, reporter, 'POST', '/api/me/reports', reportOf(10));
  await measure('report of a friend, repeat', 202, reporter, 'POST', '/api/me/reports', reportOf(10));
  await measure('report of an unknown profile', 202, reporter, 'POST', '/api/me/reports', reportOf(999999));
  await measure('report from the rating, 500 members', 202, reporter, 'POST', '/api/me/reports', fromBoard(2, 499));
  await people(501, 5000);
  await ranked(501, 5000);
  await measure('report from the rating, 5000 members', 202, reporter, 'POST', '/api/me/reports', fromBoard(3, 4998));
  await measure('rating changed, 5000 members', 409, reporter, 'POST', '/api/me/reports', fromBoard(3, 1));

  // 300 open cases, 20 000 rows of the log; a case with 50 more reports, each reporter with ten decided ones.
  for (let round = 0; round < 10; round++) {
    await run(`INSERT INTO moderation_cases(user_id, opened_at) ${N(0, 9)} SELECT 'u' || (4000 + ${round * 10} + i), unixepoch() FROM n`,
      `INSERT INTO reports(case_id, reporter_id, n, rule, relation, created_at) ${N(0, 49)}
        SELECT c.id, 'u' || (100 + n.i), 1 + n.i / 10, 1, 'none', unixepoch() FROM n
        JOIN moderation_cases c ON c.user_id = 'u' || (4000 + ${round * 10} + n.i % 10) AND c.decided_at IS NULL`,
      `UPDATE moderation_cases SET decided_at = unixepoch(), decided_by = 'u1', outcome = 'actioned', version = version + 1
        WHERE decided_at IS NULL AND user_id >= 'u4000'`);
  }
  await run(`INSERT INTO moderation_cases(user_id, opened_at) ${N(0, 299)} SELECT 'u' || (1000 + i), unixepoch() FROM n`,
    `INSERT INTO reports(case_id, reporter_id, n, rule, relation, text, name_seen, created_at) ${N(0, 299)}
      SELECT c.id, 'u' || (2000 + n.i), 1, 3, 'none', 'text', 'name', unixepoch() FROM n
      JOIN moderation_cases c ON c.user_id = 'u' || (1000 + n.i) AND c.decided_at IS NULL`,
    `INSERT INTO moderation_log(actor_id, subject_id, action) ${N(1, 20000)} SELECT 'u1', 'u' || (i % 500), 'filler' FROM n`);
  await run(`INSERT INTO reports(case_id, reporter_id, n, rule, relation, text, name_seen, created_at) ${N(0, 49)}
    SELECT c.id, 'u' || (100 + n.i), 2 + n.i, 3, 'none', 'text', 'name', unixepoch() FROM n
    JOIN moderation_cases c ON c.user_id = 'u10' AND c.decided_at IS NULL`);
  const big = await one("SELECT code, version FROM moderation_cases WHERE user_id = 'u10' AND decided_at IS NULL");

  await measure('report, the fifty-second of a case', 202, await signedIn('u600'), 'POST', '/api/me/reports', reportOf(10));
  big.version += 1;
  const queue = await measure('queue, 300 open cases', 200, mod, 'GET', '/api/staff/cases');
  assert.deepEqual([queue.json.items.length, queue.json.more], [30, true]);
  await measure('queue of the administrator', 200, admin, 'GET', '/api/staff/cases');
  await measure('decided cases', 200, admin, 'GET', '/api/staff/cases?state=decided');
  const view = await measure('case with 52 reports', 200, mod, 'GET', `/api/staff/cases/${big.code}`);
  assert.deepEqual([view.json.reports.length, view.json.hidden_reports], [50, 2]);
  await measure('the same case again', 200, mod, 'GET', `/api/staff/cases/${big.code}`);
  await measure('summary of a person', 200, reporter, 'GET', '/api/me/social/summary');
  const counted = await measure('summary of a moderator', 200, mod, 'GET', '/api/me/social/summary');
  assert.equal(counted.json.cases, 100);
  await measure('own sanctions, none', 200, reporter, 'GET', '/api/me/moderation');

  const decide = (version, measures) => ({ version, outcome: 'actioned', rule: 4, measures });
  const three = [{ kind: 'name', days: 30 }, { kind: 'bio', days: 30 }, { kind: 'warning', days: 0 }];
  const path = `/api/staff/cases/${big.code}/decision`;
  await measure('decision on a stale page', 409, mod, 'POST', path, decide(big.version - 1, three));
  // Two presses at once: the check inside the batch must hold on D1 too.
  await run('DELETE FROM auth_limits');
  const both = await Promise.all([1, 2].map(() => request(mod, 'POST', path, decide(big.version, three))));
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], JSON.stringify(both.map((r) => r.json)));
  assert.equal(both.find((r) => r.status === 409).json.error, 'case_decided');
  assert.equal((await one("SELECT count(*) AS n FROM sanctions WHERE user_id = 'u10'")).n, 3);
  hold('decision with three sanctions', both.find((r) => r.status === 200));
  const next = await one("SELECT code, version FROM moderation_cases WHERE user_id = 'u1000'");
  await measure('hand-over with a suspension', 200, mod, 'POST', `/api/staff/cases/${next.code}/escalate`, { version: next.version, rule: 5, days: 7 });
  await measure('administrator decides it', 200, admin, 'POST', `/api/staff/cases/${next.code}/decision`,
    { version: next.version + 1, outcome: 'actioned', rule: 5, measures: [{ kind: 'suspension', days: null }] });
  // Refusals of triggers keep their names on D1.
  const staffCase = await one("SELECT code, version FROM moderation_cases WHERE user_id = 'u1001'");
  await run("UPDATE users SET status = 'deleting' WHERE id = 'u1001'");
  await measure('sanction refused by a trigger', 409, mod, 'POST', `/api/staff/cases/${staffCase.code}/decision`,
    decide(staffCase.version, [{ kind: 'warning', days: 0 }]));
  assert.equal((await one("SELECT decided_at AS at FROM moderation_cases WHERE user_id = 'u1001'")).at, null);

  await run('DELETE FROM auth_limits');
  // The own limit and the daily one; a report about a stranger counts for the site as well.
  for (const [about, hits] of [[20, 2], [999999, 5]]) {
    assert.equal((await request(reporter, 'POST', '/api/me/reports', reportOf(about))).status, 202);
    assert.equal((await one('SELECT sum(hits) AS n FROM auth_limits')).n, hits);
  }

  // What a sanction stops, with the refusals of D1: an ignored row changes nothing, a trigger keeps its name.
  const punished = await signedIn('u10');
  await run('DELETE FROM auth_limits');
  const locked = await request(punished, 'PATCH', '/api/me/profile', { display_name: 'Again', avatar: { kind: 'builtin', id: 2 } });
  assert.deepEqual([locked.status, locked.json.error], [409, 'name_locked'], JSON.stringify(locked.json));
  assert.deepEqual(await one("SELECT display_name AS name, avatar_id AS avatar FROM user_profiles WHERE user_id = 'u10'"), { name: null, avatar: 2 });
  const last = await one("SELECT code, version FROM moderation_cases WHERE user_id = 'u1002'");
  assert.equal((await request(admin, 'POST', `/api/staff/cases/${last.code}/decision`,
    { version: last.version, outcome: 'actioned', rule: 6, measures: [{ kind: 'social', days: null }] })).status, 200);
  const restricted = await signedIn('u1002');
  for (const [path, body] of [['/api/me/friend-requests', { to: publicId(3000) }], ['/api/me/invites/link', {}]]) {
    await run('DELETE FROM auth_limits');
    const refused = await request(restricted, 'POST', path, body);
    assert.deepEqual([refused.status, refused.json], [409, { error: 'social_restricted', until: null }], path);
  }
  const shown = (await request(punished, 'GET', '/api/me/moderation')).json.items[0];
  await run('DELETE FROM auth_limits');
  assert.equal((await request(punished, 'POST', `/api/me/moderation/${shown.code}/appeal`, { text: 'x' })).status, 200);
  const twice = await request(punished, 'POST', `/api/me/moderation/${shown.code}/appeal`, { text: 'x' });
  assert.deepEqual([twice.status, twice.json.error], [409, 'appeal_closed']);

  // Two first reports about one person at the same moment: both are kept in one case.
  const pair = [await signedIn('u700'), await signedIn('u701')];
  await run('DELETE FROM auth_limits');
  const two = await Promise.all(pair.map((who) => request(who, 'POST', '/api/me/reports', reportOf(3500))));
  assert.deepEqual(two.map((r) => r.status), [202, 202], JSON.stringify(two.map((r) => r.json)));
  assert.deepEqual(await one(`SELECT count(DISTINCT c.id) AS cases, count(*) AS reports FROM reports r
    JOIN moderation_cases c ON c.id = r.case_id WHERE c.user_id = 'u3500'`), { cases: 1, reports: 2 });

  const cleaned = counting(DB);
  await cleanupModeration({ ...env, DB: cleaned });
  hold('cleanup, nothing due', cleaned.total);
  console.table(rows);
  assert.deepEqual(failures, [], failures.join('\n'));
} finally {
  await mf.dispose();
}
