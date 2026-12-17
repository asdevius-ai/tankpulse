// Tank popularity on the EU server (run by GitHub Actions every 6 hours).
// Wargaming has no "popular tanks" endpoint, so we keep a fixed sample of active EU players
// (taken from random clans) and diff their per-tank battle counters between snapshots.
//
//   data/popular-state.json — { sample: { at, ids }, snaps: [{ at, players, sums }] } (not served)
//   docs/data/popular.json  — { updated, players, hours, total, top: [[tank_id, battles, share]] }
//
// Env: WG_APP_ID (required).

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { sumBattles, rollSnapshots, pickBase, topDiff } from './popular-lib.mjs';

const STATE = new URL('../data/popular-state.json', import.meta.url);
const OUT = new URL('../docs/data/popular.json', import.meta.url);
const WG = 'https://api.worldoftanks.eu/wot';
const APP = process.env.WG_APP_ID;
const SAMPLE = 3000; // active players
const RESAMPLE_DAYS = 30;
const now = Math.floor(Date.now() / 1000);

if (!APP) {
  console.log('WG_APP_ID is not set, skipping');
  process.exit(0);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function wg(path, params, tries = 4) {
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
      await sleep(1500 * (i + 1));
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
const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

async function buildSample() {
  const total = (await wg('/clans/list/', { limit: 1, fields: 'clan_id' })).meta.total;
  const pages = Math.ceil(total / 100);
  const seen = new Set();
  const active = [];
  for (let round = 0; round < 200 && active.length < SAMPLE; round++) {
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
    for (const ids of chunks(members, 100)) {
      const acc = (await wg('/account/info/', { account_id: ids.join(','), fields: 'last_battle_time' })).data;
      for (const [id, a] of Object.entries(acc)) if (a && now - a.last_battle_time < 3 * 86400) active.push(Number(id));
    }
    console.log(`sample: ${active.length}/${SAMPLE} after ${round + 1} clan pages`);
  }
  return { at: now, ids: shuffle(active).slice(0, SAMPLE) };
}

async function snapshot(ids) {
  const rows = {};
  for (const part of chunks(ids, 100)) {
    Object.assign(rows, (await wg('/account/tanks/', { account_id: part.join(','), fields: 'tank_id,statistics.battles' })).data);
  }
  return { at: now, ...sumBattles(rows) };
}

let state = null;
try {
  state = JSON.parse(await readFile(STATE, 'utf8'));
} catch {}
if (!state?.sample || now - state.sample.at > RESAMPLE_DAYS * 86400) {
  console.log('building a new player sample');
  state = { sample: await buildSample(), snaps: [] };
}

const cur = await snapshot(state.sample.ids);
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
