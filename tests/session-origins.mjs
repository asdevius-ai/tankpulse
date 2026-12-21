// Disposable HTTPS fixture. Resolve every test hostname to loopback.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:https';
import { once } from 'node:events';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const { private: key, cert } = await require('selfsigned').generate();
const calls = [];
let session = '';
const server = createServer({ key, cert }, (req, res) => {
  const host = 'https://' + req.headers.host;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/html');
  if (host === api && req.url === '/callback') {
    session = crypto.randomUUID();
    res.setHeader('Set-Cookie', '__Host-test=' + session + '; Path=/; Secure; HttpOnly; SameSite=Lax');
  }
  if (host === api && req.url === '/session') {
    const origin = req.headers.origin;
    const allowed = origin === site || origin === api;
    if (allowed) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'X-CSRF');
      res.setHeader('Access-Control-Allow-Methods', 'POST');
    }
    const cookie = req.headers.cookie === '__Host-test=' + session;
    calls.push([req.method, cookie]);
    if (req.method === 'OPTIONS') res.writeHead(allowed ? 204 : 403);
    else if (!allowed || !cookie || req.headers['x-csrf'] !== 'probe') res.writeHead(403);
    return res.end();
  }
  res.end('<html></html>');
});
const site = new URL(process.env.FRONTEND_URL).origin;
const api = new URL(process.env.BACKEND_URL).origin;
assert.ok([site, api].every((url) => url.startsWith('https://')));
server.listen(0, '127.0.0.1');
await once(server, 'listening');
let browser;
try {
  browser = await chromium.launch({
    channel: process.argv[2] || 'chrome',
    args: ['--no-proxy-server', '--host-resolver-rules=MAP * 127.0.0.1:' + server.address().port],
  });
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await client.send('Network.enable');
  await client.send('Network.setCookieControls', {
    enableThirdPartyCookieRestriction: true,
    disableThirdPartyCookieMetadata: true,
    disableThirdPartyCookieHeuristics: true,
  });
  const probe = (csrf = 'probe') => page.evaluate(async ({api, csrf}) => {
    const r = await fetch(api + '/session', {
      method: 'POST', credentials: 'include', headers: { 'X-CSRF': csrf },
    });
    return r.status;
  }, { api, csrf });
  await page.goto(api + '/callback');
  assert.equal(await probe(), 200);
  assert.equal(await probe('wrong'), 403);
  await page.goto(site);
  assert.equal(await probe(), 403);
  await page.goto('https://unrelated.invalid');
  await assert.rejects(probe(), /Failed to fetch/);
  assert.deepEqual(calls, [['POST', true], ['POST', true], ['OPTIONS', false], ['POST', false], ['OPTIONS', false]]);
  console.log(browser.version(), 'same-origin OK, cross-site cookie absent, bad CSRF and foreign preflight denied');
} finally {
  await browser?.close();
  server.close();
}
