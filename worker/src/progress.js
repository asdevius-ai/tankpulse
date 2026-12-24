// Ready sums per week for the progress of a game (Phase 09, ADR-028). XP, levels and badges are computed
// from them on every reading by docs/js/progress.js, the page's own code; no reward is stored.
//
// The collection of battles knows nothing of this. A row is current while the counters that the poll
// and the matching write together with the battles are those it was computed from.
//
// Rights are not checked here. Whoever asks for a refresh must pass only a game the viewer may see now.
import { RULES, SUMS, weekOf } from '../../docs/js/progress.js';
import { now } from './auth/common.js';
import { reserve } from './auth/quota.js';
import { visibleRecords } from './stats.js';

const DAY = 86400;
// Weeks that ended before this many days are not read again: BattleSync takes battles of the last seven
// days, and a match moves one by a day at most.
const OPEN_DAYS = 9;
// The whole history is read again after so many days, which heals what was changed by hand.
const FULL_DAYS = 30;
// Records of the open weeks of a busy player: too few for a place in the read budget (ADR-021), so that
// an ordinary refresh costs no more writes than its weeks. charge() still counts it, see below.
const OPEN_RECORDS = 400;

// `g` is the game_accounts row.
export const PROGRESS = 'JOIN players pl ON pl.account_id = g.account_id LEFT JOIN game_progress h ON h.game_id = g.id';
// 1 or 0, also without a row. ?time is the number of the parameter with the present time.
export const isFresh = (time) => `COALESCE(h.rules = ${RULES} AND h.full_at > ?${time} - ${FULL_DAYS * DAY}
  AND h.seen_battles = pl.rec_battles AND h.seen_records = pl.rec_records AND h.seen_single = pl.rec_single
  AND h.seen_mod IS pl.mod_last_seen, 0)`;
// `known` tells whether there are older numbers to show, `open` whether a refresh reads only the open weeks.
export const PROGRESS_STATE = (time) => `g.id, g.account_id, g.user_id, ${isFresh(time)} AS fresh,
  COALESCE(h.full_at, 0) > 0 AS known, COALESCE(h.rules = ${RULES} AND h.full_at > ?${time} - ${FULL_DAYS * DAY}, 0) AS open`;

const BEST = ['damage', 'frags', 'spotted', 'xp'];
const TANK = 2 ** 24;
export const WEEK_SUMS = ['week', ...SUMS].map((c) => `w.${c}`).join(', ');
export const WEEK_BEST = BEST.map((c) => `w.best_${c}`).join(', ');

// The best single battles of all weeks, null where there is none.
export function records(rows) {
  return Object.fromEntries(BEST.map((c) => {
    let best = null;
    for (const row of rows) {
      const value = Math.floor((row[`best_${c}`] ?? 0) / TANK);
      if (value > (best?.value ?? 0)) best = { value, tank_id: row[`best_${c}`] % TANK, week: row.week };
    }
    return [c, best];
  }));
}

// ?1 is the id of the link, ?2 the account and ?3 its owner.
const PLACE = `INSERT INTO game_progress(account_id, game_id)
  SELECT account_id, id FROM game_accounts WHERE id = ?1 AND account_id = ?2 AND user_id = ?3 ON CONFLICT DO NOTHING`;
const RESTART = `UPDATE game_progress SET settled = 0, full_at = ?2
  WHERE game_id = ?1 AND (rules <> ${RULES} OR full_at <= ?2 - ${FULL_DAYS * DAY})`;
const settled = '(SELECT settled FROM game_progress WHERE game_id = ?1)';
const CLEAR = `DELETE FROM progress_weeks WHERE game_id = ?1 AND week >= ${settled}`;
// Single battles only of the own epochs: before the link anybody could send them.
const single = `battles = 1 AND epoch_id IN (SELECT e.id FROM game_ownership_epochs e WHERE e.user_id = ?3 AND e.account_id = ?2)`;
// The same weeks as weekOf(). Without a row of game_progress, so after an unlink, nothing is found.
const FILL = `INSERT INTO progress_weeks(game_id, week, ${SUMS.join(', ')}, ${BEST.map((c) => `best_${c}`).join(', ')})
  SELECT ?1, (ts + ${3 * DAY}) / ${7 * DAY} * ${7 * DAY} - ${3 * DAY} AS week, ${SUMS.map((c) => `SUM(${c})`).join(', ')},
    ${BEST.map((c) => `MAX(CASE WHEN ${single} THEN ${c} * ${TANK} + tank_id END)`).join(', ')}
  FROM records WHERE account_id = ?2 AND status = 'final' AND ts >= ${settled} AND ${visibleRecords('records', 3, '?2')}
  GROUP BY week`;
// When only the open weeks were read, the sum must have grown by exactly the battles that the poll
// counted since. Otherwise something older changed, and the row asks for the whole history.
const FINISH = `UPDATE game_progress AS h SET (rules, settled, battles, seen_battles, seen_records, seen_single, seen_mod) = (
    SELECT CASE WHEN h.settled = 0 OR w.battles = h.battles + pl.rec_battles - h.seen_battles THEN ${RULES} ELSE 0 END,
      ?2, w.battles, pl.rec_battles, pl.rec_records, pl.rec_single, pl.mod_last_seen
    FROM (SELECT COALESCE(SUM(battles), 0) AS battles FROM progress_weeks WHERE game_id = ?1) w, players pl
    WHERE pl.account_id = h.account_id)
  WHERE game_id = ?1`;

// Brings the weeks of one game up to date, { id, account_id, user_id, open } as PROGRESS_STATE names them.
// Every run writes the same result, so it does not matter how many run at once. Returns whether there
// was a place in the budget for it: `own` tells whose half of the budget it is (quota.js). Throws 429
// rate_limited when the budget of the day is used up; the caller then still has the numbers of before.
export async function refreshProgress(env, req, game, { own = true, time = now() } = {}) {
  const { id, account_id: account, user_id: owner } = game;
  const place = async (most) => (await reserve(env, req, { games: [account], own: own ? [account] : [], ...most })).includes(account);
  if (!(await place(game.open && { most: OPEN_RECORDS }))) return false;
  if (env.reads) env.reads.writes = true;
  const run = async () => {
    const link = [id, account, owner];
    const result = await env.DB.batch([
      env.DB.prepare(PLACE).bind(...link),
      env.DB.prepare(RESTART).bind(id, time),
      env.DB.prepare(CLEAR).bind(id),
      env.DB.prepare(FILL).bind(...link),
      env.DB.prepare(FINISH).bind(id, weekOf(time - OPEN_DAYS * DAY)),
      env.DB.prepare('SELECT rules FROM game_progress WHERE game_id = ?').bind(id),
    ]);
    return result.at(-1).results[0]?.rules;
  };
  // 0: the open weeks alone did not add up. The second run reads everything, so it needs a place of its
  // own; without one the row stays marked and the next reading asks again.
  if (await run() !== 0) return true;
  if (!(await place())) return false;
  await run();
  return true;
}
