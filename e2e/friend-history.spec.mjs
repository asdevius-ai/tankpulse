// Phase 07.5: the battle history on the page of a friend, and the own dialog with the details.
import { readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { test, expect } from './fixtures.mjs';
import { apiSend, befriend, count, fits, recordMotion, setLevels, setProfile, still } from './support/helpers.mjs';

const ROUTE = /\/api\/me\/social\/friends\/[^/]+\/battles(\?|$)/;
const TANKS = /\/api\/me\/social\/friends\/[^/]+\/battles\/tanks$/;
const vehicles = JSON.parse(readFileSync(new URL('../docs/data/expected.json', import.meta.url))).data;
const [ONE, TWO, THREE] = Object.keys(vehicles).slice(20, 23).map(Number);
const DAY = 86400;
const view = (page) => page.locator('.friend-page');
const tab = (page, name = 'Історія боїв') => view(page).getByRole('tab', { name, exact: true });
const rows = (page) => view(page).locator('.me-battle');
const button = (page, name) => view(page).getByRole('button', { name, exact: true });
const sort = (page, name) => view(page).locator('.me-bhead').getByRole('button', { name });
const select = (page) => view(page).getByRole('combobox', { name: 'Танк' });
const focusWindow = (page) => page.evaluate(() => window.dispatchEvent(new Event('focus')));
const damage = async (page) => (await rows(page).locator('.c-d').allTextContents()).map((t) => Number(t.replace(/\D/g, '')));
const NOTHING = 'Боїв для показу немає';
const GONE = 'Профіль недоступний';

const now = () => Math.floor(Date.now() / 1000);
function battle(app, account, fields = {}) {
  const r = { tank_id: ONE, ts: now() - 3600, battles: 1, wins: 1, losses: 0, damage: 500, spotted: 0, frags: 0, def: 0, survived: 1, xp: 100, detected_at: now(), source: 'api', ...fields, account_id: account };
  app.db.prepare(`INSERT INTO records(${Object.keys(r).join(',')}) VALUES (${Object.keys(r).map(() => '?').join(',')})`).run(...Object.values(r));
  app.db.prepare('UPDATE players SET rec_records = rec_records + 1, rec_battles = rec_battles + 1 WHERE account_id = ?').run(account);
}
// Birch has opened only the history: 60 battles in two tanks, each with a damage of its own, three
// hours apart, every third one lost. The second account has a third tank.
async function pair(app, seed, total = 60) {
  const aster = await seed({ google: 'g-history-aster', games: [501] });
  const birch = await seed({ google: 'g-history-birch', games: [502, 503] });
  setProfile(app, aster, { name: 'Aster' });
  setProfile(app, birch, { name: 'Birch' });
  setLevels(app, birch, 'friends', 'battles');
  befriend(app, aster, birch);
  for (let i = 0; i < total; i++) battle(app, 502, { tank_id: i % 2 ? TWO : ONE, ts: now() - 3600 - i * 10800, damage: 1000 + i, wins: i % 3 ? 1 : 0, losses: i % 3 ? 0 : 1 });
  if (total) for (let i = 0; i < 3; i++) battle(app, 503, { tank_id: THREE, damage: 7000 + i });
  return { aster, birch };
}
const first = (n, from = 0) => Array.from({ length: n }, (_, i) => 1000 + from + i);
async function visit(page, birch, wanted = 25) {
  await page.goto('/#/me/friends/' + birch.publicId);
  await tab(page).click();
  if (wanted) await expect(rows(page)).toHaveCount(wanted);
}

test('the history has the rows, filters, order and pages of the own one', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const { page: own } = await open(birch);
  const { page } = await open(aster);
  const asked = [];
  page.on('request', (r) => { if (/\/battles/.test(r.url())) asked.push(new URL(r.url())); });
  await own.goto('/#/me/battles/502');
  await expect(own.locator('.me-battle')).toHaveCount(25);
  await visit(page, birch);
  const cells = (root) => root.locator('.me-battle').evaluateAll((list) => list.map((row) => ['t', 'k', 'r', 'd', 'f', 's', 'x', 'w'].map((c) => row.querySelector('.c-' + c).outerHTML)));
  const same = async (n) => {
    for (const root of [own.locator('.me-content'), view(page)]) await expect(root.locator('.me-battle')).toHaveCount(n);
    await expect.poll(async () => JSON.stringify(await cells(view(page)))).toBe(JSON.stringify(await cells(own)));
    await expect(view(page).locator('[data-total]')).toHaveText(`показано ${n}`);
  };
  const both = async (work) => { await work(own); await work(page); };
  await same(25);
  await both((p) => p.getByRole('button', { name: 'Показати ще' }).click());
  await same(50);
  await both((p) => p.getByRole('button', { name: 'Показати ще' }).click());
  await same(60);
  await expect(button(page, 'Показати ще')).toBeHidden();
  await both((p) => p.getByRole('button', { name: 'Поразки' }).click());
  await same(20);
  await both((p) => p.locator('.me-bhead').getByRole('button', { name: 'Шкода' }).click());
  await same(20);
  await expect(sort(page, 'Шкода')).toHaveAttribute('aria-pressed', 'true');
  await both((p) => p.getByRole('button', { name: '7 днів' }).click());
  await both((p) => p.getByRole('button', { name: 'Усі', exact: true }).click());
  await both((p) => p.locator('.me-bhead').getByRole('button', { name: 'Час' }).click());
  await both((p) => p.locator('.me-bhead').getByRole('button', { name: 'Час' }).click());
  await expect(sort(page, 'Час')).toHaveText('Час ▲');
  await same(25);
  // The list of tanks costs a reading of everything, so nobody has asked for it so far.
  expect(asked.filter((u) => TANKS.test(u.pathname))).toEqual([]);
  await select(page).focus();
  await expect(select(page).getByRole('option')).toHaveCount(3);
  expect(asked.filter((u) => TANKS.test(u.pathname)).length).toBe(1);
  await both((p) => p.locator('select[name=tank]').selectOption(String(TWO)));
  await expect(view(page).locator('[data-total]')).toHaveText(await own.locator('[data-total]').textContent());
  expect(new Set(await rows(page).locator('.c-k').allTextContents()).size).toBe(1);

  // Neither the columns of the owner, nor the number of the account, nor the second account.
  await expect(view(page)).not.toContainText(/Джерело|WG API|BattleSync|P50/);
  await expect(view(page).locator('[data-arena], .c-src, .c-det')).toHaveCount(0);
  // By name and value: the cursor and the ids are random and may hold any digits.
  for (const { searchParams } of asked) {
    for (const key of searchParams.keys()) expect(['limit', 'tank', 'from', 'result', 'sort', 'cursor']).toContain(key);
    for (const account of ['501', '502', '503']) expect([...searchParams.values()]).not.toContain(account);
  }
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain(birch.publicId);
});

