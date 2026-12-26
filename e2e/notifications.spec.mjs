// The bell, the screen «Сповіщення», the card of the settings and the header (Phase 08.2).
import { test, expect } from './fixtures.mjs';
import { apiGet, apiSend, cookieFor, fits, holdEnter, inReach, readAll, recordMotion, RELATION_LISTS, settle, setHidden, setProfile, still, viaProvider, widerText, bell, bellNumber, expectSignedOut, headerLinks, siteLinks, friendsNumber, accountName } from './support/helpers.mjs';

const route = '/#/me/notifications';
const panel = (page) => page.locator('.notices-panel');
const rows = (page) => panel(page).locator('li[data-friends-row]');
const row = (page, name) => rows(page).filter({ hasText: name });
const fresh = (page, name) => row(page, name).locator('.tag');
const action = (page, verb, name) => panel(page).getByRole('button', { name: `${verb} — ${name}`, exact: true });
const said = (page) => panel(page).locator('.me-feedback');
const card = (page) => page.locator('[data-notices]');
const choice = (page, title) => card(page).getByRole('radiogroup', { name: title, exact: true });
const save = (page) => card(page).getByRole('button', { name: 'Зберегти сповіщення' }).click();
const told = (page) => card(page).locator('[role=status]');
const refocus = (page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));
const lose = async (request) => { await request.fetch(); await request.abort('connectionreset'); };
const refuse = (request) => request.fulfill({ status: 503, json: { error: 'unavailable' } });
const tick = (page) => page.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 100); }));
// Waits until the page has got the answer that the trigger asks for and has had time to act on it.
async function answered(page, pattern, trigger) {
  const response = page.waitForResponse(pattern);
  await trigger();
  await (await response).finished();
  await tick(page);
}

async function person(app, seed, open, name, at = route, sub = name) {
  const user = await seed({ google: `notices-${sub}` });
  setProfile(app, user, { name });
  const { page, context } = await open(user);
  await page.goto(at.startsWith('/') ? at : '/' + at);
  return { user, page, context };
}
const ask = async (from, to) => expect((await apiSend(from.page, 'POST', '/api/me/friend-requests', { to: to.user.publicId })).status).toBeLessThan(300);
const act = async (who, method, path) => expect((await apiSend(who.page, method, path, method === 'DELETE' ? undefined : {})).status).toBeLessThan(300);
const counts = async (who) => {
  const { unread, waiting } = (await apiGet(who.page, '/api/me/social/summary')).body;
  return { unread, waiting };
};
// Holds the answers of a route until released; the server has done its work by then.
async function hold(page, pattern, method = 'GET') {
  const held = [];
  let released = false;
  await page.route(pattern, async (request) => {
    if (released || request.request().method() !== method) return request.fallback();
    const response = await request.fetch();
    held.push(() => request.fulfill({ response }));
  });
  return {
    count: () => held.length,
    first: () => held.shift()(),
    last: () => held.pop()(),
    release: async () => { released = true; for (const send of held.splice(0)) await send(); },
  };
}

test('a new request rings and is counted at «Друзі» until it is answered, and the answer rings at the other side', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  await expect(bell(a.page)).toHaveAttribute('aria-label', 'Сповіщення');
  await expect(bellNumber(a.page)).toBeHidden();
  await ask(b, a);
  await refocus(a.page);
  await expect(bellNumber(a.page)).toHaveText('1');
  await expect(bell(a.page)).toHaveAttribute('aria-label', 'Сповіщення, нових: 1');
  await expect(friendsNumber(a.page)).toHaveText('1');
  await expect(bell(a.page)).not.toHaveAttribute('aria-current');

  await bell(a.page).click();
  await expect(a.page).toHaveURL(/#\/me\/notifications$/);
  await expect(bell(a.page)).toHaveAttribute('aria-current', 'page');
  await expect(row(a.page, 'Birch')).toContainText('Хоче додати вас у друзі');
  await expect(fresh(a.page, 'Birch')).toHaveText('Нове');
  await expect(bellNumber(a.page)).toBeHidden();
  await expect(friendsNumber(a.page)).toHaveText('1');
  await expect(friendsNumber(a.page)).toHaveAccessibleName('Чекають відповіді: 1');
  // Read now, and still «Нове» for this visit.
  await answered(a.page, '**/api/me/notifications', () => refocus(a.page));
  await expect(fresh(a.page, 'Birch')).toHaveText('Нове');

  await action(a.page, 'Прийняти', 'Birch').click();
  await expect(said(a.page)).toHaveText('Додано в друзі');
  await expect(rows(a.page)).toHaveCount(0);
  await expect(panel(a.page)).toContainText('Сповіщень немає');
  await expect(a.page.locator('#notices-heading')).toBeFocused();
  await expect(friendsNumber(a.page)).toBeHidden();
  await refocus(b.page);
  await expect(bellNumber(b.page)).toHaveText('1');
  await expect(friendsNumber(b.page)).toBeHidden();
  await bell(b.page).click();
  await expect(row(b.page, 'Aster')).toContainText('Ваш запит у друзі прийнято');
  await expect(row(b.page, 'Aster').getByRole('button')).toHaveCount(0);
  await expect(row(b.page, 'Aster').getByRole('link')).toHaveAttribute('href', `#/me/friends/${a.user.publicId}`);
  await expect(bellNumber(b.page)).toBeHidden();
  // The next visit: the label is gone.
  await b.page.goto('/#/me/settings');
  await bell(b.page).click();
  await expect(row(b.page, 'Aster')).toBeVisible();
  await expect(fresh(b.page, 'Aster')).toHaveCount(0);
});

