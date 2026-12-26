import { CONFIG } from './config.js?v=my4dsgtw';
import { rollingWn8, summarize } from './wn8.js?v=my4dsgtw';
import {
  accentFor, ago, avatar, bandBar, countUp, dayLabel, emptyHtml, esc, fmt0, fmt1, fmt2, fmtBattles, fmtClock, fmtDate, fmtPct, fmtTimeFull, icon, num,
  pct, per, placeIndicator, renderWn8Chart, scaleStrip, sortableTable, tankHtml, toast, wn8Html, wn8Ring,
} from './ui.js?v=my4dsgtw';
import { setupSearch } from './search.js?v=my4dsgtw';
import { setupServices, viewMods, viewPm, viewTank, viewThresholds } from './services.js?v=my4dsgtw';
import { viewBattle } from './battle.js?v=my4dsgtw';
import {
  authConfig, initAuth, isAway, isGuest, isSignedIn, leaveInvite, onAccountChange, onSession, paintSocialIndicators, readPerson, refreshSocialSummary, setAway, syncSession,
  viewAuthRoute,
} from './auth.js?v=my4dsgtw';
import { drawSections, drawTabs, guestHtml, markTab, place, titleOf } from './navigation.js?v=my4dsgtw';
import { viewProfile } from './profile.js?v=my4dsgtw';
import { viewInvite } from './invite.js?v=my4dsgtw';
import { viewUnsubscribe } from './unsubscribe.js?v=my4dsgtw';
import { viewRules } from './rules-page.js?v=my4dsgtw';
import { viewSuspended } from './suspended.js?v=my4dsgtw';

const app = document.getElementById('app');
const tabs = document.querySelector('.tabs');
const sections = document.getElementById('sections');
const state = {
  veh: {},
  ev: {},
  players: [],
  lastCheck: null,
  lastData: null,
  sel: loadSel(),
  recTotal: null,
  unvTotal: null,
  reload: null, // soft refresh of the current view (new battles arrived)
  view: 0, // bumps on every navigation; stale async renders bail out
};

// ---------------------------------------------------------------- data ----

const NET_ERR = 'Не вдалося завантажити дані. Перевірте з’єднання і спробуйте ще раз.';
async function getJson(url) {
  let res;
  try {
    // Our own data files (data/*.json) change with each deploy; Pages lets browsers keep them 10 min,
    // so ask the server every time (a cheap 304 when nothing changed).
    res = await fetch(url, /^https?:/.test(url) ? undefined : { cache: 'no-cache' });
  } catch {
    throw new Error(NET_ERR);
  }
  if (!res.ok) throw new Error(NET_ERR);
  return res.json();
}
const api = (path, params = {}) => {
  const u = new URL(CONFIG.API_BASE + path);
  for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, v);
  return getJson(u.toString());
};
async function wg(path, params) {
  const u = new URL(CONFIG.WG_API + path);
  u.searchParams.set('application_id', CONFIG.WG_APP_ID);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const body = await getJson(u.toString());
  if (body.status !== 'ok') throw new Error('Сервер Wargaming зараз не відповідає. Спробуйте трохи пізніше.');
  return body.data;
}

async function loadReference() {
  const [veh, ev, vc] = await Promise.all([
    getJson('data/vehicles.json').catch(() => null),
    getJson('data/expected.json').catch(() => null),
    getJson('data/vclass.json').catch(() => null),
  ]);
  state.veh = veh?.data || {};
  // k: 'c' collector vehicle, 'r' personal-mission reward (both from the game client, see scripts/extract-pm3.py).
  for (const id of vc?.collector || []) if (state.veh[id]) state.veh[id].k = 'c';
  for (const id of vc?.reward || []) if (state.veh[id]) state.veh[id].k = 'r';
  state.ev = ev?.data || {};
}

async function refreshPlayers() {
  try {
    const r = await api('/api/players');
    const before = new Map(state.players.map((p) => [p.account_id, p.rec_battles]));
    state.players = r.players;
    state.lastCheck = r.last_check;
    state.lastData = r.last_data ?? null;
    state.playersError = null;
    const total = r.players.reduce((a, p) => a + p.rec_records, 0);
    // Battles from BattleSync that the WG API has not confirmed yet: in the history at once.
    const unv = r.players.reduce((a, p) => a + (p.unverified || 0), 0);
    const unvBefore = state.unvBy || new Map();
    state.unvBy = new Map(r.players.map((p) => [p.account_id, p.unverified || 0]));
    const unvChanged = state.unvTotal != null && unv !== state.unvTotal;
    state.unvTotal = unv;
    if (state.recTotal != null && total > state.recTotal) {
      const who = r.players
        .filter((p) => p.rec_battles > (before.get(p.account_id) ?? p.rec_battles))
        .map((p) => `<b>${esc(p.nickname)}</b> +${fmt0(p.rec_battles - before.get(p.account_id))}`)
        .join(', ');
      toast(`${icon('spark')}<span>Записано нові бої${who ? `: ${who}` : ''}</span>`);
      state.reload?.();
    } else if (unvChanged) {
      const who = r.players.filter((p) => (p.unverified || 0) > (unvBefore.get(p.account_id) ?? 0)).map((p) => `<b>${esc(p.nickname)}</b>`);
      if (who.length) toast(`${icon('spark')}<span>Новий бій від BattleSync: ${who.join(', ')}. У статистику він увійде після перевірки Wargaming.</span>`);
      state.reload?.();
    }
    state.recTotal = total;
  } catch (e) {
    state.playersError = e.message;
  }
  renderStatus();
}

function renderStatus() {
  // Beside the period, on the pages of recorded battles only.
  const el = document.getElementById('status');
  if (!el) return;
  if (!state.lastCheck) {
    el.innerHTML = state.playersError ? `<span class="dot stale"></span>Немає зв’язку` : '';
    return;
  }
  // The dot shows whether the tracker is polling; the time is when Wargaming last gave us new battles.
  const stale = Date.now() / 1000 - state.lastCheck > 300;
  const shown = state.lastData ?? state.lastCheck;
  el.title =
    (state.lastData ? `Нові бої від Wargaming: ${fmtTimeFull(state.lastData)}\n` : '') +
    `Остання перевірка: ${fmtTimeFull(state.lastCheck)}${stale ? ' (затримується)' : ''}`;
  el.innerHTML = `<span class="dot ${stale ? 'stale' : ''}"></span><span class="long">${stale ? 'Оновлення затримується' : 'Нові бої'} ·</span> <b>${ago(shown)}</b>`;
}

// ----------------------------------------------------------- selection ----

