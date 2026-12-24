// The block «Запросити в TankPulse» and the page of an invitation (Phase 08.4).
import { randomBytes } from 'node:crypto';
import { test, expect } from './fixtures.mjs';
import {
  PASSWORD, apiGet, apiSend, befriend, cookieFor, count, extraSession, fits, inReach, recordMotion, registerByEmail, setHidden,
  holdEnter, readAll, setProfile, still, viaProvider, widerText,
} from './support/helpers.mjs';

const KEY = 'tankpulse-invite';
const DAY = 86400;
const WIDTHS = [1440, 1080, 800, 761, 390, 320];

const block = (page) => page.locator('[data-invite]');
const link = (page) => block(page).getByLabel('Ваше посилання');
const press = (page, name) => block(page).getByRole('button', { name, exact: true }).click();
const friendsSaid = (page) => page.locator('.friends-feedback');
const friendsAlert = (page) => page.locator('[data-friends-alert]');
const joined = (page) => block(page).locator('.tag');
const view = (page) => page.locator('.me-view[data-section="invite"]');
const who = (page) => view(page).locator('li[data-friends-row]');
const acts = (page) => view(page).locator('[data-invite-acts]');
const button = (page, name) => view(page).getByRole('button', { name, exact: true });
const said = (page) => view(page).locator('.me-feedback');
const alert = (page) => view(page).locator('[data-friends-alert]');
const dead = (page) => expect(view(page)).toContainText('Запрошення не діє');
const JOIN = 'Запит за запрошенням';
const PLAIN = 'Лише запит у друзі';
const SEND = 'Надіслати запит у друзі';

const stored = (page) => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)), KEY);
const refocus = (page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));
const lose = async (request) => { await request.fetch(); await request.abort('connectionreset'); };
const refuse = (status, error) => (request) => request.fulfill({ status, json: { error } });
// Only the requests of one method are answered by `answer`, the others go on as they are.
const on = (page, pattern, method, answer) => page.route(pattern, (request) => (request.request().method() === method ? answer(request) : request.fallback()));
// Holds the answers until released; the server has done its work by then.
async function hold(page, pattern, method) {
  const held = [];
  await on(page, pattern, method, async (request) => {
    const response = await request.fetch();
    held.push(() => request.fulfill({ response }));
  });
  return { count: () => held.length, release: async () => { for (const send of held.splice(0)) await send(); } };
}

const code = () => randomBytes(16).toString('base64url');
const age = (app, user, days) => app.db.prepare('UPDATE users SET created_at = created_at - ? WHERE id = ?').run(days * DAY, user.userId);
const giveLink = (app, user, value = code()) => {
  app.db.prepare(`INSERT INTO invite_links(user_id, code, created_at) VALUES (?, ?, unixepoch())
    ON CONFLICT(user_id) DO UPDATE SET code = excluded.code`).run(user.userId, value);
  return value;
};
const joins = (app) => count(app, 'SELECT count(*) n FROM invite_joins');
const pairs = (app) => count(app, 'SELECT count(*) n FROM friendships');

// Somebody with a link, old enough for a new profile to be younger.
async function inviter(app, seed, name = 'Lev Bronia') {
  const user = await seed({ google: 'invite-host-' + ++game });
  setProfile(app, user, { name });
  age(app, user, 40);
  return { user, name, code: giveLink(app, user) };
}
let game = 0;
test.beforeEach(() => { game = 7400; });
// A signed-in person: named and with a game of their own unless told otherwise.
async function person(app, seed, open, name, { linked = true, named = true, days = 0 } = {}) {
  const user = await seed({ google: 'invite-' + name, games: linked ? [++game] : [] });
  if (named) setProfile(app, user, { name });
  if (days) age(app, user, days);
  const { page, context } = await open(user);
  return { user, page, context };
}
const visit = async (page, value) => {
  await page.goto('/#/invite/' + value);
  await expect(page.locator('.me-view[data-section="invite"], .auth').first()).toBeVisible();
};

// ----------------------------------------------------------------- the block

test('the link is off, then created, copied, replaced after a question and switched off', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster');
  await a.context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const posts = [];
  a.page.on('request', (r) => { if (r.url().endsWith('/api/me/invites/link')) posts.push(r.method()); });
  await a.page.goto('/#/me/friends');
  await a.page.getByRole('tab', { name: 'Знайти' }).click();
  await expect(block(a.page).getByRole('button', { name: 'Створити посилання' })).toBeVisible();
  await expect(link(a.page)).toHaveCount(0);
  await expect(block(a.page)).toContainText('Листів-запрошень поки не надсилаємо. Передайте посилання самі');
  await expect(joined(a.page)).toHaveCount(0);

  await block(a.page).getByRole('button', { name: 'Створити посилання' }).dblclick();
  await expect(friendsSaid(a.page)).toHaveText('Посилання створено');
  const first = await link(a.page).inputValue();
  expect(first).toMatch(new RegExp(`^${app.origin}/#/invite/[A-Za-z0-9_-]{22}$`));
  expect(posts).toEqual(['POST']);
  await expect(link(a.page)).toHaveAttribute('readonly');

  await press(a.page, 'Копіювати');
  await expect(friendsSaid(a.page)).toHaveText('Посилання скопійовано');
  expect(await a.page.evaluate(() => navigator.clipboard.readText())).toBe(first);

  // Asked first, and a double click does not answer the question for the person.
  await block(a.page).getByRole('button', { name: 'Нове посилання' }).dblclick();
  await expect(block(a.page)).toContainText('Старе посилання одразу перестане діяти.');
  expect(posts).toEqual(['POST']);
  await press(a.page, 'Назад');
  await expect(block(a.page).getByRole('button', { name: 'Нове посилання' })).toBeFocused();
  await a.page.keyboard.press('Enter');
  await expect(block(a.page).getByRole('button', { name: 'Підтвердити' })).toBeFocused();
  await press(a.page, 'Назад');
  await expect(link(a.page)).toHaveValue(first);
  await press(a.page, 'Нове посилання');
  await press(a.page, 'Підтвердити');
  await expect(friendsSaid(a.page)).toHaveText('Посилання замінено');
  await expect(link(a.page)).not.toHaveValue(first);
  expect(posts).toEqual(['POST', 'POST']);

  await press(a.page, 'Вимкнути');
  await expect(block(a.page)).toContainText('Старе посилання перестане діяти назавжди.');
  await press(a.page, 'Підтвердити');
  await expect(friendsSaid(a.page)).toHaveText('Посилання вимкнено');
  await expect(link(a.page)).toHaveCount(0);
  await expect(block(a.page).getByRole('button', { name: 'Створити посилання' })).toBeFocused();
  expect(count(app, 'SELECT count(*) n FROM invite_links')).toBe(0);
});

