// Regression of the Phase 03 email flows in a real browser: registration, mail links,
// sign-in, recovery and sign-out. The server rules themselves are covered by tests/auth.test.mjs.
import { test, expect } from './fixtures.mjs';
import { PASSWORD, age, count, loginByEmail, mailLink, registerByEmail, RECENT_PLUS } from './support/helpers.mjs';

const EMAIL = 'owner@example.test';

test('registration through a mailed one-time link creates one user and signs in', async ({ page, app }) => {
  await registerByEmail(page, app, EMAIL);
  expect(app.mail).toHaveLength(1);
  expect(app.mail[0].to).toEqual([EMAIL]);
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
  expect(count(app, "SELECT count(*) n FROM auth_identities WHERE provider='email'")).toBe(1);
  // The stored value is a keyed hash of the derived key, never the password.
  const hash = app.db.prepare('SELECT password_hash h FROM auth_identities').get().h;
  expect(hash).toMatch(/^v1\$/);
  expect(hash).not.toContain(PASSWORD);
  await page.getByRole('link', { name: 'До профілю' }).click();
  await page.getByRole('link', { name: 'Безпека' }).click();
  await expect(page.getByRole('heading', { name: 'Способи входу' })).toBeVisible();
  await expect(page.getByText(EMAIL)).toBeVisible();
});

test('sign-in works with the right password and fails neutrally with a wrong one', async ({ page, app }) => {
  await registerByEmail(page, app, EMAIL);
  await page.evaluate(() => fetch('/api/auth/session').then((r) => r.json()));
  await page.context().clearCookies();
  await loginByEmail(page, EMAIL, 'wrong horse battery');
  await expect(page.locator('.note')).toHaveText('Невірна пошта або пароль.');
  expect(await page.evaluate(async () => (await fetch('/api/auth/me')).status)).toBe(401);
  // An unknown address gets the same answer.
  await loginByEmail(page, 'nobody@example.test', PASSWORD);
  await expect(page.locator('.note')).toHaveText('Невірна пошта або пароль.');
  await loginByEmail(page, EMAIL);
  await expect(page.getByRole('heading', { name: 'Профіль', exact: true })).toBeVisible();
  expect(await page.evaluate(async () => (await fetch('/api/auth/me')).status)).toBe(200);
});

test('the message under a sign-in form is unseen while empty and appears with an error', async ({ page }) => {
  for (const [path, submit] of [['login', 'Увійти'], ['register', 'Надіслати посилання'], ['forgot', 'Надіслати посилання']]) {
    await page.goto('/#/auth/' + path);
    const button = page.locator('.auth form').getByRole('button', { name: submit, exact: true });
    await expect(button).toBeVisible();
    // Still rendered as a live region, but without a frame, a height or a gap of its own.
    const note = page.locator('.auth form').getByRole('status');
    await expect(note).toHaveCount(1);
    expect((await note.boundingBox()).height).toBe(0);
    // Only the padding (18px) and the border of the form are below the button.
    expect(await button.evaluate((last) =>
      last.form.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom)).toBeLessThan(20);
  }
  await loginByEmail(page, EMAIL, 'wrong horse battery');
  const note = page.locator('.auth form').getByRole('status');
  await expect(note).toHaveText('Невірна пошта або пароль.');
  expect((await note.boundingBox()).height).toBeGreaterThan(30);
});

