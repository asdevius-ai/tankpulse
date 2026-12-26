// The queue, a case, the decision and the hand-over under /api/staff/cases (Phase 11.3). staff.js has
// checked the role and the confirmation; every statement here checks them again (openTo, IS_ADMIN,
// FRESHLY), so that a role taken away meanwhile changes nothing and a hidden case stays hidden.
// The answers name their fields one by one: nothing that leads to a reporter may get into them.
import { MODERATOR_SUSPENSION, moderatorMay } from '../../../docs/js/rules.js';
import { AuthError, now, reply } from './common.js';
import { body, words } from './request.js';
import {
  CODE, OFFENCES, PEOPLE30, SHAPE, WARNED3, insertSanction, openTo, parseMeasures, readyFor, refusal,
  refusedBy, shape, stepsOf,
} from './sanctions.js';
import { LAST_PAGE } from './appeals.js';
import { FRESHLY, FRESH_AGE, IS_ADMIN } from './staff.js';

const PAGE = 30;
const SHOWN = 50; // reports of one case
const HISTORY = 20; // past reports of a reporter that speak for their trust
const TRUSTED = 3; // and how many of them must be decided before they say anything
const NOTE_MAX = 500;
const fail = (code, status = 400) => { throw new AuthError(code, status); };
const notFound = () => reply(404, { error: 'not_found' });
const avatar = (r) => ({ kind: r.avatar_kind ?? 'initials', id: r.avatar_id });

// A moderator works on open cases only, decided ones are for the administrator.
const readable = (role, me) => `${openTo(role, me)}${role === 'admin' ? '' : ' AND c.decided_at IS NULL'}`;

// --- queue -------------------------------------------------------------------------------------

export async function caseQueue(req, env, s, url, _params, role) {
  const state = url.searchParams.get('state') ?? 'open';
  const page = url.searchParams.get('page') ?? '0';
  if (!['open', 'decided'].includes(state) || !/^\d{1,3}$/.test(page) || Number(page) > LAST_PAGE) fail('bad_request');
  if (state === 'decided' && role !== 'admin') return notFound();
  const { results } = await env.DB.prepare(`SELECT c.code, c.level, c.opened_at, c.escalated_at, c.outcome, c.decided_at,
      p.display_name, p.avatar_kind, p.avatar_id, d.display_name AS decided_by,
      (SELECT count(*) FROM reports WHERE case_id = c.id) AS reports,
      (SELECT group_concat(DISTINCT rule) FROM reports WHERE case_id = c.id) AS rules
    FROM moderation_cases c LEFT JOIN user_profiles p ON p.user_id = c.user_id
    LEFT JOIN user_profiles d ON d.user_id = c.decided_by
    WHERE c.decided_at IS ${state === 'open' ? 'NULL' : 'NOT NULL'} AND ${openTo(role, 1)}
    ORDER BY ${state === 'open' ? 'c.opened_at, c.id' : 'c.decided_at DESC, c.id DESC'} LIMIT ${PAGE + 1} OFFSET ?2`)
    .bind(s.userId, PAGE * Number(page)).all();
  return reply(200, {
    items: results.slice(0, PAGE).map((r) => ({
      code: r.code,
      name: r.display_name,
      avatar: avatar(r),
      opened_at: r.opened_at,
      reports: r.reports,
      rules: r.rules ? r.rules.split(',').map(Number).sort((a, b) => a - b) : [],
      level: r.level,
      escalated: r.escalated_at !== null,
      outcome: r.outcome,
      decided_at: r.decided_at,
      decided_by: r.decided_by,
    })),
    more: results.length > PAGE && Number(page) < LAST_PAGE,
  });
}

// --- what a case is made of -------------------------------------------------------------------------

// ?1 the caller, ?2 the code of the case, ?3 now. `seen` is the case if the caller may see it; every
// statement built on it names all three.
const seen = (visible) => `WITH seen AS (SELECT c.* FROM moderation_cases c WHERE c.code = ?2 AND ?3 > 0 AND ${visible})`;

