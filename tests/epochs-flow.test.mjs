// Ownership epochs through the real write paths: the poll, POST /battle with a BattleSync token,
// the matching of both, unlink and a second owner. The WG API is a local double; this does not
// prove the real WG API or workerd behave the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';
import { poll } from '../worker/src/poll.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';
import { origin, setup } from './harness.mjs';

const live = () => Math.floor(Date.now() / 1000);
const ACC = 700;

function world(t) {
  const accounts = {};
  const auth = globalThis.fetch;
  const stamp = live();
  const add = (id, battles = 100) => {
    accounts[id] = { nickname: 'P' + id, battles, last: stamp - 7200, tanks: { 1: { battles, wins: 0, losses: 0, damage_dealt: 0,
      spotted: 0, frags: 0, dropped_capture_points: 0, survived_battles: 0, xp: 0 } } };
  };
  const play = (id, damage = 1000) => {
    const a = accounts[id];
    a.battles++;
    a.last = live() - 10;
    const r = a.tanks[1];
    r.battles++;
    r.wins++;
    r.damage_dealt += damage;
    r.xp += 500;
  };
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (!url.searchParams.has('extra')) return auth(input, init);
    const data = {};
    for (const id of url.searchParams.get('account_id').split(',')) {
      const a = accounts[id];
      if (!a) continue;
      data[id] = url.pathname.endsWith('/account/info/')
        ? { nickname: a.nickname, last_battle_time: a.last, updated_at: a.last, statistics: { random: { battles: a.battles } } }
        : Object.entries(a.tanks).map(([tank_id, random]) => ({ tank_id: Number(tank_id), random: { ...random } }));
    }
    return Response.json({ status: 'ok', data });
  };
  const env = { ...t.env, WG_APP_ID: 'wgid', WG_BASE: 'https://wg.test/wot' };
  return { add, play, poll: (now = live()) => poll(env, now) };
}

async function seed(t, sub, games = []) {
  const store = userStore(t.env);
  const reg = store.registration({ provider: 'google', issuer: 'https://accounts.google.com', sub });
  await t.env.DB.batch(reg.statements);
  for (const g of games) await t.env.DB.batch(store.linkGame(reg.userId, { provider: 'wg', region: 'eu', accountId: g, nickname: 'P' + g }));
  const cookie = (await issueSession(t.env, reg.userId)).split(';')[0];
  const csrf = (await (await worker.fetch(new Request(origin + '/api/auth/session', { headers: { Cookie: cookie } }), t.env, {})).json()).csrf;
  return { userId: reg.userId, cookie, csrf };
}
const post = (t, who, path, body) => worker.fetch(new Request(origin + path, { method: 'POST',
  headers: { Cookie: who.cookie, Origin: origin, 'X-CSRF-Token': who.csrf, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), t.env, {});
const get = async (t, who, path) => {
  const res = await worker.fetch(new Request(origin + path, { headers: { Cookie: who.cookie } }), t.env, {});
  return { status: res.status, json: await res.json().catch(() => null) };
};
async function battle(t, body, token) {
  const res = await worker.fetch(new Request(origin + '/battle', { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) }), t.env, {});
  return { status: res.status, body: await res.json() };
}
const body = (arena, ts) => ({ schema: 1, mod: '0.4.0', key: { arena_unique_id: String(arena), account_id: ACC },
  summary: { tank_id: 1, ts, bonus_type: 1, wins: 1, losses: 0, damage: 1000, spotted: 0, frags: 0, def: 0, survived: 0, xp: 500 } });
const epochs = (t) => t.db.prepare('SELECT id,user_id,linked_at,unlinked_at FROM game_ownership_epochs ORDER BY id').all().map((e) => ({ ...e }));
const epochOfArena = (t, arena) => t.db.prepare("SELECT epoch_id e FROM records WHERE arena_unique_id=?").get(String(arena)).e;

test('poll, BattleSync and matching stay inside one epoch; a delayed payload cannot move to the next owner', async () => {
  const t = await setup();
  const w = world(t);
  w.add(ACC);
  const a = await seed(t, 'a', [ACC]);
  const b = await seed(t, 'b');
  await w.poll(live() - 1); // baseline of A's epoch
  const created = await post(t, a, '/api/auth/games/tokens/create', { region: 'eu', account_id: ACC });
  assert.equal(created.status, 201);
  const tokenA = (await created.json()).token;

  // A battle: the poll records it from the API, the mod sends the same battle; they pair in the epoch.
  w.play(ACC);
  await w.poll(live());
  const e = epochs(t);
  assert.equal(e.length, 1);
  assert.equal(t.db.prepare("SELECT epoch_id e FROM records WHERE source='api' AND account_id=700").get().e, e[0].id);
  const sent = await battle(t, body(1, live() + 1), tokenA);
  assert.deepEqual([sent.status, sent.body.recorded], [200, true]);
  assert.equal(epochOfArena(t, 1), e[0].id);
  assert.equal(t.db.prepare('SELECT epoch_id e FROM mod_battles WHERE arena_unique_id=?').get('1').e, e[0].id);
  assert.equal(t.db.prepare("SELECT status FROM records WHERE arena_unique_id='1'").get().status, 'final');
  assert.equal(t.db.prepare("SELECT count(*) n FROM records WHERE source='api' AND account_id=700").get().n, 0, 'the API row was replaced inside the epoch');

  // A unlinks. A delayed payload with A's old key is refused; nothing is written.
  assert.equal((await post(t, a, '/api/auth/games/unlink', { region: 'eu', account_id: ACC })).status, 200);
  const late = await battle(t, body(2, live() + 1), tokenA);
  assert.equal(late.status, 401);
  assert.equal(t.db.prepare('SELECT count(*) n FROM mod_battles WHERE account_id=700').get().n, 1);
  // The poll writes nothing for a stopped game even if the player keeps playing.
  w.play(ACC);
  await w.poll(live());
  assert.equal(t.db.prepare('SELECT count(*) n FROM records WHERE account_id=700').get().n, 1);

  // B links the game, a new baseline is taken, B's key is B's own.
  await t.env.DB.batch(userStore(t.env).linkGame(b.userId, { provider: 'wg', region: 'eu', accountId: ACC, nickname: 'P' + ACC }));
  assert.equal(epochs(t).length, 2);
  await w.poll(live());
  const tokenB = (await (await post(t, b, '/api/auth/games/tokens/create', { region: 'eu', account_id: ACC })).json()).token;
  // A battle that ended before B's epoch cannot be delivered into it, even with B's valid key.
  const old = await battle(t, body(3, epochs(t)[1].linked_at - 5), tokenB);
  assert.equal(old.status, 200);
  assert.equal(old.body.ignored, 'before_tracking');
  assert.equal(t.db.prepare("SELECT count(*) n FROM mod_battles WHERE arena_unique_id='3'").get().n, 0);
  // B's own battle lands in B's epoch.
  w.play(ACC);
  await w.poll(live());
  const own = await battle(t, body(4, live() + 1), tokenB);
  assert.equal(own.body.recorded, true);
  assert.equal(epochOfArena(t, 4), epochs(t)[1].id);

  // What each user can read afterwards.
  assert.equal((await get(t, a, `/api/me/battles?game=${ACC}`)).status, 404);
  const mine = await get(t, b, `/api/me/battles?game=${ACC}`);
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.json.items.map((i) => i.source), ['mod']);
  assert.equal((await get(t, b, `/api/me/battles/1?game=${ACC}`)).status, 404, "A's battle detail is not B's");
  assert.deepEqual(t.db.prepare('PRAGMA foreign_key_check').all(), []);
});
