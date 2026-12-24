// Phase 07.6: the rating of all players at #/me/ratings/all, joining it and leaving it.
import { test, expect } from './fixtures.mjs';
import {
  addBattles, apiGet, apiSend, befriend, fits, inReach, recordMotion, setHidden, setLevels, setProfile, still, widerText, routeOnce,
} from './support/helpers.mjs';

const PATH = '/api/me/ratings/global';
const URL_ALL = '/#/me/ratings/all';
const panel = (page) => page.locator('.ratings-panel');
const top = (page) => panel(page).locator('[data-ratings-top]');
const people = (page) => panel(page).locator('tbody tr:not(.rt-gap)');
const fresh = (page) => panel(page).locator('[data-fresh]');
const message = (page) => panel(page).locator('.friends-feedback');
const board = (page, name) => panel(page).getByRole('tab', { name, exact: true });
const period = (page, name) => panel(page).getByRole('group', { name: 'Період' }).getByRole('button', { name, exact: true });
const sort = (page, name) => panel(page).getByRole('columnheader').getByRole('button', { name });
const join = (page) => panel(page).getByRole('button', { name: 'Взяти участь' });
const leave = (page) => panel(page).getByRole('button', { name: 'Вийти з рейтингу' });
const table = (page) => people(page).evaluateAll((list) => list.map((row) => [row.cells[0].textContent, row.querySelector('b').textContent]));
const order = (page, expected) => expect.poll(() => table(page)).toEqual(expected);
const focusWindow = (page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));
const settled = (page) => expect(fresh(page)).toContainText('Числа станом на');
const joined = async (page) => (await apiGet(page, PATH)).body.joined;
const levels = async (page) => Object.fromEntries((await apiGet(page, '/api/me/privacy')).body.categories.map(({ category, level }) => [category, level]));
// The bodies of every change of the privacy settings that the page sends.
function sentBy(page) {
  const sent = [];
  page.on('request', (r) => { if (r.method() === 'PATCH' && r.url().endsWith('/api/me/privacy')) sent.push(r.postDataJSON()); });
  return sent;
}
const query = (url) => Object.fromEntries(new URL(url).searchParams);

let nextGame = 0;
test.beforeEach(() => { nextGame = 800; });

// A signed-in person with a name. `member` has opened the statistics and joined the rating.
async function person(app, seed, name, { battles = [], open = [], member = false, games = 1 } = {}) {
  const ids = Array.from({ length: games }, () => ++nextGame);
  const user = await seed({ google: `g-players-${ids[0] ?? name}`, games: ids });
  setProfile(app, user, { name });
  for (const entry of battles) addBattles(app, ids[0], entry);
  setLevels(app, user, 'friends', ...(member ? ['stats'] : []), ...open);
  if (member) setLevels(app, user, 'public', 'leaderboard');
  return { ...user, games: ids };
}
// Three members: Birch and Cedar are equal, Dahlia has a place for seven days only.
async function company(app, seed) {
  const birch = await person(app, seed, 'Birch', { battles: [{ battles: 140, damage: 2000, wins: 70 }], member: true });
  const cedar = await person(app, seed, 'Cedar', { battles: [{ battles: 140, damage: 2000, wins: 70 }], member: true });
  const dahlia = await person(app, seed, 'Dahlia', { battles: [{ battles: 60, damage: 3000, wins: 40 }], member: true });
  return { birch, cedar, dahlia };
}

// Answers of the API made by the test. `answer` gets the number of the request, from 1, and its parameters.
async function mock(page, answer) {
  const calls = [];
  await page.route('**' + PATH + '?**', async (route) => {
    calls.push(query(route.request().url()));
    const { status = 200, body, abort } = await answer(calls.length, calls.at(-1));
    if (abort) return route.abort('connectionfailed');
    return route.fulfill({ status, json: body ?? { error: 'x' } }).catch(() => {});
  });
  return calls;
}
const row = (place, name, more = {}) => ({ place, name, initials: 'XX', avatar: { kind: 'initials', id: null }, you: false, battles: 200, wn8: 3000 - place * 10, winrate: 50, damage: 1000, ...more });
const own = (place, more = {}) => row(place ?? 1, 'Aster', { place, you: true, ...more });
const reply = (rows, more = {}) => ({ as_of: 1_800_000_000, updating: false, joined: false, minimum: 100, rows, you: null, ...more });
const gate = () => { let release; const held = new Promise((resolve) => { release = resolve; }); return { held, release }; };

// --- the switch ------------------------------------------------------------------------------

test('the switch leads from the friends to all players and back, with the keyboard and by address', async ({ app, seed, open }) => {
  const { birch } = await company(app, seed);
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 60, damage: 1500 }] });
  befriend(app, aster, birch);
  const { page } = await open(aster);
  await page.goto('/#/me/ratings');
  await expect(page.locator('#ratings-heading')).toHaveText('Рейтинг друзів');
  await order(page, [['1', 'Birch'], ['2', 'Aster']]);
  await expect(board(page, 'Друзі')).toHaveAttribute('aria-selected', 'true');
  await period(page, '7 днів').click();
  const steps = await page.evaluate(() => history.length);

  await board(page, 'Усі гравці').click();
  await expect(page).toHaveURL(/#\/me\/ratings\/all$/);
  await expect(page.locator('#ratings-heading')).toHaveText('Рейтинг усіх гравців');
  await expect(panel(page).getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'ratings-tab-all');
  await expect(period(page, '7 днів')).toHaveAttribute('aria-pressed', 'true');
  await expect(people(page)).toHaveCount(3);
  await expect(page.getByRole('link', { name: 'Рейтинги', exact: true })).toHaveAttribute('aria-current', 'page');
  await page.reload();
  await expect(people(page)).toHaveCount(2); // thirty days again
  await expect(board(page, 'Усі гравці')).toHaveAttribute('aria-selected', 'true');

  // One stop of the keyboard, arrows between the two.
  await board(page, 'Усі гравці').focus();
  await expect(board(page, 'Друзі')).toHaveAttribute('tabindex', '-1');
  await page.keyboard.press('ArrowLeft');
  await expect(board(page, 'Друзі')).toBeFocused();
  await expect(page).toHaveURL(/#\/me\/ratings$/);
  await order(page, [['1', 'Birch'], ['2', 'Aster']]);
  await page.keyboard.press('End');
  await expect(board(page, 'Усі гравці')).toBeFocused();
  await expect(people(page)).toHaveCount(2);
  await expect(top(page)).toHaveCount(1);
  // To and fro adds no steps to the history.
  await board(page, 'Друзі').click();
  await board(page, 'Усі гравці').click();
  expect(await page.evaluate(() => history.length)).toBe(steps);
  await page.getByRole('link', { name: 'Безпека', exact: true }).click();
  await page.goBack();
  await expect(page.locator('#ratings-heading')).toHaveText('Рейтинг усіх гравців');
});

