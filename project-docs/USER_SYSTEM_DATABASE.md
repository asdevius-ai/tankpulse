# Дані TankPulse

Phase 05 додає [міграцію 0006](../worker/migrations/0006_reauthentication.sql). `sessions.reauth_at` оновлюється після перевіреного доказу. До першої повторної автентифікації свіжість відповідає `issued_at`. Таблиця `reauth_attempts` тримає хешовані прив’язки одноразової OAuth-спроби до користувача, сімейства сесії та конкретної AuthIdentity. Строк спроби — 10 хвилин. Успішна ротація зберігає абсолютний строк сесії й робить попередній cookie недійсним.

## CONFIRMED — схема репозиторію

[worker/schema.sql](../worker/schema.sql) у 11176d6 — один файл створення таблиць та індексів IF NOT EXISTS. На момент аудиту версійних SQL-міграцій не було. Повтор CREATE не додає поля наявної таблиці. UNKNOWN — фактична схема production, обсяг, сироти, виконані зміни.

У переліку без позначки тип INTEGER, T означає TEXT, B — BLOB, ? допускає NULL, = задає default. Спільні лічильники S — battles, wins, losses, damage, spotted, frags, def, survived, xp. Час боїв і опитувань у секундах Unix за [poll.js](../worker/src/poll.js).

Таблиця | Колонки й ключі
---|---
players | account_id PK, nickname T, active=1, random_battles?, last_battle_time?, pending_since?, baseline_at?, last_record_at?, rec_battles=0, rec_single=0, rec_records=0, mod_token_hash T?, mod_last_seen?, added_at
tank_snapshots | account_id, tank_id, S. PK(account_id,tank_id), WITHOUT ROWID
records | id PK AUTOINCREMENT, account_id, tank_id, ts, S, acct_seen_at?, detected_at, source T=api, arena_unique_id T?, status T=final
events | id PK AUTOINCREMENT, ts, account_id?, kind T, detail T?
meta | key TEXT PRIMARY KEY без явного NOT NULL, value T?
mod_battles | id PK AUTOINCREMENT, arena_unique_id T, account_id, ts, bonus_type?, tank_id?, received_at, mod_version T?, schema_version?, summary T (JSON), detail B? (zlib)
mod_match | mod_id, api_id без оголошеного PK

Явних FK немає. account_id логічно з’єднує players зі знімками, записами, модом та подіями. mod_match тимчасово містить два records.id в одному batch, без посилання на mod_battles.id. meta зберігає last_poll. nickname може змінюватися. Лічильники players прискорюють читання, один records може містити кілька боїв.

- records_acc_ts(account_id,ts DESC,id DESC) підтримує курсор. records_pending(account_id) лише для pending. Унікальний records_arena(arena_unique_id,account_id) діє за ненульової арени.
- mod_battles_key унікальний за (arena_unique_id,account_id), mod_battles_acc_ts за (account_id,ts DESC) та mod_battles_acc_received за (account_id,received_at) неунікальні. Ключ арени лишається текстовим.

## Ядро за ADR-004

CONFIRMED локально і на окремій staging D1 — [0001](../worker/migrations/0001_user_core.sql) і [userStore](../worker/src/users.js). Перші три таблиці STRICT. У auth_identities додаткове поле wg_account_id INTEGER для WG разом із user_id і namespace посилається на UNIQUE(user_id,region,account_id) у game_accounts. Видалення гри з чинним або вимкненим WG-входом заблоковано. Зміна ключів і втрата останнього входу заборонені тригерами. Сервіс використовує trim і нижній регістр для email, без об’єднання за адресою. Підтвердження доказу, перевірка формату хешу й авторизація виклику залишаються обов’язком фази 03. Виконувати всі statements одним DB.batch. Не передавати дані запиту напряму.

Решта таблиць і майбутні операції нижче — PROPOSED. Типи як вище, усі PK явно NOT NULL. Внутрішні id генерує сервер. Зовнішні ключі з RESTRICT, видалення залежних даних явне. Перевіряти FK на тестовій D1. Час UTC в секундах.

Таблиця | Поля | Обмеження та індекси
---|---|---
users | id T PK, public_id T, status T, created_at, updated_at, version | UNIQUE(public_id), status з pending, active, suspended, deleting. version для умовних змін
auth_identities | id T PK, user_id T FK users.id, provider T, namespace T, subject T, verified_at, created_at, disabled_at?, password_hash T? | UNIQUE(provider,namespace,subject), індекс (user_id,disabled_at). CHECK допустимих провайдерів і формату, хеш потрібен лише для email
game_accounts | id T PK, user_id T FK users.id, region T, account_id, slot, is_primary=0, tracked_account_id FK players.account_id, verified_at, created_at | UNIQUE(region,account_id), UNIQUE(user_id,slot), UNIQUE(tracked_account_id), частковий UNIQUE(user_id) для is_primary=1
sessions | id_hash T PK, family T UNIQUE, user_id T FK users.id, issued_at, last_seen_at, expires_at, revoked_at? | (user_id,revoked_at), (expires_at), expires_at більше issued_at
auth_attempts | id_hash T PK, user_id T? FK users.id, purpose T, provider T, browser_hash T, nonce_hash T?, expires_at, used_at? | (expires_at), одноразове погашення, для link потрібен user_id
audit_logs | id T PK, actor_id T? FK users.id, action T, target_ref T?, outcome T, created_at | (actor_id,created_at), (created_at), знеособити перед видаленням

