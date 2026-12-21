// Phase 03 authentication against the real SQL in node:sqlite. Google, WG and Resend are
// replaced by a local fetch double: these tests do not prove the real providers work.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeD1 } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import stagingWorker from '../staging/index.js';
import { CLIENT_KDF } from '../worker/src/auth/password.js';

const origin = 'https://app.test';
const migrations = ['0001_user_core', '0002_sessions', '0003_auth']
  .map((f) => readFileSync(new URL(`../worker/migrations/${f}.sql`, import.meta.url), 'utf8'));
const fixture = readFileSync(new URL('../staging/fixture.sql', import.meta.url), 'utf8');
const owner = 'owner@example.test';

// Matches docs/js/auth.js. Fewer iterations keep the suite fast; the server only checks the shape.
async function deriveKey(email, password, iterations = 1000) {
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations,
    salt: enc.encode(CLIENT_KDF.salt + email.trim().toLowerCase()) }, material, 256);
  return Buffer.from(bits).toString('base64url');
}

function providers() {
  const mail = [];
  const calls = [];
  const state = { googleClaims: {}, wgAccount: 500, prolongAccount: null, nickname: 'RealOwner', tokenOk: true };
  const fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const form = init.body instanceof URLSearchParams ? init.body : new URLSearchParams(url.search);
    calls.push(url.origin + url.pathname);
    if (url.href === 'https://api.resend.com/emails') {
      mail.push({ ...JSON.parse(init.body), key: init.headers['Idempotency-Key'] });
      return Response.json({ id: 'synthetic' });
    }
    if (url.href === 'https://oauth2.googleapis.com/token') {
      assert.equal(form.get('grant_type'), 'authorization_code');
      assert.match(form.get('code_verifier'), /^[A-Za-z0-9_-]{43}$/);
      if (!state.tokenOk) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      const claims = { iss: 'accounts.google.com', aud: 'gid', exp: Date.now() / 1000 + 300, iat: Date.now() / 1000,
        sub: 'g-1', nonce: state.nonce, ...state.googleClaims };
      const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
      return Response.json({ id_token: `${part({ alg: 'RS256' })}.${part(claims)}.sig` });
    }
    if (url.pathname === '/wot/auth/login/') {
      assert.equal(form.get('nofollow'), '1');
      state.redirect = form.get('redirect_uri');
      return Response.json({ status: 'ok', data: { location: 'https://eu.wargaming.net/id/openid/?x=1' } });
    }
    if (url.pathname === '/wot/auth/prolongate/') {
      if (form.get('access_token') !== 'a'.repeat(40)) return Response.json({ status: 'error', error: { message: 'INVALID_ACCESS_TOKEN' } });
      return Response.json({ status: 'ok', data: { access_token: 'b'.repeat(40), account_id: state.prolongAccount ?? state.wgAccount } });
    }
    if (url.pathname === '/wot/account/info/') {
      return Response.json({ status: 'ok', data: { [form.get('account_id')]: { nickname: state.nickname } } });
    }
    if (url.pathname === '/wot/auth/logout/') {
      state.loggedOut = [...(state.loggedOut || []), form.get('access_token')];
      return Response.json({ status: 'ok', data: null });
    }
    throw new Error('unexpected fetch ' + url.href);
  };
  return { mail, calls, state, fetch };
}

