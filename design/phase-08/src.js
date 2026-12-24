// Clickable prototype of Phase 08: synthetic data, no requests. index.html loads the built prototype.js,
// because browsers refuse ES modules from file://. How to build is in README.md.
import { appear, emptyHtml, esc, icon as siteIcon, play, pop } from '../../docs/js/ui.js';
import { actionButton, askInPlace, closeMenu, failure, loading, menuHtml, renderRows, statuses } from '../../docs/js/friends.js';

// The only new glyph; 08.2 adds it to ui.js.
const BELL = '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>';
const icon = (name) => (name === 'bell' ? siteIcon('info').replace(/>.*<\/svg>/, `>${BELL}</svg>`) : siteIcon(name));
const empty = (name, ...rest) => emptyHtml(name === 'bell' ? 'info' : name, ...rest).replace(siteIcon('info'), icon(name));

const SECTIONS = [
  ['overview', 'Огляд', 'home'], ['stats', 'Статистика', 'chart'], ['battles', 'Історія боїв', 'list'], ['friends', 'Друзі', 'users'],
  ['ratings', 'Рейтинги', 'trophy'], ['games', 'WG-акаунти', 'tank'], ['settings', 'Налаштування', 'gear'], ['security', 'Безпека', 'shield'],
];
const LINK = 'https://play.example.com/#/invite/Zx4mP0aQ7sLr2VbN8cTdYw';

// ------------------------------------------------------------------ synthetic data

const person = (id, name, relation) => ({ public_id: id, name, relation });
const news = () => [
  { kind: 'invite_joined', person: person('1', 'Марта Гай', 'incoming'), at: '24 грудня 2026 р.', fresh: true },
  { kind: 'friend_accepted', person: person('2', 'Північний Вітер', 'friend'), at: '23 грудня 2026 р.', fresh: true },
  { kind: 'friend_request', person: person('3', 'Олександра-Вікторія Старокостян', 'incoming'), at: '22 грудня 2026 р.', fresh: true },
  { kind: 'friend_request', person: person('4', 'Остап Криця', 'incoming'), at: '20 грудня 2026 р.' },
  { kind: 'friend_accepted', person: person('5', 'Софія Варта', 'friend'), at: '14 листопада 2026 р.' },
];
const TEXT = {
  invite_joined: 'Тут за вашим запрошенням, хоче додати вас у друзі', friend_request: 'Хоче додати вас у друзі',
  friend_accepted: 'Ваш запит у друзі прийнято',
};
const KINDS = [
  ['requests', 'Запити в друзі', 'Хтось хоче додати вас у друзі'], ['accepted', 'Прийняті запити', 'Ваш запит у друзі прийнято'],
  ['joined', 'Запрошені гравці', 'Хтось прийшов за вашим запрошенням і надіслав запит'],
];
const state = { demo: '', list: news(), levels: { requests: 'site', accepted: 'site', joined: 'site' }, link: true, note: '' };
const app = document.getElementById('app');
const parts = () => location.hash.replace(/^#\/?/, '').split('/');
const unread = () => state.list.filter((n) => n.fresh);
// Every request is in one badge only: new ones in the bell, the ones already seen beside «Друзі».
const waiting = () => state.list.filter((n) => n.person.relation === 'incoming' && !n.fresh).length;

// ------------------------------------------------------------------ parts of the site

// The markup of avatar() in profile.js, which sections get as renderAvatar.
function avatar({ name }, size = '') {
  let hue = 0;
  for (const ch of name || '?') hue = (hue * 31 + ch.codePointAt(0)) % 360;
  const words = (name || '?').split(/[\s_.-]+/u).filter(Boolean);
  const initials = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2);
  return `<span class="ava ${size}" style="--h:${hue}" aria-hidden="true">${esc(initials.toUpperCase())}</span>`;
}
const note = (name, html) => `<p class="me-note">${icon(name)}<span>${html}</span></p>`;
const page = (title, inner) => `<div class="page-head rise"><div><h1>${esc(title)}</h1></div></div><div class="auth rise">${inner}</div>`;
const options = (values, selected) => values.map(([value, label]) => `<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`).join('');

// ------------------------------------------------------------------ notifications

