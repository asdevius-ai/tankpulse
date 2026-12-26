// UI helpers: formatting, icons, WN8 badges/ring, sortable tables, animated SVG chart, toasts.
import { WN8_SCALE, wn8Band } from './wn8.js?v=my4d1ng4';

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
  pause: '<rect x="2" y="5" width="20" height="14" rx="4"/><path d="M10 9v6M14 9v6"/>',
  ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
  home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  link: '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
  alert: '<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18h.01"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  dots: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>',
  puzzle: '<path d="M10 3h4v2.5a1.5 1.5 0 0 0 3 0V3h4v7h-2.5a1.5 1.5 0 0 0 0 3H21v8h-7v-2.5a1.5 1.5 0 0 0-3 0V21H3v-8h2.5a1.5 1.5 0 0 0 0-3H3V3h7z"/>',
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
export const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// --------------------------------------------------------- motion --------

// Motion is started by the change that causes it and plays once. Markup carries no animation of its own,
// so a node that is only redrawn (a background refresh, a cancelled confirmation) stays still.
export const ease = 'cubic-bezier(.22, 1, .36, 1)';
export const appear = [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }];
export const pop = [{ transform: 'scale(.4)' }, { transform: 'none' }];
export function play(element, frames, duration = 280, delay = 0) {
  if (element && !reduced()) element.animate(frames, { duration, delay, easing: ease, fill: 'backwards' });
}
// A button «Копіювати» answers with a tick for a moment; the words are said elsewhere.
const ticks = new WeakMap();
export function flashCopied(button) {
  const show = (name) => { button.querySelector('.ico').outerHTML = icon(name); };
  clearTimeout(ticks.get(button));
  show('check');
  button.classList.add('friends-copied');
  play(button.querySelector('.ico'), pop, 350);
  ticks.set(button, setTimeout(() => {
    show('copy');
    button.classList.remove('friends-copied');
  }, 1600));
}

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

// ------------------------------------------- Player Center parts ---------

export const segment = (name, label, items, active) => `<div class="me-seg" role="group" aria-label="${esc(label)}">${items.map(([value, text]) =>
  `<button type="button" data-${name}="${esc(value)}" class="${String(active) === String(value) ? 'on' : ''}" aria-pressed="${String(active) === String(value)}">${esc(text)}</button>`).join('')}</div>`;

export const emptyHtml = (name, title, text, action = '') => `<div class="me-empty">${icon(name)}<b>${esc(title)}</b><p>${esc(text)}</p>${action}</div>`;

