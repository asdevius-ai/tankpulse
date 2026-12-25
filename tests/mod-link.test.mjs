// BattleSync battles around the moment an account is linked, a key is revoked or a game paused, with
// the user core on (Phase 07.3). The same against real D1 in parallel: tests/board-races.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';
import { UNMATCHED_AFTER, matchPending } from '../worker/src/mod.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';
import { origin, setup } from './harness.mjs';

const ACC = 700;
const live = () => Math.floor(Date.now() / 1000);
const PLAYED = { tank_id: 1, wins: 1, losses: 0, damage: 1000, spotted: 0, frags: 0, def: 0, survived: 0, xp: 500 };

const link = (t, userId, account = ACC) => t.env.DB.batch(userStore(t.env).linkGame(userId, { provider: 'wg', region: 'eu', accountId: account, nickname: 'P' + account }));
async function person(t, sub) {
  const reg = userStore(t.env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub });
  await t.env.DB.batch(reg.statements);
  const cookie = (await issueSession(t.env, reg.userId)).split(';')[0];
  const csrf = (await (await worker.fetch(new Request(origin + '/api/auth/session', { headers: { Cookie: cookie } }), t.env, {})).json()).csrf;
  return { userId: reg.userId, cookie, csrf };
}
const call = (t, who, path, body) => worker.fetch(new Request(origin + path, { method: body ? 'POST' : 'GET',
  headers: { Cookie: who.cookie, ...(body && { Origin: origin, 'X-CSRF-Token': who.csrf, 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) }), t.env, {});
const game = { region: 'eu', account_id: ACC };
async function key(t, who) {
  const res = await call(t, who, '/api/auth/games/tokens/create', game);
  assert.equal(res.status, 201);
  return (await res.json()).token;
}
async function send(t, arena, token = null, fields = {}, account = ACC) {
  const res = await worker.fetch(new Request(origin + '/battle', { method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: JSON.stringify({ schema: 1, mod: '0.4.0', key: { arena_unique_id: String(arena), account_id: account }, summary: { bonus_type: 1, ts: live() - 600, ...PLAYED, ...fields } }) }), t.env, {});
  return [res.status, await res.json()];
}
// An account that TankPulse has collected for a while and nobody has linked.
function tracked(t, account = ACC) {
  t.db.prepare(`INSERT INTO players(account_id,nickname,added_at,active,random_battles,baseline_at,last_battle_time)
    VALUES (?,?,1,1,100,1,?)`).run(account, 'P' + account, live() - 500);
}
// A record of the poll from before the link: `n` battles together.
function api(t, n = 1, fields = {}, account = ACC) {
  const r = { ...PLAYED, wins: n, damage: 1000 * n, xp: 500 * n, battles: n, ts: live() - 590, detected_at: live() - 580, source: 'api', status: 'final', account_id: account, ...fields };
  t.db.prepare(`INSERT INTO records(${Object.keys(r).join(',')}) VALUES (${Object.keys(r).map(() => '?').join(',')})`).run(...Object.values(r));
  t.db.prepare('UPDATE players SET rec_records = rec_records + 1 WHERE account_id = ?').run(account);
}
const records = (t) => t.db.prepare('SELECT source, status, battles, damage, epoch_id e FROM records WHERE account_id = 700 ORDER BY id').all().map((r) => ({ ...r }));
// What the owner reads: the last 100 battles, the history and its rows.
async function owns(t, who) {
  const stats = await (await call(t, who, `/api/me/stats?game=${ACC}&n=100`)).json();
  const { items } = await (await call(t, who, `/api/me/battles?game=${ACC}`)).json();
  return JSON.stringify([stats, items.map(({ id, ...item }) => item)]); // an id differs for every reader
}
const hooked = (t, pattern, before) => {
  const { DB } = t.env;
  let ran = false;
  t.env.DB = { ...DB, batch: async (list) => {
    if (!ran && list.some(({ sql }) => pattern.test(sql))) { ran = true; await before(DB); }
    return DB.batch(list);
  } };
  return () => { t.env.DB = DB; assert.ok(ran); };
};

test('a battle from before the first link that the mod sends after it stays counted once and visible', async () => {
  for (const n of [1, 3]) for (const late of ['post', 'poll']) {
    const t = await setup();
    tracked(t);
    api(t, n);
    const a = await person(t, 'a');
    await link(t, a.userId);
    const before = await owns(t, a);
    assert.equal(JSON.parse(before)[1].length, 1);
    const token = await key(t, a);
    // The matching runs with the POST; or the row waits and the matching after a poll sees both.
    if (late === 'poll') t.db.prepare("UPDATE records SET source = 'later'").run();
    assert.deepEqual(await send(t, 1, token), [200, { ok: true, duplicate: false, arena_unique_id: '1', recorded: true }]);
    if (late === 'poll') t.db.prepare("UPDATE records SET source = 'api' WHERE source = 'later'").run();
    await matchPending(t.env, live());
    const label = `${n} ${late}`;
    assert.equal(await owns(t, a), before, label);
    assert.deepEqual(records(t), [{ source: 'api', status: 'final', battles: n, damage: 1000 * n, e: null }, { source: 'mod', status: 'pending', battles: 1, damage: 1000, e: null }], label);
    await matchPending(t.env, live() + UNMATCHED_AFTER + 10);
    assert.equal(await owns(t, a), before, label);
    assert.equal(records(t)[1].status, 'unmatched');
    // The next owner sees the public history of before the first link, as always, and nothing else.
    assert.equal((await call(t, a, '/api/auth/games/unlink', game)).status, 200);
    const b = await person(t, 'b');
    await link(t, b.userId);
    assert.equal(await owns(t, b), before, label);
  }
});

test('both rows from before the link still pair, also when the matching comes after it', async () => {
  const t = await setup();
  tracked(t);
  api(t);
  assert.deepEqual((await send(t, 1))[0], 200);
  assert.deepEqual(records(t).map((r) => [r.source, r.status]), [['mod', 'final']]);
  // The second one waits: its API row is written, the link comes, then the matching.
  assert.equal((await send(t, 2, null, { damage: 700 }))[0], 200);
  t.db.prepare('UPDATE records SET detected_at = detected_at - 60').run();
  api(t, 1, { damage: 700 });
  const a = await person(t, 'a');
  await link(t, a.userId);
  await matchPending(t.env, live());
  assert.deepEqual(records(t).map((r) => [r.source, r.status, r.damage]), [['mod', 'final', 1000], ['mod', 'final', 700]]);
  assert.equal(JSON.parse(await owns(t, a))[1].length, 2);
});

test('inside an epoch, and for accounts nobody ever linked, the pairs are the same as before', async () => {
  const t = await setup();
  tracked(t);
  const a = await person(t, 'a');
  const clock = Date.now;
  Date.now = () => clock() - 700_000;
  try { await link(t, a.userId); } finally { Date.now = clock; }
  const token = await key(t, a);
  // A poll writes with the time it was started for, here a moment before the link: the epoch decides.
  const linked = t.db.prepare('SELECT protected_at p FROM player_state WHERE account_id = ?').get(ACC).p;
  api(t, 1, { detected_at: linked - 1 });
  assert.equal((await send(t, 1, token))[0], 200);
  assert.deepEqual(records(t).map((r) => [r.source, r.status, r.e !== null]), [['mod', 'final', true]]);

  tracked(t, 701);
  api(t, 2, {}, 701);
  assert.equal((await send(t, 2, null, {}, 701))[0], 200);
  assert.deepEqual(t.db.prepare('SELECT source, status, battles FROM records WHERE account_id = 701 ORDER BY id').all().map((r) => Object.values(r)), [['api', 'final', 1], ['mod', 'final', 1]]);
});

test('without a key: a link that lands before the write wins, and the answer is that of a linked account', async () => {
  const answers = [];
  for (const fields of [{}, { bonus_type: 2 }]) {
    const t = await setup();
    tracked(t);
    api(t);
    const a = await person(t, 'a');
    const stored = JSON.stringify([t.db.prepare('SELECT mod_last_seen FROM players').all(), records(t)]);
    const undo = hooked(t, /INSERT INTO mod_battles/, () => link(t, a.userId));
    answers.push(await send(t, 1, null, fields));
    undo();
    assert.equal(JSON.stringify([t.db.prepare('SELECT mod_last_seen FROM players').all(), records(t)]), stored, 'also not when the mod was last seen');
    assert.equal(t.db.prepare('SELECT count(*) n FROM mod_battles WHERE account_id = 700').get().n, 0);
    answers.push(await send(t, 2, null, fields), await send(t, 3, null, fields, 999));
  }
  for (const answer of answers) assert.deepEqual(answer, [403, { error: 'player is not tracked by the site' }]);
});

test('without a key: a repeat after the link gets the same refusal, not the word duplicate', async () => {
  const t = await setup();
  tracked(t);
  const a = await person(t, 'a');
  assert.equal((await send(t, 1))[0], 200);
  assert.deepEqual(await send(t, 1), [200, { ok: true, duplicate: true, arena_unique_id: '1', recorded: true }]);
  const undo = hooked(t, /AS known/, () => link(t, a.userId));
  assert.deepEqual(await send(t, 1), [403, { error: 'player is not tracked by the site' }]);
  undo();
});

test('a repeat whose right is lost while it is being answered gets the answer of the lost right', async () => {
  const keyless = await setup();
  tracked(keyless);
  const b = await person(keyless, 'b');
  assert.equal((await send(keyless, 1))[0], 200);
  const undoLink = hooked(keyless, /AS still/, () => link(keyless, b.userId));
  assert.deepEqual(await send(keyless, 1), [403, { error: 'player is not tracked by the site' }]);
  undoLink();
  for (const [between, answer] of [
    [(t) => t.db.prepare('UPDATE battlesync_tokens SET revoked_at = ?').run(live()), [401, { error: 'invalid token' }]],
    [async (t, a) => assert.equal((await call(t, a, '/api/auth/games/pause', game)).status, 200), [200, { ok: true, ignored: 'paused', duplicate: false, arena_unique_id: '1', recorded: false }]],
  ]) {
    const t = await setup();
    tracked(t);
    const a = await person(t, 'a');
    await link(t, a.userId);
    const token = await key(t, a);
    assert.equal((await send(t, 1, token))[0], 200);
    const undo = hooked(t, /AS still/, () => between(t, a));
    assert.deepEqual(await send(t, 1, token), answer);
    undo();
  }
});

test('a new key that only repeats a stored battle is shown as used', async () => {
  const t = await setup();
  tracked(t);
  const a = await person(t, 'a');
  await link(t, a.userId);
  assert.equal((await send(t, 1, await key(t, a)))[0], 200);
  t.db.exec('UPDATE battlesync_tokens SET last_used_at = NULL');
  assert.equal((await send(t, 1, await key(t, a)))[1].duplicate, true);
  assert.equal(t.db.prepare('SELECT count(*) n FROM battlesync_tokens WHERE last_used_at IS NOT NULL').get().n, 1);
});

test('with a key: a revoke or a pause that lands before the write leaves no trace of the battle', async () => {
  const seen = (t) => JSON.stringify([t.db.prepare('SELECT mod_last_seen FROM players WHERE account_id = ?').get(ACC), t.db.prepare('SELECT last_used_at FROM battlesync_tokens').all()]);
  for (const [name, between, answer] of [
    ['revoke', (t) => t.db.prepare('UPDATE battlesync_tokens SET revoked_at = ?').run(live()), [401, { error: 'invalid token' }]],
    ['pause', async (t, a) => assert.equal((await call(t, a, '/api/auth/games/pause', game)).status, 200), [200, { ok: true, ignored: 'paused', duplicate: false, arena_unique_id: '2', recorded: false }]],
  ]) {
    const t = await setup();
    tracked(t);
    const a = await person(t, 'a');
    await link(t, a.userId);
    const token = await key(t, a);
    assert.equal((await send(t, 1, token))[0], 200);
    assert.notEqual(t.db.prepare('SELECT mod_last_seen s FROM players WHERE account_id = ?').get(ACC).s, null);
    t.db.exec('UPDATE players SET mod_last_seen = 5; UPDATE battlesync_tokens SET last_used_at = 5');
    // A repeat of a stored battle still counts as a sign of life, once an hour.
    assert.equal((await send(t, 1, token))[1].duplicate, true);
    assert.ok(JSON.parse(seen(t))[0].mod_last_seen > 5 && JSON.parse(seen(t))[1][0].last_used_at > 5);
    const writes = () => t.db.prepare('SELECT total_changes() n').get().n;
    const written = writes();
    assert.equal((await send(t, 1, token))[1].duplicate, true);
    assert.equal(writes(), written);
    t.db.exec('UPDATE players SET mod_last_seen = 5; UPDATE battlesync_tokens SET last_used_at = 5');
    const before = seen(t);
    const undo = hooked(t, /INSERT INTO mod_battles/, () => between(t, a));
    assert.deepEqual(await send(t, 2, token), answer, name);
    undo();
    assert.equal(seen(t), before, name);
    assert.equal(t.db.prepare('SELECT count(*) n FROM mod_battles WHERE account_id = 700').get().n, 1);
  }
});