test('a hidden profile and closed requests are said beside the link, and follow the saved settings', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster');
  giveLink(app, a.user);
  await a.page.goto('/#/me/friends');
  await a.page.getByRole('tab', { name: 'Знайти' }).click();
  await expect(link(a.page)).toBeVisible();
  await expect(block(a.page).locator('.me-note')).toHaveCount(0);
  const discovery = a.page.getByLabel('Хто може знайти мене', { exact: true });
  const policy = a.page.getByLabel('Хто може надсилати запити', { exact: true });
  const save = () => a.page.getByRole('button', { name: 'Зберегти', exact: true }).click();

  await discovery.selectOption('hidden');
  await save();
  await expect(block(a.page)).toContainText('Посилання зараз не діє: у «Соціальній приватності» для «Хто може знайти мене» вибрано «Ніхто».');
  await block(a.page).getByRole('button', { name: 'Змінити' }).click();
  await expect(discovery).toBeFocused();
  await discovery.selectOption('code');
  await policy.selectOption('nobody');
  await save();
  await expect(block(a.page)).toContainText('Посилання відкривається, але запит за ним не надіслати');
  await block(a.page).getByRole('button', { name: 'Змінити' }).click();
  await expect(policy).toBeFocused();
  await press(a.page, 'Вимкнути');
  await press(a.page, 'Підтвердити');
  await expect(block(a.page)).toContainText('За посиланням запит не надіслати');
  await policy.selectOption('everyone');
  await save();
  await expect(block(a.page).locator('.me-note')).toHaveCount(0);
});

test('two tabs: what one changes the other shows on return', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster');
  giveLink(app, a.user);
  const other = await a.context.newPage();
  for (const page of [a.page, other]) {
    await page.goto('/#/me/friends');
    await page.getByRole('tab', { name: 'Знайти' }).click();
    await expect(link(page)).toBeVisible();
  }
  const first = await link(a.page).inputValue();
  await press(a.page, 'Нове посилання');
  await press(a.page, 'Підтвердити');
  await expect(link(a.page)).not.toHaveValue(first);
  const second = await link(a.page).inputValue();
  await refocus(other);
  await expect(link(other)).toHaveValue(second);
  await press(other, 'Вимкнути');
  await press(other, 'Підтвердити');
  await refocus(a.page);
  await expect(block(a.page).getByRole('button', { name: 'Створити посилання' })).toBeVisible();
});

test('a lost answer is checked with the server, a refusal is said, a change goes on after leaving', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster');
  await a.page.goto('/#/me/friends');
  await a.page.getByRole('tab', { name: 'Знайти' }).click();
  const create = block(a.page).getByRole('button', { name: 'Створити посилання' });
  await expect(create).toBeVisible();

  await on(a.page, '**/api/me/invites/link', 'POST', refuse(503, 'unavailable'));
  await create.click();
  await expect(friendsAlert(a.page)).toContainText('Не вдалося виконати запит');
  await expect(create).toBeEnabled();
  await a.page.unroute('**/api/me/invites/link');
  await on(a.page, '**/api/me/invites/link', 'POST', refuse(429, 'rate_limited'));
  await create.click();
  await expect(friendsAlert(a.page)).toContainText('Забагато спроб');
  await a.page.unroute('**/api/me/invites/link');

  await on(a.page, '**/api/me/invites/link', 'POST', lose);
  await create.click();
  await expect(friendsSaid(a.page)).toHaveText('Посилання створено');
  await expect(friendsAlert(a.page)).toBeEmpty();
  const first = await link(a.page).inputValue();
  await press(a.page, 'Нове посилання');
  await press(a.page, 'Підтвердити');
  await expect(friendsSaid(a.page)).toHaveText('Посилання замінено');
  await expect(link(a.page)).not.toHaveValue(first);
  await a.page.unroute('**/api/me/invites/link');
  await on(a.page, '**/api/me/invites/link', 'DELETE', lose);
  await press(a.page, 'Вимкнути');
  await press(a.page, 'Підтвердити');
  await expect(friendsSaid(a.page)).toHaveText('Посилання вимкнено');
  await a.page.unroute('**/api/me/invites/link');

  // Left in the middle: the server has done it, and the block says so on the next visit.
  const held = await hold(a.page, '**/api/me/invites/link', 'POST');
  await create.click();
  await expect.poll(held.count).toBe(1);
  await a.page.goto('/#/me/settings');
  await held.release();
  await a.page.goto('/#/me/friends');
  await a.page.getByRole('tab', { name: 'Знайти' }).click();
  await expect(link(a.page)).toBeVisible();
});

test('a late answer of the block brings nothing old back', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster');
  await a.page.goto('/#/me/friends');
  const held = [];
  await on(a.page, '**/api/me/invites', 'GET', async (request) => {
    const response = await request.fetch();
    if (held.length) return request.fulfill({ response });
    held.push(() => request.fulfill({ response }));
  });
  await a.page.getByRole('tab', { name: 'Знайти' }).click();
  await expect.poll(() => held.length).toBe(1);
  // The tab is opened anew: its own reading finds the link, the held one still says «off».
  giveLink(app, a.user);
  await a.page.getByRole('tab', { name: 'Заблоковані' }).click();
  await a.page.getByRole('tab', { name: 'Знайти' }).click();
  await expect(link(a.page)).toBeVisible();
  const done = a.page.waitForResponse('**/api/me/invites');
  await held[0]();
  await (await done).finished();
  await expect(link(a.page)).toBeVisible();
});

// ----------------------------------------------------------- before a sign-in

test('before a sign-in the page is the same for a good, a bad and a hostile code, and asks nothing about it', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const { page } = await open();
  const requests = [];
  page.on('request', (r) => requests.push(r.url() + (r.postData() ?? '') + JSON.stringify(r.headers())));
  const hostile = '<img src=x onerror=window.pwned=1>';
  const shown = [];
  for (const value of [host.code, 'A'.repeat(22), 'short', encodeURIComponent(hostile), `${host.code}/more`]) {
    // Another page first: a change of the hash alone does not load anything anew.
    await page.goto('/#/auth/login');
    await visit(page, value);
    await expect(page.getByRole('heading', { name: 'Запрошення до TankPulse' })).toBeVisible();
    shown.push(await page.locator('#app').innerHTML());
    const entry = await stored(page);
    expect(entry.code).toBe(/^[A-Za-z0-9_-]{22}$/.test(value) ? value : '-');
    expect(entry.user).toBeNull();
    expect(await page.title()).not.toContain(value);
  }
  expect(new Set(shown).size).toBe(1);
  expect(shown[0]).not.toContain(host.name);
  await expect(page.locator('.auth')).toContainText('Гравець TankPulse запрошує вас.');
  await expect(page.locator('.auth-providers button')).toHaveText(['Google', 'Wargaming (EU)']);
  await expect(page.locator('.auth a[href="#/auth/login"]')).toBeVisible();
  expect(requests.filter((text) => text.includes(host.code) || text.includes('invites'))).toEqual([]);
  expect(await page.evaluate(() => window.pwned)).toBeUndefined();
});

test('only the sign-in ways that this server has are offered', async ({ app, open }) => {
  const { GOOGLE_CLIENT_ID } = app.env;
  app.env.GOOGLE_CLIENT_ID = '';
  try {
    const { page } = await open();
    await visit(page, code());
    await expect(page.locator('.auth-providers button')).toHaveText(['Wargaming (EU)']);
  } finally {
    app.env.GOOGLE_CLIENT_ID = GOOGLE_CLIENT_ID;
  }
});

