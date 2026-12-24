// The level and badges of a friend (Phase 09, ADR-029) on the real SQL in node:sqlite: what is in
// the answer, who gets it, before and after every way to take the right back, and that a closed
// category costs exactly what an empty one does. The double reports no rows read, so the cost is
// counted in statements, batches and writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';
import { counter } from '../worker/src/auth/guard.js';
import { HALF } from '../worker/src/auth/quota.js';
import { FRIEND_CATEGORIES } from '../worker/src/access.js';
import { BADGES } from '../docs/js/progress.js';
import { forbiddenKeys, origin, setup, watchStatements } from './harness.mjs';

const DAY = 86400;
const UNKNOWN = '00000000-0000-4000-8000-000000000001';
const CODES = BADGES.map(([code]) => code);
const live = () => Math.floor(Date.now() / 1000);
// Ten battles as battle() writes them: every badge but the last has its first step, 2000 XP.
const TEN = { level: 2, badges: ['battles', 'wins', 'damage', 'frags', 'spotted', 'survived'].map((code) => ({ code, tier: 1 })) };
const NONE = { achievements: null };

async function raw(t, who, path, { method = 'GET', body, headers = {} } = {}) {
  const h = { 'CF-Connecting-IP': '203.0.113.7', ...headers };
  if (who) h.Cookie = who.cookie;
  if (method !== 'GET') Object.assign(h, { Origin: origin, 'X-CSRF-Token': who?.csrf ?? '' });
  if (body !== undefined) h['Content-Type'] = 'application/json';
  return worker.fetch(new Request(origin + path, { method, headers: h, body: body && JSON.stringify(body) }), t.env, {});
}
// Every answer is checked as a whole: an allow-list, because a new field would pass any deny-list.
async function read(t, who, other, query = '', options) {
  const res = await raw(t, who, `/api/me/social/friends/${other.publicId ?? other}/achievements${query}`, options);
  const bytes = await res.text();
  const json = JSON.parse(bytes);
  for (const [name, value] of [['Cache-Control', 'private, no-store'], ['X-Content-Type-Options', 'nosniff'], ['Referrer-Policy', 'no-referrer'], ['Access-Control-Allow-Origin', null]]) {
    assert.equal(res.headers.get(name), value, name);
  }
  forbiddenKeys(json);
  if (res.status === 200) {
    assert.deepEqual(Object.keys(json), ['achievements']);
    const a = json.achievements;
    if (a) {
      assert.deepEqual(Object.keys(a), ['level', 'badges']);
      assert.ok(Number.isInteger(a.level) && a.level >= 1);
      for (const b of a.badges) {
        assert.deepEqual(Object.keys(b), ['code', 'tier']);
        assert.ok(CODES.includes(b.code) && Number.isInteger(b.tier) && b.tier >= 1 && b.tier <= 6, JSON.stringify(b));
      }
    }
    assert.equal(bytes, JSON.stringify(json));
  }
  return { status: res.status, json, bytes, headers: [...res.headers] };
}
const answer = async (...args) => { const r = await read(...args); return [r.status, r.json]; };
const shown = async (...args) => { const r = await read(...args); assert.equal(r.status, 200); return r.json.achievements; };
// One person may read 120 times a minute, and a used-up budget is remembered: a new isolate knows nothing.
const newIsolate = (t) => { t.env.DB = { ...t.env.DB }; };
const change = async (t, who, method, path, body, status = 200) => assert.equal((await raw(t, who, path, { method, body })).status, status, path);
const level = (t, who, value, ...categories) => change(t, who, 'PATCH', '/api/me/privacy', Object.fromEntries(categories.map((c) => [c, value])));
const open = (t, who) => level(t, who, 'friends', 'achievements');
const close = (t, who) => level(t, who, 'private', 'achievements');
const setLevel = (t, who, value) => t.db.prepare("UPDATE user_privacy SET level = ? WHERE user_id = ? AND category = 'achievements'").run(value, who.userId);

