// Private owner API under /api/me/ (Phase 05.3, ADR-014/015). Every route needs a live session;
// changes also need the exact Origin and the session CSRF token. Nothing here is public and
// every response is private, no-store. A game is only ever selected by the session user's own
// game_accounts row, so a foreign or unknown account id answers the same 404.
//
// Which history rows an owner may read is decided by stats.js (visibleRecords/visibleBattles):
// his own epochs of the game, plus confirmed battles from before the first link while he holds
// the game. Hidden rows never enter a list, a total, an average, a count or an error message.
import { enabled } from '../sessions.js';
import { AuthError, b64url, fromB64url, hex, hmac, now, reply } from './common.js';
import { auditStatement, limit, secret } from './guard.js';
import { reserve, softLimit, withinBurst } from './quota.js';
import { body, session } from './request.js';
import { gameRows, shapeGames } from './games.js';
import { VISIBLE_PENDING } from '../mod.js';
import { SUM_COLS, lastNSql, periodSql, totals, visibleBattles, visibleRecords } from '../stats.js';
import { initialsOf, profileName, searchKey } from '../social-policy.js';
import { FRIEND_CATEGORIES, hasName, statsOpen } from '../access.js';
import { friendPage, friendsRating, globalRating } from './compare.js';
import { socialHandler } from './social.js';

export const isMePath = (path) => path === '/api/me' || path.startsWith('/api/me/');

const MAX_PAGE = 100;
const DEFAULT_PAGE = 50;
const MAX_LAST_N = 5000;
const MAX_DAILY_CELLS = 2500;
const BIO_MAX = 280;
const AVATARS = 16;

export const CATEGORIES = ['profile', 'games', 'stats', 'battles', 'battle_details', 'friends', 'achievements', 'leaderboard'];
export const DEFAULT_LEVELS = {
  profile: 'private', games: 'private', stats: 'private', battles: 'private', battle_details: 'private',
  friends: 'private', achievements: 'private', leaderboard: 'private',
};
// Only what friends can read already may be opened to them: a level chosen before that would open
// the category later without a new decision. The settings form offers exactly these levels.
const ALLOWED_LEVELS = Object.fromEntries(CATEGORIES.map((c) => [c, FRIEND_CATEGORIES.includes(c) ? ['private', 'friends'] : ['private']]));
// Taking part in the rating of all players. The form does not offer it: consent needs the text beside
// the button of the rating itself, and an older page draws whatever is in the list above.
const isJoining = (category, level) => category === 'leaderboard' && level === 'public';

// --- parameters -------------------------------------------------------------------------
function intParam(url, name, { min, max, fallback }) {
  const raw = url.searchParams.get(name);
  if (raw === null) {
    if (fallback === undefined) throw new AuthError('bad_request');
    return fallback;
  }
  if (!/^\d{1,16}$/.test(raw)) throw new AuthError('bad_request');
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new AuthError('bad_request');
  return n;
}
const gameParam = (url) => intParam(url, 'game', { min: 1, max: Number.MAX_SAFE_INTEGER });

// The game must be linked to the session user now. The same 404 covers "unknown" and "not yours".
async function ownGame(env, userId, accountId) {
  const row = await env.DB.prepare(`SELECT g.account_id, p.nickname FROM game_accounts g
    LEFT JOIN players p ON p.account_id = g.tracked_account_id
    WHERE g.user_id=? AND g.region='eu' AND g.account_id=?`).bind(userId, accountId).first();
  if (!row) throw new AuthError('not_found', 404);
  return row;
}

// --- text fields ---------------------------------------------------------------------------
// Rendering is text-only in the client; these rules keep hostile content out of storage as well.
function displayName(value) {
  if (value === null) return null;
  if (typeof value !== 'string') throw new AuthError('bad_request');
  if (!value.trim()) return null;
  const text = profileName(value);
  if (text === null) throw new AuthError('invalid_display_name');
  return text;
}

