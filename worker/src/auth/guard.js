// Rate limits, audit records and cleanup for authentication. Counters live in D1, so every Worker
// instance sees the same totals. An accepted check writes its counters, the first refusal of a
// window also writes one audit row, further refusals write nothing (ADR-021).
import { AuthError, clientIp, clientNetwork, hex, hmac, now } from './common.js';

const DAY = 86400;

// action: [limit, window seconds]
export const LIMITS = {
  'login:ip': [30, 900],
  'login:email': [10, 900],
  'mail:ip': [10, 3600],
  'mail:email': [3, 3600],
  'mail:global': [60, DAY],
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
  'staff:user': [300, 900],
  'staff_write:user': [100, 3600],
  // Phase 11. Every attempt of a report counts, also one about an unknown profile. The three of the site
  // count the attempts that were not refused: all, those about strangers, and those from young profiles.
  'report:user': [5, DAY],
  'report:site': [200, DAY],
  'report:strangers': [100, DAY],
  'report:young': [40, DAY],
  'appeal:user': [10, DAY],
  'moderation:user': [60, 900],
  'friend_code_rotate:user': [5, 3600],
  'invite_link:user': [5, 3600],
  // Letters nobody asked for just now. With the 60 of signing in they stay under the 100 a day of the
  // mail provider, so that a sign-in letter is never left without a place (ADR-026).
  'notify_mail:user': [5, DAY],
  'notify_mail:global': [20, DAY],
  'invite_mail:user': [5, DAY],
  'invite_mail:global': [15, DAY],
  'unsubscribe:ip': [100, 3600], // mail providers send one-click requests from shared addresses
  'block:user': [100, DAY], // stays open when the budget of rows is used up, and reads a thousand
  // Caps on everything that writes: the short windows above add up to a whole day of the D1 Free
  // quota for one account. What a person needs to take an account back does not count in
  // daily:user: signing out, revoking, proving who they are, a new password, removing a way to
  // sign in, pausing a game and closing categories. An intruder must not be able to use it up.
  'daily:user': [500, DAY],
  'signin:ip': [500, 6 * 3600],
  'identity:user': [20, 3600],
  // Counted after the right password or a provider's proof, per user and client network. An intruder
  // who knows the password must not use up the owner's; a new password starts the first one anew.
  'login_ok:user': [100, DAY],
  'password_ok:user': [50, DAY],
  'privacy_open:user': [100, DAY], // closing is free, so it is the openings that bound its writes
  'refresh:user': [1000, DAY],
  // D1 rows read, not requests (see quota.js).
  'reads:user': [1_000_000, DAY],
  'reads:ip': [750_000, DAY],
  'reads_open:user': [600_000, 60],
  'reads_open:ip': [600_000, 60],
};

export function secret(env) {
  if (typeof env.AUTH_SECRET !== 'string' || env.AUTH_SECRET.length < 32) throw new AuthError('unavailable', 503);
  return env.AUTH_SECRET;
}

// What this isolate remembers about one database: counters known to be used up, local request
// windows and the last cleanup. Losing it is harmless, D1 holds the truth.
const memory = new WeakMap();
export function remembered(env) {
  const DB = env.DB.source ?? env.DB;
  if (!memory.has(DB)) memory.set(DB, { spent: new Map(), windows: new Map(), cleanedAt: 0, termsAt: 0 });
  return memory.get(DB);
}

export function keep(map, key, value, max = 5000) {
  map.delete(key);
  if (map.size >= max) map.delete(map.keys().next().value); // the oldest entry
  map.set(key, value);
}

export async function counter(env, name, value) {
  const [max, period] = LIMITS[name];
  const time = now();
  const start = time - (time % period);
  return { bucket: hex(await hmac(secret(env), `limit:${name}:${value}`)), start, max, end: start + period };
}

export const isSpent = (env, { bucket }) => (remembered(env).spent.get(bucket) ?? 0) > now();
export const markSpent = (env, { bucket, end }) => keep(remembered(env).spent, bucket, end);

const want = (n) => `WITH want(bucket, start, max) AS (VALUES ${Array(n).fill('(?,?,?)').join(',')})`;
const current = 'FROM want w JOIN auth_limits l ON l.bucket = w.bucket AND l.window_start >= w.start';

