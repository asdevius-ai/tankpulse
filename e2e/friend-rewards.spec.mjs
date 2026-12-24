// Phase 09.3: the tab «Нагороди» on the page of a friend. The friend sees the level and the steps of the
// badges, never the numbers behind them. The literal level and steps are worked out by hand from the plan.
import { test, expect } from './fixtures.mjs';
import { addBattles, apiGet, apiSend, befriend, fits, readAll, recordMotion, routeOnce, setHidden, setLevels, setProfile, settle, still, widerText } from './support/helpers.mjs';

const ROUTE = '**/api/me/social/friends/*/achievements';
const PAGE_READ = /\/api\/me\/social\/friends\/[^/]+$/;
const READ = /\/api\/me\/social\/friends\/[^/]+\/achievements$/;
const NOTHING = 'Нагород для показу немає';
const GONE = 'Профіль недоступний';
const FAILED = 'Не вдалося завантажити нагороди. Спробуйте ще раз.';
const TABS = ['Статистика', 'Порівняння', 'Історія боїв', 'Друзі', 'Нагороди'];

// Level 15; no «Захисник бази», the other badges at different steps.
const PLAYED = { battles: 600, wins: 300, damage: 1500, frags: 150, spotted: 40, survived: 160, xp: 360_000 };
const EARNED = [['battles', 'Бойовий шлях', 3, 'III'], ['wins', 'Переможець', 3, 'III'], ['damage', 'Важкий калібр', 3, 'III'],
  ['frags', 'Мисливець', 2, 'II'], ['spotted', 'Розвідник', 1, 'I'], ['survived', 'Живучість', 3, 'III']];
const ANSWER = { achievements: { level: 15, badges: EARNED.map(([code, , tier]) => ({ code, tier })) } };

const view = (page) => page.locator('.friend-page');
const box = (page) => view(page).locator('[data-rewards]');
const rows = (page) => box(page).locator('[data-badge]');
const tab = (page, name = 'Нагороди') => view(page).getByRole('tab', { name, exact: true });
const retry = (page) => box(page).getByRole('button', { name: 'Спробувати ще раз' });
const answerOf = async (page, friend) => (await apiGet(page, `/api/me/social/friends/${friend.publicId}/achievements`)).body;
const comeBack = async (page) => { await setHidden(page, true); await setHidden(page, false); };

let nextGame = 900;
async function person(app, seed, name, { battles, open: categories = [] } = {}) {
  const game = ++nextGame;
  const user = await seed({ google: `g-rewards-${name}-${game}`, games: [game] });
  setProfile(app, user, { name });
  if (battles) addBattles(app, game, battles);
  setLevels(app, user, 'friends', ...categories);
  return user;
}
async function pair(app, seed, theirs = { battles: PLAYED, open: ['achievements'] }) {
  const alice = await person(app, seed, 'Alice', { battles: { battles: 60, damage: 1000 } });
  const bob = await person(app, seed, 'Bob', theirs);
  befriend(app, alice, bob);
  return { alice, bob };
}
async function visit(page, friend) {
  await page.goto('/#/me/friends/' + friend.publicId);
  await tab(page).click();
}
// Holds the next answer of the route until it is released; the answer is the one of the moment it was asked.
async function holdNext(page) {
  let release, asked, done;
  const held = new Promise((resolve) => { release = resolve; });
  const reached = new Promise((resolve) => { asked = resolve; });
  const sent = new Promise((resolve) => { done = resolve; });
  let used = false;
  await page.route(ROUTE, async (route) => {
    if (used) return route.fallback();
    used = true;
    const response = await route.fetch();
    asked();
    await held;
    await route.fulfill({ response }).catch(() => {});
    done();
  });
  return { reached, async release() { release(); await sent; await settle(page); } };
}

