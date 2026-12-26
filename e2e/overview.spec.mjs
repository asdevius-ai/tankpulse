// «Огляд» of «Мій профіль» (ADR-034): the day of today, what needs an answer and the place among friends.
import { test, expect } from './fixtures.mjs';
import {
  addBattles, addRecord, apiSend, befriend, bellNumber, count, cookieFor, expectSection, fits, friendsNumber, inReach, openSection, routeOnce, setHidden, setLevels, setProfile, still, widerText,
} from './support/helpers.mjs';

const RATING = '**/api/me/ratings/friends';
let nextGame = 0, people = 0;
test.beforeEach(() => { nextGame = 1300; });
async function person(app, seed, name, { games = 1, battles = [], shares = true } = {}) {
  const ids = Array.from({ length: games }, () => ++nextGame);
  const user = await seed({ google: `g-view-${++people}`, games: ids });
  setProfile(app, user, { name });
  for (const entry of battles) addBattles(app, ids[0], entry);
  if (shares) setLevels(app, user, 'friends', 'stats');
  return { ...user, name, games: ids };
}
const panel = (page) => page.locator('.me-content');
const part = (page, title) => panel(page).locator('.me-panel', { has: page.getByRole('heading', { name: title, exact: true }) });
const place = (page) => page.locator('[data-place]');
const news = (page) => part(page, 'Нове');
const kpis = (page) => page.locator('[data-today] .me-kpi').evaluateAll((list) => Object.fromEntries(list.map((el) => [el.querySelector('.k').textContent, el.querySelector('.v').textContent.replace(/\s/g, ' ')])));
const askFor = async (open, from, to) => expect((await apiSend((await open(from)).page, 'POST', '/api/me/friend-requests', { to: to.publicId })).status).toBe(201);

test('today, the last battles, the place among friends, the progress and the collection', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 60, damage: 1500, days: 3 }] });
  for (const [name, damage] of [['Birch', 2400], ['Cedar', 2000], ['Dahlia', 900]]) befriend(app, aster, await person(app, seed, name, { battles: [{ battles: 80, damage }] }));
  // Two battles of today and one of the last minute of yesterday, by the clock of the person.
  const midnight = new Date().setHours(0, 0, 0, 0) / 1000;
  const now = Math.floor(Date.now() / 1000);
  for (const ts of [Math.max(midnight + 1, now - 700), Math.max(midnight + 2, now - 300), midnight - 60]) addRecord(app, aster.games[0], ts);
  const { page } = await open(aster);
  let asked = 0;
  page.on('request', (request) => { if (request.url().includes('/ratings/friends')) asked++; });
  await page.goto('/#/me/overview');
  await expect.poll(() => kpis(page)).toMatchObject({ Бої: '2', 'Сер. шкода': '500' });
  const latest = part(page, 'Останні бої').locator('.me-rb-row:not(.me-rb-head)');
  await expect(latest).toHaveCount(4);
  await expect(latest.first()).toContainText('сьогодні');
  await expect(latest.nth(2)).not.toContainText('сьогодні');
  await expect(place(page)).toContainText('з 4 за WN8');
  await expect(place(page).locator('.nv-place b')).toHaveText('3');
  // The viewer and those around them, everybody but the viewer leads to their page.
  await expect(place(page).locator('.me-tl-row')).toHaveCount(3);
  await expect(place(page).locator('.me-tl-row').nth(1)).toContainText('Aster Ви');
  await expect(place(page).locator('.me-tl-row a')).toHaveCount(2);
  await expect(place(page).getByRole('link', { name: /Усі друзі · 3/ })).toHaveAttribute('href', '#/me/friends');
  await expect(page.locator('[data-progress]')).toContainText('Рівень');
  await expect(part(page, 'Збір статистики').getByRole('link', { name: 'Керувати акаунтами' })).toHaveAttribute('href', `#/me/games/${aster.games[0]}`);
  await expect(news(page)).toHaveCount(0);
  expect(asked).toBe(1);
  // Longer periods and charts are one press away.
  await part(page, 'Сьогодні').getByRole('link', { name: 'Уся статистика' }).click();
  await expectSection(page, 'stats');
  await page.getByRole('group', { name: 'Період' }).getByRole('button', { name: '7 днів' }).click();
  await expect(page.locator('[data-period-label]')).toContainText('7 днів');
  await expect(page.locator('.me-chart svg').first()).toBeVisible();
});

