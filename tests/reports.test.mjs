// Phase 11.2: reports, through the real Worker on the real SQL (project-docs/PHASE11_PLAN.md, section 6,
// and MODERATION_API.md). Parallel requests against real D1 are not covered here.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY, answered, appoint, bytes, call, caseOf, fill, friendship, hits, login, now, person, ranked, report,
  reportsOf, world,
} from './report-world.mjs';
import { counter, markSpent } from '../worker/src/auth/guard.js';

const OK = { ok: true };

test('a report opens one case per person, with the relation and the snapshots made by the server', async (ctx) => {
  const w = await world(ctx);
  const target = await person(w, 'Target');
  w.t.db.prepare("UPDATE user_profiles SET bio = 'My words' WHERE user_id = ?").run(target.userId);
  w.t.db.prepare("INSERT OR REPLACE INTO user_privacy(user_id,category,level,updated_at) VALUES (?, 'profile', 'friends', ?)").run(target.userId, now());
  const [friend, incoming, outgoing, declined, blocker, stranger] = await Promise.all(
    ['Friend', 'Incoming', 'Outgoing', 'Declined', 'Blocker', 'Stranger'].map((n) => person(w, n)));
  friendship(w, friend, target);
  friendship(w, target, incoming, 'pending');
  friendship(w, outgoing, target, 'pending');
  friendship(w, target, declined, 'declined');
  w.t.db.prepare('INSERT INTO user_blocks(blocker_id,blocked_id,created_at) VALUES (?,?,?)').run(blocker.userId, target.userId, now());
  for (const [i, who] of [friend, incoming, outgoing, declined, blocker, stranger].entries()) {
    answered(await report(w, who, target, i ? {} : { text: '  look at this  ' }), 202, OK);
  }
  const rows = reportsOf(w, target);
  assert.deepEqual(rows.map((r) => [r.n, r.relation]), [[1, 'friend'], [2, 'incoming'], [3, 'outgoing'], [4, 'declined'], [5, 'blocked'], [6, 'none']]);
  assert.deepEqual(rows.map((r) => r.bio_seen), ['My words', null, null, null, null, null]);
  assert.ok(rows.every((r) => r.name_seen === 'Target' && r.rule === 1));
  assert.equal(rows[0].text, 'look at this');
  const c = caseOf(w, target);
  assert.deepEqual([c.level, c.version, c.decided_at], ['moderator', 7, null]);
  assert.equal(w.t.db.prepare('SELECT count(*) n FROM moderation_cases').get().n, 1);
  assert.equal(await hits(w, 'report:strangers'), 3); // outgoing, blocked and none
});

test('a description closed to friends is not copied, and a case about staff goes to the administrator', async (ctx) => {
  const w = await world(ctx);
  const [a, b] = await Promise.all([person(w, 'A'), person(w, 'B')]);
  w.t.db.prepare("UPDATE user_profiles SET bio = 'secret' WHERE user_id = ?").run(b.userId);
  friendship(w, a, b);
  answered(await report(w, a, b), 202);
  assert.equal(reportsOf(w, b)[0].bio_seen, null);
  answered(await report(w, a, w.mod), 202);
  assert.equal(caseOf(w, w.mod).level, 'admin');
});

test('a repeat is dropped while the case is open or within a day, and counts again after that', async (ctx) => {
  const w = await world(ctx);
  const [a, target] = await Promise.all([person(w, 'A'), person(w, 'Target')]);
  answered(await report(w, a, target), 202, OK);
  answered(await report(w, a, target, { rule: 4 }), 202, OK);
  assert.equal(reportsOf(w, target).length, 1);
  w.time.pass(2 * DAY);
  await login(w, a);
  await login(w, w.mod);
  answered(await report(w, a, target), 202, OK); // the case is still open
  assert.equal(reportsOf(w, target).length, 1);
  const c = caseOf(w, target);
  answered(await call(w, w.mod, 'POST', `/api/staff/cases/${c.code}/decision`, { version: c.version, outcome: 'dismissed' }), 200, OK);
  answered(await report(w, a, target), 202, OK); // sent two days ago, so it is new again
  assert.equal(reportsOf(w, target).length, 2);
  const second = caseOf(w, target);
  assert.notEqual(second.id, c.id);
  answered(await call(w, w.mod, 'POST', `/api/staff/cases/${second.code}/decision`, { version: second.version, outcome: 'dismissed' }), 200, OK);
  w.time.pass(3600);
  await login(w, a);
  answered(await report(w, a, target), 202, OK); // within a day of the last one
  assert.equal(reportsOf(w, target).length, 2);
});