test('a decline, a cancel, a block and an unfriending leave nothing behind', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  const nothing = async () => {
    await refocus(a.page);
    await expect(panel(a.page)).toContainText('Сповіщень немає');
    await expect(bellNumber(a.page)).toBeHidden();
    await expect(friendsNumber(a.page)).toBeHidden();
  };
  const arrives = async () => {
    await refocus(a.page);
    await expect(row(a.page, 'Birch')).toBeVisible();
  };
  await ask(b, a);
  await arrives();
  await action(a.page, 'Відхилити', 'Birch').click();
  await expect(said(a.page)).toHaveText('Запит прибрано');
  await nothing();
  expect(await counts(b)).toEqual({ unread: 0, waiting: 0 });

  const c = await person(app, seed, open, 'Cedar', '/#/me/settings');
  await ask(c, a);
  await refocus(a.page);
  await expect(row(a.page, 'Cedar')).toBeVisible();
  await act(c, 'DELETE', `/api/me/friend-requests/${a.user.publicId}`);
  await nothing();

  const d = await person(app, seed, open, 'Dub', '/#/me/settings');
  await ask(d, a);
  await refocus(a.page);
  await expect(row(a.page, 'Dub')).toBeVisible();
  await panel(a.page).getByLabel('Інші дії — Dub').click();
  await action(a.page, 'Заблокувати', 'Dub').click();
  await panel(a.page).getByRole('button', { name: 'Підтвердити', exact: true }).click();
  await expect(said(a.page)).toHaveText('Профіль заблоковано');
  await nothing();
  expect(await counts(d)).toEqual({ unread: 0, waiting: 0 });

  const e = await person(app, seed, open, 'Elm', '/#/me/settings');
  await ask(a, e);
  await act(e, 'POST', `/api/me/friend-requests/${a.user.publicId}/accept`);
  await refocus(a.page);
  await expect(row(a.page, 'Elm')).toContainText('Ваш запит у друзі прийнято');
  await act(e, 'DELETE', `/api/me/friends/${a.user.publicId}`);
  await nothing();
});

test('a switched off kind rings nowhere and its request waits beside «Друзі»', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  await choice(a.page, 'Запити в друзі').getByLabel('Ні').check();
  await save(a.page);
  await expect(told(a.page)).toHaveText('Зміни збережено.');
  await ask(b, a);
  await refocus(a.page);
  await expect(friendsNumber(a.page)).toHaveText('1');
  await expect(bellNumber(a.page)).toBeHidden();
  // On again: what came meanwhile does not return as new, and is in one number only.
  await choice(a.page, 'Запити в друзі').getByLabel('На сайті').check();
  await save(a.page);
  await expect(told(a.page)).toHaveText('Зміни збережено.');
  await expect(friendsNumber(a.page)).toHaveText('1');
  await expect(bellNumber(a.page)).toBeHidden();
  await bell(a.page).click();
  await expect(row(a.page, 'Birch')).toBeVisible();
  await expect(fresh(a.page, 'Birch')).toHaveCount(0);
});

test('a request sent again between the list and the mark stays new', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  await ask(b, a);
  const marks = [];
  await a.page.route('**/api/me/notifications/read', async (request) => {
    marks.push(request.request().postDataJSON().items);
    // The first mark arrives after the request has got another time.
    if (marks.length === 1) app.db.prepare('UPDATE friendships SET updated_at = updated_at + 5').run();
    await request.fallback();
  });
  await answered(a.page, '**/api/me/notifications/read', () => a.page.goto(route));
  expect(marks).toHaveLength(1);
  await expect(fresh(a.page, 'Birch')).toHaveText('Нове');
  await expect(bellNumber(a.page)).toHaveText('1');
  await expect(friendsNumber(a.page)).toHaveText('1');
  await refocus(a.page);
  await expect.poll(() => marks.length).toBe(2);
  await expect(bellNumber(a.page)).toBeHidden();
  await expect(friendsNumber(a.page)).toHaveText('1');
  await expect(fresh(a.page, 'Birch')).toHaveText('Нове');
  expect(marks[1][0].at).toBe(marks[0][0].at + 5);
});

test('a hidden page marks nothing until it is shown', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  await ask(b, a);
  let marks = 0;
  a.page.on('request', (request) => { if (request.url().endsWith('/notifications/read')) marks++; });
  const list = await hold(a.page, '**/api/me/notifications');
  await a.page.goto(route);
  await expect.poll(list.count).toBe(1);
  await a.page.evaluate(() => Object.defineProperty(document, 'hidden', { value: true, configurable: true }));
  await list.release();
  await expect(row(a.page, 'Birch')).toBeVisible();
  await tick(a.page);
  expect(marks).toBe(0);
  await a.page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  await expect.poll(() => marks).toBe(1);
  await expect(bellNumber(a.page)).toBeHidden();
});

test('two tabs: what one has seen leaves the bell of the other', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  await ask(b, a);
  await refocus(a.page);
  await expect(bellNumber(a.page)).toHaveText('1');
  const second = await a.context.newPage();
  await second.goto(route);
  await expect(second.locator('.notices-panel li')).toHaveCount(1);
  await expect(bellNumber(second)).toBeHidden();
  await refocus(a.page);
  await expect(bellNumber(a.page)).toBeHidden();
  await expect(friendsNumber(a.page)).toHaveText('1');
});

test('a sign-out in another tab takes the bell away without a reload', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  await ask(b, a);
  // A move to a public page reads no counters (as before this phase), a return to the tab does.
  await a.page.goto('/#/ratings');
  await refocus(a.page);
  await expect(bellNumber(a.page)).toHaveText('1');
  const second = await a.context.newPage();
  await second.goto('/#/me/security');
  await second.getByRole('button', { name: 'Вийти', exact: true }).click();
  await expectSignedOut(a.page);
  await expect(bell(a.page)).toHaveCount(0);
});

