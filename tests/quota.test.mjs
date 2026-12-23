// Protection of the shared D1 and Worker quotas (ADR-021): bursts before D1, exact counters whose
// refusals cost no writes, daily caps, the daily budget of rows read, and closed email sign-up.
// Parallel requests against workerd are in tests/user-races.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';
import { staging } from '../staging/index.js';
import { clientNetwork } from '../worker/src/auth/common.js';
import { LIMITS, counter, hit, limit } from '../worker/src/auth/guard.js';
import { BURST, metered, withinBurst } from '../worker/src/auth/quota.js';
import { userStore } from '../worker/src/users.js';
import { MAX_SESSIONS, issueSession } from '../worker/src/sessions.js';
import { deriveKey, googleFlow, origin, owner, registerByEmail, setup } from './harness.mjs';

const from = (ip) => new Request(origin, { headers: { 'CF-Connecting-IP': ip } });
const written = (t) => t.db.prepare('SELECT total_changes() n').get().n;
const audits = (t, where = "outcome='denied'") => t.db.prepare(`SELECT action, reason FROM audit_logs WHERE ${where} ORDER BY rowid`).all().map((r) => ({ ...r }));
async function writes(t, work) {
  const before = written(t);
  const result = await work();
  return { result, rows: written(t) - before };
}
// Moves the clock of the Worker. Every test starts at the beginning of a day, so no window ends in it.
async function at(seconds, work) {
  const real = Date.now;
  Date.now = () => seconds * 1000;
  try { return await work(); } finally { Date.now = real; }
}
const DAY = 86400;
const today = Math.floor(Date.now() / 1000 / DAY) * DAY + DAY;

async function seed(t, sub) {
  const reg = userStore(t.env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub });
  await t.env.DB.batch(reg.statements);
  const cookie = (await issueSession(t.env, reg.userId)).split(';')[0];
  const res = await worker.fetch(new Request(origin + '/api/auth/session', { headers: { Cookie: cookie } }), t.env, {});
  return { userId: reg.userId, publicId: reg.publicId, cookie, csrf: (await res.json()).csrf };
}
async function call(t, who, path, { method = 'GET', body, headers = {}, ip = '203.0.113.7' } = {}) {
  const h = { 'CF-Connecting-IP': ip, ...headers };
  if (who) h.Cookie = who.cookie;
  if (method !== 'GET') Object.assign(h, { Origin: origin, ...(who && { 'X-CSRF-Token': who.csrf }) });
  if (body) h['Content-Type'] = 'application/json';
  return worker.fetch(new Request(origin + path, { method, headers: h, body: body && JSON.stringify(body) }), t.env, {});
}
// D1 reports the rows a statement read; node:sqlite does not. Every statement "reads" this many.
function reporting(t, rows) {
  const { DB } = t.env;
  const wrap = (s) => ({ s, bind: (...a) => wrap(s.bind(...a)), first: (c) => s.first(c),
    all: async () => note(await s.all()), run: async () => note(await s.run()) });
  const note = (r) => ({ ...r, meta: { ...r.meta, rows_read: rows.each } });
  t.env.DB = { prepare: (sql) => wrap(DB.prepare(sql)), batch: async (l) => (await DB.batch(l.map((x) => x.s))).map(note) };
}

test('limiter keys: IPv6 is one network per /64, IPv4 and a missing address stay as they are', () => {
  const net = (ip) => clientNetwork(from(ip));
  assert.equal(net('2001:db8:1:2::1'), net('2001:0db8:0001:0002:ffff:eeee:dddd:cccc'));
  assert.notEqual(net('2001:db8:1:2::1'), net('2001:db8:1:3::1'));
  assert.notEqual(net('203.0.113.1'), net('203.0.113.2'));
  assert.equal(net('::ffff:203.0.113.1'), net('203.0.113.1'));
  assert.equal(clientNetwork(new Request(origin)), clientNetwork(new Request(origin)));
});

test('a counter refuses exactly at the limit, one audit row marks the window, later refusals write nothing', async () => {
  const t = await setup();
  const [max, period] = LIMITS['oauth:ip'];
  const tryOnce = () => limit(t.env, from('203.0.113.1'), [['oauth:ip'], ['signin:ip']]).then(() => 'ok', (e) => e.reason);
  await at(today, async () => {
    for (let i = 0; i < max; i++) assert.equal(await tryOnce(), 'ok');
    const first = await writes(t, tryOnce);
    assert.deepEqual(first, { result: 'rate_limited', rows: 2 }); // the mark and the audit row
    for (let i = 0; i < 20; i++) assert.deepEqual(await writes(t, tryOnce), { result: 'rate_limited', rows: 0 });
  });
  assert.deepEqual(audits(t), [{ action: 'oauth', reason: 'rate_limited' }]);
  // The refused requests did not touch the second counter.
  assert.deepEqual(t.db.prepare('SELECT hits FROM auth_limits ORDER BY hits').all().map((r) => r.hits), [max, max + 1]);
  // Another isolate remembers nothing and still writes nothing.
  const other = { ...t.env, DB: { ...t.env.DB } };
  await at(today + 5, async () => assert.deepEqual(
    await writes(t, () => limit(other, from('203.0.113.1'), [['oauth:ip'], ['signin:ip']]).catch((e) => e.reason)), { result: 'rate_limited', rows: 0 }));
  await at(today + period, async () => assert.equal(await tryOnce(), 'ok'));
});

