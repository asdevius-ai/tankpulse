// Phase 07.4: the page of a friend at #/me/friends/<public_id> and the links to it.
import { test, expect } from './fixtures.mjs';
import { addBattles, apiGet, apiSend, befriend, cookieFor, count, fits, recordMotion, setHidden, setLevels, setProfile, still, holdEnter, readAll, RELATION_LISTS, routeOnce } from './support/helpers.mjs';

const PATH = '/api/me/social/friends/';
const url = (user) => '/#/me/friends/' + user.publicId;
const view = (page) => page.locator('.friend-page');
const heading = (page) => page.locator('#friend-heading');
const tab = (page, name) => view(page).getByRole('tab', { name, exact: true });
const action = (page, verb, name) => view(page).getByRole('button', { name: `${verb} — ${name}`, exact: true });
const more = (page, name) => view(page).getByLabel(`Інші дії — ${name}`, { exact: true });
const people = (page) => view(page).locator('.friends-person');
const focusWindow = (page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));
const GONE = 'Профіль недоступний';
const NOTHING = 'Статистики для показу немає';

let nextGame = 0;
test.beforeEach(() => { nextGame = 500; });

async function person(app, seed, name, { battles = [], open: categories = [], games = 1, bio } = {}) {
  const ids = Array.from({ length: games }, () => ++nextGame);
  const user = await seed({ google: `g-page-${name}`, games: ids });
  setProfile(app, user, { name, bio });
  for (const entry of battles) addBattles(app, ids[0], entry);
  setLevels(app, user, 'friends', ...categories);
  return { ...user, games: ids };
}
const ALL = ['profile', 'games', 'stats', 'battles', 'friends', 'achievements'];

async function pair(app, seed, { mine = {}, theirs = {} } = {}) {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 60, damage: 1500, wins: 33 }], ...mine });
  const birch = await person(app, seed, 'Birch', { battles: [{ battles: 80, damage: 1200, wins: 40, frags: 100, survived: 20 }], open: ALL, bio: 'Synthetic bio\nsecond line', ...theirs });
  befriend(app, aster, birch);
  return { aster, birch };
}

test('the card, the links from the list and the rating, back, forward and reload', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const { page } = await open(aster);
  await page.goto('/#/me/friends');
  await page.locator('.friends-panel').getByRole('link', { name: /Birch/ }).click();
  await expect(page).toHaveURL(new RegExp('#/me/friends/' + birch.publicId + '$'));
  await expect(heading(page)).toHaveText('Birch');
  await expect(view(page)).toContainText('Synthetic bio');
  await expect(view(page)).toContainText('Друзі з ');
  await expect(view(page)).toContainText(`P${birch.games[0]} · EU`);
  await expect(page.getByRole('navigation', { name: 'Розділи профілю' }).getByRole('link', { name: 'Друзі', exact: true })).toHaveAttribute('aria-current', 'page');
  // The strip above still belongs to the viewer.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Aster');
  await page.reload();
  await expect(heading(page)).toHaveText('Birch');
  await page.goBack();
  await expect(page.locator('#friends-heading')).toBeVisible();
  await page.goForward();
  await expect(heading(page)).toHaveText('Birch');
  await view(page).getByRole('link', { name: 'До друзів' }).click();
  await expect(page.locator('#friends-heading')).toBeVisible();
  await page.goto('/#/me/ratings');
  await page.locator('.ratings-panel').getByRole('link', { name: /Birch/ }).click();
  await expect(heading(page)).toHaveText('Birch');
});