CONFIRMED локально — [0002](../worker/migrations/0002_sessions.sql) після 0001. Час у секундах Unix. Випадковий family зберігається при заміні хешу й дозволяє завершити вже авторизований вихід під час ротації. Зміна статусу на неактивний відкликає всі сесії тригером. Видалення користувача каскадно прибирає сесії.

CONFIRMED локально і на staging D1 — [0003](../worker/migrations/0003_auth.sql). auth_attempts зберігає лише SHA-256 від секрету в листі, browser-cookie або state, мету, провайдера, user_id для link, link_email і reset та нормалізовану пошту для email-спроб. Погашення — один UPDATE з used_at IS NULL і строком дії. Унікальний частковий індекс за browser_hash. auth_limits — фіксовані вікна з HMAC-ключем дії та виміру, один запис на перевірку. audit_logs без пошти, токенів, паролів і сирих IP, лише 16 символів HMAC від IP. Тригер на зміну password_hash відкликає всі сесії користувача. Очищення прострочених спроб, вікон і сесій виконується порціями по 50 на маршрутах початку входу, бо cron автентифікації немає.

CONFIRMED локально і на staging D1 — [0004](../worker/migrations/0004_game_accounts.sql) (ADR-011, ADR-012).

Таблиця | Поля | Обмеження та індекси
---|---|---
player_state | account_id PK FK players RESTRICT, protected_at, paused_at?, pause_reason? (manual, unlinked), paused_by? FK users SET NULL | paused_at і pause_reason разом, частковий індекс на паузі. Рядок створюється при першій прив’язці й не видаляється
battlesync_tokens | id T PK, game_id FK game_accounts CASCADE, token_hash T UNIQUE (64 символи), created_at, last_used_at?, revoked_at? | (game_id, revoked_at), тригер ліміту двох живих ключів, ключові поля незмінні
write_guards | ok INTEGER CHECK ok=1, STRICT | Завжди порожня. Невдалий INSERT відкочує транзакцію опитування

Тригери. link_game після вставки гри створює player_state, знімає системну паузу або чужу паузу з новим базовим знімком, вмикає players.active і ставить is_primary, якщо основної немає. unlink_game після видалення гри піднімає гру з найменшим слотом, якщо видалили основну, і ставить системну паузу unlinked, коли ручної немає. keep_primary забороняє зняти основну позначку без заміни. Старий тригер activate_tracker видалено, бо він скидав паузу. Заповнення — player_state для наявних ігор і is_primary найменшому слоту користувача без основної. Тепер правило — рівно одна основна гра, якщо ігри є (заміняє «нуль основних допустимий» у пункті 4 нижче). Гарантія guard реалізована тригерами й write_guards, а не batch_guards з changes().

CONFIRMED локально — [0008](../worker/migrations/0008_ratings.sql) (ADR-022, ADR-023, ADR-024).

Таблиця | Поля | Обмеження та індекси
---|---|---
game_ratings | account_id PK, game_id T FK game_accounts CASCADE, rev=1, stale=1, edition T='', day=0, d7_first?, d30_first?, last_ts?, далі для d7, d30 і b100 REAL?: battles, wins, damage, spotted, frags, def, survived, xp, wn8 | UNIQUE(game_id), CHECK stale 0 або 1, STRICT. Готові суми, які завжди можна порахувати знову

Тригер rating_stale після кожної зміни players.rec_records ставить stale = 1 і збільшує rev, також для вже застарілого рядка. Запис перерахунку приймається лише з тим rev і game_id, які він прочитав. Частковий індекс privacy_board — учасники загального рейтингу. user_defaults створює всі вісім категорій приватності з рівнем private, так само як DEFAULT_LEVELS у коді. Рядки рахує [ratings.js](../worker/src/ratings.js), там же правило, коли рядок чинний.

