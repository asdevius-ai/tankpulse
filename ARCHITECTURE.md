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

**Protection of the shared quotas ([ADR-021](DECISIONS.md#adr-021)).** The public routes that read D1, `/api/auth/*` and `/api/me/*` pass these layers. The cron poll, `POST /battle` and the admin routes do not.

1. 600 requests a minute per client network before D1: a window in the isolate, plus the optional `RATE_LIMITER` binding ([`quota.js`](worker/src/auth/quota.js)).
2. Exact counters in `auth_limits` ([`guard.js`](worker/src/auth/guard.js)). One statement counts in all of them or in none. The first refusal of a window writes one audit row, later ones write nothing.
3. Longer caps: 500 writes a day per user, 500 sign-in attempts in 6 hours per network, 1000 session refreshes a day per user, 100 successful sign-ins a day per user and network, 20 open sessions per user. What an owner needs to take an account back is outside the cap of 500.
4. A daily budget of D1 rows read: 1,000,000 per user, 750,000 per network without a session. It uses `meta.rows_read` and is charged after the response. Reads of a long history first reserve their expected rows (`reads_open:*`, from `players.rec_records`), so parallel requests cannot pass together.

Layers 2–4 need the user core. Without it the public routes have only the first layer. `EMAIL_SIGNUP=enabled` opens every flow that waits for a letter; any other value closes them. A production binding needs its own `namespace_id`, because a namespace is shared by the whole Cloudflare account.

## Counter reconciliation

Wargaming serves `account/info` and `tanks/stats` from different caches. Every minute, for each player:

1. `current` = `statistics.random.battles` from `account/info`. If it is not greater than `stored`, the player hasn't played.
2. `tanks/stats` is requested (`extra=random`, only the needed `fields`) and diffed against the snapshot. `found` = the sum of per-tank battle increases.
3. Every non-zero per-tank diff becomes a record. `stored` grows by `found`.
4. If `current > stored + found`, some battles haven't reached `tanks/stats` yet. `pending_since` is set and the next minute tries again. After 15 minutes the counter is accepted as is, and `unexplained_battles` is written to `events`.

A record's time is the account's `last_battle_time`. The Worker also stores `acct_seen_at` (when `account/info` showed the battle) and `detected_at` (when `tanks/stats` explained it). `/api/status` uses them to measure Wargaming API delays.

## Static data for the services

The tabs «Танки» and «Мод» run entirely in the browser:

- poliroid.me (CORS-enabled) for mark of excellence and Ace Tanker thresholds;
- the Wargaming API with the public frontend application_id for player tanks, marks and mastery;
- `docs/data/pm3.json` and `docs/data/roles.json`, produced by [`scripts/extract-pm3.py`](scripts/extract-pm3.py) from a local game client. The public API only exposes the first personal missions campaign, so Sector 3 and Fossa conditions and vehicle roles come from the client's packed XML and Ukrainian `.mo` localisation. The script matches each localised condition text to its condition node and substitutes the values (damage, distance, time limit, number of vehicles).

## Client mod (BattleSync)

The mod ([`mod/`](mod/README.md)) sends every battle to `POST /battle`. There are no tokens: one mod file works for every player, with nothing to set up. The Worker accepts battles only for players the site tracks (`players.active = 1`). Faked counted stats can't get in, because a mod battle only replaces an API battle with the same stats (see below). What remains is junk, so the Worker limits it:

- 60 new battles per player per hour and 300 per day (HTTP 429; the mod keeps the battle and retries later); a battle that is already stored is answered as a duplicate and only refreshes the time of the last contact, once an hour;
- a 300 KB body and 200 KB of compressed detail;
- the battle must have ended within the last 7 days;
- numbers within wide bounds, tighter for random battles, and `tank_id` must be a vehicle's compact descriptor (item type 1 in the low 4 bits), so no list of tanks is needed and a new one is never refused;
- a detail of up to 300 KB inflated (a random battle has about 200 KB) must be a battle with the same key and the same summary (`worker/src/detail.js` repeats `summary_of()` of the mod's `sender.py`; change them together). Unknown names, classes, event types and new fields are accepted. A larger detail is not inflated further and is stored unchecked, because checking it could reach the CPU limit, and the mod would then resend it forever and hold up later battles. The site makes its own typed copy of every detail, so it does not rely on this check.

HTTP 400 and 413 are final for the mod, so these refuse only what the mod cannot produce.

Someone who knows a player's account ID could still store a fake detail for a real battle, or send a battle first under a real arena ID. That battle then has wrong stats, so it stays `unmatched`, and the player's real copy is a duplicate. `players.mod_token_hash` is unused.

**Linked accounts (user core, Phase 04).** With `USER_CORE` on, an account that is or was linked to a TankPulse profile (a `player_state` row) accepts battles only with its own BattleSync token, sent as `Authorization: Bearer bs1_…` (see [BATTLESYNC_SECURITY](project-docs/BATTLESYNC_SECURITY.md) and ADR-011). Tokens are created on the account page, stored as SHA-256 only, at most two live per game, and revocable. A wrong or revoked token gets 401 for any account; a linked account without a token gets the same 403 as an untracked one; a paused account gets `200 {ignored: "paused"}` with nothing written. Accounts without `player_state` (all of production today) work as described above, without tokens. The token proves who sent the battle, not that its numbers are real.

Body: `{schema, mod, key: {arena_unique_id, account_id}, summary, detail}`. `summary` holds what a record needs: `tank_id`, `ts` (battle end = `arenaCreateTime + duration`), `bonus_type`, `wins`, `losses`, `damage`, `spotted`, `frags`, `def` (`droppedCapturePoints`), `survived` and `xp`. The WG API's per-battle xp is `subtotalXP`, which was checked against real battles. `detail` is zlib-compressed JSON with the normalized battle (timeline included) and the full results object, about 15–19 KB per battle. The Worker inflates and parses it once to check it (2-3 ms for a 48 KB detail in a local workerd) and stores the bytes as they came.

- Every battle goes into `mod_battles`, keyed by `(arena_unique_id, account_id)`. A resend is answered `200 {duplicate: true}` and changes nothing.
- A player the site doesn't track gets 403. The mod keeps the battle and tries again every 10 minutes.
- Only random battles (`bonus_type = 1`) also go into `records`.

**The API stays the counter of record.** A random battle from the mod goes into `records` as `source='mod', status='pending'`. Stats (aggregates, WN8, the chart, day totals) read only `final`. The battle history (`/api/records`) also lists a pending battle at once, marked «перевіряється», while the API has not reached it: its `ts − 2 min` is after the player's `last_battle_time`. `/api/players` gives each player's count of those (`unverified`), so the site reloads when one arrives. It never adds a battle on its own; it replaces one battle of the API record it matches. The match uses the same account and tank, an API `ts` from 2 minutes before the battle end to 1 day after it, and stats that cover the mod battle:

- API record with `battles = 1` and equal stats → the API record is deleted and the mod record becomes `final`;
- API record with `battles > 1` → it loses one battle and the mod battle's stats, and the mod record becomes `final`. Three battles that the API lumped into one record become three exact battles. `rec_single` and `rec_records` are adjusted, while `rec_battles` doesn't change.

Matching is SQL at the end of the `POST /battle` batch, in the poll's batch that writes a player's API records, and after every poll for accounts with pending mod records. Because the API records, `last_battle_time` and the match land in one transaction, the history never shows one battle twice: a pending battle the API has reached either matched or is hidden. Each D1 batch is one transaction, so whichever comes second (the battle from the mod or the API record) does the match, with no read-then-write race. A mod record that finds no API record within 6 hours becomes `unmatched` and stays out of the stats; an `events` row (`mod_unmatched`) notes it. A battle is never counted twice.

**Battle details on the site.** `GET /api/battle` returns the stored detail bytes unchanged, with a one-year immutable cache header, and the browser inflates them. The page never uses the stored JSON directly: `docs/js/battledata.js` makes a copy with known fields of known types, and shows a note when there is no battle in it. The Worker spends no CPU on a 150 KB JSON here. In the battle history, rows with `source='mod'` open `#/battle/<account_id>/<arena_unique_id>`. That page shows the battle, my results, the on-screen economy, the enemies I interacted with (in the order I first had to do with them), both teams, and at the end the battle map with the timeline beside it. Every player's name opens their overall stats. Left of each name in both teams is that player's WN8, filled in as it loads: for players the site tracks, WN8 over their last 1000 recorded battles (one `/api/aggregate?n=1000` call for all of them); for everyone else, WN8 over the whole account from the WG API `tanks/stats` (one account per call, three at a time, one retry). The browser keeps only the computed number per account in `sessionStorage` for 6 hours. The map (`docs/js/battlemap.js`) draws the positions the mod recorded (0.3.0+, what the player's own minimap showed) on the game's minimap image, with the in-game class markers, tank names, enemies faded where they were last spotted, and zoom and pan; the timeline (my actions, hits on me, visible kills) follows the replay. `scripts/extract-minimaps.py` takes those from the client (`spaces/<map>/mmap.dds` → `docs/img/maps/<map>.webp`, 768 px, ~4.5 MB for 66 maps); each covers the arena `boundingBox` the mod records. Timeline entries seek the map to their moment. A platoon mate who also runs BattleSync sent his own record of the same arena: the page loads it (`/api/battle` for his account and the same arena), and picking him on the map, or his name above the timeline, switches the timeline to his. Vehicle IDs and battle-relative times (`rt`) are the same in both records, so his entries seek the same map. A mate the site does not track has no record (404), and his tooltip says so. `docs/files/battlesync-install.bat` installs the current mod: it reads `data/mods.json`, finds the game through Wargaming Game Center's `ProgramData\Wargaming.net\GameCenter\apps\wot*` files or usual folders, takes the version from `version.xml` and replaces older BattleSync files in `mods\<version>`. The details, including the raw WG results, are public like the rest of the site. They hold no logins or tokens.

## Соціальний граф (Phase 06.1)

Backend перевірено локально. Розгортання входить до окремого етапу. [План](project-docs/PHASE06_PLAN.md) · [ADR-018, ADR-019](DECISIONS.md#adr-018) і [ADR-020](DECISIONS.md#adr-020) · [API](project-docs/SOCIAL_API.md).

- Дружба зв’язує профілі TankPulse через `users.id`. Зміни прив’язок WG не впливають на граф. [0007](worker/migrations/0007_social.sql) додає налаштування, один рядок на пару й окремі напрямлені блоки.
- Під `/api/me/` працюють 16 маршрутів зі спільними перевірками сесії та Origin/CSRF. SQL-пакет фіксує рішення, аудит і соціальну зміну атомарно. Тригери контролюють інваріанти й ліміти з активними контрагентами.
- Дозволений пошук і чинний код відкривають картку з іменем профілю й аватаром. Блок прибирає активний зв’язок і залишає заблокованому ту саму доступну картку з `relation: none`. Охолодження після відхилення діє на сервері.
- Читання чужих профілів, ігор, статистики й боїв належить до Phase 07.

**Сповіщення (Phase 08.1, локально).** Тригери [0009](worker/migrations/0009_notifications.sql) пишуть по рядку на трійку (отримувач, вид, інша людина) у транзакції зміни `friendships`. [notifications.js](worker/src/auth/notifications.js) вирішує за поточним станом, що видно: `GET /api/me/notifications`, `POST /api/me/notifications/read`, `GET`/`PATCH /api/me/notifications/settings` та `GET /api/me/social/summary` з лічильниками. [ADR-025](DECISIONS.md#adr-025) · [API](project-docs/NOTIFICATIONS_API.md).

**Листи (Phase 08.5–08.6, локально, вимкнені).** [letters.js](worker/src/auth/letters.js) після відповіді маршруту заявляє лист одним пакетом D1 з лімітами й надсилає його не більше одного разу через [mail.js](worker/src/auth/mail.js), єдине місце виклику Resend. `GET`/`POST /api/mail/unsubscribe` і сторінка `#/unsubscribe/<токен>` вимикають листи без входу. Вимикачі `NOTIFY_MAIL` та `INVITE_MAIL` відсутні. [ADR-026](DECISIONS.md#adr-026) · [чекліст увімкнення](project-docs/LETTERS_CHECKLIST.md).

**Прогрес (Phase 09, на staging).** [progress.js](worker/src/progress.js) під час читання оновлює тижневі суми підтверджених боїв ([0010](worker/migrations/0010_progress.sql)) одним пакетом D1, а XP, рівень і нагороди щоразу виводить [docs/js/progress.js](docs/js/progress.js), спільний для сервера й сторінки. `GET /api/me/achievements` і `GET /api/me/social/friends/:public_id/achievements`. Збір боїв про прогрес не знає. [ADR-028](DECISIONS.md#adr-028), [ADR-029](DECISIONS.md#adr-029) · [API](project-docs/ME_API.md#get-apimeachievements).

**Запрошення (Phase 08.3, локально).** [invites.js](worker/src/auth/invites.js) створює, вимикає й відкриває особисте посилання (`GET /api/me/invites`, `POST`/`DELETE /api/me/invites/link`, `POST /api/me/invites/open`); доступність та сама, що за кодом друга. Запит із `invite` у `POST /api/me/friend-requests` записує «прийшов за запрошенням» у тій самій транзакції, лише для [нового гравця](project-docs/INVITES_API.md#хто-новий). [ADR-027](DECISIONS.md#adr-027) · [API](project-docs/INVITES_API.md). Сторінки запрошення ще немає (08.4).