// The case itself with what a measure depends on: the step of every rule and whether rule 3 is ready.
function reading(env, s, visible, code, time) {
  const statement = (sql) => env.DB.prepare(`${seen(visible)}\n${sql}`).bind(s.userId, code, time);
  return {
    statement,
    state: [
      statement(`SELECT c.id, c.code, c.version, c.level, c.opened_at, c.escalated_at, c.decided_at, c.outcome, c.note,
          u.status, p.display_name, p.avatar_kind, p.avatar_id,
          (SELECT display_name FROM user_profiles WHERE user_id = c.escalated_by) AS escalated_by,
          (SELECT display_name FROM user_profiles WHERE user_id = c.decided_by) AS decided_by,
          ${PEOPLE30('c.user_id', '?3')} AS people30, ${WARNED3('c.user_id', 'c.code', '?3')} AS warned
        FROM seen c JOIN users u ON u.id = c.user_id LEFT JOIN user_profiles p ON p.user_id = c.user_id`),
      statement(OFFENCES('(SELECT user_id FROM seen)', '(SELECT code FROM seen)', '?3')),
    ],
  };
}

// Whether the reports of a person have mostly been acted on. Words and not numbers: exact numbers
// would let the same reporter be told apart across cases (plan, section 6).
function trust(r) {
  if (r.done + r.dismissed < TRUSTED) return 'few';
  return r.done >= r.dismissed ? 'good' : 'bad';
}

// Looking at a case goes into the log, at most once an hour for the same person and case. The index
// of the subject is the short one.
const VIEWED = (role) => `INSERT INTO moderation_log(actor_id, subject_id, action, ref)
  SELECT ?1, c.user_id, 'case_viewed', c.id FROM moderation_cases c
  WHERE c.code = ?2 AND ${readable(role, 1)} AND NOT EXISTS (SELECT 1 FROM moderation_log l
    WHERE l.subject_id = c.user_id AND +l.actor_id = ?1 AND l.action = 'case_viewed' AND l.ref = c.id
      AND l.at > unixepoch() - 3600)`;

export async function caseView(req, env, s, _url, [code], role) {
  if (!CODE.test(code)) return notFound();
  const time = now();
  const { statement, state } = reading(env, s, readable(role, 1), code, time);
  const [found, offences, reports, about, past] = await env.DB.batch([
    ...state,
    statement(`SELECT r.n, r.rule, r.relation, r.text, r.name_seen, r.bio_seen, r.created_at, r.false_at IS NOT NULL AS marked,
        (SELECT count(*) FROM (SELECT case_id FROM reports WHERE reporter_id = r.reporter_id AND case_id <> r.case_id
            ORDER BY created_at DESC LIMIT ${HISTORY}) h
          JOIN moderation_cases x ON x.id = h.case_id WHERE x.outcome = 'actioned') AS done,
        (SELECT count(*) FROM (SELECT case_id FROM reports WHERE reporter_id = r.reporter_id AND case_id <> r.case_id
            ORDER BY created_at DESC LIMIT ${HISTORY}) h
          JOIN moderation_cases x ON x.id = h.case_id WHERE x.outcome = 'dismissed') AS dismissed
      FROM seen c JOIN reports r ON r.case_id = c.id ORDER BY r.n LIMIT ${SHOWN}`),
    // How many there are, and whether the name or the description is another one than a report saw.
    statement(`SELECT count(*) AS total,
        max(r.name_seen IS NOT NULL AND r.name_seen IS NOT p.display_name) AS name_changed,
        max(r.bio_seen IS NOT NULL AND r.bio_seen IS NOT p.bio) AS bio_changed
      FROM seen c JOIN reports r ON r.case_id = c.id LEFT JOIN user_profiles p ON p.user_id = c.user_id`),
    // What the person has had before. The suspension an open case was handed over with is apart.
    // With the appeal of it that waits.
    statement(`SELECT ${SHAPE(3)}, coalesce(s.case_id = c.id AND s.kind = 'suspension' AND c.decided_at IS NULL, 0) AS interim,
        a.text AS appeal_text, a.created_at AS asked_at
      FROM seen c JOIN sanctions s ON s.user_id = c.user_id LEFT JOIN appeals a ON a.sanction_id = s.id AND a.decided_at IS NULL
      WHERE s.outcome IS NOT 'replaced' ORDER BY s.id DESC LIMIT 20`),
    env.DB.prepare(VIEWED(role)).bind(s.userId, code),
  ]);
  const c = found.results[0];
  if (!c) return notFound();
  const counts = about.results[0];
  const interim = past.results.find((r) => r.interim);
  return reply(200, {
    code: c.code,
    version: c.version,
    level: c.level,
    state: c.decided_at === null ? 'open' : 'decided',
    opened_at: c.opened_at,
    escalated_at: c.escalated_at,
    escalated_by: c.escalated_by,
    decided_at: c.decided_at,
    decided_by: c.decided_by,
    outcome: c.outcome,
    note: c.note,
    person: {
      name: c.display_name,
      avatar: avatar(c),
      suspended: c.status === 'suspended',
      name_changed: Boolean(counts.name_changed),
      bio_changed: Boolean(counts.bio_changed),
    },
    people30: c.people30,
    ready: readyFor(c.people30, c.warned),
    steps: stepsOf(offences.results),
    reports: reports.results.map((r) => ({
      n: r.n,
      rule: r.rule,
      relation: r.relation,
      text: r.text,
      name_seen: r.name_seen,
      bio_seen: r.bio_seen,
      created_at: r.created_at,
      trust: trust(r),
      false: Boolean(r.marked),
    })),
    hidden_reports: Math.max(counts.total - SHOWN, 0),
    past: past.results.filter((r) => !r.interim).map(shape),
    interim: interim ? { ...shape(interim),
      appeal: interim.asked_at === null ? null : { text: interim.appeal_text, asked_at: interim.asked_at } } : null,
  });
}

