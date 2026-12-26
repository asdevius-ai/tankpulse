import { test, expect } from './fixtures.mjs';
import { apiGet, apiSend, befriend, cookieFor, count, fits, holdEnter, readAll, recordMotion, RELATION_LISTS, setHidden, still, routeOnce, expectFriendsTab, openFriendsTab, friendsTabNumber, friendsTab, friendsNumber, bellNumber, shownNumbers, shownRequestMarks, bell, expectSignedIn, expectSignedOut, openSection, accountName, sectionRow } from './support/helpers.mjs';

const route = '/#/me/friends';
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
  await openFriendsTab(page, 'find');
  const code = /^[0-9A-F]{4}(?:-[0-9A-F]{4}){2}$/i.test(query);
  await page.getByLabel(code ? 'Код друга' : 'Повне ім’я профілю', { exact: true }).fill(query);
  await page.getByRole('button', { name: code ? 'Шукати за кодом' : 'Шукати за іменем' }).click();
}

async function requests(page, direction) {
  await openFriendsTab(page, 'requests');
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
  await expect(friendsTab(b, 'requests')).toContainText('1');
  // A new request is on the bell and at «Друзі»: the number there is all that wait for an answer.
  await expect(bellNumber(b)).toHaveText('1');
  await expect(friendsNumber(b)).toHaveText('1');
  await requests(b, 'Вхідні');
  await expect(action(b, 'Прийняти', 'Aster')).toBeVisible();

  await action(a, 'Скасувати', 'Birch').click();
  await expect(action(a, 'Скасувати', 'Birch')).toHaveCount(0);
  await b.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(bellNumber(b)).toBeHidden();
  await expect(friendsNumber(b)).toBeHidden();
  await expect(action(b, 'Прийняти', 'Aster')).toHaveCount(0);

  await sendRequest(a, 'bIRCH', 'Birch');
  await b.reload();
  await requests(b, 'Вхідні');
  await action(b, 'Прийняти', 'Aster').click();
  await expect(bellNumber(b)).toBeHidden();
  await expect(friendsNumber(b)).toBeHidden();
  await openFriendsTab(b, 'friends');
  await expect(b.locator('.friends-panel').getByText('Aster', { exact: true })).toBeVisible();
  await a.reload();
  await openFriendsTab(a, 'friends');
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
  await openFriendsTab(b, 'friends');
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
    const outgoing = await a.locator('.friends-panel').locator('.friends-view').innerText();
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
  await openFriendsTab(b, 'blocks');
  await expect(action(b, 'Розблокувати', 'Заблокований профіль')).toBeVisible();
  await expect(b.locator('.friends-panel').getByText('Aster', { exact: true })).toHaveCount(0);

  expect(await observeSender()).toEqual(declined);
  await search(a, code);
  await expect(action(a, 'Надіслати запит', 'Birch')).toBeVisible();

  await action(b, 'Розблокувати', 'Заблокований профіль').click();
  await expect(action(b, 'Розблокувати', 'Заблокований профіль')).toHaveCount(0);
  expect((await apiGet(b, '/api/me/friends')).body.friends).toEqual([]);
});

