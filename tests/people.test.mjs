// Phase 11.4: what only an administrator does (appeals, finding a person, punishing, lifting) and the
// log, through the real Worker and SQL. Parallel requests against real D1 are in moderation-races.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY, answered, appoint, bytes, call, caseOf, confirm, friendship, login, now, person, profileOf, report,
  sanctionsOf, statusOf, world,
} from './report-world.mjs';
import { userStore } from '../worker/src/users.js';

const OK = { ok: true };
const mail = async (w, who, email) => w.t.env.DB.batch(userStore(w.t.env).addIdentity(who.userId,
  { provider: 'email', email, passwordHash: 'x' }));
// The newest sanction the search would show of the person, as a page that has just been loaded sends it.
const newest = (w, about) => w.t.db.prepare("SELECT code FROM sanctions WHERE user_id = ? AND outcome IS NOT 'replaced' ORDER BY id DESC LIMIT 1")
  .get(about.userId ?? '')?.code ?? null;
// What the page names as replaced: the open sanctions of the chosen kinds.
const openCodes = (w, about, kinds) => sanctionsOf(w, about)
  .filter((s) => s.closed_at === null && (s.ends_at === null || s.ends_at > now()) && kinds.includes(s.kind)).map((s) => s.code);
const punish = (w, who, about, rule, measures, replace, seen = newest(w, about)) => call(w, who, 'POST',
  `/api/staff/people/${about.publicId ?? about}/sanctions`,
  { rule, measures: measures.map(([kind, days]) => ({ kind, days })), seen,
    ...(replace !== undefined && { replace: replace === true ? openCodes(w, about, measures.map(([kind]) => kind)) : replace }) });
const lift = (w, who, code) => call(w, who, 'POST', `/api/staff/sanctions/${code}/lift`, {});
const answer = (w, who, code, outcome) => call(w, who, 'POST', `/api/staff/appeals/${code}/decision`, { outcome });
const appeals = (w, who, query = '') => call(w, who, 'GET', '/api/staff/appeals' + query);
const search = (w, who, q) => call(w, who, 'POST', '/api/staff/people/search', { q });
const log = (w, who, query = '') => call(w, who, 'GET', '/api/staff/log' + query);
const appeal = (w, who, code) => call(w, who, 'POST', `/api/me/moderation/${code}/appeal`, { text: 'Not fair' });
const decide = (w, who, c, body) => call(w, who, 'POST', `/api/staff/cases/${c.code}/decision`, { version: c.version, ...body });
const count = (w, table, where = '1') => w.t.db.prepare(`SELECT count(*) n FROM ${table} WHERE ${where}`).get().n;
const codeOf = (w, about, kind) => sanctionsOf(w, about).filter((s) => s.kind === kind).at(-1).code;

