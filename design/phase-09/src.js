// Clickable prototype of Phase 09: synthetic data, no requests. index.html loads the built prototype.js,
// because browsers refuse ES modules from file://. How to build is in README.md.
import {
  accentFor, appear, bandInfo, changeHtml, countUp, emptyHtml, esc, fmt0, fmt2, fmtPct, icon, num, pct, per, play,
  renderWn8Chart, segment, tankHtml, tierRoman, wn8Html, wn8Ring,
} from '../../docs/js/ui.js';
import { failure, loading, nextTab } from '../../docs/js/friends.js';
import { resultHtml } from '../../docs/js/history.js';

// ------------------------------------------------------------------ rules of the plan (09.1 moves them to docs/js/progress.js)

const DAY = 86400e3;
const WEEK = 7 * DAY;
const NOW = Date.UTC(2026, 11, 24, 12); // fixed, so that «Нове» and the pictures stay the same
const monday = (ms) => { const d = Math.floor(ms / DAY) * DAY; return d - ((new Date(d).getUTCDay() + 6) % 7) * DAY; };
const THIS_WEEK = monday(NOW);
// The day the game was linked: best battles count only after it, XP and badges count the earlier weeks too.
const LINKED = Date.UTC(2026, 8, 20);
// XP is floored once, on the sums.
const xpOf = (s) => Math.floor((1000 * s.battles + 500 * s.wins + s.gameXp) / 10);
const levelStart = (level) => 500 * level * (level - 1);
const levelOf = (xp) => Math.floor((1 + Math.sqrt(1 + xp / 125)) / 2);
// Code, name, unit after a number, icon, thresholds of the six steps.
const BADGES = [
  ['battles', 'Бойовий шлях', 'боїв', 'battles', [10, 100, 500, 2000, 5000, 15000]],
  ['wins', 'Переможець', 'перемог', 'trophy', [5, 50, 250, 1000, 2500, 7500]],
  ['damage', 'Важкий калібр', 'шкоди', 'flame', [10000, 100000, 500000, 2500000, 7500000, 20000000]],
  ['frags', 'Мисливець', 'фрагів', 'cross', [10, 100, 500, 2000, 5000, 15000]],
  ['spotted', 'Розвідник', 'засвічених танків', 'eye', [10, 100, 500, 2500, 7500, 20000]],
  ['survived', 'Живучість', 'боїв, у яких вижили', 'heart', [5, 30, 150, 600, 1500, 5000]],
  ['def', 'Захисник бази', 'очок захисту', 'shield', [50, 500, 2500, 10000, 25000, 75000]],
];
const SUMS = ['battles', 'wins', 'damage', 'frags', 'spotted', 'survived', 'def', 'gameXp'];
const BEST = [['damage', 'Шкода'], ['frags', 'Фраги'], ['spotted', 'Засвіт'], ['xp', 'Досвід']];

// Everything on every screen comes from this one pass over the weekly sums.
function progress(weeks) {
  const total = Object.fromEntries(SUMS.map((k) => [k, 0]));
  const reached = Object.fromEntries(BADGES.map(([code]) => [code, []]));
  const events = [];
  const best = {};
  const perWeek = [];
  let xp = 0;
  let level = 1;
  for (const w of weeks) {
    for (const k of SUMS) total[k] += w[k];
    const next = xpOf(total);
    perWeek.push({ week: w.week, battles: w.battles, xp: next - xp });
    xp = next;
    if (levelOf(xp) > level) {
      level = levelOf(xp);
      events.push({ week: w.week, level });
    }
    for (const [code, , , , steps] of BADGES) {
      while (reached[code].length < 6 && total[code] >= steps[reached[code].length]) {
        reached[code].push(w.week);
        events.push({ week: w.week, code, tier: reached[code].length });
      }
    }
    for (const [key] of BEST) if (w.week > LINKED && w.best?.[key] && !(best[key]?.value >= w.best[key].value)) best[key] = { ...w.best[key], week: w.week };
  }
  const badges = BADGES.map(([code]) => ({ code, value: total[code], tier: reached[code].length, reached: reached[code] }));
  return { total, xp, level, badges, events: events.reverse(), best, weeks: perWeek };
}

// ------------------------------------------------------------------ synthetic weeks