// Counts one request in every counter, or in none when any of them is used up. One statement, so
// parallel requests cannot pass the limit together. A late request of the previous window never
// moves a counter back.
async function take(env, counters) {
  if (counters.some((c) => isSpent(env, c))) return false;
  const { meta } = await env.DB.prepare(`INSERT INTO auth_limits(bucket, window_start, hits)
    ${want(counters.length)}
    SELECT bucket, start, 1 FROM want WHERE NOT EXISTS (SELECT 1 ${current} WHERE l.hits >= w.max)
    ON CONFLICT(bucket) DO UPDATE SET
      hits = CASE WHEN window_start >= excluded.window_start THEN hits + 1 ELSE 1 END,
      window_start = max(window_start, excluded.window_start)`)
    .bind(...counters.flatMap((c) => [c.bucket, c.start, c.max])).run();
  return meta.changes > 0;
}

export async function hit(env, name, value) {
  return take(env, [await counter(env, name, value)]);
}

// The audit row belongs to the step from max to max + 1, which happens once per window.
async function refuse(env, req, counters, action) {
  const args = counters.flatMap((c) => [c.bucket, c.start, c.max]);
  try {
    const [, , used] = await env.DB.batch([
      env.DB.prepare(`INSERT INTO audit_logs(id, action, outcome, reason, ip_hash, created_at)
        ${want(counters.length)} SELECT ?, ?, 'denied', 'rate_limited', ?, ?
        WHERE EXISTS (SELECT 1 ${current} WHERE l.hits = w.max)`)
        .bind(...args, crypto.randomUUID(), action, await ipHash(env, req), now()),
      env.DB.prepare(`UPDATE auth_limits SET hits = hits + 1 WHERE bucket IN
        (${want(counters.length)} SELECT w.bucket ${current} WHERE l.hits = w.max)`).bind(...args),
      env.DB.prepare(`${want(counters.length)} SELECT w.bucket ${current} WHERE l.hits > w.max`).bind(...args),
    ]);
    const spent = new Set(used.results.map((r) => r.bucket));
    for (const c of counters) if (spent.has(c.bucket)) markSpent(env, c);
  } catch (e) {
    console.error('audit failed', e && e.name);
  }
}

// checks: [name, value]; without a value the client network is counted.
export async function limit(env, req, checks) {
  const counters = await Promise.all(checks.map(([name, value]) => counter(env, name, value ?? clientNetwork(req))));
  if (await take(env, counters)) return;
  if (!counters.some((c) => isSpent(env, c))) await refuse(env, req, counters, checks[0][0].split(':')[0]);
  throw new AuthError('rate_limited', 429);
}

export async function ipHash(env, req) {
  return hex(await hmac(secret(env), 'ip:' + clientIp(req))).slice(0, 16);
}

// ifChanged: only when the statement before it in the batch changed a row, so parallel repeats of
// an action without a limit write nothing.
export async function auditStatement(env, req, { actor = null, action, provider = null, outcome = 'ok', reason = null }, { ifChanged = false } = {}) {
  return env.DB.prepare(`INSERT INTO audit_logs(id,actor_id,action,provider,outcome,reason,ip_hash,created_at)
    SELECT ?,?,?,?,?,?,?,? ${ifChanged ? 'WHERE changes() > 0' : ''}`).bind(crypto.randomUUID(), actor, action, provider, outcome, reason,
    await ipHash(env, req), now());
}

export async function audit(env, req, entry) {
  try {
    await (await auditStatement(env, req, entry)).run();
  } catch (e) {
    console.error('audit failed', e && e.name);
  }
}

// Bounded cleanup on start routes; staging and production have no auth cron. Once a minute per
// isolate is enough and keeps its CPU away from most sign-ins.
export async function cleanupDue(env) {
  const own = remembered(env);
  if (now() - own.cleanedAt < 60) return;
  own.cleanedAt = now();
  await cleanup(env);
  if (env.MODERATION !== 'enabled') return; // sessions.js imports this module, so not its moderation()
  // Its own transaction: a failure stops neither signing in nor the cleanup above. The terms in days
  // can wait, and their statements walk every old text that may not go yet.
  const terms = now() - own.termsAt >= 3600;
  if (terms) own.termsAt = now();
  try {
    await cleanupModeration(env, terms);
  } catch (e) {
    console.error('moderation cleanup failed', e && e.name);
  }
}

