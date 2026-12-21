// Game account management in the browser (Phase 04): slots, primary, unlink, re-link.
// Server invariants (triggers, races) stay in tests/games.test.mjs and tests/user-races.mjs.
import { test, expect } from './fixtures.mjs';
import { addRecord, apiPost, count, gameCard, startLink, viaProvider } from './support/helpers.mjs';

const note = (page) => page.locator('.auth .note');
const toast = (page) => page.locator('#toasts .toast').last();
const addGame = (page) => page.getByRole('button', { name: 'Додати WG-акаунт' });

test('a second game is added from the empty slot; a third is refused', async ({ app, seed, open }) => {
  const a = await open(await seed({ wgLogin: 800 }));
  await a.page.goto('/#/me/games');
  await expect(gameCard(a.page, 'P800').getByText('Основний')).toBeVisible();
  app.state.wgAccount = 801;
  app.state.nickname = 'P801';
  app.world.add(801);
  await addGame(a.page).click();
  await a.page.waitForURL(/#\/auth\/result\//);
  await expect(note(a.page)).toHaveText('Спосіб входу додано до профілю.');
  await a.page.goto('/#/me/games');
  await expect(a.page.locator('li.game')).toHaveCount(2);
  await expect(gameCard(a.page, 'P801').getByRole('button', { name: 'Зробити основним' })).toBeVisible();
  await expect(addGame(a.page)).toHaveCount(0);
  expect(count(app, 'SELECT count(*) n FROM game_accounts')).toBe(2);
  // A third game: the page offers no slot, and a direct attempt is refused with nothing written.
  app.state.wgAccount = 802;
  app.world.add(802);
  const before = count(app, 'SELECT count(*) n FROM players');
  await a.page.goto(await startLink(a.page, 'wg'));
  await a.page.waitForURL(/#\/auth\/result\//);
  await expect(note(a.page)).toHaveText('У профілі вже два WG-акаунти.');
  expect(count(app, 'SELECT count(*) n FROM game_accounts')).toBe(2);
  expect(count(app, 'SELECT count(*) n FROM players WHERE account_id=802')).toBe(0);
  expect(count(app, 'SELECT count(*) n FROM players')).toBe(before);
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
});

test('a game held by another profile is refused without merging or revealing it', async ({ app, seed, open }) => {
  await seed({ google: 'g-bob', games: [810] });
  const a = await open(await seed({ wgLogin: 811 }));
  await a.page.goto('/#/me/games');
  app.state.wgAccount = 810;
  app.state.nickname = 'P810';
  await addGame(a.page).click();
  await a.page.waitForURL(/#\/auth\/result\//);
  await expect(note(a.page)).toHaveText('Цей WG-акаунт уже прив’язано до іншого профілю. Профілі не об’єднуються автоматично.');
  expect(count(app, 'SELECT count(*) n FROM game_accounts WHERE account_id=810')).toBe(1);
  expect(count(app, 'SELECT count(*) n FROM game_accounts WHERE user_id = (SELECT user_id FROM game_accounts WHERE account_id=811)')).toBe(1);
});

test('the primary game can be switched and survives only one holder', async ({ app, seed, open }) => {
  const a = await open(await seed({ google: 'g-owner', games: [820, 821] }));
  await a.page.goto('/#/me/games');
  await expect(gameCard(a.page, 'P820').getByText('Основний')).toBeVisible();
  await gameCard(a.page, 'P821').getByRole('button', { name: 'Зробити основним' }).click();
  await expect(gameCard(a.page, 'P821').getByText('Основний')).toBeVisible();
  await expect(gameCard(a.page, 'P820').getByText('Основний')).toHaveCount(0);
  expect(app.db.prepare('SELECT account_id FROM game_accounts WHERE is_primary=1').all()).toEqual([{ account_id: 821 }]);
});

test('unlink: blocked while a WG login holds the game, then keeps history and promotes the other game', async ({ app, seed, open }) => {
  const a = await open(await seed({ google: 'g-owner', wgLogin: 830, games: [831] }));
  addRecord(app, 830);
  addRecord(app, 831);
  await a.page.goto('/#/me/games');
  await expect(gameCard(a.page, 'P830').getByText('також спосіб входу')).toBeVisible();
  await expect(gameCard(a.page, 'P830').getByRole('button', { name: 'Від’єднати' })).toBeDisabled();
  // Direct attempt: the server refuses too.
  const refused = await apiPost(a.page, '/api/auth/games/unlink', { region: 'eu', account_id: 830 });
  expect([refused.status, refused.body.error]).toEqual([409, 'wg_login_linked']);
  // Remove the WG login explicitly, then unlink.
  await a.page.getByRole('link', { name: 'Безпека' }).click();
  await a.page.locator('li', { hasText: 'Wargaming' }).filter({ has: a.page.getByRole('button', { name: 'Видалити' }) })
    .first().getByRole('button', { name: 'Видалити' }).click();
  await expect(a.page.getByRole('button', { name: 'Видалити' })).toHaveCount(0);
  await a.page.getByRole('link', { name: 'WG-акаунти' }).click();
  await expect(gameCard(a.page, 'P830').getByText('також спосіб входу')).toHaveCount(0);
  await gameCard(a.page, 'P830').getByRole('button', { name: 'Від’єднати' }).click();
  await expect(toast(a.page)).toHaveText('Акаунт від’єднано.');
  await expect(a.page.locator('li.game.empty')).toHaveCount(1);
  // The other game is primary now; the history of the unlinked one is still stored.
  await expect(gameCard(a.page, 'P831').getByText('Основний')).toBeVisible();
  expect(count(app, 'SELECT count(*) n FROM game_accounts')).toBe(1);
  expect(count(app, 'SELECT count(*) n FROM records WHERE account_id=830')).toBe(1);
  expect(count(app, 'SELECT count(*) n FROM players WHERE account_id=830')).toBe(1);
  expect(count(app, 'SELECT count(*) n FROM player_state WHERE account_id=830')).toBe(1);
  // And it stays private: the legacy route does not return it to anyone.
  const legacy = await a.page.evaluate(async () => (await fetch('/api/records?account_id=830')).status);
  expect(legacy).toBe(404);
});

test('re-linking the same game creates no duplicate user, game or statistics', async ({ app, seed, open }) => {
  const a = await open(await seed({ google: 'g-owner', games: [840] }));
  addRecord(app, 840);
  const snapshot = () => [
    count(app, 'SELECT count(*) n FROM users'), count(app, 'SELECT count(*) n FROM players WHERE account_id=840'),
    count(app, 'SELECT count(*) n FROM records WHERE account_id=840'),
    app.db.prepare('SELECT rec_battles b FROM players WHERE account_id=840').get().b,
  ];
  const before = snapshot();
  await a.page.goto('/#/me/games');
  await gameCard(a.page, 'P840').getByRole('button', { name: 'Від’єднати' }).click();
  await expect(toast(a.page)).toHaveText('Акаунт від’єднано.');
  expect(count(app, 'SELECT count(*) n FROM game_accounts')).toBe(0);
  app.state.wgAccount = 840;
  app.state.nickname = 'P840';
  await a.page.goto('/#/me/games');
  await addGame(a.page).first().click();
  await a.page.waitForURL(/#\/auth\/result\//);
  await expect(note(a.page)).toHaveText('Спосіб входу додано до профілю.');
  expect(snapshot()).toEqual(before);
  expect(count(app, 'SELECT count(*) n FROM game_accounts WHERE account_id=840')).toBe(1);
  expect(count(app, 'SELECT count(*) n FROM player_state WHERE account_id=840')).toBe(1);
});

test('registering through Wargaming and adding the second game keeps one user', async ({ page, app }) => {
  await viaProvider(page, app, 'wg', { account: 850 });
  await expect(note(page)).toHaveText('Профіль створено, ви увійшли.');
  await page.goto('/#/me/games');
  app.state.wgAccount = 851;
  app.state.nickname = 'P851';
  app.world.add(851);
  await addGame(page).click();
  await page.waitForURL(/#\/auth\/result\//);
  await page.goto('/#/me/games');
  await expect(page.locator('li.game')).toHaveCount(2);
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
  expect(count(app, 'SELECT count(*) n FROM game_accounts WHERE is_primary=1')).toBe(1);
});