function row({ kind, person: who, at, fresh }, index) {
  const name = who.name || 'Профіль без імені';
  const text = `<b>${esc(name)}</b><p class="muted small">${TEXT[kind]} · ${at.replaceAll(' ', '\u00a0')}</p>`;
  const body = who.relation === 'friend' ? `<a class="me-who" href="#/me/friends/${who.public_id}">${text}</a>` : `<div class="me-who">${text}</div>`;
  const acts = who.relation === 'incoming' ? `${actionButton('accept', name)}${actionButton('decline', name)}${menuHtml(['block'], name)}` : '';
  return `<li data-row="${index}" tabindex="-1">${avatar(who)}${body}${fresh ? '<span class="tag gold">Нове</span>' : ''}${acts ? `<div class="me-acts">${acts}</div>` : ''}</li>`;
}

function notifications() {
  const body = {
    loading: () => loading('Завантажуємо сповіщення…'), error: () => failure('Не вдалося завантажити сповіщення', 'list'),
  }[state.demo]?.() ?? (state.list.length ? `<ul class="rows">${state.list.map(row).join('')}</ul>`
    : empty('bell', 'Сповіщень немає', 'Тут з’являються запити в друзі, відповіді на ваші запити й гравці, які прийшли за вашим запрошенням'));
  return `<div class="me-panel"><div class="me-sec"><h2 tabindex="-1">Сповіщення</h2><a class="btn" href="#/me/settings">${icon('gear')}Налаштувати</a></div>${body}
    ${note('clock', 'Сповіщення зберігаються 90 днів. Неактуальні зникають самі')}</div>`;
}

// ------------------------------------------------------------------ settings

function noticeSettings() {
  const mail = state.demo === 'mail';
  const levels = [['off', 'Ні'], ['site', 'На сайті'], ...(mail ? [['mail', 'І листом']] : [])];
  const hint = mail ? 'Лист приходить на пошту, якою ви входите. У ньому лише посилання на сайт, без імен. Відписатися можна з самого листа.'
    : state.demo === 'nomail' ? 'Для листів потрібна пошта в профілі. Її додають у розділі <a href="#/me/security">«Безпека»</a>. Сповіщення на сайті працюють і без неї.'
      : 'Листів поки не надсилаємо. Сповіщення є лише на сайті.';
  return `<form class="me-panel" data-notices><div class="me-sec"><h2>Сповіщення</h2></div>
    <div class="me-priv">${KINDS.map(([key, title, small]) => `<div class="me-priv-row"><div><b>${title}</b><small>${small}</small></div>
      <div class="me-seg" role="radiogroup" aria-label="${title}">${levels.map(([value, label]) => `<label><input type="radio" name="${key}" value="${value}"${value === state.levels[key] ? ' checked' : ''}>${label}</label>`).join('')}</div></div>`).join('')}</div>
    ${note('mail', hint)}
    <div class="me-form-foot"><button class="btn gold" type="submit">Зберегти сповіщення</button><span class="me-status-line" role="status"></span></div></form>`;
}

const PRIVACY = [['Профіль', 'Опис. Ім’я й аватар друзі бачать завжди'], ['Ігрові акаунти', 'Ніки й регіони'], ['Статистика', 'Рейтинг друзів, показники, порівняння'],
  ['Історія боїв', 'Кожен бій: точний час, танк, результат і всі показники'], ['Друзі', 'Список друзів і ваше місце в списках друзів']];
const settings = () => `<div class="me-two">
  <div class="me-stack"><form class="me-panel" data-still><div class="me-sec"><h2>Профіль</h2></div><div class="me-form">
    <label class="me-lab">Ім’я в профілі<span class="small">до 32 символів, без &lt; &gt;</span><input value="Тарас Коваль" autocomplete="off"><em class="me-count">12/32</em></label>
    <label class="me-lab">Короткий опис<span class="small">до 280 символів, переноси дозволені, без &lt; &gt;</span><textarea rows="3">Граю вечорами на середніх танках</textarea><em class="me-count">32/280</em></label>
    <div class="me-form-foot"><button class="btn gold" type="submit">Зберегти профіль</button></div></div></form>${noticeSettings()}</div>
  <form class="me-panel" data-still><div class="me-sec"><h2>Приватність</h2></div><div class="me-priv">${PRIVACY.map(([title, small], i) => `<div class="me-priv-row"><div><b>${title}</b><small>${small}</small></div>
    <div class="me-seg" role="radiogroup" aria-label="${title}"><label><input type="radio" name="p${i}"${i === 2 ? '' : ' checked'}>Лише я</label><label><input type="radio" name="p${i}"${i === 2 ? ' checked' : ''}>Друзі</label></div></div>`).join('')}</div>
    <div class="me-form-foot"><button class="btn gold" type="submit">Зберегти приватність</button></div></form></div>`;

