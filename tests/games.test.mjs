// Phase 04: game account management, collection, pause and BattleSync tokens, on the real SQL
// in node:sqlite. WG is a local double: these tests do not prove the real WG API works.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { poll } from '../worker/src/poll.js';
import { fixture, googleFlow, origin, setup, userCount, wgFlow } from './harness.mjs';

const NOW = Math.floor(Date.now() / 1000);
const A = 500;
const B = 501;

// The poll's WG calls (account/info with statistics, tanks/stats) go to a tiny game world;
// everything else (auth) goes to the harness double.
function world(t) {
  const accounts = {};
  const calls = [];
  const auth = globalThis.fetch;
  const fail = { left: 0, message: 'REQUEST_LIMIT_EXCEEDED' };
  const add = (id, battles = 100) => {
    accounts[id] = { nickname: 'P' + id, battles, last: NOW - 7200, tanks: { 1: { battles, wins: 0, losses: 0, damage_dealt: 0,
      spotted: 0, frags: 0, dropped_capture_points: 0, survived_battles: 0, xp: 0 } } };
  };
  const play = (id, damage = 1000) => {
    const a = accounts[id];
    a.battles++;
    a.last = NOW - 60;
    const r = a.tanks[1];
    r.battles++;
    r.wins++;
    r.damage_dealt += damage;
    r.xp += 500;
  };
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (!url.searchParams.has('extra')) return auth(input, init);
    calls.push(url.pathname + ':' + url.searchParams.get('account_id'));
    if (fail.left > 0) {
      fail.left--;
      return Response.json({ status: 'error', error: { code: 407, message: fail.message } });
    }
    const ids = url.searchParams.get('account_id').split(',');
    const data = {};
    for (const id of ids) {
      const a = accounts[id];
      if (!a) continue;
      data[id] = url.pathname.endsWith('/account/info/')
        ? { nickname: a.nickname, last_battle_time: a.last, updated_at: a.last, statistics: { random: { battles: a.battles } } }
        : Object.entries(a.tanks).map(([tank_id, random]) => ({ tank_id: Number(tank_id), random: { ...random } }));
    }
    return Response.json({ status: 'ok', data });
  };
  const env = { ...t.env, WG_APP_ID: 'wgid', WG_BASE: 'https://wg.test/wot' };
  return { accounts, calls, add, play, fail, poll: (now = NOW - 30) => poll(env, now), env };
}

// Each account gets its own nickname so its WG login can be found in /api/auth/me.
async function wgAs(t, id, purpose = 'login') {
  t.state.wgAccount = id;
  t.state.nickname = 'P' + id;
  return wgFlow(t, purpose);
}
async function removeWgLogin(t, id, nickname = 'P' + id) {
  const me = await (await t.send('/api/auth/me')).json();
  const login = me.identities.find((i) => i.provider === 'wg' && i.label === `${nickname} · EU`);
  assert.ok(login, 'no WG login for ' + id);
  return t.post('/api/auth/identities/remove', { id: login.id }, true);
}

const games = async (t) => (await (await t.send('/api/auth/me')).json()).games;
const act = (t, path, body) => t.post('/api/auth/games/' + path, body, true);
const key = (account_id) => ({ region: 'eu', account_id });

function battleBody(account, arena, ts = NOW - 50, extra = {}) {
  return { schema: 1, mod: '0.4.0', key: { arena_unique_id: String(arena), account_id: account },
    summary: { tank_id: 1, ts, bonus_type: 1, wins: 1, losses: 0, damage: 1000, spotted: 0, frags: 0, def: 0, survived: 0, xp: 500, ...extra } };
}

async function battle(env, body, token, headers = {}) {
  const h = { 'Content-Type': 'application/json', ...headers };
  if (token !== undefined) h.Authorization = 'Bearer ' + token;
  const res = await worker.fetch(new Request(origin + '/battle', { method: 'POST', headers: h, body: JSON.stringify(body) }), env, {});
  return { status: res.status, body: await res.json() };
}

async function newToken(t, account) {
  const res = await act(t, 'tokens/create', key(account));
  assert.equal(res.status, 201);
  const { id, token } = await res.json();
  tokenIds.set(token, id);
  return token;
}
const tokenIds = new Map();

