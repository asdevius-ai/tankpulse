# API модерації (Phase 11)

Формат, за яким зроблено сервер і сторінки. [Правила](MODERATION_RULES.md) · [План](PHASE11_PLAN.md) · таблиця правил у коді — `docs/js/rules.js`.

Загальне: `MODERATION=enabled` вмикає всі маршрути нижче, без нього — 404. Відповіді `private, no-store`. Кожна зміна потребує точного `Origin` і `X-CSRF-Token`. Час — секунди Unix. Ім'я може бути `null`. `avatar` — той самий об'єкт, що й у [SOCIAL_API](SOCIAL_API.md). Номерів рядків бази у відповідях немає, лише випадкові коди з 10 знаків.

Покарання (`S`): `{ code, kind, rule, step, created_at, ends_at, state }`. `kind` — `warning`, `name`, `bio`, `social`, `suspension`. `state` — `active`, `done`, `expired`, `lifted`. `ends_at: null` разом із `active` означає «назавжди». Замінені покарання не показуються. Міра в запиті: `{ kind, days }`, де `days: 0` — один раз, `null` — назавжди.

## Людина

| Маршрут | Запит | Відповідь |
|---|---|---|
| `POST /api/me/reports` | `{ to, rule, text }` або `{ board: { period, sort, place, name }, rule, text }`. `rule` 0–7, 0 — «Інше», тоді `text` обов'язковий. До 500 символів | `202 { ok: true }` завжди, коли запит правильний. `409 board_changed`, `403 reports_off` з `until`, `429 rate_limited`, `429 reports_full` — вичерпано добову межу сайту на скарги незнайомих |
| `GET /api/me/moderation` | — | `{ items: [S + { seen, final, can_appeal, appeal }], reports_off_until }`. `final` — рішення адміністратора, зокрема рядок модератора, який адміністратор вирішив знову. `appeal` — `null` або `{ created_at, answer, answered_at }`, `answer` — `null`, `kept`, `lifted` |
| `POST /api/me/moderation/:code/seen` | `{}` | `{ ok: true }` |
| `POST /api/me/moderation/:code/appeal` | `{ text }` до 1000 символів | `{ ok: true }`. `409 decision_final`, `409 appeal_closed` |

`GET /api/auth/config` має `moderation: true|false`. `GET /api/auth/me` для людини з роллю має `staff: { role, identity_id, open, confirmed }`: `open` — у цій сесії вхід підтверджено записаним Google, `confirmed` — не більше 15 хвилин тому. `/api/me/social/summary` має `sanctions` (нові покарання), а для ролі ще `cases` (відкриті справи й оскарження, які вона може вирішити).

## Заблокована людина

Вхід за правильним паролем — `403 { error: "suspended" }` і cookie `__Host-tankpulse-suspended` на 30 хвилин. Вхід через Google чи Wargaming повертає на `/#/suspended` з тією самою cookie. Неправильний пароль отримує ту саму відповідь, що й завжди.

| Маршрут | Запит | Відповідь |
|---|---|---|
| `GET /api/suspended` | — | `{ csrf, sanction: S + { final, can_appeal, appeal } }` або `{ csrf, ended: true }`, коли строк минув чи покарання знято. Без перепустки — 401 |
| `POST /api/suspended/appeal` | `{ code, text }`, `code` — код покарання зі сторінки | як вище. `409 appeal_closed` також, коли блокування вже закінчилось або перепустка веде до іншого покарання |
| `DELETE /api/suspended` | — | `{ ok: true }`, перепустку видалено, cookie знято. Без живої перепустки — 401, cookie теж знято |

## Команда

Без ролі — 404, як для невідомого маршруту. `401 staff_confirm` — потрібне підтвердження Google (`POST /api/auth/reauth/google/start` з `identity_id`). «15 хв» означає свіже підтвердження, решта — підтвердження в цій сесії. `page` — від 0 до 199, на останній `more` завжди `false`. Коли денний бюджет читань вичерпано, читання команди теж дають `429 rate_limited`.

