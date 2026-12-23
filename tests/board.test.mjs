// The rating of all players (Phase 07.3) on the real SQL in node:sqlite: places, who takes part, the
// consent and every way to take it back, the refresh and the cron step. Parallel changes against real
// D1 are in tests/board-races.mjs, the cost is in tests/board-cost.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker/src/index.js';
import { poll } from '../worker/src/poll.js';
import { ROWS_A_DAY, refreshMembers } from '../worker/src/members.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';
import { counter } from '../worker/src/auth/guard.js';
import { HALF } from '../worker/src/auth/quota.js';
import { EDITION, MAX_GAMES, dayOf } from '../worker/src/ratings.js';
import { forbiddenKeys, origin, setup, steady, watchStatements } from './harness.mjs';

const TANKS = Object.keys(JSON.parse(readFileSync(new URL('../docs/data/expected.json', import.meta.url))).data).slice(0, 8).map(Number);
const DAY = 86400;
const WINDOWS = { d7: 50, d30: 100, b100: 100 };
const SORTS = ['wn8', 'winrate', 'damage', 'battles'];
const live = () => Math.floor(Date.now() / 1000);

async function raw(t, who, path, { method = 'GET', body } = {}) {
  const h = { 'CF-Connecting-IP': '203.0.113.7' };
  if (who) h.Cookie = who.cookie;
  if (method !== 'GET') Object.assign(h, { Origin: origin, 'X-CSRF-Token': who.csrf });
  if (body !== undefined) h['Content-Type'] = 'application/json';
  return worker.fetch(new Request(origin + path, { method, headers: h, body: body && JSON.stringify(body) }), t.env, {});
}
async function board(t, who, window = 'd30', sort = 'wn8', status = 200) {
  const res = await raw(t, who, `/api/me/ratings/global?window=${window}&sort=${sort}`);
  const bytes = await res.text();
  assert.equal(res.status, status, bytes);
  for (const [name, value] of [['Cache-Control', 'private, no-store'], ['X-Content-Type-Options', 'nosniff'], ['Referrer-Policy', 'no-referrer'], ['Access-Control-Allow-Origin', null]]) {
    assert.equal(res.headers.get(name), value);
  }
  const json = JSON.parse(bytes);
  forbiddenKeys(json);
  if (status === 200) {
    assert.deepEqual(Object.keys(json), ['as_of', 'updating', 'joined', 'minimum', 'rows', 'you']);
    for (const row of [...json.rows, ...(json.you ? [json.you] : [])]) {
      assert.deepEqual(Object.keys(row), ['place', 'name', 'initials', 'avatar', 'you', 'battles', 'wn8', 'winrate', 'damage']);
    }
  }
  return { json, bytes };
}
const patch = async (t, who, body, path = 'privacy') => {
  const res = await raw(t, who, '/api/me/' + path, { method: 'PATCH', body });
  return [res.status, (await res.json()).error ?? null];
};
const done = async (...args) => assert.deepEqual(await patch(...args), [200, null]);
const post = async (t, who, path, body) => assert.ok((await raw(t, who, path, { method: 'POST', body })).ok, path);
const level = (t, who, category = 'leaderboard') => t.db.prepare('SELECT level FROM user_privacy WHERE user_id = ? AND category = ?').get(who.userId, category).level;
const names = (r) => r.json.rows.map((row) => row.name);

let nextAccount = 47000;
const link = (t, who, account) => t.env.DB.batch(userStore(t.env).linkGame(who.userId, { provider: 'wg', region: 'eu', accountId: account, nickname: 'Nick' + account }));
const unlink = async (t, who, account) => {
  t.db.prepare('UPDATE sessions SET issued_at = ?, last_seen_at = ? WHERE user_id = ?').run(live(), live(), who.userId);
  await post(t, who, '/api/auth/games/unlink', { region: 'eu', account_id: account });
};
async function person(t, name, { games = 1, joined = false } = {}) {
  const reg = userStore(t.env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name });
  await t.env.DB.batch(reg.statements);
  const who = { name, userId: reg.userId, publicId: reg.publicId, cookie: (await issueSession(t.env, reg.userId)).split(';')[0], games: [] };
  who.csrf = (await (await raw(t, who, '/api/auth/session')).json()).csrf;
  t.db.prepare('UPDATE user_profiles SET display_name = ? WHERE user_id = ?').run(name, who.userId);
  for (let i = 0; i < games; i++) {
    who.games.push(++nextAccount);
    await link(t, who, nextAccount);
  }
  if (joined) await done(t, who, { stats: 'friends', leaderboard: 'public' });
  return who;
}
// Ready sums for a game: per window [battles, wins, damage, wn8].
function sums(t, account, windows, fields = {}) {
  const row = { edition: EDITION, day: dayOf(live()), stale: 0, last_ts: live() - 3600, ...fields };
  for (const [w, [battles, wins, damage, wn8]] of Object.entries(windows)) Object.assign(row, { [w + '_battles']: battles, [w + '_wins']: wins, [w + '_damage']: damage, [w + '_wn8']: wn8 });
  const keys = Object.keys(row);
  t.db.prepare(`INSERT OR REPLACE INTO game_ratings(account_id, game_id, ${keys.join(',')})
    SELECT account_id, id, ${keys.map(() => '?').join(',')} FROM game_accounts WHERE account_id = ?`).run(...Object.values(row), account);
}
const same = (values) => ({ d7: values, d30: values, b100: values });
function battles(t, account, n, fields = {}) {
  const r = { tank_id: TANKS[0], ts: live() - 60, battles: n, wins: Math.floor(n / 2), losses: 0, damage: 1000 * n, spotted: n, frags: n, def: 0, survived: 0, xp: 500 * n,
    detected_at: live(), source: 'api', status: 'final', ...fields, account_id: account };
  t.db.prepare(`INSERT INTO records(${Object.keys(r).join(',')}) VALUES (${Object.keys(r).map(() => '?').join(',')})`).run(...Object.values(r));
  t.db.prepare('UPDATE players SET rec_records = rec_records + 1 WHERE account_id = ?').run(account);
}

