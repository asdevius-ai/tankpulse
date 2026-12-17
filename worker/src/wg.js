// Wargaming API client with retries and a subrequest budget.

const DEFAULT_BASE = 'https://api.worldoftanks.eu/wot';
// Workers Free allows 50 subrequests per invocation (fetch + D1 queries).
export const SUBREQUEST_BUDGET = 45;

const RETRYABLE = new Set(['SOURCE_NOT_AVAILABLE', 'REQUEST_LIMIT_EXCEEDED', 'INVALID_IP_ADDRESS']);

export class WgError extends Error {
  constructor(message, retryable) {
    super(message);
    this.retryable = retryable;
  }
}

export function newStats() {
  return { subrequests: 0, wgCalls: 0, retries: 0, errors: [] };
}

export function spend(stats, n = 1) {
  if (stats.subrequests + n > SUBREQUEST_BUDGET) throw new WgError('subrequest budget exhausted', false);
  stats.subrequests += n;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function wgGet(env, path, params, stats, { retries = 2 } = {}) {
  const url = new URL((env.WG_BASE || DEFAULT_BASE) + path);
  url.searchParams.set('application_id', env.WG_APP_ID);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) url.searchParams.set(k, String(v));

  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt) {
      stats.retries++;
      await sleep(500 * attempt);
    }
    spend(stats);
    stats.wgCalls++;
    try {
      const res = await fetch(url.toString(), { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new WgError(`HTTP ${res.status} on ${path}`, res.status >= 500 || res.status === 429);
      const body = await res.json();
      if (body.status !== 'ok') {
        const e = body.error || {};
        throw new WgError(`${path}: ${e.code} ${e.message} ${e.field || ''}`.trim(), RETRYABLE.has(e.message) || e.code >= 500);
      }
      return body.data;
    } catch (e) {
      lastErr = e;
      if (e instanceof WgError && !e.retryable) throw e;
    }
  }
  throw lastErr;
}
