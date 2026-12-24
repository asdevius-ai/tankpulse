// Races of the invitations on a local D1 (Phase 08.3). Usage: node tests/invites-races.mjs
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
const DAY = 86400;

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
  async function seed(name, { age = 1, game = true } = {}) {
    const reg = store.registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name.replaceAll(' ', '-') });
    await DB.batch(reg.statements);
    await DB.prepare('UPDATE user_profiles SET display_name = ? WHERE user_id = ?').bind(name, reg.userId).run();
    await DB.prepare('UPDATE users SET created_at = created_at - ? WHERE id = ?').bind(age * DAY, reg.userId).run();
    people++;
    if (game) await DB.batch(store.linkGame(reg.userId, { region: 'eu', accountId: 50000 + people, nickname: 'n' + people }));
    const cookie = (await issueSession(env, reg.userId)).split(';')[0];
    const session = await worker.fetch(new Request(origin + '/api/auth/session', { headers: { Cookie: cookie } }), env, {});
    assert.equal(session.status, 200);
    return { userId: reg.userId, publicId: reg.publicId, csrf: (await session.json()).csrf, cookie, ip: `198.51.100.${people}` };
  }
  const inviter = (name) => seed(name, { age: 40, game: false });

  async function call(user, method, path, body) {
    const headers = { Cookie: user.cookie, 'CF-Connecting-IP': user.ip };
    if (method !== 'GET') Object.assign(headers, { Origin: origin, 'X-CSRF-Token': user.csrf });
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await worker.fetch(new Request(origin + '/api/me/' + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    }), env, {});
    return { status: response.status, json: response.status === 204 ? null : await response.json() };
  }
  const create = async (a) => (await call(a, 'POST', 'invites/link', {}));
  const code = async (a) => (await create(a)).json.link.code;
  const press = (a, b, invite) => call(a, 'POST', 'friend-requests', { to: b.publicId, invite });
  const answer = (r) => `${r.status} ${r.json.relation ?? r.json.error}`;
  const all = async (sql, ...args) => (await DB.prepare(sql).bind(...args).all()).results;
  const joins = (a) => all('SELECT inviter_id FROM invite_joins WHERE joined_id = ?', a.userId);
  const edges = (a) => all('SELECT status, requested_by FROM friendships WHERE ?1 IN (user_lo, user_hi)', a.userId);
  const alerts = async (a) => (await all('SELECT kind FROM notifications WHERE user_id = ? ORDER BY kind', a.userId)).map((r) => r.kind);

  {
    const a = await seed('Twenty'), b = await inviter('Host Twenty');
    const c = await code(b);
    const results = await Promise.all(Array.from({ length: 20 }, () => press(a, b, c)));
    assert.deepEqual(results.map(answer).sort(), [...Array(19).fill('200 outgoing'), '201 outgoing']);
    assert.equal((await joins(a)).length, 1);
    assert.deepEqual(await alerts(b), ['invite_joined']);
  }
  console.log('Passed: 20 parallel presses give one request, one join and one notification');

  for (let round = 0; round < 6; round++) {
    const a = await seed('Two' + round), b = await inviter('Left ' + round), d = await inviter('Right ' + round);
    const [c1, c2] = [await code(b), await code(d)];
    const results = await Promise.all([press(a, b, c1), press(a, d, c2)]);
    assert.deepEqual(results.map(answer).sort(), ['201 outgoing', '409 not_new']);
    const winner = results[0].status === 201 ? b : d;
    assert.deepEqual((await joins(a)).map((r) => r.inviter_id), [winner.userId]);
    assert.equal((await edges(a)).length, 1);
  }
  console.log('Passed: two inviters at once, one join and one request');

  for (const who of ['inviter', 'newcomer']) {
    const seen = new Set();
    for (let round = 0; round < 8; round++) {
      const a = await seed(`Block ${who} ${round}`), b = await inviter(`Host ${who} ${round}`);
      const c = await code(b);
      const blocker = who === 'inviter' ? b : a, other = who === 'inviter' ? a : b;
      const [pressed, blocked] = await Promise.all([
        (async () => { await wait((round % 4) * 8); return press(a, b, c); })(),
        (async () => { await wait((round >> 2) * 20); return call(blocker, 'PUT', 'blocks/' + other.publicId, {}); })(),
      ]);
      assert.equal(blocked.status, 200);
      assert.ok(['201 outgoing', '409 request_unavailable'].includes(answer(pressed)), answer(pressed));
      // A join exists exactly when a request was made; the block then removed the request, not the join.
      assert.equal((await joins(a)).length, pressed.status === 201 ? 1 : 0);
      assert.equal((await edges(a)).length, 0);
      seen.add(answer(pressed));
    }
    console.log(`Passed: a press against a block of the ${who}, outcomes seen: ${[...seen].sort().join(', ')}`);
  }

  {
    const seen = new Set();
    for (let round = 0; round < 8; round++) {
      const a = await seed('Off' + round), b = await inviter('Host Off' + round);
      const c = await code(b);
      const [pressed, off] = await Promise.all([
        (async () => { await wait((round % 4) * 8); return press(a, b, c); })(),
        (async () => { await wait((round >> 2) * 20); return call(b, 'DELETE', 'invites/link'); })(),
      ]);
      assert.equal(off.status, 204);
      assert.ok(['201 outgoing', '404 invite_unavailable'].includes(answer(pressed)), answer(pressed));
      assert.equal((await joins(a)).length, pressed.status === 201 ? 1 : 0);
      assert.equal((await edges(a)).length, pressed.status === 201 ? 1 : 0);
      seen.add(answer(pressed));
    }
    console.log('Passed: a press against the link being switched off, outcomes seen: ' + [...seen].sort().join(', '));
  }

  for (let round = 0; round < 6; round++) {
    const b = await inviter('Make' + round), a = await seed('Opener' + round);
    const results = await Promise.all([create(b), create(b)]);
    assert.deepEqual(results.map((r) => r.status), [200, 200]);
    const [{ code: valid }, ...rest] = await all('SELECT code FROM invite_links WHERE user_id = ?', b.userId);
    assert.equal(rest.length, 0);
    const answered = results.map((r) => r.json.link.code);
    assert.ok(answered.includes(valid), 'one of the answers names the link that is valid at the end');
    for (const value of new Set(answered)) {
      assert.equal((await call(a, 'POST', 'invites/open', { code: value })).status, value === valid ? 200 : 404);
    }
  }
  console.log('Passed: two parallel creations end in one valid link, and an answer names it');

  for (let round = 0; round < 6; round++) {
    const a = await seed('Cross' + round), b = await inviter('Host Cross' + round);
    const c = await code(b);
    const [pressed, sent] = await Promise.all([press(a, b, c), call(b, 'POST', 'friend-requests', { to: a.publicId })]);
    assert.deepEqual([pressed.status, sent.status].sort(), [200, 201]);
    assert.deepEqual((await edges(a)).map((r) => r.status), ['accepted']);
    // The press that was first made the request, the one that was second gave the consent: joined in both.
    assert.equal((await joins(a)).length, 1);
    assert.deepEqual(await alerts(b), pressed.status === 201 ? ['invite_joined'] : ['friend_accepted']);
  }
  console.log('Passed: a press crossed with the request of the inviter, one friendship and one join');
} finally {
  await mf.dispose();
}
