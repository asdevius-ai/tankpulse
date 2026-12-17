// Tank popularity on the EU server (run by GitHub Actions every 6 hours).
// Wargaming has no "popular tanks" endpoint, so we keep a sample of active EU players (taken from random clans,
// at most 20 per clan) and diff their per-tank battle counters between snapshots. Players who haven't played
// for INACTIVE_DAYS are swapped for new active ones on every run (see shiftSnapshots), so the sample stays current.
//
//   data/popular-state.json — { sample: { at, ids }, snaps: [{ at, players, sums }] } (not served)
//   docs/data/popular.json  — { updated, players, hours, total, top: [[tank_id, battles, share]] }
//
// Env: WG_POP_APP_ID (preferred; a key of its own so the battle tracker's request limit is untouched) or WG_APP_ID.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { sumBattles, rollSnapshots, pickBase, topDiff, shiftSnapshots } from './popular-lib.mjs';

const STATE = new URL('../data/popular-state.json', import.meta.url);
const OUT = new URL('../docs/data/popular.json', import.meta.url);
const WG = 'https://api.worldoftanks.eu/wot';
const APP = process.env.WG_POP_APP_ID || process.env.WG_APP_ID;
const SAMPLE = 20000; // active players
const PARALLEL = 4; // concurrent WG requests
const INACTIVE_DAYS = 7; // a player who hasn't played this long is replaced
const now = Math.floor(Date.now() / 1000);

if (!APP) {
  console.log('WG_POP_APP_ID / WG_APP_ID is not set, skipping');
  process.exit(0);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function wg(path, params, tries = 8) {
  const qs = new URLSearchParams({ application_id: APP, ...params });
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(`${WG}${path}?${qs}`, { signal: AbortSignal.timeout(30_000) });
      const b = await res.json();
      if (b.status === 'ok') return b;
      throw new Error(`${path}: ${b.error?.message || res.status}`);
    } catch (e) {
      err = e;
      await sleep((/REQUEST_LIMIT/.test(e.message) ? 3000 : 1500) * (i + 1));
    }
  }
  throw err;
}
const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
/** Run fn over items with at most `n` in flight; results keep the input order. */
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}
const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

/** Find `need` active players (played in the last 3 days) from random clans, skipping `exclude`. */
async function findActive(need, exclude = new Set()) {
  const total = (await wg('/clans/list/', { limit: 1, fields: 'clan_id' })).meta.total;
  const pages = Math.ceil(total / 100);
  const seen = new Set(exclude);
  const active = [];
  for (let round = 0; round < 2000 && active.length < need; round++) {
    const page = 1 + Math.floor(Math.random() * pages);
    const clans = (await wg('/clans/list/', { limit: 100, page_no: page, fields: 'clan_id,members_count' })).data
      .filter((c) => c.members_count >= 5)
      .map((c) => c.clan_id);
    if (!clans.length) continue;
    const info = (await wg('/clans/info/', { clan_id: clans.join(','), fields: 'members.account_id' })).data;
    // At most 20 random members per clan, so a few huge clans don't dominate the sample.
    const members = Object.values(info)
      .flatMap((c) => shuffle((c?.members || []).map((m) => m.account_id)).slice(0, 20))
      .filter((id) => !seen.has(id) && seen.add(id));
    const infos = await pool(chunks(members, 100), PARALLEL, (ids) =>
      wg('/account/info/', { account_id: ids.join(','), fields: 'last_battle_time' }).then((r) => r.data),
    );
    for (const acc of infos)
      for (const [id, a] of Object.entries(acc)) if (a && now - a.last_battle_time < 3 * 86400) active.push(Number(id));
    if (round % 20 === 0) console.log(`active players: ${active.length}/${need} after ${round + 1} clan pages`);
  }
  return shuffle(active).slice(0, need);
}

/** { account_id: [{ tank_id, statistics: { battles } }] } for the given players. */
async function tanksOf(ids) {
  const rows = {};
  const parts = await pool(chunks(ids, 100), PARALLEL, (part) =>
    wg('/account/tanks/', { account_id: part.join(','), fields: 'tank_id,statistics.battles' }).then((r) => r.data),
  );
  for (const d of parts) Object.assign(rows, d);
  return rows;
}

/** { account_id: last_battle_time or null } */
async function lastBattles(ids) {
  const out = {};
  const parts = await pool(chunks(ids, 100), PARALLEL, (part) =>
    wg('/account/info/', { account_id: part.join(','), fields: 'last_battle_time' }).then((r) => r.data),
  );
  for (const d of parts) for (const [id, a] of Object.entries(d)) out[id] = a ? a.last_battle_time : null;
  return out;
}

let state = null;
try {
  state = JSON.parse(await readFile(STATE, 'utf8'));
} catch {}
if (!state?.sample || state.sample.ids.length < SAMPLE * 0.9) {
  console.log('building a new player sample');
  state = { sample: { at: now, ids: await findActive(SAMPLE) }, snaps: [] };
}

const ids = state.sample.ids;
const rows = await tanksOf(ids);
const last = await lastBattles(ids);

// Replace players who stopped playing (or whose account is gone) with new active ones.
const stale = ids.filter((id) => last[id] == null || now - last[id] > INACTIVE_DAYS * 86400 || !Array.isArray(rows[id]));
if (stale.length) {
  const fresh = await findActive(stale.length, new Set(ids));
  const freshRows = await tanksOf(fresh);
  const gone = Object.fromEntries(stale.map((id) => [id, rows[id]]));
  shiftSnapshots(state.snaps, gone, freshRows);
  for (const id of stale) delete rows[id];
  Object.assign(rows, freshRows);
  const drop = new Set(stale);
  state.sample.ids = [...ids.filter((id) => !drop.has(id)), ...fresh];
  console.log(`replaced ${stale.length} inactive players with ${fresh.length} active ones`);
}

const cur = { at: now, ...sumBattles(rows) };
console.log(`snapshot: ${cur.players} players, ${Object.keys(cur.sums).length} tanks`);
const base = pickBase(state.snaps, now);
state.snaps = rollSnapshots(state.snaps, cur);

await mkdir(new URL('../data/', import.meta.url), { recursive: true });
await writeFile(STATE, JSON.stringify(state));

if (!base) {
  console.log('no snapshot old enough yet; popular.json left as is');
} else {
  const { total, top } = topDiff(cur.sums, base.sums);
  const hours = Math.round((now - base.at) / 3600);
  if (total < 500) {
    console.log(`only ${total} battles in ${hours} h, not publishing`);
  } else {
    await writeFile(OUT, JSON.stringify({ updated: new Date(now * 1000).toISOString(), players: cur.players, hours, total, top }));
    console.log(`popular.json: ${total} battles over ${hours} h, top ${top.length}`);
  }
}
