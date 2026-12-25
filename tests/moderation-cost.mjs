// Rows that moderation (0011) reads and writes, on a populated local D1, and what it adds to the actions
// that were there before. Usage: node tests/moderation-cost.mjs <path-to-miniflare>, under a minute.
// Nothing here measures Cloudflare itself or CPU time.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import * as s from './moderation-statements.mjs';
import worker from '../worker/src/index.js';
import { userStore } from '../worker/src/users.js';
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
  'cleanup, nothing due': [32, 0],
};
// Rows that the migration may add to an older action: [read, written].
const ADDED = {
  'PATCH profile': [4, 0],
  'friend request': [3, 0],
  'accept': [3, 0],
  'remove a friend': [3, 0],
  'GET /social/summary': [2, 0],
  'GET /api/auth/me': [2, 0],
};

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['OLD', 'NEW'] }));
const origin = 'https://app.test';
const now = () => Math.floor(Date.now() / 1000);

function counting(DB) {
  const total = { read: 0, written: 0 };
  const note = (r) => { total.read += r.meta.rows_read; total.written += r.meta.rows_written; return r; };
  const statement = (inner) => ({ inner, bind: (...a) => statement(inner.bind(...a)), all: async () => note(await inner.all()),
    run: async () => note(await inner.run()), first: async (c) => { const row = note(await inner.all()).results[0] ?? null; return row && c ? row[c] : row; } });
  return { total, prepare: (sql) => statement(DB.prepare(sql)), batch: async (list) => (await DB.batch(list.map((x) => x.inner))).map(note) };
}
async function measure(DB, work) {
  Object.assign(DB.total, { read: 0, written: 0 });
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
  await rows('cleanup, nothing due', () => s.cleanup(DB, T));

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
  assert.deepEqual(over, [], 'rows above their limits');
  console.log('All thresholds hold.');
} finally {
  await mf.dispose();
}
