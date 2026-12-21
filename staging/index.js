import { handleRequest } from '../worker/src/api.js';
import { b64url, clientIp, cookieValue, hmac, now, safeEqual, setCookie } from '../worker/src/auth/common.js';
import { audit, hit } from '../worker/src/auth/guard.js';

// Access to staging needs either the X-Stage-Key header (automated checks) or a gate cookie
// obtained by posting the key once in a form. The key never travels in a URL. The Lax cookie
// rides along with top-level returns from Google and WG and with clicked email links.
const GATE = '__Host-tankpulse-stage';
const GATE_TTL = 7 * 86400;
const AUTH_VARS = ['USER_CORE', 'AUTH_SESSIONS', 'APP_ORIGIN', 'AUTH_SECRET', 'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET', 'WG_APPLICATION_ID', 'RESEND_API_KEY', 'EMAIL_FROM', 'EMAIL_ALLOWLIST'];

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
  if (!(await hit(env, 'stage:ip', clientIp(request)))) return new Response('Забагато спроб', { status: 429 });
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
  if (pathname.startsWith('/api/auth/')) {
    const authEnv = { DB: env.DB };
    for (const name of AUTH_VARS) authEnv[name] = env[name];
    return handleRequest(request, authEnv, ctx, {});
  }
  if (request.method !== 'GET' || pathname === '/battle') return missing();
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    if (!/^\/api\/(players|aggregate|status|records|battle)$/.test(pathname)) return missing();
    return handleRequest(request, { DB: env.DB, USER_CORE: env.USER_CORE }, ctx, {});
  }
  // Forward no credentials to the asset binding.
  return env.ASSETS.fetch(new Request(request.url));
}

export function staging(probe) {
  return {
    async fetch(request, env, ctx) {
      const result = await route(request, env, ctx, probe);
      const response = new Response(result.body, result);
      response.headers.set('Cache-Control', 'private, no-store');
      response.headers.set('X-Robots-Tag', 'noindex, nofollow');
      // Pages use same-origin: with no-referrer, browsers send Origin: null on same-origin
      // POSTs and the Origin checks would refuse them. Auth responses keep no-referrer.
      if (!response.headers.has('Referrer-Policy')) response.headers.set('Referrer-Policy', 'same-origin');
      response.headers.set('Content-Security-Policy', "connect-src 'self'; form-action 'self'; frame-ancestors 'none'");
      return response;
    },
  };
}

export default staging();
