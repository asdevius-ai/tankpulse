# Перевірки TankPulse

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

Окремий staging не підтверджений. Перед релізом перевір на окремій D1 зі своїми bindings, секретами та знеособленими даними. Production не використовуй для експериментів. Для документації перевір відносні шляхи, якорі, Mermaid, узгодженість стану, перелік staged файлів, секрети й git diff --cached --check.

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