const changes = [nf0, new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 1 }), new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 })];
/** How much a number is above (▲) or below (▼) another one; ±0 when the shown digits would not differ. */
export function changeHtml(change, digits, unit = '') {
  if (Math.abs(change) < 10 ** -digits / 2) return `<span class="dl flat">±0${unit}</span>`;
  return `<span class="dl ${change > 0 ? 'up' : 'down'}">${change > 0 ? '▲' : '▼'} ${changes[digits].format(Math.abs(change))}${unit}</span>`;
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

/** Circular gauge in one colour. `frac` of the circle is filled, null leaves the track alone; `center` is HTML. */
export function ring(c, frac, center) {
  const R = 62;
  const len = 2 * Math.PI * R;
  return `<div class="ring" style="--c:${c}">
    <svg viewBox="0 0 150 150" aria-hidden="true">
      <circle class="track" cx="75" cy="75" r="${R}"/>
      ${frac != null ? `<circle class="val" cx="75" cy="75" r="${R}" style="--len:${len.toFixed(1)};stroke-dasharray:${len.toFixed(1)};stroke-dashoffset:${(len * (1 - frac)).toFixed(1)}"/>` : ''}
    </svg>
    <div class="center">${center}</div>
  </div>`;
}

/** Big circular WN8 gauge. Full circle = 3500. */
export function wn8Ring(v, caption = 'WN8') {
  const bi = bandInfo(v);
  const frac = bi ? Math.min(1, Math.max(0.02, v / 3500)) : null;
  return ring(accentFor(v), frac, `<b>${bi ? num(v) : '—'}</b><span>${esc(caption)}</span>${bi ? `<i>${esc(bi.label)}</i>` : ''}`);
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
export function sortableTable(container, columns, rows, { sortKey, asc = false, empty = 'Немає даних', href, onSort, rowClass } = {}) {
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
          .map((r) => `<tr ${href ? `data-href="${esc(href(r))}"` : ''}${rowClass?.(r) ? ` class="${rowClass(r)}"` : ''}>${columns.map((c) => `<td class="${c.cls || ''} ${c.hideSm ? 'hide-sm' : ''}">${c.html(r)}</td>`).join('')}</tr>`)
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
 * WN8 over time into `el`: one bar per calendar day (height and colour = that day's WN8),
 * the rolling WN8 as a line on top, and a tooltip for the day under the pointer.
 * daily: [{ t (ms, any time that day), wn8, battles, wr?, dmg? }], rolling: [{ t (ms), wn8 }]
 * onPick(dayMs) is called when a day is clicked (on touch: tapped a second time); `selected` marks a day.
 */
export function renderWn8Chart(el, daily, rolling, rollingLabel, onPick = null, selected = null, { height = 300 } = {}) {
  const W = 900;
  const H = height;
  const PD = { l: 52, r: 16, t: 16, b: 30 };
  const dl = daily.filter((d) => d.wn8 != null);
  const rl = rolling.filter((r) => r.wn8 != null);
  if (!dl.length && !rl.length) {
    el.innerHTML = `<div class="empty-state">${icon('chart')}<b>Ще немає даних для графіка</b>Зіграйте кілька випадкових боїв — вони з’являться тут.</div>`;
    return;
  }
  const dayStart = (t) => new Date(t).setHours(0, 0, 0, 0);
  // Every calendar day from the first data point to the last, days without battles included.
  const first = dayStart(Math.min(...[...dl, ...rl].map((p) => p.t)));
  // …up to today, so days without battles at the end show up too.
  const last = Math.max(dayStart(Date.now()), dayStart(Math.max(...[...dl, ...rl].map((p) => p.t))));
  const days = [];
  for (let d = new Date(first); d.getTime() <= last; d.setDate(d.getDate() + 1)) days.push(d.getTime());
  const slot = new Map(days.map((t, i) => [t, i]));
  const byDay = new Map(dl.map((d) => [dayStart(d.t), d]));

  const vmax = Math.max(1000, ...dl.map((d) => d.wn8), ...rl.map((r) => r.wn8)) * 1.1;
  const sw = (W - PD.l - PD.r) / days.length; // slot width
  const sx = (i) => PD.l + i * sw;
  // x of a moment: its day slot plus the fraction of that day that has passed.
  const xt = (t) => {
    const ds = dayStart(t);
    const i = slot.get(ds) ?? 0;
    const next = new Date(ds);
    next.setDate(next.getDate() + 1);
    return sx(i) + ((t - ds) / (next.getTime() - ds)) * sw;
  };
  const y = (v) => H - PD.b - (Math.min(Math.max(v, 0), vmax) / vmax) * (H - PD.t - PD.b);
  const base = H - PD.b;

  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Графік WN8 по днях">`;
  // Y axis: grid, numbers and a thin strip with the WN8 colour scale.
  const step = vmax > 3000 ? 1000 : 500;
  for (let v = 0; v <= vmax; v += step) {
    s += `<line class="grid" x1="${PD.l}" x2="${W - PD.r}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${PD.l - 12}" y="${y(v) + 4}" text-anchor="end">${fmt0(v)}</text>`;
  }
  for (let i = 0; i < WN8_SCALE.length; i++) {
    const lo = Math.max(0, WN8_SCALE[i].min);
    if (lo >= vmax) break;
    const hi = Math.min(i + 1 < WN8_SCALE.length ? WN8_SCALE[i + 1].min : vmax, vmax);
    s += `<rect x="${PD.l - 5}" y="${y(hi)}" width="3" height="${y(lo) - y(hi)}" fill="${WN8_SCALE[i].color}"><title>${esc(WN8_SCALE[i].label)}</title></rect>`;
  }
  // X axis: day labels, thinned to about 10.
  const every = Math.ceil(days.length / 10);
  days.forEach((t, i) => {
    if ((days.length - 1 - i) % every) return; // keep the newest day labelled
    s += `<text class="axis" x="${sx(i) + sw / 2}" y="${H - 9}" text-anchor="middle">${fmtDay(t)}</text>`;
  });
  s += `<rect class="hov" x="0" y="${PD.t}" width="${sw}" height="${base - PD.t}" rx="6"/>`;
  const selI = selected != null ? slot.get(dayStart(selected)) : undefined;
  if (selI !== undefined) s += `<rect class="sel" x="${sx(selI) + 1}" y="${PD.t}" width="${sw - 2}" height="${base - PD.t}" rx="6"/>`;
  // Bars.
  const gap = Math.min(sw * 0.22, 14);
  const bw = Math.min(64, Math.max(1.5, sw - gap));
  const bx = (i) => sx(i) + (sw - bw) / 2; // bar centred in its day
  const label = sw >= 34;
  days.forEach((t, i) => {
    const d = byDay.get(t);
    if (!d) return;
    const top = y(d.wn8);
    const c = wn8Band(d.wn8).color;
    const r = Math.min(5, bw / 3);
    s += `<path class="bar" style="animation-delay:${150 + i * 25}ms" fill="${c}" d="M${bx(i)},${base} V${top + r} q0,-${r} ${r},-${r} H${bx(i) + bw - r} q${r},0 ${r},${r} V${base} Z"/>`;
    if (label) s += `<text class="bar-n" x="${sx(i) + sw / 2}" y="${Math.min(top + 15, base - 4)}" text-anchor="middle">${fmt0(d.battles)}</text>`;
  });
  // Rolling WN8 line.
  if (rl.length > 1) {
    const line = rl.map((r) => `${xt(r.t).toFixed(1)},${y(r.wn8).toFixed(1)}`).join(' ');
    s += `<polyline class="roll" pathLength="1" points="${line}"/>`;
  }
  s += `<circle class="hl" r="5.5" fill="#f2c25e" stroke="#0e1015" stroke-width="2"/>`;
  s += '</svg>';
  el.innerHTML = `<div class="chart-wrap${onPick ? ' pickable' : ''}">${s}<div class="tip"></div></div>
    <div class="legend"><span><i style="background:linear-gradient(90deg,#d7b600,#4a92b7,#83579d)"></i>Стовпчик — WN8 за день, колір за шкалою WN8${label ? ', число — кількість боїв' : ''}</span>${rl.length > 1 ? `<span><i style="background:var(--gold);height:3px;border-radius:2px"></i>Лінія — ${esc(rollingLabel)}</span>` : ''}</div>`;

  const svg = el.querySelector('svg');
  const tip = el.querySelector('.tip');
  const hov = svg.querySelector('.hov');
  const hl = svg.querySelector('.hl');
  const wrap = el.querySelector('.chart-wrap');
  const val = (v) => {
    const b = wn8Band(v);
    return b ? `<b class="tv" style="--c:${b.color}">${fmt0(v)}</b><span class="tb">${esc(b.label)}</span>` : '<b>—</b>';
  };
  let shown = null; // day under the tooltip
  let touch = false;
  const move = (clientX) => {
    const box = svg.getBoundingClientRect();
    const px = ((clientX - box.left) / box.width) * W;
    const i = Math.min(days.length - 1, Math.max(0, Math.floor((px - PD.l) / sw)));
    const t = days[i];
    const d = byDay.get(t);
    // The rolling value at the end of that day (the last point up to then).
    const end = new Date(t);
    end.setDate(end.getDate() + 1);
    let rr = null;
    for (const r of rl) if (r.t < end.getTime()) rr = r;
    hov.setAttribute('x', sx(i));
    hov.style.opacity = 1;
    if (rr && dayStart(rr.t) === t) {
      hl.setAttribute('cx', xt(rr.t));
      hl.setAttribute('cy', y(rr.wn8));
      hl.style.opacity = 1;
    } else hl.style.opacity = 0;
    tip.innerHTML =
      `<div class="t">${dayLabel(t)}</div>` +
      (d
        ? `<div class="r"><span>WN8 за день</span><span>${val(d.wn8)}</span></div>` +
          `<div class="r"><span>Боїв</span><b>${fmtBattles(d.battles)}</b></div>` +
          (d.wr != null ? `<div class="r"><span>Вінрейт</span><b>${fmtPct(d.wr)}</b></div>` : '') +
          (d.dmg != null ? `<div class="r"><span>Сер. урон</span><b>${fmt0(d.dmg)}</b></div>` : '')
        : '<div class="r"><span>Боїв не було</span></div>') +
      (rr ? `<div class="r sep"><span>Ковзний WN8</span><span>${val(rr.wn8)}</span></div>` : '') +
      (onPick && d ? `<div class="hint">${touch ? 'Торкніться ще раз' : 'Натисніть'}, щоб відкрити цей день</div>` : '');
    shown = t;
    const cx = ((sx(i) + sw / 2) / W) * box.width;
    const tw = tip.offsetWidth || 200;
    tip.style.left = `${Math.min(box.width - tw, Math.max(0, cx + (cx > box.width / 2 ? -tw - 16 : 16)))}px`;
    tip.style.top = `${(PD.t / H) * box.height}px`;
    tip.classList.add('on');
  };
  const leave = () => {
    shown = null;
    tip.classList.remove('on');
    hov.style.opacity = 0;
    hl.style.opacity = 0;
  };
  wrap.addEventListener('pointermove', (e) => {
    touch = e.pointerType !== 'mouse';
    move(e.clientX);
  });
  wrap.addEventListener('pointerdown', (e) => {
    const before = shown;
    touch = e.pointerType !== 'mouse';
    move(e.clientX);
    if (!onPick || !byDay.has(shown)) return;
    // Mouse: a click opens the day. Touch: the first tap shows the tooltip, a second tap on the same day opens it.
    if (!touch || before === shown) onPick(shown);
  });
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
