// Game account management under /api/auth/games/ (Phase 04): primary game, unlink, pause and
// resume of collection, BattleSync tokens. Every statement is scoped to the session user; the
// database triggers of migration 0004 keep the invariants (one primary, privacy after unlink,
// pause through re-linking, at most two live tokens per game).
import { AuthError, constraintReason, now, randomToken, reply, sha256hex } from './common.js';
import { audit, auditStatement, limit } from './guard.js';
import { body, session } from './request.js';

const REGIONS = new Set(['eu']);
export const TOKEN_PREFIX = 'bs1_';
export const tokenPattern = /^bs1_[A-Za-z0-9_-]{43}$/;
export const tokenHash = (token) => sha256hex('battlesync:' + token);

function gameKey(input) {
  const region = input.region;
  const accountId = input.account_id;
  if (!REGIONS.has(region) || !Number.isSafeInteger(accountId) || accountId <= 0) throw new AuthError('bad_request');
  return { region, accountId };
}

async function ownedGame(env, userId, { region, accountId }) {
  const row = await env.DB.prepare(`SELECT id, is_primary FROM game_accounts
    WHERE user_id=? AND region=? AND account_id=?`).bind(userId, region, accountId).first();
  if (!row) throw new AuthError('not_found', 404);
  return row;
}

// What the owner sees about each game. Only the session user's own rows.
export function gameRows(env, userId) {
  return [
    env.DB.prepare(`SELECT g.region, g.account_id, g.slot, g.is_primary, p.nickname,
        s.paused_at, s.pause_reason, p.active, p.random_battles IS NULL AS baseline_pending,
        p.baseline_at, p.last_battle_time,
        EXISTS (SELECT 1 FROM auth_identities ai WHERE ai.user_id = g.user_id AND ai.provider = 'wg'
          AND ai.wg_account_id = g.account_id AND ai.disabled_at IS NULL) AS wg_login
      FROM game_accounts g
      LEFT JOIN players p ON p.account_id = g.tracked_account_id
      LEFT JOIN player_state s ON s.account_id = g.tracked_account_id
      WHERE g.user_id=? ORDER BY g.slot`).bind(userId),
    env.DB.prepare(`SELECT t.id, g.account_id, t.created_at, t.last_used_at FROM battlesync_tokens t
      JOIN game_accounts g ON g.id = t.game_id
      WHERE g.user_id=? AND t.revoked_at IS NULL ORDER BY t.created_at, t.id`).bind(userId),
  ];
}

export function shapeGames(games, tokens) {
  return games.map((g) => ({
    region: g.region,
    account_id: g.account_id,
    slot: g.slot,
    is_primary: g.is_primary,
    nickname: g.nickname,
    wg_login: Boolean(g.wg_login),
    tracking: g.paused_at !== null ? 'paused' : !g.active ? 'stopped' : g.baseline_pending ? 'starting' : 'collecting',
    paused_at: g.paused_at,
    pause_reason: g.pause_reason,
    baseline_at: g.baseline_at,
    last_battle_time: g.last_battle_time,
    tokens: tokens.filter((t) => t.account_id === g.account_id)
      .map(({ id, created_at, last_used_at }) => ({ id, created_at, last_used_at })),
  }));
}

const scoped = `account_id IN (SELECT tracked_account_id FROM game_accounts
  WHERE user_id=?1 AND region=?2 AND account_id=?3)`;

async function setPrimary(req, env) {
  const s = await session(req, env);
  const key = gameKey(await body(req));
  await limit(env, req, [['games:user', s.userId], ['daily:user', s.userId]]);
  await ownedGame(env, s.userId, key);
  // Two statements: SQLite checks the partial unique index row by row, so a one-statement
  // swap can fail. The clear runs only when the target is this user's game.
  const [, set] = await env.DB.batch([
    env.DB.prepare(`UPDATE game_accounts SET is_primary=0 WHERE user_id=?1 AND is_primary=1
      AND NOT (region=?2 AND account_id=?3)
      AND EXISTS (SELECT 1 FROM game_accounts WHERE user_id=?1 AND region=?2 AND account_id=?3)`)
      .bind(s.userId, key.region, key.accountId),
    env.DB.prepare('UPDATE game_accounts SET is_primary=1 WHERE user_id=?1 AND region=?2 AND account_id=?3')
      .bind(s.userId, key.region, key.accountId),
    await auditStatement(env, req, { actor: s.userId, action: 'game_primary', provider: 'wg' }),
  ]);
  if (!set.meta.changes) throw new AuthError('not_found', 404);
  return reply(200, { ok: true });
}

// Unlink keeps the history and its privacy, stops collection and deletes the game's tokens.
// A WG login of the same account must be removed first, explicitly: the identity is a way to
// sign in and is never deleted as a side effect (ADR-002, ADR-012).
async function unlink(req, env) {
  const s = await session(req, env, { recent: true });
  const key = gameKey(await body(req));
  await limit(env, req, [['games:user', s.userId], ['daily:user', s.userId]]);
  await ownedGame(env, s.userId, key);
  const login = await env.DB.prepare(`SELECT 1 FROM auth_identities WHERE user_id=? AND provider='wg'
    AND namespace=? AND wg_account_id=?`).bind(s.userId, key.region, key.accountId).first();
  if (login) throw new AuthError('wg_login_linked', 409);
  try {
    const [removed] = await env.DB.batch([
      env.DB.prepare('DELETE FROM game_accounts WHERE user_id=? AND region=? AND account_id=?')
        .bind(s.userId, key.region, key.accountId),
      await auditStatement(env, req, { actor: s.userId, action: 'game_unlink', provider: 'wg' }),
    ]);
    if (!removed.meta.changes) throw new AuthError('not_found', 404);
  } catch (e) {
    // A WG login linked in between holds the game through its foreign key.
    if (constraintReason(e) === 'conflict') throw new AuthError('wg_login_linked', 409);
    throw e;
  }
  return reply(200, { ok: true });
}

