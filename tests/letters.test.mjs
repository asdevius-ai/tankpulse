// Letters about notifications, invitation letters and unsubscribing (Phase 08.5 and 08.6). Every
// request goes through the Worker; fetch is the double of the harness, the real Resend is never
// called. All addresses are synthetic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { origin, setup, watchStatements } from './harness.mjs';
import worker from '../worker/src/index.js';
import staging from '../staging/index.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';
import { LIMITS, counter } from '../worker/src/auth/guard.js';
import { foldAddress } from '../worker/src/auth/letters.js';
import { sendMail } from '../worker/src/auth/mail.js';

const DAY = 86400;
const KEY_A = 'a'.repeat(32);
const KEY_B = 'b'.repeat(32);
const ON = { NOTIFY_MAIL: 'enabled', INVITE_MAIL: 'enabled', INVITE_KEYS: KEY_A, EMAIL_DELIVERY: 'all' };

async function world(extra = ON) {
  const t = await setup(extra);
  const store = userStore(t.env);
  let people = 0;
  // A context with waitUntil collects the work that the answer does not wait for.
  async function add(name, { mail = false, age = 40, level = null } = {}) {
    const reg = store.registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: 'g-' + name });
    await t.env.DB.batch(reg.statements);
    t.db.prepare('UPDATE user_profiles SET display_name = ? WHERE user_id = ?').run(name, reg.userId);
    t.db.prepare('UPDATE users SET created_at = created_at - ? WHERE id = ?').run(age * DAY, reg.userId);
    const cookie = (await issueSession(t.env, reg.userId)).split(';')[0];
    const res = await worker.fetch(new Request(origin + '/api/auth/session', { headers: { Cookie: cookie } }), t.env, {});
    assert.equal(res.status, 200);
    const who = { name, userId: reg.userId, publicId: reg.publicId, cookie, csrf: (await res.json()).csrf,
      ip: `198.51.100.${++people}`, address: `${name.toLowerCase()}@example.test` };
    if (mail) address(who);
    if (level) assert.equal((await patch(who, level)).status, 200);
    return who;
  }
  const address = (who) => t.db.prepare(`INSERT INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at,password_hash)
    VALUES (?,?,'email','local',?,1,1,'x')`).run('mail-' + who.name, who.userId, who.address);
  async function request(path, { who, method = 'GET', body, raw, headers = {}, ip, ctx = {} } = {}) {
    const h = { 'CF-Connecting-IP': ip ?? who?.ip ?? '203.0.113.9', ...headers };
    if (who) Object.assign(h, { Cookie: who.cookie }, method === 'GET' ? {} : { Origin: origin, 'X-CSRF-Token': who.csrf });
    if (body !== undefined) h['Content-Type'] = 'application/json';
    const res = await worker.fetch(new Request(origin + path, {
      method, headers: h, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    }), t.env, ctx);
    const text = await res.text();
    return { status: res.status, text, headers: res.headers };
  }
  const call = (who, method, path, body, options) => request('/api/me/' + path, { who, method, body, ...options });
  const json = async (...args) => JSON.parse((await call(...args)).text);
  const patch = (who, body) => call(who, 'PATCH', 'notifications/settings', body);
  const send = (a, b, invite) => call(a, 'POST', 'friend-requests', invite ? { to: b.publicId, invite } : { to: b.publicId });
  const accept = (a, b) => call(a, 'POST', `friend-requests/${b.publicId}/accept`, {});
  const cancel = (a, b) => call(a, 'DELETE', 'friend-requests/' + b.publicId);
  const linkOf = async (who) => (await json(who, 'POST', 'invites/link', {})).link.code;
  const invite = (who, email, options) => call(who, 'POST', 'invites/mail', { email }, options);
  const unsubscribe = (token, options = {}) => request('/api/mail/unsubscribe?t=' + token, { method: 'POST', ...options });
  const all = (sql, ...args) => t.db.prepare(sql).all(...args).map((row) => ({ ...row }));
  const levels = (who) => all('SELECT requests, accepted, joined FROM notification_settings WHERE user_id = ?', who.userId)[0];
  const token = (who) => all('SELECT unsubscribe_token AS t FROM notification_settings WHERE user_id = ?', who.userId)[0].t;
  const addresses = () => all('SELECT address_hash, sent_at, blocked_at FROM invite_addresses ORDER BY address_hash');
  // Everything the database holds, as one text.
  const dump = () => all("SELECT name FROM sqlite_schema WHERE type = 'table'")
    .map(({ name }) => JSON.stringify(all(`SELECT * FROM "${name}"`))).join('\n');
  return { t, add, address, request, call, json, patch, send, accept, cancel, linkOf, invite, unsubscribe,
    all, levels, token, addresses, dump };
}

