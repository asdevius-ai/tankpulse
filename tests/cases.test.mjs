// Phase 11.3: the queue, a case, the decision, the hand-over, what each sanction stops and how it ends,
// through the real Worker on the real SQL. Parallel requests against real D1 are not covered here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cleanupModeration, counter, markSpent } from '../worker/src/auth/guard.js';
import {
  DAY, answered, bytes, call, caseOf, confirm, fill, friendship, login, now, person, profileOf,
  ranked, report, sanctionsOf, statusOf, world,
} from './report-world.mjs';

const OK = { ok: true };
const view = (w, who, code) => call(w, who, 'GET', `/api/staff/cases/${code}`);
const decide = (w, who, c, body) => call(w, who, 'POST', `/api/staff/cases/${c.code}/decision`, { version: c.version, ...body });
const escalate = (w, who, c, body = {}) => call(w, who, 'POST', `/api/staff/cases/${c.code}/escalate`, { version: c.version, ...body });
const actioned = (rule, ...measures) => ({ outcome: 'actioned', rule, measures: measures.map(([kind, days]) => ({ kind, days })) });
const own = (w, who) => call(w, who, 'GET', '/api/me/moderation');
const appeal = (w, who, code, text = 'Not fair') => call(w, who, 'POST', `/api/me/moderation/${code}/appeal`, { text });
const patch = (w, who, body) => call(w, who, 'PATCH', '/api/me/profile', body);
const summary = async (w, who) => answered(await call(w, who, 'GET', '/api/me/social/summary'), 200).json;

// A new case about `about` with one report, from a new person unless one is given.
async function opened(w, about, { from, rule = 1, text } = {}) {
  const reporter = from ?? await person(w, `Reporter-${crypto.randomUUID().slice(0, 8)}`);
  await login(w, reporter);
  answered(await report(w, reporter, about, { rule, ...(text && { text }) }), 202);
  return caseOf(w, about);
}
// Some time later: new sessions for whoever acts.
async function later(w, seconds, ...people) {
  w.time.pass(seconds);
  for (const who of [w.admin, w.mod, ...people]) await login(w, who);
}
// Runs the cleanup at the current clock of the test.
const clean = (w) => cleanupModeration(w.t.env);

test('the queue and a case name their fields and never the reporter', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  const reporters = [];
  for (const name of ['Zed-Alpha', 'Zed-Beta', 'Zed-Gamma']) reporters.push(await person(w, name));
  friendship(w, reporters[0], target);
  const hostile = '<img src=x onerror=alert(1)> "quoted" \\ ${y}';
  for (const [i, who] of reporters.entries()) answered(await report(w, who, target, { rule: 3, text: i ? `t${i}` : hostile }), 202);
  const c = caseOf(w, target);
  const list = answered(await call(w, w.mod, 'GET', '/api/staff/cases'), 200);
  assert.deepEqual(list.json, { items: [{ code: c.code, name: 'Target', avatar: { kind: 'initials', id: null },
    opened_at: c.opened_at, reports: 3, rules: [3], level: 'moderator', escalated: false, outcome: null, decided_at: null, decided_by: null }], more: false });
  const seen = answered(await view(w, w.mod, c.code), 200);
  assert.deepEqual(Object.keys(seen.json), ['code', 'version', 'level', 'state', 'opened_at', 'escalated_at', 'escalated_by',
    'decided_at', 'decided_by', 'outcome', 'note', 'person', 'people30', 'ready', 'steps', 'reports', 'hidden_reports', 'past', 'interim']);
  assert.deepEqual(seen.json.person, { name: 'Target', avatar: { kind: 'initials', id: null }, suspended: false, name_changed: false, bio_changed: false });
  assert.deepEqual(seen.json.reports[0], { n: 1, rule: 3, relation: 'friend', text: hostile, name_seen: 'Target', bio_seen: null,
    created_at: seen.json.reports[0].created_at, trust: 'few', false: false });
  assert.deepEqual([seen.json.people30, seen.json.ready, seen.json.version, seen.json.hidden_reports], [3, true, 4, 0]);
  assert.deepEqual(seen.json.steps, { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1 });
  w.t.db.prepare("UPDATE user_profiles SET display_name = 'Renamed' WHERE user_id = ?").run(target.userId);
  assert.equal((await view(w, w.mod, c.code)).json.person.name_changed, true);

  // The page from before the new name decides nothing.
  answered(await decide(w, w.mod, c, { outcome: 'dismissed' }), 409, { error: 'stale_case' });
  answered(await decide(w, w.mod, caseOf(w, target), { outcome: 'dismissed', note: 'n', false_reports: [2] }), 200, OK);
  const all = [list, seen, await view(w, w.admin, c.code), await call(w, w.admin, 'GET', '/api/staff/cases?state=decided'),
    await call(w, w.mod, 'GET', '/api/staff/cases'), await call(w, w.admin, 'GET', '/api/staff/cases')];
  for (const res of all) {
    for (const who of reporters) {
      for (const secret of [who.userId, who.publicId, who.name]) assert.ok(!res.text.includes(secret), secret);
    }
    assert.ok(!res.text.includes(target.userId));
  }
  const done = all[2].json;
  assert.deepEqual([done.state, done.outcome, done.decided_by, done.note, done.reports[1].false], ['decided', 'dismissed', 'Moderator', 'n', true]);
  assert.equal(all[3].json.items[0].decided_by, 'Moderator');
});

