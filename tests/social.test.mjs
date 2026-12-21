import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';
import { issueSession } from '../worker/src/sessions.js';
import { userStore } from '../worker/src/users.js';
import { origin, setup } from './harness.mjs';

const unknown = '00000000-0000-4000-8000-000000000001';
const unavailable = { error: 'request_unavailable' };
const notPending = { error: 'not_pending', relation: 'none' };
const day = 86400;

function privateFields(value, allowCode, path = []) {
  if (!value || typeof value !== 'object') return;
  for (const [key, nested] of Object.entries(value)) {
    const location = [...path, key];
    if (key === 'id') {
      assert.equal(path.at(-1), 'avatar', location.join('.'));
    } else if (['friend_code', 'request_policy', 'discoverability'].includes(key)) {
      assert.ok(allowCode && path.length === 0, location.join('.'));
    } else {
      assert.doesNotMatch(key, /^(email|subject|password.*|token.*|session.*|csrf.*|account_id|nickname|user_id|display_name|bio|search_key|requested_by|retry_after|declined.*|status|region|primary_game|blocked_by|wg_.*)$/i, location.join('.'));
    }
    privateFields(nested, allowCode, location);
  }
}

async function request(env, path, init) {
  return worker.fetch(new Request(origin + path, init), env, {});
}

async function call(t, who, path, { method = 'GET', body, csrf = true, site = origin, ip = '203.0.113.17', scan = true } = {}) {
  const headers = { 'CF-Connecting-IP': ip };
  if (who) headers.Cookie = who.cookie;
  if (who && method !== 'GET' && csrf) headers['X-CSRF-Token'] = who.csrf;
  if (method !== 'GET' && site) headers.Origin = site;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await request(t.env, '/api/me/' + path, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const bytes = await res.text();
  const json = bytes ? JSON.parse(bytes) : null;
  if (scan) {
    assert.equal(res.headers.get('Cache-Control'), 'private, no-store', path);
    assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff', path);
    assert.equal(res.headers.get('Referrer-Policy'), 'no-referrer', path);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), null, path);
    assert.equal(res.headers.has('Retry-After'), false, path);
    if (json !== null) assert.match(res.headers.get('Content-Type'), /^application\/json\b/i, path);
    privateFields(json, path === 'social/settings' || path === 'social/friend-code/rotate');
  }
  return { status: res.status, json, bytes, headers: ['Content-Type', 'Cache-Control', 'Content-Length'].map((h) => res.headers.get(h)) };
}

const read = (t, who, path) => call(t, who, path);
const post = (t, who, path, body = {}) => call(t, who, path, { method: 'POST', body });
const patch = (t, who, path, body, scan = true) => call(t, who, path, { method: 'PATCH', body, scan });
const put = (t, who, path) => call(t, who, path, { method: 'PUT', body: {} });
const remove = (t, who, path) => call(t, who, path, { method: 'DELETE' });
const send = (t, who, to) => post(t, who, 'friend-requests', { to: to.publicId });
const action = (t, who, from, verb) => post(t, who, 'friend-requests/' + from.publicId + '/' + verb);
const lookup = (t, who, code) => post(t, who, 'people/lookup', { code });
const search = (t, who, query) => read(t, who, 'people/search?q=' + encodeURIComponent(query));

function expect(response, status, json) {
  assert.equal(response.status, status, response.bytes);
  assert.deepEqual(response.json, json);
}

async function login(t, person) {
  const cookie = (await issueSession(t.env, person.userId)).split(';')[0];
  const csrf = (await (await request(t.env, '/api/auth/session', { headers: { Cookie: cookie } })).json()).csrf;
  return { ...person, cookie, csrf };
}

async function seed(t, sub, displayName = sub) {
  const reg = userStore(t.env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub });
  await t.env.DB.batch(reg.statements);
  const user = await login(t, { userId: reg.userId, publicId: reg.publicId });
  if (displayName !== null) assert.equal((await patch(t, user, 'profile', { display_name: displayName }, false)).status, 200);
  return user;
}

function fixtureUser(t) {
  const user = { userId: crypto.randomUUID(), publicId: crypto.randomUUID() };
  t.db.prepare("INSERT INTO users (id, public_id, status, created_at, updated_at) VALUES (?, ?, 'active', 1, 1)")
    .run(user.userId, user.publicId);
  return user;
}

