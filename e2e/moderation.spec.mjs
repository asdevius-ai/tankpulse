// Phase 11.3: the panel «Модерація» and what a punished person sees, against the real server. Roles are
// made in the database of the fixture, as an administrator would leave them; a confirmation with Google
// is either stamped on the session or done through the provider double.
import { test, expect } from './fixtures.mjs';
import { apiGet, apiSend, befriend, count, fits, holdEnter, recordMotion, setLevels, setProfile, widerText, shield, openModeration, bell, expectSection, openFriendsTab, accountButton, openAccountMenu, expectSignedOut, accountName } from './support/helpers.mjs';

const WEEK = 7 * 86400;
const at = () => Math.floor(Date.now() / 1000);
const HOSTILE = '<img src=x onerror="window.pwned=1"> </textarea><b>жирний</b> "\' &amp;';
// Names and descriptions may hold no angle brackets (migration 0005).
const HOSTILE_NAME = '" onerror="a()" &amp; \'x';
const SECRETS = ['Zzyzx-Reporter', 'Qwerty-Reporter', 'Plugh-Reporter', 'Xyzzy-Reporter'];

let serial = 0;
async function person(app, seed, name, { bio = '' } = {}) {
  const n = ++serial;
  const sub = `g-mod-${n}`;
  const user = await seed({ google: sub });
  setProfile(app, user, { name, bio });
  app.db.prepare('UPDATE auth_identities SET created_at = ? WHERE user_id = ?').run(at() - WEEK - 60, user.userId);
  app.db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run(at() - 30 * 86400, user.userId);
  return { ...user, sub, name };
}
const confirm = (app, who, when = at()) => app.db.prepare('UPDATE sessions SET staff_at = ? WHERE user_id = ?').run(when, who.userId);
function appoint(app, who, by = null, { confirmed = true } = {}) {
  const identity = app.db.prepare("SELECT id FROM auth_identities WHERE user_id = ? AND provider = 'google'").get(who.userId).id;
  app.db.prepare('INSERT INTO staff(user_id, role, identity_id, granted_by, granted_at) VALUES (?,?,?,?,?)')
    .run(who.userId, by ? 'moderator' : 'admin', identity, by?.userId ?? null, at());
  if (confirmed) confirm(app, who);
  return who;
}
async function team(app, seed, options) {
  const admin = appoint(app, await person(app, seed, 'Адмін Оксана'), null, options);
  const mod = appoint(app, await person(app, seed, 'Модератор Марко'), admin, options);
  return { admin, mod };
}

// A report through the real route, from a page of the reporter.
async function report(open, from, to, rule, text = '') {
  const { page, context } = await open(from);
  const answer = await apiSend(page, 'POST', '/api/me/reports', { to: to.publicId, rule, text });
  expect(answer.status).toBe(202);
  await context.close();
}
// A decision through the real route, for what the test is not about.
async function decide(open, by, app, about, body) {
  const row = app.db.prepare('SELECT code, version FROM moderation_cases WHERE user_id = ? ORDER BY id DESC').get(about.userId);
  const { page, context } = await open(by);
  expect((await apiSend(page, 'POST', `/api/staff/cases/${row.code}/decision`, { version: row.version, ...body })).status).toBe(200);
  await context.close();
}
const caseOf = (app, who) => app.db.prepare('SELECT code FROM moderation_cases WHERE user_id = ? ORDER BY id DESC').get(who.userId).code;
const sanctions = (app, who) => app.db.prepare('SELECT kind, rule, step, by_role, outcome, ends_at FROM sanctions WHERE user_id = ? ORDER BY kind, id')
  .all(who.userId);
const opened = (app, who) => app.db.prepare('SELECT outcome, level, decided_at FROM moderation_cases WHERE user_id = ? ORDER BY id DESC').get(who.userId);

async function visit(open, user, path) {
  const { page, context } = await open(user);
  const answers = [];
  const posts = [];
  page.on('response', async (response) => {
    if (response.url().includes('/api/staff/') || response.url().includes('/api/me/moderation')) answers.push(await response.text().catch(() => ''));
  });
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.url().includes('/api/staff/')) posts.push({ url: request.url(), body: request.postDataJSON() });
  });
  await page.goto(path);
  return { page, context, answers, posts };
}
const panel = (page) => page.locator('.mod-panel');
const decision = (page) => page.locator('[data-mod-decision]');
const pick = (page) => decision(page).locator('select[name=rule]');
const radios = (page, label) => decision(page).getByRole('radiogroup', { name: label, exact: true });
const choose = (page, label, value) => radios(page, label).getByText(value, { exact: true }).click();
const act = (page, name) => decision(page).getByRole('button', { name, exact: true });
const yes = (page) => decision(page).getByRole('button', { name: 'Підтвердити', exact: true });
const feedback = (page) => page.locator('.me-view .me-feedback');
const problem = (page) => page.locator('.me-view [data-friends-alert]');
const casePath = (app, who) => `/#/me/moderation/case/${caseOf(app, who)}`;

async function openCase(open, user, app, about) {
  const visited = await visit(open, user, casePath(app, about));
  await expect(visited.page.locator('[data-mod-title]')).toBeVisible();
  return visited;
}
// Chooses the rule and applies what is proposed.
async function punish(page, rule, ...changes) {
  await pick(page).selectOption(String(rule));
  for (const [label, value] of changes) await choose(page, label, value);
  await act(page, 'Застосувати').click();
  await yes(page).click();
  await expect(feedback(page)).toHaveText('Рішення записано');
}

// --- who sees the panel --------------------------------------------------------------------------

test('without a role there is no shield and the address is an unknown one', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster');
  const { page } = await visit(open, aster, '/#/me/moderation');
  await expect(page.locator('.me-identity h1')).toHaveText('Aster');
  await expectSection(page, 'overview');
  await expect(shield(page)).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator('.me-view')).not.toContainText('Модерація');
  await page.goto('/#/me/moderation/case/0123456789');
  await expectSection(page, 'overview');
  expect((await apiGet(page, '/api/staff/cases')).status).toBe(404);
});

test('the shield counts the open cases; the moderator sees «Скарги» and «Журнал»', async ({ app, seed, open }) => {
  const { admin, mod } = await team(app, seed);
  const target = await person(app, seed, 'Birch');
  await report(open, await person(app, seed, SECRETS[0]), target, 1, 'Погане ім’я');
  const { page } = await visit(open, mod, '/#/me/friends');
  await expect(accountButton(page)).toHaveAccessibleName(/, справ модерації: 1$/);
  await openAccountMenu(page);
  await expect(shield(page)).toHaveAccessibleName('Модерація, чекають рішення: 1');
  await page.keyboard.press('Escape');
  await expect(accountButton(page)).toBeFocused();
  await openModeration(page);
  await expect(panel(page).getByRole('tab')).toHaveText(['Скарги1', 'Журнал']);
  await expect(panel(page).locator('.tag').first()).toHaveText('Модератор');
  await expect(shield(page)).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('[data-mod-decided]')).toHaveCount(0);
  const row = panel(page).locator('.friends-person');
  await expect(row).toContainText('Birch');
  await expect(row).toContainText('Непристойне ім’я чи опис');
  await expect(row).toContainText('1 людина');
  await expect(page.locator('[data-mod-oldest]')).toHaveText(''); // all of this minute
  await page.route('**/api/staff/cases?*', async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    for (const item of json.items) item.opened_at -= 3 * 3600;
    await route.fulfill({ response, json });
  });
  await page.reload();
  await expect(page.locator('[data-mod-oldest]')).toContainText('Найстаршій');
  await page.unroute('**/api/staff/cases?*');
  const second = await visit(open, admin, '/#/me/moderation');
  await expect(second.page.locator('[data-mod-decided]')).toContainText('Вирішених справ немає');
});

test('Google is asked first, and what was typed survives the way back', async ({ app, seed, open }) => {
  const { mod } = await team(app, seed);
  const target = await person(app, seed, 'Birch');
  await report(open, await person(app, seed, SECRETS[0]), target, 1, 'Текст скарги, якого немає в сховищі');
  const { page } = await openCase(open, mod, app, target);
  await pick(page).selectOption('1');
  await choose(page, 'Що порушує правило', 'Ім’я');
  await decision(page).getByLabel('Нотатка').fill('моя нотатка');
  confirm(app, mod, at() - 3600); // the confirmation of this session is old by now
  await act(page, 'Застосувати').click();
  await yes(page).click();
  const gate = page.locator('[data-mod-gate]');
  await expect(gate).toContainText('Підтвердьте вхід через Google');
  const stored = await page.evaluate(() => JSON.stringify(sessionStorage));
  expect(stored).toContain('моя нотатка');
  expect(stored).not.toContain('Текст скарги');
  expect(stored).not.toContain(SECRETS[0]);
  expect(sanctions(app, target)).toEqual([]);
  app.state.googleClaims = { sub: mod.sub };
  await gate.getByRole('button', { name: 'Підтвердити через Google' }).click();
  await expect(decision(page)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`moderation/case/${caseOf(app, target)}$`));
  await expect(pick(page)).toHaveValue('1');
  await expect(decision(page).getByLabel('Нотатка')).toHaveValue('моя нотатка');
  await expect(radios(page, 'Прибрати ім’я').getByRole('radio', { name: 'Раз' })).toBeChecked();
  await expect(radios(page, 'Попередження').getByRole('radio', { name: 'Так' })).toBeChecked();
  expect(await page.evaluate(() => sessionStorage.getItem('tankpulse-mod-draft'))).toBeNull();
  // Nothing was sent by the return itself.
  expect(sanctions(app, target)).toEqual([]);
  await act(page, 'Застосувати').click();
  await yes(page).click();
  await expect(feedback(page)).toHaveText('Рішення записано');
  expect(sanctions(app, target).map((s) => s.kind)).toEqual(['name', 'warning']);
});