// --- decision and hand-over ---------------------------------------------------------------------------

async function json(req, keys) {
  const input = await body(req, 8192);
  if (Object.keys(input).some((key) => !keys.includes(key))) fail('bad_request');
  if (!Number.isSafeInteger(input.version) || input.version < 1) fail('bad_request');
  return input;
}

// The case as it is now, for the checks of the route; a refusal tells what has become of it.
async function current(env, s, role, code, version, time) {
  if (!CODE.test(code)) fail('not_found', 404);
  // Wider than what a moderator reads: a colleague may have decided it meanwhile, and that is said.
  const [found, offences] = await env.DB.batch(reading(env, s, openTo(role, 1), code, time).state);
  const c = found.results[0];
  if (!c) fail('not_found', 404);
  if (c.decided_at !== null) fail('case_decided', 409);
  if (c.version !== version) fail('stale_case', 409);
  return { ...c, steps: stepsOf(offences.results), ready: readyFor(c.people30, c.warned) };
}

// Changes the case, only as long as it is what the caller saw. ?1 the caller, ?2 the code, ?3 the
// version, ?4 the session, ?5 now - FRESH_AGE; the rest is that of the change.
const change = (role, set, more = '') => `UPDATE moderation_cases AS c SET ${set}, version = c.version + 1
  WHERE c.code = ?2 AND c.version = ?3 AND c.decided_at IS NULL${more} AND ${openTo(role, 1)} AND ${FRESHLY(4, 5)}`;
// Right after it: fails, and with it the whole batch, when the case was not changed. Without this a
// second press within the same second would add the sanctions again.
const CHANGED = `SELECT json(iif(changes() = 1, '1', 'unchanged'))`;

async function apply(env, statements) {
  try {
    await env.DB.batch(statements);
  } catch (e) {
    if (refusedBy(e, 'malformed JSON')) return false;
    refusal(e);
  }
  return true;
}

// Why nothing was changed: the case is another one by now, or the confirmation has just run out.
async function lost(env, s, role, code, version) {
  await current(env, s, role, code, version, now());
  fail('staff_confirm', 401);
}