function insertFriendship(t, sender, other, status = 'pending') {
  const [lo, hi] = [sender.userId, other.userId].sort();
  t.db.prepare('INSERT INTO friendships (user_lo,user_hi,status,requested_by,created_at,updated_at,accepted_at) VALUES (?, ?, ?, ?, 1, 1, ?)')
    .run(lo, hi, status, sender.userId, status === 'accepted' ? 1 : null);
}

function suspend(t, user) {
  t.db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(user.userId);
}

function card(user, name, initials, relation = 'none', avatar = { kind: 'initials', id: null }) {
  return { public_id: user.publicId, name, initials, avatar, relation };
}

test('a block by public id does not grant discovery and card initials are capped', async () => {
  const t = await setup();
  const viewer = await seed(t, 'Viewer');
  const target = await seed(t, 'Target', 'É ß');
  const { friend_code: code } = (await read(t, target, 'social/settings')).json;
  const mixedCase = await request(t.env, '/api/me/people/lookup', {
    method: 'POST', headers: { Cookie: viewer.cookie, Origin: origin, 'X-CSRF-Token': viewer.csrf,
      'Content-Type': 'Application/JSON; charset=utf-8' }, body: JSON.stringify({ code }),
  });
  assert.equal(mixedCase.status, 200);
  assert.deepEqual(await mixedCase.json(), { person: card(target, 'É ß', 'ÉS') });
  expect(await put(t, viewer, `blocks/${target.publicId}`), 200, { relation: 'blocked' });
  expect(await patch(t, target, 'social/settings', { discoverability: 'hidden' }), 200,
    { discoverability: 'hidden', request_policy: 'everyone', friend_code: code });
  expect(await lookup(t, viewer, code), 404, { error: 'not_found' });
  assert.equal((await patch(t, target, 'profile', { display_name: 'Changed', avatar: { kind: 'builtin', id: 8 } }, false)).status, 200);
  const blocked = await read(t, viewer, 'blocks');
  assert.equal(blocked.status, 200);
  assert.equal(blocked.json.blocks.length, 1);
  assert.deepEqual(blocked.json.blocks[0].person, card(target, null, '?', 'blocked'));
  suspend(t, target);
  expect(await remove(t, viewer, `blocks/${target.publicId}`), 204, null);
  t.db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(target.userId);
  expect(await read(t, viewer, 'blocks'), 200, { blocks: [] });
});

test('social settings, normalized exact lookup, code rotation and clearing profile name', async () => {
  const t = await setup();
  const a = await seed(t, 'Alice');
  const b = await seed(t, 'Bob', null);
  const settings = await read(t, b, 'social/settings');
  const code = settings.json?.friend_code;
  expect(settings, 200, { discoverability: 'code', request_policy: 'everyone', friend_code: code });
  assert.match(code, /^[0-9A-F]{4}(-[0-9A-F]{4}){2}$/);
  expect(await lookup(t, a, code.toLowerCase().replaceAll('-', ' ')), 200, { person: card(b, null, '?') });
  expect(await lookup(t, b, code), 200, { person: card(b, null, '?', 'self') });
  expect(await search(t, a, 'Bob'), 200, { people: [] });
  expect(await patch(t, b, 'social/settings', { discoverability: 'search' }), 409, { error: 'profile_name_required' });
  expect(await send(t, b, a), 409, { error: 'profile_name_required' });
  const avatar = { kind: 'builtin', id: 16 };
  assert.equal((await patch(t, b, 'profile', { display_name: 'ＢＯＢ   Alpha', bio: 'SYNTHETIC PRIVATE BIO', avatar }, false)).status, 200);
  expect(await patch(t, b, 'social/settings', { discoverability: 'search', request_policy: 'nobody' }), 200,
    { discoverability: 'search', request_policy: 'nobody', friend_code: code });
  const bob = card(b, 'ＢＯＢ   Alpha', 'ＢA', 'none', avatar);
  expect(await search(t, a, '　bob    ALPHA '), 200, { people: [bob] });
  expect(await search(t, b, 'bob alpha'), 200, { people: [] });
  expect(await search(t, a, 'bob alp'), 200, { people: [] });
  expect(await lookup(t, a, code), 200, { person: bob });
  const rotate = await post(t, b, 'social/friend-code/rotate');
  const next = rotate.json?.friend_code;
  expect(rotate, 200, { friend_code: next });
  assert.match(next, /^[0-9A-F]{4}(-[0-9A-F]{4}){2}$/);
  assert.notEqual(next, code);
  const missing = await lookup(t, a, code);
  expect(missing, 404, { error: 'not_found' });
  expect(await lookup(t, a, next), 200, { person: bob });
  assert.equal((await patch(t, b, 'profile', { display_name: null }, false)).status, 200);
  expect(await search(t, a, 'bob alpha'), 200, { people: [] });
  expect(await lookup(t, a, next), 200, { person: card(b, null, '?', 'none', avatar) });
  assert.equal((await patch(t, b, 'social/settings', { discoverability: 'hidden' })).status, 200);
  assert.deepEqual(await lookup(t, a, next), missing);
  suspend(t, b);
  assert.deepEqual(await lookup(t, a, next), missing);
});

