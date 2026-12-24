// The battle history of a friend (Phase 07.5) on the real SQL in node:sqlite: what is in it, who sees
// it, with every filter and on every page, before and after every way to take the right back. Parallel
// changes against real D1 are in tests/history-races.mjs, the cost is in tests/history-cost.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';
import { counter } from '../worker/src/auth/guard.js';
import { FRIEND_CATEGORIES } from '../worker/src/access.js';
import { seal } from '../worker/src/auth/history.js';
import { forbiddenKeys, origin, setup, watchStatements } from './harness.mjs';

const DAY = 86400;
const UNKNOWN = '00000000-0000-4000-8000-000000000001';
const KEYS = ['tank_id', 'ts', 'battles', 'wins', 'losses', 'damage', 'spotted', 'frags', 'def', 'survived', 'xp'];
const EMPTY = { items: [], next: null };
const NOT_FOUND = [404, { error: 'not_found' }];
const BAD = [400, { error: 'bad_request' }];
const live = () => Math.floor(Date.now() / 1000);

async function raw(t, who, path, { method = 'GET', body, headers = {} } = {}) {
  const h = { 'CF-Connecting-IP': '203.0.113.7', ...headers };
  if (who) h.Cookie = who.cookie;
  if (method !== 'GET') Object.assign(h, { Origin: origin, 'X-CSRF-Token': who?.csrf ?? '' });
  if (body !== undefined) h['Content-Type'] = 'application/json';
  return worker.fetch(new Request(origin + path, { method, headers: h, body: body && JSON.stringify(body) }), t.env, {});
}
// The history of `other`: `query` is '', '?…' or '/tanks'.
async function read(t, who, other, query = '', options) {
  const res = await raw(t, who, `/api/me/social/friends/${other.publicId ?? other}/battles${query}`, options);
  const bytes = await res.text();
  const json = JSON.parse(bytes);
  for (const [name, value] of [['Cache-Control', 'private, no-store'], ['X-Content-Type-Options', 'nosniff'], ['Referrer-Policy', 'no-referrer'], ['Access-Control-Allow-Origin', null]]) {
    assert.equal(res.headers.get(name), value, name);
  }
  forbiddenKeys(json);
  if (res.status === 200) {
    assert.deepEqual(Object.keys(json), query.startsWith('/tanks') ? ['tanks'] : ['items', 'next']);
    for (const item of json.items ?? []) assert.deepEqual(Object.keys(item), KEYS);
  }
  return { status: res.status, json, bytes, headers: [...res.headers] };
}
const answer = async (...args) => { const r = await read(...args); return [r.status, r.json]; };
// One person may read 120 times a minute; an isolate that starts anew has counted nothing.
const newIsolate = (t) => { t.env.DB = { ...t.env.DB }; };
// Every battle of all pages, one page after another.
async function everyPage(t, who, other, query = '', between = () => {}) {
  const items = [];
  let cursor = '';
  for (let pages = 0; ; pages++) {
    assert.ok(pages < 200, 'the pages never end');
    const { status, json } = await read(t, who, other, `?${query}${cursor}`);
    assert.equal(status, 200);
    items.push(...json.items);
    if (!json.next) return items;
    cursor = '&cursor=' + json.next;
    await between(pages);
  }
}
const change = async (t, who, method, path, body, status = 200) => assert.equal((await raw(t, who, path, { method, body })).status, status, path);
const level = (t, who, value, ...categories) => change(t, who, 'PATCH', '/api/me/privacy', Object.fromEntries(categories.map((c) => [c, value])));
const open = (t, who) => level(t, who, 'friends', 'battles');
const close = (t, who) => level(t, who, 'private', 'battles');

