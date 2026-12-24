(() => {
  // docs/js/wn8.js?v=my1gsuyz
  var WN8_SCALE = [
    { min: -Infinity, color: "#000000", label: "Дуже погано" },
    { min: 300, color: "#cd3333", label: "Погано" },
    { min: 600, color: "#d77900", label: "Нижче середнього" },
    { min: 900, color: "#d7b600", label: "Середньо" },
    { min: 1250, color: "#6d9521", label: "Добре" },
    { min: 1600, color: "#4c762e", label: "Дуже добре" },
    { min: 1900, color: "#4a92b7", label: "Відмінно" },
    { min: 2350, color: "#83579d", label: "Унікум" },
    { min: 2900, color: "#5a3175", label: "Супер-унікум" }
  ];
  function wn8Band(v) {
    if (v == null || !Number.isFinite(v)) return null;
    let band = WN8_SCALE[0];
    for (const b of WN8_SCALE) if (v >= b.min) band = b;
    return band;
  }

  // docs/js/ui.js
  var esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  var nf0 = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 });
  var nf1 = new Intl.NumberFormat("uk-UA", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var nf2 = new Intl.NumberFormat("uk-UA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var fmt0 = (v) => v == null || !Number.isFinite(v) ? "—" : nf0.format(v);
  var fmt1 = (v) => v == null || !Number.isFinite(v) ? "—" : nf1.format(v);
  var fmt2 = (v) => v == null || !Number.isFinite(v) ? "—" : nf2.format(v);
  var pct = (a, b) => b > 0 ? 100 * a / b : null;
  var fmtPct = (v) => v == null || !Number.isFinite(v) ? "—" : `${nf1.format(v)}%`;
  var per = (a, b) => b > 0 ? a / b : null;
  function fmtBattles(b) {
    if (b == null || !Number.isFinite(b)) return "—";
    const r = Math.round(b);
    return Math.abs(b - r) < 0.05 ? nf0.format(r) : nf1.format(b);
  }
  var dtf = new Intl.DateTimeFormat("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  var dtfFull = new Intl.DateTimeFormat("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  var dfDate = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", year: "numeric" });
  var df = new Intl.DateTimeFormat("uk-UA", { day: "2-digit", month: "2-digit" });
  var dfDay = new Intl.DateTimeFormat("uk-UA", { weekday: "short", day: "numeric", month: "long" });
  var tf = new Intl.DateTimeFormat("uk-UA", { hour: "2-digit", minute: "2-digit" });
  var fmtDay = (ms) => df.format(new Date(ms));
  function dayLabel(ms) {
    const today = /* @__PURE__ */ new Date();
    today.setHours(0, 0, 0, 0);
    const diff = Math.round((today.getTime() - ms) / 864e5);
    if (diff === 0) return "Сьогодні";
    if (diff === 1) return "Вчора";
    return dfDay.format(new Date(ms));
  }
  var P = {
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
    puzzle: '<path d="M10 3h4v2.5a1.5 1.5 0 0 0 3 0V3h4v7h-2.5a1.5 1.5 0 0 0 0 3H21v8h-7v-2.5a1.5 1.5 0 0 0-3 0V21H3v-8h2.5a1.5 1.5 0 0 0 0-3H3V3h7z"/>'
  };
  var icon = (name, cls = "") => `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ""}</svg>`;
  var CLS_GLYPH = {
    lightTank: '<path d="M6 1l5 5-5 5-5-5z" fill="none" stroke="currentColor" stroke-width="1.6"/>',
    mediumTank: '<path d="M6 1l5 5-5 5-5-5z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="6" cy="6" r="1.6" fill="currentColor"/>',
    heavyTank: '<path d="M6 1l5 5-5 5-5-5z" fill="currentColor"/>',
    "AT-SPG": '<path d="M1.5 2h9L6 10.5z" fill="currentColor"/>',
    SPG: '<rect x="2" y="2" width="8" height="8" rx="1" fill="currentColor"/>'
  };
  var FMT = { 0: fmt0, 1: fmt1, 2: fmt2, p: fmtPct, b: fmtBattles };
  var reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var ease = "cubic-bezier(.22, 1, .36, 1)";
  var appear = [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }];
  function play(element, frames, duration = 280, delay = 0) {
    if (element && !reduced()) element.animate(frames, { duration, delay, easing: ease, fill: "backwards" });
  }
  var num = (v, f = "0") => v == null || !Number.isFinite(v) ? "—" : `<span data-cv="${v}" data-cf="${f}">${FMT[f](v)}</span>`;
  function countUp(root, dur = 900) {
    if (reduced()) return;
    const items = [...root.querySelectorAll("[data-cv]")].map((el) => ({ el, v: Number(el.dataset.cv), f: FMT[el.dataset.cf] || fmt0 })).filter((i) => Number.isFinite(i.v));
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
  var segment = (name, label, items, active) => `<div class="me-seg" role="group" aria-label="${esc(label)}">${items.map(([value, text]) => `<button type="button" data-${name}="${esc(value)}" class="${String(active) === String(value) ? "on" : ""}" aria-pressed="${String(active) === String(value)}">${esc(text)}</button>`).join("")}</div>`;
  var emptyHtml = (name, title, text, action = "") => `<div class="me-empty">${icon(name)}<b>${esc(title)}</b><p>${esc(text)}</p>${action}</div>`;
  var changes = [nf0, new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 1 }), new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 })];
  function changeHtml(change, digits, unit = "") {
    if (Math.abs(change) < 10 ** -digits / 2) return `<span class="dl flat">±0${unit}</span>`;
    return `<span class="dl ${change > 0 ? "up" : "down"}">${change > 0 ? "▲" : "▼"} ${changes[digits].format(Math.abs(change))}${unit}</span>`;
  }
  function wn8Html(v, title = "", cls = "") {
    const b = wn8Band(v);
    if (!b) return `<span class="wn8 none ${cls}" title="${esc(title || "Для цього танка WN8 не рахується")}">—</span>`;
    return `<span class="wn8 ${cls}" style="--c:${b.color}" title="${esc(title || b.label)}">${num(v)}</span>`;
  }
  function bandInfo(v) {
    const b = wn8Band(v);
    if (!b) return null;
    const i = WN8_SCALE.indexOf(b);
    const next = WN8_SCALE[i + 1] || null;
    const lo = Math.max(0, b.min);
    const progress2 = next ? Math.min(1, Math.max(0, (v - lo) / (next.min - lo))) : 1;
    return { ...b, next, progress: progress2, toNext: next ? Math.ceil(next.min - v) : 0 };
  }
  var accentFor = (v) => {
    const b = wn8Band(v);
    return !b ? "#3a4250" : b.min === -Infinity ? "#6b7280" : b.color;
  };
  function wn8Ring(v, caption = "WN8") {
    const bi = bandInfo(v);
    const R = 62;
    const len = 2 * Math.PI * R;
    const frac = bi ? Math.min(1, Math.max(0.02, v / 3500)) : 0;
    const c = accentFor(v);
    return `<div class="ring" style="--c:${c}">
    <svg viewBox="0 0 150 150" aria-hidden="true">
      <circle class="track" cx="75" cy="75" r="${R}"/>
      ${bi ? `<circle class="val" cx="75" cy="75" r="${R}" style="--len:${len.toFixed(1)};stroke-dasharray:${len.toFixed(1)};stroke-dashoffset:${(len * (1 - frac)).toFixed(1)}"/>` : ""}
    </svg>
    <div class="center"><b>${bi ? num(v) : "—"}</b><span>${esc(caption)}</span>${bi ? `<i>${esc(bi.label)}</i>` : ""}</div>
  </div>`;
  }
  var ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
  var CLASS = { lightTank: "Легкий танк", mediumTank: "Середній танк", heavyTank: "Важкий танк", "AT-SPG": "ПТ-САУ", SPG: "САУ" };
  var tierRoman = (t) => ROMAN[t] || "";
  var className = (c) => CLASS[c] || "";
  var classGlyph = (c) => `<svg viewBox="0 0 12 12" aria-hidden="true">${CLS_GLYPH[c] || ""}</svg>`;
  function vehKind(v) {
    if (!v) return null;
    if (v.k === "c") return { label: "колекційний", cls: "coll" };
    if (v.k === "r") return { label: "колекційний", cls: "coll", extra: "нагорода ЛБЗ" };
    if (v.p) return { label: "преміум", cls: "prem" };
    return null;
  }
  function tankHtml(veh, id, link = true) {
    const v = veh[id];
    const tag = link ? "a" : "span";
    const href = link ? ` href="#/tank/${esc(id)}"` : "";
    if (!v) return `<${tag} class="tank"${href}><span class="tier-b">?</span><span class="muted">Танк #${esc(id)}</span></${tag}>`;
    const k = vehKind(v);
    return `<${tag} class="tank"${href} title="${esc(v.fn || v.n)} · ${esc(className(v.c))}${k ? ` · ${k.label}` : ""}${k?.extra ? ` · ${k.extra}` : ""}"><span class="tier-b">${tierRoman(v.t)}</span><span class="cls">${classGlyph(v.c)}</span><span class="tn ${k?.cls || ""}">${esc(v.n)}</span></${tag}>`;
  }
  function renderWn8Chart(el, daily, rolling, rollingLabel, onPick = null, selected = null, { height = 300 } = {}) {
    const W = 900;
    const H = height;
    const PD = { l: 52, r: 16, t: 16, b: 30 };
    const dl = daily.filter((d) => d.wn8 != null);
    const rl = rolling.filter((r) => r.wn8 != null);
    if (!dl.length && !rl.length) {
      el.innerHTML = `<div class="empty-state">${icon("chart")}<b>Ще немає даних для графіка</b>Зіграйте кілька випадкових боїв — вони з’являться тут.</div>`;
      return;
    }
    const dayStart = (t) => new Date(t).setHours(0, 0, 0, 0);
    const first = dayStart(Math.min(...[...dl, ...rl].map((p) => p.t)));
    const last = Math.max(dayStart(Date.now()), dayStart(Math.max(...[...dl, ...rl].map((p) => p.t))));
    const days = [];
    for (let d = new Date(first); d.getTime() <= last; d.setDate(d.getDate() + 1)) days.push(d.getTime());
    const slot = new Map(days.map((t, i) => [t, i]));
    const byDay = new Map(dl.map((d) => [dayStart(d.t), d]));
    const vmax = Math.max(1e3, ...dl.map((d) => d.wn8), ...rl.map((r) => r.wn8)) * 1.1;
    const sw = (W - PD.l - PD.r) / days.length;
    const sx = (i) => PD.l + i * sw;
    const xt = (t) => {
      const ds = dayStart(t);
      const i = slot.get(ds) ?? 0;
      const next = new Date(ds);
      next.setDate(next.getDate() + 1);
      return sx(i) + (t - ds) / (next.getTime() - ds) * sw;
    };
    const y = (v) => H - PD.b - Math.min(Math.max(v, 0), vmax) / vmax * (H - PD.t - PD.b);
    const base = H - PD.b;
    let s = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Графік WN8 по днях">`;
    const step = vmax > 3e3 ? 1e3 : 500;
    for (let v = 0; v <= vmax; v += step) {
      s += `<line class="grid" x1="${PD.l}" x2="${W - PD.r}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${PD.l - 12}" y="${y(v) + 4}" text-anchor="end">${fmt0(v)}</text>`;
    }
    for (let i = 0; i < WN8_SCALE.length; i++) {
      const lo = Math.max(0, WN8_SCALE[i].min);
      if (lo >= vmax) break;
      const hi = Math.min(i + 1 < WN8_SCALE.length ? WN8_SCALE[i + 1].min : vmax, vmax);
      s += `<rect x="${PD.l - 5}" y="${y(hi)}" width="3" height="${y(lo) - y(hi)}" fill="${WN8_SCALE[i].color}"><title>${esc(WN8_SCALE[i].label)}</title></rect>`;
    }
    const every = Math.ceil(days.length / 10);
    days.forEach((t, i) => {
      if ((days.length - 1 - i) % every) return;
      s += `<text class="axis" x="${sx(i) + sw / 2}" y="${H - 9}" text-anchor="middle">${fmtDay(t)}</text>`;
    });
    s += `<rect class="hov" x="0" y="${PD.t}" width="${sw}" height="${base - PD.t}" rx="6"/>`;
    const selI = selected != null ? slot.get(dayStart(selected)) : void 0;
    if (selI !== void 0) s += `<rect class="sel" x="${sx(selI) + 1}" y="${PD.t}" width="${sw - 2}" height="${base - PD.t}" rx="6"/>`;
    const gap = Math.min(sw * 0.22, 14);
    const bw = Math.min(64, Math.max(1.5, sw - gap));
    const bx = (i) => sx(i) + (sw - bw) / 2;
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
    if (rl.length > 1) {
      const line = rl.map((r) => `${xt(r.t).toFixed(1)},${y(r.wn8).toFixed(1)}`).join(" ");
      s += `<polyline class="roll" pathLength="1" points="${line}"/>`;
    }
    s += `<circle class="hl" r="5.5" fill="#f2c25e" stroke="#0e1015" stroke-width="2"/>`;
    s += "</svg>";
    el.innerHTML = `<div class="chart-wrap${onPick ? " pickable" : ""}">${s}<div class="tip"></div></div>
    <div class="legend"><span><i style="background:linear-gradient(90deg,#d7b600,#4a92b7,#83579d)"></i>Стовпчик — WN8 за день, колір за шкалою WN8${label ? ", число — кількість боїв" : ""}</span>${rl.length > 1 ? `<span><i style="background:var(--gold);height:3px;border-radius:2px"></i>Лінія — ${esc(rollingLabel)}</span>` : ""}</div>`;
    const svg = el.querySelector("svg");
    const tip = el.querySelector(".tip");
    const hov = svg.querySelector(".hov");
    const hl = svg.querySelector(".hl");
    const wrap = el.querySelector(".chart-wrap");
    const val = (v) => {
      const b = wn8Band(v);
      return b ? `<b class="tv" style="--c:${b.color}">${fmt0(v)}</b><span class="tb">${esc(b.label)}</span>` : "<b>—</b>";
    };
    let shown = null;
    let touch = false;
    const move = (clientX) => {
      const box = svg.getBoundingClientRect();
      const px = (clientX - box.left) / box.width * W;
      const i = Math.min(days.length - 1, Math.max(0, Math.floor((px - PD.l) / sw)));
      const t = days[i];
      const d = byDay.get(t);
      const end = new Date(t);
      end.setDate(end.getDate() + 1);
      let rr = null;
      for (const r of rl) if (r.t < end.getTime()) rr = r;
      hov.setAttribute("x", sx(i));
      hov.style.opacity = 1;
      if (rr && dayStart(rr.t) === t) {
        hl.setAttribute("cx", xt(rr.t));
        hl.setAttribute("cy", y(rr.wn8));
        hl.style.opacity = 1;
      } else hl.style.opacity = 0;
      tip.innerHTML = `<div class="t">${dayLabel(t)}</div>` + (d ? `<div class="r"><span>WN8 за день</span><span>${val(d.wn8)}</span></div><div class="r"><span>Боїв</span><b>${fmtBattles(d.battles)}</b></div>` + (d.wr != null ? `<div class="r"><span>Вінрейт</span><b>${fmtPct(d.wr)}</b></div>` : "") + (d.dmg != null ? `<div class="r"><span>Сер. урон</span><b>${fmt0(d.dmg)}</b></div>` : "") : '<div class="r"><span>Боїв не було</span></div>') + (rr ? `<div class="r sep"><span>Ковзний WN8</span><span>${val(rr.wn8)}</span></div>` : "") + (onPick && d ? `<div class="hint">${touch ? "Торкніться ще раз" : "Натисніть"}, щоб відкрити цей день</div>` : "");
      shown = t;
      const cx = (sx(i) + sw / 2) / W * box.width;
      const tw = tip.offsetWidth || 200;
      tip.style.left = `${Math.min(box.width - tw, Math.max(0, cx + (cx > box.width / 2 ? -tw - 16 : 16)))}px`;
      tip.style.top = `${PD.t / H * box.height}px`;
      tip.classList.add("on");
    };
    const leave = () => {
      shown = null;
      tip.classList.remove("on");
      hov.style.opacity = 0;
      hl.style.opacity = 0;
    };
    wrap.addEventListener("pointermove", (e) => {
      touch = e.pointerType !== "mouse";
      move(e.clientX);
    });
    wrap.addEventListener("pointerdown", (e) => {
      const before = shown;
      touch = e.pointerType !== "mouse";
      move(e.clientX);
      if (!onPick || !byDay.has(shown)) return;
      if (!touch || before === shown) onPick(shown);
    });
    wrap.addEventListener("pointerleave", leave);
  }

  // docs/js/config.js?v=my1gsuyz
  var CONFIG = {
    // Cloudflare Worker URL (no trailing slash).
    // For local testing: localStorage.setItem('api_base', 'http://127.0.0.1:8787')
    API_BASE: localStorage.getItem("api_base") || "https://wn8-tracker.koshyk-connector.workers.dev",
    // Wargaming application_id for browser requests (separate from the backend one).
    WG_APP_ID: "6ade12a6f50d9884af317a0ec3379806",
    WG_API: "https://api.worldoftanks.eu/wot",
    REPO_URL: "https://github.com/asdevius-ai/tankpulse"
  };

  // docs/js/ui.js?v=my1gsuyz
  var esc2 = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  var nf02 = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 });
  var nf12 = new Intl.NumberFormat("uk-UA", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var nf22 = new Intl.NumberFormat("uk-UA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var fmt02 = (v) => v == null || !Number.isFinite(v) ? "—" : nf02.format(v);
  var dtf2 = new Intl.DateTimeFormat("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  var dtfFull2 = new Intl.DateTimeFormat("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  var dfDate2 = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", year: "numeric" });
  var df2 = new Intl.DateTimeFormat("uk-UA", { day: "2-digit", month: "2-digit" });
  var dfDay2 = new Intl.DateTimeFormat("uk-UA", { weekday: "short", day: "numeric", month: "long" });
  var tf2 = new Intl.DateTimeFormat("uk-UA", { hour: "2-digit", minute: "2-digit" });
  var P2 = {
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
    puzzle: '<path d="M10 3h4v2.5a1.5 1.5 0 0 0 3 0V3h4v7h-2.5a1.5 1.5 0 0 0 0 3H21v8h-7v-2.5a1.5 1.5 0 0 0-3 0V21H3v-8h2.5a1.5 1.5 0 0 0 0-3H3V3h7z"/>'
  };
  var icon2 = (name, cls = "") => `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P2[name] || ""}</svg>`;
  var emptyHtml2 = (name, title, text, action = "") => `<div class="me-empty">${icon2(name)}<b>${esc2(title)}</b><p>${esc2(text)}</p>${action}</div>`;
  var changes2 = [nf02, new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 1 }), new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 })];

  // docs/js/auth.js?v=my1gsuyz
  var accountChanges = new BroadcastChannel("tankpulse-account-change");
  var INVITE_LIFE = 30 * 6e4;
  var lastRefresh = Date.now();

  // docs/js/friends.js
  function loading(text) {
    return `<div class="me-loading" role="status"><span class="sr-only">${text}</span>${'<div class="sk" aria-hidden="true"></div>'.repeat(3)}</div>`;
  }
  function failure(title, retry = "") {
    return `<div class="me-error">${icon2("alert")}<div><p role="alert">${title}</p>${retry ? `<button class="btn sm" type="button" data-friends-retry="${retry}">${icon2("refresh")}Спробувати ще раз</button>` : ""}</div></div>`;
  }
  var nextTab = (key, index, count) => ({
    ArrowLeft: (index + count - 1) % count,
    ArrowRight: (index + 1) % count,
    Home: 0,
    End: count - 1
  })[key];

  // docs/js/ratings.js?v=my1gsuyz
  var noteHtml = (name, html) => `<p class="me-note">${icon2(name)}<span>${html}</span></p>`;
  var basis = noteHtml("chart", "Враховано підтверджені бої основного акаунта, які записав TankPulse, також до прив’язки. 7 і 30 днів рахуються цілими добами за UTC, тому числа можуть трохи відрізнятися від вкладки «Статистика».");
  var LINK = `<div class="me-panel" data-ratings-top="link"><div class="me-sec"><h2>Вас ще немає в рейтингу</h2><a class="btn gold" href="#/me/games">${icon2("link")}Прив’язати WG-акаунт</a></div>
  <p class="muted">Місце рахується за боями основного WG-акаунта.</p></div>`;

  // docs/js/history.js
  var timeShort = new Intl.DateTimeFormat("uk-UA", { hour: "2-digit", minute: "2-digit" });
  var dayLong = new Intl.DateTimeFormat("uk-UA", { weekday: "short", day: "numeric", month: "short" });
  var forms = new Intl.PluralRules("uk");
  var battlesText = (n) => `${fmt02(n)} ${{ one: "бій", few: "бої" }[forms.select(n)] ?? "боїв"}`;
  function resultHtml(b) {
    if (b.battles > 1) return `<span class="res multi">${battlesText(b.battles)} разом · ${fmt02(b.wins)}П / ${fmt02(b.losses)}Н</span>`;
    if (b.wins) return '<span class="res win">Перемога</span>';
    return b.losses ? '<span class="res loss">Поразка</span>' : '<span class="res draw">Нічия</span>';
  }
  var NOTHING = emptyHtml2("list", "Боїв для показу немає", "Друг ще не відкрив історію або поки не має записаних боїв");
  var NO_MATCH = emptyHtml2("search", "Боїв за цими умовами немає.", "Змініть або скиньте фільтри.", '<button type="button" class="btn" data-reset>Скинути фільтри</button>');

  // design/phase-09/src.js
  var DAY = 864e5;
  var WEEK = 7 * DAY;
  var NOW = Date.UTC(2026, 11, 24, 12);
  var monday = (ms) => {
    const d = Math.floor(ms / DAY) * DAY;
    return d - (new Date(d).getUTCDay() + 6) % 7 * DAY;
  };
  var THIS_WEEK = monday(NOW);
  var LINKED = Date.UTC(2026, 8, 20);
  var xpOf = (s) => Math.floor((1e3 * s.battles + 500 * s.wins + s.gameXp) / 10);
  var levelStart = (level) => 500 * level * (level - 1);
  var levelOf = (xp) => Math.floor((1 + Math.sqrt(1 + xp / 125)) / 2);
  var BADGES = [
    ["battles", "Бойовий шлях", "боїв", "battles", [10, 100, 500, 2e3, 5e3, 15e3]],
    ["wins", "Переможець", "перемог", "trophy", [5, 50, 250, 1e3, 2500, 7500]],
    ["damage", "Важкий калібр", "шкоди", "flame", [1e4, 1e5, 5e5, 25e5, 75e5, 2e7]],
    ["frags", "Мисливець", "фрагів", "cross", [10, 100, 500, 2e3, 5e3, 15e3]],
    ["spotted", "Розвідник", "засвічених танків", "eye", [10, 100, 500, 2500, 7500, 2e4]],
    ["survived", "Живучість", "боїв, у яких вижили", "heart", [5, 30, 150, 600, 1500, 5e3]],
    ["def", "Захисник бази", "очок захисту", "shield", [50, 500, 2500, 1e4, 25e3, 75e3]]
  ];
  var SUMS = ["battles", "wins", "damage", "frags", "spotted", "survived", "def", "gameXp"];
  var BEST = [["damage", "Шкода"], ["frags", "Фраги"], ["spotted", "Засвіт"], ["xp", "Досвід"]];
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
  var VEH = {
    1: { n: "T-54", t: 9, c: "mediumTank" },
    2: { n: "IS-3", t: 8, c: "heavyTank" },
    3: { n: "Leopard 1", t: 10, c: "mediumTank" },
    4: { n: "ELC EVEN 90", t: 8, c: "lightTank" },
    5: { n: "Strv 103B", t: 10, c: "AT-SPG" },
    6: { n: "Progetto 65", t: 10, c: "mediumTank" }
  };
  function random(seed) {
    let s = seed;
    return () => {
      s = s * 48271 % 2147483647;
      return s / 2147483647;
    };
  }
  function synthetic(seed, count, pace, quiet = 0.1) {
    const r = random(seed);
    const around = (v, spread = 0.25) => Math.round(v * (1 - spread + 2 * spread * r()));
    return Array.from({ length: count }, (_, i) => {
      const week = THIS_WEEK - (count - 1 - i) * WEEK;
      const battles = i && i < count - 2 && r() < quiet ? 0 : Math.max(1, around(pace, 0.5));
      const w = {
        week,
        battles,
        wins: Math.min(battles, around(battles * 0.52, 0.2)),
        damage: around(battles * 1650),
        frags: around(battles * 0.95),
        spotted: around(battles * 1.15),
        survived: Math.min(battles, around(battles * 0.3)),
        def: around(battles * 0.9, 0.6),
        gameXp: around(battles * 760)
      };
      const top = (sum, typical, low, high) => ({ value: Math.min(sum, around((low + (high - low) * r() ** 3) * typical, 0)), tank_id: 1 + Math.floor(r() * 6) });
      w.best = battles ? {
        damage: top(w.damage, 1650, 1.8, 4.2),
        frags: top(w.frags, 1, 2, 7),
        spotted: top(w.spotted, 1, 2, 8),
        xp: top(w.gameXp, 760, 1.5, 2.9)
      } : null;
      return w;
    });
  }
  var ACCOUNTS = [
    { account_id: 501, nickname: "TarasTank", is_primary: true, weeks: synthetic(7, 46, 45) },
    { account_id: 502, nickname: "Taras_alt", is_primary: false, weeks: synthetic(11, 14, 9, 0.3) }
  ];
  var NEWCOMER = [{
    week: THIS_WEEK,
    battles: 3,
    wins: 2,
    damage: 4120,
    frags: 2,
    spotted: 3,
    survived: 1,
    def: 12,
    gameXp: 2310,
    best: { damage: { value: 2140, tank_id: 2 }, frags: { value: 1, tank_id: 2 }, spotted: { value: 2, tank_id: 4 }, xp: { value: 1020, tank_id: 2 } }
  }];
  var HUGE = synthetic(5, 220, 520, 0);
  var ANNA = synthetic(23, 30, 21);
  var app = document.getElementById("app");
  var state = { demo: "", level: { achievements: "private" }, tab: "rewards" };
  var parts = () => location.hash.replace(/^#\/?/, "").split("/");
  var where = () => {
    const [, section = "overview", id] = parts();
    return { section: section === "friends" && id ? "friend" : section, game: ACCOUNTS.find((a) => String(a.account_id) === id) || ACCOUNTS[0] };
  };
  var weeksOf = (game) => ({ new: NEWCOMER, big: HUGE, nobattles: [] })[state.demo] ?? game.weeks;
  var dayMonth = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", timeZone: "UTC" });
  var dayShort = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "short", timeZone: "UTC" });
  var weekLabel = (start) => {
    const end = start + 6 * DAY;
    const a = new Date(start), b = new Date(end);
    const year = b.getUTCFullYear() === new Date(NOW).getUTCFullYear() ? "" : ` ${b.getUTCFullYear()} р.`;
    return `тиждень ${a.getUTCMonth() === b.getUTCMonth() ? `${a.getUTCDate()}–${dayMonth.format(end)}` : `${dayMonth.format(start)} – ${dayMonth.format(end)}`}${year}`;
  };
  var isNew = (week) => week >= THIS_WEEK - WEEK;
  var NEW = '<span class="tag gold">Нове</span>';
  var note = (name, html) => `<p class="me-note">${icon(name)}<span>${html}</span></p>`;
  var bar = (share) => `<div class="bar" style="--c:var(--gold)"><i style="--w:${Math.max(0, Math.min(100, share * 100)).toFixed(1)}%"></i></div>`;
  var nameOf = (code) => BADGES.find(([c]) => c === code);
  function levelRing(level, share) {
    const len = 2 * Math.PI * 62;
    return `<div class="ring" style="--c:var(--gold)"><svg viewBox="0 0 150 150" aria-hidden="true"><circle class="track" cx="75" cy="75" r="62"/>
    <circle class="val" cx="75" cy="75" r="62" style="--len:${len.toFixed(1)};stroke-dasharray:${len.toFixed(1)};stroke-dashoffset:${(len * (1 - share)).toFixed(1)}"/></svg>
    <div class="center"><b>${num(level)}</b><span>рівень</span></div></div>`;
  }
  var levelShare = (p) => (p.xp - levelStart(p.level)) / (levelStart(p.level + 1) - levelStart(p.level));
  var toNext = (p) => `до рівня ${fmt0(p.level + 1)} ще ${fmt0(levelStart(p.level + 1) - p.xp)} XP`;
  function avatar2(name, size = "") {
    let hue = 0;
    for (const ch of name) hue = (hue * 31 + ch.codePointAt(0)) % 360;
    const words = name.split(/[\s_.-]+/u).filter(Boolean);
    const initials = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2);
    return `<span class="ava ${size}" style="--h:${hue}" aria-hidden="true">${esc(initials.toUpperCase())}</span>`;
  }
  var summed = (weeks) => Object.fromEntries(SUMS.map((k) => [k, weeks.reduce((n, w) => n + w[k], 0)]));
  var inDays = (weeks, from, to) => summed(weeks.filter((w) => w.week >= THIS_WEEK - to * DAY && w.week < THIS_WEEK - from * DAY));
  function progressCard(game) {
    if (state.demo === "hidden") return "";
    const p = progress(game.weeks);
    return `<section class="me-panel"><div class="me-sec"><h2>Прогрес</h2><a class="link-b pg-all" href="#/me/achievements/${game.account_id}">Усі нагороди ${icon("next")}</a></div>
    <div class="me-hero-txt"><div class="me-eyebrow">Рівень ${fmt0(p.level)}</div>${bar(levelShare(p))}<p class="muted small">${toNext(p)}</p></div></section>`;
  }
  function overview(game) {
    const now = inDays(game.weeks, -7, 28), before = inDays(game.weeks, 28, 63);
    const wn8 = game.account_id === 501 ? 1874 : 1213;
    const band = bandInfo(wn8);
    const kpi = (label, get, digits, unit, code) => {
      const change = get(now) != null && get(before) != null ? get(now) - get(before) : null;
      return `<div class="me-kpi"><div class="k">${label}</div><div class="v">${num(get(now), code)}</div>
      <div class="d">${change == null ? "<span>за період</span>" : `${changeHtml(change, digits, unit)} <span>до попер. періоду</span>`}</div></div>`;
    };
    const wn8Kpi = `<div class="me-kpi"><div class="k">WN8 за період</div><div class="v">${wn8Html(wn8 + 42, "", "sm")}</div><div class="d">${changeHtml(42, 0)} <span>до попер. періоду</span></div></div>`;
    const tanks = [[1, 0.34, 2140], [2, 0.23, 1785], [3, 0.18, 1930], [5, 0.13, 2410], [4, 0.08, 1460]].map(([tank, share, rating]) => [tank, Math.floor(now.battles * share), rating]);
    const last = Math.min(100, summed(game.weeks).battles);
    const recent = [[2, 1, 2840, 1960, "21:14"], [1, 0, 1310, 1120, "21:02"], [3, 1, 3975, 2710, "20:49"], [4, 1, 1105, 1540, "20:37"], [5, 0, 2260, 1680, "20:21"]];
    return `<div class="me-grid"><section class="me-panel me-hero">${wn8Ring(wn8, "Recent WN8")}<div class="me-hero-txt"><div class="me-eyebrow">Останні 100 боїв · ${fmt0(last)}</div>
      <div class="bar" style="--c:${accentFor(wn8)}"><i style="--w:${(band.progress * 100).toFixed(0)}%"></i></div><p class="muted small">до «${esc(band.next.label)}» ще ${fmt0(band.toNext)}</p>
      <div class="me-life"><div><span>WN8 за весь час (WG)</span><b>${wn8Html(1620, "", "sm")}</b></div><div><span>Бої (WG)</span><b>${fmt0(18240)}</b></div><div><span>Вінрейт (WG)</span><b>${fmtPct(50.8)}</b></div></div>
      <p class="muted small">Recent WN8 і показники поруч рахуються з історії, яку записав TankPulse. «Весь час»: публічні дані Wargaming.</p></div></section>
    <section class="me-panel"><div class="me-sec"><h2>Динаміка показників</h2>${segment("range", "Період", [[7, "7 днів"], [30, "30 днів"], [90, "90 днів"]], 30)}</div>
      <div class="me-kpis fade">${kpi("Бої", (r) => r.battles, 0, "", "0")}${kpi("Вінрейт", (r) => pct(r.wins, r.battles), 1, " п.п.", "p")}${kpi("Сер. шкода", (r) => per(r.damage, r.battles), 0, "", "0")}
      ${kpi("Фраги / бій", (r) => per(r.frags, r.battles), 2, "", "2")}${kpi("Засвіти / бій", (r) => per(r.spotted, r.battles), 2, "", "2")}${kpi("Виживання", (r) => pct(r.survived, r.battles), 1, " п.п.", "p")}${wn8Kpi}
      ${kpi("Сер. досвід", (r) => per(r.gameXp, r.battles), 0, "", "0")}</div></section></div>
    ${progressCard(game)}
    <section class="me-panel"><div class="me-sec"><h2>WN8 у часі</h2><span class="muted small">30 днів</span></div><div class="me-chart me-chart-wrap" data-chart></div></section>
    <section class="me-panel me-chart"><div class="me-sec"><h2>Бої за день</h2></div><div data-daily></div></section>
    <div class="me-two"><section class="me-panel"><div class="me-sec"><h2>Останні бої</h2><a class="link-b">Уся історія ${icon("next")}</a></div>
        <div class="me-rb"><div class="me-rb-row me-rb-head" aria-hidden="true"><span>Дата</span><span>Танк</span><span>Результат</span><span>Шкода</span><span>WN8</span></div>
        ${recent.map(([tank, won, damage, rating, time]) => `<a class="me-rb-row"><span class="me-rb-t">23 груд. ${time}</span>${tankHtml(VEH, tank, false)}
          <span class="me-rb-r">${resultHtml({ battles: 1, wins: won, losses: 1 - won })}</span><span class="num"><span class="sr-only">Шкода </span>${fmt0(damage)}</span>${wn8Html(rating, "", "sm")}</a>`).join("")}</div></section>
      <div class="me-stack"><section class="me-panel"><div class="me-sec"><h2>Найчастіші танки</h2><a class="link-b">Усі ${icon("next")}</a></div><div class="me-tl">
          ${tanks.map(([tank, battles, rating]) => `<div class="me-tl-row">${tankHtml(VEH, tank, false)}<span class="muted small num">${fmt0(battles)} боїв</span>${wn8Html(rating, "", "sm")}</div>`).join("")}</div></section>
        <section class="me-panel me-status"><div class="me-sec"><h2>Збір статистики</h2></div>
          <div class="me-status-row"><span class="tag good"><i class="dot-s"></i>Збір увімкнено</span><span class="muted small">Нові бої записуються автоматично.</span></div>
          <a class="btn sm">Керувати акаунтами</a></section></div></div>`;
  }
  function drawCharts(game) {
    const chart = app.querySelector("[data-chart]");
    if (!chart) return;
    const r = random(game.account_id);
    const series = [];
    const days = [];
    for (let ms = Math.floor(NOW / DAY) * DAY - 29 * DAY; ms <= NOW; ms += DAY) {
      const w = game.weeks.find((x) => x.week === monday(ms));
      const count = w ? Math.round(w.battles / (w.week === THIS_WEEK ? 4 : 7) * (0.4 + 1.2 * r())) : 0;
      days.push({ ms, count });
      if (count) series.push({ t: ms + DAY / 2, wn8: Math.round(1500 + 700 * r()), battles: count, wr: 40 + 20 * r(), dmg: 1300 + 700 * r() });
    }
    const rolling = series.map((s, i) => ({ t: s.t, wn8: Math.round(series.slice(Math.max(0, i - 6), i + 1).reduce((n, x) => n + x.wn8, 0) / Math.min(i + 1, 7)) }));
    renderWn8Chart(chart, series, rolling, "Ковзний WN8, ≈100 боїв", null, null, { height: 164 });
    const max = Math.max(1, ...days.map((d) => d.count));
    app.querySelector("[data-daily]").innerHTML = `<div class="me-daily" role="img" aria-label="${esc(days.map((d) => `${dayShort.format(d.ms)}: ${d.count}`).join(", "))}">
    ${days.map((d, i) => `<i style="height:${100 * d.count / max}%;--i:${Math.min(i, 40)}" title="${esc(dayShort.format(d.ms))}: ${d.count}"></i>`).join("")}</div>
    <div class="me-daily-axis"><span>${dayShort.format(days[0].ms)}</span><span>${dayShort.format(days.at(-1).ms)}</span></div>`;
  }
  function badgeRow({ code, value, tier, reached }) {
    const [, name, unit, glyph, steps] = nameOf(code);
    const full = tier === steps.length;
    const text = full ? `Усі ступені отримано · ${unit}: ${fmt0(value)}` : `${fmt0(value)} із ${fmt0(steps[tier])} ${unit}`;
    return `<li><span class="r-ico${tier ? " wg" : ""}">${icon(glyph)}</span><div class="me-who">
    <b>${esc(name)}${tier ? ` ${tierRoman(tier)}` : ""} ${tier && isNew(reached[tier - 1]) ? NEW : ""}</b>
    ${bar(full ? 1 : value / steps[tier])}<p class="muted small">${text}</p></div></li>`;
  }
  function eventRow({ week, level, code, tier }) {
    const [, name, , glyph] = code ? nameOf(code) : [];
    const title = code ? `${name} ${tierRoman(tier)}` : `Рівень ${fmt0(level)}`;
    return `<li><span class="r-ico wg">${icon(code ? glyph : "star")}</span><div class="me-who"><b>${esc(title)} ${isNew(week) ? NEW : ""}</b><p class="muted small">${weekLabel(week)}</p></div></li>`;
  }
  function weekBars(weeks) {
    const by = new Map(weeks.map((w) => [w.week, w.xp]));
    const list = Array.from({ length: 26 }, (_, i) => ({ week: THIS_WEEK - (25 - i) * WEEK })).map((w) => ({ ...w, xp: by.get(w.week) ?? 0 }));
    const max = Math.max(1, ...list.map((w) => w.xp));
    const top = list.reduce((a, b) => b.xp > a.xp ? b : a);
    const sum = list.reduce((n, w) => n + w.xp, 0);
    return `<div><div class="me-daily" role="img" aria-label="${esc(list.map((w) => `${weekLabel(w.week)}: ${fmt0(w.xp)} XP`).join(", "))}">
      ${list.map((w, i) => `<i style="height:${100 * w.xp / max}%;--i:${i}" title="${esc(`${weekLabel(w.week)}: ${fmt0(w.xp)} XP`)}"></i>`).join("")}</div>
    <div class="me-daily-axis"><span>${dayShort.format(list[0].week)}</span><span>${dayShort.format(list.at(-1).week)}</span></div></div>
    <p class="muted small">За 26 тижнів ${fmt0(sum)} XP. Найбільше за тиждень: ${fmt0(top.xp)} XP, ${weekLabel(top.week)}.</p>`;
  }
  var only = (inner) => `<section class="me-panel">${inner}</section>`;
  var achievementsSection = (game) => `<section class="me-stack me-touch" aria-label="Досягнення">${achievements(game)}</section>`;
  function achievements(game) {
    if (state.demo === "nogame") {
      return only(emptyHtml(
        "tank",
        "Прив’яжіть WG-акаунт",
        "Профіль поки без гри: досягнень немає. Прив’язка підтверджується входом через Wargaming (EU), після неї TankPulse починає збирати бої цього акаунта.",
        '<a class="btn gold">Перейти до WG-акаунтів</a>'
      ));
    }
    if (state.demo === "loading") return only(loading("Завантажуємо досягнення…"));
    if (state.demo === "error") return only(failure("Не вдалося завантажити досягнення. Спробуйте ще раз.", "achievements"));
    const p = progress(weeksOf(game));
    if (!p.total.battles) {
      return only(emptyHtml("medal", "Досягнень ще немає", "Вони з’являться після першого записаного бою цього акаунта", `<a class="btn">Керувати акаунтами</a>`));
    }
    return `<div class="me-grid"><section class="me-panel me-hero">${levelRing(p.level, levelShare(p))}<div class="me-hero-txt">
      <h2 class="sr-only">Рівень</h2><div class="me-eyebrow">Усього ${fmt0(p.xp)} XP</div>${bar(levelShare(p))}<p class="muted small">${toNext(p)}</p>
      ${note("info", "XP: 100 за бій, ще 50 за перемогу і 1 за кожні 10 досвіду гри")}
      ${state.demo === "stale" ? note("clock", "Показано попередні числа: денний обсяг перегляду вичерпано, він оновиться опівночі за UTC") : ""}</div></section>
    <section class="me-panel"><div class="me-sec"><h2>Найкращі бої</h2></div>
      <div class="me-kpis">${BEST.map(([key, label]) => {
      const b = p.best[key];
      return `<div class="me-kpi"><div class="k">${label}</div><div class="v">${b ? num(b.value) : '<span class="muted">немає</span>'}</div>
          <div class="d">${b ? `<span>${esc(VEH[b.tank_id].n)}<br>${weekLabel(b.week)}</span>` : ""}</div></div>`;
    }).join("")}</div>
      ${note("lock", "Лише окремі бої, записані після прив’язки акаунта. Цю картку бачите тільки ви")}</section></div>
    <div class="me-two"><section class="me-panel"><div class="me-sec"><h2>Нагороди</h2><span class="count">${p.badges.reduce((n, b) => n + b.tier, 0)} із ${BADGES.length * 6}</span></div>
        <ul class="rows pg-badges">${p.badges.map(badgeRow).join("")}</ul></section>
      <div class="me-stack"><section class="me-panel me-chart"><div class="me-sec"><h2>XP по тижнях</h2></div>${weekBars(p.weeks)}</section>
        <section class="me-panel"><div class="me-sec"><h2>Останні отримані</h2></div>
          ${p.events.length ? `<ul class="rows">${p.events.slice(0, 5).map(eventRow).join("")}</ul>` : emptyHtml("star", "Поки нічого", "Тут з’являться нові рівні й ступені нагород")}</section></div></div>`;
  }
  var FRIEND_TABS = [["stats", "Статистика"], ["compare", "Порівняння"], ["battles", "Історія боїв"], ["friends", "Друзі"], ["rewards", "Нагороди"]];
  var forFriend = (weeks) => {
    const p = progress(weeks);
    return { level: p.level, badges: p.badges.filter((b) => b.tier).map(({ code, tier }) => ({ code, tier })) };
  };
  function friendPanel() {
    if (state.tab !== "rewards") return only(emptyHtml("info", "Цієї вкладки в прототипі немає", "Вона лишається такою, як на сайті"));
    if (state.demo === "loading") return only(loading("Завантажуємо нагороди…"));
    if (state.demo === "error") return only(failure("Не вдалося завантажити нагороди. Спробуйте ще раз.", "rewards"));
    if (state.demo === "closed") return only(emptyHtml("medal", "Нагород для показу немає", "Друг ще не відкрив їх або поки не має записаних боїв"));
    const data = forFriend(ANNA);
    return `<section class="me-panel me-hero">${levelRing(data.level, 1)}<div class="me-hero-txt"><h2 class="sr-only">Рівень</h2>
      <div class="me-eyebrow">Рівень друга</div><p class="muted small">Друзі бачать лише рівень і ступені нагород</p></div></section>
    <section class="me-panel"><div class="me-sec"><h2>Нагороди</h2></div>${data.badges.length ? `<ul class="rows">${data.badges.map(({ code, tier }) => {
      const [, name, , glyph] = nameOf(code);
      return `<li><span class="r-ico wg">${icon(glyph)}</span><div class="me-who"><b>${esc(name)} ${tierRoman(tier)}</b><p class="muted small">Ступінь ${tier} із 6</p></div></li>`;
    }).join("")}</ul>` : emptyHtml("medal", "Ступенів ще немає", "Вони з’являться, коли друг їх отримає")}</section>`;
  }
  var friend = () => `<section class="me-stack me-touch friends-panel friend-page" aria-label="Сторінка друга">
  <div class="me-panel rt-card"><a class="link-b rt-back">${icon("back")}До друзів</a><div class="rt-stack">
    <div class="rt-head">${avatar2("Анна Мельник", "lg")}<div class="me-who"><h2 tabindex="-1">Анна Мельник</h2><p>Важкі танки й тихі вечори</p>
      <div class="me-meta"><span>${icon("users")}Друзі з 3 жовтня 2026 р.</span><span>${icon("tank")}AnnaArmor · EU</span></div></div>
      <div class="me-acts"><details class="me-menu"><summary class="btn sm" aria-label="Інші дії — Анна Мельник">${icon("dots")}</summary><div><button class="btn sm danger-t" type="button">Видалити з друзів</button><button class="btn sm danger-t" type="button">Заблокувати</button></div></details></div></div>
    <div class="me-seg me-tabs" role="tablist" aria-label="Розділи друга">${FRIEND_TABS.map(([key, title]) => `<button id="friend-tab-${key}" type="button" role="tab" aria-controls="friend-tab-panel" data-tab="${key}" class="${key === state.tab ? "on" : ""}" aria-selected="${key === state.tab}" tabindex="${key === state.tab ? 0 : -1}">${title}</button>`).join("")}</div></div></div>
  <div id="friend-tab-panel" class="me-stack" role="tabpanel" aria-labelledby="friend-tab-${state.tab}">${friendPanel()}</div></section>`;
  var PRIVACY = [
    ["profile", "Профіль", "Опис. Ім’я й аватар друзі бачать завжди", "friends"],
    ["games", "Ігрові акаунти", "Ніки й регіони", "friends"],
    ["stats", "Статистика", "Рейтинг друзів, показники, порівняння", "friends"],
    ["battles", "Історія боїв", "Кожен бій: точний час, танк, результат і всі показники, також до прив’язки акаунта. З боїв видно й статистику", "friends"],
    ["battle_details", "Деталі боїв", "Карта, таймлайн, склад"],
    ["friends", "Друзі", "Список друзів і ваше місце в списках ваших друзів", "friends"],
    ["achievements", "Досягнення", "Рівень і нагороди. З них приблизно видно, скільки ви граєте", "friends"],
    ["leaderboard", "Рейтинги", 'Вас немає в рейтингу всіх гравців. <a href="#/me/ratings">Перейти до рейтингу</a>']
  ];
  var settings = () => `<div class="me-two"><div class="me-stack"><form class="me-panel" data-still><div class="me-sec"><h2>Профіль</h2></div><div class="me-form">
    <label class="me-lab">Ім’я в профілі<span class="small">до 32 символів, без &lt; &gt;</span><input value="Тарас Коваль" autocomplete="off"><em class="me-count">12/32</em></label>
    <label class="me-lab">Короткий опис<span class="small">до 280 символів, переноси дозволені, без &lt; &gt;</span><textarea rows="3">Граю вечорами на середніх танках</textarea><em class="me-count">32/280</em></label>
    <div class="me-form-foot"><button class="btn gold" type="submit">Зберегти профіль</button></div></div></form></div>
  <form class="me-panel" data-privacy><div class="me-sec"><h2>Приватність</h2></div><div class="me-priv">${PRIVACY.map(([key, title, hint, open]) => {
    const chosen = state.level[key] ?? (["profile", "games", "stats", "friends"].includes(key) ? "friends" : "private");
    return `<div class="me-priv-row"><div><b>${title}</b><small>${hint}</small></div><div class="me-seg" role="radiogroup" aria-label="${title}">${(open ? [["private", "Лише я"], ["friends", "Друзі"]] : [["private", "Лише я"]]).map(([value, label]) => `<label><input type="radio" name="${key}" value="${value}"${value === chosen ? " checked" : ""}>${label}</label>`).join("")}</div></div>`;
  }).join("")}</div>
    ${note("lock", "Рівень «Друзі» діє одразу: друзі бачать ці розділи на вашій сторінці. У досягненнях друзі бачать лише рівень і ступені нагород основного акаунта, без XP, чисел, дат і найкращих боїв.")}
    <div class="me-form-foot"><button class="btn gold" type="submit">Зберегти приватність</button><span class="me-status-line" role="status"></span></div></form></div>`;
  var SECTIONS = [
    ["overview", "Огляд", "home"],
    ["stats", "Статистика", "chart"],
    ["battles", "Історія боїв", "list"],
    ["friends", "Друзі", "users"],
    ["ratings", "Рейтинги", "trophy"],
    ["games", "WG-акаунти", "tank"],
    ["settings", "Налаштування", "gear"],
    ["security", "Безпека", "shield"]
  ];
  var DEMOS = {
    overview: [["", "Дані"], ["hidden", "Картка «Прогрес» прихована"]],
    achievements: [["", "Дані"], ["new", "Нова людина"], ["nobattles", "Немає боїв"], ["nogame", "Немає WG-акаунта"], ["loading", "Завантаження"], ["error", "Помилка"], ["stale", "Попередні числа"], ["big", "Дуже великі числа"]],
    friend: [["", "Дані"], ["closed", "Закрито або порожньо"], ["loading", "Завантаження"], ["error", "Помилка"]]
  };
  var CONTENT = { overview, achievements: achievementsSection, friend, settings };
  function reveal(container) {
    container.querySelectorAll(":scope > .me-panel, :scope > form, .me-grid > *, .me-two > .me-panel, .me-two > form, .me-stack > .me-panel").forEach((el, i) => {
      el.classList.add("rise");
      el.style.setProperty("--i", Math.min(i, 8));
    });
  }
  document.querySelector(".top-me").innerHTML = `<a class="auth-link top-bell" href="#/me/notifications" aria-label="Сповіщення">${icon("bell")}</a><a class="auth-link" href="#/me/overview">Акаунт</a>`;
  function draw(entrance) {
    const { section, game } = where();
    const nogame = section === "achievements" && state.demo === "nogame";
    const menu = section === "achievements" ? "overview" : section === "friend" ? "friends" : section;
    const pills = nogame ? "" : `${section === "friend" ? "" : `<nav class="me-pills" aria-label="Статистика акаунта">${ACCOUNTS.map((a) => `<a href="#/me/${section}/${a.account_id}"${a === game ? ' aria-current="true"' : ""}>${esc(a.nickname)}${a.is_primary ? " ★" : ""}</a>`).join("")}</nav>`}
    <div class="me-tags"><span class="tag good"><i class="dot-s"></i>Збір увімкнено</span><span class="tag good">${icon("puzzle")}BattleSync: ключ є</span></div>`;
    const content = CONTENT[section] ? CONTENT[section](game) : only(emptyHtml("info", "Цієї вкладки в прототипі немає", "Вона лишається такою, як на сайті"));
    const rise = entrance ? " rise" : "";
    app.innerHTML = `<div class="me-view" data-section="${section === "friend" ? "friends" : section}">
    <header class="me-strip me-identity${rise}">${avatar2("Тарас Коваль")}<div class="me-id"><h1>Тарас Коваль</h1><p>Граю вечорами на середніх танках</p>
      <div class="me-meta"><span>${icon("calendar")}З нами з 20 вересня 2026 р.</span>${nogame ? "" : `<span>${icon("tank")}TarasTank · EU</span>`}</div></div><div class="me-side">${pills}</div></header>
    <div class="me-navigation${rise}" style="--i:1"><nav aria-label="Розділи профілю">${SECTIONS.map(([key, title, glyph]) => `<a href="#/me/${key}${["friends", "ratings"].includes(key) ? "" : "/" + game.account_id}"${key === menu ? ' aria-current="page"' : ""}>${icon(glyph)}<span>${title}</span></a>`).join("")}</nav></div>
    <div class="me-content">${content}</div></div>
    <details class="rt-demo" open><summary>Прототип · стан екрана</summary><div>${(DEMOS[section] || []).map(([key, text]) => `<button class="btn" type="button" data-demo="${key}" aria-pressed="${state.demo === key}">${text}</button>`).join("")}</div>
    <div>${[["#/me/overview", "Огляд"], ["#/me/achievements", "Досягнення"], ["#/me/friends/anna", "Сторінка друга"], ["#/me/settings", "Налаштування"]].map(([href, text]) => `<a class="btn" href="${href}">${text}</a>`).join("")}</div></details>`;
    const panel = app.querySelector(".me-content");
    drawCharts(game);
    if (entrance) {
      reveal(panel);
      countUp(panel, 1200);
    }
  }
  app.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const { demo, tab, friendsRetry } = button.dataset;
    if (demo !== void 0 || friendsRetry) {
      state.demo = friendsRetry ? "" : demo;
      draw(false);
      app.querySelectorAll(".me-content .me-panel:not(.rt-card)").forEach((el, i) => play(el, appear, 280, Math.min(i, 8) * 55));
    } else if (tab && tab !== state.tab) {
      state.tab = tab;
      draw(false);
      app.querySelectorAll("#friend-tab-panel .me-panel").forEach((el, i) => play(el, appear, 280, i * 55));
      app.querySelector("#friend-tab-" + tab).focus({ preventScroll: true });
    }
  });
  app.addEventListener("keydown", (event) => {
    const index = FRIEND_TABS.findIndex(([key]) => key === event.target.dataset.tab);
    const next = index < 0 ? null : nextTab(event.key, index, FRIEND_TABS.length);
    if (next == null) return;
    event.preventDefault();
    app.querySelector("#friend-tab-" + FRIEND_TABS[next][0]).click();
  });
  app.addEventListener("change", (event) => {
    if (event.target.closest("[data-privacy]")) state.level[event.target.name] = event.target.value;
  });
  app.addEventListener("submit", (event) => {
    event.preventDefault();
    const status = event.target.querySelector("[role=status]");
    if (status) status.textContent = "Зміни збережено.";
  });
  addEventListener("hashchange", () => {
    Object.assign(state, { demo: "", tab: "rewards" });
    draw(true);
    scrollTo(0, 0);
  });
  draw(true);
})();
