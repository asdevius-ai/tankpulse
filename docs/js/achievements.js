// The owner's «Нагороди» and the card «Прогрес» of «Огляд» (Phase 09). The server sends sums already worked
// out; the rules (thresholds, levels, weeks) are those of progress.js, so no number is written twice.
import { call } from './auth.js?v=my1gsuyz';
import { failure, loading, tooMany } from './friends.js?v=my1gsuyz';
import { BADGES, WEEK, levelOf, levelStart, weekOf } from './progress.js?v=my1gsuyz';
import { appear, countUp, emptyHtml, esc, fmt0, icon, num, play, ring, tierRoman } from './ui.js?v=my1gsuyz';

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

const read = (game, signal) => call('/api/me/achievements?game=' + game, { signal });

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
    if (levelOf(xp) > level) {
      level = levelOf(xp);
      out.push({ week, level });
    }
    for (const { code, reached } of badges) reached.forEach((at, i) => { if (at === week) out.push({ week, code, tier: i + 1 }); });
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
    <p class="muted small" data-weeks-note>${sum ? `За ${WEEKS_SHOWN} тижнів ${fmt0(sum)} XP. Найбільше за тиждень: ${fmt0(top.xp)} XP, ${weekLabel(top.week)}.`
    : `За ${WEEKS_SHOWN} тижнів боїв не було.`}</p>`;
}

const only = (inner) => `<section class="me-panel">${inner}</section>`;

function html(data, veh) {
  if (!data.badges.find((b) => b.code === 'battles').value) {
    return only(emptyHtml('medal', 'Нагород ще немає', 'Вони з’являться після першого записаного бою цього акаунта',
      `<a class="btn" href="#/me/games/${data.game}">Керувати акаунтами</a>`));
  }
  const latest = events(data).slice(0, 5);
  return `<div class="me-grid"><section class="me-panel me-hero" data-level>${levelRing(data.level, levelShare(data))}<div class="me-hero-txt">
      <h2 class="sr-only">Рівень</h2><div class="me-eyebrow">Усього ${fmt0(data.xp)} XP</div>${bar(levelShare(data))}<p class="muted small">${toNext(data)}</p>
      ${note('info', 'XP: 100 за бій, ще 50 за перемогу і 1 за кожні 10 досвіду гри')}
      ${data.stale ? note('clock', 'Показано попередні числа: свіжі ще не пораховано') : ''}</div></section>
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
