// Notifications and their settings under /api/me/ (Phase 08.1, ADR-025). The rows are written by
// triggers of migration 0009 in the transaction of the event; this module only decides what of them
// is shown. me.js checks the session, Origin and CSRF before any handler here runs.
import { AuthError, now, reply } from './common.js';
import { limit } from './guard.js';
import { NOTIFY_CAP, NOTIFY_KEEP, NOTIFY_QUIET, SETTINGS, VISIBLE, noticeReady } from './letters.js';
import { body } from './request.js';
import { moderation } from '../sessions.js';
import { openTo } from './sanctions.js';
import { CARD_FIELDS, PROFILE_JOIN, PUBLIC_ID, VIEWER_EDGES, card, decisionBatch } from './social.js';

export { NOTIFY_CAP, NOTIFY_KEEP, NOTIFY_QUIET };

export const KINDS = ['friend_request', 'friend_accepted', 'invite_joined'];
const SETTING_KEYS = ['requests', 'accepted', 'joined'];
const LEVELS = ['off', 'site', 'mail'];
// A hundred items of the longest kind are about 9000 characters.
const READ_BODY = 16384;

const fail = (code, status = 400) => { throw new AuthError(code, status); };

const EDGE = 'friendships e ON e.user_lo = min(n.user_id, n.actor_id) AND e.user_hi = max(n.user_id, n.actor_id)';
// The time of the current request or consent, never of the first alert: an old date or an old place
// in the list would show that the request had been taken back before. One hint remains: a request sent
// again within the quiet window after it was seen is not new again.
const AT = `CASE n.kind WHEN 'friend_accepted' THEN e.accepted_at ELSE e.updated_at END`;

const LIST = `SELECT ${CARD_FIELDS}, n.kind, n.read_at, ${AT} AS at,
    CASE n.kind WHEN 'friend_accepted' THEN 'friend' ELSE 'incoming' END AS relation
  FROM notifications n ${SETTINGS} JOIN users u ON u.id = n.actor_id ${PROFILE_JOIN} JOIN ${EDGE}
  WHERE ${VISIBLE} ORDER BY at DESC, u.public_id, n.kind LIMIT ${NOTIFY_CAP}`;

const TOTALS = `WITH edges AS (${VIEWER_EDGES})
  SELECT count(*) FILTER (WHERE edges.status = 'pending' AND requested_by <> ?1) AS incoming,
         count(*) FILTER (WHERE edges.status = 'pending' AND requested_by = ?1) AS outgoing,
         count(*) FILTER (WHERE edges.status = 'accepted') AS friends
  FROM edges JOIN users u ON u.id = edges.other_id AND u.status = 'active'`;

const UNREAD = `SELECT count(*) AS unread, count(*) FILTER (WHERE n.kind <> 'friend_accepted') AS requests
  FROM notifications n ${SETTINGS} WHERE n.read_at IS NULL AND ${VISIBLE}`;

// ?3 is the list of items the page showed. A row whose event has another time now, such as a request
// sent again meanwhile, stays unread: nobody saw it. CROSS JOIN keeps the items as the outer loop.
const MARK = `UPDATE notifications SET read_at = ?2 WHERE user_id = ?1 AND read_at IS NULL
  AND (kind, actor_id) IN (SELECT n.kind, n.actor_id FROM json_each(?3) j
    CROSS JOIN users a ON a.public_id = json_extract(j.value, '$.id')
    CROSS JOIN notifications n ON n.user_id = ?1 AND n.kind = json_extract(j.value, '$.kind') AND n.actor_id = a.id
    CROSS JOIN ${EDGE}
    ${SETTINGS}
    WHERE n.read_at IS NULL AND ${VISIBLE} AND ${AT} = json_extract(j.value, '$.at'))`;

const counting = (env, userId, at) => [
  env.DB.prepare(TOTALS).bind(userId),
  env.DB.prepare(UNREAD).bind(userId, at),
];