test('a new name or description makes an open case stale, a save that changes neither does not', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'BadName');
  const c = await opened(w, target);
  const patch = async (body) => answered(await call(w, target, 'PATCH', '/api/me/profile', body), 200);
  const version = () => caseOf(w, target).version;
  const before = version();
  await patch({ display_name: 'BadName', bio: '' });
  await patch({ avatar: { kind: 'builtin', id: 2 } });
  assert.equal(version(), before);
  await patch({ display_name: 'CleanName' });
  assert.equal(version(), before + 1);
  await patch({ bio: 'words' });
  assert.equal(version(), before + 2);
  answered(await decide(w, w.mod, { ...c, version: before }, { outcome: 'actioned', rule: 4, measures: [{ kind: 'name', days: 0 }] }), 409, { error: 'stale_case' });
  assert.equal(sanctionsOf(w, target).length, 0);
  assert.equal((await view(w, w.mod, c.code)).json.person.name, 'CleanName');

  // The decision that takes the name away closes the case first, and a later name leaves it alone.
  answered(await decide(w, w.mod, caseOf(w, target), { outcome: 'actioned', rule: 4, measures: [{ kind: 'name', days: 0 }] }), 200, OK);
  const decided = version();
  await patch({ display_name: 'Third' });
  assert.equal(version(), decided);
});

test('looking at a case is logged once an hour for the same person', async (ctx) => {
  const w = await world(ctx);
  const c = await opened(w, await person(w, 'Target'));
  const views = () => w.t.db.prepare("SELECT count(*) n FROM moderation_log WHERE action = 'case_viewed'").get().n;
  await view(w, w.mod, c.code);
  await view(w, w.mod, c.code);
  assert.equal(views(), 1);
  await view(w, w.admin, c.code);
  assert.equal(views(), 2);
  await view(w, w.mod, '0123456789');
  assert.equal(views(), 2);
  await later(w, 3601);
  await view(w, w.mod, c.code);
  assert.equal(views(), 3);
});

test('a conflict of interest hides a case like one that does not exist', async (ctx) => {
  const w = await world(ctx);
  const names = ['Friend', 'Asked', 'Blocked', 'Tied', 'Reported'];
  const people = [];
  for (const name of names) people.push(await person(w, name));
  const [friend, asked, blocked, tied, reported] = people;
  friendship(w, w.mod, friend);
  friendship(w, asked, w.mod, 'pending');
  w.t.db.prepare('INSERT INTO user_blocks(blocker_id,blocked_id,created_at) VALUES (?,?,?)').run(w.mod.userId, blocked.userId, now());
  friendship(w, w.mod, tied);
  w.t.db.prepare('DELETE FROM friendships WHERE user_lo = min(?1, ?2) AND user_hi = max(?1, ?2)').run(w.mod.userId, tied.userId);
  for (const who of people.slice(0, 4)) await opened(w, who);
  await opened(w, reported, { from: w.mod });
  await opened(w, w.admin);
  await login(w, w.mod);
  const missing = bytes(await view(w, w.mod, '0123456789'));
  assert.deepEqual((await call(w, w.mod, 'GET', '/api/staff/cases')).json.items, []);
  for (const who of [...people, w.admin]) {
    const c = caseOf(w, who);
    assert.equal(bytes(await view(w, w.mod, c.code)), missing, who.name);
    assert.equal(bytes(await decide(w, w.mod, c, { outcome: 'dismissed' })), missing, who.name);
    assert.equal(bytes(await escalate(w, w.mod, c)), missing, who.name);
  }
  assert.equal(w.t.db.prepare('SELECT count(*) n FROM moderation_cases WHERE decided_at IS NOT NULL').get().n, 0);
  // The administrator sees all but the case about the administrator.
  assert.equal((await call(w, w.admin, 'GET', '/api/staff/cases')).json.items.length, 5);
  assert.equal(bytes(await view(w, w.admin, caseOf(w, w.admin).code)), missing);
  assert.equal(bytes(await decide(w, w.admin, caseOf(w, w.admin), { outcome: 'dismissed' })), missing);
  assert.equal(bytes(await call(w, w.mod, 'GET', '/api/staff/cases?state=decided')), missing);
  for (const query of ['?state=all', '?page=-1', '?page=x']) answered(await call(w, w.mod, 'GET', '/api/staff/cases' + query), 400);
});

test('a decision is taken once, on the page that is current, and within the table for a moderator', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  const first = await opened(w, target);
  await opened(w, target); // a second report
  answered(await decide(w, w.mod, first, actioned(1, ['warning', 0])), 409, { error: 'stale_case' });
  const c = caseOf(w, target);
  for (const body of [actioned(1, ['suspension', 1]), actioned(1, ['name', 30]), actioned(1, ['social', 1]), actioned(3, ['name', 0]),
    actioned(3, ['social', 7]), actioned(4, ['suspension', 30]), actioned(4, ['suspension', null]), actioned(4, ['name', 31])]) {
    answered(await decide(w, w.mod, c, body), 409, { error: 'over_scale' });
  }
  for (const body of [{ outcome: 'actioned', rule: 1, measures: [] }, actioned(8, ['warning', 0]), actioned(1, ['warning', 1]),
    actioned(1, ['social', 0]), actioned(1, ['suspension', 0]), actioned(1, ['name', 3651]), actioned(1, ['warning', 0], ['warning', 0]),
    { outcome: 'dismissed', measures: [{ kind: 'warning', days: 0 }] }, { ...actioned(1, ['warning', 0]), false_reports: [1] },
    { outcome: 'dismissed', note: 'x'.repeat(501) }, { outcome: 'maybe' }, { outcome: 'dismissed', version: 0 }]) {
    answered(await decide(w, w.mod, c, body), 400, { error: 'bad_request' });
  }
  confirm(w, w.mod, now() - 901);
  answered(await decide(w, w.mod, c, { outcome: 'dismissed' }), 401, { error: 'staff_confirm' });
  confirm(w, w.mod);
  answered(await decide(w, w.mod, c, actioned(1, ['name', 0], ['warning', 0])), 200, OK);
  assert.deepEqual(sanctionsOf(w, target).map((s) => [s.kind, s.rule, s.step, s.by_role, s.outcome, s.offence]),
    [['name', 1, 1, 'moderator', 'done', c.code], ['warning', 1, 1, 'moderator', 'done', c.code]]);
  answered(await decide(w, w.mod, c, actioned(1, ['warning', 0])), 409, { error: 'case_decided' });
  answered(await decide(w, w.admin, c, { outcome: 'dismissed' }), 409, { error: 'case_decided' });
  assert.equal(sanctionsOf(w, target).length, 2);
});

