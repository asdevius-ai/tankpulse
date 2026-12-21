import { profileName, searchKey } from './social-policy.js';

// Internal persistence only. Callers must verify the provider proof and
// authorize the session user before building a batch. Never pass request JSON.
function requireValid(value) {
  if (!value) throw new TypeError('Invalid verified identity');
}

// The nickname of the first linked game becomes the initial profile name (ADR-020). Only the
// game row inserted by this batch counts, and link_game makes it primary only when the user had
// no primary: repeats, second games and primary switches never touch the name. The key goes
// second, because the 0007 trigger clears it on every name change.
function initialNameStatements(db, userId, gameId, nickname, now) {
  const name = profileName(nickname);
  if (name === null) return [];
  const linked = 'EXISTS (SELECT 1 FROM game_accounts WHERE id=?3 AND user_id=?1 AND is_primary=1)';
  return [
    db.prepare(`UPDATE user_profiles SET display_name=?2, updated_at=?4
      WHERE user_id=?1 AND display_name IS NULL AND ${linked}`).bind(userId, name, gameId, now),
    db.prepare(`UPDATE user_social_settings SET search_key=?4 WHERE user_id=?1 AND ${linked}
      AND EXISTS (SELECT 1 FROM user_profiles WHERE user_id=?1 AND display_name=?2)`)
      .bind(userId, name, gameId, searchKey(name)),
  ];
}

function gameStatements(db, userId, proof, now) {
  const { region, accountId, nickname } = proof;
  requireValid(region === 'eu' && Number.isSafeInteger(accountId) && accountId > 0);
  requireValid(typeof nickname === 'string' && nickname.trim() && nickname.length <= 64);
  const gameId = crypto.randomUUID();
  return [
    db.prepare(`INSERT INTO players(account_id,nickname,added_at) VALUES (?,?,?)
      ON CONFLICT(account_id) DO NOTHING`).bind(accountId, nickname, now),
    // A repeat skips activation. A full account yields NULL and aborts the batch.
    db.prepare(`INSERT INTO game_accounts
      (id,user_id,region,account_id,slot,tracked_account_id,verified_at,created_at)
      SELECT ?, (SELECT id FROM users WHERE id=? AND status='active'), ?, ?,
        (SELECT min(column1) FROM (VALUES (1),(2))
          WHERE column1 NOT IN (SELECT slot FROM game_accounts WHERE user_id=?)), ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM game_accounts WHERE user_id=? AND region=? AND account_id=?)`)
      .bind(gameId, userId, region, accountId, userId, accountId, now, now,
        userId, region, accountId),
    ...initialNameStatements(db, userId, gameId, nickname, now),
  ];
}

function identityStatements(db, userId, proof, now) {
  const { provider } = proof;
  const statements = [];
  let namespace, subject, hash = null, accountId = null;
  if (provider === 'wg') {
    statements.push(...gameStatements(db, userId, proof, now));
    namespace = proof.region;
    accountId = proof.accountId;
    subject = String(accountId);
  } else if (provider === 'google') {
    namespace = 'https://accounts.google.com';
    requireValid(proof.issuer === namespace);
    subject = proof.sub;
    requireValid(typeof subject === 'string' && /^[!-~]{1,255}$/.test(subject));
  } else {
    requireValid(provider === 'email' && typeof proof.email === 'string');
    namespace = 'local';
    subject = proof.email.trim().toLowerCase();
    requireValid(subject.length <= 254 && /^[!-?A-~]+@[a-z0-9.-]+$/.test(subject));
    hash = proof.passwordHash;
    requireValid(typeof hash === 'string' && hash.trim());
  }
  statements.push(db.prepare(`INSERT INTO auth_identities
    (id,user_id,provider,namespace,subject,verified_at,created_at,password_hash,wg_account_id)
    VALUES (?,(SELECT id FROM users WHERE id=? AND status='active'),?,?,?,?,?,?,?)`)
    .bind(crypto.randomUUID(), userId, provider, namespace, subject, now, now, hash, accountId));
  return statements;
}

// Return prepared statements so Phase 03 can include proof consumption and audit.
export function userStore(env) {
  if (env.USER_CORE !== 'enabled') throw new Error('User core disabled');
  const db = env.DB;
  const timestamp = () => Math.floor(Date.now() / 1000);
  return {
    registration(proof) {
      const userId = crypto.randomUUID();
      const publicId = crypto.randomUUID();
      const now = timestamp();
      const statements = [
        db.prepare(`INSERT INTO users(id,public_id,status,created_at,updated_at)
          VALUES (?,?,'active',?,?)`).bind(userId, publicId, now, now),
        ...identityStatements(db, userId, proof, now),
      ];
      return { userId, publicId, statements };
    },
    addIdentity(userId, proof) {
      return identityStatements(db, userId, proof, timestamp());
    },
    linkGame(userId, proof) {
      return gameStatements(db, userId, proof, timestamp());
    },
    games(userId) {
      return db.prepare(`SELECT region,account_id,slot,is_primary FROM game_accounts
        WHERE user_id=? ORDER BY slot`).bind(userId).all();
    },
  };
}