// The same five cases: nothing about the person can be read from the answer or from what was run.
async function five(w, ask) {
  const reporter = ask;
  const [suspended, blocked, repeated, fresh] = await Promise.all(['Gone', 'Blocked', 'Again', 'Fresh'].map((n) => person(w, n)));
  answered(await report(w, reporter, repeated), 202);
  w.t.db.prepare("UPDATE users SET status = 'suspended' WHERE id = ?").run(suspended.userId);
  w.t.db.prepare('INSERT INTO user_blocks(blocker_id,blocked_id,created_at) VALUES (?,?,?)').run(blocked.userId, reporter.userId, now());
  return { unknown: { publicId: crypto.randomUUID() }, suspended, blocked, repeated, fresh };
}
// `reset`: five attempts are all a person has in a day, so the own counter is emptied before each.
async function asked(w, who, cases, reset = true) {
  const out = {};
  for (const [name, about] of Object.entries(cases)) {
    const statements = [];
    const { DB } = w.t.env;
    if (reset) await fill(w, 'report:user', who.userId, 0);
    w.t.env.DB = { ...DB, prepare: (sql) => { statements.push(sql); return DB.prepare(sql); } };
    const res = await report(w, who, about);
    w.t.env.DB = DB;
    out[name] = { res, statements };
  }
  return out;
}
const sameAs = (found, names) => {
  for (const name of names) assert.equal(bytes(found[name].res), bytes(found[names[0]].res), name);
};

test('an unknown, a suspended, a blocking profile, a repeat and a success answer alike', async (ctx) => {
  const w = await world(ctx);
  const a = await person(w, 'A');
  const cases = await five(w, a);
  const found = await asked(w, a, { ...cases, self: a });
  answered(found.fresh.res, 202, OK);
  sameAs(found, ['unknown', 'suspended', 'blocked', 'repeated', 'fresh', 'self']);
  // The statements that look the person up and write are the same ones. The limits may add their own.
  const body = (list) => list.filter((sql) => sql.startsWith('WITH person'));
  for (const name of Object.keys(found)) assert.deepEqual(body(found[name].statements), body(found.unknown.statements), name);
  for (const name of ['suspended', 'repeated']) assert.equal(found[name].statements.length, found.unknown.statements.length, name);
  assert.equal(reportsOf(w, a).length, 0);
  assert.equal(reportsOf(w, cases.suspended).length, 0);
});

test('after the own limit, with reports switched off and with the strangers used up they still answer alike', async (ctx) => {
  const w = await world(ctx);
  const names = ['unknown', 'suspended', 'blocked', 'repeated', 'fresh'];

  const a = await person(w, 'A');
  const own = await five(w, a);
  await fill(w, 'report:user', a.userId);
  let found = await asked(w, a, own, false);
  answered(found.fresh.res, 429, { error: 'rate_limited' });
  sameAs(found, names);

  const b = await person(w, 'B');
  const off = await five(w, b);
  for (const name of ['X', 'Y', 'Z']) {
    const about = await person(w, name);
    answered(await report(w, b, about), 202);
    const c = caseOf(w, about);
    answered(await call(w, w.mod, 'POST', `/api/staff/cases/${c.code}/decision`, { version: c.version, outcome: 'dismissed', false_reports: [1] }), 200);
  }
  found = await asked(w, b, off);
  answered(found.fresh.res, 403, { error: 'reports_off', until: now() + 30 * DAY });
  sameAs(found, names);
  w.time.pass(30 * DAY + 1);
  await login(w, b);
  answered(await report(w, b, off.fresh), 202, OK);

  const d = await person(w, 'D');
  const strangers = await five(w, d);
  const friend = await person(w, 'Friend');
  friendship(w, d, friend);
  await fill(w, 'report:strangers');
  found = await asked(w, d, strangers);
  answered(found.fresh.res, 429, { error: 'reports_full' });
  sameAs(found, names);
  assert.equal(reportsOf(w, strangers.fresh).length, 0);
  assert.equal(w.t.db.prepare('SELECT count(*) n FROM moderation_cases WHERE user_id = ?').get(strangers.fresh.userId).n, 0, 'no empty case');
  answered(await report(w, d, friend), 202, OK); // a friend still gets through
  assert.equal(await hits(w, 'report:strangers'), 100);
});

