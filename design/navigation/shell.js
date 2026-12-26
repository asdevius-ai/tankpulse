// The parts that stand on every screen: which address opens which tab, the five tabs, the row of
// sections, the menu of the avatar and the search. The site would take this file almost as it is.
import { appear, avatar as nickAvatar, className, esc, icon, placeIndicator, play, pop, tankHtml } from '../../docs/js/ui.js';

// ------------------------------------------------------------------ the map of addresses

// key, title, short title, icon, address
export const TABS = [
  ['me', 'Мій профіль', 'Профіль', 'user', '#/me/overview'],
  ['ratings', 'Рейтинги', 'Рейтинги', 'trophy', '#/me/ratings'],
  ['friends', 'Друзі', 'Друзі', 'users', '#/me/friends'],
  ['tanks', 'Танки', 'Танки', 'tank', '#/marks'],
  ['mod', 'Мод', 'Мод', 'puzzle', '#/mods'],
];
export const SECTIONS = {
  me: [['overview', 'Огляд', '#/me/overview'], ['stats', 'Статистика', '#/me/stats'], ['battles', 'Бої', '#/me/battles']],
  ratings: [['friends', 'Друзі', '#/me/ratings'], ['all', 'Усі гравці', '#/me/ratings/all'], ['open', 'Без профілю', '#/ratings']],
  friends: [['list', 'Список', '#/me/friends'], ['requests', 'Запити', '#/me/friends/requests'], ['find', 'Знайти', '#/me/friends/find'], ['blocks', 'Заблоковані', '#/me/friends/blocks']],
  tanks: [['marks', 'Позначки', '#/marks'], ['mastery', '«Майстер»', '#/mastery'], ['pm', 'ЛБЗ', '#/pm'], ['tank', 'Довідка', '#/tank']],
  account: [['settings', 'Налаштування', '#/me/settings'], ['games', 'WG-акаунти', '#/me/games'], ['security', 'Безпека', '#/me/security']],
};
const PERSON = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Where an address leads: {tab, section, view, arg}, or {to} for an old address with a new home.
// `guest` is a person who has not signed in, `staff` has a role.
export function place(hash, { guest, staff }) {
  const [a = '', b = '', c = ''] = hash.replace(/^#\/?/, '').split('/');
  if (a === '') return guest ? { tab: 'ratings', view: 'open', home: true } : { to: '#/me/overview' };
  if (a === 'ratings') return { tab: 'ratings', section: 'open', view: 'open', home: guest };
  if (a === 'overall') return b ? { tab: 'ratings', view: 'player', player: 'overall', arg: b } : { to: '#/', find: true };
  if (a === 'player') return { tab: 'ratings', view: 'player', player: 'recorded', arg: b };
  if (a === 'battle') return { tab: 'ratings', view: 'battle', arg: b };
  if (a === 'services') return { to: '#/marks' };
  if (['marks', 'mastery', 'pm', 'tank'].includes(a)) return { tab: 'tanks', section: a, view: a, arg: b };
  if (a === 'mods') return { tab: 'mod', view: 'mods' };
  if (a === 'account') return { to: '#/me/security' };
  if (a !== 'me') return { view: ['auth', 'rules', 'invite', 'unsubscribe', 'suspended'].includes(a) ? a : 'missing', arg: b };
  const social = { friends: 'friends', ratings: 'ratings' }[b];
  if (['settings', 'games', 'security', 'notifications', 'moderation'].includes(b)) {
    if (guest) return { to: '#/auth/login' };
    if (b === 'moderation' && !staff) return { to: '#/me/overview' };
    return { tab: b === 'notifications' ? 'bell' : 'account', section: b, view: b, arg: c };
  }
  if (guest) return { tab: social ?? 'me', view: 'guest', arg: social ?? 'me' };
  if (b === 'ratings') return { tab: 'ratings', section: c === 'all' ? 'all' : 'friends', view: c === 'all' ? 'all' : 'board' };
  if (b === 'friends' && PERSON.test(c)) return { tab: 'friends', section: 'list', view: 'friend', arg: c };
  if (b === 'friends') return { tab: 'friends', section: ['requests', 'find', 'blocks'].includes(c) ? c : 'list', view: 'friends' };
  if (b === 'achievements') return { tab: 'me', section: 'overview', view: 'achievements', arg: c };
  return { tab: 'me', section: ['stats', 'battles'].includes(b) ? b : 'overview', view: ['stats', 'battles'].includes(b) ? b : 'overview', arg: c };
}

// ------------------------------------------------------------------ tabs and sections

const badge = (n, label) => `<span class="nv-count" role="img" aria-label="${label}: ${n}"${n ? '' : ' hidden'}>${n}</span>`;
export const tabsHtml = () => `<span class="ind" aria-hidden="true"></span>${TABS.map(([key, title, short, glyph, href]) =>
  `<a href="${href}" data-tab="${key}">${icon(glyph)}<span class="lg">${title}</span><span class="sm">${short}</span>${key === 'friends' ? badge(0, 'Чекають відповіді') : ''}</a>`).join('')}`;

export function markTab(nav, tab, { guest, waiting }) {
  for (const link of nav.querySelectorAll('a')) {
    const on = link.dataset.tab === tab;
    link.classList.toggle('on', on);
    if (on) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
    // The only rating a guest can see is the open one.
    if (link.dataset.tab === 'ratings') link.href = guest ? '#/ratings' : '#/me/ratings';
  }
  setCount(nav.querySelector('.nv-count'), waiting, 'Чекають відповіді');
  placeIndicator(nav);
}
export function setCount(node, n, label) {
  const before = node.textContent;
  node.hidden = !n;
  node.textContent = n > 99 ? '99+' : n;
  node.setAttribute('aria-label', `${label}: ${n}`);
  if (n && before !== '0' && before !== String(n)) play(node, pop, 350);
}

// One row under the header, in the same place of every tab. A guest has only the open rating.
export function sectionsHtml({ tab, section }, { guest, waiting }, game) {
  const list = SECTIONS[tab];
  if (!list || !section || (guest && !['tanks'].includes(tab))) return '';
  const label = tab === 'account' ? 'Розділи акаунта' : `Розділи вкладки «${TABS.find(([key]) => key === tab)[1]}»`;
  return `<div class="me-navigation nv-sections"><nav aria-label="${label}">${list.map(([key, title, href]) =>
    `<a href="${href}${tab === 'me' && game ? `/${game}` : ''}"${key === section ? ' aria-current="page"' : ''}><span>${title}</span>${key === 'requests' && waiting ? `<span class="me-incoming-count" role="img" aria-label="Чекають відповіді: ${waiting}">${waiting}</span>` : ''}</a>`).join('')}</nav></div>`;
}

// ------------------------------------------------------------------ the menu of the avatar

export function accountHtml({ name, avatar, cases, staff, section }) {
  const link = (href, glyph, text, key, extra = '') => `<a class="btn" href="${href}"${section === key ? ' aria-current="page"' : ''}>${icon(glyph)}<span>${text}</span>${extra}</a>`;
  return `<button type="button" class="auth-link nv-me" aria-expanded="false" aria-controls="nv-account" aria-label="Ваш акаунт: ${esc(name)}${cases ? `, справ модерації: ${cases}` : ''}">${avatar}<span class="nv-dot"${cases ? '' : ' hidden'}></span>${icon('next')}</button>
    <div class="nv-menu" id="nv-account" hidden><p><b>${esc(name)}</b></p>
      ${link('#/me/settings', 'gear', 'Налаштування', 'settings')}${link('#/me/games', 'link', 'WG-акаунти', 'games')}${link('#/me/security', 'shield', 'Безпека', 'security')}
      ${staff ? link('#/me/moderation', 'flag', 'Модерація', 'moderation', cases ? `<span class="count">${cases}</span>` : '') : ''}
      <hr>${link('#/rules', 'list', 'Правила', 'rules')}<button type="button" class="btn" data-sign-out>${icon('back')}<span>Вийти</span></button></div>`;
}
export function bindAccount(box) {
  const parts = () => [box.querySelector('.nv-me'), box.querySelector('.nv-menu')];
  const set = (open, back) => {
    const [button, menu] = parts();
    if (!button) return;
    menu.hidden = !open;
    button.setAttribute('aria-expanded', open);
    if (back) button.focus();
  };
  box.addEventListener('click', (event) => {
    if (event.target.closest('.nv-me')) set(parts()[1].hidden);
    else if (event.target.closest('.nv-menu a, .nv-menu button')) set(false);
  });
  document.addEventListener('pointerdown', (event) => { if (!box.contains(event.target)) set(false); });
  box.addEventListener('focusout', (event) => { if (event.relatedTarget && !box.contains(event.relatedTarget)) set(false); });
  box.addEventListener('keydown', (event) => {
    const [button, menu] = parts();
    if (event.key !== 'Escape' || !menu || menu.hidden) return;
    set(false, true);
    event.stopPropagation();
    void button;
  });
  return () => set(false);
}

// ------------------------------------------------------------------ the search

const plain = (text) => text.toLowerCase().replace(/[\s.\-_/()«»]/g, '');
// Cyrillic letters that people type for the same tank names.
const LATIN = { о: 'o', б: 'b', т: 't', е: 'e', а: 'a', с: 'c', і: 'i', м: 'm', л: 'l', п: 'p', р: 'r', к: 'k', у: 'u', в: 'v', г: 'g', д: 'd', н: 'n', и: 'y', ш: 'sh', ф: 'f', з: 'z', х: 'h', й: 'i', я: 'ya', ь: '', 'є': 'ie' };
const latin = (text) => [...text].map((ch) => LATIN[ch] ?? ch).join('');
export function findTanks(veh, value, most) {
  const ask = plain(value), other = latin(ask);
  if (ask.length < 2) return [];
  return Object.keys(veh).map((id) => [id, plain(veh[id].n), plain(veh[id].fn || '')])
    .filter(([, n, full]) => [ask, other].some((v) => n.includes(v) || full.includes(v) || latin(n).includes(v)))
    .sort((a, b) => (b[1] === ask) - (a[1] === ask) || (b[1].startsWith(ask) || latin(b[1]).startsWith(other)) - (a[1].startsWith(ask) || latin(a[1]).startsWith(other)) || veh[b[0]].t - veh[a[0]].t)
    .slice(0, most).map(([id]) => id);
}
// Wargaming gets only what can be a nick. A friend code is a secret (SOCIAL_API, D3): with hyphens or
// spaces it never is a nick, and twelve hex characters in a row are held back as well.
export const nickLike = (value) => /^[A-Za-z0-9_]{3,24}$/.test(value) && !codeLike(value);
export const codeLike = (value) => /^[0-9a-f]{12}$/i.test(value.replace(/[^\p{L}\p{N}]+/gu, '')) && /\d/.test(value);

let made = 0;
// `players(value)` asks Wargaming, `open(address)` goes there, `note` is the way to a friend code.
export function finder(box, { veh, players, open, signedIn, onClose = () => {} }) {
  const own = `nv-found-${++made}`;
  box.classList.add('search', 'nv-find');
  box.setAttribute('role', 'search');
  box.innerHTML = `<label class="field">${icon('search')}<input type="search" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="${own}" aria-label="Знайти гравця або танк" placeholder="Гравець або танк" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="40"><kbd class="hide-sm" aria-hidden="true">/</kbd></label>
    <div class="sugg" id="${own}" role="listbox" aria-label="Знайдене" hidden></div><p class="sr-only" role="status"></p>`;
  const input = box.querySelector('input'), list = box.querySelector('.sugg'), live = box.querySelector('[role=status]');
  let run = 0, timer, active = -1, tanks = [], found = [], asking = '', enter = false;
  const options = () => [...list.querySelectorAll('[role=option]')];
  const close = () => { list.hidden = true; active = -1; enter = false; input.setAttribute('aria-expanded', false); input.removeAttribute('aria-activedescendant'); };
  const mark = (index) => {
    active = index;
    options().forEach((node, i) => { node.classList.toggle('on', i === index); node.setAttribute('aria-selected', i === index); });
    const node = options()[index];
    if (node) { input.setAttribute('aria-activedescendant', node.id); node.scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
  };
  const go = (node) => { close(); input.value = ''; input.blur(); onClose(); open(node.dataset.to); };
  function draw() {
    const value = input.value.trim();
    const row = (to, html) => `<button type="button" role="option" aria-selected="false" tabindex="-1" data-to="${esc(to)}">${html}</button>`;
    const group = (title, inner) => `<div role="group" aria-label="${title}"><p class="nv-group" aria-hidden="true">${title}</p>${inner}</div>`;
    const message = (glyph, text) => `<p class="msg nv-msg">${icon(glyph)}<span>${text}</span></p>`;
    // Tanks are here at once and stand first, so an answer about players never moves them.
    const tankPart = tanks.length ? group('Танки', tanks.map((id) => row(`#/tank/${id}`, `${tankHtml(veh, id, false)}<span class="tag">${esc(className(veh[id].c))}</span>`)).join('')) : '';
    const people = codeLike(value) ? group('Друзі', row('#/me/friends/find', `<span class="r-ico" aria-hidden="true">${icon('users')}</span><span>Схоже на код друга. Відкрити «Знайти друга»</span>`))
      : asking === 'wait' ? group('Гравці EU', message('refresh', 'Шукаємо гравців…'))
        : asking === 'fail' ? group('Гравці EU', `${message('alert', 'Сервер Wargaming не відповів')}<button type="button" class="btn sm" data-again>${icon('refresh')}Спробувати ще раз</button>`)
          : found.length ? group('Гравці EU', found.map((p) => row(`#/overall/${p.account_id}`, `${nickAvatar(p.nickname, 'sm')}<span>${esc(p.nickname)}</span><span class="tag">Гравець</span>`)).join('')) : '';
    list.innerHTML = tankPart + people || message('search', value.length < 3 ? 'Для пошуку гравця потрібно щонайменше 3 знаки'
      : nickLike(value) ? 'Нікого й нічого не знайдено. Перевірте написання' : `Такого танка немає. Нік гравця складається з латинських букв, цифр і «_»${signedIn() ? '. Друга за іменем шукайте у «Друзі»' : ''}`);
    list.hidden = false;
    input.setAttribute('aria-expanded', true);
    options().forEach((node, i) => { node.id = `${own}-${i}`; });
    mark(active < options().length ? active : -1);
    const count = options().length;
    live.textContent = asking === 'wait' ? '' : asking === 'fail' ? 'Сервер Wargaming не відповів' : count ? `Знайдено: ${count}` : 'Нічого не знайдено';
    if (enter && asking !== 'wait') { enter = false; if (options()[0]) go(options()[0]); }
  }
  function ask() {
    const my = ++run, value = input.value.trim();
    clearTimeout(timer);
    found = [];
    enter = false;
    active = -1;
    if (value.length < 2) { asking = ''; return close(); }
    tanks = findTanks(veh, value, 4);
    asking = nickLike(value) ? 'wait' : '';
    draw();
    if (!asking) return;
    timer = setTimeout(async () => {
      try { found = (await players(value)).slice(0, 5); if (my === run) asking = ''; } catch { if (my === run) asking = 'fail'; }
      if (my === run && !list.hidden) draw();
    }, 280);
  }
  input.addEventListener('input', ask);
  input.addEventListener('focus', () => { if (input.value.trim().length > 1) ask(); });
  input.addEventListener('blur', (event) => { if (!box.contains(event.relatedTarget)) close(); });
  box.addEventListener('mousedown', (event) => { if (event.target.closest('.sugg')) event.preventDefault(); });
  box.addEventListener('click', (event) => {
    const option = event.target.closest('[role=option]');
    if (option) go(option);
    else if (event.target.closest('[data-again]')) { input.focus(); ask(); }
  });
  input.addEventListener('keydown', (event) => {
    const last = options().length - 1;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!list.hidden) return close();
      input.value = '';
      input.blur();
      return onClose(true);
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (list.hidden) return ask();
      const node = options()[Math.max(0, active)];
      if (node) go(node);
      else if (asking === 'wait') enter = true;
      return;
    }
    if (last < 0 || list.hidden || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    mark(event.key === 'ArrowDown' ? (active >= last ? 0 : active + 1) : active <= 0 ? last : active - 1);
  });
  return { focus: () => input.focus(), visible: () => input.offsetParent !== null };
}
export const motion = (node) => play(node, appear);