test('a late request of the previous window does not reopen a used-up counter', async () => {
  const t = await setup();
  const [max, period] = LIMITS['reauth:user'];
  const fresh = () => ({ ...t.env, DB: { ...t.env.DB } }); // an isolate with an empty memory
  await at(today + period, async () => { for (let i = 0; i < max; i++) assert.equal(await hit(fresh(), 'reauth:user', 'u'), true); });
  await at(today + period - 1, async () => assert.equal(await hit(fresh(), 'reauth:user', 'u'), false));
  await at(today + period, async () => assert.equal(await hit(fresh(), 'reauth:user', 'u'), false));
});

test('parallel checks never pass a limit together, also when they start in different isolates', async () => {
  const t = await setup();
  const [max] = LIMITS['login:email'];
  await at(today, async () => {
    const results = await Promise.all(Array.from({ length: max * 4 }, (_, i) =>
      limit({ ...t.env, DB: { ...t.env.DB } }, from('203.0.113.' + i), [['login:ip'], ['login:email', 'a@example.test']]).then(() => 1, () => 0)));
    assert.equal(results.reduce((a, b) => a + b), max);
  });
  assert.equal(audits(t).length, 1);
});

test('a burst is refused before D1; the binding, its failure and its absence all keep the limit', async () => {
  const t = await setup();
  const key = { AUTH_SECRET: t.env.AUTH_SECRET };
  const asked = [];
  const run = async (env, ip = '203.0.113.1') => at(today, async () => {
    const answers = [];
    for (let i = 0; i < BURST + 3; i++) answers.push(await withinBurst(env, from(ip)));
    return answers.filter(Boolean).length;
  });
  // These environments have no database at all: `source` only names whose memory to use.
  const without = { ...key, DB: { source: {} } };
  assert.equal(await run(without), BURST);
  assert.equal(await run(without, '203.0.113.2'), BURST, 'another address is not affected');
  assert.equal(await run({ ...key, DB: { source: {} }, RATE_LIMITER: { limit: async () => { throw new Error('down'); } } }), BURST);
  assert.equal(await run({ ...key, DB: { source: {} }, RATE_LIMITER: { limit: async ({ key: k }) => { asked.push(k); return { success: false }; } } }), 0);
  assert.ok(asked.every((k) => /^[0-9a-f]{64}$/.test(k)), 'the address itself never leaves the Worker');
});

test('every read and write route is behind the burst limit, signing out is not', async () => {
  const t = await setup();
  const [who, again] = [await seed(t, 'a'), await seed(t, 'b')];
  t.env.RATE_LIMITER = { limit: async () => ({ success: false }) };
  const { DB } = t.env;
  t.env.DB = { source: DB, prepare: () => assert.fail('D1 was used'), batch: () => assert.fail('D1 was used') };
  for (const path of ['/api/players', '/api/aggregate?account_id=1', '/api/records?account_id=1', '/api/battle?arena=1&account_id=1', '/api/status',
    '/api/auth/session', '/api/auth/me', '/api/me/profile', '/api/me/friends', '/api/me/people/search?q=abc']) {
    const res = await call(t, who, path);
    assert.equal(res.status, 429, path);
    assert.deepEqual(await res.json(), { error: 'rate_limited' });
    assert.match(res.headers.get('Cache-Control'), /no-store/);
  }
  for (const path of ['/api/auth/refresh', '/api/auth/login', '/api/auth/google/start', '/api/auth/email/register', '/api/me/social/friend-code/rotate']) {
    assert.equal((await call(t, who, path, { method: 'POST', body: {} })).status, 429, path);
  }
  t.env.DB = DB;
  assert.equal((await call(t, who, '/api/auth/config')).status, 200);
  assert.equal((await call(t, who, '/api/auth/logout-all', { method: 'POST' })).status < 300, true);
  assert.equal((await call(t, again, '/api/auth/logout', { method: 'POST' })).status, 204);
});

test('a public refusal keeps the CORS headers, so the site can show it', async () => {
  const t = await setup({ ALLOWED_ORIGINS: 'https://site.example' });
  const plain = await call(t, null, '/api/players', { headers: { Origin: 'https://site.example' } });
  t.env.RATE_LIMITER = { limit: async () => ({ success: false }) };
  const refused = await call(t, null, '/api/players', { headers: { Origin: 'https://site.example' } });
  assert.equal(refused.status, 429);
  assert.equal(refused.headers.get('Access-Control-Allow-Origin'), plain.headers.get('Access-Control-Allow-Origin'));
});

