// Clickable prototype of Phase 07: synthetic data, no requests. index.html loads the built prototype.js,
// because browsers refuse ES modules from file://. How to build is in README.md.
import {
  accentFor, appear, bandInfo, countUp, esc, fmt0, fmt2, fmtPct, icon, num, play, tankHtml, wn8Html, wn8Ring,
} from '../../docs/js/ui.js';

const SECTIONS = [
  ['overview', 'Огляд', 'home'], ['stats', 'Статистика', 'chart'], ['battles', 'Історія боїв', 'list'], ['friends', 'Друзі', 'users'],
  ['ratings', 'Рейтинги', 'trophy'], ['games', 'WG-акаунти', 'tank'], ['settings', 'Налаштування', 'gear'], ['security', 'Безпека', 'shield'],
];
const WINDOWS = [['d7', '7 днів'], ['d30', '30 днів'], ['b100', '100 боїв']];
const MINIMUM = { friends: { d7: 20, d30: 50, b100: 50 }, global: { d7: 50, d30: 100, b100: 100 } };
const COLUMNS = [['wn8', 'WN8'], ['winrate', 'Вінрейт'], ['damage', 'Шкода'], ['battles', 'Бої']];

// ------------------------------------------------------------------ synthetic data

let seed = 7;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const between = (a, b) => a + (b - a) * random();
function windowsOf(level, active) {
  const one = (battles, shift) => ({
    battles, wn8: Math.max(120, level * between(0.93, 1.07) + shift), winrate: Math.min(68, 43 + level / 200 + between(-1.5, 1.5)), damage: 500 + level * 0.62 + between(-90, 90),
    frags: 0.45 + level / 3000, spotted: 0.8 + between(0, 0.9), survived: 20 + level / 130, xp: 380 + level * 0.19,
  });
  const month = Math.round(active * between(0.85, 1.1));
  return { d7: one(Math.round(month / 4.2), 40), d30: one(month, 0), b100: one(Math.min(100, Math.round(month * 1.7)), 15) };
}
const person = (id, name, level, active, since, list = null) => ({ id, name, since, windows: level ? windowsOf(level, active) : null, list });
const MY_NAME = 'Тарас Коваль';
const MY_NICKS = ['Demo_Tank_00'];
const me = { id: 'me', name: MY_NAME, you: true, windows: windowsOf(1610, 240) };
const friends = [
  { ...person('1', 'Софія Варта', 2380, 310, '14 листопада 2026 р.', ['Лев Броня', 'Марта Гай', 'Остап Криця', 'Північний Вітер', 'Ніна Лісова']), bio: 'Легкі танки й розвідка', games: ['Demo_Tank_01', 'Demo_Tank_02'] },
  person('2', 'Північний Вітер', 1985, 180, '2 листопада 2026 р.', []),
  person('3', 'Олександра-Вікторія Старокостян', 1760, 420, '28 жовтня 2026 р.', ['Лев Броня']),
  person('4', 'Данило', 1610, 95, '20 жовтня 2026 р.', []),
  person('5', 'Ірина Поле', 1420, 160, '12 жовтня 2026 р.', []),
  person('6', 'Роман Сталь', 1180, 520, '3 жовтня 2026 р.', []),
  person('7', 'Тихий Кут', 905, 130, '18 вересня 2026 р.', []),
  person('8', 'Богдан Ліс', 1890, 14, '5 грудня 2026 р.', []),
  person('9', 'Юрій Дощ', 0, 0, '9 грудня 2026 р.'),
];
// What the viewer already has with the people of a friend's list, the relation of the Phase 06 card.
const relations = { 'Марта Гай': 'outgoing', 'Остап Криця': 'incoming' };
const relationOf = (name) => (friends.some((f) => f.name === name) ? 'friend' : relations[name] || 'none');
const REFUSES = 'Ніна Лісова'; // answers request_unavailable, whatever the reason is
const first = ['Сірий', 'Тихий', 'Лісовий', 'Сталевий', 'Нічний', 'Швидкий', 'Гірський', 'Вільний', 'Старий', 'Ясний'];
const second = ['Вовк', 'Яструб', 'Дуб', 'Грім', 'Степ', 'Камінь', 'Вітер', 'Ведмідь', 'Ключ', 'Майстер'];
const players = Array.from({ length: 260 }, (_, i) => ({ id: 'g' + i, name: `${first[i % 10]} ${second[Math.floor(i / 10) % 10]}${i > 99 ? ' ' + (i + 1) : ''}`, windows: windowsOf(3100 - i * 8.2, 160 + (i * 37) % 300) }));

// The battles of friend 1, newest first. The other friends have not opened their history.
const TANKS = { 1: { n: 'T-34', t: 5, c: 'mediumTank' }, 2: { n: 'Tiger I', t: 7, c: 'heavyTank' }, 3: { n: 'ELC AMX', t: 5, c: 'lightTank' }, 4: { n: 'Hellcat', t: 6, c: 'AT-SPG' } };
const NOW = Date.UTC(2026, 11, 23, 18, 42) / 1000;
const DAY = 86400;
const battles = Array.from({ length: 64 }, (_, i) => {
  const several = i === 6 ? 3 : 1, win = i % 9 !== 4 && random() < 0.55, level = between(500, 3400);
  return { tank_id: 1 + Math.floor(random() * 4), ts: NOW - Math.floor(i / 5) * DAY - (i % 5) * 760 - Math.floor(random() * 300), battles: several, wins: several > 1 ? 2 : Number(win), losses: several > 1 ? 1 : Number(!win && i % 9 !== 4),
    damage: several * level * 0.75, frags: Math.floor(several * random() * 4), spotted: Math.floor(random() * 5), xp: several * (300 + level * 0.25), wn8: level };
});

