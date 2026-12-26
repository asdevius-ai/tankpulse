// Phase 07.4: the rating among friends at #/me/ratings.
import { test, expect } from './fixtures.mjs';
import { addBattles, apiGet, apiSend, befriend, cookieFor, fits, inReach, recordMotion, setHidden, setLevels, setProfile, still, widerText, routeOnce, expectSection, bellNumber, openSection, expectSignedOut, menuLinks, friendsNumber } from './support/helpers.mjs';

const PATH = '/api/me/ratings/friends';
const TEXT = { empty: 'Поки немає друзів', nobody: 'Поки немає з ким змагатися', share: 'Друзі не бачать вашої статистики' };
const panel = (page) => page.locator('.ratings-panel');
const rows = (page) => panel(page).locator('tbody tr');
const period = (page, name) => panel(page).getByRole('group', { name: 'Період' }).getByRole('button', { name, exact: true });
const sort = (page, name) => panel(page).getByRole('columnheader').getByRole('button', { name });
// [place, name] of every row. The initials of the avatar are not part of the name.
const table = (page) => rows(page).evaluateAll((list) => list.map((row) => [row.cells[0].textContent, row.querySelector('b').textContent]));
const order = (page, expected) => expect.poll(() => table(page)).toEqual(expected);
const focusWindow = (page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));

let nextGame = 0;
test.beforeEach(() => { nextGame = 600; });

// A signed-in person with a name and, when asked for, a main account with battles.
async function person(app, seed, name, { battles = [], open: categories = [], games = 1, bio } = {}) {
  const ids = Array.from({ length: games }, () => ++nextGame);
  const user = await seed({ google: `g-ratings-${name}`, games: ids });
  setProfile(app, user, { name, bio });
  for (const entry of battles) addBattles(app, ids[0], entry);
  setLevels(app, user, 'friends', ...categories);
  return { ...user, games: ids };
}

// Aster with four friends: Birch and Cedar are equal, Dahlia has too few battles, Elm shows nothing.
async function company(app, seed) {
  const open = ['stats'];
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 60, damage: 1500, wins: 33 }], open });
  const birch = await person(app, seed, 'Birch', { battles: [{ battles: 80, damage: 2000, wins: 40 }], open });
  const cedar = await person(app, seed, 'Cedar', { battles: [{ battles: 80, damage: 2000, wins: 40 }], open });
  const dahlia = await person(app, seed, 'Dahlia', { battles: [{ battles: 30, damage: 3000, wins: 20 }], open });
  const elm = await person(app, seed, 'Elm', { battles: [{ battles: 90, damage: 900, wins: 40 }] });
  for (const friend of [birch, cedar, dahlia, elm]) befriend(app, aster, friend);
  return { aster, birch, cedar, dahlia, elm };
}
const byId = (...people) => people.sort((a, b) => (a.publicId < b.publicId ? -1 : 1));

// Answers of the API made by the test. `answer` gets the number of the request, from 1.
async function mock(page, answer) {
  const calls = [];
  await page.route('**' + PATH, async (route) => {
    calls.push(Date.now());
    const { status = 200, body, abort } = await answer(calls.length);
    if (abort) return route.abort('connectionfailed');
    return route.fulfill({ status, json: body ?? { error: 'x' } });
  });
  return calls;
}
const card = (id, name, relation = 'friend') => ({ public_id: id, name, initials: 'XX', avatar: { kind: 'initials' }, relation });
const numbers = (battles, wn8) => ({ battles, wn8, winrate: 50, damage: 1000 });
const same = (value) => ({ d7: value, d30: value, b100: value });
const reply = (list, more = {}) => ({ as_of: 1_800_000_000, updating: false, shared: true, ...more,
  rows: list.map(([id, name, wn8, battles = 100]) => ({ person: card(id, name, id === 'me' ? 'self' : 'friend'), you: id === 'me',
    windows: wn8 === undefined ? null : same(numbers(battles, wn8)) })) });

