import { test, expect } from './fixtures.mjs';
import { apiGet, apiSend } from './support/helpers.mjs';

const route = '/#/me/friends';
const tabs = (page) => page.locator('.friends-panel').getByRole('tab');
const tab = (page, name) => tabs(page).filter({ hasText: name });
const action = (page, verb, name) => page.getByRole('button', { name: `${verb} — ${name}`, exact: true });
// The disclosure is a <summary>: it has an accessible name but no button role.
const more = (page, name) => page.locator('.friends-panel').getByLabel(`Інші дії — ${name}`, { exact: true });

// Without a name the profile keeps the default "code only" discoverability.
async function player(seed, open, name, subject = name) {
  const user = await seed({ google: `friends-${subject}` });
  const { page } = await open(user);
  if (name) expect((await apiSend(page, 'PATCH', '/api/me/profile', { display_name: name })).status).toBe(200);
  const settings = name ? await apiSend(page, 'PATCH', '/api/me/social/settings', { discoverability: 'search' })
    : await apiGet(page, '/api/me/social/settings');
  expect(settings.status).toBe(200);
  await page.goto(route);
  await expect(page.locator('.friends-panel')).toBeVisible();
  return { page, code: settings.body.friend_code, user };
}

async function search(page, query) {
  await tab(page, 'Знайти').click();
  const code = /^[0-9A-F]{4}(?:-[0-9A-F]{4}){2}$/i.test(query);
  await page.getByLabel(code ? 'Код друга' : 'Повне ім’я профілю', { exact: true }).fill(query);
  await page.getByRole('button', { name: code ? 'Шукати за кодом' : 'Шукати за іменем' }).click();
}

async function requests(page, direction) {
  await tab(page, 'Запити').click();
  await page.getByRole('button', { name: direction }).click();
}

async function confirm(page) {
  await page.getByRole('button', { name: 'Підтвердити', exact: true }).click();
}

async function sendRequest(page, query, name) {
  await search(page, query);
  await action(page, 'Надіслати запит', name).click();
  await expect(action(page, 'Надіслати запит', name)).toHaveCount(0);
}

test('two sessions can send, cancel, accept and remove a friendship', async ({ seed, open }) => {
  const { page: a } = await player(seed, open, 'Aster');
  const { page: b, code } = await player(seed, open, 'Birch');

  await sendRequest(a, code, 'Birch');
  await requests(a, 'Вихідні');
  await expect(action(a, 'Скасувати', 'Birch')).toBeVisible();
  await b.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(tab(b, 'Запити')).toContainText('1');
  await expect(b.locator('#auth-link').getByLabel('Нових запитів: 1')).toBeVisible();
  const nav = b.getByRole('navigation', { name: 'Розділи профілю' });
  await expect(nav.getByLabel('Нових запитів: 1')).toBeVisible();
  await requests(b, 'Вхідні');
  await expect(action(b, 'Прийняти', 'Aster')).toBeVisible();

  await action(a, 'Скасувати', 'Birch').click();
  await expect(action(a, 'Скасувати', 'Birch')).toHaveCount(0);
  await b.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(nav.getByLabel('Нових запитів: 1')).toHaveCount(0);
  await expect(action(b, 'Прийняти', 'Aster')).toHaveCount(0);

  await sendRequest(a, 'bIRCH', 'Birch');
  await b.reload();
  await requests(b, 'Вхідні');
  await action(b, 'Прийняти', 'Aster').click();
  await expect(b.locator('#auth-link').getByLabel('Нових запитів: 1')).toHaveCount(0);
  await tab(b, /^Друзі/).click();
  await expect(b.locator('.friends-panel').getByText('Aster', { exact: true })).toBeVisible();
  await a.reload();
  await tab(a, /^Друзі/).click();
  await expect(a.locator('.friends-panel').getByText('Birch', { exact: true })).toBeVisible();

  await more(a, 'Birch').click();
  await action(a, 'Видалити', 'Birch').click();
  await expect(a.getByRole('button', { name: 'Підтвердити', exact: true })).toBeFocused();
  await a.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(more(a, 'Birch')).toBeFocused();
  await a.keyboard.press('Enter');
  await action(a, 'Видалити', 'Birch').click();
  await confirm(a);
  await expect(a.locator('.friends-panel').getByText('Birch', { exact: true })).toHaveCount(0);
  await expect(a.locator('.friends-panel').getByRole('status')).toContainText('Видалено з друзів');
  await expect(a.locator('#friends-heading')).toBeFocused();
  await b.reload();
  await expect(b.locator('.friends-panel')).toContainText('Поки немає друзів');
  await expect(b.locator('.friends-panel').getByText('Aster', { exact: true })).toHaveCount(0);
});

