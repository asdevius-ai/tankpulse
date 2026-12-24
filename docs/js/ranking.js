// The rules of the friends rating and of quiet repeats, without the page: also used by the unit tests.

export const WINDOWS = [['d7', '7 днів'], ['d30', '30 днів'], ['b100', '100 боїв']];
// Battles a person needs for a place among friends.
export const MINIMUM = { d7: 20, d30: 50, b100: 50 };

const byId = (a, b) => (a.person.public_id < b.person.public_id ? -1 : a.person.public_id > b.person.public_id ? 1 : 0);

// Adds `place` to the rows of the API and puts them in the order of the table. Places follow the exact
// values from the highest; equal values share a place and the next one is left out (1, 2, 2, 4).
// People without a place (too few battles, no value, never counted) come last in either direction.
export function ranked(rows, window, sort, ascending = false) {
  const minimum = MINIMUM[window];
  const value = (row) => row.windows?.[window][sort] ?? null;
  const falling = (a, b) => (value(b) ?? -1) - (value(a) ?? -1) || byId(a, b);
  const has = (row) => value(row) !== null && row.windows[window].battles >= minimum;
  const placed = rows.filter(has).sort(falling).map((row) => ({ ...row }));
  placed.forEach((row, i) => { row.place = i && value(row) === value(placed[i - 1]) ? placed[i - 1].place : i + 1; });
  if (ascending) placed.reverse();
  return [...placed, ...rows.filter((row) => !has(row)).sort(falling).map((row) => ({ ...row, place: null }))];
}

// The server counts a few people per request, so a page asks again while it says `updating`. That may
// also mean that the viewer's budget for others is used up, so the repeats end. 200 friends need 50.
export const REPEATS = 50;
export const pauseBefore = (repeat) => Math.min(10_000, Math.round(1000 * 1.15 ** repeat));

// Reads now and, while show() returns true, again after growing pauses. There is never a second read
// beside a running one: it waits, and the answer that is older than the wish for a new one is dropped.
// `read` gets the data, `show` draws it, `fail` is told of an error and ends the repeats.
export function reader({ read, show, fail, later = setTimeout, cancel = clearTimeout }) {
  let repeats = 0;
  let timer = null;
  let running = null;
  let again = false;
  let awake = true;
  let ended = false;

  async function run() {
    do {
      again = false;
      let answer = null;
      let error = null;
      try {
        answer = await read();
      } catch (e) {
        error = e;
      }
      if (ended) return;
      if (again) continue;
      if (error) fail(error);
      else if (show(answer) && awake && !ended && repeats < REPEATS) timer = later(now, pauseBefore(repeats++));
    } while (again);
  }
  function now() {
    if (ended) return Promise.resolve();
    awake = true;
    cancel(timer);
    timer = null;
    again = Boolean(running);
    running ??= run().finally(() => { running = null; });
    return running;
  }
  return {
    now,
    // Whether show() may promise that the numbers still change.
    get more() { return repeats < REPEATS; },
    sleep() { awake = false; cancel(timer); timer = null; },
    end() { ended = true; cancel(timer); timer = null; },
  };
}