test('places are shared by equal numbers, too few battles have no place and the closed are not there', async ({ app, seed, open }) => {
  const { aster, birch, cedar } = await company(app, seed);
  const { page } = await open(aster);
  await page.goto('/#/me/ratings');
  const equal = byId({ ...birch, name: 'Birch' }, { ...cedar, name: 'Cedar' }).map((p) => p.name);
  await order(page, [['1', equal[0]], ['1', equal[1]], ['3', 'Aster'], ['—', 'Dahlia']]);
  await expectSection(page, 'ratings');
  const own = rows(page).filter({ hasText: 'Aster' });
  await expect(own).toHaveClass(/current/);
  await expect(own).toContainText('Ви');
  await expect(own.getByRole('link')).toHaveCount(0);
  await expect(rows(page).filter({ hasText: 'Dahlia' })).toContainText('30 з 50 боїв');
  await expect(panel(page)).toContainText('Місце з’являється від 50 боїв за вибраний період');
  await expect(panel(page)).not.toContainText('Elm');

  // Seven days need twenty battles, so Dahlia comes first there.
  await period(page, '7 днів').click();
  await expect(period(page, '7 днів')).toHaveAttribute('aria-pressed', 'true');
  await order(page, [['1', 'Dahlia'], ['2', equal[0]], ['2', equal[1]], ['4', 'Aster']]);
  await expect(panel(page)).not.toContainText('Місце з’являється');
  await period(page, '100 боїв').click();
  await order(page, [['1', equal[0]], ['1', equal[1]], ['3', 'Aster'], ['—', 'Dahlia']]);

  // Every column, and the other direction with the same places.
  await sort(page, 'Вінрейт').click();
  await order(page, [['1', 'Aster'], ['2', equal[0]], ['2', equal[1]], ['—', 'Dahlia']]);
  await expect(panel(page).getByRole('columnheader', { name: 'Вінрейт' })).toHaveAttribute('aria-sort', 'descending');
  await expect(sort(page, 'Вінрейт')).toBeFocused();
  await sort(page, 'Вінрейт').click();
  await order(page, [['2', equal[1]], ['2', equal[0]], ['1', 'Aster'], ['—', 'Dahlia']]);
  await expect(panel(page).getByRole('columnheader', { name: 'Вінрейт' })).toHaveAttribute('aria-sort', 'ascending');
  for (const name of ['Шкода', 'Бої', 'WN8']) {
    await sort(page, name).click();
    await order(page, [['1', equal[0]], ['1', equal[1]], ['3', 'Aster'], ['—', 'Dahlia']]);
  }
  await expect(panel(page).locator('th[aria-sort]')).toHaveCount(1);
});

test('the own row shows the same numbers as the statistics of the owner', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 64, damage: 1723, wins: 37, days: 2 }, { battles: 21, damage: 911, wins: 6, days: 15 }] });
  const birch = await person(app, seed, 'Birch', { battles: [{ battles: 55, damage: 1500 }], open: ['stats'] });
  befriend(app, aster, birch);
  const { page } = await open(aster);
  await page.emulateMedia({ reducedMotion: 'reduce' }); // the numbers do not count up
  const cells = (row) => row.locator('td').allTextContents();
  for (const [name, days] of [['7 днів', '7'], ['30 днів', '30']]) {
    await page.goto('/#/me/stats');
    const stats = page.locator('.me-kpis').first();
    await page.getByRole('button', { name, exact: true }).click();
    const value = (label) => stats.locator('.me-kpi').filter({ hasText: label }).locator('.v');
    await expect(value('Бої')).toHaveText(days === '7' ? '64' : '85');
    const shown = [];
    for (const label of ['WN8 за період', 'Вінрейт', 'Сер. шкода', 'Бої']) shown.push((await value(label).textContent()).trim());
    await page.goto('/#/me/ratings');
    await period(page, name).click();
    await expect.poll(async () => (await cells(rows(page).filter({ hasText: 'Aster' }))).slice(1).map((t) => t.trim())).toEqual(shown);
  }
});

