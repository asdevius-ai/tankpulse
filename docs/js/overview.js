// «Огляд» of «Мій профіль» (ADR-034): the day of today in one screen. What needs an answer, Recent WN8, the
// battles of today, the last ones, the place among friends, the progress and the collection. Longer periods
// and charts are in «Статистика».
import { loadProgress, progressSlot } from './achievements.js?v=my4dsgtw';
import { CONFIG } from './config.js?v=my4dsgtw';
import { actOn, actionButton, announce, apiFor, cardName, failure, friendHref, sectionKeys } from './friends.js?v=my4dsgtw';
import { resultHtml, timeShort } from './history.js?v=my4dsgtw';
import { TEXT } from './notifications.js?v=my4dsgtw';
import { MINIMUM, ranked } from './ranking.js?v=my4dsgtw';
import {
  accentFor, ago, appear, bandInfo, countUp, emptyHtml as empty, esc, fmt0, fmtDate, fmtPct, icon, num, pct, per, play, tankHtml, wn8Html, wn8Ring,
} from './ui.js?v=my4dsgtw';
import { summarize } from './wn8.js?v=my4dsgtw';

const WINDOW = 'd30';
// The battles are read again when the person comes back, but not at every look.
const FRESH = 60_000;
const LATEST = 7;
// The cards that come last must not leave their places waiting for ever; call() has no limit of its own.
const CARD_TIMEOUT = 8000;
const TRACKING = {
  collecting: ['good', 'Збір увімкнено'], starting: ['warn', 'Збір запускається'], paused: ['warn', 'Збір на паузі'], stopped: ['bad', 'Збір вимкнено'],
};
const dayShort = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short' });

const sec = (title, right = '') => `<div class="me-sec"><h2>${title}</h2>${right}</div>`;
const more = (href, text) => `<a class="link-b nv-more" href="${href}">${text} ${icon('next')}</a>`;

export const trackTag = (game) => {
  const [tone, text] = TRACKING[game.tracking] || ['', game.tracking];
  return `<span class="tag ${tone}"><i class="dot-s"></i>${esc(text)}</span>`;
};
export const syncTag = (game) => (game.tokens.length
  ? `<span class="tag good">${icon('puzzle')}BattleSync: ключ є</span>`
  : `<span class="tag warn">${icon('puzzle')}BattleSync: немає ключа</span>`);
const collectNote = (game) => {
  if (game.tracking === 'paused') return `Збір на паузі${game.paused_at ? ' з ' + fmtDate(game.paused_at) : ''}. Бої, зіграні під час паузи, не записуються.`;
  if (game.tracking === 'starting') return 'Чекаємо першого знімка Wargaming. Далі нові бої записуватимуться автоматично.';
  return `Нові бої записуються автоматично.${game.last_battle_time ? ' Останній бій у WG: ' + ago(game.last_battle_time) + '.' : ''}`;
};
const syncNote = (game) => {
  if (!game.tokens.length) return 'Ключа немає: мод BattleSync не може надсилати бої цього акаунта.';
  const used = Math.max(0, ...game.tokens.map((key) => key.last_used_at || 0));
  return used ? `Ключ востаннє використано ${ago(used)}.` : 'Ключ створено, ще не використовувався.';
};

// ------------------------------------------------------------------ the parts about the game

function heroHtml(recent, lifetime, id, ev) {
  const wn8 = summarize(recent.tanks, ev).wn8;
  const band = bandInfo(wn8);
  const life = summarize(lifetime.tanks, ev);
  return `<section class="me-panel me-hero">${wn8Ring(wn8, 'Recent WN8')}
    <div class="me-hero-txt"><div class="me-eyebrow">Останні 100 боїв · ${fmt0(recent.battles)}</div>
      ${band?.next ? `<div class="bar" style="--c:${accentFor(wn8)}"><i style="--w:${(band.progress * 100).toFixed(0)}%"></i></div>
        <p class="muted small">до «${esc(band.next.label)}» ще ${fmt0(band.toNext)}</p>` : ''}
      ${lifetime.tanks.length ? `<div class="me-life"><div><span>WN8 за весь час (WG)</span><b>${wn8Html(life.wn8, '', 'sm')}</b></div>
        <div><span>Бої (WG)</span><b>${fmt0(life.battles)}</b></div><div><span>Вінрейт (WG)</span><b>${fmtPct(pct(life.wins, life.battles))}</b></div></div>`
    : '<p class="muted small">Знімок Wargaming ще недоступний.</p>'}
      <p class="muted small">Recent WN8 — з боїв, які записав TankPulse. «Весь час» — публічні дані Wargaming${CONFIG.WG_APP_ID ? `, <a href="#/overall/${id}">усі показники</a>` : ''}.</p></div></section>`;
}

