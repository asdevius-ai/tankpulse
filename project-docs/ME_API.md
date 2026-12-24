# Приватне API власника `/api/me/*` (Phase 05)

Приватний SPA-профіль `#/me/*` використовує ці маршрути. Код — [me.js](../worker/src/auth/me.js), видимість — [stats.js](../worker/src/stats.js), епохи — [EPOCHS_0005](EPOCHS_0005.md). Автоматизована перевірка staging виконана. Остаточне приймання Phase 05 очікує перевірки власником.

Соціальні маршрути 06.1 документовано в [SOCIAL_API](SOCIAL_API.md). Вони відкривають граф друзів і соціальні картки. Що друг бачить у профілі та рейтингу друзів, описано в [RATINGS_API](RATINGS_API.md).

## Загальні правила

- Працює лише за `USER_CORE=enabled`, `AUTH_SESSIONS=enabled` і точного `APP_ORIGIN` (HTTPS, той самий origin, що й `/api/auth/*`). Інакше 404.
- Потрібна жива сесія (cookie `__Host-tankpulse`). Без неї, з відкликаною, простроченою чи призупиненого користувача — `401 {"error":"login_required"}`.
- Зміни (`PATCH`) додатково вимагають точний заголовок `Origin` і `X-CSRF-Token` сесії (`GET /api/auth/session`), інакше `403 {"error":"forbidden"}`. Тіло — JSON-об’єкт ≤ 4096 символів із `Content-Type: application/json`.
- Кожна відповідь — `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, без CORS. Помилки мають форму `{"error":"<код>"}` без SQL, імен чи id інших користувачів.
- Гру задає параметр `game` — `account_id` EU (ціле 1…2^53−1). Він лише селектор: запит виконується, лише якщо гра **зараз** прив’язана до користувача сесії, перевірка входить у той самий SQL-оператор. Чужа, відсутня й відв’язана гра дають однакову `404 {"error":"not_found"}`. Неправильний формат — `400 bad_request`.
- Усі запити SQL параметризовані. Невідомий метод — 405, невідомий шлях — 404.
- Ліміти: читання — 120 за хвилину на користувача в межах ізолята (найкращі зусилля, `429 rate_limited`), без запису в D1. Зміни — 30 за 15 хвилин на користувача (лічильник D1, спільний для профілю й приватності), крім закриття категорій приватності.
- Захист добових квот ([ADR-021](../DECISIONS.md#adr-021)): 600 запитів за хвилину з мережі до звернення в D1, 500 змін на добу, з них 100 відкриттів категорій приватності, 1 млн прочитаних рядків D1 на добу для користувача. Усі відмови однакові — `429 rate_limited`. Читання довгої історії спершу резервує рядки, тому багато паралельних запитів отримують тимчасовий `429`. Добові межі не зупиняють `profile`, `games`, `privacy`, закриття категорій приватності, паузу, зміну пароля, підтвердження особи, вихід і відкликання сесій та ключів.
- GET із `Sec-Fetch-Site: cross-site` або `same-site` — `403 forbidden` до звернення в D1.
- Користувач бачить лише дані, описані в [матриці доступу](EPOCHS_0005.md#матриця-доступу-apime-053). Приховані рядки не потрапляють у списки, суми, середні, лічильники, фільтри, курсори, часові межі й повідомлення про помилки.

## Маршрути

| Метод | Шлях | Призначення |
|---|---|---|
| GET | `/api/me/profile` | Власний профіль |
| PATCH | `/api/me/profile` | Зміна `display_name`, `bio`, `avatar` |
| GET | `/api/me/games` | Прив’язані WG-акаунти (без лічильників історії) |
| GET | `/api/me/collection[?counts=1]` | Стан збору по іграх, з лічильниками за запитом |
| GET | `/api/me/stats?game=&n=` або `&from=&to=` | Агрегати та опційний денний ряд власної історії |
| GET | `/api/me/lifetime?game=` | Останній доступний знімок статистики WG за весь час |
| GET | `/api/me/achievements?game=` | Рівень, нагороди, найкращі бої й тижні власної гри (Phase 09) |
| GET | `/api/me/battles?game=` | Сторінка історії боїв із серверними фільтрами |
| GET | `/api/me/battles/tanks?game=` | Ідентифікатори техніки з видимих записів історії |
| GET | `/api/me/battles/{arena}?game=` | Деталі бою (двійкові) |
| GET | `/api/me/privacy` | Налаштування восьми категорій |
| PATCH | `/api/me/privacy` | Зміна рівнів |

### GET /api/me/profile

```json
{"profile":{"display_name":"Nick","name":"Nick","initials":"NI","bio":"","avatar":{"kind":"initials","id":null},
 "primary_game":{"region":"eu","account_id":123,"nickname":"Nick"},"created_at":1,"updated_at":2}}
