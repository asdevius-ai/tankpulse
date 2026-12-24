// What notifications cost in D1 rows (Phase 08.1), with thresholds: it fails when one is missed.
// Usage: node tests/notifications-cost.mjs <path-to-miniflare> [unrelated people], about a minute.
// Rows are those that the local D1 reports. Nothing here measures Cloudflare itself.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { issueSession } from '../worker/src/sessions.js';
import { userStore } from '../worker/src/users.js';

const bystanders = Number(process.argv[3] ?? 500);
// Rows read at the bounds: 180 friends, 99 waiting requests, 100 rows of notifications.
const LIMITS = {
  summary: 900, // the whole request, unread ones included
  unread: 320, // the counter of notifications alone
  list: 800,
  mark: 1700, // the first mark of 100 items, with the counters it returns
  markAgain: 1100,
  markWritten: 100,
  trigger: 320, // what the triggers add to a friend request
};

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const origin = 'https://app.test';
const T = Math.floor(Date.now() / 1000);
// The budget charges a small read by chance; never here, so that rows compare.
Math.random = () => 0.999999;

function counting(DB) {
  const log = [];
  const note = (sql, r) => { log.push({ sql, read: r.meta.rows_read, written: r.meta.rows_written }); return r; };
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
  const D = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  await D.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all().map(({ sql }) => D.prepare(sql)));
  const DB = counting(D);
  const env = { DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40) };

  const batches = async (list) => { for (let i = 0; i < list.length; i += 90) await D.batch(list.slice(i, i + 90)); };
  async function users(count, tag) {
    const list = Array.from({ length: count }, (_, i) => ({ id: crypto.randomUUID(), pub: crypto.randomUUID(), i }));
    await batches(list.flatMap((u) => [D.prepare("INSERT INTO users VALUES (?,?,'active',1,1,1)").bind(u.id, u.pub),
      D.prepare('UPDATE user_profiles SET display_name = ? WHERE user_id = ?').bind(tag + u.i, u.id)]));
    return list;
  }
  const pair = (from, to, status, at) => D.prepare('INSERT INTO friendships VALUES (?,?,?,?,?,?,?,NULL,NULL)')
    .bind(...[from, to].sort(), status, from, at, at, status === 'accepted' ? at : null);
  async function person(name) {
    const reg = userStore({ ...env, DB: D }).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name });
    await D.batch(reg.statements);
    await D.prepare('UPDATE user_profiles SET display_name = ? WHERE user_id = ?').bind(name, reg.userId).run();
    const cookie = (await issueSession(env, reg.userId)).split(';')[0];
    const session = await worker.fetch(new Request(origin + '/api/auth/session', { headers: { Cookie: cookie } }), env, {});
    return { id: reg.userId, pub: reg.publicId, cookie, csrf: (await session.json()).csrf };
  }
  // The rows of one request: whole, and those of the statements on notifications alone.
  async function ask(user, method, path, body) {
    const headers = { Cookie: user.cookie, 'CF-Connecting-IP': '203.0.113.9' };
    if (method !== 'GET') Object.assign(headers, { Origin: origin, 'X-CSRF-Token': user.csrf });
    if (body) headers['Content-Type'] = 'application/json';
    DB.log.length = 0;
    const res = await worker.fetch(new Request(origin + '/api/me/' + path, { method, headers, body: body && JSON.stringify(body) }), env, {});
    const json = res.status === 204 ? null : await res.json();
    assert.ok(res.status < 300, `${path}: ${res.status}`);
    const sum = (list) => ({ read: list.reduce((n, s) => n + s.read, 0), written: list.reduce((n, s) => n + s.written, 0) });
    return { json, ...sum(DB.log), unread: sum(DB.log.filter((s) => s.sql.includes('AS unread'))).read };
  }
  const show = (name, cost, extra = '') => console.log(`${name.padEnd(52)} ${cost.read} / ${cost.written}${extra}`);

  const crowd = await users(bystanders, 'bg');
  await batches(crowd.slice(1).map((u, i) => pair(u.id, crowd[i].id, i % 2 ? 'accepted' : 'pending', T - 9)));

  // Friends who consented to my requests give me 'friend_accepted', incoming ones 'friend_request'.
  async function fill(me, friends, incoming) {
    const list = await users(friends + incoming, 'p');
    await batches(list.map((u, i) => (i < friends ? pair(me.id, u.id, 'pending', T - 1000 + i) : pair(u.id, me.id, 'pending', T - 500 + i))));
    await batches(list.slice(0, friends).map((u) => D.prepare("UPDATE friendships SET status='accepted', accepted_at=updated_at WHERE user_lo=? AND user_hi=?")
      .bind(...[me.id, u.id].sort())));
  }
  const quiet = await person('quiet'), typical = await person('typical'), busy = await person('busy'), full = await person('full');
  await fill(typical, 8, 2);
  await fill(busy, 25, 10);
  // At most 30 outgoing at once, so friends arrive in groups.
  for (let i = 0; i < 6; i++) await fill(full, 30, i < 3 ? 33 : 0);

  const costs = {};
  console.log(`rows read / written, ${bystanders} unrelated people`);
  for (const [name, who] of [['nobody', quiet], ['8 friends + 2 requests', typical], ['25 + 10', busy], ['180 + 99, 100 rows', full]]) {
    const summary = await ask(who, 'GET', 'social/summary');
    show(`summary, unread · ${name}`, summary, `   counter alone ${summary.unread}`);
    const list = await ask(who, 'GET', 'notifications');
    show(`  list`, list, `   items ${list.json.items.length}`);
    const items = list.json.items.map((i) => ({ kind: i.kind, id: i.person.public_id, at: i.at }));
    const mark = await ask(who, 'POST', 'notifications/read', { items });
    assert.equal(mark.json.unread, 0);
    show(`  mark`, mark);
    const again = await ask(who, 'POST', 'notifications/read', { items });
    show(`  mark again`, again);
    const read = await ask(who, 'GET', 'social/summary');
    show(`  summary, all read`, read, `   counter alone ${read.unread}`);
    Object.assign(costs, { summary: summary.read, unread: summary.unread, list: list.read, mark: mark.read, markAgain: again.read, markWritten: mark.written });
  }
  show('settings', await ask(typical, 'GET', 'notifications/settings'));
  show('switch a kind off', await ask(full, 'PATCH', 'notifications/settings', { requests: 'off' }));
  show('switch it on again (marks its rows)', await ask(full, 'PATCH', 'notifications/settings', { requests: 'site' }));

  const [a, b] = [await person('a'), await person('b')];
  show('request', await ask(a, 'POST', 'friend-requests', { to: b.pub }));
  show('accept', await ask(b, 'POST', `friend-requests/${a.pub}/accept`, {}));
  const toFull = await ask(b, 'POST', 'friend-requests', { to: full.pub });
  show('request to the full one', toFull);
  // The same without the triggers of 0009.
  await D.exec('DROP TRIGGER notify_request_insert');
  await D.exec('DROP TRIGGER notify_answer');
  await D.batch([D.prepare('DELETE FROM friendships WHERE user_lo=? AND user_hi=?').bind(...[b.id, full.id].sort()),
    D.prepare('DELETE FROM notifications WHERE user_id=? AND actor_id=?').bind(full.id, b.id)]);
  const plain = await ask(b, 'POST', 'friend-requests', { to: full.pub });
  show('request to the full one without them', plain);
  const [c, d] = [await person('c'), await person('d')];
  show('request without them', await ask(c, 'POST', 'friend-requests', { to: d.pub }));
  show('accept without them', await ask(d, 'POST', `friend-requests/${c.pub}/accept`, {}));
  costs.trigger = toFull.read - plain.read;
  schema.close();

  for (const [name, limit] of Object.entries(LIMITS)) {
    assert.ok(costs[name] <= limit, `${name}: ${costs[name]} > ${limit}`);
  }
  console.log('Passed: ' + Object.entries(LIMITS).map(([k, v]) => `${k} ${costs[k]} <= ${v}`).join(', '));
} finally {
  await mf.dispose();
}
