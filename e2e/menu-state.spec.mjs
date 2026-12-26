// The menu when the server or another tab gets in the way (ADR-034): a check of the session that fails, a guest
// who comes back, a sign-in without an answer, and what the search never sends.
import { test, expect } from './fixtures.mjs';
import {
  accountButton, accountMenu, accountName, addRecord, apiSend, befriend, bell, cookieFor, currentSection, expectSignedOut, friendsNumber, openAccountMenu, sectionRow,
  setHidden, setProfile, settle, siteLinks,
} from './support/helpers.mjs';

let nextGame = 0;
test.beforeEach(() => { nextGame = 1500; });
async function person(app, seed, name) {
  const user = await seed({ google: `g-state-${nextGame}`, games: [++nextGame] });
  setProfile(app, user, { name });
  return { ...user, game: nextGame };
}
const field = (page) => page.getByRole('combobox', { name: 'Знайти гравця або танк' }).filter({ visible: true });
const option = (page) => page.getByRole('listbox', { name: 'Знайдене' }).getByRole('option');
const title = (page) => page.getByRole('heading', { level: 1 });
const away = (page) => page.evaluate(() => document.documentElement.classList.contains('nv-away'));
const refuse = (status) => (route) => (status ? route.fulfill({ status, json: { error: status === 429 ? 'rate_limited' : 'unavailable' } }) : route.abort());
async function comeBack(page) {
  await setHidden(page, true);
  await setHidden(page, false);
}

for (const status of [503, 429, 0]) {
  test(`a check of the session that fails (${status || 'no network'}) hides the person, keeps the menu and is made again`, async ({ app, seed, open }) => {
    const { page } = await open(await person(app, seed, 'Aster'));
    await page.goto('/#/marks');
    await expect(accountName(page)).toHaveText('Aster');
    await page.route('**/api/auth/session', refuse(status));
    await comeBack(page);
    await settle(page);
    expect(await away(page)).toBe(true);
    // Nothing tells whose the page is, also to a screen reader.
    await expect(accountButton(page)).toHaveAccessibleName('Ваш акаунт');
    await expect(page.locator('.top')).not.toContainText('Aster');
    // The sections and the way out are there.
    await expect(sectionRow(page).getByRole('link')).toHaveCount(4);
    await openAccountMenu(page);
    await expect(accountMenu(page).getByRole('button', { name: 'Вийти' })).toBeVisible();
    await page.keyboard.press('Escape');
    // By itself, without another look at the window.
    await page.unroute('**/api/auth/session');
    await expect(accountButton(page)).toHaveAccessibleName('Ваш акаунт: Aster', { timeout: 15_000 });
    expect(await away(page)).toBe(false);
  });
}

test('the next page asks for the session again after a failed check', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.goto('/#/marks');
  await expect(accountName(page)).toHaveText('Aster');
  await page.route('**/api/auth/session', refuse(503));
  await comeBack(page);
  await settle(page);
  await page.unroute('**/api/auth/session');
  await sectionRow(page).getByRole('link', { name: 'ЛБЗ' }).click();
  await expect(accountName(page)).toHaveText('Aster', { timeout: 2500 });
});

test('a guest who comes back to an invitation has the whole menu', async ({ open }) => {
  const { page } = await open();
  await page.goto('/#/invite/' + 'a'.repeat(22));
  await expect(page.locator('#app')).not.toBeEmpty();
  await comeBack(page);
  expect(await away(page)).toBe(false);
  await page.goto('/#/marks');
  await expect(sectionRow(page).getByRole('link', { name: 'Позначки' })).toBeVisible();
});

test('a session that could not be checked leaves the first page open, and a sign-out ends at the page of a guest', async ({ app, seed, open }) => {
  const { page: guest } = await open();
  await guest.route('**/api/auth/session', refuse(503));
  await guest.goto('/');
  await expect(title(guest)).toHaveText('Рейтинг гравців');
  await expect(guest).toHaveURL(/\/(#\/)?$/);

  const { page } = await open(await person(app, seed, 'Aster'));
  await page.goto('/#/me/overview');
  await openAccountMenu(page);
  await page.route('**/api/auth/session', refuse(503));
  await accountMenu(page).getByRole('button', { name: 'Вийти' }).click();
  await expect(title(page)).toHaveText('Ваша статистика World of Tanks');
  await expectSignedOut(page);
});

test('the open rating follows a sign-in and the end of a session', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster');
  const { page } = await open(aster);
  await page.goto('/#/ratings');
  await expect(title(page)).toHaveText('Інші гравці');
  await page.context().clearCookies();
  await comeBack(page);
  await expect(title(page)).toHaveText('Ваша статистика World of Tanks');
  await page.keyboard.press('/');
  await expect(field(page)).toBeFocused();
  // And back: somebody signs in in another tab.
  await page.context().addCookies([cookieFor(app, aster)]);
  await page.evaluate(() => new BroadcastChannel('tankpulse-account-change').postMessage(null));
  await expect(title(page)).toHaveText('Інші гравці');
  await expect(page.locator('#app').getByRole('link', { name: 'Увійти' })).toHaveCount(0);
});

test('a player who is not in the open list keeps the way to all the time', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster');
  const { page } = await open();
  await page.goto(`/#/player/${aster.game}`);
  await expect(sectionRow(page).getByRole('link', { name: 'За весь час' })).toHaveAttribute('href', `#/overall/${aster.game}`);
});

