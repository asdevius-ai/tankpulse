# Приватне API власника `/api/me/*` (Phase 05.3)

Статус — COMPLETED на рівні розробки 2026-12-21 (власник погодив). Перевірки на staging — перед остаточним прийманням Phase 05. Код — [me.js](../worker/src/auth/me.js), SQL видимості — [stats.js](../worker/src/stats.js). Модель даних — [EPOCHS_0005](EPOCHS_0005.md). Публічних маршрутів немає (ADR-014). Фронтенду поки немає: візуальна концепція — [DESIGN_05_4](DESIGN_05_4.md), реалізація інтерфейсу — після погодження дизайну.

## Загальні правила

- Працює лише за `USER_CORE=enabled`, `AUTH_SESSIONS=enabled` і точного `APP_ORIGIN` (HTTPS, той самий origin, що й `/api/auth/*`). Інакше 404.
- Потрібна жива сесія (cookie `__Host-tankpulse`). Без неї, з відкликаною, простроченою чи призупиненого користувача — `401 {"error":"login_required"}`.
- Зміни (`PATCH`) додатково вимагають точний заголовок `Origin` і `X-CSRF-Token` сесії (`GET /api/auth/session`), інакше `403 {"error":"forbidden"}`. Тіло — JSON-об’єкт ≤ 4096 символів із `Content-Type: application/json`.
- Кожна відповідь — `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, без CORS. Помилки мають форму `{"error":"<код>"}` без SQL, імен чи id інших користувачів.
- Гру задає параметр `game` — `account_id` EU (ціле 1…2^53−1). Він лише селектор: запит виконується, лише якщо гра **зараз** прив’язана до користувача сесії, перевірка входить у той самий SQL-оператор. Чужа, відсутня й відв’язана гра дають однакову `404 {"error":"not_found"}`. Неправильний формат — `400 bad_request`.
- Усі запити SQL параметризовані. Невідомий метод — 405, невідомий шлях — 404.
- Ліміти: читання — 120 за хвилину на користувача в межах ізолята (найкращі зусилля, `429 rate_limited`), без запису в D1. Зміни — 30 за 15 хвилин на користувача (лічильник D1, спільний для профілю й приватності).
- Користувач бачить лише дані, описані в [матриці доступу](EPOCHS_0005.md#матриця-доступу-apime-053). Приховані рядки не потрапляють у списки, суми, середні, лічильники, фільтри, курсори, часові межі й повідомлення про помилки.

## Маршрути

| Метод | Шлях | Призначення |
|---|---|---|
| GET | `/api/me/profile` | Власний профіль |
| PATCH | `/api/me/profile` | Зміна `display_name`, `bio`, `avatar` |
| GET | `/api/me/games` | Прив’язані WG-акаунти (без лічильників історії) |
| GET | `/api/me/collection[?counts=1]` | Стан збору по іграх, з лічильниками за запитом |
| GET | `/api/me/stats?game=&n=` або `&from=&to=` | Агрегати власної історії гри |
| GET | `/api/me/battles?game=[&limit=][&cursor=][&tank=]` | Сторінка історії боїв (keyset) |
| GET | `/api/me/battles/{arena}?game=` | Деталі бою (двійкові) |
| GET | `/api/me/privacy` | Налаштування восьми категорій |
| PATCH | `/api/me/privacy` | Зміна рівнів |

### GET /api/me/profile

```json
{"profile":{"display_name":null,"name":"Nick","initials":"NI","bio":"","avatar":{"kind":"initials","id":null},
 "primary_game":{"region":"eu","account_id":123,"nickname":"Nick"},"created_at":1,"updated_at":2}}
```

`name` — `display_name`, інакше нік основної гри, інакше `null`. `initials` — до двох літер імені. `primary_game` — `null`, якщо ігор немає.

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

`scope: tankpulse_history` — власна записана історія TankPulse, не публічні lifetime-показники WG (вони приходять із WG напряму, їх тут немає).

### GET /api/me/battles

`limit` 1…100 (за замовчуванням 50), `tank` — id танка, `cursor` — значення `next` попередньої відповіді.

```json
{"game":123,"items":[{"id":"9f2c…","tank_id":1,"ts":1,"battles":1,"wins":1,"losses":0,"damage":1000,"spotted":0,"frags":0,"def":0,"survived":0,"xp":500,
 "source":"api","verified":true,"arena":null}],"next":"<непрозорий курсор>|null"}
```

Сортування `ts DESC, id DESC`. `id` — непрозорий стабільний ідентифікатор (HMAC, 16 hex), не номер рядка. `arena` заповнене лише якщо читабельна деталь цього бою існує. `verified:false` — BattleSync-запис, який API ще не підтвердив. Курсор запечатаний (AES-GCM із ключем із `AUTH_SECRET`), прив’язаний до користувача, гри й фільтра: чужий, підроблений або від іншого фільтра — `400 bad_request`. Немає «наступної» сторінки — `next: null`.

### GET /api/me/battles/{arena}?game=

`arena` — до 20 цифр. Відповідь — стиснуті байти деталі як є (`application/octet-stream`, браузер розпаковує) лише для бою видимої епохи; інакше `404 not_found`.

### GET /api/me/privacy · PATCH /api/me/privacy

`{"categories":[{"category":"stats","level":"private","allowed":["private","friends"]}, …]}` у фіксованому порядку восьми категорій. PATCH — плоский об’єкт `{"stats":"friends","friends":"private"}`. Невідома категорія чи рівень — `400 bad_request`. Рівень, якого зараз немає (`public` усюди, `friends` для `leaderboard`) — `409 level_unavailable`, і жодна зміна пакета не застосовується. Зараз немає публічних маршрутів і графа друзів, тож налаштування лише зберігаються (Phase 06–07 перевірять їх на читанні).

## Коди помилок

`400 bad_request | invalid_display_name | invalid_bio | invalid_avatar`, `401 login_required`, `403 forbidden`, `404 not_found`, `405 method_not_allowed`, `409 level_unavailable`, `429 rate_limited`, `503 unavailable` (внутрішня помилка без подробиць).
