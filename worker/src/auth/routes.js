// Authentication routes under /api/auth/. Disabled unless USER_CORE, AUTH_SESSIONS and an
// exact HTTPS APP_ORIGIN are configured. Every state change needs the exact Origin; actions
// on an existing session also need its CSRF token.
import { userStore } from '../users.js';
import { cookie as sessionCookie, enabled, idle, issueSession, moderation, readSession, rotateSession, sessionRoute } from '../sessions.js';
import {
  AuthError, clientNetwork, constraintReason, cookieValue, normalizeEmail, now, randomToken, redirect, reply,
  setCookie, sha256hex,
} from './common.js';
import { RECENT, body, session } from './request.js';
import { GAME_ROUTES, gameRows, shapeGames } from './games.js';
import { FRESH_AGE } from './staff.js';
import { PASS, clearPass, issuePass, openSuspension, settle, suspension } from './suspended.js';
import { audit, auditStatement, cleanupDue, limit } from './guard.js';
import { withinBurst } from './quota.js';
import { CLIENT_KDF, hashPassword, validKey, verifyPassword } from './password.js';
import { requireMail, sendMail, signupOpen } from './mail.js';
import { googleEnabled, googleStart, googleVerify, wgEnabled, wgStart, wgVerify } from './providers.js';

const ATTEMPT = '__Host-tankpulse-attempt';
const ATTEMPT_TTL = 600;
const EMAIL_TTL = 1800;
const clearAttempt = setCookie(ATTEMPT, '', 0);
const clearSession = sessionCookie('', 0);
const GOOGLE_NS = 'https://accounts.google.com';

const providerKey = (proof) => proof.provider === 'wg'
  ? ['wg', 'eu', String(proof.accountId)]
  : ['google', GOOGLE_NS, proof.sub];

function emailField(value) {
  const email = normalizeEmail(value);
  if (!email) throw new AuthError('invalid_email');
  return email;
}

// Replace any session this browser already holds before issuing a new one.
async function signIn(req, env, userId, identity = null) {
  const old = await readSession(req, env);
  if (old) {
    await env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE family=? AND revoked_at IS NULL')
      .bind(now(), old.family).run();
  }
  return issueSession(env, userId, identity);
}

// Where a proved person stands: only MODERATION knows a suspension that ends or opens a pass.
async function standing(env, userId, status) {
  if (status === 'active') return status;
  return status === 'suspended' && moderation(env) ? settle(env, userId) : null;
}

// Only after the proof. A session for an active person, or a pass for a suspended one, in place of
// whatever session the browser holds; null when the person may not come in at all. A suspension may
// end or begin between the look and the write, so both are tried against what holds now.
async function enter(req, env, userId, identity, status) {
  for (let attempt = 0; status && attempt < 3; attempt++) {
    if (status === 'active') {
      try {
        const session = await signIn(req, env, userId, identity);
        return { cookies: [session, ...(cookieValue(req, PASS) === null ? [] : [clearPass])] };
      } catch (e) {
        if (!moderation(env) || e.message !== 'Inactive user') throw e;
      }
    } else {
      const pass = await issuePass(env, userId);
      if (pass) {
        const old = await readSession(req, env);
        if (old) await env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE family=? AND revoked_at IS NULL').bind(now(), old.family).run();
        return { suspended: true, cookies: [clearSession, pass] };
      }
    }
    status = await settle(env, userId);
  }
  return null;
}

// --- email -------------------------------------------------------------------

async function emailIdentity(env, email) {
  return env.DB.prepare(`SELECT ai.user_id, ai.password_hash, u.status FROM auth_identities ai
    JOIN users u ON u.id = ai.user_id
    WHERE ai.provider='email' AND ai.namespace='local' AND ai.subject=? AND ai.disabled_at IS NULL`)
    .bind(email).first();
}

// Checked before the address is looked up, with the same counters for a known and an unknown one:
// a refusal must not tell whether a profile exists.
const mailLimit = (req, env, email, userId) => limit(env, req, [
  ['mail:ip'], ['mail:email', email], ['mail:global', 'all'], ['signin:ip'], ...(userId ? [['daily:user', userId]] : []),
]);

