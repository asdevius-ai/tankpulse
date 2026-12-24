// The rules of both ratings and of quiet repeats (docs/js/ranking.js, Phases 07.4 and 07.6).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MINIMUM, REPEATS, REPEATS_ALL, SORTS, missing, pauseBefore, ranked, reader, rowKeys, sortsOf, standsApart } from '../docs/js/ranking.js';

const row = (id, wn8, battles = 100, more = {}) => ({ person: { public_id: id }, you: false,
  windows: { d30: { battles, wn8, winrate: 50, damage: 1000, ...more } } });
const list = (...args) => ranked(...args).map((r) => [r.person.public_id, r.place]);

test('equal values share a place and the next one is left out', () => {
  const rows = [row('c', 1500), row('a', 1500), row('d', 900), row('b', 2000)];
  assert.deepEqual(list(rows, 'd30', 'wn8'), [['b', 1], ['a', 2], ['c', 2], ['d', 4]]);
  assert.equal(rows[0].place, undefined, 'the answer itself is not changed');
  // Exact values decide, not the shown digits.
  assert.deepEqual(list([row('a', 1500.1), row('b', 1500.4)], 'd30', 'wn8'), [['b', 1], ['a', 2]]);
});

test('the other direction turns the table over and keeps every place', () => {
  const rows = [row('a', 1500), row('b', 2000), row('c', 1500), row('d', 900), row('few', 5000, 49)];
  assert.deepEqual(list(rows, 'd30', 'wn8', true), [['d', 4], ['c', 2], ['a', 2], ['b', 1], ['few', null]]);
});

test('no place below the minimum, without a value and without numbers, all of them at the end', () => {
  assert.deepEqual(MINIMUM, { d7: 20, d30: 50, b100: 50 });
  const never = { person: { public_id: 'never' }, windows: null };
  const rows = [never, row('none', null), row('few', 9000, 49), row('zero', 0), row('enough', 800, 50)];
  assert.deepEqual(list(rows, 'd30', 'wn8'), [['enough', 1], ['zero', 2], ['few', null], ['never', null], ['none', null]]);
  const week = (battles) => [{ person: { public_id: 'x' }, windows: { d7: { battles, wn8: 1 } } }];
  assert.equal(ranked(week(19), 'd7', 'wn8')[0].place, null);
  assert.equal(ranked(week(20), 'd7', 'wn8')[0].place, 1);
  assert.deepEqual(list([row('a', 1, 60), row('b', 1, 70)], 'd30', 'battles'), [['b', 1], ['a', 2]]);
});

test('the pauses grow and end at ten seconds', () => {
  const pauses = Array.from({ length: REPEATS }, (_, i) => pauseBefore(i));
  assert.equal(pauses[0], 1000);
  assert.ok(pauses.every((p, i) => !i || p >= pauses[i - 1]));
  assert.ok(pauses[5] > pauses[4]);
  assert.equal(pauses.at(-1), 10_000);
});

// A reader with timers and answers that the test releases by hand.
function setup(updating = () => true, repeats = undefined) {
  const s = { reads: [], shown: [], failed: [], timers: new Map(), id: 0 };
  s.reader = reader({
    read: () => new Promise((resolve, reject) => s.reads.push({ resolve, reject })),
    show: (value) => { s.shown.push(value); return updating(value); },
    fail: (error) => s.failed.push(error.message),
    repeats,
    later: (run, pause) => { s.timers.set(++s.id, { run, pause }); return s.id; },
    cancel: (id) => s.timers.delete(id),
  });
  s.settle = () => new Promise((resolve) => setImmediate(resolve));
  s.answer = async (value) => { s.reads.at(-1).resolve(value); await s.settle(); };
  s.tick = () => { const [[id, timer]] = s.timers; s.timers.delete(id); void timer.run(); return timer.pause; };
  return s;
}

test('it repeats while the numbers are being updated, at most REPEATS times', async () => {
  const s = setup();
  void s.reader.now();
  await s.answer(0);
  for (let i = 0; i < REPEATS; i++) {
    assert.equal(s.timers.size, 1);
    assert.equal(s.tick(), pauseBefore(i));
    await s.answer(i + 1);
  }
  assert.equal(s.timers.size, 0);
  assert.equal(s.reader.more, false);
  assert.equal(s.reads.length, REPEATS + 1);
  // Coming back reads once more and does not start the count again.
  void s.reader.now();
  await s.answer('later');
  assert.equal(s.timers.size, 0);
  assert.equal(s.shown.at(-1), 'later');
});

