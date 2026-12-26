// Phase 11.4: the suspended person. Sign-in that gives a pass instead of a session, the two routes of
// the pass, the reset of a forgotten password and the end of a term, through the real Worker and SQL.
// Google, WG and mail are local doubles.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';
import stagingWorker from '../staging/index.js';
import { cleanupModeration } from '../worker/src/auth/guard.js';
import { hashPassword } from '../worker/src/auth/password.js';
import { STAFF_ROUTES } from '../worker/src/auth/staff.js';
import { PASS } from '../worker/src/auth/suspended.js';
import { userStore } from '../worker/src/users.js';
import { deriveKey, googleFlow, origin, owner, setup, wgFlow } from './harness.mjs';
import {
  DAY, answered, bytes, call, caseOf, fill, friendship, hits, login, now, person, report, sanctionsOf,
  statusOf, world,
} from './report-world.mjs';

const PASSWORD = 'correct horse battery';
const actioned = (rule, ...measures) => ({ outcome: 'actioned', rule, measures: measures.map(([kind, days]) => ({ kind, days })) });

async function withEmail(w, who, email = `${who.name.toLowerCase()}@example.test`) {
  const key = await deriveKey(email, PASSWORD);
  await w.t.env.DB.batch(userStore(w.t.env).addIdentity(who.userId,
    { provider: 'email', email, passwordHash: await hashPassword(w.t.env, key) }));
  return Object.assign(who, { email, key });
}

// A request with exactly the cookies given; returns what the answer set.
async function send(w, path, { method = 'GET', body, cookie, headers = {}, env = w.t.env, entry = worker } = {}) {
  const h = { 'CF-Connecting-IP': '203.0.113.20', ...(method !== 'GET' && { Origin: origin }), ...(cookie && { Cookie: cookie }),
    ...(body && { 'Content-Type': 'application/json' }), ...headers };
  for (const [k, v] of Object.entries(h)) if (v === null || v === undefined) delete h[k];
  const res = await entry.fetch(new Request(origin + path, { method, headers: h, body: body && JSON.stringify(body) }), env, {});
  const text = await res.text();
  const set = res.headers.getSetCookie();
  const passed = set.find((c) => c.startsWith(PASS + '=') && !c.includes('Max-Age=0'));
  return { status: res.status, text, headers: [...res.headers], set, pass: passed?.split(';')[0],
    json: text && text.startsWith('{') ? JSON.parse(text) : null };
}
const signIn = (w, who, options = {}) => send(w, '/api/auth/login',
  { method: 'POST', body: { email: who.email, key: options.key ?? who.key }, ...options });
const view = (w, pass, options) => send(w, '/api/suspended', { cookie: pass, ...options });
async function ask(w, pass, text = 'Not fair', options = {}) {
  const seen = (await view(w, pass)).json;
  const code = 'code' in options ? options.code : seen?.sanction?.code;
  return send(w, '/api/suspended/appeal', { method: 'POST', cookie: pass, body: { code, text }, ...options,
    headers: { 'X-CSRF-Token': seen?.csrf, ...options.headers } });
}
// Leaving the page, as its button does.
async function leave(w, pass, options = {}) {
  const csrf = (await view(w, pass)).json?.csrf;
  return send(w, '/api/suspended', { method: 'DELETE', cookie: pass, ...options,
    headers: { 'X-CSRF-Token': csrf, ...options.headers } });
}

// A moderator's suspension of `days` through a case with one report: the table gives one with a
// decision for the third time under rule 1.
async function blocked(w, who, days = 7, rule = 1) {
  for (const [i, offence] of ['earlier-01', 'earlier-02'].entries()) {
    w.t.db.prepare(`INSERT INTO sanctions(user_id,kind,rule,offence,step,by_role,created_by,created_at,closed_at,outcome)
      VALUES (?1,'warning',1,?2,?3,'admin',?4,?5,?5,'done')`).run(who.userId, offence, i + 1, w.admin.userId, now());
  }
  const reporter = await person(w, `Reporter-${crypto.randomUUID().slice(0, 8)}`);
  answered(await report(w, reporter, who, { rule }), 202);
  await login(w, w.mod);
  const c = caseOf(w, who);
  answered(await call(w, w.mod, 'POST', `/api/staff/cases/${c.code}/decision`, { version: c.version, ...actioned(rule, ['suspension', days]) }), 200);
  assert.equal(statusOf(w, who), 'suspended');
  return sanctionsOf(w, who).at(-1);
}
const sessionsOf = (w, who) => w.t.db.prepare('SELECT count(*) n FROM sessions WHERE user_id = ? AND revoked_at IS NULL').get(who.userId).n;
const passes = (w) => w.t.db.prepare('SELECT count(*) n FROM suspended_visits').get().n;

