// Ready sums for the ratings (Phase 07, ADR-024): game_ratings keeps one row per linked game with
// the last 7 days, 30 days and 100 battles. WN8 comes from the site's own code and table of
// expected values, so there is no second formula.
//
// Rights are not checked here. Whoever reads a row or asks for a new one must pass only games the
// viewer may see at this moment (consent, friendship, blocks, active profiles).
import { scale, summarize } from '../../docs/js/wn8.js';
import expected from '../../docs/data/expected.json' with { type: 'json' };
import { now } from './auth/common.js';
import { reserve } from './auth/quota.js';
import { SUM_COLS, lastRecords, visibleRecords } from './stats.js';

const DAY = 86400;
const LAST = 100;
// One call computes at most this many games, to stay within the CPU time of a request also when the
// isolate is new and nothing of this is compiled yet.
export const MAX_GAMES = 4;
// Records of 30 days of one busy player, for the reservation of the read budget (ADR-021).
const MOST_RECORDS = 1500;

// What the stored numbers were computed with; rows of another edition are computed again. Raise RULES
// with every change of the battles that count (visibleRecords, lastRecords, the windows) or of the
// formula. fetched_at changes whenever the version or any value of the table does.
const RULES = 3;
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

const STORED = [...SUM_COLS.filter((c) => c !== 'losses'), 'wn8'];
const COLUMNS = ['edition', 'day', 'd7_first', 'd30_first', 'last_ts',
  ...['d7', 'd30', 'b100'].flatMap((w) => STORED.map((c) => `${w}_${c}`))];

// Gives the games of the list that still exist, with the same owner, a row to compute into.
const PLACE = `INSERT INTO game_ratings(account_id, game_id)
  SELECT g.account_id, g.id FROM json_each(?1) j JOIN game_accounts g ON g.id = json_extract(j.value, '$[0]')
    AND g.account_id = json_extract(j.value, '$[1]') AND g.user_id = json_extract(j.value, '$[2]')
  WHERE true ON CONFLICT DO NOTHING`;

// Everything about one game in one row. Most of the CPU time of a refresh was reading the answer, so
// what WN8 needs of each tank comes as one text of whole numbers, and the rest as totals.
const BY_TANK = ['battles', 'wins', 'damage', 'spotted', 'frags', 'def'];
const TOTALS = ['survived', 'xp'];
const text = (columns) => columns.join(" || ',' || ");
const week = (c) => `SUM(CASE WHEN ts >= ?4 THEN ${c} ELSE 0 END) AS week_${c}`;
// One scan for both periods: the sums of 30 days, and those of the last 7 as week_*.
const PERIODS = `SELECT group_concat(${text(['tank_id', ...BY_TANK, ...BY_TANK.map((c) => `week_${c}`)])}) AS month_tanks,
    ${TOTALS.map((c) => `SUM(${c}) AS month_${c}, SUM(week_${c}) AS week_${c}`).join(', ')},
    MIN(first_ts) AS month_first_ts, MIN(week_first_ts) AS week_first_ts
  FROM (SELECT tank_id, ${[...BY_TANK, ...TOTALS].map((c) => `SUM(${c}) AS ${c}, ${week(c)}`).join(', ')},
      MIN(ts) AS first_ts, MIN(CASE WHEN ts >= ?4 THEN ts END) AS week_first_ts
    FROM records WHERE account_id = ?1 AND status = 'final' AND ts >= ?5 AND ts < ?3
      AND ${visibleRecords('records', 6, '?1')} GROUP BY tank_id)`;
// The record on the border of the last battles, if there is one, comes apart with the number of its
// battles that count: a share would lose digits on its way through a text.
const LATEST = `SELECT group_concat(CASE WHEN rest IS NULL THEN ${text(['tank_id', ...BY_TANK])} END) AS last_tanks,
    ${TOTALS.map((c) => `SUM(CASE WHEN rest IS NULL THEN ${c} END) AS last_${c}`).join(', ')}, MAX(last_ts) AS last_ts,
    MAX(CASE WHEN rest IS NOT NULL THEN ${text(['rest', 'tank_id', ...BY_TANK, ...TOTALS])} END) AS border
  FROM (${lastRecords(` AND ${visibleRecords('records', 6, '?1')}`)}
    SELECT tank_id, CASE WHEN k < 1 THEN ?2 - (cum - battles) END AS rest, MAX(ts) AS last_ts,
      ${[...BY_TANK, ...TOTALS].map((c) => `SUM(${c}) AS ${c}`).join(', ')} FROM f GROUP BY tank_id, rest)`;
