import { test, expect } from './fixtures.mjs';

const PASSWORD = 'correct horse battery';

async function register(page, app, email) {
  app.env.EMAIL_ALLOWLIST = [app.env.EMAIL_ALLOWLIST, email].filter(Boolean).join(',');
  await page.goto('/#/auth/register');
  await page.getByLabel('Пошта').fill(email);
  await page.getByRole('button', { name: 'Надіслати посилання' }).click();
  await expect(page.locator('.note')).toContainText('надіслали лист');
  const mail = app.mail.at(-1);
  expect(mail.to).toContain(email);
  const token = mail.text.match(/#\/auth\/verify\/([A-Za-z0-9_-]{43})/)[1];
  await page.goto('/#/auth/verify/' + token);
  await page.getByLabel(/Пароль/).fill(PASSWORD);
  await page.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.locator('.note')).toContainText('Профіль створено, ви увійшли.');
  await page.getByRole('link', { name: 'До акаунта' }).click();
  await expect(page.getByRole('heading', { name: 'Акаунт', exact: true })).toBeVisible();
}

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
  await register(page, app, 'user-a@example.test');
  const cookies = await page.context().cookies();
  const session = cookies.find((c) => c.name === '__Host-tankpulse');
  expect(session).toMatchObject({ secure: true, httpOnly: true, sameSite: 'Lax', path: '/' });
  expect(app.db.prepare('SELECT count(*) n FROM users').get().n).toBe(1);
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
    await register(pageA, app, 'user-a@example.test');
    await register(pageB, app, 'user-b@example.test');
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
