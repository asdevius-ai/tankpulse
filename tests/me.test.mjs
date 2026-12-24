// Phase 05.3: the private owner API under /api/me/ on the real SQL in node:sqlite. Users are
// created the way the Worker does after a verified sign-in (userStore + issueSession); history
// rows are written the way the poll and the mod write them, so the epoch triggers stamp them.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';
import { matchStatements } from '../worker/src/mod.js';
import { origin, setup } from './harness.mjs';

// Battle times lie an hour ahead of the clock so they never fall before an epoch that starts
// "now"; detected_at and the legacy cut-off use the live clock, as the poll does.
const live = () => Math.floor(Date.now() / 1000);
const NOW = live() + 3600;
const ACC = 500;
const GOOGLE = 'https://accounts.google.com';

async function seed(t, sub, games = []) {
  const store = userStore(t.env);
  const reg = store.registration({ provider: 'google', issuer: GOOGLE, sub });
  await t.env.DB.batch(reg.statements);
  for (const g of games) await t.env.DB.batch(store.linkGame(reg.userId, { provider: 'wg', region: 'eu', accountId: g, nickname: 'P' + g }));
  const cookie = (await issueSession(t.env, reg.userId)).split(';')[0];
  const who = { userId: reg.userId, cookie };
  who.csrf = (await (await worker.fetch(new Request(origin + '/api/auth/session', { headers: { Cookie: cookie } }), t.env, {})).json()).csrf;
  return who;
}

async function call(t, who, path, { method = 'GET', body, headers = {}, csrf = true, org = origin } = {}) {
  const h = { ...headers };
  if (who && who.cookie) h.Cookie = who.cookie;
  if (method !== 'GET') {
    if (org) h.Origin = org;
    if (csrf && who) h['X-CSRF-Token'] = who.csrf;
  }
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const res = await worker.fetch(new Request(origin + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), t.env, {});
  const type = res.headers.get('Content-Type') || '';
  return { res, status: res.status, json: type.includes('json') ? await res.json() : null, bytes: type.includes('json') ? null : new Uint8Array(await res.arrayBuffer()) };
}
const get = (t, who, path) => call(t, who, path);

let arenaSeq = 1000;
function apiRecord(t, account, ts, { detected = live(), damage = 100, battles = 1, tank = 1 } = {}) {
  return t.db.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
    VALUES (?,?,?,?,?,0,?,0,0,0,0,10,?,'api','final')`).run(account, tank, ts, battles, battles, damage * battles, detected).lastInsertRowid;
}
function modBattle(t, account, ts, { detected = live(), damage = 777, detail = true } = {}) {
  const arena = String(++arenaSeq);
  t.db.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,arena_unique_id,status)
    VALUES (?,1,?,1,1,0,?,0,0,0,0,10,?,'mod',?,'final')`).run(account, ts, damage, detected, arena);
  t.db.prepare('INSERT INTO mod_battles(arena_unique_id,account_id,ts,received_at,summary,detail) VALUES (?,?,?,?,?,?)')
    .run(arena, account, ts, detected, '{}', detail ? Uint8Array.from([1, 2, 3, Number(arena) % 256]) : null);
  return arena;
}
const unlinkRoute = (t, who, account) => call(t, who, '/api/auth/games/unlink', { method: 'POST', body: { region: 'eu', account_id: account } });
const relink = (t, who, account) => userStore(t.env).linkGame(who.userId, { provider: 'wg', region: 'eu', accountId: account, nickname: 'P' + account });

// The scenario of the owner's brief on one game: legacy history, A, nobody, B, nobody, A again.
async function scenario(t) {
  const a = await seed(t, 'a');
  const b = await seed(t, 'b');
  const ids = {};
  t.db.prepare('INSERT INTO players(account_id,nickname,added_at) VALUES (?,?,1)').run(ACC, 'P' + ACC);
  // Before the first link: public API rows (class B) and a confirmed token-less BattleSync row (class C).
  ids.legacyApi = apiRecord(t, ACC, live() - 5000, { detected: live() - 5000, damage: 11 });
  ids.legacyMod = modBattle(t, ACC, live() - 4000, { detected: live() - 4000, damage: 99 });
  await t.env.DB.batch(relink(t, a, ACC));
  ids.a1 = apiRecord(t, ACC, NOW + 10, { damage: 21 });
  ids.a1mod = modBattle(t, ACC, NOW + 11, { damage: 22 });
  assert.equal((await unlinkRoute(t, a, ACC)).status, 200);
  ids.orphan = apiRecord(t, ACC, NOW + 20, { damage: 31 }); // written while nobody holds the game
  ids.orphanMod = modBattle(t, ACC, NOW + 21, { damage: 32 });
  await t.env.DB.batch(relink(t, b, ACC));
  ids.b1 = apiRecord(t, ACC, NOW + 30, { damage: 41 });
  ids.b1mod = modBattle(t, ACC, NOW + 31, { damage: 42 });
  assert.equal((await unlinkRoute(t, b, ACC)).status, 200);
  await t.env.DB.batch(relink(t, a, ACC));
  ids.a2 = apiRecord(t, ACC, NOW + 40, { damage: 51 });
  ids.a2mod = modBattle(t, ACC, NOW + 41, { damage: 52 });
  return { a, b, ids };
}
const damages = (json) => json.items.map((i) => i.damage).sort((x, y) => x - y);