test('the sections of «Друзі» fit small screens, stand still and keep the focus with reduced motion', async ({ seed, open }) => {
  const { page } = await player(seed, open, 'Aster');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const segment = friendsTab(page, 'friends');
    await segment.click();
    const header = sectionRow(page);
    const before = await header.boundingBox();
    await segment.focus();
    await expect(segment).toBeFocused();
    await page.keyboard.press('Tab');
    const next = friendsTab(page, 'requests');
    await expect(next).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(next).toHaveAttribute('aria-current', 'page');
    await expect(page).toHaveURL(/#\/me\/friends\/requests$/);
    await expect(next).toBeFocused();
    expect(await header.boundingBox()).toEqual(before);
    const button = await next.boundingBox();
    expect(Math.round(button.height)).toBeGreaterThanOrEqual(44);
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(fits).toBe(true);
    const animated = await page.locator('.friends-panel').evaluate((panel) =>
      panel.getAnimations({ subtree: true }).some((animation) => animation.playState === 'running'));
    expect(animated).toBe(false);
    await openFriendsTab(page, 'find');
    await expect(page.locator('.friends-find > section')).toHaveCount(2);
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
  await openFriendsTab(b, 'find');
  await expect(b.locator('.friends-find > section')).toHaveCount(2);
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
  await routeOnce(page, '**/api/me/friends', async (route) => {
    await loading;
    await route.fulfill({ status: 503, json: { error: 'unavailable' } });
  });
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
  // Here the punctuation reaches the initials in the avatar as well.
  const { code: second } = await player(seed, open, `"onclick= &amp;`, 'initials');
  await search(a, second);
  await expect(action(a, 'Надіслати запит', `"onclick= &amp;`)).toBeVisible();
  await expect(panel.locator('.friends-person .ava')).toHaveText('"&');
});

test('the menu of a person closes with Escape and only one stays open', async ({ seed, open }) => {
  const { page, user } = await player(seed, open, 'Aster');
  for (const name of ['Birch', 'Cedar']) {
    const { page: peer, user: peerUser } = await player(seed, open, name);
    expect((await apiSend(peer, 'POST', '/api/me/friend-requests', { to: user.publicId })).status).toBe(201);
    expect((await apiSend(page, 'POST', `/api/me/friend-requests/${peerUser.publicId}/accept`, {})).status).toBe(200);
  }
  await page.reload();
  await more(page, 'Birch').click();
  await expect(action(page, 'Видалити', 'Birch')).toBeVisible();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  await expect(action(page, 'Видалити', 'Birch')).toBeHidden();
  await expect(more(page, 'Birch')).toBeFocused();
  await more(page, 'Birch').press('Enter');
  await more(page, 'Cedar').press('Enter');
  await expect(action(page, 'Видалити', 'Cedar')).toBeVisible();
  await expect(action(page, 'Видалити', 'Birch')).toBeHidden();
});

test('profile settings say who sees the name and avatar', async ({ seed, open }) => {
  const { page } = await player(seed, open, 'Aster');
  await page.goto('/#/me/settings');
  const note = page.locator('.me-note', { hasText: 'Ім’я й аватар бачать ваші друзі' });
  await expect(note).toBeVisible();
  await expect(page.locator('.me-view')).not.toContainText('списку друзів ще немає');
  await note.getByRole('link', { name: 'Хто може вас знайти' }).click();
  await expect(page.locator('.friends-panel')).toBeVisible();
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
    await openFriendsTab(a, 'friends');
    await expectFriendsTab(a, 'friends');
    await expect(more(a, 'Birch')).toBeVisible();
  } finally {
    release();
  }
  await expect(friendsTabNumber(a, 'friends')).toHaveText('1');
  await expect(friendsNumber(a)).toBeHidden();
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
  await openFriendsTab(a, 'blocks');
  await expect(action(a, 'Розблокувати', 'Заблокований профіль')).toBeVisible();
  await b.reload();
  await expect(b.locator('.friends-panel')).toContainText('Поки немає друзів');
  // An empty list has one way to the search, in its middle, and it leads the focus to the new section.
  await expect(b.getByRole('link', { name: 'Знайти друга' })).toHaveCount(1);
  await b.getByRole('link', { name: 'Знайти друга' }).click();
  await expectFriendsTab(b, 'find');
  await expect(b.locator('#friends-heading')).toBeFocused();
});

test('another section opened while an action is in flight opens at once, and the action is not lost', async ({ seed, open }) => {
  const { page: a } = await player(seed, open, 'Aster');
  const { page: b } = await player(seed, open, 'Birch');
  await sendRequest(b, 'Aster', 'Aster');
  await requests(a, 'Вхідні');
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await a.route('**/api/me/friend-requests/*/decline', async (route) => { await held; await route.continue(); });
  try {
    await action(a, 'Відхилити', 'Birch').click();
    await expect(action(a, 'Прийняти', 'Birch')).toBeDisabled();
    await openFriendsTab(a, 'blocks');
    await expectFriendsTab(a, 'blocks');
    await expect(a.locator('.friends-panel')).toContainText('Немає заблокованих профілів');
  } finally {
    release();
  }
  await expect.poll(async () => (await apiGet(a, '/api/me/friend-requests?direction=incoming')).body.requests).toEqual([]);
  await requests(a, 'Вхідні');
  await expect(a.locator('.friends-panel')).toContainText('Немає вхідних запитів');
  await expect(friendsNumber(a)).toBeHidden();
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
  await openFriendsTab(b, 'friends');
  await expect(more(b, 'Aster')).toBeVisible();
});