test('the numbers go with a sign-out in another tab and never reach another person', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  const c = await seed({ google: 'notices-Cedar' });
  setProfile(app, c, { name: 'Cedar' });
  await ask(b, a);
  await a.page.goto('/#/ratings');
  await refocus(a.page);
  await expect(bellNumber(a.page)).toHaveText('1');
  const second = await a.context.newPage();
  await second.goto('/#/me/security');
  // The check of the session is refused here: the numbers go all the same.
  await a.page.route('**/api/auth/session', (request) => request.fulfill({ status: 429, json: { error: 'rate_limited' } }));
  await second.getByRole('button', { name: 'Вийти', exact: true }).click();
  await expect(bellNumber(a.page)).toBeHidden();
  await a.page.unroute('**/api/auth/session');
  // A public page does not check the session on a return (as before this phase), only the counters.
  await answered(a.page, '**/api/me/social/summary', () => refocus(a.page));
  await expect(bellNumber(a.page)).toBeHidden();
  await a.page.reload();
  await expectSignedOut(a.page);
  await expect(bell(a.page)).toHaveCount(0);
  await expect(bell(second)).toHaveCount(0);
  await a.page.goto(route);
  await expect(a.page).toHaveURL(/#\/auth\/login/);
  await expect(panel(a.page)).toHaveCount(0);

  await viaProvider(second, app, 'google', { sub: 'notices-Cedar' });
  await expect(bell(a.page)).toHaveAttribute('aria-label', 'Сповіщення');
  await expect(bellNumber(a.page)).toBeHidden();
  await bell(a.page).click();
  await expect(panel(a.page)).toContainText('Сповіщень немає');
  await expect(a.page.locator('.me-view')).not.toContainText('Birch');
});

test('errors and lost answers: the list is retried by hand, the mark at the next reading only', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  await ask(b, a);
  let marks = 0;
  await a.page.route('**/api/me/notifications/read', (request) => { marks++; return refuse(request); });
  await a.page.route('**/api/me/notifications', refuse);
  await a.page.goto(route);
  await expect(panel(a.page).getByRole('alert')).toHaveText('Не вдалося завантажити сповіщення');
  await expect(bellNumber(a.page)).toHaveText('1');
  expect(marks).toBe(0);
  await a.page.unroute('**/api/me/notifications');
  await answered(a.page, '**/api/me/notifications/read', () => panel(a.page).getByRole('button', { name: 'Спробувати ще раз' }).click());
  await expect(row(a.page, 'Birch')).toBeFocused();
  // Silent, and no loop.
  expect(marks).toBe(1);
  await expect(panel(a.page).getByRole('alert')).toHaveCount(0);
  await expect(bellNumber(a.page)).toHaveText('1');
  await a.page.unroute('**/api/me/notifications/read');
  await a.page.route('**/api/me/notifications/read', (request) => { marks++; return lose(request); });
  await refocus(a.page);
  await expect.poll(() => marks).toBe(2);
  await refocus(a.page);
  await expect(bellNumber(a.page)).toBeHidden();
  await expect(friendsNumber(a.page)).toHaveText('1');

  await a.page.route('**/api/me/friend-requests/*/accept', lose);
  await action(a.page, 'Прийняти', 'Birch').click();
  await expect(rows(a.page)).toHaveCount(0);
  await expect(panel(a.page).getByRole('alert')).toHaveCount(0);
  await expect(friendsNumber(a.page)).toBeHidden();
});

test('a refused action keeps the row with its buttons', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  await ask(b, a);
  await a.page.goto(route);
  await a.page.route('**/api/me/friend-requests/*/decline', refuse);
  await action(a.page, 'Відхилити', 'Birch').click();
  await expect(panel(a.page).getByRole('alert')).toBeVisible();
  await expect(action(a.page, 'Відхилити', 'Birch')).toBeEnabled();
  await expect(action(a.page, 'Відхилити', 'Birch')).toBeFocused();
});

test('late answers bring back neither rows nor numbers', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  const c = await person(app, seed, open, 'Cedar', '/#/me/settings');
  await ask(b, a);
  // The answer of a mark that a cancel has overtaken.
  const mark = await hold(a.page, '**/api/me/notifications/read', 'POST');
  await a.page.goto(route);
  await expect.poll(mark.count).toBe(1);
  await act(b, 'DELETE', `/api/me/friend-requests/${a.user.publicId}`);
  await refocus(a.page);
  await expect(rows(a.page)).toHaveCount(0);
  await answered(a.page, '**/api/me/notifications/read', mark.release);
  await expect(friendsNumber(a.page)).toBeHidden();
  await expect(bellNumber(a.page)).toBeHidden();

  // A background reading of the list from before an action.
  await ask(c, a);
  await answered(a.page, '**/api/me/notifications', () => refocus(a.page));
  await expect(row(a.page, 'Cedar')).toBeVisible();
  const list = await hold(a.page, '**/api/me/notifications');
  await refocus(a.page);
  await expect.poll(list.count).toBe(1);
  await action(a.page, 'Відхилити', 'Cedar').click();
  await expect(said(a.page)).toHaveText('Запит прибрано');
  // The reading after the action answers first, the old one after it.
  await expect.poll(list.count).toBe(2);
  await answered(a.page, '**/api/me/notifications', list.last);
  await expect(rows(a.page)).toHaveCount(0);
  await answered(a.page, '**/api/me/notifications', list.first);
  await expect(rows(a.page)).toHaveCount(0);
  await list.release();

  // A reading from another visit.
  const d = await person(app, seed, open, 'Dub', '/#/me/settings');
  await ask(d, a);
  const old = await hold(a.page, '**/api/me/notifications');
  await refocus(a.page);
  await expect.poll(old.count).toBe(1);
  await a.page.goto('/#/me/settings');
  await expect(card(a.page)).toBeVisible();
  // Leaving has aborted that reading, so no response comes to wait for.
  await old.release();
  await tick(a.page);
  await expect(panel(a.page)).toHaveCount(0);
  await expect(bellNumber(a.page)).toHaveText('1');
});

