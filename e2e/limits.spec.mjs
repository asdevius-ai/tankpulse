// The site with email sign-up closed, and ordinary use that must stay clear of every limit (ADR-021).
import { test, expect } from './fixtures.mjs';
import { counter } from '../worker/src/auth/guard.js';
import { PASSWORD, apiGet, count, loginByEmail, registerByEmail, viaProvider } from './support/helpers.mjs';

const EMAIL = 'owner@example.test';
const refusals = (context) => {
  const seen = { refused: [], api: 0 };
  context.on('response', (res) => {
    if (!new URL(res.url()).pathname.startsWith('/api/')) return;
    seen.api++;
    if (res.status() === 429) seen.refused.push(res.url());
  });
  return seen;
};

test('closed email sign-up: no form is offered, direct links explain and offer the providers', async ({ page, app }) => {
  app.env.EMAIL_SIGNUP = undefined;
  await page.goto('/#/auth/login');
  await expect(page.getByRole('button', { name: 'Увійти', exact: true })).toBeVisible();
  await expect(page.getByText('Новий профіль створюйте через Google або Wargaming.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Реєстрація поштою' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Забули пароль?' })).toHaveCount(0);
  for (const [path, text] of [['register', 'Реєстрація поштою поки закрита.'], ['forgot', 'Листи для відновлення пароля поки не надсилаємо.']]) {
    await page.goto('/#/auth/' + path);
    await expect(page.locator('.auth .note')).toContainText(text);
    await expect(page.locator('.auth form')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Google' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Wargaming (EU)' })).toBeVisible();
    await page.getByRole('link', { name: 'До входу' }).click();
    await expect(page.getByLabel('Пароль', { exact: true })).toBeVisible();
  }
  expect(app.mail).toHaveLength(0);
  expect(count(app, 'SELECT count(*) n FROM auth_attempts')).toBe(0);
});

test('closed email sign-up: a new profile comes from a provider and cannot add an address yet', async ({ page, app }) => {
  app.env.EMAIL_SIGNUP = undefined;
  await viaProvider(page, app, 'google', { sub: 'g-closed' });
  await expect(page.locator('.note')).toContainText('Профіль створено');
  await page.goto('/#/me/security');
  await expect(page.getByRole('heading', { name: 'Способи входу' })).toBeVisible();
  await expect(page.getByText('Додати пошту поки не можна: листи ще не надсилаємо.')).toBeVisible();
  await expect(page.locator('[data-form="link-email"]')).toHaveCount(0);
});

test('closed email sign-up: a profile with a password signs in and changes the password as before', async ({ page, app }) => {
  await registerByEmail(page, app, EMAIL);
  app.env.EMAIL_SIGNUP = undefined;
  await page.context().clearCookies();
  await page.goto('/');
  await loginByEmail(page, EMAIL);
  await expect(page.getByRole('heading', { name: 'Профіль', exact: true })).toBeVisible();
  await page.goto('/#/me/security');
  const form = page.locator('[data-form="password"]');
  await form.getByLabel('Поточний пароль').fill(PASSWORD);
  await form.getByLabel(/Пароль \(від 10/).fill('brand new horse staple');
  await form.getByRole('button', { name: 'Змінити' }).click();
  await expect(form.locator('.note')).toHaveText('Пароль змінено, інші сесії завершено.');
  await page.context().clearCookies();
  await loginByEmail(page, EMAIL, 'brand new horse staple');
  await expect(page.getByRole('heading', { name: 'Профіль', exact: true })).toBeVisible();
});

test('several open tabs and quick browsing never meet a limit', async ({ seed, open, app }) => {
  const user = await seed({ google: 'many-tabs', games: [501, 502] });
  const { context, page } = await open(user);
  const seen = refusals(context);
  const sections = ['overview', 'stats', 'battles', 'friends', 'ratings', 'privacy', 'profile', 'games', 'security'];
  const tabs = [page, ...await Promise.all([1, 2, 3].map(() => context.newPage()))];
  await Promise.all(tabs.map(async (tab, i) => {
    // Every section once in each tab within seconds, about half of the 120 reads a minute.
    for (let s = 0; s < sections.length; s++) {
      await tab.goto('/#/me/' + sections[(s + i * 2) % sections.length]);
      await expect(tab.locator('#auth-link')).toContainText('Акаунт');
      await tab.waitForLoadState('networkidle');
    }
  }));
  for (const route of ['/', '/#/battles', '/#/']) await page.goto(route);
  expect(seen.refused).toEqual([]);
  expect(seen.api).toBeGreaterThan(40);
  expect(count(app, "SELECT count(*) n FROM audit_logs WHERE outcome='denied'")).toBe(0);
});

test('a used-up day of heavy reading keeps the profile frame and signing out within reach', async ({ seed, open, app }) => {
  const user = await seed({ google: 'used-up', games: [503] });
  const { page } = await open(user);
  for (const name of ['reads:user', 'daily:user']) {
    const c = await counter(app.env, name, user.userId);
    app.db.prepare('INSERT INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start, c.max + 1);
  }
  await page.goto('/#/me/battles');
  await expect(page.getByRole('alert')).toHaveText('Забагато запитів.');
  await page.getByRole('navigation', { name: 'Розділи профілю' }).getByRole('link', { name: 'Безпека' }).click();
  await page.getByRole('button', { name: 'Вийти', exact: true }).click();
  await expect(page.locator('#auth-link')).toContainText('Увійти');
  expect(count(app, 'SELECT count(*) n FROM sessions WHERE revoked_at IS NULL')).toBe(0);
});

test('a refused check of the session does not show a signed-in person as signed out', async ({ seed, open, app }) => {
  const { page } = await open(await seed({ google: 'refused-check' }));
  await page.goto('/#/me/security');
  await expect(page.locator('#auth-link')).toContainText('Акаунт');
  app.env.RATE_LIMITER = { limit: async () => ({ success: false }) };
  try {
    expect((await apiGet(page, '/api/auth/session')).status).toBe(429);
    await page.goto('/#/auth/login'); // this page checks the session again
    await expect(page.getByLabel('Пароль', { exact: true })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#auth-link')).toContainText('Акаунт');
  } finally {
    delete app.env.RATE_LIMITER;
  }
});