async function reported(w, about, rule = 1, from) {
  const reporter = from ?? await person(w, `Reporter-${crypto.randomUUID().slice(0, 8)}`);
  await login(w, reporter);
  answered(await report(w, reporter, about, { rule }), 202);
  return caseOf(w, about);
}
// A moderator's warning with an appeal that waits.
async function appealed(w, about, rule = 1) {
  answered(await decide(w, w.mod, await reported(w, about, rule), { outcome: 'actioned', rule, measures: [{ kind: 'warning', days: 0 }] }), 200);
  const code = codeOf(w, about, 'warning');
  answered(await appeal(w, about, code), 200);
  return code;
}
// Runs `before` once, right before the first batch or write whose SQL holds `marker`.
function between(w, marker, before) {
  const { DB } = w.t.env;
  let done = false;
  const hit = (sql) => {
    if (done || !sql.includes(marker)) return;
    done = true;
    before();
  };
  const wrap = (inner, sql) => ({
    inner, sql,
    bind: (...args) => wrap(inner.bind(...args), sql),
    all: () => inner.all(),
    first: (column) => inner.first(column),
    run: () => { hit(sql); return inner.run(); },
  });
  w.t.env.DB = { ...DB,
    batch: (list) => { hit(list.map((s) => s.sql).join('\n')); return DB.batch(list.map((s) => s.inner ?? s)); },
    prepare: (sql) => wrap(DB.prepare(sql), sql) };
  return () => { w.t.env.DB = DB; return done; };
}
const revoke = (w, who) => () => w.t.db.prepare('UPDATE staff SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now(), who.userId);
// A second administrator, so that the first can lose the role.
async function second(w, name = 'Second', who = null) {
  const admin = who ?? await person(w, name);
  appoint(w, admin);
  return admin;
}

test('the queue of appeals shows the waiting ones, and one answer closes each', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  const code = await appealed(w, target);
  const list = answered(await appeals(w, w.admin), 200);
  const s = sanctionsOf(w, target)[0];
  assert.deepEqual(list.json, { items: [{ code, kind: 'warning', rule: 1, step: 1, created_at: s.created_at, ends_at: null, state: 'done',
    name: 'Target', avatar: { kind: 'initials', id: null }, by: 'Moderator', text: 'Not fair', asked_at: now() }], more: false });
  for (const secret of [target.userId, target.publicId, w.mod.userId, w.mod.publicId, 'Reporter-']) assert.ok(!list.text.includes(secret), secret);
  answered(await appeals(w, w.mod), 404);
  for (const query of ['?page=-1', '?page=x', '?page=12345']) answered(await appeals(w, w.admin, query), 400);
  for (const body of [{}, { outcome: 'no' }, { outcome: ['kept'] }, { outcome: 'kept', note: 'x' }]) {
    answered(await call(w, w.admin, 'POST', `/api/staff/appeals/${code}/decision`, body), 400, { error: 'bad_request' });
  }
  answered(await answer(w, w.admin, '0123456789', 'kept'), 404);
  answered(await answer(w, w.admin, 'zz', 'kept'), 404);
  answered(await answer(w, w.mod, code, 'kept'), 404);
  answered(await call(w, w.admin, 'POST', `/api/staff/appeals/${code}/decision`, { outcome: 'kept' }, { Origin: 'https://evil.test' }), 403);
  answered(await call(w, w.admin, 'POST', `/api/staff/appeals/${code}/decision`, { outcome: 'kept' }, { 'X-CSRF-Token': null }), 403);
  answered(await lift(w, w.admin, code), 409, { error: 'appeal_open' });

  const admin2 = await second(w);
  const undo = between(w, 'UPDATE appeals', () => w.t.db.prepare("UPDATE appeals SET decided_at = ?, decided_by = ?, outcome = 'kept'")
    .run(now(), admin2.userId));
  answered(await answer(w, w.admin, code, 'lifted'), 409, { error: 'appeal_closed' });
  assert.ok(undo());
  assert.equal(sanctionsOf(w, target)[0].outcome, 'done'); // the first answer holds
  answered(await answer(w, w.admin, code, 'kept'), 409, { error: 'appeal_closed' });
  assert.deepEqual((await appeals(w, w.admin)).json.items, []);
});

test('lists give 25 a page in a stable order', async (ctx) => {
  const w = await world(ctx);
  const codes = [];
  for (let i = 0; i < 27; i++) {
    const target = await person(w, 'Target' + i);
    answered(await punish(w, w.admin, target, 1, [['warning', 0]]), 200);
    const s = sanctionsOf(w, target)[0];
    codes.push(s.code);
    // Only a moderator's decision takes an appeal; the queue shows whatever waits.
    w.t.db.exec('DROP TRIGGER IF EXISTS appeal_insert');
    w.t.db.prepare('INSERT INTO appeals(sanction_id, text, created_at) VALUES (?, ?, ?)').run(s.id, 'why', now());
  }
  const [first, rest] = [(await appeals(w, w.admin)).json, (await appeals(w, w.admin, '?page=1')).json];
  assert.deepEqual([first.items.length, first.more, rest.items.length, rest.more], [25, true, 2, false]);
  assert.deepEqual([...first.items, ...rest.items].map((i) => i.code), codes);
  const [one, two] = [(await log(w, w.admin)).json, (await log(w, w.admin, '?page=1')).json];
  assert.deepEqual([one.items.length, one.more, two.more], [25, true, two.items.length === 25]);
  assert.equal(new Set([...one.items, ...two.items].map((i) => JSON.stringify(i))).size > 25, true);
});