// Twelve players. Per window: battles, winrate, average damage, WN8.
const PLAYERS = {
  Ann: { d7: [50, 50, 1000, 1000], d30: [200, 55, 2000, 2500], b100: [100, 51, 1500, 1500] },
  Bob: { d7: [49, 100, 9000, 9000], d30: [100, 60, 1500, 2500], b100: [100, 51, 1600, 1400] }, // one battle short of d7
  Cid: { d7: [60, 50, 1100, 2000], d30: [150, 52, 2500, 3000], b100: [100, 49, 1600, null] },
  Dan: { d7: [70, 40, 1200, null], d30: [120, 50, 1800, null], b100: [99, 100, 9000, 9000] }, // only tanks without expected values; short of b100
  Eva: { d7: [80, 60, 900, 1500], d30: [99, 100, 4000, 4500], b100: [100, 70, 3000, 3300] }, // short of d30
  Fay: { d7: [0, 0, 0, null], d30: [300, 50, 1200, 900], b100: [100, 30, 700, 200] },
  Gus: { d7: [90, 80, 5000, 5000], d30: [500, 65, 3000, 3500], b100: [100, 80, 5000, 5000] }, // last battle too long ago
  Hal: { d7: [55, 60, 1200, 2000], d30: [100, 48, 1500, 1400], b100: [100, 51, 1500, 1500] },
  Ida: { d7: [100, 55, 800, 500], d30: [250, 52, 1700, 2500], b100: [100, 60, 2000, 1900] },
  Jan: { d7: [50, 20, 500, 100], d30: [130, 40, 1000, 600], b100: [40, 90, 6000, 6000] },
  Kay: null, // never counted
  Leo: { d7: [75, 40, 1300, 2200], d30: [400, 57, 2200, 2100], b100: [100, 49, 900, 800] },
};
const PLACES = {
  d7: {
    wn8: '1 Leo, 2 Cid, 2 Hal, 4 Eva, 5 Ann, 6 Ida, 7 Jan',
    winrate: '1 Eva, 1 Hal, 3 Ida, 4 Ann, 4 Cid, 6 Dan, 6 Leo, 8 Jan',
    damage: '1 Leo, 2 Dan, 2 Hal, 4 Cid, 5 Ann, 6 Eva, 7 Ida, 8 Jan',
    battles: '1 Ida, 2 Eva, 3 Leo, 4 Dan, 5 Cid, 6 Hal, 7 Ann, 7 Jan',
  },
  d30: {
    wn8: '1 Cid, 2 Ann, 2 Bob, 2 Ida, 5 Leo, 6 Hal, 7 Fay, 8 Jan',
    winrate: '1 Bob, 2 Leo, 3 Ann, 4 Cid, 4 Ida, 6 Dan, 6 Fay, 8 Hal, 9 Jan',
    damage: '1 Cid, 2 Leo, 3 Ann, 4 Dan, 5 Ida, 6 Bob, 6 Hal, 8 Fay, 9 Jan',
    battles: '1 Leo, 2 Fay, 3 Ida, 4 Ann, 5 Cid, 6 Jan, 7 Dan, 8 Bob, 8 Hal',
  },
  b100: {
    wn8: '1 Eva, 2 Ida, 3 Ann, 3 Hal, 5 Bob, 6 Leo, 7 Fay',
    winrate: '1 Eva, 2 Ida, 3 Ann, 3 Bob, 3 Hal, 6 Cid, 6 Leo, 8 Fay',
    damage: '1 Eva, 2 Ida, 3 Bob, 3 Cid, 5 Ann, 5 Hal, 7 Leo, 8 Fay',
    battles: '1 Ann, 1 Bob, 1 Cid, 1 Eva, 1 Fay, 1 Hal, 1 Ida, 1 Leo',
  },
};

