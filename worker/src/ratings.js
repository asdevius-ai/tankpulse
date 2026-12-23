// Ready sums for the ratings (Phase 07, ADR-024): game_ratings keeps one row per linked game with
// the last 7 days, 30 days and 100 battles. WN8 comes from the site's own code and table of
// expected values, so there is no second formula.
//
// Rights are not checked here. Whoever reads a row or asks for a new one must pass only games the
// viewer may see at this moment (consent, friendship, blocks, active profiles).
import { summarize } from '../../docs/js/wn8.js';
import expected from '../../docs/data/expected.json' with { type: 'json' };
import { now } from './auth/common.js';
import { reserve } from './auth/quota.js';
import { SUM_COLS, lastNSql, visibleRecords } from './stats.js';

const DAY = 86400;
const LAST = 100;
// One call computes at most this many games, to stay within the CPU time of a request.
export const MAX_GAMES = 15;
// Records of 30 days of one busy player, for the reservation of the read budget (ADR-021).
const MOST_RECORDS = 1500;

// fetched_at changes whenever the version or any value of the table does.
export const EDITION = `${expected.version} ${expected.fetched_at}`;
// The windows end with the current UTC day, today included.
export const dayOf = (time) => time - (time % DAY);
const start = (day, days) => day - (days - 1) * DAY;

// Whether the row `r` still holds the right numbers: 1 or 0, also without a row. ?day is dayOf(now),
// ?edition is EDITION. A row of an earlier day is good while no battle has left its windows and none
// entered them: the time of a BattleSync battle may lie after the midnight that ended the windows.
export const isCurrent = (r, day, edition) => `COALESCE(${r}.stale = 0 AND ${r}.edition = ?${edition} AND (${r}.day = ?${day}
  OR (${r}.day < ?${day} AND (${r}.last_ts IS NULL OR ${r}.last_ts < ${r}.day + ${DAY})
    AND (${r}.d7_first IS NULL OR ${r}.d7_first >= ?${day} - ${6 * DAY})
    AND (${r}.d30_first IS NULL OR ${r}.d30_first >= ?${day} - ${29 * DAY}))), 0)`;

const STORED = ['battles', 'wins', 'damage', 'spotted', 'frags', 'def', 'survived', 'xp', 'wn8'];
const COLUMNS = ['edition', 'day', 'd7_first', 'd30_first', 'last_ts',
  ...['d7', 'd30', 'b100'].flatMap((w) => STORED.map((c) => `${w}_${c}`))];

// The games of the list that still exist, with the same owner.
const LISTED = `json_each(?1) j JOIN game_accounts g ON g.id = json_extract(j.value, '$[0]')
  AND g.account_id = json_extract(j.value, '$[1]') AND g.user_id = json_extract(j.value, '$[2]')`;
const PLACE = `INSERT INTO game_ratings(account_id, game_id) SELECT g.account_id, g.id FROM ${LISTED}
  WHERE true ON CONFLICT DO NOTHING`;
const REVISIONS = `SELECT r.game_id, r.rev FROM ${LISTED} JOIN game_ratings r ON r.game_id = g.id`;
// 30 days in one scan; the rows of the last 7 are marked.
const PERIODS = `SELECT tank_id, ts >= ?4 AS recent, ${SUM_COLS.map((c) => `SUM(${c}) AS ${c}`).join(', ')}, MIN(ts) AS first_ts
  FROM records WHERE account_id = ?1 AND status = 'final' AND ts >= ?2 AND ts < ?3
    AND ${visibleRecords('records', 5, '?1')} GROUP BY tank_id, recent`;
const LATEST = lastNSql(` AND ${visibleRecords('records', 3, '?1')}`);
// Nothing is written when a battle came or the game was unlinked since the read.
const WRITE = `UPDATE game_ratings SET stale = 0, ${COLUMNS.map((c, i) => `${c} = ?${i + 3}`).join(', ')}
  WHERE game_id = ?1 AND rev = ?2`;

function values(day, periods, latest) {
  const week = periods.filter((t) => t.recent);
  const first = (rows) => rows.reduce((min, t) => (min === null || t.first_ts < min ? t.first_ts : min), null);
  const last = latest.reduce((max, t) => (max === null || t.last_ts > max ? t.last_ts : max), null);
  return [EDITION, day, first(week), first(periods), last,
    ...[week, periods, latest].flatMap((rows) => {
      const sums = summarize(rows, expected.data);
      return STORED.map((c) => (Number.isFinite(sums[c]) ? sums[c] : null));
    })];
}

// Computes the rows of up to MAX_GAMES games, { id, account_id, user_id } of game_accounts, and
// returns how many were written. Fewer than asked for means that something changed meanwhile and
// the row is still stale. Call it only for rows that are not current, and once per request: it
// takes a place in the read budget and throws 429 rate_limited when there is none. The caller then
// still has the numbers of before.
export async function refreshRatings(env, req, games, time = now()) {
  if (games.length > MAX_GAMES) throw new RangeError('too many games');
  if (!games.length) return 0;
  await reserve(env, req, { games: games.map((g) => g.account_id), most: MOST_RECORDS });
  const db = env.DB;
  const day = dayOf(time);
  const list = JSON.stringify(games.map((g) => [g.id, g.account_id, g.user_id]));
  // One transaction: the revisions belong to exactly these battles.
  const [, revisions, ...sums] = await db.batch([
    db.prepare(PLACE).bind(list),
    db.prepare(REVISIONS).bind(list),
    ...games.flatMap((g) => [
      db.prepare(PERIODS).bind(g.account_id, start(day, 30), day + DAY, start(day, 7), g.user_id),
      db.prepare(LATEST).bind(g.account_id, LAST, g.user_id),
    ]),
  ]);
  const revOf = new Map(revisions.results.map((r) => [r.game_id, r.rev]));
  const writes = games.flatMap((g, i) => (revOf.has(g.id) ? [db.prepare(WRITE)
    .bind(g.id, revOf.get(g.id), ...values(day, sums[2 * i].results, sums[2 * i + 1].results))] : []));
  if (!writes.length) return 0;
  return (await db.batch(writes)).reduce((n, r) => n + r.meta.changes, 0);
}