test('each social route requires a session and writes authenticate before validation and counters', async () => {
  const t = await setup();
  const a = await seed(t, 'Alice');
  const routes = [
    ['GET', 'social/summary'], ['GET', 'social/settings'], ['PATCH', 'social/settings'],
    ['POST', 'social/friend-code/rotate'], ['POST', 'people/lookup'], ['GET', 'people/search?q=xx'],
    ['POST', 'friend-requests'], ['GET', 'friend-requests?direction=incoming'],
    ['POST', 'friend-requests/' + unknown + '/accept'], ['POST', 'friend-requests/' + unknown + '/decline'],
    ['DELETE', 'friend-requests/' + unknown], ['GET', 'friends'], ['DELETE', 'friends/' + unknown],
    ['GET', 'blocks'], ['PUT', 'blocks/' + unknown], ['DELETE', 'blocks/' + unknown],
  ];
  const hitsBefore = t.db.prepare('SELECT sum(hits) AS n FROM auth_limits').get().n;
  for (const [method, path] of routes) {
    expect(await call(t, null, path, { method }), 401, { error: 'login_required' });
    if (method !== 'GET') {
      expect(await call(t, a, path, { method, csrf: false }), 403, { error: 'forbidden' });
      expect(await call(t, null, path, { method, site: null }), 403, { error: 'forbidden' });
      expect(await call(t, a, path, { method, site: 'https://foreign.test' }), 403, { error: 'forbidden' });
    }
  }
  const bad = [
    ['POST', 'people/lookup', { code: 'ZZZZ-1234-5678' }], ['POST', 'people/lookup', { code: '000000000000', extra: 1 }],
    ['GET', 'people/search?q=a'], ['GET', 'people/search?q=' + 'x'.repeat(65)],
    ['GET', 'friend-requests'], ['GET', 'friend-requests?direction=both'],
    ['POST', 'friend-requests', { to: a.publicId }], ['POST', 'friend-requests', { to: unknown.replace(/1$/, 'A') }],
    ['POST', 'friend-requests', { to: unknown, extra: true }], ['POST', 'friend-requests', ['ignored']],
    ['PATCH', 'social/settings', {}], ['PATCH', 'social/settings', { discoverability: 'public' }],
    ['PATCH', 'social/settings', { request_policy: 'friends' }], ['PATCH', 'social/settings', { friend_code: '000000000000' }],
    ['POST', 'social/friend-code/rotate'], ['POST', 'social/friend-code/rotate', 'x'.repeat(4097)],
    ['DELETE', 'friends/not-a-public-id'], ['POST', 'friend-requests/' + unknown + '/accept', { extra: 0 }],
    ['PUT', 'blocks/' + a.publicId, {}],
  ];
  for (const [method, path, body] of bad) expect(await call(t, a, path, { method, body }), 400, { error: 'bad_request' });
  assert.equal(t.db.prepare('SELECT sum(hits) AS n FROM auth_limits').get().n, hitsBefore);
  expect(await call(t, a, 'social/settings', { method: 'OPTIONS' }), 405, { error: 'method_not_allowed' });
  expect(await call(t, a, 'friends', { method: 'PATCH', body: {} }), 404, { error: 'not_found' });
  expect(await call(t, a, 'profile', { method: 'POST', body: {} }), 405, { error: 'method_not_allowed' });
  expect(await call(t, a, 'battles/1', { method: 'DELETE' }), 405, { error: 'method_not_allowed' });
  for (const vars of [{ USER_CORE: 'disabled' }, { AUTH_SESSIONS: 'disabled' }, { APP_ORIGIN: 'https://other.test' }]) {
    expect(await read({ env: { ...t.env, ...vars } }, a, 'social/summary'), 404, { error: 'not_found' });
  }
});

