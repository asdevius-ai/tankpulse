import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TANK_FIELDS, decide, diffTanks } from '../worker/src/diff.js';

const api = (tank_id, r) => ({
  tank_id,
  random: { battles: 0, wins: 0, losses: 0, damage_dealt: 0, spotted: 0, frags: 0, dropped_capture_points: 0, survived_battles: 0, xp: 0, ...r },
});
const snap = (tank_id, r) => ({ tank_id, battles: 0, wins: 0, losses: 0, damage: 0, spotted: 0, frags: 0, def: 0, survived: 0, xp: 0, ...r });

test('fields list asks only for random stats', () => {
  assert.match(TANK_FIELDS, /^tank_id,random\.battles,/);
  assert.ok(!TANK_FIELDS.includes('all.'));
});

test('no change → no diffs', () => {
  const r = diffTanks([snap(1, { battles: 5, wins: 3 })], [api(1, { battles: 5, wins: 3 })]);
  assert.deepEqual(r, { diffs: [], changed: [], battles: 0 });
});

test('one battle on one tank', () => {
  const r = diffTanks(
    [snap(1, { battles: 5, wins: 3, damage: 5000 }), snap(2, { battles: 1 })],
    [api(1, { battles: 6, wins: 4, damage_dealt: 6234, frags: 2, survived_battles: 1, xp: 900 }), api(2, { battles: 1 })],
  );
  assert.equal(r.battles, 1);
  assert.equal(r.diffs.length, 1);
  assert.deepEqual(r.diffs[0], { tank_id: 1, battles: 1, wins: 1, losses: 0, damage: 1234, spotted: 0, frags: 2, def: 0, survived: 1, xp: 900 });
  assert.equal(r.changed.length, 1);
});

test('new tank counts all its battles', () => {
  const r = diffTanks([], [api(7, { battles: 2, wins: 1, damage_dealt: 3000 })]);
  assert.equal(r.battles, 2);
  assert.equal(r.diffs[0].damage, 3000);
});

test('stat correction without battles updates snapshot but records nothing', () => {
  const r = diffTanks([snap(1, { battles: 5, xp: 100 })], [api(1, { battles: 5, xp: 90 })]);
  assert.equal(r.diffs.length, 0);
  assert.equal(r.changed.length, 1);
});

test('decide: tanks explain account delta → commit, no pending', () => {
  assert.deepEqual(decide({ stored: 100, current: 102, found: 2, pendingSince: null, now: 1000 }), {
    commit: true, counter: 102, pendingSince: null, timedOut: false,
  });
});

test('decide: account ahead of tanks → wait, remember when', () => {
  const d = decide({ stored: 100, current: 101, found: 0, pendingSince: null, now: 1000 });
  assert.equal(d.commit, true); // writes pending_since
  assert.equal(d.counter, 100);
  assert.equal(d.pendingSince, 1000);
  const d2 = decide({ stored: 100, current: 101, found: 0, pendingSince: 1000, now: 1060 });
  assert.equal(d2.commit, false);
});

test('decide: partial explanation advances counter by found only', () => {
  const d = decide({ stored: 100, current: 103, found: 1, pendingSince: null, now: 1000 });
  assert.equal(d.counter, 101);
  assert.equal(d.pendingSince, 1000);
});

test('decide: timeout accepts account counter', () => {
  const d = decide({ stored: 100, current: 101, found: 0, pendingSince: 1000, now: 1000 + 15 * 60 });
  assert.equal(d.timedOut, true);
  assert.equal(d.counter, 101);
  assert.equal(d.lost, 1);
});

test('decide: tanks ahead of account → counter never passes the account counter', () => {
  const d = decide({ stored: 100, current: 100, found: 1, pendingSince: null, now: 1000 });
  assert.equal(d.counter, 100);
  assert.equal(d.commit, true);
  assert.equal(d.pendingSince, null);
});

test('regression: late diff after a timeout does not delay later battles', () => {
  // Battle 1: account 100→101, tanks never caught up within 15 min → timeout.
  let stored = 100;
  let d = decide({ stored, current: 101, found: 0, pendingSince: 1000, now: 1000 + 15 * 60 });
  assert.equal(d.timedOut, true);
  stored = d.counter; // 101
  // Battle 2: account 101→102; tanks now show both battles (found = 2 > delta 1).
  d = decide({ stored, current: 102, found: 2, pendingSince: null, now: 3000 });
  assert.equal(d.counter, 102);
  stored = d.counter;
  // Battle 3: account 102→103 must be detected (current > stored) and explained on its own.
  assert.ok(103 > stored);
  d = decide({ stored, current: 103, found: 1, pendingSince: null, now: 3060 });
  assert.equal(d.counter, 103);
  assert.equal(d.pendingSince, null);
});
