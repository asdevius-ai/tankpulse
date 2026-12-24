// Notifications and their settings (Phase 08.1) through the real routes of the Worker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker/src/index.js';
import { counter, markSpent } from '../worker/src/auth/guard.js';
import { NOTIFY_CAP, NOTIFY_KEEP, NOTIFY_QUIET } from '../worker/src/auth/notifications.js';
import { issueSession } from '../worker/src/sessions.js';
import { userStore } from '../worker/src/users.js';
import { forbiddenKeys, migrations, origin, setup, watchStatements } from './harness.mjs';

const DAY = 86400;
const unknown = '00000000-0000-4000-8000-000000000001';

// The clock of this file: tests move it by days and seconds.
const realNow = Date.now;
let shift = 0;
Date.now = () => realNow() + shift * 1000;
const now = () => Math.floor(Date.now() / 1000);

async function world(names, extra) {
  // Whole seconds of a fixed start, so that only shift moves the event times within one test.
  shift = 0;
  const t = await setup(extra);
  const people = {};
  for (const name of names) {
    const reg = userStore(t.env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name });
    await t.env.DB.batch(reg.statements);
    t.db.prepare('UPDATE user_profiles SET display_name = ? WHERE user_id = ?').run(name, reg.userId);
    people[name] = { userId: reg.userId, publicId: reg.publicId, name };
  }
  let requests = 0;
  // A fresh session and address each time: the clock jumps by weeks and there are many requests.
  async function call(who, method, path, body, { csrf = true, site = origin, headers = {} } = {}) {
    const h = { 'CF-Connecting-IP': `198.51.${(requests >> 8) % 256}.${requests++ % 256}`, ...headers };
    if (who) {
      h.Cookie = (await issueSession(t.env, who.userId)).split(';')[0];
      if (method !== 'GET' && csrf) {
        h['X-CSRF-Token'] = (await (await worker.fetch(new Request(origin + '/api/auth/session', { headers: h }), t.env, {})).json()).csrf;
      }
    }
    if (method !== 'GET' && site) h.Origin = site;
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const res = await worker.fetch(new Request(origin + '/api/me/' + path, {
      method, headers: h, body: body === undefined ? undefined : JSON.stringify(body),
    }), t.env, {});
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    assert.equal(res.headers.get('Cache-Control'), 'private, no-store', path);
    forbiddenKeys(json, path === 'social/settings' ? ['friend_code', 'request_policy', 'discoverability'] : []);
    return { status: res.status, json };
  }
  const ok = async (who, method, path, body) => {
    const res = await call(who, method, path, body);
    assert.ok(res.status < 300, `${method} ${path}: ${res.status} ${JSON.stringify(res.json)}`);
    return res.json;
  };
  const send = (a, b) => call(a, 'POST', 'friend-requests', { to: b.publicId });
  const act = (a, verb, b) => {
    if (verb === 'cancel') return ok(a, 'DELETE', 'friend-requests/' + b.publicId);
    if (verb === 'unfriend') return ok(a, 'DELETE', 'friends/' + b.publicId);
    if (verb === 'block') return ok(a, 'PUT', 'blocks/' + b.publicId, {});
    if (verb === 'unblock') return ok(a, 'DELETE', 'blocks/' + b.publicId);
    return ok(a, 'POST', `friend-requests/${b.publicId}/${verb}`, {});
  };
  const status = (who, value) => t.db.prepare('UPDATE users SET status = ? WHERE id = ?').run(value, who.userId);
  const items = async (who) => (await ok(who, 'GET', 'notifications')).items;
  // The list as "kind:name", with * for unread. Every look also checks both counters against it.
  async function see(who) {
    const list = await items(who);
    const s = await ok(who, 'GET', 'social/summary');
    const fresh = list.filter((i) => i.unread);
    assert.equal(s.unread, fresh.length, 'the counter is the list');
    assert.equal(s.waiting, s.incoming - fresh.filter((i) => i.kind !== 'friend_accepted').length, 'one request, one counter');
    return list.map((i) => `${i.kind}:${i.person.name}${i.unread ? '*' : ''}`).join(',');
  }
  const shown = (list) => list.map((i) => ({ kind: i.kind, id: i.person.public_id, at: i.at }));
  const read = (who, list) => ok(who, 'POST', 'notifications/read', { items: list });
  const seen = async (who) => read(who, shown((await items(who)).filter((i) => i.unread)));
  const rows = (who) => t.db.prepare('SELECT count(*) n FROM notifications WHERE user_id = ?').get(who.userId).n;
  const patch = (who, body) => call(who, 'PATCH', 'notifications/settings', body);
  return { t, ...people, call, ok, send, act, status, items, see, shown, read, seen, rows, patch };
}

