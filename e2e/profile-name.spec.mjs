// The nickname of the first linked WG game becomes the initial profile name (ADR-020).
import { test, expect } from './fixtures.mjs';
import { apiGet, apiSend, gameCard, registerByEmail, viaProvider } from './support/helpers.mjs';

// Distinctive ids and nicknames: the leak checks below search for them.
const FIRST = { account: 914273, nickname: 'SteelFox' };
const SECOND = { account: 825164, nickname: 'CopperOwl' };

const authNote = (page) => page.locator('.auth .note');
const nameNote = (page) => page.getByText('нік першого WG-акаунта');
const nameInput = (page) => page.locator('input[name="display_name"]');

const stored = (app, account) => app.db.prepare(`SELECT p.display_name, s.search_key, s.discoverability
  FROM game_accounts g JOIN user_profiles p ON p.user_id = g.user_id
  JOIN user_social_settings s ON s.user_id = g.user_id WHERE g.account_id = ?`).get(account);

const named = (name) => ({ display_name: name, search_key: name?.toLowerCase() ?? null, discoverability: 'code' });

// A full load: going to the current hash again would keep the old form.
async function openSettings(page) {
  await page.goto('/#/me/settings');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Зберегти профіль' })).toBeVisible();
}

async function saveName(page, name) {
  await openSettings(page);
  await nameInput(page).fill(name);
  await page.getByRole('button', { name: 'Зберегти профіль' }).click();
  await expect(page.getByText('Зміни збережено.')).toBeVisible();
}

async function signUpWg(page, app, game = FIRST) {
  await viaProvider(page, app, 'wg', game);
  await expect(authNote(page)).toHaveText('Профіль створено, ви увійшли.');
}