test('directed requests, timestamps, accept, cancel, removal and mutual requests', async () => {
  const t = await setup();
  const a = await seed(t, 'Alice');
  const b = await seed(t, 'Bob');
  const c = await seed(t, 'Carol');
  expect(await read(t, a, 'social/summary'), 200, { incoming: 0, outgoing: 0, friends: 0 });
  expect(await send(t, a, b), 201, { relation: 'outgoing' });
  expect(await send(t, a, b), 200, { relation: 'outgoing' });
  expect(await read(t, a, 'social/summary'), 200, { incoming: 0, outgoing: 1, friends: 0 });
  expect(await read(t, b, 'social/summary'), 200, { incoming: 1, outgoing: 0, friends: 0 });
  expect(await read(t, c, 'friend-requests?direction=incoming'), 200, { requests: [] });
  const incoming = await read(t, b, 'friend-requests?direction=incoming');
  const requestedAt = incoming.json.requests[0].requested_at;
  assert.ok(Number.isInteger(requestedAt) && requestedAt > 0);
  expect(incoming, 200, { requests: [{ person: card(a, 'Alice', 'AL', 'incoming'), requested_at: requestedAt }] });
  expect(await read(t, a, 'friend-requests?direction=outgoing'), 200,
    { requests: [{ person: card(b, 'Bob', 'BO', 'outgoing'), requested_at: requestedAt }] });
  expect(await remove(t, a, 'friends/' + b.publicId), 204, null);
  expect(await action(t, c, a, 'accept'), 409, notPending);
  expect(await action(t, a, b, 'accept'), 409, { error: 'not_pending', relation: 'outgoing' });
  expect(await remove(t, b, 'friend-requests/' + a.publicId), 409, { error: 'not_pending', relation: 'incoming' });
  expect(await action(t, b, a, 'accept'), 200, { relation: 'friend' });
  expect(await action(t, b, a, 'accept'), 409, { error: 'not_pending', relation: 'friend' });
  expect(await send(t, a, b), 200, { relation: 'friend' });
  const friends = await read(t, a, 'friends');
  const since = friends.json.friends[0].since;
  assert.ok(since >= requestedAt);
  expect(friends, 200, { friends: [{ person: card(b, 'Bob', 'BO', 'friend'), since }] });
  expect(await read(t, b, 'friends'), 200, { friends: [{ person: card(a, 'Alice', 'AL', 'friend'), since }] });
  expect(await read(t, a, 'social/summary'), 200, { incoming: 0, outgoing: 0, friends: 1 });
  expect(await remove(t, b, 'friends/' + a.publicId), 204, null);
  expect(await remove(t, b, 'friends/' + a.publicId), 204, null);
  expect(await remove(t, b, 'friends/' + unknown), 204, null);
  expect(await send(t, a, b), 201, { relation: 'outgoing' });
  expect(await remove(t, a, 'friend-requests/' + b.publicId), 200, { relation: 'none' });
  expect(await remove(t, a, 'friend-requests/' + b.publicId), 409, notPending);
  expect(await send(t, a, b), 201, { relation: 'outgoing' });
  assert.equal((await patch(t, a, 'social/settings', { request_policy: 'nobody', discoverability: 'hidden' })).status, 200);
  expect(await send(t, b, a), 200, { relation: 'friend' });
  expect(await read(t, a, 'people/' + b.publicId), 404, { error: 'not_found' });
});

