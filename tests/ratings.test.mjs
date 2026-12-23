// The ready sums of ratings (worker/src/ratings.js) on the real SQL in node:sqlite. The oracle is
// what the owner sees: the answer of /api/me/stats summed by the site's summarize(), and numbers
// worked out by hand. The clock of the ratings is fixed, only links and sessions use the live one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../worker/src/index.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';
import { matchStatements } from '../worker/src/mod.js';
import { counter } from '../worker/src/auth/guard.js';
import { withReadBudget } from '../worker/src/auth/quota.js';
import { EDITION, MAX_GAMES, dayOf, isCurrent, refreshRatings } from '../worker/src/ratings.js';
import { summarize } from '../docs/js/wn8.js';
import { origin, setup } from './harness.mjs';

const expected = JSON.parse(readFileSync(new URL('../docs/data/expected.json', import.meta.url)));
const DAY = 86400;
// Far enough ahead that every battle of the windows lies after the links the test makes now.
const TODAY = dayOf(Math.floor(Date.now() / 1000)) + 40 * DAY;
const NOON = TODAY + DAY / 2;
const ACC = 500;
const WINDOWS = ['d7', 'd30', 'b100'];
const STORED = ['battles', 'wins', 'damage', 'spotted', 'frags', 'def', 'survived', 'xp', 'wn8'];
const TANKS = Object.keys(expected.data).slice(0, 12).map(Number);
const UNKNOWN_TANK = 999_999_999;
assert.ok(!expected.data[UNKNOWN_TANK]);

async function person(t, sub, accounts = []) {
  const store = userStore(t.env);
  const reg = store.registration({ provider: 'google', issuer: 'https://accounts.google.com', sub });
  await t.env.DB.batch(reg.statements);
  const who = { userId: reg.userId, cookie: (await issueSession(t.env, reg.userId)).split(';')[0] };
  for (const a of accounts) await link(t, who, a);
  return who;
}
const link = (t, who, accountId) => t.env.DB.batch(userStore(t.env).linkGame(who.userId, { provider: 'wg', region: 'eu', accountId, nickname: 'P' + accountId }));
const unlink = (t, account) => t.db.prepare('DELETE FROM game_accounts WHERE account_id=?').run(account);
const gameOf = (t, account) => ({ ...t.db.prepare('SELECT id, account_id, user_id FROM game_accounts WHERE account_id=?').get(account) });
const refresh = (t, account = ACC, time = NOON) => refreshRatings(t.env, null, [gameOf(t, account)], time);
const row = (t, account = ACC) => ({ ...t.db.prepare('SELECT * FROM game_ratings WHERE account_id=?').get(account) });
const current = (t, time = NOON, account = ACC) => t.db.prepare(`SELECT ${isCurrent('r', 1, 2)} ok FROM game_ratings r WHERE account_id = ?3`)
  .get(dayOf(time), EDITION, account).ok;

