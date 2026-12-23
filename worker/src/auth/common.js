// Shared helpers for the authentication routes. Never log request URLs, bodies or tokens.
export const now = () => Math.floor(Date.now() / 1000);
const encoder = new TextEncoder();

export const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

export function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(value) {
  const s = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

export const randomToken = (size = 32) => b64url(crypto.getRandomValues(new Uint8Array(size)));

export async function sha256(value) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)));
}

export const sha256hex = async (value) => hex(await sha256(value));

// Importing the key costs more CPU than a signature, so an isolate keeps the few keys it uses.
// Only resolved keys are kept: a promise of one request must not be awaited by another.
const hmacKeys = new Map();
async function hmacKey(secret) {
  let key = hmacKeys.get(secret);
  if (!key) {
    key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' },
      false, ['sign']);
    if (hmacKeys.size >= 8) hmacKeys.clear();
    hmacKeys.set(secret, key);
  }
  return key;
}

export async function hmac(secret, value) {
  return new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), encoder.encode(value)));
}

export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

export function cookieValue(req, name) {
  const found = (req.headers.get('Cookie') || '').split(';').map((s) => s.trim())
    .filter((s) => s.startsWith(name + '='));
  return found.length === 1 ? found[0].slice(name.length + 1) : null;
}

export const setCookie = (name, value, age, path = '/') =>
  `${name}=${value}; Path=${path}; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;

const privateHeaders = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
};

export function reply(status, body, cookies = []) {
  const headers = new Headers(privateHeaders);
  for (const c of cookies) headers.append('Set-Cookie', c);
  if (body === undefined || body === null) return new Response(null, { status, headers });
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(body), { status, headers });
}

// Leave callbacks for a clean page URL; the fragment never reaches the server.
export function redirect(location, cookies = []) {
  const headers = new Headers(privateHeaders);
  headers.set('Location', location);
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 303, headers });
}

export const clientIp = (req) => req.headers.get('CF-Connecting-IP') || 'unknown';

// The address a limit counts. One IPv6 subscriber holds at least a /64, so counting single
// addresses would give them a fresh limit for every request.
export function clientNetwork(req) {
  const ip = clientIp(req).toLowerCase();
  if (!ip.includes(':')) return ip;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (mapped) return mapped[1];
  const [head, tail] = ip.split('::');
  const groups = head ? head.split(':') : [];
  if (tail !== undefined) {
    const rest = tail ? tail.split(':') : [];
    while (groups.length + rest.length < 8) groups.push('0');
    groups.push(...rest);
  }
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

export async function readJson(req, max = 4096) {
  if (req.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return null;
  const text = await req.text();
  if (text.length > max) return null;
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

// One rule for every stored address. No provider-specific aliases are folded.
export function normalizeEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[!-?A-~]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(email)) return null;
  return email;
}

export class AuthError extends Error {
  constructor(reason, status = 400) {
    super(reason);
    this.reason = reason;
    this.status = status;
  }
}

// Map D1 constraint failures to stable reasons without echoing SQL.
export function constraintReason(error) {
  const m = String(error && error.message);
  if (m.includes('last login')) return 'last_login';
  if (m.includes('NOT NULL') && m.includes('slot')) return 'slots_full';
  if (m.includes('NOT NULL')) return 'not_allowed';
  if (m.includes('UNIQUE')) return 'conflict';
  if (m.includes('FOREIGN KEY')) return 'conflict';
  return null;
}