test('a request, its repeat and its answers; an old consent does not revive', async () => {
  const w = await world(['Ann', 'Bob']);
  const { Ann, Bob } = w;
  assert.equal((await w.send(Ann, Bob)).status, 201);
  assert.equal(await w.see(Bob), 'friend_request:Ann*');
  assert.equal(await w.see(Ann), '');
  assert.equal((await w.send(Ann, Bob)).status, 200);
  assert.equal(await w.see(Bob), 'friend_request:Ann*');
  assert.equal(w.rows(Bob), 1);
  await w.act(Bob, 'accept', Ann);
  assert.equal(await w.see(Bob), '');
  assert.equal(await w.see(Ann), 'friend_accepted:Bob*');
  assert.equal((await w.call(Bob, 'POST', `friend-requests/${Ann.publicId}/accept`, {})).status, 409);
  assert.equal(await w.see(Ann), 'friend_accepted:Bob*');
  await w.act(Bob, 'unfriend', Ann);
  assert.equal(await w.see(Ann), '');
  await w.send(Bob, Ann);
  assert.equal(await w.see(Ann), 'friend_request:Bob*');
  await w.act(Ann, 'accept', Bob);
  assert.equal(await w.see(Ann), '');
  assert.equal(await w.see(Bob), 'friend_accepted:Ann*');
});

test('the hidden row of a cancelled request does not come back with the opposite request', async () => {
  const w = await world(['Ann', 'Bob']);
  const { Ann, Bob } = w;
  await w.send(Ann, Bob);
  await w.act(Ann, 'cancel', Bob);
  await w.send(Bob, Ann);
  assert.equal(await w.see(Bob), '');
  assert.equal((await w.ok(Bob, 'GET', 'social/summary')).waiting, 0);
  assert.equal(await w.see(Ann), 'friend_request:Bob*');
});

test('a counter request accepts at once and tells the first sender', async () => {
  const w = await world(['Ann', 'Bob']);
  await w.send(w.Ann, w.Bob);
  assert.equal((await w.send(w.Bob, w.Ann)).status, 200);
  assert.equal(await w.see(w.Ann), 'friend_accepted:Bob*');
  assert.equal(await w.see(w.Bob), '');
});

test('one pair alerts about a request at most once in 30 days', async () => {
  const w = await world(['Ann', 'Bob']);
  const { Ann, Bob } = w;
  await w.send(Ann, Bob);
  await w.act(Ann, 'cancel', Bob);
  assert.equal(await w.see(Bob), '');
  await w.send(Ann, Bob);
  assert.equal(await w.see(Bob), 'friend_request:Ann*');
  await w.seen(Bob);
  assert.equal(await w.see(Bob), 'friend_request:Ann');
  for (let i = 0; i < 3; i++) {
    shift += 60;
    await w.act(Ann, 'cancel', Bob);
    await w.send(Ann, Bob);
    assert.equal(await w.see(Bob), 'friend_request:Ann');
  }
  await w.act(Ann, 'cancel', Bob);
  shift = 31 * DAY;
  await w.send(Ann, Bob);
  assert.equal(await w.see(Bob), 'friend_request:Ann*');
  assert.equal(w.rows(Bob), 1);
});

test('a decline is silent, and the next request after the cooldown is quiet', async () => {
  const w = await world(['Ann', 'Bob']);
  const { Ann, Bob } = w;
  await w.send(Ann, Bob);
  await w.act(Bob, 'decline', Ann);
  assert.equal(await w.see(Ann), '');
  assert.equal(await w.see(Bob), '');
  assert.equal((await w.send(Ann, Bob)).status, 409);
  assert.equal(await w.see(Bob), '');
  shift = 8 * DAY;
  assert.equal((await w.send(Ann, Bob)).status, 201);
  assert.equal(await w.see(Bob), 'friend_request:Ann');
  await w.act(Bob, 'decline', Ann);
  shift = 31 * DAY;
  await w.send(Ann, Bob);
  assert.equal(await w.see(Bob), 'friend_request:Ann*');
});