test('without friends all players still have their periods', async ({ app, seed, open }) => {
  await company(app, seed);
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.goto('/#/me/ratings');
  await expect(panel(page)).toContainText('Поки немає друзів');
  await expect(panel(page).getByRole('group', { name: 'Період' })).toHaveCount(0);
  await board(page, 'Усі гравці').click();
  await expect(people(page)).toHaveCount(2);
  await expect(period(page, '30 днів')).toHaveAttribute('aria-pressed', 'true');
  await board(page, 'Друзі').click();
  await expect(panel(page)).toContainText('Поки немає друзів');
  await expect(panel(page).getByRole('group', { name: 'Період' })).toHaveCount(0);
});

// --- the table -------------------------------------------------------------------------------

test('periods, orders and shared places come from the server', async ({ app, seed, open }) => {
  await company(app, seed);
  const { page } = await open(await person(app, seed, 'Aster'));
  const asked = [];
  page.on('request', (r) => { if (new URL(r.url()).pathname === PATH) asked.push(query(r.url())); });
  await page.goto(URL_ALL);
  await settled(page);
  const names = (await table(page)).map(([, name]) => name);
  expect(names.toSorted()).toEqual(['Birch', 'Cedar']);
  await order(page, [['1', names[0]], ['1', names[1]]]);
  expect(asked[0]).toEqual({ window: 'd30', sort: 'wn8' });
  await expect(panel(page)).toContainText('Потрібно від 100 боїв');
  await expect(panel(page)).toContainText('Враховано підтверджені бої основного акаунта');

  await period(page, '7 днів').click();
  await order(page, [['1', 'Dahlia'], ['2', names[0]], ['2', names[1]]]);
  await expect(panel(page)).toContainText('Потрібно від 50 боїв');
  for (const [label, key] of [['Вінрейт', 'winrate'], ['Шкода', 'damage'], ['Бої', 'battles'], ['WN8', 'wn8']]) {
    await sort(page, label).click();
    await expect(panel(page).getByRole('columnheader', { name: label })).toHaveAttribute('aria-sort', 'descending');
    await expect(panel(page).locator('th[aria-sort]')).toHaveCount(1);
    await expect(sort(page, label)).toBeFocused();
    await expect.poll(() => asked.at(-1)).toEqual({ window: 'd7', sort: key });
    await expect(people(page)).toHaveCount(3);
    expect((await table(page)).at(key === 'battles' ? -1 : 0)[1]).toBe('Dahlia');
  }
  // The last hundred battles cannot be ordered by their number; that order falls back to WN8.
  await sort(page, 'Бої').click();
  await period(page, '100 боїв').click();
  await expect.poll(() => asked.at(-1)).toEqual({ window: 'b100', sort: 'wn8' });
  await expect(sort(page, 'Бої')).toHaveCount(0);
  await expect(panel(page).getByRole('columnheader', { name: 'Бої' })).toHaveCount(1);
  await expect(panel(page).getByRole('columnheader', { name: 'WN8' })).toHaveAttribute('aria-sort', 'descending');
  await expect(people(page)).toHaveCount(2);
  // The chosen order again asks nothing.
  const count = asked.length;
  await settled(page);
  await sort(page, 'WN8').click();
  await period(page, '100 боїв').click();
  expect(asked.length).toBe(count);
});

test('rows lead nowhere and do not tell a friend from the others', async ({ app, seed, open }) => {
  const { birch, cedar } = await company(app, seed);
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }], member: true });
  befriend(app, aster, birch);
  const { page } = await open(aster);
  await page.goto(URL_ALL);
  await expect(people(page)).toHaveCount(3);
  await settled(page);
  await expect(panel(page).locator('tbody').locator('a, button, [href], [title]:not(.wn8), [data-person], [id], [tabindex]')).toHaveCount(0);
  const html = await panel(page).evaluate((el) => el.outerHTML);
  for (const { publicId, userId, games } of [birch, cedar, aster]) {
    expect(html).not.toContain(publicId);
    expect(html).not.toContain(userId);
    expect(html).not.toContain('P' + games[0]);
  }
  // The rows of the friend and of the stranger differ only by the person themselves.
  const shape = (name) => people(page).filter({ hasText: name }).evaluate((el, text) => {
    const copy = el.cloneNode(true);
    copy.querySelector('.rt-person').firstElementChild.remove();
    copy.removeAttribute('style');
    return copy.outerHTML.replace(text, '');
  }, name);
  expect(await shape('Birch')).toBe(await shape('Cedar'));
  await expect(people(page).filter({ hasText: 'Aster' })).toHaveClass(/current/);
  await expect(people(page).filter({ hasText: 'Aster' })).toContainText('Ви');
});

test('names of others are text, also when two are the same', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  const name = '<img src=x onerror="window.hacked=1">&amp;"\'';
  await mock(page, () => ({ body: reply([row(1, name), row(2, name), row(3, '<b id=broken>')]) }));
  await page.goto(URL_ALL);
  await expect(people(page)).toHaveCount(3);
  await expect(people(page).nth(0).locator('b')).toHaveText(name);
  await expect(people(page).nth(1).locator('b')).toHaveText(name);
  await expect(panel(page).locator('img, #broken')).toHaveCount(0);
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
});

test('an own name with markup is text in the consent as well', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  const name = '<img src=x onerror="window.hacked=1">';
  await page.route('**/api/me/profile', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ response, json: { ...body, profile: { ...body.profile, display_name: name } } });
  });
  await page.goto(URL_ALL);
  await expect(top(page)).toContainText('Вас побачать як ' + name);
  await expect(top(page).locator('img')).toHaveCount(0);
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
});