async function mailAttempt(req, env, { purpose, email, userId = null, kind }) {
  const token = randomToken();
  const time = now();
  let link = `${env.APP_ORIGIN}/#/auth/login`;
  if (kind !== 'exists') {
    await env.DB.prepare(`INSERT INTO auth_attempts
      (id_hash,purpose,provider,user_id,subject,created_at,expires_at) VALUES (?,?,'email',?,?,?,?)`)
      .bind(await sha256hex('email:' + token), purpose, userId, email, time, time + EMAIL_TTL).run();
    link = `${env.APP_ORIGIN}/#/auth/${purpose === 'reset' ? 'reset' : 'verify'}/${token}`;
  }
  const result = await sendMail(env, { to: email, kind, link, idempotencyKey: await sha256hex('mail:' + token) });
  await audit(env, req, {
    actor: userId, action: 'mail_' + kind, provider: 'email',
    outcome: result === 'failed' ? 'error' : 'ok', reason: result === 'sent' ? null : result,
  });
}

async function register(req, env) {
  requireMail(env);
  const email = emailField((await body(req)).email);
  await mailLimit(req, env, email);
  await cleanupDue(env);
  const known = await emailIdentity(env, email);
  await mailAttempt(req, env, known
    ? { purpose: 'register', email, kind: 'exists' }
    : { purpose: 'register', email, kind: 'register' });
  return reply(202, { ok: true });
}

async function forgot(req, env) {
  requireMail(env);
  const email = emailField((await body(req)).email);
  await mailLimit(req, env, email);
  const known = await emailIdentity(env, email);
  // A suspended person must be able to reach the appeal, so a forgotten password is replaced too.
  if (known && (known.status === 'active'
    || (known.status === 'suspended' && moderation(env) && await openSuspension(env, known.user_id)))) {
    await mailAttempt(req, env, { purpose: 'reset', email, userId: known.user_id, kind: 'reset' });
  } else {
    await audit(env, req, { action: 'mail_reset', provider: 'email', outcome: 'ok', reason: 'unknown' });
  }
  return reply(202, { ok: true });
}

async function linkEmail(req, env) {
  requireMail(env);
  const s = await session(req, env, { recent: true });
  const email = emailField((await body(req)).email);
  await mailLimit(req, env, email, s.userId);
  const known = await emailIdentity(env, email);
  await mailAttempt(req, env, known
    ? { purpose: 'link_email', email, userId: s.userId, kind: 'exists' }
    : { purpose: 'link_email', email, userId: s.userId, kind: 'link_email' });
  return reply(202, { ok: true });
}

const tokenHash = (token) => {
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new AuthError('invalid_token');
  return sha256hex('email:' + token);
};

async function inspect(req, env) {
  await limit(env, req, [['oauth:ip'], ['signin:ip']]);
  const row = await env.DB.prepare(`SELECT purpose, subject FROM auth_attempts
    WHERE id_hash=? AND provider='email' AND used_at IS NULL AND expires_at>?`)
    .bind(await tokenHash((await body(req)).token), now()).first();
  if (!row) throw new AuthError('invalid_token');
  if (row.purpose !== 'reset') requireMail(env);
  return reply(200, { purpose: row.purpose, email: row.subject });
}

// The row holds the address, so a spent link is deleted at once and not left for the cleanup.
async function consumeEmail(env, hash) {
  const row = await env.DB.prepare(`DELETE FROM auth_attempts
    WHERE id_hash=? AND provider='email' AND used_at IS NULL AND expires_at>?
    RETURNING purpose, subject, user_id`).bind(hash, now()).first();
  if (!row) throw new AuthError('invalid_token');
  return row;
}

