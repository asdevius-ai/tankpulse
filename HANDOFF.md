# Передача роботи

## Поточна сесія

Claude Code (Opus-оркестратор, субагенти Sonnet) · Phase 06.0 · фіксація рішень власника · COMPLETED 2026-12-21 · codex/tankpulse-foundation · база 7325cdf, підсумковий коміт див. `git log`
Зроблено (лише документи). Власник погодив план із п'ятьма рішеннями: код друга і opt-in точний пошук за іменем; картка з іменем і аватаром без fallback на нік WG; Phase 06 лише друзі й картки; запрошення → Phase 08; ліміти 200/30/100/200, 7 діб, без вимоги WG, мовчазне відхилення без оракулів. Оновлено:
- [PHASE06_PLAN](project-docs/PHASE06_PLAN.md): статус ACCEPTED, розділ «Мовчазне відхилення й блокування без оракулів», матриця приватності, ліміти, маршрути, тестова матриця, вимірні критерії й умови зупинки 06.x, рішення в розділі 14;
- [ADR-018 і ADR-019](DECISIONS.md#adr-018);
- чернетка [SOCIAL_API](project-docs/SOCIAL_API.md) з правилами N1–N12 і рішеннями D1–D3;
- [roadmap](project-docs/USER_SYSTEM_ROADMAP.md) (06, 07, 08, примітка 05);
- посилання на ADR у [USER_SYSTEM_ARCHITECTURE](project-docs/USER_SYSTEM_ARCHITECTURE.md) і [USER_SYSTEM_DATABASE](project-docs/USER_SYSTEM_DATABASE.md);
- розділ «Planned» в [ARCHITECTURE](ARCHITECTURE.md);
- PROGRESS і Notion (Фаза 06 «У роботі», Фаза 08, головна сторінка).

Ключові архітектурні рішення 06.0 (Opus). Відправник бачить те саме після відхилення, блоку й деактивації одержувача. Повтор під час охолодження дає `request_unavailable`, `declined` існує лише на сервері. Блок обмежує взаємодію, але не приховує картку в пошуку. Маршрути 9–11 не мають 404. Приймання при 200 друзях ініціатора дає `request_unavailable` (D1, типове значення, чекає підтвердження власника до 06.2). Код друга передається лише в тілі `POST /people/lookup`. `search_key` ≤ 640 через розширення NFKC.

Відкинуто з рев'ю: пропозицію показувати відправнику «очікує» після відхилення (shadow-pending, див. альтернативи ADR-018).

Код, міграції, D1, staging і production не змінювались. Регресія `node --test tests/*.test.mjs` 114/114 локально. CI для 71e4f24 і наступного коміту — див. звіт сесії та GitHub Actions. Попередні незакомічені документи (план і запис планування) збережено окремим комітом 7325cdf.

Наступна дія: за новою командою власника — 06.1 (міграції `0007_social.sql` і `0007_down.sql` лише локально, `social-policy.js`, тести схеми, політики й гонок Miniflare). Перед 06.1 звірити кількість тестів (на базі 0c27204: Node 114, Playwright 75).

---

Claude Code · Phase 05.5 · COMPLETED 2026-12-21 · codex/tankpulse-foundation · інтеграційний merge fe54a33, фінальний коміт див. git log. Власник прийняв інтеграцію на staging з усіма обмеженнями й дозволив завершення.
Зроблено: `origin/main` (1e9e2e1) злито в Phase 05 (конфлікти були лише кеш-штампами), додано hardening сторінки бою й 6 E2E, розгорнуто на staging (Worker d7d19fda-1411-4c11-9a06-bcab5a5022a8 зі збірки c84e184, відкат df5dfd19-ed3d-4caf-a0f0-01d09d82b4f0), робочу гілку переведено fast-forward. Node 114/114, Playwright 75/75. F2 PASSED ON LIVE DATA, F1 і F3 NOT TESTABLE ON LIVE DATA (прийняті за E2E). Не перевірено: сторінка бою з реальним записом, журнал Worker. Деталі — [PHASE05_5_INTEGRATION](project-docs/PHASE05_5_INTEGRATION.md). Production, D1, міграції й секрети не змінювались. Гілку `integration/phase05-main` збережено, не видаляти без дозволу.

---

Claude Code · Phase 05 · COMPLETED 2026-12-21 · codex/tankpulse-foundation · база ca48005 · власник прийняв результат незалежного рев'ю (APPROVED WITH MINOR ISSUES).
Зроблено в завершальній сесії: виправлено F1–F3 рев'ю (формат дельт цілих показників, посилання «Останні бої» з контекстом вибраного WG-акаунта, заливка прогрес-бару WN8 при `prefers-reduced-motion`) з трьома регресійними E2E, що червоні на старому коді. Frontend розгорнуто на staging, видалено 14 синтетичних записів, backlog зафіксовано в [PHASE05_BACKLOG](project-docs/PHASE05_BACKLOG.md), документи синхронізовано (F7). Worker, міграції, схема D1, production не змінювались.
Перевірки: `node --test tests/*.test.mjs` 114/114, `npx playwright test` 69/69, `node e2e/scripts/scan-artifacts.mjs e2e-results` чисто. Деталі — [TESTING](project-docs/TESTING.md#phase-05--завершення), [PHASE05_REVIEW_REPORT](project-docs/PHASE05_REVIEW_REPORT.md).

### Staging після закриття

Worker `tankpulse-phase02-staging` версії `df5dfd19-ed3d-4caf-a0f0-01d09d82b4f0` зі збірки коміту ca48005 (кеш-мітка `mxxhqqqy`), попередня `3d0bff8f-b35f-43bb-a6cb-e5822cd15f4f`. D1 01156683 на 0006, cron немає, опитування WG і приймання BattleSync вимкнені, vars і bindings ті самі. Проби без ключа воріт: `/` 404, `/_stage` 200, `/api/me/profile` 404. Відкат — `npx wrangler rollback 3d0bff8f-b35f-43bb-a6cb-e5822cd15f4f --config staging/build.local/wrangler.json` лише за дозволу. Збірні файли збігаються з `docs/` за SHA-256 (profile.js, profile.css, auth.js, ui.js, index.html).
Поведінку F1–F3 на живому staging агент не перевіряв: збережений локально ключ воріт (`stage.dpapi`) воріт не проходить, а сесію для облікового запису власника агент не створював. Живу перевірку виконує власник за короткою інструкцією з фінального звіту.

### Очищення синтетичних даних на staging (2026-12-21)

З дозволу власника з D1 01156683 видалено 14 записів `records` з id 9–22 (акаунт 684159961, `source='api'`, `epoch_id=4`, `arena_unique_id IS NULL`). Перед цим: звірено D1 за ім'ям і id, усі 14 рядків побайтово збіглися з `seed-synthetic.sql` приготування приймання, перевірено відсутність тригерів на DELETE і зовнішніх ключів на `records`, збережено bookmark Time Travel `0000000e-0000000c-00005148-f24cf61ef1bfc36460851b5db128bafc` і SQL-експорт у `%LOCALAPPDATA%\TankPulse\phase02-01156683\phase05-cleanup` (там само `before-cleanup.sql`, `export.log` з тимчасовим підписаним посиланням Wrangler, не публікувати). Видалення обмежено точним переліком id плюс ознаками запису; D1 повернула `changes=14`. Після: `quick_check` ok, `foreign_key_check` порожній, змінилась лише `records` (19 → 5), лічильники 22 таблиць інші збігаються, `players.rec_*` не змінювались. Лишилися п'ять реальних записів (id 1, 2, 3, 5, 8). Відновлення — за bookmark або `before-cleanup.sql`.

### Наступне завдання (виконано аудитом, див. вище)

Аналіз розбіжності гілок `main` і `codex/tankpulse-foundation` перед Phase 06 (B8 у [PHASE05_BACKLOG](project-docs/PHASE05_BACKLOG.md)): робоча гілка на 47 комітів попереду `main`, у локальному `main` є 3, в `origin/main` — 7 комітів, яких немає в гілці, спільна база 11176d6. Лише аналіз, без merge і rebase. Phase 06 не починати до окремої команди й цього аналізу.

### Backlog після Phase 05

Повний перелік — [PHASE05_BACKLOG](project-docs/PHASE05_BACKLOG.md): повна ізоляція CSS, дрібні відхилення від D, решта прогалин E2E, семантика таблиці історії, точний ковзний WN8, великі акаунти при `daily=null`, BattleSync-бої до прив'язки (ADR-015), розбіжність гілок.

### Історія приймання Phase 05 (стисло)

Ручне приймання власником на staging (Worker 6bf0da83, реальний вхід Google, десять кроків) пройшло без функціональних зауважень. Єдина проблема — вигляд відносно концепції D, виправлена перебудовою frontend (коміти 15a9b19, ec341cf, розгортання 211a5250 і 3d0bff8f) і прийнята власником. Під час reauth-перевірки з дозволу власника в staging D1 зсунуто `issued_at` однієї сесії власника на −1200 с (лише тривалість сесії). Для приймання власник дозволив 14 синтетичних записів, видалених тепер. Три записи історії й три бої BattleSync акаунта `asdev1us` мають `epoch_id NULL` і за ADR-015 (клас C) приховані. Незалежне рев'ю 2026-12-21 (діапазон 648ca2f..1a242a5): безпека без зауважень, F1–F3 (P2) усунуто, F4–F6, F8 — у backlog, F7 (застарілі документи) усунуто. Попередній незалежний аудит 4b3e8ac і повторний c7bc274 виправлено раніше (відкат OAuth reauth, втрата контексту, чернетка, staging gate для `/api/me/*`).

Історичні записи попередніх підетапів нижче описують стан на момент передачі.


Claude Code · Phase 05.4 · IN_PROGRESS, прототипи готові, чекає погодження дизайну власником · codex/tankpulse-foundation · база b295508 · 2026-12-21
Зроблено: аудит чинного frontend (Playwright, синтетика, 17 знімків), три прототипи A Player Dashboard / B Player Hub / C Analytics Pro (HTML/CSS/JS без залежностей, працюють з `file://`, спільні синтетичні дані, 10 станів, знімки desktop і mobile), порівняння й рекомендація (A із запозиченнями з C і B), план інтеграції. Документ — [DESIGN_05_4](project-docs/DESIGN_05_4.md), прототипи — [design/phase-05.4](design/phase-05.4/README.md) (відкрити `index.html`), окремо від робочого `docs/`. Лише дизайн: `docs/`, worker/, D1, staging і production не змінювалися, міграція 0005 на віддаленій базі не застосовувалась, push і merge не робилися, нових залежностей немає.
Наступна дія — погодження власником: вибір концепції (рекомендовано A) і відповіді на питання з розділу 11 DESIGN_05_4. Повну реалізацію інтерфейсу не починати до погодження. Після погодження — 05.5 (статистика й історія) і далі один безперервний цикл за ADR-017.
Відомі обмеження макетів: модал reauth ілюструє ще не реалізований механізм (05.7); історія — клієнтські фільтр результату й сортування над завантаженими рядками (сервер фільтрує лише за танком); числа «за весь час» — з WG API, як на `#/overall`.
05.3 COMPLETED на рівні розробки 2026-12-21 (власник погодив). Остаточне приймання Phase 05 потребує перевірки на staging (див. нижче «Обмеження 05.3»). Процес спрощено (ADR-017).

Claude Code · Phase 05 · IN_PROGRESS · codex/tankpulse-foundation · база 72866db
05.0, 05.1, 05.2 COMPLETED 2026-12-21 (власник погодив). 05.3 — COMPLETED на рівні розробки: міграція [0005](worker/migrations/0005_profiles_epochs.sql) (профіль, приватність, епохи володіння, backfill), SQL видимості [stats.js](worker/src/stats.js), приватне API [/api/me/*](worker/src/auth/me.js), узгодження mod↔API в межах епохи. Опис схеми, політики legacy-історії (клас B читає поточний власник, клас C прихований, доступ припиняється від’єднанням), матриця доступу, відновлення й оцінка навантаження — [EPOCHS_0005](project-docs/EPOCHS_0005.md), контракти — [ME_API](project-docs/ME_API.md). Перевірки — [TESTING](project-docs/TESTING.md#phase-053--епохи-володіння-міграція-0005-і-meapi). Міграція застосована лише локально (node:sqlite, Miniflare, wrangler --local --persist-to у тимчасову теку); staging і production не змінювались, merge не робився. 05.3 погоджено власником 2026-12-21, 05.4 розпочато. Застосування 0005 на staging — окреме погодження, спершу резервна копія й bookmark Time Travel.

Claude Code · Phase 04 · COMPLETED 2026-12-21 · codex/tankpulse-foundation · база a032a2f
Мета — керування ігровими акаунтами, захист POST /battle для прив’язаних акаунтів, приватність після від’єднання, перевірка на ізольованому staging. Власник погодив завершення Phase 04 (88/88 автотестів, ручні перевірки на staging). Завершення не є дозволом на production deployment. Phase 05 не починати до окремої команди.

## Обмеження 05.3 (збережено після закриття)
- Міграція 0005 застосована лише локально (node:sqlite, Miniflare/workerd, `wrangler d1 migrations apply --local`). Staging D1 01156683 лишається на 0004, production без 0004 і 0005. Для остаточного приймання Phase 05 потрібне окреме погодження на застосування 0005 на staging: спершу резервна копія й bookmark Time Travel, потім міграція, звірка кількостей і контрольних сум, `foreign_key_check`, `quick_check`, повторна перевірка видимості на реальних staging-даних власника (їх не видаляти).
- Не перевірялось: справжній D1 і реплікація, реальні WG і Google, мобільні екрани й UI (інтерфейсу ще немає), навантаження на копії production-даних.
- Політика legacy (ADR-015): клас B читає лише поточний власник, клас C прихований; після від’єднання доступ до історії гри припиняється.
- Reauth (ADR-016) і `sessions.reauth_at` не реалізовано, окрема міграція разом із механізмом (05.7). Поки діє вимога свіжої сесії 15 хвилин.
- Ліміт читання /api/me — найкращі зусилля в межах ізолята, не глобальний.
- Сервер сортує історію лише за `ts DESC` і фільтрує лише за `tank`; кількість боїв — лише через `collection?counts=1`. Дизайн профілю враховує це ([DESIGN_05_4](project-docs/DESIGN_05_4.md)).

## Процесне рішення ADR-013 (2026-12-21)
Власник погодив Playwright E2E з Phase 05 і новий порядок завершення фаз, правила в [AGENTS.md](AGENTS.md), [TESTING](project-docs/TESTING.md#playwright-e2e-з-phase-05), [ADR-013](DECISIONS.md#adr-013). Лише документація, код, залежності, staging і production не змінювались. Phase 05 розпочинати після офіційного закриття Phase 04 і нової команди, першим кроком — інфраструктура E2E, потім функціонал. Push не виконано.

## Phase 04 — результат
Реалізовано [міграцію 0004](worker/migrations/0004_game_accounts.sql) (player_state, battlesync_tokens, write_guards, тригери основної гри, прив’язки й від’єднання), [маршрути /api/auth/games/*](worker/src/auth/games.js), перевірку ключа в [POST /battle](worker/src/mod.js), guard опитування в [poll.js](worker/src/poll.js), [UI двох слотів](docs/js/auth.js), [мод 0.4.0](mod/README.md), обмежене опитування staging у [staging/index.js](staging/index.js). Рішення — [ADR-011 і ADR-012](DECISIONS.md#adr-011), [безпека BattleSync](project-docs/BATTLESYNC_SECURITY.md). Перевірки, staging і ручні кроки власника — [TESTING](project-docs/TESTING.md#phase-04).

Виправлені дефекти аудиту (червоне на a032a2f, зелене тепер) — історія поверталась у старі API після від’єднання, повторна прив’язка скидала ручну паузу, is_primary не встановлювався, конфлікт власника давав conflict, POST /battle приймав прив’язані акаунти без доказу й розкривав факт відстеження. Додатково закрито гонку опитування з паузою та між двома опитуваннями.

## Перевірки
node --test tests/ 88/88, також із TEST_USER_CORE=1. Python 2.7 три набори. Miniflare user-races з гонками Phase 04. wrangler d1 migrations apply 0001–0004 на порожній БД, foreign_key_check і quick_check чисті. Google OIDC звірено з документацією. Реальні ручні перевірки власника на staging з WG EU і модом 0.4.0 пройдено, результати, межі й невирішене — у [TESTING](project-docs/TESTING.md#ручна-перевірка-власником--результати). Аудит staging D1 — дублікатів, перевищення двох ігор і профілів без основної гри немає.

## Віддалений стан
Staging Worker 3f373fae без cron і опитування (crons: [], /_poll 404), D1 01156683 на 0004 з тестовою історією, її зберігати для майбутніх фаз. Резерв before-0004.sql під LOCALAPPDATA/TankPulse/phase02-01156683 і bookmark Time Travel у [TESTING](project-docs/TESTING.md#staging-phase-04). Secret STAGE_POLL_ACCOUNTS лишається й не діє без STAGING_POLL. Staging D1 містить справжні WG-акаунти, Google sub і пошту власника, не видаляти без його дозволу. Production Worker, D1, Pages і main без змін.

Локальний BattleSync — мод 0.4.0 у клієнті, config.json відновлено з резервної копії Documents/TankPulse/battlesync-backup-20261221-112118 (production, без stage_key і ключів), sent.txt не відновлювали, щоб staging-бої не пішли на production. Гру не запускали.

## Ризики й технічний борг
- Сумісність мода 0.4.0 з production-бекендом підтверджена лише порівнянням коду, живої перевірки не було. Перехід production-мода на ключі BattleSync потребує окремого плану (ADR-011). Production не має 0004.
- Ключ BattleSync лежить у config.json відкритим текстом, автентичність даних бою не доводиться.
- Власник не має маршруту перегляду власної історії, старі API закриті для всіх до Phase 05.
- Вручну призупинену гру від’єднано й прив’язано знову лише в автотесті, на staging цього не проходили. Для другої гри профілю бій через BattleSync не перевіряли.
- Автозупинку cron підтверджено побічно (опитування після дедлайну не виконувались), саму відмову тика не видно.
- Міграція 0004 не перевірялась на копії production-даних, доступ до production D1 заборонено.
- ADR-009 для production не затверджено. Сервер не перевіряє довжину пароля.
- auth_attempts.subject тримає пошту відкритим текстом до використання або строку дії. Шифрування — PROPOSED.
- Підпис Google ID token не перевіряється за ADR-010, токен лише з token endpoint.
- Ліміти в D1 витрачають записи квоти Free.
- Реєстрація з пошти першою з реальною доставкою не проходилася.
- Backlog Phase 05 з перевірок Phase 03 і 04 — у [roadmap](project-docs/USER_SYSTEM_ROADMAP.md#phase-05).

## Наступна дія
Phase 05 — наступна фаза, готова до початку за новою командою власника. За [ADR-013](DECISIONS.md#adr-013) вона починається з інфраструктури Playwright E2E (ізольоване середовище, дані, кілька сесій, артефакти при помилках, GitHub Actions, запуск однією командою), потім функціонал профілів і backlog з Phase 03 і 04 у [roadmap](project-docs/USER_SYSTEM_ROADMAP.md#phase-05). Playwright стає першою залежністю package.json, версію й вплив на node --test погодити окремо. Обов’язкові перевірки перед production — [TESTING](project-docs/TESTING.md#обовязкові-перевірки-перед-production-релізом), без окремого погодження production, merge і deploy не виконувати.

## Остання прийнята точка
2026-12-21 · Claude Code · codex/tankpulse-foundation · Phase 04 · COMPLETED · коміти 7e6ed05, 067af3a, 9cb9648, 24dfa3e, 00ea4b5, d2e9f40, 6f65e71, 27ba480, fcdf7f6 і коміт закриття. Попередня точка — Phase 03 COMPLETED.

## Phase 03 — результат
Email, Google OIDC і WG EU вхід, прив’язка способів входу, сесії з ротацією та відкликанням, ліміти, аудит і доступ до staging через форму /_stage. Код у [auth](worker/src/auth/), [сесії](worker/src/sessions.js), [міграція 0003](worker/migrations/0003_auth.sql), [клієнт](docs/js/auth.js), [staging](staging/index.js). Рішення в ADR-009 (PROPOSED, лише staging) та ADR-010. Маршрути, команди, ручні сценарії власника й знеособлена звірка staging у [TESTING](project-docs/TESTING.md#phase-03).

Під час закриття знайдено й виправлено дефект приватності. За USER_CORE підсумок опитування в /api/players (last_errors) та /api/status (last_poll.active, події poll_error без account_id) містив account_id прив’язаних акаунтів, за якими WG відкриває нік. [api.js](worker/src/api.js) тепер прибирає їх, без USER_CORE відповіді побайтово ті самі. Регресійний тест у [auth.test.mjs](tests/auth.test.mjs) падає на старому коді.
