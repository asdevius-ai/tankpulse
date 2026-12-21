# Перевірки TankPulse

## Playwright E2E з Phase 05

Статус — ADR-013 ACCEPTED, інфраструктуру 05.1 розроблено (див. «Phase 05.1» нижче). Список нижче — вимоги. Погоджено 2026-12-21: @playwright/test 1.65.2 точно, Chromium, e2e/, окремий CI-job, локальний HTTPS, синтетичні дані, артефакти лише при помилках на 3 дні, Miniflare/workerd-тести лишаються для того, що node:sqlite не відтворює.

Порядок завершення фази — реалізація, unit, інтеграційні, E2E, регресія, безпека й приватність, аудит другим AI-агентом, мінімальне ручне тестування власником, документація й Notion, commit, push і CI, погодження власником.

Вимоги до інфраструктури:

- ізольоване середовище — локальний Worker з Miniflare чи окремий staging з окремими D1, секретами й bindings, лише синтетичні дані, жодного production;
- створення й очищення тестових користувачів і даних, окремий контекст браузера на кожну сесію, тест двох користувачів одночасно;
- screenshots, traces і HTML-звіт лише при помилках, перед збереженням артефактів — перевірка, що в них немає секретів, cookies, токенів і справжніх даних;
- GitHub Actions поряд із [tests.yml](../.github/workflows/tests.yml), секрети лише з CI Secrets, артефакти з коротким строком зберігання;
- локальний запуск однією командою;
- WG, Google і Resend — fixtures, mocks чи sandbox, платежі лише тестовий режим провайдера, без неконтрольованих запитів назовні;
- flaky-тест розслідується й виправляється, автоповтор не маскує помилку.

Покриття, у міру появи функцій: реєстрація й вхід, профіль, ігрові акаунти WG, ключі BattleSync, пауза й відновлення, приватність і права, друзі, рейтинги й порівняння, сповіщення, досягнення, підписки, адмінпанель, мобільна адаптація, основні сценарії. Регресію фаз 02–04 додавати поступово.

Ручне лишається для реальних боїв WoT, реальних зовнішніх авторизацій, дизайну, інтеграцій поза sandbox і критичних сценаріїв перед production-релізом. Власнику — один короткий консолідований чекліст після всіх автоматичних перевірок.

Частку автоматизації (ціль 90–95% технічно автоматизованих перевірок) не заявляти без вимірювання, наприклад за переліком перевірок фази з позначкою «авто» чи «вручну».

## Phase 05.2 — регресійне E2E

Статус — IN_REVIEW 2026-12-21. Матриця покриття Phase 02–04 — [E2E_COVERAGE](E2E_COVERAGE.md). CONFIRMED локально (Windows, Node 26.15.0): `npm test` 88/88, `CI=true npx playwright test` 60/60 тричі поспіль без повторів (1,5 хв, 1,1 хв, 1,1 хв при двох воркерах), `npm audit` 0. Нових E2E-тестів 51 (було 9), разом E2E 60 і 88 `node --test`, тобто 148 автоматичних перевірок, не рахуючи Python і Miniflare-скриптів.

Файли в e2e/: smoke (4), isolation (5), network (5), auth-email (7), auth-providers (8), sessions (9), games (6), pause (3), battlesync (4), privacy (6), artifact-scan (3). Допоміжне — [helpers.mjs](../e2e/support/helpers.mjs), [server.mjs](../e2e/support/server.mjs), [fixtures.mjs](../e2e/fixtures.mjs).

Як побудовано:

- Користувачі для сценаріїв без акценту на вході створюються в процесі тесту через `userStore` і `issueSession`, тобто так, як Worker після підтвердженого входу, і входять у браузер через cookie. Жодного «чорного ходу» у production-коді немає. Сценарії входу проходять через UI.
- Google і WG: браузерні переходи на accounts.google.com і eu.wargaming.net перехоплює route, який відповідає 302 на справжній callback Worker. Спроба, state і HttpOnly cookie працюють як у реальному потоці. Скасування, підроблений state і повтор callback перевірені.
- Час: прострочення посилань, сесій і вікна свіжого входу відтворюються зсувом збережених міток у БД (`age.*` у helpers). Реального очікування й підміни годинника процесу немає. Обмеження: перевіряється порівняння сервера зі збереженими мітками, а не поведінка годинника.
- Збір: `app.world` — світ WG-double, `app.world.poll()` запускає справжній poll проти нього, тож baseline, пауза й відсутність наздоганяння перевірені на справжньому SQL. Гонки з паралельним poll лишаються в `user-races.mjs`.
- Автоматична перевірка наприкінці кожного тесту: браузер не звертався за межі тестового origin, а Worker не намагався викликати чужий хост (тести, що це провокують, оголошують це явно).
- Мутаційна перевірка (вручну, зміни відкочено): вимкнений фільтр приватності й видалений фільтр за користувачем у `ownedGame` змушують E2E падати.

Додаткова ізоляція 05.2: браузер запускається з мертвим локальним проксі для всього, що не loopback, тож IP-адреси, IPv6, WebSocket, EventSource, redirect, beacon, `<img>` і `<script>` до інших хостів падають із ERR_PROXY_CONNECTION_FAILED ще до сокета, окремо від Playwright route. Double Resend відмовляє одержувачам не з @example.test, double WG — account_id від мільйона. Заява про ізоляцію обмежена: це ізоляція Chromium і процесу Worker, не брандмауер ОС. Node-процес тестів має звичайний доступ до мережі, захист — глобальний fetch з allow-list і відсутність залежностей зі своїми з’єднаннями. Повна мережева ізоляція вимагала б контейнера або правил ОС і не забезпечена.

Артефакти: у CI trace вимкнено (E2E_TRACE=1 вмикає), лишаються screenshot і HTML-звіт лише при failure. Перед upload [scan-artifacts.mjs](../e2e/scripts/scan-artifacts.mjs) сканує вивід, включно зі вмістом zip, на форми реальних ключів (Resend, Google, GitHub, приватні ключі), production-хости, WG application id і значення секретоподібних змінних середовища job. Знахідка блокує upload. Сканер сам покритий тестами. Обмеження: скан доводить відсутність відомих шаблонів, а не синтетичність даних; вона тримається на побудові фікстури. Хост production у шаблонах означає, що збій isolation-тесту, чий source містить ці URL, не буде опублікований як артефакт, а лишиться в логу.

