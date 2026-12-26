// Phase 11.1: the staff role, the confirmation with the recorded Google and the routes under
// /api/staff/, against the real Worker and SQL. Google and WG are local doubles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import worker from '../worker/src/index.js';
import stagingWorker from '../staging/index.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';
import { counter } from '../worker/src/auth/guard.js';
import { STAFF_ROUTES, checkRoutes } from '../worker/src/auth/staff.js';
import { deriveKey, googleFlow, origin, owner, setup, wgFlow } from './harness.mjs';

const GOOGLE = 'https://accounts.google.com';
const now = () => Math.floor(Date.now() / 1000);
const WEEK = 7 * 86400;

const age = (t, userId) => t.db.prepare('UPDATE auth_identities SET created_at = created_at - ? WHERE user_id = ?').run(WEEK + 60, userId);
const googleOf = (t, userId) => t.db.prepare("SELECT id FROM auth_identities WHERE user_id = ? AND provider = 'google'").get(userId).id;
const appoint = (t, who, by = null) => t.db.prepare('INSERT INTO staff(user_id, role, identity_id, granted_by, granted_at) VALUES (?,?,?,?,?)')
  .run(who.userId, by ? 'moderator' : 'admin', googleOf(t, who.userId), by?.userId ?? null, now());
const dismiss = (t, who, by) => t.db.prepare('UPDATE staff SET revoked_by = ?, revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL')
  .run(by.userId, now(), who.userId);
const confirm = (t, who, at = now()) => t.db.prepare('UPDATE sessions SET staff_at = ? WHERE user_id = ?').run(at, who.userId);
const stampOf = (t, who) => t.db.prepare('SELECT staff_at FROM sessions WHERE user_id = ? AND revoked_at IS NULL').get(who.userId).staff_at;

// A profile with one old enough Google and a session.
async function person(t, sub, { googles = 1, old = true } = {}) {
  const store = userStore(t.env);
  const proof = googles ? { provider: 'google', issuer: GOOGLE, sub } : { provider: 'email', email: sub + '@example.test', passwordHash: 'x' };
  const reg = store.registration(proof);
  await t.env.DB.batch(reg.statements);
  if (googles > 1) await t.env.DB.batch(store.addIdentity(reg.userId, { provider: 'google', issuer: GOOGLE, sub: sub + '-second' }));
  if (old) age(t, reg.userId);
  const who = { userId: reg.userId, publicId: reg.publicId, cookie: (await issueSession(t.env, reg.userId)).split(';')[0] };
  return who;
}

async function call(t, who, method, path, { body, headers = {}, env = t.env, entry = worker } = {}) {
  const h = { 'CF-Connecting-IP': '203.0.113.7', ...headers };
  if (who) {
    h.Cookie = who.cookie;
    if (method !== 'GET') {
      if (!('Origin' in h)) h.Origin = origin;
      if (!('X-CSRF-Token' in h)) h['X-CSRF-Token'] = (await (await worker.fetch(new Request(origin + '/api/auth/session', { headers: { Cookie: who.cookie } }), t.env, {})).json()).csrf;
    }
  }
  for (const [k, v] of Object.entries(h)) if (v === null || v === undefined) delete h[k];
  if (body) h['Content-Type'] = 'application/json';
  const res = await entry.fetch(new Request(origin + path, { method, headers: h, body: body && JSON.stringify(body) }), env, {});
  const text = await res.text();
  return { status: res.status, text, headers: [...res.headers], json: text ? JSON.parse(text) : null };
}

const bytes = (r) => JSON.stringify([r.status, r.headers, r.text]);

async function world() {
  const t = await setup({ MODERATION: 'enabled' });
  const admin = await person(t, 'admin');
  appoint(t, admin);
  confirm(t, admin);
  const mod = await person(t, 'mod-google-subject');
  appoint(t, mod, admin);
  confirm(t, mod);
  const unknown = await call(t, null, 'GET', '/api/me/no-such-path');
  assert.equal(unknown.status, 404);
  return { t, admin, mod, unknown: bytes(unknown) };
}