test('the own place outside of the rows stands apart, below the hundred and in a tie at its end', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  const hundred = Array.from({ length: 100 }, (_, i) => row(Math.min(i + 1, 99), 'Player ' + (i + 1)));
  let you = own(137);
  await mock(page, () => ({ body: reply(hundred, { joined: true, you }) }));
  await page.goto(URL_ALL);
  await expect(people(page)).toHaveCount(101);
  await expect(panel(page).locator('.rt-gap')).toHaveText('Ваше місце');
  await expect(people(page).last()).toHaveClass(/current/);
  await expect(people(page).last().locator('td').first()).toHaveText('137');
  you = own(99); // the same value as the last two, who were taken before
  await focusWindow(page);
  await expect(people(page).last().locator('td').first()).toHaveText('99');
  await expect(people(page)).toHaveCount(101);
  await expect(panel(page).locator('tr.current')).toHaveCount(1);
  // Among the rows there is nothing apart.
  hundred[41] = own(42);
  you = own(42);
  await focusWindow(page);
  await expect(panel(page).locator('.rt-gap')).toHaveCount(0);
  await expect(people(page)).toHaveCount(100);
  await expect(people(page).nth(41)).toHaveClass(/current/);
});

test('a member without a place is told why', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  let you;
  await mock(page, () => ({ body: reply([row(1, 'Birch')], { joined: true, you }) }));
  for (const [i, [more, text]] of [
    [{ battles: null, wn8: null, winrate: null, damage: null }, 'Ваші бої ще не пораховано'],
    [{ battles: 37 }, 'потрібно від 100 боїв, у вас 37'],
    [{ battles: 150, wn8: null }, 'Місця за WN8 немає'],
    [{ battles: 150 }, 'останній бій був понад 30 днів тому'],
  ].entries()) {
    you = own(null, more);
    if (i) await focusWindow(page); else await page.goto(URL_ALL);
    await expect(top(page)).toContainText(text);
    await expect(top(page)).toContainText('Берете участь');
    await expect(leave(page)).toBeVisible();
    await expect(people(page)).toHaveCount(1);
    await expect(panel(page).locator('.rt-gap, tr.current')).toHaveCount(0);
  }
});

test('nobody takes part yet', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.goto(URL_ALL);
  await expect(panel(page)).toContainText('Рейтинг ще порожній');
  await expect(panel(page).locator('table')).toHaveCount(0);
  await expect(join(page)).toBeVisible();
  await period(page, '7 днів').click();
  await expect(panel(page)).toContainText('мають від 50 боїв');
  await expect(panel(page)).toContainText('Рейтинг ще порожній');
});

// --- the consent -----------------------------------------------------------------------------

test('joining opens only what the text says, after the click, and leaving works at once', async ({ app, seed, open }) => {
  await company(app, seed);
  const { page } = await open(await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }] }));
  const sent = sentBy(page);
  await page.goto(URL_ALL);
  await settled(page);
  await expect(people(page)).toHaveCount(2);
  for (const text of ['Усі, хто увійшов у TankPulse', 'місце', 'ім’я', 'аватар', 'кількість боїв', 'WN8', 'вінрейт', 'середню шкоду', 'до прив’язки', 'діє одразу',
    'Статистика також відкриється друзям', 'Вас побачать як Aster']) await expect(top(page)).toContainText(text);
  // Looking around joins nobody.
  await period(page, '7 днів').click();
  await sort(page, 'Шкода').click();
  await board(page, 'Друзі').click();
  await board(page, 'Усі гравці').click();
  await focusWindow(page);
  await settled(page);
  expect(sent).toEqual([]);
  expect(await joined(page)).toBe(false);

  await join(page).click();
  await expect(message(page)).toHaveText('Ви берете участь у рейтингу');
  await expect(page.locator('#ratings-heading')).toBeFocused();
  expect(sent).toEqual([{ leaderboard: 'public', stats: 'friends' }]);
  await expect(panel(page).locator('tr.current')).toContainText('Aster');
  await expect(top(page)).toContainText('Ваш рядок бачать усі');
  expect(await levels(page)).toMatchObject({ leaderboard: 'public', stats: 'friends', battles: 'private', games: 'private', profile: 'private' });

  await leave(page).click();
  await expect(message(page)).toHaveText('Вас прибрано з рейтингу');
  await expect(panel(page).locator('tr.current')).toHaveCount(0);
  await expect(page.locator('#ratings-heading')).toBeFocused();
  expect(sent.at(-1)).toEqual({ leaderboard: 'private' });
  expect(await levels(page)).toMatchObject({ leaderboard: 'private', stats: 'friends' });
  // The statistics stayed open, so now the text and the request leave them out.
  await expect(join(page)).toBeVisible();
  await expect(top(page)).not.toContainText('відкриється друзям');
  await join(page).click();
  await expect(leave(page)).toBeVisible();
  expect(sent).toHaveLength(3);
  expect(sent.at(-1)).toEqual({ leaderboard: 'public' });
});

test('the own row is gone at once when the answer after leaving is late', async ({ app, seed, open }) => {
  await company(app, seed);
  const { page } = await open(await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }], member: true }));
  await page.goto(URL_ALL);
  await expect(people(page)).toHaveCount(3);
  await settled(page);
  const { held, release } = gate();
  await page.route('**' + PATH + '?**', async (route) => { await held; await route.continue().catch(() => {}); });
  await leave(page).click();
  await expect(join(page)).toBeVisible();
  await expect(people(page)).toHaveCount(2);
  await expect(panel(page).locator('tbody')).not.toContainText('Aster');
  release();
  await expect(people(page)).toHaveCount(2);
});

test('statistics closed meanwhile: the text is told anew and nothing is sent without another click', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster', { open: ['stats'], battles: [{ battles: 120, damage: 1000 }] }));
  const sent = sentBy(page);
  await page.goto(URL_ALL);
  await expect(join(page)).toBeVisible();
  await expect(top(page)).not.toContainText('відкриється друзям');
  expect((await apiSend(page, 'PATCH', '/api/me/privacy', { stats: 'private' })).status).toBe(200);
  sent.length = 0;
  await join(page).click();
  await expect(panel(page).getByRole('alert')).toContainText('Участь не ввімкнено');
  await expect(top(page)).toContainText('Статистика також відкриється друзям');
  await expect(join(page)).not.toBeFocused();
  await expect(top(page).getByRole('heading')).toBeFocused();
  await settled(page);
  expect(sent).toEqual([]);
  expect(await joined(page)).toBe(false);
  await join(page).click();
  await expect(leave(page)).toBeVisible();
  expect(sent.at(-1)).toEqual({ leaderboard: 'public', stats: 'friends' });
  await expect(panel(page).getByRole('alert')).toHaveCount(0);
});