```

`name` — `display_name`, інакше нік основної гри, інакше `null`. Цю підстановку бачить лише власник. Для нового профілю `display_name` спочатку дорівнює ніку першого WG-акаунта ([ADR-020](../DECISIONS.md#adr-020)). `initials` — до двох літер імені. `primary_game` — `null`, якщо ігор немає.

### PATCH /api/me/profile

Частковий JSON з ключів `display_name` (рядок або `null`), `bio` (рядок), `avatar` (`{"kind":"initials"}` або `{"kind":"builtin","id":1..16}`). Інші ключі й порожній об’єкт — `400 bad_request`. Відповідь — той самий об’єкт, що в GET.

- Ім’я: NFC, обрізання пробілів, порожнє значення скидає на `null`, ≤ 32 символи (кодові точки), без `<`, `>`, керувальних і форматних символів (нульова ширина, bidi), інакше `400 invalid_display_name`.
- Опис: NFC, `\r\n` → `\n`, ≤ 280 символів, дозволені переноси рядків, без `<`, `>`, керувальних (крім `\n`), bidi-керування, `U+2028/2029`, інакше `400 invalid_bio`.
- Аватар: інший вигляд — `400 invalid_avatar`. Завантаження й хендл не підтримуються.
- Запис пишеться разом із записом аудиту `profile_update` в одному пакеті.

### GET /api/me/games

`{"games":[…]}` — ті ж поля, що й `games` у `/api/auth/me` (`account_id`, `slot`, `is_primary`, `nickname`, `wg_login`, `tracking`, `paused_at`, `pause_reason`, `baseline_at`, `last_battle_time`, `tokens[]`), без `rec_battles`. `last_battle_time` — публічне значення WG.

### GET /api/me/collection

`{"games":[{"account_id","nickname","is_primary","tracking","paused_at","pause_reason","baseline_at","wg_last_battle_time","keys_active"}]}`. `tracking` — `collecting|starting|paused|stopped`. З `?counts=1` кожна гра має `recorded: {battles, records, first_ts, last_ts}` — лише з видимих підтверджених записів. Лічильники сканують усю видиму історію гри, тому вони не за замовчуванням. Будь-яке інше значення `counts` — `400`.

### GET /api/me/stats

Параметри: `game` (обов’язковий), `n` — остання кількість боїв 1…5000 (за замовчуванням 100), або `from`/`to` — період у секундах Unix. Формули ті ж, що в публічному `/api/aggregate`, WN8 рахує клієнт.

```json
{"game":{"account_id":123,"nickname":"Nick"},"scope":"tankpulse_history","mode":{"type":"last","n":100},
 "battles":42,"single":40,"boundary":0,"tanks":[{"tank_id":1,"battles":42,"wins":..,"damage":..,"first_ts":..,"last_ts":..,"single":40,"boundary":0}]}
```

`scope: tankpulse_history` охоплює доступну записану історію TankPulse. Опційний `tank` фільтрує вибірку до агрегації. Період — `[from, to)`. `daily=1` доступний для періоду до 91 доби й додає `daily` з агрегатами за танком і добою UTC. Понад 2 500 комірок `daily` дорівнює `null`, таблиця агрегатів доступна. WN8 розраховує клієнт через чинний `wn8.js`.

### GET /api/me/lifetime

`scope: wg_lifetime_snapshot`, `tanks[]` — останні доступні кумулятивні випадкові бої з `tank_snapshots`. Порожній масив означає відсутність знімка. Маршрут використовує наявний знімок без додаткового виклику WG. Оновлення залежить від стану збору.

### GET /api/me/achievements

Прогрес власної гри ([ADR-028](../DECISIONS.md#adr-028)). Приймає лише `game`.

```json
{"game":123,"stale":false,"xp":4210,"level":3,
 "badges":[{"code":"battles","value":38,"tier":1,"reached":[1797811200]}],
 "weeks":[{"week":1797811200,"battles":38,"xp":4210}],
 "records":{"damage":{"value":4120,"tank_id":1,"week":1797811200},"frags":null,"spotted":null,"xp":null}}
```

- Рахуються лише підтверджені бої з того самого набору, що в `/api/me/stats`. Бої в очікуванні та непідтверджені не дають нічого. Правила — один файл [progress.js](../docs/js/progress.js) для сервера й сторінки.
- `badges` — завжди сім: `battles`, `wins`, `damage`, `frags`, `spotted`, `survived`, `def`. `tier` 0…6, `reached` — тижні, у які пройдено кожен ступінь.
- `week` — понеділок 00:00 UTC у секундах. Тижнів без боїв у списку немає.
- `records` — найкращі окремі бої, записані після прив'язки. Без такого бою — `null`.
- `stale: true` — на перерахунок не вистачило місця в бюджеті читань, числа попередні. Якщо попередніх немає — `429 rate_limited`. Вичерпаний денний бюджет закриває цей маршрут так само, як інші читання.
- Читання може оновити готові тижневі суми `game_progress` і `progress_weeks`. Вони лише повторюють бої, їх можна видалити й порахувати знову.

### GET /api/me/battles

`limit` 1…100 (за замовчуванням 50), `tank` — id танка, `from` включно, `to` виключно, Unix-секунди. `result` — `all|win|loss|draw`, окремий результат застосовано лише до одиночних записів. `source` — `all|api|mod`. `sort` — `recent|oldest|damage` (сума шкоди в записі). `cursor` — значення `next` попередньої відповіді.

```json
{"game":123,"items":[{"id":"9f2c…","tank_id":1,"ts":1,"battles":1,"wins":1,"losses":0,"damage":1000,"spotted":0,"frags":0,"def":0,"survived":0,"xp":500,
 "source":"api","verified":true,"arena":null}],"next":"<непрозорий курсор>|null"}
