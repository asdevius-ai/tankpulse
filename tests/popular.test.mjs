import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sumBattles, rollSnapshots, pickBase, topDiff, shiftSnapshots } from '../scripts/popular-lib.mjs';

test('sumBattles adds battles per tank and skips missing accounts', () => {
  const r = sumBattles({
    1: [{ tank_id: 10, statistics: { battles: 5 } }, { tank_id: 20, statistics: { battles: 1 } }],
    2: [{ tank_id: 10, statistics: { battles: 3 } }],
    3: null,
  });
  assert.deepEqual(r, { sums: { 10: 8, 20: 1 }, players: 2 });
});

test('rollSnapshots keeps ~one per day and drops old ones', () => {
  const D = 86400;
  let l = rollSnapshots([], { at: 0 });
  l = rollSnapshots(l, { at: 6 * 3600 }); // too soon, not stored
  assert.equal(l.length, 1);
  l = rollSnapshots(l, { at: D });
  assert.equal(l.length, 2);
  l = rollSnapshots(l, { at: 10 * D });
  assert.deepEqual(l.map((s) => s.at), [10 * D]);
});

test('pickBase takes the oldest snapshot inside the window, not a fresh one', () => {
  const D = 86400;
  const l = [{ at: 0 }, { at: 2 * D }, { at: 8 * D }];
  assert.equal(pickBase(l, 8 * D + 3600).at, 2 * D);
  assert.equal(pickBase([{ at: 100 }], 200), null);
});

test('topDiff ranks battles played between snapshots and ignores drops', () => {
  const r = topDiff({ 1: 110, 2: 50, 3: 7 }, { 1: 100, 2: 20, 3: 9 });
  assert.equal(r.total, 40);
  assert.deepEqual(r.top, [[2, 30, 0.75], [1, 10, 0.25]]);
});

test('shiftSnapshots keeps the diff exact when players are swapped', () => {
  // Players 1 and 2; player 2 plays 3 battles on tank 10 and then goes inactive; player 3 replaces him.
  const base = { at: 0, sums: { 10: 100 + 50 } };
  const p1now = [{ tank_id: 10, statistics: { battles: 104 } }];
  const p2now = [{ tank_id: 10, statistics: { battles: 53 } }];
  const p3now = [{ tank_id: 10, statistics: { battles: 900 } }];
  const [b] = shiftSnapshots([base], { 2: p2now }, { 3: p3now });
  const cur = sumBattles({ 1: p1now, 3: p3now }).sums;
  assert.deepEqual(topDiff(cur, b.sums).top, [[10, 7, 1]]); // 4 by player 1 + 3 by player 2
});
