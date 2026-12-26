// What a person does about moderation under /api/me/ (Phase 11.2 and 11.3): reporting somebody, and the
// own sanctions with their appeals. me.js checks the session, Origin and CSRF before any handler here.
import { OTHER, RULES } from '../../../docs/js/rules.js';
import { moderation } from '../sessions.js';
import { AuthError, now, reply } from './common.js';
import { boardRows, isBoard } from './compare.js';
import { counter, limit } from './guard.js';
import { readsLeft } from './quota.js';
import { body } from './request.js';
import { CODE, DAY, DECIDED_AGAIN, MONTH, SHAPE, YEAR, refusal, refusedBy, shape } from './sanctions.js';
import { PUBLIC_ID } from './social.js';

const REPORT_TEXT = 500;
const APPEAL_TEXT = 1000;
const NEW_REPORTER = 3 * DAY;
const fail = (code, status = 400) => { throw new AuthError(code, status); };

async function json(req, keys, max) {
  const input = await body(req, max);
  if (Object.keys(input).some((key) => !keys.includes(key))) fail('bad_request');
  return input;
}

// What a person wrote, unchanged but for the spaces around it. SQLite counts code points and stops at
// a NUL, and a lone surrogate is no text.
function words(value, max) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || /[\0\p{Cs}]/u.test(value)) fail('bad_request');
  const text = value.trim();
  if (Array.from(text).length > max) fail('bad_request');
  return text || null;
}

// --- reports ---------------------------------------------------------------------------------

// Every statement of the batch takes the same nine parameters: ?1 users.id of the reporter, ?2 public id
// of the person, ?3 now, ?4 rule, ?5 text, ?6 ?7 ?8 the counters of the site (all, strangers, young
// profiles), ?9 the start of their day.
const FRIENDSHIP = 'friendships WHERE user_lo = min(?1, p.id) AND user_hi = max(?1, p.id)';
// A friend, or somebody whose request the reporter has received. Everybody else is a stranger.
const CLOSE = `EXISTS (SELECT 1 FROM ${FRIENDSHIP} AND (status = 'accepted' OR requested_by = p.id))`;
const YOUNG = `(SELECT created_at FROM users WHERE id = ?1) > ?3 - ${NEW_REPORTER}`;
const used = (bucket) => `coalesce((SELECT hits FROM auth_limits WHERE bucket = ?${bucket} AND window_start >= ?9), 0)`;
const cap = (name) => ({ site: [6, 200], strangers: [7, 100], young: [8, 40] })[name];
const reached = (name) => `${used(cap(name)[0])} >= ${cap(name)[1]}`;

// `person`: who can be reported at all. `fresh`: and has no report of this reporter in the open case or
// within a day. A duplicate, like an unknown profile, counts as a stranger.
const CONTEXT = `WITH person AS (
    SELECT u.id FROM users u WHERE u.public_id = ?2 AND u.status = 'active' AND u.id <> ?1
      AND EXISTS (SELECT 1 FROM users m WHERE m.id = ?1 AND m.status = 'active')
  ), fresh AS (
    SELECT p.id, ${CLOSE} AS close FROM person p
    WHERE NOT EXISTS (SELECT 1 FROM moderation_cases c JOIN reports r ON r.case_id = c.id AND r.reporter_id = ?1
        WHERE c.user_id = p.id AND c.decided_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM reports r CROSS JOIN moderation_cases c ON c.id = r.case_id
        WHERE r.reporter_id = ?1 AND r.created_at > ?3 - ${DAY} AND c.user_id = p.id)
  ), verdict AS (
    SELECT ${reached('site')} OR (NOT coalesce((SELECT close FROM fresh), 0)
      AND (${reached('strangers')} OR (coalesce(${YOUNG}, 0) AND ${reached('young')}))) AS full
  ), accepted AS (
    SELECT id FROM fresh WHERE NOT (SELECT full FROM verdict)
  )`;

const OPEN_CASE = `INSERT INTO moderation_cases(user_id, level, opened_at)
  SELECT a.id, CASE WHEN EXISTS (SELECT 1 FROM staff WHERE user_id = a.id AND revoked_at IS NULL)
      THEN 'admin' ELSE 'moderator' END, ?3
  FROM accepted a WHERE NOT EXISTS (SELECT 1 FROM moderation_cases WHERE user_id = a.id AND decided_at IS NULL)`;

