// Player Center: the private owner profile at #/me/* (Phase 05, concept D). WG accounts and security
// are drawn by auth.js (viewAccount); everything else is here and talks only to /api/me/*.
import {
  UNCONFIRMED, UNSENT, adoptSession, authConfig, call, inviteWayBack, paintSocialIndicators, readOwn, refreshSocialSummary, returnToInvite, send,
  viewAccount,
} from './auth.js?v=my3u5p0i';
import { loadProgress, progressSlot, viewAchievements } from './achievements.js?v=my3u5p0i';
import { viewRatings } from './boards.js?v=my3u5p0i';
import { readBattle } from './battledata.js?v=my3u5p0i';
import { CONFIG } from './config.js?v=my3u5p0i';
import { tooMany, viewFriends } from './friends.js?v=my3u5p0i';
import { viewModeration } from './moderation.js?v=my3u5p0i';
import { noticeSettings, viewNotifications } from './notifications.js?v=my3u5p0i';
import { viewFriend } from './friend.js?v=my3u5p0i';
import { battleHead, battleRows, historySegments, nextSort, option, resultHtml, tankOptions, timeShort } from './history.js?v=my3u5p0i';
import { rollingWn8, summarize } from './wn8.js?v=my3u5p0i';
import {
  accentFor, ago, bandInfo, changeHtml, countUp, emptyHtml as empty, esc, fmt0, fmt2, fmtDate, fmtPct, icon, num, pct, per, renderWn8Chart, segment,
  tankHtml, wn8Html, wn8Ring,
} from './ui.js?v=my3u5p0i';

const SECTIONS = [
  ['overview', 'Огляд', 'home'], ['stats', 'Статистика', 'chart'], ['battles', 'Історія боїв', 'list'],
  ['friends', 'Друзі', 'users'], ['ratings', 'Рейтинги', 'trophy'], ['games', 'WG-акаунти', 'tank'], ['settings', 'Налаштування', 'gear'],
  ['security', 'Безпека', 'shield'],
];
// The bell of the header leads to the notifications, the card of «Огляд» to the rewards: sections without a tab.
// The shield of the header leads to moderation, for a role only.
const SECTION_IDS = [...SECTIONS.map(([key]) => key), 'notifications', 'achievements', 'moderation'];
// Sections about other people: no account in the address, and app.js refreshes them when the person returns.
const SOCIAL = ['friends', 'ratings'];
const PRIVACY = {
  profile: ['Профіль', 'Опис. Ім’я й аватар друзі бачать завжди'], games: ['Ігрові акаунти', 'Ніки й регіони'], stats: ['Статистика', 'Рейтинг друзів, показники, порівняння'],
  battles: ['Історія боїв', 'Кожен бій: точний час, танк, результат і всі показники, також до прив’язки акаунта. З боїв видно й статистику'], battle_details: ['Деталі боїв', 'Карта, таймлайн, склад'], friends: ['Друзі', 'Список друзів і ваше місце в списках ваших друзів'],
  achievements: ['Нагороди', 'Рівень і ступені нагород. З них приблизно видно, скільки ви граєте'], leaderboard: ['Рейтинги', ''],
};
const LEVELS = { private: 'Лише я', friends: 'Друзі', public: 'Усі' };
const TRACKING = {
  collecting: ['good', 'Збір увімкнено'], starting: ['warn', 'Збір запускається'], paused: ['warn', 'Збір на паузі'], stopped: ['bad', 'Збір вимкнено'],
};
// Sixteen built-in avatars (kind "builtin", id 1..16): flat emblems on a hue-derived gradient. No uploads in Phase 05.
const EMBLEMS = [
  '<path d="M4 18h16l-2 3H6z"/><path d="M7 18v-5h8l2 5"/><path d="M11 13v-3h3M14 11.5h6"/>', '<path d="M12 3l8 4v6c0 4-3 7-8 8-5-1-8-4-8-8V7z"/>',
  '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>', '<path d="M12 3l2.5 6H21l-5 4 2 7-6-4-6 4 2-7-5-4h6.5z"/>',
  '<path d="M3 17l5-9 4 6 3-4 6 7z"/>', '<path d="M5 20V8l7-5 7 5v12"/><path d="M9 20v-6h6v6"/>', '<path d="M4 12h16M12 4v16"/><circle cx="12" cy="12" r="7"/>',
  '<path d="M6 4v16M6 5h12l-3 4 3 4H6"/>', '<path d="M12 3c4 4 6 7 6 10a6 6 0 0 1-12 0c0-3 2-6 6-10z"/>', '<path d="M3 12l9-8 9 8-9 8z"/>',
  '<path d="M4 8l8-4 8 4-8 4zM4 12l8 4 8-4M4 16l8 4 8-4"/>', '<circle cx="9" cy="9" r="4"/><circle cx="16" cy="16" r="4"/>',
  '<path d="M4 20L12 4l8 16-8-4z"/>', '<path d="M12 3v18M3 12h18M6 6l12 12M18 6L6 18"/>', '<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 12h6"/>',
  '<path d="M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z"/>',
];
const HUES = [32, 210, 150, 8, 265, 190, 340, 85, 20, 230, 120, 300, 50, 170, 0, 250];
const DAY = 86400;
const dayShort = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dayShortLocal = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short' });
// Staggered entrance for the panels of a section; the site's .rise animation honours prefers-reduced-motion.
export function reveal(container) {
  container.querySelectorAll(':scope > .me-panel, :scope > form, .me-grid > *, .me-two > .me-panel, .me-two > form, .me-stack > .me-panel').forEach((el, i) => {
    el.classList.add('rise');
    el.style.setProperty('--i', Math.min(i, 8));
  });
}
const idx = (i) => `style="--i:${Math.min(i, 12)}"`;
const route = (section, game) => `#/me/${section}${game ? '/' + game : ''}`;
const api = (path, params, signal) => call('/api/me/' + path + (params ? '?' + new URLSearchParams(params) : ''), { signal });

// ----------------------------------------------------------------- shared blocks

export function avatar(profile, size = '') {
  const { kind, id } = profile.avatar;
  if (kind === 'builtin' && EMBLEMS[id - 1]) {
    return `<span class="ava ${size}" style="--h:${HUES[id - 1]}" data-avatar="${Number(id)}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${EMBLEMS[id - 1]}</svg></span>`;
  }
  let hue = 0;
  for (const ch of profile.name || '?') hue = (hue * 31 + ch.codePointAt(0)) % 360;
  return `<span class="ava ${size}" style="--h:${hue}" data-avatar="0" aria-hidden="true">${esc(profile.initials || '?')}</span>`;
}

