# Phase 08. Сповіщення та запрошення — план

Стан: PROPOSED, 2026-12-24. Підфаза 08.0: план і [прототип](../design/phase-08/README.md). Підфаза 08.1 (міграція 0009, сповіщення й налаштування на сервері, [опис API](NOTIFICATIONS_API.md)) і 08.2 (дзвоник, екран, картка налаштувань, шапка) реалізовані локально; 08.3 (посилання й «прийшов за запрошенням» на сервері, [опис API](INVITES_API.md)) і 08.4 (блок запрошення та сторінка, [поведінка](INVITES_API.md#інтерфейс-084)) — так само; 08.5 і 08.6 (листи сповіщень, відписка, запрошення листом) — реалізовані локально й вимкнені, [як увімкнути](LETTERS_CHECKLIST.md). Зміни після перегляду плану внесені в таблиці, SQL і маршрути нижче. Рішення без власника зібрано в [розділі 13](#13-рішення-ухвалені-без-власника), кожне можна повернути.

Позначки: CONFIRMED — перевірено в коді чи виміряно локально, PROPOSED — пропозиція, UNKNOWN — не перевірено.

## 1. Обсяг

**Входить.** Три події: запит у друзі, прийнятий запит, гравець прийшов за вашим запрошенням. Екран сповіщень, лічильник, прочитані й непрочитані, налаштування за видами. Листи зі сповіщеннями та відписка, посилання-запрошення, запрошення листом. Обидва види листів ця фаза пише, але лишає вимкненими.

**Не входить.** Push, таймери й фонове опитування. Події про бої, рейтинги й досягнення (Phase 09 додасть свій вид без зміни таблиці). Нагороди за запрошення. Миттєва дружба. Зведені листи.

**Мовчать завжди.** Відхилення, скасування, видалення з друзів, блокування, вихід чи деактивація профілю. Інша сторона не отримує ні сповіщення, ні окремої ознаки.

## 2. Правила сповіщень

Один рядок на трійку (отримувач, вид, інша людина). Його пишуть тригери `friendships` у тій самій транзакції, що й подію. Рядок містить лише id та час. Ім'я, аватар і стан читаються наживо.

Рядок **видно**, коли виконано все: вид увімкнено на сайті, йому менше 90 днів, інша людина активна, а дружба зараз у відповідному стані й напрямку. Для запиту це `pending` від тієї людини, для «прийнято» — `accepted` на запит отримувача. Список, лічильник і позначка «переглянуто» беруть ту саму умову, окремого числа ніде немає.

Рядок не видаляється, коли подію забрали: він прихований і пам'ятає, коли людину востаннє турбували. Та сама пара піднімає сповіщення про запит **не частіше ніж раз на 30 днів**. Виняток один і одноразовий: перше натискання «Запит за запрошенням», коли звичайний запит уже забрано чи відхилено.

| Перехід | Що стається з рядком | Що бачить інша сторона |
|---|---|---|
| Новий запит | Новий непрочитаний рядок в отримувача | +1 на дзвонику |
| Повтор того самого запиту | Нічого | Нічого |
| Скасовано | Рядок лишається, але прихований | Запит зник |
| Знову запит до 30 днів, також після відхилення | Рядок без змін: якщо був прочитаний, лишається прочитаним | Запит у списку й біля «Друзі», дзвоник мовчить |
| Знову запит після 30 днів | Той самий рядок знову непрочитаний | +1 на дзвонику |
| Відхилено | Рядок отримувача прочитаний і прихований | Сповіщення немає. Запит зникає з вихідних, як після блокування |
| Прийнято | Запит прочитаний, у відправника новий рядок «прийнято» | +1 у відправника |
| Зустрічний запит, тобто взаємна згода | Те саме, що «прийнято»: повідомлення отримує перший відправник | +1 у першого |
| Видалено з друзів | «Прийнято» приховане | Друг зник зі списку, як і тепер |
| Запит після видалення | За правилом 30 днів. Старе «прийнято» не оживає | Як «знову запит» |
| Заблоковано | Так само, як скасовано або видалено | Не відрізняється від них |
| Профіль неактивний | Рядки приховані, після повернення знову видимі | Не відрізняється від скасування |
| «Запит за запрошенням», коли власний звичайний запит ще чекає | Нічого: приєднання не записується | Нічого |
| «Запит за запрошенням», коли чекає запит запрошувача | Дружба одразу, приєднання записується (число росте), запрошувач отримує одне «прийнято» | +1 у запрошувача |
| Вид увімкнено знову (`off` → `site` чи `mail`) | Наявні рядки цього виду стають прочитаними тим самим пакетом | Старе не повертається як нове, запити, що чекають, рахуються біля «Друзі» |

Час у списку — час поточного запиту або згоди, а не першого сповіщення. Інакше стара дата видала б, що запит уже скасовували.

CONFIRMED: усі рядки таблиці перевірено локально через справжні маршрути Worker.

**Межі.** До 100 найновіших рядків на людину, старші за 90 днів прибирає тригер під час додавання нового. Cron не потрібен.

Чому тригер, а не batch — [ADR-025](../DECISIONS.md#adr-025).

## 3. Лічильники

Один запит — в одному лічильнику.

- **Дзвоник** — непрочитані видимі сповіщення (`unread`).
- **«Друзі» в меню та крапка біля «Акаунт»** — запити, що чекають відповіді й уже не нові (`waiting` = усі вхідні мінус непрочитані видимі рядки `friend_request` та `invite_joined`; `friend_accepted` не віднімається).

Новий запит спершу на дзвонику. Після перегляду він переходить до «Друзі» й лишається там до відповіді. Якщо вид «Запити» вимкнено, усі запити рахуються біля «Друзі», тож жоден не губиться. Внутрішня вкладка «Запити» показує розмір списку, як тепер. Поле `incoming` зберігає старий зміст для сторінок зі старим кодом.

Запити, які вже чекали до міграції, не стають новими: вони рахуються біля «Друзі».

Оновлення — разом із `/api/me/social/summary` під час переходів і повернення на вкладку, як тепер.

## 4. Запрошення

**Посилання** `/#/invite/<код>`, 128 випадкових біт, спочатку вимкнене. Заміна й вимкнення назавжди вбивають старий код. Код стоїть після `#`, тому не потрапляє в журнали серверів.

1. **До входу** сторінка однакова для будь-якого коду, без імені й без запиту до сервера. Код чекає в `sessionStorage` і переживає вхід через Google чи Wargaming. Після реєстрації поштою в іншій вкладці посилання треба відкрити ще раз. Код чекає 30 хвилин і лише на шляху до входу ([решта правил](INVITES_API.md#інтерфейс-084)).
2. **Після входу** видно соціальну картку й кнопки. Запит звичайний, з усіма чинними межами, його ще мають прийняти.
3. **Не діє** — 404 для хибного, заміненого чи вимкненого коду, неактивного профілю та `discoverability = hidden`. Це точно ті випадки, коли 404 дає пошук за кодом друга. При `request_policy = nobody` картка відкривається, а запит дістає звичайну відмову `request_unavailable`. Окремий 404 тут виказав би блокування: хто бачить картку й дістає відмову, знав би, що справа не в налаштуванні. Самому запрошувачу блок показує обидві причини. Власне посилання відкривається карткою `self` без кнопки запрошення (приховане — 404, як і власний код). Обрізаний код дає той самий 404.

**«Прийшли за запрошенням».** Запрошувач дізнається про це лише після натискання «Запит за запрошенням». Поруч є «Лише запит у друзі». Натискання дає **одне** сповіщення: `invite_joined` замінює `friend_request`. Відмова не записує нічого. Спершу діє звичайне рішення про запит: будь-яка його відмова лишається відповіддю, а `not_new`, `game_required` і `invite_unavailable` можливі лише там, де запит створився чи прийнявся б ([порядок](INVITES_API.md#запит-за-запрошенням)).

Новим вважається той, хто виконав усе: профілю до 14 днів, він молодший за профіль запрошувача, ще не приходив за запрошенням, має WG-акаунт, який не належав іншому профілю TankPulse. Старий профіль і перенесений WG-акаунт числа не збільшують, другий власний WG-акаунт може. Нагород немає. Число не спадає після блокування чи видалення з друзів, інакше стало б ознакою.

**Листом.** «Гравець TankPulse запрошує вас», без імені, з посиланням запрошувача та «Більше не запрошувати».

- Сервер **не перевіряє**, чи адреса зареєстрована. Відповідь завжди `202`, робота йде після неї, тому час однаковий.
- Зберігається лише `HMAC-SHA-256` адреси з ключем `INVITE_KEYS`. Для нього адресу зводять до малих літер, відкидають `+мітку`, для Gmail також крапки.
- Межі в БД: 5 на добу від людини, один лист на адресу за 90 днів від усіх, 15 на добу загалом. Людина дізнається лише про власну.
- Доставка — не більше одного разу. `deliveryAllowed` перевіряється до запису. Якщо після запису Worker зупиниться або Resend відмовить, лист загубиться, а адреса чекатиме 90 днів.
- «Більше не запрошувати» діє без строку. Посилання містить хеш і підпис.

**Ключ** `INVITE_KEYS` — секрети від 32 символів через кому. Перший пише, усі читають. Під час ротації новий ставлять першим, старий лишають. Без старого забудуться відмови під ним.

## 5. Листи зі сповіщеннями

Вимикачі `NOTIFY_MAIL = "enabled"` і `INVITE_MAIL = "enabled"` окремі, спершу відсутні, не залежать від `EMAIL_SIGNUP`. `EMAIL_DELIVERY` і `EMAIL_ALLOWLIST` діють поверх. Черги немає: поки вимкнено, нічого не накопичується.

- Лише на підтверджену пошту входу, найстаршу з кількох. Рівні кожного виду: «Ні», «На сайті» (типово), «І листом».
- Один текст: «У вас нове сповіщення» та посилання. Без імен і виду події.
- До 5 на добу людині, 20 загалом. З 60 листами входу й 15 запрошеннями це 95 зі 100 на добу в Resend Free.
- **Не більше одного разу.** БД атомарно позначає `mailed_at` (лише коли `mailed_at IS NULL OR mailed_at < raised_at`) і рахує межі, потім Worker надсилає. Збій між ними губить лист, сповіщення на сайті лишається.
- Тихий повтор запиту листа не дає.
- Видалення останньої пошти переводить «І листом» у «На сайті». CONFIRMED: Worker видаляє спосіб входу лише через `DELETE`, на нього й стоїть тригер.

**Без пошти** (лише Google чи WG) видно два рівні й підказку про «Безпеку», а поки `EMAIL_SIGNUP` вимкнено — чинний текст «Додати пошту поки не можна». **Вимикач вимкнено** — «Листів поки не надсилаємо».

**Відписка.** Випадковий токен на 256 біт лише вимикає всі листи людини: не входить у профіль і не показує, чий він. `GET` веде на сторінку з кнопкою, `POST` вимикає, на нього ж вказують `List-Unsubscribe` та `List-Unsubscribe-Post`. Працює й з вимкненими вимикачами. Посилання в тексті листа веде одразу на `#/unsubscribe/<токен>`, сторінка надсилає токен у тілі `POST`; лише адреса для кнопки поштової програми має `?t=` і потрапляє в журнал запитів Worker. Невідомий токен правильного формату дістає той самий 200, а сторінка каже «якщо це посилання з нашого листа».

## 6. Модель даних, міграція 0009

CONFIRMED: це [0009_notifications.sql](../worker/migrations/0009_notifications.sql). Up, down, up дає ту саму схему, `quick_check` ok, `foreign_key_check` порожній, об'єкти 0001–0008 не змінюються. Два рядки «Запит за запрошенням» з таблиці розділу 2 нових тригерів не потребують.

```sql
-- Phase 08: notifications, their settings, invitation links and limits of invitation letters.
-- Additive. Rows hold ids only; names are read live. No backfill: a request that is pending
-- when this is applied stays in the counter of incoming requests.

-- One row per recipient, kind and actor. It stays after the event is taken back: hidden, but it
-- remembers when the person was last alerted. New kinds need no change of the table.
CREATE TABLE notifications (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (length(kind) BETWEEN 1 AND 40),
  actor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  raised_at INTEGER NOT NULL,
  read_at INTEGER,
  mailed_at INTEGER,
  PRIMARY KEY (user_id, kind, actor_id),
  CHECK (user_id <> actor_id)
) STRICT, WITHOUT ROWID;

-- 'off', on the site, or on the site and by mail. No row means the defaults: on the site.
CREATE TABLE notification_settings (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requests TEXT NOT NULL DEFAULT 'site' CHECK (requests IN ('off', 'site', 'mail')),
  accepted TEXT NOT NULL DEFAULT 'site' CHECK (accepted IN ('off', 'site', 'mail')),
  joined TEXT NOT NULL DEFAULT 'site' CHECK (joined IN ('off', 'site', 'mail')),
  unsubscribe_token TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(32)))) CHECK (length(unsubscribe_token) = 64),
  updated_at INTEGER NOT NULL
) STRICT;

-- A row means that the link is on. Turning it off deletes the row, so an old link never revives.
CREATE TABLE invite_links (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code TEXT NOT NULL UNIQUE CHECK (length(code) = 22),
  created_at INTEGER NOT NULL
) STRICT;

-- One person joins by one invitation, once.
CREATE TABLE invite_joins (
  joined_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  inviter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  CHECK (joined_id <> inviter_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX invite_joins_inviter ON invite_joins(inviter_id);

-- A keyed hash of an address, never the address: when it last got an invitation and whether it
-- asked for no more. A refusal has no end.
CREATE TABLE invite_addresses (
  address_hash TEXT PRIMARY KEY NOT NULL CHECK (length(address_hash) = 64),
  sent_at INTEGER,
  blocked_at INTEGER,
  CHECK (sent_at IS NOT NULL OR blocked_at IS NOT NULL)
) STRICT, WITHOUT ROWID;
CREATE INDEX invite_addresses_sent ON invite_addresses(sent_at) WHERE blocked_at IS NULL;

-- A request arrives as an INSERT, or as an UPDATE of a declined pair. The same pair alerts at most
-- once in 30 days (2592000): meanwhile a request sent again leaves the row as it is.
CREATE TRIGGER notify_request_insert AFTER INSERT ON friendships
WHEN NEW.status = 'pending'
BEGIN
  DELETE FROM notifications WHERE user_id = iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo)
    AND kind = 'friend_request' AND actor_id = NEW.requested_by
    AND EXISTS (SELECT 1 FROM invite_joins j WHERE j.joined_id = NEW.requested_by
      AND j.inviter_id = iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo));
  INSERT INTO notifications(user_id, kind, actor_id, raised_at)
  SELECT iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo),
    iif(EXISTS (SELECT 1 FROM invite_joins j WHERE j.joined_id = NEW.requested_by
      AND j.inviter_id = iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo)), 'invite_joined', 'friend_request'),
    NEW.requested_by, NEW.updated_at
  WHERE true
  ON CONFLICT(user_id, kind, actor_id) DO UPDATE SET raised_at = excluded.raised_at, read_at = NULL
    WHERE raised_at <= excluded.raised_at - 2592000;
END;

CREATE TRIGGER notify_request_update AFTER UPDATE OF status ON friendships
WHEN NEW.status = 'pending' AND OLD.status <> 'pending'
BEGIN
  DELETE FROM notifications WHERE user_id = iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo)
    AND kind = 'friend_request' AND actor_id = NEW.requested_by
    AND EXISTS (SELECT 1 FROM invite_joins j WHERE j.joined_id = NEW.requested_by
      AND j.inviter_id = iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo));
  INSERT INTO notifications(user_id, kind, actor_id, raised_at)
  SELECT iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo),
    iif(EXISTS (SELECT 1 FROM invite_joins j WHERE j.joined_id = NEW.requested_by
      AND j.inviter_id = iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo)), 'invite_joined', 'friend_request'),
    NEW.requested_by, NEW.updated_at
  WHERE true
  ON CONFLICT(user_id, kind, actor_id) DO UPDATE SET raised_at = excluded.raised_at, read_at = NULL
    WHERE raised_at <= excluded.raised_at - 2592000;
END;

-- Whoever answers a request has seen it. Whoever sent it learns only of a yes.
CREATE TRIGGER notify_answer AFTER UPDATE OF status ON friendships
WHEN OLD.status = 'pending' AND NEW.status IN ('accepted', 'declined')
BEGIN
  UPDATE notifications SET read_at = NEW.updated_at
  WHERE user_id = iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo)
    AND kind IN ('friend_request', 'invite_joined') AND actor_id = NEW.requested_by AND read_at IS NULL;
  INSERT INTO notifications(user_id, kind, actor_id, raised_at)
  SELECT NEW.requested_by, 'friend_accepted',
    iif(NEW.requested_by = NEW.user_lo, NEW.user_hi, NEW.user_lo), NEW.updated_at
  WHERE NEW.status = 'accepted'
  ON CONFLICT(user_id, kind, actor_id) DO UPDATE SET raised_at = excluded.raised_at, read_at = NULL;
END;

-- The newest 100 rows of a person for 90 days (7776000). Runs only when a new row is added.
CREATE TRIGGER notification_bounds AFTER INSERT ON notifications
BEGIN
  DELETE FROM notifications WHERE user_id = NEW.user_id AND (raised_at <= NEW.raised_at - 7776000
    OR (kind, actor_id) IN (SELECT kind, actor_id FROM notifications WHERE user_id = NEW.user_id
      ORDER BY raised_at DESC, kind, actor_id LIMIT -1 OFFSET 100));
END;

-- Consent to letters belongs to the address: without one it ends and does not return with the next.
CREATE TRIGGER notification_mail_off AFTER DELETE ON auth_identities
WHEN OLD.provider = 'email' AND NOT EXISTS (SELECT 1 FROM auth_identities
  WHERE user_id = OLD.user_id AND provider = 'email' AND disabled_at IS NULL)
BEGIN
  UPDATE notification_settings SET requests = replace(requests, 'mail', 'site'),
    accepted = replace(accepted, 'mail', 'site'), joined = replace(joined, 'mail', 'site')
  WHERE user_id = OLD.user_id AND 'mail' IN (requests, accepted, joined);
END;
```

**Тригери 0007** не змінюються й не викликають нових: вони стежать за `users`, `user_blocks` і межами `friendships`. Новий рядок сповіщення з'являється лише після того, як вони пропустили запит.

**Назад** — `worker/rollback/0009_down.sql`: спершу відкотити Worker, потім видалити п'ять тригерів і п'ять таблиць у зворотному порядку. Друзі й запити не зачіпаються. Губляться сповіщення, налаштування, посилання та відмови від запрошень, тому `INVITE_MAIL` лишається вимкненим, доки `invite_addresses` не відновлено з копії.

| Поєднання | Що буде |
|---|---|
| Старий Worker, нова схема | CONFIRMED: до змін Worker усі 312 тодішніх тестів, `social-races` і `friends-races` пройшли на схемі з 0009. Сповіщення накопичуються, їх ніхто не показує |
| Новий Worker, стара схема | За кодом: маршрути Phase 08 і `/social/summary` дають 503, решта сайту працює. Тому порядок: міграція, потім Worker. `cleanup()` нових таблиць не чіпає, щоб вхід не залежав від них |

### Умова видимості

Одна константа для списку, лічильника й позначки. `?1` — отримувач, `?2` — зараз.

```sql
n.user_id = ?1 AND n.raised_at > ?2 - 7776000
AND CASE n.kind WHEN 'friend_request' THEN coalesce(s.requests, 'site') WHEN 'invite_joined' THEN coalesce(s.joined, 'site')
  WHEN 'friend_accepted' THEN coalesce(s.accepted, 'site') ELSE 'off' END <> 'off'
AND EXISTS (SELECT 1 FROM users u WHERE u.id = n.actor_id AND u.status = 'active')
AND EXISTS (SELECT 1 FROM friendships f WHERE f.user_lo = min(n.user_id, n.actor_id) AND f.user_hi = max(n.user_id, n.actor_id)
  AND CASE n.kind WHEN 'friend_accepted' THEN f.status = 'accepted' AND f.requested_by = n.user_id
    ELSE f.status = 'pending' AND f.requested_by = n.actor_id END)
```

### Лист на адресу

Один batch. Друга команда збільшує загальний лічильник лише за `changes() > 0`, лист надсилається лише тоді, коли перша щось записала. `?2` — хеші адреси під усіма ключами.

```sql
INSERT INTO invite_addresses(address_hash, sent_at) SELECT ?1, ?3
WHERE NOT EXISTS (SELECT 1 FROM invite_addresses WHERE address_hash IN (SELECT value FROM json_each(?2))
    AND (blocked_at IS NOT NULL OR sent_at > ?3 - 7776000))
  AND NOT EXISTS (SELECT 1 FROM auth_limits WHERE bucket = ?4 AND window_start >= ?5 AND hits >= ?6)
ON CONFLICT(address_hash) DO UPDATE SET sent_at = excluded.sent_at
```

Третя команда прибирає до 20 адрес, старших за 90 днів і без відмови. Лист зі сповіщенням влаштовано так само: `UPDATE notifications SET mailed_at` з умовою `mailed_at IS NULL OR mailed_at < raised_at` і тими самими перевірками лімітів, лічильники за `changes() > 0`, потім адреса.

### «Прийшов за запрошенням»

`INSERT INTO invite_joins` стоїть у `decisionBatch` **перед** записом дружби: рішення обчислюється заново для кожної команди, і після запису стан уже інший, тож наявне приєднання до цієї людини пропускає перевірку «нового». «Новий WG-акаунт» — без чужої епохи володіння і з `player_state.protected_at` не старшим за профіль (друге покриває відв'язки до 0005). Тригер запиту бачить рядок і вибирає вид `invite_joined`. Пишеться лише коли результат рішення — `send` (новий запит) або `accept` (чекав запит запрошувача). Якщо власний запит уже чекає (`outgoing`) чи дружба вже є (`friend`), нічого не записується.

## 7. Маршрути

Усі `/api/me/*` вимагають сесії, запис — також `Origin` і CSRF. Відповіді `no-store`. Чинні помилки (`login_required`, `rate_limited`, `bad_request`) не повторюються.

| Маршрут | Тіло → відповідь | Свої помилки |
|---|---|---|
| `GET /api/me/social/summary` | `{incoming, outgoing, friends, unread, waiting}` | — |
| `GET /api/me/notifications` | `{items: [{kind, person, at, unread}]}`, до 100, найновіші за `at` перші. `person` — соціальна картка зі зв'язком | — |
| `POST /api/me/notifications/read` | `{items: [{kind, id, at}]}` (лише показані непрочитані, до 100) → `{incoming, unread, waiting}`. Позначає рядок, лише якщо він видимий і час події досі дорівнює `at`. Невідоме ігнорується без ознаки | 400 `bad_request` |
| `GET /api/me/notifications/settings` | `{requests, accepted, joined, mail}`, де `mail` — `ready`, `no_address` або `off` | — |
| `PATCH` той самий | Будь-які з трьох видів: `off`, `site`, `mail` | 403 `email_unavailable`, 409 `email_required`. Вимкнути можна завжди |
| `POST /api/me/friend-requests` | `{to, invite?}` → як тепер | 409 `not_new`, `game_required`; 404 `invite_unavailable` |
| `GET /api/me/invites` | `{link: {code} або null, state, joined, mail}`, де `state` — `ok`, `hidden` або `no_requests` | — |
| `POST /api/me/invites/link` | `{}` → `{link}`, створює або замінює | — |
| `DELETE /api/me/invites/link` | → 204 | — |
| `POST /api/me/invites/open` | `{code}` → `{person, join}`, де `join` — `yes`, `game` або `no` | 404 `invite_unavailable` |
| `POST /api/me/invites/mail` | `{email}` → 202 `{}` завжди | 403 `email_unavailable`, 409 `link_required`, 429 лише за власним лімітом |
| `GET /api/mail/unsubscribe?t=` | 303 на `/#/unsubscribe/<t>`, нічого не змінює | — |
| `POST` той самий | 200 з порожнім тілом, без сесії, cookies, `Origin` і перенаправлень | 400 `invalid_token` |

Сторінка відписки надсилає той самий `POST`. Токен запрошень має інший префікс і потрапляє в `invite_addresses`. Маршрут стоїть у `api.js` окремо від `authRoute`, бо той вимагає `Origin`. `ctx` треба передати в `meRoute`, щоб лист ішов через `waitUntil`.

Нові ліміти: `invite_link:user` 5 на годину, `invite_mail:user` 5 на добу, `invite_mail:global` 15 на добу, `notify_mail:user` 5 на добу, `notify_mail:global` 20 на добу. `invites/open` бере чинні `social_lookup:*`, налаштування й вимкнення посилання — `social:user` і добові межі ADR-021. `notifications/read` лічильника **не має**: перегляд не витрачає запасу дій, а записів не більше, ніж було сповіщень. Проте він, як і список, проходить добовий бюджет читання та обмеження сплесків ADR-021, хоч це `POST`. Ліміт людини перевіряється **окремо й першим**, щоб відмова не видала стан загального. `invite_mail:user` рахує кожну прийняту спробу ще до відповіді, а не в пакеті із записом адреси: пакет іде вже після відповіді, і лічба лише надісланих видала б стан адреси. `unsubscribe:ip` — 100 на годину. `link_required` дають також `hidden` і `nobody`, а `email_unavailable` — ще й відсутній `RESEND_API_KEY`.

## 8. Приватність і зловживання

| Випадок | Захист |
|---|---|
| Надіслати й скасувати по колу | Одне сповіщення на пару за 30 днів |
| Дізнатися про блокування, відхилення чи перегляд | Однакові рядки, числа й відповіді для схожих станів. Посилання відповідає так само, як код друга |
| Перебирати коди | 128 біт, межі `social_lookup`, одна відповідь 404 |
| З'ясувати, чи адреса зареєстрована | Її не шукають, відповідь і шлях однакові |
| Засипати адресу листами | Одна межа для всіх відправників і варіантів адреси |
| Обійти межу паралельно | Перевірка й запис в одній транзакції |
| Сканер пошти або чужий токен | `GET` нічого не змінює, `POST` лише вимикає листи |

Залишкове. Три профілі можуть вичерпати загальну межу запрошень, листи входу це не зачіпає. `not_new` каже новій людині, що її профіль старший за профіль запрошувача або що її WG-акаунт уже був в іншому профілі. Адреса запрошеного проходить через Resend.

## 9. Вартість

Виміряно `node tests/notifications-cost.mjs` у локальному Miniflare D1 із 500 і 5000 сторонніх профілів, різниця в межах кількох рядків. Рядки: прочитано / записано, записи з індексами, увесь запит із сесією й аудитом, якщо не сказано інше. «Типова» — 8 друзів і 2 запити, «межа» — 180 друзів, 99 запитів, 100 рядків сповіщень.

| Дія | Типова | Межа |
|---|---|---|
| `/social/summary`, усе непрочитане | 55 / 0 | 863 / 0 |
| — з них лічильник сповіщень | 31 / 0 | 301 / 0 |
| `/social/summary`, усе прочитане | 35 / 0 | 663 / 0 |
| Список | 73 / 0 | 703 / 0 |
| «Переглянуто» вперше | 125 / 10 | 1563 / 100 |
| «Переглянуто» повторно | 67 / 0 | 965 / 0 |
| Вимкнути вид / увімкнути знову | — | 123 / 11, 132 / 9 |
| Тригери на запит у друзі | +4…8 / +1 | +306 / +2 |
| Тригери на прийняття | +10 / +2 | — |

«Переглянуто» дорожче за чернетку плану: відповідь повертає лічильники, а позначка перевіряє кожен з до 100 елементів окремо.

Запрошення (08.3), `node tests/invites-cost.mjs`, 500 і 5000 сторонніх, різниця в межах кількох рядків:

| Дія | Рядки |
|---|---|
| `GET /invites`, ніхто / 300 прийшли | 3 / 0; 304 / 0 |
| Створити / замінити посилання | 14 / 11; 17 / 10 |
| Відкрити новим профілем | 21 / 6 |
| Звичайний запит (без `invite`) | 87–88 / 14, було 80 / 14 |
| Запит за запрошенням | 147–150 / 16; повтор 97 / 6 |
| Вимкнути посилання | 20 / 9; повторно 12 / 4 |
| Межа: звичайний запит людині зі 180 друзями й 99 вхідними | 1514–1892 / 14, було 2550 |
| Межа: запит за запрошенням тій самій | 1436–1986 / 16 |
| Межа: за запрошенням від людини зі 170 друзями й 29 вихідними | 1827–1974 / 16 |

У малому профілі запит за запрошенням дорожчий за звичайний на 60–62 рядки: чотири команди пакета заново перевіряють «нового». Звичайне рішення й підсумок позначені `MATERIALIZED`, інакше SQLite рахує друзів заново на кожне звертання: без цього запит за запрошенням на межі коштував понад 3000. Тому й звичайний запит на межі подешевшав (у `social-cost` 2542–2937 замість 7008–7402).

Листи (08.5–08.6), `node tests/letters-cost.mjs`, 500 і 5000 сторонніх, однаково в межах кількох рядків:

| Дія | Прочитано / записано |
|---|---|
| Запит у друзі з вимкненим вимикачем | ті самі запити, що без листів |
| — вимикач увімкнено, отримувач «На сайті» | +до 7 / 0 |
| — лист отримувачу | +23 / 5 |
| Запрошення листом, увесь запит | 19 / 12; та сама адреса вдруге 19 / 4 |
| Відписка від сповіщень / повтор | 10 / 7; 6 / 2 |

Розрахунок: 1000 людей по 20 оновлень лічильника на день — близько 0,2–0,6 млн читань, до 12 % добової квоти 5 млн. Записів від сповіщень — по 2–3 на подію.

Подія, що додає новий рядок людині з повним набором прострочених, один раз записує ще до 100 рядків: `notification_bounds` їх прибирає (виміряно в `social-cost`: 114 замість 15 на запит, 112 замість 12 на прийняття). Кожен рядок видаляється лише раз.

Окремий індекс непрочитаних не потрібен: економить щонайбільше 100 читань, але додає записи.

UNKNOWN: час CPU. Локально його виміряти не можна. Важких обчислень немає, але 08.7 перевіряє його на staging, межа 10 мс.

## 10. Інтерфейс

Екрани й стани — у [прототипі](../design/phase-08/README.md), складеному зі спільних класів, зі знімками поруч із чинними вкладками.

**Дзвоник** у шапці поруч з «Акаунт» відкриває `#/me/notifications`. Це не дев'ята вкладка: вісім уже займають два рядки від 1080 px і три на телефоні. CONFIRMED на 17 ширинах від 320 до 1440 px, також із ширшими літерами: рядків меню стільки ж.

**Шапка.** CONFIRMED: з найдовшим станом збору вона на 761–870 px уже тепер ширша за вікно, дзвоник розширив би це до 934 px. Прототип вмикає чинні короткі підписи від 1240 px і дозволяє перенесення до 900 px. Бічної прокрутки немає на жодній із перевірених ширин. Ціна: на 320 px шапка вища на 16 px, на 761 px з найдовшим станом — 110 замість 65 px. Заміряно на сайті після 08.2 з дзвоником і станом «Оновлення затримується»: 106 px на 320 і 390, 65 px від 761.

Решта: картка «Сповіщення» в «Налаштуваннях», картка «Запросити» в «Друзі» · «Знайти», сторінки `#/invite/<код>` та `#/unsubscribe/<токен>`, нова іконка `bell`. Перемикачі налаштувань на телефоні та на сенсорному екрані будь-якої ширини стають 44 px, для миші лишаються 30.

**Збережене «І листом», коли листи вимкнено** (реалізація 08.2). Картка показує цей вибір третім варіантом тільки в тому рядку, де він збережений, з поясненням «Листів поки не надсилаємо. Ваш вибір «І листом» збережено, а сповіщення поки є лише на сайті». Показати «На сайті» було б неправдою: після ввімкнення листи почали б приходити. Вибрати «І листом» наново не можна.

## 11. Перевірки

- **Unit та інтеграційні:** кожен рядок таблиці з розділу 2, лічильник дорівнює списку після кожної дії, межі, кожна умова `not_new`, ротація `INVITE_KEYS`, варіанти адреси. Вимикачі вимкнено — жодного запису й виклику Resend.
- **Однакові відповіді:** скасування, блокування, неактивність. Посилання й код друга для `hidden`, `nobody` і заблокованої пари.
- **Гонки в Miniflare:** зустрічні запити, листи понад межу, листи на одну адресу, заявки на один лист.
- **E2E:** запит, дзвоник, перегляд, «Друзі», згода. Запрошення через вхід Google. 1440, 390 і 320 px, шапка на 761–1240 px, `widerText()`, `prefers-reduced-motion`.

На чернетці вже пройшли переходи, «чи новий», налаштування, межі й усі ці гонки. Порівняння посилання з кодом друга написане в 08.3. Ще не написано: ротація ключа, зведення адреси.

## 12. Підфази

| № | Зміст | Файли | Готово, коли |
|---|---|---|---|
| 08.1 | Міграція, сповіщення й налаштування на сервері | `migrations/0009`, `rollback/0009_down`, новий `auth/notifications.js`, `auth/social.js`, `auth/me.js`, тести | Таблиця з розділу 2 покрита, старі тести зелені, вартість у межах розділу 9 |
| 08.2 | Дзвоник, екран, картка налаштувань, шапка | `auth.js`, `app.js`, `profile.js`, `ui.js`, новий `notifications.js`, стилі, E2E | Знімки збігаються з сусідніми вкладками, один запит в одному лічильнику |
| 08.3 | Посилання й «прийшов за запрошенням» на сервері | Новий `auth/invites.js`, `auth/social.js`, `auth/guard.js`, `auth/me.js`, тести | Усі умови «нового», відповіді як у коду друга, гонки |
| 08.4 | Блок запрошення та сторінка | `friends.js`, `auth.js`, `app.js`, новий `invite.js`, E2E | Код переживає вхід, усі стани з прототипу |
| 08.5 | Листи зі сповіщеннями й відписка, вимкнено | `auth/mail.js`, `api.js`, `auth/notifications.js`, `staging/`, сторінка відписки, тести | Вимкнено — нічого не пишеться й не надсилається. Повтор не дає другого листа |
| 08.6 | Запрошення листом, вимкнено | `auth/invites.js`, `auth/mail.js`, форма, тести | Одна відповідь для всіх адрес, ліміти під паралельними запитами |
| 08.7 | Аудит другим агентом, staging, приймання | Документи, виправлення | CPU виміряно, критерії roadmap закриті |

Підфази йдуть по черзі. 08.5 і 08.6 можна відкласти без шкоди для решти.

## 13. Рішення, ухвалені без власника

Усі PROPOSED. Причина й спосіб повернути — в одному рядку.

| Рішення | Чому | Як повернути |
|---|---|---|
| Дзвоник у шапці замість дев'ятої вкладки | Меню вже переноситься | Перенести посилання в `SECTIONS`, екран той самий |
| Новий запит на дзвонику, переглянутий біля «Друзі» | Не рахувати двічі | Повернути `incoming` у меню |
| Пауза 30 днів на пару | За 7 днів відхилений міг би турбувати щотижня | Число в двох тригерах, нова міграція |
| 100 рядків і 90 днів | Обмежує читання | Число в тригері та умові видимості |
| Старі запити не стають новими | Не засипати людей у день випуску | Разова вставка |
| «За запрошенням» замінює «запит» | Одне натискання — одне сповіщення | Прибрати вибір виду в тригерах |
| Посилання спершу вимкнене | Приватніше | Створювати разом із профілем |
| Посилання відповідає, як код друга | Інакше видало б блокування | Окрема умова, не радимо |
| Новий: 14 днів і новий WG-акаунт | Проти накручування | Константа й одна умова |
| Число запрошених не спадає | Інакше видає блокування | Рахувати лише чинних друзів, не радимо |
| Листи без імен і виду події | Скринька може бути спільною | Змінити шаблон |
| Листи не більше одного разу | Загублений лист кращий за повтор | Повтор за `mailed_at`, потребує черги |
| Немає «лише листом», вимикачів два | Менше станів, окреме ввімкнення | Нове значення рівня, спільна змінна |
| Окремий секрет `INVITE_KEYS` | Незалежна ротація | Виводити з `AUTH_SECRET`, не радимо |
| Лист на адресу раз на 90 днів, 15 на добу | Ліміт Resend | Константи |
| Відмова від запрошень без строку | Людина просила «більше ні» | Додати строк |
| Короткі підписи шапки від 1240 px | Місце для дзвоника | Прибрати медіаправило |
| Невідомий токен відписки — той самий 200 | Листів за ним і так немає | Відповідати 400 |
| Без запрошення листом при `nobody` | За посиланням запит не надіслати | Прибрати умову |
| Відписка: 100 запитів на годину з мережі | Поштові служби мають спільні адреси | Число в `guard.js` |

Архітектурні з них описано в [ADR-025](../DECISIONS.md#adr-025), [ADR-026](../DECISIONS.md#adr-026) та [ADR-027](../DECISIONS.md#adr-027).

## 14. Ризики

- Логіка в тригерах менш помітна. 08.1 додає тест, який звіряє їхні числа з константами Worker.
- Тихий повтор може здивувати: запит є, а дзвоник мовчить. Його видно біля «Друзі».
- Відписку одним клацанням на staging не перевірити: ворота не пропускають сторонній `POST`.
- UNKNOWN: чи покриває DKIM від Resend обидва заголовки відписки, як вимагає RFC 8058. Перевірити перед `NOTIFY_MAIL`.
- Другий WG-акаунт збільшує число запрошених, тому Phase 09 не повинна давати за нього досягнень.
