// "Сервіси": marks of excellence, mastery badges, personal missions, tank page. EU server only.
// Thresholds come from poliroid.me (EU data, CORS-enabled API); player data and the first PM campaign from the Wargaming API;
// Sector 3 / Fossa missions and vehicle roles from docs/data (scripts/extract-pm3.py, game client).
import { summarize } from './wn8.js?v=my19jt4p';
import {
  avatar, className, classGlyph, countUp, esc, fmt0, fmt2, fmtBattles, fmtPct, icon, masteryHtml, moeHtml, nationName, num, pct, per,
  placeIndicator, sortableTable, tankHtml, tierRoman, vehKind, wn8Html,
} from './ui.js?v=my19jt4p';

let ctx; // { app, state, wg, getJson, wgTankRow }
export function setupServices(c) {
  ctx = c;
}

const POLI = 'https://poliroid.me';
const CLASSES = [
  ['lightTank', 'ЛТ'],
  ['mediumTank', 'СТ'],
  ['heavyTank', 'ТТ'],
  ['AT-SPG', 'ПТ'],
  ['SPG', 'САУ'],
];

// ------------------------------------------------------------- caching -----

const mem = {};
// keep(v): store the value only when it is worth keeping (an empty data file may be filled soon).
async function cached(key, ttlMs, loader, keep = () => true) {
  if (mem[key]) return mem[key];
  try {
    const s = JSON.parse(sessionStorage.getItem(key));
    if (s && Date.now() - s.t < ttlMs && keep(s.v)) return (mem[key] = s.v);
  } catch {}
  const p = loader();
  mem[key] = p;
  try {
    const v = await p;
    if (!keep(v)) {
      delete mem[key];
      return v;
    }
    mem[key] = v;
    try {
      sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), v }));
    } catch {}
    return v;
  } catch (e) {
    delete mem[key];
    throw e;
  }
}

/** { tank_id: [65%, 85%, 95%] } — combined damage for 1/2/3 marks, EU. */
const marksData = () =>
  cached('poli-marks-eu', 6 * 3600e3, async () => {
    const j = await ctx.getJson(`${POLI}/gunmarks/api/v2/data/eu/vehicles/65,85,95`);
    if (j.status !== 'ok') throw new Error('poliroid.me: помилка даних позначок');
    const m = {};
    for (const r of j.data.data) m[r.id] = [r.marks['65'], r.marks['85'], r.marks['95']];
    return m;
  });

/** { tank_id: [III, II, I, Ace] } — base XP in one battle, EU. */
const masteryData = () =>
  cached('poli-mastery-eu', 6 * 3600e3, async () => {
    const j = await ctx.getJson(`${POLI}/mastery/api/v2/data/eu/vehicles`);
    if (j.status !== 'ok') throw new Error('poliroid.me: помилка даних «Майстра»');
    const m = {};
    for (const r of j.data.data) m[r.id] = r.mastery;
    return m;
  });

/** Personal missions (campaign → operations → missions), trimmed. English: the API has no Ukrainian. */
const pmData = () =>
  cached('wg-pm-en', 24 * 3600e3, async () => {
    const d = await ctx.wg('/encyclopedia/personalmissions/', { language: 'en' });
    return Object.values(d || {}).map((c) => ({
      id: c.campaign_id,
      name: c.name,
      ops: Object.entries(c.operations || {}).map(([oid, o]) => ({
        id: Number(oid),
        name: o.name,
        missions: Object.values(o.missions || {})
          .map((m) => ({
            id: m.mission_id,
            name: m.name,
            min: m.min_level,
            max: m.max_level,
            cls: (m.tags || []).find((t) => CLASSES.some(([k]) => k === t)) || null,
            main: m.rewards?.primary?.conditions || '',
            hon: m.rewards?.secondary?.conditions || '',
            desc: m.description || '',
          }))
          .sort((a, b) => a.id - b.id),
      })),
    }));
  });

/** Player's tanks on EU: random stats + marks on gun + mastery. */
const playerTanks = (id) =>
  cached(`wg-pt-${id}`, 10 * 60e3, async () => {
    const [st, ach] = await Promise.all([
      ctx.wg('/tanks/stats/', {
        account_id: id,
        extra: 'random',
        fields: 'tank_id,mark_of_mastery,random.battles,random.wins,random.losses,random.damage_dealt,random.spotted,random.frags,random.dropped_capture_points,random.survived_battles,random.xp',
      }),
      ctx.wg('/tanks/achievements/', { account_id: id, fields: 'tank_id,achievements' }),
    ]);
    const map = {};
    for (const t of st?.[id] || []) map[t.tank_id] = { ...ctx.wgTankRow(t), mastery: t.mark_of_mastery || 0, marks: 0 };
    for (const a of ach?.[id] || []) {
      if (!map[a.tank_id]) map[a.tank_id] = { tank_id: a.tank_id, battles: 0, mastery: 0, marks: 0 };
      map[a.tank_id].marks = a.achievements?.marksOnGun || 0;
    }
    return map;
  });

/** A tracked friend's tanks over all recorded battles (same row shape as playerTanks). */
const recordedTanks = (id) =>
  cached(`rec-all-${id}`, 2 * 60e3, async () => {
    const r = await ctx.api('/api/aggregate', { from: 0, to: 2 ** 31, account_id: id });
    const p = (r.players || []).find((x) => String(x.account_id) === String(id));
    return Object.fromEntries((p?.tanks || []).map((t) => [t.tank_id, t]));
  });
const isTracked = (id) => ctx.state.players.some((p) => String(p.account_id) === String(id));

// ------------------------------------------------------ player picker ------

function getPicked() {
  try {
    const p = JSON.parse(localStorage.getItem('svcPlayer'));
    if (p && p.id) return p;
  } catch {}
  return null;
}
function setPicked(p) {
  if (p) localStorage.setItem('svcPlayer', JSON.stringify(p));
  else localStorage.removeItem('svcPlayer');
}

/** Autocomplete over WG account/list for an input + dropdown box. */
export function attachPlayerSearch(q, box, onPick) {
  let timer;
  let seq = 0;
  let items = [];
  let idx = -1;
  const tracked = (aid) => ctx.state.players.some((p) => p.account_id === aid);
  const close = () => {
    box.hidden = true;
    idx = -1;
  };
  const go = (it) => {
    close();
    q.blur();
    onPick(it);
  };
  const draw = () => {
    box.innerHTML = items.length
      ? items.map((it, i) => `<button data-i="${i}" class="${i === idx ? 'on' : ''}">${avatar(it.nickname, 'sm')}${esc(it.nickname)}${tracked(it.account_id) ? '<span class="tag">відстежується</span>' : ''}</button>`).join('')
      : '<div class="msg">Нічого не знайдено</div>';
    box.hidden = false;
    box.querySelectorAll('button').forEach((b) =>
      b.addEventListener('mousedown', (e) => {
        e.preventDefault();
        go(items[Number(b.dataset.i)]);
      }),
    );
  };
  q.addEventListener('input', () => {
    clearTimeout(timer);
    const v = q.value.trim();
    if (v.length < 3) return close();
    timer = setTimeout(async () => {
      const my = ++seq;
      try {
        const res = await ctx.wg('/account/list/', { search: v, type: 'startswith', limit: 8 });
        if (my !== seq) return;
        items = res || [];
        idx = -1;
        draw();
      } catch (e) {
        box.innerHTML = `<div class="msg">${esc(e.message)}</div>`;
        box.hidden = false;
      }
    }, 280);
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
        const res = await ctx.wg('/account/list/', { search: v, type: 'exact', limit: 1 });
        if (res && res[0]) go(res[0]);
        else {
          items = [];
          draw();
        }
      } catch {}
    } else if (e.key === 'Escape') {
      close();
      q.blur();
    }
  });
  q.addEventListener('blur', () => setTimeout(close, 150));
}