test('without the user core the public routes work without a secret and without counters', async () => {
  const t = await setup({ USER_CORE: undefined, AUTH_SESSIONS: undefined, AUTH_SECRET: undefined });
  t.db.exec('DROP TABLE auth_limits');
  for (const path of ['/api/players', '/api/status']) assert.equal((await call(t, null, path)).status, 200, path);
});

test('the daily cap adds up all writes of one account and leaves signing out and revoking open', async () => {
  const t = await setup();
  const who = await at(today, () => seed(t, 'a'));
  const [max] = LIMITS['daily:user'];
  t.db.prepare('UPDATE sessions SET expires_at = ?').run(today + 2 * DAY);
  let accepted = 0;
  for (let quarter = 0; quarter < 30; quarter++) {
    await at(today + quarter * 900 + 1, async () => {
      t.db.prepare('UPDATE sessions SET last_seen_at = ?, issued_at = ?').run(today + quarter * 900, today + quarter * 900);
      for (let i = 0; i < LIMITS['profile:user'][0]; i++) {
        const res = await call(t, who, '/api/me/profile', { method: 'PATCH', body: { bio: 'x' + i } });
        if (res.status === 200) accepted++; else assert.equal(res.status, 429);
      }
    });
  }
  assert.equal(accepted, max);
  await at(today + 29 * 900 + 2, async () => {
    const refused = await writes(t, () => call(t, who, '/api/me/social/settings', { method: 'PATCH', body: { request_policy: 'nobody' } }));
    assert.equal(refused.result.status, 429);
    const { rows } = await writes(t, () => call(t, who, '/api/me/social/settings', { method: 'PATCH', body: { request_policy: 'nobody' } }));
    assert.equal(rows, 0);
    assert.equal((await call(t, who, '/api/me/profile')).status, 200, 'reading goes on');
    assert.equal((await call(t, who, '/api/auth/logout-all', { method: 'POST' })).status < 300, true);
  });
});

test('requests about unknown ids and a repeated refresh write nothing', async () => {
  const t = await setup();
  const who = await seed(t, 'a');
  await call(t, who, '/api/auth/refresh', { method: 'POST' });
  for (const [path, body, status] of [['/api/auth/identities/remove', { id: 'none' }, 404], ['/api/auth/games/tokens/revoke', { id: 'none' }, 404],
    ['/api/auth/sessions/revoke', { id: 'none' }, 404], ['/api/auth/refresh', undefined, 204]]) {
    const { result, rows } = await writes(t, () => call(t, who, path, { method: 'POST', body }));
    assert.equal(result.status, status, path);
    assert.equal(rows, 0, path);
  }
  t.db.prepare('UPDATE sessions SET last_seen_at = last_seen_at - 300, issued_at = issued_at - 300').run();
  const seen = () => t.db.prepare('SELECT last_seen_at n FROM sessions').get().n;
  const before = seen();
  assert.equal((await call(t, who, '/api/auth/refresh', { method: 'POST' })).status, 204);
  assert.ok(seen() >= before + 300, 'the refresh of an open page still extends the session');
});

test('a refused recovery looks the same for a known and an unknown address', async () => {
  const t = await setup();
  await registerByEmail(t);
  const answers = async (email, prefix) => {
    const seen = [];
    for (let i = 0; i < 5; i++) {
      const res = await call(t, null, '/api/auth/password/forgot', { method: 'POST', body: { email }, ip: `203.0.${prefix}.${i}` });
      seen.push([res.status, await res.text(), [...res.headers].filter(([k]) => k !== 'date')]);
    }
    return seen;
  };
  t.db.exec('DELETE FROM auth_limits');
  const known = await answers(owner, 114);
  const unknown = await answers('nobody@example.test', 115);
  assert.deepEqual(known, unknown);
  assert.deepEqual(known.map((a) => a[0]), [202, 202, 202, 429, 429]);
});

test('the read budget refuses heavy reading for the rest of the day, for one user only', async () => {
  const t = await setup();
  const rows = { each: 0 };
  const [who, other] = [await at(today, () => seed(t, 'a')), await at(today, () => seed(t, 'b'))];
  t.db.prepare('UPDATE sessions SET expires_at = ?').run(today + 3 * DAY);
  reporting(t, rows);
  rows.each = 150_000;
  await at(today + 10, async () => {
    let served = 0;
    while ((await call(t, who, '/api/me/friends')).status === 200) assert.ok(++served < 20);
    assert.ok(served >= 2, 'several heavy reads fit');
    const { rows: cost } = await writes(t, () => call(t, who, '/api/me/friends'));
    assert.equal(cost, 0);
    assert.equal((await call(t, who, '/api/me/friends', { ip: '198.51.100.99' })).status, 429, 'another address does not help');
    assert.equal((await call(t, other, '/api/me/friends')).status, 200, 'same address, other account');
    // Everything a person needs to take the account back, and the frame of the page around it, still works.
    for (const path of ['/api/me/profile', '/api/me/games', '/api/me/privacy', '/api/auth/me', '/api/auth/session']) {
      assert.equal((await call(t, who, path)).status, 200, path);
    }
    assert.equal((await call(t, who, '/api/auth/sessions/revoke', { method: 'POST', body: { id: 'none' } })).status, 404);
    assert.equal((await call(t, who, '/api/me/privacy', { method: 'PATCH', body: { stats: 'private' } })).status, 200);
    assert.deepEqual(audits(t), [{ action: 'reads', reason: 'daily_reads' }]);
  });
  rows.each = 0;
  await at(today + DAY + 10, async () => {
    t.db.prepare('UPDATE sessions SET last_seen_at = ?').run(today + DAY);
    assert.equal((await call(t, who, '/api/me/friends')).status, 200, 'the next day starts anew');
  });
});