// The code must be in no address, header or body of anything but the two calls that are about it.
function watch(page) {
  const seen = [];
  page.on('request', async (r) => seen.push({ url: r.url(), headers: JSON.stringify(await r.allHeaders().catch(() => ({}))), body: r.postData() ?? '' }));
  return (value) => seen.filter(({ url, headers, body }) => [url, headers, body].some((text) => text.includes(value)))
    .map(({ url }) => new URL(url).pathname);
}

test('the invitation opens by itself after a sign-in with Google, once', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const { page } = await open();
  const leaked = watch(page);
  await visit(page, host.code);
  app.state.googleClaims = { sub: 'invite-new' };
  await page.locator('.auth').getByRole('button', { name: 'Google', exact: true }).click();
  await expect(who(page)).toContainText(host.name);
  await expect(page).toHaveURL(new RegExp(`#/invite/${host.code}$`));
  expect(await stored(page)).toBeNull();
  // A new profile has neither a name nor a game.
  await expect(view(page).getByRole('link', { name: 'Задати ім’я профілю' })).toBeVisible();
  await expect(view(page).getByRole('link', { name: 'прив’язати WG-акаунт' })).toBeVisible();
  await expect(button(page, JOIN)).toHaveCount(0);
  expect(new Set(leaked(host.code))).toEqual(new Set(['/api/me/invites/open']));
  await page.goto('/#/auth/result/signed_in');
  await expect(page.locator('.auth')).toContainText('Ви увійшли.');
  await expect(page).toHaveURL(/#\/auth\/result\/signed_in$/);
});

test('a sign-in with Wargaming returns to the invitation', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const { page } = await open();
  await visit(page, host.code);
  app.state.wgAccount = 7301;
  app.state.nickname = 'PNovyk';
  app.world.add(7301);
  await page.locator('.auth').getByRole('button', { name: 'Wargaming (EU)' }).click();
  await expect(who(page)).toContainText(host.name);
  // The first game has given the profile its name, so both ways of a new player are open.
  await expect(button(page, JOIN)).toBeVisible();
  await expect(button(page, PLAIN)).toBeVisible();
});

test('a sign-in with a password returns to the invitation', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const { page, context } = await open();
  await registerByEmail(page, app, 'guest@example.test');
  await context.clearCookies();
  await page.goto('/#/');
  await page.reload();
  const leaked = watch(page);
  await visit(page, host.code);
  await page.locator('.auth a[href="#/auth/login"]').click();
  await page.getByLabel('Пошта').fill('guest@example.test');
  await page.getByLabel('Пароль', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Увійти', exact: true }).click();
  await expect(who(page)).toContainText(host.name);
  expect(await stored(page)).toBeNull();
  expect(new Set(leaked(host.code))).toEqual(new Set(['/api/me/invites/open']));
});

test('a cancelled sign-in keeps the invitation, walking away drops it', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const { page } = await open();
  app.provider.google.mode = 'cancel';
  await visit(page, host.code);
  await page.locator('.auth').getByRole('button', { name: 'Google', exact: true }).click();
  await expect(page.locator('.auth')).toContainText('Вхід скасовано.');
  expect((await stored(page)).code).toBe(host.code);
  app.provider.google.mode = 'approve';
  app.state.googleClaims = { sub: 'invite-walk' };
  await page.goto('/#/overall');
  await expect.poll(() => stored(page)).toBeNull();
  await viaProvider(page, app, 'google', { sub: 'invite-walk' });
  await expect(page.locator('.auth')).toContainText('Профіль створено, ви увійшли.');
  await expect(view(page)).toHaveCount(0);
});

test('an old code does not open after a sign-in', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const { page } = await open();
  await visit(page, host.code);
  await page.evaluate((key) => {
    const entry = JSON.parse(sessionStorage.getItem(key));
    sessionStorage.setItem(key, JSON.stringify({ ...entry, at: Date.now() - 31 * 60_000 }));
  }, KEY);
  app.state.googleClaims = { sub: 'invite-late' };
  await page.locator('.auth').getByRole('button', { name: 'Google', exact: true }).click();
  await expect(page.locator('.auth')).toContainText('Профіль створено, ви увійшли.');
  expect(await stored(page)).toBeNull();
});

test('with a blocked storage the page says to open the link again, and the sign-in still works', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const { page } = await open();
  await page.addInitScript(() => {
    Object.defineProperty(window, 'sessionStorage', { configurable: true, get() { throw new DOMException('blocked', 'SecurityError'); } });
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await visit(page, host.code);
  await expect(page.locator('.auth')).toContainText('відкрийте посилання ще раз');
  app.state.googleClaims = { sub: 'invite-blocked' };
  await page.locator('.auth').getByRole('button', { name: 'Google', exact: true }).click();
  await expect(page.locator('.auth')).toContainText('Профіль створено, ви увійшли.');
  await visit(page, host.code);
  await expect(who(page)).toContainText(host.name);
  expect(errors).toEqual([]);
});

test('a wrong form shows «не діє» after a sign-in and is never sent', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster');
  const sent = [];
  a.page.on('request', (r) => { if (r.url().includes('/invites')) sent.push(r.url()); });
  for (const value of ['short', 'x'.repeat(23), encodeURIComponent('"><img src=x onerror=window.pwned=1>'), '']) {
    await visit(a.page, value);
    await dead(a.page);
    await expect(view(a.page).getByRole('link', { name: 'До друзів' })).toBeVisible();
  }
  expect(sent).toEqual([]);
  expect(await a.page.evaluate(() => window.pwned)).toBeUndefined();
});

// ------------------------------------------------------------ after a sign-in

test('one press sends one notification to the inviter and the number in their block grows', async ({ app, seed, open }) => {
  const host = await person(app, seed, open, 'Aster', { days: 40 });
  const value = giveLink(app, host.user);
  await host.page.goto('/#/me/friends');
  await host.page.getByRole('tab', { name: 'Знайти' }).click();
  await expect(link(host.page)).toBeVisible();
  const guest = await person(app, seed, open, 'Novyk');
  await visit(guest.page, value);
  await expect(acts(guest.page).getByRole('button')).toHaveText([JOIN, PLAIN]);
  const posts = [];
  guest.page.on('request', (r) => { if (r.url().endsWith('/api/me/friend-requests')) posts.push(r.postDataJSON()); });
  await button(guest.page, JOIN).dblclick();
  await expect(said(guest.page)).toHaveText('Запит надіслано');
  await expect(who(guest.page)).toContainText('Очікує відповіді');
  await expect(who(guest.page)).toBeFocused();
  await expect(acts(guest.page).getByRole('button')).toHaveText(['Скасувати запит']);
  expect(posts).toEqual([{ to: host.user.publicId, invite: value }]);
  expect(joins(app)).toBe(1);

  await refocus(host.page);
  await expect(host.page.locator('#bell b')).toHaveText('1');
  await expect(joined(host.page)).toHaveText('Прийшли за запрошенням: 1');
  const { items } = (await apiGet(host.page, '/api/me/notifications')).body;
  expect(items.map((item) => item.kind)).toEqual(['invite_joined']);
});