async function setup(extra = {}) {
  const DB = makeD1();
  for (const sql of migrations) DB.raw.exec(sql);
  DB.raw.exec(fixture);
  const env = {
    DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40),
    GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret', WG_APPLICATION_ID: 'wgid',
    RESEND_API_KEY: 're_test', EMAIL_ALLOWLIST: owner, ...extra,
  };
  const p = providers();
  globalThis.fetch = p.fetch;
  const jar = new Map();
  const send = async (path, { method = 'GET', body, headers = {}, cookies = true, ip = '203.0.113.1' } = {}) => {
    const h = { 'CF-Connecting-IP': ip, ...headers };
    if (method === 'POST' && !('Origin' in headers)) h.Origin = origin;
    if (body) h['Content-Type'] = 'application/json';
    if (cookies && jar.size) h.Cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await worker.fetch(new Request(origin + path, { method, headers: h, body: body && JSON.stringify(body) }), env, {});
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split('; ');
      const [k, v] = pair.split('=');
      if (attrs.includes('Max-Age=0')) jar.delete(k); else jar.set(k, v);
    }
    return res;
  };
  const csrf = async () => (await (await send('/api/auth/session')).json()).csrf;
  const post = async (path, body, withCsrf = false) => send(path, {
    method: 'POST', body, headers: withCsrf ? { 'X-CSRF-Token': await csrf() } : {},
  });
  const linkFrom = (m) => m.text.match(/#\/auth\/(?:verify|reset)\/([A-Za-z0-9_-]{43})/)[1];
  return { env, db: DB.raw, send, post, csrf, jar, ...p, linkFrom };
}

async function registerByEmail(t, email = owner, password = 'correct horse battery') {
  assert.equal((await t.post('/api/auth/email/register', { email: ' Owner@Example.test ' })).status, 202);
  const token = t.linkFrom(t.mail.at(-1));
  const inspect = await (await t.post('/api/auth/email/inspect', { token })).json();
  assert.deepEqual(inspect, { purpose: 'register', email });
  const res = await t.post('/api/auth/email/complete', { token, key: await deriveKey(email, password) });
  assert.equal(res.status, 201);
  return token;
}

const userCount = (db) => db.prepare('SELECT count(*) n FROM users').get().n;