test('a wrong password says the same about everybody, and a status set by hand or no MODERATION stays as before', async (ctx) => {
  const w = await world(ctx);
  const [active, held, byHand] = [await withEmail(w, await person(w, 'Active')), await withEmail(w, await person(w, 'Held')),
    await withEmail(w, await person(w, 'ByHand'))];
  await blocked(w, held);
  w.t.db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(byHand.userId);
  const wrong = await deriveKey(owner, 'something else entirely');
  const unknown = await signIn(w, { email: 'nobody@example.test', key: wrong });
  assert.equal(unknown.status, 401);
  for (const who of [active, held, byHand]) {
    const res = await signIn(w, who, { key: wrong });
    assert.equal(bytes(res), bytes(unknown), who.name);
    assert.deepEqual(res.set, []);
    assert.equal(await hits(w, 'login:email', who.email), 1, who.name);
    assert.deepEqual(w.t.db.prepare("SELECT outcome, reason FROM audit_logs WHERE action = 'login' AND actor_id = ?").all(who.userId)
      .map((r) => [r.outcome, r.reason]), [['denied', 'credentials']]);
  }
  // The right password: by hand nothing changes, and without the switch nobody is told about a suspension.
  assert.equal(bytes(await signIn(w, byHand)), bytes(unknown));
  assert.equal(bytes(await signIn(w, held, { env: { ...w.t.env, MODERATION: 'disabled' } })), bytes(unknown));
  assert.equal(passes(w), 0);
});

test('the right password gives a pass and no session, and it opens the reason, the term and the appeal', async (ctx) => {
  const w = await world(ctx);
  const target = await withEmail(w, await person(w, 'Target'));
  const other = await withEmail(w, await person(w, 'Other'));
  const friend = await person(w, 'Friend');
  friendship(w, target, friend);
  const sanction = await blocked(w, target);
  const ownSession = await signIn(w, other); // the browser holds somebody's session
  const cookie = ownSession.set[0].split(';')[0];
  const res = await signIn(w, target, { cookie });
  answered(res, 403, { error: 'suspended' });
  assert.equal(res.set.length, 2);
  assert.match(res.set[0], /^__Host-tankpulse=; .*Max-Age=0$/);
  assert.match(res.set[1], new RegExp(`^${PASS}=[A-Za-z0-9_-]{43}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=1800$`));
  assert.equal(sessionsOf(w, target), 0);
  assert.equal(sessionsOf(w, other), 1); // only the one made by person(); the browser's was closed
  assert.ok(!JSON.stringify(w.t.db.prepare('SELECT * FROM suspended_visits').all()).includes(res.pass.split('=')[1]));
  assert.equal(await hits(w, 'login_ok:user', [target.userId, '203.0.113.20',
    w.t.db.prepare("SELECT password_hash h FROM auth_identities WHERE user_id = ? AND provider = 'email'").get(target.userId).h].join('|')), 1);

  const shown = answered(await view(w, res.pass), 200);
  assert.deepEqual(Object.keys(shown.json), ['csrf', 'sanction']);
  assert.deepEqual(shown.json.sanction, { code: sanction.code, kind: 'suspension', rule: 1, step: 3, created_at: sanction.created_at,
    ends_at: sanction.ends_at, state: 'active', final: false, can_appeal: true, appeal: null });
  assert.ok(shown.headers.some(([k, v]) => k === 'cache-control' && v === 'private, no-store'));
  for (const secret of [target.userId, target.publicId, w.mod.userId, w.mod.publicId, 'Moderator', 'Reporter-', target.email]) {
    assert.ok(!shown.text.includes(secret), secret);
  }

  for (const text of ['', ' ', 'x'.repeat(1001), 5, null, 'a\0b', '\ud800']) answered(await ask(w, res.pass, text), 400, { error: 'bad_request' });
  answered(await ask(w, res.pass, 'ok', { headers: { Origin: 'https://evil.test' } }), 403);
  answered(await ask(w, res.pass, 'ok', { headers: { Origin: null } }), 403);
  answered(await ask(w, res.pass, 'ok', { headers: { 'X-CSRF-Token': 'wrong' } }), 403);
  answered(await ask(w, res.pass, 'ok', { headers: { 'X-CSRF-Token': null } }), 403);
  assert.equal(w.t.db.prepare('SELECT count(*) n FROM appeals').get().n, 0);
  answered(await ask(w, res.pass, ' Not fair '), 200, { ok: true });
  assert.equal(w.t.db.prepare('SELECT text FROM appeals').get().text, 'Not fair');
  answered(await ask(w, res.pass), 409, { error: 'appeal_closed' });
  const after = (await view(w, res.pass)).json.sanction;
  assert.deepEqual([after.can_appeal, after.appeal.answer], [false, null]);

  // The full circle: the administrator lifts it on appeal, the pass says so, sign-in works and the
  // friend is there again.
  await login(w, w.admin);
  answered(await call(w, w.admin, 'POST', `/api/staff/appeals/${sanction.code}/decision`, { outcome: 'lifted' }), 200);
  assert.equal(statusOf(w, target), 'active');
  assert.deepEqual((await view(w, res.pass)).json.ended, true);
  answered(await ask(w, res.pass, 'why', { code: sanction.code }), 409, { error: 'appeal_closed' });
  assert.equal(sessionsOf(w, target), 0); // the pass never becomes a session
  const back = await signIn(w, target, { cookie: res.pass });
  answered(back, 200, { ok: true });
  assert.ok(back.set.some((c) => c.startsWith(PASS + '=;') && c.includes('Max-Age=0')));
  const list = await send(w, '/api/me/friends', { cookie: back.set[0].split(';')[0] });
  assert.deepEqual(list.json.friends.map((f) => f.person.name), ['Friend']);
});

