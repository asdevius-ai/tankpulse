import { INVITE_CODE, call, send } from './auth.js?v=my3rasp4';
import { openReport, reportsOn } from './report.js?v=my3rasp4';
import { appear, ease, esc, fmtDate, icon, play, pop, reduced } from './ui.js?v=my3rasp4';

const tabs = [['friends', 'Друзі'], ['requests', 'Запити'], ['find', 'Знайти'], ['blocks', 'Заблоковані']];
const labels = {
  accept: 'Прийняти', decline: 'Відхилити', cancel: 'Скасувати', remove: 'Видалити',
  block: 'Заблокувати', unblock: 'Розблокувати', send: 'Надіслати запит', report: 'Поскаржитись',
};
const cardTitles = { friends: 'Список друзів', requests: 'Запити', blocks: 'Заблоковані профілі' };
const directions = [['incoming', 'Вхідні'], ['outgoing', 'Вихідні']];
const emptyLists = {
  friends: ['Поки немає друзів', 'Поділіться кодом або знайдіть профіль'],
  incoming: ['Немає вхідних запитів'], outgoing: ['Немає вихідних запитів'], blocks: ['Немає заблокованих профілів'],
};
const unavailable = 'Не вдалося виконати запит';
const lostSettings = 'Не вдалося підтвердити зміну налаштувань пошуку. Відкрийте «Друзі» і перевірте.';
const emptySearch = 'Нікого не знайдено або профіль не приймає запити';
export const tooMany = ['Забагато запитів.', 'Спробуйте за хвилину. Якщо не допоможе, денний обсяг перегляду вичерпано, він оновиться опівночі за UTC.'];
const errors = {
  login_required: 'Увійдіть знову, щоб продовжити', rate_limited: 'Забагато спроб. Спробуйте пізніше',
  profile_name_required: 'Задайте ім’я профілю в налаштуваннях', friend_limit: 'Ви досягли ліміту друзів',
  outgoing_limit: 'Ви досягли ліміту вихідних запитів', block_limit: 'Ви досягли ліміту заблокованих профілів',
};
export const statuses = {
  accept: 'Додано в друзі', decline: 'Запит прибрано', cancel: 'Запит скасовано', remove: 'Видалено з друзів',
  block: 'Профіль заблоковано', unblock: 'Профіль розблоковано',
};

export const lostRelation = 'Не вдалося підтвердити зміну в друзях. Відкрийте «Друзі» і перевірте.';

// Requests of a section about other people. An ended session leads to the sign-in page. Those with
// `lost` are changes that go on when the section is left, see send(); the others end with it.
export const apiFor = (signal, live) => async (path, method = 'GET', body, lost) => {
  try {
    if (lost) return await send('/api/me/' + path, { method, body, live, lost });
    return await call('/api/me/' + path, { method, body, signal, withCsrf: method !== 'GET' });
  } catch (error) {
    if (error.message === 'login_required' && live()) location.hash = '#/auth/login';
    throw error;
  }
};

function empty(title, detail = '', action = '') {
  return `<div class="me-empty">${icon('users')}<b>${title}</b>${detail ? `<p>${detail}</p>` : ''}${action}</div>`;
}

export function loading(text) {
  return `<div class="me-loading" role="status"><span class="sr-only">${text}</span>${'<div class="sk" aria-hidden="true"></div>'.repeat(3)}</div>`;
}

export function failure(title, retry = '') {
  return `<div class="me-error">${icon('alert')}<div><p role="alert">${title}</p>${retry ? `<button class="btn sm" type="button" data-friends-retry="${retry}">${icon('refresh')}Спробувати ще раз</button>` : ''}</div></div>`;
}

export function errorMessage(error) {
  // A sanction on requests (Phase 11): until when, and where the rules are.
  if (error?.message === 'social_restricted') {
    return `Нові запити в друзі й запрошення вам недоступні ${error.until ? `до ${esc(fmtDate(error.until))}` : 'без обмеження строку.'} <a href="#/rules">Правила</a>`;
  }
  if (error?.message === 'profile_name_required') {
    return `<a href="#/me/settings">${errors.profile_name_required}</a>`;
  }
  return errors[error?.message] || unavailable;
}

const actions = {
  none: ['send', [], ['block']], incoming: ['accept', ['decline'], ['block']], outgoing: ['cancel', [], ['block']],
  friend: [null, [], ['remove', 'block']], blocked: ['unblock', [], []], self: [null, [], []],
};
// Messengers turn hyphens into dashes and add invisible characters; the API ignores only hyphens and spaces.
const separators = /[^\p{L}\p{N}]+/gu;
const bareCode = (value) => value.replace(separators, '');
// Twelve hex characters with a separator anywhere are a code: it is a secret and must not be searched
// as a name. Without a separator, or with letters only outside groups of four, it may be a real name.
function looksLikeCode(value) {
  const code = bareCode(value);
  if (code === value || !/^[0-9a-f]{12}$/i.test(code)) return false;
  return /\d/.test(code) || value.split(separators).filter(Boolean).every((group) => group.length === 4);
}
const relationText = { self: 'Ваш профіль', friend: 'У друзях', incoming: 'Запит до вас', outgoing: 'Очікує відповіді', blocked: 'Заблоковано вами' };
const buttonTone = { accept: ' gold', send: ' gold', remove: ' danger-t', block: ' danger-t', report: ' danger-t' };
// Where «Поскаржитись» stands in the menu of a person.
const REPORTABLE = ['friend', 'incoming', 'blocked'];
export const destructive = { remove: 'Видалити з друзів?', block: 'Заблокувати профіль?' };

// `invite` is the code of an invitation link: the request then also says that the person came by it.
export function requestFor(action, id, invite) {
  const request = `friend-requests/${id}`;
  if (action === 'send') return ['friend-requests', 'POST', invite ? { to: id, invite } : { to: id }];
  if (action === 'accept' || action === 'decline') return [`${request}/${action}`, 'POST', {}];
  if (action === 'cancel') return [request, 'DELETE'];
  if (action === 'remove') return [`friends/${id}`, 'DELETE'];
  if (action === 'block') return [`blocks/${id}`, 'PUT', {}];
  return [`blocks/${id}`, 'DELETE'];
}