test('a person is found by exact name, public id or friend code, hidden and suspended too', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target Person');
  const reporter = await person(w, 'Zed-Secret');
  await withSearchKey(w, target, 'target person');
  await reported(w, target, 3, reporter);
  answered(await punish(w, w.admin, target, 4, [['suspension', 7]]), 200);
  w.t.db.prepare("UPDATE user_social_settings SET discoverability = 'hidden' WHERE user_id = ?").run(target.userId);
  const code = w.t.db.prepare('SELECT friend_code c FROM user_social_settings WHERE user_id = ?').get(target.userId).c;
  const s = sanctionsOf(w, target)[0];
  const want = { items: [{ id: target.publicId, name: 'Target Person', avatar: { kind: 'initials', id: null }, role: null, suspended: true,
    steps: { 1: 1, 2: 1, 3: 1, 4: 2, 5: 1, 6: 1, 7: 1 }, ready: false, case: caseOf(w, target).code,
    sanctions: [{ code: s.code, kind: 'suspension', rule: 4, step: 1, created_at: s.created_at, ends_at: s.ends_at, state: 'active',
      by: 'Admin', final: true, appeal_open: false }] }] };
  const all = [];
  for (const q of ['  TARGET   person ', target.publicId, target.publicId.toUpperCase(), code, code.toLowerCase().replace(/(.{4})(?=.)/g, '$1-')]) {
    const res = answered(await search(w, w.admin, q), 200);
    assert.deepEqual(res.json, want, q);
    all.push(res.text);
  }
  for (const secret of [target.userId, reporter.userId, reporter.publicId, 'Zed-Secret', w.admin.userId, 'sub-', 'accounts.google.com']) {
    assert.ok(all.every((text) => !text.includes(secret)), secret);
  }
  // Logged once an hour for the same pair, and never what was typed.
  const rows = () => w.t.db.prepare("SELECT actor_id, subject_id, ref, detail FROM moderation_log WHERE action = 'person_searched'").all();
  assert.deepEqual(rows().map((r) => ({ ...r })), [{ actor_id: w.admin.userId, subject_id: target.userId, ref: null, detail: null }]);
  w.time.pass(3601);
  await login(w, w.admin);
  await search(w, w.admin, code);
  assert.equal(rows().length, 2);

  // Nobody finds themself, and nothing else finds anybody.
  for (const q of ['Admin', w.admin.publicId, 'Target', 'nobody at all', '000000000000', "' OR 1=1 --", '%%']) {
    answered(await search(w, w.admin, q), 200, { items: [] });
  }
  for (const q of [undefined, null, 5, '', ' ', 'x', 'x'.repeat(65), 'a\0b', ['Target'], { q: 1 }]) {
    answered(await search(w, w.admin, q), 400, { error: 'bad_request' });
  }
  answered(await call(w, w.admin, 'POST', '/api/staff/people/search', { q: 'ab', limit: 100 }), 400);
  answered(await search(w, w.mod, 'Target Person'), 404);
  confirm(w, w.admin, now() - 901);
  answered(await search(w, w.admin, code), 401, { error: 'staff_confirm' });
});
const withSearchKey = (w, who, key) => w.t.db.prepare('UPDATE user_social_settings SET search_key = ? WHERE user_id = ?').run(key, who.userId);

test('ten people at most, in a stable order', async (ctx) => {
  const w = await world(ctx);
  const same = [];
  for (let i = 0; i < 12; i++) {
    same.push(await person(w, 'Same Name'));
    await withSearchKey(w, same.at(-1), 'same name');
  }
  const { items } = answered(await search(w, w.admin, 'same name'), 200).json;
  assert.equal(items.length, 10);
  assert.deepEqual((await search(w, w.admin, 'same name')).json.items, items);
});