const counted = async (w) => [await hits(w, 'report:strangers'), await hits(w, 'report:young')];

test('every attempt about a stranger that is not refused counts, whether or not it adds a report', async (ctx) => {
  const w = await world(ctx);
  const a = await person(w, 'A');
  const b = await person(w, 'B');
  answered(await report(w, a, b), 202);
  for (const about of [{ publicId: crypto.randomUUID() }, b, a]) answered(await report(w, a, about), 202);
  assert.deepEqual(await counted(w), [4, 0]);
  assert.equal(await hits(w, 'report:user', a.userId), 4);
  answered(await report(w, a, b), 202);
  answered(await report(w, a, b), 429, { error: 'rate_limited' });
  assert.deepEqual(await counted(w), [5, 0]);
});

// What the site has taken before from strangers, and of that from young profiles.
async function used(w, strangers, young = 0) {
  await fill(w, 'report:strangers', 'all', strangers);
  await fill(w, 'report:young', 'all', young);
}
// Accepted so long ago.
function friends(w, a, b, age) {
  friendship(w, a, b);
  w.t.db.prepare('UPDATE friendships SET accepted_at = ?1 WHERE user_lo = min(?2, ?3) AND user_hi = max(?2, ?3)')
    .run(now() - age, a.userId, b.userId);
}

const full = { error: 'reports_full' };

test('the counters of the site neither stop nor count a report about somebody close', async (ctx) => {
  const w = await world(ctx);
  const [me, old, recent, asking, asked, stranger] = await Promise.all(
    ['Me', 'Old', 'Recent', 'Asking', 'Asked', 'Stranger'].map((n) => person(w, n, { age: DAY })));
  friends(w, me, old, 10 * DAY);
  friends(w, me, recent, 60);
  friendship(w, asking, me, 'pending');
  friendship(w, me, asked, 'pending'); // the own request does not make a person close
  await used(w, 100, 40);
  for (const about of [{ publicId: crypto.randomUUID() }, stranger, asked]) answered(await report(w, me, about), 429, full);
  await fill(w, 'report:user', me.userId, 0);
  for (const about of [old, recent, asking]) {
    answered(await report(w, me, about), 202, OK);
    assert.equal(reportsOf(w, about).length, 1);
  }
  answered(await report(w, me, old), 202, OK); // a repeat is answered like the first
  assert.equal(reportsOf(w, old).length, 1);
  assert.deepEqual(await counted(w), [100, 40]);
  answered(await report(w, me, old), 202, OK);
  answered(await report(w, me, old), 429, { error: 'rate_limited' }); // five a day hold for everybody
});

test('accounts that report each other use up nothing of the site', async (ctx) => {
  const w = await world(ctx);
  const bad = [];
  for (let i = 0; i < 40; i++) bad.push(await person(w, 'Bad' + i, { age: i < 20 ? 0 : 4 * DAY }));
  for (let i = 0; i < 40; i += 2) (i % 4 ? friends(w, bad[i], bad[i + 1], 60) : friendship(w, bad[i], bad[i + 1], 'pending'));
  for (let i = 0; i < 40; i++) {
    for (let k = 0; k < 5; k++) await report(w, bad[i], bad[i % 2 ? i - 1 : i + 1]);
  }
  // Only the ten that report somebody they have asked themselves count, half of them young.
  assert.deepEqual(await counted(w), [50, 25]);
  const [reporter, stranger] = [await person(w, 'Reporter', { age: DAY }), await person(w, 'Stranger')];
  answered(await report(w, reporter, stranger), 202, OK);
});