test('a pass opens nothing else, and a session opens nothing of the pass', async (ctx) => {
  const w = await world(ctx);
  const target = await withEmail(w, await person(w, 'Target'));
  await blocked(w, target);
  const { pass } = await signIn(w, target);
  const forged = pass.replace(PASS, '__Host-tankpulse');
  const paths = [['GET', '/api/auth/me'], ['GET', '/api/auth/session'], ['GET', '/api/me/moderation'], ['GET', '/api/me/profile'],
    ['POST', '/api/me/reports'], ['GET', '/api/staff/cases'], ['GET', '/api/staff/appeals'], ['GET', '/api/staff/log'],
    ['POST', '/api/staff/people/search'], ['POST', '/api/auth/logout-all'], ['POST', '/api/auth/password/change']];
  for (const [method, path] of paths) {
    const none = await send(w, path, { method, body: method === 'POST' ? {} : undefined });
    for (const cookie of [pass, forged]) {
      assert.equal(bytes(await send(w, path, { method, cookie, body: method === 'POST' ? {} : undefined })), bytes(none), path);
    }
  }
  for (const { method, path: pattern } of STAFF_ROUTES) {
    const path = pattern.replace(':code', '0123456789').replace(':n', '1').replace(':id', target.publicId);
    const options = { method, body: method === 'GET' ? undefined : {} };
    const none = await send(w, path, options);
    assert.equal(none.status, 404, path);
    for (const cookie of [pass, forged]) assert.equal(bytes(await send(w, path, { ...options, cookie })), bytes(none), method + path);
  }
  const session = (await login(w, w.mod)).cookie;
  for (const cookie of [undefined, session, session.replace('__Host-tankpulse', PASS), `${PASS}=x`, `${pass}; ${pass}`, `${PASS}=${'A'.repeat(43)}`]) {
    answered(await view(w, cookie), 401, { error: 'login_required' });
    answered(await send(w, '/api/suspended/appeal', { method: 'POST', cookie, body: { text: 'x' } }), 401);
  }
  answered(await view(w, pass, { headers: { 'Sec-Fetch-Site': 'cross-site' } }), 403);
  answered(await send(w, '/api/suspended', { method: 'POST', cookie: pass }), 405);
  answered(await send(w, '/api/suspended/appeal', { cookie: pass }), 405);
  answered(await send(w, '/api/suspended/more', { cookie: pass }), 404, { error: 'not_found' });
  for (const env of [{ ...w.t.env, MODERATION: 'disabled' }, { ...w.t.env, AUTH_SESSIONS: 'disabled' }]) {
    answered(await view(w, pass, { env }), 404, { error: 'not_found' });
    answered(await send(w, '/api/suspended/appeal', { method: 'POST', cookie: pass, env, body: { text: 'x' } }), 404);
  }
  // Staging hands the route and the switch on.
  const env = { ...w.t.env, STAGE: 'phase02', STAGE_KEY: 's'.repeat(32) };
  answered(await view(w, pass, { env, entry: stagingWorker, headers: { 'X-Stage-Key': env.STAGE_KEY } }), 200);
  w.time.pass(1801);
  answered(await view(w, pass), 401, { error: 'login_required' });
  assert.equal(passes(w), 1);
  await cleanupModeration(w.t.env);
  assert.equal(passes(w), 0);
});