test('what Bob opens in the form Alice sees as level and steps, and nothing behind them', async ({ app, seed, open }) => {
  const { alice, bob } = await pair(app, seed, { battles: PLAYED });
  const { page: friend } = await open(bob);
  const { page } = await open(alice);
  await visit(page, bob);
  await expect(box(page)).toContainText(NOTHING);
  await friend.goto('/#/me/settings');
  const form = friend.locator('[data-privacy]');
  await form.getByRole('radiogroup', { name: 'Нагороди', exact: true }).getByLabel('Друзі').check();
  await form.getByRole('button', { name: 'Зберегти приватність' }).click();
  await expect(form.getByRole('status')).toHaveText('Зміни збережено.');

  await comeBack(page);
  await expect(rows(page)).toHaveCount(EARNED.length);
  await expect(box(page).locator('.ring .center')).toHaveText(/^\s*15\s*рівень\s*$/);
  await expect(box(page).getByRole('heading', { name: 'Рівень друга' })).toBeVisible();
  // Every step is a full row: name, Roman step, its number and six pips, as many lit.
  for (const [i, [code, name, tier, roman]] of EARNED.entries()) {
    const row = rows(page).nth(i);
    await expect(row).toHaveAttribute('data-badge', code);
    await expect(row.locator('b')).toHaveText(`${name} ${roman}`);
    await expect(row).toContainText(`Ступінь ${tier} із 6`);
    await expect(row.locator('.moe i')).toHaveCount(6);
    await expect(row.locator('.moe i.on')).toHaveCount(tier);
    await expect(row.locator('.moe')).toHaveAttribute('aria-hidden', 'true');
  }
  // The ring says the level only, a filled one would read as 100 %.
  await expect(view(page).locator('.ring .track')).toHaveCount(1);
  await expect(view(page).locator('.ring .val')).toHaveCount(0);

  expect(await answerOf(page, bob)).toEqual(ANSWER);
  const shown = await box(page).innerText();
  expect(shown).not.toMatch(/XP|тижд|тиждень|найкращ|\d{3}|січня|лютого|березня|квітня|травня|червня|липня|серпня|вересня|жовтня|листопада|грудня/i);
  expect(await box(page).innerHTML()).not.toMatch(/360.?000|900.?000|111.?000|data-record|title=/);
  // Statistics stay closed: the rewards do not need them.
  await tab(page, 'Статистика').click();
  await expect(view(page)).toContainText('Статистики для показу немає');
  await expect(view(page).locator('[data-badge]')).toHaveCount(0);
});

test('open statistics do not open the rewards', async ({ app, seed, open }) => {
  const { alice, bob } = await pair(app, seed, { battles: PLAYED, open: ['stats'] });
  const { page } = await open(alice);
  await page.goto('/#/me/friends/' + bob.publicId);
  await expect(view(page).locator('.me-kpi')).toHaveCount(7);
  await tab(page).click();
  await expect(box(page)).toContainText(NOTHING);
  expect(await answerOf(page, bob)).toEqual({ achievements: null });
});

test('private by default and open without battles look the same', async ({ app, seed, open }) => {
  const alice = await person(app, seed, 'Alice');
  // The same name, because only the reason may differ.
  const closed = await person(app, seed, 'Bob', { battles: PLAYED });
  const empty = await person(app, seed, 'Bob', { open: ['achievements'] });
  for (const friend of [closed, empty]) befriend(app, alice, friend);
  const { page } = await open(alice);
  const seen = [];
  for (const friend of [closed, empty]) {
    await visit(page, friend);
    await expect(box(page)).toContainText(NOTHING);
    await still(page);
    seen.push([await box(page).innerHTML(), await answerOf(page, friend)]);
  }
  expect(seen[0]).toEqual(seen[1]);
  expect(seen[0][1]).toEqual({ achievements: null });
  await expect(box(page)).toContainText('Друг ще не відкрив їх або поки не має записаних боїв');
  await expect(box(page).locator('.ring, button')).toHaveCount(0);
});

