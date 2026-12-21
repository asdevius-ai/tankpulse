// Collection pause and resume (ADR-005, ADR-012) with a poll against the game-world double.
// The race between a pause and a running poll is covered on workerd in tests/user-races.mjs.
import { test, expect } from './fixtures.mjs';
import { count, gameCard, apiPost } from './support/helpers.mjs';

const toast = (page) => page.locator('#toasts .toast').last();
const records = (app, id) => count(app, 'SELECT count(*) n FROM records WHERE account_id=?', id);
const state = (app, id) => app.db.prepare('SELECT paused_at, pause_reason FROM player_state WHERE account_id=?').get(id);
const baseline = (app, id) => app.db.prepare('SELECT random_battles r FROM players WHERE account_id=?').get(id).r;

test('manual pause stops one game only, resume takes a new baseline and recovers nothing', async ({ app, seed, open }) => {
  const a = await open(await seed({ google: 'g-owner', games: [900, 901] }));
  await app.world.poll(); // first poll: baselines, no records
  expect(records(app, 900) + records(app, 901)).toBe(0);
  app.world.play(900);
  await app.world.poll();
  expect(records(app, 900)).toBe(1);

  await a.page.goto('/#/me/games');
  await expect(gameCard(a.page, 'P900').getByText('Збір статистики увімкнено')).toBeVisible();
  await gameCard(a.page, 'P900').getByRole('button', { name: 'Призупинити збір' }).click();
  await expect(toast(a.page)).toHaveText('Збір призупинено.');
  expect(a.context.dialogs.at(-1)).toContain('не потраплять в історію');
  await expect(gameCard(a.page, 'P900').getByText('Збір на паузі')).toBeVisible();
  await expect(gameCard(a.page, 'P901').getByText('Збір статистики увімкнено')).toBeVisible();
  expect(state(app, 900)).toMatchObject({ pause_reason: 'manual' });
  expect(state(app, 901)).toMatchObject({ paused_at: null });

  // Battles during the pause: the paused game records nothing, the other one is unaffected.
  app.world.play(900);
  app.world.play(900);
  app.world.play(901);
  await app.world.poll();
  expect(records(app, 900)).toBe(1);
  expect(records(app, 901)).toBe(1);

  await gameCard(a.page, 'P900').getByRole('button', { name: 'Відновити збір' }).click();
  await expect(toast(a.page)).toHaveText('Збір відновлено.');
  expect(baseline(app, 900)).toBeNull(); // a new baseline is due, not a catch-up
  await app.world.poll();
  expect(baseline(app, 900)).not.toBeNull();
  expect(records(app, 900)).toBe(1); // the two paused battles never appear
  app.world.play(900);
  await app.world.poll();
  expect(records(app, 900)).toBe(2);
  // The new battle stands alone: it was not merged with the paused ones.
  expect(app.db.prepare('SELECT max(battles) b FROM records WHERE account_id=900').get().b).toBe(1);
});

test('unlink pauses collection with the system reason', async ({ app, seed, open }) => {
  const a = await open(await seed({ google: 'g-owner', games: [910] }));
  await app.world.poll();
  await a.page.goto('/#/me/games');
  await gameCard(a.page, 'P910').getByRole('button', { name: 'Від’єднати' }).click();
  await expect(toast(a.page)).toHaveText('Акаунт від’єднано.');
  expect(state(app, 910)).toMatchObject({ pause_reason: 'unlinked' });
  app.world.play(910);
  await app.world.poll();
  expect(records(app, 910)).toBe(0);
  expect((await apiPost(a.page, '/api/auth/games/pause', { region: 'eu', account_id: 910 })).status).toBe(404);
});

test('a manual pause survives unlink and re-linking, a system pause does not', async ({ app, seed, open }) => {
  const a = await open(await seed({ google: 'g-owner', games: [920, 921] }));
  await app.world.poll();
  await a.page.goto('/#/me/games');
  await gameCard(a.page, 'P920').getByRole('button', { name: 'Призупинити збір' }).click();
  await expect(gameCard(a.page, 'P920').getByText('Збір на паузі')).toBeVisible();
  for (const nick of ['P920', 'P921']) {
    await gameCard(a.page, nick).getByRole('button', { name: 'Від’єднати' }).click();
    await expect(toast(a.page).last()).toHaveText('Акаунт від’єднано.');
    await a.page.goto('/#/me/games');
  }
  // Link both back through WG sign-in links.
  for (const id of [920, 921]) {
    app.state.wgAccount = id;
    app.state.nickname = 'P' + id;
    await a.page.goto('/#/me/games');
    await a.page.getByRole('button', { name: 'Додати WG-акаунт' }).first().click();
    await a.page.waitForURL(/#\/auth\/result\//);
    await expect(a.page.locator('.auth .note')).toHaveText('Спосіб входу додано до профілю.');
  }
  await a.page.goto('/#/me/games');
  await expect(gameCard(a.page, 'P920').getByText('Збір на паузі')).toBeVisible();
  expect(state(app, 920)).toMatchObject({ pause_reason: 'manual' });
  expect(state(app, 921)).toMatchObject({ paused_at: null });
  expect(count(app, 'SELECT count(*) n FROM game_accounts')).toBe(2);
});