// project-docs/MODERATION_API.md, the table "Команда", written out by hand.
const CODE = '0123456789';
const CONTRACT = [
  ['GET', '/api/staff/cases', 'moderator', 'session'],
  ['GET', '/api/staff/cases/:code', 'moderator', 'session'],
  ['POST', '/api/staff/cases/:code/decision', 'moderator', 'fresh'],
  ['POST', '/api/staff/cases/:code/escalate', 'moderator', 'fresh'],
  ['POST', '/api/staff/cases/:code/reports/:n/clear', 'admin', 'fresh'],
  ['GET', '/api/staff/appeals', 'admin', 'session'],
  ['POST', '/api/staff/appeals/:code/decision', 'admin', 'fresh'],
  ['POST', '/api/staff/people/search', 'admin', 'fresh'],
  ['POST', '/api/staff/people/:id/sanctions', 'admin', 'fresh'],
  ['POST', '/api/staff/sanctions/:code/lift', 'admin', 'fresh'],
  ['GET', '/api/staff/log', 'moderator', 'session'],
  ['GET', '/api/staff/team', 'admin', 'fresh'],
  ['POST', '/api/staff/team', 'admin', 'fresh'],
  ['DELETE', '/api/staff/team/:id', 'admin', 'fresh'],
];

test('the route table is the one of the contract', () => {
  assert.deepEqual(STAFF_ROUTES.map((r) => [r.method, r.path, r.role, r.confirm]), CONTRACT);
});

test('a route without a known role or confirmation stops the module from loading', () => {
  const good = { method: 'GET', path: '/api/staff/x', role: 'admin', confirm: 'fresh', handler() {} };
  assert.equal(checkRoutes([good]).length, 1);
  for (const bad of [{ role: undefined }, { role: 'owner' }, { confirm: undefined }, { confirm: 'none' }, { handler: undefined }, { method: 'PATCH' }]) {
    assert.throws(() => checkRoutes([good, { ...good, ...bad }]), /Invalid staff route/);
  }
});

test('every route answers each kind of caller as the contract says', async () => {
  const { t, admin, mod, unknown } = await world();
  const plain = await person(t, 'plain');
  const revoked = await person(t, 'revoked');
  appoint(t, revoked, admin);
  confirm(t, revoked);
  dismiss(t, revoked, admin);
  confirm(t, revoked); // even with a stamp that somebody left
  const target = await person(t, 'target');
  const extra = {};
  for (const [key, by, at] of [['staleMod', admin, now() - 901], ['bareMod', admin, null],
    ['staleAdmin', null, now() - 901], ['bareAdmin', null, null]]) {
    extra[key] = await person(t, key);
    appoint(t, extra[key], by);
    confirm(t, extra[key], at);
  }
  const callers = { out: null, plain, mod, admin, revoked, ...extra, off: admin };

  // H: the common 404. C: 401 staff_confirm. R: the handler is reached. O: 200.
  // What a reached handler answers here: an empty queue, no such case, a body it does not take. The rest
  // is not made yet (not_found).
  const reached = [200, 404, 400, 400, 404, 404, 404, 404, 404, 404, 404];
  const columns = ['out', 'plain', 'mod', 'admin', 'revoked', 'staleMod', 'bareMod', 'staleAdmin', 'bareAdmin', 'off'];
  const modSession = 'H H R R H R C R C H';
  const modFresh = 'H H R R H C C C C H';
  const adminSession = 'H H H R H H H R C H';
  const adminFresh = 'H H H R H H H C C H';
  const adminMade = 'H H H O H H H C C H';
  const rows = [modSession, modSession, modFresh, modFresh, adminFresh, adminSession, adminFresh, adminFresh,
    adminFresh, adminFresh, modSession, adminMade, adminMade, adminMade];

  for (const [i, [method, pattern]] of CONTRACT.entries()) {
    const path = pattern.replace(':code', CODE).replace(':n', '1').replace(':id', target.publicId);
    const body = method === 'POST' ? { id: target.publicId } : undefined;
    for (const [j, name] of columns.entries()) {
      const who = callers[name];
      const bucket = who && (await counter(t.env, method === 'GET' ? 'staff:user' : 'staff_write:user', who.userId)).bucket;
      const hits = () => (bucket && t.db.prepare('SELECT hits FROM auth_limits WHERE bucket = ?').get(bucket)?.hits) || 0;
      const before = hits();
      const env = name === 'off' ? { ...t.env, MODERATION: 'disabled' } : t.env;
      const res = await call(t, who, method, path, { body, env });
      const label = `${name} ${method} ${pattern}`;
      const want = rows[i].split(' ')[j];
      if (want === 'H') {
        assert.equal(bytes(res), unknown, label);
        assert.equal(hits(), before, label);
      } else if (want === 'C') {
        assert.deepEqual([res.status, res.json], [401, { error: 'staff_confirm' }], label);
      } else {
        assert.equal(res.status, want === 'O' ? 200 : reached[i], label + ' ' + res.text);
        assert.equal(hits(), before + 1, label);
      }
    }
  }
});