// ------------------------------------------------------------------ the invitation block in «Друзі» · «Знайти»

const linkActs = (ask = '') => (ask ? `<p>${ask === 'off' ? 'Старе посилання перестане діяти назавжди.' : 'Старе посилання одразу перестане діяти.'}</p>
    <button class="btn danger" type="button" data-link="${ask}">Підтвердити</button><button class="btn" type="button" data-link="back">Назад</button>`
  : `<button class="btn" type="button" data-link="ask-new">${icon('refresh')}Нове посилання</button><button class="btn danger-t" type="button" data-link="ask-off">Вимкнути</button>`);
function inviteBlock() {
  const mail = state.demo === 'mail';
  const intro = '<p class="muted small">Хто відкриє посилання й увійде, побачить ваше ім’я й аватар і зможе надіслати вам запит у друзі. До входу видно лише, що запрошує гравець TankPulse</p>';
  if (!state.link) {
    return `<section class="me-panel" data-invite aria-labelledby="invite-title"><div class="me-sec"><h2 id="invite-title">Запросити в TankPulse</h2></div>${intro}
      <div class="me-acts"><button class="btn gold" type="button" data-link="on">${icon('link')}Створити посилання</button></div></section>`;
  }
  return `<section class="me-panel" data-invite aria-labelledby="invite-title"><div class="me-sec"><h2 id="invite-title">Запросити в TankPulse</h2><span class="tag">Прийшли за запрошенням: 3</span></div>
    ${state.demo === 'hidden' ? note('alert', 'Посилання зараз не діє: у «Соціальній приватності» вибрано «Ніхто»') : ''}
    <div class="me-form"><label class="me-lab" for="invite-link">Ваше посилання</label>
      <div class="me-join"><input id="invite-link" type="text" readonly value="${LINK}"><button class="btn" type="button" data-copy>${icon('copy')}Копіювати</button></div></div>
    ${intro}<div class="me-acts" data-link-acts>${linkActs()}</div>
    ${mail ? `<form class="me-form" data-invite-mail><label class="me-lab" for="invite-mail">Запросити листом</label>
      <div class="me-join"><input id="invite-mail" type="text" inputmode="email" placeholder="name@example.com" autocomplete="off" required><button class="btn">Надіслати</button></div>
      <p class="muted small">У листі буде ваше посилання, без вашого імені. До 5 листів на добу. Адресу не зберігаємо</p></form>`
    : '<p class="muted small">Листів-запрошень поки не надсилаємо. Передайте посилання самі</p>'}</section>`;
}
const friends = () => `<div class="me-panel"><div class="me-sec"><h2 tabindex="-1">Друзі</h2></div>
    <div class="me-seg me-tabs" role="tablist" aria-label="Розділи друзів">${[['Друзі', 12], ['Запити', 3], ['Знайти'], ['Заблоковані']].map(([title, count]) => `<button type="button" role="tab"${title === 'Запити' ? ' id="friends-tab-requests"' : ''} data-still class="${title === 'Знайти' ? 'on' : ''}" aria-selected="${title === 'Знайти'}">${title}${count ? ` <span class="count">${count}</span>` : ''}</button>`).join('')}</div></div>
  <div class="me-two friends-find"><div class="me-stack"><section class="me-panel"><div class="me-sec"><h2>Знайти профіль</h2></div>
      <form class="me-form" data-still><label class="me-lab" for="n">Повне ім’я профілю</label><div class="me-join"><input id="n" type="text"><button class="btn">Шукати за іменем</button></div><p class="muted small">Пошук за точним іменем серед тих, хто його увімкнув</p></form>
      <form class="me-form" data-still><label class="me-lab" for="c">Код друга</label><div class="me-join"><input id="c" type="text" placeholder="XXXX-XXXX-XXXX"><button class="btn">Шукати за кодом</button></div></form></section>${inviteBlock()}</div>
    <section class="me-stack"><div class="me-panel"><div class="me-sec"><h2>Ваш код друга</h2></div><code data-friends-own-code>A1B2-C3D4-E5F6</code>
        <div class="me-acts"><button class="btn" type="button">${icon('copy')}Копіювати</button><button class="btn" type="button">${icon('refresh')}Новий код</button></div>
        ${note('eye', 'Коли вас можна знайти, інші бачать ваше ім’я й аватар навіть у приватному профілі')}</div>
      <form class="me-panel" data-still><div class="me-sec"><h2>Соціальна приватність</h2></div><div class="me-form"><label class="me-lab" for="d">Хто може знайти мене</label><select id="d">${options([['hidden', 'Ніхто'], ['code', 'Лише за кодом'], ['search', 'За кодом та іменем']], state.demo === 'hidden' ? 'hidden' : 'code')}</select></div>
        <div class="me-form"><label class="me-lab" for="r">Хто може надсилати запити</label><select id="r"><option>Усі</option></select></div><div class="me-form-foot"><button class="btn gold">Зберегти</button></div></form></section></div>`;