// What the answer to an action means for the page: a notice with the new relation, or a problem.
export function outcomeOf(action, result, error) {
  if (!error) return { relation: result.relation || 'none', notice: action === 'send' ? (result.relation === 'friend' ? statuses.accept : 'Запит надіслано') : statuses[action] };
  if (error.message === 'not_pending') {
    // One neutral phrase: the reason (cancelled, declined, blocked, inactive) is never told apart.
    return { relation: error.relation || 'none', notice: action === 'accept' && error.relation === 'friend' ? statuses.accept : 'Запит уже неактуальний' };
  }
  // `unsure`: only the answer may be lost.
  return { code: error.message, unsure: error.message === 'unavailable', problem: action === 'accept' && error.message === 'request_unavailable' ? 'Зараз не вдалося прийняти' : errorMessage(error) };
}

// The relations that each action itself gives. After a lost answer only one of them says it was done:
// any other means that something else happened meanwhile.
const GIVEN = { send: ['outgoing', 'friend'], accept: ['friend'], decline: ['none'], cancel: ['none'], remove: ['none'], block: ['blocked'] };
export const doneBy = (action, relation) => (action === 'unblock' ? relation !== 'blocked' : Boolean(GIVEN[action]?.includes(relation)));

// The relation with one person as the lists tell it: there is no reading of one person.
async function relationWith(api, publicId) {
  const lists = [['blocks', 'blocks', 'blocked'], ['friends', 'friends', 'friend'],
    ['friend-requests?direction=incoming', 'requests', 'incoming'], ['friend-requests?direction=outgoing', 'requests', 'outgoing']];
  const found = await Promise.all(lists.map(async ([path, key]) => (await api(path))[key].some(({ person }) => person.public_id === publicId)));
  return lists[found.indexOf(true)]?.[2] ?? 'none';
}

// The person has left what is shown after a lost answer. `shown` is the problem that was drawn then: it
// gives way to the notice only if the action was really done, and only if nothing has replaced it.
export async function settleGone(api, action, publicId, shown, feedback) {
  let relation;
  try {
    relation = await relationWith(api, publicId);
  } catch {
    return;
  }
  if (!doneBy(action, relation) || !shown?.isConnected) return;
  shown.remove();
  announce(feedback, outcomeOf(action, { relation }).notice);
}

// A report is no change of the relation, so it has a mark of its own: see openReport.
export const actionButton = (action, name) => `<button class="btn sm${buttonTone[action] || ''}" type="button" ${action === 'report' ? 'data-report-open' : `data-friends-action="${action}"`} aria-label="${labels[action]} — ${esc(name)}">${labels[action]}</button>`;
export const menuHtml = (list, name) => `<details class="me-menu" name="friends-more"><summary class="btn sm" aria-label="Інші дії — ${esc(name)}">${icon('dots')}</summary><div>${list.map((action) => actionButton(action, name)).join('')}</div></details>`;

// Asks in place of the buttons; a click on them carries data-friends-confirm or data-friends-back.
export function askInPlace(group, action, name) {
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', `${destructive[action]} ${name}`);
  group.innerHTML = `<p>${destructive[action]}</p><button class="btn sm danger" data-friends-confirm="${action}">Підтвердити</button><button class="btn sm" data-friends-back>Назад</button>`;
  play(group, appear, 200);
  group.querySelector('[data-friends-confirm]').focus();
}

// Arrows, Home and End among the tabs of a section: the index to go to, or undefined.
export const nextTab = (key, index, count) => ({
  ArrowLeft: (index + count - 1) % count, ArrowRight: (index + 1) % count, Home: 0, End: count - 1,
}[key]);

// One action on a person, as every section does it: the request and what its answer means.
export function actOn(api, action, id, invite) {
  const [path, method, body] = requestFor(action, id, invite);
  return api(path, method, body, lostRelation).then((result) => outcomeOf(action, result), (error) => outcomeOf(action, null, error));
}

// The buttons of a person; `listed` rows have no menu.
export function actsHtml(relation, name, view, hint = '') {
  const [main, secondary, menu] = actions[relation] || actions.self;
  const more = reportsOn() && REPORTABLE.includes(relation) ? ['report', ...menu] : menu;
  return `${hint || (main ? actionButton(main, name) : '')}${secondary.map((action) => actionButton(action, name)).join('')}${more.length && view !== 'listed' ? menuHtml(more, name) : ''}`;
}

// A click among the buttons of a row: asks first, takes the question back or runs the action.
export function rowClick(event, button, name, restore, run) {
  const data = button.dataset;
  if ('friendsBack' in data) return restore();
  const action = data.friendsAction || data.friendsConfirm;
  // The second click of a double click may land on what has just taken the place of the first target.
  if (!action || event.detail > 1) return;
  if (destructive[action] && !data.friendsConfirm) return askInPlace(button.closest('.me-acts'), action, name);
  run(action);
}

// Puts the buttons of a row back after a question or a failure, from a fresh drawing of its list.
export function restoreActs(panel, index, html) {
  const row = panel.querySelector(`[data-friends-row="${index}"]`);
  const markup = document.createElement('template');
  markup.innerHTML = html;
  const replacement = markup.content.querySelector(`[data-friends-row="${index}"]`);
  if (!row || !replacement) return;
  row.replaceWith(replacement);
  play(replacement.querySelector('.me-acts'), appear, 200);
  (replacement.querySelector('summary') || replacement.querySelector('button') || replacement).focus();
}

export function announce(box, text = '') {
  box.textContent = '';
  // Lets the entrance of a repeated message start again.
  if (text) void box.offsetWidth;
  box.textContent = text;
}