test('«Лише запит у друзі» records no join', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const guest = await person(app, seed, open, 'Novyk');
  await visit(guest.page, host.code);
  await button(guest.page, PLAIN).click();
  await expect(said(guest.page)).toHaveText('Запит надіслано');
  expect(joins(app)).toBe(0);
  expect(pairs(app)).toBe(1);
  // Taken back, the offer of a join returns as the server says.
  await button(guest.page, 'Скасувати запит').click();
  await expect(said(guest.page)).toHaveText('Запит скасовано');
  await expect(acts(guest.page).getByRole('button')).toHaveText([JOIN, PLAIN]);
});

test('an old profile gets only the ordinary request; the own link, a friend and a block are told apart', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const old = await person(app, seed, open, 'Davnii', { days: 30 });
  await visit(old.page, host.code);
  await expect(acts(old.page).getByRole('button')).toHaveText([SEND]);
  await expect(view(old.page)).not.toContainText(JOIN);
  await expect(view(old.page)).toContainText('Запит у друзі ще мають прийняти');

  const own = await open(await extraSession(app, host.user));
  await visit(own.page, host.code);
  await expect(view(own.page)).toContainText('Це ваше посилання. Так його бачать інші після входу');
  await expect(view(own.page).getByRole('button')).toHaveCount(0);

  const friend = await person(app, seed, open, 'Druh');
  befriend(app, friend.user, host.user);
  await visit(friend.page, host.code);
  await expect(view(friend.page)).toContainText('Ви вже друзі');
  await expect(view(friend.page)).not.toContainText('Що буде далі');
  await expect(who(friend.page).getByRole('link')).toHaveAttribute('href', `#/me/friends/${host.user.publicId}`);
  await view(friend.page).getByLabel(`Інші дії — ${host.name}`).click();
  await button(friend.page, `Видалити — ${host.name}`).click();
  await button(friend.page, 'Підтвердити').click();
  await expect(said(friend.page)).toHaveText('Видалено з друзів');
  await expect(who(friend.page)).toContainText('Гравець TankPulse');

  await view(friend.page).getByLabel(`Інші дії — ${host.name}`).click();
  await button(friend.page, `Заблокувати — ${host.name}`).click();
  await button(friend.page, 'Підтвердити').click();
  await expect(said(friend.page)).toHaveText('Профіль заблоковано');
  await expect(view(friend.page)).toContainText('Ви заблокували цей профіль');
  await expect(view(friend.page)).not.toContainText(JOIN);
  await button(friend.page, 'Розблокувати').click();
  await expect(said(friend.page)).toHaveText('Профіль розблоковано');
  await expect(button(friend.page, JOIN)).toBeVisible();
});

test('a waiting request: the own one can be taken back, the one of the inviter accepted with a join or without', async ({ app, seed, open }) => {
  const host = await person(app, seed, open, 'Aster', { days: 40 });
  await host.page.goto('/#/me/settings');
  const value = giveLink(app, host.user);
  const ask = (to) => apiSend(host.page, 'POST', '/api/me/friend-requests', { to: to.user.publicId });
  const first = await person(app, seed, open, 'First');
  await ask(first);
  await visit(first.page, value);
  await expect(who(first.page)).toContainText('Запит до вас');
  await expect(acts(first.page).getByRole('button')).toHaveText(['Прийняти за запрошенням', 'Лише прийняти', 'Відхилити']);
  await button(first.page, 'Лише прийняти').click();
  await expect(said(first.page)).toHaveText('Додано в друзі');
  expect(joins(app)).toBe(0);
  await expect(view(first.page)).toContainText('Ви вже друзі');

  const second = await person(app, seed, open, 'Second');
  await ask(second);
  await visit(second.page, value);
  await button(second.page, 'Прийняти за запрошенням').click();
  await expect(said(second.page)).toHaveText('Додано в друзі');
  expect(joins(app)).toBe(1);

  const nameless = await person(app, seed, open, 'Nameless', { days: 30, named: false });
  await ask(nameless);
  await visit(nameless.page, value);
  await expect(acts(nameless.page).getByRole('button')).toHaveText(['Прийняти', 'Відхилити']);
  await expect(view(nameless.page).getByRole('link', { name: 'Задати ім’я профілю' })).toHaveCount(0);

  const third = await person(app, seed, open, 'Third', { days: 30 });
  await ask(third);
  await visit(third.page, value);
  await expect(acts(third.page).getByRole('button')).toHaveText(['Прийняти', 'Відхилити']);
  await button(third.page, 'Відхилити').click();
  await expect(said(third.page)).toHaveText('Запит прибрано');
});

test('a link that stopped working, a hidden profile and closed requests', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const guest = await person(app, seed, open, 'Novyk');
  await visit(guest.page, host.code);
  await expect(button(guest.page, JOIN)).toBeVisible();
  // Replaced after the page was opened.
  const next = giveLink(app, host.user);
  await button(guest.page, JOIN).click();
  await dead(guest.page);
  await expect(view(guest.page).getByRole('link', { name: 'До друзів' })).toBeFocused();
  expect(pairs(app)).toBe(0);

  app.db.prepare("UPDATE user_social_settings SET discoverability = 'hidden' WHERE user_id = ?").run(host.user.userId);
  await visit(guest.page, next);
  await dead(guest.page);
  app.db.prepare("UPDATE user_social_settings SET discoverability = 'code', request_policy = 'nobody' WHERE user_id = ?").run(host.user.userId);
  await guest.page.reload();
  await button(guest.page, JOIN).click();
  await expect(alert(guest.page)).toContainText('Зараз цей запит надіслати не можна');
  await expect(button(guest.page, JOIN)).toBeEnabled();
});

test('not new and no game after the page was opened are said with what can be done', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const guest = await person(app, seed, open, 'Novyk');
  await visit(guest.page, host.code);
  await expect(button(guest.page, JOIN)).toBeVisible();
  age(app, guest.user, 20);
  await button(guest.page, JOIN).click();
  await expect(said(guest.page)).toContainText('лише нові гравці');
  await expect(acts(guest.page).getByRole('button')).toHaveText([SEND]);
  await expect(view(guest.page).locator('.me-note').first()).toContainText('Спробуйте звичайний запит у друзі');
  expect(pairs(app)).toBe(0);

  const bare = await person(app, seed, open, 'Holyi');
  await visit(bare.page, host.code);
  await expect(button(bare.page, JOIN)).toBeVisible();
  app.db.prepare('DELETE FROM game_accounts WHERE user_id = ?').run(bare.user.userId);
  await button(bare.page, JOIN).click();
  await expect(said(bare.page)).toContainText('прив’яжіть WG-акаунт');
  await expect(view(bare.page).getByRole('link', { name: 'прив’яжіть WG-акаунт' })).toBeVisible();
  await expect(acts(bare.page).getByRole('button')).toHaveText([SEND]);
});

