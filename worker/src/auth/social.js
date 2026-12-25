import { initialsOf, searchKey, socialLimits } from '../social-policy.js';
import { AuthError, hex, now, reply } from './common.js';
import { ipHash, limit } from './guard.js';
import { noticeLetter } from './letters.js';
import { body } from './request.js';
import { socialRefusal } from './sanctions.js';

export const PUBLIC_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const fail = (code, status = 400) => { throw new AuthError(code, status); };

async function json(req, keys) {
  const input = await body(req);
  if (Object.keys(input).some((key) => !keys.includes(key))) fail('bad_request');
  return input;
}

function publicId(value) {
  if (typeof value !== 'string' || value.length !== 36 || !PUBLIC_ID.test(value)) fail('bad_request');
  return value;
}

async function otherId(env, s, value) {
  const id = publicId(value);
  const self = await env.DB.prepare('SELECT public_id FROM users WHERE id = ?').bind(s.userId).first('public_id');
  if (self === id) fail('bad_request');
  return id;
}

export const CARD_FIELDS = 'u.public_id, p.display_name, p.avatar_kind, p.avatar_id';
export const PROFILE_JOIN = 'LEFT JOIN user_profiles p ON p.user_id = u.id';

export function card(row) {
  return {
    public_id: row.public_id,
    name: row.display_name,
    initials: Array.from(initialsOf(row.display_name)).slice(0, 2).join(''),
    avatar: { kind: row.avatar_kind ?? 'initials', id: row.avatar_id },
    relation: row.relation,
  };
}

// Only the viewer's own block can appear in relation. A reverse block removes active edges
// in the insertion transaction, so discovery queries never need to look up that block.
export const RELATION = `CASE WHEN u.id = ?1 THEN 'self'
  WHEN b.blocker_id IS NOT NULL THEN 'blocked'
  WHEN f.status = 'accepted' THEN 'friend'
  WHEN f.status = 'pending' AND f.requested_by = ?1 THEN 'outgoing'
  WHEN f.status = 'pending' THEN 'incoming'
  ELSE 'none' END`;
export const RELATION_JOINS = `LEFT JOIN user_blocks b ON b.blocker_id = ?1 AND b.blocked_id = u.id
  LEFT JOIN friendships f ON f.user_lo = min(?1, u.id) AND f.user_hi = max(?1, u.id)`;

// Who can be found by a friend code or by an invitation link: one rule, so that both answer alike.
// The query joins user_social_settings as settings and users as u.
export const REACHABLE = `settings.discoverability <> 'hidden' AND u.status = 'active'`;

export const NEW_PROFILE_DAYS = 14;
const NEW_PROFILE = NEW_PROFILE_DAYS * 86400;

// Whether ?1 counts as new to the inviter `host`: 'yes', 'game' (only a linked game is missing) or
// 'no'. The game must never have belonged to another profile. Epochs name the owners since 0005;
// player_state also covers a link removed before them, as it is older than this profile then.
export const joinState = (host, at) => `(SELECT CASE
    WHEN x.created_at <= ${at} - ${NEW_PROFILE} OR h.created_at >= x.created_at
      OR EXISTS (SELECT 1 FROM invite_joins j WHERE j.joined_id = x.id) THEN 'no'
    WHEN NOT EXISTS (SELECT 1 FROM game_accounts g WHERE g.user_id = x.id) THEN 'game'
    WHEN EXISTS (SELECT 1 FROM game_accounts g JOIN player_state ps ON ps.account_id = g.tracked_account_id
      WHERE g.user_id = x.id AND ps.protected_at >= x.created_at AND NOT EXISTS (SELECT 1 FROM game_ownership_epochs e
        WHERE e.region = g.region AND e.account_id = g.account_id AND e.user_id <> x.id)) THEN 'yes'
    ELSE 'no' END
  FROM users x, users h WHERE x.id = ?1 AND h.id = ${host})`;