test('a level without any badge step', async ({ app, seed, open }) => {
  const { alice, bob } = await pair(app, seed, { battles: { battles: 4, wins: 2, damage: 100, frags: 0, spotted: 0, survived: 1, xp: 100 }, open: ['achievements'] });
  const { page } = await open(alice);
  await visit(page, bob);
  await expect(box(page)).toContainText('Ступенів ще немає');
  await expect(box(page)).toContainText('Вони з’являться, коли друг їх отримає');
  await expect(box(page).locator('.ring .center')).toHaveText(/^\s*1\s*рівень\s*$/);
  await expect(box(page).locator('.ring .val')).toHaveCount(0);
  await expect(rows(page)).toHaveCount(0);
  expect(await answerOf(page, bob)).toEqual({ achievements: { level: 1, badges: [] } });
});

test('what Bob closes is gone when Alice returns, also with an older answer on the way', async ({ app, seed, open }) => {
  const { alice, bob } = await pair(app, seed);
  const { page: friend } = await open(bob);
  const { page } = await open(alice);
  const level = async (value) => expect((await apiSend(friend, 'PATCH', '/api/me/privacy', { achievements: value })).status).toBe(200);
  await visit(page, bob);
  await expect(rows(page)).toHaveCount(6);
  await level('private');
  await comeBack(page);
  await expect(box(page)).toContainText(NOTHING);
  await expect(rows(page)).toHaveCount(0);
  await expect(box(page).locator('.ring')).toHaveCount(0);

  // The first reading of the tab still has the badges; a newer one says they are closed.
  await level('friends');
  await tab(page, 'Статистика').click();
  const old = await holdNext(page);
  await tab(page).click();
  await old.reached;
  await expect(box(page).locator('.me-loading')).toBeVisible();
  await level('private');
  await comeBack(page);
  await expect(box(page)).toContainText(NOTHING);
  await old.release();
  await expect(box(page)).toContainText(NOTHING);
  await expect(rows(page)).toHaveCount(0);
});

