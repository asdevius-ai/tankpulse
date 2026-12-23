// The battle details page after the main/foundation integration (Phase 05.5): WN8 next to
// every name, the platoon mate timeline and the failure modes of both. The page must keep
// working when one player's statistics are unreachable, and a missing value is never drawn
// as a real WN8. All network answers are synthetic route doubles; no real account is used.
import { deflateSync } from 'node:zlib';
import { test, expect } from './fixtures.mjs';

const ME = 1; // the fixture player: tracked, so his WN8 comes from /api/aggregate
const ARENA = '424242';
const WN8_TANK = { tank_id: 1, battles: 100, wins: 55, losses: 45, damage: 150000, spotted: 90, frags: 90, def: 50, survived: 40, xp: 60000 };

const row = (id, name, team, extra = {}) => ({
  vehicle_id: 100 + id, account_id: id, name, team, platoon_id: null, damage: 1000, blocked: 0, frags: 0, spotted: 0, xp: 300,
  survived: true, life_time: 400, tank: { tank_id: 1, short_name: 'T', tier: 5 }, ...extra,
});

function normalized(players) {
  return {
    battle: { team: 1, result: 'win', gui_type_name: 'RANDOM', map: { name: 'm', display: 'Map' }, start_time: 1700000000, duration: 420 },
    me: { damage_dealt: 1000, spotted: 1, frags: 1, dropped_capture_points: 0, survived: true, life_time: 400 },
    tank: { tank_id: 1, short_name: 'T', tier: 5 },
    players,
  };
}
const packed = (n) => deflateSync(Buffer.from(JSON.stringify({ normalized: n })));

// Players of the synthetic battle. 2 is a platoon mate with an accessible record, 3's WG
// statistics fail, 4 hides them, 5 is "linked" (the Worker answers 404 for him) and the last
// one carries hostile strings that must stay inert.
const EVIL_ID = '9" onmouseover="window.__xss=1" x="';
const PLAYERS = [
  row(ME, 'Me', 1, { platoon_id: 7 }),
  row(2, 'Mate', 1, { platoon_id: 7 }),
  row(3, 'WgDown', 2),
  row(4, 'Hidden', 2),
  row(5, 'Linked', 2),
  row(EVIL_ID, '<img src=x onerror="window.__xss=1">', 2, { clan: '<b>c</b>' }),
];

async function arrange(page, { aggregate }) {
  const calls = { aggregate: 0, wg: [] };
  await page.route('**/api/battle?**', (route) => {
    const u = new URL(route.request().url());
    const acc = u.searchParams.get('account_id');
    if (acc === String(ME)) return route.fulfill({ status: 200, body: packed(normalized(PLAYERS)), contentType: 'application/octet-stream' });
    if (acc === '2') return route.fulfill({ status: 404, body: '{"error":"not found"}', contentType: 'application/json' });
    return route.fulfill({ status: 404, body: '{}', contentType: 'application/json' });
  });
  await page.route('**/api/aggregate**', (route) => {
    calls.aggregate++;
    return aggregate(route);
  });
  await page.route('**/disabled-wg/**', (route) => {
    const u = new URL(route.request().url());
    const id = u.searchParams.get('account_id');
    calls.wg.push(id);
    const ok = (data) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', data }) });
    if (id === '3') return route.fulfill({ status: 500, body: 'down' });
    if (id === '4') return ok({ [id]: null }); // hidden statistics
    if (id === '5') return ok({ [id]: [] }); // linked or empty: nothing to count
    return ok({ [id]: [{ tank_id: 1, random: { battles: 100, wins: 55, losses: 45, damage_dealt: 150000, spotted: 90, frags: 90, dropped_capture_points: 50, survived_battles: 40, xp: 60000 } }] });
  });
  return calls;
}

const cell = (page, id) => page.locator(`.bd-pw8[data-acc="${id}"]`).first();
const aggregateOk = (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ players: [{ account_id: ME, battles: 100, tanks: [WN8_TANK] }] }) });

async function open(page, calls) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/#/battle/${ME}/${ARENA}`);
  await expect(page.locator('#bd-t2')).toContainText('WgDown');
  return { errors, calls };
}

