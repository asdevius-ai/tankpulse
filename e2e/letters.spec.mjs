// Letters about notifications and invitations (Phase 08.5 and 08.6): the page that switches them
// off, the settings with letters on and the form of an invitation. Every letter goes to the double
// of the provider.
import { test, expect } from './fixtures.mjs';
import { apiSend, fits, inReach, setProfile, widerText } from './support/helpers.mjs';

const WIDTHS = [1440, 390, 320];
const KEY = 'k'.repeat(32);
const block = (page) => page.locator('[data-invite]');
const field = (page) => block(page).getByLabel('Запросити листом');
const send = (page) => block(page).getByRole('button', { name: 'Надіслати', exact: true });
const said = (page) => page.locator('.friends-feedback');
const alert = (page) => page.locator('[data-friends-alert]');
const card = (page) => page.locator('[data-notices]');
const choice = (page, title) => card(page).getByRole('radiogroup', { name: title, exact: true });
const ACCEPTED = 'Прийнято. Якщо цій адресі зараз можна написати, ми надішлемо лист';

// Switches both letters on for this test; the server of the next one starts with them off.
function lettersOn(app) {
  Object.assign(app.env, { NOTIFY_MAIL: 'enabled', INVITE_MAIL: 'enabled', INVITE_KEYS: KEY, EMAIL_DELIVERY: 'all' });
}
test.afterEach(({ server }) => { delete server.env.EMAIL_DELIVERY; });

const giveAddress = (app, user, email) => app.db.prepare(`INSERT INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at,password_hash)
  VALUES (?,?,'email','local',?,1,1,'x')`).run('mail-' + email, user.userId, email);

async function person(app, seed, open, name, at = '/#/me/friends', sub = name) {
  const user = await seed({ google: 'letters-' + sub });
  setProfile(app, user, { name });
  const { page, context } = await open(user);
  await page.goto(at);
  return { user, page, context };
}
async function findTab(app, seed, open, name = 'Sender') {
  const who = await person(app, seed, open, name, undefined, 'sender');
  await who.page.getByRole('tab', { name: 'Знайти' }).click();
  return who;
}
const createLink = async (page) => {
  await block(page).getByRole('button', { name: 'Створити посилання' }).click();
  await expect(block(page).getByLabel('Ваше посилання')).toBeVisible();
};

// A notification letter that has really been sent, with the person who asked and who was told.
async function noticeLetter(app, seed, open) {
  const told = await person(app, seed, open, 'Told', '/#/me/settings');
  giveAddress(app, told.user, 'told@example.test');
  await told.page.reload();
  await choice(told.page, 'Запити в друзі').getByLabel('І листом').check();
  await card(told.page).getByRole('button', { name: 'Зберегти сповіщення' }).click();
  await expect(card(told.page).locator('[role=status]')).toHaveText('Зміни збережено.');
  const asking = await person(app, seed, open, 'Asking');
  expect((await apiSend(asking.page, 'POST', '/api/me/friend-requests', { to: told.user.publicId })).status).toBe(201);
  await expect.poll(() => app.mail.length).toBe(1);
  return { told, letter: app.mail[0] };
}
const levels = (app, user) => app.db.prepare('SELECT requests FROM notification_settings WHERE user_id = ?').get(user.userId).requests;
// Every address and referrer the browser sends from now on.
function watchAddresses(page) {
  const seen = [];
  page.on('request', (request) => seen.push(request.url(), request.headers().referer ?? ''));
  return seen;
}

test('the header link of a letter leads to a page whose button switches letters off', async ({ app, seed, open }) => {
  lettersOn(app);
  const { told, letter } = await noticeLetter(app, seed, open);
  const header = letter.headers['List-Unsubscribe'].slice(1, -1);
  const token = new URL(header).searchParams.get('t');
  const { page } = await open();
  await page.goto(header);
  await expect(page).toHaveURL(`${app.origin}/#/unsubscribe/${token}`);
  await expect(page.getByText('Вимкнути листи зі сповіщеннями?')).toBeVisible();
  // Opening the link changes nothing, and no address shows who it is about.
  expect(levels(app, told.user)).toBe('mail');
  await expect(page.locator('#app')).not.toContainText('Told');
  const seen = watchAddresses(page);
  await page.getByRole('button', { name: 'Вимкнути листи' }).click();
  await expect(page.locator('.auth [role=status]')).toContainText('листів зі сповіщеннями більше не буде');
  await expect(page.locator('.auth [role=status]')).toBeFocused();
  await expect(page).toHaveURL(`${app.origin}/#/unsubscribe`);
  expect(levels(app, told.user)).toBe('site');
  // Loaded again, the address has no token: nothing is claimed to be broken.
  await page.reload();
  await expect(page.locator('.auth')).toHaveText('Щоб відписатися, відкрийте посилання з листа.');
  await expect(page.locator('.auth [role=alert]')).toHaveCount(0);
  expect(seen.filter((value) => value.includes(token))).toEqual([]);
  await page.goto('/#/services');
  expect(seen.filter((value) => value.includes(token))).toEqual([]);
});