test('keyboard, focus and names', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  const c = await person(app, seed, open, 'Cedar', '/#/me/settings');
  await ask(b, a);
  await ask(c, a);
  await a.page.reload();
  await bell(a.page).focus();
  await a.page.keyboard.press('Enter');
  await expect(rows(a.page)).toHaveCount(2);
  await expect(panel(a.page).getByRole('link', { name: 'Налаштувати' })).toBeVisible();
  // Two requests of one second have no set order; the first row is acted on, so that one takes its place.
  const [first, second] = await rows(a.page).locator('b').allInnerTexts();
  const more = panel(a.page).getByLabel(`Інші дії — ${first}`);
  await more.focus();
  await a.page.keyboard.press('Enter');
  await expect(action(a.page, 'Заблокувати', first)).toBeVisible();
  await a.page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await a.page.keyboard.press('Enter');
  await action(a.page, 'Заблокувати', first).focus();
  await a.page.keyboard.press('Enter');
  await expect(panel(a.page).getByRole('group', { name: `Заблокувати профіль? ${first}` })).toBeVisible();
  await expect(panel(a.page).getByRole('button', { name: 'Підтвердити', exact: true })).toBeFocused();
  await panel(a.page).getByRole('button', { name: 'Назад', exact: true }).press('Enter');
  await expect(more).toBeFocused();
  await action(a.page, 'Відхилити', first).focus();
  await a.page.keyboard.press('Enter');
  await expect(said(a.page)).toHaveText('Запит прибрано');
  await expect(rows(a.page)).toHaveCount(1);
  // The focus is on what has taken the place of the row.
  await expect(row(a.page, second)).toBeFocused();
});

test('a name with markup is text, and more than 99 is «99+»', async ({ app, seed, open }) => {
  const name = '<img src=x onerror="window.broken=1">';
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  await a.page.route('**/api/me/notifications', (request) => request.fulfill({ json: { items: [{
    kind: 'friend_request', at: 1_700_000_000, unread: false,
    person: { public_id: 'x', name, initials: '<b', avatar: { kind: 'initials' }, relation: 'incoming' },
  }] } }));
  await a.page.route('**/api/me/social/summary', (request) => request.fulfill({ json: { incoming: 1, outgoing: 0, friends: 0, unread: 120, waiting: 0 } }));
  await a.page.goto(route);
  await expect(rows(a.page)).toContainText(name);
  await expect(panel(a.page).locator('img')).toHaveCount(0);
  await expect(panel(a.page).locator('.ava b')).toHaveCount(0);
  expect(await a.page.evaluate(() => window.broken)).toBeUndefined();
  await expect(bellNumber(a.page)).toHaveText('99+');
  await expect(bell(a.page)).toHaveAttribute('aria-label', 'Сповіщення, нових: 120');
});

test('with reduced motion nothing moves', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  await ask(b, a);
  await a.page.emulateMedia({ reducedMotion: 'reduce' });
  await recordMotion(a.page);
  await a.page.goto(route);
  await a.page.reload();
  await expect(row(a.page, 'Birch')).toBeVisible();
  await expect(friendsNumber(a.page)).toHaveText('1');
  await action(a.page, 'Відхилити', 'Birch').click();
  await expect(rows(a.page)).toHaveCount(0);
  await still(a.page);
  expect((await a.page.evaluate(() => window.takeMotion())).filter((move) => typeof move.frames !== 'string')).toEqual([]);
  expect(await a.page.locator('.top').evaluate((top) => top.getAnimations({ subtree: true }).filter((animation) => animation.playState === 'running' && animation.animationName !== 'ping').length)).toBe(0);
});

for (const width of [1440, 1080, 870, 800, 761, 390, 320]) {
  test(`the screen and the card fit at ${width} px, also with wider letters`, async ({ app, seed, open }) => {
    const name = 'Олександра-Вікторія Старокостян';
    const a = await person(app, seed, open, 'Aster', '/#/me/settings');
    const b = await person(app, seed, open, name, '/#/me/settings', 'long');
    await a.page.setViewportSize({ width, height: 900 });
    await ask(b, a);
    await a.page.goto(route);
    await expect(row(a.page, name)).toBeVisible();
    const check = async () => {
      expect(await fits(a.page)).toBe(true);
      await inReach(a.page, panel(a.page).locator('.btn:visible'));
      await inReach(a.page, headerLinks(a.page));
    };
    await check();
    for (const button of await panel(a.page).locator('.btn:visible').all()) expect(Math.round((await button.boundingBox()).height)).toBeGreaterThanOrEqual(44);
    await widerText(a.page);
    await check();
    await a.page.goto('/#/me/settings');
    await a.page.reload();
    await expect(choice(a.page, 'Запити в друзі')).toBeVisible();
    const heights = await card(a.page).locator('.me-seg label').evaluateAll((labels) => labels.map((label) => label.getBoundingClientRect().height));
    for (const height of heights) {
      if (width <= 760) expect(Math.round(height)).toBeGreaterThanOrEqual(44);
      else expect(height).toBeLessThan(34);
    }
    await widerText(a.page);
    expect(await fits(a.page)).toBe(true);
    await inReach(a.page, card(a.page).locator('label, button'));
    // Fonts of other systems are wide by themselves: letters wider still move the switch under its text.
    await a.page.addStyleTag({ content: '.me-view .me-panel, .me-view .me-panel * { letter-spacing: .36em !important; }' });
    await inReach(a.page, a.page.locator('.me-panel').locator('label, button'));
  });
}

test('a touch screen wider than a phone has switches of 44 px', async ({ app, seed, browser }) => {
  const user = await seed({ google: 'notices-touch' });
  const { installGuards, cookieFor } = await import('./support/helpers.mjs');
  const context = await browser.newContext({ baseURL: app.origin, ignoreHTTPSErrors: true, serviceWorkers: 'block', viewport: { width: 1024, height: 800 }, hasTouch: true, isMobile: true });
  await installGuards(context, app);
  await context.addCookies([cookieFor(app, user)]);
  const page = await context.newPage();
  await page.goto('/#/me/settings');
  await expect(choice(page, 'Запити в друзі')).toBeVisible();
  for (const label of await page.locator('.me-priv .me-seg label').all()) expect(Math.round((await label.boundingBox()).height)).toBeGreaterThanOrEqual(44);
  await context.close();
});