test('profile: defaults, partial update, validation, hostile text never stored', async () => {
  const t = await setup();
  const u = await seed(t, 'u', [ACC]);
  const first = await get(t, u, '/api/me/profile');
  assert.equal(first.status, 200);
  assert.deepEqual(first.json.profile, { display_name: 'P500', name: 'P500', initials: 'P5', bio: '', avatar: { kind: 'initials', id: null },
    primary_game: { region: 'eu', account_id: ACC, nickname: 'P500' }, created_at: first.json.profile.created_at, updated_at: first.json.profile.updated_at });
  const patch = (body, who = u) => call(t, who, '/api/me/profile', { method: 'PATCH', body });
  let r = await patch({ display_name: '  Танкіст Іван  ' });
  assert.equal(r.status, 200);
  assert.equal(r.json.profile.display_name, 'Танкіст Іван');
  assert.equal(r.json.profile.initials, 'ТІ');
  r = await patch({ bio: 'Рядок 1\r\nРядок 2' });
  assert.equal(r.json.profile.bio, 'Рядок 1\nРядок 2');
  assert.equal(r.json.profile.display_name, 'Танкіст Іван', 'a partial update keeps other fields');
  r = await patch({ avatar: { kind: 'builtin', id: 16 } });
  assert.deepEqual(r.json.profile.avatar, { kind: 'builtin', id: 16 });
  r = await patch({ avatar: { kind: 'initials' } });
  assert.deepEqual(r.json.profile.avatar, { kind: 'initials', id: null });
  r = await patch({ display_name: null });
  assert.equal(r.json.profile.name, 'P500', 'reset falls back to the primary game nickname');
  r = await patch({ display_name: '   ' });
  assert.equal(r.json.profile.display_name, null);
  const bad = [
    {}, { x: 1 }, { display_name: 5 }, { display_name: 'a'.repeat(33) }, { display_name: '<img src=x onerror=alert(1)>' },
    { display_name: 'a\u0000b' }, { display_name: 'a\u202Eb' }, { display_name: 'a\nb' }, { display_name: 'a\u200Bb' },
    { bio: 'x'.repeat(281) }, { bio: '<script>alert(1)</script>' }, { bio: 'a\u0007b' }, { bio: 'a\u202Eb' }, { bio: {} },
    { avatar: { kind: 'builtin', id: 0 } }, { avatar: { kind: 'builtin', id: 17 } }, { avatar: { kind: 'builtin', id: '3' } },
    { avatar: { kind: 'upload', id: 1 } }, { avatar: { kind: 'initials', id: 3 } }, { avatar: 'builtin' }, { handle: 'x' },
  ];
  for (const body of bad) {
    r = await patch(body);
    assert.equal(r.status, 400, JSON.stringify(body));
  }
  assert.deepEqual(Object.keys((await patch({ bio: '<b>' })).json), ['error']);
  assert.equal((await get(t, u, '/api/me/profile')).json.profile.bio, 'Рядок 1\nРядок 2');
  // Injection-looking text that is allowed is stored and returned as plain data.
  r = await patch({ display_name: "x'); DROP TABLE users;--", bio: '"; alert(1) //' });
  assert.equal(r.status, 200);
  assert.equal(r.json.profile.display_name, "x'); DROP TABLE users;--");
  assert.equal(t.db.prepare('SELECT count(*) n FROM users').get().n, 1);
  assert.ok(t.db.prepare("SELECT count(*) n FROM audit_logs WHERE action='profile_update'").get().n >= 5);
});

test('profile: writes need Origin, CSRF and a session; another user is untouched', async () => {
  const t = await setup();
  const u = await seed(t, 'u', [ACC]);
  const v = await seed(t, 'v', [501]);
  const body = { display_name: 'Mine' };
  assert.equal((await call(t, u, '/api/me/profile', { method: 'PATCH', body, csrf: false })).status, 403);
  assert.equal((await call(t, u, '/api/me/profile', { method: 'PATCH', body, headers: { 'X-CSRF-Token': v.csrf }, csrf: false })).status, 403);
  assert.equal((await call(t, u, '/api/me/profile', { method: 'PATCH', body, org: null })).status, 403);
  assert.equal((await call(t, u, '/api/me/profile', { method: 'PATCH', body, org: 'https://evil.example' })).status, 403);
  assert.equal((await call(t, null, '/api/me/profile', { method: 'PATCH', body })).status, 401);
  assert.equal((await call(t, u, '/api/me/profile', { method: 'PATCH', body: 'not json-object' })).status, 400);
  assert.equal((await call(t, u, '/api/me/profile', { method: 'POST', body })).status, 405);
  assert.equal((await call(t, u, '/api/me/profile', { method: 'DELETE' })).status, 405);
  assert.equal((await call(t, u, '/api/me/nothing')).status, 404);
  assert.equal((await get(t, v, '/api/me/profile')).json.profile.display_name, 'P501');
  assert.equal((await call(t, u, '/api/me/profile', { method: 'PATCH', body })).status, 200);
  assert.equal((await get(t, v, '/api/me/profile')).json.profile.display_name, 'P501');
  assert.equal((await get(t, null, '/api/me/profile')).status, 401);
  // Too many writes.
  let last;
  for (let i = 0; i < 31; i++) last = await call(t, u, '/api/me/profile', { method: 'PATCH', body: { bio: 'x' + i } });
  assert.equal(last.status, 429);
  assert.equal((await call(t, v, '/api/me/profile', { method: 'PATCH', body: { bio: 'ok' } })).status, 200, 'per user');
});

