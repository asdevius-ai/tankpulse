// Restores two exports of D1 with the tables of 0011 (`wrangler d1 export`) and demands that they hold the same:
// an export of a database, and one of the database it was imported into. Rows with old times must get back in,
// which works because the export creates the triggers after the data.
// Usage: node tests/moderation-restore.mjs <before.sql> <after.sql>, a few seconds.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

function restore(file) {
  const dump = readFileSync(file, 'utf8');
  const lastRow = dump.lastIndexOf('\nINSERT INTO "'), firstTrigger = dump.search(/^CREATE TRIGGER /m);
  assert.ok(lastRow > 0 && firstTrigger > lastRow, `${file}: triggers must come after the data`);
  const db = new DatabaseSync(':memory:');
  db.exec(`BEGIN;\n${dump}\nCOMMIT;`);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  return db;
}

const all = (db, sql) => db.prepare(sql).all().map((r) => ({ ...r }));
const schema = (db) => all(db, "SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name");
const sorted = (db, table) => all(db, `SELECT * FROM ${table}`).map((r) => JSON.stringify(r)).sort();
const before = restore(process.argv[2]);
const after = restore(process.argv[3]);
assert.deepEqual(schema(after), schema(before));
const tables = schema(before).filter((o) => o.type === 'table').map((o) => o.name);
let count = 0;
for (const table of [...tables, 'sqlite_sequence']) {
  const rows = sorted(before, table);
  assert.deepEqual(sorted(after, table), rows, table);
  count += rows.length;
}
for (const table of ['staff', 'moderation_cases', 'reports', 'staff_ties', 'sanctions', 'appeals', 'suspended_visits', 'moderation_log']) {
  assert.ok(all(before, `SELECT 1 FROM ${table} LIMIT 1`).length, `${table} has no row to check`);
}
// The rules hold again in the restored database.
assert.throws(() => after.exec("INSERT INTO moderation_log(at, action) VALUES (1, 'x')"), /log_fixed/);
assert.throws(() => after.exec('DELETE FROM staff'), /staff_fixed/);
console.log(`Both exports restored: ${tables.length} tables, ${count} rows and the schema agree, integrity and foreign keys hold`);
