# BattleSync (client mod)

Saves the full battle results and an in-battle timeline after every battle, and sends them to the server (`POST /battle`, see [ARCHITECTURE.md](../ARCHITECTURE.md#client-mod-battlesync)). Installing it for friends: [INSTALL.md](INSTALL.md).

## Build and install

```bash
python mod/build.py --install "C:/Games/World_of_Tanks_EU"   # compiles with C:\Python27, writes mod/dist/*.wotmod
C:\Python27\python.exe -E -s mod/tests/test_offline.py [replays/*.wotreplay]   # normalizer, optionally on real replays
C:\Python27\python.exe -E -s mod/tests/test_core_stub.py                      # game hooks against stubbed client modules
C:\Python27\python.exe -E -s mod/tests/test_sender.py                         # outbox and sender: network down, restart, duplicates, untracked player
```

## Where the files go

`<game>/mods/configs/asdev1us.battlesync/`:

| File | Contents |
| --- | --- |
| `config.json` | `enabled`, `battle_types` (`all` / `random`), `notify`, `server_url` (set by default; empty = keep battles on disk only), `account_tokens` (0.4.0+, BattleSync tokens per account), `stage_key` (0.4.0+, isolated test server only) |
| `battlesync.log` | the mod's own log |
| `battles/<arenaUniqueID>_<accountID>.raw.json` | the full battle results object the client received |
| `battles/<arenaUniqueID>_<accountID>.json` | normalized battle, with the timeline |
| `timeline/<arenaUniqueID>.json` | the timeline: a minimal one at battle start, the full one when the battle ends |
| `battles/<arenaUniqueID>_skipped.json` | a battle skipped by `battle_types`, so it is not fetched again |
| `state.json` | fetch attempts per pending battle |
| `outbox/<arenaUniqueID>_<accountID>.json` | a battle waiting to be sent (the request body); deleted once the server accepts it |
| `outbox/failed/` | battles the server rejected as bad data (HTTP 400/413): not retried |
| `sent.txt` | battles already sent, one per line |

In the raw file, integers ≥ 2^53 (`arenaUniqueID`) are strings, binary fields are `{"__b64__": …}` and tuple keys look like `"(vehicleID, typeCompDescr)"`.

## Where the data comes from (client 2.4.2.2)

- **Results in battle:** `g_playerEvents.onBattleResultsReceived`, when the player stays until the results arrive.
- **Results later, in the hangar:** a battle whose timeline is on disk but has no battle file is *pending*. A minimal timeline is written as soon as the battle starts, so a crash or Alt+F4 mid-battle still leaves it pending. In the hangar the mod asks `BigWorld.player().battleResultsCache.get(arenaUniqueID)` (the client's local cache or a server request): first after 45 s, so the player's own click fetches first, then with backoff (30 s … 5 min, up to 20 tries per session and 60 in total, counted in `state.json`). It waits while the client is busy with its own request (vanilla cache and `net.openwg.fix.battleresultscache`), and a request whose callback never comes times out after 90 s. When the player opens a results window (`battleResultsService.onResultPosted`), that battle is fetched at once from the client's cache. After a restart the client's local cache is empty, so pending battles are requested from the server; how long the server keeps results is not known yet. Timelines older than 3 days are not retried.
- **Results ready signal:** the server's `battleResults` service channel message (the "battle ended" entry in the notification center) arrives as soon as the results of a battle the player left are ready; the mod fetches that battle at once. It subscribes to `g_messengerEvents.serviceChannel.onChatMessageReceived` on every return to the hangar, as the client's own `AwardController` does: a subscription made at mod init is lost when the messenger clears its events at login. Polling with backoff stays as a fallback.
- **Gone results:** after a game restart the server answers `RES_NOT_AVAILABLE` (-10) for battles whose results were already shown. Once a battle is more than 25 min old, that answer means the results are gone: the mod stops asking, keeps the timeline and posts a notice.
- **Timeline:** `feedback.onPlayerFeedbackReceived` (damage, assists, spotting, kills, blocked, crits, damage received with the attacker), `feedback.onVehicleFeedbackReceived` (the result of my hits on visible targets), `arena.onVehicleShot` (every visible shot, mine included), `ammo.onShellsUpdated` (shell type and ammo left), `arena.onVehicleHealthChanged` and `arena.onVehicleKilled` (visible vehicles), `arena.onPeriodChange`.
- **Positions (0.3.0+):** once a second, what the player's own minimap shows: `BigWorld.entities` for vehicles in the area of interest (own tank, nearby allies, spotted enemies) and `arena.positions` for the rest of the minimap (far allies, far spotted enemies). A point is kept when a tank moved 3 m or 10 s passed; `[t]` alone marks a tank leaving the minimap (hidden or dead). Up to 40,000 points a battle, in `timeline.tracks` (`{vehicleID: [[rt, x, z], ...]}`, battle-relative time). `timeline.meta.map` has the arena's `boundingBox` (the minimap image covers exactly that box), team bases, spawns and control points. Nothing is shown in battle; the site draws it on the minimap afterwards.
- **Crits:** the per-target `crits` value in `details` is a bitmask, decoded the way the client's `crits_mask_parser` does it (critical devices, destroyed devices, destroyed crew).
- **Screen totals:** `economy.screen` is computed by the client's own post-battle screen code (`createReusableInfo` and `pbs_helpers.economics`).

The mod only subscribes to events; it does not replace client functions, shows nothing in battle and reads no login data.

## Sending

- With `server_url` in the config (the default), every saved battle is also written to `outbox/` (on the writer thread), and the sender thread posts it. Battles saved earlier that are not in `sent.txt` are queued once at game start.
- The sender is its own daemon thread and uses `urllib2` with certificate checks and a 30 s timeout. Network errors, HTTP 5xx and 429 keep the file and retry with backoff (30 s … 10 min) and after a restart. HTTP 400/413 move it to `outbox/failed/`.
- The game's main thread reads the sender's results every 2 s (`BigWorld.callback`) and shows notifications: "бій відправлено" or "відправлено боїв: N", "помилка відправки, повторю пізніше" (once per battle), "сайт тебе ще не відстежує", "сервер відхилив бій". The sender thread never touches the game.
- At game start the mod checks once that HTTPS to `server_url` works and writes `server check: … -> HTTP 200` (or the error) to the log.
- An account linked to a TankPulse profile needs a BattleSync token (0.4.0+). The owner creates it on the account page (shown once) and adds it to `config.json` as `"account_tokens": {"<account_id>": "bs1_..."}`. The sender reads it from the config at send time, so no restart is needed, and sends it only as `Authorization: Bearer`; it is never written to the outbox, `sent.txt` or the log. Accounts without a token are sent as before, with no credentials. Game logins, passwords and game tokens are never read or sent.
- HTTP 403 means the site doesn't track the player yet, or the account is linked and needs a token; HTTP 401 means the token is wrong or revoked. In both cases the battle stays in `outbox/` and is retried every 10 minutes, with one notification per session. A `200` answer with `ignored` (collection paused, or the battle ended before collection started) clears the battle from the outbox; its files stay in `battles/`.
- The token authorizes the source of the data. It does not prove the battle data is genuine: whoever controls the client can change what the mod sends. Counted stats still come from the WG API (see [ARCHITECTURE.md](../ARCHITECTURE.md#client-mod-battlesync)).
