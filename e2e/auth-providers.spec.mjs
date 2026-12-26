// Google and Wargaming sign-in through the browser redirects. The provider pages are answered
// by the context routes in support/helpers.mjs (a mock, not the real providers), the Worker's
// own calls by the harness doubles. Real Google and WG sign-in stay a manual check.
import { test, expect } from './fixtures.mjs';
import { count, registerByEmail, viaProvider, openSection } from './support/helpers.mjs';

const note = (page) => page.locator('.auth .note');

test('Google sign-in registers once and signs the same user in afterwards', async ({ page, app }) => {
  await viaProvider(page, app, 'google', { sub: 'g-owner' });
  await expect(note(page)).toHaveText('Профіль створено, ви увійшли.');
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
  await page.goto('/#/account');
  await page.getByRole('button', { name: 'Вийти', exact: true }).click();
  await viaProvider(page, app, 'google', { sub: 'g-owner' });
  await expect(note(page)).toHaveText('Ви увійшли.');
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
  expect(count(app, "SELECT count(*) n FROM auth_identities WHERE provider='google'")).toBe(1);
  expect(app.mail).toEqual([]);
});

test('cancelling at Google creates nothing and leaves the browser signed out', async ({ page, app }) => {
  app.provider.google.mode = 'cancel';
  await viaProvider(page, app, 'google', { sub: 'g-owner' });
  await expect(note(page)).toHaveText('Вхід скасовано.');
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(0);
  expect(await page.evaluate(async () => (await fetch('/api/auth/me')).status)).toBe(401);
});

test('a forged state is refused and cannot use the attempt', async ({ page, app }) => {
  app.provider.google.state = 'A'.repeat(43);
  await viaProvider(page, app, 'google', { sub: 'g-owner' });
  await expect(note(page)).toHaveText('Спроба входу застаріла або вже використана. Почніть знову.');
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(0);
  // The attempt was spent by the forged callback: a correct state afterwards cannot revive it.
  app.provider.google.state = null;
  await page.goto('/#/auth/login');
  await page.getByRole('button', { name: 'Google', exact: true }).click();
  await page.waitForURL(/#\/auth\/result\//);
  await expect(note(page)).toHaveText('Профіль створено, ви увійшли.');
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
});

test('a callback URL that was already used is refused and creates no second user', async ({ page, app, open }) => {
  await viaProvider(page, app, 'google', { sub: 'g-owner' });
  await expect(note(page)).toHaveText('Профіль створено, ви увійшли.');
  const replay = app.provider.lastCallback;
  // Same browser, and a different browser holding no attempt cookie.
  await page.goto(replay);
  await expect(note(page)).toHaveText('Спроба входу застаріла або вже використана. Почніть знову.');
  const other = await open();
  await other.page.goto(replay);
  await expect(note(other.page)).toHaveText('Спроба входу застаріла або вже використана. Почніть знову.');
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
  expect(count(app, 'SELECT count(*) n FROM sessions')).toBe(1);
});

test('a Google address that matches an email profile is not merged', async ({ page, app, open }) => {
  await registerByEmail(page, app, 'owner@example.test');
  const other = await open();
  await viaProvider(other.page, app, 'google', { sub: 'g-new', email: 'owner@example.test' });
  await expect(note(other.page)).toHaveText('Ця пошта вже має профіль. Увійдіть паролем і додайте Google на сторінці акаунта.');
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
  expect(await other.page.evaluate(async () => (await fetch('/api/auth/me')).status)).toBe(401);
});

test('Wargaming sign-in registers the user, links the game and starts collection', async ({ page, app }) => {
  await viaProvider(page, app, 'wg', { account: 700 });
  await expect(note(page)).toHaveText('Профіль створено, ви увійшли.');
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
  expect(count(app, 'SELECT count(*) n FROM game_accounts WHERE account_id=700 AND is_primary=1')).toBe(1);
  expect(count(app, "SELECT count(*) n FROM auth_identities WHERE provider='wg'")).toBe(1);
  // The nickname comes from WG account/info, never from the forged callback parameter.
  expect(app.db.prepare('SELECT nickname n FROM players WHERE account_id=700').get().n).toBe('P700');
  expect(count(app, 'SELECT count(*) n FROM players WHERE account_id=700 AND active=1')).toBe(1);
  await page.goto('/#/account');
  await expect(page).toHaveURL(/#\/me\/security$/);
  await openSection(page, 'games');
  await expect(page.locator('.me-content').getByText('P700').first()).toBeVisible();
  await expect(page.getByText('Основний', { exact: true })).toBeVisible();
  await openSection(page, 'security');
  // Signing in again is the same user.
  await page.getByRole('button', { name: 'Вийти', exact: true }).click();
  await viaProvider(page, app, 'wg', { account: 700 });
  await expect(note(page)).toHaveText('Ви увійшли.');
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
  expect(count(app, 'SELECT count(*) n FROM game_accounts')).toBe(1);
});

test('cancelling at Wargaming creates nothing', async ({ page, app }) => {
  app.provider.wg.mode = 'cancel';
  await viaProvider(page, app, 'wg', { account: 700 });
  await expect(note(page)).toHaveText('Вхід скасовано.');
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(0);
  expect(count(app, 'SELECT count(*) n FROM game_accounts')).toBe(0);
});

test('a Wargaming callback with a foreign state or a replay creates nothing', async ({ page, app, open }) => {
  await viaProvider(page, app, 'wg', { account: 700 });
  await expect(note(page)).toHaveText('Профіль створено, ви увійшли.');
  const replay = app.provider.lastCallback;
  const other = await open();
  await other.page.goto(replay);
  await expect(note(other.page)).toHaveText('Спроба входу застаріла або вже використана. Почніть знову.');
  // The state lives in the path: a wrong one fails even with a live attempt.
  await other.page.goto('/#/auth/login');
  await other.page.getByRole('button', { name: 'Wargaming (EU)', exact: true }).click();
  await other.page.waitForURL(/#\/auth\/result\//);
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
  const forged = new URL(replay);
  forged.pathname = forged.pathname.replace(/[^/]+$/, 'B'.repeat(43));
  app.state.wgAccount = 701;
  await other.page.context().clearCookies();
  await other.page.goto('/#/auth/login');
  await other.page.evaluate(async () => { await fetch('/api/auth/wg/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"purpose":"login"}' }); });
  await other.page.goto(forged.href);
  await expect(note(other.page)).toHaveText('Спроба входу застаріла або вже використана. Почніть знову.');
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
  expect(count(app, 'SELECT count(*) n FROM game_accounts')).toBe(1);
});