/** "Чиї танки показати" panel. Calls onChange(picked|null). */
function playerPicker(onChange) {
  const wrap = document.createElement('div');
  wrap.className = 'toolbar picker rise';
  wrap.style.setProperty('--i', 1);
  const draw = () => {
    const cur = getPicked();
    wrap.innerHTML = `
      <span class="lbl">${icon('user')}Гравець</span>
      <div class="chips" style="margin:0">
        <button class="chip ${!cur ? 'on' : ''}" data-id="">Без гравця</button>
        ${ctx.state.players.map((p) => `<button class="chip ${cur && cur.id === p.account_id ? 'on' : ''}" data-id="${p.account_id}" data-nick="${esc(p.nickname)}">${avatar(p.nickname, 'sm')}${esc(p.nickname)}</button>`).join('')}
        ${cur && !ctx.state.players.some((p) => p.account_id === cur.id) ? `<button class="chip on" data-id="${cur.id}" data-nick="${esc(cur.nick)}">${avatar(cur.nick, 'sm')}${esc(cur.nick)}</button>` : ''}
      </div>
      <div class="search mini"><label class="field">${icon('search')}<input type="search" placeholder="Інший гравець EU…" autocomplete="off" spellcheck="false" aria-label="Пошук гравця"></label><div class="sugg" hidden></div></div>`;
    wrap.querySelectorAll('.chip').forEach((b) =>
      b.addEventListener('click', () => {
        const id = Number(b.dataset.id);
        setPicked(id ? { id, nick: b.dataset.nick } : null);
        draw();
        onChange(getPicked());
      }),
    );
    attachPlayerSearch(wrap.querySelector('input'), wrap.querySelector('.sugg'), (it) => {
      setPicked({ id: it.account_id, nick: it.nickname });
      draw();
      onChange(getPicked());
    });
  };
  draw();
  return wrap;
}

// ----------------------------------------------------------- helpers -------

const crumb = (href, label) => `<a class="crumb rise" href="${href}">${icon('back')}${label}</a>`;
const errBox = (e) => `<div class="err">${icon('info')}<div>${esc(e.message || e)}</div></div>`;
const poliCredit = (what) => `<div class="src">${icon('info')}<span>${what}: <a href="${POLI}/" target="_blank" rel="noopener">poliroid.me</a>, сервер EU. Оновлюється щодня.</span></div>`;

/** Local tank search (vehicles.json) → #/tank/:id */
function tankSearch(placeholder = 'Знайти танк…') {
  const el = document.createElement('div');
  el.className = 'search';
  el.innerHTML = `<label class="field">${icon('search')}<input type="search" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false" aria-label="Пошук танка"></label><div class="sugg" hidden></div>`;
  const q = el.querySelector('input');
  const box = el.querySelector('.sugg');
  let items = [];
  let idx = -1;
  const norm = (s) => s.toLowerCase().replace(/[\s.\-_/()]/g, '');
  const draw = () => {
    box.innerHTML = items.length
      ? items.map((id, i) => `<button data-i="${i}" class="${i === idx ? 'on' : ''}">${tankHtml(ctx.state.veh, id, false)}<span class="tag">${esc(className(ctx.state.veh[id].c))}</span></button>`).join('')
      : '<div class="msg">Не знайдено</div>';
    box.hidden = false;
    box.querySelectorAll('button').forEach((b) =>
      b.addEventListener('mousedown', (e) => {
        e.preventDefault();
        go(items[Number(b.dataset.i)]);
      }),
    );
  };
  const go = (id) => {
    box.hidden = true;
    q.blur();
    location.hash = `#/tank/${id}`;
  };
  q.addEventListener('input', () => {
    const v = norm(q.value.trim());
    if (v.length < 2) {
      box.hidden = true;
      return;
    }
    const veh = ctx.state.veh;
    items = Object.keys(veh)
      .map((id) => [id, norm(veh[id].n), norm(veh[id].fn || '')])
      .filter(([, n, fn]) => n.includes(v) || fn.includes(v))
      .sort((a, b) => (b[1].startsWith(v) - a[1].startsWith(v)) || veh[b[0]].t - veh[a[0]].t)
      .slice(0, 8)
      .map(([id]) => id);
    idx = -1;
    draw();
  });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && items.length) {
      idx = Math.min(items.length - 1, idx + 1);
      draw();
      e.preventDefault();
    } else if (e.key === 'ArrowUp' && items.length) {
      idx = Math.max(0, idx - 1);
      draw();
      e.preventDefault();
    } else if (e.key === 'Enter' && items.length) go(items[Math.max(0, idx)]);
    else if (e.key === 'Escape') box.hidden = true;
  });
  q.addEventListener('blur', () => setTimeout(() => (box.hidden = true), 150));
  return el;
}

function segHtml(id, opts, cur) {
  return `<div class="seg sm" id="${id}">${opts.map(([k, l]) => `<button data-v="${esc(k)}" class="${String(k) === String(cur) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
}
function bindSeg(root, id, onPick) {
  const g = root.querySelector(`#${id}`);
  g.querySelectorAll('button').forEach((b) =>
    b.addEventListener('click', () => {
      g.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      placeIndicator(g);
      onPick(b.dataset.v);
    }),
  );
  requestAnimationFrame(() => placeIndicator(g));
}

// --------------------------------------------------------------- hub -------

export function viewServices() {
  const { app } = ctx;
  const cards = [
    ['#/marks', 'marks', 'Позначки на стволі', 'Скільки сумарної шкоди потрібно для 1, 2 і 3 позначок на будь-якому танку.', 'linear-gradient(135deg,#f2c25e,#b5651d)'],
    ['#/mastery', 'medal', 'Знак класності «Майстер»', 'Скільки досвіду за бій потрібно для III, II, I ступеня і «Майстра».', 'linear-gradient(135deg,#83579d,#3b2a6b)'],
    ['#/pm', 'flag', 'Танки для ЛБЗ', 'Сектор 3 (Windhund, Dravec, Black Rock), Fossa і перша кампанія: умови та ваші танки під кожне завдання.', 'linear-gradient(135deg,#4a92b7,#1f4e79)'],
    ['#/tank', 'tank', 'Довідка по танку', 'Позначки, «Майстер», очікувані значення WN8, ЛБЗ і відео KorbenDallas.', 'linear-gradient(135deg,#6d9521,#2f5a1b)'],
    ['#/mods', 'puzzle', 'Моди', 'Моди для клієнта World of Tanks: що вміють, як встановити, посилання на скачування.', 'linear-gradient(135deg,#d77900,#7a2e12)'],
  ];
  app.innerHTML = `
    <div class="page-head rise"><div><div class="eyebrow">${icon('grid')}Інструменти · сервер EU</div><h1>Сервіси</h1><div class="sub">Корисні довідники для World of Tanks, європейський сервер.</div></div><div id="ts" style="min-width:min(360px,100%)"></div></div>
    <div class="svc-grid">
      ${cards
        .map(
          ([href, ic, t, d, g], i) => `<a class="svc rise" href="${href}" style="--g:${g};--i:${i + 1}">
            <span class="svc-ico">${icon(ic)}</span>
            <b>${t}</b><span class="svc-d">${d}</span>
            <span class="svc-go">Відкрити ${icon('next')}</span>
            <span class="svc-bg">${icon(ic)}</span>
          </a>`,
        )
        .join('')}
    </div>`;
  app.querySelector('#ts').append(tankSearch('Знайти танк, напр. Об. 907'));
}