function biography(value) {
  if (typeof value !== 'string') throw new AuthError('bad_request');
  const text = value.normalize('NFC').replace(/\r\n?/g, '\n').trim();
  if (Array.from(text).length > BIO_MAX
    || /[\p{Cc}\p{Cs}\p{Co}\p{Cn}<>\u2028\u2029\u200E\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/u.test(text.replace(/\n/g, ''))) {
    throw new AuthError('invalid_bio');
  }
  return text;
}

function avatar(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AuthError('bad_request');
  if (value.kind === 'initials' && Object.keys(value).length === 1) return { kind: 'initials', id: null };
  if (value.kind === 'builtin' && Object.keys(value).length === 2 && Number.isInteger(value.id)
    && value.id >= 1 && value.id <= AVATARS) return { kind: 'builtin', id: value.id };
  throw new AuthError('invalid_avatar');
}

// --- profile -----------------------------------------------------------------------------------
async function readProfile(env, userId) {
  const [profile, primary, user] = await env.DB.batch([
    env.DB.prepare('SELECT display_name, bio, avatar_kind, avatar_id, updated_at FROM user_profiles WHERE user_id=?').bind(userId),
    env.DB.prepare(`SELECT g.region, g.account_id, p.nickname FROM game_accounts g
      LEFT JOIN players p ON p.account_id = g.tracked_account_id WHERE g.user_id=? AND g.is_primary=1`).bind(userId),
    env.DB.prepare('SELECT created_at FROM users WHERE id=?').bind(userId),
  ]);
  const p = profile.results[0] || { display_name: null, bio: '', avatar_kind: 'initials', avatar_id: null, updated_at: null };
  const game = primary.results[0] || null;
  const name = p.display_name || (game && game.nickname) || null;
  return {
    display_name: p.display_name,
    name,
    initials: initialsOf(name),
    bio: p.bio,
    avatar: { kind: p.avatar_kind, id: p.avatar_id },
    primary_game: game && { region: game.region, account_id: game.account_id, nickname: game.nickname },
    created_at: user.results[0] ? user.results[0].created_at : null,
    updated_at: p.updated_at,
  };
}

async function getProfile(req, env, s) {
  return reply(200, { profile: await readProfile(env, s.userId) });
}

async function patchProfile(req, env, s) {
  const input = await body(req);
  const keys = Object.keys(input);
  if (!keys.length || keys.some((k) => !['display_name', 'bio', 'avatar'].includes(k))) throw new AuthError('bad_request');
  const change = {};
  if ('display_name' in input) change.display_name = displayName(input.display_name);
  if ('bio' in input) change.bio = biography(input.bio);
  if ('avatar' in input) change.avatar = avatar(input.avatar);
  await limit(env, req, [['profile:user', s.userId], ['daily:user', s.userId]]);
  const time = now();
  await env.DB.batch([
    env.DB.prepare(`INSERT OR IGNORE INTO user_profiles(user_id, created_at, updated_at) VALUES (?1, ?2, ?2)`).bind(s.userId, time),
    env.DB.prepare(`UPDATE user_profiles SET
      display_name = CASE WHEN ?2 THEN ?3 ELSE display_name END,
      bio = CASE WHEN ?4 THEN ?5 ELSE bio END,
      avatar_kind = CASE WHEN ?6 THEN ?7 ELSE avatar_kind END,
      avatar_id = CASE WHEN ?6 THEN ?8 ELSE avatar_id END,
      updated_at = ?9 WHERE user_id = ?1`).bind(s.userId,
      'display_name' in change ? 1 : 0, change.display_name ?? null,
      'bio' in change ? 1 : 0, change.bio ?? null,
      change.avatar ? 1 : 0, change.avatar ? change.avatar.kind : null, change.avatar ? change.avatar.id : null,
      time),
    ...('display_name' in change ? [env.DB.prepare(`UPDATE user_social_settings SET search_key = ? WHERE user_id = ?`)
      .bind(searchKey(change.display_name), s.userId)] : []),
    // Without a name nobody takes part in the rating of all players, and a later name, which may be
    // the nickname of a linked account, is no new consent.
    ...(change.display_name === null ? [env.DB.prepare(`UPDATE user_privacy SET level = 'private', updated_at = ?2
      WHERE user_id = ?1 AND category = 'leaderboard' AND level <> 'private'`).bind(s.userId, time)] : []),
    await auditStatement(env, req, { actor: s.userId, action: 'profile_update', provider: 'session' }),
  ]);
  return reply(200, { profile: await readProfile(env, s.userId) });
}

// --- games and collection -----------------------------------------------------------------------
async function getGames(req, env, s) {
  const [games, tokens] = await env.DB.batch(gameRows(env, s.userId));
  return reply(200, { games: shapeGames(games.results, tokens.results) });
}

// State of collection per game. The recorded counts scan every readable row of the game, so
// they are opt-in (?counts=1): a status check must stay a few index reads. Counts come from the
// rows the owner may read, never from players.rec_*: those also hold what earlier owners and
// unassigned rows recorded.
async function getCollection(req, env, s, url) {
  const counts = url.searchParams.get('counts');
  if (counts !== null && counts !== '1') throw new AuthError('bad_request');
  if (counts) {
    const { results } = await env.DB.prepare('SELECT account_id FROM game_accounts WHERE user_id = ?').bind(s.userId).all();
    await reserve(env, req, { games: results.map((r) => r.account_id) });
  }
  const [games, tokens, recorded] = await env.DB.batch([
    ...gameRows(env, s.userId),
    counts
      ? env.DB.prepare(`SELECT g.account_id, COALESCE(SUM(r.battles), 0) AS battles, COUNT(r.id) AS records,
          MIN(r.ts) AS first_ts, MAX(r.ts) AS last_ts
        FROM game_accounts g LEFT JOIN records r ON r.account_id = g.account_id AND r.status = 'final'
          AND ${visibleRecords('r', 1)}
        WHERE g.user_id = ?1 GROUP BY g.account_id`).bind(s.userId)
      : env.DB.prepare('SELECT 1 WHERE 0'),
  ]);
  const shaped = shapeGames(games.results, tokens.results);
  return reply(200, {
    games: shaped.map((g) => {
      const c = recorded.results.find((r) => r.account_id === g.account_id);
      return {
        account_id: g.account_id,
        nickname: g.nickname,
        is_primary: g.is_primary,
        tracking: g.tracking,
        paused_at: g.paused_at,
        pause_reason: g.pause_reason,
        baseline_at: g.baseline_at,
        wg_last_battle_time: g.last_battle_time, // public lifetime value from the WG API
        keys_active: g.tokens.length,
        ...(c ? { recorded: { battles: Math.round((c.battles || 0) * 1000) / 1000, records: c.records || 0, first_ts: c.first_ts ?? null, last_ts: c.last_ts ?? null } } : {}),
      };
    }),
  });
}

// --- statistics -----------------------------------------------------------------------------------
async function getStats(req, env, s, url) {
  const accountId = gameParam(url);
  const period = url.searchParams.has('from') || url.searchParams.has('to');
  const tank = intParam(url, 'tank', { min: 1, max: 2 ** 31, fallback: null });
  const daily = url.searchParams.get('daily');
  if (daily !== null && (daily !== '1' || !period)) throw new AuthError('bad_request');
  let mode;
  let stmt;
  let trend;
  let most;
  if (period) {
    const from = intParam(url, 'from', { min: 0, max: 2 ** 31, fallback: 0 });
    const to = intParam(url, 'to', { min: 0, max: 2 ** 31, fallback: 2 ** 31 });
    if (from >= to || (daily && to - from > 91 * 86400)) throw new AuthError('bad_request');
    mode = { type: 'period', from, to };
    const filter = `AND ${visibleRecords('records', 4, '?1')} AND (?5 IS NULL OR tank_id = ?5)`;
    const args = [accountId, from, to, s.userId, tank];
    stmt = env.DB.prepare(periodSql(` ${filter}`)).bind(...args);
    if (daily) {
      trend = env.DB.prepare(`SELECT ts / 86400 * 86400 AS day, tank_id,
        ${SUM_COLS.map((col) => `SUM(${col}) AS ${col}`).join(', ')}
        FROM records WHERE account_id = ?1 AND status = 'final' AND ts >= ?2 AND ts < ?3 ${filter}
        GROUP BY day, tank_id ORDER BY day, tank_id LIMIT ?6`).bind(...args, MAX_DAILY_CELLS + 1);
    }
  } else {
    const n = intParam(url, 'n', { min: 1, max: MAX_LAST_N, fallback: 100 });
    mode = { type: 'last', n };
    if (tank === null) most = n; // the filter may look through everything to find n battles
    stmt = env.DB.prepare(lastNSql(` AND ${visibleRecords('records', 3, '?1')} AND (?4 IS NULL OR tank_id = ?4)`)).bind(accountId, n, s.userId, tank);
  }
  const game = await ownGame(env, s.userId, accountId);
  await reserve(env, req, { games: [accountId], most });
  const [aggregate, timeline] = await env.DB.batch(trend ? [stmt, trend] : [stmt]);
  return reply(200, {
    game: { account_id: game.account_id, nickname: game.nickname },
    scope: 'tankpulse_history', // own recorded battles, not the public WG lifetime numbers
    mode,
    ...totals(aggregate.results),
    ...(timeline ? { daily: timeline.results.length <= MAX_DAILY_CELLS ? timeline.results : null } : {}),
  });
}

async function getLifetime(req, env, s, url) {
  const accountId = gameParam(url);
  const { results } = await env.DB.prepare(`SELECT g.account_id, t.tank_id,
      ${SUM_COLS.map((col) => `t.${col}`).join(', ')}
    FROM game_accounts g LEFT JOIN tank_snapshots t ON t.account_id = g.account_id
    WHERE g.user_id = ?1 AND g.region = 'eu' AND g.account_id = ?2`).bind(s.userId, accountId).all();
  if (!results.length) throw new AuthError('not_found', 404);
  return reply(200, {
    scope: 'wg_lifetime_snapshot',
    tanks: results.filter((row) => row.tank_id !== null).map(({ account_id, ...row }) => row),
  });
}

// --- battle history -----------------------------------------------------------------------------------
// The cursor is opaque and sealed: it carries the keyset position (ts, id), the user and the game,
// so row numbers never reach the client and a cursor cannot be moved to another user or game.
async function sealKey(env) {
  return crypto.subtle.importKey('raw', await hmac(secret(env), 'me-cursor'), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(env, payload) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await sealKey(env), new TextEncoder().encode(JSON.stringify(payload)));
  return b64url(new Uint8Array([...iv, ...new Uint8Array(data)]));
}
async function unseal(env, text) {
  try {
    if (typeof text !== 'string' || !/^[A-Za-z0-9_-]{20,512}$/.test(text)) throw new Error('shape');
    const raw = fromB64url(text);
    const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, await sealKey(env), raw.slice(12));
    return JSON.parse(new TextDecoder().decode(data));
  } catch {
    throw new AuthError('bad_request');
  }
}