function loadSel() {
  try {
    const s = JSON.parse(localStorage.getItem('sel'));
    if (s && (s.mode === 'last' || s.mode === 'period' || s.mode === 'day')) return s;
  } catch {}
  return { mode: 'last', n: 100 };
}
function saveSel() {
  localStorage.setItem('sel', JSON.stringify(state.sel));
}
function dayStart(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function isoDate(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}
/** "2026-12-18" → local midnight of that day. */
function parseDay(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(y, m - 1, d);
}
function shiftDay(iso, n) {
  const d = parseDay(iso);
  d.setDate(d.getDate() + n);
  return isoDate(d);
}

/** Selection → API params + human label. */
function selParams(sel = state.sel) {
  if (sel.mode === 'last') return { params: { n: sel.n }, label: `останні ${fmt0(sel.n)} боїв` };
  if (sel.mode === 'day') {
    const from = parseDay(sel.day || isoDate(Date.now()));
    const to = new Date(from);
    to.setDate(to.getDate() + 1);
    const l = dayLabel(from.getTime());
    return { params: { from: Math.floor(from / 1000), to: Math.floor(to / 1000) }, label: /^[А-ЯІЇЄҐ]/.test(l) && l.length < 10 ? l.toLowerCase() : l };
  }
  const now = new Date();
  let from;
  let to = new Date(now.getTime() + 60000);
  let label;
  if (sel.p === 'today') {
    from = dayStart(now);
    label = 'сьогодні';
  } else if (sel.p === '7d') {
    from = dayStart(now.getTime() - 6 * 86400000);
    label = 'останні 7 днів';
  } else if (sel.p === '30d') {
    from = dayStart(now.getTime() - 29 * 86400000);
    label = 'останні 30 днів';
  } else {
    from = dayStart(sel.from || now);
    to = new Date(dayStart(sel.to || now).getTime() + 86400000);
    label = `${sel.from || isoDate(now)} — ${sel.to || isoDate(now)}`;
  }
  return { params: { from: Math.floor(from / 1000), to: Math.floor(to / 1000) }, label };
}

/** Toolbar that updates itself in place (sliding pills) and calls onChange() to reload data only. */
function selectionControl(onChange) {
  const wrap = document.createElement('div');
  wrap.className = 'toolbar rise';
  wrap.style.setProperty('--i', 1);
  wrap.innerHTML = `
    <div class="seg" id="sel-mode" role="group" aria-label="Період">
      <button data-mode="last">${'Останні N боїв'}</button>
      <button data-mode="period">Період</button>
      <button data-mode="day">День</button>
    </div>
    <div class="sub-row" id="sel-sub"></div>
    <div class="summary" id="sel-sum"></div><div class="status" id="status"></div>`;
  const modeSeg = wrap.querySelector('#sel-mode');
  const sub = wrap.querySelector('#sel-sub');

  const set = (ns, redrawSub = false) => {
    state.sel = ns;
    saveSel();
    syncMode();
    if (redrawSub) drawSub();
    else syncSub();
    onChange();
  };
  const syncMode = () => {
    modeSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.mode === state.sel.mode));
    placeIndicator(modeSeg);
  };
  const syncSub = () => {
    const s = state.sel;
    sub.querySelectorAll('[data-n]').forEach((b) => b.classList.toggle('on', s.mode === 'last' && s.n === Number(b.dataset.n)));
    sub.querySelectorAll('[data-p]').forEach((b) => b.classList.toggle('on', s.p === b.dataset.p));
    sub.querySelectorAll('.seg').forEach((g) => placeIndicator(g));
    const ni = sub.querySelector('#sel-n');
    if (ni && document.activeElement !== ni) ni.value = s.n;
    const dates = sub.querySelector('.dates');
    if (dates) dates.hidden = s.p !== 'range';
    const di = sub.querySelector('#sel-day');
    if (di) {
      const today = isoDate(Date.now());
      di.value = s.day || today;
      sub.querySelector('#day-next').disabled = di.value >= today;
      sub.querySelectorAll('[data-q]').forEach((b) => b.classList.toggle('on', di.value === shiftDay(today, -Number(b.dataset.q))));
    }
  };
  const drawSub = () => {
    const s = state.sel;
    if (s.mode === 'last') {
      sub.innerHTML = `<label class="field"><span>N</span><input type="number" min="1" max="100000" step="1" id="sel-n" value="${s.n}" inputmode="numeric" aria-label="Кількість боїв"></label>
        <div class="seg sm">${[100, 500, 1000].map((n) => `<button data-n="${n}">${n}</button>`).join('')}</div>`;
    } else if (s.mode === 'day') {
      sub.innerHTML = `<div class="day-pick"><button class="btn sm icon-btn" id="day-prev" aria-label="Попередній день" title="Попередній день">‹</button>
        <label class="field"><input type="date" id="sel-day" max="${isoDate(Date.now())}" value="${s.day || isoDate(Date.now())}" aria-label="День"></label>
        <button class="btn sm icon-btn" id="day-next" aria-label="Наступний день" title="Наступний день">›</button></div>
        <div class="seg sm">${[[0, 'Сьогодні'], [1, 'Вчора']].map(([q, l]) => `<button data-q="${q}">${l}</button>`).join('')}</div>`;
    } else {
      sub.innerHTML = `<div class="seg sm">${[
        ['today', 'Сьогодні'],
        ['7d', '7 днів'],
        ['30d', '30 днів'],
        ['range', 'Діапазон'],
      ]
        .map(([k, l]) => `<button data-p="${k}">${l}</button>`)
        .join('')}</div>
        <div class="dates"><label class="field"><input type="date" id="sel-from" value="${s.from || isoDate(Date.now() - 6 * 86400000)}" aria-label="Від"></label><span class="muted">—</span><label class="field"><input type="date" id="sel-to" value="${s.to || isoDate(Date.now())}" aria-label="До"></label></div>`;
    }
    sub.querySelectorAll('[data-n]').forEach((b) => b.addEventListener('click', () => set({ ...state.sel, mode: 'last', n: Number(b.dataset.n) })));
    const ni = sub.querySelector('#sel-n');
    if (ni) {
      const apply = () => {
        const n = Math.max(1, Math.min(100000, Math.round(Number(ni.value) || 100)));
        ni.value = n;
        if (n !== state.sel.n) set({ ...state.sel, mode: 'last', n });
      };
      ni.addEventListener('change', apply);
      ni.addEventListener('keydown', (e) => e.key === 'Enter' && apply());
    }
    sub.querySelectorAll('[data-p]').forEach((b) =>
      b.addEventListener('click', () =>
        set({ ...state.sel, mode: 'period', p: b.dataset.p, from: state.sel.from || isoDate(Date.now() - 6 * 86400000), to: state.sel.to || isoDate(Date.now()) }),
      ),
    );
    const di = sub.querySelector('#sel-day');
    if (di) {
      const go = (iso) => iso && iso <= isoDate(Date.now()) && set({ ...state.sel, mode: 'day', day: iso });
      di.addEventListener('change', () => go(di.value));
      sub.querySelector('#day-prev').addEventListener('click', () => go(shiftDay(state.sel.day || isoDate(Date.now()), -1)));
      sub.querySelector('#day-next').addEventListener('click', () => go(shiftDay(state.sel.day || isoDate(Date.now()), 1)));
      sub.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => go(shiftDay(isoDate(Date.now()), -Number(b.dataset.q)))));
    }
    const fi = sub.querySelector('#sel-from');
    const ti = sub.querySelector('#sel-to');
    if (fi && ti) {
      const upd = () => fi.value && ti.value && set({ ...state.sel, from: fi.value <= ti.value ? fi.value : ti.value, to: fi.value <= ti.value ? ti.value : fi.value });
      fi.addEventListener('change', upd);
      ti.addEventListener('change', upd);
    }
    requestAnimationFrame(syncSub);
  };
  modeSeg.querySelectorAll('[data-mode]').forEach((b) =>
    b.addEventListener('click', () => {
      if (b.dataset.mode === state.sel.mode) return;
      if (b.dataset.mode === 'last') set({ ...state.sel, mode: 'last', n: state.sel.n || 100 }, true);
      else if (b.dataset.mode === 'day') set({ ...state.sel, mode: 'day', day: state.sel.day || isoDate(Date.now()) }, true);
      else set({ ...state.sel, mode: 'period', p: state.sel.p || '7d' }, true);
    }),
  );
  drawSub();
  requestAnimationFrame(syncMode);
  requestAnimationFrame(renderStatus);
  /** Show one day (ms of any moment that day) and bring the toolbar into view. */
  wrap.pickDay = (ms) => {
    set({ ...state.sel, mode: 'day', day: isoDate(ms) }, state.sel.mode !== 'day');
    wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  wrap.setSummary = (html) => {
    wrap.querySelector('#sel-sum').innerHTML = html;
  };
  return wrap;
}

