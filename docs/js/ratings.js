// The rating among friends (Phase 07.4), one of the two boards of boards.js, and the parts it shares with
// all players (players.js) and the page of a friend. The API gives the numbers of everybody the viewer
// may see now, places and order are made here (ranking.js). Nothing of others is stored: the answer
// lives in this closure and goes with the board.
import { apiFor, cardName, errorMessage, failure, friendHref, loading, tooMany } from './friends.js?v=my1cbte4';
import { MINIMUM, SORTS, WINDOWS, ranked, reader } from './ranking.js?v=my1cbte4';
import { appear, emptyHtml, esc, fmt0, fmtClock, fmtPct, icon, play, segment, wn8Html } from './ui.js?v=my1cbte4';

const COLUMNS = [['wn8', 'WN8'], ['winrate', 'Вінрейт'], ['damage', 'Шкода'], ['battles', 'Бої']];
const toFriends = '<a class="btn" href="#/me/friends">Перейти до друзів</a>';

// ------------------------------------ shared with all players and the page of a friend

export const noteHtml = (name, html) => `<p class="me-note">${icon(name)}<span>${html}</span></p>`;
export const basis = noteHtml('chart', 'Враховано підтверджені бої основного акаунта, які записав TankPulse, також до прив’язки. 7 і 30 днів рахуються цілими добами за UTC, тому числа можуть трохи відрізнятися від вкладки «Статистика».');
export const periods = (active) => segment('window', 'Період', WINDOWS, active);
export function markPeriod(root, active) {
  for (const button of root.querySelectorAll('[data-window]')) {
    button.classList.toggle('on', button.dataset.window === active);
    button.setAttribute('aria-pressed', button.dataset.window === active);
  }
}
export const NONE = '<span class="muted">—</span>';
export const loadFailure = (error, title) => failure(error.message === 'rate_limited' ? tooMany.join(' ') : title, 'view');

// One line of a constant height below the numbers, so that nothing moves when it changes.
export function freshHtml({ failed, updating, more, time }) {
  const [glyph, text] = failed ? ['alert', failed === 'rate_limited' ? 'Забагато запитів, це попередні числа' : 'Не вдалося оновити числа']
    : updating ? ['refresh', more ? 'Оновлюємо числа…' : 'Частину чисел ще не оновлено'] : ['clock', `Числа станом на ${fmtClock(time)}`];
  return `<p class="me-note rt-fresh">${icon(glyph)}<span>${text}</span>${failed ? '<button type="button" class="link-b" data-friends-retry="view">Спробувати ще раз</button>' : ''}</p>`;
}

// Puts new contents in place when they differ. A quiet change must not play the entrance again.
export function put(target, html, quiet) {
  if (target.shown === html) return false;
  target.shown = html;
  target.classList.toggle('rt-still', quiet);
  target.innerHTML = html;
  return true;
}

// The table of a rating. `sorts` are the columns that can be chosen, the others are only titles.
export const headHtml = ({ sort, ascending }, sorts = SORTS) => `<tr><th scope="col" class="num"><span aria-hidden="true">№</span><span class="sr-only">Місце</span></th><th scope="col">Гравець</th>${COLUMNS.map(([key, label]) =>
  (sorts.includes(key) ? `<th scope="col" class="num"${sort === key ? ` aria-sort="${ascending ? 'ascending' : 'descending'}"` : ''}><button type="button" data-sort="${key}">${label}${sort === key ? (ascending ? ' ▲' : ' ▼') : ''}</button></th>`
    : `<th scope="col" class="num">${label}</th>`)).join('')}</tr>`;
export const tableHtml = (label, head) => `<div class="me-table rt-table" tabindex="0" role="region" aria-label="${label}"><table><thead>${head}</thead><tbody></tbody></table></div>`;
// `who` is the avatar and the name, a link or plain; `w` the numbers or nothing.
export const rowHtml = ({ i, place, you, who, w, attributes = '' }) => `<tr${attributes} style="--i:${Math.min(i, 12)}"${you ? ' class="current"' : ''}><td class="num">${place ? fmt0(place) : NONE}</td>
      <th scope="row">${who}</th>
      <td class="num">${w?.wn8 == null ? NONE : wn8Html(w.wn8, '', 'sm')}</td><td class="num">${w ? fmtPct(w.winrate) : NONE}</td><td class="num">${w ? fmt0(w.damage) : NONE}</td><td class="num">${w ? fmt0(w.battles) : NONE}</td></tr>`;
