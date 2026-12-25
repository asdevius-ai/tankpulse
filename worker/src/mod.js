// Battles from the client mod (POST /battle) and matching them with API records.
//
// The API poller stays the counter of record: a mod battle never adds a battle on
// its own. It is stored in `records` as 'pending' (the site reads only 'final')
// and replaces exactly one battle of a matching API record:
//   - API record with battles = 1 and the same stats → the API record is deleted;
//   - API record with battles > 1 whose stats cover the mod battle → the API record
//     is reduced by the mod battle.
// Then the mod record becomes 'final'. Until then the battle history shows it marked
// as not yet verified (see VISIBLE_PENDING), but no stats count it. Matching runs as SQL at the end of the POST
// batch and after every poll, so whichever of the two comes second does it; each
// D1 batch is one transaction.

import { detailError } from './detail.js';

export const MAX_BODY = 300_000; // a real battle is ~25 KB
export const MAX_DETAIL = 200_000; // compressed detail, decoded
// No tokens: anyone may post for a tracked player, so keep junk small and rare.
// The counted stats cannot be faked: a mod battle only replaces an API battle
// with the same stats.
export const LIMIT_HOUR = 60;
export const LIMIT_DAY = 300;
export const REPEAT_SEEN = 3600;
export const MAX_AGE = 7 * 86400; // battles older than this are not accepted
const MATCH_ROUNDS = 4; // mod battles matched per batch; the rest wait for the next one
export const MATCH_TS_BEFORE = 120; // API ts is the account's last_battle_time, ≥ the battle end
const MATCH_TS_AFTER = 86400;
export const UNMATCHED_AFTER = 6 * 3600;

// Compared between a mod battle and an API record (battles is handled separately).
const MATCH_KEYS = ['wins', 'losses', 'damage', 'spotted', 'frags', 'def', 'survived', 'xp'];
const SUMMARY_KEYS = ['tank_id', 'ts', 'bonus_type', ...MATCH_KEYS];
const RANDOM = 1;

// The highest value of each number, far above anything the game gives: a refused battle is
// lost for good, so these only keep out nonsense. Random battles are 15 against 15; event
// modes have more vehicles, respawns and huge health pools.
const LIMITS_RANDOM = { damage: 100_000, spotted: 60, frags: 60, def: 10_000, xp: 100_000 };
const LIMITS_OTHER = { damage: 100_000_000, spotted: 10_000, frags: 10_000, def: 1_000_000, xp: 10_000_000 };
const MAX_BONUS_TYPE = 100_000;

// The client's compact descriptor of a vehicle: item type 1 in the low 4 bits, then the nation
// and the number within the nation. No list of tanks, so a new one is never refused.
const MAX_TANK_ID = 2 ** 24;
const isTank = (id) => (id & 15) === 1 && id < MAX_TANK_ID;

class BadRequest extends Error {}

const isInt = (v) => Number.isSafeInteger(v);

/** Validate the mod's JSON body. Throws BadRequest. */
export function parseBattle(body) {
  if (!body || typeof body !== 'object') throw new BadRequest('body must be a JSON object');
  const key = body.key || {};
  const arena = key.arena_unique_id;
  if (typeof arena !== 'string' || !/^\d{1,20}$/.test(arena)) throw new BadRequest('key.arena_unique_id must be a digit string');
  if (!isInt(key.account_id) || key.account_id <= 0) throw new BadRequest('key.account_id must be a positive integer');
  const s = body.summary || {};
  const summary = {};
  for (const k of SUMMARY_KEYS) {
    if (!isInt(s[k]) || s[k] < 0) throw new BadRequest(`summary.${k} must be a non-negative integer`);
    summary[k] = s[k];
  }
  for (const k of ['wins', 'losses', 'survived']) if (summary[k] > 1) throw new BadRequest(`summary.${k} must be 0 or 1`);
  if (summary.wins + summary.losses > 1) throw new BadRequest('summary: wins + losses must be ≤ 1');
  const limits = summary.bonus_type === RANDOM ? LIMITS_RANDOM : LIMITS_OTHER;
  for (const k of Object.keys(limits)) if (summary[k] > limits[k]) throw new BadRequest(`summary.${k} is out of range`);
  if (summary.bonus_type > MAX_BONUS_TYPE) throw new BadRequest('summary.bonus_type is out of range');
  // 0: the results had no vehicle of the player.
  if (summary.tank_id !== 0 && !isTank(summary.tank_id)) throw new BadRequest('summary.tank_id is not a vehicle');
  if (summary.ts < 1_500_000_000 || summary.ts > 4_000_000_000) throw new BadRequest('summary.ts is out of range');
  let detail = null;
  if (body.detail != null) {
    if (typeof body.detail !== 'string' || body.detail.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(body.detail)) throw new BadRequest('detail must be base64');
    if (body.detail.length > Math.ceil(MAX_DETAIL / 3) * 4) throw new BadRequest('detail is too large');
    const bin = atob(body.detail);
    detail = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) detail[i] = bin.charCodeAt(i);
  }
  const mod = typeof body.mod === 'string' ? body.mod.slice(0, 40) : null;
  const schema = isInt(body.schema) ? body.schema : null;
  return { arena, accountId: key.account_id, summary, detail, mod, schema };
}