// A request is in one counter only: new on the bell, seen or switched off beside the friends.
function counters([totals, unread]) {
  const { incoming, outgoing, friends } = totals.results[0];
  const { unread: count, requests } = unread.results[0];
  return { incoming, outgoing, friends, unread: count, waiting: incoming - requests };
}

// Phase 11: the new sanctions of the viewer and, with a role, what waits for the viewer's decision. One
// statement: without a role nothing of the queue is read. A replaced sanction is never shown, so it must
// not count as new.
const WAITING = 100;
const waiting = (from) => `(SELECT count(*) FROM (SELECT 1 FROM ${from} LIMIT ${WAITING}))`;
const MODERATION = `SELECT sanctions, CASE role
    WHEN 'moderator' THEN ${waiting(`moderation_cases c WHERE c.decided_at IS NULL AND ${openTo('moderator', 1)}`)}
    WHEN 'admin' THEN ${waiting(`moderation_cases c WHERE c.decided_at IS NULL AND ${openTo('admin', 1)}`)}
      + ${waiting(`appeals a JOIN sanctions x ON x.id = a.sanction_id WHERE a.decided_at IS NULL AND x.user_id <> ?1`)}
    END AS cases
  FROM (SELECT (SELECT count(*) FROM sanctions WHERE user_id = ?1 AND seen_at IS NULL AND outcome IS NOT 'replaced') AS sanctions,
    (SELECT role FROM staff WHERE user_id = ?1 AND revoked_at IS NULL) AS role)`;

async function summary(req, env, s) {
  // One transaction, so that the two counters cannot disagree.
  const results = await env.DB.batch([...counting(env, s.userId, now()),
    ...(moderation(env) ? [env.DB.prepare(MODERATION).bind(s.userId)] : [])]);
  const own = results[2]?.results[0];
  return reply(200, { ...counters(results), ...(own && { sanctions: own.sanctions,
    ...(own.cases !== null && { cases: own.cases }) }) });
}

async function list(req, env, s) {
  const { results } = await env.DB.prepare(LIST).bind(s.userId, now()).all();
  return reply(200, { items: results.map((row) => ({
    kind: row.kind, person: card(row), at: row.at, unread: row.read_at === null,
  })) });
}

function item(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 3) fail('bad_request');
  const { kind, id, at } = value;
  if (!KINDS.includes(kind) || typeof id !== 'string' || !PUBLIC_ID.test(id) || !Number.isSafeInteger(at) || at < 0) fail('bad_request');
  return { kind, id, at };
}

// No action counter: looking does not use up what a person may do, and there is never more to write
// than there were notifications. The read budget of ADR-021 applies, see me.js.
async function markRead(req, env, s) {
  const input = await body(req, READ_BODY);
  if (Object.keys(input).join() !== 'items' || !Array.isArray(input.items) || input.items.length > NOTIFY_CAP) fail('bad_request');
  const items = JSON.stringify(input.items.map(item));
  const at = now();
  const [, ...rest] = await env.DB.batch([env.DB.prepare(MARK).bind(s.userId, at, items), ...counting(env, s.userId, at)]);
  const { incoming, unread, waiting } = counters(rest);
  return reply(200, { incoming, unread, waiting });
}

const HAS_ADDRESS = `EXISTS (SELECT 1 FROM auth_identities WHERE user_id = ?1 AND provider = 'email'
  AND verified_at IS NOT NULL AND disabled_at IS NULL)`;

async function readSettings(env, userId) {
  const row = await env.DB.prepare(`SELECT coalesce(s.requests, 'site') AS requests, coalesce(s.accepted, 'site') AS accepted,
      coalesce(s.joined, 'site') AS joined, ${HAS_ADDRESS} AS address
    FROM users u LEFT JOIN notification_settings s ON s.user_id = u.id WHERE u.id = ?1`).bind(userId).first();
  return {
    requests: row.requests,
    accepted: row.accepted,
    joined: row.joined,
    mail: !noticeReady(env) ? 'off' : row.address ? 'ready' : 'no_address',
  };
}

