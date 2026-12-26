// What only an administrator does with a person, under /api/staff/ (Phase 11.4): find them outside a
// case, punish or replace a punishment, and lift one. staff.js has checked the role and the
// confirmation; every statement here checks them again, so that a role taken away meanwhile writes
// nothing. Nobody finds or touches themself.
import { searchKey } from '../social-policy.js';
import { AuthError, hex, now, reply } from './common.js';
import { body } from './request.js';
import {
  CODE, DECIDED_AGAIN, PEOPLE30, SHAPE, WARNED3, YEAR, parseMeasures, readyFor, refusal, refusedBy,
  shape, stepsOf, termOf,
} from './sanctions.js';
import { PUBLIC_ID } from './social.js';
import { FRESHLY, FRESH_AGE, IS_ADMIN, rights } from './staff.js';

const FOUND = 10;
const SHOWN = 20; // sanctions of one person
const fail = (code, status = 400) => { throw new AuthError(code, status); };

async function json(req, keys) {
  const input = await body(req);
  if (Object.keys(input).some((key) => !keys.includes(key))) fail('bad_request');
  return input;
}

// --- search ---------------------------------------------------------------------------------------

// An exact name (the key of the people search), public_id or friend code.
function wanted(q) {
  if (typeof q !== 'string' || q.length > 64 || /[\0\p{Cs}]/u.test(q)) fail('bad_request');
  const text = q.trim();
  const id = text.toLowerCase();
  const code = text.replace(/[\s-]/gu, '');
  const found = [PUBLIC_ID.test(id) ? id : null, /^[0-9a-fA-F]{12}$/.test(code) ? code.toUpperCase() : null, searchKey(text) || null];
  if (found.every((v) => v === null)) fail('bad_request');
  return found;
}

export async function peopleSearch(req, env, s) {
  const [id, code, key] = wanted((await json(req, ['q'])).q);
  const time = now();
  // The two indexed ways first. Only when they find nobody is the text a name; hidden and suspended
  // profiles are found as well (the index staff_search).
  const lookup = async (hit, ...values) => (await env.DB.prepare(`WITH hit(id) AS (${hit})
    SELECT u.id FROM hit CROSS JOIN users u ON u.id = hit.id
    WHERE u.status IN ('active','suspended') AND u.id <> ?1 AND ${IS_ADMIN(1)} AND ${FRESHLY(2, 3)}
    ORDER BY u.created_at, u.public_id LIMIT ${FOUND}`).bind(s.userId, s.hash, time - FRESH_AGE, ...values).all()).results;
  let found = id || code ? await lookup(`SELECT id FROM users WHERE public_id = ?4
      UNION SELECT user_id FROM user_social_settings WHERE friend_code = ?5`, id, code) : [];
  if (!found.length && key) found = await lookup('SELECT user_id FROM user_social_settings WHERE search_key = ?4', key);
  if (!found.length) {
    await rights(env, s);
    return reply(200, { items: [] });
  }
  // ?1 the caller, ?2 the found, ?3 now, ?4 the session, ?5 now - FRESH_AGE.
  const statement = (sql) => env.DB.prepare(sql)
    .bind(s.userId, JSON.stringify(found.map((r) => r.id)), time, s.hash, time - FRESH_AGE);
  const guard = `${IS_ADMIN(1)} AND ${FRESHLY(4, 5)} AND ?3 > 0`;
  const [people, offences, sanctions] = await env.DB.batch([
    statement(`SELECT u.id, u.public_id, u.status, p.display_name, p.avatar_kind, p.avatar_id,
        (SELECT role FROM staff WHERE user_id = u.id AND revoked_at IS NULL) AS role,
        (SELECT code FROM moderation_cases WHERE user_id = u.id AND decided_at IS NULL) AS open_case,
        ${PEOPLE30('u.id', '?3')} AS people30, ${WARNED3('u.id', "''", '?3')} AS warned
      FROM json_each(?2) j CROSS JOIN users u ON u.id = j.value LEFT JOIN user_profiles p ON p.user_id = u.id
      WHERE ${guard} ORDER BY j.key`),
    // The same words as OFFENCES, for all the found at once.
    statement(`SELECT sanctions.user_id, rule, count(DISTINCT offence) AS n FROM json_each(?2) j
      CROSS JOIN sanctions ON sanctions.user_id = j.value
      WHERE created_at > ?3 - ${YEAR} AND coalesce(outcome NOT IN ('lifted','replaced'), 1)
        AND NOT (rule = 3 AND kind = 'warning') AND ${guard}
      GROUP BY sanctions.user_id, rule`),
    statement(`SELECT * FROM (SELECT s.user_id, ${SHAPE(3)}, s.by_role, b.display_name AS author,
        ${DECIDED_AGAIN('s')} AS again,
        EXISTS (SELECT 1 FROM appeals w WHERE w.sanction_id = s.id AND w.decided_at IS NULL) AS waiting,
        row_number() OVER (PARTITION BY s.user_id ORDER BY s.id DESC) AS place
      FROM json_each(?2) j CROSS JOIN sanctions s ON s.user_id = j.value LEFT JOIN user_profiles b ON b.user_id = s.created_by
      WHERE s.outcome IS NOT 'replaced' AND ${guard}) WHERE place <= ${SHOWN}`),
    // Who was looked up goes into the log, never what was typed; once an hour for the same pair.
    statement(`INSERT INTO moderation_log(actor_id, subject_id, action)
      SELECT ?1, u.id, 'person_searched' FROM json_each(?2) j CROSS JOIN users u ON u.id = j.value
      WHERE ${guard} AND NOT EXISTS (SELECT 1 FROM moderation_log l WHERE l.subject_id = u.id AND +l.actor_id = ?1
        AND l.action = 'person_searched' AND l.at > unixepoch() - 3600)`),
  ]);
  if (!people.results.length) await rights(env, s);
  return reply(200, {
    items: people.results.map((p) => ({
      id: p.public_id,
      name: p.display_name,
      avatar: { kind: p.avatar_kind ?? 'initials', id: p.avatar_id },
      role: p.role,
      suspended: p.status === 'suspended',
      steps: stepsOf(offences.results.filter((o) => o.user_id === p.id)),
      ready: readyFor(p.people30, p.warned),
      case: p.open_case,
      sanctions: sanctions.results.filter((r) => r.user_id === p.id).sort((a, b) => a.place - b.place)
        .map((r) => ({ ...shape(r), by: r.author, final: r.by_role === 'admin' || Boolean(r.again), appeal_open: Boolean(r.waiting) })),
    })),
  });
}