// Not in the daily cap: it follows a resume, which is, and a repeated pause changes and costs nothing.
async function pause(req, env) {
  const s = await session(req, env);
  const key = gameKey(await body(req));
  await ownedGame(env, s.userId, key);
  if (await env.DB.prepare(`SELECT 1 FROM player_state WHERE ${scoped} AND paused_at IS NOT NULL AND pause_reason='manual'`)
    .bind(s.userId, key.region, key.accountId).first()) return reply(200, { ok: true });
  await limit(env, req, [['games:user', s.userId]]);
  await env.DB.batch([
    env.DB.prepare(`UPDATE player_state SET paused_at=?4, pause_reason='manual', paused_by=?1
      WHERE ${scoped} AND (paused_at IS NULL OR pause_reason <> 'manual')`)
      .bind(s.userId, key.region, key.accountId, now()),
    await auditStatement(env, req, { actor: s.userId, action: 'game_pause', provider: 'wg' }, { ifChanged: true }),
  ]);
  return reply(200, { ok: true });
}

// Resume takes a fresh baseline: battles played during the pause are not recorded and never
// merged into one record with the next battle (ADR-012).
async function resume(req, env) {
  const s = await session(req, env);
  const key = gameKey(await body(req));
  await limit(env, req, [['games:user', s.userId], ['daily:user', s.userId]]);
  await ownedGame(env, s.userId, key);
  await env.DB.batch([
    env.DB.prepare(`UPDATE players SET random_battles=NULL, pending_since=NULL, active=1
      WHERE ${scoped} AND EXISTS (SELECT 1 FROM player_state st
        WHERE st.account_id = players.account_id AND st.paused_at IS NOT NULL)`)
      .bind(s.userId, key.region, key.accountId),
    env.DB.prepare(`UPDATE player_state SET paused_at=NULL, pause_reason=NULL, paused_by=NULL
      WHERE ${scoped} AND paused_at IS NOT NULL`).bind(s.userId, key.region, key.accountId),
    await auditStatement(env, req, { actor: s.userId, action: 'game_resume', provider: 'wg' }),
  ]);
  return reply(200, { ok: true });
}

// The token is returned once; only its SHA-256 is stored.
async function createToken(req, env) {
  const s = await session(req, env, { recent: true });
  const key = gameKey(await body(req));
  await limit(env, req, [['bstoken:user', s.userId], ['daily:user', s.userId]]);
  const game = await ownedGame(env, s.userId, key);
  const token = TOKEN_PREFIX + randomToken();
  const id = crypto.randomUUID();
  try {
    const [created] = await env.DB.batch([
      env.DB.prepare(`INSERT INTO battlesync_tokens(id, game_id, token_hash, created_at)
        SELECT ?, g.id, ?, ? FROM game_accounts g JOIN users u ON u.id = g.user_id
        WHERE g.id=? AND g.user_id=? AND u.status='active'`)
        .bind(id, await tokenHash(token), now(), game.id, s.userId),
      await auditStatement(env, req, { actor: s.userId, action: 'bs_token_create', provider: 'wg' }),
    ]);
    if (!created.meta.changes) throw new AuthError('not_found', 404);
  } catch (e) {
    if (String(e && e.message).includes('token limit')) {
      await audit(env, req, { actor: s.userId, action: 'bs_token_create', provider: 'wg', outcome: 'denied', reason: 'token_limit' });
      throw new AuthError('token_limit', 409);
    }
    throw e;
  }
  return reply(201, { id, token });
}

async function revokeToken(req, env) {
  const s = await session(req, env);
  const id = (await body(req)).id;
  if (typeof id !== 'string' || id.length > 64) throw new AuthError('bad_request');
  // Never limited, so an unknown or already revoked id must not cost an audit row.
  if (!(await env.DB.prepare(`SELECT 1 FROM battlesync_tokens t JOIN game_accounts g ON g.id = t.game_id
    WHERE t.id=? AND t.revoked_at IS NULL AND g.user_id=?`).bind(id, s.userId).first())) throw new AuthError('not_found', 404);
  const [revoked] = await env.DB.batch([
    env.DB.prepare(`UPDATE battlesync_tokens SET revoked_at=? WHERE id=? AND revoked_at IS NULL
      AND game_id IN (SELECT id FROM game_accounts WHERE user_id=?)`).bind(now(), id, s.userId),
    await auditStatement(env, req, { actor: s.userId, action: 'bs_token_revoke', provider: 'wg' }, { ifChanged: true }),
  ]);
  if (!revoked.meta.changes) throw new AuthError('not_found', 404);
  return reply(200, { ok: true });
}

export const GAME_ROUTES = {
  '/api/auth/games/primary': setPrimary,
  '/api/auth/games/unlink': unlink,
  '/api/auth/games/pause': pause,
  '/api/auth/games/resume': resume,
  '/api/auth/games/tokens/create': createToken,
  '/api/auth/games/tokens/revoke': revokeToken,
};