// ------------------------------------------------------------ summaries ----

function playerSummary(p) {
  const s = summarize(p.tanks, state.ev);
  return {
    ...p,
    s,
    wn8: s.wn8,
    wr: pct(s.wins, s.battles),
    dmg: per(s.damage, s.battles),
    frags: per(s.frags, s.battles),
    spots: per(s.spotted, s.battles),
    surv: pct(s.survived, s.battles),
    xp: per(s.xp, s.battles),
    singleShare: pct(p.single, s.battles),
  };
}

function approxTag(boundary) {
  return boundary > 1 ? ` <span class="tag warn" title="Кілька боїв записались разом, тому число приблизне">≈ ±${boundary - 1}</span>` : '';
}

function missingNote(s, who = '') {
  if (!s.missing.length) return '';
  const names = [...new Set(s.missing)].map((id) => state.veh[id]?.n || `#${id}`);
  return `<div class="note">${icon('info')}<div>${who ? `<b>${esc(who)}:</b> ` : ''}${fmtBattles(s.missingBattles)} боїв не враховано у WN8 — для цих танків він не рахується: ${esc(names.slice(0, 12).join(', '))}${names.length > 12 ? '…' : ''}</div></div>`;
}

const skCards = (n = 3, h = 230) => `<div class="pcards">${Array.from({ length: n }, () => `<div class="sk" style="height:${h}px;border-radius:18px"></div>`).join('')}</div>`;
const skKpis = (n = 8) => `<div class="cards">${Array.from({ length: n }, () => '<div class="sk" style="height:86px;border-radius:16px"></div>').join('')}</div>`;
const skBlock = (h) => `<div class="sk" style="height:${h}px;border-radius:18px;margin-top:14px"></div>`;

function kpi(ic, k, v, d = '', i = 0) {
  return `<div class="card rise" style="--i:${i}"><div class="k">${icon(ic)}${k}</div><div class="v">${v}</div>${d ? `<div class="d">${d}</div>` : ''}</div>`;
}

// ------------------------------------------------------------- views -------