test('the other refusals are said in plain words and leave the buttons', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const guest = await person(app, seed, open, 'Novyk');
  await visit(guest.page, host.code);
  for (const [status, error, words] of [
    [409, 'friend_limit', 'Ви досягли ліміту друзів'], [409, 'outgoing_limit', 'Ви досягли ліміту вихідних запитів'],
    [429, 'rate_limited', 'Забагато спроб'], [409, 'request_unavailable', 'Зараз цей запит надіслати не можна'],
    [503, 'unavailable', 'Не вдалося виконати запит'],
  ]) {
    await on(guest.page, '**/api/me/friend-requests', 'POST', refuse(status, error));
    await button(guest.page, JOIN).click();
    await expect(alert(guest.page)).toContainText(words);
    await expect(button(guest.page, JOIN)).toBeEnabled();
    await guest.page.unroute('**/api/me/friend-requests');
  }
  await on(guest.page, '**/api/me/friend-requests', 'POST', refuse(409, 'profile_name_required'));
  await button(guest.page, JOIN).click();
  await expect(view(guest.page).getByRole('link', { name: 'Задати ім’я профілю' })).toBeVisible();
  await expect(said(guest.page)).toContainText('задайте ім’я профілю');
});

test('a lost answer of the request shows what the server has, a late one brings nothing back', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const guest = await person(app, seed, open, 'Novyk');
  await visit(guest.page, host.code);
  await on(guest.page, '**/api/me/friend-requests', 'POST', lose);
  await button(guest.page, JOIN).click();
  await expect(said(guest.page)).toHaveText('Запит надіслано');
  await expect(alert(guest.page)).toBeEmpty();
  await expect(acts(guest.page).getByRole('button')).toHaveText(['Скасувати запит']);
  expect(joins(app)).toBe(1);

  const second = await person(app, seed, open, 'Second');
  await visit(second.page, host.code);
  const held = await hold(second.page, '**/api/me/friend-requests', 'POST');
  await button(second.page, JOIN).click();
  await expect.poll(held.count).toBe(1);
  await second.page.goto('/#/me/settings');
  await held.release();
  await expect(second.page.locator('[data-privacy]')).toBeVisible();
  await expect(view(second.page)).toHaveCount(0);
  expect(joins(app)).toBe(2);
});

test('a late card of another link does not replace the one on screen', async ({ app, seed, open }) => {
  const first = await inviter(app, seed, 'Pershyi');
  const second = await inviter(app, seed, 'Druhyi');
  const guest = await person(app, seed, open, 'Novyk');
  const held = [];
  await on(guest.page, '**/api/me/invites/open', 'POST', async (request) => {
    const response = await request.fetch();
    if (held.length) return request.fulfill({ response });
    held.push(() => request.fulfill({ response }).catch(() => {}));
  });
  await guest.page.goto('/#/invite/' + first.code);
  await expect.poll(() => held.length).toBe(1);
  await visit(guest.page, second.code);
  await expect(who(guest.page)).toContainText('Druhyi');
  await held[0]();
  await expect(who(guest.page)).toContainText('Druhyi');
  await expect(view(guest.page)).not.toContainText('Pershyi');
  await expect(view(guest.page)).toHaveCount(1);
});

test('the invitation itself may fail to open and be tried again', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const guest = await person(app, seed, open, 'Novyk');
  await on(guest.page, '**/api/me/invites/open', 'POST', refuse(429, 'rate_limited'));
  await visit(guest.page, host.code);
  await expect(view(guest.page)).toContainText('Забагато спроб');
  await guest.page.unroute('**/api/me/invites/open');
  await view(guest.page).getByRole('button', { name: 'Спробувати ще раз' }).click();
  await expect(who(guest.page)).toContainText(host.name);
  await expect(who(guest.page)).toBeFocused();
});

test('an ended session turns the page into the one before a sign-in, with the code waiting', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const guest = await person(app, seed, open, 'Novyk');
  await visit(guest.page, host.code);
  // Ends only after the card is there, else the reading of the card already meets no session.
  await expect(button(guest.page, JOIN)).toBeVisible();
  app.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(guest.user.userId);
  await button(guest.page, JOIN).click();
  await expect(guest.page.locator('.auth')).toContainText('Гравець TankPulse запрошує вас.');
  await expect(guest.page.locator('#bell')).toHaveCount(0);
  expect((await stored(guest.page)).code).toBe(host.code);
});

test('a person without a name sets one and is led back', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const guest = await person(app, seed, open, 'Novyk', { named: false, linked: false });
  await visit(guest.page, host.code);
  await view(guest.page).getByRole('link', { name: 'Задати ім’я профілю' }).click();
  await expect(guest.page.getByRole('link', { name: 'До запрошення' })).toBeVisible();
  expect((await stored(guest.page)).back).toBe('name');
  await guest.page.locator('[data-profile] input[name="display_name"]').fill('Novyk');
  await guest.page.getByRole('button', { name: 'Зберегти профіль' }).click();
  await expect(who(guest.page)).toContainText(host.name);
  await expect(button(guest.page, SEND)).toBeVisible();
  expect(await stored(guest.page)).toBeNull();
});

test('a person without a game links one with Wargaming and is led back', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const guest = await person(app, seed, open, 'Novyk', { linked: false });
  await visit(guest.page, host.code);
  await expect(acts(guest.page).getByRole('button')).toHaveText([SEND]);
  await view(guest.page).getByRole('link', { name: 'прив’яжіть WG-акаунт' }).click();
  await expect(guest.page.getByRole('link', { name: 'До запрошення' })).toBeVisible();
  app.state.wgAccount = 7302;
  app.state.nickname = 'PNovyk';
  app.world.add(7302);
  await guest.page.getByRole('button', { name: 'Додати WG-акаунт' }).first().click();
  await expect(who(guest.page)).toContainText(host.name);
  await expect(button(guest.page, JOIN)).toBeVisible();
  expect(await stored(guest.page)).toBeNull();
});

test('the way back waits for the same person only, and ends when they walk on', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const guest = await person(app, seed, open, 'Novyk', { named: false, linked: false });
  await visit(guest.page, host.code);
  await view(guest.page).getByRole('link', { name: 'Задати ім’я профілю' }).click();
  await expect(guest.page.getByRole('link', { name: 'До запрошення' })).toBeVisible();
  // They sign out, and somebody else signs in in the same tab.
  await guest.page.goto('/#/me/security');
  await expect.poll(() => stored(guest.page)).toBeNull();
  await guest.page.goto('/#/me/settings');
  await visit(guest.page, host.code);
  await view(guest.page).getByRole('link', { name: 'Задати ім’я профілю' }).click();
  await expect(guest.page.getByRole('link', { name: 'До запрошення' })).toBeVisible();
  await guest.page.goto('/#/me/security');
  await guest.page.getByRole('button', { name: 'Вийти', exact: true }).click();
  await expect(guest.page).toHaveURL(/#\/auth\/login$/);
  await viaProvider(guest.page, app, 'google', { sub: 'invite-somebody' });
  await expect(guest.page.locator('.auth')).toContainText('Профіль створено, ви увійшли.');
  await guest.page.goto('/#/me/settings');
  await expect(guest.page.locator('[data-profile]')).toBeVisible();
  await expect(guest.page.getByRole('link', { name: 'До запрошення' })).toHaveCount(0);
  expect(await stored(guest.page)).toBeNull();
});

