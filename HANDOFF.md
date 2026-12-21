# Передача роботи

Claude Code · Phase 04 · IN_REVIEW 2026-12-21 · codex/tankpulse-foundation · база a032a2f
Мета — керування ігровими акаунтами, захист POST /battle для прив’язаних акаунтів, приватність після від’єднання, перевірка на ізольованому staging. Phase 05 не починати.

## Процесне рішення ADR-013 (2026-12-21)
Власник погодив Playwright E2E з Phase 05 і новий порядок завершення фаз, правила в [AGENTS.md](AGENTS.md), [TESTING](project-docs/TESTING.md#playwright-e2e-з-phase-05), [ADR-013](DECISIONS.md#adr-013). Лише документація, код, залежності, staging і production не змінювались. Phase 05 розпочинати після офіційного закриття Phase 04 і нової команди, першим кроком — інфраструктура E2E, потім функціонал. Push не виконано.

## Phase 04 — результат
Реалізовано [міграцію 0004](worker/migrations/0004_game_accounts.sql) (player_state, battlesync_tokens, write_guards, тригери основної гри, прив’язки й від’єднання), [маршрути /api/auth/games/*](worker/src/auth/games.js), перевірку ключа в [POST /battle](worker/src/mod.js), guard опитування в [poll.js](worker/src/poll.js), [UI двох слотів](docs/js/auth.js), [мод 0.4.0](mod/README.md), обмежене опитування staging у [staging/index.js](staging/index.js). Рішення — [ADR-011 і ADR-012](DECISIONS.md#adr-011), [безпека BattleSync](project-docs/BATTLESYNC_SECURITY.md). Перевірки, staging і ручні кроки власника — [TESTING](project-docs/TESTING.md#phase-04).

Виправлені дефекти аудиту (червоне на a032a2f, зелене тепер) — історія поверталась у старі API після від’єднання, повторна прив’язка скидала ручну паузу, is_primary не встановлювався, конфлікт власника давав conflict, POST /battle приймав прив’язані акаунти без доказу й розкривав факт відстеження. Додатково закрито гонку опитування з паузою та між двома опитуваннями.

## Перевірки
node --test tests/*.test.mjs 87/87, також із TEST_USER_CORE=1. Python 2.7 три набори. Miniflare user-races з гонками Phase 04 тричі. wrangler d1 migrations apply 0001–0004 на порожньому --persist-to. Google OIDC звірено з документацією.

## Віддалений стан
Staging D1 01156683 на 0004, резерв before-0004.sql під LOCALAPPDATA і bookmark Time Travel у [TESTING](project-docs/TESTING.md#staging-phase-04). **Staging Worker 2ac83ef0 з тимчасовим cron */5 до 11:22 UTC 2026-12-21 (STAGE_POLL_UNTIL), після тесту перерозгорнути без STAGING_POLL і STAGING_CRON та перевірити crons: [] і /_poll 404.** Secret STAGE_POLL_ACCOUNTS — обидві гри профілю власника. Перший cron 03:08–03:18 UTC, один тик. Staging D1 містить справжні WG-акаунт, Google sub і пошту власника, не видаляти без його дозволу. Production Worker, D1, Pages і main без змін.

## Ризики й технічний борг
- Перехід production-мода на ключі BattleSync потребує окремого плану сумісності (ADR-011). Production не має 0004.
- Ключ BattleSync лежить у config.json відкритим текстом, автентичність даних бою не доводиться.
- ADR-009 для production не затверджено. Сервер не перевіряє довжину пароля.
- auth_attempts.subject тримає пошту відкритим текстом до використання або строку дії, очищення на маршрутах початку входу без cron. Шифрування — PROPOSED.
- Підпис Google ID token не перевіряється за ADR-010, токен лише з token endpoint.
- Ліміти в D1 витрачають записи квоти Free.
- Реєстрація з пошти першою з реальною доставкою не проходилася.
- UI-зауваження — у [backlog Phase 05](project-docs/USER_SYSTEM_ROADMAP.md#phase-05).

## Наступна дія
Власник пройшов прив’язку двох ігор, зміну основної, паузу й ключ BattleSync. Мод 0.4.0 установлено з резервною копією, config.json вказує на staging ([TESTING](project-docs/TESTING.md#підготовка-тестового-бою)). Далі — тестовий бій, пауза, відкликання ключа, від’єднання. Після тестів вимкнути cron і повернути config.json мода на production. Після підтвердження — закрити Phase 04 як COMPLETED. Phase 05 лише за новою командою.

## Остання прийнята точка
2026-12-21 · Claude Code · codex/tankpulse-foundation · Phase 04 · IN_REVIEW · коміти 7e6ed05, 067af3a, 9cb9648, 24dfa3e, 00ea4b5, d2e9f40 і коміт документації. Попередня точка — Phase 03 COMPLETED.

## Phase 03 — результат
Email, Google OIDC і WG EU вхід, прив’язка способів входу, сесії з ротацією та відкликанням, ліміти, аудит і доступ до staging через форму /_stage. Код у [auth](worker/src/auth/), [сесії](worker/src/sessions.js), [міграція 0003](worker/migrations/0003_auth.sql), [клієнт](docs/js/auth.js), [staging](staging/index.js). Рішення в ADR-009 (PROPOSED, лише staging) та ADR-010. Маршрути, команди, ручні сценарії власника й знеособлена звірка staging у [TESTING](project-docs/TESTING.md#phase-03).

Під час закриття знайдено й виправлено дефект приватності. За USER_CORE підсумок опитування в /api/players (last_errors) та /api/status (last_poll.active, події poll_error без account_id) містив account_id прив’язаних акаунтів, за якими WG відкриває нік. [api.js](worker/src/api.js) тепер прибирає їх, без USER_CORE відповіді побайтово ті самі. Регресійний тест у [auth.test.mjs](tests/auth.test.mjs) падає на старому коді.
