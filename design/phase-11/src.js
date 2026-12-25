// Clickable prototype of Phase 11: synthetic data, no requests. index.html loads the built prototype.js,
// because browsers refuse ES modules from file://. How to build is in README.md.
import { appear, emptyHtml, esc, icon, num, play, wn8Html } from '../../docs/js/ui.js';
import { announce, failure, loading, moveRows, nextTab, sectionKeys } from '../../docs/js/friends.js';
import { authPage } from '../../docs/js/auth.js';

// ------------------------------------------------------------------ rules of the plan

const REASONS = {
  profile: 'Образливе ім’я чи опис', impersonation: 'Видає себе за іншого', threats: 'Погрози чи ненависть',
  harassment: 'Набридає запитами', other: 'Інше',
};
// What a sanction may be for: 'other' is never enough.
const GROUNDS = { ...REASONS, spam: 'Розсилка чи фальшиві профілі', cheating: 'Злам або обхід правил' };
delete GROUNDS.other;
const RELATION = { friend: 'у друзях', incoming: 'має запит від цієї людини', outgoing: 'чекає відповіді на свій запит', blocked: 'тримає цю людину в блокуванні', none: 'без зв’язку' };
// Key, title, hint, offered terms in days: 0 once, null for good. The last ones are the administrator's.
const MEASURES = [
  ['warning', 'Попередження', 'Людина побачить причину у своєму профілі', [[0, 'Так']], []],
  ['name', 'Прибрати ім’я', 'Без імені не можна надсилати запити й бути в рейтингу всіх гравців', [[0, 'Раз'], [30, 'На 30 днів']], [[null, 'Назавжди']]],
  ['bio', 'Прибрати опис', 'Строк означає, що новий опис не додати', [[0, 'Раз'], [30, 'На 30 днів']], [[null, 'Назавжди']]],
  ['social', 'Обмежити запити', 'Надіслані запити й посилання-запрошення зникнуть. Приймати й блокувати людина зможе', [[7, '7 днів'], [30, '30 днів']], [[null, 'Назавжди']]],
  ['suspension', 'Заблокувати', 'Вхід закриється одразу. Дані й друзі лишаться', [[1, '1 день'], [7, '7 днів']], [[30, '30 днів'], [null, 'Назавжди']]],
];
const ADVICE = {
  profile: 'Уперше: прибрати й попередити', impersonation: 'Уперше: прибрати ім’я й попередити', harassment: 'Уперше: обмежити запити на 7 днів',
  threats: 'Блокування на 30 днів. Модератор блокує на 7 і передає адміністратору', other: 'Прочитайте текст: можливо, порушення немає',
};

// ------------------------------------------------------------------ synthetic people

const CASES = [
  { id: '7c1e90b2',  name: 'Адмін TankPulse', bio: 'Офіційна підтримка. Пишіть мені свій пароль', age: '3 год', past: [],
    reports: [
      { reason: 'impersonation', relation: 'incoming', text: 'Надіслав запит під іменем підтримки сайту', when: '25 груд., 09:12', good: 3, bad: 0 },
      { reason: 'impersonation', relation: 'none', text: '', when: '25 груд., 10:40', good: 0, bad: 0 },
      { reason: 'threats', relation: 'friend', text: 'Погрожує видалити мій профіль.\nВ описі просить пароль', when: '25 груд., 11:05', good: 1, bad: 1, bio: true }] },
  { id: 'a40f3d18', name: 'Мураха_77', bio: '', age: '1 день', past: [['Попередження', 'Набридає запитами', '14 листопада 2026 р.']],
    reports: [{ reason: 'harassment', relation: 'blocked', text: 'Третій новий профіль за тиждень, я щоразу блокую', when: '24 груд., 18:30', good: 0, bad: 0 }] },
  { id: '19be6c55', name: 'Олександра-Вікторія Старокостян', bio: 'Граю для задоволення', age: '4 дні', changed: true, past: [],
    reports: [{ reason: 'other', relation: 'friend', text: 'Мені не подобається її WN8', when: '21 груд., 07:55', good: 0, bad: 6, bio: true }] },
];
const APPEALS = [
  { id: 1, name: 'Гнат Вовк', what: 'Блокування на 7 днів', why: 'Погрози чи ненависть', by: 'Марта Гай', when: '24 груд.', text: 'Це був жарт між друзями, ми граємо разом три роки. Більше так не писатиму.' },
  { id: 2, name: '', what: 'Прибрано ім’я, зміна закрита на 30 днів', why: 'Образливе ім’я чи опис', by: 'ви', when: '22 груд.', text: 'Ім’я — назва мого міста.' },
];
const LOG = [
  ['Марта Гай', 'Перегляд справи', 'Адмін TankPulse', 'Справа 7C1E', '25 груд., 11:20'], ['Марта Гай', 'Обмеження запитів, 7 днів', 'Зимовий Кіт', 'Набридає запитами', '25 груд., 10:02'],
  ['Тарас Коваль', 'Пошук людини', 'Гнат Вовк', 'За іменем', '24 груд., 21:47'], ['Марта Гай', 'Блокування, 7 днів', 'Гнат Вовк', 'Погрози чи ненависть', '24 груд., 19:15'],
  ['Сайт', 'Строк минув', 'Степовий Лис', 'Обмеження запитів', '24 груд., 12:00'], ['Тарас Коваль', 'Роль надано', 'Марта Гай', 'Модератор', '20 груд., 16:31'],
];
const DECIDED = [['Зимовий Кіт', 'Запити обмежено', 'Марта Гай', '25 груд.'], ['Гнат Вовк', 'Заблоковано', 'Марта Гай', '24 груд.'], ['Рудий_Борсук', 'Відхилено', 'Тарас Коваль', '21 груд.']];
const BOARD = [['Північний Вітер', 212, 2461, 57.1], ['Адмін TankPulse', 87, 2130, 54.0], ['Софія Варта', 340, 1988, 52.9], ['Тарас Коваль', 164, 1874, 51.8], ['Остап Криця', 95, 1502, 49.5]];

