# Передача роботи

Claude Code · Phase 04 · IN_PROGRESS 2026-12-21 · codex/tankpulse-foundation · база a032a2f · останній коміт 00ea4b5
Мета — керування ігровими акаунтами (основний, від’єднання, пауза й відновлення, автозбір), захист POST /battle для прив’язаних акаунтів окремими ключами BattleSync, приватність після від’єднання, перевірка на ізольованому staging з дозволеними реальними запитами WG. Phase 05 не починати.

## Phase 04 — план і поточна дія
1–3. Аудит, міграція 0004, маршрути /api/auth/games/*, ключі BattleSync, мод 0.4.0 і UI виконано (коміти 7e6ed05, 067af3a, 9cb9648, 24dfa3e). Тести 87/87 і з TEST_USER_CORE=1, Python 2.7, Miniflare з гонками Phase 04 (00ea4b5), wrangler migrations apply 0001–0004 на порожній БД.
4. Staging, 2026-12-21. Резерв before-0004.sql у локальному каталозі TankPulse/phase02-01156683 під LOCALAPPDATA, bookmark Time Travel до міграції 00000009-00000000-00005148-66684834909910e63c517259bca1e7f4. Відновлення копії збіглося з віддаленою D1, репетиція 0004 на копії чиста. 0004 застосовано до D1 01156683. Worker d43d6632 (Phase 04), потім 241e3840 (ручний poll) і **6478f2b9 з тимчасовим cron */5, автозупинка STAGE_POLL_UNTIL о 04:08 UTC**. Secret STAGE_POLL_ACCOUNTS — одна гра профілю власника.
Наступна дія — після 04:08 UTC звірити результати cron, перерозгорнути без STAGING_POLL і STAGING_CRON (crons: []), перевірити, далі документація, ADR-011/012, Notion, push, CI.

## Phase 03 — результат
Email, Google OIDC і WG EU вхід, прив’язка способів входу, сесії з ротацією та відкликанням, ліміти, аудит і доступ до staging через форму /_stage. Код у [auth](worker/src/auth/), [сесії](worker/src/sessions.js), [міграція 0003](worker/migrations/0003_auth.sql), [клієнт](docs/js/auth.js), [staging](staging/index.js). Рішення в ADR-009 (PROPOSED, лише staging) та ADR-010. Маршрути, команди, ручні сценарії власника й знеособлена звірка staging у [TESTING](project-docs/TESTING.md#phase-03).

Під час закриття знайдено й виправлено дефект приватності. За USER_CORE підсумок опитування в /api/players (last_errors) та /api/status (last_poll.active, події poll_error без account_id) містив account_id прив’язаних акаунтів, за якими WG відкриває нік. [api.js](worker/src/api.js) тепер прибирає їх, без USER_CORE відповіді побайтово ті самі. Регресійний тест у [auth.test.mjs](tests/auth.test.mjs) падає на старому коді.

## Перевірки
node --test tests/*.test.mjs 72/72, також із TEST_USER_CORE=1. Miniflare user-races, wrangler d1 migrations apply 0001–0003 на порожньому --persist-to, BattleSync Python 2.7 три набори — успішно. Staging D1 лише читанням — один профіль власника з email, google і wg, гра в слоті 1, 0 живих сесій після logout_all, quick_check ok, foreign_key_check порожній, міграції 0001–0003. Ручні сценарії позначені як manual owner-verified, агент їх не виконував.

## Віддалений стан
Staging Worker tankpulse-phase02-staging, версія aca14043 (код fcc55870 плюс секрет EMAIL_ALLOWLIST), без cron і observability. Виправлення приватності на staging не розгорнуто, бо там немає опитування й last_poll. Розгорнути за наступного погодженого оновлення staging командами з TESTING. Staging D1 01156683 містить справжні WG-акаунт, Google sub і пошту власника, не видаляти без його дозволу. Production Worker, D1, Pages і main без змін.

## Ризики й технічний борг
- ADR-009 для production не затверджено. Ризики AUTH_SECRET і схема ротації описані в [DECISIONS](DECISIONS.md#adr-009).
- Підпис Google ID token не перевіряється, токен отримано напряму з token endpoint (ADR-010). Не передавати його іншим компонентам.
- auth_attempts.subject тримає пошту відкритим текстом до очищення, яке запускається лише на маршрутах початку входу, без cron. На staging там є адреса власника.
- Ліміти в D1 витрачають записи квоти Free. Сервер не перевіряє довжину пароля (ADR-009).
- POST /battle приймає бої прив’язаних акаунтів без доказу володіння й відрізняє відстежуваний account_id від невідомого. Це Phase 04 (ADR-005).
- Видалення WG-входу залишає гру власнику, тому історія лишається прихованою. Від’єднання самої гри з’явиться у Phase 04, і тоді треба вирішити видимість її історії на старих маршрутах.
- UI-зауваження власника — у [backlog Phase 05](project-docs/USER_SYSTEM_ROADMAP.md#phase-05).
- Реєстрація з пошти першою з реальною доставкою не проходилася, шлях sendMail той самий, що для link_email і reset.

## Наступна дія
Phase 04 «Ігрові акаунти» за [roadmap](project-docs/USER_SYSTEM_ROADMAP.md#phase-04) — автоматична й ручна прив’язка з доказом володіння, основний акаунт, від’єднання, автоматичний збір, пауза й відновлення кожного акаунта. Перший крок — записати план фази в цей файл, перевірити [users.js](worker/src/users.js), тригери 0001 і тести гонок. OPEN QUESTION для власника на початку фази — AGENTS забороняє опитування WG і cron на staging, тож автозбір і паузу перевіряти mock-тестами й Miniflare або отримати окремий дозвіл.

## Остання прийнята точка
2026-12-21 · Claude Code · codex/tankpulse-foundation · Phase 03 · COMPLETED · реалізація 58bf426, c0b53e5, 590f4d5, 64b2d34 і коміт закриття. Попередня точка — Phase 02, 09b7883 і 86bdd06.