test('closed statistics: the own row says so, one button opens only them and names what is shown', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 60, damage: 1500 }] });
  const birch = await person(app, seed, 'Birch', { battles: [{ battles: 80, damage: 1200 }], open: ['stats'] });
  befriend(app, aster, birch);
  const { page } = await open(aster);
  await page.goto('/#/me/ratings');
  await expect(rows(page).filter({ hasText: 'Aster' })).toContainText('Бачите лише ви');
  const share = panel(page).locator('[data-ratings-top]');
  await expect(share).toContainText(TEXT.share);
  await expect(share).toContainText('до прив’язки');
  const button = panel(page).getByRole('button', { name: 'Відкрити друзям' });

  await routeOnce(page, '**/api/me/privacy', (route) => route.fulfill({ status: 503, json: { error: 'unavailable' } }));
  await button.click();
  await expect(panel(page).getByRole('alert')).toHaveText('Не вдалося виконати запит');
  await expect(button).toBeFocused();

  const sent = page.waitForRequest((r) => r.method() === 'PATCH');
  await button.click();
  expect((await sent).postDataJSON()).toEqual({ stats: 'friends' });
  await expect(panel(page).getByRole('status').first()).toHaveText('Статистику відкрито друзям');
  await expect(share).toHaveCount(0);
  await expect(rows(page).filter({ hasText: 'Aster' })).not.toContainText('Бачите лише ви');
  await expect(page.locator('#ratings-heading')).toBeFocused();
  const levels = (await apiGet(page, '/api/me/privacy')).body.categories.filter((c) => c.level !== 'private').map((c) => c.category);
  expect(levels).toEqual(['stats']);
});

test('opening the statistics whose answer is lost is settled by the next reading', async ({ app, seed, open }) => {
  const { page } = await open(await seed({ google: 'g-ratings-lost', games: [790] }));
  await page.goto('/#/me/ratings');
  const share = page.locator('.ratings-panel').getByRole('button', { name: 'Відкрити друзям' });
  const alert = page.locator('.ratings-panel').getByRole('alert');
  const patches = (answer) => routeOnce(page, '**/api/me/privacy', (route) => (route.request().method() === 'PATCH' ? answer(route) : route.fallback()));
  await patches((route) => route.fulfill({ status: 503, json: { error: 'unavailable' } }));
  await share.click();
  await expect(alert).toHaveText('Не вдалося виконати запит');
  await expect(share).toBeEnabled();
  await patches(async (route) => { await route.fetch(); await route.abort('connectionreset'); });
  await share.click();
  await expect(share).toHaveCount(0);
  await expect(alert).toHaveCount(0);
});

test('no friends, friends who show nothing and no main account', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 60, damage: 1500 }], open: ['stats'] });
  const elm = await person(app, seed, 'Elm', { battles: [{ battles: 90, damage: 900 }] });
  const { page } = await open(aster);
  await page.goto('/#/me/ratings');
  await expect(panel(page)).toContainText(TEXT.empty);
  await expect(panel(page).getByRole('group', { name: 'Період' })).toHaveCount(0);
  await expect(panel(page).getByRole('link', { name: 'Перейти до друзів' })).toHaveAttribute('href', '#/me/friends');
  befriend(app, aster, elm);
  await focusWindow(page);
  await expect(panel(page)).toContainText(TEXT.nobody);
  await expect(panel(page)).not.toContainText('Elm');
  // The friend opens the numbers: the table comes at the next reading.
  setLevels(app, elm, 'friends', 'stats');
  await focusWindow(page);
  await expect(rows(page)).toHaveCount(2);
  await expect(period(page, '30 днів')).toHaveAttribute('aria-pressed', 'true');

  const newcomer = await person(app, seed, 'Fir', { games: 0 });
  befriend(app, newcomer, elm);
  const other = await open(newcomer);
  await other.page.goto('/#/me/ratings');
  await expect(panel(other.page).locator('[data-ratings-top]')).toContainText('Вас ще немає в рейтингу');
  await expect(panel(other.page).getByRole('link', { name: 'Прив’язати WG-акаунт' })).toHaveAttribute('href', '#/me/games');
  await expect(panel(other.page)).not.toContainText(TEXT.share);
  await order(other.page, [['1', 'Elm'], ['—', 'Fir']]);
  await expect(rows(other.page).filter({ hasText: 'Fir' })).toContainText('Немає WG-акаунта');
});

test('a person with two games sees no switch of games here, and it stays on the other tabs', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { games: 2, battles: [{ battles: 60, damage: 1500 }] });
  const { page } = await open(aster);
  await page.goto('/#/me/battles/' + aster.games[1]);
  await expect(page.locator('.me-pills a[aria-current]')).toHaveText('P' + aster.games[1]);
  await openSection(page, 'stats');
  await expect(page.locator('.me-pills a[aria-current]')).toHaveText('P' + aster.games[1]);
  // The game of an old address of «Друзі» changes nothing there.
  await page.goto('/#/me/friends/' + aster.games[1]);
  await expect(page.locator('#friends-heading')).toContainText('Список друзів');
  await expect(page.locator('.me-pills')).toHaveCount(0);
  await page.goto('/#/me/ratings');
  await expect(panel(page)).toContainText(TEXT.empty);
  await expect(page.locator('.me-pills')).toHaveCount(0);
});

