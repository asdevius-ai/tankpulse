// Invitation links under /api/me/invites (Phase 08.3, ADR-027). A link leads to the social card of
// its owner and an ordinary friend request; social.js records the join with that request.
// me.js checks the session, Origin and CSRF before any handler here runs.
import { AuthError, normalizeEmail, now, randomToken, reply } from './common.js';
import { limit } from './guard.js';
import { invitationLetter, inviteReady, later, plainAddress, unmetered } from './letters.js';
import { body } from './request.js';
import { moderation } from '../sessions.js';
import { locked, locks, socialRefusal } from './sanctions.js';
import { CARD_FIELDS, PROFILE_JOIN, REACHABLE, RELATION, RELATION_JOINS, card, decisionBatch, joinState } from './social.js';

const CODE = /^[A-Za-z0-9_-]{22}$/; // 128 random bits
const unavailable = () => reply(404, { error: 'invite_unavailable' });

async function json(req, keys) {
  const input = await body(req);
  if (Object.keys(input).some((key) => !keys.includes(key))) throw new AuthError('bad_request');
  return input;
}

const currentCode = async (env, userId) => (await env.DB.prepare('SELECT code FROM invite_links WHERE user_id = ?')
  .bind(userId).first('code'));
const linkOf = (code) => (code ? { code } : null);

async function overview(req, env, s) {
  const row = await env.DB.prepare(`SELECT l.code, settings.discoverability, settings.request_policy,
      (SELECT count(*) FROM invite_joins j WHERE j.inviter_id = settings.user_id) AS joined
    FROM user_social_settings settings LEFT JOIN invite_links l ON l.user_id = settings.user_id
    WHERE settings.user_id = ?`).bind(s.userId).first();
  return reply(200, {
    link: linkOf(row.code),
    state: row.discoverability === 'hidden' ? 'hidden' : row.request_policy === 'nobody' ? 'no_requests' : 'ok',
    joined: row.joined,
    mail: inviteReady(env) ? 'ready' : 'off',
  });
}

// One statement replaces the old code, so parallel creations leave exactly one link.
async function createLink(req, env, s) {
  await json(req, []);
  await limit(env, req, [['invite_link:user', s.userId], ['daily:user', s.userId]]);
  const context = `WITH input AS (SELECT ?1 AS actor_id, ?2 AS code, ?3 AS at), decision AS (
    SELECT 'change' AS result FROM input JOIN users u ON u.id = input.actor_id AND u.status = 'active'
  )`;
  let result;
  try {
    result = await decisionBatch(env, req, s, {
      context, args: [s.userId, randomToken(16), now()], action: `'invite_link_create'`, auditWhen: `result = 'change'`,
      writes: [`INSERT INTO invite_links(user_id, code, created_at) SELECT ?1, ?2, ?3 FROM decision WHERE result = 'change'
        ON CONFLICT(user_id) DO UPDATE SET code = excluded.code, created_at = excluded.created_at`],
    });
  } catch (e) {
    return socialRefusal(env, s.userId, e);
  }
  if (!result) throw new AuthError('login_required', 401);
  // Read after the write: another request may have replaced or removed the link since.
  return reply(200, { link: linkOf(await currentCode(env, s.userId)) });
}

async function removeLink(req, env, s) {
  await limit(env, req, [['social:user', s.userId], ['daily:user', s.userId]]);
  const context = `WITH input AS (SELECT ?1 AS actor_id), decision AS (
    SELECT CASE WHEN EXISTS (SELECT 1 FROM invite_links l WHERE l.user_id = u.id) THEN 'change' ELSE 'unchanged' END AS result
    FROM input JOIN users u ON u.id = input.actor_id AND u.status = 'active'
  )`;
  const result = await decisionBatch(env, req, s, {
    context, args: [s.userId], action: `'invite_link_remove'`, auditWhen: `result = 'change'`,
    writes: [`DELETE FROM invite_links WHERE user_id = ?1 AND (SELECT result FROM decision) = 'change'`],
  });
  if (!result) throw new AuthError('login_required', 401);
  return reply(204);
}

// An invitation by letter. After the checks of the sender's own side the answer is always the same
// and comes before any look at the address, so it tells nothing about it (ADR-027).
async function mailLink(req, env, s, _url, _id, ctx) {
  if (!inviteReady(env)) throw new AuthError('email_unavailable', 403);
  const email = normalizeEmail((await json(req, ['email'])).email);
  if (!email || !plainAddress(email)) throw new AuthError('invalid_email');
  // A link that does not work, or by which no request can be sent, is not worth a letter.
  const code = await env.DB.prepare(`SELECT l.code FROM invite_links l
    JOIN user_social_settings settings ON settings.user_id = l.user_id
    WHERE l.user_id = ? AND settings.discoverability <> 'hidden' AND settings.request_policy <> 'nobody'`)
    .bind(s.userId).first('code');
  if (!code) {
    // A sanction on requests took the link away: say that and not that there is none.
    const held = moderation(env) && (await locks(env, s.userId)).find((l) => l.kind === 'social');
    if (held) return locked('social_restricted', held.ends_at);
    throw new AuthError('link_required', 409);
  }
  // Every accepted attempt counts, also one that sends nothing: else the limit would tell them apart.
  await limit(env, req, [['invite_mail:user', s.userId], ['daily:user', s.userId]]);
  await later(ctx, 'invitation letter', () => invitationLetter(unmetered(env), req, { userId: s.userId, email, code }));
  return reply(202, {});
}

// The card and the reachability are those of the lookup by friend code. `join` adds only what the
// viewer's own profile and the inviter's age say, never the inviter's blocks or request policy.
async function open(req, env, s) {
  const { code } = await json(req, ['code']);
  if (typeof code !== 'string') throw new AuthError('bad_request');
  await limit(env, req, [['social_lookup:user', s.userId], ['social_lookup:ip'], ['daily:user', s.userId]]);
  if (!CODE.test(code)) return unavailable(); // a cut link looks like any other that does not work
  const person = await env.DB.prepare(`SELECT ${CARD_FIELDS}, ${RELATION} AS relation,
      ${joinState('u.id', '?3')} AS join_state
    FROM invite_links l JOIN user_social_settings settings ON settings.user_id = l.user_id
    JOIN users u ON u.id = settings.user_id ${PROFILE_JOIN} ${RELATION_JOINS}
    WHERE l.code = ?2 AND ${REACHABLE}`).bind(s.userId, code, now()).first();
  if (!person) return unavailable();
  // Where a press would record nothing, the button for it is not offered.
  const offer = ['none', 'incoming'].includes(person.relation);
  return reply(200, { person: card(person), join: offer ? person.join_state : 'no' });
}

const ROUTES = new Map([
  ['/invites', { GET: overview }],
  ['/invites/link', { POST: createLink, DELETE: removeLink }],
  ['/invites/open', { POST: open }],
  ['/invites/mail', { POST: mailLink }],
]);

export function invitesHandler(method, path) {
  const suffix = path.slice('/api/me'.length);
  if (!/^\/invites(?:\/|$)/.test(suffix)) return null;
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return { status: 405 };
  const handler = ROUTES.get(suffix)?.[method];
  return handler ? { handler } : { status: 404 };
}
