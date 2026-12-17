import { CONFIG } from './config.js';
import { lastN, rollingWn8, summarize } from './wn8.js';
import {
  ago, esc, fmt0, fmt1, fmt2, fmtBattles, fmtPct, fmtTime, fmtTimeFull, pct, per, scaleLegend, sortableTable, tankHtml, wn8Chart, wn8Html,
} from './ui.js';

const app = document.getElementById('app');
const state = {
  veh: {},
  ev: {},
  evMeta: null,
  players: [],
  lastCheck: null,
  sel: loadSel(),
};

// ---------------------------------------------------------------- data ----

async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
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
  if (body.status !== 'ok') throw new Error(`Wargaming API: ${body.error?.message || 'помилка'}`);
  return body.data;
}

async function loadReference() {
  const [veh, ev] = await Promise.all([getJson('data/vehicles.json').catch(() => null), getJson('data/expected.json').catch(() => null)]);
  state.veh = veh?.data || {};
  state.ev = ev?.data || {};
  state.evMeta = ev;
  document.getElementById('ref-info').textContent = ev
    ? `Expected values: ${ev.source} ${ev.version || ''} (${Object.keys(state.ev).length} танків) · довідник танків: ${Object.keys(state.veh).length}`
    : 'Expected values ще не завантажені';
}

async function refreshPlayers() {
  try {
    const r = await api('/api/players');
    state.players = r.players;
    state.lastCheck = r.last_check;
  } catch (e) {
    state.playersError = e.message;
  }
  renderStatus();
}

function renderStatus() {
  const el = document.getElementById('status');
  if (!state.lastCheck) {
    el.innerHTML = state.playersError ? `<span class="dot stale"></span>API недоступне` : '';
    return;
  }
  const stale = Date.now() / 1000 - state.lastCheck > 300;
  const tb = state.players.reduce((a, p) => a + p.rec_battles, 0);
  const ts = state.players.reduce((a, p) => a + p.rec_single, 0);
  el.innerHTML =
    `<span class="dot ${stale ? 'stale' : ''}"></span>Остання перевірка: <span title="${fmtTimeFull(state.lastCheck)}">${ago(state.lastCheck)}</span>` +
    (tb ? ` · окремо записано ${fmtPct(pct(ts, tb))} з ${fmt0(tb)} боїв` : '');
}

// ----------------------------------------------------------- selection ----