test('numbers taken back in another session disappear at the next reading', async ({ app, seed, open }) => {
  const { aster, birch, cedar } = await company(app, seed);
  const { page } = await open(aster);
  const { page: friend } = await open(birch);
  await page.goto('/#/me/ratings');
  await expect(rows(page)).toHaveCount(4);
  expect((await apiSend(friend, 'PATCH', '/api/me/privacy', { stats: 'private' })).status).toBe(200);
  await setHidden(page, true);
  await setHidden(page, false);
  await expect(rows(page)).toHaveCount(3);
  await expect(page.locator('body')).not.toContainText('Birch');
  const { page: second } = await open(cedar);
  expect((await apiSend(second, 'DELETE', '/api/me/friends/' + aster.publicId)).status).toBe(204);
  await focusWindow(page);
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator('body')).not.toContainText('Cedar');
});

test('the first reading counts a few people and quiet repeats bring the rest', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 60, damage: 1000 }], open: ['stats'] });
  for (let i = 1; i <= 6; i++) {
    befriend(app, aster, await person(app, seed, 'Friend' + i, { battles: [{ battles: 60, damage: 1000 + i * 100 }], open: ['stats'] }));
  }
  const { page } = await open(aster);
  const answers = [];
  page.on('response', async (r) => { if (r.url().endsWith(PATH)) answers.push((await r.json()).updating); });
  await page.goto('/#/me/ratings');
  await expect(panel(page)).toContainText('Ще не пораховано');
  await expect(panel(page)).toContainText('Оновлюємо числа…');
  await order(page, [...[6, 5, 4, 3, 2, 1].map((n, i) => [String(i + 1), 'Friend' + n]), ['7', 'Aster']]);
  await expect(panel(page)).toContainText('Числа станом на');
  expect(answers).toEqual([true, false]);
});

test('repeats end after fifty, one at a time, and a hidden page asks nothing', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.clock.install();
  let running = 0;
  let most = 0;
  const calls = await mock(page, async () => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    running--;
    return { body: reply([['me', 'Aster', 1500], ['b', 'Birch', 1400]], { updating: true }) };
  });
  await page.goto('/#/me/ratings');
  await expect(panel(page)).toContainText('Оновлюємо числа…');
  // Answers take real time and pauses the time of the clock: it moves until the next request is there.
  const next = (n) => expect.poll(async () => { if (calls.length < n) await page.clock.runFor(1000); return calls.length; }).toBe(n);
  await next(2);
  await next(3);
  await setHidden(page, true);
  await page.clock.runFor(60_000);
  expect(calls.length).toBe(3);
  await setHidden(page, false);
  await expect.poll(() => calls.length).toBe(4);
  await expect.poll(async () => { await page.clock.runFor(10_000); return panel(page).textContent(); }, { intervals: [10], timeout: 40_000 })
    .toContain('Частину чисел ще не оновлено');
  const total = calls.length;
  // The first reading, fifty repeats and the return. Hiding ends a pause that is counted already,
  // or comes before it has begun.
  expect(total).toBeGreaterThanOrEqual(51);
  expect(total).toBeLessThanOrEqual(52);
  await page.clock.runFor(120_000);
  expect(calls.length).toBe(total);
  expect(most).toBe(1);
});

test('a page opened in the background reads once and goes on when it is seen', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.clock.install();
  await page.addInitScript(() => Object.defineProperty(document, 'hidden', { value: true, configurable: true }));
  const calls = await mock(page, () => ({ body: reply([['me', 'Aster', 1500], ['b', 'Birch', 1400]], { updating: true }) }));
  await page.goto('/#/me/ratings');
  await expect(rows(page)).toHaveCount(2);
  await page.clock.runFor(60_000);
  expect(calls.length).toBe(1);
  await setHidden(page, false);
  await expect.poll(async () => { await page.clock.runFor(1000); return calls.length; }).toBeGreaterThan(2);
});

