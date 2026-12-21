# Передача роботи

Claude Code · Phase 03 · IN_PROGRESS · codex/tankpulse-foundation · база 58bf426 (на 1 коміт попереду origin до push)
Мета — email, Google OIDC і WG EU вхід, прив’язка способів входу, ліміти, аудит і cookie-доступ до staging без ключа в URL. Власник додав на staging секрети GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, WG_APPLICATION_ID і RESEND_API_KEY, наявність перевірено без читання значень. Дозволено локальні й staging міграції після резерву, deploy на наявний staging, коміти та push у робочу гілку. Production, main і Phase 04 заборонені.

Наступна дія — міграція 0003 (спроби, ліміти, аудит), модулі worker/src/auth, приватність старих API для прив’язаних акаунтів, тести з mock провайдерами.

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
