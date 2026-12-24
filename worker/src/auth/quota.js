// Protection of the shared Cloudflare Free quotas (ADR-021), next to the security limits of guard.js:
//  - a burst limit per client network that refuses a flood before it reaches D1,
//  - a daily budget of D1 rows read per user, and per network for visitors without a session,
//    with a reservation for requests that read a whole history, so that parallel ones count too.
// Neither replaces the exact D1 counters. Every refusal is the same 429 rate_limited.
import { AuthError, clientNetwork, hex, hmac, now, sha256hex } from './common.js';
import { LIMITS, audit, counter, isSpent, keep, markSpent, remembered } from './guard.js';

// --- bursts -------------------------------------------------------------------------------

// Keep in step with the RATE_LIMITER binding (staging/build.mjs).
export const BURST = 600;
const MINUTE = 60;

function countLocally(env, key, max) {
  const { windows } = remembered(env);
  const time = now();
  const w = windows.get(key);
  if (!w || time - w.start >= MINUTE) {
    keep(windows, key, { start: time, hits: 1 });
    return true;
  }
  return ++w.hits <= max;
}

// The binding counts per Cloudflare location, without D1 and without a subrequest. The local
// window works without it, so a missing or failing binding never turns the limit off.
export async function withinBurst(env, req) {
  const network = 'burst:' + clientNetwork(req);
  const key = env.AUTH_SECRET ? hex(await hmac(env.AUTH_SECRET, network)) : await sha256hex(network);
  if (!countLocally(env, key, BURST)) return false;
  if (!env.RATE_LIMITER) return true;
  try {
    return (await env.RATE_LIMITER.limit({ key })).success !== false;
  } catch (e) {
    // Once a minute is enough: this can happen on every request.
    if (countLocally(env, 'limiter failed', 1)) console.error('rate limiter failed', e && e.name);
    return true;
  }
}

// Reads of one signed-in user: a best-effort window of this isolate.
const READS_A_MINUTE = 120;
export function softLimit(env, userId) {
  if (!countLocally(env, 'reads:' + userId, READS_A_MINUTE)) throw new AuthError('rate_limited', 429);
}

// --- daily rows read ------------------------------------------------------------------------

// A counter write per read would cost more than most reads. Instead a request that read n rows
// adds STEP rows with probability n / STEP, or n when that is more: right on average, however the
// requests are spread over isolates, and a small profile costs almost no writes.
const STEP = 5000;
const isRead = (sql) => /^\s*(SELECT|WITH)\b/i.test(sql);

// An environment whose DB adds up the rows D1 reports as read.
export function metered(env) {
  const reads = { rows: 0, userId: null, open: null, writes: false };
  const source = env.DB;
  const note = (result) => {
    reads.rows += result?.meta?.rows_read ?? 0;
    return result;
  };
  const wrap = (sql, inner) => ({
    inner,
    bind: (...args) => wrap(sql, inner.bind(...args)),
    all: async () => note(await inner.all()),
    run: async () => note(await inner.run()),
    // D1 drops the row count from first().
    first: async (column) => {
      if (!isRead(sql)) return inner.first(column);
      const row = note(await inner.all()).results[0] ?? null;
      return row && column ? row[column] : row;
    },
  });
  const DB = {
    source,
    prepare: (sql) => wrap(sql, source.prepare(sql)),
    batch: async (list) => (await source.batch(list.map((s) => s.inner))).map(note),
  };
  return { ...env, DB, reads };
}

const reader = (env, req, name = 'reads') => (env.reads.userId
  ? counter(env, name + ':user', env.reads.userId) : counter(env, name + ':ip', clientNetwork(req)));

export async function readsLeft(env, req) {
  return !env.reads || !isSpent(env, await reader(env, req));
}

// Requests that read a whole history must not start together on a budget that covers only a few of
// them. One transaction before such a query looks at the budget in D1, takes the size of the
// histories from the counter of the poll and adds the expected rows to a counter of open reads;
// charge() takes them back. What a lost request leaves behind ends with its minute. A refusal
// reads a few rows and writes none.
const ROWS_PER_RECORD = 5;
const SMALL = 2500; // expected rows that need no place
// A place costs D1 writes even when the query then finds nothing, as with an empty period, and so does
// a reading that refreshes kept sums (env.reads.writes). Charging at least this many rows for it lets
// the budget of rows bound those writes too.
const LEAST = 1000;

// Sums of other people's games serve everybody but are read on the budget of one viewer. They get no
// place once half of it is used or taken, so that a rating never closes the viewer's own pages.
export const HALF = LIMITS['reads:user'][0] / 2;
// The same as a condition inside the statement that looks for games to compute, with the numbers of
// its two parameters and their values. It only saves reading a table twice; reserve() decides.
export const pastHalf = (bucket, start) => `EXISTS (SELECT 1 FROM auth_limits WHERE bucket = ?${bucket} AND window_start >= ?${start} AND hits >= ${HALF})`;
export async function dayOfReader(env, req) {
  if (!env.reads) return ['', 0];
  const { bucket, start } = await reader(env, req);
  return [bucket, start];
}

