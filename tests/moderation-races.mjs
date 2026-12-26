// Writes of moderation (0011) that meet each other on a local D1: decisions, reports, a role taken away, a
// suspension against a sign-in, appeals against what an administrator does meanwhile, and the same through
// the routes of Phase 11.4: a sign-in at the end of a term, two answers to an appeal, a lift.
// Usage: node tests/moderation-races.mjs <path-to-miniflare>, about a minute.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import * as s from './moderation-statements.mjs';
import worker from '../worker/src/index.js';
import { hashPassword } from '../worker/src/auth/password.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const origin = 'https://app.test';
const DAY = 86400;
const now = () => Math.floor(Date.now() / 1000);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const soon = (ms, work) => wait(Math.random() * ms).then(work);
const settle = (promise) => promise.then(() => 'ok', (e) => String(e.message));

try {
  const DB = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  await DB.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all().map(({ sql }) => DB.prepare(sql)));
  schema.close();
  const env = { DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40) };
  const query = (sql, ...a) => DB.prepare(sql).bind(...a);
  const first = (sql, ...a) => query(sql, ...a).first();
  const all = async (sql, ...a) => (await query(sql, ...a).all()).results;

  // 1000 people p0…, p0 the administrator, p1 and p2 moderators.
  await query(`WITH RECURSIVE n(i) AS (SELECT 0 UNION ALL SELECT i + 1 FROM n WHERE i < 999)
    INSERT INTO users(id,public_id,status,created_at,updated_at) SELECT 'p' || i, 'p' || i, 'active', 1, 1 FROM n`).run();
  await query('UPDATE user_profiles SET display_name = user_id').run();
  const google = (u) => query("INSERT INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at) VALUES ('g-'||?1,?1,'google','https://accounts.google.com','g-'||?1,1,1)", u);
  const hire = (u) => DB.batch([google(u), query("INSERT INTO staff(user_id,role,identity_id,granted_by,granted_at) VALUES (?1,'moderator','g-'||?1,'p0',?2)", u, now())]);
  await DB.batch([google('p0'), query("INSERT INTO staff(user_id,role,identity_id,granted_at) VALUES ('p0','admin','g-p0',?)", now())]);
  await hire('p1');
  await hire('p2');
  const caseOf = (u) => first('SELECT * FROM moderation_cases WHERE user_id = ? ORDER BY id DESC LIMIT 1', u);
  const open = async (to, me = 'p30') => {
    await s.report(DB, { me, to, at: now() });
    return caseOf(to);
  };
  const seen = {};
  const note = (key) => { seen[key] = (seen[key] ?? 0) + 1; };

  // --- two moderators on one case
  for (let i = 100; i < 130; i++) {
    const c = await open(`p${i}`);
    const got = await Promise.all(['p1', 'p2'].map((me) => soon(6, () => s.decide(DB, { me, id: c.id, version: c.version, outcome: 'actioned', sanctions: [['social', 4, 7]], at: now() })
      .then((r) => r[0].meta.changes > 0, (e) => String(e.message)))));
    assert.equal(got.filter((x) => x === true).length, 1, JSON.stringify(got));
    assert.ok(got.every((x) => x === true || x === false), JSON.stringify(got));
    note(got[0] ? 'first moderator' : 'second moderator');
    assert.equal((await first('SELECT count(*) n FROM sanctions WHERE user_id = ?', `p${i}`)).n, 1);
    assert.equal((await first("SELECT count(*) n FROM moderation_log WHERE action = 'case_decided' AND subject_id = ?", `p${i}`)).n, 1);
  }

  // --- a new name against a decision made on the page that showed the old one
  for (let i = 500; i < 530; i++) {
    const c = await open(`p${i}`);
    const [done] = await Promise.all([
      soon(5, () => s.decide(DB, { me: i % 2 ? 'p1' : 'p2', id: c.id, version: c.version, outcome: 'actioned', sanctions: [['warning', 4, 0]], at: now() })
        .then((r) => r[0].meta.changes > 0, (e) => String(e.message))),
      // Later than the decision as often as before it.
      soon(i < 515 ? 5 : 60, () => query("UPDATE user_profiles SET display_name = 'Clean ' || user_id WHERE user_id = ?", `p${i}`).run())]);
    const after = await caseOf(`p${i}`);
    const punished = (await first('SELECT count(*) n FROM sanctions WHERE user_id = ?', `p${i}`)).n;
    assert.equal(punished, done === true ? 1 : 0, String(done));
    assert.equal(after.decided_at === null, done !== true);
    // Either the decision came first and the case stayed as it left it, or the new name made it stale.
    assert.equal(after.version, c.version + 1);
    note(done === true ? 'decision before the new name' : 'new name before the decision');
  }

  // --- nine people report one person at once, and a tenth ten times
  for (let i = 0; i < 15; i++) {
    const to = `p${410 + i}`;
    const people = [...Array.from({ length: 9 }, (_, k) => `p${30 + k}`), ...Array(10).fill('p29')];
    await Promise.all(people.map((me) => soon(5, () => s.report(DB, { me, to, at: now() }))));
    assert.deepEqual(await first(`SELECT count(DISTINCT c.id) cases, count(*) n, max(r.n) m FROM reports r
      JOIN moderation_cases c ON c.id = r.case_id WHERE c.user_id = ?`, to), { cases: 1, n: 10, m: 10 });
  }

  // --- a report against a decision
  for (let i = 130; i < 170; i++) {
    const c = await open(`p${i}`);
    const [done] = await Promise.all([
      soon(5, () => s.decide(DB, { me: i % 2 ? 'p1' : 'p2', id: c.id, version: c.version, outcome: 'dismissed', at: now() })),
      soon(5, () => s.report(DB, { me: 'p31', to: `p${i}`, at: now() }))]);
    const where = await first("SELECT case_id, decided_at FROM reports r JOIN moderation_cases c ON c.id = r.case_id WHERE r.reporter_id = 'p31' AND c.user_id = ?", `p${i}`);
    if (done[0].meta.changes > 0) {
      assert.notEqual(where.case_id, c.id, 'a report after the decision opens a new case');
      assert.equal(where.decided_at, null);
      note('decided before the report');
    } else {
      assert.equal(where.case_id, c.id, 'a stale decision changes nothing');
      assert.equal(where.decided_at, null);
      note('report before the decision');
    }
  }

  // --- the role goes while its owner passes a case on with a suspension
  for (let i = 170; i < 200; i++) {
    const mod = `p${i + 500}`, to = `p${i}`;
    const c = await open(to);
    await hire(mod);
    const [got] = await Promise.all([
      soon(8, () => settle(s.escalate(DB, { me: mod, id: c.id, version: c.version, sanctions: [['suspension', 6, 7]], at: now() }))),
      soon(16, () => query("UPDATE staff SET revoked_at = ?, revoked_by = 'p0' WHERE user_id = ? AND revoked_at IS NULL", now(), mod).run())]);
    assert.ok(got === 'ok' || /staff_forbidden/.test(got), got);
    const log = (await all("SELECT action FROM moderation_log WHERE actor_id = ?1 OR (subject_id = ?1 AND action = 'role_revoked') ORDER BY id", mod)).map((x) => x.action);
    assert.equal(log.at(-1), 'role_revoked', 'nothing is written after the role is gone: ' + log.join());
    const state = await first(`SELECT u.status, c.level, (SELECT count(*) FROM sanctions WHERE user_id = u.id) sanctions
      FROM users u JOIN moderation_cases c ON c.user_id = u.id WHERE u.id = ?`, to);
    assert.deepEqual(state, got === 'ok' ? { status: 'suspended', level: 'admin', sanctions: 1 } : { status: 'active', level: 'moderator', sanctions: 0 });
    note(got === 'ok' ? 'suspended before the role went' : 'role gone first');
  }

  // --- a suspension with a locked name against a sign-in, a rename and a friend request
  const call = async (who, method, path, body, base = '/api/me/') => {
    const headers = { Cookie: who.cookie, 'CF-Connecting-IP': who.ip };
    if (method !== 'GET') Object.assign(headers, { Origin: origin, 'X-CSRF-Token': who.csrf, 'Content-Type': 'application/json' });
    const res = await worker.fetch(new Request(origin + base + path, { method, headers, body: body && JSON.stringify(body) }), env, {});
    return { status: res.status, json: res.status === 204 ? null : await res.json() };
  };
  for (let i = 0; i < 25; i++) {
    const reg = userStore(env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: 'racer' + i });
    await DB.batch(reg.statements);
    const who = { userId: reg.userId, ip: `203.0.113.${50 + i}`, cookie: (await issueSession(env, reg.userId)).split(';')[0] };
    who.csrf = (await call(who, 'GET', 'session', undefined, '/api/auth/')).json.csrf;
    assert.equal((await call(who, 'PATCH', 'profile', { display_name: `Racer ${i}` })).status, 200);
    const at = now();
    const got = await Promise.all([
      soon(8, () => DB.batch([['name', 30], ['suspension', 7]].map(([kind, days]) => query(`INSERT INTO sanctions(user_id,kind,rule,offence,step,by_role,created_by,created_at,ends_at)
        VALUES (?,?,4,?,1,'admin','p0',?,?)`, who.userId, kind, 'race-' + String(10000 + i), at, at + days * DAY)))),
      soon(8, () => settle(issueSession(env, who.userId))),
      soon(8, () => call(who, 'PATCH', 'profile', { display_name: `Evil ${i}` })),
      soon(8, () => call(who, 'POST', 'friend-requests', { to: 'p900' }))]);
    if (got[1] === 'ok') note('signed in before the suspension');
    assert.deepEqual(await first(`SELECT u.status, p.display_name, g.search_key, (SELECT count(*) FROM sessions WHERE user_id = u.id AND revoked_at IS NULL) open
      FROM users u JOIN user_profiles p ON p.user_id = u.id JOIN user_social_settings g ON g.user_id = u.id WHERE u.id = ?`, who.userId),
    { status: 'suspended', display_name: null, search_key: null, open: 0 }, JSON.stringify([got[2].status, got[3].status]));
  }

  // --- an appeal against what the administrator does with the same sanction
  const sanctioned = async (mod, to) => {
    const c = await open(to);
    await s.decide(DB, { me: mod, id: c.id, version: c.version, outcome: 'actioned', sanctions: [['social', 4, 7]], at: now() });
    return (await first('SELECT id FROM sanctions WHERE user_id = ?', to)).id;
  };
  const stateOf = (user) => all(`SELECT s.id, s.by_role, s.outcome, a.created_at IS NOT NULL appealed, a.decided_at
    FROM sanctions s LEFT JOIN appeals a ON a.sanction_id = s.id WHERE s.user_id = ? ORDER BY s.id`, user);

  await hire('p3');
  for (let i = 0; i < 25; i++) { // against a lift
    const to = `p${200 + i}`, id = await sanctioned('p3', to);
    const [asked, lifted] = await Promise.all([
      soon(6, () => settle(s.appeal(DB, { id, at: now() }))),
      soon(6, () => settle(s.lift(DB, { me: 'p0', id, at: now() })))]);
    const state = await stateOf(to);
    if (asked === 'ok') {
      assert.match(lifted, /appeal_open/);
      assert.deepEqual(state, [{ id, by_role: 'moderator', outcome: null, appealed: 1, decided_at: null }]);
      note('appeal before the lift');
    } else {
      assert.match(asked, /appeal_closed/);
      assert.equal(lifted, 'ok');
      assert.deepEqual(state, [{ id, by_role: 'moderator', outcome: 'lifted', appealed: 0, decided_at: null }]);
      note('lift before the appeal');
    }
  }
  await hire('p4');
  for (let i = 0; i < 25; i++) { // against the administrator's replacement
    const to = `p${250 + i}`, id = await sanctioned('p4', to);
    // The replacement is a batch and slower, so the appeal starts later on average.
    const [asked, replaced] = await Promise.all([
      soon(20, () => settle(s.appeal(DB, { id, at: now() }))),
      soon(6, () => settle(s.replace(DB, { me: 'p0', id, days: 20, at: now() })))]);
    const state = await stateOf(to);
    if (asked === 'ok') {
      assert.match(replaced, /appeal_open/, 'the whole batch of the replacement fails');
      assert.deepEqual(state, [{ id, by_role: 'moderator', outcome: null, appealed: 1, decided_at: null }]);
      note('appeal before the replacement');
    } else {
      assert.match(asked, /appeal_closed/);
      assert.equal(replaced, 'ok');
      assert.deepEqual(state.map((x) => [x.by_role, x.outcome, x.appealed]), [['moderator', 'replaced', 0], ['admin', null, 0]]);
      assert.match(await settle(s.appeal(DB, { id: state[1].id, at: now() })), /appeal_closed/, 'the administrator has the last word');
      note('replacement before the appeal');
    }
  }

  // --- the routes of Phase 11.4
  const on = { ...env, MODERATION: 'enabled' };
  let serial = 0;
  const request = async (who, method, path, body) => {
    const headers = { 'CF-Connecting-IP': who?.ip ?? '203.0.113.250' };
    if (who?.cookie) headers.Cookie = who.cookie;
    if (method !== 'GET') Object.assign(headers, { Origin: origin, 'Content-Type': 'application/json' }, who?.csrf && { 'X-CSRF-Token': who.csrf });
    const res = await worker.fetch(new Request(origin + path, { method, headers, body: body && JSON.stringify(body) }), on, {});
    return { status: res.status, json: await res.json() };
  };
  const member = async () => {
    const n = ++serial;
    const reg = userStore(on).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: 'member' + n });
    await DB.batch(reg.statements);
    const who = { userId: reg.userId, publicId: reg.publicId, ip: `198.51.100.${n}`, cookie: (await issueSession(on, reg.userId)).split(';')[0] };
    who.csrf = (await request(who, 'GET', '/api/auth/session')).json.csrf;
    return who;
  };
  const administrator = async () => {
    const who = await member();
    await query(`INSERT INTO staff(user_id,role,identity_id,granted_at) SELECT ?1,'admin',id,?2 FROM auth_identities WHERE user_id = ?1`,
      who.userId, now()).run();
    await query('UPDATE sessions SET staff_at = ? WHERE user_id = ?', now(), who.userId).run();
    return who;
  };
  const admins = [await administrator(), await administrator()];
  // What the search shows as the newest sanction of a person.
  const newest = async (who) => (await first("SELECT code FROM sanctions WHERE user_id = ? AND outcome IS NOT 'replaced' ORDER BY id DESC LIMIT 1", who.userId))?.code ?? null;
  const openSessions = async (who) => (await first('SELECT count(*) n FROM sessions WHERE user_id = ? AND revoked_at IS NULL', who.userId)).n;

  // A sign-in when the term is over against a new suspension.
  const late = [];
  for (let i = 0; i < 20; i++) {
    const who = await member();
    Object.assign(who, { email: `late${i}@example.test`, key: Buffer.alloc(32, i + 1).toString('base64url') });
    await DB.batch(userStore(on).addIdentity(who.userId, { provider: 'email', email: who.email, passwordHash: await hashPassword(on, who.key) }));
    const at = now();
    await query(`INSERT INTO sanctions(user_id,kind,rule,offence,step,by_role,created_by,created_at,ends_at)
      VALUES (?,'suspension',5,?,1,'admin','p0',?,?)`, who.userId, 'term-' + String(10000 + i), at, at + 2).run();
    late.push(who);
  }
  await wait(2500);
  for (const [i, who] of late.entries()) {
    const [signed, again] = await Promise.all([
      soon(20, () => request({ ip: who.ip }, 'POST', '/api/auth/login', { email: who.email, key: who.key })),
      soon(20, async () => request(admins[0], 'POST', `/api/staff/people/${who.publicId}/sanctions`,
        { rule: 6, measures: [{ kind: 'suspension', days: 3 }], seen: await newest(who) }))]);
    assert.equal(again.status, 200, JSON.stringify(again.json));
    assert.ok([200, 403].includes(signed.status), JSON.stringify(signed));
    assert.equal((await first('SELECT status FROM users WHERE id = ?', who.userId)).status, 'suspended', String(i));
    assert.equal(await openSessions(who), 0);
    note(signed.status === 200 ? 'signed in before the new suspension' : 'new suspension before the sign-in');
  }

  // Two administrators answer one appeal.
  await hire('p5');
  for (let i = 0; i < 20; i++) {
    const to = `p${300 + i}`, id = await sanctioned('p5', to);
    await s.appeal(DB, { id, at: now() });
    const { code } = await first('SELECT code FROM sanctions WHERE id = ?', id);
    const got = await Promise.all(['kept', 'lifted'].map((outcome, k) => soon(8, () => request(admins[k], 'POST', `/api/staff/appeals/${code}/decision`, { outcome }))));
    assert.deepEqual(got.map((x) => x.status).sort(), [200, 409], JSON.stringify(got));
    const won = got[0].status === 200 ? 'kept' : 'lifted';
    assert.deepEqual(await first('SELECT a.outcome, s.outcome AS sanction FROM appeals a JOIN sanctions s ON s.id = a.sanction_id WHERE s.id = ?', id),
      { outcome: won, sanction: won === 'kept' ? null : 'lifted' });
    note('answer ' + won);
  }

  // A lift against the appeal of the person, and against a replacement by the other administrator.
  await hire('p6');
  for (let i = 0; i < 20; i++) {
    const who = await member();
    await s.report(DB, { me: 'p30', to: who.publicId, at: now() });
    const c = await caseOf(who.userId);
    await s.decide(DB, { me: 'p6', id: c.id, version: c.version, outcome: 'actioned', sanctions: [['social', 4, 7]], at: now() });
    who.cookie = (await issueSession(on, who.userId)).split(';')[0];
    who.csrf = (await request(who, 'GET', '/api/auth/session')).json.csrf;
    const { id, code } = await first('SELECT id, code FROM sanctions WHERE user_id = ?', who.userId);
    const lift = () => request(admins[0], 'POST', `/api/staff/sanctions/${code}/lift`, {});
    if (i < 10) {
      const [asked, lifted] = await Promise.all([soon(10, () => request(who, 'POST', `/api/me/moderation/${code}/appeal`, { text: 'why' })), soon(10, lift)]);
      assert.deepEqual([asked.status, lifted.status].sort(), [200, 409], JSON.stringify([asked, lifted]));
      note(asked.status === 200 ? 'route: appeal before the lift' : 'route: lift before the appeal');
    } else {
      const [replaced, lifted] = await Promise.all([
        soon(10, () => request(admins[1], 'POST', `/api/staff/people/${who.publicId}/sanctions`, { rule: 4, measures: [{ kind: 'social', days: 20 }], seen: code, replace: [code] })),
        soon(i < 15 ? 10 : 80, lift)]);
      // One of the two: what has been lifted is not replaced, and what has been replaced is not lifted.
      assert.ok(['200,404', '409,200'].includes(`${replaced.status},${lifted.status}`), JSON.stringify([replaced, lifted]));
      const rows = await all('SELECT id, outcome, closed_at FROM sanctions WHERE user_id = ? ORDER BY id', who.userId);
      assert.equal(rows.find((r) => r.id === id).outcome, lifted.status === 200 ? 'lifted' : 'replaced');
      assert.equal(rows.filter((r) => r.closed_at === null).length, replaced.status === 200 ? 1 : 0);
      note(`replace ${replaced.status}, lift ${lifted.status}`);
    }
  }

  // The same punishment twice at once: a warning, which nothing else would stop from being given twice.
  for (let i = 0; i < 20; i++) {
    const who = await member();
    const body = { rule: i % 2 ? 3 : 4, measures: [{ kind: 'warning', days: 0 }], seen: null };
    const got = await Promise.all([0, 1].map((k) => soon(4, () => request(admins[i % 4 < 2 ? 0 : k], 'POST', `/api/staff/people/${who.publicId}/sanctions`, body))));
    assert.deepEqual(got.map((x) => x.status).sort(), [200, 409], JSON.stringify(got));
    assert.equal(got.find((x) => x.status === 409).json.error, 'sanction_step');
    assert.equal((await first('SELECT count(*) n FROM sanctions WHERE user_id = ?', who.userId)).n, 1);
    note('two equal punishments');
  }

  // An appeal against the decision on the case the suspension was passed on with, made from the page before it.
  await hire('p7');
  await query('DELETE FROM auth_limits').run(); // the writes of an administrator are limited by the hour
  for (let i = 0; i < 20; i++) {
    const to = `p${340 + i}`, c = await open(to);
    await s.escalate(DB, { me: 'p7', id: c.id, version: c.version, sanctions: [['suspension', 6, 7]], at: now() });
    const { id } = await first('SELECT id FROM sanctions WHERE user_id = ?', to);
    const read = await caseOf(to);
    const [asked, decided] = await Promise.all([
      soon(60, () => settle(s.appeal(DB, { id, at: now() }))),
      soon(5, () => request(admins[0], 'POST', `/api/staff/cases/${read.code}/decision`, { version: read.version, outcome: 'dismissed' }))]);
    const state = await first(`SELECT c.decided_at IS NOT NULL AS decided, a.outcome, a.sanction_id IS NOT NULL AS appealed
      FROM moderation_cases c JOIN sanctions s ON s.case_id = c.id LEFT JOIN appeals a ON a.sanction_id = s.id WHERE c.id = ?`, c.id);
    if (asked === 'ok') {
      assert.deepEqual([decided.status, decided.json.error], [409, 'stale_case'], JSON.stringify(decided));
      assert.deepEqual(state, { decided: 0, outcome: null, appealed: 1 });
      note('appeal before the decision');
    } else {
      assert.match(asked, /appeal_closed/);
      assert.equal(decided.status, 200, JSON.stringify(decided));
      assert.deepEqual(state, { decided: 1, outcome: null, appealed: 0 });
      note('decision before the appeal');
    }
  }

  assert.deepEqual(await all('PRAGMA foreign_key_check'), []);
  assert.deepEqual(await all('SELECT a.sanction_id FROM appeals a JOIN sanctions s ON s.id = a.sanction_id WHERE a.decided_at IS NULL AND s.closed_at IS NOT NULL'), []);
  console.log('races passed', JSON.stringify(seen));
} finally {
  await mf.dispose();
}
