// Rows that moderation (0011) reads and writes, on a populated local D1, and what it adds to the actions
// that were there before. Usage: node tests/moderation-cost.mjs <path-to-miniflare>, under a minute.
// Nothing here measures Cloudflare itself or CPU time.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import * as s from './moderation-statements.mjs';
import worker from '../worker/src/index.js';
import { hashPassword } from '../worker/src/auth/password.js';
import { userStore } from '../worker/src/users.js';
import { cleanupModeration } from '../worker/src/auth/guard.js';
import { issueSession } from '../worker/src/sessions.js';

// Most rows read / written, a modest reserve above what was measured (PHASE11_PLAN.md, section 12).
const LIMITS = {
  'report: new case': [26, 13],
  'report: 51st in a case': [90, 6],
  'report: again, nothing written': [14, 0],
  'report: unknown person': [8, 0],
  'queue, 31 of 300': [500, 0],
  'case with 51 reports': [410, 0],
  'decision: name, bio and 7 days': [145, 60],
  'log, 51 of 20 000': [290, 0],
  'role of a person without one': [0, 0],
  'unseen sanctions of a person': [0, 0],
  'sanctions and appeals of a person without any': [0, 0],
  'cleanup every minute, nothing due': [9, 0],
  'cleanup with the terms, nothing due': [40, 0],
};
// The real cleanupModeration with 10 000 reports of undecided cases that are older than 90 days, whose texts may
// not go yet: most rows read by the part of every minute and by the part of every hour.
const OLD_REPORTS = { minute: [9, 0], hour: [21_000, 0] };
// The routes of Phase 11.4 on the same database, with the session, the limits and the audit of the
// request: most rows read / written and statements sent to D1. A large read adds, by chance, one
// statement and two rows for the budget of the day, which the limits leave room for.
const ROUTES = {
  'sign-in of a suspended person': [30, 18, 10],
  'GET /api/suspended': [8, 2, 3],
  'appeal with the pass': [24, 6, 6],
  'appeals, 26 of 50': [130, 4, 5],
  'answer an appeal': [30, 18, 5],
  'search: name, 1500 people': [80, 10, 9],
  'search: friend code': [60, 4, 9],
  'punish': [56, 20, 8],
  'replace': [80, 28, 10],
  'lift': [22, 12, 5],
  'log of an administrator, first page': [125, 4, 5],
  'log of an administrator, page 100': [3000, 4, 5],
  'log of a moderator': [100, 4, 5],
};
// What a statement of these routes may walk as a whole: the partial index of the waiting appeals and
// the log by its primary key, newest first, both up to a LIMIT.
const SCANS = [/^appeals: SCAN a USING INDEX appeal_queue /, /^moderation_log: SCAN m /];

// Rows that the migration may add to an older action: [read, written].
const ADDED = {
  'PATCH profile': [4, 1], // the index staff_search
  'friend request': [3, 0],
  'accept': [3, 0],
  'remove a friend': [3, 0],
  'GET /social/summary': [2, 0],
  'GET /api/auth/me': [2, 0],
};

// The daily budget of reads is written after a small read only now and then (quota.js): never here, so that
// two runs measure the same.
Math.random = () => 1 - Number.EPSILON;

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['OLD', 'NEW'] }));
const origin = 'https://app.test';
const now = () => Math.floor(Date.now() / 1000);

function counting(DB) {
  const total = { read: 0, written: 0, statements: 0 };
  const seen = new Set();
  const note = (r) => { total.read += r.meta.rows_read; total.written += r.meta.rows_written; total.statements++; return r; };
  const statement = (inner) => ({ inner, bind: (...a) => statement(inner.bind(...a)), all: async () => note(await inner.all()),
    run: async () => note(await inner.run()), first: async (c) => { const row = note(await inner.all()).results[0] ?? null; return row && c ? row[c] : row; } });
  return { total, seen, prepare: (sql) => { seen.add(sql); return statement(DB.prepare(sql)); }, batch: async (list) => (await DB.batch(list.map((x) => x.inner))).map(note) };
}
async function measure(DB, work) {
  Object.assign(DB.total, { read: 0, written: 0, statements: 0 });
  const result = await work();
  return [result, [DB.total.read, DB.total.written]];
}

