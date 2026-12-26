// Phase 11.3: the panel «Модерація» and what a punished person sees, against the real server. Roles are
// made in the database of the fixture, as an administrator would leave them; a confirmation with Google
// is either stamped on the session or done through the provider double.
import { test, expect } from './fixtures.mjs';
import { apiGet, apiSend, befriend, count, fits, holdEnter, recordMotion, setLevels, setProfile, widerText } from './support/helpers.mjs';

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
const shield = (page) => page.locator('#staff-link');
const bell = (page) => page.locator('#bell');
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
  await expect(page.locator('.me-navigation a[aria-current="page"]')).toHaveText('Огляд');
  await expect(shield(page)).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator('.me-view')).not.toContainText('Модерація');
  await page.goto('/#/me/moderation/case/0123456789');
  await expect(page.locator('.me-navigation a[aria-current="page"]')).toHaveText('Огляд');
  expect((await apiGet(page, '/api/staff/cases')).status).toBe(404);
});

test('the shield counts the open cases; the moderator sees only «Скарги»', async ({ app, seed, open }) => {
  const { admin, mod } = await team(app, seed);
  const target = await person(app, seed, 'Birch');
  await report(open, await person(app, seed, SECRETS[0]), target, 1, 'Погане ім’я');
  const { page } = await visit(open, mod, '/#/me/friends');
  await expect(shield(page)).toHaveAccessibleName('Модерація, чекають рішення: 1');
  await shield(page).click();
  await expect(panel(page).getByRole('tab')).toHaveText(['Скарги1']);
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
  await expect(shield(page)).toHaveAccessibleName('Модерація');

  await them.page.goto('/#/me/notifications');
  await expect(bell(them.page)).toHaveAccessibleName('Сповіщення, нових: 2');
  const card = them.page.locator('.mod-mine');
  await expect(card.getByRole('heading')).toHaveText('Від модерації');
  await expect(card).toContainText('Ім’я прибрано');
  await expect(card).toContainText('Попередження');
  await expect(card).toContainText('Уперше');
  await expect(card.getByRole('link', { name: 'Правило 1. Непристойне ім’я чи опис' }).first()).toHaveAttribute('href', '#/rules/1');
  await expect(card).not.toContainText('погано');
  await expect(them.page.locator('.me-identity h1')).toHaveText('Профіль');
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
  await view.getByRole('tab', { name: 'Знайти' }).click();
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
  await view.getByRole('tab', { name: 'Знайти' }).click();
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
  await expect(them.page).toHaveURL(/#\/auth\/login/);
  await expect(them.page.locator('#bell')).toHaveCount(0);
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
  await page.getByRole('button', { name: 'Зняти позначку' }).click();
  await expect(feedback(page)).toHaveText('Позначку знято');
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
  await expect(page.locator('.me-navigation a[aria-current="page"]')).toHaveText('Огляд');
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
