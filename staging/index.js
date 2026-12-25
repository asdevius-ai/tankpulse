import { handleRequest } from '../worker/src/api.js';
import { poll } from '../worker/src/poll.js';
import { b64url, clientNetwork, cookieValue, hmac, now, safeEqual, setCookie } from '../worker/src/auth/common.js';
import { audit, hit } from '../worker/src/auth/guard.js';
import { isMePath } from '../worker/src/auth/me.js';
import { isStaffPath } from '../worker/src/auth/staff.js';

// Access to staging needs either the X-Stage-Key header (automated checks) or a gate cookie
// obtained by posting the key once in a form. The key never travels in a URL. The Lax cookie
// rides along with top-level returns from Google and WG and with clicked email links.
const GATE = '__Host-tankpulse-stage';
const GATE_TTL = 7 * 86400;
const AUTH_VARS = ['USER_CORE', 'AUTH_SESSIONS', 'APP_ORIGIN', 'AUTH_SECRET', 'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET', 'WG_APPLICATION_ID', 'RESEND_API_KEY', 'EMAIL_FROM', 'EMAIL_ALLOWLIST',
  'EMAIL_SIGNUP', 'RATE_LIMITER', 'MODERATION',
  // Phase 08 letters. Allowed but not set anywhere: see project-docs/LETTERS_CHECKLIST.md.
  'NOTIFY_MAIL', 'INVITE_MAIL', 'INVITE_KEYS'];

