// HTTP API for the site (GET, CORS) + admin endpoints.

import { newStats, wgGet } from './wg.js';
import { authRoute, isAuthPath } from './auth/routes.js';
import { VISIBLE_PENDING, handleBattle } from './mod.js';

const SUM_COLS = ['battles', 'wins', 'losses', 'damage', 'spotted', 'frags', 'def', 'survived', 'xp'];

function corsHeaders(req, env) {
  const origin = req.headers.get('Origin');
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const h = { Vary: 'Origin' };
  if (origin && allowed.includes(origin)) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type';
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
}

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...extra },
  });
}

const int = (v, def, min, max) => {
  const n = Number.parseInt(v ?? '', 10);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
};

// ADR-006/008: once the user core is on, every game ever linked to a TankPulse user is Private
// on the legacy read routes, whoever asks. player_state keeps that mark after unlink (ADR-012),
// and its primary key makes the filter one index lookup. Owner views come with the profile routes.
const privateOwned = (env) => env.USER_CORE === 'enabled';
const PROTECTED = 'SELECT account_id FROM player_state';
async function ownedAccount(env, accountId) {
  if (!privateOwned(env)) return false;
  return Boolean(await env.DB.prepare('SELECT 1 FROM player_state WHERE account_id=?').bind(accountId).first());
}

// Poll summaries name every polled account (active[], "id: message" errors) and are served by
// /api/players and /api/status. With the user core on, protected accounts are dropped from them.
async function ownedIds(env) {
  if (!privateOwned(env)) return new Set();
  const { results } = await env.DB.prepare(`SELECT account_id AS id FROM player_state`).all();
  return new Set(results.map((r) => String(r.id)));
}

const mentions = (text, owned) => (String(text).match(/\d+/g) || []).some((n) => owned.has(n));

function hidePoll(summary, owned) {
  if (!owned.size || !summary || typeof summary !== 'object') return summary;
  const out = { ...summary };
  if (Array.isArray(out.active)) out.active = out.active.filter((a) => !owned.has(String(a && a.account_id)));
  if (out.stats && Array.isArray(out.stats.errors)) {
    out.stats = { ...out.stats, errors: out.stats.errors.filter((e) => !mentions(e, owned)) };
  }
  return out;
}

// Events without an account carry a poll summary as JSON; anything else naming a linked id goes.
function hideEvents(events, owned) {
  if (!owned.size) return events;
  return events.flatMap((e) => {
    if (e.account_id !== null || typeof e.detail !== 'string') return [e];
    let detail;
    try {
      detail = JSON.parse(e.detail);
    } catch {
      return mentions(e.detail, owned) ? [] : [e];
    }
    if (detail && typeof detail === 'object') return [{ ...e, detail: JSON.stringify(hidePoll(detail, owned)) }];
    return mentions(e.detail, owned) ? [] : [e];
  });
}

async function activePlayers(env, accountId) {
  const sql =
    'SELECT account_id, nickname, last_battle_time, last_record_at, baseline_at, rec_battles, rec_single, rec_records, pending_since,' +
    ` (SELECT COUNT(*) FROM records r WHERE r.account_id = pl.account_id AND ${VISIBLE_PENDING}) AS unverified` +
    ' FROM players pl WHERE active=1' +
    (privateOwned(env) ? ` AND account_id NOT IN (${PROTECTED})` : '') +
    (accountId ? ' AND account_id=?' : '') +
    ' ORDER BY nickname COLLATE NOCASE';
  const st = env.DB.prepare(sql);
  const { results } = await (accountId ? st.bind(accountId) : st).all();
  return results;
}

// --- aggregates -------------------------------------------------------------

// Last N battles: newest records first; the record that crosses N is taken proportionally.
const LAST_N_SQL = `
WITH r AS (
  SELECT id, tank_id, ts, ${SUM_COLS.join(',')}
  FROM records WHERE account_id = ?1 AND status = 'final'
  ORDER BY ts DESC, id DESC LIMIT ?2
), c AS (
  SELECT *, SUM(battles) OVER (ORDER BY ts DESC, id DESC ROWS UNBOUNDED PRECEDING) AS cum FROM r
), f AS (
  SELECT *, CASE WHEN cum <= ?2 THEN 1.0 ELSE (?2 - (cum - battles)) * 1.0 / battles END AS k
  FROM c WHERE cum - battles < ?2
)
SELECT tank_id,
  ${SUM_COLS.map((c) => `SUM(${c} * k) AS ${c}`).join(',\n  ')},
  SUM(CASE WHEN battles = 1 THEN 1 ELSE 0 END) AS single,
  MAX(CASE WHEN k < 1 THEN battles ELSE 0 END) AS boundary,
  MIN(ts) AS first_ts, MAX(ts) AS last_ts
FROM f GROUP BY tank_id`;

