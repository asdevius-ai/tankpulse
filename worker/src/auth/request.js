// Session and body helpers shared by the authentication and game routes.
import { readSession } from '../sessions.js';
import { AuthError, now, readJson } from './common.js';

// Sign-ins younger than this may link, unlink or issue credentials.
export const RECENT = 900;

export async function session(req, env, { csrf = true, recent = false } = {}) {
  const s = await readSession(req, env);
  if (!s) throw new AuthError('login_required', 401);
  if (csrf && req.headers.get('X-CSRF-Token') !== s.csrf) throw new AuthError('forbidden', 403);
  if (recent && s.issuedAt < now() - RECENT) throw new AuthError('reauth_required', 401);
  return s;
}

export async function body(req) {
  const value = await readJson(req);
  if (!value) throw new AuthError('bad_request');
  return value;
}
