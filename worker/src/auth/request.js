// Session and body helpers shared by the authentication and game routes.
import { readSession } from '../sessions.js';
import { AuthError, now, readJson } from './common.js';
import { readsLeft } from './quota.js';

// Sign-ins younger than this may link, unlink or issue credentials.
export const RECENT = 900;

// `capped` is for reads that cost many D1 rows. Everything else, above all what a person needs to
// take an account back or to sign out, works with a used-up daily budget.
export async function session(req, env, { csrf = true, recent = false, capped = false } = {}) {
  const s = await readSession(req, env);
  if (!s) throw new AuthError('login_required', 401);
  if (csrf && req.headers.get('X-CSRF-Token') !== s.csrf) throw new AuthError('forbidden', 403);
  if (recent && s.reauthAt < now() - RECENT) throw new AuthError('reauth_required', 401);
  if (capped && !(await readsLeft(env, req))) throw new AuthError('rate_limited', 429);
  return s;
}

export async function body(req, max) {
  const value = await readJson(req, max);
  if (!value) throw new AuthError('bad_request');
  return value;
}
