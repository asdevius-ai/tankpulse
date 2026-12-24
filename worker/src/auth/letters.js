// Letters nobody asked for just now: about a notification (Phase 08.5, ADR-026) and an invitation
// (08.6, ADR-027), and the way out of both, which needs no session. Each letter is claimed in one
// transaction with its limits and then sent at most once, after the answer of the route. Both
// switches are off by default: then nothing here reads, writes or calls anything.
import { enabled } from '../sessions.js';
import { AuthError, b64url, hex, hmac, now, randomToken, readJson, redirect, reply, safeEqual, sha256hex } from './common.js';
import { audit, auditStatement, counter, limit } from './guard.js';
import { deliveryAllowed, sendLetter } from './mail.js';
import { withinBurst } from './quota.js';

const DAY = 86400;
// The triggers of 0009 repeat these numbers; a test compares them.
export const NOTIFY_QUIET = 30 * DAY;
export const NOTIFY_KEEP = 90 * DAY;
export const NOTIFY_CAP = 100;
// One letter to an address over all senders, and how long a row without a refusal is kept.
export const INVITE_WAIT = 90 * DAY;

// The one condition of the list, the counter, the mark and the letter. ?1 is the recipient, ?2 the
// time now, s is notification_settings by LEFT JOIN. Cancelled, blocked and inactive do not match.
export const VISIBLE = `n.user_id = ?1 AND n.raised_at > ?2 - ${NOTIFY_KEEP}
  AND CASE n.kind WHEN 'friend_request' THEN coalesce(s.requests, 'site') WHEN 'invite_joined' THEN coalesce(s.joined, 'site')
    WHEN 'friend_accepted' THEN coalesce(s.accepted, 'site') ELSE 'off' END <> 'off'
  AND EXISTS (SELECT 1 FROM users u WHERE u.id = n.actor_id AND u.status = 'active')
  AND EXISTS (SELECT 1 FROM friendships f WHERE f.user_lo = min(n.user_id, n.actor_id) AND f.user_hi = max(n.user_id, n.actor_id)
    AND CASE n.kind WHEN 'friend_accepted' THEN f.status = 'accepted' AND f.requested_by = n.user_id
      ELSE f.status = 'pending' AND f.requested_by = n.actor_id END)`;
export const SETTINGS = 'LEFT JOIN notification_settings s ON s.user_id = n.user_id';

// Work that the person asking must not wait for, nor learn anything from. Without a context of the
// platform, as in the tests, it is awaited.
export function later(ctx, what, work) {
  const done = work().catch((e) => console.error(what + ' failed', e && e.name));
  if (!ctx?.waitUntil) return done;
  ctx.waitUntil(done);
}

// What a letter reads is about somebody else: it must not be charged to the reads of who asked.
export const unmetered = (env) => ({ ...env, DB: env.DB.source ?? env.DB, reads: undefined });

// --- notification -----------------------------------------------------------------------------

const ADDRESS = `FROM auth_identities WHERE user_id = u.id AND provider = 'email' AND verified_at IS NOT NULL
  AND disabled_at IS NULL ORDER BY created_at, id LIMIT 1`;
const RECIPIENT = `SELECT u.id, s.unsubscribe_token AS token, (SELECT subject ${ADDRESS}) AS address
  FROM users u JOIN notification_settings s ON s.user_id = u.id
  WHERE u.public_id = ? AND u.status = 'active' AND 'mail' IN (s.requests, s.accepted, s.joined)`;
const spent = (n) => `NOT EXISTS (SELECT 1 FROM auth_limits WHERE bucket = ?${n} AND window_start >= ?${n + 1} AND hits >= ?${n + 2})`;
// ?3 the actor, ?4 the time of this event: an alert that a repeat left as it was raised nothing and
// sends nothing. ?5 the kinds of the event, ?6 the address read before, ?7 to ?12 the two limits.
const CLAIM = `UPDATE notifications SET mailed_at = ?2 WHERE user_id = ?1 AND (kind, actor_id) IN (
    SELECT n.kind, n.actor_id FROM notifications n ${SETTINGS}
    WHERE ${VISIBLE} AND n.actor_id = ?3 AND n.raised_at = ?4 AND n.kind IN (SELECT value FROM json_each(?5))
      AND n.read_at IS NULL AND (n.mailed_at IS NULL OR n.mailed_at <= n.raised_at - ${NOTIFY_QUIET})
      AND CASE n.kind WHEN 'friend_request' THEN s.requests WHEN 'invite_joined' THEN s.joined
        WHEN 'friend_accepted' THEN s.accepted END = 'mail')
  AND EXISTS (SELECT 1 FROM auth_identities WHERE user_id = ?1 AND provider = 'email' AND subject = ?6
    AND verified_at IS NOT NULL AND disabled_at IS NULL)
  AND ${spent(7)} AND ${spent(10)}`;
