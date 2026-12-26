// Clickable prototype of the new navigation: synthetic data, no requests. index.html loads the built
// prototype.js, because browsers refuse ES modules from file://. How to build is in README.md.
import {
  accentFor, appear, avatar as nickAvatar, bandInfo, className, countUp, emptyHtml, esc, fmt0, fmt2, fmtDate, fmtPct, icon, nationName, num, play, renderWn8Chart,
  segment, tankHtml, tierRoman, wn8Html, wn8Ring,
} from '../../docs/js/ui.js';
import { announce, failure, loading, renderRows, sectionKeys } from '../../docs/js/friends.js';
import { basis, headHtml, noteHtml, personHtml, rowHtml, tableHtml } from '../../docs/js/ratings.js';
import { battleHead, battleRows, resultHtml, timeShort } from '../../docs/js/history.js';
import { avatar, reveal } from '../../docs/js/profile.js';
import { authPage } from '../../docs/js/auth.js';
import { levelRing } from '../../docs/js/achievements.js';
import * as D from './data.js';
import { accountHtml, bindAccount, finder, markTab, place, sectionsHtml, SECTIONS, setCount, TABS, tabsHtml } from './shell.js';

const app = document.getElementById('app');
const nav = document.querySelector('.tabs');
const topMe = document.querySelector('.top-me');
const query = new URLSearchParams(location.search);
// Who is looking, and what the server answers. The bar below the page changes both.
const state = {
  who: query.get('who') || 'one', friends: true, news: true, long: false, answer: 'ok', find: 'ok', days: 30, period: 'd30', open: '30', game: null,
  incoming: D.INCOMING.slice(), list: D.FRIENDS.slice(), read: false, first: true,
};
const guest = () => state.who === 'guest';
const staff = () => state.who === 'admin';
let from = '#/ratings'; // where «Назад» of a player leads: the last page that is not a player
const games = () => (guest() || state.who === 'none' ? [] : state.who === 'two' || state.second ? D.GAMES : D.GAMES.slice(0, 1));
const game = () => games().find((g) => g.account_id === state.game) || games()[0];
const name = () => (state.long ? D.ME.long : D.ME.name);
const profile = () => ({ name: name(), display_name: name(), avatar: { kind: 'initials', id: 0 }, initials: name().split(/[\s-]+/).slice(0, 2).map((w) => w[0]).join('') });
const incoming = () => (guest() || !state.news ? [] : state.incoming);
const unread = () => (state.read ? [] : incoming().filter((r) => r.unread));
// Every request without an answer (`incoming` of the summary), so the number equals the list behind it.
const waiting = () => incoming().length;
const friends = () => (state.friends ? state.list : []);
const cases = () => (staff() ? 5 : 0);
const context = () => ({ guest: guest(), staff: staff(), waiting: waiting() });

// ------------------------------------------------------------------ shared pieces

const panel = (inner, extra = '') => `<section class="me-panel"${extra}>${inner}</section>`;
const sec = (title, right = '', id = '') => `<div class="me-sec"><h2${id ? ` id="${id}"` : ''}>${title}</h2>${right}</div>`;
const more = (href, text) => `<a class="link-b nv-more" href="${href}">${text} ${icon('next')}</a>`;
const FEEDBACK = '<p class="me-feedback" role="status"></p>';
const shortened = (text) => noteHtml('info', `У макеті скорочено: ${text}`);
const title = (text) => `<h1 class="sr-only" tabindex="-1">${text}</h1>`;
const kpi = (label, value, below = '') => `<div class="me-kpi"><div class="k">${label}</div><div class="v">${value}</div>${below ? `<div class="d"><span>${below}</span></div>` : ''}</div>`;
const head = (glyph, eyebrow, text, sub, h = 'h1') => `<div class="page-head rise"><div><div class="eyebrow">${icon(glyph)}${eyebrow}</div><${h}>${text}</${h}><div class="sub">${sub}</div></div></div>`;
const battleWord = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'бій' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'бої' : 'боїв');

function strip() {
  const g = game();
  const pills = games().length > 1 ? `<nav class="me-pills" aria-label="Статистика акаунта">${games().map((x) => `<a href="#/me/${where.section}/${x.account_id}"${x === g ? ' aria-current="true"' : ''}>${esc(x.nickname)}${x.is_primary ? ' ★' : ''}</a>`).join('')}</nav>` : '';
  return `<header class="me-strip me-identity rise">${avatar(profile())}<div class="me-id"><h1 tabindex="-1">${esc(name())}</h1><p>${esc(D.ME.bio)}</p>
      <div class="me-meta"><span>${icon('calendar')}З нами з ${fmtDate(D.ME.created)}</span>${g ? `<span>${icon('tank')}${esc(games()[0].nickname)} · EU</span>` : ''}</div></div>
    <div class="me-side">${pills}${g ? '<div class="me-tags"><span class="tag good"><i class="dot-s"></i>Збір увімкнено</span></div>' : ''}</div></header>`;
}
const noGame = () => panel(emptyHtml('tank', 'Прив’яжіть WG-акаунт', 'Після входу через Wargaming (EU) TankPulse почне записувати ваші бої, і тут з’явиться статистика.',
  `<a class="btn gold" href="#/me/games">${icon('link')}Прив’язати WG-акаунт</a>`));

// ------------------------------------------------------------------ «Мій профіль»

// Places among the viewer and the friends by WN8, as ranking.js of the site does it.
function board(period = state.period) {
  const days = { d7: 7, d30: 30, b100: 0 }[period];
  const rows = [...friends().map((f) => ({ person: f.person, w: D.numbers(days ? D.lastDays(f, days) : D.battles(f).slice(0, 100)) })),
    ...(game() ? [{ you: true, person: { ...profile(), public_id: 'me' }, w: D.numbers(days ? D.lastDays(games()[0], days) : D.battles(games()[0]).slice(0, 100)) }] : [])];
  return rows.sort((a, b) => b.w.wn8 - a.w.wn8).map((row, i) => ({ ...row, place: i + 1 }));
}
const boardRow = (row, i) => rowHtml({ i, place: row.place, you: row.you, w: row.w,
  who: row.you ? `<span class="rt-person">${personHtml(row.person, true, '', avatar)}</span>` : `<a class="rt-person" href="#/me/friends/${row.person.public_id}">${personHtml(row.person, false, '', avatar)}</a>` });