test('what one person has typed does not stay for the next one', async ({ app, seed, open }) => {
  const birch = await person(app, seed, 'Birch');
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.goto('/#/marks');
  await field(page).fill('1a2b-3c4d-5e6f');
  await setHidden(page, true);
  expect(await field(page).evaluate((el) => getComputedStyle(el).color)).toBe('rgba(0, 0, 0, 0)');
  await page.context().addCookies([cookieFor(app, birch)]);
  await setHidden(page, false);
  await expect(accountName(page)).toHaveText('Birch');
  await expect(field(page)).toHaveValue('');
});

test('after a sign-out in another tab the name goes, also when the check is refused', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.goto('/#/marks');
  await expect(accountName(page)).toHaveText('Aster');
  await page.route('**/api/auth/session', refuse(429));
  await page.evaluate(() => new BroadcastChannel('tankpulse-account-change').postMessage(null));
  await expect(accountButton(page)).toHaveAccessibleName('Ваш акаунт');
  await expect(page.locator('body')).not.toContainText('Aster');
});

test('a short failure keeps the address of a case, and without a role it leads away', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.route('**/api/auth/me', refuse(503));
  await page.goto('/#/me/moderation/case/abc');
  await expect(page.getByRole('alert')).toContainText('Не вдалося завантажити профіль');
  await expect(page).toHaveURL(/#\/me\/moderation\/case\/abc$/);
  await page.unroute('**/api/auth/me');
  await page.getByRole('button', { name: 'Спробувати ще раз' }).click();
  await expect(page).toHaveURL(/#\/me\/overview$/);
});

test('without an answer about the sign-in the open tabs work, and the profile comes back by itself', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.route('**/api/auth/config', refuse(503));
  await page.goto('/#/marks');
  await expect(siteLinks(page)).toHaveCount(3);
  await page.unroute('**/api/auth/config');
  await expect(siteLinks(page)).toHaveCount(5, { timeout: 15_000 });
  await expect(accountName(page)).toHaveText('Aster');
});

test('a sign-in that hangs does not keep the open tabs away', async ({ open }) => {
  const { page } = await open();
  await page.route('**/api/auth/config', () => {});
  await page.goto('/');
  await expect(siteLinks(page)).toHaveCount(3, { timeout: 10_000 });
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('the name in the header is not asked for again on every page while it fails', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  let asked = 0;
  await page.route('**/api/me/profile', (route) => { asked++; return refuse(429)(route); });
  await page.goto('/#/marks');
  for (const name of ['«Майстер»', 'ЛБЗ', 'Позначки']) await sectionRow(page).getByRole('link', { name }).click();
  await settle(page);
  expect(asked).toBe(1);
});

test('the logo adds no step back, and the keyboard goes on from the page', async ({ app, seed, open }) => {
  const { page, context } = await open(await person(app, seed, 'Aster'));
  // Pictures of reviews on the page of a tank.
  await context.route('https://i.ytimg.com/**', (route) => route.fulfill({ status: 404 }));
  await page.goto('/#/marks');
  await expect(accountName(page)).toHaveText('Aster');
  await page.locator('.brand').click();
  await expect(page).toHaveURL(/#\/me\/overview$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/marks$/);
  // After the menu of the avatar and after the search the focus is not lost.
  await openAccountMenu(page);
  await accountMenu(page).getByRole('link', { name: 'Безпека' }).press('Enter');
  await expect(currentSection(page)).toHaveText('Безпека');
  await expect(accountButton(page)).toBeFocused();
  await field(page).fill('IS-7');
  await expect(option(page).first()).toContainText('IS-7');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/tank\/\d+$/);
  await expect(page.locator('#main')).toBeFocused();
  await expect(page.locator('#app')).toContainText('IS-7');
  // The way back in the browser closes the list.
  await field(page).fill('IS-7');
  await expect(option(page).first()).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('listbox')).toHaveCount(0);
});

// With a key of Wargaming, as on the real site: the service is answered here.
async function withWargaming(page, answer) {
  const asked = [];
  await page.route('**/js/config.js*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replace(/WG_APP_ID:\s*''/, "WG_APP_ID: 'synthetic'") });
  });
  await page.route('**/account/list/**', (route) => {
    asked.push(new URL(route.request().url()).searchParams.get('search'));
    return answer ? answer(route) : route.fulfill({ json: { status: 'ok', data: [{ nickname: 'Face_of_War', account_id: 77 }] } });
  });
  return asked;
}

