// The battle history: what the own tab (profile.js) and the one on the page of a friend draw alike,
// and the list of a friend itself (Phase 07.5). The battles of a friend live in the closure of
// friendHistory() only and go with the tab.
import { failure, loading, tooMany } from './friends.js?v=my1cbte4';
import { noteHtml } from './ratings.js?v=my1cbte4';
import { summarize } from './wn8.js?v=my1cbte4';
import { appear, emptyHtml, esc, fmt0, icon, play, segment, tankHtml, wn8Html } from './ui.js?v=my1cbte4';

const DAY = 86400;
const PAGE = 25;
export const timeShort = new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit' });
const dayLong = new Intl.DateTimeFormat('uk-UA', { weekday: 'short', day: 'numeric', month: 'short' });

// ------------------------------------------------------------- shared by both

export const option = (value, label, active) => `<option value="${esc(value)}"${String(active) === String(value) ? ' selected' : ''}>${esc(label)}</option>`;
export const tankOptions = (tanks, state, active) => option('', 'Усі танки') + tanks.map((id) => option(id, state.veh[id]?.n || `Танк #${id}`, active)).join('');
export const historySegments = (filters) => `${segment('days', 'Період', [['', 'Увесь час'], [7, '7 днів'], [30, '30 днів'], [90, '90 днів']], filters.days)}
      ${segment('result', 'Результат', [['all', 'Усі'], ['win', 'Перемоги'], ['loss', 'Поразки'], ['draw', 'Нічиї']], filters.result)}`;
export const nextSort = (clicked, sort) => (clicked === 'damage' ? 'damage' : sort === 'recent' ? 'oldest' : 'recent');

const forms = new Intl.PluralRules('uk');
export const battlesText = (n) => `${fmt0(n)} ${{ one: 'бій', few: 'бої' }[forms.select(n)] ?? 'боїв'}`;

export function resultHtml(b) {
  if (b.battles > 1) return `<span class="res multi">${battlesText(b.battles)} разом · ${fmt0(b.wins)}П / ${fmt0(b.losses)}Н</span>`;
  if (b.wins) return '<span class="res win">Перемога</span>';
  return b.losses ? '<span class="res loss">Поразка</span>' : '<span class="res draw">Нічия</span>';
}

// `more` holds the titles of columns that only the own history has.
export function battleHead(sort, more = '') {
  const recent = sort === 'recent' || sort === 'oldest';
  return `<div class="me-bhead"><div><button type="button" data-sort="time" aria-pressed="${recent}" class="${recent ? 'sorted' : ''}">Час${recent ? (sort === 'oldest' ? ' ▲' : ' ▼') : ''}</button></div>
      <div>Танк</div><div>Результат</div><div class="num"><button type="button" data-sort="damage" aria-pressed="${sort === 'damage'}" class="${sort === 'damage' ? 'sorted' : ''}">Шкода${sort === 'damage' ? ' ▼' : ''}</button></div>
      <div class="num">Фраги</div><div class="num">Засвіти</div><div class="num">Досвід</div><div class="num">WN8</div>${more}</div>`;
}

// One page of battles, with a line before each new day unless they are sorted by something else.
// `lastDay` is that of the page before; `more` gives the cells of the columns above.
export function battleRows(items, state, lastDay, sorted, { more = () => '', dayOf = (ts) => Math.floor(ts / DAY) } = {}) {
  let previous = lastDay;
  const html = items.map((b, i) => {
    const day = dayOf(b.ts);
    const separator = sorted && day !== previous ? `<div class="me-daysep">${esc(dayLong.format(b.ts * 1000))}</div>` : '';
    previous = day;
    return `${separator}<article class="me-battle" style="--i:${Math.min(i, 12)}"><div class="c-t">${timeShort.format(b.ts * 1000)}</div><div class="c-k">${tankHtml(state.veh, b.tank_id, false)}</div>
      <div class="c-r">${resultHtml(b)}</div>
      <div class="c-d num"><span class="l">Шкода</span>${fmt0(b.damage)}</div><div class="c-f num"><span class="l">Фраги</span>${fmt0(b.frags)}</div>
      <div class="c-s num"><span class="l">Засвіти</span>${fmt0(b.spotted)}</div><div class="c-x num"><span class="l">Досвід</span>${fmt0(b.xp)}</div>
      <div class="c-w num">${wn8Html(summarize([b], state.ev).wn8, '', 'sm')}</div>${more(b)}</article>`;
  }).join('');
  return { html, lastDay: previous };
}

