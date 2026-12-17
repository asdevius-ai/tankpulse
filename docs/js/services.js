// "Сервіси": marks of excellence, mastery badges, personal missions, tank page. EU server only.
// Thresholds come from poliroid.me (EU data, CORS-enabled API); missions and player data from the Wargaming API.
import { summarize } from './wn8.js';
import {
  avatar, className, classGlyph, countUp, esc, fmt0, fmt2, fmtBattles, fmtPct, icon, masteryHtml, moeHtml, nationName, num, pct, per,
  placeIndicator, sortableTable, tankHtml, tierRoman, wn8Html,
} from './ui.js';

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
async function cached(key, ttlMs, loader) {
  if (mem[key]) return mem[key];
  try {
    const s = JSON.parse(sessionStorage.getItem(key));
    if (s && Date.now() - s.t < ttlMs) return (mem[key] = s.v);
  } catch {}
  const p = loader();
  mem[key] = p;
  try {
    const v = await p;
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
    ['#/pm', 'flag', 'Танки для ЛБЗ', 'Умови особистих бойових завдань і ваші танки, на яких їх зручно виконувати.', 'linear-gradient(135deg,#4a92b7,#1f4e79)'],
    ['#/tank', 'tank', 'Довідка по танку', 'Позначки, «Майстер», очікувані значення WN8, ЛБЗ і відео KorbenDallas.', 'linear-gradient(135deg,#6d9521,#2f5a1b)'],
  ];
  app.innerHTML = `
    <div class="page-head rise"><div><div class="eyebrow">${icon('grid')}Інструменти · сервер EU</div><h1>Сервіси</h1><div class="sub">Корисні довідники для World of Tanks EU. Дані — для європейського сервера.</div></div><div id="ts" style="min-width:min(360px,100%)"></div></div>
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
      <div class="svc off rise" style="--g:linear-gradient(135deg,#4b5563,#1f2937);--i:5">
        <span class="svc-ico">${icon('coins')}</span>
        <b>Як фармить танк <span class="tag">Згодом</span></b>
        <span class="svc-d">Wargaming не публікує дохід у кредитах за бій, тому чесних даних для EU немає. З’явиться разом із модом трекера.</span>
        <span class="svc-bg">${icon('coins')}</span>
      </div>
    </div>`;
  app.querySelector('#ts').append(tankSearch('Знайти танк, напр. Об. 907'));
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

const pmSel = { op: Number(localStorage.getItem('pmOp') || 0), cls: localStorage.getItem('pmCls') || 'lightTank' };

export async function viewPm(view) {
  const { app, state } = ctx;
  app.innerHTML = `${crumb('#/services', 'Сервіси')}
    <div class="page-head rise"><div><div class="eyebrow">${icon('flag')}Особисті бойові завдання · EU</div><h1>Танки для ЛБЗ</h1>
    <div class="sub">Умови кожного завдання і ваші танки, які під нього підходять за класом і рівнем. Текст умов — англійською: Wargaming API не віддає українську.</div></div></div>`;
  app.append(playerPicker(() => load()));
  const out = document.createElement('div');
  out.style.marginTop = '16px';
  app.append(out);

  let pm;
  let mine = null;
  const draw = () => {
    const camp = pm[0];
    if (!camp) {
      out.innerHTML = errBox('Wargaming API не повернув жодної кампанії ЛБЗ.');
      return;
    }
    const op = camp.ops.find((o) => o.id === pmSel.op) || camp.ops[0];
    pmSel.op = op.id;
    const missions = op.missions.filter((m) => m.cls === pmSel.cls);
    const picked = getPicked();
    const veh = state.veh;
    const eligible = (m) => {
      if (!mine) return [];
      return Object.values(mine)
        .filter((t) => t.battles > 0 && veh[t.tank_id] && veh[t.tank_id].c === m.cls && veh[t.tank_id].t >= m.min && veh[t.tank_id].t <= m.max)
        .map((t) => ({ t, wn8: summarize([t], state.ev).wn8 }))
        .sort((a, b) => (b.wn8 ?? -1) - (a.wn8 ?? -1) || b.t.battles - a.t.battles);
    };
    out.innerHTML = `
      <div class="toolbar rise" style="--i:2">
        ${segHtml('pop', camp.ops.map((o) => [o.id, esc(o.name)]), op.id)}
        ${segHtml('pcl', CLASSES, pmSel.cls)}
      </div>
      <div class="src" style="margin:10px 2px 14px">${icon('info')}<span>Кампанія «${esc(camp.name)}» — єдина, яку віддає Wargaming API. Нагорода операції: ${esc(op.name)}.${picked ? ' Танки — ті, на яких гравець грав у випадкових боях: що зараз у гаражі, WG без входу не показує.' : ' Оберіть гравця вгорі, щоб побачити, на яких його танках виконувати завдання.'}</span></div>
      <div class="pm-list">${missions
        .map((m, i) => {
          const el = eligible(m);
          return `<div class="pm rise" style="--i:${Math.min(i, 10)}">
            <div class="pm-h"><span class="pm-n">${i + 1}</span><b>${esc(m.name.replace(/^[A-Z]+-\d+:\s*/, ''))}</b><span class="tag">${tierRoman(m.min)}–${tierRoman(m.max)} рів.</span></div>
            <div class="pm-c"><div><span class="pm-k">Основна умова</span>${esc(m.main).replace(/\n/g, '<br>')}</div>${m.hon ? `<div><span class="pm-k">З відзнакою</span>${esc(m.hon).replace(/\n/g, '<br>')}</div>` : ''}</div>
            ${
              picked
                ? `<div class="pm-t">${
                    el.length
                      ? el
                          .slice(0, 6)
                          .map((x) => `<a class="chip" href="#/tank/${x.t.tank_id}">${tankHtml(veh, x.t.tank_id, false)}${x.wn8 != null ? wn8Html(x.wn8) : ''}</a>`)
                          .join('') + (el.length > 6 ? `<span class="faint small">ще ${el.length - 6}</span>` : '')
                      : '<span class="faint small">Немає зіграних танків цього класу потрібного рівня</span>'
                  }</div>`
                : ''
            }
          </div>`;
        })
        .join('')}</div>`;
    countUp(out);
    bindSeg(out, 'pop', (v) => {
      pmSel.op = Number(v);
      localStorage.setItem('pmOp', v);
      draw();
    });
    bindSeg(out, 'pcl', (v) => {
      pmSel.cls = v;
      localStorage.setItem('pmCls', v);
      draw();
    });
  };
  async function load() {
    out.innerHTML = `<div class="sk" style="height:56px;border-radius:16px"></div>${'<div class="sk" style="height:130px;border-radius:16px;margin-top:12px"></div>'.repeat(4)}`;
    try {
      const picked = getPicked();
      [pm, mine] = await Promise.all([pmData(), picked ? playerTanks(picked.id) : null]);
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

export async function viewTank(id, view) {
  const { app, state } = ctx;
  if (!id) {
    app.innerHTML = `${crumb('#/services', 'Сервіси')}<div class="panel search-hero rise"><div class="eyebrow">${icon('tank')}Довідка по танку · EU</div><h1>Оберіть танк</h1><div class="sub muted" style="margin:6px 0 18px">Позначки, «Майстер», очікувані значення WN8, ЛБЗ і відео KorbenDallas.</div><div id="ts"></div></div>`;
    app.querySelector('#ts').append(tankSearch('Назва танка…'));
    if (matchMedia('(hover: hover)').matches) app.querySelector('#ts input').focus();
    return;
  }
  const v = state.veh[id];
  if (!v) {
    app.innerHTML = `${crumb('#/services', 'Сервіси')}${errBox(`Танка #${id} немає в довіднику.`)}`;
    return;
  }
  const korben = `https://www.youtube.com/results?search_query=${encodeURIComponent(`KorbenDallas ${v.n}`)}`;
  app.innerHTML = `${crumb('#/tank', 'Інший танк')}
    <div class="panel hero tank-hero rise" style="--c:${v.p ? '#f2c25e' : '#4a92b7'}">
      <div>
        <div class="hero-id"><span class="tier-xl">${tierRoman(v.t)}</span><div style="min-width:0"><h1 class="${v.p ? 'prem' : ''}">${esc(v.fn || v.n)}</h1>
          <div class="hero-meta"><span><span class="cls">${classGlyph(v.c)}</span>${esc(className(v.c))}</span><span>${esc(nationName(v.na))}</span><span>${v.t} рівень</span>${v.p ? '<span class="tag warn">преміум</span>' : ''}</div></div></div>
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
        <p class="muted small" style="margin:0 0 14px">Готових збірок у відкритому вигляді KorbenDallas не публікує, тому тут — пошук його відео про ${esc(v.n)}. Якщо в ролику гра на «Мир танков», обладнання й польова модернізація можуть відрізнятися від EU.</p>
        <a class="btn gold" href="${korben}" target="_blank" rel="noopener">${icon('ext')}Шукати відео на YouTube</a>
      </div>
    </div>
    <div class="section rise" style="--i:6"><div class="section-head"><h2>${icon('flag')}ЛБЗ, для яких підходить</h2></div><div id="tpm"><div class="sk" style="height:120px;border-radius:18px"></div></div></div>
    <div class="src" style="margin-top:18px">${icon('info')}<span>Пороги позначок і знаків — <a href="${POLI}/" target="_blank" rel="noopener">poliroid.me</a> (EU); ЛБЗ, зображення й статистика — Wargaming API.</span></div>`;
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
    : '<p class="muted">Для цього танка немає expected values — він не входить у WN8.</p>';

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
  const [mk, ms, pm, mine] = await Promise.all([
    marksData().catch((e) => e),
    masteryData().catch((e) => e),
    pmData().catch((e) => e),
    picked ? playerTanks(picked.id).catch(() => null) : null,
  ]);
  if (view !== state.view) return;
  const me = mine?.[id];

  const tm = app.querySelector('#tm');
  if (mk instanceof Error) tm.innerHTML = errBox(mk);
  else if (!mk[id]) tm.innerHTML = '<p class="muted">Позначки видають лише на техніці V–XI рівнів; для цього танка даних немає.</p>';
  else tm.innerHTML = tierBlock(mk[id], ['1 позначка', '2 позначки', '3 позначки']) + '<p class="faint small" style="margin:10px 0 0">Сумарна шкода: ваша + більша з допомог.</p>';

  const tx = app.querySelector('#tx');
  if (ms instanceof Error) tx.innerHTML = errBox(ms);
  else if (!ms[id]) tx.innerHTML = '<p class="muted">Немає даних для цього танка.</p>';
  else tx.innerHTML = tierBlock(ms[id], ['III', 'II', 'I', 'Майстер']) + '<p class="faint small" style="margin:10px 0 0">Досвід за один бій.</p>';

  if (picked) {
    const box = app.querySelector('#me');
    if (me && me.battles > 0) {
      const s = summarize([me], state.ev);
      box.innerHTML = `<div class="cards" style="margin-bottom:18px">
        <div class="card rise" style="--i:1"><div class="k">${avatar(picked.nick, 'sm')}${esc(picked.nick)}</div><div class="v">${wn8Html(s.wn8)}</div><div class="d">WN8 на цьому танку</div></div>
        <div class="card rise" style="--i:2"><div class="k">${icon('battles')}Боїв</div><div class="v">${num(me.battles)}</div><div class="d">вінрейт ${fmtPct(pct(me.wins, me.battles))}</div></div>
        <div class="card rise" style="--i:3"><div class="k">${icon('flame')}Сер. урон</div><div class="v">${num(per(me.damage, me.battles))}</div><div class="d">без допомоги</div></div>
        <div class="card rise" style="--i:4"><div class="k">${icon('marks')}Позначки</div><div class="v">${moeHtml(me.marks)}</div></div>
        <div class="card rise" style="--i:5"><div class="k">${icon('medal')}Знак класності</div><div class="v">${masteryHtml(me.mastery)}</div></div>
      </div>`;
    } else box.innerHTML = `<div class="src" style="margin-bottom:16px">${icon('info')}<span>${esc(picked.nick)} не грав на цьому танку у випадкових боях.</span></div>`;
    countUp(box);
  }

  const tpm = app.querySelector('#tpm');
  if (pm instanceof Error) tpm.innerHTML = errBox(pm);
  else {
    const rows = [];
    for (const c of pm)
      for (const o of c.ops) {
        const ms2 = o.missions.filter((m) => m.cls === v.c && v.t >= m.min && v.t <= m.max);
        if (ms2.length) rows.push({ o, ms: ms2 });
      }
    tpm.innerHTML = rows.length
      ? `<div class="pm-ops">${rows
          .map(
            ({ o, ms: list }) => `<details class="panel pm-op"><summary><b>${esc(o.name)}</b><span class="tag">${list.length} з 15</span>${icon('next', 'chev')}</summary>
              <ol>${list.map((m) => `<li><b>${esc(m.name)}</b><div class="muted small">${esc(m.main).replace(/\n/g, '<br>')}</div></li>`).join('')}</ol></details>`,
          )
          .join('')}</div><p class="faint small">Перша кампанія ЛБЗ (дані Wargaming API). Перевірка — за класом і рівнем танка.</p>`
      : '<p class="muted">Цей танк не підходить для завдань першої кампанії ЛБЗ за класом або рівнем.</p>';
  }
  countUp(app);
}
