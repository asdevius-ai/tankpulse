import { counter } from './auth/guard.js';
import { withinBurst } from './auth/quota.js';

export const name = '__Host-tankpulse';
const lifetime = 86400;
export const idle = 1800;
// A session seen this recently is not written again; the client refreshes every 5 minutes.
const REFRESH_AFTER = 240;
const now = () => Math.floor(Date.now() / 1000);
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const randomId = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export const cookie = (value, age) =>
  `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;

async function digest(value) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
}

export function enabled(env) {
  return env.USER_CORE === 'enabled' && env.AUTH_SESSIONS === 'enabled';
}

// Phase 11: roles, reports and sanctions exist only with this switch.
export const moderation = (env) => env.MODERATION === 'enabled';

// `staff_at` records that this very request proved the one Google identity written in the live role
// of the user. The role is looked up by the statement that writes it, so no earlier read can be stale.
const rolePins = (user) => `EXISTS (SELECT 1 FROM staff WHERE user_id=${user} AND identity_id=? AND revoked_at IS NULL)`;

// The account page reads every open session of a user, so sign-ins must not pile them up: the
// sessions seen longest ago close first.
export const MAX_SESSIONS = 20;

// Call only after server-side authentication. Never accept a client-supplied user ID.
// `identity` is the sign-in method that was proved in this request, if the caller has one.
export async function issueSession(env, userId, identity = null) {
  if (!enabled(env)) throw new Error('Sessions disabled');
  const token = randomId();
  const time = now();
  const hash = await digest(token);
  const proved = moderation(env) && identity !== null;
  const [result] = await env.DB.batch([env.DB.prepare(`INSERT INTO sessions
    (family,id_hash,user_id,issued_at,last_seen_at,expires_at${proved ? ',staff_at' : ''})
    SELECT ?,?,id,?,?,?${proved ? `,CASE WHEN ${rolePins('users.id')} THEN ? END` : ''} FROM users WHERE id=? AND status='active'`)
    .bind(crypto.randomUUID(), hash, time, time, time + lifetime, ...(proved ? [identity, time] : []), userId),
  env.DB.prepare(`UPDATE sessions SET revoked_at=?1 WHERE id_hash IN (SELECT id_hash FROM sessions
    WHERE user_id=?2 AND revoked_at IS NULL AND id_hash<>?3 ORDER BY last_seen_at DESC, issued_at DESC LIMIT -1 OFFSET ${MAX_SESSIONS - 1})`)
    .bind(time, userId, hash)]);
  if (!result.meta.changes) throw new Error('Inactive user');
  return cookie(token, lifetime);
}

// The owner is looked up by key: an IN (SELECT …) list would read every user on every request.
export const live = `id_hash=? AND revoked_at IS NULL AND expires_at>?
  AND last_seen_at>? AND EXISTS (SELECT 1 FROM users u WHERE u.id=sessions.user_id AND u.status='active')`;

// Rotate without extending the absolute deadline. An identity is supplied only
// after its credentials have been verified.
export async function rotateSession(env, session, identity = null) {
  if (!enabled(env)) throw new Error('Sessions disabled');
  const token = randomId();
  const time = now();
  const proved = moderation(env) && identity !== null;
  const proofField = (identity ? ',reauth_at=?' : '')
    + (proved ? `,staff_at=CASE WHEN ${rolePins('sessions.user_id')} THEN ? ELSE staff_at END` : '');
  const proofCheck = identity ? `AND EXISTS (
    SELECT 1 FROM auth_identities a WHERE a.id=? AND a.user_id=sessions.user_id AND a.disabled_at IS NULL
  )` : '';
  const row = await env.DB.prepare(`UPDATE sessions SET id_hash=?,last_seen_at=?${proofField}
    WHERE ${live} AND user_id=? ${proofCheck} RETURNING expires_at`)
    .bind(await digest(token), time, ...(identity ? [time] : []), ...(proved ? [identity, time] : []),
      session.hash, time, time - idle, session.userId, ...(identity ? [identity] : [])).first();
  return row ? cookie(token, row.expires_at - time) : null;
}

export function revokeAll(DB, userId) {
  return DB.prepare('UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL')
    .bind(now(), userId);
}

export async function readSession(req, env) {
  if (!enabled(env)) return null;
  const tokens = (req.headers.get('Cookie') || '').split(';').map(s => s.trim())
    .filter(s => s.startsWith(name + '='));
  if (tokens.length !== 1) return null;
  const token = tokens[0].slice(name.length + 1);
  if (!/^[a-f0-9]{64}$/.test(token)) return null;
  const hash = await digest(token);
  const time = now();
  const row = await env.DB.prepare(`SELECT * FROM sessions WHERE ${live}`)
    .bind(hash, time, time - idle).first();
  if (!row) return null;
  if (env.reads) env.reads.userId = row.user_id;
  return { hash, family: row.family, userId: row.user_id, issuedAt: row.issued_at, seenAt: row.last_seen_at,
    reauthAt: row.reauth_at ?? row.issued_at, staffAt: row.staff_at ?? null, csrf: await digest('csrf:' + token) };
}

function reply(status, body, clear = false) {
  const headers = { 'Cache-Control': 'private, no-store' };
  if (clear) headers['Set-Cookie'] = cookie('', 0);
  return body ? Response.json(body, { status, headers }) : new Response(null, { status, headers });
}

export async function sessionRoute(req, env, url) {
  try {
    if (!enabled(env) || url.protocol !== 'https:' || url.origin !== env.APP_ORIGIN) return reply(404);
    const read = url.pathname === '/api/auth/session';
    if (req.method !== (read ? 'GET' : 'POST')) return reply(405);
    if (!read && req.headers.get('Origin') !== env.APP_ORIGIN) return reply(403);
    // Signing out is never refused by a limit.
    if (url.pathname !== '/api/auth/logout' && !(await withinBurst(env, req))) return reply(429, { error: 'rate_limited' });
    const session = await readSession(req, env);
    if (!session) return reply(401);
    if (read) return reply(200, { csrf: session.csrf });
    if (req.headers.get('X-CSRF-Token') !== session.csrf) return reply(403);
    if (url.pathname === '/api/auth/refresh') {
      const time = now();
      if (time - session.seenAt < REFRESH_AFTER) return reply(204);
      if (!env.AUTH_SECRET) {
        const result = await env.DB.prepare(`UPDATE sessions SET last_seen_at=? WHERE ${live}`)
          .bind(time, session.hash, time, time - idle).run();
        return reply(result.meta.changes ? 204 : 401);
      }
      // Only a refresh that wrote something counts: one session, however often it asks, cannot use
      // up the daily limit of the others.
      const c = await counter(env, 'refresh:user', session.userId);
      const [seen] = await env.DB.batch([
        env.DB.prepare(`UPDATE sessions SET last_seen_at=? WHERE ${live} AND last_seen_at<=?
          AND NOT EXISTS (SELECT 1 FROM auth_limits WHERE bucket=? AND window_start>=? AND hits>=?)`)
          .bind(time, session.hash, time, time - idle, time - REFRESH_AFTER, c.bucket, c.start, c.max),
        env.DB.prepare(`INSERT INTO auth_limits(bucket, window_start, hits) SELECT ?, ?, 1 WHERE changes() > 0
          ON CONFLICT(bucket) DO UPDATE SET
            hits = CASE WHEN window_start >= excluded.window_start THEN hits + 1 ELSE 1 END,
            window_start = max(window_start, excluded.window_start)`).bind(c.bucket, c.start),
      ]);
      if (seen.meta.changes) return reply(204);
      const latest = await readSession(req, env); // refreshed or revoked meanwhile, or the limit
      if (!latest) return reply(401);
      return time - latest.seenAt < REFRESH_AFTER ? reply(204) : reply(429, { error: 'rate_limited' });
    }
    await env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE family=? AND revoked_at IS NULL')
      .bind(now(), session.family).run();
    return reply(204, null, true);
  } catch (e) {
    return reply(503);
  }
}