Знайдені дефекти: нових серверних або продуктових дефектів не виявлено, змін worker/, docs/ і staging/ немає. Підтверджено наявні UX-проблеми Phase 05.7 (тест фіксує поточну поведінку): кнопка видалення останнього способу входу видима й лише сервер відмовляє, повторний вхід замість reauth, повідомлення «reauth_required» загальне. Помилки самих тестів, знайдені й виправлені під час роботи: застарілий припущений DNS для APIRequestContext (Node не використовує резолвер Chromium, тому тестовий хост — localhost), гонка в network-тесті після невдалої навігації (виправлено окремою сторінкою на кожну спробу), а також відкриті/закриті `<details>` у BattleSync.

Залишається ручним: реальні Google, WG, лист, бої WoT і мод у клієнті, дизайн, production-сумісність мода 0.4.0, копія production-даних.

Обмеження 05.2: `node:sqlite` ≠ workerd (гонки — `user-races.mjs`), mock не доводить реальної інтеграції, мобільний проєкт і інші браузери не додані, E2E не охоплюють нових можливостей профілю (їх немає до 05.3+).

## Phase 05.1 — Playwright E2E

Статус — COMPLETED 2026-12-21 (власник погодив). CONFIRMED локально на Windows, Node 26.15.0: `npm test` 88/88, `npm run test:e2e` 9/9 тричі поспіль без повторів, `npm audit` 0 вразливостей. CI на 2457c5a зелений: Tests 32 с, E2E 5 хв 54 с (основна частина — apt і Chromium у `playwright install --with-deps`), 9/9 E2E без повторів.

Команди:

Команда | Дія
---|---
npm test, npm run test:unit | node --test tests/*.test.mjs, без залежностей і браузера
npm run test:e2e | Playwright, Chromium
npm run test:all | обидва по черзі
npm ci && npx playwright install chromium | одноразова підготовка

Версії (exact, package-lock.json): @playwright/test 1.65.2 (playwright-core приходить транзитивно, окремо не додавався), selfsigned 5.5.0 для одноразового сертифіката localhost (уже використовувався в session-origins.mjs без декларації). Chromium 158. Перевірено 2026-12-21: версії в npm, release notes 1.65–1.66 (breaking-зміни нас не зачіпають), 1.65.2 вийшла 2026-12-01, `npm audit` — 0.

Середовище: [server.mjs](../e2e/support/server.mjs) запускається у процесі Playwright-воркера: HTTPS на localhost із випадковим портом, статика docs/ з підмінним config.js (API_BASE = origin), справжній Worker (worker.fetch) на node:sqlite із міграціями 0001–0004 і fixture. Нова база, порожня пошта й нові mock-провайдери на кожен тест, окремий сервер на воркер. Seed або control-маршрутів немає, тести звертаються до db і mail напряму. Origin, CSRF і Secure-cookie працюють без підміни протоколу. AUTH_SECRET випадковий на запуск, секретів CI не потрібно.

Захист від production, чотири рівні:

1. Frontend — config.js відповідає лише самому origin, WG_API вимкнений.
2. Worker harness — глобальний fetch процесу пропускає лише три хости mock-провайдерів, решта кидає помилку й фіксується.
3. Mock — харнес тестів відхиляє невідомі шляхи.
4. Браузер — `--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost` (незалежно від Playwright) плюс context.route, що перериває чужі origin.

Негативні тести [isolation.spec.mjs](../e2e/isolation.spec.mjs): production Worker, GitHub Pages, WG EU і COM, poliroid.me і довільний origin недосяжні з браузера (з маршрутизацією й без неї) і з Worker-процесу, протокол http і підроблений хост провайдера відхилено, config.js не містить production-адрес. Smoke [smoke.spec.mjs](../e2e/smoke.spec.mjs): сторінка без помилок і зовнішніх запитів, реєстрація поштою з реальним PBKDF2 у браузері, cookie Secure HttpOnly SameSite=Lax, вихід, два незалежні контексти, чиста база на тест. Обмеження: mock не доводить реальної інтеграції, мережевий сокет Node-процесу окремо не блокується (захист — глобальний fetch і відсутність залежностей, що відкривають власні з’єднання).

Артефакти: screenshot і trace лише при помилці, відео вимкнено, retries 0, звіт HTML у e2e-results/ (в .gitignore). CI [e2e.yml](../.github/workflows/e2e.yml) — окремий job, permissions: contents read, без секретів, артефакти лише при failure, retention 3 дні. Trace зберігає cookies і тіла запитів синтетичних користувачів; безпека трасувань тримається на відсутності реальних секретів і даних, а не на редагуванні.

Не охоплено 05.1: регресійні сценарії фаз 02–04 (05.2), Google і WG-редиректи в браузері через page.route (05.2), мобільний проєкт і інші браузери, Miniflare/workerd-тести лишаються окремим скриптом [user-races.mjs](../tests/user-races.mjs).

## Phase 04

Phase 04 · COMPLETED 2026-12-21, ручну перевірку власником на staging пройдено, власник погодив завершення. CONFIRMED локально — node --test tests/*.test.mjs 88/88 на Node 26.15.0, також із TEST_USER_CORE=1. Python 2.7 test_offline, test_sender, test_core_stub — успішно. Miniflare user-races з гонками Phase 04 — успішно тричі поспіль. wrangler d1 migrations apply 0001–0004 на порожньому --persist-to — успішно.

[games.test.mjs](../tests/games.test.mjs) застосовує 0001–0004 до node:sqlite і підміняє WG локальним fetch. Перевірено:

- сценарії A–F — перший вхід WG, друга гра з Google-профілю, конфлікт власника game_owned, повтор прив’язки, відмова третьому слоту;
- основний акаунт — перша гра стає основною, перемикання, підняття іншої гри після від’єднання основної, заборона зняти основну без заміни;
- від’єднання — історія, players і mod_battles збережені, старі API не повертають акаунт, 409 wg_login_linked, поки є WG-вхід цього акаунта, правило останнього входу;
- пауза — опитування й BattleSync зупинені, друга гра працює, відновлення бере новий базовий знімок, ручна пауза переживає повторну прив’язку, інший власник не успадковує паузу й історію лічильника;
- гонка опитування з паузою та між двома опитуваннями — write_guards відкочує запис, skipped без помилки;
- помилки й ліміти WG — повтори, REQUEST_LIMIT_EXCEEDED, жодної вигаданої історії;
- маршрути — Origin, CSRF, свіжий вхід для від’єднання й ключів, ліміти games:user і bstoken:user, чужий account_id дає 404;
- BattleSync — 403 без ключа з тілом як для невідомого акаунта, 401 для хибного, чужого й відкликаного ключа на будь-якому account_id, 503 до базового знімка, before_tracking, дублікати, підміна account_id, пауза, ліміт двох ключів, видалення ключів при від’єднанні, legacy без ключа;
- без USER_CORE відповіді незмінні, міграція 0004 на копії бази Phase 03, ворота staging для /_poll, cron і /battle.

Червоне до виправлення, зелене після — сценарій регресії на коді a032a2f і на поточному коді.

| Перевірка | a032a2f | Phase 04 |
|---|---|---|
| /api/records прив’язаного акаунта після від’єднання | 200 | 404 |
| Ручна пауза після повторної прив’язки | скинута | збережена |
| POST /battle прив’язаного акаунта без ключа | 200 | 403 |
| is_primary першої гри | 0 | 1 |
| Конфлікт власника гри | conflict | game_owned |

[user-races.mjs](../tests/user-races.mjs) на workerd SQLite — паралельні перемикання основної гри, пауза й відновлення одночасно (гра без паузи завжди має новий базовий знімок), три паралельні створення ключа (2×201, 1×409), запис після відкликання ключа, від’єднання основної гри з одночасним перемиканням на неї (від’єднання проходить, основною лишається інша гра), пауза між читанням і записом опитування. Текст помилки workerd розпізнається як guard.

Google OIDC звірено з [документацією Google](https://developers.google.com/identity/openid-connect/openid-connect) 2026-12-21. Код перевіряє iss в обох допустимих формах, aud, azp, exp, iat, nonce і бере sub як ідентифікатор. Google вимагає перевіряти ID token, «unless you know that they came directly from Google». Токен приходить напряму з token endpoint, тому підпис не перевіряється (ADR-010). Пошта береться лише за email_verified і не використовується як ідентифікатор.

### Маршрути Phase 04

Усі POST із точним Origin і X-CSRF-Token, лише за USER_CORE.

Маршрут | Дія
---|---
POST /api/auth/games/primary | Основний акаунт, тіло {region, account_id}
POST /api/auth/games/unlink | Від’єднання, потрібен вхід не старше 15 хв, без WG-входу цього акаунта
POST /api/auth/games/pause, /resume | Пауза й відновлення збору однієї гри
POST /api/auth/games/tokens/create | Ключ BattleSync, показується один раз, свіжий вхід, до двох живих
POST /api/auth/games/tokens/revoke | Відкликання ключа за id
POST /battle | Для прив’язаних акаунтів Authorization: Bearer bs1_…

### Staging Phase 04

2026-12-21 · D1 01156683-d7c2-4535-845e-3bcfe35bcea2 · Worker tankpulse-phase02-staging.

1. wrangler whoami, d1 list, secret list (лише назви) — staging D1, binding DB, без routes і cron, production-секретів немає.
2. Резерв before-0004.sql (36915 байт) у локальному каталозі TankPulse/phase02-01156683 під LOCALAPPDATA і bookmark Time Travel 00000009-00000000-00005148-66684834909910e63c517259bca1e7f4. Копію відновлено в окремий --persist-to, лічильники 12 таблиць збіглися з віддаленою D1. 0004 на копії — quick_check ok, foreign_key_check порожній.
3. 0004 застосовано до staging D1. Результат такий самий, як на копії — 3 player_state на 3 ігри, 2 основні на 2 профілі, records і players незмінні.
4. Worker d43d6632 — Phase 04 без опитування. Перевірка приватності з X-Stage-Key — /api/players без прив’язаних, /api/status без їхніх account_id, /api/records 404, /api/aggregate такий самий, як для неіснуючого акаунта, POST /battle з хибним ключем 401 для прив’язаного й невідомого акаунта, нічого не записано, без ключа воріт 404.
5. Secret STAGE_POLL_ACCOUNTS — одна гра профілю власника. Worker 241e3840 з STAGING_POLL=enabled. Ручний POST /_poll — 200, 1 гравець, 2 виклики WG, 0 повторів і помилок. Базовий знімок 68 танків, records 0. Без ключа 404. Наявне 14-денне очищення events прибрало синтетичний діагностичний рядок фікстури з ts=1, він є в резерві.
6. Worker 6478f2b9 з cron */5 і STAGE_POLL_UNTIL на 60 хв. Тик о 03:10 UTC одразу після розгортання не відбувся, тик о 03:15 записав last_poll — 1 гравець, 1 виклик WG (лише account/info, нових боїв не було), 0 помилок. Цього достатньо для перевірки, тому cron вимкнено раніше строку.
7. Worker 20cd3897 без STAGING_POLL — crons: [], STAGE_POLL disabled, POST /_poll з X-Stage-Key дає 404. Усього реальних викликів WG для опитування — 3.
8. Квоти за 24 год за wrangler d1 info, обидві D1 акаунта разом — близько 13,5 тис. запитів читання, 89 тис. прочитаних і 2,5 тис. записаних рядків, сумарно 0,9 MB. Ліміти Free — 5 млн читань і 100 тис. записів на добу. Кількість запитів Workers токеном account (read) не перевірялась. Платних послуг і зміни тарифу немає.

Не підтверджено на staging — запис реального бою з різниці опитування (records лишилось 0) і приймання справжнього бою від мода з ключем. Це кроки ручної перевірки власника.