const GAME = `SELECT (SELECT r.rev FROM game_accounts g JOIN game_ratings r ON r.game_id = g.id
    WHERE g.id = ?7 AND g.account_id = ?1 AND g.user_id = ?6) AS rev, * FROM (${PERIODS}), (${LATEST})`;
// Nothing is written when a battle came or the game was unlinked since the read.
const WRITE = `UPDATE game_ratings SET stale = 0, ${COLUMNS.map((c, i) => `${c} = ?${i + 3}`).join(', ')}
  WHERE game_id = ?1 AND rev = ?2`;

const numbers = (list) => JSON.parse(`[${list ?? ''}]`);
// The three zeros are totals of their own (below): summarize() must not get an undefined value.
const rowOf = (n, at, from) => ({ tank_id: n[at], battles: n[from], wins: n[from + 1], damage: n[from + 2], spotted: n[from + 3], frags: n[from + 4], def: n[from + 5], losses: 0, survived: 0, xp: 0 });

function values(day, g) {
  const month = numbers(g.month_tanks);
  const last = numbers(g.last_tanks);
  const windows = [[], [], []];
  for (let i = 0; i < month.length; i += 13) {
    if (month[i + 7] > 0) windows[0].push(rowOf(month, i, i + 7));
    windows[1].push(rowOf(month, i, i + 1));
  }
  for (let i = 0; i < last.length; i += 7) windows[2].push(rowOf(last, i, i + 1));
  const totals = [[g.week_survived, g.week_xp], [g.month_survived, g.month_xp], [g.last_survived, g.last_xp]];
  if (g.border) {
    const [rest, ...n] = numbers(g.border);
    // A share of the battles can miss the whole number by a hair, and so the least number of battles.
    const part = { ...scale({ ...rowOf(n, 0, 1), survived: n[7], xp: n[8] }, rest / n[1]), battles: rest };
    windows[2].push(part);
    totals[2] = [totals[2][0] + part.survived, totals[2][1] + part.xp];
  }
  return [EDITION, day, g.week_first_ts, g.month_first_ts, g.last_ts,
    ...windows.flatMap((rows, w) => {
      const [survived, xp] = totals[w];
      const sums = { ...summarize(rows, expected.data), survived: survived ?? 0, xp: xp ?? 0 };
      return STORED.map((c) => (Number.isFinite(sums[c]) ? sums[c] : null));
    })];
}

// Computes the rows of up to MAX_GAMES games, { id, account_id, user_id } of game_accounts, and
// returns how many were written. That number does not tell the state of the rest: a battle may have
// left the row stale, a parallel refresh may have made it current, an unlink may have removed it. Read
// the rows again with isCurrent(). Call this only for rows that are not current, and once per request:
// it takes a place in the read budget and throws 429 rate_limited when there is none. The caller then
// still has the numbers of before. When the viewer has used half of the budget of the day, only the
// viewer's own games are computed.
export async function refreshRatings(env, req, games, time = now()) {
  if (games.length > MAX_GAMES) throw new RangeError('too many games');
  if (!games.length) return 0;
  const ids = (list) => list.map((g) => g.account_id);
  const placed = new Set(await reserve(env, req, { games: ids(games), own: ids(games.filter((g) => g.user_id === env.reads?.userId)), most: MOST_RECORDS }));
  games = games.filter((g) => placed.has(g.account_id));
  if (!games.length) return 0;
  const db = env.DB;
  const day = dayOf(time);
  const list = JSON.stringify(games.map((g) => [g.id, g.account_id, g.user_id]));
  // One transaction: the revisions belong to exactly these battles.
  const [, ...read] = await db.batch([db.prepare(PLACE).bind(list),
    ...games.map((g) => db.prepare(GAME).bind(g.account_id, LAST, day + DAY, start(day, 7), start(day, 30), g.user_id, g.id))]);
  const writes = read.flatMap(({ results: [found] }, i) => (found.rev === null ? []
    : [db.prepare(WRITE).bind(games[i].id, found.rev, ...values(day, found))]));
  if (!writes.length) return 0;
  return (await db.batch(writes)).reduce((n, r) => n + r.meta.changes, 0);
}
