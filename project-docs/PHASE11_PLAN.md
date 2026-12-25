# Phase 11. Адміністрування та модерація — план

Стан: 11.0 завершено, план погоджено власником 2026-12-25 з уточненнями нижче. Коду сайту, міграції в `worker/migrations` і розгортання немає. [Прототип](../design/phase-11/README.md) · [ADR-032](../DECISIONS.md#adr-032) · [ADR-033](../DECISIONS.md#adr-033)

Позначки: CONFIRMED — перевірено в коді чи виміряно локально, PROPOSED — пропозиція, UNKNOWN — не перевірено. Усе без позначки — PROPOSED.

## 1. Рішення для власника

Погоджено 2026-12-25. Власник попросив зробити правила чіткими, а рішення адміністратора — остаточними. Тому тепер діють:

- **[Правила](MODERATION_RULES.md)** з номерами, прикладами й точними покараннями. Вони замінюють пункт 1 і шкалу розділу 7.
- **Оскаржити можна лише рішення модератора**, один раз. Рішення й відповіді адміністратора остаточні. Це замінює пункт 4, рядок про двох адміністраторів у розділі 5 і оскарження в розділі 7. Помилку адміністратор виправляє сам, знявши покарання.
- **Правило обов'язкове.** Рішення про покарання містить номер правила. Сервер рахує, вкотре його порушено за рік, і не дає модератору вийти за таблицю в суворіший бік. Адміністратора таблиця не обмежує.
- **Сторінка «Правила»** (`#/rules`) відкрита всім без входу. На неї ведуть форма скарги, картка покарання, сторінка заблокованого й реєстрація.

Чернетка 0011 у розділі 11 і прототип зроблені до цих уточнень. 11.1 приводить схему до них: перелік причин за номерами правил, зокрема шахрайство, і заборона оскаржувати покарання, яке наклав чи замінив адміністратор. Нижче — пункти в тому вигляді, в якому їх розглядав власник.

1. **За що карати й на скільки?** Рекомендую: погане ім'я чи опис — прибрати й попередити, вдруге заборонити міняти на 30 днів. Набридання запитами — заборонити нові запити на 7 днів, потім на 30. Погрози й ненависть — блокування на 30 днів, удруге назавжди. Видає себе за іншого — прибрати ім'я, вдруге блокування на 30 днів. Масові фальшиві профілі, злам, розсилка — назавжди. Через рік старе порушення не рахується. *Наслідок: перша дрібна помилка нікого не викидає із сайту.*
2. **Що може модератор, а що лише адміністратор?** Рекомендую: модератор відхиляє скарги, попереджає, прибирає ім'я чи опис, обмежує до 30 днів і блокує до 7 днів. За добу — до 60 рішень і 30 покарань. Довші строки, «назавжди», зняття покарань, оскарження, пошук людей і призначення модераторів — лише адміністратор. Спершу адміністратор — ви, модераторів додасте, коли будуть потрібні. *Наслідок: помилка модератора триває щонайбільше місяць.*
3. **Чи бачить людина причину?** Рекомендую: так, причину й строк, але не те, хто і коли скаржився. Тому, хто поскаржився, кажемо лише «скаргу прийнято», без результату. *Наслідок: людина знає, що виправити, а помститися важче.*
4. **Чи можна оскаржити?** Рекомендую: так, один раз на кожне покарання, прямо на сайті, навіть якщо людину заблоковано. Відповідає адміністратор. *Наслідок: поки адміністратор один, ви самі перевіряєте й власні рішення.*
5. **Скільки зберігати?** Рекомендую: тексти скарг — 90 днів після рішення, самі рішення й покарання — рік, журнал дій — 2 роки. *Наслідок: через 90 днів видно, що і за що вирішили, але не дослівний текст скарги.*
6. **Що бачить модератор?** Рекомендую: ім'я, аватар, текст скарги, минулі покарання і ким скаржник доводиться людині (друг, незнайомий), без його імені. Не бачить пошти, боїв, статистики, списку друзів і закритих даних. Адміністратор так само не бачить, хто поскаржився. *Наслідок: приватне лишається приватним навіть від модератора.*
7. **Що стається із заблокованою людиною?** Рекомендую: вона не може увійти, зникає з пошуку, рейтингів і списків друзів. Статистика з Wargaming і далі записується, дружба й дані лишаються й повертаються після блокування. Не збережуться лише подробиці боїв від мода за цей час. *Наслідок: тимчасове блокування майже нічого не забирає.*
8. **Як захистити вхід у панель?** Рекомендую: лише через один Google-акаунт, записаний під час призначення, з увімкненим підтвердженням на телефоні. Сайт не може перевірити, чи воно ввімкнене, тому це ваша домовленість із модераторами. *Наслідок: украденого пароля від TankPulse для панелі не досить.*

## 2. Обсяг

**Входить.** Ролі, призначення й відкликання, скарги, черга й картка справи, покарання, оскарження, вигляд для заблокованої людини, пошук людини адміністратором, журнал, строки зберігання.

**Не входить.**

| Що | Чому |
|---|---|
| Автоматичні покарання за кількістю скарг | Десять друзів могли б прибрати будь-кого |
| Перегляд чужих боїв, статистики, пошти | Для рішення про ім'я чи поведінку не потрібне |
| Епохи E/F ([пропозиція](LEGACY_HISTORY_PROPOSAL.md), п. 5) | Панель їх не показує. Лишається перевірочний запит під час розгортання |
| Керування збором (`ADMIN_TOKEN`) | Окремий інструмент, з ролями профілів не пов'язаний |
| Листи про покарання | Листи вимкнено. Людина бачить усе після входу |
| Видалення профілю | Окрема робота, досі не зроблена в жодній фазі. Див. [ризики](#16-ризики) |
| Власний другий фактор (код чи ключ) | Рішення 8. Повернутись у Phase 12, якщо модераторів стане більше |

## 3. Що вже є і чого бракує

| Є, CONFIRMED | Де |
|---|---|
| `users.status` має `suspended`, але жоден маршрут його не ставить | `worker/migrations/0001_user_core.sql` |
| Зміна статусу на неактивний закриває всі сесії тригером, нова сесія видається лише активному | `0002_sessions.sql`, `worker/src/sessions.js` |
| Неактивний одразу зникає з рейтингів, пошуку, списків і сторінок друзів, рядки дружби лишаються | `worker/src/access.js`, `worker/src/auth/social.js` |
| Ключ BattleSync діє лише для активного профілю, опитування WG на статус не дивиться | `worker/src/mod.js`, `worker/src/poll.js` |
| Та сама пошта, Google чи WG-акаунт не реєструються вдруге | `worker/src/auth/routes.js`, UNIQUE в 0001 |
| Неправильний пароль і заблокований профіль отримують однакову відповідь | `worker/src/auth/routes.js` |
| Повторний вхід із межею 15 хвилин, але сесія не пам'ятає, яким способом його зроблено | `worker/src/auth/request.js`, `rotateSession` |
| Ліміти в D1, рішення й аудит однією транзакцією | `worker/src/auth/guard.js`, `decisionBatch` |

| Бракує | Чому це важливо |
|---|---|
| Ролей, скарг, покарань, журналу рішень | Предмет фази |
| Причини блокування для людини | Зараз вона побачила б «неправильний пароль» |
| Повідомлень від сайту: `notifications` вимагає людину-автора | Покарання показує окрема картка, таблиця сповіщень не змінюється |
| `public_id` у рейтингу всіх гравців | Скарга звідти потребує іншого способу, [розділ 6](#6-скарги) |
| Зв'язку між роллю і конкретним способом входу: другий Google можна додати до профілю після самого лише пароля | Роль пам'ятає один Google, решта панель не відкриває |
| Зняття блокування, яке не може впасти: `social_reactivation_guard` скасовує повернення, якщо в когось із друзів уже 200 друзів | 0011 прибирає цей тригер. Список може тимчасово перевищити межу, нові додавання відхиляють решта тригерів, CONFIRMED |

## 4. Ролі й права

**Типово заборонено.** Кожен маршрут `/api/staff/*` стоїть в одній таблиці з обов'язковим полем ролі, без нього модуль не завантажується. Людина без ролі, без входу чи з вимкненою фазою отримує той самий 404. Право перевіряється тричі: таблиця маршрутів, запит читання (роль читається в тій самій транзакції), тригери D1 на кожному записі.

| Дія | Людина | Модератор | Адміністратор |
|---|---|---|---|
| Поскаржитись, бачити свої покарання, оскаржити | так | так | так |
| Черга, картка справи, відхилити, передати адміністратору | — | так, крім справ із розділу 5, до 60 рішень і передач на добу | так, крім справ про себе |
| Переглянути вирішені справи й змінити наслідок | — | — | так |
| Попередити, прибрати ім'я чи опис | — | лише за справою | так |
| Заборонити змінювати ім'я чи опис, обмежити запити | — | за справою, до 30 днів | будь-який строк |
| Заблокувати | — | за справою або разом із передачею, до 7 днів | будь-який строк, назавжди |
| Позначити скаргу завідомо неправдивою | — | коли відхиляє справу | коли відхиляє справу |
| Зняти таку позначку | — | — | так |
| Зняти або замінити покарання, вирішити оскарження | — | — | так |
| Знайти людину поза справою | — | — | так, із записом у журнал |
| Журнал | — | лише власні дії | увесь |
| Призначити чи відкликати модератора | — | — | так |
| Призначити чи відкликати адміністратора | — | — | **ні, лише власник командою в D1** |
| Бачити пошту, способи входу, сесії, IP, бої, статистику, список друзів, блокування, рівні приватності | — | — | — |
| Бачити, ким «Скаржник N» доводиться людині | — | так, без імені | так, без імені |
| Бачити, хто поскаржився | — | — | — |

Модератор має ще добові межі: 60 рішень і передач разом та 30 покарань. Вони стримують вкрадений обліковий запис: він не може тихо спорожнити чергу, а відхилене адміністратор бачить серед вирішених справ.

### Перший адміністратор

1. Власник входить у свій профіль саме через Google. У «Безпеці» має бути рівно один Google.
2. Копіює свій `public_id` зі сторінки «Безпека» (рядок додає 11.1).
3. Виконує в D1 одну команду, вона є в інструкції без жодних реальних значень:
   `INSERT INTO staff(user_id, role, identity_id, granted_at) SELECT u.id, 'admin', i.id, unixepoch() FROM users u JOIN auth_identities i ON i.user_id = u.id AND i.provider = 'google' WHERE u.public_id = '<ваш id>'`
4. Дивиться, скільки рядків змінено. Один — роль є. Нуль — неправильний id або в профілі немає Google. Помилка `staff_identity` — Google два. CONFIRMED локально.

Секретів у Git немає, право дає доступ до облікового запису Cloudflare. Маршруту, який створює адміністратора, не існує. База вимагає, щоб рядок адміністратора не мав автора, а рядок модератора мав автора-адміністратора. Це не фізична заборона для Worker, бо він має той самий доступ до D1. Тому є ще тест: у `worker/src` немає запису в `staff` з роллю `admin`.

**Відкликання.** Модератора відкликає адміністратор у панелі, адміністратора — власник командою. Діє з наступного запиту: роль ніде не кешується, рішення, що вже виконується, база скасує цілком. Рядок ролі не видаляється, а закривається.

**Чого не можна зробити навіть помилкою, CONFIRMED локально.** Підвищити себе, змінити роль чинного рядка, зняти останнього адміністратора, заблокувати чи вилучити людину з чинною роллю (спершу знімають роль), дати роль людині з чинним покаранням, покарати себе, від'єднати чи підмінити Google, записаний у ролі.

### Повторний вхід

- Роль пам'ятає один Google (`staff.identity_id`), він записується під час призначення. Якщо в людини їх два або жодного чи його додано менше 7 днів тому, роль модератора не надається: інакше злодій із паролем міг би підмінити Google перед самим призначенням. Дати й назви способів входу панель не показує: адміністратор просить людину поза сайтом глянути у свою «Безпеку», чи цей Google її власний. Панель відкривається, лише якщо в цій сесії вхід підтверджено саме ним (`sessions.staff_at`).
- Пароль, Wargaming і доданий пізніше Google панель не відкривають. Інакше досить було б украденого пароля: із ним до профілю додають власний Google і підтверджують особу ним. Незалежний аудит підтвердив цей шлях на локальній копії, тому він має окремий тест.
- Втрачений Google модератора: роль знімають, людина лишає в профілі один Google, через 7 днів роль надають знову. Разом із роллю стирається й підтвердження в усіх сесіях.
- Рішення у справі, покарання, зняття, оскарження, ролі й пошук людини вимагають підтвердження не старшого за 15 хвилин. `staff_at` перевіряє і сам запит запису, а не лише маршрут.
- [Архітектура](USER_SYSTEM_ARCHITECTURE.md) вимагає другого фактора для адміністрації. Сайт отримує від Google лише підтвердження особи й не бачить, чи був другий фактор. Це відхилення записано в ADR-032 і винесено в рішення 8.
- Google може підтвердити особу без пароля, якщо браузер уже ввійшов. Тому відкритий без нагляду комп'ютер модератора це не захищає.

## 5. Конфлікт інтересів

- Модератор не бачить і не вирішує справу про себе, про друга чи людину із запитом дружби між ними, про того, кого сам заблокував, і ту, де сам скаржився. Дружба, запит чи блокування, які закінчились, пам'ятаються 90 днів (`staff_ties`, лише для людей із роллю): не можна видалити друга, щоб його судити. Дружбу, яку розірвано до призначення, система не знає, це прийнятий ризик.
- Справа про людину з роллю одразу йде адміністратору. Якщо людина з відкритою справою отримує роль, справа переходить до адміністратора.
- Справу про себе адміністратор не вирішує й не бачить. Поки він один, така справа чекає другого. Лічильник її не рахує, а журнал відкидає всі рядки такої справи за її номером, зокрема про неправдиву скаргу.
- *Замінено остаточністю рішень адміністратора, розділ 1.* Якщо адміністраторів двоє, автор покарання може на оскарження лише поступитися, а лишити покарання чинним — тільки інший. Поки оскарження чекає, покарання змінюється лише відповіддю на нього. Те, що зняв інший адміністратор, автор 30 днів не може накласти знову.
- Модератора, якого підозрюваний заблокував, система не попереджає: це видало б чуже блокування. Прийнятий ризик.

## 6. Скарги

**Звідки.** Меню «…» у картці людини, на сторінці друга, у запиті дружби, у списку заблокованих і в рейтингу всіх гравців. Після скарги сторінка пропонує також заблокувати. Після відхиленого запиту картка зникає, тому пункт стоїть у меню до рішення.

**Причини.** Образливе ім'я чи опис · Видає себе за іншого · Погрози чи ненависть · Набридає запитами · Інше. Текст до 500 символів, для «Інше» обов'язковий.

**Правила.**

| Правило | Як |
|---|---|
| Одна відкрита справа на людину | Усі скарги складаються в неї |
| Дублікат | Нова не додається, якщо скарга цього скаржника вже є у відкритій справі або надіслана менше доби тому. Після рішення можна скаржитись знову, інакше повторне набридання лишалося б непоміченим |
| Ліміти | 5 на добу на людину. Рахується кожна спроба в `auth_limits`, також на невідомий профіль. На весь сайт — 200 прийнятих на добу: до 100 від незнайомих, із них до 40 від профілів, молодших за 3 доби, решта лише для друзів і отримувачів запитів. Група давніх профілів усе ж може вичерпати сотню незнайомих на день, це прийнятий ризик |
| Порядок перевірок | До пошуку людини: вимкнені скарги й особистий ліміт. Після пошуку: межа сайту, де невідомий, прихований чи недоступний профіль вважається незнайомим і отримує ту саму відмову. Інакше відмова показувала б, чи існує профіль |
| Жодних підказок | Невідомий, прихований, заблокований профіль і повтор дають ту саму відповідь 202: «Скаргу прийнято. Якщо ваша попередня скарга на цю людину ще розглядається, нова не додається». Списку своїх скарг немає: у ньому бракувало б саме тих, що ні до кого не дійшли, і він показував би імена заблокованих |
| Знімок робить сервер | Ім'я — завжди. Опис — лише якщо скаржник є другом і опис для друзів відкрито |
| Зв'язок записує сервер | «Друг», «надіслав вам запит», «ви заблокували» тощо, тому вигадати запит не можна |

**Із рейтингу всіх гравців.** У рядках немає `public_id`, і додавати його не треба: інакше кожен учасник міг би отримувати запити від усіх. Скарга передає період, сортування, місце й ім'я з екрана. Сервер будує той самий рейтинг і бере людину, лише якщо на цьому місці те саме ім'я. Інакше — «Рейтинг оновився, відкрийте його знову». Ціна — один перегляд рейтингу, до 10 рядків на учасника ([Phase 07](PHASE07_PLAN.md)).

**Що бачить кожен.**

| Хто | Бачить | Не бачить |
|---|---|---|
| Скаржник | «Скаргу прийнято» | Чи є такий профіль, рішення, інші скарги |
| Людина, на яку скаржились | Причину й строк, якщо її покарано | Що скарга була, скільки їх, коли, текст, хто |
| Модератор, адміністратор | Скаржник 1, 2, 3…, причина, текст, зв'язок, загальна оцінка минулих скарг: «переважно підтверджені», «переважно відхилені» або «замало». Точні числа дали б упізнати ту саму людину в різних справах | Ім'я чи id скаржника |

Захист від помсти: рішення показує лише причину зі списку. Якщо в людини був один конфлікт, вона може здогадатися сама. Це прийнятий ризик, про нього каже підказка у формі.

Скарги завідомо неправдиві: відхиляючи справу, модератор позначає «Скаржник 2 — неправда». Три такі позначки за рік самі вимикають людині скарги на 30 днів після останньої. Ніхто з команди не дізнається, хто це: окремого покарання, запису про людину чи оскарження немає, журнал пише лише номер скарги. Помилкову позначку знімає адміністратор, так само не бачачи, чия вона.

## 7. Покарання

| Вид | Що робить | Побічне |
|---|---|---|
| Попередження | Картка в профілі, доки не натиснуто «Зрозуміло» | — |
| Прибрати ім'я | Ім'я стирається, за потреби його не можна задати до строку | Без імені не надіслати запит дружби й не бути в рейтингу всіх гравців. Після строку згоду на рейтинг треба дати знову |
| Прибрати опис | Так само | — |
| Обмежити запити | Не можна надсилати запити, створювати посилання-запрошення й листи. Чинне посилання видаляється, надіслані й ще не прийняті запити скасовуються | Приймати, відхиляти, видаляти й блокувати можна |
| Блокування | Вхід закрито | Нижче |

**Шкалу** замінено [правилами](MODERATION_RULES.md) з номерами. Таблиця нижче — початкова пропозиція. Модератор бачить минулі покарання за 12 місяців.

| Причина | Уперше | Удруге | Далі |
|---|---|---|---|
| Ім'я чи опис | Прибрати, попередити | Заборона змінювати 30 днів | Блокування 7 днів |
| Видає себе за іншого | Прибрати ім'я, попередити | Блокування 30 днів | Назавжди |
| Набридає запитами | Обмежити на 7 днів | На 30 днів | Блокування 30 днів |
| Погрози чи ненависть | Блокування 30 днів | Назавжди | — |
| Розсилка, злам, масові профілі | Назавжди | — | — |

Де потрібно понад 7 днів блокування, модератор передає справу адміністратору й у тому самому рішенні може заблокувати на 7 днів. Адміністратор замінює строк або знімає. Якщо людина вже подала оскарження, він спершу відповідає на нього, обидва записи йдуть одним пакетом.

Поки ім'я чи опис під забороною, база мовчки відкидає весь рядок зміни, разом з аватаром. Тому маршрут спершу перевіряє заборону й відповідає 409 зі строком, а решту зберігає окремо.

**Блокування.**

| Що | Стан |
|---|---|
| Сесії | Закриваються в тій самій транзакції, CONFIRMED |
| Рейтинги, пошук, списки, порівняння, запрошення | Людина зникає одразу, CONFIRMED у чинному коді |
| Дружба, блокування, налаштування | Лишаються, повертаються після строку |
| Бої | Опитування WG триває. Ключ BattleSync не діє, тому бої від мода за цей час втрачаються. Решта історії ціла |
| Новий профіль | WG, Google і пошта, прив'язані на час блокування, не приймаються. З новими або від'єднаними раніше можна, це прийнятий ризик, повтор карається довше |
| Чи помітно іншим | Так: людина зникає зі списків, а спроба заблокувати її відповідає, як на невідомий профіль. Причини ніхто не бачить |
| Строк | Закінчується під час входу людини, нового рішення про неї або чергового прибирання. До того людина лишається прихованою. Cron не потрібен |

**Вхід заблокованого.** Лише після правильного пароля чи підтвердження Google або WG сервер видає не сесію, а перепустку на 30 хвилин у власній cookie. Вона відкриває два маршрути: побачити причину та строк і надіслати оскарження. Неправильний пароль отримує ту саму відповідь, що й раніше. Якщо строк минув, вхід знімає блокування і йде звичайно. Відновлення пароля має працювати й для заблокованого, з тими самими відповідями, інакше забутий пароль забирає право на оскарження.

**Оскарження.** Лише на рішення модератора, одне на покарання, до 1000 символів, поки воно діє або 30 днів від початку. Скасоване покарання не рахується як минуле, навіть якщо його строк уже минув. Прибране ім'я не повертається саме.

## 8. Журнал

- Таблиця `moderation_log`: час, хто, про кого, дія, номер, коротка деталь. Без імен, текстів і скаржника.
- Рішення, покарання, зняття, оскарження й ролі пишуть тригери в тій самій транзакції. Маршрут не може забути про запис.
- Перегляд справи й пошук людини пише Worker, не частіше разу на годину для тієї самої пари.
- Змінити рядок не можна, видалити — лише старший за 2 роки. `INSERT OR REPLACE` у D1 мовчки обходить тригер видалення, CONFIRMED, тому кожна таблиця має ще захист від зайнятого номера.
- Номери йдуть підряд, невдалі пакети пропусків не лишають, вставити рядок із номером поза чергою не можна, CONFIRMED. Пропуск означає втручання. Самі номери панель не показує.
- Межа: власник облікового запису Cloudflare може прибрати тригер і змінити що завгодно. Захист від нього — лише резервна копія.

| Дані | Строк |
|---|---|
| Текст скарги, знімки, нотатка модератора, текст оскарження | 90 днів після рішення, доки немає відкритого оскарження. У справі без рішення — не довше року |
| Колишні зв'язки людей із роллю | 90 днів |
| Справи, скарги без тексту, покарання | Рік після закриття |
| Чинні покарання | Поки діють |
| Журнал | 2 роки |

Прибирання йде малими порціями після `cleanup()`, окремим пакетом. Його помилка не зупиняє вхід і чинне прибирання. Справа, на яку посилається чинне покарання, чекає його кінця.

## 9. Приватність

- Модератор отримує лише поля з таблиці в розділі 4. Відповіді збирає окрема функція з переліком полів, тест порівнює її ключі з переліком.
- Опис модератор бачить тільки зі скарги. Якщо людина змінила його після скарги, картка каже «Опис уже змінено», але нового тексту не показує.
- Id скаржника не виходить із сервера, навіть до адміністратора. Рядок журналу про неправдиву скаргу не має людини.
- Справа має випадковий код замість номера: за пропусками в номерах було б видно приховані справи. Журнал адміністратора не показує рядків справ про нього самого.
- Адміністратор шукає людину за точним іменем, `public_id` чи кодом друга. Пошти в пошуку немає.
- `/api/me/moderation` віддає лише свої покарання й строк, на який вимкнено скарги.
- Жодних текстів скарг у логах Worker, `audit_logs`, знімках тестів.

## 10. Маршрути

| Маршрут | Хто | Підтвердження Google |
|---|---|---|
| `POST /api/me/reports` | увійшов | — |
| `GET /api/me/moderation`, `POST …/:id/seen`, `POST …/:id/appeal` | увійшов | — |
| `GET /api/suspended`, `POST /api/suspended/appeal` | перепустка | — |
| `GET /api/staff/cases`, `GET …/:id` | модератор, вирішені (`?state=decided`) — адміністратор | у цій сесії |
| `POST /api/staff/cases/:id/decision` (з переліком неправдивих скарг), `POST …/:id/escalate` | модератор | 15 хвилин |
| `POST /api/staff/cases/:id/reports/:n/clear` | адміністратор | 15 хвилин |
| `GET /api/staff/appeals`, `POST …/:id/decision` | адміністратор | у цій сесії / 15 хвилин |
| `GET /api/staff/people?q=`, `POST …/:id/sanctions`, `POST /api/staff/sanctions/:id/lift` | адміністратор | 15 хвилин |
| `GET /api/staff/log` | модератор (свої), адміністратор | у цій сесії |
| `GET /api/staff/team`, `POST`, `DELETE …/:id` | адміністратор | 15 хвилин |

Кожна зміна вимагає точного Origin, CSRF, межі тіла й ліміту. Відповіді — `private, no-store`. Вимога до випуску: CSP зі `script-src` і заборона вбудовування у фрейм, E2E перевіряє їх на кожній сторінці й маршруті. `GET /api/auth/me` повертає власну роль, `/social/summary` — кількість нових покарань, а для ролі — відкритих справ.

Вимикач `MODERATION`: без нього нових маршрутів немає, але чинні покарання діють, бо тримаються на базі. Staging передає Worker лише перелічені змінні й маршрути, тому 11.1 додає туди `MODERATION`, `/api/staff` і `/api/suspended`.

Нові відмови бази `staff_identity`, `social_restricted`, `reports_restricted`, `staff_daily_limit`, `appeal_open` і `appeal_lifted` мають власні відповіді 409 чи 429. Без цього від'єднання записаного Google чи створення посилання під обмеженням відповідали б 503.

Рішення у справі передає `version`, яку бачив модератор. Нова скарга збільшує її, тому рішення за застарілою сторінкою отримує 409 «З'явилися нові скарги», а рішення колеги — 409 «Справу вже вирішено».

## 11. Модель даних, чернетка 0011

Нові таблиці: `staff`, `moderation_cases`, `reports`, `sanctions`, `appeals`, `suspended_visits`, `staff_ties`, `moderation_log`. Нова колонка `sessions.staff_at`. Дані чинних таблиць не змінюються. Правила прав, строків і конфліктів повторено тригерами: роль, яку зняли між перевіркою та записом, скасовує весь пакет.

<details><summary>worker/migrations/0011_moderation.sql</summary>

```sql up
-- Phase 11: roles, reports, cases, sanctions, appeals and the log of decisions (ADR-032, ADR-033).
-- Rights, conflicts of interest and terms are checked here as well, in the transaction of the write:
-- a role taken away meanwhile, or a mistake in a route, stops the whole batch.
--
-- Recovery: back the database up first. worker/rollback/0011_down.sql removes the new objects.

-- When this session last proved itself with the Google identity written in `staff`. Staff routes accept no other proof.
ALTER TABLE sessions ADD COLUMN staff_at INTEGER;

-- --- roles -------------------------------------------------------------------------------------
-- One row per term of office. An administrator is granted from the D1 console only: granted_by is empty.
-- identity_id is the only Google identity that opens the panel: one linked later, with a stolen password, does not.
CREATE TABLE staff (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role TEXT NOT NULL CHECK (role IN ('moderator','admin')),
  identity_id TEXT NOT NULL,
  granted_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
  granted_at INTEGER NOT NULL,
  revoked_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
  revoked_at INTEGER CHECK (revoked_at >= granted_at),
  CHECK ((role = 'admin') = (granted_by IS NULL)),
  CHECK (revoked_by IS NULL OR (revoked_at IS NOT NULL AND role = 'moderator'))
) STRICT;
CREATE UNIQUE INDEX staff_live ON staff(user_id) WHERE revoked_at IS NULL;

-- --- cases and reports -------------------------------------------------------------------------
-- One open case per person. `version` grows with every report, so nobody decides on a stale page.
CREATE TABLE moderation_cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  -- What staff see. The row number would show how many cases are hidden from them.
  code TEXT NOT NULL UNIQUE DEFAULT (lower(hex(randomblob(5)))) CHECK (length(code) = 10),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  level TEXT NOT NULL DEFAULT 'moderator' CHECK (level IN ('moderator','admin')),
  version INTEGER NOT NULL DEFAULT 1,
  opened_at INTEGER NOT NULL,
  escalated_at INTEGER,
  escalated_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
  decided_at INTEGER,
  decided_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
  outcome TEXT CHECK (outcome IN ('dismissed','actioned')),
  note TEXT CHECK (length(note) BETWEEN 1 AND 500),
  CHECK ((escalated_at IS NULL) = (escalated_by IS NULL) AND (escalated_at IS NULL OR level = 'admin')),
  CHECK ((decided_at IS NULL) = (decided_by IS NULL) AND (decided_at IS NULL) = (outcome IS NULL))
) STRICT;
CREATE UNIQUE INDEX case_open ON moderation_cases(user_id) WHERE decided_at IS NULL;
CREATE INDEX case_queue ON moderation_cases(level, opened_at) WHERE decided_at IS NULL;
CREATE INDEX case_person ON moderation_cases(user_id, id);
CREATE INDEX case_decided ON moderation_cases(decided_at) WHERE decided_at IS NOT NULL;
CREATE INDEX case_escalated ON moderation_cases(escalated_at) WHERE escalated_at IS NOT NULL;
CREATE INDEX case_note ON moderation_cases(decided_at) WHERE note IS NOT NULL;

-- `n` is all that staff see of the reporter. Texts and snapshots become NULL 90 days after the decision.
CREATE TABLE reports (
  case_id INTEGER NOT NULL REFERENCES moderation_cases(id) ON DELETE CASCADE,
  reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  n INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('profile','impersonation','threats','harassment','other')),
  relation TEXT NOT NULL CHECK (relation IN ('friend','incoming','outgoing','declined','blocked','none')),
  text TEXT CHECK (length(text) BETWEEN 1 AND 500),
  name_seen TEXT,
  bio_seen TEXT,
  created_at INTEGER NOT NULL,
  false_at INTEGER,
  false_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
  PRIMARY KEY (case_id, reporter_id),
  UNIQUE (case_id, n)
) STRICT, WITHOUT ROWID;
CREATE INDEX reports_reporter ON reports(reporter_id, created_at);
CREATE INDEX reports_false ON reports(reporter_id, false_at) WHERE false_at IS NOT NULL;
CREATE INDEX reports_full ON reports(created_at) WHERE text IS NOT NULL OR name_seen IS NOT NULL OR bio_seen IS NOT NULL;

-- Ties of a moderator that have ended lately, so that nobody unfriends a person in order to judge them.
CREATE TABLE staff_ties (
  staff_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ended_at INTEGER NOT NULL,
  PRIMARY KEY (staff_id, user_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX staff_ties_time ON staff_ties(ended_at);

-- --- sanctions and appeals ---------------------------------------------------------------------
-- Active: closed_at IS NULL and the term is not over. A warning, and a name or a description that is only
-- taken away, are closed at once ('done'). ends_at NULL while open means without a term.
CREATE TABLE sanctions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK (kind IN ('warning','name','bio','social','suspension')),
  reason TEXT NOT NULL CHECK (reason IN
    ('profile','impersonation','threats','harassment','spam','cheating')),
  case_id INTEGER REFERENCES moderation_cases(id) ON DELETE RESTRICT,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at INTEGER NOT NULL,
  ends_at INTEGER CHECK (ends_at > created_at),
  closed_at INTEGER CHECK (closed_at >= created_at),
  closed_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
  outcome TEXT CHECK (outcome IN ('done','expired','lifted','replaced')),
  seen_at INTEGER,
  CHECK ((closed_at IS NULL) = (outcome IS NULL)),
  CHECK (coalesce(outcome IN ('lifted','replaced'), 0) = (closed_by IS NOT NULL)),
  CHECK (kind <> 'warning' OR closed_at IS NOT NULL)
) STRICT;
CREATE UNIQUE INDEX sanction_open ON sanctions(user_id, kind) WHERE closed_at IS NULL;
CREATE INDEX sanction_person ON sanctions(user_id, id);
CREATE INDEX sanction_author ON sanctions(created_by, created_at);
CREATE INDEX sanction_case ON sanctions(case_id) WHERE case_id IS NOT NULL;
CREATE INDEX sanction_unseen ON sanctions(user_id) WHERE seen_at IS NULL;
CREATE INDEX sanction_due ON sanctions(ends_at) WHERE closed_at IS NULL AND ends_at IS NOT NULL;
CREATE INDEX sanction_closed ON sanctions(closed_at) WHERE closed_at IS NOT NULL;

-- One appeal per sanction.
CREATE TABLE appeals (
  sanction_id INTEGER PRIMARY KEY REFERENCES sanctions(id) ON DELETE CASCADE,
  text TEXT CHECK (length(text) BETWEEN 1 AND 1000),
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  decided_by TEXT REFERENCES users(id) ON DELETE RESTRICT,
  outcome TEXT CHECK (outcome IN ('kept','lifted')),
  CHECK ((decided_at IS NULL) = (decided_by IS NULL) AND (decided_at IS NULL) = (outcome IS NULL))
) STRICT;
CREATE INDEX appeal_queue ON appeals(created_at) WHERE decided_at IS NULL;

-- A suspended person who has proved who they are gets this instead of a session: it opens only the
-- reason, the term and the appeal.
CREATE TABLE suspended_visits (
  id_hash TEXT PRIMARY KEY NOT NULL CHECK (length(id_hash) = 64),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX suspended_visits_expiry ON suspended_visits(expires_at);

-- --- the log -----------------------------------------------------------------------------------
-- Ids only: no names, no texts, no reporter. Rows cannot be changed, and are deleted only after two years.
-- AUTOINCREMENT: a number missing between two rows shows that something was taken out.
CREATE TABLE moderation_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL DEFAULT (unixepoch()),
  actor_id TEXT,
  subject_id TEXT,
  action TEXT NOT NULL CHECK (length(action) BETWEEN 1 AND 40),
  ref INTEGER,
  detail TEXT CHECK (length(detail) <= 80)
) STRICT;
CREATE INDEX log_subject ON moderation_log(subject_id, id);
CREATE INDEX log_actor ON moderation_log(actor_id, id);
CREATE INDEX log_time ON moderation_log(at);

-- OR REPLACE deletes the old row without firing delete triggers, so a taken id is refused by hand.
CREATE TRIGGER log_insert BEFORE INSERT ON moderation_log
WHEN abs(NEW.at - unixepoch()) > 60 OR EXISTS (SELECT 1 FROM moderation_log WHERE id = NEW.id)
  OR NEW.id < -1 OR NEW.id = 0 OR NEW.id > 1 + (SELECT coalesce(max(id), 0) FROM moderation_log)
BEGIN SELECT RAISE(ABORT, 'log_fixed'); END;
CREATE TRIGGER log_update BEFORE UPDATE ON moderation_log
BEGIN SELECT RAISE(ABORT, 'log_fixed'); END;
CREATE TRIGGER log_delete BEFORE DELETE ON moderation_log WHEN OLD.at > unixepoch() - 63072000
BEGIN SELECT RAISE(ABORT, 'log_fixed'); END;

-- --- rules of the roles ------------------------------------------------------------------------
CREATE TRIGGER staff_insert BEFORE INSERT ON staff BEGIN
  SELECT RAISE(ABORT, 'staff_exists') WHERE EXISTS (SELECT 1 FROM staff
    WHERE id = NEW.id OR (user_id = NEW.user_id AND revoked_at IS NULL));
  UPDATE sanctions SET closed_at = ends_at, outcome = 'expired'
    WHERE user_id = NEW.user_id AND closed_at IS NULL AND ends_at <= unixepoch();
  SELECT RAISE(ABORT, 'staff_inactive') WHERE NEW.revoked_at IS NOT NULL
    OR NEW.id > 1 + (SELECT coalesce(max(id), 0) FROM staff)
    OR NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id AND status = 'active')
    OR EXISTS (SELECT 1 FROM sanctions WHERE user_id = NEW.user_id AND closed_at IS NULL);
  -- Exactly one Google identity: with two nobody can say which of them is the person's own.
  SELECT RAISE(ABORT, 'staff_identity') WHERE (SELECT count(*) FROM auth_identities
      WHERE user_id = NEW.user_id AND provider = 'google' AND disabled_at IS NULL) <> 1
    OR NOT EXISTS (SELECT 1 FROM auth_identities WHERE id = NEW.identity_id AND user_id = NEW.user_id
      AND provider = 'google' AND disabled_at IS NULL
      -- A thief of a password could swap the identity just before the role is given.
      AND (NEW.granted_by IS NULL OR created_at <= unixepoch() - 604800));
  SELECT RAISE(ABORT, 'staff_forbidden') WHERE NEW.granted_by IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM staff WHERE user_id = NEW.granted_by AND role = 'admin' AND revoked_at IS NULL);
END;
-- Only the end of a term may be written, once.
CREATE TRIGGER staff_update BEFORE UPDATE ON staff BEGIN
  SELECT RAISE(ABORT, 'staff_fixed') WHERE OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL
    OR (NEW.id, NEW.user_id, NEW.role, NEW.identity_id, NEW.granted_at)
      IS NOT (OLD.id, OLD.user_id, OLD.role, OLD.identity_id, OLD.granted_at)
    OR NEW.granted_by IS NOT OLD.granted_by;
  SELECT RAISE(ABORT, 'staff_forbidden') WHERE NEW.revoked_by IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM staff WHERE user_id = NEW.revoked_by AND role = 'admin' AND revoked_at IS NULL);
  SELECT RAISE(ABORT, 'last_admin') WHERE OLD.role = 'admin' AND NOT EXISTS (
    SELECT 1 FROM staff WHERE role = 'admin' AND revoked_at IS NULL AND id <> OLD.id);
END;
CREATE TRIGGER staff_delete BEFORE DELETE ON staff
BEGIN SELECT RAISE(ABORT, 'staff_fixed'); END;
-- A person with a role cannot be suspended or removed: the role goes first, so the last administrator stays.
CREATE TRIGGER staff_status BEFORE UPDATE OF status ON users
WHEN NEW.status <> 'active' AND EXISTS (SELECT 1 FROM staff WHERE user_id = OLD.id AND revoked_at IS NULL)
BEGIN SELECT RAISE(ABORT, 'staff_active'); END;
-- OR REPLACE would take the row away without the trigger below.
CREATE TRIGGER staff_identity_insert BEFORE INSERT ON auth_identities
WHEN EXISTS (SELECT 1 FROM auth_identities i JOIN staff s ON s.user_id = i.user_id AND s.identity_id = i.id AND s.revoked_at IS NULL
  WHERE i.id = NEW.id OR (i.provider = NEW.provider AND i.namespace = NEW.namespace AND i.subject = NEW.subject))
BEGIN SELECT RAISE(ABORT, 'staff_identity'); END;
CREATE TRIGGER staff_identity_delete BEFORE DELETE ON auth_identities
WHEN EXISTS (SELECT 1 FROM staff WHERE user_id = OLD.user_id AND identity_id = OLD.id AND revoked_at IS NULL)
BEGIN SELECT RAISE(ABORT, 'staff_identity'); END;
CREATE TRIGGER staff_identity_update BEFORE UPDATE OF id, user_id, provider, namespace, subject, disabled_at ON auth_identities
WHEN EXISTS (SELECT 1 FROM staff WHERE user_id = OLD.user_id AND identity_id = OLD.id AND revoked_at IS NULL)
BEGIN SELECT RAISE(ABORT, 'staff_identity'); END;
CREATE TRIGGER staff_granted AFTER INSERT ON staff BEGIN
  INSERT INTO moderation_log(actor_id, subject_id, action, ref, detail)
  VALUES (NEW.granted_by, NEW.user_id, 'role_granted', NEW.id, NEW.role);
  UPDATE moderation_cases SET level = 'admin', version = version + 1 WHERE user_id = NEW.user_id AND decided_at IS NULL;
  UPDATE sessions SET staff_at = NULL WHERE user_id = NEW.user_id AND staff_at IS NOT NULL;
END;
CREATE TRIGGER staff_revoked AFTER UPDATE ON staff BEGIN
  INSERT INTO moderation_log(actor_id, subject_id, action, ref, detail)
  VALUES (NEW.revoked_by, NEW.user_id, 'role_revoked', NEW.id, NEW.role);
  UPDATE sessions SET staff_at = NULL WHERE user_id = NEW.user_id AND staff_at IS NOT NULL;
END;

-- --- rules of the cases ------------------------------------------------------------------------
-- A case about staff belongs to the administrator.
CREATE TRIGGER case_insert BEFORE INSERT ON moderation_cases BEGIN
  SELECT RAISE(ABORT, 'case_exists') WHERE EXISTS (SELECT 1 FROM moderation_cases
    WHERE id = NEW.id OR code = NEW.code OR (user_id = NEW.user_id AND decided_at IS NULL));
  SELECT RAISE(ABORT, 'case_level') WHERE (NEW.level = 'admin')
    <> EXISTS (SELECT 1 FROM staff WHERE user_id = NEW.user_id AND revoked_at IS NULL);
  SELECT RAISE(ABORT, 'case_fixed') WHERE abs(NEW.opened_at - unixepoch()) > 60 OR NEW.version <> 1
    OR NEW.escalated_at IS NOT NULL OR NEW.decided_at IS NOT NULL OR NEW.note IS NOT NULL
    OR NEW.id > 1 + (SELECT coalesce(max(id), 0) FROM moderation_cases);
END;
-- A decided case never changes again, only its note goes with the other texts.
CREATE TRIGGER case_update BEFORE UPDATE ON moderation_cases
WHEN OLD.decided_at IS NULL OR NEW.note IS NOT NULL OR (NEW.id, NEW.code, NEW.user_id, NEW.level, NEW.version, NEW.opened_at,
    NEW.escalated_at, NEW.escalated_by, NEW.decided_at, NEW.decided_by, NEW.outcome)
  IS NOT (OLD.id, OLD.code, OLD.user_id, OLD.level, OLD.version, OLD.opened_at,
    OLD.escalated_at, OLD.escalated_by, OLD.decided_at, OLD.decided_by, OLD.outcome) BEGIN
  SELECT RAISE(ABORT, 'case_fixed') WHERE OLD.decided_at IS NOT NULL
    OR (NEW.id, NEW.code, NEW.user_id, NEW.opened_at) IS NOT (OLD.id, OLD.code, OLD.user_id, OLD.opened_at)
    OR (NEW.level <> OLD.level AND NEW.escalated_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM staff WHERE user_id = OLD.user_id AND revoked_at IS NULL))
    OR NEW.version <> OLD.version + 1 OR (OLD.level = 'admin' AND NEW.level <> 'admin')
    OR (OLD.escalated_at IS NOT NULL AND (NEW.escalated_at, NEW.escalated_by) IS NOT (OLD.escalated_at, OLD.escalated_by));
END;
-- Who may decide a case or pass it on: a live role, never about oneself; a moderator neither in a case of the
-- administrator nor about somebody they are tied to.
CREATE TRIGGER case_act BEFORE UPDATE ON moderation_cases
WHEN OLD.decided_at IS NULL AND (NEW.decided_at IS NOT NULL OR (OLD.escalated_at IS NULL AND NEW.escalated_at IS NOT NULL)) BEGIN
  SELECT RAISE(ABORT, 'staff_forbidden') WHERE coalesce(NEW.decided_by, NEW.escalated_by) = OLD.user_id
    OR (NEW.decided_at IS NOT NULL AND NEW.escalated_at IS NOT OLD.escalated_at)
    OR NOT EXISTS (SELECT 1 FROM staff WHERE user_id = coalesce(NEW.decided_by, NEW.escalated_by) AND revoked_at IS NULL
      AND (role = 'admin' OR (OLD.level = 'moderator' AND (NEW.decided_at IS NULL OR NEW.level = 'moderator'))));
  SELECT RAISE(ABORT, 'staff_conflict') WHERE EXISTS (SELECT 1 FROM staff
      WHERE user_id = coalesce(NEW.decided_by, NEW.escalated_by) AND revoked_at IS NULL AND role = 'moderator')
    AND (EXISTS (SELECT 1 FROM reports WHERE case_id = OLD.id AND reporter_id = coalesce(NEW.decided_by, NEW.escalated_by))
      OR EXISTS (SELECT 1 FROM user_blocks WHERE blocker_id = coalesce(NEW.decided_by, NEW.escalated_by) AND blocked_id = OLD.user_id)
      OR EXISTS (SELECT 1 FROM staff_ties WHERE staff_id = coalesce(NEW.decided_by, NEW.escalated_by) AND user_id = OLD.user_id
        AND ended_at > unixepoch() - 7776000)
      OR EXISTS (SELECT 1 FROM friendships WHERE user_lo = min(coalesce(NEW.decided_by, NEW.escalated_by), OLD.user_id)
        AND user_hi = max(coalesce(NEW.decided_by, NEW.escalated_by), OLD.user_id) AND status IN ('pending','accepted')));
  SELECT RAISE(ABORT, 'case_fixed') WHERE abs(coalesce(NEW.decided_at, NEW.escalated_at) - unixepoch()) > 60;
  SELECT RAISE(ABORT, 'staff_daily_limit') WHERE (SELECT count(*) FROM moderation_cases
      WHERE decided_at > unixepoch() - 86400 AND decided_by = coalesce(NEW.decided_by, NEW.escalated_by))
    + (SELECT count(*) FROM moderation_cases
      WHERE escalated_at > unixepoch() - 86400 AND escalated_by = coalesce(NEW.decided_by, NEW.escalated_by)) >= 60
    AND EXISTS (SELECT 1 FROM staff WHERE user_id = coalesce(NEW.decided_by, NEW.escalated_by) AND revoked_at IS NULL AND role = 'moderator');
END;
CREATE TRIGGER tie_friend_deleted AFTER DELETE ON friendships WHEN OLD.status IN ('pending','accepted') BEGIN
  INSERT OR REPLACE INTO staff_ties(staff_id, user_id, ended_at)
  SELECT user_id, iif(user_id = OLD.user_lo, OLD.user_hi, OLD.user_lo), unixepoch() FROM staff
    WHERE user_id IN (OLD.user_lo, OLD.user_hi) AND revoked_at IS NULL
      -- Not while one of the two is being deleted.
      AND 2 = (SELECT count(*) FROM users WHERE id IN (OLD.user_lo, OLD.user_hi));
END;
CREATE TRIGGER tie_friend_declined AFTER UPDATE OF status ON friendships
WHEN OLD.status IN ('pending','accepted') AND NEW.status NOT IN ('pending','accepted') BEGIN
  INSERT OR REPLACE INTO staff_ties(staff_id, user_id, ended_at)
  SELECT user_id, iif(user_id = OLD.user_lo, OLD.user_hi, OLD.user_lo), unixepoch() FROM staff
    WHERE user_id IN (OLD.user_lo, OLD.user_hi) AND revoked_at IS NULL
      -- Not while one of the two is being deleted.
      AND 2 = (SELECT count(*) FROM users WHERE id IN (OLD.user_lo, OLD.user_hi));
END;
CREATE TRIGGER tie_unblocked AFTER DELETE ON user_blocks
WHEN EXISTS (SELECT 1 FROM staff WHERE user_id = OLD.blocker_id AND revoked_at IS NULL)
  AND 2 = (SELECT count(*) FROM users WHERE id IN (OLD.blocker_id, OLD.blocked_id)) BEGIN
  INSERT OR REPLACE INTO staff_ties(staff_id, user_id, ended_at) VALUES (OLD.blocker_id, OLD.blocked_id, unixepoch());
END;
CREATE TRIGGER case_logged AFTER UPDATE ON moderation_cases
WHEN OLD.decided_at IS NULL AND (NEW.decided_at IS NOT NULL OR (OLD.escalated_at IS NULL AND NEW.escalated_at IS NOT NULL)) BEGIN
  INSERT INTO moderation_log(actor_id, subject_id, action, ref, detail)
  VALUES (coalesce(NEW.decided_by, NEW.escalated_by), NEW.user_id,
    CASE WHEN NEW.decided_at IS NULL THEN 'case_escalated' ELSE 'case_decided' END, NEW.id, NEW.outcome);
END;
CREATE TRIGGER case_delete BEFORE DELETE ON moderation_cases
WHEN OLD.decided_at IS NULL OR OLD.decided_at > unixepoch() - 31536000
BEGIN SELECT RAISE(ABORT, 'case_fixed'); END;

CREATE TRIGGER report_insert BEFORE INSERT ON reports BEGIN
  SELECT RAISE(ABORT, 'report_fixed') WHERE EXISTS (SELECT 1 FROM reports WHERE case_id = NEW.case_id
      AND (reporter_id = NEW.reporter_id OR n = NEW.n))
    OR NOT EXISTS (SELECT 1 FROM moderation_cases WHERE id = NEW.case_id AND decided_at IS NULL
      AND user_id <> NEW.reporter_id);
  -- Three false reports within a year stop new ones for 30 days after the last.
  SELECT RAISE(ABORT, 'reports_restricted') WHERE (SELECT count(*) >= 3 AND max(false_at) > unixepoch() - 2592000
    FROM reports WHERE reporter_id = NEW.reporter_id AND false_at > unixepoch() - 31536000);
  SELECT RAISE(ABORT, 'report_fixed') WHERE abs(NEW.created_at - unixepoch()) > 60 OR NEW.false_at IS NOT NULL OR NEW.false_by IS NOT NULL;
END;
CREATE TRIGGER report_added AFTER INSERT ON reports BEGIN
  UPDATE moderation_cases SET version = version + 1 WHERE id = NEW.case_id;
END;
-- Only the texts may go, and only to NULL. Only the batch that dismisses the case may call a report false, and
-- only an administrator may take that back.
CREATE TRIGGER report_update BEFORE UPDATE ON reports
WHEN (NEW.case_id, NEW.reporter_id, NEW.n, NEW.reason, NEW.relation, NEW.created_at)
    IS NOT (OLD.case_id, OLD.reporter_id, OLD.n, OLD.reason, OLD.relation, OLD.created_at)
  OR (NEW.text IS NOT NULL AND NEW.text IS NOT OLD.text) OR (NEW.name_seen IS NOT NULL AND NEW.name_seen IS NOT OLD.name_seen)
  OR (NEW.bio_seen IS NOT NULL AND NEW.bio_seen IS NOT OLD.bio_seen)
  OR ((NEW.false_at, NEW.false_by) IS NOT (OLD.false_at, OLD.false_by) AND NOT CASE WHEN NEW.false_at IS NULL
    THEN EXISTS (SELECT 1 FROM staff WHERE user_id = NEW.false_by AND role = 'admin' AND revoked_at IS NULL)
    ELSE OLD.false_at IS NULL AND abs(NEW.false_at - unixepoch()) <= 60 AND EXISTS (SELECT 1 FROM moderation_cases
      WHERE id = OLD.case_id AND outcome = 'dismissed' AND decided_at = NEW.false_at AND decided_by = NEW.false_by) END)
BEGIN SELECT RAISE(ABORT, 'report_fixed'); END;
-- No subject here: the log must not lead to the reporter.
CREATE TRIGGER report_false AFTER UPDATE OF false_at ON reports WHEN NEW.false_at IS NOT OLD.false_at BEGIN
  INSERT INTO moderation_log(actor_id, action, ref, detail)
  VALUES (NEW.false_by, iif(NEW.false_at IS NULL, 'report_cleared', 'report_false'), NEW.case_id, NEW.n);
END;
-- The case itself is gone already when a deletion comes from it.
CREATE TRIGGER report_delete BEFORE DELETE ON reports WHEN EXISTS (SELECT 1 FROM moderation_cases WHERE id = OLD.case_id)
BEGIN SELECT RAISE(ABORT, 'report_fixed'); END;

-- --- rules of the sanctions --------------------------------------------------------------------
CREATE TRIGGER sanction_insert BEFORE INSERT ON sanctions BEGIN
  -- One whose term is over but that nobody has closed yet must not stand in the way.
  UPDATE sanctions SET closed_at = ends_at, outcome = 'expired'
    WHERE user_id = NEW.user_id AND closed_at IS NULL AND ends_at <= unixepoch();
  SELECT RAISE(ABORT, 'sanction_exists') WHERE EXISTS (SELECT 1 FROM sanctions
    WHERE id = NEW.id OR (user_id = NEW.user_id AND kind = NEW.kind AND closed_at IS NULL AND NEW.closed_at IS NULL));
  SELECT RAISE(ABORT, 'sanction_term') WHERE abs(NEW.created_at - unixepoch()) > 60 OR NEW.seen_at IS NOT NULL
    OR NEW.id > 1 + (SELECT coalesce(max(id), 0) FROM sanctions)
    OR (NEW.closed_at IS NOT NULL AND (NEW.outcome <> 'done' OR NEW.closed_at <> NEW.created_at
      OR NEW.ends_at IS NOT NULL OR NEW.kind NOT IN ('warning','name','bio')));
  SELECT RAISE(ABORT, 'sanction_target') WHERE NEW.user_id = NEW.created_by
    OR NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.user_id
      AND (status = 'active' OR (status = 'suspended' AND NEW.kind <> 'suspension')))
    OR EXISTS (SELECT 1 FROM staff WHERE user_id = NEW.user_id AND revoked_at IS NULL);
  SELECT RAISE(ABORT, 'staff_forbidden') WHERE NOT EXISTS (SELECT 1 FROM staff
    WHERE user_id = NEW.created_by AND revoked_at IS NULL AND (role = 'admin' OR (
      (NEW.closed_at IS NOT NULL
        OR coalesce(NEW.ends_at <= NEW.created_at + CASE NEW.kind WHEN 'suspension' THEN 604800 ELSE 2592000 END, 0))
      AND EXISTS (SELECT 1 FROM moderation_cases c WHERE c.id = NEW.case_id AND c.user_id = NEW.user_id
        AND ((c.decided_by = NEW.created_by AND c.outcome = 'actioned' AND c.decided_at = NEW.created_at)
          -- A dangerous person is stopped while the case waits for the administrator.
          OR (NEW.kind = 'suspension' AND c.decided_at IS NULL
            AND c.escalated_by = NEW.created_by AND c.escalated_at = NEW.created_at))))));
  -- What another administrator has lifted on appeal its author does not simply put back.
  SELECT RAISE(ABORT, 'appeal_lifted') WHERE EXISTS (SELECT 1 FROM sanctions s JOIN appeals a ON a.sanction_id = s.id
    WHERE s.user_id = NEW.user_id AND s.kind = NEW.kind AND s.created_by = NEW.created_by AND a.outcome = 'lifted'
      AND a.decided_by <> NEW.created_by AND a.decided_at > unixepoch() - 2592000);
  SELECT RAISE(ABORT, 'staff_daily_limit') WHERE (SELECT count(*) FROM sanctions
      WHERE created_by = NEW.created_by AND created_at > NEW.created_at - 86400) >= 30
    AND EXISTS (SELECT 1 FROM staff WHERE user_id = NEW.created_by AND revoked_at IS NULL AND role = 'moderator');
END;
-- A sanction is closed once: by its term, or by an administrator. One already 'done' or 'expired' may still be
-- lifted, so that it no longer counts against the person. While an appeal waits, only its answer closes it:
-- otherwise the author could put a new sanction in the place of the one that somebody else is to judge.
CREATE TRIGGER sanction_update BEFORE UPDATE ON sanctions BEGIN
  SELECT RAISE(ABORT, 'sanction_fixed') WHERE
    (NEW.id, NEW.user_id, NEW.kind, NEW.reason, NEW.created_by, NEW.created_at)
      IS NOT (OLD.id, OLD.user_id, OLD.kind, OLD.reason, OLD.created_by, OLD.created_at)
    OR NEW.case_id IS NOT OLD.case_id OR NEW.ends_at IS NOT OLD.ends_at
    OR (OLD.seen_at IS NOT NULL AND NEW.seen_at IS NOT OLD.seen_at)
    OR (OLD.outcome IS NOT NULL AND NEW.outcome IS NOT OLD.outcome AND (OLD.outcome NOT IN ('done','expired') OR NEW.outcome <> 'lifted'))
    OR (OLD.outcome IS NOT NULL AND NEW.outcome IS OLD.outcome
      AND (NEW.closed_at, NEW.closed_by) IS NOT (OLD.closed_at, OLD.closed_by))
    OR (NEW.outcome = 'done' AND OLD.outcome IS NULL)
    OR (NEW.outcome = 'expired' AND OLD.outcome IS NULL AND coalesce(OLD.ends_at > unixepoch(), 1));
  SELECT RAISE(ABORT, 'staff_forbidden') WHERE NEW.closed_by IS NOT NULL AND OLD.closed_by IS NULL
    AND (NEW.closed_by = OLD.user_id OR NOT EXISTS (SELECT 1 FROM staff
      WHERE user_id = NEW.closed_by AND role = 'admin' AND revoked_at IS NULL));
  SELECT RAISE(ABORT, 'appeal_open') WHERE NEW.closed_by IS NOT NULL AND OLD.closed_by IS NULL
    AND EXISTS (SELECT 1 FROM appeals WHERE sanction_id = OLD.id AND decided_at IS NULL);
END;
CREATE TRIGGER sanction_delete BEFORE DELETE ON sanctions
WHEN OLD.closed_at IS NULL OR OLD.closed_at > unixepoch() - 31536000
BEGIN SELECT RAISE(ABORT, 'sanction_fixed'); END;

CREATE TRIGGER sanction_applied AFTER INSERT ON sanctions BEGIN
  INSERT INTO moderation_log(actor_id, subject_id, action, ref, detail)
  VALUES (NEW.created_by, NEW.user_id, 'sanction_' || NEW.kind, NEW.id,
    NEW.reason || CASE WHEN NEW.closed_at IS NOT NULL THEN '' WHEN NEW.ends_at IS NULL THEN ' forever'
      ELSE ' ' || (NEW.ends_at - NEW.created_at) || 's' END);
  UPDATE users SET status = 'suspended', updated_at = unixepoch() WHERE id = NEW.user_id AND NEW.kind = 'suspension';
  UPDATE user_profiles SET display_name = NULL, updated_at = unixepoch() WHERE user_id = NEW.user_id AND NEW.kind = 'name';
  UPDATE user_privacy SET level = 'private', updated_at = unixepoch()
    WHERE user_id = NEW.user_id AND category = 'leaderboard' AND NEW.kind = 'name';
  UPDATE user_profiles SET bio = '', updated_at = unixepoch() WHERE user_id = NEW.user_id AND NEW.kind = 'bio';
  DELETE FROM invite_links WHERE user_id = NEW.user_id AND NEW.kind = 'social';
  DELETE FROM friendships WHERE NEW.kind = 'social' AND (user_lo = NEW.user_id OR user_hi = NEW.user_id)
    AND status = 'pending' AND requested_by = NEW.user_id;
END;
CREATE TRIGGER sanction_ended AFTER UPDATE OF closed_at, outcome ON sanctions
WHEN NEW.outcome IS NOT OLD.outcome BEGIN
  INSERT INTO moderation_log(actor_id, subject_id, action, ref, detail)
  VALUES (NEW.closed_by, NEW.user_id, 'sanction_' || NEW.outcome, NEW.id, NEW.kind);
  -- Only what this suspension did: not a profile that is being deleted, and not a later suspension.
  UPDATE users SET status = 'active', updated_at = unixepoch()
    WHERE id = NEW.user_id AND status = 'suspended' AND NEW.kind = 'suspension' AND OLD.closed_at IS NULL;
END;

CREATE TRIGGER appeal_insert BEFORE INSERT ON appeals
WHEN EXISTS (SELECT 1 FROM appeals WHERE sanction_id = NEW.sanction_id) OR NEW.decided_at IS NOT NULL
  OR abs(NEW.created_at - unixepoch()) > 60
  OR NOT EXISTS (SELECT 1 FROM sanctions WHERE id = NEW.sanction_id AND coalesce(outcome, 'open') IN ('open','done','expired')
    AND ((closed_at IS NULL AND coalesce(ends_at > unixepoch(), 1)) OR created_at > unixepoch() - 2592000))
BEGIN SELECT RAISE(ABORT, 'appeal_closed'); END;
-- An administrator decides. To keep the sanction takes another one than its author, whenever there is another.
CREATE TRIGGER appeal_update BEFORE UPDATE ON appeals BEGIN
  SELECT RAISE(ABORT, 'appeal_fixed') WHERE NEW.sanction_id <> OLD.sanction_id OR NEW.created_at <> OLD.created_at
    OR (NEW.text IS NOT OLD.text AND (NEW.text IS NOT NULL OR OLD.decided_at IS NULL))
    OR (OLD.decided_at IS NOT NULL
      AND (NEW.decided_at, NEW.decided_by, NEW.outcome) IS NOT (OLD.decided_at, OLD.decided_by, OLD.outcome));
  SELECT RAISE(ABORT, 'staff_forbidden') WHERE OLD.decided_at IS NULL AND NEW.decided_at IS NOT NULL AND (
    NOT EXISTS (SELECT 1 FROM staff WHERE user_id = NEW.decided_by AND role = 'admin' AND revoked_at IS NULL)
    OR NEW.outcome = 'kept' AND EXISTS (SELECT 1 FROM sanctions s JOIN staff o ON o.role = 'admin' AND o.revoked_at IS NULL
      WHERE s.id = OLD.sanction_id AND s.created_by = NEW.decided_by AND o.user_id NOT IN (NEW.decided_by, s.user_id)));
END;
CREATE TRIGGER appeal_decided AFTER UPDATE ON appeals WHEN OLD.decided_at IS NULL AND NEW.decided_at IS NOT NULL BEGIN
  INSERT INTO moderation_log(actor_id, subject_id, action, ref, detail)
    SELECT NEW.decided_by, user_id, 'appeal_decided', id, NEW.outcome FROM sanctions WHERE id = NEW.sanction_id;
  UPDATE sanctions SET closed_at = coalesce(closed_at, NEW.decided_at), closed_by = NEW.decided_by, outcome = 'lifted'
    WHERE id = NEW.sanction_id AND NEW.outcome = 'lifted' AND (outcome IS NULL OR outcome IN ('done','expired'));
END;
CREATE TRIGGER appeal_delete BEFORE DELETE ON appeals WHEN EXISTS (SELECT 1 FROM sanctions WHERE id = OLD.sanction_id)
BEGIN SELECT RAISE(ABORT, 'appeal_fixed'); END;

-- --- what a sanction stops in the older tables ---------------------------------------------------
-- IGNORE and not ABORT: linking a game sets the first name in the same batch and must still go through.
-- The Worker sees that no row changed and answers 409.
CREATE TRIGGER sanction_name_lock BEFORE UPDATE OF display_name ON user_profiles
WHEN NEW.display_name IS NOT NULL AND NEW.display_name IS NOT OLD.display_name
  AND EXISTS (SELECT 1 FROM sanctions WHERE user_id = OLD.user_id AND kind = 'name' AND closed_at IS NULL
    AND coalesce(ends_at > unixepoch(), 1))
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER sanction_search_lock BEFORE UPDATE OF search_key ON user_social_settings
WHEN NEW.search_key IS NOT NULL AND EXISTS (SELECT 1 FROM sanctions WHERE user_id = OLD.user_id AND kind = 'name'
    AND closed_at IS NULL AND coalesce(ends_at > unixepoch(), 1))
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER sanction_bio_lock BEFORE UPDATE OF bio ON user_profiles
WHEN NEW.bio <> '' AND NEW.bio <> OLD.bio AND EXISTS (SELECT 1 FROM sanctions WHERE user_id = OLD.user_id AND kind = 'bio'
    AND closed_at IS NULL AND coalesce(ends_at > unixepoch(), 1))
BEGIN SELECT RAISE(IGNORE); END;
CREATE TRIGGER sanction_social_insert BEFORE INSERT ON friendships
WHEN NEW.status = 'pending' AND EXISTS (SELECT 1 FROM sanctions WHERE user_id = NEW.requested_by AND kind = 'social'
    AND closed_at IS NULL AND coalesce(ends_at > unixepoch(), 1))
BEGIN SELECT RAISE(ABORT, 'social_restricted'); END;
CREATE TRIGGER sanction_social_update BEFORE UPDATE ON friendships
WHEN NEW.status = 'pending' AND OLD.status <> 'pending' AND EXISTS (SELECT 1 FROM sanctions
    WHERE user_id = NEW.requested_by AND kind = 'social' AND closed_at IS NULL AND coalesce(ends_at > unixepoch(), 1))
BEGIN SELECT RAISE(ABORT, 'social_restricted'); END;
CREATE TRIGGER sanction_social_invite BEFORE INSERT ON invite_links
WHEN EXISTS (SELECT 1 FROM sanctions WHERE user_id = NEW.user_id AND kind = 'social' AND closed_at IS NULL
    AND coalesce(ends_at > unixepoch(), 1))
BEGIN SELECT RAISE(ABORT, 'social_restricted'); END;

-- It made the end of a suspension fail when a friend had filled the free place meanwhile. Such a list may
-- now stand above its limit; the guards of friendships and user_blocks still refuse every addition to it.
DROP TRIGGER social_reactivation_guard;
```

</details>

<details><summary>worker/rollback/0011_down.sql</summary>

```sql down
-- Run only against an explicitly selected database after backing it up.
-- Roll the Worker back to a version before Phase 11 FIRST: later ones read these tables. All roles, reports,
-- decisions and the log are lost, so export the database before that. Suspended people stay suspended,
-- and nothing of the older Worker lifts that: end the suspensions first if they should not stay.
DROP TRIGGER staff_status;
DROP TRIGGER staff_identity_insert;
DROP TRIGGER staff_identity_delete;
DROP TRIGGER staff_identity_update;
DROP TRIGGER tie_friend_deleted;
DROP TRIGGER tie_friend_declined;
DROP TRIGGER tie_unblocked;
DROP TRIGGER sanction_social_invite;
DROP TRIGGER sanction_name_lock;
DROP TRIGGER sanction_search_lock;
DROP TRIGGER sanction_bio_lock;
DROP TRIGGER sanction_social_insert;
DROP TRIGGER sanction_social_update;
DROP TRIGGER appeal_delete;
DROP TABLE appeals;
DROP TRIGGER report_delete;
DROP TABLE reports;
DROP TABLE staff_ties;
DROP TRIGGER sanction_delete;
DROP TABLE sanctions;
DROP TRIGGER case_delete;
DROP TABLE moderation_cases;
DROP TRIGGER staff_delete;
DROP TABLE staff;
DROP TABLE suspended_visits;
DROP TRIGGER log_delete;
DROP TABLE moderation_log;
ALTER TABLE sessions DROP COLUMN staff_at;
-- The guard of 0007, word for word.
CREATE TRIGGER social_reactivation_guard
AFTER UPDATE OF status ON users
WHEN OLD.status <> 'active' AND NEW.status = 'active'
BEGIN
  SELECT RAISE(ABORT, 'social_friend_limit')
  WHERE EXISTS (
    SELECT 1 FROM social_active_friendships
    WHERE user_id IN (
      SELECT peer_id FROM social_active_friendships WHERE user_id = NEW.id AND status = 'accepted'
      UNION ALL SELECT NEW.id
    ) AND status = 'accepted'
    GROUP BY user_id HAVING count(*) > 200
  );

  SELECT RAISE(ABORT, 'social_outgoing_limit')
  WHERE EXISTS (
    SELECT 1 FROM social_active_friendships
    WHERE user_id IN (
      SELECT peer_id FROM social_active_friendships WHERE user_id = NEW.id AND status = 'pending' AND requested_by = peer_id
      UNION ALL SELECT NEW.id
    ) AND status = 'pending' AND requested_by = user_id
    GROUP BY user_id HAVING count(*) > 30
  );

  SELECT RAISE(ABORT, 'social_incoming_limit')
  WHERE EXISTS (
    SELECT 1 FROM social_active_friendships
    WHERE user_id IN (
      SELECT peer_id FROM social_active_friendships WHERE user_id = NEW.id AND status = 'pending' AND requested_by = NEW.id
      UNION ALL SELECT NEW.id
    ) AND status = 'pending' AND requested_by = peer_id
    GROUP BY user_id HAVING count(*) > 100
  );

  SELECT RAISE(ABORT, 'social_block_limit')
  WHERE EXISTS (
    SELECT 1 FROM user_blocks b JOIN users u ON u.id = b.blocked_id AND u.status = 'active'
    WHERE b.blocker_id IN (
      SELECT b2.blocker_id FROM user_blocks b2 JOIN users u2 ON u2.id = b2.blocker_id AND u2.status = 'active'
      WHERE b2.blocked_id = NEW.id
      UNION ALL SELECT NEW.id
    )
    GROUP BY b.blocker_id HAVING count(*) > 200
  );
END;
```

</details>

Порядок відкату: спершу Worker, потім за потреби 0011_down. Старий Worker працює на новій схемі. Заблоковані лишаються заблокованими, і старий Worker не має способу це зняти, тому перед відкатом схеми блокування закривають командою. Відкат 0007 поверх 0011 вимагає спершу 0011_down.

### Перевірено локально, 2026-12-25

Скрипти — поза репозиторієм, 11.1 переносить їх у `tests/`.

| Перевірка | Результат |
|---|---|
| Вгору, вниз, угору | Схема й рядки сесій однакові |
| 156 перевірок правил у `node:sqlite` і локальній D1 | Пройдено в обох |
| 99 мутацій: по черзі прибрано кожен тригер, унікальний індекс, правило й побічний запис | Помічено 96. Решта три — унікальні індекси, які дублюють правило тригера |
| Чинний Worker і 469 тестів Node на схемі з 0011 | 468 пройшли. Один очікувано падає: він відкочує 0007, не відкотивши 0011 |
| Строки: закінчення блокування, 90 днів, рік, 2 роки, відкрите оскарження, справа без рішення | Пройдено в `node:sqlite` |
| Гонки в локальній D1, три запуски остаточної схеми | Пройдено, перелік нижче. На попередній схемі один із шести запусків перервала внутрішня помилка Miniflare до початку гонок, причину не з'ясовано |
| Незалежний аудит без контексту, два кола | 3 серйозні, 14 середніх і 18 дрібних знахідок, [розділ 17](#17-аудит-плану) |

Гонки: двоє вирішують одну справу — діє рішення одного. Десятеро скаржаться водночас, один із них десять разів — одна справа, десять скарг. Скарга проти рішення — рішення відхиляється або скарга відкриває нову справу, жодна не губиться. Роль знімають під час рішення — або рішення встигло раніше, або скасовано цілком. Блокування проти входу, зміни імені й запиту дружби — жодної живої сесії, ім'я порожнє.

## 12. Вартість

Рядки локальної D1, прочитано / записано. 1500 людей, 300 відкритих справ, 20 000 рядків журналу.

| Дія | Рядки |
|---|---|
| Скарга: нова справа / п'ятдесят перша у справі / повтор | 22 / 11 · 78 / 5 · 12 / 0 |
| Черга, 31 справа з 300 | 434 / 0 |
| Справа з 51 скаргою | 353 / 0 |
| Рішення з трьома покараннями | 97 / 51 |
| Журнал, сторінка | 252 / 0 |
| Роль і нові покарання для звичайної людини | 0 / 0 |
| `/api/me/moderation` без покарань | 0 / 0 |
| Прибирання, коли нічого не прострочено | 27 / 0 |
| Зміна профілю, до / після міграції | 17 / 11 · 20 / 11 |
| Запит дружби, прийняття, видалення друга, `/social/summary`, `/api/auth/me` | До 2 рядків різниці |

Найгірша доба скарг: 200 × 11 записів і лічильники лімітів, до 4 % добової квоти записів. Процесорний час UNKNOWN, локально він не показовий. Важких обчислень немає, а межу 10 мс звіряє 11.5 на staging. Скарга з рейтингу — найдорожча, її міряти окремо.

## 13. Загрози й тести

| Загроза | Захист | Тест |
|---|---|---|
| Клієнт надсилає роль у тілі, заголовку, адресі | Роль читається лише з `staff` | Усі маршрути × (без входу, людина, модератор, адміністратор, відкликаний) за таблицею розділу 4 |
| Новий маршрут без перевірки | Обов'язкове поле ролі | Модуль із рядком без ролі не завантажується, тест перебирає всю таблицю |
| Модератор підвищує себе або когось | Маршруту немає, тригери | Прямі запити до D1, пошук у коді |
| Викрадений пароль чи сесія модератора | Один Google, записаний у ролі, добові межі, строки, журнал | Пароль, WG і доданий після входу другий Google не відкривають панель. Записаний Google не від'єднати. Google, доданий менше 7 днів тому, не дає отримати роль |
| CSRF, вбудовування у фрейм | Origin, CSRF, `SameSite`, CSP | Чужий Origin, без токена, фрейм |
| XSS через ім'я чи текст скарги в панелі | `esc()` усюди, CSP зі `script-src` | Набір ворожих рядків у кожному полі |
| Підбір номерів справ | Роль і конфлікт у запиті, однаковий 404 | Чужа, своя, адмінська, неіснуюча справа |
| Витік скаржника | Лише `n`, перелік полів, неправдива скарга без людини в журналі | Порівняння всіх відповідей, зокрема журналу й пошуку, з id і іменем скаржника |
| Перевірка існування профілю через скаргу | Однакова відповідь, ті самі запити й лічильники, без списку своїх скарг | Байтове порівняння п'яти випадків, також після вичерпання особистого ліміту, з вимкненими скаргами й коли вичерпано сотню незнайомих |
| Масові скарги, щоб прибрати людину | Немає автоматики, видно надійність | 50 скарг нічого не змінюють |
| Заповнення черги | Ліміти, одна справа на людину, окрема межа для незнайомих | Коли незнайомі вичерпали свою сотню, скарга друга проходить. Невідомі профілі сотню не витрачають |
| Модератор позбувається дружби, щоб вирішити справу | `staff_ties` 90 днів | Видалення друга, відхилення запиту, розблокування |
| Автор покарання обходить чуже оскарження | Заміна й зняття закриті, поки воно чекає | Спроба обох |
| Прострочене покарання заважає новому або роздвоює стан | База закриває його перед новим записом | Нове покарання й роль одразу після строку |
| Перевірка пароля через вигляд блокування | Лише після доказу входу | Неправильний пароль: та сама відповідь |
| Перепустка як сесія | Окрема cookie, таблиця й диспетчер | Перепустка на кожному маршруті `/api/me` та `/api/staff` — 401 або 404 |
| Обхід замка імені через прив'язку гри чи другий запит | Тригер у базі | Прив'язка під замком проходить, ім'я порожнє |
| Тихе редагування журналу | Тригери, номери підряд | UPDATE, DELETE, REPLACE |
| Рішення за застарілою сторінкою | `version` | 409 |

## 14. Перевірки

- **Node.** Матриця прав, тригери, мутації, строки з підміненим часом, відповіді без зайвих полів, міграція й відкат.
- **Playwright.** Скарга з кожного місця, дублікат, ліміт. Черга, рішення, 409. Попередження, замок імені, обмеження, блокування, вхід заблокованого, оскарження, зняття, повернення друзів. Роль, яку зняли у відкритій панелі. Клавіатура, 1440, 390 і 320 px, менше руху.
- **Гонки** — з розділу 11 плюс оскарження проти зняття і прибирання.
- **Вартість** — скрипт із межами за таблицею розділу 12, додатково на 5000 учасників рейтингу.
- **Вручну, власник** — оцінити вигляд, прочитати тексти покарань, увійти через справжній Google.

## 15. Підфази

| Підфаза | Що | Готово, коли |
|---|---|---|
| 11.1 Основа | Міграція й відкат, `staff_at` лише для записаного Google, диспетчер `/api/staff` (також на staging), CSP, роль у `/api/auth/me`, команда першого адміністратора, скрипти з розділу 11 у `tests/` | Матриця прав на порожніх маршрутах, мутації, гонки, відкат |
| 11.2 Скарги | Сторінка «Правила», `POST /api/me/reports`, форма, меню в усіх місцях, ліміти, скарга з рейтингу | Однакові відповіді, E2E з кожного місця |
| 11.3 Рішення | Черга, справа, покарання, замки в чинних маршрутах, строки, картка для людини | Кожне покарання діє й закінчується, 409, повний регрес |
| 11.4 Блокування й адміністратор | Вигляд заблокованого, відновлення його пароля, оскарження, люди, журнал, команда, прибирання | Повне коло: блок, оскарження, зняття, друзі повернулись |
| 11.5 Аудит і staging | Незалежний аудит без контексту, виправлення, staging, заміри CPU, чекліст власнику | Немає відкритих важливих знахідок, відновлення з копії перевірено |

До 11.4 `MODERATION` вимкнено на staging. Кнопка «Поскаржитись» не з'являється, поки немає кому розглядати.

## 16. Ризики

- **Один адміністратор.** Його рішення остаточні за бажанням власника, тому помилку може виправити лише він сам. Справу про себе не вирішить ніхто. Допоможе друга людина.
- **Черга без нагляду.** Якщо скарги ніхто не читає, кнопка обманює. Панель показує вік найстаршої скарги.
- **Обхід блокування новим профілем.** Технічного захисту без стеження за людьми немає.
- **Другий фактор** сайт не перевіряє, рішення 8.
- **Видалення профілю** не реалізовано. Коли з'явиться, має знеособити скарги й журнал, а не стерти рядки. Тригери 0011 зараз цього не дозволяють, тож потрібна буде власна міграція.
- **Закон.** OPEN QUESTION для Phase 12: сервіс у ЄС може мати обов'язки щодо скарг на незаконний вміст, зокрема від людей без профілю. Також перевірити, чи дозволено не приймати оскарження рішень адміністратора. Потрібна перевірка юриста, план її не замінює.
- **Скарга з рейтингу** коштує стільки, скільки перегляд рейтингу, і росте з кількістю учасників.
- **Скаржник не знає результату.** Так простіше й безпечніше, але хтось може вирішити, що скарги не читають.
- **Три неправдиві позначки** може поставити й помилковий модератор. Наслідок м'який: 30 днів без скарг, блокувати людей можна й далі, адміністратор позначку знімає.
- **Підтвердження саме записаним Google** тримається на маршруті 11.1: база не бачить, чим людина ввійшла. Тому це перший тест 11.1.

## 17. Аудит плану

Окремий агент без контексту перевіряв план і чернетку 2026-12-25 двічі: першу версію й виправлену. Частину атак він виконав на локальній базі та локальному Worker.

| Знахідка | Що зроблено |
|---|---|
| Серйозна: украденого пароля досить для панелі через доданий другий Google | Роль пам'ятає один Google, його не від'єднати |
| Серйозна: список своїх скарг показував, чи існує профіль, та імена заблокованих | Списку немає, ліміт рахує кожну спробу |
| Серйозна: заборона скаржитись видавала скаржника адміністратору | Замість покарання — безіменна позначка |
| Автор міг замінити покарання під час оскарження; оскарження після строку нічого не змінювало; конфлікт обходився видаленням друга; черга без межі на рішення; повторна скарга зникала 30 днів; скарги всьому сайту вимикали 40 профілів; нотатка жила довше за текст; прострочене покарання заважало новому | Виправлено в чернетці та правилах, кожне має перевірку: у базі вже зараз, у маршрутах — разом із ними |
| Дрібні: номери справ, відновлення пароля, посилання-запрошення, видалення скарг і оскаржень, межі часу та номерів журналу, змінні staging, неточні обіцянки в тексті | Виправлено |
| Блокування помітне тому, хто має id людини | Прийнято: людина й так зникає зі списків |

Друге коло підтвердило, що серйозні знахідки закрито, і нових серйозних не знайшло. Шість середніх: підміна Google перед призначенням, незнімна позначка, рядок журналу про власну справу, покарання, яке ніхто не міг зняти під час оскарження, передачі без межі, ліміт сайту. П'ять виправлено повністю, шосту зменшено, залишок у розділі 6. Дрібні виправлено або названо прийнятим ризиком. Правки після другого кола перевірено лише власними тестами: 156 перевірок, мутації та гонки.