test('email registration, one-time link, login and neutral responses', async () => {
  const t = await setup();
  const token = await registerByEmail(t);
  assert.equal(t.mail[0].from, 'TankPulse <onboarding@resend.dev>');
  assert.deepEqual(t.mail[0].to, [owner]);
  assert.ok(t.jar.has('__Host-tankpulse'));
  // The link works once.
  const replay = await t.post('/api/auth/email/complete', { token, key: await deriveKey(owner, 'other password') });
  assert.equal(replay.status, 400);
  assert.equal((await replay.json()).error, 'invalid_token');
  // A known address gets the same answer and a notice instead of a second profile.
  t.jar.clear();
  assert.equal((await t.post('/api/auth/email/register', { email: owner })).status, 202);
  assert.match(t.mail.at(-1).subject, /Вхід/);
  assert.equal(t.db.prepare("SELECT count(*) n FROM auth_attempts WHERE purpose='register'").get().n, 1);
  // Unknown and suppressed recipients still get 202 and no email.
  const sent = t.mail.length;
  assert.equal((await t.post('/api/auth/email/register', { email: 'stranger@example.test' })).status, 202);
  assert.equal((await t.post('/api/auth/password/forgot', { email: 'nobody@example.test' })).status, 202);
  assert.equal(t.mail.length, sent);
  assert.equal((await t.post('/api/auth/email/register', { email: 'not an email' })).status, 400);
  // Login.
  const bad = await t.post('/api/auth/login', { email: owner, key: await deriveKey(owner, 'wrong password') });
  assert.equal(bad.status, 401);
  assert.equal((await bad.json()).error, 'invalid_credentials');
  const unknown = await t.post('/api/auth/login', { email: 'nobody@example.test', key: await deriveKey('nobody@example.test', 'x'.repeat(12)) });
  assert.equal((await unknown.json()).error, 'invalid_credentials');
  const ok = await t.post('/api/auth/login', { email: owner, key: await deriveKey(owner, 'correct horse battery') });
  assert.equal(ok.status, 200);
  const me = await (await t.send('/api/auth/me')).json();
  assert.deepEqual(me.identities.map((i) => [i.provider, i.label]), [['email', owner]]);
  assert.equal(me.recent, true);
  // Storage and audit hold no secret material.
  const stored = t.db.prepare("SELECT password_hash FROM auth_identities WHERE provider='email'").get().password_hash;
  assert.match(stored, /^v1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
  // Attempts keep the address they confirm; the audit log keeps no address at all.
  const auditDump = JSON.stringify(t.db.prepare('SELECT * FROM audit_logs').all());
  const dump = auditDump + JSON.stringify(t.db.prepare('SELECT * FROM auth_attempts').all());
  for (const secret of [token, '203.0.113.1', await deriveKey(owner, 'correct horse battery')]) assert.ok(!dump.includes(secret), secret);
  assert.ok(!auditDump.includes(owner));
  const actions = t.db.prepare("SELECT action||':'||outcome a FROM audit_logs ORDER BY created_at").all().map((r) => r.a);
  for (const a of ['mail_register:ok', 'register:ok', 'login:denied', 'login:ok']) assert.ok(actions.includes(a), a);
});

test('origin, flags and CSRF guard every state change', async () => {
  const t = await setup();
  assert.equal((await t.send('/api/auth/login', { method: 'POST', body: {}, headers: { Origin: 'https://evil.test' } })).status, 403);
  assert.equal((await t.send('/api/auth/login', { method: 'POST', body: {}, headers: { Origin: null } })).status, 403);
  assert.equal((await t.send('/api/auth/login')).status, 405);
  assert.equal((await t.send('/api/auth/nope')).status, 404);
  await registerByEmail(t);
  const noCsrf = await t.post('/api/auth/logout-all', {});
  assert.equal(noCsrf.status, 403);
  assert.equal((await t.post('/api/auth/password/change', { current: 'x', key: 'y' }, false)).status, 403);
  t.env.APP_ORIGIN = 'https://other.test';
  assert.equal((await t.send('/api/auth/config')).status, 404);
  t.env.APP_ORIGIN = origin;
  t.env.AUTH_SESSIONS = undefined;
  assert.equal((await t.send('/api/auth/config')).status, 404);
  t.env.AUTH_SESSIONS = 'enabled';
  t.env.AUTH_SECRET = 'short';
  assert.equal((await t.post('/api/auth/login', { email: owner, key: 'a'.repeat(43) })).status, 503);
});

test('rate limits per email and IP, and the global mail budget', async () => {
  const t = await setup();
  const key = await deriveKey(owner, 'whatever password');
  const codes = [];
  for (let i = 0; i < 11; i++) codes.push((await t.send('/api/auth/login', { method: 'POST', body: { email: owner, key }, ip: `198.51.100.${i}` })).status);
  assert.deepEqual(codes.slice(0, 10), Array(10).fill(401));
  assert.equal(codes[10], 429);
  const mails = [];
  for (let i = 0; i < 4; i++) mails.push((await t.post('/api/auth/email/register', { email: owner })).status);
  assert.deepEqual(mails, [202, 202, 202, 429]);
  assert.equal(t.mail.length, 3);
  assert.ok(t.db.prepare("SELECT count(*) n FROM audit_logs WHERE reason='rate_limited'").get().n >= 2);
});

test('password reset revokes sessions, change needs the current password', async () => {
  const t = await setup();
  await registerByEmail(t);
  const first = t.jar.get('__Host-tankpulse');
  assert.equal((await t.post('/api/auth/password/forgot', { email: owner })).status, 202);
  const token = t.linkFrom(t.mail.at(-1));
  assert.equal((await (await t.post('/api/auth/email/inspect', { token })).json()).purpose, 'reset');
  const reset = await t.post('/api/auth/email/complete', { token, key: await deriveKey(owner, 'second password') });
  assert.equal(reset.status, 200);
  assert.equal(t.jar.has('__Host-tankpulse'), false);
  t.jar.set('__Host-tankpulse', first);
  assert.equal((await t.send('/api/auth/me')).status, 401);
  t.jar.clear();
  assert.equal((await t.post('/api/auth/login', { email: owner, key: await deriveKey(owner, 'correct horse battery') })).status, 401);
  assert.equal((await t.post('/api/auth/login', { email: owner, key: await deriveKey(owner, 'second password') })).status, 200);
  const other = t.jar.get('__Host-tankpulse');
  assert.equal((await t.post('/api/auth/login', { email: owner, key: await deriveKey(owner, 'second password') })).status, 200);
  // Signing in again in the same browser retires the previous session.
  assert.equal(t.db.prepare('SELECT count(*) n FROM sessions WHERE revoked_at IS NULL').get().n, 1);
  const wrong = await t.post('/api/auth/password/change', {
    current: await deriveKey(owner, 'nope nope nope'), key: await deriveKey(owner, 'third password'),
  }, true);
  assert.equal(wrong.status, 401);
  const changed = await t.post('/api/auth/password/change', {
    current: await deriveKey(owner, 'second password'), key: await deriveKey(owner, 'third password'),
  }, true);
  assert.equal(changed.status, 200);
  assert.notEqual(t.jar.get('__Host-tankpulse'), other);
  assert.equal((await t.send('/api/auth/me')).status, 200);
  assert.equal(t.db.prepare('SELECT count(*) n FROM sessions WHERE revoked_at IS NULL').get().n, 1);
});

async function googleFlow(t, purpose = 'login', mutate = (u) => u) {
  const start = await t.post('/api/auth/google/start', { purpose }, purpose === 'link');
  assert.equal(start.status, 200);
  const url = new URL((await start.json()).url);
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(url.searchParams.get('redirect_uri'), origin + '/api/auth/google/callback');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('scope'), 'openid email');
  t.state.nonce = url.searchParams.get('nonce');
  const cb = new URL(origin + '/api/auth/google/callback');
  cb.searchParams.set('state', url.searchParams.get('state'));
  cb.searchParams.set('code', 'synthetic-code');
  const res = await t.send(mutate(cb).pathname + mutate(cb).search);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('Referrer-Policy'), 'no-referrer');
  return { res, code: res.headers.get('Location').split('/').pop(), cb };
}