test('the page says what went wrong and what a broken link is', async ({ app, open }) => {
  const { page } = await open();
  await page.goto('/#/unsubscribe/abc');
  await expect(page.locator('.auth [role=alert]')).toContainText('Посилання недійсне');
  await expect(page.locator('.auth').getByRole('button')).toHaveCount(0);
  await page.goto('/#/unsubscribe/' + '0'.repeat(64));
  let answer = { status: 429, json: { error: 'rate_limited' } };
  await page.route('**/api/mail/unsubscribe', (request) => request.fulfill(answer));
  const press = () => page.getByRole('button', { name: 'Вимкнути листи' }).click();
  await page.getByRole('button', { name: 'Вимкнути листи' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.auth [role=status]')).toHaveText('Забагато спроб. Спробуйте пізніше.');
  await expect(page.getByRole('button', { name: 'Вимкнути листи' })).toBeFocused();
  answer = { status: 503, json: { error: 'unavailable' } };
  await press();
  await expect(page.locator('.auth [role=status]')).toHaveText('Не вдалося підтвердити, чи спрацювало. Натисніть ще раз пізніше: повторювати безпечно.');
  await expect(page).toHaveURL(`${app.origin}/#/unsubscribe/${'0'.repeat(64)}`);
  answer = { status: 400, json: { error: 'invalid_token' } };
  await press();
  await expect(page.locator('.auth [role=alert]')).toContainText('Посилання недійсне');
});

test('a held Enter in the address sends one invitation, also while answers are lost', async ({ app, seed, open }) => {
  lettersOn(app);
  const { page } = await findTab(app, seed, open);
  await createLink(page);
  let posts = 0;
  await page.route('**/api/me/invites/mail', (route) => { posts++; return route.fulfill({ status: 503, json: { error: 'unavailable' } }); });
  await field(page).fill('friend@example.test');
  await field(page).focus();
  await page.keyboard.down('Enter');
  for (let i = 0; i < 3; i++) {
    await expect(alert(page)).toContainText('Не вдалося підтвердити');
    await expect(field(page)).toBeFocused();
    await page.keyboard.down('Enter');
  }
  await page.keyboard.up('Enter');
  expect(posts).toBe(1);
  await field(page).press('Enter');
  await expect.poll(() => posts).toBe(2);
});

test('an invitation by letter: one text for every address, the field emptied, the own limit told', async ({ app, seed, open }) => {
  lettersOn(app);
  const { page } = await findTab(app, seed, open);
  // Without a link there is nothing to send.
  await expect(block(page)).toContainText('Створити посилання');
  await expect(field(page)).toHaveCount(0);
  await createLink(page);
  await expect(field(page)).toBeVisible();
  await expect(block(page)).not.toContainText('Листів-запрошень поки не надсилаємо');

  await field(page).fill('not an address');
  await send(page).click();
  await expect(alert(page)).toContainText('Перевірте адресу пошти');
  await expect(field(page)).toHaveValue('not an address');
  await expect(field(page)).toBeFocused();

  // What is typed survives a redraw of the block.
  await field(page).fill('friend@example.test');
  await block(page).getByRole('button', { name: 'Нове посилання' }).click();
  await block(page).getByRole('button', { name: 'Назад' }).click();
  await expect(field(page)).toHaveValue('friend@example.test');

  await field(page).press('Enter');
  await expect(said(page)).toHaveText(ACCEPTED);
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toBeFocused();
  await expect.poll(() => app.mail.length).toBe(1);
  // The same address again: the same words, no second letter.
  for (const address of ['friend@example.test', 'b@example.test', 'c@example.test']) {
    await field(page).fill(address);
    await send(page).click();
    await expect(said(page)).toHaveText(ACCEPTED);
    await expect(field(page)).toHaveValue('');
  }
  await expect.poll(() => app.mail.length).toBe(3);
  await field(page).fill('d@example.test');
  await send(page).click();
  await expect(said(page)).toHaveText(ACCEPTED);
  await field(page).fill('e@example.test');
  await send(page).click();
  await expect(alert(page)).toContainText('до 5 на добу');
  await expect(field(page)).toHaveValue('e@example.test');

  // The recipient refuses from the letter, with no sign-in.
  const stop = app.mail[0].text.match(/#\/unsubscribe\/(\S+)/)[1];
  const guest = await open();
  await guest.page.goto('/#/unsubscribe/' + stop);
  await expect(guest.page.getByText('Більше не надсилати запрошень на цю адресу?')).toBeVisible();
  await guest.page.getByRole('button', { name: 'Не надсилати' }).click();
  await expect(guest.page.locator('.auth [role=status]')).toHaveText('Готово. Запрошень на цю адресу більше не буде.');
  expect(app.db.prepare('SELECT count(*) n FROM invite_addresses WHERE blocked_at IS NOT NULL').get().n).toBe(1);
});

test('a lost answer of an invitation by letter is not told as a plain failure', async ({ app, seed, open }) => {
  lettersOn(app);
  const { page } = await findTab(app, seed, open);
  await createLink(page);
  await page.route('**/api/me/invites/mail', async (request) => { await request.fetch(); await request.abort('connectionreset'); });
  await field(page).fill('friend@example.test');
  await send(page).click();
  await expect(alert(page)).toHaveText('Не вдалося підтвердити, чи прийнято запрошення. Повторна спроба теж лічиться в ліміт 5 листів на добу');
  await expect(field(page)).toHaveValue('friend@example.test');
});

test('the form goes with the link that stops working and with letters that are switched off', async ({ app, seed, open }) => {
  lettersOn(app);
  const { page, user } = await findTab(app, seed, open);
  await createLink(page);
  app.db.prepare("UPDATE user_social_settings SET discoverability = 'hidden' WHERE user_id = ?").run(user.userId);
  await field(page).fill('a@example.test');
  await send(page).click();
  await expect(alert(page)).toContainText('посилання зараз не діє');
  await expect(field(page)).toHaveCount(0);
  await expect(block(page)).toContainText('Посилання зараз не діє');

  app.db.prepare("UPDATE user_social_settings SET discoverability = 'code' WHERE user_id = ?").run(user.userId);
  await page.reload();
  await page.getByRole('tab', { name: 'Знайти' }).click();
  await expect(field(page)).toBeVisible();
  app.env.INVITE_MAIL = undefined;
  await field(page).fill('a@example.test');
  await send(page).click();
  await expect(alert(page)).toContainText('Листів-запрошень поки не надсилаємо');
  await expect(field(page)).toHaveCount(0);
  await expect(block(page)).toContainText('Передайте посилання самі');
  expect(app.mail).toHaveLength(0);
});

for (const width of WIDTHS) {
  test(`the form, the settings with letters and the way out fit at ${width} px, also with wider letters`, async ({ app, seed, open }) => {
    lettersOn(app);
    const who = await findTab(app, seed, open, 'Олександра-Вікторія Старокостян');
    const { page } = who;
    await page.setViewportSize({ width, height: 900 });
    await createLink(page);
    await field(page).fill('a-very-long-address-of-somebody@example.test');
    const check = async (scope) => {
      expect(await fits(page)).toBe(true);
      await inReach(page, scope.locator('.btn:visible, input:visible, label:visible, button:visible'));
    };
    await check(block(page));
    if (width <= 760) {
      for (const control of [field(page), send(page)]) expect(Math.round((await control.boundingBox()).height)).toBeGreaterThanOrEqual(44);
    }
    await widerText(page);
    await check(block(page));

    giveAddress(app, who.user, 'own@example.test');
    await page.goto('/#/me/settings');
    // The wider letters of the first part must go before they are measured again.
    await page.reload();
    await expect(card(page).getByLabel('І листом')).toHaveCount(3);
    await check(card(page));
    await widerText(page);
    await check(card(page));

    const guest = await open();
    await guest.page.setViewportSize({ width, height: 900 });
    for (const token of ['0'.repeat(64), `i1.${'0'.repeat(64)}.${'A'.repeat(43)}`, 'broken']) {
      await guest.page.goto('/#/unsubscribe/' + token);
      await guest.page.reload();
      await expect(guest.page.locator('.auth')).toBeVisible();
      expect(await fits(guest.page)).toBe(true);
      if (width <= 760) {
        for (const button of await guest.page.locator('.auth button').all()) expect(Math.round((await button.boundingBox()).height)).toBeGreaterThanOrEqual(44);
      }
      // Paragraphs and buttons of this page fill their column, so there is no width to compare: very
      // wide letters must still wrap inside the window.
      await guest.page.addStyleTag({ content: '.auth, .auth * { letter-spacing: .45em !important; }' });
      expect(await fits(guest.page)).toBe(true);
      await inReach(guest.page, guest.page.locator('.auth button'));
    }
  });
}
