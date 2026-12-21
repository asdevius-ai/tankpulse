// Optional measurement, not a pass/fail suite: D1 rows, queries and time of every social route
// with the acting user at the caps (200 friends, 29-30 outgoing, 99-100 incoming, 199-200 blocks).
// Usage: node tests/social-cost.mjs <path-to-miniflare> [unrelated users]. Run it with two sizes: rows that grow
// with unrelated users mean a table scan. Nothing here measures Cloudflare itself.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const background = Number(process.argv[3] ?? 500);
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const origin = 'https://app.test';
const REPLAYS = 300;

// Counts what the Worker asks of D1. first() drops the meta, so it goes through all().
function counting(DB) {
  let log;
  let calls;
  const note = (result) => { log.push(result); return result; };
  const statement = (inner) => ({
    inner,
    bind: (...args) => statement(inner.bind(...args)),
    all: async () => { calls++; return note(await inner.all()); },
    run: async () => { calls++; return note(await inner.run()); },
    first: async (column) => {
      calls++;
      const row = note(await inner.all()).results[0] ?? null;
      return row && column ? row[column] : row;
    },
  });
  return {
    start() { log = []; calls = 0; },
    calls: () => calls,
    log: () => log,
    prepare: (sql) => statement(DB.prepare(sql)),
    batch: async (list) => { calls++; return (await DB.batch(list.map((s) => s.inner))).map(note); },
  };
}

// Answers with recorded results, so only the Worker's own JavaScript is timed.
function replaying(log) {
  let at = 0;
  const next = () => log[at++];
  const statement = {
    bind: () => statement, all: async () => next(), run: async () => next(),
    first: async (column) => { const row = next().results[0] ?? null; return row && column ? row[column] : row; },
  };
  return { rewind() { at = 0; }, prepare: () => statement, batch: async (list) => list.map(next) };
}