test('Google login registers once, replays and forged callbacks fail', async () => {
  const t = await setup();
  const { code, cb } = await googleFlow(t);
  assert.equal(code, 'registered');
  assert.equal(t.db.prepare("SELECT subject FROM auth_identities WHERE provider='google'").get().subject, 'g-1');
  // The same callback again: the browser binding is spent.
  const replay = await t.send(cb.pathname + cb.search);
  assert.equal(replay.headers.get('Location'), '/#/auth/result/expired');
  t.jar.clear();
  assert.equal((await googleFlow(t)).code, 'signed_in');
  assert.equal(userCount(t.db), 1);
  for (const [claims, expected] of [[{ nonce: 'other' }, 'provider_error'], [{ aud: 'someone-else' }, 'provider_error'],
    [{ iss: 'https://evil.test' }, 'provider_error'], [{ exp: 1 }, 'provider_error']]) {
    t.state.googleClaims = claims;
    assert.equal((await googleFlow(t)).code, expected);
  }
  t.state.googleClaims = {};
  const forged = await googleFlow(t, 'login', (u) => { u.searchParams.set('state', 'x'.repeat(43)); return u; });
  assert.equal(forged.code, 'expired');
  t.jar.delete('__Host-tankpulse-attempt');
  const noCookie = await t.send('/api/auth/google/callback?state=a&code=b');
  assert.equal(noCookie.headers.get('Location'), '/#/auth/result/expired');
  const cancelled = await googleFlow(t, 'login', (u) => { u.searchParams.set('error', 'access_denied'); return u; });
  assert.equal(cancelled.code, 'cancelled');
});

test('a verified Google email that belongs to an email login is not merged', async () => {
  const t = await setup();
  await registerByEmail(t);
  t.jar.clear();
  t.state.googleClaims = { sub: 'g-2', email: 'OWNER@example.test', email_verified: true };
  assert.equal((await googleFlow(t)).code, 'email_exists');
  assert.equal(userCount(t.db), 1);
  t.state.googleClaims = { sub: 'g-3', email: owner, email_verified: false };
  assert.equal((await googleFlow(t)).code, 'registered');
  assert.equal(userCount(t.db), 2);
});

