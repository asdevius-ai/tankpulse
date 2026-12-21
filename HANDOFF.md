# Передача роботи

Codex · Phase 03 · IN_PROGRESS · codex/tankpulse-foundation · база 6846454
Мета — серверні сесії без відкриття прив’язок. Реалізовано worker/migrations/0002_sessions.sql, worker/src/sessions.js і маршрути api.js під двома прапорцями. Перевірки у tests/sessions.test.mjs та tests/user-races.mjs. Див. [умови](project-docs/TESTING.md#phase-03) і [схему](project-docs/USER_SYSTEM_DATABASE.md).

База збіглася з origin, GitHub Tests 50704573633 успішні. Node 26.15.0 двічі 57/57, Miniflare 6/6, Wrangler локально застосував 0001 і 0002 без залишку. Віддалені середовища без змін. Не застосовувати 0002 віддалено без погодження, резерву й перевірки цілі.

Залишок 03 — ліміти, вибір способу обробки паролів і доставки пошти, реєстрація, підтвердження, відновлення, входи й callback, UI, захист API та автозбір. У worker/.dev.vars лише WG_APP_ID і ADMIN_TOKEN. Не використовувати їх для staging. Старі API досі відкриті. Наступна дія — реалізувати й перевірити ліміти спроб за дією, IP та акаунтом.

## Остання прийнята точка

2026-12-21 · Codex · codex/tankpulse-foundation · база 702e5f1 · реалізація 09b7883 і 86bdd06 · Phase 02 · ізольований staging · COMPLETED

## Мета й результат
Перевірено ядро користувачів зі збереженням EU-трекера. [ADR-008](DECISIONS.md) погоджує Workers Static Assets та API на одному origin і Private для невизначених категорій. Оновлено AGENTS, PROGRESS і [план](project-docs/USER_SYSTEM_ROADMAP.md). Код у staging/, [міграція](worker/migrations/0001_user_core.sql), [сервіс](worker/src/users.js), tests/staging*.mjs. Production Pages, Worker і D1 без змін. Прапорець USER_CORE вимкнений, публічних прив’язок немає.

## Віддалений стан
[Staging](https://tankpulse-phase02-staging.koshyk-connector.workers.dev) і D1 tankpulse-phase02-staging з початком UUID 01156683. Версія Worker 27b131a7, без probe, cron і приймання BattleSync. Без X-Stage-Key очікується 404. STAGE_KEY у Cloudflare та локально під DPAPI, без секретів у Git. Дві синтетичні копії поза репозиторієм. [Команди, перевірки й видалення](project-docs/TESTING.md). Не повторювати створення, завантаження фікстури, 0001 або гонки на заповненій базі.

## Перевірки
Node 26.15.0 — 52/52 на базовій і розширеній схемах, Miniflare — 4/4. На staging збіглися 9 відповідей API до й після міграції. Перевірено конфлікти власника, слотів, primary та identity, останній вхід, повтори, паузу, FK і quick_check. D1 заборонила integrity_check, обидва експорти успішно відновлено з повною перевіркою SQLite. На staging відновлено синтетичні records і mod_battles з експорту. Chrome й Edge перевірили UI, маршрути, передачу, видалення й спливання захищеної cookie зі сторонніми cookie, заблокованими браузером. Фінальні перевірки після вилучення probe пройшли.

## Межі та ризики
Публікація production потребує окремого погодження. [Архітектура](project-docs/USER_SYSTEM_ARCHITECTURE.md), [дані](project-docs/USER_SYSTEM_DATABASE.md), [відновлення](project-docs/USER_SYSTEM_MIGRATION.md). Ризики — спільні безкоштовні квоти, неперевірені callback провайдерів, доступність історії через старі API. Перед відкриттям прив’язок обов’язкові серверні перевірки доступу. Жодної реалізації автентифікації у 02. Перед продовженням звірити SHA з origin і статус Tests у GitHub.

## Перехід із 02
Перевірку передумов розпочато у 03. Актуальний стан на початку файла.