test('new profiles that use up their forty do not stop another from reporting the sender of a request', async (ctx) => {
  const w = await world(ctx);
  for (let i = 0; i < 8; i++) {
    const young = await person(w, 'Young' + i, { age: 0 });
    for (let k = 0; k < 5; k++) answered(await report(w, young, { publicId: crypto.randomUUID() }), 202);
  }
  const [newcomer, pest] = [await person(w, 'Newcomer', { age: DAY }), await person(w, 'Pest')];
  friendship(w, pest, newcomer, 'pending');
  answered(await report(w, newcomer, { publicId: crypto.randomUUID() }), 429, full);
  answered(await report(w, newcomer, pest, { rule: 3 }), 202, OK);
  assert.deepEqual(await counted(w), [40, 40]);
});

test('new profiles use forty of the site at most about strangers', async (ctx) => {
  const w = await world(ctx);
  const young = await person(w, 'Young', { age: 3 * DAY - 60 });
  const [stranger, other, old] = await Promise.all(['Stranger', 'Other', 'Old'].map((n) => person(w, n)));
  await used(w, 99, 39);
  answered(await report(w, young, stranger), 202); // one short of both: both rise
  assert.deepEqual(await counted(w), [100, 40]);
  await used(w, 60, 40);
  answered(await report(w, young, other), 429, full);
  assert.deepEqual(await counted(w), [60, 40]);
  // Others are not stopped by them.
  answered(await report(w, old, stranger), 202);
});

test('with the strangers used up a repeat about somebody close is answered like the first report', async (ctx) => {
  const w = await world(ctx);
  const [me, asking, stranger] = await Promise.all(['Me', 'Asking', 'Stranger'].map((n) => person(w, n)));
  friendship(w, asking, me, 'pending');
  answered(await report(w, me, asking), 202);
  answered(await report(w, me, stranger), 202);
  await fill(w, 'report:strangers');
  const open = bytes(answered(await report(w, me, asking), 202, OK));
  answered(await report(w, me, stranger), 429, { error: 'reports_full' });
  const c = caseOf(w, asking);
  answered(await call(w, w.mod, 'POST', `/api/staff/cases/${c.code}/decision`, { version: c.version, outcome: 'dismissed' }), 200);
  w.time.pass(DAY + 1);
  await login(w, me);
  await fill(w, 'report:strangers');
  assert.equal(bytes(await report(w, me, asking)), open);
});

test('a hidden and an unknown profile use up the same counters', async (ctx) => {
  for (const [name, age] of [['report:strangers', 30 * DAY], ['report:young', DAY]]) {
    const w = await world(ctx);
    const me = await person(w, 'Me', { age });
    const hidden = await person(w, 'Hidden');
    const other = await person(w, 'Other');
    w.t.db.prepare("UPDATE user_social_settings SET discoverability = 'hidden' WHERE user_id = ?").run(hidden.userId);
    for (const about of [hidden, { publicId: crypto.randomUUID() }]) {
      const max = name === 'report:young' ? 40 : 100;
      await fill(w, name, 'all', max - 1);
      answered(await report(w, me, about), 202);
      assert.equal(await hits(w, name), max, name);
      answered(await report(w, me, other), 429, { error: 'reports_full' });
    }
    ctx.mock.reset();
  }
});

