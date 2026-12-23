(() => {
  // docs/js/wn8.js?v=my04zqu7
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
    const progress = next ? Math.min(1, Math.max(0, (v - lo) / (next.min - lo))) : 1;
    return { ...b, next, progress, toNext: next ? Math.ceil(next.min - v) : 0 };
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

  // design/phase-07/src.js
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
  var WINDOWS = [["d7", "7 днів"], ["d30", "30 днів"], ["b100", "100 боїв"]];
  var MINIMUM = { friends: { d7: 20, d30: 50, b100: 50 }, global: { d7: 50, d30: 100, b100: 100 } };
  var COLUMNS = [["wn8", "WN8"], ["winrate", "Вінрейт"], ["damage", "Шкода"], ["battles", "Бої"]];
  var seed = 7;
  var random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  var between = (a, b) => a + (b - a) * random();
  function windowsOf(level, active) {
    const one = (battles2, shift) => ({
      battles: battles2,
      wn8: Math.max(120, level * between(0.93, 1.07) + shift),
      winrate: Math.min(68, 43 + level / 200 + between(-1.5, 1.5)),
      damage: 500 + level * 0.62 + between(-90, 90),
      frags: 0.45 + level / 3e3,
      spotted: 0.8 + between(0, 0.9),
      survived: 20 + level / 130,
      xp: 380 + level * 0.19
    });
    const month = Math.round(active * between(0.85, 1.1));
    return { d7: one(Math.round(month / 4.2), 40), d30: one(month, 0), b100: one(Math.min(100, Math.round(month * 1.7)), 15) };
  }
  var person = (id, name, level, active, since, list = null) => ({ id, name, since, windows: level ? windowsOf(level, active) : null, list });
  var MY_NAME = "Тарас Коваль";
  var MY_NICKS = ["Demo_Tank_00"];
  var me = { id: "me", name: MY_NAME, you: true, windows: windowsOf(1610, 240) };
  var friends = [
    { ...person("1", "Софія Варта", 2380, 310, "14 листопада 2026 р.", ["Лев Броня", "Марта Гай", "Остап Криця", "Північний Вітер", "Ніна Лісова"]), bio: "Легкі танки й розвідка", games: ["Demo_Tank_01", "Demo_Tank_02"] },
    person("2", "Північний Вітер", 1985, 180, "2 листопада 2026 р.", []),
    person("3", "Олександра-Вікторія Старокостян", 1760, 420, "28 жовтня 2026 р.", ["Лев Броня"]),
    person("4", "Данило", 1610, 95, "20 жовтня 2026 р.", []),
    person("5", "Ірина Поле", 1420, 160, "12 жовтня 2026 р.", []),
    person("6", "Роман Сталь", 1180, 520, "3 жовтня 2026 р.", []),
    person("7", "Тихий Кут", 905, 130, "18 вересня 2026 р.", []),
    person("8", "Богдан Ліс", 1890, 14, "5 грудня 2026 р.", []),
    person("9", "Юрій Дощ", 0, 0, "9 грудня 2026 р.")
  ];
  var relations = { "Марта Гай": "outgoing", "Остап Криця": "incoming" };
  var relationOf = (name) => friends.some((f) => f.name === name) ? "friend" : relations[name] || "none";
  var REFUSES = "Ніна Лісова";
  var first = ["Сірий", "Тихий", "Лісовий", "Сталевий", "Нічний", "Швидкий", "Гірський", "Вільний", "Старий", "Ясний"];
  var second = ["Вовк", "Яструб", "Дуб", "Грім", "Степ", "Камінь", "Вітер", "Ведмідь", "Ключ", "Майстер"];
  var players = Array.from({ length: 260 }, (_, i) => ({ id: "g" + i, name: `${first[i % 10]} ${second[Math.floor(i / 10) % 10]}${i > 99 ? " " + (i + 1) : ""}`, windows: windowsOf(3100 - i * 8.2, 160 + i * 37 % 300) }));
  var TANKS = { 1: { n: "T-34", t: 5, c: "mediumTank" }, 2: { n: "Tiger I", t: 7, c: "heavyTank" }, 3: { n: "ELC AMX", t: 5, c: "lightTank" }, 4: { n: "Hellcat", t: 6, c: "AT-SPG" } };
  var NOW = Date.UTC(2026, 11, 23, 18, 42) / 1e3;
  var DAY = 86400;
  var battles = Array.from({ length: 64 }, (_, i) => {
    const several = i === 6 ? 3 : 1, win = i % 9 !== 4 && random() < 0.55, level = between(500, 3400);
    return {
      tank_id: 1 + Math.floor(random() * 4),
      ts: NOW - Math.floor(i / 5) * DAY - i % 5 * 760 - Math.floor(random() * 300),
      battles: several,
      wins: several > 1 ? 2 : Number(win),
      losses: several > 1 ? 1 : Number(!win && i % 9 !== 4),
      damage: several * level * 0.75,
      frags: Math.floor(several * random() * 4),
      spotted: Math.floor(random() * 5),
      xp: several * (300 + level * 0.25),
      wn8: level
    };
  });
  var state = { window: "d30", sort: "wn8", ascending: false, shared: true, list: false, bio: false, nicks: false, battles: false, joined: false, confirm: "", demo: "data", note: "" };
  var noFilters = { tank: "", days: "", result: "all" };
  var filters = { ...noFilters, sort: "recent", shown: 20 };
  var app = document.getElementById("app");
  var parts = () => location.hash.replace(/^#\/?/, "").split("/");
  var sameNick = () => MY_NICKS.some((nick) => nick.toLowerCase() === me.name.toLowerCase());
  var windowName = () => WINDOWS.find(([key]) => key === state.window)[1];
  var seg = (name, label, items, active) => `<div class="me-seg" role="group" aria-label="${esc(label)}">${items.map(([value, text]) => `<button type="button" data-${name}="${esc(value)}" class="${value === active ? "on" : ""}" aria-pressed="${value === active}">${esc(text)}</button>`).join("")}</div>`;
  var tabs = (label, items, active) => `<div class="me-seg me-tabs" role="tablist" aria-label="${esc(label)}">${items.map(([href, text, count]) => `<button type="button" role="tab" data-go="${esc(href)}" class="${href === active ? "on" : ""}" aria-selected="${href === active}" tabindex="${href === active ? 0 : -1}">${esc(text)}${count ? ` <span class="count">${esc(count)}</span>` : ""}</button>`).join("")}</div>`;
  var empty = (name, title, text, action = "") => `<div class="me-empty">${icon(name)}<b>${esc(title)}</b><p>${esc(text)}</p>${action}</div>`;
  var loading = (text) => `<div class="me-loading" role="status"><span class="sr-only">${esc(text)}</span>${'<div class="sk" aria-hidden="true"></div>'.repeat(3)}</div>`;
  var failure = (title) => `<div class="me-error">${icon("alert")}<div><p role="alert">${esc(title)}</p><button class="btn sm" type="button" data-demo="data">${icon("refresh")}Спробувати ще раз</button></div></div>`;
  function avatar(name, size = "") {
    let hue = 0;
    for (const ch of name) hue = (hue * 31 + ch.codePointAt(0)) % 360;
    const words = name.split(/[\s_.-]+/u).filter(Boolean);
    const initials = words.length > 1 ? words[0][0] + words[1][0] : (words[0] || "?").slice(0, 2);
    return `<span class="ava ${size}" style="--h:${hue}" aria-hidden="true">${esc(initials.toUpperCase())}</span>`;
  }
  var note = (name, text) => `<p class="me-note">${icon(name)}<span>${esc(text)}</span></p>`;
  function ranked(people, kind) {
    const minimum = MINIMUM[kind][state.window];
    const value = (p) => p.windows[state.window][state.sort];
    const all = people.filter((p) => p.windows);
    const enough = all.filter((p) => p.windows[state.window].battles >= minimum).sort((a, b) => value(b) - value(a));
    enough.forEach((p, i) => {
      p.place = i && value(p) === value(enough[i - 1]) ? enough[i - 1].place : i + 1;
    });
    return { rows: state.ascending ? enough.slice().reverse() : enough, few: all.filter((p) => p.windows[state.window].battles < minimum), minimum };
  }
  function row(p, i, { link, few, minimum, waiting, old }) {
    const w = p.windows[state.window];
    const hint = waiting ? "Рахуємо вперше…" : old ? "Оновлюємо…" : few ? `${fmt0(w.battles)} з ${fmt0(minimum)} боїв` : p.you && !state.shared && link ? "Бачите лише ви" : "";
    const name = `${avatar(p.name, "sm")}<span><b>${esc(p.name || "Профіль без імені")}</b>${p.you ? ' <span class="tag good">Ви</span>' : ""}${hint ? `<small>${esc(hint)}</small>` : ""}</span>`;
    const none = '<span class="muted">—</span>';
    return `<tr style="--i:${Math.min(i, 8)}"${p.you ? ' class="current"' : ""}><td class="num">${few || waiting ? none : fmt0(p.place)}</td>
    <th scope="row">${link && !p.you ? `<a class="rt-person" href="#/friend/${esc(p.id)}">${name}</a>` : `<span class="rt-person">${name}</span>`}</th>
    <td class="num">${waiting ? none : wn8Html(w.wn8, "", "sm")}</td><td class="num">${waiting ? none : fmtPct(w.winrate)}</td><td class="num">${waiting ? none : fmt0(w.damage)}</td><td class="num">${waiting ? none : fmt0(w.battles)}</td></tr>`;
  }
  function table(label, body, still = false) {
    const head = ([key, text]) => still ? `<th scope="col" class="num">${text}</th>` : `<th scope="col" class="num"${state.sort === key ? ` aria-sort="${state.ascending ? "ascending" : "descending"}"` : ""}><button type="button" data-sort="${key}">${text}${state.sort === key ? state.ascending ? " ▲" : " ▼" : ""}</button></th>`;
    return `<div class="me-table rt-table" tabindex="0" role="region" aria-label="${esc(label)}"><table><thead><tr><th scope="col" class="num"><span aria-hidden="true">№</span><span class="sr-only">Місце</span></th><th scope="col">Гравець</th>${COLUMNS.map(head).join("")}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  var ratingsHead = (active) => `<div class="me-panel"><div class="me-sec"><h2 tabindex="-1">Рейтинги</h2></div>
  ${tabs("Рейтинги", [["ratings", "Друзі"], ["ratings/global", "Усі гравці"]], active)}</div>`;
  var periods = () => seg("window", "Період", WINDOWS, state.window);
  var same = "Враховано підтверджені бої основного акаунта, які записав TankPulse, також до прив’язки. 7 і 30 днів рахуються цілими добами, тому числа можуть трохи відрізнятися від вкладки «Статистика».";
  function friendsRating() {
    let body;
    if (state.demo === "loading") body = loading("Завантажуємо рейтинг…");
    else if (state.demo === "error") body = failure("Не вдалося завантажити рейтинг");
    else if (state.demo === "empty") body = empty("trophy", "Поки немає з ким змагатися", "Тут з’являться друзі, які відкрили вам статистику", '<a class="btn" href="#/friends">Перейти до друзів</a>');
    else {
      const people = state.demo === "few" ? [me, friends[7]].map((p) => ({ ...p, windows: Object.fromEntries(WINDOWS.map(([key], i) => [key, { ...p.windows[key], battles: p.you ? 9 + i : 12 + i }])) })) : [me, ...friends];
      const { rows, few, minimum } = ranked(people, "friends");
      const updating = state.demo === "updating";
      const waiting = updating ? [{ ...friends[8], windows: friends[0].windows }] : [];
      body = table("Рейтинг друзів", rows.map((p, i) => row(p, i, { link: true, old: updating && i > 1 && i < 5 })).join("") + waiting.map((p, i) => row(p, rows.length + i, { link: true, waiting: true })).join("") + few.map((p, i) => row(p, rows.length + i, { link: true, few: true, minimum })).join("")) + (few.length ? note("info", `Місце з’являється від ${minimum} боїв за вибраний період`) : "");
    }
    const share = state.shared ? "" : `<div class="me-panel"><div class="me-sec"><h2>Друзі не бачать вашої статистики</h2><button class="btn gold" type="button" data-act="share">Відкрити друзям</button></div>
    <p class="muted">Друзі побачать бої, WN8, вінрейт і середні показники за 7 днів, 30 днів та останні 100 боїв, також зіграних до прив’язки акаунта. Закрити можна будь-коли в налаштуваннях.</p></div>`;
    return `${ratingsHead("ratings")}${share}<div class="me-panel"><div class="me-sec"><h2>Рейтинг друзів</h2>${periods()}</div>${body}${["loading", "error"].includes(state.demo) ? "" : note("chart", same)}</div>`;
  }
  function participation() {
    const w = me.windows[state.window];
    const { few, minimum } = ranked([...players, me], "global");
    const preview = table("Ваш майбутній рядок", row(me, 0, { few: few.includes(me), minimum }), true);
    if (state.joined) {
      const acts = state.confirm === "leave" ? '<span>Вийти з рейтингу?</span><button class="btn danger" type="button" data-act="leave">Підтвердити</button><button class="btn" type="button" data-act="back">Назад</button>' : '<button class="btn" type="button" data-act="ask-leave">Вийти з рейтингу</button>';
      return `<div class="me-panel"><div class="me-sec"><h2>Ваша участь <span class="tag good"><i class="dot-s"></i>Берете участь</span></h2><div class="me-acts">${acts}</div></div>
      <p class="muted">${w.battles < MINIMUM.global[state.window] ? `Для місця потрібно ${fmt0(MINIMUM.global[state.window])} боїв, зараз ${fmt0(w.battles)}.` : "Ваш рядок бачать усі, хто увійшов у TankPulse."}</p></div>`;
    }
    if (!me.name) {
      return `<div class="me-panel"><div class="me-sec"><h2>Взяти участь</h2><a class="btn gold" href="#/settings">Задати ім’я</a></div>
      <p class="muted">Спершу задайте ім’я профілю. У рейтингу його побачать усі, хто увійшов у TankPulse.</p></div>`;
    }
    return `<div class="me-panel"><div class="me-sec"><h2>Взяти участь</h2></div>
    <p class="muted">Усі, хто увійшов у TankPulse, побачать ваші місце, ім’я, аватар, бої, WN8, вінрейт і середню шкоду за 7 днів, 30 днів та останні 100 боїв, також зіграних до прив’язки акаунта. Танків та історії боїв рейтинг не показує.${state.shared ? "" : " Статистика також відкриється друзям."}</p>
    ${preview}
    ${sameNick() ? note("alert", `Ваше ім’я збігається з ніком у грі, тож усі побачать нік ${me.name}`) : ""}
    <div class="me-form-foot"><button class="btn gold" type="button" data-act="join">Взяти участь</button><div class="me-acts"><a href="#/settings">Змінити ім’я</a></div></div></div>`;
  }
  function globalRating() {
    let body;
    if (state.demo === "loading") body = loading("Завантажуємо рейтинг…");
    else if (state.demo === "error") body = failure("Не вдалося завантажити рейтинг");
    else if (state.demo === "empty") body = empty("trophy", "Рейтинг ще порожній", "Тут з’являться гравці, які погодилися взяти участь");
    else {
      const { rows, few } = ranked(state.joined ? [...players, me] : players, "global");
      const top = rows.slice(0, 100);
      const mine = state.joined && !few.includes(me) && !top.includes(me);
      body = table("Рейтинг усіх гравців", top.map((p, i) => row(p, i, {})).join("") + (mine ? `<tr class="rt-gap"><td colspan="6">Ваше місце</td></tr>${row(me, 0, {})}` : ""));
    }
    return `${ratingsHead("ratings/global")}${participation()}<div class="me-panel"><div class="me-sec"><h2>Перші 100</h2>${periods()}</div>${body}
    ${note("info", `Лише ті, хто погодився взяти участь, зіграв від ${MINIMUM.global[state.window]} боїв за період і грав останні 30 днів`)}</div>`;
  }
  function friendPage(id, tab = "stats") {
    const p = friends.find((f) => f.id === id);
    if (!p || state.demo === "gone") {
      return `<div class="me-panel"><a class="link-b rt-back" href="#/friends">${icon("back")}До друзів</a>${empty("user", "Профіль недоступний", "Можливо, ви більше не друзі")}</div>`;
    }
    const shown2 = state.demo === "closed" ? { ...p, windows: null, list: null, bio: null, games: null } : p;
    let body;
    if (state.demo === "loading") body = `<div class="me-panel">${loading("Завантажуємо профіль…")}</div>`;
    else if (state.demo === "error") body = `<div class="me-panel">${failure("Не вдалося завантажити профіль")}</div>`;
    else body = tab === "compare" ? comparison(shown2) : tab === "friends" ? friendList(shown2) : tab === "battles" ? friendHistory(shown2) : friendStats(shown2);
    return `<div class="me-panel"><a class="link-b rt-back" href="#/friends">${icon("back")}До друзів</a>
      <div class="rt-head">${avatar(p.name, "lg")}<div class="me-who"><h2 tabindex="-1">${esc(p.name)}</h2>${shown2.bio ? `<p>${esc(shown2.bio)}</p>` : ""}
          <div class="me-meta"><span>${icon("users")}Друзі з ${esc(p.since)}</span>${(shown2.games || []).map((game) => `<span>${icon("tank")}${esc(game)} · EU</span>`).join("")}</div></div>
        <details class="me-menu"><summary class="btn sm" aria-label="Інші дії — ${esc(p.name)}">${icon("dots")}</summary><div><button class="btn danger-t" type="button">Видалити</button><button class="btn danger-t" type="button">Заблокувати</button></div></details></div>
      ${tabs("Розділи друга", [[`friend/${id}`, "Статистика"], [`friend/${id}/compare`, "Порівняння"], [`friend/${id}/battles`, "Історія боїв"], [`friend/${id}/friends`, "Друзі"]], `friend/${id}${tab === "stats" ? "" : "/" + tab}`)}</div>${body}`;
  }
  var nothing = () => `<div class="me-panel">${empty("chart", "Статистики для показу немає", "Друг ще не відкрив її або поки не має записаних боїв")}</div>`;
  var KPI = [
    ["Бої", "battles", "0"],
    ["Вінрейт", "winrate", "p"],
    ["Сер. шкода", "damage", "0"],
    ["Фраги / бій", "frags", "2"],
    ["Засвіти / бій", "spotted", "2"],
    ["Виживання", "survived", "p"],
    ["Сер. досвід", "xp", "0"]
  ];
  function friendStats(p) {
    if (!p.windows) return nothing();
    const w = p.windows[state.window];
    const band = bandInfo(w.wn8);
    const minimum = MINIMUM.friends[state.window];
    return `<div class="me-grid"><section class="me-panel me-hero">${wn8Ring(w.wn8, "WN8")}<div class="me-hero-txt"><div class="me-eyebrow">${esc(windowName())} · ${fmt0(w.battles)} боїв</div>
      ${band?.next ? `<div class="bar" style="--c:${accentFor(w.wn8)}"><i style="--w:${(band.progress * 100).toFixed(0)}%"></i></div><p class="muted small">до «${esc(band.next.label)}» ще ${fmt0(band.toNext)}</p>` : ""}
      ${w.battles < minimum ? `<p class="muted small">Для місця в рейтингу потрібно ${fmt0(minimum)} боїв</p>` : ""}</div></section>
    <section class="me-panel"><div class="me-sec"><h2>Показники</h2>${periods()}</div><div class="me-kpis fade">${KPI.map(([label, key, format]) => `<div class="me-kpi"><div class="k">${label}</div><div class="v">${num(w[key], format)}</div></div>`).join("")}</div>
      ${note("info", "Враховано підтверджені бої основного акаунта, які записав TankPulse")}</section></div>`;
  }
  function comparison(p) {
    if (!p.windows) return nothing();
    const mine = me.windows[state.window], theirs = p.windows[state.window];
    const lines = [
      ["WN8", "wn8", (v) => wn8Html(v, "", "sm"), 0],
      ["Вінрейт", "winrate", fmtPct, 1],
      ["Сер. шкода", "damage", fmt0, 0],
      ["Фраги / бій", "frags", fmt2, 2],
      ["Засвіти / бій", "spotted", fmt2, 2],
      ["Виживання", "survived", fmtPct, 1],
      ["Сер. досвід", "xp", fmt0, 0],
      ["Бої", "battles", fmt0, null]
    ];
    const difference = (key, digits) => {
      if (digits === null) return "";
      const d = mine[key] - theirs[key];
      if (Math.abs(d) < 10 ** -digits / 2) return '<span class="dl flat">±0</span>';
      return `<span class="dl ${d > 0 ? "up" : "down"}">${d > 0 ? "▲" : "▼"} ${esc(new Intl.NumberFormat("uk-UA", { maximumFractionDigits: digits }).format(Math.abs(d)))}</span>`;
    };
    const others = friends.filter((f) => f.windows);
    return `<div class="me-panel"><div class="me-sec"><h2>Ви й друг</h2>${periods()}</div>
    <label class="me-field rt-field">Порівняти з <select class="rt-with" data-with>${others.map((f) => `<option value="${esc(f.id)}"${f.id === p.id ? " selected" : ""}>${esc(f.name)}</option>`).join("")}</select></label>
    <div class="me-table rt-compare" tabindex="0" role="region" aria-label="Порівняння показників"><table><thead><tr><th scope="col">Показник</th><th scope="col" class="num">Ви</th><th scope="col" class="num">Друг</th><th scope="col" class="num">Різниця</th></tr></thead>
      <tbody>${lines.map(([label, key, format, digits], i) => `<tr style="--i:${i}"><th scope="row">${label}</th><td class="num">${format(mine[key])}</td><td class="num">${format(theirs[key])}</td><td class="num">${difference(key, digits)}</td></tr>`).join("")}</tbody></table></div>
    ${note("chart", same)}</div>`;
  }
  var dayLong = new Intl.DateTimeFormat("uk-UA", { weekday: "short", day: "numeric", month: "short" });
  var timeShort = new Intl.DateTimeFormat("uk-UA", { hour: "2-digit", minute: "2-digit" });
  function resultHtml(b) {
    if (b.battles > 1) return `<span class="res multi">${fmt0(b.battles)} боїв разом · ${fmt0(b.wins)}П / ${fmt0(b.losses)}Н</span>`;
    if (b.wins) return '<span class="res win">Перемога</span>';
    return b.losses ? '<span class="res loss">Поразка</span>' : '<span class="res draw">Нічия</span>';
  }
  function battleRows(items) {
    let previous = null;
    return items.map((b, i) => {
      const day = dayLong.format(b.ts * 1e3);
      const separator = filters.sort !== "damage" && day !== previous ? `<div class="me-daysep">${esc(day)}</div>` : "";
      previous = day;
      const cell = (area, label, value) => `<div class="${area} num"><span class="l">${label}</span>${fmt0(value)}</div>`;
      return `${separator}<article class="me-battle" style="--i:${Math.min(i % 20, 8)}"><div class="c-t">${timeShort.format(b.ts * 1e3)}</div><div class="c-k">${tankHtml(TANKS, b.tank_id, false)}</div>
      <div class="c-r">${resultHtml(b)}</div>${cell("c-d", "Шкода", b.damage)}${cell("c-f", "Фраги", b.frags)}${cell("c-s", "Засвіти", b.spotted)}${cell("c-x", "Досвід", b.xp)}
      <div class="c-w num">${wn8Html(b.wn8, "", "sm")}</div></article>`;
    }).join("");
  }
  function friendHistory(p) {
    const all = p.id === "1" && p.windows && state.demo !== "empty" ? battles : [];
    const matches = { all: () => true, win: (b) => b.battles === 1 && b.wins, loss: (b) => b.battles === 1 && b.losses, draw: (b) => b.battles === 1 && !b.wins && !b.losses }[filters.result];
    const found = all.filter((b) => (!filters.tank || String(b.tank_id) === filters.tank) && (!filters.days || b.ts >= NOW - filters.days * DAY) && matches(b)).sort((a, b) => filters.sort === "damage" ? b.damage - a.damage : filters.sort === "oldest" ? a.ts - b.ts : b.ts - a.ts);
    const page = found.slice(0, filters.shown);
    if (!all.length) return `<div class="me-panel"><div class="me-sec"><h2>Історія боїв</h2></div>${empty("list", "Боїв для показу немає", "Друг ще не відкрив історію або поки не має записаних боїв")}</div>`;
    const time = filters.sort !== "damage";
    const list = page.length ? `<div class="me-blist rt-history"><div class="me-bhead"><div><button type="button" data-order="time" aria-pressed="${time}" class="${time ? "sorted" : ""}">Час${time ? filters.sort === "oldest" ? " ▲" : " ▼" : ""}</button></div>
      <div>Танк</div><div>Результат</div><div class="num"><button type="button" data-order="damage" aria-pressed="${!time}" class="${time ? "" : "sorted"}">Шкода${time ? "" : " ▼"}</button></div>
      <div class="num">Фраги</div><div class="num">Засвіти</div><div class="num">Досвід</div><div class="num">WN8</div></div><div>${battleRows(page)}</div></div>` : empty("search", "Боїв за цими умовами немає.", "Змініть або скиньте фільтри.", '<button type="button" class="btn" data-act="reset">Скинути фільтри</button>');
    return `<div class="me-panel"><div class="me-sec"><h2>Історія боїв</h2><span class="muted small">показано ${page.length}</span></div>
    <div class="me-filters"><label class="me-field">Танк <select data-tank><option value="">Усі танки</option>${Object.entries(TANKS).map(([id, tank]) => `<option value="${id}"${id === filters.tank ? " selected" : ""}>${esc(tank.n)}</option>`).join("")}</select></label>
      ${seg("days", "Період", [["", "Увесь час"], ["7", "7 днів"], ["30", "30 днів"], ["90", "90 днів"]], filters.days)}${seg("result", "Результат", [["all", "Усі"], ["win", "Перемоги"], ["loss", "Поразки"], ["draw", "Нічиї"]], filters.result)}</div>
    ${list}${found.length > page.length ? '<div class="me-more"><button type="button" class="btn" data-act="more">Показати ще</button></div>' : ""}
    ${note("info", "Підтверджені бої основного акаунта. Деталі бою бачить лише власник")}</div>`;
  }
  function friendList(p) {
    const list = state.demo === "empty" ? [] : p.list || [];
    const items = list.map((name) => {
      const relation = relationOf(name);
      const friend = friends.find((f) => f.name === name);
      const button = (act, text, tone = "") => `<button class="btn sm${tone}" type="button" data-act="${act}" data-person="${esc(name)}" aria-label="${text} — ${esc(name)}">${text}</button>`;
      const acts = { none: button("request", "Надіслати запит", " gold"), outgoing: button("cancel", "Скасувати"), incoming: button("accept", "Прийняти", " gold") + button("decline", "Відхилити") }[relation] || "";
      const about = { friend: "У друзях", accepted: "У друзях", outgoing: "Очікує відповіді", incoming: "Запит до вас" }[relation];
      const who = `<b>${esc(name)}</b>${about ? `<p class="muted small">${about}</p>` : ""}`;
      return `<li class="friends-person">${avatar(name)}${friend ? `<a class="me-who" href="#/friend/${esc(friend.id)}">${who}</a>` : `<div class="me-who">${who}</div>`}<div class="me-acts">${acts}</div></li>`;
    }).join("");
    return `<div class="me-panel"><div class="me-sec"><h2>Список друзів</h2></div>${items ? `<ul class="rows">${items}</ul>` : empty("users", "Поки нікого показати", "Друг ще не відкрив список або в ньому нікого немає")}
    ${note("info", "Тут лише ті, хто теж відкрив свій список друзям")}</div>`;
  }
  function friendsSection() {
    const rows = friends.map((p) => `<li class="friends-person">${avatar(p.name)}<a class="me-who" href="#/friend/${esc(p.id)}"><b>${esc(p.name)}</b><p class="muted small">Друзі з ${esc(p.since)}</p></a>
    <div class="me-acts"><details class="me-menu" name="more"><summary class="btn sm" aria-label="Інші дії — ${esc(p.name)}">${icon("dots")}</summary><div><button class="btn danger-t" type="button">Видалити</button><button class="btn danger-t" type="button">Заблокувати</button></div></details></div></li>`).join("");
    return `<div class="me-panel"><div class="me-sec"><h2 tabindex="-1">Друзі</h2><button class="btn gold" type="button">${icon("search")}Знайти друга</button></div>
      ${tabs("Розділи друзів", [["friends", "Друзі", String(friends.length)], ["x1", "Запити"], ["x2", "Знайти"], ["x3", "Заблоковані"]], "friends")}</div>
    <div class="me-panel"><div class="me-sec"><h2>Список друзів</h2><span class="count">${friends.length}</span></div><ul class="rows">${rows}</ul></div>`;
  }
  function settingsSection() {
    const line = (key, title, text, on, labels = ["Лише я", "Друзі"]) => `<div class="me-priv-row"><div><b>${title}</b><small>${text}</small></div><div class="me-seg" role="radiogroup" aria-label="${title}">${labels.map((label, i) => `<label><input type="radio" name="${key}" value="${i}"${Boolean(i) === on ? " checked" : ""}>${label}</label>`).join("")}</div></div>`;
    const later = [["Деталі боїв", "Карта, таймлайн, склад"], ["Досягнення", "Нагороди й рекорди"]];
    return `<div class="me-two"><div class="me-panel"><div class="me-sec"><h2 tabindex="-1">Профіль</h2></div><form class="me-form" data-profile>
      <label class="me-lab">Ім’я в профілі<span class="small">до 32 символів, без &lt; &gt;. Його бачать друзі й ті, хто може вас знайти${state.joined ? ", а також усі в рейтингу. Без імені ви вийдете з рейтингу" : ""}</span>
        <input name="name" maxlength="64" value="${esc(me.name)}" placeholder="${esc(MY_NICKS[0])}" autocomplete="off"></label>
      ${sameNick() ? note("alert", "Зараз ім’я збігається з ніком у грі") : ""}
      <div class="me-form-foot"><button class="btn gold" type="submit">Зберегти профіль</button><span class="me-status-line" role="status"></span></div></form>
    ${note("info", "Опис і аватар лишаються такими, як на сайті")}</div>
    <form class="me-panel" data-privacy><div class="me-sec"><h2>Приватність</h2></div><div class="me-priv">
      ${line("shared", "Статистика", "Рейтинг друзів, порівняння, показники", state.shared)}
      ${line("list", "Список друзів", "Друзі бачать ваш список, а ви з’являєтесь у їхніх", state.list)}
      ${line("bio", "Профіль", "Опис. Ім’я й аватар друзі бачать завжди", state.bio)}
      ${line("nicks", "Ігрові акаунти", `Ніки й регіони${sameNick() ? ". Ваше ім’я зараз збігається з ніком" : ""}`, state.nicks)}
      ${line("battles", "Історія боїв", "Друзі бачать кожен бій: точний час, танк, результат і всі показники, також до прив’язки акаунта. З боїв видно й статистику", state.battles)}
      ${line("joined", "Рейтинг усіх гравців", "Місце, ім’я, аватар, бої, WN8, вінрейт і сер. шкоду бачать усі, хто увійшов", state.joined, ["Ні", "Так"])}
      ${later.map(([title, text], i) => line("later" + i, title, text, false, ["Лише я"])).join("")}</div>
    ${note("lock", "«Лише я» для статистики прибирає вас з обох рейтингів. Зміни діють одразу після збереження.")}
    <div class="me-form-foot"><button class="btn gold" type="submit">Зберегти приватність</button><span class="me-status-line" role="status"></span></div></form></div>`;
  }
  var DEMOS = {
    global: [["data", "Дані"], ["nick", "Ім’я як нік"], ["noname", "Без імені"], ["closed-me", "Моя статистика закрита"], ["empty", "Порожньо"], ["loading", "Завантаження"], ["error", "Помилка"]],
    ratings: [["data", "Дані"], ["closed-me", "Моя статистика закрита"], ["updating", "Оновлення"], ["few", "Замало боїв"], ["empty", "Порожньо"], ["loading", "Завантаження"], ["error", "Помилка"]],
    friend: [["data", "Дані"], ["closed", "Усе закрито"], ["gone", "Профіль недоступний"], ["empty", "Порожньо"], ["loading", "Завантаження"], ["error", "Помилка"]]
  };
  function content() {
    const [section, a, b] = parts();
    if (section === "friend") return friendPage(a, b);
    if (section === "friends") return friendsSection();
    if (section === "settings") return settingsSection();
    if (section === "ratings" || !section) return a === "global" ? globalRating() : friendsRating();
    return `<div class="me-panel">${empty("info", "Цієї вкладки в прототипі немає", "Вона лишається такою, як на сайті")}</div>`;
  }
  var shown = "";
  function draw(entrance) {
    const [section = "ratings", page] = parts();
    const current = section === "friend" ? "friends" : section || "ratings";
    const demos = DEMOS[section === "friend" ? "friend" : page === "global" ? "global" : current] || [];
    app.dataset.section = current;
    app.innerHTML = `<header class="me-strip me-identity${entrance === "all" ? " rise" : ""}">${avatar(me.name)}<div class="me-id"><h1>${esc(me.name || "Профіль без імені")}</h1><p>Граю вечорами на середніх танках</p>
      <div class="me-meta"><span>${icon("calendar")}З нами з 20 вересня 2026 р.</span></div></div></header>
    <div class="me-navigation${entrance === "all" ? " rise" : ""}" style="--i:1"><nav aria-label="Розділи профілю">${SECTIONS.map(([key, title, glyph]) => `<a href="#/${key}"${key === current ? ' aria-current="page"' : ""}>${icon(glyph)}<span>${title}</span></a>`).join("")}</nav></div>
    <div class="me-content"><section class="me-stack me-touch">${content()}<p class="me-feedback" role="status">${esc(state.note)}</p></section></div>
    ${demos.length ? `<details class="rt-demo"${state.demo !== "data" ? " open" : ""}><summary>Прототип · стан екрана</summary><div>${demos.map(([key, text]) => `<button class="btn" type="button" data-demo="${key}" aria-pressed="${state.demo === key}">${text}</button>`).join("")}</div></details>` : ""}`;
    state.note = "";
    const stack = app.querySelector(".me-stack");
    if (entrance === "all" || entrance === "section") {
      stack.querySelectorAll(":scope > .me-panel, .me-grid > *, .me-two > *").forEach((el, i) => {
        el.classList.add("rise");
        el.style.setProperty("--i", Math.min(i, 8));
      });
      countUp(stack, 900);
    } else if (entrance) play(stack.querySelector(entrance), appear);
    shown = location.hash;
  }
  function redraw(selector, focus) {
    draw(selector);
    if (focus) app.querySelector(focus)?.focus();
  }
  app.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const { window: period, sort, demo, act, go, days, result, order } = button.dataset;
    if (go) {
      if (!/^x\d/.test(go)) location.hash = "#/" + go;
      return;
    }
    if (period) {
      state.window = period;
      redraw(".me-stack > :last-of-type .me-table, .me-grid", `[data-window="${period}"]`);
    }
    if (sort) {
      state.ascending = state.sort === sort ? !state.ascending : false;
      state.sort = sort;
      redraw(".rt-table:last-of-type", `.me-panel:last-of-type [data-sort="${sort}"]`);
    }
    if (demo) {
      state.demo = demo;
      state.shared = demo !== "closed-me";
      if (["nick", "noname", "closed-me"].includes(demo)) state.joined = false;
      if (["nick", "noname", "data"].includes(demo)) me.name = { nick: MY_NICKS[0], noname: "", data: MY_NAME }[demo];
      redraw(".me-stack > .me-panel:last-of-type");
    }
    if (days !== void 0) {
      Object.assign(filters, { days, shown: 20 });
      redraw(".rt-history, .me-empty", `[data-days="${days}"]`);
    }
    if (result) {
      Object.assign(filters, { result, shown: 20 });
      redraw(".rt-history, .me-empty", `[data-result="${result}"]`);
    }
    if (order) {
      Object.assign(filters, { sort: order === "damage" ? "damage" : filters.sort === "recent" ? "oldest" : "recent", shown: 20 });
      redraw(".rt-history", `[data-order="${order}"]`);
    }
    if (act === "more") {
      filters.shown += 20;
      redraw(null, app.querySelector('[data-act="more"]') && '[data-act="more"]');
    }
    if (act === "reset") {
      Object.assign(filters, noFilters);
      redraw(".rt-history", "[data-tank]");
    }
    if (act === "share") {
      state.shared = true;
      state.demo = "data";
      state.note = "Статистику відкрито друзям";
      redraw(".me-stack > .me-panel:last-of-type");
    }
    if (act === "join") {
      state.shared = state.joined = true;
      state.note = "Ви берете участь у рейтингу";
      redraw(".me-stack > .me-panel:nth-of-type(2)", '[data-act="ask-leave"]');
    }
    if (act === "ask-leave") {
      state.confirm = "leave";
      redraw(".me-acts", '[data-act="leave"]');
    }
    if (act === "back") {
      state.confirm = "";
      redraw(".me-acts", '[data-act="ask-leave"]');
    }
    if (act === "leave") {
      state.confirm = "";
      state.joined = false;
      state.note = "Вас прибрано з рейтингу";
      redraw(".me-stack > .me-panel:nth-of-type(2)", '[data-act="join"]');
    }
    const { person: name } = button.dataset;
    if (name) {
      if (act === "request" && name === REFUSES) state.note = "Не вдалося виконати запит";
      else {
        relations[name] = { request: "outgoing", accept: "accepted", cancel: "none", decline: "none" }[act];
        state.note = { request: "Запит надіслано", accept: "Додано в друзі", cancel: "Запит скасовано", decline: "Запит прибрано" }[act];
      }
      redraw(".rows", `[data-person="${CSS.escape(name)}"]`);
    }
  });
  var leftByForm = false;
  app.addEventListener("change", (event) => {
    if (event.target.matches("[data-with]")) location.hash = `#/friend/${event.target.value}/compare`;
    if (event.target.matches("[data-tank]")) {
      Object.assign(filters, { tank: event.target.value, shown: 20 });
      redraw(".rt-history, .me-empty", "[data-tank]");
      return;
    }
    const form = event.target.closest("[data-privacy]");
    if (!form) return;
    const { joined } = form.elements;
    if (event.target.name === "joined") leftByForm = false;
    if (event.target.name === "shared" && event.target.value === "0" && joined.value === "1") {
      joined.value = "0";
      leftByForm = true;
    } else if (event.target.name === "shared" && event.target.value === "1" && leftByForm) {
      joined.value = "1";
      leftByForm = false;
    }
  });
  app.addEventListener("submit", (event) => {
    event.preventDefault();
    const form = event.target;
    const data = new FormData(form);
    const refuse = (text) => {
      form.querySelector(".me-status-line").textContent = text;
    };
    if (form.matches("[data-profile]")) {
      const name = data.get("name").trim();
      if (Array.from(name).length > 32 || /[<>]/.test(name)) {
        refuse("Перевірте довжину й символи в імені");
        return;
      }
      state.note = state.joined && !name ? "Збережено. Вас прибрано з рейтингу усіх гравців" : "Профіль збережено";
      me.name = name;
      if (!name) state.joined = false;
      redraw(null, '[data-profile] [type="submit"]');
      return;
    }
    const [shared, list, joined, bio, nicks, history] = ["shared", "list", "joined", "bio", "nicks", "battles"].map((key) => data.get(key) === "1");
    if (joined && !shared) {
      refuse("Нічого не збережено. Для рейтингу усіх гравців відкрийте статистику друзям або виберіть «Ні»");
      return;
    }
    if (joined && !me.name) {
      refuse("Нічого не збережено. Для рейтингу усіх гравців задайте ім’я профілю");
      return;
    }
    Object.assign(state, { shared, joined, list, bio, nicks, battles: history });
    state.note = "Приватність збережено";
    redraw(null, '[data-privacy] [type="submit"]');
  });
  app.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      const menu = event.target.closest(".me-menu[open]");
      if (menu) {
        menu.open = false;
        menu.querySelector("summary").focus();
      }
    }
    const tab = event.target.closest('[role="tab"]');
    if (!tab || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const list = [...tab.parentElement.children];
    const at = list.indexOf(tab);
    const next = list[event.key === "Home" ? 0 : event.key === "End" ? list.length - 1 : (at + (event.key === "ArrowRight" ? 1 : -1) + list.length) % list.length];
    event.preventDefault();
    next.focus();
    next.click();
  });
  addEventListener("hashchange", () => {
    const inside = shown.split("/")[1] === parts()[0];
    state.demo = "data";
    state.confirm = "";
    leftByForm = false;
    Object.assign(filters, noFilters, { sort: "recent", shown: 20 });
    draw(inside ? ".me-stack > .me-panel:nth-of-type(2), .me-stack > .me-grid" : "section");
    if (inside) app.querySelector(".me-tabs .on")?.focus();
    scrollTo(0, 0);
  });
  draw("all");
})();