const VEH = {
  1: { n: 'T-54', t: 9, c: 'mediumTank' }, 2: { n: 'IS-3', t: 8, c: 'heavyTank' }, 3: { n: 'Leopard 1', t: 10, c: 'mediumTank' },
  4: { n: 'ELC EVEN 90', t: 8, c: 'lightTank' }, 5: { n: 'Strv 103B', t: 10, c: 'AT-SPG' }, 6: { n: 'Progetto 65', t: 10, c: 'mediumTank' },
};
function random(seed) {
  let s = seed;
  return () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
}
// `count` weeks up to the current one with about `pace` battles each; `quiet` is the share of empty weeks.
function synthetic(seed, count, pace, quiet = 0.1) {
  const r = random(seed);
  const around = (v, spread = 0.25) => Math.round(v * (1 - spread + 2 * spread * r()));
  return Array.from({ length: count }, (_, i) => {
    const week = THIS_WEEK - (count - 1 - i) * WEEK;
    const battles = i && i < count - 2 && r() < quiet ? 0 : Math.max(1, around(pace, 0.5));
    const w = {
      week, battles, wins: Math.min(battles, around(battles * 0.52, 0.2)), damage: around(battles * 1650), frags: around(battles * 0.95),
      spotted: around(battles * 1.15), survived: Math.min(battles, around(battles * 0.3)), def: around(battles * 0.9, 0.6), gameXp: around(battles * 760),
    };
    const top = (sum, typical, low, high) => ({ value: Math.min(sum, around((low + (high - low) * r() ** 3) * typical, 0)), tank_id: 1 + Math.floor(r() * 6) });
    w.best = battles ? {
      damage: top(w.damage, 1650, 1.8, 4.2), frags: top(w.frags, 1, 2, 7), spotted: top(w.spotted, 1, 2, 8), xp: top(w.gameXp, 760, 1.5, 2.9),
    } : null;
    return w;
  });
}

const ACCOUNTS = [
  { account_id: 501, nickname: 'TarasTank', is_primary: true, weeks: synthetic(7, 46, 45) },
  { account_id: 502, nickname: 'Taras_alt', is_primary: false, weeks: synthetic(11, 14, 9, 0.3) },
];
// Fewer than every first threshold.
const NEWCOMER = [{
  week: THIS_WEEK, battles: 3, wins: 2, damage: 4120, frags: 2, spotted: 3, survived: 1, def: 12, gameXp: 2310,
  best: { damage: { value: 2140, tank_id: 2 }, frags: { value: 1, tank_id: 2 }, spotted: { value: 2, tank_id: 4 }, xp: { value: 1020, tank_id: 2 } },
}];
const HUGE = synthetic(5, 220, 520, 0);
const ANNA = synthetic(23, 30, 21);

// ------------------------------------------------------------------ state

const app = document.getElementById('app');
const state = { demo: '', level: { achievements: 'private' }, tab: 'rewards' };
const parts = () => location.hash.replace(/^#\/?/, '').split('/');
const where = () => {
  const [, section = 'overview', id] = parts();
  return { section: section === 'friends' && id ? 'friend' : section, game: ACCOUNTS.find((a) => String(a.account_id) === id) || ACCOUNTS[0] };
};
const weeksOf = (game) => ({ new: NEWCOMER, big: HUGE, nobattles: [] }[state.demo] ?? game.weeks);

// ------------------------------------------------------------------ shared pieces

const dayMonth = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const dayShort = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const weekLabel = (start) => {
  const end = start + 6 * DAY;
  const a = new Date(start), b = new Date(end);
  const year = b.getUTCFullYear() === new Date(NOW).getUTCFullYear() ? '' : ` ${b.getUTCFullYear()} р.`;
  return `тиждень ${a.getUTCMonth() === b.getUTCMonth() ? `${a.getUTCDate()}–${dayMonth.format(end)}` : `${dayMonth.format(start)} – ${dayMonth.format(end)}`}${year}`;
};
const isNew = (week) => week >= THIS_WEEK - WEEK;
const NEW = '<span class="tag gold">Нове</span>';
const note = (name, html) => `<p class="me-note">${icon(name)}<span>${html}</span></p>`;
const bar = (share) => `<div class="bar" style="--c:var(--gold)"><i style="--w:${Math.max(0, Math.min(100, share * 100)).toFixed(1)}%"></i></div>`;
const nameOf = (code) => BADGES.find(([c]) => c === code);

// The markup of wn8Ring() in ui.js in gold: that one is tied to the WN8 scale.
function levelRing(level, share) {
  const len = 2 * Math.PI * 62;
  return `<div class="ring" style="--c:var(--gold)"><svg viewBox="0 0 150 150" aria-hidden="true"><circle class="track" cx="75" cy="75" r="62"/>
    <circle class="val" cx="75" cy="75" r="62" style="--len:${len.toFixed(1)};stroke-dasharray:${len.toFixed(1)};stroke-dashoffset:${(len * (1 - share)).toFixed(1)}"/></svg>
    <div class="center"><b>${num(level)}</b><span>рівень</span></div></div>`;
}
const levelShare = (p) => (p.xp - levelStart(p.level)) / (levelStart(p.level + 1) - levelStart(p.level));
const toNext = (p) => `до рівня ${fmt0(p.level + 1)} ще ${fmt0(levelStart(p.level + 1) - p.xp)} XP`;

function avatar(name, size = '') {
  let hue = 0;
  for (const ch of name) hue = (hue * 31 + ch.codePointAt(0)) % 360;
  const words = name.split(/[\s_.-]+/u).filter(Boolean);
  const initials = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2);
  return `<span class="ava ${size}" style="--h:${hue}" aria-hidden="true">${esc(initials.toUpperCase())}</span>`;
}

