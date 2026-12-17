// Daily reference data for the site (run by GitHub Actions):
//   docs/data/vehicles.json  — tankopedia (encyclopedia/vehicles, EU)
//   docs/data/expected.json  — WN8 expected values from EV_URL
//
// Env: WG_APP_ID (required for vehicles), EV_URL (optional, default XVM daily WG table).
// Kept out of the Cloudflare Worker: parsing ~1000 vehicles + ~1000 EV rows would not fit 10 ms CPU.

import { mkdir, readFile, writeFile } from 'node:fs/promises';

const OUT = new URL('../docs/data/', import.meta.url);
const EV_URL = process.env.EV_URL || 'https://static.modxvm.com/wn8-data-exp/json/wg/wn8exp.json';
const WG = 'https://api.worldoftanks.eu/wot';

async function getJson(url, tries = 3) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url.replace(/application_id=[^&]+/, 'application_id=***')}`);
      return await res.json();
    } catch (e) {
      err = e;
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
  throw err;
}

async function vehicles() {
  const appId = process.env.WG_APP_ID;
  if (!appId) throw new Error('WG_APP_ID is not set');
  const fields = 'tank_id,name,short_name,tier,type,nation,is_premium,is_gift';
  const data = {};
  for (let page = 1; page < 50; page++) {
    const body = await getJson(`${WG}/encyclopedia/vehicles/?application_id=${appId}&fields=${fields}&limit=100&page_no=${page}&language=en`);
    if (body.status !== 'ok') throw new Error(`encyclopedia/vehicles: ${JSON.stringify(body.error)}`);
    for (const v of Object.values(body.data)) {
      if (!v) continue;
      data[v.tank_id] = { n: v.short_name || v.name, fn: v.name, t: v.tier, c: v.type, na: v.nation, p: v.is_premium || v.is_gift ? 1 : 0 };
    }
    if (!body.meta || page >= body.meta.page_total) break;
  }
  return data;
}

// Accepts the XVM / wnefficiency format: { header: {version,...}, data: [{IDNum, expDamage, expSpot, expFrag, expDef, expWinRate}] }
function normalizeEv(body) {
  const rows = Array.isArray(body) ? body : body.data;
  if (!Array.isArray(rows) || rows.length < 100) throw new Error('expected values: unexpected format');
  const data = {};
  for (const r of rows) {
    const id = r.IDNum ?? r.tank_id ?? r.id;
    const v = [r.expDamage, r.expSpot, r.expFrag, r.expDef, r.expWinRate].map(Number);
    if (id == null || v.some((x) => !Number.isFinite(x)) || v[0] <= 0 || v[4] <= 0) continue;
    data[id] = v;
  }
  return data;
}

async function writeIfChanged(name, obj, compareKey = 'data') {
  const file = new URL(name, OUT);
  let old = null;
  try {
    old = JSON.parse(await readFile(file, 'utf8'));
  } catch {}
  if (old && JSON.stringify(old[compareKey]) === JSON.stringify(obj[compareKey]) && old.version === obj.version) {
    console.log(`${name}: unchanged`);
    return;
  }
  await writeFile(file, JSON.stringify(obj) + '\n');
  console.log(`${name}: written (${Object.keys(obj.data).length} entries)`);
}

await mkdir(OUT, { recursive: true });
const now = new Date().toISOString();

const evBody = await getJson(EV_URL);
const ev = normalizeEv(evBody);
await writeIfChanged('expected.json', {
  source: evBody.header?.source || 'custom',
  version: evBody.header?.version || null,
  url: EV_URL,
  fetched_at: now,
  data: ev,
});

const veh = await vehicles();
if (Object.keys(veh).length < 500) throw new Error(`too few vehicles: ${Object.keys(veh).length}`);
await writeIfChanged('vehicles.json', { fetched_at: now, data: veh });