// The server writes the relation and the snapshots. The description only when a friend can read it.
const ADD_REPORT = `INSERT INTO reports(case_id, reporter_id, n, rule, relation, text, name_seen, bio_seen, created_at)
  SELECT c.id, ?1, 1 + (SELECT coalesce(max(n), 0) FROM reports WHERE case_id = c.id), ?4,
    CASE WHEN EXISTS (SELECT 1 FROM user_blocks WHERE blocker_id = ?1 AND blocked_id = p.id) THEN 'blocked'
      ELSE coalesce((SELECT CASE status WHEN 'accepted' THEN 'friend' WHEN 'declined' THEN 'declined'
        ELSE iif(requested_by = ?1, 'outgoing', 'incoming') END FROM ${FRIENDSHIP}), 'none') END,
    ?5, (SELECT display_name FROM user_profiles WHERE user_id = p.id),
    (SELECT nullif(n.bio, '') FROM user_profiles n JOIN user_privacy x ON x.user_id = n.user_id
      AND x.category = 'profile' AND x.level = 'friends'
      WHERE n.user_id = p.id AND EXISTS (SELECT 1 FROM ${FRIENDSHIP} AND status = 'accepted')), ?3
  FROM accepted p JOIN moderation_cases c ON c.user_id = p.id AND c.decided_at IS NULL`;

// Right after the report: changes() is 1 only when one was added, so nothing else uses up the site.
const COUNT = `INSERT INTO auth_limits(bucket, window_start, hits)
  SELECT bucket, ?9, 1 FROM (
    SELECT ?6 AS bucket WHERE changes() > 0
    UNION ALL SELECT ?7 FROM person p WHERE changes() > 0 AND NOT ${CLOSE}
    UNION ALL SELECT ?8 FROM person p WHERE changes() > 0 AND NOT ${CLOSE} AND ${YOUNG}
  ) WHERE true
  ON CONFLICT(bucket) DO UPDATE SET
    hits = CASE WHEN window_start >= excluded.window_start THEN hits + 1 ELSE 1 END,
    window_start = max(window_start, excluded.window_start)`;

async function file(env, args) {
  const statement = (sql) => env.DB.prepare(`${CONTEXT}\n${sql}`).bind(...args);
  const [verdict] = await env.DB.batch([
    statement('SELECT full FROM verdict'),
    statement(OPEN_CASE),
    statement(ADD_REPORT),
    statement(COUNT),
  ]);
  return Boolean(verdict.results[0].full);
}

// Three reports marked false within a year stop new ones for 30 days after the last mark.
async function offUntil(env, userId, time) {
  const row = await env.DB.prepare(`SELECT count(*) AS n, max(false_at) AS last FROM reports
    WHERE reporter_id = ? AND false_at > ?`).bind(userId, time - YEAR).first();
  return row.n >= 3 && row.last + MONTH > time ? row.last + MONTH : null;
}

function target(input) {
  if (('to' in input) === ('board' in input)) fail('bad_request');
  if ('to' in input) {
    if (typeof input.to !== 'string' || !PUBLIC_ID.test(input.to)) fail('bad_request');
    return { to: input.to };
  }
  const b = input.board;
  if (!b || typeof b !== 'object' || Object.keys(b).sort().join() !== 'name,period,place,sort'
    || !isBoard(b.period, b.sort) || !Number.isSafeInteger(b.place) || b.place < 1
    || typeof b.name !== 'string' || b.name.length > 640) fail('bad_request');
  return { board: b };
}

// The person at this place of the rating, only if the place shows that very name. Places can be shared
// and names are not unique: with two of them nobody can say who was meant.
async function fromBoard(env, userId, { period, sort, place, name }, time) {
  const found = (await boardRows(env, userId, period, sort, time)).filter((r) => r.place === place && r.display_name === name);
  if (found.length !== 1) fail('board_changed', 409);
  return found[0].public_id;
}

// Whoever it is about, the answer of a correct request is the same, and so are the statements: an
// unknown or suspended profile, oneself and a repeat change no row.
async function report(req, env, s) {
  const input = await json(req, ['to', 'board', 'rule', 'text'], 8192);
  const { to, board } = target(input);
  const rule = input.rule;
  if (rule !== OTHER && !RULES.some((r) => r.n === rule && !r.automatic)) fail('bad_request');
  const text = words(input.text, REPORT_TEXT);
  if (rule === OTHER && !text) fail('bad_request');
  const time = now();
  // Both before the person is looked up, so that they tell nothing about that person.
  const off = await offUntil(env, s.userId, time);
  if (off) return reply(403, { error: 'reports_off', until: off });
  await limit(env, req, [['report:user', s.userId], ['daily:user', s.userId]]);
  // The table costs as many rows as its page, so it stops with the same budget of the day.
  if (board && !(await readsLeft(env, req))) fail('rate_limited', 429);
  const person = board ? await fromBoard(env, s.userId, board, time) : to;
  const [site, strangers, young] = await Promise.all(['report:site', 'report:strangers', 'report:young']
    .map((name) => counter(env, name, 'all')));
  const args = [s.userId, person, time, rule, text, site.bucket, strangers.bucket, young.bucket, site.start];
  let full;
  try {
    full = await file(env, args);
  } catch (e) {
    // A case that was opened or decided in between: once more, so that no report is lost.
    if (!['case_exists', 'report_fixed', 'UNIQUE constraint failed'].some((name) => refusedBy(e, name))) refusal(e);
    full = await file(env, args).catch(refusal);
  }
  return full ? reply(429, { error: 'reports_full' }) : reply(202, { ok: true });
}