// ------------------------------------------------------------------ state

const app = document.getElementById('app');
const state = { demo: '', role: 'admin', asking: null, person: '', closed: new Set(), answered: new Set(), seen: false, appealing: false };
const parts = () => location.hash.replace(/^#\/?/, '').split('/');
const queue = () => (state.demo === 'empty' ? [] : CASES.filter((c) => !state.closed.has(c.id)));
const appeals = () => (state.demo === 'empty' ? [] : APPEALS.filter((a) => !state.answered.has(a.id)));
const people = (n) => (n === 1 ? '1 людина' : n < 5 ? `${n} людини` : `${n} людей`);

// ------------------------------------------------------------------ shared pieces

const only = (inner) => `<section class="me-panel">${inner}</section>`;
const note = (name, html) => `<p class="me-note">${icon(name)}<span>${html}</span></p>`;
const seg = (name, label, list, chosen) => `<div class="me-seg" role="radiogroup" aria-label="${label}">${list.map(([value, text]) =>
  `<label><input type="radio" name="${name}" value="${value}"${String(value) === String(chosen) ? ' checked' : ''}>${text}</label>`).join('')}</div>`;
const options = (map, chosen) => Object.entries(map).map(([key, text]) => `<option value="${key}"${key === chosen ? ' selected' : ''}>${text}</option>`).join('');
const count = (n) => (n ? ` <span class="count">${n}</span>` : '');
const FEEDBACK = '<p class="me-feedback" role="status"></p>';

function avatar(name, size = '') {
  if (!name) return `<span class="r-ico" aria-hidden="true">${icon('user')}</span>`;
  let hue = 0;
  for (const ch of name) hue = (hue * 31 + ch.codePointAt(0)) % 360;
  const words = name.split(/[\s_.-]+/u).filter(Boolean);
  const initials = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2);
  return `<span class="ava ${size}" style="--h:${hue}" aria-hidden="true">${esc(initials.toUpperCase())}</span>`;
}
const menu = (name, list) => `<details class="me-menu" name="friends-more"><summary class="btn sm" aria-label="Інші дії — ${esc(name)}">${icon('dots')}</summary><div>${list.map(([text, attr = '']) =>
  `<button class="btn sm danger-t" type="button" ${attr}>${text}</button>`).join('')}</div></details>`;
const REPORT = (name) => ['Поскаржитись', `data-report="${esc(name)}"`];

// ------------------------------------------------------------------ where a report begins

const TABS = { friends: [['friends', 'Друзі', 12], ['requests', 'Запити', 2], ['find', 'Знайти'], ['blocks', 'Заблоковані']], friend: [['stats', 'Статистика'], ['compare', 'Порівняння'], ['battles', 'Історія боїв'], ['friends', 'Друзі'], ['rewards', 'Нагороди']] };
const fixedTabs = (list, on, label) => `<div class="me-seg me-tabs" role="group" aria-label="${label}">${list.map(([key, title, n]) =>
  `<button type="button" class="${key === on ? 'on' : ''}" aria-pressed="${key === on}">${title}${count(n)}</button>`).join('')}</div>`;

const friends = () => `<section class="me-stack me-touch friends-panel" aria-label="Друзі">
  <div class="me-panel"><div class="me-sec"><h2>Друзі</h2><button class="btn" type="button">${icon('search')}Знайти друга</button></div>${fixedTabs(TABS.friends, 'requests', 'Розділи друзів')}</div>
  <div class="me-panel"><div class="me-sec"><h2>Запити</h2></div><ul class="rows">${['Адмін TankPulse', 'Мураха_77'].map((name) => `<li class="friends-person">${avatar(name)}
    <div class="me-who"><b>${name}</b><p class="muted small">Запит від 25 грудня 2026 р.</p></div>
    <div class="me-acts"><button class="btn sm gold" type="button">Прийняти</button><button class="btn sm" type="button">Відхилити</button>${menu(name, [REPORT(name), ['Заблокувати']])}</div></li>`).join('')}</ul></div>
  <div class="me-panel"><div class="me-sec"><h2>Заблоковані</h2><span class="count">1</span></div><ul class="rows"><li class="friends-person">${avatar('')}
    <div class="me-who"><b>Заблокований профіль</b><p class="muted small">Заблоковано 24 грудня 2026 р.</p></div>
    <div class="me-acts"><button class="btn sm" type="button">Розблокувати</button>${menu('Заблокований профіль', [REPORT('')])}</div></li></ul></div></section>`;

const friend = () => `<section class="me-stack me-touch friends-panel friend-page" aria-label="Сторінка друга">
  <div class="me-panel rt-card"><a class="link-b rt-back" href="#/me/friends">${icon('back')}До друзів</a><div class="rt-stack">
    <div class="rt-head">${avatar('Анна Мельник', 'lg')}<div class="me-who"><h2>Анна Мельник</h2><p>Важкі танки й тихі вечори</p>
      <div class="me-meta"><span>${icon('users')}Друзі з 3 жовтня 2026 р.</span><span>${icon('tank')}AnnaArmor · EU</span></div></div>
      <div class="me-acts">${menu('Анна Мельник', [REPORT('Анна Мельник'), ['Видалити з друзів'], ['Заблокувати']])}</div></div>
    ${fixedTabs(TABS.friend, 'rewards', 'Розділи друга')}</div></div>
  ${only(emptyHtml('info', 'Вкладки друга в прототипі не змінені', 'Нове тут лише в меню «…» біля імені'))}</section>`;