test('another name or statistics opened since the consent was shown: it is told anew before anything is sent', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }] });
  const { page } = await open(aster);
  const sent = sentBy(page);
  await page.goto(URL_ALL);
  await expect(top(page)).toContainText('Вас побачать як Aster');
  setProfile(app, aster, { name: 'Juniper' });
  await join(page).click();
  await expect(panel(page).getByRole('alert').or(leave(page))).toBeVisible();
  expect(sent).toEqual([]);
  expect(await joined(page)).toBe(false);
  await expect(panel(page).getByRole('alert')).toContainText('Участь не ввімкнено');
  await expect(top(page)).toContainText('Вас побачать як Juniper');
  await expect(top(page).getByRole('heading')).toBeFocused();
  await settled(page);
  setLevels(app, aster, 'friends', 'stats');
  await join(page).click();
  await expect(top(page)).not.toContainText('Статистика також відкриється друзям');
  await settled(page);
  expect(sent).toEqual([]);
  // Without the terms nothing is sent either.
  let refusals = 0;
  await page.route('**/api/me/profile', (route) => { refusals++; return route.fulfill({ status: 503, json: { error: 'unavailable' } }); });
  await join(page).click();
  await expect(panel(page).getByRole('alert')).toHaveText('Не вдалося виконати запит');
  expect(sent).toEqual([]);
  // The quiet reading that follows cannot read them either; the offer stays as it was.
  await expect.poll(() => refusals).toBeGreaterThan(1);
  await focusWindow(page);
  await expect.poll(() => refusals).toBeGreaterThan(2);
  await page.waitForTimeout(300);
  await expect(join(page)).toBeEnabled();
  await page.unroute('**/api/me/profile');
  await join(page).click();
  await expect(leave(page)).toBeVisible();
  expect(sent).toEqual([{ leaderboard: 'public' }]);
});

test('closed between the check of the terms and the click: the server refuses and the text is told anew', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { open: ['stats'], battles: [{ battles: 120, damage: 1000 }] });
  const { page } = await open(aster);
  await page.goto(URL_ALL);
  await expect(join(page)).toBeVisible();
  await settled(page);
  await page.route('**/api/me/privacy', (route) => {
    if (route.request().method() === 'PATCH') setLevels(app, aster, 'private', 'stats');
    return route.fallback();
  });
  await join(page).click();
  await expect(panel(page).getByRole('alert')).toContainText('вашу статистику тим часом закрито');
  await expect(top(page)).toContainText('Статистика також відкриється друзям');
  expect(await joined(page)).toBe(false);
});

// --- leaving the page while a change is on its way -----------------------------------------------

const toasts = (page) => page.locator('#toasts');
// Holds the changes of the privacy settings; `answer` is given when the test lets them go.
async function holdChange(page, answer = (route) => route.continue()) {
  const slow = gate();
  await page.route('**/api/me/privacy', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    await slow.held;
    return Promise.resolve(answer(route)).catch(() => {});
  });
  return { release: slow.release, asked: page.waitForRequest((request) => request.method() === 'PATCH') };
}
const refuse = (route) => route.fulfill({ status: 503, json: { error: 'unavailable' } });
const go = (page, name) => page.getByRole('navigation', { name: 'Розділи профілю' }).getByRole('link', { name }).click();

test('leaving goes on when the section is left at once, and the settings show it', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }], member: true });
  const { page } = await open(aster);
  await page.goto(URL_ALL);
  const slow = await holdChange(page);
  await leave(page).click();
  await slow.asked;
  await go(page, 'Налаштування');
  await expect(choice(page, 'Рейтинги').getByLabel('Усі')).toBeChecked();
  slow.release();
  await expect.poll(() => joined(page)).toBe(false);
  // The form had read the levels before the change was done.
  await expect(choice(page, 'Рейтинги').getByRole('radio')).toHaveCount(1);
  await expect(toasts(page)).toHaveText('');
});

test('a change that fails after its section is left is told, and only to the same person', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }], member: true });
  const { page, context } = await open(aster);
  await page.goto(URL_ALL);
  let slow = await holdChange(page, refuse);
  await leave(page).click();
  await slow.asked;
  await go(page, 'Огляд');
  await expect(page.locator('.me-view[data-section=overview]')).toBeVisible();
  await expect(toasts(page)).toHaveText('');
  slow.release();
  await expect(toasts(page)).toContainText('Не вдалося підтвердити вихід з рейтингу');
  expect(await joined(page)).toBe(true);
  await page.unroute('**/api/me/privacy');

  // The notice does not outlive the session, and a later one does not come to the next person.
  await go(page, 'Рейтинги');
  await page.goto(URL_ALL);
  slow = await holdChange(page, refuse);
  await leave(page).click();
  await slow.asked;
  await go(page, 'Безпека');
  await page.getByRole('button', { name: 'Вийти', exact: true }).click();
  await expect(page.locator('#auth-link')).toHaveText('Увійти');
  await expect(toasts(page)).toHaveText('');
  const birch = await open(await person(app, seed, 'Birch'));
  await context.addCookies(await birch.context.cookies());
  slow.release();
  await page.waitForTimeout(300);
  await expect(toasts(page)).toHaveText('');
});

test('another account in the browser is not told about a change of the previous one', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }], member: true });
  const { page, context } = await open(aster);
  await page.goto(URL_ALL);
  const slow = await holdChange(page, refuse);
  await leave(page).click();
  await slow.asked;
  await go(page, 'Огляд');
  await expect(page.locator('.me-view[data-section=overview] .me-identity')).toContainText('Aster');
  const birch = await open(await person(app, seed, 'Birch'));
  await context.addCookies(await birch.context.cookies());
  slow.release();
  await expect(page.locator('.me-identity')).toContainText('Birch');
  await page.waitForTimeout(200);
  await expect(toasts(page)).toHaveText('');
});

test('who goes away while the terms are read again has not joined, and is told', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }], open: ['stats'] }));
  const sent = sentBy(page);
  await page.goto(URL_ALL);
  await expect(join(page)).toBeVisible();
  await settled(page);
  const slow = gate();
  await routeOnce(page, '**/api/me/profile', async (route) => { await slow.held; await route.continue().catch(() => {}); });
  const asked = page.waitForRequest('**/api/me/profile');
  await join(page).click();
  await asked;
  await go(page, 'Огляд');
  await expect(toasts(page)).toContainText('Участь у рейтингу всіх гравців не ввімкнено');
  slow.release();
  expect(sent).toEqual([]);
  expect(await joined(page)).toBe(false);
});

