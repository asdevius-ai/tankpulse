// Races of the notifications on a local D1 (Phase 08.1). Usage: node tests/notifications-races.mjs
// <path-to-miniflare>, under a minute. Each scenario uses its own people: the limits are per person.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const origin = 'https://app.test';
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

try {
  const DB = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  await DB.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all().map(({ sql }) => DB.prepare(sql)));
  schema.close();
  const env = { DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40) };
  const store = userStore(env);

  let people = 0;
  async function seed(name) {
    const reg = store.registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name.replaceAll(' ', '-') });
    await DB.batch(reg.statements);
    await DB.prepare('UPDATE user_profiles SET display_name = ? WHERE user_id = ?').bind(name, reg.userId).run();
    const cookie = (await issueSession(env, reg.userId)).split(';')[0];
    const session = await worker.fetch(new Request(origin + '/api/auth/session', { headers: { Cookie: cookie } }), env, {});
    assert.equal(session.status, 200);
    return { userId: reg.userId, publicId: reg.publicId, csrf: (await session.json()).csrf, cookie, ip: `198.51.100.${++people}` };
  }
  const group = (name, n) => Promise.all(Array.from({ length: n }, (_, i) => seed(`${name} ${'abcd'[i]}`)));

  async function call(user, method, path, body) {
    const headers = { Cookie: user.cookie, 'CF-Connecting-IP': user.ip };
    if (method !== 'GET') Object.assign(headers, { Origin: origin, 'X-CSRF-Token': user.csrf });
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await worker.fetch(new Request(origin + '/api/me/' + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    }), env, {});
    return { status: response.status, json: response.status === 204 ? null : await response.json() };
  }
  const send = (a, b) => call(a, 'POST', 'friend-requests', { to: b.publicId });
  const accept = (a, b) => call(a, 'POST', `friend-requests/${b.publicId}/accept`, {});
  const cancel = (a, b) => call(a, 'DELETE', 'friend-requests/' + b.publicId);
  const patch = (a, body) => call(a, 'PATCH', 'notifications/settings', body);
  const items = async (a) => (await call(a, 'GET', 'notifications')).json.items;
  const read = (a, list) => call(a, 'POST', 'notifications/read', { items: list.map((i) => ({ kind: i.kind, id: i.person.public_id, at: i.at })) });
  const rows = async (a) => (await DB.prepare('SELECT kind, read_at FROM notifications WHERE user_id = ? ORDER BY kind, actor_id')
    .bind(a.userId).all()).results;
  // The counters are the list, whatever happened.
  async function state(a) {
    const list = await items(a);
    const { json } = await call(a, 'GET', 'social/summary');
    const fresh = list.filter((i) => i.unread);
    assert.equal(json.unread, fresh.length);
    assert.equal(json.waiting, json.incoming - fresh.filter((i) => i.kind !== 'friend_accepted').length);
    return list.map((i) => `${i.kind}${i.unread ? '*' : ''}`);
  }

  for (let round = 0; round < 5; round++) {
    const [a, b] = await group('Crossed' + round, 2);
    const results = await Promise.all([send(a, b), send(b, a)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 201]);
    const [first, second] = results[0].status === 201 ? [a, b] : [b, a];
    assert.deepEqual(await state(first), ['friend_accepted*']);
    assert.deepEqual(await state(second), []);
    assert.deepEqual((await rows(second)).map((r) => [r.kind, r.read_at !== null]), [['friend_request', true]]);
  }
  console.log('Passed: crossed requests, one consent for the first sender and nothing new for the second');

  {
    const [a, b] = await group('Twenty', 2);
    const results = await Promise.all(Array.from({ length: 20 }, () => send(a, b)));
    assert.deepEqual(results.map((r) => r.status).sort(), [...Array(19).fill(200), 201]);
    assert.equal((await rows(b)).length, 1);
    assert.deepEqual(await state(b), ['friend_request*']);
    const answers = await Promise.all([accept(b, a), accept(b, a)]);
    assert.deepEqual(answers.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await rows(a)).length, 1);
    assert.deepEqual(await state(a), ['friend_accepted*']);
    assert.deepEqual(await state(b), []);
  }
  console.log('Passed: 20 parallel identical requests give one notification, a double accept one consent');

  {
    const seen = new Set();
    for (let round = 0; round < 8; round++) {
      const [a, b, c] = await group('Read' + round, 3);
      await send(a, b);
      const list = await items(b);
      await wait(1050); // times are whole seconds
      const [, marked, other] = await Promise.all([
        (async () => { await wait((round % 4) * 15); await cancel(a, b); return send(a, b); })(),
        (async () => { await wait((round >> 2) * 40); return read(b, list); })(),
        send(c, b),
      ]);
      assert.equal(marked.status, 200);
      assert.equal(other.status, 201);
      const after = await state(b);
      // The one that was not shown is new. The request sent again is either the one that was read,
      // and stays read, or a new time that the mark does not match.
      assert.equal(after.length, 2);
      const byName = Object.fromEntries((await items(b)).map((i) => [i.person.name.split(' ')[1], i.unread]));
      assert.equal(byName.c, true);
      seen.add(byName.a ? 'kept new' : 'read');
    }
    console.log('Passed: the mark against a request sent again and a new one, outcomes seen: ' + [...seen].sort().join(', '));
  }

  for (const [from, to] of [['off', 'site'], ['site', 'off']]) {
    const seen = new Set();
    for (let round = 0; round < 8; round++) {
      const [a, b] = await group(`Settings ${from}${round}`, 2);
      if (from === 'off') assert.equal((await patch(b, { requests: 'off' })).status, 200);
      const [sent, changed] = await Promise.all([
        (async () => { await wait((round % 4) * 10); return send(a, b); })(),
        (async () => { await wait((round >> 2) * 20); return patch(b, { requests: to }); })(),
      ]);
      assert.equal(sent.status, 201);
      assert.equal(changed.status, 200);
      const after = await state(b);
      if (to === 'off') assert.deepEqual(after, []);
      else {
        // Before the switch the event counts as old, after it as new.
        assert.ok(['friend_request', 'friend_request*'].includes(after[0]), after[0]);
        assert.equal(after.length, 1);
        seen.add(after[0].endsWith('*') ? 'new' : 'read');
      }
    }
    console.log(`Passed: requests switched ${from} to ${to} against an event` + (seen.size ? ', outcomes seen: ' + [...seen].sort().join(', ') : ''));
  }
} finally {
  await mf.dispose();
}
