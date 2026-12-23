// The battle page and its map with a wrong value in every place of the stored details, one at a
// time and all at once. Nothing of it may become markup, run, or leave the page broken: the
// page shows the battle without that value, or a note that the details are damaged.
import { deflateSync } from 'node:zlib';
import { test, expect } from './fixtures.mjs';
import { MARK, paths, sample, VALUES, withValue } from '../tests/battle-sample.mjs';

const DAMAGED = 'Детальні результати цього бою пошкоджені, показати їх не можна.';
const zip = (n) => deflateSync(Buffer.from(typeof n === 'string' ? n : JSON.stringify({ normalized: n, raw: {} })));

/** Answers for the page: battles by arena number, for the player and for his platoon mate alike. */
async function arrange(page, battles) {
  const seen = { wg: [], errors: [] };
  page.on('pageerror', (e) => seen.errors.push(e.message));
  await page.route('**/api/battle?**', (route) => {
    const arena = new URL(route.request().url()).searchParams.get('arena');
    return route.fulfill({ status: 200, body: battles.get(arena), contentType: 'application/octet-stream' });
  });
  await page.route('**/disabled-wg/**', (route) => {
    const id = new URL(route.request().url()).searchParams.get('account_id');
    seen.wg.push(id);
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 'ok', data: { [id]: [] } }) });
  });
  return seen;
}

/** Opens one battle in the running site and tells what came of it. */
const show = (page, arena) => page.evaluate(async (arena) => {
  const app = document.getElementById('app');
  app.innerHTML = '';
  location.hash = `#/battle/1/${arena}`;
  for (let i = 0; i < 300 && !app.querySelector('.bm, .err'); i++) await new Promise((r) => setTimeout(r, 10));
  await new Promise((r) => setTimeout(r, 0)); // the platoon mate's record
  // Everything the map can draw: some moments of the replay.
  const range = app.querySelector('.bm-range');
  for (const t of range ? [0, 10.5, 61, range.max] : []) {
    range.value = t;
    range.dispatchEvent(new Event('input'));
  }
  return {
    done: Boolean(app.querySelector('.bm')),
    note: app.querySelector('.err')?.textContent.trim() ?? null,
    injected: app.querySelectorAll('.__injected, [onerror], img[src="x"], .\\"').length,
    ran: window.__ran ?? null,
  };
}, arena);

async function start(page) {
  await page.goto('/#/');
  await expect(page.locator('#app')).not.toBeEmpty();
}

// The whole list would be thousands of pages: every place gets the markup itself and a share
// of the other values, a different one in every place (the unit test takes all of them).
const all = paths(sample());
const PARTS = 4;
for (let part = 0; part < PARTS; part++) {
  test(`battle page: a wrong value in any one place is harmless (${part + 1}/${PARTS})`, async ({ page }) => {
    const battles = new Map();
    const cases = [];
    all.forEach((path, i) => {
      if (i % PARTS !== part) return;
      for (const value of [MARK, VALUES[1 + (i % (VALUES.length - 1))]]) {
        const arena = String(1000 + cases.length);
        cases.push({ arena, name: `${path.join('.')} = ${JSON.stringify(value).slice(0, 40)}` });
        battles.set(arena, zip(withValue(sample(), path, value)));
      }
    });
    const seen = await arrange(page, battles);
    await start(page);
    const wrong = [];
    for (const c of cases) {
      const r = await show(page, c.arena);
      if (r.injected || r.ran || !(r.done || r.note === DAMAGED)) wrong.push([c.name, r]);
    }
    expect(wrong).toEqual([]);
    expect(seen.errors).toEqual([]);
    expect(seen.wg.filter((id) => !/^\d+$/.test(id))).toEqual([]);
    expect(cases.length).toBeGreaterThan(50);
  });
}

test('battle page: hostile text in every text field at once, with tooltips and the mate’s timeline', async ({ page }) => {
  const n = sample();
  for (const path of paths(n)) {
    const at = path.reduce((o, k) => o[k], n);
    // Class, event kinds and the map's name decide what is drawn at all: keep them.
    if (typeof at === 'string' && !/^(e|type|class|arena_unique_id)$/.test(path.at(-1))) withValue(n, path, MARK);
  }
  const seen = await arrange(page, new Map([['1', zip(n)]]));
  await start(page);
  await page.goto('/#/battle/1/1');
  // An unknown result has a neutral label, and the names are shown as they are.
  await expect(page.locator('.bd-title .res')).toHaveText('—');
  await expect(page.locator('#bd-t1')).toContainText('<img src=x onerror=');
  await expect(page.locator('.bm-who button')).toHaveCount(2);
  await page.locator('.bm-who button').nth(1).click();
  await expect(page.locator('.bm-side-sub')).toContainText('<img src=x');
  for (const vid of [11, 12, 13]) {
    await page.locator('.bm-range').fill('10.5');
    await page.locator(`.bm-dots [data-vid="${vid}"]`).click({ force: true });
    await expect(page.locator('.bm-tip')).toContainText('<img src=x');
  }
  await expect(page.locator('.__injected, [onerror], img[src="x"]')).toHaveCount(0);
  expect(await page.evaluate(() => window.__ran)).toBeUndefined();
  expect(seen.errors).toEqual([]);
});

test('battle page: damaged or huge details give a note', async ({ page }) => {
  const good = zip(sample());
  const battles = new Map(Object.entries({
    1: Buffer.from('not zlib'), 2: good.subarray(0, -9), 3: zip('<html>'), 4: zip('null'), 5: zip({ battle: {} }), 6: Buffer.alloc(0),
    7: zip(JSON.stringify({ normalized: sample() }) + ' '.repeat(150_000_000)),
  }));
  const seen = await arrange(page, battles);
  await start(page);
  for (const arena of battles.keys()) {
    const t = Date.now();
    expect(await show(page, arena), arena).toEqual({ done: false, note: DAMAGED, injected: 0, ran: null });
    expect(Date.now() - t).toBeLessThan(5000);
  }
  expect(seen.errors).toEqual([]);
});

test('history: a battle links to its details only by a number', async ({ page, app }) => {
  app.db.prepare("INSERT INTO players(account_id,nickname,active,added_at) VALUES (1,'P1',1,1) ON CONFLICT DO NOTHING").run();
  const rec = { tank_id: 1, ts: Math.floor(Date.now() / 1000) - 500, battles: 1, wins: 1, losses: 0, damage: 1, spotted: 0, frags: 0, def: 0, survived: 1, xp: 1, source: 'mod', status: 'final' };
  await page.route('**/api/records?**', (route) => route.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ account_id: 1, more: false, records: [{ ...rec, id: 2, arena_unique_id: '424242' }, { ...rec, id: 1, arena_unique_id: MARK }] }) }));
  await page.goto('/#/player/1');
  await expect(page.locator('a.det-link')).toHaveCount(1);
  await expect(page.locator('a.det-link')).toHaveAttribute('href', '#/battle/1/424242');
  await expect(page.locator('.__injected')).toHaveCount(0);
});