const PERIOD_SQL = `
SELECT tank_id,
  ${SUM_COLS.map((c) => `SUM(${c}) AS ${c}`).join(',\n  ')},
  SUM(CASE WHEN battles = 1 THEN 1 ELSE 0 END) AS single,
  0 AS boundary,
  MIN(ts) AS first_ts, MAX(ts) AS last_ts
FROM records WHERE account_id = ?1 AND status = 'final' AND ts >= ?2 AND ts < ?3
GROUP BY tank_id`;

async function aggregate(env, url) {
  const accountId = url.searchParams.get('account_id');
  const players = await activePlayers(env, accountId);
  if (!players.length) return { mode: null, players: [] };
  const period = url.searchParams.has('from');
  let stmts;
  let mode;
  if (period) {
    const from = int(url.searchParams.get('from'), 0, 0, 2 ** 31);
    const to = int(url.searchParams.get('to'), 2 ** 31, 0, 2 ** 31);
    mode = { type: 'period', from, to };
    stmts = players.map((p) => env.DB.prepare(PERIOD_SQL).bind(p.account_id, from, to));
  } else {
    const n = int(url.searchParams.get('n'), 100, 1, 100000);
    mode = { type: 'last', n };
    stmts = players.map((p) => env.DB.prepare(LAST_N_SQL).bind(p.account_id, n));
  }
  const res = await env.DB.batch(stmts); // one subrequest for all players
  return {
    mode,
    players: players.map((p, i) => {
      const tanks = res[i].results;
      let battles = 0;
      let single = 0;
      let boundary = 0;
      for (const t of tanks) {
        battles += t.battles;
        single += t.single;
        boundary = Math.max(boundary, t.boundary);
      }
      return { ...p, battles: Math.round(battles * 1000) / 1000, single, boundary, tanks };
    }),
  };
}

async function records(env, url) {
  const accountId = int(url.searchParams.get('account_id'), 0, 0, 2 ** 53);
  if (!accountId) return json({ error: 'account_id required' }, 400);
  if (await ownedAccount(env, accountId)) return json({ error: 'not found' }, 404, { 'Cache-Control': 'private, no-store' });
  const limit = int(url.searchParams.get('limit'), 100, 1, 5000);
  const beforeTs = int(url.searchParams.get('before_ts'), 2 ** 31, 0, 2 ** 31);
  const beforeId = int(url.searchParams.get('before_id'), 2 ** 53, 0, 2 ** 53);
  const since = int(url.searchParams.get('since'), 0, 0, 2 ** 31);
  const { results } = await env.DB.prepare(
    `SELECT r.id, r.tank_id, r.ts, ${SUM_COLS.map((c) => 'r.' + c).join(',')}, r.acct_seen_at, r.detected_at, r.source, r.arena_unique_id, r.status
     FROM records r LEFT JOIN players pl ON pl.account_id = r.account_id
     WHERE r.account_id = ?1 AND (r.status = 'final' OR ${VISIBLE_PENDING}) AND r.ts >= ?2 AND (r.ts < ?3 OR (r.ts = ?3 AND r.id < ?4))
     ORDER BY r.ts DESC, r.id DESC LIMIT ?5`,
  )
    .bind(accountId, since, beforeTs, beforeId, limit)
    .all();
  return { account_id: accountId, records: results, more: results.length === limit };
}

// Full results of one battle the client mod sent: the stored zlib bytes as they are
// (the browser inflates them), so this costs the Worker no CPU. A battle never changes.
async function battleDetail(env, url, cors) {
  const accountId = int(url.searchParams.get('account_id'), 0, 0, 2 ** 53);
  const arena = url.searchParams.get('arena') || '';
  if (!accountId || !/^\d{1,20}$/.test(arena)) return json({ error: 'account_id and arena required' }, 400, cors);
  const owned = await ownedAccount(env, accountId);
  const row = owned ? null : await env.DB.prepare('SELECT detail FROM mod_battles WHERE arena_unique_id=? AND account_id=?').bind(arena, accountId).first();
  if (!row || !row.detail) return json({ error: 'no details for this battle' }, 404, cors);
  // With the user core on, a later link must not be outlived by a year-long public copy.
  const cache = privateOwned(env) ? 'private, no-store' : 'public, max-age=31536000, immutable';
  return new Response(new Uint8Array(row.detail), {
    headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': cache, ...cors },
  });
}

function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}
function pct(a, p) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
}