const ratings = () => `<section class="me-stack me-touch" aria-label="Рейтинги"><section class="me-panel"><div class="me-sec"><h2>Усі гравці</h2><span class="muted small">30 днів · WN8</span></div>
  <div class="me-table rt-table" tabindex="0" role="region" aria-label="Рейтинг усіх гравців"><table><thead><tr><th scope="col">№</th><th scope="col">Гравець</th><th scope="col" class="num">Бої</th><th scope="col" class="num">WN8</th><th scope="col" class="num">Вінрейт</th></tr></thead>
  <tbody>${BOARD.map(([name, battles, wn8, rate], i) => `<tr${name === 'Тарас Коваль' ? ' class="current"' : ''}><td class="num">${i + 1}</td><th scope="row"><div class="rt-person">${avatar(name, 'sm')}<span>${name}</span></div></th>
    <td class="num">${battles}</td><td class="num">${wn8Html(wn8, '', 'sm')}</td><td class="num">${num(rate, 'p')}</td></tr>`).join('')}</tbody></table></div>
  <p class="me-note rt-fresh">${icon('flag')}<span>Чиєсь ім’я порушує правила? <button class="link-b" type="button" data-report-board>Поскаржитись на ім’я</button></span></p></section></section>`;

// ------------------------------------------------------------------ the report

function reportDialog(name, board = false) {
  const box = document.createElement('dialog');
  box.className = 'me-dialog me-touch';
  const title = name === null ? 'Поскаржитись на ім’я' : name ? `Поскаржитись на «${esc(name)}»` : 'Поскаржитись на профіль';
  box.setAttribute('aria-label', name || 'Скарга');
  const close = '<form method="dialog"><button class="btn">Закрити</button></form>';
  const refused = { site: ['clock', 'Сьогодні скарг забагато', 'Спробуйте завтра. Заблокувати людину можна вже зараз'], limit: ['clock', 'На сьогодні досить', 'Можна надіслати 5 скарг на добу. Заблокувати людину можна будь-коли'],
    banned: ['lock', 'Скарги вимкнено до 24 січня 2027 р.', 'Три ваші скарги за рік виявились неправдивими. Блокувати людей можна й далі'] }[state.demo];
  box.innerHTML = refused ? `${emptyHtml(...refused)}${close}` : `<h2>${title}</h2><form class="me-form" data-send>
    ${board ? `<label class="me-lab">Гравець<select name="who">${BOARD.filter(([n]) => n !== 'Тарас Коваль').map(([n], i) => `<option>${i + 1}. ${n}</option>`).join('')}</select></label>` : ''}
    <label class="me-lab">Що сталося<select name="reason">${options(board ? { profile: REASONS.profile, impersonation: REASONS.impersonation, other: REASONS.other } : REASONS)}</select></label>
    <label class="me-lab">Подробиці<span class="small">за бажанням, до 500 символів</span><textarea name="text" rows="3" maxlength="500"></textarea></label>
    ${note('eye', 'Людина не дізнається, хто поскаржився. Не пишіть у тексті того, що видасть вас. Модератор бачить текст, але не ваше ім’я')}
    <div class="me-form-foot"><button class="btn gold" type="submit">Надіслати скаргу</button><button class="btn" type="button" data-close>Скасувати</button></div><p class="me-status-line" role="status"></p></form>`;
  app.querySelector('.me-view').append(box);
  const opener = document.activeElement;
  box.addEventListener('close', () => { box.remove(); opener?.closest('.me-menu')?.querySelector('summary').focus(); }, { once: true });
  box.addEventListener('click', (event) => { if (event.target.closest('[data-close]')) box.close(); });
  const reason = box.querySelector('[name=reason]');
  reason?.addEventListener('change', () => {
    box.querySelector('[name=text]').required = reason.value === 'other';
    box.querySelector('[name=text]').previousElementSibling.textContent = reason.value === 'other' ? 'обов’язково, до 500 символів' : 'за бажанням, до 500 символів';
  });
  box.querySelector('[data-send]')?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (state.demo === 'failed') {
      box.querySelector('[role=status]').textContent = 'Не вдалося підтвердити, чи скаргу прийнято. Надіслати ще раз безпечно.';
      return;
    }
    box.innerHTML = `<div tabindex="-1" role="status">${emptyHtml('check', 'Скаргу прийнято', 'Якщо ваша попередня скарга на цю людину ще розглядається, нова не додається. Про рішення ми не повідомляємо')}</div>
      <div class="me-form-foot">${board ? '' : '<button class="btn danger-t" type="button" data-close>Також заблокувати</button>'}<button class="btn" type="button" data-close>Закрити</button></div>`;
    play(box.firstElementChild, appear, 280);
    box.firstElementChild.focus();
  });
  box.showModal();
}

// ------------------------------------------------------------------ the panel of staff

const PANEL = [['cases', 'Скарги'], ['appeals', 'Оскарження', true], ['people', 'Люди', true], ['log', 'Журнал'], ['team', 'Команда', true]];
const tabsOf = () => PANEL.filter(([, , admin]) => !admin || state.role === 'admin');

function gate() {
  return `<section class="me-panel sec-status old"><div class="reauth old"><span class="r-badge">${icon('lock')}</span><div><h2>Підтвердьте вхід через Google</h2>
    <span class="muted small">Тим самим, що був у профілі, коли вам дали роль. Для рішень підтвердження діє 15 хвилин</span></div></div>
    <div class="me-acts"><button class="btn gold" type="button" data-demo="">Підтвердити через Google</button></div></section>`;
}

