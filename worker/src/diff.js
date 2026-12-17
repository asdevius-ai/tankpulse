// Pure logic: turning two cumulative tank snapshots into battle records.
// No Cloudflare APIs here, so it is unit-testable with `node --test`.

export const STAT_KEYS = ['battles', 'wins', 'losses', 'damage', 'spotted', 'frags', 'def', 'survived', 'xp'];

// tanks/stats `random` field → our column name.
const API_MAP = {
  battles: 'battles',
  wins: 'wins',
  losses: 'losses',
  damage: 'damage_dealt',
  spotted: 'spotted',
  frags: 'frags',
  def: 'dropped_capture_points',
  survived: 'survived_battles',
  xp: 'xp',
};

export const TANK_FIELDS = ['tank_id', ...Object.values(API_MAP).map((f) => `random.${f}`)].join(',');

/** tanks/stats entry → flat snapshot row (or null if it has no random section). */
export function apiTankToRow(t) {
  const r = t && t.random;
  if (!r) return null;
  const row = { tank_id: t.tank_id };
  for (const k of STAT_KEYS) row[k] = Number(r[API_MAP[k]] || 0);
  return row;
}

/**
 * Compare stored snapshot rows with fresh tanks/stats data.
 * Returns:
 *  - diffs: per-tank positive differences where battles grew (become records)
 *  - changed: fresh rows that differ from the snapshot (to upsert)
 *  - battles: sum of battle diffs
 */
export function diffTanks(snapshotRows, apiTanks) {
  const prev = new Map(snapshotRows.map((r) => [r.tank_id, r]));
  const diffs = [];
  const changed = [];
  let battles = 0;
  for (const t of apiTanks || []) {
    const cur = apiTankToRow(t);
    if (!cur) continue;
    const old = prev.get(cur.tank_id);
    if (!old) {
      // New tank (first battles on it): everything is new.
      if (cur.battles > 0) {
        diffs.push({ ...cur });
        battles += cur.battles;
      }
      changed.push(cur);
      continue;
    }
    let differs = false;
    for (const k of STAT_KEYS) if (Number(old[k]) !== cur[k]) { differs = true; break; }
    if (!differs) continue;
    changed.push(cur);
    const db = cur.battles - Number(old.battles);
    if (db > 0) {
      const d = { tank_id: cur.tank_id };
      // Guard against odd corrections: never record negative values.
      for (const k of STAT_KEYS) d[k] = Math.max(0, cur[k] - Number(old[k]));
      d.battles = db;
      diffs.push(d);
      battles += db;
    }
  }
  return { diffs, changed, battles };
}

/**
 * Decide what to do for one player this minute.
 *  stored  — committed account counter (players.random_battles)
 *  current — account/info statistics.random.battles now
 *  found   — battles explained by tank diffs right now
 *  pendingSince — when unexplained battles were first seen (or null)
 * Returns { commit: bool, counter, pendingSince, timedOut }.
 *
 * WG updates account/info and tanks/stats from different caches, so the account
 * counter can grow before the per-tank stats do. We record whatever tank diffs
 * exist and advance the counter only by that amount; the remainder waits for the
 * next minute. After `timeout` seconds we give up on the remainder.
 */
export function decide({ stored, current, found, pendingSince, now, timeout = 15 * 60 }) {
  const counter = stored + found;
  const remaining = current - counter;
  // Never move past the account counter: if tanks explain more battles than the
  // account delta (counters diverge, or a late diff after a timeout), sync to
  // `current` so the next battle is still detected on its own.
  if (remaining <= 0) return { commit: found > 0, counter: current, pendingSince: null, timedOut: false };
  const since = pendingSince ?? now;
  if (now - since >= timeout) {
    // Accept the account counter as-is; these battles cannot be attributed to tanks.
    return { commit: true, counter: current, pendingSince: null, timedOut: true, lost: remaining };
  }
  return { commit: found > 0 || pendingSince == null, counter, pendingSince: since, timedOut: false };
}