function loadSel() {
  try {
    const s = JSON.parse(localStorage.getItem('sel'));
    if (s && (s.mode === 'last' || s.mode === 'period')) return s;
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

/** Selection → API params + human label. */
function selParams(sel = state.sel) {
  if (sel.mode === 'last') return { params: { n: sel.n }, label: `останні ${sel.n} боїв` };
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

function selectionControl(onChange) {
  const s = state.sel;
  const wrap = document.createElement('div');
  wrap.className = 'sel';
  const period = s.mode === 'period';
  wrap.innerHTML = `
    <div class="seg" role="group" aria-label="Режим">
      <button data-mode="last" class="${!period ? 'on' : ''}">Останні N боїв</button>
      <button data-mode="period" class="${period ? 'on' : ''}">Період</button>
    </div>
    ${
      !period
        ? `<div class="row">
             <label>N = <input type="number" min="1" max="100000" step="1" value="${s.n}" id="sel-n"></label>
             <div class="seg">${[100, 500, 1000].map((n) => `<button data-n="${n}" class="${s.n === n ? 'on' : ''}">${n}</button>`).join('')}</div>
           </div>`
        : `<div class="row">
             <div class="seg">${[
               ['today', 'Сьогодні'],
               ['7d', '7 днів'],
               ['30d', '30 днів'],
               ['range', 'Діапазон'],
             ]
               .map(([k, l]) => `<button data-p="${k}" class="${s.p === k ? 'on' : ''}">${l}</button>`)
               .join('')}</div>
             ${
               s.p === 'range'
                 ? `<input type="date" id="sel-from" value="${s.from || isoDate(Date.now() - 6 * 86400000)}"> — <input type="date" id="sel-to" value="${s.to || isoDate(Date.now())}">`
                 : ''
             }
           </div>`
    }`;
  const set = (ns) => {
    state.sel = ns;
    saveSel();
    onChange();
  };
  wrap.querySelectorAll('[data-mode]').forEach((b) =>
    b.addEventListener('click', () => {
      if (b.dataset.mode === 'last') set({ mode: 'last', n: state.sel.n || 100 });
      else set({ mode: 'period', p: state.sel.p || '7d', from: state.sel.from, to: state.sel.to, n: state.sel.n });
    }),
  );
  wrap.querySelectorAll('[data-n]').forEach((b) => b.addEventListener('click', () => set({ mode: 'last', n: Number(b.dataset.n) })));
  const ni = wrap.querySelector('#sel-n');
  if (ni)
    ni.addEventListener('change', () => {
      const n = Math.max(1, Math.min(100000, Math.round(Number(ni.value) || 100)));
      set({ mode: 'last', n });
    });
  wrap.querySelectorAll('[data-p]').forEach((b) =>
    b.addEventListener('click', () => set({ ...state.sel, mode: 'period', p: b.dataset.p, from: state.sel.from || isoDate(Date.now() - 6 * 86400000), to: state.sel.to || isoDate(Date.now()) })),
  );
  const fi = wrap.querySelector('#sel-from');
  const ti = wrap.querySelector('#sel-to');
  if (fi && ti) {
    const upd = () => fi.value && ti.value && set({ ...state.sel, from: fi.value <= ti.value ? fi.value : ti.value, to: fi.value <= ti.value ? ti.value : fi.value });
    fi.addEventListener('change', upd);
    ti.addEventListener('change', upd);
  }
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
    singleShare: pct(p.single, s.battles),
  };
}

function approxTag(boundary) {
  return boundary > 1 ? ` <span class="tag warn" title="Межа N припала на запис із ${boundary} боїв; його частку взято пропорційно">≈ ±${boundary - 1}</span>` : '';
}

function missingNote(s) {
  if (!s.missing.length) return '';
  const names = [...new Set(s.missing)].map((id) => state.veh[id]?.n || `#${id}`);
  return `<div class="note">${fmtBattles(s.missingBattles)} боїв на танках без expected values не входять у WN8: ${esc(names.slice(0, 12).join(', '))}${names.length > 12 ? '…' : ''}</div>`;
}

// ------------------------------------------------------------- views -------

async function viewRecorded() {
  app.innerHTML = '<h1>Записані бої</h1>';
  const ctl = selectionControl(() => route());
  app.append(ctl);
  const out = document.createElement('div');
  out.innerHTML = '<p class="muted">Завантаження…</p>';
  app.append(out);
  const { params, label } = selParams();
  let data;
  try {
    data = await api('/api/aggregate', params);
  } catch (e) {
    out.innerHTML = `<div class="err">Не вдалося отримати дані з бекенду: ${esc(e.message)}</div>`;
    return;
  }
  const rows = data.players.map(playerSummary);
  out.innerHTML = `<p class="muted">Лідерборд друзів — ${esc(label)}. Лише бої, записані трекером.</p><div id="lb"></div><div id="lbnotes"></div>${scaleLegend()}`;
  sortableTable(
    out.querySelector('#lb'),
    [
      { key: 'nick', label: 'Гравець', cls: 'sticky', sort: (r) => r.nickname.toLowerCase(), html: (r) => `<a href="#/player/${r.account_id}">${esc(r.nickname)}</a>` },
      { key: 'wn8', label: 'WN8', sort: (r) => r.wn8, html: (r) => wn8Html(r.wn8, r.s.battles ? '' : 'Немає боїв у вибірці') },
      { key: 'b', label: 'Бої', cls: 'num', sort: (r) => r.s.battles, html: (r) => fmtBattles(r.s.battles) + approxTag(r.boundary) },
      { key: 'wr', label: 'Вінрейт', cls: 'num', sort: (r) => r.wr, html: (r) => fmtPct(r.wr) },
      { key: 'dmg', label: 'Сер. урон', cls: 'num', sort: (r) => r.dmg, html: (r) => fmt0(r.dmg) },
      { key: 'fr', label: 'Фраги', title: 'Фраги за бій', cls: 'num', sort: (r) => r.frags, html: (r) => fmt2(r.frags) },
      { key: 'sp', label: 'Засвіти', title: 'Засвіти за бій', cls: 'num', sort: (r) => r.spots, html: (r) => fmt2(r.spots) },
      { key: 'sv', label: 'Виживання', cls: 'num', sort: (r) => r.surv, html: (r) => fmtPct(r.surv) },
      { key: 'one', label: 'Окремо', title: 'Частка боїв, записаних окремо (точна статистика бою)', cls: 'num', hideSm: true, sort: (r) => r.singleShare, html: (r) => fmtPct(r.singleShare) },
    ],
    rows,
    { sortKey: 'wn8' },
  );
  const notes = rows.map((r) => (r.s.missing.length ? `<b>${esc(r.nickname)}:</b> ${missingNote(r.s)}` : '')).join('');
  out.querySelector('#lbnotes').innerHTML = notes;
  if (!rows.some((r) => r.s.battles > 0))
    out.querySelector('#lbnotes').innerHTML += '<div class="note">У вибірці ще немає записаних боїв. Записуються бої, зіграні після додавання гравця у трекер.</div>';
}

const chartState = { range: 30 };

async function viewPlayer(id) {
  const p = state.players.find((x) => String(x.account_id) === String(id));
  app.innerHTML = `<p><a href="#/">← Лідерборд</a></p><h1>${esc(p?.nickname || `Гравець ${id}`)}</h1>`;
  if (p)
    app.insertAdjacentHTML(
      'beforeend',
      `<p class="muted small">Відстежується з ${fmtTimeFull(p.baseline_at)} · записано ${fmt0(p.rec_battles)} боїв (${fmtPct(pct(p.rec_single, p.rec_battles))} окремо) · <a href="#/overall/${id}">загальна статистика</a></p>`,
    );
  const ctl = selectionControl(() => route());
  app.append(ctl);
  const out = document.createElement('div');
  out.innerHTML = '<p class="muted">Завантаження…</p>';
  app.append(out);

  const { params, label } = selParams();
  let agg;
  let recs;
  try {
    [agg, recs] = await Promise.all([api('/api/aggregate', { ...params, account_id: id }), api('/api/records', { account_id: id, limit: 5000 })]);
  } catch (e) {
    out.innerHTML = `<div class="err">Не вдалося отримати дані: ${esc(e.message)}</div>`;
    return;
  }
  const pl = agg.players[0];
  if (!pl) {
    out.innerHTML = '<div class="err">Гравця немає у списку відстеження.</div>';
    return;
  }
  const ps = playerSummary(pl);
  const s = ps.s;
  out.innerHTML = `
    <div class="cards">
      <div class="card"><div class="k">WN8 (${esc(label)})</div><div class="v">${wn8Html(s.wn8)}</div></div>
      <div class="card"><div class="k">Бої</div><div class="v">${fmtBattles(s.battles)}${approxTag(pl.boundary)}</div></div>
      <div class="card"><div class="k">Вінрейт</div><div class="v">${fmtPct(ps.wr)}</div></div>
      <div class="card"><div class="k">Сер. урон</div><div class="v">${fmt0(ps.dmg)}</div></div>
      <div class="card"><div class="k">Фраги / бій</div><div class="v">${fmt2(ps.frags)}</div></div>
      <div class="card"><div class="k">Засвіти / бій</div><div class="v">${fmt2(ps.spots)}</div></div>
      <div class="card"><div class="k">Виживання</div><div class="v">${fmtPct(ps.surv)}</div></div>
      <div class="card"><div class="k">Записано окремо</div><div class="v">${fmtPct(ps.singleShare)}</div></div>
    </div>
    ${missingNote(s)}
    <h2>WN8 у часі</h2>
    <div class="row" style="margin-bottom:8px"><div class="seg" id="crange">${[
      [7, '7 днів'],
      [30, '30 днів'],
      [90, '90 днів'],
      [0, 'Усе'],
    ]
      .map(([d, l]) => `<button data-d="${d}" class="${chartState.range === d ? 'on' : ''}">${l}</button>`)
      .join('')}</div></div>
    <div class="panel" id="chart"></div>
    <h2>По танках <span class="muted small">(${esc(label)})</span></h2>
    <div id="tanks"></div>
    <h2>Історія боїв</h2>
    <div id="hist"></div>`;

  // Chart
  const all = recs.records; // newest first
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
      return { t, wn8: x.wn8, battles: x.battles };
    });
    const rolling = rollingWn8(asc, state.ev, rollN)
      .filter((p) => p.ts >= since)
      .map((p) => ({ t: p.ts * 1000, wn8: p.wn8 }));
    out.querySelector('#chart').innerHTML = wn8Chart(daily, rolling, `Ковзний WN8 за останні ${rollN} боїв`) + (recs.more ? '<p class="muted small">Графік побудовано за останніми 5000 записами.</p>' : '');
  };
  out.querySelectorAll('#crange button').forEach((b) =>
    b.addEventListener('click', () => {
      chartState.range = Number(b.dataset.d);
      out.querySelectorAll('#crange button').forEach((x) => x.classList.toggle('on', x === b));
      drawChart();
    }),
  );
  drawChart();

  // Tanks
  tankTable(out.querySelector('#tanks'), pl.tanks);

  // History
  historyList(out.querySelector('#hist'), all, recs.more, id);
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
      { key: 'wn8', label: 'WN8', sort: (r) => r.wn8, html: (r) => (r.noEv ? '<span class="tag warn" title="Немає expected values — не входить у WN8">немає EV</span>' : wn8Html(r.wn8)) },
      { key: 'wr', label: 'Вінрейт', cls: 'num', sort: (r) => r.wr, html: (r) => fmtPct(r.wr) },
      { key: 'dmg', label: 'Урон', cls: 'num', sort: (r) => r.dmg, html: (r) => fmt0(r.dmg) },
      { key: 'fr', label: 'Фраги', cls: 'num', sort: (r) => r.frags, html: (r) => fmt2(r.frags) },
      { key: 'sp', label: 'Засвіти', cls: 'num', sort: (r) => r.spots, html: (r) => fmt2(r.spots) },
      { key: 'sv', label: 'Виживання', cls: 'num', hideSm: true, sort: (r) => r.surv, html: (r) => fmtPct(r.surv) },
    ],
    tankRows(tanks),
    { sortKey, empty: 'Немає боїв у вибірці' },
  );
}

