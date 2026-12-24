// The battle history: what the own list in me.js and the list of a friend share, and the list of a
// friend itself (Phase 07.5, ADR-023). A friend gets confirmed battles of the main account only, and
// of each battle no more than ITEM says: nothing that identifies it, tells where it came from or
// that details of it exist.
import { MAIN_GAME, ONE_FRIEND, friendShows } from '../access.js';
import { SUM_COLS, visibleRecords } from '../stats.js';
import { AuthError, b64url, fromB64url, hmac, reply } from './common.js';
import { secret } from './guard.js';
import { reserve } from './quota.js';
import { PUBLIC_ID } from './social.js';

export const MAX_PAGE = 100;

export function intParam(url, name, { min, max, fallback }) {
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

// --- cursor ---------------------------------------------------------------------------------
// Opaque and sealed: it carries the keyset position (sorted value, id) and whom it was made for, so
// row numbers never reach the client and a cursor cannot be moved to another person, game or list.
// Every purpose has its own key. All cursors have one length, which else would tell of the size of
// the numbers inside.
const CURSOR_LENGTH = 320;
async function sealKey(env, purpose) {
  return crypto.subtle.importKey('raw', await hmac(secret(env), purpose), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function seal(env, purpose, payload) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const text = new TextEncoder().encode(JSON.stringify(payload).padEnd(CURSOR_LENGTH));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await sealKey(env, purpose), text);
  return b64url(new Uint8Array([...iv, ...new Uint8Array(data)]));
}
// `expected` must be in it, exactly. Everything else is the same refusal.
export async function unseal(env, purpose, text, expected) {
  try {
    if (typeof text !== 'string' || !/^[A-Za-z0-9_-]{20,512}$/.test(text)) throw new Error('shape');
    const raw = fromB64url(text);
    const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(0, 12) }, await sealKey(env, purpose), raw.slice(12));
    const cursor = JSON.parse(new TextDecoder().decode(data));
    if (Object.entries(expected).some(([key, value]) => cursor[key] !== value)
      || !Number.isSafeInteger(cursor.v) || !Number.isSafeInteger(cursor.id)) throw new Error('scope');
    return cursor;
  } catch {
    throw new AuthError('bad_request');
  }
}

// --- filters --------------------------------------------------------------------------------
// Nothing of a request gets into SQL, it only chooses from these two.
export const BATTLE_ORDER = new Map([
  ['recent', ['r.ts', 'DESC', '<']],
  ['oldest', ['r.ts', 'ASC', '>']],
  ['damage', ['r.damage', 'DESC', '<']],
]);
export const BATTLE_RESULTS = new Map([
  ['all', '1'],
  ['win', 'r.battles = 1 AND r.wins = 1'],
  ['loss', 'r.battles = 1 AND r.losses = 1'],
  ['draw', 'r.battles = 1 AND r.wins = 0 AND r.losses = 0'],
]);

export function battleFilters(url, defaultLimit) {
  const f = {
    limit: intParam(url, 'limit', { min: 1, max: MAX_PAGE, fallback: defaultLimit }),
    tank: url.searchParams.has('tank') ? intParam(url, 'tank', { min: 1, max: 2 ** 31 }) : null,
    from: intParam(url, 'from', { min: 0, max: 2 ** 31, fallback: 0 }),
    to: intParam(url, 'to', { min: 0, max: 2 ** 31, fallback: 2 ** 31 }),
    result: url.searchParams.get('result') ?? 'all',
    sort: url.searchParams.get('sort') ?? 'recent',
  };
  if (f.from >= f.to || !BATTLE_ORDER.has(f.sort) || !BATTLE_RESULTS.has(f.result)) throw new AuthError('bad_request');
  // Newest or oldest first follows the index; anything else may read the whole period.
  f.scans = f.sort === 'damage' || f.tank !== null || f.result !== 'all';
  return f;
}

// --- the list of a friend -------------------------------------------------------------------
const FRIEND_CURSOR = 'friend-battles-cursor';
const FRIEND_PAGE = 25;
const PARAMS = ['limit', 'tank', 'from', 'to', 'result', 'sort', 'cursor'];
const ITEM = ['tank_id', 'ts', ...SUM_COLS];