```powershell
$env:STAGING_D1_ID = '01156683-d7c2-4535-845e-3bcfe35bcea2'
$env:STAGING_URL = 'https://tankpulse-phase02-staging.koshyk-connector.workers.dev'
# Manual poll build
$env:STAGING_POLL = 'enabled'; node staging/build.mjs
# Temporary cron, at most 3 hours
$env:STAGING_CRON = '*/5 * * * *'; $env:STAGING_POLL_UNTIL = [DateTimeOffset]::UtcNow.AddHours(1).ToUnixTimeSeconds(); node staging/build.mjs
# Back to no polling
Remove-Item Env:STAGING_POLL, Env:STAGING_CRON, Env:STAGING_POLL_UNTIL; node staging/build.mjs
npx wrangler deploy --config staging/build.local/wrangler.json
```

Відкат — перерозгорнути без STAGING_POLL. Схема 0004 лише додає таблиці й тригери, дані трекера не змінює. У разі пошкодження D1 відновити before-0004.sql на окремій копії або Time Travel до bookmark за [планом](USER_SYSTEM_MIGRATION.md).

### Підготовка тестового бою

2026-12-21 · агент.

1. Secret STAGE_POLL_ACCOUNTS містить обидві гри профілю власника. Перший запис через конвеєр з node не спрацював (POST /_poll давав 404), повторний запис з файлу — так.
2. Worker 3ad22957 з ручним опитуванням. POST /_poll — 2 гравці, 3 виклики WG, 0 помилок. Базові знімки — 68 і 496 танків, records 0, паузи немає.
3. Мод перезібрано з HEAD (mod/dist, 82283 байти). Резервна копія мода 0.3.0 і всієї теки mods/configs/asdev1us.battlesync (39 файлів, розмір збігся) у Documents/TankPulse/battlesync-backup-20261221-112118. Outbox був порожній, усі 11 збережених боїв уже в sent.txt, тож перший запуск не перешле старі бої на staging. Мод 0.4.0 у mods/2.4.2.2, 0.3.0 прибрано з теки гри.
4. config.json без BOM — server_url staging, stage_key з локального DPAPI-сховища, account_tokens з порожніми значеннями для обох ігор. Python 2.7 читає файл, адреса staging, stage_key валідний.
5. Мод має лише дві мережеві адреси, обидві від server_url — server_url/api (перевірка без ключів, на staging дає 404 і це очікувано) та server_url/battle з ключами. Поки server_url вказує на staging, ключ staging і ключі BattleSync не можуть потрапити на production. Якщо config.json не читається, мод бере значення за замовчуванням без ключів.
6. Worker 2ac83ef0 з cron */5, автозупинка STAGE_POLL_UNTIL о 11:22 UTC.

Повернення до production після тесту — у config.json повернути server_url https://wn8-tracker.koshyk-connector.workers.dev, видалити stage_key і account_tokens (або залишити порожніми), перезапустити гру. Повернення 0.3.0 — з резервної копії. Бої, надіслані на staging, на production не підуть, production-трекер запише їх з API без деталей мода.

### Ручна перевірка власником — результати

2026-12-21 · manual owner-verified на staging, реальний WG EU, мод 0.4.0 у клієнті WoT 2.4.2.2. Бої грав і ключі створював власник. Агент лише запускав контрольовані ручні poll і читав staging D1 та файли мода, у звіт потрапили агрегати без пошти, ніків, subject, ip_hash, account_id й значень ключів.

Крок | Підтверджено
---|---
Два WG-акаунти в одному профілі, зміна основного, незалежні пауза й відновлення, ключ BattleSync | Власник. Агент читанням D1 — 2 гри, 1 основна, 1 живий ключ
Перший бій з ключем | BattleSync передав бій, WG оновив лічильник на 1, records 1 (mod, final), mod_battles 1 з деталями 45 КБ, rec_battles 1
Пауза гри й бій | Мод отримав 200 ignored з приміткою paused, outbox 0, файл бою позначено надісланим. На сервері нових записів немає, poll опитав лише другий акаунт (players 1, 1 виклик WG)
Відновлення | Новий baseline, лічильник 2709 разом з боєм з паузи, у records і mod_battles його немає
Бій після відновлення | Записано, records 2, mod_battles 2, rec_battles 2, дублів 0
Бій з відкликаним ключем | Мод отримав HTTP 401 (за журналом мода), бій лишився в outbox (52 КБ, без ключів у файлі), last_used_at відкликаного ключа не змінився. Poll записав бій з WG API без деталей (source api), rec_battles 3
Новий ключ і повторне надсилання | Бій з черги надіслано при старті гри, last_used_at оновлено, запис api замінено записом mod з деталями 39 КБ, records 3, mod_battles 3, rec_battles 3, дублів 0
Від’єднання після видалення WG-входу | Гру від’єднано, системна пауза unlinked, ключі гри видалено каскадом (0 рядків), 3 записи, 3 mod_battles з деталями й знімок збережено, друга гра стала основною, email, Google і WG другої гри чинні, poll опитав одну гру, дані другої не змінились, старі API закриті для гри (404 для records і battle, aggregate як для невідомого акаунта)
Повторна прив’язка через WG | Той самий профіль і той самий запис гравця (users 4, players 4, ігри 4), історія на місці, пауза знята, новий baseline зі свіжим лічильником (2711), ключів 0, контрольований запит зі старим ключем дав 401 без запису, WG-вхід знову чинний

Результат знеособленого читання staging D1 після всіх кроків — quick_check ok, foreign_key_check порожній, жодного профілю з понад двома іграми чи без однієї основної, дублікатів гри й боїв немає, прив’язаних ігор без player_state немає.

### Межі перевірки й невирішене