async function viewRecorded(view) {
  const { home } = place(location.hash, who());
  const guest = home && isGuest();
  app.innerHTML = `${guest ? welcomeHtml() : ''}<div class="page-head rise${guest ? ' nv-board' : ''}"><div><div class="eyebrow">${icon('trophy')}Сервер EU</div>${home ? `<h${guest ? 2 : 1}>Рейтинг гравців</h${guest ? 2 : 1}>
    <div class="sub">Гравці, чиї бої записує TankPulse. Натисніть, щоб побачити бої.</div>` : `<h1>Інші гравці</h1>
    <div class="sub">Їхні бої TankPulse записує, але профілю в них немає. Учасники рейтингу з профілем — в «Усі гравці».</div>`}</div></div>`;
  if (guest) search.place(app.querySelector('[data-find-here]'));
  const ctl = selectionControl(() => load(true));
  const out = document.createElement('div');
  out.style.marginTop = '18px';
  app.append(ctl, out);

  let seq = 0;
  async function load(soft = false) {
    const my = ++seq;
    const { params, label } = selParams();
    ctl.setSummary(`Показано: <b>${esc(label)}</b>`);
    if (!soft || !out.children.length) out.innerHTML = skCards(Math.max(1, state.players.length || 3)) + skBlock(220);
    else out.style.opacity = 0.55;
    let data;
    try {
      data = await api('/api/aggregate', params);
    } catch (e) {
      if (my !== seq || view !== state.view) return;
      out.style.opacity = '';
      out.innerHTML = `<div class="err">${icon('info')}<div>${esc(e.message)}</div></div>`;
      return;
    }
    if (my !== seq || view !== state.view) return;
    out.style.opacity = '';
    // Everybody with a profile is out of this table (ADR-006), so one day nobody may be left in it.
    ctl.hidden = !data.players.length;
    if (!data.players.length) {
      if (!out.querySelector('[data-open-find]')) {
        out.innerHTML = `<div class="panel rise">${emptyHtml('search', home ? 'Тут поки немає гравців' : 'Гравців без профілю немає', 'Знайдіть будь-кого на сервері EU за ніком у грі.',
          `<button type="button" class="btn" data-open-find>${icon('search')}Знайти гравця</button>${guest ? `<a class="btn gold" href="#/auth/login">${icon('user')}Увійти</a>` : isSignedIn() ? '<a class="btn" href="#/me/ratings/all">Усі гравці</a>' : ''}`)}</div>`;
        out.querySelector('[data-open-find]').onclick = () => search.open();
      }
      return;
    }
    const rows = data.players.map(playerSummary).sort((a, b) => (b.wn8 ?? -1) - (a.wn8 ?? -1) || b.s.battles - a.s.battles);
    const any = rows.some((r) => r.s.battles > 0);
    out.innerHTML = `
      <div class="pcards">${rows.map((r, i) => playerCard(r, i)).join('')}</div>
      ${any ? '' : `<div class="panel rise" style="--i:4;margin-top:14px"><div class="empty-state">${icon('battles')}<b>За цей період боїв ще немає</b>Тут з’являються бої, зіграні після додавання гравця. Wargaming оновлює статистику не одразу, тож новий бій з’являється за кілька хвилин, іноді до пів години.</div></div>`}
      <div class="section rise" style="--i:5"><div class="section-head"><h2>Детально</h2><span class="small muted">натисніть на заголовок, щоб відсортувати</span></div><div id="lb"></div></div>
      <div id="lbnotes"></div>
      ${scaleStrip()}`;
    countUp(out);
    sortableTable(
      out.querySelector('#lb'),
      [
        { key: 'nick', label: 'Гравець', cls: 'sticky', sort: (r) => r.nickname.toLowerCase(), html: (r) => `<a class="cell-player" href="#/player/${r.account_id}">${avatar(r.nickname, 'sm')}${esc(r.nickname)}</a>` },
        { key: 'wn8', label: 'WN8', sort: (r) => r.wn8, html: (r) => wn8Html(r.wn8, r.s.battles ? '' : 'Немає боїв за цей період') },
        { key: 'b', label: 'Бої', cls: 'num', sort: (r) => r.s.battles, html: (r) => fmtBattles(r.s.battles) + approxTag(r.boundary) },
        { key: 'wr', label: 'Вінрейт', cls: 'num', sort: (r) => r.wr, html: (r) => fmtPct(r.wr) },
        { key: 'dmg', label: 'Сер. урон', cls: 'num', sort: (r) => r.dmg, html: (r) => fmt0(r.dmg) },
        { key: 'fr', label: 'Фраги', title: 'Фраги за бій', cls: 'num', sort: (r) => r.frags, html: (r) => fmt2(r.frags) },
        { key: 'sp', label: 'Засвіти', title: 'Засвіти за бій', cls: 'num', sort: (r) => r.spots, html: (r) => fmt2(r.spots) },
        { key: 'sv', label: 'Виживання', cls: 'num', sort: (r) => r.surv, html: (r) => fmtPct(r.surv) },
      ],
      rows,
      { sortKey: 'wn8', href: (r) => `#/player/${r.account_id}` },
    );
    out.querySelector('#lbnotes').innerHTML = rows.map((r) => missingNote(r.s, r.nickname)).join('');
  }
  state.reload = () => load(true);
  await load();
}

const welcomeHtml = () => `<div class="panel search-hero nv-hero rise"><div><div class="eyebrow">${icon('chart')}Сервер EU</div><h1>Ваша статистика World of Tanks</h1>
    <p class="muted nv-lead">Увійдіть, і TankPulse записуватиме кожен ваш бій, рахуватиме WN8 і покаже місце серед друзів.</p>
    <div class="nv-start"><a class="btn gold" href="#/auth/login">${icon('user')}Увійти</a><a class="btn" href="#/me/overview">Що дає профіль</a></div></div>
  <div><p class="muted">Або перевірте будь-кого за ніком у грі</p><div data-find-here></div></div></div>`;

function playerCard(r, i) {
  const has = r.s.battles > 0;
  const rank = has ? i + 1 : null;
  return `<a class="pcard rise" href="#/player/${r.account_id}" style="--c:${accentFor(r.wn8)};--i:${i + 2}">
    <div class="pc-top">
      ${rank ? `<span class="rank r${rank}">${rank}</span>` : '<span class="rank">–</span>'}
      ${avatar(r.nickname)}
      <div class="pc-name"><b>${esc(r.nickname)}</b><span>${has ? `${fmtBattles(r.s.battles)} боїв за період` : 'немає боїв за період'}${approxTag(r.boundary)}</span></div>
      <span class="pc-go">${icon('next')}</span>
    </div>
    <div class="pc-wn8">${wn8Html(r.wn8, has ? '' : 'Немає боїв за цей період', 'xl')}</div>
    ${has ? bandBar(r.wn8) : '<div class="bar"></div><div class="bar-note"><span>Чекаємо на бої</span></div>'}
    <div class="pc-stats">
      <div><span>Вінрейт</span><b>${has ? num(r.wr, 'p') : '—'}</b></div>
      <div><span>Сер. урон</span><b>${has ? num(r.dmg) : '—'}</b></div>
      <div><span>Фраги</span><b>${has ? num(r.frags, 2) : '—'}</b></div>
    </div>
  </a>`;
}

// «Назад» of a player leads to the last page that is not a player or a battle: people come from ratings,
// from the search and from a battle.
let before = '';
const crumb = () => `<a class="crumb rise" href="${esc(before || (isSignedIn() ? '#/ratings' : '#/'))}">${icon('back')}Назад</a>`;

const chartState = { range: Number(localStorage.getItem('chartRange') ?? 30) };