const trackTag = (game) => {
  const [tone, text] = TRACKING[game.tracking] || ['', game.tracking];
  return `<span class="tag ${tone}"><i class="dot-s"></i>${esc(text)}</span>`;
};
const syncTag = (game) => (game.tokens.length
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

function drawStrip(root) {
  const { profile, games, game, section, switchable } = root.ctx;
  const pills = switchable && games.length > 1
    ? `<nav class="me-pills" aria-label="Статистика акаунта">${games.map((g) =>
      `<a href="${route(section, g.account_id)}"${game && g.account_id === game.account_id ? ' aria-current="true"' : ''}>${esc(g.nickname)}${g.is_primary ? ' ★' : ''}</a>`).join('')}</nav>` : '';
  const primary = profile.primary_game;
  root.querySelector('.me-identity').innerHTML = `${avatar(profile)}
    <div class="me-id"><h1>${esc(profile.name || 'Профіль')}</h1><p>${profile.bio ? esc(profile.bio) : 'Опис не заповнено.'}</p>
      <div class="me-meta"><span>${icon('calendar')}З нами з ${fmtDate(profile.created_at)}</span>${primary ? `<span>${icon('tank')}${esc(primary.nickname)} · EU</span>` : ''}</div></div>
    <div class="me-side">${pills}${game ? `<div class="me-tags">${trackTag(game)}${syncTag(game)}</div>` : ''}</div>`;
}

// -------------------------------------------------------------------- statistics

const KPI = [
  ['Бої', (r) => r.battles, fmt0, 0, '', '0'],
  ['Вінрейт', (r) => pct(r.wins, r.battles), fmtPct, 1, ' п.п.', 'p'],
  ['Сер. шкода', (r) => per(r.damage, r.battles), fmt0, 0, '', '0'],
  ['Фраги / бій', (r) => per(r.frags, r.battles), fmt2, 2, '', '2'],
  ['Засвіти / бій', (r) => per(r.spotted, r.battles), fmt2, 2, '', '2'],
  ['Виживання', (r) => pct(r.survived, r.battles), fmtPct, 1, ' п.п.', 'p'],
  ['WN8 за період', (r) => r.wn8, (v) => wn8Html(v, '', 'sm'), 0, ''],
  ['Сер. досвід', (r) => per(r.xp, r.battles), fmt0, 0, '', '0'],
];

function delta(current, previous, digits, unit) {
  if (current == null || previous == null) return '';
  const change = current - previous;
  return changeHtml(change, digits, unit) + (Math.abs(change) < 10 ** -digits / 2 ? '' : ' <span>до попер. періоду</span>');
}

function kpis(current, expected, previous) {
  const now = summarize(current, expected);
  const before = previous && summarize(previous, expected);
  return `<div class="me-kpis fade">${KPI.map(([label, get, format, digits, unit, code]) => `<div class="me-kpi"><div class="k">${label}</div>
    <div class="v">${code ? num(get(now), code) : format(get(now))}</div><div class="d">${before ? delta(get(now), get(before), digits, unit) : '<span>за період</span>'}</div></div>`).join('')}</div>`;
}

function dailySeries(rows, expected) {
  const groups = Map.groupBy(rows, (row) => row.day);
  return [...groups].sort((a, b) => a[0] - b[0]).map(([day, tanks]) => {
    const s = summarize(tanks, expected);
    return { day, t: day * 1000 + DAY * 500, wn8: s.wn8, battles: s.battles, wr: pct(s.wins, s.battles), dmg: per(s.damage, s.battles) };
  });
}

// Rolling WN8 over about 100 battles, computed from the per-day aggregates (the API has no per-battle series for a period).
function rollingSeries(rows, expected) {
  const sorted = rows.slice().sort((a, b) => a.day - b.day).map((row) => ({ ...row, ts: row.day + DAY / 2 }));
  const latest = new Map();
  for (const point of rollingWn8(sorted, expected, 100)) {
    if (point.battles >= 100 && point.wn8 != null) latest.set(Math.floor(point.ts / DAY), { t: point.ts * 1000, wn8: point.wn8 });
  }
  return [...latest.values()];
}

function drawCharts(panel, rows, expected, from, to) {
  const chart = panel.querySelector('[data-chart]');
  const daily = panel.querySelector('[data-daily]');
  if (!chart) return;
  if (rows === null) {
    chart.innerHTML = '<p class="muted">Для графіків виберіть коротший період або один танк.</p>';
    daily.innerHTML = '';
    return;
  }
  const series = dailySeries(rows, expected);
  renderWn8Chart(chart, series, rollingSeries(rows, expected), 'Ковзний WN8, ≈100 боїв', null, null, { height: 164 });
  const first = Math.floor(from / DAY) * DAY, last = Math.floor((to - 1) / DAY) * DAY;
  const counts = new Map(series.map((s) => [s.day, s.battles]));
  const days = Array.from({ length: (last - first) / DAY + 1 }, (_, i) => ({ day: first + i * DAY, count: counts.get(first + i * DAY) ?? 0 }));
  const max = Math.max(1, ...days.map((d) => d.count));
  daily.innerHTML = `<div class="me-daily" role="img" aria-label="${esc(days.map((d) => `${dayShort.format(d.day * 1000)}: ${d.count}`).join(', '))}">
    ${days.map((d, i) => `<i style="height:${100 * d.count / max}%;--i:${Math.min(i, 40)}" title="${esc(dayShort.format(d.day * 1000))}: ${d.count}"></i>`).join('')}</div>
    <div class="me-daily-axis"><span>${dayShort.format(first * 1000)}</span><span>${dayShort.format(last * 1000)}</span></div>`;
}

function recentRows(items, state, game) {
  return items.map((b, i) => `<a class="me-rb-row" ${idx(i)} href="${route('battles', game)}">
    <span class="me-rb-t">${dayShortLocal.format(b.ts * 1000)} ${timeShort.format(b.ts * 1000)}</span>${tankHtml(state.veh, b.tank_id, false)}
    <span class="me-rb-r">${resultHtml(b)}</span><span class="num"><span class="sr-only">Шкода </span>${fmt0(b.damage)}</span>
    ${wn8Html(summarize([b], state.ev).wn8, '', 'sm')}</a>`).join('');
}

function tankRows(rows, state, key, ascending) {
  const sort = {
    battles: (r) => r.battles, wn8: (r) => summarize([r], state.ev).wn8 ?? -1, wr: (r) => pct(r.wins, r.battles),
    dmg: (r) => per(r.damage, r.battles), frags: (r) => per(r.frags, r.battles), surv: (r) => pct(r.survived, r.battles),
  }[key];
  return rows.slice().sort((a, b) => (ascending ? 1 : -1) * (sort(a) - sort(b))).map((r, i) => `<tr ${idx(i)}><th scope="row">${tankHtml(state.veh, r.tank_id, false)}</th>
    <td class="num">${fmt0(r.battles)}</td><td class="num">${wn8Html(summarize([r], state.ev).wn8, '', 'sm')}</td><td class="num">${fmtPct(pct(r.wins, r.battles))}</td>
    <td class="num">${fmt0(per(r.damage, r.battles))}</td><td class="num">${fmt2(per(r.frags, r.battles))}</td><td class="num">${fmtPct(pct(r.survived, r.battles))}</td></tr>`).join('');
}

async function statistics(panel, game, state, section, signal) {
  const overview = section === 'overview';
  const id = game.account_id;
  const [recent, lifetime] = overview ? await Promise.all([
    api('stats', { game: id }, signal),
    api('lifetime', { game: id }, signal),
  ]) : [];
  const base = overview ? null : await api('stats', { game: id, from: 0 }, signal);
  const ui = { range: 30, tank: '', sortKey: 'battles', ascending: false };
  const rangeSegment = () => segment('range', 'Період', [[7, '7 днів'], [30, '30 днів'], [90, '90 днів']], ui.range);
  let hero = '';
  if (overview) {
    const recentWn8 = summarize(recent.tanks, state.ev).wn8;
    const band = bandInfo(recentWn8);
    const life = summarize(lifetime.tanks, state.ev);
    hero = `<section class="me-panel me-hero">${wn8Ring(recentWn8, 'Recent WN8')}
      <div class="me-hero-txt"><div class="me-eyebrow">Останні 100 боїв · ${fmt0(recent.battles)}</div>
        ${band?.next ? `<div class="bar" style="--c:${accentFor(recentWn8)}"><i style="--w:${(band.progress * 100).toFixed(0)}%"></i></div>
          <p class="muted small">до «${esc(band.next.label)}» ще ${fmt0(band.toNext)}</p>` : ''}
        ${lifetime.tanks.length ? `<div class="me-life"><div><span>WN8 за весь час (WG)</span><b>${wn8Html(life.wn8, '', 'sm')}</b></div>
          <div><span>Бої (WG)</span><b>${fmt0(life.battles)}</b></div><div><span>Вінрейт (WG)</span><b>${fmtPct(pct(life.wins, life.battles))}</b></div></div>`
    : '<p class="muted small">Знімок Wargaming ще недоступний.</p>'}
        <p class="muted small">Recent WN8 і показники поруч — з історії, яку записав TankPulse. «Весь час» — публічні дані Wargaming${CONFIG.WG_APP_ID ? `, як на сторінці <a href="#/overall/${id}">«Загальна статистика»</a>` : ''}.</p></div></section>`;
  }
  panel.innerHTML = `${overview ? `<div class="me-grid">${hero}<section class="me-panel"><div class="me-sec"><h2>Динаміка показників</h2><span data-range-box></span></div>
      <div data-kpis aria-live="polite"></div></section></div>${progressSlot(id)}` : `<section class="me-panel"><div class="me-sec"><h2>Показники</h2><div class="me-filters"><span data-range-box></span>
      <label class="me-field">Танк <select name="tank">${option('', 'Усі танки')}${base.tanks.map((t) => option(t.tank_id, state.veh[t.tank_id]?.n || `Танк #${t.tank_id}`)).join('')}</select></label></div></div>
      <div data-kpis aria-live="polite"></div></section>`}
    <section class="me-panel"><div class="me-sec"><h2>WN8 у часі</h2><span class="muted small" data-period-label></span></div>
      <div class="me-chart me-chart-wrap" data-chart></div></section>
    <section class="me-panel me-chart"><div class="me-sec"><h2>Бої за день</h2></div><div data-daily></div></section>
    ${overview ? `<div class="me-two"><section class="me-panel"><div class="me-sec"><h2>Останні бої</h2><a class="link-b" href="${route('battles', id)}">Уся історія ${icon('next')}</a></div>
        <div class="me-rb"><div class="me-rb-row me-rb-head" aria-hidden="true"><span>Дата</span><span>Танк</span><span>Результат</span><span>Шкода</span><span>WN8</span></div><div data-latest></div></div></section>
      <div class="me-stack"><section class="me-panel"><div class="me-sec"><h2>Найчастіші танки</h2><a class="link-b" href="${route('stats', id)}">Усі ${icon('next')}</a></div><div class="me-tl" data-top></div></section>
        <section class="me-panel me-status"><div class="me-sec"><h2>Збір статистики</h2></div>
          <div class="me-status-row">${trackTag(game)}<span class="muted small">${esc(collectNote(game))}</span></div>
          <div class="me-status-row">${syncTag(game)}<span class="muted small">${esc(syncNote(game))}</span></div>
          <a class="btn sm" href="${route('games', id)}">Керувати акаунтами</a></section></div></div>` : `<section class="me-panel"><div class="me-sec"><h2>По танках</h2></div><div data-tanks></div></section>`}`;
  let request = 0;
  reveal(panel);
  countUp(panel.querySelector('.me-hero') || panel, 1200);
  const drawRange = () => { panel.querySelector('[data-range-box]').innerHTML = rangeSegment(); };
  async function load() {
    const run = ++request;
    const to = Math.floor(Date.now() / 1000) + 1, duration = ui.range * DAY, from = to - duration;
    const filter = ui.tank ? { game: id, tank: ui.tank } : { game: id };
    const kpiBox = panel.querySelector('[data-kpis]');
    kpiBox.textContent = 'Завантаження…';
    try {
      const [current, previous] = await Promise.all([
        api('stats', { ...filter, from, to, daily: 1 }, signal),
        api('stats', { ...filter, from: from - duration, to: from }, signal),
      ]);
      if (run !== request || signal.aborted) return;
      panel.querySelector('[data-period-label]').textContent = `${ui.range} днів${ui.tank ? ' · ' + (state.veh[ui.tank]?.n || '') : ''}`;
      if (!current.battles) {
        kpiBox.innerHTML = empty('search', 'За цей період боїв немає', 'Виберіть довший період або інший танк.');
        panel.querySelector('[data-chart]').innerHTML = '';
        panel.querySelector('[data-daily]').innerHTML = '';
        const tanksBox = panel.querySelector('[data-tanks]');
        if (tanksBox) tanksBox.innerHTML = '';
        const top = panel.querySelector('[data-top]');
        if (top) top.innerHTML = '<p class="muted small">Боїв за цей період немає.</p>';
        return;
      }
      kpiBox.innerHTML = kpis(current.tanks, state.ev, previous.battles ? previous.tanks : null);
      countUp(kpiBox, 800);
      drawCharts(panel, current.daily, state.ev, from, to);
      const tanks = current.tanks.slice().sort((a, b) => b.battles - a.battles);
      const top = panel.querySelector('[data-top]');
      if (top) top.innerHTML = tanks.slice(0, 6).map((r, i) => `<div class="me-tl-row" ${idx(i)}>${tankHtml(state.veh, r.tank_id, false)}
        <span class="muted small num">${fmt0(r.battles)} боїв</span>${wn8Html(summarize([r], state.ev).wn8, '', 'sm')}</div>`).join('');
      const tanksBox = panel.querySelector('[data-tanks]');
      if (tanksBox) {
        const head = (key, label) => `<th scope="col" class="num"${ui.sortKey === key ? ` aria-sort="${ui.ascending ? 'ascending' : 'descending'}"` : ''}><button type="button" data-sort="${key}">${label}${ui.sortKey === key ? (ui.ascending ? ' ▲' : ' ▼') : ''}</button></th>`;
        tanksBox.innerHTML = `<div class="me-table" tabindex="0" role="region" aria-label="Статистика за танками"><table><thead><tr><th scope="col">Танк</th>
          ${head('battles', 'Бої')}${head('wn8', 'WN8')}${head('wr', 'Вінрейт')}${head('dmg', 'Шкода')}${head('frags', 'Фраги')}${head('surv', 'Вижив.')}</tr></thead>
          <tbody>${tankRows(tanks, state, ui.sortKey, ui.ascending)}</tbody></table></div>`;
        tanksBox.querySelectorAll('[data-sort]').forEach((button) => button.addEventListener('click', () => {
          const key = button.dataset.sort;
          ui.ascending = ui.sortKey === key ? !ui.ascending : false;
          ui.sortKey = key;
          load();
        }));
      }
    } catch (error) {
      if (run !== request || signal.aborted) return;
      if (error.message === 'login_required') { location.hash = '#/auth/login'; return; }
      kpiBox.textContent = 'Не вдалося завантажити статистику. Спробуйте ще раз.';
    }
  }
  panel.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-range]');
    if (!button || !panel.contains(button)) return;
    ui.range = Number(button.dataset.range);
    drawRange();
    load();
  });
  panel.querySelector('select[name=tank]')?.addEventListener('change', (event) => { ui.tank = event.target.value; load(); });
  drawRange();
  const latest = panel.querySelector('[data-latest]');
  await Promise.all([load(), latest && api('battles', { game: id, limit: 8 }, signal).then(({ items }) => {
    latest.innerHTML = recentRows(items, state, id) || empty('list', 'Боїв немає', 'Записаних боїв ще немає.');
  }).catch(() => { latest.textContent = 'Не вдалося завантажити останні бої.'; })]);
  // Read last and not awaited: it spends the same budget of reads, and nothing here may wait for it.
  const slot = panel.querySelector('[data-progress]');
  if (slot && !signal.aborted) void loadProgress(slot, id, signal);
}

