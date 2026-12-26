// The page of a friend at #/me/friends/<public_id> (Phase 07.4): card, statistics, comparison with the
// viewer, battle history (history.js), the friend's friends and rewards (achievements.js). Every reading
// asks the server again, a closed field and an empty one look the same. The answer lives in this closure
// only and goes with the page.
import { friendRewards } from './achievements.js?v=my4d1ng4';
import {
  actOn, announce, apiFor, askInPlace, cardName, destructive, failure, loading, menuHtml, nextTab, renderRows, sectionKeys, settleGone,
} from './friends.js?v=my4d1ng4';
import { friendHistory } from './history.js?v=my4d1ng4';
import { MINIMUM, WINDOWS, reader } from './ranking.js?v=my4d1ng4';
import { basis, freshHtml, loadFailure, markPeriod, noteHtml, periods, put } from './ratings.js?v=my4d1ng4';
import { openReport, reportsOn } from './report.js?v=my4d1ng4';
import {
  accentFor, appear, bandInfo, changeHtml, countUp, emptyHtml, esc, fmt0, fmt2, fmtDate, fmtPct, icon, num, play, wn8Html, wn8Ring,
} from './ui.js?v=my4d1ng4';

const TABS = [['stats', 'Статистика'], ['compare', 'Порівняння'], ['battles', 'Історія боїв'], ['friends', 'Друзі'], ['rewards', 'Нагороди']];
const KPI = [['Бої', 'battles', '0'], ['Вінрейт', 'winrate', 'p'], ['Сер. шкода', 'damage', '0'], ['Фраги / бій', 'frags', '2'],
  ['Засвіти / бій', 'spotted', '2'], ['Виживання', 'survived', 'p'], ['Сер. досвід', 'xp', '0']];
// Label, field, format, digits and unit of the difference; the number of battles is not better or worse.
const LINES = [['WN8', 'wn8', (v) => wn8Html(v, '', 'sm'), 0], ['Вінрейт', 'winrate', fmtPct, 1, ' п.п.'], ['Сер. шкода', 'damage', fmt0, 0],
  ['Фраги / бій', 'frags', fmt2, 2], ['Засвіти / бій', 'spotted', fmt2, 2], ['Виживання', 'survived', fmtPct, 1, ' п.п.'],
  ['Сер. досвід', 'xp', fmt0, 0], ['Бої', 'battles', fmt0]];
const back = `<a class="link-b rt-back" href="#/me/friends">${icon('back')}До друзів</a>`;
const heading = (title) => `<div class="me-sec"><h2>${title}</h2></div>`;

const FRAMES = {
  stats: (window) => `<div class="me-grid"><section class="me-panel me-hero" data-hero></section>
    <section class="me-panel"><div class="me-sec"><h2>Показники</h2>${periods(window)}</div><div data-kpis></div>${basis}<div data-fresh></div></section></div>`,
  compare: (window) => `<section class="me-panel"><div class="me-sec"><h2>Ви й друг</h2>${periods(window)}</div>
    <div class="me-table rt-compare" tabindex="0" role="region" aria-label="Порівняння показників"><table><thead><tr><th scope="col">Показник</th>
      <th scope="col" class="num">Ви</th><th scope="col" class="num">Друг</th><th scope="col" class="num">Різниця</th></tr></thead><tbody></tbody></table></div>
    <div data-own></div>${basis}<div data-fresh></div></section>`,
  battles: () => '<section class="me-panel rt-history"></section>',
  // Closed or empty: the page does not say which.
  nothing: () => `<section class="me-panel">${emptyHtml('chart', 'Статистики для показу немає', 'Друг ще не відкрив її або поки не має записаних боїв')}</section>`,
  rewards: () => '<div class="me-stack" data-rewards></div>',
  friends: () => `<section class="me-panel">${heading('Список друзів')}<div data-people></div>${noteHtml('info', 'Тут лише ті, хто теж відкрив свій список друзям')}</section>`,
};

