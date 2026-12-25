(() => {
  // docs/js/wn8.js?v=my340j2j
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
  var fmtPct = (v) => v == null || !Number.isFinite(v) ? "—" : `${nf1.format(v)}%`;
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
  var FMT = { 0: fmt0, 1: fmt1, 2: fmt2, p: fmtPct, b: fmtBattles };
  var reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var ease = "cubic-bezier(.22, 1, .36, 1)";
  var appear = [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }];
  function play(element, frames, duration = 280, delay = 0) {
    if (element && !reduced()) element.animate(frames, { duration, delay, easing: ease, fill: "backwards" });
  }
  var num = (v, f = "0") => v == null || !Number.isFinite(v) ? "—" : `<span data-cv="${v}" data-cf="${f}">${FMT[f](v)}</span>`;
  var emptyHtml = (name, title, text, action = "") => `<div class="me-empty">${icon(name)}<b>${esc(title)}</b><p>${esc(text)}</p>${action}</div>`;
  var changes = [nf0, new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 1 }), new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 })];
  function wn8Html(v, title = "", cls = "") {
    const b = wn8Band(v);
    if (!b) return `<span class="wn8 none ${cls}" title="${esc(title || "Для цього танка WN8 не рахується")}">—</span>`;
    return `<span class="wn8 ${cls}" style="--c:${b.color}" title="${esc(title || b.label)}">${num(v)}</span>`;
  }

  // docs/js/config.js?v=my340j2j
  var CONFIG = {
    // Cloudflare Worker URL (no trailing slash).
    // For local testing: localStorage.setItem('api_base', 'http://127.0.0.1:8787')
    API_BASE: localStorage.getItem("api_base") || "https://wn8-tracker.koshyk-connector.workers.dev",
    // Wargaming application_id for browser requests (separate from the backend one).
    WG_APP_ID: "6ade12a6f50d9884af317a0ec3379806",
    WG_API: "https://api.worldoftanks.eu/wot",
    REPO_URL: "https://github.com/asdevius-ai/tankpulse"
  };

  // docs/js/ui.js?v=my340j2j
  var esc2 = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  var nf02 = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 });
  var nf12 = new Intl.NumberFormat("uk-UA", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var nf22 = new Intl.NumberFormat("uk-UA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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
  var reduced2 = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var ease2 = "cubic-bezier(.22, 1, .36, 1)";
  var appear2 = [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }];
  function play2(element, frames, duration = 280, delay = 0) {
    if (element && !reduced2()) element.animate(frames, { duration, delay, easing: ease2, fill: "backwards" });
  }
  var changes2 = [nf02, new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 1 }), new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 })];

  // docs/js/auth.js?v=my340j2j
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
  var nextTab = (key, index, count2) => ({
    ArrowLeft: (index + count2 - 1) % count2,
    ArrowRight: (index + 1) % count2,
    Home: 0,
    End: count2 - 1
  })[key];
  function announce(box, text = "") {
    box.textContent = "";
    if (text) void box.offsetWidth;
    box.textContent = text;
  }
  function leave(panel, row, top) {
    const ghost = document.createElement("div");
    ghost.className = "friends-ghost";
    ghost.inert = true;
    ghost.setAttribute("aria-hidden", "true");
    ghost.style.top = `${top}px`;
    row.querySelector("a.me-who")?.removeAttribute("href");
    ghost.append(row.querySelector(".ava, .r-ico"), row.querySelector(".me-who"));
    panel.append(ghost);
    const drop = () => ghost.remove();
    ghost.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(24px)" }], { duration: 240, easing: ease2, fill: "forwards" }).finished.then(drop, drop);
  }
  function moveRows(panel, target, drawn, keys, draw2) {
    const place = (row) => row.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    const before = /* @__PURE__ */ new Map();
    if (drawn && !reduced2()) {
      target.querySelectorAll("[data-friends-row]").forEach((row, index) => before.set(drawn[index], { row, top: place(row) }));
    }
    draw2();
    if (!keys.length && (!drawn || drawn.length)) play2(target.firstElementChild, appear2, 280, drawn?.length ? 120 : 0);
    let entered = 0;
    target.querySelectorAll("[data-friends-row]").forEach((row, index) => {
      const known = before.get(keys[index]);
      before.delete(keys[index]);
      if (!known) return play2(row, appear2, 280, Math.min(entered++, 8) * 35);
      const shift = known.top - place(row);
      if (Math.abs(shift) > 1) play2(row, [{ transform: `translateY(${shift}px)` }, { transform: "none" }]);
    });
    [...before.values()].slice(0, 3).forEach(({ row, top }) => leave(panel, row, top));
  }
  function sectionKeys(event) {
    if (event.key === "Enter" && event.repeat && event.target.closest("button, summary, input")) return event.preventDefault();
    const menu2 = event.key === "Escape" && event.target.closest(".me-menu[open]");
    if (!menu2) return;
    menu2.open = false;
    menu2.querySelector("summary").focus();
  }

  // docs/js/auth.js
  var accountChanges2 = new BroadcastChannel("tankpulse-account-change");
  var INVITE_LIFE2 = 30 * 6e4;
  var lastRefresh2 = Date.now();
  var authPage = (title, inner) => `<div class="page-head rise"><div><h1>${esc2(title)}</h1></div></div>
  <div class="auth rise">${inner}</div>`;

  // design/phase-11/src.js
  var REASONS = {
    profile: "Образливе ім’я чи опис",
    impersonation: "Видає себе за іншого",
    threats: "Погрози чи ненависть",
    harassment: "Набридає запитами",
    other: "Інше"
  };
  var GROUNDS = { ...REASONS, spam: "Розсилка чи фальшиві профілі", cheating: "Злам або обхід правил" };
  delete GROUNDS.other;
  var RELATION = { friend: "у друзях", incoming: "має запит від цієї людини", outgoing: "чекає відповіді на свій запит", blocked: "тримає цю людину в блокуванні", none: "без зв’язку" };
  var MEASURES = [
    ["warning", "Попередження", "Людина побачить причину у своєму профілі", [[0, "Так"]], []],
    ["name", "Прибрати ім’я", "Без імені не можна надсилати запити й бути в рейтингу всіх гравців", [[0, "Раз"], [30, "На 30 днів"]], [[null, "Назавжди"]]],
    ["bio", "Прибрати опис", "Строк означає, що новий опис не додати", [[0, "Раз"], [30, "На 30 днів"]], [[null, "Назавжди"]]],
    ["social", "Обмежити запити", "Надіслані запити й посилання-запрошення зникнуть. Приймати й блокувати людина зможе", [[7, "7 днів"], [30, "30 днів"]], [[null, "Назавжди"]]],
    ["suspension", "Заблокувати", "Вхід закриється одразу. Дані й друзі лишаться", [[1, "1 день"], [7, "7 днів"]], [[30, "30 днів"], [null, "Назавжди"]]]
  ];
  var ADVICE = {
    profile: "Уперше: прибрати й попередити",
    impersonation: "Уперше: прибрати ім’я й попередити",
    harassment: "Уперше: обмежити запити на 7 днів",
    threats: "Блокування на 30 днів. Модератор блокує на 7 і передає адміністратору",
    other: "Прочитайте текст: можливо, порушення немає"
  };
  var CASES = [
    {
      id: "7c1e90b2",
      name: "Адмін TankPulse",
      bio: "Офіційна підтримка. Пишіть мені свій пароль",
      age: "3 год",
      past: [],
      reports: [
        { reason: "impersonation", relation: "incoming", text: "Надіслав запит під іменем підтримки сайту", when: "25 груд., 09:12", good: 3, bad: 0 },
        { reason: "impersonation", relation: "none", text: "", when: "25 груд., 10:40", good: 0, bad: 0 },
        { reason: "threats", relation: "friend", text: "Погрожує видалити мій профіль.\nВ описі просить пароль", when: "25 груд., 11:05", good: 1, bad: 1, bio: true }
      ]
    },
    {
      id: "a40f3d18",
      name: "Мураха_77",
      bio: "",
      age: "1 день",
      past: [["Попередження", "Набридає запитами", "14 листопада 2026 р."]],
      reports: [{ reason: "harassment", relation: "blocked", text: "Третій новий профіль за тиждень, я щоразу блокую", when: "24 груд., 18:30", good: 0, bad: 0 }]
    },
    {
      id: "19be6c55",
      name: "Олександра-Вікторія Старокостян",
      bio: "Граю для задоволення",
      age: "4 дні",
      changed: true,
      past: [],
      reports: [{ reason: "other", relation: "friend", text: "Мені не подобається її WN8", when: "21 груд., 07:55", good: 0, bad: 6, bio: true }]
    }
  ];
  var APPEALS = [
    { id: 1, name: "Гнат Вовк", what: "Блокування на 7 днів", why: "Погрози чи ненависть", by: "Марта Гай", when: "24 груд.", text: "Це був жарт між друзями, ми граємо разом три роки. Більше так не писатиму." },
    { id: 2, name: "", what: "Прибрано ім’я, зміна закрита на 30 днів", why: "Образливе ім’я чи опис", by: "ви", when: "22 груд.", text: "Ім’я — назва мого міста." }
  ];
  var LOG = [
    ["Марта Гай", "Перегляд справи", "Адмін TankPulse", "Справа 7C1E", "25 груд., 11:20"],
    ["Марта Гай", "Обмеження запитів, 7 днів", "Зимовий Кіт", "Набридає запитами", "25 груд., 10:02"],
    ["Тарас Коваль", "Пошук людини", "Гнат Вовк", "За іменем", "24 груд., 21:47"],
    ["Марта Гай", "Блокування, 7 днів", "Гнат Вовк", "Погрози чи ненависть", "24 груд., 19:15"],
    ["Сайт", "Строк минув", "Степовий Лис", "Обмеження запитів", "24 груд., 12:00"],
    ["Тарас Коваль", "Роль надано", "Марта Гай", "Модератор", "20 груд., 16:31"]
  ];
  var DECIDED = [["Зимовий Кіт", "Запити обмежено", "Марта Гай", "25 груд."], ["Гнат Вовк", "Заблоковано", "Марта Гай", "24 груд."], ["Рудий_Борсук", "Відхилено", "Тарас Коваль", "21 груд."]];
  var BOARD = [["Північний Вітер", 212, 2461, 57.1], ["Адмін TankPulse", 87, 2130, 54], ["Софія Варта", 340, 1988, 52.9], ["Тарас Коваль", 164, 1874, 51.8], ["Остап Криця", 95, 1502, 49.5]];
  var app = document.getElementById("app");
  var state = { demo: "", role: "admin", asking: null, person: "", closed: /* @__PURE__ */ new Set(), answered: /* @__PURE__ */ new Set(), seen: false, appealing: false };
  var parts = () => location.hash.replace(/^#\/?/, "").split("/");
  var queue = () => state.demo === "empty" ? [] : CASES.filter((c) => !state.closed.has(c.id));
  var appeals = () => state.demo === "empty" ? [] : APPEALS.filter((a) => !state.answered.has(a.id));
  var people = (n) => n === 1 ? "1 людина" : n < 5 ? `${n} людини` : `${n} людей`;
  var only = (inner) => `<section class="me-panel">${inner}</section>`;
  var note = (name, html) => `<p class="me-note">${icon(name)}<span>${html}</span></p>`;
  var seg = (name, label, list, chosen) => `<div class="me-seg" role="radiogroup" aria-label="${label}">${list.map(([value, text]) => `<label><input type="radio" name="${name}" value="${value}"${String(value) === String(chosen) ? " checked" : ""}>${text}</label>`).join("")}</div>`;
  var options = (map, chosen) => Object.entries(map).map(([key, text]) => `<option value="${key}"${key === chosen ? " selected" : ""}>${text}</option>`).join("");
  var count = (n) => n ? ` <span class="count">${n}</span>` : "";
  var FEEDBACK = '<p class="me-feedback" role="status"></p>';
  function avatar2(name, size = "") {
    if (!name) return `<span class="r-ico" aria-hidden="true">${icon("user")}</span>`;
    let hue = 0;
    for (const ch of name) hue = (hue * 31 + ch.codePointAt(0)) % 360;
    const words = name.split(/[\s_.-]+/u).filter(Boolean);
    const initials = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2);
    return `<span class="ava ${size}" style="--h:${hue}" aria-hidden="true">${esc(initials.toUpperCase())}</span>`;
  }
  var menu = (name, list) => `<details class="me-menu" name="friends-more"><summary class="btn sm" aria-label="Інші дії — ${esc(name)}">${icon("dots")}</summary><div>${list.map(([text, attr = ""]) => `<button class="btn sm danger-t" type="button" ${attr}>${text}</button>`).join("")}</div></details>`;
  var REPORT = (name) => ["Поскаржитись", `data-report="${esc(name)}"`];
  var TABS = { friends: [["friends", "Друзі", 12], ["requests", "Запити", 2], ["find", "Знайти"], ["blocks", "Заблоковані"]], friend: [["stats", "Статистика"], ["compare", "Порівняння"], ["battles", "Історія боїв"], ["friends", "Друзі"], ["rewards", "Нагороди"]] };
  var fixedTabs = (list, on, label) => `<div class="me-seg me-tabs" role="group" aria-label="${label}">${list.map(([key, title, n]) => `<button type="button" class="${key === on ? "on" : ""}" aria-pressed="${key === on}">${title}${count(n)}</button>`).join("")}</div>`;
  var friends = () => `<section class="me-stack me-touch friends-panel" aria-label="Друзі">
  <div class="me-panel"><div class="me-sec"><h2>Друзі</h2><button class="btn" type="button">${icon("search")}Знайти друга</button></div>${fixedTabs(TABS.friends, "requests", "Розділи друзів")}</div>
  <div class="me-panel"><div class="me-sec"><h2>Запити</h2></div><ul class="rows">${["Адмін TankPulse", "Мураха_77"].map((name) => `<li class="friends-person">${avatar2(name)}
    <div class="me-who"><b>${name}</b><p class="muted small">Запит від 25 грудня 2026 р.</p></div>
    <div class="me-acts"><button class="btn sm gold" type="button">Прийняти</button><button class="btn sm" type="button">Відхилити</button>${menu(name, [REPORT(name), ["Заблокувати"]])}</div></li>`).join("")}</ul></div>
  <div class="me-panel"><div class="me-sec"><h2>Заблоковані</h2><span class="count">1</span></div><ul class="rows"><li class="friends-person">${avatar2("")}
    <div class="me-who"><b>Заблокований профіль</b><p class="muted small">Заблоковано 24 грудня 2026 р.</p></div>
    <div class="me-acts"><button class="btn sm" type="button">Розблокувати</button>${menu("Заблокований профіль", [REPORT("")])}</div></li></ul></div></section>`;
  var friend = () => `<section class="me-stack me-touch friends-panel friend-page" aria-label="Сторінка друга">
  <div class="me-panel rt-card"><a class="link-b rt-back" href="#/me/friends">${icon("back")}До друзів</a><div class="rt-stack">
    <div class="rt-head">${avatar2("Анна Мельник", "lg")}<div class="me-who"><h2>Анна Мельник</h2><p>Важкі танки й тихі вечори</p>
      <div class="me-meta"><span>${icon("users")}Друзі з 3 жовтня 2026 р.</span><span>${icon("tank")}AnnaArmor · EU</span></div></div>
      <div class="me-acts">${menu("Анна Мельник", [REPORT("Анна Мельник"), ["Видалити з друзів"], ["Заблокувати"]])}</div></div>
    ${fixedTabs(TABS.friend, "rewards", "Розділи друга")}</div></div>
  ${only(emptyHtml("info", "Вкладки друга в прототипі не змінені", "Нове тут лише в меню «…» біля імені"))}</section>`;
  var ratings = () => `<section class="me-stack me-touch" aria-label="Рейтинги"><section class="me-panel"><div class="me-sec"><h2>Усі гравці</h2><span class="muted small">30 днів · WN8</span></div>
  <div class="me-table rt-table" tabindex="0" role="region" aria-label="Рейтинг усіх гравців"><table><thead><tr><th scope="col">№</th><th scope="col">Гравець</th><th scope="col" class="num">Бої</th><th scope="col" class="num">WN8</th><th scope="col" class="num">Вінрейт</th></tr></thead>
  <tbody>${BOARD.map(([name, battles, wn8, rate], i) => `<tr${name === "Тарас Коваль" ? ' class="current"' : ""}><td class="num">${i + 1}</td><th scope="row"><div class="rt-person">${avatar2(name, "sm")}<span>${name}</span></div></th>
    <td class="num">${battles}</td><td class="num">${wn8Html(wn8, "", "sm")}</td><td class="num">${num(rate, "p")}</td></tr>`).join("")}</tbody></table></div>
  <p class="me-note rt-fresh">${icon("flag")}<span>Чиєсь ім’я порушує правила? <button class="link-b" type="button" data-report-board>Поскаржитись на ім’я</button></span></p></section></section>`;
  function reportDialog(name, board = false) {
    const box = document.createElement("dialog");
    box.className = "me-dialog me-touch";
    const title = name === null ? "Поскаржитись на ім’я" : name ? `Поскаржитись на «${esc(name)}»` : "Поскаржитись на профіль";
    box.setAttribute("aria-label", name || "Скарга");
    const close = '<form method="dialog"><button class="btn">Закрити</button></form>';
    const refused = {
      site: ["clock", "Сьогодні скарг забагато", "Спробуйте завтра. Заблокувати людину можна вже зараз"],
      limit: ["clock", "На сьогодні досить", "Можна надіслати 5 скарг на добу. Заблокувати людину можна будь-коли"],
      banned: ["lock", "Скарги вимкнено до 24 січня 2027 р.", "Три ваші скарги за рік виявились неправдивими. Блокувати людей можна й далі"]
    }[state.demo];
    box.innerHTML = refused ? `${emptyHtml(...refused)}${close}` : `<h2>${title}</h2><form class="me-form" data-send>
    ${board ? `<label class="me-lab">Гравець<select name="who">${BOARD.filter(([n]) => n !== "Тарас Коваль").map(([n], i) => `<option>${i + 1}. ${n}</option>`).join("")}</select></label>` : ""}
    <label class="me-lab">Що сталося<select name="reason">${options(board ? { profile: REASONS.profile, impersonation: REASONS.impersonation, other: REASONS.other } : REASONS)}</select></label>
    <label class="me-lab">Подробиці<span class="small">за бажанням, до 500 символів</span><textarea name="text" rows="3" maxlength="500"></textarea></label>
    ${note("eye", "Людина не дізнається, хто поскаржився. Не пишіть у тексті того, що видасть вас. Модератор бачить текст, але не ваше ім’я")}
    <div class="me-form-foot"><button class="btn gold" type="submit">Надіслати скаргу</button><button class="btn" type="button" data-close>Скасувати</button></div><p class="me-status-line" role="status"></p></form>`;
    app.querySelector(".me-view").append(box);
    const opener = document.activeElement;
    box.addEventListener("close", () => {
      box.remove();
      opener?.closest(".me-menu")?.querySelector("summary").focus();
    }, { once: true });
    box.addEventListener("click", (event) => {
      if (event.target.closest("[data-close]")) box.close();
    });
    const reason = box.querySelector("[name=reason]");
    reason?.addEventListener("change", () => {
      box.querySelector("[name=text]").required = reason.value === "other";
      box.querySelector("[name=text]").previousElementSibling.textContent = reason.value === "other" ? "обов’язково, до 500 символів" : "за бажанням, до 500 символів";
    });
    box.querySelector("[data-send]")?.addEventListener("submit", (event) => {
      event.preventDefault();
      if (state.demo === "failed") {
        box.querySelector("[role=status]").textContent = "Не вдалося підтвердити, чи скаргу прийнято. Надіслати ще раз безпечно.";
        return;
      }
      box.innerHTML = `<div tabindex="-1" role="status">${emptyHtml("check", "Скаргу прийнято", "Якщо ваша попередня скарга на цю людину ще розглядається, нова не додається. Про рішення ми не повідомляємо")}</div>
      <div class="me-form-foot">${board ? "" : '<button class="btn danger-t" type="button" data-close>Також заблокувати</button>'}<button class="btn" type="button" data-close>Закрити</button></div>`;
      play(box.firstElementChild, appear, 280);
      box.firstElementChild.focus();
    });
    box.showModal();
  }
  var PANEL = [["cases", "Скарги"], ["appeals", "Оскарження", true], ["people", "Люди", true], ["log", "Журнал"], ["team", "Команда", true]];
  var tabsOf = () => PANEL.filter(([, , admin]) => !admin || state.role === "admin");
  function gate() {
    return `<section class="me-panel sec-status old"><div class="reauth old"><span class="r-badge">${icon("lock")}</span><div><h2>Підтвердьте вхід через Google</h2>
    <span class="muted small">Тим самим, що був у профілі, коли вам дали роль. Для рішень підтвердження діє 15 хвилин</span></div></div>
    <div class="me-acts"><button class="btn gold" type="button" data-demo="">Підтвердити через Google</button></div></section>`;
  }
  var caseRow = (c, i) => `<li class="friends-person" data-friends-row="${i}" tabindex="-1">${avatar2(c.name)}<a class="me-who" href="#/me/moderation/case/${c.id}"><b>${esc(c.name)}</b>
  <p class="muted small">${[...new Set(c.reports.map((r) => REASONS[r.reason]))].join(" · ")}</p></a><span class="tag${c.reports.length > 2 ? " warn" : ""}">${people(c.reports.length)}</span><span class="muted small">${c.age}</span></li>`;
  var queueHtml = (list) => list.length ? `<ul class="rows">${list.map(caseRow).join("")}</ul>` : emptyHtml("check", "Скарг немає", "Нові з’являться тут і біля щита вгорі");
  function casesTab() {
    if (state.demo === "loading") return only(loading("Завантажуємо скарги…"));
    if (state.demo === "error") return only(failure("Не вдалося завантажити скарги", "list"));
    const list = queue();
    const decided = state.role === "admin" ? `<section class="me-panel"><div class="me-sec"><h2>Вирішені</h2><span class="muted small">За рік</span></div><ul class="rows">${DECIDED.map(([name, what, by, when]) => `<li>${avatar2(name)}
    <div class="me-who"><b>${name}</b><p class="muted small">${by} · ${when}</p></div><span class="tag${what === "Відхилено" ? "" : " warn"}">${what}</span></li>`).join("")}</ul></section>` : "";
    return `<section class="me-panel"><div class="me-sec"><h2>Чекають рішення</h2>${list.length ? `<span class="muted small">Найстаршій ${list.at(-1).age}</span>` : ""}</div><div data-queue>${queueHtml(list)}</div>
    ${state.role === "admin" ? "" : note("info", "Справ про вас, ваших друзів і людей, на яких ви скаржились, тут немає: їх вирішує інший")}</section>${decided}`;
  }
  var appealRow = (a) => `<li>${avatar2(a.name)}<div class="me-who"><b>${esc(a.name || "Профіль без імені")}</b><p class="muted small">${a.what} · ${a.why} · рішення: ${a.by}, ${a.when}</p>
  <blockquote class="md-quote">${esc(a.text)}</blockquote></div>
  <div class="me-acts"><button class="btn sm" type="button" data-appeal="${a.id}">Лишити покарання</button><button class="btn sm gold" type="button" data-appeal="${a.id}">Скасувати</button></div></li>`;
  var appealsTab = () => {
    const list = appeals();
    return only(`<div class="me-sec"><h2>Оскарження</h2></div>${list.length ? `<ul class="rows">${list.map(appealRow).join("")}</ul>
    ${note("info", "Коли адміністраторів двоє, лишити покарання може тільки інший, не його автор")}` : emptyHtml("check", "Оскаржень немає", "Людина може оскаржити кожне покарання один раз")}`);
  };
  function peopleTab() {
    const found = state.person || state.demo === "found";
    return `<div class="me-two"><div class="me-stack"><section class="me-panel"><div class="me-sec"><h2>Знайти людину</h2></div><form class="me-form" data-find>
      <label class="me-lab" for="find">Точне ім’я, код друга або id профілю</label><div class="me-join"><input id="find" required value="${esc(state.person || (found ? "Вечірній Дим" : ""))}" autocomplete="off"><button class="btn" type="submit">Шукати</button></div></form>
      ${note("eye", "Кожен пошук записується в журнал")}</section>
    ${found ? `<section class="me-panel"><div class="rt-head">${avatar2(state.person || "Вечірній Дим", "lg")}<div class="me-who"><h2>${esc(state.person || "Вечірній Дим")}</h2>
        <div class="me-meta"><span>${icon("calendar")}З нами з 4 жовтня 2026 р.</span></div></div><span class="tag bad">Заблоковано</span></div>
      <ul class="rows"><li><span class="r-ico">${icon("lock")}</span><div class="me-who"><b>Блокування до 31 грудня 2026 р.</b><p class="muted small">Погрози чи ненависть · Марта Гай, 24 грудня</p></div>
        <div class="me-acts"><button class="btn sm" type="button" data-say="Блокування знято">Зняти</button><button class="btn sm" type="button" data-say="Строк змінено">Змінити строк</button></div></li></ul></section>` : ""}</div>
    <section class="me-panel"><div class="me-sec"><h2>Чого тут немає</h2></div>${note("lock", "Пошти, способів входу, боїв, статистики, друзів і рівнів приватності не видно нікому з команди")}</section></div>`;
  }
  var logTab = () => {
    const rows = state.role === "admin" ? LOG : LOG.filter(([who]) => who === "Марта Гай");
    return only(`<div class="me-sec"><h2>${state.role === "admin" ? "Журнал" : "Ваші дії"}</h2></div><div class="me-table" tabindex="0" role="region" aria-label="Журнал дій"><table><thead><tr>${["Коли", "Хто", "Що зроблено", "Про кого", "Деталь"].map((t) => `<th scope="col">${t}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(([who, what, whom, detail, when], i) => `<tr style="--i:${i}"><td>${when}</td><td>${who}</td><td>${what}</td><td>${whom}</td><td>${detail}</td></tr>`).join("")}</tbody></table></div>
    ${note("lock", "Записи не можна змінити чи видалити на сайті. Зберігаються 2 роки")}`);
  };
  var teamTab = () => `<div class="me-two"><section class="me-panel"><div class="me-sec"><h2>Команда</h2><span class="count">2</span></div><ul class="rows">
    <li>${avatar2("Тарас Коваль")}<div class="me-who"><b>Тарас Коваль</b><p class="muted small">Призначено 18 грудня 2026 р.</p></div><span class="tag gold">Адміністратор</span></li>
    <li>${avatar2("Марта Гай")}<div class="me-who"><b>Марта Гай</b><p class="muted small">Призначено 20 грудня 2026 р. · 14 рішень</p></div><span class="tag">Модератор</span><div class="me-acts"><button class="btn sm danger-t" type="button" data-say="Роль знято, доступ закрито">Зняти роль</button></div></li></ul></section>
  <section class="me-panel"><div class="me-sec"><h2>Додати модератора</h2></div><form class="me-form" data-say="Модератора додано"><label class="me-lab" for="add">Код друга або id профілю</label>
    <div class="me-join"><input id="add" required autocomplete="off"><button class="btn gold" type="submit">Додати</button></div></form>
    ${note("shield", "Панель відкриє лише той Google, який зараз є в профілі модератора, доданий щонайменше 7 днів тому. Попросіть увімкнути в ньому підтвердження на телефоні: сайт цього не бачить. Адміністратора додає лише власник, не через сайт")}</section></div>`;
  var TAB = { cases: casesTab, appeals: appealsTab, people: peopleTab, log: logTab, team: teamTab };
  function moderation() {
    const [, , wanted = "cases", id] = parts();
    if (state.demo === "gate") return `<section class="me-stack me-touch" aria-label="Модерація">${gate()}</section>`;
    if (wanted === "case") return caseCard(CASES.find((c) => c.id === id) || CASES[0]);
    const on = tabsOf().some(([key]) => key === wanted) ? wanted : "cases";
    const numbers = { cases: queue().length, appeals: appeals().length };
    return `<section class="me-stack me-touch friends-panel notices-panel" aria-label="Модерація"><div class="me-panel"><div class="me-sec"><h2>Модерація</h2><span class="tag ${state.role === "admin" ? "gold" : ""}">${state.role === "admin" ? "Адміністратор" : "Модератор"}</span></div>
      <div class="me-seg me-tabs" role="tablist" aria-label="Розділи модерації">${tabsOf().map(([key, title]) => `<button id="mod-${key}" type="button" role="tab" aria-controls="mod-panel" data-tab="${key}" class="${key === on ? "on" : ""}" aria-selected="${key === on}" tabindex="${key === on ? 0 : -1}">${title}${count(numbers[key])}</button>`).join("")}</div></div>
    <div id="mod-panel" class="me-stack" role="tabpanel" aria-labelledby="mod-${on}">${TAB[on]()}</div>${FEEDBACK}</section>`;
  }
  function caseCard(c) {
    const admin = state.role === "admin";
    const main = c.reports[0].reason;
    const problem = { stale: "З’явилися нові скарги. Перечитайте справу й вирішіть ще раз", taken: "Справу щойно закрито іншою людиною: Марта Гай. Ваше рішення не застосовано" }[state.demo];
    return `<section class="me-stack me-touch friends-panel" aria-label="Справа ${c.id.slice(0, 4).toUpperCase()}">
    <div class="me-panel rt-card"><a class="link-b rt-back" href="#/me/moderation">${icon("back")}До скарг</a><div class="rt-head">${avatar2(c.name, "lg")}<div class="me-who"><h2>${esc(c.name)}</h2>
      <div class="me-meta"><span>${icon("flag")}Справа ${c.id.slice(0, 4).toUpperCase()}</span><span>${icon("users")}${people(c.reports.length)}</span><span>${icon("clock")}${c.age}</span></div></div></div></div>
    <div class="me-two"><div class="me-stack"><section class="me-panel"><div class="me-sec"><h2>Скарги</h2><span class="count">${c.reports.length}</span></div><ul class="rows">${c.reports.map((r, i) => `<li><span class="r-ico" aria-hidden="true">${icon("user")}</span>
        <div class="me-who"><b>${REASONS[r.reason]}</b><p class="muted small">Скаржник ${i + 1} · ${RELATION[r.relation]} · ${r.when}</p>${r.text ? `<blockquote class="md-quote">${esc(r.text)}</blockquote>` : ""}
        <p class="muted small">Минулі скарги: ${r.good + r.bad < 3 ? "замало" : r.good > r.bad ? "переважно підтверджені" : "переважно відхилені"}</p></div>
        <div class="me-acts"><button class="btn sm" type="button" data-false aria-pressed="false" aria-label="Неправдива скарга: Скаржник ${i + 1}">Неправда</button></div></li>`).join("")}</ul>
        ${note("info", "«Неправда» діє, коли справу відхиляють. Три позначки за рік вимикають людині скарги на 30 днів. Хто це, не видно нікому")}</section>
      <section class="me-panel"><div class="me-sec"><h2>Що бачив скаржник</h2></div><ul class="rows"><li><span class="r-ico" aria-hidden="true">${icon("user")}</span><div class="me-who"><b>Ім’я</b><p>${esc(c.name)}</p></div></li>
        <li><span class="r-ico" aria-hidden="true">${icon("list")}</span><div class="me-who"><b>Опис</b><p>${c.reports.some((r) => r.bio) ? esc(c.bio) : '<span class="muted">Скаржнику не показувався</span>'}</p></div>${c.changed && c.reports.some((r) => r.bio) ? '<span class="tag">Уже змінено</span>' : ""}</li></ul></section></div>
    <div class="me-stack"><form class="me-panel" data-decide><div class="me-sec"><h2>Рішення</h2></div>${note("info", ADVICE[main])}
        <label class="me-field">Причина<select name="ground">${options(GROUNDS, main)}</select></label>
        <div class="me-priv">${MEASURES.map(([key, title, hint, terms, more]) => `<div class="me-priv-row"><div><b>${title}</b><small>${hint}</small></div>${seg(key, title, [["", "Ні"], ...terms, ...admin ? more : []], "")}</div>`).join("")}</div>
        <div class="me-form"><label class="me-lab">Нотатка<span class="small">бачить лише команда, до 500 символів</span><textarea name="note" rows="2" maxlength="500"></textarea></label></div>
        ${problem ? failure(problem) : ""}<div class="me-acts" data-acts>${decideActs(admin)}</div></form>
      <section class="me-panel"><div class="me-sec"><h2>Минулі покарання</h2></div>${c.past.length ? `<ul class="rows">${c.past.map(([what, why, when]) => `<li><span class="r-ico" aria-hidden="true">${icon("clock")}</span><div class="me-who"><b>${what}</b><p class="muted small">${why} · ${when}</p></div></li>`).join("")}</ul>` : '<p class="muted small">За останні 12 місяців немає</p>'}</section></div></div>${FEEDBACK}</section>`;
  }
  var decideActs = (admin) => `<button class="btn gold" type="submit">Застосувати</button><button class="btn" type="button" data-dismiss>Відхилити скарги</button>${admin ? "" : '<button class="btn" type="button" data-pass>Передати адміністратору</button>'}`;
  function chosenText(form) {
    const chosen = MEASURES.flatMap(([key, title, , terms, more]) => {
      const value = form.querySelector(`input[name=${key}]:checked`).value;
      if (!value) return [];
      const term = [...terms, ...more].find(([v]) => String(v) === value);
      return [`${title.toLowerCase()}${["warning"].includes(key) || value === "0" ? "" : `: ${term[1].toLowerCase()}`}`];
    });
    return chosen.join(", ");
  }
  var SANCTION = {
    "": ["alert", "Попередження", "Набридає запитами", "Не надсилайте запити людям, які їх відхиляють. Вдруге запити буде обмежено", false],
    name: ["user", "Ім’я прибрано", "Образливе ім’я чи опис", "Нове ім’я можна задати з 24 січня 2027 р. До того не можна надсилати запити в друзі й бути в рейтингу всіх гравців", true],
    social: ["users", "Запити обмежено до 1 січня 2027 р.", "Набридає запитами", "Приймати запити, відхиляти й блокувати можна", true]
  };
  function notifications() {
    const s = SANCTION[state.demo] || SANCTION[""];
    const card = state.demo === "none" || state.seen ? "" : `<section class="me-panel" data-from-staff><div class="me-sec"><h2>Від модерації</h2><span class="tag gold">Нове</span></div>
      <ul class="rows"><li><span class="r-ico wg" aria-hidden="true">${icon(s[0])}</span><div class="me-who"><b>${s[1]}</b><p class="muted small">Причина: ${s[2]}</p><p class="small">${s[3]}</p></div></li></ul>
      ${state.appealing ? `<form class="me-form" data-appeal-form><label class="me-lab">Чому рішення помилкове<span class="small">до 1000 символів. Оскаржити можна один раз</span><textarea rows="3" maxlength="1000" required></textarea></label>
        <div class="me-form-foot"><button class="btn gold" type="submit">Надіслати</button><button class="btn" type="button" data-appeal-back>Назад</button></div></form>` : `<div class="me-acts"><button class="btn" type="button" data-understood>Зрозуміло</button><button class="btn" type="button" data-appeal-open>Оскаржити</button></div>`}</section>`;
    return `<section class="me-stack me-touch friends-panel notices-panel" aria-label="Сповіщення">${card}
    <div class="me-panel"><div class="me-sec"><h2>Сповіщення</h2><a class="btn">${icon("gear")}Налаштувати</a></div><ul class="rows"><li class="friends-person">${avatar2("Софія Варта")}<a class="me-who"><b>Софія Варта</b><p class="muted small">Ваш запит у друзі прийнято · 23 грудня 2026 р.</p></a></li></ul></div>${FEEDBACK}</section>`;
  }
  function suspended() {
    const forever = state.demo === "forever";
    const answer = {
      sent: '<p class="note" role="status"><span>Оскарження надіслано. Відповідь буде на цій сторінці після входу.</span></p>',
      kept: '<p class="note"><span>Ваше оскарження розглянули. Рішення лишається.</span></p>'
    }[state.demo];
    return authPage("Профіль заблоковано", `<section class="auth-touch"><h2>${forever ? "Без строку" : "До 31 грудня 2026 р., 19:15"}</h2><p>Причина: ${forever ? "Розсилка чи фальшиві профілі" : "Погрози чи ненависть"}.</p>
      <p class="muted">${forever ? "Увійти не можна." : "Після цього вхід відкриється сам."} Ваші друзі, налаштування та історія боїв ${forever ? "не видалені" : "на місці"}. Статистика з Wargaming записується й далі, бої від мода — ні.</p></section>
    ${answer || `<form class="auth-touch" data-suspended><h2>Оскаржити</h2><label>Чому рішення помилкове<textarea name="text" rows="4" maxlength="1000" required></textarea></label>
      <p class="muted">До 1000 символів, один раз. Відповідає адміністратор.</p><button type="submit">Надіслати</button></form>`}`);
  }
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
  var SENDING = [["", "Можна скаржитись"], ["limit", "Ліміт на добу"], ["site", "Ліміт сайту"], ["banned", "Скарги вимкнено"], ["failed", "Відповідь загубилась"]];
  var DEMOS = {
    friends: SENDING,
    friend: SENDING,
    ratings: SENDING,
    moderation: [["", "Дані"], ["empty", "Порожньо"], ["loading", "Завантаження"], ["error", "Помилка"], ["gate", "Потрібен Google"], ["found", "Людину знайдено"]],
    case: [["", "Дані"], ["stale", "Нові скарги, 409"], ["taken", "Вирішив інший, 409"]],
    notifications: [["", "Попередження"], ["name", "Ім’я прибрано"], ["social", "Запити обмежено"], ["none", "Нічого"]],
    suspended: [["", "На 7 днів"], ["forever", "Без строку"], ["sent", "Оскарження надіслано"], ["kept", "Відмовлено"]]
  };
  var CONTENT = { friends, friend, ratings, moderation, notifications };
  var LINKS = [["#/me/friends", "Друзі"], ["#/me/friends/anna", "Сторінка друга"], ["#/me/ratings/all", "Рейтинг"], ["#/me/moderation", "Модерація"], ["#/me/moderation/case/7c1e90b2", "Справа"], ["#/me/notifications", "Людина з покаранням"], ["#/suspended", "Заблокована людина"]];
  var screen = () => {
    const [root, section = "moderation", id] = parts();
    if (root === "suspended") return "suspended";
    if (section === "friends" && id) return "friend";
    return section === "moderation" && id === "case" ? "case" : section;
  };
  function reveal(container) {
    container.querySelectorAll(":scope > .me-panel, :scope > form, .me-grid > *, .me-two > .me-panel, .me-two > form, .me-stack > .me-panel").forEach((el, i) => {
      el.classList.add("rise");
      el.style.setProperty("--i", Math.min(i, 8));
    });
  }
  function drawTop(at) {
    const waiting = queue().length + (state.role === "admin" ? appeals().length : 0);
    document.querySelector(".top-me").innerHTML = at === "suspended" ? '<a class="auth-link" href="#/suspended">Увійти</a>' : `${state.role === "user" ? "" : `<a class="auth-link top-bell" href="#/me/moderation" aria-label="Модерація${waiting ? `, чекають: ${waiting}` : ""}"${["moderation", "case"].includes(at) ? ' aria-current="page"' : ""}>${icon("shield")}<b${waiting ? "" : " hidden"}>${waiting}</b></a> `}
    <a class="auth-link top-bell" href="#/me/notifications" aria-label="Сповіщення"${at === "notifications" ? ' aria-current="page"' : ""}>${icon("bell")}</a> <a class="auth-link" href="#/me/overview">Акаунт</a>`;
  }
  var demoRow = (at) => `<details class="rt-demo" open><summary>Прототип · стан екрана</summary><div>${(DEMOS[at] || []).map(([key, text]) => `<button class="btn" type="button" data-demo="${key}" aria-pressed="${state.demo === key}">${text}</button>`).join("")}</div>
  <div>${LINKS.map(([href, text]) => `<a class="btn" href="${href}">${text}</a>`).join("")}</div>
  <div>${[["admin", "Я адміністратор"], ["moderator", "Я модератор"], ["user", "Я звичайна людина"]].map(([key, text]) => `<button class="btn" type="button" data-role="${key}" aria-pressed="${state.role === key}">${text}</button>`).join("")}</div></details>`;
  function draw(entrance) {
    const at = screen();
    drawTop(at);
    if (at === "suspended") {
      app.innerHTML = suspended() + demoRow(at);
      return;
    }
    const section = { friend: "friends", case: "moderation" }[at] || at;
    const staffOnly = section === "moderation" && state.role === "user";
    const content = staffOnly ? only(emptyHtml("info", "Такої сторінки немає", "Людина без ролі бачить те саме, що й за будь-якою неправильною адресою")) : CONTENT[section] ? (CONTENT[at] || CONTENT[section])() : only(emptyHtml("info", "Цієї вкладки в прототипі немає", "Вона лишається такою, як на сайті"));
    const rise = entrance ? " rise" : "";
    app.innerHTML = `<div class="me-view" data-section="${section}">
    <header class="me-strip me-identity${rise}">${avatar2("Тарас Коваль")}<div class="me-id"><h1>Тарас Коваль</h1><p>Граю вечорами на середніх танках</p>
      <div class="me-meta"><span>${icon("calendar")}З нами з 20 вересня 2026 р.</span><span>${icon("tank")}TarasTank · EU</span></div></div><div class="me-side"><div class="me-tags"><span class="tag good"><i class="dot-s"></i>Збір увімкнено</span></div></div></header>
    <div class="me-navigation${rise}" style="--i:1"><nav aria-label="Розділи профілю">${SECTIONS.map(([key, title, glyph]) => `<a href="#/me/${key}"${key === section ? ' aria-current="page"' : ""}>${icon(glyph)}<span>${title}</span></a>`).join("")}</nav></div>
    <div class="me-content">${content}</div></div>${demoRow(at)}`;
    if (entrance) reveal(app.querySelector(".me-content"));
  }
  var say = (text) => {
    const box = app.querySelector(".me-feedback");
    if (box) announce(box, text);
  };
  var redraw = () => {
    draw(false);
    app.querySelectorAll(".me-content .me-panel").forEach((el, i) => play(el, appear, 280, Math.min(i, 8) * 55));
  };
  function backToQueue(id, text) {
    const before = queue().map((c) => c.id);
    history.replaceState(null, "", "#/me/moderation");
    state.demo = "";
    draw(false);
    state.closed.add(id);
    const target = app.querySelector("[data-queue]");
    moveRows(target.closest(".notices-panel"), target, before, queue().map((c) => c.id), () => {
      target.innerHTML = queueHtml(queue());
    });
    const number = app.querySelector("#mod-cases .count");
    if (number) number.textContent = queue().length || "";
    if (number && !queue().length) number.remove();
    drawTop("moderation");
    say(text);
    app.querySelector("#mod-cases").focus({ preventScroll: true });
  }
  function ask(form, question, done) {
    const acts = form.querySelector("[data-acts]");
    acts.setAttribute("role", "group");
    acts.innerHTML = `<p>${question}</p><button class="btn danger" type="button" data-yes>Підтвердити</button><button class="btn" type="button" data-no>Назад</button>`;
    play(acts, appear, 200);
    acts.querySelector("[data-yes]").focus();
    acts.querySelector("[data-yes]").onclick = done;
    acts.querySelector("[data-no]").onclick = () => {
      acts.innerHTML = decideActs(state.role === "admin");
      play(acts, appear, 200);
      acts.querySelector("button").focus();
    };
  }
  app.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const data = button.dataset;
    const form = button.closest("[data-decide]");
    const id = parts()[3] || CASES[0].id;
    if (data.demo !== void 0 || data.friendsRetry) {
      state.demo = data.demo ?? "";
      state.seen = false;
      state.person = "";
      redraw();
    } else if (data.role) {
      state.role = data.role;
      redraw();
    } else if (data.report !== void 0) {
      button.closest(".me-menu").open = false;
      button.closest(".me-menu").querySelector("summary").focus();
      reportDialog(data.report);
    } else if ("reportBoard" in data) reportDialog(null, true);
    else if (data.tab) {
      history.replaceState(null, "", "#/me/moderation/" + data.tab);
      draw(false);
      app.querySelectorAll("#mod-panel .me-panel").forEach((el, i) => play(el, appear, 280, i * 55));
      app.querySelector("#mod-" + data.tab).focus({ preventScroll: true });
    } else if ("false" in data) button.setAttribute("aria-pressed", button.getAttribute("aria-pressed") !== "true");
    else if ("dismiss" in data) ask(form, app.querySelector("[data-false][aria-pressed=true]") ? "Відхилити й позначити неправдиві скарги?" : "Порушення немає? Людина нічого не дізнається.", () => backToQueue(id, "Скарги відхилено"));
    else if ("pass" in data) {
      const days = form.querySelector("input[name=suspension]:checked").value;
      ask(form, days ? "Передати адміністратору й заблокувати, доки він вирішить?" : "Передати справу адміністратору?", () => backToQueue(id, "Справу передано адміністратору"));
    } else if (data.appeal) {
      state.answered.add(Number(data.appeal));
      redraw();
      say(button.classList.contains("gold") ? "Покарання скасовано" : "Рішення лишається");
      app.querySelector("#mod-appeals")?.focus({ preventScroll: true });
    } else if (data.say) say(data.say);
    else if ("understood" in data) {
      state.seen = true;
      redraw();
      say("Позначено як прочитане");
    } else if ("appealOpen" in data || "appealBack" in data) {
      state.appealing = "appealOpen" in data;
      draw(false);
      const box = app.querySelector("[data-from-staff]");
      play(box.lastElementChild, appear, 200);
      box.querySelector(state.appealing ? "textarea" : "[data-appeal-open]").focus();
    }
  });
  app.addEventListener("keydown", (event) => {
    sectionKeys(event);
    const tab = event.target.dataset?.tab;
    const list = tabsOf().map(([key]) => key);
    const next = tab && nextTab(event.key, list.indexOf(tab), list.length);
    if (next == null || !tab) return;
    event.preventDefault();
    app.querySelector("#mod-" + list[next]).click();
  });
  app.addEventListener("submit", (event) => {
    const form = event.target;
    if (form.method === "dialog" || form.matches("[data-send]")) return;
    event.preventDefault();
    if (form.matches("[data-decide]")) {
      const text = chosenText(form);
      const box = app.querySelector(".me-feedback");
      if (!text) return announce(box, "Виберіть покарання або відхиліть скарги");
      announce(box);
      ask(form, `Застосувати: ${text}?`, () => backToQueue(parts()[3] || CASES[0].id, "Рішення застосовано"));
    } else if (form.matches("[data-find]")) {
      state.person = form.querySelector("input").value;
      redraw();
    } else if (form.matches("[data-appeal-form]")) {
      state.seen = true;
      redraw();
      say("Оскарження надіслано");
    } else if (form.matches("[data-suspended]")) {
      state.demo = "sent";
      draw(false);
    } else if (form.dataset.say) say(form.dataset.say);
  });
  addEventListener("hashchange", () => {
    Object.assign(state, { demo: "", person: "", seen: false, appealing: false });
    draw(true);
    scrollTo(0, 0);
  });
  draw(true);
})();
