// Invitation links and "joined by your invitation" (Phase 08.3) through the real routes of the Worker.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';
import { NEW_PROFILE_DAYS } from '../worker/src/auth/social.js';
import { issueSession } from '../worker/src/sessions.js';
import { userStore } from '../worker/src/users.js';
import { forbiddenKeys, origin, setup, watchStatements } from './harness.mjs';

const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);
const dead = 'A'.repeat(22);

// A world of profiles. `inv` has a link and is 40 days old, `neu` is 10 days old with a game of their own.
async function world() {
  const t = await setup();
  let ids = 0;
  let requests = 0;
  async function add(name, { age = 10, game = true, named = true } = {}) {
    const reg = userStore(t.env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name });
    await t.env.DB.batch(reg.statements);
    t.db.prepare('UPDATE user_profiles SET display_name = ? WHERE user_id = ?').run(named ? name : null, reg.userId);
    t.db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run(now() - age * DAY, reg.userId);
    const who = { userId: reg.userId, publicId: reg.publicId, name };
    if (game) await link(who, typeof game === 'number' ? game : 9100 + ++ids);
    return who;
  }
  const link = (who, accountId) => t.env.DB.batch(userStore(t.env).linkGame(who.userId, { region: 'eu', accountId, nickname: 'N' + accountId }));
  const unlink = (who, accountId) => t.db.prepare('DELETE FROM game_accounts WHERE user_id = ? AND account_id = ?').run(who.userId, accountId);
  // A fresh session and address each time, so that only the limits of a person add up.
  async function call(who, method, path, body, { csrf = true, site = origin, raw } = {}) {
    const h = { 'CF-Connecting-IP': `198.51.${(requests >> 8) % 256}.${requests++ % 256}` };
    if (who) {
      h.Cookie = (await issueSession(t.env, who.userId)).split(';')[0];
      if (method !== 'GET' && csrf) {
        h['X-CSRF-Token'] = (await (await worker.fetch(new Request(origin + '/api/auth/session', { headers: h }), t.env, {})).json()).csrf;
      }
    }
    if (method !== 'GET' && site) h.Origin = site;
    if (body !== undefined || raw !== undefined) h['Content-Type'] = 'application/json';
    const res = await worker.fetch(new Request(origin + '/api/me/' + path, {
      method, headers: h, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    }), t.env, {});
    const text = await res.text();
    const json = text && res.headers.get('Content-Type')?.includes('json') ? JSON.parse(text) : null;
    assert.equal(res.headers.get('Cache-Control'), 'private, no-store', path);
    forbiddenKeys(json, path === 'social/settings' ? ['friend_code', 'request_policy', 'discoverability'] : []);
    return { status: res.status, json, text };
  }
  const create = async (who) => {
    const res = await call(who, 'POST', 'invites/link', {});
    assert.equal(res.status, 200, res.text);
    return res.json.link.code;
  };
  const open = (who, code) => call(who, 'POST', 'invites/open', { code });
  const press = (who, to, code) => call(who, 'POST', 'friend-requests', code === undefined ? { to: to.publicId } : { to: to.publicId, invite: code });
  const send = (a, b) => press(a, b);
  const answer = (res) => `${res.status} ${res.json.relation ?? res.json.error}`;
  const all = (sql, ...args) => t.db.prepare(sql).all(...args).map((row) => ({ ...row }));
  const joins = () => all('SELECT joined_id, inviter_id FROM invite_joins ORDER BY joined_id');
  const edges = () => all('SELECT * FROM friendships ORDER BY user_lo, user_hi');
  const alerts = (who) => all(`SELECT n.kind, u.public_id, n.read_at IS NULL AS unread FROM notifications n
    JOIN users u ON u.id = n.actor_id WHERE n.user_id = ? ORDER BY n.kind`, who.userId);
  const set = (who, column, value) => t.db.prepare(`UPDATE user_social_settings SET ${column} = ? WHERE user_id = ?`).run(value, who.userId);
  const status = (who, value) => t.db.prepare('UPDATE users SET status = ? WHERE id = ?').run(value, who.userId);
  const friendCode = (who) => t.db.prepare('SELECT friend_code c FROM user_social_settings WHERE user_id = ?').get(who.userId).c;
  const block = (a, b) => call(a, 'PUT', 'blocks/' + b.publicId, {});
  const overview = async (who) => (await call(who, 'GET', 'invites')).json;
  // Rows of profiles without a session, to fill a limit.
  function bulk(who, count, direction, statusName) {
    for (let i = 0; i < count; i++) {
      const id = `bulk-${++ids}`;
      t.db.prepare("INSERT INTO users VALUES (?,?,'active',1,1,1)").run(id, 'p' + id);
      const by = direction === 'out' ? who.userId : id;
      t.db.prepare('INSERT INTO friendships VALUES (?,?,?,?,1,1,?,NULL,NULL)').run(...[who.userId, id].sort(), statusName, by,
        statusName === 'accepted' ? 1 : null);
    }
  }
  const inv = await add('Inv', { age: 40, game: false });
  return { t, inv, add, link, unlink, call, create, open, press, send, answer, all, joins, edges, alerts, set, status,
    friendCode, block, overview, bulk };
}

