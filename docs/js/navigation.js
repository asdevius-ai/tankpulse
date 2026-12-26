// The menu of the site (ADR-034): which address opens which tab, the five tabs, the row of sections under
// the header and the menu of the avatar. Nothing here asks the server; the numbers come from auth.js.
import { esc, icon, placeIndicator } from './ui.js?v=my4dsgtw';

// key, title, short title, icon, address
const TABS = [
  ['me', 'Мій профіль', 'Профіль', 'user', '#/me/overview'],
  ['ratings', 'Рейтинги', 'Рейтинги', 'trophy', '#/me/ratings'],
  ['friends', 'Друзі', 'Друзі', 'users', '#/me/friends'],
  ['tanks', 'Танки', 'Танки', 'tank', '#/marks'],
  ['mod', 'Мод', 'Мод', 'puzzle', '#/mods'],
];
const SECTIONS = {
  me: [['overview', 'Огляд', '#/me/overview'], ['stats', 'Статистика', '#/me/stats'], ['battles', 'Бої', '#/me/battles']],
  ratings: [['friends', 'Друзі', '#/me/ratings'], ['all', 'Усі гравці', '#/me/ratings/all'], ['open', 'Інші гравці', '#/ratings']],
  friends: [['friends', 'Список', '#/me/friends'], ['requests', 'Запити', '#/me/friends/requests'], ['find', 'Знайти', '#/me/friends/find'],
    ['blocks', 'Заблоковані', '#/me/friends/blocks']],
  tanks: [['marks', 'Позначки', '#/marks'], ['mastery', '«Майстер»', '#/mastery'], ['pm', 'ЛБЗ', '#/pm'], ['tank', 'Довідка', '#/tank']],
  account: [['settings', 'Налаштування', '#/me/settings'], ['games', 'WG-акаунти', '#/me/games'], ['security', 'Безпека', '#/me/security']],
};
const TITLES = { notifications: 'Сповіщення', moderation: 'Модерація', achievements: 'Нагороди' };
const PAGES = { auth: 'Вхід', rules: 'Правила', invite: 'Запрошення', unsubscribe: 'Листи', suspended: '' }; // a block is not told to the history of the browser
// Pages of Player Center that a guest is sent to sign in for. The other ones tell what a profile gives.
const CLOSED = ['settings', 'games', 'security', 'notifications', 'moderation'];