test('returning to the window also brings a new request to the counter', async ({ app, seed, open }) => {
  const { aster, elm } = await company(app, seed);
  const cedar = await person(app, seed, 'Newcomer');
  const { page } = await open(aster);
  for (const [i, path] of ['/#/me/ratings', '/#/me/friends/' + elm.publicId].entries()) {
    await page.goto(path);
    await expect(page.locator('.friends-panel h2').first()).toBeVisible();
    // A new request is counted on the bell.
    const counter = bellNumber(page);
    await expect(counter).toBeHidden();
    const { page: sender } = await open(cedar);
    expect((await apiSend(sender, 'POST', '/api/me/friend-requests', { to: aster.publicId })).status).toBe(201);
    await focusWindow(page);
    await expect(counter).toBeVisible();
    if (!i) expect((await apiSend(sender, 'DELETE', '/api/me/friend-requests/' + aster.publicId)).status).toBe(200);
  }
});

test('leaving the tab ends the repeats and an answer that comes later is ignored', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.clock.install();
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const calls = await mock(page, async (n) => {
    if (n === 2) await held;
    return { body: reply([['me', 'Aster', 1500], ['b', 'Birch', 1400]], { updating: true }) };
  });
  await page.goto('/#/me/ratings');
  await expect(rows(page)).toHaveCount(2);
  await expect.poll(async () => { await page.clock.runFor(1000); return calls.length; }).toBe(2);
  await openSection(page, 'friends');
  await expect(page.locator('#friends-heading')).toBeVisible();
  release();
  await page.clock.runFor(60_000);
  expect(calls.length).toBe(2);
  await expect(page.locator('body')).not.toContainText('Birch');
});

test('a quiet repeat keeps scroll, focus and stillness, and only a changed row moves', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await recordMotion(page);
  await page.setViewportSize({ width: 390, height: 844 });
  let list = [['me', 'Aster', 1500], ['b', 'Birch', 1400], ['c', 'Cedar', 1300]];
  const calls = await mock(page, () => ({ body: reply(list) }));
  await page.goto('/#/me/ratings');
  await expect(rows(page)).toHaveCount(3);
  await still(page);
  expect(await page.evaluate(() => window.takeMotion().length)).toBeGreaterThan(0);
  const box = panel(page).locator('.rt-table');
  await box.evaluate((el) => { el.scrollLeft = 60; });
  await rows(page).filter({ hasText: 'Cedar' }).getByRole('link').evaluate((el) => el.focus({ preventScroll: true }));
  const place = () => page.evaluate(() => [document.querySelector('.rt-table').scrollLeft, scrollY, document.querySelector('.ratings-panel').offsetHeight,
    document.activeElement.textContent.includes('Cedar')]);
  const before = await place();
  expect(before[0]).toBeGreaterThan(0);

  const again = async () => { const n = calls.length; await focusWindow(page); await expect.poll(() => calls.length).toBe(n + 1); await still(page); };
  await again();
  expect(await page.evaluate(() => window.takeMotion())).toEqual([]);
  expect(await place()).toEqual(before);

  list = [['me', 'Aster', 1500], ['b', 'Birch', 1400], ['c', 'Cedar', 1450]];
  await again();
  await order(page, [['1', 'Aster'], ['2', 'Cedar'], ['3', 'Birch']]);
  const moved = await page.evaluate(() => window.takeMotion());
  expect(moved.map(({ text }) => (text.includes('Cedar') ? 'Cedar' : text.includes('Birch') ? 'Birch' : text)).sort()).toEqual(['Birch', 'Cedar']);
  expect(moved.every(({ frames }) => frames[0].transform.startsWith('translateY'))).toBe(true);
  expect(await place()).toEqual(before);

  // The person with the focus is gone: the heading takes it, not the top of the page.
  list = list.slice(0, 2);
  await again();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator('#ratings-heading')).toBeFocused();
});