test('battle page: every player gets a WN8 cell, missing statistics are a dash, never zero', async ({ page }) => {
  const calls = await arrange(page, { aggregate: aggregateOk });
  const { errors } = await open(page, calls);
  await expect(cell(page, ME).locator('.wn8:not(.none)')).toHaveText(/^[1-9][\d\s\u00a0]*$/);
  await expect(cell(page, 2).locator('.wn8:not(.none)')).toHaveText(/^[1-9][\d\s\u00a0]*$/);
  for (const id of [3, 4, 5]) await expect(cell(page, id).locator('.wn8.none')).toHaveText('—');
  await expect(cell(page, 3).locator('.wn8')).toHaveAttribute('title', 'Не вдалося завантажити WN8');
  await expect(cell(page, 4).locator('.wn8')).toHaveAttribute('title', 'Статистика гравця прихована або порожня');
  for (const id of [3, 4, 5]) await expect(cell(page, id)).not.toContainText(/^0$/);
  await expect(page.locator('.bd-wait')).toHaveCount(0);
  // The statistics of one player failing leaves the rest of the page intact.
  await expect(page.locator('#bd-t1')).toContainText('Mate');
  expect(errors).toEqual([]);
});

test('battle page: /api/aggregate answering 404 marks tracked players as failed and nothing else', async ({ page }) => {
  const calls = await arrange(page, { aggregate: (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":"not found"}' }) });
  const { errors } = await open(page, calls);
  await expect(cell(page, ME).locator('.wn8.none')).toHaveText('—');
  await expect(cell(page, ME).locator('.wn8')).toHaveAttribute('title', 'Не вдалося завантажити WN8');
  await expect(cell(page, 2).locator('.wn8:not(.none)')).toHaveText(/^[1-9][\d\s\u00a0]*$/); // WG path is independent
  await expect(page.locator('#bd-t1')).toContainText('Mate');
  expect(errors).toEqual([]);
});

test('battle page: an aggregate answer without players never leaves a tracked cell loading forever', async ({ page }) => {
  const calls = await arrange(page, { aggregate: (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }) });
  await open(page, calls);
  await expect(cell(page, ME).locator('.wn8.none')).toHaveText('—');
  await expect(cell(page, ME).locator('.wn8')).toHaveAttribute('title', 'Немає записаних боїв');
  await expect(page.locator('.bd-wait')).toHaveCount(0);
});

test('battle page: the platoon mate record being 404 (linked account) does not break the page', async ({ page }) => {
  const calls = await arrange(page, { aggregate: aggregateOk });
  const { errors } = await open(page, calls);
  await expect(page.locator('#bd-map')).toBeVisible();
  await expect(page.locator('#bd-t1')).toContainText('Mate');
  expect(errors).toEqual([]);
});

test('battle page: hostile player data stays inert in names, links and attributes', async ({ page }) => {
  const calls = await arrange(page, { aggregate: aggregateOk });
  const { errors } = await open(page, calls);
  await expect(page.locator('#bd-t2')).toContainText('<img src=x onerror="window.__xss=1">');
  await expect(page.locator('#bd-t2 img[src="x"]')).toHaveCount(0);
  // An id that is not a number is no id: the name stays, without a link and without WN8.
  const links = await page.locator('#bd-t2 a.cell-player').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
  expect(links).toEqual(['#/overall/3', '#/overall/4', '#/overall/5']);
  await expect(page.locator('#bd-t2 [onmouseover]')).toHaveCount(0);
  expect(calls.wg.sort()).toEqual(['2', '3', '4', '5']);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  expect(errors).toEqual([]);
});

test('battle page on a phone width keeps the name column slim and has no console errors', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const calls = await arrange(page, { aggregate: aggregateOk });
  const { errors } = await open(page, calls);
  await expect(cell(page, 2).locator('.wn8:not(.none)')).toHaveText(/^[1-9][\d\s\u00a0]*$/);
  await expect(page.locator('#bd-t1 .bd-pname .ava').first()).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
  expect(errors).toEqual([]);
});
