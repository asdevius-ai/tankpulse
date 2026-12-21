# Передача роботи

## Поточна сесія

Codex · Phase 05 · IN_REVIEW · codex/tankpulse-foundation · база 06cbd6b.
Власник погодив TankPulse Player Center (D) і дозволив push у робочу гілку. Інтегровано шість приватних розділів, історію з серверними фільтрами й keyset, профіль, приватність, WG-слоти, BattleSync та reauth паролем, Google і WG. Прототип D і версія Unslop описані в [DESIGN_05_4](project-docs/DESIGN_05_4.md). Тести й вимірювання — [TESTING](project-docs/TESTING.md#phase-05--player-center-локальна-перевірка).
Незалежний аудит 4b3e8ac у гілці codex/tankpulse-phase05-audit знайшов ризик відкату OAuth reauth, втрату контексту після скасування, втрату чернетки під час зміни вкладки та пропущені танки з непідтверджених боїв. Виправлення додано з регресійними сценаріями. Збірка staging має вимкнені BattleSync ingest, cron і WG polling за замовчуванням.
Повторний аудит c7bc274 підтвердив виправлення й виявив, що staging-обгортка блокувала `/api/me/*`. Приватні маршрути підключено після staging gate, інтеграційно перевірено відмову без gate або сесії, `no-store`, CSRF і успішний GET/PATCH через обгортку.
Остання зміна інтерфейсу — 55f4073. Знімки всіх розділів і reauth відтворює `npx playwright test e2e/profile.spec.mjs`. Сторінки Phase 05 та дорожньої карти Notion оновлено, статус «На перевірці».
Власник погодив міграції 0005–0006 і розгортання на ізольованому staging. З коміту fe1cdb5 розгорнуто Worker 6bf0da83, D1 01156683 на 0006. Резерв, відновлення і контрольні суми перевірено перед застосуванням. П’ять записів боїв і чотири деталі BattleSync збережено. Чотири BattleSync-бої передують поточним прив’язкам і лишаються прихованими за ADR-015. Автоматизований staging smoke на наявних синтетичних профілях пройшов. Тимчасові сесії видалено, тестовий ключ відкликано. [Результати staging](project-docs/TESTING.md#phase-05--розгортання-на-staging).
Наступна дія — ручне приймання власником на staging з реальним входом, одним повторним підтвердженням і переглядом наявної історії. Фаза лишається IN_REVIEW. Застосунок і D1 production поза погодженим розгортанням.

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
