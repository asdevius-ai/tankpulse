// Phase 11.4: the suspended person, against the real server: the pass in place of a session, the page
// #/suspended, the appeal and the way back. Google, WG and mail are the doubles of the fixture.
import { test, expect } from './fixtures.mjs';
import { PASSWORD, apiSend, befriend, fits, holdEnter, loginByEmail, mailLink, recordMotion, setProfile, widerText } from './support/helpers.mjs';
import { deriveKey } from '../tests/harness.mjs';
import { CLIENT_KDF, hashPassword } from '../worker/src/auth/password.js';
import { userStore } from '../worker/src/users.js';

const WEEK = 7 * 86400;
const at = () => Math.floor(Date.now() / 1000);
const HOSTILE = '<img src=x onerror="window.pwned=1"> </textarea><b>жирний</b> "\' &amp;';
const REPORTER = 'Zzyzx-Reporter';

let serial = 0;
async function person(app, seed, name, extra = {}) {
  const sub = `g-susp-${++serial}`;
  const user = await seed({ google: sub, ...extra });
  setProfile(app, user, { name });
  app.db.prepare('UPDATE auth_identities SET created_at = ? WHERE user_id = ?').run(at() - WEEK - 60, user.userId);
  app.db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run(at() - 30 * 86400, user.userId);
  return { ...user, sub, name };
}
async function withEmail(app, who) {
  const email = `${who.name.toLowerCase()}@example.test`;
  const passwordHash = await hashPassword(app.env, await deriveKey(email, PASSWORD, CLIENT_KDF.iterations));
  await app.env.DB.batch(userStore(app.env).addIdentity(who.userId, { provider: 'email', email, passwordHash }));
  return Object.assign(who, { email });
}
function appoint(app, who, by = null) {
  const identity = app.db.prepare("SELECT id FROM auth_identities WHERE user_id = ? AND provider = 'google'").get(who.userId).id;
  app.db.prepare('INSERT INTO staff(user_id, role, identity_id, granted_by, granted_at) VALUES (?,?,?,?,?)')
    .run(who.userId, by ? 'moderator' : 'admin', identity, by?.userId ?? null, at());
  app.db.prepare('UPDATE sessions SET staff_at = ? WHERE user_id = ?').run(at(), who.userId);
  return who;
}
async function team(app, seed) {
  const admin = appoint(app, await person(app, seed, 'Адмін Оксана'));
  return { admin, mod: appoint(app, await person(app, seed, 'Модератор Марко'), admin) };
}
async function request(open, who, method, path, body, status = 200) {
  const { page, context } = await open(who);
  expect((await apiSend(page, method, path, body)).status).toBe(status);
  await context.close();
}
// A moderator's suspension of 7 days with the case passed on: the one a person may appeal.
async function blockedByModerator(open, app, seed, mod, target) {
  await request(open, await person(app, seed, REPORTER + serial), 'POST', '/api/me/reports', { to: target.publicId, rule: 4, text: 'погрози' }, 202);
  const c = app.db.prepare('SELECT code, version FROM moderation_cases WHERE user_id = ?').get(target.userId);
  await request(open, mod, 'POST', `/api/staff/cases/${c.code}/escalate`, { version: c.version, rule: 4, days: 7 });
}
const blockedByAdmin = (open, admin, target, days = 30) => request(open, admin, 'POST', `/api/staff/people/${target.publicId}/sanctions`,
  { rule: 4, measures: [{ kind: 'suspension', days }], seen: null });

