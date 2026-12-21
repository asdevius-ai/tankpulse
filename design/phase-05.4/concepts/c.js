// Concept C: Analytics Pro. Compact and dense: grouped sidebar, one filter bar, KPI strip with sparklines, tables.
(function () {
  const { $, esc, icon: ic } = TP;
  const app = $('#app');
  const GROUPS = [
    ['Аналітика', [['overview', 'Огляд', 'home'], ['stats', 'Статистика', 'chart'], ['battles', 'Історія боїв', 'list']]],
    ['Обліковий запис', [['games', 'WG-акаунти', 'tank'], ['settings', 'Налаштування', 'gear'], ['security', 'Безпека', 'shield']]],
  ];
  const ALL = GROUPS.flatMap((g) => g[1]);
  const ui = { range: 30, tank: '', result: '', source: '', shown: 40, sort: { key: 'ts', asc: false }, tsort: { key: 'battles', asc: false }, open: null };
  const view = () => (ALL.find((v) => v[0] === location.hash.replace('#/', ''))?.[0]) || 'overview';
  const tier = (id) => (window.SYN.tankMeta[id] || {}).t || 0;

  function side(g) {
    const p = TP.c.profile;
    return `<aside class="side"><div class="s-user">${TP.avatar(p, 'sm')}<div><b>${esc(TP.profileName())}</b><span class="muted small">${TP.c.games.length}/2 WG-акаунти</span></div></div>
      ${GROUPS.map(([t, items]) => `<nav aria-label="${t}"><h6>${t}</h6>${items.map(([k, l, i]) => `<a href="#/${k}" class="${view() === k ? 'on' : ''}" title="${l}">${ic(i)}<span>${l}</span></a>`).join('')}</nav>`).join('')}</aside>`;
  }

  function ctxbar(g, v) {
    const games = TP.c.games;
    const sw = games.length > 1 ? `<div class="seg sm">${games.map((x) => `<button data-act="game" data-id="${x.account_id}" class="${x === g ? 'on' : ''}">${esc(x.nickname)}</button>`).join('')}</div>` : g ? `<b>${esc(g.nickname)}</b>` : '<span class="muted">Немає WG-акаунта</span>';
    const filters = g && TP.stats(g) && ['overview', 'stats', 'battles'].includes(v) ? `<div class="fbar">
      ${v !== 'battles' ? `<div class="seg sm">${[[7, '7д'], [30, '30д'], [90, '90д']].map(([d, l]) => `<button data-act="range" data-v="${d}" class="${ui.range === d ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}
      <select class="sel" id="tank-f" aria-label="Танк"><option value="">Усі танки</option>${TP.stats(g).tanks.map((t) => `<option value="${t.tank_id}" ${String(t.tank_id) === ui.tank ? 'selected' : ''}>${esc(TP.tankName(t.tank_id))}</option>`).join('')}</select>
      ${v === 'battles' ? `<div class="seg sm">${[['', 'Усі'], ['win', 'Перемоги'], ['loss', 'Поразки']].map(([k, l]) => `<button data-act="result" data-v="${k}" class="${ui.result === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="seg sm">${[['', 'Усі джерела'], ['api', 'WG API'], ['mod', 'BattleSync']].map(([k, l]) => `<button data-act="source" data-v="${k}" class="${ui.source === k ? 'on' : ''}">${l}</button>`).join('')}</div>` : ''}
      ${ui.tank || ui.result || ui.source ? '<button class="btn sm ghost" data-act="reset-f">Скинути</button>' : ''}</div>` : '';
    return `<div class="ctx"><div class="ctx-l">${sw}${g ? `<span class="ctx-t">${TP.trackTag(g)}${TP.bsTag(g)}</span>` : ''}</div>${filters}</div>`;
  }
  function banners(g) {
    if (!g) return '';
    let b = '';
    if (g.tracking === 'paused') b += `<div class="banner">${ic('pause')}<div><b>Збір на паузі.</b> ${TP.collectNote(g)}</div><button class="btn sm" data-act="resume" data-id="${g.account_id}">Відновити</button></div>`;
    if (g.tracking === 'starting') b += `<div class="banner">${ic('clock')}<div><b>Збір запускається.</b> ${TP.collectNote(g)}</div></div>`;
    if (!g.tokens.length && g.tracking !== 'starting') b += `<div class="banner">${ic('puzzle')}<div><b>BattleSync без ключа.</b> Деталі боїв з мода не надходять; статистика через Wargaming API збирається.</div><a class="btn sm" href="#/games">Створити ключ</a></div>`;
    if (TP.flags.reauth) b += `<div class="banner">${ic('lock')}<div><b>Потрібне повторне підтвердження</b> для чутливих дій.</div><button class="btn sm gold" data-act="reauth">Підтвердити</button></div>`;
    return b ? `<div class="banners">${b}</div>` : '';
  }

  // KPI strip: value, delta against the previous period, sparkline of the daily series
  function strip(g, st) {
    const p = st.periods[ui.range], from = window.SYN.now - ui.range * 86400;
    const d = st.daily.filter((x) => x.day >= from);
    const cells = [
      ['Recent WN8 · 100 боїв', TP.wn8(st.recent.wn8, 'sm'), '', TP.spark(st.rolling.filter((r) => r.ts >= from).map((r) => r.wn8), 80, 22, TP.accent(st.recent.wn8))],
      ['WN8 за період', TP.wn8(p.cur.wn8, 'sm'), TP.delta(p.cur.wn8, p.prev.wn8), TP.spark(d.map((x) => x.wn8), 80, 22)],
      ['Бої', TP.n0(p.cur.battles), TP.delta(p.cur.battles, p.prev.battles), TP.spark(d.map((x) => x.battles), 80, 22)],
      ['Вінрейт', TP.pct(p.cur.wr), TP.delta(p.cur.wr, p.prev.wr, 1, ' п.п.'), TP.spark(d.map((x) => x.wr), 80, 22)],
      ['Сер. шкода', TP.n0(p.cur.dmg), TP.delta(p.cur.dmg, p.prev.dmg), TP.spark(d.map((x) => x.dmg), 80, 22)],
      ['Фраги / бій', TP.n2(p.cur.frags), TP.delta(p.cur.frags, p.prev.frags, 2), ''],
      ['Засвіти / бій', TP.n2(p.cur.spots), TP.delta(p.cur.spots, p.prev.spots, 2), ''],
      ['Виживання', TP.pct(p.cur.surv), TP.delta(p.cur.surv, p.prev.surv, 1, ' п.п.'), ''],
      ['Сер. досвід', TP.n0(p.cur.xp), TP.delta(p.cur.xp, p.prev.xp), ''],
      ['WG, весь час', TP.wn8(st.lifetime.wn8, 'sm'), `<span class="faint small">${TP.n0(st.lifetime.battles)} боїв</span>`, ''],
    ];
    return `<section class="kstrip" aria-label="Ключові показники">${cells.map(([l, v, dl, sp]) => `<div class="kc"><span class="kl">${l}</span><b class="kv">${v}</b><span class="kd">${dl}</span>${sp}</div>`).join('')}</section>
      <p class="src-note faint small">Джерело: історія, записана TankPulse з ${TP.date(g.baseline_at)} (${TP.n0(st.recorded.battles)} боїв). «WG, весь час» — публічні дані Wargaming. Зміна — порівняно з попередніми ${ui.range} днями.</p>`;
  }
  const dailyBars = (st) => {
    const from = window.SYN.now - ui.range * 86400, d = st.daily.filter((x) => x.day >= from), mx = Math.max(...d.map((x) => x.battles));
    return `<div class="mb">${d.map((x) => `<i style="height:${(100 * x.battles / mx).toFixed(0)}%" title="${TP.dwd(x.day)}: ${x.battles} боїв"></i>`).join('')}</div>`;
  };

  function tanksTable(st, full) {
    const sk = ui.tsort;
    const rows = st.tanks.filter((t) => !ui.tank || String(t.tank_id) === ui.tank).map((t) => ({ ...t, wr: (100 * t.wins) / t.battles, dmg: t.damage / t.battles, fr: t.frags / t.battles, sp: t.spotted / t.battles, sv: (100 * t.survived) / t.battles, xpb: t.xp / t.battles, tier: tier(t.tank_id) }))
      .sort((a, b) => (sk.asc ? 1 : -1) * (a[sk.key] - b[sk.key])).slice(0, full ? 99 : 8);
    const th = (k, l) => `<th class="num sort ${sk.key === k ? 'sorted' : ''}" data-act="tsort" data-k="${k}">${l}${sk.key === k ? (sk.asc ? ' ▲' : ' ▼') : ''}</th>`;
    return `<div class="tw"><table class="dense"><thead><tr><th class="stick">Танк</th>${th('tier', 'Рів')}${th('battles', 'Бої')}${th('wn8', 'WN8')}${th('wr', 'ВР %')}${th('dmg', 'Шкода')}${th('fr', 'Фраги')}${full ? th('sp', 'Засв.') + th('sv', 'Вижив. %') + th('xpb', 'Досвід') + th('last_ts', 'Остання гра') : ''}</tr></thead><tbody>
      ${rows.map((t) => `<tr><td class="stick">${TP.tank(t.tank_id)}</td><td class="num">${t.tier}</td><td class="num">${TP.n0(t.battles)}</td><td class="num"><span class="wbar" style="--c:${TP.accent(t.wn8)};--w:${Math.min(100, t.wn8 / 35)}%"></span>${TP.wn8(t.wn8, 'sm')}</td><td class="num">${TP.n1(t.wr)}</td><td class="num">${TP.n0(t.dmg)}</td><td class="num">${TP.n2(t.fr)}</td>${full ? `<td class="num">${TP.n2(t.sp)}</td><td class="num">${TP.n1(t.sv)}</td><td class="num">${TP.n0(t.xpb)}</td><td class="num muted">${TP.dshort(t.last_ts)}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
  }
  function battlesTable(st, n, interactive) {
    let rows = TP.rowsFor(st).filter((b) => (!ui.tank || String(b.tank_id) === ui.tank) && (!ui.result || (b.battles === 1 && (ui.result === 'win' ? b.wins : b.losses))) && (!ui.source || b.source === ui.source));
    const k = ui.sort;
    if (interactive) rows = rows.slice().sort((a, b) => (k.asc ? 1 : -1) * ((a[k.key] ?? -1) - (b[k.key] ?? -1)));
    const total = rows.length; rows = rows.slice(0, n);
    const th = (key, l, cls = 'num') => `<th class="${cls} ${interactive ? 'sort' : ''} ${k.key === key && interactive ? 'sorted' : ''}" ${interactive ? `data-act="bsort" data-k="${key}"` : ''}>${l}${k.key === key && interactive ? (k.asc ? ' ▲' : ' ▼') : ''}</th>`;
    const body = rows.map((b) => `<tr class="${ui.open === b.id ? 'open' : ''}" data-act="${interactive ? 'row' : 'x'}" data-id="${b.id}"><td class="stick muted">${TP.dshort(b.ts)} ${TP.time(b.ts)}</td><td>${TP.tank(b.tank_id)}</td><td>${TP.result(b)}</td><td class="num">${TP.n0(b.damage)}</td><td class="num">${b.frags}</td><td class="num">${b.spotted}</td>${interactive ? `<td class="num">${b.def}</td><td class="num">${b.survived ? '✓' : '—'}</td>` : ''}<td class="num">${TP.n0(b.xp)}</td><td class="num">${TP.wn8(b.wn8, 'sm')}</td><td>${TP.src(b)}</td>${interactive ? `<td>${TP.detail(b)}</td>` : ''}</tr>${ui.open === b.id && interactive ? `<tr class="xrow"><td colspan="13"><div class="xd"><span><i>Ідентифікатор</i>${b.id}</span><span><i>Час бою</i>${TP.dt(b.ts)}</span><span><i>Боїв у записі</i>${b.battles}</span><span><i>Джерело</i>${b.source === 'mod' ? 'BattleSync' : 'Wargaming API'}</span><span><i>Статус</i>${b.verified ? 'підтверджено' : 'перевіряється'}</span><span><i>Деталі</i>${b.arena ? 'є (карта, таймлайн)' : 'немає'}</span></div></td></tr>` : ''}`).join('');
    return { total, shown: rows.length, html: `<div class="tw"><table class="dense"><thead><tr>${th('ts', 'Час', 'stick')}<th>Танк</th><th>Результат</th>${th('damage', 'Шкода')}${th('frags', 'Фраги')}${th('spotted', 'Засв.')}${interactive ? th('def', 'Захист') + '<th class="num">Вижив.</th>' : ''}${th('xp', 'Досвід')}${th('wn8', 'WN8')}<th>Джерело</th>${interactive ? '<th>Деталі</th>' : ''}</tr></thead><tbody>${body}</tbody></table></div>` };
  }

  const wrap = (fn) => (g) => {
    if (!g) return `<section class="pn">${TP.noGames()}</section>`;
    const st = TP.stats(g);
    return st ? fn(g, st) : `<section class="pn">${TP.noHistory(g)}</section>`;
  };
  const overview = (g, st) => `${strip(g, st)}
    <div class="g2"><section class="pn"><header><h3>WN8 у часі</h3><span class="muted small">${ui.range} днів</span></header>${TP.chart(g, ui.range, { h: 210 })}</section>
      <section class="pn"><header><h3>Бої за день</h3><span class="muted small">${ui.range} днів</span></header>${dailyBars(st)}<p class="faint small">Висота стовпця — кількість боїв за день.</p></section></div>
    <div class="g3"><section class="pn"><header><h3>Танки <span class="count">${st.tanks.length}</span></h3><a class="link-b" href="#/stats">Усі ${ic('next')}</a></header>${tanksTable(st, false)}</section>
      <section class="pn"><header><h3>Останні бої</h3><a class="link-b" href="#/battles">Уся історія ${ic('next')}</a></header>${battlesTable(st, 8, false).html}</section></div>`;
  const stats = (g, st) => `${strip(g, st)}<section class="pn"><header><h3>WN8 у часі</h3><span class="muted small">для всіх танків</span></header>${TP.chart(g, ui.range, { h: 220 })}</section>
    <section class="pn"><header><h3>Танки <span class="count">${st.tanks.length}</span></h3><span class="muted small">сортування за заголовком; за весь записаний час</span></header>${tanksTable(st, true)}</section>`;
  function battles(g, st) {
    const t = battlesTable(st, ui.shown, true);
    return `<section class="pn"><header><h3>Історія боїв</h3><span class="muted small">показано ${t.shown} з ${t.total} завантажених · сервер фільтрує лише за танком, решта діє у завантажених боях</span></header>
      ${t.shown ? t.html + (t.shown < t.total ? `<div class="more"><button class="btn sm" data-act="more">Показати ще 40</button></div>` : '') : TP.empty('search', 'Боїв за цими умовами немає', 'Змініть або скиньте фільтри.', '<button class="btn sm" data-act="reset-f">Скинути фільтри</button>')}</section>`;
  }
  const games = () => `<section class="pn"><header><h3>WG-акаунти <span class="count">${TP.c.games.length}/2</span></h3><span class="muted small">до двох акаунтів, один основний</span></header><div class="gg">${TP.gamesSection()}</div></section>`;
  const settings = () => `<div class="g2"><section class="pn"><header><h3>Профіль</h3></header>${TP.settingsForm()}</section><section class="pn"><header><h3>Приватність</h3></header>${TP.privacyRows(TP.c, true)}${TP.privacyNote()}</section></div>`;
  const security = () => `<div class="g3 eq"><section class="pn"><header><h3>Повторна автентифікація</h3></header>${TP.reauthCard()}</section><section class="pn"><header><h3>Способи входу</h3></header>${TP.identities()}</section><section class="pn"><header><h3>Сесії</h3></header>${TP.sessions()}</section></div>`;

  function render() {
    const g = TP.game(), v = view();
    $('#me-chip').innerHTML = `${TP.avatar(TP.c.profile, 'xs')}<span>${esc(TP.profileName())}</span>`;
    let body;
    if (TP.flags.loading) body = TP.loadingPage();
    else if (TP.flags.error && ['overview', 'stats', 'battles'].includes(v)) body = TP.errorBox();
    else body = { overview: wrap(overview), stats: wrap(stats), battles: wrap(battles), games, settings, security }[v](g);
    TP.html(app, `<div class="pro">${side(g)}<div class="col">${ctxbar(g, v)}${TP.flags.loading ? '' : banners(g)}${body}</div></div>`);
    const tf = $('#tank-f'); if (tf) tf.addEventListener('change', (e) => { ui.tank = e.target.value; ui.shown = 40; render(); });
  }
  TP.onAct = (act, el) => {
    const v = el.dataset.v;
    if (act === 'range') ui.range = Number(v); else if (act === 'game') { TP.activeId = Number(el.dataset.id); ui.tank = ''; }
    else if (act === 'result') ui.result = v; else if (act === 'source') ui.source = v; else if (act === 'more') ui.shown += 40;
    else if (act === 'reset-f') { ui.tank = ''; ui.result = ''; ui.source = ''; TP.flags.filterEmpty = false; }
    else if (act === 'bsort') ui.sort = { key: el.dataset.k, asc: ui.sort.key === el.dataset.k ? !ui.sort.asc : false };
    else if (act === 'tsort') ui.tsort = { key: el.dataset.k, asc: ui.tsort.key === el.dataset.k ? !ui.tsort.asc : false };
    else if (act === 'row') ui.open = ui.open === el.dataset.id ? null : el.dataset.id; else return;
    render();
  };
  TP.bar('c', 'Analytics Pro · компактно, таблиці й фільтри');
  TP.run({ render });
  window.addEventListener('hashchange', render);
  render();
})();