CONFIRMED на staging 2026-12-24 — [0009](../worker/migrations/0009_notifications.sql) (ADR-025, ADR-027). Таблиці notifications і notification_settings описано в [API сповіщень](NOTIFICATIONS_API.md). Запрошення: invite_links (user_id PK, code UNIQUE з 22 символів; рядок означає ввімкнене посилання), invite_joins (joined_id PK, inviter_id, індекс за inviter_id; людина приходить за запрошенням один раз), invite_addresses (address_hash PK — HMAC адреси, sent_at, blocked_at — відмова без строку; пише [letters.js](../worker/src/auth/letters.js), 08.6). `notifications.mailed_at` і `notification_settings.unsubscribe_token` — для листів 08.5; міграцію 0009 не змінено. Посилання на users каскадні, проте користувач із прив'язкою чи історією гри не видаляється, тож число приєднаних не спадає ([API запрошень](INVITES_API.md#видалення)).

CONFIRMED на staging 2026-12-24 — [0010](../worker/migrations/0010_progress.sql) (ADR-028, ADR-029). Відкат — [0010_down](../worker/rollback/0010_down.sql), спершу Worker.

Таблиця | Поля | Обмеження та індекси
---|---|---
game_progress | account_id PK, game_id T FK game_accounts CASCADE, rules=0, settled=0, full_at=0, battles=0, seen_battles=0, seen_records=0, seen_single=0, seen_mod? | UNIQUE(game_id), STRICT. З яких лічильників players пораховано тижні
progress_weeks | game_id T FK game_progress CASCADE, week, battles, wins, damage, spotted, frags, def, survived, xp, best_damage?, best_frags?, best_spotted?, best_xp? | PK(game_id,week), WITHOUT ROWID, STRICT. best_* = значення × 2²⁴ + tank_id

Обидві лише повторюють records, їх можна видалити й порахувати знову. Тригерів і нових полів у records та players немає. Міграція повертає рівень категорії achievements до private.

Очищення auth_attempts з Phase 04 прибирає також використані email-спроби, а не лише прострочені, тож пошта в subject живе не довше строку дії посилання або до першого використання плюс наступного початку входу. PROPOSED — шифрувати subject ключем, виведеним із секрету в листі, щоб відкрита пошта взагалі не лежала в D1. Не реалізовано, бо пов’язано з ADR-009.

Перші три таблиці — межа 02. Сесії та спроби потрібні у 03, журнал вводити до перших привілейованих дій. Не зберігати непідтверджені ідентичності в auth_identities. Для email namespace фіксований local, subject — адреса за єдиним правилом нормалізації без провайдерних скорочень. Google — канонічний перевірений issuer і sub, WG — регіон і канонічний десятковий account_id. Не використовувати нік або Google email як ключ. Унікальність охоплює й вимкнені записи до явного звільнення.

### Власність та конкурентність