async function settings(req, env, s) {
  return reply(200, await readSettings(env, s.userId));
}

async function patchSettings(req, env, s) {
  const input = await body(req);
  const keys = Object.keys(input);
  if (!keys.length || keys.some((key) => !SETTING_KEYS.includes(key) || !LEVELS.includes(input[key]))) fail('bad_request');
  // Turning letters off stays possible, whatever the switch says.
  const mail = keys.some((key) => input[key] === 'mail');
  if (mail && !noticeReady(env)) fail('email_unavailable', 403);
  await limit(env, req, [['social:user', s.userId], ['daily:user', s.userId]]);

  // The address is checked in the statement that writes, so removing it cannot slip in between.
  const context = `WITH input AS (SELECT ?1 AS actor_id, ?2 AS requests, ?3 AS accepted, ?4 AS joined, ?5 AS at), decision AS (
    SELECT CASE
      WHEN 'mail' IN (coalesce(input.requests, ''), coalesce(input.accepted, ''), coalesce(input.joined, ''))
        AND NOT ${HAS_ADDRESS} THEN 'email_required'
      WHEN coalesce(input.requests, s.requests, 'site') <> coalesce(s.requests, 'site')
        OR coalesce(input.accepted, s.accepted, 'site') <> coalesce(s.accepted, 'site')
        OR coalesce(input.joined, s.joined, 'site') <> coalesce(s.joined, 'site') THEN 'change'
      ELSE 'unchanged' END AS result
    FROM input JOIN users u ON u.id = input.actor_id AND u.status = 'active'
    LEFT JOIN notification_settings s ON s.user_id = u.id
  )`;
  const result = await decisionBatch(env, req, s, {
    context, args: [s.userId, input.requests ?? null, input.accepted ?? null, input.joined ?? null, now()],
    action: `'notification_settings'`, auditWhen: `result = 'change'`,
    writes: [
      // What arrived while a kind was off must not come back as new. Runs before the upsert, while
      // the old level is still there to see.
      `UPDATE notifications SET read_at = ?5 WHERE user_id = ?1 AND read_at IS NULL
        AND (SELECT result FROM decision) = 'change'
        AND EXISTS (SELECT 1 FROM notification_settings s WHERE s.user_id = ?1 AND CASE notifications.kind
          WHEN 'friend_request' THEN s.requests = 'off' AND coalesce(?2, 'off') <> 'off'
          WHEN 'friend_accepted' THEN s.accepted = 'off' AND coalesce(?3, 'off') <> 'off'
          WHEN 'invite_joined' THEN s.joined = 'off' AND coalesce(?4, 'off') <> 'off' END)`,
      `INSERT INTO notification_settings(user_id, requests, accepted, joined, updated_at)
        SELECT ?1, coalesce(?2, 'site'), coalesce(?3, 'site'), coalesce(?4, 'site'), ?5
        FROM decision WHERE result = 'change'
        ON CONFLICT(user_id) DO UPDATE SET requests = coalesce(?2, requests), accepted = coalesce(?3, accepted),
          joined = coalesce(?4, joined), updated_at = ?5`,
    ],
  });
  if (!result) fail('login_required', 401);
  if (result === 'email_required') fail(result, 409);
  return reply(200, await readSettings(env, s.userId));
}

const ROUTES = new Map([
  ['/notifications', { GET: list }],
  ['/notifications/read', { POST: markRead }],
  ['/notifications/settings', { GET: settings, PATCH: patchSettings }],
]);

// The summary of friends lives here since it also counts notifications. Its other methods are left
// to socialHandler, which answers them as before.
export function notificationsHandler(method, path) {
  const suffix = path.slice('/api/me'.length);
  if (suffix === '/social/summary') return method === 'GET' ? { handler: summary } : null;
  if (!/^\/notifications(?:\/|$)/.test(suffix)) return null;
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return { status: 405 };
  const handler = ROUTES.get(suffix)?.[method];
  return handler ? { handler } : { status: 404 };
}