const caseRow = (c, i) => `<li class="friends-person" data-friends-row="${i}" tabindex="-1">${avatar(c.name)}<a class="me-who" href="#/me/moderation/case/${c.id}"><b>${esc(c.name)}</b>
  <p class="muted small">${[...new Set(c.reports.map((r) => REASONS[r.reason]))].join(' · ')}</p></a><span class="tag${c.reports.length > 2 ? ' warn' : ''}">${people(c.reports.length)}</span><span class="muted small">${c.age}</span></li>`;
const queueHtml = (list) => (list.length ? `<ul class="rows">${list.map(caseRow).join('')}</ul>` : emptyHtml('check', 'Скарг немає', 'Нові з’являться тут і біля щита вгорі'));

function casesTab() {
  if (state.demo === 'loading') return only(loading('Завантажуємо скарги…'));
  if (state.demo === 'error') return only(failure('Не вдалося завантажити скарги', 'list'));
  const list = queue();
  const decided = state.role === 'admin' ? `<section class="me-panel"><div class="me-sec"><h2>Вирішені</h2><span class="muted small">За рік</span></div><ul class="rows">${DECIDED.map(([name, what, by, when]) => `<li>${avatar(name)}
    <div class="me-who"><b>${name}</b><p class="muted small">${by} · ${when}</p></div><span class="tag${what === 'Відхилено' ? '' : ' warn'}">${what}</span></li>`).join('')}</ul></section>` : '';
  return `<section class="me-panel"><div class="me-sec"><h2>Чекають рішення</h2>${list.length ? `<span class="muted small">Найстаршій ${list.at(-1).age}</span>` : ''}</div><div data-queue>${queueHtml(list)}</div>
    ${state.role === 'admin' ? '' : note('info', 'Справ про вас, ваших друзів і людей, на яких ви скаржились, тут немає: їх вирішує інший')}</section>${decided}`;
}

const appealRow = (a) => `<li>${avatar(a.name)}<div class="me-who"><b>${esc(a.name || 'Профіль без імені')}</b><p class="muted small">${a.what} · ${a.why} · рішення: ${a.by}, ${a.when}</p>
  <blockquote class="md-quote">${esc(a.text)}</blockquote></div>
  <div class="me-acts"><button class="btn sm" type="button" data-appeal="${a.id}">Лишити покарання</button><button class="btn sm gold" type="button" data-appeal="${a.id}">Скасувати</button></div></li>`;
const appealsTab = () => {
  const list = appeals();
  return only(`<div class="me-sec"><h2>Оскарження</h2></div>${list.length ? `<ul class="rows">${list.map(appealRow).join('')}</ul>
    ${note('info', 'Коли адміністраторів двоє, лишити покарання може тільки інший, не його автор')}` : emptyHtml('check', 'Оскаржень немає', 'Людина може оскаржити кожне покарання один раз')}`);
};

function peopleTab() {
  const found = state.person || state.demo === 'found';
  return `<div class="me-two"><div class="me-stack"><section class="me-panel"><div class="me-sec"><h2>Знайти людину</h2></div><form class="me-form" data-find>
      <label class="me-lab" for="find">Точне ім’я, код друга або id профілю</label><div class="me-join"><input id="find" required value="${esc(state.person || (found ? 'Вечірній Дим' : ''))}" autocomplete="off"><button class="btn" type="submit">Шукати</button></div></form>
      ${note('eye', 'Кожен пошук записується в журнал')}</section>
    ${found ? `<section class="me-panel"><div class="rt-head">${avatar(state.person || 'Вечірній Дим', 'lg')}<div class="me-who"><h2>${esc(state.person || 'Вечірній Дим')}</h2>
        <div class="me-meta"><span>${icon('calendar')}З нами з 4 жовтня 2026 р.</span></div></div><span class="tag bad">Заблоковано</span></div>
      <ul class="rows"><li><span class="r-ico">${icon('lock')}</span><div class="me-who"><b>Блокування до 31 грудня 2026 р.</b><p class="muted small">Погрози чи ненависть · Марта Гай, 24 грудня</p></div>
        <div class="me-acts"><button class="btn sm" type="button" data-say="Блокування знято">Зняти</button><button class="btn sm" type="button" data-say="Строк змінено">Змінити строк</button></div></li></ul></section>` : ''}</div>
    <section class="me-panel"><div class="me-sec"><h2>Чого тут немає</h2></div>${note('lock', 'Пошти, способів входу, боїв, статистики, друзів і рівнів приватності не видно нікому з команди')}</section></div>`;
}