- Автозупинка опитування. Cron */5 працював до STAGE_POLL_UNTIL 11:22:19 UTC. Останній poll від cron о 11:20:10, після дедлайну last_poll не змінився за плановими тиками 11:25 і далі. Пропущений тик не лишає сліду, тож те, що тик спрацював і відмовився, прямо не бачили. Сам тригер лишався зареєстрованим до перерозгортання. Тому прибрано його перерозгортанням.
- Відмова link denied з причиною already_linked тричі в журналі — очікувана поведінка. Власник входив у WG під вже прив’язаним акаунтом (браузер WG запам’ятовує останній вхід), сервер відмовив і не змінив нічого, наступна спроба під іншим акаунтом пройшла. Одна відмова callback з причиною cancelled — власник скасував вхід на сторінці WG. Дефекту немає, покрито тестами auth і games. Підказка в інтерфейсі — у backlog Phase 05.
- Старий ключ після від’єднання відновитись не може. Рядок видаляється разом з грою (ON DELETE CASCADE), у БД лишався лише SHA-256, нова прив’язка створює новий рядок game_accounts, а ключі створюються лише явно. Новий автотест «a token deleted by unlink never comes back…» (червоного стану не мав, бо це перевірка існуючої властивості) і ручний запит зі старим ключем на staging, 401.
- Від’єднання вручну призупиненої гри й збереження ручної паузи після повторної прив’язки перевірені лише автотестом (manual pause survives unlink and re-linking). На staging цей сценарій власник не проходив.
- Для другої гри ключ не створювався й бій через BattleSync не надсилався. Її перевірено лише опитуванням, нових боїв у неї не було, тож запис боїв WG для неї не перевірено.
- Власник не має переглянути свою історію на сайті. Старі API закриті для всіх, зокрема власника, власні маршрути з’являться у Phase 05.
- Сумісність мода 0.4.0 з production-бекендом перевірено лише порівнянням коду. Тіло й адреса запиту від 0.3.0 не змінились, заголовки додаються лише за наявності ключів, а production запитів не надсилали. Живу перевірку виконає власник перед використанням мода 0.4.0 на production.
- Міграцію 0004 перевірено на порожній БД, на копії Phase 03, відновленій копії staging з реальними даними власника, на самому staging. На копії production-даних не перевірялась, бо доступ до production D1 заборонено фазою.
- Реєстрація з пошти першою з реальною доставкою листа не проходила.

### Обов’язкові перевірки перед production-релізом

Завершення Phase 04 не дозволяє deployment у production. Production не має міграцій 0002–0004, а мод 0.4.0 не перевірявся на живому production-бекенді. Перед будь-яким перенесенням потрібне окреме погодження власника й усе нижче.

1. Окремий план міграції production за [USER_SYSTEM_MIGRATION](USER_SYSTEM_MIGRATION.md): резервна копія D1 і Time Travel bookmark, перевірка на копії production-даних (досі не робилась), тести цілісності, план відкату чи відновлення. Міграції 0001–0003 не редагувати.
2. Рішення за ADR-009 для production і окремі секрети, bindings і URL через конфігурацію середовища. Staging-секрети й `STAGE_KEY` у production не переносити.
3. Перевірка ADR-011 для production: перехід мода на ключі BattleSync потребує плану сумісності зі старими встановленнями мода без ключа. Живу сумісність 0.4.0 з production-бекендом перевірити до публікації мода, а не лише порівнянням коду.
4. Сценарії, які на staging не проходили: від’єднання вручну призупиненої гри й повторна прив’язка, бій другої гри через BattleSync, реєстрація з пошти з реальною доставкою листа, реальна відмова тика cron після дедлайну.
5. Повна регресія (`node --test tests/`, також із `TEST_USER_CORE=1`, Python 2.7, Miniflare, E2E з Phase 05), перевірка приватності прямих запитів до всіх маршрутів читання, CSRF, XSS, повторів і лімітів.
6. Квоти Cloudflare Free (D1 читання й записи, запити Workers) і ліміти WG API з урахуванням реального трафіку. Квоту запитів Workers токен account (read) не показує, потрібен доступ до панелі.
7. Приймання власником на staging з консолідованим чеклістом за ADR-013, потім окреме рішення про production.

### Завершення staging і локального мода

2026-12-21.

- Worker 3f373fae без STAGING_POLL, STAGING_CRON і STAGING_POLL_UNTIL. Перевірено crons: [] у зібраній конфігурації, STAGE_POLL disabled, POST /_poll дає 404 як з ключем доступу, так і без, ворота працюють (players без ключа 404). last_poll лишився 11:35:10 UTC, після перерозгортання опитувань немає. Secret STAGE_POLL_ACCOUNTS лишається, без STAGING_POLL він не діє. Staging D1 і всі тестові дані збережено.
- Мод 0.4.0 лишено. config.json відновлено з резервної копії (server_url production, без stage_key і account_tokens), байти збігаються з копією. Решту резерву не відновлювали: у ньому sent.txt з 11 записами, а зараз їх 15, повне відновлення призвело б до надсилання чотирьох боїв зі staging на production. Перед змінами гру закрито, outbox порожній, усі 15 збережених боїв позначені надісланими. Гру не запускали й запитів на production не надсилали.
- Квоти за 24 год. Staging D1 — 23745 прочитаних і 2049 записаних рядків, 2082 і 406 запитів. Production D1 wn8 за метаданими акаунта — 97846 прочитаних і 1753 записаних рядків (не змінювалось цією роботою). Ліміти Free — 5 млн читань і 100 тис. записів за добу. Квоту запитів Workers токен account (read) не показує. Викликів WG від staging за тест порядку 70–80 (cron кожні 5 хв і ручні poll по 1–3), точний лічильник не ведеться, ліміти застосунку WG не наближались, помилок REQUEST_LIMIT_EXCEEDED не було.
- Сканування файлів репозиторію, робочої теки, scratch і теки мода на значення STAGE_KEY та формат ключа BattleSync — збігів немає, у історії Git ключ не знайдено.

## Phase 03

