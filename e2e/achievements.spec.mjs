// Phase 09.2: the owner's «Нагороди» and the card «Прогрес» of «Огляд». The numbers come from the records
// seeded here; the literal ones are worked out by hand from the rules of the plan.
import { test, expect } from './fixtures.mjs';
import { apiGet, fits, inReach, readAll, recordMotion, routeOnce, setHidden, settle, still, widerText } from './support/helpers.mjs';
import { BADGES, WEEK, levelOf, levelStart, progress, weekOf, xpOf } from '../docs/js/progress.js';

const API = '**/api/me/achievements?*';
const WIDTHS = [[1440, 900], [390, 844], [320, 700]];

// A record of `weeks` weeks ago, never in the future. A single battle of an own epoch can be a best one.
function play(app, account, { weeks = 0, battles = 1, wins = 0, damage = 0, frags = 0, spotted = 0, survived = 0, def = 0, xp = 0, tank = 1, own = true, at = 0 } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const ts = at || (weeks ? weekOf(now) - weeks * WEEK + 3600 : Math.max(weekOf(now) + 1, now - 600));
  const epoch = own ? app.db.prepare('SELECT id FROM game_ownership_epochs WHERE account_id = ? ORDER BY rowid DESC').get(account)?.id : null;
  app.db.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,epoch_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'api',?)`)
    .run(account, tank, ts, battles, wins, battles - wins, damage, spotted, frags, def, survived, xp, ts + 30, epoch ?? null);
  app.db.prepare('UPDATE players SET rec_battles = rec_battles + ?2, rec_records = rec_records + 1, rec_single = rec_single + ?3 WHERE account_id = ?1')
    .run(account, battles, battles === 1 ? 1 : 0);
}

// XP 300 three weeks ago, 3 800 in all: level 3, all seven badges at step I.
function typical(app, account) {
  play(app, account, { weeks: 3, wins: 1, damage: 3000, frags: 4, spotted: 5, survived: 1, def: 20, xp: 1500 });
  play(app, account, { battles: 20, wins: 10, damage: 20000, frags: 8, spotted: 9, survived: 5, def: 40, xp: 10000 });
}

async function visit(open, seed, options, hash, { calm = true } = {}) {
  const { context, page } = await open(await seed(options));
  if (calm) await page.emulateMedia({ reducedMotion: 'reduce' });
  if (hash) await page.goto(hash);
  return { context, page };
}
const section = (page) => page.locator('.me-content');
const card = (page) => page.locator('[data-progress]');
const badge = (page, code) => page.locator(`[data-badge="${code}"]`);
const nav = (page) => page.getByRole('navigation', { name: 'Розділи профілю' });
const pill = (page, name) => page.getByRole('navigation', { name: 'Статистика акаунта' }).getByRole('link', { name });

test('the screen shows the level, badges, best battles, weeks and latest rewards of the records', async ({ app, seed, open }) => {
  const { page } = await visit(open, seed, { google: 'g-ach', games: [801] });
  typical(app, 801);
  await page.goto('/#/me/achievements/801');
  const level = page.locator('[data-level]');
  await expect(level.locator('.ring .center')).toHaveText(/^\s*3\s*рівень\s*$/);
  await expect(level).toContainText('Усього 3 800 XP');
  await expect(level).toContainText('до рівня 4 ще 2 200 XP');
  await expect(level).toContainText('XP: 100 за бій, ще 50 за перемогу і 1 за кожні 10 досвіду гри');
  await expect(page.locator('.count', { hasText: 'із' })).toHaveText('7 із 42');
  for (const [code, name, text] of [
    ['battles', 'Бойовий шлях I', '21 із 100 боїв'], ['wins', 'Переможець I', '11 із 50 перемог'],
    ['damage', 'Важкий калібр I', '23 000 із 100 000 шкоди'], ['frags', 'Мисливець I', '12 із 100 фрагів'],
    ['spotted', 'Розвідник I', '14 із 100 засвічених танків'], ['survived', 'Живучість I', '6 із 30 боїв, у яких вижили'],
    ['def', 'Захисник бази I', '60 із 500 очок захисту'],
  ]) {
    await expect(badge(page, code).locator('b')).toContainText(name);
    await expect(badge(page, code).locator('b')).toContainText('Нове');
    await expect(badge(page, code)).toContainText(text);
  }
  // Only the single battle of an own epoch can be a best one, not the record of twenty.
  for (const [key, value] of [['damage', '3 000'], ['frags', '4'], ['spotted', '5'], ['xp', '1 500']]) {
    await expect(page.locator(`[data-record="${key}"] .v`)).toHaveText(value);
    await expect(page.locator(`[data-record="${key}"] .d`)).toContainText('тиждень');
  }
  await expect(page.locator('.me-daily > i')).toHaveCount(26);
  await expect(page.locator('[data-weeks-note]')).toContainText('За 26 тижнів 3 800 XP. Найбільше за тиждень: 3 500 XP');
  await expect(page.locator('.me-daily')).toHaveAttribute('aria-label', /300\sXP/);
  await expect(page.locator('[data-latest-rewards] li b')).toHaveText([/Рівень 3/, /Захисник бази I/, /Живучість I/, /Розвідник I/, /Мисливець I/]);
  await expect(section(page)).not.toContainText('попередні числа');
  await expect(section(page)).not.toContainText('Досягнен');
  await expect(nav(page).getByRole('link')).toHaveCount(8);
  await expect(nav(page).locator('[aria-current="page"]')).toHaveText('Огляд');
});

test('a level of a later week stands above older badges, older ones carry no «Нове»', async ({ app, seed, open }) => {
  const { page } = await visit(open, seed, { google: 'g-ach-lv', games: [802] });
  play(app, 802, { weeks: 5, battles: 10, wins: 5, damage: 10000, frags: 10, spotted: 10, survived: 5, def: 50 });
  play(app, 802, { xp: 20000 });
  await page.goto('/#/me/achievements/802');
  const rows = page.locator('[data-latest-rewards] li');
  await expect(rows.locator('b')).toHaveText([/Рівень 3/, /Рівень 2/, /Захисник бази I/, /Живучість I/, /Розвідник I/]);
  await expect(rows.first()).toContainText('Нове');
  await expect(rows.nth(1)).not.toContainText('Нове');
  await expect(badge(page, 'wins')).not.toContainText('Нове');
});

test('a new person, an account without battles and one without recent weeks', async ({ app, seed, open }) => {
  const fresh = await visit(open, seed, { google: 'g-ach-new', games: [803] });
  play(app, 803, { wins: 1, damage: 2140, xp: 1020 });
  play(app, 803, { wins: 1, damage: 1000, xp: 1000 });
  play(app, 803, { damage: 980, xp: 290 });
  await fresh.page.goto('/#/me/achievements/803');
  await expect(fresh.page.locator('[data-level]')).toContainText('Усього 631 XP');
  await expect(fresh.page.locator('[data-level]')).toContainText('до рівня 2 ще 369 XP');
  await expect(fresh.page.locator('.count', { hasText: 'із' })).toHaveText('0 із 42');
  await expect(badge(fresh.page, 'battles')).toContainText('3 із 10 боїв');
  await expect(fresh.page.locator('[data-latest-rewards]')).toContainText('Поки нічого');

  const empty = await visit(open, seed, { google: 'g-ach-none', games: [804] }, '/#/me/achievements/804');
  await expect(empty.page.getByText('Нагород ще немає')).toBeVisible();
  await expect(empty.page.getByRole('link', { name: 'Керувати акаунтами' })).toHaveAttribute('href', '#/me/games/804');
  await empty.page.goto('/#/me/overview/804');
  await expect(card(empty.page)).toContainText('Рівень 1');
  await expect(card(empty.page)).toContainText('до рівня 2 ще 1 000 XP');

  const old = await visit(open, seed, { google: 'g-ach-old', games: [805] });
  play(app, 805, { weeks: 40, battles: 50, wins: 25, xp: 30000 });
  await old.page.goto('/#/me/achievements/805');
  await expect(old.page.locator('[data-weeks-note]')).toHaveText('За 26 тижнів боїв не було.');
  await expect(old.page.locator('.tag.gold')).toHaveCount(0);
});

test('very big numbers fit and match the rules', async ({ app, seed, open }) => {
  const { page } = await visit(open, seed, { google: 'g-ach-big', games: [806] });
  const sums = { battles: 115920, wins: 59872, damage: 192837353, frags: 107782, spotted: 133222, survived: 34718, def: 105651, xp: 98000000 };
  play(app, 806, { ...sums, weeks: 2 });
  await page.goto('/#/me/achievements/806');
  const xp = xpOf(sums), level = levelOf(xp);
  const n = (v) => new Intl.NumberFormat('uk-UA').format(v).replace(/\s/g, ' ');
  await expect(page.locator('[data-level]')).toContainText(`Усього ${n(xp)} XP`);
  await expect(page.locator('[data-level]')).toContainText(`до рівня ${n(level + 1)} ще ${n(levelStart(level + 1) - xp)} XP`);
  await expect(page.locator('.count', { hasText: 'із' })).toHaveText('42 із 42');
  await expect(badge(page, 'damage')).toContainText(`Усі ступені отримано · шкоди: ${n(sums.damage)}`);
  for (const [width, height] of WIDTHS) {
    await page.setViewportSize({ width, height });
    expect(await fits(page), `width ${width}`).toBe(true);
  }
});

test('no WG account: the usual panel, and nothing about progress is read', async ({ seed, open }) => {
  const { page } = await visit(open, seed, { google: 'g-ach-nogame' });
  const asked = [];
  page.on('request', (request) => { if (request.url().includes('/api/me/achievements')) asked.push(request.url()); });
  await page.goto('/#/me/achievements');
  await expect(page.getByText('Прив’яжіть WG-акаунт')).toBeVisible();
  await page.goto('/#/me/overview');
  await expect(page.locator('.me-view')).toHaveAttribute('data-section', 'overview');
  await expect(page.getByText('Прив’яжіть WG-акаунт')).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  expect(asked).toEqual([]);
});

test('loading, a failed reading, the retry and a used up budget', async ({ app, seed, open }) => {
  const { page } = await visit(open, seed, { google: 'g-ach-err', games: [807] });
  typical(app, 807);
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await routeOnce(page, API, async (route) => { await held; return route.fulfill({ status: 503, json: { error: 'unavailable' } }); });
  await page.goto('/#/me/achievements/807');
  await expect(page.locator('.me-loading')).toBeVisible();
  release();
  await expect(page.getByRole('alert')).toHaveText('Не вдалося завантажити нагороди. Спробуйте ще раз.');
  // A second failure leaves the focus on the new button, a success on the first card.
  await routeOnce(page, API, (route) => route.fulfill({ status: 429, json: { error: 'rate_limited' } }));
  const retry = page.getByRole('button', { name: 'Спробувати ще раз' });
  await retry.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Забагато запитів.');
  await expect(retry).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-level]')).toContainText('Усього 3 800 XP');
  await expect(page.locator('[data-level]')).toBeFocused();
});

test('a new level stays in the latest rewards also in a week full of badges', async ({ app, seed, open }) => {
  const { page } = await visit(open, seed, { google: 'g-ach-full', games: [830] });
  play(app, 830, { battles: 600, wins: 300, damage: 600000, frags: 600, spotted: 600, survived: 200, def: 3000, xp: 300000 });
  await page.goto('/#/me/achievements/830');
  await expect(page.locator('[data-latest-rewards] li b').first()).toHaveText(/Рівень 15/);
});

test('in January a week of the last year is named with one full stop', async ({ app, seed, open }) => {
  const { page } = await visit(open, seed, { google: 'g-ach-year', games: [831] });
  const year = new Date().getUTCFullYear();
  play(app, 831, { battles: 20, wins: 10, xp: 10000, at: Date.UTC(year - 1, 11, 10) / 1000 });
  await page.clock.setFixedTime(new Date(Date.UTC(year, 0, 20)));
  await page.goto('/#/me/achievements/831');
  await expect(page.locator('[data-weeks-note]')).toHaveText(/ р\.$/);
  await expect(page.locator('[data-weeks-note]')).not.toHaveText(/\.\.$/);
});

test('older numbers are named quietly', async ({ app, seed, open }) => {
  const { page } = await visit(open, seed, { google: 'g-ach-stale', games: [808] }, '/#/me/games');
  typical(app, 808);
  const { body } = await apiGet(page, '/api/me/achievements?game=808');
  await routeOnce(page, API, (route) => route.fulfill({ json: { ...body, stale: true } }));
  await page.goto('/#/me/achievements/808');
  await expect(page.locator('[data-level]')).toContainText('Показано попередні числа');
  // Also when the older numbers are none.
  const none = { ...body, stale: true, xp: 0, level: 1, weeks: [], badges: body.badges.map((b) => ({ ...b, value: 0, tier: 0, reached: [] })) };
  await routeOnce(page, API, (route) => route.fulfill({ json: none }));
  await page.reload();
  await expect(section(page)).toContainText('Нагород ще немає');
  await expect(section(page)).toContainText('Показано попередні числа');
});

test('two accounts keep their own progress, a late answer of the other one is dropped', async ({ app, seed, open }) => {
  const { page } = await visit(open, seed, { google: 'g-ach-two', games: [810, 811] });
  typical(app, 810);
  play(app, 811, { wins: 1, xp: 500 });
  await page.goto('/#/me/achievements/810');
  await expect(page.locator('[data-level]')).toContainText('Усього 3 800 XP');
  await pill(page, /P811/).click();
  await expect(page.locator('[data-level]')).toContainText('Усього 200 XP');
  await expect(pill(page, /P811/)).toHaveAttribute('aria-current', 'true');
  await expect(nav(page).locator('[aria-current="page"]')).toHaveText('Огляд');

  let release;
  const held = new Promise((resolve) => { release = resolve; });
  let late;
  await routeOnce(page, API, async (route) => { await held; late = route.continue().catch(() => {}); });
  await pill(page, /P810/).click();
  await expect(page.locator('.me-loading')).toBeVisible();
  await pill(page, /P811/).click();
  await expect(page.locator('[data-level]')).toContainText('Усього 200 XP');
  release();
  await expect.poll(() => Boolean(late)).toBe(true);
  await late;
  await expect(page.locator('[data-level]')).toContainText('Усього 200 XP');
});

test('a sign-out elsewhere leads to sign-in, on the screen and at the reading', async ({ app, seed, open }) => {
  const gone = await visit(open, seed, { google: 'g-ach-out', games: [812] });
  typical(app, 812);
  await gone.page.goto('/#/me/achievements/812');
  await expect(gone.page.locator('[data-level]')).toBeVisible();
  await setHidden(gone.page, true);
  await expect(gone.page.locator('.me-view')).toBeHidden();
  await gone.context.clearCookies();
  await setHidden(gone.page, false);
  await expect(gone.page).toHaveURL(/#\/auth\/login/);

  const expired = await visit(open, seed, { google: 'g-ach-401', games: [813] });
  await routeOnce(expired.page, API, (route) => route.fulfill({ status: 401, json: { error: 'login_required' } }));
  await expired.page.goto('/#/me/achievements/813');
  await expect(expired.page).toHaveURL(/#\/auth\/login/);
});

test('the card of the overview follows the KPI row and leads to the screen', async ({ app, seed, open }) => {
  const { page } = await visit(open, seed, { google: 'g-ach-card', games: [814] });
  typical(app, 814);
  let asked = 0;
  page.on('request', (request) => { if (request.url().includes('/api/me/achievements')) asked++; });
  await page.goto('/#/me/overview/814');
  await expect(card(page)).toContainText('Рівень 3');
  await expect(card(page)).toContainText('до рівня 4 ще 2 200 XP');
  expect(await card(page).evaluate((el) => [el.previousElementSibling.className, el.nextElementSibling.querySelector('h2').textContent]))
    .toEqual(['me-grid', 'WN8 у часі']);
  await page.getByRole('group', { name: 'Період' }).getByRole('button', { name: '7 днів' }).click();
  await expect(page.locator('[data-period-label]')).toContainText('7 днів');
  expect(asked).toBe(1);
  const link = card(page).getByRole('link', { name: 'Усі нагороди' });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/me\/achievements\/814$/);
  await expect(page.locator('[data-level]')).toContainText('Усього 3 800 XP');
});

for (const [status, body] of [[503, '{"error":"unavailable"}'], [429, '{"error":"rate_limited"}'], [200, '{"game":815,"xp":']]) {
  test(`a card answered with ${status} and no numbers is absent and the overview is whole`, async ({ app, seed, open }) => {
    const { page } = await visit(open, seed, { google: 'g-ach-c' + status, games: [815] });
    typical(app, 815);
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route(API, async (route) => { await held; return route.fulfill({ status, contentType: 'application/json', body }); });
    await page.goto('/#/me/overview/815');
    await expect(card(page)).toHaveCount(1); // its place, so that the absence below is not that of an empty page
    release();
    await expect(card(page)).toHaveCount(0);
    await expect(page.locator('.me-hero .ring')).toBeVisible();
    await expect(page.locator('.me-chart svg').first()).toBeVisible();
    await expect(page.locator('.me-rb-row')).not.toHaveCount(1);
    await expect(page.locator('.me-content')).not.toContainText('Не вдалося');
  });
}

for (const [width, height] of WIDTHS) {
  test(`a slow card delays nothing and moves nothing when it arrives at ${width}`, async ({ app, seed, open }) => {
    const { page } = await visit(open, seed, { google: 'g-ach-slow', games: [816] });
    typical(app, 816);
    await page.setViewportSize({ width, height });
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await routeOnce(page, API, async (route) => { await held; return route.continue(); });
    await page.goto('/#/me/overview/816');
    await expect(card(page)).toHaveAttribute('aria-busy', 'true');
    await expect(card(page).getByRole('link')).toBeHidden();
    await expect(page.locator('[data-kpis] .me-kpi')).toHaveCount(8);
    await expect(page.locator('[data-latest] .me-rb-row')).toHaveCount(2);
    await expect(page.locator('[data-daily] .me-daily')).toBeVisible();
    await still(page);
    const places = () => page.locator('.me-content > .me-panel, .me-two').evaluateAll((list) => list.map((el) => [el.offsetTop, el.offsetHeight]));
    const before = await places();
    release();
    await expect(card(page)).toContainText('Рівень 3');
    expect(await places()).toEqual(before);
  });
}

// The card goes without a gap, so what is below moves up; a person who has scrolled past it keeps their place.
test('a card that fails above the window does not move what is being read', async ({ app, seed, open }) => {
  const { page } = await visit(open, seed, { google: 'g-ach-scroll', games: [822] });
  typical(app, 822);
  await page.setViewportSize({ width: 390, height: 700 });
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await routeOnce(page, API, async (route) => { await held; return route.fulfill({ status: 503, json: { error: 'unavailable' } }); });
  await page.goto('/#/me/overview/822');
  await expect(page.locator('[data-latest] .me-rb-row')).toHaveCount(2);
  const heading = page.getByRole('heading', { name: 'Останні бої' });
  await heading.evaluate((el) => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
  await still(page);
  await settle(page);
  expect((await card(page).boundingBox()).y + (await card(page).boundingBox()).height).toBeLessThan(0);
  const before = (await heading.boundingBox()).y;
  release();
  await expect(card(page)).toHaveCount(0);
  await settle(page);
  expect(Math.abs((await heading.boundingBox()).y - before)).toBeLessThan(2);
});

test('a session ended at the reading of the card leads to sign-in', async ({ app, seed, open }) => {
  const { page } = await visit(open, seed, { google: 'g-ach-c401', games: [823] });
  typical(app, 823);
  await routeOnce(page, API, (route) => route.fulfill({ status: 401, json: { error: 'login_required' } }));
  await page.goto('/#/me/overview/823');
  await expect(page).toHaveURL(/#\/auth\/login/);
});

test('eight tabs, 44px targets and no horizontal scroll, also with wider letters', async ({ app, seed, open }) => {
  const { page } = await visit(open, seed, { google: 'g-ach-fit', games: [817, 818] });
  typical(app, 817);
  const check = async () => {
    for (const [width, height] of WIDTHS) {
      await page.setViewportSize({ width, height });
      expect(await fits(page), `width ${width}`).toBe(true);
      await inReach(page, page.locator('.me-content :is(a, button), .me-pills a'));
    }
  };
  for (const hash of ['/#/me/achievements/817', '/#/me/overview/817', '/#/me/achievements/818']) {
    await page.goto(hash);
    await page.reload(); // drops the wider letters of the round before
    await expect(page.locator(hash.includes('overview') ? '[data-progress] .me-eyebrow' : '.me-content [aria-label="Нагороди"] .me-panel').first()).toBeVisible();
    await check();
    await widerText(page);
    await check();
    await expect(nav(page).getByRole('link')).toHaveCount(8);
  }
  await page.goto('/#/me/overview/817');
  await page.reload();
  await expect(card(page)).toContainText('Рівень 3');
  for (const [width, height] of WIDTHS) {
    await page.setViewportSize({ width, height });
    expect((await card(page).getByRole('link').boundingBox()).height, `width ${width}`).toBeGreaterThan(43.9);
  }
  await page.goto('/#/me/achievements/818');
  for (const target of await page.locator('.me-content :is(a.btn, button)').all()) expect((await target.boundingBox()).height).toBeGreaterThan(43.9);
});

test('the entrance plays once and not again on the return to the tab', async ({ app, seed, open }) => {
  const { page } = await visit(open, seed, { google: 'g-ach-motion', games: [819] }, null, { calm: false });
  typical(app, 819);
  await recordMotion(page);
  await page.goto('/#/me/achievements/819');
  await expect(page.locator('.me-content .me-panel.rise')).toHaveCount(5);
  await still(page);
  expect((await page.evaluate(() => window.takeMotion())).length).toBeGreaterThan(0);
  await setHidden(page, true);
  await readAll(page, ['**/api/auth/session', '**/api/me/games'], () => setHidden(page, false));
  await expect(page.locator('.me-view')).toBeVisible();
  await still(page);
  // The shared styles replay nothing: the screen stands as it was.
  expect((await page.evaluate(() => window.takeMotion())).filter((m) => ['rise', 'barup', 'ring', 'grow'].includes(m.frames))).toEqual([]);
});

test('with reduced motion nothing moves', async ({ app, seed, open }) => {
  const { page } = await visit(open, seed, { google: 'g-ach-calm', games: [824] });
  typical(app, 824);
  await recordMotion(page);
  await page.goto('/#/me/achievements/824');
  await expect(page.locator('[data-level]')).toContainText('Усього 3 800 XP');
  expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)).toBe(0);
  await page.goto('/#/me/overview/824');
  await expect(card(page)).toContainText('Рівень 3');
  expect(await page.evaluate(() => window.takeMotion().filter((m) => Array.isArray(m.frames)))).toEqual([]);
});

test('the privacy row is called «Нагороди» and tells what friends see only when they can', async ({ seed, open }) => {
  const { page } = await visit(open, seed, { google: 'g-ach-priv', games: [820] }, '/#/me/games');
  const { body } = await apiGet(page, '/api/me/privacy');
  const sentence = 'У нагородах друзі бачать лише рівень і ступені нагород основного акаунта, без XP, чисел, дат і найкращих боїв. Бої до прив’язки теж враховано.';
  for (const [allowed, shown] of [[['private', 'friends'], 1], [['private'], 0]]) {
    const categories = body.categories.map((c) => (c.category === 'achievements' ? { ...c, allowed, level: 'private' } : c));
    await routeOnce(page, '**/api/me/privacy', (route) => route.fulfill({ json: { categories } }));
    await page.goto('/#/me/settings');
    const form = page.locator('[data-privacy]');
    await expect(form.getByRole('radiogroup', { name: 'Нагороди', exact: true }).getByRole('radio')).toHaveCount(allowed.length);
    await expect(form.locator('[data-hint=achievements]')).toHaveText('Рівень і ступені нагород. З них приблизно видно, скільки ви граєте');
    await expect(form.locator('.me-note', { hasText: sentence })).toHaveCount(shown);
    await expect(form).not.toContainText('Досягнен');
    await page.goto('/#/me/games');
  }
});

// The screen is worked out from the same rules as the server: every week of the answer adds up.
test('the answer of the server and the rules agree on a random history', async ({ app, seed, open }) => {
  const { page } = await visit(open, seed, { google: 'g-ach-rnd', games: [821] }, '/#/me/games');
  const rows = [];
  for (let weeks = 30; weeks >= 0; weeks -= 2) {
    const s = { battles: 7 + (weeks % 5), wins: 3, damage: 11000 + weeks * 70, frags: 6, spotted: 8, survived: 2, def: 15, xp: 4300 + weeks * 9 };
    play(app, 821, { ...s, weeks });
    rows.push({ ...s, week: weekOf(Math.floor(Date.now() / 1000)) - weeks * WEEK });
  }
  const want = progress(rows);
  const { body } = await apiGet(page, '/api/me/achievements?game=821');
  expect([body.xp, body.level]).toEqual([want.xp, want.level]);
  await page.goto('/#/me/achievements/821');
  await expect(page.locator('.count', { hasText: 'із' })).toHaveText(`${want.badges.reduce((n, b) => n + b.tier, 0)} із ${BADGES.length * 6}`);
  const shown = await page.locator('.me-daily > i').evaluateAll((list) => list.map((i) => Number(i.title.split(': ').at(-1).replace(/\D/g, ''))));
  const inRange = want.weeks.filter((w) => w.week > weekOf(Math.floor(Date.now() / 1000)) - 26 * WEEK).reduce((n, w) => n + w.xp, 0);
  expect(shown.reduce((a, b) => a + b, 0)).toBe(inRange);
});
