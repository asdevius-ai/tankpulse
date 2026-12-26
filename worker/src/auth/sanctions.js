// Sanctions of Phase 11 (project-docs/MODERATION_RULES.md and MODERATION_API.md), shared by the decision
// on a case, by the routes of the person and, later, by those of the administrator. The triggers of
// migration 0011 repeat the rules in the transaction of the write; the statements here have to fit them.
import { KINDS } from '../../../docs/js/rules.js';
import { AuthError, reply } from './common.js';

export const DAY = 86400;
export const MONTH = 30 * DAY; // the 30 days of reports and appeals, as the triggers count them
export const YEAR = 365 * DAY;
export const CODE = /^[0-9a-f]{10}$/;
const MAX_DAYS = 3650;

// The sanction `S` of the contract, from the table as `s`. `at` is the number of the parameter of now.
export const SHAPE = (at) => `s.code, s.kind, s.rule, s.step, s.created_at, s.ends_at,
  CASE WHEN s.outcome IS NOT NULL THEN s.outcome WHEN s.ends_at <= ?${at} THEN 'expired' ELSE 'active' END AS state`;
export const shape = (r) => ({ code: r.code, kind: r.kind, rule: r.rule, step: r.step, created_at: r.created_at,
  ends_at: r.ends_at, state: r.state });

// --- which cases are open to whom ------------------------------------------------

// Plan, section 5: conflicts of interest are part of every statement that reads or writes a case, so
// a hidden one looks like one that does not exist. `me` is the number of the parameter of the caller,
// `c` is moderation_cases. The role is looked up again in the same statement.
export const openTo = (role, me) => (role === 'admin'
  ? `c.user_id <> ?${me} AND EXISTS (SELECT 1 FROM staff WHERE user_id = ?${me} AND revoked_at IS NULL AND role = 'admin')`
  : `c.level = 'moderator' AND c.user_id <> ?${me}
    AND EXISTS (SELECT 1 FROM staff WHERE user_id = ?${me} AND revoked_at IS NULL)
    AND NOT EXISTS (SELECT 1 FROM reports WHERE case_id = c.id AND reporter_id = ?${me})
    AND NOT EXISTS (SELECT 1 FROM user_blocks WHERE blocker_id = ?${me} AND blocked_id = c.user_id)
    AND NOT EXISTS (SELECT 1 FROM staff_ties WHERE staff_id = ?${me} AND user_id = c.user_id AND ended_at > unixepoch() - 7776000)
    AND NOT EXISTS (SELECT 1 FROM friendships WHERE user_lo = min(?${me}, c.user_id) AND user_hi = max(?${me}, c.user_id)
      AND status IN ('pending','accepted'))`);

// --- appeals ---------------------------------------------------------------------

// Whether the administrator has decided the offence of the row `s` of sanctions again, so that the row
// takes no appeal: the same words as the trigger appeal_insert.
export const DECIDED_AGAIN = (s) => `EXISTS (SELECT 1 FROM sanctions a WHERE a.user_id = ${s}.user_id AND a.offence = ${s}.offence
  AND a.by_role = 'admin' AND coalesce(a.outcome <> 'lifted', 1)
  AND (${s}.closed_at IS NOT NULL OR coalesce(${s}.ends_at <= unixepoch(), 0) OR a.kind = ${s}.kind))`;

// --- counting ----------------------------------------------------------------------

// What counts against a person within a year, the same words as the trigger sanction_step: offences
// and not rows, without the case `offence` itself, without what was lifted or replaced, and without a
// mere warning for requests. All arguments are SQL.
const COUNTED = (user, offence, at) => `user_id = ${user} AND offence <> ${offence} AND created_at > ${at} - ${YEAR}
  AND coalesce(outcome NOT IN ('lifted','replaced'), 1)`;
export const OFFENCES = (user, offence, at) => `SELECT rule, count(DISTINCT offence) AS n FROM sanctions
  WHERE ${COUNTED(user, offence, at)} AND NOT (rule = 3 AND kind = 'warning') GROUP BY rule`;
// The step of every rule, if the person were punished now.
export const stepsOf = (rows) => Object.fromEntries([1, 2, 3, 4, 5, 6, 7]
  .map((n) => [n, 1 + (rows.find((r) => r.rule === n)?.n ?? 0)]));

// Rule 3: how many different people complained within 30 days, not marked false, and whether somebody has
// complained again after a warning or a restriction for it (the trigger sanction_scale counts the same).
export const PEOPLE30 = (user, at) => `(SELECT count(DISTINCT r.reporter_id) FROM moderation_cases x
  JOIN reports r ON r.case_id = x.id
  WHERE x.user_id = ${user} AND r.rule = 3 AND r.false_at IS NULL AND r.created_at > ${at} - ${MONTH})`;
