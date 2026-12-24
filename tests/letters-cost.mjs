// What the letters cost in D1 rows (Phase 08.5 and 08.6), with thresholds: it fails when one is missed.
// Usage: node tests/letters-cost.mjs <path-to-miniflare> [unrelated people], under a minute.
// Rows are those that the local D1 reports. The provider is a stub: nothing is sent anywhere.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { issueSession } from '../worker/src/sessions.js';
import { userStore } from '../worker/src/users.js';

const bystanders = Number(process.argv[3] ?? 500);
// Rows read and written that a letter adds to a request, or that its own request costs as a whole.
const LIMITS = {
  noticeOffStatements: 0, noticeOffRead: 10, noticeOffWritten: 0, noticeSiteRead: 10, noticeSiteWritten: 0,
  noticeRead: 40, noticeWritten: 6, inviteRead: 40, inviteWritten: 16, repeatRead: 30, stopRead: 15, stopWritten: 8,
};
let sent = 0;
const real = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url).startsWith('https://api.resend.com/')) { sent++; return Response.json({}); }
  return real(url, init);
};

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const origin = 'https://app.test';
const T = Math.floor(Date.now() / 1000);
// The budget charges a small read by chance; never here, so that rows compare.
Math.random = () => 0.999999;

function counting(DB) {
  const log = [];
  const note = (r) => { log.push({ read: r.meta.rows_read, written: r.meta.rows_written }); return r; };
  const statement = (inner) => ({
    inner,
    bind: (...args) => statement(inner.bind(...args)),
    all: async () => note(await inner.all()),
    run: async () => note(await inner.run()),
    first: async (column) => { const row = note(await inner.all()).results[0] ?? null; return row && column ? row[column] : row; },
  });
  return { log, prepare: (sql) => statement(DB.prepare(sql)), batch: async (list) => (await DB.batch(list.map((s) => s.inner))).map(note) };
}

