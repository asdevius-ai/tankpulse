// The form of the privacy settings when what it shows is old or an answer is lost.
import { test, expect } from './fixtures.mjs';
import { addBattles, apiSend, cookieFor, setHidden, setLevels, setProfile } from './support/helpers.mjs';

const form = (page) => page.locator('[data-privacy]');
const choice = (page, name) => form(page).getByRole('radiogroup', { name, exact: true });
const pick = (page, name, level) => choice(page, name).getByLabel(level).check();
const save = (page) => form(page).getByRole('button', { name: 'Зберегти приватність' }).click();
const said = (page) => form(page).locator('[role=status]');
const HISTORY = 'Історія боїв';

let game = 0;
test.beforeEach(() => { game = 870; });
async function visit(app, seed, open, name = 'Aster', ids = [++game]) {
  const user = await seed({ google: `g-settings-${ids[0]}`, games: ids });
  setProfile(app, user, { name });
  addBattles(app, ids[0], { battles: 120, damage: 1000 });
  const { page } = await open(user);
  const sent = [];
  page.on('request', (r) => { if (r.method() === 'PATCH' && r.url().endsWith('/api/me/privacy')) sent.push(r.postDataJSON()); });
  await page.goto('/#/me/settings');
  await expect(form(page)).toBeVisible();
  const level = (category) => app.db.prepare('SELECT level FROM user_privacy WHERE user_id = ? AND category = ?').get(user.userId, category)?.level ?? 'private';
  return { user, page, sent, level };
}
// Counts by itself: with `times` of Playwright a reading that passes through uses up the turn, and the
// removal of the handler can meet a request that is still being handled.
function onChange(page, answer, { times = Infinity } = {}) {
  let left = times;
  return page.route('**/api/me/privacy', (route) => (route.request().method() === 'PATCH' && left-- > 0 ? answer(route) : route.fallback()));
}
// The server does it, and the answer does not arrive.
const lose = async (route) => { await route.fetch(); await route.abort('connectionreset'); };
const refuse = (route) => route.fulfill({ status: 503, json: { error: 'unavailable' } });

test('an opening whose answer is lost counts as saved, and the closing after it is sent', async ({ app, seed, open }) => {
  const { page, sent, level } = await visit(app, seed, open);
  await onChange(page, lose, { times: 1 });
  await pick(page, HISTORY, 'Друзі');
  await save(page);
  await expect(said(page)).not.toHaveText('');
  const first = await said(page).textContent();
  expect(level('battles')).toBe('friends');
  await pick(page, HISTORY, 'Лише я');
  await save(page);
  await expect.poll(() => level('battles')).toBe('private');
  expect(first).toBe('Зміни збережено.');
  await expect(said(page)).toHaveText('Зміни збережено.');
  expect(sent).toEqual([{ battles: 'friends' }, { battles: 'private' }]);
});

test('a lost answer without a new reading: the closing is sent all the same', async ({ app, seed, open }) => {
  const { page, sent, level } = await visit(app, seed, open);
  await page.route('**/api/me/privacy', (route) => (route.request().method() === 'PATCH' ? lose(route) : route.abort('connectionreset')));
  await pick(page, HISTORY, 'Друзі');
  await save(page);
  await expect(said(page)).toHaveText('Не вдалося підтвердити, чи збережено. Спробуйте ще раз.');
  expect(level('battles')).toBe('friends');
  await page.unroute('**/api/me/privacy');
  await pick(page, HISTORY, 'Лише я');
  await save(page);
  await expect.poll(() => level('battles')).toBe('private');
  await expect(said(page)).toHaveText('Зміни збережено.');
  expect(sent.at(-1)).toEqual({ battles: 'private' });
});

test('a tab left open: a row moved there and back is sent, the others are not', async ({ app, seed, open }) => {
  const { user, page, sent, level } = await visit(app, seed, open);
  setLevels(app, user, 'friends', 'battles', 'stats', 'friends');
  await pick(page, HISTORY, 'Друзі');
  await pick(page, HISTORY, 'Лише я');
  await save(page);
  await expect.poll(() => level('battles')).toBe('private');
  await expect(said(page)).toHaveText('Зміни збережено. Рівні тим часом змінилися, показано нові.');
  expect(sent).toEqual([{ battles: 'private' }]);
  expect([level('battles'), level('stats'), level('friends')]).toEqual(['private', 'friends', 'friends']);
  await expect(choice(page, 'Статистика').getByLabel('Друзі')).toBeChecked();
  // Nothing touched: nothing sent, but the news is told.
  setLevels(app, user, 'private', 'stats');
  await save(page);
  await expect(said(page)).toHaveText('Рівні тим часом змінилися, показано нові.');
  await expect(choice(page, 'Статистика').getByLabel('Лише я')).toBeChecked();
  await save(page);
  await expect(said(page)).toHaveText('Змін немає.');
  expect(sent).toHaveLength(1);
});