test('decline, block, deactivation and other refusal causes have the same sender-facing responses', async (ctx) => {
  const time = Math.floor(Date.now() / 1000);
  let now = time;
  ctx.mock.method(Date, 'now', () => now * 1000);
  const t = await setup();
  const a = await seed(t, 'Alice');
  const b = await seed(t, 'Bob');
  const c = await seed(t, 'Carol');
  const settings = await patch(t, b, 'social/settings', { discoverability: 'search' });
  assert.equal(settings.status, 200);
  const code = settings.json.friend_code;
  expect(await send(t, a, b), 201, { relation: 'outgoing' });
  const first = (await read(t, a, 'friend-requests?direction=outgoing')).json.requests[0].requested_at;
  expect(await action(t, b, a, 'decline'), 200, { relation: 'none' });

  const senderView = async () => [
    await read(t, a, 'friend-requests?direction=outgoing'),
    await read(t, a, 'social/summary'),
    await send(t, a, b),
    await remove(t, a, 'friend-requests/' + b.publicId),
    await action(t, a, b, 'accept'),
    await action(t, a, b, 'decline'),
  ];
  const declined = await senderView();
  expect(declined[0], 200, { requests: [] });
  expect(declined[1], 200, { incoming: 0, outgoing: 0, friends: 0 });
  expect(declined[2], 409, unavailable);
  for (const response of declined.slice(3)) expect(response, 409, notPending);
  const cardBeforeBlock = await lookup(t, a, code);
  const searchBeforeBlock = await search(t, a, 'Bob');
  expect(cardBeforeBlock, 200, { person: card(b, 'Bob', 'BO') });
  expect(searchBeforeBlock, 200, { people: [card(b, 'Bob', 'BO')] });

  expect(await put(t, b, 'blocks/' + a.publicId), 200, { relation: 'blocked' });
  expect(await put(t, b, 'blocks/' + a.publicId), 200, { relation: 'blocked' });
  expect(await put(t, a, 'blocks/' + unknown), 404, { error: 'not_found' });
  const blocks = await read(t, b, 'blocks');
  expect(blocks, 200, { blocks: [{ person: card(a, null, '?', 'blocked'), since: time }] });
  expect(await read(t, a, 'blocks'), 200, { blocks: [] });
  assert.deepEqual(await lookup(t, a, code), cardBeforeBlock);
  assert.deepEqual(await lookup(t, c, code), cardBeforeBlock);
  assert.deepEqual(await search(t, a, 'Bob'), searchBeforeBlock);
  assert.deepEqual(await search(t, c, 'Bob'), searchBeforeBlock);
  assert.deepEqual(await senderView(), declined);

  expect(await remove(t, b, 'blocks/' + a.publicId), 204, null);
  expect(await remove(t, b, 'blocks/' + a.publicId), 204, null);
  assert.deepEqual(await send(t, a, b), declined[2]);
  assert.equal((await patch(t, a, 'profile', { display_name: 'Alice updated' }, false)).status, 200);
  assert.deepEqual(await send(t, a, b), declined[2]);

  now = time + 7 * day - 1;
  Object.assign(a, await login(t, a));
  Object.assign(b, await login(t, b));
  assert.deepEqual(await send(t, a, b), declined[2]);
  now++;
  expect(await send(t, a, b), 201, { relation: 'outgoing' });
  const repeated = (await read(t, a, 'friend-requests?direction=outgoing')).json.requests[0].requested_at;
  assert.equal(repeated, now);
  assert.ok(repeated > first);
  expect(await put(t, b, 'blocks/' + a.publicId), 200, { relation: 'blocked' });
  assert.deepEqual(await senderView(), declined);
  assert.deepEqual(await lookup(t, a, code), cardBeforeBlock);
  expect(await remove(t, b, 'blocks/' + a.publicId), 204, null);
  expect(await send(t, a, b), 201, { relation: 'outgoing' });
  expect(await action(t, b, a, 'accept'), 200, { relation: 'friend' });
  expect(await put(t, b, 'blocks/' + a.publicId), 200, { relation: 'blocked' });
  expect(await read(t, a, 'friends'), 200, { friends: [] });
  expect(await remove(t, b, 'blocks/' + a.publicId), 204, null);
  expect(await read(t, b, 'friends'), 200, { friends: [] });
  assert.equal((await patch(t, b, 'social/settings', { request_policy: 'nobody' })).status, 200);
  assert.deepEqual(await send(t, a, b), declined[2]);
  assert.equal((await patch(t, b, 'social/settings', { request_policy: 'everyone', discoverability: 'hidden' })).status, 200);
  assert.deepEqual(await send(t, a, b), declined[2]);
  assert.deepEqual(await send(t, a, { publicId: unknown }), declined[2]);
  suspend(t, b);
  assert.deepEqual(await senderView(), declined);
  expect(await lookup(t, a, code), 404, { error: 'not_found' });
  expect(await search(t, a, 'Bob'), 200, { people: [] });
  expect(await read(t, b, 'social/settings'), 401, { error: 'login_required' });

  const denied = t.db.prepare("SELECT actor_id, provider, reason FROM audit_logs WHERE action = 'friend_request' AND outcome = 'denied'").all();
  assert.ok(denied.length >= 8);
  assert.ok(denied.every((r) => r.actor_id === a.userId && r.provider === 'session' && r.reason === 'unavailable'));
  const audit = t.db.prepare("SELECT * FROM audit_logs WHERE provider = 'session' AND action IN ('friend_request','friend_accept','friend_decline','friend_cancel','friend_remove','block','unblock','social_settings','friend_code_rotate')").all();
  assert.ok(!JSON.stringify(audit.filter((r) => r.actor_id === a.userId)).includes(b.userId));
  assert.ok(!JSON.stringify(audit).includes(b.publicId));
  assert.ok(!JSON.stringify(audit).includes(code));
  assert.ok(!JSON.stringify(audit).includes(code.replaceAll('-', '')));
});