for (const [name, end] of [
  ['the friendship ends', (friend, alice) => apiSend(friend, 'DELETE', '/api/me/friends/' + alice.publicId)],
  ['the friend blocks', (friend, alice) => apiSend(friend, 'PUT', '/api/me/blocks/' + alice.publicId, {})],
]) test(`${name} while the tab is open: the profile is unavailable`, async ({ app, seed, open }) => {
  const { alice, bob } = await pair(app, seed);
  const { page: friend } = await open(bob);
  const { page } = await open(alice);
  await visit(page, bob);
  await expect(rows(page)).toHaveCount(6);
  expect((await end(friend, alice)).status).toBeLessThan(300);
  await comeBack(page);
  await expect(view(page)).toContainText(GONE);
  await expect(view(page).locator('[data-badge], [data-rewards], [role=tab]')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText(/Bob|Бойовий шлях/);
});

test('a friendship found ended by the reading of the tab itself', async ({ app, seed, open }) => {
  const { alice, bob } = await pair(app, seed);
  const { page } = await open(alice);
  await page.goto('/#/me/friends/' + bob.publicId);
  await expect(tab(page)).toBeVisible();
  app.db.prepare('DELETE FROM friendships').run();
  await tab(page).click();
  await expect(view(page)).toContainText(GONE);
  await expect(view(page).locator('[data-rewards]')).toHaveCount(0);
});

test('loading, a failed reading, too many requests and the retry', async ({ app, seed, open }) => {
  const { alice, bob } = await pair(app, seed);
  const { page } = await open(alice);
  const answers = [503, 429];
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route(ROUTE, async (route) => {
    const status = answers.shift();
    if (!status) return route.continue();
    if (status === 503) await held;
    return route.fulfill({ status, json: { error: status === 429 ? 'rate_limited' : 'unavailable' } });
  });
  await visit(page, bob);
  await expect(box(page).locator('.me-loading')).toContainText('Завантажуємо нагороди…');
  // The skeleton shimmers and fades in like every other one of the profile.
  expect(await box(page).locator('.sk').first().evaluate((el) => [getComputedStyle(el).animationName, getComputedStyle(el, '::after').animationName]))
    .toEqual(['fade', 'shimmer']);
  release();
  await expect(box(page).getByRole('alert')).toHaveText(FAILED);
  expect((await retry(page).boundingBox()).height).toBeGreaterThan(43.9);
  await retry(page).focus();
  await page.keyboard.press('Enter');
  await expect(box(page).getByRole('alert')).toContainText('Забагато запитів.');
  await expect(page.locator('#friend-heading')).toBeFocused();
  await retry(page).focus();
  await page.keyboard.press('Enter');
  await expect(rows(page)).toHaveCount(6);
  await expect(page.locator('#friend-heading')).toBeFocused();
  await expect(box(page).getByRole('alert')).toHaveCount(0);
});

test('an answer that was cut is a failure, not a closed category', async ({ app, seed, open }) => {
  const { alice, bob } = await pair(app, seed);
  const { page } = await open(alice);
  await routeOnce(page, ROUTE, (route) => route.fulfill({ contentType: 'application/json', body: '{"achievements":{"lev' }));
  await visit(page, bob);
  await expect(box(page).getByRole('alert')).toHaveText(FAILED);
  await retry(page).click();
  await expect(rows(page)).toHaveCount(6);
});

for (const status of [503, 429]) {
  test(`a return answered with ${status} leaves no badges on the page`, async ({ app, seed, open }) => {
    const { alice, bob } = await pair(app, seed);
    const { page } = await open(alice);
    await visit(page, bob);
    await expect(rows(page)).toHaveCount(6);
    await page.route(ROUTE, (route) => route.fulfill({ status, json: { error: status === 429 ? 'rate_limited' : 'unavailable' } }));
    await comeBack(page);
    await expect(box(page).getByRole('alert')).toBeVisible();
    await expect(box(page).locator('[data-badge], .ring')).toHaveCount(0);
    await page.unroute(ROUTE);
    await retry(page).click();
    await expect(rows(page)).toHaveCount(6);
  });
}

test('a late answer after switching the tab or leaving the page is dropped', async ({ app, seed, open }) => {
  const { alice, bob } = await pair(app, seed, { battles: PLAYED, open: ['achievements', 'stats'] });
  const { page } = await open(alice);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
  await page.goto('/#/me/friends/' + bob.publicId);
  let late = await holdNext(page);
  await tab(page).click();
  await late.reached;
  await tab(page, 'Статистика').click();
  await late.release();
  await expect(view(page).locator('.me-kpi')).toHaveCount(7);
  await expect(view(page).locator('[data-badge], [data-rewards]')).toHaveCount(0);

  await page.unroute(ROUTE);
  late = await holdNext(page);
  await tab(page).click();
  await late.reached;
  await page.getByRole('navigation', { name: 'Розділи профілю' }).getByRole('link', { name: 'Друзі', exact: true }).click();
  await expect(page.locator('#friends-heading')).toBeVisible();
  await late.release();
  await expect(page.locator('[data-badge], [data-rewards]')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Бойовий шлях');
  expect(errors).toEqual([]);
});

test('the entrance plays once; a return with the same answer redraws and replays nothing', async ({ app, seed, open }) => {
  const { alice, bob } = await pair(app, seed);
  const { page } = await open(alice);
  await recordMotion(page);
  await page.goto('/#/me/friends/' + bob.publicId);
  await still(page);
  await page.evaluate(() => window.takeMotion());
  await tab(page).click();
  await expect(rows(page)).toHaveCount(6);
  await still(page);
  const rewards = ({ text }) => new RegExp(['Рівень друга', ...EARNED.map(([, name]) => name)].join('|')).test(text);
  expect((await page.evaluate(() => window.takeMotion())).filter(rewards).length).toBeGreaterThan(0);
  await rows(page).first().evaluate((row) => { row.kept = true; });
  for (let i = 0; i < 2; i++) {
    // Hidden long enough to be drawn so: only then would a stylesheet animation start again.
    await setHidden(page, true);
    await expect(page.locator('.me-view')).toBeHidden();
    await settle(page);
    await readAll(page, [PAGE_READ, READ], () => setHidden(page, false));
    await expect(page.locator('.me-view')).toBeVisible();
    await still(page);
  }
  expect(await rows(page).first().evaluate((row) => row.kept)).toBe(true);
  expect((await page.evaluate(() => window.takeMotion())).filter((m) => rewards(m) || ['rise', 'barup', 'ring', 'grow'].includes(m.frames))).toEqual([]);
});

test('with reduced motion nothing moves', async ({ app, seed, open }) => {
  const { alice, bob } = await pair(app, seed);
  const { page } = await open(alice);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await recordMotion(page);
  await visit(page, bob);
  await expect(rows(page)).toHaveCount(6);
  expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)).toBe(0);
  expect(await page.evaluate(() => window.takeMotion().filter((m) => Array.isArray(m.frames)))).toEqual([]);
});

