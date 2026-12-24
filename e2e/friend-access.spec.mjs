// Phase 07.2: what one person opens in the settings form is what a friend's session can read, and
// nothing after it is closed. The friend asks the API; the page is in friend-page and friend-history.
import { test, expect } from './fixtures.mjs';
import { addRecord, apiGet, apiSend } from './support/helpers.mjs';

const ROWS = { Профіль: true, 'Ігрові акаунти': true, Статистика: true, 'Історія боїв': true, 'Деталі боїв': false, Друзі: true, Нагороди: true, Рейтинги: false };

test('the settings form opens six categories to a friend and closes them again', async ({ app, seed, open }) => {
  const bob = await seed({ google: 'g-access-bob', games: [985] });
  const alice = await open(await seed({ google: 'g-access-alice' }));
  const stranger = await open(await seed({ google: 'g-access-stranger' }));
  const { page } = await open(bob);
  addRecord(app, 985);
  const aliceId = (await apiSend(alice.page, 'POST', '/api/me/people/lookup', { code: (await apiGet(alice.page, '/api/me/social/settings')).body.friend_code })).body.person.public_id;
  expect((await apiSend(alice.page, 'PATCH', '/api/me/profile', { display_name: 'Alice' })).status).toBe(200);
  expect((await apiSend(page, 'PATCH', '/api/me/profile', { display_name: 'Bob', bio: 'Synthetic bio' })).status).toBe(200);
  expect((await apiSend(alice.page, 'POST', '/api/me/friend-requests', { to: bob.publicId })).status).toBe(201);
  expect((await apiSend(page, 'POST', `/api/me/friend-requests/${aliceId}/accept`, {})).status).toBe(200);
  const seen = async () => {
    const { status, body } = await apiGet(alice.page, '/api/me/social/friends/' + bob.publicId);
    expect(status).toBe(200);
    return [body.bio, body.games && body.games[0].name, body.stats && body.stats.d30.battles, body.friends];
  };
  const history = async () => {
    const { status, body } = await apiGet(alice.page, `/api/me/social/friends/${bob.publicId}/battles`);
    expect(status).toBe(200);
    return body.items.length;
  };
  const inRating = async () => (await apiGet(alice.page, '/api/me/ratings/friends')).body.rows.map((r) => r.person.name);
  expect(await seen()).toEqual([null, null, null, null]);
  expect(await inRating()).toEqual(['Alice']);
  expect(await history()).toBe(0);

  await page.goto('/#/me/settings');
  const form = page.locator('[data-privacy]');
  const choice = (name) => form.getByRole('radiogroup', { name, exact: true });
  for (const [name, friends] of Object.entries(ROWS)) {
    await expect(choice(name).getByLabel('Лише я')).toBeChecked();
    await expect(choice(name).getByRole('radio')).toHaveCount(friends ? 2 : 1);
  }
  const save = async () => {
    await form.getByRole('button', { name: 'Зберегти приватність' }).click();
    await expect(form.getByRole('status')).toHaveText('Зміни збережено.');
  };
  for (const [name, friends] of Object.entries(ROWS)) if (friends) await choice(name).getByLabel('Друзі').check();
  await save();
  // Bob's only friend is Alice, who is not shown to herself: an empty list looks like a closed one.
  expect(await seen()).toEqual(['Synthetic bio', 'P985', 1, null]);
  expect(await inRating()).toEqual(['Alice', 'Bob']);
  expect(await history()).toBe(1);
  expect((await apiGet(stranger.page, '/api/me/social/friends/' + bob.publicId)).status).toBe(404);
  expect((await apiGet((await open()).page, '/api/me/social/friends/' + bob.publicId)).status).toBe(401);

  // A tab left open does not open again what another one closed: only the changed row is sent.
  const other = await page.context().newPage();
  await other.goto('/#/me/settings');
  const row = (name) => other.locator('[data-privacy]').getByRole('radiogroup', { name, exact: true });
  await expect(row('Статистика').getByLabel('Друзі')).toBeChecked();
  expect((await apiSend(page, 'PATCH', '/api/me/privacy', { stats: 'private' })).status).toBe(200);
  await row('Профіль').getByLabel('Лише я').check();
  await other.getByRole('button', { name: 'Зберегти приватність' }).click();
  await expect(other.locator('[data-privacy]').getByRole('status')).toHaveText('Зміни збережено. Рівні тим часом змінилися, показано нові.');
  await expect(row('Статистика').getByLabel('Лише я')).toBeChecked();
  expect(await seen()).toEqual([null, 'P985', null, null]);
  // Saving without a change sends nothing and shows what is true now.
  expect((await apiSend(page, 'PATCH', '/api/me/privacy', { stats: 'friends', profile: 'friends' })).status).toBe(200);
  await other.getByRole('button', { name: 'Зберегти приватність' }).click();
  await expect(other.locator('[data-privacy]').getByRole('status')).toHaveText('Рівні тим часом змінилися, показано нові.');
  await expect(row('Статистика').getByLabel('Друзі')).toBeChecked();
  expect(await seen()).toEqual(['Synthetic bio', 'P985', 1, null]);
  await other.close();

  await page.reload();
  for (const [name, friends] of Object.entries(ROWS)) await expect(choice(name).getByLabel(friends ? 'Друзі' : 'Лише я')).toBeChecked();
  await choice('Статистика').getByLabel('Лише я').check();
  await choice('Історія боїв').getByLabel('Лише я').check();
  await choice('Профіль').getByLabel('Лише я').check();
  await save();
  expect(await seen()).toEqual([null, 'P985', null, null]);
  expect(await inRating()).toEqual(['Alice']);
  expect(await history()).toBe(0);
  expect((await apiSend(page, 'DELETE', '/api/me/friends/' + aliceId)).status).toBe(204);
  expect((await apiGet(alice.page, '/api/me/social/friends/' + bob.publicId)).status).toBe(404);
});

