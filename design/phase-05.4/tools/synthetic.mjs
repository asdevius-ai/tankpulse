// Deterministic SYNTHETIC battle history. No real player, no real account: ids stay far below
// the range of real accounts and nicknames are invented. WN8 is later computed from these rows
// with the real formula (docs/js/wn8.js) and the real expected values (docs/data/expected.json).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DOCS = fileURLToPath(new URL('../../../docs/', import.meta.url));
export const vehicles = JSON.parse(readFileSync(DOCS + 'data/vehicles.json', 'utf8')).data;
export const expected = JSON.parse(readFileSync(DOCS + 'data/expected.json', 'utf8')).data;

// Tanks that exist in the reference data with expected values.
export const POOL = [4353, 5921, 2657, 5713, 7937, 4433, 2177, 2097, 2433, 6145, 2929, 3681, 2721, 7953, 4737, 19009];

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Records oldest-first, shaped like the `records` table / GET /api/me/battles items.
 * skill ~ 0.8 (weak) .. 1.6 (very strong) multiplies the expected damage.
 */
export function makeRecords({ seed, skill = 1.15, days = 30, now, perDay = [3, 14], tanks = POOL, grouped = 0.04 }) {
  const rnd = rng(seed);
  const out = [];
  for (let d = days - 1; d >= 0; d--) {
    if (rnd() < 0.18) continue; // a day off
    const n = perDay[0] + Math.floor(rnd() * (perDay[1] - perDay[0] + 1));
    const dayStart = now - d * 86400 - 3 * 3600 - Math.floor(rnd() * 3600 * 4);
    let t = dayStart - n * 520;
    for (let i = 0; i < n; i++) {
      t += 330 + Math.floor(rnd() * 420);
      const tank = tanks[Math.floor(rnd() * rnd() * tanks.length)];
      const [eD, eS, eF, eDef, eW] = expected[tank];
      const form = skill * (0.7 + rnd() * 0.75);
      const group = rnd() < grouped ? 2 + Math.floor(rnd() * 2) : 1;
      let wins = 0, damage = 0, spotted = 0, frags = 0, def = 0, survived = 0, xp = 0;
      for (let k = 0; k < group; k++) {
        const win = rnd() < Math.min(0.85, Math.max(0.2, (eW / 100) * (0.55 + 0.45 * form)));
        const dmg = Math.round(eD * form * (0.45 + rnd() * 1.1));
        wins += win ? 1 : 0;
        damage += dmg;
        spotted += rnd() < eS * 0.6 * form ? 1 : 0;
        frags += Math.min(6, Math.round(eF * form * (0.4 + rnd() * 1.4)));
        def += rnd() < eDef * 0.35 ? 1 : 0;
        survived += rnd() < 0.2 + 0.25 * form ? 1 : 0;
        xp += Math.round(380 + dmg * 0.55 + (win ? 260 : 0));
      }
      out.push({ tank_id: tank, ts: Math.min(t, now - 90), battles: group, wins, losses: group - wins, damage, spotted, frags, def, survived, xp });
    }
  }
  return out;
}
