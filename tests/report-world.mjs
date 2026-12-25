// Shared by reports.test.mjs and cases.test.mjs: the real Worker on the real SQL, with profiles, roles
// and sessions made directly. The clock of the database follows Date.now, so that a test can move both.
import assert from 'node:assert/strict';
import worker from '../worker/src/index.js';
import { counter } from '../worker/src/auth/guard.js';
import { EDITION, dayOf } from '../worker/src/ratings.js';
import { issueSession } from '../worker/src/sessions.js';
import { userStore } from '../worker/src/users.js';
import { origin, setup } from './harness.mjs';

export const DAY = 86400;
export const now = () => Math.floor(Date.now() / 1000);

// A clock that the test moves. The triggers of migration 0011 ask unixepoch(), which follows it.
export function clock(ctx) {
  let ahead = 0;
  const real = Date.now.bind(Date);
  // Noon, so that a test does not cross midnight by chance.
  const base = Math.floor(real() / 1000 / DAY) * DAY + 43200;
  ctx.mock.method(Date, 'now', () => (base + ahead) * 1000);
  return { pass: (seconds) => { ahead += seconds; } };
}

let serial = 0;
const WEEK = 7 * DAY;

export async function world(ctx, extra = {}) {
  const time = clock(ctx);
  const t = await setup({ MODERATION: 'enabled', ...extra });
  t.db.function('unixepoch', () => now());
  const w = { t, time, people: [] };
  w.admin = await person(w, 'Admin');
  appoint(w, w.admin);
  w.mod = await person(w, 'Moderator');
  appoint(w, w.mod, w.admin);
  return w;
}

// A profile with one old enough Google, a name and a session.
export async function person(w, name, { age = 30 * DAY, games = [] } = {}) {
  const { t } = w;
  const n = ++serial;
  const reg = userStore(t.env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: `sub-${n}` });
  await t.env.DB.batch(reg.statements);
  const who = { userId: reg.userId, publicId: reg.publicId, name, ip: `198.51.${Math.floor(n / 250)}.${n % 250}` };
  t.db.prepare('UPDATE users SET created_at = ? WHERE id = ?').run(now() - age, who.userId);
  t.db.prepare('UPDATE auth_identities SET created_at = ? WHERE user_id = ?').run(now() - WEEK - 60, who.userId);
  t.db.prepare('INSERT INTO user_profiles(user_id, display_name, created_at, updated_at) VALUES (?1,?2,?3,?3) ON CONFLICT(user_id) DO UPDATE SET display_name = ?2')
    .run(who.userId, name, now());
  for (const account of games) {
    await t.env.DB.batch(userStore(t.env).linkGame(who.userId, { provider: 'wg', region: 'eu', accountId: account, nickname: 'Nick' + account }));
  }
  w.people.push(who);
  await login(w, who);
  return who;
}

// A new session, as after signing in again; with a role also confirmed just now.
export async function login(w, who) {
  who.cookie = (await issueSession(w.t.env, who.userId)).split(';')[0];
  const res = await worker.fetch(new Request(origin + '/api/auth/session', { headers: { Cookie: who.cookie } }), w.t.env, {});
  who.csrf = (await res.json()).csrf;
  confirm(w, who);
  return who;
}

export const confirm = (w, who, at = now()) => w.t.db.prepare(`UPDATE sessions SET staff_at = ? WHERE user_id = ?
  AND EXISTS (SELECT 1 FROM staff WHERE user_id = sessions.user_id AND revoked_at IS NULL)`).run(at, who.userId);

export function appoint(w, who, by = null) {
  const identity = w.t.db.prepare("SELECT id FROM auth_identities WHERE user_id = ? AND provider = 'google'").get(who.userId).id;
  w.t.db.prepare('INSERT INTO staff(user_id, role, identity_id, granted_by, granted_at) VALUES (?,?,?,?,?)')
    .run(who.userId, by ? 'moderator' : 'admin', identity, by?.userId ?? null, now());
  confirm(w, who);
}

