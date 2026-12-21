import { call, viewAccount } from './auth.js?v=mxxcz4ba';
import { CONFIG } from './config.js?v=mxxcz4ba';
import { summarize } from './wn8.js?v=mxxcz4ba';
import { esc, fmt0, fmt2, fmtDate, fmtPct, fmtTimeFull, pct, per, tankHtml, wn8Html, wn8Ring } from './ui.js?v=mxxcz4ba';

const SECTIONS = {
  overview: 'Огляд', stats: 'Статистика', battles: 'Історія боїв',
  games: 'WG-акаунти', settings: 'Налаштування', security: 'Безпека',
};
const PRIVACY = {
  profile: 'Профіль', games: 'Ігрові акаунти', stats: 'Статистика', battles: 'Історія боїв',
  battle_details: 'Деталі боїв', friends: 'Друзі', achievements: 'Досягнення', leaderboard: 'Рейтинги',
};
const TRACKING = { collecting: 'Збір увімкнено', starting: 'Збір запускається', paused: 'Збір на паузі', stopped: 'Збір вимкнено' };
const AVATARS = Array.from('✦✧◆◇▲△■□●○✚✜✶✷⬟⬢');
const DAY = 86400;
const chartDate = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const route = (section, game) => `#/me/${section}${game ? '/' + game : ''}`;
const option = (value, label, active) => `<option value="${esc(value)}"${String(active) === String(value) ? ' selected' : ''}>${esc(label)}</option>`;
const api = (path, params, signal) => call('/api/me/' + path + (params ? '?' + new URLSearchParams(params) : ''), { signal });
const save = (path, body) => call('/api/me/' + path, { method: 'PATCH', body, withCsrf: true });

function avatar(profile) {
  const { kind, id } = profile.avatar;
  return `<span class="me-avatar" data-avatar="${kind === 'builtin' ? Number(id) : 0}" aria-hidden="true">${esc(kind === 'builtin' ? AVATARS[id - 1] : profile.initials)}</span>`;
}

function metrics(current, expected, previous, compact = false) {
  const s = summarize(current, expected);
  const p = previous && summarize(previous, expected);
  const values = [
    ['WN8', (r) => r.wn8, (v) => wn8Html(v)],
    ['Бої', (r) => r.battles, fmt0],
    ['Вінрейт', (r) => pct(r.wins, r.battles), fmtPct],
    ['Середня шкода', (r) => per(r.damage, r.battles), fmt0],
    ['Фраги за бій', (r) => per(r.frags, r.battles), fmt2],
    ['Засвіти за бій', (r) => per(r.spotted, r.battles), fmt2],
    ['Виживання', (r) => pct(r.survived, r.battles), fmtPct],
    ['Середній досвід', (r) => per(r.xp, r.battles), fmt0],
  ];
  return `<dl class="me-metrics${compact ? ' me-metrics-compact' : ''}">${(compact ? values.slice(0, 3) : values).map(([label, get, format]) => {
    const v = get(s), before = p ? get(p) : null;
    const change = v == null || before == null ? null : v - before;
    return `<div><dt>${label}</dt><dd>${format(v)}</dd>${change == null ? '' :
      `<small class="muted" title="Зміна до попереднього періоду">${change > 0 ? '+' : ''}${fmt2(change)}</small>`}</div>`;
  }).join('')}</dl>`;
}

function charts(rows, expected, from, to) {
  if (!rows?.length) return '';
  const groups = Map.groupBy(rows, (row) => row.day);
  const series = [...groups].map(([day, tanks]) => ({ day, ...summarize(tanks, expected) }));
  const firstDay = Math.floor(from / DAY) * DAY;
  const lastDay = Math.floor((to - 1) / DAY) * DAY;
  const span = (lastDay - firstDay) / DAY + 1;
  return [
    ['WN8 за день', 'wn8', '#e6bf78'],
    ['Бої за день', 'battles', '#909caf'],
  ].map(([label, key, color]) => {
    const values = series.filter((day) => Number.isFinite(day[key]));
    if (!values.length) return '';
    const max = Math.max(1, ...values.map((day) => day[key]));
    return `<section class="me-panel"><h2>${label}</h2><svg class="me-chart" viewBox="0 0 ${span} 100" preserveAspectRatio="none" role="img"
      aria-label="${esc(values.map((d) => `${chartDate.format(d.day * 1000)}: ${fmt0(d[key])}`).join(', '))}">
      ${values.map((d) => {
        const height = 100 * d[key] / max;
        return `<rect x="${(d.day - firstDay) / DAY}" y="${100 - height}" width=".75" height="${height}" fill="${color}">
          <title>${chartDate.format(d.day * 1000)} · ${fmt0(d[key])}</title></rect>`;
      }).join('')}</svg>
      <div class="me-chart-axis muted"><span>${chartDate.format(firstDay * 1000)}</span><span>${chartDate.format(lastDay * 1000)}</span></div></section>`;
  }).join('');
}