test.describe(() => {
  test.use({ timezoneId: 'America/New_York' });
  test('days are separated by the date the reader sees', async ({ app, seed, open }) => {
    const { aster, birch } = await pair(app, seed, 0);
    const midnight = Math.floor(now() / DAY) * DAY - 5 * DAY;
    for (const hour of [1, 5, 23, 25]) battle(app, 502, { ts: midnight + hour * 3600 });
    const { page } = await open(aster);
    await visit(page, birch, 4);
    const days = await view(page).locator('.me-blist [data-body]').evaluate((body) => [...body.children].map((c) => (c.className === 'me-daysep' ? 'day' : c.querySelector('.c-t').textContent)));
    // The offset of each battle: the clocks may have changed between them.
    const times = [25, 23, 5, 1].map((h) => midnight + h * 3600);
    const zones = await page.evaluate((list) => list.map((ts) => new Date(ts * 1000).getTimezoneOffset()), times);
    const local = times.map((ts, i) => new Date((ts - zones[i] * 60) * 1000).toISOString());
    const wanted = local.flatMap((t, i) => [...(i && t.slice(0, 10) === local[i - 1].slice(0, 10) ? [] : ['day']), t.slice(11, 16)]);
    expect(days).toEqual(wanted);
    const names = await view(page).locator('.me-daysep').allTextContents();
    expect(new Set(names).size).toBe(names.length);
  });
});

test('no battles for the filters, and the way back', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const { page } = await open(aster);
  await visit(page, birch);
  await button(page, 'Нічиї').click();
  await expect(view(page)).toContainText('Боїв за цими умовами немає.');
  await expect(button(page, 'Показати ще')).toBeHidden();
  await expect(view(page).locator('[data-total]')).toHaveText('');
  await expect(button(page, 'Нічиї')).toBeFocused();
  await button(page, 'Скинути фільтри').press('Enter');
  await expect(rows(page)).toHaveCount(25);
  await expect(button(page, 'Усі')).toHaveAttribute('aria-pressed', 'true');
  await expect(view(page).getByRole('heading', { name: 'Історія боїв' })).toBeFocused();
});

