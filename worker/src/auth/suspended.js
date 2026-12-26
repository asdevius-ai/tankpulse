// The suspended person (Phase 11.4, project-docs/MODERATION_API.md). Only after the password or a
// provider has proved who they are, sign-in gives a pass instead of a session: half an hour, its own
// cookie and table, and it opens the routes of this file and nothing else.
import { enabled, moderation } from '../sessions.js';
import { AuthError, cookieValue, now, randomToken, reply, setCookie, sha256hex } from './common.js';
import { appealState, fileAppeal, readAppeal } from './moderation.js';
import { softLimit, withinBurst } from './quota.js';
import { CODE, DECIDED_AGAIN, SHAPE, shape } from './sanctions.js';

export const PASS = '__Host-tankpulse-suspended';
export const PASS_TTL = 1800;
export const PASSES = 3; // live ones of one person: a few devices, not a pile
export const clearPass = setCookie(PASS, '', 0);
const TOKEN = /^[A-Za-z0-9_-]{43}$/;

// An open suspension of the user whose id `user` names. `over` also allows one whose term is over.
export const suspension = (user, over = false) => `EXISTS (SELECT 1 FROM sanctions WHERE user_id = ${user}
  AND kind = 'suspension' AND closed_at IS NULL${over ? '' : ' AND coalesce(ends_at > unixepoch(), 1)'})`;

export async function openSuspension(env, userId) {
  return Boolean(await env.DB.prepare(`SELECT ${suspension('?1', true)} AS open`).bind(userId).first('open'));
}

// Where a proved person who is not active stands now. A term that is over is closed first (the trigger
// makes the user active again), and the answer is read in the same transaction, whoever closed it.
// 'active': sign in. 'suspended': give a pass. null: refuse as before, also a status set by hand.
export async function settle(env, userId) {
  const [, found] = await env.DB.batch([
    env.DB.prepare(`UPDATE sanctions SET closed_at = ends_at, outcome = 'expired'
      WHERE user_id = ? AND kind = 'suspension' AND closed_at IS NULL AND ends_at <= unixepoch()`).bind(userId),
    env.DB.prepare(`SELECT status, ${suspension('users.id')} AS held FROM users WHERE id = ?`).bind(userId),
  ]);
  const user = found.results[0];
  if (user?.status === 'active') return 'active';
  return user?.status === 'suspended' && user.held ? 'suspended' : null;
}

// The cookie of a new pass, or null when the suspension has ended meanwhile.
export async function issuePass(env, userId) {
  const token = randomToken();
  const time = now();
  const [, added] = await env.DB.batch([
    env.DB.prepare(`DELETE FROM suspended_visits WHERE id_hash IN (SELECT id_hash FROM suspended_visits
      WHERE user_id = ?1 AND expires_at > ?2 ORDER BY expires_at DESC LIMIT -1 OFFSET ${PASSES - 1})`)
      .bind(userId, time),
    env.DB.prepare(`INSERT INTO suspended_visits(id_hash, user_id, expires_at)
      SELECT ?1, id, ?3 FROM users WHERE id = ?2 AND status = 'suspended' AND ${suspension('users.id')}`)
      .bind(await sha256hex(token), userId, time + PASS_TTL),
  ]);
  return added.meta.changes ? setCookie(PASS, token, PASS_TTL) : null;
}

async function readPass(req, env) {
  const token = cookieValue(req, PASS);
  if (!token || !TOKEN.test(token)) return null;
  const hash = await sha256hex(token);
  const userId = await env.DB.prepare('SELECT user_id FROM suspended_visits WHERE id_hash = ? AND expires_at > ?')
    .bind(hash, now()).first('user_id');
  return userId ? { userId, hash, csrf: await sha256hex('csrf:' + token) } : null;
}

// The status of the holder and the suspension that holds them now, if one does.
function current(env, userId, time) {
  return env.DB.prepare(`SELECT u.status AS user_status, ${SHAPE(2)}, s.by_role, a.created_at AS asked,
      a.outcome AS answer, a.decided_at AS answered, ${DECIDED_AGAIN('s')} AS again
    FROM users u LEFT JOIN sanctions s ON s.user_id = u.id AND s.kind = 'suspension' AND s.closed_at IS NULL
      AND coalesce(s.ends_at > ?2, 1)
    LEFT JOIN appeals a ON a.sanction_id = s.id
    WHERE u.id = ?1 AND u.status IN ('active','suspended')`).bind(userId, time).first();
}

async function view(req, env, pass) {
  const time = now();
  const row = await current(env, pass.userId, time);
  if (!row) return reply(401, { error: 'login_required' });
  if (row.user_status !== 'suspended' || !row.code) return reply(200, { csrf: pass.csrf, ended: true });
  return reply(200, { csrf: pass.csrf, sanction: { ...shape(row), ...appealState(row, time) } });
}

// `code` is that of the sanction the words were written under: the pass of the browser may meanwhile be
// that of another person or of another sanction.
async function appeal(req, env, pass) {
  const { text, code } = await readAppeal(req, ['code']);
  if (typeof code !== 'string' || !CODE.test(code)) throw new AuthError('bad_request');
  const row = await current(env, pass.userId, now());
  if (!row) return reply(401, { error: 'login_required' });
  if (row.user_status !== 'suspended' || row.code !== code) throw new AuthError('appeal_closed', 409);
  return fileAppeal(env, req, pass.userId, code, text);
}

async function leave(req, env, pass) {
  await env.DB.prepare('DELETE FROM suspended_visits WHERE id_hash = ?').bind(pass.hash).run();
  return reply(200, { ok: true }, [clearPass]);
}

const ROUTES = { '/api/suspended': { GET: view, DELETE: leave }, '/api/suspended/appeal': { POST: appeal } };

export const isSuspendedPath = (path) => path === '/api/suspended' || path.startsWith('/api/suspended/');

export async function suspendedRoute(req, env, url) {
  const found = ROUTES[url.pathname.replace(/\/+$/, '')];
  if (!found || !moderation(env) || !enabled(env) || url.protocol !== 'https:' || !env.APP_ORIGIN || url.origin !== env.APP_ORIGIN) {
    return reply(404, { error: 'not_found' });
  }
  if (!Object.hasOwn(found, req.method)) return reply(405, { error: 'method_not_allowed' });
  const handler = found[req.method];
  try {
    const changes = req.method !== 'GET';
    if (changes && req.headers.get('Origin') !== env.APP_ORIGIN) return reply(403, { error: 'forbidden' });
    if (!changes && ['cross-site', 'same-site'].includes(req.headers.get('Sec-Fetch-Site'))) return reply(403, { error: 'forbidden' });
    if (!(await withinBurst(env, req))) return reply(429, { error: 'rate_limited' });
    const pass = await readPass(req, env);
    // Whoever leaves loses the cookie also when its pass is gone already.
    if (!pass) return reply(401, { error: 'login_required' }, handler === leave ? [clearPass] : undefined);
    if (changes && req.headers.get('X-CSRF-Token') !== pass.csrf) return reply(403, { error: 'forbidden' });
    softLimit(env, pass.userId);
    return await handler(req, env, pass);
  } catch (e) {
    if (e instanceof AuthError) return reply(e.status, { error: e.reason });
    console.error('suspended route failed', e && e.name);
    return reply(503, { error: 'unavailable' });
  }
}
