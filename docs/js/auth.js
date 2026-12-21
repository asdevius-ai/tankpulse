// Sign-in, registration, recovery and account pages. Shown only where the API reports
// /api/auth/config (the isolated staging today). The password never leaves the browser:
// a PBKDF2 key derived here is sent instead (see ADR-009).
import { CONFIG } from './config.js?v=mxwd7s9s';
import { esc, toast } from './ui.js?v=mxwd7s9s';

const base = () => CONFIG.API_BASE;
let config = null;
let csrf = null;
let signedIn = false;

const MESSAGES = {
  signed_in: 'Ви увійшли.',
  registered: 'Профіль створено, ви увійшли.',
  linked: 'Спосіб входу додано до профілю.',
  password_reset: 'Пароль змінено, всі сесії завершено. Увійдіть з новим паролем.',
  expired: 'Спроба входу застаріла або вже використана. Почніть знову.',
  cancelled: 'Вхід скасовано.',
  provider_error: 'Провайдер не підтвердив вхід. Спробуйте ще раз.',
  unavailable: 'Сервіс тимчасово недоступний.',
  email_exists: 'Ця пошта вже має профіль. Увійдіть паролем і додайте Google на сторінці акаунта.',
  game_owned: 'Цей WG-акаунт уже прив’язано до іншого профілю.',
  identity_in_use: 'Цей спосіб входу належить іншому профілю.',
  already_linked: 'Цей спосіб входу вже є у вашому профілі.',
  slots_full: 'У профілі вже два WG-акаунти.',
  session_mismatch: 'Сесія змінилася під час прив’язки. Увійдіть і повторіть.',
  not_allowed: 'Вхід для цього профілю недоступний.',
  conflict: 'Конфлікт даних, спробуйте ще раз.',
  invalid_credentials: 'Невірна пошта або пароль.',
  invalid_email: 'Перевірте адресу пошти.',
  invalid_token: 'Посилання недійсне, застаріле або вже використане.',
  rate_limited: 'Забагато спроб. Зачекайте і спробуйте пізніше.',
  reauth_required: 'Для цієї дії увійдіть знову (вхід дійсний 15 хвилин).',
  login_required: 'Увійдіть, щоб продовжити.',
  last_login: 'Не можна видалити останній спосіб входу.',
  email_in_use: 'Ця пошта вже використовується.',
  no_password: 'У профілі немає входу за паролем.',
  forbidden: 'Запит відхилено. Оновіть сторінку.',
  game_owned: 'Цей WG-акаунт уже прив’язано до іншого профілю. Профілі не об’єднуються автоматично.',
  wg_login_linked: 'Спершу видаліть WG-вхід цього акаунта в розділі «Способи входу».',
  token_limit: 'Для цього акаунта вже є два ключі BattleSync. Відкличте один.',
  not_found: 'Не знайдено. Оновіть сторінку.',
  bad_request: 'Некоректний запит.',
};
const message = (code) => MESSAGES[code] || 'Не вдалося виконати дію.';

async function call(path, { method = 'GET', body, withCsrf = false } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (withCsrf) headers['X-CSRF-Token'] = csrf || '';
  let res;
  try {
    res = await fetch(base() + path, {
      method, headers, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin', cache: 'no-store',
    });
  } catch {
    throw new Error('unavailable');
  }
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'unavailable');
  return data;
}

