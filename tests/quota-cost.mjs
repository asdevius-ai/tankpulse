// Optional measurement, not a pass/fail suite: D1 rows read and written by every route, for an
// accepted request, the first refused one and a repeated refused one, and how much of the D1 Free
// daily quota one user, one address or the whole site can use up. Local Miniflare only.
// Usage: node tests/quota-cost.mjs <path-to-miniflare> [worker source directory] [records] [reads|writes|account|address]
// Point the second argument at an older checkout of worker/src to compare two versions. The parts are
// independent and can run at the same time. "account" and "address" play one hostile account or one
// hostile address against all limits for a whole day of a moving clock (up to half an hour of real time).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { makeD1, migrations } from './d1-sqlite.mjs';

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const source = pathToFileURL(resolve(process.argv[3] || 'worker/src') + '/');
const history = Number(process.argv[4] ?? 5000);
const part = process.argv[5];
const LINKED = 300; // other linked games on the site
const load = (file) => import(new URL(file, source));
const worker = (await load('index.js')).default;
const { userStore } = await load('users.js');
const { issueSession } = await load('sessions.js');
const { hashPassword } = await load('auth/password.js');
const { sha256hex } = await load('auth/common.js');

const DAY = { read: 5_000_000, written: 100_000, requests: 100_000 };
const origin = 'https://app.test';
const GAME = 700;
const PUBLIC_GAME = 701;
const KEY = 'A'.repeat(43);
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));

function counting(DB) {
  const total = { read: 0, written: 0, calls: 0 };
  const note = (r) => { total.read += r.meta.rows_read ?? 0; total.written += r.meta.rows_written ?? 0; return r; };
  const statement = (inner) => ({
    inner,
    bind: (...args) => statement(inner.bind(...args)),
    all: async () => { total.calls++; return note(await inner.all()); },
    run: async () => { total.calls++; return note(await inner.run()); },
    first: async (column) => {
      total.calls++;
      const row = note(await inner.all()).results[0] ?? null;
      return row && column ? row[column] : row;
    },
  });
  return {
    total,
    reset() { total.read = total.written = total.calls = 0; },
    prepare: (sql) => statement(DB.prepare(sql)),
    batch: async (list) => { total.calls++; return (await DB.batch(list.map((s) => s.inner))).map(note); },
  };
}

// WG and mail answers; nothing leaves the machine.
globalThis.fetch = async (input) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (url.pathname === '/wot/auth/login/') return Response.json({ status: 'ok', data: { location: 'https://eu.wargaming.net/id/openid/' } });
  throw new Error('unexpected fetch ' + url.origin);
};