let arena = 5000;
// A record as the poll or the mod writes it. The poll counts it, so the trigger runs as well.
function battle(t, ts, fields = {}, account = ACC) {
  const r = { tank_id: TANKS[0], battles: 1, wins: 1, damage: 1000, spotted: 1, frags: 1, def: 0, survived: 1, xp: 500,
    detected_at: Math.floor(Date.now() / 1000), source: 'api', status: 'final', arena_unique_id: null, ...fields, account_id: account, ts };
  r.losses ??= r.battles - r.wins;
  if (r.source === 'mod') r.arena_unique_id ??= String(++arena);
  const keys = Object.keys(r);
  const { lastInsertRowid } = t.db.prepare(`INSERT INTO records(${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...Object.values(r));
  t.db.prepare('UPDATE players SET rec_records = rec_records + 1 WHERE account_id = ?').run(account);
  return Number(lastInsertRowid);
}

async function ownStats(t, who, query, account = ACC) {
  const res = await worker.fetch(new Request(`${origin}/api/me/stats?game=${account}&${query}`, { headers: { Cookie: who.cookie } }), t.env, {});
  assert.equal(res.status, 200);
  return summarize((await res.json()).tanks, expected.data);
}
function near(actual, wanted, label) {
  if (wanted === null || !Number.isFinite(wanted)) return assert.equal(actual, null, label);
  assert.ok(actual !== null && Math.abs(actual - wanted) <= 1e-6 * Math.max(1, Math.abs(wanted) / 1e6), `${label}: ${actual} instead of ${wanted}`);
}
// Every stored number equals what the owner reads for the same window.
async function sameAsOwn(t, who, time = NOON, account = ACC) {
  const to = dayOf(time) + DAY;
  const wanted = { d7: await ownStats(t, who, `from=${to - 7 * DAY}&to=${to}`, account),
    d30: await ownStats(t, who, `from=${to - 30 * DAY}&to=${to}`, account), b100: await ownStats(t, who, 'n=100', account) };
  const r = row(t, account);
  for (const w of WINDOWS) for (const c of STORED) near(r[`${w}_${c}`], wanted[w][c], `${w}_${c}`);
  return wanted;
}
// A repeatable sequence of numbers.
function random(seed) {
  let x = seed;
  return (n) => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor((x / 2147483648) * n); };
}

test('parity with the site: random histories give the numbers of the owner\'s own statistics to 1e-6', async () => {
  const t = await setup();
  for (const [i, count] of [[0, 40], [1, 260], [2, 700]]) {
    const account = 600 + i;
    const who = await person(t, 'random' + i, [account]);
    const pick = random(17 + i);
    for (let k = 0; k < count; k++) {
      const battles = pick(4) ? 1 : 2 + pick(5);
      const wins = pick(battles + 1);
      battle(t, NOON - pick(36 * DAY), { tank_id: pick(15) ? TANKS[pick(TANKS.length)] : UNKNOWN_TANK, battles, wins, damage: pick(3000) * battles,
        spotted: pick(5), frags: pick(4), def: pick(120), survived: pick(battles + 1), xp: pick(1500) * battles }, account);
    }
    assert.equal(await refresh(t, account), 1);
    const wanted = await sameAsOwn(t, who, NOON, account);
    assert.ok(wanted.d7.battles > 0 && wanted.d7.battles < wanted.d30.battles && wanted.d30.missingBattles > 0);
    assert.equal(row(t, account).b100_battles, Math.min(100, wanted.b100.battles));
    assert.equal(row(t, account).edition, EDITION);
  }
});

test('a reference set worked out by hand', async () => {
  const t = await setup();
  await person(t, 'u', [ACC]);
  // The site's table changes almost daily, so tank 1 gets round values for this test: 1000 damage,
  // 2 spots, 1 frag, 1 defence, 50 % wins. The module holds the same object.
  const site = (await import('../docs/data/expected.json', { with: { type: 'json' } })).default;
  const saved = site.data[1];
  site.data[1] = [1000, 2, 1, 1, 50];
  try {
    // Ten battles of 1000 damage, 2 spots, 1 frag, 1 defence, half of them won: every ratio is 1.
    for (let k = 0; k < 10; k++) battle(t, NOON - k * 60, { tank_id: 1, wins: k % 2, damage: 1000, spotted: 2, frags: 1, def: 1 });
    await refresh(t);
    // 980 + 210 + 155 + 75 + 145
    for (const w of WINDOWS) near(row(t)[w + '_wn8'], 1565, w);
    // Ten more of 3000 damage, 2 spots, 3 frags, no defence, all won. Averages: 2000, 2, 2, 0.5, 75 %.
    // Ratios 2, 1, 2, 0.5, 1.5. Corrected: damage 1.78/0.78 = 2.2820512820512822, frags 1.88/0.88 =
    // 2.1363636363636362, spots 1, defence 0.4/0.9 = 0.4444444444444444, wins 0.79/0.29 = 2.72 -> 1.8.
    // 980 * 2.28205128 + 210 * 2.28205128 * 2.13636364 + 155 * 2.13636364 + 75 * 0.44444444 * 2.13636364 + 145 * 1.8
    // = 2236.41025641 + 1023.81118881 + 331.13636364 + 71.21212121 + 261
    for (let k = 0; k < 10; k++) battle(t, NOON - 1000 - k * 60, { tank_id: 1, wins: 1, damage: 3000, spotted: 2, frags: 3, def: 0 });
    await refresh(t);
    const r = row(t);
    for (const w of WINDOWS) {
      near(r[w + '_wn8'], 3923.56993007, w);
      assert.deepEqual([r[w + '_battles'], r[w + '_wins'], r[w + '_damage'], r[w + '_frags']], [20, 15, 40000, 40]);
    }
  } finally {
    site.data[1] = saved;
  }
});

test('a tank without expected values counts as battles but not in WN8; no battles at all', async () => {
  const t = await setup();
  const who = await person(t, 'u', [ACC]);
  await refresh(t);
  let r = row(t);
  for (const w of WINDOWS) {
    assert.equal(r[w + '_battles'], 0);
    assert.equal(r[w + '_wn8'], null);
  }
  assert.deepEqual([r.d7_first, r.d30_first, r.last_ts, r.stale, r.day], [null, null, null, 0, TODAY]);
  await sameAsOwn(t, who);

  battle(t, NOON - 60, { tank_id: UNKNOWN_TANK, damage: 700 });
  await refresh(t);
  r = row(t);
  assert.deepEqual([r.d7_battles, r.d7_wins, r.d7_damage, r.d7_wn8, r.b100_wn8], [1, 1, 700, null, null]);
  battle(t, NOON - 30, { damage: 900 });
  await refresh(t);
  const only = summarize([{ tank_id: TANKS[0], battles: 1, wins: 1, damage: 900, spotted: 1, frags: 1, def: 0 }], expected.data).wn8;
  near(row(t).d7_wn8, only, 'WN8 of the known tank alone');
  assert.equal(row(t).d7_damage, 1600);
  await sameAsOwn(t, who);
});

test('the record on the border of 100 battles is taken in proportion', async () => {
  const t = await setup();
  const who = await person(t, 'u', [ACC]);
  for (let k = 0; k < 97; k++) battle(t, NOON - k, { damage: 100, wins: 0 });
  battle(t, NOON - 100, { battles: 4, wins: 2, damage: 8000, xp: 4000 }); // three of its four count
  battle(t, NOON - 200, { damage: 50_000 }); // the 102nd
  await refresh(t);
  const r = row(t);
  assert.deepEqual([r.b100_battles, r.b100_wins, r.b100_damage], [100, 1.5, 97 * 100 + 6000]);
  assert.deepEqual([r.d7_battles, r.d7_damage], [102, 97 * 100 + 8000 + 50_000]);
  await sameAsOwn(t, who);
});

test('windows are [from, to) of UTC days: one second before and after each border', async () => {
  const t = await setup();
  const who = await person(t, 'u', [ACC]);
  const to = TODAY + DAY;
  const at = [[to, 1], [to - 1, 2], [to - 7 * DAY, 4], [to - 7 * DAY - 1, 8], [to - 30 * DAY, 16], [to - 30 * DAY - 1, 32]];
  for (const [ts, damage] of at) battle(t, ts, { damage });
  for (const time of [TODAY, NOON, to - 1]) {
    await refresh(t, ACC, time);
    const r = row(t);
    assert.deepEqual([r.d7_damage, r.d30_damage, r.b100_damage], [2 + 4, 2 + 4 + 8 + 16, 63], String(time - TODAY));
    assert.deepEqual([r.d7_first, r.d30_first, r.last_ts, r.day], [to - 7 * DAY, to - 30 * DAY, to, TODAY]);
    await sameAsOwn(t, who, time);
  }
  // The same second one day later: the borders moved, so the row is not current any more.
  assert.equal(current(t, to - 1), 1);
  assert.equal(current(t, to), 0);
  await refresh(t, ACC, to);
  assert.deepEqual([row(t).d7_damage, row(t).d30_damage], [1 + 2, 1 + 2 + 4 + 8]);
  await sameAsOwn(t, who, to);
  // A record of several battles belongs to its own time as a whole.
  battle(t, to - 6 * DAY, { battles: 3, damage: 300 });
  await refresh(t, ACC, to);
  assert.equal(row(t).d7_damage, 303);
});

test('a matched battle counts at the time the mod sent, also over midnight', async () => {
  const t = await setup();
  const who = await person(t, 'u', [ACC]);
  const to = TODAY + DAY;
  const match = () => t.env.DB.batch(matchStatements(t.env.DB, ACC, Math.floor(Date.now() / 1000), true));
  // The API saw the battle ten seconds before midnight, the mod says it ended one minute after.
  battle(t, to - 10, { damage: 1234 });
  await refresh(t);
  assert.equal(row(t).d7_damage, 1234);
  battle(t, to + 60, { damage: 1234, source: 'mod', status: 'pending' });
  await match();
  assert.equal(current(t), 0, 'matching keeps the number of records but moves the battle');
  await refresh(t);
  assert.equal(row(t).d7_damage, 0);
  assert.equal(row(t).b100_damage, 1234);
  await sameAsOwn(t, who);
  // Nobody plays, nothing else changes the row, yet on the next day the battle is inside.
  assert.equal(current(t), 1);
  assert.equal(current(t, to + 3600), 0);
  await refresh(t, ACC, to + 3600);
  assert.equal(row(t).d7_damage, 1234);
  assert.equal(current(t, to + 6 * DAY), 1);
  assert.equal(current(t, to + 7 * DAY), 0);

  // The oldest day: the API time is inside the 7 days, the time of the mod is before them.
  battle(t, to - 7 * DAY + 5, { damage: 555 });
  await refresh(t);
  assert.equal(row(t).d7_damage, 555);
  battle(t, to - 7 * DAY - 5, { damage: 555, source: 'mod', status: 'pending' });
  await match();
  await refresh(t);
  assert.deepEqual([row(t).d7_damage, row(t).d30_damage], [0, 555]);
  await sameAsOwn(t, who);
});

test('the set of battles is the one the owner reads: B and confirmed C in; other owners, orphans, pending, unmatched out', async () => {
  const t = await setup();
  const a = await person(t, 'a');
  const b = await person(t, 'b');
  const past = Math.floor(Date.now() / 1000) - 5000;
  t.db.prepare('INSERT INTO players(account_id,nickname,added_at) VALUES (?,?,1)').run(ACC, 'P');
  let k = 0;
  const put = (damage, fields = {}) => battle(t, NOON - ++k * 60, { damage, ...fields });
  // Before the first link: the poll (class B) and BattleSync battles without an owner (class C), of
  // which only the confirmed one counts.
  put(1, { detected_at: past });
  put(10, { detected_at: past, source: 'mod' });
  put(20, { detected_at: past, source: 'mod', status: 'pending' });
  put(40, { detected_at: past, source: 'mod', status: 'unmatched' });
  await link(t, a, ACC);
  put(100);
  put(200, { source: 'mod' });
  put(1000, { source: 'mod', status: 'pending' });
  put(1000, { source: 'mod', status: 'unmatched' });
  unlink(t, ACC);
  put(10_000); // nobody's
  put(20_000, { source: 'mod' });
  await link(t, b, ACC);
  put(100_000);
  put(200_000, { source: 'mod' });
  const check = async (who, sum) => {
    assert.equal(await refresh(t), 1);
    const r = row(t);
    assert.deepEqual(WINDOWS.map((w) => r[w + '_damage']), [sum, sum, sum]);
    await sameAsOwn(t, who);
  };
  await check(b, 300_011);
  unlink(t, ACC);
  await link(t, a, ACC);
  put(400);
  await check(a, 711);
  assert.equal(t.db.prepare('SELECT count(*) n FROM records WHERE account_id = ?').get(ACC).n, 13, 'nothing was deleted');
});

test('refreshRatings: up to MAX_GAMES games at once, second games, repeats, unknown and foreign games', async () => {
  const t = await setup();
  const list = [];
  for (let i = 0; i < 8; i++) await person(t, 'many' + i, [700 + 2 * i, 701 + 2 * i]);
  for (let i = 0; i <= MAX_GAMES; i++) {
    battle(t, NOON - 60, { damage: 1000 + i }, 700 + i);
    list.push(gameOf(t, 700 + i));
  }
  await assert.rejects(refreshRatings(t.env, null, list, NOON), RangeError);
  assert.equal(await refreshRatings(t.env, null, [], NOON), 0);
  assert.equal(t.db.prepare('SELECT count(*) n FROM game_ratings').get().n, 0);
  assert.equal(await refreshRatings(t.env, null, list.slice(0, MAX_GAMES), NOON), MAX_GAMES);
  for (let i = 0; i < MAX_GAMES; i++) assert.equal(row(t, 700 + i).b100_damage, 1000 + i);
  assert.equal(t.db.prepare('SELECT count(*) n FROM game_ratings').get().n, MAX_GAMES);

  // Again: the same numbers and the same revision, because no battle came.
  const before = row(t, 700);
  assert.equal(await refreshRatings(t.env, null, [list[0]], NOON), 1);
  assert.deepEqual(row(t, 700), before);
  // A game that is gone, or a list whose owner is not the owner, writes nothing.
  const gone = { ...list[0], id: crypto.randomUUID() };
  const foreign = { ...list[MAX_GAMES], user_id: list[0].user_id };
  assert.equal(await refreshRatings(t.env, null, [gone, foreign, list[1]], NOON), 1);
  assert.deepEqual(row(t, 700), before);
  assert.equal(t.db.prepare('SELECT count(*) n FROM game_ratings').get().n, MAX_GAMES);
});

// The same against real D1, the poll and BattleSync: tests/ratings-races.mjs.
test('a battle, or another owner, between the read and the write: the old numbers are not stored', async () => {
  const t = await setup();
  const a = await person(t, 'a', [ACC]);
  const b = await person(t, 'b');
  battle(t, NOON - 60, { damage: 10 });
  const interrupted = async (between) => {
    let batches = 0;
    const batch = async (list) => {
      const result = await t.env.DB.batch(list);
      if (++batches === 1) await between();
      return result;
    };
    const written = await refreshRatings({ ...t.env, DB: { prepare: (sql) => t.env.DB.prepare(sql), batch } }, null, [gameOf(t, ACC)], NOON);
    assert.equal(batches, 2);
    return written;
  };
  assert.equal(await interrupted(() => battle(t, NOON - 50, { damage: 1000 })), 0);
  assert.equal(current(t), 0);
  assert.equal(await refresh(t), 1);
  assert.deepEqual([current(t), row(t).b100_damage], [1, 1010]);

  // A new link starts again at revision 1, as the row of the first owner does here.
  unlink(t, ACC);
  await link(t, a, ACC);
  let theirs;
  assert.equal(await interrupted(async () => {
    assert.equal(row(t).rev, 1);
    unlink(t, ACC);
    await link(t, b, ACC);
    assert.equal(await refresh(t), 1);
    theirs = row(t);
  }), 0);
  assert.deepEqual([theirs.rev, theirs.b100_damage], [1, 0]);
  assert.deepEqual(row(t), theirs);
});

test('rows of another edition are computed again, and the edition follows the table of expected values', async () => {
  const t = await setup();
  await person(t, 'u', [ACC]);
  battle(t, NOON - 60);
  await refresh(t);
  assert.deepEqual([row(t).edition, current(t)], [EDITION, 1]);
  assert.match(EDITION, /^\d+ /);
  assert.ok(EDITION.endsWith(` ${expected.version} ${expected.fetched_at}`));
  t.db.prepare("UPDATE game_ratings SET edition = '0' || edition").run();
  assert.equal(current(t), 0);
});

test('the read budget: a place for a long history is taken before the read, a full budget refuses it', async () => {
  const t = await setup();
  const who = await person(t, 'u', [ACC]);
  battle(t, NOON - 60);
  t.db.prepare('UPDATE players SET rec_records = 40000 WHERE account_id = ?').run(ACC);
  const req = new Request(origin + '/api/me/stats', { headers: { 'CF-Connecting-IP': '203.0.113.1' } });
  const open = () => t.db.prepare('SELECT max(hits) h FROM auth_limits').get().h;
  const run = (seen) => withReadBudget(t.env, req, null, async (env) => {
    env.reads.userId = who.userId;
    const batch = env.DB.batch;
    env.DB.batch = (statements) => { if (statements.length > 3) seen(); return batch(statements); };
    return Response.json(await refreshRatings(env, req, [gameOf(t, ACC)], NOON));
  });
  // 1500 records at 5 rows each, not the 40000 of the whole history.
  assert.equal(await (await run(() => assert.equal(open(), 7500))).json(), 1);
  assert.equal(open() < 7500, true, 'the place is given back');
  const row0 = row(t);
  // First every place for parallel reads is taken, then the rows of the day are used up. The window
  // of the places starts in an hour, so it cannot end during the test.
  for (const [name, later] of [['reads_open:user', 3600], ['reads:user', 0]]) {
    const c = await counter(t.env, name, who.userId);
    t.db.prepare('DELETE FROM auth_limits').run();
    t.db.prepare('INSERT INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start + later, c.max);
    await assert.rejects(run(() => assert.fail('no history is read')), { reason: 'rate_limited', status: 429 }, name);
    assert.deepEqual(row(t), row0);
  }
});