test('the link: off at first, created, replaced and switched off; the old code never works again', async () => {
  const w = await world();
  const neu = await w.add('Neu');
  assert.deepEqual(await w.overview(w.inv), { link: null, state: 'ok', joined: 0, mail: 'off' });
  const first = await w.create(w.inv);
  assert.match(first, /^[A-Za-z0-9_-]{22}$/);
  assert.deepEqual((await w.overview(w.inv)).link, { code: first });
  assert.equal((await w.open(neu, first)).status, 200);
  const second = await w.create(w.inv);
  assert.notEqual(second, first);
  assert.equal(w.all('SELECT count(*) n FROM invite_links')[0].n, 1);
  assert.equal((await w.open(neu, first)).status, 404);
  assert.equal((await w.open(neu, second)).status, 200);
  for (let i = 0; i < 2; i++) assert.equal((await w.call(w.inv, 'DELETE', 'invites/link')).status, 204);
  assert.equal((await w.overview(w.inv)).link, null);
  assert.equal((await w.open(neu, second)).status, 404);
  // The code is a secret: it is in no audit row, and only a change is recorded.
  const audit = JSON.stringify(w.all('SELECT * FROM audit_logs'));
  assert.ok(!audit.includes(first) && !audit.includes(second));
  assert.deepEqual(w.all("SELECT action, count(*) n FROM audit_logs WHERE action LIKE 'invite%' GROUP BY action ORDER BY action"),
    [{ action: 'invite_link_create', n: 2 }, { action: 'invite_link_remove', n: 1 }]);
  w.set(w.inv, 'request_policy', 'nobody');
  assert.equal((await w.overview(w.inv)).state, 'no_requests');
  w.set(w.inv, 'discoverability', 'hidden');
  assert.equal((await w.overview(w.inv)).state, 'hidden');
});

test('five creations an hour, and switching off stays possible after them', async () => {
  const w = await world();
  let code;
  for (let i = 0; i < 5; i++) code = await w.create(w.inv);
  const sixth = await w.call(w.inv, 'POST', 'invites/link', {});
  assert.equal(w.answer(sixth), '429 rate_limited');
  assert.deepEqual((await w.overview(w.inv)).link, { code });
  assert.equal((await w.call(w.inv, 'DELETE', 'invites/link')).status, 204);
  assert.equal((await w.overview(w.inv)).link, null);
});

test('opening shares the limits of the lookup by friend code, broken codes included', async () => {
  const w = await world();
  const neu = await w.add('Neu');
  const statuses = [];
  for (let i = 0; i < 30; i++) statuses.push((await w.open(neu, i % 2 ? dead : 'cut')).status);
  assert.deepEqual(new Set(statuses), new Set([404]));
  assert.equal((await w.open(neu, dead)).status, 429);
  assert.equal((await w.call(neu, 'POST', 'people/lookup', { code: w.friendCode(w.inv) })).status, 429);
});

