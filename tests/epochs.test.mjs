// Migration 0005 (profiles, privacy, ownership epochs) on the real SQL in node:sqlite:
// empty database, database after 0001-0004 with synthetic legacy history, boundaries, several
// owners and re-links, integrity checks. node:sqlite is not workerd: concurrent behaviour is
// repeated in tests/user-races.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeD1, migrations } from './d1-sqlite.mjs';

const all = migrations();
const upTo = (n) => all.filter((m) => m.name < `000${n + 1}`);
const only5 = all.find((m) => m.name.startsWith('0005'));
const NOW = Math.floor(Date.now() / 1000);

function db(through = 5) {
  const d = makeD1().raw;
  for (const m of upTo(through)) d.exec(m.sql);
  return d;
}
const one = (d, sql, ...a) => { const r = d.prepare(sql).get(...a); return r && { ...r }; };
const rows = (d, sql, ...a) => d.prepare(sql).all(...a).map((r) => ({ ...r }));
const n = (d, sql, ...a) => one(d, sql, ...a).n;

function integrity(d) {
  assert.deepEqual(rows(d, 'PRAGMA foreign_key_check'), []);
  assert.equal(one(d, 'PRAGMA quick_check').quick_check, 'ok');
}

const user = (d, id, at = 1) => d.prepare("INSERT INTO users(id,public_id,status,created_at,updated_at) VALUES (?,?,'active',?,?)").run(id, 'p-' + id, at, at);
const player = (d, id) => d.prepare('INSERT OR IGNORE INTO players(account_id,nickname,added_at) VALUES (?,?,1)').run(id, 'P' + id);
function link(d, userId, account, at) {
  player(d, account);
  d.prepare(`INSERT INTO game_accounts(id,user_id,region,account_id,slot,tracked_account_id,verified_at,created_at)
    VALUES (?,?, 'eu',?, (SELECT min(column1) FROM (VALUES (1),(2)) WHERE column1 NOT IN (SELECT slot FROM game_accounts WHERE user_id=?)),?,?,?)`)
    .run(`g-${userId}-${account}-${at}`, userId, account, userId, account, at, at);
}
const unlink = (d, userId, account) => d.prepare('DELETE FROM game_accounts WHERE user_id=? AND account_id=?').run(userId, account);
const api = (d, account, ts, detected, extra = {}) => d.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,arena_unique_id,status)
  VALUES (?,1,?,1,1,0,100,0,0,0,1,10,?,?,?,?)`).run(account, ts, detected, extra.source || 'api', extra.arena || null, extra.status || 'final').lastInsertRowid;
const mod = (d, account, arena, ts, received) => d.prepare(`INSERT INTO mod_battles(arena_unique_id,account_id,ts,received_at,summary,detail) VALUES (?,?,?,?,'{}',x'00ff')`).run(String(arena), account, ts, received).lastInsertRowid;
const epochOf = (d, table, id) => one(d, `SELECT epoch_id e FROM ${table} WHERE id=?`, Number(id)).e;

test('0005 on an empty database: objects, defaults, integrity', () => {
  const d = db();
  for (const t of ['user_profiles', 'user_privacy', 'game_ownership_epochs']) assert.ok(one(d, "SELECT 1 x FROM sqlite_schema WHERE name=?", t), t);
  assert.ok(rows(d, 'PRAGMA table_info(records)').some((c) => c.name === 'epoch_id'));
  assert.ok(rows(d, 'PRAGMA table_info(mod_battles)').some((c) => c.name === 'epoch_id'));
  integrity(d);
  // A new user gets a profile row and eight private categories (friends: friends only).
  user(d, 'u1', 7);
  assert.deepEqual(one(d, 'SELECT display_name,bio,avatar_kind,avatar_id,created_at FROM user_profiles WHERE user_id=?', 'u1'),
    { display_name: null, bio: '', avatar_kind: 'initials', avatar_id: null, created_at: 7 });
  const levels = Object.fromEntries(rows(d, 'SELECT category,level FROM user_privacy WHERE user_id=?', 'u1').map((r) => [r.category, r.level]));
  assert.deepEqual(levels, { profile: 'private', games: 'private', stats: 'private', battles: 'private', battle_details: 'private',
    friends: 'friends', achievements: 'private', leaderboard: 'private' });
  integrity(d);
});

test('0005 constraints: profile text, avatar, categories, levels', () => {
  const d = db();
  user(d, 'u1');
  const set = (col, v) => d.prepare(`UPDATE user_profiles SET ${col}=? WHERE user_id='u1'`).run(v);
  for (const bad of ['', ' x', 'x<b>', 'a>b', 'x'.repeat(33), 'a\nb', 'a\u0000b']) assert.throws(() => set('display_name', bad), /CHECK/, JSON.stringify(bad));
  set('display_name', 'Гравець 1');
  assert.throws(() => set('bio', 'x'.repeat(281)), /CHECK/);
  assert.throws(() => set('bio', '<script>'), /CHECK/);
  assert.throws(() => d.prepare("UPDATE user_profiles SET avatar_kind='builtin' WHERE user_id='u1'").run(), /CHECK/);
  assert.throws(() => d.prepare("UPDATE user_profiles SET avatar_kind='builtin', avatar_id=17 WHERE user_id='u1'").run(), /CHECK/);
  assert.throws(() => d.prepare("UPDATE user_profiles SET avatar_kind='initials', avatar_id=3 WHERE user_id='u1'").run(), /CHECK/);
  d.prepare("UPDATE user_profiles SET avatar_kind='builtin', avatar_id=16 WHERE user_id='u1'").run();
  assert.throws(() => d.prepare("INSERT INTO user_privacy(user_id,category,level,updated_at) VALUES ('u1','secret','private',1)").run(), /CHECK/);
  assert.throws(() => d.prepare("UPDATE user_privacy SET level='everyone' WHERE user_id='u1'").run(), /CHECK/);
  assert.throws(() => d.prepare("DELETE FROM users WHERE id='u1'").run(), /FOREIGN KEY/);
});

test('0005 backfill on a database after 0001-0004 with synthetic legacy history', () => {
  const d = db(4);
  // 100: never linked. 200: one owner since 1000. 300: owner since 2000 but protected since
  // 1000 (an earlier owner left no trace). 400: linked once, unlinked, nobody holds it now.
  user(d, 'u1', 1);
  user(d, 'u2', 1);
  player(d, 100);
  api(d, 100, 10, 11);
  mod(d, 100, 1, 10, 11);
  d.prepare("INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,arena_unique_id) VALUES (100,1,10,1,1,0,1,0,0,0,0,0,11,'mod','1')").run();
  link(d, 'u1', 200, 1000);
  player(d, 300);
  d.prepare('INSERT INTO player_state(account_id,protected_at) VALUES (300,1000)').run();
  link(d, 'u2', 300, 2000);
  player(d, 400);
  d.prepare('INSERT INTO player_state(account_id,protected_at) VALUES (400,100)').run();

  const rec = {
    legacy200: api(d, 200, 890, 900),
    justBefore: api(d, 200, 990, 999),
    boundary: api(d, 200, 1000, 1000),
    inside: api(d, 200, 1400, 1500),
    modLegacy: api(d, 200, 480, 500, { source: 'mod', arena: '5', status: 'final' }),
    modInside: api(d, 200, 1100, 1200, { source: 'mod', arena: '6' }),
    modOldBattle: api(d, 200, 900, 1200, { source: 'mod', arena: '7' }),
    modBoundary: api(d, 200, 1000, 1000, { source: 'mod', arena: '8' }),
    orphan300: api(d, 300, 1490, 1500),
    owned300: api(d, 300, 2400, 2500),
    orphan400: api(d, 400, 140, 150),
  };
  const m = { inside: mod(d, 200, 6, 1100, 1200), oldBattle: mod(d, 200, 7, 900, 1200), legacy: mod(d, 200, 5, 480, 500), boundary: mod(d, 200, 8, 1000, 1000) };
  const before = { records: n(d, 'SELECT count(*) n FROM records'), mod: n(d, 'SELECT count(*) n FROM mod_battles'),
    checksum: one(d, 'SELECT sum(id*7+account_id+ts+damage) n FROM records').n, games: n(d, 'SELECT count(*) n FROM game_accounts') };
  integrity(d);

  d.exec(only5.sql);

  integrity(d);
  assert.equal(n(d, 'SELECT count(*) n FROM records'), before.records);
  assert.equal(n(d, 'SELECT count(*) n FROM mod_battles'), before.mod);
  assert.equal(one(d, 'SELECT sum(id*7+account_id+ts+damage) n FROM records').n, before.checksum);
  assert.equal(n(d, 'SELECT count(*) n FROM game_ownership_epochs'), before.games);
  assert.equal(n(d, 'SELECT count(*) n FROM game_ownership_epochs WHERE unlinked_at IS NULL'), 2);
  const e200 = one(d, 'SELECT id FROM game_ownership_epochs WHERE account_id=200').id;
  const e300 = one(d, 'SELECT id FROM game_ownership_epochs WHERE account_id=300').id;
  const E = (id) => epochOf(d, 'records', id);
  assert.equal(E(rec.legacy200), null);
  assert.equal(E(rec.justBefore), null);
  assert.equal(E(rec.boundary), e200, 'detected exactly at link time belongs to the epoch');
  assert.equal(E(rec.inside), e200);
  assert.equal(E(rec.modLegacy), null, 'BattleSync row received before the link is class C');
  assert.equal(E(rec.modInside), e200);
  assert.equal(E(rec.modOldBattle), null, 'received after the link but the battle ended before it: not assigned');
  assert.equal(E(rec.modBoundary), e200);
  assert.equal(E(rec.orphan300), null, 'between the first link and the current epoch: nobody');
  assert.equal(E(rec.owned300), e300);
  assert.equal(E(rec.orphan400), null);
  assert.equal(epochOf(d, 'mod_battles', m.inside), e200);
  assert.equal(epochOf(d, 'mod_battles', m.oldBattle), null);
  assert.equal(epochOf(d, 'mod_battles', m.legacy), null);
  assert.equal(epochOf(d, 'mod_battles', m.boundary), e200);
  assert.equal(n(d, "SELECT count(*) n FROM records WHERE account_id=100 AND epoch_id IS NOT NULL"), 0);
  // The migration is not idempotent by design (D1 applies it once): a second run must fail whole.
  assert.throws(() => d.exec(only5.sql));
  integrity(d);
});

test('epochs: A -> unlink -> B -> unlink -> A again, stamping and invariants', () => {
  const d = db();
  user(d, 'A');
  user(d, 'B');
  const t = NOW - 1000;
  link(d, 'A', 500, t);
  const r1 = api(d, 500, t + 10, t + 11);
  const b1 = mod(d, 500, 1, t + 12, t + 13);
  assert.equal(n(d, 'SELECT count(*) n FROM game_ownership_epochs WHERE unlinked_at IS NULL'), 1);
  unlink(d, 'A', 500);
  // Nobody holds the game: a late write has no epoch and stays unassigned.
  const late = api(d, 500, t + 20, t + 21);
  const lateMod = mod(d, 500, 2, t + 20, t + 21);
  link(d, 'B', 500, t + 30); // earlier than A's close (the database clock): bumped, never overlapping
  const r2 = api(d, 500, NOW + 5, NOW + 5);
  const b2 = mod(d, 500, 3, NOW + 5, NOW + 5);
  const tooOld = api(d, 500, 1, NOW + 5, { source: 'mod', arena: '9' }); // battle ended before the epoch
  unlink(d, 'B', 500);
  link(d, 'A', 500, t + 50);
  const r3 = api(d, 500, NOW + 9, NOW + 9);
  const e = rows(d, 'SELECT id,user_id,linked_at,unlinked_at FROM game_ownership_epochs ORDER BY id');
  assert.deepEqual(e.map((x) => x.user_id), ['A', 'B', 'A']);
  assert.equal(e.filter((x) => x.unlinked_at === null).length, 1);
  assert.equal(e[2].unlinked_at, null);
  for (let i = 1; i < e.length; i++) assert.ok(e[i].linked_at >= e[i - 1].unlinked_at, 'no overlap, half-open touching allowed');
  for (const x of e) assert.ok(x.unlinked_at === null || x.unlinked_at >= x.linked_at);
  assert.equal(epochOf(d, 'records', r1), e[0].id);
  assert.equal(epochOf(d, 'mod_battles', b1), e[0].id);
  assert.equal(epochOf(d, 'records', late), null);
  assert.equal(epochOf(d, 'mod_battles', lateMod), null);
  assert.equal(epochOf(d, 'records', r2), e[1].id);
  assert.equal(epochOf(d, 'mod_battles', b2), e[1].id);
  assert.equal(epochOf(d, 'records', tooOld), null);
  assert.equal(epochOf(d, 'records', r3), e[2].id);
  integrity(d);
});

test('epochs: database refuses overlap, a second open epoch, edits, deletion and cross-account rows', () => {
  const d = db();
  user(d, 'A');
  user(d, 'B');
  link(d, 'A', 500, NOW - 100);
  const open = one(d, 'SELECT * FROM game_ownership_epochs').id;
  const insert = (u, acc, at) => d.prepare("INSERT INTO game_ownership_epochs(user_id,region,account_id,game_id,linked_at) VALUES (?, 'eu', ?, ?, ?)").run(u, acc, 'x' + Math.random(), at);
  assert.throws(() => insert('B', 500, NOW), /UNIQUE|overlap/);
  assert.throws(() => d.prepare('UPDATE game_ownership_epochs SET user_id=? WHERE id=?').run('B', open), /immutable epoch/);
  assert.throws(() => d.prepare('UPDATE game_ownership_epochs SET linked_at=0 WHERE id=?').run(open), /immutable epoch/);
  assert.throws(() => d.prepare('DELETE FROM game_ownership_epochs WHERE id=?').run(open), /epoch history is kept/);
  assert.throws(() => d.prepare('UPDATE game_ownership_epochs SET unlinked_at=1 WHERE id=?').run(open), /CHECK/);
  unlink(d, 'A', 500);
  const closed = one(d, 'SELECT * FROM game_ownership_epochs');
  assert.ok(closed.unlinked_at >= closed.linked_at);
  assert.throws(() => d.prepare('UPDATE game_ownership_epochs SET unlinked_at=? WHERE id=?').run(closed.unlinked_at + 5, open), /closed epoch/);
  assert.throws(() => insert('B', 500, closed.unlinked_at - 5), /overlap/);
  // A row cannot be pointed at another game's epoch, nor moved once assigned.
  link(d, 'B', 600, NOW);
  const other = one(d, 'SELECT id FROM game_ownership_epochs WHERE account_id=600').id;
  const r = api(d, 500, 1, 1);
  assert.throws(() => d.prepare('UPDATE records SET epoch_id=? WHERE id=?').run(other, r), /epoch mismatch/);
  assert.throws(() => d.prepare("INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,epoch_id) VALUES (500,1,1,1,1,0,1,0,0,0,0,0,1,?)").run(other), /epoch mismatch/);
  link(d, 'A', 500, NOW);
  const mine = one(d, 'SELECT id FROM game_ownership_epochs WHERE account_id=500 AND unlinked_at IS NULL').id;
  const stamped = api(d, 500, NOW, NOW);
  assert.equal(epochOf(d, 'records', stamped), mine);
  assert.throws(() => d.prepare('UPDATE records SET epoch_id=NULL WHERE id=?').run(stamped), /epoch mismatch/);
  assert.throws(() => d.prepare('UPDATE records SET epoch_id=? WHERE id=?').run(open, stamped), /epoch mismatch/);
  // Ordinary updates that the matching does (battles, stats) are not blocked.
  d.prepare('UPDATE records SET battles=battles+1, damage=damage+1 WHERE id=?').run(stamped);
  integrity(d);
});

test('epochs: one statement for a conflicting link leaves no epoch behind', () => {
  const d = db();
  user(d, 'A');
  user(d, 'B');
  link(d, 'A', 500, NOW - 10);
  assert.throws(() => link(d, 'B', 500, NOW), /UNIQUE/);
  assert.equal(n(d, 'SELECT count(*) n FROM game_ownership_epochs'), 1);
  assert.equal(n(d, 'SELECT count(*) n FROM game_ownership_epochs WHERE user_id=?', 'B'), 0);
  integrity(d);
});

test('epochs: same-second unlink and link by another owner touch without overlapping', () => {
  const d = db();
  user(d, 'A');
  user(d, 'B');
  link(d, 'A', 500, NOW);
  unlink(d, 'A', 500);
  link(d, 'B', 500, NOW);
  const e = rows(d, 'SELECT user_id,linked_at,unlinked_at FROM game_ownership_epochs ORDER BY id');
  assert.equal(e[0].unlinked_at, e[1].linked_at, 'the half-open boundary is shared, not shared twice');
  const stamped = api(d, 500, NOW, NOW);
  assert.equal(one(d, 'SELECT u.user_id FROM records r JOIN game_ownership_epochs u ON u.id=r.epoch_id WHERE r.id=?', Number(stamped)).user_id, 'B');
});