// ------------------------------------------------------------------ overview

const summed = (weeks) => Object.fromEntries(SUMS.map((k) => [k, weeks.reduce((n, w) => n + w[k], 0)]));
const inDays = (weeks, from, to) => summed(weeks.filter((w) => w.week >= THIS_WEEK - to * DAY && w.week < THIS_WEEK - from * DAY));

function progressCard(game) {
  if (state.demo === 'hidden') return '';
  const p = progress(game.weeks);
  return `<section class="me-panel"><div class="me-sec"><h2>Прогрес</h2><a class="link-b pg-all" href="#/me/achievements/${game.account_id}">Усі нагороди ${icon('next')}</a></div>
    <div class="me-hero-txt"><div class="me-eyebrow">Рівень ${fmt0(p.level)}</div>${bar(levelShare(p))}<p class="muted small">${toNext(p)}</p></div></section>`;
}

function overview(game) {
  const now = inDays(game.weeks, -7, 28), before = inDays(game.weeks, 28, 63);
  const wn8 = game.account_id === 501 ? 1874 : 1213;
  const band = bandInfo(wn8);
  const kpi = (label, get, digits, unit, code) => {
    const change = get(now) != null && get(before) != null ? get(now) - get(before) : null;
    return `<div class="me-kpi"><div class="k">${label}</div><div class="v">${num(get(now), code)}</div>
      <div class="d">${change == null ? '<span>за період</span>' : `${changeHtml(change, digits, unit)} <span>до попер. періоду</span>`}</div></div>`;
  };
  const wn8Kpi = `<div class="me-kpi"><div class="k">WN8 за період</div><div class="v">${wn8Html(wn8 + 42, '', 'sm')}</div><div class="d">${changeHtml(42, 0)} <span>до попер. періоду</span></div></div>`;
  // The most used tanks share the battles of the period; the rest of them went to other tanks.
  const tanks = [[1, 0.34, 2140], [2, 0.23, 1785], [3, 0.18, 1930], [5, 0.13, 2410], [4, 0.08, 1460]]
    .map(([tank, share, rating]) => [tank, Math.floor(now.battles * share), rating]);
  const last = Math.min(100, summed(game.weeks).battles);
  const recent = [[2, 1, 2840, 1960, '21:14'], [1, 0, 1310, 1120, '21:02'], [3, 1, 3975, 2710, '20:49'], [4, 1, 1105, 1540, '20:37'], [5, 0, 2260, 1680, '20:21']];
  return `<div class="me-grid"><section class="me-panel me-hero">${wn8Ring(wn8, 'Recent WN8')}<div class="me-hero-txt"><div class="me-eyebrow">Останні 100 боїв · ${fmt0(last)}</div>
      <div class="bar" style="--c:${accentFor(wn8)}"><i style="--w:${(band.progress * 100).toFixed(0)}%"></i></div><p class="muted small">до «${esc(band.next.label)}» ще ${fmt0(band.toNext)}</p>
      <div class="me-life"><div><span>WN8 за весь час (WG)</span><b>${wn8Html(1620, '', 'sm')}</b></div><div><span>Бої (WG)</span><b>${fmt0(18240)}</b></div><div><span>Вінрейт (WG)</span><b>${fmtPct(50.8)}</b></div></div>
      <p class="muted small">Recent WN8 і показники поруч рахуються з історії, яку записав TankPulse. «Весь час»: публічні дані Wargaming.</p></div></section>
    <section class="me-panel"><div class="me-sec"><h2>Динаміка показників</h2>${segment('range', 'Період', [[7, '7 днів'], [30, '30 днів'], [90, '90 днів']], 30)}</div>
      <div class="me-kpis fade">${kpi('Бої', (r) => r.battles, 0, '', '0')}${kpi('Вінрейт', (r) => pct(r.wins, r.battles), 1, ' п.п.', 'p')}${kpi('Сер. шкода', (r) => per(r.damage, r.battles), 0, '', '0')}
      ${kpi('Фраги / бій', (r) => per(r.frags, r.battles), 2, '', '2')}${kpi('Засвіти / бій', (r) => per(r.spotted, r.battles), 2, '', '2')}${kpi('Виживання', (r) => pct(r.survived, r.battles), 1, ' п.п.', 'p')}${wn8Kpi}
      ${kpi('Сер. досвід', (r) => per(r.gameXp, r.battles), 0, '', '0')}</div></section></div>
    ${progressCard(game)}
    <section class="me-panel"><div class="me-sec"><h2>WN8 у часі</h2><span class="muted small">30 днів</span></div><div class="me-chart me-chart-wrap" data-chart></div></section>
    <section class="me-panel me-chart"><div class="me-sec"><h2>Бої за день</h2></div><div data-daily></div></section>
    <div class="me-two"><section class="me-panel"><div class="me-sec"><h2>Останні бої</h2><a class="link-b">Уся історія ${icon('next')}</a></div>
        <div class="me-rb"><div class="me-rb-row me-rb-head" aria-hidden="true"><span>Дата</span><span>Танк</span><span>Результат</span><span>Шкода</span><span>WN8</span></div>
        ${recent.map(([tank, won, damage, rating, time]) => `<a class="me-rb-row"><span class="me-rb-t">23 груд. ${time}</span>${tankHtml(VEH, tank, false)}
          <span class="me-rb-r">${resultHtml({ battles: 1, wins: won, losses: 1 - won })}</span><span class="num"><span class="sr-only">Шкода </span>${fmt0(damage)}</span>${wn8Html(rating, '', 'sm')}</a>`).join('')}</div></section>
      <div class="me-stack"><section class="me-panel"><div class="me-sec"><h2>Найчастіші танки</h2><a class="link-b">Усі ${icon('next')}</a></div><div class="me-tl">
          ${tanks.map(([tank, battles, rating]) => `<div class="me-tl-row">${tankHtml(VEH, tank, false)}<span class="muted small num">${fmt0(battles)} боїв</span>${wn8Html(rating, '', 'sm')}</div>`).join('')}</div></section>
        <section class="me-panel me-status"><div class="me-sec"><h2>Збір статистики</h2></div>
          <div class="me-status-row"><span class="tag good"><i class="dot-s"></i>Збір увімкнено</span><span class="muted small">Нові бої записуються автоматично.</span></div>
          <a class="btn sm">Керувати акаунтами</a></section></div></div>`;
}