// ------------------------------------------------------------------ the page of an invitation

const providers = '<div class="auth-providers"><button type="button" class="btn" data-demo="new">Google</button><button type="button" class="btn" data-demo="new">Wargaming (EU)</button></div>';
const guest = () => page('Запрошення до TankPulse', `<section><p>Гравець TankPulse запрошує вас.</p>
    <p class="muted">TankPulse записує бої World of Tanks (EU), рахує WN8 і показує рейтинг друзів. Хто запрошує, побачите після входу.</p>
    ${providers}<p class="muted">Уже маєте профіль? Увійдіть так само, як завжди. Запрошення відкриється після входу.</p></section>`);
const STEPS = `<section class="me-panel"><div class="me-sec"><h2>Що буде далі</h2></div>
  <p class="muted small">Запит у друзі ще мають прийняти. До того ви не бачите статистики одне одного.</p>
  <p class="muted small">«Запит за запрошенням» додатково повідомить, що ви тут за цим запрошенням. Це можна зробити один раз.</p>
  ${note('lock', 'Без вашого натискання людина не дізнається, що ви відкривали посилання')}</section>`;
function invite() {
  if (state.demo === 'dead') return `<section class="me-panel">${empty('link', 'Запрошення не діє', 'Можливо, посилання замінили або вимкнули. Попросіть нове', '<a class="btn" href="#/me/friends">До друзів</a>')}</section>`;
  const relation = { sent: 'outgoing', friend: 'friend', self: 'self' }[state.demo] ?? 'none';
  const who = person('7', 'Лев Броня', relation);
  const acts = {
    new: `<button class="btn gold" type="button" data-send="joined">Запит за запрошенням</button><button class="btn" type="button" data-send="plain">Лише запит у друзі</button>`,
    game: '<button class="btn gold" type="button" data-send="plain">Надіслати запит у друзі</button>', old: '<button class="btn gold" type="button" data-send="plain">Надіслати запит у друзі</button>',
    noname: '<a class="btn gold" href="#/me/settings">Задати ім’я профілю</a>',
  }[state.demo] ?? '';
  const more = {
    game: note('tank', 'Щоб повідомити, що ви тут за запрошенням, спершу <a href="#/me/games">прив’яжіть WG-акаунт</a>. Це можна зробити протягом 14 днів після реєстрації'),
    noname: note('user', 'Без імені запит надіслати не можна. Запрошення зачекає в цій вкладці'), self: note('link', 'Це ваше посилання. Так його бачать інші після входу'),
  }[state.demo] ?? '';
  return `<div class="me-two"><section class="me-panel"><div class="me-sec"><h2 tabindex="-1">Вас запрошує</h2></div>
    ${renderRows([{ person: { ...who, relation: relation === 'none' ? 'self' : relation } }], 'search', { display_name: 'Тарас' }, avatar).replace(relation === 'none' ? '<p class="muted small">Ваш профіль</p>' : '\0', relation === 'none' ? '<p class="muted small">Гравець TankPulse</p>' : '')}
    ${acts ? `<div class="me-acts">${acts}</div>` : ''}${more}</section>${STEPS}</div>`;
}

function unsubscribe(kind) {
  const invites = kind === 'invite';
  if (state.demo === 'bad') return page('Листи TankPulse', '<p class="note">Посилання недійсне або скопійоване не повністю. Відкрийте його з листа ще раз або вимкніть листи в <a href="#/me/settings">налаштуваннях</a>.</p>');
  if (state.demo === 'done') return page('Листи TankPulse', `<p class="note" role="status">${invites ? 'Готово. Запрошень на цю адресу більше не буде.' : 'Готово. Листів зі сповіщеннями більше не буде. Сповіщення на сайті лишилися.'}</p>`);
  return page('Листи TankPulse', `<form data-off><p>${invites ? 'Більше не надсилати запрошень на цю адресу?' : 'Вимкнути листи зі сповіщеннями?'}</p>
    <button type="submit">${invites ? 'Не надсилати' : 'Вимкнути листи'}</button><p class="muted">Входити не потрібно.</p></form>`);
}