test('the section exposes tabs, names and actions to assistive technology', async ({ seed, open }) => {
  const { page: a } = await player(seed, open, 'Aster');
  const { page: b } = await player(seed, open, 'Birch');
  await sendRequest(b, 'Aster', 'Aster');
  await a.reload();
  await requests(a, 'Вхідні');
  await expect(a.locator('.friends-panel')).toMatchAriaSnapshot(`
    - heading "Запити" [level=2]
    - group "Напрямок запитів":
      - button /Вхідні/ [pressed]
      - button /Вихідні/
    - list:
      - listitem:
        - text: Birch
        - button "Прийняти — Birch"
        - button "Відхилити — Birch"
  `);
  await expect(sectionRow(a)).toMatchAriaSnapshot(`
    - navigation "Розділи вкладки «Друзі»":
      - link "Список"
      - link /Запити/
      - link "Знайти"
      - link "Заблоковані"
  `);
  await expect(friendsTabNumber(a, 'requests')).toHaveText('1');
  await expect(a.getByRole('heading', { level: 1 })).toHaveText('Друзі');
});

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
  await openFriendsTab(page, 'find');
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
  await openFriendsTab(page, 'blocks');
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
  const [one, two, three] = code.split('-');
  const urls = [];
  a.on('request', (request) => urls.push(decodeURIComponent(request.url()).toUpperCase()));
  await openFriendsTab(a, 'find');
  for (const typed of [code, `${one} ${two}-${three}`, `${one}-${two} ${three}`, `${one}${two}-${three}`,
    `${one}  ${two} - ${three}`, `${one}\u2013${two}\u2014${three}`.toLowerCase(),
    `${one}${two.slice(0, 2)}-${two.slice(2)}${three}`, `${one}_${two}.${three}.`, `${one}${two}${three}\u200b`]) {
    const found = a.waitForResponse((response) => new URL(response.url()).pathname === '/api/me/people/lookup');
    await a.getByLabel('Повне ім’я профілю', { exact: true }).fill(typed);
    await a.getByRole('button', { name: 'Шукати за іменем' }).click();
    expect((await found).status(), typed).toBe(200);
    await expect(action(a, 'Надіслати запит', 'Birch')).toBeVisible();
  }
  expect(urls.filter((url) => url.includes(one) || url.includes(three))).toEqual([]);
  // Twelve characters without any separator, or words of letters only, can be a real name.
  for (const name of ['deadbeefcafe', 'Deadbeef Cafe']) {
    const byName = a.waitForRequest((request) => new URL(request.url()).searchParams.get('q') === name);
    await search(a, name);
    await byName;
    await expect(a.locator('.friends-feedback')).toHaveText('Знайдено профілів: 0');
  }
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
    await openFriendsTab(a, 'find');
    await expect(a.getByRole('button', { name: 'Зберегти', exact: true })).toBeVisible();
    expect(await measure()).toEqual({ fits: true, small: [] });
    // The section is taller than the screen here, the outcome must still be seen.
    await search(a, 'Nobody Here');
    await expect(a.locator('.friends-feedback')).toHaveText('Знайдено профілів: 0');
    await expect(a.locator('.friends-feedback')).toBeInViewport({ ratio: 1 });
  }
});

// A has one friend and one incoming request, B has nothing. The page of A stays open.
async function switchedAccount({ app, seed, open }) {
  const { page, user } = await player(seed, open, 'Aster');
  const { page: friend, user: friendUser } = await player(seed, open, 'Birch');
  const { page: sender } = await player(seed, open, 'Cedar');
  const other = await seed({ google: 'friends-Dahlia' });
  expect((await apiSend(friend, 'POST', '/api/me/friend-requests', { to: user.publicId })).status).toBe(201);
  expect((await apiSend(page, 'POST', `/api/me/friend-requests/${friendUser.publicId}/accept`, {})).status).toBe(200);
  expect((await apiSend(sender, 'POST', '/api/me/friend-requests', { to: user.publicId })).status).toBe(201);
  // Cedar's request has been seen, Elm's is new: both numbers of the header are on.
  app.db.prepare('UPDATE notifications SET read_at = 1').run();
  const { page: newcomer } = await player(seed, open, 'Elm');
  expect((await apiSend(newcomer, 'POST', '/api/me/friend-requests', { to: user.publicId })).status).toBe(201);
  await page.reload();
  await expect(more(page, 'Birch')).toBeVisible();
  await expect(friendsNumber(page)).toBeVisible();
  await expect(friendsNumber(page)).toBeVisible();
  await expect(bellNumber(page)).toHaveText('1');
  // One step, as a sign-in in another tab does it: there is never a moment without a session.
  const swap = () => page.context().addCookies([cookieFor(app, other)]);
  return { page, other, swap };
}