function drawCharts(game) {
  const chart = app.querySelector('[data-chart]');
  if (!chart) return;
  const r = random(game.account_id);
  const series = [];
  const days = [];
  for (let ms = Math.floor(NOW / DAY) * DAY - 29 * DAY; ms <= NOW; ms += DAY) {
    const w = game.weeks.find((x) => x.week === monday(ms));
    const count = w ? Math.round((w.battles / (w.week === THIS_WEEK ? 4 : 7)) * (0.4 + 1.2 * r())) : 0;
    days.push({ ms, count });
    if (count) series.push({ t: ms + DAY / 2, wn8: Math.round(1500 + 700 * r()), battles: count, wr: 40 + 20 * r(), dmg: 1300 + 700 * r() });
  }
  const rolling = series.map((s, i) => ({ t: s.t, wn8: Math.round(series.slice(Math.max(0, i - 6), i + 1).reduce((n, x) => n + x.wn8, 0) / Math.min(i + 1, 7)) }));
  renderWn8Chart(chart, series, rolling, 'Ковзний WN8, ≈100 боїв', null, null, { height: 164 });
  const max = Math.max(1, ...days.map((d) => d.count));
  app.querySelector('[data-daily]').innerHTML = `<div class="me-daily" role="img" aria-label="${esc(days.map((d) => `${dayShort.format(d.ms)}: ${d.count}`).join(', '))}">
    ${days.map((d, i) => `<i style="height:${(100 * d.count) / max}%;--i:${Math.min(i, 40)}" title="${esc(dayShort.format(d.ms))}: ${d.count}"></i>`).join('')}</div>
    <div class="me-daily-axis"><span>${dayShort.format(days[0].ms)}</span><span>${dayShort.format(days.at(-1).ms)}</span></div>`;
}

// ------------------------------------------------------------------ achievements

