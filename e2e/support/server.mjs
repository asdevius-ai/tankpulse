// Isolated HTTPS fixture for browser tests. It runs inside the Playwright worker process, so
// tests reach the database and the provider doubles directly: there are no seed or control
// endpoints, and nothing here is part of worker/src or staging. Only the CSP comes from staging.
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
import { poll } from '../../worker/src/poll.js';
import { PAGE_GUARD } from '../../staging/index.js';

export const HOST = 'localhost';
const DOCS = resolve(fileURLToPath(new URL('../../docs/', import.meta.url)));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};
// Hosts the Worker may call, all answered by tests/harness.mjs doubles.
const MOCKED_HOSTS = new Set(['oauth2.googleapis.com', 'api.resend.com', 'api.worldoftanks.eu']);

// Synthetic identities only. A real-looking recipient or account would be a test bug, so the
// doubles refuse it instead of answering: test emails end in @example.test, WG account ids
// stay below the range real accounts use.
export const SYNTHETIC_MAIL = /@example\.test$/;
export const MAX_SYNTHETIC_ACCOUNT = 1_000_000;

// A small WG game world for the poller (account/info with statistics, tanks/stats).
function makeWorld(now) {
  const accounts = {};
  const zero = (battles) => ({ battles, wins: 0, losses: 0, damage_dealt: 0, spotted: 0, frags: 0,
    dropped_capture_points: 0, survived_battles: 0, xp: 0 });
  return {
    accounts,
    add(id, battles = 100) {
      accounts[id] = { nickname: 'P' + id, battles, last: now() - 7200, tanks: { 1: zero(battles) } };
    },
    play(id, damage = 1000) {
      const a = accounts[id];
      a.battles++;
      a.last = now() - 60;
      a.tanks[1].battles++;
      a.tanks[1].wins++;
      a.tanks[1].damage_dealt += damage;
      a.tanks[1].xp += 500;
    },
    answer(url) {
      const data = {};
      for (const id of url.searchParams.get('account_id').split(',')) {
        const a = accounts[id];
        if (!a) continue;
        data[id] = url.pathname.endsWith('/account/info/')
          ? { nickname: a.nickname, last_battle_time: a.last, updated_at: a.last, statistics: { random: { battles: a.battles } } }
          : Object.entries(a.tanks).map(([tank_id, random]) => ({ tank_id: Number(tank_id), random: { ...random } }));
      }
      return Response.json({ status: 'ok', data });
    },
  };
}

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
  const world = { current: null };
  const env = {
    DB: null, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', APP_ORIGIN: '',
    AUTH_SECRET: crypto.randomUUID() + crypto.randomUUID(),
    GOOGLE_CLIENT_ID: 'gid', GOOGLE_CLIENT_SECRET: 'gsecret', WG_APPLICATION_ID: 'wgid',
    RESEND_API_KEY: 're_test', EMAIL_ALLOWLIST: '', EMAIL_SIGNUP: 'enabled',
  };

  // Layer 2. Replaces the global fetch of this process, which the Worker code uses.
  const guardedFetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (!MOCKED_HOSTS.has(url.hostname) || url.protocol !== 'https:') {
      state.blocked.push(url.origin);
      throw new Error('Blocked outbound request in E2E: ' + url.origin);
    }
    if (url.hostname === 'api.resend.com' && init && typeof init.body === 'string') {
      const to = [].concat(JSON.parse(init.body).to || []);
      if (!to.length || !to.every((a) => SYNTHETIC_MAIL.test(a))) {
        state.blocked.push('non-synthetic recipient');
        throw new Error('Refused non-synthetic mail recipient in E2E');
      }
    }
    if (url.hostname === 'api.worldoftanks.eu' && url.searchParams.has('account_id')) {
      const ids = url.searchParams.get('account_id').split(',').map(Number);
      if (!ids.every((n) => Number.isSafeInteger(n) && n > 0 && n < MAX_SYNTHETIC_ACCOUNT)) {
        state.blocked.push('non-synthetic account');
        throw new Error('Refused non-synthetic WG account id in E2E');
      }
      if (url.searchParams.has('extra')) return world.current.answer(url);
    }
    return doubles.current.fetch(input, init);
  };
  globalThis.fetch = guardedFetch;

  function reset(extraEnv = {}) {
    const DB = makeD1();
    for (const sql of migrations) DB.raw.exec(sql);
    DB.raw.exec(fixture);
    env.DB = DB;
    // The letters of Phase 08 are off unless a test switches them on.
    Object.assign(env, { EMAIL_ALLOWLIST: '', EMAIL_SIGNUP: 'enabled', NOTIFY_MAIL: undefined, INVITE_MAIL: undefined,
      INVITE_KEYS: undefined,
      // Phase 11: on unless a test switches it off.
      MODERATION: 'enabled' }, extraEnv);
    doubles.current = providers();
    world.current = makeWorld(() => Math.floor(Date.now() / 1000));
    world.current.add(1, 4); // the fixture player, so a poll finds every active player
    state.blocked.length = 0;
    const game = world.current;
    return {
      db: DB.raw, ...doubles.current,
      world: Object.assign(game, {
        // One poll over the active, unpaused players, as the cron does.
        poll: async (at = Math.floor(Date.now() / 1000) - 30) => {
          const log = console.log; // the poller prints its summary; keep test output quiet
          console.log = () => {};
          try {
            return await poll({ DB, USER_CORE: 'enabled', WG_APP_ID: 'wgid' }, at);
          } finally {
            console.log = log;
          }
        },
      }),
    };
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
    for (const [name, value] of Object.entries(PAGE_GUARD)) res.setHeader(name, value);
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
    workerFetchInit: (url, init) => globalThis.fetch(url, init),
    close: () => new Promise((done) => server.close(done)),
  };
}