// What another session of the friend does while the history is open and has more pages.
const END = {
  'the history is closed': [(friend) => apiSend(friend, 'PATCH', '/api/me/privacy', { battles: 'private' }), NOTHING],
  'the friendship ends': [(friend, aster) => apiSend(friend, 'DELETE', '/api/me/friends/' + aster.publicId), GONE],
  'the friend blocks': [(friend, aster) => apiSend(friend, 'PUT', '/api/me/blocks/' + aster.publicId, {}), GONE],
  'the accounts are unlinked': [async (friend) => {
    expect((await apiSend(friend, 'POST', '/api/auth/games/unlink', { region: 'eu', account_id: 503 })).status).toBe(200);
    return apiSend(friend, 'POST', '/api/auth/games/unlink', { region: 'eu', account_id: 502 });
  }, NOTHING],
};
const NEXT = {
  'the next page': (page) => button(page, 'Показати ще').click(),
  'another filter': (page) => button(page, 'Перемоги').click(),
  'the return to the page': focusWindow,
  'the list of tanks': (page) => select(page).focus(),
};
for (const [name, [end, text]] of Object.entries(END)) test(`${name} in the middle of the list: nothing is left after the next reading`, async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const { page: friend } = await open(birch);
  const { page } = await open(aster);
  const pairs = count(app, 'SELECT count(*) AS n FROM friendships');
  for (const [step, next] of Object.entries(NEXT)) {
    await page.goto('/#/me/friends');
    await visit(page, birch);
    await button(page, 'Показати ще').click();
    await expect(rows(page)).toHaveCount(50);
    expect((await end(friend, aster)).status, step).toBeLessThan(300);
    await next(page);
    await expect(view(page), step).toContainText(text);
    await expect(rows(page)).toHaveCount(0);
    await expect(view(page).locator('select, .me-filters, [data-total]:not(:empty)')).toHaveCount(0);
    if (text === GONE) await expect(page.locator('body')).not.toContainText('Birch');
    // As it was, straight in the database.
    setLevels(app, birch, 'friends', 'battles');
    app.db.prepare('DELETE FROM user_blocks').run();
    if (!count(app, 'SELECT count(*) AS n FROM friendships')) befriend(app, aster, birch);
    if (name.includes('unlinked')) break;
  }
  expect(count(app, 'SELECT count(*) AS n FROM friendships')).toBe(pairs);
});

test('another main account in the middle of the list: it begins anew and keeps nothing of the first', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const { page: friend } = await open(birch);
  const { page } = await open(aster);
  const swap = async (id) => expect((await apiSend(friend, 'POST', '/api/auth/games/primary', { region: 'eu', account_id: id })).status).toBe(200);
  await visit(page, birch);
  await select(page).focus();
  await expect(select(page).getByRole('option')).toHaveCount(3);
  await swap(503);
  await button(page, 'Показати ще').click();
  await expect(rows(page)).toHaveCount(3);
  expect(await damage(page)).toEqual([7002, 7001, 7000]);
  await expect(select(page).getByRole('option')).toHaveCount(1);
  await swap(502);
  await focusWindow(page);
  await expect(rows(page)).toHaveCount(25);
  expect(await damage(page)).toEqual(first(25));

  // The list of tanks goes with the account, also when its answer is on the way.
  await button(page, 'Усі').focus();
  await select(page).focus();
  await expect(select(page).getByRole('option')).toHaveCount(3);
  await button(page, 'Усі').focus();
  await swap(503);
  await focusWindow(page);
  await expect(rows(page)).toHaveCount(3);
  await expect(select(page).getByRole('option')).toHaveCount(1);
  let release;
  const held = new Promise((done) => { release = done; });
  const early = new Promise((reached) => {
    void page.route(TANKS, async (route) => {
      const response = await route.fetch();
      reached();
      await held;
      await route.fulfill({ response });
    }, { times: 1 });
  });
  await select(page).focus();
  await early;
  await swap(502);
  await focusWindow(page);
  await expect(rows(page)).toHaveCount(25);
  release();
  await expect(select(page).getByRole('option')).toHaveCount(3);
  expect(await select(page).getByRole('option').evaluateAll((list) => list.map((o) => o.value))).toEqual(['', String(ONE), String(TWO)]);
});