// ------------------------------------------------------------ that of a friend

const NOTHING = emptyHtml('list', 'Боїв для показу немає', 'Друг ще не відкрив історію або поки не має записаних боїв');
const NO_MATCH = emptyHtml('search', 'Боїв за цими умовами немає.', 'Змініть або скиньте фільтри.', '<button type="button" class="btn" data-reset>Скинути фільтри</button>');
const unfiltered = () => ({ tank: '', days: '', result: 'all', sort: 'recent' });
// The day the reader sees beside the time.
const localDay = (ts) => new Date(ts * 1000).toDateString();

// Reads `path` (…/battles) into `panel`. Closed, empty and taken back look the same. `gone` is told
// that this is no friend any more. Nothing is shown of an answer that comes after end() or after a
// later request.
export function friendHistory(panel, { path, api, state, live, gone }) {
  let filters = unfiltered();
  let shown = []; // all battles in the list
  let params = {}; // of the list; the cursor belongs to exactly these
  let next = null;
  let tail = null; // the last page after the first one: its cursor and the number of its battles
  let lastDay = null;
  let request = 0;
  let tanks = null; // null: to be read when the filter is touched
  let age = 0; // of the list of tanks: an answer asked for before it was dropped is too old
  let placed = null; // what stands instead of the list and its filters
  let ended = false;
  panel.innerHTML = '<div class="me-sec"><h2 tabindex="-1">Історія боїв</h2><span class="muted small" data-total></span></div><div class="rt-stack" data-history></div>';
  const body = panel.querySelector('[data-history]');
  const find = (selector) => panel.querySelector(selector);
  const focus = (selector) => (find(selector) ?? find('h2')).focus({ preventScroll: true });
  const held = (selector) => document.activeElement?.matches(selector) && panel.contains(document.activeElement);
  const read = (query) => api(`${path}?${new URLSearchParams(query)}`);
  const filtered = () => filters.tank || filters.days || filters.result !== 'all';
  const say = (text = '') => { const line = find('.me-status-line'); if (line) line.textContent = text; };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // --- drawing

  // Instead of the list and its filters: they say nothing without battles.
  function replace(html) {
    if (placed === html) return;
    placed = html;
    const lost = body.contains(document.activeElement);
    body.innerHTML = html;
    find('[data-total]').textContent = '';
    if (lost) focus('h2');
  }

  function drawFrame() {
    if (find('.me-filters')) return;
    body.innerHTML = `<div class="me-filters"><label class="me-field">Танк <select name="tank">${tankOptions([], state)}</select></label>
      <span data-segments>${historySegments(filters)}</span></div>
      <p class="me-status-line" role="status"></p><div data-list></div>
      <div class="me-more"><button type="button" class="btn" data-more hidden>Показати ще</button></div>
      ${noteHtml('info', 'Підтверджені бої основного акаунта. Деталі бою бачить лише власник')}`;
    placed = null;
    setTanks(tanks);
    play(body, appear);
  }

  function markFilters() {
    for (const button of body.querySelectorAll('[data-days], [data-result]')) {
      const on = 'days' in button.dataset ? button.dataset.days === String(filters.days) : button.dataset.result === filters.result;
      button.classList.toggle('on', on);
      button.setAttribute('aria-pressed', on);
    }
    find('select').value = filters.tank;
  }

  // The head stays while the rows change, so that the sort button keeps the focus.
  function drawHead() {
    if (!find('.me-blist')) find('[data-list]').innerHTML = '<div class="me-blist"><div data-head></div><div data-body></div></div>';
    const sort = held('[data-sort]') && document.activeElement.dataset.sort;
    find('[data-head]').innerHTML = battleHead(filters.sort);
    if (sort) focus(`[data-sort="${sort}"]`);
  }

  function addRows(items, quiet) {
    const rows = battleRows(items, state, lastDay, filters.sort !== 'damage', { dayOf: localDay });
    lastDay = rows.lastDay;
    // Rows that a quiet answer brings do not enter again.
    find('[data-body]').insertAdjacentHTML('beforeend', quiet ? `<div class="rt-still">${rows.html}</div>` : rows.html);
    find('[data-total]').textContent = `показано ${shown.length}`;
  }

  function redraw(quiet) {
    drawFrame();
    drawHead();
    find('[data-body]').replaceChildren();
    lastDay = null;
    addRows(shown, quiet);
    find('[data-more]').hidden = !next;
    say();
  }

  function setTanks(list) {
    tanks = list;
    const select = find('select');
    if (!select) return;
    const some = list ?? (filters.tank ? [Number(filters.tank)] : []);
    select.innerHTML = tankOptions(filters.tank && !some.includes(Number(filters.tank)) ? [Number(filters.tank), ...some] : some, state, filters.tank);
  }

  // The list of tanks costs a reading of the whole history, so it stays while only the filters and the
  // order change. After a return, a new beginning or an empty history it may be that of another account:
  // it is read again when the filter is touched, or at once for a person who is in it.
  function dropTanks() {
    age++;
    setTanks(null);
  }
  function forgetTanks() {
    dropTanks();
    if (held('select')) void askTanks();
  }

  // --- reading

  // Runs `work` unless something newer has begun meanwhile, and gives an error to `fail`.
  async function step(ask, work, fail) {
    const id = ++request;
    const current = () => id === request && !ended && live();
    try {
      const answer = await ask();
      if (current()) await work(answer, current);
    } catch (error) {
      if (!current() || error.message === 'login_required') return;
      if (error.message === 'not_found') gone();
      else fail(error);
    }
  }
  const problem = (error, title) => (error.message === 'rate_limited' ? tooMany.join(' ') : title);

  // Without a battle for these filters it matters whether there are any at all: if not, the history
  // may have been closed, and what is left of it on the page goes, too. The rows go before that is known.
  async function drawEmpty(current, returned = false) {
    shown = [];
    next = tail = null;
    let none = !filtered();
    if (!none) {
      if (find('[data-body]')?.childElementCount) clearRows();
      try {
        none = !(await read({ limit: 1 })).items.length;
      } catch (error) {
        if (current()) dropTanks();
        throw error;
      }
      if (!current()) return;
    }
    if (none) {
      filters = unfiltered();
      replace(NOTHING);
      return forgetTanks();
    }
    drawFrame();
    // A tank of the list always has battles, unless the list is that of another account.
    if (returned || (filters.tank && !filters.days && filters.result === 'all')) forgetTanks();
    const lost = find('[data-list]').contains(document.activeElement) || held('[data-more]');
    find('[data-list]').innerHTML = NO_MATCH;
    find('[data-more]').hidden = true;
    find('[data-total]').textContent = '';
    say();
    if (lost) focus('[data-reset]');
  }

  // Takes the rows away while the filters, the head and the focus stay.
  function clearRows() {
    const lost = held('[data-reset]') || held('[data-more]');
    if (find('.me-blist')) {
      drawHead();
      find('[data-body]').replaceChildren();
    } else find('[data-list]').replaceChildren();
    find('[data-more]').hidden = true;
    find('[data-total]').textContent = '';
    say('Завантаження…');
    if (lost) focus('h2');
  }

  // Nothing could be read and there is nothing to keep.
  function broken(error) {
    const html = failure(problem(error, 'Не вдалося завантажити історію боїв'), 'battles');
    if (!find('.me-filters')) return replace(html);
    find('[data-list]').innerHTML = html;
    say();
  }

  // The first page, after a change of the filters or of what is behind the list. A quiet one, after a
  // return, leaves what is there until it knows more.
  function start(quiet = false) {
    params = { limit: PAGE, result: filters.result, sort: filters.sort };
    if (filters.days) params.from = Math.floor(Date.now() / 1000) - Number(filters.days) * DAY;
    if (filters.tank) params.tank = filters.tank;
    shown = [];
    next = tail = null;
    if (quiet) say();
    else if (find('.me-filters')) clearRows();
    else replace(loading('Завантажуємо історію боїв…'));
    return step(() => read(params), (page, current) => {
      if (!page.items.length) return drawEmpty(current, quiet);
      shown = page.items;
      next = page.next;
      redraw(false);
      if (quiet) forgetTanks();
    }, broken);
  }

  function more() {
    const focused = held('[data-more]');
    find('[data-more]').hidden = true;
    say('Завантаження…');
    return step(() => read({ ...params, cursor: next }), (page) => {
      // There was more when the cursor was made. Now the history is closed or that of another account.
      if (!page.items.length) return restart();
      tail = { cursor: next, count: page.items.length };
      shown = shown.concat(page.items);
      next = page.next;
      addRows(page.items, false);
      find('[data-more]').hidden = !next;
      say();
      if (focused) focus(next ? '[data-more]' : 'h2');
    }, (error) => {
      if (error.message === 'bad_request') return restart();
      say(problem(error, 'Не вдалося завантажити історію. Спробуйте ще раз.'));
      find('[data-more]').hidden = false;
      if (focused) focus('[data-more]');
    });
  }

  function restart() {
    filters = unfiltered();
    forgetTanks();
    if (find('.me-filters')) markFilters();
    return start();
  }

  // The reader has come back to the page. New battles come on top and the rest of the list stays; when
  // it does not follow from the answer any more, the list begins anew. When everything was shown, the
  // last page is read as well: battles that belong at the end are not in the first one. A late battle on
  // a page between the two waits for the next beginning of the list.
  function refresh() {
    if (!shown.length) return start(true);
    return step(() => read(params), async (page, current) => {
      if (!page.items.length) return drawEmpty(current, true);
      forgetTanks();
      const fresh = page.items.findIndex((item) => same(item, shown[0]));
      const rest = page.items.slice(fresh);
      const follows = fresh >= 0 && same(rest, shown.slice(0, rest.length));
      shown = follows ? page.items.slice(0, fresh).concat(shown) : page.items;
      // Without more pages behind the first one its cursor is the one of the list.
      if (shown.length === page.items.length) {
        next = page.next;
        tail = null;
      }
      if (fresh || !follows) redraw(true);
      find('[data-more]').hidden = !next;
      say();
      if (next || !tail) return;
      const end = await read({ ...params, cursor: tail.cursor });
      if (!current()) return;
      if (!end.items.length) return restart();
      if (!end.next && same(end.items, shown.slice(-tail.count))) return;
      shown = shown.slice(0, -tail.count).concat(end.items);
      next = end.next;
      tail.count = end.items.length;
      redraw(true);
    }, (error) => {
      if (error.message === 'bad_request' && tail) return restart();
      if (!shown.length) return broken(error);
      find('[data-more]').hidden = !next;
      say(problem(error, 'Не вдалося оновити історію. Це попередній список.'));
    });
  }

  // The list of tanks costs a reading of the whole history, so it waits for the first touch. It has no
  // part in the order of the other requests: a list that is loading goes on.
  let asking = null;
  function askTanks() {
    if (tanks || asking) return asking;
    const about = request;
    const asked = age;
    asking = api(path + '/tanks').then(({ tanks: list }) => {
      if (ended || !live() || asked !== age || !find('select')) return;
      if (list.length) setTanks(list);
      else if (about === request) void refresh();
    }, (error) => {
      if (ended || !live() || error.message === 'login_required') return;
      if (error.message === 'not_found') gone();
      else say(problem(error, 'Не вдалося завантажити список танків. Спробуйте ще раз.'));
    }).finally(() => {
      asking = null;
      if (asked !== age && !ended && live() && held('select')) void askTanks();
    });
    return asking;
  }

  // --- the person

  const onClick = (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const { days, result, sort, friendsRetry } = button.dataset;
    if ('more' in button.dataset) return void more();
    if (friendsRetry === 'battles') return void start();
    if ('reset' in button.dataset) filters = { ...unfiltered(), sort: filters.sort };
    else if (days !== undefined) filters.days = days;
    else if (result) filters.result = result;
    else if (sort) filters.sort = nextSort(sort, filters.sort);
    else return;
    markFilters();
    void start();
  };
  const onChange = (event) => {
    if (event.target.name !== 'tank') return;
    filters.tank = event.target.value;
    // A tank kept only because it was chosen goes with the choice.
    if (tanks) for (const { value } of [...event.target.options]) {
      if (value && value !== filters.tank && !tanks.includes(Number(value))) event.target.querySelector(`option[value="${value}"]`).remove();
    }
    void start();
  };
  const onFocus = (event) => { if (event.target.name === 'tank') void askTanks(); };
  // The menu of the browser takes the options as they are when it opens, so it opens after them.
  const onPress = (event) => {
    if (event.target.name !== 'tank' || tanks || !event.target.showPicker) return;
    event.preventDefault();
    const select = event.target;
    select.focus();
    void askTanks()?.then(() => { if (tanks && document.activeElement === select) try { select.showPicker(); } catch { /* the next press opens it */ } });
  };
  const listeners = [['click', onClick], ['change', onChange], ['focusin', onFocus], ['mousedown', onPress]];
  for (const [name, listener] of listeners) panel.addEventListener(name, listener);
  void start();
  return {
    refresh,
    end() {
      ended = true;
      shown = [];
      tanks = null;
      next = tail = null;
      for (const [name, listener] of listeners) panel.removeEventListener(name, listener);
      panel.replaceChildren();
    },
  };
}