export const WARNED3 = (user, offence, at) => `EXISTS (SELECT 1 FROM sanctions
  WHERE ${COUNTED(user, offence, at)} AND rule = 3 AND EXISTS (SELECT 1 FROM moderation_cases x
    JOIN reports f ON f.case_id = x.id WHERE x.user_id = sanctions.user_id AND f.rule = 3 AND f.false_at IS NULL
      AND f.created_at > sanctions.created_at))`;
export const readyFor = (people30, warned) => people30 >= 3 || Boolean(warned);

// --- writing -------------------------------------------------------------------------

// [{ kind, days }]: days 0 is done once (a warning, a name or a description only taken away), null is
// without a term. No kind twice.
export function parseMeasures(value) {
  const bad = () => { throw new AuthError('bad_request'); };
  if (!Array.isArray(value) || !value.length || value.length > KINDS.length) bad();
  const measures = value.map((m) => {
    if (!m || typeof m !== 'object' || Object.keys(m).sort().join() !== 'days,kind' || !KINDS.includes(m.kind)) bad();
    const { kind, days } = m;
    const once = kind === 'warning' || kind === 'name' || kind === 'bio';
    const term = days === null || (Number.isInteger(days) && days >= 1 && days <= MAX_DAYS);
    if (kind === 'warning' ? days !== 0 : !(term || (once && days === 0))) bad();
    return { kind, days };
  });
  if (new Set(measures.map((m) => m.kind)).size !== measures.length) bad();
  return measures;
}

// ends_at, closed_at and outcome of a new row: days 0 is done at once, null is without a term.
export const termOf = (days, at) => [days ? at + days * DAY : null, days === 0 ? at : null, days === 0 ? 'done' : null];

// One row of one offence. The offence is the code of the case, so everything decided about a case, also
// later, counts once. `step` is what the caller read: if the past has changed since, the trigger
// sanction_step refuses the whole batch. `at` must be the time written into the case in the same batch.
export function insertSanction(env, { kind, days }, { code, rule, step, role, me, at }) {
  return env.DB.prepare(`INSERT INTO sanctions(user_id, kind, rule, offence, step, by_role, case_id, created_by,
      created_at, ends_at, closed_at, outcome)
    SELECT user_id, ?2, ?3, code, ?4, ?5, id, ?6, ?7, ?8, ?9, ?10 FROM moderation_cases WHERE code = ?1`)
    .bind(code, kind, rule, step, role, me, at, ...termOf(days, at));
}

// --- refusals of the database --------------------------------------------------------

const REFUSALS = {
  sanction_scale: ['over_scale', 409],
  sanction_step: ['sanction_step', 409],
  sanction_exists: ['sanction_exists', 409],
  sanction_target: ['sanction_target', 409],
  staff_conflict: ['not_found', 404],
  staff_forbidden: ['not_found', 404],
  staff_daily_limit: ['staff_daily_limit', 429],
  appeal_open: ['appeal_open', 409],
  appeal_lifted: ['appeal_lifted', 409],
  appeal_closed: ['appeal_closed', 409],
  case_fixed: ['stale_case', 409],
  case_exists: ['stale_case', 409],
  report_fixed: ['stale_case', 409],
  reports_restricted: ['reports_off', 403],
  social_restricted: ['social_restricted', 409],
};
export const refusedBy = (error, name) => String(error?.message).includes(name);
// Turns the refusal of a trigger into the answer of the contract. Anything else stays what it was.
export function refusal(error) {
  const found = Object.keys(REFUSALS).find((name) => refusedBy(error, name));
  if (found) throw new AuthError(...REFUSALS[found]);
  throw error;
}

// --- what holds a person now ----------------------------------------------------------

// Read only after a refusal, or with MODERATION on: without migration 0011 there is no table.
export async function locks(env, userId) {
  try {
    const { results } = await env.DB.prepare(`SELECT kind, ends_at FROM sanctions
      WHERE user_id = ? AND closed_at IS NULL AND coalesce(ends_at > unixepoch(), 1)`).bind(userId).all();
    return results;
  } catch (e) {
    if (refusedBy(e, 'no such table')) return [];
    throw e;
  }
}

export const locked = (error, until) => reply(409, { error, until });

// The answer to a new friend request or invitation link that a trigger stopped.
export async function socialRefusal(env, userId, error) {
  if (!refusedBy(error, 'social_restricted')) throw error;
  const found = (await locks(env, userId)).find((l) => l.kind === 'social');
  return locked('social_restricted', found?.ends_at ?? null);
}