1. CHECK slot IN (1,2), is_primary IN (0,1), account_id > 0, region з дозволеного списку (спочатку eu). Не покладатися на типізацію вводу SQLite, перевіряти цілі числа й безпечний діапазон JS. Заповнений tracked_account_id дозволений лише для eu і дорівнює account_id. Для підтвердженої EU-прив’язки потрібен наявний або створений у пакеті players. Нові регіони потребують окремої стратегії ключів статистики.
2. У [D1 batch](https://developers.cloudflare.com/d1/worker-api/d1-database/) помилка операції скасовує пакет. В одному пакеті виконати перевірку й погашення спроби, перевірку власника обох ключів, створення за потреби, вибір вільного слота, активацію трекера, прив’язку й аудит. Для WG перевіряти також канонічний ключ іншої таблиці при кожній зміні. Не використовувати replace або перезапис власника. Два паралельні запити на один ключ серіалізуються записом і UNIQUE.
3. Нуль змінених рядків не є помилкою SQL. Запропонований захист для умовних дій — одразу після умовного запису вставляти в службову таблицю batch_guards(request_id T PK, ok INTEGER NOT NULL CHECK ok=1) результат changes() для рівно одного очікуваного рядка й прибирати запис у тому ж пакеті. Перевірити семантику changes() між statements на реальній тестовій D1 до використання. Альтернатива — тригери з RAISE(ABORT) на порушення інваріанта. Без перевіреної атомарності не випускати. Зовнішній виклик провайдера виконати до пакета.
4. Перемикання primary у пакеті спершу знімає стару позначку, потім умовно встановлює нову лише власнику із захистом від порожнього результату. Нуль основних допустимий. Для видалення identity перевіряти інший дієвий вхід у самій операції включно з disabled_at і станом користувача. Тестувати два одночасні видалення. Від’єднання не видаляє players. Після конфлікту перечитати авторитетний стан, повтор того самого наміру не створює дубль, інший власник отримує нейтральну відмову.

### ER цільового ядра

```mermaid
erDiagram
  USERS ||--o{ AUTH_IDENTITIES : authenticates
  USERS ||--o{ GAME_ACCOUNTS : owns
  USERS ||--o{ SESSIONS : opens
  USERS o|--o{ AUTH_ATTEMPTS : initiates
  USERS o|--o{ AUDIT_LOGS : acts
  PLAYERS ||--o| GAME_ACCOUNTS : maps
  PLAYERS ||..o{ RECORDS : tracks
  PLAYERS ||..o{ TANK_SNAPSHOTS : snapshots
  PLAYERS ||..o{ MOD_BATTLES : receives
```

Пунктир показує логічні зв’язки чинних даних, відповідність фактичних рядків ще треба перевірити. Межа двох акаунтів задається слотами. Активний User мусить мати принаймні один придатний вхід.

### Майбутні модулі та відкриті питання

Профіль 1:1 за user_id. За [ADR-018](../DECISIONS.md#adr-018) одна таблиця `friendships` зберігає пару і стан `pending`, `accepted` або `declined`. `user_blocks` зберігає напрямлений блок, `user_social_settings` — налаштування пошуку, політику запитів та код. Схему [0007](../worker/migrations/0007_social.sql) перевірено локально. Сповіщення — таблиці [0009](../worker/migrations/0009_notifications.sql) нижче, для нагород і платежів — унікальний ключ джерела події. Деталі у [специфікації](USER_SYSTEM_ARCHITECTURE.md).

CONFIRMED на staging 2026-12-24 — [0009](../worker/migrations/0009_notifications.sql) (ADR-025, Phase 08.1). Відкат — [0009_down](../worker/rollback/0009_down.sql), спершу Worker. Таблиці `invite_*` читає й пише лише код запрошень (08.3, 08.6).

Таблиця | Поля | Обмеження та індекси
---|---|---
notifications | user_id FK, kind T, actor_id FK, raised_at, read_at?, mailed_at? | PK (user_id,kind,actor_id), WITHOUT ROWID, user_id ≠ actor_id. Лише id та час
notification_settings | user_id PK FK, requests, accepted, joined (off, site, mail), unsubscribe_token UNIQUE, updated_at | Без рядка — усе site
invite_links | user_id PK FK, code UNIQUE (22 символи), created_at | Рядок означає, що посилання ввімкнене
invite_joins | joined_id PK FK, inviter_id FK, created_at | Індекс за inviter_id
invite_addresses | address_hash PK (64), sent_at?, blocked_at? | Хоча б один із часів, частковий індекс за sent_at

Тригери `notify_request_insert`, `notify_request_update`, `notify_answer` на `friendships` пишуть сповіщення в транзакції події, `notification_bounds` тримає 100 рядків за 90 днів, `notification_mail_off` прибирає згоду на листи разом з останньою поштою.

## EU та сумісність із players

ACCEPTED за ADR-004–006. У [схемі](../worker/schema.sql) players.account_id — єдиний числовий PK без region. [wg.js](../worker/src/wg.js) за замовчуванням працює з EU. Модель сумісна з EU після перевірки походження рядків. Не можна додати гравця з тим самим числом в іншому регіоні без [міграції ключів](USER_SYSTEM_MIGRATION.md). UNIQUE(region,account_id) потрібен вже у 02. UNIQUE(user_id,slot) не включає region, тому обидва слоти спільні навіть після розширення. Інші регіони наразі відхиляти.

CONFIRMED локально — players створюється з перевіреним nickname, added_at і порожньою базою лише за відсутності. AFTER INSERT на game_accounts вмикає active. Повтор тієї самої гри пропускає вставку й зберігає паузу. Відсутність слота дає NULL і скасовує пакет через NOT NULL. PROPOSED — пауза й відновлення змінюють active за ключем із перевіркою власника. Узгодити адміністративні зміни зі станом паузи. active не є дозволом читання.

ACCEPTED за ADR-008 — початковий доступ Private для всіх раніше невизначених категорій, включно з іграми, загальною статистикою до згоди, деталями бою й досягненнями. Явні винятки див. у [матриці](USER_SYSTEM_ARCHITECTURE.md). До реалізації перевірок на сервері прив’язки закриті.

PROPOSED — зберігати окремі налаштування профілю за user_id і статистики за стабільним ключем гравця, щоб unlink не обнуляв захист. На кожну пару об’єкт і категорія один запис, значення з Public, Friends Only, Private. Для opt-in і публікації статистики зберігати окремі підтвердження та відкликання з часом. Не виводити згоду з active. Не переносити згоду новому власнику. Строки зберігання окремі від цих записів. Див. [матрицю](USER_SYSTEM_ARCHITECTURE.md).

OPEN QUESTION — коли звільняти зовнішній ключ після видалення, як обробляти приріст лічильників за час паузи? CONFIRMED на staging — відхилений пакет через зайнятий слот не створив гравця чи identity, паралельні зміни залишили одного власника й один дієвий вхід. UNKNOWN — семантика changes() у майбутніх умовних пакетах.