// The list is already redrawn without the person: this is only a picture of the row, out of reach
// of the pointer, the keyboard and screen readers.
function leave(panel, row, top) {
  const ghost = document.createElement('div');
  ghost.className = 'friends-ghost';
  ghost.inert = true;
  ghost.setAttribute('aria-hidden', 'true');
  ghost.style.top = `${top}px`;
  row.querySelector('a.me-who')?.removeAttribute('href');
  ghost.append(row.querySelector('.ava, .r-ico'), row.querySelector('.me-who'));
  panel.append(ghost);
  const drop = () => ghost.remove();
  ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(24px)' }], { duration: 240, easing: ease, fill: 'forwards' })
    .finished.then(drop, drop);
}

// Redraws a list and animates only the difference: new rows come in, missing ones leave, the rest
// slide to their new places. `drawn` are the keys of the rows on screen, null when there is no list;
// `panel` is positioned and holds the leaving rows.
export function moveRows(panel, target, drawn, keys, draw) {
  const place = (row) => row.getBoundingClientRect().top - panel.getBoundingClientRect().top;
  const before = new Map();
  if (drawn && !reduced()) {
    target.querySelectorAll('[data-friends-row]').forEach((row, index) => before.set(drawn[index], { row, top: place(row) }));
  }
  draw();
  if (!keys.length && (!drawn || drawn.length)) play(target.firstElementChild, appear, 280, drawn?.length ? 120 : 0);
  let entered = 0;
  target.querySelectorAll('[data-friends-row]').forEach((row, index) => {
    const known = before.get(keys[index]);
    before.delete(keys[index]);
    if (!known) return play(row, appear, 280, Math.min(entered++, 8) * 35);
    const shift = known.top - place(row);
    if (Math.abs(shift) > 1) play(row, [{ transform: `translateY(${shift}px)` }, { transform: 'none' }]);
  });
  [...before.values()].slice(0, 3).forEach(({ row, top }) => leave(panel, row, top));
}

// The keys of a section. A held Enter goes on clicking whatever gets the focus: it must not answer the
// question that it has just opened, nor send a form again and again.
export function sectionKeys(event) {
  if (event.key === 'Enter' && event.repeat && event.target.closest('button, summary, input')) return event.preventDefault();
  const menu = event.key === 'Escape' && event.target.closest('.me-menu[open]');
  if (!menu) return;
  menu.open = false;
  menu.querySelector('summary').focus();
}

export function cardName(person, blockedList) {
  return blockedList ? 'Заблокований профіль' : person.name || 'Профіль без імені';
}

// view: a tab of the section, 'search', or 'listed' for the friends of a friend, who have no menu.
export function renderRows(rows, view, profile, renderAvatar) {
  return `<ul class="rows">${rows.map(({ person, since, requested_at }, index) => {
    const blockedList = view === 'blocks';
    const name = cardName(person, blockedList);
    const [main] = actions[person.relation] || actions.self;
    const hint = main === 'send' && !profile.display_name ? `<a href="#/me/settings">${errors.profile_name_required}</a>` : '';
    const when = since ? fmtDate(since) : requested_at ? fmtDate(requested_at) : '';
    const note = view === 'friends' && when ? `Друзі з ${when}` : view === 'outgoing' ? 'Очікує відповіді'
      : view === 'incoming' && when ? `Запит від ${when}` : blockedList && when ? `Заблоковано ${when}` : when || relationText[person.relation] || '';
    const avatar = blockedList ? `<span class="r-ico" aria-hidden="true">${icon('user')}</span>` : renderAvatar(person);
    const text = `<b>${esc(name)}</b>${note ? `<p class="muted small">${esc(note)}</p>` : ''}`;
    const who = person.relation === 'friend' ? `<a class="me-who" href="${friendHref(person)}">${text}</a>` : `<div class="me-who">${text}</div>`;
    const acts = actsHtml(person.relation, name, view, hint);
    return `<li class="friends-person" data-friends-row="${index}" tabindex="-1">${avatar}${who}${acts || view !== 'listed' ? `<div class="me-acts">${acts}</div>` : ''}</li>`;
  }).join('')}</ul>`;
}

export const friendHref = (person) => `#/me/friends/${encodeURIComponent(person.public_id)}`;

function renderList(view, direction, summary) {
  const extra = view === 'requests' ? `<div class="me-seg" role="group" aria-label="Напрямок запитів">${directions.map(([key, label]) =>
    `<button type="button" class="${key === direction ? 'on' : ''}" data-friends-direction="${key}" aria-pressed="${key === direction}">${label}${summary ? ` (${summary[key]})` : ''}</button>`).join('')}</div>`
    : '<span class="count" data-friends-total hidden></span>';
  return `<div class="me-panel"><div class="me-sec"><h2>${cardTitles[view]}</h2>${extra}</div><div data-friends-list></div></div>`;
}

const inviteTitle = (joined = 0) => `<div class="me-sec"><h2 id="invite-title">Запросити в TankPulse</h2>${joined ? `<span class="tag">Прийшли за запрошенням: ${Number(joined)}</span>` : ''}</div>`;
const inviteNote = (name, text, setting) => `<p class="me-note">${icon(name)}<span>${text} <button class="link-b" type="button" data-invite-setting="${setting}">Змінити</button></span></p>`;
// The link leads to the invitation page of this very site.
const inviteUrl = (code) => `${location.origin}${location.pathname}#/invite/${code}`;

// Offered only while the server sends letters and the link works: it would refuse otherwise.
const inviteMail = (draft) => `<form class="me-form" data-invite-mail><label class="me-lab" for="invite-mail">Запросити листом</label>
      <div class="me-join"><input id="invite-mail" type="text" inputmode="email" autocapitalize="none" spellcheck="false" placeholder="name@example.com" autocomplete="off" required maxlength="254" value="${esc(draft)}" data-invite-email><button class="btn" type="submit" data-invite-send>Надіслати</button></div>
      <p class="muted small">У листі буде ваше посилання, без вашого імені. До 5 листів на добу. Адресу не зберігаємо</p></form>`;

