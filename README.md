# WN8 трекер (World of Tanks, EU)

Система автоматично записує випадкові бої гравців зі списку і показує WN8 та іншу статистику за останні N боїв. Гравцям нічого не треба встановлювати. Усе працює на безкоштовних планах Cloudflare і GitHub.

- **Сайт:** https://asdevius-ai.github.io/wot-wn8-tracker/
- **API:** https://wn8-tracker.koshyk-connector.workers.dev/api/players

## Як це працює

```
Cloudflare Worker (cron щохвилини) ──► Wargaming API (EU)
        │  account/info для всіх гравців (1 запит)
        │  tanks/stats лише для тих, хто зіграв
        ▼
     D1 (SQLite): players, tank_snapshots, records
        ▲
        │ GET /api/* (CORS для github.io)
GitHub Pages (docs/) ── браузер ──► Wargaming API напряму (вкладка «Загальна статистика»)
        ▲
GitHub Actions раз на добу: довідник танків + expected values → docs/data/*.json
```

- Рахуються лише **випадкові бої**: секції `statistics.random` (account/info) і `random` (tanks/stats).
- Запис з одним боєм містить точну статистику цього бою. Якщо між двома перевірками на одному танку зіграно кілька боїв, запис позначається «N боїв разом».
- `account/info` і `tanks/stats` оновлюються в WG не одночасно. Тому лічильник просувається лише на ту кількість боїв, яку вже пояснюють різниці по танках, а решта чекає наступної хвилини (до 15 хв). Пропущена хвилина бої не губить: наступна перевірка побачить більшу різницю.
- WN8 рахується на рівні вибірки: фактичні показники й expected × бої підсумовуються по всіх записах, і лише потім обчислюються співвідношення. Формула з тестами: [`docs/js/wn8.js`](docs/js/wn8.js).

Детальніше, зокрема архітектура під майбутній мод клієнта: [ARCHITECTURE.md](ARCHITECTURE.md).

## Сервіси (сервер EU)

Вкладка «Сервіси» працює повністю в браузері, бекенд не задіяний:

- **Позначки на стволі** і **знак «Майстер»** — пороги для EU з [poliroid.me](https://poliroid.me/) (публічне API з CORS). Якщо обрати гравця, видно його позначки й знаки на кожному танку (Wargaming API `tanks/achievements`, `tanks/stats`).
- **Танки для ЛБЗ** — умови завдань з `encyclopedia/personalmissions` (Wargaming API віддає лише першу кампанію і лише англійською/російською; використано англійську) та танки гравця, що підходять за класом і рівнем.
- **Довідка по танку** — пороги, expected values WN8, ЛБЗ і посилання на пошук відео KorbenDallas про танк на YouTube (структурованих збірок блогер не публікує).
- **Як фармить танк** — недоступно: Wargaming не публікує дохід у кредитах. Можливо пізніше через мод.

## Expected values

За замовчуванням використовується щоденна таблиця XVM для серверів Wargaming: `https://static.modxvm.com/wn8-data-exp/json/wg/wn8exp.json`.

Чому саме вона. Суперечка «XVM v29.1 проти спільнотної v30» стосується 2017 року. Відтоді XVM сам генерує таблицю щодня зі статистики активних гравців, тож у ній є й нові танки. Таблицю v30 заповнювали вручну, і вона не оновлюється.

Джерело можна змінити: Settings → Secrets and variables → Actions → Variables → `EV_URL`. Підійде будь-який JSON у форматі XVM/wnefficiency (`{header, data:[{IDNum, expDamage, expSpot, expFrag, expDef, expWinRate}]}`). Танки без expected values не входять у WN8 і позначаються на сайті як «немає EV».

## Керування гравцями

Додати гравця (запис почнеться з наступного бою):

```bash
curl -X POST -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" \
  -d '{"nickname":"Nick"}' https://wn8-tracker.koshyk-connector.workers.dev/api/admin/players
```

Прибрати гравця з відстеження: `DELETE /api/admin/players/<account_id>` з тим самим заголовком.
`ADMIN_TOKEN` лежить локально у `worker/.dev.vars` (цей файл не комітиться).

## API

| Ендпоінт | Що повертає |
| --- | --- |
| `GET /api/players` | гравці, лічильники записаних боїв, час останньої перевірки |
| `GET /api/aggregate?n=100[&account_id=]` | суми по танках за останні N боїв (межу взято пропорційно, `boundary` = розмір розрізаного запису) |
| `GET /api/aggregate?from=<unix>&to=<unix>[&account_id=]` | те саме за період |
| `GET /api/records?account_id=&limit=&before_ts=&before_id=` | записи (історія боїв) |
| `GET /api/status` | остання перевірка (підзапити, помилки) і виміряні затримки WG API |

## Налаштування з нуля

1. **Cloudflare:**
   ```bash
   cd worker
   npx wrangler d1 create wn8              # вписати database_id у wrangler.toml
   npx wrangler d1 execute wn8 --remote --file=schema.sql
   npx wrangler deploy
   npx wrangler secret put WG_APP_ID       # application_id бекенду
   npx wrangler secret put ADMIN_TOKEN     # будь-який довгий випадковий рядок
   ```
   У `wrangler.toml` пропишіть у `ALLOWED_ORIGINS` адресу свого github.io.
2. **GitHub:**
   - секрет `WG_APP_ID` (Settings → Secrets and variables → Actions) для щоденного оновлення довідників;
   - Pages: Settings → Pages → Deploy from a branch → `main` / `docs`;
   - у `docs/js/config.js` вкажіть URL Worker-а і application_id **фронтенду**. Цей ID публічний за задумом.
3. Запустіть workflow «Reference data» вручну (Actions → Run workflow).

**Ключі Wargaming:** https://developers.wargaming.net/applications/ → Add application, тип **Mobile** (раніше він називався Standalone). Тип Server не підходить, бо прив'язується до IP. Створіть два застосунки: один для бекенду, один для сайту.

## Розробка

```bash
npm test                                   # юніт-тести (WN8, різниці, звіряння)
node tests/mock-wg.mjs 8790                # моковий WG API
cd worker && npx wrangler dev --local --var WG_BASE:http://127.0.0.1:8790/wot --var ADMIN_TOKEN:testtoken
python -m http.server 8080 --directory docs  # сайт; в консолі: localStorage.setItem('api_base','http://127.0.0.1:8787')
```