export async function deriveKey(email, password) {
  const enc = new TextEncoder();
  const k = config.kdf;
  const material = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: k.hash, iterations: k.iterations, salt: enc.encode(k.salt + email.trim().toLowerCase()),
  }, material, 256);
  let s = '';
  for (const b of new Uint8Array(bits)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function refreshState() {
  try {
    csrf = (await call('/api/auth/session')).csrf;
    signedIn = true;
  } catch {
    csrf = null;
    signedIn = false;
  }
  const link = document.getElementById('auth-link');
  if (link) {
    link.textContent = signedIn ? 'Акаунт' : 'Увійти';
    link.href = signedIn ? '#/account' : '#/auth/login';
  }
}

// Keep an active session alive; reading pages alone never extends it.
let lastRefresh = Date.now();
function keepAlive() {
  if (!signedIn || Date.now() - lastRefresh < 5 * 60_000) return;
  lastRefresh = Date.now();
  call('/api/auth/refresh', { method: 'POST', withCsrf: true }).catch(() => refreshState());
}

export async function initAuth() {
  try {
    config = await call('/api/auth/config');
  } catch {
    config = null;
    return false;
  }
  const top = document.querySelector('.top-in');
  if (top && !document.getElementById('auth-link')) {
    const a = document.createElement('a');
    a.id = 'auth-link';
    a.className = 'auth-link';
    top.append(a);
  }
  for (const ev of ['click', 'keydown']) document.addEventListener(ev, keepAlive, { passive: true });
  await refreshState();
  return true;
}

const page = (title, inner) => `<div class="page-head rise"><div><h1>${esc(title)}</h1></div></div>
  <div class="auth rise">${inner}</div>`;
const field = (name, label, type = 'text', extra = '') =>
  `<label>${esc(label)}<input name="${name}" type="${type}" ${extra} required></label>`;
const passwordFields = (autocomplete) =>
  field('password', 'Пароль (від 10 символів)', 'password', `minlength="10" maxlength="128" autocomplete="${autocomplete}"`);

function bind(app, handler) {
  const form = app.querySelector('form');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = form.querySelector('button[type=submit]');
    const note = form.querySelector('.note');
    button.disabled = true;
    note.textContent = 'Зачекайте…';
    try {
      await handler(Object.fromEntries(new FormData(form)), note);
    } catch (err) {
      note.textContent = message(err.message);
    } finally {
      button.disabled = false;
    }
  });
}

async function startProvider(provider, purpose) {
  const { url } = await call(`/api/auth/${provider}/start`, {
    method: 'POST', body: { purpose }, withCsrf: purpose === 'link',
  });
  location.assign(url);
}

function providerButtons(purpose) {
  const buttons = [];
  if (config.google) buttons.push(`<button type="button" data-provider="google">Google</button>`);
  if (config.wg) buttons.push(`<button type="button" data-provider="wg">Wargaming (EU)</button>`);
  return buttons.length ? `<div class="auth-providers" data-purpose="${purpose}">${buttons.join('')}</div>` : '';
}

function bindProviders(app) {
  app.querySelectorAll('[data-provider]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      await startProvider(b.dataset.provider, b.parentElement.dataset.purpose);
    } catch (err) {
      toast(esc(message(err.message)));
      b.disabled = false;
    }
  }));
}

async function viewLogin(app) {
  app.innerHTML = page('Вхід', `<form>
    ${field('email', 'Пошта', 'email', 'autocomplete="username"')}
    ${field('password', 'Пароль', 'password', 'autocomplete="current-password"')}
    <button type="submit">Увійти</button><p class="note"></p></form>
    ${providerButtons('login')}
    <p class="muted"><a href="#/auth/register">Реєстрація поштою</a> · <a href="#/auth/forgot">Забули пароль?</a></p>`);
  bind(app, async ({ email, password }) => {
    await call('/api/auth/login', { method: 'POST', body: { email, key: await deriveKey(email, password) } });
    await refreshState();
    location.hash = '#/account';
  });
  bindProviders(app);
}

function viewEmailStart(app, kind) {
  const register = kind === 'register';
  app.innerHTML = page(register ? 'Реєстрація' : 'Відновлення пароля', `<form>
    ${field('email', 'Пошта', 'email', 'autocomplete="email"')}
    <button type="submit">Надіслати посилання</button><p class="note"></p></form>`);
  bind(app, async ({ email }, note) => {
    await call(register ? '/api/auth/email/register' : '/api/auth/password/forgot', { method: 'POST', body: { email } });
    note.textContent = 'Якщо адресу можна використати, ми надіслали лист. Посилання діє 30 хвилин.';
  });
}

