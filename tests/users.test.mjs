import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backup, DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeD1, migrations } from './d1-sqlite.mjs';
import { userStore } from '../worker/src/users.js';
import worker from '../worker/src/index.js';

const migration = readFileSync(new URL('../worker/migrations/0001_user_core.sql', import.meta.url), 'utf8');
const google = (sub) => ({ provider: 'google', issuer: 'https://accounts.google.com', sub });
const wg = (accountId) => ({ provider: 'wg', region: 'eu', accountId, nickname: 'Player' });

function setup() {
  const DB = makeD1();
  for (const { sql } of migrations()) DB.raw.exec(sql);
  const store = userStore({ DB, USER_CORE: 'enabled' });
  async function register(proof) {
    const { userId, statements } = store.registration(proof);
    await DB.batch(statements);
    return userId;
  }
  return { DB, store, register, db: DB.raw };
}

test('disabled by default, verified keys are separate, failed registration rolls back', async () => {
  const { store, register, db } = setup();
  assert.throws(() => userStore({}), /disabled/);
  const email = { provider: 'email', email: ' Foo@Example.org ', passwordHash: 'synthetic-hash' };
  const id = await register(email);
  assert.notEqual(await register(google('foo@example.org')), id);
  await assert.rejects(register({ ...email, email: 'foo@example.org' }), /UNIQUE/);
  assert.equal(db.prepare('SELECT count(*) n FROM users').get().n, 2);
  for (const proof of [wg(0), wg(1.5), wg(2 ** 53), wg('01'), { ...wg(1), region: 'na' },
    { ...google('sub'), issuer: 'other' }, { ...email, passwordHash: null }]) {
    assert.throws(() => store.registration(proof), /Invalid/);
  }
});

