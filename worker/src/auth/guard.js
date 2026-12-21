// Rate limits, audit records and cleanup for authentication. Counters live in D1 so every
// Worker instance sees the same totals; each check is one row write.
import { AuthError, clientIp, hex, hmac, now } from './common.js';

// action: [limit, window seconds]
export const LIMITS = {
  'login:ip': [30, 900],
  'login:email': [10, 900],
  'mail:ip': [10, 3600],
  'mail:email': [3, 3600],
  'mail:global': [60, 86400],
  'oauth:ip': [30, 900],
  'reauth:ip': [30, 900],
  'reauth:user': [10, 900],
  'password:user': [10, 900],
  'stage:ip': [10, 900],
  'games:user': [30, 900],
  'bstoken:user': [10, 3600],
  'profile:user': [30, 900],
  'friend_request:user': [20, 3600],
  'friend_request:ip': [60, 3600],
  'social_lookup:user': [30, 900],
  'social_lookup:ip': [100, 900],
  'social:user': [60, 900],
  'friend_code_rotate:user': [5, 3600],
};

export function secret(env) {
  if (typeof env.AUTH_SECRET !== 'string' || env.AUTH_SECRET.length < 32) throw new AuthError('unavailable', 503);
  return env.AUTH_SECRET;
}

async function bucket(env, name, value) {
  return hex(await hmac(secret(env), `limit:${name}:${value}`));
}

export async function hit(env, name, value) {
  const [max, period] = LIMITS[name];
  const time = now();
  const start = time - (time % period);
  const row = await env.DB.prepare(`INSERT INTO auth_limits(bucket,window_start,hits) VALUES (?,?,1)
    ON CONFLICT(bucket) DO UPDATE SET
      hits = CASE WHEN window_start = excluded.window_start THEN hits + 1 ELSE 1 END,
      window_start = excluded.window_start
    RETURNING hits`).bind(await bucket(env, name, value), start).first();
  return row.hits <= max;
}

// Throws after recording the refusal. Check every dimension so a busy IP cannot hide an account.
export async function limit(env, req, checks) {
  let ok = true;
  for (const [name, value] of checks) {
    if (!(await hit(env, name, value === undefined ? clientIp(req) : value))) ok = false;
  }
  if (!ok) {
    await audit(env, req, { action: checks[0][0].split(':')[0], outcome: 'denied', reason: 'rate_limited' });
    throw new AuthError('rate_limited', 429);
  }
}

export async function ipHash(env, req) {
  return hex(await hmac(secret(env), 'ip:' + clientIp(req))).slice(0, 16);
}

export async function auditStatement(env, req, { actor = null, action, provider = null, outcome = 'ok', reason = null }) {
  return env.DB.prepare(`INSERT INTO audit_logs(id,actor_id,action,provider,outcome,reason,ip_hash,created_at)
    VALUES (?,?,?,?,?,?,?,?)`).bind(crypto.randomUUID(), actor, action, provider, outcome, reason,
    await ipHash(env, req), now());
}

export async function audit(env, req, entry) {
  try {
    await (await auditStatement(env, req, entry)).run();
  } catch (e) {
    console.error('audit failed', e && e.name);
  }
}

// Bounded cleanup on start routes; staging and production have no auth cron.
export async function cleanup(env) {
  const time = now();
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM auth_attempts WHERE id_hash IN
      (SELECT id_hash FROM auth_attempts WHERE expires_at < ? LIMIT 50)`).bind(time - 3600),
    env.DB.prepare(`DELETE FROM reauth_attempts WHERE id_hash IN
      (SELECT id_hash FROM reauth_attempts WHERE expires_at < ? LIMIT 50)`).bind(time - 3600),
    // Email attempts hold the address: drop them as soon as they are spent or expired. A spent
    // link fails the same way whether its row is marked used or gone.
    env.DB.prepare(`DELETE FROM auth_attempts WHERE id_hash IN (SELECT id_hash FROM auth_attempts
      WHERE provider = 'email' AND (used_at IS NOT NULL OR expires_at < ?) LIMIT 50)`).bind(time),
    env.DB.prepare(`DELETE FROM auth_limits WHERE bucket IN
      (SELECT bucket FROM auth_limits WHERE window_start < ? LIMIT 50)`).bind(time - 2 * 86400),
    env.DB.prepare(`DELETE FROM sessions WHERE id_hash IN
      (SELECT id_hash FROM sessions WHERE expires_at < ? LIMIT 50)`).bind(time - 86400),
    env.DB.prepare(`DELETE FROM friendships WHERE (user_lo, user_hi) IN
      (SELECT user_lo, user_hi FROM friendships WHERE status = 'declined' AND retry_after <= ? LIMIT 50)`).bind(time),
  ]);
}