test('the same press twice, both past the checks of the route, adds the sanctions once', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  const c = await opened(w, target);
  const { DB } = w.t.env;
  // Both requests read the open case before either writes.
  let waiting = null;
  w.t.env.DB = { ...DB, batch: async (list) => {
    if (list.some((s) => s.sql.includes('UPDATE moderation_cases AS c'))) {
      if (!waiting) await new Promise((release) => { waiting = release; });
      else setTimeout(waiting);
    }
    return DB.batch(list);
  } };
  const both = await Promise.all([1, 2].map(() => decide(w, w.mod, c, actioned(1, ['warning', 0], ['name', 0]))));
  w.t.env.DB = DB;
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], both.map((r) => r.text).join());
  assert.deepEqual(both.find((r) => r.status === 409).json, { error: 'case_decided' });
  assert.equal(sanctionsOf(w, target).length, 2);
});

test('the steps grow by offence and the administrator is not bound by the table', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  const round = async (who, body) => {
    await later(w, 2 * DAY, target);
    const c = await opened(w, target);
    return decide(w, who, c, body);
  };
  answered(await round(w.mod, actioned(1, ['name', 0], ['warning', 0])), 200);
  answered(await round(w.mod, actioned(1, ['name', 30])), 200);
  await later(w, 31 * DAY, target);
  const c = await opened(w, target);
  assert.equal((await view(w, w.mod, c.code)).json.steps[1], 3);
  answered(await decide(w, w.mod, c, actioned(1, ['suspension', 7])), 200);
  assert.equal(statusOf(w, target), 'suspended');
  assert.deepEqual(sanctionsOf(w, target).map((s) => s.step), [1, 1, 2, 3]);
  // A suspended person can still be judged, and a second suspension is refused.
  await later(w, DAY);
  const again = () => {
    w.t.db.prepare('INSERT INTO moderation_cases(user_id, opened_at) VALUES (?, ?)').run(target.userId, now());
    return caseOf(w, target);
  };
  const open = again();
  answered(await decide(w, w.admin, open, actioned(4, ['suspension', null])), 409, { error: 'sanction_exists' });
  answered(await decide(w, w.admin, open, actioned(4, ['name', null], ['bio', 90], ['social', 3650])), 200);
  w.t.db.prepare('INSERT INTO moderation_cases(user_id, opened_at, level) VALUES (?, ?, ?)').run(w.mod.userId, now(), 'admin');
  answered(await decide(w, w.admin, caseOf(w, w.mod), actioned(1, ['warning', 0])), 409, { error: 'sanction_target' });
});

test('a warning is shown until it is seen, and takes one appeal', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  const c = await opened(w, target);
  answered(await decide(w, w.mod, c, actioned(3, ['warning', 0])), 200);
  assert.equal((await summary(w, target)).sanctions, 1);
  assert.equal('cases' in await summary(w, target), false);
  const [item] = answered(await own(w, target), 200).json.items;
  assert.deepEqual(item, { code: item.code, kind: 'warning', rule: 3, step: 1, created_at: item.created_at, ends_at: null,
    state: 'done', seen: false, final: false, can_appeal: true, appeal: null });
  const stranger = await person(w, 'Stranger');
  answered(await call(w, stranger, 'POST', `/api/me/moderation/${item.code}/seen`, {}), 404);
  answered(await appeal(w, stranger, item.code), 404);
  answered(await call(w, target, 'POST', `/api/me/moderation/${item.code}/seen`, {}), 200, OK);
  answered(await call(w, target, 'POST', `/api/me/moderation/${item.code}/seen`, {}), 200, OK);
  assert.equal((await summary(w, target)).sanctions, 0);
  assert.equal((await own(w, target)).json.items[0].seen, true);
  for (const text of ['', '   ', 'x'.repeat(1001), 'a\0']) answered(await appeal(w, target, item.code, text), 400);
  answered(await appeal(w, target, item.code, 'x'.repeat(1000)), 200, OK);
  answered(await appeal(w, target, item.code), 409, { error: 'appeal_closed' });
  assert.deepEqual((await own(w, target)).json.items[0].appeal, { created_at: now(), answer: null, answered_at: null });
  assert.equal((await summary(w, w.admin)).cases, 1);
  assert.equal((await summary(w, w.mod)).cases, 0);
  await fill(w, 'appeal:user', target.userId);
  answered(await appeal(w, target, item.code), 429, { error: 'rate_limited' });
});

test('a decision of the administrator takes no appeal, and a late one is closed', async (ctx) => {
  const w = await world(ctx);
  const [a, b] = [await person(w, 'A'), await person(w, 'B')];
  answered(await decide(w, w.admin, await opened(w, a), actioned(1, ['warning', 0])), 200);
  answered(await decide(w, w.mod, await opened(w, b), actioned(1, ['warning', 0])), 200);
  const first = (await own(w, a)).json.items[0];
  assert.deepEqual([first.final, first.can_appeal], [true, false]);
  answered(await appeal(w, a, first.code), 409, { error: 'decision_final' });
  await later(w, 30 * DAY + 1, b);
  const late = (await own(w, b)).json.items[0];
  assert.equal(late.can_appeal, false);
  answered(await appeal(w, b, late.code), 409, { error: 'appeal_closed' });
});

