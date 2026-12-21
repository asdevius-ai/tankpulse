// Local migration/recovery rehearsal and query measurements, using synthetic data only.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { fixture, migrations, setup, origin } from './harness.mjs';
import { issueSession } from '../worker/src/sessions.js';
import { userStore } from '../worker/src/users.js';

const temp = mkdtempSync(join(tmpdir(), 'tankpulse-phase05-'));
const db = new DatabaseSync(join(temp, 'staging-synthetic.sqlite'));
const schema = readFileSync(new URL('../worker/schema.sql', import.meta.url), 'utf8');
const statements = ['players', 'records', 'mod_battles', 'tank_snapshots'].map((table) =>
  `SELECT * FROM ${table} ORDER BY account_id`);
function baseline(database) {
  const rows = statements.map((sql) => database.prepare(sql).all().map(({ epoch_id, ...row }) => row));
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}
function check(database) {
  assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(database.prepare('PRAGMA quick_check').get().quick_check, 'ok');
}
db.exec(schema);
migrations.slice(0, 4).forEach((migration) => db.exec(migration));
db.exec(fixture);
const before = baseline(db);
const backupPath = join(temp, 'before-0005.sqlite');
await backup(db, backupPath);
migrations.slice(4).forEach((migration) => db.exec(migration));
assert.equal(baseline(db), before);
check(db);
const restored = new DatabaseSync(backupPath, { readOnly: true });
assert.equal(baseline(restored), before);
assert.equal(restored.prepare("SELECT count(*) n FROM sqlite_master WHERE name='reauth_attempts'").get().n, 0);
check(restored);
restored.close();
db.close();
console.log('Synthetic 0004 backup, migration to 0006, and restored row checksum: OK');

const t = await setup();
const store = userStore(t.env);
const user = store.registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: 'synthetic-benchmark' });
await t.env.DB.batch(user.statements);
await t.env.DB.batch(store.linkGame(user.userId, { provider: 'wg', region: 'eu', accountId: 500, nickname: 'BenchSynthetic' }));
const cookie = (await issueSession(t.env, user.userId)).split(';')[0];
t.jar.set('__Host-tankpulse', cookie.split('=')[1]);
const now = Math.floor(Date.now() / 1000);
const epoch = t.db.prepare('SELECT id FROM game_ownership_epochs WHERE account_id=500').get().id;
t.db.prepare(`WITH RECURSIVE n(i) AS (VALUES(0) UNION ALL SELECT i+1 FROM n WHERE i<19999)
  INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,epoch_id)
  SELECT 500,i%48+1,?-i*140,1,i%2,1-(i%2),300+i%2500,i%5,i%3,0,1,1000,?-i*140,? FROM n`)
  .run(now, now, epoch);
const queries = [
  ['/api/me/battles?game=500&limit=25', 'newest page'],
  ['/api/me/battles?game=500&limit=25&sort=damage&result=win', 'damage-sorted page'],
  ['/api/me/battles/tanks?game=500', 'history tank choices'],
  [`/api/me/stats?game=500&from=${now - 30 * 86400}&to=${now + 1}&daily=1`, '30-day aggregate and daily chart'],
];
for (const [path, name] of queries) {
  const timings = [];
  let bytes;
  for (let i = 0; i < 7; i++) {
    const start = performance.now();
    const response = await t.send(path, { headers: { Origin: origin } });
    assert.equal(response.status, 200);
    bytes = (await response.arrayBuffer()).byteLength;
    timings.push(performance.now() - start);
  }
  const median = timings.sort((a, b) => a - b)[3];
  console.log(`${name}: median ${median.toFixed(1)} ms, ${bytes} response bytes (20,000 synthetic rows; node:sqlite)`);
}
