// A D1-shaped wrapper around node:sqlite, so the Worker's real SQL runs in tests.
// batch() runs its statements in one transaction, as D1 does.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

class Stmt {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }
  bind(...params) {
    return new Stmt(this.db, this.sql, params);
  }
  _isRead() {
    return /^\s*(SELECT|WITH)\b/i.test(this.sql);
  }
  _exec() {
    const st = this.db.prepare(this.sql);
    if (this._isRead()) return { results: st.all(...this.params), meta: { changes: 0 } };
    const r = st.run(...this.params);
    return { results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  }
  async all() {
    return this._exec();
  }
  async run() {
    return this._exec();
  }
  async first(col) {
    const row = this.db.prepare(this.sql).get(...this.params);
    if (row === undefined) return null;
    return col ? row[col] : { ...row };
  }
}

export function makeD1(schemaPath = new URL('../worker/schema.sql', import.meta.url)) {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(schemaPath, 'utf8'));
  return {
    raw: db,
    prepare: (sql) => new Stmt(db, sql),
    async batch(stmts) {
      db.exec('BEGIN');
      try {
        const out = stmts.map((s) => s._exec());
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
}