const newsRow = (r) => `<li class="friends-person" data-news="${r.person.public_id}">${avatar(r.person)}<div class="me-who"><b>${esc(r.person.display_name)}</b><p class="muted small">Хоче додати вас у друзі · ${r.requested_at >= D.TODAY ? 'сьогодні' : fmtDate(r.requested_at)}</p></div>
  <div class="me-acts"><button type="button" class="btn sm gold" data-accept="${r.person.public_id}">Прийняти</button><button type="button" class="btn sm" data-decline="${r.person.public_id}">Відхилити</button></div></li>`;
const news = () => (unread().length ? panel(`${sec('Нове', more('#/me/notifications', 'Усі сповіщення'))}<ul class="rows">${unread().map(newsRow).join('')}</ul>`, ' data-news-panel') : '');

function placeCard() {
  const rows = board('d30');
  const mine = rows.findIndex((r) => r.you);
  if (!friends().length) return panel(`${sec('Друзі')}${emptyHtml('users', 'Поки немає друзів', 'Додайте друга, і тут з’явиться ваше місце серед своїх', '<a class="btn" href="#/me/friends/find">Знайти друга</a>')}`);
  // Three rows around the viewer, or the first three without a game.
  const from = Math.max(0, Math.min(rows.length - 3, mine - 1));
  return panel(`${sec('Місце серед друзів', more('#/me/ratings', 'Рейтинг'))}
    ${mine >= 0 ? `<div class="nv-place"><b>${num(mine + 1)}</b><span>з ${rows.length} за WN8<br><span class="muted small">${games().length > 1 ? 'основний акаунт, ' : ''}30 днів</span></span></div>` : '<p class="muted small">Ваше місце з’явиться після прив’язки WG-акаунта.</p>'}
    <div class="me-tl">${rows.slice(from, from + 3).map((r) => `<div class="me-tl-row"><span class="nv-who"><span class="muted num">${r.place}</span>${avatar(r.person, 'sm')}<span>${esc(r.person.display_name)}${r.you ? ' <span class="tag good">Ви</span>' : ''}</span></span><span></span>${wn8Html(r.w.wn8, '', 'sm')}</div>`).join('')}</div>
    <a class="btn" href="#/me/friends">${icon('users')}Усі друзі · ${friends().length}</a>`);
}
function firstSteps() {
  const step = (glyph, text, hint, act) => `<li><span class="r-ico" aria-hidden="true">${icon(glyph)}</span><div class="me-who"><b>${text}</b><p class="muted small">${hint}</p></div><div class="me-acts">${act}</div></li>`;
  return panel(`${sec('З чого почати')}<ul class="rows">
    ${step('link', 'Прив’яжіть WG-акаунт', 'Вхід через Wargaming. Після нього ваші бої записуються самі', '<a class="btn sm gold" href="#/me/games">Прив’язати</a>')}
    ${step('puzzle', 'Поставте мод BattleSync', 'Покаже кожен бій окремо: карту, команди, шкоду', '<a class="btn sm" href="#/mods">До мода</a>')}
    ${step('users', 'Додайте друзів', 'Рейтинг і порівняння серед своїх', '<a class="btn sm" href="#/me/friends/find">Знайти</a>')}</ul>`);
}
const recent = (list) => list.map((b, i) => `<a class="me-rb-row" style="--i:${i}" href="#/me/battles/${game().account_id}"><span class="me-rb-t">${b.ts >= D.TODAY ? 'сьогодні' : 'раніше'} ${timeShort.format(b.ts * 1000)}</span>${tankHtml(D.veh, b.tank_id, false)}
    <span class="me-rb-r">${resultHtml(b)}</span><span class="num"><span class="sr-only">Шкода </span>${fmt0(b.damage)}</span>${wn8Html(D.numbers([b]).wn8, '', 'sm')}</a>`).join('');