async function complete(req, env) {
  const input = await body(req);
  if (!validKey(input.key)) throw new AuthError('bad_request');
  await limit(env, req, [['oauth:ip'], ['signin:ip']]);
  const hash = await tokenHash(input.token);
  const pending = await env.DB.prepare('SELECT purpose, user_id FROM auth_attempts WHERE id_hash=?').bind(hash).first();
  // Sign-up may have been closed after the letter was sent: refuse without spending the link.
  if (pending && pending.purpose !== 'reset') requireMail(env);
  // Linking needs the same signed-in user; check before the token is spent.
  const s = pending && pending.purpose === 'link_email' ? await session(req, env) : null;
  if (s && s.userId !== pending.user_id) throw new AuthError('session_mismatch', 403);
  const attempt = await consumeEmail(env, hash);
  const passwordHash = await hashPassword(env, input.key);
  const proof = { provider: 'email', email: attempt.subject, passwordHash };
  const store = userStore(env);
  try {
    if (attempt.purpose === 'register') {
      const created = store.registration(proof);
      await env.DB.batch([...created.statements,
        await auditStatement(env, req, { actor: created.userId, action: 'register', provider: 'email' })]);
      const cookie = await signIn(req, env, created.userId);
      return reply(201, { ok: true, result: 'registered' }, [cookie]);
    }
    if (attempt.purpose === 'link_email') {
      await env.DB.batch([...store.addIdentity(attempt.user_id, proof),
        await auditStatement(env, req, { actor: attempt.user_id, action: 'link', provider: 'email' })]);
      const cookie = await rotateSession(env, s);
      return reply(200, { ok: true, result: 'linked' }, cookie ? [cookie] : []);
    }
    // Reset: the trigger on password_hash revokes every session of the user. A pass goes too.
    const held = moderation(env) ? ` OR (u.status='suspended' AND ${suspension('u.id', true)})` : '';
    const results = await env.DB.batch([
      env.DB.prepare(`UPDATE auth_identities SET password_hash=? WHERE user_id=? AND provider='email'
        AND namespace='local' AND subject=? AND disabled_at IS NULL
        AND EXISTS (SELECT 1 FROM users u WHERE u.id=auth_identities.user_id AND (u.status='active'${held}))`)
        .bind(passwordHash, attempt.user_id, attempt.subject),
      await auditStatement(env, req, { actor: attempt.user_id, action: 'password_reset', provider: 'email' }),
      ...(moderation(env) ? [env.DB.prepare('DELETE FROM suspended_visits WHERE user_id = ?')
        .bind(attempt.user_id)] : []),
    ]);
    if (!results[0].meta.changes) throw new AuthError('invalid_token');
    return reply(200, { ok: true, result: 'password_reset' }, [clearSession]);
  } catch (e) {
    const reason = e instanceof AuthError ? e.reason : constraintReason(e);
    if (!reason) throw e;
    await audit(env, req, { actor: attempt.user_id, action: attempt.purpose, provider: 'email', outcome: 'denied', reason });
    throw new AuthError(reason === 'conflict' ? 'email_in_use' : reason, 409);
  }
}

async function login(req, env) {
  const input = await body(req);
  const email = emailField(input.email);
  await limit(env, req, [['login:ip'], ['login:email', email], ['signin:ip']]);
  const row = await emailIdentity(env, email);
  const ok = await verifyPassword(env, row && row.password_hash, input.key);
  const refuse = async () => {
    await audit(env, req, { actor: row ? row.user_id : null, action: 'login', provider: 'email', outcome: 'denied', reason: 'credentials' });
    throw new AuthError('invalid_credentials', 401);
  };
  const status = ok ? await standing(env, row.user_id, row.status) : null;
  if (!status) await refuse();
  await limit(env, req, [['login_ok:user', [row.user_id, clientNetwork(req), row.password_hash].join('|')]]);
  const entry = await enter(req, env, row.user_id, null, status);
  if (!entry) await refuse();
  await audit(env, req, { actor: row.user_id, action: 'login', provider: 'email',
    ...(entry.suspended && { outcome: 'denied', reason: 'suspended' }) });
  return entry.suspended ? reply(403, { error: 'suspended' }, entry.cookies) : reply(200, { ok: true }, entry.cookies);
}

async function changePassword(req, env) {
  const s = await session(req, env);
  const input = await body(req);
  if (!validKey(input.key)) throw new AuthError('bad_request');
  await limit(env, req, [['password:user', s.userId]]);
  const row = await env.DB.prepare(`SELECT id, password_hash FROM auth_identities
    WHERE user_id=? AND provider='email' AND disabled_at IS NULL`).bind(s.userId).first();
  if (!row) throw new AuthError('no_password', 409);
  if (!(await verifyPassword(env, row.password_hash, input.current))) {
    await audit(env, req, { actor: s.userId, action: 'password_change', provider: 'email', outcome: 'denied', reason: 'credentials' });
    throw new AuthError('invalid_credentials', 401);
  }
  await limit(env, req, [['password_ok:user', [s.userId, clientNetwork(req)].join('|')]]);
  // The trigger revokes all sessions, including this one; a fresh session follows.
  await env.DB.batch([
    env.DB.prepare('UPDATE auth_identities SET password_hash=? WHERE id=? AND user_id=?')
      .bind(await hashPassword(env, input.key), row.id, s.userId),
    await auditStatement(env, req, { actor: s.userId, action: 'password_change', provider: 'email' }),
  ]);
  return reply(200, { ok: true }, [await issueSession(env, s.userId)]);
}