test('an administrator punishes outside the table, and a replacement counts once', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  const rows = () => sanctionsOf(w, target).map((s) => [s.kind, s.step, s.outcome, s.case_id]);
  answered(await punish(w, w.admin, target, 4, [['suspension', 7], ['warning', 0]]), 200, OK);
  const [first, warning] = sanctionsOf(w, target);
  assert.equal(first.offence, warning.offence);
  assert.equal(statusOf(w, target), 'suspended');
  answered(await punish(w, w.admin, target, 4, [['suspension', 30]]), 409, { error: 'sanction_exists' });
  answered(await punish(w, w.admin, target, 4, [['suspension', 30]], []), 409, { error: 'sanction_exists' });
  answered(await punish(w, w.admin, target, 4, [['suspension', 30], ['name', 30]], true), 200, OK);
  assert.equal(statusOf(w, target), 'suspended');
  assert.deepEqual(rows(), [['suspension', 1, 'replaced', null], ['warning', 1, 'done', null], ['suspension', 1, null, null], ['name', 1, null, null]]);
  assert.equal(new Set(sanctionsOf(w, target).map((s) => s.offence)).size, 1);
  // Taking a name away once does not slip past the lock that holds.
  answered(await punish(w, w.admin, target, 4, [['name', 0]]), 409, { error: 'sanction_exists' });
  // A suspended person can still be given other things, as a new offence.
  answered(await punish(w, w.admin, target, 4, [['bio', 0]]), 200);
  assert.equal(sanctionsOf(w, target).at(-1).step, 2);
});

test('punishing refuses what it must, and writes nothing then', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  const post = (body, about = target.publicId) => call(w, w.admin, 'POST', `/api/staff/people/${about}/sanctions`, { seen: null, ...body });
  const one = [{ kind: 'warning', days: 0 }];
  for (const body of [{}, { measures: one }, { rule: 0, measures: one }, { rule: 8, measures: one }, { rule: '1', measures: one },
    { rule: 1, measures: [] }, { rule: 1, measures: [{ kind: 'warning', days: 1 }] }, { rule: 1, measures: [...one, ...one] },
    { rule: 1, measures: one, replace: 'yes' }, { rule: 1, measures: one, replace: true },
    { rule: 1, measures: one, replace: null }, { rule: 1, measures: one, replace: '0123456789' }, { rule: 1, measures: one, replace: ['x'] },
    { rule: 1, measures: one, replace: Array(6).fill('0123456789') }, { rule: 1, measures: one, user_id: 'x' }, { rule: 1, measures: [{ kind: 'suspension', days: 3651 }] }]) {
    answered(await post(body), 400, { error: 'bad_request' });
  }
  for (const about of ['x', w.admin.publicId, '00000000-0000-4000-8000-000000000000']) {
    answered(await post({ rule: 1, measures: one }, about), 404, { error: 'not_found' });
  }
  answered(await post({ rule: 1, measures: one }, w.mod.publicId), 409, { error: 'sanction_target' });
  answered(await punish(w, w.mod, target, 1, [['warning', 0]]), 404);
  assert.equal(count(w, 'sanctions'), 0);

  // An appeal waits: what it is about is not replaced.
  answered(await decide(w, w.mod, await reported(w, target), { outcome: 'actioned', rule: 1, measures: [{ kind: 'social', days: 7 }] }), 409);
  const c = caseOf(w, target);
  answered(await decide(w, w.mod, c, { outcome: 'actioned', rule: 4, measures: [{ kind: 'name', days: 30 }] }), 200);
  answered(await appeal(w, target, codeOf(w, target, 'name')), 200);
  answered(await punish(w, w.admin, target, 4, [['name', null]], true), 409, { error: 'appeal_open' });
  answered(await answer(w, w.admin, codeOf(w, target, 'name'), 'kept'), 200);
  // A replacement of a decision about a case stays with that case.
  answered(await punish(w, w.admin, target, 4, [['name', null]], true), 200);
  const [old, next] = sanctionsOf(w, target);
  assert.deepEqual([next.offence, next.case_id, next.step, old.outcome], [c.code, c.id, 1, 'replaced']);

  // The suspension a case was passed on with is ended by the decision on the case.
  const other = await person(w, 'Other');
  const open = await reported(w, other, 4);
  answered(await call(w, w.mod, 'POST', `/api/staff/cases/${open.code}/escalate`, { version: open.version, rule: 4, days: 7 }), 200);
  answered(await punish(w, w.admin, other, 4, [['suspension', 30]], true), 409, { error: 'case_open' });
  answered(await punish(w, w.admin, other, 4, [['suspension', 30]]), 409, { error: 'sanction_exists' });

  // The past changed between the look and the write.
  const third = await person(w, 'Third');
  const undo = between(w, 'INSERT INTO sanctions', () => w.t.db.prepare(`INSERT INTO sanctions(user_id,kind,rule,offence,step,by_role,created_by,created_at,closed_at,outcome)
    VALUES (?1,'warning',1,'cccccccccc',1,'admin',?2,?3,?3,'done')`).run(third.userId, w.admin.userId, now()));
  answered(await punish(w, w.admin, third, 1, [['warning', 0]]), 409, { error: 'sanction_step' });
  assert.ok(undo());
  assert.equal(sanctionsOf(w, third).length, 1);
  // And what was to be replaced was closed meanwhile: nothing of the request stays.
  const fourth = await person(w, 'Fourth');
  answered(await punish(w, w.admin, fourth, 1, [['social', 7]]), 200);
  const gone = between(w, "outcome = 'replaced'", () => w.t.db.prepare("UPDATE sanctions SET closed_at = ?, closed_by = ?, outcome = 'lifted' WHERE user_id = ?")
    .run(now(), w.admin.userId, fourth.userId));
  answered(await punish(w, w.admin, fourth, 1, [['social', 30], ['warning', 0]], true), 409, { error: 'sanction_step' });
  assert.ok(gone());
  assert.equal(sanctionsOf(w, fourth).length, 1);
});