// The card «Запросити в TankPulse»; `asking` is the change waiting for a yes, '' when none is, `draft`
// the address being typed.
function renderInvite({ link, state, joined, mail }, asking, draft) {
  const code = INVITE_CODE.test(link?.code) ? link.code : null;
  const stands = {
    hidden: [code ? 'Посилання зараз не діє' : 'Посилання не діятиме', 'у «Соціальній приватності» для «Хто може знайти мене» вибрано «Ніхто».', 'discoverability'],
    no_requests: [code ? 'Посилання відкривається, але запит за ним не надіслати' : 'За посиланням запит не надіслати', 'у «Соціальній приватності» для «Хто може надсилати запити» вибрано «Ніхто».', 'request-policy'],
  }[state];
  const notice = stands ? inviteNote('alert', `${stands[0]}: ${stands[1]}`, stands[2]) : '';
  const intro = '<p class="muted small">Хто відкриє посилання й увійде, побачить ваше ім’я й аватар і зможе надіслати вам запит у друзі. До входу видно лише, що запрошує гравець TankPulse</p>';
  const letters = mail !== 'ready' ? '<p class="muted small">Листів-запрошень поки не надсилаємо. Передайте посилання самі</p>'
    : code && !stands ? inviteMail(draft) : '';
  if (!code) {
    return `${inviteTitle(joined)}${notice}${intro}
      <div class="me-acts"><button class="btn gold" type="button" data-invite-do="create">${icon('link')}Створити посилання</button></div>${letters}`;
  }
  const acts = asking ? `<p>${asking === 'off' ? 'Старе посилання перестане діяти назавжди.' : 'Старе посилання одразу перестане діяти.'}</p>
      <button class="btn danger" type="button" data-invite-do="${asking}">Підтвердити</button><button class="btn" type="button" data-invite-ask="">Назад</button>`
    : `<button class="btn" type="button" data-invite-ask="new">${icon('refresh')}Нове посилання</button><button class="btn danger-t" type="button" data-invite-ask="off">Вимкнути</button>`;
  return `${inviteTitle(joined)}${notice}
    <div class="me-form"><label class="me-lab" for="invite-link">Ваше посилання</label>
      <div class="me-join"><input id="invite-link" type="text" readonly value="${esc(inviteUrl(code))}" data-invite-link><button class="btn" type="button" data-invite-copy>${icon('copy')}Копіювати</button></div></div>
    ${intro}<div class="me-acts" data-invite-acts>${acts}</div>${letters}`;
}

function renderSearch() {
  return `<div class="me-two friends-find">
    <section class="me-stack" aria-label="Пошук і запрошення">
    <section class="me-panel" aria-labelledby="friends-search-title">
      <div class="me-sec"><h2 id="friends-search-title">Знайти профіль</h2></div>
      <form class="me-form" data-friends-search="name">
        <label class="me-lab" for="friends-name">Повне ім’я профілю</label>
        <div class="me-join"><input id="friends-name" required minlength="2" maxlength="64" autocomplete="off" aria-describedby="friends-search-hint">
          <button class="btn">Шукати за іменем</button></div>
        <p id="friends-search-hint" class="muted small">Пошук за точним іменем серед тих, хто його увімкнув</p>
      </form>
      <form class="me-form" data-friends-search="code">
        <label class="me-lab" for="friends-code">Код друга</label>
        <div class="me-join"><input id="friends-code" required maxlength="64" placeholder="XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false">
          <button class="btn">Шукати за кодом</button></div>
      </form>
      <div data-friends-results></div>
    </section>
    <section class="me-panel" aria-labelledby="invite-title" data-invite></section>
    </section>
    <section class="me-stack" aria-label="Код друга й соціальна приватність" data-friends-settings></section>
  </div>`;
}

function renderCode(code, rotating = false) {
  return `<div class="me-sec"><h2>Ваш код друга</h2></div><code data-friends-own-code>${esc(code)}</code>
    <div class="me-acts">
      ${rotating ? '<p>Старий код одразу стане недійсним.</p><button class="btn danger" data-friends-rotate="confirm">Підтвердити</button><button class="btn" data-friends-rotate="back">Назад</button>'
        : `<button class="btn" data-friends-copy>${icon('copy')}Копіювати</button><button class="btn" data-friends-rotate="ask">${icon('refresh')}Новий код</button>`}
    </div>
    <p class="me-note">${icon('eye')}<span>Коли вас можна знайти, інші бачать ваше ім’я й аватар навіть у приватному профілі</span></p>`;
}

function renderSettings(settings) {
  const options = (values, selected) => values.map(([value, label]) => `<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`).join('');
  return `<div class="me-panel" data-friends-code>${renderCode(settings.friend_code)}</div>
    <form class="me-panel" data-friends-privacy aria-labelledby="friends-privacy-title">
      <div class="me-sec"><h2 id="friends-privacy-title">Соціальна приватність</h2></div>
      <div class="me-form"><label class="me-lab" for="friends-discoverability">Хто може знайти мене</label>
        <select id="friends-discoverability" name="discoverability" aria-describedby="friends-discoverability-hint">${options([['hidden', 'Ніхто'], ['code', 'Лише за кодом'], ['search', 'За кодом та іменем']], settings.discoverability)}</select>
        <p id="friends-discoverability-hint" class="muted small">«Ніхто» також прибирає вас зі списків, які ваші друзі показують своїм друзям</p></div>
      <div class="me-form"><label class="me-lab" for="friends-request-policy">Хто може надсилати запити</label>
        <select id="friends-request-policy" name="request_policy">${options([['everyone', 'Усі'], ['nobody', 'Ніхто']], settings.request_policy)}</select></div>
      <div class="me-form-foot"><button class="btn gold">Зберегти</button></div>
    </form>`;
}

