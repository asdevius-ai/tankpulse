// Builds design/phase-05.4/shared/data.js: one SYNTHETIC dataset for all three concepts, with
// the shapes of GET /api/me/* (project-docs/ME_API.md). WN8 values come from the real formula
// (docs/js/wn8.js) and the real expected values; nothing here is a real player or battle.
//   node design/phase-05.4/tools/gen-data.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { summarize, lastN, rollingWn8, WN8_SCALE } from '../../../docs/js/wn8.js';
import { expected, vehicles, makeRecords, POOL, rng } from './synthetic.mjs';

const OUT = fileURLToPath(new URL('../shared/', import.meta.url));
const NOW = Date.UTC(2026, 11, 21, 18, 30) / 1000;
const DAY = 86400;

// --- icons: the same paths as docs/js/ui.js, extracted so the prototypes stay standalone -----
const ui = readFileSync(fileURLToPath(new URL('../../../docs/js/ui.js', import.meta.url)), 'utf8');
const pStart = ui.indexOf('const P = {');
const pEnd = ui.indexOf('\n};', pStart);
const ICONS = new Function(ui.slice(pStart, pEnd + 3).replace('const P =', 'return') + '')();

const tankMeta = Object.fromEntries(POOL.map((id) => [id, { n: vehicles[id].n, t: vehicles[id].t, c: vehicles[id].c }]));
const ev = expected;

function hex16(s) { return createHash('sha256').update(s).digest('hex').slice(0, 16); }

function build(accountId, nickname, seed, skill, days, perDay, modShare) {
  const recs = makeRecords({ seed, skill, days, now: NOW, perDay });
  const r = rng(seed + 99);
  const sum = (rows) => summarize(rows, ev);
  const newest = recs.slice().reverse();

  // battles list (newest first), the first 150
  const battles = newest.slice(0, 150).map((x, i) => {
    const mod = x.battles === 1 && r() < modShare;
    const s = sum([x]);
    return {
      id: hex16(`${accountId}:${x.ts}:${i}`), tank_id: x.tank_id, ts: x.ts, battles: x.battles, wins: x.wins, losses: x.losses,
      damage: x.damage, spotted: x.spotted, frags: x.frags, def: x.def, survived: x.survived, xp: x.xp,
      source: mod ? 'mod' : 'api', verified: !(mod && i < 2), arena: mod && i >= 2 ? String(3000000000 + Math.floor(r() * 9e8)) : null,
      wn8: s.wn8 == null ? null : Math.round(s.wn8),
    };
  });

  // periods: kpis for the last N days and the N days before, as /api/me/stats?from=&to= would give
  const kpi = (rows) => {
    const s = sum(rows);
    return { battles: s.battles, wins: s.wins, wr: s.battles ? (100 * s.wins) / s.battles : null, dmg: s.battles ? s.damage / s.battles : null,
      frags: s.battles ? s.frags / s.battles : null, spots: s.battles ? s.spotted / s.battles : null,
      surv: s.battles ? (100 * s.survived) / s.battles : null, xp: s.battles ? s.xp / s.battles : null, wn8: s.wn8 == null ? null : Math.round(s.wn8) };
  };
  const inRange = (a, b) => recs.filter((x) => x.ts >= NOW - b * DAY && x.ts < NOW - a * DAY);
  const periods = {};
  for (const d of [7, 30, 90]) periods[d] = { cur: kpi(inRange(0, d)), prev: kpi(inRange(d, 2 * d)) };
  periods.all = { cur: kpi(recs), prev: null };

  // recent: last 100 battles (as /api/me/stats?n=100), then the rolling series
  const recentRows = lastN(newest, 100).rows;
  const recent = kpi(recentRows);
  const roll = new Map();
  for (const q of rollingWn8(recs, ev, 100)) roll.set(q.ts, q.wn8);
  const rolling = [...roll].map(([ts, wn8]) => ({ ts, wn8: wn8 == null ? null : Math.round(wn8) }));

  // daily
  const byDay = new Map();
  for (const x of recs) {
    const k = Math.floor((x.ts - 0) / DAY);
    (byDay.get(k) || byDay.set(k, []).get(k)).push(x);
  }
  const daily = [...byDay].map(([k, rows]) => ({ day: k * DAY, ...kpi(rows) }));

  // tanks aggregate (as the `tanks` array of /api/me/stats)
  const tanks = new Map();
  for (const x of recs) {
    const t = tanks.get(x.tank_id) || { tank_id: x.tank_id, battles: 0, wins: 0, damage: 0, spotted: 0, frags: 0, def: 0, survived: 0, xp: 0, losses: 0, first_ts: x.ts, last_ts: x.ts };
    for (const k of ['battles', 'wins', 'losses', 'damage', 'spotted', 'frags', 'def', 'survived', 'xp']) t[k] += x[k];
    t.last_ts = Math.max(t.last_ts, x.ts); t.first_ts = Math.min(t.first_ts, x.ts);
    tanks.set(x.tank_id, t);
  }
  const tankRows = [...tanks.values()].map((t) => ({ ...t, wn8: Math.round(sum([t]).wn8) })).sort((a, b) => b.battles - a.battles);

  // WG lifetime (the site already reads these from the WG API in the browser, see #/overall)
  const k = Math.round(10 + skill * 8);
  const life = kpi(recs.map((x) => ({ ...x, battles: x.battles * k, wins: x.wins * k, losses: x.losses * k, damage: x.damage * k, spotted: x.spotted * k, frags: x.frags * k, def: x.def * k, survived: x.survived * k, xp: x.xp * k })));

  return { account_id: accountId, nickname, battles, periods, recent, rolling, daily, tanks: tankRows, lifetime: life,
    recorded: { battles: recs.reduce((a, x) => a + x.battles, 0), records: recs.length, first_ts: recs[0].ts, last_ts: recs.at(-1).ts } };
}