// ------------------------------------------------------------------ state and routes

const state = { window: 'd30', sort: 'wn8', ascending: false, shared: true, list: false, bio: false, nicks: false, battles: false, joined: false, confirm: '', demo: 'data', note: '' };
const noFilters = { tank: '', days: '', result: 'all' };
const filters = { ...noFilters, sort: 'recent', shown: 20 };
const app = document.getElementById('app');
const parts = () => location.hash.replace(/^#\/?/, '').split('/');
const sameNick = () => MY_NICKS.some((nick) => nick.toLowerCase() === me.name.toLowerCase());
const windowName = () => WINDOWS.find(([key]) => key === state.window)[1];

// ------------------------------------------------------------------ shared blocks, markup of the site

const seg = (name, label, items, active) => `<div class="me-seg" role="group" aria-label="${esc(label)}">${items.map(([value, text]) =>
  `<button type="button" data-${name}="${esc(value)}" class="${value === active ? 'on' : ''}" aria-pressed="${value === active}">${esc(text)}</button>`).join('')}</div>`;
const tabs = (label, items, active) => `<div class="me-seg me-tabs" role="tablist" aria-label="${esc(label)}">${items.map(([href, text, count]) =>
  `<button type="button" role="tab" data-go="${esc(href)}" class="${href === active ? 'on' : ''}" aria-selected="${href === active}" tabindex="${href === active ? 0 : -1}">${esc(text)}${count ? ` <span class="count">${esc(count)}</span>` : ''}</button>`).join('')}</div>`;
const empty = (name, title, text, action = '') => `<div class="me-empty">${icon(name)}<b>${esc(title)}</b><p>${esc(text)}</p>${action}</div>`;
const loading = (text) => `<div class="me-loading" role="status"><span class="sr-only">${esc(text)}</span>${'<div class="sk" aria-hidden="true"></div>'.repeat(3)}</div>`;
const failure = (title) => `<div class="me-error">${icon('alert')}<div><p role="alert">${esc(title)}</p><button class="btn sm" type="button" data-demo="data">${icon('refresh')}Спробувати ще раз</button></div></div>`;
// The markup of avatar() in profile.js, which is not exported: 07.4 gets it as renderAvatar, like friends.js.
function avatar(name, size = '') {
  let hue = 0;
  for (const ch of name) hue = (hue * 31 + ch.codePointAt(0)) % 360;
  const words = name.split(/[\s_.-]+/u).filter(Boolean);
  const initials = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || '?').slice(0, 2);
  return `<span class="ava ${size}" style="--h:${hue}" aria-hidden="true">${esc(initials.toUpperCase())}</span>`;
}
const note = (name, text) => `<p class="me-note">${icon(name)}<span>${esc(text)}</span></p>`;

// ------------------------------------------------------------------ rankings

function ranked(people, kind) {
  const minimum = MINIMUM[kind][state.window];
  const value = (p) => p.windows[state.window][state.sort];
  const all = people.filter((p) => p.windows);
  const enough = all.filter((p) => p.windows[state.window].battles >= minimum).sort((a, b) => value(b) - value(a));
  enough.forEach((p, i) => { p.place = i && value(p) === value(enough[i - 1]) ? enough[i - 1].place : i + 1; });
  return { rows: state.ascending ? enough.slice().reverse() : enough, few: all.filter((p) => p.windows[state.window].battles < minimum), minimum };
}

function row(p, i, { link, few, minimum, waiting, old }) {
  const w = p.windows[state.window];
  const hint = waiting ? 'Рахуємо вперше…' : old ? 'Оновлюємо…' : few ? `${fmt0(w.battles)} з ${fmt0(minimum)} боїв` : p.you && !state.shared && link ? 'Бачите лише ви' : '';
  const name = `${avatar(p.name, 'sm')}<span><b>${esc(p.name || 'Профіль без імені')}</b>${p.you ? ' <span class="tag good">Ви</span>' : ''}${hint ? `<small>${esc(hint)}</small>` : ''}</span>`;
  const none = '<span class="muted">—</span>';
  return `<tr style="--i:${Math.min(i, 8)}"${p.you ? ' class="current"' : ''}><td class="num">${few || waiting ? none : fmt0(p.place)}</td>
    <th scope="row">${link && !p.you ? `<a class="rt-person" href="#/friend/${esc(p.id)}">${name}</a>` : `<span class="rt-person">${name}</span>`}</th>
    <td class="num">${waiting ? none : wn8Html(w.wn8, '', 'sm')}</td><td class="num">${waiting ? none : fmtPct(w.winrate)}</td><td class="num">${waiting ? none : fmt0(w.damage)}</td><td class="num">${waiting ? none : fmt0(w.battles)}</td></tr>`;
}

