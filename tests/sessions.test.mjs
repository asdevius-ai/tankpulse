import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeD1 } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { issueSession, readSession, rotateSession, revokeAll } from '../worker/src/sessions.js';

const origin = 'https://app.test';
const request = (cookie, action = 'session', headers = {}) =>
  new Request(origin + '/api/auth/' + action, {
    method: action === 'session' ? 'GET' : 'POST',
    headers: { Cookie: cookie, Origin: origin, ...headers },
  });

async function setup() {
  const DB = makeD1();
  const db = DB.raw;
  for (const file of ['0001_user_core', '0002_sessions']) {
    db.exec(readFileSync(new URL('../worker/migrations/' + file + '.sql', import.meta.url), 'utf8'));
  }
  db.exec("INSERT INTO users VALUES ('u','p','active',1,1,1)");
  const env = { DB, APP_ORIGIN: origin, AUTH_SESSIONS: 'enabled', USER_CORE: 'enabled' };
  const cookie = (await issueSession(env, 'u')).split(';')[0];
  const send = (...args) => worker.fetch(request(cookie, ...args), env, {});
  const { csrf } = await (await send()).json();
  return { env, db, cookie, send, headers: { 'X-CSRF-Token': csrf } };
}

test('session scope, opaque storage, duplicate cookies and fail-closed routing', async () => {
  const { env, db, cookie, send } = await setup();
  const response = await send();
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.has('Access-Control-Allow-Origin'), false);
  assert.deepEqual(Object.keys(await response.json()), ['csrf']);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM sessions').get()).includes(cookie.split('=')[1]));
  for (const value of ['', cookie + '; ' + cookie, cookie + 'a']) {
    assert.equal(await readSession(request(value), env), null);
  }
  env.APP_ORIGIN = 'https://other.test';
  assert.equal((await send()).status, 404);
  env.APP_ORIGIN = origin;
  env.DB = null;
  assert.equal((await send()).status, 503);
  env.AUTH_SESSIONS = undefined;
  assert.equal((await send()).status, 404);
  await assert.rejects(issueSession(env, 'u'), /disabled/);
});

test('origin and CSRF protect refresh and logout, replay fails', async () => {
  const { send, headers, db } = await setup();
  for (const action of ['refresh', 'logout']) {
    assert.equal((await send(action)).status, 403);
    assert.equal((await send(action, { ...headers, Origin: 'https://other.test' })).status, 403);
  }
  db.exec('UPDATE sessions SET issued_at=1,last_seen_at=last_seen_at-600');
  const before = db.prepare('SELECT * FROM sessions').get();
  assert.equal((await send('refresh', headers)).status, 204);
  const after = db.prepare('SELECT * FROM sessions').get();
  assert.ok(after.last_seen_at > before.last_seen_at);
  assert.equal(after.expires_at, before.expires_at);
  const response = await send('logout', headers);
  assert.equal(response.status, 204);
  assert.match(response.headers.get('Set-Cookie'), /Max-Age=0/);
  assert.equal((await send()).status, 401);
  assert.equal((await send('logout', headers)).status, 401);
});

test('only one rotation succeeds and old CSRF expires', async () => {
  const { env, cookie, send, headers } = await setup();
  const session = await readSession(request(cookie), env);
  const results = await Promise.all([rotateSession(env, session), rotateSession(env, session)]);
  assert.equal(results.filter(Boolean).length, 1);
  const next = results.find(Boolean);
  assert.match(next, /^__Host-tankpulse=[a-f0-9]{64}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=\d+$/);
  assert.equal((await send()).status, 401);
  const req = request(next.split(';')[0], 'logout', headers);
  assert.equal((await worker.fetch(req, env, {})).status, 403);
  await env.DB.batch([revokeAll(env.DB, 'u')]);
  assert.equal(await readSession(req, env), null);
});

test('logout still revokes a token rotated after authorization', async () => {
  const { env, cookie, send, headers } = await setup();
  const session = await readSession(request(cookie), env);
  const prepare = env.DB.prepare;
  let next;
  env.DB.prepare = sql => {
    const stmt = prepare(sql);
    if (!sql.includes('WHERE family=')) return stmt;
    return { bind: (...args) => ({ async run() {
      next = await rotateSession(env, session);
      return stmt.bind(...args).run();
    } }) };
  };
  assert.equal((await send('logout', headers)).status, 204);
  assert.equal(await readSession(request(next.split(';')[0]), env), null);
});

test('idle timeout, absolute expiry and suspension cannot be undone by refresh', async () => {
  for (const change of ['issued_at=1,last_seen_at=unixepoch()-1800',
    'issued_at=1,last_seen_at=unixepoch()-1,expires_at=unixepoch()']) {
    const { db, send, headers } = await setup();
    db.exec('UPDATE sessions SET ' + change);
    assert.equal((await send('refresh', headers)).status, 401);
  }
  const { env, db, send } = await setup();
  db.exec("UPDATE users SET status='suspended'");
  await assert.rejects(issueSession(env, 'u'), /Inactive/);
  db.exec("UPDATE users SET status='active'");
  assert.equal((await send()).status, 401);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
});