test('what the team typed leaves the tab with the sign-out, the role or the account', async ({ app, seed, open }) => {
  const { admin, mod } = await team(app, seed);
  const target = await person(app, seed, 'Birch');
  await report(open, await person(app, seed, SECRETS[0]), target, 1);
  const draft = (page) => page.evaluate(() => sessionStorage.getItem('tankpulse-mod-draft'));
  // A decision that waits for Google: the note is in the tab.
  const waiting = async (who) => {
    const { page } = await openCase(open, who, app, target);
    await decision(page).getByLabel('Нотатка').fill('лише для команди');
    confirm(app, who, at() - 3600);
    await act(page, 'Відхилити скарги').click();
    await yes(page).click();
    await expect(page.locator('[data-mod-gate]')).toBeVisible();
    expect(await draft(page)).toContain('лише для команди');
    return page;
  };

  // It stays while the same person with the role reads other pages.
  let page = await waiting(mod);
  await page.goto('/#/me/security');
  await expect(page.getByRole('button', { name: 'Вийти', exact: true })).toBeVisible();
  expect(await draft(page)).toContain('лише для команди');
  await page.getByRole('button', { name: 'Вийти', exact: true }).click();
  await expect(page).toHaveURL(/#\/auth\/login/);
  expect(await draft(page)).toBeNull();

  page = await waiting(admin);
  await page.evaluate(() => sessionStorage.setItem('tankpulse-mod-draft', JSON.stringify({ user: 'somebody-else', note: 'чуже' })));
  await page.goto('/#/me/security');
  await expect(page.getByRole('button', { name: 'Вийти', exact: true })).toBeVisible();
  expect(await draft(page)).toBeNull();

  // Also when the next one has a role and opens the panel itself.
  await page.evaluate(() => sessionStorage.setItem('tankpulse-mod-draft', JSON.stringify({ user: 'somebody-else', code: 'people', note: 'чуже' })));
  await page.goto('/#/me/moderation/people');
  await expect(panel(page).locator('#mod-find')).toBeVisible();
  expect(await draft(page)).toBeNull();

  const other = appoint(app, await person(app, seed, 'Друга Модераторка'), admin);
  page = await waiting(other);
  app.db.prepare('UPDATE staff SET revoked_by = ?, revoked_at = ? WHERE user_id = ?').run(admin.userId, at(), other.userId);
  await page.goto('/#/me/friends');
  await expect.poll(() => draft(page)).toBeNull();
});

test('a session without any confirmation shows the gate at once', async ({ app, seed, open }) => {
  const { mod } = await team(app, seed, { confirmed: false });
  const { page } = await visit(open, mod, '/#/me/moderation');
  await expect(page.locator('[data-mod-gate]')).toBeVisible();
  await expect(panel(page).locator('[data-mod-open]')).toHaveCount(0);
  app.state.googleClaims = { sub: 'somebody-else' };
  await page.getByRole('button', { name: 'Підтвердити через Google' }).click();
  await expect(page.locator('[data-mod-gate]')).toBeVisible();
  await expect(page.locator('#toasts')).toContainText('Підтвердьте особу');
});

// --- measures and what they do to the person --------------------------------------------------------

test('rule 1: the warning and the name, the card of the person, «Зрозуміло»', async ({ app, seed, open }) => {
  const { mod } = await team(app, seed);
  const target = await person(app, seed, 'BadName');
  await report(open, await person(app, seed, SECRETS[0]), target, 1, 'погано');
  const them = await visit(open, target, '/#/me/friends');
  const { page, answers, posts } = await openCase(open, mod, app, target);
  await expect(radios(page, 'Прибрати ім’я')).toHaveCount(0); // nothing is chosen beforehand
  await expect(act(page, 'Застосувати')).toHaveCount(0);
  await pick(page).selectOption('1');
  await expect(decision(page)).toContainText('Це буде: уперше. За таблицею: прибрати й попередити');
  await act(page, 'Застосувати').click();
  await expect(problem(page)).toContainText('Виберіть, що прибрати');
  await choose(page, 'Що порушує правило', 'Ім’я');
  await expect(radios(page, 'Прибрати ім’я').getByRole('radio', { name: 'Раз' })).toBeChecked();
  // A moderator is offered what the table says and milder, never stricter.
  await expect(radios(page, 'Заблокувати')).toHaveCount(0);
  await expect(radios(page, 'Прибрати ім’я').locator('label')).toHaveText(['Ні', 'Раз']);
  await act(page, 'Застосувати').click();
  const confirmation = page.locator('[data-mod-confirm]');
  await expect(confirmation).toContainText('Ім’я буде прибрано.');
  await expect(confirmation).toContainText('Людина отримає попередження.');
  await expect(confirmation).toContainText('Людина зможе оскаржити один раз.');
  await expect(confirmation).toContainText('Рішення у справі модератор не може забрати назад.');
  await expect(yes(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(confirmation).toHaveCount(0);
  await expect(act(page, 'Застосувати')).toBeFocused();
  await act(page, 'Застосувати').click();
  await yes(page).dblclick(); // sends once
  await expect(feedback(page)).toHaveText('Рішення записано');
  await expect(panel(page)).toContainText('Скарг немає');
  expect(posts).toHaveLength(1);
  expect(posts[0].body).toEqual({ version: expect.any(Number), outcome: 'actioned', rule: 1, measures: [{ kind: 'warning', days: 0 }, { kind: 'name', days: 0 }] });
  await openAccountMenu(page);
  await expect(shield(page)).toHaveAccessibleName('Модерація');
  await page.keyboard.press('Escape');

  await them.page.goto('/#/me/notifications');
  await expect(bell(them.page)).toHaveAccessibleName('Сповіщення, нових: 2');
  const card = them.page.locator('.mod-mine');
  await expect(card.getByRole('heading')).toHaveText('Від модерації');
  await expect(card).toContainText('Ім’я прибрано');
  await expect(card).toContainText('Попередження');
  await expect(card).toContainText('Уперше');
  await expect(card.getByRole('link', { name: 'Правило 1. Непристойне ім’я чи опис' }).first()).toHaveAttribute('href', '#/rules/1');
  await expect(card).not.toContainText('погано');
  await expect(accountName(them.page)).toHaveText('Профіль без імені');
  await card.getByRole('button', { name: 'Зрозуміло' }).first().click();
  await expect(bell(them.page)).toHaveAccessibleName('Сповіщення, нових: 1');
  await card.getByRole('button', { name: 'Зрозуміло' }).click();
  await expect(bell(them.page)).toHaveAccessibleName('Сповіщення');
  await expect(card.locator('.tag')).toHaveCount(0);
  for (const text of [...answers, ...them.answers, await page.content(), await them.page.content()]) expect(text).not.toContain(SECRETS[0]);
});

test('an administrator: any term, the difference is said, and the name and description stay locked', async ({ app, seed, open }) => {
  const { admin } = await team(app, seed);
  const target = await person(app, seed, 'BadName', { bio: 'Поганий опис' });
  await report(open, await person(app, seed, SECRETS[0]), target, 1);
  const { page } = await openCase(open, admin, app, target);
  await pick(page).selectOption('1');
  await expect(decision(page)).not.toContainText('відрізняється від таблиці');
  // What to take away is not chosen yet: another measure past the table is still said.
  await choose(page, 'Заблокувати', '90 днів');
  await expect(decision(page)).toContainText('Обране відрізняється від таблиці правил');
  await choose(page, 'Заблокувати', 'Ні');
  await choose(page, 'Що порушує правило', 'Обидва');
  await expect(decision(page)).not.toContainText('відрізняється від таблиці');
  await choose(page, 'Прибрати ім’я', '30 днів');
  await choose(page, 'Прибрати опис', 'Назавжди');
  await expect(decision(page)).toContainText('Обране відрізняється від таблиці правил');
  await act(page, 'Застосувати').click();
  await expect(page.locator('[data-mod-confirm]')).toContainText('Оскаржити рішення адміністратора не можна.');
  await expect(page.locator('[data-mod-confirm]')).toContainText('задати нове не можна на 30 днів');
  await yes(page).click();
  await expect(feedback(page)).toHaveText('Рішення записано');

  const them = await visit(open, target, '/#/me/notifications');
  await expect(them.page.locator('.mod-mine')).toContainText('Рішення адміністратора остаточне, оскаржити його не можна');
  await expect(them.page.locator('.mod-mine').getByRole('button', { name: 'Оскаржити' })).toHaveCount(0);
  await them.page.goto('/#/me/settings');
  const form = them.page.locator('[data-profile]');
  await form.getByLabel(/^Ім’я в профілі/).fill('Нове ім’я');
  await form.getByLabel(/^Короткий опис/).fill('Новий опис');
  await form.locator('input[name=avatar][value="3"]').check();
  await form.getByRole('button', { name: 'Зберегти профіль' }).click();
  const status = form.getByRole('status');
  await expect(status).toContainText('Не збережено: ім’я і опис не можна змінити до ');
  await expect(status).toContainText('Решту змін збережено.');
  await expect(status.getByRole('link', { name: 'правила' })).toHaveAttribute('href', '#/rules');
  await expect(form.getByLabel(/^Ім’я в профілі/)).toHaveValue('');
  expect(app.db.prepare('SELECT avatar_kind, display_name FROM user_profiles WHERE user_id = ?').get(target.userId))
    .toEqual({ avatar_kind: 'builtin', display_name: null });
});

test('requests restricted: the friend request, the invitation link and the letter say until when', async ({ app, seed, open }) => {
  // Letters of invitation are on, to see what the form says.
  Object.assign(app.env, { INVITE_MAIL: 'enabled', INVITE_KEYS: 'k'.repeat(32), EMAIL_DELIVERY: 'all' });
  const { admin } = await team(app, seed);
  const target = await person(app, seed, 'Spammer');
  const other = await person(app, seed, 'Birch');
  setLevels(app, other, 'friends');
  const owner = await open(other);
  expect((await apiSend(owner.page, 'PATCH', '/api/me/social/settings', { discoverability: 'search' })).status).toBe(200);
  const them = await visit(open, target, '/#/me/friends');
  const view = them.page.locator('.me-view');
  await openFriendsTab(them.page, 'find');
  await view.getByLabel('Повне ім’я профілю').fill('Birch');
  await view.getByRole('button', { name: 'Шукати за іменем' }).click();
  await view.getByRole('button', { name: 'Створити посилання' }).click();
  await expect(view.locator('[data-invite-email]')).toBeVisible();
  await report(open, await person(app, seed, SECRETS[0]), target, 3);
  const { page } = await openCase(open, admin, app, target);
  await expect(decision(page)).toContainText('За 30 днів за правилом 3 поскаржились: 1 людина');
  await expect(decision(page)).toContainText('поки лише попередження');
  await pick(page).selectOption('3');
  await choose(page, 'Попередження', 'Ні');
  await choose(page, 'Обмежити запити', '7 днів');
  await act(page, 'Застосувати').click();
  await yes(page).click();
  await expect(feedback(page)).toHaveText('Рішення записано');

  await view.getByRole('button', { name: /^Надіслати запит — Birch/ }).click();
  const refused = view.locator('[data-friends-alert]');
  await expect(refused).toContainText('Нові запити в друзі й запрошення вам недоступні до ');
  await expect(refused.getByRole('link', { name: 'Правила' })).toHaveAttribute('href', '#/rules');
  expect(count(app, 'SELECT count(*) n FROM friendships')).toBe(0);
  await view.locator('[data-invite-email]').fill('friend@example.test');
  const answered = them.page.waitForResponse('**/api/me/invites/mail');
  await view.locator('[data-invite-send]').click();
  expect(await (await answered).json()).toMatchObject({ error: 'social_restricted' });
  await expect(refused).toContainText('Нові запити в друзі й запрошення вам недоступні до ');
  expect(count(app, 'SELECT count(*) n FROM friendships')).toBe(0);
  // The sanction took the link away, and a new one is refused as well.
  await them.page.reload();
  await openFriendsTab(them.page, 'find');
  const made = them.page.waitForResponse((r) => r.url().endsWith('/api/me/invites/link') && r.request().method() === 'POST');
  await view.getByRole('button', { name: 'Створити посилання' }).click();
  expect(await (await made).json()).toMatchObject({ error: 'social_restricted' });
  await expect(refused).toContainText('Нові запити в друзі й запрошення вам недоступні до ');
  delete app.server.env.EMAIL_DELIVERY;
});

test('a suspension ends the session of the person at once', async ({ app, seed, open }) => {
  const { admin } = await team(app, seed);
  const target = await person(app, seed, 'Threat');
  await report(open, await person(app, seed, SECRETS[0]), target, 4, 'погрози');
  const them = await visit(open, target, '/#/me/friends');
  await expect(them.page.locator('.friends-panel')).toBeVisible();
  const { page } = await openCase(open, admin, app, target);
  await pick(page).selectOption('4');
  await expect(radios(page, 'Заблокувати').getByRole('radio', { name: '30 днів' })).toBeChecked();
  await act(page, 'Застосувати').click();
  await expect(page.locator('[data-mod-confirm]')).toContainText('Профіль буде заблоковано на 30 днів');
  await yes(page).click();
  await expect(feedback(page)).toHaveText('Рішення записано');
  expect(sanctions(app, target)).toMatchObject([{ kind: 'suspension', rule: 4, by_role: 'admin' }]);
  await them.page.reload();
  // Opened anew it is the page of a guest: what the tab gives and the way in, nothing of the person.
  await expectSignedOut(them.page);
  await expect(them.page.locator('.friends-panel')).toHaveCount(0);
  await expect(them.page.locator('body')).not.toContainText('Threat');
  await expect(bell(them.page)).toHaveCount(0);
});

// --- the limits of a moderator and passing on ------------------------------------------------------

test('where the table wants more than 7 days the moderator blocks for 7 and hands over', async ({ app, seed, open }) => {
  const { admin, mod } = await team(app, seed);
  const target = await person(app, seed, 'Threat');
  await report(open, await person(app, seed, SECRETS[0]), target, 4, 'погрози');
  const { page, posts } = await openCase(open, mod, app, target);
  await pick(page).selectOption('4');
  await expect(decision(page)).toContainText('Таблиця вимагає більше, ніж може модератор');
  await expect(radios(page, 'Заблокувати')).toHaveCount(0);
  await expect(act(page, 'Заблокувати на 7 днів і передати адміністратору')).toHaveClass(/gold/);
  await expect(decision(page).locator('.btn.gold')).toHaveCount(1);
  await act(page, 'Заблокувати на 7 днів і передати адміністратору').click();
  await expect(page.locator('[data-mod-confirm]')).toContainText('одразу буде заблоковано на 7 днів');
  await expect(page.locator('[data-mod-confirm]')).toContainText('модератор не може забрати назад');
  await yes(page).click();
  await expect(feedback(page)).toHaveText('Справу передано адміністратору');
  expect(posts.at(-1).body).toEqual({ version: expect.any(Number), rule: 4, days: 7 });
  expect(sanctions(app, target)).toMatchObject([{ kind: 'suspension', by_role: 'moderator' }]);
  expect(opened(app, target)).toMatchObject({ level: 'admin', decided_at: null });
  await expect(panel(page)).toContainText('Скарг немає');

  // The administrator sees the interim suspension and lifts it by dismissing.
  const top = await openCase(open, admin, app, target);
  await expect(decision(top.page)).toContainText('Тимчасове блокування до ');
  await expect(decision(top.page)).toContainText('передав: Модератор Марко');
  await expect(act(top.page, 'Передати адміністратору')).toHaveCount(0);
  // Both marks of the head go under the name and leave it its width on a narrow phone.
  await top.page.setViewportSize({ width: 320, height: 760 });
  expect((await top.page.locator('[data-mod-title]').boundingBox()).width).toBeGreaterThan(120);
  expect(await fits(top.page)).toBe(true);
  await act(top.page, 'Відхилити скарги').click();
  await expect(top.page.locator('[data-mod-confirm]')).toContainText('Тимчасове блокування буде знято.');
  await yes(top.page).click();
  await expect(feedback(top.page)).toHaveText('Рішення записано');
  expect(sanctions(app, target)[0].outcome).toBe('lifted');
});

test('passing on without a suspension, and a second time the moderator is asked again', async ({ app, seed, open }) => {
  const { mod } = await team(app, seed);
  const target = await person(app, seed, 'Imposter');
  await report(open, await person(app, seed, SECRETS[0]), target, 2);
  const { page, posts } = await openCase(open, mod, app, target);
  await decision(page).getByLabel('Нотатка').fill('  Перевірте, будь ласка  ');
  await act(page, 'Передати адміністратору').click();
  await yes(page).click();
  await expect(feedback(page)).toHaveText('Справу передано адміністратору');
  expect(posts.at(-1).body).toEqual({ version: expect.any(Number), note: 'Перевірте, будь ласка' });
  expect(sanctions(app, target)).toEqual([]);
});

test('the administrator dismisses with a mark, sees the decided case and takes the mark back', async ({ app, seed, open }) => {
  const { admin, mod } = await team(app, seed);
  const target = await person(app, seed, 'Birch');
  await report(open, await person(app, seed, SECRETS[0]), target, 1, 'вигадка');
  await report(open, await person(app, seed, SECRETS[1]), target, 1);
  const first = await openCase(open, mod, app, target);
  const mark = first.page.getByRole('button', { name: 'Неправда — Скаржник 1' });
  await mark.click();
  await expect(mark).toHaveAttribute('aria-pressed', 'true');
  await act(first.page, 'Відхилити скарги').click();
  await expect(first.page.locator('[data-mod-confirm]')).toContainText('Позначено неправдивими: Скаржник 1.');
  await yes(first.page).click();
  await expect(feedback(first.page)).toHaveText('Рішення записано');
  expect(first.posts.at(-1).body).toEqual({ version: expect.any(Number), outcome: 'dismissed', false_reports: [1] });

  const { page } = await visit(open, admin, '/#/me/moderation');
  const decided = page.locator('[data-mod-decided]');
  await expect(decided).toContainText('Відхилено');
  await expect(decided).toContainText('Модератор Марко');
  await decided.getByRole('link', { name: /Birch/ }).click();
  await expect(panel(page)).toContainText('Скарги відхилено');
  await expect(panel(page).locator('form')).toHaveCount(0);
  // Nothing is taken back without a yes; «Назад» and Escape leave the mark and return to the button.
  const clear = page.getByRole('button', { name: 'Зняти позначку' });
  const question = panel(page).locator('[data-mod-confirm]');
  await clear.click();
  await expect(question).toContainText('Позначку «Неправда» буде знято, повернути її не можна.');
  await expect(yes(page)).toHaveCount(0);
  await expect(question.getByRole('button', { name: 'Підтвердити' })).toBeFocused();
  await question.getByRole('button', { name: 'Назад' }).click();
  await expect(clear).toBeFocused();
  await clear.click();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(clear).toBeFocused();
  expect(count(app, 'SELECT count(*) n FROM reports WHERE false_at IS NOT NULL')).toBe(1);
  // The server has done it but the case cannot be read again: a new try asks nothing.
  const staffCase = '**/api/staff/cases/**';
  await page.route(staffCase, (route) => route.fulfill(route.request().method() === 'GET'
    ? { status: 500, json: { error: 'internal' } } : { json: { ok: true } }));
  await clear.click();
  await question.getByRole('button', { name: 'Підтвердити' }).click();
  await expect(panel(page)).toContainText('Не вдалося завантажити справу');
  await page.unroute(staffCase);
  await page.getByRole('button', { name: 'Спробувати ще раз' }).click();
  await expect(clear).toBeVisible();
  await expect(question).toHaveCount(0);
  await clear.click();
  await question.getByRole('button', { name: 'Підтвердити' }).click();
  await expect(feedback(page)).toHaveText('Позначку знято');
  await expect(panel(page).locator('[data-friends-row="1"]')).toBeFocused();
  expect(count(app, 'SELECT count(*) n FROM reports WHERE false_at IS NOT NULL')).toBe(0);
});

// --- things that happen meanwhile ----------------------------------------------------------------

test('a report that arrives meanwhile: the case is read again and the input stays', async ({ app, seed, open }) => {
  const { mod } = await team(app, seed);
  const target = await person(app, seed, 'Birch');
  await report(open, await person(app, seed, SECRETS[0]), target, 1);
  const { page } = await openCase(open, mod, app, target);
  await pick(page).selectOption('1');
  await choose(page, 'Що порушує правило', 'Ім’я');
  await decision(page).getByLabel('Нотатка').fill('лишається');
  await report(open, await person(app, seed, SECRETS[1]), target, 1, 'друга скарга');
  await act(page, 'Застосувати').click();
  await yes(page).click();
  await expect(problem(page)).toContainText('Справа змінилася');
  await expect(panel(page)).toContainText('друга скарга');
  await expect(pick(page)).toHaveValue('1');
  await expect(decision(page).getByLabel('Нотатка')).toHaveValue('лишається');
  expect(sanctions(app, target)).toEqual([]);
  await act(page, 'Застосувати').click();
  await yes(page).click();
  await expect(feedback(page)).toHaveText('Рішення записано');
});

test('two moderators: the second learns that somebody else decided', async ({ app, seed, open }) => {
  const { admin, mod } = await team(app, seed);
  const other = appoint(app, await person(app, seed, 'Друга Модераторка'), admin);
  const target = await person(app, seed, 'Birch');
  await report(open, await person(app, seed, SECRETS[0]), target, 1);
  const first = await openCase(open, mod, app, target);
  const second = await openCase(open, other, app, target);
  await act(first.page, 'Відхилити скарги').click();
  await yes(first.page).click();
  await expect(feedback(first.page)).toHaveText('Рішення записано');
  await act(second.page, 'Відхилити скарги').click();
  await yes(second.page).click();
  await expect(feedback(second.page)).toHaveText('Справу вже вирішив інший');
  await expect(second.page).toHaveURL(/#\/me\/moderation$/);
});

test('a role taken away while the panel is open', async ({ app, seed, open }) => {
  const { admin, mod } = await team(app, seed);
  const target = await person(app, seed, 'Birch');
  await report(open, await person(app, seed, SECRETS[0]), target, 1);
  const { page } = await openCase(open, mod, app, target);
  app.db.prepare('UPDATE staff SET revoked_by = ?, revoked_at = ? WHERE user_id = ?').run(admin.userId, at(), mod.userId);
  await act(page, 'Відхилити скарги').click();
  await yes(page).click();
  await expectSection(page, 'overview');
  await expect(panel(page)).toHaveCount(0);
  await expect(shield(page)).toHaveCount(0);
  expect(opened(app, target).decided_at).toBeNull();
});

test('a lost role in the queue, and the daily limit and failures', async ({ app, seed, open }) => {
  const { mod } = await team(app, seed);
  const target = await person(app, seed, 'Birch');
  await report(open, await person(app, seed, SECRETS[0]), target, 1);
  const { page } = await openCase(open, mod, app, target);
  for (const [status, error, text] of [[429, 'staff_daily_limit', 'Добову межу рішень вичерпано'], [409, 'over_scale', 'Таблиця не дозволяє'],
    [409, 'sanction_step', 'Минулі покарання людини змінились'], [503, 'unavailable', 'Не вдалося підтвердити, чи рішення записано']]) {
    await page.route('**/api/staff/cases/*/decision', (route) => route.fulfill({ status, json: { error } }), { times: 1 });
    await act(page, 'Відхилити скарги').click();
    await yes(page).click();
    await expect(problem(page)).toContainText(text);
    await expect(act(page, 'Відхилити скарги')).toBeEnabled();
  }
  await page.route('**/api/staff/cases/*/decision', (route) => route.fulfill({ status: 404, json: { error: 'not_found' } }), { times: 1 });
  await act(page, 'Відхилити скарги').click();
  await yes(page).click();
  await expect(panel(page)).toContainText('Справа недоступна');
  await page.route('**/api/staff/cases?*', (route) => route.fulfill({ status: 503, json: {} }), { times: 1 });
  await panel(page).getByRole('link', { name: 'До скарг' }).click();
  await expect(panel(page)).toContainText('Не вдалося завантажити скарги');
  await panel(page).getByRole('button', { name: 'Спробувати ще раз' }).click();
  await expect(panel(page).locator('.friends-person')).toContainText('Birch');
});

// --- the person's side: appeals -----------------------------------------------------------------------

test('one appeal of a decision of a moderator, then its answer; reports switched off', async ({ app, seed, open }) => {
  const { admin, mod } = await team(app, seed);
  const target = await person(app, seed, 'BadName');
  await report(open, await person(app, seed, SECRETS[0]), target, 1);
  const first = await openCase(open, mod, app, target);
  await pick(first.page).selectOption('1');
  await choose(first.page, 'Що порушує правило', 'Ім’я');
  await choose(first.page, 'Прибрати ім’я', 'Ні');
  await act(first.page, 'Застосувати').click();
  await yes(first.page).click();
  await expect(feedback(first.page)).toHaveText('Рішення записано');

  const them = await visit(open, target, '/#/me/notifications');
  const card = them.page.locator('.mod-mine');
  await card.getByRole('button', { name: 'Оскаржити' }).click();
  const text = card.getByRole('textbox');
  await expect(text).toBeFocused();
  await expect(text).toHaveAttribute('maxlength', '1000');
  await card.getByRole('button', { name: 'Скасувати' }).click();
  await card.getByRole('button', { name: 'Оскаржити' }).click();
  await card.getByRole('textbox').fill(HOSTILE);
  // A lost answer keeps the words.
  await them.page.route('**/api/me/moderation/*/appeal', (route) => route.abort('connectionfailed'), { times: 1 });
  await card.getByRole('button', { name: 'Надіслати оскарження' }).click();
  await expect(them.page.locator('[data-friends-alert]')).toContainText('Не вдалося підтвердити, чи оскарження надіслано');
  await expect(card.getByRole('textbox')).toHaveValue(HOSTILE);
  await card.getByRole('button', { name: 'Надіслати оскарження' }).click();
  await expect(card).toContainText('чекає відповіді адміністратора');
  await expect(card.getByRole('button', { name: 'Оскаржити' })).toHaveCount(0);
  expect(app.db.prepare('SELECT text FROM appeals').get().text).toBe(HOSTILE);

  app.db.prepare("UPDATE appeals SET decided_at = ?, decided_by = ?, outcome = 'kept'").run(at(), admin.userId);
  await them.page.reload();
  await expect(card).toContainText('покарання лишено');

  for (let i = 0; i < 3; i++) {
    const who = await person(app, seed, 'Ціль' + i);
    await report(open, target, who, 1);
    await decide(open, admin, app, who, { outcome: 'dismissed', false_reports: [1] });
  }
  await them.page.reload();
  await expect(card).toContainText('Скарги вам вимкнено до ');
});

// --- hostile strings, names and layout ---------------------------------------------------------------

test('hostile strings stay words and no reporter is named anywhere', async ({ app, seed, open }) => {
  const { admin, mod } = await team(app, seed);
  const target = await person(app, seed, HOSTILE_NAME, { bio: HOSTILE_NAME });
  const reporters = [];
  for (const name of SECRETS.slice(0, 2)) reporters.push(await person(app, seed, name));
  befriend(app, reporters[0], target);
  setLevels(app, target, 'friends');
  await report(open, reporters[0], target, 1, `${HOSTILE}\nдругий рядок`);
  await report(open, reporters[1], target, 0, HOSTILE);
  app.db.prepare('UPDATE moderation_cases SET note = ?, version = version + 1').run(HOSTILE);
  app.db.prepare('UPDATE user_profiles SET display_name = ? WHERE user_id = ?').run(HOSTILE_NAME.slice(0, 20), mod.userId);
  const { page, answers } = await openCase(open, admin, app, target);
  const quote = page.locator('.md-quote').first();
  await expect(quote).toHaveText(`${HOSTILE}\nдругий рядок`, { useInnerText: true });
  await expect(panel(page)).toContainText('у друзях');
  await expect(panel(page)).toContainText('Інше');
  await expect(panel(page)).toContainText('Що бачив скаржник');
  await expect(panel(page).locator('img, i')).toHaveCount(0);
  expect(await page.evaluate(() => window.pwned)).toBeUndefined();
  await page.goto('/#/me/moderation');
  await expect(panel(page).locator('.friends-person').first()).toContainText(HOSTILE_NAME);
  await expect(panel(page).locator('img')).toHaveCount(0);
  for (const text of [...answers, await page.content()]) for (const name of SECRETS) expect(text).not.toContain(name);
  for (const user of reporters) for (const text of answers) expect(text).not.toContain(user.publicId);
});

test('keyboard: from the queue to a recorded decision', async ({ app, seed, open }) => {
  const { mod } = await team(app, seed);
  const target = await person(app, seed, 'Birch');
  await report(open, await person(app, seed, SECRETS[0]), target, 4);
  const { page, posts } = await visit(open, mod, '/#/me/moderation');
  const link = panel(page).locator('a.me-who');
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-mod-title]')).toBeFocused();
  await pick(page).focus();
  await page.keyboard.press('4');
  await expect(pick(page)).toHaveValue('4');
  await expect(pick(page)).toBeFocused();
  await holdEnter(page, act(page, 'Відхилити скарги'));
  await expect(yes(page)).toBeFocused();
  expect(posts).toHaveLength(0);
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter'); // «Назад»
  await expect(act(page, 'Відхилити скарги')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(feedback(page)).toHaveText('Рішення записано');
  expect(posts).toHaveLength(1);
});

test('reduced motion: nothing moves in the panel', async ({ app, seed, open }) => {
  const { mod } = await team(app, seed);
  const target = await person(app, seed, 'Birch');
  await report(open, await person(app, seed, SECRETS[0]), target, 1);
  const { page } = await open(mod);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await recordMotion(page);
  await page.goto('/#/me/moderation');
  await panel(page).locator('a.me-who').click();
  await pick(page).selectOption('1');
  await act(page, 'Відхилити скарги').click();
  expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect.getTiming().duration > 1).length)).toBe(0);
});

for (const width of [1440, 390, 320]) {
  test(`${width} px: no sideways scroll, also with wider letters, and targets to touch`, async ({ app, seed, open }) => {
    const { admin, mod } = await team(app, seed);
    const target = await person(app, seed, 'Олександра-Вікторія Старокостян', { bio: 'Дуже довгий опис '.repeat(8) });
    await report(open, await person(app, seed, SECRETS[0]), target, 1, 'Безпробільнийтекст'.repeat(12));
    await report(open, await person(app, seed, SECRETS[1]), target, 3);
    for (const user of [mod, admin, target]) {
      const { page } = await open(user);
      await page.setViewportSize({ width, height: 900 });
      if (user === target) {
        await decide(open, mod, app, target, { outcome: 'actioned', rule: 1, measures: [{ kind: 'warning', days: 0 }] });
        await page.goto('/#/me/notifications');
        await page.locator('.mod-mine').getByRole('button', { name: 'Оскаржити' }).click();
      } else {
        await page.goto('/#/me/moderation');
        await expect(panel(page).locator('.friends-person').first()).toBeVisible();
        expect(await fits(page)).toBe(true);
        await panel(page).locator('a.me-who').first().click();
        await pick(page).selectOption('1');
        await choose(page, 'Що порушує правило', 'Обидва');
      }
      const small = async () => page.locator('.me-content').evaluate((root) => [...root.querySelectorAll('button, a.btn, a.me-who, a.link-b, select, textarea, .me-seg label')]
        .filter((el) => el.offsetParent && el.getBoundingClientRect().height < 43.5).map((el) => el.outerHTML.slice(0, 80)));
      if (width < 760) expect(await small()).toEqual([]);
      expect(await fits(page)).toBe(true);
      await widerText(page, { measure: '.me-content h2', spacing: '.2em' });
      expect(await fits(page)).toBe(true);
    }
  });
}

// --- the sections of 11.4: appeals, people, log, team ------------------------------------------------

const tab = (page, name) => panel(page).getByRole('tab', { name: new RegExp(`^${name}`) });
const rows = (page) => panel(page).locator('[data-mod-list] .friends-person');
const cardOf = (page, who) => panel(page).locator(`[data-person="${who.publicId}"]`);
async function find(page, q) {
  await panel(page).getByLabel('Точне ім’я, код друга або id профілю').fill(q);
  await panel(page).getByRole('button', { name: 'Шукати' }).click();
}
// A moderator's decision with a warning and the person's appeal of it.
async function appealed(open, app, seed, mod, name, text = 'Це помилка') {
  const target = await person(app, seed, name);
  await report(open, await person(app, seed, SECRETS[serial % SECRETS.length] + serial), target, 1);
  await decide(open, mod, app, target, { outcome: 'actioned', rule: 1, measures: [{ kind: 'warning', days: 0 }] });
  const { page, context } = await open(target);
  const { code } = app.db.prepare('SELECT code FROM sanctions WHERE user_id = ?').get(target.userId);
  expect((await apiSend(page, 'POST', `/api/me/moderation/${code}/appeal`, { text })).status).toBe(200);
  await context.close();
  return { ...target, code };
}
async function punishDirect(open, admin, target, rule, measures) {
  const { page, context } = await open(admin);
  const found = await apiSend(page, 'POST', '/api/staff/people/search', { q: target.publicId });
  const seen = found.body.items[0].sanctions[0]?.code ?? null;
  expect((await apiSend(page, 'POST', `/api/staff/people/${target.publicId}/sanctions`, { rule, measures, seen })).status).toBe(200);
  await context.close();
}
async function request(open, who, method, path, body) {
  const { page, context } = await open(who);
  expect((await apiSend(page, method, path, body)).status).toBe(200);
  await context.close();
}

test('appeals: the oldest first, the counter, a question in plain words, and a second answer', async ({ app, seed, open }) => {
  const { admin, mod } = await team(app, seed);
  await appealed(open, app, seed, mod, 'First', HOSTILE);
  await new Promise((resolve) => setTimeout(resolve, 1100)); // the time of an appeal is fixed, in seconds
  const second = await appealed(open, app, seed, mod, 'Second');
  const { page, answers, posts } = await visit(open, admin, '/#/me/moderation');
  await expect(tab(page, 'Оскарження')).toHaveText('Оскарження2');
  await tab(page, 'Оскарження').click();
  await expect(tab(page, 'Оскарження')).toBeFocused();
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).locator('b')).toHaveText(['First', 'Second']);
  await expect(panel(page).locator('img')).toHaveCount(0);
  const row = panel(page).locator(`[data-code="${second.code}"]`);
  await expect(row).toContainText('Правило 1');
  await expect(row).toContainText('рішення: Модератор Марко');
  await expect(row.getByRole('button', { name: 'Скасувати' })).toHaveCount(0);
  await row.getByRole('button', { name: 'Залишити покарання' }).click();
  await expect(row.locator('[data-mod-confirm]')).toContainText('вдруге оскаржити не можна');
  await expect(row.getByRole('button', { name: 'Підтвердити' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(row.getByRole('button', { name: 'Залишити покарання' })).toBeFocused();
  expect(posts).toEqual([]);
  // Somebody else answers while the question is shown.
  await row.getByRole('button', { name: 'Залишити покарання' }).click();
  app.db.prepare("UPDATE appeals SET decided_at = ?, decided_by = ?, outcome = 'kept' WHERE sanction_id = (SELECT id FROM sanctions WHERE code = ?)")
    .run(at(), admin.userId, second.code);
  await row.getByRole('button', { name: 'Підтвердити' }).click();
  await expect(problem(page)).toContainText('вже відповіли');
  await expect(rows(page)).toHaveCount(1);
  await expect(tab(page, 'Оскарження')).toHaveText('Оскарження1');
  await rows(page).getByRole('button', { name: 'Залишити покарання' }).click();
  await rows(page).getByRole('button', { name: 'Підтвердити' }).click();
  await expect(feedback(page)).toHaveText('Покарання лишено');
  await expect(panel(page)).toContainText('Оскаржень немає');
  expect(count(app, "SELECT count(*) n FROM appeals WHERE outcome = 'kept'")).toBe(2);
  for (const text of [...answers, await page.content()]) for (const name of SECRETS) expect(text).not.toContain(name);
});

test('people: found by POST, punished by the table, the name removed and still on the card, then lifted', async ({ app, seed, open }) => {
  const { admin } = await team(app, seed);
  const target = await person(app, seed, 'Birchwood');
  // The key of the search by name, as saving the name in the settings would write it.
  app.db.prepare('UPDATE user_social_settings SET search_key = ? WHERE user_id = ?').run('birchwood', target.userId);
  const { page, posts } = await visit(open, admin, '/#/me/moderation/people');
  const address = page.url();
  await find(page, 'Nobody Here');
  await expect(panel(page)).toContainText('Нікого не знайдено');
  await find(page, 'birchwood');
  const card = cardOf(page, target);
  await expect(card.locator('h2')).toHaveText('Birchwood');
  await expect(card).toContainText('Покарань немає');
  expect(page.url()).toBe(address);
  expect(posts.at(-1)).toMatchObject({ body: { q: 'birchwood' } });
  expect(await page.evaluate(() => JSON.stringify([sessionStorage, localStorage, document.title]))).not.toContain('irchwood');

  await card.getByRole('button', { name: 'Покарати' }).click();
  await expect(pick(page)).toBeFocused();
  await expect(decision(page).locator('textarea')).toHaveCount(0);
  await pick(page).selectOption('1');
  await act(page, 'Покарати').click();
  await expect(problem(page)).toContainText('Виберіть, що прибрати');
  await choose(page, 'Що порушує правило', 'Ім’я');
  await expect(decision(page)).toContainText('Це буде: уперше');
  await act(page, 'Покарати').click();
  await expect(page.locator('[data-mod-confirm]')).toContainText('Оскаржити рішення адміністратора не можна');
  await yes(page).click();
  await expect(feedback(page)).toHaveText('Покарання записано');
  expect(posts.find((p) => p.url.endsWith('/sanctions')).body).toEqual({
    rule: 1, measures: [{ kind: 'warning', days: 0 }, { kind: 'name', days: 0 }], seen: null, replace: [],
  });
  // The name is gone, so the card was read again by the id.
  await expect(card.locator('h2')).toHaveText('Профіль без імені');
  await expect(card.locator('h2')).toBeFocused();
  await expect(card.locator('[data-sanction]')).toHaveCount(2);

  const warning = card.locator('[data-sanction]', { hasText: 'Попередження' });
  await warning.getByRole('button', { name: 'Зняти покарання' }).click();
  await expect(warning.locator('[data-mod-confirm]')).toContainText('не рахується');
  await warning.getByRole('button', { name: 'Назад' }).click();
  await expect(warning.getByRole('button', { name: 'Зняти покарання' })).toBeFocused();
  await warning.getByRole('button', { name: 'Зняти покарання' }).click();
  await warning.getByRole('button', { name: 'Підтвердити' }).click();
  await expect(feedback(page)).toHaveText('Покарання знято');
  await expect(warning).toContainText('знято');
  await expect(warning.getByRole('button')).toHaveCount(0);
});

test('people: an active punishment is replaced only after an explicit yes; a lost answer sends nothing twice', async ({ app, seed, open }) => {
  const { admin } = await team(app, seed);
  const target = await person(app, seed, 'Threat');
  await punishDirect(open, admin, target, 4, [{ kind: 'suspension', days: 30 }]);
  const { page, posts } = await visit(open, admin, '/#/me/moderation/people');
  await find(page, target.publicId);
  const card = cardOf(page, target);
  await expect(card).toContainText('Заблоковано');
  await card.getByRole('button', { name: 'Покарати' }).click();
  await pick(page).selectOption('4');
  await expect(decision(page)).toContainText('Це заміна чинного покарання');
  await expect(decision(page)).not.toContainText('удруге');
  await choose(page, 'Заблокувати', '7 днів');
  await expect(radios(page, 'Заблокувати').getByRole('radio', { name: '7 днів' })).toBeFocused();
  await act(page, 'Покарати').click();
  await expect(page.locator('[data-mod-confirm]')).toContainText('Чинне покарання буде замінено (Блокування до ');
  expect(posts.filter((p) => p.url.endsWith('/sanctions'))).toEqual([]);
  await decision(page).getByRole('button', { name: 'Так, замінити' }).click();
  await expect(feedback(page)).toHaveText('Покарання записано');
  expect(posts.find((p) => p.url.endsWith('/sanctions')).body.replace).toEqual([expect.stringMatching(/^[0-9a-f]{10}$/)]);
  expect(count(app, "SELECT count(*) n FROM sanctions WHERE closed_at IS NULL AND kind = 'suspension'")).toBe(1);

  // Written, but the answer never arrives.
  await card.getByRole('button', { name: 'Покарати' }).click();
  await pick(page).selectOption('3');
  await choose(page, 'Попередження', 'Так');
  await page.route('**/api/staff/people/*/sanctions', async (route) => {
    await route.fetch();
    await route.abort('connectionfailed');
  }, { times: 1 });
  await act(page, 'Покарати').click();
  await yes(page).click();
  await expect(problem(page)).toContainText('Не вдалося підтвердити, чи покарання записано');
  await expect(card.locator('[data-sanction]', { hasText: 'Попередження' })).toHaveCount(1);
  await expect(page.locator('[data-mod-confirm]')).toHaveCount(0);
  expect(count(app, "SELECT count(*) n FROM sanctions WHERE kind = 'warning'")).toBe(1);
});

test('people: what appears meanwhile asks again; a waiting appeal and an open case lead where to go', async ({ app, seed, open }) => {
  const { admin, mod } = await team(app, seed);
  const target = await person(app, seed, 'Threat');
  const { page } = await visit(open, admin, '/#/me/moderation/people');
  await find(page, target.publicId);
  const card = cardOf(page, target);
  await card.getByRole('button', { name: 'Покарати' }).click();
  await pick(page).selectOption('4');
  await act(page, 'Покарати').click();
  await punishDirect(open, admin, target, 4, [{ kind: 'suspension', days: 7 }]);
  await yes(page).click();
  await expect(problem(page)).toContainText('Тим часом покарання людини змінились');
  await expect(card).toContainText('Блокування до');
  await expect(pick(page)).toHaveValue('4');
  await expect(page.locator('[data-mod-confirm]')).toHaveCount(0);
  await act(page, 'Покарати').click();
  await expect(decision(page).getByRole('button', { name: 'Так, замінити' })).toBeVisible();
  expect(count(app, 'SELECT count(*) n FROM sanctions')).toBe(1);

  const passed = await person(app, seed, 'Passed');
  await report(open, await person(app, seed, SECRETS[0]), passed, 4, 'погрози');
  const c = app.db.prepare('SELECT code, version FROM moderation_cases WHERE user_id = ?').get(passed.userId);
  await request(open, mod, 'POST', `/api/staff/cases/${c.code}/escalate`, { version: c.version, rule: 4, days: 7 });
  await find(page, passed.publicId);
  await expect(cardOf(page, passed).getByRole('link', { name: 'Відкрити справу' })).toHaveAttribute('href', `#/me/moderation/case/${c.code}`);
  await cardOf(page, passed).getByRole('button', { name: 'Покарати' }).click();
  await pick(page).selectOption('4');
  await act(page, 'Покарати').click();
  await decision(page).getByRole('button', { name: 'Так, замінити' }).click();
  await expect(problem(page)).toContainText('лише рішенням у відкритій справі');
  await expect(problem(page).getByRole('link')).toHaveAttribute('href', `#/me/moderation/case/${c.code}`);

  const waiting = await appealed(open, app, seed, mod, 'Waiting');
  await find(page, waiting.publicId);
  await expect(cardOf(page, waiting).getByRole('link', { name: 'Чекає відповіді на оскарження' })).toBeVisible();
  await expect(cardOf(page, waiting).getByRole('button', { name: 'Зняти покарання' })).toHaveCount(0);
  await find(page, mod.publicId);
  await expect(cardOf(page, mod)).toContainText('Людину з роллю покарати не можна');
  await expect(cardOf(page, mod).getByRole('button', { name: 'Покарати' })).toHaveCount(0);
});

test('people: nothing is sent from a card that could not be read again', async ({ app, seed, open }) => {
  const { admin } = await team(app, seed);
  const target = await person(app, seed, 'Threat');
  const { page, posts } = await visit(open, admin, '/#/me/moderation/people');
  const sent = () => posts.filter((p) => p.url.endsWith('/sanctions')).length;
  await find(page, target.publicId);
  const card = cardOf(page, target);
  await card.getByRole('button', { name: 'Покарати' }).click();
  await pick(page).selectOption('3');
  await choose(page, 'Попередження', 'Так');
  await page.route('**/api/staff/people/search', (route) => route.abort('connectionfailed'), { times: 2 });
  await act(page, 'Покарати').click();
  await yes(page).click();
  await expect(problem(page)).toContainText('Не вдалося оновити картку людини');
  await card.getByRole('button', { name: 'Покарати' }).click();
  await pick(page).selectOption('3');
  await choose(page, 'Попередження', 'Так');
  await act(page, 'Покарати').click();
  await expect(problem(page)).toContainText('Не вдалося оновити картку людини');
  await expect(page.locator('[data-mod-confirm]')).toHaveCount(0);
  await act(page, 'Покарати').click();
  await expect(card.locator('[data-sanction]')).toHaveCount(1);
  expect(sent()).toBe(1);
  await act(page, 'Покарати').click();
  await yes(page).click();
  await expect(feedback(page)).toHaveText('Покарання записано');
  expect(posts.filter((p) => p.url.endsWith('/sanctions')).at(-1).body.seen).toMatch(/^[0-9a-f]{10}$/);
});

test('an appeal against the interim suspension is shown in the case and answered by the decision', async ({ app, seed, open }) => {
  const { admin, mod } = await team(app, seed);
  const target = await person(app, seed, 'Threat');
  await report(open, await person(app, seed, SECRETS[0]), target, 4, 'погрози');
  const c = app.db.prepare('SELECT code, version FROM moderation_cases WHERE user_id = ?').get(target.userId);
  await request(open, mod, 'POST', `/api/staff/cases/${c.code}/escalate`, { version: c.version, rule: 4, days: 7 });
  const { page } = await openCase(open, admin, app, target);
  await pick(page).selectOption('4');
  await choose(page, 'Заблокувати', '30 днів');
  await act(page, 'Застосувати').click();
  // The appeal arrives while the question is shown: the page is older than the case.
  const sanction = app.db.prepare('SELECT id FROM sanctions WHERE user_id = ?').get(target.userId);
  app.db.prepare('INSERT INTO appeals(sanction_id, text, created_at) VALUES (?,?,?)').run(sanction.id, HOSTILE, at());
  await yes(page).click();
  await expect(problem(page)).toContainText('Справа змінилася');
  await expect(decision(page).locator('.md-quote')).toHaveText(HOSTILE);
  await expect(decision(page).locator('img')).toHaveCount(0);
  await act(page, 'Відхилити скарги').click();
  await expect(page.locator('[data-mod-confirm]')).toContainText('його буде задоволено');
  await page.locator('[data-mod-confirm]').getByRole('button', { name: 'Назад' }).click();
  await act(page, 'Застосувати').click();
  await expect(page.locator('[data-mod-confirm]')).toContainText('лишає його без задоволення');
  await yes(page).click();
  await expect(feedback(page)).toHaveText('Рішення записано');
  expect(app.db.prepare('SELECT outcome FROM appeals').get().outcome).toBe('kept');
});

test('the log in words: everything for an administrator, only the own actions for a moderator', async ({ app, seed, open }) => {
  const { admin, mod } = await team(app, seed);
  appoint(app, await person(app, seed, 'Друга Адмін')); // appointed by the owner, with no author
  const target = await appealed(open, app, seed, mod, 'Logged');
  await request(open, admin, 'POST', `/api/staff/appeals/${target.code}/decision`, { outcome: 'lifted' });
  const other = await person(app, seed, 'Other');
  await punishDirect(open, admin, other, 4, [{ kind: 'suspension', days: 7 }]);
  await request(open, admin, 'POST', '/api/staff/people/search', { q: other.publicId });
  const { page, answers } = await visit(open, admin, '/#/me/moderation/log');
  const table = panel(page).getByRole('region', { name: 'Журнал дій' });
  await expect(table.getByRole('columnheader')).toHaveText(['Коли', 'Хто', 'Що зроблено', 'Про кого', 'Деталь']);
  for (const word of ['Надано роль', 'Модератор', 'Вирішено справу', 'Людину покарано', 'Попередження', 'Правило 1, уперше', 'Відповідь на оскарження',
    'Покарання знято', 'Заблоковано', 'Правило 4, уперше, на 7 днів', 'Пошук людини', 'Сайт або власник']) await expect(table).toContainText(word);
  await expect(table).not.toContainText('Інша дія');
  await expect(table).not.toContainText('sanction');
  for (const text of answers) for (const name of SECRETS) expect(text).not.toContain(name);
  // On a phone a line is a card that starts with what was done; nothing is hidden behind a sideways scroll.
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await table.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await table.locator('tbody tr').first().evaluate((tr) => {
    const top = (name) => tr.querySelector('.mod-' + name).getBoundingClientRect().top;
    return top('what') < top('about') && top('about') < top('when');
  })).toBe(true);
  const own = await visit(open, mod, '/#/me/moderation/log');
  const mine = panel(own.page).getByRole('region', { name: 'Журнал дій' });
  await expect(mine.getByRole('columnheader')).toHaveText(['Коли', 'Що зроблено', 'Про кого', 'Деталь']);
  await expect(mine).toContainText('Вирішено справу');
  await expect(mine).not.toContainText('Пошук людини');
  await expect(panel(own.page).getByRole('tab')).toHaveText(['Скарги', 'Журнал']);
});

test('team: the role of a moderator is given to a public id and taken away, every refusal in words', async ({ app, seed, open }) => {
  const { admin, mod } = await team(app, seed);
  const next = await person(app, seed, 'Next');
  const fresh = await person(app, seed, 'Fresh');
  app.db.prepare('UPDATE auth_identities SET created_at = ? WHERE user_id = ?').run(at(), fresh.userId);
  const { page, posts } = await visit(open, admin, '/#/me/moderation/team');
  const input = panel(page).getByLabel(/^Id профілю/);
  const add = async (id) => {
    await input.fill(id);
    await panel(page).getByRole('button', { name: 'Додати' }).click();
    await panel(page).getByRole('button', { name: 'Підтвердити' }).click();
  };
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).filter({ has: page.locator('b', { hasText: 'Адмін Оксана' }) }).getByRole('button')).toHaveCount(0);
  await expect(panel(page)).toContainText('Адміністратора призначає лише власник сайту');
  for (const [id, text] of [['abc', 'Це не id профілю'], ['00000000-0000-4000-8000-000000000000', 'Такого профілю немає'],
    [fresh.publicId, 'рівно один Google'], [mod.publicId, 'роль уже є']]) {
    await add(id);
    await expect(problem(page)).toContainText(text);
    await expect(input).toHaveValue(id);
  }
  await input.fill(next.publicId);
  await panel(page).getByRole('button', { name: 'Додати' }).click();
  await panel(page).getByRole('button', { name: 'Назад' }).click();
  await expect(input).toBeFocused();
  await add(next.publicId.toUpperCase());
  await expect(feedback(page)).toHaveText('Модератора додано');
  await expect(rows(page)).toHaveCount(3);
  await expect(input).toHaveValue('');
  const row = rows(page).filter({ hasText: 'Next' });
  await row.getByRole('button', { name: 'Зняти роль' }).click();
  await expect(row.locator('[data-mod-confirm]')).toContainText('Next більше не відкриє панель');
  await row.getByRole('button', { name: 'Підтвердити' }).click();
  await expect(feedback(page)).toHaveText('Роль знято');
  await expect(rows(page)).toHaveCount(2);
  expect(posts.at(-1).url).toContain('/api/staff/team/' + next.publicId);
});