function table(label, body, still = false) {
  const head = ([key, text]) => still ? `<th scope="col" class="num">${text}</th>` : `<th scope="col" class="num"${state.sort === key ? ` aria-sort="${state.ascending ? 'ascending' : 'descending'}"` : ''}><button type="button" data-sort="${key}">${text}${state.sort === key ? (state.ascending ? ' ▲' : ' ▼') : ''}</button></th>`;
  return `<div class="me-table rt-table" tabindex="0" role="region" aria-label="${esc(label)}"><table><thead><tr><th scope="col" class="num"><span aria-hidden="true">№</span><span class="sr-only">Місце</span></th><th scope="col">Гравець</th>${COLUMNS.map(head).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
}

const ratingsHead = (active) => `<div class="me-panel"><div class="me-sec"><h2 tabindex="-1">Рейтинги</h2></div>
  ${tabs('Рейтинги', [['ratings', 'Друзі'], ['ratings/global', 'Усі гравці']], active)}</div>`;
const periods = () => seg('window', 'Період', WINDOWS, state.window);
const same = 'Враховано підтверджені бої основного акаунта, які записав TankPulse, також до прив’язки. 7 і 30 днів рахуються цілими добами, тому числа можуть трохи відрізнятися від вкладки «Статистика».';

function friendsRating() {
  let body;
  if (state.demo === 'loading') body = loading('Завантажуємо рейтинг…');
  else if (state.demo === 'error') body = failure('Не вдалося завантажити рейтинг');
  else if (state.demo === 'empty') body = empty('trophy', 'Поки немає з ким змагатися', 'Тут з’являться друзі, які відкрили вам статистику', '<a class="btn" href="#/friends">Перейти до друзів</a>');
  else {
    const people = state.demo === 'few' ? [me, friends[7]].map((p) => ({ ...p, windows: Object.fromEntries(WINDOWS.map(([key], i) => [key, { ...p.windows[key], battles: p.you ? 9 + i : 12 + i }])) })) : [me, ...friends];
    const { rows, few, minimum } = ranked(people, 'friends');
    const updating = state.demo === 'updating';
    const waiting = updating ? [{ ...friends[8], windows: friends[0].windows }] : [];
    body = table('Рейтинг друзів', rows.map((p, i) => row(p, i, { link: true, old: updating && i > 1 && i < 5 })).join('')
      + waiting.map((p, i) => row(p, rows.length + i, { link: true, waiting: true })).join('')
      + few.map((p, i) => row(p, rows.length + i, { link: true, few: true, minimum })).join(''))
      + (few.length ? note('info', `Місце з’являється від ${minimum} боїв за вибраний період`) : '');
  }
  const share = state.shared ? '' : `<div class="me-panel"><div class="me-sec"><h2>Друзі не бачать вашої статистики</h2><button class="btn gold" type="button" data-act="share">Відкрити друзям</button></div>
    <p class="muted">Друзі побачать бої, WN8, вінрейт і середні показники за 7 днів, 30 днів та останні 100 боїв, також зіграних до прив’язки акаунта. Закрити можна будь-коли в налаштуваннях.</p></div>`;
  return `${ratingsHead('ratings')}${share}<div class="me-panel"><div class="me-sec"><h2>Рейтинг друзів</h2>${periods()}</div>${body}${['loading', 'error'].includes(state.demo) ? '' : note('chart', same)}</div>`;
}

function participation() {
  const w = me.windows[state.window];
  const { few, minimum } = ranked([...players, me], 'global');
  const preview = table('Ваш майбутній рядок', row(me, 0, { few: few.includes(me), minimum }), true);
  if (state.joined) {
    const acts = state.confirm === 'leave'
      ? '<span>Вийти з рейтингу?</span><button class="btn danger" type="button" data-act="leave">Підтвердити</button><button class="btn" type="button" data-act="back">Назад</button>'
      : '<button class="btn" type="button" data-act="ask-leave">Вийти з рейтингу</button>';
    return `<div class="me-panel"><div class="me-sec"><h2>Ваша участь <span class="tag good"><i class="dot-s"></i>Берете участь</span></h2><div class="me-acts">${acts}</div></div>
      <p class="muted">${w.battles < MINIMUM.global[state.window] ? `Для місця потрібно ${fmt0(MINIMUM.global[state.window])} боїв, зараз ${fmt0(w.battles)}.` : 'Ваш рядок бачать усі, хто увійшов у TankPulse.'}</p></div>`;
  }
  if (!me.name) {
    return `<div class="me-panel"><div class="me-sec"><h2>Взяти участь</h2><a class="btn gold" href="#/settings">Задати ім’я</a></div>
      <p class="muted">Спершу задайте ім’я профілю. У рейтингу його побачать усі, хто увійшов у TankPulse.</p></div>`;
  }
  return `<div class="me-panel"><div class="me-sec"><h2>Взяти участь</h2></div>
    <p class="muted">Усі, хто увійшов у TankPulse, побачать ваші місце, ім’я, аватар, бої, WN8, вінрейт і середню шкоду за 7 днів, 30 днів та останні 100 боїв, також зіграних до прив’язки акаунта. Танків та історії боїв рейтинг не показує.${state.shared ? '' : ' Статистика також відкриється друзям.'}</p>
    ${preview}
    ${sameNick() ? note('alert', `Ваше ім’я збігається з ніком у грі, тож усі побачать нік ${me.name}`) : ''}
    <div class="me-form-foot"><button class="btn gold" type="button" data-act="join">Взяти участь</button><div class="me-acts"><a href="#/settings">Змінити ім’я</a></div></div></div>`;
}

function globalRating() {
  let body;
  if (state.demo === 'loading') body = loading('Завантажуємо рейтинг…');
  else if (state.demo === 'error') body = failure('Не вдалося завантажити рейтинг');
  else if (state.demo === 'empty') body = empty('trophy', 'Рейтинг ще порожній', 'Тут з’являться гравці, які погодилися взяти участь');
  else {
    const { rows, few } = ranked(state.joined ? [...players, me] : players, 'global');
    const top = rows.slice(0, 100);
    const mine = state.joined && !few.includes(me) && !top.includes(me);
    body = table('Рейтинг усіх гравців', top.map((p, i) => row(p, i, {})).join('')
      + (mine ? `<tr class="rt-gap"><td colspan="6">Ваше місце</td></tr>${row(me, 0, {})}` : ''));
  }
  return `${ratingsHead('ratings/global')}${participation()}<div class="me-panel"><div class="me-sec"><h2>Перші 100</h2>${periods()}</div>${body}
    ${note('info', `Лише ті, хто погодився взяти участь, зіграв від ${MINIMUM.global[state.window]} боїв за період і грав останні 30 днів`)}</div>`;
}

// ------------------------------------------------------------------ a friend

function friendPage(id, tab = 'stats') {
  const p = friends.find((f) => f.id === id);
  if (!p || state.demo === 'gone') {
    return `<div class="me-panel"><a class="link-b rt-back" href="#/friends">${icon('back')}До друзів</a>${empty('user', 'Профіль недоступний', 'Можливо, ви більше не друзі')}</div>`;
  }
  const shown = state.demo === 'closed' ? { ...p, windows: null, list: null, bio: null, games: null } : p;
  let body;
  if (state.demo === 'loading') body = `<div class="me-panel">${loading('Завантажуємо профіль…')}</div>`;
  else if (state.demo === 'error') body = `<div class="me-panel">${failure('Не вдалося завантажити профіль')}</div>`;
  else body = tab === 'compare' ? comparison(shown) : tab === 'friends' ? friendList(shown) : tab === 'battles' ? friendHistory(shown) : friendStats(shown);
  return `<div class="me-panel"><a class="link-b rt-back" href="#/friends">${icon('back')}До друзів</a>
      <div class="rt-head">${avatar(p.name, 'lg')}<div class="me-who"><h2 tabindex="-1">${esc(p.name)}</h2>${shown.bio ? `<p>${esc(shown.bio)}</p>` : ''}
          <div class="me-meta"><span>${icon('users')}Друзі з ${esc(p.since)}</span>${(shown.games || []).map((game) => `<span>${icon('tank')}${esc(game)} · EU</span>`).join('')}</div></div>
        <details class="me-menu"><summary class="btn sm" aria-label="Інші дії — ${esc(p.name)}">${icon('dots')}</summary><div><button class="btn danger-t" type="button">Видалити</button><button class="btn danger-t" type="button">Заблокувати</button></div></details></div>
      ${tabs('Розділи друга', [[`friend/${id}`, 'Статистика'], [`friend/${id}/compare`, 'Порівняння'], [`friend/${id}/battles`, 'Історія боїв'], [`friend/${id}/friends`, 'Друзі']], `friend/${id}${tab === 'stats' ? '' : '/' + tab}`)}</div>${body}`;
}

const nothing = () => `<div class="me-panel">${empty('chart', 'Статистики для показу немає', 'Друг ще не відкрив її або поки не має записаних боїв')}</div>`;

const KPI = [['Бої', 'battles', '0'], ['Вінрейт', 'winrate', 'p'], ['Сер. шкода', 'damage', '0'], ['Фраги / бій', 'frags', '2'],
  ['Засвіти / бій', 'spotted', '2'], ['Виживання', 'survived', 'p'], ['Сер. досвід', 'xp', '0']];

function friendStats(p) {
  if (!p.windows) return nothing();
  const w = p.windows[state.window];
  const band = bandInfo(w.wn8);
  const minimum = MINIMUM.friends[state.window];
  return `<div class="me-grid"><section class="me-panel me-hero">${wn8Ring(w.wn8, 'WN8')}<div class="me-hero-txt"><div class="me-eyebrow">${esc(windowName())} · ${fmt0(w.battles)} боїв</div>
      ${band?.next ? `<div class="bar" style="--c:${accentFor(w.wn8)}"><i style="--w:${(band.progress * 100).toFixed(0)}%"></i></div><p class="muted small">до «${esc(band.next.label)}» ще ${fmt0(band.toNext)}</p>` : ''}
      ${w.battles < minimum ? `<p class="muted small">Для місця в рейтингу потрібно ${fmt0(minimum)} боїв</p>` : ''}</div></section>
    <section class="me-panel"><div class="me-sec"><h2>Показники</h2>${periods()}</div><div class="me-kpis fade">${KPI.map(([label, key, format]) =>
    `<div class="me-kpi"><div class="k">${label}</div><div class="v">${num(w[key], format)}</div></div>`).join('')}</div>
      ${note('info', 'Враховано підтверджені бої основного акаунта, які записав TankPulse')}</section></div>`;
}

function comparison(p) {
  if (!p.windows) return nothing();
  const mine = me.windows[state.window], theirs = p.windows[state.window];
  const lines = [['WN8', 'wn8', (v) => wn8Html(v, '', 'sm'), 0], ['Вінрейт', 'winrate', fmtPct, 1], ['Сер. шкода', 'damage', fmt0, 0], ['Фраги / бій', 'frags', fmt2, 2],
    ['Засвіти / бій', 'spotted', fmt2, 2], ['Виживання', 'survived', fmtPct, 1], ['Сер. досвід', 'xp', fmt0, 0], ['Бої', 'battles', fmt0, null]];
  const difference = (key, digits) => {
    if (digits === null) return '';
    const d = mine[key] - theirs[key];
    if (Math.abs(d) < 10 ** -digits / 2) return '<span class="dl flat">±0</span>';
    return `<span class="dl ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${esc(new Intl.NumberFormat('uk-UA', { maximumFractionDigits: digits }).format(Math.abs(d)))}</span>`;
  };
  const others = friends.filter((f) => f.windows);
  return `<div class="me-panel"><div class="me-sec"><h2>Ви й друг</h2>${periods()}</div>
    <label class="me-field rt-field">Порівняти з <select class="rt-with" data-with>${others.map((f) => `<option value="${esc(f.id)}"${f.id === p.id ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>
    <div class="me-table rt-compare" tabindex="0" role="region" aria-label="Порівняння показників"><table><thead><tr><th scope="col">Показник</th><th scope="col" class="num">Ви</th><th scope="col" class="num">Друг</th><th scope="col" class="num">Різниця</th></tr></thead>
      <tbody>${lines.map(([label, key, format, digits], i) => `<tr style="--i:${i}"><th scope="row">${label}</th><td class="num">${format(mine[key])}</td><td class="num">${format(theirs[key])}</td><td class="num">${difference(key, digits)}</td></tr>`).join('')}</tbody></table></div>
    ${note('chart', same)}</div>`;
}

// The parts of history() and battleRows() of profile.js without the source and the details of a battle.
const dayLong = new Intl.DateTimeFormat('uk-UA', { weekday: 'short', day: 'numeric', month: 'short' });
const timeShort = new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit' });
function resultHtml(b) {
  if (b.battles > 1) return `<span class="res multi">${fmt0(b.battles)} боїв разом · ${fmt0(b.wins)}П / ${fmt0(b.losses)}Н</span>`;
  if (b.wins) return '<span class="res win">Перемога</span>';
  return b.losses ? '<span class="res loss">Поразка</span>' : '<span class="res draw">Нічия</span>';
}
function battleRows(items) {
  let previous = null;
  return items.map((b, i) => {
    const day = dayLong.format(b.ts * 1000);
    const separator = filters.sort !== 'damage' && day !== previous ? `<div class="me-daysep">${esc(day)}</div>` : '';
    previous = day;
    const cell = (area, label, value) => `<div class="${area} num"><span class="l">${label}</span>${fmt0(value)}</div>`;
    return `${separator}<article class="me-battle" style="--i:${Math.min(i % 20, 8)}"><div class="c-t">${timeShort.format(b.ts * 1000)}</div><div class="c-k">${tankHtml(TANKS, b.tank_id, false)}</div>
      <div class="c-r">${resultHtml(b)}</div>${cell('c-d', 'Шкода', b.damage)}${cell('c-f', 'Фраги', b.frags)}${cell('c-s', 'Засвіти', b.spotted)}${cell('c-x', 'Досвід', b.xp)}
      <div class="c-w num">${wn8Html(b.wn8, '', 'sm')}</div></article>`;
  }).join('');
}

function friendHistory(p) {
  const all = p.id === '1' && p.windows && state.demo !== 'empty' ? battles : [];
  const matches = { all: () => true, win: (b) => b.battles === 1 && b.wins, loss: (b) => b.battles === 1 && b.losses, draw: (b) => b.battles === 1 && !b.wins && !b.losses }[filters.result];
  const found = all.filter((b) => (!filters.tank || String(b.tank_id) === filters.tank) && (!filters.days || b.ts >= NOW - filters.days * DAY) && matches(b))
    .sort((a, b) => (filters.sort === 'damage' ? b.damage - a.damage : filters.sort === 'oldest' ? a.ts - b.ts : b.ts - a.ts));
  const page = found.slice(0, filters.shown);
  if (!all.length) return `<div class="me-panel"><div class="me-sec"><h2>Історія боїв</h2></div>${empty('list', 'Боїв для показу немає', 'Друг ще не відкрив історію або поки не має записаних боїв')}</div>`;
  const time = filters.sort !== 'damage';
  const list = page.length ? `<div class="me-blist rt-history"><div class="me-bhead"><div><button type="button" data-order="time" aria-pressed="${time}" class="${time ? 'sorted' : ''}">Час${time ? (filters.sort === 'oldest' ? ' ▲' : ' ▼') : ''}</button></div>
      <div>Танк</div><div>Результат</div><div class="num"><button type="button" data-order="damage" aria-pressed="${!time}" class="${time ? '' : 'sorted'}">Шкода${time ? '' : ' ▼'}</button></div>
      <div class="num">Фраги</div><div class="num">Засвіти</div><div class="num">Досвід</div><div class="num">WN8</div></div><div>${battleRows(page)}</div></div>`
    : empty('search', 'Боїв за цими умовами немає.', 'Змініть або скиньте фільтри.', '<button type="button" class="btn" data-act="reset">Скинути фільтри</button>');
  return `<div class="me-panel"><div class="me-sec"><h2>Історія боїв</h2><span class="muted small">показано ${page.length}</span></div>
    <div class="me-filters"><label class="me-field">Танк <select data-tank><option value="">Усі танки</option>${Object.entries(TANKS).map(([id, tank]) => `<option value="${id}"${id === filters.tank ? ' selected' : ''}>${esc(tank.n)}</option>`).join('')}</select></label>
      ${seg('days', 'Період', [['', 'Увесь час'], ['7', '7 днів'], ['30', '30 днів'], ['90', '90 днів']], filters.days)}${seg('result', 'Результат', [['all', 'Усі'], ['win', 'Перемоги'], ['loss', 'Поразки'], ['draw', 'Нічиї']], filters.result)}</div>
    ${list}${found.length > page.length ? '<div class="me-more"><button type="button" class="btn" data-act="more">Показати ще</button></div>' : ''}
    ${note('info', 'Підтверджені бої основного акаунта. Деталі бою бачить лише власник')}</div>`;
}

function friendList(p) {
  const list = state.demo === 'empty' ? [] : p.list || [];
  const items = list.map((name) => {
    const relation = relationOf(name);
    const friend = friends.find((f) => f.name === name);
    const button = (act, text, tone = '') => `<button class="btn sm${tone}" type="button" data-act="${act}" data-person="${esc(name)}" aria-label="${text} — ${esc(name)}">${text}</button>`;
    const acts = { none: button('request', 'Надіслати запит', ' gold'), outgoing: button('cancel', 'Скасувати'), incoming: button('accept', 'Прийняти', ' gold') + button('decline', 'Відхилити') }[relation] || '';
    const about = { friend: 'У друзях', accepted: 'У друзях', outgoing: 'Очікує відповіді', incoming: 'Запит до вас' }[relation];
    const who = `<b>${esc(name)}</b>${about ? `<p class="muted small">${about}</p>` : ''}`;
    return `<li class="friends-person">${avatar(name)}${friend ? `<a class="me-who" href="#/friend/${esc(friend.id)}">${who}</a>` : `<div class="me-who">${who}</div>`}<div class="me-acts">${acts}</div></li>`;
  }).join('');
  return `<div class="me-panel"><div class="me-sec"><h2>Список друзів</h2></div>${items ? `<ul class="rows">${items}</ul>` : empty('users', 'Поки нікого показати', 'Друг ще не відкрив список або в ньому нікого немає')}
    ${note('info', 'Тут лише ті, хто теж відкрив свій список друзям')}</div>`;
}

// ------------------------------------------------------------------ neighbours: how to get there and privacy

function friendsSection() {
  const rows = friends.map((p) => `<li class="friends-person">${avatar(p.name)}<a class="me-who" href="#/friend/${esc(p.id)}"><b>${esc(p.name)}</b><p class="muted small">Друзі з ${esc(p.since)}</p></a>
    <div class="me-acts"><details class="me-menu" name="more"><summary class="btn sm" aria-label="Інші дії — ${esc(p.name)}">${icon('dots')}</summary><div><button class="btn danger-t" type="button">Видалити</button><button class="btn danger-t" type="button">Заблокувати</button></div></details></div></li>`).join('');
  return `<div class="me-panel"><div class="me-sec"><h2 tabindex="-1">Друзі</h2><button class="btn gold" type="button">${icon('search')}Знайти друга</button></div>
      ${tabs('Розділи друзів', [['friends', 'Друзі', String(friends.length)], ['x1', 'Запити'], ['x2', 'Знайти'], ['x3', 'Заблоковані']], 'friends')}</div>
    <div class="me-panel"><div class="me-sec"><h2>Список друзів</h2><span class="count">${friends.length}</span></div><ul class="rows">${rows}</ul></div>`;
}

function settingsSection() {
  const line = (key, title, text, on, labels = ['Лише я', 'Друзі']) => `<div class="me-priv-row"><div><b>${title}</b><small>${text}</small></div><div class="me-seg" role="radiogroup" aria-label="${title}">${labels.map((label, i) =>
    `<label><input type="radio" name="${key}" value="${i}"${Boolean(i) === on ? ' checked' : ''}>${label}</label>`).join('')}</div></div>`;
  const later = [['Деталі боїв', 'Карта, таймлайн, склад'], ['Досягнення', 'Нагороди й рекорди']];
  return `<div class="me-two"><div class="me-panel"><div class="me-sec"><h2 tabindex="-1">Профіль</h2></div><form class="me-form" data-profile>
      <label class="me-lab">Ім’я в профілі<span class="small">до 32 символів, без &lt; &gt;. Його бачать друзі й ті, хто може вас знайти${state.joined ? ', а також усі в рейтингу. Без імені ви вийдете з рейтингу' : ''}</span>
        <input name="name" maxlength="64" value="${esc(me.name)}" placeholder="${esc(MY_NICKS[0])}" autocomplete="off"></label>
      ${sameNick() ? note('alert', 'Зараз ім’я збігається з ніком у грі') : ''}
      <div class="me-form-foot"><button class="btn gold" type="submit">Зберегти профіль</button><span class="me-status-line" role="status"></span></div></form>
    ${note('info', 'Опис і аватар лишаються такими, як на сайті')}</div>
    <form class="me-panel" data-privacy><div class="me-sec"><h2>Приватність</h2></div><div class="me-priv">
      ${line('shared', 'Статистика', 'Рейтинг друзів, порівняння, показники', state.shared)}
      ${line('list', 'Список друзів', 'Друзі бачать ваш список, а ви з’являєтесь у їхніх', state.list)}
      ${line('bio', 'Профіль', 'Опис. Ім’я й аватар друзі бачать завжди', state.bio)}
      ${line('nicks', 'Ігрові акаунти', `Ніки й регіони${sameNick() ? '. Ваше ім’я зараз збігається з ніком' : ''}`, state.nicks)}
      ${line('battles', 'Історія боїв', 'Друзі бачать кожен бій: точний час, танк, результат і всі показники, також до прив’язки акаунта. З боїв видно й статистику', state.battles)}
      ${line('joined', 'Рейтинг усіх гравців', 'Місце, ім’я, аватар, бої, WN8, вінрейт і сер. шкоду бачать усі, хто увійшов', state.joined, ['Ні', 'Так'])}
      ${later.map(([title, text], i) => line('later' + i, title, text, false, ['Лише я'])).join('')}</div>
    ${note('lock', '«Лише я» для статистики прибирає вас з обох рейтингів. Зміни діють одразу після збереження.')}
    <div class="me-form-foot"><button class="btn gold" type="submit">Зберегти приватність</button><span class="me-status-line" role="status"></span></div></form></div>`;
}

// ------------------------------------------------------------------ drawing

const DEMOS = {
  global: [['data', 'Дані'], ['nick', 'Ім’я як нік'], ['noname', 'Без імені'], ['closed-me', 'Моя статистика закрита'], ['empty', 'Порожньо'], ['loading', 'Завантаження'], ['error', 'Помилка']],
  ratings: [['data', 'Дані'], ['closed-me', 'Моя статистика закрита'], ['updating', 'Оновлення'], ['few', 'Замало боїв'], ['empty', 'Порожньо'], ['loading', 'Завантаження'], ['error', 'Помилка']],
  friend: [['data', 'Дані'], ['closed', 'Усе закрито'], ['gone', 'Профіль недоступний'], ['empty', 'Порожньо'], ['loading', 'Завантаження'], ['error', 'Помилка']],
};

function content() {
  const [section, a, b] = parts();
  if (section === 'friend') return friendPage(a, b);
  if (section === 'friends') return friendsSection();
  if (section === 'settings') return settingsSection();
  if (section === 'ratings' || !section) return a === 'global' ? globalRating() : friendsRating();
  return `<div class="me-panel">${empty('info', 'Цієї вкладки в прототипі немає', 'Вона лишається такою, як на сайті')}</div>`;
}

let shown = '';
function draw(entrance) {
  const [section = 'ratings', page] = parts();
  const current = section === 'friend' ? 'friends' : section || 'ratings';
  const demos = DEMOS[section === 'friend' ? 'friend' : page === 'global' ? 'global' : current] || [];
  app.dataset.section = current;
  app.innerHTML = `<header class="me-strip me-identity${entrance === 'all' ? ' rise' : ''}">${avatar(me.name)}<div class="me-id"><h1>${esc(me.name || 'Профіль без імені')}</h1><p>Граю вечорами на середніх танках</p>
      <div class="me-meta"><span>${icon('calendar')}З нами з 20 вересня 2026 р.</span></div></div></header>
    <div class="me-navigation${entrance === 'all' ? ' rise' : ''}" style="--i:1"><nav aria-label="Розділи профілю">${SECTIONS.map(([key, title, glyph]) =>
    `<a href="#/${key}"${key === current ? ' aria-current="page"' : ''}>${icon(glyph)}<span>${title}</span></a>`).join('')}</nav></div>
    <div class="me-content"><section class="me-stack me-touch">${content()}<p class="me-feedback" role="status">${esc(state.note)}</p></section></div>
    ${demos.length ? `<details class="rt-demo"${state.demo !== 'data' ? ' open' : ''}><summary>Прототип · стан екрана</summary><div>${demos.map(([key, text]) => `<button class="btn" type="button" data-demo="${key}" aria-pressed="${state.demo === key}">${text}</button>`).join('')}</div></details>` : ''}`;
  state.note = '';
  const stack = app.querySelector('.me-stack');
  // The same entrance as reveal() of profile.js when a section opens, one short move for new contents.
  if (entrance === 'all' || entrance === 'section') {
    stack.querySelectorAll(':scope > .me-panel, .me-grid > *, .me-two > *').forEach((el, i) => { el.classList.add('rise'); el.style.setProperty('--i', Math.min(i, 8)); });
    countUp(stack, 900);
  } else if (entrance) play(stack.querySelector(entrance), appear);
  shown = location.hash;
}

function redraw(selector, focus) {
  draw(selector);
  if (focus) app.querySelector(focus)?.focus();
}

app.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const { window: period, sort, demo, act, go, days, result, order } = button.dataset;
  if (go) { if (!/^x\d/.test(go)) location.hash = '#/' + go; return; }
  if (period) { state.window = period; redraw('.me-stack > :last-of-type .me-table, .me-grid', `[data-window="${period}"]`); }
  if (sort) { state.ascending = state.sort === sort ? !state.ascending : false; state.sort = sort; redraw('.rt-table:last-of-type', `.me-panel:last-of-type [data-sort="${sort}"]`); }
  if (demo) {
    state.demo = demo;
    state.shared = demo !== 'closed-me';
    if (['nick', 'noname', 'closed-me'].includes(demo)) state.joined = false;
    if (['nick', 'noname', 'data'].includes(demo)) me.name = { nick: MY_NICKS[0], noname: '', data: MY_NAME }[demo];
    redraw('.me-stack > .me-panel:last-of-type');
  }
  if (days !== undefined) { Object.assign(filters, { days, shown: 20 }); redraw('.rt-history, .me-empty', `[data-days="${days}"]`); }
  if (result) { Object.assign(filters, { result, shown: 20 }); redraw('.rt-history, .me-empty', `[data-result="${result}"]`); }
  if (order) { Object.assign(filters, { sort: order === 'damage' ? 'damage' : filters.sort === 'recent' ? 'oldest' : 'recent', shown: 20 }); redraw('.rt-history', `[data-order="${order}"]`); }
  if (act === 'more') { filters.shown += 20; redraw(null, app.querySelector('[data-act="more"]') && '[data-act="more"]'); }
  if (act === 'reset') { Object.assign(filters, noFilters); redraw('.rt-history', '[data-tank]'); }
  if (act === 'share') { state.shared = true; state.demo = 'data'; state.note = 'Статистику відкрито друзям'; redraw('.me-stack > .me-panel:last-of-type'); }
  if (act === 'join') { state.shared = state.joined = true; state.note = 'Ви берете участь у рейтингу'; redraw('.me-stack > .me-panel:nth-of-type(2)', '[data-act="ask-leave"]'); }
  if (act === 'ask-leave') { state.confirm = 'leave'; redraw('.me-acts', '[data-act="leave"]'); }
  if (act === 'back') { state.confirm = ''; redraw('.me-acts', '[data-act="ask-leave"]'); }
  if (act === 'leave') { state.confirm = ''; state.joined = false; state.note = 'Вас прибрано з рейтингу'; redraw('.me-stack > .me-panel:nth-of-type(2)', '[data-act="join"]'); }
  const { person: name } = button.dataset;
  if (name) {
    if (act === 'request' && name === REFUSES) state.note = 'Не вдалося виконати запит';
    else {
      relations[name] = { request: 'outgoing', accept: 'accepted', cancel: 'none', decline: 'none' }[act];
      state.note = { request: 'Запит надіслано', accept: 'Додано в друзі', cancel: 'Запит скасовано', decline: 'Запит прибрано' }[act];
    }
    redraw('.rows', `[data-person="${CSS.escape(name)}"]`);
  }
});
let leftByForm = false;
app.addEventListener('change', (event) => {
  if (event.target.matches('[data-with]')) location.hash = `#/friend/${event.target.value}/compare`;
  if (event.target.matches('[data-tank]')) { Object.assign(filters, { tank: event.target.value, shown: 20 }); redraw('.rt-history, .me-empty', '[data-tank]'); return; }
  // Closed statistics leave the ranking of all players: the form shows it before saving.
  const form = event.target.closest('[data-privacy]');
  if (!form) return;
  const { joined } = form.elements;
  if (event.target.name === 'joined') leftByForm = false;
  if (event.target.name === 'shared' && event.target.value === '0' && joined.value === '1') { joined.value = '0'; leftByForm = true; }
  else if (event.target.name === 'shared' && event.target.value === '1' && leftByForm) { joined.value = '1'; leftByForm = false; }
});
app.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);
  const refuse = (text) => { form.querySelector('.me-status-line').textContent = text; };
  if (form.matches('[data-profile]')) {
    const name = data.get('name').trim();
    if (Array.from(name).length > 32 || /[<>]/.test(name)) { refuse('Перевірте довжину й символи в імені'); return; }
    state.note = state.joined && !name ? 'Збережено. Вас прибрано з рейтингу усіх гравців' : 'Профіль збережено';
    me.name = name;
    if (!name) state.joined = false;
    redraw(null, '[data-profile] [type="submit"]');
    return;
  }
  const [shared, list, joined, bio, nicks, history] = ['shared', 'list', 'joined', 'bio', 'nicks', 'battles'].map((key) => data.get(key) === '1');
  // The server answers 409 to both and changes nothing.
  if (joined && !shared) { refuse('Нічого не збережено. Для рейтингу усіх гравців відкрийте статистику друзям або виберіть «Ні»'); return; }
  if (joined && !me.name) { refuse('Нічого не збережено. Для рейтингу усіх гравців задайте ім’я профілю'); return; }
  Object.assign(state, { shared, joined, list, bio, nicks, battles: history });
  state.note = 'Приватність збережено';
  redraw(null, '[data-privacy] [type="submit"]');
});
app.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') { const menu = event.target.closest('.me-menu[open]'); if (menu) { menu.open = false; menu.querySelector('summary').focus(); } }
  const tab = event.target.closest('[role="tab"]');
  if (!tab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  const list = [...tab.parentElement.children];
  const at = list.indexOf(tab);
  const next = list[event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1 : (at + (event.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length];
  event.preventDefault();
  next.focus();
  next.click();
});
addEventListener('hashchange', () => {
  const inside = shown.split('/')[1] === parts()[0];
  state.demo = 'data';
  state.confirm = '';
  leftByForm = false;
  Object.assign(filters, noFilters, { sort: 'recent', shown: 20 });
  draw(inside ? '.me-stack > .me-panel:nth-of-type(2), .me-stack > .me-grid' : 'section');
  if (inside) app.querySelector('.me-tabs .on')?.focus();
  scrollTo(0, 0);
});
draw('all');