test('the consent outlives the account, and both the consent and the unlinking say so', async ({ app, seed, open }) => {
  const { page, context } = await open(await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }], open: ['stats'] }));
  // Every question is accepted, so the unlinking itself is refused.
  await page.route('**/api/auth/games/unlink', refuse);
  const unlink = async () => {
    const before = context.dialogs.length;
    await page.goto('/#/me/games');
    await page.getByRole('button', { name: 'Від’єднати' }).click();
    await expect.poll(() => context.dialogs.length).toBe(before + 1);
    return context.dialogs.at(-1);
  };
  expect(await unlink()).not.toContain('рейтинг');
  await page.goto(URL_ALL);
  await expect(top(page)).toContainText('після від’єднання акаунта вона лишається й діє для наступного основного');
  await join(page).click();
  await expect(leave(page)).toBeVisible();
  expect(await unlink()).toContain('Ваша згода на рейтинг усіх гравців лишиться й діятиме для наступного основного акаунта');
  await page.route('**/api/me/privacy', refuse);
  expect(await unlink()).toContain('Якщо ви берете участь у рейтингу всіх гравців, згода');
});

test('a name taken away meanwhile: the page says it and leads to the settings', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }] });
  const { page } = await open(aster);
  await page.goto(URL_ALL);
  await expect(join(page)).toBeVisible();
  await settled(page);
  setProfile(app, aster);
  // The refusal itself is enough, the page does not wait for the next reading.
  const { held, release } = gate();
  await page.route('**' + PATH + '?**', async (route) => { await held; await route.continue().catch(() => {}); });
  await join(page).click();
  await expect(panel(page).getByRole('alert')).toHaveText('Задайте ім’я профілю в налаштуваннях');
  await expect(top(page).getByRole('link', { name: 'Задати ім’я' })).toHaveAttribute('href', '#/me/settings');
  await expect(join(page)).toHaveCount(0);
  release();
  await settled(page);
  expect(await levels(page)).toMatchObject({ leaderboard: 'private', stats: 'private' });
  // With a name again the offer is back at the next reading.
  setProfile(app, aster, { name: 'Aster' });
  await focusWindow(page);
  await expect(join(page)).toBeVisible();
});

test('a failed request leaves the button, and a lost answer is settled by the next reading', async ({ app, seed, open }) => {
  await company(app, seed);
  const { page } = await open(await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }] }));
  await page.goto(URL_ALL);
  await settled(page);
  await page.route('**/api/me/privacy', (route) => (route.request().method() === 'PATCH' ? route.fulfill({ status: 503, json: { error: 'unavailable' } }) : route.fallback()));
  await join(page).click();
  await expect(panel(page).getByRole('alert')).toHaveText('Не вдалося виконати запит');
  await expect(join(page)).toBeFocused();
  await expect(join(page)).toBeEnabled();
  expect(await joined(page)).toBe(false);
  // The server has done it, only its answer got lost.
  await page.unroute('**/api/me/privacy');
  await page.route('**/api/me/privacy', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    await route.fetch();
    return route.abort('connectionfailed');
  });
  await join(page).click();
  await expect(leave(page)).toBeVisible();
  await expect(panel(page).getByRole('alert')).toHaveCount(0);
});

test('one click is one request, and the second half of a double click does not undo it', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }], open: ['stats'] }));
  const sent = sentBy(page);
  await page.goto(URL_ALL);
  await join(page).dblclick();
  await expect(leave(page)).toBeVisible();
  await settled(page);
  expect(sent).toEqual([{ leaderboard: 'public' }]);
  // A click counted as the second one on the button that has come instead is not a wish to leave.
  await leave(page).evaluate((el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })));
  await settled(page);
  expect(sent).toHaveLength(1);
  expect(await joined(page)).toBe(true);
});

test('when the terms cannot be read there is a table but nothing to agree to', async ({ app, seed, open }) => {
  await company(app, seed);
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.route('**/api/me/privacy', (route) => route.fulfill({ status: 503, json: { error: 'unavailable' } }));
  await page.goto(URL_ALL);
  await settled(page);
  await expect(people(page)).toHaveCount(2);
  await expect(top(page)).toHaveCount(0);
  await page.unroute('**/api/me/privacy');
  await focusWindow(page);
  await expect(join(page)).toBeVisible();
});

test('without a linked account, without a name and with the name of the game', async ({ app, seed, open }) => {
  await company(app, seed);
  const { page } = await open(await person(app, seed, 'Aster', { games: 0 }));
  await page.goto(URL_ALL);
  await expect(people(page)).toHaveCount(2);
  await expect(top(page).getByRole('link', { name: 'Прив’язати WG-акаунт' })).toHaveAttribute('href', '#/me/games');
  await expect(join(page)).toHaveCount(0);

  const nameless = await person(app, seed, null);
  const { page: second } = await open(nameless);
  await second.goto(URL_ALL);
  await expect(top(second).getByRole('link', { name: 'Задати ім’я' })).toHaveAttribute('href', '#/me/settings');
  await expect(join(second)).toHaveCount(0);
  setProfile(app, nameless, { name: 'P' + nameless.games[0] });
  await focusWindow(second);
  await expect(top(second)).toContainText('збігається з ніком у грі');
  await expect(join(second)).toBeVisible();
});

// --- leaving elsewhere -----------------------------------------------------------------------

const form = (page) => page.locator('[data-privacy]');
const choice = (page, name) => form(page).getByRole('radiogroup', { name, exact: true });
const save = (page) => form(page).getByRole('button', { name: 'Зберегти приватність' }).click();
const said = (page) => form(page).locator('[role=status]');

test('the settings lead to the rating, and a member leaves there', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }], open: ['stats'] }));
  await page.goto('/#/me/settings');
  const line = form(page).locator('.me-priv-row', { hasText: 'Рейтинги' });
  await expect(line).toContainText('Вас немає в рейтингу всіх гравців');
  await expect(form(page)).not.toContainText('поки недоступні');
  await line.getByRole('link', { name: 'Перейти до рейтингу' }).click();
  await join(page).click();
  await expect(leave(page)).toBeVisible();
  await page.goto('/#/me/settings');
  await expect(choice(page, 'Рейтинги').getByLabel('Усі')).toBeChecked();
  await expect(line).toContainText('бачать усі, хто увійшов');
  await choice(page, 'Рейтинги').getByLabel('Лише я').check();
  await save(page);
  await expect(said(page)).toHaveText('Зміни збережено. Вас прибрано з рейтингу всіх гравців.');
  await expect(line).toContainText('Вас немає в рейтингу всіх гравців');
  expect(await joined(page)).toBe(false);
  expect(await levels(page)).toMatchObject({ stats: 'friends' });
});