try {
  const envs = {};
  for (const name of ['OLD', 'NEW']) {
    const raw = await mf.getD1Database(name);
    const schema = makeD1().raw;
    for (const m of migrations()) if (name === 'NEW' || m.name < '0011') schema.exec(m.sql);
    await raw.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
      .all().map(({ sql }) => raw.prepare(sql)));
    schema.close();
    // 1500 unrelated people
    await raw.prepare(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 1499)
      INSERT INTO users(id,public_id,status,created_at,updated_at) SELECT 'p' || i, 'p' || i, 'active', 1, 1 FROM n`).run();
    await raw.prepare('UPDATE user_profiles SET display_name = user_id').run();
    envs[name] = { raw, DB: counting(raw), APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40) };
  }

  // --- the older actions, before and after the migration, on the same Worker
  const call = async (env, who, method, path, body, base = '/api/me/') => {
    const headers = { Cookie: who.cookie, 'CF-Connecting-IP': who.ip };
    if (method !== 'GET') Object.assign(headers, { Origin: origin, 'X-CSRF-Token': who.csrf, 'Content-Type': 'application/json' });
    const res = await worker.fetch(new Request(origin + base + path, { method, headers, body: body && JSON.stringify(body) }), env, {});
    return { status: res.status, json: res.status === 204 ? null : await res.json() };
  };
  const person = async (env, name, i) => {
    const reg = userStore(env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name.replaceAll(' ', '-') });
    await env.DB.batch(reg.statements);
    const who = { publicId: reg.publicId, ip: `203.0.113.${i}`, cookie: (await issueSession(env, reg.userId)).split(';')[0] };
    who.csrf = (await call(env, who, 'GET', 'session', undefined, '/api/auth/')).json.csrf;
    assert.equal((await call(env, who, 'PATCH', 'profile', { display_name: name })).status, 200);
    return who;
  };
  const older = {};
  for (const [name, env] of Object.entries(envs)) {
    const a = await person(env, 'Ann One', 1), b = await person(env, 'Bob One', 2);
    const actions = {
      'PATCH profile': () => call(env, a, 'PATCH', 'profile', { display_name: 'Ann Two', bio: 'text' }),
      'friend request': () => call(env, a, 'POST', 'friend-requests', { to: b.publicId }),
      'accept': () => call(env, b, 'POST', `friend-requests/${a.publicId}/accept`, {}),
      'remove a friend': () => call(env, a, 'DELETE', `friends/${b.publicId}`),
      'GET /social/summary': () => call(env, a, 'GET', 'social/summary'),
      'GET /api/auth/me': () => call(env, a, 'GET', 'me', undefined, '/api/auth/'),
    };
    for (const [label, act] of Object.entries(actions)) {
      const [res, rows] = await measure(env.DB, act);
      assert.ok(res.status < 300, `${label} ${res.status} ${JSON.stringify(res.json)}`);
      (older[label] ??= {})[name] = rows;
    }
  }

  // --- a full panel: 300 open cases by 5 people each, one with 50 reports, 20 000 rows of the log
  const { raw, DB } = envs.NEW;
  const T = now();
  await raw.batch(['p0', 'p1'].map((u) => raw.prepare("INSERT INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at) VALUES ('g-'||?1,?1,'google','https://accounts.google.com','g-'||?1,1,1)").bind(u)));
  await raw.batch([raw.prepare("INSERT INTO staff(user_id,role,identity_id,granted_at) VALUES ('p0','admin','g-p0',?)").bind(T),
    raw.prepare("INSERT INTO staff(user_id,role,identity_id,granted_by,granted_at) VALUES ('p1','moderator','g-p1','p0',?)").bind(T)]);
  for (let i = 100; i < 400; i++) for (let k = 0; k < 5; k++) await s.report(raw, { me: `p${600 + ((i * 7 + k * 53) % 800)}`, to: `p${i}`, at: now() });
  for (let k = 0; k < 50; k++) await s.report(raw, { me: `p${1430 + k}`, to: 'p500', at: now() });
  await raw.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 20000)
    INSERT INTO moderation_log(actor_id,subject_id,action,ref) SELECT 'p1', 'p' || (i % 900), 'case_viewed', 1 + i % 300 FROM n`).run();
  // Two earlier times under rule 1, so that a moderator may take the name and the description and suspend.
  await raw.batch(['earlier-01', 'earlier-02'].map((offence, k) => raw.prepare(`INSERT INTO sanctions(user_id,kind,rule,offence,step,by_role,created_by,created_at,closed_at,outcome)
    VALUES ('p500','warning',1,?,?,'admin','p0',?3,?3,'done')`).bind(offence, k + 1, now())));

  const measured = {};
  const rows = async (label, work) => {
    const [result, got] = await measure(DB, work);
    measured[label] = got;
    return result;
  };
  await rows('report: new case', () => s.report(DB, { me: 'p20', to: 'p21', at: now() }));
  assert.equal((await rows('report: 51st in a case', () => s.report(DB, { me: 'p20', to: 'p500', at: now() })))[1].meta.changes > 0, true);
  assert.equal((await rows('report: again, nothing written', () => s.report(DB, { me: 'p20', to: 'p500', at: now() })))[1].meta.changes, 0);
  assert.equal((await rows('report: unknown person', () => s.report(DB, { me: 'p20', to: 'nobody', at: now() })))[1].meta.changes, 0);
  assert.equal((await rows('queue, 31 of 300', () => s.queue(DB, { me: 'p1' }))).results.length, 31);
  const big = await raw.prepare("SELECT id, version FROM moderation_cases WHERE user_id = 'p500'").first();
  assert.equal((await rows('case with 51 reports', () => s.openCase(DB, { me: 'p1', id: big.id })))[1].results.length, 50);
  const decided = await rows('decision: name, bio and 7 days', () => s.decide(DB, { me: 'p1', id: big.id, version: big.version, outcome: 'actioned',
    sanctions: [['name', 1, 30], ['bio', 1, 0], ['suspension', 1, 7]], at: now() }));
  assert.ok(decided[0].meta.changes > 0);
  assert.equal((await raw.prepare("SELECT count(*) n FROM sanctions WHERE user_id = 'p500' AND case_id IS NOT NULL").first()).n, 3);
  assert.equal((await rows('log, 51 of 20 000', () => s.log(DB, 'p0'))).results.length, 51);
  await rows('role of a person without one', () => s.role(DB, 'p700'));
  await rows('unseen sanctions of a person', () => s.unseen(DB, 'p700'));
  await rows('sanctions and appeals of a person without any', () => s.mine(DB, 'p20'));
  await rows('cleanup every minute, nothing due', () => cleanupModeration({ DB }, false));
  await rows('cleanup with the terms, nothing due', () => cleanupModeration({ DB }));

  // --- the routes of Phase 11.4: 50 waiting appeals among the cases above, and a second administrator
  const env = { ...envs.NEW, MODERATION: 'enabled' };
  const admin = await person(env, 'Second Admin', 50);
  const adminId = (await raw.prepare("SELECT user_id u FROM user_profiles WHERE display_name = 'Second Admin'").first()).u;
  await raw.prepare("INSERT INTO staff(user_id,role,identity_id,granted_at) SELECT ?1,'admin',id,?2 FROM auth_identities WHERE user_id = ?1").bind(adminId, now()).run();
  const mod = await person(env, 'Route Mod', 51);
  const modId = (await raw.prepare("SELECT user_id u FROM user_profiles WHERE display_name = 'Route Mod'").first()).u;
  await raw.prepare('UPDATE auth_identities SET created_at = created_at - 700000 WHERE user_id = ?').bind(modId).run();
  await raw.prepare("INSERT INTO staff(user_id,role,identity_id,granted_by,granted_at) SELECT ?1,'moderator',id,?2,?3 FROM auth_identities WHERE user_id = ?1")
    .bind(modId, adminId, now()).run();
  await raw.prepare('UPDATE sessions SET staff_at = ? WHERE user_id IN (?, ?)').bind(now(), adminId, modId).run();
  for (let i = 100; i < 150; i++) {
    const c = await raw.prepare('SELECT id, version FROM moderation_cases WHERE user_id = ?').bind(`p${i}`).first();
    await s.decide(raw, { me: i % 2 ? modId : 'p1', id: c.id, version: c.version, outcome: 'actioned', sanctions: [['social', 4, 7]], at: now() }); // 30 a day each
    await s.appeal(raw, { id: (await raw.prepare('SELECT id FROM sanctions WHERE user_id = ?').bind(`p${i}`).first()).id, at: now() });
  }
  await raw.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 100)
    INSERT INTO moderation_log(actor_id,action,ref,detail) SELECT 'p1', 'report_false', i, '1' FROM n`).run();

  // A suspended person with a friend code, a name and an address.
  const target = await person(env, 'Held Person', 52);
  const held = (await raw.prepare("SELECT user_id u FROM user_profiles WHERE display_name = 'Held Person'").first()).u;
  const key = Buffer.alloc(32, 7).toString('base64url');
  await env.DB.batch(userStore(env).addIdentity(held, { provider: 'email', email: 'held@example.test', passwordHash: await hashPassword(env, key) }));
  const friendCode = (await raw.prepare('SELECT friend_code c FROM user_social_settings WHERE user_id = ?').bind(held).first()).c;
  await raw.prepare(`INSERT INTO sanctions(user_id,kind,rule,offence,step,by_role,created_by,created_at,ends_at)
    VALUES (?,'suspension',5,'held-00001',1,'moderator',?,?,?)`).bind(held, modId, now(), now() + 86400).run()
    .catch(async () => { // a moderator acts only through a case
      await s.report(raw, { me: 'p20', to: target.publicId, at: now() });
      const c = await raw.prepare('SELECT id, version FROM moderation_cases WHERE user_id = ?').bind(held).first();
      await s.escalate(raw, { me: modId, id: c.id, version: c.version, sanctions: [['suspension', 4, 7]], at: now() });
    });

  const routes = {};
  env.DB.seen.clear();
  const route = async (label, status, work) => {
    const [res, [read, written]] = await measure(env.DB, work);
    assert.equal(res.status, status, `${label} ${res.status} ${JSON.stringify(res.json)}`);
    routes[label] = [read, written, env.DB.total.statements];
    return res;
  };
  const request = async (who, method, path, body) => {
    const headers = { 'CF-Connecting-IP': who.ip, ...(who.cookie && { Cookie: who.cookie }) };
    if (method !== 'GET') Object.assign(headers, { Origin: origin, 'Content-Type': 'application/json' }, who.csrf && { 'X-CSRF-Token': who.csrf });
    const res = await worker.fetch(new Request(origin + path, { method, headers, body: body && JSON.stringify(body) }), env, {});
    return { status: res.status, json: await res.json(), cookies: res.headers.getSetCookie() };
  };
  const signed = await route('sign-in of a suspended person', 403, () => request({ ip: '203.0.113.60' }, 'POST', '/api/auth/login', { email: 'held@example.test', key }));
  const pass = { ip: '203.0.113.60', cookie: signed.cookies.find((c) => c.includes('suspended=') && !c.includes('Max-Age=0')).split(';')[0] };
  const shown = (await route('GET /api/suspended', 200, () => request(pass, 'GET', '/api/suspended'))).json;
  pass.csrf = shown.csrf;
  await route('appeal with the pass', 200, () => request(pass, 'POST', '/api/suspended/appeal', { code: shown.sanction.code, text: 'why' }));
  const listed = await route('appeals, 26 of 50', 200, () => request(admin, 'GET', '/api/staff/appeals'));
  assert.equal(listed.json.items.length, 25);
  await route('answer an appeal', 200, () => request(admin, 'POST', `/api/staff/appeals/${listed.json.items[0].code}/decision`, { outcome: 'lifted' }));
  const found = await route('search: name, 1500 people', 200, () => request(admin, 'POST', '/api/staff/people/search', { q: 'held person' }));
  assert.equal(found.json.items.length, 1);
  await route('search: friend code', 200, () => request(admin, 'POST', '/api/staff/people/search', { q: friendCode }));
  const newest = async () => (await raw.prepare("SELECT code FROM sanctions WHERE user_id = ? AND outcome IS NOT 'replaced' ORDER BY id DESC LIMIT 1").bind(held).first())?.code ?? null;
  await route('punish', 200, async () => request(admin, 'POST', '/api/staff/people/p100/sanctions'.replace('p100', target.publicId), { rule: 1, measures: [{ kind: 'social', days: 7 }], seen: await newest() }));
  await route('replace', 200, async () => request(admin, 'POST', `/api/staff/people/${target.publicId}/sanctions`, { rule: 1, measures: [{ kind: 'social', days: 30 }], seen: await newest(), replace: [await newest()] }));
  const open = (await raw.prepare("SELECT code FROM sanctions WHERE user_id = ? AND kind = 'social' AND closed_at IS NULL").bind(held).first()).code;
  await route('lift', 200, () => request(admin, 'POST', `/api/staff/sanctions/${open}/lift`, {}));
  await route('log of an administrator, first page', 200, () => request(admin, 'GET', '/api/staff/log'));
  await route('log of an administrator, page 100', 200, () => request(admin, 'GET', '/api/staff/log?page=100'));
  await route('log of a moderator', 200, () => request(mod, 'GET', '/api/staff/log'));

  // --- the plan of every statement these routes sent
  const plans = makeD1().raw;
  for (const { sql } of migrations()) plans.exec(sql);
  const tables = plans.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all().map((t) => t.name);
  const scans = new Set();
  for (const sql of env.DB.seen) {
    // The plan names a table by its alias.
    const aliases = new Map(tables.map((t) => [t, t]));
    for (const [, table, alias] of sql.matchAll(/\b(?:FROM|JOIN)\s+(\w+)\s+(?:AS\s+)?([a-z]\w*)\b/g)) if (tables.includes(table)) aliases.set(alias, table);
    for (const { detail } of plans.prepare('EXPLAIN QUERY PLAN ' + sql).all()) {
      const table = aliases.get(/^SCAN (\w+)/.exec(detail)?.[1]);
      if (table) scans.add(`${table}: ${detail} <- ${sql.replace(/\s+/g, ' ').slice(0, 90)}`);
    }
  }
  plans.close();
  console.log([...scans].join('\n'));
  assert.deepEqual([...scans].filter((line) => !SCANS.some((allowed) => allowed.test(line))), [], 'statements that walk a whole table');

  // --- a queue nobody works on: 1000 more cases with 10 reports each, made 120 days old
  const guards = (await raw.prepare("SELECT name, sql FROM sqlite_schema WHERE name IN ('case_insert','report_insert','report_added')").all()).results;
  await raw.batch([...guards.map((g) => raw.prepare(`DROP TRIGGER ${g.name}`)),
    raw.prepare(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 999)
      INSERT INTO users(id,public_id,status,created_at,updated_at) SELECT 'old' || i, 'old' || i, 'active', 1, 1 FROM n`),
    raw.prepare("INSERT INTO moderation_cases(user_id, opened_at) SELECT id, unixepoch() - 10368000 FROM users WHERE id LIKE 'old%'"),
    raw.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 10)
      INSERT INTO reports(case_id, reporter_id, n, rule, relation, text, name_seen, created_at)
      SELECT c.id, 'p' || (600 + n.i), n.i, 1, 'none', 'text', 'name', unixepoch() - 10368000 FROM moderation_cases c CROSS JOIN n
      WHERE c.user_id LIKE 'old%'`),
    ...guards.map((g) => raw.prepare(g.sql))]);
  const neglected = {};
  for (const [label, terms] of [['minute', false], ['hour', true]]) neglected[label] = (await measure(DB, () => cleanupModeration({ DB }, terms)))[1];
  assert.equal((await raw.prepare("SELECT count(*) n FROM reports WHERE text IS NOT NULL AND created_at < unixepoch() - 7776000").first()).n, 10000);
  console.log('cleanup with 10 000 old undecided reports, rows read / written:', JSON.stringify(neglected));

  console.table(Object.fromEntries(Object.entries(routes).map(([k, [read, written, statements]]) => [k, { read, written, statements, 'at most': ROUTES[k]?.join(' / ') }])));
  console.table(Object.fromEntries(Object.entries(measured).map(([k, [read, written]]) => [k, { read, written, 'most read': LIMITS[k]?.[0], 'most written': LIMITS[k]?.[1] }])));
  console.table(Object.fromEntries(Object.entries(older).map(([k, { OLD, NEW }]) => [k, { 'read before': OLD[0], 'written before': OLD[1], 'read after': NEW[0], 'written after': NEW[1] }])));

  const over = [];
  assert.deepEqual(Object.keys(measured), Object.keys(LIMITS));
  for (const [label, [read, written]] of Object.entries(measured)) {
    if (read > LIMITS[label][0] || written > LIMITS[label][1]) over.push(`${label}: ${read} / ${written}, at most ${LIMITS[label].join(' / ')}`);
  }
  assert.deepEqual(Object.keys(older), Object.keys(ADDED));
  for (const [label, { OLD, NEW }] of Object.entries(older)) {
    const added = [NEW[0] - OLD[0], NEW[1] - OLD[1]];
    if (added[0] > ADDED[label][0] || added[1] > ADDED[label][1]) over.push(`${label}: adds ${added.join(' / ')}, at most ${ADDED[label].join(' / ')}`);
  }
  assert.deepEqual(Object.keys(routes), Object.keys(ROUTES));
  for (const [label, got] of Object.entries(routes)) {
    if (got.some((n, i) => n > ROUTES[label][i])) over.push(`${label}: ${got.join(' / ')}, at most ${ROUTES[label].join(' / ')}`);
  }
  for (const [label, got] of Object.entries(neglected)) {
    if (got.some((n, i) => n > OLD_REPORTS[label][i])) over.push(`cleanup of a neglected queue, ${label}: ${got.join(' / ')}, at most ${OLD_REPORTS[label].join(' / ')}`);
  }
  assert.deepEqual(over, [], 'rows above their limits');
  console.log('All thresholds hold.');
} finally {
  await mf.dispose();
}
