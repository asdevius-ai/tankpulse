// Sessions, sign-in methods and the fresh sign-in rule, in the browser. Users are seeded in
// process (as the Worker would create them after a verified sign-in); time is moved by aging
// stored timestamps, so nothing waits for 15 minutes.
import { test, expect } from './fixtures.mjs';
import { RECENT_PLUS, age, apiGet, apiPost, count, extraSession, viaProvider } from './support/helpers.mjs';

const note = (page) => page.locator('.auth .note');
const toast = (page) => page.locator('#toasts .toast').last();
const me = (page) => apiGet(page, '/api/auth/me');

test('two browsers hold independent sessions of the same user', async ({ app, seed, open }) => {
  const user = await seed({ google: 'g-owner' });
  const a = await open(user);
  const b = await open(await extraSession(app, user));
  await a.page.goto('/#/account');
  await b.page.goto('/#/account');
  await expect(a.page.getByText('Цей пристрій')).toBeVisible();
  await expect(b.page.getByText('Інший пристрій')).toBeVisible();
  expect((await me(a.page)).body.sessions).toHaveLength(2);
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
});

test('signing out ends only the current session', async ({ app, seed, open }) => {
  const user = await seed({ google: 'g-owner' });
  const a = await open(user);
  const b = await open(await extraSession(app, user));
  await a.page.goto('/#/account');
  await a.page.getByRole('button', { name: 'Вийти', exact: true }).click();
  await expect(a.page.getByRole('heading', { name: 'Вхід', exact: true })).toBeVisible();
  expect((await me(a.page)).status).toBe(401);
  await b.page.goto('/#/account');
  expect((await me(b.page)).status).toBe(200);
});

test('after a sign-out nobody looks signed in, even when the session cannot be checked', async ({ app, seed, open }) => {
  const { page } = await open(await seed({ google: 'g-owner' }));
  await page.goto('/#/account');
  await expect(page.locator('#auth-link')).toContainText('Акаунт');
  await page.getByRole('button', { name: 'Вийти', exact: true }).waitFor();
  await page.route('**/api/auth/session', (route) => route.fulfill({ status: 503, json: { error: 'unavailable' } }));
  await page.getByRole('button', { name: 'Вийти', exact: true }).click();
  await expect(page.locator('#auth-link')).toHaveText('Увійти');
  await expect(page.locator('#bell')).toHaveCount(0);
});

test('signing out everywhere ends every session', async ({ app, seed, open }) => {
  const user = await seed({ google: 'g-owner' });
  const a = await open(user);
  const b = await open(await extraSession(app, user));
  await a.page.goto('/#/account');
  await a.page.getByRole('button', { name: 'Вийти з усіх пристроїв' }).click();
  await expect(a.page.getByRole('heading', { name: 'Вхід', exact: true })).toBeVisible();
  expect((await me(b.page)).status).toBe(401);
  expect(count(app, 'SELECT count(*) n FROM sessions WHERE revoked_at IS NULL')).toBe(0);
});

test('revoking another session from the list signs that browser out', async ({ app, seed, open }) => {
  const user = await seed({ google: 'g-owner' });
  const a = await open(user);
  const b = await open(await extraSession(app, user));
  await a.page.goto('/#/account');
  const other = a.page.locator('li', { hasText: 'Інший пристрій' });
  await other.getByRole('button', { name: 'Завершити' }).click();
  await expect(a.page.getByText('Інший пристрій')).toHaveCount(0);
  expect((await me(b.page)).status).toBe(401);
  expect((await me(a.page)).status).toBe(200);
});

test('an idle session and a session past its lifetime are refused', async ({ app, seed, open }) => {
  const a = await open(await seed({ google: 'g-idle' }));
  await a.page.goto('/');
  expect((await me(a.page)).status).toBe(200);
  age.idle(app, 31 * 60); // idle limit is 30 minutes
  expect((await me(a.page)).status).toBe(401);
  await a.page.goto('/#/account');
  await expect(a.page.getByRole('heading', { name: 'Вхід', exact: true })).toBeVisible();
  const b = await open(await seed({ google: 'g-old' }));
  await b.page.goto('/');
  expect((await me(b.page)).status).toBe(200);
  age.lifetime(app, 25 * 3600); // lifetime is 24 hours
  expect((await me(b.page)).status).toBe(401);
});

