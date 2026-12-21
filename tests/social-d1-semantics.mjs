import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
try {
  const db = await mf.getD1Database('DB');
  const sql = (statement, ...args) => args.length ? db.prepare(statement).bind(...args) : db.prepare(statement);
  await sql('CREATE TABLE pair (id INTEGER PRIMARY KEY, sender TEXT NOT NULL, state TEXT NOT NULL, CHECK(state IN (\'pending\', \'accepted\')))').run();
  const read = () => sql('SELECT sender, state FROM pair WHERE id = 1');
  const upsert = (sender) => sql(`
    INSERT INTO pair VALUES (1, ?, 'pending') ON CONFLICT(id) DO UPDATE SET state = 'accepted'
    WHERE pair.sender <> excluded.sender AND pair.state = 'pending'
    RETURNING sender, state`, sender);

  const [before, inserted, after] = await db.batch([read(), upsert('A'), read()]);
  assert.deepEqual(before.results, []);
  assert.deepEqual(inserted.results, [{ sender: 'A', state: 'pending' }]);
  assert.deepEqual(after.results, inserted.results);
  const [skipped] = await db.batch([upsert('A'), read()]);
  assert.deepEqual(skipped.results, []);
  assert.equal(skipped.meta.changes, 0);

  await assert.rejects(db.batch([upsert('B'), sql("UPDATE pair SET state = 'invalid'")]), /CHECK constraint failed/);
  assert.deepEqual(await read().first(), { sender: 'A', state: 'pending' });

  for (let i = 0; i < 10; i++) {
    await sql('DELETE FROM pair').run();
    const results = await Promise.all(['A', 'B'].map(sender => db.batch([read(), upsert(sender), read()])));
    const [first, second] = results.sort((a, b) => a[0].results.length - b[0].results.length);
    assert.deepEqual(first[0].results, []);
    assert.deepEqual(first[1].results, first[2].results);
    assert.equal(first[2].results[0].state, 'pending');
    assert.deepEqual(second[0].results, first[2].results);
    assert.deepEqual(second[1].results, second[2].results);
    assert.equal(second[2].results[0].state, 'accepted');
    assert.deepEqual(await read().first(), second[2].results[0]);
  }
  const [reset, removed, afterRemove] = await db.batch([
    sql("UPDATE pair SET state = 'pending' WHERE state = 'accepted' RETURNING sender, state"),
    sql("DELETE FROM pair WHERE state = 'pending' RETURNING sender, state"),
    read(),
  ]);
  assert.equal(reset.results.length, 1);
  assert.equal(reset.results[0].state, 'pending');
  assert.deepEqual(removed.results, reset.results);
  assert.deepEqual(afterRemove.results, []);
  console.log('Passed: ordered batch reads/writes, INSERT/UPDATE/DELETE RETURNING, no-op UPSERT WHERE, rollback, 10 concurrent batches');
} finally {
  await mf.dispose();
}