try {
  const DB = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  const ddl = schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all();
  await DB.batch(ddl.map(({ sql }) => DB.prepare(sql)));
  schema.close();
  const env = { DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40) };

  const inBatches = async (statements, size = 90) => {
    for (let i = 0; i < statements.length; i += size) await DB.batch(statements.slice(i, i + size));
  };
  const fixtures = (count) => Array.from({ length: count }, () => ({ userId: crypto.randomUUID(), publicId: crypto.randomUUID() }));
  const addUsers = (users) => inBatches(users.flatMap((u, i) => [
    DB.prepare("INSERT INTO users (id,public_id,status,created_at,updated_at) VALUES (?,?,'active',1,1)").bind(u.userId, u.publicId),
    DB.prepare('INSERT OR IGNORE INTO user_profiles (user_id,created_at,updated_at) VALUES (?,1,1)').bind(u.userId),
    DB.prepare('UPDATE user_profiles SET display_name=? WHERE user_id=?').bind('Person ' + i, u.userId),
    DB.prepare("UPDATE user_social_settings SET discoverability='search', search_key=? WHERE user_id=?").bind('person ' + i, u.userId),
  ]));
  const edge = (sender, other, status) => DB.prepare(`INSERT INTO friendships (user_lo,user_hi,status,requested_by,created_at,updated_at,accepted_at)
    VALUES (?,?,?,?,1,1,?)`).bind(...[sender.userId, other.userId].sort(), status, sender.userId, status === 'accepted' ? 1 : null);
  const blockOf = (a, b) => DB.prepare('INSERT INTO user_blocks (blocker_id,blocked_id,created_at) VALUES (?,?,1)').bind(a.userId, b.userId);

  async function signedIn(name) {
    const reg = userStore(env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name.replaceAll(' ', '-') });
    await DB.batch(reg.statements);
    const user = { userId: reg.userId, publicId: reg.publicId, cookie: (await issueSession(env, reg.userId)).split(';')[0] };
    user.csrf = (await (await worker.fetch(new Request(origin + '/api/auth/session', { headers: { Cookie: user.cookie } }), env, {})).json()).csrf;
    const named = await worker.fetch(request(user, 'PATCH', 'profile', { display_name: name }), env, {});
    assert.equal(named.status, 200);
    return user;
  }
  function request(user, method, path, body) {
    const headers = { Cookie: user.cookie, 'CF-Connecting-IP': '203.0.113.9' };
    if (method !== 'GET') Object.assign(headers, { Origin: origin, 'X-CSRF-Token': user.csrf });
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return new Request(origin + (path.startsWith('/') ? path : '/api/me/' + path), { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  }

  // Unrelated users: each is a friend of the next and blocks and asks one further on.
  const crowd = fixtures(background);
  await addUsers(crowd);
  await inBatches(crowd.flatMap((u, i) => [edge(u, crowd[(i + 1) % background], 'accepted'),
    edge(u, crowd[(i + 2) % background], 'pending'), blockOf(u, crowd[(i + 5) % background])]));

  // The main user is one short of each cap; "peer" is close to the caps as well.
  const main = await signedIn('Main Person');
  const peer = await signedIn('Peer Person');
  const near = fixtures(199 + 29 + 98 + 199);
  await addUsers(near);
  for (const user of [main, peer]) {
    await inBatches(near.map((other, i) => (i < 199 ? edge(user, other, 'accepted') : i < 228 ? edge(user, other, 'pending')
      : i < 326 ? edge(other, user, 'pending') : blockOf(user, other))));
  }

  const counted = counting(DB);
  const rows = [];
  let shift = 0;
  async function measure(label, user, method, path, body, expected) {
    counted.start();
    const started = performance.now();
    const response = await worker.fetch(request(user, method, path, body), { ...env, DB: counted }, {});
    await response.text();
    const wall = performance.now() - started;
    assert.equal(response.status, expected, label);
    const log = counted.log();
    const calls = counted.calls();
    const sum = (key) => log.reduce((n, { meta }) => n + (meta[key] ?? 0), 0);
    const replay = replaying(log);
    const replayed = { ...env, DB: replay };
    const run = async () => { replay.rewind(); assert.equal((await worker.fetch(request(user, method, path, body), replayed, {})).status, expected, label); };
    // Reads have an in-memory 120 per minute window per user: replays borrow a clock that moves on.
    const clock = Date.now;
    const base = clock();
    let cpu;
    try {
      Date.now = () => base + shift;
      const window = (i) => { if (i % 100 === 0) shift += 61_000; };
      for (let i = 0; i < 100; i++) { window(i); await run(); }
      const before = process.cpuUsage();
      for (let i = 0; i < REPLAYS; i++) { window(i); await run(); }
      const used = process.cpuUsage(before);
      cpu = (used.user + used.system) / 1000 / REPLAYS;
    } finally {
      Date.now = clock;
    }
    rows.push({ route: label, calls, statements: log.length, read: sum('rows_read'), written: sum('rows_written'),
      sqlMs: +sum('duration').toFixed(2), wallMs: +wall.toFixed(1), jsCpuMs: +cpu.toFixed(3) });
  }
  const m = (...args) => measure(...args);
  const code = (await DB.prepare('SELECT friend_code FROM user_social_settings WHERE user_id=?').bind(peer.userId).first('friend_code'));

  await m('session (for scale)', main, 'GET', '/api/auth/session', undefined, 200);
  await m('POST people/lookup, first in window', main, 'POST', 'people/lookup', { code }, 200);
  await m('POST people/lookup', main, 'POST', 'people/lookup', { code }, 200);
  await m('GET people/search', main, 'GET', 'people/search?q=person%2077', undefined, 200);
  await m('POST friend-requests, new (30th out, 100th in)', main, 'POST', 'friend-requests', { to: peer.publicId }, 201);
  await m('GET social/summary', main, 'GET', 'social/summary', undefined, 200);
  await m('GET social/settings', main, 'GET', 'social/settings', undefined, 200);
  await m('GET friend-requests incoming (98)', main, 'GET', 'friend-requests?direction=incoming', undefined, 200);
  await m('GET friend-requests outgoing (30)', main, 'GET', 'friend-requests?direction=outgoing', undefined, 200);
  await m('POST friend-requests, refused at cap', main, 'POST', 'friend-requests', { to: crowd[0].publicId }, 409);
  await m('POST accept (200th friend of both)', peer, 'POST', `friend-requests/${main.publicId}/accept`, {}, 200);
  await m('GET friends (200)', main, 'GET', 'friends', undefined, 200);
  await m('DELETE friends/:id', main, 'DELETE', 'friends/' + peer.publicId, undefined, 204);
  await m('POST friend-requests again', main, 'POST', 'friend-requests', { to: peer.publicId }, 201);
  await m('POST decline', peer, 'POST', `friend-requests/${main.publicId}/decline`, {}, 200);
  await m('POST friend-requests, refused by cooldown', main, 'POST', 'friend-requests', { to: peer.publicId }, 409);
  await m('POST friend-requests by the other side', peer, 'POST', 'friend-requests', { to: main.publicId }, 201);
  await m('DELETE friend-requests/:id', peer, 'DELETE', 'friend-requests/' + main.publicId, undefined, 200);
  await m('PUT blocks/:id (200th)', main, 'PUT', 'blocks/' + peer.publicId, {}, 200);
  await m('GET blocks (200)', main, 'GET', 'blocks', undefined, 200);
  await m('DELETE blocks/:id', main, 'DELETE', 'blocks/' + peer.publicId, undefined, 204);
  await m('PATCH social/settings', main, 'PATCH', 'social/settings', { discoverability: 'search', request_policy: 'everyone' }, 200);
  await m('POST social/friend-code/rotate', main, 'POST', 'social/friend-code/rotate', {}, 200);
  await m('PATCH profile (name)', main, 'PATCH', 'profile', { display_name: 'Main Person' }, 200);
  console.log(`Unrelated users: ${background}`);
  console.table(rows);
} finally {
  await mf.dispose();
}