test('the card asks once, also while the numbers of friends are being counted', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 60, damage: 1500 }] });
  befriend(app, aster, await person(app, seed, 'Birch', { battles: [{ battles: 80, damage: 2000 }] }));
  const { page } = await open(aster);
  let asked = 0;
  await page.route(RATING, async (route) => {
    asked++;
    const answer = await route.fetch();
    await route.fulfill({ response: answer, json: { ...(await answer.json()), updating: true } });
  });
  await page.clock.install();
  await page.goto('/#/me/overview');
  await expect(place(page)).toContainText('частину чисел ще не оновлено');
  await page.clock.runFor(60_000);
  await setHidden(page, true);
  await setHidden(page, false);
  await page.clock.runFor(60_000);
  expect(asked).toBe(1);
});

test('without friends nothing is asked, and without a game the page says how to begin', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster', { games: 0 }));
  const asked = [];
  page.on('request', (request) => { const { pathname } = new URL(request.url()); if (pathname.startsWith('/api/me/')) asked.push(pathname.slice(8)); });
  await page.goto('/#/me/overview');
  const steps = part(page, 'З чого почати');
  await expect(steps.getByRole('listitem')).toHaveCount(3);
  await expect(steps.getByRole('link', { name: 'Прив’язати' })).toHaveAttribute('href', '#/me/games');
  await expect(steps.getByRole('link', { name: 'До мода' })).toHaveAttribute('href', '#/mods');
  await expect(place(page).getByRole('link', { name: 'Знайти друга' })).toHaveAttribute('href', '#/me/friends/find');
  expect(asked.filter((path) => /stats|lifetime|battles|achievements|ratings|notifications/.test(path))).toEqual([]);
  await expect(page.locator('.me-hero, [data-today], [data-progress]')).toHaveCount(0);
});

test('few battles and closed statistics are told, not shown as an empty place', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 10, damage: 1500 }] });
  befriend(app, aster, await person(app, seed, 'Birch', { battles: [{ battles: 80, damage: 2000 }], shares: false }));
  const { page } = await open(aster);
  await page.goto('/#/me/overview');
  await expect(place(page)).toContainText(/Місце з’являється від \d+ боїв за 30 днів, у вас 10/);
  await expect(place(page)).toContainText('Поки немає друзів, які відкрили вам статистику');
  await expect(place(page)).not.toContainText('Birch');
});

test('requests are answered on the spot, and the numbers and the focus follow', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster');
  const birch = await person(app, seed, 'Birch');
  const cedar = await person(app, seed, 'Cedar');
  await askFor(open, birch, aster);
  await askFor(open, cedar, aster);
  const { page } = await open(aster);
  await page.goto('/#/me/overview');
  await expect(news(page).getByRole('listitem')).toHaveCount(2);
  await expect(bellNumber(page)).toHaveText('2');
  await expect(friendsNumber(page)).toHaveText('2');
  // A refusal of the server is told and the row stays.
  await routeOnce(page, '**/api/me/friend-requests/*/accept', (route) => route.fulfill({ status: 429, json: { error: 'rate_limited' } }));
  await news(page).getByRole('button', { name: 'Прийняти — Birch' }).click();
  await expect(panel(page).getByRole('alert')).toContainText('Забагато спроб');
  await expect(news(page).getByRole('button', { name: 'Прийняти — Birch' })).toBeFocused();
  await news(page).getByRole('button', { name: 'Прийняти — Birch' }).click();
  await expect(panel(page).getByRole('status').filter({ hasText: 'Додано в друзі' })).toBeVisible();
  await expect(panel(page).getByRole('alert')).toHaveCount(0);
  await expect(news(page).getByRole('listitem')).toHaveCount(1);
  await expect(news(page).getByRole('listitem')).toBeFocused();
  await expect(friendsNumber(page)).toHaveText('1');
  await news(page).getByRole('button', { name: 'Відхилити — Cedar' }).click();
  await expect(news(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect(bellNumber(page)).toBeHidden();
  await expect(friendsNumber(page)).toBeHidden();
  expect(count(app, "SELECT count(*) n FROM friendships WHERE status = 'accepted'")).toBe(1);
  expect(count(app, "SELECT count(*) n FROM friendships WHERE status = 'pending'")).toBe(0);
});

test('a part that fails leaves the others whole', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 60, damage: 1500 }] });
  befriend(app, aster, await person(app, seed, 'Birch'));
  const { page } = await open(aster);
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route(RATING, async (route) => { await held; await route.fulfill({ status: 503, json: { error: 'unavailable' } }); });
  await page.route('**/api/me/battles?**', (route) => route.fulfill({ status: 503, json: { error: 'unavailable' } }));
  await page.route(/\/api\/me\/stats\?.*from=/, (route) => route.fulfill({ status: 503, json: { error: 'unavailable' } }));
  await page.goto('/#/me/overview');
  await expect(place(page)).toHaveAttribute('aria-busy', 'true');
  await expect(part(page, 'Останні бої')).toContainText('Не вдалося завантажити останні бої');
  await expect(part(page, 'Сьогодні')).toContainText('Не вдалося завантажити бої за сьогодні');
  await expect(page.locator('.me-hero .ring')).toBeVisible();
  release();
  await expect(place(page)).toHaveCount(0);
  await expect(page.locator('[data-progress]')).toContainText('Рівень');
});