let nextAccount = 57000;
const link = (t, who, account) => t.env.DB.batch(userStore(t.env).linkGame(who.userId, { provider: 'wg', region: 'eu', accountId: account, nickname: 'Nick' + account }));
const unlink = (t, who, account) => change(t, who, 'POST', '/api/auth/games/unlink', { region: 'eu', account_id: account });
const primary = (t, who, account) => change(t, who, 'POST', '/api/auth/games/primary', { region: 'eu', account_id: account });
async function person(t, name, { games = 0 } = {}) {
  const reg = userStore(t.env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name });
  await t.env.DB.batch(reg.statements);
  const who = { name, userId: reg.userId, publicId: reg.publicId, cookie: (await issueSession(t.env, reg.userId)).split(';')[0], games: [] };
  who.csrf = (await (await raw(t, who, '/api/auth/session')).json()).csrf;
  t.db.prepare('UPDATE user_profiles SET display_name = ? WHERE user_id = ?').run(name, who.userId);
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
  const r = { tank_id: 1, battles: 1, wins: 1, damage: 1000, spotted: 1, frags: 2, def: 3, survived: 1, xp: 500,
    ts: live() - 60, detected_at: live(), source: 'api', status: 'final', ...fields, account_id: account };
  r.losses ??= r.battles - r.wins;
  const keys = Object.keys(r);
  t.db.prepare(`INSERT INTO records(${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...Object.values(r));
  t.db.prepare('UPDATE players SET rec_records = rec_records + 1 WHERE account_id = ?').run(account);
}

// Alice and Bob are friends, Bob has opened the history. His main account has 24 battles: 3 tanks,
// wins, losses and draws, four at a time and damage that repeats. The second account has other tanks.
async function world() {
  const t = await setup();
  const alice = await person(t, 'Alice', { games: 1 });
  const bob = await person(t, 'Bob', { games: 2 });
  edge(t, alice, bob);
  const start = live() - 40 * DAY;
  for (let i = 0; i < 24; i++) {
    battle(t, bob.games[0], { tank_id: 10 + (i % 3), ts: start + (i >> 2) * DAY, damage: 100 * (i % 5), xp: i, wins: i % 4 === 1 ? 0 : 1, losses: i % 4 === 1 ? 1 : 0, ...(i % 4 === 2 && { wins: 0, losses: 0 }) });
  }
  for (let i = 0; i < 6; i++) battle(t, bob.games[1], { tank_id: 77, ts: start + i * DAY, damage: 9000 });
  for (let i = 0; i < 6; i++) battle(t, alice.games[0], { tank_id: 88, ts: start + i * DAY });
  await open(t, bob);
  return { t, alice, bob, start };
}
const FILTERS = ['', 'sort=oldest', 'sort=damage', 'tank=10', 'result=win', 'result=loss', 'result=draw', `from=${live() - 39 * DAY}`,
  `to=${live() - 37 * DAY}&sort=oldest`, 'tank=11&result=win&sort=damage'];
// Every request there is: each filter on the first and on the next page, and the list of tanks.
async function requests(t, alice, bob) {
  const list = ['/tanks'];
  for (const f of FILTERS) {
    const { json } = await read(t, alice, bob, `?limit=2&${f}`);
    assert.equal(json.items.length, 2, f);
    assert.ok(json.next, f);
    list.push(`?limit=2&${f}`, `?limit=2&${f}&cursor=${json.next}`);
  }
  return list;
}
const NOTHING = (query) => [200, query.startsWith('/tanks') ? { tanks: [] } : EMPTY];

test('the battles are those of the owner\'s own history and statistics of the main account, in every order and filter', async () => {
  const { t, alice, bob } = await world();
  const [main] = bob.games;
  // What the owner sees and nobody else, and what nobody sees.
  battle(t, main, { source: 'mod', status: 'pending', arena_unique_id: '801', damage: 4444, ts: live() + 5 });
  battle(t, main, { source: 'mod', status: 'unmatched', arena_unique_id: '802', damage: 5555, ts: live() + 5 });
  battle(t, main, { source: 'mod', arena_unique_id: '803', damage: 1234, ts: live() + 5 });
  battle(t, main, { battles: 3, wins: 1, damage: 3210 });
  const own = async (query) => (await (await raw(t, bob, `/api/me/battles?game=${main}&limit=100&${query}`)).json()).items
    .filter((i) => i.verified).map((i) => Object.fromEntries(KEYS.map((k) => [k, i[k]])));
  const all = await own('');
  assert.equal(all.length, 26);
  assert.deepEqual(all.filter((i) => i.damage > 1000).map((i) => i.damage).sort(), [1234, 3210]);
  for (const filter of FILTERS) {
    const wanted = await own(filter);
    assert.ok(wanted.length > 2, filter);
    for (const limit of [1, 4, 100]) assert.deepEqual(await everyPage(t, alice, bob, `limit=${limit}&${filter}`), wanted, `${limit} ${filter}`);
    newIsolate(t);
  }
  // The same battles as in the statistics that Bob may open besides.
  const stats = await (await raw(t, bob, `/api/me/stats?game=${main}&n=5000`)).json();
  assert.equal(all.reduce((n, i) => n + i.damage, 0), stats.tanks.reduce((n, x) => n + x.damage, 0));
  assert.equal(all.reduce((n, i) => n + i.battles, 0), stats.battles);
  assert.deepEqual(await answer(t, alice, bob, '/tanks'), [200, { tanks: [1, 10, 11, 12] }]);
  assert.equal((await read(t, alice, bob)).json.items.length, 25, 'the usual page');
});

test('battles that get the same time or arrive between two pages leave no gap and repeat nothing', async () => {
  for (const [sort, before] of [['recent', true], ['oldest', false], ['damage', true]]) {
    const { t, alice, bob, start } = await world();
    const known = await everyPage(t, alice, bob, `limit=100&sort=${sort}`);
    // New ones at the end that was read already, and one of the time or damage that the page ended with.
    const seen = await everyPage(t, alice, bob, `limit=3&sort=${sort}`, () => battle(t, bob.games[0], {
      tank_id: 99, ts: before ? live() : start - DAY, damage: 9999 }));
    assert.deepEqual(seen.filter((i) => i.tank_id !== 99), known, sort);
    assert.equal(seen.length, known.length, sort);
  }
  const { t, alice, bob } = await world();
  const same = live() - 30;
  for (let i = 0; i < 9; i++) battle(t, bob.games[0], { ts: same, xp: 1000 + i });
  const xp = (await everyPage(t, alice, bob, 'limit=2')).map((i) => i.xp).filter((x) => x >= 1000);
  assert.deepEqual(xp, [1008, 1007, 1006, 1005, 1004, 1003, 1002, 1001, 1000]);
  assert.deepEqual((await everyPage(t, alice, bob, `limit=2&from=${same}&to=${same + 1}`)).length, 9, 'the second itself, not the one after');
});

test('nothing in an answer names the account, the battle, its source or that details exist', async () => {
  const { t, alice, bob } = await world();
  const [main] = bob.games;
  const plain = await read(t, alice, bob, '?limit=1');
  // The same battle once from BattleSync with stored details and once from the API without them.
  const arena = '1234567890123';
  battle(t, main, { ts: live() + 60, source: 'mod', arena_unique_id: arena, damage: 1500 });
  t.db.prepare('INSERT INTO mod_battles(arena_unique_id,account_id,ts,received_at,summary,detail) VALUES (?,?,?,?,?,?)')
    .run(arena, main, live() + 60, live(), '{}', Uint8Array.from([1, 2, 3]));
  const [mod] = (await read(t, alice, bob, '?limit=1')).json.items;
  battle(t, main, { ts: live() + 61, damage: 1500 });
  const [api] = (await read(t, alice, bob, '?limit=1')).json.items;
  assert.deepEqual({ ...mod, ts: 0 }, { ...api, ts: 0 });
  for (const { bytes, json } of [plain, await read(t, alice, bob, '?limit=100'), await read(t, alice, bob, '/tanks')]) {
    const text = json.next ? bytes.replace(json.next, '') : bytes;
    // Whole values: a time may have the digits of an account in it.
    const values = text.match(/\d+/g).map(Number);
    for (const account of bob.games) assert.ok(!values.includes(account), String(account));
    for (const secret of ['Nick', arena, bob.userId, alice.userId, bob.publicId, 'mod', 'api', 'arena', 'detail', 'epoch']) assert.ok(!text.includes(secret), String(secret));
  }
  // The details stay the owner's.
  assert.equal((await raw(t, bob, `/api/me/battles/${arena}?game=${main}`)).status, 200);
  for (const path of [`/api/me/battles/${arena}?game=${main}`, `/api/me/battles?game=${main}`, `/api/me/battles/tanks?game=${main}`,
    `/api/me/social/friends/${bob.publicId}/battles/${arena}`]) assert.equal((await raw(t, alice, path)).status, 404, path);
});

test('the cursor is opaque, has one length, and works for this viewer, friend, account and filter only', async () => {
  const { t, alice, bob } = await world();
  const carol = await person(t, 'Carol', { games: 1 });
  for (const who of [alice, bob]) edge(t, who, carol);
  for (let i = 0; i < 6; i++) battle(t, carol.games[0], { ts: live() - i });
  await open(t, carol);
  const next = async (who, other, query) => (await read(t, who, other, query)).json.next;
  const cursor = await next(alice, bob, '?limit=2');
  const theirs = await next(alice, carol, '?limit=2');
  const longest = `?limit=2&tank=10&from=1000000000&to=${2 ** 31}&sort=damage`;
  const lengths = [cursor, theirs, await next(alice, bob, '?limit=5&result=draw&sort=oldest'), await next(alice, bob, longest)].map((c) => c.length);
  assert.deepEqual(new Set(lengths).size, 1);
  assert.ok(lengths[0] <= 512, 'the server takes it back');
  assert.equal((await read(t, alice, bob, `${longest}&cursor=${await next(alice, bob, longest)}`)).status, 200);
  assert.notEqual(await next(alice, bob, '?limit=2'), cursor, 'two of the same place cannot be compared');
  const text = Buffer.from(cursor, 'base64url').toString('latin1');
  for (const secret of [bob.publicId, bob.userId, alice.userId, '"u":"', String(bob.games[0])]) assert.ok(!text.includes(secret));

  // The size of a page may change, nothing else.
  assert.equal((await read(t, alice, bob, `?limit=3&cursor=${cursor}`)).json.items.length, 3);
  const own = (await (await raw(t, alice, `/api/me/battles?game=${alice.games[0]}&limit=2`)).json()).next;
  const bobsOwn = (await (await raw(t, bob, `/api/me/battles?game=${bob.games[0]}&limit=2`)).json()).next;
  // The key is one of this list alone: the same content under that of the own history is refused.
  const place = { u: alice.userId, p: bob.publicId, q: JSON.stringify([null, 0, 2 ** 31, 'all', 'recent']), g: t.db.prepare('SELECT id FROM game_accounts WHERE account_id = ?').get(bob.games[0]).id, v: live(), id: 1e6 };
  assert.equal((await read(t, alice, bob, `?cursor=${await seal(t.env, 'friend-battles-cursor', place)}`)).status, 200);
  assert.deepEqual(await answer(t, alice, bob, `?cursor=${await seal(t.env, 'me-cursor', place)}`), BAD);
  const seen = watchStatements(t);
  for (const [who, other, query] of [[alice, carol, `?cursor=${cursor}`], [alice, bob, `?cursor=${theirs}`], [carol, bob, `?cursor=${cursor}`], [bob, bob, `?cursor=${cursor}`],
    [alice, bob, `?cursor=${own}`], [alice, bob, `?cursor=${bobsOwn}`], [bob, bob, `?cursor=${bobsOwn}`],
    ...['tank=10', 'from=1', 'to=2000000000', 'result=win', 'sort=oldest', 'sort=damage'].map((f) => [alice, bob, `?${f}&cursor=${cursor}`]),
    ...['', 'short', cursor.slice(0, -2), cursor + 'A', cursor.slice(0, -3) + (cursor.at(-3) === 'A' ? 'B' : 'A') + cursor.slice(-2), encodeURIComponent("1' OR '1'='1"), 'A'.repeat(513)].map((c) => [alice, bob, `?cursor=${c}`])]) {
    assert.deepEqual(await answer(t, who, other, query), BAD, query);
  }
  assert.ok(![...seen.statements].some((sql) => /FROM records|friendships/.test(sql)), 'refused before anything is read');
  // The own history does not take one of a friend either.
  for (const [who, game] of [[alice, alice.games[0]], [bob, bob.games[0]]]) assert.equal((await raw(t, who, `/api/me/battles?game=${game}&cursor=${cursor}`)).status, 400);
});

test('unknown, repeated and wrong parameters are refused, also for people who are no friends', async () => {
  const { t, alice, bob } = await world();
  for (const query of ['limit=0', 'limit=101', 'limit=-1', 'limit=', 'limit=1.5', 'tank=0', 'tank=', 'tank=x', 'from=5&to=5', 'from=9&to=5', 'to=99999999999', 'result=', 'result=won',
    'sort=', 'sort=xp', 'sort=' + encodeURIComponent('damage DESC, source'), 'source=mod', 'source=all', 'game=' + bob.games[1], 'game=1', 'limit=5&limit=6', 'sort=recent&sort=recent', 'debug', 'LIMIT=5']) {
    for (const other of [bob, UNKNOWN]) assert.deepEqual(await answer(t, alice, other, '?' + query), BAD, query);
  }
  for (const query of ['limit=100', 'tank=2147483648', 'from=0&to=1', 'result=all', 'sort=recent']) assert.equal((await read(t, alice, bob, '?' + query)).status, 200, query);
});

test('only friends: everybody else gets the same 404 to the byte, with every filter and cursor', async () => {
  const { t, alice, bob } = await world();
  const list = await requests(t, alice, bob);
  const others = {};
  for (const name of ['stranger', 'asked', 'asking', 'declined', 'blocked', 'blocker', 'suspended', 'far']) {
    others[name] = await person(t, name, { games: 1 });
    for (let i = 0; i < 3; i++) battle(t, others[name].games[0]);
    await open(t, others[name]);
  }
  edge(t, alice, others.asked, 'pending');
  edge(t, others.asking, alice, 'pending');
  edge(t, alice, others.declined, 'declined');
  edge(t, others.far, bob); // a friend of a friend
  for (const name of ['blocked', 'blocker', 'suspended']) edge(t, alice, others[name]);
  await change(t, alice, 'PUT', '/api/me/blocks/' + others.blocked.publicId, {});
  await change(t, others.blocker, 'PUT', '/api/me/blocks/' + alice.publicId, {});
  suspend(t, others.suspended);
  const first = await read(t, alice, UNKNOWN);
  assert.deepEqual([first.status, first.json], NOT_FOUND);
  for (const query of ['', '/tanks', '?sort=damage&tank=1', '?result=win']) {
    for (const id of [...Object.values(others).map((o) => o.publicId), alice.publicId, bob.publicId.toUpperCase(), bob.userId, 'x', '%27', bob.publicId + '0']) {
      assert.deepEqual(await read(t, alice, id, query), first, id + query);
    }
    newIsolate(t);
  }
  // The friendship with Bob opens nothing of Alice to Bob, and nobody reads without a session or by a
  // link on another site.
  assert.deepEqual(await answer(t, bob, alice), [200, EMPTY]);
  for (const query of list.slice(0, 5)) {
    assert.deepEqual(await answer(t, null, bob, query), [401, { error: 'login_required' }]);
    for (const site of ['cross-site', 'same-site']) assert.equal((await read(t, bob, bob, query, { headers: { 'Sec-Fetch-Site': site } })).status, 403);
  }
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) for (const query of ['', '/tanks']) {
    assert.ok([404, 405].includes((await raw(t, bob, `/api/me/social/friends/${alice.publicId}/battles${query}`, { method, body: {} })).status), method + query);
  }
});

const TAKEN_BACK = {
  'the history is closed': [({ t, bob }) => close(t, bob), NOTHING],
  'everything is closed': [({ t, bob }) => level(t, bob, 'private', ...FRIEND_CATEGORIES), NOTHING],
  'another level': [({ t, bob }) => t.db.prepare("UPDATE user_privacy SET level = 'public' WHERE user_id = ?").run(bob.userId), NOTHING],
  'no level': [({ t, bob }) => t.db.prepare("DELETE FROM user_privacy WHERE user_id = ? AND category = 'battles'").run(bob.userId), NOTHING],
  'Bob ends the friendship': [({ t, alice, bob }) => change(t, bob, 'DELETE', '/api/me/friends/' + alice.publicId, undefined, 204), () => NOT_FOUND],
  'Alice ends the friendship': [({ t, alice, bob }) => change(t, alice, 'DELETE', '/api/me/friends/' + bob.publicId, undefined, 204), () => NOT_FOUND],
  'Bob blocks': [({ t, alice, bob }) => change(t, bob, 'PUT', '/api/me/blocks/' + alice.publicId, {}), () => NOT_FOUND],
  'Alice blocks': [({ t, alice, bob }) => change(t, alice, 'PUT', '/api/me/blocks/' + bob.publicId, {}), () => NOT_FOUND],
  // Without the triggers that end a friendship with a block.
  'a block beside a friendship, by Bob': [(w) => blockOnly(w, w.bob, w.alice), () => NOT_FOUND],
  'a block beside a friendship, by Alice': [(w) => blockOnly(w, w.alice, w.bob), () => NOT_FOUND],
  'Bob is deactivated': [({ t, bob }) => suspend(t, bob), () => NOT_FOUND],
  'the accounts are unlinked': [async ({ t, bob }) => { for (const g of [...bob.games]) await unlink(t, bob, g); }, NOTHING],
};
function blockOnly({ t }, blocker, blocked) {
  for (const { name } of t.db.prepare("SELECT name FROM sqlite_schema WHERE type = 'trigger' AND tbl_name IN ('friendships', 'user_blocks')").all()) t.db.exec('DROP TRIGGER ' + name);
  t.db.prepare('INSERT INTO user_blocks(blocker_id,blocked_id,created_at) VALUES (?,?,5)').run(blocker.userId, blocked.userId);
  assert.equal(t.db.prepare("SELECT count(*) n FROM friendships WHERE status = 'accepted'").get().n, 1);
}
for (const [name, [take, wanted]] of Object.entries(TAKEN_BACK)) test(`a right that is taken back shows nothing, on every page: ${name}`, async () => {
  const w = await world();
  const { t, alice, bob } = w;
  const list = await requests(t, alice, bob);
  await take(w);
  for (const query of list) assert.deepEqual(await answer(t, alice, bob, query), wanted(query), query);
});

test('a viewer who is deactivated reads nothing', async () => {
  const { t, alice, bob } = await world();
  const list = await requests(t, alice, bob);
  suspend(t, alice);
  for (const query of list.slice(0, 5)) assert.equal((await read(t, alice, bob, query)).status, 401);
});

test('opening again continues the list, a new link does not', async () => {
  const { t, alice, bob } = await world();
  const [main] = bob.games;
  const next = '?limit=2&cursor=' + (await read(t, alice, bob, '?limit=2')).json.next;
  const items = async () => (await read(t, alice, bob, next)).json.items;
  const second = await items();
  assert.equal(second.length, 2);
  await close(t, bob);
  assert.deepEqual(await answer(t, alice, bob, next), [200, EMPTY]);
  await open(t, bob);
  assert.deepEqual(await items(), second);
  const all = await everyPage(t, alice, bob);
  for (const g of bob.games) await unlink(t, bob, g);
  await link(t, bob, main);
  assert.deepEqual(await answer(t, alice, bob, next), [200, EMPTY], 'the cursor of the earlier link');
  assert.deepEqual(await everyPage(t, alice, bob), all, 'the own battles are back');
});

test('another main account and another owner change whose battles are shown', async () => {
  const { t, alice, bob } = await world();
  const [main, second] = bob.games;
  const tanks = async (who = bob) => (await read(t, alice, who, '/tanks')).json.tanks;
  const list = await requests(t, alice, bob);
  assert.deepEqual(await tanks(), [10, 11, 12]);
  await primary(t, bob, second);
  for (const query of list.filter((q) => q.includes('cursor'))) assert.deepEqual(await answer(t, alice, bob, query), [200, EMPTY], query);
  assert.deepEqual(await tanks(), [77]);
  assert.ok((await everyPage(t, alice, bob)).every((i) => i.tank_id === 77 && i.damage === 9000));
  await unlink(t, bob, main);

  // Carol links the account: neither under Carol's name nor under Bob's anybody sees Bob's battles.
  const carol = await person(t, 'Carol');
  edge(t, alice, carol);
  await open(t, carol);
  await link(t, carol, main);
  assert.deepEqual([await answer(t, alice, carol), await tanks(carol), await tanks()], [[200, EMPTY], [], [77]]);
  for (const query of list) assert.deepEqual(await answer(t, alice, carol, query), query.includes('cursor') ? BAD : NOTHING(query), query);
  battle(t, main, { tank_id: 55 });
  assert.deepEqual([await tanks(carol), await tanks()], [[55], [77]]);
  // Back to Bob, whose own battles count again and Carol's do not.
  await unlink(t, carol, main);
  assert.deepEqual([await tanks(carol), await tanks()], [[], [77]]);
  await link(t, bob, main);
  await primary(t, bob, main);
  assert.deepEqual(await tanks(), [10, 11, 12]);
});

test('battles from before the first link are shown, those between two owners are not', async () => {
  const t = await setup();
  const alice = await person(t, 'Alice');
  const bob = await person(t, 'Bob');
  edge(t, alice, bob);
  await open(t, bob);
  t.db.prepare("INSERT INTO players(account_id,nickname,added_at) VALUES (59000,'Nick',1)").run();
  const old = live() - 1000;
  battle(t, 59000, { tank_id: 21, ts: old, detected_at: old });
  battle(t, 59000, { tank_id: 22, ts: old, detected_at: old, source: 'mod', arena_unique_id: '900' });
  battle(t, 59000, { tank_id: 23, ts: old, detected_at: old, source: 'mod', arena_unique_id: '901', status: 'pending' });
  assert.deepEqual(await answer(t, alice, bob, '/tanks'), [200, { tanks: [] }]);
  await link(t, bob, 59000);
  assert.deepEqual(await answer(t, alice, bob, '/tanks'), [200, { tanks: [21, 22] }]);
  await unlink(t, bob, 59000);
  battle(t, 59000, { tank_id: 24, detected_at: live() + 5 });
  await link(t, bob, 59000);
  assert.deepEqual(await answer(t, alice, bob, '/tanks'), [200, { tanks: [21, 22] }]);
  assert.deepEqual((await everyPage(t, alice, bob)).map((i) => i.tank_id), [22, 21]);
});

test('closed, empty and without an account look the same to the byte', async () => {
  const t = await setup();
  const alice = await person(t, 'Alice', { games: 1 });
  const bob = await person(t, 'Bob');
  edge(t, alice, bob);
  const seen = async () => { const out = []; for (const q of ['', '/tanks', '?sort=damage', '?tank=5&result=win', '?from=5']) { const r = await read(t, alice, bob, q); out.push([r.status, r.bytes, r.headers]); } return out; };
  const closed = await seen();
  assert.deepEqual(closed.map(([status, bytes]) => [status, bytes]), ['', '/tanks', '', '', ''].map((q) => [200, JSON.stringify(q ? { tanks: [] } : EMPTY)]));
  await open(t, bob);
  assert.deepEqual(await seen(), closed, 'no account');
  await link(t, bob, 7999);
  assert.deepEqual(await seen(), closed, 'no battle');
  battle(t, 7999, { source: 'mod', status: 'pending', arena_unique_id: '5' });
  assert.deepEqual(await seen(), closed, 'a battle that is not confirmed yet');
  await close(t, bob);
  battle(t, 7999);
  assert.deepEqual(await seen(), closed, 'battles, but closed');
});

test('the history is a category of its own: none of the others opens it, and it opens nothing else', async () => {
  const { t, alice, bob } = await world();
  const page = async () => (await raw(t, alice, '/api/me/social/friends/' + bob.publicId)).json();
  assert.equal((await read(t, alice, bob)).json.items.length, 24);
  const { stats, bio, games, friends } = await page();
  assert.deepEqual([stats, bio, games, friends], [null, null, null, null]);
  await level(t, bob, 'friends', ...FRIEND_CATEGORIES.filter((c) => c !== 'battles'));
  await close(t, bob);
  assert.deepEqual(await answer(t, alice, bob), [200, EMPTY]);
  assert.ok((await page()).stats);
  // The page says nothing of the history, open or closed.
  const before = JSON.stringify({ ...await page(), stats: null, me: null });
  await open(t, bob);
  assert.equal(JSON.stringify({ ...await page(), stats: null, me: null }), before);
  // Details have no reader, so they cannot be opened.
  await change(t, bob, 'PATCH', '/api/me/privacy', { battle_details: 'friends' }, 409);
});

test('the read budget is the viewer\'s, and a refusal tells nothing of the friend', async () => {
  const { t, alice, bob } = await world();
  const people = { long: bob };
  for (const name of ['short', 'closed', 'closedLong', 'none', 'stranger']) {
    people[name] = await person(t, name, { games: name === 'none' ? 0 : 1 });
    if (name !== 'stranger') edge(t, alice, people[name]);
    if (!name.startsWith('closed')) await open(t, people[name]);
  }
  for (const name of ['short', 'closed', 'stranger', 'closedLong']) battle(t, people[name].games[0]);
  const size = (who, n) => t.db.prepare('UPDATE players SET rec_records = ? WHERE account_id = ?').run(n, who.games[0]);
  for (const name of ['long', 'closedLong', 'stranger']) size(people[name], 5000);
  const fill = async (who, name, later) => {
    const c = await counter(t.env, name, who.userId);
    t.db.prepare('INSERT OR REPLACE INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start + later, c.max);
  };
  const REFUSED = [429, { error: 'rate_limited' }];
  // Other tabs hold every place. Only an open long history needs one, and only when it is read as a whole.
  await fill(alice, 'reads_open:user', 3600);
  for (const query of ['?sort=damage', '?tank=10', '?result=win', '/tanks']) {
    assert.deepEqual(await answer(t, alice, people.long, query), REFUSED, query);
    assert.equal((await read(t, alice, people.short, query)).status, 200);
    for (const name of ['closed', 'closedLong', 'none']) assert.deepEqual(await answer(t, alice, people[name], query), NOTHING(query), name + query);
    assert.deepEqual(await answer(t, alice, people.stranger, query), NOT_FOUND);
  }
  for (const query of ['', '?sort=oldest', '?from=5']) assert.equal((await read(t, alice, people.long, query)).status, 200, query);
  // The right ends while the request waits for a place.
  t.db.prepare('DELETE FROM auth_limits').run();
  const { DB } = t.env;
  let taken = false;
  t.env.DB = { ...DB, batch: async (list) => {
    if (!taken && list.some((s) => /INSERT INTO auth_limits/.test(s.sql))) { taken = true; t.db.prepare("UPDATE user_privacy SET level = 'private' WHERE user_id = ?").run(bob.userId); }
    return DB.batch(list);
  } };
  assert.deepEqual(await answer(t, alice, people.long, '?sort=damage'), [200, EMPTY]);
  assert.equal(taken, true);
  t.env.DB = DB;
  await open(t, bob);
  // A used-up day closes all of it alike, and costs Bob nothing.
  await fill(alice, 'reads:user', 0);
  // Also in an isolate that does not know it yet, where the reading of everything asks first.
  for (const other of [...Object.values(people), UNKNOWN]) for (const query of ['/tanks', '?sort=damage', '?result=win']) {
    newIsolate(t);
    assert.deepEqual(await answer(t, alice, other, query), REFUSED, query);
  }
  await read(t, alice, bob, '/tanks'); // this isolate learns of it
  for (const other of [...Object.values(people), UNKNOWN]) for (const query of ['', '/tanks', '?sort=damage']) assert.deepEqual(await answer(t, alice, other, query), REFUSED);
  assert.equal((await raw(t, bob, `/api/me/battles?game=${bob.games[0]}&sort=damage`)).status, 200);
});

test('no statement reads a whole table', async () => {
  const { t, alice, bob } = await world();
  const { scans } = watchStatements(t);
  await requests(t, alice, bob);
  assert.deepEqual(scans(), []);
});