for (const [trigger, notify] of [
  ['returning to the window', (page) => page.evaluate(() => window.dispatchEvent(new Event('focus')))],
  ['a message from the other tab', (page) => page.evaluate(() => {
    const channel = new BroadcastChannel('tankpulse-account-change');
    channel.postMessage(null);
    channel.close();
  })],
]) {
  test(`an account changed in another tab replaces the previous profile after ${trigger}`, async ({ app, seed, open }) => {
    const { page, other, swap } = await switchedAccount({ app, seed, open });
    // The counters of the new account cannot be read: the old ones must not stay instead.
    await page.route('**/api/me/social/summary', (route) => route.fulfill({ status: 503, json: { error: 'unavailable' } }));
    await swap();
    await notify(page);
    await expect(page.locator('.friends-panel')).toContainText('Поки немає друзів');
    await expect(page.getByText('Birch', { exact: true })).toHaveCount(0);
    await expect(accountName(page)).toHaveText('Профіль без імені');
    await expect(shownNumbers(page)).toHaveCount(0);
    // The new account can act at once: its own CSRF token is in use.
    await openFriendsTab(page, 'find');
    await page.getByLabel('Хто може знайти мене', { exact: true }).selectOption('hidden');
    await page.getByRole('button', { name: 'Зберегти', exact: true }).click();
    await expect(page.locator('.friends-feedback')).toHaveText('Налаштування збережено');
    expect(app.db.prepare('SELECT discoverability FROM user_social_settings WHERE user_id = ?').get(other.userId).discoverability).toBe('hidden');
  });
}

for (const [trigger, notice] of [
  ['returning to the window', (page) => page.evaluate(() => window.dispatchEvent(new Event('focus')))],
  // Any key after five minutes extends the session; the old CSRF token is refused then.
  ['a refused session refresh', async (page) => {
    await page.evaluate(() => { const { now } = Date; Date.now = () => now() + 6 * 60_000; });
    await page.locator('input[name="display_name"]').press('Shift');
  }],
]) {
  test(`the settings of the previous profile cannot be saved for the new one after ${trigger}`, async ({ app, seed, open }) => {
    const { page, other, swap } = await switchedAccount({ app, seed, open });
    await page.goto('/#/me/settings');
    const name = page.locator('input[name="display_name"]');
    await expect(name).toHaveValue('Aster');
    await swap();
    await notice(page);
    await expect(name).toHaveValue('');
    await expect(shownNumbers(page)).toHaveCount(0);
    await name.fill('Dahlia');
    await page.getByRole('button', { name: 'Зберегти профіль' }).click();
    await expect(page.getByText('Зміни збережено.')).toBeVisible();
    expect(app.db.prepare('SELECT display_name FROM user_profiles WHERE user_id = ?').get(other.userId).display_name).toBe('Dahlia');
  });
}

test('window focus keeps an unsaved form of the same profile', async ({ seed, open }) => {
  const { page } = await player(seed, open, 'Aster');
  await page.goto('/#/me/settings');
  const name = page.locator('input[name="display_name"]');
  await name.fill('Aster Two');
  const focus = async () => {
    const checked = page.waitForResponse('**/api/auth/session');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await (await checked).finished();
    await page.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 100); }));
    await expect(name).toHaveValue('Aster Two');
  };
  await focus();
  await page.route('**/api/auth/session', (route) => route.fulfill({ status: 503, json: { error: 'unavailable' } }));
  await focus();
  await expectSignedIn(page);
});

test('an ended session leaves no counter of the previous profile on the sign-in page', async ({ app, seed, open }) => {
  const { page } = await switchedAccount({ app, seed, open });
  await page.context().clearCookies();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page).toHaveURL(/#\/auth\/login$/);
  await expectSignedOut(page);
  await expect(shownRequestMarks(page).or(bell(page))).toHaveCount(0);
});

test('requests can be closed after the profile name was cleared', async ({ seed, open }) => {
  const { page } = await player(seed, open, 'Aster');
  expect((await apiSend(page, 'PATCH', '/api/me/profile', { display_name: null })).status).toBe(200);
  await openFriendsTab(page, 'find');
  await expect(page.getByLabel('Хто може знайти мене', { exact: true })).toHaveValue('search');
  await page.getByLabel('Хто може надсилати запити', { exact: true }).selectOption('nobody');
  await page.getByRole('button', { name: 'Зберегти', exact: true }).click();
  await expect(page.locator('.friends-feedback')).toHaveText('Налаштування збережено');
  expect((await apiGet(page, '/api/me/social/settings')).body.request_policy).toBe('nobody');
});

// --- look and motion (Phase 06.8) -------------------------------------------------------------

