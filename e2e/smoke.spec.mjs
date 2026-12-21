import { test, expect } from './fixtures.mjs';
import { registerByEmail } from './support/helpers.mjs';

test('site loads from the isolated origin without console errors', async ({ page, context }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const requested = new Set();
  page.on('request', (r) => requested.add(new URL(r.url()).origin));
  await page.goto('/');
  await expect(page.locator('#app')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Увійти' })).toBeVisible();
  expect(errors).toEqual([]);
  expect([...requested]).toEqual([new URL(page.url()).origin]);
  expect(context.external).toEqual([]);
});

test('registration, session cookie and sign-out work over real HTTPS', async ({ page, app }) => {
  await registerByEmail(page, app, 'user-a@example.test');
  await page.getByRole('link', { name: 'До профілю' }).click();
  await expect(page.getByRole('heading', { name: 'Профіль', exact: true })).toBeVisible();
  const cookies = await page.context().cookies();
  const session = cookies.find((c) => c.name === '__Host-tankpulse');
  expect(session).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Lax', path: '/' });
  expect(app.db.prepare('SELECT count(*) n FROM users').get().n).toBe(1);
  await page.getByRole('link', { name: 'Безпека' }).click();
  await page.getByRole('button', { name: 'Вийти', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Вхід', exact: true })).toBeVisible();
  expect(await page.evaluate(async () => (await fetch('/api/auth/me')).status)).toBe(401);
});

test('two browser contexts keep independent sessions', async ({ browser, app, baseURL }) => {
  const a = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  const b = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
  try {
    const pageA = await a.newPage();
    const pageB = await b.newPage();
    await registerByEmail(pageA, app, 'user-a@example.test');
    await registerByEmail(pageB, app, 'user-b@example.test');
    const meA = await (await a.request.get('/api/auth/me')).json();
    const meB = await (await b.request.get('/api/auth/me')).json();
    expect(meA.user.public_id).not.toBe(meB.user.public_id);
    expect(meA.identities[0].label).toBe('user-a@example.test');
    expect(meB.identities[0].label).toBe('user-b@example.test');
    // A third context without a session sees nothing.
    const c = await browser.newContext({ baseURL, ignoreHTTPSErrors: true });
    expect((await c.request.get('/api/auth/me')).status()).toBe(401);
    await c.close();
  } finally {
    await a.close();
    await b.close();
  }
});

test('each test starts from a fresh database', async ({ app }) => {
  expect(app.db.prepare('SELECT count(*) n FROM users').get().n).toBe(0);
  expect(app.db.prepare('SELECT count(*) n FROM players').get().n).toBe(1);
  expect(app.mail).toEqual([]);
});