// Records as the poll writes them, all readable by whoever holds the game.
function history(t, account, n) {
  t.db.prepare(`WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < ?2)
    INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
    SELECT ?1, 1 + i % 9, ?3 - i, 1, 1, 0, i, 0, 0, 0, 0, 1, ?3 - i, 'api', 'final' FROM k`).run(account, n, today);
  t.db.prepare('UPDATE players SET rec_records = ? WHERE account_id = ?').run(n, account); // as the poll counts them
}
const PUBLIC = 801; // a game no profile holds
// Statements that match take a while, as they do in D1, so requests overlap.
function slow(t, pattern) {
  const { DB } = t.env;
  const seen = { now: 0, most: 0, all: 0, hold: null };
  const wrap = (st, sql) => ({ st, bind: (...a) => wrap(st.bind(...a), sql), first: (c) => st.first(c), run: () => st.run(), all: async () => {
    if (!pattern.test(sql)) return st.all();
    seen.all++;
    seen.most = Math.max(seen.most, ++seen.now);
    await (seen.hold ?? new Promise((done) => setTimeout(done, 40)));
    seen.now--;
    return st.all();
  } });
  t.env.DB = { prepare: (sql) => wrap(DB.prepare(sql), sql), batch: (l) => DB.batch(l.map((x) => x.st)) };
  return seen;
}

test('parallel reads of a long history are reserved first, a short one and one after another are not held back', async () => {
  const t = await setup();
  await at(today + 10, async () => {
    const who = await seed(t, 'a');
    for (const [game, n] of [[701, 3000], [702, 60]]) {
      await t.env.DB.batch(userStore(t.env).linkGame(who.userId, { provider: 'wg', region: 'eu', accountId: game, nickname: 'P' + game }));
      history(t, game, n);
    }
    const seen = slow(t, /DISTINCT r\.tank_id/);
    const tanks = (game) => call(t, who, '/api/me/battles/tanks?game=' + game);
    t.db.prepare('UPDATE players SET rec_records = 40000 WHERE account_id = 701').run();
    // The first queries last until everybody else has been refused, however fast the computer is.
    // The timer only turns a broken reservation into a failed check instead of a hang.
    let finish;
    seen.hold = new Promise((done) => { finish = done; });
    const timer = setTimeout(finish, 20_000);
    let refused = 0;
    const many = await Promise.all(Array.from({ length: 60 }, async () => {
      const r = await tanks(701);
      if (r.status === 429 && ++refused === 57) finish();
      return r;
    }));
    clearTimeout(timer);
    seen.hold = null;
    const served = many.filter((r) => r.status === 200).length;
    assert.equal(seen.most, 3, 'as many at once as fit into the open rows');
    assert.equal(served, 3);
    assert.equal(seen.all, served, 'a refused request never starts the query');
    const open = await counter(t.env, 'reads_open:user', who.userId);
    assert.equal(t.db.prepare('SELECT hits FROM auth_limits WHERE bucket = ?').get(open.bucket).hits, 1, 'every reservation was given back');
    for (let i = 0; i < 15; i++) assert.equal((await tanks(701)).status, 200, 'one after another');
    assert.ok((await Promise.all(Array.from({ length: 5 }, () => tanks(701)))).every((r) => r.status === 200), 'a short wait finds a free place');
    assert.ok((await Promise.all(Array.from({ length: 30 }, () => tanks(702)))).every((r) => r.status === 200));
    assert.equal(audits(t).length, 0, 'waiting for a free place is not a used-up day');
  });
});

test('a place taken for a query that finds nothing is charged, so its writes end with the budget', async () => {
  const t = await setup();
  await at(today + 10, async () => {
    const who = await seed(t, 'a');
    await t.env.DB.batch(userStore(t.env).linkGame(who.userId, { provider: 'wg', region: 'eu', accountId: 701, nickname: 'P701' }));
    t.db.prepare("INSERT INTO players(account_id,nickname,active,added_at) VALUES (?,'Public',1,1)").run(PUBLIC);
    history(t, 701, 600);
    history(t, PUBLIC, 600);
    const last = 2 ** 31 - 1;
    const real = Math.random;
    Math.random = () => 0.1; // below 1000 / 5000: every such request is charged a step
    try {
      for (const [reader, path] of [['ip', `records?account_id=${PUBLIC}&limit=5000&since=${last}`], ['ip', `aggregate?from=${last}`],
        ['user', `me/stats?game=701&from=${last - 1}&to=${last}`], ['user', `me/battles?game=701&sort=damage&from=${last - 1}&to=${last}`]]) {
        const c = await counter(t.env, 'reads:' + reader, reader === 'user' ? who.userId : clientNetwork(from('203.0.113.7')));
        const hits = () => t.db.prepare('SELECT hits FROM auth_limits WHERE bucket = ?').get(c.bucket)?.hits ?? 0;
        const before = hits();
        assert.equal((await call(t, reader === 'user' ? who : null, '/api/' + path)).status, 200, path);
        assert.equal(hits() - before, 5000, path);
      }
    } finally {
      Math.random = real;
    }
  });
});

