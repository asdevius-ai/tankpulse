// KorbenDallas videos per tank (run by GitHub Actions):
//   docs/data/korben.json — { updated, videos: { tank_id: [{ v, t, d, ch }] } }, newest first, up to 3 per tank.
// v = YouTube video id, t = title, d = publish date (YYYY-MM-DD), ch = chapter timecodes in seconds
// (eq equipment, fm field modification, cr crew perks, ar armour, pc pros & cons) from the video description.
//
// Env: YT_API_KEY (YouTube Data API v3 key; if missing the script exits without changes),
//      WG_APP_ID (tank names in Russian and English), KORBEN_HANDLE (default korbenteam).

import { writeFile } from 'node:fs/promises';
import { buildIndex, matchTitle, parseChapters } from './korben-lib.mjs';

const OUT = new URL('../docs/data/korben.json', import.meta.url);
const YT = 'https://www.googleapis.com/youtube/v3';
const WG = 'https://api.worldoftanks.eu/wot';
const HANDLE = process.env.KORBEN_HANDLE || 'korbenteam';
const PER_TANK = 3;
const MAX_PAGES = 150; // 50 videos per page; 1 quota unit per page (10,000 units/day free)

const hide = (u) => u.replace(/(key|application_id)=[^&]+/g, '$1=***');
async function getJson(url, tries = 3) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(`HTTP ${res.status} ${hide(url)} ${body?.error?.message || ''}`);
      return body;
    } catch (e) {
      err = e;
      await new Promise((r) => setTimeout(r, 2000 * (i + 1)));
    }
  }
  throw err;
}

async function tankNames(appId) {
  const names = [];
  for (const lang of ['ru', 'en']) {
    for (let page = 1; page < 50; page++) {
      const b = await getJson(`${WG}/encyclopedia/vehicles/?application_id=${appId}&fields=tank_id,name,short_name&limit=100&page_no=${page}&language=${lang}`);
      if (b.status !== 'ok') throw new Error(`encyclopedia/vehicles: ${JSON.stringify(b.error)}`);
      for (const v of Object.values(b.data)) if (v) names.push([v.tank_id, v.name], [v.tank_id, v.short_name]);
      if (page >= b.meta.page_total) break;
    }
  }
  return names;
}

async function uploads(key) {
  const ch = await getJson(`${YT}/channels?part=contentDetails&forHandle=${encodeURIComponent(HANDLE)}&key=${key}`);
  const playlist = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!playlist) throw new Error(`YouTube channel @${HANDLE} not found`);
  const videos = [];
  let token = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    const b = await getJson(`${YT}/playlistItems?part=snippet&maxResults=50&playlistId=${playlist}${token ? `&pageToken=${token}` : ''}&key=${key}`);
    for (const it of b.items || []) {
      const s = it.snippet;
      if (!s?.resourceId?.videoId || s.title === 'Private video' || s.title === 'Deleted video') continue;
      videos.push({ v: s.resourceId.videoId, t: s.title, d: (s.publishedAt || '').slice(0, 10), desc: s.description || '' });
    }
    token = b.nextPageToken;
    if (!token) break;
  }
  return videos;
}

async function main() {
  const key = process.env.YT_API_KEY;
  if (!key) {
    console.log('YT_API_KEY is not set — skipping KorbenDallas videos');
    return;
  }
  const appId = process.env.WG_APP_ID;
  if (!appId) throw new Error('WG_APP_ID is not set');
  const [names, videos] = await Promise.all([tankNames(appId), uploads(key)]);
  const idx = buildIndex(names);
  videos.sort((a, b) => b.d.localeCompare(a.d));
  const out = {};
  let matched = 0;
  const unmatched = [];
  for (const vid of videos) {
    const ids = matchTitle(vid.t, idx);
    if (!ids.length) {
      unmatched.push(vid.t);
      continue;
    }
    matched++;
    const entry = { v: vid.v, t: vid.t, d: vid.d };
    const ch = parseChapters(vid.desc);
    if (Object.keys(ch).length) entry.ch = ch;
    for (const id of ids) {
      const list = (out[id] ||= []);
      if (list.length < PER_TANK) list.push(entry);
    }
  }
  if (videos.length < 50 || matched < 20) throw new Error(`suspicious result: ${videos.length} videos, ${matched} matched — not overwriting`);
  await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString().slice(0, 10), channel: HANDLE, videos: out }));
  console.log(`videos: ${videos.length}, matched: ${matched}, tanks: ${Object.keys(out).length}`);
  console.log('unmatched (first 30):\n  ' + unmatched.slice(0, 30).join('\n  '));
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
