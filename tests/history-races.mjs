// Optional integration suite: a right that is taken back while a friend is reading the battle history
// (Phase 07.5). Usage: node tests/history-races.mjs <path-to-miniflare>, about a minute.
// Everything goes through the real routes against the local D1.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const origin = 'https://app.test';
const live = () => Math.floor(Date.now() / 1000);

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
  const ok = async (request) => { const r = await request; assert.ok(r.status < 300, `${r.status} ${r.text}`); };
  let nextId = 5000;
  const link = (who, id) => DB.batch(userStore(env).linkGame(who.userId, { provider: 'wg', region: 'eu', accountId: id, nickname: 'P' + id }));
  // Six battles of one tank, and more expected rows than need no place in the read budget.
  const battles = (id, tank) => DB.batch([
    DB.prepare(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 5)
      INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
      SELECT ?1, ?2, ?3 - i, 1, 1, 0, 100 * i, 1, 1, 0, 1, 500, ?3, 'api', 'final' FROM n`).bind(id, tank, live() - 60),
    DB.prepare('UPDATE players SET rec_records = 600 WHERE account_id = ?').bind(id)]);
  async function person(name) {
    const reg = userStore(env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name + nextId });
    await DB.batch(reg.statements);
    const who = { name, userId: reg.userId, publicId: reg.publicId, cookie: (await issueSession(env, reg.userId)).split(';')[0], id: ++nextId, second: ++nextId };
    who.csrf = (await call(who, 'GET', '/api/auth/session')).json.csrf;
    await DB.prepare('UPDATE user_profiles SET display_name = ? WHERE user_id = ?').bind(name, who.userId).run();
    return who;
  }
  const level = (who, value) => call(who, 'PATCH', '/api/me/privacy', { battles: value });
  async function befriend(alice, other) {
    await ok(call(alice, 'POST', '/api/me/friend-requests', { to: other.publicId }));
    await ok(call(other, 'POST', `/api/me/friend-requests/${alice.publicId}/accept`, {}));
    await ok(level(other, 'friends'));
  }
  // Alice reads Bob, whose main account has battles of tank 7 and whose second one has those of tank 9.
  async function friends() {
    const [alice, bob] = [await person('Alice'), await person('Bob')];
    for (const [id, tank] of [[bob.id, 7], [bob.second, 9]]) { await link(bob, id); await battles(id, tank); }
    await befriend(alice, bob);
    const w = { alice, bob };
    for (const sort of ['recent', 'damage']) w[sort] = (await ask(w, `?limit=2&sort=${sort}`)).json.next;
    return w;
  }
  const ask = ({ alice, bob }, query, own) => call(alice, 'GET', `/api/me/social/friends/${bob.publicId}/battles${query}`, undefined, own);
  const asks = {
    'the first page': () => '?limit=2',
    'the next page': (w) => `?limit=2&sort=recent&cursor=${w.recent}`,
    'the first page by damage': () => '?limit=2&sort=damage',
    'the next page by damage': (w) => `?limit=2&sort=damage&cursor=${w.damage}`,
    'the tanks': () => '/tanks',
  };

  const reopen = 'closing and opening again';
  const primary = 'another main account';
  const actions = {
    'closing the history': ({ bob }) => level(bob, 'private'),
    'the end of the friendship': ({ alice, bob }) => call(bob, 'DELETE', '/api/me/friends/' + alice.publicId),
    'a block': ({ alice, bob }) => call(bob, 'PUT', '/api/me/blocks/' + alice.publicId, {}),
    'a block by the reader': ({ alice, bob }) => call(alice, 'PUT', '/api/me/blocks/' + bob.publicId, {}),
    unlinking: async ({ bob }) => {
      await ok(call(bob, 'POST', '/api/auth/games/unlink', { region: 'eu', account_id: bob.second }));
      return call(bob, 'POST', '/api/auth/games/unlink', { region: 'eu', account_id: bob.id });
    },
    [primary]: ({ bob }) => call(bob, 'POST', '/api/auth/games/primary', { region: 'eu', account_id: bob.second }),
  };
  // Battles of Bob's main account, or what is left after the action. Nothing in between.
  function kind(name, what, r) {
    if (r.status === 404) {
      assert.equal(r.text, '{"error":"not_found"}');
      assert.ok(/friendship|block/.test(name), name);
      return 'after';
    }
    assert.equal(r.status, 200, r.text);
    const tanks = r.json.tanks ?? r.json.items.map((i) => i.tank_id);
    assert.ok(tanks.length || !/friendship|block/.test(name), `${name}, ${what}: an empty history instead of 404`);
    if (tanks.length && tanks.every((x) => x === 7)) return 'before';
    if (tanks.length) assert.ok(name === primary && !what.includes('next') && tanks.every((x) => x === 9), `${name}, ${what}: ${r.text}`);
    if (r.json.items && !tanks.length) assert.equal(r.text, '{"items":[],"next":null}');
    return 'after';
  }

  // --- the action lands before each call of D1 in turn ------------------------------------------------
  // `act` runs before call number `at`; the answer is the number of calls there were.
  function interrupted(at, act) {
    const calls = { n: 0 };
    const step = async () => { if (++calls.n === at) await act(); };
    const wrap = (sql, inner) => ({ sql, inner, bind: (...args) => wrap(sql, inner.bind(...args)),
      ...Object.fromEntries(['all', 'run', 'first'].map((m) => [m, async (...args) => { await step(); return inner[m](...args); }])) });
    return [{ ...env, DB: { prepare: (sql) => wrap(sql, DB.prepare(sql)), batch: async (list) => { await step(); return DB.batch(list.map((s) => s.inner)); } } }, calls];
  }
  // The call that reads the battles: the session, the search for the account and, with a filter, a place
  // in the read budget come before it.
  const readBy = (what) => (/damage|tanks/.test(what) ? 4 : 3);
  let steps = 0;
  for (const [name, action] of Object.entries(actions)) for (const [what, query] of Object.entries(asks)) {
    for (let at = 1; ; at++) {
      const w = await friends();
      const path = query(w);
      let acted = false;
      const [own, calls] = interrupted(at, async () => { await ok(action(w)); acted = true; });
      const r = await ask(w, path, own);
      if (!acted) { // the reader was done before
        assert.equal(kind(name, what, r), 'before');
        assert.ok(at > readBy(what), `${name}, ${what}: only ${calls.n} calls`);
        break;
      }
      // The place in the budget is given back after the answer is ready.
      assert.equal(kind(name, what, r), at > readBy(what) ? 'before' : 'after', `${name}, ${what}, call ${at} of ${calls.n}`);
      assert.equal(kind(name, what, await ask(w, path)), 'after');
      steps++;
    }
  }
  console.log(`Passed: ${Object.keys(actions).length} ways to take a right back before each call of D1 of ${Object.keys(asks).length} requests (${steps} moments)`);

  // --- closed and opened again, and the account goes to another friend, in the middle --------------------
  for (const [what, query] of Object.entries(asks)) for (let at = 1; at <= readBy(what); at++) {
    const w = await friends();
    const path = query(w);
    const r = await ask(w, path, interrupted(at, async () => { await ok(level(w.bob, 'private')); await ok(level(w.bob, 'friends')); })[0]);
    assert.equal(kind(reopen, what, r), 'before');

    // A new link of the same account ends the pages that began before it.
    if (what.includes('next')) {
      const again = await friends();
      const old = query(again);
      const relink = async () => { await ok(actions.unlinking(again)); await link(again.bob, again.bob.id); };
      for (const x of [await ask(again, old, interrupted(at, relink)[0]), await ask(again, old)]) assert.equal(kind('unlinking', what, x), 'after', `${what}, call ${at}: a new link`);
      assert.equal(kind(reopen, what, await ask(again, '?limit=2')), 'before');
    }

    const carol = await person('Carol');
    await befriend(w.alice, carol);
    const swap = async () => {
      await ok(actions.unlinking(w));
      await link(carol, w.bob.id);
    };
    const seen = [await ask(w, path, interrupted(at, swap)[0]), await ask(w, path)];
    for (const q of Object.values(asks)) if (!/cursor/.test(q(w))) seen.push(await ask({ alice: w.alice, bob: carol }, q(w)));
    for (const x of seen) assert.equal(kind('unlinking', what, x), 'after', `${what}, call ${at}`);
  }
  console.log('Passed: closed and opened again, and the account goes to another friend, in the middle of a read');

  // --- everything at once -----------------------------------------------------------------------------------
  const seen = { before: 0, after: 0 };
  const soon = (ms, work) => new Promise((done) => setTimeout(done, ms)).then(work);
  const kinds = Object.entries(asks);
  const probe = await friends();
  const begun = performance.now();
  await Promise.all(kinds.map(([, query], i) => soon(i * 4, () => ask(probe, query(probe)))));
  const span = performance.now() - begun;
  const ROUNDS = 5;
  for (let round = 0; round < ROUNDS; round++) for (const [name, action] of Object.entries(actions)) {
    const w = await friends();
    let ended = Infinity;
    const readers = kinds.map(([what, query], i) => soon(i * 4, async () => {
      const started = performance.now();
      const result = kind(name, what, await ask(w, query(w)));
      seen[result]++;
      if (started > ended) assert.equal(result, 'after', `${name}: a request that began after it`);
    }));
    await Promise.all([...readers, soon((round / (ROUNDS - 1)) * span, async () => { await ok(action(w)); ended = performance.now(); })]);
    for (const [what, query] of kinds) assert.equal(kind(name, what, await ask(w, query(w))), 'after');
  }
  assert.ok(seen.before >= 5 && seen.after >= 5, `one-sided: ${JSON.stringify(seen)}`);
  console.log(`Passed: ${ROUNDS * Object.keys(actions).length} rounds of ${kinds.length} readers against one change: ${seen.before} answers from before it, ${seen.after} from after it, none in between`);
  assert.deepEqual((await DB.prepare('PRAGMA foreign_key_check').all()).results, []);
} finally {
  await mf.dispose();
}