async function lookup(req, env, s) {
  const { code } = await json(req, ['code']);
  const key = typeof code === 'string' ? code.replace(/[\s-]/gu, '') : '';
  if (!/^[0-9a-fA-F]{12}$/.test(key)) fail('bad_request');
  await limit(env, req, [['social_lookup:user', s.userId], ['social_lookup:ip'], ['daily:user', s.userId]]);
  const person = await env.DB.prepare(`SELECT ${CARD_FIELDS}, ${RELATION} AS relation
    FROM user_social_settings settings JOIN users u ON u.id = settings.user_id
    ${PROFILE_JOIN} ${RELATION_JOINS}
    WHERE settings.friend_code = ?2 AND ${REACHABLE}`)
    .bind(s.userId, key.toUpperCase()).first();
  return person ? reply(200, { person: card(person) }) : reply(404, { error: 'not_found' });
}

async function search(req, env, s, url) {
  const q = url.searchParams.get('q');
  const key = q !== null && q.length <= 64 && searchKey(q);
  if (!key) fail('bad_request');
  await limit(env, req, [['social_lookup:user', s.userId], ['social_lookup:ip'], ['daily:user', s.userId]]);
  const { results } = await env.DB.prepare(`SELECT ${CARD_FIELDS}, ${RELATION} AS relation
    FROM user_social_settings settings JOIN users u ON u.id = settings.user_id
    ${PROFILE_JOIN} ${RELATION_JOINS}
    WHERE settings.discoverability = 'search' AND settings.search_key = ?2
      AND u.status = 'active' AND u.id <> ?1
    ORDER BY u.created_at, u.public_id LIMIT 10`).bind(s.userId, key).all();
  return reply(200, { people: results.map(card) });
}

export const VIEWER_EDGES = `SELECT user_hi AS other_id, status, requested_by, updated_at, accepted_at
    FROM friendships WHERE user_lo = ?1 AND status <> 'declined'
  UNION ALL
  SELECT user_lo, status, requested_by, updated_at, accepted_at
    FROM friendships WHERE user_hi = ?1 AND status <> 'declined'`;

async function requests(req, env, s, url) {
  const direction = url.searchParams.get('direction');
  if (!['incoming', 'outgoing'].includes(direction)) fail('bad_request');
  const { results } = await env.DB.prepare(`WITH edges AS (${VIEWER_EDGES})
    SELECT ${CARD_FIELDS}, ?2 AS relation, edges.updated_at AS requested_at
    FROM edges JOIN users u ON u.id = edges.other_id AND u.status = 'active' ${PROFILE_JOIN}
    WHERE edges.status = 'pending' AND (edges.requested_by = ?1) = (?2 = 'outgoing')
    ORDER BY requested_at DESC, u.public_id`).bind(s.userId, direction).all();
  return reply(200, { requests: results.map((row) => ({ person: card(row), requested_at: row.requested_at })) });
}

async function friends(req, env, s) {
  const { results } = await env.DB.prepare(`WITH edges AS (${VIEWER_EDGES})
    SELECT ${CARD_FIELDS}, 'friend' AS relation, edges.accepted_at AS since
    FROM edges JOIN users u ON u.id = edges.other_id AND u.status = 'active' ${PROFILE_JOIN}
    WHERE edges.status = 'accepted' ORDER BY since DESC, u.public_id`).bind(s.userId).all();
  return reply(200, { friends: results.map((row) => ({ person: card(row), since: row.since })) });
}

async function blocks(req, env, s) {
  // A viewer can block by public id alone. An entry must not grant access to the profile.
  const { results } = await env.DB.prepare(`SELECT u.public_id, b.created_at AS since
    FROM user_blocks b JOIN users u ON u.id = b.blocked_id AND u.status = 'active'
    WHERE b.blocker_id = ? ORDER BY since DESC, u.public_id`).bind(s.userId).all();
  return reply(200, { blocks: results.map((row) => ({
    person: card({ public_id: row.public_id, display_name: null, avatar_id: null, relation: 'blocked' }), since: row.since,
  })) });
}