// ---------------------------------------------------------------------- history

// The columns that only the owner sees.
const OWN_COLUMNS = '<div>Джерело</div><div>Деталі</div>';
function ownCells(b) {
  const verified = b.verified;
  const source = b.source === 'mod'
    ? `<span class="tag ${verified ? '' : 'warn'}" title="${verified ? 'Дані мода підтверджені Wargaming' : 'Бій від мода ще не підтверджено Wargaming'}">${icon('puzzle')}BattleSync${verified ? '' : ' · перевіряється'}</span>`
    : '<span class="tag">WG API</span>';
  return `<div class="c-src">${source}</div>
      <div class="c-det">${b.arena ? `<button type="button" class="link-b me-detail" data-arena="${esc(b.arena)}">Деталі ${icon('next')}</button>` : '<span class="faint small">—</span>'}</div>`;
}

function bindDetails(container, game, signal) {
  container.querySelectorAll('[data-arena]:not([data-bound])').forEach((button) => {
    button.dataset.bound = '1';
    button.addEventListener('click', async () => {
      button.disabled = true;
      const dialog = document.createElement('dialog');
      dialog.className = 'me-dialog';
      dialog.innerHTML = '<h2>Деталі бою</h2><div role="status">Завантаження…</div><form method="dialog"><button autofocus>Закрити</button></form>';
      dialog.setAttribute('aria-label', 'Деталі бою');
      container.append(dialog);
      dialog.addEventListener('close', () => { dialog.remove(); button.disabled = false; button.focus(); }, { once: true });
      dialog.showModal();
      const status = dialog.querySelector('[role=status]');
      try {
        const response = await fetch(CONFIG.API_BASE + `/api/me/battles/${button.dataset.arena}?game=${game}`, {
          cache: 'no-store', credentials: 'same-origin', signal,
        });
        if (!response.ok) throw new Error('unavailable');
        const { battle, me, tank, economy } = await readBattle(new Uint8Array(await response.arrayBuffer()));
        status.innerHTML = `<dl><div><dt>Карта</dt><dd>${esc(battle.map?.display || battle.map?.name || '—')}</dd></div>
          <div><dt>Танк</dt><dd>${esc(tank?.short_name || tank?.user_name || '—')}</dd></div>
          <div><dt>Допомога розвідкою</dt><dd>${fmt0(me.assist_radio)}</dd></div>
          <div><dt>Допомога гусеницями</dt><dd>${fmt0(me.assist_track)}</dd></div>
          <div><dt>Базовий досвід</dt><dd>${fmt0(economy?.xp_subtotal)}</dd></div></dl>`;
      } catch {
        status.textContent = 'Деталі бою недоступні.';
      }
    });
  });
}