// ------------------------------------------------------------- mods --------

const fmtSize = (b) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(2).replace('.', ',')} ГБ` : b >= 1048576 ? `${fmt0(b / 1048576)} МБ` : `${fmt0(b / 1024)} КБ`);
const fmtDateIso = (iso) => new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${iso}T12:00:00`));

/** Mods list from docs/data/mods.json; the files themselves are GitHub release assets. */
export async function viewMods(view) {
  const { app, state } = ctx;
  app.innerHTML = `${crumb('#/services', 'Сервіси')}
    <div class="page-head rise"><div><div class="eyebrow">${icon('puzzle')}Моди для клієнта</div><h1>Моди</h1>
    <div class="sub">Моди для World of Tanks. Перед встановленням перевірте, що версія гри збігається.</div></div></div>
    <div id="mods"><div class="sk" style="height:260px;border-radius:18px"></div></div>`;
  let data;
  try {
    data = await ctx.getJson('data/mods.json');
  } catch (e) {
    if (view !== state.view) return;
    app.querySelector('#mods').innerHTML = `<div class="err">${icon('info')}<div>${esc(e.message)}</div></div>`;
    return;
  }
  if (view !== state.view) return;
  app.querySelector('#mods').innerHTML = data.mods
    .map(
      (m, i) => `<div class="panel mod rise" style="--i:${i + 1}">
        <div class="mod-head">
          <span class="svc-ico" style="--g:${m.color || 'linear-gradient(135deg,#d77900,#7a2e12)'}">${icon('puzzle')}</span>
          <div class="mod-title"><h2>${esc(m.name)} <span class="tag">${esc(m.version)}</span></h2>
            <div class="mod-meta"><span>${icon('tank')}Клієнт ${esc(m.game)}</span><span>${icon('calendar')}${fmtDateIso(m.updated)}</span><span>${icon('download')}${fmtSize(m.size)}</span></div></div>
          <div class="mod-dls">${m.installer ? `<a class="btn mod-dl" href="${esc(m.installer)}" download title="Сам знайде гру й покладе мод у потрібну папку">${icon('play')}Установник</a>` : ''}<a class="btn gold mod-dl" href="${esc(m.url)}" rel="noopener"${/^https?:/.test(m.url) ? '' : ' download'}>${icon('download')}Скачати</a></div>
        </div>
        <p class="mod-desc">${esc(m.desc)}</p>
        ${m.features?.length ? `<ul class="mod-list">${m.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
        ${m.install?.length ? `<h3>Як встановити</h3><ol class="mod-steps">${m.install.map((f) => `<li>${esc(f)}</li>`).join('')}</ol>` : ''}
        ${m.usage?.length ? `<h3>Як користуватися</h3><ol class="mod-steps mod-usage">${m.usage.map(([t, d]) => `<li><b>${esc(t)}.</b> ${esc(d)}</li>`).join('')}</ol>` : ''}
        ${m.usageNote ? `<p class="mod-hint">${esc(m.usageNote)}</p>` : ''}
        ${m.note ? `<div class="mod-note">${icon('info')}<span>${esc(m.note)}</span></div>` : ''}
      </div>`,
    )
    .join('');
}

// -------------------------------------------------- marks / mastery --------

const filt = { q: '', tier: 'all', cls: 'all', mine: false };
const sortMem = {};

export async function viewThresholds(kind, view) {
  const { app, state } = ctx;
  const isMarks = kind === 'marks';
  app.innerHTML = `${crumb('#/services', 'Сервіси')}
    <div class="page-head rise"><div><div class="eyebrow">${icon(isMarks ? 'marks' : 'medal')}Сервер EU</div><h1>${isMarks ? 'Позначки на стволі' : 'Знак класності «Майстер»'}</h1>
    <div class="sub">${
      isMarks
        ? 'Поріг — <b>сумарна шкода</b>: ваша шкода плюс більша з допомог (по засвіту або по гусениці), у середньому за останні бої.'
        : 'Поріг — <b>досвід за один бій</b> (базовий, без бонусів). Знаки видають за результатом одного бою.'
    }</div></div></div>`;
  app.append(playerPicker(() => load()));
  const bar = document.createElement('div');
  bar.className = 'toolbar filters rise';
  bar.style.setProperty('--i', 2);
  const tiers = isMarks ? [5, 6, 7, 8, 9, 10, 11] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  bar.innerHTML = `
    <label class="field grow">${icon('search')}<input type="search" id="fq" placeholder="Назва танка…" value="${esc(filt.q)}" autocomplete="off" spellcheck="false" aria-label="Фільтр за назвою"></label>
    <label class="field"><span>Рівень</span><select id="ft">${[['all', 'усі'], ...tiers.map((t) => [t, tierRoman(t)])].map(([v, l]) => `<option value="${v}" ${String(filt.tier) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    ${segHtml('fc', [['all', 'Усі'], ...CLASSES], filt.cls)}
    <label class="switch" id="fm-wrap"><input type="checkbox" id="fm" ${filt.mine ? 'checked' : ''}><i></i><span>Лише мої танки</span></label>`;
  app.append(bar);
  const out = document.createElement('div');
  out.style.marginTop = '16px';
  app.append(out);

  let data;
  let mine = null;
  const draw = () => {
    const veh = state.veh;
    const v = filt.q.trim().toLowerCase();
    const picked = getPicked();
    bar.querySelector('#fm-wrap').hidden = !picked;
    let ids = Object.keys(data).filter((id) => veh[id]);
    if (filt.tier !== 'all') ids = ids.filter((id) => veh[id].t === Number(filt.tier));
    if (filt.cls !== 'all') ids = ids.filter((id) => veh[id].c === filt.cls);
    if (v) ids = ids.filter((id) => veh[id].n.toLowerCase().includes(v) || (veh[id].fn || '').toLowerCase().includes(v));
    if (picked && mine && filt.mine) ids = ids.filter((id) => mine[id]?.battles > 0);
    const rows = ids.map((id) => ({ id, v: veh[id], th: data[id], me: mine?.[id] || null }));
    const thCols = isMarks
      ? [
          ['m1', '1 позначка', '65% гравців', 0],
          ['m2', '2 позначки', '85% гравців', 1],
          ['m3', '3 позначки', '95% гравців', 2],
        ]
      : [
          ['x3', 'III', 'III ступінь', 0],
          ['x2', 'II', 'II ступінь', 1],
          ['x1', 'I', 'I ступінь', 2],
          ['xm', 'Майстер', '«Майстер»', 3],
        ];
    const cols = [
      { key: 'name', label: 'Танк', cls: 'sticky', sort: (r) => r.v.n.toLowerCase(), html: (r) => tankHtml(veh, r.id) },
      { key: 'tier', label: 'Рів.', cls: 'num', hideSm: true, sort: (r) => r.v.t, html: (r) => r.v.t },
      ...thCols.map(([key, label, title, i]) => ({ key, label, title, cls: 'num', sort: (r) => r.th[i], html: (r) => `<b class="thv">${fmt0(r.th[i])}</b>` })),
    ];
    if (picked && mine) {
      cols.push(
        { key: 'mb', label: 'Боїв', cls: 'num', sort: (r) => r.me?.battles || null, html: (r) => (r.me?.battles ? fmt0(r.me.battles) : '<span class="faint">—</span>') },
        isMarks
          ? { key: 'mm', label: 'Мої', title: 'Мої позначки на стволі', sort: (r) => r.me?.marks ?? null, html: (r) => (r.me ? moeHtml(r.me.marks) : '<span class="faint">—</span>') }
          : { key: 'mm', label: 'Мій знак', sort: (r) => r.me?.mastery ?? null, html: (r) => masteryHtml(r.me?.mastery) },
      );
      if (isMarks)
        cols.push({ key: 'md', label: 'Мій урон', title: 'Мій середній урон (без допомоги) за весь час', cls: 'num hide-sm', sort: (r) => per(r.me?.damage, r.me?.battles), html: (r) => fmt0(per(r.me?.damage, r.me?.battles)) });
    }
    const sk = sortMem[kind] || { key: isMarks ? 'm3' : 'xm', dir: false };
    out.innerHTML = `<div class="section-head"><h2>${isMarks ? 'Пороги позначок' : 'Пороги знаків'} <span class="count">${fmt0(rows.length)}</span></h2>${poliCredit(isMarks ? 'Пороги позначок' : 'Пороги знаків класності')}</div><div id="tt"></div>`;
    sortableTable(out.querySelector('#tt'), cols, rows, { sortKey: sk.key, asc: sk.dir, empty: 'Нічого не знайдено', onSort: (key, dir) => (sortMem[kind] = { key, dir }) });
  };

  async function load() {
    out.innerHTML = `<div class="sk" style="height:420px;border-radius:18px"></div>`;
    try {
      const picked = getPicked();
      [data, mine] = await Promise.all([isMarks ? marksData() : masteryData(), picked ? playerTanks(picked.id) : null]);
    } catch (e) {
      if (view !== state.view) return;
      out.innerHTML = errBox(e);
      return;
    }
    if (view !== state.view) return;
    draw();
  }
  let t;
  bar.querySelector('#fq').addEventListener('input', (e) => {
    filt.q = e.target.value;
    clearTimeout(t);
    t = setTimeout(() => data && draw(), 150);
  });
  bar.querySelector('#ft').addEventListener('change', (e) => {
    filt.tier = e.target.value;
    data && draw();
  });
  bindSeg(bar, 'fc', (v) => {
    filt.cls = v;
    data && draw();
  });
  bar.querySelector('#fm').addEventListener('change', (e) => {
    filt.mine = e.target.checked;
    data && draw();
  });
  await load();
}

// --------------------------------------------------- personal missions -----

/** Sector 3 (Windhund, Dravec, Black Rock) + Fossa: conditions in Ukrainian, taken from the game client. */
const pm3Data = () => cached('pm3-v2', 24 * 3600e3, () => ctx.getJson('data/pm3.json'));
/** { tank_id: 'HT_break' | 'MT_sniper' | 'SPG' | … } — vehicle roles from the game client. */
const rolesData = () => cached('roles-v1', 24 * 3600e3, () => ctx.getJson('data/roles.json'));
/** { videos: { tank_id: [{ v, t, d, ch }] } } — KorbenDallas videos per tank (scripts/update-korben.mjs). */
const korbenData = () => cached('korben-v1', 3 * 3600e3, () => ctx.getJson('data/korben.json'), (v) => Object.keys(v?.videos || {}).length > 0);
/** { builds: { tank_id: { v, t, s, a?, n? } } } — equipment KorbenDallas recommends, read from his reviews. */
const korbenBuilds = () => cached('korben-builds-v1', 24 * 3600e3, () => ctx.getJson('data/korben-builds.json'));

const EQ_NAMES = {
  ram: 'Досилач',
  hard: 'Покращене загартування',
  turbo: 'Турбонагнітач',
  stab: 'Стабілізатор',
  vent: 'Покращена вентиляція',
  optics: 'Просвітлена оптика',
  gld: 'Посилені приводи наведення',
  fcs: 'Система керування вогнем',
  vision: 'Командирський оглядовий прилад',
  lownoise: 'Малошумна вихлопна система',
  ump: 'Покращений механізм повороту',
  grousers: 'Додаткові ґрунтозачепи',
  binoc: 'Стереотруба',
  camo: 'Маскувальна сітка',
};
// Icons come from the WG encyclopedia (its static path changes with game versions).
const EQ_TAGS = {
  ram: 'tankRammer_tier1',
  hard: 'extraHealthReserve_tier1',
  turbo: 'turbocharger_tier1',
  stab: 'aimingStabilizer_tier1',
  vent: 'improvedVentilation_tier1',
  optics: 'coatedOptics_tier1',
  gld: 'enhancedAimDrives_tier1',
  fcs: 'modernizedAimDrivesAimingStabilizer1',
  vision: 'commandersView',
  lownoise: 'additionalInvisibilityDevice_tier1',
  ump: 'improvedRotationMechanism_tier1',
  grousers: 'grousers_tier1',
  binoc: 'stereoscope_tier1',
  camo: 'camouflageNet_tier2',
};
const eqIcons = () =>
  cached('eq-icons-v1', 7 * 24 * 3600e3, async () => {
    const d = await ctx.wg('/encyclopedia/provisions/', { type: 'optionalDevice', fields: 'tag,image' });
    const byTag = Object.fromEntries(Object.values(d || {}).filter(Boolean).map((x) => [x.tag, String(x.image || '').replace(/^http:/, 'https:')]));
    return Object.fromEntries(Object.entries(EQ_TAGS).map(([k, tag]) => [k, byTag[tag] || '']));
  });

const eqImg = (k, icons, cls = '') =>
  icons?.[k] ? `<img class="eq-ic ${cls}" src="${esc(icons[k])}" alt="" loading="lazy">` : `<span class="eq-ic ${cls} eq-ic-none"></span>`;
const eqMini = (k, icons) => `<span class="eq-mini" title="${esc(EQ_NAMES[k])}">${eqImg(k, icons, 'sm')}${esc(EQ_NAMES[k])}</span>`;
const eqSlot = (x, icons) => {
  const [main, ...or] = Array.isArray(x) ? x : [x];
  return `<div class="eq-slot"><div class="eq-main">${eqImg(main, icons)}<b>${esc(EQ_NAMES[main])}</b></div>${
    or.length ? `<div class="eq-or"><span class="faint">або</span>${or.map((k) => eqMini(k, icons)).join('')}</div>` : ''
  }</div>`;
};

function buildHtml(b, icons) {
  return `<div class="eq-wrap"><div class="kv-label" style="margin-top:0">Обладнання, яке радить KorbenDallas:</div>
    <div class="eq-slots">${b.s.map((x) => eqSlot(x, icons)).join('')}</div>
    ${b.a ? `<div class="eq-alt"><span class="faint">Інша збірка:</span>${b.a.map((k) => eqMini(k, icons)).join('')}</div>` : ''}
    ${b.n ? `<p class="eq-note">${esc(b.n)}</p>` : ''}</div>`;
}

const CHAPTER_NAMES = [
  ['eq', 'Обладнання'],
  ['fm', 'Польова модернізація'],
  ['cr', 'Перки екіпажу'],
  ['ar', 'Броня'],
  ['pc', 'Плюси й мінуси'],
];
const ytUrl = (id, t) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}${t ? `&t=${t}s` : ''}`;
const fmtYtDate = (d) => (d ? d.split('-').reverse().join('.') : '');

function korbenHtml(list, build, name, icons) {
  if (!list?.length && build) list = [{ v: build.v, t: build.t }];
  if (!list?.length) return `<p class="muted small" style="margin:0">Окремого огляду ${esc(name)} у KorbenDallas поки немає.</p>`;
  const [top, ...rest] = list;
  const chips = CHAPTER_NAMES.filter(([k]) => top.ch?.[k] != null)
    .map(([k, l]) => `<a class="chip" href="${ytUrl(top.v, top.ch[k])}" target="_blank" rel="noopener">${icon('play')}${l}</a>`)
    .join('');
  return `${build ? buildHtml(build, icons) : ''}<a class="kv-video" href="${ytUrl(top.v)}" target="_blank" rel="noopener">
      <img src="https://i.ytimg.com/vi/${encodeURIComponent(top.v)}/mqdefault.jpg" alt="" loading="lazy">
      <span><b>${esc(top.t)}</b><span class="faint small">${fmtYtDate(top.d)}</span></span></a>
    ${chips ? `<div class="kv-label">Збірка у відео — одразу до потрібного моменту:</div><div class="chips" style="margin:6px 0 0">${chips}</div>` : ''}
    ${rest.length ? `<div class="kv-older">${rest.map((x) => `<a href="${ytUrl(x.v)}" target="_blank" rel="noopener">${icon('play')}<span>${esc(x.t)}</span><span class="faint">${fmtYtDate(x.d)}</span></a>`).join('')}</div>` : ''}`;
}

const CATS = [
  ['assault', 'Авангард', 'ТТ, СТ і ПТ-САУ з роллю «Прорив», «Штурмовий» або «Універсальний»'],
  ['sniper', 'Засідка', 'ТТ, СТ і ПТ-САУ з роллю «Снайпер» або «Підтримка»'],
  ['support', 'Підтримка', 'усі ЛТ і САУ'],
];
const catName = (k) => CATS.find((c) => c[0] === k)?.[1] || k;
const ROLE_NAMES = { break: 'Прорив', assault: 'Штурмовий', universal: 'Універсальний', sniper: 'Снайпер', support: 'Підтримка', scout: 'Розвідник' };
export const roleName = (r) => (r ? ROLE_NAMES[r.split('_')[1]] || '' : '');

/** Which Sector 3 / Fossa series a vehicle counts for, or null. */
function pmCat(id, roles) {
  const v = ctx.state.veh[id];
  if (!v) return null;
  if (v.c === 'lightTank' || v.c === 'SPG') return 'support';
  const r = roles?.[id]?.split('_')[1];
  if (['break', 'assault', 'universal'].includes(r)) return 'assault';
  if (['sniper', 'support'].includes(r)) return 'sniper';
  return null;
}

function condHtml(c) {
  if (typeof c === 'string') return esc(c);
  if (c.items.length === 1) return condHtml(c.items[0]);
  if (c.op === 'or') return `<div class="pm-or">${c.items.map((x) => `<div>${condHtml(x)}</div>`).join('<span class="pm-orsep">або</span>')}</div>`;
  return `<ul class="pm-and">${c.items.map((x) => `<li>${condHtml(x)}</li>`).join('')}</ul>`;
}

const CAMPS = [
  ['s3', 'Сектор 3'],
  ['fossa', 'Fossa'],
  ['pm1', 'Довгоочікуване підкріплення'],
];
const pmSel = {
  camp: localStorage.getItem('pmCamp') || 's3',
  op: Number(localStorage.getItem('pmOp3') || 8),
  cat: localStorage.getItem('pmCat') || 'assault',
  op1: Number(localStorage.getItem('pmOp') || 0),
  cls: localStorage.getItem('pmCls') || 'lightTank',
};
const remember = (k, v) => localStorage.setItem(k, v);

export async function viewPm(view) {
  const { app, state } = ctx;
  app.innerHTML = `${crumb('#/services', 'Сервіси')}
    <div class="page-head rise"><div><div class="eyebrow">${icon('flag')}Особисті бойові завдання</div><h1>Танки для ЛБЗ</h1>
    <div class="sub">Умови кожного завдання і ваші танки, на яких його можна виконати.</div></div></div>`;
  app.append(playerPicker(() => load()));
  const out = document.createElement('div');
  out.style.marginTop = '16px';
  app.append(out);

  let pm3;
  let roles;
  let pm1 = null;
  let mine = null;
  const veh = state.veh;
  const played = () => (mine ? Object.values(mine).filter((t) => t.battles > 0 && veh[t.tank_id]) : []);
  const rank = (list) =>
    list
      .map((t) => ({ t, wn8: summarize([t], state.ev).wn8 }))
      .sort((a, b) => (b.wn8 ?? -1) - (a.wn8 ?? -1) || b.t.battles - a.t.battles);
  const tanksHtml = (el, emptyText) =>
    `<div class="pm-t">${
      el.length
        ? el
            .slice(0, 6)
            .map((x) => `<a class="chip" href="#/tank/${x.t.tank_id}">${tankHtml(veh, x.t.tank_id, false)}${x.wn8 != null ? wn8Html(x.wn8) : ''}</a>`)
            .join('') + (el.length > 6 ? `<span class="faint small">ще ${el.length - 6}</span>` : '')
        : `<span class="faint small">${emptyText}</span>`
    }</div>`;

  const srcNote = (picked) =>
    !picked
      ? ' Оберіть гравця вгорі, щоб побачити, на яких його танках виконувати завдання.'
      : isTracked(picked.id)
        ? ` Танки й WN8 ${esc(picked.nick || '')} — з усіх записаних боїв.`
        : ` Танки й WN8 ${esc(picked.nick || '')} — із загальної статистики на сервері EU.`;

  const drawNew = (body) => {
    const ops = pm3.ops.filter((o) => (pmSel.camp === 'fossa' ? o.campaign === 'Fossa' : o.campaign !== 'Fossa'));
    const op = ops.find((o) => o.id === pmSel.op) || ops[0];
    if (pmSel.camp === 's3') pmSel.op = op.id;
    const missions = op.missions.filter((m) => m.cat === pmSel.cat);
    const picked = getPicked();
    const mineCat = rank(played().filter((t) => pmCat(t.tank_id, roles) === pmSel.cat));
    const cat = CATS.find((c) => c[0] === pmSel.cat);
    body.innerHTML = `
      <div class="toolbar rise" style="--i:3">
        ${pmSel.camp === 's3' ? segHtml('pop', ops.map((o) => [o.id, esc(o.name)]), op.id) : ''}
        ${segHtml('pcat', CATS.map(([k, l]) => [k, l]), pmSel.cat)}
      </div>
      <div class="src" style="margin:10px 2px 14px">${icon('info')}<span>${esc(op.descr)} Техніка ${tierRoman(op.min)}–${tierRoman(op.max)} рівнів. «${cat[1]}» — ${cat[2]}.${srcNote(picked)}</span></div>
      <div class="pm-list">${missions
        .map((m, i) => {
          const el = mineCat.filter((x) => veh[x.t.tank_id].t >= m.min && veh[x.t.tank_id].t <= m.max);
          return `<div class="pm rise" style="--i:${Math.min(i, 10)}">
            <div class="pm-h"><span class="pm-n">${m.n}</span><b>${esc(m.name)}</b>${m.final ? '<span class="tag warn">фінальне</span>' : ''}<span class="tag">${tierRoman(m.min)}–${tierRoman(m.max)} рів.</span>${m.pts ? `<span class="tag gold">+${m.pts} очок</span>` : ''}</div>
            <div class="pm-c"><div>${condHtml(m.cond)}${m.note ? `<div class="pm-note">${icon('info')}${esc(m.note)}</div>` : ''}</div></div>
            ${picked ? tanksHtml(el, 'Немає зіграних танків, що підходять під цю серію') : ''}
          </div>`;
        })
        .join('')}</div>`;
    if (pmSel.camp === 's3')
      bindSeg(body, 'pop', (v) => {
        pmSel.op = Number(v);
        remember('pmOp3', v);
        draw();
      });
    bindSeg(body, 'pcat', (v) => {
      pmSel.cat = v;
      remember('pmCat', v);
      draw();
    });
  };

  const drawOld = (body) => {
    const camp = pm1?.[0];
    if (!camp) {
      body.innerHTML = `<div class="empty-state"><p class="muted">Не вдалося завантажити цю кампанію. Спробуйте пізніше.</p></div>`;
      return;
    }
    const op = camp.ops.find((o) => o.id === pmSel.op1) || camp.ops[0];
    pmSel.op1 = op.id;
    const missions = op.missions.filter((m) => m.cls === pmSel.cls);
    const picked = getPicked();
    body.innerHTML = `
      <div class="toolbar rise" style="--i:3">
        ${segHtml('pop', camp.ops.map((o) => [o.id, esc(o.name)]), op.id)}
        ${segHtml('pcl', CLASSES, pmSel.cls)}
      </div>
      <div class="src" style="margin:10px 2px 14px">${icon('info')}<span>Перша кампанія ЛБЗ. Умови цієї кампанії доступні лише англійською.${srcNote(picked)}</span></div>
      <div class="pm-list">${missions
        .map((m, i) => {
          const el = rank(played().filter((t) => veh[t.tank_id].c === m.cls && veh[t.tank_id].t >= m.min && veh[t.tank_id].t <= m.max));
          return `<div class="pm rise" style="--i:${Math.min(i, 10)}">
            <div class="pm-h"><span class="pm-n">${i + 1}</span><b>${esc(m.name.replace(/^[A-Z]+-\d+:\s*/, ''))}</b><span class="tag">${tierRoman(m.min)}–${tierRoman(m.max)} рів.</span></div>
            <div class="pm-c"><div><span class="pm-k">Основна умова</span>${esc(m.main).replace(/\n/g, '<br>')}</div>${m.hon ? `<div><span class="pm-k">З відзнакою</span>${esc(m.hon).replace(/\n/g, '<br>')}</div>` : ''}</div>
            ${picked ? tanksHtml(el, 'Немає зіграних танків цього класу потрібного рівня') : ''}
          </div>`;
        })
        .join('')}</div>`;
    bindSeg(body, 'pop', (v) => {
      pmSel.op1 = Number(v);
      remember('pmOp', v);
      draw();
    });
    bindSeg(body, 'pcl', (v) => {
      pmSel.cls = v;
      remember('pmCls', v);
      draw();
    });
  };

  const draw = () => {
    out.innerHTML = `<div class="toolbar rise" style="--i:2">${segHtml('pcamp', CAMPS, pmSel.camp)}</div><div id="pmb"></div>`;
    bindSeg(out, 'pcamp', async (v) => {
      pmSel.camp = v;
      remember('pmCamp', v);
      if (v === 'pm1' && !pm1) {
        out.querySelector('#pmb').innerHTML = `${'<div class="sk" style="height:130px;border-radius:16px;margin-top:12px"></div>'.repeat(3)}`;
        pm1 = await pmData().catch(() => []);
        if (view !== state.view) return;
      }
      draw();
    });
    const body = out.querySelector('#pmb');
    if (pmSel.camp === 'pm1') drawOld(body);
    else drawNew(body);
    countUp(out);
  };
  async function load() {
    out.innerHTML = `<div class="sk" style="height:56px;border-radius:16px"></div>${'<div class="sk" style="height:130px;border-radius:16px;margin-top:12px"></div>'.repeat(4)}`;
    try {
      const picked = getPicked();
      [pm3, roles, mine, pm1] = await Promise.all([
        pm3Data(),
        rolesData(),
        picked ? (isTracked(picked.id) ? recordedTanks(picked.id) : playerTanks(picked.id)) : null,
        pmSel.camp === 'pm1' ? pmData().catch(() => []) : pm1,
      ]);
    } catch (e) {
      if (view !== state.view) return;
      out.innerHTML = errBox(e);
      return;
    }
    if (view !== state.view) return;
    draw();
  }
  await load();
}

// --------------------------------------------------------- tank page -------

/** Whole-tank pictures (160×100) for a list of ids (one WG call, cached for a week).
 * small_icon is a 124×31 strip cut from the picture, so the tank looks cropped. */
const tankIcons = (ids) =>
  cached(`ticons2-${ids.join(',')}`, 7 * 86400e3, async () => {
    const d = await ctx.wg('/encyclopedia/vehicles/', { tank_id: ids.join(','), fields: 'images.big_icon' });
    return Object.fromEntries(ids.map((id) => [id, d?.[id]?.images?.big_icon?.replace(/^http:/, 'https:') || null]));
  });

const kindTags = (k) =>
  k ? `<span class="tag ${k.cls === 'coll' ? 'coll' : 'warn'}">${k.label}</span>${k.extra ? `<span class="tag">${k.extra}</span>` : ''}` : '';

const battlesWord = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'бій' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'бої' : 'боїв');

const popCard = (id, sub, img) => {
  const v = ctx.state.veh[id];
  if (!v) return '';
  return `<a class="pop-card" href="#/tank/${id}">
    <span class="pop-img">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : icon('tank')}</span>
    <span class="pop-name"><span class="tier-b">${tierRoman(v.t)}</span><span class="cls">${classGlyph(v.c)}</span><b class="${vehKind(v)?.cls || ''}">${esc(v.n)}</b></span>
    <span class="pop-sub">${sub}</span>
  </a>`;
};

/** Under the tank search: what the friends play most, and KorbenDallas' latest reviews. */
async function popularTanks(view) {
  const { state } = ctx;
  const [agg, kd, pop] = await Promise.all([
    cached('rec-all', 5 * 60e3, () => ctx.api('/api/aggregate', { from: 0, to: 2 ** 31 })).catch(() => null),
    korbenData().catch(() => null),
    cached('popular-v1', 3 * 3600e3, () => ctx.getJson('data/popular.json'), (v) => v?.top?.length > 0).catch(() => null),
  ]);
  const played = {};
  for (const p of agg?.players || [])
    for (const t of p.tanks) {
      const e = (played[t.tank_id] ??= { b: 0, who: {} });
      e.b += t.battles;
      e.who[p.nickname] = (e.who[p.nickname] || 0) + t.battles;
    }
  const friends = Object.entries(played)
    .filter(([id]) => state.veh[id])
    .sort((a, b) => b[1].b - a[1].b)
    .slice(0, 8);
  const fresh = Object.entries(kd?.videos || {})
    .filter(([id, l]) => state.veh[id] && l[0]?.d)
    .sort((a, b) => b[1][0].d.localeCompare(a[1][0].d))
    .slice(0, 8);
  const eu = (pop?.top || []).filter(([id]) => state.veh[id]).slice(0, 8);
  if (!friends.length && !eu.length && !fresh.length) return;
  const ids = [...new Set([...friends.map(([id]) => id), ...eu.map(([id]) => String(id)), ...fresh.map(([id]) => id)])];
  const img = await tankIcons(ids).catch(() => ({}));
  if (view !== state.view) return;
  const box = ctx.app.querySelector('#pop');
  if (!box) return;
  const sec = (title, ic, cards, note = '') =>
    cards.length
      ? `<div class="section rise"><div class="section-head"><h2>${icon(ic)}${title}</h2>${note ? `<span class="small muted">${note}</span>` : ''}</div><div class="pop-grid">${cards.join('')}</div></div>`
      : '';
  const days = pop?.hours >= 36 ? `${Math.round(pop.hours / 24)} дн.` : `${pop?.hours} год`;
  box.innerHTML =
    sec(
      'Популярні в друзів',
      'flame',
      friends.map(([id, e]) => {
        const top = Object.entries(e.who).sort((a, b) => b[1] - a[1])[0];
        return popCard(id, `${fmt0(e.b)} ${battlesWord(e.b)} · найбільше ${esc(top[0])}`, img[id]);
      }),
    ) +
    sec(
      'Популярні на EU',
      'chart',
      eu.map(([id, b, share]) => popCard(id, `${fmtPct(share * 100)} усіх боїв`, img[id])),
      eu.length ? `частка боїв за ${days} у ${fmt0(pop.players)} активних гравців` : '',
    ) +
    sec(
      'Свіжі огляди KorbenDallas',
      'play',
      fresh.map(([id, l]) => popCard(id, `огляд ${fmtYtDate(l[0].d)}`, img[id])),
    );
}

export async function viewTank(id, view) {
  const { app, state } = ctx;
  if (!id) {
    app.innerHTML = `${crumb('#/services', 'Сервіси')}<div class="panel search-hero rise"><div class="eyebrow">${icon('tank')}Довідка по танку · EU</div><h1>Оберіть танк</h1><div class="sub muted" style="margin:6px 0 18px">Позначки, «Майстер», очікувані значення WN8, ЛБЗ і відео KorbenDallas.</div><div id="ts"></div></div>`;
    app.querySelector('#ts').append(tankSearch('Назва танка…'));
    if (matchMedia('(hover: hover)').matches) app.querySelector('#ts input').focus();
    app.insertAdjacentHTML('beforeend', '<div id="pop"></div>');
    popularTanks(view).catch(() => {});
    return;
  }
  const v = state.veh[id];
  if (!v) {
    app.innerHTML = `${crumb('#/services', 'Сервіси')}${errBox(`Танка #${id} немає в довіднику.`)}`;
    return;
  }
  const korben = `https://www.youtube.com/results?search_query=${encodeURIComponent(`KorbenDallas ${v.n}`)}`;
  app.innerHTML = `${crumb('#/tank', 'Інший танк')}
    <div class="panel hero tank-hero rise" style="--c:${v.k ? '#8fb3d9' : v.p ? '#f2c25e' : '#4a92b7'}">
      <div>
        <div class="hero-id"><span class="tier-xl">${tierRoman(v.t)}</span><div style="min-width:0"><h1 class="${vehKind(v)?.cls || ''}">${esc(v.fn || v.n)}</h1>
          <div class="hero-meta"><span><span class="cls">${classGlyph(v.c)}</span>${esc(className(v.c))}</span><span>${esc(nationName(v.na))}</span><span>${v.t} рівень</span><span id="trole" hidden></span>${kindTags(vehKind(v))}</div></div></div>
        <div class="hero-actions"><div id="ts" style="min-width:min(320px,100%)"></div></div>
      </div>
      <div class="tank-img" id="timg"></div>
    </div>
    <div id="me"></div>
    <div class="tank-grid">
      <div class="panel rise" style="--i:2"><div class="section-head"><h2>${icon('marks')}Позначки на стволі</h2></div><div id="tm"><div class="sk" style="height:120px"></div></div></div>
      <div class="panel rise" style="--i:3"><div class="section-head"><h2>${icon('medal')}Знак «Майстер»</h2></div><div id="tx"><div class="sk" style="height:120px"></div></div></div>
      <div class="panel rise" style="--i:4"><div class="section-head"><h2>${icon('target')}Очікувані значення WN8</h2></div><div id="tev"></div></div>
      <div class="panel rise korben" style="--i:5">
        <div class="section-head"><h2>${icon('play')}KorbenDallas про цей танк</h2></div>
        <div id="tk"><div class="sk" style="height:120px"></div></div>
        <a class="btn ghost sm" href="${korben}" target="_blank" rel="noopener" style="margin-top:12px">${icon('search')}Усі відео про ${esc(v.n)} на YouTube</a>
      </div>
    </div>
    <div class="section rise" style="--i:6"><div class="section-head"><h2>${icon('flag')}ЛБЗ, для яких підходить</h2></div><div id="tpm"><div class="sk" style="height:120px;border-radius:18px"></div></div></div>
    <div class="src" style="margin-top:18px">${icon('info')}<span>Пороги позначок і знаків — за даними <a href="${POLI}/" target="_blank" rel="noopener">poliroid.me</a>, сервер EU.</span></div>`;
  app.querySelector('#ts').append(tankSearch('Інший танк…'));

  // Expected values
  const ev = state.ev[id];
  app.querySelector('#tev').innerHTML = ev
    ? `<div class="kv">${[
        ['Урон', fmt0(ev[0])],
        ['Засвіти', fmt2(ev[1])],
        ['Фраги', fmt2(ev[2])],
        ['Захист бази', fmt2(ev[3])],
        ['Вінрейт', fmtPct(ev[4])],
      ]
        .map(([k, x]) => `<div><span>${k}</span><b>${x}</b></div>`)
        .join('')}</div><p class="faint small" style="margin:10px 0 0">Показники середнього гравця на цьому танку. Якщо всі ваші показники дорівнюють очікуваним, WN8 ≈ 1565.</p>`
    : '<p class="muted">Для цього танка WN8 не рахується.</p>';

  // Image from the official API (https).
  ctx
    .wg('/encyclopedia/vehicles/', { tank_id: id, fields: 'images.big_icon' })
    .then((d) => {
      const src = d?.[id]?.images?.big_icon;
      if (src && view === state.view) app.querySelector('#timg').innerHTML = `<img src="${esc(src.replace(/^http:/, 'https:'))}" alt="${esc(v.n)}" loading="lazy">`;
    })
    .catch(() => {});

  const tierBlock = (vals, labels) =>
    `<div class="steps">${vals
      .map((x, i) => `<div class="step s${i}"><span>${labels[i]}</span><b>${num(x)}</b></div>`)
      .join('')}</div>`;

  const picked = getPicked();
  // Everyone whose stats we show on this tank: the tracked friends plus the player picked in "Сервіси".
  const people = state.players.map((p) => ({ id: p.account_id, nick: p.nickname }));
  if (picked && !people.some((p) => String(p.id) === String(picked.id))) people.push(picked);
  Promise.all([korbenData().catch(() => null), korbenBuilds().catch(() => null), eqIcons().catch(() => null)]).then(([k, b, ic]) => {
    if (view === state.view) app.querySelector('#tk').innerHTML = korbenHtml(k?.videos?.[id], b?.builds?.[id], v.n, ic);
  });
  const [mk, ms, pm, pm3, roles, mine] = await Promise.all([
    marksData().catch((e) => e),
    masteryData().catch((e) => e),
    pmData().catch(() => []),
    pm3Data().catch(() => null),
    rolesData().catch(() => ({})),
    Promise.all(people.map((p) => playerTanks(p.id).catch(() => null))),
  ]);
  if (view !== state.view) return;

  const tm = app.querySelector('#tm');
  if (mk instanceof Error) tm.innerHTML = errBox(mk);
  else if (!mk[id]) tm.innerHTML = '<p class="muted">Позначки видають лише на техніці V–XI рівнів; для цього танка даних немає.</p>';
  else tm.innerHTML = tierBlock(mk[id], ['1 позначка', '2 позначки', '3 позначки']) + '<p class="faint small" style="margin:10px 0 0">Сумарна шкода: ваша + більша з допомог.</p>';

  const tx = app.querySelector('#tx');
  if (ms instanceof Error) tx.innerHTML = errBox(ms);
  else if (!ms[id]) tx.innerHTML = '<p class="muted">Немає даних для цього танка.</p>';
  else tx.innerHTML = tierBlock(ms[id], ['III', 'II', 'I', 'Майстер']) + '<p class="faint small" style="margin:10px 0 0">Досвід за один бій.</p>';

  {
    const box = app.querySelector('#me');
    const rows = people
      .map((p, i) => ({ ...p, t: mine[i]?.[id] }))
      .filter((r) => r.t && r.t.battles > 0)
      .map((r) => ({ ...r, s: summarize([r.t], state.ev) }));
    if (rows.length) {
      box.innerHTML = `<div class="section rise" style="--i:1;margin-bottom:18px"><div class="section-head"><h2>${icon('users')}Хто грав на цьому танку</h2><span class="small muted">випадкові бої, уся статистика</span></div><div id="mett"></div></div>`;
      sortableTable(
        box.querySelector('#mett'),
        [
          { key: 'nick', label: 'Гравець', sort: (r) => r.nick, html: (r) => (state.players.some((p) => String(p.account_id) === String(r.id)) ? `<a class="cell-player" href="#/player/${r.id}">${avatar(r.nick, 'sm')}${esc(r.nick)}</a>` : `<span class="cell-player">${avatar(r.nick, 'sm')}${esc(r.nick)}</span>`) },
          { key: 'wn8', label: 'WN8', cls: 'num', sort: (r) => r.s.wn8, html: (r) => wn8Html(r.s.wn8) },
          { key: 'b', label: 'Боїв', cls: 'num', sort: (r) => r.t.battles, html: (r) => num(r.t.battles) },
          { key: 'wr', label: 'Вінрейт', cls: 'num', sort: (r) => pct(r.t.wins, r.t.battles), html: (r) => fmtPct(pct(r.t.wins, r.t.battles)) },
          { key: 'dmg', label: 'Сер. урон', cls: 'num', sort: (r) => per(r.t.damage, r.t.battles), html: (r) => num(per(r.t.damage, r.t.battles)) },
          { key: 'mk', label: 'Позначки', sort: (r) => r.t.marks || 0, html: (r) => moeHtml(r.t.marks), hideSm: true },
          { key: 'ms', label: 'Знак', sort: (r) => r.t.mastery || 0, html: (r) => masteryHtml(r.t.mastery), hideSm: true },
        ],
        rows,
        { sortKey: 'b' },
      );
    } else if (people.length) {
      box.innerHTML = `<div class="src" style="margin-bottom:16px">${icon('info')}<span>Ніхто з ${people.length > 1 ? 'друзів' : esc(people[0].nick)} ще не грав на цьому танку у випадкових боях.</span></div>`;
    }
  }

  const role = roleName(roles[id]);
  if (role) {
    const tr = app.querySelector('#trole');
    tr.textContent = `роль: ${role}`;
    tr.hidden = false;
  }

  const tpm = app.querySelector('#tpm');
  const groups = [];
  const cat = pmCat(id, roles);
  if (pm3 && cat)
    for (const o of pm3.ops) {
      const list = o.missions.filter((m) => m.cat === cat && v.t >= m.min && v.t <= m.max);
      if (list.length)
        groups.push(
          `<details class="panel pm-op"><summary><b>${esc(o.campaign === 'Fossa' ? 'Fossa' : `Сектор 3 · ${o.name}`)}</b><span class="tag">${catName(cat)} · ${list.length}</span>${icon('next', 'chev')}</summary>
            <ol>${list.map((m) => `<li><b>${esc(m.name)}</b><div class="muted small">${condHtml(m.cond)}${m.note ? `<div class="pm-note">${esc(m.note)}</div>` : ''}</div></li>`).join('')}</ol></details>`,
        );
    }
  for (const c of pm || [])
    for (const o of c.ops) {
      const list = o.missions.filter((m) => m.cls === v.c && v.t >= m.min && v.t <= m.max);
      if (list.length)
        groups.push(
          `<details class="panel pm-op"><summary><b>${esc(o.name)}</b><span class="tag">${list.length} з 15 · англ.</span>${icon('next', 'chev')}</summary>
            <ol>${list.map((m) => `<li><b>${esc(m.name)}</b><div class="muted small">${esc(m.main).replace(/\n/g, '<br>')}</div></li>`).join('')}</ol></details>`,
        );
    }
  tpm.innerHTML = groups.length
    ? `<div class="pm-ops">${groups.join('')}</div>`
    : '<p class="muted">Цей танк не підходить для особистих бойових завдань.</p>';
  countUp(app);
}