// A pending mod battle the API has not reached yet: the history shows it right away.
// Once the API's last battle time passes it, the poll that wrote the API record has
// also matched it; one still pending then did not match and is hidden, so the same
// battle never shows twice. Use with the records row as r and the players row as pl.
export const VISIBLE_PENDING = `(r.status = 'pending' AND r.source = 'mod' AND r.ts - ${MATCH_TS_BEFORE} > COALESCE(pl.last_battle_time, 0))`;

// --- matching ----------------------------------------------------------------

const MATCH_PICK_SQL = `
INSERT INTO mod_match (mod_id, api_id)
SELECT mod_id, api_id FROM (
  SELECT p.id AS mod_id, p.ts AS ts, (
    SELECT r.id FROM records r
    WHERE r.account_id = p.account_id AND r.source = 'api' AND r.status = 'final'
      AND r.tank_id = p.tank_id
      AND r.ts >= p.ts - ${MATCH_TS_BEFORE} AND r.ts <= p.ts + ${MATCH_TS_AFTER}
      AND ${MATCH_KEYS.map((k) => `r.${k} >= p.${k}`).join(' AND ')}
      AND (r.wins - p.wins) + (r.losses - p.losses) <= r.battles - 1
      AND r.survived - p.survived <= r.battles - 1
      AND (r.battles > 1 OR (${MATCH_KEYS.map((k) => `r.${k} = p.${k}`).join(' AND ')}))
    ORDER BY r.ts, r.id LIMIT 1
  ) AS api_id
  FROM records p
  WHERE p.account_id = ?1 AND p.status = 'pending' AND p.source = 'mod'
) WHERE api_id IS NOT NULL
ORDER BY ts, mod_id LIMIT 1`;

// The site's counters: a split adds one visible record (the mod battle), and one
// more single battle if the API record is left with exactly one battle.
const MATCH_COUNTERS_SQL = `
UPDATE players SET
  rec_records = rec_records + (SELECT CASE WHEN r.battles > 1 THEN 1 ELSE 0 END FROM mod_match m JOIN records r ON r.id = m.api_id),
  rec_single = rec_single + (SELECT CASE WHEN r.battles = 2 THEN 2 WHEN r.battles > 2 THEN 1 ELSE 0 END FROM mod_match m JOIN records r ON r.id = m.api_id)
WHERE account_id = ?1 AND EXISTS (SELECT 1 FROM mod_match)`;

const MATCH_DELETE_SQL = 'DELETE FROM records WHERE battles = 1 AND id IN (SELECT api_id FROM mod_match)';

const MATCH_REDUCE_SQL = `
UPDATE records AS r SET battles = r.battles - 1,
  ${MATCH_KEYS.map((k) => `${k} = r.${k} - p.${k}`).join(',\n  ')}
FROM mod_match m JOIN records p ON p.id = m.mod_id
WHERE r.id = m.api_id`;

const MATCH_FINAL_SQL = "UPDATE records SET status = 'final' WHERE id IN (SELECT mod_id FROM mod_match)";

/** Statements that match up to MATCH_ROUNDS pending mod battles of one account. */
export function matchStatements(db, accountId, now) {
  const stmts = [];
  for (let i = 0; i < MATCH_ROUNDS; i++) {
    stmts.push(
      db.prepare('DELETE FROM mod_match'),
      db.prepare(MATCH_PICK_SQL).bind(accountId),
      db.prepare(MATCH_COUNTERS_SQL).bind(accountId),
      // Delete before reduce: a record reduced from 2 to 1 battles must stay.
      db.prepare(MATCH_DELETE_SQL),
      db.prepare(MATCH_REDUCE_SQL),
      db.prepare(MATCH_FINAL_SQL),
    );
  }
  stmts.push(
    db.prepare('DELETE FROM mod_match'),
    // A mod battle that found no API record for hours: keep it out of the stats
    // (it is never counted twice) and leave a note.
    db
      .prepare(
        `INSERT INTO events (ts, account_id, kind, detail)
         SELECT ?2, account_id, 'mod_unmatched', arena_unique_id FROM records
         WHERE account_id = ?1 AND status = 'pending' AND source = 'mod' AND detected_at < ?3`,
      )
      .bind(accountId, now, now - UNMATCHED_AFTER),
    db
      .prepare("UPDATE records SET status = 'unmatched' WHERE account_id = ?1 AND status = 'pending' AND source = 'mod' AND detected_at < ?2")
      .bind(accountId, now - UNMATCHED_AFTER),
  );
  return stmts;
}

