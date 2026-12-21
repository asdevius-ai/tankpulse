# Phase 05.4 — прототипи візуальної концепції профілю

Це **макети**, не робочий frontend. Вони лежать поза `docs/` (Cloudflare Pages), не підключені до Worker, D1, staging чи production, не роблять мережевих запитів і не містять реальних даних. Усі цифри — **синтетичні** (позначено плашкою «СИНТЕТИЧНІ ДАНІ» у кожному прототипі). Робочий frontend (`docs/`) цією фазою не змінено.

Опис концепцій, порівняння та рекомендація: [project-docs/DESIGN_05_4.md](../../project-docs/DESIGN_05_4.md).

## Як подивитися

Найпростіше: двічі клікнути [index.html](index.html) (відкриється в браузері через `file://`). Збірки, Node чи мережа не потрібні.

| Файл | Концепція |
|---|---|
| `index.html` | Огляд трьох концепцій, знімки, матриця станів |
| `a.html` | A — Player Dashboard |
| `b.html` | B — Player Hub |
| `c.html` | C — Analytics Pro |

Станом і акаунтом керує рядок «ПРОТОТИП» зверху (селектор «Стан»), або параметрами URL:

- `?state=two|one|new|nohistory|paused|nokey|empty|error|loading|reauth`
- `?game=900001|900002` (активний WG-акаунт)
- розділ — hash: `#/overview`, `#/stats`, `#/battles`, `#/games`, `#/settings`, `#/security`

Дії (пауза, ключ, приватність, відв'язка тощо) працюють лише в пам'яті сторінки й нічого не зберігають.

## Структура

```
design/phase-05.4/
  index.html, a.html, b.html, c.html   сторінки (без модулів і CDN, працюють з file://)
  shared/
    base.css      токени й атоми, скопійовані з docs/css/style.css
    core.js       спільні блоки, стани, дії-заглушки, графік
    data.js       ЗГЕНЕРОВАНО tools/gen-data.mjs (синтетичні дані, детермінований seed)
  concepts/       a|b|c .css + .js — лише відмінності концепцій
  shots/
    audit/        знімки чинного frontend (Playwright, синтетика)
    a|b|c/        розділи (desktop + mobile) і states/
  tools/
    synthetic.mjs        детермінований генератор історії боїв
    gen-data.mjs         збирає shared/data.js
    capture-audit.mjs    знімки чинного frontend на ізольованому fixture
    capture-prototypes.mjs  знімки прототипів (file://, мережа заблокована)
```

## Перегенерація (необов'язково)

З кореня репозиторію (потрібні вже наявні dev-залежності Playwright; нових залежностей немає):

```powershell
node design/phase-05.4/tools/gen-data.mjs
node design/phase-05.4/tools/capture-prototypes.mjs
node design/phase-05.4/tools/capture-audit.mjs
```

`capture-audit.mjs` запускає **локальний** ізольований HTTPS-fixture з E2E-інфраструктури (синтетичні користувачі, мок провайдерів, production заблоковано). Віддалених викликів немає.

## Обмеження макетів

- Дані синтетичні; WN8, Recent WN8 і ряди обчислено тим самим кодом `docs/js/wn8.js`, що й на сайті.
- Показники відповідають форматам `project-docs/ME_API.md`; нічого поза цим API не вигадано.
- Модал повторної автентифікації — ілюстрація; сам механізм (ADR-016) ще не реалізований (підетап 05.7).
- Майбутні розділи (друзі, рейтинги, досягнення тощо) у макетах відсутні свідомо: вони описані лише в документі як місця розширення навігації.
