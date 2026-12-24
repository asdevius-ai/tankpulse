// Progress of one game account (Phase 09, ADR-028): XP, level and badges as plain functions of the sums
// of its confirmed battles. The Worker and the page both use this file, so there is one set of rules.
//
// Nothing here is ever added to an earlier result. XP is linear in the sums and rounded once, at the
// end, so it does not matter how many records the battles are split into.

// The edition of what is stored per week and of the battles that count: raise it to have every history
// read again. The formula and the steps below need no new edition, they are applied on every reading.
export const RULES = 1;

const DAY = 86400;
export const WEEK = 7 * DAY;
// Weeks start on Monday 00:00 UTC. The first day of the epoch was a Thursday.
export const weekOf = (ts) => Math.floor((ts + 3 * DAY) / WEEK) * WEEK - 3 * DAY;

export const SUMS = ['battles', 'wins', 'damage', 'spotted', 'frags', 'def', 'survived', 'xp'];

// 100 for a battle, 50 more for a win and 1 for every 10 experience of the game.
export const xpOf = (s) => Math.floor((1000 * s.battles + 500 * s.wins + s.xp) / 10);

export const levelStart = (level) => 500 * level * (level - 1);
export function levelOf(xp) {
  const level = Math.max(1, Math.floor((1 + Math.sqrt(1 + xp / 125)) / 2));
  // The root may miss a whole number by a hair.
  if (xp >= levelStart(level + 1)) return level + 1;
  return xp < levelStart(level) ? level - 1 : level;
}

// Every badge follows one sum and has six steps.
export const BADGES = [
  ['battles', [10, 100, 500, 2000, 5000, 15_000]],
  ['wins', [5, 50, 250, 1000, 2500, 7500]],
  ['damage', [10_000, 100_000, 500_000, 2_500_000, 7_500_000, 20_000_000]],
  ['frags', [10, 100, 500, 2000, 5000, 15_000]],
  ['spotted', [10, 100, 500, 2500, 7500, 20_000]],
  ['survived', [5, 30, 150, 600, 1500, 5000]],
  ['def', [50, 500, 2500, 10_000, 25_000, 75_000]],
];

// `rows` are the sums of the weeks, oldest first. `reached` holds for every step the week in which
// the sum passed it.
export function progress(rows) {
  const total = Object.fromEntries(SUMS.map((k) => [k, 0]));
  const badges = BADGES.map(([code]) => ({ code, value: 0, tier: 0, reached: [] }));
  let xp = 0;
  const weeks = rows.map((row) => {
    for (const k of SUMS) total[k] += row[k];
    BADGES.forEach(([code, steps], i) => {
      const { reached } = badges[i];
      while (reached.length < steps.length && total[code] >= steps[reached.length]) reached.push(row.week);
    });
    const before = xp;
    xp = xpOf(total);
    return { week: row.week, battles: row.battles, xp: xp - before };
  });
  for (const b of badges) {
    b.value = total[b.code];
    b.tier = b.reached.length;
  }
  return { xp, level: levelOf(xp), badges, weeks };
}