function badgeRow({ code, value, tier, reached }) {
  const [, name, unit, glyph, steps] = nameOf(code);
  const full = tier === steps.length;
  const text = full ? `Усі ступені отримано · ${unit}: ${fmt0(value)}` : `${fmt0(value)} із ${fmt0(steps[tier])} ${unit}`;
  return `<li><span class="r-ico${tier ? ' wg' : ''}">${icon(glyph)}</span><div class="me-who">
    <b>${esc(name)}${tier ? ` ${tierRoman(tier)}` : ''} ${tier && isNew(reached[tier - 1]) ? NEW : ''}</b>
    ${bar(full ? 1 : value / steps[tier])}<p class="muted small">${text}</p></div></li>`;
}

function eventRow({ week, level, code, tier }) {
  const [, name, , glyph] = code ? nameOf(code) : [];
  const title = code ? `${name} ${tierRoman(tier)}` : `Рівень ${fmt0(level)}`;
  return `<li><span class="r-ico wg">${icon(code ? glyph : 'star')}</span><div class="me-who"><b>${esc(title)} ${isNew(week) ? NEW : ''}</b><p class="muted small">${weekLabel(week)}</p></div></li>`;
}

// The last 26 weeks, the empty ones too.
function weekBars(weeks) {
  const by = new Map(weeks.map((w) => [w.week, w.xp]));
  const list = Array.from({ length: 26 }, (_, i) => ({ week: THIS_WEEK - (25 - i) * WEEK })).map((w) => ({ ...w, xp: by.get(w.week) ?? 0 }));
  const max = Math.max(1, ...list.map((w) => w.xp));
  const top = list.reduce((a, b) => (b.xp > a.xp ? b : a));
  const sum = list.reduce((n, w) => n + w.xp, 0);
  return `<div><div class="me-daily" role="img" aria-label="${esc(list.map((w) => `${weekLabel(w.week)}: ${fmt0(w.xp)} XP`).join(', '))}">
      ${list.map((w, i) => `<i style="height:${(100 * w.xp) / max}%;--i:${i}" title="${esc(`${weekLabel(w.week)}: ${fmt0(w.xp)} XP`)}"></i>`).join('')}</div>
    <div class="me-daily-axis"><span>${dayShort.format(list[0].week)}</span><span>${dayShort.format(list.at(-1).week)}</span></div></div>
    <p class="muted small">За 26 тижнів ${fmt0(sum)} XP. Найбільше за тиждень: ${fmt0(top.xp)} XP, ${weekLabel(top.week)}.</p>`;
}

const only = (inner) => `<section class="me-panel">${inner}</section>`;
// The root of a new section, as the reference asks: cards 16px apart, targets at least 44px.
const achievementsSection = (game) => `<section class="me-stack me-touch" aria-label="Досягнення">${achievements(game)}</section>`;
function achievements(game) {
  if (state.demo === 'nogame') {
    return only(emptyHtml('tank', 'Прив’яжіть WG-акаунт', 'Профіль поки без гри: досягнень немає. Прив’язка підтверджується входом через Wargaming (EU), після неї TankPulse починає збирати бої цього акаунта.',
      '<a class="btn gold">Перейти до WG-акаунтів</a>'));
  }
  if (state.demo === 'loading') return only(loading('Завантажуємо досягнення…'));
  if (state.demo === 'error') return only(failure('Не вдалося завантажити досягнення. Спробуйте ще раз.', 'achievements'));
  const p = progress(weeksOf(game));
  if (!p.total.battles) {
    return only(emptyHtml('medal', 'Досягнень ще немає', 'Вони з’являться після першого записаного бою цього акаунта', `<a class="btn">Керувати акаунтами</a>`));
  }
  return `<div class="me-grid"><section class="me-panel me-hero">${levelRing(p.level, levelShare(p))}<div class="me-hero-txt">
      <h2 class="sr-only">Рівень</h2><div class="me-eyebrow">Усього ${fmt0(p.xp)} XP</div>${bar(levelShare(p))}<p class="muted small">${toNext(p)}</p>
      ${note('info', 'XP: 100 за бій, ще 50 за перемогу і 1 за кожні 10 досвіду гри')}
      ${state.demo === 'stale' ? note('clock', 'Показано попередні числа: денний обсяг перегляду вичерпано, він оновиться опівночі за UTC') : ''}</div></section>
    <section class="me-panel"><div class="me-sec"><h2>Найкращі бої</h2></div>
      <div class="me-kpis">${BEST.map(([key, label]) => {
    const b = p.best[key];
    return `<div class="me-kpi"><div class="k">${label}</div><div class="v">${b ? num(b.value) : '<span class="muted">немає</span>'}</div>
          <div class="d">${b ? `<span>${esc(VEH[b.tank_id].n)}<br>${weekLabel(b.week)}</span>` : ''}</div></div>`;
  }).join('')}</div>
      ${note('lock', 'Лише окремі бої, записані після прив’язки акаунта. Цю картку бачите тільки ви')}</section></div>
    <div class="me-two"><section class="me-panel"><div class="me-sec"><h2>Нагороди</h2><span class="count">${p.badges.reduce((n, b) => n + b.tier, 0)} із ${BADGES.length * 6}</span></div>
        <ul class="rows pg-badges">${p.badges.map(badgeRow).join('')}</ul></section>
      <div class="me-stack"><section class="me-panel me-chart"><div class="me-sec"><h2>XP по тижнях</h2></div>${weekBars(p.weeks)}</section>
        <section class="me-panel"><div class="me-sec"><h2>Останні отримані</h2></div>
          ${p.events.length ? `<ul class="rows">${p.events.slice(0, 5).map(eventRow).join('')}</ul>`
    : emptyHtml('star', 'Поки нічого', 'Тут з’являться нові рівні й ступені нагород')}</section></div></div>`;
}