test('a code that does not work answers the same bytes, whatever the reason', async () => {
  const w = await world();
  const neu = await w.add('Neu');
  const old = await w.create(w.inv);
  const code = await w.create(w.inv);
  const answers = [await w.open(neu, dead), await w.open(neu, old), await w.open(neu, ''), await w.open(neu, code.slice(1)),
    await w.open(neu, code + 'x')];
  for (const value of ['hidden', 'code']) {
    w.set(w.inv, 'discoverability', value);
    if (value === 'hidden') answers.push(await w.open(neu, code));
  }
  for (const value of ['suspended', 'deleting', 'pending']) {
    w.status(w.inv, value);
    answers.push(await w.open(neu, code));
    w.status(w.inv, 'active');
  }
  await w.call(w.inv, 'DELETE', 'invites/link');
  answers.push(await w.open(neu, code));
  for (const res of answers) assert.deepEqual([res.status, res.text], [404, '{"error":"invite_unavailable"}']);
});

// Every state of the pair and of the inviter: the link and the friend code must say the same.
const RELATIONS = {
  none: async () => {},
  friend: async (w, a, b) => { await w.send(a, b); await w.call(b, 'POST', `friend-requests/${a.publicId}/accept`, {}); },
  outgoing: (w, a, b) => w.send(a, b),
  incoming: (w, a, b) => w.send(b, a),
  declined: async (w, a, b) => { await w.send(a, b); await w.call(b, 'POST', `friend-requests/${a.publicId}/decline`, {}); },
  viewerBlocks: (w, a, b) => w.block(a, b),
  inviterBlocks: (w, a, b) => w.block(b, a),
  bothBlock: async (w, a, b) => { await w.block(a, b); await w.block(b, a); },
};
const INVITER = [['code', 'everyone', 'active'], ['search', 'everyone', 'active'], ['code', 'nobody', 'active'],
  ['hidden', 'everyone', 'active'], ['hidden', 'nobody', 'active'], ['code', 'everyone', 'suspended']];

test('the link answers like the lookup by friend code in every state, in both directions of a block', async () => {
  const seen = new Set();
  for (const [name, arrange] of Object.entries(RELATIONS)) {
    for (const [discoverability, policy, state] of INVITER) {
      const w = await world();
      const neu = await w.add('Neu');
      const code = await w.create(w.inv);
      await arrange(w, neu, w.inv);
      w.set(w.inv, 'discoverability', discoverability);
      w.set(w.inv, 'request_policy', policy);
      w.status(w.inv, state);
      const where = `${name} ${discoverability} ${policy} ${state}`;
      const byLink = await w.open(neu, code);
      const byCode = await w.call(neu, 'POST', 'people/lookup', { code: w.friendCode(w.inv) });
      assert.equal(byLink.status, byCode.status, where);
      if (byLink.status === 200) assert.deepEqual(byLink.json.person, byCode.json.person, where);
      else assert.equal(byLink.text, '{"error":"invite_unavailable"}', where);
      seen.add(byLink.status);
      // The inviter's side of a block and the policy change nothing in the whole answer.
      if (byLink.status === 200 && ['none', 'inviterBlocks'].includes(name)) assert.equal(byLink.json.join, 'yes', where);
    }
  }
  assert.deepEqual(seen, new Set([200, 404]));
});

test('the same bytes whether or not the inviter blocked the viewer', async () => {
  const w = await world();
  const neu = await w.add('Neu');
  const code = await w.create(w.inv);
  const before = await w.open(neu, code);
  await w.block(w.inv, neu);
  assert.equal((await w.open(neu, code)).text, before.text);
});

test('one\'s own link opens as oneself, unless hidden, as the own friend code does', async () => {
  const w = await world();
  const code = await w.create(w.inv);
  const res = await w.open(w.inv, code);
  assert.deepEqual([res.status, res.json.person.relation, res.json.join], [200, 'self', 'no']);
  assert.equal(w.answer(await w.press(w.inv, w.inv, code)), '400 bad_request');
  w.set(w.inv, 'discoverability', 'hidden');
  assert.equal((await w.open(w.inv, code)).status, 404);
  assert.equal((await w.call(w.inv, 'POST', 'people/lookup', { code: w.friendCode(w.inv) })).status, 404);
});