try {
  const D = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  await D.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all().map(({ sql }) => D.prepare(sql)));
  schema.close();
  const DB = counting(D);
  const env = { DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40),
    RESEND_API_KEY: 're_stub', EMAIL_DELIVERY: 'all', INVITE_KEYS: 'k'.repeat(32) };

  const batches = async (list) => { for (let i = 0; i < list.length; i += 90) await D.batch(list.slice(i, i + 90)); };
  async function users(count, tag) {
    const list = Array.from({ length: count }, (_, i) => ({ id: crypto.randomUUID(), pub: crypto.randomUUID(), i }));
    await batches(list.map((u) => D.prepare("INSERT INTO users VALUES (?,?,'active',1,1,1)").bind(u.id, u.pub)));
    await batches(list.map((u) => D.prepare('UPDATE user_profiles SET display_name = ? WHERE user_id = ?').bind(tag + u.i, u.id)));
    return list;
  }
  let games = 0;
  async function person(name, { age = 0, game = false } = {}) {
    const store = userStore({ ...env, DB: D });
    const reg = store.registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name });
    await D.batch(reg.statements);
    await D.prepare('UPDATE user_profiles SET display_name = ? WHERE user_id = ?').bind(name, reg.userId).run();
    await D.prepare('UPDATE users SET created_at = ? WHERE id = ?').bind(T - age * 86400, reg.userId).run();
    if (game) await D.batch(store.linkGame(reg.userId, { region: 'eu', accountId: 900000 + ++games, nickname: 'g' + games }));
    const cookie = (await issueSession(env, reg.userId)).split(';')[0];
    const session = await worker.fetch(new Request(origin + '/api/auth/session', { headers: { Cookie: cookie } }), env, {});
    return { id: reg.userId, pub: reg.publicId, cookie, csrf: (await session.json()).csrf };
  }
  async function ask(user, method, path, body) {
    const headers = { Cookie: user.cookie, 'CF-Connecting-IP': '203.0.113.9' };
    if (method !== 'GET') Object.assign(headers, { Origin: origin, 'X-CSRF-Token': user.csrf });
    if (body) headers['Content-Type'] = 'application/json';
    DB.log.length = 0;
    const res = await worker.fetch(new Request(origin + '/api/me/' + path, { method, headers, body: body && JSON.stringify(body) }), env, {});
    const json = res.status === 204 ? null : await res.json();
    assert.ok(res.status < 300, `${path}: ${res.status} ${JSON.stringify(json)}`);
    return { json, read: DB.log.reduce((n, s) => n + s.read, 0), written: DB.log.reduce((n, s) => n + s.written, 0) };
  }
  const show = (name, cost) => console.log(`${name.padEnd(52)} ${cost.read} / ${cost.written}`);
  const total = () => ({ read: DB.log.reduce((n, s) => n + s.read, 0), written: DB.log.reduce((n, s) => n + s.written, 0) });

  const crowd = await users(bystanders, 'bg');
  await batches(crowd.flatMap((u, i) => [
    D.prepare('INSERT INTO notification_settings(user_id, requests, updated_at) VALUES (?, \'mail\', 1)').bind(u.id),
    D.prepare(`INSERT INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at,password_hash)
      VALUES (?,?,'email','local',?,1,1,'x')`).bind('m' + u.id, u.id, `bg${i}@example.test`),
    D.prepare('INSERT INTO invite_addresses(address_hash, sent_at) VALUES (?, ?)').bind(String(i).padStart(64, '0'), T),
  ]));
  const address = async (who, level) => {
    await D.prepare(`INSERT INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at,password_hash)
      VALUES (?,?,'email','local',?,1,1,'x')`).bind('m' + who.id, who.id, who.id + '@example.test').run();
    await D.prepare('INSERT INTO notification_settings(user_id, requests, updated_at) VALUES (?, ?, 1)').bind(who.id, level).run();
  };
  console.log(`rows read / written, ${bystanders} unrelated people`);
  // The same request to four new people: only the letter differs.
  const request = async (level, on) => {
    const from = await person('from' + (++games)), to = await person('to' + (++games));
    await address(to, level);
    env.NOTIFY_MAIL = on ? 'enabled' : undefined;
    const cost = await ask(from, 'POST', 'friend-requests', { to: to.pub });
    return { ...cost, statements: DB.log.length };
  };
  const base = await request('site', false);
  const off = await request('mail', false);
  const site = await request('site', true);
  const before = sent;
  const letter = await request('mail', true);
  assert.equal(sent, before + 1);
  const added = (cost) => ({ read: cost.read - base.read, written: cost.written - base.written });
  show('a request, switch off', base);
  show('- added by the stored choice, switch off', added(off));
  show('- added by the switch, choice on the site', added(site));
  show('- added by a letter', added(letter));

  env.INVITE_MAIL = 'enabled';
  const host = await person('host', { age: 40 });
  await ask(host, 'POST', 'invites/link', {});
  const invite = async (email) => ask(host, 'POST', 'invites/mail', { email });
  const first = await invite('new@example.test');
  assert.equal(sent, before + 2);
  show('invitation letter, the whole request', first);
  const repeat = await invite('new@example.test');
  show('the same address again', repeat);
  const post = async (token) => {
    DB.log.length = 0;
    const res = await worker.fetch(new Request(origin + '/api/mail/unsubscribe?t=' + token,
      { method: 'POST', headers: { 'CF-Connecting-IP': '203.0.113.9' } }), env, {});
    assert.equal(res.status, 200);
    return total();
  };
  const row = await D.prepare("SELECT unsubscribe_token t FROM notification_settings WHERE requests = 'mail' LIMIT 1").first();
  const stopped = await post(row.t);
  show('unsubscribe from notifications', stopped);
  show('unsubscribe again', await post(row.t));

  // Rows of one person against another differ by a few; the statements must be the very same.
  const costs = { noticeOffStatements: off.statements - base.statements, noticeOffRead: added(off).read, noticeOffWritten: added(off).written, noticeSiteRead: added(site).read,
    noticeSiteWritten: added(site).written, noticeRead: added(letter).read, noticeWritten: added(letter).written,
    inviteRead: first.read, inviteWritten: first.written, repeatRead: repeat.read, stopRead: stopped.read, stopWritten: stopped.written };
  for (const [name, limit] of Object.entries(LIMITS)) assert.ok(costs[name] <= limit, `${name}: ${costs[name]} > ${limit}`);
  console.log('Passed: ' + Object.entries(LIMITS).map(([k, v]) => `${k} ${costs[k]} <= ${v}`).join(', '));
} finally {
  await mf.dispose();
}
