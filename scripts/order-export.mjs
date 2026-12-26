// Puts an export of D1 (`wrangler d1 export`) into the order in which it can be imported into an empty database.
// The export writes a table and its rows together, in the order of creation. A migration that rebuilds a table
// moves it behind those that point at it, and D1 refuses rows whose parent table does not exist yet.
// Usage: node scripts/order-export.mjs <export.sql> <ordered.sql>. Both files hold personal data: never in Git.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const [from, to] = process.argv.slice(2);
assert.ok(from && to && from !== to, 'Usage: node scripts/order-export.mjs <export.sql> <ordered.sql>');
const dump = readFileSync(from, 'utf8');

// SQLite itself says where a statement ends, so a text with a line that looks like SQL cannot fool it.
const statements = [];
const db = new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys = off');
for (let rest = dump.trimStart(); rest;) {
  let end = rest.indexOf(';');
  let sql;
  for (;; end = rest.indexOf(';', end + 1)) {
    assert.ok(end >= 0, 'The export ends in the middle of a statement');
    sql = rest.slice(0, end + 1);
    try {
      db.exec(sql);
      break;
    } catch (error) {
      if (!/incomplete input|unrecognized token/.test(error.message)) throw error;
    }
  }
  statements.push(sql);
  rest = rest.slice(end + 1).trimStart();
}

const kind = (sql) => (/^PRAGMA\b/i.test(sql) ? 0 : /^CREATE TABLE\b/i.test(sql) ? 1 : /^(INSERT|DELETE)\b/i.test(sql) ? 2 : 3);
const ordered = statements.map((sql, i) => [kind(sql), i, sql]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((s) => s[2]);
writeFileSync(to, ordered.join('\n') + '\n');

// The same tables with the same rows, now with the foreign keys on.
const copy = new DatabaseSync(':memory:');
copy.exec(`BEGIN;\n${ordered.join('\n')}\nCOMMIT;`);
assert.deepEqual(copy.prepare('PRAGMA foreign_key_check').all(), []);
const all = (d, sql) => d.prepare(sql).all().map((r) => JSON.stringify(r)).sort();
const SCHEMA = "SELECT type, name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'";
assert.deepEqual(all(copy, SCHEMA), all(db, SCHEMA));
const tables = copy.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all();
let rows = 0;
for (const { name } of tables) {
  const mine = all(copy, `SELECT * FROM "${name}"`);
  assert.deepEqual(mine, all(db, `SELECT * FROM "${name}"`), name);
  rows += mine.length;
}
console.log(`${tables.length} tables, ${rows} rows, foreign keys hold`);
