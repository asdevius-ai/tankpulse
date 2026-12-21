# Перевірки TankPulse

## Phase 03

CONFIRMED локально — node --test tests/sessions.test.mjs створює схему в пам’яті з 0001 і 0002. Перевіряє строк дії, ротацію, блокування, CSRF, одночасний вихід і відкликання, FK та integrity_check. tests/user-races.mjs додатково перевіряє ротацію й блокування в Miniflare. Для Wrangler використати лише новий локальний каталог за інструкцією нижче. Очікуються обидві міграції та порожня черга після застосування.

Для локального HTTPS потрібні USER_CORE=enabled, AUTH_SESSIONS=enabled та APP_ORIGIN без кінцевої риски. Видача лише внутрішня після перевірки особи. GET /api/auth/session повертає csrf. POST /api/auth/refresh та POST /api/auth/logout вимагають точного Origin і X-CSRF-Token. Клієнт має викликати refresh за активності користувача. Читання не подовжує сесію. Початкові строки для тестів — 30 хв без оновлення, максимум доба. Перед запуском потрібні ліміти, очищення прострочених записів та браузерні тести.

Перед віддаленою 0002 окремо погодити операцію, звірити Worker, D1 та журнал, зберегти й перевірити відновлення експорту 0001 на ізольованій копії. Зіставити кількості рядків чинних таблиць і foreign_key_check до та після. Для відкату вимкнути AUTH_SESSIONS, відкликати сесії та повернути попередній код, залишивши додаткову таблицю. У разі пошкодження зупинити записи й відновити перевірену копію з урахуванням новіших записів.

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

Лише за дозволу на наступний deploy. З кореня перевірити wrangler whoami, wrangler d1 list і список Workers в акаунті. Перед кожною віддаленою дією звірити повний UUID за назвою, чинний binding DB, workers.dev, відсутність routes, cron і production-секретів. Якщо є розбіжність, зупинитися. STAGING_D1_ID береться з перевіреної D1. STAGING_SECRETS вказує на приватний тимчасовий JSON лише зі STAGE_KEY. Після роботи видалити тимчасовий файл. На машині автора JSON збережений через Windows DPAPI для поточного користувача в локальному каталозі TankPulse/phase02-01156683 під LOCALAPPDATA, файл stage.dpapi. Там же синтетичні експорти baseline.sql і after.sql. На іншій машині за потреби згенерувати новий випадковий ключ і замінити тільки staging secret.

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