// ------------------------------------------------------------------ a friend

const FRIEND_TABS = [['stats', 'Статистика'], ['compare', 'Порівняння'], ['battles', 'Історія боїв'], ['friends', 'Друзі'], ['rewards', 'Нагороди']];

// What the server would answer: the level and the steps, nothing else reaches the page.
const forFriend = (weeks) => { const p = progress(weeks); return { level: p.level, badges: p.badges.filter((b) => b.tier).map(({ code, tier }) => ({ code, tier })) }; };

function friendPanel() {
  if (state.tab !== 'rewards') return only(emptyHtml('info', 'Цієї вкладки в прототипі немає', 'Вона лишається такою, як на сайті'));
  if (state.demo === 'loading') return only(loading('Завантажуємо нагороди…'));
  if (state.demo === 'error') return only(failure('Не вдалося завантажити нагороди. Спробуйте ще раз.', 'rewards'));
  if (state.demo === 'closed') return only(emptyHtml('medal', 'Нагород для показу немає', 'Друг ще не відкрив їх або поки не має записаних боїв'));
  const data = forFriend(ANNA);
  return `<section class="me-panel me-hero">${levelRing(data.level, 1)}<div class="me-hero-txt"><h2 class="sr-only">Рівень</h2>
      <div class="me-eyebrow">Рівень друга</div><p class="muted small">Друзі бачать лише рівень і ступені нагород</p></div></section>
    <section class="me-panel"><div class="me-sec"><h2>Нагороди</h2></div>${data.badges.length ? `<ul class="rows">${data.badges.map(({ code, tier }) => {
    const [, name, , glyph] = nameOf(code);
    return `<li><span class="r-ico wg">${icon(glyph)}</span><div class="me-who"><b>${esc(name)} ${tierRoman(tier)}</b><p class="muted small">Ступінь ${tier} із 6</p></div></li>`;
  }).join('')}</ul>` : emptyHtml('medal', 'Ступенів ще немає', 'Вони з’являться, коли друг їх отримає')}</section>`;
}

const friend = () => `<section class="me-stack me-touch friends-panel friend-page" aria-label="Сторінка друга">
  <div class="me-panel rt-card"><a class="link-b rt-back">${icon('back')}До друзів</a><div class="rt-stack">
    <div class="rt-head">${avatar('Анна Мельник', 'lg')}<div class="me-who"><h2 tabindex="-1">Анна Мельник</h2><p>Важкі танки й тихі вечори</p>
      <div class="me-meta"><span>${icon('users')}Друзі з 3 жовтня 2026 р.</span><span>${icon('tank')}AnnaArmor · EU</span></div></div>
      <div class="me-acts"><details class="me-menu"><summary class="btn sm" aria-label="Інші дії — Анна Мельник">${icon('dots')}</summary><div><button class="btn sm danger-t" type="button">Видалити з друзів</button><button class="btn sm danger-t" type="button">Заблокувати</button></div></details></div></div>
    <div class="me-seg me-tabs" role="tablist" aria-label="Розділи друга">${FRIEND_TABS.map(([key, title]) =>
    `<button id="friend-tab-${key}" type="button" role="tab" aria-controls="friend-tab-panel" data-tab="${key}" class="${key === state.tab ? 'on' : ''}" aria-selected="${key === state.tab}" tabindex="${key === state.tab ? 0 : -1}">${title}</button>`).join('')}</div></div></div>
  <div id="friend-tab-panel" class="me-stack" role="tabpanel" aria-labelledby="friend-tab-${state.tab}">${friendPanel()}</div></section>`;

