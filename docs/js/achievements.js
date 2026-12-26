// The owner's «Нагороди» and the card «Прогрес» of «Огляд» (Phase 09). The server sends sums already worked
// out; the rules (thresholds, levels, weeks) are those of progress.js, so no number is written twice.
import { call } from './auth.js?v=my3uqjon';
import { failure, loading, tooMany } from './friends.js?v=my3uqjon';
import { BADGES, WEEK, levelOf, levelStart, weekOf } from './progress.js?v=my3uqjon';
import { appear, countUp, emptyHtml, esc, fmt0, icon, num, play, ring, tierRoman } from './ui.js?v=my3uqjon';

// Name, unit after a number, icon. The page of a friend (09.3) draws the same badges.
export const BADGE_LOOK = {
  battles: ['Бойовий шлях', 'боїв', 'battles'],
  wins: ['Переможець', 'перемог', 'trophy'],
  damage: ['Важкий калібр', 'шкоди', 'flame'],
  frags: ['Мисливець', 'фрагів', 'cross'],
  spotted: ['Розвідник', 'засвічених танків', 'eye'],
  survived: ['Живучість', 'боїв, у яких вижили', 'heart'],
  def: ['Захисник бази', 'очок захисту', 'shield'],
};
const STEPS = Object.fromEntries(BADGES);
const ALL_STEPS = BADGES.reduce((n, [, steps]) => n + steps.length, 0);
const BEST = [['damage', 'Шкода'], ['frags', 'Фраги'], ['spotted', 'Засвіт'], ['xp', 'Досвід']];
const WEEKS_SHOWN = 26;
// The reading of the card must not leave its place waiting for ever; call() has no limit of its own.
const CARD_TIMEOUT = 8000;

const dayMonth = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const dayShort = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const weekLabel = (start) => {
  const a = new Date(start * 1000), b = new Date((start + WEEK - 86400) * 1000);
  const year = b.getUTCFullYear() === new Date().getUTCFullYear() ? '' : ` ${b.getUTCFullYear()} р.`;
  return `тиждень ${a.getUTCMonth() === b.getUTCMonth() ? `${a.getUTCDate()}–${dayMonth.format(b)}` : `${dayMonth.format(a)} – ${dayMonth.format(b)}`}${year}`;
};
const note = (name, html) => `<p class="me-note">${icon(name)}<span>${html}</span></p>`;
const bar = (share) => `<div class="bar" style="--c:var(--gold)"><i style="--w:${(Math.max(0, Math.min(1, share)) * 100).toFixed(1)}%"></i></div>`;
const levelShare = ({ xp, level }) => (xp - levelStart(level)) / (levelStart(level + 1) - levelStart(level));
const toNext = ({ xp, level }) => `до рівня ${fmt0(level + 1)} ще ${fmt0(levelStart(level + 1) - xp)} XP`;
export const levelRing = (level, share) => ring('var(--gold)', share, `<b>${num(level)}</b><span>рівень</span>`);

// call() gives {} for an answer that was cut: a failure, not numbers.
async function read(game, signal) {
  const data = await call('/api/me/achievements?game=' + game, { signal });
  if (!Number.isFinite(data.level)) throw new Error('unavailable');
  return data;
}

// ------------------------------------------------------------------ the card of «Огляд»

const cardHtml = (game, data) => `<div class="me-sec"><h2>Прогрес</h2><a class="link-b pg-all" href="#/me/achievements/${game}">Усі нагороди ${icon('next')}</a></div>
  <div class="me-hero-txt"><div class="me-eyebrow">${data ? `Рівень ${fmt0(data.level)}` : '&nbsp;'}</div>${bar(data ? levelShare(data) : 0)}<p class="muted small">${data ? toNext(data) : '&nbsp;'}</p></div>`;

// The place is there from the first paint, with the same lines as the answer, so the answer moves nothing.
export const progressSlot = (game) => `<section class="me-panel pg-wait" data-progress aria-busy="true">${cardHtml(game)}</section>`;

