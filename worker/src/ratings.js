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

// What the stored numbers were computed with; rows of another edition are computed again. Raise RULES
// with every change of the battles that count (visibleRecords, lastNSql, the windows) or of the
// formula. fetched_at changes whenever the version or any value of the table does.
const RULES = 1;
export const EDITION = `${RULES} ${expected.version} ${expected.fetched_at}`;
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

const SUMS = SUM_COLS.filter((c) => c !== 'losses');
const STORED = [...SUMS, 'wn8'];
const COLUMNS = ['edition', 'day', 'd7_first', 'd30_first', 'last_ts',
  ...['d7', 'd30', 'b100'].flatMap((w) => STORED.map((c) => `${w}_${c}`))];

// The games of the list that still exist, with the same owner.
const LISTED = `json_each(?1) j JOIN game_accounts g ON g.id = json_extract(j.value, '$[0]')
  AND g.account_id = json_extract(j.value, '$[1]') AND g.user_id = json_extract(j.value, '$[2]')`;
const PLACE = `INSERT INTO game_ratings(account_id, game_id) SELECT g.account_id, g.id FROM ${LISTED}
  WHERE true ON CONFLICT DO NOTHING`;
const REVISIONS = `SELECT r.game_id, r.rev FROM ${LISTED} JOIN game_ratings r ON r.game_id = g.id`;
// One scan for both periods: the sums of 30 days, and those of the last 7 as week_*. Most of the CPU
// time of a refresh is reading the answer, so the queries return nothing that is not needed.
const PERIODS = `SELECT tank_id, ${SUMS.map((c) => `SUM(${c}) AS ${c}, SUM(CASE WHEN ts >= ?4 THEN ${c} ELSE 0 END) AS week_${c}`).join(', ')},
    MIN(ts) AS first_ts, MIN(CASE WHEN ts >= ?4 THEN ts END) AS week_first_ts
  FROM records WHERE account_id = ?1 AND status = 'final' AND ts >= ?2 AND ts < ?3
    AND ${visibleRecords('records', 5, '?1')} GROUP BY tank_id`;
const LATEST = `SELECT tank_id, ${SUMS.join(', ')}, last_ts FROM (${lastNSql(` AND ${visibleRecords('records', 3, '?1')}`)})`;
// Nothing is written when a battle came or the game was unlinked since the read.
const WRITE = `UPDATE game_ratings SET stale = 0, ${COLUMNS.map((c, i) => `${c} = ?${i + 3}`).join(', ')}
  WHERE game_id = ?1 AND rev = ?2`;

const weekOf = (t) => ({ tank_id: t.tank_id, battles: t.week_battles, wins: t.week_wins, damage: t.week_damage, spotted: t.week_spotted,
  frags: t.week_frags, def: t.week_def, survived: t.week_survived, xp: t.week_xp });
// The smallest (sign 1) or largest (sign -1) time of a column, null without any.
const edge = (rows, column, sign) => rows.reduce((best, t) => (t[column] !== null && (best === null || (t[column] - best) * sign < 0) ? t[column] : best), null);

function values(day, periods, latest) {
  const week = periods.filter((t) => t.week_battles > 0).map(weekOf);
  return [EDITION, day, edge(periods, 'week_first_ts', 1), edge(periods, 'first_ts', 1), edge(latest, 'last_ts', -1),
    ...[week, periods, latest].flatMap((rows) => {
      const sums = summarize(rows, expected.data);
      return STORED.map((c) => (Number.isFinite(sums[c]) ? sums[c] : null));
    })];
}

// Computes the rows of up to MAX_GAMES games, { id, account_id, user_id } of game_accounts, and
// returns how many were written. That number does not tell the state of the rest: a battle may have
// left the row stale, a parallel refresh may have made it current, an unlink may have removed it. Read
// the rows again with isCurrent(). Call this only for rows that are not current, and once per request:
// it takes a place in the read budget and throws 429 rate_limited when there is none. The caller then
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