export function viewFriend(root, { publicId, profile, state, hasGame, signal, onSocialChange, renderAvatar, reveal }) {
  root.innerHTML = `<section class="me-stack me-touch friends-panel friend-page" aria-label="Сторінка друга">
    <div class="me-panel rt-card">${back}<div class="rt-stack" data-friend-head></div></div>
    <div id="friend-tab-panel" class="me-stack"></div>
    <p class="me-feedback friends-feedback" role="status"></p><div class="me-alert" data-friends-alert></div>
  </section>`;
  const shell = root.querySelector('.friend-page');
  const head = shell.querySelector('[data-friend-head]');
  const panel = shell.querySelector('#friend-tab-panel');
  const feedback = shell.querySelector('.friends-feedback');
  const alert = shell.querySelector('[data-friends-alert]');
  const live = () => !signal.aborted && shell.isConnected;
  const api = apiFor(signal, live);
  const id = encodeURIComponent(publicId);
  let data = null; // the last answer, null while there is none to show
  let read = 0; // when it came
  let failed = null;
  let retrying = false;
  let busy = false;
  let active = 'stats';
  let period = 'd30';
  let frame = null;
  let own = null; // the open tab that reads on its own: the history or the rewards
  let doubt = null; // an action whose answer was lost, with its problem; `person` and `relation` for one of the list

  const find = (selector) => shell.querySelector(selector);
  const focus = (selector) => find(selector)?.focus({ preventScroll: true });
  const say = (text = '', problem = '') => {
    doubt = null;
    feedback.textContent = text;
    alert.innerHTML = problem ? failure(problem) : '';
  };
  const setBusy = (value) => {
    busy = value;
    shell.querySelectorAll('button').forEach((button) => { button.disabled = value; });
  };

  // The problem of a lost answer goes only if the relation is now one that the action gives.
  const settleDoubt = () => {
    const { action, person = publicId, shown } = doubt;
    doubt = null;
    void settleGone(api, action, person, shown, feedback);
  };

  // ------------------------------------------------------------------ the card

  const whoHtml = () => `<h2 id="friend-heading" tabindex="-1">${esc(cardName(data.person))}</h2>${data.bio ? `<p>${esc(data.bio)}</p>` : ''}
    <div class="me-meta"><span>${icon('users')}Друзі з ${fmtDate(data.since)}</span>${(data.games ?? []).map(({ name, region }) =>
    `<span>${icon('tank')}${esc(name)} · ${esc(String(region).toUpperCase())}</span>`).join('')}</div>`;

  function drawActs() {
    const acts = find('.rt-head .me-acts');
    acts.removeAttribute('role');
    acts.removeAttribute('aria-label');
    acts.innerHTML = menuHtml([...(reportsOn() ? ['report'] : []), 'remove', 'block'], cardName(data.person));
  }

  function drawCard() {
    if (!find('.rt-head')) {
      head.shown = null;
      head.innerHTML = `<div class="rt-head"><span data-ava></span><div class="me-who" data-who></div><div class="me-acts"></div></div>
        <div class="me-seg me-tabs" role="tablist" aria-label="Розділи друга">${TABS.map(([key, title]) =>
    `<button id="friend-tab-${key}" type="button" role="tab" aria-controls="friend-tab-panel" data-tab="${key}">${title}</button>`).join('')}</div>`;
      panel.setAttribute('role', 'tabpanel');
      drawActs();
      markTabs();
      play(head, appear);
    }
    put(find('[data-ava]'), renderAvatar(data.person, 'lg'), true);
    const titled = document.activeElement?.id === 'friend-heading';
    if (!put(find('[data-who]'), whoHtml(), true)) return;
    if (titled) focus('#friend-heading');
    // An open menu or question keeps its place; it carries only the name.
    const acts = find('.rt-head .me-acts');
    if (!acts.contains(document.activeElement) && !acts.querySelector('[open], [data-friends-confirm]')) drawActs();
  }

  function markTabs() {
    for (const button of shell.querySelectorAll('[data-tab]')) {
      const selected = button.dataset.tab === active;
      button.classList.toggle('on', selected);
      button.setAttribute('aria-selected', selected);
      button.tabIndex = selected ? 0 : -1;
    }
    panel.setAttribute('aria-labelledby', 'friend-tab-' + active);
  }

  // ------------------------------------------------------------- the open tab

  function drawPanel(quiet) {
    // The history, the friends and the rewards are open or closed whatever the statistics are.
    const wanted = ['battles', 'friends', 'rewards'].includes(active) || data.stats ? active : 'nothing';
    const fresh = frame !== wanted;
    if (fresh) {
      const held = panel.contains(document.activeElement);
      frame = wanted;
      own?.end();
      own = null;
      panel.innerHTML = FRAMES[wanted](period);
      [...panel.querySelectorAll('.me-panel')].forEach((box, i) => play(box, appear, 280, i * 55));
      if (held) focus('#friend-heading');
      // These read on their own: the page asks again and again while numbers are counted. While an action runs,
      // the result of that action decides.
      const about = { api, live, gone: () => { if (!busy) gone(); } };
      if (wanted === 'battles') own = friendHistory(find('.rt-history'), { path: `social/friends/${id}/battles`, state, ...about });
      if (wanted === 'rewards') own = friendRewards(find('[data-rewards]'), { path: `social/friends/${id}/achievements`, ...about });
    }
    ({ stats: drawStats, compare: drawCompare, friends: drawPeople })[wanted]?.(quiet && !fresh);
    drawFresh();
  }

  function drawFresh() {
    const target = find('[data-fresh]');
    if (target) put(target, freshHtml({ failed, updating: data.updating, more: page.more, time: read }), true);
  }

  function drawStats(quiet) {
    const w = data.stats[period];
    const band = bandInfo(w.wn8);
    const hero = find('[data-hero]');
    const title = period === 'b100' ? 'Останні 100 боїв' : WINDOWS.find(([key]) => key === period)[1];
    if (put(hero, `${wn8Ring(w.wn8, 'WN8')}<div class="me-hero-txt"><div class="me-eyebrow">${title}</div>
      ${band?.next ? `<div class="bar" style="--c:${accentFor(w.wn8)}"><i style="--w:${(band.progress * 100).toFixed(0)}%"></i></div><p class="muted small">до «${esc(band.next.label)}» ще ${fmt0(band.toNext)}</p>` : ''}
      ${w.battles < MINIMUM[period] ? `<p class="muted small">Для місця в рейтингу потрібно від ${MINIMUM[period]} боїв</p>` : ''}</div>`, quiet) && !quiet) countUp(hero, 800);
    const kpis = find('[data-kpis]');
    if (put(kpis, w.battles ? `<div class="me-kpis fade">${KPI.map(([label, key, format]) =>
      `<div class="me-kpi"><div class="k">${label}</div><div class="v">${num(w[key], format)}</div></div>`).join('')}</div>`
      : emptyHtml('search', 'За цей період боїв немає', 'Виберіть довший період'), quiet) && !quiet) countUp(kpis, 800);
  }

  function drawCompare(quiet) {
    const mine = data.me?.[period] ?? {};
    const theirs = data.stats[period];
    put(find('tbody'), LINES.map(([label, key, format, digits, unit], i) => {
      const both = digits !== undefined && mine[key] != null && theirs[key] != null;
      return `<tr style="--i:${i}"><th scope="row">${label}</th><td class="num">${format(mine[key])}</td><td class="num">${format(theirs[key])}</td>
        <td class="num">${both ? changeHtml(mine[key] - theirs[key], digits, unit) : '<span class="muted">—</span>'}</td></tr>`;
    }).join(''), quiet);
    put(find('[data-own]'), data.me ? '' : noteHtml('info', hasGame ? 'Ваших чисел ще немає: вони з’являться після перших записаних боїв'
      : 'Щоб порівняти свої числа, <a href="#/me/games">прив’яжіть WG-акаунт</a>'), true);
  }

  function drawPeople(quiet) {
    const target = find('[data-people]');
    const people = data.friends ?? [];
    const html = people.length ? renderRows(people.map((person) => ({ person })), 'listed', profile, renderAvatar)
      : emptyHtml('users', 'Поки нікого показати', 'Друг ще не відкрив список або в ньому нікого немає');
    const held = target.contains(document.activeElement) ? target.people?.[document.activeElement.closest('[data-friends-row]')?.dataset.friendsRow] : null;
    if (!put(target, html, quiet)) return;
    target.people = people.map((person) => person.public_id);
    if (!quiet) target.querySelectorAll('[data-friends-row]').forEach((row, i) => play(row, appear, 280, Math.min(i, 8) * 35));
    if (held) focus(target.people.includes(held) ? `[data-friends-row="${target.people.indexOf(held)}"]` : '#friend-heading');
  }

  // ------------------------------------------------------------------- reading

  // Not a friend any more, blocked, closed or never there: one text for all of it.
  function gone() {
    if (doubt) settleDoubt();
    const held = shell.contains(document.activeElement);
    data = null;
    frame = null;
    own?.end();
    own = null;
    panel.replaceChildren();
    panel.removeAttribute('role');
    panel.removeAttribute('aria-labelledby');
    if (put(head, emptyHtml('user', 'Профіль недоступний', 'Можливо, ви більше не друзі'), false)) play(head, appear);
    if (held) focus('.rt-back');
  }

  function settle() {
    if (!retrying) return;
    retrying = false;
    focus('[data-friends-retry]');
    if (!document.activeElement?.dataset.friendsRetry) focus(data ? '#friend-heading' : '.rt-back');
  }

  const page = reader({
    read: () => api('social/friends/' + id),
    show(answer) {
      // While an action runs its result decides, and another reading follows it.
      if (!live() || busy) return false;
      const quiet = Boolean(data);
      data = answer;
      if (doubt?.person && data.friends?.find((person) => person.public_id === doubt.person)?.relation !== doubt.relation) settleDoubt();
      read = Date.now() / 1000;
      failed = null;
      drawCard();
      drawPanel(quiet);
      settle();
      return data.updating && !document.hidden;
    },
    fail(error) {
      if (!live() || busy || error.message === 'login_required') return;
      if (error.message === 'not_found') gone();
      else if (data) {
        failed = error.message;
        drawFresh();
      } else if (retrying || !head.querySelector('.me-empty')) {
        put(head, loadFailure(error, 'Не вдалося завантажити профіль'), false);
      }
      settle();
    },
  });

  // ------------------------------------------------------------------- actions

  // Ends the friendship or blocks: this page has nothing to show afterwards.
  async function part(action) {
    say();
    setBusy(true);
    const outcome = await act(action, id);
    if (!live()) return;
    setBusy(false);
    if (outcome.problem) {
      say('', outcome.problem);
      if (outcome.unsure) doubt = { action, shown: alert.firstElementChild };
      drawActs();
      focus('.rt-head summary');
    } else {
      gone();
      say(outcome.notice);
      focus('.rt-back');
      void onSocialChange({ afterMutation: true });
    }
    void page.now();
  }

  // A request to or from somebody in the friend's list.
  async function ask(action, index) {
    const person = data.friends[index];
    say();
    setBusy(true);
    const outcome = await act(action, encodeURIComponent(person.public_id));
    if (!live()) return;
    setBusy(false);
    if (outcome.problem) {
      say('', outcome.problem);
      if (outcome.unsure) doubt = { action, person: person.public_id, relation: person.relation, shown: alert.firstElementChild };
      focus(`[data-friends-row="${index}"] [data-friends-action="${action}"]`);
    } else {
      person.relation = outcome.relation;
      drawPeople(true);
      play(find(`[data-friends-row="${index}"] .me-acts`), appear);
      say(outcome.notice);
      focus(`[data-friends-row="${index}"]`);
      void onSocialChange({ afterMutation: true });
    }
    void page.now();
  }

  const act = (action, target) => actOn(api, action, target);

  function report(button) {
    openReport({
      from: button, api, live, to: publicId, name: data.person.name || '',
      block: () => {
        if (busy || !data) return;
        askInPlace(find('.rt-head .me-acts'), 'block', cardName(data.person));
      },
      say: (text, failed) => say(failed ? '' : text, failed ? text : ''),
      fallback: () => find('.rt-head summary') || find('.rt-back'),
    });
  }

  function select(key) {
    if (key === active || busy) return;
    active = key;
    say();
    markTabs();
    drawPanel(false);
  }

  shell.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || busy) return;
    const { tab, window, friendsRetry, friendsAction, friendsConfirm } = button.dataset;
    if (tab) return select(tab);
    if (window) {
      period = window;
      markPeriod(panel, period);
      return drawPanel(false);
    }
    if (friendsRetry === 'view') {
      retrying = true;
      failed = null;
      if (data) drawFresh();
      else put(head, loading('Завантажуємо профіль…'), false);
      focus(data ? '#friend-heading' : '.rt-back');
      return void page.now();
    }
    if ('friendsBack' in button.dataset) {
      drawActs();
      return focus('.rt-head summary');
    }
    // As in the lists: the second half of a double click may land on what has just come in its place.
    if (event.detail > 1) return;
    if ('reportOpen' in button.dataset) return report(button);
    if (friendsConfirm) return void part(friendsConfirm);
    if (destructive[friendsAction]) return askInPlace(button.closest('.me-acts'), friendsAction, cardName(data.person));
    if (friendsAction) return void ask(friendsAction, Number(button.closest('[data-friends-row]').dataset.friendsRow));
  });
  shell.addEventListener('keydown', sectionKeys);
  shell.addEventListener('keydown', (event) => {
    const index = TABS.findIndex(([key]) => key === event.target.dataset.tab);
    const next = index < 0 || busy ? null : nextTab(event.key, index, TABS.length);
    if (next == null) return;
    event.preventDefault();
    select(TABS[next][0]);
    focus('#friend-tab-' + active);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) page.sleep(); }, { signal });
  root.refreshFriends = () => {
    if (!live() || busy) return;
    void onSocialChange();
    void own?.refresh();
    return page.now();
  };
  signal.addEventListener('abort', () => {
    page.end();
    own?.end();
    own = null;
    delete root.refreshFriends;
    data = null;
    root.replaceChildren();
  }, { once: true });

  put(head, loading('Завантажуємо профіль…'), false);
  reveal(root);
  void page.now();
}
