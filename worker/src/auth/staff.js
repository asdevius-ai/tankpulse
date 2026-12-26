// Routes of the team under /api/staff/ (Phase 11, project-docs/MODERATION_API.md). Refused by
// default: every route names a role and a confirmation, and whoever lacks the role gets the answer of
// an unknown path. The role is read from D1 on every request, and every handler puts it into its own
// statement again (IS_STAFF, IS_ADMIN, FRESHLY), so that a role taken away meanwhile changes nothing.
import { enabled, moderation, readSession } from '../sessions.js';
import { AuthError, now, reply } from './common.js';
import { limit } from './guard.js';
import { readsLeft, withinBurst } from './quota.js';
import { body } from './request.js';
import { PUBLIC_ID } from './social.js';
import { caseClear, caseDecision, caseEscalate, caseQueue, caseView } from './cases.js';
import { appealDecision, appealQueue, logView } from './appeals.js';
import { peopleSearch, personSanctions, sanctionLift } from './people.js';

// A change or a look at the team needs the recorded Google no longer ago than this.
export const FRESH_AGE = 900;

// Conditions for the statements of handlers. The numbers are those of the statement's parameters:
// users.id of the caller, sessions.id_hash of the request and now() - FRESH_AGE.
export const IS_STAFF = (user) => `EXISTS (SELECT 1 FROM staff WHERE user_id = ?${user} AND revoked_at IS NULL)`;
export const IS_ADMIN = (user) => `EXISTS (SELECT 1 FROM staff WHERE user_id = ?${user} AND revoked_at IS NULL AND role = 'admin')`;
export const FRESHLY = (hash, since) => `EXISTS (SELECT 1 FROM sessions WHERE id_hash = ?${hash} AND revoked_at IS NULL AND staff_at >= ?${since})`;

const notFound = () => reply(404, { error: 'not_found' });
const fail = (code, status) => { throw new AuthError(code, status); };

// Why a write of an administrator changed nothing: the role is gone (404, as for anybody else) or the
// confirmation has just run out. Returns when both still hold, so that the caller says what else.
export async function rights(env, s) {
  const row = await env.DB.prepare(`SELECT ${IS_ADMIN(1)} AS admin, ${FRESHLY(2, 3)} AS fresh`)
    .bind(s.userId, s.hash, now() - FRESH_AGE).first();
  if (!row.admin) fail('not_found', 404);
  if (!row.fresh) fail('staff_confirm', 401);
}

// --- team ----------------------------------------------------------------------

async function team(req, env, s) {
  const { results } = await env.DB.prepare(`SELECT u.public_id, p.display_name, p.avatar_kind, p.avatar_id,
      t.role, t.granted_at, g.display_name AS granted_by
    FROM staff t JOIN users u ON u.id = t.user_id
    LEFT JOIN user_profiles p ON p.user_id = t.user_id LEFT JOIN user_profiles g ON g.user_id = t.granted_by
    WHERE t.revoked_at IS NULL AND ${IS_ADMIN(1)} AND ${FRESHLY(2, 3)}
    ORDER BY t.granted_at, t.id LIMIT 200`).bind(s.userId, s.hash, now() - FRESH_AGE).all();
  if (!results.length) return notFound(); // the caller is in the list, so the right has just ended
  return reply(200, { items: results.map((r) => ({
    id: r.public_id,
    name: r.display_name,
    avatar: { kind: r.avatar_kind ?? 'initials', id: r.avatar_id },
    role: r.role,
    granted_at: r.granted_at,
    granted_by: r.granted_by,
  })) });
}

// Refusals of the triggers of migration 0011. One answer for a missing, a second and a too young
// Google: the panel tells nothing about how a person signs in.
const REFUSALS = {
  staff_exists: ['staff_target', 409],
  staff_inactive: ['staff_target', 409],
  staff_identity: ['staff_identity', 409],
  staff_forbidden: ['not_found', 404],
  last_admin: ['last_admin', 409],
};
async function write(statement) {
  try {
    return (await statement.run()).meta.changes;
  } catch (e) {
    const found = Object.keys(REFUSALS).find((name) => String(e?.message).includes(name));
    if (!found) throw e;
    return fail(...REFUSALS[found]);
  }
}

// Only ever a moderator: an administrator is granted from the D1 console by the owner.
async function grant(req, env, s) {
  const { id } = await body(req);
  if (typeof id !== 'string' || !PUBLIC_ID.test(id)) fail('bad_request', 400);
  // Without a Google the identity is empty and the trigger refuses, as it does with two.
  const changed = await write(env.DB.prepare(`INSERT INTO staff(user_id, role, identity_id, granted_by, granted_at)
    SELECT u.id, 'moderator', coalesce((SELECT i.id FROM auth_identities i
      WHERE i.user_id = u.id AND i.provider = 'google' AND i.disabled_at IS NULL LIMIT 1), ''), ?1, ?2
    FROM users u WHERE u.public_id = ?3 AND ${IS_ADMIN(1)} AND ${FRESHLY(4, 5)}`)
    .bind(s.userId, now(), id, s.hash, now() - FRESH_AGE));
  return changed ? reply(200, { ok: true }) : notFound();
}