const kpi = (label, value) => `<div class="me-kpi"><div class="k">${label}</div><div class="v">${value}</div></div>`;
function todayHtml(today, id, ev) {
  const s = today && summarize(today.tanks, ev);
  return `<section class="me-panel" data-today>${sec('Сьогодні', more(`#/me/stats/${id}`, 'Уся статистика'))}${!today ? '<p class="muted">Не вдалося завантажити бої за сьогодні.</p>'
    : !today.battles ? empty('battles', 'Сьогодні боїв ще не було', 'Новий бій з’являється тут за кілька хвилин, іноді до пів години.')
      : `<div class="me-kpis nv-today">${kpi('Бої', num(s.battles))}${kpi('WN8', wn8Html(s.wn8))}${kpi('Вінрейт', num(pct(s.wins, s.battles), 'p'))}${kpi('Сер. шкода', num(per(s.damage, s.battles)))}</div>`}</section>`;
}

const when = (ts, midnight) => `${ts >= midnight ? 'сьогодні' : dayShort.format(ts * 1000)} ${timeShort.format(ts * 1000)}`;
function latestHtml(latest, id, state, midnight) {
  const rows = latest?.items.map((b, i) => `<a class="me-rb-row" style="--i:${i}" href="#/me/battles/${id}">
    <span class="me-rb-t">${when(b.ts, midnight)}</span>${tankHtml(state.veh, b.tank_id, false)}
    <span class="me-rb-r">${resultHtml(b)}</span><span class="num"><span class="sr-only">Шкода </span>${fmt0(b.damage)}</span>
    ${wn8Html(summarize([b], state.ev).wn8, '', 'sm')}</a>`).join('');
  return `<section class="me-panel" data-latest>${sec('Останні бої', more(`#/me/battles/${id}`, 'Уся історія'))}${!latest ? '<p class="muted">Не вдалося завантажити останні бої.</p>'
    : rows ? `<div class="me-rb"><div class="me-rb-row me-rb-head" aria-hidden="true"><span>Час</span><span>Танк</span><span>Результат</span><span>Шкода</span><span>WN8</span></div>${rows}</div>`
      : empty('list', 'Боїв немає', 'Записаних боїв ще немає.')}</section>`;
}

const statusHtml = (game) => `<section class="me-panel me-status">${sec('Збір статистики')}
  <div class="me-status-row">${trackTag(game)}<span class="muted small">${esc(collectNote(game))}</span></div>
  <div class="me-status-row">${syncTag(game)}<span class="muted small">${esc(syncNote(game))}</span></div>
  <a class="btn sm" href="#/me/games/${game.account_id}">Керувати акаунтами</a></section>`;

function firstSteps(friends) {
  const step = (glyph, title, text, act) => `<li><span class="r-ico" aria-hidden="true">${icon(glyph)}</span><div class="me-who"><b>${title}</b><p class="muted small">${text}</p></div><div class="me-acts">${act}</div></li>`;
  return `<section class="me-panel">${sec('З чого почати')}<ul class="rows">
    ${step('link', 'Прив’яжіть WG-акаунт', 'Вхід через Wargaming (EU). Після нього ваші бої записуються самі', '<a class="btn sm gold" href="#/me/games">Прив’язати</a>')}
    ${step('puzzle', 'Поставте мод BattleSync', 'Покаже кожен бій окремо: карту, команди, шкоду', '<a class="btn sm" href="#/mods">До мода</a>')}
    ${friends ? '' : step('users', 'Додайте друзів', 'Рейтинг і порівняння серед своїх', '<a class="btn sm" href="#/me/friends/find">Знайти</a>')}</ul></section>`;
}

// ------------------------------------------------------------------ the place among friends

const placeRow = ({ place, you, person, windows }, i, renderAvatar) => {
  const who = `<span class="muted num">${place}</span>${renderAvatar(person, 'sm')}<span>${esc(cardName(person))}${you ? ' <span class="tag good">Ви</span>' : ''}</span>`;
  return `<div class="me-tl-row" style="--i:${i}">${you ? `<span class="nv-who">${who}</span>` : `<a class="nv-who" href="${friendHref(person)}">${who}</a>`}<span></span>${wn8Html(windows[WINDOW].wn8, '', 'sm')}</div>`;
};
const placeHead = sec('Місце серед друзів', more('#/me/ratings', 'Рейтинг'));

function placeHtml({ rows, updating }, { friends, hasGame, games, renderAvatar }) {
  const placed = ranked(rows, WINDOW, 'wn8').filter((row) => row.place);
  const at = placed.findIndex((row) => row.you);
  const own = rows.find((row) => row.you);
  const battles = own?.windows?.[WINDOW].battles;
  const note = `${games > 1 ? 'основний акаунт, ' : ''}30 днів${updating ? ', частину чисел ще не оновлено' : ''}`;
  // Three rows around the viewer, or the first three without a place.
  const from = Math.max(0, Math.min(placed.length - 3, at - 1));
  return `${placeHead}${at >= 0 ? `<div class="nv-place"><b>${num(placed[at].place)}</b><span>з ${fmt0(placed.length)} за WN8<br><span class="muted small">${note}</span></span></div>`
    : `<p class="muted small">${!hasGame ? 'Ваше місце з’явиться після прив’язки WG-акаунта.' : battles >= MINIMUM[WINDOW] ? 'WN8 для ваших танків не рахується.'
      : `Місце з’являється від ${MINIMUM[WINDOW]} боїв за 30 днів${battles == null ? '' : `, у вас ${fmt0(battles)}`}.`}</p>`}
    ${placed.length > (at >= 0 ? 1 : 0) ? `<div class="me-tl">${placed.slice(from, from + 3).map((row, i) => placeRow(row, i, renderAvatar)).join('')}</div>` : '<p class="muted small">Поки немає друзів, які відкрили вам статистику.</p>'}
    <a class="btn sm" href="#/me/friends">${icon('users')}Усі друзі · ${fmt0(friends)}</a>`;
}
// The place is there from the first paint, about as high as the answer.
const placeWait = `${placeHead}<div class="nv-place"><b>&nbsp;</b></div><div class="me-tl">${'<div class="me-tl-row"><span class="ava sm"></span></div>'.repeat(3)}</div>`;
const alone = `${sec('Друзі')}${empty('users', 'Поки немає друзів', 'Додайте друга, і тут з’явиться ваше місце серед своїх', '<a class="btn" href="#/me/friends/find">Знайти друга</a>')}`;

// One reading and no repeats while the numbers of friends are being counted: a visit with all the repeats of
// «Рейтинги» may take half of what a person may read in a day (tests/overview-cost.mjs). Without friends
// there is nothing to ask.
async function loadPlace(slot, social, options, signal) {
  try {
    const friends = (await social)?.friends;
    if (signal.aborted) return;
    if (friends === 0) slot.innerHTML = alone;
    else slot.innerHTML = placeHtml(await options.api('ratings/friends', { signal: AbortSignal.any([signal, AbortSignal.timeout(CARD_TIMEOUT)]) }), { ...options, friends });
    slot.classList.remove('pg-wait');
    slot.removeAttribute('aria-busy');
    play(slot, appear);
  } catch (error) {
    if (signal.aborted) return;
    if (error.message === 'login_required') location.hash = '#/auth/login';
    else slot.remove();
  }
}

// ------------------------------------------------------------------ «Нове»

const newsRow = ({ kind, person, at }, renderAvatar) => {
  const name = cardName(person);
  const text = `<b>${esc(name)}</b><p class="muted small">${TEXT[kind]} · ${esc(fmtDate(at).replaceAll(' ', '\u00a0'))}</p>`;
  return `<li class="friends-person" data-news="${esc(person.public_id)}" tabindex="-1">${renderAvatar(person)}${person.relation === 'friend' ? `<a class="me-who" href="${friendHref(person)}">${text}</a>` : `<div class="me-who">${text}</div>`}
    ${person.relation === 'incoming' ? `<div class="me-acts">${actionButton('accept', name)}${actionButton('decline', name)}</div>` : ''}</li>`;
};
const newsHtml = (items, renderAvatar) => (items.length ? `<section class="me-panel me-touch" data-news-panel>${sec('Нове', more('#/me/notifications', 'Усі сповіщення'))}
  <ul class="rows">${items.slice(0, 3).map((item) => newsRow(item, renderAvatar)).join('')}</ul></section>` : '');

// Answers a request on the spot. Everything else about a person is in «Друзі» and «Сповіщення».
// `changed` gets the counters that follow an answer.
function bindNews(panel, signal, changed) {
  const news = panel.querySelector('[data-news-panel]');
  if (!news) return;
  const feedback = panel.querySelector('.me-feedback'), alert = panel.querySelector('.me-alert');
  const live = () => !signal.aborted && news.isConnected;
  const api = apiFor(signal, live);
  news.addEventListener('keydown', sectionKeys);
  news.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-friends-action]');
    if (!button || event.detail > 1) return;
    const row = button.closest('[data-news]');
    const buttons = news.querySelectorAll('button');
    alert.innerHTML = '';
    announce(feedback);
    buttons.forEach((b) => { b.disabled = true; });
    const outcome = await actOn(api, button.dataset.friendsAction, encodeURIComponent(row.dataset.news));
    if (!live()) return;
    buttons.forEach((b) => { b.disabled = false; });
    if (outcome.problem) {
      alert.innerHTML = failure(outcome.problem);
      button.focus();
      return;
    }
    announce(feedback, outcome.notice);
    changed();
    const next = row.nextElementSibling ?? row.previousElementSibling;
    row.remove();
    if (next) next.focus();
    else {
      news.remove();
      panel.closest('.me-view').querySelector('h1').focus({ preventScroll: true });
    }
  });
}

// Puts a card read again in the place of the old one, and keeps the focus in it.
function replace(card, html) {
  const next = Object.assign(document.createElement('div'), { innerHTML: html }).firstElementChild;
  if (!card || card.isEqualNode(next)) return;
  const focused = card.contains(document.activeElement);
  card.replaceWith(next);
  if (focused) next.querySelector('a').focus({ preventScroll: true });
}

// ------------------------------------------------------------------ view

// `social` is the reading of the counters that the page has begun: it says whether there is anything new
// and any friend at all. `api(path, params, signal)` reads /api/me/.
export async function viewOverview(panel, { game, games, state, signal, api, social, renderAvatar, reveal, onSocialChange }) {
  const dayStart = () => Math.floor(new Date().setHours(0, 0, 0, 0) / 1000);
  const midnight = dayStart();
  let read = Date.now();
  // A part that failed says so in its place, but an ended session closes the whole page.
  const part = (promise) => promise.catch((error) => {
    if (error.message === 'login_required') throw error;
    return null;
  });
  const id = game?.account_id;
  const battles = (from) => [part(api('stats', { game: id, from }, signal)), part(api('battles', { game: id, limit: LATEST }, signal))];
  const [recent, lifetime, today, latest, news] = await Promise.all([
    game && api('stats', { game: id }, signal),
    game && api('lifetime', { game: id }, signal),
    ...(game ? battles(midnight) : [null, null]),
    part(social.then((counts) => (counts?.unread ? api('notifications', null, AbortSignal.any([signal, AbortSignal.timeout(CARD_TIMEOUT)])) : null))),
  ]);
  if (signal.aborted) return;
  const fresh = newsHtml((news?.items ?? []).filter((item) => item.unread && TEXT[item.kind]), renderAvatar);
  const slot = `<section class="me-panel pg-wait" data-place aria-busy="true">${placeWait}</section>`;
  panel.innerHTML = `<div class="me-stack">${fresh}${game ? `<div class="me-grid">${heroHtml(recent, lifetime, id, state.ev)}${todayHtml(today, id, state.ev)}</div>
    <div class="me-two">${latestHtml(latest, id, state, midnight)}<div class="me-stack">${slot}${progressSlot(id)}</div></div>${statusHtml(game)}`
    : `<div class="me-two">${firstSteps((await social)?.friends)}${slot}</div>`}
    <p class="me-feedback friends-feedback" role="status"></p><div class="me-alert" data-friends-alert></div></div>`;
  reveal(panel.firstElementChild);
  if (game) countUp(panel.querySelector('.me-grid'), 1200);
  const placed = (counts) => {
    const place = panel.querySelector('[data-place]');
    if (place) void loadPlace(place, counts, { hasGame: Boolean(game), games, renderAvatar, api: (path, { signal: own }) => api(path, null, own) }, signal);
  };
  bindNews(panel, signal, () => placed(onSocialChange({ afterMutation: true })));
  // Read last and not awaited: they spend the same budget of reads, and nothing here may wait for them.
  if (game) void loadProgress(panel.querySelector('[data-progress]'), id, signal);
  placed(social);
  // A battle played meanwhile. The rest of the page changes slowly and waits for the next visit.
  panel.refreshFriends = async () => {
    if (!game || Date.now() - read < FRESH) return;
    read = Date.now();
    const from = dayStart();
    const [day, last] = await Promise.all(battles(from)).catch(() => []);
    if (signal.aborted) return;
    if (day) replace(panel.querySelector('[data-today]'), todayHtml(day, id, state.ev));
    if (last) replace(panel.querySelector('[data-latest]'), latestHtml(last, id, state, from));
  };
}