let nextAccount = 61000;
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
const unfriend = (t, a, b) => t.db.prepare('DELETE FROM friendships WHERE user_lo = ? AND user_hi = ?').run(...[a.userId, b.userId].sort());
const suspend = (t, who) => t.db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(who.userId);
// The counters move as the poll moves them: the route reads them to decide whether to compute.
function battle(t, account, fields = {}) {
  const r = { tank_id: 1, battles: 1, wins: 1, damage: 1000, spotted: 1, frags: 2, def: 3, survived: 1, xp: 500,
    ts: live() - 60, detected_at: live(), source: 'api', status: 'final', ...fields, account_id: account };
  r.losses ??= r.battles - r.wins;
  const keys = Object.keys(r);
  t.db.prepare(`INSERT INTO records(${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...Object.values(r));
  if (r.status === 'final') t.db.prepare('UPDATE players SET rec_battles = rec_battles + ?, rec_records = rec_records + 1, rec_single = rec_single + ? WHERE account_id = ?')
    .run(r.battles, r.battles === 1 ? 1 : 0, account);
}
const battles = (t, account, n, fields) => { for (let i = 0; i < n; i++) battle(t, account, fields); };
// A history too long to be read without a place in the budget.
const long = (t, who) => t.db.prepare('UPDATE players SET rec_records = 5000 WHERE account_id = ?').run(who.games[0]);
const forgetComputed = (t) => t.db.exec('DELETE FROM game_progress');
const dump = (t) => Object.fromEntries(['auth_limits', 'game_progress', 'progress_weeks'].map((table) =>
  [table, JSON.stringify(t.db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all())]));
const fill = async (t, who, name, hits, later = 0) => {
  const c = await counter(t.env, name, who.userId);
  t.db.prepare('INSERT OR REPLACE INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start + later, hits ?? c.max);
};

// Alice and Bob are friends, Bob has opened the achievements. His main account has ten battles, the
// second one far more, which must never show.
async function world({ main = 10 } = {}) {
  const t = await setup();
  const alice = await person(t, 'Alice', { games: 1 });
  const bob = await person(t, 'Bob', { games: 2 });
  edge(t, alice, bob);
  battles(t, bob.games[0], main);
  battles(t, bob.games[1], 120, { damage: 9000 });
  battles(t, alice.games[0], 60);
  await open(t, bob);
  return { t, alice, bob };
}

test('the answer is the level and the reached steps of the main account, and nothing else', async () => {
  const { t, alice, bob } = await world();
  const first = await read(t, alice, bob);
  assert.deepEqual([first.status, first.json], [200, { achievements: TEN }]);
  assert.deepEqual((await read(t, alice, bob)).bytes, first.bytes, 'computed once or read again');
  for (const secret of [...bob.games, ...alice.games, bob.userId, alice.userId, bob.publicId, 'Nick', 'xp', 'week', 'value', 'tank', 'reached', 'record', 'stale']) {
    assert.ok(!first.bytes.includes(String(secret)), String(secret));
  }
});

test('one battle short of a step is not the step', async () => {
  const { t, alice, bob } = await world({ main: 9 });
  const codes = (await shown(t, alice, bob)).badges.map((b) => b.code);
  assert.deepEqual(codes, ['wins', 'frags', 'survived']);
  battle(t, bob.games[0]);
  assert.deepEqual(await shown(t, alice, bob), TEN);
});

test('level and steps equal those of the owner\'s own page, whoever reads first', async () => {
  for (const first of ['friend', 'owner']) {
    const { t, alice, bob } = await world({ main: 0 });
    const [main] = bob.games;
    let x = 7;
    const pick = (n) => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor((x / 2147483648) * n); };
    for (let k = 0; k < 150; k++) {
      const n = pick(4) ? 1 : 3;
      battle(t, main, { ts: live() - pick(200 * DAY), tank_id: 1 + pick(5), battles: n, wins: pick(n + 1), damage: pick(4000) * n,
        spotted: pick(5) * n, frags: pick(4) * n, def: pick(90), survived: pick(n + 1), xp: pick(1500) * n });
    }
    battle(t, main, { source: 'mod', arena_unique_id: '1', damage: 30_000 });
    battle(t, main, { source: 'mod', status: 'pending', arena_unique_id: '2', damage: 9_000_000 });
    const own = async () => {
      const r = await (await raw(t, bob, `/api/me/achievements?game=${main}`)).json();
      assert.equal(r.stale, false);
      return { level: r.level, badges: r.badges.filter((b) => b.tier).map(({ code, tier }) => ({ code, tier })) };
    };
    const [a, b] = first === 'friend' ? [await shown(t, alice, bob), await own()] : [await own(), await shown(t, alice, bob)].reverse();
    assert.deepEqual(a, b, first);
    assert.ok(a.level > 2 && a.badges.some((x) => x.tier > 1), 'enough to tell anything');
  }
});

test('the achievements are a category of their own, in both directions', async () => {
  const { t, alice, bob } = await world();
  const others = FRIEND_CATEGORIES.filter((c) => c !== 'achievements');
  await level(t, bob, 'friends', ...others);
  await close(t, bob);
  assert.deepEqual(await answer(t, alice, bob), [200, NONE]);
  await level(t, bob, 'private', ...others);
  await open(t, bob);
  assert.deepEqual(await shown(t, alice, bob), TEN);
  const page = await (await raw(t, alice, '/api/me/social/friends/' + bob.publicId)).json();
  assert.deepEqual([page.stats, page.games], [null, null]);
});

const NULLED = {
  'closed': ({ t, bob }) => close(t, bob),
  'everything closed': ({ t, bob }) => level(t, bob, 'private', ...FRIEND_CATEGORIES),
  'stats and battles open, achievements closed': async ({ t, bob }) => { await level(t, bob, 'friends', 'stats', 'battles'); await close(t, bob); },
  'another level': ({ t, bob }) => setLevel(t, bob, 'public'),
  'no level': ({ t, bob }) => t.db.prepare("DELETE FROM user_privacy WHERE user_id = ? AND category = 'achievements'").run(bob.userId),
  'the accounts are unlinked': async ({ t, bob }) => { for (const g of [...bob.games]) await unlink(t, bob, g); },
};
function blockOnly({ t }, blocker, blocked) {
  for (const { name } of t.db.prepare("SELECT name FROM sqlite_schema WHERE type = 'trigger' AND tbl_name IN ('friendships', 'user_blocks')").all()) t.db.exec('DROP TRIGGER ' + name);
  t.db.prepare('INSERT INTO user_blocks(blocker_id,blocked_id,created_at) VALUES (?,?,5)').run(blocker.userId, blocked.userId);
}
const HIDDEN = {
  'Bob ends the friendship': ({ t, alice, bob }) => change(t, bob, 'DELETE', '/api/me/friends/' + alice.publicId, undefined, 204),
  'Alice ends the friendship': ({ t, alice, bob }) => change(t, alice, 'DELETE', '/api/me/friends/' + bob.publicId, undefined, 204),
  'Alice\'s request is pending': ({ t, alice, bob }) => { unfriend(t, alice, bob); edge(t, alice, bob, 'pending'); },
  'Bob\'s request is pending': ({ t, alice, bob }) => { unfriend(t, alice, bob); edge(t, bob, alice, 'pending'); },
  'a declined request of Alice': ({ t, alice, bob }) => { unfriend(t, alice, bob); edge(t, alice, bob, 'declined'); },
  'a declined request of Bob': ({ t, alice, bob }) => { unfriend(t, alice, bob); edge(t, bob, alice, 'declined'); },
  'Bob blocks': ({ t, alice, bob }) => change(t, bob, 'PUT', '/api/me/blocks/' + alice.publicId, {}),
  'Alice blocks': ({ t, alice, bob }) => change(t, alice, 'PUT', '/api/me/blocks/' + bob.publicId, {}),
  'a block beside a friendship, by Bob': (w) => blockOnly(w, w.bob, w.alice),
  'a block beside a friendship, by Alice': (w) => blockOnly(w, w.alice, w.bob),
  'Bob is deactivated': ({ t, bob }) => suspend(t, bob),
};
for (const [kind, table] of [['null', NULLED], ['404', HIDDEN]]) for (const [name, take] of Object.entries(table)) {
  test(`a right that is taken back shows nothing (${kind}), also when the numbers are computed already: ${name}`, async () => {
    const w = await world();
    const { t, alice, bob } = w;
    assert.deepEqual(await shown(t, alice, bob), TEN);
    // What a closed category and an unknown person look like, from the same world.
    const stranger = await person(t, 'Stranger');
    edge(t, alice, stranger);
    const wanted = await read(t, alice, kind === 'null' ? stranger : UNKNOWN);
    assert.deepEqual([wanted.status, wanted.json], kind === 'null' ? [200, NONE] : [404, { error: 'not_found' }]);
    await take(w);
    for (let i = 0; i < 2; i++) assert.deepEqual(await read(t, alice, bob), wanted);
  });
}

test('everybody else gets one 404 to the byte, and no other way of asking gets the badges', async () => {
  const { t, alice, bob } = await world();
  assert.deepEqual(await shown(t, alice, bob), TEN);
  const stranger = await person(t, 'Stranger', { games: 1 });
  battles(t, stranger.games[0], 10);
  await open(t, stranger);
  const unknown = await read(t, alice, UNKNOWN);
  assert.deepEqual([unknown.status, unknown.json], [404, { error: 'not_found' }]);
  await open(t, alice);
  for (const id of [stranger.publicId, alice.publicId, bob.publicId.toUpperCase(), bob.userId, 'x', '%27', bob.publicId + '0', bob.publicId.slice(0, -1), String(bob.games[0])]) {
    for (const query of ['', `?game=${bob.games[0]}`, '?public_id=' + bob.publicId]) assert.deepEqual(await read(t, alice, id, query), unknown, id + query);
  }
  assert.deepEqual(await answer(t, stranger, bob), [404, { error: 'not_found' }]);
  assert.deepEqual(await answer(t, null, bob), [401, { error: 'login_required' }]);
  for (const site of ['cross-site', 'same-site']) assert.deepEqual(await answer(t, alice, bob, '', { headers: { 'Sec-Fetch-Site': site } }), [403, { error: 'forbidden' }]);
  for (const method of ['HEAD', 'POST', 'PUT', 'PATCH', 'DELETE']) {
    const res = await raw(t, alice, `/api/me/social/friends/${bob.publicId}/achievements`, { method, ...(method !== 'HEAD' && { body: {} }) });
    assert.ok([404, 405].includes(res.status), `${method} ${res.status}`);
    assert.ok(!(await res.text()).includes('badges'), method);
  }
  // Parameters are not read, so none of them can choose another account or add a field.
  const plain = await read(t, alice, bob);
  for (const query of [`?game=${bob.games[1]}`, '?game=1', '?full=1', '?detail=1&stats=1', '?limit=0']) assert.deepEqual(await read(t, alice, bob, query), plain, query);
  suspend(t, alice);
  assert.deepEqual(await answer(t, alice, bob), [401, { error: 'login_required' }]);
});

// Everything a request does with the database.
async function cost(t, alice, other) {
  const { DB } = t.env;
  const sql = [];
  const batches = [];
  t.env.DB = { ...DB, prepare: (s) => { sql.push(s); return DB.prepare(s); }, batch: (list) => { batches.push(list.length); return DB.batch(list); } };
  const written = () => t.db.prepare('SELECT total_changes() n').get().n;
  const [before, rows] = [written(), dump(t)];
  const r = await read(t, alice, other);
  t.env.DB = DB;
  assert.deepEqual(dump(t), rows, 'no row changes');
  return { sql, batches, writes: written() - before, status: r.status, bytes: r.bytes, headers: r.headers };
}

test('a closed category costs exactly what an empty one does: no write, no computation, no place in the budget', async (ctx) => {
  ctx.mock.method(Math, 'random', () => 0.999);
  const t = await setup();
  const alice = await person(t, 'Alice', { games: 1 });
  const friend = async (name, games = 1) => { const who = await person(t, name, { games }); edge(t, alice, who); await open(t, who); return who; };
  const closed = await friend('closed');
  const stale = await friend('stale');
  const expired = await friend('expired');
  const empty = await friend('empty');
  const pending = await friend('pending');
  const none = await friend('none', 0);
  for (const who of [closed, stale, expired]) battles(t, who.games[0], 10);
  battle(t, pending.games[0], { source: 'mod', status: 'pending', arena_unique_id: '5' });
  for (const who of [stale, expired]) {
    assert.deepEqual(await shown(t, alice, who), TEN);
    battle(t, who.games[0]);
  }
  t.db.prepare('UPDATE game_progress SET full_at = 1 WHERE account_id = ?').run(expired.games[0]);
  for (const who of [closed, stale, expired]) { long(t, who); await close(t, who); }
  const wanted = await cost(t, alice, empty);
  assert.deepEqual([wanted.status, wanted.bytes, wanted.writes, wanted.batches], [200, JSON.stringify(NONE), 0, [3]]);
  assert.ok(!wanted.sql.some((s) => /reads_open|INSERT|UPDATE|DELETE/.test(s)), 'only reads');
  for (let round = 0; round < 2; round++) {
    for (const who of [closed, stale, expired, empty, pending, none]) assert.deepEqual(await cost(t, alice, who), wanted, `${who.name}, read ${round + 1}`);
  }
  assert.equal(t.db.prepare('SELECT count(*) n FROM game_progress WHERE account_id IN (?, ?, ?)').get(closed.games[0], empty.games[0], pending.games[0]).n, 0);
  // The control: opened, the same friend is computed on a place in the budget.
  await open(t, closed);
  const { statements } = watchStatements(t);
  assert.deepEqual(await shown(t, alice, closed), TEN);
  assert.ok([...statements].some((s) => /INSERT INTO progress_weeks/.test(s)));
  assert.equal(t.db.prepare('SELECT count(*) n FROM game_progress WHERE account_id = ?').get(closed.games[0]).n, 1);
});

// Accepted: pl.rec_battles counts the account, not its owner, so the first read computes for battles
// that turn out to be nobody's. One hidden row, once; the answer is that of a closed category.
test('an open account with only another owner\'s battles writes one row and answers like a closed one', async () => {
  const { t, alice, bob } = await world();
  const [main] = bob.games;
  for (const g of [...bob.games]) await unlink(t, bob, g);
  const carol = await person(t, 'Carol');
  edge(t, alice, carol);
  await link(t, carol, main);
  await open(t, carol);
  assert.deepEqual(await answer(t, alice, carol), [200, NONE]);
  assert.equal(t.db.prepare('SELECT count(*) n FROM game_progress').get().n, 1);
  assert.equal(t.db.prepare('SELECT count(*) n FROM progress_weeks').get().n, 0);
});

test('after that first read such an account costs what a closed one does', async () => {
  const { t, alice, bob } = await world();
  const [main] = bob.games;
  for (const g of [...bob.games]) await unlink(t, bob, g);
  const carol = await person(t, 'Carol');
  edge(t, alice, carol);
  await link(t, carol, main);
  await close(t, carol);
  const closed = await cost(t, alice, carol);
  await open(t, carol);
  assert.deepEqual(await answer(t, alice, carol), [200, NONE]);
  assert.deepEqual(await cost(t, alice, carol), closed);
});

test('pause and old numbers leave no mark', async () => {
  // One short of a step, so that a computation would change the bytes.
  const { t, alice, bob } = await world({ main: 9 });
  const fresh = await read(t, alice, bob);
  await change(t, bob, 'POST', '/api/auth/games/pause', { region: 'eu', account_id: bob.games[0] });
  assert.deepEqual(await read(t, alice, bob), fresh, 'paused');
  // Old numbers: a new battle, and no place to read the long history again.
  battle(t, bob.games[0]);
  long(t, bob);
  t.db.exec('UPDATE game_progress SET full_at = 1');
  await fill(t, alice, 'reads_open:user', null, 3600);
  const computed = () => { const { game_progress: a, progress_weeks: b } = dump(t); return a + b; };
  const before = computed();
  assert.deepEqual(await read(t, alice, bob), fresh, 'stale');
  assert.equal(computed(), before);
});

test('the main account alone counts, and a change of it changes the badges', async () => {
  const { t, alice, bob } = await world();
  const [main, second] = bob.games;
  assert.deepEqual(await shown(t, alice, bob), TEN);
  await primary(t, bob, second);
  const other = await shown(t, alice, bob);
  assert.deepEqual(other.badges.find((b) => b.code === 'battles'), { code: 'battles', tier: 2 });
  await primary(t, bob, main);
  assert.deepEqual(await shown(t, alice, bob), TEN);
});

test('unlinking ends the badges, and the next owner starts without those of the former one', async () => {
  const { t, alice, bob } = await world();
  const [main] = bob.games;
  assert.deepEqual(await shown(t, alice, bob), TEN);
  for (const g of [...bob.games]) await unlink(t, bob, g);
  assert.deepEqual(await answer(t, alice, bob), [200, NONE]);
  const carol = await person(t, 'Carol');
  edge(t, alice, carol);
  await open(t, carol);
  await link(t, carol, main);
  for (let i = 0; i < 2; i++) assert.deepEqual(await answer(t, alice, carol), [200, NONE]);
  battles(t, main, 5);
  assert.deepEqual((await shown(t, alice, carol)).badges.map((b) => b.code), ['wins', 'frags', 'survived'], 'five of her own, not fifteen');
  await unlink(t, carol, main);
  await link(t, bob, main);
  assert.deepEqual(await shown(t, alice, bob), TEN, 'and Bob gets none of hers');
});

// `before` picks the batch of the request in front of which, or after which, the right is taken.
function during(t, sql, when, take) {
  const { DB } = t.env;
  const hook = { fired: false };
  t.env.DB = { ...DB, batch: async (list) => {
    const hit = !hook.fired && list.some((s) => sql.test(s.sql));
    if (hit) hook.fired = true;
    if (hit && when === 'before') await take();
    const out = await DB.batch(list);
    if (hit && when === 'after') await take();
    return out;
  } };
  return hook;
}
const BETWEEN = {
  'closed': ['null', ({ t, bob }) => setLevel(t, bob, 'private')],
  'unlinked': ['null', async ({ t, bob }) => { for (const g of [...bob.games]) await unlink(t, bob, g); }],
  'no longer a friend': ['404', ({ t, alice, bob }) => unfriend(t, alice, bob)],
  'blocked by Bob': ['404', ({ t, alice, bob }) => change(t, bob, 'PUT', '/api/me/blocks/' + alice.publicId, {})],
  'blocked by Alice': ['404', ({ t, alice, bob }) => change(t, alice, 'PUT', '/api/me/blocks/' + bob.publicId, {})],
  'deactivated': ['404', ({ t, bob }) => suspend(t, bob)],
};
const POINTS = { 'before the place': [/INSERT INTO auth_limits/, 'before'], 'before the computation': [/INSERT INTO game_progress/, 'before'], 'after the computation': [/INSERT INTO game_progress/, 'after'] };
for (const [name, [kind, take]] of Object.entries(BETWEEN)) test(`a right taken away within one request is not answered with the badges: ${name}`, async () => {
  for (const [point, [sql, when]] of Object.entries(POINTS)) for (const computed of [false, true]) {
    const w = await world();
    const { t, alice, bob } = w;
    if (computed) {
      await shown(t, alice, bob);
      battle(t, bob.games[0]);
    }
    const hook = during(t, sql, when, () => take(w));
    const got = await answer(t, alice, bob);
    assert.equal(hook.fired, true, point);
    assert.deepEqual(got, kind === 'null' ? [200, NONE] : [404, { error: 'not_found' }], `${point}, computed ${computed}`);
  }
});

// Without a place in the budget nothing is computed, but waiting for it takes time: the route reads
// the right again before it answers.
const REFUSED_PLACE = {
  // Other requests hold every place: reserve() waits and throws.
  'every place is taken': async ({ t, alice, bob }) => {
    long(t, bob);
    t.db.exec('UPDATE game_progress SET full_at = 1');
    await fill(t, alice, 'reads_open:user', null, 3600);
  },
  // Past half of the day reserve() answers without the game.
  'past half of the day': ({ t, alice }) => fill(t, alice, 'reads:user', HALF),
};
for (const [how, arrange] of Object.entries(REFUSED_PLACE)) for (const name of ['closed', 'blocked by Bob']) {
  test(`a right taken away while a place is refused is not answered with the badges: ${how}, ${name}`,
    async () => {
      const w = await world();
      const { t, alice, bob } = w;
      await shown(t, alice, bob);
      battle(t, bob.games[0]);
      await arrange(w);
      const [kind, take] = BETWEEN[name];
      const hook = during(t, /INSERT INTO auth_limits/, 'before', () => take(w));
      const got = await answer(t, alice, bob);
      assert.equal(hook.fired, true);
      assert.deepEqual(got, kind === 'null' ? [200, NONE] : [404, { error: 'not_found' }]);
    });
}

test('past half of the viewer\'s daily budget no friend is computed, older steps are shown', async (ctx) => {
  ctx.mock.method(Math, 'random', () => 0.999);
  const { t, alice, bob } = await world({ main: 9 });
  const old = await read(t, alice, bob);
  battle(t, bob.games[0]);
  const rows = () => { const { game_progress: a, progress_weeks: b } = dump(t); return a + b; };
  const before = rows();
  await fill(t, alice, 'reads:user', HALF);
  assert.deepEqual(await read(t, alice, bob), old);
  assert.equal(rows(), before);
  forgetComputed(t);
  assert.deepEqual(await answer(t, alice, bob), [200, NONE], 'nothing older to show');
  assert.equal(t.db.prepare('SELECT count(*) n FROM game_progress').get().n, 0);
  // The owner's own half is not the viewer's.
  assert.equal((await raw(t, bob, `/api/me/achievements?game=${bob.games[0]}`)).status, 200);
  forgetComputed(t);
  t.db.exec('DELETE FROM auth_limits');
  await fill(t, alice, 'reads:user', HALF - 1);
  assert.deepEqual(await shown(t, alice, bob), TEN);
});

test('a used-up day closes the route alike for every friend and unknown person', async () => {
  const { t, alice, bob } = await world({ main: 9 });
  const closed = await person(t, 'closed', { games: 1 });
  edge(t, alice, closed);
  const old = await read(t, alice, bob);
  battle(t, bob.games[0]);
  await fill(t, alice, 'reads:user', null);
  newIsolate(t);
  // As on the friend page, an isolate learns of it from the first request that asks for a place.
  assert.deepEqual(await read(t, alice, bob), old);
  for (const other of [bob, closed, UNKNOWN]) assert.deepEqual(await answer(t, alice, other), [429, { error: 'rate_limited' }]);
  const page = await raw(t, alice, '/api/me/social/friends/' + bob.publicId);
  assert.deepEqual([page.status, await page.json()], [429, { error: 'rate_limited' }]);
  assert.equal((await raw(t, bob, `/api/me/achievements?game=${bob.games[0]}`)).status, 200);
});

test('only friends can be chosen for the achievements, and a new user starts with private', async () => {
  const t = await setup();
  const bob = await person(t, 'Bob');
  const category = async () => (await (await raw(t, bob, '/api/me/privacy')).json()).categories.find((c) => c.category === 'achievements');
  assert.deepEqual([(await category()).level, (await category()).allowed], ['private', ['private', 'friends']]);
  await change(t, bob, 'PATCH', '/api/me/privacy', { achievements: 'public' }, 409);
  assert.equal((await category()).level, 'private');
  await open(t, bob);
  assert.equal((await category()).level, 'friends');
});

test('no statement reads a whole table', async () => {
  const { t, alice, bob } = await world();
  const { statements, scans } = watchStatements(t);
  await shown(t, alice, bob); // the first computation
  battle(t, bob.games[0]);
  await shown(t, alice, bob); // the open weeks alone
  battle(t, bob.games[0]);
  long(t, bob);
  t.db.exec('UPDATE game_progress SET full_at = 1');
  await shown(t, alice, bob); // everything again, on a place
  await read(t, alice, UNKNOWN);
  assert.ok([...statements].some((s) => /INSERT INTO progress_weeks/.test(s)));
  assert.deepEqual(scans(), []);
});
