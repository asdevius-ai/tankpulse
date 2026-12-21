// Screenshots of the prototypes (file://, no server, no network). Synthetic data only.
//   node design/phase-05.4/tools/capture-prototypes.mjs            all concepts
//   node design/phase-05.4/tools/capture-prototypes.mjs a b        selected concepts
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const concepts = process.argv.slice(2).length ? process.argv.slice(2) : ['a', 'b', 'c', 'd'];
const SECTIONS = ['overview', 'stats', 'battles', 'games', 'settings', 'security'];
const STATES = ['two', 'one', 'new', 'nohistory', 'paused', 'nokey', 'empty', 'error', 'loading', 'reauth'];

const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND'] });
const problems = [];

async function open(concept, { state = 'two', section = 'overview', mobile = false }) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: mobile, hasTouch: mobile,
    deviceScaleFactor: 1, reducedMotion: 'reduce', colorScheme: 'dark',
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`${concept}/${section}/${state}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${concept}/${section}/${state} console: ${m.text()}`); });
  page.on('request', (r) => { if (!r.url().startsWith('file:')) problems.push(`external request ${r.url()}`); });
  await page.goto(pathToFileURL(`${ROOT}${concept}.html`).href + `?state=${state}#/${section}`);
  await page.waitForSelector('#app > *');
  if (concept === 'd' && await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) {
    problems.push(`horizontal overflow in D / ${section} / ${state} / ${mobile ? 'mobile' : 'desktop'}`);
  }
  return { context, page };
}

// Full-page shots through a tall viewport, so fixed bars (the mobile bottom nav) stay where a user sees them.
async function fit(page, mobile) {
  const h = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.setViewportSize({ width: mobile ? 390 : 1440, height: Math.min(h, 6000) });
}

for (const c of concepts) {
  // main screens: desktop full page (default state), mobile full page for three sections
  mkdirSync(`${ROOT}shots/${c}/states`, { recursive: true });
  for (const section of SECTIONS) {
    for (const mobile of [false, true]) {
      if (mobile && c !== 'd' && section === 'security') continue;
      const { context, page } = await open(c, { section, mobile });
      await fit(page, mobile);
      await page.screenshot({ path: `${ROOT}shots/${c}/${section}${mobile ? '-mobile' : ''}.jpg`, type: 'jpeg', quality: 82 });
      await context.close();
    }
  }
  // states: viewport-sized, the section where the state is visible
  const where = { empty: 'battles', reauth: 'security', nokey: 'games', paused: 'overview' };
  for (const state of STATES) {
    const { context, page } = await open(c, { state, section: where[state] || 'overview' });
    if (c === 'd' && state === 'reauth') await page.locator('[data-act=reauth]').first().click();
    await page.screenshot({ path: `${ROOT}shots/${c}/states/${state}.jpg`, type: 'jpeg', quality: 80 });
    await context.close();
  }
  // mobile states that matter most
  for (const state of c === 'd' ? ['new', 'paused', 'error', 'reauth'] : ['new', 'paused', 'error']) {
    const { context, page } = await open(c, { state, mobile: true, section: state === 'reauth' ? 'security' : 'overview' });
    if (state === 'reauth') await page.locator('[data-act=reauth]').first().click();
    await page.screenshot({ path: `${ROOT}shots/${c}/states/${state}-mobile.jpg`, type: 'jpeg', quality: 80 });
    await context.close();
  }
}
await browser.close();
console.log(problems.length ? 'PROBLEMS:\n' + [...new Set(problems)].join('\n') : 'no page errors, no external requests');
if (problems.length) process.exitCode = 1;
