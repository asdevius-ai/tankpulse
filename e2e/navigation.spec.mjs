// The menu of the site (ADR-034): tabs, sections, the avatar, the search and what a guest sees.
import { test, expect } from './fixtures.mjs';
import {
  accountButton, accountMenu, accountName, apiSend, befriend, bell, bellNumber, cookieFor, currentSection, currentSiteLink, expectSection, expectSignedOut,
  fits, friendsNumber, inReach, openAccountMenu, openFriendsTab, openSection, sectionRow, setHidden, setProfile, settle, siteLinks, siteTab,
} from './support/helpers.mjs';

let nextGame = 0;
test.beforeEach(() => { nextGame = 1200; });
async function person(app, seed, name, { games = 1 } = {}) {
  const user = await seed({ google: `g-nav-${nextGame}`, games: Array.from({ length: games }, () => ++nextGame) });
  setProfile(app, user, { name });
  return user;
}
const field = (page) => page.getByRole('combobox', { name: 'Знайти гравця або танк' }).filter({ visible: true });
const found = (page) => page.getByRole('listbox', { name: 'Знайдене' }).getByRole('option');
const title = (page) => page.getByRole('heading', { level: 1 });

test('five tabs lead to their first pages, and a page has one title', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.goto('/');
  // The first page of a person is their own.
  await expect(page).toHaveURL(/#\/me\/overview$/);
  await expect(siteLinks(page)).toHaveCount(5);
  for (const [key, address, heading] of [
    ['friends', /#\/me\/friends$/, 'Друзі'], ['ratings', /#\/me\/ratings$/, 'Рейтинги'], ['me', /#\/me\/overview$/, 'Aster'],
  ]) {
    await siteTab(page, key).click();
    await expect(page).toHaveURL(address);
    await expect(currentSiteLink(page)).toHaveAttribute('data-tab', key);
    await expect(title(page)).toHaveText(heading);
    await expect(title(page)).toHaveCount(1);
  }
  await siteTab(page, 'tanks').click();
  await expect(currentSiteLink(page)).toHaveAttribute('data-tab', 'tanks');
  await expect(sectionRow(page).getByRole('link')).toHaveCount(4);
  await siteTab(page, 'mod').click();
  await expect(sectionRow(page).getByRole('link')).toHaveCount(0);
});

test('addresses of letters and bookmarks still lead to their pages', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  for (const [from, to, section] of [
    ['#/account', /#\/me\/security$/, 'security'], ['#/services', /#\/marks$/, null], ['#/me', /#\/me$/, 'overview'],
    ['#/me/friends/requests', /#\/me\/friends\/requests$/, null], ['#/me/settings', /#\/me\/settings$/, 'settings'],
    ['#/me/games', /#\/me\/games$/, 'games'], ['#/me/ratings/all', /#\/me\/ratings\/all$/, null],
  ]) {
    await page.goto('about:blank');
    await page.goto('/' + from);
    await expect(page, from).toHaveURL(to);
    if (section) await expectSection(page, section);
    await expect(page.locator('#app'), from).not.toBeEmpty();
    // The tables of tanks come from a site that the tests may not ask.
    if (from !== '#/services') await expect(page.locator('#app .err'), from).toHaveCount(0);
  }
});

test('sections change by click, back and forward, and the row above stands still', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.goto('/#/me/friends');
  await expect(page.locator('#friends-heading')).toContainText('Список друзів');
  const row = await sectionRow(page).boundingBox();
  await page.evaluate(() => { window.kept = document.querySelector('.friends-panel'); });
  await openFriendsTab(page, 'requests');
  await expect(page).toHaveURL(/friends\/requests$/);
  await expect(page.locator('#friends-heading')).toContainText('Запити');
  await openFriendsTab(page, 'blocks');
  await expect(page.locator('#friends-heading')).toContainText('Заблоковані');
  await page.goBack();
  await expect(page.locator('#friends-heading')).toContainText('Запити');
  await expect(currentSection(page)).toContainText('Запити');
  await page.goBack();
  await expect(page.locator('#friends-heading')).toContainText('Список друзів');
  await page.goForward();
  await expect(page.locator('#friends-heading')).toContainText('Запити');
  expect(await sectionRow(page).boundingBox()).toEqual(row);
  // The same panel all the way: nothing was drawn anew under the row.
  expect(await page.evaluate(() => window.kept.isConnected)).toBe(true);
  await page.reload();
  await expect(currentSection(page)).toContainText('Запити');
});

test('the first stop of the keyboard leads past the menu and keeps the address', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.goto('/#/me/friends/requests');
  await expect(page.locator('#friends-heading')).toContainText('Запити');
  const skip = page.getByRole('link', { name: 'До вмісту' });
  await expect(skip).not.toBeInViewport();
  await page.evaluate(() => { document.activeElement?.blur(); window.getSelection().removeAllRanges(); });
  await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('#main')).toBeFocused();
  await expect(page).toHaveURL(/#\/me\/friends\/requests$/);
  await expect(page.locator('#friends-heading')).toContainText('Запити');
});

test('the menu of the avatar works with the keyboard and signs out', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.goto('/#/me/overview');
  await expect(accountButton(page)).toHaveAccessibleName('Ваш акаунт: Aster');
  await expect(accountButton(page)).toHaveAttribute('aria-expanded', 'false');
  await accountButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(accountMenu(page)).toBeVisible();
  await expect(accountButton(page)).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab');
  await expect(accountMenu(page).getByRole('link', { name: 'Налаштування' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(accountMenu(page)).toBeHidden();
  await expect(accountButton(page)).toBeFocused();
  // Leaving it with the keyboard closes it as well.
  await page.keyboard.press('Enter');
  await accountMenu(page).getByRole('button', { name: 'Вийти' }).focus();
  await page.keyboard.press('Tab');
  await expect(accountMenu(page)).toBeHidden();
  // Nobody without a role learns of the moderation.
  await openAccountMenu(page);
  await expect(accountMenu(page)).not.toContainText('Модерація');
  await accountMenu(page).getByRole('link', { name: 'Безпека' }).click();
  await expect(accountMenu(page)).toBeHidden();
  await expectSection(page, 'security');
  await openAccountMenu(page);
  await accountMenu(page).getByRole('button', { name: 'Вийти' }).click();
  await expectSignedOut(page);
  await expect(accountMenu(page)).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Aster');
});

test('while nobody looks the menu hides the person, and after a change of the account it shows the new one only', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster');
  const birch = await person(app, seed, 'Birch');
  const { page: other } = await open(birch);
  expect((await apiSend(other, 'POST', '/api/me/friend-requests', { to: aster.publicId })).status).toBe(201);
  const { page } = await open(aster);
  const personal = () => page.evaluate(() => ['.nv-ava .ava', '#bell b', '.tabs [data-incoming-requests]']
    .filter((selector) => { const el = document.querySelector(selector); return el && el.getClientRects().length && getComputedStyle(el).visibility === 'visible'; }));
  for (const address of ['/#/me/friends', '/#/marks']) {
    await page.goto(address);
    await expect(bellNumber(page)).toHaveText('1');
    await expect(friendsNumber(page)).toHaveText('1');
    await expect.poll(async () => (await personal()).length).toBe(3);
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    // Whatever asks for the session or the numbers waits: nothing may be shown before an answer.
    await page.route(/\/api\/(auth\/(me|session)|me\/)/, async (route) => { await held; await route.continue().catch(() => {}); });
    await setHidden(page, true);
    expect(await personal(), address).toEqual([]);
    await setHidden(page, false);
    await settle(page);
    expect(await personal(), address).toEqual([]);
    release();
    await expect.poll(async () => (await personal()).length, address).toBe(3);
    await page.unrouteAll({ behavior: 'wait' });
  }
  // Another person signs in in another tab while this one is hidden.
  const cedar = await person(app, seed, 'Cedar');
  await page.goto('/#/marks');
  await expect(accountName(page)).toHaveText('Aster');
  await setHidden(page, true);
  await page.context().addCookies([cookieFor(app, cedar)]);
  await page.evaluate(() => {
    window.mixed = [];
    const look = () => {
      const shown = !document.documentElement.classList.contains('nv-away');
      if (shown && document.querySelector('[data-account-name]')?.textContent === 'Aster') window.mixed.push('name');
      if (shown && document.querySelector('#bell b:not([hidden])')) window.mixed.push('number');
    };
    new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  await setHidden(page, false);
  await expect(accountName(page)).toHaveText('Cedar');
  await expect(bellNumber(page)).toBeHidden();
  await expect(friendsNumber(page)).toBeHidden();
  await expect(sectionRow(page)).toBeVisible();
  expect(await page.evaluate(() => window.mixed)).toEqual([]);
});

test('a session that ended under a page leads to the sign-in', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.goto('/#/me/friends');
  await expect(page.locator('.friends-panel')).toContainText('Поки немає друзів');
  await page.context().clearCookies();
  await setHidden(page, true);
  await setHidden(page, false);
  await expect(page).toHaveURL(/#\/auth\/login$/);
  await expect(bell(page)).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Aster');
});

test('a guest sees what a profile gives, a search and the way in, and asks the server for nothing personal', async ({ open }) => {
  const { page } = await open();
  const asked = [];
  page.on('request', (request) => { const { pathname } = new URL(request.url()); if (/^\/api\/(me|staff)\b/.test(pathname)) asked.push(pathname); });
  await page.goto('/');
  await expect(title(page)).toHaveText('Ваша статистика World of Tanks');
  await expect(title(page)).toHaveCount(1);
  await expect(field(page)).toHaveCount(1); // the one of the page, not a second one in the header
  await expect(page.locator('#app').getByRole('link', { name: 'Увійти' })).toHaveAttribute('href', '#/auth/login');
  await expect(sectionRow(page).getByRole('link')).toHaveCount(0);
  for (const [key, heading] of [['me', 'Ваші бої та статистика'], ['friends', 'Грайте разом із друзями']]) {
    await siteTab(page, key).click();
    await expect(title(page)).toHaveText(heading);
    await expect(page.locator('#app').getByRole('link', { name: 'Увійти' })).toBeVisible();
    await expect(page.locator('#app').getByRole('link', { name: 'Подивитись рейтинг без входу' })).toHaveAttribute('href', '#/');
  }
  await page.goto('/#/me/ratings/all');
  await expect(title(page)).toHaveText('Рейтинг друзів і всіх гравців');
  // Pages of an account explain nothing: they ask to sign in.
  for (const address of ['/#/me/settings', '/#/me/notifications', '/#/me/moderation', '/#/account']) {
    await page.goto(address);
    await expect(page, address).toHaveURL(/#\/auth\/login$/);
  }
  expect(asked).toEqual([]);
});

test('the open rating without battles offers a search and a sign-in instead of empty cards', async ({ app, seed, open }) => {
  app.db.prepare('UPDATE players SET active = 0').run();
  await openEmpty(await open(), 'Увійти');
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.goto('/#/ratings');
  await expect(title(page)).toHaveText('Інші гравці');
});
async function openEmpty({ page }, button) {
  await page.route('**/api/aggregate*', async (route) => {
    const answer = await route.fetch();
    const body = await answer.json();
    await route.fulfill({ response: answer, json: { ...body, players: [] } });
  });
  await page.route('**/api/players', async (route) => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, json: { ...(await answer.json()), players: [] } });
  });
  await page.goto('/');
  await expect(page.locator('.pcard')).toHaveCount(0);
  await expect(page.locator('#app').getByRole('link', { name: button }).first()).toBeVisible();
  await expect(field(page)).toBeVisible();
}

test('the search finds tanks at once, opens by a key and keeps a friend code to itself', async ({ app, seed, open }) => {
  const { page, context } = await open(await person(app, seed, 'Aster'));
  await page.goto('/#/marks');
  await expect(page.locator('#app')).not.toBeEmpty();
  // Pictures of reviews on the page of a tank.
  await context.route('https://i.ytimg.com/**', (route) => route.fulfill({ status: 404 }));
  const asked = [];
  page.on('request', (request) => asked.push(decodeURIComponent(request.url())));
  await page.locator('body').press('/');
  await expect(field(page)).toBeFocused();
  await field(page).fill('ис-7');
  await expect(found(page).first()).toContainText(/IS-7/);
  await expect(field(page)).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(found(page).first()).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/tank\/\d+$/);
  await expect(page.locator('#app')).toContainText('IS-7');
  await expect(field(page)).toHaveValue('');
  await expect(page.getByRole('listbox')).toHaveCount(0);

  // A code of a friend is never sent, only shown the way.
  asked.length = 0;
  for (const code of ['1a2b-3c4d-5e6f', '1a2b3c4d5e6f', '1a2b 3c4d 5e6f']) {
    await field(page).fill(code);
    await expect(found(page)).toHaveCount(1);
    await expect(found(page)).toContainText('Схоже на код друга');
    await page.waitForTimeout(400); // longer than the pause before a search
  }
  expect(asked.filter((url) => /1a2b/i.test(url))).toEqual([]);
  expect(context.external).toEqual([]);
  await found(page).click();
  await expect(page).toHaveURL(/#\/me\/friends\/find$/);

  await field(page).fill('Немає такого');
  await expect(page.locator('#find')).toContainText('Такого танка немає');
  await page.keyboard.press('Escape');
  await expect(field(page)).toHaveAttribute('aria-expanded', 'false');
});

test('a guest finds a recorded player from the first page', async ({ app, open }) => {
  const { nickname, account_id: id } = app.db.prepare('SELECT nickname, account_id FROM players WHERE active = 1').get();
  const { page } = await open();
  await page.goto('/');
  // The field of the header is there first and goes when the page has its own (the next test).
  await expect(page.locator('[data-find-here] input')).toBeVisible();
  await field(page).fill(nickname.slice(0, 3));
  await expect(found(page).first()).toContainText(nickname);
  await found(page).first().click();
  await expect(page).toHaveURL(new RegExp(`#/player/${id}$`));
  await expect(sectionRow(page).getByRole('link', { name: 'Записані бої' })).toHaveAttribute('aria-current', 'page');
  await sectionRow(page).getByRole('link', { name: 'За весь час' }).click();
  await expect(page).toHaveURL(new RegExp(`#/overall/${id}$`));
});

test('a nick typed before the first page is there moves into its search', async ({ app, open }) => {
  const { nickname } = app.db.prepare('SELECT nickname FROM players WHERE active = 1').get();
  const { page } = await open();
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/players', async (request) => { await held; await request.continue(); });
  await page.goto('/');
  await field(page).fill(nickname.slice(0, 3));
  release();
  await expect(page.locator('[data-find-here] input')).toHaveValue(nickname.slice(0, 3));
  await expect(page.locator('[data-find-here] input')).toBeFocused();
  await expect(found(page).first()).toContainText(nickname);
});

for (const [width, height] of [[1440, 900], [900, 900], [390, 844], [320, 640]]) {
  test(`the header, the menu and the search stay inside ${width} px and are easy to press`, async ({ app, seed, open }) => {
    const aster = await person(app, seed, 'Щ'.repeat(32), { games: 2 });
    befriend(app, aster, await person(app, seed, 'Birch'));
    const { page } = await open(aster);
    await page.setViewportSize({ width, height });
    for (const address of ['/#/me/overview', '/#/me/friends/find', '/#/me/ratings', '/#/marks', '/#/me/settings']) {
      await page.goto(address);
      await expect(page.locator('#app')).not.toBeEmpty();
      expect(await fits(page), address).toBe(true);
      await inReach(page, siteLinks(page).or(sectionRow(page).getByRole('link')));
      if (width <= 760) for (const link of await siteLinks(page).or(sectionRow(page).getByRole('link')).all()) expect((await link.boundingBox()).height).toBeGreaterThan(43.9);
    }
    await openAccountMenu(page);
    await inReach(page, accountMenu(page).locator('a, button'));
    for (const target of await accountMenu(page).locator('a, button').all()) expect((await target.boundingBox()).height).toBeGreaterThan(43.9);
    expect(await fits(page)).toBe(true);
    await page.keyboard.press('Escape');
    if (width <= 1100) {
      await page.getByRole('button', { name: 'Знайти гравця або танк' }).click();
      await expect(field(page)).toBeFocused();
    } else await field(page).focus();
    await field(page).fill('ис-');
    await expect(found(page).first()).toBeVisible();
    await inReach(page, found(page));
    expect(await fits(page)).toBe(true);
    if (width > 1100) return;
    await page.getByRole('button', { name: 'Закрити пошук' }).click();
    await expect(page.getByRole('button', { name: 'Знайти гравця або танк' })).toBeFocused();
    await expect(accountButton(page)).toBeVisible();
  });
}

test('a section stays chosen for the game of the address', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { games: 2 });
  const { page } = await open(aster);
  const second = nextGame;
  await page.goto('/#/me/battles/' + second);
  await expectSection(page, 'battles');
  await openSection(page, 'stats');
  await expect(page).toHaveURL(new RegExp(`#/me/stats/${second}$`));
});