test('a press of a new profile: one request, one join, one notification', async () => {
  const w = await world();
  const neu = await w.add('Neu');
  const code = await w.create(w.inv);
  assert.equal(w.answer(await w.press(neu, w.inv, code)), '201 outgoing');
  assert.deepEqual(w.joins(), [{ joined_id: neu.userId, inviter_id: w.inv.userId }]);
  assert.deepEqual(w.alerts(w.inv), [{ kind: 'invite_joined', public_id: neu.publicId, unread: 1 }]);
  assert.equal(w.answer(await w.press(neu, w.inv, code)), '200 outgoing');
  assert.equal(w.joins().length, 1);
  assert.equal(w.alerts(w.inv).length, 1);
  assert.equal((await w.overview(w.inv)).joined, 1);
});

test('an own request already waiting or a friendship: the press records nothing', async () => {
  const w = await world();
  const neu = await w.add('Neu');
  const code = await w.create(w.inv);
  await w.send(neu, w.inv);
  assert.equal(w.answer(await w.press(neu, w.inv, code)), '200 outgoing');
  assert.deepEqual(w.joins(), []);
  assert.deepEqual(w.alerts(w.inv).map((a) => a.kind), ['friend_request']);
  await w.call(w.inv, 'POST', `friend-requests/${neu.publicId}/accept`, {});
  assert.equal(w.answer(await w.press(neu, w.inv, code)), '200 friend');
  assert.deepEqual(w.joins(), []);
});

test('the inviter\'s own request waits: friends at once, joined, and only the consent', async () => {
  const w = await world();
  const neu = await w.add('Neu');
  const code = await w.create(w.inv);
  await w.send(w.inv, neu);
  assert.equal(w.answer(await w.press(neu, w.inv, code)), '200 friend');
  assert.equal(w.joins().length, 1);
  assert.deepEqual(w.alerts(w.inv), [{ kind: 'friend_accepted', public_id: neu.publicId, unread: 1 }]);
  // An old profile does not take the consent with it: the request stays, the plain button accepts it.
  const old = await w.add('Old', { age: 30 });
  await w.send(w.inv, old);
  assert.equal(w.answer(await w.press(old, w.inv, code)), '409 not_new');
  assert.equal(w.all("SELECT count(*) n FROM friendships WHERE status = 'pending'")[0].n, 1);
  assert.equal(w.answer(await w.send(old, w.inv)), '200 friend');
});

test('the first press alerts once more although an ordinary request was taken back, and only once', async () => {
  const w = await world();
  const neu = await w.add('Neu');
  const code = await w.create(w.inv);
  const cancel = () => w.call(neu, 'DELETE', 'friend-requests/' + w.inv.publicId);
  const see = async () => (await w.call(w.inv, 'POST', 'notifications/read', { items: (await w.call(w.inv, 'GET', 'notifications')).json.items
    .map((i) => ({ kind: i.kind, id: i.person.public_id, at: i.at })) })).status;
  await w.send(neu, w.inv);
  assert.equal(await see(), 200);
  await cancel();
  assert.equal(w.answer(await w.press(neu, w.inv, code)), '201 outgoing');
  assert.deepEqual(w.alerts(w.inv), [{ kind: 'invite_joined', public_id: neu.publicId, unread: 1 }]);
  assert.equal(await see(), 200);
  await cancel();
  assert.equal(w.answer(await w.press(neu, w.inv, code)), '201 outgoing');
  assert.deepEqual(w.alerts(w.inv), [{ kind: 'invite_joined', public_id: neu.publicId, unread: 0 }]);
  assert.equal((await w.overview(w.inv)).joined, 1);
});

// [who, the answer to a press, the offer of the card]
async function judged(w, who, code) {
  const offer = (await w.open(who, code)).json.join;
  const before = [w.joins(), w.edges()];
  const res = w.answer(await w.press(who, w.inv, code));
  if (res.startsWith('409')) assert.deepEqual([w.joins(), w.edges()], before, 'a refusal records nothing');
  return [res, offer];
}