```

Сортування за замовчуванням `ts DESC, id DESC`. Для іншого порядку останнім ключем теж є id у тому самому напрямку. `id` у відповіді — непрозорий стабільний HMAC (16 hex). `arena` заповнене лише для читабельної деталі. Підтверджені бої BattleSync, записані до першої прив’язки, входять в історію, статистику й лічильники з `arena: null` ([ADR-024](../DECISIONS.md#adr-024)). `verified:false` — BattleSync-запис в очікуванні підтвердження. Курсор запечатаний (AES-GCM із ключем із `AUTH_SECRET`) і прив’язаний до користувача, гри, фільтрів і порядку. Невідповідний курсор дає `400 bad_request`. З 07.5 усі курсори мають однакову довжину. Після оновлення контракту старий курсор потребує почати з першої сторінки. `next: null` означає кінець вибірки.

`/api/me/battles/tanks` повертає `{"tanks":[…]}` за тими ж правилами видимості, включно з доступними записами BattleSync, що очікують підтвердження.

### GET /api/me/battles/{arena}?game=

`arena` — до 20 цифр. Відповідь — стиснуті байти деталі як є (`application/octet-stream`, браузер розпаковує) лише для бою видимої епохи; інакше `404 not_found`.

### GET /api/me/privacy · PATCH /api/me/privacy

`{"categories":[{"category":"stats","level":"private","allowed":["private","friends"]}, …]}` у фіксованому порядку восьми категорій. PATCH — плоский об’єкт `{"stats":"friends","friends":"private"}`. Невідома категорія чи рівень — `400 bad_request`. Рівень, якого зараз немає (`public` усюди, крім `leaderboard`, і `friends` для `battle_details` і `leaderboard`) — `409 level_unavailable`, і жодна зміна пакета не застосовується. Рівень `friends` приймають лише `profile`, `games`, `stats`, `battles` (з 07.5), `friends` і `achievements` (з 09.1): саме їх друг уже може прочитати, і діє рівень з наступного запиту ([RATINGS_API](RATINGS_API.md)). Перелік — `FRIEND_CATEGORIES` в `worker/src/access.js`. Міграція 0008 один раз скидає всі рівні на `private`, 0010 — рівень `achievements`, новий профіль теж починає з `private` в усіх категоріях.

**Участь у загальному рейтингу** — `leaderboard`: `public` або `private`. Стан після запиту перевіряє та сама команда SQL, що його записує:

Запит | Результат
---|---
`{leaderboard: public}`, статистика відкрита, ім'я є | участь увімкнено
`{stats: friends, leaderboard: public}`, ім'я є | обидві категорії одним пакетом
`{leaderboard: public}` із закритою статистикою або разом зі `stats: private` | `409 stats_required`, нічого не записано
`{leaderboard: public}` без імені профілю | `409 profile_name_required`, нічого не записано
`{stats: private}` | статистику закрито, `leaderboard` теж стає `private`

`PATCH /api/me/profile` з порожнім `display_name` у тому самому пакеті ставить `leaderboard = private`. Ні нове ім'я, ні нік, який заповнює порожнє ім'я під час прив'язки, ні повторне відкриття статистики участі не повертають. Згода належить людині: відв'язка чи інший основний акаунт її не скасовує, але без прив'язаного акаунта рядка в таблиці немає.

`allowed` — це рівні, які пропонує форма налаштувань. Для `leaderboard` там лише `private`, хоча PATCH приймає `public`: участь вмикає окрема кнопка з текстом згоди в рейтингу (`#/me/ratings/all`), а форма, також стара з кешу, не може ввімкнути її випадково. Коли людина бере участь, `level` дорівнює `public`: форма сама додає до рядка вибраний рівень «Усі», а «Лише я» участь скасовує.

Закриття категорій не обмежує жоден ліміт. Відкриття й участь рахують `profile:user`, `daily:user` і `privacy_open:user`. Пакет, де є і відкриття, і закриття, рахується як відкриття.

## Коди помилок

`400 bad_request | invalid_display_name | invalid_bio | invalid_avatar`, `401 login_required`, `403 forbidden`, `404 not_found`, `405 method_not_allowed`, `409 level_unavailable | stats_required | profile_name_required`, `429 rate_limited`, `503 unavailable` (внутрішня помилка без подробиць).
