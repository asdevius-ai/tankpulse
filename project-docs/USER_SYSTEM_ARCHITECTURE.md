# Архітектура TankPulse і майбутня система користувачів

## Висновок

CONFIRMED на 11176d6 — сайт читає статистику активних гравців з Worker та дані WG напряму. Гравець у players є об’єктом спостереження. У схемі немає облікових записів платформи. ACCEPTED за ADR-004 — додати окремий модуль користувачів у чинний Worker і зв’язати його з історією через перевірений ключ EU. Це залишає запис боїв незалежним від входу. Див. [схему](USER_SYSTEM_DATABASE.md), [план переходу](USER_SYSTEM_MIGRATION.md) і [рішення](../DECISIONS.md).

## CONFIRMED — компоненти та розгортання

```mermaid
flowchart LR
  Actions[GitHub Actions] --> Static[docs]
  Static --> Browser[Браузер]
  Browser --> WG[WG EU]
  Browser --> API[Worker fetch]
  Mod[BattleSync] -->|POST /battle| API
  Cron[Щохвилини] --> Poll[Worker poll]
  Poll --> WG
  Poll --> DB[(D1)]
  API <--> DB
  API -->|Пошук за ніком| WG
```

[README](../README.md) описує Pages з main/docs, ручний Wrangler deploy і секрети WG_APP_ID, ADMIN_TOKEN. [wrangler.toml](../worker/wrangler.toml) задає wn8-tracker, binding DB для wn8 і щохвилинний cron. [index.js](../worker/src/index.js) передає fetch до handleRequest, scheduled до poll через waitUntil. [package.json](../package.json) використовує JS modules без оголошених пакетів. [tests.yml](../.github/workflows/tests.yml) запускає Node-тести при push/PR. [reference](../.github/workflows/reference.yml) щодня, [popular](../.github/workflows/popular.yml) і [korben](../.github/workflows/korben.yml) кожні шість годин оновлюють дані з комітом за наявності змін. У цих workflow немає deploy Worker. UNKNOWN — налаштування сервісів поза Git, план Cloudflare, стан live і staging.

### Клієнт

Єдина [index.html](../docs/index.html) підключає [app.js](../docs/js/app.js). route обробляє hashchange, синхронізує вкладки і лічильник view. За замовчуванням viewRecorded, далі #/player/{id}, #/battle/{id}/{arena}, #/overall з можливим ID, #/services, #/marks, #/mastery, #/pm, #/tank/{id}, #/mods. api формує URL Worker із CONFIG.API_BASE, wg звертається до WG_API з публічним application_id. loadReference читає vehicles, expected, vclass. [services.js](../docs/js/services.js) має attachPlayerSearch і кеш вибірок, [ui.js](../docs/js/ui.js) — avatar, sortableTable, renderWn8Chart, wn8Ring. PROPOSED — додати окремий маршрут профілю за public_id, повторно використати компоненти з екрануванням, розділити пошук WG і платформи. Не вважати localStorage доказом входу.

### API та сумісність

[api.js](../worker/src/api.js), handleRequest прибирає кінцеві слеші. OPTIONS повертає 204. corsHeaders допускає визначені ALLOWED_ORIGINS для GET, OPTIONS і Content-Type. Загальні успішні JSON-вибірки статистики мають public max-age 20 секунд. Параметри SQL через prepare/bind, int застосовує parseInt та межі, aggregate передає фільтр account_id до bind без такого перетворення. Зберігати методи, шляхи, параметри, одиниці, формат і порядок.

Метод і шлях | Чинний контракт
---|---
GET / або /api | name та endpoints
GET /api/players | активні за nickname, лічильники, unverified, last_check, last_data, last_errors
GET /api/aggregate | необов’язковий account_id, n від 1 до 100000 (типово 100) або from включно, to виключно. mode, players з tanks, single, boundary. Порожньо — mode null
GET /api/records | account_id обов’язковий, since, before_ts і before_id, limit 1–5000 (100). records за ts,id спадно, more за повнотою сторінки
GET /api/battle | account_id та arena з 1–20 цифр, двійковий zlib або 400/404, public immutable на рік
GET /api/status | last_poll, latency_s (до 500 одиночних API-записів за тиждень), до 20 подій крім poll
POST /api/admin/players | nickname → точний WG account/list, upsert та активація чи 404
DELETE /api/admin/players/{id} | active=0, історія лишається
POST /api/admin/poll | ручний poll
POST /battle | key, summary, опційні detail, schema, mod → ok, duplicate, arena_unique_id, recorded. Помилки 400, 403, 413, 429