const stopToken = (letter) => letter.text.match(/#\/unsubscribe\/(\S+)/)[1];
const toOf = (t) => t.mail.map((m) => m.to.join());

// Collects what the Worker says to its log.
function listen(context) {
  const said = [];
  for (const name of ['log', 'warn', 'error']) context.mock.method(console, name, (...args) => said.push(args.map(String).join(' ')));
  return () => said.join('\n');
}

test('sign-in letters are what they were, byte for byte', async () => {
  const bodies = [];
  globalThis.fetch = async (url, init) => {
    bodies.push([url, init.body, init.headers]);
    return Response.json({});
  };
  const env = { RESEND_API_KEY: 're_test', EMAIL_DELIVERY: 'all' };
  for (const kind of ['register', 'link_email', 'reset', 'exists']) {
    assert.equal(await sendMail(env, { to: 'a@example.test', kind, link: 'https://app.test/#/x', idempotencyKey: 'k' }), 'sent');
  }
  const head = '{"from":"TankPulse <onboarding@resend.dev>","to":["a@example.test"],"subject":';
  const link = '<p><a href=\\"https://app.test/#/x\\">https://app.test/#/x</a></p>';
  const until = '\\n\\nПосилання діє 30 хвилин і працює один раз.';
  const ignore = '\\n\\nЯкщо це були не ви, просто проігноруйте лист.';
  const letter = (subject, intro, expiry) => `${head}"${subject}","text":"${intro}\\n\\nhttps://app.test/#/x`
    + `${expiry ? until : ''}${ignore}","html":"<p>${intro}</p>${link}`
    + `${expiry ? '<p>Посилання діє 30 хвилин і працює один раз.</p>' : ''}<p>Якщо це були не ви, просто проігноруйте лист.</p>"}`;
  assert.deepEqual(bodies.map((b) => b[1]), [
    letter('Підтвердіть адресу для TankPulse', 'Щоб завершити реєстрацію в TankPulse, відкрийте посилання та встановіть пароль.', true),
    letter('Підтвердіть додавання адреси в TankPulse', 'Щоб додати цю адресу як спосіб входу до свого профілю TankPulse, відкрийте посилання.', true),
    letter('Відновлення пароля TankPulse', 'Щоб встановити новий пароль TankPulse, відкрийте посилання. Після зміни всі сесії буде завершено.', true),
    letter('Вхід до TankPulse', 'Хтось намагався зареєструвати або додати цю адресу, але вона вже використовується. Увійдіть або відновіть пароль за посиланням.', false),
  ]);
  for (const [url, , headers] of bodies) {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.deepEqual(headers, { Authorization: 'Bearer re_test', 'Content-Type': 'application/json', 'Idempotency-Key': 'k' });
  }
});

test('one letter per new alert, with no name, no event and a way out', async () => {
  const w = await world();
  const ann = await w.add('Ann', { mail: true, level: { requests: 'mail', accepted: 'mail', joined: 'mail' } });
  const bob = await w.add('Bob', { mail: true, level: { requests: 'mail', accepted: 'mail' } });
  assert.equal((await w.send(ann, bob)).status, 201);
  assert.deepEqual(toOf(w.t), [bob.address]);
  assert.equal((await w.accept(bob, ann)).status, 200);
  assert.deepEqual(toOf(w.t), [bob.address, ann.address]);
  const neu = await w.add('Neu', { age: 1 });
  w.t.db.prepare("INSERT INTO players (account_id, nickname, active, added_at) VALUES (77, 'n', 1, 1)").run();
  await w.t.env.DB.batch(userStore(w.t.env).linkGame(neu.userId, { region: 'eu', accountId: 77, nickname: 'n' }));
  assert.equal((await w.send(neu, ann, await w.linkOf(ann))).status, 201);
  assert.deepEqual(toOf(w.t), [bob.address, ann.address, ann.address]);
  assert.equal(w.all('SELECT kind FROM notifications WHERE actor_id = ?', neu.userId)[0].kind, 'invite_joined');

  const [first, ...rest] = w.t.mail;
  assert.equal(first.subject, 'TankPulse: нове сповіщення');
  assert.ok(first.text.startsWith(`У вас нове сповіщення.\n\n${origin}/#/me/notifications\n\n`));
  assert.ok(first.text.endsWith(`Не хочете таких листів? ${origin}/#/unsubscribe/${w.token(bob)}`));
  assert.deepEqual(first.headers, {
    'List-Unsubscribe': `<${origin}/api/mail/unsubscribe?t=${w.token(bob)}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  });
  // The same text for every kind, but for the link out: no name, no nickname, no event.
  for (const letter of rest) assert.equal(letter.text.replace(stopToken(letter), stopToken(first)), first.text);
  for (const letter of w.t.mail) {
    assert.doesNotMatch(letter.subject + letter.text + letter.html, /Ann|Bob|Neu|друз|запит|запрош/i);
  }
  assert.equal(new Set(w.t.mail.map((m) => m.key)).size, 3);
  assert.equal(w.all('SELECT count(*) n FROM notifications WHERE mailed_at IS NOT NULL')[0].n, 3);
});

test('a letter needs every condition, and then none is claimed', async () => {
  const w = await world({ ...ON, EMAIL_DELIVERY: undefined, EMAIL_ALLOWLIST: '' });
  const sender = await w.add('Ann');
  const claimed = () => w.all('SELECT count(*) n FROM notifications WHERE mailed_at IS NOT NULL')[0].n;
  const allow = (...people) => { w.t.env.EMAIL_ALLOWLIST = people.map((p) => p.address).join(); };
  const tries = async (name, prepare, options = { mail: true, level: { requests: 'mail' } }) => {
    const who = await w.add(name, options);
    allow(who);
    const undo = await prepare(who);
    assert.equal((await w.send(sender, who)).status, 201, name);
    undo?.();
  };
  const env = (key, value) => () => { const before = w.t.env[key]; w.t.env[key] = value; return () => { w.t.env[key] = before; }; };
  await tries('Switch', env('NOTIFY_MAIL', undefined));
  await tries('Nokey', env('RESEND_API_KEY', undefined));
  await tries('Refused', env('EMAIL_ALLOWLIST', ''));
  await tries('Site', () => {}, { mail: true });
  await tries('Off', () => {}, { mail: true, level: { requests: 'off' } });
  await tries('Otherkind', () => {}, { mail: true, level: { accepted: 'mail', joined: 'mail' } });
  await tries('Disabled', (who) => {
    w.t.db.prepare('UPDATE auth_identities SET disabled_at = 1 WHERE id = ?').run('mail-' + who.name);
  });
  assert.deepEqual([w.t.mail.length, claimed()], [0, 0]);
  assert.equal(w.all("SELECT count(*) n FROM auth_limits WHERE hits > 0")[0].n > 0, true);
  await tries('All', () => {});
  assert.deepEqual([w.t.mail.length, claimed()], [1, 1]);
});

test('a silent repeat of a request sends nothing, a repeat after 30 days does', async () => {
  const w = await world({ ...ON, NOTIFY_MAIL: undefined });
  const ann = await w.add('Ann');
  const bob = await w.add('Bob', { mail: true });
  // The alert is raised while letters are off.
  await w.send(ann, bob);
  w.t.env.NOTIFY_MAIL = 'enabled';
  await w.patch(bob, { requests: 'mail' });
  const again = async () => {
    await w.cancel(ann, bob);
    assert.equal((await w.send(ann, bob)).status, 201);
  };
  const older = (days) => w.t.db.prepare('UPDATE notifications SET raised_at = raised_at - ?').run(days * DAY);
  older(1);
  await again();
  assert.equal(w.t.mail.length, 0);
  older(30);
  await again();
  assert.equal(w.t.mail.length, 1);
  older(1);
  await again();
  assert.equal(w.t.mail.length, 1);
});

test('a consent given again and again is one letter in 30 days, the alert stays on the site', async () => {
  const w = await world();
  const a = await w.add('Aster', { mail: true, level: { accepted: 'mail' } });
  const b = await w.add('Birch');
  const round = async () => {
    await w.send(a, b);
    await w.accept(b, a);
    assert.equal((await w.json(a, 'GET', 'social/summary')).unread, 1);
    await w.call(b, 'DELETE', 'friends/' + a.publicId);
  };
  const later = (days) => w.t.db.prepare('UPDATE notifications SET raised_at = raised_at - ?1, mailed_at = mailed_at - ?1').run(days * DAY);
  await round();
  await round();
  for (const days of [1, 28]) {
    later(days);
    await round();
    assert.equal(w.t.mail.length, 1);
  }
  later(2);
  await round();
  assert.equal(w.t.mail.length, 2);
});

test('letters are not offered without the key of the provider', async () => {
  const w = await world();
  const a = await w.add('Aster', { mail: true });
  assert.equal((await w.json(a, 'GET', 'notifications/settings')).mail, 'ready');
  delete w.t.env.RESEND_API_KEY;
  assert.equal((await w.json(a, 'GET', 'notifications/settings')).mail, 'off');
  assert.equal((await w.patch(a, { requests: 'mail' })).status, 403);
});

test('consent to letters does not pass to the second address', async () => {
  const w = await world();
  const a = await w.add('Aster', { mail: true, level: { requests: 'mail' } });
  const second = (at) => w.t.db.prepare(`INSERT INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at,password_hash)
    VALUES ('second',?,'email','local','second@example.test',1,?,'x')`).run(a.userId, at);
  // The younger one gets no letters: without it nothing changes.
  second(5);
  w.t.db.prepare("DELETE FROM auth_identities WHERE id = 'second'").run();
  assert.equal(w.levels(a).requests, 'mail');
  second(5);
  w.t.db.prepare("DELETE FROM auth_identities WHERE id = 'mail-Aster'").run();
  assert.equal(w.levels(a).requests, 'site');
});

test('other spellings of a mailbox are no address for an invitation', async () => {
  const w = await world();
  const a = await w.add('Aster');
  await w.linkOf(a);
  for (const local of ['"victim"', '"vic\\tim"', '(1)victim', 'victim(1)', 'x,victim', 'x<victim', 'x;victim', 'a:victim', '[victim]', 'victim%host', 'host!victim']) {
    const res = await w.invite(a, local + '@example.test');
    assert.deepEqual([res.status, res.text], [400, '{"error":"invalid_email"}'], local);
  }
  assert.deepEqual([w.t.mail.length, w.addresses().length], [0, 0]);
  assert.equal((await w.invite(a, "o'neil+x@example.test")).status, 202);
});

test('five letters a day to a person and twenty to everybody; a failed letter is not repeated', async (context) => {
  const said = listen(context);
  const w = await world();
  const bob = await w.add('Bob', { mail: true, level: { requests: 'mail' } });
  const senders = [];
  for (let i = 0; i < 6; i++) senders.push(await w.add('S' + i));
  for (const who of senders) assert.equal((await w.send(who, bob)).status, 201);
  assert.equal(w.t.mail.length, 5);
  assert.equal(w.all('SELECT count(*) n FROM notifications WHERE mailed_at IS NULL')[0].n, 1);

  for (let i = 0; i < 16; i++) {
    const who = await w.add('R' + i, { mail: true, level: { requests: 'mail' } });
    assert.equal((await w.send(senders[0], who)).status, 201);
  }
  assert.equal(w.t.mail.length, 20);

  // The next day, with a provider that fails.
  w.t.db.prepare('UPDATE auth_limits SET window_start = window_start - ?').run(2 * DAY);
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => { calls++; return new Response('no', { status: 500 }); };
  const late = await w.add('Late', { mail: true, level: { requests: 'mail' } });
  assert.equal((await w.send(senders[0], late)).status, 201);
  assert.equal(calls, 1);
  globalThis.fetch = real;
  await w.cancel(senders[0], late);
  await w.send(senders[0], late);
  assert.deepEqual([calls, w.t.mail.length], [1, 20]);
  assert.match(said(), /notification letter not delivered/);
  assert.ok(!said().includes('@') && !said().includes(w.token(late)));
});

test('the answer does not wait for the letter and is the same whether one leaves', async () => {
  const w = await world();
  const ann = await w.add('Ann');
  const mail = await w.add('Mail', { mail: true, level: { requests: 'mail' } });
  const site = await w.add('Site');
  // The work after the answer gets stuck at its first read.
  let release;
  const stuck = new Promise((done) => { release = done; });
  const { DB } = w.t.env;
  const statements = [];
  w.t.env.DB = { ...DB, prepare: (sql) => {
    statements.push(sql);
    const real = DB.prepare(sql);
    if (!sql.includes('unsubscribe_token AS token')) return real;
    return { bind: (...args) => ({ first: async () => { await stuck; return real.bind(...args).first(); } }) };
  } };
  const work = [];
  const ctx = { waitUntil: (promise) => work.push(promise) };
  const seen = [];
  for (const who of [mail, site]) {
    statements.length = 0;
    const res = await w.call(ann, 'POST', 'friend-requests', { to: who.publicId }, { ctx });
    seen.push([res.status, res.text, statements.length]);
  }
  assert.deepEqual(seen[0], seen[1]);
  assert.equal(w.t.mail.length, 0);
  release();
  await Promise.all(work);
  assert.deepEqual(toOf(w.t), [mail.address]);
});

test('unsubscribe: GET changes nothing, POST turns every letter off without a session', async (context) => {
  const said = listen(context);
  const w = await world();
  const bob = await w.add('Bob', { mail: true, level: { requests: 'mail', accepted: 'mail', joined: 'off' } });
  const token = w.token(bob);
  const before = w.dump();
  const got = await w.request('/api/mail/unsubscribe?t=' + token);
  assert.deepEqual([got.status, got.headers.get('Location'), got.headers.get('Referrer-Policy'), got.headers.get('Cache-Control')],
    [303, `/#/unsubscribe/${token}`, 'no-referrer', 'private, no-store']);
  assert.equal((await w.request('/api/mail/unsubscribe?t=//evil.test')).headers.get('Location'), '/#/unsubscribe/-');
  assert.equal(w.dump(), before);

  // The switches are off, the body is that of a mail program, there is no Origin, cookie or CSRF.
  Object.assign(w.t.env, { NOTIFY_MAIL: undefined, INVITE_MAIL: undefined, INVITE_KEYS: undefined });
  const post = await w.unsubscribe(token, { raw: 'List-Unsubscribe=One-Click',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  assert.deepEqual([post.status, post.text, post.headers.get('Set-Cookie'), post.headers.get('Location')], [200, '', null, null]);
  assert.deepEqual(w.levels(bob), { requests: 'site', accepted: 'site', joined: 'off' });
  const audits = () => w.all("SELECT actor_id FROM audit_logs WHERE action = 'unsubscribe'");
  assert.deepEqual(audits(), [{ actor_id: bob.userId }]);
  // The page sends the token in the body. A repeat changes nothing more.
  const page = await w.request('/api/mail/unsubscribe', { method: 'POST', body: { t: token } });
  assert.deepEqual([page.status, page.text], [200, '']);
  assert.equal(audits().length, 1);
  // A token of nobody answers the same, and writes nothing about anybody.
  const unknown = await w.unsubscribe('0'.repeat(64));
  assert.deepEqual([unknown.status, unknown.text], [200, '']);
  assert.deepEqual(w.levels(bob), { requests: 'site', accepted: 'site', joined: 'off' });
  for (const bad of ['', 'x', token.slice(1), token.toUpperCase(), token + '0', 'i1.' + token]) {
    const res = await w.unsubscribe(encodeURIComponent(bad));
    assert.deepEqual([res.status, res.text], [400, '{"error":"invalid_token"}'], bad);
  }
  assert.equal((await w.request('/api/mail/unsubscribe', { method: 'POST' })).status, 400);
  assert.equal((await w.request('/api/mail/unsubscribe?t=' + token, { method: 'DELETE' })).status, 405);
  assert.ok(!JSON.stringify(w.all('SELECT * FROM audit_logs')).includes(token));
  assert.ok(!said().includes(token));
});

test('unsubscribe has a limit by the address of the caller', async () => {
  const w = await world();
  const [max] = LIMITS['unsubscribe:ip'];
  for (let i = 0; i < max; i++) assert.equal((await w.unsubscribe('0'.repeat(64))).status, 200);
  assert.equal((await w.unsubscribe('0'.repeat(64))).status, 429);
  assert.equal((await w.unsubscribe('0'.repeat(64), { ip: '203.0.113.10' })).status, 200);
});

test('unsubscribe is not there without the user core, and a failure names no token', async (context) => {
  const w = await world();
  const said = listen(context);
  w.t.env.DB = { prepare: () => { throw new Error('broken ' + '1'.repeat(64)); } };
  const res = await w.unsubscribe('1'.repeat(64));
  assert.deepEqual([res.status, res.text], [503, '{"error":"unavailable"}']);
  assert.ok(!said().includes('1'.repeat(64)));
  w.t.env.USER_CORE = undefined;
  assert.equal((await w.unsubscribe('1'.repeat(64))).status, 404);
});

test('removing the address turns letters into the site, through the real route', async () => {
  const w = await world();
  const bob = await w.add('Bob', { mail: true, level: { requests: 'mail', accepted: 'mail', joined: 'off' } });
  const res = await w.request('/api/auth/identities/remove', { who: bob, method: 'POST', body: { id: 'mail-Bob' } });
  assert.equal(res.status, 200, res.text);
  assert.deepEqual(w.levels(bob), { requests: 'site', accepted: 'site', joined: 'off' });
});

test('invitations by letter are closed without the switch, the keys or the provider', async () => {
  const w = await world();
  const ann = await w.add('Ann');
  await w.linkOf(ann);
  for (const patch of [{ INVITE_MAIL: undefined }, { INVITE_MAIL: 'on' }, { INVITE_KEYS: undefined }, { INVITE_KEYS: 'short' },
    { INVITE_KEYS: `${KEY_A},short` }, { RESEND_API_KEY: undefined }]) {
    const before = { ...w.t.env };
    Object.assign(w.t.env, patch);
    const res = await w.invite(ann, 'x@example.test');
    assert.deepEqual([res.status, res.text], [403, '{"error":"email_unavailable"}'], JSON.stringify(patch));
    assert.equal((await w.json(ann, 'GET', 'invites')).mail, 'off');
    Object.assign(w.t.env, before);
  }
  assert.equal((await w.json(ann, 'GET', 'invites')).mail, 'ready');
  assert.deepEqual([w.t.mail.length, w.addresses()], [0, []]);
});

test('invitations need a link that works, a session, CSRF and an address as at registration', async () => {
  const w = await world();
  const ann = await w.add('Ann');
  const set = (column, value) => w.t.db.prepare(`UPDATE user_social_settings SET ${column} = ? WHERE user_id = ?`).run(value, ann.userId);
  const answer = async () => {
    const res = await w.invite(ann, 'x@example.test');
    return `${res.status} ${res.text}`;
  };
  assert.equal(await answer(), '409 {"error":"link_required"}');
  await w.linkOf(ann);
  set('discoverability', 'hidden');
  assert.equal(await answer(), '409 {"error":"link_required"}');
  set('discoverability', 'code');
  set('request_policy', 'nobody');
  assert.equal(await answer(), '409 {"error":"link_required"}');
  set('request_policy', 'everyone');
  for (const email of ['', 'x', 'x@y', 'a b@example.test', 'x@example.test,y@example.test', 7, null]) {
    const res = await w.invite(ann, email);
    assert.deepEqual([res.status, res.text], [400, '{"error":"invalid_email"}'], String(email));
  }
  assert.equal((await w.call(ann, 'POST', 'invites/mail', { email: 'x@example.test', name: 'x' })).status, 400);
  assert.equal((await w.request('/api/me/invites/mail', { method: 'POST', body: { email: 'x@example.test' },
    headers: { Origin: origin } })).status, 401);
  assert.equal((await w.invite(ann, 'x@example.test', { headers: {} })).status, 202);
  assert.equal((await w.invite({ ...ann, csrf: 'no' }, 'x@example.test')).status, 403);
});

test('an invitation letter: the link of the sender, no name, a way to refuse, the address nowhere', async (context) => {
  const said = listen(context);
  const w = await world();
  const ann = await w.add('Ann');
  const code = await w.linkOf(ann);
  const res = await w.invite(ann, ' Some.One+tag@Example.test ');
  assert.deepEqual([res.status, res.text], [202, '{}']);
  assert.deepEqual(toOf(w.t), ['some.one+tag@example.test']);
  const [letter] = w.t.mail;
  assert.equal(letter.subject, 'Запрошення до TankPulse');
  assert.ok(letter.text.startsWith('Гравець TankPulse запрошує вас.\n\n'));
  assert.ok(letter.text.includes(`${origin}/#/invite/${code}\n\n`));
  const stop = stopToken(letter);
  assert.match(stop, /^i1\.[0-9a-f]{64}\.[A-Za-z0-9_-]{43}$/);
  assert.equal(letter.headers['List-Unsubscribe'], `<${origin}/api/mail/unsubscribe?t=${stop}>`);
  assert.doesNotMatch(letter.subject + letter.text + letter.html, /Ann/);
  assert.equal(w.addresses().length, 1);
  assert.deepEqual(w.all("SELECT actor_id, outcome, reason FROM audit_logs WHERE action = 'mail_invite'"),
    [{ actor_id: ann.userId, outcome: 'ok', reason: null }]);
  for (const text of [w.dump(), said()]) assert.doesNotMatch(text, /some\.?one/i);
});

test('one answer and one path for every address, whatever happens to the letter', async (context) => {
  const w = await world();
  const ann = await w.add('Ann');
  const other = await w.add('Other');
  const registered = await w.add('Reg', { mail: true });
  await w.linkOf(ann);
  await w.linkOf(other);
  await w.invite(other, 'refused@example.test');
  assert.equal((await w.unsubscribe(stopToken(w.t.mail.at(-1)))).status, 200);
  await w.invite(other, 'recent@example.test');
  const { DB } = w.t.env;
  let statements = 0;
  w.t.env.DB = { ...DB, prepare: (sql) => { statements++; return DB.prepare(sql); } };
  const work = [];
  const seen = [];
  const attempt = async (email) => {
    statements = 0;
    const res = await w.invite(ann, email, { ctx: { waitUntil: (p) => work.push(p) } });
    seen.push([res.status, res.text, [...res.headers].join(), statements]);
    await Promise.all(work.splice(0));
  };
  const sent = w.t.mail.length;
  await attempt(registered.address);
  await attempt('nobody@example.test');
  await attempt('refused@example.test');
  await attempt('recent@example.test');
  assert.equal(w.t.mail.length, sent + 2);
  // The limit of everybody is used up: the same answer, and the address is not spent.
  const [max] = LIMITS['invite_mail:global'];
  LIMITS['invite_mail:global'][0] = 4;
  context.after(() => { LIMITS['invite_mail:global'][0] = max; });
  const rows = w.addresses().length;
  await attempt('late@example.test');
  assert.deepEqual([w.t.mail.length, w.addresses().length], [sent + 2, rows]);
  assert.equal(seen.length, 5);
  for (const one of seen) assert.deepEqual(one, seen[0]);
  // Only the own limit of the sender is told: five attempts, whatever came of them.
  assert.deepEqual([(await w.invite(ann, 'six@example.test')).status, (await w.invite(ann, registered.address)).text],
    [429, '{"error":"rate_limited"}']);
});

test('one letter to a mailbox in 90 days over all senders and spellings, then old rows go', async () => {
  const w = await world();
  const senders = [];
  for (let i = 0; i < 2; i++) {
    senders.push(await w.add('S' + i));
    await w.linkOf(senders[i]);
  }
  await w.invite(senders[0], 'a.b+one@gmail.com');
  await w.invite(senders[1], 'ab@googlemail.com');
  await w.invite(senders[1], 'A.B+two@gmail.com');
  assert.equal(w.t.mail.length, 1);
  w.t.db.prepare('UPDATE invite_addresses SET sent_at = sent_at - ?').run(90 * DAY);
  await w.invite(senders[0], 'ab@gmail.com');
  assert.equal(w.t.mail.length, 2);
  w.t.db.prepare('UPDATE invite_addresses SET sent_at = sent_at - ?').run(90 * DAY);
  await w.invite(senders[0], 'other@example.test');
  assert.equal(w.addresses().length, 1);
});

test('fifteen invitation letters a day from everybody', async () => {
  const w = await world();
  for (let i = 0; i < 4; i++) {
    const who = await w.add('S' + i);
    await w.linkOf(who);
    for (let n = 0; n < 5; n++) assert.equal((await w.invite(who, `p${i}-${n}@example.test`)).status, 202);
  }
  assert.deepEqual([w.t.mail.length, w.addresses().length], [15, 15]);
});

test('folding of addresses', () => {
  for (const [from, to] of [['a+b@example.test', 'a@example.test'], ['a.b@example.test', 'a.b@example.test'],
    ['a.b+c@gmail.com', 'ab@gmail.com'], ['a.b@googlemail.com', 'ab@gmail.com'], ['+x@example.test', '+x@example.test'],
    ['...@gmail.com', '...@gmail.com']]) assert.equal(foldAddress(from), to, from);
});

test('a refusal has no end, survives a rotation of keys and works with letters off', async () => {
  const w = await world();
  const ann = await w.add('Ann');
  await w.linkOf(ann);
  await w.invite(ann, 'no@example.test');
  const stop = stopToken(w.t.mail[0]);
  const post = () => w.request('/api/mail/unsubscribe', { method: 'POST', body: { t: stop } });
  w.t.env.INVITE_MAIL = undefined;
  // Without the keys nothing can be checked, and the answer does not claim that it is done.
  w.t.env.INVITE_KEYS = undefined;
  assert.deepEqual([(await post()).status, w.addresses()[0].blocked_at], [503, null]);
  w.t.env.INVITE_KEYS = KEY_B;
  assert.deepEqual([(await post()).status, w.addresses()[0].blocked_at], [400, null]);
  w.t.env.INVITE_KEYS = `${KEY_B},${KEY_A}`;
  const forged = stop.slice(0, -1) + (stop.endsWith('A') ? 'B' : 'A');
  assert.equal((await w.unsubscribe(forged)).status, 400);
  assert.deepEqual([(await post()).status, (await post()).text], [200, '']);
  const [row] = w.addresses();
  assert.ok(row.blocked_at);
  w.t.db.prepare('UPDATE invite_addresses SET sent_at = sent_at - ?, blocked_at = blocked_at - ?').run(900 * DAY, 900 * DAY);
  w.t.env.INVITE_MAIL = 'enabled';
  await w.invite(ann, 'no@example.test');
  await w.invite(ann, 'no+again@example.test');
  assert.equal(w.t.mail.length, 1);
  // The new key writes: a new address gets its hash and its refusal under it.
  await w.invite(ann, 'new@example.test');
  w.t.env.INVITE_KEYS = KEY_B;
  assert.equal((await w.unsubscribe(stopToken(w.t.mail[1]))).status, 200);
  assert.equal(w.addresses().filter((a) => a.blocked_at).length, 2);
});

test('letters nobody asked for never take a place from the letters of signing in', async () => {
  // 100 a day at Resend Free, resetting at midnight UTC like these windows.
  assert.ok(LIMITS['mail:global'][0] + LIMITS['notify_mail:global'][0] + LIMITS['invite_mail:global'][0] <= 95);
  const w = await world();
  const ann = await w.add('Ann');
  const bob = await w.add('Bob', { mail: true, level: { requests: 'mail' } });
  await w.linkOf(ann);
  await w.send(ann, bob);
  await w.invite(ann, 'x@example.test');
  assert.equal(w.t.mail.length, 2);
  const signIn = await counter(w.t.env, 'mail:global', 'all');
  assert.deepEqual(w.all('SELECT hits FROM auth_limits WHERE bucket = ?', signIn.bucket), []);
});

test('with the switches off no route of Phase 08 calls anybody or writes about a letter', async () => {
  const w = await world({ EMAIL_DELIVERY: 'all' });
  const ann = await w.add('Ann', { mail: true });
  const bob = await w.add('Bob', { mail: true });
  // Levels chosen while letters worked stay stored.
  w.t.db.prepare("INSERT INTO notification_settings(user_id, requests, accepted, joined, updated_at) VALUES (?, 'mail', 'mail', 'mail', 1)")
    .run(bob.userId);
  w.t.db.prepare("INSERT INTO notification_settings(user_id, requests, accepted, joined, updated_at) VALUES (?, 'mail', 'mail', 'mail', 1)")
    .run(ann.userId);
  const seen = watchStatements(w.t);
  const code = await w.linkOf(ann);
  const calls = w.t.calls.length;
  assert.equal((await w.send(ann, bob)).status, 201);
  assert.equal((await w.accept(bob, ann)).status, 200);
  for (const [method, path, body] of [['GET', 'social/summary'], ['GET', 'notifications'], ['POST', 'notifications/read', { items: [] }],
    ['GET', 'notifications/settings'], ['PATCH', 'notifications/settings', { requests: 'site' }], ['GET', 'invites'],
    ['POST', 'invites/open', { code }], ['POST', 'invites/mail', { email: 'x@example.test' }], ['DELETE', 'invites/link']]) {
    const res = await w.call(path === 'invites/open' ? bob : ann, method, path, body);
    assert.ok(res.status < 500, path);
  }
  assert.equal(w.t.calls.length, calls);
  assert.equal(w.t.mail.length, 0);
  assert.deepEqual([...seen.statements].filter((sql) => /invite_addresses|mailed_at|unsubscribe_token/.test(sql)), []);
  assert.equal(w.all('SELECT count(*) n FROM notifications WHERE mailed_at IS NOT NULL')[0].n, 0);
});

test('no statement of the letters reads a whole table', async () => {
  const w = await world();
  const ann = await w.add('Ann');
  const bob = await w.add('Bob', { mail: true, level: { requests: 'mail' } });
  await w.linkOf(ann);
  const seen = watchStatements(w.t);
  await w.send(ann, bob);
  await w.invite(ann, 'x@example.test');
  await w.unsubscribe(w.token(bob));
  await w.unsubscribe(stopToken(w.t.mail.at(-1)));
  assert.equal(w.t.mail.length, 2);
  assert.deepEqual(seen.scans(), []);
});

test('staging keeps the way out behind its gate and passes the names on', async () => {
  const w = await world();
  const bob = await w.add('Bob', { mail: true, level: { requests: 'mail' } });
  const env = { ...w.t.env, STAGE: 'phase02', STAGE_KEY: 's'.repeat(32) };
  const post = async (headers) => (await staging.fetch(new Request(`${origin}/api/mail/unsubscribe?t=${w.token(bob)}`,
    { method: 'POST', headers }), env, {})).status;
  // A mail program cannot pass the gate: one click from outside is not testable there.
  assert.equal(await post({}), 404);
  assert.equal(w.levels(bob).requests, 'mail');
  assert.equal(await post({ 'X-Stage-Key': env.STAGE_KEY }), 200);
  assert.equal(w.levels(bob).requests, 'site');
  const res = await staging.fetch(new Request(origin + '/api/me/invites', { headers: { 'X-Stage-Key': env.STAGE_KEY, Cookie: bob.cookie } }), env, {});
  assert.equal((await res.json()).mail, 'ready');
});

test('the button of a mail program works with either form encoding, for both kinds of token', async () => {
  const w = await world();
  const ann = await w.add('Ann');
  const bob = await w.add('Bob', { mail: true, level: { requests: 'mail' } });
  await w.linkOf(ann);
  await w.invite(ann, 'guest@example.test');
  const form = new FormData();
  form.set('List-Unsubscribe', 'One-Click');
  for (const token of [w.token(bob), stopToken(w.t.mail.at(-1))]) {
    for (const raw of [form, new URLSearchParams({ 'List-Unsubscribe': 'One-Click' })]) {
      const res = await w.unsubscribe(token, { raw });
      assert.deepEqual([res.status, res.text], [200, '']);
    }
  }
  assert.equal(w.levels(bob).requests, 'site');
  assert.ok(w.addresses()[0].blocked_at);
});

test('through staging too, the answer to a request does not wait for the provider', async (context) => {
  const w = await world();
  const ann = await w.add('Ann');
  const bob = await w.add('Bob', { mail: true, level: { requests: 'mail' } });
  const real = globalThis.fetch;
  let release, started;
  const stuck = new Promise((done) => { release = done; });
  const sending = new Promise((done) => { started = done; });
  globalThis.fetch = async (...args) => { started(); await stuck; return real(...args); };
  context.after(() => { globalThis.fetch = real; });
  const work = [];
  // Staging never gets EMAIL_DELIVERY: only the listed addresses are written to.
  const env = { ...w.t.env, STAGE: 'phase02', STAGE_KEY: 's'.repeat(32), EMAIL_ALLOWLIST: bob.address };
  const res = await staging.fetch(new Request(origin + '/api/me/friend-requests', {
    method: 'POST',
    headers: { 'X-Stage-Key': env.STAGE_KEY, Cookie: ann.cookie, Origin: origin, 'X-CSRF-Token': ann.csrf,
      'Content-Type': 'application/json', 'CF-Connecting-IP': ann.ip },
    body: JSON.stringify({ to: bob.publicId }),
  }), env, { waitUntil: (promise) => work.push(promise) });
  assert.equal(res.status, 201);
  assert.equal(work.length > 0, true);
  await sending;
  assert.equal(w.t.mail.length, 0);
  release();
  await Promise.all(work);
  assert.equal(w.t.mail.length, 1);
});