Phase 03 · COMPLETED 2026-12-21. CONFIRMED локально — node --test tests/*.test.mjs, 72/72 на Node 26.15.0, також із TEST_USER_CORE=1. [auth.test.mjs](../tests/auth.test.mjs) застосовує 0001–0003 до node:sqlite і замінює Google, WG та Resend локальним fetch. Перевірено реєстрацію з одноразовим посиланням, нейтральні відповіді, вхід, відновлення з відкликанням сесій, зміну пароля, ліміти за поштою, IP і загальним бюджетом листів, Origin і CSRF, Google з PKCE, state та nonce, підміну claims і повтор callback, WG з обов’язковим state у шляху callback, перевіркою токена через prolongate, відкликанням токенів і ігноруванням account_id із запиту, відмову чужому callback без state під час живої прив’язки, два слоти, відмову злиття за поштою, чужі identity, повернення гри після unlink, останній вхід, свіжий вхід для прив’язки, список і відкликання сесій, вихід з усіх пристроїв, ворота staging та приватність старих маршрутів, зокрема відсутність прив’язаних account_id у last_errors, last_poll і подіях poll_error. [sessions.test.mjs](../tests/sessions.test.mjs) перевіряє ротацію, строки й CSRF. Mock-тести не доводять роботу реальних провайдерів.

[user-races.mjs](../tests/user-races.mjs) у Miniflare застосовує 0001–0003 і повторює гонки. Wrangler на новому порожньому --persist-to застосував 0001–0003 без залишку.

Ключ у браузері виводиться з 600000 ітерацій PBKDF2 за [ADR-009](../DECISIONS.md#adr-009). У тестах 1000 ітерацій, сервер перевіряє лише формат. Для API потрібні USER_CORE=enabled, AUTH_SESSIONS=enabled, APP_ORIGIN без кінцевої риски й AUTH_SECRET від 32 символів. Провайдери вмикаються наявністю секретів GOOGLE_CLIENT_ID і GOOGLE_CLIENT_SECRET, WG_APPLICATION_ID, RESEND_API_KEY. Листи надсилаються лише на адреси з EMAIL_ALLOWLIST або всім за EMAIL_DELIVERY=all. Початкові строки сесій — 30 хв без активності, максимум доба. Прив’язка й видалення способу входу потребують входу не старше 15 хвилин.

### Маршрути

Метод і шлях | Призначення
---|---
GET /api/auth/config | Доступні способи входу й параметри KDF
POST /api/auth/email/register, /password/forgot | Лист з одноразовим посиланням, завжди 202
POST /api/auth/email/inspect, /email/complete | Перевірка посилання, завершення реєстрації, прив’язки або відновлення
POST /api/auth/login, /password/change | Вхід за паролем, зміна з поточним паролем і CSRF
POST /api/auth/email/link | Додати пошту до профілю, сесія, CSRF, свіжий вхід
POST /api/auth/google/start, /wg/start | Початок входу або прив’язки, cookie __Host-tankpulse-attempt на 10 хвилин
GET /api/auth/google/callback, /wg/callback | Одноразове завершення, перехід на /#/auth/result/код
GET /api/auth/me | Профіль, способи входу, ігри та сесії власника
POST /api/auth/identities/remove, /sessions/revoke, /logout, /logout-all, /refresh | Керування входами й сесіями з CSRF

### Staging

2026-12-21 — резерв before-0002-0003.sql у локальному каталозі TankPulse/phase02-01156683 під LOCALAPPDATA збігся з after.sql Phase 02 і пройшов репетицію 0002 та 0003 на копії. На D1 01156683-d7c2-4535-845e-3bcfe35bcea2 застосовано 0002 і 0003, quick_check та foreign_key_check без помилок, кількість рядків трекера незмінна. Додано випадковий секрет AUTH_SECRET без виведення значення. Worker версії fcc55870 з USER_CORE та AUTH_SESSIONS, без cron і observability.

```powershell
$env:STAGING_D1_ID = '01156683-d7c2-4535-845e-3bcfe35bcea2'
$env:STAGING_URL = 'https://tankpulse-phase02-staging.koshyk-connector.workers.dev'
node staging/build.mjs
npx wrangler deploy --dry-run --config staging/build.local/wrangler.json
npx wrangler deploy --config staging/build.local/wrangler.json
node tests/staging.mjs auth
```

Не використовувати --secrets-file під час deploy, секрети Cloudflare успадковуються. Для node tests/staging.mjs потрібні STAGING_SECRETS з тимчасовим JSON зі STAGE_KEY, розшифрованим з stage.dpapi через ConvertTo-SecureString, і NODE_PATH з playwright-core. Видалити тимчасовий файл після запуску. Режим auth перевіряє 404 без доступу, ворота в Chrome й Edge, проходження воріт під час переходу з іншого origin на WG callback і на посилання з листа, Origin на POST зі сторінки, адреси початку Google і WG, живу відповідь WG auth/login, callback без cookie, нейтральну реєстрацію та приховування прив’язаних ігор. Режим final з Phase 02 очікує видимого гравця, тому після 0003 не застосовується.

Відкат — вимкнути AUTH_SESSIONS або USER_CORE у build.mjs і повторно розгорнути, відкликати сесії, залишивши таблиці. У разі пошкодження D1 відновити before-0002-0003.sql на окремій копії за [планом](USER_SYSTEM_MIGRATION.md).

### Ручна перевірка власником

2026-12-21 · manual owner-verified · ізольований staging tankpulse-phase02-staging, Worker fcc55870 (розгорнуто за хвилину до коміту 64b2d34, який його фіксує в HANDOFF, побайтово не звірялося) і версія aca14043 після додавання секрету EMAIL_ALLOWLIST. Власник особисто пройшов сценарії нижче з реальними Google, WG EU і Resend. Це не автоматичні тести й не дії агента. Агент лише звірив знеособлений журнал аудиту й стан D1 читанням.

- Вхід через Wargaming EU створив профіль і автоматично прив’язав гру до слота 1.
- Google прив’язано до наявного профілю, потім реальний вхід через Google.
- Пошту додано з доставкою листа Resend і підтвердженням, встановлено пароль.
- Повторний вхід поштою, Google і WG відкриває той самий профіль.
- Відновлення пароля через лист, власник перевірив старий і новий паролі.
- Дві незалежні браузерні сесії, вихід з усіх пристроїв, після оновлення сторінок обидві сесії завершені.

Налаштування провайдерів від власника — секрет EMAIL_ALLOWLIST у Cloudflare, Authorized redirect URI Google https://tankpulse-phase02-staging.koshyk-connector.workers.dev/api/auth/google/callback. У застосунку WG типу Mobile немає полів домену чи адреси повернення, redirect_uri з state у шляху WG прийняв без реєстрації. Відправник Resend onboarding@resend.dev без власного домену.

CONFIRMED читанням staging D1 01156683-d7c2-4535-845e-3bcfe35bcea2 після тестів власника, лише агрегати без пошти, ніків, subject та ip_hash.

- Аудит за 406 с одного actor — wg register, google link, mail_link_email ok без reason, email link, логіни email, google і wg, mail_reset ok без reason, password_reset, ще два email-логіни, logout_all. Відмов, rate_limited і помилок провайдерів у вікні тестів немає. Дев’ять mail_register suppressed і дев’ять відмов email-логіну з синтетичними адресами належать автоматичним перевіркам до EMAIL_ALLOWLIST.
- Відмова старого пароля після відновлення не залишила запису login denied, тож сервер цю спробу не бачив. Відмову старого пароля після reset підтверджує автоматичний тест.
- Чотири users — профіль власника з email, google і wg та три синтетичні з Phase 02. Один профіль на всі способи входу, дублікатів email немає, WG-identity без GameAccount і GameAccount без players немає. Гра власника в слоті 1, is_primary 0, players.active 1 через тригер, базовий знімок відсутній, бо на staging немає cron.
- Шість сесій власника відкликані, живих сесій 0. Дві останні відкликав logout_all в одну секунду. Спроби email-посилань link_email і reset використані.
- PRAGMA quick_check ok, foreign_key_check порожній, d1_migrations 0001–0003, wrangler d1 migrations list без нових міграцій, сім тригерів на місці. Meta last_poll і подій poll_error на staging немає.
- Реєстрація з пошти першою з реальною доставкою не проходилася, той самий шлях sendMail підтверджено листами link_email і reset, решту покривають mock-тести.

Тести BattleSync на Python 2.7, Miniflare user-races і wrangler d1 migrations apply на порожньому --persist-to повторено 2026-12-21 успішно.

## CONFIRMED — локально та CI

[package.json](../package.json) не оголошує залежностей. Потрібен Node з доступним node:sqlite. [CI](../.github/workflows/tests.yml) використовує Node 22 на Ubuntu при push і pull request. Локально перевірено Node 26.15.0 на Windows. З кореня виконай npm test або команду CI.

```sh
node --test tests/*.test.mjs
```

Перевір exit code, кількість пропусків і причину кожної помилки. У tests/ набори wn8, diff, mod, popular і korben перевіряють формули, різниці лічильників, BattleSync та обробку статичних даних. [Адаптер](../tests/d1-sqlite.mjs) завантажує worker/schema.sql у SQLite в пам’яті й моделює batch транзакцією. Він не відтворює квоти та мережу D1.

Окремих lint і build scripts немає. npm run stamp змінює посилання на ресурси перед комітом сайту. npm run reference оновлює дані. Обидві команди мають побічні ефекти.

## Локальна інтеграція

За [README](../README.md) за наявності Wrangler, локальної тестової БД та Python у різних терміналах запусти node tests/mock-wg.mjs 8790, з worker/ — npx wrangler dev --local --var WG_BASE:http://127.0.0.1:8790/wot із локальним тестовим ADMIN_TOKEN, з кореня — python -m http.server 8080 --directory docs. Для локальної сторінки встанови в консолі localStorage.setItem('api_base','http://127.0.0.1:8787'). Перевір фактичні мережеві адреси перед записом. npm run dev:site використовує http-server, npm run dev:worker вмикає test-scheduled без підміни WG. npx може завантажувати пакети. Не використовуй бойові ключі.

## PROPOSED — регресія

На ізольованих синтетичних даних перевір перший знімок, приріст боїв, дубль мода, звірку, історію, WN8 та відображення. Порівняй HTTP статуси, поля, порядок, помилки й пагінацію до та після змін. Для міграцій звір ключі, кількості, суми, сироти, FK, унікальність, паралельні запити та відновлення копії. Додай негативні тести прав і прив’язок. Повний браузерний сценарій із провайдерами ще не перевірений.

Ізольований staging описано нижче. Перед релізом перевір на окремій D1 зі своїми bindings, секретами та знеособленими даними. Production не використовуй для експериментів. Для документації перевір відносні шляхи, якорі, Mermaid, узгодженість стану, перелік staged файлів, секрети й git diff --cached --check.

## BattleSync

За [mod/README.md](../mod/README.md) потрібен окремий Python 2.7. У PowerShell з кореня виконай окремо й перевір код виходу кожного процесу.

```powershell
C:\Python27\python.exe -B -E -s mod/tests/test_offline.py
C:\Python27\python.exe -B -E -s mod/tests/test_sender.py
C:\Python27\python.exe -B -E -s mod/tests/test_core_stub.py
```

Без файлів повторів перший тест використовує синтетичні дані. Другий перевіряє чергу й повторні спроби з локальним HTTP-сервером, третій імітує клієнт гри. Реальний клієнт перевіряється окремо.

## Phase 02 — локальні перевірки

[users.test.mjs](../tests/users.test.mjs) входить до загального набору. Для повтору BattleSync на розширеній схемі встанови TEST_USER_CORE=1 лише для тестового процесу. Перевірки нижче додаткові, без змін package.json. У PowerShell з кореня для [гонок](../tests/user-races.mjs) і [браузерів](../tests/session-origins.mjs) можна використати окремий каталог пакетів у тимчасовій оболонці.

```powershell
$tools = Join-Path $env:TEMP ([guid]::NewGuid())
npm.cmd install --prefix $tools --ignore-scripts --no-audit --no-fund miniflare@5.20261216.0 playwright-core@1.66.1 selfsigned@5.5.0
$env:NODE_PATH = Join-Path $tools 'node_modules'
node tests/user-races.mjs
$env:FRONTEND_URL = 'https://asdevius-ai.github.io/tankpulse/'
$env:BACKEND_URL = 'https://wn8-tracker.koshyk-connector.workers.dev'
node tests/session-origins.mjs chrome
node tests/session-origins.mjs msedge
```

Потрібні встановлені Chrome й Edge. Тест спрямовує хости на локальний HTTPS з одноразовим сертифікатом. Очікується відсутність cookie для цієї пари сайтів. Miniflare відтворює DDL із SQLite та паралельні batch. Окремо перевір сам файл міграції з worker/ на новому порожньому тимчасовому шляху, використовуючи той самий шлях у всіх командах.

```powershell
$state = Join-Path $env:TEMP ([guid]::NewGuid())
wrangler d1 execute wn8 --local --persist-to $state --file schema.sql
wrangler d1 migrations apply wn8 --local --persist-to $state
wrangler d1 migrations list wn8 --local --persist-to $state
```

## Cloudflare staging за ADR-008

2026-12-21 · [адреса](https://tankpulse-phase02-staging.koshyk-connector.workers.dev) · Worker і D1 tankpulse-phase02-staging · UUID D1 починається на 01156683. Звичайний браузер без окремого ключа отримає 404. Не передавати ключ у URL. Wrangler 4.176.0, Node 26.15.0. Для браузерів потрібні playwright-core та NODE_PATH з попереднього розділу.

Перед створенням в акаунті було 3 Workers, 2 D1 загальним розміром 765952 байти, за поточну добу UTC на момент перевірки 261 запит, 5235 прочитаних і 58 записаних рядків. У підписках лише teams_free. Орієнтири [Workers Free](https://developers.cloudflare.com/workers/platform/pricing/) і [D1 Free](https://developers.cloudflare.com/d1/platform/pricing/) — 100000 запитів, 5 млн читань і 100000 записів за добу, 10 баз, 5 GB сумарно. Очікувані додаткові витрати нульові. Усі звернення до захищених ресурсів споживають квоту Worker, зокрема відхилені. Не вмикати платні послуги.

### Безпечний повтор

Історичний порядок Phase 02. Після Phase 03 використовувати команди з розділу Phase 03 без --secrets-file, бо на staging уже є секрети провайдерів. Лише за дозволу на наступний deploy. З кореня перевірити wrangler whoami, wrangler d1 list і список Workers в акаунті. Перед кожною віддаленою дією звірити повний UUID за назвою, чинний binding DB, workers.dev, відсутність routes, cron і production-секретів. Якщо є розбіжність, зупинитися. STAGING_D1_ID береться з перевіреної D1. STAGING_SECRETS вказує на приватний тимчасовий JSON лише зі STAGE_KEY. Після роботи видалити тимчасовий файл. На машині автора JSON збережений через Windows DPAPI для поточного користувача в локальному каталозі TankPulse/phase02-01156683 під LOCALAPPDATA, файл stage.dpapi. Там же синтетичні експорти baseline.sql і after.sql. На іншій машині за потреби згенерувати новий випадковий ключ і замінити тільки staging secret.

```powershell
$env:STAGING_URL = 'https://tankpulse-phase02-staging.koshyk-connector.workers.dev'
$name = 'tankpulse-phase02-staging'
$c = 'staging/build.local/wrangler.json'
node staging/build.mjs
wrangler deploy --dry-run --config $c --secrets-file $env:STAGING_SECRETS
wrangler d1 migrations list $name --remote --config $c
```

Переглянути конфіг і dry-run. Очікуються ../index.js, лише DB, ASSETS, STAGE, STAGE_KEY, run_worker_first, порожній crons, preview_urls=false. Не використовувати worker/wrangler.toml. Для локального запуску використати окремий порожній --persist-to для d1 execute, migrations apply та wrangler dev --local --local-protocol https --config $c, задати окремий локальний STAGE_KEY у staging/build.local/.dev.vars. Наявний staging вже мігровано. Не завантажувати фікстуру повторно. За наявності нових міграцій потрібні окремий план і резерв.

```powershell
wrangler deploy --config $c --secrets-file $env:STAGING_SECRETS
node tests/staging.mjs final
$copy = Join-Path $env:LOCALAPPDATA 'TankPulse/phase02-01156683'
node tests/staging-restore.mjs "$copy/baseline.sql" "$copy/after.sql"
```

Після deploy повторно звірити binding і cron у Cloudflare. Режим final розрахований на фікстуру після гонок. Він перевіряє заборону анонімного доступу, відсутність probe навіть із ключем, JSON 404, блокування /battle й admin, відкриття сторінки та відносних CSS, JS, JSON, читання синтетичного гравця через API в Chrome і Edge.

### Одноразова репетиція на порожній тестовій базі

1. Лише на окремій чистій staging D1 виконати wrangler d1 execute $name --remote --config $c --file worker/schema.sql та аналогічно staging/fixture.sql. Зберегти wrangler d1 export $name --remote --config $c --output baseline.sql поза Git, не публікувати тимчасове посилання. [Відновлення](USER_SYSTEM_MIGRATION.md).
2. Для тимчасового тесту виконати node staging/build.mjs --probe, перевірити ../probe.js та решту обмежень і розгорнути під ключем. Запустити node tests/staging.mjs api і node tests/staging.mjs cookies. Звірити журнал, застосувати wrangler d1 migrations apply $name --remote --config $c один раз, повторити api.
3. Лише за порожніх users, auth_identities, game_accounts та одного SyntheticOne встановити CONFIRM_EMPTY_CORE рівним назві staging і виконати node tests/staging.mjs races. У разі переривання звірити дані замість повторного запуску. Перевірити PRAGMA quick_check, PRAGMA foreign_key_check, слоти, власника, active та лічильники. Експортувати after.sql.
4. Навіть після помилки зібрати звичайний entrypoint без --probe, повторно звірити цілі, розгорнути й переконатися, що POST /_probe/set дає 404. Не залишати тестові функції доступними.

CONFIRMED — 9 відповідей API збіглися побайтово до і після 0001 зі статусами й типами. У гонках за identity, власника, другий слот і останній вхід успішна рівно одна операція на пару. Після заповнення слотів обидва одночасні запити на додаткову гру відхилено. Перевірені FK, друга primary, повтори, збереження паузи. Chrome й Edge 159 з блокуванням сторонніх cookie пройшли HTTPS, Secure, HttpOnly, SameSite=Lax, недоступність JS, передачу на сервер, Max-Age=0 і природне спливання. Фінальний deploy без probe пройшов final в обох браузерах.

### Видалення staging

Лише за окремим дозволом. Перевірити акаунт, ім’я й UUID, зберегти та перевірити резерв. У Cloudflare видалити тільки Worker tankpulse-phase02-staging, перевірити відсутність маршруту й інших bindings до цієї D1. Після повторної звірки видалити тільки однойменну тестову D1, перевірити списки ресурсів і прибрати локальний staging-ключ. Резерви зберігати до погодженого завершення відновлення. Pages і production не чіпати.