test('who counts as new: the age of the profile', async () => {
  const w = await world();
  const code = await w.create(w.inv);
  assert.deepEqual(await judged(w, await w.add('Young', { age: NEW_PROFILE_DAYS - 1 }), code), ['201 outgoing', 'yes']);
  assert.deepEqual(await judged(w, await w.add('Aged', { age: NEW_PROFILE_DAYS }), code), ['409 not_new', 'no']);
  // Older than the inviter, or of the same second: not new, although young.
  const fresh = await w.add('Fresh', { age: 5, game: false });
  const code2 = await w.create(fresh);
  const twin = await w.add('Twin', { age: 5 });
  w.t.db.prepare('UPDATE users SET created_at = (SELECT created_at FROM users WHERE id = ?) WHERE id = ?').run(fresh.userId, twin.userId);
  for (const who of [twin, await w.add('Older', { age: 6 })]) {
    assert.equal((await w.open(who, code2)).json.join, 'no');
    assert.equal(w.answer(await w.press(who, fresh, code2)), '409 not_new');
  }
});

test('who counts as new: once only, and a WG account is needed', async () => {
  const w = await world();
  const other = await w.add('Other', { age: 40, game: false });
  const code = await w.create(w.inv);
  const code2 = await w.create(other);
  const neu = await w.add('Neu');
  assert.equal(w.answer(await w.press(neu, other, code2)), '201 outgoing');
  assert.deepEqual(await judged(w, neu, code), ['409 not_new', 'no']);
  const bare = await w.add('Bare', { game: false });
  assert.deepEqual(await judged(w, bare, code), ['409 game_required', 'game']);
  await w.link(bare, 7001);
  assert.deepEqual(await judged(w, bare, code), ['201 outgoing', 'yes']);
  // An old profile without a game is told that it is not new, not to link one.
  assert.deepEqual(await judged(w, await w.add('Stale', { age: 30, game: false }), code), ['409 not_new', 'no']);
});

test('who counts as new: a WG account that never belonged to another profile', async () => {
  const w = await world();
  const code = await w.create(w.inv);
  // Held by another profile earlier, unlinked, and linked to a new one.
  const earlier = await w.add('Earlier', { age: 100, game: 7100 });
  w.unlink(earlier, 7100);
  const second = await w.add('Second', { game: 7100 });
  assert.deepEqual(await judged(w, second, code), ['409 not_new', 'no']);
  // One game of their own beside it is enough.
  await w.link(second, 7101);
  assert.deepEqual(await judged(w, second, code), ['201 outgoing', 'yes']);
  // An owner before the ownership epochs of 0005: only player_state remembers them.
  w.t.db.prepare("INSERT INTO players(account_id, nickname, added_at) VALUES (7200, 'n', 1)").run();
  w.t.db.prepare('INSERT INTO player_state(account_id, protected_at) VALUES (7200, ?)').run(now() - 100 * DAY);
  const heir = await w.add('Heir', { game: 7200 });
  assert.deepEqual(await judged(w, heir, code), ['409 not_new', 'no']);
  // Unlinking and linking again by the same profile changes nothing.
  const own = await w.add('Own', { game: 7300 });
  w.unlink(own, 7300);
  await w.link(own, 7300);
  assert.deepEqual(await judged(w, own, code), ['201 outgoing', 'yes']);
  // A deactivated earlier owner is still an earlier owner.
  const gone = await w.add('Gone', { age: 100, game: 7400 });
  w.unlink(gone, 7400);
  w.status(gone, 'deleting');
  assert.deepEqual(await judged(w, await w.add('After', { game: 7400 }), code), ['409 not_new', 'no']);
});