async function status(env) {
  const owned = await ownedIds(env);
  const [meta, lat, ev] = await env.DB.batch([
    env.DB.prepare("SELECT value FROM meta WHERE key='last_poll'"),
    env.DB.prepare(
      'SELECT detected_at - ts AS total, acct_seen_at - ts AS acct, detected_at - acct_seen_at AS tanks FROM records WHERE battles=1 AND source=\'api\' AND ts > ? ORDER BY id DESC LIMIT 500',
    ).bind(Math.floor(Date.now() / 1000) - 7 * 86400),
    env.DB.prepare("SELECT ts, account_id, kind, detail FROM events WHERE kind != 'poll'" +
      (privateOwned(env) ? ` AND (account_id IS NULL OR account_id NOT IN (${PROTECTED}))` : '') +
      ' ORDER BY id DESC LIMIT 20'),
  ]);
  const rows = lat.results;
  const pick = (k) => rows.map((r) => r[k]).filter((v) => v != null);
  return {
    last_poll: meta.results[0] ? hidePoll(JSON.parse(meta.results[0].value), owned) : null,
    latency_s: {
      sample: rows.length,
      battle_to_record: { median: median(pick('total')), p90: pct(pick('total'), 0.9) },
      battle_to_account_info: { median: median(pick('acct')), p90: pct(pick('acct'), 0.9) },
      account_info_to_tanks_stats: { median: median(pick('tanks')), p90: pct(pick('tanks'), 0.9) },
    },
    events: hideEvents(ev.results, owned),
  };
}

// --- admin ------------------------------------------------------------------

function isAdmin(req, env) {
  const h = req.headers.get('Authorization') || '';
  return env.ADMIN_TOKEN && h === `Bearer ${env.ADMIN_TOKEN}`;
}

async function addPlayer(env, nickname) {
  const stats = newStats();
  const list = await wgGet(env, '/account/list/', { search: nickname, type: 'exact', limit: 1 }, stats);
  if (!list || !list.length) return json({ error: `nickname not found on EU: ${nickname}` }, 404);
  const { account_id, nickname: nick } = list[0];
  await env.DB.prepare(
    `INSERT INTO players (account_id, nickname, active, added_at) VALUES (?, ?, 1, ?)
     ON CONFLICT(account_id) DO UPDATE SET active=1, nickname=excluded.nickname`,
  )
    .bind(account_id, nick, Math.floor(Date.now() / 1000))
    .run();
  return json({ ok: true, account_id, nickname: nick, note: 'baseline will be taken on the next minute poll' });
}

// --- router -----------------------------------------------------------------

export async function handleRequest(req, env, ctx, { poll }) {
  const url = new URL(req.url);
  if (isAuthPath(url.pathname)) return authRoute(req, env, url);
  const cors = corsHeaders(req, env);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

  try {
    if (req.method === 'GET') {
      const cache = { 'Cache-Control': 'public, max-age=20', ...cors };
      if (path === '/' || path === '/api') return json({ name: 'wn8-tracker', endpoints: ['/api/players', '/api/aggregate', '/api/records', '/api/battle', '/api/status'] }, 200, cors);
      if (path === '/api/players') {
        const [players, meta, last, owned] = await Promise.all([
          activePlayers(env),
          env.DB.prepare("SELECT value FROM meta WHERE key='last_poll'").first(),
          env.DB.prepare("SELECT detected_at FROM records WHERE status = 'final'" +
            (privateOwned(env) ? ` AND account_id NOT IN (${PROTECTED})` : '') +
            ' ORDER BY id DESC LIMIT 1').first(),
          ownedIds(env),
        ]);
        const lp = meta ? hidePoll(JSON.parse(meta.value), owned) : null;
        return json(
          { players, last_check: lp ? lp.at : null, last_data: last ? last.detected_at : null, last_errors: lp ? lp.stats.errors : [] },
          200,
          cache,
        );
      }
      if (path === '/api/aggregate') return json(await aggregate(env, url), 200, cache);
      if (path === '/api/records') {
        const r = await records(env, url);
        return r instanceof Response ? r : json(r, 200, cache);
      }
      if (path === '/api/battle') return battleDetail(env, url, cors);
      if (path === '/api/status') return json(await status(env), 200, cache);
    }

    // Admin: add / deactivate players, run a poll manually.
    if (path.startsWith('/api/admin/')) {
      if (!isAdmin(req, env)) return json({ error: 'unauthorized' }, 401);
      if (path === '/api/admin/players' && req.method === 'POST') {
        const body = await req.json().catch(() => ({}));
        if (!body.nickname) return json({ error: 'nickname required' }, 400);
        return addPlayer(env, String(body.nickname).trim());
      }
      const m = path.match(/^\/api\/admin\/players\/(\d+)$/);
      if (m && req.method === 'DELETE') {
        await env.DB.prepare('UPDATE players SET active=0 WHERE account_id=?').bind(Number(m[1])).run();
        return json({ ok: true });
      }
      if (path === '/api/admin/poll' && req.method === 'POST') return json(await poll(env));
    }

    // Client mod (BattleSync): one battle per request, for a player the site tracks.
    if (path === '/battle' && req.method === 'POST') return handleBattle(req, env, json);

    return json({ error: 'not found' }, 404, cors);
  } catch (e) {
    console.error(e);
    // With the user core on, internal messages (SQL, WG errors) may name accounts: keep them out.
    return json({ error: privateOwned(env) ? 'internal error' : e.message }, 500, cors);
  }
}