export const personHtml = (person, you, hint, renderAvatar) => `${renderAvatar(person, 'sm')}<span><b>${esc(cardName(person))}</b>${you ? ' <span class="tag good">Ви</span>' : ''}${hint ? `<small>${esc(hint)}</small>` : ''}</span>`;

// Rows that a quiet answer has moved slide to their new places, new people come in. `keys` tell which
// row was which. Returns whether anything changed.
export function putRows(table, html, keys, quiet) {
  const before = new Map(quiet ? [...table.rows].map((row, i) => [table.keys[i], row.offsetTop]) : []);
  table.keys = keys;
  if (!put(table, html, quiet)) return false;
  for (const [i, row] of quiet ? [...table.rows].entries() : []) {
    const shift = before.has(keys[i]) ? before.get(keys[i]) - row.offsetTop : null;
    if (shift === null || Math.abs(shift) > innerHeight) play(row, appear);
    else if (shift) play(row, [{ transform: `translateY(${shift}px)` }, { transform: 'none' }]);
  }
  return true;
}

// -------------------------------------------------------------------- the rating

const SHARE = `<div class="me-panel" data-ratings-top="share"><div class="me-sec"><h2>Друзі не бачать вашої статистики</h2><button class="btn gold" type="button" data-ratings-share>Відкрити друзям</button></div>
  <p class="muted">Друзі побачать у рейтингу й на вашій сторінці кількість боїв, WN8, вінрейт і середні показники за 7 днів, 30 днів та останні 100 боїв. Бої до прив’язки акаунта теж враховано. Закрити можна будь-коли в <a href="#/me/settings">налаштуваннях</a>.</p></div>`;
const LINK = `<div class="me-panel" data-ratings-top="link"><div class="me-sec"><h2>Вас ще немає в рейтингу</h2><a class="btn gold" href="#/me/games">${icon('link')}Прив’язати WG-акаунт</a></div>
  <p class="muted">Місце рахується за боями основного WG-акаунта.</p></div>`;

function hintsOf({ place, you, windows }, ui, { shared, updating }, hasGame) {
  const hints = [];
  if (!windows) hints.push(you && !hasGame ? 'Немає WG-акаунта' : you && !updating ? 'Боїв ще немає' : 'Ще не пораховано');
  else if (windows[ui.window].battles < MINIMUM[ui.window]) hints.push(`${fmt0(windows[ui.window].battles)} з ${fmt0(MINIMUM[ui.window])} боїв`);
  else if (place === null) hints.push('WN8 не рахується');
  if (you && !shared) hints.push('Бачите лише ви');
  return hints.join(' · ');
}

