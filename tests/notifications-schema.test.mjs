// Migration 0009 (notifications and invitations) on the real SQL in node:sqlite.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeD1, migrations } from './d1-sqlite.mjs';

const all = migrations();
const forward = all.find((m) => m.name.startsWith('0009')).sql;
const rollback = readFileSync(new URL('../worker/rollback/0009_down.sql', import.meta.url), 'utf8');
const TABLES = ['notifications', 'notification_settings', 'invite_links', 'invite_joins', 'invite_addresses'];

function before0009() {
  const d = makeD1().raw;
  for (const m of all.filter(({ name }) => name < '0009')) d.exec(m.sql);
  return d;
}

const schema = (d) => d.prepare("SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name").all();
const healthy = (d) => {
  assert.equal(d.prepare('PRAGMA quick_check').get().quick_check, 'ok');
  assert.deepEqual(d.prepare('PRAGMA foreign_key_check').all(), []);
};

test('0009 up, down, up: the same schema, and nothing of the earlier one changes', () => {
  const d = before0009();
  const old = schema(d);
  d.exec(forward);
  const applied = schema(d);
  // Additive: every object of the earlier migrations, the triggers of 0007 included, is as before.
  const names = new Set(old.map((o) => o.name));
  assert.deepEqual(applied.filter((o) => names.has(o.name)), old);
  d.exec(rollback);
  assert.deepEqual(schema(d), old);
  healthy(d);
  d.exec(forward);
  assert.deepEqual(schema(d), applied);
  healthy(d);
  assert.deepEqual(applied.filter((o) => !names.has(o.name) && o.type === 'table').map((o) => o.name).sort(), [...TABLES].sort());
  assert.deepEqual(applied.filter((o) => !names.has(o.name) && o.type === 'trigger').map((o) => o.name).sort(),
    ['notification_bounds', 'notification_mail_off', 'notify_answer', 'notify_request_insert', 'notify_request_update']);
});

test('0009 on a database in use: no backfill, and rows follow their users', () => {
  const d = before0009();
  for (const id of ['a', 'b']) d.exec(`INSERT INTO users VALUES ('${id}','p${id}','active',1,1,1)`);
  d.exec("INSERT INTO friendships VALUES ('a','b','pending','a',5,5,NULL,NULL,NULL)");
  d.exec(forward);
  for (const table of TABLES) assert.equal(d.prepare(`SELECT count(*) n FROM ${table}`).get().n, 0, table);
  d.exec("UPDATE friendships SET status='accepted', accepted_at=6, updated_at=6");
  assert.deepEqual(d.prepare('SELECT user_id, kind, actor_id, raised_at FROM notifications').all().map((r) => ({ ...r })),
    [{ user_id: 'a', kind: 'friend_accepted', actor_id: 'b', raised_at: 6 }]);
  // Users are deactivated, not deleted, but no new reference to one may keep a row alive.
  for (const table of TABLES.slice(0, -1)) {
    const keys = d.prepare(`PRAGMA foreign_key_list(${table})`).all();
    assert.ok(keys.length && keys.every((k) => k.table === 'users' && k.on_delete === 'CASCADE'), table);
  }
  healthy(d);
});