const WIDTHS = [320, 360, 390, 480, 600, 700, 760, 761, 800, 850, 870, 900, 901, 950, 1000, 1080, 1180, 1240, 1241, 1300, 1440];
const NOW = () => Math.floor(Date.now() / 1000);
const STATUSES = {
  fresh: () => ({ json: { players: [], last_check: NOW() - 30, last_data: NOW() - 40 } }),
  delayed: () => ({ json: { players: [], last_check: NOW() - 7200, last_data: NOW() - 86400 * 23 } }),
  offline: () => ({ status: 503, json: { error: 'unavailable' } }),
};
for (const [status, answer] of Object.entries(STATUSES)) {
  test(`the header never scrolls sideways, collection ${status}`, async ({ app, seed, open }) => {
    const user = await seed({ google: `notices-header-${status}` });
    const signedIn = await open(user);
    const guest = await open();
    for (const { page, context } of [signedIn, guest]) {
      await context.route('**/api/players', (request) => request.fulfill(answer()));
      await page.route('**/api/me/social/summary', (request) => request.fulfill({ json: { incoming: 2, outgoing: 0, friends: 0, unread: 120, waiting: 2 } }));
      await page.goto('/#/ratings');
      await expect(headerLinks(page).last()).not.toBeEmpty();
    }
    await expect(bellNumber(signedIn.page)).toHaveText('99+');
    // Letters of other systems are up to a quarter wider: DejaVu Sans of Linux is as wide as Verdana. Then spaced out as well.
    for (const wide of ['', '.top, .top * { font-family: Verdana, "DejaVu Sans", sans-serif !important; }', '.top, .top * { letter-spacing: .12em !important; }']) {
      for (const { page } of [signedIn, guest]) {
        if (wide) await page.addStyleTag({ content: wide });
        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 800 });
          const over = await page.locator('.top-in > *').or(headerLinks(page)).evaluateAll((list) => list.filter((el) => el.getClientRects().length)
            .filter((el) => el.getBoundingClientRect().left < -0.5 || el.getBoundingClientRect().right > innerWidth + 0.5).map((el) => el.className));
          expect(over, `${width}px${wide ? ', wide letters' : ''}`).toEqual([]);
          expect(await page.locator('.top-in').evaluate((el) => el.scrollWidth - el.clientWidth), `${width}px`).toBeLessThanOrEqual(0);
          // Only letters spaced out by hand may cut the name of the site.
          if (!wide.includes('spacing')) expect.soft(await page.locator(".brand > span").evaluate((el) => el.scrollWidth - el.clientWidth), `${width}px, the name, ${wide}`).toBeLessThanOrEqual(0);
        }
      }
    }
    const target = await bell(signedIn.page).evaluate((el) => {
      const { top, height } = el.getBoundingClientRect();
      const after = getComputedStyle(el, '::after');
      return height - parseFloat(after.top) - parseFloat(after.bottom) + 0 * top;
    });
    expect(Math.round(target)).toBeGreaterThanOrEqual(44);
  });
}

// --------------------------------------------------------------------- settings

async function settingsOf(app, seed, open, name = 'Aster') {
  const a = await person(app, seed, open, name, '/#/me/settings');
  const sent = [];
  a.page.on('request', (request) => { if (request.method() === 'PATCH' && request.url().endsWith('/notifications/settings')) sent.push(request.postDataJSON()); });
  await expect(choice(a.page, 'Запити в друзі')).toBeVisible();
  const stored = () => app.db.prepare('SELECT requests, accepted, joined FROM notification_settings WHERE user_id = ?').get(a.user.userId);
  const set = (requests, accepted = 'site', joined = 'site') => app.db.prepare(`INSERT INTO notification_settings(user_id, requests, accepted, joined, updated_at) VALUES (?,?,?,?,0)
    ON CONFLICT(user_id) DO UPDATE SET requests = excluded.requests, accepted = excluded.accepted, joined = excluded.joined`).run(a.user.userId, requests, accepted, joined);
  return { ...a, sent, stored, set };
}
const onPatch = (page, answer) => page.route('**/api/me/notifications/settings', (request) => (request.request().method() === 'PATCH' ? answer(request) : request.fallback()));

test('only touched kinds are sent, also when they equal what is known', async ({ app, seed, open }) => {
  const { page, sent, stored, set } = await settingsOf(app, seed, open);
  await expect(card(page)).toContainText('Листів поки не надсилаємо. Сповіщення є лише на сайті.');
  await expect(card(page).getByLabel('І листом')).toHaveCount(0);
  set('site', 'off');
  await choice(page, 'Запити в друзі').getByLabel('Ні').check();
  await choice(page, 'Запити в друзі').getByLabel('На сайті').check();
  await save(page);
  await expect(told(page)).toHaveText('Зміни збережено. Налаштування тим часом змінилися, показано нові.');
  expect(sent).toEqual([{ requests: 'site' }]);
  expect(stored()).toEqual({ requests: 'site', accepted: 'off', joined: 'site' });
  await expect(choice(page, 'Прийняті запити').getByLabel('Ні')).toBeChecked();
  await save(page);
  await expect(told(page)).toHaveText('Змін немає.');
  expect(sent).toHaveLength(1);
  // The privacy and profile forms are untouched by this card.
  await expect(page.locator('[data-privacy] [role=status]')).toHaveText('');
});

test('an unsaved choice survives a refresh, a lost answer is checked, a failure says so', async ({ app, seed, open }) => {
  const { page, sent, stored, set } = await settingsOf(app, seed, open);
  await choice(page, 'Запрошені гравці').getByLabel('Ні').check();
  set('off');
  await refocus(page);
  await expect(choice(page, 'Запити в друзі').getByLabel('Ні')).toBeChecked();
  await expect(choice(page, 'Запрошені гравці').getByLabel('Ні')).toBeChecked();
  await expect(told(page)).toHaveText('Налаштування тим часом змінилися, показано нові. Ваші незбережені зміни лишилися.');
  await onPatch(page, lose);
  await save(page);
  await expect(told(page)).toHaveText('Зміни збережено.');
  expect(stored()).toEqual({ requests: 'off', accepted: 'site', joined: 'off' });
  await page.unroute('**/api/me/notifications/settings');
  await onPatch(page, refuse);
  await choice(page, 'Запрошені гравці').getByLabel('На сайті').check();
  await save(page);
  await expect(told(page)).toHaveText('Не вдалося зберегти. Спробуйте ще раз.');
  await expect(choice(page, 'Запрошені гравці').getByLabel('На сайті')).toBeChecked();
  await page.unroute('**/api/me/notifications/settings');
  await save(page);
  await expect(told(page)).toHaveText('Зміни збережено.');
  expect(sent).toEqual([{ joined: 'off' }, { joined: 'site' }, { joined: 'site' }]);
});