test('a lock on the name and the description keeps them, saves the rest and ends by itself', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target', { games: [901] });
  ranked(w, target, 901);
  w.t.db.prepare("UPDATE user_social_settings SET search_key = 'target', discoverability = 'search' WHERE user_id = ?").run(target.userId);
  w.t.db.prepare("UPDATE user_profiles SET bio = 'words' WHERE user_id = ?").run(target.userId);
  answered(await decide(w, w.mod, await opened(w, target), actioned(4, ['name', 30], ['bio', 10])), 200);
  const ends = now() + 30 * DAY;
  assert.deepEqual({ ...profileOf(w, target) }, { display_name: null, bio: '', avatar_kind: 'initials', avatar_id: null });
  assert.equal(w.t.db.prepare('SELECT search_key FROM user_social_settings WHERE user_id = ?').get(target.userId).search_key, null);
  answered(await patch(w, target, { display_name: 'Again', avatar: { kind: 'builtin', id: 3 } }), 409, { error: 'name_locked', until: ends });
  assert.deepEqual({ ...profileOf(w, target) }, { display_name: null, bio: '', avatar_kind: 'builtin', avatar_id: 3 });
  answered(await patch(w, target, { bio: 'new words' }), 409, { error: 'bio_locked', until: now() + 10 * DAY });
  answered(await patch(w, target, { display_name: 'Again', bio: 'new words', avatar: { kind: 'builtin', id: 4 } }), 409, { error: 'name_locked', until: ends });
  assert.deepEqual({ ...profileOf(w, target) }, { display_name: null, bio: '', avatar_kind: 'builtin', avatar_id: 4 });
  answered(await patch(w, target, { display_name: null, bio: '' }), 200);
  // Without a name there is no place in the rating, and no new consent.
  answered(await call(w, target, 'PATCH', '/api/me/privacy', { leaderboard: 'public' }), 409, { error: 'profile_name_required' });
  // The rules hold with moderation switched off.
  w.t.env.MODERATION = 'disabled';
  answered(await patch(w, target, { display_name: 'Again' }), 409, { error: 'name_locked', until: ends });
  w.t.env.MODERATION = 'enabled';
  await later(w, 11 * DAY, target);
  answered(await patch(w, target, { bio: 'new words' }), 200);
  await later(w, 20 * DAY, target);
  assert.deepEqual((await own(w, target)).json.items.map((s) => s.state), ['expired', 'expired']);
  answered(await patch(w, target, { display_name: 'Again' }), 200);
  assert.equal(w.t.db.prepare("SELECT level FROM user_privacy WHERE user_id = ? AND category = 'leaderboard'").get(target.userId).level, 'private');
  answered(await call(w, target, 'PATCH', '/api/me/privacy', { leaderboard: 'public' }), 200);
});

test('a restriction of requests stops requests and links, and leaves consent', async (ctx) => {
  const w = await world(ctx);
  const [target, asked, asker, other] = [await person(w, 'Target'), await person(w, 'Asked'), await person(w, 'Asker'), await person(w, 'Other')];
  const send = (from, to, more = {}) => call(w, from, 'POST', '/api/me/friend-requests', { to: to.publicId, ...more });
  const link = () => call(w, target, 'POST', '/api/me/invites/link', {});
  answered(await send(target, asked), 201);
  answered(await send(asker, target), 201);
  const code = answered(await link(), 200).json.link.code;
  answered(await decide(w, w.admin, await opened(w, target, { rule: 3 }), actioned(3, ['social', 7])), 200);
  const until = now() + 7 * DAY;
  const refused = { error: 'social_restricted', until };
  assert.equal(w.t.db.prepare('SELECT count(*) n FROM invite_links').get().n, 0);
  answered(await send(target, asked), 409, refused); // the request sent before was taken back
  answered(await send(target, other), 409, refused);
  answered(await link(), 409, refused);
  answered(await call(w, asker, 'POST', '/api/me/invites/open', { code }), 404);
  answered(await send(target, other, { invite: 'x'.repeat(22) }), 404, { error: 'invite_unavailable' });
  answered(await send(target, asker), 200, { relation: 'friend' }); // consent to the request of another
  answered(await send(other, target), 201);
  answered(await call(w, target, 'POST', `/api/me/friend-requests/${other.publicId}/accept`, {}), 200);
  w.t.env.MODERATION = 'disabled';
  answered(await link(), 409, refused);
  answered(await send(target, asked), 409, refused);
  w.t.env.MODERATION = 'enabled';
  await later(w, 7 * DAY + 1, target);
  answered(await send(target, asked), 201);
  answered(await link(), 200);
});

test('an invitation of another does not get round a restriction, and a letter says why', async (ctx) => {
  const w = await world(ctx, { INVITE_MAIL: 'enabled', INVITE_KEYS: 'k'.repeat(40) });
  const [host, target] = [await person(w, 'Host'), await person(w, 'Target', { age: DAY, games: [901] })];
  const code = answered(await call(w, host, 'POST', '/api/me/invites/link', {}), 200).json.link.code;
  assert.equal(answered(await call(w, host, 'GET', '/api/me/invites'), 200).json.mail, 'ready');
  answered(await decide(w, w.admin, await opened(w, target), actioned(6, ['social', null])), 200);
  answered(await call(w, target, 'POST', '/api/me/friend-requests', { to: host.publicId, invite: code }), 409, { error: 'social_restricted', until: null });
  assert.equal(w.t.db.prepare('SELECT count(*) n FROM invite_joins').get().n, 0);
  answered(await call(w, target, 'POST', '/api/me/invites/mail', { email: 'friend@example.test' }), 409, { error: 'social_restricted', until: null });
  assert.equal(w.t.mail.length, 0);
});

test('a suspension closes the sessions at once and ends with its term', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  answered(await decide(w, w.mod, await opened(w, target, { rule: 5 }), actioned(1, ['warning', 0])), 200);
  await later(w, 2 * DAY, target);
  const c = await opened(w, target);
  answered(await escalate(w, w.mod, c, { rule: 5, days: 7, note: 'fraud' }), 200, OK);
  assert.equal(statusOf(w, target), 'suspended');
  answered(await own(w, target), 401);
  await clean(w);
  assert.equal(statusOf(w, target), 'suspended');
  await later(w, 7 * DAY + 1);
  await clean(w);
  assert.equal(statusOf(w, target), 'active');
  await login(w, target);
  assert.deepEqual((await own(w, target)).json.items.map((s) => [s.kind, s.state]), [['suspension', 'expired'], ['warning', 'done']]);
});