test('outgoing, incoming and block caps only count active counterparts', async () => {
  const t = await setup();
  const a = await seed(t, 'Alice');
  const b = await seed(t, 'Bob');
  const outgoing = Array.from({ length: 30 }, () => fixtureUser(t));
  for (const target of outgoing) insertFriendship(t, a, target);
  expect(await read(t, a, 'social/summary'), 200, { incoming: 0, outgoing: 30, friends: 0 });
  assert.equal((await read(t, a, 'friend-requests?direction=outgoing')).json.requests.length, 30);
  expect(await send(t, a, b), 409, { error: 'outgoing_limit' });
  expect(await send(t, a, { publicId: unknown }), 409, { error: 'outgoing_limit' });
  expect(await send(t, a, outgoing[0]), 200, { relation: 'outgoing' });
  suspend(t, outgoing[0]);
  expect(await read(t, a, 'social/summary'), 200, { incoming: 0, outgoing: 29, friends: 0 });
  assert.equal((await read(t, a, 'friend-requests?direction=outgoing')).json.requests.length, 29);

  const incoming = Array.from({ length: 100 }, () => fixtureUser(t));
  for (const source of incoming) insertFriendship(t, source, b);
  expect(await read(t, b, 'social/summary'), 200, { incoming: 100, outgoing: 0, friends: 0 });
  assert.equal((await read(t, b, 'friend-requests?direction=incoming')).json.requests.length, 100);
  assert.deepEqual(await send(t, a, b), await send(t, a, { publicId: unknown }));
  suspend(t, incoming[0]);
  expect(await send(t, a, b), 201, { relation: 'outgoing' });
  expect(await read(t, b, 'social/summary'), 200, { incoming: 100, outgoing: 0, friends: 0 });
  const blockTargets = Array.from({ length: 200 }, () => fixtureUser(t));
  const insertBlock = t.db.prepare('INSERT INTO user_blocks (blocker_id,blocked_id,created_at) VALUES (?, ?, 1)');
  for (const target of blockTargets) insertBlock.run(b.userId, target.userId);
  assert.equal((await read(t, b, 'blocks')).json.blocks.length, 200);
  expect(await put(t, b, 'blocks/' + blockTargets[0].publicId), 200, { relation: 'blocked' });
  expect(await put(t, b, 'blocks/' + a.publicId), 409, { error: 'block_limit' });
  suspend(t, blockTargets[0]);
  expect(await put(t, b, 'blocks/' + a.publicId), 200, { relation: 'blocked' });
  expect(await read(t, a, 'social/summary'), 200, { incoming: 0, outgoing: 29, friends: 0 });
});