Адміністративна гілка вимагає Bearer ADMIN_TOKEN (401), користувацьких сесій тут немає. Невідомий маршрут дає 404, catch повертає e.message з 500. Деякі async-виклики повертають Promise без await у try, тому покриття помилок цим catch не гарантоване. Публічні діагностичні поля варто перевірити на чутливі дані. Зміни доступу узгоджувати окремо з планом переходу клієнтів.

### Потік боїв, модель гравця та БД

1. addPlayer встановлює EU account_id. [poll.js](../worker/src/poll.js) вибирає active=1, отримує account/info для списку, оновлює ніки. [wg.js](../worker/src/wg.js) задає EU за замовчуванням, WG_BASE для підміни, тайм-аут 10 с та до двох повторів.
2. processPlayer запитує tanks/stats при першому знімку або рості statistics.random.battles. Початковий tank_snapshots без ретроспективних боїв. Далі [diff.js](../worker/src/diff.js) обчислює різниці на танк, decide чекає на розбіжності кешів до 15 хвилин. Після тайм-ауту можливі неприв’язані бої. У batch оновлюються знімки, records і лічильники players. meta та events зберігають діагностику.
3. Паралельно [core.py](../mod/src/battlesync/core.py) save_results і _job_write_battle обробляють результати клієнта, [normalize.py](../mod/src/battlesync/normalize.py) виділяє account_id і дані бою. [sender.py](../mod/src/battlesync/sender.py) надсилає з черги ключ арени й гравця, підсумок і деталі.
4. [mod.js](../worker/src/mod.js) parseBattle і handleBattle перевіряють розмір, числа, base64, часовий діапазон, активність і частоту (60/год, 300/день). mod_battles зберігає різні типи, випадковий бій отримує pending у records. matchStatements використовує mod_match для пошуку за гравцем, танком, часом і показниками. Одиночний API-запис замінюється за рівності, груповий зменшується за сумісності залишку. Підтверджений запис стає final. Є стан unmatched.
5. records показує також VISIBLE_PENDING, поки час API відстає. aggregate враховує лише final, групує за танком, пропорційно ділить крайній груповий запис для останніх N. [wn8.js](../docs/js/wn8.js) summarize порівнює суми з очікуваними значеннями, зваженими на бої. Танки без довідника виключає з WN8 і позначає missing. viewPlayer отримує агрегат та до 5000 записів, будує графік і таблицю. [battle.js](../docs/js/battle.js) розпаковує deflate у браузері, [battlemap.js](../docs/js/battlemap.js) показує карту.

## PROPOSED — цільова архітектура

```mermaid
flowchart TD
  UI[Сайт] --> Legacy[Чинний API статистики]
  UI --> Private[Окремі маршрути профілю]
  Private --> Policy[Сесії та перевірка прав]
  Policy --> User[User]
  User --> Id[AuthIdentity]
  Id --> Providers[Email Google WG]
  User --> Game[GameAccount]
  Game -->|Лише підтверджений EU ключ| Players[players]
  Policy --> Players
  Players --> Stats[Чинна історія]
  Policy --> Social[Друзі та сповіщення]
  Policy --> Access[Ролі та entitlements]
```

Один Worker з окремими обробниками та спільною D1 спрощує атомарні зв’язки. User володіє профілем, AuthIdentity забезпечує вхід, GameAccount представляє підтверджену гру. Підтверджена прив’язка запускає збір за ADR-005. Надалі відстеження керується окремо. Ідентифікатори користувача не потрапляють до публічних відповідей трекера.

### Автентифікація та сценарії

```mermaid
flowchart TD
  Start[Почати одноразову спробу] --> Proof[Перевірити провайдера на сервері]
  Proof -->|Помилка| Deny[Відмова]
  Proof -->|Успіх| Known{Відомий ключ входу}
  Known -->|Так| Active{Вхід дозволено}
  Known -->|Ні| Conflict{Конфлікт пошти чи акаунта}
  Conflict -->|Так| Recover[Вхід наявним способом або відновлення]
  Conflict -->|Ні| Create[Атомарне створення User та identity і гри для WG]
  Create --> Active
  Active -->|Так| Session[Нова сесія]
  Active -->|Ні| Deny
```