function battleRows(items, state) {
  return items.map((b) => {
    const result = b.battles > 1 ? `${fmt0(b.battles)} боїв разом` : b.wins ? 'Перемога' : b.losses ? 'Поразка' : 'Нічия';
    const stats = [['Шкода', b.damage], ['Фраги', b.frags], ['Засвіти', b.spotted], ['Досвід', b.xp]];
    return `<article class="me-battle">
      <div><time>${fmtTimeFull(b.ts)}</time><strong>${tankHtml(state.veh, b.tank_id, false)}</strong></div>
      <div>${result} ${wn8Html(summarize([b], state.ev).wn8)}</div>
      <dl>${stats.map(([label, value]) => `<div><dt>${label}</dt><dd>${fmt0(value)}</dd></div>`).join('')}</dl>
      <div class="muted">${b.source === 'mod' ? 'BattleSync' : 'WG API'}${b.verified ? '' : ' · очікує перевірки'}
      ${b.arena ? `<button type="button" class="me-detail" data-arena="${esc(b.arena)}">Деталі</button>` : ''}</div>
    </article>`;
  }).join('');
}

function bindDetails(container, game, signal) {
  container.querySelectorAll('[data-arena]:not([data-bound])').forEach((button) => {
    button.dataset.bound = '1';
    button.addEventListener('click', async () => {
      button.disabled = true;
      const dialog = document.createElement('dialog');
      dialog.className = 'me-dialog';
      dialog.innerHTML = '<h2>Деталі бою</h2><div role="status">Завантаження…</div><form method="dialog"><button autofocus>Закрити</button></form>';
      dialog.setAttribute('aria-label', 'Деталі бою');
      container.append(dialog);
      dialog.addEventListener('close', () => { dialog.remove(); button.disabled = false; button.focus(); }, { once: true });
      dialog.showModal();
      const status = dialog.querySelector('[role=status]');
      try {
        const response = await fetch(CONFIG.API_BASE + `/api/me/battles/${button.dataset.arena}?game=${game}`, {
          cache: 'no-store', credentials: 'same-origin', signal,
        });
        if (!response.ok) throw new Error('unavailable');
        const { normalized: { battle, me, tank, economy } } = await new Response(
          response.body.pipeThrough(new DecompressionStream('deflate')),
        ).json();
        status.innerHTML = `<dl><div><dt>Карта</dt><dd>${esc(battle.map?.display || battle.map?.name || '—')}</dd></div>
          <div><dt>Танк</dt><dd>${esc(tank?.short_name || tank?.user_name || '—')}</dd></div>
          <div><dt>Допомога розвідкою</dt><dd>${fmt0(me.assist_radio)}</dd></div>
          <div><dt>Допомога гусеницями</dt><dd>${fmt0(me.assist_track)}</dd></div>
          <div><dt>Базовий досвід</dt><dd>${fmt0(economy?.xp_subtotal)}</dd></div></dl>`;
      } catch {
        status.textContent = 'Деталі бою недоступні.';
      }
    });
  });
}

