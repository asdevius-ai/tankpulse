# Architecture

## Free-plan limits and how we stay within them

| Limit (Workers Free / D1 Free) | Value | Our load |
| --- | --- | --- |
| CPU per cron run | 10 ms | parsing `tanks/stats` (~80 KB JSON, ~500 tanks) and the per-tank diff; large reference files are processed by GitHub Actions |
| Subrequests per run (fetch + D1) | 50 | 3 in a quiet minute, plus about 3 per player who played; the budget is capped at 45 in [`wg.js`](worker/src/wg.js) |
| Requests per day | 100,000 | 1,440 cron runs plus site visits |
| Cron triggers per account | 5 | 1 |
| D1 rows written per day | 100,000 | ~1,440 (`meta.last_poll`) plus a few rows per battle; a full snapshot is written once per player |
| D1 rows read per day | 5,000,000 | aggregates read ≤ N records per player (`LIMIT N` on an index) |

Actual numbers from the live Worker: `GET /api/status` (`last_poll.stats.subrequests`, `wall_ms`). CPU time is in Cloudflare Dashboard → Workers → wn8-tracker → Metrics.

## Counter reconciliation

Wargaming serves `account/info` and `tanks/stats` from different caches. Every minute, for each player:

1. `current` = `statistics.random.battles` from `account/info`. If it is not greater than `stored`, the player hasn't played.
2. `tanks/stats` is requested (`extra=random`, only the needed `fields`) and diffed against the snapshot. `found` = the sum of per-tank battle increases.
3. Every non-zero per-tank diff becomes a record. `stored` grows by `found`.
4. If `current > stored + found`, some battles haven't reached `tanks/stats` yet. `pending_since` is set and the next minute tries again. After 15 minutes the counter is accepted as is, and `unexplained_battles` is written to `events`.

A record's time is the account's `last_battle_time`. The Worker also stores `acct_seen_at` (when `account/info` showed the battle) and `detected_at` (when `tanks/stats` explained it). `/api/status` uses them to measure Wargaming API delays.

## Static data for the services

The services tab runs entirely in the browser:

- poliroid.me (CORS-enabled) for mark of excellence and Ace Tanker thresholds;
- the Wargaming API with the public frontend application_id for player tanks, marks and mastery;
- `docs/data/pm3.json` and `docs/data/roles.json`, produced by [`scripts/extract-pm3.py`](scripts/extract-pm3.py) from a local game client. The public API only exposes the first personal missions campaign, so Sector 3 and Fossa conditions and vehicle roles come from the client's packed XML and Ukrainian `.mo` localisation. The script matches each localised condition text to its condition node and substitutes the values (damage, distance, time limit, number of vehicles).

## Future client mod (not implemented yet)

The database schema is ready, so no migration will be needed:

- `records.source` ('api' | 'mod') and `records.arena_unique_id`, unique index `(arena_unique_id, account_id)`;
- `players.mod_token_hash` (player token) and `players.mod_last_seen`;
- `records.status` ('final' | 'pending');
- route `POST /battle` is reserved (currently returns 501).

Plan:

1. **`POST /battle`** from the mod: `{arenaUniqueID, account_id, tank_id, win, damage, spotted, frags, def, survived, xp, battle_time}` with the player's token. Inserted with `INSERT … ON CONFLICT(arena_unique_id, account_id) DO NOTHING`, so resending is safe. Updates `mod_last_seen`.
2. **Reconciliation in cron.** For each tank with an API increase `d`, subtract the mod's battles on that tank with `ts` after the previous snapshot that haven't been "absorbed" yet (`reconciled_at`). If the mod fully explains `d`, no API record is created. If `d` is larger, only the remainder is recorded (the sum minus the mod's battle stats).
3. **Waiting for the mod** only for players whose `mod_last_seen` is less than a day old. The API record is created with `status='pending'` and becomes `final` after 15 minutes if the mod sent nothing. For other players records are `final` right away.
4. **Late battle from the mod.** If a battle arrives after the API record is already `final`: with `battles = 1` on the same tank the API record is deleted (the exact battle from the mod replaces it). With `battles > 1` the record is reduced by the mod's battle stats and the mod's battle is inserted separately.

The site reads only `status='final'`, so pending records don't affect the stats.