// Ordinary refusals of a request. With an invitation a new profile gets the same answer byte for byte.
// One that is not new or has no game hears only that, as it does when nothing stands in the way.
const REFUSALS = {
  'no name': (w, a) => w.t.db.prepare('UPDATE user_profiles SET display_name = NULL WHERE user_id = ?').run(a.userId),
  friend_limit: (w, a) => w.bulk(a, 200, 'out', 'accepted'),
  outgoing_limit: (w, a) => w.bulk(a, 30, 'out', 'pending'),
  'viewer blocks': (w, a) => w.block(a, w.inv),
  'inviter blocks': (w, a) => w.block(w.inv, a),
  nobody: (w) => w.set(w.inv, 'request_policy', 'nobody'),
  hidden: (w) => w.set(w.inv, 'discoverability', 'hidden'),
  'inactive inviter': (w) => w.status(w.inv, 'suspended'),
  cooldown: async (w, a) => { await w.send(a, w.inv); await w.call(w.inv, 'POST', `friend-requests/${a.publicId}/decline`, {}); },
  'full incoming': (w) => w.bulk(w.inv, 100, 'in', 'pending'),
};

// In these states the link itself does not work, as opening it says too.
const DEAD_LINK = ['hidden', 'inactive inviter'];

// These say something of the person alone and come first for everybody.
const OWN_SIDE = ['no name', 'friend_limit', 'outgoing_limit'];

test('a refusal of the other side is told to a new profile only, and nothing is recorded', async () => {
  for (const [name, arrange] of Object.entries(REFUSALS)) {
    for (const options of [{}, { game: false }, { age: 30 }]) {
      const w = await world();
      const who = await w.add('Neu', options);
      const code = await w.create(w.inv);
      await arrange(w, who);
      const where = `${name} ${JSON.stringify(options)}`;
      const before = [w.joins(), w.edges(), w.alerts(w.inv)];
      const plain = await w.send(who, w.inv);
      const invited = await w.press(who, w.inv, code);
      assert.equal(plain.status, 409, where);
      assert.deepEqual([invited.status, invited.text], DEAD_LINK.includes(name)
        ? [404, '{"error":"invite_unavailable"}']
        : options.age && !OWN_SIDE.includes(name) ? [409, '{"error":"not_new"}']
          : options.game === false && !OWN_SIDE.includes(name) ? [409, '{"error":"game_required"}']
            : [plain.status, plain.text], where);
      assert.deepEqual([w.joins(), w.edges(), w.alerts(w.inv)], before, where);
    }
  }
});

test('a press of a profile that is not new does not watch for a block, a decline or a closed door', async () => {
  const w = await world();
  const old = await w.add('Old', { age: 30 });
  const code = await w.create(w.inv);
  const probe = async () => w.answer(await w.press(old, w.inv, code));
  const free = await probe();
  assert.equal(free, '409 not_new');
  w.block(w.inv, old);
  assert.equal(await probe(), free);
  w.t.db.prepare('DELETE FROM user_blocks').run();
  w.set(w.inv, 'request_policy', 'nobody');
  assert.equal(await probe(), free);
  w.set(w.inv, 'request_policy', 'everyone');
  await w.send(old, w.inv);
  await w.call(w.inv, 'POST', `friend-requests/${old.publicId}/decline`, {});
  assert.equal(await probe(), free);
});

test('a press with a code that does not work makes no request; the plain button still does', async () => {
  const w = await world();
  const neu = await w.add('Neu');
  const other = await w.add('Other', { age: 40, game: false });
  const old = await w.create(w.inv);
  const code = await w.create(w.inv);
  const foreign = await w.create(other);
  for (const value of [old, foreign, dead, '', 'cut', 'x'.repeat(2000)]) {
    const res = await w.press(neu, w.inv, value);
    assert.deepEqual([res.status, res.text], [404, '{"error":"invite_unavailable"}'], value.slice(0, 30));
  }
  assert.deepEqual([w.joins(), w.edges()], [[], []]);
  // A link switched off while the person waits, or a profile hidden while its own request waits.
  await w.send(w.inv, neu);
  w.set(w.inv, 'discoverability', 'hidden');
  assert.equal(w.answer(await w.press(neu, w.inv, code)), '404 invite_unavailable');
  assert.equal(w.answer(await w.send(neu, w.inv)), '200 friend');
  assert.deepEqual(w.joins(), []);
});