async function history(panel, game, state, signal) {
  const { tanks } = await api('battles/tanks', { game }, signal);
  const filters = { tank: '', days: '', result: 'all', source: 'all', sort: 'recent' };
  panel.innerHTML = `<section class="me-panel"><div class="me-sec"><h2>Історія боїв</h2><span class="muted small" data-total></span></div>
    <div class="me-filters"><label class="me-field">Танк <select name="tank">${tankOptions(tanks, state)}</select></label>
      <span data-segments></span></div>
    <p class="me-status-line" role="status"></p><div data-list></div>
    <div class="me-more"><button type="button" class="btn" data-more hidden>Показати ще</button></div></section>`;
  reveal(panel);
  const segments = panel.querySelector('[data-segments]');
  const status = panel.querySelector('[role=status]');
  const list = panel.querySelector('[data-list]');
  const more = panel.querySelector('[data-more]');
  const total = panel.querySelector('[data-total]');
  let next = null, params, request = 0, loaded = 0, lastDay = null, body = null;
  const dirty = () => filters.tank || filters.days || filters.result !== 'all' || filters.source !== 'all';
  const drawSegments = () => {
    segments.innerHTML = `${historySegments(filters)}
      ${segment('source', 'Джерело', [['all', 'Усі джерела'], ['api', 'WG API'], ['mod', 'BattleSync']], filters.source)}`;
  };
  async function load(append) {
    const id = ++request;
    if (!append) {
      params = { game, limit: 25, result: filters.result, source: filters.source, sort: filters.sort };
      if (filters.days) params.from = Math.floor(Date.now() / 1000) - Number(filters.days) * DAY;
      if (filters.tank) params.tank = filters.tank;
      loaded = 0; lastDay = null; next = null;
      list.replaceChildren();
      body = null;
    }
    more.hidden = true;
    status.textContent = 'Завантаження…';
    try {
      const page = await api('battles', append ? { ...params, cursor: next } : params, signal);
      if (id !== request || signal.aborted) return;
      if (!body && page.items.length) {
        list.innerHTML = `<div class="me-blist">${battleHead(filters.sort, OWN_COLUMNS)}<div data-body></div></div>`;
        body = list.querySelector('[data-body]');
        list.querySelectorAll('[data-sort]').forEach((button) => button.addEventListener('click', () => {
          filters.sort = nextSort(button.dataset.sort, filters.sort);
          load(false);
        }));
      }
      const rendered = battleRows(page.items, state, lastDay, filters.sort !== 'damage', { more: ownCells });
      lastDay = rendered.lastDay;
      if (body) body.insertAdjacentHTML('beforeend', rendered.html);
      loaded += page.items.length;
      bindDetails(list, game, signal);
      total.textContent = loaded ? `показано ${loaded}` : '';
      status.textContent = '';
      if (!loaded) {
        list.innerHTML = dirty()
          ? empty('search', 'Боїв за цими умовами немає.', 'Змініть або скиньте фільтри.', '<button type="button" class="btn" data-reset>Скинути фільтри</button>')
          : empty('list', 'Боїв за цими умовами немає.', 'Записаних боїв ще немає. Нові з’являться тут автоматично.');
        list.querySelector('[data-reset]')?.addEventListener('click', () => {
          Object.assign(filters, { tank: '', days: '', result: 'all', source: 'all' });
          panel.querySelector('select[name=tank]').value = '';
          drawSegments();
          load(false);
        });
      }
      next = page.next;
      more.hidden = !next;
    } catch (error) {
      if (id !== request || signal.aborted) return;
      if (error.message === 'login_required') { location.hash = '#/auth/login'; return; }
      if (error.message === 'not_found') list.replaceChildren();
      status.textContent = 'Не вдалося завантажити історію. Спробуйте ще раз.';
      more.hidden = !append;
    }
  }
  segments.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-days], button[data-result], button[data-source]');
    if (!button) return;
    for (const key of ['days', 'result', 'source']) if (key in button.dataset) filters[key] = button.dataset[key];
    drawSegments();
    load(false);
  });
  panel.querySelector('select[name=tank]').addEventListener('change', (event) => { filters.tank = event.target.value; load(false); });
  more.addEventListener('click', () => load(true));
  drawSegments();
  await load(false);
}