function overview() {
  const g = game();
  if (!g) return `${strip()}<div class="me-stack">${news()}${firstSteps()}${placeCard()}</div>`;
  const last = D.numbers(D.battles(g).slice(0, 100)), today = D.numbers(D.since(g, D.TODAY)), life = { wn8: last.wn8 * 0.88, battles: 18432, wr: 50.9 };
  const band = bandInfo(last.wn8);
  return `${strip()}<div class="me-stack">${news()}
    <div class="me-grid"><section class="me-panel me-hero">${wn8Ring(last.wn8, 'Recent WN8')}<div class="me-hero-txt"><div class="me-eyebrow">Останні 100 боїв</div>
        ${band?.next ? `<div class="bar" style="--c:${accentFor(last.wn8)}"><i style="--w:${(band.progress * 100).toFixed(0)}%"></i></div><p class="muted small">до «${esc(band.next.label)}» ще ${fmt0(band.toNext)}</p>` : ''}
        <div class="me-life"><div><span>WN8 за весь час</span><b>${wn8Html(life.wn8, '', 'sm')}</b></div><div><span>Бої</span><b>${fmt0(life.battles)}</b></div><div><span>Вінрейт</span><b>${fmtPct(life.wr)}</b></div></div></div></section>
      ${panel(`${sec('Сьогодні', more(`#/me/stats/${g.account_id}`, 'Уся статистика'))}${today.battles ? `<div class="me-kpis nv-today">${kpi('Бої', num(today.battles))}${kpi('WN8', wn8Html(today.wn8))}${kpi('Вінрейт', num(today.winrate, 'p'))}${kpi('Сер. шкода', num(today.damage))}</div>`
    : emptyHtml('battles', 'Сьогодні боїв ще не було', 'Нові бої з’являться тут самі')}`)}</div>
    <div class="me-two">${panel(`${sec('Останні бої', more(`#/me/battles/${g.account_id}`, 'Усі бої'))}<div class="me-rb"><div class="me-rb-row me-rb-head" aria-hidden="true"><span>Час</span><span>Танк</span><span>Результат</span><span>Шкода</span><span>WN8</span></div>${recent(D.battles(g).slice(0, 7))}</div>`)}
      ${placeCard()}</div>
    <div class="me-two">${panel(`${sec('Прогрес', more(`#/me/achievements/${g.account_id}`, 'Усі нагороди'))}<div class="me-hero-txt"><div class="me-eyebrow">Рівень 14</div><div class="bar" style="--c:var(--gold)"><i style="--w:62%"></i></div><p class="muted small">до рівня 15 ще 1 330 XP</p></div>`)}
      ${panel(`${sec('Збір боїв')}<p class="muted small">Нові бої записуються автоматично. BattleSync: ключ є.</p><a class="btn" href="#/me/games">Керувати акаунтами</a>`)}</div></div>`;
}
function stats() {
  const g = game();
  if (!g) return strip() + noGame();
  const rows = D.lastDays(g, state.days), n = D.numbers(rows);
  return `${strip()}<div class="me-stack">${panel(`<div class="me-sec"><h2>Показники</h2>${segment('days', 'Період', [[7, '7 днів'], [30, '30 днів'], [90, '90 днів']], state.days)}</div>
      <div class="me-kpis">${kpi('Бої', num(n.battles))}${kpi('Вінрейт', num(n.winrate, 'p'))}${kpi('Сер. шкода', num(n.damage))}${kpi('WN8 за період', wn8Html(n.wn8, '', 'sm'))}${kpi('Фраги / бій', num(n.frags, '2'))}${kpi('Виживання', num(n.survived, 'p'))}</div>`)}
    ${panel(`${sec('WN8 у часі', `<span class="muted small">${state.days} днів</span>`)}<div class="me-chart me-chart-wrap" data-chart></div>`)}
    ${panel(`${sec('По танках')}<div class="me-table" tabindex="0" role="region" aria-label="Статистика за танками"><table><thead><tr><th scope="col">Танк</th><th class="num">Бої</th><th class="num">WN8</th><th class="num">Вінрейт</th><th class="num">Шкода</th><th class="num">Фраги</th></tr></thead><tbody>
      ${D.byTank(rows).map((t, i) => `<tr style="--i:${i}"><th scope="row">${tankHtml(D.veh, t.tank_id, false)}</th><td class="num">${t.battles}</td><td class="num">${wn8Html(t.wn8, '', 'sm')}</td><td class="num">${fmtPct(t.winrate)}</td><td class="num">${fmt0(t.damage)}</td><td class="num">${fmt2(t.frags)}</td></tr>`).join('')}</tbody></table></div>`)}
    ${shortened('фільтр за танком, бої за день і зміни до попереднього періоду лишаються як зараз')}</div>`;
}
const SOURCE = '<div>Джерело</div><div>Деталі</div>';
function history() {
  const g = game();
  if (!g) return strip() + noGame();
  const source = (b) => `<div class="c-src"><span class="tag">${b.source === 'mod' ? `${icon('puzzle')}BattleSync` : 'WG API'}</span></div><div class="c-det">${b.arena ? `<button type="button" class="link-b" data-battle>Деталі ${icon('next')}</button>` : '<span class="faint small">—</span>'}</div>`;
  return `${strip()}<div class="me-stack">${panel(`${sec('Історія боїв')}<div class="me-blist">${battleHead('recent', SOURCE)}${battleRows(D.battles(g).slice(0, 25), { veh: D.veh, ev: D.ev }, null, true, { more: source, dayOf: (ts) => new Date(ts * 1000).getDate() }).html}</div>`)}
    ${shortened('фільтри за періодом, танком і результатом та «Показати ще» лишаються як зараз')}</div>`;
}
const achievements = () => `<div class="me-stack"><a class="link-b rt-back" href="#/me/overview">${icon('back')}До огляду</a>
  ${panel(`<div class="me-hero">${levelRing(14, 0.62)}<div class="me-hero-txt"><h1 tabindex="-1" class="nv-h">Нагороди</h1><p class="muted">до рівня 15 ще 1 330 XP</p></div></div>`)}${shortened('сім нагород, найкращі бої й тижні лишаються як зараз')}</div>`;

// ------------------------------------------------------------------ «Рейтинги»