- Email — підтвердити адресу одноразовим короткочасним посиланням, завершити встановлення пароля в підтвердженому контексті. При вході перевірити хеш і статус. Нейтральні відповіді для реєстрації й відновлення.
- Google — серверний authorization code flow, точний redirect URI, state, одноразовий nonce, PKCE S256 за підтримки клієнта. Перевіряти підпис за ключами провайдера, iss, aud, exp, nonce, за потреби azp. Ключ — issuer і sub за [Google OIDC](https://developers.google.com/identity/openid-connect/openid-connect). Підтверджена адреса, яка вже відома, вимагає входу до наявного профілю й явного link. Без спільного доказу різні ідентичності однієї людини неможливо гарантовано розпізнати.
- WG — CONFIRMED за [auth/login](https://developers.wargaming.net/reference/asia/wot/auth/login/?language=en) для EU, NA, Asia описано Wargaming ID OpenID з redirect_uri, status, access_token, expires_at, account_id і nickname. [auth/prolongate](https://developers.wargaming.net/reference/all/wot/auth/prolongate/?language=en) приймає токен і повертає account_id при продовженні. UNKNOWN — гарантія глобальної унікальності ID, підтримка OIDC, PKCE і довільного state цим потоком. Не переносити припущення Google.
- Для WG перевірити на тестовому застосунку прив’язку callback до одноразової спроби й браузера через дозволений redirect, серверну перевірку токена для потрібного застосунку та регіону з отриманням ID від WG (кандидат — prolongate з урахуванням оновлення токена). Звірити ID і строк дії. Публічний account/info чи поля браузера недостатні. Без доведеного захисту від підміни та повтору вимкнути потік. Callback без сторонніх ресурсів, логування URL і кешу, Referrer-Policy no-referrer, негайний перехід на чисту URL. Не зберігати токен у клієнті.
- Перший WG-вхід за вільних ключів створює User, identity і GameAccount одним пакетом. Якщо гра вже зайнята без відповідного входу, вимагати вхід власника іншим способом. Відома identity входить до свого User, суперечність власників блокує операцію. Після явного unlink не повертати гру автоматично.

### Прив’язування та відновлення

```mermaid
flowchart TD
  Auth[Сесія і повторна автентифікація] --> Intent[Намір link з user і browser]
  Intent --> Verify{Свіжий доказ володіння}
  Verify -->|Ні| Stop[Відхилити й записати подію]
  Verify -->|Так| Owner{Власник ключів}
  Owner -->|Інший| Stop
  Owner -->|Усе вже прив’язано тут| Same[Повернути наявний результат]
  Owner -->|Є вільні ключі| Slot{Потрібна нова гра без вільного слота}
  Slot -->|Так| Stop
  Slot -->|Ні| Batch[Повторити перевірки й записати атомарно]
  Batch -->|Конфлікт| Stop
  Batch -->|Успіх| Done[Оновити сесію і сповістити]
```

Для Email підтвердити нову адресу й пароль, для Google пройти окремий OIDC, для WG підтвердити гру і спосіб входу з явною згодою. Не перемикати User під час link. Існуюча гра цього власника не займає додаткового слота. Конкурентність, повтори, обидва ключі та primary описані у [БД](USER_SYSTEM_DATABASE.md). При ліміті відмовити без часткової identity.

Від’єднання після повторного входу прибирає зв’язок і primary, зберігає історію. Окремо пояснити, що WG-вхід лишається зарезервованим, доки його не видалено. Видалення входу можливе лише після підтвердження іншого працездатного входу. Відкликати інші сесії та сповістити. Втрата доступу — інший підтверджений метод або одноразовий reset на перевірену пошту з інвалідацією сесій. Без доказу — ручний розгляд без автоматичного переносу за ніком.

### Безпека та приватність

- [OWASP про паролі](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) — перевірена реалізація Argon2id з унікальною сіллю після вимірювання CPU та пам’яті або керований сервіс. Секрети через Worker secrets, локальні значення поза Git, ротація. Не писати токени, паролі, callback чи сирі бої в аудит.
- [Сесії OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) — випадковий непрозорий ID, на сервері хеш, абсолютний і неактивний TTL, ротація після входу й зміни прав, відкликання при logout. Запропоновано один origin або власні домени одного сайту, host-only Secure HttpOnly SameSite=Lax cookie, CSRF-токен та перевірка Origin. Перевірити політику браузера для Pages і Worker, credentialed CORS лише для точних origin. Для приватного вмісту private, no-store.
- На кожну дію перевіряти власника, блокування, видимість і роль, типи та розміри, параметризувати SQL, екранувати HTML, обмежувати розпакований обсяг detail. Ліміти за IP, акаунтом і дією, затримки, захист повторів. Мінімальні дозволи, MFA для адміністрації, журнал рішень без секретів. ADMIN_TOKEN не є роллю профілю.
- Видалення — підтвердження, блокування доступу, відкликання сесій, очищення персональних полів, зв’язків і сповіщень, знеособлення журналів за політикою. Окремий розгляд публічної статистики та даних інших учасників. Не каскадувати видалення на records.

### Соціальна система та майбутні модулі

FriendRequests з автором, одержувачем і станом переходять атомарно у Friendship для канонічної пари. Blocks мають пріоритет, припиняють контакт і приховують результати пошуку згідно з політикою. Referrals відокремлюють запрошення від власності. Notifications обробляють події з дедуплікацією, налаштуваннями та повторною перевіркою доступу. Achievements та UserProgress нараховують XP, рівні, рекорди й бейджі за перевіреними подіями. Звірка може змінити records.id, тому не видавати нагороди лише за появу рядка. Plans і Subscriptions через перевірені PaymentEvents формують Entitlements. Roles розмежовують модерацію й адміністрування, AuditLogs фіксують зміни.

### Продуктивність, ризики та відкриті питання

- [Ліміти D1](https://developers.cloudflare.com/d1/platform/limits/) вказують 500 MB Free і 10 GB Paid на БД, [Workers](https://developers.cloudflare.com/workers/platform/limits/) — 128 MB пам’яті. Виміряти ріст BLOB, CPU, рядки читання, затримки й квоти фактичного плану. 45 у wg.js — внутрішній бюджет. Один список account/info і послідовні запити активних танків можуть не встигати, перевірити перекриття cron та ручного poll до розширення трекінгу.
- aggregate виконує запит на кожного активного гравця, activePlayers рахує pending підзапитом. Для рейтингів виміряти плани запитів, розглянути відновлювані агрегати final за період, версію expected та інвалідацію після звірки. Кеш за фільтром і видимістю. Курсори за метрикою й ID, для графа індекси в обох напрямках, пошук за індексованим нормалізованим префіксом, обмежені сторінки повідомлень.
- CONFIRMED — records і battleDetail не вимагають active=1. Публічний кеш detail може пережити зміну приватності. POST /battle не підтверджує володіння. Звірка показників не засвідчує raw. Перевірити склад даних і політику доступу до обіцянок приватності. Це огляд коду без перевірки production чи повного аудиту безпеки.

## ACCEPTED — поведінка після прив’язки

ADR-004 і ADR-005 діють для першого WG-входу та явного додавання гри. Поки дозволено лише eu. Після серверного доказу володіння та перевірки обох ключів активувати єдиний запис players. Не створювати додатковий poll при вході, відновленні сесії чи повторі callback. Пауза й відновлення доступні власнику окремо для кожної гри. Від’єднання зберігає історію, не робить її публічною. Володіння визначає право керування, стан збору визначає отримання нових даних, дві незалежні політики визначають показ профілю й статистики, строки зберігання визначають життєвий цикл даних. Жоден із цих механізмів не замінює інші.

PROPOSED для масштабування — планувати роботу за унікальним ключем гри, об’єднувати account/info у пакети за перевіреним лімітом WG, запитувати tanks/stats лише для baseline або приросту. Координувати cron і ручний poll короткою орендою роботи, зберігати курсор між викликами. Перед записом звіряти версію знімка та стан паузи. Обмежити паралельність, застосувати затримку повторів при 429, вимірювати лаг, CPU, кількість викликів, читання й записи D1, обсяг BLOB. Перевірити квоти перед нарощуванням навантаження.

## ACCEPTED — матриця доступу за ADR-006

Public дозволяє перегляд усім, Friends Only — власнику та підтвердженим друзям, Private — лише власнику. Власник керує кожною категорією окремо. До появи підтверджених дружніх зв’язків Friends Only не дає доступу стороннім.

Категорія | Початковий доступ | Підстава
---|---|---
Профіль TankPulse | Private до явного вибору | ACCEPTED
Прив’язані ігрові акаунти | Private | ACCEPTED
Загальна статистика | Private, Public лише за явною згодою | ACCEPTED
Детальна історія боїв | Private | ACCEPTED
Деталі окремих боїв | Private | ACCEPTED
Список друзів | Friends Only | ACCEPTED
Досягнення | Private | ACCEPTED
Участь у глобальному лідерборді | Вимкнена до явного opt-in | ACCEPTED

Участь у глобальному рейтингу потребує окремої згоди й дозволу Public на оприлюднені показники та саму участь. Friends Only і Private виключають публічний рядок. Згода на статистику сама по собі не вмикає рейтинг. Дозвіл на агрегат не відкриває історію, зв’язок із профілем чи деталі. У складеній відповіді перевіряти кожне поле. Сервер застосовує політику до прямих URL, списків, пошуку, статистики, порівнянь, кешу та двійкових відповідей до видачі даних. При браку доказу доступу відмовляти. [Перехід зі старого API](USER_SYSTEM_MIGRATION.md) має передувати відкриттю прив’язок.

## ADR-007 — середовища та домен

У local, staging і production задавати окремі frontend URL, backend URL, дозволені origins, точні callback URL кожного провайдера, клієнти, секрети й області сесій через конфігурацію. Не будувати redirect з неперевірених заголовків. Не вшивати домени у нову логіку. При переході узгодити DNS, TLS, реєстрації callback і CORS, запланувати повторний вхід без перенесення cookie між доменами. Домен зараз не купуємо.

У 02 перевіряємо транспорт cookie й ізоляцію. У 03 перевірити одноразові callback Google/WG, походження запитів, CSRF, ротацію, відкликання, вихід і відновлення доступу. Чинний corsHeaders не відкривати для довільних origins із credentials.

### Що ще перевірити

UNKNOWN — безпечна конфігурація сесій, перевірка WG callback, квоти й поведінка D1 під навантаженням. OPEN QUESTION — строки зберігання raw, політика збору після unlink. Підтримка EU, автозапуск, рівні приватності й майбутній домен погоджені.

## Перевірка ADR-007 у фазі 02

CONFIRMED локально — [HTTPS-тест](../tests/session-origins.mjs) відтворив хости з README на loopback у Chrome і Edge 159 з обмеженням сторонніх cookie. На одному origin браузер надіслав host-only Secure HttpOnly SameSite=Lax cookie. З GitHub Pages до workers.dev після успішного OPTIONS із точним Origin та credentials браузер виконав POST без cookie. Це узгоджується з [правилами Lax](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie#lax). Чужий preflight і неправильний CSRF відхилив тестовий сервер. Він імітує callback і не перевіряє провайдерів або бойову конфігурацію.

## ADR-008 — один origin

Середовище | Frontend та API | Дані й доступ
---|---|---
Local | docs і локальний Worker або ізольований Wrangler dev | SQLite, Miniflare, mock WG, тимчасова D1
Staging | [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/routing/worker-script/) і Worker tankpulse-phase02-staging | Окрема D1 з однойменною назвою, секрет STAGE_KEY і STAGE=phase02, синтетичний трекер
Production | GitHub Pages з main/docs і чинний Worker | Конфігурація, D1 та cron без змін, ядро користувачів вимкнено

CONFIRMED — [збірка](../staging/build.mjs) копіює відстежувані Git статичні файли без інсталяторів і замінює лише конфігурацію в копії. API_BASE дорівнює location.origin, браузерні WG-запити спрямовані на вимкнений локальний шлях. Перехід на власний домен потребує TLS, маршруту, дозволених origins та callback, але адреса API слідує за сторінкою. Домен не підключали.

[Worker](../staging/index.js) виконується до видачі ресурсів, вимагає HTTPS та окремий заголовок X-Stage-Key. Без нього відповідь 404. Статика й API мають private, no-store. Дозволено тільки читання п’яти маршрутів трекера. Немає SPA fallback, admin, приймання /battle, зовнішнього опитування або scheduled. Тимчасовий [модуль перевірок](../staging/probe.js) додатково перевіряв Origin і POST. Фінальна збірка його не імпортує. [Результати](TESTING.md).

## Phase 03 — реалізація автентифікації

CONFIRMED локально, на staging та ручною перевіркою власника з реальними Google, WG EU і Resend — [маршрути](../worker/src/auth/routes.js) під /api/auth/ працюють лише за USER_CORE, AUTH_SESSIONS і точного APP_ORIGIN, тому production без змін. Кожна зміна стану вимагає точного Origin, дії в наявній сесії ще й X-CSRF-Token. Перелік маршрутів, налаштування й перевірки у [TESTING](TESTING.md#phase-03), рішення у [ADR-009 та ADR-010](../DECISIONS.md).

- Email — реєстрація й відновлення завжди відповідають 202. Для відомої адреси надсилається повідомлення про наявний профіль замість другого профілю. Посилання одноразове, 30 хвилин, токен у фрагменті URL, тому не потрапляє в рядок запиту, журнали й Referer, сервер отримує його лише в тілі POST. Пароль виводиться в браузері за ADR-009, вхід перевіряє HMAC за однакової роботи для відомих і невідомих адрес. Відновлення не входить автоматично й відкликає всі сесії.
- Google — authorization code flow, PKCE S256, state, nonce. Секрет спроби живе в HttpOnly cookie, verifier і nonce виводяться з нього, БД зберігає лише хеші. Ключ identity — issuer і sub. Підтверджена пошта Google, що збігається з email-входом, не створює профіль і не зливає його, потрібен вхід і явна прив’язка.
- WG EU — Worker отримує адресу входу з auth/login nofollow=1, повернення прив’язане до HttpOnly cookie спроби та обов’язкового state у шляху redirect_uri. Токен перевіряється через auth/prolongate для власного application_id, account_id береться з відповіді WG, нік з account/info. Обидва токени одразу відкликаються через auth/logout і не зберігаються. Перший вхід створює User, identity, GameAccount і players одним пакетом. Відомий WG-вхід входить у свій профіль, гра без WG-входу або після unlink залишається власнику.
- Прив’язка способу входу вимагає сесії не старше 15 хвилин і того самого користувача на callback. Діють UNIQUE, два слоти й тригер останнього входу. Після прив’язки сесія ротується, після видалення входу інші сесії відкликаються.
- Приватність старих API — за USER_CORE /api/players, /api/aggregate, /api/status та last_data не показують прив’язані ігри. Підсумок опитування в last_errors, last_poll.active та подіях poll_error без account_id не містить прив’язаних account_id, бо за ними WG відкриває нік, /api/records і /api/battle відповідають 404, деталі бою мають private, no-store. Без USER_CORE відповіді побайтово збігаються з трекером. Власник отримає свої дані через маршрути профілю у Phase 05.

## Phase 04 — ігрові акаунти

CONFIRMED тестами й на staging, ручна перевірка власником очікує ([TESTING](TESTING.md#phase-04)). Рішення в [ADR-011 і ADR-012](../DECISIONS.md#adr-011), безпека BattleSync в [окремому документі](BATTLESYNC_SECURITY.md).

- Маршрути [games.js](../worker/src/auth/games.js) під /api/auth/games/ — основний акаунт, від’єднання, пауза й відновлення, ключі BattleSync. Кожен запит обмежений грою користувача сесії, чужий account_id дає 404. Інваріанти тримають тригери міграції 0004, а не код маршрутів.
- Прив’язка лишається за WG OpenID з Phase 03. Гра іншого власника дає game_owned без змін. Збіг пошти нічого не об’єднує.
- Автозбір — тригер link_game вмикає players.active у чинному опитуванні, окремого збирача немає. Пауза зберігається в player_state з причиною й автором, тому повторна прив’язка її не скидає.
- Опитування за USER_CORE пропускає ігри на паузі й захищає кожну транзакцію запису гравця guard-рядком у write_guards від гонки з паузою, відновленням і паралельним опитуванням.
- Приватність старих API тепер тримається на player_state, який переживає від’єднання.
- /api/auth/me повертає ігри з регіоном, ніком, слотом, основним акаунтом, станом збору (paused, stopped, starting, collecting), наявністю WG-входу й живими ключами без їхніх значень.
- Сторінка акаунта ([auth.js](../docs/js/auth.js)) показує два слоти, дії з підтвердженням для паузи, від’єднання й відкликання ключа, недоступні дії вимкнені з поясненням, стани завантаження, порожній, успіх і помилка. Без редизайну Phase 05.
- Помилки 500 за USER_CORE не повертають текст винятку.