// ------------------------------------------------------------------ settings

// Title, hint and the offered levels, as in profile.js with the plan's changes to «Досягнення».
const PRIVACY = [
  ['profile', 'Профіль', 'Опис. Ім’я й аватар друзі бачать завжди', 'friends'], ['games', 'Ігрові акаунти', 'Ніки й регіони', 'friends'],
  ['stats', 'Статистика', 'Рейтинг друзів, показники, порівняння', 'friends'],
  ['battles', 'Історія боїв', 'Кожен бій: точний час, танк, результат і всі показники, також до прив’язки акаунта. З боїв видно й статистику', 'friends'],
  ['battle_details', 'Деталі боїв', 'Карта, таймлайн, склад'], ['friends', 'Друзі', 'Список друзів і ваше місце в списках ваших друзів', 'friends'],
  ['achievements', 'Досягнення', 'Рівень і нагороди. З них приблизно видно, скільки ви граєте', 'friends'],
  ['leaderboard', 'Рейтинги', 'Вас немає в рейтингу всіх гравців. <a href="#/me/ratings">Перейти до рейтингу</a>'],
];
const settings = () => `<div class="me-two"><div class="me-stack"><form class="me-panel" data-still><div class="me-sec"><h2>Профіль</h2></div><div class="me-form">
    <label class="me-lab">Ім’я в профілі<span class="small">до 32 символів, без &lt; &gt;</span><input value="Тарас Коваль" autocomplete="off"><em class="me-count">12/32</em></label>
    <label class="me-lab">Короткий опис<span class="small">до 280 символів, переноси дозволені, без &lt; &gt;</span><textarea rows="3">Граю вечорами на середніх танках</textarea><em class="me-count">32/280</em></label>
    <div class="me-form-foot"><button class="btn gold" type="submit">Зберегти профіль</button></div></div></form></div>
  <form class="me-panel" data-privacy><div class="me-sec"><h2>Приватність</h2></div><div class="me-priv">${PRIVACY.map(([key, title, hint, open]) => {
    const chosen = state.level[key] ?? (['profile', 'games', 'stats', 'friends'].includes(key) ? 'friends' : 'private');
    return `<div class="me-priv-row"><div><b>${title}</b><small>${hint}</small></div><div class="me-seg" role="radiogroup" aria-label="${title}">${(open ? [['private', 'Лише я'], ['friends', 'Друзі']] : [['private', 'Лише я']])
      .map(([value, label]) => `<label><input type="radio" name="${key}" value="${value}"${value === chosen ? ' checked' : ''}>${label}</label>`).join('')}</div></div>`;
  }).join('')}</div>
    ${note('lock', 'Рівень «Друзі» діє одразу: друзі бачать ці розділи на вашій сторінці. У досягненнях друзі бачать лише рівень і ступені нагород основного акаунта, без XP, чисел, дат і найкращих боїв.')}
    <div class="me-form-foot"><button class="btn gold" type="submit">Зберегти приватність</button><span class="me-status-line" role="status"></span></div></form></div>`;

// ------------------------------------------------------------------ frame

const SECTIONS = [
  ['overview', 'Огляд', 'home'], ['stats', 'Статистика', 'chart'], ['battles', 'Історія боїв', 'list'], ['friends', 'Друзі', 'users'],
  ['ratings', 'Рейтинги', 'trophy'], ['games', 'WG-акаунти', 'tank'], ['settings', 'Налаштування', 'gear'], ['security', 'Безпека', 'shield'],
];
const DEMOS = {
  overview: [['', 'Дані'], ['hidden', 'Картка «Прогрес» прихована']],
  achievements: [['', 'Дані'], ['new', 'Нова людина'], ['nobattles', 'Немає боїв'], ['nogame', 'Немає WG-акаунта'], ['loading', 'Завантаження'], ['error', 'Помилка'], ['stale', 'Попередні числа'], ['big', 'Дуже великі числа']],
  friend: [['', 'Дані'], ['closed', 'Закрито або порожньо'], ['loading', 'Завантаження'], ['error', 'Помилка']],
};
const CONTENT = { overview, achievements: achievementsSection, friend, settings };

// The one of reveal() in profile.js.
function reveal(container) {
  container.querySelectorAll(':scope > .me-panel, :scope > form, .me-grid > *, .me-two > .me-panel, .me-two > form, .me-stack > .me-panel').forEach((el, i) => {
    el.classList.add('rise');
    el.style.setProperty('--i', Math.min(i, 8));
  });
}