const g1 = build(900001, 'Synth_Alpha', 11, 1.02, 90, [4, 14], 0.45);
const g2 = build(900002, 'Synth_Bravo', 22, 0.82, 60, [2, 9], 0.0);

const data = {
  now: NOW,
  tankMeta,
  wn8Scale: WN8_SCALE.map((b) => ({ min: Number.isFinite(b.min) ? b.min : -1, color: b.color, label: b.label })),
  profile: {
    display_name: 'Командир Синт', name: 'Командир Синт', initials: 'КС',
    bio: 'Синтетичний профіль для макета. Люблю середні танки та ранкові бої.',
    avatar: { kind: 'builtin', id: 4 }, created_at: NOW - 80 * DAY, updated_at: NOW - 3 * DAY,
  },
  games: [
    { account_id: 900001, region: 'eu', slot: 1, is_primary: true, nickname: 'Synth_Alpha', wg_login: true, tracking: 'collecting', paused_at: null, pause_reason: null,
      baseline_at: NOW - 90 * DAY, last_battle_time: g1.battles[0].ts, keys_active: 1,
      tokens: [{ id: 'k1', created_at: NOW - 40 * DAY, last_used_at: NOW - 14 * 60 }] },
    { account_id: 900002, region: 'eu', slot: 2, is_primary: false, nickname: 'Synth_Bravo', wg_login: false, tracking: 'collecting', paused_at: null, pause_reason: null,
      baseline_at: NOW - 60 * DAY, last_battle_time: g2.battles[0].ts, keys_active: 0, tokens: [] },
  ],
  stats: { 900001: g1, 900002: g2 },
  privacy: [
    { category: 'profile', level: 'private' }, { category: 'games', level: 'private' }, { category: 'stats', level: 'private' },
    { category: 'battles', level: 'private' }, { category: 'battle_details', level: 'private' }, { category: 'friends', level: 'private' },
    { category: 'achievements', level: 'private' }, { category: 'leaderboard', level: 'private' },
  ],
  identities: [
    { id: 'i1', provider: 'google', label: 'synth.commander@example.test' },
    { id: 'i2', provider: 'wg', label: 'Synth_Alpha · EU' },
    { id: 'i3', provider: 'email', label: 'synth.commander@example.test' },
  ],
  sessions: [
    { family: 's1', current: true, issued_at: NOW - 22 * 60, last_seen_at: NOW - 40 },
    { family: 's2', current: false, issued_at: NOW - 3 * DAY, last_seen_at: NOW - 5 * 3600 },
    { family: 's3', current: false, issued_at: NOW - 9 * DAY, last_seen_at: NOW - 2 * DAY },
  ],
};
writeFileSync(OUT + 'data.js', `// SYNTHETIC DATA, generated by tools/gen-data.mjs. No real player, account or battle.\nwindow.SYN = ${JSON.stringify(data)};\nwindow.ICONS = ${JSON.stringify(ICONS)};\n`);
console.log('data.js', (JSON.stringify(data).length / 1024).toFixed(0), 'KB', g1.recorded, g2.recorded, g1.recent, g1.periods[30].cur);