// Links from the WG accounts section, the way the owner does it.
async function linkGame(page, app, { account, nickname }) {
  app.state.wgAccount = account;
  app.state.nickname = nickname;
  app.world.add(account);
  await page.goto('/#/me/games');
  await page.getByRole('button', { name: 'Додати WG-акаунт' }).first().click();
  await page.waitForURL(/#\/auth\/result\//);
  await expect(authNote(page)).toHaveText('Спосіб входу додано до профілю.');
}

async function makePrimary(page, nickname) {
  await page.goto('/#/me/games');
  await gameCard(page, nickname).getByRole('button', { name: 'Зробити основним' }).click();
  await expect(gameCard(page, nickname).getByText('Основний', { exact: true })).toBeVisible();
}

test('Wargaming sign-up announces the nickname first and stores it as the profile name', async ({ page, app }) => {
  await page.goto('/#/auth/login');
  await expect(nameNote(page)).toBeVisible();
  await viaProvider(page, app, 'wg', { ...FIRST, purpose: 'already-on-login-page' });
  await expect(authNote(page)).toHaveText('Профіль створено, ви увійшли.');
  expect(app.provider.lastCallback).toContain('nickname=Forged');
  await openSettings(page);
  await expect(nameInput(page)).toHaveValue(FIRST.nickname);
  expect(stored(app, FIRST.account)).toEqual(named(FIRST.nickname));
});

for (const [method, signUp] of [
  ['Google', (page, app) => viaProvider(page, app, 'google', { sub: 'g-owner' })],
  ['email', (page, app) => registerByEmail(page, app, 'owner@example.test')],
]) {
  test(`linking the first game to a ${method} profile without a name uses the nickname`, async ({ page, app }) => {
    await signUp(page, app);
    await expect(authNote(page)).toContainText('Профіль створено, ви увійшли.');
    await openSettings(page);
    await expect(nameInput(page)).toHaveValue('');
    // Both places that offer the Wargaming button say it first.
    await page.goto('/#/account');
    await expect(nameNote(page)).toBeVisible();
    await page.goto('/#/me/games');
    await expect(nameNote(page)).toBeVisible();

    await linkGame(page, app, FIRST);
    await page.goto('/#/me/games');
    await expect(gameCard(page, FIRST.nickname)).toBeVisible();
    await expect(nameNote(page)).toHaveCount(0);
    await page.goto('/#/account');
    await expect(page.getByRole('heading', { name: 'Способи входу' })).toBeVisible();
    await expect(nameNote(page)).toHaveCount(0);
    await openSettings(page);
    await expect(nameInput(page)).toHaveValue(FIRST.nickname);
    expect(stored(app, FIRST.account)).toEqual(named(FIRST.nickname));
  });
}

test('a name chosen before the first link is kept', async ({ page, app }) => {
  await viaProvider(page, app, 'google', { sub: 'g-owner' });
  await saveName(page, 'Chosen Name');
  await linkGame(page, app, FIRST);
  await openSettings(page);
  await expect(nameInput(page)).toHaveValue('Chosen Name');
  expect(stored(app, FIRST.account)).toEqual(named('Chosen Name'));
});

test('a second game, a primary switch and a repeat sign-in do not rename', async ({ page, app }) => {
  await signUpWg(page, app);
  await linkGame(page, app, SECOND);
  await openSettings(page);
  await expect(nameInput(page)).toHaveValue(FIRST.nickname);
  await makePrimary(page, SECOND.nickname);
  await openSettings(page);
  await expect(nameInput(page)).toHaveValue(FIRST.nickname);

  await saveName(page, 'Renamed');
  await page.goto('/#/account');
  await page.getByRole('button', { name: 'Вийти', exact: true }).click();
  await viaProvider(page, app, 'wg', FIRST);
  await expect(authNote(page)).toHaveText('Ви увійшли.');
  await openSettings(page);
  await expect(nameInput(page)).toHaveValue('Renamed');
  expect(stored(app, FIRST.account)).toEqual(named('Renamed'));
});

test('a cleared name stays empty and others see a neutral one', async ({ page, app, seed, open }) => {
  await signUpWg(page, app);
  await saveName(page, '');
  await page.goto('/#/account');
  await page.getByRole('button', { name: 'Вийти', exact: true }).click();
  await viaProvider(page, app, 'wg', FIRST);
  await expect(authNote(page)).toHaveText('Ви увійшли.');
  await openSettings(page);
  await expect(nameInput(page)).toHaveValue('');

  // Neither another game nor making it primary brings a name back.
  await linkGame(page, app, SECOND);
  await makePrimary(page, SECOND.nickname);
  await openSettings(page);
  await expect(nameInput(page)).toHaveValue('');
  expect(stored(app, FIRST.account)).toEqual(named(null));

  const code = (await apiGet(page, '/api/me/social/settings')).body.friend_code;
  const viewer = await open(await seed({ google: 'g-viewer' }));
  await viewer.page.goto('/#/me/friends');
  await viewer.page.locator('.friends-panel').getByRole('tab', { name: 'Знайти' }).click();
  await viewer.page.getByLabel('Код друга', { exact: true }).fill(code);
  await viewer.page.getByRole('button', { name: 'Шукати за кодом' }).click();
  const row = viewer.page.locator('li.friends-person');
  await expect(row.locator('b')).toHaveText('Профіль без імені');
  await expect(row).not.toContainText(FIRST.nickname);
  await expect(row).not.toContainText(SECOND.nickname);
});

test('an unusable nickname links the game and leaves the name empty', async ({ page, app }) => {
  const long = { account: FIRST.account, nickname: 'N'.repeat(40) };
  await viaProvider(page, app, 'google', { sub: 'g-owner' });
  await linkGame(page, app, long);
  await openSettings(page);
  await expect(nameInput(page)).toHaveValue('');
  expect(stored(app, long.account)).toEqual(named(null));

  // Only the first game can name the profile, a later usable nickname does not.
  await linkGame(page, app, SECOND);
  await makePrimary(page, SECOND.nickname);
  await openSettings(page);
  await expect(nameInput(page)).toHaveValue('');
  expect(stored(app, SECOND.account)).toEqual(named(null));
});

// Fails on a key that names game data, or on a value that is game data.
function expectNoGameData(value, path = 'body') {
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      expect(['region', 'account_id', 'nickname', 'games', 'primary_game'], `${path}.${key}`).not.toContain(key);
      expectNoGameData(item, `${path}.${key}`);
    }
    return;
  }
  for (const secret of [String(FIRST.account), String(SECOND.account), SECOND.nickname, 'eu', 'EU']) {
    expect(String(value), path).not.toBe(secret);
  }
}