async function wgFlow(t, purpose = 'login', query = {}) {
  const start = await t.post('/api/auth/wg/start', { purpose }, purpose === 'link');
  assert.equal(start.status, 200);
  assert.equal(new URL((await start.json()).url).hostname, 'eu.wargaming.net');
  const cb = new URL(t.state.redirect);
  assert.match(cb.pathname, /^\/api\/auth\/wg\/callback\/[A-Za-z0-9_-]{43}$/);
  assert.equal(cb.origin, origin);
  assert.equal(cb.search, '');
  if (query.path !== undefined) cb.pathname = query.path;
  delete query.path;
  const params = { status: 'ok', access_token: 'a'.repeat(40), nickname: 'Forged', account_id: String(t.state.wgAccount),
    expires_at: '1', ...query };
  for (const [k, v] of Object.entries(params)) if (v !== null) cb.searchParams.set(k, v);
  const res = await t.send(cb.pathname + cb.search);
  return (res.headers.get('Location') || 'not_found').split('/').pop();
}

test('WG login verifies the token with WG, links the game and revokes tokens', async () => {
  const t = await setup();
  assert.equal(await wgFlow(t), 'registered');
  const game = t.db.prepare('SELECT * FROM game_accounts').get();
  assert.equal(game.account_id, 500);
  assert.equal(game.slot, 1);
  assert.equal(t.db.prepare('SELECT nickname, active FROM players WHERE account_id=500').get().nickname, 'RealOwner');
  assert.deepEqual(t.state.loggedOut.sort(), ['a'.repeat(40), 'b'.repeat(40)]);
  t.jar.clear();
  assert.equal(await wgFlow(t), 'signed_in');
  // The query cannot choose the account: WG answers for the token.
  t.jar.clear();
  t.state.prolongAccount = 777;
  assert.equal(await wgFlow(t), 'provider_error');
  t.state.prolongAccount = null;
  assert.equal(await wgFlow(t, 'login', { access_token: 'c'.repeat(40) }), 'provider_error');
  assert.equal(await wgFlow(t, 'login', { status: 'error', access_token: null }), 'cancelled');
  // The state in the path is mandatory: a forged, missing or mangled one spends the attempt.
  assert.equal(await wgFlow(t, 'login', { path: '/api/auth/wg/callback/' + 'x'.repeat(43) }), 'expired');
  assert.equal(await wgFlow(t, 'login', { path: '/api/auth/wg/callback' }), 'expired');
  assert.equal(await wgFlow(t, 'login', { path: '/api/auth/wg/callback/short' }), 'not_found');
  assert.equal(userCount(t.db), 1);
  const dump = JSON.stringify(t.db.prepare('SELECT * FROM audit_logs').all()) + JSON.stringify(t.db.prepare('SELECT * FROM auth_attempts').all());
  assert.ok(!dump.includes('a'.repeat(40)) && !dump.includes('b'.repeat(40)));
});

