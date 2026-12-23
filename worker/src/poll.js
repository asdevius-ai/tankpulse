// Minute cron: detect new random battles and record per-tank differences.

import { STAT_KEYS, TANK_FIELDS, apiTankToRow, decide, diffTanks } from './diff.js';
import { newStats, spend, wgGet } from './wg.js';
import { matchPending, matchStatements } from './mod.js';
import { refreshMembers } from './members.js';

// One statement for any number of rows: rows go in as a single JSON parameter and
// SQLite unpacks them with json_each on the D1 side (keeps Worker CPU low, e.g. for
// the ~500-row baseline snapshot).
const SNAPSHOT_UPSERT_SQL =
  `INSERT INTO tank_snapshots (account_id, tank_id, ${STAT_KEYS.join(',')}) ` +
  `SELECT ?1, json_extract(value, '$[0]'), ${STAT_KEYS.map((_, i) => `json_extract(value, '$[${i + 1}]')`).join(', ')} ` +
  `FROM json_each(?2) WHERE true ` +
  `ON CONFLICT(account_id, tank_id) DO UPDATE SET ${STAT_KEYS.map((k) => `${k}=excluded.${k}`).join(',')}`;

function snapshotUpserts(db, accountId, rows) {
  if (!rows.length) return [];
  const packed = JSON.stringify(rows.map((r) => [r.tank_id, ...STAT_KEYS.map((k) => r[k])]));
  return [db.prepare(SNAPSHOT_UPSERT_SQL).bind(accountId, packed)];
}

const REC_COLS = ['account_id', 'tank_id', 'ts', ...STAT_KEYS, 'acct_seen_at', 'detected_at', 'source', 'status'];

function recordInsert(db, r) {
  return db
    .prepare(`INSERT INTO records (${REC_COLS.join(',')}) VALUES (${REC_COLS.map(() => '?').join(',')})`)
    .bind(...REC_COLS.map((c) => r[c]));
}

function event(db, ts, accountId, kind, detail) {
  return db
    .prepare('INSERT INTO events (ts, account_id, kind, detail) VALUES (?,?,?,?)')
    .bind(ts, accountId, kind, typeof detail === 'string' ? detail : JSON.stringify(detail));
}

// With the user core on, every write batch of a player starts with this guard: if the player
// was paused, stopped or re-baselined, or another poll already moved its counter since this
// poll read it, the CHECK in write_guards fails and the batch is rolled back.
function stateGuard(env, p) {
  if (env.USER_CORE !== 'enabled') return [];
  return [env.DB.prepare(`INSERT INTO write_guards(ok) SELECT 0 WHERE NOT EXISTS (
    SELECT 1 FROM players WHERE account_id=?1 AND active=1 AND random_battles IS ?2
      AND account_id NOT IN (SELECT account_id FROM player_state WHERE paused_at IS NOT NULL))`)
    .bind(p.account_id, p.random_battles)];
}

export const isGuardAbort = (e) => /CHECK constraint failed/.test(String(e && e.message)) && /write_guards|ok = 1/.test(String(e && e.message));

async function processPlayer(env, p, acc, current, now, stats) {
  const db = env.DB;
  const data = await wgGet(env, '/tanks/stats/', { account_id: p.account_id, extra: 'random', fields: TANK_FIELDS }, stats);
  const apiTanks = (data && data[p.account_id]) || [];

  // Baseline: first time we see the player, snapshot everything, record nothing.
  if (p.random_battles == null) {
    const rows = apiTanks.map(apiTankToRow).filter(Boolean);
    const stmts = [
      ...stateGuard(env, p),
      db.prepare('DELETE FROM tank_snapshots WHERE account_id=?').bind(p.account_id),
      ...snapshotUpserts(db, p.account_id, rows),
      db
        .prepare('UPDATE players SET random_battles=?, last_battle_time=?, baseline_at=?, pending_since=NULL WHERE account_id=?')
        .bind(current, acc.last_battle_time ?? null, now, p.account_id),
    ];
    spend(stats);
    await db.batch(stmts);
    return { baseline: true, tanks: rows.length };
  }

  spend(stats);
  const { results: snap } = await db
    .prepare(`SELECT tank_id, ${STAT_KEYS.join(',')} FROM tank_snapshots WHERE account_id=?`)
    .bind(p.account_id)
    .all();

  const { diffs, changed, battles: found } = diffTanks(snap, apiTanks);
  const d = decide({ stored: p.random_battles, current, found, pendingSince: p.pending_since, now });

  const stmts = [];
  const ts = acc.last_battle_time || now;
  const acctSeen = p.pending_since ?? now;
  let single = 0;
  for (const x of diffs) {
    if (x.battles === 1) single++;
    stmts.push(
      recordInsert(db, { ...x, account_id: p.account_id, ts, acct_seen_at: acctSeen, detected_at: now, source: 'api', status: 'final' }),
    );
  }
  if (changed.length) stmts.push(...snapshotUpserts(db, p.account_id, changed));
  if (d.timedOut) stmts.push(event(db, now, p.account_id, 'unexplained_battles', { lost: d.lost, current, counter_before: p.random_battles + found }));
  if (d.commit || changed.length) {
    stmts.push(
      db
        .prepare(
          `UPDATE players SET random_battles=?, pending_since=?, last_battle_time=?,
             last_record_at=COALESCE(?, last_record_at),
             rec_battles=rec_battles+?, rec_single=rec_single+?, rec_records=rec_records+?
           WHERE account_id=?`,
        )
        .bind(d.counter, d.pendingSince, acc.last_battle_time ?? null, diffs.length ? now : null, found, single, diffs.length, p.account_id),
    );
  }
  // Match the player's mod battles in the same transaction, so the history never
  // shows a battle both as the API record and as the pending mod battle.
  if (diffs.length) stmts.push(...matchStatements(db, p.account_id, now, env.USER_CORE === 'enabled'));
  if (stmts.length) {
    spend(stats);
    await db.batch([...stateGuard(env, p), ...stmts]);
  }
  return { found, accountDelta: current - p.random_battles, records: diffs.length, waiting: d.pendingSince != null, timedOut: d.timedOut };
}