test('the return reads the levels again and keeps what is chosen but not saved', async ({ app, seed, open }) => {
  const { user, page, sent, level } = await visit(app, seed, open);
  await page.locator('[name=bio]').fill('A text that is not saved');
  await pick(page, 'Друзі', 'Друзі');
  await setHidden(page, true);
  setLevels(app, user, 'friends', 'stats', 'battles');
  setLevels(app, user, 'public', 'leaderboard');
  await setHidden(page, false);
  await expect(choice(page, 'Статистика').getByLabel('Друзі')).toBeChecked();
  await expect(choice(page, HISTORY).getByLabel('Друзі')).toBeChecked();
  await expect(choice(page, 'Рейтинги').getByLabel('Усі')).toBeChecked();
  await expect(choice(page, 'Друзі').getByLabel('Друзі')).toBeChecked();
  await expect(said(page)).toHaveText('Рівні тим часом змінилися, показано нові. Ваші незбережені зміни лишилися.');
  await expect(page.locator('[name=bio]')).toHaveValue('A text that is not saved');
  // The same when only the window was left, with the closing chosen before the news came.
  await pick(page, 'Статистика', 'Лише я');
  setLevels(app, user, 'private', 'battles');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(choice(page, HISTORY).getByLabel('Лише я')).toBeChecked();
  await expect(choice(page, 'Статистика').getByLabel('Лише я')).toBeChecked();
  await expect(choice(page, 'Рейтинги').getByLabel('Лише я')).toBeChecked();
  await save(page);
  await expect(said(page)).toHaveText('Зміни збережено. Вас прибрано з рейтингу всіх гравців.');
  expect(sent).toEqual([{ friends: 'friends', stats: 'private' }]);
  expect([level('stats'), level('leaderboard'), level('friends'), level('battles')]).toEqual(['private', 'private', 'friends', 'private']);
});

test('returning to the window also brings a new request to the counter', async ({ app, seed, open }) => {
  const { user, page } = await visit(app, seed, open);
  const sender = await seed({ google: 'g-settings-birch' });
  setProfile(app, sender, { name: 'Birch' });
  const birch = await open(sender);
  expect((await apiSend(birch.page, 'POST', '/api/me/friend-requests', { to: user.publicId })).status).toBe(201);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  // A new request is counted on the bell.
  await expect(page.locator('#bell b')).toHaveText('1');
});

test('statistics being closed are closed also when a membership has begun meanwhile', async ({ app, seed, open }) => {
  const { user, page, level } = await visit(app, seed, open);
  await pick(page, 'Статистика', 'Друзі');
  await pick(page, 'Статистика', 'Лише я');
  await setHidden(page, true);
  setLevels(app, user, 'friends', 'stats');
  setLevels(app, user, 'public', 'leaderboard');
  await setHidden(page, false);
  await expect(choice(page, 'Рейтинги').getByRole('radio')).toHaveCount(2);
  await expect(choice(page, 'Рейтинги').getByLabel('Лише я')).toBeChecked();
  await save(page);
  await expect(said(page)).toHaveText('Зміни збережено. Вас прибрано з рейтингу всіх гравців.');
  expect([level('stats'), level('leaderboard')]).toEqual(['private', 'private']);
});

test('the rating moved there and back in a tab left open does not begin again', async ({ app, seed, open }) => {
  const { user, page, sent, level } = await visit(app, seed, open);
  setLevels(app, user, 'friends', 'stats');
  setLevels(app, user, 'public', 'leaderboard');
  await page.reload();
  await expect(choice(page, 'Рейтинги').getByLabel('Усі')).toBeChecked();
  setLevels(app, user, 'private', 'leaderboard');
  await pick(page, 'Рейтинги', 'Лише я');
  await pick(page, 'Рейтинги', 'Усі');
  await pick(page, 'Друзі', 'Друзі');
  await save(page);
  await expect(said(page)).toContainText('Зміни збережено.');
  expect(sent).toEqual([{ friends: 'friends' }]);
  expect(level('leaderboard')).toBe('private');
  await expect(choice(page, 'Рейтинги').getByRole('radio')).toHaveCount(1);
});

test('a choice made while a save is on its way stays and is sent by the next one', async ({ app, seed, open }) => {
  const { page, sent, level } = await visit(app, seed, open);
  let release;
  const held = new Promise((done) => { release = done; });
  await onChange(page, async (route) => { await held; await route.continue(); }, { times: 1 });
  await pick(page, HISTORY, 'Друзі');
  const asked = page.waitForRequest((r) => r.method() === 'PATCH');
  await save(page);
  await asked;
  await pick(page, HISTORY, 'Лише я');
  release();
  await expect(said(page)).toHaveText('Зміни збережено. Зміни, зроблені під час збереження, ще не збережено.');
  await expect(choice(page, HISTORY).getByLabel('Лише я')).toBeChecked();
  await save(page);
  await expect.poll(() => level('battles')).toBe('private');
  expect(sent).toEqual([{ battles: 'friends' }, { battles: 'private' }]);
});