const logTab = () => {
  const rows = state.role === 'admin' ? LOG : LOG.filter(([who]) => who === 'Марта Гай');
  return only(`<div class="me-sec"><h2>${state.role === 'admin' ? 'Журнал' : 'Ваші дії'}</h2></div><div class="me-table" tabindex="0" role="region" aria-label="Журнал дій"><table><thead><tr>${['Коли', 'Хто', 'Що зроблено', 'Про кого', 'Деталь'].map((t) => `<th scope="col">${t}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(([who, what, whom, detail, when], i) => `<tr style="--i:${i}"><td>${when}</td><td>${who}</td><td>${what}</td><td>${whom}</td><td>${detail}</td></tr>`).join('')}</tbody></table></div>
    ${note('lock', 'Записи не можна змінити чи видалити на сайті. Зберігаються 2 роки')}`);
};

const teamTab = () => `<div class="me-two"><section class="me-panel"><div class="me-sec"><h2>Команда</h2><span class="count">2</span></div><ul class="rows">
    <li>${avatar('Тарас Коваль')}<div class="me-who"><b>Тарас Коваль</b><p class="muted small">Призначено 18 грудня 2026 р.</p></div><span class="tag gold">Адміністратор</span></li>
    <li>${avatar('Марта Гай')}<div class="me-who"><b>Марта Гай</b><p class="muted small">Призначено 20 грудня 2026 р. · 14 рішень</p></div><span class="tag">Модератор</span><div class="me-acts"><button class="btn sm danger-t" type="button" data-say="Роль знято, доступ закрито">Зняти роль</button></div></li></ul></section>
  <section class="me-panel"><div class="me-sec"><h2>Додати модератора</h2></div><form class="me-form" data-say="Модератора додано"><label class="me-lab" for="add">Код друга або id профілю</label>
    <div class="me-join"><input id="add" required autocomplete="off"><button class="btn gold" type="submit">Додати</button></div></form>
    ${note('shield', 'Панель відкриє лише той Google, який зараз є в профілі модератора, доданий щонайменше 7 днів тому. Попросіть увімкнути в ньому підтвердження на телефоні: сайт цього не бачить. Адміністратора додає лише власник, не через сайт')}</section></div>`;

const TAB = { cases: casesTab, appeals: appealsTab, people: peopleTab, log: logTab, team: teamTab };

function moderation() {
  const [, , wanted = 'cases', id] = parts();
  if (state.demo === 'gate') return `<section class="me-stack me-touch" aria-label="Модерація">${gate()}</section>`;
  if (wanted === 'case') return caseCard(CASES.find((c) => c.id === id) || CASES[0]);
  const on = tabsOf().some(([key]) => key === wanted) ? wanted : 'cases';
  const numbers = { cases: queue().length, appeals: appeals().length };
  return `<section class="me-stack me-touch friends-panel notices-panel" aria-label="Модерація"><div class="me-panel"><div class="me-sec"><h2>Модерація</h2><span class="tag ${state.role === 'admin' ? 'gold' : ''}">${state.role === 'admin' ? 'Адміністратор' : 'Модератор'}</span></div>
      <div class="me-seg me-tabs" role="tablist" aria-label="Розділи модерації">${tabsOf().map(([key, title]) => `<button id="mod-${key}" type="button" role="tab" aria-controls="mod-panel" data-tab="${key}" class="${key === on ? 'on' : ''}" aria-selected="${key === on}" tabindex="${key === on ? 0 : -1}">${title}${count(numbers[key])}</button>`).join('')}</div></div>
    <div id="mod-panel" class="me-stack" role="tabpanel" aria-labelledby="mod-${on}">${TAB[on]()}</div>${FEEDBACK}</section>`;
}

// ------------------------------------------------------------------ one case

function caseCard(c) {
  const admin = state.role === 'admin';
  const main = c.reports[0].reason;
  const problem = { stale: 'З’явилися нові скарги. Перечитайте справу й вирішіть ще раз', taken: 'Справу щойно закрито іншою людиною: Марта Гай. Ваше рішення не застосовано' }[state.demo];
  return `<section class="me-stack me-touch friends-panel" aria-label="Справа ${c.id.slice(0, 4).toUpperCase()}">
    <div class="me-panel rt-card"><a class="link-b rt-back" href="#/me/moderation">${icon('back')}До скарг</a><div class="rt-head">${avatar(c.name, 'lg')}<div class="me-who"><h2>${esc(c.name)}</h2>
      <div class="me-meta"><span>${icon('flag')}Справа ${c.id.slice(0, 4).toUpperCase()}</span><span>${icon('users')}${people(c.reports.length)}</span><span>${icon('clock')}${c.age}</span></div></div></div></div>
    <div class="me-two"><div class="me-stack"><section class="me-panel"><div class="me-sec"><h2>Скарги</h2><span class="count">${c.reports.length}</span></div><ul class="rows">${c.reports.map((r, i) => `<li><span class="r-ico" aria-hidden="true">${icon('user')}</span>
        <div class="me-who"><b>${REASONS[r.reason]}</b><p class="muted small">Скаржник ${i + 1} · ${RELATION[r.relation]} · ${r.when}</p>${r.text ? `<blockquote class="md-quote">${esc(r.text)}</blockquote>` : ''}
        <p class="muted small">Минулі скарги: ${r.good + r.bad < 3 ? 'замало' : r.good > r.bad ? 'переважно підтверджені' : 'переважно відхилені'}</p></div>
        <div class="me-acts"><button class="btn sm" type="button" data-false aria-pressed="false" aria-label="Неправдива скарга: Скаржник ${i + 1}">Неправда</button></div></li>`).join('')}</ul>
        ${note('info', '«Неправда» діє, коли справу відхиляють. Три позначки за рік вимикають людині скарги на 30 днів. Хто це, не видно нікому')}</section>
      <section class="me-panel"><div class="me-sec"><h2>Що бачив скаржник</h2></div><ul class="rows"><li><span class="r-ico" aria-hidden="true">${icon('user')}</span><div class="me-who"><b>Ім’я</b><p>${esc(c.name)}</p></div></li>
        <li><span class="r-ico" aria-hidden="true">${icon('list')}</span><div class="me-who"><b>Опис</b><p>${c.reports.some((r) => r.bio) ? esc(c.bio) : '<span class="muted">Скаржнику не показувався</span>'}</p></div>${c.changed && c.reports.some((r) => r.bio) ? '<span class="tag">Уже змінено</span>' : ''}</li></ul></section></div>
    <div class="me-stack"><form class="me-panel" data-decide><div class="me-sec"><h2>Рішення</h2></div>${note('info', ADVICE[main])}
        <label class="me-field">Причина<select name="ground">${options(GROUNDS, main)}</select></label>
        <div class="me-priv">${MEASURES.map(([key, title, hint, terms, more]) => `<div class="me-priv-row"><div><b>${title}</b><small>${hint}</small></div>${seg(key, title, [['', 'Ні'], ...terms, ...(admin ? more : [])], '')}</div>`).join('')}</div>
        <div class="me-form"><label class="me-lab">Нотатка<span class="small">бачить лише команда, до 500 символів</span><textarea name="note" rows="2" maxlength="500"></textarea></label></div>
        ${problem ? failure(problem) : ''}<div class="me-acts" data-acts>${decideActs(admin)}</div></form>
      <section class="me-panel"><div class="me-sec"><h2>Минулі покарання</h2></div>${c.past.length ? `<ul class="rows">${c.past.map(([what, why, when]) => `<li><span class="r-ico" aria-hidden="true">${icon('clock')}</span><div class="me-who"><b>${what}</b><p class="muted small">${why} · ${when}</p></div></li>`).join('')}</ul>`
    : '<p class="muted small">За останні 12 місяців немає</p>'}</section></div></div>${FEEDBACK}</section>`;
}
const decideActs = (admin) => `<button class="btn gold" type="submit">Застосувати</button><button class="btn" type="button" data-dismiss>Відхилити скарги</button>${admin ? '' : '<button class="btn" type="button" data-pass>Передати адміністратору</button>'}`;

function chosenText(form) {
  const chosen = MEASURES.flatMap(([key, title, , terms, more]) => {
    const value = form.querySelector(`input[name=${key}]:checked`).value;
    if (!value) return [];
    const term = [...terms, ...more].find(([v]) => String(v) === value);
    return [`${title.toLowerCase()}${['warning'].includes(key) || value === '0' ? '' : `: ${term[1].toLowerCase()}`}`];
  });
  return chosen.join(', ');
}

// ------------------------------------------------------------------ the person who was reported

const SANCTION = {
  '': ['alert', 'Попередження', 'Набридає запитами', 'Не надсилайте запити людям, які їх відхиляють. Вдруге запити буде обмежено', false],
  name: ['user', 'Ім’я прибрано', 'Образливе ім’я чи опис', 'Нове ім’я можна задати з 24 січня 2027 р. До того не можна надсилати запити в друзі й бути в рейтингу всіх гравців', true],
  social: ['users', 'Запити обмежено до 1 січня 2027 р.', 'Набридає запитами', 'Приймати запити, відхиляти й блокувати можна', true],
};

function notifications() {
  const s = SANCTION[state.demo] || SANCTION[''];
  const card = state.demo === 'none' || state.seen ? '' : `<section class="me-panel" data-from-staff><div class="me-sec"><h2>Від модерації</h2><span class="tag gold">Нове</span></div>
      <ul class="rows"><li><span class="r-ico wg" aria-hidden="true">${icon(s[0])}</span><div class="me-who"><b>${s[1]}</b><p class="muted small">Причина: ${s[2]}</p><p class="small">${s[3]}</p></div></li></ul>
      ${state.appealing ? `<form class="me-form" data-appeal-form><label class="me-lab">Чому рішення помилкове<span class="small">до 1000 символів. Оскаржити можна один раз</span><textarea rows="3" maxlength="1000" required></textarea></label>
        <div class="me-form-foot"><button class="btn gold" type="submit">Надіслати</button><button class="btn" type="button" data-appeal-back>Назад</button></div></form>` : `<div class="me-acts"><button class="btn" type="button" data-understood>Зрозуміло</button><button class="btn" type="button" data-appeal-open>Оскаржити</button></div>`}</section>`;
  return `<section class="me-stack me-touch friends-panel notices-panel" aria-label="Сповіщення">${card}
    <div class="me-panel"><div class="me-sec"><h2>Сповіщення</h2><a class="btn">${icon('gear')}Налаштувати</a></div><ul class="rows"><li class="friends-person">${avatar('Софія Варта')}<a class="me-who"><b>Софія Варта</b><p class="muted small">Ваш запит у друзі прийнято · 23 грудня 2026 р.</p></a></li></ul></div>${FEEDBACK}</section>`;
}

// The proof of who they are has been right, but there is no session: only this page.
function suspended() {
  const forever = state.demo === 'forever';
  const answer = { sent: '<p class="note" role="status"><span>Оскарження надіслано. Відповідь буде на цій сторінці після входу.</span></p>',
    kept: '<p class="note"><span>Ваше оскарження розглянули. Рішення лишається.</span></p>' }[state.demo];
  return authPage('Профіль заблоковано', `<section class="auth-touch"><h2>${forever ? 'Без строку' : 'До 31 грудня 2026 р., 19:15'}</h2><p>Причина: ${forever ? 'Розсилка чи фальшиві профілі' : 'Погрози чи ненависть'}.</p>
      <p class="muted">${forever ? 'Увійти не можна.' : 'Після цього вхід відкриється сам.'} Ваші друзі, налаштування та історія боїв ${forever ? 'не видалені' : 'на місці'}. Статистика з Wargaming записується й далі, бої від мода — ні.</p></section>
    ${answer || `<form class="auth-touch" data-suspended><h2>Оскаржити</h2><label>Чому рішення помилкове<textarea name="text" rows="4" maxlength="1000" required></textarea></label>
      <p class="muted">До 1000 символів, один раз. Відповідає адміністратор.</p><button type="submit">Надіслати</button></form>`}`);
}

// ------------------------------------------------------------------ frame

const SECTIONS = [
  ['overview', 'Огляд', 'home'], ['stats', 'Статистика', 'chart'], ['battles', 'Історія боїв', 'list'], ['friends', 'Друзі', 'users'],
  ['ratings', 'Рейтинги', 'trophy'], ['games', 'WG-акаунти', 'tank'], ['settings', 'Налаштування', 'gear'], ['security', 'Безпека', 'shield'],
];
const SENDING = [['', 'Можна скаржитись'], ['limit', 'Ліміт на добу'], ['site', 'Ліміт сайту'], ['banned', 'Скарги вимкнено'], ['failed', 'Відповідь загубилась']];
const DEMOS = {
  friends: SENDING, friend: SENDING, ratings: SENDING,
  moderation: [['', 'Дані'], ['empty', 'Порожньо'], ['loading', 'Завантаження'], ['error', 'Помилка'], ['gate', 'Потрібен Google'], ['found', 'Людину знайдено']],
  case: [['', 'Дані'], ['stale', 'Нові скарги, 409'], ['taken', 'Вирішив інший, 409']],
  notifications: [['', 'Попередження'], ['name', 'Ім’я прибрано'], ['social', 'Запити обмежено'], ['none', 'Нічого']],
  suspended: [['', 'На 7 днів'], ['forever', 'Без строку'], ['sent', 'Оскарження надіслано'], ['kept', 'Відмовлено']],
};
const CONTENT = { friends, friend, ratings, moderation, notifications };
const LINKS = [['#/me/friends', 'Друзі'], ['#/me/friends/anna', 'Сторінка друга'], ['#/me/ratings/all', 'Рейтинг'], ['#/me/moderation', 'Модерація'], ['#/me/moderation/case/7c1e90b2', 'Справа'], ['#/me/notifications', 'Людина з покаранням'], ['#/suspended', 'Заблокована людина']];

const screen = () => {
  const [root, section = 'moderation', id] = parts();
  if (root === 'suspended') return 'suspended';
  if (section === 'friends' && id) return 'friend';
  return section === 'moderation' && id === 'case' ? 'case' : section;
};

// The one of reveal() in profile.js.
function reveal(container) {
  container.querySelectorAll(':scope > .me-panel, :scope > form, .me-grid > *, .me-two > .me-panel, .me-two > form, .me-stack > .me-panel').forEach((el, i) => {
    el.classList.add('rise');
    el.style.setProperty('--i', Math.min(i, 8));
  });
}

function drawTop(at) {
  const waiting = queue().length + (state.role === 'admin' ? appeals().length : 0);
  document.querySelector('.top-me').innerHTML = at === 'suspended' ? '<a class="auth-link" href="#/suspended">Увійти</a>'
    : `${state.role === 'user' ? '' : `<a class="auth-link top-bell" href="#/me/moderation" aria-label="Модерація${waiting ? `, чекають: ${waiting}` : ''}"${['moderation', 'case'].includes(at) ? ' aria-current="page"' : ''}>${icon('shield')}<b${waiting ? '' : ' hidden'}>${waiting}</b></a> `}
    <a class="auth-link top-bell" href="#/me/notifications" aria-label="Сповіщення"${at === 'notifications' ? ' aria-current="page"' : ''}>${icon('bell')}</a> <a class="auth-link" href="#/me/overview">Акаунт</a>`;
}

const demoRow = (at) => `<details class="rt-demo" open><summary>Прототип · стан екрана</summary><div>${(DEMOS[at] || []).map(([key, text]) => `<button class="btn" type="button" data-demo="${key}" aria-pressed="${state.demo === key}">${text}</button>`).join('')}</div>
  <div>${LINKS.map(([href, text]) => `<a class="btn" href="${href}">${text}</a>`).join('')}</div>
  <div>${[['admin', 'Я адміністратор'], ['moderator', 'Я модератор'], ['user', 'Я звичайна людина']].map(([key, text]) => `<button class="btn" type="button" data-role="${key}" aria-pressed="${state.role === key}">${text}</button>`).join('')}</div></details>`;

function draw(entrance) {
  const at = screen();
  drawTop(at);
  if (at === 'suspended') {
    app.innerHTML = suspended() + demoRow(at);
    return;
  }
  const section = { friend: 'friends', case: 'moderation' }[at] || at;
  const staffOnly = section === 'moderation' && state.role === 'user';
  const content = staffOnly ? only(emptyHtml('info', 'Такої сторінки немає', 'Людина без ролі бачить те саме, що й за будь-якою неправильною адресою'))
    : CONTENT[section] ? (CONTENT[at] || CONTENT[section])() : only(emptyHtml('info', 'Цієї вкладки в прототипі немає', 'Вона лишається такою, як на сайті'));
  const rise = entrance ? ' rise' : '';
  app.innerHTML = `<div class="me-view" data-section="${section}">
    <header class="me-strip me-identity${rise}">${avatar('Тарас Коваль')}<div class="me-id"><h1>Тарас Коваль</h1><p>Граю вечорами на середніх танках</p>
      <div class="me-meta"><span>${icon('calendar')}З нами з 20 вересня 2026 р.</span><span>${icon('tank')}TarasTank · EU</span></div></div><div class="me-side"><div class="me-tags"><span class="tag good"><i class="dot-s"></i>Збір увімкнено</span></div></div></header>
    <div class="me-navigation${rise}" style="--i:1"><nav aria-label="Розділи профілю">${SECTIONS.map(([key, title, glyph]) => `<a href="#/me/${key}"${key === section ? ' aria-current="page"' : ''}>${icon(glyph)}<span>${title}</span></a>`).join('')}</nav></div>
    <div class="me-content">${content}</div></div>${demoRow(at)}`;
  if (entrance) reveal(app.querySelector('.me-content'));
}

const say = (text) => { const box = app.querySelector('.me-feedback'); if (box) announce(box, text); };
const redraw = () => {
  draw(false);
  app.querySelectorAll('.me-content .me-panel').forEach((el, i) => play(el, appear, 280, Math.min(i, 8) * 55));
};

// The queue without the case that has just been decided: its row leaves as in the lists of friends.
function backToQueue(id, text) {
  const before = queue().map((c) => c.id);
  history.replaceState(null, '', '#/me/moderation');
  state.demo = '';
  draw(false);
  state.closed.add(id);
  const target = app.querySelector('[data-queue]');
  moveRows(target.closest('.notices-panel'), target, before, queue().map((c) => c.id), () => { target.innerHTML = queueHtml(queue()); });
  const number = app.querySelector('#mod-cases .count');
  if (number) number.textContent = queue().length || '';
  if (number && !queue().length) number.remove();
  drawTop('moderation');
  say(text);
  app.querySelector('#mod-cases').focus({ preventScroll: true });
}

function ask(form, question, done) {
  const acts = form.querySelector('[data-acts]');
  acts.setAttribute('role', 'group');
  acts.innerHTML = `<p>${question}</p><button class="btn danger" type="button" data-yes>Підтвердити</button><button class="btn" type="button" data-no>Назад</button>`;
  play(acts, appear, 200);
  acts.querySelector('[data-yes]').focus();
  acts.querySelector('[data-yes]').onclick = done;
  acts.querySelector('[data-no]').onclick = () => {
    acts.innerHTML = decideActs(state.role === 'admin');
    play(acts, appear, 200);
    acts.querySelector('button').focus();
  };
}

app.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const data = button.dataset;
  const form = button.closest('[data-decide]');
  const id = parts()[3] || CASES[0].id;
  if (data.demo !== undefined || data.friendsRetry) { state.demo = data.demo ?? ''; state.seen = false; state.person = ''; redraw(); }
  else if (data.role) { state.role = data.role; redraw(); }
  else if (data.report !== undefined) { button.closest('.me-menu').open = false; button.closest('.me-menu').querySelector('summary').focus(); reportDialog(data.report); }
  else if ('reportBoard' in data) reportDialog(null, true);
  else if (data.tab) { history.replaceState(null, '', '#/me/moderation/' + data.tab); draw(false); app.querySelectorAll('#mod-panel .me-panel').forEach((el, i) => play(el, appear, 280, i * 55)); app.querySelector('#mod-' + data.tab).focus({ preventScroll: true }); }
  else if ('false' in data) button.setAttribute('aria-pressed', button.getAttribute('aria-pressed') !== 'true');
  else if ('dismiss' in data) ask(form, app.querySelector('[data-false][aria-pressed=true]') ? 'Відхилити й позначити неправдиві скарги?' : 'Порушення немає? Людина нічого не дізнається.', () => backToQueue(id, 'Скарги відхилено'));
  else if ('pass' in data) {
    const days = form.querySelector('input[name=suspension]:checked').value;
    ask(form, days ? 'Передати адміністратору й заблокувати, доки він вирішить?' : 'Передати справу адміністратору?', () => backToQueue(id, 'Справу передано адміністратору'));
  } else if (data.appeal) { state.answered.add(Number(data.appeal)); redraw(); say(button.classList.contains('gold') ? 'Покарання скасовано' : 'Рішення лишається'); app.querySelector('#mod-appeals')?.focus({ preventScroll: true }); }
  else if (data.say) say(data.say);
  else if ('understood' in data) { state.seen = true; redraw(); say('Позначено як прочитане'); }
  else if ('appealOpen' in data || 'appealBack' in data) {
    state.appealing = 'appealOpen' in data;
    draw(false);
    const box = app.querySelector('[data-from-staff]');
    play(box.lastElementChild, appear, 200);
    box.querySelector(state.appealing ? 'textarea' : '[data-appeal-open]').focus();
  }
});
app.addEventListener('keydown', (event) => {
  sectionKeys(event);
  const tab = event.target.dataset?.tab;
  const list = tabsOf().map(([key]) => key);
  const next = tab && nextTab(event.key, list.indexOf(tab), list.length);
  if (next == null || !tab) return;
  event.preventDefault();
  app.querySelector('#mod-' + list[next]).click();
});
app.addEventListener('submit', (event) => {
  const form = event.target;
  if (form.method === 'dialog' || form.matches('[data-send]')) return;
  event.preventDefault();
  if (form.matches('[data-decide]')) {
    const text = chosenText(form);
    const box = app.querySelector('.me-feedback');
    if (!text) return announce(box, 'Виберіть покарання або відхиліть скарги');
    announce(box);
    ask(form, `Застосувати: ${text}?`, () => backToQueue(parts()[3] || CASES[0].id, 'Рішення застосовано'));
  } else if (form.matches('[data-find]')) { state.person = form.querySelector('input').value; redraw(); }
  else if (form.matches('[data-appeal-form]')) { state.seen = true; redraw(); say('Оскарження надіслано'); }
  else if (form.matches('[data-suspended]')) { state.demo = 'sent'; draw(false); }
  else if (form.dataset.say) say(form.dataset.say);
});
addEventListener('hashchange', () => { Object.assign(state, { demo: '', person: '', seen: false, appealing: false }); draw(true); scrollTo(0, 0); });
draw(true);