test('after a removal the next request follows the 30 days', async () => {
  const w = await world(['Ann', 'Bob']);
  const { Ann, Bob } = w;
  await w.send(Ann, Bob);
  await w.act(Bob, 'accept', Ann);
  await w.act(Ann, 'unfriend', Bob);
  shift = 60;
  await w.send(Ann, Bob);
  assert.equal(await w.see(Bob), 'friend_request:Ann');
  assert.equal(await w.see(Ann), '');
});

// Only the triggers are tested here: the join is inserted as the press by invitation records it.
const joined = (w, who, inviter) => w.t.db.prepare('INSERT INTO invite_joins VALUES (?,?,?)').run(who.userId, inviter.userId, now());

test('a request by invitation gives one notification instead of two', async () => {
  const w = await world(['Ann', 'Bob']);
  const { Ann, Bob } = w;
  await w.send(Ann, Bob);
  await w.act(Ann, 'cancel', Bob);
  joined(w, Ann, Bob);
  await w.send(Ann, Bob);
  assert.equal(await w.see(Bob), 'invite_joined:Ann*');
  assert.equal(w.rows(Bob), 1);
  await w.act(Bob, 'accept', Ann);
  assert.equal(await w.see(Bob), '');
  assert.equal(await w.see(Ann), 'friend_accepted:Bob*');
});

test('by invitation while the inviter\'s own request waits: friends, and the inviter learns of consent', async () => {
  const w = await world(['Ann', 'Bob']);
  const { Ann, Bob } = w;
  await w.send(Bob, Ann);
  joined(w, Ann, Bob);
  assert.equal((await w.send(Ann, Bob)).status, 200);
  assert.equal(await w.see(Bob), 'friend_accepted:Ann*');
  assert.equal(await w.see(Ann), '');
});

test('a deactivated actor is hidden and returns with the profile', async () => {
  const w = await world(['Ann', 'Bob']);
  await w.send(w.Ann, w.Bob);
  w.status(w.Ann, 'suspended');
  assert.equal(await w.see(w.Bob), '');
  w.status(w.Ann, 'active');
  assert.equal(await w.see(w.Bob), 'friend_request:Ann*');
});

// Everything the other side can ask, with ids and times replaced, so that two worlds compare.
async function everything(w, who) {
  const bodies = [];
  for (const [method, path, body] of [
    ['GET', 'notifications'], ['GET', 'social/summary'], ['GET', 'notifications/settings'], ['GET', 'friends'],
    ['GET', 'friend-requests?direction=incoming'], ['GET', 'friend-requests?direction=outgoing'], ['GET', 'blocks'],
    ['POST', 'notifications/read', { items: [] }],
  ]) bodies.push(await w.call(who, method, path, body));
  let text = JSON.stringify(bodies);
  for (const person of [w.Ann, w.Bob, w.Cat]) text = text.replaceAll(person.publicId, person.name);
  return text.replace(/"(at|requested_at|since)":\d+/g, '"$1":0');
}

async function alike(reasons, run) {
  const seen = {};
  for (const why of reasons) seen[why] = await run(why);
  for (const why of reasons) assert.equal(seen[why], seen[reasons[0]], why);
}

test('cancelled, blocked and deactivated look the same to the recipient', () => alike(['cancel', 'block', 'inactive'], async (why) => {
  const w = await world(['Ann', 'Bob', 'Cat']);
  await w.send(w.Ann, w.Bob);
  await w.send(w.Cat, w.Bob);
  const list = w.shown(await w.items(w.Bob));
  if (why === 'inactive') w.status(w.Ann, 'suspended'); else await w.act(w.Ann, why, w.Bob);
  assert.equal(await w.see(w.Bob), 'friend_request:Cat*');
  // A mark of the taken back one is ignored just the same.
  await w.read(w.Bob, list.filter((i) => i.id === w.Ann.publicId));
  return everything(w, w.Bob);
}));

test('removed, blocked and deactivated look the same to a friend', () => alike(['unfriend', 'block', 'inactive'], async (why) => {
  const w = await world(['Ann', 'Bob', 'Cat']);
  await w.send(w.Ann, w.Bob);
  await w.act(w.Bob, 'accept', w.Ann);
  if (why === 'inactive') w.status(w.Bob, 'suspended'); else await w.act(w.Bob, why, w.Ann);
  return everything(w, w.Ann);
}));

