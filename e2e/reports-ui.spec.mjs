// Phase 11.2: «Поскаржитись» from every place, sent to the real server. An answer is made up only
// where the server cannot be brought to it in a few steps (daily limits, a lost answer, a failure).
import { test, expect } from './fixtures.mjs';
import { addBattles, apiGet, apiSend, befriend, count, fits, setHidden, setLevels, setProfile } from './support/helpers.mjs';

const ACCEPTED = 'Якщо ваша попередня скарга на цю людину ще розглядається, нова не додається.';
const UNSURE = 'Не вдалося підтвердити, чи скаргу прийнято. Надіслати ще раз безпечно.';
const dialog = (page) => page.locator('dialog[data-report-dialog]');
const entry = (page) => page.locator('[data-report-open], [data-report-board]');
const more = (page, name) => page.locator('.me-view').getByLabel(`Інші дії — ${name}`, { exact: true });
const item = (page, name) => page.getByRole('button', { name: `Поскаржитись — ${name}`, exact: true });
const reason = (page) => dialog(page).getByLabel('Що сталося');
const details = (page) => dialog(page).getByRole('textbox');
const submit = (page) => dialog(page).getByRole('button', { name: 'Надіслати скаргу' });
const alsoBlock = (page) => dialog(page).getByRole('button', { name: 'Також заблокувати' });
const feedback = (page) => page.locator('.me-view .me-feedback');

// The reports the page sends. They reach the server unless `answer` (it gets the number of the report,
// from 1) makes up another one.
async function reports(page, answer = () => null) {
  const sent = [];
  await page.route('**/api/me/reports', async (route) => {
    sent.push({ body: route.request().postDataJSON(), headers: route.request().headers(), method: route.request().method() });
    const made = await answer(sent.length);
    if (!made) return route.continue().catch(() => {});
    if (made.abort) return route.abort('connectionfailed');
    return route.fulfill({ status: made.status, json: made.body }).catch(() => {});
  });
  return sent;
}
// What the server has kept, oldest first.
const filed = (app) => app.db.prepare(`SELECT u.public_id AS about, r.rule, coalesce(r.text, '') AS text
  FROM reports r JOIN moderation_cases c ON c.id = r.case_id JOIN users u ON u.id = c.user_id ORDER BY r.created_at, r.n`).all()
  .map((row) => ({ ...row }));
const gate = () => { let release; const held = new Promise((resolve) => { release = resolve; }); return { held, release }; };

let nextGame = 0;
test.beforeEach(() => { nextGame = 900; });

async function person(app, seed, name, { battles = [], member = false, open = [] } = {}) {
  const id = ++nextGame;
  const user = await seed({ google: `g-report-${id}`, games: [id] });
  setProfile(app, user, { name });
  for (const row of battles) addBattles(app, id, row);
  setLevels(app, user, 'friends', ...(member ? ['stats'] : []), ...open);
  if (member) setLevels(app, user, 'public', 'leaderboard');
  return user;
}
function asks(app, from, to) {
  const [lo, hi] = [from.userId, to.userId].sort();
  const at = Math.floor(Date.now() / 1000) - 60;
  app.db.prepare(`INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at)
    VALUES (?,?,'pending',?,?,?)`).run(lo, hi, from.userId, at, at);
}
async function company(app, seed, name = 'Birch') {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 140, damage: 1000, wins: 60 }] });
  const birch = await person(app, seed, name, { battles: [{ battles: 140, damage: 2000, wins: 70 }], member: true });
  return { aster, birch };
}
async function visit(open, user, path) {
  const { page, context } = await open(user);
  const sent = await reports(page);
  await page.goto(path);
  return { page, context, sent };
}
// Opens the form for one person through the «…» menu.
async function openFor(page, name) {
  await more(page, name).click();
  await item(page, name).click();
  await expect(dialog(page)).toBeVisible();
}
async function send(page, value = '1', text = '') {
  await reason(page).selectOption(value);
  if (text) await details(page).fill(text);
  await submit(page).click();
}
async function accepted(page) {
  await expect(dialog(page).locator('[data-report-result] b')).toHaveText('Скаргу прийнято');
  await expect(dialog(page).locator('[data-report-result] p')).toContainText(ACCEPTED);
  await expect(dialog(page).locator('[data-report-result]')).toBeFocused();
}
const blocks = (app) => count(app, "SELECT count(*) n FROM user_blocks");

// --- the places ------------------------------------------------------------------------------

