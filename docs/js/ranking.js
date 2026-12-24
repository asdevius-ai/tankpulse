// The rules of the ratings and of quiet repeats, without the page: also used by the unit tests.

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

// ---------------------------------------------------------------- all players
// Places and order come from the server, always from the highest value.

export const SORTS = ['wn8', 'winrate', 'damage', 'battles'];
// Almost everybody has exactly 100 battles in the last 100, so all of them would share the first place.
export const sortsOf = (window) => (window === 'b100' ? SORTS.filter((sort) => sort !== 'battles') : SORTS);

// Whether the viewer has a place but is not among the rows: below the first hundred, or left out of
// it by others with the same value.
export const standsApart = ({ rows, you }) => you?.place != null && !rows.some((row) => row.you);

// Why a member has no place. The server does not say: `uncounted`, `few` battles, `wn8` that cannot be
// computed, or else, as nothing remains, no battle for 30 `days`. null with a place and for the others.
export function missing({ you, minimum }, sort) {
  if (!you || you.place !== null) return null;
  if (you.battles === null) return 'uncounted';
  if (you.battles < minimum) return 'few';
  return sort === 'wn8' && you.wn8 === null ? 'wn8' : 'days';
}

// The answer names nobody by an id, and names may repeat: a row is known by what it shows of the person
// and by its turn among equal ones. Only for moving rows, never as a promise that it is the same person.
export function rowKeys(rows) {
  const seen = new Map();
  return rows.map(({ you, name, avatar }) => {
    const look = you ? 'you' : JSON.stringify([name, avatar.kind, avatar.id ?? null]);
    seen.set(look, (seen.get(look) ?? 0) + 1);
    return `${look} ${seen.get(look)}`;
  });
}

// -------------------------------------------------------------- quiet repeats

// The server counts a few people per request, so a page asks again while it says `updating`. That may
// also mean that the viewer's budget for others is used up, so the repeats end. 200 friends need 50.
export const REPEATS = 50;
// One reading of all players costs the viewer about nine rows per member, so there are fewer.
export const REPEATS_ALL = 10;
export const pauseBefore = (repeat) => Math.min(10_000, Math.round(1000 * 1.15 ** repeat));

// Reads now and, while show() returns true, again after growing pauses. There is never a second read
// beside a running one: it waits, and the answer that is older than the wish for a new one is dropped.
// `read` gets the data, `show` draws it, `fail` is told of an error and ends the repeats. Readers that
// follow each other on one page share `repeats`, so opening the same thing again gives no new ones.
export function reader({ read, show, fail, repeats = { used: 0, most: REPEATS }, later = setTimeout, cancel = clearTimeout }) {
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
      else if (show(answer) && awake && !ended && repeats.used < repeats.most) timer = later(now, pauseBefore(repeats.used++));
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
    get more() { return repeats.used < repeats.most; },
    sleep() { awake = false; cancel(timer); timer = null; },
    end() { ended = true; cancel(timer); timer = null; },
  };
}