const table = (label, rows) => tableHtml(label, headHtml({ sort: 'wn8', ascending: false })).replace('<tbody>', `<tbody>${rows}`);
const periods = () => segment('window', 'Період', [['d7', '7 днів'], ['d30', '30 днів'], ['b100', '100 боїв']], state.period);
function friendsBoard() {
  return `${title('Рейтинг друзів')}<div class="me-stack me-touch">${!game() ? panel(`<div class="me-sec"><h2>Вас ще немає в рейтингу</h2><a class="btn gold" href="#/me/games">${icon('link')}Прив’язати WG-акаунт</a></div><p class="muted">Місце рахується за боями основного WG-акаунта.</p>`) : ''}
    ${panel(friends().length ? `<div class="me-sec"><h2>Рейтинг друзів</h2>${periods()}</div><div class="rt-stack">${table('Рейтинг друзів', board().map(boardRow).join(''))}${basis}</div>`
    : `${sec('Рейтинг друзів')}${emptyHtml('users', 'Поки немає друзів', 'Додайте друга, і тут з’явиться ваш рейтинг', '<a class="btn" href="#/me/friends/find">Знайти друга</a>')}`)}</div>`;
}
function allBoard() {
  const names = ['Північ_77', 'Hanna Bilyk', 'Морський Вовк', 'Іскра', 'Кузня', 'Одеський Лис', 'Стриж', 'Варта Дніпра'];
  const rows = names.map((n, i) => ({ who: n, w: D.numbers(D.lastDays({ seed: 100 + i, skill: 1.42 - i * 0.09 }, 30)) }))
    .concat(game() ? [{ you: true, who: name(), w: D.numbers(D.lastDays(games()[0], 30)) }] : []).sort((a, b) => b.w.wn8 - a.w.wn8);
  const card = (n) => ({ display_name: n, avatar: { kind: 'initials', id: 0 }, initials: n.slice(0, 2).toUpperCase(), name: n });
  return `${title('Рейтинг усіх гравців')}<div class="me-stack me-touch">${game() ? panel(`<div class="me-sec"><h2>Ваша участь <span class="tag good"><i class="dot-s"></i>Берете участь</span></h2><button class="btn" type="button" data-say="У макеті участь не змінюється">Вийти з рейтингу</button></div><p class="muted">Ваш рядок бачать усі, хто увійшов у TankPulse.</p>`)
    : panel(`<div class="me-sec"><h2>Вас ще немає в рейтингу</h2><a class="btn gold" href="#/me/games">${icon('link')}Прив’язати WG-акаунт</a></div><p class="muted">Місце рахується за боями основного WG-акаунта.</p>`)}
    ${panel(`<div class="me-sec"><h2>Рейтинг усіх гравців</h2>${periods()}</div><div class="rt-stack">${table('Рейтинг усіх гравців', rows.map((r, i) => rowHtml({ i, place: i + 1, you: r.you, w: r.w, who: `<span class="rt-person">${personHtml(card(r.who), r.you, '', avatar)}</span>` })).join(''))}${basis}</div>`)}</div>`;
}
function playerCard(p, i) {
  const n = p.w;
  return `<a class="pcard rise" href="#/player/${p.account_id}" style="--c:${accentFor(n.wn8)};--i:${i + 2}"><div class="pc-top"><span class="rank r${i + 1}">${i + 1}</span>${nickAvatar(p.nickname)}<div class="pc-name"><b>${esc(p.nickname)}</b><span>${n.battles} ${battleWord(n.battles)} за період</span></div><span class="pc-go">${icon('next')}</span></div>
    <div class="pc-wn8">${wn8Html(n.wn8, '', 'xl')}</div><div class="pc-stats"><div><span>Вінрейт</span><b>${fmtPct(n.winrate)}</b></div><div><span>Сер. урон</span><b>${fmt0(n.damage)}</b></div><div><span>Фраги</span><b>${fmt2(n.frags)}</b></div></div></a>`;
}
function openBoard() {
  const days = Number(state.open);
  const rows = D.WATCHED.map((p) => ({ ...p, w: D.numbers(D.lastDays(p, days)) })).sort((a, b) => b.w.wn8 - a.w.wn8);
  const welcome = `<div class="panel search-hero nv-hero rise"><div><div class="eyebrow">${icon('chart')}Сервер EU</div><h1 tabindex="-1">Ваша статистика World of Tanks</h1>
      <div class="sub muted nv-lead">Увійдіть, і TankPulse записуватиме кожен ваш бій, рахуватиме WN8 і покаже місце серед друзів.</div>
      <div class="nv-start"><a class="btn gold" href="#/auth/login">${icon('user')}Увійти</a><a class="btn" href="#/me/overview">Що дає профіль</a></div></div>
      <div><p class="muted">Або перевірте будь-кого за ніком у грі</p><div data-find-here></div></div></div>`;
  return `${guest() ? welcome : ''}${head('trophy', 'Сервер EU', guest() ? 'Рейтинг гравців' : 'Гравці без профілю', guest() ? 'Гравці, чиї бої записує TankPulse. Натисніть, щоб побачити бої.' : 'Їхні бої TankPulse записує, але профілю в них немає. Учасники рейтингу з профілем — в «Усі гравці».', guest() ? 'h2' : 'h1')}
    <div class="toolbar rise" style="--i:1">${segment('open', 'Період', [['1', 'Сьогодні'], ['7', '7 днів'], ['30', '30 днів']], state.open)}<div class="summary">${`<span class="dot"></span> Нові бої · <b>4 хв тому</b>`}</div></div>
    <div class="pcards nv-gap">${rows.map(playerCard).join('')}</div>${shortened('«Останні N боїв», «День», «Діапазон» і таблиця «Детально» лишаються як зараз')}`;
}
function player(p) {
  const found = D.EU.find((x) => String(x.account_id) === where.arg);
  if (!found) return `<h1 class="sr-only" tabindex="-1">Гравець</h1><div class="err">${icon('info')}<div>Гравця не знайдено на сервері EU.</div></div>`;
  const watched = D.WATCHED.includes(found), recorded = p === 'recorded', n = D.numbers(recorded ? D.lastDays(found, 30) : D.battles(found));
  const card = (glyph, k, v, i) => `<div class="card rise" style="--i:${i}"><div class="k">${icon(glyph)}${k}</div><div class="v">${v}</div></div>`;
  return `<a class="crumb rise" href="${esc(from)}">${icon('back')}Назад</a>
    <div class="panel hero rise" style="--c:${accentFor(n.wn8)}"><div><div class="hero-id">${nickAvatar(found.nickname, 'lg')}<div class="nv-min"><h1 tabindex="-1">${esc(found.nickname)}</h1><div class="hero-meta"><span>${icon('calendar')}Акаунт з 14 травня 2015 р.</span><span>${icon('clock')}Останній бій сьогодні</span></div></div></div></div>${wn8Ring(n.wn8, 'WN8')}</div>
    ${watched ? `<div class="me-navigation nv-sections"><nav aria-label="Статистика гравця"><a href="#/overall/${found.account_id}"${recorded ? '' : ' aria-current="page"'}><span>За весь час</span></a><a href="#/player/${found.account_id}"${recorded ? ' aria-current="page"' : ''}><span>Записані бої</span></a></nav></div>` : ''}
    <div class="cards">${card('battles', 'Бої', fmt0(recorded ? n.battles : n.battles * 61), 1)}${card('target', 'Вінрейт', fmtPct(n.winrate), 2)}${card('flame', 'Сер. урон', fmt0(n.damage), 3)}${card('cross', 'Фраги / бій', fmt2(n.frags), 4)}</div>
    ${shortened(recorded ? 'періоди, графік WN8, історія боїв і деталі бою лишаються як зараз' : 'решта показників і таблиця танків лишаються як зараз')}`;
}

// ------------------------------------------------------------------ «Друзі»