test('a friend in the list: the form, what it sends, and the block offered after it', async ({ app, seed, open }) => {
  const { aster, birch } = await company(app, seed);
  befriend(app, aster, birch);
  const { page, sent } = await visit(open, aster, '/#/me/friends');
  await openFor(page, 'Birch');
  await expect(dialog(page).getByRole('heading')).toHaveText('Поскаржитись на «Birch»');
  const options = await reason(page).locator('option').allTextContents();
  expect(options).toEqual(['Виберіть причину', '1. Непристойне ім’я чи опис', '2. Видавання себе за іншого', '3. Набридання запитами',
    '4. Погрози й ненависть', '5. Шахрайство', '6. Фальшиві профілі', '7. Злам і підробка', 'Інше']);
  await submit(page).click(); // no reason yet
  await expect(dialog(page)).toBeVisible();
  expect(sent).toHaveLength(0);
  await reason(page).selectOption('5');
  await expect(dialog(page).locator('#report-reason')).toHaveText('Випрошує пароль, код чи гроші, дає підроблене посилання');
  await details(page).fill('  Просить код  ');
  await expect(dialog(page).locator('.me-count')).toHaveText('15/500');
  await expect(details(page)).toHaveAttribute('maxlength', '500');
  await expect(dialog(page)).toContainText('може здогадатися сама');
  await submit(page).click();
  await accepted(page);
  expect(sent).toHaveLength(1);
  expect(sent[0].method).toBe('POST');
  expect(sent[0].body).toEqual({ to: birch.publicId, rule: 5, text: 'Просить код' });
  expect(sent[0].headers['x-csrf-token']).toBeTruthy();
  expect(filed(app)).toEqual([{ about: birch.publicId, rule: 5, text: 'Просить код' }]);
  // The existing block, with its own question.
  await alsoBlock(page).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.locator('.friends-person')).toContainText('Заблокувати профіль?');
  await expect(page.getByRole('button', { name: 'Підтвердити', exact: true })).toBeFocused();
  expect(blocks(app)).toBe(0);
  await page.getByRole('button', { name: 'Підтвердити', exact: true }).click();
  await expect(feedback(page)).toHaveText('Профіль заблоковано');
  expect(blocks(app)).toBe(1);
});

test('the page of a friend: report, then block', async ({ app, seed, open }) => {
  const { aster, birch } = await company(app, seed);
  befriend(app, aster, birch);
  const { page, sent } = await visit(open, aster, '/#/me/friends/' + birch.publicId);
  await openFor(page, 'Birch');
  await send(page, '2');
  await accepted(page);
  expect(sent[0].body).toEqual({ to: birch.publicId, rule: 2, text: '' });
  expect(filed(app)).toEqual([{ about: birch.publicId, rule: 2, text: '' }]);
  await alsoBlock(page).click();
  await page.getByRole('button', { name: 'Підтвердити', exact: true }).click();
  await expect(page.locator('.friend-page')).toContainText('Профіль недоступний');
  expect(blocks(app)).toBe(1);
});

test('an incoming request, in «Друзі» and in the notifications, before the decision', async ({ app, seed, open }) => {
  const { aster, birch } = await company(app, seed);
  asks(app, birch, aster);
  const { page, sent } = await visit(open, aster, '/#/me/friends');
  await page.locator('.friends-panel').getByRole('tab', { name: /Запити/ }).click();
  await openFor(page, 'Birch');
  await send(page, '3');
  await accepted(page);
  await expect(alsoBlock(page)).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Закрити' }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(more(page, 'Birch')).toBeFocused();
  await expect(page.getByRole('button', { name: 'Прийняти — Birch' })).toBeVisible();

  await page.goto('/#/me/notifications');
  await openFor(page, 'Birch');
  await send(page, '3');
  await accepted(page);
  await alsoBlock(page).click();
  await page.getByRole('button', { name: 'Підтвердити', exact: true }).click();
  await expect(feedback(page)).toHaveText('Профіль заблоковано');
  expect(sent.map((s) => s.body)).toEqual([{ to: birch.publicId, rule: 3, text: '' }, { to: birch.publicId, rule: 3, text: '' }]);
  // The second one was accepted with the same words and not added.
  expect(filed(app)).toEqual([{ about: birch.publicId, rule: 3, text: '' }]);
});

test('the list of blocked people: no name and no block offered', async ({ app, seed, open }) => {
  const { aster, birch } = await company(app, seed);
  const { page, sent } = await visit(open, aster, '/#/me/friends');
  expect((await apiSend(page, 'PUT', '/api/me/blocks/' + birch.publicId, {})).status).toBe(200);
  await page.locator('.friends-panel').getByRole('tab', { name: 'Заблоковані' }).click();
  await openFor(page, 'Заблокований профіль');
  await expect(dialog(page).getByRole('heading')).toHaveText('Поскаржитись на профіль');
  await expect(dialog(page)).not.toContainText('Birch');
  await send(page, '4');
  await accepted(page);
  await expect(alsoBlock(page)).toHaveCount(0);
  expect(sent[0].body).toEqual({ to: birch.publicId, rule: 4, text: '' });
  expect(filed(app)).toEqual([{ about: birch.publicId, rule: 4, text: '' }]);
});

