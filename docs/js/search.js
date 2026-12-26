// One search for players and tanks (ADR-034), in the header and on the first page of a guest. Tanks are
// found in the browser. Wargaming gets only what can be a nick, never a friend code.
import { avatar, className, esc, icon, tankHtml } from './ui.js?v=my4dsgtw';

const plain = (text) => text.toLowerCase().replace(/[\s.\-_/()«»]/g, '');
// Cyrillic letters that people type for the same tank names.
const LATIN = { о: 'o', б: 'b', т: 't', е: 'e', а: 'a', с: 'c', і: 'i', м: 'm', л: 'l', п: 'p', р: 'r', к: 'k', у: 'u', в: 'v', г: 'g', д: 'd', н: 'n', и: 'y', ш: 'sh', ф: 'f', з: 'z', х: 'h', й: 'i', я: 'ya', ь: '', 'є': 'ie' };
const latin = (text) => [...text].map((ch) => LATIN[ch] ?? ch).join('');
export function findTanks(veh, value, most) {
  const ask = plain(value);
  if (ask.length < 2) return [];
  // Two letters are typed for two others each: «и» for Y and I, «с» for C and S («ИС-7»).
  const other = ask.replaceAll('и', 'i');
  const asked = [...new Set([ask, latin(ask), latin(other), latin(ask.replaceAll('с', 's')), latin(other.replaceAll('с', 's'))])];
  const starts = (name) => asked.some((v) => name.startsWith(v) || latin(name).startsWith(v));
  return Object.keys(veh).map((id) => [id, plain(veh[id].n), plain(veh[id].fn || '')])
    .filter(([, n, full]) => asked.some((v) => n.includes(v) || full.includes(v) || latin(n).includes(v)))
    .sort((a, b) => asked.includes(b[1]) - asked.includes(a[1]) || starts(b[1]) - starts(a[1]) || veh[b[0]].t - veh[a[0]].t)
    .slice(0, most).map(([id]) => id);
}
// Wargaming gets only what can be a nick. A friend code is a secret (SOCIAL_API, D3): with hyphens or
// spaces it never is a nick, and twelve hex characters in a row are held back as well.
export const nickLike = (value) => /^[A-Za-z0-9_]{3,24}$/.test(value) && !codeLike(value);
export const codeLike = (value) => /^[0-9a-f]{12}$/i.test(value.replace(/[^\p{L}\p{N}]+/gu, '')) && /\d/.test(value);

// The beginning of a code looks like a nick, and somebody types a code letter by letter. So a line of nothing
// but hex characters goes to Wargaming only when the person says so.
export const codeStart = (value) => /^[0-9a-f]+$/i.test(value);

