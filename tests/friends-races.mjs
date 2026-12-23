// Optional integration suite: a right that is taken back while a friend is reading, with a refresh of
// the sums in the middle. Usage: node tests/friends-races.mjs <path-to-miniflare>, about a minute.
// Everything goes through the real routes against the local D1.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import { steady } from './harness.mjs';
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
  const battle = (id, damage) => DB.batch([
    DB.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
      VALUES (?1,1,?2,1,1,0,?3,1,1,0,1,500,?4,'api','final')`).bind(id, live() - 60, damage, live()),
    DB.prepare('UPDATE players SET rec_records = rec_records + 1 WHERE account_id = ?').bind(id)]);
  async function person(name, game) {
    const reg = userStore(env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name + nextId });
    await DB.batch(reg.statements);
    const who = { name, userId: reg.userId, publicId: reg.publicId, cookie: (await issueSession(env, reg.userId)).split(';')[0], id: ++nextId };
    who.csrf = (await call(who, 'GET', '/api/auth/session')).json.csrf;
    if (game) await link(who, who.id);
    await DB.prepare("UPDATE user_profiles SET display_name = ?, bio = 'Synthetic bio' WHERE user_id = ?").bind(name, who.userId).run();
    return who;
  }
  const open = (who, level = 'friends') => call(who, 'PATCH', '/api/me/privacy', { stats: level, profile: level, games: level, friends: level });
  // Alice reads Bob, whose sums are out of date, so every read of hers begins with a refresh.
  async function friends() {
    const [alice, bob] = [await person('Alice', true), await person('Bob', true)];
    await battle(alice.id, 111);
    await battle(bob.id, 2222);
    await ok(call(alice, 'POST', '/api/me/friend-requests', { to: bob.publicId }));
    await ok(call(bob, 'POST', `/api/me/friend-requests/${alice.publicId}/accept`, {}));
    await ok(open(bob));
    return { alice, bob };
  }
  const rating = ({ alice }, own) => call(alice, 'GET', '/api/me/ratings/friends', undefined, own);
  const page = ({ alice, bob }, own) => call(alice, 'GET', '/api/me/social/friends/' + bob.publicId, undefined, own);

  const actions = {
    'closing the categories': ({ bob }) => open(bob, 'private'),
    'the end of the friendship': ({ alice, bob }) => call(bob, 'DELETE', '/api/me/friends/' + alice.publicId),
    'a block': ({ alice, bob }) => call(bob, 'PUT', '/api/me/blocks/' + alice.publicId, {}),
    'a block by the reader': ({ alice, bob }) => call(alice, 'PUT', '/api/me/blocks/' + bob.publicId, {}),
    unlinking: ({ bob }) => call(bob, 'POST', '/api/auth/games/unlink', { region: 'eu', account_id: bob.id }),
  };
  // What a reader may see of Bob: all of it, or what is left after the action. Nothing in between.
  function kind(name, ask, r) {
    if (ask === rating) {
      assert.equal(r.status, 200);
      const row = r.json.rows.find((x) => !x.you);
      if (!row) return 'after';
      assert.equal(row.windows.b100.damage, 2222);
      return 'before';
    }
    if (r.status === 404) {
      assert.equal(r.text, '{"error":"not_found"}');
      assert.ok(!name.includes('closing') && name !== 'unlinking');
      return 'after';
    }
    assert.equal(r.status, 200);
    const { stats, bio, games } = r.json;
    if (stats) {
      assert.deepEqual([stats.b100.damage, bio, games?.length], [2222, 'Synthetic bio', 1], name);
      return 'before';
    }
    assert.deepEqual([bio, games], [name === 'unlinking' ? 'Synthetic bio' : null, null], name);
    return 'after';
  }

  // --- the action lands before each transaction of the reader in turn ------------------------------
  let steps = 0;
  for (const [name, action] of Object.entries(actions)) for (const ask of [rating, page]) {
    for (let at = 1; ; at++) {
      const w = await friends();
      let batches = 0;
      let computed = false;
      const wrapped = { prepare: (sql) => DB.prepare(sql), batch: async (list) => {
        if (++batches === at) await ok(action(w));
        const result = await DB.batch(list);
        computed ||= batches > 1 && list.length >= 4;
        return result;
      } };
      const r = await ask(w, { ...env, DB: wrapped });
      if (batches < at) { // the action did not run: the reader was done before
        assert.equal(kind(name, ask, r), 'before');
        assert.ok(at > 4 && computed, `${name}: only ${batches} transactions`);
        break;
      }
      assert.equal(kind(name, ask, r), 'after', `${name}, transaction ${at}`);
      assert.equal(kind(name, ask, await ask(w)), 'after');
      steps++;
    }
  }
  console.log(`Passed: ${Object.keys(actions).length} ways to take a right back before each transaction of both routes (${steps} moments)`);

  // --- the account goes to another friend of the reader in the middle ---------------------------------
  for (const ask of [rating, page]) for (let at = 1; at <= 4; at++) {
    const { alice, bob } = await friends();
    const carol = await person('Carol');
    await ok(call(alice, 'POST', '/api/me/friend-requests', { to: carol.publicId }));
    await ok(call(carol, 'POST', `/api/me/friend-requests/${alice.publicId}/accept`, {}));
    await ok(open(carol));
    let batches = 0;
    const wrapped = { prepare: (sql) => DB.prepare(sql), batch: async (list) => {
      if (++batches === at) {
        await ok(call(bob, 'POST', '/api/auth/games/unlink', { region: 'eu', account_id: bob.id }));
        await link(carol, bob.id);
      }
      return DB.batch(list);
    } };
    for (const own of [{ ...env, DB: wrapped }, env]) {
      const r = await ask({ alice, bob }, own);
      assert.ok(!steady(r.text).includes('2222'), 'the battles of Bob are nobody\'s to see');
      const theirs = await ask({ alice, bob: carol }, env);
      assert.ok(!steady(theirs.text).includes('2222'), 'and not those of Carol');
    }
  }
  console.log('Passed: the account goes to another friend in the middle of a read');

  // --- everything at once ------------------------------------------------------------------------------
  const seen = { before: 0, after: 0 };
  const soon = (ms, work) => new Promise((done) => setTimeout(done, ms)).then(work);
  // How long six readers take here, so that the change falls into every part of their work.
  const probe = await friends();
  const begun = performance.now();
  await Promise.all(Array.from({ length: 6 }, (_, i) => soon(i * 4, () => (i % 2 ? page : rating)(probe))));
  const span = performance.now() - begun;
  const ROUNDS = 5;
  for (let round = 0; round < ROUNDS; round++) for (const [name, action] of Object.entries(actions)) {
    const w = await friends();
    let ended = Infinity;
    const readers = Array.from({ length: 6 }, (_, i) => soon(i * 4, async () => {
      const ask = i % 2 ? page : rating;
      const started = performance.now();
      const r = await ask(w);
      const what = kind(name, ask, r);
      seen[what]++;
      if (started > ended) assert.equal(what, 'after', `${name}: a request that began after it`);
    }));
    await Promise.all([...readers, soon((round / (ROUNDS - 1)) * span, async () => { await ok(action(w)); ended = performance.now(); })]);
    for (const ask of [rating, page]) assert.equal(kind(name, ask, await ask(w)), 'after');
  }
  assert.ok(seen.before >= 5 && seen.after >= 5, `one-sided: ${JSON.stringify(seen)}`);
  console.log(`Passed: ${ROUNDS * Object.keys(actions).length} rounds of six readers against one change: ${seen.before} answers from before it, ${seen.after} from after it, none in between`);
  assert.deepEqual((await DB.prepare('PRAGMA foreign_key_check').all()).results, []);
} finally {
  await mf.dispose();
}