test('leaving the page does not abort the change, and its failure is told', async ({ app, seed, open }) => {
  const { page, stored } = await settingsOf(app, seed, open);
  // Held before it is sent: an abort on leaving would keep it from the server.
  let send;
  await onPatch(page, (request) => { send = () => request.continue().catch(() => {}); });
  await choice(page, 'Запити в друзі').getByLabel('Ні').check();
  await save(page);
  await expect.poll(() => Boolean(send)).toBe(true);
  await page.goto('/#/me/overview');
  await expect(card(page)).toHaveCount(0);
  await send();
  await expect.poll(() => stored()?.requests).toBe('off');
  await page.unroute('**/api/me/notifications/settings');
  await page.goto('/#/me/settings');
  await expect(choice(page, 'Запити в друзі').getByLabel('Ні')).toBeChecked();
  let fail;
  await onPatch(page, (request) => { fail = () => refuse(request); });
  await choice(page, 'Запити в друзі').getByLabel('На сайті').check();
  await save(page);
  await expect.poll(() => Boolean(fail)).toBe(true);
  await page.goto('/#/me/overview');
  await fail();
  await expect(page.locator('.toasts')).toContainText('Не вдалося підтвердити зміну сповіщень');
});

test('letters: what each state of the server shows and sends', async ({ app, seed, open }) => {
  const { page, sent } = await settingsOf(app, seed, open);
  const values = { requests: 'site', accepted: 'site', joined: 'site', mail: 'ready' };
  await page.route('**/api/me/notifications/settings', (request) => {
    if (request.request().method() === 'PATCH') Object.assign(values, request.request().postDataJSON());
    return request.fulfill({ json: values });
  });
  await page.reload();
  await expect(card(page)).toContainText('Лист приходить на пошту, якою ви входите.');
  await expect(card(page).getByLabel('І листом')).toHaveCount(3);
  await choice(page, 'Прийняті запити').getByLabel('І листом').check();
  await save(page);
  await expect(told(page)).toHaveText('Зміни збережено.');
  expect(sent).toEqual([{ accepted: 'mail' }]);

  Object.assign(values, { mail: 'no_address', accepted: 'site' });
  await page.reload();
  await expect(card(page)).toContainText('Для листів потрібна пошта в профілі.');
  await expect(card(page).getByRole('link', { name: '«Безпека»' })).toHaveAttribute('href', '#/me/security');
  await expect(card(page).getByLabel('І листом')).toHaveCount(0);

  // Stored while letters are off: shown as it is, nothing is sent for going there and back.
  Object.assign(values, { mail: 'off', accepted: 'mail' });
  await page.reload();
  await expect(card(page)).toContainText('Ваш вибір «І листом» збережено');
  await expect(card(page).getByLabel('І листом')).toHaveCount(1);
  await expect(choice(page, 'Прийняті запити').getByLabel('І листом')).toBeChecked();
  await choice(page, 'Прийняті запити').getByLabel('На сайті').check();
  await choice(page, 'Прийняті запити').getByLabel('І листом').check();
  await save(page);
  await expect(told(page)).toHaveText('Змін немає.');
  expect(sent).toHaveLength(1);
  await choice(page, 'Прийняті запити').getByLabel('На сайті').check();
  await save(page);
  await expect(told(page)).toHaveText('Зміни збережено.');
  expect(sent.at(-1)).toEqual({ accepted: 'site' });
  await expect(card(page).getByLabel('І листом')).toHaveCount(0);
  await expect(card(page)).toContainText('Листів поки не надсилаємо. Сповіщення є лише на сайті.');
});

test('a refusal of letters that were just switched off is told', async ({ app, seed, open }) => {
  const { page, stored } = await settingsOf(app, seed, open);
  let mail = 'ready';
  await page.route('**/api/me/notifications/settings', (request) => (request.request().method() === 'PATCH' ? request.fallback()
    : request.fulfill({ json: { requests: 'site', accepted: 'site', joined: 'site', mail } })));
  await page.reload();
  await choice(page, 'Запити в друзі').getByLabel('І листом').check();
  mail = 'off';
  await save(page);
  await expect(told(page)).toHaveText('Не вдалося зберегти. Листів зараз не надсилаємо.');
  await expect(choice(page, 'Запити в друзі').getByLabel('На сайті')).toBeChecked();
  await expect(card(page).getByLabel('І листом')).toHaveCount(0);
  expect(stored()).toBeUndefined();
});

test('the card alone fails when its settings cannot be read', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/overview');
  await a.page.route('**/api/me/notifications/settings', refuse);
  await a.page.goto('/#/me/settings');
  await expect(card(a.page).getByRole('alert')).toHaveText('Не вдалося завантажити налаштування сповіщень');
  await expect(a.page.locator('[data-profile]')).toBeVisible();
  await expect(a.page.locator('[data-privacy]')).toBeVisible();
  await a.page.unroute('**/api/me/notifications/settings');
  await card(a.page).getByRole('button', { name: 'Спробувати ще раз' }).click();
  await expect(choice(a.page, 'Запити в друзі').getByLabel('На сайті')).toBeChecked();
  await expect(choice(a.page, 'Запити в друзі').getByLabel('На сайті')).toBeFocused();
});

