// Phase 11.2: the public page «Правила» at #/rules.
import { readFileSync } from 'node:fs';
import { test, expect } from './fixtures.mjs';
import { apiSend, fits, setProfile, widerText, currentSiteLink } from './support/helpers.mjs';
import { RULES } from '../docs/js/rules.js';

const URL_RULES = '/#/rules';
const view = (page) => page.locator('.rules-page');
const rule = (page, n) => view(page).locator('#rule-' + n);
const plain = (text) => text.replace(/\*\*/g, '').replace(/'/g, '’').replace(/\s+/g, ' ').trim();

// Headings, list items and table cells of the document in order. The paragraph under the title is about
// the technical documents and is not on the page.
function documentWords() {
  const words = [];
  for (const line of readFileSync(new URL('../project-docs/MODERATION_RULES.md', import.meta.url), 'utf8').split(/\r?\n/)) {
    const heading = line.match(/^#{1,2} (.+)$/);
    const item = line.match(/^(?:\d+\.|-) (.+)$/);
    if (heading) words.push(plain(heading[1]));
    else if (item) words.push(plain(item[1]));
    else if (line.startsWith('|') && !/^\|[-| ]+\|$/.test(line)) words.push(...line.split('|').slice(1, -1).map(plain));
  }
  return words;
}

test('a guest reads the rules, word for word as the document says them', async ({ page }) => {
  await page.goto(URL_RULES);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Правила TankPulse');
  const shown = await view(page).evaluate((root) => [...root.querySelectorAll('h1, h2, li, th, td')].map((node) => node.textContent));
  expect(shown.map(plain)).toEqual(documentWords());
  await expect(view(page).locator('tbody tr')).toHaveCount(RULES.length);
  await expect(view(page)).toContainText('Рішення адміністратора остаточне й не обговорюється.');
  await expect(currentSiteLink(page)).toHaveCount(0);
});

test('the page asks the server nothing', async ({ page }) => {
  await page.goto('/#/services');
  await expect(page.locator('#app > *').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  const asked = [];
  page.on('request', (request) => { if (new URL(request.url()).pathname.startsWith('/api/')) asked.push(request.url()); });
  await page.getByRole('link', { name: 'Правила', exact: true }).click();
  await expect(view(page)).toBeVisible();
  await view(page).getByRole('link', { name: 'Правило 3', exact: true }).click();
  await expect(rule(page, 3)).toHaveClass(/\bon\b/);
  expect(asked).toEqual([]);
});

test('a link to one rule scrolls to it and marks it, and the back button follows', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto(URL_RULES + '/7');
  await expect(rule(page, 7)).toHaveClass(/\bon\b/);
  await expect(rule(page, 7)).toBeFocused();
  await expect(rule(page, 7)).toBeInViewport();
  await page.evaluate(() => { window.drawn = document.querySelector('.rules-page'); });
  await view(page).getByRole('link', { name: 'Правило 8', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#\/rules\/8$/);
  await expect(rule(page, 8)).toBeFocused();
  await expect(view(page).locator('tr.on')).toHaveCount(1);
  await page.goBack();
  await expect(rule(page, 7)).toBeFocused();
  await expect(rule(page, 7)).toHaveAttribute('aria-current', 'true');
  await expect(rule(page, 8)).not.toHaveClass(/\bon\b/);
  // The page is not drawn again: nothing comes in twice.
  expect(await page.evaluate(() => window.drawn === document.querySelector('.rules-page'))).toBe(true);
  await page.goto('/#/rules/99');
  await expect(view(page)).toBeVisible();
  await expect(view(page).locator('tr.on')).toHaveCount(0);
  await page.goto('/#/services');
  await expect(view(page)).toHaveCount(0);
});

test('leaving the site and coming back keeps the page', async ({ page }) => {
  await page.goto(URL_RULES);
  await expect(view(page)).toBeVisible();
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  await expect(view(page)).toBeVisible();
});

test('a waiting invitation is not lost on a look at the rules', async ({ app, seed, page, open }) => {
  const host = await seed({ google: 'g-rules-host' });
  setProfile(app, host, { name: 'Birch' });
  const owner = await open(host);
  const code = (await apiSend(owner.page, 'POST', '/api/me/invites/link', {})).body.link.code;
  app.env.EMAIL_SIGNUP = 'enabled';
  await page.goto('/#/invite/' + code);
  await expect(page.locator('.auth')).toBeVisible();
  await page.goto('/#/auth/register');
  await page.locator('.rules-line').getByRole('link').click();
  await expect(view(page)).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem('tankpulse-invite'))).toContain(code);
});

for (const width of [390, 320]) {
  test(`at ${width} px the table is cards and nothing scrolls sideways`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(URL_RULES);
    const inside = () => view(page).locator('.me-table').evaluate((frame) => frame.scrollWidth <= frame.clientWidth);
    expect(await rule(page, 1).evaluate((row) => getComputedStyle(row).display)).toBe('grid');
    expect(await fits(page) && await inside()).toBe(true);
    // Headings have wider letters to start with, so they need more to grow by the same share.
    await widerText(page, { measure: '.rules-page h2', spacing: '.2em' });
    expect(await fits(page) && await inside()).toBe(true);
    for (const link of [view(page).getByRole('link', { name: 'Правило 1', exact: true }), page.locator('.foot a')]) {
      const box = await link.boundingBox();
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  });
}

test('with reduced motion nothing on the page moves', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(URL_RULES + '/2');
  await expect.poll(() => view(page).evaluate((root) => root.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length)).toBe(0);
});

for (const signup of ['enabled', undefined]) {
  test(`registration names the rules, mail sign-up ${signup ? 'open' : 'closed'}`, async ({ page, app }) => {
    app.env.EMAIL_SIGNUP = signup;
    await page.goto('/#/auth/register');
    const line = page.locator('.rules-line');
    await expect(line).toHaveText('Користуючись профілем, дотримуйтесь правил');
    await line.getByRole('link', { name: 'правил' }).click();
    await expect(view(page)).toBeVisible();
    await page.goto('/#/auth/forgot');
    await expect(page.locator('.auth')).toBeVisible();
    await expect(page.locator('.rules-line')).toHaveCount(0);
  });
}
