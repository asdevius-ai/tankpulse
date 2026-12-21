import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { makeD1 } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';

const origin = process.env.STAGING_URL;
assert.match(origin, /^https:\/\/tankpulse-phase02-staging\.[a-z0-9-]+\.workers\.dev$/);
const { STAGE_KEY } = JSON.parse(readFileSync(process.env.STAGING_SECRETS, 'utf8'));
assert.ok(STAGE_KEY);
const headers = { 'X-Stage-Key': STAGE_KEY };
const get = (path, method = 'GET') => fetch(origin + path, {
  method, headers: { ...headers, Origin: origin }, redirect: 'error',
});
const mode = process.argv[2];

async function legacy() {
  const DB = makeD1();
  DB.raw.exec(readFileSync(new URL('../staging/fixture.sql', import.meta.url), 'utf8'));
  for (const path of ['players', 'aggregate?n=2', 'aggregate?from=1&to=20', 'records?account_id=1&limit=1',
    'records?account_id=1&before_ts=20&before_id=2', 'battle?account_id=1&arena=42', 'records',
    'battle?account_id=1&arena=99', 'status']) {
    const url = '/api/' + path;
    const expected = await worker.fetch(new Request(origin + url), { DB }, {});
    const actual = await get(url);
    assert.equal(actual.status, expected.status, path);
    assert.equal(actual.headers.get('content-type'), expected.headers.get('content-type'));
    assert.deepEqual(Buffer.from(await actual.arrayBuffer()), Buffer.from(await expected.arrayBuffer()), path);
  }
  console.log('Legacy API: 9 responses match unmigrated tracker');
}

async function probe(action) {
  const r = await get('/_probe/' + action, 'POST');
  const body = await r.json();
  if (r.status === 409) return body.reason;
  assert.equal(r.status, 200, action);
  assert.ok(body.ok);
  return 'ok';
}

async function races() {
  assert.equal(process.env.CONFIRM_EMPTY_CORE, 'tankpulse-phase02-staging');
  const race = async (actions, reason) => {
    const results = await Promise.all(actions.map(probe));
    assert.deepEqual(results.sort(), ['ok', reason].sort(), actions.join(' '));
    console.log(actions.join(' / '), results);
  };
  await race(['duplicate','duplicate'], 'UNIQUE');
  await Promise.all(['a','b'].map(probe));
  await race(['claim-a','claim-b'], 'UNIQUE');
  await race(['second','third'], 'NOT NULL');
  await fullSlots();
  assert.equal(await probe('primary'), 'ok');
  assert.equal(await probe('conflict'), 'UNIQUE');
  assert.equal(await probe('fk'), 'FOREIGN KEY');
  await race(['last-google','last-wg'], 'last login');
  assert.equal(await probe('pause'), 'ok');
  await Promise.all(['repeat','repeat'].map(probe));
  console.log('Additional slot, primary, FK, pause and repeat requests checked');
}

async function fullSlots() {
  const attempts = await Promise.all(['third', 'fourth'].map(probe));
  // Account 3 may have already won the race for slot 2.
  assert.ok(['NOT NULL', 'UNIQUE'].includes(attempts[0]));
  assert.equal(attempts[1], 'NOT NULL');
  console.log('Concurrent full-slot attempts', attempts);
}

async function browserTest(channel) {
  const { chromium } = createRequire(import.meta.url)('playwright-core');
  const browser = await chromium.launch({ channel });
  try {
    const ctx = await browser.newContext({ serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const client = await ctx.newCDPSession(page);
    await client.send('Network.enable');
    await client.send('Network.setCookieControls', {
      enableThirdPartyCookieRestriction: true,
      disableThirdPartyCookieMetadata: true,
      disableThirdPartyCookieHeuristics: true,
    });
    const failures = [], seen = new Set();
    page.on('pageerror', (e) => failures.push(e.message));
    page.on('response', (r) => {
      if (r.status() >= 400) failures.push(new URL(r.url()).pathname);
      seen.add(new URL(r.url()).pathname);
    });
    await ctx.route('**/*', (route) => {
      const r = route.request();
      if (new URL(r.url()).origin !== origin) {
        failures.push('external request');
        return route.abort();
      }
      return route.continue({ headers: { ...r.headers(), ...headers } });
    });
    assert.equal((await page.goto(origin)).status(), 200);
    await page.waitForFunction((name) => document.querySelector('#app')?.innerText.includes(name),
      mode === 'final' ? 'Fixture' : 'SyntheticOne', { timeout: 10000 }).catch(() => {
        throw new Error('Missing fixture: ' + JSON.stringify({ failures, seen: [...seen] }));
      });
    assert.deepEqual(failures, []);
    for (const path of ['/css/style.css','/js/app.js','/js/config.js','/data/vehicles.json','/api/players']) {
      assert.ok(seen.has(path), path);
    }
    assert.ok(await page.evaluate(() => isSecureContext && document.styleSheets[0].cssRules.length > 0));
    if (mode === 'cookies') {
      const call = (action) => page.evaluate(async (action) => {
        const r = await fetch('/_probe/' + action, { method: 'POST', credentials: 'same-origin' });
        return (await r.json()).sent;
      }, action);
      assert.equal(await call('set'), false);
      const cookie = (await ctx.cookies(origin)).find((c) => c.name === '__Host-phase02');
      assert.ok(cookie.secure && cookie.httpOnly && cookie.sameSite === 'Lax' && cookie.path === '/');
      assert.equal(cookie.domain, new URL(origin).hostname);
      assert.equal(await page.evaluate(() => document.cookie.includes('__Host-phase02')), false);
      assert.equal(await call('check'), true);
      assert.equal(await call('clear'), true);
      assert.equal(await call('check'), false);
      await call('expire');
      assert.equal(await call('check'), true);
      await new Promise((resolve) => setTimeout(resolve, 2600));
      assert.equal(await call('check'), false);
    }
    console.log(channel, browser.version(), mode, 'OK');
  } finally {
    await browser.close();
  }
}

if (mode === 'api') await legacy();
else if (mode === 'races') await races();
else if (mode === 'full') await fullSlots();
else if (['cookies','final'].includes(mode)) {
  for (const path of ['/', '/js/app.js', '/api/players', '/_probe/check']) {
    assert.equal((await fetch(origin + path, { redirect: 'error' })).status, 404);
  }
  for (const path of ['/api/unknown','/api/admin/poll','/missing.css','/files/battlesync-install.bat']) {
    const response = await get(path);
    assert.equal(response.status, 404, path);
    if (path.startsWith('/api/')) assert.equal((await response.json()).error, 'not found');
  }
  assert.equal((await get('/battle', 'POST')).status, 404);
  if (mode === 'final') assert.equal((await get('/_probe/set', 'POST')).status, 404);
  for (const channel of ['chrome','msedge']) await browserTest(channel);
} else throw new Error('Expected api, races, cookies or final');