// Counts only what the statement before it claimed.
const COUNT = `INSERT INTO auth_limits(bucket, window_start, hits)
  SELECT column1, column2, 1 FROM (VALUES (?1, ?2), (?3, ?4)) WHERE changes() > 0
  ON CONFLICT(bucket) DO UPDATE SET hits = CASE WHEN window_start >= excluded.window_start THEN hits + 1 ELSE 1 END,
    window_start = max(window_start, excluded.window_start)`;

// Without the key of the mail provider nothing could be sent, so letters are not offered either.
export const noticeReady = (env) => env.NOTIFY_MAIL === 'enabled' && Boolean(env.RESEND_API_KEY);

// `to` is the public id of who is told, `kinds` what the event may have raised at the time `at`.
export function noticeLetter(env, ctx, { actorId, to, kinds, at }) {
  if (!noticeReady(env)) return;
  const own = unmetered(env);
  return later(ctx, 'notification letter', async () => {
    const person = await own.DB.prepare(RECIPIENT).bind(to).first();
    if (!person?.address || !deliveryAllowed(own, person.address)) return;
    const [mine, all] = await Promise.all([
      counter(own, 'notify_mail:user', person.id), counter(own, 'notify_mail:global', 'all'),
    ]);
    const [claimed] = await own.DB.batch([
      own.DB.prepare(CLAIM).bind(person.id, now(), actorId, at, JSON.stringify(kinds), person.address,
        mine.bucket, mine.start, mine.max, all.bucket, all.start, all.max),
      own.DB.prepare(COUNT).bind(mine.bucket, mine.start, all.bucket, all.start),
    ]);
    if (!claimed.meta.changes) return;
    const sent = await sendLetter(own, { to: person.address, kind: 'notice', link: `${own.APP_ORIGIN}/#/me/notifications`,
      stop: person.token, idempotencyKey: await sha256hex('mail:' + randomToken()) });
    // Nothing is repeated: the alert stays on the site.
    if (sent === 'failed') console.error('notification letter not delivered');
  });
}

// --- invitation -------------------------------------------------------------------------------

// The first key writes, all of them read (rotation). One short key spoils the whole value: a
// refusal must never be forgotten because a secret was mistyped.
function inviteKeys(env) {
  const keys = String(env.INVITE_KEYS || '').split(',').map((k) => k.trim()).filter(Boolean);
  return keys.length && keys.every((k) => k.length >= 32) ? keys : null;
}
export const inviteReady = (env) => env.INVITE_MAIL === 'enabled' && Boolean(env.RESEND_API_KEY) && inviteKeys(env) !== null;

// Quotes, comments, lists and old routes are further spellings of one mailbox, past its limit and its refusal.
export const plainAddress = (email) => !/["(),:;<>[\]\\!%]/.test(email);

// One person often has many spellings of a mailbox. Only the limits and refusals use this form; the
// letter goes to the address as it was typed.
export function foldAddress(email) {
  let [local, domain] = email.split('@');
  local = local.split('+')[0] || local;
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    local = local.replaceAll('.', '') || local;
    domain = 'gmail.com';
  }
  return `${local}@${domain}`;
}

const addressHash = async (key, email) => hex(await hmac(key, 'invite-address:v1:' + foldAddress(email)));
const stopSignature = async (key, hash) => b64url(await hmac(key, 'invite-stop:v1:' + hash));

// ?1 the hash under the first key, ?2 under all of them, ?3 now, ?4 to ?6 the limit of all senders.
const RECORD = `INSERT INTO invite_addresses(address_hash, sent_at) SELECT ?1, ?3
  WHERE NOT EXISTS (SELECT 1 FROM invite_addresses WHERE address_hash IN (SELECT value FROM json_each(?2))
      AND (blocked_at IS NOT NULL OR sent_at > ?3 - ${INVITE_WAIT}))
    AND ${spent(4)}
  ON CONFLICT(address_hash) DO UPDATE SET sent_at = excluded.sent_at`;
const COUNT_ALL = `INSERT INTO auth_limits(bucket, window_start, hits) SELECT ?1, ?2, 1 WHERE changes() > 0
  ON CONFLICT(bucket) DO UPDATE SET hits = CASE WHEN window_start >= excluded.window_start THEN hits + 1 ELSE 1 END,
    window_start = max(window_start, excluded.window_start)`;
const PRUNE = `DELETE FROM invite_addresses WHERE address_hash IN (SELECT address_hash FROM invite_addresses
  WHERE blocked_at IS NULL AND sent_at <= ? LIMIT 20)`;