// A board of boards.js: `ui.window` is chosen for both, `repeats` belong to the visit of the section.
export function friendsRating({ shell, main, heading, body, feedback, alert, live, signal, ui, repeats, hasGame, onSocialChange, renderAvatar }) {
  const api = apiFor(signal, live);
  Object.assign(ui, { sort: 'wn8', ascending: false });
  let answer = null;
  let doubt = false; // opening the statistics failed without telling whether it was done
  let failed = null;
  let retrying = false;

  const friendRow = (row, i) => {
    const name = personHtml(row.person, row.you, hintsOf(row, ui, answer, hasGame), renderAvatar);
    return rowHtml({ i, place: row.place, you: row.you, w: row.windows?.[ui.window], attributes: ` data-person="${esc(row.person.public_id)}"`,
      who: row.you ? `<span class="rt-person">${name}</span>` : `<a class="rt-person" href="${friendHref(row.person)}">${name}</a>` });
  };

  function drawRows(quiet) {
    const table = body.querySelector('tbody');
    const focused = table.contains(document.activeElement) ? document.activeElement.closest('tr').dataset.person : null;
    const rows = ranked(answer.rows, ui.window, ui.sort, ui.ascending);
    if (putRows(table, rows.map(friendRow).join(''), rows.map((row) => row.person.public_id), quiet) && focused) {
      ([...table.rows].find((row) => row.dataset.person === focused)?.querySelector('a') ?? heading).focus({ preventScroll: true });
    }
    const few = rows.some((row) => row.windows && row.windows[ui.window].battles < MINIMUM[ui.window]);
    put(body.querySelector('[data-few]'), few ? noteHtml('info', `Місце з’являється від ${MINIMUM[ui.window]} боїв за вибраний період`) : '', quiet);
  }

  function drawFresh() {
    const target = body.querySelector('[data-fresh]');
    if (target) put(target, freshHtml({ failed, updating: answer.updating, more: numbers.more, time: answer.as_of }), true);
  }

  // The panel above the rating: what keeps the viewer out of it.
  function drawTop(quiet) {
    const kind = !answer ? '' : !hasGame ? 'link' : answer.shared ? '' : 'share';
    const old = shell.querySelector('[data-ratings-top]');
    if ((old?.dataset.ratingsTop ?? '') === kind) return;
    const held = old?.contains(document.activeElement);
    old?.remove();
    if (kind) {
      main.insertAdjacentHTML('beforebegin', kind === 'link' ? LINK : SHARE);
      if (!quiet) play(shell.firstElementChild, appear);
    }
    if (held) heading.focus({ preventScroll: true });
  }

  function draw(quiet) {
    const sec = main.querySelector('.me-sec');
    const table = answer?.rows.length > 1;
    if (!table) sec.querySelector('.me-seg')?.remove();
    else if (!sec.querySelector('.me-seg')) sec.insertAdjacentHTML('beforeend', periods(ui.window));
    drawTop(quiet);
    if (table && body.querySelector('table')) {
      drawRows(quiet);
    } else if (table) {
      body.shown = null;
      body.innerHTML = `<div class="rt-stack">${tableHtml('Рейтинг друзів', headHtml(ui))}
        <div data-few></div>${basis}<div data-fresh></div></div>`;
      drawRows(false);
      play(body.firstElementChild, appear);
    } else {
      const html = !answer ? '' : answer.friends === 0
        ? emptyHtml('users', 'Поки немає друзів', 'Додайте друга, і тут з’явиться ваш рейтинг', toFriends)
        : emptyHtml('trophy', 'Поки немає з ким змагатися', 'Тут з’являться друзі, які відкрили вам статистику', toFriends);
      if (put(body, html, false)) play(body.firstElementChild, appear);
    }
    drawFresh();
  }

  function settle() {
    if (!retrying) return;
    retrying = false;
    (shell.querySelector('[data-friends-retry]') ?? heading).focus({ preventScroll: true });
  }

  const numbers = reader({
    repeats,
    async read() {
      const value = await api('ratings/friends');
      // The own number of friends tells apart having none and seeing none.
      if (value.rows.length < 2) value.friends = (await onSocialChange())?.friends ?? answer?.friends;
      return value;
    },
    show(value) {
      if (!live()) return false;
      const quiet = Boolean(answer);
      answer = value;
      failed = null;
      if (doubt && value.shared) alert.innerHTML = '';
      doubt = false;
      draw(quiet);
      settle();
      return value.updating && !document.hidden;
    },
    fail(error) {
      if (!live() || error.message === 'login_required') return;
      failed = error.message;
      if (answer?.rows.length > 1) drawFresh();
      else {
        answer = null;
        draw(true);
        put(body, loadFailure(error, 'Не вдалося завантажити рейтинг'), false);
      }
      settle();
    },
  });

  async function share(button) {
    button.disabled = true;
    feedback.textContent = '';
    alert.innerHTML = '';
    doubt = false;
    try {
      await api('privacy', 'PATCH', { stats: 'friends' }, 'Не вдалося підтвердити, що статистику відкрито друзям. Перевірте в «Налаштуваннях».');
    } catch (error) {
      if (!live()) return;
      alert.innerHTML = failure(errorMessage(error));
      button.disabled = false;
      button.focus();
      doubt = true;
      return void numbers.now();
    }
    if (!live()) return;
    feedback.textContent = 'Статистику відкрито друзям';
    if (answer) {
      answer.shared = true;
      draw(true);
    }
    heading.focus({ preventScroll: true });
    void numbers.now();
  }

  function click(button) {
    const { window: period, sort } = button.dataset;
    if ('ratingsShare' in button.dataset) return void share(button);
    if (button.dataset.friendsRetry) {
      retrying = true;
      failed = null;
      if (answer) drawFresh();
      else put(body, loading('Завантажуємо рейтинг…'), false);
      heading.focus({ preventScroll: true });
      return void numbers.now();
    }
    if (period) {
      ui.window = period;
      markPeriod(main, period);
      if (body.querySelector('tbody')) drawRows(false);
    }
    if (sort) {
      ui.ascending = ui.sort === sort ? !ui.ascending : false;
      ui.sort = sort;
      body.querySelector('thead').innerHTML = headHtml(ui);
      body.querySelector(`[data-sort="${sort}"]`).focus({ preventScroll: true });
      drawRows(false);
    }
  }

  return { click, refresh: numbers.now, sleep: numbers.sleep, end: () => { numbers.end(); answer = null; } };
}