// Taking part in the rating of all players has its own button and text in the rating (07.6). The form
// shows the row like the other closed ones and never switches it on, also from an older page.
test('the settings form cannot join the rating of all players, only leave it', async ({ seed, open }) => {
  const { page } = await open(await seed({ google: 'g-board', games: [986] }));
  expect((await apiSend(page, 'PATCH', '/api/me/profile', { display_name: 'Board' })).status).toBe(200);
  const joined = async () => (await apiGet(page, '/api/me/ratings/global')).body.joined;
  const sent = [];
  page.on('request', (r) => { if (r.method() === 'PATCH' && r.url().endsWith('/api/me/privacy')) sent.push(r.postDataJSON()); });
  await page.goto('/#/me/settings');
  const form = page.locator('[data-privacy]');
  const choice = (name) => form.getByRole('radiogroup', { name, exact: true });
  const save = async (text) => {
    await form.getByRole('button', { name: 'Зберегти приватність' }).click();
    await expect(form.getByRole('status')).toHaveText(text);
  };
  await expect(choice('Рейтинги').getByRole('radio')).toHaveCount(1);
  await expect(choice('Рейтинги').getByLabel('Лише я')).toBeChecked();
  // Everything the form can open is opened: the rating of all players is not among it.
  for (const group of await form.getByRole('radiogroup').all()) await group.getByRole('radio').last().check();
  await save('Зміни збережено.');
  expect(sent.pop()).toEqual({ profile: 'friends', games: 'friends', stats: 'friends', battles: 'friends', friends: 'friends', achievements: 'friends' });
  expect(await joined()).toBe(false);

  // Joined through the API: the form leaves it alone when another row is saved, and can end it.
  expect((await apiSend(page, 'PATCH', '/api/me/privacy', { leaderboard: 'public' })).status).toBe(200);
  expect(await joined()).toBe(true);
  await page.reload();
  await expect(choice('Статистика').getByLabel('Друзі')).toBeChecked();
  await expect(choice('Рейтинги').getByRole('radio')).toHaveCount(2);
  await expect(choice('Рейтинги').getByLabel('Усі', { exact: true })).toBeChecked();
  await expect(choice('Рейтинги').getByLabel('Лише я')).not.toBeChecked();
  sent.length = 0;
  await choice('Друзі').getByLabel('Лише я').check();
  await save('Зміни збережено.');
  expect(sent).toEqual([{ friends: 'private' }]);
  expect(await joined()).toBe(true);
  await choice('Рейтинги').getByLabel('Лише я').check();
  await save('Зміни збережено. Вас прибрано з рейтингу всіх гравців.');
  expect(sent.pop()).toEqual({ leaderboard: 'private' });
  expect(await joined()).toBe(false);
  await expect(choice('Рейтинги').getByRole('radio')).toHaveCount(1);
});