// --------------------------------------------------------------------- settings

const levelsHtml = (category, list, chosen) => list.map((value) =>
  `<label><input type="radio" name="${esc(category)}" value="${esc(value)}"${value === chosen ? ' checked' : ''}>${esc(LEVELS[value] || value)}</label>`).join('');

async function settings(panel, root, signal) {
  const { profile } = root.ctx;
  // A change made in another section may settle while the levels are being read.
  let stale = false;
  root.refreshFriends = () => { stale = true; };
  const { categories } = await api('privacy', null, signal);
  // A name taken from the game tells the nick also when the accounts are closed.
  const sameNick = () => {
    const called = root.ctx.profile.display_name?.toLowerCase();
    return called && root.ctx.games.some((game) => game.nickname?.toLowerCase() === called);
  };
  const hintOf = (category) => (PRIVACY[category]?.[1] ?? '') + (category === 'games' && sameNick() ? '. Ім’я вашого профілю збігається з ніком, тому нік видно й так' : '');
  panel.innerHTML = `<div class="me-two"><div class="me-stack">
    <form class="me-panel" data-profile><div class="me-sec"><h2>Профіль</h2></div><div class="me-form">
      <label class="me-lab">Ім’я в профілі<span class="small">до 32 символів, без &lt; &gt;. Нік першого WG-акаунта стає початковим іменем під час прив’язки, його можна змінити. Ім’я бачать друзі й ті, хто може вас знайти, навіть якщо профіль приватний, а в рейтингу всіх гравців — усі, хто увійшов. Порожнє: інші бачать «Профіль без імені»<span data-name-rating></span></span>
        <input name="display_name" maxlength="64" value="${esc(profile.display_name || '')}" placeholder="${esc(profile.primary_game?.nickname || '')}" autocomplete="off"><em class="me-count" data-count="display_name" data-max="32"></em></label>
      <label class="me-lab">Короткий опис<span class="small">до 280 символів, переноси дозволені, без &lt; &gt;</span>
        <textarea name="bio" maxlength="560" rows="3">${esc(profile.bio)}</textarea><em class="me-count" data-count="bio" data-max="280"></em></label>
      <fieldset class="me-avatars"><legend>Аватар <span class="small muted">ініціали або вбудований, власні зображення пізніше</span></legend><div class="me-avatar-list">
        ${['Ініціали', ...EMBLEMS].map((label, id) => `<label class="me-avatar-option"><input type="radio" name="avatar" value="${id}"
          aria-label="${id ? 'Аватар ' + id : label}" ${(profile.avatar.id || 0) === id ? 'checked' : ''}>
          ${avatar({ ...profile, avatar: id ? { kind: 'builtin', id } : { kind: 'initials' } }, 'sm')}</label>`).join('')}
      </div></fieldset>
      <div class="me-form-foot"><button class="btn gold" type="submit">Зберегти профіль</button><span class="me-status-line" role="status"></span></div></div></form>
    <form class="me-panel" data-notices aria-labelledby="notices-title"></form></div>
    <form class="me-panel" data-privacy><div class="me-sec"><h2>Приватність</h2></div>
      <div class="me-priv">${categories.map(({ category, allowed, level }) => `<div class="me-priv-row"><div><b>${esc((PRIVACY[category] || [category])[0])}</b>
        <small data-hint="${esc(category)}">${esc(hintOf(category))}</small></div>
        <div class="me-seg" role="radiogroup" data-of="${esc(category)}" aria-label="${esc((PRIVACY[category] || [category])[0])}">${levelsHtml(category, allowed, level)}</div></div>`).join('')}</div>
      <p class="me-note">${icon('lock')}<span>Рівень «Друзі» діє одразу: друзі бачать ці розділи на вашій сторінці. Статистика — це кількість боїв, WN8, вінрейт і середні показники основного акаунта за 7 днів, 30 днів та останні 100 боїв, бої до прив’язки теж враховано. З нею ви потрапляєте в рейтинг ваших друзів. В історії боїв друзі бачать підтверджені бої основного акаунта. Деталі боїв лишаються закритими. ${categories.find((c) => c.category === 'achievements')?.allowed.includes('friends') ? 'У нагородах друзі бачать лише рівень і ступені нагород основного акаунта, без XP, чисел, дат і найкращих боїв. Бої до прив’язки теж враховано. ' : ''}Зі списком друзів вас видно й у списках ваших друзів, які відкрили свої. У рейтингу всіх гравців вас видно лише після згоди в самому рейтингу. Якщо закрити статистику або прибрати ім’я, ви вийдете з нього, а повернутися можна лише з новою згодою. Ім’я й аватар бачать ваші друзі, отримувачі ваших запитів і ті, хто може вас знайти, навіть якщо профіль приватний, а в рейтингу всіх гравців — усі, хто увійшов. <a href="#/me/friends">Хто може вас знайти</a></span></p>
      <div class="me-form-foot"><button class="btn gold" type="submit">Зберегти приватність</button><span class="me-status-line" role="status"></span></div></form></div>`;
  reveal(panel);
  panel.querySelectorAll('[data-count]').forEach((counter) => {
    const input = panel.querySelector(`[name=${counter.dataset.count}]`);
    const update = () => { counter.textContent = `${Array.from(input.value).length}/${counter.dataset.max}`; };
    input.addEventListener('input', update);
    update();
  });
  const privacy = panel.querySelector('[data-privacy]');
  const live = () => !signal.aborted && panel.isConnected;
  const save = (path, body, what) => send('/api/me/' + path, { method: 'PATCH', body, live, lost: `Не вдалося підтвердити зміну ${what}. Відкрийте «Налаштування» і перевірте.` });
  const told = privacy.querySelector('[role=status]');
  // What the server said last, and the rows the person has touched since. Only those are sent: a tab left
  // open must not open again what another one has closed. And all of them, also when they equal `levels`,
  // which may be old: a closing must never be taken for nothing to do.
  let levels = {};
  const touched = new Set();
  let version = 0; // a reading that began before a newer one or before a save is too old
  let saving = false;
  let ended = false; // the form itself has moved the rating to «Лише я»
  const chosen = (category) => privacy.querySelector(`input[name="${category}"]:checked`)?.value;
  const choose = (category, level) => {
    for (const input of privacy.querySelectorAll(`input[name="${category}"]`)) input.checked = input.value === level;
  };

  // Taking part in the rating of all players: here it can only end, joining needs the text of the rating.
  function showRating() {
    const joined = levels.leaderboard === 'public';
    const row = privacy.querySelector('[data-hint=leaderboard]');
    row.innerHTML = joined ? 'Рейтинг усіх гравців: ваше місце, ім’я, аватар, бої, WN8, вінрейт і середню шкоду бачать усі, хто увійшов'
      : 'Вас немає в рейтингу всіх гравців. <a href="#/me/ratings/all">Перейти до рейтингу</a>';
    const group = privacy.querySelector('[role=radiogroup][data-of=leaderboard]');
    const list = joined ? ['private', 'public'] : ['private'];
    if (group.querySelectorAll('input').length !== list.length) {
      const held = group.contains(document.activeElement);
      group.innerHTML = levelsHtml('leaderboard', list, chosen('leaderboard'));
      if (held) group.querySelector('input').focus({ preventScroll: true });
    }
    privacy.querySelector('[data-hint=stats]').textContent = hintOf('stats') + (joined ? '. «Лише я» прибере вас і з рейтингу всіх гравців' : '');
    panel.querySelector('[data-name-rating]').textContent = joined ? ', а ви вийдете з рейтингу всіх гравців' : '';
  }

  // Closed statistics end it as well, and the form shows that before saving, unless the person has chosen
  // the rating by hand.
  function follow() {
    const closed = chosen('stats') === 'private';
    if (levels.leaderboard !== 'public') ended = false;
    else if (closed && !touched.has('leaderboard')) {
      choose('leaderboard', 'private');
      ended = true;
    } else if (!closed && ended) {
      choose('leaderboard', 'public');
      ended = false;
    }
  }

  // Takes over what the server says, except in rows touched and not saved. Tells whether a level is other
  // than the form knew it; those of `sent` were changed by the person just now.
  function showLevels(list, sent = {}) {
    const latest = Object.fromEntries(list.map(({ category, level }) => [category, level]));
    const moved = Object.keys(latest).some((category) => levels[category] !== latest[category]
      && !(category in sent) && !(category === 'leaderboard' && sent.stats === 'private'));
    levels = latest;
    if (levels.leaderboard !== 'public') touched.delete('leaderboard');
    showRating();
    for (const category of Object.keys(levels)) if (!touched.has(category)) choose(category, levels[category]);
    ended = false;
    follow();
    return moved;
  }
  const news = () => `Рівні тим часом змінилися, показано нові.${touched.size ? ' Ваші незбережені зміни лишилися.' : ''}`;

  const again = () => readOwn(() => api('privacy', null, signal));
  // Touched rows that differ from what the server has.
  const differs = () => [...touched].some((category) => chosen(category) !== levels[category]);

  async function readLevels() {
    if (saving || !live()) return;
    const asked = ++version;
    const answer = await again().catch(() => null);
    if (answer && live() && asked === version && showLevels(answer.categories)) told.textContent = news();
  }

  // Sends the rows touched and tells what came of it. Without an answer the levels are read again: they
  // may have been saved.
  async function savePrivacy() {
    if (chosen('leaderboard') === 'public' && chosen('stats') === 'private') {
      return 'Нічого не збережено. Для рейтингу всіх гравців потрібна відкрита статистика: виберіть у рядку «Статистика» рівень «Друзі» або в рядку «Рейтинги» — «Лише я».';
    }
    // Moved there and back in a tab left open, the rating must not begin again.
    if (chosen('leaderboard') === 'public') touched.delete('leaderboard');
    const sent = Object.fromEntries([...touched].map((category) => [category, chosen(category)]));
    const some = touched.size > 0;
    const member = levels.leaderboard === 'public';
    version++;
    saving = true;
    let answer;
    let failed = false;
    try {
      answer = some ? await save('privacy', sent, 'приватності') : await again();
    } catch (error) {
      if (!some) throw error;
      answer = await again().catch(() => null);
      if (!answer) return error.message === 'unavailable' ? UNCONFIRMED : 'Не вдалося зберегти. Спробуйте ще раз.';
      const now = Object.fromEntries(answer.categories.map(({ category, level }) => [category, level]));
      failed = Object.entries(sent).some(([category, level]) => now[category] !== level);
    } finally {
      saving = false;
    }
    // The person may have gone on choosing meanwhile.
    if (!failed) for (const category in sent) if (chosen(category) === sent[category]) touched.delete(category);
    const moved = showLevels(answer.categories, failed ? {} : sent);
    if (failed) return `Не вдалося зберегти. Спробуйте ще раз.${moved ? ` ${news()}` : ''}`;
    if (!some) return moved ? news() : 'Змін немає.';
    return `Зміни збережено.${member && levels.leaderboard !== 'public' ? ' Вас прибрано з рейтингу всіх гравців.' : ''}${differs() ? ` ${UNSENT}` : ''}${moved ? ` ${news()}` : ''}`;
  }

  const unsaved = () => notices.unsaved() || differs();

  async function saveProfile(form) {
    const typed = () => JSON.stringify([...new FormData(form)]);
    const before = typed();
    const data = Object.fromEntries(new FormData(form));
    if (Array.from(data.display_name.trim()).length > 32 || Array.from(data.bio).length > 280) {
      return 'Ім’я має містити до 32 символів, опис — до 280.';
    }
    const id = Number(data.avatar);
    data.avatar = id ? { kind: 'builtin', id } : { kind: 'initials' };
    let updated;
    try {
      updated = await save('profile', data, 'профілю');
    } catch (error) {
      if (['name_locked', 'bio_locked'].includes(error.message)) return lockedProfile(form, data, error);
      // Without a name the rating ends in the same step, and only the answer may be lost.
      void readLevels();
      throw error;
    }
    if (!live()) return '';
    root.ctx.profile = updated.profile;
    // The name was what an invitation waited for.
    // Choices not saved yet, here or in the cards beside, would be lost: then the link «До запрошення» stays the way.
    if (updated.profile.display_name) void returnToInvite('name', () => live() && !unsaved() && typed() === before);
    drawStrip(root);
    privacy.querySelector('[data-hint=games]').textContent = hintOf('games');
    // Without a name the server has ended it in the same step. Choices not saved yet stay.
    const left = !updated.profile.display_name && levels.leaderboard === 'public';
    if (left) {
      version++;
      showLevels(Object.entries({ ...levels, leaderboard: 'private' }).map(([category, level]) => ({ category, level })));
    }
    return `Зміни збережено.${left ? ' Вас прибрано з рейтингу всіх гравців.' : ''}${typed() === before ? '' : ` ${UNSENT}`}`;
  }

  // A sanction holds the name or the description: the server has saved the rest and says until when.
  // What is held shows what the server has, so that the form does not pretend.
  async function lockedProfile(form, sent, error) {
    let stored;
    try {
      ({ profile: stored } = await api('profile', null, signal));
    } catch {
      return error.until === undefined ? '' : 'Ім’я чи опис зараз не можна змінити. Оновіть сторінку, щоб побачити збережене.';
    }
    if (!live()) return '';
    root.ctx.profile = stored;
    drawStrip(root);
    // The answer names the first of the two that are held: the description may be the second.
    const held = error.message === 'name_locked' ? [['display_name', 'ім’я']] : [];
    if (!held.length || sent.bio.replace(/\r\n/g, '\n').trim() !== (stored.bio ?? '')) held.push(['bio', 'опис']);
    for (const [name] of held) {
      const input = form.querySelector(`[name=${name}]`);
      input.value = stored[name] ?? '';
      input.dispatchEvent(new Event('input'));
    }
    const what = held.map(([, word]) => word).join(' і ');
    const rule = error.until ? `не можна змінити до ${esc(fmtDate(error.until))}` : 'більше не можна змінювати';
    return { html: `Не збережено: ${what} ${rule} (<a href="#/rules">правила</a>). Решту змін збережено.` };
  }

  privacy.addEventListener('change', ({ target }) => {
    touched.add(target.name);
    if (target.name === 'leaderboard') ended = false;
    if (target.name === 'stats' && chosen('leaderboard') === 'public') touched.delete('leaderboard');
    follow();
  });
  showLevels(categories);
  const notices = noticeSettings(panel.querySelector('[data-notices]'), { signal, onSocialChange: refreshSocialSummary });
  root.refreshFriends = () => {
    void refreshSocialSummary();
    void notices.read();
    return readLevels();
  };
  signal.addEventListener('abort', () => { delete root.refreshFriends; }, { once: true });
  if (stale) void readLevels();
  for (const form of panel.querySelectorAll('[data-profile], [data-privacy]')) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = form.querySelector('button[type=submit]'), status = form.querySelector('[role=status]');
      button.disabled = true;
      status.textContent = '';
      try {
        const said = await (form === privacy ? savePrivacy() : saveProfile(form));
        if (said?.html) status.innerHTML = said.html;
        else status.textContent = said;
      } catch (error) {
        status.textContent = ['invalid_display_name', 'invalid_bio'].includes(error.message)
          ? 'Перевірте довжину й символи в імені та описі.'
          : error.message === 'unavailable' && form !== privacy ? UNCONFIRMED : 'Не вдалося зберегти. Спробуйте ще раз.';
      } finally {
        button.disabled = false;
      }
    });
  }
}