// Read the decision, write the audit and make guarded changes in one ordered D1 transaction.
// All statements evaluate the same pre-write state. No decision depends on a separate read
// of the target or on a constraint error, including denials that must persist in the audit.
export async function decisionBatch(env, req, s, { context, args, action, auditWhen, writes }) {
  const { DB } = env;
  const argsAt = args.length;
  const decision = (sql, extra = []) => DB.prepare(`${context}\n${sql}`).bind(...args, ...extra);
  const [result] = await DB.batch([
    decision('SELECT result FROM decision'),
    decision(`INSERT INTO audit_logs(id,actor_id,action,provider,outcome,reason,ip_hash,created_at)
      SELECT ?${argsAt + 1}, ?1, ${action}, 'session',
        CASE WHEN result = 'request_unavailable' THEN 'denied' ELSE 'ok' END,
        CASE WHEN result = 'request_unavailable' THEN 'unavailable' END,
        ?${argsAt + 2}, ?${argsAt + 3}
      FROM decision WHERE ${auditWhen}`, [crypto.randomUUID(), await ipHash(env, req), now()]),
    ...writes.map((sql) => decision(sql)),
  ]);
  return result.results[0]?.result;
}

// Resolve the external id inside the decision. Only removing one's own block or friend may
// select an inactive counterpart, so neither comes back if that profile is restored.
// Unknown and self ids always have no target row.
const PAIR_CONTEXT = `WITH input AS (
    SELECT ?1 AS actor_id, ?2 AS public_id, ?3 AS at, ?4 AS friends_max,
      ?5 AS outgoing_max, ?6 AS incoming_max, ?7 AS blocks_max, ?8 AS cooldown, ?9 AS allow_inactive
  ), actor AS (
    SELECT u.id, p.display_name FROM input JOIN users u ON u.id = input.actor_id AND u.status = 'active'
    ${PROFILE_JOIN}
  ), target AS (
    SELECT u.id, min(u.id, actor.id) AS lo, max(u.id, actor.id) AS hi,
      settings.discoverability, settings.request_policy
    FROM input JOIN actor JOIN users u ON u.public_id = input.public_id AND u.id <> actor.id
      AND (u.status = 'active' OR input.allow_inactive)
    LEFT JOIN user_social_settings settings ON settings.user_id = u.id
  ), pair AS (
    SELECT f.* FROM target JOIN friendships f ON f.user_lo = target.lo AND f.user_hi = target.hi
  ), own_block AS (
    SELECT 1 FROM target JOIN user_blocks b ON b.blocker_id = ?1 AND b.blocked_id = target.id
  )`;

function pairArgs(s, id, allowInactive = false) {
  const { friends, outgoing, incoming, blocks, cooldown } = socialLimits();
  return [s.userId, id, now(), friends, outgoing, incoming, blocks, cooldown, Number(allowInactive)];
}

// Same set as social_active_friendships, but SQLite cannot push a column of an outer query into
// that view and would read every edge of every user. Each half here is one index search.
function edgeCount(user, status, direction = '') {
  const half = (own, peer) => `(SELECT count(*) FROM friendships e JOIN users p ON p.id = e.${peer} AND p.status = 'active'
    WHERE e.${own} = ${user} AND e.status = '${status}'
      ${direction ? `AND e.requested_by = e.${direction === 'outgoing' ? own : peer}` : ''})`;
  return `(${half('user_lo', 'user_hi')} + ${half('user_hi', 'user_lo')})`;
}

const OWN_FRIENDS = edgeCount('?1', 'accepted');
const TARGET_FRIENDS = edgeCount('target.id', 'accepted');
const ACCEPT_LIMITS = `WHEN ${OWN_FRIENDS} >= input.friends_max THEN 'friend_limit'
  WHEN ${TARGET_FRIENDS} >= input.friends_max THEN 'request_unavailable'`;