test('every response is private, no-store, also errors and binary', async () => {
  const t = await setup();
  const u = await seed(t, 'u', [ACC]);
  const arena = modBattle(t, ACC, NOW + 5);
  const paths = ['/api/me/profile', '/api/me/games', '/api/me/collection', `/api/me/stats?game=${ACC}`, `/api/me/battles?game=${ACC}`,
    `/api/me/battles/${arena}?game=${ACC}`, '/api/me/privacy', '/api/me/stats', '/api/me/nothing', `/api/me/battles/999?game=${ACC}`];
  for (const p of paths) {
    const r = await get(t, u, p);
    assert.equal(r.res.headers.get('Cache-Control'), 'private, no-store', p);
    assert.equal(r.res.headers.get('X-Content-Type-Options'), 'nosniff', p);
    assert.equal(r.res.headers.get('Access-Control-Allow-Origin'), null, p);
  }
  assert.equal((await get(t, null, '/api/me/profile')).res.headers.get('Cache-Control'), 'private, no-store');
});

test('privacy: eight private-by-default categories, Public and unknown refused', async () => {
  const t = await setup();
  const u = await seed(t, 'u', [ACC]);
  const v = await seed(t, 'v');
  const r = await get(t, u, '/api/me/privacy');
  assert.deepEqual(r.json.categories.map((c) => [c.category, c.level]), [['profile', 'private'], ['games', 'private'], ['stats', 'private'],
    ['battles', 'private'], ['battle_details', 'private'], ['friends', 'private'], ['achievements', 'private'], ['leaderboard', 'private']]);
  const patch = (body, who = u) => call(t, who, '/api/me/privacy', { method: 'PATCH', body });
  const p = await patch({ friends: 'private', stats: 'friends' });
  assert.equal(p.status, 200);
  const by = Object.fromEntries(p.json.categories.map((c) => [c.category, c.level]));
  assert.equal(by.friends, 'private');
  assert.equal(by.stats, 'friends');
  // Only what a friend can read by now may be opened to friends. The form offers no Public, also not
  // for the rating of all players, which has its own button (tests/board.test.mjs).
  assert.deepEqual(p.json.categories.filter((c) => c.allowed.includes('friends')).map((c) => c.category), ['profile', 'games', 'stats', 'battles', 'friends', 'achievements']);
  assert.ok(p.json.categories.every((c) => c.allowed[0] === 'private' && !c.allowed.includes('public')));
  assert.equal((await get(t, v, '/api/me/privacy')).json.categories.find((c) => c.category === 'stats').level, 'private');
  for (const [body, status] of [[{ stats: 'public' }, 409], [{ battles: 'public' }, 409], [{ battle_details: 'friends' }, 409],
    [{ achievements: 'public' }, 409], [{ battles: 'friends', battle_details: 'friends' }, 409], [{ leaderboard: 'friends' }, 409],
    [{ secret: 'private' }, 400], [{ stats: 'everyone' }, 400], [{ stats: 1 }, 400], [{}, 400], [{ stats: null }, 400]]) {
    assert.equal((await patch(body)).status, status, JSON.stringify(body));
  }
  // A refused request changes nothing, also the valid part of a mixed one.
  assert.equal((await patch({ games: 'friends', stats: 'public' })).status, 409);
  assert.equal((await get(t, u, '/api/me/privacy')).json.categories.find((c) => c.category === 'games').level, 'private');
  assert.equal((await call(t, u, '/api/me/privacy', { method: 'PATCH', body: { games: 'friends' }, csrf: false })).status, 403);
  assert.equal(t.db.prepare("SELECT count(*) n FROM audit_logs WHERE action='privacy_update'").get().n, 1);
});