test('only exactly the sanctions that are open now are replaced', async (ctx) => {
  const w = await world(ctx);
  const changed = { error: 'sanction_step' };
  // Nothing is written, whatever the page still shows.
  const refused = async (about, measures, replace) => {
    const before = JSON.stringify(sanctionsOf(w, about));
    answered(await punish(w, w.admin, about, 4, measures, replace), 409, changed);
    assert.equal(JSON.stringify(sanctionsOf(w, about)), before);
  };
  const social = [['social', 30]];

  const expired = await person(w, 'Expired');
  answered(await punish(w, w.admin, expired, 4, [['social', 1]]), 200);
  const old = openCodes(w, expired, ['social']);
  w.time.pass(DAY + 10);
  await login(w, w.admin);
  await refused(expired, social, old);

  const lifted = await person(w, 'Lifted');
  answered(await punish(w, w.admin, lifted, 4, [['social', 7]]), 200);
  const gone = openCodes(w, lifted, ['social']);
  answered(await lift(w, w.admin, gone[0]), 200);
  await refused(lifted, social, gone);

  // One of two has run out: the other alone is not what was confirmed.
  const two = await person(w, 'Two');
  answered(await punish(w, w.admin, two, 4, [['social', 1]]), 200);
  answered(await punish(w, w.admin, two, 4, [['name', 30]]), 200);
  const both = openCodes(w, two, ['social', 'name']);
  w.time.pass(DAY + 10);
  await login(w, w.admin);
  await refused(two, [['social', 7], ['name', 60]], both);
  const [name] = openCodes(w, two, ['name']);
  for (const replace of [['0123456789'], [name, name], [name, '0123456789']]) await refused(two, [['name', 60]], replace);
  answered(await punish(w, w.admin, two, 4, [['name', 60]], [name]), 200, OK);

  // The term runs out between the read and the write.
  const late = await person(w, 'Late');
  answered(await punish(w, w.admin, late, 4, [['social', 1]]), 200);
  w.time.pass(DAY - 100);
  await login(w, w.admin);
  const undo = between(w, "outcome = 'replaced'", () => w.time.pass(200));
  answered(await punish(w, w.admin, late, 4, social, true), 409, changed);
  assert.ok(undo());
  assert.deepEqual(sanctionsOf(w, late).map((s) => s.outcome), [null]);
});