// --- the own sanctions ----------------------------------------------------------------------------

// Whether the person may still appeal against the row `r`, and what became of an appeal. What the
// administrator decided, also by deciding the offence of a moderator's row again, is final.
export function appealState(r, time) {
  const final = r.by_role === 'admin' || Boolean(r.again);
  return {
    final,
    // The same words as the trigger appeal_insert: while it holds, or 30 days after it was given.
    can_appeal: !final && r.asked === null && r.state !== 'lifted' && (r.state === 'active' || r.created_at > time - MONTH),
    appeal: r.asked === null ? null : { created_at: r.asked, answer: r.answer, answered_at: r.answered },
  };
}

async function mine(req, env, s) {
  const time = now();
  const [sanctions] = await env.DB.batch([env.DB.prepare(`SELECT ${SHAPE(2)}, s.seen_at, s.by_role,
      a.created_at AS asked, a.outcome AS answer, a.decided_at AS answered,
      ${DECIDED_AGAIN('s')} AS again
    FROM sanctions s LEFT JOIN appeals a ON a.sanction_id = s.id
    WHERE s.user_id = ?1 AND s.outcome IS NOT 'replaced' ORDER BY s.id DESC LIMIT 50`).bind(s.userId, time)]);
  return reply(200, {
    items: sanctions.results.map((r) => ({
      ...shape(r),
      seen: r.seen_at !== null,
      ...appealState(r, time),
    })),
    reports_off_until: await offUntil(env, s.userId, time),
  });
}

async function seen(req, env, s, _url, code) {
  await json(req, []);
  if (!CODE.test(code)) fail('not_found', 404);
  await limit(env, req, [['moderation:user', s.userId]]);
  const [, found] = await env.DB.batch([
    env.DB.prepare('UPDATE sanctions SET seen_at = ?3 WHERE code = ?1 AND user_id = ?2 AND seen_at IS NULL')
      .bind(code, s.userId, now()),
    env.DB.prepare('SELECT 1 FROM sanctions WHERE code = ?1 AND user_id = ?2').bind(code, s.userId),
  ]);
  if (!found.results.length) fail('not_found', 404);
  return reply(200, { ok: true });
}

// The body of an appeal and its filing, shared with the pass of a suspended person (suspended.js).
export async function readAppeal(req) {
  const input = await json(req, ['text'], 16384);
  const text = words(input.text, APPEAL_TEXT);
  if (!text) fail('bad_request');
  return text;
}

async function appeal(req, env, s, _url, code) {
  const text = await readAppeal(req);
  if (!CODE.test(code)) fail('not_found', 404);
  return fileAppeal(env, req, s.userId, code, text);
}

export async function fileAppeal(env, req, userId, code, text) {
  await limit(env, req, [['appeal:user', userId]]);
  const own = await env.DB.prepare(`SELECT by_role, ${DECIDED_AGAIN('sanctions')} AS again FROM sanctions
    WHERE code = ? AND user_id = ?`).bind(code, userId).first();
  if (!own) fail('not_found', 404);
  if (own.by_role === 'admin' || own.again) fail('decision_final', 409);
  // The trigger appeal_insert refuses a second one and a late one.
  await env.DB.prepare(`INSERT INTO appeals(sanction_id, text, created_at)
    SELECT id, ?3, ?4 FROM sanctions WHERE code = ?1 AND user_id = ?2 AND by_role = 'moderator'`)
    .bind(code, userId, text, now()).run().catch(refusal);
  return reply(200, { ok: true });
}

export function moderationHandler(method, path, env) {
  const suffix = path.slice('/api/me'.length);
  if (!/^\/(reports|moderation)(?:\/|$)/.test(suffix)) return null;
  // Switched off: as an unknown path.
  if (!moderation(env)) return { status: 404 };
  const item = /^\/moderation\/([^/]+)\/(seen|appeal)$/.exec(suffix);
  const routes = item ? { POST: item[2] === 'seen' ? seen : appeal }
    : suffix === '/reports' ? { POST: report } : suffix === '/moderation' ? { GET: mine } : null;
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return { status: 405 };
  const handler = routes?.[method];
  return handler ? { handler, id: item?.[1] } : { status: 404 };
}