test('coming back brings new battles on top, keeps the rest and moves nothing', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const { page } = await open(aster);
  await recordMotion(page);
  await visit(page, birch);
  await button(page, 'Показати ще').click();
  await expect(rows(page)).toHaveCount(50);
  await still(page);
  expect(await page.evaluate(() => window.takeMotion().length)).toBeGreaterThan(0);
  const again = async () => { const read = page.waitForResponse((r) => ROUTE.test(r.url())); await focusWindow(page); await read; };
  await again();
  await still(page);
  await expect(rows(page)).toHaveCount(50);
  battle(app, 502, { ts: now() - 5, damage: 4321 });
  await again();
  await expect(rows(page)).toHaveCount(51);
  expect(await damage(page)).toEqual([4321, ...first(50)]);
  await expect(view(page).locator('[data-total]')).toHaveText('показано 51');
  await still(page);
  expect((await page.evaluate(() => window.takeMotion())).filter(({ text }) => /4\s321|1\s000/.test(text))).toEqual([]);
  await button(page, 'Показати ще').click();
  await expect(rows(page)).toHaveCount(61);
  expect(await damage(page)).toEqual([4321, ...first(60)]);
});

test('a new battle inside the first page of the list, or at the end of a list of one page, is not lost', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const { page } = await open(aster);
  await visit(page, birch);
  const again = async () => { const read = page.waitForResponse((r) => ROUTE.test(r.url())); await focusWindow(page); await read; };
  const byDamage = Array.from({ length: 60 }, (_, i) => 1059 - i);
  await sort(page, 'Шкода').click();
  await expect(sort(page, 'Шкода')).toHaveAttribute('aria-pressed', 'true');
  await expect(rows(page)).toHaveCount(25);
  await button(page, 'Показати ще').click();
  await expect(rows(page)).toHaveCount(50);
  expect(await damage(page)).toEqual(byDamage.slice(0, 50));
  // The first row stays, one after it is new: the list begins anew, and nothing comes twice.
  battle(app, 502, { ts: now() - 5, damage: 1055, wins: 0, losses: 0, xp: 1 });
  const wanted = [...byDamage.slice(0, 5), 1055, ...byDamage.slice(5)].sort((x, y) => y - x);
  await again();
  await expect.poll(() => damage(page)).toEqual(wanted.slice(0, 25));
  await expect(view(page).locator('[data-total]')).toHaveText('показано 25');
  await button(page, 'Показати ще').click();
  await expect.poll(() => damage(page)).toEqual(wanted.slice(0, 50));

  // Oldest first, less than a page: new battles come at the end, and the 26th brings the button.
  app.db.prepare('DELETE FROM records WHERE account_id = 502 AND damage NOT BETWEEN 1000 AND 1023').run();
  await sort(page, 'Час').click();
  await sort(page, 'Час').click();
  await expect(sort(page, 'Час')).toHaveText('Час ▲');
  await expect(rows(page)).toHaveCount(24);
  const oldest = first(24).reverse();
  battle(app, 502, { ts: now() - 4, damage: 2001 });
  await again();
  await expect.poll(() => damage(page)).toEqual([...oldest, 2001]);
  await expect(button(page, 'Показати ще')).toBeHidden();
  battle(app, 502, { ts: now() - 3, damage: 2002 });
  await again();
  await expect(button(page, 'Показати ще')).toBeVisible();
  await button(page, 'Показати ще').click();
  await expect.poll(() => damage(page)).toEqual([...oldest, 2001, 2002]);
});

test('when all pages were shown, a battle that belongs on the last one comes with the return', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed, 50);
  const { page } = await open(aster);
  await visit(page, birch);
  await sort(page, 'Час').click();
  await expect(sort(page, 'Час')).toHaveText('Час ▲');
  await expect(rows(page)).toHaveCount(25);
  await button(page, 'Показати ще').click();
  await expect(rows(page)).toHaveCount(50);
  await expect(button(page, 'Показати ще')).toBeHidden();
  const oldest = first(50).reverse();
  // The last page was full: the new battle is behind the button.
  battle(app, 502, { ts: now() - 4, damage: 2001 });
  await focusWindow(page);
  await button(page, 'Показати ще').click();
  await expect.poll(() => damage(page)).toEqual([...oldest, 2001]);
  await expect(button(page, 'Показати ще')).toBeHidden();
  battle(app, 502, { ts: now() - 3, damage: 2002 });
  await focusWindow(page);
  await expect.poll(() => damage(page)).toEqual([...oldest, 2001, 2002]);
  await expect(view(page).locator('[data-total]')).toHaveText('показано 52');
  // Newest first: one confirmed late, between the two oldest.
  await sort(page, 'Час').click();
  await expect(rows(page)).toHaveCount(25);
  await button(page, 'Показати ще').click();
  await expect(rows(page)).toHaveCount(50);
  await button(page, 'Показати ще').click();
  await expect(rows(page)).toHaveCount(52);
  battle(app, 502, { ts: now() - 3600 - 48 * 10800 - 5400, damage: 3003 });
  await focusWindow(page);
  await expect.poll(() => damage(page)).toEqual([2002, 2001, ...first(49), 3003, 1049]);
});