const view = (page) => page.locator('.suspended-page');
const words = (page) => view(page).getByRole('textbox');
const send = (page) => view(page).getByRole('button', { name: 'Надіслати оскарження' });
const said = (page) => view(page).locator('[data-said]');
const title = (page) => view(page).getByRole('heading', { level: 1 });
async function signIn(page, who) {
  await loginByEmail(page, who.email);
  await expect(page).toHaveURL(/#\/suspended$/);
  await expect(title(page)).toHaveText('Профіль заблоковано');
}

test('the full circle: blocked, the pass by password, an appeal, lifted, and the friends are back', async ({ app, seed, open }) => {
  const { admin, mod } = await team(app, seed);
  const target = await withEmail(app, await person(app, seed, 'Birchwood'));
  const friend = await person(app, seed, 'Laurel');
  befriend(app, target, friend);
  const them = await open(target);
  await them.page.goto('/#/me/friends');
  await expect(them.page.locator('.friends-person')).toContainText('Laurel');
  await blockedByModerator(open, app, seed, mod, target);
  await them.page.reload();
  await expect(them.page).toHaveURL(/#\/auth\/login/);

  const page = them.page;
  const paths = [];
  const documentTitle = await page.title();
  page.on('request', (r) => { if (r.url().includes('/api/')) paths.push(new URL(r.url()).pathname); });
  await signIn(page, target);
  await expect(page.locator('#auth-link')).toHaveText('Увійти');
  await expect(page.locator('#bell, #staff-link')).toHaveCount(0);
  await expect(view(page).getByRole('link', { name: 'Правило 4. Погрози й ненависть' })).toHaveAttribute('href', '#/rules/4');
  await expect(view(page)).toContainText('За це правило уперше');
  await expect(view(page).locator('h2').first()).toHaveText(/^До \d+ .+ \d{4} р\., \d\d:\d\d$/);
  await expect(view(page)).toContainText('не видалені');
  expect(paths.filter((p) => p.startsWith('/api/me') || p.startsWith('/api/staff'))).toEqual([]);
  expect(await page.title()).toBe(documentTitle);
  const held = await page.evaluate(() => JSON.stringify([location.href, sessionStorage, localStorage]));
  for (const secret of ['Birchwood', REPORTER, target.email]) {
    expect(held).not.toContain(secret);
    expect(await view(page).innerText()).not.toContain(secret);
  }

  // A lost answer keeps the words; the reading of a rule does too.
  await words(page).fill(HOSTILE);
  await expect(view(page).locator('.me-count')).toHaveText(`${HOSTILE.length}/1000`);
  await view(page).getByRole('link', { name: /^Правило 4/ }).click();
  await expect(page.locator('.rules-page')).toBeVisible();
  await page.goBack();
  await expect(words(page)).toHaveValue(HOSTILE);
  await page.route('**/api/suspended/appeal', (route) => route.abort('connectionfailed'), { times: 1 });
  await send(page).click();
  await expect(said(page)).toContainText('Не вдалося підтвердити, чи оскарження надіслано');
  await expect(words(page)).toHaveValue(HOSTILE);
  await send(page).click();
  await expect(said(page)).toContainText('Оскарження надіслано');
  await expect(view(page).locator('[data-appeal-state]')).toContainText('чекає відповіді адміністратора');
  await expect(view(page).locator('form')).toHaveCount(0);
  expect(app.db.prepare('SELECT text FROM appeals').get().text).toBe(HOSTILE);

  const boss = await open(admin);
  await boss.page.goto('/#/me/moderation/appeals');
  const row = boss.page.locator('.mod-panel [data-code]');
  await expect(row.locator('.md-quote')).toHaveText(HOSTILE);
  await expect(row.locator('img')).toHaveCount(0);
  expect(await boss.page.content()).not.toContain(REPORTER);
  await row.getByRole('button', { name: 'Зняти покарання' }).click();
  await expect(row.locator('[data-mod-confirm]')).toContainText('людина зможе увійти');
  await row.getByRole('button', { name: 'Підтвердити' }).click();
  await expect(boss.page.locator('.mod-panel')).toContainText('Оскаржень немає');
  await expect(boss.page.locator('.me-view .me-feedback')).toHaveText('Покарання знято');

  await page.reload();
  await expect(title(page)).toHaveText('Блокування закінчилось');
  await view(page).getByRole('link', { name: 'Увійти' }).click();
  await loginByEmail(page, target.email);
  await expect(page.locator('#bell')).toBeVisible();
  await page.goto('/#/me/friends');
  await expect(page.locator('.friends-person')).toContainText('Laurel');
});

for (const provider of ['google', 'wg']) {
  test(`sign-in through ${provider} leads to the page as well`, async ({ app, seed, open }) => {
    const { admin } = await team(app, seed);
    const target = await person(app, seed, 'Threat', provider === 'wg' ? { wgLogin: 501 } : {});
    await blockedByAdmin(open, admin, target);
    const { page } = await open();
    if (provider === 'wg') app.state.wgAccount = 501;
    else app.state.googleClaims = { sub: target.sub };
    await page.goto('/#/auth/login');
    await page.getByRole('button', { name: provider === 'wg' ? 'Wargaming (EU)' : 'Google', exact: true }).click();
    await expect(page).toHaveURL(/#\/suspended$/);
    await expect(title(page)).toHaveText('Профіль заблоковано');
    await expect(page.locator('#auth-link')).toHaveText('Увійти');
  });
}

test('a decision of an administrator is final: no form, and said plainly', async ({ app, seed, open }) => {
  const { admin } = await team(app, seed);
  const target = await withEmail(app, await person(app, seed, 'Threat'));
  await blockedByAdmin(open, admin, target, null);
  const { page } = await open();
  await signIn(page, target);
  await expect(view(page).locator('h2').first()).toHaveText('Без строку');
  await expect(view(page)).toContainText('Рішення адміністратора остаточне, оскаржити його не можна');
  await expect(view(page).locator('form')).toHaveCount(0);
});

test('a term that is over lets the password sign in; a wrong password says what it always says', async ({ app, seed, open }) => {
  const { admin } = await team(app, seed);
  const target = await withEmail(app, await person(app, seed, 'Threat'));
  await blockedByAdmin(open, admin, target);
  const { page } = await open();
  await loginByEmail(page, target.email, 'something else entirely');
  await expect(page.locator('.auth .note')).toHaveText('Невірна пошта або пароль.');
  await expect(page).toHaveURL(/#\/auth\/login/);
  await page.goto('/#/suspended');
  await expect(title(page)).toHaveText('Увійдіть ще раз');

  // The database takes only a row of this moment, so the term is a short one and is waited out.
  const past = await withEmail(app, await person(app, seed, 'Over'));
  const end = at() + 2;
  app.db.prepare(`INSERT INTO sanctions(user_id,kind,rule,offence,step,by_role,created_by,created_at,ends_at)
    VALUES (?,'suspension',4,'over000001',1,'admin',?,?,?)`).run(past.userId, admin.userId, at(), end);
  await expect.poll(at).toBeGreaterThan(end);
  await loginByEmail(page, past.email);
  await expect(page.locator('#bell')).toBeVisible();
});

test('the pass has run out: the words stay, and another sign-in brings them back', async ({ app, seed, open }) => {
  const { mod } = await team(app, seed);
  const target = await withEmail(app, await person(app, seed, 'Threat'));
  await blockedByModerator(open, app, seed, mod, target);
  const { page } = await open();
  await signIn(page, target);
  await words(page).fill('мої слова');
  app.db.prepare('DELETE FROM suspended_visits').run();
  await send(page).click();
  await expect(view(page).locator('[data-expired]')).toContainText('оскарження не надіслано');
  await expect(words(page)).toHaveValue('мої слова');
  await view(page).locator('[data-expired]').getByRole('link', { name: 'Увійти' }).click();
  await signIn(page, target);
  await expect(words(page)).toHaveValue('мої слова');
  await send(page).click();
  await expect(said(page)).toContainText('Оскарження надіслано');
  app.db.prepare('DELETE FROM suspended_visits').run();
  await page.reload();
  await expect(title(page)).toHaveText('Увійдіть ще раз');
  await expect(view(page)).not.toContainText('Правило');
});

test('another pass meanwhile: its token is read again and nothing typed is lost', async ({ app, seed, open }) => {
  const { mod } = await team(app, seed);
  const target = await withEmail(app, await person(app, seed, 'Threat'));
  await blockedByModerator(open, app, seed, mod, target);
  const { page, context } = await open();
  await signIn(page, target);
  await words(page).fill('слова');
  const second = await context.newPage();
  await signIn(second, target);
  await send(page).click();
  await expect(said(page)).toContainText('Не надіслано. Натисніть ще раз.');
  await expect(words(page)).toHaveValue('слова');
  await send(page).click();
  await expect(said(page)).toContainText('Оскарження надіслано');
});

test('two suspended people in one browser: nothing of one is sent in the name of the other', async ({ app, seed, open }) => {
  const { mod } = await team(app, seed);
  const first = await withEmail(app, await person(app, seed, 'Alpha'));
  const other = await withEmail(app, await person(app, seed, 'Bravo'));
  await blockedByModerator(open, app, seed, mod, first);
  await blockedByModerator(open, app, seed, mod, other);
  const codeOf = (who) => app.db.prepare("SELECT code FROM sanctions WHERE user_id = ? AND kind = 'suspension'").get(who.userId).code;
  const form = (page) => view(page).locator('[data-appeal-form]');
  const appeals = () => app.db.prepare('SELECT count(*) n FROM appeals').get().n;
  const { page, context } = await open();
  await signIn(page, first);
  await words(page).fill('слова першого');
  const second = await context.newPage();
  await signIn(second, other);
  await send(page).click();
  await expect(said(page)).toContainText('Тут тепер інше блокування');
  await expect(form(page)).toHaveAttribute('data-appeal-form', codeOf(other));
  await expect(words(page)).toHaveValue('');
  await expect(page.getByRole('heading', { name: 'Профіль заблоковано' })).toBeFocused();
  expect(appeals()).toBe(0);
  // «Вийти» of a page that shows somebody else's sanction does not end this pass without a look.
  await signIn(second, first);
  await words(page).fill('слова другого');
  await view(page).getByRole('button', { name: 'Вийти' }).click();
  await expect(said(page)).toContainText('Тут тепер інше блокування');
  await expect(form(page)).toHaveAttribute('data-appeal-form', codeOf(first));
  await expect(words(page)).toHaveValue('');
  expect(app.db.prepare('SELECT count(*) n FROM suspended_visits WHERE user_id = ?').get(first.userId).n).toBeGreaterThan(0);
  await words(page).fill('тепер свої');
  await send(page).click();
  await expect(said(page)).toContainText('Оскарження надіслано');
  expect({ ...app.db.prepare('SELECT s.user_id, a.text FROM appeals a JOIN sanctions s ON s.id = a.sanction_id').get() })
    .toEqual({ user_id: first.userId, text: 'тепер свої' });
});

test('«Вийти» ends the pass of this browser; without a connection it says so and stays', async ({ app, seed, open }) => {
  const { mod } = await team(app, seed);
  const target = await withEmail(app, await person(app, seed, 'Threat'));
  await blockedByModerator(open, app, seed, mod, target);
  const passes = () => app.db.prepare('SELECT count(*) n FROM suspended_visits').get().n;
  const out = (page) => view(page).getByRole('button', { name: 'Вийти' });
  const { page, context } = await open();
  await signIn(page, target);
  await words(page).fill('мої слова');
  await page.route('**/api/suspended', (route) => route.abort('connectionfailed'), { times: 1 });
  await out(page).click();
  await expect(said(page)).toHaveText('Не вдалося вийти. Спробуйте ще раз.');
  await expect(out(page)).toBeFocused();
  await expect(words(page)).toHaveValue('мої слова');
  expect(passes()).toBe(1);

  // Another tab has signed the same person in: the new token is read and the press is enough.
  const second = await context.newPage();
  await signIn(second, target);
  await out(page).click();
  await expect(page).toHaveURL(/#\/auth\/login/);
  expect(passes()).toBe(1); // the pass of the first sign-in waits for its half hour, without a cookie
  expect((await context.cookies()).filter((c) => c.name === '__Host-tankpulse-suspended')).toEqual([]);
  await page.goto('/#/suspended');
  await expect(title(page)).toHaveText('Увійдіть ще раз');
  await expect(out(page)).toHaveCount(0);

  // The words do not wait for the next person. A pass that has run out takes the button with it.
  await signIn(page, target);
  await expect(words(page)).toHaveValue('');
  app.db.prepare('DELETE FROM suspended_visits').run();
  await words(page).fill('пізно');
  await send(page).click();
  await expect(view(page).locator('[data-expired]')).toBeVisible();
  await expect(out(page)).toHaveCount(0);
});

test('a forgotten password can be replaced, and then the page is reached', async ({ app, seed, open }) => {
  const { admin } = await team(app, seed);
  const target = await withEmail(app, await person(app, seed, 'Threat'));
  await blockedByAdmin(open, admin, target);
  app.env.EMAIL_ALLOWLIST = target.email;
  const { page } = await open();
  await page.goto('/#/auth/forgot');
  await page.getByLabel('Пошта').fill(target.email);
  await page.getByRole('button', { name: 'Надіслати посилання' }).click();
  await expect(page.locator('.note')).toContainText('надіслали лист');
  await page.goto(mailLink(app, 'reset'));
  await page.getByLabel(/Пароль/).fill(PASSWORD + ' new');
  await page.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.locator('.auth')).toContainText('Увійдіть з новим паролем.');
  await loginByEmail(page, target.email, PASSWORD + ' new');
  await expect(page).toHaveURL(/#\/suspended$/);
  await expect(title(page)).toHaveText('Профіль заблоковано');
});

for (const width of [1440, 390, 320]) {
  test(`${width} px: an appeal answered with «лишено» shows the answer and no form`, async ({ app, seed, open }) => {
    const { admin, mod } = await team(app, seed);
    const target = await withEmail(app, await person(app, seed, 'Threat'));
    await blockedByModerator(open, app, seed, mod, target);
    const { page } = await open();
    await page.setViewportSize({ width, height: 900 });
    await signIn(page, target);
    await words(page).fill('Це помилка');
    await send(page).click();
    await expect(view(page).locator('[data-appeal-state]')).toContainText('чекає відповіді адміністратора');
    const { code } = app.db.prepare('SELECT code FROM sanctions WHERE user_id = ?').get(target.userId);
    await request(open, admin, 'POST', `/api/staff/appeals/${code}/decision`, { outcome: 'kept' });
    await page.reload();
    await expect(view(page).locator('[data-appeal-state]')).toContainText('покарання лишено');
    await expect(title(page)).toHaveText('Профіль заблоковано');
    await expect(view(page).locator('form')).toHaveCount(0);
    expect(await fits(page)).toBe(true);
  });
}

test('keyboard, held Enter and reduced motion', async ({ app, seed, open }) => {
  const { mod } = await team(app, seed);
  const target = await withEmail(app, await person(app, seed, 'Threat'));
  await blockedByModerator(open, app, seed, mod, target);
  const { page } = await open();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await recordMotion(page);
  await signIn(page, target);
  await words(page).focus();
  await page.keyboard.type('чому');
  await page.keyboard.press('Tab');
  await expect(send(page)).toBeFocused();
  let posts = 0;
  page.on('request', (r) => { if (r.url().endsWith('/api/suspended/appeal')) posts++; });
  await holdEnter(page, send(page));
  await expect(view(page).locator('[data-appeal-state]')).toBeFocused();
  expect(posts).toBe(1);
  expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect.getTiming().duration > 1).length)).toBe(0);
});

for (const width of [1440, 390, 320]) {
  test(`${width} px: the page of the suspended person fits, also with wider letters`, async ({ app, seed, open }) => {
    const { mod } = await team(app, seed);
    const target = await withEmail(app, await person(app, seed, 'Threat'));
    await blockedByModerator(open, app, seed, mod, target);
    const { page } = await open();
    await page.setViewportSize({ width, height: 900 });
    await signIn(page, target);
    await words(page).fill('Безпробільнийтекст'.repeat(12));
    const small = () => view(page).evaluate((root) => [...root.querySelectorAll('button, a.btn, a.link-b, textarea')]
      .filter((el) => el.offsetParent && el.getBoundingClientRect().height < 43.5).map((el) => el.outerHTML.slice(0, 80)));
    if (width < 760) expect(await small()).toEqual([]);
    expect(await fits(page)).toBe(true);
    await widerText(page, { measure: '.suspended-page h2', scope: '.suspended-page, .suspended-page *', spacing: '.2em' });
    expect(await fits(page)).toBe(true);
  });
}
