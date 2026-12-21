// Shared atoms for the three prototypes. Classic script (works from file://), no dependencies.
// Everything it shows comes from data.js: SYNTHETIC. See DESIGN_05_4.md for the field map.
(function () {
  const S = window.SYN, I = window.ICONS;
  const TP = (window.TP = {});
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  TP.$ = $; TP.$$ = $$;

  // ------------------------------------------------------------------ format
  TP.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nf = (d) => new Intl.NumberFormat('uk-UA', { minimumFractionDigits: d, maximumFractionDigits: d });
  const N0 = nf(0), N1 = nf(1), N2 = nf(2);
  const ok = (v) => v != null && Number.isFinite(v);
  TP.n0 = (v) => (ok(v) ? N0.format(v) : '—');
  TP.n1 = (v) => (ok(v) ? N1.format(v) : '—');
  TP.n2 = (v) => (ok(v) ? N2.format(v) : '—');
  TP.pct = (v) => (ok(v) ? N1.format(v) + '%' : '—');
  const dfDate = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short', year: 'numeric' });
  const dfShort = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short' });
  const dfTime = new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit' });
  const dfWd = new Intl.DateTimeFormat('uk-UA', { weekday: 'short', day: 'numeric', month: 'short' });
  TP.date = (ts) => (ts ? dfDate.format(ts * 1000) : '—');
  TP.dshort = (ts) => (ts ? dfShort.format(ts * 1000) : '—');
  TP.time = (ts) => (ts ? dfTime.format(ts * 1000) : '—');
  TP.dwd = (ts) => dfWd.format(ts * 1000);
  TP.dt = (ts) => (ts ? `${dfShort.format(ts * 1000)}, ${dfTime.format(ts * 1000)}` : '—');
  TP.ago = (ts) => {
    if (!ts) return '—';
    const s = S.now - ts;
    if (s < 90) return 'щойно';
    if (s < 3600) return `${Math.round(s / 60)} хв тому`;
    if (s < 86400) return `${Math.round(s / 3600)} год тому`;
    return `${Math.round(s / 86400)} дн тому`;
  };

  // ------------------------------------------------------------------- icons
  TP.icon = (name, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[name] || ''}</svg>`;
  const ic = TP.icon;
  Object.assign(I, { // icons the site does not have yet (settings and security screens)
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>',
    key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
    home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9z"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    link: '<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>',
    alert: '<path d="M12 3l10 18H2L12 3z"/><path d="M12 10v5M12 18h.01"/>',
    refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    lock: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
  });

  // ------------------------------------------------------------------- WN8
  TP.band = (v) => {
    if (!ok(v)) return null;
    let b = S.wn8Scale[0];
    for (const x of S.wn8Scale) if (v >= x.min) b = x;
    return b;
  };
  TP.accent = (v) => { const b = TP.band(v); return !b ? '#3a4250' : b.min === -1 ? '#6b7280' : b.color; };
  TP.wn8 = (v, cls = '') => {
    const b = TP.band(v);
    return b ? `<span class="wn8 ${cls}" style="--c:${b.color}" title="${b.label}">${TP.n0(v)}</span>` : `<span class="wn8 none ${cls}" title="WN8 не рахується">—</span>`;
  };
  TP.ring = (v, caption = 'WN8', size = 150) => {
    const b = TP.band(v), R = 62, len = 2 * Math.PI * R, frac = b ? Math.min(1, Math.max(0.02, v / 3500)) : 0;
    return `<div class="ring" style="--c:${TP.accent(v)};width:${size}px;height:${size}px"><svg viewBox="0 0 150 150" aria-hidden="true"><circle class="track" cx="75" cy="75" r="${R}"/>${b ? `<circle class="val" cx="75" cy="75" r="${R}" stroke-dasharray="${len.toFixed(1)}" stroke-dashoffset="${(len * (1 - frac)).toFixed(1)}"/>` : ''}</svg>
      <div class="center"><b>${b ? TP.n0(v) : '—'}</b><span>${caption}</span>${b ? `<i>${b.label}</i>` : ''}</div></div>`;
  };
  TP.nextBand = (v) => {
    const i = S.wn8Scale.indexOf(TP.band(v)), n = S.wn8Scale[i + 1];
    if (!n) return null;
    const lo = Math.max(0, S.wn8Scale[i].min);
    return { label: n.label, toNext: Math.ceil(n.min - v), progress: Math.min(1, Math.max(0, (v - lo) / (n.min - lo))) };
  };

  // ------------------------------------------------------------ identity
  // 16 built-in avatars: flat emblems, kind 'builtin' id 1..16 (no uploads in Phase 05)
  const EMB = [
    '<path d="M4 18h16l-2 3H6z"/><path d="M7 18v-5h8l2 5"/><path d="M11 13v-3h3M14 11.5h6"/>', '<path d="M12 3l8 4v6c0 4-3 7-8 8-5-1-8-4-8-8V7z"/>',
    '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>', '<path d="M12 3l2.5 6H21l-5 4 2 7-6-4-6 4 2-7-5-4h6.5z"/>',
    '<path d="M3 17l5-9 4 6 3-4 6 7z"/>', '<path d="M5 20V8l7-5 7 5v12"/><path d="M9 20v-6h6v6"/>', '<path d="M4 12h16M12 4v16"/><circle cx="12" cy="12" r="7"/>',
    '<path d="M6 4v16M6 5h12l-3 4 3 4H6"/>', '<path d="M12 3c4 4 6 7 6 10a6 6 0 0 1-12 0c0-3 2-6 6-10z"/>', '<path d="M3 12l9-8 9 8-9 8z"/>',
    '<path d="M4 8l8-4 8 4-8 4zM4 12l8 4 8-4M4 16l8 4 8-4"/>', '<circle cx="9" cy="9" r="4"/><circle cx="16" cy="16" r="4"/>',
    '<path d="M4 20L12 4l8 16-8-4z"/>', '<path d="M12 3v18M3 12h18M6 6l12 12M18 6L6 18"/>', '<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 12h6"/>', '<path d="M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z"/>',
  ];
  const HUES = [32, 210, 150, 8, 265, 190, 340, 85, 20, 230, 120, 300, 50, 170, 0, 250];
  TP.initials = (p) => (p.name ? p.name.replace(/[^\p{L}\p{N} ]/gu, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase() : '?');
  TP.avatar = (p, size = '') => {
    const a = p.avatar || { kind: 'initials' };
    if (a.kind === 'builtin') {
      return `<span class="ava ${size}" style="--h:${HUES[a.id - 1]}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${EMB[a.id - 1]}</svg></span>`;
    }
    let h = 0; for (const ch of p.name || '?') h = (h * 31 + ch.codePointAt(0)) % 360;
    return `<span class="ava ${size}" style="--h:${h}" aria-hidden="true">${TP.esc(TP.initials(p))}</span>`;
  };

  const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  const CLS = { heavyTank: '▲', mediumTank: '◆', lightTank: '●', 'AT-SPG': '▼', SPG: '■' };
  TP.tankName = (id) => (S.tankMeta[id] || { n: '#' + id }).n;
  TP.tank = (id) => {
    const m = S.tankMeta[id] || { n: '#' + id, t: 0, c: '' };
    return `<span class="tank"><span class="tier-b">${ROMAN[m.t] || ''}</span><span class="cls" aria-hidden="true">${CLS[m.c] || ''}</span><span class="tn">${TP.esc(m.n)}</span></span>`;
  };

  // ---------------------------------------------------------- status atoms
  TP.TRACK = { collecting: ['good', 'Збір увімкнено'], starting: ['warn', 'Збір запускається'], paused: ['warn', 'Збір на паузі'], stopped: ['bad', 'Збір вимкнено'] };
  TP.trackTag = (g) => { const [c, t] = TP.TRACK[g.tracking] || ['', g.tracking]; return `<span class="tag ${c}"><i class="dot-s"></i>${t}</span>`; };
  TP.bsTag = (g) => (g.keys_active > 0
    ? `<span class="tag good">${ic('puzzle')}BattleSync: ключ є</span>`
    : `<span class="tag warn">${ic('puzzle')}BattleSync: немає ключа</span>`);
  TP.delta = (cur, prev, digits = 0, unit = '') => {
    if (!ok(cur) || !ok(prev)) return '';
    const d = cur - prev;
    if (Math.abs(d) < Math.pow(10, -digits) / 2) return `<span class="dl flat">±0${unit}</span>`;
    return `<span class="dl ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${[N0, N1, N2][digits].format(Math.abs(d))}${unit}</span>`;
  };
  TP.syn = () => '<span class="synth" title="Усі числа в макеті вигадані для порівняння концепцій">СИНТЕТИЧНІ ДАНІ</span>';

  // ------------------------------------------------------------- charts
  TP.spark = (vals, w = 90, h = 26, color = 'var(--gold)') => {
    const v = vals.filter(ok);
    if (v.length < 2) return '';
    const lo = Math.min(...v), hi = Math.max(...v), sx = w / (v.length - 1), sy = (y) => h - 2 - ((y - lo) / (hi - lo || 1)) * (h - 4);
    return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" points="${v.map((y, i) => `${(i * sx).toFixed(1)},${sy(y).toFixed(1)}`).join(' ')}"/></svg>`;
  };
  // Daily WN8 bars (coloured by band) and the rolling 100-battle line, over `range` days.
  TP.chart = (game, range, { h = 280 } = {}) => {
    let hh = h; h = hh;
    const st = S.stats[game.account_id];
    const W = window.innerWidth < 760 ? 440 : 900, PD = { l: 40, r: 8, t: 12, b: 26 };
    if (W < 900) h = Math.min(h, 230);
    const from = S.now - range * 86400;
    const day0 = Math.floor(from / 86400);
    const days = [];
    for (let d = day0; d <= Math.floor(S.now / 86400); d++) days.push(d);
    const byDay = new Map(st.daily.map((x) => [x.day / 86400, x]));
    const roll = st.rolling.filter((r) => r.ts >= from && r.wn8 != null);
    const vmax = Math.max(1000, ...st.daily.filter((d) => d.day >= from).map((d) => d.wn8 || 0), ...roll.map((r) => r.wn8)) * 1.1;
    const sw = (W - PD.l - PD.r) / days.length, y = (v) => PD.t + (1 - v / vmax) * (h - PD.t - PD.b);
    const step = vmax > 3000 ? 1000 : 500;
    let g = '';
    for (let t = 0; t <= vmax; t += step) g += `<line class="grid" x1="${PD.l}" x2="${W - PD.r}" y1="${y(t)}" y2="${y(t)}"/><text class="axis" x="${PD.l - 8}" y="${y(t) + 4}" text-anchor="end">${TP.n0(t)}</text>`;
    const every = Math.ceil(days.length / 8);
    const bars = days.map((d, i) => {
      const x = byDay.get(d);
      const lab = i % every === 0 ? `<text class="axis" x="${PD.l + i * sw + sw / 2}" y="${h - 8}" text-anchor="middle">${TP.dshort(d * 86400)}</text>` : '';
      if (!x || x.wn8 == null) return lab;
      const bw = Math.max(2, sw * 0.62);
      return `${lab}<rect class="cbar" x="${(PD.l + i * sw + (sw - bw) / 2).toFixed(1)}" y="${y(x.wn8).toFixed(1)}" width="${bw.toFixed(1)}" height="${(h - PD.b - y(x.wn8)).toFixed(1)}" rx="2" fill="${TP.accent(x.wn8)}"><title>${TP.dwd(d * 86400)}: WN8 ${TP.n0(x.wn8)}, ${x.battles} боїв, ${TP.pct(x.wr)}</title></rect>`;
    }).join('');
    const xs = (ts) => PD.l + ((ts / 86400 - day0) / days.length) * (W - PD.l - PD.r);
    const line = roll.length > 1 ? `<polyline class="croll" fill="none" points="${roll.map((r) => `${xs(r.ts).toFixed(1)},${y(r.wn8).toFixed(1)}`).join(' ')}"/>` : '';
    return `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img" aria-label="WN8 за днями та ковзний WN8 за останні 100 боїв">${g}${bars}${line}</svg>
      <div class="legend"><span><i class="lg-bar"></i>WN8 за день (колір за шкалою WN8)</span><span><i class="lg-line"></i>Ковзний WN8, останні 100 боїв</span></div>`;
  };

  // ------------------------------------------------------------ state/context
  TP.STATES = {
    two: 'Два акаунти (активний збір)', one: 'Один акаунт', new: 'Новий користувач без WG-акаунта', nohistory: 'Акаунт без історії боїв',
    paused: 'Збір на паузі', nokey: 'BattleSync без ключа', empty: 'Порожній результат фільтра', error: 'Помилка завантаження',
    loading: 'Завантаження', reauth: 'Прострочена повторна автентифікація',
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const q = new URLSearchParams(location.search);
  TP.state = TP.STATES[q.get('state')] ? q.get('state') : 'two';
  TP.activeId = Number(q.get('game')) || null;
  TP.flags = {};
  TP.build = () => {
    const c = { profile: clone(S.profile), games: clone(S.games), privacy: clone(S.privacy), identities: clone(S.identities), sessions: clone(S.sessions) };
    const st = TP.state;
    TP.flags = { loading: st === 'loading', error: st === 'error', reauth: st === 'reauth', filterEmpty: st === 'empty', reauthAgo: st === 'reauth' ? 47 * 60 : 8 * 60 };
    if (st === 'new') {
      c.games = []; c.profile.display_name = null; c.profile.name = null; c.profile.avatar = { kind: 'initials', id: null }; c.profile.bio = '';
      c.profile.created_at = S.now - 20 * 60; c.identities = [c.identities[0]]; c.sessions = [c.sessions[0]];
    }
    if (st === 'one') c.games = [c.games[0]];
    if (st === 'nohistory') c.games = [{ ...c.games[0], tracking: 'starting', last_battle_time: null, baseline_at: S.now - 20 * 60, keys_active: 0, tokens: [] }];
    if (st === 'paused') { c.games[0].tracking = 'paused'; c.games[0].paused_at = S.now - 3 * 86400; c.games[0].pause_reason = 'manual'; }
    if (st === 'nokey') { c.games[0].keys_active = 0; c.games[0].tokens = []; }
    TP.c = c;
    return c;
  };
  TP.build();
  TP.game = () => (TP.c.games.find((g) => g.account_id === TP.activeId) || TP.c.games.find((g) => g.is_primary) || TP.c.games[0] || null);
  TP.stats = (g) => (!g || TP.state === 'nohistory' ? null : S.stats[g.account_id]);
  TP.profileName = () => TP.c.profile.name || 'Новий гравець';
  TP.REAUTH_MIN = 15;
  TP.reauthOk = () => TP.flags.reauthAgo < TP.REAUTH_MIN * 60;

  // ---------------------------------------------------------------- toasts/modal
  TP.toast = (msg) => {
    let box = $('#toasts');
    if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.className = 'toasts'; document.body.append(box); }
    const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = ic('check') + `<span>${msg}</span>`;
    box.append(t); setTimeout(() => t.remove(), 3800);
  };
  TP.modal = (html, onClose) => {
    const m = document.createElement('div'); m.className = 'modal-bg'; m.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
    const close = () => { m.remove(); if (onClose) onClose(); };
    m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-close]')) close(); });
    document.body.append(m);
    const f = $('button', m); if (f) f.focus();
    return { el: m, close };
  };
  TP.reauthModal = () => TP.modal(`<h3>${ic('lock')}Підтвердьте особу</h3>
    <p class="muted">Остання перевірка була ${Math.round(TP.flags.reauthAgo / 60)} хв тому, а для цієї дії потрібна перевірка не старша за ${TP.REAUTH_MIN} хв. Ви лишаєтесь у профілі, виходити не потрібно.</p>
    <div class="reauth-opts"><button class="btn" data-act="reauth-ok">${ic('key')}Пароль</button><button class="btn" data-act="reauth-ok">Google</button><button class="btn" data-act="reauth-ok">Wargaming (EU)</button></div>
    <p class="small faint">Підтвердити можна лише способом, уже прив’язаним до профілю. Після підтвердження ви повернетесь сюди й дію треба буде підтвердити ще раз. Залежить від механізму reauth (Phase 05.7, ADR-016).</p>
    <div class="modal-foot"><button class="btn ghost" data-close>Скасувати</button></div>`);
  TP.confirm = (title, text, danger, label, onYes) => {
    const m = TP.modal(`<h3>${ic('alert')}${title}</h3><p class="muted">${text}</p><div class="modal-foot"><button class="btn ghost" data-close>Скасувати</button><button class="btn ${danger ? 'danger' : 'gold'}" data-yes>${label}</button></div>`);
    $('[data-yes]', m.el).addEventListener('click', () => { m.close(); onYes(); });
  };

  // ------------------------------------------------------------- shared blocks
  TP.loadingPage = () => `<div class="sk-grid"><div class="sk" style="height:120px"></div><div class="sk" style="height:90px"></div><div class="sk" style="height:300px"></div><div class="sk" style="height:220px"></div></div>`;
  TP.errorBox = () => `<div class="err-box">${ic('alert')}<div><b>Не вдалося завантажити дані</b><p>Сервер не відповів. Ваші дані не постраждали, спробуйте ще раз.</p><button class="btn sm" data-act="retry">${ic('refresh')}Спробувати ще раз</button></div></div>`;
  TP.empty = (icon, title, text, action = '') => `<div class="empty-state">${ic(icon)}<b>${title}</b><p>${text}</p>${action}</div>`;
  TP.noGames = () => TP.empty('tank', 'Прив’яжіть WG-акаунт', 'Профіль поки без гри: статистики й історії боїв немає. Прив’язка підтверджується входом через Wargaming (EU), після неї TankPulse починає збирати бої цього акаунта.', `<button class="btn gold" data-act="link-game">${ic('link')}Прив’язати WG-акаунт</button>`);
  TP.noHistory = (g) => TP.empty('clock', 'Історія ще порожня', `Збір для ${TP.esc(g.nickname)} запускається: TankPulse чекає першого знімка Wargaming (зазвичай кілька хвилин). Бої, зіграні до прив’язки, не записуються, нові з’являться тут автоматично.`);
  TP.collectNote = (g) => {
    if (g.tracking === 'paused') return `Збір на паузі з ${TP.date(g.paused_at)}. Бої, зіграні під час паузи, не записуються.`;
    if (g.tracking === 'starting') return 'Чекаємо першого знімка Wargaming. Далі нові бої записуватимуться автоматично.';
    return `Нові бої записуються автоматично. Останній бій у WG: ${TP.ago(g.last_battle_time)}.`;
  };
  TP.bsNote = (g) => {
    if (!g.tokens.length) return 'Ключа немає: мод BattleSync не може надсилати бої цього акаунта. Створіть ключ і додайте його в config.json мода.';
    const used = g.tokens.map((k) => k.last_used_at).filter(Boolean).sort().at(-1);
    return used ? `Ключ востаннє використано ${TP.ago(used)}.` : 'Ключ створено, ще не використовувався.';
  };

  // Privacy control: levels allowed by the API (leaderboard stays private).
  const CAT = { profile: ['Профіль', 'Імʼя, опис, аватар'], games: ['WG-акаунти', 'Ніки й регіони'], stats: ['Статистика', 'WN8, вінрейт, шкода'], battles: ['Історія боїв', 'Список боїв'],
    battle_details: ['Деталі боїв', 'Карта, таймлайн, склад'], friends: ['Друзі', 'Список друзів'], achievements: ['Досягнення', 'Нагороди й рекорди'], leaderboard: ['Рейтинги', 'Участь у таблицях'] };
  TP.privacyRows = (c, compact) => c.privacy.map((p) => {
    const locked = p.category === 'leaderboard';
    return `<div class="priv-row"><div><b>${CAT[p.category][0]}</b>${compact ? '' : `<span class="muted small">${CAT[p.category][1]}</span>`}</div>
      <div class="seg sm" role="group" aria-label="${CAT[p.category][0]}">
        <button data-act="privacy" data-cat="${p.category}" data-level="private" class="${p.level === 'private' ? 'on' : ''}">Лише я</button>
        ${locked ? '' : `<button data-act="privacy" data-cat="${p.category}" data-level="friends" class="${p.level === 'friends' ? 'on' : ''}">Друзі</button>`}
      </div></div>`;
  }).join('');
  TP.privacyNote = () => `<p class="note-s">${ic('lock')}<span>Зараз усе бачите лише ви: публічних сторінок і списку друзів ще немає. Рівень «Друзі» зберігається й почне діяти разом із друзями. «Публічно» поки недоступне, рейтинги лишаються приватними.</span></p>`;

  // Games manager card (the "WG-акаунти" section of every concept; layout differs by CSS).
  TP.gameCard = (g) => {
    const id = g.account_id;
    const pause = g.tracking === 'paused'
      ? `<button class="btn sm" data-act="resume" data-id="${id}">${ic('play')}Відновити збір</button>`
      : `<button class="btn sm" data-act="pause" data-id="${id}">${ic('pause')}Призупинити збір</button>`;
    const keys = g.tokens.map((k) => `<li><span>Ключ від ${TP.date(k.created_at)} · ${k.last_used_at ? 'використано ' + TP.ago(k.last_used_at) : 'ще не використано'}</span><button class="btn sm ghost" data-act="revoke" data-id="${id}" data-key="${k.id}">Відкликати</button></li>`).join('');
    const unlink = g.wg_login
      ? `<button class="btn sm ghost" disabled title="Спершу видаліть WG-вхід у розділі «Безпека»">${ic('link')}Від’єднати</button>`
      : `<button class="btn sm ghost danger-t" data-act="unlink" data-id="${id}">${ic('link')}Від’єднати</button>`;
    return `<article class="gcard ${g.tracking}" data-game="${id}">
      <header><div class="g-id">${TP.avatar({ name: g.nickname, avatar: { kind: 'initials' } }, 'sm')}<div><b>${TP.esc(g.nickname)}</b><span class="muted small">EU · слот ${g.slot}</span></div></div>
        ${g.is_primary ? '<span class="tag gold">Основний</span>' : `<button class="btn sm" data-act="primary" data-id="${id}">Зробити основним</button>`}</header>
      <div class="g-status">${TP.trackTag(g)}${TP.bsTag(g)}${g.wg_login ? '<span class="tag">також спосіб входу</span>' : ''}</div>
      <p class="muted small">${TP.collectNote(g)}</p>
      <div class="g-actions">${pause}${unlink}</div>
      <section class="g-keys"><h4>${ic('puzzle')}Ключі BattleSync <span class="count">${g.tokens.length}/2</span></h4>
        <p class="muted small">${TP.bsNote(g)}</p>${keys ? `<ul class="keylist">${keys}</ul>` : ''}
        <button class="btn sm" data-act="token" data-id="${id}" ${g.tokens.length >= 2 ? 'disabled title="Не більше двох ключів"' : ''}>${ic('plus')}Створити ключ</button></section>
    </article>`;
  };
  TP.slotFree = (slot) => `<article class="gcard free"><div>${ic('plus')}<b>Слот ${slot} вільний</b><p class="muted small">Можна додати ще один WG-акаунт. Браузер Wargaming пам’ятає останній вхід: щоб прив’язати інший акаунт, спершу вийдіть на сайті Wargaming.</p></div><button class="btn gold sm" data-act="link-game">${ic('link')}Додати WG-акаунт</button></article>`;
  TP.gamesSection = () => {
    const c = TP.c;
    if (!c.games.length) return TP.noGames();
    return [1, 2].map((s) => { const g = c.games.find((x) => x.slot === s); return g ? TP.gameCard(g) : TP.slotFree(s); }).join('');
  };

  // Settings form.
  TP.settingsForm = () => {
    const p = TP.c.profile;
    const avs = ['initials', ...Array.from({ length: 16 }, (_, i) => i + 1)].map((a) => {
      const prof = { ...p, avatar: a === 'initials' ? { kind: 'initials' } : { kind: 'builtin', id: a } };
      const on = a === 'initials' ? p.avatar.kind === 'initials' : p.avatar.kind === 'builtin' && p.avatar.id === a;
      return `<button type="button" class="av-pick ${on ? 'on' : ''}" data-act="avatar" data-av="${a}" aria-label="${a === 'initials' ? 'Ініціали' : 'Аватар ' + a}" aria-pressed="${on}">${TP.avatar(prof, 'sm')}</button>`;
    }).join('');
    const nick = (TP.c.games.find((g) => g.is_primary) || {}).nickname || 'Нік основної гри';
    return `<form class="form" data-form="profile">
      <label>Імʼя в профілі<span class="small muted">до 32 символів, без &lt; &gt;. Порожнє: показується нік основної гри</span><input name="display_name" maxlength="32" value="${TP.esc(p.display_name || '')}" placeholder="${TP.esc(nick)}"><em class="count-s" data-count="display_name">0/32</em></label>
      <label>Опис<span class="small muted">до 280 символів, переноси дозволені, без &lt; &gt;</span><textarea name="bio" maxlength="280" rows="3">${TP.esc(p.bio || '')}</textarea><em class="count-s" data-count="bio">0/280</em></label>
      <div class="av-wrap"><span class="lbl">Аватар <span class="small muted">ініціали або вбудований, власні зображення пізніше</span></span><div class="av-grid">${avs}</div></div>
      <div class="form-foot"><button class="btn gold" type="submit" data-act="save-profile">Зберегти</button></div></form>`;
  };
  TP.bindSettings = (root) => {
    $$('[data-count]', root).forEach((em) => {
      const inp = root.querySelector(`[name=${em.dataset.count}]`);
      const f = () => { em.textContent = `${[...inp.value].length}/${inp.maxLength}`; };
      inp.addEventListener('input', f); f();
    });
  };

  // Security sections.
  TP.PROV = { email: 'Пошта', google: 'Google', wg: 'Wargaming' };
  TP.identities = () => {
    const c = TP.c, last = c.identities.length === 1;
    return `<ul class="rows">${c.identities.map((i) => `<li><div><b>${TP.PROV[i.provider]}</b><span class="muted small">${TP.esc(i.label)}</span></div>
      ${last ? '<span class="small faint">Останній спосіб входу, видалити не можна</span>' : `<button class="btn sm ghost" data-act="remove-id" data-id="${i.id}">Видалити</button>`}</li>`).join('')}</ul>
      <div class="row-btns"><button class="btn sm" data-act="add-method">${ic('plus')}Google</button><button class="btn sm" data-act="add-method">${ic('plus')}Wargaming (EU)</button><button class="btn sm" data-act="add-method">${ic('plus')}Пошта і пароль</button></div>`;
  };
  TP.sessions = () => `<ul class="rows">${TP.c.sessions.map((s) => `<li><div><b>${s.current ? 'Цей пристрій' : 'Інший пристрій'}</b><span class="muted small">вхід ${TP.dt(s.issued_at)} · активність ${TP.ago(s.last_seen_at)}</span></div>
      ${s.current ? '<span class="tag good">поточна</span>' : `<button class="btn sm ghost" data-act="revoke-session" data-id="${s.family}">Завершити</button>`}</li>`).join('')}</ul>
    <div class="row-btns"><button class="btn sm" data-act="logout">Вийти</button><button class="btn sm danger" data-act="logout-all">Вийти з усіх пристроїв</button></div>`;
  TP.reauthCard = () => {
    const left = Math.max(0, TP.REAUTH_MIN - Math.round(TP.flags.reauthAgo / 60));
    return TP.reauthOk()
      ? `<div class="reauth ok">${ic('shield')}<div><b>Підтвердження дійсне ще ${left} хв</b><span class="muted small">Чутливі дії (від’єднання акаунта, ключі BattleSync, способи входу) доступні без повторного підтвердження.</span></div></div>`
      : `<div class="reauth old">${ic('lock')}<div><b>Підтвердження прострочене</b><span class="muted small">Остання перевірка ${Math.round(TP.flags.reauthAgo / 60)} хв тому. Для чутливих дій підтвердьте особу ще раз, виходити з профілю не потрібно.</span></div><button class="btn sm gold" data-act="reauth">Підтвердити особу</button></div>`;
  };

  // History helpers.
  TP.result = (b) => (b.battles > 1 ? `<span class="res multi">${b.battles} боїв разом · ${b.wins}П / ${b.losses}Н</span>` : b.wins ? '<span class="res win">Перемога</span>' : '<span class="res loss">Поразка</span>');
  TP.src = (b) => (b.source === 'mod'
    ? `<span class="tag ${b.verified ? '' : 'warn'}" title="${b.verified ? 'Дані мода підтверджені Wargaming' : 'Бій від мода ще не підтверджено Wargaming'}">${ic('puzzle')}BattleSync${b.verified ? '' : ' · перевіряється'}</span>`
    : '<span class="tag">WG API</span>');
  TP.detail = (b) => (b.arena ? `<button class="link-b" data-act="detail" data-id="${b.id}">Деталі ${ic('next')}</button>` : '<span class="faint small">—</span>');
  TP.rowsFor = (st) => (TP.flags.filterEmpty ? [] : st.battles);

  // -------------------------------------------------------------- prototype bar
  TP.bar = (key, title) => {
    const opts = Object.entries(TP.STATES).map(([k, v]) => `<option value="${k}" ${k === TP.state ? 'selected' : ''}>${v}</option>`).join('');
    const links = ['a', 'b', 'c', 'd'].map((k) => `<a href="${k}.html${location.search}" class="${k === key ? 'on' : ''}">${k.toUpperCase()}</a>`).join('');
    const bar = document.createElement('div');
    bar.className = 'protobar';
    bar.innerHTML = `<span class="pb-t"><b>ПРОТОТИП ${key.toUpperCase()}</b> ${title}</span>${TP.syn()}<span class="pb-sp"></span>
      <label class="pb-l">Стан <select id="pb-state">${opts}</select></label><span class="pb-links">${links}<a href="index.html">Усі</a></span>`;
    document.body.prepend(bar);
    $('#pb-state').addEventListener('change', (e) => { const u = new URL(location.href); u.searchParams.set('state', e.target.value); u.searchParams.delete('game'); location.href = u.href; });
  };

  // ------------------------------------------------------------------- actions
  // A concept calls TP.run({ render }) once; actions change the in-memory context and re-render.
  TP.run = ({ render }) => {
    TP.rerender = render;
    const gameBy = (id) => TP.c.games.find((g) => g.account_id === Number(id));
    const needReauth = () => { if (TP.flags.reauth) { TP.reauthModal(); return true; } return false; };
    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-act]');
      if (!el || el.disabled) return;
      const act = el.dataset.act, id = el.dataset.id, g = gameBy(id);
      const done = (msg) => { TP.toast(msg); render(); };
      switch (act) {
        case 'retry': {
          TP.state = 'two'; TP.build();
          const u = new URL(location.href); u.searchParams.set('state', 'two'); history.replaceState(null, '', u);
          const sel = $('#pb-state'); if (sel) sel.value = 'two';
          render(); break;
        }
        case 'pause': TP.confirm('Призупинити збір?', 'Бої, зіграні під час паузи, не потраплять в історію TankPulse. Збір можна відновити в будь-який момент.', false, 'Призупинити', () => { g.tracking = 'paused'; g.paused_at = S.now; g.pause_reason = 'manual'; done('Збір призупинено.'); }); break;
        case 'resume': g.tracking = 'collecting'; g.paused_at = null; done('Збір відновлено.'); break;
        case 'primary': g.is_primary = true; TP.c.games.forEach((x) => { if (x !== g) x.is_primary = false; }); TP.activeId = g.account_id; done('Основний акаунт змінено.'); break;
        case 'unlink':
          if (needReauth()) break;
          TP.confirm('Від’єднати акаунт?', `Збір для ${TP.esc(g.nickname)} зупиниться, ключі BattleSync буде відкликано. Історія збережеться, але стане недоступною, доки ви не прив’яжете акаунт знову.`, true, 'Від’єднати', () => { TP.c.games = TP.c.games.filter((x) => x !== g); TP.activeId = null; done('Акаунт від’єднано.'); });
          break;
        case 'token': {
          if (needReauth()) break;
          const key = 'bs1_SYNTHETIC_' + Math.random().toString(36).slice(2, 12).toUpperCase();
          g.tokens.push({ id: 'k' + Date.now(), created_at: S.now, last_used_at: null }); g.keys_active = g.tokens.length;
          TP.modal(`<h3>${ic('key')}Ключ BattleSync створено</h3><p class="muted">Скопіюйте ключ зараз, потім його не буде показано. Додайте його в <code>config.json</code> мода:</p><pre><code>"account_tokens": {"${g.account_id}": "${key}"}</code></pre><p class="small faint">Синтетичний ключ макета, нікуди не діє.</p><div class="modal-foot"><button class="btn gold" data-close>Я зберіг ключ</button></div>`, render);
          break;
        }
        case 'revoke': if (needReauth()) break; g.tokens = g.tokens.filter((k) => k.id !== el.dataset.key); g.keys_active = g.tokens.length; done('Ключ відкликано. Мод із цим ключем більше не надсилатиме бої.'); break;
        case 'privacy': TP.c.privacy.find((x) => x.category === el.dataset.cat).level = el.dataset.level; render(); break;
        case 'avatar': { const a = el.dataset.av; TP.c.profile.avatar = a === 'initials' ? { kind: 'initials', id: null } : { kind: 'builtin', id: Number(a) }; render(); break; }
        case 'save-profile': {
          e.preventDefault();
          const f = el.closest('form'), p = TP.c.profile;
          p.display_name = f.display_name.value.trim() || null; p.bio = f.bio.value;
          p.name = p.display_name || (TP.game() || {}).nickname || null;
          done('Профіль збережено.'); break;
        }
        case 'remove-id': if (needReauth()) break; TP.c.identities = TP.c.identities.filter((x) => x.id !== id); done('Спосіб входу видалено.'); break;
        case 'add-method': if (needReauth()) break; TP.toast('Відкриється вхід через провайдера (у макеті не діє).'); break;
        case 'revoke-session': TP.c.sessions = TP.c.sessions.filter((x) => x.family !== id); done('Сесію завершено.'); break;
        case 'logout': case 'logout-all': if (needReauth()) break; TP.toast(act === 'logout' ? 'Вихід (у макеті не діє).' : 'Усі пристрої буде відключено (у макеті не діє).'); break;
        case 'reauth': TP.reauthModal(); break;
        case 'reauth-ok': TP.flags.reauthAgo = 0; { const m = $('.modal-bg'); if (m) m.remove(); } done('Особу підтверджено. Повторіть дію.'); break;
        case 'link-game': TP.toast('Відкриється вхід через Wargaming (EU) (у макеті не діє).'); break;
        case 'detail': TP.toast('Відкриє наявну сторінку деталей бою #/battle/… (у макеті не діє).'); break;
        default: if (TP.onAct) TP.onAct(act, el, e);
      }
    });
    document.addEventListener('submit', (e) => { if (e.target.matches('[data-form="profile"]')) { e.preventDefault(); e.target.querySelector('[data-act="save-profile"]').click(); } });
  };
  TP.html = (el, h) => { el.innerHTML = h; TP.bindSettings(el); };
})();