test('an appeal names the sanction it was written under', async (ctx) => {
  const w = await world(ctx);
  const target = await withEmail(w, await person(w, 'Target'));
  const other = await withEmail(w, await person(w, 'Other'));
  const [mine, theirs] = [await blocked(w, target), await blocked(w, other)];
  const { pass } = await signIn(w, target);
  for (const code of [undefined, null, 5, '', 'x', [mine.code]]) answered(await ask(w, pass, 'why', { code }), 400, { error: 'bad_request' });
  answered(await ask(w, pass, 'why', { code: theirs.code }), 409, { error: 'appeal_closed' });
  assert.equal(w.t.db.prepare('SELECT count(*) n FROM appeals').get().n, 0);
  assert.equal(await hits(w, 'appeal:user', target.userId), 0);
  answered(await ask(w, pass, 'why', { code: mine.code }), 200, { ok: true });
});

test('leaving removes this pass only and clears its cookie', async (ctx) => {
  const w = await world(ctx);
  const target = await withEmail(w, await person(w, 'Target'));
  await blocked(w, target);
  const [first, second] = [(await signIn(w, target)).pass, (await signIn(w, target)).pass];
  const cleared = (res) => assert.deepEqual(res.set.map((c) => c.replace(/=.*Max-Age/, '= Max-Age')), [`${PASS}= Max-Age=0`]);
  for (const headers of [{ Origin: 'https://evil.test' }, { Origin: null }, { 'X-CSRF-Token': 'wrong' }, { 'X-CSRF-Token': null }]) {
    const res = await leave(w, first, { headers });
    answered(res, 403, { error: 'forbidden' });
    assert.deepEqual(res.set, []);
  }
  assert.equal(passes(w), 2);
  const left = await leave(w, first);
  answered(left, 200, { ok: true });
  cleared(left);
  assert.equal(passes(w), 1);
  answered(await view(w, first), 401);
  answered(await view(w, second), 200);
  // Also without a live pass the browser loses the cookie.
  for (const cookie of [first, undefined]) {
    const res = await send(w, '/api/suspended', { method: 'DELETE', cookie });
    answered(res, 401, { error: 'login_required' });
    cleared(res);
  }
  assert.deepEqual((await view(w, first)).set, []);
  answered(await send(w, '/api/suspended/appeal', { method: 'DELETE', cookie: second }), 405);
  // Staging hands the method on.
  const env = { ...w.t.env, STAGE: 'phase02', STAGE_KEY: 's'.repeat(32) };
  answered(await leave(w, second, { env, entry: stagingWorker, headers: { 'X-Stage-Key': env.STAGE_KEY } }), 200, { ok: true });
  assert.equal(passes(w), 0);
});

test('one person holds three passes at most, and the appeals of a day are counted as ever', async (ctx) => {
  const w = await world(ctx);
  const target = await withEmail(w, await person(w, 'Target'));
  await blocked(w, target);
  const got = [];
  for (let i = 0; i < 5; i++) {
    got.push((await signIn(w, target)).pass);
    w.time.pass(1);
  }
  assert.equal(passes(w), 3);
  assert.deepEqual(await Promise.all(got.map(async (p) => (await view(w, p)).status)), [401, 401, 200, 200, 200]);
  await fill(w, 'appeal:user', target.userId);
  answered(await ask(w, got[4]), 429, { error: 'rate_limited' });
  // The limit of sign-ins with the right password holds for a pass too.
  const hash = w.t.db.prepare("SELECT password_hash h FROM auth_identities WHERE user_id = ? AND provider = 'email'").get(target.userId).h;
  await fill(w, 'login_ok:user', [target.userId, '203.0.113.20', hash].join('|'));
  answered(await signIn(w, target), 429, { error: 'rate_limited' });
});

test('what an administrator decided is final for the pass as for a session', async (ctx) => {
  const w = await world(ctx);
  const target = await withEmail(w, await person(w, 'Target'));
  answered(await call(w, w.admin, 'POST', `/api/staff/people/${target.publicId}/sanctions`,
    { rule: 4, measures: [{ kind: 'suspension', days: null }], seen: null }), 200);
  const { pass } = await signIn(w, target);
  const { sanction } = (await view(w, pass)).json;
  assert.deepEqual([sanction.final, sanction.can_appeal, sanction.ends_at, sanction.state], [true, false, null, 'active']);
  answered(await ask(w, pass), 409, { error: 'decision_final' });
});

