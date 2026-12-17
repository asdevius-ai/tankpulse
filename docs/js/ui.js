// UI helpers: formatting, icons, WN8 badges/ring, sortable tables, animated SVG chart, toasts.
import { WN8_SCALE, wn8Band } from './wn8.js?v=mxs4g66w';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const nf0 = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmt0 = (v) => (v == null || !Number.isFinite(v) ? '—' : nf0.format(v));
export const fmt1 = (v) => (v == null || !Number.isFinite(v) ? '—' : nf1.format(v));
export const fmt2 = (v) => (v == null || !Number.isFinite(v) ? '—' : nf2.format(v));
export const pct = (a, b) => (b > 0 ? (100 * a) / b : null);
export const fmtPct = (v) => (v == null || !Number.isFinite(v) ? '—' : `${nf1.format(v)}%`);
export const per = (a, b) => (b > 0 ? a / b : null);

export function fmtBattles(b) {
  if (b == null || !Number.isFinite(b)) return '—';
  const r = Math.round(b);
  return Math.abs(b - r) < 0.05 ? nf0.format(r) : nf1.format(b);
}

const dtf = new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const dtfFull = new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const dfDate = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' });
const df = new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: '2-digit' });
const dfDay = new Intl.DateTimeFormat('uk-UA', { weekday: 'short', day: 'numeric', month: 'long' });
const tf = new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit' });
export const fmtTime = (ts) => (ts ? dtf.format(new Date(ts * 1000)) : '—');
export const fmtTimeFull = (ts) => (ts ? dtfFull.format(new Date(ts * 1000)) : '—');
export const fmtDate = (ts) => (ts ? dfDate.format(new Date(ts * 1000)) : '—');
export const fmtClock = (ts) => (ts ? tf.format(new Date(ts * 1000)) : '—');
export const fmtDay = (ms) => df.format(new Date(ms));

/** "Сьогодні" / "Вчора" / "пн, 15 грудня" for a local day start (ms). */
export function dayLabel(ms) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - ms) / 86400000);
  if (diff === 0) return 'Сьогодні';
  if (diff === 1) return 'Вчора';
  return dfDay.format(new Date(ms));
}

export function ago(ts) {
  if (!ts) return '—';
  const s = Math.max(0, Math.round(Date.now() / 1000 - ts));
  if (s < 60) return `${s} с тому`;
  if (s < 3600) return `${Math.round(s / 60)} хв тому`;
  if (s < 86400) return `${Math.round(s / 3600)} год тому`;
  return `${Math.round(s / 86400)} д тому`;
}

// ---------------------------------------------------------------- icons ----

