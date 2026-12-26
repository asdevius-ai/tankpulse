// The page of an invitation link at #/invite/<code> (Phase 08.4). Before a sign-in it is the same for
// every code and asks the server nothing about it; the code waits in the tab, see keepInvite in auth.js.
// After a sign-in the card, its buttons and their answers are those of friends.js.
// The code never goes into a title, an error text or a log.
import {
  INVITE_CODE, adoptSession, authConfig, authPage, bindProviders, call, dropInvite, keepInvite, providerButtons,
  refreshSocialSummary, send, wgNameNote,
} from './auth.js?v=my3uqjon';
import {
  actOn, actionButton, announce, cardName, doneBy, errorMessage, failure, friendHref, loading, menuHtml, outcomeOf, rowClick,
  sectionKeys,
} from './friends.js?v=my3uqjon';
import { avatar, reveal } from './profile.js?v=my3uqjon';
import { appear, emptyHtml, esc, icon, play } from './ui.js?v=my3uqjon';

const NOTES = { self: 'Ваш профіль', friend: 'У друзях', incoming: 'Запит до вас', outgoing: 'Очікує відповіді', blocked: 'Заблоковано вами' };
const NOT_NEW = 'Приєднатися за запрошенням можуть лише нові гравці, тому запит не надіслано. Спробуйте звичайний запит у друзі.';
const LOST = 'Не вдалося підтвердити зміну в друзях. Відкрийте запрошення ще раз і перевірте.';

const note = (name, html) => `<p class="me-note">${icon(name)}<span>${html}</span></p>`;
const button = (action, text, gold = false) => `<button class="btn${gold ? ' gold' : ''}" type="button" data-friends-action="${action}">${text}</button>`;

function guestPage(root, code) {
  const kept = keepInvite(code);
  root.className = '';
  delete root.dataset.section;
  // The session may have ended while the page was hidden.
  root.style.visibility = '';
  root.inert = false;
  const password = '<a href="#/auth/login">Увійдіть</a> так само, як завжди.';
  root.innerHTML = authPage('Запрошення до TankPulse', `<section class="auth-touch"><p>Гравець TankPulse запрошує вас.</p>
    <p class="muted">TankPulse записує бої World of Tanks (EU), рахує WN8 і показує рейтинг друзів. Хто запрошує, побачите після входу.</p>
    ${providerButtons('login')}${wgNameNote()}
    <p class="muted">Уже маєте профіль? ${password} ${kept ? 'Запрошення відкриється після входу.'
    : 'Браузер не дає сторінці запам’ятати запрошення: якщо після входу воно не відкриється, відкрийте посилання ще раз.'}</p></section>`);
  bindProviders(root);
}

const stepsHtml = (relation, joinButton) => `<section class="me-panel"><div class="me-sec"><h2>Що буде далі</h2></div>
  <p class="muted small">${relation === 'incoming' ? 'Прийнявши запит, ви станете друзями.' : 'Запит у друзі ще мають прийняти. До того ви не бачите статистики одне одного.'}</p>
  ${joinButton ? `<p class="muted small">«${joinButton}» додатково повідомить, що ви тут за цим запрошенням. Це можна зробити один раз.</p>` : ''}
  ${note('lock', 'Без вашого натискання людина не дізнається, що ви відкривали посилання')}</section>`;