test('a term that is over ends at sign-in, also twice at once and against a new suspension', async (ctx) => {
  const w = await world(ctx);
  const target = await withEmail(w, await person(w, 'Target'));
  const sanction = await blocked(w, target);
  const { pass } = await signIn(w, target);
  w.time.pass(8 * DAY);
  const both = await Promise.all([signIn(w, target), signIn(w, target)]);
  assert.deepEqual(both.map((r) => r.status), [200, 200], both.map((r) => r.text).join());
  assert.equal(statusOf(w, target), 'active');
  assert.equal(sanctionsOf(w, target).at(-1).outcome, 'expired');
  answered(await view(w, pass), 401); // half an hour is long over
  assert.equal(w.t.db.prepare("SELECT count(*) n FROM moderation_log WHERE action = 'sanction_expired'").get().n, 1);
  assert.ok(sanction.ends_at < now());

  // A new suspension lands between the look and the session.
  const { DB } = w.t.env;
  let raced = false;
  w.t.env.DB = { ...DB, batch: async (list) => {
    if (!raced && list.some((s) => s.sql.includes('INSERT INTO sessions'))) {
      raced = true;
      w.t.db.prepare(`INSERT INTO sanctions(user_id,kind,rule,offence,step,by_role,created_by,created_at,ends_at)
        VALUES (?,'suspension',5,'aaaaaaaaaa',1,'admin',?,?,?)`).run(target.userId, w.admin.userId, now(), now() + DAY);
    }
    return DB.batch(list);
  } };
  const late = await signIn(w, target);
  w.t.env.DB = DB;
  answered(late, 403, { error: 'suspended' });
  assert.equal(sessionsOf(w, target), 0);
  assert.equal((await view(w, late.pass)).json.sanction.rule, 5);
});

test('an expired suspension of somebody who stays away is closed by the cleanup, and the pass says it ended', async (ctx) => {
  const w = await world(ctx);
  const target = await withEmail(w, await person(w, 'Target'));
  const sanction = await blocked(w, target, 1);
  w.time.pass(DAY - 60);
  const { pass } = await signIn(w, target);
  w.time.pass(120);
  assert.equal((await view(w, pass)).json.ended, true);
  answered(await ask(w, pass, 'why', { code: sanction.code }), 409, { error: 'appeal_closed' });
  assert.equal(statusOf(w, target), 'suspended');
  await cleanupModeration(w.t.env);
  assert.deepEqual([statusOf(w, target), sanctionsOf(w, target).at(-1).outcome], ['active', 'expired']);
});

test('a suspended person replaces a forgotten password with the answers everybody gets', async (ctx) => {
  const w = await world(ctx);
  const target = await withEmail(w, await person(w, 'Target'), owner);
  await blocked(w, target);
  const { pass } = await signIn(w, target);
  const forgot = (env = w.t.env) => send(w, '/api/auth/password/forgot', { method: 'POST', body: { email: owner }, env });
  const unknown = await send(w, '/api/auth/password/forgot', { method: 'POST', body: { email: 'nobody@example.test' } });
  assert.equal(bytes(await forgot({ ...w.t.env, MODERATION: 'disabled' })), bytes(unknown));
  assert.equal(w.t.mail.length, 0);
  const asked = await forgot();
  assert.equal(bytes(asked), bytes(unknown));
  assert.equal(w.t.mail.length, 1);
  const token = w.t.linkFrom(w.t.mail[0]);
  const key = await deriveKey(owner, 'a brand new password');
  const done = await send(w, '/api/auth/email/complete', { method: 'POST', body: { token, key } });
  answered(done, 200, { ok: true, result: 'password_reset' });
  assert.deepEqual(done.set.length, 1);
  assert.equal(sessionsOf(w, target), 0);
  assert.equal(passes(w), 0);
  answered(await view(w, pass), 401);
  answered(await signIn(w, target), 401);
  answered(await signIn(w, target, { key }), 403, { error: 'suspended' });
  // By hand: as before.
  const byHand = await withEmail(w, await person(w, 'ByHand'), 'hand@example.test');
  w.t.db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(byHand.userId);
  answered(await send(w, '/api/auth/password/forgot', { method: 'POST', body: { email: byHand.email } }), 202);
  assert.equal(w.t.mail.length, 1);
});