const spentNow = 'SELECT 1 FROM auth_limits WHERE bucket = ? AND window_start >= ? AND hits >= ?';
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// games: account ids whose records the query scans, at most `most` of each; rows: what it reads besides.
// own: with it, only these of the games get a place beyond HALF. Returns the games that have one.
export async function reserve(env, req, { games = [], own = null, most = 2 ** 31, rows = 0 }) {
  if (!env.reads) return games;
  // Open places count as used: many requests at once must not pass HALF together.
  const overHalf = own ? `COALESCE((SELECT hits FROM auth_limits WHERE bucket = ?7 AND window_start >= ?8), 0)
    + COALESCE((SELECT hits FROM auth_limits WHERE bucket = ?4 AND window_start >= ?5), 0) >= ${HALF}` : '0';
  const expected = `SELECT ?1 + ${ROWS_PER_RECORD} * COALESCE(SUM(min(rec_records, ?2)), 0) AS rows, ${overHalf} AS beyond
    FROM players WHERE account_id IN (SELECT value FROM json_each(${own ? `CASE WHEN ${overHalf} THEN ?6 ELSE ?3 END` : '?3'}))`;
  // Several tabs of one person may ask at the same moment: a place is free again in a blink.
  for (const pause of [150, 450, 0]) {
    const daily = await reader(env, req);
    const open = await reader(env, req, 'reads_open');
    const args = [rows, most, JSON.stringify(games), open.bucket, open.start, JSON.stringify(own), daily.bucket, daily.start];
    const [used, size, taken] = await env.DB.batch([
      env.DB.prepare(spentNow).bind(daily.bucket, daily.start, daily.max),
      env.DB.prepare(expected).bind(...args.slice(0, own ? 8 : 3)),
      env.DB.prepare(`INSERT INTO auth_limits(bucket, window_start, hits)
        SELECT ?4, ?5, e.rows FROM (${expected}) e
        WHERE e.rows >= ${SMALL} AND NOT EXISTS (SELECT 1 FROM auth_limits WHERE bucket = ?7 AND window_start >= ?8 AND hits >= ?10)
        ON CONFLICT(bucket) DO UPDATE SET
          hits = CASE WHEN window_start >= excluded.window_start THEN hits + excluded.hits ELSE excluded.hits END,
          window_start = max(window_start, excluded.window_start)
        WHERE window_start < excluded.window_start OR hits < ?9`).bind(...args, open.max, daily.max),
    ]);
    if (used.results.length) {
      markSpent(env, daily);
      break;
    }
    const { rows: expectedRows, beyond } = size.results[0];
    if (taken.meta.changes) env.reads.open = { ...open, rows: expectedRows };
    if (taken.meta.changes || expectedRows < SMALL) return beyond ? own : games;
    if (pause) await wait(pause);
  }
  throw new AuthError('rate_limited', 429);
}

async function release(env) {
  const { open } = env.reads;
  if (!open) return;
  // The table does not take a zero.
  await env.DB.source.prepare('UPDATE auth_limits SET hits = max(hits - ?, 1) WHERE bucket = ? AND window_start = ?')
    .bind(open.rows, open.bucket, open.start).run();
}

async function charge(env, req) {
  const rows = Math.max(env.reads.rows, env.reads.open || env.reads.writes ? LEAST : 0);
  // Charged first and released after it: the rows are never missing from both counters.
  for (const step of [() => (rows >= STEP || Math.random() * STEP < rows) && spend(env, req, rows), () => release(env)]) {
    try {
      await step();
    } catch (e) {
      console.error('read budget failed', e && e.name);
    }
  }
}

async function spend(env, req, rows) {
  const c = await reader(env, req);
  // Nothing is written once the budget is used up.
  const row = await env.DB.source.prepare(`INSERT INTO auth_limits(bucket, window_start, hits) VALUES (?1, ?2, ?3)
    ON CONFLICT(bucket) DO UPDATE SET
      hits = CASE WHEN window_start >= excluded.window_start THEN hits + excluded.hits ELSE excluded.hits END,
      window_start = max(window_start, excluded.window_start)
    WHERE window_start < excluded.window_start OR hits < ?4
    RETURNING hits`).bind(c.bucket, c.start, Math.max(rows, STEP), c.max).first();
  if (row && row.hits < c.max) return;
  markSpent(env, c);
  if (row) await audit(env, req, { actor: env.reads.userId, action: 'reads', outcome: 'denied', reason: 'daily_reads' });
}

// Runs a handler with a metered database and charges what it read after the response.
export async function withReadBudget(env, req, ctx, handler) {
  if (!env.DB || !env.AUTH_SECRET || env.AUTH_SECRET.length < 32) return handler(env);
  const own = metered(env);
  const response = await handler(own);
  const work = charge(own, req);
  if (ctx?.waitUntil) ctx.waitUntil(work); else await work;
  return response;
}