test('the statistics and the comparison equal what each owner sees', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed, { theirs: { open: ['stats'], battles: [{ battles: 80, damage: 1234, wins: 41, days: 3, frags: 77, spotted: 130, survived: 23, xp: 51_000 }, { battles: 33, damage: 777, wins: 9, days: 14 }] } });
  const LABELS = ['Бої', 'Вінрейт', 'Сер. шкода', 'Фраги / бій', 'Засвіти / бій', 'Виживання', 'Сер. досвід'];
  const value = (root, label) => root.locator('.me-kpi').filter({ has: root.page().getByText(label, { exact: true }) }).locator('.v');
  const read = async (root) => { const out = []; for (const label of LABELS) out.push((await value(root, label).textContent()).trim()); return out; };
  async function owner(user, days, battles) {
    const { page } = await open(user);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#/me/stats');
    await page.getByRole('button', { name: days, exact: true }).click();
    const root = page.locator('.me-kpis').first();
    await expect(value(root, 'Бої')).toHaveText(battles);
    return [(await value(root, 'WN8 за період').textContent()).trim(), ...await read(root)];
  }
  const { page } = await open(aster);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(url(birch));
  for (const [days, battles, mineBattles] of [['30 днів', '113', '60'], ['7 днів', '80', '60']]) {
    const theirs = await owner(birch, days, battles);
    const mine = await owner(aster, days, mineBattles);
    await tab(page, 'Статистика').click();
    await view(page).getByRole('button', { name: days, exact: true }).click();
    await expect(value(view(page), 'Бої')).toHaveText(battles);
    expect(await read(view(page))).toEqual(theirs.slice(1));
    await expect(view(page).locator('.ring .center b')).toHaveText(theirs[0]);
    await tab(page, 'Порівняння').click();
    const line = async (label) => (await view(page).locator('tbody tr').filter({ has: page.getByRole('rowheader', { name: label, exact: true }) }).locator('td').allTextContents()).map((t) => t.trim());
    expect((await line('WN8')).slice(0, 2)).toEqual([mine[0], theirs[0]]);
    for (const [i, label] of LABELS.entries()) expect((await line(label)).slice(0, 2), label).toEqual([mine[i + 1], theirs[i + 1]]);
    expect((await line('Бої'))[2]).toBe('—');
  }
  // 1500 against 1234 for the viewer, who comes first in the table.
  await expect(view(page).locator('tbody tr').filter({ hasText: 'Сер. шкода' }).locator('.dl.up')).toHaveText('▲ 266');
});

test('a period without battles says so, and a small one names what a place needs', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed, { theirs: { open: ['stats'], battles: [{ battles: 12, damage: 1000, days: 15 }] } });
  const { page } = await open(aster);
  await page.goto(url(birch));
  await expect(view(page)).toContainText('Для місця в рейтингу потрібно від 50 боїв');
  await view(page).getByRole('button', { name: '7 днів', exact: true }).click();
  await expect(view(page)).toContainText('За цей період боїв немає');
  await tab(page, 'Порівняння').click();
  await expect(view(page).locator('tbody .dl')).toHaveCount(0);
  await expect(view(page).getByRole('button', { name: '7 днів', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('closed and empty look the same and the page says neither', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 60, damage: 1500 }] });
  // The same name, because only the reason may differ.
  const closed = await person(app, seed, 'Closed', { battles: [{ battles: 60, damage: 1500 }], bio: 'hidden bio' });
  const empty = await person(app, seed, 'Empty', { open: ALL });
  const third = await person(app, seed, 'Third');
  for (const user of [closed, empty]) { setProfile(app, user, { name: 'Birch', bio: user === closed ? 'hidden bio' : '' }); befriend(app, aster, user); }
  befriend(app, closed, third);
  setLevels(app, empty, 'private', 'games');
  const { page } = await open(aster);
  const seen = [];
  for (const user of [closed, empty]) {
    const texts = [];
    await page.goto(url(user));
    await expect(heading(page)).toHaveText('Birch');
    for (const name of ['Статистика', 'Порівняння', 'Історія боїв', 'Друзі', 'Нагороди']) {
      await tab(page, name).click();
      await expect(view(page).locator('.me-empty')).toHaveCount(1);
      texts.push(await view(page).innerText());
    }
    seen.push(texts);
  }
  expect(seen[0]).toEqual(seen[1]);
  expect(seen[0][0]).toContain(NOTHING);
  expect(seen[0][1]).toContain(NOTHING);
  expect(seen[0][2]).toContain('Боїв для показу немає');
  expect(seen[0][3]).toContain('Поки нікого показати');
  expect(seen[0][4]).toContain('Нагород для показу немає');
  expect(seen[0].join()).not.toMatch(/hidden bio|закри/);
});

test('without a main account or battles of their own the viewer still sees the friend', async ({ app, seed, open }) => {
  const birch = await person(app, seed, 'Birch', { battles: [{ battles: 80, damage: 1200 }], open: ['stats'] });
  for (const [name, games, note] of [['Fir', 0, 'прив’яжіть WG-акаунт'], ['Gale', 1, 'Ваших чисел ще немає']]) {
    const viewer = await person(app, seed, name, { games });
    befriend(app, viewer, birch);
    const { page } = await open(viewer);
    await page.goto(url(birch));
    await tab(page, 'Порівняння').click();
    await expect(view(page)).toContainText(note);
    await expect(view(page).locator('tbody tr')).toHaveCount(8);
    await expect(view(page).locator('tbody .dl')).toHaveCount(0);
  }
});