export async function call(w, who, method, path, body, headers = {}) {
  const h = { 'CF-Connecting-IP': who?.ip ?? '203.0.113.9' };
  if (who) h.Cookie = who.cookie;
  if (method !== 'GET') Object.assign(h, { Origin: origin }, who && { 'X-CSRF-Token': who.csrf });
  Object.assign(h, headers);
  for (const [k, v] of Object.entries(h)) if (v === null || v === undefined) delete h[k];
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const res = await worker.fetch(new Request(origin + path, { method, headers: h,
    body: body === undefined ? undefined : JSON.stringify(body) }), w.t.env, {});
  const text = await res.text();
  // No answer about cases names a user id or a public id, nor somebody who only reports.
  if (path.startsWith('/api/staff/cases')) {
    for (const p of w.people) {
      for (const secret of [p.userId, p.publicId, ...(/^(Reporter-|Zed-)/.test(p.name) ? [p.name] : [])]) {
        assert.ok(!text.includes(secret), `${path} shows ${secret}`);
      }
    }
  }
  return { status: res.status, text, headers: [...res.headers], json: text ? JSON.parse(text) : null };
}
export const bytes = (r) => JSON.stringify([r.status, r.headers, r.text]);
export const answered = (r, status, json) => {
  assert.equal(r.status, status, r.text);
  if (json !== undefined) assert.deepEqual(r.json, json);
  return r;
};

export const report = (w, who, about, more = {}) => call(w, who, 'POST', '/api/me/reports', { to: about.publicId, rule: 1, ...more });
export const caseOf = (w, about) => w.t.db.prepare('SELECT * FROM moderation_cases WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(about.userId);
export const reportsOf = (w, about) => w.t.db.prepare(`SELECT r.* FROM reports r JOIN moderation_cases c ON c.id = r.case_id
  WHERE c.user_id = ? ORDER BY c.id, r.n`).all(about.userId);
export const sanctionsOf = (w, about) => w.t.db.prepare('SELECT * FROM sanctions WHERE user_id = ? ORDER BY id').all(about.userId);
export const statusOf = (w, who) => w.t.db.prepare('SELECT status FROM users WHERE id = ?').get(who.userId).status;
export const profileOf = (w, who) => w.t.db.prepare('SELECT display_name, bio, avatar_kind, avatar_id FROM user_profiles WHERE user_id = ?').get(who.userId);

export function friendship(w, sender, other, status = 'accepted') {
  const [lo, hi] = [sender.userId, other.userId].sort();
  w.t.db.prepare(`INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at,accepted_at,declined_at,retry_after)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(lo, hi, status, sender.userId, now(), now(), status === 'accepted' ? now() : null,
    status === 'declined' ? now() : null, status === 'declined' ? now() + 30 * DAY : null);
}

// Uses a counter up, as so many requests before would have.
export async function fill(w, name, value = 'all', hits = null) {
  const c = await counter(w.t.env, name, value);
  if (hits === 0) return w.t.db.prepare('DELETE FROM auth_limits WHERE bucket = ?').run(c.bucket);
  w.t.db.prepare('INSERT OR REPLACE INTO auth_limits(bucket, window_start, hits) VALUES (?,?,?)').run(c.bucket, c.start, hits ?? c.max);
}
export async function hits(w, name, value = 'all') {
  const c = await counter(w.t.env, name, value);
  return w.t.db.prepare('SELECT hits FROM auth_limits WHERE bucket = ? AND window_start = ?').get(c.bucket, c.start)?.hits ?? 0;
}

// Takes part in the rating of all players with the same numbers in every period.
export function ranked(w, who, account, { battles = 200, wins = 100, damage = 200_000, wn8 = 1000 } = {}) {
  const row = { edition: EDITION, day: dayOf(now()), stale: 0, last_ts: now() - 3600 };
  for (const p of ['d7', 'd30', 'b100']) Object.assign(row, { [`${p}_battles`]: battles, [`${p}_wins`]: wins, [`${p}_damage`]: damage, [`${p}_wn8`]: wn8 });
  const keys = Object.keys(row);
  w.t.db.prepare(`INSERT OR REPLACE INTO game_ratings(account_id, game_id, ${keys.join(',')})
    SELECT account_id, id, ${keys.map(() => '?').join(',')} FROM game_accounts WHERE account_id = ?`).run(...Object.values(row), account);
  for (const [category, level] of [['stats', 'friends'], ['leaderboard', 'public']]) {
    w.t.db.prepare('INSERT OR REPLACE INTO user_privacy(user_id, category, level, updated_at) VALUES (?,?,?,?)').run(who.userId, category, level, now());
  }
}