test('a decline is not told: it looks like a block or a deactivation to the sender', () => alike(['decline', 'block', 'inactive'], async (why) => {
  const w = await world(['Ann', 'Bob', 'Cat']);
  await w.send(w.Ann, w.Bob);
  if (why === 'inactive') w.status(w.Bob, 'suspended'); else await w.act(w.Bob, why, w.Ann);
  return everything(w, w.Ann);
}));

test('the list shows only the social card', async () => {
  const w = await world(['Ann', 'Bob']);
  await w.send(w.Ann, w.Bob);
  const [item] = await w.items(w.Bob);
  assert.deepEqual(Object.keys(item).sort(), ['at', 'kind', 'person', 'unread']);
  assert.deepEqual(item.person, { public_id: w.Ann.publicId, name: 'Ann', initials: 'AN', avatar: { kind: 'initials', id: null }, relation: 'incoming' });
  await w.act(w.Bob, 'accept', w.Ann);
  assert.equal((await w.items(w.Ann))[0].person.relation, 'friend');
});

test('a request sent again between the list and the mark stays unread', async () => {
  const w = await world(['Ann', 'Bob']);
  const { Ann, Bob } = w;
  await w.send(Ann, Bob);
  const before = w.shown(await w.items(Bob));
  shift = 5;
  await w.act(Ann, 'cancel', Bob);
  await w.send(Ann, Bob);
  assert.deepEqual(await w.read(Bob, before), { incoming: 1, unread: 1, waiting: 0 });
  assert.deepEqual(await w.seen(Bob), { incoming: 1, unread: 0, waiting: 1 });
  assert.equal(await w.see(Bob), 'friend_request:Ann');
});

test('unknown items are ignored and answer as known ones', async () => {
  const w = await world(['Ann', 'Bob', 'Cat']);
  const { Ann, Bob, Cat } = w;
  await w.send(Ann, Bob);
  await w.send(Ann, Cat);
  const [mine] = w.shown(await w.items(Bob));
  const others = [
    { ...mine, id: unknown }, { ...mine, id: Bob.publicId }, { ...mine, id: Cat.publicId },
    { ...mine, kind: 'friend_accepted' }, { ...mine, at: mine.at - 1 },
  ];
  for (const item of others) assert.deepEqual(await w.read(Bob, [item]), { incoming: 1, unread: 1, waiting: 0 });
  assert.equal(await w.see(Bob), 'friend_request:Ann*');
  // Only the rows of the caller: Cat's notification about the same actor stays.
  assert.deepEqual(await w.read(Bob, [mine, mine]), { incoming: 1, unread: 0, waiting: 1 });
  assert.equal(await w.see(Cat), 'friend_request:Ann*');
});

test('newest first by the shown time, not by the first alert, and stable for equal times', async () => {
  const w = await world(['Ann', 'Bob', 'Cat', 'Dan']);
  const { Ann, Bob, Cat, Dan } = w;
  await w.send(Ann, Bob);
  shift = 10;
  await w.send(Cat, Bob);
  assert.equal(await w.see(Bob), 'friend_request:Cat*,friend_request:Ann*');
  // Ann's row keeps its old raised_at, yet the request is the newest one.
  shift = 20;
  await w.act(Ann, 'cancel', Bob);
  await w.send(Ann, Bob);
  assert.equal(await w.see(Bob), 'friend_request:Ann*,friend_request:Cat*');
  await w.send(Dan, Bob);
  w.t.db.prepare('UPDATE friendships SET created_at = created_at, updated_at = ? WHERE status = ?').run(now(), 'pending');
  const ids = (await w.items(Bob)).map((i) => i.person.public_id);
  assert.deepEqual(ids, [...ids].sort());
});