// Any failure takes the card away: the overview does not depend on it. A session that has ended is not
// one of the failures, it leads to sign-in as everywhere.
export async function loadProgress(slot, game, signal) {
  try {
    const data = await read(game, AbortSignal.any([signal, AbortSignal.timeout(CARD_TIMEOUT)]));
    if (signal.aborted) return;
    slot.innerHTML = cardHtml(game, data);
    slot.classList.remove('pg-wait');
    slot.removeAttribute('aria-busy');
    play(slot.querySelector('.me-hero-txt'), appear);
  } catch (error) {
    if (signal.aborted) return;
    if (error.message === 'login_required') location.hash = '#/auth/login';
    else slot.remove();
  }
}

// ------------------------------------------------------------------ the section

const isNew = (week) => week >= weekOf(Date.now() / 1000) - WEEK;
const newTag = (week) => (isNew(week) ? ' <span class="tag gold">Нове</span>' : '');

function badgeRow({ code, value, tier, reached }) {
  const [name, unit, glyph] = BADGE_LOOK[code];
  const steps = STEPS[code];
  const full = tier >= steps.length;
  const text = full ? `Усі ступені отримано · ${unit}: ${fmt0(value)}` : `${fmt0(value)} із ${fmt0(steps[tier])} ${unit}`;
  return `<li data-badge="${esc(code)}"><span class="r-ico${tier ? ' wg' : ''}">${icon(glyph)}</span><div class="me-who">
    <b>${esc(name)}${tier ? ` ${tierRoman(tier)}` : ''}${tier ? newTag(reached[tier - 1]) : ''}</b>
    ${bar(full ? 1 : value / steps[tier])}<p class="muted small">${text}</p></div></li>`;
}

// Levels and badge steps in the order they came, the newest first. A level is not stored: it follows
// from the XP of the weeks, only the highest one of a week is told.
function events({ weeks, badges }) {
  const out = [];
  let xp = 0, level = 1;
  for (const { week, xp: gained } of weeks) {
    xp += gained;
    for (const { code, reached } of badges) reached.forEach((at, i) => { if (at === week) out.push({ week, code, tier: i + 1 }); });
    // After the badges, so that a week full of them does not push the new level out of the list.
    if (levelOf(xp) > level) {
      level = levelOf(xp);
      out.push({ week, level });
    }
  }
  return out.reverse();
}

function eventRow({ week, level, code, tier }) {
  const [name, , glyph] = code ? BADGE_LOOK[code] : [`Рівень ${fmt0(level)}`, '', 'star'];
  return `<li><span class="r-ico wg">${icon(glyph)}</span><div class="me-who"><b>${esc(name)}${code ? ` ${tierRoman(tier)}` : ''}${newTag(week)}</b><p class="muted small">${weekLabel(week)}</p></div></li>`;
}

function weekBars(weeks) {
  const by = new Map(weeks.map((w) => [w.week, w.xp]));
  const now = weekOf(Date.now() / 1000);
  const list = Array.from({ length: WEEKS_SHOWN }, (_, i) => {
    const week = now - (WEEKS_SHOWN - 1 - i) * WEEK;
    return { week, xp: by.get(week) ?? 0 };
  });
  const max = Math.max(1, ...list.map((w) => w.xp));
  const top = list.reduce((a, b) => (b.xp > a.xp ? b : a));
  const sum = list.reduce((n, w) => n + w.xp, 0);
  const told = (w) => `${weekLabel(w.week)}: ${fmt0(w.xp)} XP`;
  return `<div><div class="me-daily" role="img" aria-label="${esc(list.map(told).join(', '))}">
      ${list.map((w, i) => `<i style="height:${(100 * w.xp) / max}%;--i:${i}" title="${esc(told(w))}"></i>`).join('')}</div>
    <div class="me-daily-axis"><span>${dayShort.format(list[0].week * 1000)}</span><span>${dayShort.format(list.at(-1).week * 1000)}</span></div></div>
    <p class="muted small" data-weeks-note>${sum ? `За ${WEEKS_SHOWN} тижнів ${fmt0(sum)} XP. Найбільше за тиждень: ${fmt0(top.xp)} XP, ${weekLabel(top.week).replace(/\.$/, '')}.`
    : `За ${WEEKS_SHOWN} тижнів боїв не було.`}</p>`;
}