// --- Google and WG -------------------------------------------------------------

async function startProvider(req, env, provider, reauth = false) {
  if (provider === 'google' ? !googleEnabled(env) : !wgEnabled(env)) throw new AuthError('not_found', 404);
  const input = await body(req);
  const purpose = input.purpose === 'link' || reauth ? 'link' : 'login';
  const s = purpose === 'link' ? await session(req, env, { recent: !reauth }) : null;
  const identity = reauth ? await reauthIdentity(env, s, input.identity_id, provider) : null;
  await limit(env, req, [['oauth:ip'], ['signin:ip'], ...(s && !reauth ? [['daily:user', s.userId]] : [])]);
  await cleanupDue(env);
  const browser = randomToken();
  const state = randomToken();
  const url = provider === 'google' ? await googleStart(env, state, browser) : await wgStart(env, state);
  const time = now();
  const hashes = [await sha256hex('state:' + state), await sha256hex('browser:' + browser)];
  if (reauth) {
    await env.DB.prepare(`INSERT INTO reauth_attempts
      (id_hash,browser_hash,provider,user_id,family,identity_id,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?)`)
      .bind(...hashes, provider, s.userId, s.family, identity.id, time, time + ATTEMPT_TTL).run();
  } else {
    await env.DB.prepare(`INSERT INTO auth_attempts
      (id_hash,browser_hash,provider,purpose,user_id,created_at,expires_at) VALUES (?,?,?,?,?,?,?)`)
      .bind(...hashes, provider, purpose, s?.userId ?? null, time, time + ATTEMPT_TTL).run();
  }
  return reply(200, { url }, [setCookie(ATTEMPT, browser, ATTEMPT_TTL)]);
}

const result = (code, cookies = []) => redirect(`/#/auth/result/${code}`, [clearAttempt, ...cookies]);

async function callback(req, env, url, provider, pathState = null) {
  const browser = cookieValue(req, ATTEMPT);
  if (!browser || !/^[A-Za-z0-9_-]{43}$/.test(browser)) return result('expired');
  const search = [now(), await sha256hex('browser:' + browser), provider, now()];
  const attempt = await env.DB.prepare(`UPDATE reauth_attempts SET used_at=?
    WHERE browser_hash=? AND provider=? AND used_at IS NULL AND expires_at>?
    RETURNING id_hash, 'reauth' AS purpose, user_id, family, identity_id`).bind(...search).first()
    || await env.DB.prepare(`UPDATE auth_attempts SET used_at=?
    WHERE browser_hash=? AND provider=? AND used_at IS NULL AND expires_at>?
    RETURNING id_hash, purpose, user_id`).bind(...search).first();
  if (!attempt) return result('expired');
  // Both the HttpOnly browser binding and the state are required: the cookie stops login CSRF,
  // the state stops a foreign callback from completing a live attempt (e.g. a link).
  const state = provider === 'wg' ? pathState : url.searchParams.get('state');
  if (!state || await sha256hex('state:' + state) !== attempt.id_hash) {
    await audit(env, req, { action: 'callback', provider, outcome: 'denied', reason: 'state' });
    return result('expired');
  }
  if (url.searchParams.get('error') || url.searchParams.get('status') === 'error') {
    await audit(env, req, { actor: attempt.user_id, action: 'callback', provider, outcome: 'denied', reason: 'cancelled' });
    return result('cancelled');
  }
  let proof;
  try {
    proof = provider === 'google'
      ? await googleVerify(env, url.searchParams.get('code'), browser)
      : await wgVerify(env, url.searchParams);
  } catch (e) {
    const reason = e instanceof AuthError ? e.reason : 'provider_error';
    await audit(env, req, { actor: attempt.user_id, action: 'callback', provider, outcome: 'error', reason });
    return result('provider_error');
  }
  try {
    if (attempt.purpose === 'reauth') return await reauthProvider(req, env, attempt, proof);
    return attempt.purpose === 'link'
      ? await linkProvider(req, env, attempt, proof)
      : await loginProvider(req, env, proof);
  } catch (e) {
    const reason = e instanceof AuthError ? e.reason : constraintReason(e);
    if (!reason) throw e;
    await audit(env, req, { actor: attempt.user_id, action: attempt.purpose, provider, outcome: 'denied', reason });
    return result(reason);
  }
}