const PAIR_KEY = `(user_lo, user_hi) = (SELECT lo, hi FROM target)`;
const ACCEPT = `UPDATE friendships SET status = 'accepted', accepted_at = ?3, updated_at = ?3
  WHERE ${PAIR_KEY} AND status = 'pending' AND requested_by <> ?1
    AND (SELECT result FROM decision) = 'accept'`;

// ?10 is the code of an invitation link, NULL for an ordinary request. What the ordinary decision says
// of the person's own side stands. Then the link: whether it works does not depend on who asks, so a
// wrong code answers the same for everybody and does not tell whether a request would go through.
// Newness goes before a refusal of the other side: else somebody who is not new could watch for a block
// or a decline without ever sending a request. `join` of invites/open says as much about newness.
// Only a request that is made, or a consent given now, is recorded as a join.
// Both steps are MATERIALIZED: SQLite would otherwise count the friends again at every reference.
const BY_INVITE = `decision AS MATERIALIZED (
    SELECT CASE
      WHEN ?10 IS NULL OR ordinary.result NOT IN ('send', 'accept', 'request_unavailable') THEN ordinary.result
      WHEN ordinary.discoverability = 'hidden' OR NOT EXISTS (SELECT 1 FROM invite_links l
        WHERE l.code = ?10 AND l.user_id = ordinary.host) THEN 'invite_unavailable'
      -- Also true for the statements after the insert of the join, which decide again.
      WHEN EXISTS (SELECT 1 FROM invite_joins j WHERE j.joined_id = ?1 AND j.inviter_id = ordinary.host) THEN ordinary.result
      ELSE CASE ${joinState('ordinary.host', '?3')} WHEN 'yes' THEN ordinary.result WHEN 'game' THEN 'game_required'
        ELSE 'not_new' END
      END AS result
    FROM ordinary
  )`;

async function sendRequest(req, env, s, _url, _id, ctx) {
  const input = await json(req, ['to', 'invite']);
  const invite = input.invite === undefined ? null : input.invite;
  if ('invite' in input && typeof invite !== 'string') fail('bad_request');
  const id = await otherId(env, s, input.to);
  await limit(env, req, [['friend_request:user', s.userId], ['friend_request:ip'], ['daily:user', s.userId]]);
  const context = `${PAIR_CONTEXT}, ordinary AS MATERIALIZED (
    SELECT target.id AS host, target.discoverability, CASE
      WHEN actor.display_name IS NULL THEN 'profile_name_required'
      WHEN pair.status = 'accepted' THEN 'friend'
      WHEN pair.status = 'pending' AND pair.requested_by = ?1 THEN 'outgoing'
      WHEN pair.status = 'pending' THEN CASE ${ACCEPT_LIMITS} ELSE 'accept' END
      WHEN ${OWN_FRIENDS} >= input.friends_max THEN 'friend_limit'
      WHEN ${edgeCount('?1', 'pending', 'outgoing')} >= input.outgoing_max THEN 'outgoing_limit'
      WHEN target.id IS NOT NULL AND target.discoverability <> 'hidden' AND target.request_policy = 'everyone'
        AND NOT EXISTS (SELECT 1 FROM user_blocks WHERE blocker_id = ?1 AND blocked_id = target.id)
        AND NOT EXISTS (SELECT 1 FROM user_blocks WHERE blocker_id = target.id AND blocked_id = ?1)
        AND NOT (coalesce(pair.requested_by = ?1 AND pair.retry_after > input.at, 0))
        AND ${edgeCount('target.id', 'pending', 'incoming')} < input.incoming_max THEN 'send'
      ELSE 'request_unavailable' END AS result
    FROM input JOIN actor LEFT JOIN target LEFT JOIN pair
  ), ${BY_INVITE}`;
  const args = pairArgs(s, id);
  let result;
  try {
    result = await decisionBatch(env, req, s, {
    context, args: [...args, invite],
    action: `CASE WHEN result = 'accept' THEN 'friend_accept' ELSE 'friend_request' END`,
    auditWhen: `result IN ('send', 'accept', 'request_unavailable')`,
    // The join goes first: the trigger of the request looks for it to choose the kind of notification.
    writes: [`INSERT INTO invite_joins(joined_id, inviter_id, created_at)
      SELECT ?1, target.id, ?3 FROM target JOIN decision WHERE ?10 IS NOT NULL AND result IN ('send', 'accept')
      ON CONFLICT(joined_id) DO NOTHING`,
    `INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at,accepted_at)
      SELECT lo, hi, CASE WHEN result = 'accept' THEN 'accepted' ELSE 'pending' END,
        CASE WHEN result = 'accept' THEN target.id ELSE ?1 END, ?3, ?3,
        CASE WHEN result = 'accept' THEN ?3 END
      FROM target JOIN decision WHERE result IN ('send', 'accept')
      ON CONFLICT(user_lo,user_hi) DO UPDATE SET status = excluded.status, requested_by = excluded.requested_by,
        updated_at = excluded.updated_at, accepted_at = excluded.accepted_at, declined_at = NULL, retry_after = NULL
      WHERE (friendships.status = 'declined' AND excluded.status = 'pending')
        OR (friendships.status = 'pending' AND friendships.requested_by <> ?1 AND excluded.status = 'accepted')`],
    });
  } catch (e) {
    // Under a sanction on requests (the triggers of migration 0011). Consent to a request still works.
    return socialRefusal(env, s.userId, e);
  }
  if (result === 'send' || result === 'accept') {
    await noticeLetter(env, ctx, { actorId: s.userId, to: id, at: args[2],
      kinds: result === 'send' ? ['friend_request', 'invite_joined'] : ['friend_accepted'] });
  }
  if (result === 'send') return reply(201, { relation: 'outgoing' });
  if (result === 'accept' || result === 'friend') return reply(200, { relation: 'friend' });
  if (result === 'outgoing') return reply(200, { relation: result });
  if (!result) fail('login_required', 401);
  fail(result, result === 'invite_unavailable' ? 404 : 409);
}