test('nothing for the filter any more: the old rows go at once, also when the next reading fails', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const { page } = await open(aster);
  await visit(page, birch);
  await button(page, 'Перемоги').click();
  await expect(rows(page).locator('.res.win')).toHaveCount(25);
  app.db.prepare('DELETE FROM records WHERE account_id = 502 AND wins = 1').run();
  let release;
  const held = new Promise((done) => { release = done; });
  await page.route(/\/battles\?(.*&)?limit=1(&|$)/, async (route) => {
    await held;
    await route.fulfill({ status: 503, json: { error: 'unavailable' } });
  });
  await focusWindow(page);
  await expect(rows(page)).toHaveCount(0);
  await expect(view(page).locator('[data-total]')).toHaveText('');
  release();
  await expect(view(page).locator('.rt-history').getByRole('alert')).toHaveText('Не вдалося завантажити історію боїв');
  await expect(rows(page)).toHaveCount(0);
});

test('one tank after another in the filter from the keyboard reads the list of tanks once', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const { page } = await open(aster);
  const asked = [];
  page.on('request', (r) => { if (TANKS.test(r.url())) asked.push(r.url()); });
  await visit(page, birch);
  await select(page).focus();
  await expect(select(page).getByRole('option')).toHaveCount(3);
  const seen = new Set();
  for (let i = 0; i < 2; i++) {
    const read = page.waitForResponse((r) => ROUTE.test(r.url()));
    await page.keyboard.press('ArrowDown');
    await read;
    await expect(rows(page)).toHaveCount(25);
    seen.add(await select(page).inputValue());
  }
  expect([...seen].sort()).toEqual([String(ONE), String(TWO)].sort());
  await button(page, 'Перемоги').click();
  await expect(rows(page).locator('.res.win')).toHaveCount(20);
  await sort(page, 'Шкода').click();
  await expect(sort(page, 'Шкода')).toHaveAttribute('aria-pressed', 'true');
  await select(page).focus();
  await expect(select(page).getByRole('option')).toHaveCount(3);
  expect(asked).toHaveLength(1);
});

test('several battles counted together are named in the right number', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed, 0);
  const counts = [2, 3, 5, 11, 14, 21, 22, 25, 101, 112];
  counts.forEach((battles, i) => battle(app, 502, { battles, ts: now() - 100 - i }));
  const { page } = await open(aster);
  await visit(page, birch, counts.length);
  const said = await rows(page).locator('.res').allTextContents();
  expect(said.map((text) => text.split(' разом')[0])).toEqual(['2 бої', '3 бої', '5 боїв', '11 боїв', '14 боїв', '21 бій', '22 бої', '25 боїв', '101 бій', '112 боїв']);
});

test('the tanks of the earlier main account go with a return, a new beginning and a choice that finds nothing', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const { page: friend } = await open(birch);
  const { page } = await open(aster);
  const swap = async (id) => expect((await apiSend(friend, 'POST', '/api/auth/games/primary', { region: 'eu', account_id: id })).status).toBe(200);
  const options = () => select(page).getByRole('option').evaluateAll((list) => list.map((o) => o.value));
  const touch = async (wanted) => { await select(page).focus(); await expect.poll(options).toEqual(wanted); };
  const both = ['', String(ONE), String(TWO)];
  await visit(page, birch);
  await touch(both);
  await button(page, 'Перемоги').click();
  await expect(rows(page).locator('.res.win')).toHaveCount(25);
  expect(await options()).toEqual(both);
  await swap(503);
  await focusWindow(page);
  await expect(rows(page)).toHaveCount(3);
  await expect.poll(options).toEqual(['']);
  await touch(['', String(THREE)]);
  // Nothing for the filter, before and after the change.
  await button(page, 'Нічиї').click();
  await expect(view(page)).toContainText('Боїв за цими умовами немає.');
  await touch(['', String(THREE)]);
  await button(page, 'Нічиї').focus();
  await swap(502);
  await focusWindow(page);
  await expect.poll(options).toEqual(['']);
  // Who stays in the filter gets the new list there.
  await touch(both);
  await swap(503);
  await focusWindow(page);
  await expect.poll(options).toEqual(['', String(THREE)]);
  await swap(502);
  await button(page, 'Скинути фільтри').click();
  await expect(rows(page)).toHaveCount(25);
  // A tank of the account before has no battles here, and the list is read again.
  await touch(['', String(THREE)]);
  await select(page).selectOption(String(THREE));
  await expect(view(page)).toContainText('Боїв за цими умовами немає.');
  await expect.poll(options).toEqual(expect.arrayContaining(both));
  await select(page).selectOption(String(TWO));
  await expect(view(page).locator('[data-total]')).toHaveText('показано 25');
  await expect.poll(options).toEqual(both);
  await expect(select(page)).toHaveValue(String(TWO));
});