function resultHtml(r) {
  if (r.battles === 1) {
    if (r.wins) return '<span class="win">Перемога</span>';
    if (r.losses) return '<span class="loss">Поразка</span>';
    return '<span class="draw">Нічия</span>';
  }
  return `<span class="tag warn" title="Між двома перевірками на цьому танку зіграно кілька боїв — статистика сумарна">${r.battles} боїв разом</span> <span class="win">${r.wins} пер.</span> · <span class="loss">${r.losses} пор.</span>`;
}

function historyList(el, records, more, id) {
  let shown = 50;
  const render = () => {
    const rows = records.slice(0, shown);
    el.innerHTML = `<div class="tw"><table><thead><tr>
        <th>Час</th><th class="sticky">Танк</th><th>Результат</th><th class="num">Урон</th><th class="num">Фраги</th><th class="num">Засвіти</th><th class="num hide-sm">Досвід</th><th>WN8</th>
      </tr></thead><tbody>${
        rows.length
          ? rows
              .map((r) => {
                const k = r.battles;
                const s = summarize([r], state.ev);
                const avg = (v) => (k === 1 ? fmt0(v) : `${fmt0(v)} <span class="muted small">(${fmt1(v / k)}/бій)</span>`);
                return `<tr>
              <td title="${fmtTimeFull(r.ts)}">${fmtTime(r.ts)}</td>
              <td class="sticky">${tankHtml(state.veh, r.tank_id)}</td>
              <td>${resultHtml(r)}${r.battles === 1 && !r.survived ? '' : r.battles === 1 ? ' <span class="muted small" title="Вижив">♥</span>' : ''}</td>
              <td class="num">${avg(r.damage)}</td>
              <td class="num">${avg(r.frags)}</td>
              <td class="num">${avg(r.spotted)}</td>
              <td class="num hide-sm">${avg(r.xp)}</td>
              <td>${state.ev[r.tank_id] ? wn8Html(s.wn8) : '<span class="tag warn">немає EV</span>'}</td>
            </tr>`;
              })
              .join('')
          : '<tr><td colspan="8" class="muted">Ще немає записаних боїв</td></tr>'
      }</tbody></table></div>`;
    if (records.length > shown) {
      const m = document.createElement('div');
      m.className = 'more';
      m.innerHTML = `<button class="btn">Показати ще (${records.length - shown})</button>`;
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

async function viewOverall(id) {
  app.innerHTML = `<h1>Загальна статистика</h1>
    <p class="muted">Уся статистика випадкових боїв акаунта — прямо з Wargaming API (сервер EU).</p>
    <div class="row" style="margin-bottom:12px">
      <div class="search">
        <input type="search" id="q" placeholder="Нікнейм гравця EU…" autocomplete="off" spellcheck="false" aria-label="Пошук гравця">
        <div class="sugg" id="sugg" hidden></div>
      </div>
    </div>
    <div class="chips">${state.players.map((p) => `<a class="chip" href="#/overall/${p.account_id}">${esc(p.nickname)}</a>`).join('')}</div>
    <div id="ov" style="margin-top:14px"></div>`;
  setupSearch();
  if (id) await showOverall(id, app.querySelector('#ov'));
}

function setupSearch() {
  const q = app.querySelector('#q');
  const box = app.querySelector('#sugg');
  let timer;
  let seq = 0;
  let items = [];
  let idx = -1;
  const close = () => {
    box.hidden = true;
    idx = -1;
  };
  const go = (it) => {
    close();
    location.hash = `#/overall/${it.account_id}`;
  };
  const draw = () => {
    box.innerHTML = items.length
      ? items.map((it, i) => `<button data-i="${i}" class="${i === idx ? 'on' : ''}">${esc(it.nickname)}</button>`).join('')
      : '<div class="muted" style="padding:8px 12px">Нічого не знайдено</div>';
    box.hidden = false;
    box.querySelectorAll('button').forEach((b) => b.addEventListener('mousedown', (e) => {
      e.preventDefault();
      go(items[Number(b.dataset.i)]);
    }));
  };
  q.addEventListener('input', () => {
    clearTimeout(timer);
    const v = q.value.trim();
    if (v.length < 3) return close();
    timer = setTimeout(async () => {
      const my = ++seq;
      try {
        const res = await wg('/account/list/', { search: v, type: 'startswith', limit: 8 });
        if (my !== seq) return;
        items = res || [];
        idx = -1;
        draw();
      } catch (e) {
        box.innerHTML = `<div class="err" style="margin:0">${esc(e.message)}</div>`;
        box.hidden = false;
      }
    }, 300);
  });
  q.addEventListener('keydown', async (e) => {
    if (e.key === 'ArrowDown' && items.length) {
      idx = Math.min(items.length - 1, idx + 1);
      draw();
      e.preventDefault();
    } else if (e.key === 'ArrowUp' && items.length) {
      idx = Math.max(0, idx - 1);
      draw();
      e.preventDefault();
    } else if (e.key === 'Enter') {
      if (idx >= 0 && items[idx]) return go(items[idx]);
      const v = q.value.trim();
      if (!v) return;
      try {
        const res = await wg('/account/list/', { search: v, type: 'exact', limit: 1 });
        if (res && res[0]) go(res[0]);
        else {
          items = [];
          draw();
        }
      } catch {}
    } else if (e.key === 'Escape') close();
  });
  q.addEventListener('blur', () => setTimeout(close, 150));
}

async function showOverall(id, el) {
  el.innerHTML = '<p class="muted">Завантаження з Wargaming API…</p>';
  let info;
  let tanks;
  try {
    [info, tanks] = await Promise.all([
      wg('/account/info/', {
        account_id: id,
        extra: 'statistics.random',
        fields: 'nickname,created_at,last_battle_time,global_rating,statistics.random.battles,statistics.random.wins,statistics.random.damage_dealt,statistics.random.frags,statistics.random.spotted,statistics.random.survived_battles,statistics.random.dropped_capture_points,statistics.random.xp',
      }),
      wg('/tanks/stats/', { account_id: id, extra: 'random', fields: TANK_FIELDS }),
    ]);
  } catch (e) {
    el.innerHTML = `<div class="err">${esc(e.message)}</div>`;
    return;
  }
  const a = info?.[id];
  if (!a) {
    el.innerHTML = '<div class="err">Гравця не знайдено на сервері EU.</div>';
    return;
  }
  const rows = (tanks?.[id] || []).map(wgTankRow).filter((r) => r.battles > 0);
  const s = summarize(rows, state.ev);
  const r = a.statistics?.random || {};
  const tracked = state.players.some((p) => String(p.account_id) === String(id));
  el.innerHTML = `
    <h2 style="margin-top:0">${esc(a.nickname)} ${tracked ? `<a class="tag" href="#/player/${id}">відстежується → записані бої</a>` : ''}</h2>
    <p class="muted small">Акаунт з ${fmtTimeFull(a.created_at).slice(0, 10)} · останній бій ${fmtTimeFull(a.last_battle_time)} · рейтинг WG ${fmt0(a.global_rating)}</p>
    <div class="cards">
      <div class="card"><div class="k">WN8 (random)</div><div class="v">${wn8Html(s.wn8)}</div></div>
      <div class="card"><div class="k">Бої</div><div class="v">${fmt0(r.battles)}</div></div>
      <div class="card"><div class="k">Вінрейт</div><div class="v">${fmtPct(pct(r.wins, r.battles))}</div></div>
      <div class="card"><div class="k">Сер. урон</div><div class="v">${fmt0(per(r.damage_dealt, r.battles))}</div></div>
      <div class="card"><div class="k">Фраги / бій</div><div class="v">${fmt2(per(r.frags, r.battles))}</div></div>
      <div class="card"><div class="k">Засвіти / бій</div><div class="v">${fmt2(per(r.spotted, r.battles))}</div></div>
      <div class="card"><div class="k">Виживання</div><div class="v">${fmtPct(pct(r.survived_battles, r.battles))}</div></div>
      <div class="card"><div class="k">Сер. досвід</div><div class="v">${fmt0(per(r.xp, r.battles))}</div></div>
    </div>
    ${missingNote(s)}
    ${
      tracked
        ? ''
        : `<div class="note"><b>Цей гравець не відстежується.</b> Трекер записує лише бої гравців зі списку. Щоб додати <b>${esc(a.nickname)}</b>, попросіть власника трекера виконати:
           <pre>curl -X POST -H "Authorization: Bearer &lt;ADMIN_TOKEN&gt;" -H "Content-Type: application/json" \\
  -d '{"nickname":"${esc(a.nickname)}"}' ${esc(CONFIG.API_BASE)}/api/admin/players</pre>
           Запис почнеться з наступного бою після додавання; минулі бої не відновлюються.</div>`
    }
    <h2>По танках <span class="muted small">(${rows.length})</span></h2>
    <div id="ovt"></div>`;
  tankTable(el.querySelector('#ovt'), rows);
}

// -------------------------------------------------------------- router -----

async function route() {
  const h = location.hash.replace(/^#/, '') || '/';
  const [, a, b] = h.split('/');
  document.querySelectorAll('.tabs a').forEach((x) => x.classList.toggle('on', x.dataset.tab === (a === 'overall' ? 'overall' : 'recorded')));
  window.scrollTo(0, 0);
  try {
    if (a === 'player' && b) await viewPlayer(b);
    else if (a === 'overall') await viewOverall(b);
    else await viewRecorded();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<div class="err">Помилка: ${esc(e.message)}</div>`;
  }
}

window.addEventListener('hashchange', route);
await Promise.all([loadReference(), refreshPlayers()]);
route();
setInterval(refreshPlayers, 30_000);
setInterval(renderStatus, 5_000);
