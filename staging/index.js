import { handleRequest } from '../worker/src/api.js';

function allowed(request, env) {
  const key = request.headers.get('X-Stage-Key');
  if (env.STAGE !== 'phase02' || !env.STAGE_KEY || !key || key.length !== env.STAGE_KEY.length) return false;
  const bytes = new TextEncoder();
  return crypto.subtle.timingSafeEqual(bytes.encode(key), bytes.encode(env.STAGE_KEY));
}

async function route(request, env, ctx, probe) {
  const { pathname, protocol } = new URL(request.url);
  const missing = () => Response.json({ error: 'not found' }, { status: 404 });
  if (protocol !== 'https:' || !allowed(request, env)) return missing();
  if (pathname.startsWith('/_probe/')) return probe ? probe(request, env, pathname) : missing();
  if (request.method !== 'GET' || pathname === '/battle') return missing();
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    if (!/^\/api\/(players|aggregate|status|records|battle)$/.test(pathname)) return missing();
    return handleRequest(request, { DB: env.DB }, ctx, {});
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
      response.headers.set('Content-Security-Policy', "connect-src 'self'; frame-ancestors 'none'");
      return response;
    },
  };
}

export default staging();