test('the way back is not shown to a person who did not leave the invitation', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const guest = await person(app, seed, open, 'Novyk', { named: false, linked: false });
  const other = await seed({ google: 'invite-swapped' });
  await visit(guest.page, host.code);
  await view(guest.page).getByRole('link', { name: 'Задати ім’я профілю' }).click();
  await expect(guest.page.getByRole('link', { name: 'До запрошення' })).toBeVisible();
  // The tab is loaded again under another session, without a sign-out in it.
  await guest.context.addCookies([cookieFor(app, other)]);
  await guest.page.reload();
  await expect(guest.page.locator('[data-profile]')).toBeVisible();
  await expect.poll(() => stored(guest.page)).toBeNull();
  await expect(guest.page.getByRole('link', { name: 'До запрошення' })).toHaveCount(0);
});

test('the way back leads to the invitation and leaves nothing waiting', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const guest = await person(app, seed, open, 'Novyk', { linked: false });
  await visit(guest.page, host.code);
  await view(guest.page).getByRole('link', { name: 'прив’яжіть WG-акаунт' }).click();
  await guest.page.getByRole('link', { name: 'До запрошення' }).click();
  await expect(who(guest.page)).toContainText(host.name);
  expect(await stored(guest.page)).toBeNull();
});

test('a password sign-in keeps the invitation also where the storage is blocked', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const { page, context } = await open();
  await registerByEmail(page, app, 'blocked@example.test');
  await context.clearCookies();
  await page.addInitScript(() => {
    Object.defineProperty(window, 'sessionStorage', { configurable: true, get() { throw new DOMException('blocked', 'SecurityError'); } });
  });
  await page.goto('/#/');
  await page.reload();
  await visit(page, host.code);
  await page.locator('.auth a[href="#/auth/login"]').click();
  await page.getByLabel('Пошта').fill('blocked@example.test');
  await page.getByLabel('Пароль', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Увійти', exact: true }).click();
  await expect(who(page)).toContainText(host.name);
});

test('a hidden guest page becomes the invitation on return after a sign-in in another tab', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const user = await seed({ google: 'invite-hidden', games: [++game] });
  setProfile(app, user, { name: 'Novyk' });
  const { page, context } = await open();
  await visit(page, host.code);
  await setHidden(page, true);
  const other = await context.newPage();
  await other.goto('/#/auth/login');
  app.state.googleClaims = { sub: 'invite-hidden' };
  await other.getByRole('button', { name: 'Google', exact: true }).click();
  await expect(page.locator('#auth-link')).toHaveText('Акаунт');
  await expect(view(page)).toHaveCount(0);
  await setHidden(page, false);
  await expect(who(page)).toContainText(host.name);
  expect(await stored(page)).toBeNull();
});

test('a sign-in in another tab turns the guest page into the invitation', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const user = await seed({ google: 'invite-tabs', games: [++game] });
  setProfile(app, user, { name: 'Novyk' });
  const { page, context } = await open();
  await visit(page, host.code);
  const other = await context.newPage();
  await other.goto('/#/auth/login');
  app.state.googleClaims = { sub: 'invite-tabs' };
  await other.getByRole('button', { name: 'Google', exact: true }).click();
  await expect(who(page)).toContainText(host.name);
  expect(await stored(page)).toBeNull();
});

// ---------------------------------------------------------- look and reach

test('names, keyboard and reduced motion', async ({ app, seed, open }) => {
  // The server refuses angle brackets in a name; quotes and an entity still have to come out as typed.
  const name = 'A" onerror=x &amp;';
  const host = await inviter(app, seed, name);
  const guest = await person(app, seed, open, 'Novyk');
  await guest.page.emulateMedia({ reducedMotion: 'reduce' });
  await recordMotion(guest.page);
  await visit(guest.page, host.code);
  await expect(who(guest.page)).toContainText(name);
  await expect(guest.page.getByRole('heading', { level: 1, name: 'Запрошення' })).toBeVisible();
  await expect(view(guest.page).getByRole('region', { name: 'Вас запрошує' })).toBeVisible();
  await expect(view(guest.page).getByLabel(`Інші дії — ${name}`)).toBeVisible();
  await view(guest.page).getByLabel(`Інші дії — ${name}`).focus();
  await guest.page.keyboard.press('Enter');
  await guest.page.keyboard.press('Escape');
  await expect(view(guest.page).getByLabel(`Інші дії — ${name}`)).toBeFocused();
  await button(guest.page, JOIN).focus();
  await guest.page.keyboard.press('Enter');
  await expect(said(guest.page)).toHaveText('Запит надіслано');
  await expect(who(guest.page)).toBeFocused();
  await still(guest.page);
  expect((await guest.page.evaluate(() => window.takeMotion())).filter((move) => typeof move.frames !== 'string')).toEqual([]);
  expect(await guest.page.evaluate(() => window.pwned)).toBeUndefined();
});

// Buttons have padding of their own, so the letters are spaced more to widen them by a quarter.
const wide = { measure: '[data-invite-acts] .btn, .auth-providers button', scope: '#app, #app *', spacing: '.3em' };
for (const width of WIDTHS) {
  test(`the block, both pages and every card fit at ${width} px, also with wider letters`, async ({ app, seed, open }) => {
    const host = await inviter(app, seed, 'Олександра-Вікторія Старокостян');
    const guest = await person(app, seed, open, 'Novyk', { linked: false, named: false });
    await guest.page.setViewportSize({ width, height: 900 });
    const check = async (target) => {
      expect(await fits(guest.page)).toBe(true);
      await inReach(guest.page, target.locator('.btn:visible, input:visible, button:visible'));
    };
    await visit(guest.page, host.code);
    await expect(who(guest.page)).toBeVisible();
    await check(view(guest.page));
    for (const control of await view(guest.page).locator('[data-invite-acts] .btn').all()) expect(Math.round((await control.boundingBox()).height)).toBeGreaterThanOrEqual(44);
    await widerText(guest.page, wide);
    await check(view(guest.page));

    const own = await open(await extraSession(app, host.user));
    await own.page.setViewportSize({ width, height: 900 });
    await own.page.goto('/#/me/friends');
    await own.page.getByRole('tab', { name: 'Знайти' }).click();
    await expect(link(own.page)).toBeVisible();
    const ownCheck = async () => {
      expect(await fits(own.page)).toBe(true);
      await inReach(own.page, block(own.page).locator('.btn, input'));
    };
    await ownCheck();
    await widerText(own.page);
    await ownCheck();
    await press(own.page, 'Вимкнути');
    await ownCheck();

    // Two buttons of a new player, then the three of a request from the inviter.
    for (const [sub, asked] of [['Fresh', false], ['Asked', true]]) {
      const other = await person(app, seed, open, sub);
      await other.page.setViewportSize({ width, height: 900 });
      if (asked) await apiSend(own.page, 'POST', '/api/me/friend-requests', { to: other.user.publicId });
      await visit(other.page, host.code);
      await expect(acts(other.page).getByRole('button')).toHaveCount(asked ? 3 : 2);
      await widerText(other.page, wide);
      expect(await fits(other.page)).toBe(true);
      await inReach(other.page, view(other.page).locator('.btn:visible'));
      if (asked) continue;
      await button(other.page, JOIN).click();
      await expect(said(other.page)).toHaveText('Запит надіслано');
    }
    // The question before a block is the tightest row of the card.
    const friend = await person(app, seed, open, 'Friend');
    await friend.page.setViewportSize({ width, height: 900 });
    befriend(app, friend.user, host.user);
    await visit(friend.page, host.code);
    await friend.page.getByLabel('Інші дії — ' + host.name).click();
    await friend.page.getByRole('button', { name: 'Заблокувати — ' + host.name }).click();
    const answers = view(friend.page).getByRole('button', { name: /^(Підтвердити|Назад)$/ });
    await expect(answers).toHaveCount(2);
    // The buttons change from stretched to wrapped, so their width cannot prove the letters grew.
    await friend.page.addStyleTag({ content: `${wide.scope} { letter-spacing: ${wide.spacing} !important; }` });
    expect(await fits(friend.page)).toBe(true);
    await inReach(friend.page, answers);
    app.db.prepare("UPDATE user_social_settings SET discoverability = 'hidden' WHERE user_id = ?").run(host.user.userId);
    await own.page.reload();
    await own.page.getByRole('tab', { name: 'Знайти' }).click();
    await expect(joined(own.page)).toHaveText('Прийшли за запрошенням: 1');
    await expect(block(own.page).locator('.me-note')).toBeVisible();
    await widerText(own.page);
    await ownCheck();
    app.db.prepare("UPDATE user_social_settings SET discoverability = 'code' WHERE user_id = ?").run(host.user.userId);

    const stranger = await open();
    await stranger.page.setViewportSize({ width, height: 900 });
    await visit(stranger.page, host.code);
    if (width <= 760) {
      for (const control of await stranger.page.locator('.auth button').all()) expect(Math.round((await control.boundingBox()).height)).toBeGreaterThanOrEqual(44);
    }
    await widerText(stranger.page, wide);
    expect(await fits(stranger.page)).toBe(true);
    await inReach(stranger.page, stranger.page.locator('.auth button, .auth a, .top .auth-link'));
  });
}