test('a second try to read the card does not show the choices of somebody else', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/overview');
  await a.page.route('**/api/me/notifications/settings', refuse);
  await a.page.goto('/#/me/settings');
  await expect(card(a.page).getByRole('alert')).toBeVisible();
  await a.page.unroute('**/api/me/notifications/settings');
  const other = await seed({ google: 'g-notices-other', games: [879] });
  setProfile(app, other, { name: 'Birch' });
  await a.page.context().addCookies([cookieFor(app, other)]);
  // Drawn anew for the new person, never the card alone under the old name.
  await a.page.evaluate(() => {
    window.mixed = false;
    new MutationObserver(() => {
      const view = document.querySelector('.me-view');
      if (document.querySelector('[data-account-name]')?.textContent === 'Aster' && view.querySelector('[data-notices] input')) window.mixed = true;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await card(a.page).getByRole('button', { name: 'Спробувати ще раз' }).click();
  await expect(accountName(a.page)).toHaveText('Birch');
  await expect(choice(a.page, 'Запити в друзі').getByLabel('На сайті')).toBeChecked();
  expect(await a.page.evaluate(() => window.mixed)).toBe(false);
});

// --------------------------------------------------- answers that never came

test('a lost block whose row has gone for another reason keeps the problem, a done one is said', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  const c = await person(app, seed, open, 'Cedar', '/#/me/settings');
  await ask(b, a);
  await a.page.goto(route);
  await expect(row(a.page, 'Birch')).toBeVisible();
  // Not blocked: the request is taken back while the answer is on its way.
  await a.page.route('**/api/me/blocks/*', async (request) => {
    await act(b, 'DELETE', `/api/me/friend-requests/${a.user.publicId}`);
    await refuse(request);
  });
  const block = async (name) => {
    await panel(a.page).getByLabel(`Інші дії — ${name}`).click();
    await action(a.page, 'Заблокувати', name).click();
    await panel(a.page).getByRole('button', { name: 'Підтвердити', exact: true }).click();
  };
  await readAll(a.page, RELATION_LISTS, () => block('Birch'));
  await expect(rows(a.page)).toHaveCount(0);
  await expect(panel(a.page).getByRole('alert')).toBeVisible();
  await expect(said(a.page)).toBeEmpty();

  await ask(c, a);
  await refocus(a.page);
  await expect(row(a.page, 'Cedar')).toBeVisible();
  await a.page.unroute('**/api/me/blocks/*');
  await a.page.route('**/api/me/blocks/*', lose);
  await block('Cedar');
  await expect(said(a.page)).toHaveText('Профіль заблоковано');
  await expect(panel(a.page).getByRole('alert')).toHaveCount(0);
});

// The check of the session is held, so the section stays concealed for as long as the test wants.
async function returnConcealed(app, seed, open) {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  await ask(b, a);
  const marks = [];
  a.page.on('request', (request) => { if (request.url().endsWith('/notifications/read')) marks.push(1); });
  const list = await hold(a.page, '**/api/me/notifications');
  await a.page.goto(route);
  await expect.poll(list.count).toBe(1);
  await setHidden(a.page, true);
  const session = await hold(a.page, '**/api/auth/session');
  await setHidden(a.page, false);
  await expect.poll(session.count).toBe(1);
  await list.release();
  await expect(rows(a.page)).toHaveCount(1);
  await settle(a.page);
  expect(marks).toHaveLength(0);
  return { ...a, marks, session };
}

test('rows of a section still concealed are not seen, and are when it is revealed', async ({ app, seed, open }) => {
  const a = await returnConcealed(app, seed, open);
  await a.session.release();
  await expect(row(a.page, 'Birch')).toBeVisible();
  await expect.poll(() => a.marks.length).toBeGreaterThan(0);
  await expect(bellNumber(a.page)).toBeHidden();
});

test('leaving before the section is revealed marks nothing', async ({ app, seed, open }) => {
  const a = await returnConcealed(app, seed, open);
  await setHidden(a.page, true);
  await a.page.goto('/#/services');
  await a.session.release();
  await answered(a.page, '**/api/me/social/summary', () => setHidden(a.page, false));
  expect(a.marks).toHaveLength(0);
  await expect(bellNumber(a.page)).toHaveText('1');
});

test('an open menu keeps the list, and what it shows is marked', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  const d = await person(app, seed, open, 'Dub', '/#/me/settings');
  await ask(b, a);
  let marks = 0;
  await a.page.route('**/api/me/notifications/read', (request) => { marks++; return marks === 1 ? refuse(request) : request.fallback(); });
  await answered(a.page, '**/api/me/notifications/read', () => a.page.goto(route));
  await ask(d, a);
  // The refresh is under way when the person opens a menu.
  const list = await hold(a.page, '**/api/me/notifications');
  await refocus(a.page);
  await expect.poll(list.count).toBe(1);
  await panel(a.page).getByLabel('Інші дії — Birch').click();
  await action(a.page, 'Заблокувати', 'Birch').click();
  await answered(a.page, '**/api/me/notifications', list.release);
  await expect(panel(a.page).getByRole('button', { name: 'Підтвердити', exact: true })).toBeVisible();
  await expect(rows(a.page)).toHaveCount(1);
  expect(marks).toBe(1);
  await refocus(a.page);
  await expect.poll(() => marks).toBe(2);
});

test('a held Enter does not confirm a block', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  await ask(b, a);
  await a.page.goto(route);
  let blocks = 0;
  a.page.on('request', (request) => { if (request.url().includes('/api/me/blocks/')) blocks++; });
  await panel(a.page).getByLabel('Інші дії — Birch').click();
  await holdEnter(a.page, action(a.page, 'Заблокувати', 'Birch'));
  await expect(panel(a.page).getByRole('button', { name: 'Підтвердити', exact: true })).toBeFocused();
  expect(blocks).toBe(0);
});

test('no knowingly old number stays when the counters cannot be read after an action', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  const b = await person(app, seed, open, 'Birch', '/#/me/settings');
  const c = await person(app, seed, open, 'Cedar', '/#/me/settings');
  await ask(b, a);
  await ask(c, a);
  await a.page.goto(route);
  await expect(friendsNumber(a.page)).toHaveText('2');
  // One failure is tried again.
  let reads = 0;
  await a.page.route('**/api/me/social/summary', (request) => (++reads === 1 ? refuse(request) : request.fallback()));
  await action(a.page, 'Прийняти', 'Birch').click();
  await expect(friendsNumber(a.page)).toHaveText('1');
  await a.page.unroute('**/api/me/social/summary');
  await a.page.route('**/api/me/social/summary', refuse);
  await action(a.page, 'Прийняти', 'Cedar').click();
  await expect(rows(a.page)).toHaveCount(0);
  await expect(friendsNumber(a.page)).toBeHidden();
});