// Another tab has signed somebody else in and this one has not heard of it yet. Their levels are what this
// person has just chosen: read into the form, they would look like a change that was saved.
for (const [name, answer] of [['refused', null], ['lost', async (route) => { await route.abort('connectionreset'); }]]) {
  test(`a save ${name} under the session of somebody else is never called saved`, async ({ app, seed, open }) => {
    const { page, user } = await visit(app, seed, open);
    setLevels(app, user, 'friends', 'stats');
    await page.reload();
    await expect(choice(page, 'Статистика').getByLabel('Друзі')).toBeChecked();
    const other = await seed({ google: 'g-settings-other', games: [++game] });
    setProfile(app, other, { name: 'Birch' });
    if (answer) await onChange(page, answer);
    // Every word that the form says is kept: the page may be drawn anew at once.
    await form(page).evaluate((element) => {
      window.told = [];
      const line = element.querySelector('[role=status]');
      new MutationObserver(() => window.told.push(line.textContent)).observe(line, { childList: true, characterData: true, subtree: true });
    });
    await page.context().addCookies([cookieFor(app, other)]);
    await pick(page, 'Статистика', 'Лише я');
    await save(page);
    await expect(page.locator('.me-view')).toContainText('Birch');
    expect((await page.evaluate(() => window.told)).join()).not.toContain('Зміни збережено');
    expect(app.db.prepare("SELECT level FROM user_privacy WHERE user_id = ? AND category = 'stats'").get(user.userId).level).toBe('friends');
  });
}

test('the profile form: a lost answer is not a failure, and what is typed during a save is not saved', async ({ app, seed, open }) => {
  const { page } = await visit(app, seed, open);
  const profile = page.locator('[data-profile]');
  const press = () => profile.getByRole('button', { name: 'Зберегти профіль' }).click();
  let answer = lose;
  await page.route('**/api/me/profile', (route) => (route.request().method() === 'PATCH' ? answer(route) : route.fallback()));
  await profile.locator('[name=bio]').fill('one');
  await press();
  await expect(profile.getByRole('status')).toHaveText('Не вдалося підтвердити, чи збережено. Спробуйте ще раз.');
  let release;
  const held = new Promise((done) => { release = done; });
  answer = async (route) => { await held; await route.fallback(); };
  const asked = page.waitForRequest((r) => r.method() === 'PATCH');
  await press();
  await asked;
  await profile.locator('[name=bio]').fill('two');
  release();
  await expect(profile.getByRole('status')).toHaveText('Зміни збережено. Зміни, зроблені під час збереження, ще не збережено.');
  await expect(profile.locator('[name=bio]')).toHaveValue('two');
});

test('a save that fails after the section is left is told', async ({ app, seed, open }) => {
  const { page, level } = await visit(app, seed, open);
  let release;
  const held = new Promise((done) => { release = done; });
  await onChange(page, async (route) => { await held; await refuse(route); });
  await pick(page, HISTORY, 'Друзі');
  const asked = page.waitForRequest((r) => r.method() === 'PATCH');
  await save(page);
  await asked;
  await page.getByRole('navigation', { name: 'Розділи профілю' }).getByRole('link', { name: 'Огляд' }).click();
  await expect(page.locator('.me-view[data-section=overview]')).toBeVisible();
  release();
  await expect(page.locator('#toasts')).toContainText('Не вдалося підтвердити зміну приватності');
  expect(level('battles')).toBe('private');
});

test('the note about a name equal to the nick follows the saved name', async ({ app, seed, open }) => {
  const { user, page } = await visit(app, seed, open);
  const nick = app.db.prepare('SELECT nickname FROM players WHERE account_id = ?').get(user.games?.[0] ?? game).nickname;
  const row = form(page).locator('.me-priv-row', { hasText: 'Ігрові акаунти' });
  const profile = page.locator('[data-profile]');
  const rename = async (name) => {
    await profile.locator('[name=display_name]').fill(name);
    await profile.getByRole('button', { name: 'Зберегти профіль' }).click();
    await expect(profile.getByRole('status')).toHaveText('Зміни збережено.');
  };
  await expect(row).not.toContainText('збігається з ніком');
  await rename(nick);
  await expect(row).toContainText('збігається з ніком');
  await rename('Aster');
  await expect(row).not.toContainText('збігається з ніком');
});
