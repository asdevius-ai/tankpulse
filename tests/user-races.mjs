// Optional integration check. Pass a local Miniflare package directory.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { poll } from '../worker/src/poll.js';
import { userStore } from '../worker/src/users.js';
import { LIMITS, auditStatement, limit } from '../worker/src/auth/guard.js';
import { reserve, withReadBudget } from '../worker/src/auth/quota.js';
import { issueSession, readSession, rotateSession } from '../worker/src/sessions.js';

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const wg = (accountId) => ({ provider: 'wg', region: 'eu', accountId, nickname: 'Player' });
try {
  const DB = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  const ddl = schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all();
  await DB.batch(ddl.map(({ sql }) => DB.prepare(sql)));
  const store = userStore({ DB, USER_CORE: 'enabled' });
  async function race(batches, pattern) {
    const results = await Promise.allSettled(batches.map((batch) => DB.batch(batch)));
    const failures = results.filter((r) => r.status === 'rejected');
    assert.equal(failures.length, 1, JSON.stringify(results));
    assert.match(failures[0].reason.message, pattern);
  }
  const register = (sub) => store.registration({ provider: 'google', issuer: 'https://accounts.google.com', sub });
  await race([register('same').statements, register('same').statements], /UNIQUE/);
  const a = register('a'), b = register('b');
  await DB.batch([...a.statements, ...b.statements]);
  await race([a,b].map(({ userId }) => store.linkGame(userId, wg(1))), /UNIQUE/);
  const owner = await DB.prepare('SELECT user_id FROM game_accounts').first('user_id');
  await race([2,3].map((id) => store.addIdentity(owner, wg(id))), /NOT NULL/);
  const { results } = await DB.prepare('SELECT id FROM auth_identities WHERE user_id=?').bind(owner).all();
  assert.equal(results.length, 2);
  await race(results.map(({ id }) => [DB.prepare('DELETE FROM auth_identities WHERE id=?').bind(id)]), /last login/);
  for (const [table, count] of [['users',3], ['players',2], ['game_accounts',2], ['auth_identities',3]]) {
    assert.equal(await DB.prepare('SELECT count(*) n FROM ' + table).first('n'), count);
  }
  assert.deepEqual((await DB.prepare('PRAGMA foreign_key_check').all()).results, []);
  const env = { DB, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled' };
  const token = await issueSession(env, owner);
  const request = value => new Request('https://app.test', { headers: { Cookie: value.split(';')[0] } });
  const session = await readSession(request(token), env);
  const rotations = await Promise.all([rotateSession(env, session), rotateSession(env, session)]);
  assert.equal(rotations.filter(Boolean).length, 1);
  assert.equal(await readSession(request(token), env), null);
  const rotated = request(rotations.find(Boolean));
  assert.equal((await readSession(rotated, env)).userId, owner);
  await DB.prepare("UPDATE users SET status='suspended' WHERE id=?").bind(owner).run();
  await DB.prepare("UPDATE users SET status='active' WHERE id=?").bind(owner).run();
  assert.equal(await readSession(rotated, env), null);
  console.log('Passed: duplicate registration, ownership, final slot, last login, rotation, suspension');
  // Phase 04: the account routes and the poll against workerd's SQLite.
  const origin = 'https://app.test';
  const appEnv = { ...env, APP_ORIGIN: origin, AUTH_SECRET: 'x'.repeat(40) };
  let jar = (await issueSession(appEnv, owner)).split(';')[0];
  const call = async (path, payload, csrf) => {
    const headers = { Cookie: jar, 'CF-Connecting-IP': '203.0.113.9' };
    if (payload) Object.assign(headers, { Origin: origin, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf });
    const res = await worker.fetch(new Request(origin + path, { method: payload ? 'POST' : 'GET', headers,
      body: payload && JSON.stringify(payload) }), appEnv, {});
    for (const c of res.headers.getSetCookie()) if (c.startsWith('__Host-tankpulse=')) jar = c.split(';')[0];
    return res;
  };
  const csrf = (await (await call('/api/auth/session')).json()).csrf;
  const games = (await DB.prepare('SELECT account_id FROM game_accounts WHERE user_id=? ORDER BY slot')
    .bind(owner).all()).results.map((r) => r.account_id);
  assert.equal(games.length, 2);
  const key = (id) => ({ region: 'eu', account_id: id });
  const primaries = () => DB.prepare('SELECT account_id FROM game_accounts WHERE user_id=? AND is_primary=1').bind(owner).all();
  const statuses = async (calls) => (await Promise.all(calls)).map((r) => r.status);

  // Concurrent primary switches: both succeed, exactly one primary remains.
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(await statuses(games.map((id) => call('/api/auth/games/primary', key(id), csrf))), [200, 200]);
    assert.equal((await primaries()).results.length, 1);
  }
  // Pause and resume at once: whichever lands last wins, and a game that is not paused
  // afterwards always restarts from a fresh baseline (resume never keeps an old counter).
  for (let i = 0; i < 3; i++) {
    await DB.prepare('UPDATE players SET random_battles=5 WHERE account_id=?').bind(games[0]).run();
    await statuses([call('/api/auth/games/pause', key(games[0]), csrf), call('/api/auth/games/resume', key(games[0]), csrf)]);
    const st = await DB.prepare(`SELECT s.paused_at, p.random_battles FROM player_state s
      JOIN players p USING (account_id) WHERE account_id=?`).bind(games[0]).first();
    assert.ok(st.paused_at !== null || st.random_battles === null, JSON.stringify(st));
    await call('/api/auth/games/resume', key(games[0]), csrf);
  }
  await call('/api/auth/games/resume', key(games[0]), csrf);

  // Token limit holds under three parallel creates.
  const created = await statuses([1, 2, 3].map(() => call('/api/auth/games/tokens/create', key(games[1]), csrf)));
  assert.deepEqual(created.sort(), [201, 201, 409]);
  assert.equal(await DB.prepare('SELECT count(*) n FROM battlesync_tokens WHERE revoked_at IS NULL').first('n'), 2);

  // A revoked token writes nothing, even when the insert was prepared before the revoke.
  const tok = await DB.prepare('SELECT id FROM battlesync_tokens LIMIT 1').first('id');
  await call('/api/auth/games/tokens/revoke', { id: tok }, csrf);
  const late = await DB.prepare(`INSERT INTO mod_battles(arena_unique_id,account_id,ts,received_at,summary)
    SELECT '777', ?, 1, 1, '{}' WHERE EXISTS (SELECT 1 FROM battlesync_tokens WHERE id=? AND revoked_at IS NULL)`)
    .bind(games[1], tok).run();
  assert.equal(late.meta.changes, 0);

  // Unlinking the primary while switching to it: the unlink goes through, the other game
  // becomes the only primary, history stays. The owner keeps a Google login, so the WG
  // logins can go first, as the route requires.
  await DB.prepare(`INSERT OR IGNORE INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at)
    VALUES ('race-google', ?, 'google', 'https://accounts.google.com', 'race-owner', 1, 1)`).bind(owner).run();
  await DB.prepare("DELETE FROM auth_identities WHERE user_id=? AND provider='wg'").bind(owner).run();
  await call('/api/auth/games/primary', key(games[1]), csrf);
  assert.deepEqual((await primaries()).results.map((r) => r.account_id), [games[1]]);
  const both = await statuses([call('/api/auth/games/unlink', key(games[1]), csrf), call('/api/auth/games/primary', key(games[1]), csrf)]);
  assert.equal(both[0], 200, JSON.stringify(both));
  assert.ok([200, 404].includes(both[1]), JSON.stringify(both));
  const left = (await primaries()).results;
  assert.deepEqual(left.map((r) => r.account_id), [games[0]]);
  assert.equal(await DB.prepare('SELECT count(*) n FROM players').first('n'), 2);

  // The poll guard: a pause that lands between the poll's read and its write rolls the
  // write back, and workerd's error text is recognised as a guard abort (skipped, no error).
  const target = left[0].account_id;
  await DB.prepare('UPDATE players SET random_battles=10, active=1 WHERE account_id=?').bind(target).run();
  await DB.prepare('UPDATE players SET active=0 WHERE account_id<>?').bind(target).run();
  globalThis.fetch = async (input) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const id = url.searchParams.get('account_id');
    if (url.pathname.endsWith('/account/info/')) {
      return Response.json({ status: 'ok', data: { [id]: { nickname: 'P', last_battle_time: 100, updated_at: 100,
        statistics: { random: { battles: 11 } } } } });
    }
    await DB.prepare("UPDATE player_state SET paused_at=1, pause_reason='manual', paused_by=? WHERE account_id=?")
      .bind(owner, id).run();
    return Response.json({ status: 'ok', data: { [id]: [{ tank_id: 1, random: { battles: 11, wins: 1, losses: 0,
      damage_dealt: 1, spotted: 0, frags: 0, dropped_capture_points: 0, survived_battles: 0, xp: 1 } }] } });
  };
  const summary = await poll({ DB, USER_CORE: 'enabled', WG_APP_ID: 'wgid', WG_BASE: 'https://wg.test/wot' }, 200);
  assert.equal(summary.skipped, 1, JSON.stringify(summary));
  assert.equal(await DB.prepare('SELECT random_battles FROM players WHERE account_id=?').bind(target).first('random_battles'), 10);
  assert.equal(await DB.prepare('SELECT count(*) n FROM write_guards').first('n'), 0);
  assert.deepEqual((await DB.prepare('PRAGMA foreign_key_check').all()).results, []);
  console.log('Passed: primary switch, pause/resume, token limit, revoke, unlink with switch, poll guard');

  // Phase 05.3: ownership epochs under concurrent link, unlink and writes (ADR-015).
  const E = 9001;
  const epochRows = async () => (await DB.prepare('SELECT id,user_id,linked_at,unlinked_at FROM game_ownership_epochs WHERE account_id=? ORDER BY id').bind(E).all()).results;
  const checkEpochs = async (label) => {
    const rows = await epochRows();
    const game = (await DB.prepare('SELECT user_id FROM game_accounts WHERE account_id=?').bind(E).all()).results;
    const open = rows.filter((r) => r.unlinked_at === null);
    assert.ok(open.length <= 1, label + ': one open epoch at most');
    assert.equal(open.length, game.length, label + ': a game row exists exactly while an epoch is open');
    if (open.length) assert.equal(open[0].user_id, game[0].user_id, label + ': same holder');
    for (let i = 0; i < rows.length; i++) {
      assert.ok(rows[i].unlinked_at === null || rows[i].unlinked_at >= rows[i].linked_at, label + ': interval order');
      if (i) assert.ok(rows[i].linked_at >= rows[i - 1].unlinked_at, label + ': no overlap');
    }
    assert.deepEqual((await DB.prepare('PRAGMA foreign_key_check').all()).results, []);
    return rows;
  };
  const e1 = register('epoch-1'), e2 = register('epoch-2');
  await DB.batch([...e1.statements, ...e2.statements]);
  await race([e1, e2].map(({ userId }) => store.linkGame(userId, wg(E))), /UNIQUE/);
  await checkEpochs('concurrent link');
  assert.equal((await epochRows()).length, 1);
  for (let i = 0; i < 6; i++) {
    const holder = (await DB.prepare('SELECT user_id FROM game_accounts WHERE account_id=?').bind(E).first('user_id'));
    const other = holder === e1.userId ? e2.userId : e1.userId;
    // Unlink by the holder and link by the other at once, then a duplicate unlink.
    await Promise.allSettled([
      DB.batch([DB.prepare('DELETE FROM game_accounts WHERE user_id=? AND account_id=?').bind(holder, E)]),
      DB.batch(store.linkGame(other, wg(E))),
      DB.batch([DB.prepare('DELETE FROM game_accounts WHERE user_id=? AND account_id=?').bind(holder, E)]),
    ]);
    await checkEpochs('round ' + i);
    // Make sure someone holds it for the next round.
    const now = (await DB.prepare('SELECT count(*) n FROM game_accounts WHERE account_id=?').bind(E).first('n'));
    if (!now) await DB.batch(store.linkGame(i % 2 ? e1.userId : e2.userId, wg(E)));
    await checkEpochs('round ' + i + ' refill');
  }
  // A history write racing an unlink is stamped with the epoch it was written in, or with nothing.
  for (let i = 0; i < 4; i++) {
    const holder = await DB.prepare('SELECT user_id FROM game_accounts WHERE account_id=?').bind(E).first('user_id');
    const [w] = await Promise.all([
      DB.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source)
        VALUES (?,1,?,1,1,0,1,0,0,0,0,0,?,'api')`).bind(E, 100 + i, 100 + i).run(),
      DB.batch([DB.prepare('DELETE FROM game_accounts WHERE user_id=? AND account_id=?').bind(holder, E)]),
    ]);
    const stamped = await DB.prepare('SELECT epoch_id,(SELECT user_id FROM game_ownership_epochs WHERE id=epoch_id) u FROM records WHERE id=?').bind(w.meta.last_row_id).first();
    assert.ok(stamped.epoch_id === null || stamped.u === holder, JSON.stringify(stamped));
    await DB.batch(store.linkGame(i % 2 ? e1.userId : e2.userId, wg(E)));
    await checkEpochs('write race ' + i);
  }
  assert.ok((await epochRows()).length > 8);
  console.log('Passed: concurrent link/unlink/write keep one open epoch, no overlap, no foreign stamping');

  // Limits (ADR-021): requests of many isolates at once pass exactly `max` times, a refusal takes
  // nothing from the other counter, and once the window is marked refusals write no rows.
  const limited = { DB, AUTH_SECRET: 'x'.repeat(40) };
  const isolate = () => ({ ...limited, DB: { prepare: (sql) => DB.prepare(sql), batch: (list) => DB.batch(list) } });
  const from = (ip) => new Request('https://app.test', { headers: { 'CF-Connecting-IP': ip } });
  const [max] = LIMITS['login:email'];
  while (Date.now() / 1000 % 900 > 885) await new Promise((done) => setTimeout(done, 1000)); // stay inside one window
  await DB.batch([DB.prepare('DELETE FROM auth_limits'), DB.prepare('DELETE FROM audit_logs')]);
  const attempt = (i) => limit(isolate(), from('203.0.113.' + i), [['login:ip'], ['login:email', 'a@example.test']]).then(() => 1, (e) => {
    assert.equal(e.reason, 'rate_limited');
    return 0;
  });
  const passed = (await Promise.all(Array.from({ length: max * 5 }, (_, i) => attempt(i)))).reduce((sum, n) => sum + n);
  assert.equal(passed, max);
  assert.equal(await DB.prepare('SELECT count(*) n FROM audit_logs').first('n'), 1);
  assert.equal(await DB.prepare('SELECT count(*) n FROM auth_limits').first('n'), max + 1, 'one address counter and one per accepted network');
  let rows = 0;
  const count = (r) => { rows += r.meta.rows_written; return r; };
  const wrap = (st) => ({ st, bind: (...args) => wrap(st.bind(...args)), run: async () => count(await st.run()), all: async () => count(await st.all()) });
  const metered = { ...limited, DB: { prepare: (sql) => wrap(DB.prepare(sql)), batch: async (list) => (await DB.batch(list.map((x) => x.st))).map(count) } };
  for (let i = 0; i < 5; i++) {
    await assert.rejects(limit(metered, from('203.0.113.200'), [['login:ip'], ['login:email', 'a@example.test']]), { reason: 'rate_limited' });
  }
  assert.equal(rows, 0);
  console.log('Passed: parallel rate limits, all or nothing, refusals without writes');

  // Long reads that start at once in many isolates pass only up to the limit of open rows and give
  // their places back.
  const [open] = LIMITS['reads_open:ip'];
  while (Date.now() / 1000 % 60 > 50) await new Promise((done) => setTimeout(done, 1000)); // stay inside one window
  // The reads that got a place last until everybody else has been refused, however fast the computer
  // is. The timer only turns a broken reservation into a failed check instead of a hang.
  let finish;
  let refused = 0;
  let hold = new Promise((done) => { finish = done; });
  const longRead = () => withReadBudget(isolate(), from('203.0.113.201'), null, async (env) => {
    try {
      await reserve(env, from('203.0.113.201'), { rows: open / 4 });
    } catch (e) {
      assert.equal(e.reason, 'rate_limited');
      if (++refused === 30 - 4) finish();
      return 0;
    }
    await hold;
    return 1;
  });
  const sum = (list) => list.reduce((n, x) => n + x);
  const timer = setTimeout(finish, 20_000);
  assert.equal(sum(await Promise.all(Array.from({ length: 30 }, longRead))), 4);
  clearTimeout(timer);
  hold = null;
  assert.equal(sum(await Promise.all(Array.from({ length: 3 }, longRead))), 3);

  // An action without a limit leaves one audit row however many requests do it at once.
  await DB.prepare('DELETE FROM audit_logs').run();
  await issueSession({ DB, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', APP_ORIGIN: 'https://app.test' }, e1.userId);
  await Promise.all(Array.from({ length: 20 }, async () => DB.batch([
    DB.prepare('UPDATE sessions SET revoked_at=1 WHERE user_id=? AND revoked_at IS NULL').bind(e1.userId),
    await auditStatement(limited, from('203.0.113.202'), { actor: e1.userId, action: 'logout_all' }, { ifChanged: true }),
  ])));
  assert.equal(await DB.prepare('SELECT count(*) n FROM audit_logs').first('n'), 1);
  console.log('Passed: parallel long reads are bounded, parallel repeats write one audit row');

} finally {
  await mf.dispose();
}
