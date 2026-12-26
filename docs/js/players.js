// The rating of all players (Phase 07.6), one of the two boards of boards.js: the table of
// GET /api/me/ratings/global, joining and leaving. Places and order come from the server. The rows lead
// nowhere and carry nothing that tells who a person is to the viewer. The answer lives in this closure
// only; another period or order drops it, so nobody who has left comes back from an earlier one.
import { laterNotice } from './auth.js?v=my3t23py';
import { apiFor, errorMessage, failure, loading } from './friends.js?v=my3t23py';
import { missing, reader, rowKeys, sortsOf, standsApart } from './ranking.js?v=my3t23py';
import { basis, freshHtml, headHtml, loadFailure, markPeriod, noteHtml, personHtml, put, putRows, rowHtml, tableHtml } from './ratings.js?v=my3t23py';
import { openReport, reportsOn } from './report.js?v=my3t23py';
import { appear, emptyHtml, esc, fmt0, icon, play } from './ui.js?v=my3t23py';

const settings = (text) => `<a href="#/me/settings">${text}</a>`;
const LEAVING = `Вийти можна будь-коли, це діє одразу. Статистика для друзів лишиться відкритою, закрити її можна в ${settings('налаштуваннях')}.`;
const lost = (what) => `Не вдалося підтвердити ${what}. Відкрийте рейтинг усіх гравців і перевірте.`;
const PERIOD = { d7: 'за 7 днів', d30: 'за 30 днів', b100: 'за останніми боями' };

const MEMBER = `<div class="me-sec"><h2>Ваша участь <span class="tag good"><i class="dot-s"></i>Берете участь</span></h2><button class="btn" type="button" data-ratings-leave>Вийти з рейтингу</button></div>
  <p class="muted" data-ratings-text></p>`;
const LINK = `<div class="me-sec"><h2>Вас ще немає в рейтингу</h2><a class="btn gold" href="#/me/games">${icon('link')}Прив’язати WG-акаунт</a></div>
  <p class="muted">Місце рахується за боями основного WG-акаунта. Після прив’язки тут можна буде взяти участь.</p>`;
const NAME = `<div class="me-sec"><h2 tabindex="-1">Взяти участь</h2><a class="btn gold" href="#/me/settings">Задати ім’я</a></div>
  <p class="muted">Спершу задайте ім’я профілю. У рейтингу його побачать усі, хто увійшов у TankPulse.</p>`;
// The consent (ADR-022). What the button sends hangs on it as `stats` and is written together with the
// sentence that says it, so a click never opens more than the text above it tells.
const joinHtml = ({ open, name }, sameNick) => `<div class="me-sec"><h2 tabindex="-1">Взяти участь</h2></div>
  <p class="muted">Усі, хто увійшов у TankPulse, побачать ваше місце, ім’я, аватар, кількість боїв, WN8, вінрейт і середню шкоду за 7 днів, 30 днів та останні 100 боїв. Бої до прив’язки акаунта теж враховано. Танків та історії боїв рейтинг не показує. Вийти можна будь-коли, це діє одразу. Згода стосується профілю: після від’єднання акаунта вона лишається й діє для наступного основного.</p>
  ${open ? '' : `<p><b>Статистика також відкриється друзям.</b> <span class="muted">Вони побачать її на вашій сторінці й у рейтингу друзів. Після виходу з рейтингу вона лишиться відкритою, закрити її можна в ${settings('налаштуваннях')}.</span></p>`}
  ${sameNick ? noteHtml('alert', `Ваше ім’я збігається з ніком у грі, тож усі побачать нік <b>${esc(name)}</b>. ${settings('Змінити ім’я')}`)
    : noteHtml('user', `Вас побачать як <b>${esc(name)}</b>. ${settings('Змінити ім’я')}`)}
  <div class="me-form-foot"><button class="btn gold" type="button" data-ratings-join="${open ? '' : 'stats'}">Взяти участь</button></div>`;

