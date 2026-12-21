// BattleSync keys and POST /battle with synthetic payloads (ADR-011). No game and no mod is
// involved. The detailed server cases stay in tests/games.test.mjs and tests/mod.test.mjs.
import { test, expect } from './fixtures.mjs';
import { addRecord, apiPost, battleBody, count, gameCard, key, sendBattle, seedUser } from './support/helpers.mjs';

test.use({ trace: 'off', screenshot: 'off' });

const toast = (page) => page.locator('#toasts .toast').last();
const UNTRACKED = 4242;

async function createKey(page, nickname) {
  const card = gameCard(page, nickname);
  await card.locator('summary').click();
  await card.getByRole('button', { name: 'Створити ключ' }).click();
  const code = card.locator('.token-once code').first();
  await expect(code).toHaveText(/^bs1_[A-Za-z0-9_-]{43}$/);
  return (await code.textContent()).trim();
}

test('a key is created, shown once, limited to two and revoked', async ({ app, seed, open }) => {
  const a = await open(await seed({ google: 'g-owner', games: [950] }));
  await app.world.poll(Math.floor(Date.now() / 1000) - 600); // baseline before the synthetic battles
  await a.page.goto('/#/me/games');
  const first = await createKey(a.page, 'P950');
  // Shown once: after the page is rendered again the value is gone, only a stored hash remains.
  await a.page.reload();
  await expect(a.page.locator('.token-once')).toHaveCount(0);
  expect(await a.page.content()).not.toContain(first);
  const stored = JSON.stringify(app.db.prepare('SELECT * FROM battlesync_tokens').all());
  expect(stored).not.toContain(first.slice(4));
  expect(await a.page.evaluate(() => JSON.stringify(localStorage) + JSON.stringify(sessionStorage))).not.toContain(first.slice(4));
  const second = await createKey(a.page, 'P950');
  expect(second).not.toBe(first);
  // Two live keys: the button is disabled and the API refuses a third.
  await a.page.reload();
  const card = gameCard(a.page, 'P950');
  await card.locator('summary').click();
  await expect(card.getByRole('button', { name: 'Створити ключ' })).toBeDisabled();
  const third = await apiPost(a.page, '/api/auth/games/tokens/create', key(950));
  expect([third.status, third.body.error]).toEqual([409, 'token_limit']);
  // Revoke one from the page (the confirmation wording warns about the mod).
  await card.getByRole('button', { name: 'Відкликати' }).first().click();
  expect(a.context.dialogs.at(-1)).toContain('Мод із цим ключем більше не зможе надсилати бої');
  await card.locator('summary').click(); // the page is drawn again with the list closed
  await expect(card.getByRole('button', { name: 'Відкликати' })).toHaveCount(1);
  expect(count(app, 'SELECT count(*) n FROM battlesync_tokens WHERE revoked_at IS NULL')).toBe(1);
  await expect(card.getByRole('button', { name: 'Створити ключ' })).toBeEnabled();
});

test('POST /battle: no key, wrong key, foreign key and revoked key are refused alike', async ({ app, seed, open, request }) => {
  const a = await open(await seed({ google: 'g-owner', games: [951] }));
  const other = await open(await seed({ google: 'g-other', games: [952] }));
  await app.world.poll(Math.floor(Date.now() / 1000) - 600); // baseline before the synthetic battles
  await a.page.goto('/#/me/games');
  await other.page.goto('/#/me/games');
  const mine = await createKey(a.page, 'P951');
  const theirs = await createKey(other.page, 'P952');
  app.world.add(UNTRACKED);
  const storedBefore = count(app, 'SELECT count(*) n FROM mod_battles');
  const untracked = await sendBattle(request, battleBody(UNTRACKED, 1));
  const noKey = await sendBattle(request, battleBody(951, 1));
  expect(noKey.status).toBe(403);
  expect(noKey).toEqual(untracked); // a linked account is not told apart from an unknown one
  expect((await sendBattle(request, battleBody(951, 2), 'bs1_' + 'x'.repeat(43))).status).toBe(401);
  expect((await sendBattle(request, battleBody(951, 2), 'garbage')).status).toBe(401);
  // Another owner's key, for my account and for an unknown one.
  expect((await sendBattle(request, battleBody(951, 3), theirs)).status).toBe(401);
  expect((await sendBattle(request, battleBody(UNTRACKED, 3), theirs)).status).toBe(401);
  expect(count(app, 'SELECT count(*) n FROM mod_battles')).toBe(storedBefore);
  // My key works for my game only.
  expect((await sendBattle(request, battleBody(951, 4), mine)).status).toBe(200);
  expect((await sendBattle(request, battleBody(952, 4), mine)).status).toBe(401);
  // Revoked: refused at once.
  const card = gameCard(a.page, 'P951'); // still open after the key was created
  await card.getByRole('button', { name: 'Відкликати' }).click();
  await card.locator('summary').click();
  await expect(card.getByRole('button', { name: 'Відкликати' })).toHaveCount(0);
  expect((await sendBattle(request, battleBody(951, 5), mine)).status).toBe(401);
});

