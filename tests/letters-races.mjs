// Races of the letters on a local D1 (Phase 08.5 and 08.6): the limits, one letter to an address, one
// claim of an alert, unsubscribing against a claim. Usage: node tests/letters-races.mjs
// <path-to-miniflare>, under a minute. The provider is a stub: nothing is sent anywhere.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';

const mail = [];
const real = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  if (String(url).startsWith('https://api.resend.com/')) {
    mail.push(JSON.parse(init.body));
    return Response.json({});
  }
  return real(url, init);
};
const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const origin = 'https://app.test';
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

try {
  const DB = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  await DB.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all().map(({ sql }) => DB.prepare(sql)));
  schema.close();
  const env = { DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40),
    NOTIFY_MAIL: 'enabled', INVITE_MAIL: 'enabled', INVITE_KEYS: 'k'.repeat(32), RESEND_API_KEY: 're_stub', EMAIL_DELIVERY: 'all' };
  const store = userStore(env);

  let people = 0;
  async function seed(name) {
    const reg = store.registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name.replaceAll(' ', '-') });
    await DB.batch(reg.statements);
    await DB.prepare('UPDATE user_profiles SET display_name = ? WHERE user_id = ?').bind(name, reg.userId).run();
    const cookie = (await issueSession(env, reg.userId)).split(';')[0];
    const session = await worker.fetch(new Request(origin + '/api/auth/session', { headers: { Cookie: cookie } }), env, {});
    assert.equal(session.status, 200);
    return { userId: reg.userId, publicId: reg.publicId, csrf: (await session.json()).csrf, cookie, ip: `198.51.100.${++people}` };
  }
  const group = (name, n) => Promise.all(Array.from({ length: n }, (_, i) => seed(`${name} ${i}`)));
  async function call(user, method, path, body) {
    const headers = { Cookie: user.cookie, 'CF-Connecting-IP': user.ip };
    if (method !== 'GET') Object.assign(headers, { Origin: origin, 'X-CSRF-Token': user.csrf });
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await worker.fetch(new Request(origin + '/api/me/' + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    }), env, {});
    return { status: response.status, json: response.status === 204 ? null : await response.json() };
  }
  const unsubscribe = async (token) => (await worker.fetch(new Request(origin + '/api/mail/unsubscribe?t=' + token,
    { method: 'POST', headers: { 'CF-Connecting-IP': '203.0.113.1' } }), env, {})).status;
  const send = (a, b) => call(a, 'POST', 'friend-requests', { to: b.publicId });
  const cancel = (a, b) => call(a, 'DELETE', 'friend-requests/' + b.publicId);
  const address = (who) => `${who.userId}@example.test`;
  // Somebody who wants letters about requests.
  async function reachable(name) {
    const who = await seed(name);
    await DB.prepare(`INSERT INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at,password_hash)
      VALUES (?,?,'email','local',?,1,1,'x')`).bind('m-' + who.userId, who.userId, address(who)).run();
    assert.equal((await call(who, 'PATCH', 'notifications/settings', { requests: 'mail' })).status, 200);
    return who;
  }
  const to = (who) => mail.filter((m) => m.to[0] === address(who)).length;
  const first = async (sql, ...args) => (await DB.prepare(sql).bind(...args).first('n'));
  const claimed = (who) => first('SELECT count(*) n FROM notifications WHERE user_id = ? AND mailed_at IS NOT NULL', who.userId);
  // A new day for the limits, so that one scenario does not use up the next.
  const nextDay = () => DB.prepare('DELETE FROM auth_limits').run();

  {
    const b = await reachable('Popular');
    const senders = await group('Sender', 12);
    const results = await Promise.all(senders.map((a) => send(a, b)));
    assert.ok(results.every((r) => r.status === 201));
    assert.deepEqual([to(b), await claimed(b)], [5, 5]);
  }
  console.log('Passed: 12 requests at once, 5 letters and 5 claims to one person');

  {
    await nextDay();
    const sender = await seed('Everyone');
    const people = [];
    for (let i = 0; i < 19; i++) people.push(await reachable('Target' + i));
    const others = await group('Also', 8);
    const more = [];
    for (let i = 0; i < 8; i++) more.push(await reachable('More' + i));
    const before = mail.length;
    await Promise.all([...people.map((b) => send(sender, b)), ...others.map((a, i) => send(a, more[i]))]);
    assert.equal(mail.length - before, 20);
  }
  console.log('Passed: 27 alerts at once, 20 letters to everybody');

  for (let round = 0; round < 5; round++) {
    await nextDay();
    const [a, b] = [await seed('Same' + round), await reachable('Once' + round)];
    const before = mail.length;
    await Promise.all(Array.from({ length: 20 }, () => send(a, b)));
    assert.deepEqual([mail.length - before, to(b), await claimed(b)], [1, 1, 1]);
  }
  console.log('Passed: 20 identical requests at once, one claim and one letter');

  {
    const seen = new Set();
    for (let round = 0; round < 8; round++) {
      await nextDay();
      const [a, b] = [await seed('Stop' + round), await reachable('Stopper' + round)];
      const token = (await DB.prepare('SELECT unsubscribe_token n FROM notification_settings WHERE user_id = ?').bind(b.userId).first('n'));
      const [sent, status] = await Promise.all([
        (async () => { await wait((round % 4) * 10); return send(a, b); })(),
        (async () => { await wait(round * 40); return unsubscribe(token); })(),
      ]);
      assert.deepEqual([sent.status, status], [201, 200]);
      // A claim before the switch keeps its letter; a claim after it does not happen.
      assert.equal(await claimed(b), to(b));
      seen.add(to(b) ? 'sent' : 'stopped');
      await cancel(a, b);
      await DB.prepare('UPDATE notifications SET raised_at = raised_at - ?, mailed_at = mailed_at - ?').bind(31 * 86400, 31 * 86400).run();
      const before = mail.length;
      assert.equal((await send(a, b)).status, 201);
      assert.equal(mail.length, before);
    }
    console.log('Passed: unsubscribing against a claim, nothing after it; outcomes seen: ' + [...seen].sort().join(', '));
  }

  const inviter = async (name) => {
    const who = await seed(name);
    assert.equal((await call(who, 'POST', 'invites/link', {})).status, 200);
    return who;
  };
  const invite = (who, email) => call(who, 'POST', 'invites/mail', { email });
  const invited = (email) => mail.filter((m) => m.to[0] === email).length;

  {
    await nextDay();
    const hosts = [];
    for (let i = 0; i < 10; i++) hosts.push(await inviter('Host' + i));
    const results = await Promise.all(hosts.map((h, i) => invite(h, i % 2 ? 'one+' + i + '@example.test' : 'one@example.test')));
    assert.ok(results.every((r) => r.status === 202));
    assert.equal(mail.filter((m) => m.to[0].startsWith('one')).length, 1);
    console.log('Passed: 10 senders at once to one mailbox, one letter');

    await nextDay();
    const before = mail.length;
    await Promise.all(hosts.flatMap((h, i) => [0, 1, 2].map((n) => invite(h, `many-${i}-${n}@example.test`))));
    assert.equal(mail.length - before, 15);
    assert.equal(await first("SELECT count(*) n FROM invite_addresses"), 16);
    console.log('Passed: 30 invitations at once, 15 letters to everybody and 15 addresses recorded');

    await nextDay();
    const own = await Promise.all(Array.from({ length: 12 }, (_, i) => invite(hosts[0], `own-${i}@example.test`)));
    assert.deepEqual(own.map((r) => r.status).sort(), [...Array(5).fill(202), ...Array(7).fill(429)]);
    assert.equal(mail.filter((m) => m.to[0].startsWith('own-')).length, 5);
    console.log('Passed: 12 invitations of one sender at once, 5 accepted and 5 letters');

    for (let round = 0; round < 8; round++) {
      await nextDay();
      const email = `refuse-${round}@example.test`;
      await invite(hosts[1], email);
      const stop = mail.at(-1).text.match(/#\/unsubscribe\/(\S+)/)[1];
      await DB.prepare('UPDATE invite_addresses SET sent_at = sent_at - ? WHERE sent_at IS NOT NULL').bind(91 * 86400).run();
      await Promise.all([
        (async () => { await wait((round % 4) * 10); return invite(hosts[2], email); })(),
        (async () => { await wait((round >> 2) * 20); return unsubscribe(stop); })(),
      ]);
      const after = invited(email);
      await DB.prepare('UPDATE invite_addresses SET sent_at = sent_at - ? WHERE sent_at IS NOT NULL').bind(91 * 86400).run();
      await invite(hosts[3], email);
      assert.equal(invited(email), after);
    }
    console.log('Passed: a refusal against a new invitation, nothing after it');
  }
} finally {
  await mf.dispose();
}