test('closing the statistics ends the membership, and the form shows it before saving', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }], member: true }));
  const sent = sentBy(page);
  await page.goto('/#/me/settings');
  const stats = choice(page, 'Статистика');
  const rating = choice(page, 'Рейтинги');
  await expect(form(page).locator('.me-priv-row', { hasText: 'Статистика' }).first()).toContainText('прибере вас і з рейтингу всіх гравців');
  await stats.getByLabel('Лише я').check();
  await expect(rating.getByLabel('Лише я')).toBeChecked();
  await stats.getByLabel('Друзі').check();
  await expect(rating.getByLabel('Усі')).toBeChecked();
  // A rating without statistics is refused here, nothing is sent and nothing else is saved.
  await stats.getByLabel('Лише я').check();
  await rating.getByLabel('Усі').check();
  await save(page);
  await expect(said(page)).toContainText('Нічого не збережено');
  expect(sent).toEqual([]);
  expect(await joined(page)).toBe(true);
  await rating.getByLabel('Лише я').check();
  await save(page);
  await expect(said(page)).toHaveText('Зміни збережено. Вас прибрано з рейтингу всіх гравців.');
  expect(await levels(page)).toMatchObject({ stats: 'private', leaderboard: 'private' });
  // Open statistics do not bring the membership back.
  await stats.getByLabel('Друзі').check();
  await expect(rating.getByRole('radio')).toHaveCount(1);
  await save(page);
  await expect(said(page)).toHaveText('Зміни збережено.');
  expect(await joined(page)).toBe(false);
});

test('a refused save takes the earlier message away', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.goto('/#/me/settings');
  await choice(page, 'Статистика').getByLabel('Друзі').check();
  await save(page);
  await expect(said(page)).toHaveText('Зміни збережено.');
  const { held, release } = gate();
  await page.route('**/api/me/privacy', async (route) => { await held; await route.fulfill({ status: 503, json: { error: 'unavailable' } }); });
  await choice(page, 'Статистика').getByLabel('Лише я').check();
  await save(page);
  await expect(said(page)).toHaveText('');
  release();
  // The reading after it fails too, so nobody knows.
  await expect(said(page)).toHaveText('Не вдалося підтвердити, чи збережено. Спробуйте ще раз.');
});

test('clearing the name ends the membership and keeps choices that are not saved yet', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }], member: true }));
  await page.goto('/#/me/settings');
  const profile = page.locator('[data-profile]');
  await expect(profile).toContainText('а ви вийдете з рейтингу всіх гравців');
  await choice(page, 'Друзі').getByLabel('Друзі').check();
  await profile.locator('[name=display_name]').fill('');
  await profile.getByRole('button', { name: 'Зберегти профіль' }).click();
  await expect(profile.getByRole('status')).toHaveText('Зміни збережено. Вас прибрано з рейтингу всіх гравців.');
  expect(await joined(page)).toBe(false);
  await expect(choice(page, 'Рейтинги').getByRole('radio')).toHaveCount(1);
  await expect(choice(page, 'Рейтинги').getByLabel('Лише я')).toBeChecked();
  await expect(profile).not.toContainText('а ви вийдете');
  await expect(choice(page, 'Друзі').getByLabel('Друзі')).toBeChecked();
  // A new name alone does not bring the membership back.
  await profile.locator('[name=display_name]').fill('Aster');
  await profile.getByRole('button', { name: 'Зберегти профіль' }).click();
  await expect(profile.getByRole('status')).toHaveText('Зміни збережено.');
  expect(await joined(page)).toBe(false);
});

test('who left in another session is gone at the next reading', async ({ app, seed, open }) => {
  const { birch } = await company(app, seed);
  const { page } = await open(await person(app, seed, 'Aster'));
  const { page: other } = await open(birch);
  await page.goto(URL_ALL);
  await expect(people(page)).toHaveCount(2);
  await other.goto(URL_ALL);
  await leave(other).click();
  await expect(join(other)).toBeVisible();
  await focusWindow(page);
  await expect(people(page)).toHaveCount(1);
  await expect(page.locator('body')).not.toContainText('Birch');
  // Neither another period nor the way back shows an earlier answer.
  await period(page, '7 днів').click();
  await expect(people(page)).toHaveCount(2);
  await period(page, '30 днів').click();
  await expect(people(page)).toHaveCount(1);
  await expect(page.locator('body')).not.toContainText('Birch');
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toMatch(/Birch|Cedar|Dahlia/);
});

test('a member who left in another session is offered to join, not shown as a member', async ({ app, seed, open }) => {
  await company(app, seed);
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }], member: true });
  const { page } = await open(aster);
  const { page: other } = await open(aster);
  await page.goto(URL_ALL);
  await expect(people(page)).toHaveCount(3);
  expect((await apiSend(other, 'PATCH', '/api/me/privacy', { stats: 'private' })).status).toBe(200);
  await focusWindow(page);
  await expect(join(page)).toBeVisible();
  await expect(top(page)).toContainText('Статистика також відкриється друзям');
  await expect(people(page)).toHaveCount(2);
});

// --- readings --------------------------------------------------------------------------------