test('it stops as soon as the numbers are complete', async () => {
  const s = setup((value) => value !== 'done');
  void s.reader.now();
  await s.answer('part');
  s.tick();
  await s.answer('done');
  assert.equal(s.timers.size, 0);
});

test('never two reads at once: a wish during a read waits, and the older answer is dropped', async () => {
  const s = setup();
  void s.reader.now();
  void s.reader.now();
  void s.reader.now();
  assert.equal(s.reads.length, 1);
  await s.answer('old');
  assert.deepEqual(s.shown, []);
  assert.equal(s.reads.length, 2);
  await s.answer('new');
  assert.deepEqual(s.shown, ['new']);
  assert.equal(s.reads.length, 2);
  // A wish while a pause runs replaces the pause.
  assert.equal(s.timers.size, 1);
  void s.reader.now();
  assert.equal(s.timers.size, 0);
  assert.equal(s.reads.length, 3);
});

test('an error ends the repeats, the next wish starts them again', async () => {
  const s = setup();
  void s.reader.now();
  s.reads[0].reject(new Error('rate_limited'));
  await s.settle();
  assert.deepEqual(s.failed, ['rate_limited']);
  assert.equal(s.timers.size, 0);
  void s.reader.now();
  await s.answer('ok');
  assert.equal(s.timers.size, 1);
});

test('asleep it shows the running answer without another repeat, ended it shows nothing', async () => {
  const s = setup();
  void s.reader.now();
  s.reader.sleep();
  await s.answer(1);
  assert.deepEqual(s.shown, [1]);
  assert.equal(s.timers.size, 0);
  void s.reader.now();
  await s.answer(2);
  assert.equal(s.timers.size, 1);
  s.reader.sleep();
  assert.equal(s.timers.size, 0);
  void s.reader.now();
  s.reader.end();
  await s.answer(3);
  assert.deepEqual(s.shown, [1, 2]);
  void s.reader.now();
  assert.equal(s.reads.length, 3);
});

test('readers that follow each other share the repeats of one visit', async () => {
  const repeats = { used: 0, most: REPEATS_ALL };
  const first = setup(undefined, repeats);
  void first.reader.now();
  await first.answer(1);
  for (let i = 0; i < 6; i++) { first.tick(); await first.answer(1); }
  assert.equal(repeats.used, 7);
  first.reader.end();
  const second = setup(undefined, repeats);
  void second.reader.now();
  await second.answer(1);
  let ticks = 0;
  while (second.timers.size) { second.tick(); ticks++; await second.answer(1); }
  assert.equal(ticks, 3);
  assert.equal(repeats.used, 10);
  assert.equal(second.reader.more, false);
});

// ---------------------------------------------------------------- all players

test('the last hundred battles are not ordered by their number', () => {
  assert.deepEqual(sortsOf('b100'), ['wn8', 'winrate', 'damage']);
  for (const window of ['d7', 'd30']) assert.deepEqual(sortsOf(window), SORTS);
});

test('the own place stands apart only when it exists and is not among the rows', () => {
  const rows = [{ you: false }, { you: false }];
  assert.equal(standsApart({ rows, you: null }), false);
  assert.equal(standsApart({ rows, you: { place: null } }), false);
  assert.equal(standsApart({ rows, you: { place: 137 } }), true);
  assert.equal(standsApart({ rows: [...rows, { you: true }], you: { place: 3 } }), false);
});

test('the reason of a missing place', () => {
  const why = (you, sort = 'wn8') => missing({ minimum: 100, you: { place: null, battles: 150, wn8: 1500, ...you } }, sort);
  assert.equal(missing({ minimum: 100, you: null }, 'wn8'), null);
  assert.equal(why({ place: 1 }), null);
  assert.equal(why({ battles: null, wn8: null }), 'uncounted');
  assert.equal(why({ battles: 0, wn8: null }), 'few');
  assert.equal(why({ battles: 99 }), 'few');
  assert.equal(why({ battles: 100 }), 'days');
  assert.equal(why({ wn8: null }), 'wn8');
  assert.equal(why({ wn8: null }, 'damage'), 'days');
});

test('rows are known by their look and turn, never by an id', () => {
  const avatar = { kind: 'builtin', id: 3 };
  const a = { you: false, name: 'A', avatar };
  const keys = rowKeys([a, { ...a, avatar: { kind: 'initials' } }, a, { ...a, you: true }]);
  assert.equal(new Set(keys).size, 4);
  assert.deepEqual(rowKeys([{ ...a, you: true }, a]), [keys[3], keys[0]]);
});
