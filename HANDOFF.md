# Передача роботи

2026-12-21 · Codex · codex/tankpulse-foundation · база 2ab6a47 · Phase 02 · ядро користувачів · IN_PROGRESS

## Мета
Перевірити адитивну міграцію, серверні операції й сумісність на ізольованій копії. Перевірити межі сесій за ADR-007 до 03.

## Виконано
HEAD збігається з локальним origin/codex/tankpulse-foundation, дерево на старті чисте. Звірено ADR-001–007 і worker/schema.sql. players.account_id є INTEGER PRIMARY KEY, можна додати FK без перебудови. Окремий staging не оголошено. Node 26.15.0, Git 2.56.1, Wrangler у кеші. Без змін віддаленої БД.

## Наступна дія
Підготувати перевірки обмежень і копії за project-docs/USER_SYSTEM_MIGRATION.md.

## Ядро
worker/migrations/0001_user_core.sql та worker/src/users.js. Складений FK WG вимагає власну гру, тригери захищають останній вхід і активують лише нову прив’язку. USER_CORE вимкнено, маршрутів немає. До змін 48/48. Wrangler 4.176.0 на окремому тимчасовому --local --persist-to застосував schema.sql і міграцію. Далі перевірити гонки, копію, сесії та повтор за журналом.

## Перевірки ядра
tests/users.test.mjs — 4/4 після виправлення закриття копії, Node 22 — 52/52. tests/user-races.mjs — Miniflare 5, чотири гонки пройшли. Wrangler migrations list на тій самій локальній БД не показує незастосованих версій. У tests/session-origins.mjs підміна route не відтворює preflight, замінити локальним HTTPS.

## Межа сесій
tests/session-origins.mjs тепер використовує локальний HTTPS і одноразові контексти. Chrome та Edge 159 передали Lax лише в межах одного origin. CORS preflight дозволеного сайту пройшов, cookie немає, чужий Origin і хибний CSRF відхилено тестовим сервером. Власника попереджено. tests/mod.test.mjs підтримує TEST_USER_CORE=1, 52/52 на розширеній схемі. Залишилось оновити специфікації. Блокер до 03 — погодити один origin і перевірити callback та сесії на staging.