test('with the budget used up blocking somebody still works, other changes of friendships wait', async () => {
  const t = await setup();
  await at(today + 10, async () => {
    const [who, other] = [await seed(t, 'a'), await seed(t, 'b')];
    const c = await counter(t.env, 'reads:user', who.userId);
    t.db.prepare('INSERT INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start, c.max);
    const day = await counter(t.env, 'daily:user', who.userId);
    t.db.prepare('INSERT INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(day.bucket, day.start, day.max);
    await call(t, who, '/api/me/collection?counts=1'); // this isolate learns it
    const path = '/api/me/blocks/' + other.publicId;
    assert.equal((await call(t, who, path, { method: 'PUT', body: {} })).status, 200);
    assert.equal((await call(t, who, path, { method: 'DELETE' })).status, 429);
    assert.equal((await call(t, who, '/api/me/friends/' + other.publicId, { method: 'DELETE' })).status, 429);
  });
});

test('a budget used up in D1 stops a long read in an isolate that does not know it', async () => {
  const t = await setup();
  await at(today + 10, async () => {
    const who = await seed(t, 'a');
    await t.env.DB.batch(userStore(t.env).linkGame(who.userId, { provider: 'wg', region: 'eu', accountId: 701, nickname: 'P701' }));
    t.db.prepare("INSERT INTO players(account_id,nickname,active,added_at) VALUES (?,'Public',1,1)").run(PUBLIC);
    history(t, 701, 3000);
    history(t, PUBLIC, 3000);
    const c = await counter(t.env, 'reads:user', who.userId);
    t.db.prepare('INSERT INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start, c.max);
    const { DB } = t.env;
    for (const path of ['me/battles/tanks?game=701', 'me/battles?game=701&sort=damage', 'me/battles?game=701&tank=5', 'me/battles?game=701&source=mod',
      'me/stats?game=701&from=0', 'me/stats?game=701&n=5000', 'me/stats?game=701&n=1&tank=5', `me/stats?game=701&from=1&to=${90 * DAY}&daily=1`,
      'me/collection?counts=1', 'aggregate?from=0', 'aggregate?n=1', `records?account_id=${PUBLIC}`, 'status']) {
      t.env.DB = { prepare: (sql) => DB.prepare(sql), batch: (list) => DB.batch(list) }; // a new isolate
      const { result, rows } = await writes(t, () => call(t, who, '/api/' + path));
      assert.deepEqual([result.status, rows], [429, 0], path);
    }
  });
});

test('the read budget of visitors belongs to their network and does not stop signed-in people', async () => {
  const t = await setup();
  const rows = { each: 0 };
  const who = await at(today, () => seed(t, 'a'));
  reporting(t, rows);
  rows.each = 200_000;
  await at(today + 10, async () => {
    let served = 0;
    while ((await call(t, null, '/api/status')).status === 200) assert.ok(++served < 20);
    rows.each = 1;
    assert.equal((await call(t, null, '/api/players')).status, 429);
    assert.equal((await call(t, null, '/api/players', { ip: '198.51.100.8' })).status, 200);
    for (const path of ['/api/me/friends', '/api/players']) assert.equal((await call(t, who, path)).status, 200, path);
    assert.equal((await call(t, { ...who, cookie: '__Host-tankpulse=' + 'a'.repeat(64) }, '/api/players')).status, 429, 'a forged session is a visitor');
  });
});

test('small reads are charged right on average and mostly without a write', async () => {
  const t = await setup();
  const own = metered(t.env);
  assert.equal(own.DB.source, t.env.DB);
  const rows = { each: 50 }; // /api/status runs a handful of statements
  reporting(t, rows);
  const random = Math.random;
  let n = 0;
  Math.random = () => (n++ % 100) / 100; // evenly spread
  try {
    await at(today, async () => { for (let i = 0; i < 400; i++) assert.equal((await call(t, null, '/api/players')).status, 200); });
  } finally { Math.random = random; }
  const { hits } = t.db.prepare('SELECT max(hits) hits FROM auth_limits').get();
  const statements = 400 * 50;
  assert.ok(hits >= statements && hits <= statements * 5, `charged ${hits}`);
  assert.ok(hits / 5000 < 40, 'far fewer writes than requests');
});

test('another site cannot spend the budget of its visitors on the public routes, an allowed site can read', async () => {
  const t = await setup({ ALLOWED_ORIGINS: 'https://site.example' });
  const ask = (headers) => call(t, null, '/api/players', { headers }).then((r) => r.status);
  assert.equal(await ask({ 'Sec-Fetch-Site': 'cross-site' }), 403);
  assert.equal(await ask({ 'Sec-Fetch-Site': 'cross-site', Origin: 'https://evil.example' }), 403);
  assert.equal(await ask({ 'Sec-Fetch-Site': 'cross-site', Origin: 'https://site.example' }), 200);
  assert.equal(await ask({ 'Sec-Fetch-Site': 'same-origin' }), 200);
  assert.equal(await ask({}), 200);
  t.env.USER_CORE = undefined;
  assert.equal(await ask({ 'Sec-Fetch-Site': 'cross-site' }), 200, 'without the user core there is no budget to protect');
});

test('an intruder who used up the daily cap cannot stop the owner from taking the account back', async () => {
  const t = await setup();
  await registerByEmail(t);
  const [identity] = (await (await t.send('/api/auth/me')).json()).identities;
  const { user_id: userId } = t.db.prepare('SELECT user_id FROM sessions').get();
  await t.env.DB.batch(userStore(t.env).linkGame(userId, { provider: 'wg', region: 'eu', accountId: 701, nickname: 'P701' }));
  for (const name of ['daily:user', 'reads:user']) {
    const c = await counter(t.env, name, userId);
    t.db.prepare('INSERT INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start, c.max + 1);
  }
  const key = await deriveKey(owner, 'correct horse battery');
  const game = { region: 'eu', account_id: 701 };
  const patch = async (body) => t.send('/api/me/privacy', { method: 'PATCH', body, headers: { Origin: origin, 'X-CSRF-Token': await t.csrf() } });
  t.db.prepare(`INSERT INTO user_privacy(user_id,category,level,updated_at) VALUES (?,'stats','friends',1)
    ON CONFLICT(user_id,category) DO UPDATE SET level = 'friends'`).run(userId);
  assert.equal((await patch({ stats: 'private' })).status, 200);
  assert.equal((await patch({ stats: 'friends' })).status, 429);
  assert.equal((await t.post('/api/auth/games/pause', game, true)).status, 200);
  assert.deepEqual(await writes(t, async () => (await t.post('/api/auth/games/pause', game, true)).status), { result: 200, rows: 0 }, 'a repeated pause is free');
  assert.equal((await t.post('/api/auth/games/resume', game, true)).status, 429);
  assert.equal((await t.post('/api/auth/reauth/password', { identity_id: identity.id, key }, true)).status, 200);
  assert.equal((await t.post('/api/auth/identities/remove', { id: identity.id }, true)).status, 409, 'the last way to sign in, but not a limit');
  assert.equal((await t.post('/api/auth/password/change', { current: key, key: await deriveKey(owner, 'brand new horse') }, true)).status, 200);
  assert.equal((await t.post('/api/auth/logout-all', undefined, true)).status, 204);
});

test('changing the password has a daily cap that wrong passwords do not use up', async () => {
  const t = await setup();
  await registerByEmail(t);
  const key = await deriveKey(owner, 'correct horse battery');
  const change = async (current) => (await t.post('/api/auth/password/change', { current, key }, true)).status;
  const statuses = { wrong: [], right: [] };
  for (let hour = 0; hour < 12; hour++) await at(today + hour * 900 + 10, async () => {
    t.db.prepare('UPDATE sessions SET last_seen_at=?1, issued_at=?1, expires_at=?1 + 86400 WHERE revoked_at IS NULL').run(today + hour * 900 + 10);
    for (let i = 0; i < 10; i++) statuses[hour < 6 ? 'wrong' : 'right'].push(await change(hour < 6 ? 'A'.repeat(43) : key));
  });
  assert.ok(statuses.wrong.every((s) => s === 401));
  assert.equal(statuses.right.filter((s) => s === 200).length, LIMITS['password_ok:user'][0]);
  assert.equal(statuses.right.at(-1), 429);
});

test('an intruder who knows the password cannot use up the sign-ins of the owner', async () => {
  const t = await setup();
  await registerByEmail(t);
  const key = await deriveKey(owner, 'correct horse battery');
  const next = await deriveKey(owner, 'brand new horse');
  const intruder = '198.51.100.9';
  const mine = '203.0.113.7';
  const login = (ip, k = key) => t.send('/api/auth/login', { method: 'POST', body: { email: owner, key: k }, ip, headers: { Origin: origin } }).then((r) => r.status);
  const fill = async (ip) => {
    const row = t.db.prepare("SELECT user_id, password_hash FROM auth_identities WHERE provider='email'").get();
    const c = await counter(t.env, 'login_ok:user', [row.user_id, ip, row.password_hash].join('|'));
    t.db.prepare('INSERT INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?) ON CONFLICT(bucket) DO UPDATE SET hits = excluded.hits').run(c.bucket, c.start, c.max);
  };
  await at(today + 10, async () => {
    t.db.prepare('UPDATE sessions SET last_seen_at=?1, issued_at=?1, expires_at=?1 + 80000').run(today + 10);
    assert.equal(await login(intruder), 200);
    await fill(intruder);
    assert.equal(await login(intruder), 429);
    assert.equal(await login(mine), 200, 'the owner has an own counter');
    await fill(mine);
    assert.equal(await login(mine), 429);
  });
  await at(today + 1000, async () => {
    assert.equal((await t.post('/api/auth/password/change', { current: key, key: next }, true)).status, 200);
    assert.equal(await login(mine, next), 200, 'a new password starts anew, even from the same network');
  });
});

test('sign-ins with a provider have a daily cap per profile and network', async () => {
  const t = await setup();
  await at(today + 10, async () => {
    assert.equal((await googleFlow(t)).code, 'registered');
    assert.equal((await googleFlow(t)).code, 'signed_in');
    t.db.prepare(`UPDATE auth_limits SET hits = ? WHERE bucket = ?`).run(LIMITS['login_ok:user'][0],
      (await counter(t.env, 'login_ok:user', [t.db.prepare('SELECT id FROM users').get().id, '203.0.113.1', 'google'].join('|'))).bucket);
    assert.equal((await googleFlow(t)).code, 'rate_limited');
  });
});

test('a category opened by another tab meanwhile is still closed by the request that asks for it', async () => {
  const t = await setup();
  const who = await seed(t, 'a');
  const level = (c) => t.db.prepare('SELECT level FROM user_privacy WHERE category = ?').get(c)?.level;
  const patch = (body) => call(t, who, '/api/me/privacy', { method: 'PATCH', body });
  for (const others of [{}, { battles: 'private' }]) {
    assert.equal((await patch({ stats: 'private', battles: 'friends' })).status, 200);
    // The other tab commits between the read of the levels and the write.
    const { DB } = t.env;
    t.env.DB = { ...DB, prepare: (sql) => DB.prepare(sql), batch: (list) => {
      t.db.prepare("UPDATE user_privacy SET level = 'friends' WHERE category = 'stats'").run();
      return DB.batch(list);
    } };
    assert.equal((await patch({ stats: 'private', ...others })).status, 200);
    t.env.DB = DB;
    assert.equal(level('stats'), 'private');
  }
});

test('one session cannot use up the refreshes of the others, and a used-up limit still stops them', async () => {
  const t = await setup();
  await at(today + 10, async () => {
    const who = await seed(t, 'a');
    const c = await counter(t.env, 'refresh:user', who.userId);
    const refresh = () => call(t, who, '/api/auth/refresh', { method: 'POST' }).then((r) => r.status);
    const stale = () => t.db.prepare('UPDATE sessions SET last_seen_at = ?1, issued_at = ?1').run(today + 10 - 600);
    stale();
    assert.ok((await Promise.all(Array.from({ length: 50 }, refresh))).every((status) => status === 204));
    assert.equal(t.db.prepare('SELECT hits FROM auth_limits WHERE bucket = ?').get(c.bucket).hits, 1);
    t.db.prepare('UPDATE auth_limits SET hits = ? WHERE bucket = ?').run(c.max, c.bucket);
    stale();
    assert.deepEqual(await writes(t, refresh), { result: 429, rows: 0 });
  });
});

test('staging: a signed-in person on the public routes has their own budget there too', async () => {
  const t = await setup({ STAGE: 'phase02', STAGE_KEY: 's'.repeat(40) });
  const who = await seed(t, 'a');
  const c = await counter(t.env, 'reads:ip', clientNetwork(from('203.0.113.7')));
  t.db.prepare('INSERT INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start, c.max);
  const ask = (headers) => staging().fetch(new Request(origin + '/api/status', { headers: { 'X-Stage-Key': t.env.STAGE_KEY, 'CF-Connecting-IP': '203.0.113.7', ...headers } }), t.env, {});
  assert.equal((await ask({})).status, 429);
  assert.equal((await ask({ Cookie: who.cookie })).status, 200);
});

test('sign-ins do not pile up open sessions: the ones seen longest ago close, the new one stays', async () => {
  const t = await setup();
  const who = await seed(t, 'a');
  const first = who.cookie;
  t.db.prepare('UPDATE sessions SET last_seen_at = last_seen_at - 60, issued_at = issued_at - 60').run();
  const cookies = [];
  for (let i = 0; i < MAX_SESSIONS + 5; i++) cookies.push((await issueSession(t.env, who.userId)).split(';')[0]);
  assert.equal(t.db.prepare('SELECT count(*) n FROM sessions WHERE revoked_at IS NULL').get().n, MAX_SESSIONS);
  assert.equal((await call(t, { cookie: first }, '/api/auth/session')).status, 401);
  assert.equal((await call(t, { cookie: cookies.at(-1) }, '/api/auth/session')).status, 200);
  const other = await seed(t, 'b');
  assert.equal((await call(t, other, '/api/auth/session')).status, 200, 'of other people nothing closes');
});

test('parallel repeats of closing categories and of a pause leave one audit row each', async () => {
  const t = await setup();
  const who = await seed(t, 'a');
  await t.env.DB.batch(userStore(t.env).linkGame(who.userId, { provider: 'wg', region: 'eu', accountId: 701, nickname: 'P701' }));
  const patch = (body) => call(t, who, '/api/me/privacy', { method: 'PATCH', body });
  assert.equal((await patch({ stats: 'friends', battles: 'friends' })).status, 200);
  t.db.prepare('DELETE FROM audit_logs').run();
  assert.ok((await Promise.all(Array.from({ length: 20 }, () => patch({ stats: 'private', battles: 'private' })))).every((r) => r.status === 200));
  assert.ok((await Promise.all(Array.from({ length: 20 }, () => call(t, who, '/api/auth/games/pause', { method: 'POST', body: { region: 'eu', account_id: 701 } }))))
    .every((r) => r.status === 200));
  assert.deepEqual(audits(t, "outcome='ok'").map((r) => r.action), ['privacy_update', 'game_pause']);
  assert.equal(t.db.prepare("SELECT count(*) n FROM user_privacy WHERE level='private' AND category IN ('stats','battles')").get().n, 2);
});

test('parallel sign-outs write one audit row', async () => {
  const t = await setup();
  const who = await seed(t, 'a');
  const all = await Promise.all(Array.from({ length: 20 }, () => call(t, who, '/api/auth/logout-all', { method: 'POST' })));
  assert.ok(all.every((r) => [204, 401].includes(r.status)));
  assert.equal(audits(t, "action='logout_all'").length, 1);
});

test('a link on another site can spend neither reads nor searches of the person who follows it', async () => {
  const t = await setup();
  const who = await seed(t, 'a');
  for (const site of ['cross-site', 'same-site']) for (const path of ['/api/me/profile', '/api/me/people/search?q=abc', '/api/me/battles?game=1']) {
    assert.equal((await call(t, who, path, { headers: { 'Sec-Fetch-Site': site } })).status, 403, path);
  }
  for (const site of ['same-origin', 'none']) assert.equal((await call(t, who, '/api/me/profile', { headers: { 'Sec-Fetch-Site': site } })).status, 200);
});

// --- email sign-up closed -------------------------------------------------------------------

test('closed email sign-up refuses every letter, the same for every address, and costs nothing', async () => {
  const t = await setup();
  await registerByEmail(t);
  const session = await t.csrf();
  assert.ok(session);
  for (const value of [undefined, '', 'disabled', 'true']) {
    t.env.EMAIL_SIGNUP = value;
    assert.equal((await (await t.send('/api/auth/config')).json()).email_signup, false);
    for (const path of ['/api/auth/email/register', '/api/auth/password/forgot']) {
      const answers = [];
      for (const email of [owner, 'nobody@example.test', 'not an address']) {
        const { result, rows } = await writes(t, () => t.post(path, { email }));
        assert.equal(rows, 0);
        answers.push([result.status, await result.text()]);
      }
      assert.deepEqual(answers, Array(3).fill([403, '{"error":"email_unavailable"}']), path);
    }
  }
  assert.equal(t.mail.length, 1);
  t.env.EMAIL_SIGNUP = 'enabled';
  assert.equal((await (await t.send('/api/auth/config')).json()).email_signup, true);
});

test('closed email sign-up keeps signing in with a password and adding an address is refused', async () => {
  const t = await setup();
  await registerByEmail(t);
  t.env.EMAIL_SIGNUP = undefined;
  t.jar.clear();
  assert.equal((await t.post('/api/auth/login', { email: owner, key: await deriveKey(owner, 'correct horse battery') })).status, 200);
  assert.equal((await t.send('/api/auth/me')).status, 200);
  t.jar.clear();
  t.state.googleClaims = { sub: 'g-2' };
  assert.equal((await googleFlow(t)).code, 'registered');
  const res = await t.post('/api/auth/email/link', { email: 'second@example.test' }, true);
  assert.deepEqual([res.status, await res.json()], [403, { error: 'email_unavailable' }]);
  assert.equal(t.mail.length, 1);
});

test('a letter sent before the closing: sign-up waits unspent, recovery still works', async () => {
  const t = await setup();
  await t.post('/api/auth/email/register', { email: owner });
  const token = t.linkFrom(t.mail.at(-1));
  t.env.EMAIL_SIGNUP = undefined;
  const key = await deriveKey(owner, 'correct horse battery');
  for (const [path, body] of [['inspect', { token }], ['complete', { token, key }]]) {
    assert.equal((await t.post('/api/auth/email/' + path, body)).status, 403, path);
  }
  t.env.EMAIL_SIGNUP = 'enabled';
  assert.equal((await t.post('/api/auth/email/complete', { token, key })).status, 201, 'the refusals did not spend the link');
  t.jar.clear();
  await t.post('/api/auth/password/forgot', { email: owner });
  const reset = t.linkFrom(t.mail.at(-1));
  t.env.EMAIL_SIGNUP = undefined;
  assert.equal((await t.post('/api/auth/email/inspect', { token: reset })).status, 200);
  assert.equal((await t.post('/api/auth/email/complete', { token: reset, key: await deriveKey(owner, 'brand new horse') })).status, 200);
});
