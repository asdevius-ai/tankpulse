// Cron step: computes the sums of a few members of the rating of all players (Phase 07.3), so that
// the numbers of people nobody looks at do not wait for a visitor. Off unless RATING_CRON is
// 'enabled'. The rating is right without it, only later: reading refreshes as well.
import { MEMBERS, READY_SUMS, isMember } from './access.js';
import { metered } from './auth/quota.js';
import { EDITION, MAX_GAMES, dayOf, isCurrent, refreshRatings } from './ratings.js';

// A cron run has no viewer whose budget of rows it could use, so the step has its own for a day: a
// tenth of what the free plan gives the whole site. It is kept in `meta`.
export const ROWS_A_DAY = 500_000;
// Taken before the work and corrected after it. A run that is stopped half-way keeps it, so a step
// that never ends well stops by itself for the day.
const PLACE = 40_000;
const REST = 600; // seconds without a search after one that found nothing
const SUBREQUESTS = 5;

const TAKE = `INSERT INTO meta(key, value) VALUES ('rating_cron', json_object('day', ?1, 'rows', ?2, 'next', 0))
  ON CONFLICT(key) DO UPDATE SET value = CASE WHEN json_extract(value, '$.day') = ?1
    THEN json_set(value, '$.rows', json_extract(value, '$.rows') + ?2) ELSE excluded.value END
  WHERE json_extract(value, '$.day') <> ?1 OR (json_extract(value, '$.rows') < ${ROWS_A_DAY} AND json_extract(value, '$.next') <= ?3)`;
const SETTLE = `UPDATE meta SET value = json_set(value, '$.rows', json_extract(value, '$.rows') + ?2, '$.next', ?3)
  WHERE key = 'rating_cron' AND json_extract(value, '$.day') = ?1`;
const LONGEST_AGO = `SELECT g.id, g.account_id, u.id AS user_id FROM ${MEMBERS} ${READY_SUMS}
  WHERE ${isMember} AND NOT ${isCurrent('r', 1, 2)} ORDER BY r.day, r.last_ts LIMIT ${MAX_GAMES}`;

// `spend` counts subrequests and throws when the run of the poll has too few left. Never throws, and
// says nothing about members: the log and the summary of the poll are not the place.
export async function refreshMembers(env, now, spend) {
  if (env.USER_CORE !== 'enabled' || env.RATING_CRON !== 'enabled') return;
  try {
    spend(SUBREQUESTS);
    const day = dayOf(now);
    const { DB, reads } = metered({ DB: env.DB });
    if (!(await DB.prepare(TAKE).bind(day, PLACE, now).run()).meta.changes) return;
    const { results: games } = await DB.prepare(LONGEST_AGO).bind(day, EDITION).all();
    await refreshRatings({ DB }, null, games, now);
    await DB.prepare(SETTLE).bind(day, reads.rows - PLACE, games.length ? 0 : now + REST).run();
  } catch (e) {
    console.error('rating step failed', e && e.name);
  }
}