test('a punishment names the newest one that was seen, so that a repeated request punishes nobody again', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  const warn = (seen, rule = 1) => punish(w, w.admin, target, rule, [['warning', 0]], undefined, seen);
  const stale = { error: 'sanction_step' };
  const post = (body) => call(w, w.admin, 'POST', `/api/staff/people/${target.publicId}/sanctions`, body);
  for (const seen of [undefined, 5, '', 'x', ['0123456789']]) {
    answered(await post({ rule: 1, measures: [{ kind: 'warning', days: 0 }], seen }), 400, { error: 'bad_request' });
  }
  answered(await warn(null), 200, OK);
  answered(await warn(null), 409, stale); // the same request once more
  const first = newest(w, target);
  answered(await warn(first), 200, OK);
  answered(await warn(first), 409, stale);
  // The warning for requests does not move the step, yet it is a new row all the same.
  const second = newest(w, target);
  answered(await warn(second, 3), 200);
  answered(await warn(second, 3), 409, stale);
  assert.equal(sanctionsOf(w, target).length, 3);
  // An old page is told so before anything about what holds now.
  answered(await punish(w, w.admin, target, 1, [['social', 7]]), 200);
  answered(await punish(w, w.admin, target, 1, [['social', 7]], undefined, second), 409, stale);
  // Another row written between the look and the write, of another rule: only the guard of the batch sees it.
  const seen = newest(w, target);
  const undo = between(w, 'INSERT INTO sanctions', () => w.t.db.prepare(`INSERT INTO sanctions(user_id,kind,rule,offence,step,by_role,created_by,created_at,closed_at,outcome)
    VALUES (?1,'warning',6,'dddddddddd',1,'admin',?2,?3,?3,'done')`).run(target.userId, w.admin.userId, now()));
  answered(await warn(seen), 409, stale);
  assert.ok(undo());
  assert.equal(sanctionsOf(w, target).length, 5);
  // A replaced one is not shown by the search and so not the one that was seen.
  answered(await punish(w, w.admin, target, 1, [['social', 30]], true), 200);
  const shown = (await search(w, w.admin, target.publicId)).json.items[0].sanctions[0].code;
  assert.equal(shown, newest(w, target));
  answered(await warn(shown), 200);
});

test('lifting ends a sanction and its count, also one that is over, and friends are as before', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  const friend = await person(w, 'Friend');
  friendship(w, target, friend);
  answered(await punish(w, w.admin, target, 4, [['suspension', 7], ['name', 30]]), 200);
  answered(await punish(w, w.admin, target, 1, [['warning', 0]]), 200);
  const [suspension, name, warning] = sanctionsOf(w, target);
  answered(await lift(w, w.mod, suspension.code), 404);
  answered(await call(w, w.admin, 'POST', `/api/staff/sanctions/${suspension.code}/lift`, {}, { Origin: null }), 403);
  answered(await call(w, w.admin, 'POST', `/api/staff/sanctions/${suspension.code}/lift`, {}, { 'X-CSRF-Token': 'x' }), 403);
  answered(await call(w, w.admin, 'POST', `/api/staff/sanctions/${suspension.code}/lift`, { why: 1 }), 400);
  answered(await lift(w, w.admin, suspension.code), 200, OK);
  assert.equal(statusOf(w, target), 'active');
  answered(await lift(w, w.admin, name.code), 200);
  assert.equal(profileOf(w, target).display_name, null); // the name does not come back by itself
  assert.equal(count(w, 'friendships', "status = 'accepted'"), 1);
  assert.equal((await search(w, w.admin, target.publicId)).json.items[0].steps[1], 2);
  answered(await lift(w, w.admin, warning.code), 200); // done: it stops counting
  const item = (await search(w, w.admin, target.publicId)).json.items[0];
  assert.deepEqual([item.steps[1], item.steps[4], item.suspended, item.sanctions.map((s) => s.state)], [1, 1, false, ['lifted', 'lifted', 'lifted']]);
  for (const code of [suspension.code, warning.code, '0123456789', 'nope']) answered(await lift(w, w.admin, code), 404, { error: 'not_found' });
  // One whose term is over.
  answered(await punish(w, w.admin, target, 5, [['social', 1]]), 200);
  w.time.pass(2 * DAY);
  await login(w, w.admin);
  answered(await lift(w, w.admin, codeOf(w, target, 'social')), 200);
  assert.equal(sanctionsOf(w, target).at(-1).outcome, 'lifted');
});