const BATTLE_ORDER = new Map([
  ['recent', ['r.ts', 'DESC', '<']],
  ['oldest', ['r.ts', 'ASC', '>']],
  ['damage', ['r.damage', 'DESC', '<']],
]);
const BATTLE_RESULTS = new Map([
  ['all', '1'],
  ['win', 'r.battles = 1 AND r.wins = 1'],
  ['loss', 'r.battles = 1 AND r.losses = 1'],
  ['draw', 'r.battles = 1 AND r.wins = 0 AND r.losses = 0'],
]);
const BATTLE_SCOPE = `FROM records r LEFT JOIN players pl ON pl.account_id = r.account_id
  WHERE r.account_id = ?2 AND (r.status = 'final' OR ${VISIBLE_PENDING}) AND ${visibleRecords('r', 1, '?2')}`;

async function getBattleTanks(req, env, s, url) {
  const accountId = gameParam(url);
  await ownGame(env, s.userId, accountId);
  await reserve(env, req, { games: [accountId] });
  const { results } = await env.DB.prepare(`SELECT DISTINCT r.tank_id ${BATTLE_SCOPE} ORDER BY r.tank_id`)
    .bind(s.userId, accountId).all();
  return reply(200, { tanks: results.map((r) => r.tank_id) });
}

async function getBattles(req, env, s, url) {
  const accountId = gameParam(url);
  const limitN = intParam(url, 'limit', { min: 1, max: MAX_PAGE, fallback: DEFAULT_PAGE });
  const tank = url.searchParams.has('tank') ? intParam(url, 'tank', { min: 1, max: 2 ** 31 }) : null;
  const from = intParam(url, 'from', { min: 0, max: 2 ** 31, fallback: 0 });
  const to = intParam(url, 'to', { min: 0, max: 2 ** 31, fallback: 2 ** 31 });
  const result = url.searchParams.get('result') ?? 'all';
  const sort = url.searchParams.get('sort') ?? 'recent';
  const source = url.searchParams.get('source') ?? 'all';
  if (from >= to || !BATTLE_ORDER.has(sort) || !BATTLE_RESULTS.has(result) || !['all', 'api', 'mod'].includes(source)) {
    throw new AuthError('bad_request');
  }
  const [sortColumn, direction, comparison] = BATTLE_ORDER.get(sort);
  const scope = JSON.stringify([tank, from, to, result, sort, source]);
  let before = { value: null, id: null };
  if (url.searchParams.has('cursor')) {
    const c = await unseal(env, url.searchParams.get('cursor'));
    if (c.u !== s.userId || c.g !== accountId || c.q !== scope || !Number.isSafeInteger(c.v) || !Number.isSafeInteger(c.id)) {
      throw new AuthError('bad_request');
    }
    before = { value: c.v, id: c.id };
  }
  await ownGame(env, s.userId, accountId);
  // Newest or oldest first without a filter follows the index; anything else may read the whole period.
  if (sort === 'damage' || tank !== null || result !== 'all' || source !== 'all') await reserve(env, req, { games: [accountId] });
  const { results } = await env.DB.prepare(`SELECT r.id, r.tank_id, r.ts, ${SUM_COLS.map((c) => 'r.' + c).join(', ')},
      r.source, r.status, r.arena_unique_id, ${sortColumn} AS sort_value,
      EXISTS (SELECT 1 FROM mod_battles m WHERE r.arena_unique_id IS NOT NULL AND m.arena_unique_id = r.arena_unique_id
        AND m.account_id = r.account_id AND m.detail IS NOT NULL AND ${visibleBattles('m', 1)}) AS has_detail
    ${BATTLE_SCOPE}
      AND (?3 IS NULL OR r.tank_id = ?3) AND r.ts >= ?4 AND r.ts < ?5
      AND (${BATTLE_RESULTS.get(result)}) AND (?6 = 'all' OR r.source = ?6)
      ${before.value === null ? '' : `AND (${sortColumn}, r.id) ${comparison} (?8, ?9)`}
    ORDER BY ${sortColumn} ${direction}, r.id ${direction} LIMIT ?7`)
    .bind(s.userId, accountId, tank, from, to, source, limitN + 1, ...(before.value === null ? [] : [before.value, before.id]))
    .all();
  const page = results.slice(0, limitN);
  const last = page[page.length - 1];
  const ids = await Promise.all(page.map((r) => hmac(secret(env), `rec:${s.userId}:${r.id}`)));
  const items = page.map((r, i) => ({
    id: hex(ids[i].subarray(0, 8)),
    tank_id: r.tank_id,
    ts: r.ts,
    ...Object.fromEntries(SUM_COLS.map((c) => [c, r[c]])),
    source: r.source,
    verified: r.status === 'final',
    arena: r.has_detail ? r.arena_unique_id : null,
  }));
  return reply(200, {
    game: accountId,
    items,
    next: results.length > limitN
      ? await seal(env, { u: s.userId, g: accountId, q: scope, v: last.sort_value, id: last.id })
      : null,
  });
}