async function viewPlayer(id, view) {
  const p = state.players.find((x) => String(x.account_id) === String(id));
  const name = p?.nickname || `Гравець ${id}`;
  app.innerHTML = `${crumb()}
    <div class="panel hero rise" id="hero" style="--i:0">
      <div>
        <div class="hero-id">${avatar(name, 'lg')}<div style="min-width:0"><h1>${esc(name)}</h1>
          <div class="hero-meta">${
            p
              ? `<span>${icon('calendar')}Бої записуються з ${fmtDate(p.baseline_at)}</span><span>${icon('battles')}Записано ${fmt0(p.rec_battles)} боїв</span>`
              : ''
          }</div></div></div>
      </div>
      <div id="hero-ring"><div class="sk" style="width:150px;height:150px;border-radius:50%"></div></div>
    </div>`;
  const ctl = selectionControl(() => load(true));
  app.append(ctl);
  const out = document.createElement('div');
  out.style.marginTop = '18px';
  app.append(out);

  let seq = 0;
  let recs = null;
  async function load(soft = false, refetchRecords = false) {
    const my = ++seq;
    const { params, label } = selParams();
    ctl.setSummary(`Показано: <b>${esc(label)}</b>`);
    if (!soft || !out.children.length) out.innerHTML = skKpis() + skBlock(320) + skBlock(240);
    else out.style.opacity = 0.55;
    let agg;
    try {
      [agg, recs] = await Promise.all([
        api('/api/aggregate', { ...params, account_id: id }),
        recs && !refetchRecords ? recs : api('/api/records', { account_id: id, limit: 5000 }),
      ]);
    } catch (e) {
      if (my !== seq || view !== state.view) return;
      out.style.opacity = '';
      out.innerHTML = `<div class="err">${icon('info')}<div>${esc(e.message)}</div></div>`;
      return;
    }
    if (my !== seq || view !== state.view) return;
    out.style.opacity = '';
    const pl = agg.players[0];
    if (!pl) {
      out.innerHTML = `<div class="err">${icon('info')}<div>Бої цього гравця тут не записуються.</div></div>`;
      return;
    }
    const ps = playerSummary(pl);
    const s = ps.s;
    const hero = app.querySelector('#hero');
    hero.style.setProperty('--c', accentFor(s.wn8));
    const ringBox = app.querySelector('#hero-ring');
    ringBox.innerHTML = wn8Ring(s.wn8, state.sel.mode === 'last' ? `WN8 · ${fmt0(state.sel.n)}` : 'WN8');
    countUp(ringBox, 1200);

    out.innerHTML = `
      <div class="cards">
        ${kpi('battles', 'Бої', num(s.battles, 'b') + approxTag(pl.boundary), `${fmt0(s.wins)} перемог`, 1)}
        ${kpi('target', 'Вінрейт', num(ps.wr, 'p'), '', 2)}
        ${kpi('flame', 'Сер. урон', num(ps.dmg), '', 3)}
        ${kpi('cross', 'Фраги / бій', num(ps.frags, 2), '', 4)}
        ${kpi('eye', 'Засвіти / бій', num(ps.spots, 2), '', 5)}
        ${kpi('heart', 'Виживання', num(ps.surv, 'p'), '', 6)}
        ${kpi('star', 'Сер. досвід', num(ps.xp), '', 7)}
        ${kpi('layers', 'Танків', num(pl.tanks.filter((t) => t.battles > 0).length), 'у цих боях', 8)}
      </div>
      ${missingNote(s)}
      <div class="section rise" style="--i:6">
        <div class="section-head"><h2>WN8 у часі</h2><div class="seg sm" id="crange">${[
          [7, '7 днів'],
          [30, '30 днів'],
          [90, '90 днів'],
          [0, 'Усе'],
        ]
          .map(([d, l]) => `<button data-d="${d}" class="${chartState.range === d ? 'on' : ''}">${l}</button>`)
          .join('')}</div></div>
        <div class="panel" id="chart"></div>
      </div>
      <div class="section rise" style="--i:7"><div class="section-head"><h2>По танках <span class="count">${pl.tanks.length}</span></h2><span class="small muted">${esc(label)}</span></div><div id="tanks"></div></div>
      <div class="section rise" style="--i:8"><div class="section-head"><h2>Історія боїв</h2><span class="small muted">згруповано по днях</span></div><div id="hist"></div></div>`;
    countUp(out);

    // newest first; battles not yet confirmed by the WG API are only listed in the history
    const all = recs.records.filter((r) => r.status !== 'pending');
    const rollN = state.sel.mode === 'last' ? state.sel.n : 100;
    const drawChart = () => {
      const since = chartState.range ? Date.now() / 1000 - chartState.range * 86400 : 0;
      const asc = all.slice().reverse();
      const byDay = new Map();
      for (const r of all) {
        if (r.ts < since) continue;
        const d = new Date(r.ts * 1000);
        d.setHours(12, 0, 0, 0);
        const k = d.getTime();
        if (!byDay.has(k)) byDay.set(k, []);
        byDay.get(k).push(r);
      }
      const daily = [...byDay.entries()].map(([t, rows]) => {
        const x = summarize(rows, state.ev);
        return { t, wn8: x.wn8, battles: x.battles, wr: x.battles ? (100 * x.wins) / x.battles : null, dmg: x.battles ? x.damage / x.battles : null };
      });
      // Records published in one WG update share a timestamp: keep one point per timestamp (the last one).
      const byTs = new Map();
      for (const q of rollingWn8(asc, state.ev, rollN)) if (q.ts >= since) byTs.set(q.ts, { t: q.ts * 1000, wn8: q.wn8 });
      const rolling = [...byTs.values()];
      const box = out.querySelector('#chart');
      renderWn8Chart(box, daily, rolling, `Ковзний WN8 за останні ${fmt0(rollN)} боїв`, (t) => ctl.pickDay(t), state.sel.mode === 'day' ? parseDay(state.sel.day).getTime() : null);
      if (recs.more) box.insertAdjacentHTML('beforeend', '<p class="muted small">Графік побудовано за останніми 5000 записами.</p>');
    };
    const crange = out.querySelector('#crange');
    crange.querySelectorAll('button').forEach((b) =>
      b.addEventListener('click', () => {
        chartState.range = Number(b.dataset.d);
        localStorage.setItem('chartRange', chartState.range);
        crange.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        placeIndicator(crange);
        drawChart();
      }),
    );
    requestAnimationFrame(() => placeIndicator(crange));
    drawChart();
    tankTable(out.querySelector('#tanks'), pl.tanks);
    historyList(out.querySelector('#hist'), recs.records, recs.more, (t) => ctl.pickDay(t), id);
  }
  state.reload = () => load(true, true);
  await load();
}

function tankRows(tanks) {
  return tanks.map((t) => {
    const s = summarize([t], state.ev);
    const v = state.veh[t.tank_id];
    return {
      ...t,
      name: v?.n || `#${t.tank_id}`,
      tier: v?.t ?? 0,
      wn8: s.wn8,
      noEv: !state.ev[t.tank_id],
      wr: pct(t.wins, t.battles),
      dmg: per(t.damage, t.battles),
      frags: per(t.frags, t.battles),
      spots: per(t.spotted, t.battles),
      surv: pct(t.survived, t.battles),
    };
  });
}

function tankTable(el, tanks, { sortKey = 'b' } = {}) {
  sortableTable(
    el,
    [
      { key: 'name', label: 'Танк', cls: 'sticky', sort: (r) => r.name.toLowerCase(), html: (r) => tankHtml(state.veh, r.tank_id) },
      { key: 'tier', label: 'Рів.', cls: 'num', hideSm: true, sort: (r) => r.tier, html: (r) => r.tier || '—' },
      { key: 'b', label: 'Бої', cls: 'num', sort: (r) => r.battles, html: (r) => fmtBattles(r.battles) },
      { key: 'wn8', label: 'WN8', sort: (r) => r.wn8, html: (r) => (r.noEv ? '<span class="wn8 none" title="Для цього танка WN8 не рахується">—</span>' : wn8Html(r.wn8)) },
      { key: 'wr', label: 'Вінрейт', cls: 'num', sort: (r) => r.wr, html: (r) => fmtPct(r.wr) },
      { key: 'dmg', label: 'Урон', cls: 'num', sort: (r) => r.dmg, html: (r) => fmt0(r.dmg) },
      { key: 'fr', label: 'Фраги', cls: 'num', sort: (r) => r.frags, html: (r) => fmt2(r.frags) },
      { key: 'sp', label: 'Засвіти', cls: 'num', sort: (r) => r.spots, html: (r) => fmt2(r.spots) },
      { key: 'sv', label: 'Виживання', cls: 'num', hideSm: true, sort: (r) => r.surv, html: (r) => fmtPct(r.surv) },
    ],
    tankRows(tanks),
    { sortKey, empty: 'Немає боїв за цей період' },
  );
}