test('late answers of another period, order or board are not shown', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  const slow = gate();
  const calls = await mock(page, async (n, { window, sort: by }) => {
    if (window === 'd7') await slow.held;
    return { body: reply([row(1, `${window} ${by}`)]) };
  });
  await page.goto(URL_ALL);
  await order(page, [['1', 'd30 wn8']]);
  await period(page, '7 днів').click();
  // The numbers of the earlier period do not stand below the new one.
  await expect(people(page)).toHaveCount(0);
  await expect(panel(page)).toContainText('Завантажуємо рейтинг…');
  await period(page, '30 днів').click();
  await sort(page, 'Шкода').click();
  // Not even for a moment: everything that the table shows is written down.
  await panel(page).evaluate((root) => {
    window.shown = new Set();
    new MutationObserver(() => { for (const el of root.querySelectorAll('tbody b')) window.shown.add(el.textContent); }).observe(root, { childList: true, subtree: true });
  });
  slow.release();
  await order(page, [['1', 'd30 damage']]);
  expect(await page.evaluate(() => [...window.shown])).toEqual(['d30 damage']);
  expect(calls.at(-1)).toEqual({ window: 'd30', sort: 'damage' });

  // The answer about all players comes when the friends are on the screen.
  const later = gate();
  await page.unroute('**' + PATH + '?**');
  const more = await mock(page, async () => { await later.held; return { body: reply([row(1, 'Latecomer')]) }; });
  await focusWindow(page);
  await expect.poll(() => more.length).toBe(1);
  await board(page, 'Друзі').click();
  await expect(panel(page)).toContainText('Поки немає друзів');
  await expect(top(page)).toHaveAttribute('data-ratings-top', 'share');
  later.release();
  await page.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 200); }));
  await expect(page.locator('body')).not.toContainText('Latecomer');
  await expect(top(page)).toHaveAttribute('data-ratings-top', 'share');
});

test('a late answer about the friends does not come among all players', async ({ app, seed, open }) => {
  const { birch } = await company(app, seed);
  const aster = await person(app, seed, 'Aster', { open: ['stats'] });
  befriend(app, aster, birch);
  const { page } = await open(aster);
  const slow = gate();
  await page.route('**/api/me/ratings/friends', async (route) => { const response = await route.fetch(); await slow.held; await route.fulfill({ response }).catch(() => {}); });
  const asked = page.waitForRequest('**/api/me/ratings/friends');
  await page.goto('/#/me/ratings');
  await asked;
  await board(page, 'Усі гравці').click();
  await expect(people(page)).toHaveCount(2);
  slow.release();
  await page.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 200); }));
  await expect(panel(page).locator('[data-person]')).toHaveCount(0);
  await expect(page.locator('#ratings-heading')).toHaveText('Рейтинг усіх гравців');
  await expect(join(page)).toBeVisible();
});

test('an action of the friends rating that fails after the switch is told apart from the rating of all players', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.goto('/#/me/ratings');
  const slow = gate();
  await page.route('**/api/me/privacy', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    await slow.held;
    return route.fulfill({ status: 503, json: { error: 'unavailable' } }).catch(() => {});
  });
  const asked = page.waitForRequest((request) => request.method() === 'PATCH');
  await panel(page).getByRole('button', { name: 'Відкрити друзям' }).click();
  await asked;
  await board(page, 'Усі гравці').click();
  await expect(join(page)).toBeVisible();
  slow.release();
  await expect(toasts(page)).toContainText('Не вдалося підтвердити, що статистику відкрито друзям');
  await expect(panel(page).getByRole('alert')).toHaveCount(0);
  await expect(message(page)).toHaveText('');
  await expect(join(page)).toBeVisible();
});

test('ten repeats for a visit, one at a time, and no new ones for a switch', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.clock.install();
  let running = 0;
  let most = 0;
  const calls = await mock(page, async () => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => { setTimeout(resolve, 5); });
    running--;
    return { body: reply([row(1, 'Birch')], { updating: true }) };
  });
  await page.goto(URL_ALL);
  await expect(fresh(page)).toContainText('Оновлюємо числа…');
  await expect.poll(async () => { await page.clock.runFor(10_000); return fresh(page).textContent(); }, { intervals: [10], timeout: 30_000 })
    .toContain('Частину чисел ще не оновлено');
  expect(calls.length).toBe(11);
  await page.clock.runFor(120_000);
  expect(calls.length).toBe(11);
  // Every wish of the person is one reading, without repeats after it.
  await period(page, '7 днів').click();
  await expect(people(page)).toHaveCount(1);
  await board(page, 'Друзі').click();
  await expect(panel(page)).toContainText('Поки немає друзів');
  await board(page, 'Усі гравці').click();
  await expect(people(page)).toHaveCount(1);
  await expect(fresh(page)).toContainText('Частину чисел ще не оновлено');
  await page.clock.runFor(120_000);
  expect(calls.length).toBe(13);
  expect(most).toBe(1);
});

test('a hidden page asks nothing, an error ends the repeats', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.clock.install();
  let answer = { body: reply([row(1, 'Birch')], { updating: true }) };
  const calls = await mock(page, () => answer);
  let finished = 0;
  page.on('requestfinished', (request) => { if (new URL(request.url()).pathname === PATH) finished++; });
  await page.goto(URL_ALL);
  await expect(fresh(page)).toContainText('Оновлюємо числа…');
  await setHidden(page, true);
  // A request may have been on its way: the count begins when nothing runs.
  await expect.poll(() => finished).toBe(calls.length);
  const hidden = calls.length;
  await page.clock.runFor(120_000);
  expect(calls.length).toBe(hidden);
  await setHidden(page, false);
  await expect.poll(() => calls.length).toBeGreaterThan(hidden);

  answer = { status: 429, body: { error: 'rate_limited' } };
  await expect.poll(async () => { await page.clock.runFor(1000); return fresh(page).textContent(); }).toContain('Забагато запитів, це попередні числа');
  const stopped = calls.length;
  await page.clock.runFor(120_000);
  expect(calls.length).toBe(stopped);
  await expect(people(page)).toHaveCount(1);
  answer = { body: reply([row(1, 'Cedar')]) };
  await panel(page).getByRole('button', { name: 'Спробувати ще раз' }).click();
  await order(page, [['1', 'Cedar']]);
  await expect(page.locator('#ratings-heading')).toBeFocused();
});

test('an error instead of the first answer or of another period offers a retry', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  let answer = { abort: true };
  await mock(page, () => answer);
  await page.goto(URL_ALL);
  const alert = panel(page).getByRole('alert');
  const retry = panel(page).getByRole('button', { name: 'Спробувати ще раз' });
  await expect(alert).toHaveText('Не вдалося завантажити рейтинг');
  answer = { status: 429, body: { error: 'rate_limited' } };
  await retry.click();
  await expect(alert).toContainText('Забагато запитів. Спробуйте за хвилину.');
  await expect(retry).toBeFocused();
  answer = { body: reply([row(1, 'Birch')]) };
  await retry.click();
  await order(page, [['1', 'Birch']]);
  // Numbers of another period are not shown as a stopgap.
  answer = { status: 503, body: { error: 'unavailable' } };
  await period(page, '7 днів').click();
  await expect(alert).toHaveText('Не вдалося завантажити рейтинг');
  await expect(page.locator('body')).not.toContainText('Birch');
  await expect(period(page, '7 днів')).toHaveAttribute('aria-pressed', 'true');
  answer = { body: reply([row(1, 'Cedar')]) };
  await retry.click();
  await order(page, [['1', 'Cedar']]);
});