// ------------------------------------------------------------------------ view

// `requestedGame` is an account id, the public id of a friend after #/me/friends/, or `all` after #/me/ratings/.
export async function viewProfile(root, section, requestedGame, state, signal) {
  if (!SECTION_IDS.includes(section)) section = 'overview';
  // Without a role the address is like any other unknown one of the profile.
  let me = null;
  if (section === 'moderation') {
    try {
      me = authConfig()?.moderation ? await call('/api/auth/me', { signal }) : null;
    } catch { /* signed out or no answer: the profile below tells */ }
    if (signal.aborted) return;
    if (!me?.staff) section = 'overview';
  }
  const publicId = section === 'friends' && requestedGame && !/^\d+$/.test(requestedGame) ? requestedGame : null;
  root.className = 'me-view';
  root.dataset.section = section;
  root.innerHTML = '<div class="sk me-skeleton" role="status" aria-label="Завантаження профілю"></div>';
  try {
    const { csrf } = await call('/api/auth/session', { signal });
    if (signal.aborted) return;
    adoptSession(csrf);
    const [{ profile }, { games }] = await Promise.all([api('profile', null, signal), api('games', null, signal)]);
    const { csrf: current } = await call('/api/auth/session', { signal });
    if (signal.aborted) return;
    if (csrf !== current) throw new Error('login_required');
    // true: same session and games, false: they changed, null: could not check.
    root.revalidate = async () => {
      try {
        const [session, latest] = await Promise.all([call('/api/auth/session', { signal }), api('games', null, signal)]);
        return session.csrf === csrf && latest.games.map((g) => g.account_id).join(',') === games.map((g) => g.account_id).join(',');
      } catch (error) {
        return error.message === 'login_required' ? false : null;
      }
    };
    const game = games.find((g) => String(g.account_id) === requestedGame) || games.find((g) => g.is_primary) || games[0];
    // Ratings and the page of a friend show main accounts only, so there is nothing to switch.
    root.ctx = { profile, games, game, section, switchable: !publicId && !['ratings', 'notifications', 'moderation'].includes(section) };
    root.innerHTML = `<header class="me-strip me-identity rise"></header>
      <div class="me-navigation rise" style="--i:1"><nav aria-label="Розділи профілю">${SECTIONS.map(([key, title, glyph]) =>
    `<a href="${route(key, SOCIAL.includes(key) ? null : game?.account_id)}" ${key === (section === 'achievements' ? 'overview' : section) ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${title}</span>${key === 'friends' ? '<span class="me-incoming-count" data-incoming-requests="count" role="img" hidden></span>' : ''}</a>`).join('')}</nav></div>
      <div class="me-content"></div>`;
    drawStrip(root);
    paintSocialIndicators(root);
    if (section !== 'friends' || publicId) void refreshSocialSummary();
    const panel = root.querySelector('.me-content');
    if (section === 'games' || section === 'security') { await viewAccount(panel, section); reveal(panel); }
    else if (section === 'settings') await settings(panel, root, signal);
    else if (section === 'notifications') {
      root.refreshFriends = () => panel.refreshFriends?.();
      viewNotifications(panel, { signal, renderAvatar: avatar, reveal, onSocialChange: refreshSocialSummary });
    }
    else if (section === 'moderation') {
      root.refreshFriends = () => panel.refreshFriends?.();
      viewModeration(panel, { me, signal, renderAvatar: avatar, reveal, onSocialChange: refreshSocialSummary });
    }
    else if (SOCIAL.includes(section)) {
      root.refreshFriends = () => panel.refreshFriends?.();
      const view = publicId ? viewFriend : section === 'ratings' ? viewRatings : viewFriends;
      view(panel, {
        profile, publicId, state, games, hasGame: Boolean(game), all: requestedGame === 'all', signal, renderAvatar: avatar, reveal,
        onSocialChange: refreshSocialSummary,
      });
    }
    else if (!game) {
      panel.innerHTML = `<section class="me-panel">${empty('tank', 'Прив’яжіть WG-акаунт',
        'Профіль поки без гри: статистики й історії боїв немає. Прив’язка підтверджується входом через Wargaming (EU), після неї TankPulse починає збирати бої цього акаунта.',
        `<a class="btn gold" href="#/me/games">${icon('link')}Перейти до WG-акаунтів</a>`)}</section>`;
    } else if (section === 'achievements') await viewAchievements(panel, { game: game.account_id, veh: state.veh, signal, reveal });
    else if (section === 'battles') await history(panel, game.account_id, state, signal);
    else await statistics(panel, game, state, section, signal);
    const invite = !signal.aborted && await inviteWayBack(section);
    if (invite && !signal.aborted) panel.insertAdjacentHTML('afterbegin', `<a class="link-b rt-back" href="#/invite/${invite}">${icon('back')}До запрошення</a>`);
  } catch (error) {
    if (signal.aborted) return;
    if (error.message === 'login_required') { location.hash = '#/auth/login'; return; }
    // The navigation stays when only the section failed: signing out must remain within reach.
    const place = root.querySelector('.me-content') ?? root;
    const [title, text] = error.message === 'rate_limited'
      ? tooMany
      : ['Не вдалося завантажити профіль.', 'Сервер не відповів. Ваші дані не постраждали, спробуйте ще раз.'];
    place.innerHTML = `<div class="me-error">${icon('alert')}<div><b role="alert">${title}</b>
      <p>${text}</p><button type="button" class="btn sm">${icon('refresh')}Спробувати ще раз</button></div></div>`;
    place.querySelector('button').onclick = () => viewProfile(root, section, requestedGame, state, signal);
  }
}