export function playersRating({ shell, main, heading, body, feedback, alert, live, signal, ui, repeats, hasGame, games, profile, renderAvatar }) {
  const api = apiFor(signal, live);
  Object.assign(ui, { sort: 'wn8', ascending: false });
  let answer = null; // for the chosen period and order, null while there is none
  let part = null; // the last {joined, you, minimum, window, sort}, also while another answer is awaited
  let terms = null; // of a person who does not take part: {open: statistics, name}, null when unknown
  let asked = false; // whether `terms` are as new as the last visit
  let wanted = null; // an action that failed without telling whether it was done
  let failed = null;
  let retrying = false;
  let busy = false;

  // --------------------------------------------------------------- taking part

  // The answer about the rating does not say what the consent text needs to know.
  async function readTerms() {
    try {
      const [{ categories }, mine] = await Promise.all([api('privacy'), api('profile')]);
      return { open: categories.some(({ category, level }) => category === 'stats' && level !== 'private'), name: mine.profile.display_name };
    } catch {
      return null; // without them there is a table, but nothing to agree to
    }
  }

  function reason() {
    if (!hasGame) return 'Щоб мати місце, <a href="#/me/games">прив’яжіть WG-акаунт</a>. ';
    if (!part.you) return ''; // just joined, the row comes with the next reading
    const why = missing(part, part.sort);
    if (why === 'uncounted') return 'Ваші бої ще не пораховано, місце з’явиться згодом. ';
    if (why === 'few') return `Місця ${PERIOD[part.window]} ще немає: потрібно від ${fmt0(part.minimum)} боїв, у вас ${fmt0(part.you.battles)}. `;
    if (why === 'wn8') return 'Місця за WN8 немає: для ваших танків його не порахувати. Виберіть інше сортування. ';
    if (why === 'days') return 'Місця немає: останній бій був понад 30 днів тому. Після нового бою воно повернеться. ';
    return 'Ваш рядок бачать усі, хто увійшов у TankPulse. ';
  }

  function drawTop(quiet) {
    const sameNick = terms?.name && games.some((game) => game.nickname?.toLowerCase() === terms.name.toLowerCase());
    const html = part.joined ? MEMBER : !hasGame ? LINK : !terms ? '' : terms.name ? joinHtml(terms, sameNick) : NAME;
    let top = shell.querySelector('[data-ratings-top]');
    if ((top?.shown ?? '') !== html) {
      const held = top?.contains(document.activeElement);
      top?.remove();
      if (html) {
        main.insertAdjacentHTML('beforebegin', `<div class="me-panel" data-ratings-top="${part.joined ? 'member' : 'join'}">${html}</div>`);
        top = shell.firstElementChild;
        top.shown = html;
        if (!quiet) play(top, appear);
      }
      if (held) heading.focus({ preventScroll: true });
    }
    if (part.joined) put(top.querySelector('[data-ratings-text]'), reason() + LEAVING, true);
  }

  // Before joining: whether the consent on screen still tells the truth. A new text needs a new click.
  async function check(agreed) {
    const now = await readTerms();
    if (!now) return new Error('unavailable');
    terms = now;
    if (!now.name) return new Error('profile_name_required');
    if (agreed.open && !now.open) return new Error('stats_required');
    return now.open !== agreed.open || now.name !== agreed.name ? new Error('terms_changed') : null;
  }

  // Joins or leaves. The next reading shows the result, whatever became of the request.
  async function change(button, joining) {
    const levels = joining ? { leaderboard: 'public', ...(button.dataset.ratingsJoin === 'stats' && { stats: 'friends' }) } : { leaderboard: 'private' };
    busy = true;
    button.disabled = true;
    feedback.textContent = '';
    alert.innerHTML = '';
    wanted = null;
    const later = laterNotice();
    let refused = joining ? await check(terms) : null;
    if (!live()) return void later('Участь у рейтингу всіх гравців не ввімкнено: ви перейшли на іншу сторінку.');
    try {
      if (!refused) await api('privacy', 'PATCH', levels, lost(joining ? 'участь у рейтингу' : 'вихід з рейтингу'));
    } catch (error) {
      refused = error;
    }
    if (!live()) return;
    busy = false;
    asked = false;
    if (!refused) {
      feedback.textContent = joining ? 'Ви берете участь у рейтингу' : 'Вас прибрано з рейтингу';
      terms = { open: true, name: part.you?.name ?? terms?.name ?? profile.display_name };
      part = { ...part, joined: joining, you: null };
      if (answer) answer = { ...answer, you: null, rows: answer.rows.filter((row) => !row.you) };
    } else if (refused.message === 'stats_required') {
      alert.innerHTML = failure('Участь не ввімкнено: вашу статистику тим часом закрито. Прочитайте оновлений текст');
      terms = { ...terms, open: false };
    } else if (refused.message === 'terms_changed') {
      alert.innerHTML = failure('Участь не ввімкнено: дані вашого профілю тим часом змінилися. Прочитайте оновлений текст');
    } else {
      alert.innerHTML = failure(errorMessage(refused));
      if (refused.message === 'profile_name_required') terms = { ...terms, name: null };
      else wanted = joining;
    }
    button.disabled = false;
    drawTop(!refused);
    if (answer) drawBody(true);
    // After a refusal that changed the text the button is gone, so that it is read before a new click.
    (button.isConnected ? button : (refused && shell.querySelector('[data-ratings-top] h2[tabindex]')) || heading).focus({ preventScroll: true });
    void numbers.now();
  }

  // ----------------------------------------------------------------- the table

  const find = (selector) => body.querySelector(selector);
  const personRow = (row, i) => rowHtml({ i, place: row.place, you: row.you, w: row, who: `<span class="rt-person">${personHtml(row, row.you, '', renderAvatar)}</span>` });

  function drawBody(quiet) {
    const held = body.contains(document.activeElement);
    if (!find('[data-slot]')) {
      body.shown = null;
      body.innerHTML = `<div class="rt-stack"><div data-slot></div><div data-report-slot></div><div data-wait></div><div data-terms></div>${basis}<div data-fresh></div></div>`;
      play(body.firstElementChild, appear);
    }
    put(find('[data-wait]'), '', true);
    body.style.minHeight = '';
    const { rows, you, minimum } = answer;
    const slot = find('[data-slot]');
    if (!rows.length && !standsApart(answer)) {
      put(slot, emptyHtml('trophy', 'Рейтинг ще порожній', `Тут з’являться гравці, які погодилися взяти участь і мають від ${fmt0(minimum)} боїв`), quiet);
    } else {
      if (!find('tbody')) {
        slot.shown = null;
        slot.innerHTML = tableHtml('Рейтинг усіх гравців', headHtml(ui, sortsOf(ui.window)));
      }
      const list = standsApart(answer) ? [...rows, you] : rows;
      const html = list.map(personRow);
      const keys = rowKeys(list);
      if (list !== rows) {
        html.splice(-1, 0, '<tr class="rt-gap"><td colspan="6">Ваше місце</td></tr>');
        keys.splice(-1, 0, 'gap');
      }
      putRows(find('tbody'), html.join(''), keys, quiet);
    }
    // Rows carry no id, so one link under the table asks who is meant.
    put(find('[data-report-slot]'), reportsOn() && others().length
      ? `<p class="me-note rt-fresh">${icon('flag')}<span>Чиєсь ім’я порушує правила? <button type="button" class="link-b" data-report-board>Поскаржитись на ім’я</button></span></p>` : '', true);
    put(find('[data-terms]'), noteHtml('info', `Тут до 100 перших місць серед тих, хто погодився взяти участь. Потрібно від ${fmt0(minimum)} боїв за вибраний період і хоча б один бій за останні 30 днів`), true);
    drawFresh();
    if (held && !body.contains(document.activeElement)) heading.focus({ preventScroll: true });
  }

  const others = () => answer?.rows.filter((row) => !row.you) ?? [];

  // What the dialog sends is what was on the screen when it opened: a later reading changes nothing in it.
  function report(button) {
    const { window: period, sort } = answer ?? {};
    const players = others().map(({ place, name }) => ({ label: `${place}. ${name ?? 'Профіль без імені'}`, board: { period, sort, place, name } }));
    if (!players.length) return;
    openReport({
      from: button, api, live, players, name: null,
      say: (text, failed) => { if (failed) alert.innerHTML = failure(text); else feedback.textContent = text; },
      fallback: () => heading,
      stale: () => void numbers.now(),
    });
  }

  function drawFresh() {
    const target = find('[data-fresh]');
    if (target) put(target, answer ? freshHtml({ failed, updating: answer.updating, more: numbers.more, time: answer.as_of }) : '', true);
  }

  // Another period or order: numbers must not stand below a title they do not belong to. The height
  // stays until the answer comes, so that the page does not jump.
  function choose(change) {
    Object.assign(ui, change);
    if (!sortsOf(ui.window).includes(ui.sort)) ui.sort = 'wn8';
    answer = null;
    failed = null;
    feedback.textContent = '';
    markPeriod(main, ui.window);
    if (find('[data-slot]')) {
      body.style.minHeight = `${body.getBoundingClientRect().height}px`;
      if (find('tbody')) {
        find('thead').innerHTML = headHtml(ui, sortsOf(ui.window));
        find('tbody').shown = null;
        find('tbody').replaceChildren();
      } else put(find('[data-slot]'), '', true);
      put(find('[data-wait]'), loading('Завантажуємо рейтинг…'), false);
      put(find('[data-report-slot]'), '', true);
      drawFresh();
    } else put(body, loading('Завантажуємо рейтинг…'), false);
    void numbers.now();
  }

  // ------------------------------------------------------------------- reading

  function settle() {
    if (!retrying) return;
    retrying = false;
    (shell.querySelector('[data-friends-retry]') ?? heading).focus({ preventScroll: true });
  }

  const numbers = reader({
    repeats,
    async read() {
      const { window, sort } = ui;
      const value = await api(`ratings/global?${new URLSearchParams({ window, sort })}`);
      const known = value.joined || !hasGame || asked ? null : await readTerms();
      return { ...value, window, sort, known };
    },
    show(value) {
      if (!live() || busy) return false;
      const quiet = Boolean(answer);
      answer = value;
      failed = null;
      // When they cannot be read, the terms on screen stay: check() reads them again before joining.
      if (!value.joined && value.known) terms = value.known;
      asked = !value.joined && (asked || Boolean(value.known));
      if (wanted === value.joined) alert.innerHTML = '';
      wanted = null;
      const first = !part;
      part = value;
      drawTop(!first);
      drawBody(quiet);
      settle();
      return value.updating && !document.hidden;
    },
    fail(error) {
      if (!live() || busy || error.message === 'login_required') return;
      failed = error.message;
      if (answer) drawFresh();
      else {
        const held = body.contains(document.activeElement);
        body.style.minHeight = '';
        put(body, loadFailure(error, 'Не вдалося завантажити рейтинг'), false);
        if (held) heading.focus({ preventScroll: true });
      }
      settle();
    },
  });

  function click(button, event) {
    const { window: period, sort } = button.dataset;
    if ('reportBoard' in button.dataset) return void report(button);
    if ('ratingsJoin' in button.dataset || 'ratingsLeave' in button.dataset) {
      // The second half of a double click may land on what has just come in place of the first button.
      if (event.detail > 1 || busy) return;
      return void change(button, 'ratingsJoin' in button.dataset);
    }
    if (button.dataset.friendsRetry) {
      retrying = true;
      failed = null;
      if (answer) drawFresh();
      else put(body, loading('Завантажуємо рейтинг…'), false);
      heading.focus({ preventScroll: true });
      return void numbers.now();
    }
    if (period && period !== ui.window) choose({ window: period });
    if (sort && sort !== ui.sort) {
      choose({ sort });
      find(`[data-sort="${sort}"]`)?.focus({ preventScroll: true });
    }
  }

  return {
    click,
    busy: () => busy,
    refresh() { asked = false; return numbers.now(); },
    sleep: numbers.sleep,
    end() { numbers.end(); answer = part = terms = null; body.style.minHeight = ''; },
  };
}