test('history visibility across owners: A, nobody, B, nobody, A again', async () => {
  const t = await setup();
  const { a, b, ids } = await scenario(t);
  const stats = (who, q = '') => get(t, who, `/api/me/stats?game=${ACC}${q}`);
  const battles = (who, q = '') => get(t, who, `/api/me/battles?game=${ACC}&limit=100${q}`);

  // A holds the game again: both confirmed rows from before the first link (B and C, ADR-024) + own
  // epochs 1 and 3. Not B's epoch, not the orphan rows.
  let r = await battles(a);
  assert.equal(r.status, 200);
  assert.deepEqual(damages(r.json), [11, 21, 22, 51, 52, 99]);
  assert.ok(r.json.items.every((i) => !('detected_at' in i) && !('account_id' in i)));
  r = await stats(a);
  assert.equal(r.json.battles, 6);
  assert.equal(r.json.tanks.reduce((s, x) => s + x.damage, 0), 11 + 21 + 22 + 51 + 52 + 99);
  assert.equal(r.json.scope, 'tankpulse_history');
  const col = (await get(t, a, '/api/me/collection?counts=1')).json.games[0];
  assert.equal(col.recorded.battles, 6);
  assert.equal(col.recorded.records, 6);

  // B has no game now: nothing, and the answer equals an unknown game's answer.
  for (const path of [`/api/me/stats?game=${ACC}`, `/api/me/battles?game=${ACC}`, `/api/me/battles/${ids.b1mod}?game=${ACC}`]) {
    const gone = await get(t, b, path);
    const unknown = await get(t, b, path.replace(`game=${ACC}`, 'game=987654'));
    assert.equal(gone.status, 404, path);
    assert.deepEqual(gone.json, unknown.json, path);
  }
  assert.deepEqual((await get(t, b, '/api/me/games')).json.games, []);
  assert.deepEqual((await get(t, b, '/api/me/collection?counts=1')).json.games, []);

  // Detail: A reads own detail rows, never B's, the orphan's, or the legacy BattleSync row.
  for (const [arena, status] of [[ids.a1mod, 200], [ids.a2mod, 200], [ids.b1mod, 404], [ids.orphanMod, 404], [ids.legacyMod, 404]]) {
    assert.equal((await get(t, a, `/api/me/battles/${arena}?game=${ACC}`)).status, status, arena);
  }
  const items = (await battles(a)).json.items;
  assert.deepEqual(items.filter((i) => i.arena).map((i) => i.damage).sort(), [22, 52], 'only readable details are announced');

  // A unlinks: access stops. B links the game: the rows from before the first link plus its own epoch only.
  assert.equal((await unlinkRoute(t, a, ACC)).status, 200);
  assert.equal((await get(t, a, `/api/me/battles?game=${ACC}`)).status, 404, 'access stops at unlink');
  assert.equal((await get(t, a, `/api/me/battles/${ids.a1mod}?game=${ACC}`)).status, 404);
  assert.equal((await stats(a)).status, 404);
  await t.env.DB.batch(relink(t, b, ACC));
  assert.deepEqual(damages((await battles(b)).json), [11, 41, 42, 99]);
  assert.equal((await stats(b)).json.battles, 4);
  assert.equal((await get(t, b, `/api/me/battles/${ids.b1mod}?game=${ACC}`)).status, 200);
  for (const arena of [ids.a1mod, ids.a2mod, ids.orphanMod, ids.legacyMod]) assert.equal((await get(t, b, `/api/me/battles/${arena}?game=${ACC}`)).status, 404, arena);
  assert.equal((await get(t, b, '/api/me/collection?counts=1')).json.games[0].recorded.battles, 4);

  // A comes back a third time and still gets only its own two epochs plus legacy.
  assert.equal((await unlinkRoute(t, b, ACC)).status, 200);
  await t.env.DB.batch(relink(t, a, ACC));
  assert.deepEqual(damages((await battles(a)).json), [11, 21, 22, 51, 52, 99]);
  // Every number a hidden row could reach: totals, period windows, last N.
  r = await stats(a, `&from=${NOW + 25}&to=${NOW + 100}`);
  assert.equal(r.json.battles, 2, 'period window: only A rows between the epochs, B and the orphan excluded');
  assert.equal(r.json.tanks[0].first_ts, NOW + 40);
  r = await stats(a, '&n=3');
  assert.equal(r.json.battles, 3);
  assert.equal(r.json.tanks[0].damage, 52 + 51 + 22);
  // The raw rows are all still there: nothing was deleted or reassigned.
  assert.equal(t.db.prepare('SELECT count(*) n FROM records WHERE account_id=?').get(ACC).n, 10);
  assert.equal(t.db.prepare('SELECT count(*) n FROM mod_battles WHERE account_id=?').get(ACC).n, 5);
  assert.equal(t.db.prepare('SELECT count(*) n FROM game_ownership_epochs WHERE account_id=?').get(ACC).n, 5);
  assert.deepEqual(t.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('class check: rows from before the first link (B and confirmed C) only for the current holder', async () => {
  const t = await setup();
  const u = await seed(t, 'u');
  const w = await seed(t, 'w');
  t.db.prepare('INSERT INTO players(account_id,nickname,added_at) VALUES (?,?,1)').run(ACC, 'P' + ACC);
  apiRecord(t, ACC, live() - 900, { detected: live() - 900, damage: 5 });
  const legacy = modBattle(t, ACC, live() - 800, { detected: live() - 800, damage: 6 });
  // Not held by anyone: nobody reads the legacy rows through /api/me.
  assert.equal((await get(t, u, `/api/me/stats?game=${ACC}`)).status, 404);
  await t.env.DB.batch(relink(t, u, ACC));
  const r = await get(t, u, `/api/me/battles?game=${ACC}`);
  assert.deepEqual(r.json.items.map((i) => [i.source, i.damage, i.verified, i.arena]), [['mod', 6, true, null], ['api', 5, true, null]], 'the battle, but no way to its detail');
  assert.ok(r.json.items.every((i) => !Object.values(i).map(String).includes(legacy)), 'no field gives the arena id');
  assert.equal((await get(t, u, `/api/me/battles/${legacy}?game=${ACC}`)).status, 404, 'the detail stays closed');
  assert.equal((await get(t, w, `/api/me/battles?game=${ACC}`)).status, 404);
  assert.equal((await get(t, w, `/api/me/battles/${legacy}?game=${ACC}`)).status, 404);
  // Unmatched / pending mod rows and non-final rows never count.
  t.db.prepare("UPDATE records SET status='unmatched' WHERE source='mod'").run();
  assert.equal((await get(t, u, `/api/me/stats?game=${ACC}`)).json.battles, 1);
});

test('BattleSync rows without an epoch: only confirmed ones recorded before the first link are read', async () => {
  const t = await setup();
  const u = await seed(t, 'u');
  t.db.prepare('INSERT INTO players(account_id,nickname,added_at) VALUES (?,?,1)').run(ACC, 'P' + ACC);
  await t.env.DB.batch(relink(t, u, ACC));
  const first = t.db.prepare('SELECT protected_at p FROM player_state WHERE account_id=?').get(ACC).p;
  // Written while nobody holds the game, so no row gets an epoch. Each has a tank of its own, so that
  // the list of tanks shows it too.
  assert.equal((await unlinkRoute(t, u, ACC)).status, 200);
  const put = (tank, detected, status, ts = first - 50) => {
    const arena = modBattle(t, ACC, ts, { detected, damage: tank });
    t.db.prepare('UPDATE records SET tank_id=?, status=? WHERE arena_unique_id=?').run(tank, status, arena);
  };
  put(10, first - 1, 'final');
  put(11, first, 'final'); // recorded in the second of the link: not before it
  put(12, first + 5, 'final'); // fought before the link, sent after it
  put(13, first + 5, 'final', first + 5); // after the link, outside every epoch
  // Newer than the last battle the API knows: a pending row of an epoch would be shown.
  put(14, first - 1, 'pending');
  put(15, first - 1, 'pending', NOW);
  put(16, first - 1, 'unmatched');
  put(17, first - 1, 'unmatched', NOW);
  assert.equal(t.db.prepare('SELECT count(*) n FROM records WHERE account_id=? AND epoch_id IS NULL').get(ACC).n, 8);
  await t.env.DB.batch(relink(t, u, ACC));
  const own = modBattle(t, ACC, NOW, { damage: 18 });
  t.db.prepare("UPDATE records SET tank_id=18, status='pending' WHERE arena_unique_id=?").run(own);

  const read = async (path) => (await get(t, u, path)).json;
  for (const q of ['', '&sort=damage', '&sort=oldest', '&source=mod', '&result=win']) {
    assert.deepEqual((await read(`/api/me/battles?game=${ACC}${q}`)).items.map((i) => [i.tank_id, i.verified]).sort(), [[10, true], [18, false]], q);
  }
  assert.deepEqual((await read(`/api/me/battles/tanks?game=${ACC}`)).tanks, [10, 18]);
  for (const q of ['', `&from=0&to=${NOW + 10}`, `&from=${first - 90 * 86400}&to=${first + 86400}`]) {
    assert.deepEqual((await read(`/api/me/stats?game=${ACC}${q}`)).tanks.map((x) => x.tank_id), [10], q);
  }
  assert.equal((await read('/api/me/collection?counts=1')).games[0].recorded.records, 1);
  assert.deepEqual((await read(`/api/me/battles?game=${ACC}`)).items.filter((i) => i.arena).map((i) => i.tank_id), [18], 'only the own epoch leads to a detail');

  // A row of an epoch stays with its owner, even if its detection time lies before the link: the poll
  // takes the time at its start.
  const early = [apiRecord(t, ACC, NOW + 1, { detected: first - 1, tank: 19 }), t.db.prepare('SELECT id FROM records WHERE arena_unique_id=?').get(modBattle(t, ACC, NOW + 2, { detected: first - 1 })).id];
  for (const id of early) assert.ok(t.db.prepare('SELECT epoch_id e FROM records WHERE id=?').get(id).e);
  assert.equal((await unlinkRoute(t, u, ACC)).status, 200);
  const next = await seed(t, 'next', [ACC]);
  assert.deepEqual((await get(t, next, `/api/me/battles?game=${ACC}`)).json.items.map((i) => i.tank_id), [10]);
});

test('keyset pagination: no gaps, no repeats, sealed cursor bound to user, game and filter', async () => {
  const t = await setup();
  const u = await seed(t, 'u', [ACC]);
  const v = await seed(t, 'v', [501]);
  for (let i = 0; i < 25; i++) apiRecord(t, ACC, NOW + 100 + (i % 5), { damage: i + 1, tank: i % 2 ? 7 : 1 }); // equal ts exercise the id tiebreak
  for (let i = 0; i < 4; i++) apiRecord(t, 501, NOW + 100, { damage: 900 + i });
  const seen = [];
  let cursor = '';
  let pages = 0;
  do {
    const r = await get(t, u, `/api/me/battles?game=${ACC}&limit=10${cursor}`);
    assert.equal(r.status, 200);
    assert.ok(r.json.items.length <= 10);
    seen.push(...r.json.items);
    cursor = r.json.next ? `&cursor=${r.json.next}` : '';
    pages++;
  } while (cursor);
  assert.equal(pages, 3);
  assert.equal(seen.length, 25);
  assert.equal(new Set(seen.map((i) => i.id)).size, 25);
  assert.deepEqual(seen.map((i) => i.damage).sort((x, y) => x - y), Array.from({ length: 25 }, (_, i) => i + 1));
  assert.ok(seen.every((i, k) => k === 0 || seen[k - 1].ts >= i.ts));
  assert.ok(seen.every((i) => /^[0-9a-f]{16}$/.test(i.id)), 'opaque ids, no row numbers');
  const twice = await get(t, u, `/api/me/battles?game=${ACC}&limit=3`);
  assert.deepEqual((await get(t, u, `/api/me/battles?game=${ACC}&limit=3`)).json.items.map((i) => i.id), twice.json.items.map((i) => i.id));
  const first = (await get(t, u, `/api/me/battles?game=${ACC}&limit=5`)).json;
  assert.ok(first.next && !/\d{3,}\.\d{3,}/.test(first.next));
  // The cursor works only for the same user, game and filter.
  assert.equal((await get(t, v, `/api/me/battles?game=501&cursor=${first.next}`)).status, 400);
  assert.equal((await get(t, u, `/api/me/battles?game=${ACC}&tank=7&cursor=${first.next}`)).status, 400);
  assert.equal((await get(t, u, `/api/me/battles?game=${ACC}&cursor=${first.next.slice(0, -2)}AA`)).status, 400);
  assert.equal((await get(t, u, `/api/me/battles?game=${ACC}&cursor=short`)).status, 400);
  assert.equal((await get(t, u, `/api/me/battles?game=${ACC}&cursor=${encodeURIComponent("1' OR '1'='1")}`)).status, 400);
  // Filter and size limit.
  const tank7 = (await get(t, u, `/api/me/battles?game=${ACC}&tank=7&limit=100`)).json.items;
  assert.equal(tank7.length, 12);
  assert.ok(tank7.every((i) => i.tank_id === 7));
  assert.equal((await get(t, u, `/api/me/battles?game=${ACC}&limit=101`)).status, 400);
  assert.equal((await get(t, u, `/api/me/battles?game=${ACC}&limit=0`)).status, 400);
  assert.equal((await get(t, u, `/api/me/battles?game=${ACC}&limit=-1`)).status, 400);
  assert.equal((await get(t, u, `/api/me/stats?game=${ACC}&n=5001`)).status, 400);
});

test('battle filters and keysets work across the full visible range, including ties', async () => {
  const t = await setup();
  const u = await seed(t, 'u', [ACC]);
  const other = await seed(t, 'other');
  apiRecord(t, ACC, NOW, { damage: 900 }); // outside range
  for (const [offset, damage] of [[1, 200], [2, 200], [3, 500], [4, 800]]) {
    apiRecord(t, ACC, NOW + offset, { damage });
  }
  t.db.prepare('UPDATE records SET wins=0,losses=1 WHERE ts=?').run(NOW + 4);
  apiRecord(t, ACC, NOW + 2, { damage: 1000, battles: 2 }); // grouped records have no individual result
  const url = `/api/me/battles?game=${ACC}&from=${NOW + 1}&to=${NOW + 5}&result=win&sort=damage&source=api&limit=2`;
  const { json: first } = await get(t, u, url);
  const { json: next } = await get(t, u, url + '&cursor=' + first.next);
  assert.deepEqual([...first.items, ...next.items].map((r) => [r.ts - NOW, r.damage]), [[3, 500], [2, 200], [1, 200]]);
  assert.equal(next.next, null);
  for (const changed of [url.replace('sort=damage', 'sort=oldest'), url.replace('result=win', 'result=loss'),
    url.replace('source=api', 'source=mod'), url.replace('to=' + (NOW + 5), 'to=' + (NOW + 4))]) {
    assert.equal((await get(t, u, changed + '&cursor=' + first.next)).status, 400);
  }
  assert.equal((await get(t, other, url)).status, 404);
  assert.equal((await get(t, u, url.replace('sort=damage', 'sort=' + encodeURIComponent('damage DESC, source')))).status, 400);
  const { json: stats } = await get(t, u, `/api/me/stats?game=${ACC}&tank=1&from=${NOW + 1}&to=${NOW + 5}&daily=1`);
  assert.equal(stats.battles, 6);
  assert.equal(stats.daily.reduce((sum, day) => sum + day.battles, 0), 6);
  assert.equal((await get(t, u, `/api/me/stats?game=${ACC}&from=0&to=${NOW}&daily=1`)).status, 400);
  const pending = modBattle(t, ACC, NOW + 100);
  t.db.prepare("UPDATE records SET tank_id=99,status='pending' WHERE arena_unique_id=?").run(pending);
  const { json: tanks } = await get(t, u, `/api/me/battles/tanks?game=${ACC}`);
  assert.deepEqual(tanks.tanks, [1, 99]);
  assert.equal((await get(t, other, `/api/me/battles/tanks?game=${ACC}`)).status, 404);
});

test('WG lifetime snapshots stay separate from the owner-recorded history', async () => {
  const t = await setup();
  const u = await seed(t, 'u', [ACC]);
  const other = await seed(t, 'other');
  apiRecord(t, ACC, NOW, { damage: 900 });
  t.db.prepare('INSERT INTO tank_snapshots VALUES (?,1,100,60,30,120000,100,100,100,50,50000)').run(ACC);
  const endpoint = `/api/me/lifetime?game=${ACC}`;
  assert.equal((await get(t, other, endpoint)).status, 404);
  const { json } = await get(t, u, endpoint);
  assert.equal(json.scope, 'wg_lifetime_snapshot');
  assert.equal(json.tanks[0].battles, 100);
  assert.equal((await get(t, u, `/api/me/stats?game=${ACC}`)).json.battles, 1);
  assert.equal((await unlinkRoute(t, u, ACC)).status, 200);
  assert.equal((await get(t, u, endpoint)).status, 404);
});

test('bad identifiers and injection: 400 for malformed, one 404 for unknown and foreign', async () => {
  const t = await setup();
  const u = await seed(t, 'u', [ACC]);
  await seed(t, 'v', [501]);
  const badGame = ['abc', '0', '-1', '1e3', '1.5', '', ' 500', '500 ', "500' OR '1'='1", '500;DROP TABLE records', '99999999999999999999', '0x1F4', '%00', '５００'];
  for (const g of badGame) {
    for (const p of ['stats', 'battles']) {
      const r = await get(t, u, `/api/me/${p}?game=${encodeURIComponent(g)}`);
      assert.equal(r.status, 400, `${p} ${JSON.stringify(g)}`);
    }
  }
  assert.equal((await get(t, u, '/api/me/stats')).status, 400);
  assert.equal((await get(t, u, '/api/me/battles')).status, 400);
  const foreign = await get(t, u, '/api/me/stats?game=501');
  const unknown = await get(t, u, '/api/me/stats?game=123456');
  assert.equal(foreign.status, 404);
  assert.deepEqual(foreign.json, unknown.json);
  for (const a of ['abc', "1' OR '1'='1", '1%2F..%2F2', '99999999999999999999999']) {
    assert.equal((await get(t, u, `/api/me/battles/${a}?game=${ACC}`)).status, 404, a);
  }
  assert.equal((await get(t, u, '/api/me/battles/1?game=abc')).status, 400);
  for (const q of ['from=x', 'from=-1', 'to=99999999999', 'n=0', 'n=1.5', "n=1'--", 'tank=x']) {
    assert.equal((await get(t, u, `/api/me/${q.startsWith('tank') ? 'battles' : 'stats'}?game=${ACC}&${q}`)).status, 400, q);
  }
  assert.equal(t.db.prepare("SELECT count(*) n FROM sqlite_schema WHERE name='records'").get().n, 1);
});

test('detail: bytes only for the holder, never cached, not through another game id', async () => {
  const t = await setup();
  const a = await seed(t, 'a', [ACC]);
  const b = await seed(t, 'b', [501]);
  const arena = modBattle(t, ACC, NOW + 5);
  const own = await get(t, a, `/api/me/battles/${arena}?game=${ACC}`);
  assert.equal(own.status, 200);
  assert.deepEqual([...own.bytes.slice(0, 3)], [1, 2, 3]);
  assert.equal(own.res.headers.get('Content-Type'), 'application/octet-stream');
  assert.equal((await get(t, b, `/api/me/battles/${arena}?game=${ACC}`)).status, 404);
  assert.equal((await get(t, b, `/api/me/battles/${arena}?game=501`)).status, 404, 'another game id does not find it');
  assert.equal((await get(t, null, `/api/me/battles/${arena}?game=${ACC}`)).status, 401);
  const noDetail = modBattle(t, ACC, NOW + 6, { detail: false });
  assert.equal((await get(t, a, `/api/me/battles/${noDetail}?game=${ACC}`)).status, 404);
  // The public routes stay closed for a linked game.
  const pub = await worker.fetch(new Request(`${origin}/api/battle?account_id=${ACC}&arena=${arena}`), t.env, {});
  assert.equal(pub.status, 404);
  assert.equal((await worker.fetch(new Request(`${origin}/api/records?account_id=${ACC}`), t.env, {})).status, 404);
});

test('sessions: revoked, expired, suspended and disabled cores all stop /api/me', async () => {
  const t = await setup();
  const u = await seed(t, 'u', [ACC]);
  assert.equal((await get(t, u, '/api/me/profile')).status, 200);
  t.db.prepare('UPDATE sessions SET revoked_at=? WHERE user_id=?').run(NOW, u.userId);
  for (const p of ['profile', 'games', 'collection', 'privacy', `stats?game=${ACC}`, `battles?game=${ACC}`]) assert.equal((await get(t, u, '/api/me/' + p)).status, 401, p);
  assert.equal((await call(t, u, '/api/me/profile', { method: 'PATCH', body: { bio: 'x' } })).status, 401);
  const v = await seed(t, 'v', [501]);
  t.db.prepare("UPDATE users SET status='suspended' WHERE id=?").run(v.userId);
  assert.equal((await get(t, v, '/api/me/profile')).status, 401);
  const off = await setup({ USER_CORE: 'disabled' });
  assert.equal((await get(off, { cookie: 'x=y' }, '/api/me/profile')).status, 404);
  const wrongHost = await worker.fetch(new Request('https://evil.example/api/me/profile', { headers: { Cookie: u.cookie } }), t.env, {});
  assert.equal(wrongHost.status, 404);
});

test('reads are bounded per user in one isolate', async () => {
  const t = await setup();
  const u = await seed(t, 'u', [ACC]);
  const v = await seed(t, 'v');
  let last;
  for (let i = 0; i < 121; i++) last = await get(t, u, '/api/me/privacy');
  assert.equal(last.status, 429);
  assert.equal((await get(t, v, '/api/me/privacy')).status, 200);
});

test('counts come from readable rows, not from the shared players counters', async () => {
  const t = await setup();
  const { a } = await scenario(t);
  t.db.prepare('UPDATE players SET rec_battles=9999, rec_records=9999, rec_single=9999 WHERE account_id=?').run(ACC);
  const text = JSON.stringify([(await get(t, a, '/api/me/games')).json, (await get(t, a, '/api/me/collection?counts=1')).json, (await get(t, a, '/api/auth/me')).json]);
  assert.ok(!text.includes('9999'));
  assert.ok(!text.includes('rec_battles'));
  assert.equal((await get(t, a, '/api/me/collection?counts=1')).json.games[0].recorded.battles, 6);
  assert.ok(!('recorded' in (await get(t, a, '/api/me/collection')).json.games[0]), 'counts are opt-in');
  assert.equal((await get(t, a, '/api/me/collection?counts=2')).status, 400);
});

test('matching never pairs a mod battle with an API row of another epoch', async () => {
  const t = await setup();
  const a = await seed(t, 'a');
  const b = await seed(t, 'b');
  t.db.prepare('INSERT INTO players(account_id,nickname,added_at,random_battles,baseline_at) VALUES (?,?,1,5,1)').run(ACC, 'P');
  await t.env.DB.batch(relink(t, a, ACC));
  const apiA = apiRecord(t, ACC, NOW + 10, { damage: 1000, detected: NOW + 10 });
  assert.equal((await unlinkRoute(t, a, ACC)).status, 200);
  await t.env.DB.batch(relink(t, b, ACC));
  // B's BattleSync row looks exactly like the API row of A's epoch.
  const arena = String(++arenaSeq);
  t.db.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,arena_unique_id,status)
    VALUES (?,1,?,1,1,0,1000,0,0,0,0,10,?,'mod',?,'pending')`).run(ACC, NOW + 10, NOW + 11, arena);
  await t.env.DB.batch(matchStatements(t.env.DB, ACC, NOW + 12, true));
  assert.equal(t.db.prepare('SELECT count(*) n FROM records WHERE id=?').get(apiA).n, 1, "A's API row is intact");
  assert.equal(t.db.prepare('SELECT status FROM records WHERE arena_unique_id=?').get(arena).status, 'pending');
  // The same epoch pairs as before.
  const apiB = apiRecord(t, ACC, NOW + 10, { damage: 1000, detected: NOW + 12 });
  await t.env.DB.batch(matchStatements(t.env.DB, ACC, NOW + 13, true));
  assert.equal(t.db.prepare('SELECT count(*) n FROM records WHERE id=?').get(apiB).n, 0, "B's API row was replaced by the mod row");
  assert.equal(t.db.prepare('SELECT status FROM records WHERE arena_unique_id=?').get(arena).status, 'final');
  assert.equal(t.db.prepare('SELECT count(*) n FROM records WHERE id=?').get(apiA).n, 1);
});

test('query plans: history, stats and detail search records by index, never scan it whole', async () => {
  const t = await setup();
  const a = await seed(t, 'a', [ACC]);
  for (let i = 0; i < 300; i++) apiRecord(t, ACC, NOW + i, { damage: i + 1 });
  for (let i = 0; i < 30; i++) modBattle(t, ACC, NOW + 1000 + i);
  const logged = [];
  const prepare = t.env.DB.prepare.bind(t.env.DB);
  t.env.DB.prepare = (sql) => {
    const st = prepare(sql);
    const bind = st.bind.bind(st);
    st.bind = (...p) => { logged.push({ sql, p }); return bind(...p); };
    return st;
  };
  const arena = t.db.prepare('SELECT arena_unique_id a FROM mod_battles LIMIT 1').get().a;
  for (const p of [`/api/me/battles?game=${ACC}`, `/api/me/battles?game=${ACC}&sort=damage&result=win`,
    `/api/me/stats?game=${ACC}`, `/api/me/stats?game=${ACC}&from=0&to=2000000000`,
    `/api/me/stats?game=${ACC}&from=${NOW}&to=${NOW + 2000}&daily=1`,
    '/api/me/collection?counts=1', `/api/me/battles/${arena}?game=${ACC}`]) assert.equal((await get(t, a, p)).status, 200, p);
  const heavy = logged.filter((l) => /epoch_id/.test(l.sql));
  assert.ok(heavy.length >= 5, 'the read statements were captured');
  for (const { sql, p } of heavy) {
    const plan = t.db.prepare('EXPLAIN QUERY PLAN ' + sql).all(...p).map((r) => r.detail).join('\n');
    assert.ok(!/SCAN records(?!\w| USING)/.test(plan), 'records is searched by index:\n' + plan);
    if (/FROM records r LEFT JOIN/.test(sql)) assert.match(plan, /SEARCH r USING INDEX records_acc_ts/);
    assert.ok(!/SCAN mod_battles(?! USING)/.test(plan), 'mod_battles is searched by index:\n' + plan);
  }
});
