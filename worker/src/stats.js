// Aggregation SQL shared by the public routes (api.js) and the private /api/me routes. The
// formulas are the ones the site already used; only an optional row filter is added. WN8
// itself is computed in the browser from these per-tank sums.

export const SUM_COLS = ['battles', 'wins', 'losses', 'damage', 'spotted', 'frags', 'def', 'survived', 'xp'];

// Rows of one game that its current owner may read (ADR-015, amended by ADR-024):
//  - rows of any epoch the same user held for this game (own history, back after a re-link),
//  - rows recorded before the first link: those of the API (class B: public WG data) and the
//    BattleSync battles the API confirmed (class C, only final: the own history also asks for
//    pending rows). Read only, and without battle details: visibleBattles() needs an epoch.
// Rows after the first link outside every known epoch (E, F) and every epoch of another user never
// match. The game must be linked to the user right now: the check is part of the same statement,
// so an unlink in between closes the door.
// `a` is the table alias, `u` the number of the user-id parameter. `game` is the account of the
// row; a query that already selects one game passes its parameter instead (`?1`), so SQLite runs
// each subquery once and not for every row. The query must then also filter a.account_id by it.
// Ratings and progress keep sums over this set: a change of it must raise RULES both in ratings.js and
// in docs/js/progress.js.
export const visibleRecords = (a, u, game = `${a}.account_id`) => `(
  EXISTS (SELECT 1 FROM game_accounts g WHERE g.user_id = ?${u} AND g.region = 'eu' AND g.account_id = ${game})
  AND (${a}.epoch_id IN (SELECT e.id FROM game_ownership_epochs e WHERE e.user_id = ?${u} AND e.account_id = ${game})
    OR (${a}.epoch_id IS NULL AND ((${a}.source = 'api' AND ${a}.arena_unique_id IS NULL) OR (${a}.source = 'mod' AND ${a}.status = 'final'))
      AND ${a}.detected_at < (SELECT s.protected_at FROM player_state s WHERE s.account_id = ${game}))))`;

export const visibleBattles = (a, u, game = `${a}.account_id`) => `(
  EXISTS (SELECT 1 FROM game_accounts g WHERE g.user_id = ?${u} AND g.region = 'eu' AND g.account_id = ${game})
  AND ${a}.epoch_id IN (SELECT e.id FROM game_ownership_epochs e WHERE e.user_id = ?${u} AND e.account_id = ${game}))`;

// Last N battles: newest records first; the record that crosses N is taken proportionally: `f` holds
// each record with its share k of 1 or less.
// `scope` is an extra AND-condition on the records table (empty for the public routes).
export const lastRecords = (scope = '') => `
WITH r AS (
  SELECT id, tank_id, ts, ${SUM_COLS.join(',')}
  FROM records WHERE account_id = ?1 AND status = 'final'${scope}
  ORDER BY ts DESC, id DESC LIMIT ?2
), c AS (
  SELECT *, SUM(battles) OVER (ORDER BY ts DESC, id DESC ROWS UNBOUNDED PRECEDING) AS cum FROM r
), f AS (
  SELECT *, CASE WHEN cum <= ?2 THEN 1.0 ELSE (?2 - (cum - battles)) * 1.0 / battles END AS k
  FROM c WHERE cum - battles < ?2
)`;
export const lastNSql = (scope = '') => `${lastRecords(scope)}
SELECT tank_id,
  ${SUM_COLS.map((c) => `SUM(${c} * k) AS ${c}`).join(',\n  ')},
  SUM(CASE WHEN battles = 1 THEN 1 ELSE 0 END) AS single,
  MAX(CASE WHEN k < 1 THEN battles ELSE 0 END) AS boundary,
  MIN(ts) AS first_ts, MAX(ts) AS last_ts
FROM f GROUP BY tank_id`;

export const periodSql = (scope = '') => `
SELECT tank_id,
  ${SUM_COLS.map((c) => `SUM(${c}) AS ${c}`).join(',\n  ')},
  SUM(CASE WHEN battles = 1 THEN 1 ELSE 0 END) AS single,
  0 AS boundary,
  MIN(ts) AS first_ts, MAX(ts) AS last_ts
FROM records WHERE account_id = ?1 AND status = 'final' AND ts >= ?2 AND ts < ?3${scope}
GROUP BY tank_id`;

export function totals(tanks) {
  let battles = 0;
  let single = 0;
  let boundary = 0;
  for (const t of tanks) {
    battles += t.battles;
    single += t.single;
    boundary = Math.max(boundary, t.boundary);
  }
  return { battles: Math.round(battles * 1000) / 1000, single, boundary, tanks };
}