// Phase 04 (ADR-012): real WG polling only for the accounts the owner allowed (secret
// STAGE_POLL_ACCOUNTS, at most two), only while STAGE_POLL_UNTIL is in the future. Cron is
// opt-in at build time; a manual poll needs the X-Stage-Key header, never the cookie.
const MAX_POLL_ACCOUNTS = 2;
function pollEnv(env) {
  const ids = String(env.STAGE_POLL_ACCOUNTS || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (env.STAGE_POLL !== 'enabled' || !env.WG_APPLICATION_ID || ids.length > MAX_POLL_ACCOUNTS) return null;
  return { DB: env.DB, USER_CORE: env.USER_CORE, WG_APP_ID: env.WG_APPLICATION_ID, POLL_ACCOUNTS: ids.join(','),
    RATING_CRON: env.RATING_CRON };
}
const pollOpen = (env) => Number(env.STAGE_POLL_UNTIL) > now();

// What the operator sees of a poll: counts only, no account IDs or nicknames.
const pollReport = (s) => ({ at: s.at, players: s.players, active: s.active.length, skipped: s.skipped || 0,
  subrequests: s.stats.subrequests, wg_calls: s.stats.wgCalls, retries: s.stats.retries,
  errors: s.stats.errors.length, wall_ms: s.wall_ms });

const configured = (env) => env.STAGE === 'phase02' && typeof env.STAGE_KEY === 'string' && env.STAGE_KEY.length >= 32;

async function gateValue(env, expires) {
  return `${expires}.${b64url(await hmac(env.STAGE_KEY, 'stage-gate:v1:' + expires))}`;
}

async function allowed(request, env) {
  if (!configured(env)) return false;
  const key = request.headers.get('X-Stage-Key');
  if (key) return safeEqual(key, env.STAGE_KEY);
  const value = cookieValue(request, GATE) || '';
  const expires = Number(value.split('.')[0]);
  if (!Number.isSafeInteger(expires) || expires <= now() || expires > now() + GATE_TTL) return false;
  return safeEqual(value, await gateValue(env, expires));
}

const PAGE = `<!DOCTYPE html><html lang="uk"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>TankPulse staging</title></head>
<body style="font:16px system-ui;background:#08090c;color:#e8e8ea;display:grid;place-items:center;min-height:90vh">
<form method="post" action="/_stage" style="display:grid;gap:12px;width:min(360px,90vw)">
<h1 style="font-size:20px;margin:0">Ізольований staging</h1>
<label>Ключ доступу <input name="key" type="password" autocomplete="off" required
 style="width:100%;padding:8px;margin-top:4px;box-sizing:border-box"></label>
<button style="padding:10px">Увійти</button>
<p style="font-size:13px;opacity:.7">Ключ не передається в URL. Доступ діє 7 днів у цьому браузері.</p>
</form></body></html>`;

async function gate(request, env) {
  if (request.method === 'GET') return new Response(PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  if (request.method !== 'POST' || request.headers.get('Origin') !== env.APP_ORIGIN) {
    return Response.json({ error: 'not found' }, { status: 404 });
  }
  if (!(await hit(env, 'stage:ip', clientNetwork(request)))) return new Response('Забагато спроб', { status: 429 });
  const form = await request.formData().catch(() => null);
  const key = form && form.get('key');
  if (typeof key !== 'string' || !safeEqual(key, env.STAGE_KEY)) {
    await audit(env, request, { action: 'stage_gate', provider: 'stage', outcome: 'denied', reason: 'key' });
    return new Response(PAGE, { status: 403, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
  await audit(env, request, { action: 'stage_gate', provider: 'stage' });
  const expires = now() + GATE_TTL;
  return new Response(null, {
    status: 303,
    headers: { Location: '/', 'Set-Cookie': setCookie(GATE, await gateValue(env, expires), GATE_TTL) },
  });
}

async function route(request, env, ctx, probe) {
  const { pathname, protocol, origin } = new URL(request.url);
  const missing = () => Response.json({ error: 'not found' }, { status: 404 });
  if (protocol !== 'https:' || !configured(env) || origin !== env.APP_ORIGIN) return missing();
  if (pathname === '/_stage') return gate(request, env);
  if (!(await allowed(request, env))) return missing();
  if (pathname.startsWith('/_probe/')) return probe ? probe(request, env, pathname) : missing();
  if (pathname === '/_poll') {
    const penv = pollEnv(env);
    if (request.method !== 'POST' || !request.headers.get('X-Stage-Key') || !penv) return missing();
    return Response.json(pollReport(await poll(penv)));
  }
  // BattleSync on staging: the mod passes the gate with X-Stage-Key from its config and must
  // carry a BattleSync token; there is no token-less legacy path here.
  if (pathname === '/battle') {
    if (request.method !== 'POST' || env.STAGE_BATTLESYNC !== 'enabled' || !request.headers.get('X-Stage-Key')
      || !request.headers.get('Authorization')) return missing();
    return handleRequest(request, { DB: env.DB, USER_CORE: env.USER_CORE }, ctx, {});
  }
  // The way out of the letters stays behind the gate: the page of the site can use it, a mail
  // program cannot.
  if (pathname.startsWith('/api/auth/') || isMePath(pathname) || isStaffPath(pathname)
    || pathname === '/api/suspended' || pathname.startsWith('/api/suspended/') || pathname === '/api/mail/unsubscribe') {
    const authEnv = { DB: env.DB };
    for (const name of AUTH_VARS) authEnv[name] = env[name];
    return handleRequest(request, authEnv, ctx, {});
  }
  if (request.method !== 'GET' || pathname === '/battle') return missing();
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    if (!/^\/api\/(players|aggregate|status|records|battle)$/.test(pathname)) return missing();
    return handleRequest(request, { DB: env.DB, USER_CORE: env.USER_CORE, AUTH_SECRET: env.AUTH_SECRET,
      AUTH_SESSIONS: env.AUTH_SESSIONS, APP_ORIGIN: env.APP_ORIGIN, RATE_LIMITER: env.RATE_LIMITER }, ctx, {});
  }
  // Forward no credentials to the asset binding.
  return env.ASSETS.fetch(new Request(request.url));
}

// On every page and answer. The E2E server sends the same, so that a page breaking them fails there.
export const PAGE_GUARD = {
  'Content-Security-Policy': "connect-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
};

export function staging(probe) {
  return {
    async scheduled(event, env, ctx) {
      const penv = pollEnv(env);
      if (penv && pollOpen(env)) ctx.waitUntil(poll(penv, Math.floor(event.scheduledTime / 1000)));
    },
    async fetch(request, env, ctx) {
      const result = await route(request, env, ctx, probe);
      const response = new Response(result.body, result);
      response.headers.set('Cache-Control', 'private, no-store');
      response.headers.set('X-Robots-Tag', 'noindex, nofollow');
      // Pages use same-origin: with no-referrer, browsers send Origin: null on same-origin
      // POSTs and the Origin checks would refuse them. Auth responses keep no-referrer.
      if (!response.headers.has('Referrer-Policy')) response.headers.set('Referrer-Policy', 'same-origin');
      for (const [name, value] of Object.entries(PAGE_GUARD)) response.headers.set(name, value);
      return response;
    },
  };
}

export default staging();