test('five tabs from the keyboard', async ({ app, seed, open }) => {
  const { alice, bob } = await pair(app, seed);
  const { page } = await open(alice);
  await page.goto('/#/me/friends/' + bob.publicId);
  await expect(view(page).getByRole('tab')).toHaveText(TABS);
  await tab(page, 'Статистика').focus();
  for (const [key, name] of [['ArrowRight', 'Порівняння'], ['ArrowRight', 'Історія боїв'], ['ArrowRight', 'Друзі'], ['ArrowRight', 'Нагороди'],
    ['ArrowRight', 'Статистика'], ['ArrowLeft', 'Нагороди'], ['Home', 'Статистика'], ['End', 'Нагороди']]) {
    await page.keyboard.press(key);
    await expect(tab(page, name)).toBeFocused();
    await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
    await expect(view(page).getByRole('tabpanel', { name, exact: true })).toBeVisible();
  }
  await expect(rows(page)).toHaveCount(6);
});

for (const [width, height] of [[1440, 900], [390, 844], [320, 700]]) {
  test(`the rewards fit ${width} px, the pips stay in their rows, also with wider letters`, async ({ app, seed, open }) => {
    const { alice, bob } = await pair(app, seed);
    setProfile(app, bob, { name: 'Щ'.repeat(32) });
    const { page } = await open(alice);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/#/me/friends/' + bob.publicId);
    for (const wider of [false, true]) {
      if (wider) {
        await page.reload();
        await expect(tab(page)).toBeVisible();
        await widerText(page);
      }
      await tab(page).click();
      await expect(rows(page)).toHaveCount(6);
      await still(page);
      expect(await fits(page), `wider ${wider}`).toBe(true);
      for (const row of await rows(page).all()) {
        const [all, who, pips] = await Promise.all([row, row.locator('.me-who'), row.locator('.moe')].map((part) => part.boundingBox()));
        expect(pips.x, 'pips right of the name').toBeGreaterThanOrEqual(who.x + who.width - 0.5);
        expect(pips.x + pips.width).toBeLessThanOrEqual(all.x + all.width + 0.5);
        expect(Math.abs((pips.y + pips.height / 2) - (who.y + who.height / 2)), 'pips centred').toBeLessThan(2);
      }
      for (const target of await view(page).locator('a:visible, button:visible, summary').all()) {
        expect((await target.boundingBox()).height).toBeGreaterThan(43.9);
      }
    }
    // With the wider letters still in: the text of a failure and of nothing to show.
    await page.route(ROUTE, (route) => route.fulfill({ status: 429, json: { error: 'rate_limited' } }));
    await comeBack(page);
    await expect(box(page).getByRole('alert')).toBeVisible();
    expect(await fits(page), 'failure').toBe(true);
    expect((await retry(page).boundingBox()).height).toBeGreaterThan(43.9);
    await page.unroute(ROUTE);
    setLevels(app, bob, 'private', 'achievements');
    await comeBack(page);
    await expect(box(page)).toContainText(NOTHING);
    expect(await fits(page), 'nothing').toBe(true);
  });
}