async function settings(panel, profile, signal) {
  const { categories } = await api('privacy', null, signal);
  panel.innerHTML = `<div class="me-columns">
    <form class="me-panel me-form" data-profile><h2>Профіль</h2>
      <label>Ім’я <input name="display_name" maxlength="64" value="${esc(profile.display_name || '')}"></label>
      <label>Короткий опис <textarea name="bio" maxlength="560" rows="3">${esc(profile.bio)}</textarea></label>
      <fieldset><legend>Аватар</legend><div class="me-avatar-list">
        ${['Ініціали', ...AVATARS].map((label, id) => `<label class="me-avatar-option">
          <input type="radio" name="avatar" value="${id}" aria-label="${id ? 'Аватар ' + id : label}" ${(profile.avatar.id || 0) === id ? 'checked' : ''}>
          <span class="me-avatar" data-avatar="${id}">${label}</span></label>`).join('')}
      </div></fieldset><button type="submit">Зберегти профіль</button><p role="status"></p></form>
    <form class="me-panel me-form" data-privacy><h2>Приватність</h2>
      <p class="muted">Функціонал друзів буде доступний у наступній фазі. Наразі ці налаштування не відкривають приватні дані іншим користувачам.</p>
      ${categories.map(({ category, allowed, level }) => `<label>${esc(PRIVACY[category] || category)}
        <select name="${esc(category)}">${allowed.map((value) => option(value, value === 'friends' ? 'Друзі' : 'Приватно', level)).join('')}</select></label>`).join('')}
      <button type="submit">Зберегти приватність</button><p role="status"></p></form></div>`;
  for (const form of panel.querySelectorAll('form')) {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = form.querySelector('button'), status = form.querySelector('[role=status]');
      button.disabled = true;
      const data = Object.fromEntries(new FormData(form));
      const editing = form.hasAttribute('data-profile');
      try {
        if (editing) {
          if (Array.from(data.display_name.trim()).length > 32 || Array.from(data.bio).length > 280) {
            status.textContent = 'Ім’я має містити до 32 символів, опис — до 280.';
            return;
          }
          const id = Number(data.avatar);
          data.avatar = id ? { kind: 'builtin', id } : { kind: 'initials' };
        }
        const updated = await save(editing ? 'profile' : 'privacy', data);
        if (editing && panel.isConnected) identity(panel.closest('.me-view'), updated.profile);
        status.textContent = 'Зміни збережено.';
      } catch (error) {
        status.textContent = ['invalid_display_name', 'invalid_bio'].includes(error.message)
          ? 'Перевірте довжину й символи в імені та описі.' : 'Не вдалося зберегти. Спробуйте ще раз.';
      } finally {
        button.disabled = false;
      }
    });
  }
}

function identity(root, profile) {
  root.querySelector('.me-identity').innerHTML = `${avatar(profile)}<div>
    <h1>${esc(profile.name || 'Профіль')}</h1>${profile.bio ? `<p>${esc(profile.bio)}</p>` : ''}
    <div class="muted">З нами з ${fmtDate(profile.created_at)}${profile.primary_game ? ` · Основний: ${esc(profile.primary_game.nickname)}` : ''}</div></div>`;
}