const count = (t, sql, ...args) => t.db.prepare(sql).get(...args).n;

test('first WG login: primary game, protected history, collection starts with a baseline', async () => {
  const t = await setup();
  const w = world(t);
  w.add(A);
  assert.equal(await wgAs(t, A), 'registered');
  let [g] = await games(t);
  assert.equal(g.is_primary, 1);
  assert.equal(g.tracking, 'starting');
  assert.equal(g.wg_login, true);
  assert.equal(count(t, 'SELECT count(*) n FROM player_state WHERE account_id=?', A), 1);
  await w.poll();
  [g] = await games(t);
  assert.equal(g.tracking, 'collecting');
  assert.ok(g.baseline_at > 0);
  assert.equal(count(t, 'SELECT count(*) n FROM records WHERE account_id=?', A), 0);
  w.play(A);
  await w.poll(NOW);
  assert.equal(count(t, 'SELECT count(*) n FROM records WHERE account_id=?', A), 1);
  // A repeated WG login neither duplicates the player nor starts a second collection.
  t.jar.clear();
  assert.equal(await wgFlow(t), 'signed_in');
  assert.equal(count(t, 'SELECT count(*) n FROM players WHERE account_id=?', A), 1);
  assert.equal(count(t, 'SELECT count(*) n FROM game_accounts'), 1);
});

test('Google user adds two WG accounts: same user, first stays primary, third refused', async () => {
  const t = await setup();
  assert.equal((await googleFlow(t)).code, 'registered');
  assert.deepEqual(await games(t), []);
  assert.equal(await wgAs(t, A, 'link'), 'linked');
  assert.equal(await wgAs(t, B, 'link'), 'linked');
  assert.equal(userCount(t.db), 1);
  const list = await games(t);
  assert.deepEqual(list.map((g) => [g.account_id, g.slot, g.is_primary]), [[A, 1, 1], [B, 2, 0]]);
  assert.equal(await wgAs(t, 502, 'link'), 'slots_full');
  assert.equal(count(t, 'SELECT count(*) n FROM players WHERE account_id=502'), 0);
  assert.equal(count(t, 'SELECT count(*) n FROM player_state WHERE account_id=502'), 0);
  // Repeating a link of an owned account changes nothing.
  assert.equal(await wgAs(t, B, 'link'), 'already_linked');
  assert.deepEqual((await games(t)).map((g) => g.is_primary), [1, 0]);
});

test('a game owned by another profile is refused without merging or revealing it', async () => {
  const t = await setup();
  assert.equal(await wgAs(t, A), 'registered');
  assert.equal((await googleFlow(t, 'link')).code, 'linked');
  const [wgLogin] = (await (await t.send('/api/auth/me')).json()).identities.filter((i) => i.provider === 'wg');
  assert.equal((await t.post('/api/auth/identities/remove', { id: wgLogin.id }, true)).status, 200);
  // Owner now holds the game without a WG login. Another profile proves the same account.
  t.jar.clear();
  t.state.googleClaims = { sub: 'g-other' };
  assert.equal((await googleFlow(t)).code, 'registered');
  const res = await wgFlow(t, 'link');
  assert.equal(res, 'game_owned');
  assert.equal(userCount(t.db), 2);
  assert.equal(count(t, "SELECT count(*) n FROM audit_logs WHERE action='link' AND outcome='denied' AND reason='game_owned'"), 1);
  assert.equal(count(t, 'SELECT count(*) n FROM game_accounts'), 1);
  assert.deepEqual(await games(t), []);
});