| Маршрут | Хто | Запит | Відповідь |
|---|---|---|---|
| `GET /api/staff/cases?state=open&page=0` | модератор; `state=decided` — адміністратор | — | `{ items: [{ code, name, avatar, opened_at, reports, rules, level, escalated, outcome, decided_at, decided_by }], more }` |
| `GET /api/staff/cases/:code` | модератор | — | нижче |
| `POST /api/staff/cases/:code/decision`, 15 хв | модератор | `{ version, outcome, rule, measures, note, false_reports }`. `outcome` — `dismissed` або `actioned`. `false_reports` — номери скаржників, лише для `dismissed` | `{ ok: true }` |
| `POST /api/staff/cases/:code/escalate`, 15 хв | модератор | `{ version, note, rule, days }`. `rule` і `days` (1–7) — лише разом, це негайне блокування | `{ ok: true }` |
| `POST /api/staff/cases/:code/reports/:n/clear`, 15 хв | адміністратор | `{}` | `{ ok: true }` |
| `GET /api/staff/appeals?page=0` | адміністратор | — | `{ items: [S + { name, avatar, by, text, asked_at }], more }`, лише без відповіді |
| `POST /api/staff/appeals/:code/decision`, 15 хв | адміністратор | `{ outcome }` — `kept` або `lifted` | `{ ok: true }` |
| `POST /api/staff/people/search`, 15 хв | адміністратор | `{ q }` — точне ім'я, `public_id` або код друга | `{ items: [{ id, name, avatar, role, suspended, steps, ready, case, sanctions: [S + { by, final, appeal_open }] }] }`, до 10 |
| `POST /api/staff/people/:id/sanctions`, 15 хв | адміністратор | `{ rule, measures, seen, replace }`. `seen` — код найновішого покарання людини з відповіді пошуку або `null`, коли їх немає. Якщо відтоді з'явилось нове — `409 sanction_step`, тому повторений запит не карає вдруге. `replace` — коди чинних покарань, які замінюють, за замовчуванням `[]`, до 5. Чинне покарання обраного виду без жодного коду дає `409 sanction_exists`, будь-яка інша розбіжність — `409 sanction_step` | `{ ok: true }` |
| `POST /api/staff/sanctions/:code/lift`, 15 хв | адміністратор | `{}` | `{ ok: true }` |
| `GET /api/staff/log?page=0` | модератор (свої дії), адміністратор | — | `{ items: [{ at, actor, subject, action, detail }], more }`. `actor: null` — сайт або власник командою, порожній рядок в `actor` чи `subject` — людина без імені, `subject: null` — запис без людини |
| `GET /api/staff/team`, 15 хв | адміністратор | — | `{ items: [{ id, name, avatar, role, granted_at, granted_by }] }` |
| `POST /api/staff/team`, 15 хв | адміністратор | `{ id }` — `public_id` | `{ ok: true }` |
| `DELETE /api/staff/team/:id`, 15 хв | адміністратор | — | `{ ok: true }` |

Справа: `{ code, version, level, state, opened_at, escalated_at, escalated_by, decided_at, decided_by, outcome, note, person: { name, avatar, suspended, name_changed, bio_changed }, people30, ready, steps, reports: [{ n, rule, relation, text, name_seen, bio_seen, created_at, trust, false }], hidden_reports, past: [S], interim: S + { appeal } | null }`.

- `steps` — об'єкт від `"1"` до `"7"`: вкотре було б порушено це правило, якщо покарати зараз.
- `people30` — скільки різних людей за 30 днів поскаржились за правилом 3. Лише число.
- `ready` — чи дозволяє правило 3 обмеження, а не лише попередження.
- `trust` — `good`, `bad` або `few`. `hidden_reports` — скільки скарг не вмістилося в 50 показаних.
- `interim` — блокування модератора, з яким справу передано, `S + { appeal }`. `appeal` — `null` або `{ text, asked_at }`, коли людина його оскаржила й чекає. Рішення у справі відповідає й на це оскарження: нове блокування лишає його без задоволення, без блокування — задовольняє. Подане оскарження збільшує `version`.

Відмови: `409 stale_case` — з'явились нові скарги, оскарження тимчасового блокування, нове ім'я чи опис, `409 case_decided` — вирішив інший, `409 over_scale` — суворіше за таблицю, `409 sanction_step` — минулі покарання змінились або те, що замінюють, уже закрито, `409 sanction_exists`, `409 sanction_target` — людина має роль або вже недоступна, `409 appeal_open` — спершу оскарження, `409 appeal_lifted`, `409 appeal_closed` — на оскарження вже відповіли, `409 case_open` — це блокування передано разом зі справою, його замінює рішення у справі, `409 staff_target` — не підходить для ролі, `409 staff_identity`, `409 last_admin`, `429 staff_daily_limit`.

Пошук спершу перевіряє `public_id` і код друга, а ім'я — лише коли за ними нікого немає. Знайдену людину журнал записує (`person_searched`) не частіше разу на годину, пошук без результату — ні. `by` — відображуване ім'я, може бути `null`. Одна людина має до трьох чинних перепусток. Перепустки зникають після відновлення пароля.