// An administrator is not found here, like a person who does not exist.
async function revoke(req, env, s, url, [id]) {
  if (!PUBLIC_ID.test(id)) return notFound();
  const changed = await write(env.DB.prepare(`UPDATE staff SET revoked_by = ?1, revoked_at = max(?2, granted_at)
    WHERE user_id = (SELECT id FROM users WHERE public_id = ?3) AND role = 'moderator' AND revoked_at IS NULL
      AND ${IS_ADMIN(1)} AND ${FRESHLY(4, 5)}`)
    .bind(s.userId, now(), id, s.hash, now() - FRESH_AGE));
  return changed ? reply(200, { ok: true }) : notFound();
}

// --- table ---------------------------------------------------------------------

const ROLES = ['moderator', 'admin']; // 'moderator' lets an administrator in as well
const CONFIRMS = ['session', 'fresh'];
const METHODS = ['GET', 'POST', 'DELETE'];

export function checkRoutes(table) {
  for (const r of table) {
    if (!METHODS.includes(r.method) || typeof r.path !== 'string' || !ROLES.includes(r.role)
      || !CONFIRMS.includes(r.confirm) || typeof r.handler !== 'function') {
      throw new Error(`Invalid staff route ${r.method} ${r.path}`);
    }
  }
  return table;
}

const route = (method, path, role, confirm, handler) => ({ method, path, role, confirm, handler });

export const STAFF_ROUTES = checkRoutes([
  // state=decided is for an administrator only, which the handler checks itself.
  route('GET', '/api/staff/cases', 'moderator', 'session', caseQueue),
  route('GET', '/api/staff/cases/:code', 'moderator', 'session', caseView),
  route('POST', '/api/staff/cases/:code/decision', 'moderator', 'fresh', caseDecision),
  route('POST', '/api/staff/cases/:code/escalate', 'moderator', 'fresh', caseEscalate),
  route('POST', '/api/staff/cases/:code/reports/:n/clear', 'admin', 'fresh', caseClear),
  route('GET', '/api/staff/appeals', 'admin', 'session', appealQueue),
  route('POST', '/api/staff/appeals/:code/decision', 'admin', 'fresh', appealDecision),
  route('POST', '/api/staff/people/search', 'admin', 'fresh', peopleSearch),
  route('POST', '/api/staff/people/:id/sanctions', 'admin', 'fresh', personSanctions),
  route('POST', '/api/staff/sanctions/:code/lift', 'admin', 'fresh', sanctionLift),
  route('GET', '/api/staff/log', 'moderator', 'session', logView),
  route('GET', '/api/staff/team', 'admin', 'fresh', team),
  route('POST', '/api/staff/team', 'admin', 'fresh', grant),
  route('DELETE', '/api/staff/team/:id', 'admin', 'fresh', revoke),
]);

const MATCHERS = STAFF_ROUTES.map((r) => ({ ...r, match: new RegExp(`^${r.path.replace(/:[a-z]+/g, '([^/]+)')}$`) }));

// --- dispatcher ----------------------------------------------------------------

export const isStaffPath = (path) => path === '/api/staff' || path.startsWith('/api/staff/');

export async function staffRoute(req, env, url) {
  const path = url.pathname.replace(/\/+$/, '');
  if (!moderation(env) || !enabled(env) || url.protocol !== 'https:' || !env.APP_ORIGIN || url.origin !== env.APP_ORIGIN) {
    return notFound();
  }
  try {
    if (!(await withinBurst(env, req))) return reply(429, { error: 'rate_limited' });
    const s = await readSession(req, env);
    if (!s) return notFound();
    const role = await env.DB.prepare('SELECT role FROM staff WHERE user_id = ? AND revoked_at IS NULL')
      .bind(s.userId).first('role');
    if (!role) return notFound();
    const open = MATCHERS.filter((r) => (role === 'admin' || r.role === 'moderator') && r.match.test(path));
    if (!open.length) return notFound();
    const found = open.find((r) => r.method === req.method);
    if (!found) return reply(405, { error: 'method_not_allowed' });
    const changes = req.method !== 'GET';
    if (changes && req.headers.get('Origin') !== env.APP_ORIGIN) return reply(403, { error: 'forbidden' });
    // A link on another site must not use up the limit of the person who follows it.
    if (!changes && ['cross-site', 'same-site'].includes(req.headers.get('Sec-Fetch-Site'))) return reply(403, { error: 'forbidden' });
    if (changes && req.headers.get('X-CSRF-Token') !== s.csrf) return reply(403, { error: 'forbidden' });
    if (s.staffAt === null || (found.confirm === 'fresh' && s.staffAt < now() - FRESH_AGE)) fail('staff_confirm', 401);
    // Reads stop with the budget of the day, as those under /api/me/ do.
    if (!changes && !(await readsLeft(env, req))) fail('rate_limited', 429);
    await limit(env, req, [[changes ? 'staff_write:user' : 'staff:user', s.userId]]);
    return await found.handler(req, env, s, url, found.match.exec(path).slice(1), role);
  } catch (e) {
    if (e instanceof AuthError) return reply(e.status, { error: e.reason });
    console.error('staff route failed', e && e.name);
    return reply(503, { error: 'unavailable' });
  }
}