test('the friends of a friend show the relation and only the request that follows from it', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const names = ['Cedar', 'Dahlia', 'Elm', 'Fir'];
  const [cedar, dahlia, elm, fir] = await Promise.all(names.map((name) => person(app, seed, name, { games: 0, open: ['friends'] })));
  for (const user of [cedar, dahlia, elm, fir]) befriend(app, birch, user);
  befriend(app, aster, cedar);
  const { page } = await open(aster);
  expect((await apiSend((await open(elm)).page, 'POST', '/api/me/friend-requests', { to: aster.publicId })).status).toBe(201);
  expect((await apiSend(page, 'POST', '/api/me/friend-requests', { to: fir.publicId })).status).toBe(201);
  await page.goto(url(birch));
  await tab(page, 'Друзі').click();
  await expect(people(page)).toHaveCount(4);
  const row = (name) => people(page).filter({ has: page.getByText(name, { exact: true }) });
  await expect(row('Cedar').getByRole('link')).toHaveAttribute('href', '#/me/friends/' + cedar.publicId);
  await expect(row('Cedar').getByRole('button')).toHaveCount(0);
  await expect(row('Elm')).toContainText('Запит до вас');
  await expect(row('Fir')).toContainText('Очікує відповіді');
  await expect(row('Dahlia').getByRole('link')).toHaveCount(0);
  await expect(people(page).locator('details')).toHaveCount(0);

  await action(page, 'Надіслати запит', 'Dahlia').click();
  await expect(view(page).locator('.friends-feedback')).toHaveText('Запит надіслано');
  await expect(row('Dahlia')).toBeFocused();
  await expect(action(page, 'Скасувати', 'Dahlia')).toBeVisible();
  await action(page, 'Скасувати', 'Fir').click();
  await expect(action(page, 'Надіслати запит', 'Fir')).toBeVisible();
  // Elm's request is new, so it is counted on the bell and not beside «Друзі».
  await expect(page.locator('#bell b')).toHaveText('1');
  await expect(page.locator('.me-navigation .me-incoming-count')).toBeHidden();
  await action(page, 'Прийняти', 'Elm').click();
  await expect(view(page).locator('.friends-feedback')).toHaveText('Додано в друзі');
  await expect(row('Elm').getByRole('link')).toHaveAttribute('href', '#/me/friends/' + elm.publicId);
  await expect(page.locator('#bell b')).toBeHidden();
  await expect(page.locator('.me-navigation .me-incoming-count')).toBeHidden();
  await row('Elm').getByRole('link').click();
  await expect(heading(page)).toHaveText('Elm');
  await page.goBack();
  await expect(heading(page)).toHaveText('Birch');

  // An answered request in another tab and a refused one.
  await tab(page, 'Друзі').click();
  await page.route('**/api/me/friend-requests', (route) => route.fulfill({ status: 429, json: { error: 'rate_limited' } }));
  await action(page, 'Надіслати запит', 'Fir').click();
  await expect(view(page).getByRole('alert')).toHaveText('Забагато спроб. Спробуйте пізніше');
  await expect(action(page, 'Надіслати запит', 'Fir')).toBeFocused();
});

