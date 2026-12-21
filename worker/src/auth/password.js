// ADR-009: the browser derives a 256-bit key with PBKDF2-SHA256 (600000 iterations, salt
// bound to the normalized email). The Worker never sees the password. It stores a salted
// HMAC of that key under AUTH_SECRET, so a leaked row cannot be replayed as a login and
// every offline guess still costs the full browser derivation.
import { b64url, fromB64url, hmac, randomToken, safeEqual } from './common.js';
import { secret } from './guard.js';

export const CLIENT_KDF = { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt: 'tankpulse/v1/' };
const KEY = /^[A-Za-z0-9_-]{43}$/;
const STORED = /^v1\$([A-Za-z0-9_-]{22})\$([A-Za-z0-9_-]{43})$/;

export const validKey = (value) => typeof value === 'string' && KEY.test(value) && fromB64url(value).length === 32;

async function mac(env, salt, key) {
  return b64url(await hmac(secret(env), `password:v1:${salt}:${key}`));
}

export async function hashPassword(env, key) {
  if (!validKey(key)) throw new TypeError('Invalid password key');
  const salt = randomToken(16);
  return `v1$${salt}$${await mac(env, salt, key)}`;
}

// Runs the same work for a missing account, so timing does not reveal registered addresses.
export async function verifyPassword(env, stored, key) {
  const parts = STORED.exec(stored || '');
  const salt = parts ? parts[1] : 'AAAAAAAAAAAAAAAAAAAAAA';
  const expected = await mac(env, salt, validKey(key) ? key : 'x');
  return Boolean(parts) && validKey(key) && safeEqual(expected, parts[2]);
}