test('accept reconciles a friendship completed while the requests view was open', async ({ seed, open }) => {
  const { page: a, user } = await player(seed, open, 'Aster');
  const { page: b } = await player(seed, open, 'Birch');
  await sendRequest(a, 'Birch', 'Birch');
  await requests(b, 'Вхідні');
  const accept = action(b, 'Прийняти', 'Aster');
  await expect(accept).toBeVisible();
  const path = `/api/me/friend-requests/${user.publicId}/accept`;
  expect((await apiSend(b, 'POST', path, {})).status).toBe(200);
  const stale = b.waitForResponse((response) =>
    new URL(response.url()).pathname === path && response.request().method() === 'POST');
  await accept.click();
  expect((await stale).status()).toBe(409);
  await expect(b.locator('.friends-panel').getByRole('status')).toContainText('Додано в друзі');
  await expect(b.locator('.friends-panel').getByRole('alert')).toHaveCount(0);
  await tab(b, /^Друзі/).click();
  await expect(b.locator('.friends-panel').getByText('Aster', { exact: true })).toBeVisible();
});

test('declining and blocking are indistinguishable to the sender', async ({ seed, open }) => {
  const { page: a } = await player(seed, open, 'Aster');
  const { page: b, code } = await player(seed, open, 'Birch');

  await sendRequest(a, 'Birch', 'Birch');
  await b.reload();
  await requests(b, 'Вхідні');
  await action(b, 'Відхилити', 'Aster').click();
  await expect(action(b, 'Прийняти', 'Aster')).toHaveCount(0);

  async function observeSender() {
    await a.reload();
    await requests(a, 'Вихідні');
    // Compare the settled empty list, not the skeleton that precedes it.
    await expect(a.locator('.friends-panel')).toContainText('Немає вихідних запитів');
    await expect(a.getByRole('button', { name: 'Вихідні (0)', exact: true })).toBeVisible();
    const outgoing = await a.locator('.friends-panel').getByRole('tabpanel').innerText();
    await search(a, 'Birch');
    const send = action(a, 'Надіслати запит', 'Birch');
    await expect(send).toBeVisible();
    const card = await send.locator('xpath=ancestor::li[1]').innerText();
    const response = a.waitForResponse((response) =>
      new URL(response.url()).pathname === '/api/me/friend-requests' && response.request().method() === 'POST');
    await send.click();
    expect((await response).status()).toBe(409);
    const feedback = a.locator('.friends-panel').getByRole('alert');
    await expect(feedback).toBeVisible();
    return { outgoing, card, feedback: await feedback.innerText() };
  }

  const declined = await observeSender();
  await search(b, 'Aster');
  await more(b, 'Aster').click();
  await action(b, 'Заблокувати', 'Aster').click();
  await confirm(b);
  await tab(b, 'Заблоковані').click();
  await expect(action(b, 'Розблокувати', 'Заблокований профіль')).toBeVisible();
  await expect(b.locator('.friends-panel').getByText('Aster', { exact: true })).toHaveCount(0);

  expect(await observeSender()).toEqual(declined);
  await search(a, code);
  await expect(action(a, 'Надіслати запит', 'Birch')).toBeVisible();

  await action(b, 'Розблокувати', 'Заблокований профіль').click();
  await expect(action(b, 'Розблокувати', 'Заблокований профіль')).toHaveCount(0);
  expect((await apiGet(b, '/api/me/friends')).body.friends).toEqual([]);
});