for (const [verb, sql, notice] of [
  ['Видалити', 'SELECT count(*) AS n FROM friendships', 'Видалено з друзів'],
  ['Заблокувати', 'SELECT 1 - count(*) AS n FROM user_blocks', 'Профіль заблоковано'],
]) {
  test(`${verb} on the page asks first, clears it in place and leaves nothing of the friend`, async ({ app, seed, open }) => {
    const { aster, birch } = await pair(app, seed);
    const { page } = await open(aster);
    await page.goto(url(birch));
    await expect(heading(page)).toHaveText('Birch');
    await more(page, 'Birch').click();
    await action(page, verb, 'Birch').click();
    await expect(view(page).getByRole('button', { name: 'Підтвердити' })).toBeFocused();
    await view(page).getByRole('button', { name: 'Назад' }).click();
    await expect(more(page, 'Birch')).toBeFocused();
    expect(count(app, sql)).toBe(1);

    await routeOnce(page, '**/api/me/{friends,blocks}/*', (route) => route.fulfill({ status: 503, json: { error: 'unavailable' } }));
    await more(page, 'Birch').click();
    await action(page, verb, 'Birch').click();
    await view(page).getByRole('button', { name: 'Підтвердити' }).click();
    await expect(view(page).getByRole('alert')).toHaveText('Не вдалося виконати запит');
    await expect(more(page, 'Birch')).toBeFocused();
    await expect(heading(page)).toHaveText('Birch');

    await more(page, 'Birch').click();
    await action(page, verb, 'Birch').click();
    await view(page).getByRole('button', { name: 'Підтвердити' }).click();
    await expect(view(page)).toContainText(GONE);
    await expect(view(page).locator('.friends-feedback')).toHaveText(notice);
    await expect(view(page).getByRole('link', { name: 'До друзів' })).toBeFocused();
    await expect(page.locator('body')).not.toContainText(/Birch|Synthetic bio/);
    expect(count(app, sql)).toBe(0);
    await page.reload();
    await expect(view(page)).toContainText(GONE);
  });
}

test('an action whose answer is lost is settled by the next reading', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  befriend(app, birch, await person(app, seed, 'Cedar', { games: 0, open: ['friends'] }));
  const { page } = await open(aster);
  await page.goto(url(birch));
  await tab(page, 'Друзі').click();
  const lose = async (route) => { await route.fetch(); await route.abort('connectionreset'); };
  await routeOnce(page, '**/api/me/friend-requests', lose);
  await action(page, 'Надіслати запит', 'Cedar').click();
  await expect(action(page, 'Скасувати', 'Cedar')).toBeVisible();
  await expect(view(page).getByRole('alert')).toHaveCount(0);
  await routeOnce(page, '**/api/me/friends/*', lose);
  await more(page, 'Birch').click();
  await action(page, 'Видалити', 'Birch').click();
  await view(page).getByRole('button', { name: 'Підтвердити' }).click();
  await expect(view(page)).toContainText(GONE);
  await expect(view(page).getByRole('alert')).toHaveCount(0);
});

test('after an unfriend the page is empty at once, also when the next reading fails', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const { page } = await open(aster);
  await page.goto(url(birch));
  await more(page, 'Birch').click();
  await action(page, 'Видалити', 'Birch').click();
  await page.route('**' + PATH + '*', (route) => route.abort('connectionfailed'));
  const read = page.waitForEvent('requestfailed', (r) => r.url().includes(PATH));
  await view(page).getByRole('button', { name: 'Підтвердити' }).click();
  await read;
  await expect(view(page)).toContainText(GONE);
  await expect(view(page).locator('.friends-feedback')).toHaveText('Видалено з друзів');
  await expect(page.locator('body')).not.toContainText(/Birch|Synthetic bio/);
});

test('every reason for 404 gives the same page', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const stranger = await person(app, seed, 'Cedar', { open: ALL });
  app.db.prepare('INSERT INTO user_blocks(blocker_id,blocked_id,created_at) VALUES (?,?,1)').run(stranger.userId, aster.userId);
  const { page } = await open(aster);
  const seen = [];
  for (const id of [stranger.publicId, crypto.randomUUID(), 'not-an-id', aster.publicId, encodeURIComponent('<img src=x>')]) {
    await page.goto('/#/me/friends/' + id);
    await expect(view(page)).toContainText(GONE);
    seen.push(await view(page).innerHTML());
  }
  expect(new Set(seen).size).toBe(1);
  // A friendship ended by the other side, while a question is open here.
  await page.goto(url(birch));
  await more(page, 'Birch').click();
  await action(page, 'Видалити', 'Birch').click();
  expect((await apiSend((await open(birch)).page, 'DELETE', '/api/me/friends/' + aster.publicId)).status).toBe(204);
  await focusWindow(page);
  await expect(view(page)).toContainText(GONE);
  await expect(page.locator('body')).not.toContainText(/Birch|Synthetic bio/);
  await expect(view(page).getByRole('link', { name: 'До друзів' })).toBeFocused();
});