function resultHtml(r) {
  if (r.battles === 1) {
    const surv = r.survived ? `<span class="surv" title="Вижив">${icon('heart')}</span>` : '';
    if (r.wins) return `<span class="res win">Перемога</span>${surv}`;
    if (r.losses) return `<span class="res loss">Поразка</span>${surv}`;
    return `<span class="res draw">Нічия</span>${surv}`;
  }
  return `<span class="tag warn" title="Ці бої оновились разом, тому показано їхній загальний підсумок">${r.battles} боїв разом</span> <span class="wl"><span class="win">${r.wins} пер.</span> <span class="faint">·</span> <span class="loss">${r.losses} пор.</span></span>`;
}

// Battles the client mod sent (source 'mod') open their full results on click.
const battleHref = (acc, r) => (acc && r.source === 'mod' && /^\d{1,20}$/.test(r.arena_unique_id) ? `#/battle/${acc}/${r.arena_unique_id}` : null);

function historyList(el, records, more, onDay, acc) {
  let shown = 50;
  const render = () => {
    const rows = records.slice(0, shown);
    // Group by local day (records are newest first).
    const groups = [];
    for (const r of rows) {
      const d = new Date(r.ts * 1000);
      d.setHours(0, 0, 0, 0);
      const k = d.getTime();
      if (!groups.length || groups[groups.length - 1].k !== k) groups.push({ k, rows: [] });
      groups[groups.length - 1].rows.push(r);
    }
    const body = groups
      .map((g) => {
        const dayAll = records.filter((r) => {
          if (r.status === 'pending') return false; // not in the stats until the WG API confirms it
          const d = new Date(r.ts * 1000);
          d.setHours(0, 0, 0, 0);
          return d.getTime() === g.k;
        });
        const ds = summarize(dayAll, state.ev);
        const head = `<tr class="day"><td colspan="8"><div class="dwrap">${onDay ? `<button class="day-link" data-day="${g.k}" title="Статистика за цей день">${esc(dayLabel(g.k))}</button>` : `<b>${esc(dayLabel(g.k))}</b>`}<span>${fmtBattles(ds.battles)} боїв</span><span>вінрейт ${fmtPct(pct(ds.wins, ds.battles))}</span><span>урон ${fmt0(per(ds.damage, ds.battles))}</span>${ds.wn8 != null ? `<span>WN8 ${wn8Html(ds.wn8)}</span>` : ''}</div></td></tr>`;
        return (
          head +
          g.rows
            .map((r) => {
              const k = r.battles;
              const s = summarize([r], state.ev);
              const avg = (v) => (k === 1 ? fmt0(v) : `${fmt0(v)} <span class="faint small">(${fmt1(v / k)}/бій)</span>`);
              const href = battleHref(acc, r);
              const unv = r.status === 'pending'
                ? ` <span class="tag unv" title="Бій щойно прийшов від BattleSync. У статистику (WN8, рейтинг, підсумок дня) він увійде, коли його підтвердить Wargaming API: зазвичай за кілька хвилин, буває й довше.">${icon('clock')}перевіряється</span>`
                : '';
              return `<tr${href ? ` data-href="${href}" class="has-detail${unv ? ' unv' : ''}"` : ''}>
                <td class="muted" title="${fmtTimeFull(r.ts)}">${href ? `<a class="det-link" href="${href}" title="Детальні результати бою">${fmtClock(r.ts)}${icon('next')}</a>` : fmtClock(r.ts)}</td>
                <td class="sticky">${tankHtml(state.veh, r.tank_id)}</td>
                <td>${resultHtml(r)}${unv}</td>
                <td class="num">${avg(r.damage)}</td>
                <td class="num">${avg(r.frags)}</td>
                <td class="num">${avg(r.spotted)}</td>
                <td class="num hide-sm">${avg(r.xp)}</td>
                <td>${state.ev[r.tank_id] ? wn8Html(s.wn8) : '<span class="wn8 none" title="Для цього танка WN8 не рахується">—</span>'}</td>
              </tr>`;
            })
            .join('')
        );
      })
      .join('');
    el.innerHTML = `<div class="tw"><table><thead><tr>
        <th>Час</th><th class="sticky">Танк</th><th>Результат</th><th class="num">Урон</th><th class="num">Фраги</th><th class="num">Засвіти</th><th class="num hide-sm">Досвід</th><th>WN8</th>
      </tr></thead><tbody>${body || `<tr><td colspan="8" class="empty">Ще немає записаних боїв</td></tr>`}</tbody></table></div>`;
    if (onDay) el.querySelectorAll('.day-link').forEach((b) => b.addEventListener('click', () => onDay(Number(b.dataset.day))));
    el.querySelectorAll('tr[data-href]').forEach((tr) =>
      tr.addEventListener('click', (e) => {
        if (e.target.closest('a, button')) return;
        location.hash = tr.dataset.href;
      }),
    );
    if (records.length > shown) {
      const m = document.createElement('div');
      m.className = 'more';
      m.innerHTML = `<button class="btn">Показати ще <span class="muted">${fmt0(records.length - shown)}</span></button>`;
      m.querySelector('button').addEventListener('click', () => {
        shown += 100;
        render();
      });
      el.append(m);
    } else if (more) {
      el.insertAdjacentHTML('beforeend', '<p class="muted small">Показано останні 5000 записів.</p>');
    }
  };
  render();
}

// ------------------------------------------------------- overall (WG) -------

const TANK_FIELDS = 'tank_id,random.battles,random.wins,random.losses,random.damage_dealt,random.spotted,random.frags,random.dropped_capture_points,random.survived_battles,random.xp';

function wgTankRow(t) {
  const r = t.random || {};
  return {
    tank_id: t.tank_id,
    battles: r.battles || 0,
    wins: r.wins || 0,
    losses: r.losses || 0,
    damage: r.damage_dealt || 0,
    spotted: r.spotted || 0,
    frags: r.frags || 0,
    def: r.dropped_capture_points || 0,
    survived: r.survived_battles || 0,
    xp: r.xp || 0,
  };
}

