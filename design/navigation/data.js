// Synthetic people, games and battles of the prototype. Every number on the screens is counted from these
// battles with the formula of the site, so the screens agree with each other.
import { summarize } from '../../docs/js/wn8.js';
import { pct, per } from '../../docs/js/ui.js';
import tanks from './tanks.json';

export const { veh, ev } = tanks;
// The evening of the prototype: always the same, so there are always battles of today.
export const NOW = new Date(2026, 11, 26, 21, 40).getTime() / 1000;
export const TODAY = new Date(2026, 11, 26).getTime() / 1000;
const DAY = 86400;

const id = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const person = (n, name, relation = 'friend') => ({
  public_id: id(n), display_name: name, name, relation, avatar: { kind: 'initials', id: 0 },
  initials: name.split(/[\s_]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase(),
});
export const ME = { name: 'Тарас Коваль', long: 'Олександра-Вікторія Старокостян', bio: 'Граю вечорами на середніх танках', created: TODAY - 97 * DAY };
export const GAMES = [
  { account_id: 700001, nickname: 'TarasTank', is_primary: true, skill: 1.06, seed: 7 },
  { account_id: 700002, nickname: 'Koval_Arta', is_primary: false, skill: 0.72, seed: 23 },
];
export const FRIENDS = [
  [person(11, 'Софія Варта'), 1.22, 41], [person(12, 'Остап Криця'), 0.98, 42], [person(13, 'Північний Вітер'), 0.9, 43],
  [person(14, 'Рудий_Борсук'), 0.74, 44], [person(15, 'Леся Мороз'), 0.55, 45],
].map(([who, skill, seed], i) => ({ person: who, skill, seed, since: TODAY - (12 + i * 17) * DAY }));
export const INCOMING = [
  { person: person(21, 'Марта Гай', 'incoming'), requested_at: NOW - 3 * 3600, unread: true },
  { person: person(22, 'Зимовий Кіт', 'incoming'), requested_at: NOW - 2 * DAY, unread: false },
];
export const BLOCKED = [{ person: person(31, 'Степовий Лис', 'blocked'), since: TODAY - 30 * DAY }];
// Players of the open table: watched by the site, without a profile of their own.
export const WATCHED = [['Zbroiar_UA', 500101, 1.15, 61], ['Panzer_Mykola', 500102, 0.93, 62], ['ArtaNeLyubyt', 500103, 0.68, 63]]
  .map(([nickname, account_id, skill, seed]) => ({ nickname, account_id, skill, seed }));
// What the Wargaming server would answer to a search.
export const EU = [...WATCHED, ...GAMES,
  ...['Leo_Lviv', 'Leopold_88', 'leo_the_tank', 'Maus_Driver', 'MausHunter_UA', 'Obiekt_Kyiv', 'Taras_1991', 'TarasBulba_', 'T62_forever', 'IS7_Dnipro', 'Zbroia_2026']
    .map((nickname, i) => ({ nickname, account_id: 510000 + i, skill: 0.6 + (i % 6) * 0.13, seed: 80 + i }))];

function random(seed) {
  let a = seed * 7919;
  return () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; };
}
const MINE = [14609, 13825, 2721, 5265, 3681, 7169, 2433, 2417, 529, 2561];
const cache = new Map();
// Ninety days of battles, the newest first.
export function battles({ seed, skill }) {
  if (cache.has(seed)) return cache.get(seed);
  const next = random(seed);
  const list = [];
  for (let day = 0; day < 90; day++) {
    const n = day === 0 ? 9 : Math.floor(next() * 9);
    for (let i = 0; i < n; i++) {
      const tank_id = MINE[Math.floor(next() ** 1.6 * MINE.length)];
      const x = ev[tank_id];
      const luck = 0.35 + next() * 1.3;
      const win = next() < 0.485 + (skill - 0.8) * 0.12;
      const mod = seed === 7 && next() < 0.7;
      list.push({
        ts: TODAY - day * DAY + 18 * 3600 + 3000 * 4 - i * 1380 - Math.floor(next() * 300), tank_id, battles: 1, wins: win ? 1 : 0, losses: win ? 0 : 1,
        damage: Math.round(x[0] * skill * luck), frags: Math.min(9, Math.round(x[2] * skill * (next() * 2.1))), spotted: Math.round(x[1] * skill * (next() * 2)),
        def: 0, survived: next() < 0.34 ? 1 : 0, xp: Math.round((420 + 560 * luck * skill) * (win ? 1.5 : 1)), source: mod ? 'mod' : 'api', verified: true, arena: mod ? `a${day}-${i}` : null,
      });
    }
  }
  cache.set(seed, list);
  return list;
}
export const since = (game, from) => battles(game).filter((b) => b.ts >= from);
export const lastDays = (game, days) => since(game, TODAY - (days - 1) * DAY);
export function numbers(rows) {
  const s = summarize(rows, ev);
  return { battles: s.battles, wn8: s.wn8, winrate: pct(s.wins, s.battles), damage: per(s.damage, s.battles), frags: per(s.frags, s.battles), survived: pct(s.survived, s.battles) };
}
export const byTank = (rows) => [...Map.groupBy(rows, (b) => b.tank_id)].map(([tank_id, list]) => ({ tank_id, rows: list, ...numbers(list) })).sort((a, b) => b.battles - a.battles);
export function daily(rows) {
  return [...Map.groupBy(rows, (b) => new Date(b.ts * 1000).setHours(12, 0, 0, 0))].sort((a, b) => a[0] - b[0])
    .map(([t, list]) => { const n = numbers(list); return { t, wn8: n.wn8, battles: n.battles, wr: n.winrate, dmg: n.damage }; });
}