// ------------------------------------------------------------------ frame

const DEMOS = {
  notifications: [['', 'Є нові'], ['seen', 'Усе переглянуто'], ['empty', 'Порожньо'], ['loading', 'Завантаження'], ['error', 'Помилка']],
  settings: [['', 'Листи вимкнено'], ['mail', 'Листи працюють'], ['nomail', 'Профіль без пошти']],
  friends: [['', 'Листи вимкнено'], ['mail', 'Листи працюють'], ['off', 'Посилання вимкнено'], ['hidden', 'Профіль прихований']],
  invite: [['', 'До входу'], ['new', 'Новий гравець'], ['game', 'Новий без WG'], ['noname', 'Без імені'], ['old', 'Давній профіль'], ['sent', 'Запит надіслано'], ['friend', 'Уже друзі'], ['self', 'Власне посилання'], ['dead', 'Не діє']],
  unsubscribe: [['', 'Питання'], ['done', 'Вимкнено'], ['bad', 'Недійсне']],
};
const where = () => { const [a, b] = parts(); return a === 'me' ? b : a || 'notifications'; };

function header(signedIn) {
  document.querySelector('.top-me')?.remove();
  const count = unread().length;
  const wait = waiting();
  document.querySelector('.top-in').insertAdjacentHTML('beforeend', `<span class="top-me">${signedIn ? `<a class="auth-link top-bell" href="#/me/notifications" aria-label="Сповіщення${count ? `, нових: ${count}` : ''}"${where() === 'notifications' ? ' aria-current="page"' : ''}>${icon('bell')}${count ? `<b>${count}</b>` : ''}</a>` : ''}
    <a class="auth-link" href="${signedIn ? '#/me/friends' : '#/invite/demo'}">${signedIn ? `Акаунт${wait ? '<span class="auth-incoming-dot" role="img" aria-label="Є запити, що чекають відповіді"></span>' : ''}` : 'Увійти'}</a></span>`);
}

function draw(entrance) {
  const section = where();
  const signedIn = section === 'unsubscribe' ? false : section !== 'invite' || state.demo !== '';
  header(signedIn);
  const wait = waiting();
  const demo = `<details class="rt-demo" open><summary>Прототип · стан екрана</summary><div>${(DEMOS[section] || []).map(([key, text]) => `<button class="btn" type="button" data-demo="${key}" aria-pressed="${state.demo === key}">${text}</button>`).join('')}</div>
    <div>${[['#/me/notifications', 'Сповіщення'], ['#/me/settings', 'Налаштування'], ['#/me/friends', 'Запросити'], ['#/invite/demo', 'Сторінка запрошення'], ['#/unsubscribe/demo', 'Відписка'], ['#/unsubscribe/invite', 'Відмова від запрошень']].map(([href, text]) => `<a class="btn" href="${href}">${text}</a>`).join('')}</div></details>`;
  if (section === 'unsubscribe' || (section === 'invite' && !signedIn)) {
    app.innerHTML = (section === 'invite' ? guest() : unsubscribe(parts()[1])) + demo;
    return;
  }
  const content = { notifications, settings, friends }[section] ?? (() => `<div class="me-panel">${empty('info', 'Цієї вкладки в прототипі немає', 'Вона лишається такою, як на сайті')}</div>`);
  const rise = entrance === 'all' ? ' rise' : '';
  app.innerHTML = `<div class="me-view">${section === 'invite' ? `<div class="page-head${rise}"><div><h1>Запрошення</h1></div></div><div class="me-content"><section class="me-stack me-touch">${invite()}<p class="me-feedback" role="status">${esc(state.note)}</p></section></div>`
    : `<header class="me-strip me-identity${rise}">${avatar({ name: 'Тарас Коваль' })}<div class="me-id"><h1>Тарас Коваль</h1><p>Граю вечорами на середніх танках</p>
      <div class="me-meta"><span>${icon('calendar')}З нами з 20 вересня 2026 р.</span></div></div></header>
    <div class="me-navigation${rise}" style="--i:1"><nav aria-label="Розділи профілю">${SECTIONS.map(([key, title, glyph]) =>
    `<a href="#/me/${key}"${key === section ? ' aria-current="page"' : ''}>${icon(glyph)}<span>${title}</span>${key === 'friends' && wait ? `<span class="me-incoming-count" role="img" aria-label="Чекають відповіді: ${wait}">${wait}</span>` : ''}</a>`).join('')}</nav></div>
    <div class="me-content"><section class="me-stack me-touch">${content()}<p class="me-feedback" role="status">${esc(state.note)}</p></section></div>`}</div>${demo}`;
  state.note = '';
  // The entrance of reveal() in profile.js when a section opens, otherwise one short move of what changed.
  if (entrance === 'all' || entrance === 'section') {
    app.querySelectorAll('.me-stack > .me-panel, .me-two > .me-panel, .me-two > form').forEach((el, i) => { el.classList.add('rise'); el.style.setProperty('--i', Math.min(i, 8)); });
  } else if (entrance) play(app.querySelector(entrance), appear);
}
const say = (text) => { const box = app.querySelector('.me-feedback'); box.textContent = ''; void box.offsetWidth; box.textContent = text; };