// --- answers made by the test ------------------------------------------------------------------

test('late answers of an earlier filter, of a closed tab and after signing out are ignored', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const { page } = await open(aster);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await visit(page, birch);
  const hold = async (pattern) => {
    let release;
    const held = new Promise((done) => { release = done; });
    let reached;
    const asked = new Promise((done) => { reached = done; });
    await page.route(pattern, async (route) => {
      const response = await route.fetch();
      reached();
      await held;
      await route.fulfill({ response }).catch(() => {}); // the page may have given it up
    }, { times: 1 });
    return { asked, release };
  };
  // The first filter answers after the second.
  const slow = await hold(/result=loss/);
  await button(page, 'Поразки').click();
  await slow.asked;
  await button(page, 'Перемоги').click();
  await expect(rows(page)).toHaveCount(25);
  await expect(rows(page).locator('.res.win')).toHaveCount(25);
  slow.release();
  await page.waitForTimeout(200);
  await expect(rows(page).locator('.res.win')).toHaveCount(25);
  // A page that comes when another tab is open.
  const late = await hold(/cursor=/);
  await button(page, 'Показати ще').click();
  await late.asked;
  await tab(page, 'Друзі').click();
  late.release();
  await page.waitForTimeout(200);
  await expect(rows(page)).toHaveCount(0);
  await tab(page).click();
  await expect(rows(page)).toHaveCount(25);
  await expect(button(page, 'Усі')).toHaveAttribute('aria-pressed', 'true');
  // And after signing out.
  const last = await hold(/cursor=/);
  await button(page, 'Показати ще').click();
  await last.asked;
  await page.getByRole('link', { name: 'Безпека', exact: true }).click();
  await page.getByRole('button', { name: 'Вийти', exact: true }).click();
  await expect(page.locator('#auth-link')).toHaveText('Увійти');
  last.release();
  await page.waitForTimeout(200);
  await expect(page.locator('.me-battle')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Birch');
  expect(errors).toEqual([]);
});

test('errors: a retry without a list, a note under a list that stays, the tanks, the sign-in page', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const { page } = await open(aster);
  let answer = { status: 503, json: { error: 'unavailable' } };
  await page.route(ROUTE, (route) => (answer ? route.fulfill(answer) : route.fallback()));
  await visit(page, birch, 0);
  const alert = view(page).locator('.rt-history').getByRole('alert');
  await expect(alert).toHaveText('Не вдалося завантажити історію боїв');
  answer = { status: 429, json: { error: 'rate_limited' } };
  await button(page, 'Спробувати ще раз').click();
  await expect(alert).toContainText('Забагато запитів.');
  answer = null;
  await button(page, 'Спробувати ще раз').click();
  await expect(rows(page)).toHaveCount(25);

  const line = view(page).locator('.rt-history .me-status-line');
  answer = { status: 503, json: { error: 'unavailable' } };
  await button(page, 'Показати ще').press('Enter');
  await expect(line).toHaveText('Не вдалося завантажити історію. Спробуйте ще раз.');
  await expect(button(page, 'Показати ще')).toBeFocused();
  await focusWindow(page);
  await expect(line).toHaveText('Не вдалося оновити історію. Це попередній список.');
  await expect(rows(page)).toHaveCount(25);
  await button(page, 'Поразки').click();
  await expect(alert).toHaveText('Не вдалося завантажити історію боїв');
  await expect(rows(page)).toHaveCount(0);
  answer = null;
  await button(page, 'Спробувати ще раз').click();
  await expect(rows(page)).toHaveCount(20);
  await expect(button(page, 'Поразки')).toHaveAttribute('aria-pressed', 'true');

  // The tanks: a refusal leaves the list alone, and the next touch asks again.
  await page.route(TANKS, (route) => route.fulfill({ status: 429, json: { error: 'rate_limited' } }), { times: 1 });
  await select(page).focus();
  await expect(line).toContainText('Забагато запитів.');
  await expect(rows(page)).toHaveCount(20);
  await button(page, 'Поразки').focus();
  await select(page).focus();
  await expect(select(page).getByRole('option')).toHaveCount(3);

  // A cursor the server does not take any more, as after a change of its secret.
  await button(page, 'Усі').click();
  await expect(rows(page)).toHaveCount(25);
  await page.route(/cursor=/, (route) => route.fulfill({ status: 400, json: { error: 'bad_request' } }), { times: 1 });
  await button(page, 'Показати ще').click();
  await expect(line).toHaveText('');
  await expect(rows(page)).toHaveCount(25);
  answer = { status: 401, json: { error: 'login_required' } };
  await button(page, 'Перемоги').click();
  await expect(page).toHaveURL(/#\/auth\/login$/);
  await expect(page.locator('body')).not.toContainText('Birch');
});