test('a quiet repeat keeps scroll and stillness, only a changed row moves', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await recordMotion(page);
  await page.setViewportSize({ width: 390, height: 844 });
  let list = [row(1, 'Birch'), row(2, 'Cedar'), own(3)];
  const calls = await mock(page, () => ({ body: reply(list, { joined: true, you: list.at(-1) }) }));
  await page.goto(URL_ALL);
  await expect(people(page)).toHaveCount(3);
  await still(page);
  expect(await page.evaluate(() => window.takeMotion().length)).toBeGreaterThan(0);
  await panel(page).locator('.rt-table').evaluate((el) => { el.scrollLeft = 60; });
  await leave(page).evaluate((el) => el.focus({ preventScroll: true }));
  const place = () => page.evaluate(() => [document.querySelector('.rt-table').scrollLeft, scrollY, document.querySelector('.ratings-panel').offsetHeight,
    document.activeElement.textContent]);
  const before = await place();
  expect(before[0]).toBeGreaterThan(0);
  const again = async () => { const n = calls.length; await focusWindow(page); await expect.poll(() => calls.length).toBe(n + 1); await still(page); };
  await again();
  expect(await page.evaluate(() => window.takeMotion())).toEqual([]);
  expect(await place()).toEqual(before);
  list = [row(1, 'Cedar'), row(2, 'Birch'), own(3)];
  await again();
  await order(page, [['1', 'Cedar'], ['2', 'Birch'], ['3', 'Aster']]);
  const moved = await page.evaluate(() => window.takeMotion());
  expect(moved.map(({ text }) => (text.includes('Cedar') ? 'Cedar' : text.includes('Birch') ? 'Birch' : text)).sort()).toEqual(['Birch', 'Cedar']);
  expect(await place()).toEqual(before);
});

test('the page keeps its height and the focus while another period loads', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  const slow = gate();
  const list = Array.from({ length: 30 }, (_, i) => row(i + 1, 'Player ' + (i + 1)));
  await mock(page, async (n) => { if (n > 1) await slow.held; return { body: reply(list) }; });
  await page.goto(URL_ALL);
  await expect(people(page)).toHaveCount(30);
  await still(page);
  const height = () => panel(page).evaluate((el) => el.offsetHeight);
  const before = await height();
  await period(page, '7 днів').click();
  await expect(people(page)).toHaveCount(0);
  expect(await height()).toBe(before);
  await expect(period(page, '7 днів')).toBeFocused();
  slow.release();
  await expect(people(page)).toHaveCount(30);
  await still(page);
  expect(await height()).toBe(before);
});

test('an ended session clears the rating', async ({ app, seed, open }) => {
  await company(app, seed);
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.goto(URL_ALL);
  await expect(people(page)).toHaveCount(2);
  await page.context().clearCookies();
  await focusWindow(page);
  await expect(page).toHaveURL(/#\/auth\/login$/);
  await expect(page.locator('body')).not.toContainText('Birch');
});

// --- look ------------------------------------------------------------------------------------

for (const width of [1440, 1000, 780, 390, 320]) {
  test(`all players, the consent and the member fit ${width} px`, async ({ app, seed, open }) => {
    const { birch } = await company(app, seed);
    setProfile(app, birch, { name: 'Щ'.repeat(32) });
    const { page } = await open(await person(app, seed, 'Ґ'.repeat(32), { battles: [{ battles: 120, damage: 1000 }] }));
    await page.setViewportSize({ width, height: 800 });
    const check = async () => {
      await still(page);
      expect(await fits(page)).toBe(true);
      await inReach(page, page.locator('.me-navigation a, .ratings-panel [data-board], .ratings-panel [data-window], [data-ratings-top] :is(a, button)'));
      for (const target of await panel(page).locator('.btn, .me-seg button, th button').all()) {
        const lower = width > 760 && await target.getAttribute('data-window') !== null;
        expect((await target.boundingBox()).height).toBeGreaterThan(lower ? 29.9 : 43.9);
      }
    };
    await page.goto(URL_ALL);
    await settled(page);
    await expect(join(page)).toBeVisible();
    await check();
    await join(page).click();
    await expect(panel(page).locator('tr.current')).toHaveCount(1);
    await settled(page);
    await check();
    await widerText(page);
    await check();
  });
}

test('both boards have the same heads, rows and switch of the period', async ({ app, seed, open }) => {
  const { birch } = await company(app, seed);
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }], member: true });
  befriend(app, aster, birch);
  const { page } = await open(aster);
  const look = () => panel(page).evaluate((root) => ['[role=tablist]', '#ratings-heading', '[data-window]', 'thead th:nth-child(3)', 'tbody tr:first-child', 'tbody tr:first-child th', '.rt-person b', '[data-fresh] p']
    .map((selector) => {
      const el = root.querySelector(selector);
      const { fontSize, fontWeight, color, paddingBlock, paddingInline, backgroundColor } = getComputedStyle(el);
      return [selector, el.offsetHeight, fontSize, fontWeight, color, paddingBlock, paddingInline, backgroundColor];
    }));
  await page.goto('/#/me/ratings');
  await expect(people(page)).toHaveCount(2);
  await settled(page);
  await still(page);
  const friends = await look();
  await board(page, 'Усі гравці').click();
  await expect(people(page)).toHaveCount(3);
  await settled(page);
  await page.mouse.move(0, 0);
  await still(page);
  expect(await look()).toEqual(friends);
});

test('reduced motion: nothing moves', async ({ app, seed, open }) => {
  await company(app, seed);
  const { page } = await open(await person(app, seed, 'Aster', { battles: [{ battles: 120, damage: 1000 }] }));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await recordMotion(page);
  await page.goto('/#/me/ratings');
  await board(page, 'Усі гравці').click();
  await expect(people(page)).toHaveCount(2);
  await period(page, '7 днів').click();
  await expect(people(page)).toHaveCount(3);
  await join(page).click();
  await expect(leave(page)).toBeVisible();
  const scripted = (await page.evaluate(() => window.takeMotion())).filter(({ frames }) => typeof frames !== 'string');
  expect(scripted).toEqual([]);
});
