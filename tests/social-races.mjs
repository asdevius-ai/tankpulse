// Optional integration suite. Pass the path to a local Miniflare package as the first argument.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { searchKey } from '../worker/src/social-policy.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const origin = 'https://app.test';

try {
  const DB = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  const ddl = schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all();
  await DB.batch(ddl.map(({ sql }) => DB.prepare(sql)));
  schema.close();

  const env = { DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40) };
  const store = userStore(env);

  async function seed(name, ip = '203.0.113.1') {
    const reg = store.registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name.replaceAll(' ', '-') });
    await DB.batch(reg.statements);
    const cookie = (await issueSession(env, reg.userId)).split(';')[0];
    const session = await worker.fetch(new Request(origin + '/api/auth/session', { headers: { Cookie: cookie } }), env, {});
    assert.equal(session.status, 200);
    const user = { userId: reg.userId, publicId: reg.publicId, csrf: (await session.json()).csrf, cookie, ip };
    assert.equal((await call(user, 'PATCH', 'profile', { display_name: name })).status, 200);
    return user;
  }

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
  const accept = (a, b) => call(a, 'POST', 'friend-requests/' + b.publicId + '/accept', {});
  const cancel = (a, b) => call(a, 'DELETE', 'friend-requests/' + b.publicId);
  const remove = (a, b) => call(a, 'DELETE', 'friends/' + b.publicId);
  const block = (a, b) => call(a, 'PUT', 'blocks/' + b.publicId, {});
  const pair = (a, b) => [a.userId, b.userId].sort();
  const link = (a, b) => DB.prepare('SELECT status, requested_by FROM friendships WHERE user_lo = ? AND user_hi = ?').bind(...pair(a, b)).first();

  async function contenders(group) {
    return Promise.all([seed(group + ' Alice'), seed(group + ' Bob')]);
  }

  {
    const [a, b] = await contenders('Crossed');
    const results = await Promise.all([send(a, b), send(b, a)]);
    assert.deepEqual(results.sort((x, y) => x.status - y.status), [
      { status: 200, json: { relation: 'friend' } }, { status: 201, json: { relation: 'outgoing' } },
    ]);
    assert.equal((await link(a, b)).status, 'accepted');
  }
  {
    const [a, b] = await contenders('Duplicate');
    const sent = await Promise.all([send(a, b), send(a, b)]);
    assert.deepEqual(sent.sort((x, y) => x.status - y.status), [
      { status: 200, json: { relation: 'outgoing' } }, { status: 201, json: { relation: 'outgoing' } },
    ]);
    assert.deepEqual(await link(a, b), { status: 'pending', requested_by: a.userId });
    const accepted = await Promise.all([accept(b, a), accept(b, a)]);
    assert.deepEqual(accepted.sort((x, y) => x.status - y.status), [
      { status: 200, json: { relation: 'friend' } },
      { status: 409, json: { error: 'not_pending', relation: 'friend' } },
    ]);
    assert.equal((await link(a, b)).status, 'accepted');
  }
  {
    const [a, b] = await contenders('Cancel');
    assert.equal((await send(a, b)).status, 201);
    const [accepted, canceled] = await Promise.all([accept(b, a), cancel(a, b)]);
    if (accepted.status === 200) {
      assert.deepEqual(canceled, { status: 409, json: { error: 'not_pending', relation: 'friend' } });
      assert.equal((await link(a, b)).status, 'accepted');
    } else {
      assert.deepEqual(canceled, { status: 200, json: { relation: 'none' } });
      assert.deepEqual(accepted, { status: 409, json: { error: 'not_pending', relation: 'none' } });
      assert.equal(await link(a, b), null);
    }
    await remove(a, b);
    assert.equal((await send(a, b)).status, 201);
    const [canceledAgain, resent] = await Promise.all([cancel(a, b), send(a, b)]);
    assert.deepEqual(canceledAgain, { status: 200, json: { relation: 'none' } });
    assert.ok([200, 201].includes(resent.status));
    assert.deepEqual(await link(a, b), resent.status === 201 ? { status: 'pending', requested_by: a.userId } : null);
  }
  {
    const [a, b] = await contenders('Block');
    assert.equal((await send(a, b)).status, 201);
    const [accepted, blocked] = await Promise.all([accept(b, a), block(a, b)]);
    assert.deepEqual(blocked, { status: 200, json: { relation: 'blocked' } });
    assert.deepEqual(accepted, accepted.status === 200
      ? { status: 200, json: { relation: 'friend' } }
      : { status: 409, json: { error: 'not_pending', relation: 'none' } });
    assert.equal(await link(a, b), null);
    assert.deepEqual(await send(a, b), { status: 409, json: { error: 'request_unavailable' } });
    const repeated = await Promise.all([block(a, b), block(a, b)]);
    assert.deepEqual(repeated, Array(2).fill({ status: 200, json: { relation: 'blocked' } }));
    assert.equal(await DB.prepare('SELECT count(*) AS n FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?').bind(a.userId, b.userId).first('n'), 1);
  }
  {
    const [a, b] = await contenders('Mutual');
    assert.equal((await send(a, b)).status, 201);
    const both = await Promise.all([block(a, b), block(b, a)]);
    assert.deepEqual(both, Array(2).fill({ status: 200, json: { relation: 'blocked' } }));
    assert.equal(await link(a, b), null);
    // Each side has its own block: lifting one of them opens nothing.
    assert.equal((await call(a, 'DELETE', 'blocks/' + b.publicId)).status, 204);
    assert.deepEqual(await send(b, a), { status: 409, json: { error: 'request_unavailable' } });
    assert.deepEqual(await send(a, b), { status: 409, json: { error: 'request_unavailable' } });
  }
  {
    const [a, b] = await contenders('Late');
    const [sent, blocked] = await Promise.all([send(a, b), block(b, a)]);
    assert.deepEqual(blocked, { status: 200, json: { relation: 'blocked' } });
    assert.deepEqual(sent, sent.status === 201 ? { status: 201, json: { relation: 'outgoing' } }
      : { status: 409, json: { error: 'request_unavailable' } });
    assert.equal(await link(a, b), null);
  }
  {
    const [a, b] = await contenders('Remove');
    assert.equal((await send(a, b)).status, 201);
    const [accepted, removed] = await Promise.all([accept(b, a), remove(a, b)]);
    assert.deepEqual(accepted, { status: 200, json: { relation: 'friend' } });
    assert.deepEqual(removed, { status: 204, json: null });
    assert.ok([null, 'accepted'].includes((await link(a, b))?.status ?? null));
  }
  {
    const [a, b] = await contenders('Rotate');
    const { json: before } = await call(b, 'GET', 'social/settings');
    const [rotated, lookup] = await Promise.all([
      call(b, 'POST', 'social/friend-code/rotate', {}),
      call(a, 'POST', 'people/lookup', { code: before.friend_code }),
    ]);
    assert.equal(rotated.status, 200);
    assert.ok([200, 404].includes(lookup.status));
    if (lookup.status === 200) assert.equal(lookup.json.person.public_id, b.publicId);
    assert.equal((await call(a, 'POST', 'people/lookup', { code: before.friend_code })).status, 404);
    assert.equal((await call(a, 'POST', 'people/lookup', { code: rotated.json.friend_code })).json.person.public_id, b.publicId);
  }

  // Linking the first game against a rename and against clearing the name (ADR-020): a chosen name
  // always wins, and the search key always belongs to the stored name.
  const seeded = new Set();
  for (let round = 0; round < 24; round++) {
    const user = await seed('Link ' + round);
    assert.equal((await call(user, 'PATCH', 'profile', { display_name: null })).status, 200);
    const chosen = round % 2 ? null : 'Chosen ' + round;
    const nickname = 'Nick_' + round;
    // A rename makes several calls before its write, so the link starts later in every next pair.
    const linking = async () => {
      await new Promise((done) => setTimeout(done, (round >> 1) * 15));
      return DB.batch(store.linkGame(user.userId, { provider: 'wg', region: 'eu', accountId: 9000 + round, nickname }));
    };
    const renaming = () => call(user, 'PATCH', 'profile', { display_name: chosen });
    const [renamed] = await Promise.all([renaming(), linking()]);
    assert.equal(renamed.status, 200);
    const { name, key, primary } = await DB.prepare(`SELECT p.display_name AS name, s.search_key AS key,
        (SELECT account_id FROM game_accounts WHERE user_id = p.user_id AND is_primary = 1) AS "primary"
      FROM user_profiles p JOIN user_social_settings s USING (user_id) WHERE p.user_id = ?`).bind(user.userId).first();
    assert.equal(primary, 9000 + round);
    if (chosen) assert.equal(name, chosen);
    else assert.ok([null, nickname].includes(name), name);
    assert.equal(key, searchKey(name));
    seeded.add(name === nickname ? 'nickname' : name ? 'chosen' : 'cleared');
  }
  console.log('Passed: first game link vs rename and vs clearing the name, outcomes seen: ' + [...seeded].sort().join(', '));

  async function fill(owner, count, relation) {
    for (let from = 0; from < count; from += 20) {
      const statements = [];
      for (let i = from; i < Math.min(from + 20, count); i++) {
        const fixture = { userId: crypto.randomUUID(), publicId: crypto.randomUUID() };
        statements.push(DB.prepare("INSERT INTO users (id, public_id, status, created_at, updated_at) VALUES (?, ?, 'active', 1, 1)").bind(fixture.userId, fixture.publicId));
        if (relation === 'block') {
          statements.push(DB.prepare('INSERT INTO user_blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)').bind(owner.userId, fixture.userId));
        } else {
          const initiator = relation === 'incoming' ? fixture : owner;
          const state = relation === 'friend' ? 'accepted' : 'pending';
          statements.push(DB.prepare('INSERT INTO friendships (user_lo,user_hi,status,requested_by,created_at,updated_at,accepted_at) VALUES (?, ?, ?, ?, 1, 1, ?)')
            .bind(...pair(owner, fixture), state, initiator.userId, state === 'accepted' ? 1 : null));
        }
      }
      await DB.batch(statements);
    }
  }

  function capResult(results, success, reason) {
    assert.deepEqual(results.sort((a, b) => a.status - b.status), [success, { status: 409, json: { error: reason } }]);
  }

  {
    const [a, b, c] = await Promise.all(['Outgoing A', 'Outgoing B', 'Outgoing C'].map((name) => seed(name)));
    await fill(a, 29, 'outgoing');
    capResult(await Promise.all([send(a, b), send(a, c)]), { status: 201, json: { relation: 'outgoing' } }, 'outgoing_limit');
    assert.equal((await call(a, 'GET', 'social/summary')).json.outgoing, 30);
  }
  {
    const [a, b, c] = await Promise.all(['Incoming A', 'Incoming B', 'Incoming C'].map((name) => seed(name)));
    await fill(c, 99, 'incoming');
    capResult(await Promise.all([send(a, c), send(b, c)]), { status: 201, json: { relation: 'outgoing' } }, 'request_unavailable');
    assert.equal((await call(c, 'GET', 'social/summary')).json.incoming, 100);
  }
  {
    const [a, b, c] = await Promise.all(['Friend A', 'Friend B', 'Friend C'].map((name) => seed(name)));
    await fill(c, 199, 'friend');
    assert.equal((await send(a, c)).status, 201);
    assert.equal((await send(b, c)).status, 201);
    capResult(await Promise.all([accept(c, a), accept(c, b)]), { status: 200, json: { relation: 'friend' } }, 'friend_limit');
    assert.deepEqual((await call(c, 'GET', 'social/summary')).json, { incoming: 1, outgoing: 0, friends: 200, unread: 1, waiting: 0 });
  }
  {
    const [a, b, c] = await Promise.all(['Cap A', 'Cap B', 'Cap C'].map((name) => seed(name)));
    await fill(a, 199, 'block');
    capResult(await Promise.all([block(a, b), block(a, c)]), { status: 200, json: { relation: 'blocked' } }, 'block_limit');
    assert.equal((await call(a, 'GET', 'blocks')).json.blocks.length, 200);
  }
  assert.deepEqual((await DB.prepare('PRAGMA foreign_key_check').all()).results, []);
  console.log('Passed: crossed and duplicate sends, duplicate accepts, accept vs cancel/block/remove, cancel vs resend, repeated and mutual blocks, send vs block, rotation vs lookup and all four concurrent caps');
} finally {
  await mf.dispose();
}
