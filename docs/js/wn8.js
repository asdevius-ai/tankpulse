// WN8 at sample level + helpers. Shared by the site and unit tests (node --test).
//
// Expected values table format (docs/data/expected.json):
//   { version, source, url, fetched_at, data: { "<tank_id>": [expDamage, expSpot, expFrag, expDef, expWinRate] } }

export function wn8FromRatios({ rDAMAGE, rSPOT, rFRAG, rDEF, rWIN }) {
  const rWINc = Math.max(0, (rWIN - 0.71) / (1 - 0.71));
  const rDAMAGEc = Math.max(0, (rDAMAGE - 0.22) / (1 - 0.22));
  const rFRAGc = Math.max(0, Math.min(rDAMAGEc + 0.2, (rFRAG - 0.12) / (1 - 0.12)));
  const rSPOTc = Math.max(0, Math.min(rDAMAGEc + 0.1, (rSPOT - 0.38) / (1 - 0.38)));
  const rDEFc = Math.max(0, Math.min(rDAMAGEc + 0.1, (rDEF - 0.1) / (1 - 0.1)));
  return 980 * rDAMAGEc + 210 * rDAMAGEc * rFRAGc + 155 * rFRAGc * rSPOTc + 75 * rDEFc * rFRAGc + 145 * Math.min(1.8, rWINc);
}

/**
 * Sum actual and expected×battles over rows, then compute WN8 from ratios.
 * rows: [{ tank_id, battles, wins, damage, spotted, frags, def, ... }] (battles may be fractional)
 * ev:   expected table `data` object (tank_id → [dmg, spot, frag, def, win%])
 * Rows for tanks without expected values are excluded from WN8 and reported in `missing`.
 */
export function summarize(rows, ev) {
  const s = {
    battles: 0, wins: 0, losses: 0, damage: 0, spotted: 0, frags: 0, def: 0, survived: 0, xp: 0,
    wn8: null, wn8Battles: 0, missing: [], missingBattles: 0,
  };
  const a = { battles: 0, wins: 0, damage: 0, spotted: 0, frags: 0, def: 0 };
  const e = { damage: 0, spotted: 0, frags: 0, def: 0, win: 0 };
  for (const r of rows) {
    const b = Number(r.battles) || 0;
    if (b <= 0) continue;
    // Written out: the Worker often runs this before it is compiled, where a loop over the names costs a third more.
    s.battles += Number(r.battles) || 0;
    s.wins += Number(r.wins) || 0;
    s.losses += Number(r.losses) || 0;
    s.damage += Number(r.damage) || 0;
    s.spotted += Number(r.spotted) || 0;
    s.frags += Number(r.frags) || 0;
    s.def += Number(r.def) || 0;
    s.survived += Number(r.survived) || 0;
    s.xp += Number(r.xp) || 0;
    const x = ev && ev[r.tank_id];
    if (!x) {
      s.missing.push(r.tank_id);
      s.missingBattles += b;
      continue;
    }
    a.battles += b;
    a.wins += Number(r.wins) || 0;
    a.damage += Number(r.damage) || 0;
    a.spotted += Number(r.spotted) || 0;
    a.frags += Number(r.frags) || 0;
    a.def += Number(r.def) || 0;
    e.damage += x[0] * b;
    e.spotted += x[1] * b;
    e.frags += x[2] * b;
    e.def += x[3] * b;
    e.win += x[4] * b;
  }
  s.wn8Battles = a.battles;
  if (a.battles > 0) {
    s.wn8 = wn8FromRatios({
      rDAMAGE: a.damage / e.damage,
      rSPOT: a.spotted / e.spotted,
      rFRAG: a.frags / e.frags,
      rDEF: a.def / e.def,
      // winrate% / expWinRate == (100·wins/battles) / (Σ expWin·b / battles)
      rWIN: (100 * a.wins) / e.win,
    });
  }
  return s;
}

/**
 * Take the newest `n` battles from records sorted newest-first.
 * A record crossing the boundary is scaled proportionally.
 * Returns { rows, battles, boundary } where boundary = battles in the split record (0 if exact).
 */
export function lastN(recordsNewestFirst, n) {
  const rows = [];
  let cum = 0;
  let boundary = 0;
  for (const r of recordsNewestFirst) {
    if (cum >= n) break;
    const b = r.battles;
    if (cum + b <= n) {
      rows.push(r);
      cum += b;
    } else {
      const k = (n - cum) / b;
      rows.push(scale(r, k));
      boundary = b;
      cum = n;
    }
  }
  return { rows, battles: cum, boundary };
}

const SCALE_KEYS = ['battles', 'wins', 'losses', 'damage', 'spotted', 'frags', 'def', 'survived', 'xp'];
export function scale(r, k) {
  const o = { ...r };
  for (const key of SCALE_KEYS) o[key] = (Number(r[key]) || 0) * k;
  return o;
}

/**
 * Rolling WN8 over the last `n` battles, evaluated after each record.
 * records: oldest-first. Returns [{ ts, wn8, battles }] (only points with a full or partial window).
 * O(records × window records) in the worst case, which is fine for a few thousand records.
 */
export function rollingWn8(recordsOldestFirst, ev, n) {
  const out = [];
  const win = [];
  let total = 0;
  for (const r of recordsOldestFirst) {
    win.push(r);
    total += r.battles;
    // Drop records that are fully outside the window.
    while (win.length > 1 && total - win[0].battles >= n) total -= win.shift().battles;
    const newestFirst = win.slice().reverse();
    const { rows, battles } = lastN(newestFirst, n);
    const s = summarize(rows, ev);
    out.push({ ts: r.ts, wn8: s.wn8, battles });
  }
  return out;
}

// Original WN8 colour scale by the WN8 authors (WN Efficiency wiki, "Color Scale",
// rev. 26 Aug 2014): http://wiki.wnefficiency.net/pages/Color_Scale
export const WN8_SCALE = [
  { min: -Infinity, color: '#000000', label: 'Дуже погано' },
  { min: 300, color: '#cd3333', label: 'Погано' },
  { min: 600, color: '#d77900', label: 'Нижче середнього' },
  { min: 900, color: '#d7b600', label: 'Середньо' },
  { min: 1250, color: '#6d9521', label: 'Добре' },
  { min: 1600, color: '#4c762e', label: 'Дуже добре' },
  { min: 1900, color: '#4a92b7', label: 'Відмінно' },
  { min: 2350, color: '#83579d', label: 'Унікум' },
  { min: 2900, color: '#5a3175', label: 'Супер-унікум' },
];

export function wn8Band(v) {
  if (v == null || !Number.isFinite(v)) return null;
  let band = WN8_SCALE[0];
  for (const b of WN8_SCALE) if (v >= b.min) band = b;
  return band;
}