test('one owner across keys, shared slots, one primary, atomic player activation', async () => {
  const { DB, db, register, store } = setup();
  const a = await register(google('a'));
  const b = await register(google('b'));
  db.exec("INSERT INTO players(account_id,nickname,active,added_at) VALUES (10,'Old',0,1)");
  await DB.batch(store.linkGame(a, wg(10)));
  assert.equal(db.prepare('SELECT active FROM players').get().active, 1);
  db.exec('UPDATE players SET active=0');
  await DB.batch(store.addIdentity(a, wg(10)));
  await DB.batch(store.linkGame(a, wg(10)));
  assert.deepEqual({ ...db.prepare('SELECT active,nickname FROM players').get() }, { active: 0, nickname: 'Old' });
  await assert.rejects(register(wg(10)), /UNIQUE/);
  await assert.rejects(DB.batch(store.linkGame(b, wg(10))), /UNIQUE/);
  await DB.batch(store.linkGame(a, wg(11)));
  assert.throws(() => db.prepare(`INSERT INTO auth_identities
    VALUES ('bad',?,'wg','eu','11',1,1,NULL,NULL,11)`).run(b), /FOREIGN KEY/);
  await assert.rejects(DB.batch(store.addIdentity(a, wg(12))), /NOT NULL/);
  assert.equal(db.prepare('SELECT count(*) n FROM players').get().n, 2);
  assert.equal((await store.games(a)).results.length, 2);
  db.exec('UPDATE game_accounts SET is_primary=1 WHERE slot=1');
  assert.throws(() => db.exec('UPDATE game_accounts SET is_primary=1 WHERE slot=2'), /UNIQUE/);
  assert.throws(() => db.exec('UPDATE game_accounts SET slot=3'), /CHECK/);
  assert.throws(() => db.exec('DELETE FROM players'), /FOREIGN KEY/);
  assert.throws(() => db.exec('DELETE FROM game_accounts WHERE account_id=10'), /FOREIGN KEY/);
  db.exec("UPDATE users SET status='suspended'");
  await assert.rejects(DB.batch(store.linkGame(b, wg(15))), /NOT NULL/);
  assert.equal(db.prepare('SELECT count(*) n FROM players').get().n, 2);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('disabled identities remain reserved and cannot count as a last login', async () => {
  const { DB, db, store, register } = setup();
  const id = await register(wg(1));
  await DB.batch(store.addIdentity(id, google('second')));
  db.exec("UPDATE auth_identities SET disabled_at=2 WHERE provider='google'");
  await assert.rejects(register(google('second')), /UNIQUE/);
  assert.throws(() => db.exec('UPDATE auth_identities SET disabled_at=3'), /last login/);
  assert.throws(() => db.exec("DELETE FROM auth_identities WHERE provider='wg'"), /last login/);
  assert.throws(() => db.exec("UPDATE auth_identities SET subject='2'"), /immutable/);
});

function snapshot(db) {
  return ['players','records','tank_snapshots','events','meta','mod_battles','mod_match']
    .map((table) => db.prepare('SELECT * FROM ' + table + ' ORDER BY 1,2').all());
}

async function responses(DB) {
  const results = [];
  for (const [path, status = 200] of [['players'], ['aggregate?n=2'], ['aggregate?from=1&to=20'],
    ['records?account_id=1&limit=1'], ['records?account_id=1&before_ts=20&before_id=2'],
    ['battle?account_id=1&arena=42'], ['records', 400], ['battle?account_id=1&arena=99', 404]]) {
    const r = await worker.fetch(new Request('https://example.test/api/' + path), { DB }, {});
    const body = Buffer.from(await r.arrayBuffer());
    assert.equal(r.status, status, path + ' ' + body);
    results.push([r.status, [...r.headers], body]);
  }
  assert.equal(JSON.parse(results[1][2]).players[0].boundary, 3);
  assert.equal(JSON.parse(results[4][2]).records[0].id, 1);
  return results;
}

test('migration preserves tracker rows and HTTP responses, backup restores baseline', async (t) => {
  const DB = makeD1();
  const dir = mkdtempSync(join(tmpdir(), 'tracker-'));
  let restored;
  t.after(() => {
    restored?.close();
    rmSync(dir, { recursive: true, force: true });
  });
  DB.raw.exec(`
    INSERT INTO players(account_id,nickname,added_at,rec_battles,rec_records,rec_single)
      VALUES (1,'One',1,4,2,1);
    INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,arena_unique_id)
      VALUES (1,5,10,3,1,2,12,1,2,3,1,10,11,'api',NULL),(1,5,20,1,1,0,9,0,0,0,1,4,21,'mod','42');
    INSERT INTO tank_snapshots VALUES (1,5,4,2,2,21,1,2,3,2,14);
    INSERT INTO mod_battles(arena_unique_id,account_id,ts,received_at,summary,detail)
      VALUES ('42',1,20,21,'{}',x'0001ff');
    INSERT INTO events(ts,account_id,kind) VALUES (1,1,'test');
    INSERT INTO meta VALUES ('test','1');
  `);
  const original = snapshot(DB.raw);
  const before = await responses(DB);
  const file = join(dir, 'backup.sqlite');
  await backup(DB.raw, file);
  DB.raw.exec(migration);
  assert.equal(DB.raw.prepare('SELECT count(*) n FROM users').get().n, 0);
  // Written by hand: the store needs the profile tables of the later migrations.
  DB.raw.exec(`INSERT INTO users(id,public_id,status,created_at,updated_at) VALUES ('u','p','active',1,1);
    INSERT INTO game_accounts(id,user_id,region,account_id,slot,tracked_account_id,verified_at,created_at)
      VALUES ('g','u','eu',1,1,1,1,1);
    INSERT INTO auth_identities(id,user_id,provider,namespace,subject,verified_at,created_at,wg_account_id)
      VALUES ('i','u','wg','eu','1',1,1,1)`);
  assert.deepEqual(snapshot(DB.raw), original);
  assert.deepEqual(await responses(DB), before);
  assert.equal(DB.raw.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  restored = new DatabaseSync(file);
  assert.deepEqual(snapshot(restored), original);
  assert.throws(() => restored.prepare('SELECT * FROM users'), /no such table/);
});