async function viewOverall(id, view) {
  app.innerHTML = `${crumb()}<div id="ov"></div>`;
  await showOverall(id, app.querySelector('#ov'), view);
}

async function showOverall(id, el, view) {
  el.innerHTML = `<div class="sk" style="height:200px;border-radius:18px"></div><div style="margin-top:18px">${skKpis()}</div>${skBlock(300)}`;
  let info;
  let tanks;
  try {
    [info, tanks] = await Promise.all([
      wg('/account/info/', {
        account_id: id,
        extra: 'statistics.random',
        fields:
          'nickname,created_at,last_battle_time,global_rating,statistics.random.battles,statistics.random.wins,statistics.random.damage_dealt,statistics.random.frags,statistics.random.spotted,statistics.random.survived_battles,statistics.random.dropped_capture_points,statistics.random.xp',
      }),
      wg('/tanks/stats/', { account_id: id, extra: 'random', fields: TANK_FIELDS }),
    ]);
  } catch (e) {
    if (view !== state.view) return;
    el.innerHTML = `<div class="err">${icon('info')}<div>${esc(e.message)}</div></div>`;
    return;
  }
  if (view !== state.view) return;
  const a = info?.[id];
  if (!a) {
    el.innerHTML = `<div class="err">${icon('info')}<div>Гравця не знайдено на сервері EU.</div></div>`;
    return;
  }
  const rows = (tanks?.[id] || []).map(wgTankRow).filter((r) => r.battles > 0);
  const s = summarize(rows, state.ev);
  const r = a.statistics?.random || {};
  el.innerHTML = `
    <div class="panel hero rise" style="--c:${accentFor(s.wn8)}">
      <div>
        <div class="hero-id">${avatar(a.nickname, 'lg')}<div style="min-width:0"><h1>${esc(a.nickname)}</h1>
          <div class="hero-meta"><span>${icon('calendar')}Акаунт з ${fmtDate(a.created_at)}</span><span>${icon('clock')}Останній бій ${fmtTimeFull(a.last_battle_time).slice(0, 17)}</span><span>${icon('star')}Рейтинг WG ${fmt0(a.global_rating)}</span></div></div></div>
      </div>
      ${wn8Ring(s.wn8, 'WN8')}
    </div>
    <div class="cards">
      ${kpi('battles', 'Бої', num(r.battles), `${fmt0(r.wins)} перемог`, 1)}
      ${kpi('target', 'Вінрейт', num(pct(r.wins, r.battles), 'p'), '', 2)}
      ${kpi('flame', 'Сер. урон', num(per(r.damage_dealt, r.battles)), '', 3)}
      ${kpi('cross', 'Фраги / бій', num(per(r.frags, r.battles), 2), '', 4)}
      ${kpi('eye', 'Засвіти / бій', num(per(r.spotted, r.battles), 2), '', 5)}
      ${kpi('heart', 'Виживання', num(pct(r.survived_battles, r.battles), 'p'), '', 6)}
      ${kpi('star', 'Сер. досвід', num(per(r.xp, r.battles)), '', 7)}
      ${kpi('layers', 'Танків', num(rows.length), 'з боями у випадкових', 8)}
    </div>
    ${missingNote(s)}
    <div class="section rise" style="--i:6"><div class="section-head"><h2>По танках <span class="count">${rows.length}</span></h2></div><div id="ovt"></div></div>`;
  countUp(el, 1100);
  tankTable(el.querySelector('#ovt'), rows);
}

// -------------------------------------------------------------- router -----

let profileRequest;
let profileResume;
let mine = false; // the page on screen was one of Player Center

const who = () => ({ auth: Boolean(authConfig()), guest: isGuest(), signedIn: isSignedIn() });
let home = null; // whether the open rating on screen is the first page of a guest
const recorded = (id) => state.players.some((p) => String(p.account_id) === String(id));

// The address of the page stays: the router would take #main for a page.
document.querySelector('.nv-skip').addEventListener('click', (event) => {
  event.preventDefault();
  const main = document.getElementById('main');
  main.focus({ preventScroll: true });
  main.scrollIntoView();
});

const search = setupSearch(document.querySelector('.top'), {
  tanks: () => state.veh,
  signedIn: isSignedIn,
  remote: Boolean(CONFIG.WG_APP_ID),
  // The field is left, and the keyboard goes on from the page.
  open: (to) => { location.hash = to; document.getElementById('main').focus({ preventScroll: true }); },
  // Without a key of Wargaming only those are found whose battles are recorded here.
  players: async (value) => (CONFIG.WG_APP_ID ? await wg('/account/list/', { search: value, type: 'startswith', limit: 5 }) ?? []
    : state.players.filter((p) => p.nickname.toLowerCase().startsWith(value.toLowerCase())).slice(0, 5))
    .map((p) => ({ nickname: p.nickname, recorded: recorded(p.account_id), to: `#/${CONFIG.WG_APP_ID ? 'overall' : 'player'}/${p.account_id}` })),
});

// The menu around the page: the tab, the sections and what the avatar and the bell mark.
function drawMenu(next) {
  markTab(tabs, next, who());
  drawSections(sections, next, { ...who(), recorded: recorded(next.arg) });
  paintSocialIndicators();
  document.title = titleOf(next);
  // Straight to the first page, without a step for the way back.
  document.querySelector('.brand').href = isSignedIn() ? '#/me/overview' : '#/';
  document.body.classList.toggle('nv-guest-home', Boolean(next.home && isGuest()));
}