// Runs after the answer, which is the same whatever happens here. The address is never looked up
// among identities, stored or logged.
export async function invitationLetter(env, req, { userId, email, code }) {
  // Before the record: an address that cannot be reached here must not wait 90 days.
  if (!deliveryAllowed(env, email)) return;
  const keys = inviteKeys(env);
  const hashes = await Promise.all(keys.map((key) => addressHash(key, email)));
  const all = await counter(env, 'invite_mail:global', 'all');
  const time = now();
  const [recorded] = await env.DB.batch([
    env.DB.prepare(RECORD).bind(hashes[0], JSON.stringify(hashes), time, all.bucket, all.start, all.max),
    env.DB.prepare(COUNT_ALL).bind(all.bucket, all.start),
    env.DB.prepare(PRUNE).bind(time - INVITE_WAIT),
  ]);
  if (!recorded.meta.changes) return;
  const stop = `i1.${hashes[0]}.${await stopSignature(keys[0], hashes[0])}`;
  const sent = await sendLetter(env, { to: email, kind: 'invite', link: `${env.APP_ORIGIN}/#/invite/${code}`,
    stop, idempotencyKey: await sha256hex('mail:' + randomToken()) });
  await audit(env, req, { actor: userId, action: 'mail_invite', provider: 'email',
    outcome: sent === 'failed' ? 'error' : 'ok', reason: sent === 'sent' ? null : sent });
}

// --- the way out ------------------------------------------------------------------------------

const NOTICE_TOKEN = /^[0-9a-f]{64}$/;
const INVITE_TOKEN = /^i1\.([0-9a-f]{64})\.([A-Za-z0-9_-]{43})$/;
const wellFormed = (t) => typeof t === 'string' && (NOTICE_TOKEN.test(t) || INVITE_TOKEN.test(t));

// All letters of the person go back to «на сайті». The answer is the same for a token of nobody,
// which gets no letters either, and the page does not claim more than that.
async function stopNotices(env, req, token) {
  const row = await env.DB.prepare('SELECT user_id FROM notification_settings WHERE unsubscribe_token = ?').bind(token).first();
  if (!row) return;
  await env.DB.batch([
    env.DB.prepare(`UPDATE notification_settings SET requests = replace(requests, 'mail', 'site'),
        accepted = replace(accepted, 'mail', 'site'), joined = replace(joined, 'mail', 'site'), updated_at = ?2
      WHERE unsubscribe_token = ?1 AND 'mail' IN (requests, accepted, joined)`).bind(token, now()),
    await auditStatement(env, req, { actor: row.user_id, action: 'unsubscribe', provider: 'email' }, { ifChanged: true }),
  ]);
}

// No more invitations to the address, without end. Only who holds the letter has the signature.
async function stopInvitations(env, [, hash, signature]) {
  const keys = inviteKeys(env);
  // Without the keys a signature cannot be checked: say so, never claim that it is done.
  if (!keys) throw new AuthError('unavailable', 503);
  const signed = await Promise.all(keys.map((key) => stopSignature(key, hash)));
  if (!signed.some((s) => safeEqual(s, signature))) throw new AuthError('invalid_token');
  await env.DB.prepare(`INSERT INTO invite_addresses(address_hash, blocked_at) VALUES (?1, ?2)
    ON CONFLICT(address_hash) DO UPDATE SET blocked_at = excluded.blocked_at WHERE blocked_at IS NULL`)
    .bind(hash, now()).run();
}

export const UNSUBSCRIBE = '/api/mail/unsubscribe';

// GET changes nothing: mail scanners follow links. POST is what the page and, with one click, a
// mail program send; it needs no session, cookie, Origin or CSRF and works with the switches off.
// The token is never logged: the catch below prints the name of an error only.
export async function mailRoute(req, env, url) {
  if (!enabled(env) || url.protocol !== 'https:' || !env.APP_ORIGIN || url.origin !== env.APP_ORIGIN) {
    return reply(404, { error: 'not_found' });
  }
  try {
    if (!['GET', 'POST'].includes(req.method)) return reply(405, { error: 'method_not_allowed' });
    if (!(await withinBurst(env, req))) throw new AuthError('rate_limited', 429);
    const query = url.searchParams.get('t');
    if (req.method === 'GET') return redirect(`/#/unsubscribe/${wellFormed(query) ? query : '-'}`);
    // The page sends the token in the body, which request logs do not hold.
    const token = query ?? (await readJson(req))?.t;
    if (!wellFormed(token)) throw new AuthError('invalid_token');
    await limit(env, req, [['unsubscribe:ip']]);
    const invitation = INVITE_TOKEN.exec(token);
    if (invitation) await stopInvitations(env, invitation);
    else await stopNotices(env, req, token);
    return reply(200);
  } catch (e) {
    if (e instanceof AuthError) return reply(e.status, { error: e.reason });
    console.error('mail route failed', e && e.name);
    return reply(503, { error: 'unavailable' });
  }
}
