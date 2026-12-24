// Readings of progress (Phase 09) that run at the same time as each other, as the poll, POST /battle
// and a change of the owner. Usage: node tests/progress-races.mjs <path-to-miniflare>, about a minute.
// Battles come from the real poll and POST /battle, games move through the real routes; only the WG API
// is a local double. The expected answer is worked out here from `records`, not by the Worker's SQL.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { poll } from '../worker/src/poll.js';
import { userStore } from '../worker/src/users.js';
import { issueSession } from '../worker/src/sessions.js';
import { progress } from '../docs/js/progress.js';

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const origin = 'https://app.test';
const DAY = 86400;
const print = console.log;
console.log = () => {}; // the poll reports every run
const live = () => Math.floor(Date.now() / 1000);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const after = (ms, work) => wait(ms).then(work);

// Monday 00:00 UTC of the week, by the calendar.
const monday = (ts) => Math.floor(ts / DAY) * DAY - ((new Date(ts * 1000).getUTCDay() + 6) % 7) * DAY;

try {
  const DB = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  await DB.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all().map(({ sql }) => DB.prepare(sql)));
  schema.close();
  const env = { DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40) };

  // --- an environment for the readings: random delays around batches, and a count of the refreshes
  // under way. A new one has its own per-minute limits.
  const flight = { now: 0, most: 0, runs: 0 };
  function racing(hook = {}) {
    const statement = (sql, inner) => ({ sql, inner, bind: (...a) => statement(sql, inner.bind(...a)),
      all: () => inner.all(), run: () => inner.run(), first: (c) => inner.first(c) });
    return { ...env, DB: {
      prepare: (sql) => statement(sql, DB.prepare(sql)),
      batch: async (list) => {
        const refresh = list.some((s) => /INSERT INTO progress_weeks|DELETE FROM progress_weeks/.test(s.sql));
        await wait(Math.random() * 5);
        let first = false;
        if (refresh) { first = !hook.used; hook.used = true; flight.runs++; flight.most = Math.max(flight.most, ++flight.now); }
        if (first) await hook.before?.();
        try {
          const result = await DB.batch(list.map((s) => s.inner));
          if (first) await hook.after?.();
          await wait(Math.random() * 5);
          return result;
        } finally {
          if (refresh) flight.now--;
        }
      },
    } };
  }

  // --- the world: WG accounts, people, battles ----------------------------------------------
  const wg = {};
  globalThis.fetch = async (input) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    assert.equal(url.origin, 'https://wg.test');
    const data = {};
    for (const id of url.searchParams.get('account_id').split(',')) {
      const a = wg[id];
      data[id] = url.pathname.endsWith('/account/info/')
        ? { nickname: 'P' + id, last_battle_time: a.clock, updated_at: a.clock,
          statistics: { random: { battles: Object.values(a.tanks).reduce((n, t) => n + t.battles, 0) } } }
        : Object.entries(a.tanks).map(([tank, random]) => ({ tank_id: +tank, random: { ...random } }));
    }
    return Response.json({ status: 'ok', data });
  };
  const polls = async (id, with_ = env, now = live()) => {
    const s = await poll({ ...with_, WG_APP_ID: 'wgid', WG_BASE: 'https://wg.test/wot', POLL_ACCOUNTS: String(id) }, now);
    assert.deepEqual(s.stats.errors, []);
    return s;
  };
  const stat = () => ({ battles: 0, wins: 0, losses: 0, damage_dealt: 0, spotted: 0, frags: 0, dropped_capture_points: 0, survived_battles: 0, xp: 0 });
  // Battles since the last poll: several of one tank become one record.
  function play(id, damages, tank = 1) {
    const a = wg[id];
    const t = (a.tanks[tank] ??= stat());
    for (const damage of damages) {
      t.battles++;
      t.wins++;
      t.damage_dealt += damage;
      t.xp += 500;
    }
    a.clock++;
  }
  let ip = 0;
  async function call(who, method, path, body, with_ = env) {
    const headers = { Cookie: who.cookie, 'CF-Connecting-IP': `203.0.${(ip >> 8) % 100}.${1 + (ip++ % 250)}` };
    if (body) Object.assign(headers, { Origin: origin, 'X-CSRF-Token': who.csrf, 'Content-Type': 'application/json' });
    const res = await worker.fetch(new Request(origin + path, { method, headers, body: body && JSON.stringify(body) }), with_, {});
    return { status: res.status, json: await res.json() };
  }
  const read = (who, id, with_) => call(who, 'GET', `/api/me/achievements?game=${id}`, undefined, with_);
  let people = 0;
  async function person() {
    const reg = userStore(env).registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: 'person' + ++people });
    await DB.batch(reg.statements);
    const who = { userId: reg.userId, cookie: (await issueSession(env, reg.userId)).split(';')[0] };
    who.csrf = (await call(who, 'GET', '/api/auth/session')).json.csrf;
    return who;
  }
  const link = (who, id) => DB.batch(userStore(env).linkGame(who.userId, { provider: 'wg', region: 'eu', accountId: id, nickname: 'P' + id }));
  const unlink = async (who, id) => assert.equal((await call(who, 'POST', '/api/auth/games/unlink', { region: 'eu', account_id: id })).status, 200);
  const COUNTERS = 'UPDATE players SET rec_battles = rec_battles + ?2, rec_records = rec_records + ?2, rec_single = rec_single + ?2 WHERE account_id = ?1';
  // `count` single battles written as the poll writes them, one every `step` seconds back from `end`.
  const history = (id, count, end, step, { detected = live(), damage = 100 } = {}) => DB.batch([
    DB.prepare(`WITH RECURSIVE n(k) AS (SELECT 0 UNION ALL SELECT k + 1 FROM n WHERE k < ?2 - 1)
      INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source,status)
      SELECT ?1, 1 + 16 * (k % 3), ?3 - k * ?4, 1, k % 2, 1 - k % 2, ?6 + k % 900, k % 4, k % 3, k % 50, k % 2, 300 + k % 600, ?5, 'api', 'final' FROM n`)
      .bind(id, count, end, step, detected, damage),
    DB.prepare(COUNTERS).bind(id, count),
  ]);
  let nextId = 5000;
  function account() {
    const id = ++nextId;
    // The battles come after the link, so that those of the mod belong to the owner.
    wg[id] = { clock: live() + 1, tanks: { 1: { ...stat(), battles: 10 } } };
    return id;
  }
  // A person with a linked game, its baseline and `old` battles of the last months.
  async function player({ old = 400, legacy = 0, token = false } = {}) {
    const id = account();
    if (legacy) {
      await DB.prepare("INSERT INTO players(account_id,nickname,added_at) VALUES (?,'L',1)").bind(id).run();
      await history(id, legacy, live() - 20 * DAY, DAY, { detected: 1 });
    }
    const who = await person();
    await link(who, id);
    await polls(id, env, live() - 100);
    if (old) await history(id, old, live() - 200, DAY / 4);
    if (token) who.token = (await call(who, 'POST', '/api/auth/games/tokens/create', { region: 'eu', account_id: id })).json.token;
    return { id, who };
  }
  let arena = 0;
  async function sendBattle({ id, who }, damage, ts = wg[id].clock, with_ = env) {
    const res = await worker.fetch(new Request(origin + '/battle', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + who.token },
      body: JSON.stringify({ schema: 1, mod: '0.4.0', key: { arena_unique_id: String(++arena), account_id: id },
        summary: { tank_id: 1, ts, bonus_type: 1, wins: 1, losses: 0, damage, spotted: 0, frags: 0, def: 0, survived: 0, xp: 500 } }) }), with_, {});
    const json = await res.json();
    assert.deepEqual([res.status, json.recorded], [200, true], JSON.stringify(json));
  }

  // --- the oracle -----------------------------------------------------------------------------
  const SUMS = ['battles', 'wins', 'damage', 'spotted', 'frags', 'def', 'survived', 'xp'];
  const BEST = ['damage', 'frags', 'spotted', 'xp'];
  async function expected(who, id) {
    const [{ results: all }, { results: epochs }, { results: state }] = await DB.batch([
      DB.prepare("SELECT * FROM records WHERE account_id = ? AND status = 'final'").bind(id),
      DB.prepare('SELECT id FROM game_ownership_epochs WHERE user_id = ? AND account_id = ?').bind(who.userId, id),
      DB.prepare('SELECT protected_at FROM player_state WHERE account_id = ?').bind(id),
    ]);
    const own = new Set(epochs.map((e) => e.id));
    const seen = all.filter((r) => own.has(r.epoch_id) || (r.epoch_id === null && r.detected_at < state[0].protected_at
      && ((r.source === 'api' && r.arena_unique_id === null) || r.source === 'mod')));
    const weeks = new Map();
    for (const r of seen) {
      const week = monday(r.ts);
      if (!weeks.has(week)) weeks.set(week, { week, ...Object.fromEntries(SUMS.map((k) => [k, 0])), best: {} });
      const w = weeks.get(week);
      for (const k of SUMS) w[k] += r[k];
      if (r.battles !== 1 || !own.has(r.epoch_id)) continue;
      for (const k of BEST) {
        const b = w.best[k];
        if (!b || r[k] > b.value || (r[k] === b.value && r.tank_id > b.tank_id)) w.best[k] = { value: r[k], tank_id: r.tank_id, week };
      }
    }
    const rows = [...weeks.values()].sort((a, b) => a.week - b.week);
    const records = Object.fromEntries(BEST.map((k) => [k, rows.reduce((top, w) => ((w.best[k]?.value ?? 0) > (top?.value ?? 0) ? w.best[k] : top), null)]));
    return { rows, answer: { game: id, stale: false, ...progress(rows), records }, battles: rows.reduce((n, w) => n + w.battles, 0) };
  }
  const battlesOf = (json) => {
    const n = json.weeks.reduce((sum, w) => sum + w.battles, 0);
    assert.equal(json.badges[0].value, n);
    return n;
  };
  // What is stored for a game equals a full computation: no week twice, none lost.
  async function stored(who, id) {
    const { rows } = await expected(who, id);
    const { results } = await DB.prepare(`SELECT w.week, ${SUMS.map((k) => 'w.' + k).join(', ')} FROM progress_weeks w
      JOIN game_progress h ON h.game_id = w.game_id WHERE h.account_id = ? ORDER BY w.week`).bind(id).all();
    assert.deepEqual(results, rows.map(({ best, ...w }) => w));
  }
  const settled = async (p, label) => {
    const answer = await read(p.who, p.id);
    assert.equal(answer.status, 200);
    assert.deepEqual(answer.json, (await expected(p.who, p.id)).answer, label);
    await stored(p.who, p.id);
  };
  const started = Date.now();
  const took = () => `${((Date.now() - started) / 1000).toFixed(0)} s`;
  const fine = async () => {
    await DB.prepare('DELETE FROM auth_limits').run();
    flight.most = 0;
    flight.runs = 0;
  };

  // --- (a) ten readings of the same stale game ----------------------------------------------
  {
    const causes = {
      'first computation': async (p) => DB.prepare('DELETE FROM game_progress WHERE account_id = ?').bind(p.id).run(),
      'a new battle': async (p) => { play(p.id, [700]); await polls(p.id); },
      'expired': async (p) => DB.prepare('UPDATE game_progress SET full_at = full_at - ?1 WHERE account_id = ?2').bind(31 * DAY, p.id).run(),
      'a change in an old week': async (p) => history(p.id, 1, live() - 60 * DAY, 1),
    };
    const p = await player();
    await settled(p, 'start');
    let rounds = 0;
    let overlapped = 0;
    for (let i = 0; i < 4; i++) {
      for (const [name, cause] of Object.entries(causes)) {
        await cause(p);
        await fine();
        const want = (await expected(p.who, p.id)).answer;
        const with_ = racing();
        const answers = await Promise.all(Array.from({ length: 10 }, (_, k) => after(k % 5, () => read(p.who, p.id, with_))));
        for (const a of answers) {
          assert.equal(a.status, 200, `${name}: ${JSON.stringify(a.json)}`);
          assert.deepEqual(a.json, want, name);
        }
        await stored(p.who, p.id);
        rounds++;
        if (flight.most >= 2) overlapped++;
      }
    }
    assert.ok(overlapped >= rounds / 2, `refreshes overlapped in ${overlapped} of ${rounds} rounds only`);
    print(`(a) passed: ${rounds} rounds of 10 readings, refreshes overlapped in ${overlapped}, ${took()}`);
  }

  // --- (b) readings while polls add battles ----------------------------------------------------
  {
    const count = async (id) => DB.prepare('SELECT COALESCE(SUM(battles), 0) n FROM records WHERE account_id = ?').bind(id).first('n');
    let p;
    let readings = 0;
    let current = 0;
    let stale = 0;
    let overlapped = 0;
    for (let round = 0; round < 12; round++) {
      if (round % 8 === 0) { p = await player(); await settled(p, 'start'); }
      await fine();
      const with_ = racing();
      const writes = (async () => {
        for (let k = 0; k < 4; k++) {
          await wait(Math.random() * 12);
          if (round % 3 === 2 && k === 2) await history(p.id, 1, live() - 60 * DAY, 1);
          else {
            play(p.id, k % 2 ? [300 + round, 400, 500] : [1000 + round * 10 + k], 1 + 16 * (k % 2));
            await polls(p.id);
          }
        }
      })();
      const readers = Array.from({ length: 14 }, (_, k) => after(k * 4 + Math.random() * 4, async () => {
        const least = await count(p.id);
        const a = await read(p.who, p.id, with_);
        const most = await count(p.id);
        assert.equal(a.status, 200, JSON.stringify(a.json));
        const n = battlesOf(a.json);
        assert.ok(n <= most, `${n} battles shown, ${most} exist`);
        if (a.json.stale) stale++;
        else { current++; assert.ok(n >= least, `called current with ${n} battles of ${least}`); }
        readings++;
      }));
      await Promise.all([writes, ...readers]);
      if (flight.most >= 2) overlapped++;
      await settled(p, `after round ${round}`);
    }
    print(`(b) passed: ${readings} readings during polls (${current} current, ${stale} stale), refreshes overlapped in ${overlapped} of 12 rounds, ${took()}`);
  }

  // --- (c) unlink and link by another person during readings ------------------------------------
  {
    const MINE = 90_000; // the former owner's own best battle
    let answers = 0;
    let toNext = 0; // answers with numbers that the new owner got
    let gone = 0;
    let during = 0; // changes made between the read and the write of a refresh, or right after it
    const statuses = {};
    for (let round = 0; round < 12; round++) {
      const back = round % 2 === 1; // A, B and A again
      const p = await player({ old: 300, legacy: 30 });
      play(p.id, [MINE]);
      await polls(p.id);
      const next = await person();
      if (round % 4 < 2) await settled(p, 'start');
      else await DB.prepare('DELETE FROM game_progress WHERE account_id = ?').bind(p.id).run();
      play(p.id, [800]);
      await polls(p.id);
      const legacy = (await expected(next, p.id)).battles;
      const all = (await expected(p.who, p.id)).battles;
      assert.equal(all, 332); // 30 from before the link, 300 and 2 of the owner
      await fine();
      // When the game leaves: before the first refresh writes, after it has written, or at some moment.
      const when = ['before', 'after', 'any time'][round % 3];
      const move = async () => {
        await unlink(p.who, p.id);
        await link(next, p.id);
        if (!back) return;
        await unlink(next, p.id);
        await link(p.who, p.id);
      };
      let moved;
      const hook = when === 'any time' ? {} : { [when]: () => (moved = move()) };
      const with_ = racing(hook);
      const reading = (who, delay, check) => after(delay, async () => {
        const a = await read(who, p.id, with_);
        statuses[a.status] = (statuses[a.status] ?? 0) + 1;
        assert.ok(a.status === 200 || a.status === 404, `${a.status} ${JSON.stringify(a.json)}`);
        if (a.status === 404) return void gone++;
        answers++;
        if (check === theirs) toNext++;
        check(a.json);
      });
      const theirs = (json) => {
        assert.ok((json.records.damage?.value ?? 0) < MINE, 'the new owner sees the former best battle');
        assert.ok(battlesOf(json) <= legacy, `the new owner sees ${battlesOf(json)} battles of ${legacy}`);
      };
      const mine = (json) => assert.ok(battlesOf(json) <= all);
      const moves = when === 'any time' ? after((round % 4) * 15, () => (moved = move())) : Promise.resolve();
      await Promise.all([moves,
        ...Array.from({ length: 6 }, (_, k) => reading(p.who, k * 7, mine)),
        ...Array.from({ length: 6 }, (_, k) => reading(next, 5 + k * 7, theirs))]);
      assert.ok(moved, 'no reading refreshed');
      await moved;
      // With A back again the new owner has nothing to read.
      if (!back) await Promise.all(Array.from({ length: 4 }, () => reading(next, 0, theirs)));
      if (when !== 'any time') during++;
      const [owner, former] = back ? [p.who, next] : [next, p.who];
      const orphans = await DB.prepare(`SELECT
          (SELECT COUNT(*) FROM game_progress h WHERE NOT EXISTS (SELECT 1 FROM game_accounts g WHERE g.id = h.game_id AND g.account_id = h.account_id)) AS rows,
          (SELECT COUNT(*) FROM progress_weeks w WHERE NOT EXISTS (SELECT 1 FROM game_accounts g WHERE g.id = w.game_id)) AS weeks`).first();
      assert.deepEqual(orphans, { rows: 0, weeks: 0 });
      assert.equal((await read(former, p.id)).status, 404);
      await settled({ id: p.id, who: owner }, `round ${round}`);
      if (!back) theirs((await read(owner, p.id)).json);
      else assert.equal((await read(owner, p.id)).json.records.damage.value, MINE);
    }
    assert.equal(during, 8);
    assert.ok(toNext > 0, 'the new owner never got numbers');
    assert.deepEqual((await DB.prepare('PRAGMA foreign_key_check').all()).results, []);
    print(`(c) passed: 12 changes of the owner, ${answers} answers with numbers, ${gone} not found, ${toNext} with numbers for the new owner, statuses ${JSON.stringify(statuses)}, made at a refresh in ${during}, ${took()}`);
  }

  // --- (d) readings while POST /battle replaces battles ------------------------------------------
  {
    let readings = 0;
    let stale = 0;
    let overlapped = 0;
    for (let round = 0; round < 9; round++) {
      const p = await player({ old: 300, token: true });
      const sent = [];
      for (let k = 0; k < 3; k++) {
        const damage = 2000 + 100 * k;
        play(p.id, [damage]);
        await polls(p.id);
        sent.push([damage, wg[p.id].clock]);
      }
      play(p.id, [1100, 1200, 1300]);
      await polls(p.id);
      sent.push([1200, wg[p.id].clock]);
      if (round % 2) await settled(p, 'before');
      const total = (await expected(p.who, p.id)).battles;
      assert.equal(total, 306);
      await fine();
      const with_ = racing();
      await Promise.all([
        ...sent.map(([damage, ts], k) => after(k * (1 + (round % 5) * 3), () => sendBattle(p, damage, ts))),
        ...Array.from({ length: 10 }, (_, k) => after(k * 4, async () => {
          const a = await read(p.who, p.id, with_);
          assert.equal(a.status, 200, JSON.stringify(a.json));
          // A match moves a battle from one record to another and never changes how many there are.
          assert.equal(battlesOf(a.json), total);
          if (a.json.stale) stale++;
          readings++;
        })),
      ]);
      assert.equal(await DB.prepare("SELECT COUNT(*) n FROM records WHERE account_id = ? AND source = 'mod' AND status = 'final'").bind(p.id).first('n'), 4);
      if (flight.most >= 2) overlapped++;
      await settled(p, `round ${round}`);
    }
    print(`(d) passed: ${readings} readings during matching (${stale} stale), refreshes overlapped in ${overlapped} of 9 rounds, ${took()}`);
  }

  // --- (e) matches that leave the counters of the poll equal ------------------------------------
  // A match of a single record changes no rec_* counter. It moves the battle to the time the mod
  // reported, here over the start of a week. Only mod_last_seen (whole seconds) or nothing tells.
  // In the same second, or made by a later matchPending(), the week and the best battle may stay
  // behind until the next battle or 30 days (accepted, PHASE09_PLAN section 5). The rest is exact.
  {
    const clock = Date.now;
    const week = monday(live());
    const at = (ts) => { Date.now = () => ts * 1000; };
    async function world() {
      at(week - 7200);
      const id = account();
      wg[id].clock = week - 7200;
      const who = await person();
      await link(who, id);
      await polls(id, env, week - 3600);
      who.token = (await call(who, 'POST', '/api/auth/games/tokens/create', { region: 'eu', account_id: id })).json.token;
      at(week + 600);
      who.cookie = (await issueSession(env, who.userId)).split(';')[0];
      return { id, who };
    }
    const check = async (p, label, exact) => {
      const res = await read(p.who, p.id);
      assert.equal(res.status, 200, `${label}: ${JSON.stringify(res.json)}`);
      const want = (await expected(p.who, p.id)).answer;
      const rest = ({ xp, level, badges }) => ({ xp, level, badges: badges.map(({ code, value, tier }) => ({ code, value, tier })) });
      assert.deepEqual(exact ? res.json : rest(res.json), exact ? want : rest(want), label);
    };
    try {
      for (const [label, later] of [['control, second match a second later', 1], ['second match in the same second as the first', 0]]) {
        const p = await world();
        for (const [i, damage] of [1000, 2000].entries()) {
          wg[p.id].clock = week + 30 + i;
          play(p.id, [damage]);
          await polls(p.id);
        }
        await sendBattle(p, 1000, week - 60);
        await read(p.who, p.id);
        at(week + 600 + later);
        await sendBattle(p, 2000, week - 59);
        await check(p, label, later > 0);
      }
      {
        // Five waiting battles and one API record of five: the poll matches four, matchPending() the fifth.
        const p = await world();
        for (let i = 0; i < 5; i++) await sendBattle(p, 1500, week - 60 + i);
        wg[p.id].clock = week + 30;
        play(p.id, [1500, 1500, 1500, 1500, 1500]);
        let batches = 0;
        await polls(p.id, { ...env, DB: { prepare: (sql) => DB.prepare(sql), batch: async (list) => {
          // The second large batch of this poll is matchPending().
          if (list.length > 20 && ++batches === 2) await read(p.who, p.id);
          return DB.batch(list);
        } } });
        assert.equal(batches, 2);
        await check(p, 'a reading between the match of the poll and matchPending()', false);
      }
    } finally {
      Date.now = clock;
    }
    print(`(e) passed: matches that leave the counters equal, ${took()}`);
  }
} finally {
  await mf.dispose();
}