test('friends navigation fits small screens and supports keyboard navigation with reduced motion', async ({ seed, open }) => {
  const { page } = await player(seed, open, 'Aster');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const segment = tab(page, /^Друзі/);
    await segment.click();
    const header = page.locator('.me-identity');
    const before = await header.boundingBox();
    await segment.focus();
    await expect(segment).toBeFocused();
    await page.keyboard.press('ArrowRight');
    const next = tab(page, 'Запити');
    await expect(next).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(next).toHaveAttribute('aria-selected', 'true');
    expect(await header.boundingBox()).toEqual(before);
    const button = await next.boundingBox();
    expect(button.height).toBeGreaterThanOrEqual(44);
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(fits).toBe(true);
    const animated = await page.locator('.friends-panel').evaluate((panel) =>
      panel.getAnimations({ subtree: true }).some((animation) => animation.playState === 'running'));
    expect(animated).toBe(false);
    await expect(page.getByRole('navigation', { name: 'Розділи профілю' }).getByRole('link', { name: 'Безпека' })).toBeVisible();
    await tab(page, 'Знайти').click();
    const [searchPanel, settingsPanel] = await page.locator('.friends-find > section').all();
    const searchBox = await searchPanel.boundingBox();
    const settingsBox = await settingsPanel.boundingBox();
    expect(settingsBox.y).toBeGreaterThan(searchBox.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

test('privacy controls and confirmed code rotation affect the other session', async ({ seed, open }) => {
  const { page: a } = await player(seed, open, 'Aster');
  const { page: b, code } = await player(seed, open, 'Birch');

  await search(a, 'Birch');
  await expect(action(a, 'Надіслати запит', 'Birch')).toBeVisible();
  await tab(b, 'Знайти').click();
  const discovery = b.getByLabel('Хто може знайти мене', { exact: true });
  const policy = b.getByLabel('Хто може надсилати запити', { exact: true });
  const [searchPanel, settingsPanel] = await b.locator('.friends-find > section').all();
  expect((await settingsPanel.boundingBox()).x).toBeGreaterThan((await searchPanel.boundingBox()).x);
  await discovery.selectOption('code');
  await policy.selectOption('nobody');
  await b.getByRole('button', { name: 'Зберегти', exact: true }).click();
  await expect.poll(async () => (await apiGet(b, '/api/me/social/settings')).body).toMatchObject({
    discoverability: 'code', request_policy: 'nobody',
  });
  const empty = a.waitForResponse((response) => new URL(response.url()).pathname === '/api/me/people/search');
  await search(a, 'Birch');
  expect(await (await empty).json()).toEqual({ people: [] });
  await expect(action(a, 'Надіслати запит', 'Birch')).toHaveCount(0);
  await search(a, code);
  const send = action(a, 'Надіслати запит', 'Birch');
  await expect(send).toBeVisible();
  await send.click();
  await expect(a.locator('.friends-panel').getByRole('alert')).toContainText('Не вдалося виконати запит');

  await b.getByRole('button', { name: 'Новий код', exact: true }).click();
  await expect(b.locator('.friends-panel')).toContainText(/старий код/i);
  const rotated = b.waitForResponse((response) => new URL(response.url()).pathname === '/api/me/social/friend-code/rotate');
  await confirm(b);
  const { friend_code: newCode } = await (await rotated).json();
  expect(newCode).not.toBe(code);
  const stale = a.waitForResponse((response) => new URL(response.url()).pathname === '/api/me/people/lookup');
  await search(a, code);
  expect((await stale).status()).toBe(404);
  await expect(send).toHaveCount(0);
  await search(a, newCode);
  await expect(send).toBeVisible();
});

test('the friends list exposes loading, retry and empty states', async ({ seed, open }) => {
  const user = await seed({ google: 'friends-list-states' });
  const { page } = await open(user);
  let release;
  const loading = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/me/friends', async (route) => {
    await loading;
    await route.fulfill({ status: 503, json: { error: 'unavailable' } });
  }, { times: 1 });
  await page.goto(route);
  try {
    await expect(page.locator('.friends-panel').getByRole('status').filter({ hasText: /завантаж/i })).toBeVisible();
  } finally {
    release();
  }
  await expect(page.locator('.friends-panel').getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Спробувати ще раз' }).click();
  await expect(page.locator('.friends-panel')).toContainText(/немає друзів/i);
});

test('names with attribute punctuation render as plain text in social results', async ({ seed, open }) => {
  const name = `Rook" data-injected="yes & 'Pawn`;
  const { page: a } = await player(seed, open, 'Aster');
  const { code } = await player(seed, open, name, 'punctuation');
  await search(a, code);
  const panel = a.locator('.friends-panel');
  await expect(panel.getByText(name, { exact: true })).toBeVisible();
  await expect(action(a, 'Надіслати запит', name)).toBeVisible();
  await expect(panel.locator('[data-injected]')).toHaveCount(0);
});

test('the section stays usable while the counters are still loading after an action', async ({ seed, open }) => {
  const { page: a } = await player(seed, open, 'Aster');
  const { page: b } = await player(seed, open, 'Birch');
  await sendRequest(b, 'Aster', 'Aster');
  await requests(a, 'Вхідні');
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await a.route('**/api/me/social/summary', async (route) => { await held; await route.continue(); });
  try {
    await action(a, 'Прийняти', 'Birch').click();
    await tab(a, /^Друзі/).click();
    await expect(tab(a, /^Друзі/)).toHaveAttribute('aria-selected', 'true');
    await expect(more(a, 'Birch')).toBeVisible();
  } finally {
    release();
  }
  await expect(tab(a, /^Друзі/)).toContainText('1');
});

test('answering a request that is already gone says so without a reason', async ({ seed, open }) => {
  const { page: a } = await player(seed, open, 'Aster');
  const { page: b } = await player(seed, open, 'Birch');
  await sendRequest(a, 'Birch', 'Birch');
  await requests(b, 'Вхідні');
  await expect(action(b, 'Прийняти', 'Aster')).toBeVisible();
  await requests(a, 'Вихідні');
  await action(a, 'Скасувати', 'Birch').click();
  await expect(action(a, 'Скасувати', 'Birch')).toHaveCount(0);
  // B still shows the request that A has just withdrawn.
  await action(b, 'Прийняти', 'Aster').click();
  await expect(b.locator('.friends-feedback')).toHaveText('Запит уже неактуальний');
  await expect(b.locator('.friends-panel')).toContainText('Немає вхідних запитів');
  await expect(b.locator('.friends-panel').getByRole('alert')).toHaveCount(0);
});

test('blocking from the friends list ends the friendship for both', async ({ seed, open }) => {
  const { page: a, user } = await player(seed, open, 'Aster');
  const { page: b, user: other } = await player(seed, open, 'Birch');
  expect((await apiSend(b, 'POST', '/api/me/friend-requests', { to: user.publicId })).status).toBe(201);
  expect((await apiSend(a, 'POST', `/api/me/friend-requests/${other.publicId}/accept`, {})).status).toBe(200);
  await a.reload();
  await more(a, 'Birch').click();
  await action(a, 'Заблокувати', 'Birch').click();
  await confirm(a);
  await expect(a.locator('.friends-feedback')).toHaveText('Профіль заблоковано');
  await expect(a.locator('.friends-panel')).toContainText('Поки немає друзів');
  await tab(a, 'Заблоковані').click();
  await expect(action(a, 'Розблокувати', 'Заблокований профіль')).toBeVisible();
  await b.reload();
  await expect(b.locator('.friends-panel')).toContainText('Поки немає друзів');
  // The shortcut to the search tab disappears once that tab is open.
  await b.locator('.me-sec').getByRole('button', { name: 'Знайти друга' }).click();
  await expect(tab(b, 'Знайти')).toBeFocused();
  await expect(b.getByRole('button', { name: 'Знайти друга' })).toBeHidden();
});

test('tabs are disabled, not silently dead, while an action is in flight', async ({ seed, open }) => {
  const { page: a } = await player(seed, open, 'Aster');
  const { page: b } = await player(seed, open, 'Birch');
  await sendRequest(b, 'Aster', 'Aster');
  await requests(a, 'Вхідні');
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await a.route('**/api/me/friend-requests/*/decline', async (route) => { await held; await route.continue(); });
  try {
    await action(a, 'Відхилити', 'Birch').click();
    await expect(tab(a, 'Заблоковані')).toBeDisabled();
    await expect(a.getByRole('button', { name: 'Знайти друга' })).toBeDisabled();
  } finally {
    release();
  }
  await tab(a, 'Заблоковані').click();
  await expect(tab(a, 'Заблоковані')).toHaveAttribute('aria-selected', 'true');
});

test('a profile without a name cannot send but can answer requests and is shown neutrally', async ({ seed, open }) => {
  const { page: a } = await player(seed, open, 'Aster');
  const { page: b, code } = await player(seed, open, null, 'nameless');
  await sendRequest(a, code, 'Профіль без імені');

  await search(b, 'Aster');
  const panel = b.locator('.friends-panel');
  await expect(action(b, 'Прийняти', 'Aster')).toBeVisible();
  await requests(b, 'Вхідні');
  await action(b, 'Відхилити', 'Aster').click();
  await expect(panel).toContainText('Немає вхідних запитів');

  // The settings link replaces the send button.
  await search(b, 'Aster');
  await expect(panel.getByRole('link', { name: 'Задайте ім’я профілю в налаштуваннях' })).toHaveAttribute('href', '#/me/settings');
  await expect(action(b, 'Надіслати запит', 'Aster')).toHaveCount(0);
});

test('sending to someone who already asked makes both friends at once', async ({ seed, open }) => {
  const { page: a } = await player(seed, open, 'Aster');
  const { page: b } = await player(seed, open, 'Birch');
  await search(a, 'Birch');
  await expect(action(a, 'Надіслати запит', 'Birch')).toBeVisible();
  await sendRequest(b, 'Aster', 'Aster');
  // A still shows the card it found before B's request arrived.
  await action(a, 'Надіслати запит', 'Birch').click();
  await expect(a.locator('.friends-panel').getByRole('status')).toContainText('Додано в друзі');
  await b.reload();
  await expect(more(b, 'Aster')).toBeVisible();
});

test('the section exposes tabs, names and actions to assistive technology', async ({ seed, open }) => {
  const { page: a } = await player(seed, open, 'Aster');
  const { page: b } = await player(seed, open, 'Birch');
  await sendRequest(b, 'Aster', 'Aster');
  await a.reload();
  await requests(a, 'Вхідні');
  await expect(a.locator('.friends-panel')).toMatchAriaSnapshot(`
    - heading "Друзі" [level=2]
    - button "Знайти друга"
    - tablist "Розділи друзів":
      - tab /Друзі/
      - tab /Запити/ [selected]
      - tab "Знайти"
      - tab "Заблоковані"
    - tabpanel /Запити/:
      - group "Напрямок запитів":
        - button /Вхідні/ [pressed]
        - button /Вихідні/
      - list:
        - listitem:
          - text: Birch
          - button "Прийняти — Birch"
          - button "Відхилити — Birch"
  `);
});

const setHidden = (page, hidden) => page.evaluate((value) => {
  if (value) Object.defineProperty(document, 'hidden', { value: true, configurable: true });
  else delete document.hidden;
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);

test('leaving and returning while a refresh is pending never leaves the section blank', async ({ seed, open }) => {
  const { page } = await player(seed, open, 'Aster');
  await expect(page.locator('.friends-panel')).toContainText('Поки немає друзів');
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/me/friends', async (route) => { await held; await route.continue(); });
  const view = page.locator('.me-view');
  try {
    const refreshing = page.waitForRequest('**/api/me/friends');
    await setHidden(page, true);
    await expect(view).toBeHidden();
    await setHidden(page, false);
    await refreshing;
    await expect(view).toBeVisible();
    await setHidden(page, true);
    await expect(view).toBeHidden();
    await setHidden(page, false);
    await expect(view).toBeVisible();
    await expect(view).not.toHaveAttribute('inert');
  } finally {
    release();
  }
});

test('a check started before the page was hidden cannot reveal it later', async ({ seed, open }) => {
  const { page } = await player(seed, open, 'Aster');
  await expect(page.locator('.friends-panel')).toContainText('Поки немає друзів');
  const held = [];
  await page.route('**/api/auth/session', (route) => { held.push(route); });
  const view = page.locator('.me-view');
  await setHidden(page, true);
  await setHidden(page, false);
  await expect.poll(() => held.length).toBe(1);
  await setHidden(page, true);
  await setHidden(page, false);
  await expect.poll(() => held.length).toBe(2);
  const first = page.waitForResponse('**/api/auth/session');
  await held[0].continue();
  await (await first).finished();
  await page.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 100); }));
  await expect(view).toBeHidden();
  await held[1].continue();
  await expect(view).toBeVisible();
});