// What the card offers: the buttons under the person and the notes that say what stands in the way.
function offer({ person: { relation }, join, named, refused }) {
  let buttons = '';
  let joinButton = '';
  const notes = [];
  if (relation === 'none' || relation === 'incoming') {
    const incoming = relation === 'incoming';
    if (join === 'yes') joinButton = incoming ? 'Прийняти за запрошенням' : 'Запит за запрошенням';
    const invited = joinButton && named ? `<button class="btn gold" type="button" data-invite-join>${joinButton}</button>` : '';
    // Where nothing but accepting is left, a name would change nothing.
    const setName = named || (incoming && join === 'no') ? '' : '<a class="btn gold" href="#/me/settings">Задати ім’я профілю</a>';
    if (incoming) {
      // Accepting needs no name, a new request does.
      buttons = setName + invited + button('accept', invited ? 'Лише прийняти' : 'Прийняти', !invited && !setName) + button('decline', 'Відхилити');
    } else {
      buttons = setName || invited + button('send', invited ? 'Лише запит у друзі' : 'Надіслати запит у друзі', !invited);
    }
    if (!named && (!incoming || join !== 'no')) {
      notes.push(note('user', `${incoming ? 'Щоб повідомити, що ви тут за запрошенням, потрібне ім’я профілю' : 'Без імені профілю запит надіслати не можна'}. Запрошення зачекає в цій вкладці`));
      if (join === 'game') {
        notes.push(note('tank', 'Можна й <a href="#/me/games">прив’язати WG-акаунт</a>: його нік стане ім’ям, і тоді можна повідомити, що ви тут за запрошенням. Це можна зробити протягом 14 днів після реєстрації'));
      }
    } else if (join === 'game') {
      notes.push(note('tank', 'Щоб повідомити, що ви тут за запрошенням, спершу <a href="#/me/games">прив’яжіть WG-акаунт</a>. Це можна зробити протягом 14 днів після реєстрації'));
    }
    if (refused) notes.push(note('info', NOT_NEW));
  } else if (relation === 'outgoing') {
    buttons = button('cancel', 'Скасувати запит');
    notes.push(note('clock', 'Ви вже надіслали запит. Тепер черга за відповіддю'));
  } else if (relation === 'friend') {
    notes.push(note('users', 'Ви вже друзі'));
  } else if (relation === 'blocked') {
    buttons = button('unblock', 'Розблокувати', true);
    notes.push(note('lock', 'Ви заблокували цей профіль. Щоб надіслати запит, спершу розблокуйте'));
  } else {
    notes.push(note('link', 'Це ваше посилання. Так його бачать інші після входу'));
  }
  return { buttons, joinButton: named ? joinButton : '', notes: notes.join('') };
}

function pageHtml(state) {
  const { person } = state;
  const { relation } = person;
  const name = cardName(person);
  const text = `<b>${esc(name)}</b><p class="muted small">${NOTES[relation] || 'Гравець TankPulse'}</p>`;
  const who = relation === 'friend' ? `<a class="me-who" href="${friendHref(person)}">${text}</a>` : `<div class="me-who">${text}</div>`;
  const menu = { none: ['block'], incoming: ['block'], outgoing: ['block'], friend: ['remove', 'block'] }[relation];
  const { buttons, joinButton, notes } = offer(state);
  return `<div class="me-two"><section class="me-panel" aria-labelledby="invite-who">
    <div class="me-sec"><h2 id="invite-who" tabindex="-1">${relation === 'self' ? 'Ваше запрошення' : 'Вас запрошує'}</h2></div>
    <ul class="rows"><li class="friends-person" data-friends-row="0" tabindex="-1">${avatar(person)}${who}${menu ? `<div class="me-acts">${menuHtml(menu, name)}</div>` : ''}</li></ul>
    ${buttons ? `<div class="me-acts" data-invite-acts>${buttons}</div>` : ''}${notes}</section>
    ${['friend', 'blocked'].includes(relation) ? '' : stepsHtml(relation, joinButton)}</div>`;
}