test('a role taken away or a confirmation run out between the check and the write changes nothing', async (ctx) => {
  const w = await world(ctx);
  await second(w);
  const target = await person(w, 'Target');
  const code = await appealed(w, target);
  answered(await punish(w, w.admin, target, 2, [['social', 7]]), 200);
  const social = codeOf(w, target, 'social');
  const state = () => JSON.stringify([w.t.db.prepare('SELECT * FROM sanctions').all(), w.t.db.prepare('SELECT * FROM appeals').all(),
    count(w, 'moderation_log', "action <> 'role_revoked'")]);
  const routes = [
    ['UPDATE appeals', () => answer(w, w.admin, code, 'lifted')],
    ["outcome = 'lifted'\n    WHERE code", () => lift(w, w.admin, social)],
    ['INSERT INTO sanctions', () => punish(w, w.admin, target, 5, [['bio', 0]])],
    ["outcome = 'replaced'", () => punish(w, w.admin, target, 2, [['social', 30]], true)],
    ['person_searched', () => search(w, w.admin, target.publicId)],
  ];
  for (const [marker, send] of routes) {
    for (const [change, want] of [[revoke(w, w.admin), 404], [() => confirm(w, w.admin, now() - 901), 401]]) {
      const before = state();
      const undo = between(w, marker, change);
      const res = await send();
      assert.ok(undo(), marker);
      assert.equal(res.status, want, marker + res.text);
      assert.equal(state(), before, marker);
      if (want === 404) appoint(w, w.admin);
      await login(w, w.admin);
    }
  }
});

test('an administrator sees and touches nothing about themself', async (ctx) => {
  const w = await world(ctx);
  const mine = await person(w, 'Myself');
  // Punished by a moderator before the role, the appeal still waiting.
  const code = await appealed(w, mine);
  await second(w, 'Myself', mine);
  await login(w, mine);
  // A case about them with a false report, decided by the other administrator.
  const c = await reported(w, mine, 4);
  answered(await decide(w, w.admin, c, { outcome: 'dismissed', false_reports: [1] }), 200);
  const others = await appealed(w, await person(w, 'Target'));
  assert.deepEqual((await appeals(w, mine)).json.items.map((i) => i.code), [others]);
  assert.equal((await appeals(w, w.admin)).json.items.length, 2);
  const summary = async (who) => (await call(w, who, 'GET', '/api/me/social/summary')).json.cases;
  assert.deepEqual([await summary(mine), await summary(w.admin)], [1, 2]);
  answered(await answer(w, mine, code, 'lifted'), 404, { error: 'not_found' });
  answered(await lift(w, mine, code), 404, { error: 'not_found' });
  answered(await punish(w, mine, mine, 1, [['warning', 0]]), 404);
  answered(await search(w, mine, 'Myself'), 200, { items: [] });
  const seen = (await log(w, mine)).json.items;
  assert.ok(seen.length);
  assert.ok(seen.every((i) => i.subject !== 'Myself' && i.action !== 'report_false'), JSON.stringify(seen));
  const all = (await log(w, w.admin)).json.items;
  assert.ok(all.some((i) => i.action === 'report_false') && all.some((i) => i.subject === 'Myself'));
  // Still left out when the case itself has been cleaned away.
  w.t.db.exec('DROP TRIGGER case_delete; DROP TRIGGER report_delete; DROP TRIGGER sanction_delete;');
  w.t.db.prepare('DELETE FROM sanctions WHERE case_id = ?').run(c.id);
  w.t.db.prepare('DELETE FROM moderation_cases WHERE id = ?').run(c.id);
  assert.ok((await log(w, mine)).json.items.every((i) => i.action !== 'report_false'));
});