test('unknown staff paths look like any unknown path to everybody', async () => {
  const { t, admin, unknown } = await world();
  for (const who of [null, admin]) {
    for (const path of ['/api/staff', '/api/staff/nothing', '/api/staff/team/a/b']) {
      assert.equal(bytes(await call(t, who, 'GET', path)), unknown, path);
    }
  }
});

test('a role sent by the client is ignored', async () => {
  const { t, admin, mod, unknown } = await world();
  const plain = await person(t, 'plain');
  const headers = { 'X-Role': 'admin', Role: 'admin' };
  const body = { role: 'admin', staff: { role: 'admin' } };
  for (const who of [plain, mod]) {
    assert.equal(bytes(await call(t, who, 'GET', '/api/staff/team?role=admin', { headers })), unknown);
    assert.equal(bytes(await call(t, who, 'POST', '/api/staff/team?role=admin', { headers, body: { ...body, id: plain.publicId } })), unknown);
  }
  const res = await call(t, admin, 'POST', '/api/staff/team', { headers, body: { ...body, id: plain.publicId } });
  assert.equal(res.status, 200);
  assert.equal(t.db.prepare('SELECT role FROM staff WHERE user_id = ?').get(plain.userId).role, 'moderator');
});

test('origin, CSRF, method and limits are checked only for people with the role', async () => {
  const { t, admin, unknown } = await world();
  const plain = await person(t, 'plain');
  const post = (who, headers) => call(t, who, 'POST', '/api/staff/team', { headers, body: { id: plain.publicId } });
  for (const headers of [{ Origin: 'https://evil.test' }, { Origin: null }, { 'X-CSRF-Token': null }, { 'X-CSRF-Token': 'wrong' }]) {
    assert.equal((await post(admin, { ...headers })).status, 403);
    assert.equal(bytes(await post(plain, { ...headers })), unknown);
  }
  assert.equal((await call(t, admin, 'DELETE', '/api/staff/team/' + plain.publicId, { headers: { 'X-CSRF-Token': null } })).status, 403);
  assert.equal((await call(t, admin, 'GET', '/api/staff/team', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.equal((await call(t, admin, 'DELETE', '/api/staff/team')).status, 405);
  assert.equal(bytes(await call(t, plain, 'DELETE', '/api/staff/team')), unknown);
  assert.equal(t.db.prepare('SELECT count(*) n FROM staff').get().n, 2);
  for (const [name, method] of [['staff_write:user', 'POST'], ['staff:user', 'GET']]) {
    const c = await counter(t.env, name, admin.userId);
    t.db.prepare('INSERT OR REPLACE INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start, c.max);
    const res = await call(t, admin, method, '/api/staff/team', { body: method === 'POST' ? { id: plain.publicId } : undefined });
    assert.deepEqual([res.status, res.json], [429, { error: 'rate_limited' }], name);
  }
});

async function reauthGoogle(t, identity, sub) {
  t.state.googleClaims = { sub };
  const start = await t.post('/api/auth/reauth/google/start', { identity_id: identity }, true);
  assert.equal(start.status, 200);
  const url = new URL((await start.json()).url);
  t.state.nonce = url.searchParams.get('nonce');
  const res = await t.send('/api/auth/google/callback?' + new URLSearchParams({ state: url.searchParams.get('state'), code: 'synthetic-code' }));
  assert.match(res.headers.get('Location'), /reauthenticated$/);
}

async function google(t, sub, purpose = 'login') {
  t.state.googleClaims = { sub };
  return (await googleFlow(t, purpose)).code;
}

test('only the Google written in the role opens the panel', async () => {
  const t = await setup({ MODERATION: 'enabled' });
  const admin = await person(t, 'admin');
  appoint(t, admin);
  assert.equal(await google(t, 'g-1'), 'registered');
  const userId = t.db.prepare("SELECT user_id FROM auth_identities WHERE subject = 'g-1'").get().user_id;
  const me = () => t.send('/api/auth/me').then((r) => r.json());
  const panel = async () => (await t.send('/api/staff/log')).status;
  // The session of this browser: the newest one.
  const stamp = () => t.db.prepare('SELECT staff_at FROM sessions WHERE user_id = ? AND revoked_at IS NULL ORDER BY rowid DESC LIMIT 1').get(userId).staff_at;
  const login = async (sub) => {
    t.jar.clear();
    assert.equal(await google(t, sub), 'signed_in');
  };

  // A second method added with the mail, before the role: its password proves nothing for the panel.
  assert.equal((await t.post('/api/auth/email/link', { email: owner }, true)).status, 202);
  const key = await deriveKey(owner, 'correct horse battery');
  assert.equal((await t.post('/api/auth/email/complete', { token: t.linkFrom(t.mail.at(-1)), key }, true)).status, 200);
  assert.equal(await wgFlow(t, 'link'), 'linked');
  age(t, userId);
  const recorded = googleOf(t, userId);
  appoint(t, { userId }, admin);

  assert.deepEqual((await me()).staff, { role: 'moderator', identity_id: recorded, open: false, confirmed: false });
  assert.equal(await panel(), 401);
  await reauthGoogle(t, recorded, 'g-1');
  assert.deepEqual((await me()).staff, { role: 'moderator', identity_id: recorded, open: true, confirmed: true });
  assert.equal(await panel(), 404); // the handler is not made yet
  assert.equal((await (await t.send('/api/staff/log')).json()).error, 'not_found');

  // Password: signing in does not open, reauthentication neither opens nor renews.
  t.jar.clear();
  assert.equal((await t.post('/api/auth/login', { email: owner, key })).status, 200);
  assert.equal(await panel(), 401);
  const identity = (provider) => t.db.prepare('SELECT id FROM auth_identities WHERE user_id = ? AND provider = ?').get(userId, provider).id;
  const password = async () => assert.equal((await t.post('/api/auth/reauth/password', { identity_id: identity('email'), key }, true)).status, 200);
  await password();
  assert.equal(stamp(), null);
  confirm(t, { userId }, now() - 1000);
  const old = stamp();
  await password();
  assert.equal(stamp(), old);

  // WG: the same.
  t.jar.clear();
  assert.equal(await wgFlow(t), 'signed_in');
  assert.equal(stamp(), null);
  assert.equal(await panel(), 401);
  const wg = async () => {
    assert.equal((await t.post('/api/auth/reauth/wg/start', { identity_id: identity('wg') }, true)).status, 200);
    const back = new URL(t.state.redirect);
    back.search = new URLSearchParams({ status: 'ok', account_id: String(t.state.wgAccount), access_token: 'a'.repeat(40) });
    assert.match((await t.send(back.pathname + back.search)).headers.get('Location'), /reauthenticated$/);
  };
  await wg();
  assert.equal(stamp(), null);
  assert.equal(await panel(), 401);
  confirm(t, { userId }, now() - 1000);
  const aged = stamp();
  await wg();
  assert.equal(stamp(), aged);

  // Signing in with the recorded Google is a proof.
  await login('g-1');
  assert.equal(typeof stamp(), 'number');
  assert.equal(await panel(), 404);
  assert.equal((await me()).staff.confirmed, true);

  // A Google added later keeps what was proved, and proves nothing itself.
  confirm(t, { userId }, now() - 1000);
  const kept = stamp();
  assert.equal(await google(t, 'g-2', 'link'), 'linked');
  assert.equal(stamp(), kept);
  const second = t.db.prepare("SELECT id FROM auth_identities WHERE subject = 'g-2'").get().id;
  await reauthGoogle(t, second, 'g-2');
  assert.equal(stamp(), kept);
  await login('g-2');
  assert.equal(stamp(), null);
  await reauthGoogle(t, second, 'g-2');
  assert.equal(await panel(), 401);
  await reauthGoogle(t, recorded, 'g-1');
  assert.equal(await panel(), 404);
  assert.equal(typeof stamp(), 'number');

  // The recorded one stays; the other can go.
  const kept409 = await t.post('/api/auth/identities/remove', { id: recorded }, true);
  assert.equal(kept409.status, 409);
  assert.deepEqual(await kept409.json(), { error: 'staff_identity' });
  assert.equal(t.db.prepare('SELECT count(*) n FROM auth_identities WHERE id = ?').get(recorded).n, 1);
  assert.equal((await t.post('/api/auth/identities/remove', { id: second }, true)).status, 200);
});

test('with moderation off nothing of it is written or shown', async () => {
  const t = await setup({ MODERATION: 'enabled' });
  const admin = await person(t, 'admin');
  appoint(t, admin);
  t.env.MODERATION = 'disabled';
  assert.equal(await google(t, 'g-1'), 'registered');
  const userId = t.db.prepare("SELECT user_id FROM auth_identities WHERE subject = 'g-1'").get().user_id;
  age(t, userId);
  appoint(t, { userId }, admin);
  await reauthGoogle(t, googleOf(t, userId), 'g-1');
  t.jar.clear();
  assert.equal(await google(t, 'g-1'), 'signed_in');
  assert.equal(t.db.prepare('SELECT count(*) n FROM sessions WHERE staff_at IS NOT NULL').get().n, 0);
  assert.equal('staff' in await (await t.send('/api/auth/me')).json(), false);
  assert.equal((await (await t.send('/api/auth/config')).json()).moderation, false);
  t.env.MODERATION = 'enabled';
  assert.equal((await (await t.send('/api/auth/config')).json()).moderation, true);
});

test('a person without a role has no staff key', async () => {
  const t = await setup({ MODERATION: 'enabled' });
  await google(t, 'g-1');
  assert.equal('staff' in await (await t.send('/api/auth/me')).json(), false);
});

test('a role is granted only to a person with exactly one Google of at least a week', async () => {
  const { t, admin } = await world();
  const grant = (id) => call(t, admin, 'POST', '/api/staff/team', { body: { id } });
  const answers = [];
  for (const [sub, options] of [['none', { googles: 0 }], ['two', { googles: 2 }], ['young', { old: false }]]) {
    const res = await grant((await person(t, sub, options)).publicId);
    assert.deepEqual([res.status, res.json], [409, { error: 'staff_identity' }], sub);
    answers.push(res.text);
  }
  assert.equal(new Set(answers).size, 1);
  const fine = await person(t, 'fine');
  const suspended = await person(t, 'suspended');
  t.db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(suspended.userId);
  assert.deepEqual((await grant(suspended.publicId)).json, { error: 'staff_target' });
  assert.equal((await grant('11111111-1111-4111-8111-111111111111')).status, 404);
  assert.equal((await grant('nonsense')).status, 400);
  assert.equal((await grant(fine.publicId)).status, 200);
  assert.deepEqual((await grant(fine.publicId)).json, { error: 'staff_target' });
  assert.deepEqual((await grant(admin.publicId)).json, { error: 'staff_target' });
  assert.equal(t.db.prepare("SELECT count(*) n FROM staff WHERE role = 'admin'").get().n, 1);
});

test('the team list holds public fields only', async () => {
  const { t, admin, mod } = await world();
  t.db.prepare("UPDATE user_profiles SET display_name = 'Boss' WHERE user_id = ?").run(admin.userId);
  // Something that would be noticed: a mail address and a Google subject of the moderator.
  await t.env.DB.batch(userStore(t.env).addIdentity(mod.userId, { provider: 'email', email: 'hidden-address@example.test', passwordHash: 'x' }));
  const res = await call(t, admin, 'GET', '/api/staff/team');
  assert.deepEqual(res.json.items.map((i) => [i.id, i.role, i.name, i.granted_by]), [
    [admin.publicId, 'admin', 'Boss', null], [mod.publicId, 'moderator', null, 'Boss'],
  ]);
  for (const item of res.json.items) {
    assert.deepEqual(Object.keys(item), ['id', 'name', 'avatar', 'role', 'granted_at', 'granted_by']);
    assert.deepEqual(Object.keys(item.avatar), ['kind', 'id']);
  }
  const me = await call(t, admin, 'GET', '/api/auth/me');
  for (const secret of [admin.userId, mod.userId, 'accounts.google.com', 'mod-google-subject', 'hidden-address', googleOf(t, mod.userId)]) {
    assert.ok(!res.text.includes(secret), secret);
  }
  assert.ok(!JSON.stringify(me.json.staff).includes(admin.userId));
});

test('a revoked moderator loses the panel with the next request', async () => {
  const { t, admin, mod, unknown } = await world();
  assert.equal((await call(t, mod, 'GET', '/api/staff/log')).json.error, 'not_found');
  assert.notEqual(bytes(await call(t, mod, 'GET', '/api/staff/log', { headers: { 'Sec-Fetch-Site': 'cross-site' } })), unknown);
  assert.equal((await call(t, admin, 'DELETE', '/api/staff/team/' + mod.publicId)).status, 200);
  assert.equal(stampOf(t, mod), null);
  assert.equal(bytes(await call(t, mod, 'GET', '/api/staff/log', { headers: { 'Sec-Fetch-Site': 'cross-site' } })), unknown);
  assert.equal('staff' in (await call(t, mod, 'GET', '/api/auth/me')).json, false);
  assert.equal((await call(t, admin, 'DELETE', '/api/staff/team/' + mod.publicId)).status, 404);
});

test('no route revokes an administrator, also not another one', async () => {
  const { t, admin, mod } = await world();
  const other = await person(t, 'other-admin');
  appoint(t, other);
  confirm(t, other);
  const remove = (who, id) => call(t, who, 'DELETE', '/api/staff/team/' + id);
  const nobody = bytes(await remove(admin, '11111111-1111-4111-8111-111111111111'));
  for (const [who, id] of [[admin, other.publicId], [other, admin.publicId], [admin, admin.publicId], [admin, 'nonsense']]) {
    assert.equal(bytes(await remove(who, id)), nobody);
  }
  assert.equal(t.db.prepare("SELECT count(*) n FROM staff WHERE role = 'admin' AND revoked_at IS NULL").get().n, 2);
  assert.equal((await remove(other, mod.publicId)).status, 200);
});

test('a role or a confirmation that ends during the request stops the statement itself', async () => {
  const { t, admin, mod } = await world();
  const other = await person(t, 'other-admin');
  appoint(t, other);
  const target = await person(t, 'target');
  const { DB } = t.env;
  const during = async (match, change, send) => {
    t.env.DB = { ...DB, prepare: (sql) => {
      if (match.test(sql)) change();
      return DB.prepare(sql);
    } };
    const res = await send();
    t.env.DB = DB;
    return res;
  };
  const stale = () => confirm(t, admin, now() - 901);
  const requests = [
    [/^SELECT u\.public_id/, () => call(t, admin, 'GET', '/api/staff/team')],
    [/^INSERT INTO staff/, () => call(t, admin, 'POST', '/api/staff/team', { body: { id: target.publicId } })],
    [/^UPDATE staff/, () => call(t, admin, 'DELETE', '/api/staff/team/' + mod.publicId)],
  ];
  for (const [match, send] of requests) {
    confirm(t, admin);
    assert.equal((await during(match, stale, send)).status, 404);
  }
  confirm(t, admin);
  let done = false;
  const demote = () => {
    if (!done) dismissAdmin();
    done = true;
  };
  const dismissAdmin = () => t.db.prepare('UPDATE staff SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now(), admin.userId);
  assert.equal((await during(/^INSERT INTO staff/, demote, requests[1][1])).status, 404);
  assert.equal(t.db.prepare('SELECT count(*) n FROM staff WHERE user_id IN (?,?) AND revoked_at IS NULL').get(target.userId, mod.userId).n, 1);
});

test('nothing in the Worker writes an administrator', () => {
  const root = new URL('../worker/src/', import.meta.url);
  const found = [];
  for (const file of readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.js'))) {
    const source = readFileSync(new URL(file.replaceAll('\\', '/'), root), 'utf8');
    for (const m of source.matchAll(/\b(INSERT(\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM)\s+staff\b[^`]*/gi)) {
      found.push(m[1].toUpperCase());
      if (m[1].toUpperCase() === 'UPDATE') assert.match(m[0], /role = 'moderator'/);
      else assert.match(m[0], /SELECT u\.id, 'moderator',/);
      assert.doesNotMatch(m[0], /'admin'/);
    }
  }
  assert.deepEqual(found.sort(), ['INSERT INTO', 'UPDATE']);
});

test('staging serves the staff routes and forbids scripts from elsewhere and frames', async () => {
  const { t, admin } = await world();
  const env = { ...t.env, STAGE: 'phase02', STAGE_KEY: 'k'.repeat(40) };
  const headers = { 'X-Stage-Key': env.STAGE_KEY };
  const res = await call(t, admin, 'GET', '/api/staff/team', { env, entry: stagingWorker, headers });
  assert.equal(res.status, 200, res.text);
  const got = Object.fromEntries(res.headers);
  for (const part of ["script-src 'self'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'"]) {
    assert.ok(got['content-security-policy'].includes(part), part);
  }
  assert.equal(got['x-frame-options'], 'DENY');
  const off = await call(t, admin, 'GET', '/api/staff/team', { env: { ...env, MODERATION: 'disabled' }, entry: stagingWorker, headers });
  assert.equal(off.status, 404);
});

test('a Google that becomes the one of a role while it is being linked answers as one in use', async () => {
  const t = await setup({ MODERATION: 'enabled' });
  const admin = await person(t, 'admin');
  appoint(t, admin);
  assert.equal(await google(t, 'g-1'), 'registered');
  const { DB } = t.env;
  let raced = false;
  t.env.DB = { ...DB, batch: async (list) => {
    // Between the look for an owner and the write somebody gets the role with this very Google.
    if (!raced && list.some((s) => s.sql.includes('INSERT INTO auth_identities'))) {
      raced = true;
      appoint(t, await person(t, 'g-raced'), admin);
    }
    return DB.batch(list);
  } };
  assert.equal(await google(t, 'g-raced', 'link'), 'identity_in_use');
  t.env.DB = DB;
  assert.equal(raced, true);
});