async function viewToken(app, token, reset) {
  let info;
  try {
    info = await call('/api/auth/email/inspect', { method: 'POST', body: { token } });
  } catch (err) {
    app.innerHTML = page('Посилання', `<p class="note">${esc(message(err.message))}</p>`);
    return;
  }
  history.replaceState(null, '', '#/auth/link');
  const title = reset ? 'Новий пароль' : info.purpose === 'link_email' ? 'Додати пошту' : 'Завершення реєстрації';
  app.innerHTML = page(title, `<form><p>${esc(info.email)}</p>
    ${passwordFields('new-password')}
    <button type="submit">Зберегти</button><p class="note"></p></form>`);
  bind(app, async ({ password }) => {
    if (password.length < 10) throw new Error('bad_request');
    const result = await call('/api/auth/email/complete', {
      method: 'POST', body: { token, key: await deriveKey(info.email, password) }, withCsrf: info.purpose === 'link_email',
    });
    await refreshState();
    location.hash = `#/auth/result/${result.result}`;
  });
}

const date = (ts) => new Date(ts * 1000).toLocaleString('uk-UA');
const PROVIDERS = { email: 'Пошта', google: 'Google', wg: 'Wargaming' };

const TRACKING = {
  collecting: 'Збір статистики увімкнено',
  starting: 'Збір запускається: чекаємо першого знімка WG',
  paused: 'Збір на паузі',
  stopped: 'Збір вимкнено на сервері',
};
let freshToken = null; // shown once, right after it is issued

function gameCard(g, me) {
  const id = esc(String(g.account_id));
  const name = esc(g.nickname || String(g.account_id));
  const recentHint = me.recent ? '' : ' title="Увійдіть знову: дія доступна 15 хвилин після входу"';
  const primary = g.is_primary
    ? '<span class="badge">Основний</span>'
    : `<button type="button" data-game="primary" data-id="${id}">Зробити основним</button>`;
  const pause = g.tracking === 'paused'
    ? `<button type="button" data-game="resume" data-id="${id}">Відновити збір</button>`
    : `<button type="button" data-game="pause" data-id="${id}">Призупинити збір</button>`;
  const unlink = g.wg_login
    ? `<button type="button" disabled title="Спершу видаліть WG-вхід цього акаунта">Від’єднати</button>`
    : `<button type="button" data-game="unlink" data-id="${id}"${me.recent ? '' : ' disabled' + recentHint}>Від’єднати</button>`;
  const tokens = g.tokens.map((k) => `<li>Ключ від ${esc(date(k.created_at))} · ${k.last_used_at ? 'використано ' + esc(date(k.last_used_at)) : 'ще не використано'}
    <button type="button" data-revoke-token="${esc(k.id)}">Відкликати</button></li>`).join('');
  const shown = freshToken && freshToken.account_id === g.account_id
    ? `<p class="token-once">Скопіюйте ключ зараз, його більше не буде показано:<br><code>${esc(freshToken.token)}</code><br>
       Додайте в config.json мода: <code>"account_tokens": {"${id}": "…"}</code></p>` : '';
  const canIssue = me.recent && g.tokens.length < 2;
  return `<li class="game"><div><b>${name}</b> · ${esc(g.region.toUpperCase())} · слот ${g.slot} ${primary}</div>
    <div class="muted">${esc(TRACKING[g.tracking] || g.tracking)}${g.wg_login ? ' · також спосіб входу' : ''}</div>
    <div class="game-actions">${pause}${unlink}</div>
    <details${shown ? ' open' : ''}><summary>BattleSync (${g.tokens.length}/2 ключі)</summary><ul>${tokens}</ul>${shown}
      <button type="button" data-game="token" data-id="${id}"${canIssue ? '' : ' disabled' + (me.recent ? ' title="Не більше двох ключів"' : recentHint)}>Створити ключ</button>
    </details></li>`;
}

