// Concept A: Player Dashboard. Statistics first: identity strip, underline tabs, KPI deltas, WN8 chart.
(function () {
  const { $, $$, esc, icon: ic } = TP;
  const app = $('#app');
  const playerCenter = document.body.classList.contains('player-center');
  const VIEWS = [
    ['overview', 'Огляд', 'home'], ['stats', 'Статистика', 'chart'], ['battles', 'Історія боїв', 'list'],
    ['games', 'WG-акаунти', 'tank'], ['settings', 'Налаштування', 'gear'], ['security', 'Безпека', 'shield'],
  ];
  const ui = { range: 30, shown: 25, sort: { key: 'ts', asc: false }, tank: '', result: '', source: '', tsort: { key: 'battles', asc: false } };
  const view = () => (VIEWS.find((v) => v[0] === location.hash.replace('#/', ''))?.[0]) || 'overview';

  const KPI = [
    ['battles', 'Бої', (k) => TP.n0(k.battles), 'battles', 0, ''], ['target', 'Вінрейт', (k) => TP.pct(k.wr), 'wr', 1, ' п.п.'],
    ['flame', 'Сер. шкода', (k) => TP.n0(k.dmg), 'dmg', 0, ''], ['cross', 'Фраги / бій', (k) => TP.n2(k.frags), 'frags', 2, ''],
    ['eye', 'Засвіти / бій', (k) => TP.n2(k.spots), 'spots', 2, ''], ['heart', 'Виживання', (k) => TP.pct(k.surv), 'surv', 1, ' п.п.'],
    ...(playerCenter ? [['chart', 'WN8 за період', (k) => TP.wn8(k.wn8), 'wn8', 0, '']] : []),
    ['star', 'Сер. досвід', (k) => TP.n0(k.xp), 'xp', 0, ''],
  ];
  const kpiGrid = (p, all) => `<div class="kpis">${KPI.map(([i, l, f, key, dg, unit]) => `<div class="kpi"><div class="k">${ic(i)}${l}</div><div class="v">${f(p.cur)}</div>
    <div class="d">${all || !p.prev ? '<span class="faint">за весь записаний час</span>' : TP.delta(p.cur[key], p.prev[key], dg, unit) + ' <span class="faint">до попер. періоду</span>'}</div></div>`).join('')}</div>`;
  const rangeSeg = () => `<div class="seg sm" id="range">${[[7, '7 днів'], [30, '30 днів'], [90, '90 днів']].map(([d, l]) => `<button data-act="range" data-v="${d}" class="${ui.range === d ? 'on' : ''}">${l}</button>`).join('')}</div>`;

  function strip(g) {
    const p = TP.c.profile, games = TP.c.games;
    const sw = games.length > 1 ? `<div class="seg sm gsw" aria-label="Гра">${games.map((x) => `<button data-act="game" data-id="${x.account_id}" class="${x === g ? 'on' : ''}">${esc(x.nickname)}${x.is_primary ? ' ★' : ''}</button>`).join('')}</div>` : '';
    return `<section class="strip">
      ${TP.avatar(p, 'md')}
      <div class="s-id"><h1>${esc(TP.profileName())}</h1><p class="muted">${p.bio ? esc(p.bio) : 'Опис не заповнено.'}</p>
        <div class="s-meta muted small"><span>${ic('calendar')}З нами з ${TP.date(p.created_at)}</span>${g ? `<span>${ic('tank')}${esc(g.nickname)} · EU</span>` : ''}</div></div>
      <div class="s-side">${sw}${g ? `<div class="s-tags">${TP.trackTag(g)}${TP.bsTag(g)}</div>` : ''}</div></section>`;
  }
  const subnav = () => `<nav class="subnav" aria-label="Розділи профілю">${VIEWS.map(([k, l, i]) => `<a href="#/${k}" class="${view() === k ? 'on' : ''}" ${view() === k ? 'aria-current="page"' : ''}>${ic(i)}<span>${l}</span></a>`).join('')}</nav>`;

  function banners(g) {
    if (!g) return '';
    let b = '';
    if (g.tracking === 'paused') b += `<div class="banner">${ic('pause')}<div><b>Збір на паузі.</b> ${TP.collectNote(g)}</div><button class="btn sm" data-act="resume" data-id="${g.account_id}">${ic('play')}Відновити збір</button></div>`;
    if (g.tracking === 'starting') b += `<div class="banner">${ic('clock')}<div><b>Збір запускається.</b> ${TP.collectNote(g)}</div></div>`;
    if (!g.tokens.length && g.tracking !== 'starting' && (!playerCenter || view() === 'overview')) b += `<div class="banner">${ic('puzzle')}<div><b>BattleSync без ключа.</b> Без ключа деталі боїв (карта, таймлайн) не надходять. Статистика через Wargaming API збирається й так.</div><a class="btn sm" href="#/games">Створити ключ</a></div>`;
    if (TP.flags.reauth) b += `<div class="banner">${ic('lock')}<div><b>Потрібне повторне підтвердження.</b> Для чутливих дій підтвердьте особу, виходити з профілю не потрібно.</div><button class="btn sm gold" data-act="reauth">Підтвердити</button></div>`;
    return b ? `<div class="banners">${b}</div>` : '';
  }

  function recentRows(st, n) {
    return TP.rowsFor(st).slice(0, n).map((b) => `<a class="rb" href="#/battles"><span class="rb-t muted">${TP.dshort(b.ts)} ${TP.time(b.ts)}</span>${TP.tank(b.tank_id)}<span class="rb-r">${TP.result(b)}</span><span class="num"><span class="sr-only">Шкода </span>${TP.n0(b.damage)}</span>${TP.wn8(b.wn8, 'sm')}</a>`).join('');
  }

  function dailyBattles(st) {
    const from = Math.floor(window.SYN.now / 86400) * 86400 - (ui.range - 1) * 86400;
    const counts = new Map(st.daily.map((day) => [day.day, day.battles]));
    const days = Array.from({ length: ui.range }, (_, i) => {
      const day = from + i * 86400;
      return { day, count: counts.get(day) ?? 0 };
    });
    const maximum = Math.max(...days.map(({ count }) => count), 1);
    return `<section class="panel daily"><div class="sec-h"><h2>Бої за день</h2></div>
      <div class="daily-bars" role="img" aria-label="${days.map(({ day, count }) => `${TP.dshort(day)}: ${count}`).join(', ')}">
        ${days.map(({ day, count }) => `<i style="height:${100 * count / maximum}%" title="${TP.dshort(day)}: ${count}"></i>`).join('')}
      </div>
      <div class="daily-axis muted small"><span>${TP.dshort(from)}</span><span>${TP.dshort(window.SYN.now)}</span></div></section>`;
  }

  function overview(g, st) {
    const p = st.periods[ui.range];
    const next = TP.nextBand(st.recent.wn8);
    return `<div class="grid-o">
      <section class="panel hero"><div class="hero-ring">${TP.ring(st.recent.wn8, 'Recent WN8')}</div>
        <div class="hero-txt"><div class="eyebrow">${playerCenter ? 'Останні 100 боїв' : 'Recent WN8 · останні 100 боїв'}</div>
          ${playerCenter ? '' : `<h2>${TP.band(st.recent.wn8)?.label || 'Недостатньо даних'}</h2>`}
          ${next ? `<div class="bar" style="--c:${TP.accent(st.recent.wn8)}"><i style="width:${(next.progress * 100).toFixed(0)}%"></i></div><p class="muted small">до «${next.label}» ще ${TP.n0(next.toNext)}</p>` : ''}
          <div class="life"><div><span>WN8 за весь час (WG)</span><b>${TP.wn8(st.lifetime.wn8)}</b></div><div><span>Бої (WG)</span><b>${TP.n0(st.lifetime.battles)}</b></div><div><span>Вінрейт (WG)</span><b>${TP.pct(st.lifetime.wr)}</b></div></div>
          <p class="faint small">Recent WN8 і показники нижче — з історії, яку записав TankPulse (${TP.n0(st.recorded.battles)} боїв з ${TP.date(g.baseline_at)}). «Весь час» — публічні дані Wargaming, як на сторінці «Загальна статистика».</p></div></section>
      <section class="panel kpi-panel"><div class="sec-h"><h2>Динаміка показників</h2>${rangeSeg()}</div>${kpiGrid(p)}</section></div>
      <section class="panel"><div class="sec-h"><h2>WN8 у часі</h2><span class="muted small">${ui.range} днів</span></div>${TP.chart(g, ui.range, playerCenter ? { h: 164 } : {})}</section>${playerCenter ? dailyBattles(st) : ''}
      <div class="two">
        <section class="panel"><div class="sec-h"><h2>Останні бої</h2><a href="#/battles" class="link-b">Уся історія ${ic('next')}</a></div>
          <div class="rb-list">${playerCenter ? '<div class="rb rb-head" aria-hidden="true"><span>Дата</span><span>Танк</span><span>Результат</span><span>Шкода</span><span>WN8</span></div>' : ''}${recentRows(st, 8) || TP.empty('list', 'Боїв немає', 'За вибраними умовами боїв не знайдено.')}</div></section>
        <div class="stack">
          <section class="panel"><div class="sec-h"><h2>Найчастіші танки</h2><a href="#/stats" class="link-b">Усі ${ic('next')}</a></div>
            <div class="tl">${st.tanks.slice(0, 6).map((t) => `<div class="tl-r">${TP.tank(t.tank_id)}<span class="muted small num">${TP.n0(t.battles)} боїв</span>${TP.wn8(t.wn8, 'sm')}</div>`).join('')}</div></section>
          <section class="panel status"><div class="sec-h"><h2>Збір статистики</h2></div>
            <div class="st-r">${TP.trackTag(g)}<span class="muted small">${TP.collectNote(g)}</span></div>
            <div class="st-r">${TP.bsTag(g)}<span class="muted small">${TP.bsNote(g)}</span></div>
            <a class="btn sm" href="#/games">Керувати акаунтами</a></section></div></div>`;
  }

  function stats(g, st) {
    const p = ui.range === 'all' ? st.periods.all : st.periods[ui.range];
    const rows = st.tanks.slice().sort((a, b) => (ui.tsort.asc ? 1 : -1) * ((a[ui.tsort.key] ?? 0) - (b[ui.tsort.key] ?? 0)));
    const col = (k, l, cls = '') => `<th class="${cls} sort ${ui.tsort.key === k ? 'sorted' : ''}" data-act="tsort" data-k="${k}">${l}${ui.tsort.key === k ? (ui.tsort.asc ? ' ▲' : ' ▼') : ''}</th>`;
    const sel = ui.tank ? st.tanks.find((t) => String(t.tank_id) === ui.tank) : null;
    return `<section class="panel"><div class="sec-h"><h2>Показники</h2><div class="filters">${rangeSeg()}
      <label class="sel-w"><span class="muted small">Танк</span><select class="sel" id="tank-f"><option value="">Усі танки</option>${st.tanks.map((t) => `<option value="${t.tank_id}" ${String(t.tank_id) === ui.tank ? 'selected' : ''}>${esc(TP.tankName(t.tank_id))}</option>`).join('')}</select></label></div></div>
      ${sel ? `<div class="sel-tank"><div>${TP.tank(sel.tank_id)} <span class="muted small">за весь записаний час</span></div><div class="kpis k4"><div class="kpi"><div class="k">Бої</div><div class="v">${TP.n0(sel.battles)}</div></div><div class="kpi"><div class="k">WN8</div><div class="v">${TP.wn8(sel.wn8)}</div></div><div class="kpi"><div class="k">Вінрейт</div><div class="v">${TP.pct((100 * sel.wins) / sel.battles)}</div></div><div class="kpi"><div class="k">Сер. шкода</div><div class="v">${TP.n0(sel.damage / sel.battles)}</div></div></div><button class="btn sm ghost" data-act="tank-clear">Скинути фільтр танка</button></div>` : kpiGrid(p, false)}</section>
      <section class="panel"><div class="sec-h"><h2>WN8 у часі</h2><span class="muted small">для всіх танків</span></div>${TP.chart(g, ui.range, playerCenter ? { h: 164 } : {})}</section>${playerCenter ? dailyBattles(st) : ''}
      <section class="panel"><div class="sec-h"><h2>По танках <span class="count">${rows.length}</span></h2><span class="muted small">натисніть на заголовок, щоб відсортувати</span></div>
        <div class="tw"><table><thead><tr><th>Танк</th>${col('battles', 'Бої', 'num')}${col('wn8', 'WN8', 'num')}${col('wr', 'Вінрейт', 'num')}${col('dmg', 'Шкода', 'num')}${col('frags_pb', 'Фраги', 'num')}${col('surv', 'Вижив.', 'num')}</tr></thead><tbody>
        ${rows.map((t) => `<tr class="${String(t.tank_id) === ui.tank ? 'me' : ''}"><td>${TP.tank(t.tank_id)}</td><td class="num">${TP.n0(t.battles)}</td><td class="num">${TP.wn8(t.wn8, 'sm')}</td><td class="num">${TP.pct((100 * t.wins) / t.battles)}</td><td class="num">${TP.n0(t.damage / t.battles)}</td><td class="num">${TP.n2(t.frags / t.battles)}</td><td class="num">${TP.pct((100 * t.survived) / t.battles)}</td></tr>`).join('')}</tbody></table></div></section>`;
  }

  function battles(g, st) {
    let rows = TP.rowsFor(st).filter((b) => (!ui.tank || String(b.tank_id) === ui.tank) && (!ui.result || (ui.result === 'win' ? b.wins > 0 && b.battles === 1 : b.losses > 0 && b.battles === 1)) && (!ui.source || b.source === ui.source));
    const { key, asc } = ui.sort;
    rows = rows.slice().sort((a, b) => (asc ? 1 : -1) * ((a[key] ?? -1) - (b[key] ?? -1)));
    const shown = rows.slice(0, ui.shown);
    const th = (k, l, cls = '') => `<div class="h ${cls} ${ui.sort.key === k ? 'sorted' : ''}" data-act="bsort" data-k="${k}">${l}${ui.sort.key === k ? (ui.sort.asc ? ' ▲' : ' ▼') : ''}</div>`;
    let lastDay = null;
    const body = shown.map((b) => {
      const d = Math.floor(b.ts / 86400), sep = key === 'ts' && !asc && d !== lastDay ? `<div class="daysep">${TP.dwd(b.ts)}</div>` : ''; lastDay = d;
      return `${sep}<div class="brow"><div class="c-t">${TP.time(b.ts)}</div><div class="c-k">${TP.tank(b.tank_id)}</div><div class="c-r">${TP.result(b)}</div><div class="c-d num"><span class="l">Шкода</span>${TP.n0(b.damage)}</div><div class="c-f num"><span class="l">Фраги</span>${b.frags}</div><div class="c-s num"><span class="l">Засвіти</span>${b.spotted}</div><div class="c-x num"><span class="l">Досвід</span>${TP.n0(b.xp)}</div><div class="c-w num">${TP.wn8(b.wn8, 'sm')}</div><div class="c-src">${TP.src(b)}</div><div class="c-det">${TP.detail(b)}</div></div>`;
    }).join('');
    return `<section class="panel"><div class="sec-h"><h2>Історія боїв</h2><span class="muted small">завантажено ${TP.rowsFor(st).length}, показано ${shown.length}</span></div>
      <div class="filters f-row"><label class="sel-w"><span class="muted small">Танк</span><select class="sel" id="tank-f"><option value="">Усі танки</option>${st.tanks.map((t) => `<option value="${t.tank_id}" ${String(t.tank_id) === ui.tank ? 'selected' : ''}>${esc(TP.tankName(t.tank_id))}</option>`).join('')}</select></label>
        <div class="seg sm">${[['', 'Усі'], ['win', 'Перемоги'], ['loss', 'Поразки']].map(([v, l]) => `<button data-act="result" data-v="${v}" class="${ui.result === v ? 'on' : ''}">${l}</button>`).join('')}</div>
        <div class="seg sm">${[['', 'Усі джерела'], ['api', 'WG API'], ['mod', 'BattleSync']].map(([v, l]) => `<button data-act="source" data-v="${v}" class="${ui.source === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <p class="faint small hint">Сервер фільтрує лише за танком. Результат, джерело й сортування діють у межах уже завантажених боїв.</p>
      ${shown.length ? `<div class="blist"><div class="bhead">${th('ts', 'Час')}<div class="h">Танк</div><div class="h">Результат</div>${th('damage', 'Шкода', 'num')}${th('frags', 'Фраги', 'num')}${th('spotted', 'Засвіти', 'num')}${th('xp', 'Досвід', 'num')}${th('wn8', 'WN8', 'num')}<div class="h">Джерело</div><div class="h">Деталі</div></div>${body}</div>
      ${shown.length < rows.length ? `<div class="more"><button class="btn" data-act="more">Показати ще</button></div>` : '<p class="faint small more">Це всі завантажені бої.</p>'}`
        : TP.empty('search', 'Боїв за цими умовами немає', 'Змініть або скиньте фільтри.', '<button class="btn" data-act="reset-f">Скинути фільтри</button>')}</section>`;
  }

  function wrapStats(fn) {
    return (g) => {
      if (!g) return `<section class="panel">${TP.noGames()}</section>`;
      const st = TP.stats(g);
      if (!st) return `<section class="panel">${TP.noHistory(g)}</section>`;
      return fn(g, st);
    };
  }
  const settings = () => `<div class="two"><section class="panel"><div class="sec-h"><h2>Профіль</h2></div>${TP.settingsForm()}</section>
    <section class="panel"><div class="sec-h"><h2>Приватність</h2></div>${TP.privacyRows(TP.c)}${TP.privacyNote()}</section></div>`;
  const games = () => `<div class="sec-h plain"><h2>WG-акаунти <span class="count">${TP.c.games.length}/2</span></h2></div><div class="gg">${TP.gamesSection()}</div>
    <p class="faint small">Прив’язка підтверджується входом через Wargaming. Від’єднання зупиняє збір і ховає історію до повторної прив’язки.</p>`;
  const security = () => `<div class="two"><div class="stack"><section class="panel"><div class="sec-h"><h2>Повторна автентифікація</h2></div>${TP.reauthCard()}</section>
    <section class="panel"><div class="sec-h"><h2>Способи входу</h2></div>${TP.identities()}</section></div>
    <section class="panel"><div class="sec-h"><h2>Сесії</h2></div>${TP.sessions()}</section></div>`;

  function render() {
    const g = TP.game(), v = view();
    $('#me-chip').innerHTML = `${TP.avatar(TP.c.profile, 'xs')}<span>${esc(TP.profileName())}</span>`;
    let body;
    if (TP.flags.loading) body = TP.loadingPage();
    else if (TP.flags.error && ['overview', 'stats', 'battles'].includes(v)) body = TP.errorBox();
    else body = { overview: wrapStats(overview), stats: wrapStats(stats), battles: wrapStats(battles), games, settings, security }[v](g);
    TP.html(app, `${strip(g)}${subnav()}${TP.flags.loading ? '' : banners(g)}<div class="content">${body}</div>`);
    const tf = $('#tank-f'); if (tf) tf.addEventListener('change', (e) => { ui.tank = e.target.value; ui.shown = 25; render(); });
  }
  TP.onAct = (act, el) => {
    const v = el.dataset.v;
    if (act === 'range') ui.range = Number(v);
    else if (act === 'game') TP.activeId = Number(el.dataset.id);
    else if (act === 'result') { ui.result = v; ui.shown = 25; } else if (act === 'source') { ui.source = v; ui.shown = 25; }
    else if (act === 'more') ui.shown += 25;
    else if (act === 'reset-f') { ui.tank = ''; ui.result = ''; ui.source = ''; if (TP.flags.filterEmpty) { TP.flags.filterEmpty = false; } }
    else if (act === 'tank-clear') ui.tank = '';
    else if (act === 'bsort') ui.sort = { key: el.dataset.k, asc: ui.sort.key === el.dataset.k ? !ui.sort.asc : false };
    else if (act === 'tsort') ui.tsort = { key: el.dataset.k, asc: ui.tsort.key === el.dataset.k ? !ui.tsort.asc : false };
    else return;
    render();
  };
  // derived sort keys of the tank table
  TP.stats = ((orig) => (g) => { const s = orig(g); if (s && !s._d) { s.tanks.forEach((t) => { t.wr = (100 * t.wins) / t.battles; t.dmg = t.damage / t.battles; t.frags_pb = t.frags / t.battles; t.surv = (100 * t.survived) / t.battles; }); s._d = 1; } return s; })(TP.stats);
  if (playerCenter) TP.bar('d', 'TankPulse Player Center');
  else TP.bar('a', 'Player Dashboard · статистика й динаміка на першому плані');
  TP.run({ render });
  window.addEventListener('hashchange', render);
  render();
})();