test('errors: nothing to show offers a retry, shown numbers stay with a note', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  let answer = { abort: true };
  await mock(page, () => answer);
  await page.goto('/#/me/ratings');
  const alert = panel(page).getByRole('alert');
  const retry = panel(page).getByRole('button', { name: 'Спробувати ще раз' });
  await expect(alert).toHaveText('Не вдалося завантажити рейтинг');
  answer = { status: 429, body: { error: 'rate_limited' } };
  await retry.click();
  await expect(alert).toContainText('Забагато запитів. Спробуйте за хвилину.');
  await expect(retry).toBeFocused();
  answer = { body: reply([['me', 'Aster', 1500], ['b', 'Birch', 1400]]) };
  await retry.click();
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator('#ratings-heading')).toBeFocused();

  const height = () => panel(page).evaluate((el) => el.offsetHeight);
  const before = await height();
  for (const [next, text] of [[{ abort: true }, 'Не вдалося оновити числа'], [{ status: 429, body: { error: 'rate_limited' } }, 'Забагато запитів, це попередні числа']]) {
    answer = next;
    await focusWindow(page);
    await expect(panel(page)).toContainText(text);
    await expect(rows(page)).toHaveCount(2);
    expect(await height()).toBe(before);
  }
  answer = { body: reply([['me', 'Aster', 1500], ['b', 'Birch', 1600]]) };
  await retry.click();
  await order(page, [['1', 'Birch'], ['2', 'Aster']]);
  await expect(retry).toHaveCount(0);
});

test('an ended session clears the rating, also while a reading runs', async ({ app, seed, open }) => {
  const { aster } = await company(app, seed);
  const { page } = await open(aster);
  await page.goto('/#/me/ratings');
  await expect(rows(page)).toHaveCount(4);
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**' + PATH, async (route) => { const answer = await route.fetch(); await held; await route.fulfill({ response: answer }).catch(() => {}); });
  const reading = page.waitForRequest('**' + PATH);
  await focusWindow(page);
  await reading;
  await openSection(page, 'security');
  await page.getByRole('button', { name: 'Вийти', exact: true }).click();
  await expectSignedOut(page);
  release();
  await page.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 200); }));
  await expect(page.locator('body')).not.toContainText('Birch');
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain('Birch');
  // The address now shows a guest what the tab gives and the way in.
  await page.goto('/#/me/ratings');
  await expect(page.locator('#app').getByRole('link', { name: 'Увійти' })).toBeVisible();
  await expect(page.locator('.ratings-panel')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Birch');
});

test('an account changed in another tab replaces the rating', async ({ app, seed, open }) => {
  const { aster } = await company(app, seed);
  const other = await person(app, seed, 'Fir', { battles: [{ battles: 60, damage: 1500 }] });
  const { page } = await open(aster);
  await page.goto('/#/me/ratings');
  await expect(rows(page)).toHaveCount(4);
  await page.context().addCookies([cookieFor(app, other)]);
  await focusWindow(page);
  await expect(panel(page)).toContainText(TEXT.empty);
  await expect(page.locator('body')).not.toContainText('Birch');
  await page.context().clearCookies();
  await focusWindow(page);
  await expect(page).toHaveURL(/#\/auth\/login$/);
});

test('names of others are text in the table', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  const name = '<img src=x onerror="window.hacked=1">&amp;"\'';
  await mock(page, () => ({ body: reply([['me', 'Aster', 1500], ['"><b id=broken>', name, 1400]]) }));
  await page.goto('/#/me/ratings');
  await expect(rows(page).nth(1).locator('b')).toHaveText(name);
  await expect(panel(page).locator('img, #broken')).toHaveCount(0);
  await expect(rows(page).nth(1).getByRole('link')).toHaveAttribute('href', '#/me/friends/' + encodeURIComponent('"><b id=broken>'));
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
});

test('back and forward, reload and the keyboard', async ({ app, seed, open }) => {
  const { aster, dahlia } = await company(app, seed);
  const { page } = await open(aster);
  await page.goto('/#/me/ratings');
  await expect(rows(page)).toHaveCount(4);
  await page.reload();
  await expect(rows(page)).toHaveCount(4);
  await page.locator('#ratings-heading').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(period(page, '7 днів')).toHaveAttribute('aria-pressed', 'true');
  await expect(rows(page).first()).toContainText('Dahlia');
  // Two more periods, the table itself, four columns, and then the first person.
  for (let i = 0; i < 8; i++) await page.keyboard.press('Tab');
  await expect(rows(page).first().getByRole('link')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp('#/me/friends/' + dahlia.publicId));
  await expect(page.locator('#friend-heading')).toHaveText('Dahlia');
  await page.goBack();
  await expect(rows(page)).toHaveCount(4);
  await page.goForward();
  await expect(page.locator('#friend-heading')).toHaveText('Dahlia');
});