const P = {
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4zM17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  battles: '<path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="M13 19l6-6M16 16l4 4M19 21l2-2"/><path d="M9.5 6.5 14 2h3v3l-4.5 4.5"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  flame: '<path d="M12 22c4 0 7-3 7-7 0-3-2-5-3-7-1 2-2 3-4 3 0-3-1-6-3-8-1 4-4 6-4 11 0 4 3 8 7 8z"/>',
  cross: '<circle cx="12" cy="12" r="8"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  next: '<path d="M9 18l6-6-6-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  users: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M17 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-5-6.7"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M3 13l9 5 9-5"/>',
  tank: '<path d="M3 15h18l-2 4H5l-2-4z"/><path d="M6 15v-4h9l2 4"/><path d="M10 11V8h4M14 9.5h7"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
  marks: '<path d="M6 20l3-16M11 20l3-16M16 20l3-16"/>',
  medal: '<circle cx="12" cy="14" r="6"/><path d="M8.5 9.2 6 3h4l2 4 2-4h4l-2.5 6.2"/><path d="M12 11.5l.9 1.8 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  coins: '<ellipse cx="9" cy="7" rx="6" ry="3"/><path d="M3 7v5c0 1.7 2.7 3 6 3s6-1.3 6-3V7"/><path d="M9 15v3c0 1.7 2.7 3 6 3s6-1.3 6-3v-5c0-1.7-2.7-3-6-3"/>',
  play: '<rect x="2" y="5" width="20" height="14" rx="4"/><path d="M10 9l5 3-5 3z"/>',
  ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
};
export const icon = (name, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;

// Generic vehicle-class glyphs (geometric, not game art).
const CLS_GLYPH = {
  lightTank: '<path d="M6 1l5 5-5 5-5-5z" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  mediumTank: '<path d="M6 1l5 5-5 5-5-5z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="6" cy="6" r="1.6" fill="currentColor"/>',
  heavyTank: '<path d="M6 1l5 5-5 5-5-5z" fill="currentColor"/>',
  'AT-SPG': '<path d="M1.5 2h9L6 10.5z" fill="currentColor"/>',
  SPG: '<rect x="2" y="2" width="8" height="8" rx="1" fill="currentColor"/>',
};

// --------------------------------------------------------- count-up --------

const FMT = { 0: fmt0, 1: fmt1, 2: fmt2, p: fmtPct, b: fmtBattles };
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Number that animates from 0 when countUp() runs over its container. */
export const num = (v, f = '0') => (v == null || !Number.isFinite(v) ? '—' : `<span data-cv="${v}" data-cf="${f}">${FMT[f](v)}</span>`);

export function countUp(root, dur = 900) {
  if (reduced()) return;
  const items = [...root.querySelectorAll('[data-cv]')]
    .map((el) => ({ el, v: Number(el.dataset.cv), f: FMT[el.dataset.cf] || fmt0 }))
    .filter((i) => Number.isFinite(i.v));
  for (const i of items) delete i.el.dataset.cv;
  if (!items.length) return;
  const t0 = performance.now();
  const frame = (now) => {
    const t = Math.min(1, (now - t0) / dur);
    const e = 1 - (1 - t) ** 3;
    for (const i of items) i.el.textContent = i.f(i.v * e);
    if (t < 1) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------- WN8 ---------

export function wn8Html(v, title = '', cls = '') {
  const b = wn8Band(v);
  if (!b) return `<span class="wn8 none ${cls}" title="${esc(title || 'Для цього танка WN8 не рахується')}">—</span>`;
  return `<span class="wn8 ${cls}" style="--c:${b.color}" title="${esc(title || b.label)}">${num(v)}</span>`;
}

/** Band + progress towards the next band. */
export function bandInfo(v) {
  const b = wn8Band(v);
  if (!b) return null;
  const i = WN8_SCALE.indexOf(b);
  const next = WN8_SCALE[i + 1] || null;
  const lo = Math.max(0, b.min);
  const progress = next ? Math.min(1, Math.max(0, (v - lo) / (next.min - lo))) : 1;
  return { ...b, next, progress, toNext: next ? Math.ceil(next.min - v) : 0 };
}

/** Accent colour usable on dark backgrounds (the "very bad" band is black). */
export const accentFor = (v) => {
  const b = wn8Band(v);
  return !b ? '#3a4250' : b.min === -Infinity ? '#6b7280' : b.color;
};

export function bandBar(v) {
  const bi = bandInfo(v);
  if (!bi) return '';
  return `<div class="bar" style="--c:${accentFor(v)}"><i style="--w:${(bi.progress * 100).toFixed(1)}%"></i></div>
    <div class="bar-note"><span>${esc(bi.label)}</span><span>${bi.next ? `до «${esc(bi.next.label)}» ще ${fmt0(bi.toNext)}` : 'найвищий рівень'}</span></div>`;
}

/** Big circular WN8 gauge. Full circle = 3500. */
export function wn8Ring(v, caption = 'WN8') {
  const bi = bandInfo(v);
  const R = 62;
  const len = 2 * Math.PI * R;
  const frac = bi ? Math.min(1, Math.max(0.02, v / 3500)) : 0;
  const c = accentFor(v);
  return `<div class="ring" style="--c:${c}">
    <svg viewBox="0 0 150 150" aria-hidden="true">
      <circle class="track" cx="75" cy="75" r="${R}"/>
      ${bi ? `<circle class="val" cx="75" cy="75" r="${R}" style="--len:${len.toFixed(1)};stroke-dasharray:${len.toFixed(1)};stroke-dashoffset:${(len * (1 - frac)).toFixed(1)}"/>` : ''}
    </svg>
    <div class="center"><b>${bi ? num(v) : '—'}</b><span>${esc(caption)}</span>${bi ? `<i>${esc(bi.label)}</i>` : ''}</div>
  </div>`;
}

// ----------------------------------------------------------- avatars -------

function hue(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}
export function avatar(name, size = '') {
  const clean = String(name || '?').replace(/[^\p{L}\p{N}]/gu, '');
  const ini = (clean.slice(0, 2) || '?').toUpperCase();
  return `<span class="ava ${size}" style="--h:${hue(name)}" aria-hidden="true">${esc(ini)}</span>`;
}

// ------------------------------------------------------------- tanks -------

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
const CLASS = { lightTank: 'Легкий танк', mediumTank: 'Середній танк', heavyTank: 'Важкий танк', 'AT-SPG': 'ПТ-САУ', SPG: 'САУ' };
export const tierRoman = (t) => ROMAN[t] || '';
export const className = (c) => CLASS[c] || '';

const NATION = {
  ussr: 'СРСР', germany: 'Німеччина', usa: 'США', uk: 'Велика Британія', france: 'Франція', china: 'Китай', japan: 'Японія',
  czech: 'Чехословаччина', sweden: 'Швеція', poland: 'Польща', italy: 'Італія', intunion: 'Міжнародний союз',
};
export const nationName = (n) => NATION[n] || n || '';
export const classGlyph = (c) => `<svg viewBox="0 0 12 12" aria-hidden="true">${CLS_GLYPH[c] || ''}</svg>`;

/** Tank label; links to the tank page unless link=false. */
/**
 * What kind of vehicle it is: { label, cls, extra } for collector, PM reward and premium vehicles, else null.
 * PM reward tanks count as collector vehicles (main label), with "нагорода ЛБЗ" as a second label.
 */
export function vehKind(v) {
  if (!v) return null;
  if (v.k === 'c') return { label: 'колекційний', cls: 'coll' };
  if (v.k === 'r') return { label: 'колекційний', cls: 'coll', extra: 'нагорода ЛБЗ' };
  if (v.p) return { label: 'преміум', cls: 'prem' };
  return null;
}

export function tankHtml(veh, id, link = true) {
  const v = veh[id];
  const tag = link ? 'a' : 'span';
  const href = link ? ` href="#/tank/${esc(id)}"` : '';
  if (!v) return `<${tag} class="tank"${href}><span class="tier-b">?</span><span class="muted">Танк #${esc(id)}</span></${tag}>`;
  const k = vehKind(v);
  return `<${tag} class="tank"${href} title="${esc(v.fn || v.n)} · ${esc(className(v.c))}${k ? ` · ${k.label}` : ''}${k?.extra ? ` · ${k.extra}` : ''}"><span class="tier-b">${tierRoman(v.t)}</span><span class="cls">${classGlyph(v.c)}</span><span class="tn ${k?.cls || ''}">${esc(v.n)}</span></${tag}>`;
}

/** Marks of excellence on a gun: 0..3 bars. */
export function moeHtml(n) {
  if (n == null) return '<span class="faint">—</span>';
  return `<span class="moe" title="${n ? `${n} ${n === 1 ? 'позначка' : 'позначки'} на стволі` : 'Немає позначок'}">${[1, 2, 3].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;
}

const MASTERY = ['', 'III', 'II', 'I', 'М'];
const MASTERY_T = ['Немає знака', 'Знак класності III ступеня', 'Знак класності II ступеня', 'Знак класності I ступеня', '«Майстер»'];
/** Mastery badge: 0 none, 1 = III class … 4 = Ace Tanker. */
export function masteryHtml(m) {
  if (!m) return '<span class="faint">—</span>';
  return `<span class="mb m${m}" title="${MASTERY_T[m]}">${MASTERY[m]}</span>`;
}

// ------------------------------------------------------------ tables -------

/**
 * Sortable table.
 * columns: [{ key, label, sort?: row => value, html: row => string, cls?, title?, hideSm? }]
 * opts.href: row => url (whole row clickable)
 */
export function sortableTable(container, columns, rows, { sortKey, asc = false, empty = 'Немає даних', href, onSort } = {}) {
  let key = sortKey;
  let dir = asc;
  let first = true;
  function render() {
    const col = columns.find((c) => c.key === key);
    const sorted = rows.slice();
    if (col && col.sort) {
      sorted.sort((a, b) => {
        const x = col.sort(a);
        const y = col.sort(b);
        if (x == null && y == null) return 0;
        if (x == null) return 1;
        if (y == null) return -1;
        const r = typeof x === 'string' ? x.localeCompare(y, 'uk') : x - y;
        return dir ? r : -r;
      });
    }
    const head = columns
      .map((c) => {
        const cls = [c.sort ? 'sort' : '', c.key === key ? 'sorted' : '', c.key === key && dir ? 'asc' : '', c.cls || '', c.hideSm ? 'hide-sm' : ''].join(' ');
        return `<th class="${cls}" data-k="${c.key}" ${c.title ? `title="${esc(c.title)}"` : ''} ${c.sort ? 'tabindex="0" role="button"' : ''}>${c.label}${c.sort ? '<span class="arr">▾</span>' : ''}</th>`;
      })
      .join('');
    const body = sorted.length
      ? sorted
          .map((r) => `<tr ${href ? `data-href="${esc(href(r))}"` : ''}>${columns.map((c) => `<td class="${c.cls || ''} ${c.hideSm ? 'hide-sm' : ''}">${c.html(r)}</td>`).join('')}</tr>`)
          .join('')
      : `<tr><td colspan="${columns.length}" class="empty">${empty}</td></tr>`;
    container.innerHTML = `<div class="tw"><table><thead><tr>${head}</tr></thead><tbody class="${first ? '' : 'anim'}">${body}</tbody></table></div>`;
    if (first) countUp(container);
    first = false;
    container.querySelectorAll('th.sort').forEach((th) => {
      const go = () => {
        const k = th.dataset.k;
        if (k === key) dir = !dir;
        else {
          key = k;
          dir = false;
        }
        onSort?.(key, dir);
        render();
      };
      th.addEventListener('click', go);
      th.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), go()));
    });
    if (href)
      container.querySelectorAll('tr[data-href]').forEach((tr) =>
        tr.addEventListener('click', (e) => {
          if (e.target.closest('a')) return;
          location.hash = tr.dataset.href;
        }),
      );
  }
  render();
}

// ------------------------------------------------------------- chart -------

/**
 * WN8 over time into `el`: faint band backgrounds, rolling line with area, daily points, hover tooltip.
 * daily: [{ t (ms), wn8, battles }], rolling: [{ t (ms), wn8, battles? }]
 */
export function renderWn8Chart(el, daily, rolling, rollingLabel) {
  const W = 900;
  const H = 300;
  const PD = { l: 46, r: 14, t: 14, b: 28 };
  const dl = daily.filter((d) => d.wn8 != null);
  const rl = rolling.filter((r) => r.wn8 != null);
  const pts = [...dl, ...rl];
  if (!pts.length) {
    el.innerHTML = `<div class="empty-state">${icon('chart')}<b>Ще немає даних для графіка</b>Зіграйте кілька випадкових боїв — вони з’являться тут.</div>`;
    return;
  }
  let t0 = Math.min(...pts.map((p) => p.t));
  let t1 = Math.max(...pts.map((p) => p.t));
  if (t1 - t0 < 86400000) {
    t0 -= 43200000;
    t1 += 43200000;
  }
  const vmax = Math.max(1000, ...pts.map((p) => p.wn8)) * 1.08;
  const x = (t) => PD.l + ((t - t0) / (t1 - t0)) * (W - PD.l - PD.r);
  const y = (v) => H - PD.b - (Math.min(Math.max(v, 0), vmax) / vmax) * (H - PD.t - PD.b);

  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Графік WN8">
    <defs>
      <linearGradient id="area-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2c25e" stop-opacity=".28"/><stop offset="1" stop-color="#f2c25e" stop-opacity="0"/></linearGradient>
    </defs>`;
  for (let i = 0; i < WN8_SCALE.length; i++) {
    const lo = Math.max(0, WN8_SCALE[i].min);
    const hi = i + 1 < WN8_SCALE.length ? WN8_SCALE[i + 1].min : vmax;
    if (lo >= vmax) break;
    s += `<rect x="${PD.l}" y="${y(Math.min(hi, vmax))}" width="${W - PD.l - PD.r}" height="${y(lo) - y(Math.min(hi, vmax))}" fill="${WN8_SCALE[i].color}" opacity="0.08"/>`;
  }
  const step = vmax > 3000 ? 1000 : 500;
  for (let v = 0; v <= vmax; v += step) {
    s += `<line class="grid" x1="${PD.l}" x2="${W - PD.r}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${PD.l - 8}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  }
  const days = (t1 - t0) / 86400000;
  const n = Math.min(8, Math.max(2, Math.floor(days)));
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    s += `<text class="axis" x="${x(t)}" y="${H - 8}" text-anchor="middle">${fmtDay(t)}</text>`;
  }
  if (rl.length > 1) {
    const line = rl.map((r) => `${x(r.t).toFixed(1)},${y(r.wn8).toFixed(1)}`).join(' ');
    s += `<polygon class="area" fill="url(#area-g)" points="${x(rl[0].t).toFixed(1)},${H - PD.b} ${line} ${x(rl[rl.length - 1].t).toFixed(1)},${H - PD.b}"/>`;
    s += `<polyline class="roll" pathLength="1" points="${line}"/>`;
  }
  const maxB = Math.max(1, ...dl.map((d) => d.battles));
  dl.forEach((d, i) => {
    const r = 4 + 6 * Math.sqrt(d.battles / maxB);
    s += `<circle class="pt" cx="${x(d.t)}" cy="${y(d.wn8)}" r="${r.toFixed(1)}" fill="${wn8Band(d.wn8).color}" stroke="rgba(255,255,255,.85)" stroke-width="1.5" style="animation-delay:${300 + i * 35}ms"/>`;
  });
  s += `<line class="xh" x1="0" x2="0" y1="${PD.t}" y2="${H - PD.b}"/>`;
  s += `<circle class="hl" r="6" fill="#f2c25e" stroke="#fff" stroke-width="2"/>`;
  s += '</svg>';
  el.innerHTML = `<div class="chart-wrap">${s}<div class="tip"></div></div>
    <div class="legend"><span><i style="background:#d7b600;border-radius:50%"></i>WN8 за день (розмір — кількість боїв)</span>${rl.length > 1 ? `<span><i style="background:var(--gold);height:3px;border-radius:2px"></i>${esc(rollingLabel)}</span>` : ''}</div>`;

  // Hover: nearest day / rolling point by x.
  const svg = el.querySelector('svg');
  const tip = el.querySelector('.tip');
  const xh = svg.querySelector('.xh');
  const hl = svg.querySelector('.hl');
  const wrap = el.querySelector('.chart-wrap');
  const nearest = (arr, t) => arr.reduce((best, p) => (!best || Math.abs(p.t - t) < Math.abs(best.t - t) ? p : best), null);
  const move = (clientX) => {
    const box = svg.getBoundingClientRect();
    const sx = ((clientX - box.left) / box.width) * W;
    const t = t0 + ((sx - PD.l) / (W - PD.l - PD.r)) * (t1 - t0);
    const d = nearest(dl, t);
    const r = nearest(rl, t);
    const anchor = d && (!r || Math.abs(d.t - t) <= Math.abs(r.t - t) + 3600000) ? d : r;
    if (!anchor) return;
    const ax = x(anchor.t);
    xh.setAttribute('x1', ax);
    xh.setAttribute('x2', ax);
    xh.style.opacity = 1;
    hl.setAttribute('cx', ax);
    hl.setAttribute('cy', y(anchor.wn8));
    hl.style.opacity = 1;
    const rr = nearest(rl, anchor.t);
    const isDay = anchor === d;
    tip.innerHTML =
      `<div class="t">${isDay ? `${dayLabel(new Date(d.t).setHours(0, 0, 0, 0))}` : fmtTime(anchor.t / 1000)}</div>` +
      (isDay ? `<div class="r"><span>WN8 за день</span>${wn8Html(d.wn8)}</div><div class="r"><span>Боїв</span><b>${fmtBattles(d.battles)}</b></div>` : '') +
      (rr ? `<div class="r"><span>Ковзний</span>${wn8Html(rr.wn8)}</div>` : '');
    const px = (ax / W) * box.width;
    const py = (y(anchor.wn8) / H) * box.height;
    const tw = tip.offsetWidth || 170;
    tip.style.left = `${Math.min(box.width - tw, Math.max(0, px + (px > box.width / 2 ? -tw - 14 : 14)))}px`;
    tip.style.top = `${Math.max(0, py - 30)}px`;
    tip.classList.add('on');
  };
  const leave = () => {
    tip.classList.remove('on');
    xh.style.opacity = 0;
    hl.style.opacity = 0;
  };
  wrap.addEventListener('pointermove', (e) => move(e.clientX));
  wrap.addEventListener('pointerdown', (e) => move(e.clientX));
  wrap.addEventListener('pointerleave', leave);
}

// ------------------------------------------------------------ misc ---------

export function scaleStrip() {
  return `<div class="scale"><div class="section-head"><h2>Шкала WN8</h2><span class="small muted">оригінальні кольори WN Efficiency</span></div>
    <div class="scale-bar">${WN8_SCALE.map((b, i) => `<div title="${esc(b.label)}"><i style="background:${b.color}"></i><b>${i ? fmt0(b.min) : '0'}+</b><span>${esc(b.label)}</span></div>`).join('')}</div></div>`;
}

export function toast(html, ms = 4200) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const t = document.createElement('div');
  t.className = 'toast';
  t.innerHTML = html;
  box.append(t);
  setTimeout(() => {
    t.classList.add('out');
    t.addEventListener('animationend', () => t.remove(), { once: true });
  }, ms);
}

/** Sliding pill under the active button of a .seg / .tabs container. */
export function placeIndicator(group, activeSel = '.on') {
  if (!group) return;
  let ind = group.querySelector(':scope > .ind');
  if (!ind) {
    ind = document.createElement('span');
    ind.className = 'ind';
    ind.setAttribute('aria-hidden', 'true');
    group.prepend(ind);
  }
  const a = group.querySelector(`:scope > ${activeSel}`);
  if (!a) {
    ind.style.opacity = 0;
    return;
  }
  const firstTime = !ind.style.width || ind.style.width === '0px';
  if (firstTime) ind.style.transition = 'none';
  ind.style.opacity = 1;
  ind.style.left = `${a.offsetLeft}px`;
  ind.style.width = `${a.offsetWidth}px`;
  if (firstTime) {
    void ind.offsetWidth;
    ind.style.transition = '';
  }
}