const only = (inner) => `<section class="me-panel">${inner}</section>`;

function html(data, veh) {
  const stale = data.stale ? note('clock', 'Показано попередні числа: свіжі ще не пораховано') : '';
  if (!data.badges.find((b) => b.code === 'battles').value) {
    return only(emptyHtml('medal', 'Нагород ще немає', 'Вони з’являться після першого записаного бою цього акаунта',
      `<a class="btn" href="#/me/games/${data.game}">Керувати акаунтами</a>`) + stale);
  }
  const latest = events(data).slice(0, 5);
  return `<div class="me-grid"><section class="me-panel me-hero" data-level>${levelRing(data.level, levelShare(data))}<div class="me-hero-txt">
      <h2 class="sr-only">Рівень</h2><div class="me-eyebrow">Усього ${fmt0(data.xp)} XP</div>${bar(levelShare(data))}<p class="muted small">${toNext(data)}</p>
      ${note('info', 'XP: 100 за бій, ще 50 за перемогу і 1 за кожні 10 досвіду гри')}
      ${stale}</div></section>
    <section class="me-panel" data-best><div class="me-sec"><h2>Найкращі бої</h2></div>
      <div class="me-kpis">${BEST.map(([key, label]) => {
    const b = data.records[key];
    return `<div class="me-kpi" data-record="${key}"><div class="k">${label}</div><div class="v">${b ? num(b.value) : '<span class="muted">немає</span>'}</div>
          <div class="d">${b ? `<span>${esc(veh[b.tank_id]?.n || `Танк #${b.tank_id}`)}<br>${weekLabel(b.week)}</span>` : ''}</div></div>`;
  }).join('')}</div>
      ${note('lock', 'Лише окремі бої, записані після прив’язки акаунта. Цю картку бачите тільки ви')}</section></div>
    <div class="me-two"><section class="me-panel"><div class="me-sec"><h2>Нагороди</h2><span class="count">${data.badges.reduce((n, b) => n + b.tier, 0)} із ${ALL_STEPS}</span></div>
        <ul class="rows pg-badges">${data.badges.map(badgeRow).join('')}</ul></section>
      <div class="me-stack"><section class="me-panel me-chart"><div class="me-sec"><h2>XP по тижнях</h2></div>${weekBars(data.weeks)}</section>
        <section class="me-panel" data-latest-rewards><div class="me-sec"><h2>Останні отримані</h2></div>
          ${latest.length ? `<ul class="rows">${latest.map(eventRow).join('')}</ul>`
    : emptyHtml('star', 'Поки нічого', 'Тут з’являться нові рівні й ступені нагород')}</section></div></div>`;
}

export async function viewAchievements(panel, { game, veh, signal, reveal }) {
  panel.innerHTML = '<section class="me-stack me-touch" aria-label="Нагороди" tabindex="-1"></section>';
  const box = panel.firstElementChild;
  async function load(retried) {
    box.innerHTML = only(loading('Завантажуємо нагороди…'));
    try {
      const data = await read(game, signal);
      if (signal.aborted) return;
      box.innerHTML = html(data, veh);
      reveal(panel);
      countUp(box, 1200);
      // The first card takes the focus: a frame around the whole screen would point at nothing.
      if (retried) {
        const first = box.querySelector('.me-panel');
        first.tabIndex = -1;
        first.focus({ preventScroll: true });
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error.message === 'login_required') { location.hash = '#/auth/login'; return; }
      box.innerHTML = only(failure(error.message === 'rate_limited' ? tooMany.join(' ') : 'Не вдалося завантажити нагороди. Спробуйте ще раз.', 'achievements'));
      // The button that had the focus is gone with the loading state.
      if (retried) box.querySelector('button').focus({ preventScroll: true });
    }
  }
  box.addEventListener('click', (event) => {
    if (!event.target.closest('[data-friends-retry]')) return;
    box.focus({ preventScroll: true });
    void load(true);
  });
  await load(false);
}

// ------------------------------------------------------------------ the tab of a friend

const friendHtml = ({ level, badges }) => {
  const tiers = new Map(badges.map(({ code, tier }) => [code, tier]));
  return `<section class="me-panel me-hero">${levelRing(level, null)}<div class="me-hero-txt"><h2>Рівень друга</h2>
      <p class="muted small">Друзі бачать лише рівень і ступені нагород основного акаунта</p></div></section>
    <section class="me-panel"><div class="me-sec"><h2>Нагороди</h2></div>${badges.length ? `<ul class="rows">${BADGES.filter(([code]) => tiers.has(code)).map(([code, steps]) => {
    const [name, , glyph] = BADGE_LOOK[code];
    const tier = tiers.get(code);
    return `<li data-badge="${code}"><span class="r-ico wg">${icon(glyph)}</span><div class="me-who"><b>${esc(name)} ${tierRoman(tier)}</b>
      <p class="muted small">Ступінь ${tier} із ${steps.length}</p></div><span class="moe" aria-hidden="true">${steps.map((_, i) => `<i class="${i < tier ? 'on' : ''}"></i>`).join('')}</span></li>`;
  }).join('')}</ul>` : emptyHtml('medal', 'Ступенів ще немає', 'Вони з’являться, коли друг їх отримає')}</section>`;
};
// Closed or empty: the server does not say which, and neither does the page.
const FRIEND_NOTHING = only(emptyHtml('medal', 'Нагород для показу немає', 'Друг ще не відкрив їх або поки не має записаних боїв'));

// Reads when the tab is opened and when the person returns to the page, like friendHistory().
export function friendRewards(panel, { path, api, live, gone }) {
  let shown = null;
  let request = 0;
  let ended = false;
  // `quiet` stops all motion of the box; the skeleton keeps its fade, it only does not enter.
  function draw(html, quiet, enter = !quiet) {
    if (shown === html) return;
    const held = panel.contains(document.activeElement);
    shown = html;
    panel.classList.toggle('rt-still', quiet);
    panel.innerHTML = html;
    if (enter) panel.querySelectorAll('.me-panel').forEach((box, i) => play(box, appear, 280, i * 55));
    if (held) document.querySelector('#friend-heading')?.focus({ preventScroll: true });
  }
  async function load(quiet) {
    const id = ++request;
    const current = () => id === request && !ended && live();
    if (!quiet) draw(only(loading('Завантажуємо нагороди…')), false, false);
    try {
      const { achievements } = await api(path);
      // An answer that was cut is a failure, not a closed category.
      if (achievements === undefined) throw new Error('unavailable');
      if (current()) draw(achievements ? friendHtml(achievements) : FRIEND_NOTHING, quiet);
    } catch (error) {
      if (!current() || error.message === 'login_required') return;
      if (error.message === 'not_found') return gone();
      // What the friend may have closed meanwhile does not stay on the page.
      draw(only(failure(error.message === 'rate_limited' ? tooMany.join(' ') : 'Не вдалося завантажити нагороди. Спробуйте ще раз.', 'rewards')), quiet);
    }
  }
  const onClick = (event) => { if (event.target.closest('[data-friends-retry="rewards"]')) void load(false); };
  panel.addEventListener('click', onClick);
  void load(false);
  return {
    refresh: () => load(true),
    end() {
      ended = true;
      panel.removeEventListener('click', onClick);
      panel.replaceChildren();
    },
  };
}