async function googlePerson(mutateEnv) {
  const t = await setup({ MODERATION: 'enabled' });
  assert.equal((await googleFlow(t)).code, 'registered');
  const userId = t.db.prepare("SELECT user_id FROM auth_identities WHERE subject = 'g-1'").get().user_id;
  return { t, userId };
}
const byHandAdmin = async (t) => {
  const reg = userStore(t.env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: 'boss' });
  await t.env.DB.batch(reg.statements);
  t.db.prepare("INSERT INTO staff(user_id, role, identity_id, granted_at) SELECT ?, 'admin', id, ? FROM auth_identities WHERE subject = 'boss'")
    .run(reg.userId, Math.floor(Date.now() / 1000));
  return reg.userId;
};
const suspend = (t, userId, admin) => t.db.prepare(`INSERT INTO sanctions(user_id,kind,rule,offence,step,by_role,created_by,created_at,ends_at)
  VALUES (?,'suspension',5,'bbbbbbbbbb',1,'admin',?,?,?)`).run(userId, admin, Math.floor(Date.now() / 1000), Math.floor(Date.now() / 1000) + DAY);

test('Google and WG prove a suspended person too, and nobody else takes their ways in', async () => {
  const { t, userId } = await googlePerson();
  t.jar.clear();
  assert.equal((await googleFlow(t)).code, 'signed_in');
  assert.equal(await wgFlow(t, 'link'), 'linked');
  const email = 'held@example.test';
  t.env.EMAIL_ALLOWLIST = `${owner},${email}`;
  assert.equal((await t.post('/api/auth/email/link', { email }, true)).status, 202);
  assert.equal((await t.post('/api/auth/email/complete', { token: t.linkFrom(t.mail.at(-1)), key: await deriveKey(email, PASSWORD) }, true)).status, 200);
  suspend(t, userId, await byHandAdmin(t));

  for (const flow of [async () => (await googleFlow(t)).res, async () => { assert.equal(await wgFlow(t), 'suspended'); }]) {
    t.jar.clear();
    const res = await flow();
    if (res) {
      assert.equal(res.headers.get('Location'), '/#/suspended');
      assert.ok(res.headers.getSetCookie().some((c) => c.startsWith(PASS + '=')));
    }
    assert.deepEqual([t.jar.has('__Host-tankpulse'), t.jar.has(PASS)], [false, true]);
    assert.equal((await t.send('/api/suspended')).status, 200);
  }
  assert.equal(t.db.prepare('SELECT count(*) n FROM sessions WHERE user_id = ? AND revoked_at IS NULL').get(userId).n, 0);

  // Another profile cannot take the Google, the WG account or the address over.
  const count = () => t.db.prepare('SELECT count(*) n FROM auth_identities WHERE user_id = ?').get(userId).n;
  const before = count();
  t.jar.clear();
  t.state.googleClaims = { sub: 'g-2', email, email_verified: true };
  assert.equal((await googleFlow(t)).code, 'email_exists');
  t.state.googleClaims = { sub: 'g-2' };
  assert.equal((await googleFlow(t)).code, 'registered');
  t.state.googleClaims = {};
  assert.equal((await googleFlow(t, 'link')).code, 'identity_in_use');
  assert.equal(await wgFlow(t, 'link'), 'identity_in_use');
  assert.equal((await t.post('/api/auth/email/link', { email }, true)).status, 202);
  assert.ok(!t.mail.at(-1).text.includes('#/auth/verify/'));
  assert.equal(count(), before);

  // Suspended by hand: Google is refused as before, with no pass.
  t.db.exec('DROP TRIGGER sanction_delete');
  t.db.prepare('DELETE FROM sanctions WHERE user_id = ?').run(userId);
  t.db.prepare('DELETE FROM suspended_visits').run();
  assert.equal(t.db.prepare('SELECT status FROM users WHERE id = ?').get(userId).status, 'suspended');
  t.jar.clear();
  assert.equal((await googleFlow(t)).code, 'not_allowed');
  assert.equal(t.db.prepare('SELECT count(*) n FROM suspended_visits').get().n, 0);
  assert.equal(t.jar.has(PASS), false);

  // A disabled way in stays refused.
  t.db.prepare("UPDATE auth_identities SET disabled_at = ? WHERE subject = 'g-1'").run(Math.floor(Date.now() / 1000));
  t.jar.clear();
  assert.equal((await googleFlow(t)).code, 'not_allowed');
});
