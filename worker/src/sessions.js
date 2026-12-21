export const name = '__Host-tankpulse';
const lifetime = 86400;
export const idle = 1800;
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

// Call only after server-side authentication. Never accept a client-supplied user ID.
export async function issueSession(env, userId) {
  if (!enabled(env)) throw new Error('Sessions disabled');
  const token = randomId();
  const time = now();
  const result = await env.DB.prepare(`INSERT INTO sessions
    (family,id_hash,user_id,issued_at,last_seen_at,expires_at)
    SELECT ?,?,id,?,?,? FROM users WHERE id=? AND status='active'`)
    .bind(crypto.randomUUID(), await digest(token), time, time, time + lifetime, userId).run();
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
  const proofField = identity ? ',reauth_at=?' : '';
  const proofCheck = identity ? `AND EXISTS (
    SELECT 1 FROM auth_identities a WHERE a.id=? AND a.user_id=sessions.user_id AND a.disabled_at IS NULL
  )` : '';
  const row = await env.DB.prepare(`UPDATE sessions SET id_hash=?,last_seen_at=?${proofField}
    WHERE ${live} AND user_id=? ${proofCheck} RETURNING expires_at`)
    .bind(await digest(token), time, ...(identity ? [time] : []),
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
  return { hash, family: row.family, userId: row.user_id, issuedAt: row.issued_at,
    reauthAt: row.reauth_at ?? row.issued_at, csrf: await digest('csrf:' + token) };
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
    const session = await readSession(req, env);
    if (!session) return reply(401);
    if (read) return reply(200, { csrf: session.csrf });
    if (req.headers.get('X-CSRF-Token') !== session.csrf) return reply(403);
    if (url.pathname === '/api/auth/refresh') {
      const time = now();
      const result = await env.DB.prepare(`UPDATE sessions SET last_seen_at=? WHERE ${live}`)
        .bind(time, session.hash, time, time - idle).run();
      return reply(result.meta.changes ? 204 : 401);
    }
    await env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE family=? AND revoked_at IS NULL')
      .bind(now(), session.family).run();
    return reply(204, null, true);
  } catch {
    return reply(503);
  }
}