function gamesSection(me) {
  const slots = [1, 2].map((slot) => {
    const g = me.games.find((x) => x.slot === slot);
    if (g) return gameCard(g, me);
    const add = config.wg && me.recent
      ? '<button type="button" data-provider="wg">Додати WG-акаунт</button>'
      : `<span class="muted">${config.wg ? 'Щоб додати акаунт, увійдіть знову.' : 'Прив’язка WG недоступна.'}</span>`;
    return `<li class="game empty"><span class="muted">Слот ${slot} вільний</span><span class="auth-providers" data-purpose="link">${add}</span></li>`;
  }).join('');
  freshToken = null;
  return `<section><h2>WG-акаунти (до двох)</h2><ul class="games">${slots}</ul>
    <p class="muted">Прив’язка підтверджується входом через Wargaming і додає також WG-вхід. Від’єднання зберігає історію приватною і зупиняє збір.</p></section>`;
}

const CONFIRM = {
  pause: 'Призупинити збір? Бої, зіграні під час паузи, не потраплять в історію TankPulse.',
  unlink: 'Від’єднати акаунт? Історія збережеться прихованою, збір зупиниться, ключі BattleSync буде відкликано.',
};

async function viewAccount(app) {
  let me;
  app.innerHTML = page('Акаунт', '<p class="muted">Завантаження…</p>');
  try {
    me = await call('/api/auth/me');
  } catch (err) {
    if (err.message === 'login_required') {
      location.hash = '#/auth/login';
      return;
    }
    app.innerHTML = page('Акаунт', `<p class="note">${esc(message(err.message))}</p>
      <button type="button" data-action="retry">Спробувати ще раз</button>`);
    app.querySelector('[data-action="retry"]').addEventListener('click', () => viewAccount(app));
    return;
  }
  const identities = me.identities.map((i) => `<li><b>${esc(PROVIDERS[i.provider])}</b> ${esc(i.label)}
    <button type="button" data-remove="${esc(i.id)}">Видалити</button></li>`).join('');
  const sessions = me.sessions.map((s) => `<li>${s.current ? '<b>Цей пристрій</b>' : 'Інший пристрій'} · вхід ${esc(date(s.issued_at))}
    · активність ${esc(date(s.last_seen_at))} <button type="button" data-revoke="${esc(s.family)}">Завершити</button></li>`).join('');
  const hasEmail = me.identities.some((i) => i.provider === 'email');
  app.innerHTML = page('Акаунт', `
    <section><h2>Способи входу</h2><ul>${identities}</ul>
      ${me.recent ? '' : '<p class="muted">Щоб додати чи видалити спосіб входу, увійдіть знову (дійсно 15 хвилин після входу).</p>'}
      ${providerButtons('link')}
      ${hasEmail ? '' : `<form data-form="link-email">${field('email', 'Додати пошту', 'email', 'autocomplete="email"')}
        <button type="submit">Надіслати підтвердження</button><p class="note"></p></form>`}</section>
    ${gamesSection(me)}
    ${hasEmail ? `<section><h2>Зміна пароля</h2><form data-form="password">
      ${field('current', 'Поточний пароль', 'password', 'autocomplete="current-password"')}
      ${passwordFields('new-password')}
      <button type="submit">Змінити</button><p class="note"></p></form></section>` : ''}
    <section><h2>Сесії</h2><ul>${sessions}</ul>
      <button type="button" data-action="logout">Вийти</button>
      <button type="button" data-action="logout-all">Вийти з усіх пристроїв</button></section>`);
  bindProviders(app);
  const linkForm = app.querySelector('[data-form="link-email"]');
  if (linkForm) {
    linkForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const note = linkForm.querySelector('.note');
      try {
        await call('/api/auth/email/link', { method: 'POST', body: { email: linkForm.email.value }, withCsrf: true });
        note.textContent = 'Якщо адресу можна додати, ми надіслали лист.';
      } catch (err) {
        note.textContent = message(err.message);
      }
    });
  }
  const pw = app.querySelector('[data-form="password"]');
  if (pw) {
    pw.addEventListener('submit', async (e) => {
      e.preventDefault();
      const note = pw.querySelector('.note');
      const email = me.identities.find((i) => i.provider === 'email').label;
      try {
        if (pw.password.value.length < 10) throw new Error('bad_request');
        await call('/api/auth/password/change', {
          method: 'POST', withCsrf: true,
          body: { current: await deriveKey(email, pw.current.value), key: await deriveKey(email, pw.password.value) },
        });
        await refreshState();
        note.textContent = 'Пароль змінено, інші сесії завершено.';
      } catch (err) {
        note.textContent = message(err.message);
      }
    });
  }
  const act = async (fn) => {
    try {
      await fn();
      await refreshState();
      if (signedIn) viewAccount(app);
      else location.hash = '#/auth/login';
    } catch (err) {
      toast(esc(message(err.message)));
    }
  };
  app.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => act(() =>
    call('/api/auth/identities/remove', { method: 'POST', body: { id: b.dataset.remove }, withCsrf: true }))));
  app.querySelectorAll('[data-game]').forEach((b) => b.addEventListener('click', () => {
    const kind = b.dataset.game;
    if (CONFIRM[kind] && !confirm(CONFIRM[kind])) return;
    const account = { region: 'eu', account_id: Number(b.dataset.id) };
    b.disabled = true;
    // On success the page is rendered again; on failure the button comes back.
    act(async () => {
      if (kind === 'token') {
        const { token } = await call('/api/auth/games/tokens/create', { method: 'POST', body: account, withCsrf: true });
        freshToken = { account_id: account.account_id, token };
        return;
      }
      await call('/api/auth/games/' + kind, { method: 'POST', body: account, withCsrf: true });
      toast(esc({ primary: 'Основний акаунт змінено.', pause: 'Збір призупинено.', resume: 'Збір відновлено.', unlink: 'Акаунт від’єднано.' }[kind]));
    }).finally(() => { b.disabled = false; });
  }));
  app.querySelectorAll('[data-revoke-token]').forEach((b) => b.addEventListener('click', () => {
    if (!confirm('Відкликати ключ? Мод із цим ключем більше не зможе надсилати бої.')) return;
    act(() => call('/api/auth/games/tokens/revoke', { method: 'POST', body: { id: b.dataset.revokeToken }, withCsrf: true }));
  }));
  app.querySelectorAll('[data-revoke]').forEach((b) => b.addEventListener('click', () => act(() =>
    call('/api/auth/sessions/revoke', { method: 'POST', body: { id: b.dataset.revoke }, withCsrf: true }))));
  app.querySelector('[data-action="logout"]').addEventListener('click', () => act(() =>
    call('/api/auth/logout', { method: 'POST', withCsrf: true })));
  app.querySelector('[data-action="logout-all"]').addEventListener('click', () => act(() =>
    call('/api/auth/logout-all', { method: 'POST', withCsrf: true })));
}

export async function viewAuthRoute(app, section, arg) {
  if (!config) {
    app.innerHTML = page('Вхід', '<p class="muted">Вхід поки недоступний.</p>');
    return;
  }
  if (section === 'account') return viewAccount(app);
  if (arg && (section === 'verify' || section === 'reset')) return viewToken(app, arg, section === 'reset');
  if (section === 'register' || section === 'forgot') return viewEmailStart(app, section);
  if (section === 'result') {
    await refreshState();
    app.innerHTML = page('Вхід', `<p class="note">${esc(message(arg))}</p>
      <p><a href="${signedIn ? '#/account' : '#/auth/login'}">${signedIn ? 'До акаунта' : 'До входу'}</a></p>`);
    return;
  }
  return viewLogin(app);
}