try {
  const raw = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  await raw.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all().map(({ sql }) => raw.prepare(sql)));
  schema.close();
  const DB = counting(raw);
  const env = { DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40), EMAIL_SIGNUP: 'enabled',
    GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret', WG_APPLICATION_ID: 'wgid' };
  const now = Math.floor(Date.now() / 1000);

  const inBatches = async (statements, size = 90) => {
    for (let i = 0; i < statements.length; i += size) await raw.batch(statements.slice(i, i + size));
  };

  let serial = 0;
  async function signedIn({ email, game } = {}) {
    const name = 'user' + ++serial;
    const proof = email ? { provider: 'email', email, passwordHash: await hashPassword(env, KEY) }
      : game ? { provider: 'wg', region: 'eu', accountId: game, nickname: name }
        : { provider: 'google', issuer: 'https://accounts.google.com', sub: name };
    const reg = userStore({ ...env, DB: raw }).registration(proof);
    await raw.batch(reg.statements);
    await raw.prepare("UPDATE user_profiles SET display_name=? WHERE user_id=?").bind(name, reg.userId).run();
    const user = { userId: reg.userId, publicId: reg.publicId, cookie: (await issueSession({ ...env, DB: raw }, reg.userId)).split(';')[0] };
    user.csrf = await sha256hex('csrf:' + user.cookie.split('=')[1]);
    return user;
  }

  // One heavy user: a game with history, 199 friends, 30 outgoing, 98 incoming, 199 blocks.
  const main = await signedIn({ game: GAME });
  const near = Array.from({ length: 199 + 29 + 98 + 199 }, () => ({ userId: crypto.randomUUID(), publicId: crypto.randomUUID() }));
  await inBatches(near.map((u) => raw.prepare("INSERT INTO users (id,public_id,status,created_at,updated_at) VALUES (?,?,'active',1,1)").bind(u.userId, u.publicId)));
  const edge = (a, b, status) => raw.prepare(`INSERT INTO friendships (user_lo,user_hi,status,requested_by,created_at,updated_at,accepted_at)
    VALUES (?,?,?,?,1,1,?)`).bind(...[a.userId, b.userId].sort(), status, a.userId, status === 'accepted' ? 1 : null);
  await inBatches(near.map((o, i) => (i < 199 ? edge(main, o, 'accepted') : i < 228 ? edge(main, o, 'pending') : i < 326 ? edge(o, main, 'pending')
    : raw.prepare('INSERT INTO user_blocks (blocker_id,blocked_id,created_at) VALUES (?,?,1)').bind(main.userId, o.userId))));
  await raw.prepare("INSERT INTO players (account_id,nickname,active,added_at) VALUES (?,'Public',1,1)").bind(PUBLIC_GAME).run();
  await raw.batch([GAME, PUBLIC_GAME].map((id) => raw.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?2)
    INSERT INTO records (account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
    SELECT ?1, 1 + i % 60, ?3 - i * 1800, 1, i % 2, 1 - i % 2, 1000 + i % 997, 1, 1, 0, 0, 500, ?3 - i * 1800, 'api', 'final' FROM n`).bind(id, history, now)));
  await raw.prepare('UPDATE players SET rec_records = ?').bind(history).run(); // as the poll counts them
  await raw.prepare(`INSERT INTO tank_snapshots (account_id,tank_id,battles,wins,losses,damage,spotted,frags,def,survived,xp) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 400)
    SELECT ?, i, 100, 50, 50, 1, 1, 1, 1, 1, 1 FROM n`).bind(GAME).run();

  await inBatches(Array.from({ length: LINKED }, (_, i) => 5000 + i).flatMap((id) => [
    raw.prepare("INSERT INTO players (account_id,nickname,active,added_at) VALUES (?,'Linked',1,1)").bind(id),
    raw.prepare('INSERT INTO player_state (account_id,protected_at) VALUES (?,1)').bind(id)]));
  await raw.prepare("INSERT INTO meta (key,value) VALUES ('last_poll',?)").bind(JSON.stringify({ at: now, active: [], stats: { errors: [] } })).run();

  const pending = [];
  const ctx = { waitUntil: (p) => pending.push(p) };
  async function send(user, method, path, body, ip = '203.0.113.9') {
    const headers = { 'CF-Connecting-IP': ip };
    if (user) headers.Cookie = user.cookie;
    if (method !== 'GET') Object.assign(headers, { Origin: origin, ...(user && { 'X-CSRF-Token': user.csrf }) });
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    DB.reset();
    const res = await worker.fetch(new Request(origin + path, { method, headers, body: body && JSON.stringify(body) }), env, ctx);
    await res.arrayBuffer();
    await Promise.all(pending.splice(0));
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith('__Host-tankpulse=') && !c.includes('Max-Age=0'));
    if (user && cookie) {
      user.cookie = cookie.split(';')[0];
      user.csrf = await sha256hex('csrf:' + user.cookie.split('=')[1]);
    }
    return { status: res.status, ...DB.total };
  }

  const rows = [];
  // make() answers one request; every call must be independent. `per` is the D1 limit of the route.
  async function measure(label, per, make, { ok = [200, 201, 202, 204], tries = 0 } = {}) {
    const cost = (r) => `${r.read} / ${r.written}`;
    const accepted = [];
    let first = null;
    let repeat = null;
    for (let i = 0; i < Math.max(tries, 3); i++) {
      const r = await make(i);
      if (r.status === 429) {
        if (first) { repeat = r; break; }
        first = r;
      } else {
        assert.ok(ok.includes(r.status), `${label}: ${r.status}`);
        accepted.push(r);
      }
    }
    if (!accepted.length) { // the budget was already used up by the routes above
      rows.push({ route: label, 'accepted r/w': 'refused', '1st refusal r/w': first ? cost(first) : '—' });
      return;
    }
    const mean = (k) => Math.round(accepted.reduce((n, r) => n + r[k], 0) / accepted.length * 10) / 10;
    const a = { read: mean('read'), written: mean('written') };
    const [max, period] = per || [Infinity, 86400];
    const perDay = Math.min(max * 86400 / period, DAY.requests);
    rows.push({ route: label, 'calls': accepted.at(-1).calls, 'accepted r/w': cost(a), '1st refusal r/w': first ? cost(first) : '—',
      'next refusals r/w': repeat ? cost(repeat) : '—', 'accepted a day': perDay,
      'of daily reads %': Math.round(perDay * a.read / DAY.read * 100), 'of daily writes %': Math.round(perDay * a.written / DAY.written * 100) });
  }
  const me = '/api/me/';
  const other = await signedIn();
  const quarter = (n) => [n, 900];

  const readRoutes = async () => {
  await measure('GET auth/session, no cookie', null, () => send(null, 'GET', '/api/auth/session'), { ok: [401] });
  await measure('GET auth/session, forged cookie', null, (i) => send({ cookie: '__Host-tankpulse=' + String(i).padStart(64, 'a') }, 'GET', '/api/auth/session'), { ok: [401] });
  await measure('GET auth/session', null, () => send(main, 'GET', '/api/auth/session'));
  await measure('GET auth/me', null, () => send(main, 'GET', '/api/auth/me'));
  for (const p of ['profile', 'games', 'collection', 'privacy', `lifetime?game=${GAME}`]) await measure('GET me/' + p.split('?')[0], null, () => send(main, 'GET', me + p));
  await measure(`GET me/collection?counts=1 (${history} rec.)`, null, () => send(main, 'GET', me + 'collection?counts=1'));
  await measure('GET me/stats, last 100', null, () => send(main, 'GET', `${me}stats?game=${GAME}`));
  await measure('GET me/stats, whole history', null, () => send(main, 'GET', `${me}stats?game=${GAME}&from=0`));
  await measure('GET me/stats, 90 days daily', null, () => send(main, 'GET', `${me}stats?game=${GAME}&from=${now - 90 * 86400}&to=${now}&daily=1`));
  await measure('GET me/battles, first page', null, () => send(main, 'GET', `${me}battles?game=${GAME}`));
  await measure('GET me/battles, by damage', null, () => send(main, 'GET', `${me}battles?game=${GAME}&sort=damage`));
  await measure('GET me/battles/tanks', null, () => send(main, 'GET', `${me}battles/tanks?game=${GAME}`));
  for (const p of ['social/summary', 'social/settings', 'friends', 'blocks', 'friend-requests?direction=incoming',
    'notifications', 'notifications/settings', 'invites']) await measure('GET me/' + p, null, () => send(main, 'GET', me + p));
  await measure('GET api/players (public)', null, () => send(null, 'GET', '/api/players'));
  await measure('GET api/aggregate, last 100 (public)', null, () => send(null, 'GET', '/api/aggregate?n=100'));
  await measure('GET api/aggregate, whole history (public)', null, () => send(null, 'GET', '/api/aggregate?from=0'));
  await measure('GET api/records?limit=5000 (public)', null, () => send(null, 'GET', `/api/records?account_id=${PUBLIC_GAME}&limit=5000`));
  await measure('GET api/status (public)', null, () => send(null, 'GET', '/api/status'));

  };
  const seenLongAgo = () => raw.prepare('UPDATE sessions SET last_seen_at = last_seen_at - 600, issued_at = issued_at - 600').run();
  const writeRoutes = async () => {
  await measure('POST auth/refresh, every 5 minutes', null, async () => { await seenLongAgo(); return send(main, 'POST', '/api/auth/refresh'); });
  await measure('POST auth/refresh, at once again', null, () => send(main, 'POST', '/api/auth/refresh'));
  await raw.prepare('UPDATE sessions SET issued_at = ?1, last_seen_at = ?1').bind(Math.floor(Date.now() / 1000)).run(); // recent sign-ins again
  await measure('GET people/search', quarter(30), () => send(main, 'GET', me + 'people/search?q=nobody', undefined, '198.51.100.1'), { tries: 40 });
  await measure('POST friend-requests, refused at cap', [20, 3600], () => send(main, 'POST', me + 'friend-requests', { to: near[400].publicId }, '198.51.100.2'), { ok: [409], tries: 30 });
  await measure('PUT + DELETE blocks/:id in turn', quarter(60), (i) => send(main, i % 2 ? 'DELETE' : 'PUT', me + 'blocks/' + other.publicId, i % 2 ? undefined : {}), { tries: 70 });
  await measure('PATCH me/profile', quarter(30), (i) => send(main, 'PATCH', me + 'profile', { bio: 'text ' + i }), { tries: 40 });
  await measure('POST friend-code/rotate', [5, 3600], () => send(main, 'POST', me + 'social/friend-code/rotate', {}), { tries: 10 });
  await measure('POST games/pause + resume in turn', quarter(30), (i) => send(main, 'POST', '/api/auth/games/' + (i % 2 ? 'resume' : 'pause'), { region: 'eu', account_id: GAME }), { tries: 40 });
  await measure('POST identities/remove, unknown id', null, () => send(main, 'POST', '/api/auth/identities/remove', { id: 'none' }), { ok: [404] });
  await measure('POST games/tokens/revoke, unknown id', null, () => send(main, 'POST', '/api/auth/games/tokens/revoke', { id: 'none' }), { ok: [404] });

  await measure('POST sessions/revoke, unknown id', null, () => send(main, 'POST', '/api/auth/sessions/revoke', { id: 'none' }), { ok: [404] });
  await measure('PATCH me/privacy', quarter(30), () => send(other, 'PATCH', me + 'privacy', { stats: 'friends' }), { tries: 40 });
  // A person of its own: this route shares the counter of the social settings below.
  const reader = await signedIn();
  await measure('POST notifications/read, nothing to mark', null, () => send(reader, 'POST', me + 'notifications/read', { items: [] }));
  await measure('PATCH notifications/settings', quarter(60), (i) => send(reader, 'PATCH', me + 'notifications/settings', { joined: i % 2 ? 'site' : 'off' }), { tries: 70 });
  const host = await signedIn();
  await measure('POST invites/link', [5, 3600], () => send(host, 'POST', me + 'invites/link', {}), { tries: 10 });
  await measure('POST invites/open, unknown code', quarter(30), () => send(host, 'POST', me + 'invites/open', { code: 'A'.repeat(22) }, '198.51.100.13'), { ok: [404], tries: 40 });
  await measure('DELETE invites/link', quarter(60), () => send(host, 'DELETE', me + 'invites/link'), { tries: 70 });
  await measure('PATCH social/settings', quarter(60), () => send(other, 'PATCH', me + 'social/settings', { request_policy: 'everyone' }), { tries: 70 });
  const code = (await raw.prepare('SELECT friend_code FROM user_social_settings WHERE user_id=?').bind(main.userId).first('friend_code'));
  await measure('POST people/lookup', quarter(30), () => send(other, 'POST', me + 'people/lookup', { code }, '198.51.100.11'), { tries: 40 });
  const asker = await signedIn();
  await measure('POST friend-requests + DELETE in turn', [20, 3600], (i) => (i % 2 ? send(asker, 'DELETE', me + 'friend-requests/' + other.publicId)
    : send(asker, 'POST', me + 'friend-requests', { to: other.publicId }, '198.51.100.12')), { ok: [200, 201, 204, 404, 409], tries: 50 });

  await signedIn({ email: 'owner@example.test' });
  const loginUser = { cookie: '' };
  await measure('POST login, accepted', quarter(10), () => send(loginUser, 'POST', '/api/auth/login', { email: 'owner@example.test', key: KEY }, '198.51.100.3'), { tries: 20 });
  await measure('POST login, new address each time', quarter(30), (i) => send(null, 'POST', '/api/auth/login', { email: `a${i}@example.test`, key: KEY }, '198.51.100.4'), { ok: [401], tries: 40 });
  await measure('POST google/start', quarter(30), () => send(null, 'POST', '/api/auth/google/start', { purpose: 'login' }, '198.51.100.5'), { tries: 40 });
  await measure('POST wg/start', quarter(30), () => send(null, 'POST', '/api/auth/wg/start', { purpose: 'login' }, '198.51.100.6'), { tries: 40 });
  await measure('POST email/register', [10, 3600], (i) => send(null, 'POST', '/api/auth/email/register', { email: `b${i}@example.test` }, '198.51.100.7'), { tries: 20 });
  await measure('POST password/forgot, unknown', [10, 3600], (i) => send(null, 'POST', '/api/auth/password/forgot', { email: `c${i}@example.test` }, '198.51.100.8'), { tries: 20 });
  await measure('POST email/inspect, unknown token', quarter(30), () => send(null, 'POST', '/api/auth/email/inspect', { token: KEY }, '198.51.100.10'), { ok: [400], tries: 40 });
  await measure('POST auth/logout-all', null, async () => send(await signedIn(), 'POST', '/api/auth/logout-all'));
  };

  // One attacker repeats every route until its limit refuses, then waits for the next quarter of an
  // hour. Routes without a limit get 60 requests a quarter. A group of routes stops when it alone has
  // used up the quota of the whole site.
  async function day(label, groups) {
    const clock = Date.now;
    const from = Math.ceil(clock() / 86400000) * 86400000;
    const total = { read: 0, written: 0, accepted: 0, refused: 0 };
    const spent = {};
    let refusedWrites = 0;
    try {
      for (let quarter = 0; quarter < 96; quarter++) {
        Date.now = () => from + quarter * 900_000 + 1000;
        await raw.prepare('UPDATE sessions SET last_seen_at=?1 - 600, issued_at=?1 - 700, expires_at=?1 + 86000 WHERE revoked_at IS NULL')
          .bind(Math.floor(Date.now() / 1000)).run();
        for (const [kind, routes] of Object.entries(groups)) for (const route of routes) {
          let refused = 0;
          for (let i = 0; i < 60 && refused < 2 && !spent[kind]; i++) {
            const r = await route(quarter * 60 + i);
            total.read += r.read;
            total.written += r.written;
            if (r.status === 429) { refused++; refusedWrites += r.written; total.refused++; } else total.accepted++;
            if (total[kind] >= DAY[kind]) spent[kind] = `${total.accepted + total.refused} requests, ${quarter / 4} h`;
          }
        }
      }
    } finally {
      Date.now = clock;
    }
    const share = (k) => `${total[k]} (${Math.round(total[k] / DAY[k] * 1000) / 10}% of a day${spent[k] ? `, used up after ${spent[k]}` : ''})`;
    console.log(`${label}, a whole day: ${total.accepted} accepted, ${total.refused} refused, ${refusedWrites} rows written by refusals. Rows read ${share('read')}, written ${share('written')}`);
  }
  const wholeDay = async () => {
    const at = (path, body, method = 'POST') => (i) => send(main, method, path, typeof body === 'function' ? body(i) : body, '198.51.100.20');
    // A password too, so that the routes that are left open for taking an account back count as well.
    await raw.batch(userStore({ ...env, DB: raw }).addIdentity(main.userId, { provider: 'email', email: 'main@example.test', passwordHash: await hashPassword(env, KEY) }));
    const { id: identity } = await raw.prepare("SELECT id FROM auth_identities WHERE user_id=? AND provider='email'").bind(main.userId).first();
    const account = { written: [
      (i) => send(main, i % 2 ? 'DELETE' : 'PUT', me + 'blocks/' + other.publicId, i % 2 ? undefined : {}, '198.51.100.20'),
      at(me + 'friend-requests', { to: near[400].publicId }), at(me + 'profile', (i) => ({ bio: 'b' + i }), 'PATCH'),
      (i) => send(main, 'POST', '/api/auth/games/' + (i % 2 ? 'resume' : 'pause'), { region: 'eu', account_id: GAME }, '198.51.100.20'),
      at(me + 'privacy', (i) => Object.fromEntries(['profile', 'games', 'stats', 'friends'].map((c) => [c, i % 2 ? 'private' : 'friends'])), 'PATCH'),
      at(me + 'people/search?q=nobody', undefined, 'GET'), at(me + 'social/friend-code/rotate', {}),
      at('/api/auth/password/change', { current: KEY, key: KEY }), at('/api/auth/reauth/password', { identity_id: identity, key: KEY }),
      at('/api/auth/password/change', { current: 'A'.repeat(43), key: KEY }), at('/api/auth/reauth/password', { identity_id: identity, key: 'A'.repeat(43) }),
      at('/api/auth/identities/remove', { id: 'none' }), at('/api/auth/games/tokens/revoke', { id: 'none' }), at('/api/auth/refresh'),
    ], read: [
      at(`${me}battles?game=${GAME}&sort=damage`, undefined, 'GET'), at(`${me}stats?game=${GAME}&from=0`, undefined, 'GET'), at(me + 'friends', undefined, 'GET'),
      at(`${me}stats?game=${GAME}&from=2147483646&to=2147483647`, undefined, 'GET'),
    ] };
    const visitor = (method, path, body) => (i) => send(null, method, path, body && body(i), '198.51.100.30');
    if (part === 'account') return day('One account', account);
    return day('One address without an account', { written: [
      visitor('POST', '/api/auth/login', (i) => ({ email: `n${i}@example.test`, key: KEY })), visitor('POST', '/api/auth/google/start', () => ({ purpose: 'login' })),
      visitor('POST', '/api/auth/email/register', (i) => ({ email: `m${i}@example.test` })),
    ], read: [
      visitor('GET', `/api/records?account_id=${PUBLIC_GAME}&limit=5000&since=2147483647`), visitor('GET', '/api/aggregate?from=0'), visitor('GET', '/api/status'),
    ] });
  };
  if (part === 'account' || part === 'address') await wholeDay();
  else {
    if (part !== 'writes') await readRoutes();
    if (part !== 'reads') await writeRoutes();
  console.log(`Records per game: ${history}. r/w = D1 rows read / written, session check included.`);
  console.table(rows);
  }
} finally {
  await mf.dispose();
}