// --- punishing ------------------------------------------------------------------------------------

// The step of every new row, as the trigger sanction_step will count it at that moment: without what
// this request replaces and without the row's own offence, with what it has added before.
function steps(rows, counted, replaced, rule) {
  const before = counted.filter((c) => !replaced.has(c.id) && !(rule === 3 && c.kind === 'warning'));
  return rows.map((row) => {
    const step = 1 + new Set(before.map((c) => c.offence).filter((o) => o !== row.offence)).size;
    if (!(rule === 3 && row.kind === 'warning')) before.push({ offence: row.offence, kind: row.kind });
    return { ...row, step };
  });
}

export async function personSanctions(req, env, s, _url, [publicId]) {
  const input = await json(req, ['rule', 'measures', 'seen', 'replace']);
  const { rule, seen, replace = [] } = input;
  const isCode = (value) => typeof value === 'string' && CODE.test(value);
  if (!Number.isInteger(rule) || rule < 1 || rule > 7
    || !Array.isArray(replace) || replace.length > 5 || !replace.every(isCode)
    || (seen !== null && !isCode(seen))) fail('bad_request');
  const measures = parseMeasures(input.measures);
  if (!PUBLIC_ID.test(publicId)) fail('not_found', 404);
  const time = now();
  const since = time - FRESH_AGE;
  // ?1 the caller, ?2 the person, ?3 the session, ?4 now - FRESH_AGE.
  const guard = `${IS_ADMIN(1)} AND ${FRESHLY(3, 4)}`;
  // Whether `seen` is still the newest sanction the search shows of the person. A request that is sent
  // again, or made from an old page, then punishes nobody.
  const unchanged = (user, value) => `(SELECT code FROM sanctions WHERE user_id = ${user} AND outcome IS NOT 'replaced'
    ORDER BY id DESC LIMIT 1) IS ${value}`;
  const statement = (sql, ...more) => env.DB.prepare(sql).bind(s.userId, publicId, s.hash, since, ...more);
  const [person, open, counted] = await env.DB.batch([
    statement(`SELECT u.id, EXISTS (SELECT 1 FROM staff WHERE user_id = u.id AND revoked_at IS NULL) AS staff,
        ${unchanged('u.id', '?5')} AS unchanged
      FROM users u WHERE u.public_id = ?2 AND u.id <> ?1 AND u.status IN ('active','suspended') AND ${guard}`, seen),
    statement(`SELECT x.id, x.code, x.kind, x.offence, x.case_id,
        EXISTS (SELECT 1 FROM appeals a WHERE a.sanction_id = x.id AND a.decided_at IS NULL) AS waiting,
        EXISTS (SELECT 1 FROM moderation_cases c WHERE c.id = x.case_id AND c.decided_at IS NULL) AS undecided
      FROM users u CROSS JOIN sanctions x ON x.user_id = u.id AND x.closed_at IS NULL AND coalesce(x.ends_at > unixepoch(), 1)
      WHERE u.public_id = ?2 AND ${guard} ORDER BY x.id`),
    statement(`SELECT x.id, x.offence, x.kind FROM users u CROSS JOIN sanctions x ON x.user_id = u.id
      WHERE u.public_id = ?2 AND x.rule = ?5 AND x.created_at > ?6 - ${YEAR}
        AND coalesce(x.outcome NOT IN ('lifted','replaced'), 1) AND ${guard}`, rule, time),
  ]);
  const target = person.results[0];
  if (!target) {
    await rights(env, s);
    fail('not_found', 404);
  }
  if (target.staff) fail('sanction_target', 409);
  if (!target.unchanged) fail('sanction_step', 409);
  const taken = open.results.filter((r) => measures.some((m) => m.kind === r.kind));
  if (taken.length && !replace.length) fail('sanction_exists', 409);
  // Exactly what was confirmed: one that has meanwhile run out or been lifted is not replaced by a new offence.
  if (replace.slice().sort().join() !== taken.map((r) => r.code).sort().join()) fail('sanction_step', 409);
  if (taken.some((r) => r.waiting)) fail('appeal_open', 409);
  // The suspension a case was passed on with is ended by the decision on that case.
  if (taken.some((r) => r.undecided)) fail('case_open', 409);
  // A replacement keeps the offence of what it replaces, so that it counts once; so does whatever else
  // this request adds. Without one, the whole request is one new offence of its own.
  const shared = taken[0] ?? { offence: hex(crypto.getRandomValues(new Uint8Array(5))), case_id: null };
  const rows = steps(measures.map((m) => {
    const { offence, case_id: caseId } = taken.find((r) => r.kind === m.kind) ?? shared;
    return { ...m, offence, caseId };
  }), counted.results, new Set(taken.map((r) => r.id)), rule);

  // The check again, in the transaction of the write: of two equal requests only one finds it so.
  const statements = [env.DB.prepare(`SELECT json(iif(${unchanged('?1', '?2')}, '1', 'unchanged'))`).bind(target.id, seen)];
  if (taken.length) statements.push(
    env.DB.prepare(`UPDATE sanctions SET closed_at = max(?1, created_at), closed_by = ?2, outcome = 'replaced'
      WHERE id IN (SELECT value FROM json_each(?3)) AND closed_at IS NULL AND coalesce(ends_at > unixepoch(), 1)
        AND ${IS_ADMIN(2)} AND ${FRESHLY(4, 5)}`)
      .bind(time, s.userId, JSON.stringify(taken.map((r) => r.id)), s.hash, since),
    // Fails the whole batch when one of them was closed or has run out meanwhile.
    env.DB.prepare(`SELECT json(iif(changes() = ${taken.length}, '1', 'unchanged'))`),
  );
  const first = statements.length;
  statements.push(...rows.map((row) => env.DB.prepare(`INSERT INTO sanctions(user_id, kind, rule, offence, step, by_role,
      case_id, created_by, created_at, ends_at, closed_at, outcome)
    SELECT ?1, ?2, ?3, ?4, ?5, 'admin', ?6, ?7, ?8, ?9, ?10, ?11 WHERE ${IS_ADMIN(7)} AND ${FRESHLY(12, 13)}`)
    .bind(target.id, row.kind, rule, row.offence, row.step, row.caseId, s.userId, time, ...termOf(row.days, time), s.hash, since)));
  try {
    const done = await env.DB.batch(statements);
    if (!done[first].meta.changes) {
      await rights(env, s);
      fail('unavailable', 503); // the right holds and yet nothing was written
    }
  } catch (e) {
    if (e instanceof AuthError) throw e;
    if (!refusedBy(e, 'malformed JSON')) refusal(e);
    await rights(env, s);
    fail('sanction_step', 409);
  }
  return reply(200, { ok: true });
}

// Also one that is done or expired: it no longer counts then. While an appeal waits, only its answer
// closes a sanction (the trigger refuses).
export async function sanctionLift(req, env, s, _url, [code]) {
  await json(req, []);
  if (!CODE.test(code)) fail('not_found', 404);
  const time = now();
  const { meta } = await env.DB.prepare(`UPDATE sanctions SET closed_at = coalesce(closed_at, max(?1, created_at)),
      closed_by = ?2, outcome = 'lifted'
    WHERE code = ?3 AND user_id <> ?2 AND (outcome IS NULL OR outcome IN ('done','expired'))
      AND ${IS_ADMIN(2)} AND ${FRESHLY(4, 5)}`)
    .bind(time, s.userId, code, s.hash, time - FRESH_AGE).run().catch(refusal);
  if (meta.changes) return reply(200, { ok: true });
  await rights(env, s);
  return reply(404, { error: 'not_found' });
}