async function reauthIdentity(env, s, id, provider) {
  if (typeof id !== 'string' || id.length > 100) throw new AuthError('bad_request');
  const row = await env.DB.prepare(`SELECT id, subject, namespace, password_hash FROM auth_identities
    WHERE id=? AND user_id=? AND provider=? AND disabled_at IS NULL`).bind(id, s.userId, provider).first();
  if (!row) throw new AuthError('reauth_identity_mismatch', 403);
  return row;
}

async function reauthProvider(req, env, attempt, proof) {
  const s = await readSession(req, env);
  if (!s || s.userId !== attempt.user_id || s.family !== attempt.family) throw new AuthError('session_mismatch');
  const [provider, namespace, subject] = providerKey(proof);
  const identity = await reauthIdentity(env, s, attempt.identity_id, provider);
  if (identity.namespace !== namespace || identity.subject !== subject) throw new AuthError('reauth_identity_mismatch', 403);
  const cookie = await rotateSession(env, s, identity.id);
  if (!cookie) throw new AuthError('session_mismatch');
  await audit(env, req, { actor: s.userId, action: 'reauth', provider });
  return result('reauthenticated', [cookie]);
}

async function reauthPassword(req, env) {
  const s = await session(req, env);
  const input = await body(req);
  await limit(env, req, [['reauth:ip'], ['reauth:user', s.userId]]);
  const identity = await reauthIdentity(env, s, input.identity_id, 'email');
  if (!validKey(input.key) || !(await verifyPassword(env, identity.password_hash, input.key))) {
    await audit(env, req, { actor: s.userId, action: 'reauth', provider: 'email', outcome: 'denied', reason: 'credentials' });
    throw new AuthError('invalid_credentials', 401);
  }
  await limit(env, req, [['password_ok:user', [s.userId, clientNetwork(req)].join('|')]]);
  const cookie = await rotateSession(env, s, identity.id);
  if (!cookie) throw new AuthError('session_mismatch');
  await audit(env, req, { actor: s.userId, action: 'reauth', provider: 'email' });
  return reply(200, { ok: true }, [cookie]);
}

async function identityOwner(env, proof) {
  const [p, ns, subject] = providerKey(proof);
  return env.DB.prepare(`SELECT ai.id, ai.user_id, ai.disabled_at, u.status FROM auth_identities ai
    JOIN users u ON u.id = ai.user_id WHERE ai.provider=? AND ai.namespace=? AND ai.subject=?`)
    .bind(p, ns, subject).first();
}

async function loginProvider(req, env, proof) {
  const owner = await identityOwner(env, proof);
  if (owner) {
    const status = owner.disabled_at === null ? await standing(env, owner.user_id, owner.status) : null;
    if (!status) throw new AuthError('not_allowed');
    await limit(env, req, [['login_ok:user', [owner.user_id, clientNetwork(req), proof.provider].join('|')]]);
    const entry = await enter(req, env, owner.user_id, owner.id, status);
    if (!entry) throw new AuthError('not_allowed');
    await audit(env, req, { actor: owner.user_id, action: 'login', provider: proof.provider,
      ...(entry.suspended && { outcome: 'denied', reason: 'suspended' }) });
    return entry.suspended ? redirect('/#/suspended', [clearAttempt, ...entry.cookies]) : result('signed_in', entry.cookies);
  }
  // No automatic merge: a verified Google address that matches an email login must be linked
  // from the existing profile, and a game owned without a WG login stays with its owner.
  if (proof.provider === 'google' && proof.email && await emailIdentity(env, normalizeEmail(proof.email) || '')) {
    throw new AuthError('email_exists');
  }
  if (proof.provider === 'wg' && await env.DB.prepare(
    "SELECT 1 FROM game_accounts WHERE region='eu' AND account_id=?").bind(proof.accountId).first()) {
    throw new AuthError('game_owned');
  }
  const created = userStore(env).registration(proof);
  await env.DB.batch([...created.statements,
    await auditStatement(env, req, { actor: created.userId, action: 'register', provider: proof.provider })]);
  const cookie = await signIn(req, env, created.userId);
  return result('registered', [cookie]);
}