// ?1 is the viewer and ?2 the public id. This finds the numbers that visibleRecords() and the index
// need, and only for a history that is open. It decides nothing: the statement that reads the battles
// has all conditions again and shows nothing when one of these numbers is not right any more.
const OPEN_GAME = `FROM ${ONE_FRIEND} JOIN ${MAIN_GAME} WHERE ${friendShows('battles')}`;
const FIND = `SELECT u.id AS owner, g.id AS link, g.account_id AS account ${OPEN_GAME}`;
const IS_FRIEND = `SELECT 1 FROM ${ONE_FRIEND} WHERE ${friendShows()}`;
const SCOPE = `FROM records r WHERE r.account_id = ?5 AND r.status = 'final' AND ${visibleRecords('r', 3, '?5')}
  AND EXISTS (SELECT 1 ${OPEN_GAME} AND u.id = ?3 AND g.id = ?4 AND g.account_id = ?5)`;

// Everybody goes the same way: who is no friend or has closed the history differs from an empty
// history neither in the steps nor in when the budget refuses. `link` is the one of the cursor.
async function readOpen(env, req, s, publicId, { scans, link = null }, statement) {
  const pair = [s.userId, publicId];
  const [{ results: [found] }] = await env.DB.batch([env.DB.prepare(`${FIND} AND (?3 IS NULL OR g.id = ?3)`).bind(...pair, link)]);
  if (scans) await reserve(env, req, { games: found ? [found.account] : [] });
  const [friend, read] = await env.DB.batch([
    env.DB.prepare(IS_FRIEND).bind(...pair),
    statement([...pair, found?.owner ?? null, found?.link ?? null, found?.account ?? null]),
  ]);
  if (!friend.results.length) throw new AuthError('not_found', 404);
  return { rows: read.results, link: found?.link };
}

export async function friendBattles(req, env, s, url, publicId) {
  if (!PUBLIC_ID.test(publicId)) throw new AuthError('not_found', 404);
  const keys = [...url.searchParams.keys()];
  if (keys.some((k) => !PARAMS.includes(k)) || new Set(keys).size < keys.length) throw new AuthError('bad_request');
  const f = battleFilters(url, FRIEND_PAGE);
  const [column, direction, comparison] = BATTLE_ORDER.get(f.sort);
  const scope = { u: s.userId, p: publicId, q: JSON.stringify([f.tank, f.from, f.to, f.result, f.sort]) };
  const after = url.searchParams.has('cursor') ? await unseal(env, FRIEND_CURSOR, url.searchParams.get('cursor'), scope) : null;
  // SQLite takes only one bound of the time from the index. Without this one a page far down the list
  // would read everything before it.
  const from = after && f.sort === 'oldest' ? Math.max(f.from, after.v) : f.from;
  const to = after && f.sort === 'recent' ? Math.min(f.to, after.v + 1) : f.to;
  const { rows, link } = await readOpen(env, req, s, publicId, { scans: f.scans, link: after?.g }, (args) => env.DB.prepare(
    `SELECT r.id, ${ITEM.map((c) => `r.${c}`).join(', ')}, ${column} AS sort_value ${SCOPE}
      AND (?6 IS NULL OR r.tank_id = ?6) AND r.ts >= ?7 AND r.ts < ?8 AND (${BATTLE_RESULTS.get(f.result)})
      ${after ? `AND (${column}, r.id) ${comparison} (?10, ?11)` : ''}
    ORDER BY ${column} ${direction}, r.id ${direction} LIMIT ?9`)
    .bind(...args, f.tank, from, to, f.limit + 1, ...(after ? [after.v, after.id] : [])));
  const page = rows.slice(0, f.limit);
  const last = page.at(-1);
  return reply(200, {
    items: page.map((r) => Object.fromEntries(ITEM.map((c) => [c, r[c]]))),
    next: rows.length > f.limit ? await seal(env, FRIEND_CURSOR, { ...scope, g: link, v: last.sort_value, id: last.id }) : null,
  });
}

export async function friendBattleTanks(req, env, s, _url, publicId) {
  if (!PUBLIC_ID.test(publicId)) throw new AuthError('not_found', 404);
  const { rows } = await readOpen(env, req, s, publicId, { scans: true }, (args) => env.DB.prepare(
    `SELECT DISTINCT r.tank_id ${SCOPE} ORDER BY r.tank_id`).bind(...args));
  return reply(200, { tanks: rows.map((r) => r.tank_id) });
}