test('linking keeps two WG slots, rejects foreign identities and the last login stays', async () => {
  const t = await setup();
  assert.equal(await wgFlow(t), 'registered');
  t.state.wgAccount = 501;
  assert.equal(await wgFlow(t, 'link'), 'linked');
  t.state.wgAccount = 502;
  assert.equal(await wgFlow(t, 'link'), 'slots_full');
  assert.equal(t.db.prepare('SELECT count(*) n FROM game_accounts').get().n, 2);
  assert.equal(t.db.prepare('SELECT count(*) n FROM players WHERE account_id=502').get().n, 0);
  assert.equal((await googleFlow(t, 'link')).code, 'linked');
  t.state.wgAccount = 501;
  assert.equal(await wgFlow(t, 'link'), 'already_linked');
  const me = await (await t.send('/api/auth/me')).json();
  assert.deepEqual(me.identities.map((i) => i.provider).sort(), ['google', 'wg', 'wg']);
  assert.deepEqual(me.games.map((g) => g.slot), [1, 2]);
  // Another user cannot take these keys.
  t.jar.clear();
  t.state.googleClaims = { sub: 'g-9' };
  assert.equal((await googleFlow(t)).code, 'registered');
  t.state.wgAccount = 500;
  assert.equal(await wgFlow(t, 'link'), 'identity_in_use');
  t.state.googleClaims = { sub: 'g-1' };
  assert.equal((await googleFlow(t, 'link')).code, 'identity_in_use');
  assert.equal(userCount(t.db), 2);
  // Removing identities: last one is kept, others revoke the remaining sessions.
  const only = await (await t.send('/api/auth/me')).json();
  assert.equal(only.identities.length, 1);
  const last = await t.post('/api/auth/identities/remove', { id: only.identities[0].id }, true);
  assert.equal(last.status, 409);
  assert.equal((await last.json()).error, 'last_login');
});

test('a foreign WG callback without the state cannot complete a live link attempt', async () => {
  const t = await setup();
  assert.equal((await googleFlow(t)).code, 'registered');
  const start = await t.post('/api/auth/wg/start', { purpose: 'link' }, true);
  assert.equal(start.status, 200);
  // The attacker's own valid token, delivered to the victim's browser without the state.
  const res = await t.send('/api/auth/wg/callback?status=ok&account_id=500&access_token=' + 'a'.repeat(40));
  assert.equal(res.headers.get('Location'), '/#/auth/result/expired');
  assert.equal(t.db.prepare("SELECT count(*) n FROM auth_identities WHERE provider='wg'").get().n, 0);
  assert.equal(t.calls.filter((c) => c.endsWith('/auth/prolongate/')).length, 0);
});

test('an unlinked game is not reclaimed by a WG login of the same account', async () => {
  const t = await setup();
  assert.equal(await wgFlow(t), 'registered');
  assert.equal((await googleFlow(t, 'link')).code, 'linked');
  const me = await (await t.send('/api/auth/me')).json();
  const wg = me.identities.find((i) => i.provider === 'wg');
  assert.equal((await t.post('/api/auth/identities/remove', { id: wg.id }, true)).status, 200);
  t.jar.clear();
  assert.equal(await wgFlow(t), 'game_owned');
  assert.equal(userCount(t.db), 1);
});

test('linking requires a recent sign-in and the same session', async () => {
  const t = await setup();
  assert.equal(await wgFlow(t), 'registered');
  t.db.exec('UPDATE sessions SET issued_at = issued_at - 1000');
  const stale = await t.post('/api/auth/google/start', { purpose: 'link' }, true);
  assert.equal(stale.status, 401);
  assert.equal((await stale.json()).error, 'reauth_required');
  t.db.exec('UPDATE sessions SET issued_at = issued_at + 1000');
  const start = await t.post('/api/auth/google/start', { purpose: 'link' }, true);
  const url = new URL((await start.json()).url);
  t.state.nonce = url.searchParams.get('nonce');
  t.jar.delete('__Host-tankpulse');
  const res = await t.send(`/api/auth/google/callback?state=${url.searchParams.get('state')}&code=c`);
  assert.equal(res.headers.get('Location'), '/#/auth/result/session_mismatch');
  assert.equal(t.db.prepare("SELECT count(*) n FROM auth_identities WHERE provider='google'").get().n, 0);
});

