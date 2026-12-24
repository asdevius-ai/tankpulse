// The friends rating and the friend page (Phase 07.2) on the real SQL in node:sqlite: who sees what,
// before and after every way to take a right back. Rights change through the real routes wherever
// there is one. Parallel changes against real D1 are in tests/friends-races.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker/src/index.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';
import { counter } from '../worker/src/auth/guard.js';
import { FRIEND_CATEGORIES } from '../worker/src/access.js';
import { MAX_GAMES, dayOf } from '../worker/src/ratings.js';
import { summarize } from '../docs/js/wn8.js';
import { forbiddenKeys, origin, setup, steady, watchStatements } from './harness.mjs';

const expected = JSON.parse(readFileSync(new URL('../docs/data/expected.json', import.meta.url)));
const TANKS = Object.keys(expected.data).slice(0, 8).map(Number);
const DAY = 86400;
const UNKNOWN = '00000000-0000-4000-8000-000000000001';
const live = () => Math.floor(Date.now() / 1000);

async function raw(t, who, path, { method = 'GET', body, headers = {}, ip = '203.0.113.7' } = {}) {
  const h = { 'CF-Connecting-IP': ip, ...headers };
  if (who) h.Cookie = who.cookie;
  if (method !== 'GET') Object.assign(h, { Origin: origin, 'X-CSRF-Token': who?.csrf ?? '' });
  if (body !== undefined) h['Content-Type'] = 'application/json';
  return worker.fetch(new Request(origin + path, { method, headers: h, body: body && JSON.stringify(body) }), t.env, {});
}
async function read(t, who, path, options) {
  const res = await raw(t, who, '/api/me/' + path, options);
  const bytes = await res.text();
  const json = JSON.parse(bytes);
  assert.equal(res.headers.get('Cache-Control'), 'private, no-store', path);
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff', path);
  assert.equal(res.headers.get('Referrer-Policy'), 'no-referrer', path);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), null, path);
  // Besides the bio that the plan allows, games of the friend page name their region.
  forbiddenKeys(json, path.startsWith('social/friends/') ? ['bio', 'games.*.region'] : []);
  return { status: res.status, json, bytes, headers: [...res.headers] };
}
const change = async (t, who, method, path, body, status = 200) => assert.equal((await raw(t, who, path, { method, body })).status, status, path);
const rating = (t, who, options) => read(t, who, 'ratings/friends', options);
const page = (t, who, other, options) => read(t, who, 'social/friends/' + (other.publicId ?? other), options);
const open = (t, who, ...categories) => change(t, who, 'PATCH', '/api/me/privacy', Object.fromEntries(categories.map((c) => [c, 'friends'])));
const close = (t, who, ...categories) => change(t, who, 'PATCH', '/api/me/privacy', Object.fromEntries(categories.map((c) => [c, 'private'])));