test('a hand-over goes to the administrator with its reason, and stops only where the table allows it', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  const c = await opened(w, target);
  for (const body of [{ rule: 1, days: 7 }, { rule: 3, days: 7 }]) answered(await escalate(w, w.mod, c, body), 409, { error: 'over_scale' });
  for (const body of [{ rule: 5 }, { days: 7 }, { rule: 5, days: 8 }, { rule: 5, days: 0 }]) answered(await escalate(w, w.mod, c, body), 400);
  answered(await escalate(w, w.mod, c, { note: 'look at this' }), 200, OK);
  const after = caseOf(w, target);
  assert.deepEqual([after.level, after.version, after.note, statusOf(w, target)], ['admin', c.version + 1, 'look at this', 'active']);
  answered(await view(w, w.mod, c.code), 404);
  answered(await decide(w, w.mod, after, { outcome: 'dismissed' }), 404);
  answered(await escalate(w, w.admin, after), 409, { error: 'stale_case' });
  const seen = answered(await view(w, w.admin, c.code), 200).json;
  assert.deepEqual([seen.escalated_by, seen.interim, seen.note], ['Moderator', null, 'look at this']);
  answered(await decide(w, w.admin, after, { outcome: 'dismissed' }), 200);
  assert.equal(caseOf(w, target).note, 'look at this');
});

// A moderator stops a person for 7 days and hands over; the administrator has the last word.
async function stopped(ctx, { rule = 5, appealed = false } = {}) {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  const c = await opened(w, target, { rule });
  answered(await escalate(w, w.mod, c, { rule, days: 7 }), 200);
  const interim = w.t.db.prepare('SELECT id FROM sanctions WHERE user_id = ?').get(target.userId);
  // The suspended person's own route is that of the next subphase: the appeal is written directly.
  if (appealed) w.t.db.prepare('INSERT INTO appeals(sanction_id, text, created_at) VALUES (?, ?, ?)').run(interim.id, 'please', now());
  return { w, target, c: caseOf(w, target) };
}
const rows = (w, target) => sanctionsOf(w, target).map((s) => [s.kind, s.step, s.by_role, s.outcome]);
const answer = (w) => w.t.db.prepare('SELECT outcome, decided_by FROM appeals').get();

test('the administrator puts another term in the place of the interim one, and it counts once', async (ctx) => {
  const { w, target, c } = await stopped(ctx, { appealed: true });
  const seen = (await view(w, w.admin, c.code)).json;
  assert.deepEqual([seen.interim.kind, seen.interim.state, seen.past], ['suspension', 'active', []]);
  const shape = ['code', 'kind', 'rule', 'step', 'created_at', 'ends_at', 'state'];
  assert.deepEqual(Object.keys(seen.interim), [...shape, 'appeal']);
  answered(await decide(w, w.admin, c, actioned(5, ['suspension', null])), 200, OK);
  assert.deepEqual(rows(w, target), [['suspension', 1, 'moderator', 'replaced'], ['suspension', 1, 'admin', null]]);
  assert.equal(answer(w).outcome, 'kept');
  assert.equal(statusOf(w, target), 'suspended');
  w.t.db.prepare('INSERT INTO moderation_cases(user_id, opened_at) VALUES (?, ?)').run(target.userId, now());
  const after = (await view(w, w.admin, caseOf(w, target).code)).json;
  assert.equal(after.steps[5], 2);
  assert.deepEqual(after.past.map(Object.keys), [shape]); // the replaced one is not shown
});

test('a dismissed hand-over lifts the interim suspension and answers the appeal', async (ctx) => {
  const { w, target, c } = await stopped(ctx, { appealed: true });
  answered(await decide(w, w.admin, c, { outcome: 'dismissed' }), 200, OK);
  assert.deepEqual(rows(w, target), [['suspension', 1, 'moderator', 'lifted']]);
  assert.deepEqual([answer(w).outcome, answer(w).decided_by], ['lifted', w.admin.userId]);
  assert.equal(statusOf(w, target), 'active');
});

test('a milder decision lifts the interim one, also one whose term is over', async (ctx) => {
  const { w, target, c } = await stopped(ctx);
  await later(w, 8 * DAY);
  await clean(w);
  assert.deepEqual(rows(w, target), [['suspension', 1, 'moderator', 'expired']]);
  answered(await decide(w, w.admin, c, actioned(5, ['warning', 0])), 200, OK);
  assert.deepEqual(rows(w, target), [['suspension', 1, 'moderator', 'lifted'], ['warning', 1, 'admin', 'done']]);
});

test('a term that is over and followed by another stays one offence', async (ctx) => {
  const { w, target, c } = await stopped(ctx);
  await later(w, 8 * DAY);
  answered(await decide(w, w.admin, c, actioned(5, ['suspension', 30])), 200, OK);
  assert.deepEqual(sanctionsOf(w, target).map((s) => s.step), [1, 1]);
  assert.equal(statusOf(w, target), 'suspended');
});

test('what was lifted on appeal the same moderator does not give again', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  answered(await decide(w, w.mod, await opened(w, target), actioned(1, ['name', 0])), 200);
  answered(await appeal(w, target, (await own(w, target)).json.items[0].code), 200);
  w.t.db.prepare("UPDATE appeals SET decided_at = ?, decided_by = ?, outcome = 'lifted'").run(now(), w.admin.userId);
  await later(w, 2 * DAY, target);
  const c = await opened(w, target);
  answered(await decide(w, w.mod, c, actioned(1, ['name', 0])), 409, { error: 'appeal_lifted' });
  assert.equal(caseOf(w, target).decided_at, null, 'the whole batch is undone');
});

