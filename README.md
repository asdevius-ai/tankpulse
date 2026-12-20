# TankPulse — World of Tanks stats (EU)

TankPulse records the random battles of a group of friends automatically and shows WN8 and other stats for the last N battles or any period. Players install nothing. Everything runs on the free plans of Cloudflare and GitHub.

- **Site:** https://asdevius-ai.github.io/tankpulse/
- **API:** https://wn8-tracker.koshyk-connector.workers.dev/api/players

The site is in Ukrainian. It is an unofficial fan project, not affiliated with Wargaming.

## Features

- **Recorded battles.** A leaderboard of friends for the last N battles or a period, a player page with a WN8 chart, per-tank stats and battle history grouped by day.
- **Overall stats.** Lifetime random-battle stats and WN8 for any EU player, loaded from the Wargaming API in the browser.
- **Services** (EU server):
  - **Marks of excellence:** combined damage needed for 1, 2 and 3 marks on every tank, from [poliroid.me](https://poliroid.me/). Pick a player to see their marks.
  - **Ace Tanker:** base XP needed for Class III, II, I and Ace Tanker, also from poliroid.me.
  - **Personal missions:** Sector 3 (Windhund, Dravec, Black Rock), Fossa and the first campaign. Every mission's conditions are shown, along with the player's tanks that count for it (Sector 3 and Fossa series are role-based: Vanguard, Ambush, Support).
  - **Tank page:** marks, Ace Tanker, WN8 expected values, vehicle role, suitable personal missions and a link to KorbenDallas videos about the tank.

## How it works

```
Cloudflare Worker (cron every minute) ──► Wargaming API (EU)
        │  account/info for all players (1 request)
        │  tanks/stats only for players who played
        ▼
     D1 (SQLite): players, tank_snapshots, records
        ▲
        │ GET /api/* (CORS for github.io)
GitHub Pages (docs/) ── browser ──► Wargaming API directly ("Overall stats" tab, services)
        ▲
GitHub Actions once a day: vehicle list + expected values → docs/data/*.json
```

- Only **random battles** count: the `statistics.random` section of account/info and `random` of tanks/stats.
- A record with one battle holds the exact stats of that battle. If several battles on the same tank were played between two checks, the record is shown as "N battles together".
- Wargaming updates `account/info` and `tanks/stats` separately, and publishes new stats in batches (from about 30 seconds to tens of minutes after a battle). The counter only advances by as many battles as the per-tank differences explain; the rest waits for the next minute (up to 15 minutes). A missed minute loses nothing: the next check sees a bigger difference.
- WN8 is computed at sample level: actual values and expected × battles are summed over all records, and the ratios are taken only after that. The formula with tests: [`docs/js/wn8.js`](docs/js/wn8.js).

More details, including the design for a future client mod: [ARCHITECTURE.md](ARCHITECTURE.md).

## Data sources

| Data | Source |
| --- | --- |
| Battles, player stats, a player's marks and mastery badges | Wargaming API (EU) |
| WN8 expected values | XVM daily table, refreshed by GitHub Actions |
| Mark of excellence and Ace Tanker thresholds | [poliroid.me](https://poliroid.me/) public API (EU) |
| First personal missions campaign | Wargaming API `encyclopedia/personalmissions` (English only) |
| KorbenDallas videos per tank, with jump links to the equipment / field modification / crew chapters | YouTube Data API v3 (`scripts/update-korben.mjs`, every 6 hours; needs the `YT_API_KEY` secret) |
| Tank popularity on EU (share of battles over the last 7 days) | Wargaming API: a fixed sample of ~20,000 active EU players from random clans, per-tank battle counters diffed between snapshots; players inactive for 7 days are swapped for new ones (`scripts/update-popular.mjs`, every 6 hours) |
| Sector 3 and Fossa missions, vehicle roles | Extracted from the game client by [`scripts/extract-pm3.py`](scripts/extract-pm3.py) into `docs/data/pm3.json` and `docs/data/roles.json` |

Wargaming does not publish credits earned per battle, so there is no "how much a tank earns" service yet.

### Refreshing personal missions and roles

After a game update that changes personal missions or vehicle roles, run this on a machine with the EU client installed:

```bash
python -I scripts/extract-pm3.py "C:/Games/World_of_Tanks_EU"
```

The script reads the packed mission definitions and the Ukrainian localisation from the client and fills in the numbers (damage, distances, time limits) for each condition.

## Expected values

The default is the daily XVM table for Wargaming servers: `https://static.modxvm.com/wn8-data-exp/json/wg/wn8exp.json`.

Why this one: the "XVM v29.1 vs community v30" debate dates from 2017. Since then XVM has generated the table daily from active players' stats, so new tanks are included. The v30 table was filled in by hand and is no longer updated.

To use another table, set the Actions variable `EV_URL` (Settings → Secrets and variables → Actions → Variables). Any JSON in XVM/wnefficiency format works (`{header, data:[{IDNum, expDamage, expSpot, expFrag, expDef, expWinRate}]}`). Tanks without expected values are left out of WN8.

## Managing players

Add a player (recording starts with their next battle):

```bash
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"nickname":"Nick"}' https://wn8-tracker.koshyk-connector.workers.dev/api/admin/players
```

Stop tracking a player: `DELETE /api/admin/players/<account_id>` with the same header.
`ADMIN_TOKEN` is kept locally in `worker/.dev.vars`, which is not committed.

## API

| Endpoint | Returns |
| --- | --- |
| `GET /api/players` | players, recorded battle counters, time of the last check |
| `GET /api/aggregate?n=100[&account_id=]` | per-tank sums over the last N battles (the boundary record is split proportionally; `boundary` is its size) |
| `GET /api/aggregate?from=<unix>&to=<unix>[&account_id=]` | the same for a period |
| `GET /api/records?account_id=&limit=&before_ts=&before_id=` | records (battle history); `arena_unique_id` is set on battles from the client mod |
| `GET /api/battle?account_id=&arena=` | full results of one battle the client mod sent: the mod's zlib bytes as they are (`DecompressionStream('deflate')` → `{normalized, raw}`); 404 for battles recorded without the mod |
| `POST /battle` | one battle from the client mod ([mod/README.md](mod/README.md)) |
| `GET /api/status` | last check (subrequests, errors) and measured Wargaming API delays |

## Setup from scratch

1. **Cloudflare:**
   ```bash
   cd worker
   npx wrangler d1 create wn8              # put database_id into wrangler.toml
   npx wrangler d1 execute wn8 --remote --file=schema.sql
   npx wrangler deploy
   npx wrangler secret put WG_APP_ID       # backend application_id
   npx wrangler secret put ADMIN_TOKEN     # any long random string
   ```
   Add your github.io origin to `ALLOWED_ORIGINS` in `wrangler.toml`.
2. **GitHub:**
   - secret `WG_APP_ID` (Settings → Secrets and variables → Actions) for the daily reference refresh;
   - optional secret `YT_API_KEY` (a Google Cloud API key with YouTube Data API v3 enabled) for the KorbenDallas videos;
   - Pages: Settings → Pages → Deploy from a branch → `main` / `docs`;
   - in `docs/js/config.js`, set the Worker URL and the **frontend** application_id. That ID is public by design.
3. Run the "Reference data" workflow once by hand (Actions → Run workflow).

**Wargaming keys:** https://developers.wargaming.net/applications/ → Add application, type **Mobile** (formerly called Standalone). The Server type is bound to an IP and won't work. Create two applications: one for the backend, one for the site.

## Development

```bash
npm test                                   # unit tests (WN8, diffs, reconciliation)
npm run stamp                              # before committing site changes: version CSS/JS so browsers drop cached copies
node tests/mock-wg.mjs 8790                # mock Wargaming API
cd worker && npx wrangler dev --local --var WG_BASE:http://127.0.0.1:8790/wot --var ADMIN_TOKEN:testtoken
python -m http.server 8080 --directory docs  # site; in the console: localStorage.setItem('api_base','http://127.0.0.1:8787')
```
