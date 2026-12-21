// Concept B: Player Hub. Identity first: a persistent player card with WG slots, vertical nav, card-based content.
(function () {
  const { $, esc, icon: ic } = TP;
  const app = $('#app');
  const VIEWS = [
    ['overview', 'Огляд', 'home'], ['stats', 'Статистика', 'chart'], ['battles', 'Історія боїв', 'list'],
    ['games', 'WG-акаунти', 'tank'], ['settings', 'Налаштування', 'gear'], ['security', 'Безпека', 'shield'],
  ];
  const ui = { range: 30, shown: 20, result: '', tank: '' };
  const view = () => (VIEWS.find((v) => v[0] === location.hash.replace('#/', ''))?.[0]) || 'overview';

  // ---------------------------------------------------------------- left rail
  function slotMini(g) {
    const st = TP.stats(g), on = g === TP.game();
    return `<button class="slot ${on ? 'on' : ''}" data-act="game" data-id="${g.account_id}" aria-pressed="${on}">
      <span class="sl-top"><b>${esc(g.nickname)}</b>${g.is_primary ? '<i class="star" title="Основний">★</i>' : ''}</span>
      <span class="sl-bot">${st ? TP.wn8(st.recent.wn8, 'sm') : '<span class="wn8 none sm">—</span>'}<span class="sl-s ${g.tracking}"><i class="dot-s"></i>${TP.TRACK[g.tracking][1]}</span></span></button>`;
  }
  function rail(g) {
    const p = TP.c.profile, st = TP.stats(g);
    const accent = st ? TP.accent(st.recent.wn8) : '#3a4250';
    const slots = TP.c.games.map(slotMini).join('');
    const free = TP.c.games.length < 2 ? `<a class="slot add" href="#/games">${ic('plus')}<span>${TP.c.games.length ? 'Додати другий акаунт' : 'Прив’язати WG-акаунт'}</span></a>` : '';
    return `<aside class="rail">
      <section class="pcard" style="--c:${accent}">
        <div class="pc-ava">${TP.avatar(p, 'lg')}</div>
        <h1>${esc(TP.profileName())}</h1>
        <p class="pc-bio">${p.bio ? esc(p.bio) : '<span class="faint">Опис не заповнено</span>'}</p>
        <div class="pc-meta"><span>${ic('calendar')}З нами з ${TP.date(p.created_at)}</span>${g ? `<span>${ic('tank')}Основний: ${esc((TP.c.games.find((x) => x.is_primary) || g).nickname)}</span>` : ''}</div>
        <div class="slots" aria-label="WG-акаунти">${slots}${free}</div>
      </section>
      <nav class="vnav" aria-label="Розділи профілю">${VIEWS.map(([k, l, i]) => `<a href="#/${k}" class="${view() === k ? 'on' : ''}">${ic(i)}<span>${l}</span></a>`).join('')}</nav></aside>`;
  }

  // ---------------------------------------------------------------- content
  function banners(g) {
    if (!g) return '';
    let b = '';
    if (g.tracking === 'paused') b += `<div class="banner">${ic('pause')}<div><b>Збір на паузі.</b> ${TP.collectNote(g)}</div><button class="btn sm" data-act="resume" data-id="${g.account_id}">Відновити</button></div>`;
    if (g.tracking === 'starting') b += `<div class="banner">${ic('clock')}<div><b>Збір запускається.</b> ${TP.collectNote(g)}</div></div>`;
    if (!g.tokens.length && g.tracking !== 'starting') b += `<div class="banner">${ic('puzzle')}<div><b>BattleSync без ключа.</b> Деталі боїв з мода не надходять, статистика через Wargaming API збирається.</div><a class="btn sm" href="#/games">Створити ключ</a></div>`;
    if (TP.flags.reauth) b += `<div class="banner">${ic('lock')}<div><b>Потрібне повторне підтвердження</b> для чутливих дій.</div><button class="btn sm gold" data-act="reauth">Підтвердити</button></div>`;
    return b ? `<div class="banners">${b}</div>` : '';
  }
  const head = (t, sub, extra = '') => `<div class="ph"><div><h2>${t}</h2>${sub ? `<p class="muted small">${sub}</p>` : ''}</div>${extra}</div>`;
  const rangeSeg = () => `<div class="seg sm">${[[7, '7 днів'], [30, '30 днів'], [90, '90 днів']].map(([d, l]) => `<button data-act="range" data-v="${d}" class="${ui.range === d ? 'on' : ''}">${l}</button>`).join('')}</div>`;

  function accountCard(g) {
    const st = TP.stats(g), on = g === TP.game();
    const k = st ? st.periods[30].cur : null;
    return `<article class="acard ${on ? 'on' : ''}" style="--c:${st ? TP.accent(st.recent.wn8) : '#3a4250'}">
      <header><div class="g-id">${TP.avatar({ name: g.nickname, avatar: { kind: 'initials' } }, 'md')}<div><b>${esc(g.nickname)}</b><span class="muted small">EU · слот ${g.slot} ${g.is_primary ? '· основний' : ''}</span></div></div>
        ${st ? TP.ring(st.recent.wn8, 'Recent', 96) : ''}</header>
      ${st ? `<div class="mini"><div><span>Бої (30 дн)</span><b>${TP.n0(k.battles)}</b></div><div><span>Вінрейт</span><b>${TP.pct(k.wr)}</b></div><div><span>Сер. шкода</span><b>${TP.n0(k.dmg)}</b></div></div>` : '<p class="muted small">Історії ще немає.</p>'}
      <div class="g-status">${TP.trackTag(g)}${TP.bsTag(g)}</div>
      <p class="muted small">Останнє оновлення: ${g.last_battle_time ? 'бій у WG ' + TP.ago(g.last_battle_time) : 'очікуємо перший знімок'}.</p>
      <div class="g-actions">${on ? '<span class="tag gold">Показано зараз</span>' : `<button class="btn sm" data-act="game" data-id="${g.account_id}">Показати цей акаунт</button>`}<a class="btn sm ghost" href="#/games">Керувати</a></div></article>`;
  }
  function overview(g, st) {
    const p = st.periods[ui.range];
    const stat = (l, v, d) => `<div class="chip-s"><span>${l}</span><b>${v}</b>${d || ''}</div>`;
    return `<section class="blk">${head('Мої акаунти', 'Оберіть гру, дані якої показано в профілі.')}<div class="acards">${TP.c.games.map(accountCard).join('')}</div></section>
      <section class="blk">${head(`Показники · ${esc(g.nickname)}`, 'З історії, яку записав TankPulse.', rangeSeg())}
        <div class="chips-s">${stat('Recent WN8 (100 боїв)', TP.wn8(st.recent.wn8, 'lg'))}${stat('Бої', TP.n0(p.cur.battles), TP.delta(p.cur.battles, p.prev.battles))}${stat('Вінрейт', TP.pct(p.cur.wr), TP.delta(p.cur.wr, p.prev.wr, 1, ' п.п.'))}${stat('Сер. шкода', TP.n0(p.cur.dmg), TP.delta(p.cur.dmg, p.prev.dmg))}${stat('Фраги / бій', TP.n2(p.cur.frags))}${stat('Виживання', TP.pct(p.cur.surv))}</div>
        <div class="chart-card">${TP.chart(g, ui.range, { h: 240 })}</div></section>
      <section class="blk">${head('Останні бої', null, '<a class="link-b" href="#/battles">Уся історія ' + ic('next') + '</a>')}<div class="feed">${TP.rowsFor(st).slice(0, 6).map(feedRow).join('')}</div></section>`;
  }
  const feedRow = (b) => `<div class="fr ${b.battles > 1 ? 'multi' : b.wins ? 'win' : 'loss'}"><div class="fr-main">${TP.tank(b.tank_id)}<span class="muted small">${TP.dshort(b.ts)}, ${TP.time(b.ts)}</span></div><div class="fr-res">${TP.result(b)}</div>
    <div class="fr-n"><span>${TP.n0(b.damage)}<i>шкода</i></span><span>${b.frags}<i>фраги</i></span><span>${TP.n0(b.xp)}<i>досвід</i></span></div><div class="fr-w">${TP.wn8(b.wn8, 'sm')}</div><div class="fr-s">${TP.src(b)}${TP.detail(b)}</div></div>`;

  function stats(g, st) {
    const p = st.periods[ui.range];
    const tiles = st.tanks.map((t) => `<article class="tile"><header>${TP.tank(t.tank_id)}${TP.wn8(t.wn8, 'sm')}</header><div class="tn-row"><div><span>Бої</span><b>${TP.n0(t.battles)}</b></div><div><span>Вінрейт</span><b>${TP.pct((100 * t.wins) / t.battles)}</b></div><div><span>Шкода</span><b>${TP.n0(t.damage / t.battles)}</b></div></div></article>`).join('');
    return `<section class="blk">${head('Статистика', `${esc(g.nickname)} · записано ${TP.n0(st.recorded.battles)} боїв`, rangeSeg())}
      <div class="chips-s">${[['Recent WN8', TP.wn8(st.recent.wn8, 'lg')], ['WN8 за період', TP.wn8(p.cur.wn8, 'lg')], ['Бої', TP.n0(p.cur.battles)], ['Вінрейт', TP.pct(p.cur.wr)], ['Сер. шкода', TP.n0(p.cur.dmg)], ['Фраги / бій', TP.n2(p.cur.frags)], ['Засвіти / бій', TP.n2(p.cur.spots)], ['Сер. досвід', TP.n0(p.cur.xp)]].map(([l, v]) => `<div class="chip-s"><span>${l}</span><b>${v}</b></div>`).join('')}</div>
      <div class="chart-card">${TP.chart(g, ui.range, { h: 260 })}</div></section>
      <section class="blk">${head('Танки', 'За весь записаний час. Сортування за кількістю боїв.')}<div class="tiles">${tiles}</div></section>`;
  }

  function battles(g, st) {
    let rows = TP.rowsFor(st).filter((b) => (!ui.tank || String(b.tank_id) === ui.tank) && (!ui.result || (b.battles === 1 && (ui.result === 'win' ? b.wins : b.losses))));
    const shown = rows.slice(0, ui.shown);
    let last = null;
    const list = shown.map((b) => { const d = Math.floor(b.ts / 86400); const s = d !== last ? `<h3 class="dayh">${TP.dwd(b.ts)}</h3>` : ''; last = d; return s + feedRow(b); }).join('');
    return `<section class="blk">${head('Історія боїв', `${esc(g.nickname)} · завантажено ${TP.rowsFor(st).length}`)}
      <div class="filt"><select class="sel" id="tank-f"><option value="">Усі танки</option>${st.tanks.map((t) => `<option value="${t.tank_id}" ${String(t.tank_id) === ui.tank ? 'selected' : ''}>${esc(TP.tankName(t.tank_id))}</option>`).join('')}</select>
        <div class="seg sm">${[['', 'Усі'], ['win', 'Перемоги'], ['loss', 'Поразки']].map(([v, l]) => `<button data-act="result" data-v="${v}" class="${ui.result === v ? 'on' : ''}">${l}</button>`).join('')}</div>
        <span class="faint small">Сервер фільтрує лише за танком; результат діє у завантажених боях.</span></div>
      ${shown.length ? `<div class="feed">${list}</div>${shown.length < rows.length ? '<div class="more"><button class="btn" data-act="more">Показати ще</button></div>' : ''}` : TP.empty('search', 'Боїв за цими умовами немає', 'Змініть або скиньте фільтри.', '<button class="btn" data-act="reset-f">Скинути фільтри</button>')}</section>`;
  }

  const wrap = (fn) => (g) => {
    if (!g) return `<section class="blk">${TP.noGames()}</section>`;
    const st = TP.stats(g);
    return st ? fn(g, st) : `<section class="blk">${TP.noHistory(g)}</section>`;
  };
  const games = () => `<section class="blk">${head('WG-акаунти', 'До двох акаунтів, один основний. Ліміт спільний для всіх регіонів.')}<div class="gg">${TP.gamesSection()}</div></section>`;
  const settings = () => `<section class="blk">${head('Профіль', 'Так вас бачите лише ви. Публічних сторінок ще немає.')}<div class="two-s"><div>${TP.settingsForm()}</div>
      <div class="prev">${TP.avatar(TP.c.profile, 'lg')}<b>${esc(TP.profileName())}</b><span class="muted small">${esc(TP.c.profile.bio || '')}</span></div></div></section>
    <section class="blk">${head('Приватність', 'Хто що бачитиме, коли з’являться друзі.')}<div class="privbox">${TP.privacyRows(TP.c)}</div>${TP.privacyNote()}</section>`;
  const security = () => `<section class="blk">${head('Повторна автентифікація')}${TP.reauthCard()}</section>
    <section class="blk">${head('Способи входу')}${TP.identities()}</section><section class="blk">${head('Сесії')}${TP.sessions()}</section>`;

  function render() {
    const g = TP.game(), v = view();
    $('#me-chip').innerHTML = `${TP.avatar(TP.c.profile, 'xs')}<span>${esc(TP.profileName())}</span>`;
    let body;
    if (TP.flags.loading) body = TP.loadingPage();
    else if (TP.flags.error && ['overview', 'stats', 'battles'].includes(v)) body = TP.errorBox();
    else body = { overview: wrap(overview), stats: wrap(stats), battles: wrap(battles), games, settings, security }[v](g);
    TP.html(app, `<div class="hub">${rail(g)}<div class="main-col">${TP.flags.loading ? '' : banners(g)}${body}</div></div>`);
    const tf = $('#tank-f'); if (tf) tf.addEventListener('change', (e) => { ui.tank = e.target.value; ui.shown = 20; render(); });
  }
  TP.onAct = (act, el) => {
    const v = el.dataset.v;
    if (act === 'range') ui.range = Number(v); else if (act === 'game') TP.activeId = Number(el.dataset.id);
    else if (act === 'result') { ui.result = v; ui.shown = 20; } else if (act === 'more') ui.shown += 20;
    else if (act === 'reset-f') { ui.tank = ''; ui.result = ''; TP.flags.filterEmpty = false; } else return;
    render();
  };
  TP.bar('b', 'Player Hub · ідентичність гравця та його WG-акаунти');
  TP.run({ render });
  window.addEventListener('hashchange', render);
  render();
})();