// `rest` is all that follows #/invite/.
export async function viewInvite(root, rest, signal) {
  const code = INVITE_CODE.test(rest) ? rest : '-';
  if (!authConfig()) {
    root.innerHTML = authPage('Запрошення', '<p class="muted">Вхід поки недоступний.</p>');
    return;
  }
  root.innerHTML = '<div class="sk me-skeleton" role="status" aria-label="Завантаження запрошення"></div>';
  let csrf = null;
  try {
    ({ csrf } = await call('/api/auth/session', { signal }));
  } catch (error) {
    if (signal.aborted) return;
    if (error.message !== 'login_required') {
      root.innerHTML = authPage('Запрошення', `<div class="auth-touch"><p class="note" role="alert">${errorMessage(error)}</p><button type="button" class="btn">Спробувати ще раз</button></div>`);
      root.querySelector('button').onclick = () => viewInvite(root, rest, signal);
      return;
    }
  }
  if (signal.aborted) return;
  adoptSession(csrf);
  if (csrf === null) return guestPage(root, code);
  // It is open: nothing has to wait in the tab any more.
  dropInvite();
  void refreshSocialSummary();

  root.className = 'me-view';
  root.dataset.section = 'invite';
  root.innerHTML = `<div class="page-head rise"><div><h1>Запрошення</h1></div></div>
    <div class="me-content"><section class="me-stack me-touch">
      <div data-invite-body></div>
      <p class="me-feedback" role="status"></p><div class="me-alert" data-friends-alert></div>
    </section></div>`;
  const shell = root.querySelector('.me-content > section');
  const body = shell.querySelector('[data-invite-body]');
  const feedback = shell.querySelector('.me-feedback');
  const alert = shell.querySelector('[data-friends-alert]');
  const live = () => !signal.aborted && shell.isConnected;
  let state = null;
  let busy = false;
  let version = 0;

  // false: the session is another one or gone, null: could not check. See resumeProfile in app.js.
  root.revalidate = async () => {
    try {
      return (await call('/api/auth/session', { signal })).csrf === csrf;
    } catch (error) {
      return error.message === 'login_required' ? false : null;
    }
  };
  root.refreshFriends = () => refreshSocialSummary();

  // An ended session turns the page into the one before a sign-in, with the code waiting again.
  const signedOut = () => {
    adoptSession(null);
    delete root.revalidate;
    delete root.refreshFriends;
    guestPage(root, code);
  };
  const api = async (path, method = 'GET', data, lost) => {
    try {
      if (lost) return await send('/api/me/' + path, { method, body: data, live, lost: LOST });
      return await call('/api/me/' + path, { method, body: data, signal, withCsrf: method !== 'GET' });
    } catch (error) {
      if (error.message === 'login_required' && live()) signedOut();
      throw error;
    }
  };
  const focus = (selector) => {
    const element = shell.querySelector(selector);
    element?.focus();
    return document.activeElement === element;
  };
  const focusCard = () => focus('[data-friends-row="0"]');
  const setBusy = (value) => {
    busy = value;
    shell.querySelectorAll('button').forEach((control) => { control.disabled = value; });
  };

  function draw(first = false) {
    body.innerHTML = pageHtml(state);
    if (first) reveal(body);
    else play(body.querySelector('[data-invite-acts]') || body.firstElementChild, appear, 200);
  }
  function dead() {
    // Said aloud too when it takes the place of a card.
    if (state) announce(feedback, 'Запрошення не діє');
    state = null;
    alert.innerHTML = '';
    body.innerHTML = `<section class="me-panel">${emptyHtml('link', 'Запрошення не діє', 'Можливо, посилання замінили або вимкнули. Попросіть нове', '<a class="btn" href="#/me/friends">До друзів</a>')}</section>`;
    play(body.firstElementChild, appear);
  }

  // What the server says now: the person, the relation and whether a join would be recorded.
  async function read() {
    const asked = ++version;
    const [opened, { profile }, { user }] = await Promise.all([
      api('invites/open', 'POST', { code }), api('profile'), call('/api/auth/me', { signal }),
    ]);
    if (!live() || asked !== version) return false;
    state = { person: opened.person, join: opened.join, named: Boolean(profile.display_name), user: user.public_id };
    return true;
  }

  async function load(retry = false) {
    if (code === '-') return dead();
    body.innerHTML = `<section class="me-panel">${loading('Відкриваємо запрошення…')}</section>`;
    try {
      if (!await read()) return;
      draw(true);
      if (retry) focusCard();
    } catch (error) {
      if (!live()) return;
      if (error.message === 'invite_unavailable') return dead();
      body.innerHTML = `<section class="me-panel">${failure(errorMessage(error), 'open')}</section>`;
      play(body.firstElementChild, appear);
      if (retry) focus('[data-friends-retry="open"]');
    }
  }

  // Reads again after an action; the card on screen stays until the answer. False: there is none.
  async function reread() {
    try {
      return await read();
    } catch (error) {
      if (!live()) return false;
      if (error.message === 'invite_unavailable') dead();
      // What is on the screen may offer what no longer applies.
      else body.innerHTML = `<section class="me-panel">${failure(errorMessage(error), 'open')}</section>`;
      return false;
    }
  }

  async function run(action, invite) {
    const { person: { public_id: id }, named, user } = state;
    alert.innerHTML = '';
    announce(feedback);
    setBusy(true);
    const outcome = await actOn(api, action, encodeURIComponent(id), invite);
    if (!live()) return;
    void refreshSocialSummary({ afterMutation: true });
    let said = outcome.notice;
    let problem = outcome.problem;
    if (!problem) {
      state = { ...state, person: { ...state.person, relation: outcome.relation }, refused: false };
      // Whether a join could still be recorded is known to the server only.
      if (['none', 'incoming'].includes(outcome.relation) && !await reread()) return finish(said);
    } else if (outcome.code === 'invite_unavailable') {
      busy = false;
      dead();
      return focus('a.btn');
    } else if (outcome.code === 'not_new') {
      state = { person: state.person, join: 'no', named, user, refused: true };
      said = NOT_NEW;
      problem = '';
    } else if (outcome.code === 'game_required') {
      state = { ...state, join: 'game' };
      said = 'Запит не надіслано: спершу прив’яжіть WG-акаунт';
      problem = '';
    } else if (outcome.code === 'profile_name_required') {
      state = { ...state, named: false };
      said = 'Запит не надіслано: задайте ім’я профілю';
      problem = '';
    } else {
      if (outcome.code === 'request_unavailable' && action === 'send') problem = 'Зараз цей запит надіслати не можна';
      if (outcome.unsure) {
        if (!await reread()) return finish(said, problem);
        // Done and only the answer got lost, if the relation is one that this action gives.
        const { relation } = state.person;
        if (doneBy(action, relation)) {
          said = outcomeOf(action, { relation }).notice;
          problem = '';
        }
      }
    }
    finish(said, problem);
  }

  function finish(said, problem) {
    busy = false;
    if (state && body.querySelector('.me-two')) draw();
    else setBusy(false);
    // Without a card the words of dead() or of the failed reading stay.
    if (state) announce(feedback, problem ? '' : said);
    if (problem) alert.innerHTML = failure(problem);
    focusCard() || focus('[data-friends-retry="open"]') || focus('a.btn');
  }

  shell.addEventListener('click', (event) => {
    // Gone for a name or a game: the invitation waits for this person, and the way back leads here.
    const way = event.target.closest('a[href="#/me/settings"], a[href="#/me/games"]');
    if (way && state) keepInvite(code, { user: state.user, back: way.hash === '#/me/games' ? 'game' : 'name' });
    const trigger = event.target.closest('button');
    if (!trigger || busy) return;
    if (trigger.dataset.friendsRetry === 'open') return void load(true);
    if ('inviteJoin' in trigger.dataset) {
      // The second click of a double click may land on what has just taken the place of the first target.
      if (event.detail <= 1) void run('send', code);
      return;
    }
    if (!trigger.closest('.me-panel') || !state) return;
    rowClick(event, trigger, cardName(state.person), () => { draw(); focus('summary') || focusCard(); }, (action) => void run(action));
  });
  shell.addEventListener('keydown', sectionKeys);
  await load();
}