function people() {
  const list = (rows, view) => renderRows(rows, view, profile(), avatar);
  const parts = {
    list: () => (friends().length ? panel(`<div class="me-sec"><h2>Список друзів <span class="count">${friends().length}</span></h2><a class="btn gold" href="#/me/friends/find">${icon('search')}Знайти друга</a></div>${list(friends(), 'friends')}`)
      : panel(`${sec('Список друзів')}${emptyHtml('users', 'Поки немає друзів', 'Знайдіть друга за іменем або кодом чи надішліть йому посилання', '<a class="btn gold" href="#/me/friends/find">Знайти друга</a>')}`)),
    requests: () => panel(`<div class="me-sec"><h2>Запити</h2>${segment('way', 'Напрям', [['in', `Вхідні (${incoming().length})`], ['out', 'Вихідні (0)']], 'in')}</div>${incoming().length ? list(incoming(), 'incoming') : emptyHtml('users', 'Нових запитів немає', 'Коли хтось захоче додати вас у друзі, запит буде тут')}`),
    find: () => `<div class="me-two friends-find">${panel(`${sec('Знайти друга')}<form class="me-form" data-demo-form><label class="me-lab" for="who">Ім’я профілю або код друга</label><div class="me-join"><input id="who" autocomplete="off" maxlength="40"><button class="btn gold">Знайти</button></div></form>${noteHtml('info', 'Статистику будь-якого гравця EU за ніком шукайте в полі вгорі сторінки')}`)}
      ${panel(`${sec('Запросити')}<p class="muted">Надішліть код або посилання тому, з ким граєте.</p><code data-friends-own-code>7F3A-19C2-B04E</code><button type="button" class="btn" data-say="У макеті посилання не створюється">${icon('link')}Посилання-запрошення</button>`)}</div>`,
    blocks: () => panel(`${sec('Заблоковані профілі')}${list(D.BLOCKED, 'blocks')}`),
  };
  return `${title('Друзі')}<div class="me-stack me-touch friends-panel">${parts[where.section]()}</div>`;
}
function friend() {
  const f = D.FRIENDS.find((x) => x.person.public_id === where.arg);
  if (!f) return panel(emptyHtml('users', 'Цієї людини немає серед друзів', 'Можливо, дружбу скасовано', '<a class="btn" href="#/me/friends">До друзів</a>'));
  const n = D.numbers(D.lastDays(f, 30));
  return `<div class="me-stack me-touch"><a class="link-b rt-back" href="#/me/friends">${icon('back')}Усі друзі</a>
    ${panel(`<div class="rt-head">${avatar(f.person)}<div class="me-who"><h1 class="nv-h" tabindex="-1">${esc(f.person.display_name)}</h1><p>Друзі з ${fmtDate(f.since)}</p></div></div>`)}
    ${panel(`${sec('Статистика')}<div class="me-kpis">${kpi('Бої', n.battles)}${kpi('WN8', wn8Html(n.wn8, '', 'sm'))}${kpi('Вінрейт', fmtPct(n.winrate))}${kpi('Сер. шкода', fmt0(n.damage))}</div>`)}${shortened('порівняння, бої й нагороди друга лишаються як зараз')}</div>`;
}

// ------------------------------------------------------------------ «Танки» and «Мод»

