// Optional integration check. Pass a local Miniflare package directory.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { makeD1 } from './d1-sqlite.mjs';
import { userStore } from '../worker/src/users.js';
import { issueSession, readSession, rotateSession } from '../worker/src/sessions.js';

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const wg = (accountId) => ({ provider: 'wg', region: 'eu', accountId, nickname: 'Player' });
try {
  const DB = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  schema.exec(readFileSync(new URL('../worker/migrations/0001_user_core.sql', import.meta.url), 'utf8'));
  schema.exec(readFileSync(new URL('../worker/migrations/0002_sessions.sql', import.meta.url), 'utf8'));
  schema.exec(readFileSync(new URL('../worker/migrations/0003_auth.sql', import.meta.url), 'utf8'));
  const ddl = schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid").all();
  await DB.batch(ddl.map(({ sql }) => DB.prepare(sql)));
  const store = userStore({ DB, USER_CORE: 'enabled' });
  async function race(batches, pattern) {
    const results = await Promise.allSettled(batches.map((batch) => DB.batch(batch)));
    const failures = results.filter((r) => r.status === 'rejected');
    assert.equal(failures.length, 1, JSON.stringify(results));
    assert.match(failures[0].reason.message, pattern);
  }
  const register = (sub) => store.registration({ provider: 'google', issuer: 'https://accounts.google.com', sub });
  await race([register('same').statements, register('same').statements], /UNIQUE/);
  const a = register('a'), b = register('b');
  await DB.batch([...a.statements, ...b.statements]);
  await race([a,b].map(({ userId }) => store.linkGame(userId, wg(1))), /UNIQUE/);
  const owner = await DB.prepare('SELECT user_id FROM game_accounts').first('user_id');
  await race([2,3].map((id) => store.addIdentity(owner, wg(id))), /NOT NULL/);
  const { results } = await DB.prepare('SELECT id FROM auth_identities WHERE user_id=?').bind(owner).all();
  assert.equal(results.length, 2);
  await race(results.map(({ id }) => [DB.prepare('DELETE FROM auth_identities WHERE id=?').bind(id)]), /last login/);
  for (const [table, count] of [['users',3], ['players',2], ['game_accounts',2], ['auth_identities',3]]) {
    assert.equal(await DB.prepare('SELECT count(*) n FROM ' + table).first('n'), count);
  }
  assert.deepEqual((await DB.prepare('PRAGMA foreign_key_check').all()).results, []);
  const env = { DB, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled' };
  const token = await issueSession(env, owner);
  const request = value => new Request('https://app.test', { headers: { Cookie: value.split(';')[0] } });
  const session = await readSession(request(token), env);
  const rotations = await Promise.all([rotateSession(env, session), rotateSession(env, session)]);
  assert.equal(rotations.filter(Boolean).length, 1);
  assert.equal(await readSession(request(token), env), null);
  const rotated = request(rotations.find(Boolean));
  assert.equal((await readSession(rotated, env)).userId, owner);
  await DB.prepare("UPDATE users SET status='suspended' WHERE id=?").bind(owner).run();
  await DB.prepare("UPDATE users SET status='active' WHERE id=?").bind(owner).run();
  assert.equal(await readSession(rotated, env), null);
  console.log('Passed: duplicate registration, ownership, final slot, last login, rotation, suspension');
} finally {
  await mf.dispose();
}