test('a moderator has sixty decisions a day', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  const c = await opened(w, target);
  const next = await opened(w, await person(w, 'Next'));
  const filler = await person(w, 'Filler');
  // Sixty decided cases of the moderator, as if decided before.
  for (let i = 0; i < 60; i++) {
    w.t.db.prepare('INSERT INTO moderation_cases(user_id, opened_at) VALUES (?, ?)').run(filler.userId, now());
    w.t.db.prepare("INSERT INTO reports(case_id, reporter_id, n, rule, relation, created_at) VALUES (?, ?, 1, 1, 'none', ?)")
      .run(caseOf(w, filler).id, w.admin.userId, now());
    w.t.db.prepare("UPDATE moderation_cases SET decided_at = ?, decided_by = ?, outcome = 'dismissed', version = version + 1 WHERE decided_at IS NULL AND user_id = ?")
      .run(now(), i ? w.mod.userId : w.admin.userId, filler.userId);
  }
  await login(w, w.mod);
  answered(await decide(w, w.mod, c, { outcome: 'dismissed' }), 200); // the sixtieth
  answered(await decide(w, w.mod, next, { outcome: 'dismissed' }), 429, { error: 'staff_daily_limit' });
  answered(await escalate(w, w.mod, next), 429, { error: 'staff_daily_limit' });
  answered(await decide(w, w.admin, next, { outcome: 'dismissed' }), 200);
});

test('a moderator has thirty sanctions a day', async (ctx) => {
  const w = await world(ctx);
  for (let i = 0; i < 10; i++) {
    const about = await person(w, `S${i}`);
    answered(await decide(w, w.mod, await opened(w, about), actioned(4, ['name', 0], ['bio', 0], ['warning', 0])), 200);
  }
  const last = await opened(w, await person(w, 'Last'));
  answered(await decide(w, w.mod, last, actioned(1, ['warning', 0])), 429, { error: 'staff_daily_limit' });
});

test('false marks stop reports, count for the trust and are taken back by the administrator only', async (ctx) => {
  const w = await world(ctx);
  const liar = await person(w, 'Liar');
  const codes = [];
  for (const name of ['A', 'B', 'C']) {
    const about = await person(w, name);
    const c = await opened(w, about, { from: liar, rule: 3 });
    codes.push(c.code);
    answered(await decide(w, w.mod, c, { outcome: 'dismissed', false_reports: [1] }), 200);
  }
  const about = await person(w, 'D');
  await login(w, liar);
  w.t.db.prepare('DELETE FROM auth_limits').run();
  answered(await report(w, liar, about), 403, { error: 'reports_off', until: now() + 30 * DAY });
  assert.equal((await own(w, liar)).json.reports_off_until, now() + 30 * DAY);
  const clear = (who, code, n = 1) => call(w, who, 'POST', `/api/staff/cases/${code}/reports/${n}/clear`, {});
  answered(await clear(w.mod, codes[0]), 404);
  answered(await clear(w.admin, codes[0], 2), 404);
  answered(await clear(w.admin, codes[0]), 200, OK);
  answered(await clear(w.admin, codes[0]), 404);
  assert.equal((await own(w, liar)).json.reports_off_until, null);
  answered(await report(w, liar, about), 202);
  const seen = (await view(w, w.mod, caseOf(w, about).code)).json;
  assert.equal(seen.reports[0].trust, 'bad');
});

test('a role taken away between the checks and the write changes nothing', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  const c = await opened(w, target);
  const { DB } = w.t.env;
  w.t.env.DB = { ...DB, batch: async (list) => {
    if (list.some((s) => s.sql.includes('UPDATE moderation_cases AS c'))) {
      w.t.db.prepare('UPDATE staff SET revoked_by = ?, revoked_at = ? WHERE user_id = ?').run(w.admin.userId, now(), w.mod.userId);
    }
    return DB.batch(list);
  } };
  const res = await decide(w, w.mod, c, actioned(1, ['warning', 0]));
  w.t.env.DB = DB;
  assert.equal(res.status, 404, res.text);
  assert.equal(caseOf(w, target).decided_at, null);
  assert.equal(sanctionsOf(w, target).length, 0);
});

test('terms: texts after 90 days, everything closed after a year', async (ctx) => {
  const w = await world(ctx);
  const [target, friend] = [await person(w, 'Target'), await person(w, 'Friend')];
  answered(await decide(w, w.mod, await opened(w, target, { text: 'words' }), { ...actioned(1, ['warning', 0]), note: 'note' }), 200);
  answered(await appeal(w, target, (await own(w, target)).json.items[0].code), 200);
  friendship(w, w.mod, friend);
  w.t.db.prepare('DELETE FROM friendships').run();
  const texts = () => ({ ...w.t.db.prepare('SELECT r.text, r.name_seen, c.note FROM reports r JOIN moderation_cases c ON c.id = r.case_id').get() });
  const count = (table) => w.t.db.prepare(`SELECT count(*) n FROM ${table}`).get().n;
  w.time.pass(91 * DAY);
  await clean(w);
  assert.deepEqual(texts(), { text: 'words', name_seen: 'Target', note: 'note' }, 'an appeal waits');
  assert.equal(count('staff_ties'), 0);
  w.t.db.prepare("UPDATE appeals SET decided_at = ?, decided_by = ?, outcome = 'kept'").run(now(), w.admin.userId);
  await clean(w);
  assert.deepEqual(texts(), { text: null, name_seen: null, note: null });
  w.time.pass(91 * DAY);
  await clean(w);
  assert.equal(w.t.db.prepare('SELECT text FROM appeals').get().text, null);
  w.time.pass(200 * DAY);
  await clean(w);
  assert.deepEqual([count('sanctions'), count('appeals'), count('moderation_cases'), count('reports')], [0, 0, 0, 0]);
  assert.ok(count('moderation_log') > 0);
  w.time.pass(500 * DAY);
  await clean(w);
  assert.equal(count('moderation_log'), 0);
});

test('the cleanup runs with signing in only when moderation is on, and its failure stops nothing', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  answered(await decide(w, w.mod, await opened(w, target, { rule: 5 }), actioned(1, ['name', 0])), 200);
  answered(await decide(w, w.admin, await opened(w, await person(w, 'Gone')), actioned(1, ['suspension', 1])), 200);
  const open = () => w.t.db.prepare('SELECT count(*) n FROM sanctions WHERE closed_at IS NULL').get().n;
  w.time.pass(2 * DAY);
  let ip = 1;
  const register = () => call(w, null, 'POST', '/api/auth/email/register', { email: 'owner@example.test' }, { 'CF-Connecting-IP': `192.0.2.${ip++}` });
  w.t.env.MODERATION = 'disabled';
  answered(await register(), 202);
  assert.equal(open(), 1);
  w.t.env.MODERATION = 'enabled';
  w.t.env.DB = { ...w.t.env.DB }; // another isolate
  answered(await register(), 202);
  assert.equal(open(), 0);
  w.t.db.exec('DROP TABLE suspended_visits');
  w.t.env.DB = { ...w.t.env.DB };
  answered(await register(), 202);
});