let nextAccount = 7000;
const nickOf = (account) => 'Nick' + account;
const link = (t, who, account) => t.env.DB.batch(userStore(t.env).linkGame(who.userId, { provider: 'wg', region: 'eu', accountId: account, nickname: nickOf(account) }));
async function person(t, name, { games = 0, bio = '' } = {}) {
  const reg = userStore(t.env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name });
  await t.env.DB.batch(reg.statements);
  const who = { name, userId: reg.userId, publicId: reg.publicId, cookie: (await issueSession(t.env, reg.userId)).split(';')[0], games: [] };
  who.csrf = (await (await raw(t, who, '/api/auth/session')).json()).csrf;
  t.db.prepare('UPDATE user_profiles SET display_name = ?, bio = ? WHERE user_id = ?').run(name, bio, who.userId);
  for (let i = 0; i < games; i++) {
    who.games.push(++nextAccount);
    await link(t, who, nextAccount);
  }
  return who;
}
function edge(t, sender, other, status = 'accepted') {
  t.db.prepare(`INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at,accepted_at,declined_at,retry_after)
    VALUES (?,?,?,?,5,5,?,?,?)`).run(...[sender.userId, other.userId].sort(), status, sender.userId, status === 'accepted' ? 5 : null,
    ...(status === 'declined' ? [5, live() + DAY] : [null, null]));
}
const suspend = (t, who) => t.db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(who.userId);
function battle(t, account, fields = {}) {
  const r = { tank_id: TANKS[0], battles: 1, wins: 1, damage: 1000, spotted: 1, frags: 1, def: 0, survived: 1, xp: 500,
    ts: live() - 60, detected_at: live(), source: 'api', status: 'final', ...fields, account_id: account };
  r.losses ??= r.battles - r.wins;
  const keys = Object.keys(r);
  t.db.prepare(`INSERT INTO records(${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...Object.values(r));
  t.db.prepare('UPDATE players SET rec_records = rec_records + 1 WHERE account_id = ?').run(account);
}
const card = (who, relation) => ({ public_id: who.publicId, name: who.name, initials: who.name.slice(0, 2).toUpperCase(), avatar: { kind: 'initials', id: null }, relation });
// The rating carries four of the values of the page.
const inRating = (windows) => windows && Object.fromEntries(Object.entries(windows).map(([w, { battles, wn8, winrate, damage }]) => [w, { battles, wn8, winrate, damage }]));
const names = (r) => r.json.rows.map((row) => row.person.name).sort();
const sorted = (people) => assert.deepEqual(people.map((p) => p.public_id), people.map((p) => p.public_id).sort(), 'the order tells nothing');
const rowOf = (r, who) => r.json.rows.find((row) => row.person.public_id === who.publicId);

// Alice and Bob are friends. Bob has two accounts with battles, a bio and a friend, Carol, who
// shows the own list as well. Everything of Bob is open.
async function world(t = null) {
  t ??= await setup();
  const alice = await person(t, 'Alice', { games: 1 });
  const bob = await person(t, 'Bob', { games: 2, bio: 'Synthetic bio' });
  const carol = await person(t, 'Carol');
  edge(t, alice, bob);
  edge(t, carol, bob);
  battle(t, alice.games[0], { damage: 500 });
  battle(t, bob.games[0], { damage: 2000 });
  battle(t, bob.games[1], { damage: 9000 });
  await open(t, bob, ...FRIEND_CATEGORIES);
  await open(t, carol, 'friends');
  return { t, alice, bob, carol };
}
const everything = (r) => {
  assert.equal(r.status, 200);
  assert.deepEqual([r.json.stats.b100.damage, r.json.bio, r.json.games.length, r.json.friends.length], [2000, 'Synthetic bio', 2, 1]);
};

test('the numbers equal the owner\'s own statistics of the main account, in both routes and for both people', async () => {
  const { t, alice, bob } = await world();
  let x = 7;
  const pick = (n) => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor((x / 2147483648) * n); };
  for (const who of [alice, bob]) for (let k = 0; k < 160; k++) {
    const battles = pick(5) ? 1 : 3;
    battle(t, who.games[0], { ts: live() - pick(35 * DAY), tank_id: TANKS[pick(8)], battles, wins: pick(battles + 1), damage: pick(3000) * battles,
      spotted: pick(5), frags: pick(4), def: pick(90), survived: pick(battles + 1), xp: pick(1500) * battles });
  }
  const both = await rating(t, alice);
  const one = await page(t, alice, bob);
  const to = dayOf(both.json.as_of) + DAY;
  for (const [who, shown] of [[bob, [rowOf(both, bob).windows, one.json.stats]], [alice, [rowOf(both, alice).windows, one.json.me]]]) {
    const wanted = {};
    for (const [w, query] of [['d7', `from=${to - 7 * DAY}&to=${to}`], ['d30', `from=${to - 30 * DAY}&to=${to}`], ['b100', 'n=100']]) {
      const own = summarize((await (await raw(t, who, `/api/me/stats?game=${who.games[0]}&${query}`)).json()).tanks, expected.data);
      const per = (c, k = 1) => (k * own[c]) / own.battles;
      wanted[w] = { battles: own.battles, wn8: own.wn8, winrate: per('wins', 100), damage: per('damage'), frags: per('frags'), spotted: per('spotted'), survived: per('survived', 100), xp: per('xp') };
    }
    assert.ok(wanted.d7.battles > 0 && wanted.d7.battles < wanted.d30.battles && wanted.b100.battles === 100);
    for (const windows of shown) {
      assert.deepEqual(Object.keys(windows), ['d7', 'd30', 'b100']);
      for (const w of Object.keys(wanted)) {
        const shape = Object.keys(windows === shown[0] ? inRating(wanted)[w] : wanted[w]);
        assert.deepEqual(Object.keys(windows[w]), shape);
        for (const key of shape) { const value = wanted[w][key]; assert.ok(Math.abs(windows[w][key] - value) <= 1e-6 * Math.max(1, value), `${who.name} ${w} ${key}`); }
      }
    }
  }
});

test('the shape of both answers, and no account number, second name or inner id in them', async () => {
  const { t, alice, bob, carol } = await world();
  const both = await rating(t, alice);
  assert.deepEqual(Object.keys(both.json), ['as_of', 'updating', 'shared', 'rows']);
  assert.ok(Math.abs(both.json.as_of - live()) <= 5);
  assert.deepEqual([both.json.updating, both.json.shared], [false, false]);
  assert.deepEqual(both.json.rows.map(({ person: p, you }) => [p, you]), [[card(alice, 'self'), true], [card(bob, 'friend'), false]]);
  const one = await page(t, alice, bob);
  const { stats, me, ...rest } = one.json;
  assert.deepEqual(rest, { person: card(bob, 'friend'), since: 5, updating: false, bio: 'Synthetic bio',
    games: [{ name: nickOf(bob.games[0]), region: 'eu', primary: true }, { name: nickOf(bob.games[1]), region: 'eu', primary: false }],
    friends: [card(carol, 'none')] });
  assert.deepEqual([stats, me].map(inRating), [rowOf(both, bob).windows, rowOf(both, alice).windows]);
  assert.deepEqual(Object.keys(stats.d7), ['battles', 'wn8', 'winrate', 'damage', 'frags', 'spotted', 'survived', 'xp']);
  await open(t, alice, 'stats');
  assert.equal((await rating(t, alice)).json.shared, true);
  await close(t, bob, 'games');
  for (const { bytes } of [await rating(t, alice), await page(t, alice, bob)]) {
    for (const secret of [...alice.games, ...bob.games, 'Nick', alice.userId, bob.userId, carol.userId]) assert.ok(!steady(bytes).includes(secret), String(secret));
  }
});

// The battles have routes of their own: tests/friend-history.test.mjs.
test('each category opens its own field and nothing else, the battles and badges none', async () => {
  const { t, alice, bob } = await world();
  const field = { stats: 'stats', friends: 'friends', profile: 'bio', games: 'games' };
  assert.deepEqual(FRIEND_CATEGORIES.filter((c) => !field[c]), ['battles', 'achievements']);
  for (let mask = 0; mask < 64; mask++) {
    if (mask === 32) t.env.DB = { ...t.env.DB }; // an isolate that starts anew: one person may read 120 times a minute
    const levels = Object.fromEntries(FRIEND_CATEGORIES.map((c, i) => [c, mask & (1 << i) ? 'friends' : 'private']));
    // Direct, because one person may change the levels 30 times in a quarter of an hour.
    for (const [c, level] of Object.entries(levels)) t.db.prepare('UPDATE user_privacy SET level = ? WHERE user_id = ? AND category = ?').run(level, bob.userId, c);
    const { json } = await page(t, alice, bob);
    for (const [c, level] of Object.entries(levels)) if (field[c]) assert.equal(json[field[c]] !== null, level === 'friends', `${mask} ${c}`);
    assert.deepEqual(Object.keys(json), ['person', 'since', 'updating', 'bio', 'games', 'stats', 'friends', 'me']);
    assert.deepEqual(json.person, card(bob, 'friend'));
    assert.deepEqual(names(await rating(t, alice)), levels.stats === 'friends' ? ['Alice', 'Bob'] : ['Alice']);
  }
  // Any other level, also one the table accepts, opens nothing; nor does a missing row.
  t.db.prepare("UPDATE user_privacy SET level = 'public' WHERE user_id = ?").run(bob.userId);
  const closed = (await page(t, alice, bob)).json;
  assert.deepEqual(Object.values(field).map((f) => closed[f]), [null, null, null, null]);
  assert.deepEqual(names(await rating(t, alice)), ['Alice']);
  t.db.prepare('DELETE FROM user_privacy WHERE user_id = ?').run(bob.userId);
  assert.deepEqual((await page(t, alice, bob)).json, closed);
});

test('only friends: everybody else gets the same 404 to the byte and no row in the rating', async () => {
  const { t, alice, bob } = await world();
  const all = FRIEND_CATEGORIES;
  const others = {};
  for (const name of ['stranger', 'asked', 'asking', 'declined', 'blocked', 'blocker', 'suspended', 'far']) {
    others[name] = await person(t, name, { games: 1, bio: 'Hidden' });
    battle(t, others[name].games[0]);
    await open(t, others[name], ...all);
  }
  edge(t, alice, others.asked, 'pending');
  edge(t, others.asking, alice, 'pending');
  edge(t, alice, others.declined, 'declined');
  edge(t, others.far, bob); // a friend of a friend
  for (const name of ['blocked', 'blocker', 'suspended']) edge(t, alice, others[name]);
  await change(t, alice, 'PUT', '/api/me/blocks/' + others.blocked.publicId, {});
  await change(t, others.blocker, 'PUT', '/api/me/blocks/' + alice.publicId, {});
  suspend(t, others.suspended);
  const first = await page(t, alice, UNKNOWN);
  assert.deepEqual([first.status, first.json], [404, { error: 'not_found' }]);
  for (const id of [...Object.values(others).map((o) => o.publicId), alice.publicId, bob.publicId.toUpperCase(), bob.userId, 'x', '%27', bob.publicId + '0']) {
    assert.deepEqual(await page(t, alice, id), first, id);
  }
  assert.deepEqual(names(await rating(t, alice)), ['Alice', 'Bob']);
  assert.deepEqual((await page(t, alice, bob)).json.friends.map((p) => p.name).sort(), ['Carol', 'far']);
  // The other side: Bob's friendship with Alice shows Bob nothing that Alice did not open.
  const reverse = (await page(t, bob, alice)).json;
  assert.deepEqual([reverse.stats, reverse.bio, reverse.games, reverse.friends], [null, null, null, null]);
  assert.deepEqual(names(await rating(t, bob)), ['Bob', 'far']);
  // Nobody without a session, and nothing by a link on another site.
  for (const path of ['ratings/friends', 'social/friends/' + bob.publicId, 'social/friends/' + UNKNOWN]) {
    assert.deepEqual([(await read(t, null, path)).status, (await read(t, null, path)).json], [401, { error: 'login_required' }]);
    for (const site of ['cross-site', 'same-site']) assert.equal((await read(t, alice, path, { headers: { 'Sec-Fetch-Site': site } })).status, 403);
  }
  for (const method of ['POST', 'PUT', 'DELETE']) for (const path of ['ratings/friends', 'social/friends/' + bob.publicId]) {
    assert.ok([404, 405].includes((await raw(t, alice, '/api/me/' + path, { method, body: {} })).status), method + path);
  }
});

// Every way to take a right back, against pages that were read a moment before.
const unlink = (t, who, account) => change(t, who, 'POST', '/api/auth/games/unlink', { region: 'eu', account_id: account });
const gone = { page: (r) => assert.deepEqual([r.status, r.json], [404, { error: 'not_found' }]), rows: ['Alice'] };
const without = (field, rows = ['Alice', 'Bob']) => ({ rows, page(r) {
  assert.equal(r.status, 200);
  for (const f of ['stats', 'bio', 'games', 'friends']) assert.equal(r.json[f] === null, f === field, f);
} });
const TAKEN_BACK = {
  'statistics closed': [({ t, bob }) => close(t, bob, 'stats'), without('stats', ['Alice'])],
  'bio closed': [({ t, bob }) => close(t, bob, 'profile'), without('bio')],
  'games closed': [({ t, bob }) => close(t, bob, 'games'), without('games')],
  'list closed': [({ t, bob }) => close(t, bob, 'friends'), without('friends')],
  'Carol closed the own list': [({ t, carol }) => close(t, carol, 'friends'), without('friends')],
  'Bob ends the friendship': [({ t, alice, bob }) => change(t, bob, 'DELETE', '/api/me/friends/' + alice.publicId, undefined, 204), gone],
  'Alice ends the friendship': [({ t, alice, bob }) => change(t, alice, 'DELETE', '/api/me/friends/' + bob.publicId, undefined, 204), gone],
  'Bob blocks': [({ t, alice, bob }) => change(t, bob, 'PUT', '/api/me/blocks/' + alice.publicId, {}), gone],
  'Alice blocks': [({ t, alice, bob }) => change(t, alice, 'PUT', '/api/me/blocks/' + bob.publicId, {}), gone],
  'Bob is deactivated': [({ t, bob }) => suspend(t, bob), gone],
};
test('a right that is taken back shows nothing from the next request on', async () => {
  for (const [name, [take, { page: check, rows }]] of Object.entries(TAKEN_BACK)) {
    const w = await world();
    const { t, alice, bob } = w;
    everything(await page(t, alice, bob));
    assert.deepEqual(names(await rating(t, alice)), ['Alice', 'Bob']);
    await take(w);
    for (let again = 0; again < 2; again++) {
      check(await page(t, alice, bob));
      assert.deepEqual(names(await rating(t, alice)), rows, name);
    }
  }
});

test('unlinking, another owner and another main account change whose numbers are shown', async () => {
  const { t, alice, bob, carol } = await world();
  const shown = async (who = bob) => {
    const one = (await page(t, alice, who)).json;
    const row = rowOf(await rating(t, alice), who);
    assert.deepEqual(row?.windows ?? null, inRating(one.stats));
    return [one.stats?.b100.damage ?? null, one.games?.map((g) => g.name + (g.primary ? '*' : '')) ?? null];
  };
  const [first, second] = bob.games;
  assert.deepEqual(await shown(), [2000, [nickOf(first) + '*', nickOf(second)]]);
  await change(t, bob, 'POST', '/api/auth/games/primary', { region: 'eu', account_id: second });
  assert.deepEqual(await shown(), [9000, [nickOf(second) + '*', nickOf(first)]]);
  await unlink(t, bob, second);
  assert.deepEqual(await shown(), [2000, [nickOf(first) + '*']]);
  await unlink(t, bob, first);
  assert.deepEqual(await shown(), [null, null]);
  assert.deepEqual(names(await rating(t, alice)), ['Alice']);

  // Carol links Bob's account: nobody sees Bob's battles, neither under Carol's name nor under Bob's.
  edge(t, alice, carol);
  await open(t, carol, 'stats', 'games');
  await link(t, carol, first);
  assert.deepEqual(await shown(carol), [null, [nickOf(first) + '*']]);
  battle(t, first, { damage: 300 });
  assert.deepEqual(await shown(carol), [300, [nickOf(first) + '*']]);
  assert.deepEqual(await shown(), [null, null]);
  // Back to Bob, whose own old battles count again and Carol's do not.
  await unlink(t, carol, first);
  await link(t, bob, first);
  assert.deepEqual(await shown(), [2000, [nickOf(first) + '*']]);
  assert.deepEqual(await shown(carol), [null, null]);
});

test('closed and empty look the same', async () => {
  const t = await setup();
  const alice = await person(t, 'Alice', { games: 1 });
  const bob = await person(t, 'Bob');
  edge(t, alice, bob);
  const seen = async () => { const [a, b] = [await page(t, alice, bob), await rating(t, alice)]; return [a.bytes, a.headers, JSON.stringify({ ...b.json, as_of: 0 })]; };
  const closed = await seen();
  assert.deepEqual(JSON.parse(closed[0]), { person: card(bob, 'friend'), since: 5, updating: false, bio: null, games: null, stats: null, friends: null, me: null });
  await open(t, bob, ...FRIEND_CATEGORIES);
  assert.deepEqual(await seen(), closed, 'open, but no bio, no game and nobody in the list');
  await close(t, bob, 'games');
  await link(t, bob, 7999);
  t.db.prepare("UPDATE user_profiles SET display_name = 'Bob' WHERE user_id = ?").run(bob.userId);
  assert.deepEqual(await seen(), closed, 'a main account without battles');
  await close(t, bob, 'stats');
  assert.deepEqual(await seen(), closed);
  // A window without battles, beside one that has some, is not the same as nothing.
  await open(t, bob, 'stats');
  battle(t, 7999, { ts: live() - 20 * DAY, damage: 800 });
  const none = { battles: 0, wn8: null, winrate: null, damage: null, frags: null, spotted: null, survived: null, xp: null };
  const { stats } = (await page(t, alice, bob)).json;
  assert.deepEqual(stats.d7, none);
  assert.deepEqual([stats.d30.battles, stats.d30.damage, stats.d30.winrate, stats.b100.survived], [1, 800, 100, 100]);
});

test('the list of a friend: who shows the own list, is not hidden and has no block with the viewer', async () => {
  const { t, alice, bob, carol } = await world();
  const list = async () => ((await page(t, alice, bob)).json.friends ?? []).map((p) => p.name).sort();
  const people = {};
  for (const name of ['Closed', 'Hidden', 'Nobody', 'Mine', 'Theirs', 'Inactive', 'Plain']) {
    people[name] = await person(t, name);
    if (name !== 'Closed') await open(t, people[name], 'friends');
    edge(t, people[name], bob);
  }
  // A request in both orders of the pair: the ids are random and each half of the edges is its own.
  for (const before of [true, false]) {
    let asking;
    let tries = 0;
    do asking = await person(t, `Asking-${before}-${tries++}`); while (asking.userId < bob.userId !== before);
    await open(t, asking, 'friends');
    edge(t, asking, bob, 'pending');
  }
  const settings = (who, body) => change(t, who, 'PATCH', '/api/me/social/settings', body);
  await settings(people.Hidden, { discoverability: 'hidden' });
  await settings(people.Nobody, { request_policy: 'nobody' });
  await change(t, alice, 'PUT', '/api/me/blocks/' + people.Mine.publicId, {});
  await change(t, people.Theirs, 'PUT', '/api/me/blocks/' + alice.publicId, {});
  suspend(t, people.Inactive);
  // Alice shows the own list, too, and is not in the one Alice reads.
  await open(t, alice, 'friends');
  assert.deepEqual(await list(), ['Carol', 'Nobody', 'Plain']);
  const { friends } = (await page(t, alice, bob)).json;
  assert.deepEqual(friends.find((p) => p.name === 'Nobody'), card(people.Nobody, 'none'), 'the policy cannot be seen');
  sorted(friends);
  // Another friend of Bob still sees the people who only have a block with Alice.
  const dave = await person(t, 'Dave');
  edge(t, dave, bob);
  const six = (await page(t, dave, bob)).json.friends;
  assert.deepEqual(six.map((p) => p.name).sort(), ['Alice', 'Carol', 'Mine', 'Nobody', 'Plain', 'Theirs']);
  sorted(six);
  // Each condition also works for somebody who was in the list a moment ago, and back.
  await close(t, people.Plain, 'friends');
  assert.deepEqual(await list(), ['Carol', 'Nobody']);
  await settings(people.Nobody, { discoverability: 'hidden' });
  assert.deepEqual(await list(), ['Carol']);
  await change(t, carol, 'PUT', '/api/me/blocks/' + alice.publicId, {});
  assert.equal((await page(t, alice, bob)).json.friends, null);
  await change(t, carol, 'DELETE', '/api/me/blocks/' + alice.publicId, undefined, 204);
  await change(t, alice, 'PUT', '/api/me/blocks/' + carol.publicId, {});
  await open(t, people.Closed, 'friends');
  assert.deepEqual(await list(), ['Closed']);
  // Bob's own list being closed wins over everything.
  await close(t, bob, 'friends');
  assert.deepEqual(await list(), []);
});

test('every relation of the viewer to people in the list, with the request that follows from it', async () => {
  const { t, alice, bob, carol } = await world();
  const people = { none: carol };
  for (const name of ['friend', 'outgoing', 'incoming', 'declined']) {
    people[name] = await person(t, name);
    await open(t, people[name], 'friends');
    edge(t, people[name], bob);
  }
  edge(t, alice, people.friend);
  edge(t, alice, people.outgoing, 'pending');
  edge(t, people.incoming, alice, 'pending');
  edge(t, alice, people.declined, 'declined');
  const relations = async () => Object.fromEntries((await page(t, alice, bob)).json.friends.map((p) => [p.name, p.relation]));
  assert.deepEqual(await relations(), { Carol: 'none', friend: 'friend', outgoing: 'outgoing', incoming: 'incoming', declined: 'none' });
  await change(t, alice, 'POST', '/api/me/friend-requests', { to: carol.publicId }, 201);
  await change(t, alice, 'POST', `/api/me/friend-requests/${people.incoming.publicId}/accept`, {});
  await change(t, alice, 'DELETE', '/api/me/friend-requests/' + people.outgoing.publicId);
  assert.deepEqual(await relations(), { Carol: 'outgoing', friend: 'friend', outgoing: 'none', incoming: 'friend', declined: 'none' });
});

test('friendship and open categories change no answer of the older routes', async () => {
  const t = await setup();
  const alice = await person(t, 'Alice', { games: 1 });
  const bob = await person(t, 'Bob', { games: 1, bio: 'Synthetic bio' });
  const game = bob.games[0];
  const arena = '12345';
  battle(t, game, { source: 'mod', arena_unique_id: arena, ts: live() + 60 });
  t.db.prepare('INSERT INTO mod_battles(arena_unique_id,account_id,ts,received_at,summary,detail) VALUES (?,?,?,?,?,?)')
    .run(arena, game, live() + 60, live(), '{}', Uint8Array.from([1, 2, 3]));
  const paths = ['/api/players', `/api/aggregate?account_id=${game}&n=100`, `/api/aggregate?account_id=${game}&from=0`, `/api/records?account_id=${game}`,
    `/api/battle?arena=${arena}&account_id=${game}`, `/api/me/battles/${arena}?game=${game}`, `/api/me/battles?game=${game}`, `/api/me/battles/tanks?game=${game}`,
    `/api/me/stats?game=${game}`, `/api/me/lifetime?game=${game}`];
  const answers = (who) => Promise.all(paths.map(async (path) => { const res = await raw(t, who, path); return [path, res.status, await res.text()]; }));
  assert.equal((await answers(bob)).find(([path]) => path.startsWith('/api/me/battles/' + arena))[1], 200, 'the owner reads the details');
  const before = [await answers(alice), await answers(null)];
  assert.ok(!JSON.stringify(before).includes(nickOf(game)));
  edge(t, alice, bob);
  await open(t, bob, ...FRIEND_CATEGORIES);
  assert.ok((await page(t, alice, bob)).json.stats);
  assert.equal((await rating(t, alice)).json.rows.length, 2);
  assert.deepEqual([await answers(alice), await answers(null)], before);
});

test('people without a main account, without battles and with a row that was never computed', async () => {
  const { t, alice, bob, carol } = await world();
  edge(t, alice, carol);
  await open(t, carol, 'stats');
  const lonely = await person(t, 'Lonely');
  const empty = await rating(t, lonely);
  assert.deepEqual([empty.json.rows, empty.json.updating], [[{ person: card(lonely, 'self'), you: true, windows: null }], false]);
  // Carol has no account and is absent; the same with an account that has no battles yet.
  assert.deepEqual(names(await rating(t, alice)), ['Alice', 'Bob']);
  carol.games = [7900];
  await link(t, carol, 7900);
  const { json } = await rating(t, alice);
  assert.deepEqual([json.rows.length, json.updating], [2, false]);
  assert.equal(t.db.prepare('SELECT stale FROM game_ratings WHERE account_id = 7900').get().stale, 0);

  // No place in the budget and a friend who was never computed: a row without numbers.
  t.db.prepare('DELETE FROM game_ratings WHERE account_id = ?').run(bob.games[0]);
  t.db.prepare('UPDATE players SET rec_records = 5000 WHERE account_id = ?').run(bob.games[0]);
  const c = await counter(t.env, 'reads_open:user', alice.userId);
  t.db.prepare('INSERT OR REPLACE INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start + 3600, c.max);
  const waiting = await rating(t, alice);
  assert.deepEqual([waiting.json.updating, rowOf(waiting, bob).windows], [true, null]);
  const one = await page(t, alice, bob);
  assert.deepEqual([one.status, one.json.updating, one.json.stats, inRating(one.json.me)], [200, true, null, rowOf(waiting, alice).windows]);
  t.db.prepare('DELETE FROM auth_limits').run();
  everything(await page(t, alice, bob));
});

test('without a place in the read budget the old numbers stay, with the budget of the day used up the door is shut', async () => {
  const { t, alice, bob } = await world();
  const before = await rating(t, alice);
  battle(t, bob.games[0], { damage: 4000 });
  t.db.prepare('UPDATE players SET rec_records = 5000 WHERE account_id = ?').run(bob.games[0]);
  const fill = async (name, later) => {
    const c = await counter(t.env, name, alice.userId);
    t.db.prepare('DELETE FROM auth_limits').run();
    t.db.prepare('INSERT INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start + later, c.max);
  };
  await fill('reads_open:user', 3600);
  const old = await rating(t, alice);
  assert.deepEqual([old.status, old.json.updating, old.json.rows], [200, true, before.json.rows]);
  assert.deepEqual([(await page(t, alice, bob)).json.updating, inRating((await page(t, alice, bob)).json.stats)], [true, rowOf(before, bob).windows]);
  // The answer is about the viewer's budget and the open rows only: a closed friend changes nothing in it.
  await close(t, bob, 'stats');
  assert.deepEqual([(await rating(t, alice)).json.updating, (await page(t, alice, bob)).json.updating], [false, false]);
  await open(t, bob, 'stats');
  // Rights are checked all the same, also after the wait for a place.
  await fill('reads_open:user', 3600);
  const { DB } = t.env;
  let taken = false;
  t.env.DB = { ...DB, batch: async (list) => {
    if (!taken && list.some((s) => /reads_open|INSERT INTO auth_limits/.test(s.sql))) { taken = true; t.db.prepare("UPDATE user_privacy SET level = 'private' WHERE user_id = ?").run(bob.userId); }
    return DB.batch(list);
  } };
  assert.deepEqual(names(await rating(t, alice)), ['Alice']);
  assert.equal(taken, true);
  t.env.DB = DB;
  // The isolate learns of the used-up budget from the first request that asks for a place.
  await fill('reads:user', 0);
  battle(t, alice.games[0], { damage: 1 });
  const last = await rating(t, alice);
  assert.deepEqual([last.status, last.json.updating, last.json.rows], [200, true, [rowOf(before, alice)]]);
  for (const path of ['ratings/friends', 'social/friends/' + bob.publicId, 'social/friends/' + UNKNOWN]) {
    const r = await read(t, alice, path);
    assert.deepEqual([r.status, r.json], [429, { error: 'rate_limited' }], path);
  }
  assert.equal((await rating(t, bob)).status, 200, 'another person is not affected');
});

test('the friend page says when the own row is out of date, and hides no failure of the database', async () => {
  const { t, alice, bob } = await world();
  await page(t, alice, bob);
  battle(t, alice.games[0], { damage: 4000 });
  t.db.prepare('UPDATE players SET rec_records = 5000 WHERE account_id = ?').run(alice.games[0]);
  const c = await counter(t.env, 'reads_open:user', alice.userId);
  t.db.prepare('INSERT OR REPLACE INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start + 3600, c.max);
  const old = await page(t, alice, bob);
  assert.deepEqual([old.status, old.json.updating, old.json.me.b100.damage, old.json.stats.b100.damage], [200, true, 500, 2000]);
  t.db.prepare('DELETE FROM auth_limits').run();
  const { DB } = t.env;
  t.env.DB = { ...DB, batch: async (list) => {
    if (/INSERT INTO game_ratings/.test(list[0].sql)) throw new Error('D1_ERROR');
    return DB.batch(list);
  } };
  for (const path of ['ratings/friends', 'social/friends/' + bob.publicId]) {
    const status = await raw(t, alice, '/api/me/' + path).then((r) => r.status, () => 500);
    assert.ok(status >= 500, `${path}: ${status}`);
  }
  t.env.DB = DB;
  assert.equal((await page(t, alice, bob)).json.updating, false);
});

test('the page computes nothing for a friend whose statistics are closed, nor for people who are no friends', async () => {
  const { t, alice, bob, carol } = await world();
  edge(t, alice, carol, 'pending');
  await rating(t, alice);
  await link(t, carol, 7901);
  battle(t, 7901);
  battle(t, bob.games[0], { damage: 4000 });
  await close(t, bob, 'stats');
  const before = JSON.stringify(t.db.prepare('SELECT * FROM game_ratings ORDER BY account_id').all());
  const closed = await page(t, alice, bob);
  assert.deepEqual([closed.status, closed.json.stats, closed.json.updating], [200, null, false]);
  assert.equal((await page(t, alice, carol)).status, 404);
  assert.equal(JSON.stringify(t.db.prepare('SELECT * FROM game_ratings ORDER BY account_id').all()), before);
  await open(t, bob, 'stats');
  assert.equal((await page(t, alice, bob)).json.stats.b100.damage, 3000);
});

test('one person may read 120 times a minute, over both routes', async (ctx) => {
  const time = Math.floor(Date.now() / 1000);
  ctx.mock.method(Date, 'now', () => time * 1000);
  const { t, alice, bob } = await world();
  const statuses = [];
  for (let i = 0; i < 61; i++) statuses.push((await rating(t, alice)).status, (await page(t, alice, bob)).status);
  assert.deepEqual([statuses.filter((s) => s === 200).length, statuses.at(-1)], [120, 429]);
});

// Which rows are computed when there are more than one request can take.
test('the own row is refreshed first, then those counted longest ago; the rest waits with its old numbers', async () => {
  const t = await setup();
  const alice = await person(t, 'Alice', { games: 1 });
  const friends = [];
  for (let i = 0; i < 2 * MAX_GAMES - 2; i++) {
    const f = await person(t, 'F' + i, { games: 1 });
    edge(t, alice, f);
    await open(t, f, 'stats');
    battle(t, f.games[0], { damage: 1000 + i, ts: live() - 5000 + i });
    friends.push(f);
  }
  battle(t, alice.games[0]);
  const fresh = () => t.db.prepare('SELECT account_id a FROM game_ratings WHERE stale = 0').all().map((r) => r.a);
  const first = await rating(t, alice);
  assert.deepEqual([first.json.rows.length, first.json.updating], [2 * MAX_GAMES - 1, true]);
  assert.equal(first.json.rows.filter((r) => r.windows === null).length, MAX_GAMES - 1);
  assert.ok(rowOf(first, alice).windows && first.json.rows[0].you);
  sorted(first.json.rows.slice(1).map((r) => r.person));
  assert.equal(fresh().length, MAX_GAMES);
  const second = await rating(t, alice);
  assert.deepEqual([second.json.updating, second.json.rows.every((r) => r.windows)], [false, true]);

  // All out of date. Yesterday's rows go before today's, then the one with the older last battle.
  const numbers = JSON.stringify(second.json.rows);
  t.db.prepare('UPDATE game_ratings SET stale = 1').run();
  t.db.prepare('UPDATE game_ratings SET day = day - ? WHERE account_id IN (?, ?)').run(DAY, friends.at(-1).games[0], friends.at(-2).games[0]);
  const third = await rating(t, alice);
  assert.equal(third.json.updating, true);
  assert.equal(JSON.stringify(third.json.rows), numbers, 'the old numbers stay');
  assert.deepEqual(fresh().sort(), [alice, friends.at(-1), friends.at(-2), ...friends.slice(0, MAX_GAMES - 3)].map((f) => f.games[0]).sort());
  await rating(t, alice);
  assert.equal(fresh().length, 2 * MAX_GAMES - 1);

  // Rows that the viewer may not see are not computed, however old they are, and nothing tells of them.
  t.db.prepare('UPDATE game_ratings SET stale = 1').run();
  for (const f of friends) await close(t, f, 'stats');
  const alone = await rating(t, alice);
  assert.deepEqual([alone.json.rows.length, alone.json.updating, fresh()], [1, false, alice.games]);
  // The friend page computes the two people on it and nobody else.
  await open(t, friends[3], 'stats');
  await open(t, friends[4], 'stats');
  t.db.prepare('UPDATE game_ratings SET stale = 1').run();
  assert.equal((await page(t, alice, friends[3])).json.updating, false);
  assert.deepEqual(fresh().sort(), [alice.games[0], friends[3].games[0]].sort());
  // Neither does a page that is refused compute anything.
  t.db.prepare('UPDATE game_ratings SET stale = 1').run();
  assert.equal((await page(t, alice, UNKNOWN)).status, 404);
  assert.deepEqual(fresh(), []);
});

// Conditions that a trigger or the session check makes true already. The statement holds without them.
test('the conditions stand in the statement itself, not only in triggers and earlier checks', async () => {
  for (const direction of [0, 1]) {
    const { t, alice, bob, carol } = await world();
    t.db.exec('DROP TRIGGER block_cleanup');
    const block = (a, b) => t.db.prepare('INSERT INTO user_blocks VALUES (?,?,1)').run(...(direction ? [a, b] : [b, a]).map((p) => p.userId));
    block(alice, carol);
    assert.equal((await page(t, alice, bob)).json.friends, null);
    block(alice, bob);
    gone.page(await page(t, alice, bob));
    assert.deepEqual(names(await rating(t, alice)), ['Alice']);
    assert.equal(t.db.prepare("SELECT count(*) n FROM friendships WHERE status = 'accepted'").get().n, 2);
  }
  // The viewer is suspended after the session was checked.
  for (const ask of [rating, page]) {
    const { t, alice, bob } = await world();
    const { DB } = t.env;
    const results = [];
    t.env.DB = { ...DB, batch: async (list) => { suspend(t, alice); results.push(await DB.batch(list)); return results.at(-1); } };
    const r = await ask(t, alice, bob);
    assert.equal(r.status, ask === rating ? 401 : 404);
    assert.equal(results.length, 1);
    assert.ok(results[0].every(({ results: found }) => found.length === 0), 'the database gives nothing out either');
  }
  // Sums of an earlier link that nothing removed do not attach to the next owner.
  const { t, alice, bob, carol } = await world();
  await rating(t, alice);
  edge(t, alice, carol);
  await open(t, carol, 'stats');
  const [game] = bob.games;
  t.db.exec('PRAGMA foreign_keys = OFF');
  t.db.prepare('DELETE FROM game_accounts WHERE account_id = ?').run(game);
  await link(t, carol, game);
  assert.equal(t.db.prepare('SELECT b100_damage d FROM game_ratings WHERE account_id = ?').get(game).d, 2000);
  t.db.prepare('UPDATE game_ratings SET stale = 0').run();
  assert.equal((await page(t, alice, carol)).json.stats, null);
  assert.equal(rowOf(await rating(t, alice), carol)?.windows ?? null, null);
});

test('a right taken back during the refresh: the answer is read again after it', async () => {
  const cases = {
    closed: [({ t, bob }) => close(t, bob, 'stats'), 200],
    unfriended: [({ t, alice, bob }) => change(t, bob, 'DELETE', '/api/me/friends/' + alice.publicId, undefined, 204), 404],
    blocked: [({ t, alice, bob }) => change(t, bob, 'PUT', '/api/me/blocks/' + alice.publicId, {}), 404],
  };
  for (const [name, [take, status]] of Object.entries(cases)) for (const ask of [rating, page]) for (const step of ['first', 'second']) {
    const w = await world();
    const { t, alice, bob } = w;
    const { DB } = t.env;
    let done = false;
    // Before the refresh reads the battles, or between that and its write.
    t.env.DB = { ...DB, batch: async (list) => {
      if (!done && /game_ratings/.test(list[0].sql) && (step === 'first' ? /INSERT/ : /UPDATE/).test(list[0].sql)) {
        done = true;
        t.env.DB = DB;
        await take(w);
      }
      return DB.batch(list);
    } };
    const r = await ask(t, alice, bob);
    assert.ok(done, `${name} ${step}`);
    if (ask === rating) assert.deepEqual(names(r), ['Alice'], name);
    else assert.deepEqual([r.status, r.json.stats ?? null], [status, null], name);
    assert.ok(!steady(r.bytes).includes('2000'), name);
  }
});

test('no statement of the two routes reads a whole table', async () => {
  const { t, alice, bob } = await world();
  const { statements, scans } = watchStatements(t);
  everything(await page(t, alice, bob));
  assert.equal((await rating(t, alice)).status, 200);
  assert.ok(statements.size >= 10);
  assert.deepEqual(scans(), []);
});