// ----------------------------------------------------- the card, saved or not

test('a choice changed while the save is under way is not called saved', async ({ app, seed, open }) => {
  const { page, stored } = await settingsOf(app, seed, open);
  const change = await hold(page, '**/api/me/notifications/settings', 'PATCH');
  await choice(page, 'Запити в друзі').getByLabel('Ні').check();
  await save(page);
  await expect.poll(change.count).toBe(1);
  await choice(page, 'Запити в друзі').getByLabel('На сайті').check();
  await change.release();
  await expect(told(page)).toHaveText('Зміни збережено. Зміни, зроблені під час збереження, ще не збережено.');
  expect(stored().requests).toBe('off');
  await expect(choice(page, 'Запити в друзі').getByLabel('На сайті')).toBeChecked();
});

test('an unsaved «І листом» that stops being offered is told', async ({ app, seed, open }) => {
  const { page } = await settingsOf(app, seed, open);
  let mail = 'ready';
  await page.route('**/api/me/notifications/settings', (request) => request.fulfill({ json: { requests: 'site', accepted: 'site', joined: 'site', mail } }));
  await page.reload();
  await choice(page, 'Запити в друзі').getByLabel('І листом').check();
  mail = 'off';
  await refocus(page);
  await expect(told(page)).toHaveText('Незбережений вибір «І листом» скасовано: листи зараз недоступні.');
  await expect(choice(page, 'Запити в друзі').getByLabel('На сайті')).toBeChecked();
});

test('too many saves are named, and neither answer is not called a failure', async ({ app, seed, open }) => {
  const { page } = await settingsOf(app, seed, open);
  let status = 429;
  let readable = true;
  await page.route('**/api/me/notifications/settings', (request) => {
    if (request.request().method() === 'PATCH') return request.fulfill({ status, json: { error: status === 429 ? 'rate_limited' : 'unavailable' } });
    return readable ? request.fallback() : refuse(request);
  });
  await choice(page, 'Запити в друзі').getByLabel('Ні').check();
  for (readable of [true, false]) {
    await save(page);
    await expect(told(page)).toHaveText('Не вдалося зберегти. Забагато спроб, спробуйте пізніше.');
  }
  status = 503;
  await save(page);
  await expect(told(page)).toHaveText('Не вдалося підтвердити, чи збережено. Спробуйте ще раз.');
});

test('a save refused because the session is another one draws the page of that account', async ({ app, seed, open }) => {
  const { page, context, stored } = await settingsOf(app, seed, open);
  const other = await seed({ google: 'notices-other' });
  setProfile(app, other, { name: 'Cedar' });
  app.db.prepare("INSERT INTO notification_settings(user_id, requests, accepted, joined, updated_at) VALUES (?,'off','site','site',0)").run(other.userId);
  await choice(page, 'Запити в друзі').getByLabel('Ні').check();
  await context.addCookies([cookieFor(app, other)]);
  await save(page);
  await expect(page.locator('[data-profile] input[name="display_name"]')).toHaveValue('Cedar');
  await expect(choice(page, 'Запити в друзі').getByLabel('Ні')).toBeChecked();
  await expect(told(page)).toHaveText('');
  expect(stored()).toBeUndefined();
});

test('saving by Enter leaves the focus on the button', async ({ app, seed, open }) => {
  const { page } = await settingsOf(app, seed, open);
  await choice(page, 'Запити в друзі').getByLabel('Ні').check();
  const button = card(page).getByRole('button', { name: 'Зберегти сповіщення' });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(told(page)).toHaveText('Зміни збережено.');
  await expect(button).toBeFocused();
});

test('a late reading of the settings brings no old level back', async ({ app, seed, open }) => {
  const { page } = await settingsOf(app, seed, open);
  const reading = await hold(page, '**/api/me/notifications/settings');
  await refocus(page);
  await expect.poll(reading.count).toBe(1);
  await choice(page, 'Запити в друзі').getByLabel('Ні').check();
  await save(page);
  await expect(told(page)).toHaveText('Зміни збережено.');
  await answered(page, '**/api/me/notifications/settings', reading.release);
  await expect(choice(page, 'Запити в друзі').getByLabel('Ні')).toBeChecked();
  await expect(told(page)).toHaveText('Зміни збережено.');
});

test('a dropped «І листом» is told when the save fails for another reason', async ({ app, seed, open }) => {
  const { page } = await settingsOf(app, seed, open);
  let mail = 'ready';
  await page.route('**/api/me/notifications/settings', (request) => (request.request().method() === 'PATCH' ? refuse(request)
    : request.fulfill({ json: { requests: 'site', accepted: 'site', joined: 'site', mail } })));
  await page.reload();
  await choice(page, 'Запити в друзі').getByLabel('І листом').check();
  mail = 'off';
  await save(page);
  await expect(told(page)).toHaveText('Не вдалося зберегти. Спробуйте ще раз. Незбережений вибір «І листом» скасовано: листи зараз недоступні.');
});

// Fonts of other systems are wide: more reserve than the header test of the sizes above asks for.
test('the header fits at 320 px on the profile and the invitation, with «99+» and wide letters', async ({ app, seed, open }) => {
  const a = await person(app, seed, open, 'Aster', '/#/me/settings');
  await a.page.route('**/api/me/social/summary', (request) => request.fulfill({ json: { incoming: 100, outgoing: 0, friends: 0, unread: 120, waiting: 100 } }));
  await a.page.setViewportSize({ width: 320, height: 800 });
  for (const at of ['/#/me', route, `/#/invite/${'A'.repeat(22)}`]) {
    await a.page.goto(at);
    await a.page.reload();
    await expect(a.page.locator('.me-content')).toBeVisible();
    await expect(bellNumber(a.page)).toHaveText('99+');
    await a.page.addStyleTag({ content: '.top, .top * { letter-spacing: .16em !important; }' });
    expect(await fits(a.page), at).toBe(true);
    await inReach(a.page, headerLinks(a.page).or(siteLinks(a.page)));
  }
});