test('twelve players: the places known beforehand, for every window and sort, and the own row of each', async (ctx) => {
  const t = await setup();
  const people = {};
  for (const [name, windows] of Object.entries(PLAYERS)) {
    const who = people[name] = await person(t, name, { joined: true });
    // Kay's battles cannot be counted: there is no place left in the budget of the viewer below.
    if (windows) sums(t, who.games[0], Object.fromEntries(Object.entries(windows).map(([w, [n, rate, damage, wn8]]) => [w, [n, (n * rate) / 100, n * damage, wn8]])),
      { last_ts: live() - (name === 'Gus' ? 30 * DAY + 60 : 29 * DAY) });
  }
  t.db.prepare('UPDATE players SET rec_records = 5000 WHERE account_id = ?').run(people.Kay.games[0]);
  const viewer = await person(t, 'Zoe');
  const c = await counter(t.env, 'reads_open:user', viewer.userId);
  t.db.prepare('INSERT INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start + 3600, c.max);
  const wait = globalThis.setTimeout;
  ctx.mock.method(globalThis, 'setTimeout', (f) => wait(f, 0)); // a request waits for its place
  const byId = (a, b) => (people[a].publicId < people[b].publicId ? -1 : 1);
  for (const window of Object.keys(WINDOWS)) for (const sort of SORTS) {
    const { json } = await board(t, viewer, window, sort);
    const where = `${window} ${sort}`;
    const wanted = PLACES[window][sort].split(', ').map((x) => x.split(' ')).map(([place, name]) => [Number(place), name]);
    assert.deepEqual(json.rows.map((r) => [r.place, r.name]), wanted.sort((a, b) => a[0] - b[0] || byId(a[1], b[1])), where);
    assert.deepEqual([json.joined, json.you, json.minimum, json.updating], [false, null, WINDOWS[window], true], where);
    for (const r of json.rows) {
      const [n, rate, damage, wn8] = PLAYERS[r.name][window];
      assert.deepEqual([r.battles, r.wn8, r.you], [n, wn8, false], where);
      assert.ok(Math.abs(r.winrate - rate) < 1e-9 && Math.abs(r.damage - damage) < 1e-9, where);
    }
  }
  // What each of them sees of the own row, with a place or without one.
  t.db.prepare('DELETE FROM auth_limits').run();
  for (const window of Object.keys(WINDOWS)) for (const sort of SORTS) for (const name of ['Ann', 'Bob', 'Dan', 'Eva', 'Gus', 'Kay']) {
    const { json } = await board(t, people[name], window, sort);
    const place = Number(PLACES[window][sort].split(', ').map((x) => x.split(' ')).find(([, n]) => n === name)?.[0] ?? 0) || null;
    const where = `${name} ${window} ${sort}`;
    assert.deepEqual([json.joined, json.you.place, json.you.name, json.you.you], [true, place, name, true], where);
    assert.deepEqual(json.rows.filter((r) => r.you), place ? [json.you] : [], where);
    assert.equal(json.you.battles, name === 'Kay' ? 0 : PLAYERS[name][window][0], where);
  }
});

test('more than a hundred members: the first hundred, and the viewer with the right place behind them', async () => {
  const t = await setup();
  const me = await person(t, 'Me', { joined: true });
  const outside = await person(t, 'Out');
  const N = 'WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 130)';
  t.db.exec(`INSERT INTO users(id,public_id,status,created_at,updated_at) ${N} SELECT 'u'||i, printf('%08x-0000-4000-8000-000000000000',i), 'active', 1, 1 FROM n;
    UPDATE user_profiles SET display_name = 'N' || substr(user_id, 2) WHERE display_name IS NULL;
    INSERT INTO players(account_id,nickname,added_at) ${N} SELECT 90000+i, 'x', 1 FROM n;
    INSERT INTO game_accounts(id,user_id,region,account_id,slot,tracked_account_id,verified_at,created_at) ${N} SELECT 'g'||i, 'u'||i, 'eu', 90000+i, 1, 90000+i, 1, 1 FROM n;
    UPDATE user_privacy SET level = CASE category WHEN 'stats' THEN 'friends' ELSE 'public' END WHERE category IN ('stats','leaderboard') AND user_id LIKE 'u%' AND length(user_id) < 5`);
  // N1 has 5001 battles, N2 5002, ...: the last is first. Place 100 is shared by N31, N30 and N29.
  for (let i = 1; i <= 130; i++) sums(t, 90000 + i, same([i === 30 || i === 29 ? 5031 : 5000 + i, 2000, 1e6, 1000]));
  sums(t, me.games[0], same([5010, 2000, 1e6, 1000]));
  const { json } = await board(t, me, 'd30', 'battles');
  assert.equal(json.rows.length, 100);
  assert.deepEqual(json.rows.slice(0, 2).map((r) => [r.place, r.name]), [[1, 'N130'], [2, 'N129']]);
  assert.deepEqual(json.rows.slice(-2).map((r) => [r.place, r.name]), [[99, 'N32'], [100, 'N29']], 'the cut inside a tie follows the public id');
  assert.ok(json.rows.every((r) => !r.you));
  // 121 have more battles, and N10 as many.
  assert.deepEqual([json.you.place, json.you.battles, json.joined], [121, 5010, true]);
  sums(t, me.games[0], same([5031, 2000, 1e6, 1000]));
  assert.equal((await board(t, me, 'd30', 'battles')).json.you.place, 100, 'the place of the tie, inside the hundred or not');
  // Nobody is told how many there are.
  const seen = await board(t, outside, 'd30', 'battles');
  assert.deepEqual([seen.json.rows.length, seen.json.you, seen.json.joined], [100, null, false]);
  assert.ok(!/13[0-9](?![0-9])/.test(steady(JSON.stringify({ ...seen.json, rows: [] }))));
  assert.deepEqual(await watched(t, me), []);
});
async function watched(t, who) {
  const { scans } = watchStatements(t);
  for (const w of Object.keys(WINDOWS)) await board(t, who, w, 'damage');
  // The members are a scan of their own small index.
  return scans().filter((line) => !/privacy_board/.test(line));
}

test('the request: parameters from fixed lists only, a session, and the limits of the other readings', async (ctx) => {
  const time = live();
  ctx.mock.method(Date, 'now', () => time * 1000);
  const t = await setup();
  const who = await person(t, 'Ann', { joined: true });
  const ask = async (query, viewer = who) => { const r = await raw(t, viewer, '/api/me/ratings/global' + query); return [r.status, (await r.json()).error ?? null, r.headers.get('Cache-Control')]; };
  for (const query of ['?window=d8', '?window=', '?sort=xp', '?sort=wn8%20DESC', '?sort=constructor', '?window=__proto__', '?window=D30', '?limit=5', '?window=d7&x=1', '?window=d7&window=d30', '?sort=wn8&sort=wn8']) {
    assert.deepEqual(await ask(query), [400, 'bad_request', 'private, no-store'], query);
  }
  const { json } = await board(t, who, 'd30', 'wn8');
  for (const query of ['', '?', '?window=d30', '?sort=wn8']) assert.deepEqual(await (await raw(t, who, '/api/me/ratings/global' + query)).json(), json);
  for (const path of ['?window=d7&sort=wn8', '?window=nonsense']) assert.deepEqual(await ask(path, null), [401, 'login_required', 'private, no-store']);
  assert.equal((await raw(t, who, '/api/me/ratings/global', { method: 'POST', body: {} })).status, 405);
  assert.equal((await raw(t, null, '/api/ratings/global')).status, 404);
  let last;
  for (let i = 0; i < 120; i++) last = await ask('');
  assert.deepEqual(last, [429, 'rate_limited', 'private, no-store']);
});

test('a used-up budget of the day shuts the door; without a place for a refresh the old numbers stay', async () => {
  const t = await setup();
  const ann = await person(t, 'Ann', { joined: true });
  battles(t, ann.games[0], 200);
  assert.deepEqual([(await board(t, ann)).json.updating, (await board(t, ann)).json.you.battles], [false, 200]);
  battles(t, ann.games[0], 50);
  t.db.prepare('UPDATE players SET rec_records = 5000 WHERE account_id = ?').run(ann.games[0]);
  const fill = async (name, later) => {
    const c = await counter(t.env, name, ann.userId);
    t.db.prepare('DELETE FROM auth_limits').run();
    t.db.prepare('INSERT INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start + later, c.max);
  };
  await fill('reads_open:user', 3600);
  const old = await board(t, ann);
  assert.deepEqual([old.json.updating, old.json.you.battles, old.json.rows.length], [true, 200, 1]);
  await fill('reads:user', 0);
  assert.equal((await board(t, ann)).json.updating, true, 'the refused refresh is how this isolate learns of it');
  assert.deepEqual((await board(t, ann, 'd30', 'wn8', 429)).json, { error: 'rate_limited' });
});

test('beyond half of the budget of the day only the own game is refreshed, and nothing else is refused', async (ctx) => {
  let time = dayOf(live()) + 43_200;
  ctx.mock.method(Date, 'now', () => time * 1000);
  const t = await setup();
  const ann = await person(t, 'Ann', { joined: true });
  const bob = await person(t, 'Bob', { joined: true });
  t.db.prepare(`INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at,accepted_at) VALUES (?,?,'accepted',?,5,5,5)`)
    .run(...[ann.userId, bob.userId].sort(), ann.userId);
  for (const p of [ann, bob]) battles(t, p.games[0], 200);
  const stale = (p) => t.db.prepare('SELECT stale FROM game_ratings WHERE account_id = ?').get(p.games[0])?.stale;
  const again = () => { t.db.prepare('UPDATE game_ratings SET stale = 1').run(); t.env.DB = { ...t.env.DB }; }; // another isolate
  const used = async (daily, open = 0) => {
    t.db.prepare('DELETE FROM auth_limits').run();
    for (const [name, hits] of [['reads:user', daily], ['reads_open:user', open]]) {
      const c = await counter(t.env, name, ann.userId);
      if (hits) t.db.prepare('INSERT INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start, hits);
    }
  };
  const ask = async (path) => { const r = await raw(t, ann, '/api/me/' + path); assert.equal(r.status, 200, path); return r.json(); };
  await board(t, ann);
  for (const path of ['ratings/global', 'ratings/friends', 'social/friends/' + bob.publicId]) {
    // One row below the half everybody is refreshed; what is taken by others at the same moment counts.
    for (const [daily, open, others] of [[HALF - 1, 0, true], [HALF, 0, false], [HALF - 1000, 1000, false], [HALF - 1000, 999, true]]) {
      await used(daily, open);
      again();
      const where = `${path} ${daily} ${open}`;
      assert.equal((await ask(path)).updating, !others, where);
      assert.deepEqual([stale(ann), stale(bob)], [0, others ? 0 : 1], where);
    }
  }
  // The day is not over for anything else, also for reading a long history, and past the half a
  // request looks for the own game only, whichever isolate it meets.
  await used(HALF);
  again();
  await ask('ratings/global');
  t.db.prepare('UPDATE players SET rec_records = 5000 WHERE account_id = ?').run(ann.games[0]);
  assert.equal((await ask(`stats?game=${ann.games[0]}&n=5000`)).battles, 200);
  await ask('ratings/global'); // the changed counter made the own row old
  const statements = [];
  const { prepare } = t.env.DB;
  t.env.DB = { ...t.env.DB, prepare: (sql) => { statements.push(sql); return prepare(sql); } };
  for (const path of ['ratings/global', 'ratings/friends', 'social/friends/' + bob.publicId]) assert.equal((await ask(path)).updating, true);
  assert.ok(statements.length && !statements.some((sql) => /INSERT INTO (auth_limits|game_ratings)|FROM records/.test(sql)), 'no second look and no place asked for');
  battles(t, ann.games[0], 1);
  await ask('ratings/global');
  assert.deepEqual([stale(ann), stale(bob)], [0, 1]);
  // The next day starts anew.
  time += DAY;
  t.db.prepare('UPDATE sessions SET last_seen_at = ?1, issued_at = ?1, expires_at = ?1 + 86400').run(time);
  assert.equal((await ask('ratings/global')).updating, false);
});

// --- consent ----------------------------------------------------------------------------------

// Everything the request could have written, except the session that was seen.
const snapshot = (t) => JSON.stringify(t.db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'sessions' ORDER BY name").all()
  .map(({ name }) => [name, t.db.prepare(`SELECT * FROM "${name}"`).all()]));

test('the consent: every row of the table of the plan, and a refusal writes nothing at all', async () => {
  const cases = [
    // stats before, name, request, answer, stats and leaderboard after
    ['friends', true, { leaderboard: 'public' }, 200, 'friends', 'public'],
    ['private', true, { stats: 'friends', leaderboard: 'public' }, 200, 'friends', 'public'],
    ['private', true, { leaderboard: 'public', stats: 'friends' }, 200, 'friends', 'public'],
    ['private', true, { leaderboard: 'public' }, 'stats_required'],
    ['friends', true, { stats: 'private', leaderboard: 'public' }, 'stats_required'],
    ['private', true, { stats: 'private', leaderboard: 'public', games: 'friends' }, 'stats_required'],
    ['friends', false, { leaderboard: 'public' }, 'profile_name_required'],
    ['private', false, { stats: 'friends', leaderboard: 'public', profile: 'friends' }, 'profile_name_required'],
    ['private', false, { leaderboard: 'public' }, 'stats_required'],
    ['friends', true, { leaderboard: 'friends' }, 'level_unavailable'],
    ['friends', true, { stats: 'public', leaderboard: 'public' }, 'level_unavailable'],
    ['friends', true, { stats: 'private' }, 200, 'private', 'private'],
    ['joined', true, { stats: 'private' }, 200, 'private', 'private'],
    // Together with an opening the request takes another way through the limits.
    ['joined', true, { stats: 'private', games: 'friends' }, 200, 'private', 'private'],
    ['joined', true, { profile: 'friends', stats: 'private', friends: 'friends' }, 200, 'private', 'private'],
    ['joined', true, { games: 'friends' }, 200, 'friends', 'public'],
  ];
  for (const [stats, named, request, answer, statsAfter, boardAfter] of cases) {
    const t = await setup();
    const who = await person(t, 'Ann');
    if (stats === 'friends') await done(t, who, { stats });
    if (stats === 'joined') await done(t, who, { stats: 'friends', leaderboard: 'public' });
    if (!named) await done(t, who, { display_name: null }, 'profile');
    t.db.prepare('DELETE FROM audit_logs').run();
    const before = snapshot(t);
    const label = JSON.stringify([stats, named, request]);
    if (answer === 200) {
      await done(t, who, request);
      assert.deepEqual([level(t, who, 'stats'), level(t, who)], [statsAfter, boardAfter], label);
      assert.equal(t.db.prepare("SELECT count(*) n FROM audit_logs WHERE action = 'privacy_update'").get().n, 1, label);
      assert.equal((await board(t, who)).json.joined, boardAfter === 'public', label);
      const repeated = snapshot(t);
      await done(t, who, request);
      assert.equal(snapshot(t), repeated, 'a repeat writes nothing ' + label);
    } else {
      assert.deepEqual(await patch(t, who, request), [409, answer], label);
      assert.equal(snapshot(t), before, label);
      assert.equal((await board(t, who)).json.joined, false, label);
    }
  }
});

test('the condition stands in the write: what another request closed after the first look is not joined', async () => {
  for (const [close, reason] of [["UPDATE user_privacy SET level = 'private' WHERE category = 'stats'", 'stats_required'], ['UPDATE user_profiles SET display_name = NULL', 'profile_name_required']]) {
    const t = await setup();
    const who = await person(t, 'Ann');
    await done(t, who, { stats: 'friends' });
    const { DB } = t.env;
    t.env.DB = { ...DB, batch: async (list) => {
      if (/INSERT INTO user_privacy/.test(list[0].sql)) t.db.exec(close);
      return DB.batch(list);
    } };
    assert.deepEqual(await patch(t, who, { leaderboard: 'public', games: 'friends' }), [409, reason]);
    t.env.DB = DB;
    assert.deepEqual([level(t, who), level(t, who, 'games')], ['private', 'private'], 'nothing of the request is written');
  }
  // The other way round: closing the statistics takes back a consent that came after the first look.
  const t = await setup();
  const who = await person(t, 'Ann');
  await done(t, who, { stats: 'friends' });
  const { DB } = t.env;
  t.env.DB = { ...DB, batch: async (list) => {
    if (/INSERT INTO user_privacy/.test(list[0].sql)) t.db.exec("UPDATE user_privacy SET level = 'public' WHERE category = 'leaderboard'");
    return DB.batch(list);
  } };
  await done(t, who, { stats: 'private' });
  assert.deepEqual([level(t, who, 'stats'), level(t, who)], ['private', 'private']);
});

test('closing is never stopped by a limit, joining is counted as an opening', async () => {
  const t = await setup();
  const who = await person(t, 'Ann', { joined: true });
  const spent = async (...limits) => {
    t.db.prepare('DELETE FROM auth_limits').run();
    t.env.DB = { ...t.env.DB }; // another isolate, which remembers nothing
    for (const name of limits) {
      const c = await counter(t.env, name, who.userId);
      t.db.prepare('INSERT INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start, c.max);
    }
  };
  await spent('profile:user', 'daily:user', 'privacy_open:user', 'reads:user');
  await done(t, who, { leaderboard: 'private' });
  assert.equal(level(t, who), 'private');
  await spent('privacy_open:user');
  assert.deepEqual(await patch(t, who, { leaderboard: 'public' }), [429, 'rate_limited']);
  await spent();
  await done(t, who, { leaderboard: 'public' });
  await spent('profile:user', 'daily:user', 'privacy_open:user', 'reads:user');
  await done(t, who, { stats: 'private' });
  assert.deepEqual([level(t, who, 'stats'), level(t, who)], ['private', 'private']);
});

test('what the settings form may offer does not name the level, and the answer tells the truth about it', async () => {
  const t = await setup();
  const who = await person(t, 'Ann', { joined: true });
  const row = (json) => json.categories.find((c) => c.category === 'leaderboard');
  assert.deepEqual(row(await (await raw(t, who, '/api/me/privacy')).json()), { category: 'leaderboard', level: 'public', allowed: ['private'] });
  const res = await raw(t, who, '/api/me/privacy', { method: 'PATCH', body: { games: 'friends' } });
  assert.equal(row(await res.json()).level, 'public', 'another row changes nothing in it');
});

// --- who is in the table ------------------------------------------------------------------------

// Ann first, Bob second, Cid third.
async function three() {
  const t = await setup();
  const [ann, bob, cid] = [await person(t, 'Ann', { joined: true }), await person(t, 'Bob', { games: 2, joined: true }), await person(t, 'Cid', { joined: true })];
  const viewer = await person(t, 'Vic');
  sums(t, ann.games[0], same([200, 100, 3e5, 3000]));
  sums(t, bob.games[0], same([200, 100, 2e5, 2000]));
  sums(t, bob.games[1], same([200, 100, 1e5, 500]));
  sums(t, cid.games[0], same([200, 100, 1e5, 1000]));
  const table = async () => (await board(t, viewer)).json.rows.map((r) => `${r.place} ${r.name} ${r.wn8}`).join(', ');
  assert.equal(await table(), '1 Ann 3000, 2 Bob 2000, 3 Cid 1000');
  return { t, ann, bob, cid, viewer, table };
}
const WITHOUT_BOB = '1 Ann 3000, 2 Cid 1000';

test('every way out works from the next request on, and leaves no gap', async () => {
  const back = async ({ t, bob, table }, way) => {
    assert.equal(await table(), WITHOUT_BOB, way);
    return (await board(t, bob)).json;
  };
  let w = await three();
  await done(w.t, w.bob, { leaderboard: 'private' });
  let own = await back(w, 'leaving');
  assert.deepEqual([own.joined, own.you], [false, null]);

  w = await three();
  await done(w.t, w.bob, { stats: 'private' });
  await back(w, 'closed statistics');
  await done(w.t, w.bob, { stats: 'friends' });
  own = await back(w, 'open again, without a new consent');
  assert.equal(own.joined, false);

  for (const cleared of [null, '', '   ']) {
    w = await three();
    await done(w.t, w.bob, { display_name: cleared }, 'profile');
    assert.equal(level(w.t, w.bob), 'private');
    await back(w, 'cleared name');
    // Neither the nickname that fills an empty name nor a new name brings the consent back.
    for (const game of w.bob.games) await unlink(w.t, w.bob, game);
    await link(w.t, w.bob, w.bob.games[0]);
    sums(w.t, w.bob.games[0], same([200, 100, 2e5, 2000]));
    assert.equal(w.t.db.prepare('SELECT display_name n FROM user_profiles WHERE user_id = ?').get(w.bob.userId).n, 'Nick' + w.bob.games[0]);
    await back(w, 'the nickname');
    await done(w.t, w.bob, { display_name: 'Bob' }, 'profile');
    own = await back(w, 'a new name');
    assert.equal(own.joined, false);
  }

  w = await three();
  w.t.db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(w.bob.userId);
  assert.equal(await w.table(), WITHOUT_BOB, 'inactive');

  // Another main account: its own numbers. Unlinked: the second one takes over, then nobody is left.
  w = await three();
  await post(w.t, w.bob, '/api/auth/games/primary', { region: 'eu', account_id: w.bob.games[1] });
  assert.equal(await w.table(), '1 Ann 3000, 2 Cid 1000, 3 Bob 500');
  await unlink(w.t, w.bob, w.bob.games[1]);
  assert.equal(await w.table(), '1 Ann 3000, 2 Bob 2000, 3 Cid 1000');
  await unlink(w.t, w.bob, w.bob.games[0]);
  own = await back(w, 'nothing linked');
  assert.deepEqual([own.joined, own.you], [true, null], 'the consent can still be taken back');
  // Somebody else links the account: neither Bob's name nor Bob's numbers.
  const dan = await person(w.t, 'Dan', { games: 0, joined: true });
  await link(w.t, dan, w.bob.games[0]);
  assert.equal(await w.table(), WITHOUT_BOB);
  own = (await board(w.t, dan)).json;
  assert.deepEqual([own.joined, own.you.place, own.you.battles], [true, null, 0]);
});

test('another name changes the name, not the consent', async () => {
  const w = await three();
  await done(w.t, w.bob, { display_name: 'Robert', bio: 'x' }, 'profile');
  assert.equal(await w.table(), '1 Ann 3000, 2 Robert 2000, 3 Cid 1000');
  await done(w.t, w.bob, { bio: '' }, 'profile');
  assert.equal(level(w.t, w.bob), 'public');
});

test('reading checks every condition itself, also for a pair the consent would never write', async () => {
  for (const break_ of ["UPDATE user_privacy SET level = 'private' WHERE category = 'stats' AND user_id = ?", "DELETE FROM user_privacy WHERE category = 'stats' AND user_id = ?",
    'UPDATE user_profiles SET display_name = NULL WHERE user_id = ?', "UPDATE user_privacy SET level = 'friends' WHERE category = 'leaderboard' AND user_id = ?",
    "UPDATE users SET status = 'suspended' WHERE id = ?"]) {
    const w = await three();
    w.t.db.prepare(break_).run(w.bob.userId);
    w.t.db.prepare('UPDATE game_ratings SET stale = 1').run();
    assert.ok(!(await w.table()).includes('Bob'), break_);
    assert.equal(w.t.db.prepare('SELECT stale FROM game_ratings WHERE account_id = ?').get(w.bob.games[0]).stale, 1, 'and is not computed: ' + break_);
    if (!break_.includes('suspended')) assert.deepEqual([(await board(w.t, w.bob)).json.joined, (await board(w.t, w.bob)).json.you], [false, null], break_);
  }
});

test('the viewer suspended after the session was checked gets nothing', async () => {
  const w = await three();
  const { DB } = w.t.env;
  w.t.env.DB = { ...DB, batch: async (list) => { w.t.db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(w.viewer.userId); return DB.batch(list); } };
  assert.deepEqual((await board(w.t, w.viewer, 'd30', 'wn8', 401)).json, { error: 'login_required' });
});

test('a block changes no byte of the table, for either side', async (ctx) => {
  const w = await three();
  const time = live() + 1;
  ctx.mock.method(Date, 'now', () => time * 1000);
  const other = await person(w.t, 'Ula');
  const before = (await board(w.t, w.viewer)).bytes;
  assert.equal((await board(w.t, other)).bytes, before);
  const annBefore = (await board(w.t, w.ann)).bytes;
  assert.ok((await raw(w.t, w.ann, '/api/me/blocks/' + w.viewer.publicId, { method: 'PUT', body: {} })).ok);
  assert.ok((await raw(w.t, w.viewer, '/api/me/blocks/' + w.bob.publicId, { method: 'PUT', body: {} })).ok);
  assert.equal(w.t.db.prepare('SELECT count(*) n FROM user_blocks').get().n, 2);
  assert.equal((await board(w.t, w.viewer)).bytes, before);
  assert.equal((await board(w.t, other)).bytes, before);
  assert.equal((await board(w.t, w.ann)).bytes, annBefore);
});

test('the answer names no account, no id and no relation', async () => {
  const w = await three();
  battles(w.t, w.ann.games[0], 200);
  for (const who of [w.ann, w.viewer]) {
    const { bytes, json } = await board(w.t, who);
    assert.equal(json.rows.length, 3);
    for (const p of [w.ann, w.bob, w.cid]) {
      for (const secret of [p.userId, p.publicId, 'Nick' + p.games[0]]) assert.ok(!bytes.includes(secret));
      assert.doesNotMatch(bytes, new RegExp(`(?<![\\d.])${p.games[0]}(?![\\d.])`));
    }
    assert.doesNotMatch(bytes, /public_id|relation|friend|last_ts|"day"/);
  }
});

// --- the refresh -----------------------------------------------------------------------------------

test('a member counted for the first time and the record on the border: 100 battles are 100', async () => {
  const t = await setup();
  const ann = await person(t, 'Ann', { joined: true });
  battles(t, ann.games[0], 22);
  battles(t, ann.games[0], 135, { ts: live() - 5000 }); // 78 of them count
  assert.ok(22 + 135 * (78 / 135) < 100, 'a sum of shares would miss the minimum by its last digit');
  const { json } = await board(t, ann, 'b100', 'battles');
  assert.deepEqual([json.updating, json.rows.length, json.you.place, json.you.battles], [false, 1, 1, 100]);
});

test('what is refreshed: the viewer, then in turn the shown places and those counted longest ago', async () => {
  const t = await setup();
  const people = [];
  for (let i = 0; i < 24; i++) people.push(await person(t, 'P' + String(i).padStart(2, '0'), { joined: true }));
  const me = people[12]; // neither shown nor waiting longest
  // P00 to P09 have places, the others too few battles. The later the number, the longer ago.
  people.forEach((p, i) => {
    battles(t, p.games[0], i < 10 ? 200 : 5);
    sums(t, p.games[0], same([i < 10 ? 200 : 5, 1, 1e5, 3000 - i]), { stale: 1, day: dayOf(live()) - i * DAY, edition: 'old' });
  });
  const fresh = () => t.db.prepare('SELECT u.display_name n FROM game_ratings r JOIN game_accounts g ON g.id = r.game_id JOIN user_profiles u ON u.user_id = g.user_id WHERE r.stale = 0').all().map((r) => r.n).sort();
  const first = await board(t, me);
  assert.equal(first.json.updating, true);
  assert.equal(first.json.rows.length, 10, 'nobody disappears while waiting');
  const turns = ['P12', 'P09', 'P23', 'P08', 'P22', 'P07', 'P21', 'P06', 'P20'];
  assert.deepEqual(fresh(), turns.slice(0, MAX_GAMES).sort());
  // An outsider does not refresh the own row, and is told nothing about it.
  const vic = await person(t, 'Vic');
  battles(t, vic.games[0], 200);
  let requests = 0;
  for (let updating = true; updating; requests++) ({ json: { updating } } = await board(t, vic));
  assert.equal(requests, Math.ceil((24 - MAX_GAMES) / MAX_GAMES), 'everybody is reached');
  assert.equal(fresh().length, 24);
  assert.equal(t.db.prepare('SELECT count(*) n FROM game_ratings WHERE account_id = ?').get(vic.games[0]).n, 0);
});

test('a consent taken back during the refresh: the answer is read again after it', async () => {
  for (const [name, request, path] of [['closed', { stats: 'private' }], ['left', { leaderboard: 'private' }], ['nameless', { display_name: null }, 'profile']]) for (const step of [/INSERT INTO game_ratings/, /UPDATE game_ratings/]) {
    const w = await three();
    w.t.db.prepare('UPDATE game_ratings SET stale = 1').run();
    for (const p of [w.ann, w.bob, w.cid]) battles(w.t, p.games[0], 200);
    const { DB } = w.t.env;
    let taken = false;
    w.t.env.DB = { ...DB, batch: async (list) => {
      if (!taken && step.test(list[0].sql)) {
        taken = true;
        w.t.env.DB = DB;
        await done(w.t, w.bob, request, path);
      }
      return DB.batch(list);
    } };
    const { bytes, json } = await board(w.t, w.viewer);
    assert.ok(taken, name);
    assert.deepEqual([names({ json }).sort(), bytes.includes('Bob')], [['Ann', 'Cid'], false], name);
  }
});

// --- the cron step ----------------------------------------------------------------------------------

const quiet = async (work) => {
  const { log, error } = console;
  const errors = [];
  console.log = () => {};
  console.error = (...args) => errors.push(args);
  try { await work(); } finally { Object.assign(console, { log, error }); }
  return errors;
};
const cronRow = (t) => JSON.parse(t.db.prepare("SELECT value FROM meta WHERE key = 'rating_cron'").get()?.value ?? 'null');
const staleCount = (t) => t.db.prepare('SELECT count(*) n FROM game_ratings WHERE stale = 1').get().n;

test('the cron step is off by default, and without it the poll sends the same statements', async () => {
  const t = await setup();
  for (let i = 0; i < 3; i++) battles(t, (await person(t, 'P' + i, { joined: true })).games[0], 200);
  t.env.POLL_ACCOUNTS = '999999'; // nobody to ask WG about
  const run = async (extra) => {
    const seen = [];
    const wrap = (sql, inner) => ({ sql, inner, bind: (...args) => wrap(sql, inner.bind(...args)), ...Object.fromEntries(['all', 'first', 'run'].map((how) => [how, (...args) => { seen.push(sql); return inner[how](...args); }])) });
    const DB = { ...t.env.DB, prepare: (sql) => wrap(sql, t.env.DB.prepare(sql)), batch: (list) => { seen.push(...list.map((s) => s.sql)); return t.env.DB.batch(list.map((s) => s.inner)); } };
    await quiet(() => poll({ ...t.env, DB, ...extra }, live()));
    return seen;
  };
  const off = await run({});
  assert.ok(off.length >= 2 && !off.some((sql) => /rating|user_privacy/.test(sql)));
  for (const extra of [{ RATING_CRON: 'disabled' }, { RATING_CRON: '1' }, { RATING_CRON: 'enabled', USER_CORE: undefined }]) assert.equal((await run(extra)).length, off.length);
  assert.equal(cronRow(t), null);
  const on = await run({ RATING_CRON: 'enabled' });
  assert.deepEqual(on.slice(0, off.length), off, 'the poll itself comes first and unchanged');
  assert.equal(t.db.prepare('SELECT count(*) n FROM game_ratings WHERE stale = 0').get().n, 3);
});

test('the cron step computes a pack of members, those counted longest ago, and nobody else', async () => {
  const t = await setup();
  const env = { ...t.env, RATING_CRON: 'enabled' };
  const people = [];
  for (let i = 0; i < 8; i++) {
    const p = await person(t, 'P' + i, { joined: i !== 7 }); // the last, and the longest ago, is no member
    battles(t, p.games[0], 200);
    sums(t, p.games[0], same([1, 1, 1, 1]), { stale: 1, day: dayOf(live()) - i * DAY });
    people.push(p);
  }
  const spent = [];
  const step = (time = live()) => refreshMembers(env, time, (n) => spent.push(n));
  assert.deepEqual(await quiet(step), []);
  assert.deepEqual(people.map((p) => t.db.prepare('SELECT stale FROM game_ratings WHERE account_id = ?').get(p.games[0]).stale), people.map((_, i) => Number(i === 7 || i < 7 - MAX_GAMES)));
  assert.ok(spent[0] >= 5);
  assert.ok(7 <= 2 * MAX_GAMES);
  await quiet(step);
  assert.equal(staleCount(t), 1);
  // Nothing to do: the next search waits ten minutes.
  await quiet(step);
  const rest = cronRow(t);
  assert.ok(rest.next > live() + 500);
  t.db.prepare('UPDATE game_ratings SET stale = 1').run();
  await quiet(step);
  assert.deepEqual([staleCount(t), cronRow(t)], [8, rest]);
  await quiet(() => step(live() + 601));
  assert.equal(staleCount(t), 8 - MAX_GAMES);
});

test('the cron step has a budget of rows for a day, and a run that dies keeps its place', async () => {
  const t = await setup();
  const env = { ...t.env, RATING_CRON: 'enabled' };
  const ann = await person(t, 'Ann', { joined: true });
  battles(t, ann.games[0], 200);
  const midnight = dayOf(live()) + 5 * DAY;
  const step = (time) => refreshMembers(env, time, () => {});
  const { DB } = t.env;
  env.DB = { ...DB, batch: async () => { throw new Error('D1_ERROR'); } };
  const errors = await quiet(async () => { for (let i = 0; i < 60; i++) await step(midnight + i * 60); });
  assert.ok(errors.length > 5 && errors.length < 20, `${errors.length} runs`);
  assert.ok(cronRow(t).rows >= ROWS_A_DAY && cronRow(t).rows < 1.1 * ROWS_A_DAY);
  env.DB = DB;
  await quiet(() => step(midnight + 86_000));
  assert.equal(t.db.prepare('SELECT count(*) n FROM game_ratings WHERE stale = 0').get().n, 0, 'nothing more today');
  await quiet(() => step(midnight + DAY));
  assert.equal(t.db.prepare('SELECT count(*) n FROM game_ratings WHERE stale = 0').get().n, 1);
  assert.deepEqual([cronRow(t).day, cronRow(t).rows < 1000], [midnight + DAY, true], 'a new day, and only what was read');
});

test('a failure of the cron step harms neither the poll nor its log', async () => {
  const t = await setup();
  await person(t, 'Ann', { joined: true });
  t.env.POLL_ACCOUNTS = '999999';
  const { DB } = t.env;
  const broken = { ...DB, prepare: (sql) => { if (/rating_cron/.test(sql)) throw new Error('D1_ERROR'); return DB.prepare(sql); } };
  let summary;
  const errors = await quiet(async () => { summary = await poll({ ...t.env, DB: broken, RATING_CRON: 'enabled' }, live()); });
  assert.deepEqual(errors, [['rating step failed', 'Error']]);
  assert.deepEqual(summary.stats.errors, []);
  const stored = t.db.prepare("SELECT value FROM meta WHERE key = 'last_poll'").get().value;
  assert.doesNotMatch(stored, /rating|member/);
  // Too few subrequests left for this run: the step does nothing.
  await quiet(() => refreshMembers({ ...t.env, RATING_CRON: 'enabled' }, live(), () => { throw new Error('budget'); }));
  assert.equal(cronRow(t), null);
});
