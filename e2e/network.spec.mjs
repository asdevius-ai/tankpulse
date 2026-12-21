// Bypass attempts. The Chromium contexts below have NO Playwright route guard: what stops
// them is the browser-level resolver rule and the dead proxy from playwright.config.mjs.
// Targets are documentation-range or reserved addresses, so even a failing guard would not
// reach a real service. Scope of the claim: isolation inside the browser and inside the
// Worker process. It is not an operating-system or network-level firewall.
import { test, expect } from './fixtures.mjs';
import { SYNTHETIC_MAIL, MAX_SYNTHETIC_ACCOUNT } from './support/server.mjs';

const DIRECT = ['https://192.0.2.1/', 'https://198.51.100.7:8443/x', 'https://[2001:db8::1]/', 'https://203.0.113.9/api'];

async function rawPage(browser, baseURL) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto(baseURL + '/');
  return { context, page };
}

test('direct IP addresses and IPv6 literals are refused by the browser itself', async ({ browser, baseURL }) => {
  const { context, page } = await rawPage(browser, baseURL);
  try {
    for (const url of DIRECT) {
      const out = await page.evaluate((u) => fetch(u, { mode: 'no-cors' }).then(() => 'reached', () => 'failed'), url);
      expect(out, url).toBe('failed');
    }
    for (const url of DIRECT) {
      // Navigation reports why: the request was handed to the closed local proxy. Each attempt
      // gets its own page, because a failed navigation leaves the old one on an error page.
      const probe = await context.newPage();
      const error = await probe.goto(url).then(() => 'loaded', (e) => e.message);
      expect(error, url).toMatch(/ERR_PROXY_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED/);
      await probe.close();
    }
  } finally {
    await context.close();
  }
});

test('WebSocket and EventSource to other hosts fail', async ({ browser, baseURL }) => {
  const { context, page } = await rawPage(browser, baseURL);
  try {
    const result = await page.evaluate(() => new Promise((resolve) => {
      const out = {};
      const done = () => { if ('ws' in out && 'es' in out) resolve(out); };
      const ws = new WebSocket('wss://198.51.100.7/socket');
      ws.onopen = () => { out.ws = 'open'; done(); };
      ws.onerror = () => { out.ws = 'error'; done(); };
      const es = new EventSource('https://example.org/events');
      es.onopen = () => { out.es = 'open'; done(); };
      es.onerror = () => { out.es = 'error'; es.close(); done(); };
    }));
    expect(result).toEqual({ ws: 'error', es: 'error' });
  } finally {
    await context.close();
  }
});

test('a redirect from the test origin to another origin cannot be followed', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: 'block' });
  try {
    // A local handler plays a hostile redirect; the target itself is still unreachable.
    await context.route(baseURL + '/hop', (route) => route.fulfill({ status: 302, headers: { location: 'https://198.51.100.7/landing' } }));
    const page = await context.newPage();
    await page.goto(baseURL + '/');
    const viaFetch = await page.evaluate(async (u) => fetch(u, { redirect: 'follow' }).then(() => 'reached', () => 'failed'), baseURL + '/hop');
    expect(viaFetch).toBe('failed');
    const probe = await context.newPage();
    const error = await probe.goto(baseURL + '/hop').then(() => 'loaded', (e) => e.message);
    expect(error).toMatch(/ERR_PROXY_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED/);
  } finally {
    await context.close();
  }
});

test('sendBeacon, image and script tags to other hosts leave nothing reachable', async ({ browser, baseURL }) => {
  const { context, page } = await rawPage(browser, baseURL);
  try {
    const out = await page.evaluate(() => new Promise((resolve) => {
      const results = { image: 'pending', script: 'pending' };
      const check = () => { if (!Object.values(results).includes('pending')) resolve(results); };
      const img = new Image();
      img.onload = () => { results.image = 'loaded'; check(); };
      img.onerror = () => { results.image = 'failed'; check(); };
      img.src = 'https://203.0.113.9/pixel.png';
      const s = document.createElement('script');
      s.onload = () => { results.script = 'loaded'; check(); };
      s.onerror = () => { results.script = 'failed'; check(); };
      s.src = 'https://198.51.100.7/a.js';
      document.head.append(s);
      navigator.sendBeacon('https://203.0.113.9/beacon', 'x');
    }));
    expect(out).toEqual({ image: 'failed', script: 'failed' });
  } finally {
    await context.close();
  }
});

test('the doubles refuse real-looking test data instead of answering it', async ({ app }) => {
  app.allowBlocked = true;
  // A real recipient, a real-looking WG account id.
  await expect(app.server.workerFetchInit('https://api.resend.com/emails', {
    method: 'POST', body: JSON.stringify({ to: ['someone@gmail.com'], subject: 's' }),
  })).rejects.toThrow(/non-synthetic mail/);
  await expect(app.server.workerFetch('https://api.worldoftanks.eu/wot/account/info/?account_id=594820217&extra=x'))
    .rejects.toThrow(/non-synthetic WG account/);
  expect(SYNTHETIC_MAIL.test('owner@example.test')).toBe(true);
  expect(SYNTHETIC_MAIL.test('owner@example.test.evil.com')).toBe(false);
  expect(MAX_SYNTHETIC_ACCOUNT).toBeLessThan(10_000_000);
  // A real Google client id or WG application id is not what the test environment holds.
  expect(app.env.GOOGLE_CLIENT_ID).toBe('gid');
  expect(app.env.WG_APPLICATION_ID).toBe('wgid');
  expect(app.env.RESEND_API_KEY).toBe('re_test');
});