for (const [name, path] of [['appeals', 'appeals'], ['people', 'people'], ['log', 'log'], ['team', 'team']]) {
  test(`a role taken away while «${name}» is open`, async ({ app, seed, open }) => {
    const { admin } = await team(app, seed);
    const other = appoint(app, await person(app, seed, 'Друга Адмін'));
    const { page } = await visit(open, other, `/#/me/moderation/${path}`);
    await expect(panel(page)).toBeVisible();
    app.db.prepare('UPDATE staff SET revoked_at = ? WHERE user_id = ?').run(at(), other.userId); // an administrator is revoked by the owner
    if (path === 'people') await find(page, admin.publicId);
    else await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(panel(page)).toHaveCount(0);
    await expect(shield(page)).toHaveCount(0);
  });
}

test('a hostile name and hostile input stay text in every new section; a search by friend code', async ({ app, seed, open }) => {
  const { admin, mod } = await team(app, seed);
  const tag = HOSTILE_NAME; // the database refuses angle brackets in a name
  const bad = await appealed(open, app, seed, mod, tag);
  app.db.prepare('UPDATE user_social_settings SET friend_code = ? WHERE user_id = ?').run('0123456789AB', bad.userId);
  const named = appoint(app, await person(app, seed, '&lt;b&gt; Марко'), admin);
  const { page } = await visit(open, admin, '/#/me/moderation/appeals');
  const clean = () => expect(panel(page).locator('img, b b')).toHaveCount(0);
  await expect(rows(page).locator('b')).toHaveText(tag);
  await clean();
  await page.goto('/#/me/moderation/people');
  await find(page, HOSTILE);
  await expect(panel(page)).toContainText('Нікого не знайдено');
  await expect(panel(page).locator('#mod-find')).toHaveValue(HOSTILE.slice(0, 64)); // the longest a search may be
  await clean();
  await find(page, '0123-4567-89ab');
  await expect(cardOf(page, bad).locator('h2')).toHaveText(tag);
  await cardOf(page, bad).getByRole('button', { name: 'Покарати' }).click();
  await expect(decision(page)).toContainText(`Покарати: ${tag}`);
  await clean();
  await page.goto('/#/me/moderation/log');
  await expect(panel(page).locator('.me-table')).toContainText(tag);
  await clean();
  await page.goto('/#/me/moderation/team');
  const row = rows(page).filter({ hasText: named.name });
  await row.getByRole('button', { name: 'Зняти роль' }).click();
  await expect(row.locator('[data-mod-confirm]')).toContainText(`${named.name} більше не відкриє панель`);
  await panel(page).getByLabel(/^Id профілю/).fill(HOSTILE);
  await panel(page).getByRole('button', { name: 'Додати' }).click();
  const ask = panel(page).getByRole('button', { name: 'Підтвердити' });
  if (await ask.count() === 2) await ask.last().click();
  expect(HOSTILE).toContain(await panel(page).getByLabel(/^Id профілю/).inputValue());
  await clean();
});