test('switching the primary game is atomic and limited to own games', async () => {
  const t = await setup();
  assert.equal(await wgAs(t, A), 'registered');
  assert.equal(await wgAs(t, B, 'link'), 'linked');
  assert.equal((await act(t, 'primary', key(B))).status, 200);
  assert.deepEqual((await games(t)).map((g) => g.is_primary), [0, 1]);
  assert.equal((await act(t, 'primary', key(B))).status, 200);
  assert.equal(count(t, 'SELECT count(*) n FROM game_accounts WHERE is_primary=1'), 1);
  // Another user's game, a missing game and malformed keys.
  t.db.prepare("INSERT INTO players(account_id,nickname,added_at) VALUES (900,'X',1)").run();
  assert.equal((await act(t, 'primary', key(900))).status, 404);
  assert.equal((await act(t, 'primary', { region: 'na', account_id: A })).status, 400);
  assert.equal((await act(t, 'primary', { region: 'eu', account_id: String(A) })).status, 400);
  assert.deepEqual((await games(t)).map((g) => g.is_primary), [0, 1]);
  // The database refuses two primaries and a user whose only game is not primary.
  assert.throws(() => t.db.exec('UPDATE game_accounts SET is_primary=1'), /UNIQUE/);
  t.jar.clear();
  t.state.googleClaims = { sub: 'solo' };
  assert.equal((await googleFlow(t)).code, 'registered');
  assert.equal(await wgAs(t, 600, 'link'), 'linked');
  assert.throws(() => t.db.exec('UPDATE game_accounts SET is_primary=0 WHERE account_id=600'), /primary required/);
});