const PENDING_ACTIONS = {
  accept: { action: 'friend_accept', where: 'pair.requested_by <> ?1', write: ACCEPT },
  decline: {
    action: 'friend_decline', where: 'pair.requested_by <> ?1',
    write: `UPDATE friendships SET status = 'declined', declined_at = ?3, updated_at = ?3, retry_after = ?3 + ?8
      WHERE ${PAIR_KEY} AND (SELECT result FROM decision) = 'decline'`,
  },
  cancel: {
    action: 'friend_cancel', where: 'pair.requested_by = ?1',
    write: `DELETE FROM friendships WHERE ${PAIR_KEY} AND (SELECT result FROM decision) = 'cancel'`,
  },
};

function pendingAction(command) {
  const { action, where, write } = PENDING_ACTIONS[command];
  return async (req, env, s, _url, rawId, ctx) => {
    const id = publicId(rawId);
    if (command !== 'cancel') await json(req, []);
    await limit(env, req, [['social:user', s.userId], ['daily:user', s.userId]]);
    const context = `${PAIR_CONTEXT}, decision AS (
      SELECT CASE
        WHEN pair.status = 'pending' AND ${where} THEN
          ${command === 'accept' ? `CASE ${ACCEPT_LIMITS} ELSE 'accept' END` : `'${command}'`}
        WHEN EXISTS (SELECT 1 FROM own_block) THEN 'blocked'
        WHEN pair.status = 'accepted' THEN 'friend'
        WHEN pair.status = 'pending' AND pair.requested_by = ?1 THEN 'outgoing'
        WHEN pair.status = 'pending' THEN 'incoming'
        ELSE 'none' END AS result
      FROM input JOIN actor LEFT JOIN target LEFT JOIN pair
    )`;
    const args = pairArgs(s, id);
    const result = await decisionBatch(env, req, s, {
      context, args, action: `'${action}'`, auditWhen: `result = '${command}'`, writes: [write],
    });
    if (result === 'accept') await noticeLetter(env, ctx, { actorId: s.userId, to: id, at: args[2], kinds: ['friend_accepted'] });
    if (result === command) return reply(200, { relation: command === 'accept' ? 'friend' : 'none' });
    if (result === 'friend_limit' || result === 'request_unavailable') fail(result, 409);
    if (!result) fail('login_required', 401);
    return reply(409, { error: 'not_pending', relation: result });
  };
}