async function linkProvider(req, env, attempt, proof) {
  const s = await readSession(req, env);
  if (!s || s.userId !== attempt.user_id) throw new AuthError('session_mismatch');
  const owner = await identityOwner(env, proof);
  if (owner) throw new AuthError(owner.user_id === s.userId ? 'already_linked' : 'identity_in_use');
  // A game held by another profile without a WG login: refuse plainly, reveal nothing about it.
  if (proof.provider === 'wg') {
    const game = await env.DB.prepare("SELECT user_id FROM game_accounts WHERE region='eu' AND account_id=?")
      .bind(proof.accountId).first();
    if (game && game.user_id !== s.userId) throw new AuthError('game_owned');
  }
  try {
    await env.DB.batch([...userStore(env).addIdentity(s.userId, proof),
      await auditStatement(env, req, { actor: s.userId, action: 'link', provider: proof.provider })]);
  } catch (e) {
    // It became the Google of a role after the check above (the trigger staff_identity_insert).
    if (String(e?.message).includes('staff_identity')) throw new AuthError('identity_in_use');
    throw e;
  }
  const cookie = await rotateSession(env, s);
  return result('linked', cookie ? [cookie] : []);
}

// --- account -------------------------------------------------------------------

async function me(req, env) {
  const s = await session(req, env, { csrf: false });
  const time = now();
  const [user, identities, sessions, games, tokens, staff] = await env.DB.batch([
    env.DB.prepare('SELECT public_id, created_at FROM users WHERE id=?').bind(s.userId),
    env.DB.prepare(`SELECT ai.id, ai.provider, ai.subject, ai.created_at, p.nickname FROM auth_identities ai
      LEFT JOIN players p ON ai.provider='wg' AND p.account_id = ai.wg_account_id
      WHERE ai.user_id=? AND ai.disabled_at IS NULL ORDER BY ai.created_at, ai.id`).bind(s.userId),
    env.DB.prepare(`SELECT family, issued_at, last_seen_at, expires_at FROM sessions
      WHERE user_id=? AND revoked_at IS NULL AND expires_at>? AND last_seen_at>? ORDER BY issued_at DESC`)
      .bind(s.userId, time, time - idle),
    ...gameRows(env, s.userId),
    ...(moderation(env) ? [env.DB.prepare('SELECT role, identity_id FROM staff WHERE user_id=? AND revoked_at IS NULL')
      .bind(s.userId)] : []),
  ]);
  const role = staff?.results[0];
  return reply(200, {
    user: user.results[0],
    recent: s.reauthAt >= time - RECENT,
    identities: identities.results.map((i) => ({
      id: i.id,
      provider: i.provider,
      label: i.provider === 'email' ? i.subject : i.provider === 'wg' ? `${i.nickname || i.subject} · EU` : 'Google',
      created_at: i.created_at,
    })),
    games: shapeGames(games.results, tokens.results),
    sessions: sessions.results.map((r) => ({ ...r, current: r.family === s.family })),
    ...(role && { staff: { role: role.role, identity_id: role.identity_id, open: s.staffAt !== null,
      confirmed: s.staffAt !== null && s.staffAt >= time - FRESH_AGE } }),
  });
}

async function removeIdentity(req, env) {
  const s = await session(req, env, { recent: true });
  const id = (await body(req)).id;
  if (typeof id !== 'string' || id.length > 64) throw new AuthError('bad_request');
  // Look first: an unknown id must not cost audit rows.
  if (!(await env.DB.prepare('SELECT 1 FROM auth_identities WHERE id=? AND user_id=?').bind(id, s.userId).first())) {
    throw new AuthError('not_found', 404);
  }
  await limit(env, req, [['identity:user', s.userId]]);
  try {
    const [removed] = await env.DB.batch([
      env.DB.prepare('DELETE FROM auth_identities WHERE id=? AND user_id=?').bind(id, s.userId),
      env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE user_id=? AND family<>? AND revoked_at IS NULL')
        .bind(now(), s.userId, s.family),
      await auditStatement(env, req, { actor: s.userId, action: 'unlink', provider: 'session' }),
    ]);
    if (!removed.meta.changes) throw new AuthError('not_found', 404);
  } catch (e) {
    // staff_identity: the Google written in a live role stays. Not part of constraintReason, so that
    // no other route can tell whether an identity belongs to staff.
    const reason = String(e?.message).includes('staff_identity') ? 'staff_identity' : constraintReason(e);
    if (reason === 'last_login' || reason === 'staff_identity') {
      await audit(env, req, { actor: s.userId, action: 'unlink', provider: 'session', outcome: 'denied', reason });
      throw new AuthError(reason, 409);
    }
    throw e;
  }
  return reply(200, { ok: true });
}