test('without migration 0011 and with moderation off the older routes work', async (ctx) => {
  const w = await world(ctx, { MODERATION: 'disabled' });
  const [a, b] = [await person(w, 'A'), await person(w, 'B')];
  w.t.db.exec(readFileSync(new URL('../worker/rollback/0011_down.sql', import.meta.url), 'utf8'));
  answered(await patch(w, a, { display_name: 'New', bio: 'words' }), 200);
  answered(await call(w, a, 'POST', '/api/me/friend-requests', { to: b.publicId }), 201);
  answered(await call(w, a, 'POST', '/api/me/invites/link', {}), 200);
  assert.deepEqual(Object.keys(await summary(w, a)), ['incoming', 'outgoing', 'friends', 'unread', 'waiting']);
  answered(await own(w, a), 404);
});

test('three different people make requests punishable for a moderator, a mark of a false one takes that back', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  for (let i = 0; i < 3; i++) await opened(w, target, { rule: 3 });
  // Two of the three turn out to be false: one more person is then only the second.
  answered(await decide(w, w.mod, caseOf(w, target), { outcome: 'dismissed', false_reports: [1, 2] }), 200, OK);
  const next = await opened(w, target, { rule: 3 });
  const seen = (await view(w, w.mod, next.code)).json;
  assert.deepEqual([seen.people30, seen.ready], [2, false]);
  answered(await decide(w, w.mod, next, actioned(3, ['social', 7])), 409, { error: 'over_scale' });
  const ready = await opened(w, target, { rule: 3 });
  assert.equal((await view(w, w.mod, ready.code)).json.ready, true);
  answered(await decide(w, w.mod, ready, actioned(3, ['social', 7])), 200, OK);
  assert.deepEqual(sanctionsOf(w, target).map((s) => [s.kind, s.ends_at - s.created_at]), [['social', 7 * DAY]]);
});

// --- findings of the independent look at 0011 --------------------------------------------------------

test('an offence the administrator has decided again takes no appeal through the old row', async (ctx) => {
  const { w, target, c } = await stopped(ctx);
  await later(w, 8 * DAY);
  await clean(w);
  answered(await decide(w, w.admin, c, actioned(5, ['suspension', 30])), 200, OK);
  assert.deepEqual(rows(w, target), [['suspension', 1, 'moderator', 'expired'], ['suspension', 1, 'admin', null]]);
  // The suspended person's own route is that of the next subphase: here the account is let in again.
  w.t.db.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(target.userId);
  await login(w, target);
  const { items } = answered(await own(w, target), 200).json;
  assert.deepEqual(items.map((s) => [s.state, s.final, s.can_appeal]), [['active', true, false], ['expired', true, false]]);
  for (const item of items) answered(await appeal(w, target, item.code), 409, { error: 'decision_final' });
  assert.equal(w.t.db.prepare('SELECT count(*) n FROM appeals').get().n, 0);
});

test('the administrator who loses the race for a case adds nothing to it', async (ctx) => {
  // Deciding and passing on with a suspension: the trigger alone would let the first through.
  for (const send of [(w, c) => decide(w, w.admin, c, actioned(1, ['warning', 0])), (w, c) => escalate(w, w.admin, c, { rule: 1, days: 7 })]) {
    const w = await world(ctx);
    const target = await person(w, 'Target');
    const c = await opened(w, target);
    const { DB } = w.t.env;
    let raced = false;
    w.t.env.DB = { ...DB, batch: async (list) => {
      if (!raced && list.some((s) => s.sql.includes('UPDATE moderation_cases AS c'))) {
        raced = true;
        answered(await decide(w, w.mod, c, { outcome: 'dismissed' }), 200);
      }
      return DB.batch(list);
    } };
    answered(await send(w, c), 409, { error: 'case_decided' });
    w.t.env.DB = DB;
    assert.equal(sanctionsOf(w, target).length, 0);
  }
});

test('requests are punishable again only after a report made since the warning', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  answered(await decide(w, w.mod, await opened(w, target, { rule: 3 }), actioned(3, ['warning', 0])), 200);
  await later(w, 2 * DAY, target);
  const c = await opened(w, target, { rule: 1 });
  assert.equal((await view(w, w.mod, c.code)).json.ready, false);
  answered(await decide(w, w.mod, c, actioned(3, ['social', 7])), 409, { error: 'over_scale' });
  const again = await opened(w, target, { rule: 3 });
  assert.equal((await view(w, w.mod, again.code)).json.ready, true);
  answered(await decide(w, w.mod, again, actioned(3, ['social', 7])), 200, OK);
});

test('the texts of a case nobody decides go after a year', async (ctx) => {
  const w = await world(ctx);
  await opened(w, await person(w, 'Target'), { text: 'words' });
  const texts = () => ({ ...w.t.db.prepare('SELECT text, name_seen FROM reports').get() });
  w.time.pass(364 * DAY);
  await clean(w);
  assert.deepEqual(texts(), { text: 'words', name_seen: 'Target' });
  w.time.pass(2 * DAY);
  await clean(w);
  assert.deepEqual(texts(), { text: null, name_seen: null });
});

test('a clock behind the rows does not write a time before them', async (ctx) => {
  // With an appeal the trigger of its answer closes the sanction, without one the route does.
  for (const appealed of [true, false]) {
    const { w, target, c } = await stopped(ctx, { appealed });
    w.time.pass(-30);
    answered(await decide(w, w.admin, c, { outcome: 'dismissed' }), 200, OK);
    assert.deepEqual(rows(w, target), [['suspension', 1, 'moderator', 'lifted']]);
    assert.equal(w.t.db.prepare('SELECT closed_at - created_at AS d FROM sanctions').get().d, 0);
    if (appealed) assert.equal(w.t.db.prepare('SELECT decided_at - created_at AS d FROM appeals').get().d, 0);
  }
});

