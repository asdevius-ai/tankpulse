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

// Control characters but the line feed and the tab, and what turns the direction of the text around.
const HIDDEN = /[^\P{Cc}\n\t]|[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;

// What a person wrote, without those and the spaces around it; null when nothing of it can be seen. The
// other format characters stay, an emoji may be joined with them. SQLite counts code points and stops at a
// NUL, and a lone surrogate is no text.
export function words(value, max) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string' || /[\0\p{Cs}]/u.test(value)) throw new AuthError('bad_request');
  const text = value.replace(HIDDEN, '').trim();
  if (Array.from(text).length > max) throw new AuthError('bad_request');
  return /[^\p{Cf}\s]/u.test(text) ? text : null;
}

export async function body(req, max) {
  const value = await readJson(req, max);
  if (!value) throw new AuthError('bad_request');
  return value;
}