async function revokeSession(req, env) {
  const s = await session(req, env);
  const id = (await body(req)).id;
  if (typeof id !== 'string' || id.length > 64) throw new AuthError('bad_request');
  const res = await env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE family=? AND user_id=? AND revoked_at IS NULL')
    .bind(now(), id, s.userId).run();
  if (!res.meta.changes) throw new AuthError('not_found', 404);
  await audit(env, req, { actor: s.userId, action: 'session_revoke', provider: 'session' });
  return reply(200, { ok: true }, id === s.family ? [clearSession] : []);
}

async function logoutAll(req, env) {
  const s = await session(req, env);
  await env.DB.batch([
    env.DB.prepare('UPDATE sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL').bind(now(), s.userId),
    await auditStatement(env, req, { actor: s.userId, action: 'logout_all', provider: 'session' }, { ifChanged: true }),
  ]);
  return reply(204, null, [clearSession]);
}

function config(env) {
  return reply(200, {
    email: Boolean(env.AUTH_SECRET),
    email_signup: signupOpen(env),
    google: googleEnabled(env),
    wg: wgEnabled(env),
    moderation: moderation(env),
    kdf: CLIENT_KDF,
  });
}

const POST = {
  '/api/auth/email/register': register,
  '/api/auth/email/inspect': inspect,
  '/api/auth/email/complete': complete,
  '/api/auth/email/link': linkEmail,
  '/api/auth/password/forgot': forgot,
  '/api/auth/password/change': changePassword,
  '/api/auth/login': login,
  '/api/auth/reauth/password': reauthPassword,
  '/api/auth/reauth/google/start': (req, env) => startProvider(req, env, 'google', true),
  '/api/auth/reauth/wg/start': (req, env) => startProvider(req, env, 'wg', true),
  '/api/auth/google/start': (req, env) => startProvider(req, env, 'google'),
  '/api/auth/wg/start': (req, env) => startProvider(req, env, 'wg'),
  '/api/auth/identities/remove': removeIdentity,
  '/api/auth/sessions/revoke': revokeSession,
  '/api/auth/logout-all': logoutAll,
  ...GAME_ROUTES,
};

// Signing out is never refused by a limit, and the settings of the page cost nothing.
const UNLIMITED = ['/api/auth/logout-all', '/api/auth/config'];

export const isAuthPath = (path) => path.startsWith('/api/auth/');

export async function authRoute(req, env, url) {
  const path = url.pathname;
  if (['/api/auth/session', '/api/auth/logout', '/api/auth/refresh'].includes(path)) {
    return sessionRoute(req, env, url);
  }
  if (!enabled(env) || url.protocol !== 'https:' || !env.APP_ORIGIN || url.origin !== env.APP_ORIGIN) {
    return reply(404, { error: 'not_found' });
  }
  try {
    if (!UNLIMITED.includes(path) && !(await withinBurst(env, req))) throw new AuthError('rate_limited', 429);
    if (req.method === 'GET') {
      if (path === '/api/auth/config') return config(env);
      if (path === '/api/auth/me') return await me(req, env);
      if (path === '/api/auth/google/callback') return await callback(req, env, url, 'google');
      const wg = /^\/api\/auth\/wg\/callback(?:\/([A-Za-z0-9_-]{43}))?$/.exec(path);
      if (wg) return await callback(req, env, url, 'wg', wg[1] || null);
    }
    const handler = POST[path];
    if (!handler) return reply(404, { error: 'not_found' });
    if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
    if (req.headers.get('Origin') !== env.APP_ORIGIN) return reply(403, { error: 'forbidden' });
    return await handler(req, env);
  } catch (e) {
    if (e instanceof AuthError) return reply(e.status, { error: e.reason });
    console.error('auth route failed', e && e.name);
    if (path.includes('/callback')) return result('unavailable');
    return reply(503, { error: 'unavailable' });
  }
}
