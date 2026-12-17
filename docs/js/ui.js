// Small UI helpers: formatting, sortable tables, WN8 badges, SVG chart.
import { WN8_SCALE, wn8Band } from './wn8.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const nf0 = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf2 = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmt0 = (v) => (v == null || !Number.isFinite(v) ? '—' : nf0.format(v));
export const fmt1 = (v) => (v == null || !Number.isFinite(v) ? '—' : nf1.format(v));
export const fmt2 = (v) => (v == null || !Number.isFinite(v) ? '—' : nf2.format(v));
export const pct = (a, b) => (b > 0 ? (100 * a) / b : null);
export const fmtPct = (v) => (v == null ? '—' : `${nf1.format(v)}%`);
export const per = (a, b) => (b > 0 ? a / b : null);

export function fmtBattles(b) {
  if (b == null) return '—';
  const r = Math.round(b);
  return Math.abs(b - r) < 0.05 ? nf0.format(r) : nf1.format(b);
}

const dtf = new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const dtfFull = new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const df = new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: '2-digit' });
export const fmtTime = (ts) => (ts ? dtf.format(new Date(ts * 1000)) : '—');
export const fmtTimeFull = (ts) => (ts ? dtfFull.format(new Date(ts * 1000)) : '—');
export const fmtDay = (ms) => df.format(new Date(ms));

export function ago(ts) {
  if (!ts) return '—';
  const s = Math.max(0, Math.round(Date.now() / 1000 - ts));
  if (s < 60) return `${s} с тому`;
  if (s < 3600) return `${Math.round(s / 60)} хв тому`;
  if (s < 86400) return `${Math.round(s / 3600)} год тому`;
  return `${Math.round(s / 86400)} д тому`;
}

export function wn8Html(v, title = '') {
  const b = wn8Band(v);
  if (!b) return `<span class="wn8 none" title="${esc(title || 'Немає expected values')}">—</span>`;
  return `<span class="wn8" style="background:${b.color}" title="${esc(title || b.label)}">${fmt0(v)}</span>`;
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
const CLASS = { lightTank: 'ЛТ', mediumTank: 'СТ', heavyTank: 'ТТ', 'AT-SPG': 'ПТ', SPG: 'САУ' };
export const tierRoman = (t) => ROMAN[t] || '';
export const className = (c) => CLASS[c] || '';

export function tankHtml(veh, id) {
  const v = veh[id];
  if (!v) return `<span class="muted">Танк #${esc(id)}</span>`;
  return `<span class="tier">${tierRoman(v.t)}</span>${esc(v.n)} <span class="muted small">${className(v.c)}</span>`;
}

/**
 * Sortable table.
 * columns: [{ key, label, sort?: row => value, html: row => string, cls?, title?, hideSm? }]
 */
export function sortableTable(container, columns, rows, { sortKey, asc = false, empty = 'Немає даних' } = {}) {
  let key = sortKey;
  let dir = asc;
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
        return `<th class="${cls}" data-k="${c.key}" ${c.title ? `title="${esc(c.title)}"` : ''}>${c.label}</th>`;
      })
      .join('');
    const body = sorted.length
      ? sorted.map((r) => `<tr>${columns.map((c) => `<td class="${c.cls || ''} ${c.hideSm ? 'hide-sm' : ''}">${c.html(r)}</td>`).join('')}</tr>`).join('')
      : `<tr><td colspan="${columns.length}" class="muted">${empty}</td></tr>`;
    container.innerHTML = `<div class="tw"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
    container.querySelectorAll('th.sort').forEach((th) =>
      th.addEventListener('click', () => {
        const k = th.dataset.k;
        if (k === key) dir = !dir;
        else {
          key = k;
          dir = false;
        }
        render();
      }),
    );
  }
  render();
}

/**
 * WN8 over time: daily points (coloured, size ~ battles) + rolling line.
 * daily: [{ t (ms), wn8, battles }], rolling: [{ t (ms), wn8 }]
 */
export function wn8Chart(daily, rolling, rollingLabel) {
  const W = 900;
  const H = 280;
  const P = { l: 44, r: 12, t: 12, b: 26 };
  const pts = [...daily.filter((d) => d.wn8 != null), ...rolling.filter((r) => r.wn8 != null)];
  if (!pts.length) return '<p class="muted">Ще немає записаних боїв для графіка.</p>';
  let t0 = Math.min(...pts.map((p) => p.t));
  let t1 = Math.max(...pts.map((p) => p.t));
  if (t1 - t0 < 86400000) {
    t0 -= 43200000;
    t1 += 43200000;
  }
  const vmax = Math.max(1000, ...pts.map((p) => p.wn8)) * 1.08;
  const x = (t) => P.l + ((t - t0) / (t1 - t0)) * (W - P.l - P.r);
  const y = (v) => H - P.b - (Math.min(v, vmax) / vmax) * (H - P.t - P.b);

  let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Графік WN8">`;
  // Colour bands (faint)
  for (let i = 0; i < WN8_SCALE.length; i++) {
    const lo = Math.max(0, WN8_SCALE[i].min);
    const hi = i + 1 < WN8_SCALE.length ? WN8_SCALE[i + 1].min : vmax;
    if (lo >= vmax) break;
    s += `<rect x="${P.l}" y="${y(Math.min(hi, vmax))}" width="${W - P.l - P.r}" height="${y(lo) - y(Math.min(hi, vmax))}" fill="${WN8_SCALE[i].color}" opacity="0.10"/>`;
  }
  // Y grid
  const step = vmax > 3000 ? 1000 : 500;
  for (let v = 0; v <= vmax; v += step) {
    s += `<line class="grid" x1="${P.l}" x2="${W - P.r}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${P.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  }
  // X labels
  const days = (t1 - t0) / 86400000;
  const n = Math.min(8, Math.max(2, Math.floor(days)));
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    s += `<text class="axis" x="${x(t)}" y="${H - 8}" text-anchor="middle">${fmtDay(t)}</text>`;
  }
  // Rolling line
  const rl = rolling.filter((r) => r.wn8 != null);
  if (rl.length > 1) s += `<polyline class="roll" points="${rl.map((r) => `${x(r.t).toFixed(1)},${y(r.wn8).toFixed(1)}`).join(' ')}"><title>${esc(rollingLabel)}</title></polyline>`;
  // Daily points
  const maxB = Math.max(1, ...daily.map((d) => d.battles));
  for (const d of daily) {
    if (d.wn8 == null) continue;
    const r = 3 + 6 * Math.sqrt(d.battles / maxB);
    const b = wn8Band(d.wn8);
    s += `<circle cx="${x(d.t)}" cy="${y(d.wn8)}" r="${r.toFixed(1)}" fill="${b.color}" stroke="#fff" stroke-width="1"><title>${fmtDay(d.t)}: WN8 ${fmt0(d.wn8)}, боїв ${fmtBattles(d.battles)}</title></circle>`;
  }
  s += '</svg>';
  s += `<div class="legend"><span><i style="background:#ccb800;border-radius:50%"></i>WN8 за день (розмір — кількість боїв)</span><span><i style="background:var(--accent);height:3px"></i>${esc(rollingLabel)}</span></div>`;
  return s;
}

export function scaleLegend() {
  return `<div class="legend">${WN8_SCALE.map((b, i) => `<span><i style="background:${b.color}"></i>${i ? b.min : '0'}+ ${b.label}</span>`).join('')}</div>`;
}