const CHOICE = ['14609', '13825', '2721', '7169', '6929', '2433', '3473', '19217'];
const whose = () => `<div class="toolbar picker rise" style="--i:1"><span class="lbl">${icon('user')}Чиї танки</span><div class="chips nv-chips"><button type="button" class="chip on">${guest() ? 'Без гравця' : 'Мої'}</button>${D.WATCHED.map((p) => `<button type="button" class="chip" data-say="У макеті гравець не змінюється">${nickAvatar(p.nickname, 'sm')}${esc(p.nickname)}</button>`).join('')}</div></div>`;
function limits(kind) {
  const marks = kind === 'marks', cols = marks ? ['1 позначка', '2 позначки', '3 позначки'] : ['III', 'II', 'I', 'Майстер'], shares = marks ? [1.02, 1.5, 2.02] : [0.42, 0.62, 0.86, 1.3];
  return `${head(marks ? 'marks' : 'medal', 'Сервер EU', marks ? 'Позначки на стволі' : 'Знак класності «Майстер»', marks ? 'Скільки сумарної шкоди потрібно в середньому за бій.' : 'Скільки досвіду потрібно за один бій.')}${whose()}
    <div class="tw nv-gap" tabindex="0" role="region" aria-label="Пороги"><table><thead><tr><th class="sticky">Танк</th>${cols.map((c) => `<th class="num">${c}</th>`).join('')}</tr></thead><tbody>${CHOICE.map((id) => `<tr><td class="sticky">${tankHtml(D.veh, id)}</td>${shares.map((x) => `<td class="num"><b class="thv">${fmt0(Math.round((marks ? D.ev[id][0] : 1150) * x))}</b></td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${shortened('числа вигадані; пошук за назвою, рівень, клас і «Лише мої танки» лишаються як зараз')}`;
}
const missions = () => `${head('flag', 'Особисті бойові завдання', 'Танки для ЛБЗ', 'Умови кожного завдання і ваші танки, на яких його можна виконати.')}${whose()}${shortened('кампанії, операції й добір танків лишаються як зараз')}`;
function tank() {
  const v = D.veh[where.arg];
  const pick = CHOICE.map((id) => `<a class="pop-card" href="#/tank/${id}"><span class="pop-img">${icon('tank')}</span><span class="pop-name"><span class="tier-b">${tierRoman(D.veh[id].t)}</span><b>${esc(D.veh[id].n)}</b></span><span class="pop-sub">${esc(className(D.veh[id].c))}</span></a>`).join('');
  if (!v) return `${head('tank', 'Довідка по танку · EU', 'Оберіть танк', 'Позначки, «Майстер», очікувані значення WN8, ЛБЗ і огляди. Будь-який танк знайде поле вгорі.')}<div class="section-head"><h2>${icon('flame')}Популярні</h2></div><div class="pop-grid">${pick}</div>${shortened('популярні в друзів і на EU та свіжі огляди лишаються як зараз')}`;
  const e = D.ev[where.arg], step = (list, names) => `<div class="steps">${list.map((x, i) => `<div class="step s${i}"><span>${names[i]}</span><b>${fmt0(x)}</b></div>`).join('')}</div>`;
  return `<a class="crumb rise" href="#/tank">${icon('back')}Інший танк</a><div class="panel hero tank-hero rise"><div><div class="hero-id"><span class="tier-xl">${tierRoman(v.t)}</span><div class="nv-min"><h1 tabindex="-1">${esc(v.fn || v.n)}</h1><div class="hero-meta"><span>${esc(className(v.c))}</span><span>${esc(nationName(v.na))}</span></div></div></div></div></div>
    <div class="tank-grid"><div class="panel rise"><div class="section-head"><h2>${icon('marks')}Позначки на стволі</h2></div>${step([1.02, 1.5, 2.02].map((x) => e[0] * x), ['1 позначка', '2 позначки', '3 позначки'])}</div>
      <div class="panel rise"><div class="section-head"><h2>${icon('medal')}Знак «Майстер»</h2></div>${step([483, 713, 989, 1495], ['III', 'II', 'I', 'Майстер'])}</div></div>${shortened('пороги вигадані; хто грав, очікувані значення, огляди й ЛБЗ лишаються як зараз')}`;
}
function mods() {
  const mod = (id, color, version, size, text, steps, main) => `<div class="panel mod rise"><div class="mod-head"><span class="svc-ico" style="--g:${color}">${icon('puzzle')}</span><div class="mod-title"><h2>${id} <span class="tag">${version}</span></h2><div class="mod-meta"><span>${icon('tank')}Клієнт 2.4.2.2</span><span>${icon('download')}${size}</span></div></div>
      <div class="mod-dls"><button type="button" class="btn ${main ? 'gold ' : ''}mod-dl" data-say="У макеті файл не завантажується">${icon('download')}Завантажити</button></div></div><p class="mod-desc">${text}</p><h3>Як встановити</h3><ol class="mod-steps">${steps.map((s) => `<li>${s}</li>`).join('')}</ol></div>`;
  return `${head('puzzle', 'Для клієнта World of Tanks', 'Мод BattleSync', 'Надсилає на TankPulse точну статистику кожного бою. Перевірте, що версія гри збігається.')}
    ${mod('BattleSync', 'linear-gradient(135deg,#2f8cff,#163a7a)', '0.4.0', '78 КБ', 'Кожен бій записується окремо, і його можна відкрити: карта, склад команд, шкода, хронологія. У бою мод нічого не показує й переваги не дає.', ['Завантажте й запустіть установник. Він сам знайде гру.', 'Зіграйте бій. Він з’явиться в «Мій профіль» → «Бої».'], true)}
    ${guest() ? '' : `<p class="nv-gap"><a class="link-b" href="#/me/games">${icon('link')}Створити ключ для мода — у «WG-акаунти»</a></p>`}
    <div class="section"><div class="section-head"><h2>Інші моди</h2></div>${mod('StyleHub', 'linear-gradient(135deg,#d77900,#7a2e12)', '1.2.2', '458 МБ', 'Стилі для танків. Видно лише вам.', ['Завантажте файл.', 'Покладіть його в папку mods вашої версії гри.'])}</div>${shortened('опис і кроки встановлення лишаються з чинної сторінки')}`;
}

// ------------------------------------------------------------------ the account, notices, a guest

const ACCOUNT = {
  settings: ['Налаштування', 'ім’я, опис, аватар, приватність, пошук і листи'], games: ['WG-акаунти', 'два слоти, збір і пауза, ключі BattleSync, від’єднання'],
  security: ['Безпека', 'способи входу, сесії, «Вийти» і «Вийти з усіх пристроїв»'],
};
function account() {
  const [heading, text] = ACCOUNT[where.section];
  const inner = where.section === 'games' ? (games().length ? `<ul class="rows">${games().map((g) => `<li><span class="r-ico wg" aria-hidden="true">${icon('tank')}</span><div class="me-who"><b>${g.nickname}</b><p class="muted small">EU · ${g.is_primary ? 'основний' : 'другий'} · збір увімкнено</p></div><div class="me-acts"><button type="button" class="btn sm" data-say="У макеті ключ не створюється">${icon('plus')}Ключ BattleSync</button></div></li>`).join('')}${games().length < 2 ? `<li><span class="r-ico" aria-hidden="true">${icon('link')}</span><div class="me-who"><b>Слот 2 вільний</b><p class="muted small">Прив’яжіть другий акаунт через вхід Wargaming</p></div><div class="me-acts"><button type="button" class="btn sm gold" data-link-second>Додати WG-акаунт</button></div></li>` : ''}</ul>`
    : `<p class="muted">Ще немає жодного акаунта.</p><button type="button" class="btn gold" data-link-game>${icon('link')}Прив’язати через Wargaming</button>`)
    : where.section === 'security' ? `<div class="me-acts"><button type="button" class="btn" data-sign-out>${icon('back')}Вийти</button><button type="button" class="btn danger" data-sign-out>${icon('x')}Вийти з усіх пристроїв</button></div>`
      : `<form class="me-form" data-demo-form><label class="me-lab" for="own">Ім’я профілю</label><div class="me-join"><input id="own" value="${esc(name())}" maxlength="32"><button class="btn gold">Зберегти</button></div></form>`;
  return `${title(heading)}<div class="me-stack me-touch">${panel(`${sec(heading)}${inner}`)}${shortened(`тут без змін ${text}`)}</div>`;
}
const notices = () => `${title('Сповіщення')}<div class="me-stack me-touch notices-panel">${panel(`<div class="me-sec"><h2>Сповіщення</h2><a class="btn" href="#/me/settings">${icon('gear')}Налаштувати</a></div>${incoming().length ? `<ul class="rows">${incoming().map(newsRow).join('')}</ul>` : emptyHtml('bell', 'Сповіщень немає', 'Тут з’являться запити дружби та інші новини')}`)}</div>`;
const moderation = () => `${title('Модерація')}<div class="me-stack me-touch">${panel(`<div class="me-sec"><h2>Модерація</h2><span class="tag gold">Адміністратор</span></div><div class="me-seg me-tabs" role="tablist" aria-label="Розділи модерації">${[['Скарги', 3], ['Оскарження', 2], ['Люди'], ['Журнал'], ['Команда']].map(([t, c], i) => `<button type="button" role="tab" class="${i ? '' : 'on'}" aria-selected="${!i}" data-say="У макеті модерації лише перший розділ">${t}${c ? ` <span class="count">${c}</span>` : ''}</button>`).join('')}</div>`)}${shortened('уся панель Phase 11 лишається як є, змінюється лише вхід до неї')}</div>`;
function invitation() {
  const texts = {
    me: ['Мій профіль', 'Ваші бої та статистика', [['battles', 'Кожен бій окремо', 'Танк, результат, шкода й WN8 одразу після гри'], ['chart', 'WN8 у часі', 'Сьогодні, 7, 30 і 90 днів, за кожним танком'], ['trophy', 'Рівень і нагороди', 'За зіграні бої']]],
    friends: ['Друзі', 'Грайте разом із друзями', [['users', 'Свої люди поруч', 'Додайте друга за іменем, кодом або посиланням'], ['chart', 'Порівняння', 'Ваші показники й показники друга поруч'], ['lock', 'Приватність', 'Ви вирішуєте, що бачать друзі']]],
    ratings: ['Рейтинги', 'Рейтинг друзів і всіх гравців', [['trophy', 'Місце серед друзів', 'За WN8, вінрейтом, шкодою чи боями'], ['users', 'Усі гравці TankPulse', 'Участь лише за вашою згодою']]],
  };
  const [, heading, rows] = texts[where.arg];
  return `<div class="me-stack">${panel(`<div class="me-sec"><h1 tabindex="-1" class="nv-h">${heading}</h1></div><ul class="rows">${rows.map(([glyph, b, p]) => `<li><span class="r-ico" aria-hidden="true">${icon(glyph)}</span><div class="me-who"><b>${b}</b><p class="muted small">${p}</p></div></li>`).join('')}</ul>
    <div class="nv-start"><a class="btn gold" href="#/auth/login">${icon('user')}Увійти</a><a class="btn" href="#/ratings">Подивитись рейтинг без входу</a></div><p class="muted small">Вхід через Wargaming, Google або пошту. Пароль від гри TankPulse не бачить.</p>`)}</div>`;
}
const signIn = () => authPage('Вхід', `<form data-sign-in><label>Пошта<input type="email" autocomplete="off"></label><label>Пароль<input type="password" autocomplete="off"></label><button type="submit" class="btn gold">Увійти</button></form><div class="row"><button type="button" class="btn" data-sign-in>Google</button><button type="button" class="btn" data-sign-in>Wargaming (EU)</button></div><p class="muted">У макеті будь-яка кнопка входить без даних. «Реєстрація поштою» і «Забули пароль?» лишаються тут, як зараз.</p>`);
const plainPage = (heading, text) => `${authPage(heading, `<section><p class="muted">${text}</p></section>`)}`;

const VIEWS = {
  overview, stats, battles: history, achievements, board: friendsBoard, all: allBoard, open: openBoard, player: () => player(where.player), friends: people, friend,
  marks: () => limits('marks'), mastery: () => limits('mastery'), pm: missions, tank, mods, settings: account, games: account, security: account,
  notifications: notices, moderation, guest: invitation, auth: signIn,
  battle: () => `<a class="crumb" href="#/ratings">${icon('back')}Рейтинги</a>${plainPage('Деталі бою', 'Чинна сторінка бою без змін.')}`,
  rules: () => plainPage('Правила', 'Чинна сторінка правил без змін.'), invite: () => plainPage('Запрошення', 'Чинна сторінка запрошення без змін.'),
  unsubscribe: () => plainPage('Відписка від листів', 'Чинна сторінка без змін.'), suspended: () => plainPage('Профіль заблоковано', 'Чинна сторінка без змін.'),
  missing: () => plainPage('Такої сторінки немає', 'Перевірте адресу або поверніться <a href="#/">на головну</a>.'),
};
// Screens built from the parts of Player Center; the others keep the look of the site pages.
const OWN = new Set(['overview', 'stats', 'battles', 'achievements', 'board', 'all', 'friends', 'friend', 'settings', 'games', 'security', 'notifications', 'moderation', 'guest']);
const tabName = ({ tab, section }) => SECTIONS[tab]?.find(([key]) => key === section)?.[1] ?? TABS.find(([key]) => key === tab)[1];
const SAYS_WAIT = { me: 'Завантажуємо профіль…', ratings: 'Завантажуємо рейтинг…', friends: 'Завантажуємо друзів…' };

// ------------------------------------------------------------------ drawing

let where = {};
let homeFind = null;
const barFind = finder(document.getElementById('find'), findOptions(() => closeFind(true)));
nav.innerHTML = tabsHtml();
const top = document.querySelector('.top');
document.querySelector('.top-in').insertBefore(Object.assign(document.createElement('button'), {
  type: 'button', className: 'auth-link nv-open-find', innerHTML: icon('search'), ariaLabel: 'Знайти гравця або танк', ariaExpanded: 'false',
}), topMe);
const openButton = top.querySelector('.nv-open-find');
const closeMenu = bindAccount(topMe);

function findOptions(onClose) {
  return {
    veh: D.veh, onClose, signedIn: () => !guest(), open: (to) => { if (location.hash === to) draw(); else location.hash = to; },
    players: (value) => new Promise((resolve, reject) => {
      if (state.find === 'wait') return;
      setTimeout(() => (state.find === 'fail' ? reject(new Error('unavailable')) : resolve(D.EU.filter((p) => p.nickname.toLowerCase().startsWith(value.toLowerCase())))), 350);
    }),
  };
}
function finding(on) {
  top.classList.toggle('nv-finding', on);
  openButton.ariaExpanded = String(on);
  openButton.ariaLabel = on ? 'Закрити пошук' : 'Знайти гравця або танк';
  openButton.innerHTML = icon(on ? 'back' : 'search');
}
function closeFind(back) {
  if (!top.classList.contains('nv-finding')) return;
  finding(false);
  if (back === true) openButton.focus();
}
function openFind() {
  if (homeFind?.visible()) return homeFind.focus();
  if (!barFind.visible()) finding(true);
  barFind.focus();
}

function drawTop() {
  document.body.classList.toggle('nv-guest-home', Boolean(where.home && guest()));
  markTab(nav, where.tab, context());
  if (guest()) topMe.innerHTML = `<a class="auth-link btn gold nv-in" href="#/auth/login">Увійти</a>`;
  else {
    topMe.innerHTML = `<a class="auth-link top-bell" id="bell" href="#/me/notifications"${where.tab === 'bell' ? ' aria-current="page"' : ''}>${icon('bell')}<b hidden></b></a>${accountHtml({ name: name(), avatar: avatar(profile(), 'sm'), cases: cases(), staff: staff(), section: where.tab === 'account' || where.view === 'rules' ? where.section ?? 'rules' : '' })}`;
    topMe.querySelector('.nv-me').classList.toggle('on', where.tab === 'account');
    const bell = topMe.querySelector('#bell');
    setCount(bell.querySelector('b'), unread().length, 'Нових');
    bell.setAttribute('aria-label', unread().length ? `Сповіщення, нових: ${unread().length}` : 'Сповіщення');
  }
}
function draw(quiet = false) {
  where = place(location.hash, context());
  if (where.to) {
    const find = where.find;
    // A new home of an old address does not add a step to «Назад».
    window.history.replaceState(null, '', where.to);
    draw();
    if (find) openFind();
    return;
  }
  if (where.tab === 'me' && where.arg && games().some((g) => String(g.account_id) === where.arg)) state.game = Number(where.arg);
  drawTop();
  const own = OWN.has(where.view);
  const heading = () => title(tabName(where));
  const body = state.answer === 'wait' && where.tab ? `${heading()}<div class="me-panel">${loading(SAYS_WAIT[where.tab] ?? 'Завантаження…')}</div>`
    : state.answer === 'fail' && where.tab ? heading() + failure('Не вдалося завантажити дані. Перевірте з’єднання і спробуйте ще раз', 'view') : VIEWS[where.view]();
  app.innerHTML = `${sectionsHtml(where, context(), where.tab === 'me' && games().length > 1 ? game().account_id : null)}<div class="${own || state.answer !== 'ok' ? 'me-view' : 'nv-page'}" data-section="${where.view}">${body}${FEEDBACK}</div>${demo()}`;
  const view = app.querySelector('[data-section]');
  if (quiet) { view.classList.add('rt-still'); view.querySelectorAll('.rise').forEach((el) => el.classList.remove('rise')); } else { reveal(view); countUp(view, 800); }
  const chart = view.querySelector('[data-chart]');
  if (chart) renderWn8Chart(chart, D.daily(D.lastDays(game(), state.days)), [], '', null, null, { height: 164 });
  homeFind = null;
  const here = view.querySelector('[data-find-here]');
  if (here) homeFind = finder(here, findOptions(() => {}));
}
const say = (text) => announce(app.querySelector('.me-feedback'), text);

// ------------------------------------------------------------------ the bar of the prototype

function demo() {
  if (query.has('bare')) return ''; // pictures and a look without hints
  const row = (label, key, list) => `<div role="group" aria-label="${label}"><span>${label}</span>${list.map(([value, text]) => `<button type="button" class="btn sm" data-demo="${key}" data-value="${value}" aria-pressed="${String(state[key]) === String(value)}">${text}</button>`).join('')}</div>`;
  return `<div class="rt-demo"><b>Прототип · стан екрана</b>
    ${row('Хто', 'who', [['guest', 'Гість'], ['none', 'Без гри'], ['one', 'Одна гра'], ['two', 'Дві гри'], ['admin', 'Адміністратор']])}
    ${row('Друзі', 'friends', [['true', 'Є'], ['false', 'Немає']])}${row('Новий запит', 'news', [['true', 'Є'], ['false', 'Немає']])}${row('Ім’я', 'long', [['false', 'Звичайне'], ['true', 'Довге']])}
    ${row('Екран', 'answer', [['ok', 'Дані'], ['wait', 'Завантаження'], ['fail', 'Помилка']])}${row('Пошук гравця', 'find', [['ok', 'Відповідає'], ['wait', 'Чекає'], ['fail', 'Помилка']])}</div>`;
}

// ------------------------------------------------------------------ events

function answerRequest(id, accept) {
  const r = state.incoming.find((x) => x.person.public_id === id);
  state.incoming = state.incoming.filter((x) => x !== r);
  if (accept) state.list = [{ person: { ...r.person, relation: 'friend' }, skill: 0.85, seed: 51, since: D.TODAY }, ...state.list];
  draw(true);
  say(accept ? 'Додано в друзі' : 'Запит прибрано');
  app.querySelector('h1')?.focus({ preventScroll: true });
}
function signIn_(who) { state.who = who; state.game = null; state.second = false; location.hash = who === 'guest' ? '#/' : '#/me/overview'; draw(); scrollTo(0, 0); }
document.addEventListener('click', (event) => {
  const button = event.target.closest('button, a');
  if (!button) return;
  const d = button.dataset;
  if (button === openButton) return top.classList.contains('nv-finding') ? closeFind(true) : openFind();
  if ('signOut' in d) return signIn_('guest');
  if ('signIn' in d) return signIn_('one');
  if ('linkGame' in d) return signIn_('one');
  if ('linkSecond' in d) { state.second = true; draw(true); return say('Акаунт додано'); }
  if (d.demo) {
    state[d.demo] = d.value === 'true' ? true : d.value === 'false' ? false : d.value;
    if (d.demo === 'who') state.second = false;
    if (d.demo === 'news') state.incoming = D.INCOMING.slice();
    draw();
    return app.querySelector(`[data-demo="${d.demo}"][data-value="${d.value}"]`)?.focus({ preventScroll: true });
  }
  if (d.accept || d.decline) return answerRequest(d.accept || d.decline, Boolean(d.accept));
  // The rows of friends.js carry their action and the number of the row.
  const row = button.closest('[data-friends-row]');
  if (row && button.closest('.me-acts') && button.tagName === 'BUTTON' && where.section === 'requests') return answerRequest(incoming()[Number(row.dataset.friendsRow)].person.public_id, button.classList.contains('gold'));
  if (row && button.closest('.me-acts') && button.tagName === 'BUTTON') return say('У макеті ця дія не виконується');
  if ('friendsRetry' in d) { state.answer = 'ok'; draw(); return app.querySelector('h1')?.focus({ preventScroll: true }); }
  if ('battle' in d) return say('Деталі бою відкриваються, як зараз');
  if (d.say) return say(d.say);
  const choice = [['days', 'days', Number], ['window', 'period', String], ['open', 'open', String]].find(([key]) => key in d);
  if (choice) { state[choice[1]] = choice[2](d[choice[0]]); draw(true); app.querySelector(`[data-${choice[0]}="${d[choice[0]]}"]`)?.focus({ preventScroll: true }); }
});
document.addEventListener('submit', (event) => { event.preventDefault(); if (event.target.matches('[data-sign-in]')) signIn_('one'); else say('У макеті нічого не надсилається'); });
document.addEventListener('keydown', (event) => {
  sectionKeys(event);
  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.target.closest('input, textarea, select')) { event.preventDefault(); openFind(); }
});
document.addEventListener('pointerdown', (event) => { if (!top.contains(event.target)) closeFind(); });
document.querySelector('.nv-skip').addEventListener('click', (event) => { event.preventDefault(); app.focus(); });
addEventListener('hashchange', (event) => {
  const left = new URL(event.oldURL).hash;
  if (left && !/^#\/(player|overall|battle)\//.test(left)) from = left;
  closeFind();
  closeMenu();
  // A visit to the bell reads what was new, as on the site.
  if (where.view === 'notifications') state.read = true;
  draw();
  scrollTo({ top: 0, behavior: 'instant' });
  // The new screen is announced by its heading; the focus stays on the link of the menu.
  document.title = `${app.querySelector('h1')?.textContent ?? 'TankPulse'} · TankPulse, прототип`;
});
addEventListener('resize', () => placeAgain());
const placeAgain = () => markTab(nav, where.tab, context());
draw();