test('no answer of the staff holds an address', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Mailed');
  const reporter = await person(w, 'Zed-Mailed');
  const addresses = ['target-address@example.test', 'reporter-address@example.test', 'mod-address@example.test'];
  for (const [i, who] of [target, reporter, w.mod].entries()) await mail(w, who, addresses[i]);
  await reported(w, target, 1, reporter);
  answered(await decide(w, w.mod, caseOf(w, target), { outcome: 'actioned', rule: 1, measures: [{ kind: 'warning', days: 0 }] }), 200);
  answered(await appeal(w, target, codeOf(w, target, 'warning')), 200);
  const all = [await search(w, w.admin, target.publicId), await appeals(w, w.admin), await log(w, w.admin), await log(w, w.mod),
    await call(w, w.admin, 'GET', '/api/staff/team'), await call(w, w.admin, 'GET', '/api/staff/cases?state=decided')];
  for (const res of all) {
    answered(res, 200);
    assert.ok(res.json.items.length, res.text);
    for (const secret of [...addresses, 'example.test']) assert.ok(!res.text.includes(secret), secret + res.text);
  }
});

test('two sanctions of different offences replaced at once keep their own', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  answered(await punish(w, w.admin, target, 1, [['name', 30]]), 200);
  answered(await punish(w, w.admin, target, 1, [['social', 7]]), 200);
  const [name, social] = sanctionsOf(w, target);
  assert.notEqual(name.offence, social.offence);
  assert.deepEqual([name.step, social.step], [1, 2]);
  answered(await punish(w, w.admin, target, 1, [['name', 60], ['social', 14], ['warning', 0]], true), 200, OK);
  const rows = sanctionsOf(w, target);
  assert.deepEqual(rows.map((r) => [r.kind, r.offence, r.step, r.outcome]), [['name', name.offence, 1, 'replaced'],
    ['social', social.offence, 2, 'replaced'], ['name', name.offence, 1, null], ['social', social.offence, 2, null],
    ['warning', name.offence, 2, 'done']]);
  assert.equal((await search(w, w.admin, target.publicId)).json.items[0].steps[1], 3);
});

test('a moderator reads the own actions only, and no line leads to a reporter', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  const reporter = await person(w, 'Zed-Hidden');
  const c = await reported(w, target, 1, reporter);
  answered(await decide(w, w.mod, c, { outcome: 'dismissed', false_reports: [1] }), 200);
  answered(await punish(w, w.admin, target, 1, [['warning', 0]]), 200);
  const own = answered(await log(w, w.mod), 200).json;
  assert.deepEqual(own.items.map((i) => [i.actor, i.subject, i.action, i.detail]),
    [['Moderator', null, 'report_false', '1'], ['Moderator', 'Target', 'case_decided', 'dismissed']]);
  const all = answered(await log(w, w.admin), 200);
  assert.ok(all.json.items.some((i) => i.actor === 'Admin' && i.subject === 'Moderator' && i.action === 'role_granted'));
  assert.ok(all.json.items.every((i) => i.subject !== 'Admin')); // the own grant, by the owner, is left out
  assert.ok(all.json.items.some((i) => i.action === 'sanction_warning'));
  assert.deepEqual(Object.keys(all.json.items[0]), ['at', 'actor', 'subject', 'action', 'detail']);
  for (const secret of [reporter.userId, reporter.publicId, 'Zed-Hidden', target.userId, target.publicId]) {
    assert.ok(!all.text.includes(secret), secret);
  }
  answered(await log(w, w.admin, '?page=a'), 400);
  answered(await log(w, target), 404);
  assert.equal(bytes(await log(w, target)), bytes(await log(w, null)));
});

test('the log tells somebody without a name from nobody', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  w.t.db.prepare('UPDATE user_profiles SET display_name = NULL WHERE user_id IN (?, ?)').run(target.userId, w.admin.userId);
  answered(await punish(w, w.admin, target, 1, [['warning', 0]]), 200);
  appoint(w, target); // as from the console: nobody of the site did it
  const { items } = answered(await log(w, w.admin), 200).json;
  const line = (action) => items.filter((i) => i.action === action).map((i) => [i.actor, i.subject]);
  assert.deepEqual(line('sanction_warning'), [['', '']]);
  assert.deepEqual(line('role_granted')[0], [null, '']);
});