test('an extra sign-in method is linked from the account page', async ({ app, seed, open }) => {
  const a = await open(await seed({ google: 'g-owner' }));
  await a.page.goto('/#/account');
  app.state.wgAccount = 710;
  app.state.nickname = 'P710';
  app.world.add(710);
  await a.page.getByRole('button', { name: 'Wargaming (EU)', exact: true }).first().click();
  await a.page.waitForURL(/#\/auth\/result\//);
  await expect(note(a.page)).toHaveText('Спосіб входу додано до профілю.');
  await a.page.getByRole('link', { name: 'До профілю' }).click();
  await a.page.getByRole('link', { name: 'Безпека' }).click();
  const methods = a.page.locator('section', { has: a.page.getByRole('heading', { name: 'Способи входу' }) }).locator('li');
  await expect(methods).toHaveCount(2);
  expect(count(app, 'SELECT count(*) n FROM auth_identities')).toBe(2);
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
  expect(count(app, 'SELECT count(*) n FROM game_accounts WHERE account_id=710')).toBe(1);
  // Linking the same method again says so and changes nothing.
  app.state.googleClaims = { sub: 'g-owner' };
  await a.page.goto('/#/account');
  await a.page.getByRole('button', { name: 'Google', exact: true }).first().click();
  await a.page.waitForURL(/#\/auth\/result\//);
  await expect(note(a.page)).toHaveText('Цей спосіб входу вже є у вашому профілі.');
  expect(count(app, 'SELECT count(*) n FROM auth_identities')).toBe(2);
});

test('a method can be removed, the last one cannot', async ({ app, seed, open }) => {
  const a = await open(await seed({ google: 'g-owner', wgLogin: 711 }));
  await a.page.goto('/#/account');
  const methods = a.page.locator('section', { has: a.page.getByRole('heading', { name: 'Способи входу' }) }).locator('li');
  await expect(methods).toHaveCount(2);
  await methods.filter({ hasText: 'Wargaming' }).getByRole('button', { name: 'Видалити' }).click();
  await expect(methods).toHaveCount(1);
  expect(count(app, 'SELECT count(*) n FROM auth_identities')).toBe(1);
  await expect(methods.getByRole('button', { name: 'Видалити' })).toHaveCount(0);
  const identity = app.db.prepare('SELECT id FROM auth_identities').get();
  const rejected = await apiPost(a.page, '/api/auth/identities/remove', { id: identity.id });
  expect([rejected.status, rejected.body.error]).toEqual([409, 'last_login']);
  expect(count(app, 'SELECT count(*) n FROM auth_identities')).toBe(1);
  expect((await me(a.page)).status).toBe(200);
});

test('an identity of another user cannot be linked, and nothing is merged', async ({ app, seed, open }) => {
  await seed({ google: 'g-bob', games: [720] });
  const a = await open(await seed({ google: 'g-alice' }));
  await a.page.goto('/#/account');
  // Bob's Google subject.
  app.state.googleClaims = { sub: 'g-bob' };
  await a.page.getByRole('button', { name: 'Google', exact: true }).first().click();
  await a.page.waitForURL(/#\/auth\/result\//);
  await expect(note(a.page)).toHaveText('Цей спосіб входу належить іншому профілю.');
  // Bob's game, offered through a WG sign-in.
  await a.page.goto('/#/account');
  app.state.wgAccount = 720;
  app.state.nickname = 'P720';
  await a.page.getByRole('button', { name: 'Wargaming (EU)', exact: true }).first().click();
  await a.page.waitForURL(/#\/auth\/result\//);
  await expect(note(a.page)).toHaveText('Цей WG-акаунт уже прив’язано до іншого профілю. Профілі не об’єднуються автоматично.');
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(2);
  expect(count(app, 'SELECT count(*) n FROM game_accounts WHERE account_id=720')).toBe(1);
  expect(count(app, 'SELECT count(DISTINCT user_id) n FROM auth_identities')).toBe(2);
});

test('an expired confirmation needs a linked provider and explicit confirmation', async ({ app, seed, open }) => {
  const a = await open(await seed({ google: 'g-owner', wgLogin: 730 }));
  age.signIn(app, RECENT_PLUS);
  await a.page.goto('/#/me/security');
  const methods = a.page.locator('section', { has: a.page.getByRole('heading', { name: 'Способи входу' }) }).locator('li');
  const remove = methods.filter({ hasText: 'Wargaming' }).getByRole('button', { name: 'Видалити' });
  const denied = await apiPost(a.page, '/api/auth/games/tokens/create', { region: 'eu', account_id: 730 });
  expect([denied.status, denied.body.error]).toEqual([401, 'reauth_required']);
  await remove.click();
  const dialog = a.page.getByRole('dialog', { name: 'Підтвердьте особу' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Скасувати' }).click();
  await expect(methods).toHaveCount(2);
  app.provider.google.mode = 'cancel';
  await remove.click();
  await dialog.getByRole('button', { name: 'Google', exact: true }).click();
  await expect(a.page).toHaveURL(/#\/me\/security$/);
  await expect(toast(a.page)).toHaveText('Вхід скасовано.');
  await expect(methods).toHaveCount(2);
  app.provider.google.mode = 'ok';
  app.state.googleClaims = { sub: 'g-owner' };
  await remove.click();
  await dialog.getByRole('button', { name: 'Google', exact: true }).click();
  await expect(methods).toHaveCount(1);
  expect(a.context.dialogs.at(-1)).toContain('Видалити цей спосіб входу?');
  expect(count(app, 'SELECT count(*) n FROM sessions WHERE reauth_at IS NOT NULL AND revoked_at IS NULL')).toBe(1);
});