test('an appeal filed after the page was read makes the case another one', async (ctx) => {
  const { w, target, c } = await stopped(ctx);
  const before = (await view(w, w.admin, c.code)).json;
  assert.equal(before.interim.appeal, null);
  const [{ code }] = sanctionsOf(w, target);
  w.t.db.prepare("INSERT INTO appeals(sanction_id, text, created_at) SELECT id, 'please', ?2 FROM sanctions WHERE code = ?1").run(code, now());
  answered(await decide(w, w.admin, before, actioned(5, ['suspension', null])), 409, { error: 'stale_case' });
  assert.equal(answer(w).outcome, null, 'still waits');
  const after = (await view(w, w.admin, c.code)).json;
  assert.equal(after.version, before.version + 1);
  assert.deepEqual(after.interim.appeal, { text: 'please', asked_at: now() });
  answered(await decide(w, w.admin, after, actioned(5, ['suspension', null])), 200, OK);
  assert.equal(answer(w).outcome, 'kept');
});

test('the note of a case nobody decides goes after a year, and the case is another one', async (ctx) => {
  const w = await world(ctx);
  const c = await opened(w, await person(w, 'Target'), { rule: 5 });
  answered(await escalate(w, w.mod, c, { note: 'about the person' }), 200);
  const state = () => ({ ...w.t.db.prepare('SELECT note, version FROM moderation_cases').get() });
  const { version } = state();
  w.time.pass(364 * DAY);
  await clean(w);
  assert.deepEqual(state(), { note: 'about the person', version });
  w.time.pass(2 * DAY);
  await clean(w);
  assert.deepEqual(state(), { note: null, version: version + 1 });
  await clean(w);
  assert.equal(state().version, version + 1);
});

test('signing in runs the terms counted in days once an hour, what is over every minute', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  answered(await decide(w, w.admin, await opened(w, target), actioned(1, ['suspension', 1])), 200);
  let ip = 1;
  const register = () => call(w, null, 'POST', '/api/auth/email/register', { email: 'owner@example.test' }, { 'CF-Connecting-IP': `192.0.2.${ip++}` });
  const open = () => w.t.db.prepare('SELECT count(*) n FROM sanctions WHERE closed_at IS NULL').get().n;
  // A tie that is old enough to go.
  const tie = () => w.t.db.prepare('INSERT OR REPLACE INTO staff_ties VALUES (?,?,?)').run(w.mod.userId, target.userId, now() - 91 * DAY);
  const ties = () => w.t.db.prepare('SELECT count(*) n FROM staff_ties').get().n;
  w.time.pass(2 * DAY);
  tie();
  answered(await register(), 202);
  assert.deepEqual([open(), ties()], [0, 0]);
  await later(w, 0);
  answered(await decide(w, w.admin, await opened(w, target), actioned(1, ['social', 1])), 200);
  tie();
  w.time.pass(DAY);
  answered(await register(), 202);
  assert.deepEqual([open(), ties()], [0, 0], 'a day later both run');
  await later(w, 0);
  answered(await decide(w, w.admin, await opened(w, await person(w, 'Other')), actioned(1, ['suspension', 1])), 200);
  w.time.pass(DAY);
  answered(await register(), 202); // the hour starts here
  tie();
  w.t.db.prepare('UPDATE sanctions SET seen_at = NULL').run();
  w.time.pass(3599);
  answered(await register(), 202);
  assert.equal(ties(), 1, 'not within the hour');
  w.time.pass(61);
  answered(await register(), 202);
  assert.equal(ties(), 0);
});

test('reading the panel stops with the budget of the day, changes do not, and no page is beyond 199', async (ctx) => {
  const w = await world(ctx);
  const c = await opened(w, await person(w, 'Target'));
  const paged = ['/api/staff/cases', '/api/staff/cases?state=decided', '/api/staff/appeals', '/api/staff/log'];
  for (const path of paged) {
    const join = path.includes('?') ? '&' : '?';
    const last = answered(await call(w, w.admin, 'GET', `${path}${join}page=199`), 200);
    assert.equal(last.json.more, false, path);
    for (const page of [200, 9999]) answered(await call(w, w.admin, 'GET', `${path}${join}page=${page}`), 400);
  }
  const reads = [...paged, `/api/staff/cases/${c.code}`, '/api/staff/team'];
  markSpent(w.t.env, await counter(w.t.env, 'reads:user', w.admin.userId));
  for (const path of reads) answered(await call(w, w.admin, 'GET', path), 429, { error: 'rate_limited' });
  answered(await call(w, w.mod, 'GET', '/api/staff/cases'), 200); // a budget of their own
  answered(await decide(w, w.admin, c, { outcome: 'dismissed' }), 200, OK);
});

test('a note and an appeal lose what cannot be seen', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  const c = await opened(w, target);
  answered(await decide(w, w.mod, c, { ...actioned(1, ['warning', 0]), note: 'a\u202Eb\u0007c\td\ne\u061C' }), 200);
  assert.equal(w.t.db.prepare('SELECT note FROM moderation_cases').get().note, 'abc\td\ne');
  await login(w, target);
  const [{ code }] = (await own(w, target)).json.items;
  for (const text of ['\u200B\u200B', ' \u2066\u2069 ', '\u200D\u2060\uFEFF', '\u001B']) answered(await appeal(w, target, code, text), 400);
  answered(await appeal(w, target, code, '\u200Fwhy \u{1F468}\u200D\u{1F469}\u200D\u{1F467}\u001B'), 200);
  assert.equal(w.t.db.prepare('SELECT text FROM appeals').get().text, 'why \u{1F468}\u200D\u{1F469}\u200D\u{1F467}');
});
