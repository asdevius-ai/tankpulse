// Pure helpers for scripts/update-popular.mjs (unit-tested in tests/popular.test.mjs).

const DAY = 86400;

/** Sum battles per tank over a sample: rows = { account_id: [{ tank_id, statistics: { battles } }] }. */
export function sumBattles(rows) {
  const sums = {};
  let players = 0;
  for (const tanks of Object.values(rows || {})) {
    if (!Array.isArray(tanks)) continue;
    players++;
    for (const t of tanks) sums[t.tank_id] = (sums[t.tank_id] || 0) + (t.statistics?.battles || 0);
  }
  return { sums, players };
}

/**
 * Keep at most one snapshot per ~day for `keepDays`; add `cur` if the newest stored one is older than 20 h.
 * Returns the new list, oldest first.
 */
export function rollSnapshots(list, cur, keepDays = 8) {
  const out = (list || []).filter((s) => cur.at - s.at <= keepDays * DAY);
  if (!out.length || cur.at - out[out.length - 1].at >= 20 * 3600) out.push(cur);
  return out;
}

/** Pick the base snapshot: the oldest one within `windowDays`, but at least `minHours` old. */
export function pickBase(list, now, windowDays = 7, minHours = 3) {
  return (list || []).find((s) => now - s.at <= windowDays * DAY + 3600 && now - s.at >= minHours * 3600) || null;
}

/** Battles per tank between two snapshots, top `n` by battles: [[tank_id, battles, share]]. */
export function topDiff(cur, base, n = 40) {
  const d = [];
  let total = 0;
  for (const [id, b] of Object.entries(cur)) {
    const x = b - (base[id] || 0);
    if (x > 0) {
      d.push([Number(id), x]);
      total += x;
    }
  }
  d.sort((a, b) => b[1] - a[1]);
  return { total, top: d.slice(0, n).map(([id, x]) => [id, x, total ? Math.round((x / total) * 10000) / 10000 : 0]) };
}

/**
 * Swap players in the sample without breaking the diffs: take the removed players' current counters out of
 * every stored snapshot and put the new players' current counters in. A removed player's battles inside the
 * window still count (base loses his current value, which includes them); a new player counts from now on.
 */
export function shiftSnapshots(snaps, removedRows, addedRows) {
  const minus = sumBattles(removedRows).sums;
  const plus = sumBattles(addedRows).sums;
  for (const s of snaps || []) {
    for (const [id, b] of Object.entries(minus)) s.sums[id] = (s.sums[id] || 0) - b;
    for (const [id, b] of Object.entries(plus)) s.sums[id] = (s.sums[id] || 0) + b;
  }
  return snaps;
}