test('a wrong code does not tell whether an ordinary request would go through', async () => {
  const own = ['no name', 'friend_limit', 'outgoing_limit']; // these say something of the person alone
  for (const [name, arrange] of [['reachable', () => {}], ...Object.entries(REFUSALS)]) {
    if (own.includes(name)) continue;
    const w = await world();
    const who = await w.add('Neu');
    await w.create(w.inv);
    await arrange(w, who);
    const res = await w.press(who, w.inv, dead);
    assert.deepEqual([res.status, res.text], [404, '{"error":"invite_unavailable"}'], name);
  }
});

test('the number of those who joined never falls, and a joined profile cannot be deleted', async () => {
  const w = await world();
  const neu = await w.add('Neu');
  const code = await w.create(w.inv);
  await w.press(neu, w.inv, code);
  await w.call(w.inv, 'POST', `friend-requests/${neu.publicId}/accept`, {});
  await w.call(neu, 'DELETE', 'friends/' + w.inv.publicId);
  await w.block(neu, w.inv);
  w.status(neu, 'deleting');
  assert.equal((await w.overview(w.inv)).joined, 1);
  // The rows would go with a deleted user, but the history of games keeps every such profile.
  assert.throws(() => w.t.db.prepare('DELETE FROM users WHERE id = ?').run(neu.userId), /FOREIGN KEY|epoch history/);
});

test('session, Origin, CSRF, methods and body', async () => {
  const w = await world();
  const code = await w.create(w.inv);
  const writes = [['POST', 'invites/link', {}], ['DELETE', 'invites/link'], ['POST', 'invites/open', { code }]];
  for (const [method, path, body] of [['GET', 'invites'], ...writes]) {
    assert.equal(w.answer(await w.call(null, method, path, body)), '401 login_required', path);
  }
  for (const [method, path, body] of writes) {
    for (const options of [{ site: null }, { site: 'https://evil.test' }, { csrf: false }]) {
      assert.equal(w.answer(await w.call(w.inv, method, path, body, options)), '403 forbidden', path);
    }
  }
  assert.deepEqual((await w.overview(w.inv)).link, { code });
  for (const [method, path, expected] of [['GET', 'invites/link', 404], ['PUT', 'invites/link', 404], ['GET', 'invites/open', 404],
    ['POST', 'invites', 404], ['POST', 'invites/mail', 403], ['GET', 'invites/mail', 404], ['GET', 'invites/x', 404], ['OPTIONS', 'invites', 405]]) {
    assert.equal((await w.call(w.inv, method, path, method === 'GET' ? undefined : {})).status, expected, `${method} ${path}`);
  }
  const bad = [['invites/link', { code }], ['invites/open', {}], ['invites/open', { code, x: 1 }], ['invites/open', { code: 7 }],
    ['invites/open', { code: null }], ['friend-requests', { to: w.inv.publicId, invite: null }],
    ['friend-requests', { to: w.inv.publicId, invite: 7 }], ['friend-requests', { to: w.inv.publicId, code }]];
  const neu = await w.add('Neu');
  for (const [path, body] of bad) assert.equal(w.answer(await w.call(neu, 'POST', path, body)), '400 bad_request', JSON.stringify(body));
  for (const raw of ['[]', 'null', 'x']) {
    assert.equal((await w.call(w.inv, 'POST', 'invites/link', undefined, { raw })).status, 400);
  }
  assert.deepEqual([w.joins(), w.edges()], [[], []]);
});

test('no statement of the invitations reads a whole table', async () => {
  const w = await world();
  const neu = await w.add('Neu');
  const seen = watchStatements(w.t);
  const code = await w.create(w.inv);
  await w.overview(w.inv);
  await w.open(neu, code);
  await w.press(neu, w.inv, code);
  await w.call(w.inv, 'DELETE', 'invites/link');
  assert.ok([...seen.statements].some((sql) => sql.includes('invite_joins')));
  assert.deepEqual(seen.scans(), []);
});