test('what the friend closes in another session disappears at the next reading, field by field', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const cedar = await person(app, seed, 'Cedar', { open: ['friends'] });
  befriend(app, birch, cedar);
  const { page } = await open(aster);
  const { page: friend } = await open(birch);
  await page.goto(url(birch));
  await tab(page, 'Друзі').click();
  await expect(people(page)).toHaveCount(1);
  const close = async (category) => {
    expect((await apiSend(friend, 'PATCH', '/api/me/privacy', { [category]: 'private' })).status).toBe(200);
    await setHidden(page, true);
    await setHidden(page, false);
  };
  await close('friends');
  await expect(view(page)).toContainText('Поки нікого показати');
  await expect(page.locator('body')).not.toContainText('Cedar');
  await close('profile');
  await expect(page.locator('body')).not.toContainText('Synthetic bio');
  await close('games');
  await expect(view(page)).not.toContainText('P' + birch.games[0]);
  await tab(page, 'Порівняння').click();
  await expect(view(page).locator('tbody tr')).toHaveCount(8);
  await close('stats');
  await expect(view(page)).toContainText(NOTHING);
  await expect(view(page).locator('table')).toHaveCount(0);
  await expect(heading(page)).toHaveText('Birch');
});

// --- answers made by the test ------------------------------------------------------------------

const ID = '11111111-1111-4111-8111-111111111111';
const w = (battles, wn8) => ({ battles, wn8, winrate: 50, damage: 1000, frags: 1, spotted: 1, survived: 25, xp: 600 });
const answer = (more = {}) => ({ person: { public_id: ID, name: 'Birch', initials: 'BI', avatar: { kind: 'initials' }, relation: 'friend' },
  since: 1_790_000_000, updating: false, bio: null, games: null, friends: null,
  stats: { d7: w(30, 1500), d30: w(60, 1400), b100: w(100, 1450) }, me: { d7: w(30, 1000), d30: w(60, 1100), b100: w(100, 1200) }, ...more });
async function mock(page, make) {
  const calls = [];
  await page.route('**' + PATH + '*', async (route) => {
    calls.push(route);
    const { status = 200, body, abort } = await make(calls.length);
    return abort ? route.abort('connectionfailed') : route.fulfill({ status, json: body ?? { error: 'x' } });
  });
  return calls;
}

test('markup in a name, a description and a nick is shown as text', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  const evil = '<img src=x onerror="window.hacked=1">&amp;"\'';
  const base = answer();
  await mock(page, () => ({ body: { ...base, person: { ...base.person, name: evil }, bio: evil, games: [{ name: evil, region: evil, primary: true }],
    friends: [{ ...base.person, public_id: '"><b id=broken>', name: evil }] } }));
  await page.goto('/#/me/friends/' + ID);
  await expect(heading(page)).toHaveText(evil);
  await expect(view(page).locator('[data-who] > p')).toHaveText(evil);
  await expect(view(page).locator('.me-meta')).toContainText(evil);
  await tab(page, 'Друзі').click();
  await expect(people(page).locator('b')).toHaveText(evil);
  await expect(view(page).locator('img, #broken')).toHaveCount(0);
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
});

test('errors: a retry without data, a note beside old numbers, the sign-in page after 401', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  let next = { abort: true };
  await mock(page, () => next);
  await page.goto('/#/me/friends/' + ID);
  const retry = view(page).getByRole('button', { name: 'Спробувати ще раз' });
  await expect(view(page).getByRole('alert')).toHaveText('Не вдалося завантажити профіль');
  next = { status: 429, body: { error: 'rate_limited' } };
  await retry.click();
  await expect(view(page).getByRole('alert')).toContainText('Забагато запитів.');
  await expect(retry).toBeFocused();
  next = { body: answer() };
  await retry.click();
  await expect(heading(page)).toBeFocused();
  await expect(view(page).getByRole('alert')).toHaveCount(0);
  next = { status: 503 };
  await focusWindow(page);
  await expect(view(page)).toContainText('Не вдалося оновити числа');
  await expect(view(page).locator('.me-kpi')).toHaveCount(7);
  next = { body: answer() };
  await retry.click();
  await expect(view(page)).toContainText('Числа станом на');
  next = { status: 401, body: { error: 'login_required' } };
  await focusWindow(page);
  await expect(page).toHaveURL(/#\/auth\/login$/);
  await expect(page.locator('body')).not.toContainText('Birch');
});