const frames = (page) => page.evaluate(() => new Promise((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(resolve));
}));
async function backgroundRefresh(page, path = '/api/me/friends') {
  const answers = [path, '/api/me/social/summary'].map((expected) =>
    page.waitForResponse((response) => new URL(response.url()).pathname === expected).then((response) => response.finished()));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await Promise.all(answers);
  await frames(page);
}
// Stretches animations, so that a test acts in the middle of one without guessing the time.
async function slowMotion(page, rate = 0.03) {
  const session = await page.context().newCDPSession(page);
  await session.send('Animation.enable');
  await session.send('Animation.setPlaybackRate', { playbackRate: rate });
}

// Keeps the code away from the clipboard of the computer that runs the tests.
const fakeClipboard = (page) => page.evaluate(() => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => { window.copied = text; } } });
});

// The first player with the others as friends or as senders of incoming requests.
async function company(seed, open, { friends = [], incoming = [] }) {
  const { page, user } = await player(seed, open, 'Aster');
  const others = {};
  for (const name of [...friends, ...incoming]) {
    const other = await player(seed, open, name);
    others[name] = other;
    expect((await apiSend(other.page, 'POST', '/api/me/friend-requests', { to: user.publicId })).status).toBe(201);
    if (friends.includes(name)) {
      expect((await apiSend(page, 'POST', `/api/me/friend-requests/${other.user.publicId}/accept`, {})).status).toBe(200);
    }
  }
  await recordMotion(page);
  await page.reload();
  return { page, user, others };
}

test('a background refresh moves only what has changed', async ({ seed, open }) => {
  const { page, user, others } = await company(seed, open, { friends: ['Birch'] });
  await expect(more(page, 'Birch')).toBeVisible();
  await still(page);
  // The section did come in with motion, so the recorder sees it.
  expect(await page.evaluate(() => window.takeMotion().length)).toBeGreaterThan(0);

  await backgroundRefresh(page);
  await setHidden(page, true);
  await setHidden(page, false);
  await expect(page.locator('.me-view')).toBeVisible();
  await backgroundRefresh(page);
  expect(await page.evaluate(() => window.takeMotion())).toEqual([]);

  const { page: c, user: cedar } = await player(seed, open, 'Cedar');
  expect((await apiSend(c, 'POST', '/api/me/friend-requests', { to: user.publicId })).status).toBe(201);
  expect((await apiSend(page, 'POST', `/api/me/friend-requests/${cedar.publicId}/accept`, {})).status).toBe(200);
  await backgroundRefresh(page);
  await expect(more(page, 'Cedar')).toBeVisible();
  await still(page);
  const entered = (await page.evaluate(() => window.takeMotion())).filter(({ frames: [first] }) => first.opacity === 0);
  expect(entered).toHaveLength(1);
  expect(entered[0].text).toContain('Cedar');

  // An empty list stays still too.
  for (const { page: peer } of [others.Birch, { page: c }]) {
    expect((await apiSend(peer, 'DELETE', `/api/me/friends/${user.publicId}`)).status).toBe(204);
  }
  await backgroundRefresh(page);
  await expect(page.locator('.friends-panel')).toContainText('Поки немає друзів');
  await still(page);
  await page.evaluate(() => window.takeMotion());
  await backgroundRefresh(page);
  expect(await page.evaluate(() => window.takeMotion())).toEqual([]);
});