test('markup in names is shown as text', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const evil = '<img src=x onerror="window.hacked=1">&amp;"\'';
  const { page } = await open(aster);
  await page.route(/\/social\/friends\/[^/]+$/, async (route) => {
    const json = await (await route.fetch()).json();
    json.person.name = evil;
    await route.fulfill({ json });
  });
  await page.route('**/data/vehicles.json*', async (route) => {
    const json = await (await route.fetch()).json();
    const list = json.data ?? json;
    for (const id of [ONE, TWO]) list[id] = { ...list[id], n: evil, fn: evil };
    await route.fulfill({ json });
  });
  await visit(page, birch);
  await expect(view(page).locator('h1, h2').first()).toHaveText(evil);
  await select(page).focus();
  await expect(select(page).getByRole('option')).toHaveCount(3);
  await expect(rows(page).first().locator('.tn')).toHaveText(evil);
  await expect(select(page).getByRole('option').nth(1)).toHaveText(evil);
  await expect(view(page).locator('img')).toHaveCount(0);
  // A tank id that is none, as only a broken answer could hold it.
  await page.route(ROUTE, async (route) => {
    const json = await (await route.fetch()).json();
    json.items[0] = Object.fromEntries(Object.keys(json.items[0]).map((key) => [key, key === 'ts' ? 1_790_000_000 : evil]));
    await route.fulfill({ json });
  });
  await button(page, 'Перемоги').click();
  await expect(rows(page)).toHaveCount(25);
  await expect(view(page).locator('img')).toHaveCount(0);
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
});

test('the history works from the keyboard and keeps the focus', async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  const { page } = await open(aster);
  await visit(page, birch);
  await tab(page).focus();
  await page.keyboard.press('Tab');
  if (!await select(page).evaluate((s) => s === document.activeElement)) await page.keyboard.press('Tab');
  await expect(select(page)).toBeFocused();
  await expect(select(page).getByRole('option')).toHaveCount(3);
  for (const name of ['Увесь час', '7 днів']) { await page.keyboard.press('Tab'); await expect(button(page, name)).toBeFocused(); }
  await page.keyboard.press('Enter');
  await expect(button(page, '7 днів')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, '7 днів')).toBeFocused();
  await expect(rows(page)).toHaveCount(25);
  await sort(page, 'Час').focus();
  await page.keyboard.press('Enter');
  await expect(sort(page, 'Час')).toHaveText('Час ▲');
  await expect(sort(page, 'Час')).toBeFocused();
  await expect(rows(page)).toHaveCount(25);
  await button(page, 'Показати ще').focus();
  await page.keyboard.press('Enter');
  await expect(rows(page)).toHaveCount(50);
  await expect(button(page, 'Показати ще')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Показати ще')).toBeHidden();
  await expect(view(page).getByRole('heading', { name: 'Історія боїв' })).toBeFocused();
});

for (const width of [1440, 390, 320]) test(`the history fits ${width} px in every state`, async ({ app, seed, open }) => {
  const { aster, birch } = await pair(app, seed);
  battle(app, 502, { ts: now() - 5, battles: 123, wins: 60, losses: 63, damage: 1_234_567, xp: 99_999 });
  const { page } = await open(aster);
  await page.setViewportSize({ width, height: 800 });
  await visit(page, birch);
  const check = async (name) => {
    await still(page);
    expect(await fits(page), name).toBe(true);
    // The card cuts off what is too wide, so the page alone does not tell.
    expect(await view(page).locator('.rt-history').evaluate((panel) => {
      const box = panel.getBoundingClientRect();
      return [...panel.querySelectorAll('.me-battle > div, .me-bhead > div, .me-filters *')].filter((cell) => {
        const { left, right, width: wide } = cell.getBoundingClientRect();
        return wide && (left < box.left || right > box.right);
      }).length;
    }), name).toBe(0);
    for (const target of await view(page).locator('.rt-history :is(button, select):visible').all()) {
      const lower = width > 760 && await target.evaluate((element) => element.matches('[data-days], [data-result], [data-sort], select'));
      expect((await target.boundingBox()).height, name).toBeGreaterThan(lower ? 29.9 : 43.9);
    }
  };
  await check('the list');
  await button(page, 'Нічиї').click();
  await expect(view(page)).toContainText('Боїв за цими умовами немає.');
  await check('no match');
  await page.route(ROUTE, (route) => route.fulfill({ status: 429, json: { error: 'rate_limited' } }));
  await button(page, 'Поразки').click();
  await expect(view(page).locator('.rt-history').getByRole('alert')).toBeVisible();
  await check('an error');
  await page.unroute(ROUTE);
  setLevels(app, birch, 'private', 'battles');
  await focusWindow(page);
  await expect(view(page)).toContainText(NOTHING);
  await check('nothing');
});