test('a friend code never reaches Wargaming, also letter by letter', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  const asked = await withWargaming(page);
  await page.goto('/#/marks');
  await expect(accountName(page)).toHaveText('Aster');
  for (const code of ['1a2b3c4d5e6f', '1a2b-3c4d-5e6f', 'ab2b 3c4d 5e6f']) {
    await field(page).fill('');
    for (const letter of code) {
      await page.keyboard.type(letter);
      await page.waitForTimeout(320); // longer than the pause before a search
    }
    for (let n = 0; n < 4; n++) {
      await page.keyboard.press('Backspace');
      await page.waitForTimeout(320);
    }
  }
  expect(asked).toEqual([]);
  // A nick of such letters is looked for when the person says so.
  await field(page).fill('face');
  await expect(option(page).filter({ hasText: 'Шукати гравця «face»' })).toHaveCount(1);
  expect(asked).toEqual([]);
  await option(page).filter({ hasText: 'Шукати гравця «face»' }).click();
  await expect(option(page).filter({ hasText: 'Face_of_War' })).toBeVisible();
  await expect(field(page)).toBeFocused();
  expect(asked).toEqual(['face']);
  // Any other nick by itself.
  await field(page).fill('face_');
  await expect.poll(() => asked).toEqual(['face', 'face_']);
});

test('the list of the search closes when the keyboard leaves it, also after a failure', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await withWargaming(page, (route) => route.abort());
  await page.goto('/#/marks');
  await expect(accountName(page)).toHaveText('Aster');
  await field(page).fill('Tankist');
  await expect(page.getByRole('button', { name: 'Спробувати ще раз' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Спробувати ще раз' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(bell(page)).toBeFocused();
  await expect(page.getByRole('listbox')).toHaveCount(0);
});

test('«Огляд» shows a new friend at once and a battle played meanwhile', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster');
  const birch = await person(app, seed, 'Birch');
  expect((await apiSend((await open(birch)).page, 'POST', '/api/me/friend-requests', { to: aster.publicId })).status).toBe(201);
  const { page } = await open(aster);
  await page.goto('/#/me/overview');
  await expect(page.locator('[data-place]')).toContainText('Поки немає друзів');
  await page.getByRole('button', { name: 'Прийняти — Birch' }).click();
  await expect(page.locator('[data-place]')).toContainText('Усі друзі · 1');
  await expect(friendsNumber(page)).toBeHidden();
  let asked = 0;
  page.on('request', (request) => { if (/\/api\/me\/(stats|battles|lifetime|achievements|ratings)/.test(request.url())) asked++; });
  await expect(page.locator('[data-today]')).toContainText('Сьогодні боїв ще не було');
  addRecord(app, aster.game, Math.floor(Date.now() / 1000) - 1);
  // Not at every look.
  await comeBack(page);
  await settle(page);
  expect(asked).toBe(0);
  await setHidden(page, true);
  await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 61_000; });
  await setHidden(page, false);
  await expect(page.locator('[data-latest] .me-rb-row:not(.me-rb-head)')).toHaveCount(1);
  await expect(page.locator('[data-today] .me-kpi').first()).toContainText('1');
  expect(asked).toBe(2);
});

test('an empty open rating shows no filters', async ({ open }) => {
  const { page } = await open();
  await page.route('**/api/aggregate*', async (route) => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, json: { ...(await answer.json()), players: [] } });
  });
  await page.goto('/');
  await expect(page.locator('#app')).toContainText('Тут поки немає гравців');
  await expect(page.locator('.toolbar')).toBeHidden();
});

// tests/overview-cost.mjs counts the rows of this very list. Change both together.
test('«Огляд» asks for what its cost was counted for', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster');
  befriend(app, aster, await person(app, seed, 'Birch'));
  const { page } = await open(aster);
  await page.goto('/#/marks');
  await expect(accountName(page)).toHaveText('Aster');
  await settle(page);
  const asked = [];
  page.on('request', (request) => { const { pathname, searchParams } = new URL(request.url()); if (pathname.startsWith('/api/me/')) asked.push(pathname.slice(8) + ([...searchParams.keys()].length ? '?' + [...searchParams.keys()].join('&') : '')); });
  await page.goto('/#/me/overview');
  await expect(page.locator('[data-place]')).toContainText('Усі друзі · 1');
  await expect(page.locator('[data-progress]')).toContainText('Рівень');
  await settle(page);
  expect(asked.sort()).toEqual(['achievements?game', 'battles?game&limit', 'games', 'lifetime?game', 'profile', 'ratings/friends', 'social/summary', 'stats?game', 'stats?game&from'].sort());
});