// With the user core on, a paused linked game is never polled, whatever players.active says
// (ADR-005, ADR-012). POLL_ACCOUNTS, when set, is an allowlist that fails closed: the isolated
// staging polls only the accounts the owner allowed, never synthetic IDs that may belong to
// real players. Production sets neither, so its query is unchanged.
function pollSql(env) {
  let sql = 'SELECT * FROM players WHERE active=1';
  if (env.USER_CORE === 'enabled') sql += ' AND account_id NOT IN (SELECT account_id FROM player_state WHERE paused_at IS NOT NULL)';
  if (env.POLL_ACCOUNTS !== undefined) {
    const allowed = String(env.POLL_ACCOUNTS).split(',').map((s) => s.trim()).filter((s) => /^[1-9]\d{0,15}$/.test(s));
    sql += ` AND account_id IN (${allowed.join(',') || 'NULL'})`;
  }
  return sql;
}

export async function poll(env, now = Math.floor(Date.now() / 1000)) {
  const db = env.DB;
  const stats = newStats();
  const t0 = Date.now();
  const summary = { at: now, players: 0, active: [], stats };

  try {
    spend(stats);
    const { results: players } = await db.prepare(pollSql(env)).all();
    summary.players = players.length;
    if (players.length) {
      const info = await wgGet(
        env,
        '/account/info/',
        {
          account_id: players.map((p) => p.account_id).join(','),
          extra: 'statistics.random',
          fields: 'nickname,last_battle_time,updated_at,statistics.random.battles',
        },
        stats,
      );
      const renames = [];
      for (const p of players) {
        const acc = info && info[p.account_id];
        if (!acc) continue;
        if (acc.nickname && acc.nickname !== p.nickname) renames.push(db.prepare('UPDATE players SET nickname=? WHERE account_id=?').bind(acc.nickname, p.account_id));
        const current = acc.statistics?.random?.battles ?? 0;
        if (p.random_battles != null && current <= p.random_battles) continue; // did not play
        try {
          const r = await processPlayer(env, p, acc, current, now, stats);
          summary.active.push({ account_id: p.account_id, lag_s: acc.last_battle_time ? now - acc.last_battle_time : null, ...r });
        } catch (e) {
          if (isGuardAbort(e)) summary.skipped = (summary.skipped || 0) + 1;
          else stats.errors.push(`${p.account_id}: ${e.message}`);
        }
      }
      if (renames.length) {
        spend(stats);
        await db.batch(renames);
      }
    }
  } catch (e) {
    stats.errors.push(e.message);
  }

  // Battles from the client mod that are still waiting for their API record.
  try {
    summary.mod_matched_accounts = await matchPending(env, now, () => spend(stats));
  } catch (e) {
    stats.errors.push(`mod match: ${e.message}`);
  }

  summary.wall_ms = Date.now() - t0;
  // Every minute: "last check" for the site. Also keep a short log when something happened.
  const writes = [db.prepare("INSERT INTO meta (key, value) VALUES ('last_poll', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify(summary))];
  if (summary.active.length || stats.errors.length) {
    writes.push(event(db, now, null, stats.errors.length ? 'poll_error' : 'poll', summary));
    writes.push(db.prepare('DELETE FROM events WHERE ts < ?').bind(now - 14 * 86400));
  }
  try {
    stats.subrequests++;
    await db.batch(writes);
  } catch (e) {
    console.error('meta write failed', e);
  }
  console.log(JSON.stringify(summary));
  // Last, when everything of the poll is stored and logged: whatever happens here cannot harm it.
  await refreshMembers(env, now, (n) => spend(stats, n));
  return summary;
}