document.querySelector('.top-me').innerHTML = `<a class="auth-link top-bell" href="#/me/notifications" aria-label="Сповіщення">${icon('bell')}</a><a class="auth-link" href="#/me/overview">Акаунт</a>`;

function draw(entrance) {
  const { section, game } = where();
  const nogame = section === 'achievements' && state.demo === 'nogame';
  const menu = section === 'achievements' ? 'overview' : section === 'friend' ? 'friends' : section;
  const pills = nogame ? '' : `${section === 'friend' ? '' : `<nav class="me-pills" aria-label="Статистика акаунта">${ACCOUNTS.map((a) =>
    `<a href="#/me/${section}/${a.account_id}"${a === game ? ' aria-current="true"' : ''}>${esc(a.nickname)}${a.is_primary ? ' ★' : ''}</a>`).join('')}</nav>`}
    <div class="me-tags"><span class="tag good"><i class="dot-s"></i>Збір увімкнено</span><span class="tag good">${icon('puzzle')}BattleSync: ключ є</span></div>`;
  const content = CONTENT[section] ? CONTENT[section](game) : only(emptyHtml('info', 'Цієї вкладки в прототипі немає', 'Вона лишається такою, як на сайті'));
  const rise = entrance ? ' rise' : '';
  app.innerHTML = `<div class="me-view" data-section="${section === 'friend' ? 'friends' : section}">
    <header class="me-strip me-identity${rise}">${avatar('Тарас Коваль')}<div class="me-id"><h1>Тарас Коваль</h1><p>Граю вечорами на середніх танках</p>
      <div class="me-meta"><span>${icon('calendar')}З нами з 20 вересня 2026 р.</span>${nogame ? '' : `<span>${icon('tank')}TarasTank · EU</span>`}</div></div><div class="me-side">${pills}</div></header>
    <div class="me-navigation${rise}" style="--i:1"><nav aria-label="Розділи профілю">${SECTIONS.map(([key, title, glyph]) =>
    `<a href="#/me/${key}${['friends', 'ratings'].includes(key) ? '' : '/' + game.account_id}"${key === menu ? ' aria-current="page"' : ''}>${icon(glyph)}<span>${title}</span></a>`).join('')}</nav></div>
    <div class="me-content">${content}</div></div>
    <details class="rt-demo" open><summary>Прототип · стан екрана</summary><div>${(DEMOS[section] || []).map(([key, text]) => `<button class="btn" type="button" data-demo="${key}" aria-pressed="${state.demo === key}">${text}</button>`).join('')}</div>
    <div>${[['#/me/overview', 'Огляд'], ['#/me/achievements', 'Досягнення'], ['#/me/friends/anna', 'Сторінка друга'], ['#/me/settings', 'Налаштування']].map(([href, text]) => `<a class="btn" href="${href}">${text}</a>`).join('')}</div></details>`;
  const panel = app.querySelector('.me-content');
  drawCharts(game);
  if (entrance) {
    reveal(panel);
    countUp(panel, 1200);
  }
}

app.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const { demo, tab, friendsRetry } = button.dataset;
  if (demo !== undefined || friendsRetry) {
    state.demo = friendsRetry ? '' : demo;
    draw(false);
    app.querySelectorAll('.me-content .me-panel:not(.rt-card)').forEach((el, i) => play(el, appear, 280, Math.min(i, 8) * 55));
  } else if (tab && tab !== state.tab) {
    state.tab = tab;
    draw(false);
    app.querySelectorAll('#friend-tab-panel .me-panel').forEach((el, i) => play(el, appear, 280, i * 55));
    app.querySelector('#friend-tab-' + tab).focus({ preventScroll: true });
  }
});
app.addEventListener('keydown', (event) => {
  const index = FRIEND_TABS.findIndex(([key]) => key === event.target.dataset.tab);
  const next = index < 0 ? null : nextTab(event.key, index, FRIEND_TABS.length);
  if (next == null) return;
  event.preventDefault();
  app.querySelector('#friend-tab-' + FRIEND_TABS[next][0]).click();
});
app.addEventListener('change', (event) => { if (event.target.closest('[data-privacy]')) state.level[event.target.name] = event.target.value; });
app.addEventListener('submit', (event) => {
  event.preventDefault();
  const status = event.target.querySelector('[role=status]');
  if (status) status.textContent = 'Зміни збережено.';
});
addEventListener('hashchange', () => { Object.assign(state, { demo: '', tab: 'rewards' }); draw(true); scrollTo(0, 0); });
draw(true);