test('own friend cap is explicit, initiator friend cap shares the general refusal', async () => {
  const t = await setup();
  const a = await seed(t, 'Alice');
  const b = await seed(t, 'Bob');
  const c = await seed(t, 'Carol');
  expect(await send(t, a, b), 201, { relation: 'outgoing' });
  expect(await send(t, c, a), 201, { relation: 'outgoing' });
  const friends = Array.from({ length: 200 }, () => fixtureUser(t));
  for (const friend of friends) insertFriendship(t, a, friend, 'accepted');
  expect(await read(t, a, 'social/summary'), 200, { incoming: 1, outgoing: 1, friends: 200 });
  assert.equal((await read(t, a, 'friends')).json.friends.length, 200);
  expect(await action(t, a, c, 'accept'), 409, { error: 'friend_limit' });
  expect(await send(t, a, c), 409, { error: 'friend_limit' });
  expect(await send(t, a, { publicId: unknown }), 409, { error: 'friend_limit' });
  expect(await action(t, b, a, 'accept'), 409, unavailable);
  expect(await send(t, b, a), 409, unavailable);
  assert.equal((await read(t, b, 'friend-requests?direction=incoming')).json.requests.length, 1);
  suspend(t, friends[0]);
  expect(await action(t, b, a, 'accept'), 200, { relation: 'friend' });
  expect(await send(t, c, b), 201, { relation: 'outgoing' });
});

test('search and lookup share the actor rate limit, and rotation has its own rate limit', async () => {
  const t = await setup();
  const a = await seed(t, 'Alice');
  for (let i = 0; i < 29; i++) expect(await search(t, a, 'Unknown'), 200, { people: [] });
  const code = (await read(t, a, 'social/settings')).json.friend_code;
  expect(await lookup(t, a, code), 200, { person: card(a, 'Alice', 'AL', 'self') });
  expect(await lookup(t, a, code), 429, { error: 'rate_limited' });
  expect(await search(t, a, 'Unknown'), 429, { error: 'rate_limited' });
  for (let i = 0; i < 5; i++) assert.equal((await post(t, a, 'social/friend-code/rotate')).status, 200);
  expect(await post(t, a, 'social/friend-code/rotate'), 429, { error: 'rate_limited' });
  const denied = t.db.prepare("SELECT action FROM audit_logs WHERE outcome = 'denied' AND reason = 'rate_limited' ORDER BY action").all();
  assert.deepEqual(denied.map((r) => r.action), ['friend_code_rotate', 'social_lookup', 'social_lookup']);
});

test('social cards use the profile allowlist and search is bounded and stable', async () => {
  const t = await setup();
  const a = await seed(t, 'Alice');
  const b = await seed(t, 'Bob', null);
  const links = userStore(t.env).linkGame(b.userId, {
    provider: 'wg', region: 'eu', accountId: 715, nickname: 'SyntheticGameOnly',
  });
  await t.env.DB.batch(links);
  const code = (await read(t, b, 'social/settings')).json.friend_code;
  expect(await lookup(t, a, code), 200, { person: card(b, null, '?') });
  const targets = await Promise.all(Array.from({ length: 12 }, (_, i) => seed(t, 'Exact-' + i, 'Exact Name')));
  for (const target of targets) assert.equal((await patch(t, target, 'social/settings', { discoverability: 'search' })).status, 200);
  assert.equal((await patch(t, a, 'profile', { display_name: 'Exact Name' }, false)).status, 200);
  assert.equal((await patch(t, a, 'social/settings', { discoverability: 'search' })).status, 200);
  const expected = t.db.prepare('SELECT public_id FROM users WHERE id <> ? AND id <> ? ORDER BY created_at, public_id LIMIT 10').all(a.userId, b.userId).map((u) => u.public_id);
  const first = await search(t, a, 'Exact name');
  assert.equal(first.status, 200);
  assert.deepEqual(first.json.people.map((p) => p.public_id), expected);
  assert.deepEqual(await search(t, a, 'EXACT NAME'), first);
  expect(await search(t, a, 'Exact'), 200, { people: [] });
});

test('if the success audit fails the friend request is rolled back with it', async () => {
  const t = await setup();
  const a = await seed(t, 'Alice');
  const b = await seed(t, 'Bob');
  t.db.exec("CREATE TRIGGER test_audit_failure BEFORE INSERT ON audit_logs WHEN NEW.action = 'friend_request' AND NEW.outcome = 'ok' BEGIN SELECT RAISE(ABORT, 'test audit failure'); END");
  expect(await send(t, a, b), 503, { error: 'unavailable' });
  assert.equal(t.db.prepare('SELECT count(*) AS n FROM friendships').get().n, 0);
  expect(await read(t, a, 'social/summary'), 200, { incoming: 0, outgoing: 0, friends: 0 });
  t.db.exec('DROP TRIGGER test_audit_failure');
  expect(await send(t, a, b), 201, { relation: 'outgoing' });
});