test('an answered request leaves without holding the next action', async ({ seed, open }) => {
  const { page } = await company(seed, open, { incoming: ['Birch', 'Cedar'] });
  await expect(friendsTab(page, 'requests')).toContainText('2');
  await still(page);
  await slowMotion(page);
  await openFriendsTab(page, 'requests');
  await expect(page.locator('.friends-person')).toHaveCount(2);
  const [gone, stays] = await page.locator('.friends-person b').allTextContents();
  const accept = action(page, 'Прийняти', gone);
  // The rows are still coming in: a forced click does not wait for them to settle.
  expect(await page.locator('.friends-person').first().evaluate((row) => row.getAnimations().length)).toBe(1);
  await accept.click({ force: true });
  await expect(page.locator('.friends-feedback')).toHaveText('Додано в друзі');
  const ghost = page.locator('.friends-ghost');
  await expect(ghost).toHaveCount(1);
  await expect(ghost).toContainText(gone);
  await expect(ghost).toHaveAttribute('aria-hidden', 'true');
  await expect(ghost.locator('button, summary, a, [tabindex], [id]')).toHaveCount(0);
  await expect(page.locator('.friends-person')).toHaveCount(1);
  await expect(page.locator('.friends-person')).toBeFocused();
  await expect(friendsTab(page, 'requests')).toContainText('1');
  await expect(action(page, 'Відхилити', stays)).toBeEnabled();
  expect(await fits(page)).toBe(true);
  // An immediate refresh neither brings the person back nor takes the focus.
  await backgroundRefresh(page, '/api/me/friend-requests');
  await expect(accept).toHaveCount(0);
  await expect(page.locator('.friends-person')).toBeFocused();
  await expect(ghost).toHaveCount(1);
  // The next answer and the next tab do not wait for the picture of the first person.
  await action(page, 'Відхилити', stays).click({ force: true });
  await expect(page.locator('.friends-feedback')).toHaveText('Запит прибрано');
  await friendsTab(page, 'blocks').click({ force: true });
  await friendsTab(page, 'find').click({ force: true });
  await friendsTab(page, 'friends').click({ force: true });
  await expect(more(page, gone)).toBeVisible();
  await expectFriendsTab(page, 'friends');
  await expect(friendsTab(page, 'friends')).toBeFocused();
  await expect(page.locator('.friends-find, .friends-ghost')).toHaveCount(0);
});

test('a double click answers one person only', async ({ seed, open }) => {
  const { page } = await company(seed, open, { incoming: ['Birch', 'Cedar'] });
  await requests(page, 'Вхідні');
  await expect(page.locator('.friends-person')).toHaveCount(2);
  await still(page);
  // From the top: a page scrolled to its end moves when the row that leaves makes it shorter.
  await page.evaluate(() => window.scrollTo(0, 0));
  const first = page.locator('.friends-person').first();
  const box = await first.getByRole('button', { name: /^Прийняти/ }).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.locator('.friends-person')).toHaveCount(1);
  await still(page);
  // The other person is now under the pointer and gets the second half of the double click.
  const next = await first.getByRole('button', { name: /^Прийняти/ }).boundingBox();
  expect(next).toEqual(box);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await expect(first.getByRole('button', { name: /^Прийняти/ })).toBeEnabled();
  expect((await apiGet(page, '/api/me/friend-requests?direction=incoming')).body.requests).toHaveLength(1);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.locator('.friends-panel')).toContainText('Немає вхідних запитів');
  expect((await apiGet(page, '/api/me/friends')).body.friends).toHaveLength(2);
});

test('focus goes to the next person after one leaves, then to the heading', async ({ seed, open }) => {
  const { page } = await company(seed, open, { friends: ['Birch', 'Cedar'] });
  const people = page.locator('.friends-person');
  await expect(people).toHaveCount(2);
  const [gone, stays] = await people.locator('b').allTextContents();
  await more(page, gone).press('Enter');
  await action(page, 'Видалити', gone).press('Enter');
  await page.getByRole('button', { name: 'Підтвердити', exact: true }).press('Enter');
  await expect(people).toHaveCount(1);
  await expect(people).toBeFocused();
  await expect(people).toContainText(stays);
  await still(page);
  await expect(people).toBeFocused();
  await more(page, stays).press('Enter');
  await action(page, 'Видалити', stays).press('Enter');
  await page.getByRole('button', { name: 'Підтвердити', exact: true }).press('Enter');
  await expect(page.locator('#friends-heading')).toBeFocused();
  await expect(page.locator('.friends-ghost')).toHaveCount(0);
});

test('with reduced motion nothing moves and everything still works', async ({ seed, open }) => {
  const { page } = await company(seed, open, { friends: ['Birch'], incoming: ['Cedar'] });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await fakeClipboard(page);
  await expect(more(page, 'Birch')).toBeVisible();
  await requests(page, 'Вхідні');
  await action(page, 'Прийняти', 'Cedar').click();
  await expect(page.locator('.friends-panel')).toContainText('Немає вхідних запитів');
  await openFriendsTab(page, 'friends');
  await expect(page.locator('.friends-person')).toHaveCount(2);
  // Friends made in the same second come in any order, and focus goes to the row that follows.
  const first = await page.locator('.friends-person b').first().textContent();
  await more(page, first).click();
  await action(page, 'Видалити', first).click();
  await confirm(page);
  await expect(page.locator('.friends-person')).toHaveCount(1);
  await expect(page.locator('.friends-person')).toBeFocused();
  await openFriendsTab(page, 'find');
  await page.getByRole('button', { name: 'Копіювати', exact: true }).click();
  await expect(page.locator('.friends-feedback')).toHaveText('Код скопійовано');
  await page.getByRole('button', { name: 'Новий код', exact: true }).click();
  await confirm(page);
  await expect(page.locator('.friends-feedback')).toHaveText('Код оновлено');
  expect(await page.evaluate(() => window.takeMotion())).toEqual([]);
  await still(page);
});