async function history(panel, game, state, signal) {
  const { tanks } = await api('battles/tanks', { game }, signal);
  panel.innerHTML = `<section class="me-panel"><h2>Історія боїв</h2><form class="me-filters">
    <label>Танк <select name="tank">${option('', 'Усі танки')}${tanks.map((id) => option(id, state.veh[id]?.n || `Танк #${id}`)).join('')}</select></label>
    <label>Період <select name="days">${option('', 'Увесь час')}${[7, 30, 90].map((n) => option(n, n + ' днів')).join('')}</select></label>
    <label>Результат <select name="result">${[['all','Усі'],['win','Перемога'],['loss','Поразка'],['draw','Нічия']].map(([v, t]) => option(v, t)).join('')}</select></label>
    <label>Сортування <select name="sort">${[['recent','Нові спочатку'],['oldest','Старі спочатку'],['damage','За сумою шкоди']].map(([v, t]) => option(v, t)).join('')}</select></label>
    <button type="submit">Застосувати</button></form><p role="status"></p><div class="me-battles"></div><button type="button" data-more hidden>Показати ще</button></section>`;
  const form = panel.querySelector('form'), output = panel.querySelector('.me-battles');
  const status = panel.querySelector('[role=status]'), more = panel.querySelector('[data-more]');
  let next = null, params, request = 0;
  async function load(append) {
    const id = ++request;
    if (!append) {
      const { days, tank, result, sort } = Object.fromEntries(new FormData(form));
      params = { game, limit: 25, result, sort };
      if (days) params.from = Math.floor(Date.now() / 1000) - Number(days) * DAY;
      if (tank) params.tank = tank;
      output.replaceChildren();
    }
    more.hidden = true;
    status.textContent = 'Завантаження…';
    try {
      const page = await api('battles', append ? { ...params, cursor: next } : params, signal);
      if (id !== request || signal.aborted) return;
      output.insertAdjacentHTML('beforeend', battleRows(page.items, state));
      bindDetails(output, game, signal);
      status.textContent = output.children.length ? '' : 'Боїв за цими умовами немає.';
      next = page.next;
      more.hidden = !next;
    } catch (error) {
      if (id !== request || signal.aborted) return;
      if (error.message === 'login_required') { location.hash = '#/auth/login'; return; }
      if (error.message === 'not_found') output.replaceChildren();
      status.textContent = 'Не вдалося завантажити історію. Спробуйте ще раз.';
      more.hidden = !append;
    }
  }
  form.addEventListener('submit', (event) => { event.preventDefault(); load(false); });
  more.addEventListener('click', () => load(true));
  await load(false);
}

async function statistics(panel, game, state, section, signal) {
  const overview = section === 'overview';
  const id = game.account_id;
  const [recent, lifetime] = overview ? await Promise.all([
    api('stats', { game: id }, signal),
    api('lifetime', { game: id }, signal),
  ]) : [];
  const base = overview ? null : await api('stats', { game: id, from: 0 }, signal);
  panel.innerHTML = `${overview ? `<div class="me-columns"><section class="me-panel me-recent">${wn8Ring(summarize(recent.tanks, state.ev).wn8, 'Recent WN8')}
    <div><h2>Бої у вибірці TankPulse · ${fmt0(recent.battles)}</h2><p class="muted">${esc(TRACKING[game.tracking] || '')}
    · BattleSync: ${game.tokens.length ? `${game.tokens.length} чинних ключів` : 'без ключа'}</p>
    <a href="${route('games', id)}">Керувати акаунтами</a></div></section>
    <section class="me-panel"><h2>Wargaming за весь час</h2>
    ${lifetime.tanks.length ? metrics(lifetime.tanks, state.ev, null, true) : '<p class="muted">Знімок Wargaming ще недоступний.</p>'}
    <p class="muted">Останній доступний знімок WG підсумовує всі випадкові бої. TankPulse показує історію за доступний період збору.</p>
    ${CONFIG.WG_APP_ID ? `<a href="#/overall/${id}">Переглянути статистику Wargaming</a>` : ''}</section></div>` : ''}
    <section class="me-panel"><h2>Статистика TankPulse</h2><form class="me-filters">
      <label>Період <select name="days">${[7, 30, 90].map((n) => option(n, n + ' днів', 30)).join('')}</select></label>
      ${base ? `<label>Танк <select name="tank">${option('', 'Усі танки')}${base.tanks.map((t) => option(t.tank_id, state.veh[t.tank_id]?.n || t.tank_id)).join('')}</select></label>` : ''}
      <button type="submit">Застосувати</button></form><div class="me-period" aria-live="polite"></div></section>
    <div class="me-trends"></div>${overview ? `<section class="me-panel"><h2>Останні бої</h2><div class="me-latest"></div>
      <a href="${route('battles', id)}">Уся історія</a></section>` : ''}`;
  const form = panel.querySelector('form'), output = panel.querySelector('.me-period'), trend = panel.querySelector('.me-trends');
  let request = 0;
  async function load() {
    const run = ++request;
    const { days, tank } = Object.fromEntries(new FormData(form));
    const to = Math.floor(Date.now() / 1000) + 1, duration = Number(days) * DAY, from = to - duration;
    const filter = tank ? { game: id, tank } : { game: id };
    output.textContent = 'Завантаження…';
    trend.replaceChildren();
    try {
      const [current, previous] = await Promise.all([
        api('stats', { ...filter, from, to, daily: 1 }, signal),
        api('stats', { ...filter, from: from - duration, to: from }, signal),
      ]);
      if (run !== request || signal.aborted) return;
      output.innerHTML = current.battles ? metrics(current.tanks, state.ev, previous.battles ? previous.tanks : null) : 'За цей період боїв немає.';
      trend.innerHTML = current.daily === null ? '<p class="muted">Для графіків виберіть коротший період або один танк.</p>' : charts(current.daily, state.ev, from, to);
      if (!current.tanks.length) return;
      const table = document.createElement('section');
      table.className = 'me-panel';
      output.append(table);
      const tanks = current.tanks.slice().sort((a, b) => b.battles - a.battles);
      const tableRows = (rows) => rows.map((r) => `<tr><th scope="row">${tankHtml(state.veh, r.tank_id, false)}</th>
        <td>${fmt0(r.battles)}</td><td>${wn8Html(summarize([r], state.ev).wn8)}</td><td>${fmtPct(pct(r.wins, r.battles))}</td>
        <td>${fmt0(per(r.damage, r.battles))}</td></tr>`).join('');
      table.innerHTML = `<h2>${overview ? 'Найчастіші танки' : 'Статистика за танками'}</h2>
        ${overview ? '' : '<label>Сортування <select><option value="battles">Бої</option><option value="damage">Середня шкода</option><option value="wn8">WN8</option></select></label>'}
        <div class="me-table" tabindex="0" role="region" aria-label="Статистика за танками"><table>
        <thead><tr><th>Танк</th><th>Бої</th><th>WN8</th><th>Вінрейт</th><th>Сер. шкода</th></tr></thead>
        <tbody>${tableRows(overview ? tanks.slice(0, 5) : tanks)}</tbody></table></div>`;
      table.querySelector('select')?.addEventListener('change', (event) => {
        const key = event.target.value;
        const score = (r) => key === 'wn8' ? summarize([r], state.ev).wn8 ?? -1 : key === 'damage' ? per(r.damage, r.battles) : r.battles;
        table.querySelector('tbody').innerHTML = tableRows(tanks.slice().sort((a, b) => score(b) - score(a)));
      });
    } catch (error) {
      if (run !== request || signal.aborted) return;
      if (error.message === 'login_required') { location.hash = '#/auth/login'; return; }
      output.textContent = 'Не вдалося завантажити статистику. Спробуйте ще раз.';
    }
  }
  form.addEventListener('submit', (event) => { event.preventDefault(); load(); });
  const latest = panel.querySelector('.me-latest');
  await Promise.all([load(), latest && api('battles', { game: id, limit: 5 }, signal).then(({ items }) => {
    latest.innerHTML = battleRows(items, state) || '<p class="muted">Записаних боїв ще немає.</p>';
    bindDetails(latest, id, signal);
  }).catch(() => { latest.textContent = 'Не вдалося завантажити останні бої.'; })]);
}

export async function viewProfile(root, section, requestedGame, state, signal) {
  if (!Object.hasOwn(SECTIONS, section)) section = 'overview';
  root.className = 'me-view';
  root.dataset.section = section;
  root.innerHTML = '<div class="sk me-skeleton" role="status" aria-label="Завантаження профілю"></div>';
  try {
    const { csrf } = await call('/api/auth/session', { signal });
    const [{ profile }, { games }] = await Promise.all([api('profile', null, signal), api('games', null, signal)]);
    const { csrf: current } = await call('/api/auth/session', { signal });
    if (signal.aborted) return;
    if (csrf !== current) throw new Error('login_required');
    root.revalidate = async () => {
      try {
        const [session, latest] = await Promise.all([call('/api/auth/session', { signal }), api('games', null, signal)]);
        return session.csrf === csrf && latest.games.map((g) => g.account_id).join(',') === games.map((g) => g.account_id).join(',');
      } catch {
        return false;
      }
    };
    const game = games.find((g) => String(g.account_id) === requestedGame) || games.find((g) => g.is_primary) || games[0];
    root.innerHTML = `<header class="me-identity"></header>
      <div class="me-navigation"><nav aria-label="Розділи профілю">${Object.entries(SECTIONS).map(([key, title]) =>
        `<a href="${route(key, game?.account_id)}" ${key === section ? 'aria-current="page"' : ''}>${title}</a>`).join('')}</nav>
        ${games.length > 1 && ['overview', 'stats', 'battles'].includes(section) ? `<label>Статистика акаунта <select class="me-game">${games.map((g) => option(g.account_id, g.nickname, game.account_id)).join('')}</select></label>` : ''}</div>
      <div class="me-content"></div>`;
    identity(root, profile);
    root.querySelector('.me-game')?.addEventListener('change', (e) => { location.hash = route(section, e.target.value); });
    const panel = root.querySelector('.me-content');
    if (section === 'games' || section === 'security') await viewAccount(panel, section);
    else if (section === 'settings') await settings(panel, profile, signal);
    else if (!game) panel.innerHTML = '<section class="me-panel"><p>Прив’яжіть WG-акаунт, щоб переглядати статистику й історію боїв.</p><a href="#/me/games">Перейти до WG-акаунтів</a></section>';
    else if (section === 'battles') await history(panel, game.account_id, state, signal);
    else await statistics(panel, game, state, section, signal);
  } catch (error) {
    if (signal.aborted) return;
    if (error.message === 'login_required') { location.hash = '#/auth/login'; return; }
    root.innerHTML = '<p role="alert">Не вдалося завантажити профіль.</p><button type="button">Спробувати ще раз</button>';
    root.querySelector('button').onclick = () => viewProfile(root, section, requestedGame, state, signal);
  }
}
