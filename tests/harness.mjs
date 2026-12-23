// Shared harness for the authentication and game tests: the real SQL in node:sqlite and a
// local fetch double for Google, WG and Resend. It does not prove the real providers work.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeD1, migrations as allMigrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { CLIENT_KDF } from '../worker/src/auth/password.js';

export const origin = 'https://app.test';
export const migrations = allMigrations().map((m) => m.sql);
export const fixture = readFileSync(new URL('../staging/fixture.sql', import.meta.url), 'utf8');
export const owner = 'owner@example.test';

// Matches docs/js/auth.js. Fewer iterations keep the suite fast; the server only checks the shape.
export async function deriveKey(email, password, iterations = 1000) {
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', iterations,
    salt: enc.encode(CLIENT_KDF.salt + email.trim().toLowerCase()) }, material, 256);
  return Buffer.from(bits).toString('base64url');
}

export function providers() {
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

export async function setup(extra = {}) {
  const DB = makeD1();
  for (const sql of migrations) DB.raw.exec(sql);
  DB.raw.exec(fixture);
  const env = {
    DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40),
    GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret', WG_APPLICATION_ID: 'wgid',
    RESEND_API_KEY: 're_test', EMAIL_ALLOWLIST: owner, EMAIL_SIGNUP: 'enabled', ...extra,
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

// Records every statement of the Worker from now on. scans() names the tables that one of them, or a
// trigger it fires, reads as a whole: such a statement costs more with every new user.
export function watchStatements(t) {
  const statements = new Set();
  const { DB } = t.env;
  t.env.DB = { ...DB, prepare: (sql) => { statements.add(sql); return DB.prepare(sql); } };
  const scans = () => {
    const names = new Map(t.db.prepare('SELECT rootpage, name FROM sqlite_schema WHERE rootpage > 0').all().map((r) => [r.rootpage, r.name]));
    const found = [];
    for (const sql of statements) {
      const cursors = new Map();
      for (const { addr, opcode, p1, p2 } of t.db.prepare('EXPLAIN ' + sql).all()) {
        if (addr === 0) cursors.clear();
        if (opcode === 'OpenRead' || opcode === 'OpenWrite') cursors.set(p1, names.get(p2));
        if ((opcode === 'Rewind' || opcode === 'Last') && cursors.has(p1)) found.push(`${cursors.get(p1)}: ${sql.slice(0, 60)}`);
      }
    }
    return found;
  };
  return { statements, scans };
}

// No answer about other people may hold these keys, at any depth. `allowed` names the exceptions of
// one route by their full path, with * for the places of an array. An id is only that of an avatar.
const FORBIDDEN = /^(id|friend_code|request_policy|discoverability|email|subject|password.*|token.*|session.*|csrf.*|account_id|nickname|user_id|display_name|bio|search_key|requested_by|retry_after|declined.*|status|region|primary_game|blocked_by|wg_.*)$/i;
export function forbiddenKeys(value, allowed = [], path = []) {
  if (!value || typeof value !== 'object') return;
  for (const [key, nested] of Object.entries(value)) {
    const location = [...path, Array.isArray(value) ? '*' : key];
    const name = location.join('.');
    if (!(key === 'id' && path.at(-1) === 'avatar') && !allowed.includes(name)) assert.doesNotMatch(key, FORBIDDEN, name);
    forbiddenKeys(nested, allowed, location);
  }
}

// The text of an answer without its random ids and its clock, in which any short number may occur.
export const steady = (text) => text.replace(/"(public_id|as_of)":("[^"]*"|\d+)/g, '');

export async function registerByEmail(t, email = owner, password = 'correct horse battery') {
  assert.equal((await t.post('/api/auth/email/register', { email: ' Owner@Example.test ' })).status, 202);
  const token = t.linkFrom(t.mail.at(-1));
  const inspect = await (await t.post('/api/auth/email/inspect', { token })).json();
  assert.deepEqual(inspect, { purpose: 'register', email });
  const res = await t.post('/api/auth/email/complete', { token, key: await deriveKey(email, password) });
  assert.equal(res.status, 201);
  return token;
}

export const userCount = (db) => db.prepare('SELECT count(*) n FROM users').get().n;

export async function googleFlow(t, purpose = 'login', mutate = (u) => u) {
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

export async function wgFlow(t, purpose = 'login', query = {}) {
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
