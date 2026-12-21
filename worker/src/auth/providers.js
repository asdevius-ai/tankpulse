// Provider protocols. Each verify function returns a proof for users.js or throws AuthError.
import { AuthError, b64url, fromB64url, now, sha256 } from './common.js';

// --- Google OpenID Connect (authorization code flow, PKCE S256, nonce) -------

const GOOGLE_AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

export const callbackUrl = (env, provider) => `${env.APP_ORIGIN}/api/auth/${provider}/callback`;

// Derived from the browser-held attempt secret, so the database stores neither value.
export async function googleSecrets(browserSecret) {
  const verifier = b64url(await sha256('pkce:' + browserSecret));
  return {
    verifier,
    challenge: b64url(await sha256(verifier)),
    nonce: b64url(await sha256('nonce:' + browserSecret)),
  };
}

export function googleEnabled(env) {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

export async function googleStart(env, state, browserSecret) {
  const { challenge, nonce } = await googleSecrets(browserSecret);
  const url = new URL(GOOGLE_AUTH);
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: callbackUrl(env, 'google'),
    response_type: 'code',
    scope: 'openid email',
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return url.toString();
}

function decodeJwt(token) {
  const parts = typeof token === 'string' ? token.split('.') : [];
  if (parts.length !== 3) throw new AuthError('provider_error');
  try {
    return JSON.parse(new TextDecoder().decode(fromB64url(parts[1])));
  } catch {
    throw new AuthError('provider_error');
  }
}

// The ID token arrives directly from Google's token endpoint over TLS in exchange for the
// client secret, which Google documents as sufficient; the claims are still checked.
export async function googleVerify(env, code, browserSecret) {
  if (typeof code !== 'string' || !code || code.length > 2048) throw new AuthError('provider_error');
  const { verifier, nonce } = await googleSecrets(browserSecret);
  let res;
  try {
    res = await fetch(GOOGLE_TOKEN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: callbackUrl(env, 'google'),
        grant_type: 'authorization_code',
        code_verifier: verifier,
      }),
    });
  } catch {
    throw new AuthError('provider_unavailable');
  }
  if (!res.ok) throw new AuthError('provider_error');
  const body = await res.json().catch(() => ({}));
  const claims = decodeJwt(body.id_token);
  const time = now();
  const ok = GOOGLE_ISSUERS.includes(claims.iss)
    && (claims.aud === env.GOOGLE_CLIENT_ID
      || (Array.isArray(claims.aud) && claims.aud.includes(env.GOOGLE_CLIENT_ID)))
    && (claims.azp === undefined || claims.azp === env.GOOGLE_CLIENT_ID)
    && Number.isFinite(claims.exp) && claims.exp > time
    && Number.isFinite(claims.iat) && claims.iat <= time + 300
    && claims.nonce === nonce
    && typeof claims.sub === 'string' && /^[!-~]{1,255}$/.test(claims.sub);
  if (!ok) throw new AuthError('provider_error');
  const verified = claims.email_verified === true || claims.email_verified === 'true';
  return {
    provider: 'google',
    issuer: 'https://accounts.google.com',
    sub: claims.sub,
    email: verified && typeof claims.email === 'string' ? claims.email : null,
  };
}

// --- Wargaming.net ID (OpenID login, EU only) --------------------------------

const WG_EU = 'https://api.worldoftanks.eu/wot';

export function wgEnabled(env) {
  return Boolean(env.WG_APPLICATION_ID);
}

async function wgCall(env, path, params, method = 'POST') {
  const body = new URLSearchParams({ application_id: env.WG_APPLICATION_ID, ...params });
  let res;
  try {
    res = method === 'GET'
      ? await fetch(`${WG_EU}${path}?${body}`)
      : await fetch(`${WG_EU}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      });
  } catch {
    throw new AuthError('provider_unavailable');
  }
  const data = await res.json().catch(() => null);
  if (!data || data.status !== 'ok') {
    const message = data && data.error && /^[A-Z_]{1,40}$/.test(data.error.message) ? data.error.message : 'unknown';
    throw new AuthError('wg_' + message.toLowerCase().slice(0, 37));
  }
  return data.data;
}

// Asking WG for the login location also proves the application type accepts calls from
// Workers. A server application bound to fixed IP addresses fails here.
export async function wgStart(env, state) {
  // WG has no state parameter. The state travels in the path, so neither a missing query nor
  // WG appending its own parameters can drop it.
  const redirect = `${callbackUrl(env, 'wg')}/${state}`;
  const data = await wgCall(env, '/auth/login/', {
    redirect_uri: redirect, nofollow: '1', expires_at: String(now() + 600), display: 'page',
  }, 'GET');
  const location = data && data.location;
  let url;
  try {
    url = new URL(location);
  } catch {
    throw new AuthError('provider_error');
  }
  if (url.protocol !== 'https:' || !/(^|\.)(wargaming\.net|worldoftanks\.eu)$/.test(url.hostname)) {
    throw new AuthError('provider_error');
  }
  return url.toString();
}

// The callback query alone proves nothing: the token is checked with WG for this
// application, the account comes from WG's answer and every token is revoked afterwards.
export async function wgVerify(env, query) {
  const token = query.get('access_token') || '';
  const claimed = Number(query.get('account_id'));
  if (query.get('status') !== 'ok' || !/^[A-Za-z0-9]{16,128}$/.test(token)
    || !Number.isSafeInteger(claimed) || claimed <= 0) {
    throw new AuthError('provider_error');
  }
  const extended = await wgCall(env, '/auth/prolongate/', { access_token: token, expires_at: String(now() + 300) });
  const tokens = [token, extended && extended.access_token].filter((t) => typeof t === 'string');
  try {
    if (!extended || extended.account_id !== claimed) throw new AuthError('provider_error');
    const info = await wgCall(env, '/account/info/', { account_id: String(claimed), fields: 'nickname' }, 'GET');
    const nickname = info && info[String(claimed)] && info[String(claimed)].nickname;
    if (typeof nickname !== 'string' || !nickname.trim() || nickname.length > 64) throw new AuthError('provider_error');
    return { provider: 'wg', region: 'eu', accountId: claimed, nickname };
  } finally {
    for (const t of tokens.reverse()) {
      await wgCall(env, '/auth/logout/', { access_token: t }).catch(() => {});
    }
  }
}