test('a session that ended while the card was read closes the page', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 60, damage: 1500 }] });
  befriend(app, aster, await person(app, seed, 'Birch'));
  const { page } = await open(aster);
  await page.route(RATING, (route) => route.fulfill({ status: 401, json: { error: 'login_required' } }));
  await page.goto('/#/me/overview');
  await expect(page).toHaveURL(/#\/auth\/login$/);
  await expect(panel(page)).toHaveCount(0);
});

test('an account changed in another tab leaves nothing of the first person', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 60, damage: 1500 }] });
  const birch = await person(app, seed, 'Birch', { battles: [{ battles: 80, damage: 2000 }] });
  befriend(app, aster, birch);
  const cedar = await person(app, seed, 'Cedar');
  const { page } = await open(aster);
  await page.goto('/#/me/overview');
  await expect(place(page)).toContainText('Birch');
  await setHidden(page, true);
  await expect(page.locator('.me-view')).toBeHidden();
  await page.context().addCookies([cookieFor(app, cedar)]);
  await setHidden(page, false);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Cedar');
  await expect(place(page)).toContainText('Поки немає друзів');
  await expect(page.locator('body')).not.toContainText(/Aster|Birch/);
});

for (const [width, height] of [[1440, 900], [900, 900], [390, 844], [320, 640]]) {
  test(`the page fits ${width} px, also with wider letters, and no word touches the ring`, async ({ app, seed, open }) => {
    const aster = await person(app, seed, 'Aster', { battles: [{ battles: 60, damage: 1500, days: 3 }, { battles: 20, damage: 1400, days: 1 }] });
    befriend(app, aster, await person(app, seed, 'Щ'.repeat(32), { battles: [{ battles: 80, damage: 2000 }] }));
    addRecord(app, aster.games[0]);
    await askFor(open, await person(app, seed, 'Ю'.repeat(32)), aster);
    const { page } = await open(aster);
    await page.setViewportSize({ width, height });
    await page.goto('/#/me/overview');
    await expect(place(page)).toContainText('за WN8');
    await expect(news(page)).toBeVisible();
    await still(page);
    // The longest name of a level, also in the widest letters of other systems.
    for (const font of ['inherit', 'Verdana, "DejaVu Sans", sans-serif']) {
    const away = await page.locator('.me-hero .ring').evaluate((ring, letters) => {
      ring.style.fontFamily = letters;
      const label = ring.querySelector('.center i');
      label.textContent = 'Дуже добре';
      const { left, top, width: size } = ring.getBoundingClientRect();
      const range = document.createRange();
      return [...ring.querySelectorAll('.center > :is(span, i)')].map((el) => {
        range.selectNodeContents(el);
        const box = range.getBoundingClientRect();
        const far = Math.max(...[box.left, box.right].flatMap((x) => [box.top, box.bottom].map((y) => Math.hypot(x - left - size / 2, y - top - size / 2))));
        return 57 / 150 * size - far; // the inner edge of the line
      });
    }, font);
    for (const gap of away) expect(gap, `${font}: ${away.join()}`).toBeGreaterThan(1);
    }
    const check = async () => {
      expect(await fits(page)).toBe(true);
      await inReach(page, panel(page).locator('a, button'));
      for (const target of await news(page).locator('button').all()) expect((await target.boundingBox()).height).toBeGreaterThan(43.9);
    };
    await check();
    // A date never breaks inside a word.
    for (const when of await page.locator('.me-rb-row:not(.me-rb-head) .me-rb-t').all()) expect((await when.boundingBox()).height).toBeLessThan(26);
    await widerText(page);
    await check();
  });
}

test('leaving the page stops its readings', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 60, damage: 1500 }] });
  befriend(app, aster, await person(app, seed, 'Birch'));
  const { page } = await open(aster);
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route(RATING, async (route) => { await held; await route.fulfill({ status: 401, json: { error: 'login_required' } }).catch(() => {}); });
  await page.goto('/#/me/overview');
  await expect(place(page)).toHaveAttribute('aria-busy', 'true');
  await openSection(page, 'battles');
  await expectSection(page, 'battles');
  release();
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/#\/me\/battles$/);
});