test('switched off: hidden and counted beside the friends; switched on: not new again', async () => {
  const w = await world(['Ann', 'Bob', 'Cat', 'Dan']);
  const { Ann, Bob, Cat, Dan } = w;
  await w.send(Ann, Bob);
  assert.equal((await w.patch(Bob, { requests: 'off' })).status, 200);
  assert.equal(await w.see(Bob), '');
  await w.send(Cat, Bob);
  await w.send(Dan, Bob);
  await w.act(Dan, 'cancel', Bob);
  assert.deepEqual(await w.ok(Bob, 'GET', 'social/summary'), { incoming: 2, outgoing: 0, friends: 0, unread: 0, waiting: 2 });
  assert.equal((await w.patch(Bob, { requests: 'site' })).status, 200);
  assert.equal(await w.see(Bob).then((s) => s.split(',').sort().join()), 'friend_request:Ann,friend_request:Cat');
  assert.equal((await w.ok(Bob, 'GET', 'social/summary')).waiting, 2);
  // The hidden row of the taken back request was marked too.
  await w.send(Dan, Bob);
  assert.match(await w.see(Bob), /friend_request:Dan(?!\*)/);
  // Each kind has its own switch.
  await w.patch(Ann, { requests: 'off' });
  await w.act(Bob, 'accept', Ann);
  assert.equal(await w.see(Ann), 'friend_accepted:Bob*');
  await w.patch(Ann, { accepted: 'off' });
  assert.equal(await w.see(Ann), '');
  await w.patch(Ann, { requests: 'site' });
  assert.equal(await w.see(Ann), '');
  await w.patch(Ann, { accepted: 'site' });
  assert.equal(await w.see(Ann), 'friend_accepted:Bob');
});

test('changing between the site and letters marks nothing', async () => {
  const w = await world(['Ann', 'Bob'], { NOTIFY_MAIL: 'enabled' });
  const { Ann, Bob } = w;
  address(w, Bob);
  await w.send(Ann, Bob);
  assert.equal((await w.patch(Bob, { requests: 'mail' })).status, 200);
  assert.equal((await w.patch(Bob, { requests: 'site' })).status, 200);
  assert.equal(await w.see(Bob), 'friend_request:Ann*');
  await w.patch(Bob, { requests: 'off' });
  await w.patch(Bob, { requests: 'mail' });
  assert.equal(await w.see(Bob), 'friend_request:Ann');
});

function address(w, who, id = 'mail-' + who.name) {
  w.t.db.prepare(`INSERT INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at,password_hash)
    VALUES (?,?,'email','local',?,1,1,'x')`).run(id, who.userId, id.toLowerCase() + '@example.test');
}

const defaults = { requests: 'site', accepted: 'site', joined: 'site' };

test('settings: defaults, letters only with the switch and a confirmed address', async () => {
  const w = await world(['Ann', 'Bob']);
  const { Ann, Bob } = w;
  const audits = () => w.t.db.prepare("SELECT count(*) n FROM audit_logs WHERE action = 'notification_settings'").get().n;
  const stored = () => w.t.db.prepare('SELECT count(*) n FROM notification_settings').get().n;
  // The exact set of fields: the token of the unsubscribe link is never among them.
  assert.deepEqual(await w.ok(Ann, 'GET', 'notifications/settings'), { ...defaults, mail: 'off' });
  assert.deepEqual(await w.patch(Ann, { requests: 'mail', joined: 'off' }), { status: 403, json: { error: 'email_unavailable' } });
  assert.deepEqual(await w.patch(Ann, { requests: 'site' }), { status: 200, json: { ...defaults, mail: 'off' } });
  assert.deepEqual([stored(), audits()], [0, 0]);
  assert.deepEqual((await w.patch(Ann, { joined: 'off' })).json, { ...defaults, joined: 'off', mail: 'off' });
  assert.equal((await w.patch(Ann, { joined: 'off' })).status, 200);
  assert.deepEqual([stored(), audits()], [1, 1]);

  w.t.env.NOTIFY_MAIL = 'enabled';
  assert.equal((await w.ok(Ann, 'GET', 'notifications/settings')).mail, 'no_address');
  // A refused change marks nothing and stores nothing.
  await w.patch(Ann, { requests: 'off' });
  await w.send(Bob, Ann);
  assert.deepEqual(await w.patch(Ann, { requests: 'site', accepted: 'mail' }), { status: 409, json: { error: 'email_required' } });
  assert.equal(w.t.db.prepare('SELECT count(*) n FROM notifications WHERE read_at IS NOT NULL').get().n, 0);
  assert.equal((await w.ok(Ann, 'GET', 'notifications/settings')).requests, 'off');
  address(w, Ann);
  assert.deepEqual((await w.patch(Ann, { accepted: 'mail', requests: 'mail' })).json,
    { requests: 'mail', accepted: 'mail', joined: 'off', mail: 'ready' });
  // Nothing is sent: this server may write to the allowed addresses only (letters.test.mjs).
  await w.send(w.Bob, Ann);
  assert.equal(w.t.mail.length, 0);
  // Turning letters off stays possible with the switch off.
  w.t.env.NOTIFY_MAIL = undefined;
  assert.equal((await w.patch(Ann, { accepted: 'off' })).status, 200);
  w.t.db.prepare("DELETE FROM auth_identities WHERE id = 'mail-Ann'").run();
  assert.deepEqual(await w.ok(Ann, 'GET', 'notifications/settings'),
    { requests: 'site', accepted: 'off', joined: 'off', mail: 'off' });
});