let seen;
// The page tells the server what it has shown; here the badges change after a moment. «Нове» stays until the next visit.
function markSeen() {
  clearTimeout(seen);
  if (where() !== 'notifications' || state.demo || !unread().length) return;
  seen = setTimeout(() => {
    state.list.forEach((n) => { n.fresh = false; });
    header(true);
    const nav = app.querySelector('.me-navigation [href="#/me/friends"]');
    nav.querySelector('.me-incoming-count')?.remove();
    nav.insertAdjacentHTML('beforeend', `<span class="me-incoming-count" role="img" aria-label="Чекають відповіді: ${waiting()}">${waiting()}</span>`);
    play(nav.lastElementChild, pop, 350);
  }, 1600);
}

app.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const { demo, friendsAction: action, friendsConfirm: sure, link, send, friendsRetry } = button.dataset;
  if (demo !== undefined || friendsRetry) {
    state.demo = friendsRetry ? '' : demo;
    if (where() === 'notifications') state.list = state.demo === 'empty' ? [] : news().map((n) => ({ ...n, fresh: n.fresh && state.demo !== 'seen' }));
    if (where() === 'friends') state.link = state.demo !== 'off';
    if (state.demo !== 'mail') for (const key of Object.keys(state.levels)) if (state.levels[key] === 'mail') state.levels[key] = 'site';
    draw('.me-stack > .me-panel, .me-two');
    markSeen();
    return;
  }
  const li = button.closest('[data-row]');
  if (li && 'friendsBack' in button.dataset) { li.outerHTML = row(state.list[li.dataset.row], li.dataset.row); return; }
  if (li && (action || sure)) {
    const { person: who } = state.list[li.dataset.row];
    if (action === 'block') { askInPlace(li.querySelector('.me-acts'), 'block', who.name); return; }
    state.list.splice(li.dataset.row, 1);
    state.note = statuses[action || sure];
    draw();
    app.querySelector('h2').focus();
    return;
  }
  if (link?.startsWith('ask-') || link === 'back') {
    const box = app.querySelector('[data-link-acts]');
    box.innerHTML = linkActs(link === 'back' ? '' : link.slice(4));
    play(box, appear, 200);
    box.querySelector('button').focus();
  } else if (link) {
    state.link = link !== 'off';
    state.note = { on: 'Посилання створено', off: 'Посилання вимкнено', new: 'Посилання замінено' }[link];
    draw('[data-invite]');
  }
  if ('copy' in button.dataset) { say('Посилання скопійовано'); button.classList.add('friends-copied'); play(button.querySelector('.ico'), pop, 350); }
  if (send) { state.demo = 'sent'; state.note = 'Запит надіслано'; draw('.me-two'); }
});
app.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  if (form.matches('[data-notices]')) {
    state.levels = Object.fromEntries(new FormData(form));
    form.querySelector('[role=status]').textContent = 'Зміни збережено.';
  }
  if (form.matches('[data-invite-mail]')) {
    form.reset();
    say('Прийнято. Якщо на цю адресу можна надіслати запрошення, лист прийде');
  }
  if (form.matches('[data-off]')) { state.demo = 'done'; draw(); }
});
app.addEventListener('keydown', closeMenu);
addEventListener('hashchange', () => { Object.assign(state, { demo: '', link: true, note: '' }); if (!state.list.length) state.list = news(); draw('section'); markSeen(); scrollTo(0, 0); });
draw('all');
markSeen();
