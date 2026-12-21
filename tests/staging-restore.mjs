import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

function restore(file) {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(file, 'utf8'));
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  return db;
}

const before = restore(process.argv[2]);
const after = restore(process.argv[3]);
for (const table of ['records', 'tank_snapshots', 'events', 'meta', 'mod_battles', 'mod_match']) {
  const sql = 'SELECT * FROM ' + table + ' ORDER BY 1,2';
  assert.deepEqual(after.prepare(sql).all(), before.prepare(sql).all(), table);
}
const player = 'SELECT * FROM players WHERE account_id=1';
assert.deepEqual({ ...after.prepare(player).get() }, { ...before.prepare(player).get(), active: 0 });
for (const [table, count] of [['users',3], ['players',2], ['game_accounts',2], ['auth_identities',3]]) {
  assert.equal(after.prepare('SELECT count(*) n FROM ' + table).get().n, count);
}
const games = after.prepare('SELECT * FROM game_accounts ORDER BY slot').all();
assert.equal(games[0].user_id, games[1].user_id);
assert.deepEqual(games.map((g) => [g.region,g.slot,g.is_primary,g.tracked_account_id]),
  [['eu',1,1,1], ['eu',2,0,games[1].account_id]]);
assert.ok([2,3].includes(games[1].account_id));
assert.equal(after.prepare('SELECT name FROM d1_migrations').get().name, '0001_user_core.sql');
assert.equal(after.prepare('SELECT count(*) n FROM users u WHERE NOT EXISTS (SELECT 1 FROM auth_identities i WHERE i.user_id=u.id AND disabled_at IS NULL)').get().n, 0);
assert.throws(() => after.exec('DELETE FROM auth_identities'), /last login/);
console.log('Both staging exports restored; tracker, FK, logins, slots and primary verified');