test('only a correct request is taken', async (ctx) => {
  const w = await world(ctx);
  const [a, b] = await Promise.all([person(w, 'A'), person(w, 'B')]);
  const ask = (body) => call(w, a, 'POST', '/api/me/reports', body);
  const to = b.publicId;
  const bad = [
    {}, { to }, { rule: 1 }, { to, rule: 8 }, { to, rule: '1' }, { to, rule: -1 }, { to, rule: 0 }, { to, rule: 0, text: '   ' },
    { to: 'x', rule: 1 }, { to, rule: 1, extra: 1 }, { to, rule: 1, text: 5 }, { to, rule: 1, text: 'a'.repeat(501) },
    { to, rule: 1, text: 'a\0b' }, { to, rule: 1, text: '\uD800' }, { to, board: {}, rule: 1 }, { board: null, rule: 1 },
    { board: { period: 'd1', sort: 'wn8', place: 1, name: 'x' }, rule: 1 }, { board: { period: 'd30', sort: 'xp', place: 1, name: 'x' }, rule: 1 },
    { board: { period: 'd30', sort: 'wn8', place: 0, name: 'x' }, rule: 1 }, { board: { period: 'd30', sort: 'wn8', place: 1, name: null }, rule: 1 },
  ];
  for (const body of bad) answered(await ask(body), 400, { error: 'bad_request' });
  assert.equal(await hits(w, 'report:user', a.userId), 0);
  const hostile = '<script>alert("x")</script>\'; DROP TABLE users;-- ${x} \u202E 🎉\n\\';
  answered(await ask({ to, rule: 0, text: hostile }), 202, OK);
  assert.equal(reportsOf(w, b)[0].text, hostile.replace('\u202E', '').trim());
  const unseen = await person(w, 'D');
  for (const text of ['\u200B\u200B', '\u200E \u2067\u2069', '\u0007\u001B']) {
    answered(await ask({ to: unseen.publicId, rule: 0, text }), 400, { error: 'bad_request' });
  }
  await fill(w, 'report:user', a.userId, 0);
  const long = await person(w, 'C');
  answered(await ask({ to: long.publicId, rule: 0, text: '🎉'.repeat(500) }), 202, OK);
});

test('the request needs a session, the origin and the token, and is unknown with moderation off', async (ctx) => {
  const w = await world(ctx);
  const [a, b] = await Promise.all([person(w, 'A'), person(w, 'B')]);
  const body = { to: b.publicId, rule: 1 };
  answered(await call(w, null, 'POST', '/api/me/reports', body), 401);
  answered(await call(w, a, 'POST', '/api/me/reports', body, { Origin: 'https://evil.test' }), 403);
  answered(await call(w, a, 'POST', '/api/me/reports', body, { 'X-CSRF-Token': 'no' }), 403);
  answered(await call(w, a, 'GET', '/api/me/reports'), 404);
  assert.equal(reportsOf(w, b).length, 0);
  w.t.env.MODERATION = 'disabled';
  const unknown = bytes(await call(w, a, 'GET', '/api/me/nothing'));
  for (const [method, path, sent] of [['POST', '/api/me/reports', body], ['GET', '/api/me/moderation'],
    ['POST', '/api/me/moderation/0123456789/seen', {}], ['POST', '/api/me/moderation/0123456789/appeal', { text: 'x' }],
    ['GET', '/api/staff/cases'], ['GET', '/api/staff/cases/0123456789']]) {
    assert.equal(bytes(await call(w, a, method, path, sent)), unknown, path);
    assert.equal(bytes(await call(w, w.mod, method, path, sent)), unknown, path);
  }
});