export async function caseDecision(req, env, s, _url, [code], role) {
  const input = await json(req, ['version', 'outcome', 'rule', 'measures', 'note', 'false_reports']);
  const { version, outcome, rule } = input;
  if (outcome !== 'dismissed' && outcome !== 'actioned') fail('bad_request');
  const text = words(input.note, NOTE_MAX);
  const marked = input.false_reports ?? [];
  if (!Array.isArray(marked) || marked.length > SHOWN || !marked.every((n) => Number.isSafeInteger(n) && n > 0)
    || (outcome !== 'dismissed' && marked.length)) fail('bad_request');
  let measures = [];
  if (outcome === 'actioned') {
    if (!Number.isInteger(rule) || rule < 1 || rule > 7) fail('bad_request');
    measures = parseMeasures(input.measures);
  } else if (input.measures !== undefined && !(Array.isArray(input.measures) && !input.measures.length)) {
    fail('bad_request');
  }
  const time = now();
  const c = await current(env, s, role, code, version, time);
  const step = measures.length ? c.steps[rule] : null;
  if (role !== 'admin' && !measures.every((m) => moderatorMay(rule, step, [m.kind, m.days], { ready: c.ready }))) {
    fail('over_scale', 409);
  }
  const statements = [
    env.DB.prepare(change(role, 'decided_at = ?6, decided_by = ?1, outcome = ?7, note = coalesce(?8, c.note)'))
      .bind(s.userId, code, version, s.hash, time - FRESH_AGE, time, outcome, text),
    env.DB.prepare(CHANGED),
  ];
  if (marked.length) {
    statements.push(env.DB.prepare(`UPDATE reports SET false_at = ?1, false_by = ?2
      WHERE case_id = ?3 AND n IN (SELECT value FROM json_each(?4)) AND false_at IS NULL`)
      .bind(time, s.userId, c.id, JSON.stringify(marked)));
  }
  // A case that was handed over with a suspension: the administrator answers an appeal that waits and
  // ends it, so that what follows takes its place. Both count as one offence, the code of the case.
  if (role === 'admin' && c.escalated_at !== null) {
    const follows = measures.some((m) => m.kind === 'suspension');
    const interim = `case_id = ?3 AND kind = 'suspension'`;
    statements.push(
      // Never a time before the row's own, should the clock of this isolate be behind.
      env.DB.prepare(`UPDATE appeals SET decided_at = max(?1, created_at), decided_by = ?2, outcome = ?4
        WHERE decided_at IS NULL AND sanction_id IN (SELECT id FROM sanctions WHERE ${interim})`)
        .bind(time, s.userId, c.id, follows ? 'kept' : 'lifted'),
      // One whose term is over can only be lifted, so that it no longer counts.
      env.DB.prepare(`UPDATE sanctions SET closed_at = coalesce(closed_at, max(?1, created_at)), closed_by = ?2, outcome = ?4
        WHERE ${interim} AND ${follows ? 'closed_at IS NULL' : `(closed_at IS NULL OR outcome = 'expired')`}`)
        .bind(time, s.userId, c.id, follows ? 'replaced' : 'lifted'),
    );
  }
  statements.push(...measures.map((m) => insertSanction(env, m, { code, rule, step, role, me: s.userId, at: time })));
  if (!await apply(env, statements)) await lost(env, s, role, code, version);
  return reply(200, { ok: true });
}

export async function caseEscalate(req, env, s, _url, [code], role) {
  const input = await json(req, ['version', 'note', 'rule', 'days']);
  const { version, rule, days } = input;
  const text = words(input.note, NOTE_MAX);
  const stop = rule !== undefined || days !== undefined;
  if (stop && (!Number.isInteger(rule) || rule < 1 || rule > 7
    || !Number.isInteger(days) || days < 1 || days > MODERATOR_SUSPENSION)) fail('bad_request');
  const time = now();
  const c = await current(env, s, role, code, version, time);
  if (c.escalated_at !== null) fail('stale_case', 409);
  const step = stop ? c.steps[rule] : null;
  if (stop && role !== 'admin' && !moderatorMay(rule, step, ['suspension', days], { ready: c.ready, passing: true })) {
    fail('over_scale', 409);
  }
  const statements = [
    env.DB.prepare(change(role, `level = 'admin', escalated_at = ?6, escalated_by = ?1, note = coalesce(?7, c.note)`,
      ' AND c.escalated_at IS NULL')).bind(s.userId, code, version, s.hash, time - FRESH_AGE, time, text),
    env.DB.prepare(CHANGED),
    ...(stop ? [insertSanction(env, { kind: 'suspension', days }, { code, rule, step, role, me: s.userId, at: time })] : []),
  ];
  if (!await apply(env, statements)) await lost(env, s, role, code, version);
  return reply(200, { ok: true });
}

// Only an administrator takes a mark of a false report back, and sees as little of its author.
export async function caseClear(req, env, s, _url, [code, n], _role) {
  await body(req);
  if (!CODE.test(code) || !/^\d{1,6}$/.test(n)) return notFound();
  const { meta } = await env.DB.prepare(`UPDATE reports SET false_at = NULL, false_by = ?1
    WHERE case_id = (SELECT c.id FROM moderation_cases c WHERE c.code = ?2 AND c.user_id <> ?1) AND n = ?3
      AND false_at IS NOT NULL AND ${IS_ADMIN(1)} AND ${FRESHLY(4, 5)}`)
    .bind(s.userId, code, Number(n), s.hash, now() - FRESH_AGE).run().catch(refusal);
  return meta.changes ? reply(200, { ok: true }) : notFound();
}