const EDGE_ACTIONS = {
  friend_remove: {
    check: `EXISTS (SELECT 1 FROM pair WHERE status = 'accepted')`,
    write: `DELETE FROM friendships WHERE ${PAIR_KEY} AND (SELECT result FROM decision) = 'change'`,
  },
  block: {
    check: `NOT EXISTS (SELECT 1 FROM own_block)`,
    write: `INSERT INTO user_blocks(blocker_id,blocked_id,created_at)
      SELECT ?1,id,?3 FROM target WHERE (SELECT result FROM decision) = 'change'`,
  },
  unblock: {
    check: `EXISTS (SELECT 1 FROM own_block)`,
    write: `DELETE FROM user_blocks WHERE blocker_id = ?1 AND blocked_id = (SELECT id FROM target)
      AND (SELECT result FROM decision) = 'change'`,
  },
};

function edgeAction(action) {
  const { check, write } = EDGE_ACTIONS[action];
  const block = action === 'block';
  return async (req, env, s, _url, rawId) => {
    const id = block ? await otherId(env, s, rawId) : publicId(rawId);
    if (block) await json(req, []);
    await limit(env, req, [['social:user', s.userId], [block ? 'block:user' : 'daily:user', s.userId]]);
    const context = `${PAIR_CONTEXT}, decision AS (
      SELECT CASE WHEN target.id IS NULL THEN 'not_found'
        WHEN NOT (${check}) THEN 'unchanged'
        ${block ? `WHEN (SELECT count(*) FROM user_blocks b JOIN users u ON u.id = b.blocked_id
            WHERE b.blocker_id = ?1 AND u.status = 'active') >= input.blocks_max THEN 'block_limit'` : ''}
        ELSE 'change' END AS result
      FROM input JOIN actor LEFT JOIN target
    )`;
    const result = await decisionBatch(env, req, s, {
      context, args: pairArgs(s, id, action !== 'block'), action: `'${action}'`, auditWhen: `result = 'change'`, writes: [write],
    });
    if (!result) fail('login_required', 401);
    if (!block) return reply(204);
    if (result === 'not_found') fail(result, 404);
    if (result === 'block_limit') fail(result, 409);
    return reply(200, { relation: 'blocked' });
  };
}

const formatCode = (code) => code.replace(/(.{4})(?=.)/g, '$1-');

async function readSettings(env, userId) {
  const row = await env.DB.prepare(`SELECT discoverability, request_policy, friend_code
    FROM user_social_settings WHERE user_id = ?`).bind(userId).first();
  return { ...row, friend_code: formatCode(row.friend_code) };
}

async function settings(req, env, s) {
  return reply(200, await readSettings(env, s.userId));
}