test('window focus keeps the section when the check fails, an expired session leads to sign-in', async ({ seed, open }) => {
  const { page } = await player(seed, open, 'Aster');
  await tab(page, 'Знайти').click();
  const name = page.getByLabel('Повне ім’я профілю', { exact: true });
  await name.fill('Birch');
  await page.route('**/api/auth/session', (route) => route.fulfill({ status: 503, json: { error: 'unavailable' } }));
  const checked = page.waitForResponse('**/api/auth/session');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await (await checked).finished();
  await page.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 100); }));
  await expect(name).toHaveValue('Birch');
  await page.unroute('**/api/auth/session');
  await page.context().clearCookies();
  await tab(page, 'Заблоковані').click();
  await expect(page).toHaveURL(/#\/auth\/login$/);
});

test('a background refresh does not close an open confirmation', async ({ seed, open }) => {
  const { page: a, user } = await player(seed, open, 'Aster');
  const { page: b } = await player(seed, open, 'Birch');
  const { page: c } = await player(seed, open, 'Cedar');
  await sendRequest(b, 'Aster', 'Aster');
  await a.reload();
  await requests(a, 'Вхідні');
  await expect(action(a, 'Прийняти', 'Birch')).toBeVisible();
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await a.route('**/api/me/friend-requests?direction=incoming', async (route) => { await held; await route.continue(); });
  expect((await apiSend(c, 'POST', '/api/me/friend-requests', { to: user.publicId })).status).toBe(201);
  const response = a.waitForResponse('**/api/me/friend-requests?direction=incoming');
  try {
    const started = a.waitForRequest('**/api/me/friend-requests?direction=incoming');
    await a.evaluate(() => window.dispatchEvent(new Event('focus')));
    await started;
    await more(a, 'Birch').click();
    await action(a, 'Заблокувати', 'Birch').click();
  } finally {
    release();
  }
  await (await response).finished();
  await a.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 100); }));
  const group = a.getByRole('group', { name: 'Заблокувати профіль? Birch', exact: true });
  await expect(group.getByRole('button', { name: 'Підтвердити', exact: true })).toBeFocused();
});