// --------------------------------------------------- answers that never came

const PROBLEM = 'Не вдалося виконати запит';

test('a lost answer counts as done only if the relation is what the action gives', async ({ app, seed, open }) => {
  const host = await person(app, seed, open, 'Aster', { days: 40 });
  const value = giveLink(app, host.user);
  await host.page.goto('/#/me/settings');
  const guest = await person(app, seed, open, 'Novyk');
  await visit(guest.page, value);
  // The block does not happen, and the relation changes by itself meanwhile.
  await on(guest.page, '**/api/me/blocks/*', 'PUT', async (request) => {
    expect((await apiSend(host.page, 'POST', '/api/me/friend-requests', { to: guest.user.publicId })).status).toBe(201);
    await refuse(503, 'unavailable')(request);
  });
  await view(guest.page).getByLabel('Інші дії — Aster').click();
  await button(guest.page, 'Заблокувати — Aster').click();
  await button(guest.page, 'Підтвердити').click();
  await expect(who(guest.page)).toContainText('Запит до вас');
  await expect(alert(guest.page)).toContainText(PROBLEM);
  await expect(said(guest.page)).toBeEmpty();
  expect(count(app, 'SELECT count(*) n FROM user_blocks')).toBe(0);
  // This time it is done and only the answer is lost.
  await guest.page.unroute('**/api/me/blocks/*');
  await on(guest.page, '**/api/me/blocks/*', 'PUT', lose);
  await view(guest.page).getByLabel('Інші дії — Aster').click();
  await button(guest.page, 'Заблокувати — Aster').click();
  await button(guest.page, 'Підтвердити').click();
  await expect(said(guest.page)).toHaveText('Профіль заблоковано');
  await expect(alert(guest.page)).toBeEmpty();
});

test('a link that died during a lost answer is said aloud and takes the focus', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const guest = await person(app, seed, open, 'Novyk');
  await visit(guest.page, host.code);
  await on(guest.page, '**/api/me/friend-requests', 'POST', async (request) => {
    await request.fetch();
    giveLink(app, host.user);
    await request.abort('connectionreset');
  });
  await button(guest.page, JOIN).click();
  await dead(guest.page);
  await expect(said(guest.page)).toHaveText('Запрошення не діє');
  await expect(view(guest.page).getByRole('link', { name: 'До друзів' })).toBeFocused();
});

test('a held Enter does not answer the question it has just opened', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const guest = await person(app, seed, open, 'Novyk');
  giveLink(app, guest.user);
  const changes = [];
  guest.page.on('request', (r) => { if (r.method() !== 'GET' && /blocks|invites\/link/.test(r.url())) changes.push(r.url()); });
  await visit(guest.page, host.code);
  await view(guest.page).getByLabel(`Інші дії — ${host.name}`).click();
  await holdEnter(guest.page, button(guest.page, `Заблокувати — ${host.name}`));
  await expect(button(guest.page, 'Підтвердити')).toBeFocused();
  await guest.page.goto('/#/me/friends');
  await guest.page.getByRole('tab', { name: 'Знайти' }).click();
  for (const name of ['Нове посилання', 'Вимкнути']) {
    await holdEnter(guest.page, block(guest.page).getByRole('button', { name, exact: true }));
    await expect(block(guest.page).getByRole('button', { name: 'Підтвердити' })).toBeFocused();
    await press(guest.page, 'Назад');
  }
  expect(changes).toEqual([]);
});

test('with neither answer of a new link the old one is not offered for copying', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster');
  giveLink(app, a.user);
  await a.page.goto('/#/me/friends');
  await a.page.getByRole('tab', { name: 'Знайти' }).click();
  const first = await link(a.page).inputValue();
  await on(a.page, '**/api/me/invites/link', 'POST', lose);
  await on(a.page, '**/api/me/invites', 'GET', refuse(503, 'unavailable'));
  await press(a.page, 'Нове посилання');
  await press(a.page, 'Підтвердити');
  await expect(block(a.page).getByRole('alert')).toHaveText('Не вдалося підтвердити зміну посилання');
  await expect(link(a.page)).toHaveCount(0);
  await expect(block(a.page).getByRole('button', { name: 'Копіювати' })).toHaveCount(0);
  await expect(block(a.page).getByRole('button', { name: 'Спробувати ще раз' })).toBeFocused();
  await a.page.unroute('**/api/me/invites');
  await press(a.page, 'Спробувати ще раз');
  await expect(link(a.page)).not.toHaveValue(first);
});

test('a refused change shows the link that the server has now, not the one that died', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster');
  giveLink(app, a.user);
  await a.page.goto('/#/me/friends');
  await a.page.getByRole('tab', { name: 'Знайти' }).click();
  await expect(link(a.page)).toBeVisible();
  // Another tab has replaced it, and switching off fails here.
  const other = code();
  await on(a.page, '**/api/me/invites/link', 'DELETE', (request) => {
    giveLink(app, a.user, other);
    return refuse(503, 'unavailable')(request);
  });
  await press(a.page, 'Вимкнути');
  await press(a.page, 'Підтвердити');
  await expect(friendsAlert(a.page)).toContainText(PROBLEM);
  await expect(link(a.page)).toHaveValue(new RegExp(`/${other}$`));
});

test('a session check that fails before sign-in has a button for a finger', async ({ open }) => {
  const { page } = await open();
  await page.setViewportSize({ width: 390, height: 800 });
  await page.route('**/api/auth/session', refuse(503, 'unavailable'));
  await page.goto('/#/invite/' + code());
  const again = page.locator('.auth').getByRole('button', { name: 'Спробувати ще раз' });
  await expect(again).toBeVisible();
  expect(Math.round((await again.boundingBox()).height)).toBeGreaterThanOrEqual(44);
});