function expectCard(person, name, relation) {
  expect(Object.keys(person).sort()).toEqual(['avatar', 'initials', 'name', 'public_id', 'relation']);
  expect(Object.keys(person.avatar).sort()).toEqual(['id', 'kind']);
  expect(person).toMatchObject({ name, relation });
}

test('a friend sees the profile name and no other game data', async ({ page, app, seed, open }) => {
  await signUpWg(page, app);
  await linkGame(page, app, SECOND);
  const code = (await apiGet(page, '/api/me/social/settings')).body.friend_code;

  const viewerUser = await seed({ google: 'g-viewer' });
  const { page: viewer } = await open(viewerUser);
  expect((await apiSend(viewer, 'PATCH', '/api/me/profile', { display_name: 'Viewer' })).status).toBe(200);
  await viewer.goto('/#/me/friends');
  const panel = viewer.locator('.friends-panel');
  const tab = (name) => panel.getByRole('tab', { name });
  const row = panel.locator('li.friends-person');
  const answer = (path, method = 'GET') => viewer.waitForResponse((response) =>
    new URL(response.url()).pathname === path && response.request().method() === method);
  const expectCleanDom = async () => {
    await expect(row).toHaveCount(1);
    await expect(row).not.toContainText(/\bEU\b/i);
    const html = (await viewer.content()).replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, '');
    for (const secret of [String(FIRST.account), String(SECOND.account), SECOND.nickname]) {
      expect(html).not.toContain(secret);
    }
  };

  await tab('Знайти').click();
  await viewer.getByLabel('Код друга', { exact: true }).fill(code);
  let response = answer('/api/me/people/lookup', 'POST');
  await viewer.getByRole('button', { name: 'Шукати за кодом' }).click();
  let body = await (await response).json();
  expectCard(body.person, FIRST.nickname, 'none');
  expectNoGameData(body);
  await expect(row.locator('b')).toHaveText(FIRST.nickname);
  await expectCleanDom();

  // The owner can send a request without ever having typed a name.
  const sent = await apiSend(page, 'POST', '/api/me/friend-requests', { to: viewerUser.publicId });
  expect(sent.status).toBe(201);
  response = answer('/api/me/friend-requests');
  await viewer.reload();
  await tab('Запити').click();
  body = await (await response).json();
  expect(body.requests).toHaveLength(1);
  expectCard(body.requests[0].person, FIRST.nickname, 'incoming');
  expectNoGameData(body);
  await expect(row.locator('b')).toHaveText(FIRST.nickname);
  await expectCleanDom();

  await viewer.getByRole('button', { name: `Прийняти — ${FIRST.nickname}`, exact: true }).click();
  await expect(panel.getByRole('status')).toContainText('Додано в друзі');
  response = answer('/api/me/friends');
  await viewer.reload();
  await tab(/^Друзі/).click();
  body = await (await response).json();
  expect(body.friends).toHaveLength(1);
  expectCard(body.friends[0].person, FIRST.nickname, 'friend');
  expectNoGameData(body);
  await expect(row.locator('b')).toHaveText(FIRST.nickname);
  await expectCleanDom();

  await saveName(page, 'Night Watch');
  await viewer.reload();
  await tab(/^Друзі/).click();
  await expect(row.locator('b')).toHaveText('Night Watch');
  await expect(panel).not.toContainText(FIRST.nickname);
  await expectCleanDom();
});