export function viewFriends(root, { profile, signal, onSocialChange, renderAvatar, reveal }) {
  root.innerHTML = `<section class="me-stack me-touch friends-panel" aria-labelledby="friends-heading">
    <div class="me-panel"><div class="me-sec"><h2 id="friends-heading" tabindex="-1">Друзі</h2><button class="btn gold" data-friends-go="find">${icon('search')}Знайти друга</button></div>
      <div class="me-seg me-tabs" role="tablist" aria-label="Розділи друзів">
        ${tabs.map(([key, title]) => `<button id="friends-tab-${key}" type="button" role="tab" aria-controls="friends-tab-panel" data-friends-tab="${key}">${title}${key === 'friends' || key === 'requests' ? ' <span class="count" hidden></span>' : ''}</button>`).join('')}
      </div></div>
    <div id="friends-tab-panel" class="me-stack" role="tabpanel"></div>
    <p class="me-feedback friends-feedback" role="status"></p><div class="me-alert" data-friends-alert></div>
  </section>`;
  const shell = root.querySelector('.friends-panel');
  const panel = root.querySelector('#friends-tab-panel');
  const tabButtons = [...root.querySelectorAll('[data-friends-tab]')];
  const feedback = root.querySelector('.friends-feedback');
  const alert = root.querySelector('[data-friends-alert]');
  let active = 'friends';
  let direction = 'incoming';
  let rows = [];
  // The list on screen in the order of its rows, null while there is a skeleton or an error instead.
  let drawn = null;
  let opened = false;
  let copied;
  let summary = null;
  let settings = null;
  let search = null;
  let invite = null;
  let asking = '';
  let mailDraft = '';
  let inviteVersion = 0;
  let busy = false;
  let viewVersion = 0;
  let summaryVersion = 0;
  let summaryOld = false;

  const live = () => !signal?.aborted && panel.isConnected;
  const api = apiFor(signal, live);
  const interacting = () => Boolean(panel.querySelector('[data-friends-confirm], .me-menu[open]'));
  const section = () => active === 'requests' ? direction : active;
  const focus = (selector) => {
    const element = root.querySelector(selector);
    element?.focus();
    return document.activeElement === element;
  };
  const status = (text = '') => announce(feedback, text);
  const problem = (error) => { alert.innerHTML = error ? failure(errorMessage(error)) : ''; };

  function updateTabs() {
    tabButtons.forEach((button) => {
      const key = button.dataset.friendsTab;
      const selected = key === active;
      button.setAttribute('aria-selected', selected);
      button.classList.toggle('on', selected);
      button.tabIndex = selected ? 0 : -1;
      const counter = button.querySelector('.count');
      if (!counter) return;
      const incoming = key === 'requests';
      const count = incoming ? summary?.incoming : summary?.friends;
      const text = String(count ?? '');
      const changed = counter.textContent && text && counter.textContent !== text;
      counter.hidden = count == null || (incoming && !count);
      counter.textContent = text;
      if (changed) play(counter, pop, 350);
      if (count != null) counter.setAttribute('aria-label', `${incoming ? 'Вхідних запитів' : 'Друзів'}: ${count}`);
    });
    panel.setAttribute('aria-labelledby', 'friends-tab-' + active);
    const find = root.querySelector('[data-friends-go]');
    find.classList.toggle('gold', active === 'friends');
    find.style.visibility = active === 'find' ? 'hidden' : '';
  }

  async function loadSummary(afterMutation = false) {
    const version = ++summaryVersion;
    // Stays until an answer comes: a reading on focus may take the place of the one after the change.
    summaryOld ||= afterMutation;
    try {
      const value = await onSocialChange?.({ afterMutation });
      // Without an answer after a change the numbers on screen are old: better none.
      if (!live() || (!value && !summaryOld) || version !== summaryVersion) return;
      if (value) summaryOld = false;
      summary = value ?? null;
      updateTabs();
      panel.querySelectorAll('[data-friends-direction]').forEach((button) => {
        const key = button.dataset.friendsDirection;
        button.textContent = `${Object.fromEntries(directions)[key]}${summary ? ` (${summary[key]})` : ''}`;
      });
    } catch {
      // The list remains usable when its independent summary read fails.
    }
  }

  // Panels of the section rise once, like in the other tabs; later contents come in with one short move.
  function mount(html) {
    drawn = null;
    panel.innerHTML = html;
    if (opened) play(panel.firstElementChild, appear);
    else reveal(root);
    opened = true;
  }

  const keysOf = (list) => list.map(({ person }) => person.public_id);

  function showRows(target, list, view) {
    const shown = drawn && keysOf(drawn);
    drawn = list;
    moveRows(panel, target, shown, keysOf(list), () => drawRows(target, list, view));
  }

  function drawRows(target, list, view) {
    if (list.length) {
      target.innerHTML = renderRows(list, view, profile, renderAvatar);
    } else if (view === 'search') {
      target.innerHTML = empty(emptySearch);
    } else {
      target.innerHTML = empty(...emptyLists[view], ...(view === 'friends' ? ['<button class="btn" data-friends-go="find">Знайти друга</button>'] : []));
    }
    const total = panel.querySelector('[data-friends-total]');
    if (!total) return;
    const changed = !total.hidden && total.textContent !== String(list.length);
    total.hidden = !list.length;
    total.textContent = list.length;
    if (changed) play(total, pop, 350);
  }

  async function loadList({ quiet = false, focusIndex } = {}) {
    const view = section();
    const version = ++viewVersion;
    const target = panel.querySelector('[data-friends-list]');
    if (!target) return;
    if (!quiet) {
      drawn = null;
      target.innerHTML = loading('Завантажуємо список…');
    }
    const requests = view === 'incoming' || view === 'outgoing';
    // A background refresh never redraws a row the user is acting on.
    const yields = () => quiet && focusIndex == null && (busy || interacting());
    try {
      const result = await api(requests ? `friend-requests?direction=${view}` : view);
      if (!live() || version !== viewVersion || view !== section() || yields()) return;
      const fresh = result[requests ? 'requests' : view];
      if (quiet && focusIndex == null && drawn && JSON.stringify(fresh) === JSON.stringify(drawn)) return;
      const selectedRow = document.activeElement?.closest('[data-friends-row]');
      const focusedIndex = selectedRow?.dataset.friendsRow;
      const focusedId = focusedIndex != null ? rows[Number(focusedIndex)]?.person.public_id : null;
      rows = fresh;
      showRows(target, rows, view);
      const nextIndex = focusIndex ?? (focusedId == null ? null : rows.findIndex(({ person }) => person.public_id === focusedId));
      if (nextIndex != null) focus(`[data-friends-row="${nextIndex}"]`) || focus('#friends-heading');
    } catch {
      if (!live() || version !== viewVersion || view !== section() || yields()) return;
      const changed = !quiet || drawn;
      rows = [];
      drawn = null;
      target.innerHTML = failure('Не вдалося завантажити список', 'list');
      if (changed) play(target.firstElementChild, appear);
      if (focusIndex != null) focus('[data-friends-retry="list"]');
    }
  }

  async function loadSettings(retry = false) {
    const target = panel.querySelector('[data-friends-settings]');
    if (!target) return;
    target.innerHTML = `<div class="me-panel">${loading('Завантажуємо налаштування…')}</div>`;
    try {
      const value = await api('social/settings');
      if (!live() || !target.isConnected) return;
      settings = value;
      target.innerHTML = renderSettings(settings);
      [...target.children].forEach((card, index) => play(card, appear, 280, index * 55));
    } catch {
      if (live() && target.isConnected) target.innerHTML = `<div class="me-panel">${failure('Не вдалося завантажити налаштування', 'settings')}</div>`;
    }
    if (retry && live() && target.isConnected) focus('[data-friends-settings] button');
  }

  function drawInvite() {
    const target = panel.querySelector('[data-invite]');
    const held = target.contains(document.activeElement) && document.activeElement.closest('button, input');
    const again = held && ['data-invite-do', 'data-invite-ask', 'data-invite-copy', 'data-invite-link', 'data-invite-setting', 'data-invite-email', 'data-invite-send']
      .find((name) => held.hasAttribute(name));
    target.innerHTML = renderInvite(invite, asking, mailDraft);
    if (again && focus(`[data-invite] [${again}="${held.getAttribute(again)}"]`) && again === 'data-invite-email') {
      document.activeElement.setSelectionRange(mailDraft.length, mailDraft.length);
    }
  }

  // `quiet` keeps what is on the screen until a different answer has come, and on a failure.
  async function loadInvite({ quiet = false, retry = false } = {}) {
    const target = panel.querySelector('[data-invite]');
    if (!target) return;
    const version = ++inviteVersion;
    const current = () => live() && target.isConnected && version === inviteVersion;
    if (!quiet) {
      invite = null;
      asking = '';
      mailDraft = '';
      target.innerHTML = `${inviteTitle()}${loading('Завантажуємо запрошення…')}`;
    }
    try {
      const value = await api('invites');
      if (!current() || (quiet && (busy || JSON.stringify(value) === JSON.stringify(invite)))) return;
      invite = value;
      drawInvite();
      if (!quiet) play(target.lastElementChild, appear);
    } catch {
      if (!current() || (quiet && invite)) return;
      target.innerHTML = `${inviteTitle()}${failure('Не вдалося завантажити запрошення', 'invite')}`;
    }
    if (retry && current()) focus('[data-invite] button');
  }

  // Creates, replaces or switches off the link. A lost answer is checked with what the server has now.
  async function changeLink(kind) {
    const before = invite.link?.code;
    const off = kind === 'off';
    problem();
    status();
    inviteVersion++;
    setBusy(true);
    try {
      let link = null;
      try {
        link = (await api('invites/link', off ? 'DELETE' : 'POST', off ? undefined : {}, 'Не вдалося підтвердити зміну посилання-запрошення. Відкрийте «Друзі» і перевірте.')).link ?? null;
      } catch (error) {
        if (!live() || error.message !== 'unavailable') throw error;
        const now = await api('invites').catch(() => null);
        // Neither answer: the link on screen may be dead, so it is no longer offered for copying.
        if (!now) {
          invite = null;
          return;
        }
        // Whatever came of this change, the block shows what the server has.
        invite = now;
        if (!(off ? !now.link : now.link && now.link.code !== before)) throw error;
        link = now.link;
      }
      if (!live()) return;
      invite = { ...invite, link };
      status(!link ? 'Посилання вимкнено' : kind === 'create' ? 'Посилання створено' : 'Посилання замінено');
    } catch (error) {
      if (live()) problem(error);
    } finally {
      if (live()) {
        setBusy(false);
        asking = '';
        if (invite) {
          drawInvite();
          play(panel.querySelector('[data-invite] .me-acts'), appear, 200);
        } else {
          panel.querySelector('[data-invite]').innerHTML = `${inviteTitle()}${failure('Не вдалося підтвердити зміну посилання', 'invite')}`;
        }
        focus(`[data-invite] [data-invite-ask="${kind}"]`) || focus('[data-invite-copy]') || focus('[data-invite] button');
      }
    }
  }

  // The answer says nothing about the address: whether a letter goes is decided after it.
  async function sendInvitation() {
    const email = panel.querySelector('[data-invite-email]').value.trim();
    if (!email) return;
    problem();
    status();
    setBusy(true);
    let stale = false;
    try {
      await api('invites/mail', 'POST', { email }, 'Не вдалося підтвердити запрошення листом. Спробуйте ще раз у «Друзях».');
      if (!live()) return;
      mailDraft = '';
      status('Прийнято. Якщо цій адресі зараз можна написати, ми надішлемо лист');
    } catch (error) {
      if (!live()) return;
      const why = {
        rate_limited: 'Забагато листів. Можна надіслати до 5 на добу, спробуйте пізніше', invalid_email: 'Перевірте адресу пошти',
        link_required: 'Ваше посилання зараз не діє, листа не надіслано', email_unavailable: 'Листів-запрошень поки не надсилаємо',
        // The server may have taken it: a repeat counts into the limit again.
        unavailable: 'Не вдалося підтвердити, чи прийнято запрошення. Повторна спроба теж лічиться в ліміт 5 листів на добу',
      }[error.message];
      alert.innerHTML = failure(why || errorMessage(error));
      stale = ['link_required', 'email_unavailable'].includes(error.message);
    }
    setBusy(false);
    const input = panel.querySelector('[data-invite-email]');
    if (!input) return;
    input.value = mailDraft;
    input.focus();
    // What the block offers no longer holds.
    if (stale) void loadInvite({ quiet: true });
  }

  function ask(kind) {
    const before = asking;
    asking = kind;
    drawInvite();
    play(panel.querySelector('[data-invite-acts]'), appear, 200);
    focus(kind ? `[data-invite] [data-invite-do="${kind}"]` : `[data-invite] [data-invite-ask="${before}"]`);
  }

  function select(key, focusTab = false) {
    if (busy) return;
    active = key;
    ++viewVersion;
    updateTabs();
    status();
    problem();
    rows = [];
    if (focusTab) focus('#friends-tab-' + active);
    if (key === 'find') {
      search = null;
      mount(renderSearch());
      void loadSettings();
      void loadInvite();
    } else {
      mount(renderList(active, direction, summary));
      void loadList();
    }
  }

  // Everything that ignores clicks while busy is disabled, tabs included: nothing may look live and do nothing.
  function setBusy(value) {
    busy = value;
    root.querySelectorAll('.friends-panel :is(button, input, select)')
      .forEach((control) => { control.disabled = value; });
  }

  async function performSearch(kind, value, retry = false) {
    const target = panel.querySelector('[data-friends-results]');
    const reroute = kind === 'code' ? 'people/lookup' : 'people/search?' + new URLSearchParams({ q: value });
    const csrf = kind === 'code';
    search = { kind, value };
    rows = [];
    drawn = null;
    problem();
    status();
    target.innerHTML = loading('Шукаємо профіль…');
    setBusy(true);
    try {
      const result = await api(reroute, csrf ? 'POST' : 'GET', csrf ? { code: value } : undefined);
      if (!live()) return;
      rows = csrf ? [{ person: result.person }] : result.people.map(person => ({ person }));
      showRows(target, rows, 'search');
      status(`Знайдено профілів: ${rows.length}`);
    } catch (error) {
      if (!live()) return;
      if (csrf && error.message === 'not_found') {
        showRows(target, rows, 'search');
        status('Знайдено профілів: 0');
      } else if (error.message === 'bad_request') {
        target.innerHTML = failure(csrf ? 'Перевірте формат коду друга' : 'Введіть щонайменше два символи імені');
      } else {
        target.innerHTML = failure(errorMessage(error), 'search');
      }
    } finally {
      if (live()) {
        setBusy(false);
        if (retry) focus('[data-friends-retry="search"]') || focus(`[data-friends-search="${kind}"] input`);
        else focus(`[data-friends-search="${kind}"] button`);
      }
    }
  }

  function paintSearch(index, relation) {
    const person = rows[index]?.person;
    if (!person) return;
    rows[index] = { person: { ...person, relation } };
    showRows(panel.querySelector('[data-friends-results]'), rows, 'search');
    play(panel.querySelector(`[data-friends-row="${index}"] .me-acts`), appear);
    focus(`[data-friends-row="${index}"]`);
  }

  async function changeRelation(action, index) {
    const card = rows[index]?.person;
    if (!card) return;
    const id = encodeURIComponent(card.public_id);
    const fromFind = active === 'find';
    const actionFocus = `[data-friends-row="${index}"]`;
    problem();
    status();
    ++viewVersion;
    setBusy(true);
    const outcome = await actOn(api, action, id);
    if (!live()) return;
    if (outcome.problem) {
      alert.innerHTML = failure(outcome.problem);
      const shown = alert.firstElementChild;
      setBusy(false);
      if (destructive[action]) restoreRow(index);
      else focus(`${actionFocus} [data-friends-action="${action}"]`) || focus(actionFocus);
      if (outcome.unsure && !fromFind) {
        void loadSummary(true);
        await loadList({ quiet: true });
        // The list no longer has the person: done, or something else happened meanwhile.
        if (live() && !busy && drawn && !rows.some(({ person }) => person.public_id === card.public_id)) await settleGone(api, action, card.public_id, shown, feedback);
      }
      return;
    }
    if (fromFind) paintSearch(index, outcome.relation);
    status(outcome.notice);
    // Counters refresh on their own: the section must not stay locked while they load.
    void loadSummary(true);
    try {
      if (!fromFind) await loadList({ quiet: true, focusIndex: index });
    } finally {
      if (live()) setBusy(false);
    }
  }

  function report(button, index) {
    const { person } = rows[index];
    const id = person.public_id;
    openReport({
      from: button, api, live, to: id, name: active === 'blocks' ? '' : person.name || '',
      // The list may have been read again under the dialog, so the row is found by the person.
      block: person.relation === 'blocked' ? undefined : () => {
        const now = rows.findIndex((row) => row.person.public_id === id);
        const acts = panel.querySelector(`[data-friends-row="${now}"] .me-acts`);
        if (busy || !acts) return status('Список змінився. Заблокувати можна в меню людини');
        askInPlace(acts, 'block', cardName(rows[now].person));
      },
      say: (text, failed) => (failed ? (alert.innerHTML = failure(text)) : status(text)),
      fallback: () => root.querySelector('#friends-heading'),
    });
  }

  const restoreRow = (index) => restoreActs(panel, index, renderRows(rows, active === 'find' ? 'search' : section(), profile, renderAvatar));

  async function saveSettings(form) {
    problem();
    status();
    const body = Object.fromEntries(new FormData(form));
    setBusy(true);
    try {
      const result = await api('social/settings', 'PATCH', body, lostSettings).catch(async (error) => {
        // The answer may have been lost: what the server has now decides.
        const now = live() && error.message === 'unavailable' && await api('social/settings').catch(() => null);
        if (now && Object.entries(body).every(([key, value]) => now[key] === value)) return now;
        throw error;
      });
      if (!live()) return;
      settings = result;
      status('Налаштування збережено');
    } catch (error) {
      if (live()) problem(error);
    } finally {
      if (live()) {
        setBusy(false);
        focus('[data-friends-privacy] button');
        // What these settings mean for the link is said beside them.
        void loadInvite({ quiet: true });
      }
    }
  }

  function showRotation(rotating) {
    panel.querySelector('[data-friends-code]').innerHTML = renderCode(settings.friend_code, rotating);
    play(panel.querySelector('[data-friends-code] .me-acts'), appear, 200);
    focus(`[data-friends-rotate="${rotating ? 'confirm' : 'ask'}"]`);
  }

  async function rotateCode() {
    problem();
    status();
    setBusy(true);
    let renewed = false;
    try {
      const result = await api('social/friend-code/rotate', 'POST', {}, 'Не вдалося підтвердити новий код друга. Відкрийте «Друзі» і перевірте.').catch(async (error) => {
        const now = live() && error.message === 'unavailable' && await api('social/settings').catch(() => null);
        if (now && now.friend_code !== settings.friend_code) return now;
        throw error;
      });
      if (!live()) return;
      settings.friend_code = result.friend_code;
      renewed = true;
      status('Код оновлено');
    } catch (error) {
      if (live()) problem(error);
    } finally {
      if (live()) {
        setBusy(false);
        showRotation(false);
        if (renewed) play(panel.querySelector('[data-friends-own-code]'), appear, 400);
      }
    }
  }

  function copy(text, said, failed, button) {
    problem();
    status();
    void Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => {
      if (!live()) return;
      status(said);
      confirmCopy(button);
    }).catch(() => { if (live()) alert.innerHTML = failure(failed); });
  }

  // The words are in the status message; the button answers with a tick for a moment.
  function confirmCopy(button) {
    const show = (name) => { button.querySelector('.ico').outerHTML = icon(name); };
    clearTimeout(copied);
    show('check');
    button.classList.add('friends-copied');
    play(button.querySelector('.ico'), pop, 350);
    copied = setTimeout(() => {
      show('copy');
      button.classList.remove('friends-copied');
    }, 1600);
  }

  function onClick(event) {
    const trigger = event.target.closest('button');
    if (!trigger || busy) return;
    const data = trigger.dataset;
    const next = data.friendsTab || data.friendsGo;
    if (next) {
      if (next !== active) select(next, true);
      return;
    }
    if (data.friendsDirection) {
      if (direction === data.friendsDirection) return;
      direction = data.friendsDirection;
      rows = [];
      status();
      problem();
      panel.querySelectorAll('[data-friends-direction]').forEach((button) => {
        const selected = button.dataset.friendsDirection === direction;
        button.classList.toggle('on', selected);
        button.setAttribute('aria-pressed', selected);
      });
      void loadList();
      focus(`[data-friends-direction="${direction}"]`);
      return;
    }
    if (data.friendsRetry === 'list') return void loadList({ focusIndex: 0 });
    if (data.friendsRetry === 'settings') return void loadSettings(true);
    if (data.friendsRetry === 'search' && search) return void performSearch(search.kind, search.value, true);
    if ('friendsCopy' in data) return copy(settings.friend_code, 'Код скопійовано', 'Не вдалося скопіювати код', trigger);
    if (data.friendsRetry === 'invite') return void loadInvite({ retry: true });
    if ('inviteCopy' in data) return copy(inviteUrl(invite.link.code), 'Посилання скопійовано', 'Не вдалося скопіювати посилання', trigger);
    if (data.inviteSetting) return void focus(`#friends-${data.inviteSetting}`);
    // The second click of a double click may land on what has just taken the place of the first target.
    if ('inviteAsk' in data) return event.detail > 1 ? undefined : ask(data.inviteAsk);
    if (data.inviteDo) return event.detail > 1 ? undefined : void changeLink(data.inviteDo);
    if (data.friendsRotate === 'ask' || data.friendsRotate === 'back') return showRotation(data.friendsRotate === 'ask');
    if (data.friendsRotate === 'confirm') return void rotateCode();
    const row = trigger.closest('[data-friends-row]');
    if (!row) return;
    const index = Number(row.dataset.friendsRow);
    if ('reportOpen' in data) return report(trigger, index);
    rowClick(event, trigger, cardName(rows[index].person, active === 'blocks'), () => restoreRow(index), (action) => void changeRelation(action, index));
  }

  function onSubmit(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.target;
    if (form.matches('[data-friends-privacy]')) return void saveSettings(form);
    if (form.matches('[data-invite-mail]')) return void sendInvitation();
    if (!form.dataset.friendsSearch) return;
    const input = form.querySelector('input');
    const value = input.value.trim();
    // A friend code typed into the name field must not end up in a URL.
    const kind = looksLikeCode(value) ? 'code' : form.dataset.friendsSearch;
    if (kind === 'code') input.value = '';
    void performSearch(kind, kind === 'code' ? bareCode(value) : value);
  }

  shell.addEventListener('click', onClick);
  shell.addEventListener('submit', onSubmit);
  shell.addEventListener('input', ({ target }) => {
    if (target.matches('[data-invite-email]')) mailDraft = target.value;
  });
  shell.addEventListener('keydown', sectionKeys);
  root.querySelector('.me-tabs').addEventListener('keydown', (event) => {
    const index = tabButtons.indexOf(event.target);
    if (index < 0 || busy) return;
    const next = nextTab(event.key, index, tabs.length);
    if (next == null) return;
    event.preventDefault();
    select(tabs[next][0], true);
  });
  const refresh = async () => {
    if (!live() || busy) return;
    await Promise.all([loadSummary(), active === 'find' ? loadInvite({ quiet: true }) : interacting() ? undefined : loadList({ quiet: true })]);
  };
  root.refreshFriends = refresh;
  signal?.addEventListener('abort', () => {
    if (root.refreshFriends === refresh) delete root.refreshFriends;
  }, { once: true });
  select('friends');
  void loadSummary();
}