test('a disabled address does not allow letters', async () => {
  const w = await world(['Ann'], { NOTIFY_MAIL: 'enabled' });
  address(w, w.Ann);
  w.t.db.prepare("UPDATE auth_identities SET disabled_at = 2 WHERE id = 'mail-Ann'").run();
  assert.equal((await w.ok(w.Ann, 'GET', 'notifications/settings')).mail, 'no_address');
  assert.equal((await w.patch(w.Ann, { requests: 'mail' })).status, 409);
});

test('validation, session, Origin and CSRF of the new routes', async () => {
  const w = await world(['Ann']);
  const { Ann } = w;
  const good = { kind: 'friend_request', id: unknown, at: 1 };
  const bad = [
    ['PATCH', {}], ['PATCH', { requests: 'on' }], ['PATCH', { requests: null }], ['PATCH', { mail: 'off' }],
    ['PATCH', { unsubscribe_token: 'x' }], ['PATCH', ['off']],
    ['POST', {}], ['POST', { items: {} }], ['POST', { items: [], until: 1 }], ['POST', { until: 1 }],
    ['POST', { items: [null] }], ['POST', { items: [[]] }], ['POST', { items: [{ ...good, extra: 1 }] }],
    ['POST', { items: [{ kind: 'friend_request', id: unknown }] }], ['POST', { items: [{ ...good, kind: 'other' }] }],
    ['POST', { items: [{ ...good, id: unknown.toUpperCase().replace(/1$/, 'A') }] }], ['POST', { items: [{ ...good, id: 1 }] }],
    ['POST', { items: [{ ...good, at: '1' }] }], ['POST', { items: [{ ...good, at: -1 }] }], ['POST', { items: [{ ...good, at: 1.5 }] }],
    ['POST', { items: Array.from({ length: NOTIFY_CAP + 1 }, () => good) }],
  ];
  const writes = () => w.t.db.prepare('SELECT sum(hits) n FROM auth_limits').get().n;
  const before = writes();
  for (const [method, body] of bad) {
    const path = method === 'POST' ? 'notifications/read' : 'notifications/settings';
    assert.deepEqual(await w.call(Ann, method, path, body), { status: 400, json: { error: 'bad_request' } }, JSON.stringify(body).slice(0, 80));
  }
  assert.equal(writes(), before);
  for (const [method, path] of [['GET', 'notifications'], ['POST', 'notifications/read'], ['GET', 'notifications/settings'],
    ['PATCH', 'notifications/settings']]) {
    const body = method === 'GET' ? undefined : method === 'POST' ? { items: [] } : { requests: 'off' };
    assert.equal((await w.call(null, method, path, body)).status, 401, path);
    if (method === 'GET') {
      assert.equal((await w.call(Ann, method, path, body, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403, path);
      continue;
    }
    for (const options of [{ csrf: false }, { site: null }, { site: 'https://foreign.test' }]) {
      assert.deepEqual(await w.call(Ann, method, path, body, options), { status: 403, json: { error: 'forbidden' } }, path);
    }
  }
  assert.equal((await w.call(Ann, 'POST', 'notifications', {})).status, 404);
  assert.equal((await w.call(Ann, 'DELETE', 'notifications/settings')).status, 404);
  assert.equal((await w.call(Ann, 'GET', 'notifications/read')).status, 404);
  assert.equal((await w.call(Ann, 'OPTIONS', 'notifications')).status, 405);
  assert.equal((await w.call(Ann, 'POST', 'social/summary', {})).status, 404);
});

test('marking has no action counter but the read budget and the read window', async () => {
  const w = await world(['Ann', 'Bob']);
  const { Ann, Bob } = w;
  await w.send(Ann, Bob);
  const counters = () => w.t.db.prepare('SELECT sum(hits) n FROM auth_limits').get().n;
  const list = w.shown(await w.items(Bob));
  const before = counters();
  await w.read(Bob, list);
  await w.items(Bob);
  assert.equal(counters(), before);
  markSpent(w.t.env, await counter(w.t.env, 'reads:user', Bob.userId));
  for (const [method, path, body] of [['GET', 'notifications'], ['POST', 'notifications/read', { items: list }], ['GET', 'social/summary']]) {
    assert.deepEqual(await w.call(Bob, method, path, body), { status: 429, json: { error: 'rate_limited' } }, path);
  }
  // Closing a kind stays possible.
  assert.equal((await w.patch(Bob, { requests: 'off' })).status, 200);
  let status = 200;
  for (let i = 0; i < 121 && status === 200; i++) status = (await w.call(Ann, 'POST', 'notifications/read', { items: [] })).status;
  assert.equal(status, 429);
});

test('at most 100 rows of the newest, none older than 90 days, and 100 items fit into a mark', async () => {
  const w = await world(['Ann']);
  const { Ann } = w;
  const add = (i, at) => {
    const id = crypto.randomUUID();
    w.t.db.prepare("INSERT INTO users VALUES (?,?,'active',1,1,1)").run(id, crypto.randomUUID());
    const [lo, hi] = [Ann.userId, id].sort();
    // Inserted accepted: no trigger speaks, the row below is the one under test.
    w.t.db.prepare("INSERT INTO friendships VALUES (?,?,'accepted',?,?,?,?,NULL,NULL)").run(lo, hi, Ann.userId, at, at, at);
    w.t.db.prepare("INSERT INTO notifications(user_id,kind,actor_id,raised_at) VALUES (?,'friend_accepted',?,?)").run(Ann.userId, id, at);
  };
  const start = now() - 200;
  for (let i = 0; i < 130; i++) add(i, start + i);
  assert.equal(w.rows(Ann), NOTIFY_CAP);
  assert.equal(w.t.db.prepare('SELECT min(raised_at) m FROM notifications').get().m, start + 30);
  const list = await w.items(Ann);
  assert.equal(list.length, NOTIFY_CAP);
  const body = JSON.stringify({ items: w.shown(list) });
  assert.ok(body.length > 4096, 'longer than the usual limit of a body');
  assert.deepEqual(await w.read(Ann, w.shown(list)), { incoming: 0, unread: 0, waiting: 0 });
  assert.equal(w.t.db.prepare('SELECT count(*) n FROM notifications WHERE read_at IS NULL').get().n, 0);
  // Older than 90 days: hidden at once, removed by the next new row.
  shift = NOTIFY_KEEP + 1000;
  assert.equal(await w.see(Ann), '');
  assert.equal(w.rows(Ann), NOTIFY_CAP);
  add(200, now());
  assert.equal(w.rows(Ann), 1);
});

test('the numbers in the triggers are those of the Worker', () => {
  const sql = migrations.join('\n');
  const trigger = (name) => new RegExp(`CREATE TRIGGER ${name} [\\s\\S]*?\\nEND;`).exec(sql)[0];
  for (const name of ['notify_request_insert', 'notify_request_update']) {
    assert.ok(trigger(name).includes(`raised_at <= excluded.raised_at - ${NOTIFY_QUIET};`), name);
  }
  assert.ok(trigger('notification_bounds').includes(`raised_at <= NEW.raised_at - ${NOTIFY_KEEP}`));
  assert.ok(trigger('notification_bounds').includes(`OFFSET ${NOTIFY_CAP})`));
  assert.equal(NOTIFY_KEEP, 90 * DAY);
});

test('no statement of the notification routes or of their triggers reads a whole table', async () => {
  const w = await world(['Ann', 'Bob'], { NOTIFY_MAIL: 'enabled' });
  const { Ann, Bob } = w;
  const { scans, statements } = watchStatements(w.t);
  await w.send(Ann, Bob);
  await w.seen(Bob);
  await w.patch(Bob, { requests: 'off' });
  await w.patch(Bob, { requests: 'site' });
  await w.ok(Bob, 'GET', 'notifications/settings');
  await w.act(Bob, 'accept', Ann);
  await w.seen(Ann);
  assert.ok(statements.size > 10);
  assert.deepEqual(scans(), []);
});