test('reduced motion: nothing moves in the sections of an administrator', async ({ app, seed, open }) => {
  const { admin, mod } = await team(app, seed);
  const target = await appealed(open, app, seed, mod, 'Still');
  const { page } = await open(admin);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await recordMotion(page);
  const still = () => expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect.getTiming().duration > 1).length)).toBe(0);
  await page.goto('/#/me/moderation/appeals');
  await rows(page).getByRole('button', { name: 'Зняти покарання' }).click();
  await still();
  await tab(page, 'Люди').click();
  await find(page, target.publicId);
  await cardOf(page, target).getByRole('button', { name: 'Покарати' }).click();
  await still();
  await tab(page, 'Журнал').click();
  await expect(panel(page).locator('.me-table')).toBeVisible();
  await still();
  await tab(page, 'Команда').click();
  await rows(page).getByRole('button', { name: 'Зняти роль' }).click();
  await still();
});

test('the confirmation with Google leads back to the section and keeps what was typed', async ({ app, seed, open }) => {
  const { admin } = await team(app, seed);
  const target = await person(app, seed, 'Birchwood');
  const { page } = await visit(open, admin, '/#/me/moderation/people');
  const stale = () => confirm(app, admin, at() - 3600);
  const google = async () => {
    app.state.googleClaims = { sub: admin.sub };
    await page.getByRole('button', { name: 'Підтвердити через Google' }).click();
  };
  await find(page, target.publicId);
  await cardOf(page, target).getByRole('button', { name: 'Покарати' }).click();
  await pick(page).selectOption('4');
  await choose(page, 'Заблокувати', '7 днів');
  await act(page, 'Покарати').click();
  stale();
  await yes(page).click();
  await google();
  await expect(page).toHaveURL(/#\/me\/moderation\/people$/);
  await expect(panel(page).locator('#mod-find')).toHaveValue(target.publicId);
  await expect(pick(page)).toHaveValue('4');
  await expect(radios(page, 'Заблокувати').getByRole('radio', { name: '7 днів' })).toBeChecked();
  expect(sanctions(app, target)).toEqual([]);

  await page.goto('/#/me/moderation/team');
  await expect(rows(page)).toHaveCount(2);
  await panel(page).getByLabel(/^Id профілю/).fill(target.publicId);
  await panel(page).getByRole('button', { name: 'Додати' }).click();
  stale();
  await panel(page).getByRole('button', { name: 'Підтвердити' }).click();
  await google();
  await expect(page).toHaveURL(/#\/me\/moderation\/team$/);
  await expect(panel(page).getByLabel(/^Id профілю/)).toHaveValue(target.publicId);
  expect(count(app, 'SELECT count(*) n FROM staff')).toBe(2);
});

test('keyboard across the tabs; a name that only looks the same is told apart', async ({ app, seed, open }) => {
  const { admin } = await team(app, seed);
  const target = await person(app, seed, 'Admin Iva');
  await report(open, await person(app, seed, SECRETS[0]), target, 2);
  setProfile(app, target, { name: 'Admin \u0406va' }); // a Cyrillic letter in the place of the Latin one
  await report(open, await person(app, seed, SECRETS[1]), target, 2);
  const { page } = await openCase(open, admin, app, target);
  await expect(panel(page).getByText('виглядає так само, але інші символи')).toHaveCount(1);
  await page.goto('/#/me/moderation');
  await tab(page, 'Скарги').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/moderation\/appeals$/);
  await expect(tab(page, 'Оскарження')).toBeFocused();
  await page.keyboard.press('End');
  await expect(page).toHaveURL(/moderation\/team$/);
  await expect(tab(page, 'Команда')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(page).toHaveURL(/#\/me\/moderation$/);
  await expect(tab(page, 'Скарги')).toBeFocused();
});

test('«Безпека» shows the public id with a button that copies it, only while moderation is on', async ({ app, seed, open }) => {
  const aster = await person(app, seed, 'Aster');
  const { page, context } = await visit(open, aster, '/#/me/security');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const row = page.locator('[data-public-id]');
  await expect(row).toContainText(aster.publicId);
  await row.getByRole('button', { name: 'Копіювати' }).click();
  await expect(page.locator('#toasts')).toContainText('Id профілю скопійовано');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(aster.publicId);
  app.env.MODERATION = undefined;
  await page.reload();
  await expect(page.locator('.sec-status')).toBeVisible();
  await expect(row).toHaveCount(0);
});

for (const width of [1440, 390, 320]) {
  test(`${width} px: the sections of an administrator fit, also with wider letters`, async ({ app, seed, open }) => {
    const { admin, mod } = await team(app, seed);
    const target = await appealed(open, app, seed, mod, 'Олександра-Вікторія Старокостян', 'Безпробільнийтекст'.repeat(12));
    const { page } = await open(admin);
    await page.setViewportSize({ width, height: 900 });
    const check = async () => {
      if (width < 760) {
        expect(await page.locator('.me-content').evaluate((root) => [...root.querySelectorAll('button, a.btn, a.me-who, a.link-b, select, input:not([type=radio]), .me-seg label')]
          .filter((el) => el.offsetParent && el.getBoundingClientRect().height < 43.5).map((el) => el.outerHTML.slice(0, 80)))).toEqual([]);
      }
      expect(await fits(page)).toBe(true);
      await widerText(page, { measure: '.me-content h2', spacing: '.2em' });
      expect(await fits(page)).toBe(true);
    };
    for (const path of ['appeals', 'people', 'log', 'team']) {
      await page.goto('/#/me/moderation/' + path);
      await page.reload();
      if (path === 'people') {
        await find(page, target.publicId);
        await cardOf(page, target).getByRole('button', { name: 'Покарати' }).click();
        await pick(page).selectOption('1');
        await choose(page, 'Що порушує правило', 'Обидва');
      } else if (path === 'appeals') await rows(page).getByRole('button', { name: 'Зняти покарання' }).click();
      else if (path === 'log') await expect(panel(page).locator('.me-table')).toBeVisible();
      else await rows(page).getByRole('button', { name: 'Зняти роль' }).click();
      await check();
    }
  });
}
