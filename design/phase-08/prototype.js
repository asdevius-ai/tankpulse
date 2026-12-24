(() => {
  // docs/js/ui.js
  var esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  var nf0 = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 });
  var nf1 = new Intl.NumberFormat("uk-UA", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var nf2 = new Intl.NumberFormat("uk-UA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
    monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
    dots: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>',
    puzzle: '<path d="M10 3h4v2.5a1.5 1.5 0 0 0 3 0V3h4v7h-2.5a1.5 1.5 0 0 0 0 3H21v8h-7v-2.5a1.5 1.5 0 0 0-3 0V21H3v-8h2.5a1.5 1.5 0 0 0 0-3H3V3h7z"/>'
  };
  var icon = (name, cls = "") => `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ""}</svg>`;
  var reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var ease = "cubic-bezier(.22, 1, .36, 1)";
  var appear = [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }];
  var pop = [{ transform: "scale(.4)" }, { transform: "none" }];
  function play(element, frames, duration = 280, delay = 0) {
    if (element && !reduced()) element.animate(frames, { duration, delay, easing: ease, fill: "backwards" });
  }
  var emptyHtml = (name, title, text, action = "") => `<div class="me-empty">${icon(name)}<b>${esc(title)}</b><p>${esc(text)}</p>${action}</div>`;
  var changes = [nf0, new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 1 }), new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 2 })];

  // docs/js/config.js?v=my13ofxg
  var CONFIG = {
    // Cloudflare Worker URL (no trailing slash).
    // For local testing: localStorage.setItem('api_base', 'http://127.0.0.1:8787')
    API_BASE: localStorage.getItem("api_base") || "https://wn8-tracker.koshyk-connector.workers.dev",
    // Wargaming application_id for browser requests (separate from the backend one).
    WG_APP_ID: "6ade12a6f50d9884af317a0ec3379806",
    WG_API: "https://api.worldoftanks.eu/wot",
    REPO_URL: "https://github.com/asdevius-ai/tankpulse"
  };

  // docs/js/ui.js?v=my13ofxg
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
  var fmtDate = (ts) => ts ? dfDate2.format(new Date(ts * 1e3)) : "—";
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

  // docs/js/auth.js?v=my13ofxg
  var accountChanges = new BroadcastChannel("tankpulse-account-change");
  var lastRefresh = Date.now();

  // docs/js/friends.js
  var labels = {
    accept: "Прийняти",
    decline: "Відхилити",
    cancel: "Скасувати",
    remove: "Видалити",
    block: "Заблокувати",
    unblock: "Розблокувати",
    send: "Надіслати запит"
  };
  var errors = {
    login_required: "Увійдіть знову, щоб продовжити",
    rate_limited: "Забагато спроб. Спробуйте пізніше",
    profile_name_required: "Задайте ім’я профілю в налаштуваннях",
    friend_limit: "Ви досягли ліміту друзів",
    outgoing_limit: "Ви досягли ліміту вихідних запитів",
    block_limit: "Ви досягли ліміту заблокованих профілів"
  };
  var statuses = {
    accept: "Додано в друзі",
    decline: "Запит прибрано",
    cancel: "Запит скасовано",
    remove: "Видалено з друзів",
    block: "Профіль заблоковано",
    unblock: "Профіль розблоковано"
  };
  function loading(text) {
    return `<div class="me-loading" role="status"><span class="sr-only">${text}</span>${'<div class="sk" aria-hidden="true"></div>'.repeat(3)}</div>`;
  }
  function failure(title, retry = "") {
    return `<div class="me-error">${icon2("alert")}<div><p role="alert">${title}</p>${retry ? `<button class="btn sm" type="button" data-friends-retry="${retry}">${icon2("refresh")}Спробувати ще раз</button>` : ""}</div></div>`;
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
  var buttonTone = { accept: " gold", send: " gold", remove: " danger-t", block: " danger-t" };
  var destructive = { remove: "Видалити з друзів?", block: "Заблокувати профіль?" };
  var actionButton = (action, name) => `<button class="btn sm${buttonTone[action] || ""}" type="button" data-friends-action="${action}" aria-label="${labels[action]} — ${esc2(name)}">${labels[action]}</button>`;
  var menuHtml = (list, name) => `<details class="me-menu" name="friends-more"><summary class="btn sm" aria-label="Інші дії — ${esc2(name)}">${icon2("dots")}</summary><div>${list.map((action) => actionButton(action, name)).join("")}</div></details>`;
  function askInPlace(group, action, name) {
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", `${destructive[action]} ${name}`);
    group.innerHTML = `<p>${destructive[action]}</p><button class="btn sm danger" data-friends-confirm="${action}">Підтвердити</button><button class="btn sm" data-friends-back>Назад</button>`;
    play2(group, appear2, 200);
    group.querySelector("[data-friends-confirm]").focus();
  }
  function closeMenu(event) {
    const menu = event.key === "Escape" && event.target.closest(".me-menu[open]");
    if (!menu) return;
    menu.open = false;
    menu.querySelector("summary").focus();
  }
  function cardName(person2, blockedList) {
    return blockedList ? "Заблокований профіль" : person2.name || "Профіль без імені";
  }
  function renderRows(rows, view, profile, renderAvatar) {
    return `<ul class="rows">${rows.map(({ person: person2, since, requested_at }, index) => {
      const blockedList = view === "blocks";
      const name = cardName(person2, blockedList);
      const button = (action) => actionButton(action, name);
      const [main, secondary, menu] = actions[person2.relation] || actions.self;
      const hint = main === "send" && !profile.display_name ? `<a href="#/me/settings">${errors.profile_name_required}</a>` : "";
      const when = since ? fmtDate(since) : requested_at ? fmtDate(requested_at) : "";
      const note2 = view === "friends" && when ? `Друзі з ${when}` : view === "outgoing" ? "Очікує відповіді" : view === "incoming" && when ? `Запит від ${when}` : blockedList && when ? `Заблоковано ${when}` : when || relationText[person2.relation] || "";
      const avatar3 = blockedList ? `<span class="r-ico" aria-hidden="true">${icon2("user")}</span>` : renderAvatar(person2);
      const more = menu.length && view !== "listed" ? menuHtml(menu, name) : "";
      const text = `<b>${esc2(name)}</b>${note2 ? `<p class="muted small">${esc2(note2)}</p>` : ""}`;
      const who = person2.relation === "friend" ? `<a class="me-who" href="${friendHref(person2)}">${text}</a>` : `<div class="me-who">${text}</div>`;
      const acts = `${hint || (main ? button(main) : "")}${secondary.map(button).join("")}${more}`;
      return `<li class="friends-person" data-friends-row="${index}" tabindex="-1">${avatar3}${who}${acts || view !== "listed" ? `<div class="me-acts">${acts}</div>` : ""}</li>`;
    }).join("")}</ul>`;
  }
  var friendHref = (person2) => `#/me/friends/${encodeURIComponent(person2.public_id)}`;

  // design/phase-08/src.js
  var BELL = '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>';
  var icon3 = (name) => name === "bell" ? icon("info").replace(/>.*<\/svg>/, `>${BELL}</svg>`) : icon(name);
  var empty = (name, ...rest) => emptyHtml(name === "bell" ? "info" : name, ...rest).replace(icon("info"), icon3(name));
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
  var LINK = "https://play.example.com/#/invite/Zx4mP0aQ7sLr2VbN8cTdYw";
  var person = (id, name, relation) => ({ public_id: id, name, relation });
  var news = () => [
    { kind: "invite_joined", person: person("1", "Марта Гай", "incoming"), at: "24 грудня 2026 р.", fresh: true },
    { kind: "friend_accepted", person: person("2", "Північний Вітер", "friend"), at: "23 грудня 2026 р.", fresh: true },
    { kind: "friend_request", person: person("3", "Олександра-Вікторія Старокостян", "incoming"), at: "22 грудня 2026 р.", fresh: true },
    { kind: "friend_request", person: person("4", "Остап Криця", "incoming"), at: "20 грудня 2026 р." },
    { kind: "friend_accepted", person: person("5", "Софія Варта", "friend"), at: "14 листопада 2026 р." }
  ];
  var TEXT = {
    invite_joined: "Тут за вашим запрошенням, хоче додати вас у друзі",
    friend_request: "Хоче додати вас у друзі",
    friend_accepted: "Ваш запит у друзі прийнято"
  };
  var KINDS = [
    ["requests", "Запити в друзі", "Хтось хоче додати вас у друзі"],
    ["accepted", "Прийняті запити", "Ваш запит у друзі прийнято"],
    ["joined", "Запрошені гравці", "Хтось прийшов за вашим запрошенням і надіслав запит"]
  ];
  var state = { demo: "", list: news(), levels: { requests: "site", accepted: "site", joined: "site" }, link: true, note: "" };
  var app = document.getElementById("app");
  var parts = () => location.hash.replace(/^#\/?/, "").split("/");
  var unread = () => state.list.filter((n) => n.fresh);
  var waiting = () => state.list.filter((n) => n.person.relation === "incoming" && !n.fresh).length;
  function avatar2({ name }, size = "") {
    let hue = 0;
    for (const ch of name || "?") hue = (hue * 31 + ch.codePointAt(0)) % 360;
    const words = (name || "?").split(/[\s_.-]+/u).filter(Boolean);
    const initials = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2);
    return `<span class="ava ${size}" style="--h:${hue}" aria-hidden="true">${esc(initials.toUpperCase())}</span>`;
  }
  var note = (name, html) => `<p class="me-note">${icon3(name)}<span>${html}</span></p>`;
  var page = (title, inner) => `<div class="page-head rise"><div><h1>${esc(title)}</h1></div></div><div class="auth rise">${inner}</div>`;
  var options = (values, selected) => values.map(([value, label]) => `<option value="${value}"${value === selected ? " selected" : ""}>${label}</option>`).join("");
  function row({ kind, person: who, at, fresh }, index) {
    const name = who.name || "Профіль без імені";
    const text = `<b>${esc(name)}</b><p class="muted small">${TEXT[kind]} · ${at.replaceAll(" ", " ")}</p>`;
    const body = who.relation === "friend" ? `<a class="me-who" href="#/me/friends/${who.public_id}">${text}</a>` : `<div class="me-who">${text}</div>`;
    const acts = who.relation === "incoming" ? `${actionButton("accept", name)}${actionButton("decline", name)}${menuHtml(["block"], name)}` : "";
    return `<li data-row="${index}" tabindex="-1">${avatar2(who)}${body}${fresh ? '<span class="tag gold">Нове</span>' : ""}${acts ? `<div class="me-acts">${acts}</div>` : ""}</li>`;
  }
  function notifications() {
    const body = {
      loading: () => loading("Завантажуємо сповіщення…"),
      error: () => failure("Не вдалося завантажити сповіщення", "list")
    }[state.demo]?.() ?? (state.list.length ? `<ul class="rows">${state.list.map(row).join("")}</ul>` : empty("bell", "Сповіщень немає", "Тут з’являються запити в друзі, відповіді на ваші запити й гравці, які прийшли за вашим запрошенням"));
    return `<div class="me-panel"><div class="me-sec"><h2 tabindex="-1">Сповіщення</h2><a class="btn" href="#/me/settings">${icon3("gear")}Налаштувати</a></div>${body}
    ${note("clock", "Сповіщення зберігаються 90 днів. Неактуальні зникають самі")}</div>`;
  }
  function noticeSettings() {
    const mail = state.demo === "mail";
    const levels = [["off", "Ні"], ["site", "На сайті"], ...mail ? [["mail", "І листом"]] : []];
    const hint = mail ? "Лист приходить на пошту, якою ви входите. У ньому лише посилання на сайт, без імен. Відписатися можна з самого листа." : state.demo === "nomail" ? 'Для листів потрібна пошта в профілі. Її додають у розділі <a href="#/me/security">«Безпека»</a>. Сповіщення на сайті працюють і без неї.' : "Листів поки не надсилаємо. Сповіщення є лише на сайті.";
    return `<form class="me-panel" data-notices><div class="me-sec"><h2>Сповіщення</h2></div>
    <div class="me-priv">${KINDS.map(([key, title, small]) => `<div class="me-priv-row"><div><b>${title}</b><small>${small}</small></div>
      <div class="me-seg" role="radiogroup" aria-label="${title}">${levels.map(([value, label]) => `<label><input type="radio" name="${key}" value="${value}"${value === state.levels[key] ? " checked" : ""}>${label}</label>`).join("")}</div></div>`).join("")}</div>
    ${note("mail", hint)}
    <div class="me-form-foot"><button class="btn gold" type="submit">Зберегти сповіщення</button><span class="me-status-line" role="status"></span></div></form>`;
  }
  var PRIVACY = [
    ["Профіль", "Опис. Ім’я й аватар друзі бачать завжди"],
    ["Ігрові акаунти", "Ніки й регіони"],
    ["Статистика", "Рейтинг друзів, показники, порівняння"],
    ["Історія боїв", "Кожен бій: точний час, танк, результат і всі показники"],
    ["Друзі", "Список друзів і ваше місце в списках друзів"]
  ];
  var settings = () => `<div class="me-two">
  <div class="me-stack"><form class="me-panel" data-still><div class="me-sec"><h2>Профіль</h2></div><div class="me-form">
    <label class="me-lab">Ім’я в профілі<span class="small">до 32 символів, без &lt; &gt;</span><input value="Тарас Коваль" autocomplete="off"><em class="me-count">12/32</em></label>
    <label class="me-lab">Короткий опис<span class="small">до 280 символів, переноси дозволені, без &lt; &gt;</span><textarea rows="3">Граю вечорами на середніх танках</textarea><em class="me-count">32/280</em></label>
    <div class="me-form-foot"><button class="btn gold" type="submit">Зберегти профіль</button></div></div></form>${noticeSettings()}</div>
  <form class="me-panel" data-still><div class="me-sec"><h2>Приватність</h2></div><div class="me-priv">${PRIVACY.map(([title, small], i) => `<div class="me-priv-row"><div><b>${title}</b><small>${small}</small></div>
    <div class="me-seg" role="radiogroup" aria-label="${title}"><label><input type="radio" name="p${i}"${i === 2 ? "" : " checked"}>Лише я</label><label><input type="radio" name="p${i}"${i === 2 ? " checked" : ""}>Друзі</label></div></div>`).join("")}</div>
    <div class="me-form-foot"><button class="btn gold" type="submit">Зберегти приватність</button></div></form></div>`;
  var linkActs = (ask = "") => ask ? `<p>${ask === "off" ? "Старе посилання перестане діяти назавжди." : "Старе посилання одразу перестане діяти."}</p>
    <button class="btn danger" type="button" data-link="${ask}">Підтвердити</button><button class="btn" type="button" data-link="back">Назад</button>` : `<button class="btn" type="button" data-link="ask-new">${icon3("refresh")}Нове посилання</button><button class="btn danger-t" type="button" data-link="ask-off">Вимкнути</button>`;
  function inviteBlock() {
    const mail = state.demo === "mail";
    const intro = '<p class="muted small">Хто відкриє посилання й увійде, побачить ваше ім’я й аватар і зможе надіслати вам запит у друзі. До входу видно лише, що запрошує гравець TankPulse</p>';
    if (!state.link) {
      return `<section class="me-panel" data-invite aria-labelledby="invite-title"><div class="me-sec"><h2 id="invite-title">Запросити в TankPulse</h2></div>${intro}
      <div class="me-acts"><button class="btn gold" type="button" data-link="on">${icon3("link")}Створити посилання</button></div></section>`;
    }
    return `<section class="me-panel" data-invite aria-labelledby="invite-title"><div class="me-sec"><h2 id="invite-title">Запросити в TankPulse</h2><span class="tag">Прийшли за запрошенням: 3</span></div>
    ${state.demo === "hidden" ? note("alert", "Посилання зараз не діє: у «Соціальній приватності» вибрано «Ніхто»") : ""}
    <div class="me-form"><label class="me-lab" for="invite-link">Ваше посилання</label>
      <div class="me-join"><input id="invite-link" type="text" readonly value="${LINK}"><button class="btn" type="button" data-copy>${icon3("copy")}Копіювати</button></div></div>
    ${intro}<div class="me-acts" data-link-acts>${linkActs()}</div>
    ${mail ? `<form class="me-form" data-invite-mail><label class="me-lab" for="invite-mail">Запросити листом</label>
      <div class="me-join"><input id="invite-mail" type="text" inputmode="email" placeholder="name@example.com" autocomplete="off" required><button class="btn">Надіслати</button></div>
      <p class="muted small">У листі буде ваше посилання, без вашого імені. До 5 листів на добу. Адресу не зберігаємо</p></form>` : '<p class="muted small">Листів-запрошень поки не надсилаємо. Передайте посилання самі</p>'}</section>`;
  }
  var friends = () => `<div class="me-panel"><div class="me-sec"><h2 tabindex="-1">Друзі</h2></div>
    <div class="me-seg me-tabs" role="tablist" aria-label="Розділи друзів">${[["Друзі", 12], ["Запити", 3], ["Знайти"], ["Заблоковані"]].map(([title, count]) => `<button type="button" role="tab"${title === "Запити" ? ' id="friends-tab-requests"' : ""} data-still class="${title === "Знайти" ? "on" : ""}" aria-selected="${title === "Знайти"}">${title}${count ? ` <span class="count">${count}</span>` : ""}</button>`).join("")}</div></div>
  <div class="me-two friends-find"><div class="me-stack"><section class="me-panel"><div class="me-sec"><h2>Знайти профіль</h2></div>
      <form class="me-form" data-still><label class="me-lab" for="n">Повне ім’я профілю</label><div class="me-join"><input id="n" type="text"><button class="btn">Шукати за іменем</button></div><p class="muted small">Пошук за точним іменем серед тих, хто його увімкнув</p></form>
      <form class="me-form" data-still><label class="me-lab" for="c">Код друга</label><div class="me-join"><input id="c" type="text" placeholder="XXXX-XXXX-XXXX"><button class="btn">Шукати за кодом</button></div></form></section>${inviteBlock()}</div>
    <section class="me-stack"><div class="me-panel"><div class="me-sec"><h2>Ваш код друга</h2></div><code data-friends-own-code>A1B2-C3D4-E5F6</code>
        <div class="me-acts"><button class="btn" type="button">${icon3("copy")}Копіювати</button><button class="btn" type="button">${icon3("refresh")}Новий код</button></div>
        ${note("eye", "Коли вас можна знайти, інші бачать ваше ім’я й аватар навіть у приватному профілі")}</div>
      <form class="me-panel" data-still><div class="me-sec"><h2>Соціальна приватність</h2></div><div class="me-form"><label class="me-lab" for="d">Хто може знайти мене</label><select id="d">${options([["hidden", "Ніхто"], ["code", "Лише за кодом"], ["search", "За кодом та іменем"]], state.demo === "hidden" ? "hidden" : "code")}</select></div>
        <div class="me-form"><label class="me-lab" for="r">Хто може надсилати запити</label><select id="r"><option>Усі</option></select></div><div class="me-form-foot"><button class="btn gold">Зберегти</button></div></form></section></div>`;
  var providers = '<div class="auth-providers"><button type="button" class="btn" data-demo="new">Google</button><button type="button" class="btn" data-demo="new">Wargaming (EU)</button></div>';
  var guest = () => page("Запрошення до TankPulse", `<section><p>Гравець TankPulse запрошує вас.</p>
    <p class="muted">TankPulse записує бої World of Tanks (EU), рахує WN8 і показує рейтинг друзів. Хто запрошує, побачите після входу.</p>
    ${providers}<p class="muted">Уже маєте профіль? Увійдіть так само, як завжди. Запрошення відкриється після входу.</p></section>`);
  var STEPS = `<section class="me-panel"><div class="me-sec"><h2>Що буде далі</h2></div>
  <p class="muted small">Запит у друзі ще мають прийняти. До того ви не бачите статистики одне одного.</p>
  <p class="muted small">«Запит за запрошенням» додатково повідомить, що ви тут за цим запрошенням. Це можна зробити один раз.</p>
  ${note("lock", "Без вашого натискання людина не дізнається, що ви відкривали посилання")}</section>`;
  function invite() {
    if (state.demo === "dead") return `<section class="me-panel">${empty("link", "Запрошення не діє", "Можливо, посилання замінили або вимкнули. Попросіть нове", '<a class="btn" href="#/me/friends">До друзів</a>')}</section>`;
    const relation = { sent: "outgoing", friend: "friend", self: "self" }[state.demo] ?? "none";
    const who = person("7", "Лев Броня", relation);
    const acts = {
      new: `<button class="btn gold" type="button" data-send="joined">Запит за запрошенням</button><button class="btn" type="button" data-send="plain">Лише запит у друзі</button>`,
      game: '<button class="btn gold" type="button" data-send="plain">Надіслати запит у друзі</button>',
      old: '<button class="btn gold" type="button" data-send="plain">Надіслати запит у друзі</button>',
      noname: '<a class="btn gold" href="#/me/settings">Задати ім’я профілю</a>'
    }[state.demo] ?? "";
    const more = {
      game: note("tank", 'Щоб повідомити, що ви тут за запрошенням, спершу <a href="#/me/games">прив’яжіть WG-акаунт</a>. Це можна зробити протягом 14 днів після реєстрації'),
      noname: note("user", "Без імені запит надіслати не можна. Запрошення зачекає в цій вкладці"),
      self: note("link", "Це ваше посилання. Так його бачать інші після входу")
    }[state.demo] ?? "";
    return `<div class="me-two"><section class="me-panel"><div class="me-sec"><h2 tabindex="-1">Вас запрошує</h2></div>
    ${renderRows([{ person: { ...who, relation: relation === "none" ? "self" : relation } }], "search", { display_name: "Тарас" }, avatar2).replace(relation === "none" ? '<p class="muted small">Ваш профіль</p>' : "\0", relation === "none" ? '<p class="muted small">Гравець TankPulse</p>' : "")}
    ${acts ? `<div class="me-acts">${acts}</div>` : ""}${more}</section>${STEPS}</div>`;
  }
  function unsubscribe(kind) {
    const invites = kind === "invite";
    if (state.demo === "bad") return page("Листи TankPulse", '<p class="note">Посилання недійсне або скопійоване не повністю. Відкрийте його з листа ще раз або вимкніть листи в <a href="#/me/settings">налаштуваннях</a>.</p>');
    if (state.demo === "done") return page("Листи TankPulse", `<p class="note" role="status">${invites ? "Готово. Запрошень на цю адресу більше не буде." : "Готово. Листів зі сповіщеннями більше не буде. Сповіщення на сайті лишилися."}</p>`);
    return page("Листи TankPulse", `<form data-off><p>${invites ? "Більше не надсилати запрошень на цю адресу?" : "Вимкнути листи зі сповіщеннями?"}</p>
    <button type="submit">${invites ? "Не надсилати" : "Вимкнути листи"}</button><p class="muted">Входити не потрібно.</p></form>`);
  }
  var DEMOS = {
    notifications: [["", "Є нові"], ["seen", "Усе переглянуто"], ["empty", "Порожньо"], ["loading", "Завантаження"], ["error", "Помилка"]],
    settings: [["", "Листи вимкнено"], ["mail", "Листи працюють"], ["nomail", "Профіль без пошти"]],
    friends: [["", "Листи вимкнено"], ["mail", "Листи працюють"], ["off", "Посилання вимкнено"], ["hidden", "Профіль прихований"]],
    invite: [["", "До входу"], ["new", "Новий гравець"], ["game", "Новий без WG"], ["noname", "Без імені"], ["old", "Давній профіль"], ["sent", "Запит надіслано"], ["friend", "Уже друзі"], ["self", "Власне посилання"], ["dead", "Не діє"]],
    unsubscribe: [["", "Питання"], ["done", "Вимкнено"], ["bad", "Недійсне"]]
  };
  var where = () => {
    const [a, b] = parts();
    return a === "me" ? b : a || "notifications";
  };
  function header(signedIn) {
    document.querySelector(".top-me")?.remove();
    const count = unread().length;
    const wait = waiting();
    document.querySelector(".top-in").insertAdjacentHTML("beforeend", `<span class="top-me">${signedIn ? `<a class="auth-link top-bell" href="#/me/notifications" aria-label="Сповіщення${count ? `, нових: ${count}` : ""}"${where() === "notifications" ? ' aria-current="page"' : ""}>${icon3("bell")}${count ? `<b>${count}</b>` : ""}</a>` : ""}
    <a class="auth-link" href="${signedIn ? "#/me/friends" : "#/invite/demo"}">${signedIn ? `Акаунт${wait ? '<span class="auth-incoming-dot" role="img" aria-label="Є запити, що чекають відповіді"></span>' : ""}` : "Увійти"}</a></span>`);
  }
  function draw(entrance) {
    const section = where();
    const signedIn = section === "unsubscribe" ? false : section !== "invite" || state.demo !== "";
    header(signedIn);
    const wait = waiting();
    const demo = `<details class="rt-demo" open><summary>Прототип · стан екрана</summary><div>${(DEMOS[section] || []).map(([key, text]) => `<button class="btn" type="button" data-demo="${key}" aria-pressed="${state.demo === key}">${text}</button>`).join("")}</div>
    <div>${[["#/me/notifications", "Сповіщення"], ["#/me/settings", "Налаштування"], ["#/me/friends", "Запросити"], ["#/invite/demo", "Сторінка запрошення"], ["#/unsubscribe/demo", "Відписка"], ["#/unsubscribe/invite", "Відмова від запрошень"]].map(([href, text]) => `<a class="btn" href="${href}">${text}</a>`).join("")}</div></details>`;
    if (section === "unsubscribe" || section === "invite" && !signedIn) {
      app.innerHTML = (section === "invite" ? guest() : unsubscribe(parts()[1])) + demo;
      return;
    }
    const content = { notifications, settings, friends }[section] ?? (() => `<div class="me-panel">${empty("info", "Цієї вкладки в прототипі немає", "Вона лишається такою, як на сайті")}</div>`);
    const rise = entrance === "all" ? " rise" : "";
    app.innerHTML = `<div class="me-view">${section === "invite" ? `<div class="page-head${rise}"><div><h1>Запрошення</h1></div></div><div class="me-content"><section class="me-stack me-touch">${invite()}<p class="me-feedback" role="status">${esc(state.note)}</p></section></div>` : `<header class="me-strip me-identity${rise}">${avatar2({ name: "Тарас Коваль" })}<div class="me-id"><h1>Тарас Коваль</h1><p>Граю вечорами на середніх танках</p>
      <div class="me-meta"><span>${icon3("calendar")}З нами з 20 вересня 2026 р.</span></div></div></header>
    <div class="me-navigation${rise}" style="--i:1"><nav aria-label="Розділи профілю">${SECTIONS.map(([key, title, glyph]) => `<a href="#/me/${key}"${key === section ? ' aria-current="page"' : ""}>${icon3(glyph)}<span>${title}</span>${key === "friends" && wait ? `<span class="me-incoming-count" role="img" aria-label="Чекають відповіді: ${wait}">${wait}</span>` : ""}</a>`).join("")}</nav></div>
    <div class="me-content"><section class="me-stack me-touch">${content()}<p class="me-feedback" role="status">${esc(state.note)}</p></section></div>`}</div>${demo}`;
    state.note = "";
    if (entrance === "all" || entrance === "section") {
      app.querySelectorAll(".me-stack > .me-panel, .me-two > .me-panel, .me-two > form").forEach((el, i) => {
        el.classList.add("rise");
        el.style.setProperty("--i", Math.min(i, 8));
      });
    } else if (entrance) play(app.querySelector(entrance), appear);
  }
  var say = (text) => {
    const box = app.querySelector(".me-feedback");
    box.textContent = "";
    void box.offsetWidth;
    box.textContent = text;
  };
  var seen;
  function markSeen() {
    clearTimeout(seen);
    if (where() !== "notifications" || state.demo || !unread().length) return;
    seen = setTimeout(() => {
      state.list.forEach((n) => {
        n.fresh = false;
      });
      header(true);
      const nav = app.querySelector('.me-navigation [href="#/me/friends"]');
      nav.querySelector(".me-incoming-count")?.remove();
      nav.insertAdjacentHTML("beforeend", `<span class="me-incoming-count" role="img" aria-label="Чекають відповіді: ${waiting()}">${waiting()}</span>`);
      play(nav.lastElementChild, pop, 350);
    }, 1600);
  }
  app.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const { demo, friendsAction: action, friendsConfirm: sure, link, send: send2, friendsRetry } = button.dataset;
    if (demo !== void 0 || friendsRetry) {
      state.demo = friendsRetry ? "" : demo;
      if (where() === "notifications") state.list = state.demo === "empty" ? [] : news().map((n) => ({ ...n, fresh: n.fresh && state.demo !== "seen" }));
      if (where() === "friends") state.link = state.demo !== "off";
      if (state.demo !== "mail") {
        for (const key of Object.keys(state.levels)) if (state.levels[key] === "mail") state.levels[key] = "site";
      }
      draw(".me-stack > .me-panel, .me-two");
      markSeen();
      return;
    }
    const li = button.closest("[data-row]");
    if (li && "friendsBack" in button.dataset) {
      li.outerHTML = row(state.list[li.dataset.row], li.dataset.row);
      return;
    }
    if (li && (action || sure)) {
      const { person: who } = state.list[li.dataset.row];
      if (action === "block") {
        askInPlace(li.querySelector(".me-acts"), "block", who.name);
        return;
      }
      state.list.splice(li.dataset.row, 1);
      state.note = statuses[action || sure];
      draw();
      app.querySelector("h2").focus();
      return;
    }
    if (link?.startsWith("ask-") || link === "back") {
      const box = app.querySelector("[data-link-acts]");
      box.innerHTML = linkActs(link === "back" ? "" : link.slice(4));
      play(box, appear, 200);
      box.querySelector("button").focus();
    } else if (link) {
      state.link = link !== "off";
      state.note = { on: "Посилання створено", off: "Посилання вимкнено", new: "Посилання замінено" }[link];
      draw("[data-invite]");
    }
    if ("copy" in button.dataset) {
      say("Посилання скопійовано");
      button.classList.add("friends-copied");
      play(button.querySelector(".ico"), pop, 350);
    }
    if (send2) {
      state.demo = "sent";
      state.note = "Запит надіслано";
      draw(".me-two");
    }
  });
  app.addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.target;
    if (form.matches("[data-notices]")) {
      state.levels = Object.fromEntries(new FormData(form));
      form.querySelector("[role=status]").textContent = "Зміни збережено.";
    }
    if (form.matches("[data-invite-mail]")) {
      form.reset();
      say("Прийнято. Якщо на цю адресу можна надіслати запрошення, лист прийде");
    }
    if (form.matches("[data-off]")) {
      state.demo = "done";
      draw();
    }
  });
  app.addEventListener("keydown", closeMenu);
  addEventListener("hashchange", () => {
    Object.assign(state, { demo: "", link: true, note: "" });
    if (!state.list.length) state.list = news();
    draw("section");
    markSeen();
    scrollTo(0, 0);
  });
  draw("all");
  markSeen();
})();
