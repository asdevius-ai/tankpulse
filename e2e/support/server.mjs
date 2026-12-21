// Isolated HTTPS fixture for browser tests. It runs inside the Playwright worker process, so
// tests reach the database and the provider doubles directly: there are no seed or control
// endpoints, and nothing here is part of worker/src or staging.
//
// Isolation layers against real services:
//   1. the served config.js points the frontend at its own origin (like staging/build.mjs);
//   2. every outbound fetch of the Worker goes through guardedFetch: only the three provider
//      doubles are reachable, anything else throws and is recorded;
//   3. the browser resolves only localhost (see playwright.config.mjs) and the context
//      aborts every request to another origin (see fixtures.mjs).
import { createServer } from 'node:https';
import { once } from 'node:events';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import selfsigned from 'selfsigned';
import worker from '../../worker/src/index.js';
import { makeD1 } from '../../tests/d1-sqlite.mjs';
import { fixture, migrations, providers } from '../../tests/harness.mjs';

export const HOST = 'localhost';
const DOCS = resolve(fileURLToPath(new URL('../../docs/', import.meta.url)));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};
// Hosts the Worker may call, all answered by tests/harness.mjs doubles.
const MOCKED_HOSTS = new Set(['oauth2.googleapis.com', 'api.resend.com', 'api.worldoftanks.eu']);

export const TEST_CONFIG = (origin) => `export const CONFIG = {
  API_BASE: location.origin,
  WG_API: location.origin + '/disabled-wg',
  WG_APP_ID: '',
  REPO_URL: 'https://example.invalid/tankpulse',
};\n`;

export async function startServer() {
  const pems = await selfsigned.generate([{ name: 'commonName', value: HOST }], {
    days: 1, keySize: 2048, extensions: [{ name: 'subjectAltName', altNames: [{ type: 2, value: HOST }] }],
  });
  const state = { blocked: [], origin: '' };
  const doubles = { current: null };
  const env = {
    DB: null, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', APP_ORIGIN: '',
    AUTH_SECRET: crypto.randomUUID() + crypto.randomUUID(),
    GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret', WG_APPLICATION_ID: 'wgid',
    RESEND_API_KEY: 're_test', EMAIL_ALLOWLIST: '',
  };

  // Layer 2. Replaces the global fetch of this process, which the Worker code uses.
  const guardedFetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (!MOCKED_HOSTS.has(url.hostname) || url.protocol !== 'https:') {
      state.blocked.push(url.origin);
      throw new Error('Blocked outbound request in E2E: ' + url.origin);
    }
    return doubles.current.fetch(input, init);
  };
  globalThis.fetch = guardedFetch;

  function reset(extraEnv = {}) {
    const DB = makeD1();
    for (const sql of migrations) DB.raw.exec(sql);
    DB.raw.exec(fixture);
    env.DB = DB;
    Object.assign(env, { EMAIL_ALLOWLIST: '' }, extraEnv);
    doubles.current = providers();
    state.blocked.length = 0;
    return { db: DB.raw, ...doubles.current };
  }

  function serveStatic(pathname, res) {
    const rel = normalize(decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
    const file = join(DOCS, rel);
    if (!file.startsWith(DOCS + sep) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404, { 'Cache-Control': 'no-store' });
      return res.end('not found');
    }
    const body = rel === sep + 'js' + sep + 'config.js' ? TEST_CONFIG() : readFileSync(file);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store',
    });
    res.end(body);
  }

  const server = createServer({ key: pems.private, cert: pems.cert }, async (req, res) => {
    try {
      const url = new URL(req.url, state.origin);
      if (!url.pathname.startsWith('/api/') && url.pathname !== '/api' && url.pathname !== '/battle') {
        return serveStatic(url.pathname, res);
      }
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const headers = new Headers(req.headers);
      headers.set('CF-Connecting-IP', '127.0.0.1');
      const request = new Request(state.origin + req.url, {
        method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks),
      });
      const out = await worker.fetch(request, env, { waitUntil() {} });
      const outHeaders = {};
      for (const [k, v] of out.headers) if (k !== 'set-cookie') outHeaders[k] = v;
      const cookies = out.headers.getSetCookie();
      if (cookies.length) outHeaders['set-cookie'] = cookies;
      res.writeHead(out.status, outHeaders);
      res.end(Buffer.from(await out.arrayBuffer()));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end('e2e server error');
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  state.origin = `https://${HOST}:${port}`;
  env.APP_ORIGIN = state.origin;
  reset();

  return {
    origin: state.origin,
    env,
    blocked: state.blocked,
    reset,
    // Used by the negative test: what the Worker's own fetch does with a real origin.
    workerFetch: (url) => globalThis.fetch(url),
    close: () => new Promise((done) => server.close(done)),
  };
}
