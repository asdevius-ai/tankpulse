import { deflateSync } from 'node:zlib';
import { test, expect } from './fixtures.mjs';
import { addRecord, age, gameCard, RECENT_PLUS } from './support/helpers.mjs';

test('settings save a profile and avatar, preserve text, and keep two browser profiles separate', async ({ app, seed, open }) => {
  const first = await open(await seed({ google: 'g-first' }));
  const second = await open(await seed({ google: 'g-second' }));
  await first.page.goto('/#/me/settings');
  await first.page.getByLabel('Ім’я').fill('Командир & Аналітик');
  await first.page.getByLabel('Короткий опис').fill('Перша сесія');
  await first.page.getByRole('radio', { name: 'Аватар 4', exact: true }).check();
  await first.page.getByRole('button', { name: 'Зберегти профіль' }).click();
  await expect(first.page.getByRole('heading', { name: 'Командир & Аналітик', exact: true })).toBeVisible();
  const privacy = first.page.locator('[data-privacy]');
  await privacy.getByRole('radiogroup', { name: 'Статистика' }).getByLabel('Друзі').check();
  await privacy.getByRole('button', { name: 'Зберегти приватність' }).click();
  await expect(privacy.getByRole('status')).toHaveText('Зміни збережено.');
  await first.page.reload();
  await expect(privacy.getByRole('radiogroup', { name: 'Статистика' }).getByLabel('Друзі')).toBeChecked();
  await expect(first.page.getByRole('radio', { name: 'Аватар 4', exact: true })).toBeChecked();
  await first.page.getByLabel('Ім’я').fill('а'.repeat(33));
  await first.page.getByRole('button', { name: 'Зберегти профіль' }).click();
  await expect(first.page.locator('[data-profile]').getByRole('status')).toContainText('32 символів');
  await first.page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(first.page.locator('.me-view')).toBeHidden();
  await first.page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(first.page.locator('.me-view')).toBeVisible();
  await expect(first.page.getByLabel('Ім’я')).toHaveValue('а'.repeat(33));
  await second.page.goto('/#/me/settings');
  await expect(second.page.getByLabel('Ім’я')).toHaveValue('');
  await expect(second.page.locator('[data-privacy]').getByRole('radiogroup', { name: 'Статистика' }).getByLabel('Лише я')).toBeChecked();
  await second.page.getByRole('link', { name: 'Огляд' }).click();
  await expect(second.page.getByText('Прив’яжіть WG-акаунт')).toBeVisible();
});

test('history paginates sorted and filtered server results; game navigation survives reload and back', async ({ app, seed, open }) => {
  const a = await open(await seed({ google: 'g-a', games: [990, 991] }));
  const b = await open(await seed({ google: 'g-b', games: [992] }));
  const now = Math.floor(Date.now() / 1000);
  for (let i = 0; i < 30; i++) addRecord(app, 990, now - 900 - i);
  app.db.prepare('UPDATE records SET damage=12345 WHERE account_id=990 AND ts=?').run(now - 929);
  addRecord(app, 991);
  app.db.prepare('UPDATE records SET damage=8877 WHERE account_id=991').run();
  const detail = deflateSync(JSON.stringify({ normalized: {
    battle: { map: { display: 'Синтетична карта' } }, tank: { short_name: 'Тестовий танк' }, me: { assist_radio: 20 },
  } }));
  const epoch = app.db.prepare('SELECT id FROM game_ownership_epochs WHERE account_id=990').get().id;
  app.db.prepare("UPDATE records SET epoch_id=?,source='mod',arena_unique_id='411' WHERE account_id=990 AND ts=?").run(epoch, now - 929);
  app.db.prepare("INSERT INTO mod_battles(arena_unique_id,account_id,ts,received_at,summary,detail,epoch_id) VALUES ('411',990,?,?,'{}',?,?)")
    .run(now - 929, now, detail, epoch);
  await a.page.goto('/#/me/battles/990');
  await expect(a.page.locator('.me-battle')).toHaveCount(25);
  await a.page.getByRole('button', { name: 'Показати ще' }).click();
  await expect(a.page.locator('.me-battle')).toHaveCount(30);
  await a.page.locator('.me-bhead').getByRole('button', { name: 'Шкода' }).click();
  const first = a.page.locator('.me-battle').first();
  await expect(first.locator('.c-d')).toContainText(/12\s345/);
  await first.getByRole('button', { name: 'Деталі' }).click();
  await expect(a.page.getByRole('dialog')).toContainText('Синтетична карта');
  await a.page.keyboard.press('Escape');
  await expect(first.getByRole('button', { name: 'Деталі' })).toBeFocused();
  await a.page.getByRole('group', { name: 'Результат' }).getByRole('button', { name: 'Поразки' }).click();
  await expect(a.page.getByText('Боїв за цими умовами немає.')).toBeVisible();
  await a.page.getByRole('navigation', { name: 'Статистика акаунта' }).getByRole('link', { name: /P991/ }).click();
  await expect(a.page.locator('.me-battle')).toHaveCount(1);
  await a.page.reload();
  await expect(a.page.getByRole('navigation', { name: 'Статистика акаунта' }).getByRole('link', { name: /P991/ })).toHaveAttribute('aria-current', 'true');
  await expect(a.page.getByText(/8\s877/)).toBeVisible();
  await a.page.goBack();
  await expect(a.page.getByRole('navigation', { name: 'Статистика акаунта' }).getByRole('link', { name: /P990/ })).toHaveAttribute('aria-current', 'true');
  await b.page.goto('/#/me/battles/990');
  await expect(b.page.getByText('Боїв за цими умовами немає.')).toBeVisible();
  await expect(b.page.getByText(/12\s345/)).toHaveCount(0);
  await a.page.getByRole('link', { name: 'WG-акаунти' }).click();
  await gameCard(a.page, 'P990').getByRole('button', { name: 'Від’єднати' }).click();
  await expect(gameCard(a.page, 'P990')).toHaveCount(0);
  await a.page.goBack();
  await expect(a.page.getByText(/8\s877/)).toBeVisible();
  await expect(a.page.getByText(/12\s345/)).toHaveCount(0);
});

