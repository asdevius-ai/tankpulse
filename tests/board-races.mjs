// Optional integration suite for Phase 07.3: joining the rating of all players against everything that
// ends it, a consent taken back during a refresh, and BattleSync battles around a link, a revoke and
// a pause. Usage: node tests/board-races.mjs <path-to-miniflare>, about a minute. Everything goes
// through the real routes against the local D1.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { matchPending } from '../worker/src/mod.js';
import { refreshMembers } from '../worker/src/members.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const origin = 'https://app.test';
const live = () => Math.floor(Date.now() / 1000);
const later = (ms) => new Promise((done) => setTimeout(done, ms));

try {
  const DB = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  await DB.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all().map(({ sql }) => DB.prepare(sql)));
  schema.close();
  const env = { DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40) };

  let ip = 0;
  async function call(who, method, path, body, own = env) {
    const headers = { Cookie: who.cookie, 'CF-Connecting-IP': `203.0.${ip % 200}.${1 + (ip++ % 250)}` };
    if (method !== 'GET') Object.assign(headers, { Origin: origin, 'X-CSRF-Token': who.csrf });
    if (body) headers['Content-Type'] = 'application/json';
    const res = await worker.fetch(new Request(origin + path, { method, headers, body: body && JSON.stringify(body) }), own, {});
    const text = await res.text();
    return { status: res.status, text, json: text ? JSON.parse(text) : null };
  }
  const ok = async (request) => { const r = await request; assert.ok(r.status < 300, `${r.status} ${r.text}`); return r; };
  let nextId = 5000;
  const link = (who, id) => DB.batch(userStore(env).linkGame(who.userId, { provider: 'wg', region: 'eu', accountId: id, nickname: 'P' + id }));
  async function person(name, game = true) {
    const reg = userStore(env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name + nextId });
    await DB.batch(reg.statements);
    const who = { name, userId: reg.userId, cookie: (await issueSession(env, reg.userId)).split(';')[0], id: ++nextId };
    who.csrf = (await call(who, 'GET', '/api/auth/session')).json.csrf;
    if (game) await link(who, who.id);
    await DB.prepare('UPDATE user_profiles SET display_name = ? WHERE user_id = ?').bind(name, who.userId).run();
    return who;
  }
  const battle = (id, battles = 200) => DB.batch([
    DB.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
      VALUES (?1,1,?2,?3,?3,0,1000 * ?3,?3,?3,0,?3,500,?4,'api','final')`).bind(id, live() - 60, battles, live()),
    DB.prepare('UPDATE players SET rec_records = rec_records + 1 WHERE account_id = ?').bind(id)]);
  const board = (who, own) => call(who, 'GET', '/api/me/ratings/global?window=d30&sort=wn8', undefined, own);
  const privacy = (who, body, own) => call(who, 'PATCH', '/api/me/privacy', body, own);
  const rename = (who, display_name, own) => call(who, 'PATCH', '/api/me/profile', { display_name }, own);
  // The state nobody may ever be in, whoever wrote last.
  async function sound(label) {
    const { results } = await DB.prepare(`SELECT p.display_name AS name, s.level AS stats FROM user_privacy b JOIN user_profiles p ON p.user_id = b.user_id
      JOIN user_privacy s ON s.user_id = b.user_id AND s.category = 'stats'
      WHERE b.category = 'leaderboard' AND b.level = 'public' AND (p.display_name IS NULL OR s.level = 'private')`).all();
    assert.deepEqual(results, [], 'a member without a name or with closed statistics: ' + label);
  }
  const joined = async (who) => (await DB.prepare("SELECT level FROM user_privacy WHERE user_id = ? AND category = 'leaderboard'").bind(who.userId).first('level')) === 'public';

  // An environment that runs `act` before the n-th access to the database, and says whether it did.
  function before(n, act) {
    const seen = { count: 0, ran: false };
    const step = async () => { if (seen.count++ === n) { seen.ran = true; await act(); } };
    const wrap = (inner) => ({ inner, bind: (...args) => wrap(inner.bind(...args)),
      ...Object.fromEntries(['all', 'first', 'run'].map((how) => [how, async (...args) => { await step(); return inner[how](...args); }])) });
    return { seen, env: { ...env, DB: { prepare: (sql) => wrap(DB.prepare(sql)), batch: async (list) => { await step(); return DB.batch(list.map((s) => s.inner)); } } } };
  }

  // --- joining against what ends it, one inside the other at every step, from both sides -------------
  const join = (who, own) => privacy(who, { leaderboard: 'public' }, own);
  const enders = {
    'closing the statistics': (who, own) => privacy(who, { stats: 'private' }, own),
    'clearing the name': (who, own) => rename(who, null, own),
    leaving: (who, own) => privacy(who, { leaderboard: 'private' }, own),
  };
  let steps = 0;
  for (const [label, end] of Object.entries(enders)) for (const [outer, inner, side] of [[join, end, 'inside joining'], [end, join, 'joining inside']]) {
    for (let n = 0; ; n++) {
      const who = await person('Ann');
      await ok(privacy(who, { stats: 'friends' }));
      const hook = before(n, () => inner(who));
      const r = await outer(who, hook.env);
      if (!hook.seen.ran) break;
      steps++;
      const where = `${label}, ${side}, before step ${n}`;
      assert.ok([200, 409].includes(r.status), `${where}: ${r.status}`);
      await sound(where);
      if (outer === join && r.status === 409) assert.equal(await joined(who), false, where);
      // Afterwards the way out works, whatever happened.
      await ok(end(who));
      assert.equal(await joined(who), false, where);
    }
  }
  console.log(`Joining and what ends it, one inside the other: ${steps} places`);

  // --- the same in parallel --------------------------------------------------------------------------
  let members = 0;
  for (let round = 0; round < 40; round++) {
    const who = await person('Bob');
    await ok(privacy(who, { stats: 'friends' }));
    const work = [() => join(who), () => enders['closing the statistics'](who), () => join(who), () => enders['clearing the name'](who), () => join(who),
      () => privacy(who, { stats: 'friends', leaderboard: 'public' }), () => rename(who, 'Bob'), () => privacy(who, { stats: 'private', games: 'friends' })];
    const order = work.map((f, i) => [f, (i * 5 + round * 3) % 8]).sort((a, b) => a[1] - b[1]).slice(0, 3 + (round % 6));
    const answers = await Promise.all(order.map(([f]) => f()));
    assert.ok(answers.every((r) => [200, 409].includes(r.status)), JSON.stringify(answers.map((r) => r.status)));
    await sound('parallel round ' + round);
    if (await joined(who)) members++;
  }
  console.log(`40 parallel rounds, ${members} of them ended as a member with a name and open statistics`);
  await DB.prepare("UPDATE user_privacy SET level = 'private' WHERE category = 'leaderboard'").run();

  // --- taking the consent back while somebody reads, with a refresh in the middle ---------------------
  let reads = 0;
  const outs = { ...enders, unlinking: (who) => call(who, 'POST', '/api/auth/games/unlink', { region: 'eu', account_id: who.id }) };
  for (const [label, out] of Object.entries(outs)) for (let n = 0; ; n++) {
    const [ann, bob, reader] = [await person('Ann'), await person('Bobby'), await person('Reader', false)];
    for (const who of [ann, bob]) {
      await battle(who.id);
      await ok(privacy(who, { stats: 'friends', leaderboard: 'public' }));
    }
    const hook = before(n, () => ok(out(bob)));
    const during = await board(reader, hook.env);
    if (!hook.seen.ran) { assert.ok(n > 5, 'no refresh'); await ok(privacy(ann, { leaderboard: 'private' })); await ok(out(bob)); break; }
    reads++;
    const where = `${label} before step ${n}`;
    assert.equal(during.status, 200, where);
    // All of Bob or nothing, and nothing from the next request on.
    const row = during.json.rows.find((r) => r.name === 'Bobby');
    if (row) assert.deepEqual([row.battles, row.damage], [200, 1000], where);
    else assert.ok(!during.text.includes('Bobby'), where);
    const after = await board(reader);
    assert.deepEqual([after.json.rows.map((r) => [r.place, r.name]), after.json.updating], [[[1, 'Ann']], false], where);
    // The cron step keeps to the same conditions.
    await battle(bob.id);
    await refreshMembers({ ...env, RATING_CRON: 'enabled' }, live(), () => {});
    assert.notEqual(await DB.prepare('SELECT stale FROM game_ratings WHERE account_id = ?').bind(bob.id).first('stale'), 0, where);
    await DB.prepare("DELETE FROM meta WHERE key = 'rating_cron'").run();
    await ok(privacy(ann, { leaderboard: 'private' }));
  }
  console.log(`A consent taken back during a reading with a refresh: ${reads} places`);

  // --- BattleSync around a link, a revoke and a pause ---------------------------------------------------
  const PLAYED = { tank_id: 1, bonus_type: 1, wins: 1, losses: 0, damage: 1000, spotted: 0, frags: 0, def: 0, survived: 0, xp: 500 };
  let arena = 100;
  async function send(account, token, own = env, key = ++arena) {
    const res = await worker.fetch(new Request(origin + '/battle', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: JSON.stringify({ schema: 1, mod: '0.4.0', key: { arena_unique_id: String(key), account_id: account }, summary: { ...PLAYED, ts: live() - 600 } }) }), own, {});
    return [res.status, await res.json()];
  }
  const track = async (id, api = 0) => {
    await DB.prepare('INSERT INTO players(account_id,nickname,added_at,active,random_battles,baseline_at,last_battle_time) VALUES (?1,?2,1,1,100,1,?3)').bind(id, 'P' + id, live() - 500).run();
    if (api) await DB.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
      VALUES (?1,1,?2,?3,?3,0,1000 * ?3,0,0,0,0,500 * ?3,?4,'api','final')`).bind(id, live() - 590, api, live() - 580).run();
  };
  const state = async (id) => JSON.stringify((await DB.batch([
    DB.prepare('SELECT mod_last_seen FROM players WHERE account_id = ?').bind(id),
    DB.prepare("SELECT source, status, battles FROM records WHERE account_id = ? AND source = 'mod'").bind(id),
    DB.prepare('SELECT arena_unique_id FROM mod_battles WHERE account_id = ?').bind(id)])).map((r) => r.results));
  const NOTHING = JSON.stringify([[{ mod_last_seen: null }], [], []]);
  const REFUSED = [403, { error: 'player is not tracked by the site' }];

  // A battle without a key: stored before the link, or refused. Never after it.
  const outcomes = { stored: 0, refused: 0 };
  for (let n = 0; ; n++) {
    const who = await person('Ann', false);
    await track(who.id);
    const hook = before(n, () => link(who, who.id));
    const answer = await send(who.id, null, hook.env);
    if (!hook.seen.ran) break;
    assert.deepEqual(answer, REFUSED, 'link before step ' + n);
    assert.equal(await state(who.id), NOTHING, 'link before step ' + n);
  }
  for (let round = 0; round < 40; round++) {
    const who = await person('Ann', false);
    await track(who.id);
    const [answer] = await Promise.all([send(who.id), later(3 * (round % 14)).then(() => link(who, who.id))]);
    if (answer[0] === 200) {
      outcomes.stored++;
      assert.notEqual(await state(who.id), NOTHING);
      assert.equal((await DB.prepare('SELECT count(*) n FROM records r JOIN player_state s ON s.account_id = r.account_id WHERE r.account_id = ? AND r.epoch_id IS NOT NULL').bind(who.id).first('n')), 0);
    } else {
      outcomes.refused++;
      assert.deepEqual(answer, REFUSED);
      assert.equal(await state(who.id), NOTHING);
    }
  }
  console.log(`A battle without a key against a link: ${outcomes.stored} stored before it, ${outcomes.refused} refused`);

  // With a key: a revoke or a pause before the write leaves nothing, also not the time of the mod.
  const stops = {
    revoke: [(who) => call(who, 'POST', '/api/auth/games/tokens/revoke', { id: who.tokenId }), (a) => a[0] === 401],
    pause: [(who) => call(who, 'POST', '/api/auth/games/pause', { region: 'eu', account_id: who.id }), (a) => a[1].ignored === 'paused'],
  };
  async function keyed() {
    const who = await person('Ann', false);
    await track(who.id);
    await link(who, who.id);
    const made = await ok(call(who, 'POST', '/api/auth/games/tokens/create', { region: 'eu', account_id: who.id }));
    who.token = made.json.token;
    who.tokenId = await DB.prepare('SELECT t.id FROM battlesync_tokens t JOIN game_accounts g ON g.id = t.game_id WHERE g.account_id = ?').bind(who.id).first('id');
    return who;
  }
  for (const [name, [stop, refused]] of Object.entries(stops)) {
    let places = 0;
    for (let n = 0; ; n++) {
      const who = await keyed();
      const hook = before(n, () => ok(stop(who)));
      const answer = await send(who.id, who.token, hook.env);
      if (!hook.seen.ran) break;
      places++;
      if (refused(answer)) assert.equal(await state(who.id), NOTHING, `${name} before step ${n}`);
      else assert.equal(answer[1].recorded, true, `${name} before step ${n}: ${JSON.stringify(answer)}`);
    }
    let kept = 0;
    for (let round = 0; round < 25; round++) {
      const who = await keyed();
      const [answer] = await Promise.all([later(round % 2 ? 0 : 2 * round).then(() => send(who.id, who.token)), later(round % 2 ? 2 * round : 0).then(() => ok(stop(who)))]);
      if (refused(answer)) assert.equal(await state(who.id), NOTHING, name);
      else { kept++; assert.equal(answer[1].recorded, true); }
    }
    console.log(`A battle with a key against a ${name}: ${places} places, in parallel ${kept} of 25 came first`);
  }

  // The matching around the link: whatever comes first, the owner has every battle exactly once.
  // Battles that wait would make every matching longer.
  const settle = () => DB.prepare("UPDATE records SET status = 'unmatched' WHERE status = 'pending'").run();
  const counts = {};
  let sameSecond = 0;
  for (let round = 0; round < 60; round++) {
    await settle();
    const who = await person('Ann', false);
    const n = 1 + (round % 3);
    await track(who.id, n);
    const key = ++arena;
    // Either the battle comes without a key at the moment of the link, or right after it with one.
    if (round % 2) await Promise.all([send(who.id, null, env, key), later(2 * (round % 20)).then(() => link(who, who.id)), matchPending(env, live())]);
    else {
      await link(who, who.id);
      const { json } = await ok(call(who, 'POST', '/api/auth/games/tokens/create', { region: 'eu', account_id: who.id }));
      await Promise.all([send(who.id, json.token, env, key), matchPending(env, live()), matchPending(env, live())]);
    }
    await matchPending(env, live());
    const { json } = await ok(call(who, 'GET', `/api/me/stats?game=${who.id}&n=100`));
    // Times are whole seconds, and "before the link" means an earlier second (visibleRecords). A battle
    // stored before the link but in its very second is hidden from the owner: the only gap allowed.
    const edge = await DB.prepare(`SELECT coalesce(sum(r.battles), 0) n FROM records r JOIN player_state s ON s.account_id = r.account_id
      WHERE r.account_id = ? AND r.source = 'mod' AND r.status = 'final' AND r.epoch_id IS NULL AND r.detected_at = s.protected_at`).bind(who.id).first('n');
    if (edge) sameSecond++;
    assert.deepEqual([json.battles, json.tanks.reduce((sum, x) => sum + x.damage, 0)], [n - edge, 1000 * (n - edge)], 'round ' + round);
    const { results } = await DB.prepare("SELECT source || ' ' || status AS s FROM records WHERE account_id = ? ORDER BY id").bind(who.id).all();
    const shape = results.map((r) => r.s).join(', ');
    counts[shape] = (counts[shape] || 0) + 1;
  }
  console.log('The matching around a link, 60 rounds, no battle twice, %d stored in the second of the link:', sameSecond, counts);
  assert.deepEqual((await DB.prepare('PRAGMA foreign_key_check').all()).results, []);
  console.log('All races hold.');
} finally {
  await mf.dispose();
}