test('a friend code typed into the name field is looked up without entering a URL', async ({ seed, open }) => {
  const { page: a } = await player(seed, open, 'Aster');
  const { code } = await player(seed, open, 'Birch');
  const urls = [];
  a.on('request', (request) => urls.push(request.url()));
  await tab(a, 'Знайти').click();
  await a.getByLabel('Повне ім’я профілю', { exact: true }).fill(code);
  await a.getByRole('button', { name: 'Шукати за іменем' }).click();
  await expect(action(a, 'Надіслати запит', 'Birch')).toBeVisible();
  expect(urls.filter((url) => url.includes(code))).toEqual([]);
  await search(a, 'Nobody Here');
  await expect(a.locator('.friends-feedback')).toHaveText('Знайдено профілів: 0');
});

test('rows, menus and confirmations fit small screens with long names and 44px targets', async ({ seed, open }) => {
  const long = 'W'.repeat(32);
  const { page: a } = await player(seed, open, 'Aster');
  const { page: b } = await player(seed, open, long, 'long');
  await sendRequest(b, 'Aster', 'Aster');
  const measure = () => a.evaluate(() => ({
    fits: document.documentElement.scrollWidth <= window.innerWidth,
    small: [...document.querySelectorAll('.friends-panel :is(button, summary, input, select, a)')]
      .filter((element) => element.checkVisibility() && element.getBoundingClientRect().height < 43.9)
      .map((element) => element.outerHTML),
  }));
  for (const width of [390, 320]) {
    await a.setViewportSize({ width, height: 900 });
    await a.reload();
    await requests(a, 'Вхідні');
    await expect(action(a, 'Прийняти', long)).toBeVisible();
    await more(a, long).click();
    await expect(action(a, 'Заблокувати', long)).toBeVisible();
    expect(await measure()).toEqual({ fits: true, small: [] });
    await action(a, 'Заблокувати', long).click();
    await expect(a.getByRole('button', { name: 'Підтвердити', exact: true })).toBeVisible();
    expect(await measure()).toEqual({ fits: true, small: [] });
    await tab(a, 'Знайти').click();
    await expect(a.getByRole('button', { name: 'Зберегти', exact: true })).toBeVisible();
    expect(await measure()).toEqual({ fits: true, small: [] });
    // The section is taller than the screen here, the outcome must still be seen.
    await search(a, 'Nobody Here');
    await expect(a.locator('.friends-feedback')).toHaveText('Знайдено профілів: 0');
    await expect(a.locator('.friends-feedback')).toBeInViewport({ ratio: 1 });
  }
});