async function patchSettings(req, env, s) {
  const input = await json(req, ['discoverability', 'request_policy']);
  if (!Object.keys(input).length
    || ('discoverability' in input && !['hidden', 'code', 'search'].includes(input.discoverability))
    || ('request_policy' in input && !['everyone', 'nobody'].includes(input.request_policy))) fail('bad_request');
  await limit(env, req, [['social:user', s.userId], ['daily:user', s.userId]]);
  const discoverability = input.discoverability ?? null;
  // Only turning search on needs a name. Someone who cleared it later can still save the other setting.
  // Profiles from before migration 0007 have no key until the first name edit or search opt-in.
  const legacyName = discoverability === 'search'
    ? await env.DB.prepare('SELECT display_name FROM user_profiles WHERE user_id = ?').bind(s.userId).first('display_name')
    : null;
  const context = `WITH input AS (SELECT ?1 AS actor_id, ?2 AS visibility, ?3 AS policy, ?4 AS name,
      ?5 AS search_key, ?6 AS at), decision AS (
    SELECT CASE WHEN input.visibility = 'search' AND settings.search_key IS NULL
      AND (p.display_name IS NOT input.name
        OR (input.search_key IS NULL AND settings.discoverability <> 'search')) THEN 'profile_name_required'
      ELSE 'change' END AS result
    FROM input JOIN users u ON u.id = input.actor_id AND u.status = 'active'
    JOIN user_social_settings settings ON settings.user_id = u.id ${PROFILE_JOIN}
  )`;
  const result = await decisionBatch(env, req, s, {
    context, args: [s.userId, discoverability, input.request_policy ?? null, legacyName, searchKey(legacyName), now()],
    action: `'social_settings'`, auditWhen: `result = 'change'`,
    writes: [`UPDATE user_social_settings SET discoverability = coalesce(?2, discoverability),
      request_policy = coalesce(?3, request_policy), search_key = coalesce(search_key, ?5), updated_at = ?6
      WHERE user_id = ?1 AND (SELECT result FROM decision) = 'change'`],
  });
  if (!result) fail('login_required', 401);
  if (result !== 'change') fail(result, 409);
  return reply(200, await readSettings(env, s.userId));
}

async function rotate(req, env, s) {
  await json(req, []);
  await limit(env, req, [['friend_code_rotate:user', s.userId], ['daily:user', s.userId]]);
  const context = `WITH input AS (SELECT ?1 AS actor_id, ?2 AS code, ?3 AS at), decision AS (
    SELECT CASE WHEN friend_code = input.code THEN 'collision' ELSE 'change' END AS result
    FROM input JOIN users u ON u.id = input.actor_id AND u.status = 'active'
    JOIN user_social_settings settings ON settings.user_id = u.id
  )`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = hex(crypto.getRandomValues(new Uint8Array(6))).toUpperCase();
    try {
      const result = await decisionBatch(env, req, s, {
        context, args: [s.userId, code, now()], action: `'friend_code_rotate'`, auditWhen: `result = 'change'`,
        writes: [`UPDATE user_social_settings SET friend_code = ?2, updated_at = ?3
          WHERE user_id = ?1 AND (SELECT result FROM decision) = 'change'`],
      });
      if (!result) fail('login_required', 401);
      if (result === 'change') return reply(200, { friend_code: formatCode(code) });
    } catch (error) {
      if (!String(error?.message).includes('UNIQUE constraint failed: user_social_settings.friend_code')) throw error;
    }
  }
  fail('unavailable', 503);
}

const ROUTES = new Map([
  ['/social/settings', { GET: settings, PATCH: patchSettings }],
  ['/social/friend-code/rotate', { POST: rotate }],
  ['/people/lookup', { POST: lookup }],
  ['/people/search', { GET: search }],
  ['/friend-requests', { GET: requests, POST: sendRequest }],
  ['/friend-requests/:id/accept', { POST: pendingAction('accept') }],
  ['/friend-requests/:id/decline', { POST: pendingAction('decline') }],
  ['/friend-requests/:id', { DELETE: pendingAction('cancel') }],
  ['/friends', { GET: friends }],
  ['/friends/:id', { DELETE: edgeAction('friend_remove') }],
  ['/blocks', { GET: blocks }],
  ['/blocks/:id', { PUT: edgeAction('block'), DELETE: edgeAction('unblock') }],
]);

export function socialHandler(method, path) {
  const suffix = path.slice('/api/me'.length);
  if (!/^\/(social|people|friend-requests|friends|blocks)(?:\/|$)/.test(suffix)) return null;
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return { status: 405 };
  const match = /^(\/(?:friend-requests|friends|blocks))\/([^/]+)(\/(?:accept|decline))?$/.exec(suffix);
  const routes = ROUTES.get(match ? `${match[1]}/:id${match[3] ?? ''}` : suffix);
  const handler = routes?.[method];
  return handler ? { handler, id: match?.[2] } : { status: 404 };
}