// `inside`: the address has changed under a page that stays. The sections of «Друзі» and «Рейтинги» then
// change without the page being read again.
async function route({ inside = false } = {}) {
  const next = place(location.hash, who());
  if (next.to) {
    // An old address leaves no step for the way back.
    history.replaceState(null, '', next.to);
    void route({ inside });
    return void (next.find && search.open());
  }
  // A session that has ended under a page leads to the sign-in. What a profile gives is for those who came
  // to the address as guests.
  if (next.view === 'guest' && mine && !inside) {
    location.hash = '#/auth/login';
    return;
  }
  mine = next.view === 'me';
  const [, a, b, arg] = (location.hash.replace(/^#/, '') || '/').split('/');
  leaveInvite(a, b);
  if (inside && app.querySelector('.me-view')?.openSection?.(next)) {
    drawMenu(next);
    window.scrollTo({ top: 0, behavior: 'instant' });
    return;
  }
  home = next.view === 'open' ? next.home : null;
  profileRequest?.abort();
  // The rules stay on the screen while only the marked rule changes.
  app.querySelector(a === 'rules' ? '.me-view:not(.rules-page)' : '.me-view')?.remove();
  const view = ++state.view;
  state.reload = null;
  search.place(null);
  drawMenu(next);
  window.scrollTo({ top: 0, behavior: 'instant' });
  // A page of Player Center may leave while it is still being read: it ends its own requests.
  const own = () => {
    profileRequest = new AbortController();
    const root = document.createElement('div');
    app.replaceChildren(root);
    return root;
  };
  try {
    if (next.view === 'player') await viewPlayer(next.arg, view);
    else if (next.view === 'overall') await viewOverall(next.arg, view);
    else if (next.view === 'battle') await viewBattle({ app, state, wg, api, wgTankRow, tankFields: TANK_FIELDS }, next.arg, next.arena, view);
    else if (next.view === 'marks' || next.view === 'mastery') await viewThresholds(next.view, view);
    else if (next.view === 'pm') await viewPm(view);
    else if (next.view === 'tank') await viewTank(next.arg, view);
    else if (next.view === 'mods') await viewMods(view);
    else if (next.view === 'auth') await viewAuthRoute(app, b, arg || '');
    else if (next.view === 'unsubscribe') viewUnsubscribe(app, b || '');
    else if (next.view === 'rules') viewRules(app, b);
    else if (next.view === 'suspended') await viewSuspended(app);
    else if (next.view === 'guest') {
      const root = own();
      root.className = 'me-view';
      root.dataset.section = 'guest';
      root.innerHTML = guestHtml(next.tab);
      root.revalidate = async () => isGuest();
    }
    else if (next.view === 'me') await viewProfile(own(), next, state, profileRequest.signal);
    // All that follows the prefix: anything more than a code is a code of a wrong form.
    else if (next.view === 'invite') await viewInvite(own(), location.hash.slice('#/invite/'.length), profileRequest.signal);
    else await viewRecorded(view);
  } catch (e) {
    console.error(e);
    if (view === state.view) app.innerHTML = `<div class="err">${icon('info')}<div>Помилка: ${esc(e.message)}</div></div>`;
  }
}

window.addEventListener('hashchange', (event) => {
  search.close();
  const left = new URL(event.oldURL).hash;
  if (left && !/^#\/(player|overall|battle|auth|invite|unsubscribe|suspended)(\/|$)/.test(left)) before = left;
  void route({ inside: true });
  // The pages of the profile show the person themselves.
  if (!/^#\/me(\/|$)/.test(location.hash)) void readPerson();
  if (isAway()) void syncSession();
});
app.addEventListener('me-game-change', () => route());
onAccountChange(() => {
  before = '';
  // A hidden page is looked at again when the person returns to it.
  if (!document.hidden && (/^#\/(me|invite)(\/|$)/.test(location.hash) || place(location.hash, who()).to)) void route();
  else void readPerson();
});
// The menu follows the session also under a page that has nothing to do with it.
onSession(({ left }) => {
  // What one person has typed does not stay for the next one.
  if (left) search.clear();
  const next = place(location.hash, who());
  // The open rating greets a guest and nobody else.
  if (next.view === 'open' && home !== null && next.home !== home) void route();
  else if (!next.to) drawMenu(next);
});
window.addEventListener('pagehide', () => {
  setAway(true);
  profileRequest?.abort();
  // The rules hold nothing of anybody and stay for the way back.
  app.querySelector('.me-view:not(.rules-page), .suspended-page')?.remove();
});
window.addEventListener('pageshow', (event) => {
  if (!event.persisted) return;
  if (!isSignedIn()) setAway(false);
  if (/^#\/(me|account|invite|suspended)(\/|$)/.test(location.hash)) void route();
  else void syncSession();
});
function resumeProfile(root) {
  if (profileResume?.root === root) return profileResume.promise;
  const resume = { root };
  resume.promise = (async () => {
    const valid = await root?.revalidate?.();
    // Hiding the page drops the pending check, so a check never outlives the visit it was made for.
    if (profileResume !== resume) return;
    profileResume = null;
    if (document.hidden || (root && !root.isConnected)) return;
    if (!valid) {
      // A failed check (null) keeps a page that was never hidden; a hidden one stays closed.
      if (valid !== null || root.inert) route();
      return;
    }
    root.inert = false;
    root.style.visibility = '';
    setAway(false);
    void root.refreshFriends?.();
  })();
  profileResume = resume;
  return resume.promise;
}

window.addEventListener('focus', () => {
  if (document.hidden) return;
  const root = app.querySelector('.me-view:is([data-section="friends"], [data-section="ratings"], [data-section="settings"], [data-section="notifications"], [data-section="moderation"])');
  if (root?.revalidate) void resumeProfile(root);
  else if (isAway() || app.querySelector('.me-view')) void syncSession();
  else void refreshSocialSummary();
});
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !isSignedIn()) setAway(document.hidden);
  if (!/^#\/(me|invite)(\/|$)/.test(location.hash)) {
    if (document.hidden) return;
    // Somebody has signed in in another tab meanwhile, and the first page is theirs now.
    if (place(location.hash, who()).to) return void route();
    void syncSession();
    return;
  }
  const root = app.querySelector('.me-view');
  if (document.hidden) {
    profileResume = null;
    if (!root) return;
    root.style.visibility = 'hidden';
    root.inert = true;
    root.querySelector('.token-once')?.remove();
    // A report keeps what was typed: «Правила» in it opens another tab.
    root.querySelector('dialog[open]:not([data-report-dialog])')?.close();
    return;
  }
  if (root?.dataset.section !== 'friends') void refreshSocialSummary();
  // The invitation before a sign-in has no session to check, but the person may have signed in in
  // another tab meanwhile.
  if (root || /^#\/me(\/|$)/.test(location.hash)) await resumeProfile(root);
  else if (isSignedIn()) route();
});
window.addEventListener('resize', () => {
  placeIndicator(tabs);
  document.querySelectorAll('.seg').forEach((g) => placeIndicator(g));
});
document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t.closest('input, textarea, select, [contenteditable]')) return;
  e.preventDefault();
  search.open();
});

setupServices({ app, state, wg, api, getJson, wgTankRow });
// Without an answer about the sign-in the open tabs come first, and it is asked for again.
async function startAuth(wait = 4000) {
  const slow = setTimeout(() => drawTabs(tabs, who()), 2500);
  const answer = await initAuth();
  clearTimeout(slow);
  drawTabs(tabs, who());
  if (answer === null) setTimeout(async () => { if (await startAuth(Math.min(wait * 2, 300_000))) { void route(); void readPerson(); } }, wait);
  return answer;
}
await Promise.all([loadReference(), refreshPlayers(), startAuth()]);
void route();
if (!/^#\/me(\/|$)/.test(location.hash)) void readPerson();
setInterval(refreshPlayers, 30_000);
setInterval(renderStatus, 5_000);