test('a late quiet reading of the block brings no replaced link back', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster');
  giveLink(app, a.user);
  await a.page.goto('/#/me/friends');
  await a.page.getByRole('tab', { name: 'Знайти' }).click();
  const first = await link(a.page).inputValue();
  const held = [];
  await on(a.page, '**/api/me/invites', 'GET', async (request) => {
    const response = await request.fetch();
    held.push(() => request.fulfill({ response }));
  });
  await refocus(a.page);
  await expect.poll(() => held.length).toBe(1);
  await press(a.page, 'Нове посилання');
  await press(a.page, 'Підтвердити');
  await expect(friendsSaid(a.page)).toHaveText('Посилання замінено');
  const second = await link(a.page).inputValue();
  expect(second).not.toBe(first);
  await readAll(a.page, ['**/api/me/invites'], held[0]);
  await expect(link(a.page)).toHaveValue(second);
});

// ------------------------------------------------- what waits, and for whom

test('a detour of one person does not open for whoever signs in next in the tab', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const guest = await person(app, seed, open, 'Novyk', { named: false, linked: false });
  await visit(guest.page, host.code);
  await view(guest.page).getByRole('link', { name: 'Задати ім’я профілю' }).click();
  await expect(guest.page.getByRole('link', { name: 'До запрошення' })).toBeVisible();
  // Straight to the sign-in page, with no sign-out that would take the code.
  await viaProvider(guest.page, app, 'google', { sub: 'invite-next' });
  await expect(guest.page.locator('.auth')).toContainText('Профіль створено, ви увійшли.');
  await expect(view(guest.page)).toHaveCount(0);
  expect(await stored(guest.page)).toBeNull();
});

test('a linking that did not happen keeps the way back to the invitation', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  await seed({ google: 'invite-owner', games: [7600] });
  const guest = await person(app, seed, open, 'Novyk', { linked: false });
  await visit(guest.page, host.code);
  for (const mode of ['cancel', 'approve']) {
    await view(guest.page).getByRole('link', { name: 'прив’яжіть WG-акаунт' }).click();
    await expect(guest.page.getByRole('link', { name: 'До запрошення' })).toBeVisible();
    app.provider.wg.mode = mode;
    // Another profile has this account: the linking is refused.
    app.state.wgAccount = 7600;
    await guest.page.getByRole('button', { name: 'Додати WG-акаунт' }).first().click();
    await guest.page.waitForURL(/#\/auth\/result\/(?!linked)/);
    await expect(guest.page.locator('.auth').getByRole('link', { name: 'До запрошення' })).toBeVisible();
    expect((await stored(guest.page)).code).toBe(host.code);
    await guest.page.locator('.auth').getByRole('link', { name: 'До запрошення' }).click();
    await expect(who(guest.page)).toContainText(host.name);
    expect(await stored(guest.page)).toBeNull();
  }
});

test('unsaved choices beside the name keep the person on the page', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const guest = await person(app, seed, open, 'Novyk', { named: false, linked: false });
  for (const [form, choose] of [
    ['[data-notices]', (card) => card.getByRole('radiogroup', { name: 'Запити в друзі' }).getByLabel('Ні').check()],
    ['[data-privacy]', (card) => card.locator('input[name="profile"][value="friends"]').check()],
  ]) {
    setProfile(app, guest.user, { name: null });
    await visit(guest.page, host.code);
    await view(guest.page).getByRole('link', { name: 'Задати ім’я профілю' }).click();
    await expect(guest.page.locator('[data-notices] input').first()).toBeVisible();
    await choose(guest.page.locator(form));
    await guest.page.locator('[data-profile] input[name="display_name"]').fill('Novyk');
    // Leaving would follow the answer to whose detour it is.
    await readAll(guest.page, ['**/api/auth/me'], () => guest.page.getByRole('button', { name: 'Зберегти профіль' }).click());
    await expect(guest.page.locator('[data-profile] [role=status]')).toHaveText('Зміни збережено.');
    await expect(guest.page).toHaveURL(/#\/me\/settings$/);
    await expect(guest.page.getByRole('link', { name: 'До запрошення' })).toBeVisible();
    await guest.page.goto('/#/');
  }
});

test('a description typed while the name is being saved keeps the person on the page', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const { page } = await person(app, seed, open, 'Novyk', { named: false, linked: false });
  await visit(page, host.code);
  await view(page).getByRole('link', { name: 'Задати ім’я профілю' }).click();
  const held = await hold(page, '**/api/me/profile', 'PATCH');
  await page.locator('[data-profile] [name=display_name]').fill('Novyk');
  await page.getByRole('button', { name: 'Зберегти профіль' }).click();
  await expect.poll(held.count).toBe(1);
  await page.locator('[data-profile] [name=bio]').fill('typed meanwhile');
  await readAll(page, ['**/api/auth/me'], () => held.release());
  await expect(page.locator('[data-profile] [role=status]')).toContainText('ще не збережено');
  await expect(page).toHaveURL(/#\/me\/settings$/);
  await expect(page.locator('[data-profile] [name=bio]')).toHaveValue('typed meanwhile');
});

test('one failed check of the session after a cancelled linking does not lose the invitation', async ({ app, seed, open }) => {
  const host = await inviter(app, seed);
  const { page } = await person(app, seed, open, 'Novyk', { linked: false });
  await visit(page, host.code);
  await view(page).getByRole('link', { name: 'прив’яжіть WG-акаунт' }).click();
  await expect(page.getByRole('link', { name: 'До запрошення' })).toBeVisible();
  app.provider.wg.mode = 'cancel';
  // Loaded anew, the page asks twice: for the header and then for the result.
  let asked = 0;
  await page.route('**/api/auth/session', (route) => (page.url().includes('#/auth/result') && ++asked === 2
    ? route.fulfill({ status: 503, json: { error: 'unavailable' } }) : route.fallback()));
  await page.getByRole('button', { name: 'Додати WG-акаунт' }).first().click();
  await page.locator('.auth').getByRole('link', { name: 'До запрошення' }).click();
  await expect(who(page)).toContainText(host.name);
  expect(asked).toBeGreaterThanOrEqual(2);
});

test('where the storage refuses a new code, an older one does not stay', async ({ app, seed, open }) => {
  const older = await inviter(app, seed, 'Pershyi');
  const newer = await inviter(app, seed, 'Druhyi');
  const { page, context } = await open();
  await registerByEmail(page, app, 'full@example.test');
  await context.clearCookies();
  await page.goto('/#/');
  await page.reload();
  await visit(page, older.code);
  await expect.poll(async () => (await stored(page))?.code).toBe(older.code);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await page.goto('/#/invite/' + newer.code);
  await expect(page.locator('.auth')).toContainText('відкрийте посилання ще раз');
  await page.locator('.auth a[href="#/auth/login"]').click();
  await page.getByLabel('Пошта').fill('full@example.test');
  await page.getByLabel('Пароль', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'Увійти', exact: true }).click();
  await expect(who(page)).toContainText('Druhyi');
});