test('legacy bookmark, responsive layouts, and API error recovery', async ({ app, seed, open }, testInfo) => {
  const user = await seed({ google: 'g-a', games: [990, 991] });
  const a = await open(user);
  await app.world.poll();
  const now = Math.floor(Date.now() / 1000);
  for (let day = 0; day < 28; day++) {
    if (day % 6 === 4) continue;
    for (let battle = 0; battle < 2 + day % 4; battle++) {
      const ts = now - day * 86400 - 2400 - battle * 540;
      addRecord(app, 990, ts);
      app.db.prepare(`UPDATE records SET tank_id=?, wins=?, losses=?, damage=?, frags=?, spotted=?, survived=?, xp=?
        WHERE account_id=990 AND ts=?`).run(battle % 2 ? 33 : 1, (day + battle) % 2, 1 - (day + battle) % 2,
        380 + (day * 79 + battle * 439) % 1900, battle % 3, (day + battle) % 4, day % 2, 420 + battle * 175, ts);
    }
  }
  app.db.prepare(`UPDATE tank_snapshots SET battles=640,wins=343,losses=297,damage=581240,
    frags=580,spotted=762,survived=231,xp=461200 WHERE account_id=990 AND tank_id=1`).run();
  age.signIn(app, RECENT_PLUS);
  await a.page.goto('/#/account');
  await expect(a.page).toHaveURL(/#\/me\/security$/);
  await expect(a.page.getByRole('heading', { name: 'Безпека' })).toBeVisible();
  await a.page.route('**/api/me/profile', (r) => r.fulfill({ status: 503, json: { error: 'unavailable' } }), { times: 1 });
  await a.page.goto('/#/me/overview/990');
  await expect(a.page.getByRole('alert')).toHaveText('Не вдалося завантажити профіль.');
  await a.page.getByRole('button', { name: 'Спробувати ще раз' }).click();
  await expect(a.page.getByRole('heading', { name: 'WN8 у часі' })).toBeVisible();
  for (const width of [360, 390, 768, 1024, 1440, 1920]) {
    await a.page.setViewportSize({ width, height: 900 });
    expect(await a.page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  const sections = {
    overview: 'WN8 у часі', stats: 'WN8 у часі', battles: 'Історія боїв',
    games: 'WG-акаунти', settings: 'Приватність', security: 'Безпека',
  };
  for (const width of [1440, 390]) {
    await a.page.setViewportSize({ width, height: 900 });
    for (const [section, title] of Object.entries(sections)) {
      await a.page.goto(`/#/me/${section}/990`);
      await expect(a.page.getByRole('heading', { name: title, exact: true })).toBeVisible();
      if (section === 'overview' || section === 'stats') {
        await expect(a.page.locator('.me-chart')).toHaveCount(2);
      }
      if (section === 'battles') await expect(a.page.locator('.me-battle').first()).toBeVisible();
      await expect(a.page.locator('.me-navigation [aria-current=page]')).toBeVisible();
      expect(await a.page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await a.page.screenshot({ path: testInfo.outputPath(`${section}-${width}.jpg`), fullPage: true, animations: 'disabled' });
    }
    await a.page.goto('/#/me/games/990');
    const game = gameCard(a.page, 'P990');
    await game.getByRole('button', { name: 'Створити ключ' }).click();
    const modal = a.page.getByRole('dialog', { name: 'Підтвердьте особу' });
    await expect(modal).toBeVisible();
    await a.page.screenshot({ path: testInfo.outputPath(`reauth-${width}.jpg`), animations: 'disabled' });
    await a.page.keyboard.press('Escape');
    await expect(modal).toHaveCount(0);
  }
});
