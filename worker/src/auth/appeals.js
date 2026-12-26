// The appeals that wait for an administrator, and the log of decisions, under /api/staff/ (Phase
// 11.4). staff.js has checked the role and the confirmation; every statement here checks them again.
// An administrator never sees or answers anything about themself.
import { AuthError, now, reply } from './common.js';
import { body } from './request.js';
import { CODE, SHAPE, refusal, shape } from './sanctions.js';
import { FRESHLY, FRESH_AGE, IS_ADMIN, IS_STAFF, rights } from './staff.js';

export const PAGE = 25;
export const LAST_PAGE = 199; // a page costs as many rows as all before it
const fail = (code, status = 400) => { throw new AuthError(code, status); };

export function pageOf(url) {
  const page = url.searchParams.get('page') ?? '0';
  if (!/^\d{1,3}$/.test(page) || Number(page) > LAST_PAGE) fail('bad_request');
  return PAGE * Number(page);
}

const hasMore = (rows, offset) => rows.length > PAGE && offset < PAGE * LAST_PAGE;

export async function appealQueue(req, env, s, url) {
  const offset = pageOf(url);
  const { results } = await env.DB.prepare(`SELECT ${SHAPE(2)}, p.display_name, p.avatar_kind, p.avatar_id,
      b.display_name AS author, a.text, a.created_at AS asked_at
    FROM appeals a CROSS JOIN sanctions s ON s.id = a.sanction_id
    LEFT JOIN user_profiles p ON p.user_id = s.user_id LEFT JOIN user_profiles b ON b.user_id = s.created_by
    WHERE a.decided_at IS NULL AND s.user_id <> ?1 AND ${IS_ADMIN(1)}
    ORDER BY a.created_at, a.sanction_id LIMIT ${PAGE + 1} OFFSET ?3`).bind(s.userId, now(), offset).all();
  return reply(200, {
    items: results.slice(0, PAGE).map((r) => ({
      ...shape(r),
      name: r.display_name,
      avatar: { kind: r.avatar_kind ?? 'initials', id: r.avatar_id },
      by: r.author,
      text: r.text,
      asked_at: r.asked_at,
    })),
    more: hasMore(results, offset),
  });
}

// Once and finally. The trigger appeal_decided lifts the sanction with the same write.
export async function appealDecision(req, env, s, _url, [code]) {
  const input = await body(req);
  const { outcome } = input;
  if (Object.keys(input).length !== 1 || (outcome !== 'kept' && outcome !== 'lifted')) fail('bad_request');
  if (!CODE.test(code)) fail('not_found', 404);
  const time = now();
  const { meta } = await env.DB.prepare(`UPDATE appeals SET decided_at = max(?1, created_at), decided_by = ?2, outcome = ?6
    WHERE sanction_id = (SELECT id FROM sanctions WHERE code = ?3 AND user_id <> ?2) AND decided_at IS NULL
      AND ${IS_ADMIN(2)} AND ${FRESHLY(4, 5)}`)
    .bind(time, s.userId, code, s.hash, time - FRESH_AGE, outcome).run().catch(refusal);
  if (meta.changes) return reply(200, { ok: true });
  await rights(env, s);
  const answered = await env.DB.prepare(`SELECT 1 FROM sanctions s JOIN appeals a ON a.sanction_id = s.id
    WHERE s.code = ?1 AND s.user_id <> ?2 AND a.decided_at IS NOT NULL`).bind(code, s.userId).first();
  return answered ? reply(409, { error: 'appeal_closed' }) : reply(404, { error: 'not_found' });
}

// A moderator reads the own actions. An administrator reads all but what is about themself: rows with
// them as subject, and rows without a subject (a false report) of a case that was about them. Which
// cases those were is taken from the log itself, which keeps it longer than the case is kept.
const own = () => `m.actor_id = ?1 AND ${IS_STAFF(1)}`;
const all = () => `${IS_ADMIN(1)} AND m.subject_id IS NOT ?1
  AND NOT (m.action IN ('report_false','report_cleared') AND EXISTS (SELECT 1 FROM moderation_log x
    WHERE x.subject_id = ?1 AND x.ref = m.ref AND x.action IN ('case_decided','case_escalated')))`;

export async function logView(req, env, s, url, _params, role) {
  const offset = pageOf(url);
  // Somebody without a name is not nobody: null only for a row without an actor or a subject.
  const { results } = await env.DB.prepare(`SELECT l.at, iif(l.actor_id IS NULL, NULL, coalesce(a.display_name, '')) AS actor,
      iif(l.subject_id IS NULL, NULL, coalesce(b.display_name, '')) AS subject, l.action, l.detail
    FROM (SELECT m.id, m.at, m.actor_id, m.subject_id, m.action, m.detail FROM moderation_log m
      WHERE ${role === 'admin' ? all() : own()} ORDER BY m.id DESC LIMIT ${PAGE + 1} OFFSET ?2) l
    LEFT JOIN user_profiles a ON a.user_id = l.actor_id LEFT JOIN user_profiles b ON b.user_id = l.subject_id
    ORDER BY l.id DESC`).bind(s.userId, offset).all();
  return reply(200, {
    items: results.slice(0, PAGE).map((r) => ({ at: r.at, actor: r.actor, subject: r.subject, action: r.action, detail: r.detail })),
    more: hasMore(results, offset),
  });
}