// --- the own dialog --------------------------------------------------------------------------------

test('the own dialog takes only checked values of the stored detail, whatever is in it', async ({ app, seed, open }) => {
  const evil = '<img src=x onerror="window.hacked=1">';
  const good = { battle: { map: { name: 'synthetic', display: 'Синтетична карта' } }, tank: { short_name: 'Тестовий танк' }, me: { assist_radio: 20, assist_track: 1234 }, economy: { xp_subtotal: 987 } };
  const cases = [
    ['a good one', deflateSync(JSON.stringify({ normalized: good })), ['Синтетична карта', 'Тестовий танк', '20', '1 234', '987']],
    ['markup', deflateSync(JSON.stringify({ normalized: { battle: { map: { display: evil } }, tank: { short_name: evil }, me: { assist_radio: evil, assist_track: { toString: evil } }, economy: { xp_subtotal: [evil] } } })), [evil, evil, '—', '—', '—']],
    ['other types', deflateSync(JSON.stringify({ normalized: { battle: { map: ['x'] }, tank: 5, me: { assist_radio: '20', assist_track: null }, economy: 'x' } })), ['—', '—', '—', '—', '—']],
    ['lists, objects and huge numbers', deflateSync(JSON.stringify({ normalized: { battle: { map: { display: ['a', 'list'] } }, tank: { short_name: { an: 'object' } }, me: { assist_radio: 1e300, assist_track: 5 }, economy: { xp_subtotal: -1e12 } } })), ['—', '—', '—', '5', '—']],
    ['long text', deflateSync(JSON.stringify({ normalized: { ...good, battle: { map: { display: 'М'.repeat(5000) } } } })), ['М'.repeat(80), 'Тестовий танк', '20', '1 234', '987']],
    ['no battle', deflateSync(JSON.stringify({ normalized: { tank: { short_name: 'Foreign' } } })), null],
    ['no detail', deflateSync('null'), null],
    ['not deflated', Buffer.from('{"normalized":{"foreign":1}}'), null],
    ['cut off', deflateSync(JSON.stringify({ normalized: good })).subarray(0, 40), null],
  ];
  const user = await seed({ google: 'g-dialog', games: [990] });
  cases.forEach(([, bytes], i) => {
    const ts = now() + 60 - i;
    battle(app, 990, { source: 'mod', arena_unique_id: String(411 + i), ts });
    app.db.prepare("INSERT INTO mod_battles(arena_unique_id,account_id,ts,received_at,summary,detail) VALUES (?,990,?,?,'{}',?)").run(String(411 + i), ts, now(), bytes);
  });
  const { page } = await open(user);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/#/me/battles/990');
  const details = page.locator('.me-battle').getByRole('button', { name: 'Деталі' });
  await expect(details).toHaveCount(cases.length);
  const dialog = page.getByRole('dialog', { name: 'Деталі бою' });
  for (const [i, [name, , wanted]] of cases.entries()) {
    await details.nth(i).click();
    if (wanted) {
      await expect(dialog.locator('dt'), name).toHaveText(['Карта', 'Танк', 'Допомога розвідкою', 'Допомога гусеницями', 'Базовий досвід']);
      expect((await dialog.locator('dd').allTextContents()).map((t) => t.replace(/\u00a0/g, ' ')), name).toEqual(wanted);
    } else await expect(dialog.getByRole('status'), name).toHaveText('Деталі бою недоступні.');
    await expect(dialog.locator('img')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Закрити' }).click();
    await expect(details.nth(i)).toBeFocused();
  }
  expect(errors).toEqual([]);
  expect(await page.evaluate(() => window.hacked)).toBeUndefined();
});