test('the rating of all players: a row of somebody else, sent as the board was asked for', async ({ app, seed, open }) => {
  const { aster, birch } = await company(app, seed);
  setLevels(app, aster, 'friends', 'stats');
  setLevels(app, aster, 'public', 'leaderboard');
  await person(app, seed, 'Cedar', { battles: [{ battles: 140, damage: 3000, wins: 80 }], member: true });
  const { page, sent } = await visit(open, aster, '/#/me/ratings/all');
  const panel = page.locator('.ratings-panel');
  await panel.getByRole('group', { name: 'Період' }).getByRole('button', { name: '7 днів' }).click();
  await panel.getByRole('columnheader').getByRole('button', { name: /шкода/i }).click();
  await expect(panel.locator('tbody tr')).toHaveCount(3);
  const board = (await apiGet(page, '/api/me/ratings/global?window=d7&sort=damage')).body;
  await panel.getByRole('button', { name: 'Поскаржитись на ім’я' }).click();
  await expect(dialog(page).getByRole('heading')).toHaveText('Поскаржитись на ім’я');
  const who = dialog(page).getByLabel('Гравець');
  expect(await who.locator('option').allTextContents()).toEqual(['1. Cedar', '2. Birch']);
  await who.selectOption({ label: '2. Birch' });
  await send(page, '1', 'Лайка в імені');
  await accepted(page);
  await expect(alsoBlock(page)).toHaveCount(0);
  const row = board.rows.find((r) => r.name === 'Birch');
  expect(sent[0].body).toEqual({ board: { period: 'd7', sort: 'damage', place: row.place, name: 'Birch' }, rule: 1, text: 'Лайка в імені' });
  expect(JSON.stringify(sent[0].body)).not.toContain(birch.publicId);
  expect(filed(app)).toEqual([{ about: birch.publicId, rule: 1, text: 'Лайка в імені' }]);
  await dialog(page).getByRole('button', { name: 'Закрити' }).click();
  await expect(panel.getByRole('button', { name: 'Поскаржитись на ім’я' })).toBeFocused();
});

test('a rating with nobody but oneself offers nothing to report', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster', { battles: [{ battles: 140, damage: 1000, wins: 60 }], member: true });
  const { page } = await visit(open, aster, '/#/me/ratings/all');
  await expect(page.locator('.ratings-panel tbody tr')).toHaveCount(1);
  await expect(entry(page)).toHaveCount(0);
});

test('without moderation there is no button anywhere', async ({ app, seed, open }) => {
  app.env.MODERATION = 'disabled';
  const { aster, birch } = await company(app, seed);
  const cedar = await person(app, seed, 'Cedar');
  const dahlia = await person(app, seed, 'Dahlia');
  befriend(app, aster, birch);
  asks(app, cedar, aster);
  const { page } = await visit(open, aster, '/#/me/friends');
  expect((await apiSend(page, 'PUT', '/api/me/blocks/' + dahlia.publicId, {})).status).toBe(200);
  const friends = page.locator('.friends-panel');
  await expect(more(page, 'Birch')).toBeVisible();
  await expect(entry(page)).toHaveCount(0);
  await friends.getByRole('tab', { name: /Запити/ }).click();
  await expect(more(page, 'Cedar')).toBeVisible();
  await expect(entry(page)).toHaveCount(0);
  await friends.getByRole('tab', { name: 'Заблоковані' }).click();
  await expect(page.getByRole('button', { name: /Розблокувати/ })).toBeVisible();
  await expect(more(page, 'Заблокований профіль')).toHaveCount(0);
  await page.goto('/#/me/friends/' + birch.publicId);
  await expect(more(page, 'Birch')).toBeVisible();
  await expect(entry(page)).toHaveCount(0);
  await page.goto('/#/me/notifications');
  await expect(more(page, 'Cedar')).toBeVisible();
  await expect(entry(page)).toHaveCount(0);
  await page.goto('/#/me/ratings/all');
  await expect(page.locator('.ratings-panel tbody tr')).toHaveCount(1);
  await expect(entry(page)).toHaveCount(0);
});