async function getBattle(req, env, s, url, arena) {
  const accountId = gameParam(url);
  await ownGame(env, s.userId, accountId);
  const row = await env.DB.prepare(`SELECT m.detail FROM mod_battles m
    WHERE m.arena_unique_id = ?2 AND m.account_id = ?3 AND m.detail IS NOT NULL AND ${visibleBattles('m', 1)}`)
    .bind(s.userId, arena, accountId).first();
  if (!row) throw new AuthError('not_found', 404);
  return new Response(new Uint8Array(row.detail), { headers: {
    'Content-Type': 'application/octet-stream',
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  } });
}

// --- privacy ----------------------------------------------------------------------------------------------
async function readPrivacy(env, userId) {
  const { results } = await env.DB.prepare('SELECT category, level FROM user_privacy WHERE user_id=?').bind(userId).all();
  const stored = Object.fromEntries(results.map((r) => [r.category, r.level]));
  return CATEGORIES.map((category) => ({
    category,
    level: stored[category] || DEFAULT_LEVELS[category],
    allowed: ALLOWED_LEVELS[category],
  }));
}

async function getPrivacy(req, env, s) {
  return reply(200, { categories: await readPrivacy(env, s.userId) });
}

async function patchPrivacy(req, env, s) {
  const levels = await body(req);
  const asked = Object.entries(levels);
  if (!asked.length || asked.length > CATEGORIES.length) throw new AuthError('bad_request');
  for (const [category, level] of asked) {
    if (!CATEGORIES.includes(category) || typeof level !== 'string') throw new AuthError('bad_request');
    if (!['public', 'friends', 'private'].includes(level)) throw new AuthError('bad_request');
    // Anything not offered yet: a refusal that names no other state.
    if (!ALLOWED_LEVELS[category].includes(level) && !isJoining(category, level)) throw new AuthError('level_unavailable', 409);
  }
  const joining = levels.leaderboard === 'public';
  if (joining && levels.stats === 'private') throw new AuthError('stats_required', 409);
  // Whoever closes the statistics leaves the rating of all players, and does not come back with them.
  if (levels.stats === 'private') levels.leaderboard = 'private';

  // What joining needs, after this request. This early look writes nothing, not even a counter, when
  // it refuses; the statement below decides.
  const terms = () => env.DB.prepare(`SELECT ${statsOpen('?1')} AS stats, ${hasName('?1')} AS name,
    EXISTS (SELECT 1 FROM user_privacy WHERE user_id = ?1 AND category = 'leaderboard' AND level = 'public') AS joined`).bind(s.userId);
  const refuse = (row) => {
    if (!row.stats && !levels.stats) throw new AuthError('stats_required', 409);
    if (!row.name) throw new AuthError('profile_name_required', 409);
  };
  if (joining) refuse(await terms().first());

  // Closing is never stopped by a limit. It follows an opening, which is counted, so it is bounded
  // all the same; a request that changes nothing costs nothing. The levels read here only choose the
  // limits: another tab may open a category meanwhile, so what is asked to be private is written in
  // any case.
  const current = Object.fromEntries((await readPrivacy(env, s.userId)).map((c) => [c.category, c.level]));
  const opening = Object.entries(levels).some(([category, level]) => level !== 'private' && current[category] !== level);
  if (opening) await limit(env, req, [['profile:user', s.userId], ['daily:user', s.userId], ['privacy_open:user', s.userId]]);
  const written = opening ? levels : Object.fromEntries(Object.entries(levels).filter(([, level]) => level === 'private'));
  const [, , after] = await env.DB.batch([
    // One statement that skips equal levels, so parallel repeats write neither rows nor audit. Who
    // joins without open statistics or without a name changes nothing at all.
    env.DB.prepare(`INSERT INTO user_privacy(user_id, category, level, updated_at)
      SELECT ?1, j.key, j.value, ?3 FROM json_each(?2) j
      WHERE NOT ?4 OR ((?5 OR ${statsOpen('?1')}) AND ${hasName('?1')})
      ON CONFLICT(user_id, category) DO UPDATE SET level = excluded.level, updated_at = excluded.updated_at
      WHERE level <> excluded.level`).bind(s.userId, JSON.stringify(written), now(), joining ? 1 : 0, levels.stats ? 1 : 0),
    await auditStatement(env, req, { actor: s.userId, action: 'privacy_update', provider: 'session' }, { ifChanged: true }),
    terms(),
  ]);
  if (joining && !after.results[0].joined) refuse(after.results[0]);
  return reply(200, { categories: await readPrivacy(env, s.userId) });
}