// Where an address leads: { view, tab, section, page, arg }, or { to } for an address with a new home.
// `page` is a page of Player Center (profile.js). `auth`: the server has a sign-in at all, `guest`: it has
// one and nobody is signed in. Neither `guest` nor `signedIn`: the check of the session has failed.
export function place(hash, { guest, signedIn }) {
  const [a = '', b = '', c = ''] = hash.replace(/^#?\/?/, '').split('/');
  const open = !signedIn;
  if (a === 'ratings') return { view: 'open', tab: 'ratings', section: 'open', home: open };
  if (a === 'player' && b) return { view: 'player', tab: 'ratings', arg: b };
  if (a === 'overall') return b ? { view: 'overall', tab: 'ratings', arg: b } : { to: '#/', find: true };
  if (a === 'battle' && b) return { view: 'battle', tab: 'ratings', arg: b, arena: c };
  if (a === 'services') return { to: '#/marks' };
  if (SECTIONS.tanks.some(([key]) => key === a)) return { view: a, tab: 'tanks', section: a, arg: b };
  if (a === 'mods') return { view: 'mods', tab: 'mod' };
  if (a === 'account') return { to: '#/me/security' };
  if (Object.hasOwn(PAGES, a)) return { view: a, arg: b, more: c };
  if (a !== 'me') return open ? { view: 'open', tab: 'ratings', section: 'open', home: true } : { to: '#/me/overview' };
  const page = ['stats', 'battles', 'friends', 'ratings', 'achievements', ...CLOSED].includes(b) ? b : 'overview';
  if (CLOSED.includes(page)) return guest ? { to: '#/auth/login' } : { view: 'me', tab: page === 'notifications' ? 'bell' : 'account', section: page, page, arg: c };
  const tab = Object.hasOwn(SECTIONS, page) ? page : 'me';
  if (guest) return { view: 'guest', tab };
  if (page === 'ratings') return { view: 'me', tab, section: c === 'all' ? 'all' : 'friends', page };
  if (page !== 'friends') return { view: 'me', tab, section: page === 'achievements' ? 'overview' : page, page, arg: c };
  // Digits are the game of an old address.
  const own = SECTIONS.friends.some(([key]) => key === c) || /^\d+$/.test(c);
  return { view: 'me', tab, section: SECTIONS.friends.some(([key]) => key === c) ? c : 'friends', page, person: own ? '' : c };
}

export function titleOf({ view, tab, section, page, home }) {
  const name = PAGES[view] ?? TITLES[page] ?? (home ? '' : SECTIONS[tab]?.find(([key]) => key === section)?.[1]);
  const place = TABS.find(([key]) => key === tab)?.[1];
  const parts = home || view === 'player' || view === 'overall' || view === 'battle' ? [] : [...new Set([name, tab === 'me' || view === 'guest' || !name ? place : null, tab === 'ratings' || tab === 'friends' ? place : null])].filter(Boolean);
  return parts.length ? `${parts.join(' · ')} · TankPulse` : 'TankPulse — статистика World of Tanks';
}
export const pageTitle = (page) => TITLES[page] ?? [...SECTIONS.account, ...SECTIONS.me].find(([key]) => key === page)?.[1] ?? TABS.find(([key]) => key === page)?.[1];

// ------------------------------------------------------------------ tabs and sections

// Without a sign-in on the server there is no profile and there are no friends to show.
export function drawTabs(nav, { auth }) {
  nav.innerHTML = `<span class="ind" aria-hidden="true"></span>${TABS.filter(([key]) => auth || !['me', 'friends'].includes(key)).map(([key, title, short, glyph, href]) =>
    `<a href="${href}" data-tab="${key}">${icon(glyph)}<span class="lg">${title}</span><span class="sm">${short}</span>${key === 'friends' ? '<b class="nv-count" data-incoming-requests="count" role="img" hidden></b>' : ''}</a>`).join('')}`;
}

export function markTab(nav, { tab }, { auth, guest }) {
  for (const link of nav.querySelectorAll('a')) {
    const on = link.dataset.tab === tab;
    link.classList.toggle('on', on);
    if (on) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
    // The only rating a guest can see is the open one, and it is the first page of a guest.
    if (link.dataset.tab === 'ratings') link.href = guest || !auth ? '#/' : '#/me/ratings';
  }
  placeIndicator(nav);
}

// One row in the same place of every tab. It stays while the sections of one tab change, so a link that was
// pressed keeps the focus. `recorded`: the battles of the player on screen are recorded here.
export function drawSections(box, { view, tab, section, page, arg }, { auth, guest, recorded }) {
  const player = view === 'player' || view === 'overall';
  const list = player ? (recorded || view === 'player' ? [['overall', 'За весь час', `#/overall/${arg}`], ['player', 'Записані бої', `#/player/${arg}`]] : null)
    : view === 'battle' || page === 'moderation' || (tab !== 'tanks' && (guest || !auth)) ? null : SECTIONS[tab];
  if (!list) return box.replaceChildren();
  // The game chosen in the address goes along to the other sections of the profile.
  const game = tab === 'me' && /^\d+$/.test(arg ?? '') ? '/' + arg : '';
  const key = player ? 'player' : tab;
  if (box.firstElementChild?.dataset.of !== key) {
    const label = player ? 'Статистика гравця' : tab === 'account' ? 'Розділи акаунта' : `Розділи вкладки «${TABS.find(([k]) => k === tab)[1]}»`;
    box.innerHTML = `<div class="me-navigation nv-sections" data-of="${key}"><nav aria-label="${label}">${list.map(([k, title]) =>
      `<a data-section-link="${k}"><span>${title}</span>${k === 'requests' ? '<span class="me-incoming-count" data-incoming-requests="count" role="img" hidden></span>' : ''}</a>`).join('')}</nav></div>`;
  }
  for (const [k, , href] of list) {
    const link = box.querySelector(`[data-section-link="${k}"]`);
    link.href = href + game;
    if (k === (player ? view : section)) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

// ------------------------------------------------------------------ the menu of the avatar

const item = (href, glyph, text, key) => `<a class="btn" href="${href}" data-account-link="${key}">${icon(glyph)}<span>${text}</span></a>`;
const STAFF = `<a class="btn" id="staff-link" href="#/me/moderation" data-account-link="moderation">${icon('flag')}<span>Модерація</span><b class="count" hidden></b></a>`;
export const accountHtml = `<button type="button" class="auth-link nv-me" id="account" aria-expanded="false" aria-controls="account-menu"><span class="nv-ava"></span><span class="nv-dot" hidden></span>${icon('next')}</button>
  <div class="nv-menu" id="account-menu" hidden><p><b data-account-name></b></p>
    ${item('#/me/settings', 'gear', 'Налаштування', 'settings')}${item('#/me/games', 'link', 'WG-акаунти', 'games')}${item('#/me/security', 'shield', 'Безпека', 'security')}

    <hr>${item('#/rules', 'list', 'Правила', 'rules')}<button type="button" class="btn" data-sign-out>${icon('back')}<span>Вийти</span></button></div>`;

// `person`: { name, avatar } with the avatar drawn already, null while it is not known. `cases`: what waits
// for a decision of somebody with a role, null without one.
export function paintAccount(box, { person, cases, hash }) {
  const button = box.querySelector('.nv-me');
  if (!button) return;
  const name = person?.name || 'Профіль без імені';
  const shown = person ? person.avatar : icon('user');
  const picture = button.querySelector('.nv-ava');
  if (picture.shown !== shown) picture.innerHTML = picture.shown = shown;
  button.setAttribute('aria-label', `Ваш акаунт${person ? `: ${name}` : ''}${cases ? `, справ модерації: ${cases}` : ''}`);
  button.querySelector('.nv-dot').hidden = !cases;
  box.querySelector('[data-account-name]').textContent = person ? name : 'Ваш акаунт';
  // The line exists for a role only.
  let staff = box.querySelector('#staff-link');
  if (cases === null) staff?.remove();
  else if (!staff) {
    box.querySelector('.nv-menu hr').insertAdjacentHTML('beforebegin', STAFF);
    staff = box.querySelector('#staff-link');
  }
  const [, a = '', b = ''] = hash.split('/');
  const current = a === 'me' ? b : a;
  let inside = false;
  for (const link of box.querySelectorAll('[data-account-link]')) {
    const on = link.dataset.accountLink === current;
    if (on) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
    inside ||= on && a === 'me';
  }
  button.classList.toggle('on', inside);
  if (cases === null) return;
  if (cases) staff.setAttribute('aria-label', `Модерація, чекають рішення: ${cases}`);
  else staff.removeAttribute('aria-label');
  const number = staff.querySelector('b');
  number.hidden = !cases;
  number.textContent = cases > 99 ? '99+' : String(cases ?? '');
}

// Opens and closes the menu inside `box`, whatever is drawn there later.
export function bindAccount(box, signOut) {
  const set = (open, back) => {
    const button = box.querySelector('.nv-me');
    if (!button) return;
    box.querySelector('.nv-menu').hidden = !open;
    button.setAttribute('aria-expanded', open);
    if (back) button.focus();
  };
  box.addEventListener('click', (event) => {
    if (event.target.closest('.nv-me')) return set(box.querySelector('.nv-menu').hidden);
    if (!event.target.closest('.nv-menu :is(a, button)')) return;
    set(false, true);
    if (event.target.closest('[data-sign-out]')) void signOut();
  });
  document.addEventListener('pointerdown', (event) => { if (!box.contains(event.target)) set(false); });
  box.addEventListener('focusout', (event) => { if (event.relatedTarget && !box.contains(event.relatedTarget)) set(false); });
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || box.querySelector('.nv-menu')?.hidden !== false) return;
    event.stopPropagation();
    set(false, true);
  });
}

