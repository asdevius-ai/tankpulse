# Передача роботи

Claude Code · Phase 03 · IN_REVIEW · codex/tankpulse-foundation · база 58bf426 · коміти c0b53e5, 590f4d5, 23bc9e6 і виправлення state WG після них
Мета — email, Google OIDC і WG EU вхід, прив’язка способів входу, сесії, ліміти, аудит і доступ до staging без ключа в URL. Реалізацію завершено й перевірено локально та на staging з mock-провайдерами. Реальні входи ще не перевірені, тому фаза не COMPLETED.

## Зроблено
[0003](worker/migrations/0003_auth.sql) — спроби, ліміти, аудит і відкликання сесій при зміні пароля. [Модулі](worker/src/auth/) routes, providers, password, mail, guard, common. [Клієнт](docs/js/auth.js) — вхід, реєстрація, відновлення, акаунт із сесіями та способами входу. [api.js](worker/src/api.js) приховує прив’язані ігри за USER_CORE. [Staging](staging/index.js) пропускає /api/auth/ і відкриває доступ через форму /_stage з Lax cookie. Рішення в ADR-009 (KDF у браузері, PROPOSED до production) та ADR-010. Деталі, маршрути й redirect URI у [TESTING](project-docs/TESTING.md#phase-03).

## Віддалений стан
Staging D1 01156683 після перевіреного резерву before-0002-0003.sql у локальному каталозі TankPulse/phase02-01156683 отримала 0002 і 0003. Додано секрет AUTH_SECRET. Worker версії fcc55870, без cron і observability. Секрети провайдерів від власника не читалися. EMAIL_ALLOWLIST ще не задано, тому листи не надсилаються, відповіді лишаються нейтральними. Production Worker, D1, Pages і main без змін.

## Перевірки
node --test tests/*.test.mjs 71/71, також із TEST_USER_CORE=1. Miniflare user-races з 0003 пройшов. Wrangler локально застосував 0001–0003. На staging node tests/staging.mjs auth пройшов у Chrome 159 і Edge 159, включно з живою відповіддю WG auth/login і проходженням воріт під час переходу з іншого origin на callback та посилання з листа. Режим final Phase 02 після 0003 не застосовується, бо прив’язаний синтетичний гравець прихований.

## Ризики
Без перевірки реальних Google, WG і Resend. State WG передається в шляху redirect_uri, реальну поведінку WG ще не перевірено. /api/players last_errors може показати ніки прив’язаних акаунтів після вмикання опитування, перевірити у Phase 04–05. ADR-009 залежить від JavaScript і AUTH_SECRET. Сирі пошти синтетичних спроб у staging D1 до очищення через годину. Ліміти у D1 споживають записи квоти Free.

## Наступна дія
Власник задає EMAIL_ALLOWLIST, реєструє redirect URI Google, відкриває /_stage і перевіряє три способи входу за інструкцією у звіті. Після тестів перевірити SELECT provider, action, outcome, reason, count(*) FROM audit_logs GROUP BY 1,2,3,4 на staging. COMPLETED лише за ok для register або login з google і wg та mail_register з outcome ok без reason suppressed. Потім зупинитися перед Phase 04.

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