test('the flag is read once, however many pages are opened', async ({ app, seed, open }) => {
  const { aster, birch } = await company(app, seed);
  befriend(app, aster, birch);
  const { page } = await open(aster);
  let asked = 0;
  page.on('request', (r) => { if (r.url().endsWith('/api/auth/config')) asked++; });
  await page.goto('/#/me/friends');
  await more(page, 'Birch').click();
  await expect(item(page, 'Birch')).toBeVisible();
  await page.goto('/#/me/friends/' + birch.publicId);
  await expect(more(page, 'Birch')).toBeVisible();
  await page.goto('/#/me/notifications');
  await expect(page.locator('.notices-panel')).toBeVisible();
  expect(asked).toBe(1);
});

// --- the answers -----------------------------------------------------------------------------

async function friendForm(app, seed, open, answer) {
  const { aster, birch } = await company(app, seed);
  befriend(app, aster, birch);
  const { page } = await open(aster);
  const sent = await reports(page, answer);
  await page.goto('/#/me/friends');
  await openFor(page, 'Birch');
  return { page, sent, aster, birch };
}

for (const [error, more_, heading, detail] of [
  ['rate_limited', { status: 429 }, 'На сьогодні досить', 'Можна надіслати 5 скарг на добу. Заблокувати людину можна будь-коли'],
  ['reports_full', { status: 429 }, 'Сьогодні скарг забагато', 'Спробуйте завтра. Заблокувати людину можна вже зараз'],
  ['reports_off', { status: 403, until: Date.UTC(2027, 0, 24, 12) / 1000 }, /^Скарги вимкнено до 24 .*2027/, 'Три ваші скарги за рік виявились неправдивими. Блокувати людей можна й далі'],
]) {
  test(`the answer ${error} ends the form with its reason`, async ({ app, seed, open }) => {
    const { status, ...body } = more_;
    const { page, sent } = await friendForm(app, seed, open, () => ({ status, body: { error, ...body } }));
    await send(page);
    await expect(dialog(page).locator('[data-report-result] b')).toHaveText(heading);
    await expect(dialog(page).locator('[data-report-result] p')).toHaveText(detail);
    await expect(dialog(page).locator('form')).toHaveCount(0);
    await expect(alsoBlock(page)).toHaveCount(0);
    await dialog(page).getByRole('button', { name: 'Закрити' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(more(page, 'Birch')).toBeFocused();
    expect(sent).toHaveLength(1);
  });
}

test('a changed rating: the server says so, and it is read again', async ({ app, seed, open }) => {
  const { aster, birch } = await company(app, seed);
  const { page, sent } = await visit(open, aster, '/#/me/ratings/all');
  let read = 0;
  page.on('request', (r) => { if (r.url().includes('/api/me/ratings/global')) read++; });
  await page.getByRole('button', { name: 'Поскаржитись на ім’я' }).click();
  setProfile(app, birch, { name: 'Maple' }); // the place no longer shows the chosen name
  const before = read;
  await send(page);
  await expect(dialog(page).locator('[data-report-result] b')).toHaveText('Рейтинг оновився, відкрийте його знову');
  await expect(dialog(page).locator('[data-report-result] p')).toHaveText('Скаргу не надіслано');
  await expect.poll(() => read).toBeGreaterThan(before);
  expect(sent).toHaveLength(1);
  expect(filed(app)).toEqual([]);
});

test('a lost answer and a server failure keep the form, and a repeat goes through', async ({ app, seed, open }) => {
  const answers = [{ abort: true }, { status: 500, body: {} }, { status: 400, body: { error: 'bad_request' } }, null];
  const { page, sent } = await friendForm(app, seed, open, (n) => answers[n - 1]);
  await send(page, '1', 'Текст лишається');
  const problem = dialog(page).getByRole('alert');
  await expect(problem).toHaveText(UNSURE);
  await expect(details(page)).toHaveValue('Текст лишається');
  await submit(page).click();
  await expect(problem).toHaveText(UNSURE);
  await submit(page).click();
  await expect(problem).toHaveText('Не вдалося надіслати скаргу');
  await submit(page).click();
  await accepted(page);
  expect(sent).toHaveLength(4);
  expect(filed(app)).toHaveLength(1);
});

test('an ended session leads to the sign-in page', async ({ app, seed, open }) => {
  const { page } = await friendForm(app, seed, open, () => ({ status: 401, body: { error: 'login_required' } }));
  await send(page);
  await expect(page).toHaveURL(/#\/auth\/login$/);
  await expect(dialog(page)).toHaveCount(0);
});

test('«Інше» needs words', async ({ app, seed, open }) => {
  const { page, sent, birch } = await friendForm(app, seed, open);
  await reason(page).selectOption('0');
  await expect(dialog(page)).toContainText('обов’язково, до 500 символів');
  await submit(page).click();
  await expect(details(page)).toBeFocused();
  await details(page).fill('   \n ');
  await submit(page).click();
  await expect(dialog(page).locator('form')).toBeVisible();
  expect(sent).toHaveLength(0);
  await details(page).fill('Пояснення');
  await submit(page).click();
  await accepted(page);
  expect(sent.map((s) => s.body)).toEqual([{ to: birch.publicId, rule: 0, text: 'Пояснення' }]);
  expect(filed(app)).toEqual([{ about: birch.publicId, rule: 0, text: 'Пояснення' }]);
});

test('a double click sends once and does not press what comes after', async ({ app, seed, open }) => {
  const held = gate();
  const { page, sent } = await friendForm(app, seed, open, () => held.held.then(() => null));
  await reason(page).selectOption('1');
  await submit(page).dblclick();
  await expect(submit(page)).toBeDisabled();
  await details(page).press('Tab');
  held.release();
  await accepted(page);
  await alsoBlock(page).dispatchEvent('click', { detail: 2 });
  await expect(dialog(page)).toBeVisible();
  expect(sent).toHaveLength(1);
});

test('closed before the answer: the section says what came', async ({ app, seed, open }) => {
  const held = gate();
  const { page } = await friendForm(app, seed, open, () => held.held.then(() => null));
  await send(page);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  held.release();
  await expect(feedback(page)).toContainText('Скаргу прийнято');
  await expect(feedback(page)).toContainText(ACCEPTED);
});

test('«Правила» opens another tab, and a hidden page keeps what was typed', async ({ app, seed, open }) => {
  const { page } = await friendForm(app, seed, open);
  await reason(page).selectOption('4');
  await details(page).fill('Незавершений текст');
  const popup = page.waitForEvent('popup');
  await dialog(page).getByRole('link', { name: 'Правила' }).click();
  const rules = await popup;
  await expect(rules.locator('.rules-page')).toBeVisible();
  await rules.close();
  await setHidden(page, true);
  const checked = page.waitForResponse('**/api/me/games');
  await setHidden(page, false);
  await checked;
  await expect(page.locator('.me-view')).toBeVisible();
  await expect(dialog(page)).toBeVisible();
  await expect(details(page)).toHaveValue('Незавершений текст');
  await expect(reason(page)).toHaveValue('4');
});

test('names of other people are only text', async ({ app, seed, open }) => {
  const hostile = 'A" data-x="1 &lt;img src=x&gt;';
  const { aster, birch } = await company(app, seed, hostile);
  befriend(app, aster, birch);
  const { page } = await visit(open, aster, '/#/me/friends');
  await openFor(page, hostile);
  await expect(dialog(page).getByRole('heading')).toHaveText(`Поскаржитись на «${hostile}»`);
  await page.keyboard.press('Escape');
  await page.goto('/#/me/ratings/all');
  await page.getByRole('button', { name: 'Поскаржитись на ім’я' }).click();
  await expect(dialog(page).getByLabel('Гравець').locator('option')).toHaveText([`1. ${hostile}`]);
  await expect(dialog(page).locator('img')).toHaveCount(0);
  expect(await page.evaluate(() => window.broken)).toBeUndefined();
});

test('the whole way by keyboard, the focus comes back', async ({ app, seed, open }) => {
  const { aster, birch } = await company(app, seed);
  befriend(app, aster, birch);
  const { page, sent } = await visit(open, aster, '/#/me/friends');
  await more(page, 'Birch').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(item(page, 'Birch')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(reason(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(more(page, 'Birch')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await submit(page).focus();
  await page.keyboard.press('Enter');
  await accepted(page);
  expect(sent).toHaveLength(1);
});

for (const width of [390, 320]) {
  test(`at ${width} px the form fits and its targets are 44 px`, async ({ app, seed, open }) => {
    const name = 'W'.repeat(32);
    const { aster, birch } = await company(app, seed, name);
    befriend(app, aster, birch);
    const { page } = await open(aster);
    await page.setViewportSize({ width, height: 760 });
    await page.goto('/#/me/friends');
    await openFor(page, name);
    // It comes in slightly smaller than it is.
    await dialog(page).evaluate((box) => Promise.all(box.getAnimations().map((animation) => animation.finished)));
    expect(await fits(page)).toBe(true);
    expect(await dialog(page).evaluate((box) => box.scrollWidth <= box.clientWidth)).toBe(true);
    for (const control of [reason(page), submit(page), dialog(page).getByRole('button', { name: 'Скасувати' })]) {
      expect((await control.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
  });
}