test('sessions: list, revoke one, log out everywhere', async () => {
  const t = await setup();
  await registerByEmail(t);
  const first = t.jar.get('__Host-tankpulse');
  t.jar.clear();
  await t.post('/api/auth/login', { email: owner, key: await deriveKey(owner, 'correct horse battery') });
  const me = await (await t.send('/api/auth/me')).json();
  assert.equal(me.sessions.length, 2);
  const other = me.sessions.find((s) => !s.current);
  assert.equal((await t.post('/api/auth/sessions/revoke', { id: other.family }, true)).status, 200);
  const second = t.jar.get('__Host-tankpulse');
  t.jar.set('__Host-tankpulse', first);
  assert.equal((await t.send('/api/auth/me')).status, 401);
  t.jar.set('__Host-tankpulse', second);
  assert.equal((await t.post('/api/auth/logout-all', {}, true)).status, 204);
  assert.equal(t.jar.has('__Host-tankpulse'), false);
  assert.equal(t.db.prepare('SELECT count(*) n FROM sessions WHERE revoked_at IS NULL').get().n, 0);
  assert.deepEqual(t.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('legacy reads hide linked accounts only when the user core is on', async () => {
  const t = await setup();
  const paths = ['/api/players', '/api/aggregate?n=2', '/api/records?account_id=1&limit=1', '/api/battle?account_id=1&arena=42', '/api/status'];
  const read = async (env) => Promise.all(paths.map(async (p) => {
    const r = await worker.fetch(new Request(origin + p), env, {});
    return [r.status, r.headers.get('Cache-Control'), Buffer.from(await r.arrayBuffer()).toString('hex')];
  }));
  // Flags off on a migrated database with a linked account: same bytes as the untouched tracker.
  const plain = makeD1();
  plain.raw.exec(fixture);
  const baseline = await read({ DB: plain });
  t.state.wgAccount = 1;
  t.state.nickname = 'SyntheticOne';
  assert.equal(await wgFlow(t), 'registered');
  assert.deepEqual(await read({ DB: t.env.DB }), baseline);
  const hidden = await read({ DB: t.env.DB, USER_CORE: 'enabled' });
  const body = (i) => Buffer.from(hidden[i][2], 'hex').toString();
  assert.deepEqual(JSON.parse(body(0)).players, []);
  assert.deepEqual(JSON.parse(body(1)).players, []);
  assert.equal(hidden[2][0], 404);
  assert.equal(hidden[3][0], 404);
  assert.deepEqual(JSON.parse(body(4)).events, []);
  // An unlinked tracked player keeps its public answers.
  t.db.exec("INSERT INTO players(account_id,nickname,added_at) VALUES (2,'SyntheticTwo',1)");
  t.db.exec("INSERT INTO mod_battles(arena_unique_id,account_id,ts,received_at,summary,detail) VALUES ('43',2,20,21,'{}',x'01')");
  const visible = await worker.fetch(new Request(origin + '/api/battle?account_id=2&arena=43'), { DB: t.env.DB, USER_CORE: 'enabled' }, {});
  assert.equal(visible.status, 200);
  assert.equal(visible.headers.get('Cache-Control'), 'private, no-store');
});

test('poll summaries in legacy reads drop linked accounts when the user core is on', async () => {
  const t = await setup();
  const linked = 777000111;
  t.state.wgAccount = linked;
  t.state.nickname = 'LinkedPoll';
  assert.equal(await wgFlow(t), 'registered');
  // The cron stores one summary for every polled account; a failed poll also logs it as an event.
  const summary = JSON.stringify({ at: 5, players: 2, stats: { subrequests: 3, wgCalls: 2, retries: 0,
    errors: [`${linked}: /tanks/stats/: 504 SOURCE_NOT_AVAILABLE`, '1: /tanks/stats/: 504 SOURCE_NOT_AVAILABLE', 'mod match: busy'] },
  active: [{ account_id: linked, lag_s: 30, found: 1 }, { account_id: 1, lag_s: 40, found: 1 }] });
  const seed = (db) => {
    db.prepare("INSERT INTO meta(key,value) VALUES ('last_poll',?)").run(summary);
    db.prepare("INSERT INTO events(ts,account_id,kind,detail) VALUES (5,NULL,'poll_error',?)").run(summary);
    db.prepare("INSERT INTO events(ts,account_id,kind,detail) VALUES (6,NULL,'note',?)").run(`budget hit at ${linked}`);
  };
  seed(t.db);
  const read = async (env) => Promise.all(['/api/players', '/api/status'].map(async (p) => {
    const r = await worker.fetch(new Request(origin + p), env, {});
    assert.equal(r.status, 200);
    return r.text();
  }));
  // Flags off: the same bytes as an untouched tracker that polls the same two accounts.
  const plain = makeD1();
  plain.raw.exec(fixture);
  plain.raw.prepare("INSERT INTO players(account_id,nickname,active,added_at) VALUES (?, 'LinkedPoll', 1, 1)").run(linked);
  seed(plain.raw);
  assert.deepEqual(await read({ DB: t.env.DB }), await read({ DB: plain }));
  const [players, status] = await read({ DB: t.env.DB, USER_CORE: 'enabled' });
  for (const body of [players, status]) {
    assert.equal(body.includes(String(linked)), false, body);
    assert.equal(body.includes('LinkedPoll'), false, body);
  }
  // Unlinked accounts and general errors stay public.
  assert.deepEqual(JSON.parse(players).last_errors, ['1: /tanks/stats/: 504 SOURCE_NOT_AVAILABLE', 'mod match: busy']);
  const s = JSON.parse(status);
  assert.deepEqual(s.last_poll.active.map((a) => a.account_id), [1]);
  assert.deepEqual(s.events.map((e) => e.kind), ['poll_error', 'test']);
  assert.deepEqual(JSON.parse(s.events[0].detail).active.map((a) => a.account_id), [1]);
});

test('staging gate: header or posted key, never a URL, and callbacks pass with the cookie', async () => {
  const t = await setup();
  const assets = { fetch: async () => new Response('<html>site</html>') };
  const key = 'k'.repeat(72);
  const env = { ...t.env, STAGE: 'phase02', STAGE_KEY: key, ASSETS: assets };
  const go = (path, init = {}) => stagingWorker.fetch(new Request(origin + path, init), env, {});
  assert.equal((await go('/')).status, 404);
  assert.equal((await go('/?key=' + key)).status, 404);
  assert.equal((await go('/', { headers: { 'X-Stage-Key': key } })).status, 200);
  assert.equal((await go('/', { headers: { 'X-Stage-Key': key + 'x' } })).status, 404);
  assert.equal((await go('/_stage')).status, 200);
  const form = (value, o = origin) => go('/_stage', { method: 'POST', headers: { Origin: o, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ key: value }) });
  assert.equal((await form('wrong')).status, 403);
  assert.equal((await form(key, 'https://evil.test')).status, 404);
  const ok = await form(key);
  assert.equal(ok.status, 303);
  const cookie = ok.headers.get('Set-Cookie');
  assert.match(cookie, /^__Host-tankpulse-stage=\d+\.[A-Za-z0-9_-]{43}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=604800$/);
  assert.ok(!cookie.includes(key));
  const gate = cookie.split(';')[0];
  const page = await go('/', { headers: { Cookie: gate } });
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('Referrer-Policy'), 'same-origin');
  const cb = await go('/api/auth/google/callback?state=a&code=b', { headers: { Cookie: gate } });
  assert.equal(cb.status, 303);
  assert.equal(cb.headers.get('Location'), '/#/auth/result/expired');
  assert.equal(cb.headers.get('Referrer-Policy'), 'no-referrer');
  const tampered = gate.replace(/\d+\./, (m) => String(Number(m.slice(0, -1)) + 1) + '.');
  assert.equal((await go('/', { headers: { Cookie: tampered } })).status, 404);
  assert.equal((await go('/api/admin/poll', { method: 'POST', headers: { Cookie: gate } })).status, 404);
  assert.equal((await go('/battle', { method: 'POST', headers: { Cookie: gate } })).status, 404);
  // Legacy reads on staging apply the privacy filter.
  const players = await go('/api/players', { headers: { Cookie: gate } });
  assert.equal(players.status, 200);
  let denied = 0;
  for (let i = 0; i < 11; i++) if ((await form('wrong')).status === 429) denied++;
  assert.ok(denied >= 1);
});