test('a name in the rating is reported by its place, only while the place shows that very name', async (ctx) => {
  const w = await world(ctx);
  const [me, bad, twin, other] = [await person(w, 'Me', { games: [901] }), await person(w, 'Bad', { games: [902] }),
    await person(w, 'Twin', { games: [903] }), await person(w, 'Twin', { games: [904] })];
  ranked(w, bad, 902, { wn8: 3000 });
  ranked(w, twin, 903, { wn8: 2000 });
  ranked(w, other, 904, { wn8: 2000 });
  ranked(w, me, 901, { wn8: 1000 });
  const shown = (await call(w, me, 'GET', '/api/me/ratings/global?window=d30&sort=wn8')).json;
  assert.deepEqual(shown.rows.map((r) => [r.place, r.name]), [[1, 'Bad'], [2, 'Twin'], [2, 'Twin'], [4, 'Me']]);
  assert.ok(shown.rows.every((r) => !('public_id' in r)));
  const byPlace = (place, name, more = {}) => call(w, me, 'POST', '/api/me/reports',
    { board: { period: 'd30', sort: 'wn8', place, name, ...more }, rule: 1 });
  answered(await byPlace(1, 'Other'), 409, { error: 'board_changed' });
  answered(await byPlace(3, 'Bad'), 409, { error: 'board_changed' });
  answered(await byPlace(2, 'Twin'), 409, { error: 'board_changed' }); // two of them: nobody can tell
  await login(w, me);
  w.t.db.prepare('DELETE FROM auth_limits').run();
  answered(await byPlace(1, 'Bad'), 202, OK);
  assert.deepEqual(reportsOf(w, bad).map((r) => [r.relation, r.name_seen]), [['none', 'Bad']]);
  answered(await byPlace(4, 'Me'), 202, OK); // oneself
  assert.equal(reportsOf(w, me).length, 0);
  w.t.db.prepare("UPDATE user_privacy SET level = 'private' WHERE user_id = ? AND category = 'leaderboard'").run(bad.userId);
  answered(await byPlace(1, 'Bad'), 409, { error: 'board_changed' });
});

test('the own row below the shown places is oneself too', async (ctx) => {
  const w = await world(ctx);
  for (let i = 0; i < 101; i++) ranked(w, await person(w, `P${i}`, { games: [1000 + i] }), 1000 + i, { wn8: 2000 + i });
  const me = await person(w, 'Me', { games: [999] });
  ranked(w, me, 999, { wn8: 10 });
  const shown = (await call(w, me, 'GET', '/api/me/ratings/global?window=d30&sort=wn8')).json;
  assert.deepEqual([shown.rows.length, shown.you.place], [100, 102]);
  answered(await call(w, me, 'POST', '/api/me/reports', { board: { period: 'd30', sort: 'wn8', place: 102, name: 'Me' }, rule: 1 }), 202, OK);
  assert.equal(w.t.db.prepare('SELECT count(*) n FROM reports').get().n, 0);
  appoint(w, me, w.admin); // a role changes nothing about oneself
});

test('a batch that lost a race for the open case is run once more, so that the report is not lost', async (ctx) => {
  const w = await world(ctx);
  const [a, b] = await Promise.all([person(w, 'A'), person(w, 'B')]);
  const { DB } = w.t.env;
  let lost = 0;
  w.t.env.DB = { ...DB, batch: async (list) => {
    if (list.some((s) => s.sql.startsWith('WITH person')) && !lost++) throw new Error('D1_ERROR: case_exists');
    return DB.batch(list);
  } };
  answered(await report(w, a, b), 202, OK);
  assert.equal(reportsOf(w, b).length, 1);
  w.t.env.DB = { ...DB, batch: async (list) => {
    if (list.some((s) => s.sql.startsWith('WITH person'))) throw new Error('something else');
    return DB.batch(list);
  } };
  answered(await report(w, b, a), 503, { error: 'unavailable' });
  w.t.env.DB = DB;
});

test('a report from the rating stops with the budget of rows read, one from a card does not', async (ctx) => {
  const w = await world(ctx);
  const [a, b] = [await person(w, 'A'), await person(w, 'B', { games: [901] })];
  ranked(w, b, 901);
  // As after a request that found the budget used up (node:sqlite counts no rows, so none does here).
  markSpent(w.t.env, await counter(w.t.env, 'reads:user', a.userId));
  const board = { period: 'd30', sort: 'wn8', place: 1, name: 'B' };
  answered(await call(w, a, 'POST', '/api/me/reports', { board, rule: 1 }), 429, { error: 'rate_limited' });
  answered(await call(w, a, 'POST', '/api/me/reports', { board: { ...board, name: 'Nobody' }, rule: 1 }), 429, { error: 'rate_limited' });
  answered(await report(w, a, b), 202);
  answered(await call(w, a, 'GET', '/api/me/ratings/global'), 429);
});