// ------------------------------------------------------------------ what a guest sees instead of a profile

const INVITATION = {
  me: ['Ваші бої та статистика', [['battles', 'Кожен бій окремо', 'Танк, результат, шкода й WN8 одразу після гри'], ['chart', 'WN8 у часі', 'Сьогодні, 7, 30 і 90 днів, за кожним танком'],
    ['trophy', 'Рівень і нагороди', 'За зіграні бої']]],
  friends: ['Грайте разом із друзями', [['users', 'Свої люди поруч', 'Додайте друга за іменем, кодом або посиланням'], ['chart', 'Порівняння', 'Ваші показники й показники друга поруч'],
    ['lock', 'Приватність', 'Ви вирішуєте, що бачать друзі']]],
  ratings: ['Рейтинг друзів і всіх гравців', [['trophy', 'Місце серед друзів', 'За WN8, вінрейтом, шкодою чи боями'], ['users', 'Усі гравці TankPulse', 'Участь лише за вашою згодою']]],
};
export function guestHtml(tab) {
  const [heading, rows] = INVITATION[tab];
  return `<div class="me-stack"><section class="me-panel rise"><div class="me-sec"><h1 class="nv-h">${esc(heading)}</h1></div>
    <ul class="rows">${rows.map(([glyph, title, text]) => `<li><span class="r-ico" aria-hidden="true">${icon(glyph)}</span><div class="me-who"><b>${title}</b><p class="muted small">${text}</p></div></li>`).join('')}</ul>
    <div class="nv-start"><a class="btn gold" href="#/auth/login">${icon('user')}Увійти</a><a class="btn" href="#/">Подивитись рейтинг без входу</a></div>
    <p class="muted small">Вхід через Wargaming, Google або пошту. Пароль від гри TankPulse не бачить.</p></section></div>`;
}
