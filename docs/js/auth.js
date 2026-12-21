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

async function viewAccount(app) {
  let me;
  try {
    me = await call('/api/auth/me');
  } catch (err) {
    location.hash = '#/auth/login';
    return;
  }
  const identities = me.identities.map((i) => `<li><b>${esc(PROVIDERS[i.provider])}</b> ${esc(i.label)}
    <button type="button" data-remove="${esc(i.id)}">Видалити</button></li>`).join('');
  const games = me.games.map((g) => `<li>${esc(g.nickname || String(g.account_id))} · ${esc(g.region.toUpperCase())} · слот ${g.slot}</li>`).join('')
    || '<li class="muted">Немає</li>';
  const sessions = me.sessions.map((s) => `<li>${s.current ? '<b>Цей пристрій</b>' : 'Інший пристрій'} · вхід ${esc(date(s.issued_at))}
    · активність ${esc(date(s.last_seen_at))} <button type="button" data-revoke="${esc(s.family)}">Завершити</button></li>`).join('');
  const hasEmail = me.identities.some((i) => i.provider === 'email');
  app.innerHTML = page('Акаунт', `
    <section><h2>Способи входу</h2><ul>${identities}</ul>
      ${me.recent ? '' : '<p class="muted">Щоб додати чи видалити спосіб входу, увійдіть знову (дійсно 15 хвилин після входу).</p>'}
      ${providerButtons('link')}
      ${hasEmail ? '' : `<form data-form="link-email">${field('email', 'Додати пошту', 'email', 'autocomplete="email"')}
        <button type="submit">Надіслати підтвердження</button><p class="note"></p></form>`}</section>
    <section><h2>WG-акаунти (до двох)</h2><ul>${games}</ul></section>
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