// The terms of project-docs/PHASE11_PLAN.md, section 8, in small portions. The triggers of migration
// 0011 check them against the clock of the database, so nothing here may run ahead of it. `terms`: also
// those counted in days; sanctions that are over and passes are seen to every time.
export async function cleanupModeration(env, terms = true) {
  const at = 'min(?1, unixepoch())';
  const before = (days) => `${at} - ${days * DAY}`;
  const run = (list) => env.DB.batch(list.map((sql) => env.DB.prepare(sql).bind(now())));
  await run([
    `UPDATE sanctions SET closed_at = ends_at, outcome = 'expired' WHERE id IN (SELECT id FROM sanctions
      WHERE closed_at IS NULL AND ends_at IS NOT NULL AND ends_at <= ${at} LIMIT 20)`,
    `DELETE FROM suspended_visits WHERE id_hash IN (SELECT id_hash FROM suspended_visits
      WHERE expires_at < ?1 LIMIT 50)`,
  ]);
  if (!terms) return;
  // Texts of a case stay while an appeal about it waits.
  const appealed = `EXISTS (SELECT 1 FROM sanctions s JOIN appeals a ON a.sanction_id = s.id
    WHERE s.case_id = c.id AND a.decided_at IS NULL)`;
  await run([
    `UPDATE reports SET text = NULL, name_seen = NULL, bio_seen = NULL WHERE (case_id, reporter_id) IN (
      SELECT r.case_id, r.reporter_id FROM reports r CROSS JOIN moderation_cases c ON c.id = r.case_id
      WHERE (r.text IS NOT NULL OR r.name_seen IS NOT NULL OR r.bio_seen IS NOT NULL) AND r.created_at < ${before(90)}
        AND (c.decided_at < ${before(90)} OR (c.decided_at IS NULL AND r.created_at < ${before(365)}))
        AND NOT ${appealed} LIMIT 50)`,
    `UPDATE moderation_cases SET note = NULL WHERE id IN (SELECT id FROM moderation_cases c
      WHERE note IS NOT NULL AND decided_at < ${before(90)} AND NOT ${appealed} LIMIT 20)`,
    // A case nobody decides keeps its note for a year. It is another case without it.
    `UPDATE moderation_cases SET note = NULL, version = version + 1 WHERE id IN (SELECT id FROM moderation_cases c
      WHERE note IS NOT NULL AND decided_at IS NULL AND opened_at < ${before(365)} AND NOT ${appealed} LIMIT 20)`,
    `DELETE FROM staff_ties WHERE (staff_id, user_id) IN (SELECT staff_id, user_id FROM staff_ties
      WHERE ended_at < ${before(90)} LIMIT 20)`,
    `UPDATE appeals SET text = NULL WHERE sanction_id IN (SELECT sanction_id FROM appeals
      WHERE text IS NOT NULL AND decided_at < ${before(90)} LIMIT 20)`,
    // Sanctions go before the cases they point at. Their appeals go with them.
    `DELETE FROM sanctions WHERE id IN (SELECT id FROM sanctions s WHERE closed_at IS NOT NULL
      AND closed_at < ${before(366)} AND NOT EXISTS (SELECT 1 FROM appeals a WHERE a.sanction_id = s.id
        AND a.decided_at IS NULL) LIMIT 20)`,
    `DELETE FROM moderation_cases WHERE id IN (SELECT id FROM moderation_cases c WHERE decided_at IS NOT NULL
      AND decided_at < ${before(366)} AND NOT EXISTS (SELECT 1 FROM sanctions WHERE case_id = c.id) LIMIT 20)`,
    `DELETE FROM moderation_log WHERE id IN (SELECT id FROM moderation_log WHERE at < ${before(731)} LIMIT 50)`,
  ]);
}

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
