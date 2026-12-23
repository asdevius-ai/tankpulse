// The typed copy of a battle's details the site shows: whatever a stored battle holds, only
// known fields of known types come out (docs/js/battledata.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { cleanBattle, readBattle } from '../docs/js/battledata.js';
import { MARK, paths, sample, VALUES, withValue } from './battle-sample.mjs';

const zip = (v) => new Uint8Array(deflateSync(Buffer.from(typeof v === 'string' ? v : JSON.stringify(v))));

// Fields of the copy that hold free text; everything else is a number, a boolean, null or one of a few words.
const TEXT = /\.(name|clan|short_name|user_name|display|gui_type_name|bonus_type_name|finish_reason_name|e|type)$|devices\.\d+$|tankmen\.\d+$/;

function check(v, path = '') {
  if (v === null || typeof v === 'boolean') return;
  if (typeof v === 'number') return assert.ok(Number.isFinite(v) && Math.abs(v) <= Number.MAX_SAFE_INTEGER, path);
  if (typeof v === 'string') {
    assert.ok(v.length <= 80, `${path} is too long`);
    if (path === '.battle.result') assert.ok(['win', 'loss', 'draw'].includes(v), path);
    else if (/\.class$/.test(path)) assert.ok(['lightTank', 'mediumTank', 'heavyTank', 'AT-SPG', 'SPG'].includes(v), path);
    else assert.match(path, TEXT, `unexpected text at ${path}: ${v}`);
    if (/map\.name$/.test(path)) assert.match(v, /^[\w-]*$/);
    return;
  }
  assert.equal(typeof v, 'object', path);
  for (const [k, x] of Object.entries(v)) check(x, `${path}.${k}`);
}

test('a real battle keeps everything the page shows', () => {
  const n = cleanBattle(sample());
  check(n);
  const src = sample();
  assert.deepEqual(n.battle, { ...n.battle, team: 1, result: 'win', start_time: src.battle.start_time, duration: 420, map: { name: '05_prohorovka', display: 'Прохорівка' } });
  assert.equal(n.me.damage_dealt, src.me.damage_dealt);
  assert.equal(n.me.survived, true);
  assert.equal(n.economy.screen.credits_total, -1200);
  assert.deepEqual(n.players.map((p) => [p.vehicle_id, p.account_id, p.name, p.clan, p.platoon_id, p.tank.class]), [
    [11, 1, 'Me', 'CLAN', 7, 'heavyTank'], [12, 2, 'Mate', '', 7, 'mediumTank'], [13, 3, 'Foe', '', null, 'AT-SPG'],
  ]);
  assert.deepEqual(n.targets[0].crits, { count: 3, critical_devices: ['track'], destroyed_devices: ['ammoBay', '9'], destroyed_tankmen: ['driver'] });
  assert.equal(n.timeline.events.length, src.timeline.events.length);
  assert.deepEqual(n.timeline.tracks['13'], [[5, 100, 100], [20], [40, 120, 90]]);
  assert.deepEqual(n.timeline.meta.map.bbox, [-500, -500, 500, 500]);
});

test('any value in any field gives a typed copy or a refusal, never something else', () => {
  let refused = 0;
  let n = 0;
  for (const path of paths(sample())) {
    for (const value of VALUES) {
      n++;
      let out;
      try {
        out = cleanBattle(withValue(sample(), path, value));
      } catch (e) {
        assert.equal(e.message, 'not a battle', path.join('.'));
        refused++;
        continue;
      }
      check(out);
    }
  }
  assert.ok(n > 2000);
  assert.ok(refused > 0 && refused < 60, String(refused)); // only without battle or me
});

test('unknown results, classes and names of built-in properties have no value', () => {
  for (const v of ['constructor', '__proto__', 'toString', MARK, 1, null, ['win']]) {
    const n = sample();
    n.battle.result = v;
    n.tank.class = v;
    assert.equal(cleanBattle(n).battle.result, null);
    assert.equal(cleanBattle(n).tank.class, null);
  }
});

test('missing parts are fine, long lists are cut', () => {
  const bare = cleanBattle({ battle: {}, me: {} });
  check(bare);
  assert.deepEqual([bare.players, bare.targets, bare.timeline, bare.economy], [[], [], null, null]);
  const n = sample();
  n.players = Array.from({ length: 5000 }, () => ({}));
  n.timeline.events = Array.from({ length: 50_000 }, () => ({ e: 'shot', rt: 1 }));
  n.timeline.tracks['11'] = Array.from({ length: 50_000 }, (_, i) => [i, 1, 1]);
  const out = cleanBattle(n);
  assert.equal(out.players.length, 100);
  assert.equal(new Set(out.players.map((p) => p.vehicle_id)).size, 100, 'rows without an id stay apart');
  assert.equal(out.timeline.events.length, 10_000);
  assert.equal(out.timeline.tracks['11'].length, 2_000);
});

test('stored bytes: damaged ones and huge ones are refused', async () => {
  assert.equal((await readBattle(zip({ normalized: sample(), raw: {} }))).me.damage_dealt, sample().me.damage_dealt);
  const good = zip({ normalized: sample() });
  for (const bad of [new Uint8Array(0), new Uint8Array([1, 2, 3]), good.subarray(0, -10), zip('<html>'), zip('null'), zip('{}'), zip({ normalized: [] }), zip({ normalized: { battle: {} } })])
    await assert.rejects(readBattle(bad));
  await assert.rejects(readBattle(zip(JSON.stringify({ normalized: sample() }) + ' '.repeat(20_000_000))), /too large/);
});