test('registering a known address again mails a notice and creates no second user', async ({ page, app }) => {
  await registerByEmail(page, app, EMAIL);
  const before = app.mail.length;
  await page.context().clearCookies();
  await page.goto('/#/auth/register');
  await page.getByLabel('Пошта').fill(EMAIL);
  await page.getByRole('button', { name: 'Надіслати посилання' }).click();
  // Same neutral answer as for a new address.
  await expect(page.locator('.note')).toContainText('Якщо адресу можна використати');
  expect(app.mail).toHaveLength(before + 1);
  expect(app.mail.at(-1).text).not.toMatch(/#\/auth\/verify\//);
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
  expect(count(app, 'SELECT count(*) n FROM auth_identities')).toBe(1);
});

test('a reused or expired mail link is refused and creates nothing', async ({ page, app, open }) => {
  app.env.EMAIL_ALLOWLIST = EMAIL;
  await page.goto('/#/auth/register');
  await page.getByLabel('Пошта').fill(EMAIL);
  await page.getByRole('button', { name: 'Надіслати посилання' }).click();
  await expect(page.locator('.note')).toContainText('надіслали лист');
  const link = mailLink(app, 'verify');
  await page.goto(link);
  await page.getByLabel(/Пароль/).fill(PASSWORD);
  await page.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.locator('.note')).toContainText('Профіль створено');
  // The same link a second time, from another browser.
  const other = await open();
  await other.page.goto(link);
  await expect(other.page.locator('.note')).toHaveText('Посилання недійсне, застаріле або вже використане.');
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
  // A fresh link that outlives its 30 minutes.
  await other.page.goto('/#/auth/register');
  await other.page.getByLabel('Пошта').fill('late@example.test');
  app.env.EMAIL_ALLOWLIST += ',late@example.test';
  await other.page.getByRole('button', { name: 'Надіслати посилання' }).click();
  await expect(other.page.locator('.note')).toContainText('надіслали лист');
  age.mailLinks(app, 31 * 60);
  await other.page.goto(mailLink(app, 'verify'));
  await expect(other.page.locator('.note')).toHaveText('Посилання недійсне, застаріле або вже використане.');
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
});

test('password recovery: new password works, old one is refused, every session ends', async ({ page, app, open }) => {
  await registerByEmail(page, app, EMAIL);
  const second = await open();
  await second.page.goto('/');
  await second.page.context().clearCookies();
  await loginByEmail(second.page, EMAIL);
  await expect(second.page.getByRole('heading', { name: 'Профіль', exact: true })).toBeVisible();
  const forgotten = await open();
  await forgotten.page.goto('/#/auth/forgot');
  await forgotten.page.getByLabel('Пошта').fill(EMAIL);
  await forgotten.page.getByRole('button', { name: 'Надіслати посилання' }).click();
  await expect(forgotten.page.locator('.note')).toContainText('надіслали лист');
  await forgotten.page.goto(mailLink(app, 'reset'));
  await forgotten.page.getByLabel(/Пароль/).fill('brand new horse staple');
  await forgotten.page.getByRole('button', { name: 'Зберегти' }).click();
  await expect(forgotten.page.locator('.note')).toContainText('Пароль змінено, всі сесії завершено');
  // Both earlier sessions are gone.
  for (const p of [page, second.page]) {
    expect(await p.evaluate(async () => (await fetch('/api/auth/me')).status)).toBe(401);
  }
  await loginByEmail(forgotten.page, EMAIL, PASSWORD);
  await expect(forgotten.page.locator('.note')).toHaveText('Невірна пошта або пароль.');
  await loginByEmail(forgotten.page, EMAIL, 'brand new horse staple');
  await expect(forgotten.page.getByRole('heading', { name: 'Профіль', exact: true })).toBeVisible();
  expect(count(app, 'SELECT count(*) n FROM users')).toBe(1);
});

test('password change on the account page needs the current password', async ({ page, app }) => {
  await registerByEmail(page, app, EMAIL);
  await page.getByRole('link', { name: 'До профілю' }).click();
  await page.getByRole('link', { name: 'Безпека' }).click();
  const form = page.locator('[data-form="password"]');
  await form.getByLabel('Поточний пароль').fill('not my password');
  await form.getByLabel(/Пароль \(від 10/).fill('another long password');
  await form.getByRole('button', { name: 'Змінити' }).click();
  await expect(form.locator('.note')).toHaveText('Невірна пошта або пароль.');
  await form.getByLabel('Поточний пароль').fill(PASSWORD);
  await form.getByRole('button', { name: 'Змінити' }).click();
  await expect(form.locator('.note')).toHaveText('Пароль змінено, інші сесії завершено.');
});

test('signing out from the account page ends the session and clears the cookie', async ({ page, app }) => {
  await registerByEmail(page, app, EMAIL);
  await page.getByRole('link', { name: 'До профілю' }).click();
  await page.getByRole('link', { name: 'Безпека' }).click();
  await page.getByRole('button', { name: 'Вийти', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Вхід', exact: true })).toBeVisible();
  expect((await page.context().cookies()).find((c) => c.name === '__Host-tankpulse')).toBeUndefined();
  expect(await page.evaluate(async () => (await fetch('/api/auth/me')).status)).toBe(401);
  // Fresh-sign-in window helper is exercised elsewhere; here the window never matters.
  expect(RECENT_PLUS).toBeGreaterThan(900);
});