for (const width of [1440, 1000, 780, 390, 320]) {
  test(`the rating fits ${width} px with every section in reach`, async ({ app, seed, open }) => {
    const { aster, birch } = await company(app, seed);
    setProfile(app, birch, { name: 'Щ'.repeat(32) });
    const { page } = await open(aster);
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/#/me/ratings');
    await expect(rows(page)).toHaveCount(4);
    expect(await fits(page)).toBe(true);
    for (const link of await menuLinks(page).all()) {
      const box = await link.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    for (const target of await panel(page).locator('a:not(.me-note a), button').all()) {
      // With a mouse on a wide screen the period is as high as on the statistics tab (below).
      const lower = width > 760 && await target.getAttribute('data-window') !== null;
      expect((await target.boundingBox()).height).toBeGreaterThan(lower ? 29.9 : 43.9);
    }
  });
}

// The CI on Linux has wider letters than Windows. No section or switch may depend on how wide they are.
test('with wider letters every section, switch and tab stays in reach at every width', async ({ app, seed, open }) => {
  const { aster, birch, dahlia } = await company(app, seed);
  const { page: sender } = await open(await person(app, seed, 'Newcomer'));
  expect((await apiSend(sender, 'POST', '/api/me/friend-requests', { to: aster.publicId })).status).toBe(201);
  setLevels(app, birch, 'friends', 'battles');
  // Seen, so that the number stands beside «Друзі» and takes its width there.
  app.db.prepare('UPDATE notifications SET read_at = 1').run();
  const { page } = await open(aster);
  for (const [path, ready] of [['/#/me/ratings', '.ratings-panel tbody tr'], ['/#/me/friends/' + birch.publicId, '#friend-heading'], ['/#/me/friends/' + dahlia.publicId, '#friend-heading'], ['/#/me/friends', '#friends-heading']]) {
    await page.setViewportSize({ width: 1440, height: 800 });
    await page.goto('about:blank');
    await page.goto(path);
    await expect(page.locator(ready).first()).toBeVisible();
    await expect(friendsNumber(page)).toBeVisible();
    await widerText(page);
    for (const width of [1440, 1100, 1081, 1080, 1040, 1000, 900, 780, 761, 760, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await fits(page), `${path} ${width}`).toBe(true);
      await inReach(page, menuLinks(page).or(page.locator('.friends-panel .me-seg button')));
      // Nothing is hidden behind a sideways scroll either.
      expect(await page.locator('.me-navigation nav, .friends-panel .me-seg').evaluateAll((list) => list.filter((el) => el.scrollWidth > el.clientWidth + 1).length), `${path} ${width}`).toBe(0);
    }
  }
});

test('reduced motion: nothing moves', async ({ app, seed, open }) => {
  const { aster } = await company(app, seed);
  const { page } = await open(aster);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await recordMotion(page);
  await page.goto('/#/me/ratings');
  await expect(rows(page)).toHaveCount(4);
  await period(page, '7 днів').click();
  const scripted = (await page.evaluate(() => window.takeMotion())).filter(({ frames }) => typeof frames !== 'string');
  expect(scripted).toEqual([]);
});

test('the switch of the period has the size of the one on the statistics tab', async ({ app, seed, open }) => {
  const { aster } = await company(app, seed);
  const { page } = await open(aster);
  const height = () => page.getByRole('group', { name: 'Період' }).evaluate((el) => el.offsetHeight);
  await page.goto('/#/me/ratings');
  await expect(rows(page)).toHaveCount(4);
  const here = await height();
  await page.goto('/#/me/stats');
  await expect(page.getByRole('heading', { name: 'Показники' })).toBeVisible();
  expect(await height()).toBe(here);
  // For fingers it has the touch size on a wide screen, too.
  await page.goto('/#/me/ratings');
  await expect(rows(page)).toHaveCount(4);
  const client = await page.context().newCDPSession(page);
  await client.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: true });
  await client.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
  expect((await period(page, '7 днів').boundingBox()).height).toBeGreaterThan(43.9);
});