test('unlink keeps history private and intact, stops collection and promotes the other game', async () => {
  const t = await setup();
  const w = world(t);
  w.add(1, 4);
  w.add(B);
  // Account 1 is the fixture's tracked player with public history.
  assert.equal(await wgAs(t, 1), 'registered');
  assert.equal(await wgAs(t, B, 'link'), 'linked');
  const history = () => t.db.prepare('SELECT * FROM records WHERE account_id=1 ORDER BY id').all()
    .concat(t.db.prepare('SELECT * FROM mod_battles WHERE account_id=1').all());
  const before = JSON.stringify(history());
  // A WG login of the account holds the game: it must be removed first, explicitly.
  const held = await act(t, 'unlink', key(1));
  assert.equal(held.status, 409);
  assert.equal((await held.json()).error, 'wg_login_linked');
  assert.equal((await removeWgLogin(t, 1, 'SyntheticOne')).status, 200);
  // Unlink needs a recent sign-in.
  t.db.exec('UPDATE sessions SET issued_at = issued_at - 1000');
  assert.equal((await act(t, 'unlink', key(1))).status, 401);
  t.db.exec('UPDATE sessions SET issued_at = issued_at + 1000');
  assert.equal((await act(t, 'unlink', key(1))).status, 200);
  assert.equal((await act(t, 'unlink', key(1))).status, 404);
  const list = await games(t);
  assert.deepEqual(list.map((g) => [g.account_id, g.is_primary]), [[B, 1]]);
  assert.equal(JSON.stringify(history()), before);
  assert.equal(count(t, 'SELECT count(*) n FROM players WHERE account_id=1'), 1);
  assert.equal(t.db.prepare('SELECT pause_reason FROM player_state WHERE account_id=1').get().pause_reason, 'unlinked');
  // Legacy reads keep hiding the unlinked account (regression: they used to follow game_accounts).
  const env = { DB: t.env.DB, USER_CORE: 'enabled' };
  for (const path of ['/api/records?account_id=1', '/api/battle?account_id=1&arena=42']) {
    assert.equal((await worker.fetch(new Request(origin + path), env, {})).status, 404, path);
  }
  const players = await (await worker.fetch(new Request(origin + '/api/players'), env, {})).json();
  assert.deepEqual(players.players.map((p) => p.account_id), []);
  // Collection stopped: the poll asks WG only about the linked game.
  w.calls.length = 0;
  await w.poll();
  assert.ok(w.calls.every((c) => !c.includes(':1') && !c.endsWith(',1')), JSON.stringify(w.calls));
  assert.deepEqual(t.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('the only way to sign in is never lost through a game', async () => {
  const t = await setup();
  assert.equal(await wgAs(t, A), 'registered');
  const me = await (await t.send('/api/auth/me')).json();
  const res = await t.post('/api/auth/identities/remove', { id: me.identities[0].id }, true);
  assert.equal((await res.json()).error, 'last_login');
  assert.equal((await act(t, 'unlink', key(A))).status, 409);
  assert.equal(count(t, 'SELECT count(*) n FROM auth_identities'), 1);
  assert.equal(count(t, 'SELECT count(*) n FROM game_accounts'), 1);
});

test('pause and resume per game: independent, persistent, no merged battles after resume', async () => {
  const t = await setup();
  const w = world(t);
  w.add(A);
  w.add(B);
  assert.equal(await wgAs(t, A), 'registered');
  assert.equal(await wgAs(t, B, 'link'), 'linked');
  await w.poll(NOW - 600);
  assert.equal((await act(t, 'pause', key(A))).status, 200);
  assert.equal((await act(t, 'pause', key(A))).status, 200);
  assert.deepEqual((await games(t)).map((g) => g.tracking), ['paused', 'collecting']);
  // While A is paused it is not polled; B is.
  w.play(A, 1111);
  w.play(A, 2222);
  w.play(B);
  w.calls.length = 0;
  await w.poll(NOW - 500);
  assert.equal(count(t, 'SELECT count(*) n FROM records WHERE account_id=?', A), 0);
  assert.equal(count(t, 'SELECT count(*) n FROM records WHERE account_id=?', B), 1);
  assert.ok(!w.calls.some((c) => c.includes(String(A))), JSON.stringify(w.calls));
  // The pause survives a new session and an admin-style reactivation of the tracker row.
  t.jar.clear();
  assert.equal(await wgAs(t, A), 'signed_in');
  t.db.prepare('UPDATE players SET active=1 WHERE account_id=?').run(A);
  await w.poll(NOW - 450);
  assert.equal((await games(t))[0].tracking, 'paused');
  // Resume: a fresh baseline, so the two paused battles are never recorded as one record.
  assert.equal((await act(t, 'resume', key(A))).status, 200);
  assert.equal((await games(t))[0].tracking, 'starting');
  await w.poll(NOW - 400);
  assert.equal(count(t, 'SELECT count(*) n FROM records WHERE account_id=?', A), 0);
  w.play(A, 3333);
  await w.poll(NOW - 300);
  const recs = t.db.prepare('SELECT battles, damage FROM records WHERE account_id=?').all(A);
  assert.deepEqual(recs.map((r) => ({ ...r })), [{ battles: 1, damage: 3333 }]);
  assert.equal((await act(t, 'resume', key(A))).status, 200);
  assert.equal((await games(t))[0].tracking, 'collecting');
  // Foreign games and missing sessions.
  assert.equal((await act(t, 'pause', key(900))).status, 404);
  t.jar.clear();
  assert.equal((await t.post('/api/auth/games/pause', key(A), false)).status, 401);
});

test('a manual pause survives unlink and re-linking by the same user; the system pause does not', async () => {
  const t = await setup();
  const w = world(t);
  w.add(A);
  w.add(B);
  assert.equal((await googleFlow(t)).code, 'registered');
  for (const id of [A, B]) assert.equal(await wgAs(t, id, 'link'), 'linked');
  await w.poll(NOW - 600);
  assert.equal((await act(t, 'pause', key(A))).status, 200);
  const me = await (await t.send('/api/auth/me')).json();
  for (const i of me.identities.filter((x) => x.provider === 'wg')) {
    assert.equal((await t.post('/api/auth/identities/remove', { id: i.id }, true)).status, 200);
  }
  assert.equal((await act(t, 'unlink', key(A))).status, 200);
  assert.equal((await act(t, 'unlink', key(B))).status, 200);
  for (const id of [A, B]) assert.equal(await wgAs(t, id, 'link'), 'linked');
  const list = await games(t);
  assert.deepEqual(list.map((g) => [g.account_id, g.tracking]), [[A, 'paused'], [B, 'starting']]);
  assert.equal(count(t, 'SELECT count(*) n FROM players WHERE account_id IN (?,?)', A, B), 2);
  assert.equal(count(t, 'SELECT count(*) n FROM game_accounts'), 2);
  // A different owner does not inherit the manual pause of the previous one.
  assert.equal((await removeWgLogin(t, A)).status, 200);
  assert.equal((await act(t, 'unlink', key(A))).status, 200);
  t.jar.clear();
  t.state.googleClaims = { sub: 'g-next' };
  assert.equal((await googleFlow(t)).code, 'registered');
  assert.equal(await wgAs(t, A, 'link'), 'linked');
  assert.equal((await games(t))[0].tracking, 'starting');
});

test('poll writes are cancelled when a pause lands between the read and the write', async () => {
  const t = await setup();
  const w = world(t);
  w.add(A);
  assert.equal(await wgAs(t, A), 'registered');
  await w.poll(NOW - 600);
  w.play(A);
  const inner = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const res = await inner(input, init);
    if (String(input).includes('/tanks/stats/')) {
      t.db.prepare("UPDATE player_state SET paused_at=1, pause_reason='manual' WHERE account_id=?").run(A);
    }
    return res;
  };
  const summary = await w.poll(NOW - 500);
  assert.equal(summary.skipped, 1);
  assert.deepEqual(summary.stats.errors, []);
  assert.equal(count(t, 'SELECT count(*) n FROM records WHERE account_id=?', A), 0);
  assert.equal(count(t, 'SELECT count(*) n FROM write_guards'), 0);
});

test('WG errors and rate limits: retried, reported without account ids on legacy reads', async () => {
  const t = await setup();
  const w = world(t);
  w.add(A);
  assert.equal(await wgAs(t, A), 'registered');
  w.fail.left = 2;
  const ok = await w.poll(NOW - 600);
  assert.equal(ok.stats.retries, 2);
  assert.deepEqual(ok.stats.errors, []);
  assert.equal((await games(t))[0].tracking, 'collecting');
  w.play(A);
  w.fail.left = 99;
  w.fail.message = 'INVALID_APPLICATION_ID';
  const failed = await w.poll(NOW - 500);
  assert.equal(failed.stats.errors.length, 1);
  assert.equal(count(t, 'SELECT count(*) n FROM records'), 2);
  const status = await (await worker.fetch(new Request(origin + '/api/status'), { DB: t.env.DB, USER_CORE: 'enabled' }, {})).text();
  // As a number of its own: the times of the status hold these digits by chance.
  assert.doesNotMatch(status, new RegExp(`(?<!\\d)${A}(?!\\d)`), status);
});

test('game routes need Origin, CSRF and a session, and are rate limited', async () => {
  const t = await setup();
  assert.equal(await wgAs(t, A), 'registered');
  assert.equal((await t.post('/api/auth/games/pause', key(A), false)).status, 403);
  const foreign = await t.send('/api/auth/games/pause', { method: 'POST', body: key(A), headers: { Origin: 'https://evil.test' } });
  assert.equal(foreign.status, 403);
  assert.equal((await t.send('/api/auth/games/pause')).status, 405);
  let limited = 0;
  for (let i = 0; i < 31; i++) if ((await act(t, i % 2 ? 'pause' : 'resume', key(A))).status === 429) limited++;
  assert.equal(limited, 1);
});

test('BattleSync: linked accounts need a live token of their owner, legacy accounts keep working', async () => {
  const t = await setup();
  const w = world(t);
  w.add(A);
  w.add(B);
  assert.equal(await wgAs(t, A), 'registered');
  assert.equal(await wgAs(t, B, 'link'), 'linked');
  const env = t.env;
  // An untracked account and a linked account without a token get the same answer
  // (regression: the linked one used to be accepted).
  const untracked = await battle(env, battleBody(4242, 1));
  const tokenless = await battle(env, battleBody(A, 1));
  assert.equal(tokenless.status, 403);
  assert.deepEqual(tokenless, untracked);
  // A bad token is 401 whatever the account.
  for (const acc of [A, 4242, 1]) {
    assert.equal((await battle(env, battleBody(acc, 2), 'bs1_' + 'x'.repeat(43))).status, 401);
    assert.equal((await battle(env, battleBody(acc, 2), 'nonsense')).status, 401);
  }
  // Issuing needs a recent sign-in; the token is shown once and stored as a hash.
  t.db.exec('UPDATE sessions SET issued_at = issued_at - 1000');
  assert.equal((await act(t, 'tokens/create', key(A))).status, 401);
  t.db.exec('UPDATE sessions SET issued_at = issued_at + 1000');
  const token = await newToken(t, A);
  assert.match(token, /^bs1_[A-Za-z0-9_-]{43}$/);
  const dump = JSON.stringify(t.db.prepare('SELECT * FROM battlesync_tokens').all())
    + JSON.stringify(t.db.prepare('SELECT * FROM audit_logs').all()) + JSON.stringify(await games(t));
  assert.ok(!dump.includes(token.slice(4)));
  // Before the first baseline the mod is asked to come back later.
  assert.equal((await battle(env, battleBody(A, 3), token)).status, 503);
  await w.poll(NOW - 600);
  // A battle that ended before collection started is acknowledged and dropped.
  const early = await battle(env, battleBody(A, 4, NOW - 900), token);
  assert.deepEqual([early.status, early.body.ignored], [200, 'before_tracking']);
  const ok = await battle(env, battleBody(A, 5), token);
  assert.deepEqual([ok.status, ok.body.duplicate, ok.body.recorded], [200, false, true]);
  const writes = () => count(t, 'SELECT total_changes() n');
  const before = writes();
  const again = await battle(env, battleBody(A, 5), token);
  assert.deepEqual([again.status, again.body.duplicate], [200, true]);
  assert.equal(writes(), before); // a repeat right after the battle writes nothing
  assert.equal(count(t, "SELECT count(*) n FROM mod_battles WHERE account_id=? AND arena_unique_id='5'", A), 1);
  assert.equal(count(t, "SELECT count(*) n FROM records WHERE account_id=? AND arena_unique_id='5'", A), 1);
  // A's token cannot post for B, nor B's history be written by another user.
  assert.equal((await battle(env, battleBody(B, 6), token)).status, 401);
  // Paused: acknowledged and dropped, so the mod does not resend it after resume.
  assert.equal((await act(t, 'pause', key(A))).status, 200);
  const paused = await battle(env, battleBody(A, 7), token);
  assert.deepEqual([paused.status, paused.body.ignored], [200, 'paused']);
  assert.equal(count(t, "SELECT count(*) n FROM mod_battles WHERE arena_unique_id='7'"), 0);
  assert.equal((await act(t, 'resume', key(A))).status, 200);
  // At most two live tokens per game; revoking frees a place and kills the token at once.
  const second = await newToken(t, A);
  const third = await act(t, 'tokens/create', key(A));
  assert.deepEqual([third.status, (await third.json()).error], [409, 'token_limit']);
  const first = tokenIds.get(token);
  assert.deepEqual((await games(t))[0].tokens.map((x) => x.id).sort(), [first, tokenIds.get(second)].sort());
  assert.equal((await act(t, 'tokens/revoke', { id: first })).status, 200);
  assert.equal((await act(t, 'tokens/revoke', { id: first })).status, 404);
  await w.poll(NOW - 100);
  assert.equal((await battle(env, battleBody(A, 8), token)).status, 401);
  // Unlink deletes the remaining token: nothing can be written for the account afterwards.
  assert.equal((await removeWgLogin(t, A)).status, 200);
  assert.equal((await act(t, 'unlink', key(A))).status, 200);
  assert.equal(count(t, 'SELECT count(*) n FROM battlesync_tokens'), 0);
  assert.equal((await battle(env, battleBody(A, 9), second)).status, 401);
  assert.deepEqual(await battle(env, battleBody(A, 9)), untracked);
  // A tracked account that was never linked keeps the token-less behaviour of production.
  w.add(1, 4);
  const legacy = await battle(env, battleBody(1, 10, NOW - 50, { tank_id: 17 }));
  assert.equal(legacy.status, 200);
  assert.equal(legacy.body.duplicate, false);
});

test('a token deleted by unlink never comes back when the same game is linked again', async () => {
  const t = await setup();
  const w = world(t);
  w.add(A);
  w.add(B);
  assert.equal(await wgAs(t, A), 'registered');
  assert.equal(await wgAs(t, B, 'link'), 'linked');
  const old = await newToken(t, A);
  assert.equal((await removeWgLogin(t, A)).status, 200);
  assert.equal((await act(t, 'unlink', key(A))).status, 200);
  assert.equal(count(t, 'SELECT count(*) n FROM battlesync_tokens'), 0);
  assert.equal(await wgAs(t, A, 'link'), 'linked');
  await w.poll(NOW - 600);
  // The same owner, the same game, a new GameAccount row: the old token is still unknown.
  assert.equal(count(t, 'SELECT count(*) n FROM battlesync_tokens'), 0);
  assert.equal((await battle(t.env, battleBody(A, 30), old)).status, 401);
  assert.equal((await battle(t.env, battleBody(A, 30))).status, 403);
  assert.equal(count(t, 'SELECT count(*) n FROM mod_battles WHERE account_id=?', A), 0);
  // Only a token created after the re-link works.
  const fresh = await newToken(t, A);
  assert.equal((await battle(t.env, battleBody(A, 31), fresh)).status, 200);
  assert.equal(count(t, 'SELECT count(*) n FROM mod_battles WHERE account_id=?', A), 1);
});

test('BattleSync: details are checked for token posts too, after every answer about the account', async () => {
  const t = await setup();
  const w = world(t);
  w.add(A);
  w.add(B);
  assert.equal(await wgAs(t, A), 'registered');
  assert.equal(await wgAs(t, B, 'link'), 'linked');
  const token = await newToken(t, A);
  const foreign = await newToken(t, B);
  const junk = (acc, arena, ts) => ({ ...battleBody(acc, arena, ts), detail: Buffer.from('junk').toString('base64') });
  // Without a live token of this account the answers are the same as for any other battle.
  assert.deepEqual(await battle(t.env, junk(A, 40)), await battle(t.env, junk(4242, 40)));
  assert.equal((await battle(t.env, junk(A, 40))).status, 403);
  assert.equal((await battle(t.env, junk(A, 40), foreign)).status, 401);
  assert.equal((await battle(t.env, junk(A, 40), token)).status, 503); // before the baseline
  await w.poll(NOW - 600);
  assert.equal((await battle(t.env, junk(A, 41, NOW - 900), token)).body.ignored, 'before_tracking');
  assert.equal((await battle(t.env, junk(A, 41), token)).status, 400);
  assert.equal((await act(t, 'pause', key(A))).status, 200);
  assert.equal((await battle(t.env, junk(A, 41), token)).body.ignored, 'paused');
  assert.equal((await act(t, 'resume', key(A))).status, 200);
  await w.poll(NOW - 100);
  assert.equal(count(t, 'SELECT count(*) n FROM mod_battles WHERE account_id=?', A), 0);
  // The same battle with its own details is stored.
  const body = battleBody(A, 41);
  const s = body.summary;
  const normalized = { key: body.key, battle: { start_time: s.ts - 300, duration: 300, bonus_type: 1, result: 'win' }, tank: { tank_id: s.tank_id },
    me: { damage_dealt: s.damage, survived: false }, economy: { xp_subtotal: s.xp } };
  body.detail = deflateSync(JSON.stringify({ normalized, raw: {} })).toString('base64');
  const ok = await battle(t.env, body, token);
  assert.deepEqual([ok.status, ok.body.recorded], [200, true]);
});

test('BattleSync token checks are skipped entirely with the user core off', async () => {
  const DB = makeD1();
  DB.raw.exec(fixture);
  const env = { DB };
  const res = await battle(env, battleBody(1, 77, NOW - 50, { tank_id: 17 }), 'bs1_' + 'x'.repeat(43));
  assert.equal(res.status, 200);
});

test('migration 0004 on a copy with Phase 03 data: tracker rows unchanged, primary and privacy backfilled', () => {
  const DB = makeD1();
  const all = migrations();
  for (const m of all.slice(0, 3)) DB.raw.exec(m.sql);
  DB.raw.exec(fixture);
  DB.raw.exec(`INSERT INTO users VALUES ('u1','p1','active',1,1,1);
    INSERT INTO game_accounts(id,user_id,region,account_id,slot,tracked_account_id,verified_at,created_at)
      VALUES ('g1','u1','eu',1,1,1,5,5);
    INSERT INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at,wg_account_id)
      VALUES ('i1','u1','wg','eu','1',5,5,1);`);
  const tracker = () => ['players', 'records', 'tank_snapshots', 'events', 'meta', 'mod_battles', 'mod_match']
    .map((table) => DB.raw.prepare('SELECT * FROM ' + table + ' ORDER BY 1,2').all());
  const before = JSON.stringify(tracker());
  assert.equal(all[3].name, '0004_game_accounts.sql');
  DB.raw.exec(all[3].sql);
  assert.equal(JSON.stringify(tracker()), before);
  assert.equal(DB.raw.prepare('SELECT is_primary FROM game_accounts').get().is_primary, 1);
  assert.deepEqual({ ...DB.raw.prepare('SELECT * FROM player_state').get() },
    { account_id: 1, protected_at: 5, paused_at: null, pause_reason: null, paused_by: null });
  assert.equal(DB.raw.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.deepEqual(DB.raw.prepare('PRAGMA foreign_key_check').all(), []);
  // The old trigger is gone, the new ones are in place.
  const triggers = DB.raw.prepare("SELECT name FROM sqlite_schema WHERE type='trigger' ORDER BY name").all().map((r) => r.name);
  assert.ok(!triggers.includes('activate_tracker'));
  for (const name of ['link_game', 'unlink_game', 'keep_primary', 'battlesync_token_limit']) assert.ok(triggers.includes(name), name);
});

test('staging: polling only for allowed accounts, header-only manual poll, bounded cron, gated BattleSync', async () => {
  const { default: stagingWorker } = await import('../staging/index.js');
  const t = await setup();
  const w = world(t);
  w.add(A);
  w.add(1, 4);
  assert.equal(await wgAs(t, A), 'registered');
  const key = 'k'.repeat(72);
  const base = { ...t.env, STAGE: 'phase02', STAGE_KEY: key, ASSETS: { fetch: async () => new Response('site') } };
  const go = (env, path, init = {}) => stagingWorker.fetch(new Request(origin + path, init), env, {});
  const manual = (env, headers = { 'X-Stage-Key': key }) => go(env, '/_poll', { method: 'POST', headers });
  // Off unless enabled; never with the cookie alone; never with more than two accounts.
  assert.equal((await manual(base)).status, 404);
  const on = { ...base, STAGE_POLL: 'enabled', STAGE_POLL_ACCOUNTS: String(A) };
  assert.equal((await manual(on, {})).status, 404);
  assert.equal((await manual({ ...on, STAGE_POLL_ACCOUNTS: `${A},2,3` })).status, 404);
  w.calls.length = 0;
  const res = await manual(on);
  assert.equal(res.status, 200);
  const report = await res.json();
  assert.equal(report.players, 1);
  assert.equal(typeof report.at, 'number');
  assert.ok(!JSON.stringify({ ...report, at: 0 }).includes(String(A)), 'the time may hold these digits by chance');
  // The fixture's synthetic player 1 is tracked but not allowed: WG is never asked about it.
  assert.ok(w.calls.length > 0 && w.calls.every((c) => c.endsWith(':' + A)), JSON.stringify(w.calls));
  // An empty allowlist fails closed.
  w.calls.length = 0;
  assert.equal((await manual({ ...on, STAGE_POLL_ACCOUNTS: '' })).status, 200);
  assert.deepEqual(w.calls, []);
  // Cron polls only before STAGE_POLL_UNTIL.
  const waits = [];
  const ctx = { waitUntil: (p) => waits.push(p) };
  await stagingWorker.scheduled({ scheduledTime: Date.now() }, { ...on, STAGE_POLL_UNTIL: String(NOW - 1) }, ctx);
  assert.equal(waits.length, 0);
  await stagingWorker.scheduled({ scheduledTime: Date.now() }, { ...on, STAGE_POLL_UNTIL: String(NOW + 600) }, ctx);
  assert.equal(waits.length, 1);
  await Promise.all(waits);
  // BattleSync needs the gate header, the switch and a token; no token-less path.
  const bs = { ...on, STAGE_BATTLESYNC: 'enabled' };
  const post = (env, headers) => go(env, '/battle', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(battleBody(A, 50)) });
  const token = await newToken(t, A);
  assert.equal((await post(bs, { Authorization: 'Bearer ' + token })).status, 404);
  assert.equal((await post(bs, { 'X-Stage-Key': key })).status, 404);
  assert.equal((await post(base, { 'X-Stage-Key': key, Authorization: 'Bearer ' + token })).status, 404);
  const accepted = await post(bs, { 'X-Stage-Key': key, Authorization: 'Bearer ' + token });
  assert.equal(accepted.status, 200);
  assert.equal((await post(bs, { 'X-Stage-Key': key, Authorization: 'Bearer bs1_' + 'y'.repeat(43) })).status, 401);
});
