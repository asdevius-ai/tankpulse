// Negative tests: the environment must not be able to reach production or any other origin.
import { test, expect } from './fixtures.mjs';

const PRODUCTION = [
  'https://wn8-tracker.koshyk-connector.workers.dev/api/players',
  'https://asdevius-ai.github.io/tankpulse/',
  'https://api.worldoftanks.eu/wot/account/list/',
  'https://api.worldoftanks.com/wot/account/list/',
  'https://poliroid.me/',
  'https://example.org/',
];

test('the served frontend config points at the test origin only', async ({ page, request }) => {
  const config = await (await request.get('/js/config.js')).text();
  expect(config).toContain('API_BASE: location.origin');
  expect(config).not.toMatch(/workers\.dev|github\.io|worldoftanks\.(eu|com)|WG_APP_ID: '[^']/);
  await page.goto('/');
  const base = await page.evaluate(async () => (await import('/js/config.js')).CONFIG.API_BASE);
  expect(base).toBe(new URL(page.url()).origin);
});

test('browser: requests to production and other origins cannot succeed', async ({ page, context }) => {
  context.allowExternal = true; // the attempts below are the point of the test
  await page.goto('/');
  for (const url of PRODUCTION) {
    const result = await page.evaluate((u) => fetch(u, { mode: 'no-cors' }).then(() => 'reached', () => 'failed'), url);
    expect(result, url).toBe('failed');
  }
  // The context guard recorded or the resolver refused every attempt; nothing was served.
  expect(context.external.every((o) => PRODUCTION.some((u) => u.startsWith(o)))).toBe(true);
});

test('browser: the host resolver alone refuses other hosts, without Playwright routing', async ({ browser, baseURL }) => {
  // A context without the route guard still cannot resolve anything but localhost.
  const raw = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await raw.newPage();
  await page.goto(baseURL + '/');
  for (const url of PRODUCTION) {
    expect(await page.evaluate((u) => fetch(u, { mode: 'no-cors' }).then(() => 'reached', () => 'failed'), url), url).toBe('failed');
  }
  await raw.close();
});

test('worker harness: the Worker process cannot call real origins', async ({ app }) => {
  app.allowBlocked = true;
  // The WG API host is a double; it still refuses anything the double does not know.
  for (const url of PRODUCTION) {
    await expect(app.server.workerFetch(url), url).rejects.toThrow(/Blocked outbound request|unexpected fetch/);
  }
  expect(app.server.blocked).toEqual(PRODUCTION.filter((u) => !u.includes('api.worldoftanks.eu'))
    .map((u) => new URL(u).origin));
});

test('mock services answer only the three provider hosts and refuse unknown paths', async ({ app }) => {
  app.allowBlocked = true;
  await expect(app.server.workerFetch('https://api.resend.com/unknown')).rejects.toThrow(/unexpected fetch/);
  await expect(app.server.workerFetch('https://oauth2.googleapis.com.evil.example/token')).rejects.toThrow(/Blocked/);
  await expect(app.server.workerFetch('http://api.resend.com/emails')).rejects.toThrow(/Blocked/);
});