test('copying the code answers on the button and keeps its name and focus', async ({ seed, open }) => {
  const { page, code } = await player(seed, open, 'Aster');
  await fakeClipboard(page);
  await openFriendsTab(page, 'find');
  const copy = page.getByRole('button', { name: 'Копіювати', exact: true });
  await copy.click();
  await expect(copy).toHaveClass(/friends-copied/);
  await expect(copy).toBeFocused();
  await expect(page.locator('.friends-feedback')).toHaveText('Код скопійовано');
  expect(await page.evaluate(() => window.copied) === code).toBe(true);
  await expect(copy).not.toHaveClass(/friends-copied/);
  await expect(copy).toBeFocused();
});

test('every state fits 1440, 390 and 320 px and an open menu is above the next rows', async ({ seed, open }) => {
  const { page } = await company(seed, open, { friends: ['Birch', 'Cedar', 'Dahlia'], incoming: ['W'.repeat(32)] });
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await openFriendsTab(page, 'friends');
    await expect(page.locator('.friends-person')).toHaveCount(3);
    expect(await fits(page), `list at ${width}`).toBe(true);
    const name = await page.locator('.friends-person b').first().textContent();
    await more(page, name).click();
    const item = action(page, 'Заблокувати', name);
    await expect(item).toBeVisible();
    await still(page);
    expect(await item.evaluate((button) => {
      const box = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }), `menu at ${width}`).toBe(true);
    expect(await fits(page), `menu at ${width}`).toBe(true);
    await item.click();
    await expect(page.getByRole('button', { name: 'Підтвердити', exact: true })).toBeFocused();
    expect(await fits(page), `confirmation at ${width}`).toBe(true);
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    await requests(page, 'Вхідні');
    await expect(page.locator('.friends-person')).toHaveCount(1);
    expect(await fits(page), `requests at ${width}`).toBe(true);
    await requests(page, 'Вихідні');
    await expect(page.locator('.friends-panel')).toContainText('Немає вихідних запитів');
    expect(await fits(page), `empty at ${width}`).toBe(true);
    await search(page, 'Birch');
    await expect(page.locator('.friends-person')).toHaveCount(1);
    await page.getByRole('button', { name: 'Новий код', exact: true }).click();
    expect(await fits(page), `search at ${width}`).toBe(true);
    await openFriendsTab(page, 'blocks');
    await expect(page.locator('.friends-panel')).toContainText('Немає заблокованих профілів');
    expect(await fits(page), `blocks at ${width}`).toBe(true);
  }
});

test('changes whose answer is lost are settled by reading again', async ({ app, seed, open }) => {
  const { page, user } = await player(seed, open, 'Aster');
  const { user: birch } = await player(seed, open, 'Birch');
  befriend(app, user, birch);
  await page.reload();
  const lose = async (route) => { await route.fetch(); await route.abort('connectionreset'); };
  const alert = page.locator('.friends-panel').getByRole('alert');
  await routeOnce(page, '**/api/me/friends/*', lose);
  await more(page, 'Birch').click();
  await action(page, 'Видалити', 'Birch').click();
  await confirm(page);
  await expect(more(page, 'Birch')).toHaveCount(0);
  await expect(alert).toHaveCount(0);

  await openFriendsTab(page, 'find');
  await page.getByLabel('Хто може надсилати запити').selectOption('nobody');
  await page.route('**/api/me/social/settings', (r) => (r.request().method() === 'PATCH' ? lose(r) : r.fallback()));
  await page.getByRole('button', { name: 'Зберегти', exact: true }).click();
  await expect(page.locator('.friends-feedback')).toHaveText('Налаштування збережено');
  await expect(alert).toHaveCount(0);

  const code = (await apiGet(page, '/api/me/social/settings')).body.friend_code;
  await routeOnce(page, '**/api/me/social/friend-code/rotate', lose);
  await page.locator('[data-friends-rotate=ask]').click();
  await page.locator('[data-friends-rotate=confirm]').click();
  await expect(page.locator('.friends-feedback')).not.toHaveText('');
  const now = (await apiGet(page, '/api/me/social/settings')).body.friend_code;
  expect(now).not.toBe(code);
  await expect(page.locator('[data-friends-code]')).toContainText(now);
  await expect(alert).toHaveCount(0);
});