test('a quiet repeat plays nothing, keeps the open menu and changes only the numbers', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await recordMotion(page);
  let body = answer();
  const calls = await mock(page, () => ({ body }));
  await page.goto('/#/me/friends/' + ID);
  await expect(view(page).locator('.me-kpi')).toHaveCount(7);
  await still(page);
  expect(await page.evaluate(() => window.takeMotion().length)).toBeGreaterThan(0);
  const again = async () => { const n = calls.length; await focusWindow(page); await expect.poll(() => calls.length).toBe(n + 1); await still(page); };
  await more(page, 'Birch').click();
  await still(page);
  await page.evaluate(() => window.takeMotion());
  await again();
  expect(await page.evaluate(() => window.takeMotion())).toEqual([]);
  body = answer({ stats: { ...body.stats, d30: w(61, 1405) }, bio: 'New words' });
  await again();
  await expect(view(page).locator('.me-kpi').first()).toContainText('61');
  await expect(view(page).locator('.ring .center b')).toHaveText('1 405');
  await expect(view(page)).toContainText('New words');
  expect(await page.evaluate(() => window.takeMotion())).toEqual([]);
  await expect(view(page).locator('details[open]')).toHaveCount(1);
});

test('repeats end with the page, and an answer after signing out shows nothing', async ({ app, seed, open }) => {
  const { page } = await open(await person(app, seed, 'Aster'));
  await page.clock.install();
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const calls = await mock(page, async (n) => { if (n === 3) await held; return { body: answer({ updating: true }) }; });
  await page.goto('/#/me/friends/' + ID);
  await expect(view(page)).toContainText('Оновлюємо числа…');
  await expect.poll(async () => { await page.clock.runFor(1000); return calls.length; }).toBe(3);
  await page.getByRole('link', { name: 'Безпека', exact: true }).click();
  await page.getByRole('button', { name: 'Вийти', exact: true }).click();
  await expect(page.locator('#auth-link')).toHaveText('Увійти');
  release();
  await page.clock.runFor(60_000);
  expect(calls.length).toBe(3);
  await expect(page.locator('body')).not.toContainText('Birch');
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain('Birch');
});

test('another account in the browser does not see the friend of the previous one', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const other = await person(app, seed, 'Cedar');
  const { page } = await open(aster);
  await page.goto(url(birch));
  await expect(heading(page)).toHaveText('Birch');
  await page.context().addCookies([cookieFor(app, other)]);
  await focusWindow(page);
  await expect(view(page)).toContainText(GONE);
  await expect(page.locator('body')).not.toContainText(/Birch|Aster/);
});

test('the tabs work from the keyboard and tell what is open', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const { page } = await open(aster);
  await page.goto(url(birch));
  await tab(page, 'Статистика').focus();
  for (const [key, name] of [['ArrowRight', 'Порівняння'], ['ArrowRight', 'Історія боїв'], ['ArrowRight', 'Друзі'], ['End', 'Нагороди'], ['ArrowRight', 'Статистика'], ['ArrowLeft', 'Нагороди'], ['Home', 'Статистика']]) {
    await page.keyboard.press(key);
    await expect(tab(page, name)).toBeFocused();
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
    await expect(view(page).getByRole('tabpanel', { name, exact: true })).toBeVisible();
  }
  await more(page, 'Birch').focus();
  await page.keyboard.press('Enter');
  await expect(action(page, 'Видалити', 'Birch')).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await expect(more(page, 'Birch')).toBeFocused();
  await expect(action(page, 'Видалити', 'Birch')).toBeHidden();
});