let made = 0;
// `context`: tanks() is the reference, players(value) finds people by the beginning of a nick, open(address)
// goes there, signedIn() tells whether friends can be looked for and `remote` whether players() asks Wargaming.
function finder(box, { tanks: reference, players, open, signedIn, remote }, onClose = () => {}) {
  const own = `found-${++made}`;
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
  const go = (node) => {
    if ('ask' in node.dataset) { input.focus(); return ask(true); }
    close(); input.value = ''; input.blur(); onClose(); open(node.dataset.to);
  };
  function draw() {
    const veh = reference();
    const value = input.value.trim();
    const row = (to, html) => `<button type="button" role="option" aria-selected="false" tabindex="-1" data-to="${esc(to)}">${html}</button>`;
    const group = (title, inner) => `<div role="group" aria-label="${title}"><p class="nv-group" aria-hidden="true">${title}</p>${inner}</div>`;
    const message = (glyph, text) => `<p class="msg nv-msg">${icon(glyph)}<span>${text}</span></p>`;
    // Tanks are here at once and stand first, so an answer about players never moves them.
    const tankPart = tanks.length ? group('Танки', tanks.map((id) => row(`#/tank/${id}`, `${tankHtml(veh, id, false)}<span class="tag">${esc(className(veh[id].c))}</span>`)).join('')) : '';
    const people = codeLike(value) && signedIn() ? group('Друзі', row('#/me/friends/find', `<span class="r-ico" aria-hidden="true">${icon('users')}</span><span>Схоже на код друга. Відкрити «Знайти друга»</span>`))
      : asking === 'held' ? group('Гравці EU', `<button type="button" role="option" aria-selected="false" tabindex="-1" data-ask><span class="r-ico" aria-hidden="true">${icon('search')}</span><span>Шукати гравця «${esc(value)}»</span></button>`)
      : asking === 'wait' ? group('Гравці EU', message('refresh', 'Шукаємо гравців…'))
        : asking === 'fail' ? group('Гравці EU', `${message('alert', 'Сервер Wargaming не відповів')}<button type="button" class="btn sm" data-again>${icon('refresh')}Спробувати ще раз</button>`)
          : found.length ? group('Гравці EU', found.map((p) => row(p.to, `${avatar(p.nickname, 'sm')}<span>${esc(p.nickname)}</span><span class="tag">${p.recorded ? 'Бої записуються' : 'Гравець'}</span>`)).join('')) : '';
    list.innerHTML = tankPart + people || message('search', value.length < 3 ? 'Для пошуку гравця потрібно щонайменше 3 знаки'
      : nickLike(value) ? 'Нікого й нічого не знайдено. Перевірте написання' : `Такого танка немає. Нік гравця складається з латинських букв, цифр і «_»${signedIn() ? '. Людину з TankPulse шукайте у «Друзі» → «Знайти»' : ''}`);
    list.hidden = false;
    input.setAttribute('aria-expanded', true);
    options().forEach((node, i) => { node.id = `${own}-${i}`; });
    mark(active < options().length ? active : -1);
    const count = options().length;
    live.textContent = asking === 'wait' ? '' : asking === 'fail' ? 'Сервер Wargaming не відповів' : count ? `Знайдено: ${count}` : 'Нічого не знайдено';
    if (enter && asking !== 'wait') { enter = false; if (options()[0]) go(options()[0]); }
  }
  function ask(sure = false) {
    const my = ++run, value = input.value.trim();
    clearTimeout(timer);
    found = [];
    enter = false;
    active = -1;
    if (value.length < 2) { asking = ''; return close(); }
    tanks = findTanks(reference(), value, 4);
    asking = !nickLike(value) ? '' : remote && codeStart(value) && !sure ? 'held' : 'wait';
    draw();
    if (asking !== 'wait') return;
    timer = setTimeout(async () => {
      try { found = (await players(value)).slice(0, 5); if (my === run) asking = ''; } catch { if (my === run) asking = 'fail'; }
      if (my === run && !list.hidden) draw();
    }, 280);
  }
  input.addEventListener('input', () => ask());
  input.addEventListener('focus', () => { if (input.value.trim().length > 1) ask(); });
  box.addEventListener('focusout', (event) => { if (!box.contains(event.relatedTarget)) close(); });
  box.addEventListener('mousedown', (event) => { if (event.target.closest('.sugg')) event.preventDefault(); });
  box.addEventListener('click', (event) => {
    const option = event.target.closest('[role=option]');
    if (option) go(option);
    else if (event.target.closest('[data-again]')) { input.focus(); ask(true); }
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
  return {
    close,
    focus: () => input.focus(),
    visible: () => input.offsetParent !== null,
    // What is typed moves to the search that takes the place of this one.
    give() {
      const typed = { value: input.value, focused: document.activeElement === input };
      input.value = '';
      close();
      return typed;
    },
    take({ value, focused }) {
      input.value = value;
      if (focused) input.focus();
    },
  };
}

// The search of the header. On a narrow window it opens over the header by its button and has an arrow back.
// A page with a search of its own hides this one. Returns { open, close, place(box) }.
export function setupSearch(top, context) {
  const button = Object.assign(document.createElement('button'), { type: 'button', className: 'auth-link nv-open-find' });
  const box = Object.assign(document.createElement('div'), { id: 'find' });
  top.querySelector('.top-in').append(box, button);
  const paint = (on) => {
    top.classList.toggle('nv-finding', on);
    button.setAttribute('aria-expanded', on);
    button.setAttribute('aria-label', on ? 'Закрити пошук' : 'Знайти гравця або танк');
    button.innerHTML = icon(on ? 'back' : 'search');
  };
  const close = (back) => {
    bar.close();
    here?.close();
    if (!top.classList.contains('nv-finding')) return;
    paint(false);
    if (back) button.focus();
  };
  const bar = finder(box, context, close);
  let here = null;
  const open = () => {
    if (here?.visible()) return here.focus();
    if (!bar.visible()) paint(true);
    bar.focus();
  };
  paint(false);
  button.addEventListener('click', () => (top.classList.contains('nv-finding') ? close(true) : open()));
  document.addEventListener('pointerdown', (event) => { if (!event.target.closest('.top, .nv-find')) close(); });
  const clear = () => {
    bar.give();
    here?.give();
  };
  return { open, close, clear, place(target) {
    here = target ? finder(target, context) : null;
    if (!here) return;
    const typed = bar.give();
    close();
    here.take(typed);
  } };
}