test('a synthetic battle is accepted once, de-duplicated and ignored during a pause', async ({ app, seed, open, request }) => {
  const a = await open(await seed({ google: 'g-owner', games: [953] }));
  await a.page.goto('/#/me/games');
  const token = await createKey(a.page, 'P953');
  // Before the baseline snapshot the mod is asked to come back later.
  expect((await sendBattle(request, battleBody(953, 1), token)).status).toBe(503);
  await app.world.poll(Math.floor(Date.now() / 1000) - 600); // baseline before the synthetic battles
  const ok = await sendBattle(request, battleBody(953, 10), token);
  expect([ok.status, ok.body.recorded, ok.body.duplicate]).toEqual([200, true, false]);
  const again = await sendBattle(request, battleBody(953, 10), token);
  expect([again.status, again.body.duplicate]).toEqual([200, true]);
  expect(count(app, "SELECT count(*) n FROM mod_battles WHERE account_id=953 AND arena_unique_id='10'")).toBe(1);
  expect(count(app, "SELECT count(*) n FROM records WHERE account_id=953 AND arena_unique_id='10'")).toBe(1);
  await a.page.reload();
  await gameCard(a.page, 'P953').getByRole('button', { name: 'Призупинити збір' }).click();
  await expect(toast(a.page)).toHaveText('Збір призупинено.');
  const paused = await sendBattle(request, battleBody(953, 11), token);
  expect([paused.status, paused.body.ignored]).toEqual([200, 'paused']);
  expect(count(app, "SELECT count(*) n FROM mod_battles WHERE arena_unique_id='11'")).toBe(0);
});

test('unlinking removes the keys, keeps the history, and an old key never returns', async ({ app, seed, open, request }) => {
  const a = await open(await seed({ google: 'g-owner', games: [954] }));
  await app.world.poll(Math.floor(Date.now() / 1000) - 600); // baseline before the synthetic battles
  await a.page.goto('/#/me/games');
  const token = await createKey(a.page, 'P954');
  expect((await sendBattle(request, battleBody(954, 20), token)).status).toBe(200);
  addRecord(app, 954);
  const records = count(app, 'SELECT count(*) n FROM records WHERE account_id=954');
  await a.page.reload();
  await gameCard(a.page, 'P954').getByRole('button', { name: 'Від’єднати' }).click();
  await expect(toast(a.page)).toHaveText('Акаунт від’єднано.');
  expect(count(app, 'SELECT count(*) n FROM battlesync_tokens')).toBe(0);
  expect((await sendBattle(request, battleBody(954, 21), token)).status).toBe(401);
  expect(count(app, 'SELECT count(*) n FROM records WHERE account_id=954')).toBe(records);
  expect(count(app, 'SELECT count(*) n FROM mod_battles WHERE account_id=954')).toBe(1);
  // Linked again: the old key is still dead and the game shows no keys.
  app.state.wgAccount = 954;
  app.state.nickname = 'P954';
  await a.page.goto('/#/me/games');
  await a.page.getByRole('button', { name: 'Додати WG-акаунт' }).first().click();
  await a.page.waitForURL(/#\/auth\/result\//);
  await a.page.goto('/#/me/games');
  await expect(gameCard(a.page, 'P954').locator('summary')).toContainText('(0/2 ключі)');
  expect((await sendBattle(request, battleBody(954, 22), token)).status).toBe(401);
  expect(count(app, 'SELECT count(*) n FROM battlesync_tokens')).toBe(0);
});