for (const width of [1440, 390, 320]) {
  test(`the page fits ${width} px in every tab`, async ({ app, seed, open }) => {
    const { aster, birch } = await pair(app, seed, { theirs: { bio: 'Щ'.repeat(280) } });
    setProfile(app, birch, { name: 'Щ'.repeat(32), bio: 'Щ'.repeat(280) });
    const cedar = await person(app, seed, 'Cedar', { open: ['friends'] });
    befriend(app, birch, cedar);
    const { page } = await open(aster);
    await page.setViewportSize({ width, height: 800 });
    await page.goto(url(birch));
    for (const name of ['Статистика', 'Порівняння', 'Історія боїв', 'Друзі', 'Нагороди']) {
      await tab(page, name).click();
      if (name === 'Історія боїв') await expect(view(page).locator('.me-battle')).toHaveCount(1);
      if (name === 'Нагороди') await expect(view(page).locator('[data-badge]')).not.toHaveCount(0);
      await still(page);
      expect(await fits(page), name).toBe(true);
      for (const target of await view(page).locator('a:not(.me-note a), button:visible, summary').all()) {
        const lower = width > 760 && await target.evaluate((element) => element.matches('[data-window], [data-days], [data-result], [data-sort], select'));
        expect((await target.boundingBox()).height).toBeGreaterThan(lower ? 29.9 : 43.9);
      }
    }
    await view(page).locator('summary').click();
    await view(page).getByRole('button', { name: /^Видалити/ }).click();
    expect(await fits(page)).toBe(true);
    const confirm = await view(page).getByRole('button', { name: 'Підтвердити' }).boundingBox();
    expect(confirm.x + confirm.width).toBeLessThanOrEqual(width);
  });
}

test('reduced motion: nothing moves', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const { page } = await open(aster);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await recordMotion(page);
  await page.goto(url(birch));
  for (const name of ['Порівняння', 'Історія боїв']) await tab(page, name).click();
  await expect(view(page).locator('.me-battle')).toHaveCount(1);
  await tab(page, 'Нагороди').click();
  await expect(view(page).locator('[data-badge]')).not.toHaveCount(0);
  for (const name of ['Друзі', 'Статистика']) await tab(page, name).click();
  await expect(view(page).locator('.me-kpi').first()).toContainText('80');
  expect((await page.evaluate(() => window.takeMotion())).filter(({ frames }) => typeof frames !== 'string')).toEqual([]);
});

test('the privacy form tells the truth about what friends see', async ({ app, seed, open }) => {
  const { aster } = await pair(app, seed);
  const { page } = await open(aster);
  await page.goto('/#/me/settings');
  const form = page.locator('[data-privacy]');
  await expect(form.locator('.me-note')).toContainText('друзі бачать ці розділи на вашій сторінці');
  await expect(form.locator('.me-note')).toContainText('бої до прив’язки теж враховано');
  await expect(form.locator('.me-note')).toContainText('В історії боїв друзі бачать підтверджені бої основного акаунта. Деталі боїв лишаються закритими.');
  await expect(form).toContainText('Кожен бій: точний час, танк, результат і всі показники, також до прив’язки акаунта. З боїв видно й статистику');
  await expect(form).not.toContainText('Списку боїв друзі не бачать');
  await expect(form).not.toContainText('сторінки друга на сайті ще немає');
  await expect(form).not.toContainText('збігається з ніком');
  setProfile(app, aster, { name: 'p' + aster.games[0] });
  await page.reload();
  await expect(form).toContainText('Ім’я вашого профілю збігається з ніком, тому нік видно й так');
  // The longer hints leave both levels side by side on a telephone.
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await fits(page)).toBe(true);
    for (const group of await form.getByRole('radiogroup').all()) {
      const tops = await group.locator('label').evaluateAll((labels) => labels.map((label) => label.offsetTop));
      expect(new Set(tops).size).toBe(1);
    }
  }
  await page.goto('/#/me/friends');
  await page.getByRole('tab', { name: 'Знайти' }).click();
  await expect(page.getByLabel('Хто може знайти мене', { exact: true })).toHaveAccessibleDescription(/«Ніхто» також прибирає вас зі списків/);
  expect((await apiGet(page, '/api/me/social/settings')).body.discoverability).toBe('code');
});

test('a lost block of somebody who has unfriended meanwhile keeps the problem, a held Enter asks only', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const { page } = await open(aster);
  await page.goto(url(birch));
  let blocks = 0;
  await page.route('**/api/me/blocks/*', async (route) => {
    blocks++;
    app.db.prepare('DELETE FROM friendships').run();
    await route.fulfill({ status: 503, json: { error: 'unavailable' } });
  });
  await more(page, 'Birch').click();
  await holdEnter(page, action(page, 'Заблокувати', 'Birch'));
  await expect(view(page).getByRole('button', { name: 'Підтвердити' })).toBeFocused();
  expect(blocks).toBe(0);
  await readAll(page, RELATION_LISTS, () => view(page).getByRole('button', { name: 'Підтвердити' }).click());
  await expect(view(page)).toContainText(GONE);
  await expect(view(page).getByRole('alert')).toHaveText('Не вдалося виконати запит');
});