// --- router -------------------------------------------------------------------------------------------------
const GET = {
  '/api/me/profile': getProfile,
  '/api/me/games': getGames,
  '/api/me/collection': getCollection,
  '/api/me/stats': getStats,
  '/api/me/lifetime': getLifetime,
  '/api/me/battles': getBattles,
  '/api/me/battles/tanks': getBattleTanks,
  '/api/me/privacy': getPrivacy,
  '/api/me/ratings/friends': friendsRating,
  '/api/me/ratings/global': globalRating,
};
const PATCH = {
  '/api/me/profile': patchProfile,
  '/api/me/privacy': patchPrivacy,
};

// Reads of a few rows that the frame of the page needs, with its way to the security section. They
// and changes stay open when the budget of rows is used up. Friendships do not: one change reads
// all relations of both people. Blocking somebody stays possible, with its own daily limit.
const LIGHT = ['/api/me/profile', '/api/me/games', '/api/me/privacy'];
const isCapped = (method, path) => (method === 'GET' ? !LIGHT.includes(path)
  : method !== 'PUT' && /^\/api\/me\/(friend-requests|friends|blocks)(\/|$)/.test(path));

export async function meRoute(req, env, url) {
  const path = url.pathname.replace(/\/+$/, '');
  if (!enabled(env) || url.protocol !== 'https:' || !env.APP_ORIGIN || url.origin !== env.APP_ORIGIN) {
    return reply(404, { error: 'not_found' });
  }
  try {
    const detail = /^\/api\/me\/battles\/(\d{1,20})$/.exec(path);
    const routes = req.method === 'GET' ? GET : req.method === 'PATCH' ? PATCH : null;
    const friend = req.method === 'GET' && /^\/api\/me\/social\/friends\/([^/]+)$/.exec(path);
    const social = friend ? { handler: friendPage, id: friend[1] } : socialHandler(req.method, path);
    const handler = social?.handler || (routes && routes[path]);
    if (!handler && !detail) {
      const status = social?.status ?? (routes ? 404 : 405);
      return reply(status, { error: status === 404 ? 'not_found' : 'method_not_allowed' });
    }
    if (detail && req.method !== 'GET') return reply(405, { error: 'method_not_allowed' });
    const write = req.method !== 'GET';
    if (write && req.headers.get('Origin') !== env.APP_ORIGIN) return reply(403, { error: 'forbidden' });
    // A link on another site must not use up the reads or the searches of the person who follows it.
    if (!write && ['cross-site', 'same-site'].includes(req.headers.get('Sec-Fetch-Site'))) return reply(403, { error: 'forbidden' });
    if (!(await withinBurst(env, req))) return reply(429, { error: 'rate_limited' });
    const s = await session(req, env, { csrf: write, capped: isCapped(req.method, path) });
    if (!write) softLimit(env, s.userId);
    if (social) return await handler(req, env, s, url, social.id);
    return detail ? await getBattle(req, env, s, url, detail[1]) : await handler(req, env, s, url);
  } catch (e) {
    if (e instanceof AuthError) return reply(e.status, { error: e.reason });
    console.error('me route failed', e && e.name);
    return reply(503, { error: 'unavailable' });
  }
}