/** After a poll: match pending mod battles of every account that has some. */
export async function matchPending(env, now, spend) {
  spend?.();
  const { results } = await env.DB.prepare("SELECT DISTINCT account_id FROM records WHERE status = 'pending'").all();
  if (!results.length) return 0;
  spend?.();
  await env.DB.batch(results.flatMap((r) => matchStatements(env.DB, r.account_id, now)));
  return results.length;
}

// --- POST /battle ----------------------------------------------------------------

const REC_COLS = ['account_id', 'tank_id', 'ts', 'battles', ...MATCH_KEYS, 'detected_at', 'source', 'arena_unique_id', 'status'];

export async function handleBattle(req, env, json) {
  const len = Number(req.headers.get('Content-Length') || 0);
  if (len > MAX_BODY) return json({ error: 'body too large' }, 413);
  const text = await req.text();
  if (text.length > MAX_BODY) return json({ error: 'body too large' }, 413);

  let b;
  try {
    b = parseBattle(JSON.parse(text));
  } catch (e) {
    if (e instanceof BadRequest || e instanceof SyntaxError) return json({ error: e.message }, 400);
    throw e;
  }
  const now = Math.floor(Date.now() / 1000);
  if (b.summary.ts < now - MAX_AGE || b.summary.ts > now + 600) return json({ error: 'battle time is out of range' }, 400);

  const db = env.DB;
  const [who, recent] = await db.batch([
    db.prepare('SELECT account_id FROM players WHERE account_id = ? AND active = 1').bind(b.accountId),
    db
      .prepare(`SELECT COUNT(*) AS day, COALESCE(SUM(received_at > ?), 0) AS hour,
          EXISTS (SELECT 1 FROM mod_battles WHERE arena_unique_id = ? AND account_id = ?) AS known
        FROM mod_battles WHERE account_id = ? AND received_at > ?`)
      .bind(now - 3600, b.arena, b.accountId, b.accountId, now - 86400),
  ]);
  if (!who.results.length) return json({ error: 'player is not tracked by the site' }, 403);
  const r = recent.results[0];
  // A battle the site already has (the mod sends it again when the answer was lost). The limits below
  // count stored battles only, so a repeat may write no more than a sign of life once in REPEAT_SEEN.
  // Matching goes on after every poll.
  if (r.known) {
    await db.prepare('UPDATE players SET mod_last_seen = ? WHERE account_id = ? AND COALESCE(mod_last_seen, 0) < ?')
      .bind(now, b.accountId, now - REPEAT_SEEN).run();
    return json({ ok: true, duplicate: true, arena_unique_id: b.arena, recorded: b.summary.bonus_type === RANDOM });
  }
  if (r.hour >= LIMIT_HOUR || r.day >= LIMIT_DAY) return json({ error: 'too many battles, try later' }, 429);

  // Last, because it is the only check that costs CPU: posts refused above never get here.
  const bad = b.detail && (await detailError(b));
  if (bad) return json({ error: bad }, 400);

  const s = b.summary;
  const stmts = [
    db
      .prepare(
        `INSERT INTO mod_battles (arena_unique_id, account_id, ts, bonus_type, tank_id, received_at, mod_version, schema_version, summary, detail)
         VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(arena_unique_id, account_id) DO NOTHING`,
      )
      .bind(b.arena, b.accountId, s.ts, s.bonus_type, s.tank_id, now, b.mod, b.schema, JSON.stringify(s), b.detail),
  ];
  if (s.bonus_type === RANDOM) {
    const row = { ...s, account_id: b.accountId, battles: 1, detected_at: now, source: 'mod', arena_unique_id: b.arena, status: 'pending' };
    stmts.push(
      db
        .prepare(
          `INSERT INTO records (${REC_COLS.join(',')}) VALUES (${REC_COLS.map(() => '?').join(',')})
           ON CONFLICT(arena_unique_id, account_id) WHERE arena_unique_id IS NOT NULL DO NOTHING`,
        )
        .bind(...REC_COLS.map((c) => row[c])),
    );
  }
  stmts.push(db.prepare('UPDATE players SET mod_last_seen = ? WHERE account_id = ?').bind(now, b.accountId));
  stmts.push(...matchStatements(db, b.accountId, now));
  const res = await db.batch(stmts);
  const duplicate = res[0].meta.changes === 0;
  return json({ ok: true, duplicate, arena_unique_id: b.arena, recorded: s.bonus_type === RANDOM });
}

