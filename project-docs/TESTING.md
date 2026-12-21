# Перевірки TankPulse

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