test('a block goes on when the section is left at once', async ({ app, seed, open }) => {
  const { page, user } = await player(seed, open, 'Aster');
  const { user: birch } = await player(seed, open, 'Birch');
  befriend(app, user, birch);
  await page.reload();
  let release;
  const held = new Promise((done) => { release = done; });
  await page.route('**/api/me/blocks/*', async (r) => { await held; await r.continue().catch(() => {}); });
  const asked = page.waitForRequest('**/api/me/blocks/*');
  await more(page, 'Birch').click();
  await action(page, 'Заблокувати', 'Birch').click();
  await confirm(page);
  await asked;
  await openSection(page, 'ratings');
  await expect(page.locator('.ratings-panel')).toBeVisible();
  release();
  await expect.poll(() => count(app, 'SELECT count(*) AS n FROM user_blocks')).toBe(1);
});

test('a lost block of a request that has gone meanwhile keeps the problem, a held Enter confirms nothing', async ({ app, seed, open }) => {
  const { page, user } = await player(seed, open, 'Aster');
  const { page: birch } = await player(seed, open, 'Birch');
  expect((await apiSend(birch, 'POST', '/api/me/friend-requests', { to: user.publicId })).status).toBe(201);
  await page.reload();
  await requests(page, 'Вхідні');
  let blocks = 0;
  await page.route('**/api/me/blocks/*', async (request) => {
    blocks++;
    // Not blocked: the request is taken back while the answer is on its way.
    expect((await apiSend(birch, 'DELETE', `/api/me/friend-requests/${user.publicId}`)).status).toBeLessThan(300);
    await request.fulfill({ status: 503, json: { error: 'unavailable' } });
  });
  await more(page, 'Birch').click();
  await holdEnter(page, action(page, 'Заблокувати', 'Birch'));
  await expect(page.getByRole('button', { name: 'Підтвердити', exact: true })).toBeFocused();
  expect(blocks).toBe(0);
  await readAll(page, RELATION_LISTS, () => confirm(page));
  await expect(page.locator('.friends-panel')).toContainText('Немає вхідних запитів');
  await expect(page.locator('.friends-panel').getByRole('alert')).toBeVisible();
  await expect(page.locator('.friends-feedback')).toBeEmpty();
  expect(count(app, 'SELECT count(*) n FROM user_blocks')).toBe(0);
});

test('the tabs show no old number when the counters cannot be read after an action', async ({ app, seed, open }) => {
  const { page, user } = await player(seed, open, 'Aster');
  const { page: birch } = await player(seed, open, 'Birch');
  expect((await apiSend(birch, 'POST', '/api/me/friend-requests', { to: user.publicId })).status).toBe(201);
  await page.reload();
  await expect(friendsTabNumber(page, 'requests')).toHaveText('1');
  await requests(page, 'Вхідні');
  await page.route('**/api/me/social/summary', (route) => route.fulfill({ status: 503, json: { error: 'unavailable' } }));
  await action(page, 'Прийняти', 'Birch').click();
  await expect(page.locator('.friends-feedback')).toHaveText('Додано в друзі');
  await expect(friendsTabNumber(page, 'requests')).toBeHidden();
  await expect(friendsTabNumber(page, 'friends')).toBeHidden();
  await expect(friendsNumber(page)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Вхідні', exact: true })).toBeVisible();
});

test('a return to the window during the failing reading after an action leaves no old number either', async ({ app, seed, open }) => {
  const { page, user } = await player(seed, open, 'Aster');
  const { page: birch } = await player(seed, open, 'Birch');
  expect((await apiSend(birch, 'POST', '/api/me/friend-requests', { to: user.publicId })).status).toBe(201);
  await page.reload();
  await expect(friendsTabNumber(page, 'requests')).toHaveText('1');
  await requests(page, 'Вхідні');
  const held = [];
  let open503 = false;
  await page.route('**/api/me/social/summary', (route) => {
    const fail = () => route.fulfill({ status: 503, json: { error: 'unavailable' } });
    if (open503) return fail();
    held.push(fail);
  });
  await action(page, 'Прийняти', 'Birch').click();
  await expect(page.locator('.friends-feedback')).toHaveText('Додано в друзі');
  await expect.poll(() => held.length).toBe(1);
  await setHidden(page, true);
  await setHidden(page, false);
  await expect(page.locator('.me-view')).not.toHaveAttribute('inert');
  open503 = true;
  await held[0]();
  await expect(friendsTabNumber(page, 'requests')).toBeHidden();
});
