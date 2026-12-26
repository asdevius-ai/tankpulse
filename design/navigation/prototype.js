(() => {
  // docs/js/wn8.js?v=my3uqjon
  function wn8FromRatios({ rDAMAGE, rSPOT, rFRAG, rDEF, rWIN }) {
    const rWINc = Math.max(0, (rWIN - 0.71) / (1 - 0.71));
    const rDAMAGEc = Math.max(0, (rDAMAGE - 0.22) / (1 - 0.22));
    const rFRAGc = Math.max(0, Math.min(rDAMAGEc + 0.2, (rFRAG - 0.12) / (1 - 0.12)));
    const rSPOTc = Math.max(0, Math.min(rDAMAGEc + 0.1, (rSPOT - 0.38) / (1 - 0.38)));
    const rDEFc = Math.max(0, Math.min(rDAMAGEc + 0.1, (rDEF - 0.1) / (1 - 0.1)));
    return 980 * rDAMAGEc + 210 * rDAMAGEc * rFRAGc + 155 * rFRAGc * rSPOTc + 75 * rDEFc * rFRAGc + 145 * Math.min(1.8, rWINc);
  }
  function summarize(rows, ev2) {
    const s = {
      battles: 0,
      wins: 0,
      losses: 0,
      damage: 0,
      spotted: 0,
      frags: 0,
      def: 0,
      survived: 0,
      xp: 0,
      wn8: null,
      wn8Battles: 0,
      missing: [],
      missingBattles: 0
    };
    const a = { battles: 0, wins: 0, damage: 0, spotted: 0, frags: 0, def: 0 };
    const e = { damage: 0, spotted: 0, frags: 0, def: 0, win: 0 };
    for (const r of rows) {
      const b = Number(r.battles) || 0;
      if (b <= 0) continue;
      s.battles += Number(r.battles) || 0;
      s.wins += Number(r.wins) || 0;
      s.losses += Number(r.losses) || 0;
      s.damage += Number(r.damage) || 0;
      s.spotted += Number(r.spotted) || 0;
      s.frags += Number(r.frags) || 0;
      s.def += Number(r.def) || 0;
      s.survived += Number(r.survived) || 0;
      s.xp += Number(r.xp) || 0;
      const x = ev2 && ev2[r.tank_id];
      if (!x) {
        s.missing.push(r.tank_id);
        s.missingBattles += b;
        continue;
      }
      a.battles += b;
      a.wins += Number(r.wins) || 0;
      a.damage += Number(r.damage) || 0;
      a.spotted += Number(r.spotted) || 0;
      a.frags += Number(r.frags) || 0;
      a.def += Number(r.def) || 0;
      e.damage += x[0] * b;
      e.spotted += x[1] * b;
      e.frags += x[2] * b;
      e.def += x[3] * b;
      e.win += x[4] * b;
    }
    s.wn8Battles = a.battles;
    if (a.battles > 0) {
      s.wn8 = wn8FromRatios({
        rDAMAGE: a.damage / e.damage,
        rSPOT: a.spotted / e.spotted,
        rFRAG: a.frags / e.frags,
        rDEF: a.def / e.def,
        // winrate% / expWinRate == (100·wins/battles) / (Σ expWin·b / battles)
        rWIN: 100 * a.wins / e.win
      });
    }
    return s;
  }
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
  var fmtDate = (ts) => ts ? dfDate.format(new Date(ts * 1e3)) : "—";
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
  var icon = (name2, cls = "") => `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name2] || ""}</svg>`;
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
  var pop = [{ transform: "scale(.4)" }, { transform: "none" }];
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
  var segment = (name2, label, items, active) => `<div class="me-seg" role="group" aria-label="${esc(label)}">${items.map(([value, text]) => `<button type="button" data-${name2}="${esc(value)}" class="${String(active) === String(value) ? "on" : ""}" aria-pressed="${String(active) === String(value)}">${esc(text)}</button>`).join("")}</div>`;
  var emptyHtml = (name2, title2, text, action = "") => `<div class="me-empty">${icon(name2)}<b>${esc(title2)}</b><p>${esc(text)}</p>${action}</div>`;
  var changes = [nf0, new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 1 }), new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 })];
  function wn8Html(v, title2 = "", cls = "") {
    const b = wn8Band(v);
    if (!b) return `<span class="wn8 none ${cls}" title="${esc(title2 || "Для цього танка WN8 не рахується")}">—</span>`;
    return `<span class="wn8 ${cls}" style="--c:${b.color}" title="${esc(title2 || b.label)}">${num(v)}</span>`;
  }
  function bandInfo(v) {
    const b = wn8Band(v);
    if (!b) return null;
    const i = WN8_SCALE.indexOf(b);
    const next = WN8_SCALE[i + 1] || null;
    const lo = Math.max(0, b.min);
    const progress = next ? Math.min(1, Math.max(0, (v - lo) / (next.min - lo))) : 1;
    return { ...b, next, progress, toNext: next ? Math.ceil(next.min - v) : 0 };
  }
  var accentFor = (v) => {
    const b = wn8Band(v);
    return !b ? "#3a4250" : b.min === -Infinity ? "#6b7280" : b.color;
  };
  function ring(c, frac, center) {
    const R = 62;
    const len = 2 * Math.PI * R;
    return `<div class="ring" style="--c:${c}">
    <svg viewBox="0 0 150 150" aria-hidden="true">
      <circle class="track" cx="75" cy="75" r="${R}"/>
      ${frac != null ? `<circle class="val" cx="75" cy="75" r="${R}" style="--len:${len.toFixed(1)};stroke-dasharray:${len.toFixed(1)};stroke-dashoffset:${(len * (1 - frac)).toFixed(1)}"/>` : ""}
    </svg>
    <div class="center">${center}</div>
  </div>`;
  }
  function wn8Ring(v, caption = "WN8") {
    const bi = bandInfo(v);
    const frac = bi ? Math.min(1, Math.max(0.02, v / 3500)) : null;
    return ring(accentFor(v), frac, `<b>${bi ? num(v) : "—"}</b><span>${esc(caption)}</span>${bi ? `<i>${esc(bi.label)}</i>` : ""}`);
  }
  function hue(name2) {
    let h = 0;
    for (const ch of String(name2)) h = (h * 31 + ch.codePointAt(0)) % 360;
    return h;
  }
  function avatar(name2, size = "") {
    const clean = String(name2 || "?").replace(/[^\p{L}\p{N}]/gu, "");
    const ini = (clean.slice(0, 2) || "?").toUpperCase();
    return `<span class="ava ${size}" style="--h:${hue(name2)}" aria-hidden="true">${esc(ini)}</span>`;
  }
  var ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
  var CLASS = { lightTank: "Легкий танк", mediumTank: "Середній танк", heavyTank: "Важкий танк", "AT-SPG": "ПТ-САУ", SPG: "САУ" };
  var tierRoman = (t) => ROMAN[t] || "";
  var className = (c) => CLASS[c] || "";
  var NATION = {
    ussr: "СРСР",
    germany: "Німеччина",
    usa: "США",
    uk: "Велика Британія",
    france: "Франція",
    china: "Китай",
    japan: "Японія",
    czech: "Чехословаччина",
    sweden: "Швеція",
    poland: "Польща",
    italy: "Італія",
    intunion: "Міжнародний союз"
  };
  var nationName = (n) => NATION[n] || n || "";
  var classGlyph = (c) => `<svg viewBox="0 0 12 12" aria-hidden="true">${CLS_GLYPH[c] || ""}</svg>`;
  function vehKind(v) {
    if (!v) return null;
    if (v.k === "c") return { label: "колекційний", cls: "coll" };
    if (v.k === "r") return { label: "колекційний", cls: "coll", extra: "нагорода ЛБЗ" };
    if (v.p) return { label: "преміум", cls: "prem" };
    return null;
  }
  function tankHtml(veh2, id2, link = true) {
    const v = veh2[id2];
    const tag = link ? "a" : "span";
    const href = link ? ` href="#/tank/${esc(id2)}"` : "";
    if (!v) return `<${tag} class="tank"${href}><span class="tier-b">?</span><span class="muted">Танк #${esc(id2)}</span></${tag}>`;
    const k = vehKind(v);
    return `<${tag} class="tank"${href} title="${esc(v.fn || v.n)} · ${esc(className(v.c))}${k ? ` · ${k.label}` : ""}${k?.extra ? ` · ${k.extra}` : ""}"><span class="tier-b">${tierRoman(v.t)}</span><span class="cls">${classGlyph(v.c)}</span><span class="tn ${k?.cls || ""}">${esc(v.n)}</span></${tag}>`;
  }
  function renderWn8Chart(el, daily2, rolling, rollingLabel, onPick = null, selected = null, { height = 300 } = {}) {
    const W = 900;
    const H = height;
    const PD = { l: 52, r: 16, t: 16, b: 30 };
    const dl = daily2.filter((d) => d.wn8 != null);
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
    const base2 = H - PD.b;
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
    s += `<rect class="hov" x="0" y="${PD.t}" width="${sw}" height="${base2 - PD.t}" rx="6"/>`;
    const selI = selected != null ? slot.get(dayStart(selected)) : void 0;
    if (selI !== void 0) s += `<rect class="sel" x="${sx(selI) + 1}" y="${PD.t}" width="${sw - 2}" height="${base2 - PD.t}" rx="6"/>`;
    const gap = Math.min(sw * 0.22, 14);
    const bw = Math.min(64, Math.max(1.5, sw - gap));
    const bx = (i) => sx(i) + (sw - bw) / 2;
    const label = sw >= 34;
    days.forEach((t, i) => {
      const d = byDay.get(t);
      if (!d) return;
      const top2 = y(d.wn8);
      const c = wn8Band(d.wn8).color;
      const r = Math.min(5, bw / 3);
      s += `<path class="bar" style="animation-delay:${150 + i * 25}ms" fill="${c}" d="M${bx(i)},${base2} V${top2 + r} q0,-${r} ${r},-${r} H${bx(i) + bw - r} q${r},0 ${r},${r} V${base2} Z"/>`;
      if (label) s += `<text class="bar-n" x="${sx(i) + sw / 2}" y="${Math.min(top2 + 15, base2 - 4)}" text-anchor="middle">${fmt0(d.battles)}</text>`;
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
  function placeIndicator(group, activeSel = ".on") {
    if (!group) return;
    let ind = group.querySelector(":scope > .ind");
    if (!ind) {
      ind = document.createElement("span");
      ind.className = "ind";
      ind.setAttribute("aria-hidden", "true");
      group.prepend(ind);
    }
    const a = group.querySelector(`:scope > ${activeSel}`);
    if (!a) {
      ind.style.opacity = 0;
      return;
    }
    const firstTime = !ind.style.width || ind.style.width === "0px";
    if (firstTime) ind.style.transition = "none";
    ind.style.opacity = 1;
    ind.style.left = `${a.offsetLeft}px`;
    ind.style.width = `${a.offsetWidth}px`;
    if (firstTime) {
      void ind.offsetWidth;
      ind.style.transition = "";
    }
  }

  // docs/js/config.js?v=my3uqjon
  var CONFIG = {
    // Cloudflare Worker URL (no trailing slash).
    // For local testing: localStorage.setItem('api_base', 'http://127.0.0.1:8787')
    API_BASE: localStorage.getItem("api_base") || "https://wn8-tracker.koshyk-connector.workers.dev",
    // Wargaming application_id for browser requests (separate from the backend one).
    WG_APP_ID: "6ade12a6f50d9884af317a0ec3379806",
    WG_API: "https://api.worldoftanks.eu/wot",
    REPO_URL: "https://github.com/asdevius-ai/tankpulse"
  };

  // docs/js/ui.js?v=my3uqjon
  var esc2 = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  var nf02 = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 });
  var nf12 = new Intl.NumberFormat("uk-UA", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var nf22 = new Intl.NumberFormat("uk-UA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var fmt02 = (v) => v == null || !Number.isFinite(v) ? "—" : nf02.format(v);
  var fmt12 = (v) => v == null || !Number.isFinite(v) ? "—" : nf12.format(v);
  var fmt22 = (v) => v == null || !Number.isFinite(v) ? "—" : nf22.format(v);
  var fmtPct2 = (v) => v == null || !Number.isFinite(v) ? "—" : `${nf12.format(v)}%`;
  function fmtBattles2(b) {
    if (b == null || !Number.isFinite(b)) return "—";
    const r = Math.round(b);
    return Math.abs(b - r) < 0.05 ? nf02.format(r) : nf12.format(b);
  }
  var dtf2 = new Intl.DateTimeFormat("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  var dtfFull2 = new Intl.DateTimeFormat("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  var dfDate2 = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", year: "numeric" });
  var df2 = new Intl.DateTimeFormat("uk-UA", { day: "2-digit", month: "2-digit" });
  var dfDay2 = new Intl.DateTimeFormat("uk-UA", { weekday: "short", day: "numeric", month: "long" });
  var tf2 = new Intl.DateTimeFormat("uk-UA", { hour: "2-digit", minute: "2-digit" });
  var fmtDate2 = (ts) => ts ? dfDate2.format(new Date(ts * 1e3)) : "—";
  var fmtClock = (ts) => ts ? tf2.format(new Date(ts * 1e3)) : "—";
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
  var icon2 = (name2, cls = "") => `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P2[name2] || ""}</svg>`;
  var CLS_GLYPH2 = {
    lightTank: '<path d="M6 1l5 5-5 5-5-5z" fill="none" stroke="currentColor" stroke-width="1.6"/>',
    mediumTank: '<path d="M6 1l5 5-5 5-5-5z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="6" cy="6" r="1.6" fill="currentColor"/>',
    heavyTank: '<path d="M6 1l5 5-5 5-5-5z" fill="currentColor"/>',
    "AT-SPG": '<path d="M1.5 2h9L6 10.5z" fill="currentColor"/>',
    SPG: '<rect x="2" y="2" width="8" height="8" rx="1" fill="currentColor"/>'
  };
  var FMT2 = { 0: fmt02, 1: fmt12, 2: fmt22, p: fmtPct2, b: fmtBattles2 };
  var reduced2 = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var ease2 = "cubic-bezier(.22, 1, .36, 1)";
  var appear = [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }];
  var pop2 = [{ transform: "scale(.4)" }, { transform: "none" }];
  function play2(element, frames, duration = 280, delay = 0) {
    if (element && !reduced2()) element.animate(frames, { duration, delay, easing: ease2, fill: "backwards" });
  }
  var num2 = (v, f = "0") => v == null || !Number.isFinite(v) ? "—" : `<span data-cv="${v}" data-cf="${f}">${FMT2[f](v)}</span>`;
  var segment2 = (name2, label, items, active) => `<div class="me-seg" role="group" aria-label="${esc2(label)}">${items.map(([value, text]) => `<button type="button" data-${name2}="${esc2(value)}" class="${String(active) === String(value) ? "on" : ""}" aria-pressed="${String(active) === String(value)}">${esc2(text)}</button>`).join("")}</div>`;
  var emptyHtml2 = (name2, title2, text, action = "") => `<div class="me-empty">${icon2(name2)}<b>${esc2(title2)}</b><p>${esc2(text)}</p>${action}</div>`;
  var changes2 = [nf02, new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 1 }), new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 })];
  function wn8Html2(v, title2 = "", cls = "") {
    const b = wn8Band(v);
    if (!b) return `<span class="wn8 none ${cls}" title="${esc2(title2 || "Для цього танка WN8 не рахується")}">—</span>`;
    return `<span class="wn8 ${cls}" style="--c:${b.color}" title="${esc2(title2 || b.label)}">${num2(v)}</span>`;
  }
  function ring2(c, frac, center) {
    const R = 62;
    const len = 2 * Math.PI * R;
    return `<div class="ring" style="--c:${c}">
    <svg viewBox="0 0 150 150" aria-hidden="true">
      <circle class="track" cx="75" cy="75" r="${R}"/>
      ${frac != null ? `<circle class="val" cx="75" cy="75" r="${R}" style="--len:${len.toFixed(1)};stroke-dasharray:${len.toFixed(1)};stroke-dashoffset:${(len * (1 - frac)).toFixed(1)}"/>` : ""}
    </svg>
    <div class="center">${center}</div>
  </div>`;
  }
  var ROMAN2 = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI"];
  var CLASS2 = { lightTank: "Легкий танк", mediumTank: "Середній танк", heavyTank: "Важкий танк", "AT-SPG": "ПТ-САУ", SPG: "САУ" };
  var tierRoman2 = (t) => ROMAN2[t] || "";
  var className2 = (c) => CLASS2[c] || "";
  var classGlyph2 = (c) => `<svg viewBox="0 0 12 12" aria-hidden="true">${CLS_GLYPH2[c] || ""}</svg>`;
  function vehKind2(v) {
    if (!v) return null;
    if (v.k === "c") return { label: "колекційний", cls: "coll" };
    if (v.k === "r") return { label: "колекційний", cls: "coll", extra: "нагорода ЛБЗ" };
    if (v.p) return { label: "преміум", cls: "prem" };
    return null;
  }
  function tankHtml2(veh2, id2, link = true) {
    const v = veh2[id2];
    const tag = link ? "a" : "span";
    const href = link ? ` href="#/tank/${esc2(id2)}"` : "";
    if (!v) return `<${tag} class="tank"${href}><span class="tier-b">?</span><span class="muted">Танк #${esc2(id2)}</span></${tag}>`;
    const k = vehKind2(v);
    return `<${tag} class="tank"${href} title="${esc2(v.fn || v.n)} · ${esc2(className2(v.c))}${k ? ` · ${k.label}` : ""}${k?.extra ? ` · ${k.extra}` : ""}"><span class="tier-b">${tierRoman2(v.t)}</span><span class="cls">${classGlyph2(v.c)}</span><span class="tn ${k?.cls || ""}">${esc2(v.n)}</span></${tag}>`;
  }
  function toast(html, ms = 4200) {
    const box = document.getElementById("toasts");
    if (!box) return;
    const t = document.createElement("div");
    t.className = "toast";
    t.innerHTML = html;
    box.append(t);
    setTimeout(() => {
      t.classList.add("out");
      t.addEventListener("animationend", () => t.remove(), { once: true });
    }, ms);
  }

  // docs/js/auth.js?v=my3uqjon
  var base = () => CONFIG.API_BASE;
  var config = null;
  var csrf = null;
  var signedIn = false;
  var unread = 0;
  var waiting = 0;
  var sanctions = 0;
  var cases = null;
  var socialRequest;
  var socialReadings = 0;
  var accountChanges = new BroadcastChannel("tankpulse-account-change");
  var accountChanged = () => {
  };
  async function call(path, { method = "GET", body, withCsrf = false, token, signal, keepalive } = {}) {
    const headers = {};
    if (body) headers["Content-Type"] = "application/json";
    if (withCsrf) headers["X-CSRF-Token"] = csrf || "";
    if (token) headers["X-CSRF-Token"] = token;
    let res;
    try {
      res = await fetch(base() + path, {
        method,
        headers,
        body: body ? JSON.stringify(body) : void 0,
        credentials: "same-origin",
        cache: "no-store",
        signal,
        keepalive
      });
    } catch {
      throw new Error("unavailable");
    }
    const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
    if (!res.ok) {
      const error = new Error(data.error || (res.status === 401 ? "login_required" : "unavailable"));
      if (error.message === "not_pending") error.relation = data.relation;
      if (["reports_off", "name_locked", "bio_locked", "social_restricted"].includes(error.message)) error.until = data.until;
      throw error;
    }
    return data;
  }
  function laterNotice() {
    const asked = csrf;
    return async (text) => {
      if (asked === csrf) await syncSession();
      if (signedIn && asked === csrf) toast(esc2(text));
    };
  }
  async function send(path, { method, body, live, lost: lost2 }) {
    const later = laterNotice();
    try {
      return await call(path, { method, body, withCsrf: true, keepalive: true });
    } catch (error) {
      if (!live() && error.message !== "login_required") void later(lost2);
      throw error;
    } finally {
      if (!live()) void document.querySelector(".me-view")?.refreshFriends?.();
    }
  }
  var counted = (value) => Number.isSafeInteger(value) && value > 0 ? value : 0;
  var MOD_DRAFT = "tankpulse-mod-draft";
  function dropModDraft(user) {
    try {
      if (user && JSON.parse(sessionStorage.getItem(MOD_DRAFT))?.user === user) return;
      sessionStorage.removeItem(MOD_DRAFT);
    } catch {
    }
  }
  function forgetCounts() {
    unread = 0;
    waiting = 0;
    sanctions = 0;
    cases = null;
    socialRequest = null;
    socialReadings++;
  }
  function changed(element, value) {
    const before = element.dataset.value;
    element.dataset.value = value;
    if (before !== void 0 && before !== String(value) && value) play2(element, pop2, 350);
  }
  function paintBell() {
    const bell = document.getElementById("bell");
    if (!bell) return;
    const fresh = unread + sanctions;
    bell.setAttribute("aria-label", fresh ? `Сповіщення, нових: ${fresh}` : "Сповіщення");
    if (/^#\/me\/notifications(\/|$)/.test(location.hash)) bell.setAttribute("aria-current", "page");
    else bell.removeAttribute("aria-current");
    const number = bell.querySelector("b");
    number.hidden = !fresh;
    number.textContent = fresh > 99 ? "99+" : String(fresh);
    changed(number, fresh);
  }
  function paintShield() {
    let shield = document.getElementById("staff-link");
    const bell = document.getElementById("bell");
    if (cases === null || !bell) return shield?.remove();
    if (!shield) {
      bell.insertAdjacentHTML("beforebegin", `<a class="auth-link top-bell" id="staff-link" href="#/me/moderation">${icon2("shield")}<b hidden></b></a>`);
      shield = bell.previousElementSibling;
    }
    shield.setAttribute("aria-label", cases ? `Модерація, чекають рішення: ${cases}` : "Модерація");
    if (/^#\/me\/moderation(\/|$)/.test(location.hash)) shield.setAttribute("aria-current", "page");
    else shield.removeAttribute("aria-current");
    const number = shield.querySelector("b");
    number.hidden = !cases;
    number.textContent = cases > 99 ? "99+" : String(cases);
    changed(number, cases);
  }
  function paintSocialIndicators(root = document) {
    for (const indicator of root.querySelectorAll("[data-incoming-requests]")) {
      const count = indicator.dataset.incomingRequests === "count";
      indicator.hidden = waiting === 0;
      indicator.setAttribute("aria-label", count ? `Чекають відповіді: ${waiting}` : "Є запити, що чекають відповіді");
      if (count) indicator.textContent = String(waiting);
      changed(indicator, waiting);
    }
    paintBell();
    paintShield();
  }
  function takeCounts(value) {
    unread = counted(value.unread);
    waiting = counted(value.waiting ?? value.incoming);
    sanctions = counted(value.sanctions);
    cases = "cases" in value ? counted(value.cases) : null;
    paintSocialIndicators();
  }
  function refreshSocialSummary({ afterMutation = false } = {}) {
    if (!signedIn) return Promise.resolve(null);
    if (socialRequest && !afterMutation) return socialRequest;
    socialReadings++;
    const read = () => call("/api/me/social/summary");
    const request = (afterMutation ? read().catch(read) : read()).then((summary) => {
      if (socialRequest !== request) return socialRequest ?? null;
      if (!("cases" in summary)) dropModDraft();
      takeCounts(summary);
      return summary;
    }).catch((error) => {
      if (socialRequest === request && (afterMutation || ["login_required", "not_found"].includes(error.message))) takeCounts({});
      return null;
    }).finally(() => {
      if (socialRequest === request) socialRequest = null;
    });
    socialRequest = request;
    return request;
  }
  var authConfig = () => config;
  var INVITE = "tankpulse-invite";
  var INVITE_LIFE = 30 * 6e4;
  var inviteMemory = null;
  function dropInvite() {
    inviteMemory = null;
    try {
      sessionStorage.removeItem(INVITE);
    } catch {
    }
  }
  function adoptSession(token) {
    const other = token !== csrf;
    if (signedIn && token === null) {
      dropInvite();
      dropModDraft();
    }
    csrf = token;
    signedIn = token !== null;
    const link = document.getElementById("auth-link");
    if (other || !signedIn) {
      forgetCounts();
      document.getElementById("bell")?.remove();
      document.getElementById("staff-link")?.remove();
    }
    if (link) {
      if (signedIn && !document.getElementById("bell")) {
        link.insertAdjacentHTML("beforebegin", `<a class="auth-link top-bell" id="bell" href="#/me/notifications">${icon2("bell")}<b hidden></b></a>`);
      }
      link.textContent = signedIn ? "Акаунт" : "Увійти";
      link.href = signedIn ? "#/me" : "#/auth/login";
      if (signedIn) {
        const indicator = document.createElement("span");
        indicator.className = "auth-incoming-dot";
        indicator.dataset.incomingRequests = "";
        indicator.setAttribute("role", "img");
        link.append(indicator);
      }
    }
    if (other) document.getElementById("toasts")?.replaceChildren();
    paintSocialIndicators();
  }
  async function syncSession() {
    if (!signedIn) return;
    const known = csrf;
    let token = null;
    try {
      token = (await call("/api/auth/session")).csrf;
    } catch (error) {
      if (error.message !== "login_required") return;
    }
    if (csrf !== known) return;
    if (token !== known) {
      adoptSession(token);
      accountChanged();
    }
    void refreshSocialSummary();
  }
  var lastRefresh = Date.now();

  // docs/js/rules.js?v=my3uqjon
  var RULES = [
    {
      n: 1,
      name: "Непристойне ім’я чи опис",
      short: "Мат, образа, сексуальний вміст або реклама в імені чи описі",
      what: "Мат, зокрема замаскований цифрами чи крапками. Образа іншої людини. Сексуальний вміст. Реклама, продаж акаунтів, золота чи прокачки",
      words: ["Прибрати й попередити", "Прибрати, 30 днів не можна змінити", "Блокування 7 днів"],
      steps: [[["text", 0], ["warning", 0]], [["text", 30]], [["suspension", 7]]]
    },
    {
      n: 2,
      name: "Видавання себе за іншого",
      short: "Прикидається командою сайту, Wargaming або іншим гравцем",
      what: "Ім’я чи опис, за яким людину приймуть за команду TankPulse, працівника Wargaming або іншого справжнього гравця чи стримера",
      words: ["Прибрати ім’я й попередити", "Блокування 30 днів", "Назавжди"],
      steps: [[["text", 0], ["warning", 0]], [["suspension", 30]], [["suspension", null]]]
    },
    {
      n: 3,
      name: "Набридання запитами",
      short: "Знову й знову надсилає запити в друзі",
      what: "За 30 днів на запити поскаржились троє різних людей, або хтось поскаржився знову після попередження. Одна перша скарга — лише попередження",
      words: ["Без нових запитів 7 днів", "Без нових запитів 30 днів", "Блокування 30 днів"],
      steps: [[["social", 7]], [["social", 30]], [["suspension", 30]]]
    },
    {
      n: 4,
      name: "Погрози й ненависть",
      short: "Погрожує насильством або принижує за походження, віру, стать",
      what: "Погроза насильством людині чи її близьким. Приниження за національність, расу, віру, стать, орієнтацію чи інвалідність. Нацистські символи й гасла. Заклик до насильства",
      words: ["Блокування 30 днів", "Назавжди", "—"],
      steps: [[["suspension", 30]], [["suspension", null]]]
    },
    {
      n: 5,
      name: "Шахрайство",
      short: "Випрошує пароль, код чи гроші, дає підроблене посилання",
      what: "Випрошування пароля, коду чи грошей. Посилання на підроблений сайт",
      words: ["Назавжди", "—", "—"],
      steps: [[["suspension", null]]]
    },
    {
      n: 6,
      name: "Фальшиві профілі",
      short: "Обходить блокування або розсилає запити з багатьох профілів",
      what: "Профілі, створені, щоб обійти блокування, набридати людям чи накручувати рейтинг. Масова розсилка запитів чи запрошень",
      words: ["Назавжди", "—", "—"],
      steps: [[["suspension", null]]]
    },
    {
      n: 7,
      name: "Злам і підробка",
      short: "Намагається зламати сайт або підробляє бої",
      what: "Спроба зламати сайт чи зайти в чужий профіль. Підроблені бої або статистика",
      words: ["Назавжди", "—", "—"],
      steps: [[["suspension", null]]]
    },
    // By itself, without a decision and without a sanction: see report_insert in migration 0011.
    {
      n: 8,
      name: "Неправдиві скарги",
      short: "",
      automatic: true,
      what: "Три скарги за рік, які команда позначила завідомо неправдивими",
      words: ["30 днів без скарг", "Так само", "Так само"],
      steps: []
    }
  ];
  var OTHER = 0;

  // docs/js/report.js?v=my3uqjon
  var reportsOn = () => authConfig()?.moderation === true;
  var MAX = 500;
  var REASONS = RULES.filter((r) => !r.automatic);
  var ACCEPTED = ["Скаргу прийнято", "Якщо ваша попередня скарга на цю людину ще розглядається, нова не додається."];
  var UNSURE = "Не вдалося підтвердити, чи скаргу прийнято. Надіслати ще раз безпечно.";
  var refusal = (error, blockable) => ({
    rate_limited: ["clock", "На сьогодні досить", `Можна надіслати 5 скарг на добу.${blockable ? " Заблокувати людину можна будь-коли" : ""}`],
    reports_full: ["clock", "Сьогодні скарг забагато", `Спробуйте завтра.${blockable ? " Заблокувати людину можна вже зараз" : ""}`],
    reports_off: ["lock", `Скарги вимкнено${error.until ? ` до ${fmtDate2(error.until)}` : ""}`, `Три ваші скарги за рік виявились неправдивими.${blockable ? " Блокувати людей можна й далі" : ""}`],
    board_changed: ["refresh", "Рейтинг оновився, відкрийте його знову", "Скаргу не надіслано"]
  })[error.message];
  var problemHtml = (text) => `<div class="me-error">${icon2("alert")}<div><p role="alert">${text}</p></div></div>`;
  var closeButton = '<button class="btn" type="button" data-report-close>Закрити</button>';
  var formHtml = (players) => `<form class="me-form">
  ${players ? `<label class="me-lab">Гравець<select name="who">${players.map(({ label }, i) => `<option value="${i}">${esc2(label)}</option>`).join("")}</select></label>` : ""}
  <label class="me-lab">Що сталося<select name="rule" required aria-describedby="report-reason"><option value="" disabled selected>Виберіть причину</option>${REASONS.map((r) => `<option value="${r.n}">${r.n}. ${esc2(r.name)}</option>`).join("")}<option value="${OTHER}">Інше</option></select></label>
  <p class="muted small" id="report-reason" hidden></p>
  <label class="me-lab">Подробиці<span class="small" data-report-need>за бажанням, до ${MAX} символів</span><textarea name="text" rows="3" maxlength="${MAX}"></textarea><em class="me-count">0/${MAX}</em></label>
  <p class="me-note">${icon2("eye")}<span>Людина не дізнається, хто поскаржився, але після єдиного конфлікту може здогадатися сама. Не пишіть у тексті того, що видасть вас. Модератор бачить текст, але не ваше ім’я. <a class="report-rules" href="#/rules" target="_blank" rel="noopener">Правила</a></span></p>
  <div class="me-form-foot"><button class="btn gold" type="submit">Надіслати скаргу</button><button class="btn" type="button" data-report-close>Скасувати</button></div>
  <div data-report-problem></div></form>`;
  function openReport({ from: from2, api, live, to, players, name: name2, block, say: say2, fallback, stale }) {
    const host = from2.closest(".me-view");
    if (!host || host.querySelector("[data-report-dialog]")) return;
    const menu = from2.closest(".me-menu");
    const opener = menu ? menu.querySelector("summary") : from2;
    if (menu) menu.open = false;
    opener.focus({ preventScroll: true });
    const dialog = document.createElement("dialog");
    dialog.className = "me-dialog me-touch";
    dialog.dataset.reportDialog = "";
    dialog.setAttribute("aria-labelledby", "report-title");
    const title2 = name2 === null ? "Поскаржитись на ім’я" : name2 ? `Поскаржитись на «${esc2(name2)}»` : "Поскаржитись на профіль";
    dialog.innerHTML = `<h2 id="report-title">${title2}</h2>${formHtml(players)}`;
    host.append(dialog);
    const form = dialog.querySelector("form");
    const { rule: rule2, text, who } = form.elements;
    const submit = form.querySelector("[type=submit]");
    const problem = form.querySelector("[data-report-problem]");
    let sending = false;
    function check() {
      const chosen = REASONS.find((r) => r.n === Number(rule2.value));
      const hint = dialog.querySelector("#report-reason");
      hint.hidden = !chosen;
      hint.textContent = chosen?.short ?? "";
      const needed = rule2.value === String(OTHER);
      text.required = needed;
      text.setCustomValidity(needed && text.value && !text.value.trim() ? "Опишіть, що сталося" : "");
      form.querySelector("[data-report-need]").textContent = `${needed ? "обов’язково" : "за бажанням"}, до ${MAX} символів`;
      form.querySelector(".me-count").textContent = `${text.value.length}/${MAX}`;
    }
    function result(glyph, heading, detail, buttons) {
      dialog.querySelector("#report-title").remove();
      form.remove();
      dialog.removeAttribute("aria-labelledby");
      dialog.setAttribute("aria-label", heading);
      dialog.insertAdjacentHTML("beforeend", `<div tabindex="-1" role="status" data-report-result>${emptyHtml2(glyph, heading, detail)}</div><div class="me-form-foot">${buttons}</div>`);
      const words = dialog.querySelector("[data-report-result]");
      play2(words, appear);
      words.focus();
    }
    async function send2(event) {
      event.preventDefault();
      if (sending) return;
      const target = players ? { board: players[who.value].board } : { to };
      sending = true;
      submit.disabled = true;
      problem.innerHTML = "";
      let failed = null;
      try {
        await api("reports", "POST", { ...target, rule: Number(rule2.value), text: text.value.trim() }, UNSURE);
      } catch (error) {
        failed = error;
      }
      sending = false;
      if (!live() || failed?.message === "login_required") return;
      if (failed?.message === "board_changed") stale?.();
      const end = failed && refusal(failed, Boolean(block));
      const words = !failed ? ACCEPTED.join(". ") : end ? end[1] : failed.message === "unavailable" ? UNSURE : "Не вдалося надіслати скаргу";
      if (!dialog.open) return say2(words, Boolean(failed));
      if (!failed) {
        return result(
          "check",
          ...ACCEPTED.map((line, i) => i ? `${line} Про рішення ми не повідомляємо` : line),
          `${block ? '<button class="btn danger-t" type="button" data-report-block>Також заблокувати</button>' : ""}${closeButton}`
        );
      }
      if (end) return result(...end, closeButton);
      submit.disabled = false;
      problem.innerHTML = problemHtml(words);
      play2(problem.firstElementChild, appear, 200);
      submit.focus();
    }
    form.addEventListener("submit", send2);
    form.addEventListener("input", check);
    form.addEventListener("change", check);
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && event.repeat && event.target.closest("button")) event.preventDefault();
    });
    dialog.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button || event.detail > 1) return;
      if ("reportClose" in button.dataset) dialog.close();
      else if ("reportBlock" in button.dataset) {
        dialog.close();
        block();
      }
    });
    dialog.addEventListener("close", () => {
      dialog.remove();
      if (document.activeElement !== document.body) return;
      (opener.isConnected ? opener : fallback?.())?.focus({ preventScroll: true });
    }, { once: true });
    dialog.showModal();
  }

  // docs/js/friends.js
  var labels = {
    accept: "Прийняти",
    decline: "Відхилити",
    cancel: "Скасувати",
    remove: "Видалити",
    block: "Заблокувати",
    unblock: "Розблокувати",
    send: "Надіслати запит",
    report: "Поскаржитись"
  };
  var errors = {
    login_required: "Увійдіть знову, щоб продовжити",
    rate_limited: "Забагато спроб. Спробуйте пізніше",
    profile_name_required: "Задайте ім’я профілю в налаштуваннях",
    friend_limit: "Ви досягли ліміту друзів",
    outgoing_limit: "Ви досягли ліміту вихідних запитів",
    block_limit: "Ви досягли ліміту заблокованих профілів"
  };
  function loading(text) {
    return `<div class="me-loading" role="status"><span class="sr-only">${text}</span>${'<div class="sk" aria-hidden="true"></div>'.repeat(3)}</div>`;
  }
  function failure(title2, retry = "") {
    return `<div class="me-error">${icon2("alert")}<div><p role="alert">${title2}</p>${retry ? `<button class="btn sm" type="button" data-friends-retry="${retry}">${icon2("refresh")}Спробувати ще раз</button>` : ""}</div></div>`;
  }
  var actions = {
    none: ["send", [], ["block"]],
    incoming: ["accept", ["decline"], ["block"]],
    outgoing: ["cancel", [], ["block"]],
    friend: [null, [], ["remove", "block"]],
    blocked: ["unblock", [], []],
    self: [null, [], []]
  };
  var relationText = { self: "Ваш профіль", friend: "У друзях", incoming: "Запит до вас", outgoing: "Очікує відповіді", blocked: "Заблоковано вами" };
  var buttonTone = { accept: " gold", send: " gold", remove: " danger-t", block: " danger-t", report: " danger-t" };
  var REPORTABLE = ["friend", "incoming", "blocked"];
  var actionButton = (action, name2) => `<button class="btn sm${buttonTone[action] || ""}" type="button" ${action === "report" ? "data-report-open" : `data-friends-action="${action}"`} aria-label="${labels[action]} — ${esc2(name2)}">${labels[action]}</button>`;
  var menuHtml = (list, name2) => `<details class="me-menu" name="friends-more"><summary class="btn sm" aria-label="Інші дії — ${esc2(name2)}">${icon2("dots")}</summary><div>${list.map((action) => actionButton(action, name2)).join("")}</div></details>`;
  function actsHtml(relation, name2, view, hint = "") {
    const [main, secondary, menu] = actions[relation] || actions.self;
    const more2 = reportsOn() && REPORTABLE.includes(relation) ? ["report", ...menu] : menu;
    return `${hint || (main ? actionButton(main, name2) : "")}${secondary.map((action) => actionButton(action, name2)).join("")}${more2.length && view !== "listed" ? menuHtml(more2, name2) : ""}`;
  }
  function announce(box, text = "") {
    box.textContent = "";
    if (text) void box.offsetWidth;
    box.textContent = text;
  }
  function sectionKeys(event) {
    if (event.key === "Enter" && event.repeat && event.target.closest("button, summary, input")) return event.preventDefault();
    const menu = event.key === "Escape" && event.target.closest(".me-menu[open]");
    if (!menu) return;
    menu.open = false;
    menu.querySelector("summary").focus();
  }
  function cardName(person2, blockedList) {
    return blockedList ? "Заблокований профіль" : person2.name || "Профіль без імені";
  }
  function renderRows(rows, view, profile2, renderAvatar) {
    return `<ul class="rows">${rows.map(({ person: person2, since: since2, requested_at }, index) => {
      const blockedList = view === "blocks";
      const name2 = cardName(person2, blockedList);
      const [main] = actions[person2.relation] || actions.self;
      const hint = main === "send" && !profile2.display_name ? `<a href="#/me/settings">${errors.profile_name_required}</a>` : "";
      const when = since2 ? fmtDate2(since2) : requested_at ? fmtDate2(requested_at) : "";
      const note2 = view === "friends" && when ? `Друзі з ${when}` : view === "outgoing" ? "Очікує відповіді" : view === "incoming" && when ? `Запит від ${when}` : blockedList && when ? `Заблоковано ${when}` : when || relationText[person2.relation] || "";
      const avatar4 = blockedList ? `<span class="r-ico" aria-hidden="true">${icon2("user")}</span>` : renderAvatar(person2);
      const text = `<b>${esc2(name2)}</b>${note2 ? `<p class="muted small">${esc2(note2)}</p>` : ""}`;
      const who = person2.relation === "friend" ? `<a class="me-who" href="${friendHref(person2)}">${text}</a>` : `<div class="me-who">${text}</div>`;
      const acts = actsHtml(person2.relation, name2, view, hint);
      return `<li class="friends-person" data-friends-row="${index}" tabindex="-1">${avatar4}${who}${acts || view !== "listed" ? `<div class="me-acts">${acts}</div>` : ""}</li>`;
    }).join("")}</ul>`;
  }
  var friendHref = (person2) => `#/me/friends/${encodeURIComponent(person2.public_id)}`;

  // docs/js/friends.js?v=my3uqjon
  var unavailable = "Не вдалося виконати запит";
  var tooMany = ["Забагато запитів.", "Спробуйте за хвилину. Якщо не допоможе, денний обсяг перегляду вичерпано, він оновиться опівночі за UTC."];
  var errors2 = {
    login_required: "Увійдіть знову, щоб продовжити",
    rate_limited: "Забагато спроб. Спробуйте пізніше",
    profile_name_required: "Задайте ім’я профілю в налаштуваннях",
    friend_limit: "Ви досягли ліміту друзів",
    outgoing_limit: "Ви досягли ліміту вихідних запитів",
    block_limit: "Ви досягли ліміту заблокованих профілів"
  };
  var apiFor = (signal, live) => async (path, method = "GET", body, lost2) => {
    try {
      if (lost2) return await send("/api/me/" + path, { method, body, live, lost: lost2 });
      return await call("/api/me/" + path, { method, body, signal, withCsrf: method !== "GET" });
    } catch (error) {
      if (error.message === "login_required" && live()) location.hash = "#/auth/login";
      throw error;
    }
  };
  function loading2(text) {
    return `<div class="me-loading" role="status"><span class="sr-only">${text}</span>${'<div class="sk" aria-hidden="true"></div>'.repeat(3)}</div>`;
  }
  function failure2(title2, retry = "") {
    return `<div class="me-error">${icon2("alert")}<div><p role="alert">${title2}</p>${retry ? `<button class="btn sm" type="button" data-friends-retry="${retry}">${icon2("refresh")}Спробувати ще раз</button>` : ""}</div></div>`;
  }
  function errorMessage(error) {
    if (error?.message === "social_restricted") {
      return `Нові запити в друзі й запрошення вам недоступні ${error.until ? `до ${esc2(fmtDate2(error.until))}` : "без обмеження строку."} <a href="#/rules">Правила</a>`;
    }
    if (error?.message === "profile_name_required") {
      return `<a href="#/me/settings">${errors2.profile_name_required}</a>`;
    }
    return errors2[error?.message] || unavailable;
  }
  function cardName2(person2, blockedList) {
    return blockedList ? "Заблокований профіль" : person2.name || "Профіль без імені";
  }
  var friendHref2 = (person2) => `#/me/friends/${encodeURIComponent(person2.public_id)}`;

  // docs/js/ranking.js?v=my3uqjon
  var WINDOWS = [["d7", "7 днів"], ["d30", "30 днів"], ["b100", "100 боїв"]];
  var MINIMUM = { d7: 20, d30: 50, b100: 50 };
  var byId = (a, b) => a.person.public_id < b.person.public_id ? -1 : a.person.public_id > b.person.public_id ? 1 : 0;
  function ranked(rows, window2, sort, ascending = false) {
    const minimum = MINIMUM[window2];
    const value = (row) => row.windows?.[window2][sort] ?? null;
    const falling = (a, b) => (value(b) ?? -1) - (value(a) ?? -1) || byId(a, b);
    const has = (row) => value(row) !== null && row.windows[window2].battles >= minimum;
    const placed = rows.filter(has).sort(falling).map((row) => ({ ...row }));
    placed.forEach((row, i) => {
      row.place = i && value(row) === value(placed[i - 1]) ? placed[i - 1].place : i + 1;
    });
    if (ascending) placed.reverse();
    return [...placed, ...rows.filter((row) => !has(row)).sort(falling).map((row) => ({ ...row, place: null }))];
  }
  var SORTS = ["wn8", "winrate", "damage", "battles"];
  var sortsOf = (window2) => window2 === "b100" ? SORTS.filter((sort) => sort !== "battles") : SORTS;
  var standsApart = ({ rows, you }) => you?.place != null && !rows.some((row) => row.you);
  function missing({ you, minimum }, sort) {
    if (!you || you.place !== null) return null;
    if (you.battles === null) return "uncounted";
    if (you.battles < minimum) return "few";
    return sort === "wn8" && you.wn8 === null ? "wn8" : "days";
  }
  function rowKeys(rows) {
    const seen = /* @__PURE__ */ new Map();
    return rows.map(({ you, name: name2, avatar: avatar4 }) => {
      const look = you ? "you" : JSON.stringify([name2, avatar4.kind, avatar4.id ?? null]);
      seen.set(look, (seen.get(look) ?? 0) + 1);
      return `${look} ${seen.get(look)}`;
    });
  }
  var REPEATS = 50;
  var pauseBefore = (repeat) => Math.min(1e4, Math.round(1e3 * 1.15 ** repeat));
  function reader({ read, show, fail, repeats = { used: 0, most: REPEATS }, later = setTimeout, cancel = clearTimeout }) {
    let timer = null;
    let running = null;
    let again = false;
    let awake = true;
    let ended = false;
    async function run() {
      do {
        again = false;
        let answer = null;
        let error = null;
        try {
          answer = await read();
        } catch (e) {
          error = e;
        }
        if (ended) return;
        if (again) continue;
        if (error) fail(error);
        else if (show(answer) && awake && !ended && repeats.used < repeats.most) timer = later(now, pauseBefore(repeats.used++));
      } while (again);
    }
    function now() {
      if (ended) return Promise.resolve();
      awake = true;
      cancel(timer);
      timer = null;
      again = Boolean(running);
      running ??= run().finally(() => {
        running = null;
      });
      return running;
    }
    return {
      now,
      // Whether show() may promise that the numbers still change.
      get more() {
        return repeats.used < repeats.most;
      },
      sleep() {
        awake = false;
        cancel(timer);
        timer = null;
      },
      end() {
        ended = true;
        cancel(timer);
        timer = null;
      }
    };
  }

  // docs/js/ratings.js
  var COLUMNS = [["wn8", "WN8"], ["winrate", "Вінрейт"], ["damage", "Шкода"], ["battles", "Бої"]];
  var noteHtml = (name2, html) => `<p class="me-note">${icon2(name2)}<span>${html}</span></p>`;
  var basis = noteHtml("chart", "Враховано підтверджені бої основного акаунта, які записав TankPulse, також до прив’язки. 7 і 30 днів рахуються цілими добами за UTC, тому числа можуть трохи відрізнятися від вкладки «Статистика».");
  var NONE = '<span class="muted">—</span>';
  var headHtml = ({ sort, ascending }, sorts = SORTS) => `<tr><th scope="col" class="num"><span aria-hidden="true">№</span><span class="sr-only">Місце</span></th><th scope="col">Гравець</th>${COLUMNS.map(([key, label]) => sorts.includes(key) ? `<th scope="col" class="num"${sort === key ? ` aria-sort="${ascending ? "ascending" : "descending"}"` : ""}><button type="button" data-sort="${key}">${label}${sort === key ? ascending ? " ▲" : " ▼" : ""}</button></th>` : `<th scope="col" class="num">${label}</th>`).join("")}</tr>`;
  var tableHtml = (label, head2) => `<div class="me-table rt-table" tabindex="0" role="region" aria-label="${label}"><table><thead>${head2}</thead><tbody></tbody></table></div>`;
  var rowHtml = ({ i, place: place2, you, who, w, attributes = "" }) => `<tr${attributes} style="--i:${Math.min(i, 12)}"${you ? ' class="current"' : ""}><td class="num">${place2 ? fmt02(place2) : NONE}</td>
      <th scope="row">${who}</th>
      <td class="num">${w?.wn8 == null ? NONE : wn8Html2(w.wn8, "", "sm")}</td><td class="num">${w ? fmtPct2(w.winrate) : NONE}</td><td class="num">${w ? fmt02(w.damage) : NONE}</td><td class="num">${w ? fmt02(w.battles) : NONE}</td></tr>`;
  var personHtml = (person2, you, hint, renderAvatar) => `${renderAvatar(person2, "sm")}<span><b>${esc2(cardName2(person2))}</b>${you ? ' <span class="tag good">Ви</span>' : ""}${hint ? `<small>${esc2(hint)}</small>` : ""}</span>`;
  var LINK = `<div class="me-panel" data-ratings-top="link"><div class="me-sec"><h2>Вас ще немає в рейтингу</h2><a class="btn gold" href="#/me/games">${icon2("link")}Прив’язати WG-акаунт</a></div>
  <p class="muted">Місце рахується за боями основного WG-акаунта.</p></div>`;

  // docs/js/ratings.js?v=my3uqjon
  var COLUMNS2 = [["wn8", "WN8"], ["winrate", "Вінрейт"], ["damage", "Шкода"], ["battles", "Бої"]];
  var toFriends = '<a class="btn" href="#/me/friends">Перейти до друзів</a>';
  var noteHtml2 = (name2, html) => `<p class="me-note">${icon2(name2)}<span>${html}</span></p>`;
  var basis2 = noteHtml2("chart", "Враховано підтверджені бої основного акаунта, які записав TankPulse, також до прив’язки. 7 і 30 днів рахуються цілими добами за UTC, тому числа можуть трохи відрізнятися від вкладки «Статистика».");
  var periods = (active) => segment2("window", "Період", WINDOWS, active);
  function markPeriod(root, active) {
    for (const button of root.querySelectorAll("[data-window]")) {
      button.classList.toggle("on", button.dataset.window === active);
      button.setAttribute("aria-pressed", button.dataset.window === active);
    }
  }
  var NONE2 = '<span class="muted">—</span>';
  var loadFailure = (error, title2) => failure2(error.message === "rate_limited" ? tooMany.join(" ") : title2, "view");
  function freshHtml({ failed, updating, more: more2, time }) {
    const [glyph, text] = failed ? ["alert", failed === "rate_limited" ? "Забагато запитів, це попередні числа" : "Не вдалося оновити числа"] : updating ? ["refresh", more2 ? "Оновлюємо числа…" : "Частину чисел ще не оновлено"] : ["clock", `Числа станом на ${fmtClock(time)}`];
    return `<p class="me-note rt-fresh">${icon2(glyph)}<span>${text}</span>${failed ? '<button type="button" class="link-b" data-friends-retry="view">Спробувати ще раз</button>' : ""}</p>`;
  }
  function put(target, html, quiet) {
    if (target.shown === html) return false;
    target.shown = html;
    target.classList.toggle("rt-still", quiet);
    target.innerHTML = html;
    return true;
  }
  var headHtml2 = ({ sort, ascending }, sorts = SORTS) => `<tr><th scope="col" class="num"><span aria-hidden="true">№</span><span class="sr-only">Місце</span></th><th scope="col">Гравець</th>${COLUMNS2.map(([key, label]) => sorts.includes(key) ? `<th scope="col" class="num"${sort === key ? ` aria-sort="${ascending ? "ascending" : "descending"}"` : ""}><button type="button" data-sort="${key}">${label}${sort === key ? ascending ? " ▲" : " ▼" : ""}</button></th>` : `<th scope="col" class="num">${label}</th>`).join("")}</tr>`;
  var tableHtml2 = (label, head2) => `<div class="me-table rt-table" tabindex="0" role="region" aria-label="${label}"><table><thead>${head2}</thead><tbody></tbody></table></div>`;
  var rowHtml2 = ({ i, place: place2, you, who, w, attributes = "" }) => `<tr${attributes} style="--i:${Math.min(i, 12)}"${you ? ' class="current"' : ""}><td class="num">${place2 ? fmt02(place2) : NONE2}</td>
      <th scope="row">${who}</th>
      <td class="num">${w?.wn8 == null ? NONE2 : wn8Html2(w.wn8, "", "sm")}</td><td class="num">${w ? fmtPct2(w.winrate) : NONE2}</td><td class="num">${w ? fmt02(w.damage) : NONE2}</td><td class="num">${w ? fmt02(w.battles) : NONE2}</td></tr>`;
  var personHtml2 = (person2, you, hint, renderAvatar) => `${renderAvatar(person2, "sm")}<span><b>${esc2(cardName2(person2))}</b>${you ? ' <span class="tag good">Ви</span>' : ""}${hint ? `<small>${esc2(hint)}</small>` : ""}</span>`;
  function putRows(table3, html, keys, quiet) {
    const before = new Map(quiet ? [...table3.rows].map((row, i) => [table3.keys[i], row.offsetTop]) : []);
    table3.keys = keys;
    if (!put(table3, html, quiet)) return false;
    for (const [i, row] of quiet ? [...table3.rows].entries() : []) {
      const shift = before.has(keys[i]) ? before.get(keys[i]) - row.offsetTop : null;
      if (shift === null || Math.abs(shift) > innerHeight) play2(row, appear);
      else if (shift) play2(row, [{ transform: `translateY(${shift}px)` }, { transform: "none" }]);
    }
    return true;
  }
  var SHARE = `<div class="me-panel" data-ratings-top="share"><div class="me-sec"><h2>Друзі не бачать вашої статистики</h2><button class="btn gold" type="button" data-ratings-share>Відкрити друзям</button></div>
  <p class="muted">Друзі побачать у рейтингу й на вашій сторінці кількість боїв, WN8, вінрейт і середні показники за 7 днів, 30 днів та останні 100 боїв. Бої до прив’язки акаунта теж враховано. Закрити можна будь-коли в <a href="#/me/settings">налаштуваннях</a>.</p></div>`;
  var LINK2 = `<div class="me-panel" data-ratings-top="link"><div class="me-sec"><h2>Вас ще немає в рейтингу</h2><a class="btn gold" href="#/me/games">${icon2("link")}Прив’язати WG-акаунт</a></div>
  <p class="muted">Місце рахується за боями основного WG-акаунта.</p></div>`;
  function hintsOf({ place: place2, you, windows }, ui, { shared, updating }, hasGame) {
    const hints = [];
    if (!windows) hints.push(you && !hasGame ? "Немає WG-акаунта" : you && !updating ? "Боїв ще немає" : "Ще не пораховано");
    else if (windows[ui.window].battles < MINIMUM[ui.window]) hints.push(`${fmt02(windows[ui.window].battles)} з ${fmt02(MINIMUM[ui.window])} боїв`);
    else if (place2 === null) hints.push("WN8 не рахується");
    if (you && !shared) hints.push("Бачите лише ви");
    return hints.join(" · ");
  }
  function friendsRating({ shell, main, heading, body, feedback, alert, live, signal, ui, repeats, hasGame, onSocialChange, renderAvatar }) {
    const api = apiFor(signal, live);
    Object.assign(ui, { sort: "wn8", ascending: false });
    let answer = null;
    let doubt = false;
    let failed = null;
    let retrying = false;
    const friendRow = (row, i) => {
      const name2 = personHtml2(row.person, row.you, hintsOf(row, ui, answer, hasGame), renderAvatar);
      return rowHtml2({
        i,
        place: row.place,
        you: row.you,
        w: row.windows?.[ui.window],
        attributes: ` data-person="${esc2(row.person.public_id)}"`,
        who: row.you ? `<span class="rt-person">${name2}</span>` : `<a class="rt-person" href="${friendHref2(row.person)}">${name2}</a>`
      });
    };
    function drawRows(quiet) {
      const table3 = body.querySelector("tbody");
      const focused = table3.contains(document.activeElement) ? document.activeElement.closest("tr").dataset.person : null;
      const rows = ranked(answer.rows, ui.window, ui.sort, ui.ascending);
      if (putRows(table3, rows.map(friendRow).join(""), rows.map((row) => row.person.public_id), quiet) && focused) {
        ([...table3.rows].find((row) => row.dataset.person === focused)?.querySelector("a") ?? heading).focus({ preventScroll: true });
      }
      const few = rows.some((row) => row.windows && row.windows[ui.window].battles < MINIMUM[ui.window]);
      put(body.querySelector("[data-few]"), few ? noteHtml2("info", `Місце з’являється від ${MINIMUM[ui.window]} боїв за вибраний період`) : "", quiet);
    }
    function drawFresh() {
      const target = body.querySelector("[data-fresh]");
      if (target) put(target, freshHtml({ failed, updating: answer.updating, more: numbers2.more, time: answer.as_of }), true);
    }
    function drawTop2(quiet) {
      const kind = !answer ? "" : !hasGame ? "link" : answer.shared ? "" : "share";
      const old = shell.querySelector("[data-ratings-top]");
      if ((old?.dataset.ratingsTop ?? "") === kind) return;
      const held = old?.contains(document.activeElement);
      old?.remove();
      if (kind) {
        main.insertAdjacentHTML("beforebegin", kind === "link" ? LINK2 : SHARE);
        if (!quiet) play2(shell.firstElementChild, appear);
      }
      if (held) heading.focus({ preventScroll: true });
    }
    function draw2(quiet) {
      const sec2 = main.querySelector(".me-sec");
      const table3 = answer?.rows.length > 1;
      if (!table3) sec2.querySelector(".me-seg")?.remove();
      else if (!sec2.querySelector(".me-seg")) sec2.insertAdjacentHTML("beforeend", periods(ui.window));
      drawTop2(quiet);
      if (table3 && body.querySelector("table")) {
        drawRows(quiet);
      } else if (table3) {
        body.shown = null;
        body.innerHTML = `<div class="rt-stack">${tableHtml2("Рейтинг друзів", headHtml2(ui))}
        <div data-few></div>${basis2}<div data-fresh></div></div>`;
        drawRows(false);
        play2(body.firstElementChild, appear);
      } else {
        const html = !answer ? "" : answer.friends === 0 ? emptyHtml2("users", "Поки немає друзів", "Додайте друга, і тут з’явиться ваш рейтинг", toFriends) : emptyHtml2("trophy", "Поки немає з ким змагатися", "Тут з’являться друзі, які відкрили вам статистику", toFriends);
        if (put(body, html, false)) play2(body.firstElementChild, appear);
      }
      drawFresh();
    }
    function settle() {
      if (!retrying) return;
      retrying = false;
      (shell.querySelector("[data-friends-retry]") ?? heading).focus({ preventScroll: true });
    }
    const numbers2 = reader({
      repeats,
      async read() {
        const value = await api("ratings/friends");
        if (value.rows.length < 2) value.friends = (await onSocialChange())?.friends ?? answer?.friends;
        return value;
      },
      show(value) {
        if (!live()) return false;
        const quiet = Boolean(answer);
        answer = value;
        failed = null;
        if (doubt && value.shared) alert.innerHTML = "";
        doubt = false;
        draw2(quiet);
        settle();
        return value.updating && !document.hidden;
      },
      fail(error) {
        if (!live() || error.message === "login_required") return;
        failed = error.message;
        if (answer?.rows.length > 1) drawFresh();
        else {
          answer = null;
          draw2(true);
          put(body, loadFailure(error, "Не вдалося завантажити рейтинг"), false);
        }
        settle();
      }
    });
    async function share(button) {
      button.disabled = true;
      feedback.textContent = "";
      alert.innerHTML = "";
      doubt = false;
      try {
        await api("privacy", "PATCH", { stats: "friends" }, "Не вдалося підтвердити, що статистику відкрито друзям. Перевірте в «Налаштуваннях».");
      } catch (error) {
        if (!live()) return;
        alert.innerHTML = failure2(errorMessage(error));
        button.disabled = false;
        button.focus();
        doubt = true;
        return void numbers2.now();
      }
      if (!live()) return;
      feedback.textContent = "Статистику відкрито друзям";
      if (answer) {
        answer.shared = true;
        draw2(true);
      }
      heading.focus({ preventScroll: true });
      void numbers2.now();
    }
    function click(button) {
      const { window: period, sort } = button.dataset;
      if ("ratingsShare" in button.dataset) return void share(button);
      if (button.dataset.friendsRetry) {
        retrying = true;
        failed = null;
        if (answer) drawFresh();
        else put(body, loading2("Завантажуємо рейтинг…"), false);
        heading.focus({ preventScroll: true });
        return void numbers2.now();
      }
      if (period) {
        ui.window = period;
        markPeriod(main, period);
        if (body.querySelector("tbody")) drawRows(false);
      }
      if (sort) {
        ui.ascending = ui.sort === sort ? !ui.ascending : false;
        ui.sort = sort;
        body.querySelector("thead").innerHTML = headHtml2(ui);
        body.querySelector(`[data-sort="${sort}"]`).focus({ preventScroll: true });
        drawRows(false);
      }
    }
    return { click, refresh: numbers2.now, sleep: numbers2.sleep, end: () => {
      numbers2.end();
      answer = null;
    } };
  }

  // docs/js/history.js
  var DAY = 86400;
  var timeShort = new Intl.DateTimeFormat("uk-UA", { hour: "2-digit", minute: "2-digit" });
  var dayLong = new Intl.DateTimeFormat("uk-UA", { weekday: "short", day: "numeric", month: "short" });
  var forms = new Intl.PluralRules("uk");
  var battlesText = (n) => `${fmt02(n)} ${{ one: "бій", few: "бої" }[forms.select(n)] ?? "боїв"}`;
  function resultHtml(b) {
    if (b.battles > 1) return `<span class="res multi">${battlesText(b.battles)} разом · ${fmt02(b.wins)}П / ${fmt02(b.losses)}Н</span>`;
    if (b.wins) return '<span class="res win">Перемога</span>';
    return b.losses ? '<span class="res loss">Поразка</span>' : '<span class="res draw">Нічия</span>';
  }
  function battleHead(sort, more2 = "") {
    const recent2 = sort === "recent" || sort === "oldest";
    return `<div class="me-bhead"><div><button type="button" data-sort="time" aria-pressed="${recent2}" class="${recent2 ? "sorted" : ""}">Час${recent2 ? sort === "oldest" ? " ▲" : " ▼" : ""}</button></div>
      <div>Танк</div><div>Результат</div><div class="num"><button type="button" data-sort="damage" aria-pressed="${sort === "damage"}" class="${sort === "damage" ? "sorted" : ""}">Шкода${sort === "damage" ? " ▼" : ""}</button></div>
      <div class="num">Фраги</div><div class="num">Засвіти</div><div class="num">Досвід</div><div class="num">WN8</div>${more2}</div>`;
  }
  function battleRows(items, state2, lastDay, sorted, { more: more2 = () => "", dayOf = (ts) => Math.floor(ts / DAY) } = {}) {
    let previous = lastDay;
    const html = items.map((b, i) => {
      const day2 = dayOf(b.ts);
      const separator = sorted && day2 !== previous ? `<div class="me-daysep">${esc2(dayLong.format(b.ts * 1e3))}</div>` : "";
      previous = day2;
      return `${separator}<article class="me-battle" style="--i:${Math.min(i, 12)}"><div class="c-t">${timeShort.format(b.ts * 1e3)}</div><div class="c-k">${tankHtml2(state2.veh, b.tank_id, false)}</div>
      <div class="c-r">${resultHtml(b)}</div>
      <div class="c-d num"><span class="l">Шкода</span>${fmt02(b.damage)}</div><div class="c-f num"><span class="l">Фраги</span>${fmt02(b.frags)}</div>
      <div class="c-s num"><span class="l">Засвіти</span>${fmt02(b.spotted)}</div><div class="c-x num"><span class="l">Досвід</span>${fmt02(b.xp)}</div>
      <div class="c-w num">${wn8Html2(summarize([b], state2.ev).wn8, "", "sm")}</div>${more2(b)}</article>`;
    }).join("");
    return { html, lastDay: previous };
  }
  var NOTHING = emptyHtml2("list", "Боїв для показу немає", "Друг ще не відкрив історію або поки не має записаних боїв");
  var NO_MATCH = emptyHtml2("search", "Боїв за цими умовами немає.", "Змініть або скиньте фільтри.", '<button type="button" class="btn" data-reset>Скинути фільтри</button>');

  // docs/js/progress.js?v=my3uqjon
  var DAY2 = 86400;
  var WEEK = 7 * DAY2;
  var BADGES = [
    ["battles", [10, 100, 500, 2e3, 5e3, 15e3]],
    ["wins", [5, 50, 250, 1e3, 2500, 7500]],
    ["damage", [1e4, 1e5, 5e5, 25e5, 75e5, 2e7]],
    ["frags", [10, 100, 500, 2e3, 5e3, 15e3]],
    ["spotted", [10, 100, 500, 2500, 7500, 2e4]],
    ["survived", [5, 30, 150, 600, 1500, 5e3]],
    ["def", [50, 500, 2500, 1e4, 25e3, 75e3]]
  ];

  // docs/js/achievements.js?v=my3uqjon
  var STEPS = Object.fromEntries(BADGES);
  var ALL_STEPS = BADGES.reduce((n, [, steps]) => n + steps.length, 0);
  var dayMonth = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", timeZone: "UTC" });
  var dayShort = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "short", timeZone: "UTC" });
  var only = (inner) => `<section class="me-panel">${inner}</section>`;
  var FRIEND_NOTHING = only(emptyHtml2("medal", "Нагород для показу немає", "Друг ще не відкрив їх або поки не має записаних боїв"));

  // docs/js/players.js?v=my3uqjon
  var settings = (text) => `<a href="#/me/settings">${text}</a>`;
  var LEAVING = `Вийти можна будь-коли, це діє одразу. Статистика для друзів лишиться відкритою, закрити її можна в ${settings("налаштуваннях")}.`;
  var lost = (what) => `Не вдалося підтвердити ${what}. Відкрийте рейтинг усіх гравців і перевірте.`;
  var PERIOD = { d7: "за 7 днів", d30: "за 30 днів", b100: "за останніми боями" };
  var MEMBER = `<div class="me-sec"><h2>Ваша участь <span class="tag good"><i class="dot-s"></i>Берете участь</span></h2><button class="btn" type="button" data-ratings-leave>Вийти з рейтингу</button></div>
  <p class="muted" data-ratings-text></p>`;
  var LINK3 = `<div class="me-sec"><h2>Вас ще немає в рейтингу</h2><a class="btn gold" href="#/me/games">${icon2("link")}Прив’язати WG-акаунт</a></div>
  <p class="muted">Місце рахується за боями основного WG-акаунта. Після прив’язки тут можна буде взяти участь.</p>`;
  var NAME = `<div class="me-sec"><h2 tabindex="-1">Взяти участь</h2><a class="btn gold" href="#/me/settings">Задати ім’я</a></div>
  <p class="muted">Спершу задайте ім’я профілю. У рейтингу його побачать усі, хто увійшов у TankPulse.</p>`;
  var joinHtml = ({ open, name: name2 }, sameNick) => `<div class="me-sec"><h2 tabindex="-1">Взяти участь</h2></div>
  <p class="muted">Усі, хто увійшов у TankPulse, побачать ваше місце, ім’я, аватар, кількість боїв, WN8, вінрейт і середню шкоду за 7 днів, 30 днів та останні 100 боїв. Бої до прив’язки акаунта теж враховано. Танків та історії боїв рейтинг не показує. Вийти можна будь-коли, це діє одразу. Згода стосується профілю: після від’єднання акаунта вона лишається й діє для наступного основного.</p>
  ${open ? "" : `<p><b>Статистика також відкриється друзям.</b> <span class="muted">Вони побачать її на вашій сторінці й у рейтингу друзів. Після виходу з рейтингу вона лишиться відкритою, закрити її можна в ${settings("налаштуваннях")}.</span></p>`}
  ${sameNick ? noteHtml2("alert", `Ваше ім’я збігається з ніком у грі, тож усі побачать нік <b>${esc2(name2)}</b>. ${settings("Змінити ім’я")}`) : noteHtml2("user", `Вас побачать як <b>${esc2(name2)}</b>. ${settings("Змінити ім’я")}`)}
  <div class="me-form-foot"><button class="btn gold" type="button" data-ratings-join="${open ? "" : "stats"}">Взяти участь</button></div>`;
  function playersRating({ shell, main, heading, body, feedback, alert, live, signal, ui, repeats, hasGame, games: games2, profile: profile2, renderAvatar }) {
    const api = apiFor(signal, live);
    Object.assign(ui, { sort: "wn8", ascending: false });
    let answer = null;
    let part = null;
    let terms = null;
    let asked = false;
    let wanted = null;
    let failed = null;
    let retrying = false;
    let busy = false;
    async function readTerms() {
      try {
        const [{ categories }, mine] = await Promise.all([api("privacy"), api("profile")]);
        return { open: categories.some(({ category, level }) => category === "stats" && level !== "private"), name: mine.profile.display_name };
      } catch {
        return null;
      }
    }
    function reason() {
      if (!hasGame) return 'Щоб мати місце, <a href="#/me/games">прив’яжіть WG-акаунт</a>. ';
      if (!part.you) return "";
      const why = missing(part, part.sort);
      if (why === "uncounted") return "Ваші бої ще не пораховано, місце з’явиться згодом. ";
      if (why === "few") return `Місця ${PERIOD[part.window]} ще немає: потрібно від ${fmt02(part.minimum)} боїв, у вас ${fmt02(part.you.battles)}. `;
      if (why === "wn8") return "Місця за WN8 немає: для ваших танків його не порахувати. Виберіть інше сортування. ";
      if (why === "days") return "Місця немає: останній бій був понад 30 днів тому. Після нового бою воно повернеться. ";
      return "Ваш рядок бачать усі, хто увійшов у TankPulse. ";
    }
    function drawTop2(quiet) {
      const sameNick = terms?.name && games2.some((game2) => game2.nickname?.toLowerCase() === terms.name.toLowerCase());
      const html = part.joined ? MEMBER : !hasGame ? LINK3 : !terms ? "" : terms.name ? joinHtml(terms, sameNick) : NAME;
      let top2 = shell.querySelector("[data-ratings-top]");
      if ((top2?.shown ?? "") !== html) {
        const held = top2?.contains(document.activeElement);
        top2?.remove();
        if (html) {
          main.insertAdjacentHTML("beforebegin", `<div class="me-panel" data-ratings-top="${part.joined ? "member" : "join"}">${html}</div>`);
          top2 = shell.firstElementChild;
          top2.shown = html;
          if (!quiet) play2(top2, appear);
        }
        if (held) heading.focus({ preventScroll: true });
      }
      if (part.joined) put(top2.querySelector("[data-ratings-text]"), reason() + LEAVING, true);
    }
    async function check(agreed) {
      const now = await readTerms();
      if (!now) return new Error("unavailable");
      terms = now;
      if (!now.name) return new Error("profile_name_required");
      if (agreed.open && !now.open) return new Error("stats_required");
      return now.open !== agreed.open || now.name !== agreed.name ? new Error("terms_changed") : null;
    }
    async function change(button, joining) {
      const levels = joining ? { leaderboard: "public", ...button.dataset.ratingsJoin === "stats" && { stats: "friends" } } : { leaderboard: "private" };
      busy = true;
      button.disabled = true;
      feedback.textContent = "";
      alert.innerHTML = "";
      wanted = null;
      const later = laterNotice();
      let refused = joining ? await check(terms) : null;
      if (!live()) return void later("Участь у рейтингу всіх гравців не ввімкнено: ви перейшли на іншу сторінку.");
      try {
        if (!refused) await api("privacy", "PATCH", levels, lost(joining ? "участь у рейтингу" : "вихід з рейтингу"));
      } catch (error) {
        refused = error;
      }
      if (!live()) return;
      busy = false;
      asked = false;
      if (!refused) {
        feedback.textContent = joining ? "Ви берете участь у рейтингу" : "Вас прибрано з рейтингу";
        terms = { open: true, name: part.you?.name ?? terms?.name ?? profile2.display_name };
        part = { ...part, joined: joining, you: null };
        if (answer) answer = { ...answer, you: null, rows: answer.rows.filter((row) => !row.you) };
      } else if (refused.message === "stats_required") {
        alert.innerHTML = failure2("Участь не ввімкнено: вашу статистику тим часом закрито. Прочитайте оновлений текст");
        terms = { ...terms, open: false };
      } else if (refused.message === "terms_changed") {
        alert.innerHTML = failure2("Участь не ввімкнено: дані вашого профілю тим часом змінилися. Прочитайте оновлений текст");
      } else {
        alert.innerHTML = failure2(errorMessage(refused));
        if (refused.message === "profile_name_required") terms = { ...terms, name: null };
        else wanted = joining;
      }
      button.disabled = false;
      drawTop2(!refused);
      if (answer) drawBody(true);
      (button.isConnected ? button : refused && shell.querySelector("[data-ratings-top] h2[tabindex]") || heading).focus({ preventScroll: true });
      void numbers2.now();
    }
    const find = (selector) => body.querySelector(selector);
    const personRow = (row, i) => rowHtml2({ i, place: row.place, you: row.you, w: row, who: `<span class="rt-person">${personHtml2(row, row.you, "", renderAvatar)}</span>` });
    function drawBody(quiet) {
      const held = body.contains(document.activeElement);
      if (!find("[data-slot]")) {
        body.shown = null;
        body.innerHTML = `<div class="rt-stack"><div data-slot></div><div data-report-slot></div><div data-wait></div><div data-terms></div>${basis2}<div data-fresh></div></div>`;
        play2(body.firstElementChild, appear);
      }
      put(find("[data-wait]"), "", true);
      body.style.minHeight = "";
      const { rows, you, minimum } = answer;
      const slot = find("[data-slot]");
      if (!rows.length && !standsApart(answer)) {
        put(slot, emptyHtml2("trophy", "Рейтинг ще порожній", `Тут з’являться гравці, які погодилися взяти участь і мають від ${fmt02(minimum)} боїв`), quiet);
      } else {
        if (!find("tbody")) {
          slot.shown = null;
          slot.innerHTML = tableHtml2("Рейтинг усіх гравців", headHtml2(ui, sortsOf(ui.window)));
        }
        const list = standsApart(answer) ? [...rows, you] : rows;
        const html = list.map(personRow);
        const keys = rowKeys(list);
        if (list !== rows) {
          html.splice(-1, 0, '<tr class="rt-gap"><td colspan="6">Ваше місце</td></tr>');
          keys.splice(-1, 0, "gap");
        }
        putRows(find("tbody"), html.join(""), keys, quiet);
      }
      put(find("[data-report-slot]"), reportsOn() && others().length ? `<p class="me-note rt-fresh">${icon2("flag")}<span>Чиєсь ім’я порушує правила? <button type="button" class="link-b" data-report-board>Поскаржитись на ім’я</button></span></p>` : "", true);
      put(find("[data-terms]"), noteHtml2("info", `Тут до 100 перших місць серед тих, хто погодився взяти участь. Потрібно від ${fmt02(minimum)} боїв за вибраний період і хоча б один бій за останні 30 днів`), true);
      drawFresh();
      if (held && !body.contains(document.activeElement)) heading.focus({ preventScroll: true });
    }
    const others = () => answer?.rows.filter((row) => !row.you) ?? [];
    function report(button) {
      const { window: period, sort } = answer ?? {};
      const players = others().map(({ place: place2, name: name2 }) => ({ label: `${place2}. ${name2 ?? "Профіль без імені"}`, board: { period, sort, place: place2, name: name2 } }));
      if (!players.length) return;
      openReport({
        from: button,
        api,
        live,
        players,
        name: null,
        say: (text, failed2) => {
          if (failed2) alert.innerHTML = failure2(text);
          else feedback.textContent = text;
        },
        fallback: () => heading,
        stale: () => void numbers2.now()
      });
    }
    function drawFresh() {
      const target = find("[data-fresh]");
      if (target) put(target, answer ? freshHtml({ failed, updating: answer.updating, more: numbers2.more, time: answer.as_of }) : "", true);
    }
    function choose(change2) {
      Object.assign(ui, change2);
      if (!sortsOf(ui.window).includes(ui.sort)) ui.sort = "wn8";
      answer = null;
      failed = null;
      feedback.textContent = "";
      markPeriod(main, ui.window);
      if (find("[data-slot]")) {
        body.style.minHeight = `${body.getBoundingClientRect().height}px`;
        if (find("tbody")) {
          find("thead").innerHTML = headHtml2(ui, sortsOf(ui.window));
          find("tbody").shown = null;
          find("tbody").replaceChildren();
        } else put(find("[data-slot]"), "", true);
        put(find("[data-wait]"), loading2("Завантажуємо рейтинг…"), false);
        put(find("[data-report-slot]"), "", true);
        drawFresh();
      } else put(body, loading2("Завантажуємо рейтинг…"), false);
      void numbers2.now();
    }
    function settle() {
      if (!retrying) return;
      retrying = false;
      (shell.querySelector("[data-friends-retry]") ?? heading).focus({ preventScroll: true });
    }
    const numbers2 = reader({
      repeats,
      async read() {
        const { window: window2, sort } = ui;
        const value = await api(`ratings/global?${new URLSearchParams({ window: window2, sort })}`);
        const known = value.joined || !hasGame || asked ? null : await readTerms();
        return { ...value, window: window2, sort, known };
      },
      show(value) {
        if (!live() || busy) return false;
        const quiet = Boolean(answer);
        answer = value;
        failed = null;
        if (!value.joined && value.known) terms = value.known;
        asked = !value.joined && (asked || Boolean(value.known));
        if (wanted === value.joined) alert.innerHTML = "";
        wanted = null;
        const first = !part;
        part = value;
        drawTop2(!first);
        drawBody(quiet);
        settle();
        return value.updating && !document.hidden;
      },
      fail(error) {
        if (!live() || busy || error.message === "login_required") return;
        failed = error.message;
        if (answer) drawFresh();
        else {
          const held = body.contains(document.activeElement);
          body.style.minHeight = "";
          put(body, loadFailure(error, "Не вдалося завантажити рейтинг"), false);
          if (held) heading.focus({ preventScroll: true });
        }
        settle();
      }
    });
    function click(button, event) {
      const { window: period, sort } = button.dataset;
      if ("reportBoard" in button.dataset) return void report(button);
      if ("ratingsJoin" in button.dataset || "ratingsLeave" in button.dataset) {
        if (event.detail > 1 || busy) return;
        return void change(button, "ratingsJoin" in button.dataset);
      }
      if (button.dataset.friendsRetry) {
        retrying = true;
        failed = null;
        if (answer) drawFresh();
        else put(body, loading2("Завантажуємо рейтинг…"), false);
        heading.focus({ preventScroll: true });
        return void numbers2.now();
      }
      if (period && period !== ui.window) choose({ window: period });
      if (sort && sort !== ui.sort) {
        choose({ sort });
        find(`[data-sort="${sort}"]`)?.focus({ preventScroll: true });
      }
    }
    return {
      click,
      busy: () => busy,
      refresh() {
        asked = false;
        return numbers2.now();
      },
      sleep: numbers2.sleep,
      end() {
        numbers2.end();
        answer = part = terms = null;
        body.style.minHeight = "";
      }
    };
  }

  // docs/js/boards.js?v=my3uqjon
  var BOARDS = {
    friends: { tab: "Друзі", title: "Рейтинг друзів", path: "#/me/ratings", make: friendsRating },
    all: { tab: "Усі гравці", title: "Рейтинг усіх гравців", path: "#/me/ratings/all", make: playersRating }
  };
  var KEYS = Object.keys(BOARDS);

  // docs/js/moderation-cases.js?v=my3uqjon
  var LOOKALIKE = Object.fromEntries([..."аеіорсухѕјАВЕІКМНОРСТУХЅЈ"].map((c, i) => [c, "aeiopcyxsjABEIKMHOPCTYXSJ"[i]]));

  // docs/js/history.js?v=my3uqjon
  var timeShort2 = new Intl.DateTimeFormat("uk-UA", { hour: "2-digit", minute: "2-digit" });
  var dayLong2 = new Intl.DateTimeFormat("uk-UA", { weekday: "short", day: "numeric", month: "short" });
  var forms2 = new Intl.PluralRules("uk");
  var NOTHING2 = emptyHtml2("list", "Боїв для показу немає", "Друг ще не відкрив історію або поки не має записаних боїв");
  var NO_MATCH2 = emptyHtml2("search", "Боїв за цими умовами немає.", "Змініть або скиньте фільтри.", '<button type="button" class="btn" data-reset>Скинути фільтри</button>');

  // docs/js/friend.js?v=my3uqjon
  var back = `<a class="link-b rt-back" href="#/me/friends">${icon2("back")}До друзів</a>`;

  // docs/js/profile.js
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
  var SECTION_IDS = [...SECTIONS.map(([key]) => key), "notifications", "achievements", "moderation"];
  var EMBLEMS = [
    '<path d="M4 18h16l-2 3H6z"/><path d="M7 18v-5h8l2 5"/><path d="M11 13v-3h3M14 11.5h6"/>',
    '<path d="M12 3l8 4v6c0 4-3 7-8 8-5-1-8-4-8-8V7z"/>',
    '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
    '<path d="M12 3l2.5 6H21l-5 4 2 7-6-4-6 4 2-7-5-4h6.5z"/>',
    '<path d="M3 17l5-9 4 6 3-4 6 7z"/>',
    '<path d="M5 20V8l7-5 7 5v12"/><path d="M9 20v-6h6v6"/>',
    '<path d="M4 12h16M12 4v16"/><circle cx="12" cy="12" r="7"/>',
    '<path d="M6 4v16M6 5h12l-3 4 3 4H6"/>',
    '<path d="M12 3c4 4 6 7 6 10a6 6 0 0 1-12 0c0-3 2-6 6-10z"/>',
    '<path d="M3 12l9-8 9 8-9 8z"/>',
    '<path d="M4 8l8-4 8 4-8 4zM4 12l8 4 8-4M4 16l8 4 8-4"/>',
    '<circle cx="9" cy="9" r="4"/><circle cx="16" cy="16" r="4"/>',
    '<path d="M4 20L12 4l8 16-8-4z"/>',
    '<path d="M12 3v18M3 12h18M6 6l12 12M18 6L6 18"/>',
    '<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 12h6"/>',
    '<path d="M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z"/>'
  ];
  var HUES = [32, 210, 150, 8, 265, 190, 340, 85, 20, 230, 120, 300, 50, 170, 0, 250];
  var dayShort2 = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "short", timeZone: "UTC" });
  var dayShortLocal = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "short" });
  function reveal(container) {
    container.querySelectorAll(":scope > .me-panel, :scope > form, .me-grid > *, .me-two > .me-panel, .me-two > form, .me-stack > .me-panel").forEach((el, i) => {
      el.classList.add("rise");
      el.style.setProperty("--i", Math.min(i, 8));
    });
  }
  function avatar3(profile2, size = "") {
    const { kind, id: id2 } = profile2.avatar;
    if (kind === "builtin" && EMBLEMS[id2 - 1]) {
      return `<span class="ava ${size}" style="--h:${HUES[id2 - 1]}" data-avatar="${Number(id2)}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${EMBLEMS[id2 - 1]}</svg></span>`;
    }
    let hue2 = 0;
    for (const ch of profile2.name || "?") hue2 = (hue2 * 31 + ch.codePointAt(0)) % 360;
    return `<span class="ava ${size}" style="--h:${hue2}" data-avatar="0" aria-hidden="true">${esc2(profile2.initials || "?")}</span>`;
  }

  // docs/js/auth.js
  var accountChanges2 = new BroadcastChannel("tankpulse-account-change");
  var INVITE_LIFE2 = 30 * 6e4;
  var lastRefresh2 = Date.now();
  var authPage = (title2, inner) => `<div class="page-head rise"><div><h1>${esc2(title2)}</h1></div></div>
  <div class="auth rise">${inner}</div>`;

  // docs/js/achievements.js
  var STEPS2 = Object.fromEntries(BADGES);
  var ALL_STEPS2 = BADGES.reduce((n, [, steps]) => n + steps.length, 0);
  var dayMonth2 = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", timeZone: "UTC" });
  var dayShort3 = new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "short", timeZone: "UTC" });
  var levelRing = (level, share) => ring2("var(--gold)", share, `<b>${num2(level)}</b><span>рівень</span>`);
  var only2 = (inner) => `<section class="me-panel">${inner}</section>`;
  var FRIEND_NOTHING2 = only2(emptyHtml2("medal", "Нагород для показу немає", "Друг ще не відкрив їх або поки не має записаних боїв"));

  // docs/js/wn8.js
  function wn8FromRatios2({ rDAMAGE, rSPOT, rFRAG, rDEF, rWIN }) {
    const rWINc = Math.max(0, (rWIN - 0.71) / (1 - 0.71));
    const rDAMAGEc = Math.max(0, (rDAMAGE - 0.22) / (1 - 0.22));
    const rFRAGc = Math.max(0, Math.min(rDAMAGEc + 0.2, (rFRAG - 0.12) / (1 - 0.12)));
    const rSPOTc = Math.max(0, Math.min(rDAMAGEc + 0.1, (rSPOT - 0.38) / (1 - 0.38)));
    const rDEFc = Math.max(0, Math.min(rDAMAGEc + 0.1, (rDEF - 0.1) / (1 - 0.1)));
    return 980 * rDAMAGEc + 210 * rDAMAGEc * rFRAGc + 155 * rFRAGc * rSPOTc + 75 * rDEFc * rFRAGc + 145 * Math.min(1.8, rWINc);
  }
  function summarize2(rows, ev2) {
    const s = {
      battles: 0,
      wins: 0,
      losses: 0,
      damage: 0,
      spotted: 0,
      frags: 0,
      def: 0,
      survived: 0,
      xp: 0,
      wn8: null,
      wn8Battles: 0,
      missing: [],
      missingBattles: 0
    };
    const a = { battles: 0, wins: 0, damage: 0, spotted: 0, frags: 0, def: 0 };
    const e = { damage: 0, spotted: 0, frags: 0, def: 0, win: 0 };
    for (const r of rows) {
      const b = Number(r.battles) || 0;
      if (b <= 0) continue;
      s.battles += Number(r.battles) || 0;
      s.wins += Number(r.wins) || 0;
      s.losses += Number(r.losses) || 0;
      s.damage += Number(r.damage) || 0;
      s.spotted += Number(r.spotted) || 0;
      s.frags += Number(r.frags) || 0;
      s.def += Number(r.def) || 0;
      s.survived += Number(r.survived) || 0;
      s.xp += Number(r.xp) || 0;
      const x = ev2 && ev2[r.tank_id];
      if (!x) {
        s.missing.push(r.tank_id);
        s.missingBattles += b;
        continue;
      }
      a.battles += b;
      a.wins += Number(r.wins) || 0;
      a.damage += Number(r.damage) || 0;
      a.spotted += Number(r.spotted) || 0;
      a.frags += Number(r.frags) || 0;
      a.def += Number(r.def) || 0;
      e.damage += x[0] * b;
      e.spotted += x[1] * b;
      e.frags += x[2] * b;
      e.def += x[3] * b;
      e.win += x[4] * b;
    }
    s.wn8Battles = a.battles;
    if (a.battles > 0) {
      s.wn8 = wn8FromRatios2({
        rDAMAGE: a.damage / e.damage,
        rSPOT: a.spotted / e.spotted,
        rFRAG: a.frags / e.frags,
        rDEF: a.def / e.def,
        // winrate% / expWinRate == (100·wins/battles) / (Σ expWin·b / battles)
        rWIN: 100 * a.wins / e.win
      });
    }
    return s;
  }

  // design/navigation/tanks.json
  var tanks_default = { veh: { "1": { n: "T-34", fn: "T-34", t: 5, c: "mediumTank", na: "ussr", p: 0 }, "33": { n: "T14", fn: "T14", t: 5, c: "heavyTank", na: "usa", p: 1 }, "513": { n: "IS", fn: "IS", t: 7, c: "heavyTank", na: "ussr", p: 0 }, "529": { n: "Tiger I", fn: "Tiger I", t: 7, c: "heavyTank", na: "germany", p: 0 }, "2417": { n: "TVP T 50/51", fn: "TVP T 50/51", t: 10, c: "mediumTank", na: "czech", p: 0 }, "2433": { n: "Kranvagn", fn: "Kranvagn", t: 10, c: "heavyTank", na: "sweden", p: 0 }, "2561": { n: "T-34-85", fn: "T-34-85", t: 6, c: "mediumTank", na: "ussr", p: 0 }, "2721": { n: "Progetto 65", fn: "Progetto M40 mod. 65", t: 10, c: "mediumTank", na: "italy", p: 0 }, "2929": { n: "Vz. 55", fn: "Vz. 55", t: 10, c: "heavyTank", na: "czech", p: 0 }, "2977": { n: "Rinoceronte", fn: "Rinoceronte", t: 10, c: "heavyTank", na: "italy", p: 0 }, "3473": { n: "60TP", fn: "60TP Lewandowskiego", t: 10, c: "heavyTank", na: "poland", p: 0 }, "3649": { n: "B-C 25 t", fn: "Bat.-Châtillon 25 t", t: 10, c: "mediumTank", na: "france", p: 0 }, "3681": { n: "STB-1", fn: "STB-1", t: 10, c: "mediumTank", na: "japan", p: 0 }, "3937": { n: "Type 5 H", fn: "Type 5 Heavy", t: 10, c: "heavyTank", na: "japan", p: 0 }, "4145": { n: "121", fn: "121", t: 10, c: "mediumTank", na: "china", p: 0 }, "4737": { n: "Strv 103B", fn: "Strv 103B", t: 10, c: "AT-SPG", na: "sweden", p: 0 }, "5137": { n: "Tiger II", fn: "Tiger II", t: 8, c: "heavyTank", na: "germany", p: 0 }, "5265": { n: "CS-63", fn: "CS-63", t: 10, c: "mediumTank", na: "poland", p: 0 }, "5281": { n: "Minotauro", fn: "Controcarro 3 Minotauro", t: 10, c: "AT-SPG", na: "italy", p: 0 }, "5425": { n: "113", fn: "113", t: 10, c: "heavyTank", na: "china", p: 0 }, "5505": { n: "UDES 15/16", fn: "UDES 15/16", t: 10, c: "mediumTank", na: "sweden", p: 0 }, "5937": { n: "WZ-132-1", fn: "WZ-132-1", t: 10, c: "lightTank", na: "china", p: 0 }, "6017": { n: "Strv 107-12", fn: "Strv 107-12", t: 11, c: "AT-SPG", na: "sweden", p: 0 }, "6145": { n: "IS-4", fn: "IS-4", t: 10, c: "heavyTank", na: "ussr", p: 0 }, "6193": { n: "WZ-111 5A", fn: "WZ-111 model 5A", t: 10, c: "heavyTank", na: "china", p: 0 }, "6209": { n: "AMX 50 B", fn: "AMX 50 B", t: 10, c: "heavyTank", na: "france", p: 0 }, "6225": { n: "FV215b", fn: "FV215b", t: 10, c: "heavyTank", na: "uk", p: 1 }, "6273": { n: "BV-111", fn: "BV-111", t: 11, c: "mediumTank", na: "sweden", p: 0 }, "6305": { n: "Coccodrillo", fn: "Coccodrillo", t: 10, c: "mediumTank", na: "italy", p: 1 }, "6513": { n: "DBV-152", fn: "DBV-152", t: 10, c: "AT-SPG", na: "czech", p: 1 }, "6769": { n: "Tesák", fn: "Vz. 71 Tesák", t: 10, c: "lightTank", na: "czech", p: 0 }, "6817": { n: "CAV 71", fn: "CAV mod. 71", t: 11, c: "mediumTank", na: "italy", p: 0 }, "6929": { n: "Maus", fn: "Maus", t: 10, c: "heavyTank", na: "germany", p: 0 }, "7057": { n: "Błyskawica", fn: "NC 70 Błyskawica", t: 10, c: "AT-SPG", na: "poland", p: 0 }, "7169": { n: "IS-7", fn: "IS-7", t: 10, c: "heavyTank", na: "ussr", p: 0 }, "7249": { n: "Centurion AX", fn: "Centurion Action X", t: 10, c: "mediumTank", na: "uk", p: 0 }, "7281": { n: "Dravec", fn: "Vz. 60S Dravec", t: 10, c: "heavyTank", na: "czech", p: 1 }, "7825": { n: "Szakal", fn: "CS-67 Szakal", t: 11, c: "mediumTank", na: "poland", p: 0 }, "8049": { n: "Vz. 63P", fn: "Vz. 63P", t: 11, c: "heavyTank", na: "czech", p: 0 }, "8289": { n: "Ho-Ri 3", fn: "Ho-Ri 3", t: 10, c: "AT-SPG", na: "japan", p: 0 }, "8481": { n: "T92 HMC", fn: "T92 HMC", t: 10, c: "SPG", na: "usa", p: 0 }, "8497": { n: "WZ-113G FT", fn: "WZ-113G FT", t: 10, c: "AT-SPG", na: "china", p: 0 }, "8545": { n: "Type 71", fn: "Type 71", t: 10, c: "heavyTank", na: "japan", p: 0 }, "8705": { n: "Obj. 261", fn: "Object 261", t: 10, c: "SPG", na: "ussr", p: 0 }, "9009": { n: "BZ-75", fn: "BZ-75", t: 10, c: "heavyTank", na: "china", p: 0 }, "9233": { n: "G.W. E 100", fn: "G.W. E 100", t: 10, c: "SPG", na: "germany", p: 0 }, "9297": { n: "FV215b 183", fn: "FV215b (183)", t: 10, c: "AT-SPG", na: "uk", p: 1 }, "9489": { n: "E 100", fn: "E 100", t: 10, c: "heavyTank", na: "germany", p: 0 }, "9569": { n: "STK-2", fn: "STK-2", t: 11, c: "heavyTank", na: "japan", p: 0 }, "9825": { n: "Shugo", fn: "Ho-Ri Shugo", t: 11, c: "AT-SPG", na: "japan", p: 0 }, "10545": { n: "BZT-70", fn: "BZT-70", t: 10, c: "heavyTank", na: "china", p: 1 }, "10785": { n: "T110E5", fn: "T110E5", t: 10, c: "heavyTank", na: "usa", p: 0 }, "10801": { n: "BZ-79", fn: "BZ-79", t: 11, c: "heavyTank", na: "china", p: 0 }, "11057": { n: "PTZ-78", fn: "PTZ-78", t: 11, c: "AT-SPG", na: "china", p: 0 }, "11313": { n: "WZ-219", fn: "WZ-219", t: 11, c: "lightTank", na: "china", p: 0 }, "11841": { n: "B-C 155 58", fn: "Bat.-Châtillon 155 58", t: 10, c: "SPG", na: "france", p: 0 }, "12049": { n: "Jg.Pz. E 100", fn: "Jagdpanzer E 100", t: 10, c: "AT-SPG", na: "germany", p: 0 }, "12305": { n: "E 50 M", fn: "E 50 Ausf. M", t: 10, c: "mediumTank", na: "germany", p: 0 }, "12369": { n: "Conqueror GC", fn: "Conqueror Gun Carriage", t: 10, c: "SPG", na: "uk", p: 0 }, "13089": { n: "T110E4", fn: "T110E4", t: 10, c: "AT-SPG", na: "usa", p: 0 }, "13569": { n: "Obj. 268", fn: "Object 268", t: 10, c: "AT-SPG", na: "ussr", p: 0 }, "13825": { n: "T-62A", fn: "T-62A", t: 10, c: "mediumTank", na: "ussr", p: 0 }, "13857": { n: "T110E3", fn: "T110E3", t: 10, c: "AT-SPG", na: "usa", p: 0 }, "13889": { n: "Foch 155", fn: "AMX 50 Foch (155)", t: 10, c: "AT-SPG", na: "france", p: 1 }, "13905": { n: "FV4005", fn: "FV4005 Stage II", t: 10, c: "AT-SPG", na: "uk", p: 0 }, "14113": { n: "M48 Patton", fn: "M48A5 Patton", t: 10, c: "mediumTank", na: "usa", p: 0 }, "14609": { n: "Leopard 1", fn: "Leopard 1", t: 10, c: "mediumTank", na: "germany", p: 0 }, "14881": { n: "T57 Heavy", fn: "T57 Heavy", t: 10, c: "heavyTank", na: "usa", p: 0 }, "15185": { n: "Chieftain", fn: "Chieftain Mk. 6", t: 10, c: "heavyTank", na: "uk", p: 1 }, "15425": { n: "AMX 30 B", fn: "AMX 30 B", t: 10, c: "mediumTank", na: "france", p: 0 }, "15617": { n: "Obj. 907", fn: "Object 907", t: 10, c: "mediumTank", na: "ussr", p: 1 }, "15697": { n: "S. Conqueror", fn: "Super Conqueror", t: 10, c: "heavyTank", na: "uk", p: 0 }, "15905": { n: "M60", fn: "M60", t: 10, c: "mediumTank", na: "usa", p: 1 }, "15953": { n: "Badger", fn: "FV217 Badger", t: 10, c: "AT-SPG", na: "uk", p: 0 }, "16897": { n: "Obj. 140", fn: "Object 140", t: 10, c: "mediumTank", na: "ussr", p: 0 }, "16961": { n: "AMX M4 54", fn: "AMX M4 mle. 54", t: 10, c: "heavyTank", na: "france", p: 0 }, "17217": { n: "AMX 13 105", fn: "AMX 13 105", t: 10, c: "lightTank", na: "france", p: 0 }, "17729": { n: "Foch B", fn: "AMX 50 Foch B", t: 10, c: "AT-SPG", na: "france", p: 0 }, "19009": { n: "EBR 105", fn: "Panhard EBR 105", t: 10, c: "lightTank", na: "france", p: 0 }, "19201": { n: "T-100 LT", fn: "T-100 LT", t: 10, c: "lightTank", na: "ussr", p: 0 }, "19217": { n: "Grille 15", fn: "Grille 15", t: 10, c: "AT-SPG", na: "germany", p: 0 }, "19281": { n: "Concept 5", fn: "Concept No. 5", t: 10, c: "mediumTank", na: "uk", p: 0 }, "19473": { n: "Pz.Kpfw. VII", fn: "Pz.Kpfw. VII", t: 10, c: "heavyTank", na: "germany", p: 0 }, "19489": { n: "Sheridan", fn: "XM551 Sheridan", t: 10, c: "lightTank", na: "usa", p: 0 }, "19969": { n: "Obj. 430U", fn: "Object 430U", t: 10, c: "mediumTank", na: "ussr", p: 0 }, "19985": { n: "Rhm. Pzw.", fn: "Rheinmetall Panzerwagen", t: 10, c: "lightTank", na: "germany", p: 0 }, "20225": { n: "Obj. 268/4", fn: "Object 268 Version 4", t: 10, c: "AT-SPG", na: "ussr", p: 0 }, "20993": { n: "Obj. 705A", fn: "Object 705A", t: 10, c: "heavyTank", na: "ussr", p: 0 }, "21537": { n: "M-V-Y", fn: "M-V-Y", t: 10, c: "heavyTank", na: "usa", p: 0 }, "21761": { n: "K-91", fn: "K-91", t: 10, c: "mediumTank", na: "ussr", p: 0 }, "21841": { n: "Canopener", fn: "FV230 Canopener", t: 10, c: "heavyTank", na: "uk", p: 0 }, "22017": { n: "Obj. 277", fn: "Object 277", t: 10, c: "heavyTank", na: "ussr", p: 0 }, "22049": { n: "Ares 90", fn: "Ares 90", t: 10, c: "mediumTank", na: "usa", p: 0 }, "22273": { n: "ST-II", fn: "ST-II", t: 10, c: "heavyTank", na: "ussr", p: 0 }, "22305": { n: "Ares 90 C", fn: "Ares 90 C", t: 11, c: "mediumTank", na: "usa", p: 0 }, "22801": { n: "Kpz. 07 P(E)", fn: "Kampfpanzer 07 P(E)", t: 10, c: "heavyTank", na: "germany", p: 1 }, "23329": { n: "Gorilla", fn: "Gorilla", t: 11, c: "AT-SPG", na: "usa", p: 0 }, "23889": { n: "Contriver", fn: "FV4025 Contriver", t: 11, c: "heavyTank", na: "uk", p: 0 }, "24401": { n: "Breaker", fn: "AT-FV230 Breaker", t: 11, c: "AT-SPG", na: "uk", p: 0 }, "25937": { n: "Triumphant", fn: "Triumphant", t: 10, c: "mediumTank", na: "uk", p: 1 }, "26705": { n: "Executor", fn: "Executor", t: 11, c: "mediumTank", na: "uk", p: 0 }, "30737": { n: "Phönix", fn: "WT auf E 100 Phönix", t: 10, c: "AT-SPG", na: "germany", p: 1 }, "31249": { n: "Schwertwal", fn: "Schwertwal", t: 10, c: "heavyTank", na: "germany", p: 1 }, "32001": { n: "Obj. 780", fn: "Object 780", t: 10, c: "heavyTank", na: "ussr", p: 1 }, "32017": { n: "KPz 67", fn: "Kampfpanzer 67", t: 10, c: "heavyTank", na: "germany", p: 0 }, "32529": { n: "Pz. Neu", fn: "Pz.Kpfw. Neu", t: 11, c: "heavyTank", na: "germany", p: 0 }, "33089": { n: "AS-XX 40 t", fn: "AS-XX 40 t", t: 11, c: "mediumTank", na: "france", p: 0 }, "33345": { n: "Imbattable", fn: "AMX 67 Imbattable", t: 11, c: "heavyTank", na: "france", p: 0 }, "33825": { n: "MBT-B", fn: "MBT-B", t: 10, c: "heavyTank", na: "usa", p: 1 }, "35329": { n: "ST-62 Ver. 2", fn: "ST-62 Version 2", t: 10, c: "mediumTank", na: "ussr", p: 1 }, "35873": { n: "Hacker", fn: "XM69 Hacker", t: 11, c: "mediumTank", na: "usa", p: 0 }, "36609": { n: "Obj. 432U", fn: "Object 432U", t: 11, c: "mediumTank", na: "ussr", p: 0 }, "40977": { n: "Hirschkäfer", fn: "Hirschkäfer", t: 11, c: "AT-SPG", na: "germany", p: 0 }, "41233": { n: "Borkenkäfer", fn: "leKpz Borkenkäfer", t: 11, c: "lightTank", na: "germany", p: 0 }, "41489": { n: "Leopard 120", fn: "Leopard 120 Verbessert", t: 11, c: "mediumTank", na: "germany", p: 0 }, "41745": { n: "Taschenratte", fn: "Taschenratte", t: 11, c: "heavyTank", na: "germany", p: 0 }, "46849": { n: "Obj. 279 (e)", fn: "Object 279 early", t: 10, c: "heavyTank", na: "ussr", p: 1 }, "50593": { n: "Lion", fn: "Lion", t: 10, c: "mediumTank", na: "italy", p: 1 }, "50689": { n: "Obj. 268/5", fn: "Object 268 Version V", t: 10, c: "AT-SPG", na: "ussr", p: 1 }, "50849": { n: "Carro 45 t", fn: "Carro da Combattimento 45 t", t: 10, c: "mediumTank", na: "italy", p: 1 }, "51025": { n: "Vickers 3", fn: "Vickers MBT Mk. 3", t: 10, c: "mediumTank", na: "uk", p: 1 }, "52625": { n: "Hurricane", fn: "Hurricane", t: 10, c: "mediumTank", na: "poland", p: 1 }, "53393": { n: "Ashbringer", fn: "Ashbringer", t: 10, c: "heavyTank", na: "poland", p: 1 }, "53649": { n: "Bzyg", fn: "Wz. 64GC Bzyg", t: 10, c: "heavyTank", na: "poland", p: 1 }, "55809": { n: "Obj. 452K", fn: "Object 452K", t: 10, c: "heavyTank", na: "ussr", p: 1 }, "55841": { n: "T95E6", fn: "T95E6", t: 10, c: "mediumTank", na: "usa", p: 1 }, "55905": { n: "Ashigaru", fn: "Ashigaru", t: 10, c: "AT-SPG", na: "japan", p: 1 }, "57937": { n: "T95/FV4201", fn: "T95/FV4201 Chieftain", t: 10, c: "heavyTank", na: "uk", p: 1 }, "58369": { n: "Obj. 260", fn: "Object 260", t: 10, c: "heavyTank", na: "ussr", p: 1 }, "58417": { n: "BZ-72-1", fn: "BZ-72-1", t: 10, c: "heavyTank", na: "china", p: 1 }, "58641": { n: "VK 72.01 K", fn: "VK 72.01 (K)", t: 10, c: "heavyTank", na: "germany", p: 1 }, "58673": { n: "Monkey King", fn: "Monkey King", t: 10, c: "mediumTank", na: "china", p: 1 }, "58961": { n: "Manticore", fn: "Manticore", t: 10, c: "lightTank", na: "uk", p: 0 }, "59441": { n: "116-F3", fn: "116-F3", t: 10, c: "heavyTank", na: "china", p: 1 }, "60977": { n: "114 SP2", fn: "114 SP2", t: 10, c: "AT-SPG", na: "china", p: 1 }, "61697": { n: "T-22 med.", fn: "T-22 medium", t: 10, c: "mediumTank", na: "ussr", p: 1 }, "62257": { n: "WZ-111 QL", fn: "WZ-111 Qilin", t: 10, c: "heavyTank", na: "china", p: 1 }, "62513": { n: "113 BO", fn: "113 Beijing Opera", t: 10, c: "heavyTank", na: "china", p: 1 }, "62753": { n: "Concept 1B", fn: "Concept 1B", t: 9, c: "heavyTank", na: "usa", p: 1 }, "63057": { n: "Gryphon", fn: "Gryphon", t: 10, c: "heavyTank", na: "uk", p: 1 }, "63537": { n: "121B", fn: "121B", t: 10, c: "mediumTank", na: "china", p: 1 }, "65569": { n: "Stinger", fn: "Stinger", t: 10, c: "heavyTank", na: "usa", p: 1 }, "65617": { n: "Victorious", fn: "FV4602 Victorious", t: 10, c: "heavyTank", na: "uk", p: 1 }, "66577": { n: "Fossa VM 68", fn: "Fossa VM 68", t: 10, c: "mediumTank", na: "germany", p: 1 }, "67361": { n: "Black Rock", fn: "Black Rock", t: 11, c: "heavyTank", na: "usa", p: 1 }, "67585": { n: "KR-1", fn: "KR-1", t: 11, c: "heavyTank", na: "ussr", p: 0 }, "67633": { n: "Yongshi", fn: "Yongshi", t: 10, c: "heavyTank", na: "china", p: 1 }, "68641": { n: "AHT-7", fn: "AHT-7", t: 10, c: "AT-SPG", na: "usa", p: 1 }, "68929": { n: "Durendal", fn: "Durendal", t: 10, c: "mediumTank", na: "france", p: 1 }, "69153": { n: "T803", fn: "T803", t: 11, c: "heavyTank", na: "usa", p: 0 }, "69185": { n: "Fauteur", fn: "Fauteur", t: 11, c: "heavyTank", na: "france", p: 0 }, "70145": { n: "T-13", fn: "T-13", t: 10, c: "heavyTank", na: "ussr", p: 1 }, "70209": { n: "Bélier", fn: "AMX 29 Bélier", t: 10, c: "mediumTank", na: "france", p: 1 }, "70401": { n: "Veles", fn: "Object Veles", t: 10, c: "heavyTank", na: "ussr", p: 1 } }, ev: { "1": [491.086, 1.397, 0.99, 1.164, 54.777], "33": [644.92, 1.579, 1.237, 1.14, 55.631], "513": [1014.144, 1.032, 0.993, 0.857, 53.538], "529": [1066.727, 0.998, 0.951, 1.016, 53.201], "2417": [1793.662, 1.255, 0.998, 0.64, 49.092], "2433": [1904.915, 1.135, 0.911, 0.474, 49.153], "2561": [705.807, 1.343, 0.955, 1.007, 53.852], "2721": [1838.785, 1.096, 1.05, 0.626, 49.344], "2929": [1994.673, 1.155, 0.889, 0.451, 48.905], "2977": [1929.752, 0.973, 0.929, 0.487, 48.891], "3473": [1989.496, 0.942, 0.91, 0.374, 50.002], "3649": [1755.636, 1.599, 1.042, 0.766, 49.257], "3681": [1799.224, 1.322, 0.931, 0.681, 49.986], "3937": [2082.531, 0.763, 0.904, 0.38, 51.391], "4145": [1778.661, 1.281, 0.926, 0.671, 49.939], "4737": [2018.235, 0.547, 0.987, 0.814, 50.691], "5137": [1230.496, 0.952, 0.843, 0.924, 51.585], "5265": [1813.183, 1.573, 0.912, 0.63, 51.29], "5281": [2013.968, 0.868, 0.965, 0.51, 52.675], "5425": [1780.587, 1.358, 0.854, 0.596, 49.516], "5505": [1856.364, 1.143, 0.934, 0.575, 50.604], "5937": [1297.105, 2.841, 0.711, 0.547, 50.233], "6017": [2253.9, 0.538, 0.97, 0.639, 51.056], "6145": [1889.688, 1.093, 0.878, 0.647, 49.924], "6193": [1880.946, 1.253, 0.868, 0.508, 49.06], "6209": [1915.974, 0.93, 0.969, 0.63, 48.7], "6225": [1817.447, 1.021, 0.859, 0.659, 49.032], "6273": [2026.751, 1.034, 0.863, 0.392, 49.911], "6305": [1984.169, 1.154, 0.942, 0.433, 50.954], "6513": [2168.925, 0.478, 1.078, 0.498, 50.625], "6769": [1282.499, 2.527, 0.735, 0.55, 50.16], "6817": [1999.414, 0.899, 0.969, 0.416, 50.114], "6929": [1892.843, 0.76, 0.847, 0.492, 51.305], "7057": [1930.356, 1.09, 0.9, 0.47, 52.231], "7169": [1825.87, 1.301, 0.845, 0.549, 49.943], "7249": [1802.567, 1.324, 0.906, 0.68, 49.869], "7281": [2172.679, 1.393, 0.917, 0.362, 51.31], "7825": [1981.472, 1.432, 0.902, 0.485, 50.86], "8049": [2299.32, 1.016, 0.888, 0.295, 49.052], "8289": [2076.631, 0.603, 0.994, 0.496, 51.474], "8481": [1572.291, 0.024, 0.78, 0.603, 50.114], "8497": [2128.471, 0.671, 0.959, 0.416, 51.231], "8545": [2002.413, 1.2, 0.831, 0.409, 50.453], "8705": [1578.651, 0.031, 0.821, 0.729, 50.243], "9009": [1980.314, 1.124, 0.822, 0.32, 50.292], "9233": [1591.056, 0.027, 0.834, 0.623, 50.138], "9297": [1912.969, 0.419, 1.062, 0.437, 51.324], "9489": [1878.931, 0.9, 0.884, 0.496, 50.014], "9569": [2305.845, 1.107, 0.866, 0.326, 48.78], "9825": [2194.802, 0.487, 0.891, 0.334, 49.778], "10545": [2228.346, 0.731, 0.904, 0.219, 51.03], "10785": [1881.785, 1.2, 0.868, 0.625, 49.739], "10801": [2396.716, 1.086, 0.923, 0.303, 47.958], "11057": [2440.454, 0.864, 0.977, 0.335, 50.052], "11313": [1405.891, 2.948, 0.664, 0.433, 48.803], "11841": [1534.994, 0.05, 0.911, 0.991, 50.109], "12049": [1997.916, 0.574, 0.981, 0.429, 51.183], "12305": [1803.879, 1.302, 0.898, 0.677, 49.917], "12369": [1610.46, 0.021, 0.747, 0.742, 50.796], "13089": [2006.67, 0.713, 0.951, 0.488, 50.493], "13569": [2021.766, 0.68, 1.037, 0.654, 49.603], "13825": [1718.457, 1.386, 0.946, 0.802, 49.03], "13857": [2014.743, 0.663, 0.953, 0.444, 51.831], "13889": [1945.372, 0.721, 1.033, 0.619, 50.651], "13905": [1862.739, 0.351, 1.064, 0.355, 50.561], "14113": [1821.309, 1.199, 0.894, 0.63, 50.413], "14609": [1864.948, 1.063, 0.936, 0.718, 49.258], "14881": [1937.437, 0.818, 1, 0.589, 48.73], "15185": [1916.809, 1.017, 0.87, 0.56, 49.748], "15425": [1725.949, 1.316, 0.922, 0.796, 49.567], "15617": [1871.009, 1.457, 1.052, 0.765, 51.619], "15697": [1918.159, 1.027, 0.864, 0.531, 49.408], "15905": [1797.179, 1.296, 0.907, 0.718, 50.043], "15953": [1991.452, 0.719, 0.932, 0.513, 52.026], "16897": [1760.63, 1.372, 0.954, 0.789, 49.743], "16961": [1954.561, 1.102, 0.843, 0.418, 49.563], "17217": [1283.209, 2.575, 0.781, 0.576, 49.228], "17729": [1958.725, 0.731, 1.086, 0.555, 51.856], "19009": [1204.462, 3.734, 0.737, 0.826, 51.114], "19201": [1188.648, 3.183, 0.752, 0.751, 50.867], "19217": [1980.385, 0.492, 1.002, 0.552, 50.092], "19281": [1932.681, 1.023, 0.908, 0.595, 50.197], "19473": [1949.784, 0.962, 0.869, 0.452, 50.545], "19489": [1291.849, 2.578, 0.707, 0.558, 49.018], "19969": [1813.335, 1.291, 0.925, 0.546, 50.63], "19985": [1273.829, 3.07, 0.692, 0.638, 50.224], "20225": [1958.946, 1.181, 0.937, 0.444, 52.391], "20993": [1899.127, 1.043, 0.856, 0.376, 49.907], "21537": [1905.247, 1.176, 0.868, 0.579, 50.065], "21761": [1796.962, 1.094, 0.996, 0.781, 50.141], "21841": [2025.082, 1.042, 0.818, 0.343, 50.879], "22017": [1853.604, 1.459, 0.844, 0.464, 49.294], "22049": [1849.324, 1.059, 1.022, 0.52, 51.113], "22273": [1906.029, 0.906, 0.927, 0.531, 50.078], "22305": [1993.898, 1.243, 1.011, 0.503, 49.852], "22801": [1847.586, 1.337, 0.859, 0.571, 49.821], "23329": [2286.879, 0.6, 0.915, 0.27, 49.574], "23889": [2264.828, 0.99, 0.845, 0.297, 48.402], "24401": [2189.982, 0.669, 0.891, 0.363, 50.584], "25937": [1861.538, 1.206, 0.91, 0.644, 51.544], "26705": [2146.196, 1.194, 0.932, 0.539, 49.004], "30737": [2186.004, 0.311, 1.242, 0.49, 51.49], "31249": [2070.33, 1.23, 0.823, 0.208, 50.61], "32001": [1980.497, 1.184, 0.888, 0.514, 49.195], "32017": [1957.461, 1.141, 0.804, 0.276, 50.884], "32529": [2328.358, 1.182, 0.903, 0.306, 48.969], "33089": [1933.772, 1.141, 0.982, 0.444, 49.2], "33345": [2261.935, 0.886, 1.004, 0.421, 47.653], "33825": [2105.923, 0.957, 1.006, 0.382, 49.525], "35329": [1932.104, 1.19, 1.09, 0.742, 51.422], "35873": [2150.561, 1.238, 0.93, 0.479, 48.688], "36609": [1949.617, 1.23, 0.858, 0.392, 50.934], "40977": [2161.894, 0.383, 0.954, 0.423, 50.373], "41233": [1388.878, 3.21, 0.685, 0.625, 48.526], "41489": [1961.478, 0.956, 0.864, 0.507, 49.269], "41745": [2401.895, 0.726, 0.924, 0.309, 49.594], "46849": [2219.361, 1.264, 0.985, 0.467, 53.311], "50593": [1796, 1.024, 0.969, 0.658, 49.305], "50689": [1955.46, 0.503, 0.933, 0.536, 51.302], "50849": [1897.604, 1.16, 1.02, 0.643, 50.659], "51025": [1819.683, 1.068, 0.943, 0.715, 49.205], "52625": [2042.475, 1.611, 1.061, 0.781, 53.147], "53393": [2110.48, 0.923, 0.896, 0.259, 50.725], "53649": [2066.513, 1.092, 0.845, 0.22, 50.222], "55809": [1952.14, 1.031, 0.873, 0.522, 49.181], "55841": [1884.718, 1.205, 0.984, 0.728, 50.204], "55905": [2020.938, 0.498, 1.03, 0.668, 51.128], "57937": [2157.269, 1.413, 0.963, 0.522, 51.437], "58369": [1969.905, 1.585, 0.867, 0.508, 50.069], "58417": [1827.792, 1.341, 0.811, 0.514, 49.205], "58641": [2179.77, 0.962, 0.952, 0.39, 51.655], "58673": [1754.224, 1.291, 0.924, 0.672, 50.611], "58961": [1214.672, 3.247, 0.716, 0.78, 51.507], "59441": [1990.152, 1.073, 0.896, 0.504, 49.386], "60977": [2113.894, 0.416, 1.074, 0.653, 50.736], "61697": [1722.496, 1.533, 0.92, 0.781, 51.725], "62257": [1893.021, 1.245, 0.867, 0.494, 49.545], "62513": [1829.209, 1.37, 0.825, 0.49, 49.774], "62753": [1810.467, 1.528, 0.942, 0.588, 52.641], "63057": [2012.408, 1.204, 0.909, 0.467, 49.666], "63537": [1782.187, 1.314, 0.927, 0.677, 50.373], "65569": [2164.088, 0.823, 1.051, 0.507, 50.149], "65617": [2331.057, 1.27, 0.921, 0.32, 50.66], "66577": [2460.865, 0.945, 1.223, 0.668, 53.164], "67361": [2157.445, 1.358, 0.811, 0.352, 48.504], "67585": [2204.205, 1.491, 0.856, 0.272, 50.087], "67633": [2050.534, 1.052, 0.797, 0.322, 50.715], "68641": [2066.55, 0.493, 1.086, 0.365, 52.047], "68929": [2016.348, 1.014, 0.977, 0.438, 49.928], "69153": [2178.821, 1.197, 0.834, 0.329, 48.481], "69185": [2206.617, 1.144, 0.829, 0.266, 48.453], "70145": [2107.797, 1.09, 0.929, 0.306, 51.305], "70209": [2088.406, 1.276, 1.019, 0.555, 50.201], "70401": [2083.835, 0.825, 0.85, 0.218, 49.682] } };

  // design/navigation/data.js
  var { veh, ev } = tanks_default;
  var NOW = new Date(2026, 11, 26, 21, 40).getTime() / 1e3;
  var TODAY = new Date(2026, 11, 26).getTime() / 1e3;
  var DAY3 = 86400;
  var id = (n) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
  var person = (n, name2, relation = "friend") => ({
    public_id: id(n),
    display_name: name2,
    name: name2,
    relation,
    avatar: { kind: "initials", id: 0 },
    initials: name2.split(/[\s_]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase()
  });
  var ME = { name: "Тарас Коваль", long: "Олександра-Вікторія Старокостян", bio: "Граю вечорами на середніх танках", created: TODAY - 97 * DAY3 };
  var GAMES = [
    { account_id: 700001, nickname: "TarasTank", is_primary: true, skill: 1.06, seed: 7 },
    { account_id: 700002, nickname: "Koval_Arta", is_primary: false, skill: 0.72, seed: 23 }
  ];
  var FRIENDS = [
    [person(11, "Софія Варта"), 1.22, 41],
    [person(12, "Остап Криця"), 0.98, 42],
    [person(13, "Північний Вітер"), 0.9, 43],
    [person(14, "Рудий_Борсук"), 0.74, 44],
    [person(15, "Леся Мороз"), 0.55, 45]
  ].map(([who, skill, seed], i) => ({ person: who, skill, seed, since: TODAY - (12 + i * 17) * DAY3 }));
  var INCOMING = [
    { person: person(21, "Марта Гай", "incoming"), requested_at: NOW - 3 * 3600, unread: true },
    { person: person(22, "Зимовий Кіт", "incoming"), requested_at: NOW - 2 * DAY3, unread: false }
  ];
  var BLOCKED = [{ person: person(31, "Степовий Лис", "blocked"), since: TODAY - 30 * DAY3 }];
  var WATCHED = [["Zbroiar_UA", 500101, 1.15, 61], ["Panzer_Mykola", 500102, 0.93, 62], ["ArtaNeLyubyt", 500103, 0.68, 63]].map(([nickname, account_id, skill, seed]) => ({ nickname, account_id, skill, seed }));
  var EU = [
    ...WATCHED,
    ...GAMES,
    ...["Leo_Lviv", "Leopold_88", "leo_the_tank", "Maus_Driver", "MausHunter_UA", "Obiekt_Kyiv", "Taras_1991", "TarasBulba_", "T62_forever", "IS7_Dnipro", "Zbroia_2026"].map((nickname, i) => ({ nickname, account_id: 51e4 + i, skill: 0.6 + i % 6 * 0.13, seed: 80 + i }))
  ];
  function random(seed) {
    let a = seed * 7919;
    return () => {
      a = (a * 1103515245 + 12345) % 2147483648;
      return a / 2147483648;
    };
  }
  var MINE = [14609, 13825, 2721, 5265, 3681, 7169, 2433, 2417, 529, 2561];
  var cache = /* @__PURE__ */ new Map();
  function battles({ seed, skill }) {
    if (cache.has(seed)) return cache.get(seed);
    const next = random(seed);
    const list = [];
    for (let day2 = 0; day2 < 90; day2++) {
      const n = day2 === 0 ? 9 : Math.floor(next() * 9);
      for (let i = 0; i < n; i++) {
        const tank_id = MINE[Math.floor(next() ** 1.6 * MINE.length)];
        const x = ev[tank_id];
        const luck = 0.35 + next() * 1.3;
        const win = next() < 0.485 + (skill - 0.8) * 0.12;
        const mod = seed === 7 && next() < 0.7;
        list.push({
          ts: TODAY - day2 * DAY3 + 18 * 3600 + 3e3 * 4 - i * 1380 - Math.floor(next() * 300),
          tank_id,
          battles: 1,
          wins: win ? 1 : 0,
          losses: win ? 0 : 1,
          damage: Math.round(x[0] * skill * luck),
          frags: Math.min(9, Math.round(x[2] * skill * (next() * 2.1))),
          spotted: Math.round(x[1] * skill * (next() * 2)),
          def: 0,
          survived: next() < 0.34 ? 1 : 0,
          xp: Math.round((420 + 560 * luck * skill) * (win ? 1.5 : 1)),
          source: mod ? "mod" : "api",
          verified: true,
          arena: mod ? `a${day2}-${i}` : null
        });
      }
    }
    cache.set(seed, list);
    return list;
  }
  var since = (game2, from2) => battles(game2).filter((b) => b.ts >= from2);
  var lastDays = (game2, days) => since(game2, TODAY - (days - 1) * DAY3);
  function numbers(rows) {
    const s = summarize2(rows, ev);
    return { battles: s.battles, wn8: s.wn8, winrate: pct(s.wins, s.battles), damage: per(s.damage, s.battles), frags: per(s.frags, s.battles), survived: pct(s.survived, s.battles) };
  }
  var byTank = (rows) => [...Map.groupBy(rows, (b) => b.tank_id)].map(([tank_id, list]) => ({ tank_id, rows: list, ...numbers(list) })).sort((a, b) => b.battles - a.battles);
  function daily(rows) {
    return [...Map.groupBy(rows, (b) => new Date(b.ts * 1e3).setHours(12, 0, 0, 0))].sort((a, b) => a[0] - b[0]).map(([t, list]) => {
      const n = numbers(list);
      return { t, wn8: n.wn8, battles: n.battles, wr: n.winrate, dmg: n.damage };
    });
  }

  // design/navigation/shell.js
  var TABS = [
    ["me", "Мій профіль", "Профіль", "user", "#/me/overview"],
    ["ratings", "Рейтинги", "Рейтинги", "trophy", "#/me/ratings"],
    ["friends", "Друзі", "Друзі", "users", "#/me/friends"],
    ["tanks", "Танки", "Танки", "tank", "#/marks"],
    ["mod", "Мод", "Мод", "puzzle", "#/mods"]
  ];
  var SECTIONS2 = {
    me: [["overview", "Огляд", "#/me/overview"], ["stats", "Статистика", "#/me/stats"], ["battles", "Бої", "#/me/battles"]],
    ratings: [["friends", "Друзі", "#/me/ratings"], ["all", "Усі гравці", "#/me/ratings/all"], ["open", "Без профілю", "#/ratings"]],
    friends: [["list", "Список", "#/me/friends"], ["requests", "Запити", "#/me/friends/requests"], ["find", "Знайти", "#/me/friends/find"], ["blocks", "Заблоковані", "#/me/friends/blocks"]],
    tanks: [["marks", "Позначки", "#/marks"], ["mastery", "«Майстер»", "#/mastery"], ["pm", "ЛБЗ", "#/pm"], ["tank", "Довідка", "#/tank"]],
    account: [["settings", "Налаштування", "#/me/settings"], ["games", "WG-акаунти", "#/me/games"], ["security", "Безпека", "#/me/security"]]
  };
  var PERSON = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  function place(hash, { guest: guest2, staff: staff2 }) {
    const [a = "", b = "", c = ""] = hash.replace(/^#\/?/, "").split("/");
    if (a === "") return guest2 ? { tab: "ratings", view: "open", home: true } : { to: "#/me/overview" };
    if (a === "ratings") return { tab: "ratings", section: "open", view: "open", home: guest2 };
    if (a === "overall") return b ? { tab: "ratings", view: "player", player: "overall", arg: b } : { to: "#/", find: true };
    if (a === "player") return { tab: "ratings", view: "player", player: "recorded", arg: b };
    if (a === "battle") return { tab: "ratings", view: "battle", arg: b };
    if (a === "services") return { to: "#/marks" };
    if (["marks", "mastery", "pm", "tank"].includes(a)) return { tab: "tanks", section: a, view: a, arg: b };
    if (a === "mods") return { tab: "mod", view: "mods" };
    if (a === "account") return { to: "#/me/security" };
    if (a !== "me") return { view: ["auth", "rules", "invite", "unsubscribe", "suspended"].includes(a) ? a : "missing", arg: b };
    const social = { friends: "friends", ratings: "ratings" }[b];
    if (["settings", "games", "security", "notifications", "moderation"].includes(b)) {
      if (guest2) return { to: "#/auth/login" };
      if (b === "moderation" && !staff2) return { to: "#/me/overview" };
      return { tab: b === "notifications" ? "bell" : "account", section: b, view: b, arg: c };
    }
    if (guest2) return { tab: social ?? "me", view: "guest", arg: social ?? "me" };
    if (b === "ratings") return { tab: "ratings", section: c === "all" ? "all" : "friends", view: c === "all" ? "all" : "board" };
    if (b === "friends" && PERSON.test(c)) return { tab: "friends", section: "list", view: "friend", arg: c };
    if (b === "friends") return { tab: "friends", section: ["requests", "find", "blocks"].includes(c) ? c : "list", view: "friends" };
    if (b === "achievements") return { tab: "me", section: "overview", view: "achievements", arg: c };
    return { tab: "me", section: ["stats", "battles"].includes(b) ? b : "overview", view: ["stats", "battles"].includes(b) ? b : "overview", arg: c };
  }
  var badge = (n, label) => `<span class="nv-count" role="img" aria-label="${label}: ${n}"${n ? "" : " hidden"}>${n}</span>`;
  var tabsHtml = () => `<span class="ind" aria-hidden="true"></span>${TABS.map(([key, title2, short, glyph, href]) => `<a href="${href}" data-tab="${key}">${icon(glyph)}<span class="lg">${title2}</span><span class="sm">${short}</span>${key === "friends" ? badge(0, "Чекають відповіді") : ""}</a>`).join("")}`;
  function markTab(nav2, tab, { guest: guest2, waiting: waiting3 }) {
    for (const link of nav2.querySelectorAll("a")) {
      const on = link.dataset.tab === tab;
      link.classList.toggle("on", on);
      if (on) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
      if (link.dataset.tab === "ratings") link.href = guest2 ? "#/ratings" : "#/me/ratings";
    }
    setCount(nav2.querySelector(".nv-count"), waiting3, "Чекають відповіді");
    placeIndicator(nav2);
  }
  function setCount(node, n, label) {
    const before = node.textContent;
    node.hidden = !n;
    node.textContent = n > 99 ? "99+" : n;
    node.setAttribute("aria-label", `${label}: ${n}`);
    if (n && before !== "0" && before !== String(n)) play(node, pop, 350);
  }
  function sectionsHtml({ tab, section }, { guest: guest2, waiting: waiting3 }, game2) {
    const list = SECTIONS2[tab];
    if (!list || !section || guest2 && !["tanks"].includes(tab)) return "";
    const label = tab === "account" ? "Розділи акаунта" : `Розділи вкладки «${TABS.find(([key]) => key === tab)[1]}»`;
    return `<div class="me-navigation nv-sections"><nav aria-label="${label}">${list.map(([key, title2, href]) => `<a href="${href}${tab === "me" && game2 ? `/${game2}` : ""}"${key === section ? ' aria-current="page"' : ""}><span>${title2}</span>${key === "requests" && waiting3 ? `<span class="me-incoming-count" role="img" aria-label="Чекають відповіді: ${waiting3}">${waiting3}</span>` : ""}</a>`).join("")}</nav></div>`;
  }
  function accountHtml({ name: name2, avatar: avatar4, cases: cases3, staff: staff2, section }) {
    const link = (href, glyph, text, key, extra = "") => `<a class="btn" href="${href}"${section === key ? ' aria-current="page"' : ""}>${icon(glyph)}<span>${text}</span>${extra}</a>`;
    return `<button type="button" class="auth-link nv-me" aria-expanded="false" aria-controls="nv-account" aria-label="Ваш акаунт: ${esc(name2)}${cases3 ? `, справ модерації: ${cases3}` : ""}">${avatar4}<span class="nv-dot"${cases3 ? "" : " hidden"}></span>${icon("next")}</button>
    <div class="nv-menu" id="nv-account" hidden><p><b>${esc(name2)}</b></p>
      ${link("#/me/settings", "gear", "Налаштування", "settings")}${link("#/me/games", "link", "WG-акаунти", "games")}${link("#/me/security", "shield", "Безпека", "security")}
      ${staff2 ? link("#/me/moderation", "flag", "Модерація", "moderation", cases3 ? `<span class="count">${cases3}</span>` : "") : ""}
      <hr>${link("#/rules", "list", "Правила", "rules")}<button type="button" class="btn" data-sign-out>${icon("back")}<span>Вийти</span></button></div>`;
  }
  function bindAccount(box) {
    const parts = () => [box.querySelector(".nv-me"), box.querySelector(".nv-menu")];
    const set = (open, back2) => {
      const [button, menu] = parts();
      if (!button) return;
      menu.hidden = !open;
      button.setAttribute("aria-expanded", open);
      if (back2) button.focus();
    };
    box.addEventListener("click", (event) => {
      if (event.target.closest(".nv-me")) set(parts()[1].hidden);
      else if (event.target.closest(".nv-menu a, .nv-menu button")) set(false);
    });
    document.addEventListener("pointerdown", (event) => {
      if (!box.contains(event.target)) set(false);
    });
    box.addEventListener("focusout", (event) => {
      if (event.relatedTarget && !box.contains(event.relatedTarget)) set(false);
    });
    box.addEventListener("keydown", (event) => {
      const [button, menu] = parts();
      if (event.key !== "Escape" || !menu || menu.hidden) return;
      set(false, true);
      event.stopPropagation();
      void button;
    });
    return () => set(false);
  }
  var plain = (text) => text.toLowerCase().replace(/[\s.\-_/()«»]/g, "");
  var LATIN = { о: "o", б: "b", т: "t", е: "e", а: "a", с: "c", і: "i", м: "m", л: "l", п: "p", р: "r", к: "k", у: "u", в: "v", г: "g", д: "d", н: "n", и: "y", ш: "sh", ф: "f", з: "z", х: "h", й: "i", я: "ya", ь: "", "є": "ie" };
  var latin = (text) => [...text].map((ch) => LATIN[ch] ?? ch).join("");
  function findTanks(veh2, value, most) {
    const ask = plain(value), other = latin(ask);
    if (ask.length < 2) return [];
    return Object.keys(veh2).map((id2) => [id2, plain(veh2[id2].n), plain(veh2[id2].fn || "")]).filter(([, n, full]) => [ask, other].some((v) => n.includes(v) || full.includes(v) || latin(n).includes(v))).sort((a, b) => (b[1] === ask) - (a[1] === ask) || (b[1].startsWith(ask) || latin(b[1]).startsWith(other)) - (a[1].startsWith(ask) || latin(a[1]).startsWith(other)) || veh2[b[0]].t - veh2[a[0]].t).slice(0, most).map(([id2]) => id2);
  }
  var nickLike = (value) => /^[A-Za-z0-9_]{3,24}$/.test(value) && !codeLike(value);
  var codeLike = (value) => /^[0-9a-f]{12}$/i.test(value.replace(/[^\p{L}\p{N}]+/gu, "")) && /\d/.test(value);
  var made = 0;
  function finder(box, { veh: veh2, players, open, signedIn: signedIn2, onClose = () => {
  } }) {
    const own = `nv-found-${++made}`;
    box.classList.add("search", "nv-find");
    box.setAttribute("role", "search");
    box.innerHTML = `<label class="field">${icon("search")}<input type="search" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="${own}" aria-label="Знайти гравця або танк" placeholder="Гравець або танк" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="40"><kbd class="hide-sm" aria-hidden="true">/</kbd></label>
    <div class="sugg" id="${own}" role="listbox" aria-label="Знайдене" hidden></div><p class="sr-only" role="status"></p>`;
    const input = box.querySelector("input"), list = box.querySelector(".sugg"), live = box.querySelector("[role=status]");
    let run = 0, timer, active = -1, tanks = [], found = [], asking = "", enter = false;
    const options = () => [...list.querySelectorAll("[role=option]")];
    const close = () => {
      list.hidden = true;
      active = -1;
      enter = false;
      input.setAttribute("aria-expanded", false);
      input.removeAttribute("aria-activedescendant");
    };
    const mark = (index) => {
      active = index;
      options().forEach((node2, i) => {
        node2.classList.toggle("on", i === index);
        node2.setAttribute("aria-selected", i === index);
      });
      const node = options()[index];
      if (node) {
        input.setAttribute("aria-activedescendant", node.id);
        node.scrollIntoView({ block: "nearest" });
      } else input.removeAttribute("aria-activedescendant");
    };
    const go = (node) => {
      close();
      input.value = "";
      input.blur();
      onClose();
      open(node.dataset.to);
    };
    function draw2() {
      const value = input.value.trim();
      const row = (to, html) => `<button type="button" role="option" aria-selected="false" tabindex="-1" data-to="${esc(to)}">${html}</button>`;
      const group = (title2, inner) => `<div role="group" aria-label="${title2}"><p class="nv-group" aria-hidden="true">${title2}</p>${inner}</div>`;
      const message = (glyph, text) => `<p class="msg nv-msg">${icon(glyph)}<span>${text}</span></p>`;
      const tankPart = tanks.length ? group("Танки", tanks.map((id2) => row(`#/tank/${id2}`, `${tankHtml(veh2, id2, false)}<span class="tag">${esc(className(veh2[id2].c))}</span>`)).join("")) : "";
      const people2 = codeLike(value) ? group("Друзі", row("#/me/friends/find", `<span class="r-ico" aria-hidden="true">${icon("users")}</span><span>Схоже на код друга. Відкрити «Знайти друга»</span>`)) : asking === "wait" ? group("Гравці EU", message("refresh", "Шукаємо гравців…")) : asking === "fail" ? group("Гравці EU", `${message("alert", "Сервер Wargaming не відповів")}<button type="button" class="btn sm" data-again>${icon("refresh")}Спробувати ще раз</button>`) : found.length ? group("Гравці EU", found.map((p) => row(`#/overall/${p.account_id}`, `${avatar(p.nickname, "sm")}<span>${esc(p.nickname)}</span><span class="tag">Гравець</span>`)).join("")) : "";
      list.innerHTML = tankPart + people2 || message("search", value.length < 3 ? "Для пошуку гравця потрібно щонайменше 3 знаки" : nickLike(value) ? "Нікого й нічого не знайдено. Перевірте написання" : `Такого танка немає. Нік гравця складається з латинських букв, цифр і «_»${signedIn2() ? ". Друга за іменем шукайте у «Друзі»" : ""}`);
      list.hidden = false;
      input.setAttribute("aria-expanded", true);
      options().forEach((node, i) => {
        node.id = `${own}-${i}`;
      });
      mark(active < options().length ? active : -1);
      const count = options().length;
      live.textContent = asking === "wait" ? "" : asking === "fail" ? "Сервер Wargaming не відповів" : count ? `Знайдено: ${count}` : "Нічого не знайдено";
      if (enter && asking !== "wait") {
        enter = false;
        if (options()[0]) go(options()[0]);
      }
    }
    function ask() {
      const my = ++run, value = input.value.trim();
      clearTimeout(timer);
      found = [];
      enter = false;
      active = -1;
      if (value.length < 2) {
        asking = "";
        return close();
      }
      tanks = findTanks(veh2, value, 4);
      asking = nickLike(value) ? "wait" : "";
      draw2();
      if (!asking) return;
      timer = setTimeout(async () => {
        try {
          found = (await players(value)).slice(0, 5);
          if (my === run) asking = "";
        } catch {
          if (my === run) asking = "fail";
        }
        if (my === run && !list.hidden) draw2();
      }, 280);
    }
    input.addEventListener("input", ask);
    input.addEventListener("focus", () => {
      if (input.value.trim().length > 1) ask();
    });
    input.addEventListener("blur", (event) => {
      if (!box.contains(event.relatedTarget)) close();
    });
    box.addEventListener("mousedown", (event) => {
      if (event.target.closest(".sugg")) event.preventDefault();
    });
    box.addEventListener("click", (event) => {
      const option2 = event.target.closest("[role=option]");
      if (option2) go(option2);
      else if (event.target.closest("[data-again]")) {
        input.focus();
        ask();
      }
    });
    input.addEventListener("keydown", (event) => {
      const last = options().length - 1;
      if (event.key === "Escape") {
        event.preventDefault();
        if (!list.hidden) return close();
        input.value = "";
        input.blur();
        return onClose(true);
      }
      if (event.key === "Enter") {
        event.preventDefault();
        if (list.hidden) return ask();
        const node = options()[Math.max(0, active)];
        if (node) go(node);
        else if (asking === "wait") enter = true;
        return;
      }
      if (last < 0 || list.hidden || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
      event.preventDefault();
      mark(event.key === "ArrowDown" ? active >= last ? 0 : active + 1 : active <= 0 ? last : active - 1);
    });
    return { focus: () => input.focus(), visible: () => input.offsetParent !== null };
  }

  // design/navigation/src.js
  var app = document.getElementById("app");
  var nav = document.querySelector(".tabs");
  var topMe = document.querySelector(".top-me");
  var query = new URLSearchParams(location.search);
  var state = {
    who: query.get("who") || "one",
    friends: true,
    news: true,
    long: false,
    answer: "ok",
    find: "ok",
    days: 30,
    period: "d30",
    open: "30",
    game: null,
    incoming: INCOMING.slice(),
    list: FRIENDS.slice(),
    read: false,
    first: true
  };
  var guest = () => state.who === "guest";
  var staff = () => state.who === "admin";
  var from = "#/ratings";
  var games = () => guest() || state.who === "none" ? [] : state.who === "two" || state.second ? GAMES : GAMES.slice(0, 1);
  var game = () => games().find((g) => g.account_id === state.game) || games()[0];
  var name = () => state.long ? ME.long : ME.name;
  var profile = () => ({ name: name(), display_name: name(), avatar: { kind: "initials", id: 0 }, initials: name().split(/[\s-]+/).slice(0, 2).map((w) => w[0]).join("") });
  var incoming = () => guest() || !state.news ? [] : state.incoming;
  var unread2 = () => state.read ? [] : incoming().filter((r) => r.unread);
  var waiting2 = () => incoming().length;
  var friends = () => state.friends ? state.list : [];
  var cases2 = () => staff() ? 5 : 0;
  var context = () => ({ guest: guest(), staff: staff(), waiting: waiting2() });
  var panel = (inner, extra = "") => `<section class="me-panel"${extra}>${inner}</section>`;
  var sec = (title2, right = "", id2 = "") => `<div class="me-sec"><h2${id2 ? ` id="${id2}"` : ""}>${title2}</h2>${right}</div>`;
  var more = (href, text) => `<a class="link-b nv-more" href="${href}">${text} ${icon("next")}</a>`;
  var FEEDBACK = '<p class="me-feedback" role="status"></p>';
  var shortened = (text) => noteHtml("info", `У макеті скорочено: ${text}`);
  var title = (text) => `<h1 class="sr-only" tabindex="-1">${text}</h1>`;
  var kpi = (label, value, below = "") => `<div class="me-kpi"><div class="k">${label}</div><div class="v">${value}</div>${below ? `<div class="d"><span>${below}</span></div>` : ""}</div>`;
  var head = (glyph, eyebrow, text, sub, h = "h1") => `<div class="page-head rise"><div><div class="eyebrow">${icon(glyph)}${eyebrow}</div><${h}>${text}</${h}><div class="sub">${sub}</div></div></div>`;
  var battleWord = (n) => n % 10 === 1 && n % 100 !== 11 ? "бій" : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? "бої" : "боїв";
  function strip() {
    const g = game();
    const pills = games().length > 1 ? `<nav class="me-pills" aria-label="Статистика акаунта">${games().map((x) => `<a href="#/me/${where.section}/${x.account_id}"${x === g ? ' aria-current="true"' : ""}>${esc(x.nickname)}${x.is_primary ? " ★" : ""}</a>`).join("")}</nav>` : "";
    return `<header class="me-strip me-identity rise">${avatar3(profile())}<div class="me-id"><h1 tabindex="-1">${esc(name())}</h1><p>${esc(ME.bio)}</p>
      <div class="me-meta"><span>${icon("calendar")}З нами з ${fmtDate(ME.created)}</span>${g ? `<span>${icon("tank")}${esc(games()[0].nickname)} · EU</span>` : ""}</div></div>
    <div class="me-side">${pills}${g ? '<div class="me-tags"><span class="tag good"><i class="dot-s"></i>Збір увімкнено</span></div>' : ""}</div></header>`;
  }
  var noGame = () => panel(emptyHtml(
    "tank",
    "Прив’яжіть WG-акаунт",
    "Після входу через Wargaming (EU) TankPulse почне записувати ваші бої, і тут з’явиться статистика.",
    `<a class="btn gold" href="#/me/games">${icon("link")}Прив’язати WG-акаунт</a>`
  ));
  function board(period = state.period) {
    const days = { d7: 7, d30: 30, b100: 0 }[period];
    const rows = [
      ...friends().map((f) => ({ person: f.person, w: numbers(days ? lastDays(f, days) : battles(f).slice(0, 100)) })),
      ...game() ? [{ you: true, person: { ...profile(), public_id: "me" }, w: numbers(days ? lastDays(games()[0], days) : battles(games()[0]).slice(0, 100)) }] : []
    ];
    return rows.sort((a, b) => b.w.wn8 - a.w.wn8).map((row, i) => ({ ...row, place: i + 1 }));
  }
  var boardRow = (row, i) => rowHtml({
    i,
    place: row.place,
    you: row.you,
    w: row.w,
    who: row.you ? `<span class="rt-person">${personHtml(row.person, true, "", avatar3)}</span>` : `<a class="rt-person" href="#/me/friends/${row.person.public_id}">${personHtml(row.person, false, "", avatar3)}</a>`
  });
  var newsRow = (r) => `<li class="friends-person" data-news="${r.person.public_id}">${avatar3(r.person)}<div class="me-who"><b>${esc(r.person.display_name)}</b><p class="muted small">Хоче додати вас у друзі · ${r.requested_at >= TODAY ? "сьогодні" : fmtDate(r.requested_at)}</p></div>
  <div class="me-acts"><button type="button" class="btn sm gold" data-accept="${r.person.public_id}">Прийняти</button><button type="button" class="btn sm" data-decline="${r.person.public_id}">Відхилити</button></div></li>`;
  var news = () => unread2().length ? panel(`${sec("Нове", more("#/me/notifications", "Усі сповіщення"))}<ul class="rows">${unread2().map(newsRow).join("")}</ul>`, " data-news-panel") : "";
  function placeCard() {
    const rows = board("d30");
    const mine = rows.findIndex((r) => r.you);
    if (!friends().length) return panel(`${sec("Друзі")}${emptyHtml("users", "Поки немає друзів", "Додайте друга, і тут з’явиться ваше місце серед своїх", '<a class="btn" href="#/me/friends/find">Знайти друга</a>')}`);
    const from2 = Math.max(0, Math.min(rows.length - 3, mine - 1));
    return panel(`${sec("Місце серед друзів", more("#/me/ratings", "Рейтинг"))}
    ${mine >= 0 ? `<div class="nv-place"><b>${num(mine + 1)}</b><span>з ${rows.length} за WN8<br><span class="muted small">${games().length > 1 ? "основний акаунт, " : ""}30 днів</span></span></div>` : '<p class="muted small">Ваше місце з’явиться після прив’язки WG-акаунта.</p>'}
    <div class="me-tl">${rows.slice(from2, from2 + 3).map((r) => `<div class="me-tl-row"><span class="nv-who"><span class="muted num">${r.place}</span>${avatar3(r.person, "sm")}<span>${esc(r.person.display_name)}${r.you ? ' <span class="tag good">Ви</span>' : ""}</span></span><span></span>${wn8Html(r.w.wn8, "", "sm")}</div>`).join("")}</div>
    <a class="btn" href="#/me/friends">${icon("users")}Усі друзі · ${friends().length}</a>`);
  }
  function firstSteps() {
    const step = (glyph, text, hint, act) => `<li><span class="r-ico" aria-hidden="true">${icon(glyph)}</span><div class="me-who"><b>${text}</b><p class="muted small">${hint}</p></div><div class="me-acts">${act}</div></li>`;
    return panel(`${sec("З чого почати")}<ul class="rows">
    ${step("link", "Прив’яжіть WG-акаунт", "Вхід через Wargaming. Після нього ваші бої записуються самі", '<a class="btn sm gold" href="#/me/games">Прив’язати</a>')}
    ${step("puzzle", "Поставте мод BattleSync", "Покаже кожен бій окремо: карту, команди, шкоду", '<a class="btn sm" href="#/mods">До мода</a>')}
    ${step("users", "Додайте друзів", "Рейтинг і порівняння серед своїх", '<a class="btn sm" href="#/me/friends/find">Знайти</a>')}</ul>`);
  }
  var recent = (list) => list.map((b, i) => `<a class="me-rb-row" style="--i:${i}" href="#/me/battles/${game().account_id}"><span class="me-rb-t">${b.ts >= TODAY ? "сьогодні" : "раніше"} ${timeShort.format(b.ts * 1e3)}</span>${tankHtml(veh, b.tank_id, false)}
    <span class="me-rb-r">${resultHtml(b)}</span><span class="num"><span class="sr-only">Шкода </span>${fmt0(b.damage)}</span>${wn8Html(numbers([b]).wn8, "", "sm")}</a>`).join("");
  function overview() {
    const g = game();
    if (!g) return `${strip()}<div class="me-stack">${news()}${firstSteps()}${placeCard()}</div>`;
    const last = numbers(battles(g).slice(0, 100)), today = numbers(since(g, TODAY)), life = { wn8: last.wn8 * 0.88, battles: 18432, wr: 50.9 };
    const band = bandInfo(last.wn8);
    return `${strip()}<div class="me-stack">${news()}
    <div class="me-grid"><section class="me-panel me-hero">${wn8Ring(last.wn8, "Recent WN8")}<div class="me-hero-txt"><div class="me-eyebrow">Останні 100 боїв</div>
        ${band?.next ? `<div class="bar" style="--c:${accentFor(last.wn8)}"><i style="--w:${(band.progress * 100).toFixed(0)}%"></i></div><p class="muted small">до «${esc(band.next.label)}» ще ${fmt0(band.toNext)}</p>` : ""}
        <div class="me-life"><div><span>WN8 за весь час</span><b>${wn8Html(life.wn8, "", "sm")}</b></div><div><span>Бої</span><b>${fmt0(life.battles)}</b></div><div><span>Вінрейт</span><b>${fmtPct(life.wr)}</b></div></div></div></section>
      ${panel(`${sec("Сьогодні", more(`#/me/stats/${g.account_id}`, "Уся статистика"))}${today.battles ? `<div class="me-kpis nv-today">${kpi("Бої", num(today.battles))}${kpi("WN8", wn8Html(today.wn8))}${kpi("Вінрейт", num(today.winrate, "p"))}${kpi("Сер. шкода", num(today.damage))}</div>` : emptyHtml("battles", "Сьогодні боїв ще не було", "Нові бої з’являться тут самі")}`)}</div>
    <div class="me-two">${panel(`${sec("Останні бої", more(`#/me/battles/${g.account_id}`, "Усі бої"))}<div class="me-rb"><div class="me-rb-row me-rb-head" aria-hidden="true"><span>Час</span><span>Танк</span><span>Результат</span><span>Шкода</span><span>WN8</span></div>${recent(battles(g).slice(0, 7))}</div>`)}
      ${placeCard()}</div>
    <div class="me-two">${panel(`${sec("Прогрес", more(`#/me/achievements/${g.account_id}`, "Усі нагороди"))}<div class="me-hero-txt"><div class="me-eyebrow">Рівень 14</div><div class="bar" style="--c:var(--gold)"><i style="--w:62%"></i></div><p class="muted small">до рівня 15 ще 1 330 XP</p></div>`)}
      ${panel(`${sec("Збір боїв")}<p class="muted small">Нові бої записуються автоматично. BattleSync: ключ є.</p><a class="btn" href="#/me/games">Керувати акаунтами</a>`)}</div></div>`;
  }
  function stats() {
    const g = game();
    if (!g) return strip() + noGame();
    const rows = lastDays(g, state.days), n = numbers(rows);
    return `${strip()}<div class="me-stack">${panel(`<div class="me-sec"><h2>Показники</h2>${segment("days", "Період", [[7, "7 днів"], [30, "30 днів"], [90, "90 днів"]], state.days)}</div>
      <div class="me-kpis">${kpi("Бої", num(n.battles))}${kpi("Вінрейт", num(n.winrate, "p"))}${kpi("Сер. шкода", num(n.damage))}${kpi("WN8 за період", wn8Html(n.wn8, "", "sm"))}${kpi("Фраги / бій", num(n.frags, "2"))}${kpi("Виживання", num(n.survived, "p"))}</div>`)}
    ${panel(`${sec("WN8 у часі", `<span class="muted small">${state.days} днів</span>`)}<div class="me-chart me-chart-wrap" data-chart></div>`)}
    ${panel(`${sec("По танках")}<div class="me-table" tabindex="0" role="region" aria-label="Статистика за танками"><table><thead><tr><th scope="col">Танк</th><th class="num">Бої</th><th class="num">WN8</th><th class="num">Вінрейт</th><th class="num">Шкода</th><th class="num">Фраги</th></tr></thead><tbody>
      ${byTank(rows).map((t, i) => `<tr style="--i:${i}"><th scope="row">${tankHtml(veh, t.tank_id, false)}</th><td class="num">${t.battles}</td><td class="num">${wn8Html(t.wn8, "", "sm")}</td><td class="num">${fmtPct(t.winrate)}</td><td class="num">${fmt0(t.damage)}</td><td class="num">${fmt2(t.frags)}</td></tr>`).join("")}</tbody></table></div>`)}
    ${shortened("фільтр за танком, бої за день і зміни до попереднього періоду лишаються як зараз")}</div>`;
  }
  var SOURCE = "<div>Джерело</div><div>Деталі</div>";
  function history2() {
    const g = game();
    if (!g) return strip() + noGame();
    const source = (b) => `<div class="c-src"><span class="tag">${b.source === "mod" ? `${icon("puzzle")}BattleSync` : "WG API"}</span></div><div class="c-det">${b.arena ? `<button type="button" class="link-b" data-battle>Деталі ${icon("next")}</button>` : '<span class="faint small">—</span>'}</div>`;
    return `${strip()}<div class="me-stack">${panel(`${sec("Історія боїв")}<div class="me-blist">${battleHead("recent", SOURCE)}${battleRows(battles(g).slice(0, 25), { veh, ev }, null, true, { more: source, dayOf: (ts) => new Date(ts * 1e3).getDate() }).html}</div>`)}
    ${shortened("фільтри за періодом, танком і результатом та «Показати ще» лишаються як зараз")}</div>`;
  }
  var achievements = () => `<div class="me-stack"><a class="link-b rt-back" href="#/me/overview">${icon("back")}До огляду</a>
  ${panel(`<div class="me-hero">${levelRing(14, 0.62)}<div class="me-hero-txt"><h1 tabindex="-1" class="nv-h">Нагороди</h1><p class="muted">до рівня 15 ще 1 330 XP</p></div></div>`)}${shortened("сім нагород, найкращі бої й тижні лишаються як зараз")}</div>`;
  var table2 = (label, rows) => tableHtml(label, headHtml({ sort: "wn8", ascending: false })).replace("<tbody>", `<tbody>${rows}`);
  var periods2 = () => segment("window", "Період", [["d7", "7 днів"], ["d30", "30 днів"], ["b100", "100 боїв"]], state.period);
  function friendsBoard() {
    return `${title("Рейтинг друзів")}<div class="me-stack me-touch">${!game() ? panel(`<div class="me-sec"><h2>Вас ще немає в рейтингу</h2><a class="btn gold" href="#/me/games">${icon("link")}Прив’язати WG-акаунт</a></div><p class="muted">Місце рахується за боями основного WG-акаунта.</p>`) : ""}
    ${panel(friends().length ? `<div class="me-sec"><h2>Рейтинг друзів</h2>${periods2()}</div><div class="rt-stack">${table2("Рейтинг друзів", board().map(boardRow).join(""))}${basis}</div>` : `${sec("Рейтинг друзів")}${emptyHtml("users", "Поки немає друзів", "Додайте друга, і тут з’явиться ваш рейтинг", '<a class="btn" href="#/me/friends/find">Знайти друга</a>')}`)}</div>`;
  }
  function allBoard() {
    const names = ["Північ_77", "Hanna Bilyk", "Морський Вовк", "Іскра", "Кузня", "Одеський Лис", "Стриж", "Варта Дніпра"];
    const rows = names.map((n, i) => ({ who: n, w: numbers(lastDays({ seed: 100 + i, skill: 1.42 - i * 0.09 }, 30)) })).concat(game() ? [{ you: true, who: name(), w: numbers(lastDays(games()[0], 30)) }] : []).sort((a, b) => b.w.wn8 - a.w.wn8);
    const card = (n) => ({ display_name: n, avatar: { kind: "initials", id: 0 }, initials: n.slice(0, 2).toUpperCase(), name: n });
    return `${title("Рейтинг усіх гравців")}<div class="me-stack me-touch">${game() ? panel(`<div class="me-sec"><h2>Ваша участь <span class="tag good"><i class="dot-s"></i>Берете участь</span></h2><button class="btn" type="button" data-say="У макеті участь не змінюється">Вийти з рейтингу</button></div><p class="muted">Ваш рядок бачать усі, хто увійшов у TankPulse.</p>`) : panel(`<div class="me-sec"><h2>Вас ще немає в рейтингу</h2><a class="btn gold" href="#/me/games">${icon("link")}Прив’язати WG-акаунт</a></div><p class="muted">Місце рахується за боями основного WG-акаунта.</p>`)}
    ${panel(`<div class="me-sec"><h2>Рейтинг усіх гравців</h2>${periods2()}</div><div class="rt-stack">${table2("Рейтинг усіх гравців", rows.map((r, i) => rowHtml({ i, place: i + 1, you: r.you, w: r.w, who: `<span class="rt-person">${personHtml(card(r.who), r.you, "", avatar3)}</span>` })).join(""))}${basis}</div>`)}</div>`;
  }
  function playerCard(p, i) {
    const n = p.w;
    return `<a class="pcard rise" href="#/player/${p.account_id}" style="--c:${accentFor(n.wn8)};--i:${i + 2}"><div class="pc-top"><span class="rank r${i + 1}">${i + 1}</span>${avatar(p.nickname)}<div class="pc-name"><b>${esc(p.nickname)}</b><span>${n.battles} ${battleWord(n.battles)} за період</span></div><span class="pc-go">${icon("next")}</span></div>
    <div class="pc-wn8">${wn8Html(n.wn8, "", "xl")}</div><div class="pc-stats"><div><span>Вінрейт</span><b>${fmtPct(n.winrate)}</b></div><div><span>Сер. урон</span><b>${fmt0(n.damage)}</b></div><div><span>Фраги</span><b>${fmt2(n.frags)}</b></div></div></a>`;
  }
  function openBoard() {
    const days = Number(state.open);
    const rows = WATCHED.map((p) => ({ ...p, w: numbers(lastDays(p, days)) })).sort((a, b) => b.w.wn8 - a.w.wn8);
    const welcome = `<div class="panel search-hero nv-hero rise"><div><div class="eyebrow">${icon("chart")}Сервер EU</div><h1 tabindex="-1">Ваша статистика World of Tanks</h1>
      <div class="sub muted nv-lead">Увійдіть, і TankPulse записуватиме кожен ваш бій, рахуватиме WN8 і покаже місце серед друзів.</div>
      <div class="nv-start"><a class="btn gold" href="#/auth/login">${icon("user")}Увійти</a><a class="btn" href="#/me/overview">Що дає профіль</a></div></div>
      <div><p class="muted">Або перевірте будь-кого за ніком у грі</p><div data-find-here></div></div></div>`;
    return `${guest() ? welcome : ""}${head("trophy", "Сервер EU", guest() ? "Рейтинг гравців" : "Гравці без профілю", guest() ? "Гравці, чиї бої записує TankPulse. Натисніть, щоб побачити бої." : "Їхні бої TankPulse записує, але профілю в них немає. Учасники рейтингу з профілем — в «Усі гравці».", guest() ? "h2" : "h1")}
    <div class="toolbar rise" style="--i:1">${segment("open", "Період", [["1", "Сьогодні"], ["7", "7 днів"], ["30", "30 днів"]], state.open)}<div class="summary">${`<span class="dot"></span> Нові бої · <b>4 хв тому</b>`}</div></div>
    <div class="pcards nv-gap">${rows.map(playerCard).join("")}</div>${shortened("«Останні N боїв», «День», «Діапазон» і таблиця «Детально» лишаються як зараз")}`;
  }
  function player(p) {
    const found = EU.find((x) => String(x.account_id) === where.arg);
    if (!found) return `<h1 class="sr-only" tabindex="-1">Гравець</h1><div class="err">${icon("info")}<div>Гравця не знайдено на сервері EU.</div></div>`;
    const watched = WATCHED.includes(found), recorded = p === "recorded", n = numbers(recorded ? lastDays(found, 30) : battles(found));
    const card = (glyph, k, v, i) => `<div class="card rise" style="--i:${i}"><div class="k">${icon(glyph)}${k}</div><div class="v">${v}</div></div>`;
    return `<a class="crumb rise" href="${esc(from)}">${icon("back")}Назад</a>
    <div class="panel hero rise" style="--c:${accentFor(n.wn8)}"><div><div class="hero-id">${avatar(found.nickname, "lg")}<div class="nv-min"><h1 tabindex="-1">${esc(found.nickname)}</h1><div class="hero-meta"><span>${icon("calendar")}Акаунт з 14 травня 2015 р.</span><span>${icon("clock")}Останній бій сьогодні</span></div></div></div></div>${wn8Ring(n.wn8, "WN8")}</div>
    ${watched ? `<div class="me-navigation nv-sections"><nav aria-label="Статистика гравця"><a href="#/overall/${found.account_id}"${recorded ? "" : ' aria-current="page"'}><span>За весь час</span></a><a href="#/player/${found.account_id}"${recorded ? ' aria-current="page"' : ""}><span>Записані бої</span></a></nav></div>` : ""}
    <div class="cards">${card("battles", "Бої", fmt0(recorded ? n.battles : n.battles * 61), 1)}${card("target", "Вінрейт", fmtPct(n.winrate), 2)}${card("flame", "Сер. урон", fmt0(n.damage), 3)}${card("cross", "Фраги / бій", fmt2(n.frags), 4)}</div>
    ${shortened(recorded ? "періоди, графік WN8, історія боїв і деталі бою лишаються як зараз" : "решта показників і таблиця танків лишаються як зараз")}`;
  }
  function people() {
    const list = (rows, view) => renderRows(rows, view, profile(), avatar3);
    const parts = {
      list: () => friends().length ? panel(`<div class="me-sec"><h2>Список друзів <span class="count">${friends().length}</span></h2><a class="btn gold" href="#/me/friends/find">${icon("search")}Знайти друга</a></div>${list(friends(), "friends")}`) : panel(`${sec("Список друзів")}${emptyHtml("users", "Поки немає друзів", "Знайдіть друга за іменем або кодом чи надішліть йому посилання", '<a class="btn gold" href="#/me/friends/find">Знайти друга</a>')}`),
      requests: () => panel(`<div class="me-sec"><h2>Запити</h2>${segment("way", "Напрям", [["in", `Вхідні (${incoming().length})`], ["out", "Вихідні (0)"]], "in")}</div>${incoming().length ? list(incoming(), "incoming") : emptyHtml("users", "Нових запитів немає", "Коли хтось захоче додати вас у друзі, запит буде тут")}`),
      find: () => `<div class="me-two friends-find">${panel(`${sec("Знайти друга")}<form class="me-form" data-demo-form><label class="me-lab" for="who">Ім’я профілю або код друга</label><div class="me-join"><input id="who" autocomplete="off" maxlength="40"><button class="btn gold">Знайти</button></div></form>${noteHtml("info", "Статистику будь-якого гравця EU за ніком шукайте в полі вгорі сторінки")}`)}
      ${panel(`${sec("Запросити")}<p class="muted">Надішліть код або посилання тому, з ким граєте.</p><code data-friends-own-code>7F3A-19C2-B04E</code><button type="button" class="btn" data-say="У макеті посилання не створюється">${icon("link")}Посилання-запрошення</button>`)}</div>`,
      blocks: () => panel(`${sec("Заблоковані профілі")}${list(BLOCKED, "blocks")}`)
    };
    return `${title("Друзі")}<div class="me-stack me-touch friends-panel">${parts[where.section]()}</div>`;
  }
  function friend() {
    const f = FRIENDS.find((x) => x.person.public_id === where.arg);
    if (!f) return panel(emptyHtml("users", "Цієї людини немає серед друзів", "Можливо, дружбу скасовано", '<a class="btn" href="#/me/friends">До друзів</a>'));
    const n = numbers(lastDays(f, 30));
    return `<div class="me-stack me-touch"><a class="link-b rt-back" href="#/me/friends">${icon("back")}Усі друзі</a>
    ${panel(`<div class="rt-head">${avatar3(f.person)}<div class="me-who"><h1 class="nv-h" tabindex="-1">${esc(f.person.display_name)}</h1><p>Друзі з ${fmtDate(f.since)}</p></div></div>`)}
    ${panel(`${sec("Статистика")}<div class="me-kpis">${kpi("Бої", n.battles)}${kpi("WN8", wn8Html(n.wn8, "", "sm"))}${kpi("Вінрейт", fmtPct(n.winrate))}${kpi("Сер. шкода", fmt0(n.damage))}</div>`)}${shortened("порівняння, бої й нагороди друга лишаються як зараз")}</div>`;
  }
  var CHOICE = ["14609", "13825", "2721", "7169", "6929", "2433", "3473", "19217"];
  var whose = () => `<div class="toolbar picker rise" style="--i:1"><span class="lbl">${icon("user")}Чиї танки</span><div class="chips nv-chips"><button type="button" class="chip on">${guest() ? "Без гравця" : "Мої"}</button>${WATCHED.map((p) => `<button type="button" class="chip" data-say="У макеті гравець не змінюється">${avatar(p.nickname, "sm")}${esc(p.nickname)}</button>`).join("")}</div></div>`;
  function limits(kind) {
    const marks = kind === "marks", cols = marks ? ["1 позначка", "2 позначки", "3 позначки"] : ["III", "II", "I", "Майстер"], shares = marks ? [1.02, 1.5, 2.02] : [0.42, 0.62, 0.86, 1.3];
    return `${head(marks ? "marks" : "medal", "Сервер EU", marks ? "Позначки на стволі" : "Знак класності «Майстер»", marks ? "Скільки сумарної шкоди потрібно в середньому за бій." : "Скільки досвіду потрібно за один бій.")}${whose()}
    <div class="tw nv-gap" tabindex="0" role="region" aria-label="Пороги"><table><thead><tr><th class="sticky">Танк</th>${cols.map((c) => `<th class="num">${c}</th>`).join("")}</tr></thead><tbody>${CHOICE.map((id2) => `<tr><td class="sticky">${tankHtml(veh, id2)}</td>${shares.map((x) => `<td class="num"><b class="thv">${fmt0(Math.round((marks ? ev[id2][0] : 1150) * x))}</b></td>`).join("")}</tr>`).join("")}</tbody></table></div>
    ${shortened("числа вигадані; пошук за назвою, рівень, клас і «Лише мої танки» лишаються як зараз")}`;
  }
  var missions = () => `${head("flag", "Особисті бойові завдання", "Танки для ЛБЗ", "Умови кожного завдання і ваші танки, на яких його можна виконати.")}${whose()}${shortened("кампанії, операції й добір танків лишаються як зараз")}`;
  function tank() {
    const v = veh[where.arg];
    const pick = CHOICE.map((id2) => `<a class="pop-card" href="#/tank/${id2}"><span class="pop-img">${icon("tank")}</span><span class="pop-name"><span class="tier-b">${tierRoman(veh[id2].t)}</span><b>${esc(veh[id2].n)}</b></span><span class="pop-sub">${esc(className(veh[id2].c))}</span></a>`).join("");
    if (!v) return `${head("tank", "Довідка по танку · EU", "Оберіть танк", "Позначки, «Майстер», очікувані значення WN8, ЛБЗ і огляди. Будь-який танк знайде поле вгорі.")}<div class="section-head"><h2>${icon("flame")}Популярні</h2></div><div class="pop-grid">${pick}</div>${shortened("популярні в друзів і на EU та свіжі огляди лишаються як зараз")}`;
    const e = ev[where.arg], step = (list, names) => `<div class="steps">${list.map((x, i) => `<div class="step s${i}"><span>${names[i]}</span><b>${fmt0(x)}</b></div>`).join("")}</div>`;
    return `<a class="crumb rise" href="#/tank">${icon("back")}Інший танк</a><div class="panel hero tank-hero rise"><div><div class="hero-id"><span class="tier-xl">${tierRoman(v.t)}</span><div class="nv-min"><h1 tabindex="-1">${esc(v.fn || v.n)}</h1><div class="hero-meta"><span>${esc(className(v.c))}</span><span>${esc(nationName(v.na))}</span></div></div></div></div></div>
    <div class="tank-grid"><div class="panel rise"><div class="section-head"><h2>${icon("marks")}Позначки на стволі</h2></div>${step([1.02, 1.5, 2.02].map((x) => e[0] * x), ["1 позначка", "2 позначки", "3 позначки"])}</div>
      <div class="panel rise"><div class="section-head"><h2>${icon("medal")}Знак «Майстер»</h2></div>${step([483, 713, 989, 1495], ["III", "II", "I", "Майстер"])}</div></div>${shortened("пороги вигадані; хто грав, очікувані значення, огляди й ЛБЗ лишаються як зараз")}`;
  }
  function mods() {
    const mod = (id2, color, version, size, text, steps, main) => `<div class="panel mod rise"><div class="mod-head"><span class="svc-ico" style="--g:${color}">${icon("puzzle")}</span><div class="mod-title"><h2>${id2} <span class="tag">${version}</span></h2><div class="mod-meta"><span>${icon("tank")}Клієнт 2.4.2.2</span><span>${icon("download")}${size}</span></div></div>
      <div class="mod-dls"><button type="button" class="btn ${main ? "gold " : ""}mod-dl" data-say="У макеті файл не завантажується">${icon("download")}Завантажити</button></div></div><p class="mod-desc">${text}</p><h3>Як встановити</h3><ol class="mod-steps">${steps.map((s) => `<li>${s}</li>`).join("")}</ol></div>`;
    return `${head("puzzle", "Для клієнта World of Tanks", "Мод BattleSync", "Надсилає на TankPulse точну статистику кожного бою. Перевірте, що версія гри збігається.")}
    ${mod("BattleSync", "linear-gradient(135deg,#2f8cff,#163a7a)", "0.4.0", "78 КБ", "Кожен бій записується окремо, і його можна відкрити: карта, склад команд, шкода, хронологія. У бою мод нічого не показує й переваги не дає.", ["Завантажте й запустіть установник. Він сам знайде гру.", "Зіграйте бій. Він з’явиться в «Мій профіль» → «Бої»."], true)}
    ${guest() ? "" : `<p class="nv-gap"><a class="link-b" href="#/me/games">${icon("link")}Створити ключ для мода — у «WG-акаунти»</a></p>`}
    <div class="section"><div class="section-head"><h2>Інші моди</h2></div>${mod("StyleHub", "linear-gradient(135deg,#d77900,#7a2e12)", "1.2.2", "458 МБ", "Стилі для танків. Видно лише вам.", ["Завантажте файл.", "Покладіть його в папку mods вашої версії гри."])}</div>${shortened("опис і кроки встановлення лишаються з чинної сторінки")}`;
  }
  var ACCOUNT = {
    settings: ["Налаштування", "ім’я, опис, аватар, приватність, пошук і листи"],
    games: ["WG-акаунти", "два слоти, збір і пауза, ключі BattleSync, від’єднання"],
    security: ["Безпека", "способи входу, сесії, «Вийти» і «Вийти з усіх пристроїв»"]
  };
  function account() {
    const [heading, text] = ACCOUNT[where.section];
    const inner = where.section === "games" ? games().length ? `<ul class="rows">${games().map((g) => `<li><span class="r-ico wg" aria-hidden="true">${icon("tank")}</span><div class="me-who"><b>${g.nickname}</b><p class="muted small">EU · ${g.is_primary ? "основний" : "другий"} · збір увімкнено</p></div><div class="me-acts"><button type="button" class="btn sm" data-say="У макеті ключ не створюється">${icon("plus")}Ключ BattleSync</button></div></li>`).join("")}${games().length < 2 ? `<li><span class="r-ico" aria-hidden="true">${icon("link")}</span><div class="me-who"><b>Слот 2 вільний</b><p class="muted small">Прив’яжіть другий акаунт через вхід Wargaming</p></div><div class="me-acts"><button type="button" class="btn sm gold" data-link-second>Додати WG-акаунт</button></div></li>` : ""}</ul>` : `<p class="muted">Ще немає жодного акаунта.</p><button type="button" class="btn gold" data-link-game>${icon("link")}Прив’язати через Wargaming</button>` : where.section === "security" ? `<div class="me-acts"><button type="button" class="btn" data-sign-out>${icon("back")}Вийти</button><button type="button" class="btn danger" data-sign-out>${icon("x")}Вийти з усіх пристроїв</button></div>` : `<form class="me-form" data-demo-form><label class="me-lab" for="own">Ім’я профілю</label><div class="me-join"><input id="own" value="${esc(name())}" maxlength="32"><button class="btn gold">Зберегти</button></div></form>`;
    return `${title(heading)}<div class="me-stack me-touch">${panel(`${sec(heading)}${inner}`)}${shortened(`тут без змін ${text}`)}</div>`;
  }
  var notices = () => `${title("Сповіщення")}<div class="me-stack me-touch notices-panel">${panel(`<div class="me-sec"><h2>Сповіщення</h2><a class="btn" href="#/me/settings">${icon("gear")}Налаштувати</a></div>${incoming().length ? `<ul class="rows">${incoming().map(newsRow).join("")}</ul>` : emptyHtml("bell", "Сповіщень немає", "Тут з’являться запити дружби та інші новини")}`)}</div>`;
  var moderation = () => `${title("Модерація")}<div class="me-stack me-touch">${panel(`<div class="me-sec"><h2>Модерація</h2><span class="tag gold">Адміністратор</span></div><div class="me-seg me-tabs" role="tablist" aria-label="Розділи модерації">${[["Скарги", 3], ["Оскарження", 2], ["Люди"], ["Журнал"], ["Команда"]].map(([t, c], i) => `<button type="button" role="tab" class="${i ? "" : "on"}" aria-selected="${!i}" data-say="У макеті модерації лише перший розділ">${t}${c ? ` <span class="count">${c}</span>` : ""}</button>`).join("")}</div>`)}${shortened("уся панель Phase 11 лишається як є, змінюється лише вхід до неї")}</div>`;
  function invitation() {
    const texts = {
      me: ["Мій профіль", "Ваші бої та статистика", [["battles", "Кожен бій окремо", "Танк, результат, шкода й WN8 одразу після гри"], ["chart", "WN8 у часі", "Сьогодні, 7, 30 і 90 днів, за кожним танком"], ["trophy", "Рівень і нагороди", "За зіграні бої"]]],
      friends: ["Друзі", "Грайте разом із друзями", [["users", "Свої люди поруч", "Додайте друга за іменем, кодом або посиланням"], ["chart", "Порівняння", "Ваші показники й показники друга поруч"], ["lock", "Приватність", "Ви вирішуєте, що бачать друзі"]]],
      ratings: ["Рейтинги", "Рейтинг друзів і всіх гравців", [["trophy", "Місце серед друзів", "За WN8, вінрейтом, шкодою чи боями"], ["users", "Усі гравці TankPulse", "Участь лише за вашою згодою"]]]
    };
    const [, heading, rows] = texts[where.arg];
    return `<div class="me-stack">${panel(`<div class="me-sec"><h1 tabindex="-1" class="nv-h">${heading}</h1></div><ul class="rows">${rows.map(([glyph, b, p]) => `<li><span class="r-ico" aria-hidden="true">${icon(glyph)}</span><div class="me-who"><b>${b}</b><p class="muted small">${p}</p></div></li>`).join("")}</ul>
    <div class="nv-start"><a class="btn gold" href="#/auth/login">${icon("user")}Увійти</a><a class="btn" href="#/ratings">Подивитись рейтинг без входу</a></div><p class="muted small">Вхід через Wargaming, Google або пошту. Пароль від гри TankPulse не бачить.</p>`)}</div>`;
  }
  var signIn = () => authPage("Вхід", `<form data-sign-in><label>Пошта<input type="email" autocomplete="off"></label><label>Пароль<input type="password" autocomplete="off"></label><button type="submit" class="btn gold">Увійти</button></form><div class="row"><button type="button" class="btn" data-sign-in>Google</button><button type="button" class="btn" data-sign-in>Wargaming (EU)</button></div><p class="muted">У макеті будь-яка кнопка входить без даних. «Реєстрація поштою» і «Забули пароль?» лишаються тут, як зараз.</p>`);
  var plainPage = (heading, text) => `${authPage(heading, `<section><p class="muted">${text}</p></section>`)}`;
  var VIEWS = {
    overview,
    stats,
    battles: history2,
    achievements,
    board: friendsBoard,
    all: allBoard,
    open: openBoard,
    player: () => player(where.player),
    friends: people,
    friend,
    marks: () => limits("marks"),
    mastery: () => limits("mastery"),
    pm: missions,
    tank,
    mods,
    settings: account,
    games: account,
    security: account,
    notifications: notices,
    moderation,
    guest: invitation,
    auth: signIn,
    battle: () => `<a class="crumb" href="#/ratings">${icon("back")}Рейтинги</a>${plainPage("Деталі бою", "Чинна сторінка бою без змін.")}`,
    rules: () => plainPage("Правила", "Чинна сторінка правил без змін."),
    invite: () => plainPage("Запрошення", "Чинна сторінка запрошення без змін."),
    unsubscribe: () => plainPage("Відписка від листів", "Чинна сторінка без змін."),
    suspended: () => plainPage("Профіль заблоковано", "Чинна сторінка без змін."),
    missing: () => plainPage("Такої сторінки немає", 'Перевірте адресу або поверніться <a href="#/">на головну</a>.')
  };
  var OWN = /* @__PURE__ */ new Set(["overview", "stats", "battles", "achievements", "board", "all", "friends", "friend", "settings", "games", "security", "notifications", "moderation", "guest"]);
  var tabName = ({ tab, section }) => SECTIONS2[tab]?.find(([key]) => key === section)?.[1] ?? TABS.find(([key]) => key === tab)[1];
  var SAYS_WAIT = { me: "Завантажуємо профіль…", ratings: "Завантажуємо рейтинг…", friends: "Завантажуємо друзів…" };
  var where = {};
  var homeFind = null;
  var barFind = finder(document.getElementById("find"), findOptions(() => closeFind(true)));
  nav.innerHTML = tabsHtml();
  var top = document.querySelector(".top");
  document.querySelector(".top-in").insertBefore(Object.assign(document.createElement("button"), {
    type: "button",
    className: "auth-link nv-open-find",
    innerHTML: icon("search"),
    ariaLabel: "Знайти гравця або танк",
    ariaExpanded: "false"
  }), topMe);
  var openButton = top.querySelector(".nv-open-find");
  var closeMenu = bindAccount(topMe);
  function findOptions(onClose) {
    return {
      veh,
      onClose,
      signedIn: () => !guest(),
      open: (to) => {
        if (location.hash === to) draw();
        else location.hash = to;
      },
      players: (value) => new Promise((resolve, reject) => {
        if (state.find === "wait") return;
        setTimeout(() => state.find === "fail" ? reject(new Error("unavailable")) : resolve(EU.filter((p) => p.nickname.toLowerCase().startsWith(value.toLowerCase()))), 350);
      })
    };
  }
  function finding(on) {
    top.classList.toggle("nv-finding", on);
    openButton.ariaExpanded = String(on);
    openButton.ariaLabel = on ? "Закрити пошук" : "Знайти гравця або танк";
    openButton.innerHTML = icon(on ? "back" : "search");
  }
  function closeFind(back2) {
    if (!top.classList.contains("nv-finding")) return;
    finding(false);
    if (back2 === true) openButton.focus();
  }
  function openFind() {
    if (homeFind?.visible()) return homeFind.focus();
    if (!barFind.visible()) finding(true);
    barFind.focus();
  }
  function drawTop() {
    document.body.classList.toggle("nv-guest-home", Boolean(where.home && guest()));
    markTab(nav, where.tab, context());
    if (guest()) topMe.innerHTML = `<a class="auth-link btn gold nv-in" href="#/auth/login">Увійти</a>`;
    else {
      topMe.innerHTML = `<a class="auth-link top-bell" id="bell" href="#/me/notifications"${where.tab === "bell" ? ' aria-current="page"' : ""}>${icon("bell")}<b hidden></b></a>${accountHtml({ name: name(), avatar: avatar3(profile(), "sm"), cases: cases2(), staff: staff(), section: where.tab === "account" || where.view === "rules" ? where.section ?? "rules" : "" })}`;
      topMe.querySelector(".nv-me").classList.toggle("on", where.tab === "account");
      const bell = topMe.querySelector("#bell");
      setCount(bell.querySelector("b"), unread2().length, "Нових");
      bell.setAttribute("aria-label", unread2().length ? `Сповіщення, нових: ${unread2().length}` : "Сповіщення");
    }
  }
  function draw(quiet = false) {
    where = place(location.hash, context());
    if (where.to) {
      const find = where.find;
      window.history.replaceState(null, "", where.to);
      draw();
      if (find) openFind();
      return;
    }
    if (where.tab === "me" && where.arg && games().some((g) => String(g.account_id) === where.arg)) state.game = Number(where.arg);
    drawTop();
    const own = OWN.has(where.view);
    const heading = () => title(tabName(where));
    const body = state.answer === "wait" && where.tab ? `${heading()}<div class="me-panel">${loading(SAYS_WAIT[where.tab] ?? "Завантаження…")}</div>` : state.answer === "fail" && where.tab ? heading() + failure("Не вдалося завантажити дані. Перевірте з’єднання і спробуйте ще раз", "view") : VIEWS[where.view]();
    app.innerHTML = `${sectionsHtml(where, context(), where.tab === "me" && games().length > 1 ? game().account_id : null)}<div class="${own || state.answer !== "ok" ? "me-view" : "nv-page"}" data-section="${where.view}">${body}${FEEDBACK}</div>${demo()}`;
    const view = app.querySelector("[data-section]");
    if (quiet) {
      view.classList.add("rt-still");
      view.querySelectorAll(".rise").forEach((el) => el.classList.remove("rise"));
    } else {
      reveal(view);
      countUp(view, 800);
    }
    const chart = view.querySelector("[data-chart]");
    if (chart) renderWn8Chart(chart, daily(lastDays(game(), state.days)), [], "", null, null, { height: 164 });
    homeFind = null;
    const here = view.querySelector("[data-find-here]");
    if (here) homeFind = finder(here, findOptions(() => {
    }));
  }
  var say = (text) => announce(app.querySelector(".me-feedback"), text);
  function demo() {
    if (query.has("bare")) return "";
    const row = (label, key, list) => `<div role="group" aria-label="${label}"><span>${label}</span>${list.map(([value, text]) => `<button type="button" class="btn sm" data-demo="${key}" data-value="${value}" aria-pressed="${String(state[key]) === String(value)}">${text}</button>`).join("")}</div>`;
    return `<div class="rt-demo"><b>Прототип · стан екрана</b>
    ${row("Хто", "who", [["guest", "Гість"], ["none", "Без гри"], ["one", "Одна гра"], ["two", "Дві гри"], ["admin", "Адміністратор"]])}
    ${row("Друзі", "friends", [["true", "Є"], ["false", "Немає"]])}${row("Новий запит", "news", [["true", "Є"], ["false", "Немає"]])}${row("Ім’я", "long", [["false", "Звичайне"], ["true", "Довге"]])}
    ${row("Екран", "answer", [["ok", "Дані"], ["wait", "Завантаження"], ["fail", "Помилка"]])}${row("Пошук гравця", "find", [["ok", "Відповідає"], ["wait", "Чекає"], ["fail", "Помилка"]])}</div>`;
  }
  function answerRequest(id2, accept) {
    const r = state.incoming.find((x) => x.person.public_id === id2);
    state.incoming = state.incoming.filter((x) => x !== r);
    if (accept) state.list = [{ person: { ...r.person, relation: "friend" }, skill: 0.85, seed: 51, since: TODAY }, ...state.list];
    draw(true);
    say(accept ? "Додано в друзі" : "Запит прибрано");
    app.querySelector("h1")?.focus({ preventScroll: true });
  }
  function signIn_(who) {
    state.who = who;
    state.game = null;
    state.second = false;
    location.hash = who === "guest" ? "#/" : "#/me/overview";
    draw();
    scrollTo(0, 0);
  }
  document.addEventListener("click", (event) => {
    const button = event.target.closest("button, a");
    if (!button) return;
    const d = button.dataset;
    if (button === openButton) return top.classList.contains("nv-finding") ? closeFind(true) : openFind();
    if ("signOut" in d) return signIn_("guest");
    if ("signIn" in d) return signIn_("one");
    if ("linkGame" in d) return signIn_("one");
    if ("linkSecond" in d) {
      state.second = true;
      draw(true);
      return say("Акаунт додано");
    }
    if (d.demo) {
      state[d.demo] = d.value === "true" ? true : d.value === "false" ? false : d.value;
      if (d.demo === "who") state.second = false;
      if (d.demo === "news") state.incoming = INCOMING.slice();
      draw();
      return app.querySelector(`[data-demo="${d.demo}"][data-value="${d.value}"]`)?.focus({ preventScroll: true });
    }
    if (d.accept || d.decline) return answerRequest(d.accept || d.decline, Boolean(d.accept));
    const row = button.closest("[data-friends-row]");
    if (row && button.closest(".me-acts") && button.tagName === "BUTTON" && where.section === "requests") return answerRequest(incoming()[Number(row.dataset.friendsRow)].person.public_id, button.classList.contains("gold"));
    if (row && button.closest(".me-acts") && button.tagName === "BUTTON") return say("У макеті ця дія не виконується");
    if ("friendsRetry" in d) {
      state.answer = "ok";
      draw();
      return app.querySelector("h1")?.focus({ preventScroll: true });
    }
    if ("battle" in d) return say("Деталі бою відкриваються, як зараз");
    if (d.say) return say(d.say);
    const choice = [["days", "days", Number], ["window", "period", String], ["open", "open", String]].find(([key]) => key in d);
    if (choice) {
      state[choice[1]] = choice[2](d[choice[0]]);
      draw(true);
      app.querySelector(`[data-${choice[0]}="${d[choice[0]]}"]`)?.focus({ preventScroll: true });
    }
  });
  document.addEventListener("submit", (event) => {
    event.preventDefault();
    if (event.target.matches("[data-sign-in]")) signIn_("one");
    else say("У макеті нічого не надсилається");
  });
  document.addEventListener("keydown", (event) => {
    sectionKeys(event);
    if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.target.closest("input, textarea, select")) {
      event.preventDefault();
      openFind();
    }
  });
  document.addEventListener("pointerdown", (event) => {
    if (!top.contains(event.target)) closeFind();
  });
  document.querySelector(".nv-skip").addEventListener("click", (event) => {
    event.preventDefault();
    app.focus();
  });
  addEventListener("hashchange", (event) => {
    const left = new URL(event.oldURL).hash;
    if (left && !/^#\/(player|overall|battle)\//.test(left)) from = left;
    closeFind();
    closeMenu();
    if (where.view === "notifications") state.read = true;
    draw();
    scrollTo({ top: 0, behavior: "instant" });
    document.title = `${app.querySelector("h1")?.textContent ?? "TankPulse"} · TankPulse, прототип`;
  });
  addEventListener("resize", () => placeAgain());
  var placeAgain = () => markTab(nav, where.tab, context());
  draw();
})();
