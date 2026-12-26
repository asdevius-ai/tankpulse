// Sign-in, registration, recovery and account pages. Shown only where the API reports
// /api/auth/config (the isolated staging today). The password never leaves the browser:
// a PBKDF2 key derived here is sent instead (see ADR-009).
import { CONFIG } from './config.js?v=my4dsgtw';
import { avatar as portrait } from './avatar.js?v=my4dsgtw';
import { accountHtml, bindAccount, paintAccount } from './navigation.js?v=my4dsgtw';
import { avatar, esc, flashCopied, icon, play, pop, toast } from './ui.js?v=my4dsgtw';

const base = () => CONFIG.API_BASE;
let config = null;
let csrf = null;
let signedIn = false;
// The server has said that nobody is signed in. A check without an answer leaves it open.
let signedOut = false;
// What the header shows of the person: { name, avatar } of the profile, null until it has been read.
let person = null;
// The bell counts new notifications, «Друзі» all requests without an answer, as many as its list has (ADR-034).
let unread = 0;
let incoming = 0;
// Phase 11: new sanctions add to the bell. `cases` is what waits for the decision of somebody with a role,
// null without one: the server names it only for a role, and the line in the menu of the avatar exists with it.
let sanctions = 0;
let cases = null;
let socialRequest;
let socialReadings = 0;
const accountChanges = new BroadcastChannel('tankpulse-account-change');

let accountChanged = () => {};
let sessionShown = () => {};
// Called whenever the header has passed to another session or to none. `left`: somebody was signed in.
export const onSession = (listener) => { sessionShown = listener; };

export function onAccountChange(listener) {
  accountChanged = listener;
  accountChanges.addEventListener('message', async () => {
    // The numbers and the name go at once: the check of the session may be refused and leave the old ones.
    forgetCounts();
    setAway(true);
    paintSocialIndicators();
    await refreshState();
    listener();
  });
}

const MESSAGES = {
  signed_in: 'Ви увійшли.',
  reauthenticated: 'Особу підтверджено.',
  reauth_identity_mismatch: 'Підтвердьте особу способом входу, вибраним у цьому профілі.',
  registered: 'Профіль створено, ви увійшли.',
  linked: 'Спосіб входу додано до профілю.',
  password_reset: 'Пароль змінено, всі сесії завершено. Увійдіть з новим паролем.',
  expired: 'Спроба входу застаріла або вже використана. Почніть знову.',
  cancelled: 'Вхід скасовано.',
  provider_error: 'Провайдер не підтвердив вхід. Спробуйте ще раз.',
  unavailable: 'Сервіс тимчасово недоступний.',
  email_exists: 'Ця пошта вже має профіль. Увійдіть паролем і додайте Google на сторінці акаунта.',
  identity_in_use: 'Цей спосіб входу належить іншому профілю.',
  already_linked: 'Цей спосіб входу вже є у вашому профілі.',
  slots_full: 'У профілі вже два WG-акаунти.',
  session_mismatch: 'Сесія змінилася під час прив’язки. Увійдіть і повторіть.',
  not_allowed: 'Вхід для цього профілю недоступний.',
  conflict: 'Конфлікт даних, спробуйте ще раз.',
  invalid_credentials: 'Невірна пошта або пароль.',
  invalid_email: 'Перевірте адресу пошти.',
  email_unavailable: 'Листи поки не надсилаємо. Новий профіль створюйте через Google або Wargaming.',
  invalid_token: 'Посилання недійсне, застаріле або вже використане.',
  rate_limited: 'Забагато спроб. Зачекайте і спробуйте пізніше.',
  reauth_required: 'Для цієї дії підтвердьте особу. Підтвердження діє 15 хвилин.',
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

// `token` is that of the pass of a suspended person, which is no session and has its own.
export async function call(path, { method = 'GET', body, withCsrf = false, token, signal, keepalive } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (withCsrf) headers['X-CSRF-Token'] = csrf || '';
  if (token) headers['X-CSRF-Token'] = token;
  let res;
  try {
    res = await fetch(base() + path, {
      method, headers, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin', cache: 'no-store', signal, keepalive,
    });
  } catch {
    throw new Error('unavailable');
  }
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || (res.status === 401 ? 'login_required' : 'unavailable'));
    error.status = res.status;
    if (error.message === 'not_pending') error.relation = data.relation;
    // Until when: a sanction holds reports, the name, the description or new requests.
    if (['reports_off', 'name_locked', 'bio_locked', 'social_restricted'].includes(error.message)) error.until = data.until;
    throw error;
  }
  return data;
}

// For the outcome of something asked for in a section that the person has left meanwhile: a toast, but
// only while the same session is still here. Another tab may have changed it, so that is asked first.
export function laterNotice() {
  const asked = csrf;
  return async (text) => {
    if (asked === csrf) await syncSession();
    if (signedIn && asked === csrf) toast(esc(text));
  };
}

// A change that the person has asked for goes on when they leave the section or the page. `live` tells
// whether the section is still there to show a failure; when it is not, `lost` is said instead, and the
// section shown now reads again: its first reading may have come before the change.
export async function send(path, { method, body, live, lost }) {
  const later = laterNotice();
  try {
    return await call(path, { method, body, withCsrf: true, keepalive: true });
  } catch (error) {
    if (!live() && error.message !== 'login_required') void later(lost);
    throw error;
  } finally {
    if (!live()) void document.querySelector('.me-view')?.refreshFriends?.();
  }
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

const counted = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0);

// What the team has typed and chosen waits here while they confirm with Google (moderation-decision.js).
export const MOD_DRAFT = 'tankpulse-mod-draft';
// It stays in the tab only for `user`, who has a role: without one it is removed.
function dropModDraft(user) {
  try {
    if (user && JSON.parse(sessionStorage.getItem(MOD_DRAFT))?.user === user) return;
    sessionStorage.removeItem(MOD_DRAFT);
  } catch { /* a blocked storage holds nothing */ }
}

function forgetCounts() {
  unread = 0;
  incoming = 0;
  sanctions = 0;
  cases = null;
  socialRequest = null;
  socialReadings++;
}

// A number that changes where it is shown answers with a short move, a first drawing does not.
function changed(element, value) {
  const before = element.dataset.value;
  element.dataset.value = value;
  if (before !== undefined && before !== String(value) && value) play(element, pop, 350);
}

function paintBell() {
  const bell = document.getElementById('bell');
  if (!bell) return;
  const fresh = unread + sanctions;
  bell.setAttribute('aria-label', fresh && !away ? `Сповіщення, нових: ${fresh}` : 'Сповіщення');
  if (/^#\/me\/notifications(\/|$)/.test(location.hash)) bell.setAttribute('aria-current', 'page');
  else bell.removeAttribute('aria-current');
  const number = bell.querySelector('b');
  number.hidden = !fresh;
  number.textContent = fresh > 99 ? '99+' : String(fresh);
  changed(number, fresh);
}

// While nobody looks at the window, nothing in the menu tells whose it is. It is shown again after an answer
// of the server about the session: somebody else may have signed in meanwhile. A check that fails is made
// again while the window is looked at, and nobody waits for one without a session.
let away = false;
let awayTimer;
export function setAway(value) {
  away = value && signedIn;
  document.documentElement.classList.toggle('nv-away', away);
  paintBell();
  paintMenu();
  clearTimeout(awayTimer);
  if (away) checkLater(4000);
}
function checkLater(wait) {
  awayTimer = setTimeout(async () => {
    if (!document.hidden) await syncSession();
    if (away) checkLater(document.hidden ? 4000 : Math.min(wait * 2, 60_000));
  }, wait);
}
export const isAway = () => away;

function paintMenu() {
  const box = document.querySelector('.top-me');
  if (box) paintAccount(box, { person: person && !away ? { name: person.name, avatar: portrait(person, 'sm') } : null, cases: away ? null : cases, hash: location.hash });
}

export function paintSocialIndicators(root = document) {
  for (const indicator of root.querySelectorAll('[data-incoming-requests]')) {
    indicator.hidden = incoming === 0;
    indicator.setAttribute('aria-label', `Чекають відповіді: ${incoming}`);
    indicator.textContent = incoming > 99 ? '99+' : String(incoming);
    changed(indicator, incoming);
  }
  paintBell();
  paintMenu();
}

function takeCounts(value) {
  unread = counted(value.unread);
  incoming = counted(value.incoming);
  sanctions = counted(value.sanctions);
  cases = 'cases' in value ? counted(value.cases) : null;
  paintSocialIndicators();
}

// The name and the avatar for the header. The pages of the profile have read them anyway, the other pages
// ask once per session, and after a failure not on every page.
let personAsked = {};
export function showPerson(profile) {
  person = profile;
  paintMenu();
}
export async function readPerson() {
  if (!signedIn || person || (personAsked.csrf === csrf && Date.now() - personAsked.at < 30_000)) return;
  const asked = csrf;
  personAsked = { csrf, at: Date.now() };
  const answer = await call('/api/me/profile').catch(() => null);
  if (answer && asked === csrf && !person) showPerson(answer.profile);
}

export function refreshSocialSummary({ afterMutation = false } = {}) {
  if (!signedIn) return Promise.resolve(null);
  if (socialRequest && !afterMutation) return socialRequest;
  socialReadings++;
  const read = () => call('/api/me/social/summary');
  // After a change the numbers on screen are old: one quiet second try, then none at all.
  // Who asked for a reading that a newer one has overtaken gets the newer answer.
  const request = (afterMutation ? read().catch(read) : read()).then((summary) => {
    if (socialRequest !== request) return socialRequest ?? null;
    if (!('cases' in summary)) dropModDraft(); // the server names them only for a role
    takeCounts(summary);
    return summary;
  }).catch((error) => {
    if (socialRequest === request && (afterMutation || ['login_required', 'not_found'].includes(error.message))) takeCounts({});
    return null;
  }).finally(() => {
    if (socialRequest === request) socialRequest = null;
  });
  socialRequest = request;
  return request;
}

// Tells the server what the screen has shown and takes the numbers of its answer. A failure is silent:
// the rows stay unread and are sent again with the next reading of the list.
export async function markNotificationsRead(items) {
  const asked = csrf;
  const readings = socialReadings;
  let answer;
  try {
    answer = await call('/api/me/notifications/read', { method: 'POST', body: { items }, withCsrf: true, keepalive: true });
  } catch {
    return;
  }
  if (asked !== csrf) return;
  // Another reading has begun meanwhile or is under way: which answer is newer is not known.
  if (socialRequest || readings !== socialReadings) void refreshSocialSummary({ afterMutation: true });
  // The answer of a reading has the counters of friends only: those of moderation stay.
  else takeCounts({ ...answer, sanctions, ...(cases !== null && { cases }) });
}

export const canAddEmail = () => Boolean(config?.email_signup);
// null where the API has no sign-in at all.
export const authConfig = () => config;
export const isSignedIn = () => signedIn;
export const isGuest = () => Boolean(config) && signedOut;

// ------------------------------------------------- the invitation that waits in this tab

export const INVITE_CODE = /^[A-Za-z0-9_-]{22}$/;
const INVITE = 'tankpulse-invite';
// Long enough to sign in, short enough not to meet whoever uses the tab later.
const INVITE_LIFE = 30 * 60_000;
// The section of the profile where the person goes for what the invitation still needs.
const DETOURS = { name: 'settings', game: 'games' };
// For a browser that blocks the storage: lasts as long as the page, so a sign-in by password keeps it.
let inviteMemory = null;

// A guest's code opens once after a sign-in. `user` and `back` are for a signed-in person who has left
// for a name or a game: that code waits for the same person only. A code of a wrong form is kept as
// '-', never as it came. False where the storage is blocked.
export function keepInvite(code, { user = null, back = null } = {}) {
  inviteMemory = { code: INVITE_CODE.test(code) ? code : '-', at: Date.now(), user, back };
  try {
    sessionStorage.setItem(INVITE, JSON.stringify(inviteMemory));
    return true;
  } catch {
    // An older entry would count instead of the one in memory.
    try {
      sessionStorage.removeItem(INVITE);
    } catch { /* nothing to remove */ }
    return false;
  }
}

export function dropInvite() {
  inviteMemory = null;
  try {
    sessionStorage.removeItem(INVITE);
  } catch { /* nothing was stored */ }
}

function pendingInvite() {
  let entry = inviteMemory;
  try {
    entry = JSON.parse(sessionStorage.getItem(INVITE)) ?? entry;
  } catch { /* blocked or spoiled: what the page remembers */ }
  if (!entry) return null;
  if (typeof entry.code === 'string' && (entry.code === '-' || INVITE_CODE.test(entry.code)) && Date.now() - entry.at < INVITE_LIFE) return entry;
  dropInvite();
  return null;
}

// Called for every page. The code waits only on the way to the invitation: the pages of the sign-in
// and the section of its own detour. Anywhere else means the person has moved on.
export function leaveInvite(page, section) {
  const entry = pendingInvite();
  if (!entry || page === 'invite' || page === 'auth' || page === 'rules' || (page === 'me' && entry.back && section === DETOURS[entry.back])) return;
  dropInvite();
}

// The waiting code of a detour, only for the person who started it; anybody else's is dropped.
async function ownDetour() {
  let me;
  try {
    me = await call('/api/auth/me');
  } catch {
    return null;
  }
  const entry = pendingInvite();
  if (!entry?.back) return null;
  if (me.user.public_id === entry.user) return entry;
  dropInvite();
  return null;
}

// The code of a detour that leads through `section`, for the way back shown there.
export async function inviteWayBack(section) {
  const back = pendingInvite()?.back;
  if (!back || DETOURS[back] !== section) return null;
  return (await ownDetour())?.code ?? null;
}

// After a sign-in the invitation opens by itself, once. A detour of somebody signed in before is not it.
function openPendingInvite() {
  const entry = pendingInvite();
  if (!entry) return false;
  dropInvite();
  if (entry.user) return false;
  location.replace('#/invite/' + entry.code);
  return true;
}

// After the detour, for the same person only. `live` tells whether the page that asks is still shown.
export async function returnToInvite(back, live = () => true) {
  if (pendingInvite()?.back !== back) return false;
  const entry = await ownDetour();
  if (!live() || entry?.back !== back) return false;
  dropInvite();
  location.replace('#/invite/' + entry.code);
  return true;
}

// `keep`: also a check without an answer leaves the state as it is. Never after a sign-out.
async function refreshState({ keep = false } = {}) {
  let token = null;
  let known = true;
  try {
    token = (await call('/api/auth/session')).csrf;
  } catch (error) {
    known = error.message === 'login_required';
    if (known) dropModDraft();
    // A refused check says nothing about the session. Otherwise (signed out, unreachable) show the signed-out state.
    if (signedIn && (error.message === 'rate_limited' || (keep && error.message === 'unavailable'))) return;
  }
  const shown = person;
  adoptSession(token);
  signedOut = known && token === null;
  // A confirmation or a new password gives the same person another session.
  if (shown && !person) void readPerson();
  void refreshSocialSummary();
}

// Moves the CSRF token, the header link and the counters to one account together. Call it only when
// the page of the previous account is no longer shown: its forms must not act for the new one.
export function adoptSession(token) {
  const other = token !== csrf;
  const left = signedIn && other;
  if (signedIn && token === null) {
    dropInvite();
    dropModDraft();
  }
  csrf = token;
  signedIn = token !== null;
  signedOut = !signedIn;
  // The numbers, the name and the avatar of one person never stay for the next one.
  if (other || !signedIn) {
    forgetCounts();
    person = null;
  }
  const box = document.querySelector('.top-me');
  if (box && (other || !box.firstElementChild)) {
    box.innerHTML = signedIn ? `<a class="auth-link top-bell" id="bell" href="#/me/notifications">${icon('bell')}<b hidden></b></a>${accountHtml}`
      : '<a class="auth-link btn gold nv-in" id="auth-link" href="#/auth/login">Увійти</a>';
  }
  // Notices of one person do not stay for the next one.
  if (other) document.getElementById('toasts')?.replaceChildren();
  paintSocialIndicators();
  if (other) sessionShown({ left });
  if (!document.hidden) setAway(false);
}

// Finds a change of account that no other tab announced. The page of the previous account is redrawn in
// the same step as the token moves. A failed check changes nothing.
export async function syncSession() {
  if (!signedIn) return setAway(false);
  const known = csrf;
  let token = null;
  try {
    token = (await call('/api/auth/session')).csrf;
  } catch (error) {
    if (error.message !== 'login_required') return;
  }
  if (csrf !== known) return;
  if (token !== known) {
    adoptSession(token);
    accountChanged();
  }
  if (!document.hidden) setAway(false);
  void refreshSocialSummary();
}

// Reads again what goes into a form of this person. A GET is answered to whoever the cookie names now, and
// another tab may have signed somebody else in, so the session is checked after the reading.
export async function readOwn(read) {
  const asked = csrf;
  const value = await read();
  if (asked === csrf && (await call('/api/auth/session')).csrf === asked) return value;
  await syncSession();
  throw new Error('forbidden');
}
export const UNCONFIRMED = 'Не вдалося підтвердити, чи збережено. Спробуйте ще раз.';
export const UNSENT = 'Зміни, зроблені під час збереження, ще не збережено.';

// Keep an active session alive; reading pages alone never extends it.
let lastRefresh = Date.now();
function keepAlive() {
  if (!signedIn || Date.now() - lastRefresh < 5 * 60_000) return;
  lastRefresh = Date.now();
  call('/api/auth/refresh', { method: 'POST', withCsrf: true }).catch(syncSession);
}

// «Вийти» in the menu of the avatar leads to the first page of a guest.
async function signOut() {
  try {
    await call('/api/auth/logout', { method: 'POST', withCsrf: true });
  } catch (error) {
    if (error.message !== 'login_required') return toast(esc(message(error.message)));
  }
  accountChanges.postMessage(null);
  // The server has answered: no other check may leave this state unknown.
  adoptSession(null);
  location.hash = '#/';
}

// true: the sign-in works, false: the server has none, null: no answer.
export async function initAuth() {
  try {
    config = await call('/api/auth/config');
  } catch (error) {
    config = null;
    // The site before profiles are switched on answers 404. Anything else is no answer.
    return error.status === 404 ? false : null;
  }
  const top = document.querySelector('.top-in');
  if (top && !top.querySelector('.top-me')) {
    // One wrapper keeps the bell and the avatar together at the right edge.
    const me = document.createElement('span');
    me.className = 'top-me';
    top.append(me);
    bindAccount(me, signOut);
  }
  for (const ev of ['click', 'keydown']) document.addEventListener(ev, keepAlive, { passive: true });
  await refreshState();
  return true;
}

export const authPage = (title, inner) => `<div class="page-head rise"><div><h1>${esc(title)}</h1></div></div>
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

export function providerButtons(purpose) {
  const buttons = [];
  if (config.google) buttons.push(`<button type="button" class="btn" data-provider="google">Google</button>`);
  if (config.wg) buttons.push(`<button type="button" class="btn" data-provider="wg">Wargaming (EU)</button>`);
  return buttons.length ? `<div class="auth-providers" data-purpose="${purpose}">${buttons.join('')}</div>` : '';
}

export function bindProviders(app) {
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

// For the page of a suspended person, which looks signed out: the server ends the session with the pass.
export const forgetSignedIn = () => { if (signedIn) void refreshState(); };

async function viewLogin(app) {
  // Pages send an ended session here: the header must not keep the previous profile.
  if (signedIn) void refreshState();
  app.innerHTML = authPage('Вхід', `<form>
    ${field('email', 'Пошта', 'email', 'autocomplete="username"')}
    ${field('password', 'Пароль', 'password', 'autocomplete="current-password"')}
    <button type="submit">Увійти</button><p class="note" role="status"></p></form>
    ${providerButtons('login')}
    ${wgNameNote()}
    <p class="muted">${config.email_signup ? '<a href="#/auth/register">Реєстрація поштою</a> · <a href="#/auth/forgot">Забули пароль?</a>'
    : 'Новий профіль створюйте через Google або Wargaming. Поштою входять лише ті, хто вже має пароль.'}</p>`);
  bind(app, async ({ email, password }) => {
    try {
      await call('/api/auth/login', { method: 'POST', body: { email, key: await deriveKey(email, password) } });
    } catch (err) {
      // The password was right and the profile is suspended: the server has given a pass instead.
      if (err.message !== 'suspended') throw err;
      await refreshState();
      accountChanges.postMessage(null);
      location.hash = '#/suspended';
      return;
    }
    await refreshState();
    accountChanges.postMessage(null);
    if (!openPendingInvite()) location.hash = '#/me';
  });
  bindProviders(app);
}

// Under the registration, outside its form.
const RULES_LINE = '<p class="muted rules-line">Користуючись профілем, дотримуйтесь <a href="#/rules">правил</a></p>';

function viewEmailStart(app, kind) {
  const register = kind === 'register';
  if (!config.email_signup) {
    app.innerHTML = authPage(register ? 'Реєстрація' : 'Відновлення пароля', `<p class="note">${register
      ? 'Реєстрація поштою поки закрита. Створіть профіль через Google або Wargaming.'
      : 'Листи для відновлення пароля поки не надсилаємо. Увійдіть через Google або Wargaming, якщо додали їх до профілю.'}</p>
      ${providerButtons('login')}${register ? RULES_LINE : ''}
      <p><a href="#/auth/login">До входу</a></p>`);
    bindProviders(app);
    return;
  }
  app.innerHTML = authPage(register ? 'Реєстрація' : 'Відновлення пароля', `<form>
    ${field('email', 'Пошта', 'email', 'autocomplete="email"')}
    <button type="submit">Надіслати посилання</button><p class="note" role="status"></p></form>${register ? RULES_LINE : ''}`);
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
    app.innerHTML = authPage('Посилання', `<p class="note">${esc(message(err.message))}</p>`);
    return;
  }
  history.replaceState(null, '', '#/auth/link');
  const title = reset ? 'Новий пароль' : info.purpose === 'link_email' ? 'Додати пошту' : 'Завершення реєстрації';
  app.innerHTML = authPage(title, `<form><p>${esc(info.email)}</p>
    ${passwordFields('new-password')}
    <button type="submit">Зберегти</button><p class="note" role="status"></p></form>`);
  bind(app, async ({ password }) => {
    if (password.length < 10) throw new Error('bad_request');
    const result = await call('/api/auth/email/complete', {
      method: 'POST', body: { token, key: await deriveKey(info.email, password) }, withCsrf: info.purpose === 'link_email',
    });
    await refreshState();
    location.hash = `#/auth/result/${result.result}`;
  });
}

// Shown before the first game is linked: its nickname becomes visible to other people (ADR-020).
export const wgNameNote = (me) => (config.wg && !me?.games.length ? `<p class="muted small">Якщо ім’я профілю порожнє, ним стане нік першого WG-акаунта. Його бачать друзі й ті, хто може вас знайти, навіть якщо профіль приватний. Змінити ім’я можна в налаштуваннях.</p>` : '');

const date = (ts) => new Date(ts * 1000).toLocaleString('uk-UA');
const PROVIDERS = { email: 'Пошта', google: 'Google', wg: 'Wargaming' };

const TRACKING = {
  collecting: ['good', 'Збір увімкнено'],
  starting: ['warn', 'Збір запускається: чекаємо першого знімка WG'],
  paused: ['warn', 'Збір на паузі'],
  stopped: ['bad', 'Збір вимкнено на сервері'],
};
const REAUTH_CONTEXT = 'tp-reauth-context';
const day = (ts) => new Date(ts * 1000).toLocaleDateString('uk-UA');

function gameCard(g, freshToken) {
  const id = esc(String(g.account_id));
  const name = esc(g.nickname || String(g.account_id));
  const [tone, status] = TRACKING[g.tracking] || ['', g.tracking];
  const primary = g.is_primary
    ? '<span class="tag gold">Основний</span>'
    : `<button type="button" class="btn sm" data-game="primary" data-id="${id}">Зробити основним</button>`;
  const pause = g.tracking === 'paused'
    ? `<button type="button" class="btn sm" data-game="resume" data-id="${id}">${icon('play')}Відновити збір</button>`
    : `<button type="button" class="btn sm" data-game="pause" data-id="${id}">${icon('pause')}Призупинити збір</button>`;
  const unlink = g.wg_login
    ? `<button type="button" class="btn sm danger-t" disabled title="Спершу видаліть WG-вхід цього акаунта">Від’єднати</button>`
    : `<button type="button" class="btn sm danger-t" data-game="unlink" data-id="${id}">Від’єднати</button>`;
  const tokens = g.tokens.map((k) => `<li><span>Ключ від ${esc(date(k.created_at))} · ${k.last_used_at ? 'використано ' + esc(date(k.last_used_at)) : 'ще не використано'}</span>
    <button type="button" class="btn sm danger-t" data-revoke-token="${esc(k.id)}">Відкликати</button></li>`).join('');
  const shown = freshToken && freshToken.account_id === g.account_id
    ? `<div class="token-once"><span>Скопіюйте ключ зараз, його більше не буде показано:</span><code>${esc(freshToken.token)}</code>
       <span class="g-actions"><button type="button" class="btn sm" data-copy-token>Копіювати</button><button type="button" class="btn sm ghost" data-dismiss-token>Приховати</button></span><span role="status"></span>
       <span>Додайте в config.json мода: <code>"account_tokens": {"${id}": "…"}</code></span></div>` : '';
  const canIssue = g.tokens.length < 2;
  const usage = Math.max(0, ...g.tokens.map((key) => key.last_used_at || 0));
  return `<li class="game gcard${g.tracking === 'paused' ? ' paused' : ''}"><header><div class="g-id">${avatar(g.nickname || String(g.account_id), 'sm')}<div><b>${name}</b>
      <span class="muted small">${esc(g.region.toUpperCase())} · слот ${g.slot}${g.last_battle_time ? ' · останній бій ' + esc(day(g.last_battle_time)) : ''}</span></div></div>${primary}</header>
    <div class="g-status"><span class="tag ${tone}"><i class="dot-s"></i>${esc(status)}</span>${g.wg_login ? '<span class="tag">також спосіб входу</span>' : ''}</div>
    ${g.pause_reason ? `<p class="muted small">Причина паузи: ${g.pause_reason === 'manual' ? 'за вибором власника' : 'збір призупинено'}</p>` : ''}
    <div class="g-actions">${pause}${unlink}</div>
    <div class="g-keys"><h4>${icon('puzzle')}Ключі BattleSync <span class="count">${g.tokens.length}/2</span></h4>
      <p class="muted small">${usage ? 'Останнє використання ключа: ' + esc(date(usage)) : g.tokens.length ? 'Мод ще не використав чинні ключі.' : 'Чинного ключа немає.'}</p>
      <ul class="keylist">${tokens}</ul>${shown}
      <button type="button" class="btn sm" data-game="token" data-id="${id}"${canIssue ? '' : ' disabled title="Не більше двох ключів"'}>${icon('plus')}Створити ключ</button>
    </div></li>`;
}

function gamesSection(me, freshToken) {
  const slots = [1, 2].map((slot) => {
    const g = me.games.find((x) => x.slot === slot);
    if (g) return gameCard(g, freshToken);
    const add = config.wg
      ? '<button type="button" class="btn gold sm" data-provider="wg">Додати WG-акаунт</button>'
      : '<span class="muted">Прив’язка WG недоступна.</span>';
    return `<li class="game gcard free empty">${icon('link')}<div><b>Слот ${slot} вільний</b><span class="muted small">Прив’яжіть другий акаунт через вхід Wargaming.</span></div><span class="auth-providers" data-purpose="link">${add}</span></li>`;
  }).join('');
  return `<section class="me-panel"><div class="me-sec"><h2>WG-акаунти</h2><span class="count">${me.games.length}/2</span></div>
    <ul class="games">${slots}</ul>
    <p class="muted small">Прив’язка підтверджується входом через Wargaming і додає також WG-вхід. Від’єднання зберігає історію приватною і зупиняє збір.</p>
    ${wgNameNote(me)}</section>`;
}

const CONFIRM = {
  pause: 'Призупинити збір? Бої, зіграні під час паузи, не потраплять в історію TankPulse.',
  unlink: unlinkText,
};
const UNLINK = 'Від’єднати акаунт? Історія збережеться прихованою, збір зупиниться, ключі BattleSync буде відкликано.';

// The consent to the rating of all players belongs to the profile and stays without the account.
async function unlinkText() {
  const stays = 'згода на рейтинг усіх гравців лишиться й діятиме для наступного основного акаунта. Вийти можна в самому рейтингу.';
  try {
    const { categories } = await call('/api/me/privacy');
    const joined = categories.some(({ category, level }) => category === 'leaderboard' && level === 'public');
    return joined ? `${UNLINK} Ваша ${stays}` : UNLINK;
  } catch {
    return `${UNLINK} Якщо ви берете участь у рейтингу всіх гравців, ${stays}`;
  }
}

function reauthDialog(app, me, action, resume) {
  const dialog = document.createElement('dialog');
  dialog.className = 'me-dialog';
  dialog.setAttribute('aria-label', 'Підтвердьте особу');
  const methods = me.identities.filter((i) => i.provider === 'email' || config[i.provider]);
  dialog.innerHTML = `<h2>Підтвердьте особу</h2><p>Підтвердження діє 15 хвилин. Після нього підтвердьте початкову дію.</p>
    <div class="me-filters">${methods.filter((i) => i.provider !== 'email').map((i) =>
      `<button type="button" data-identity="${esc(i.id)}">${esc(i.label)}</button>`).join('')}</div>
    ${methods.some((i) => i.provider === 'email') ? `<form data-reauth-password>
      ${field('password', 'Пароль', 'password', 'autocomplete="current-password" maxlength="128"')}
      <button type="submit">Підтвердити паролем</button></form>` : ''}
    <p role="status"></p><form method="dialog"><button>Скасувати</button></form>`;
  app.append(dialog);
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
  const status = dialog.querySelector('[role=status]');
  const verify = async (fn) => {
    const buttons = [...dialog.querySelectorAll('button:not(form[method=dialog] button)')];
    buttons.forEach((b) => { b.disabled = true; });
    status.textContent = 'Зачекайте…';
    try { await fn(); } catch (error) { status.textContent = message(error.message); }
    finally { buttons.forEach((b) => { b.disabled = false; }); }
  };
  dialog.querySelector('[data-reauth-password]')?.addEventListener('submit', (event) => {
    event.preventDefault();
    verify(async () => {
      const email = methods.find((i) => i.provider === 'email');
      const input = event.target.elements.password;
      const password = input.value;
      input.value = '';
      const key = await deriveKey(email.label, password);
      if (!dialog.open || !app.isConnected) return;
      await call('/api/auth/reauth/password', { method: 'POST', body: { identity_id: email.id, key }, withCsrf: true });
      await refreshState();
      if (!dialog.open || !app.isConnected) return;
      dialog.close();
      resume();
    });
  });
  dialog.querySelectorAll('[data-identity]').forEach((button) => button.addEventListener('click', () => verify(async () => {
    const identity = methods.find((i) => i.id === button.dataset.identity);
    const { url } = await call(`/api/auth/reauth/${identity.provider}/start`, {
      method: 'POST', withCsrf: true, body: { identity_id: identity.id },
    });
    if (!dialog.open || !app.isConnected) return;
    sessionStorage.setItem(REAUTH_CONTEXT, JSON.stringify({
      at: Date.now(), user: me.user.public_id, route: location.hash, action,
    }));
    location.assign(url);
  })));
}

// The panel of moderation opens only after a sign-in through the Google written in the role. The same way
// back as for the other confirmations: to the address that asked.
export async function confirmByGoogle(identity, user) {
  const { url } = await call('/api/auth/reauth/google/start', { method: 'POST', withCsrf: true, body: { identity_id: identity } });
  try {
    sessionStorage.setItem(REAUTH_CONTEXT, JSON.stringify({ at: Date.now(), user, route: location.hash, action: '' }));
  } catch { /* a blocked storage: the result page leads to the profile */ }
  location.assign(url);
}

let returnedAction;
export async function viewAccount(app, section, freshToken = null) {
  let me;
  app.innerHTML = '<section class="me-panel"><p class="muted" role="status">Завантаження…</p></section>';
  try {
    me = await call('/api/auth/me');
  } catch (err) {
    if (!app.isConnected) return;
    if (err.message === 'login_required') {
      location.hash = '#/auth/login';
      return;
    }
    app.innerHTML = `<section class="me-panel"><p class="note">${esc(message(err.message))}</p>
      <button type="button" class="btn" data-action="retry">Спробувати ще раз</button></section>`;
    app.querySelector('[data-action="retry"]').addEventListener('click', () => viewAccount(app, section));
    return;
  }
  if (!app.isConnected) return;
  // Somebody else may have signed in here, or the role may be gone.
  dropModDraft(me.staff && me.user.public_id);
  const hasEmail = me.identities.some((i) => i.provider === 'email');
  const hasPassword = hasEmail;
  const GLYPH = { email: icon('mail'), wg: icon('tank'), google: '<b class="g-letter">G</b>' };
  const identities = me.identities.map((i) => `<li><span class="r-ico ${esc(i.provider)}" aria-hidden="true">${GLYPH[i.provider] || icon('user')}</span>
    <div><span><b>${esc(PROVIDERS[i.provider])}</b>${i.provider === 'email' && hasPassword ? ' <span class="tag">пароль</span>' : ''}</span>
      <span class="muted small">${i.label === PROVIDERS[i.provider] ? 'Підтверджений вхід' : esc(i.label)}${i.created_at ? ' · додано ' + esc(day(i.created_at)) : ''}</span></div>
    ${me.identities.length > 1 ? `<button type="button" class="btn sm danger-t" data-remove="${esc(i.id)}">${icon('x')}Видалити</button>` : '<span class="tag gold">єдиний спосіб входу</span>'}</li>`).join('');
  const sessions = me.sessions.map((s) => `<li class="${s.current ? 'current' : ''}"><span class="r-ico ${s.current ? 'now' : ''}" aria-hidden="true">${icon('monitor')}</span>
    <div><span><b>${s.current ? 'Цей пристрій' : 'Інший пристрій'}</b>${s.current ? ' <span class="tag good">поточна</span>' : ''}</span>
    <span class="muted small">вхід ${esc(date(s.issued_at))} · активність ${esc(date(s.last_seen_at))}</span></div>
    <button type="button" class="btn sm" data-revoke="${esc(s.family)}">Завершити</button></li>`).join('');
  app.innerHTML = section === 'games' ? gamesSection(me, freshToken) : `
    <section class="me-panel sec-status ${me.recent ? 'ok' : 'old'}"><div class="reauth ${me.recent ? 'ok' : 'old'}"><span class="r-badge">${icon(me.recent ? 'shield' : 'lock')}</span>
      <div><h2>Безпека</h2><b>${me.recent ? 'Особу підтверджено нещодавно' : 'Підтвердження особи застаріло'}</b>
        <span class="muted small">${me.recent ? 'Чутливі дії доступні 15 хвилин після входу чи підтвердження.' : 'Чутливі дії (ключі BattleSync, від’єднання, способи входу) попросять підтвердити особу.'}</span></div>
      <span class="tag ${me.recent ? 'good' : 'warn'}">${me.recent ? 'активне' : 'потрібне підтвердження'}</span></div>
      <div class="sec-facts"><div><span class="muted small">Способи входу</span><b>${me.identities.length}</b></div>
        <div><span class="muted small">Активні сесії</span><b>${me.sessions.length}</b></div>
        <div><span class="muted small">Ігрові акаунти</span><b>${me.games.length}/2</b></div></div>
      ${config.moderation ? `<ul class="rows"><li data-public-id><span class="r-ico" aria-hidden="true">${icon('user')}</span>
        <div><span><b>Ваш id профілю</b></span><span class="muted small">${esc(me.user.public_id)}</span></div>
        <button type="button" class="btn sm" data-copy-id>${icon('copy')}Копіювати</button></li></ul>` : ''}</section>
    <section class="me-panel"><div class="me-sec"><h2>Способи входу</h2><span class="count">${me.identities.length}</span></div><ul class="rows">${identities}</ul>
      ${providerButtons('link') ? '<p class="muted small">Додати ще один спосіб входу:</p>' : ''}${providerButtons('link')}${wgNameNote(me)}
      ${hasEmail ? '' : !config.email_signup ? '<p class="muted small">Додати пошту поки не можна: листи ще не надсилаємо.</p>' : `<form class="auth-form" data-form="link-email">${field('email', 'Додати пошту', 'email', 'autocomplete="email"')}
        <button type="submit" class="btn gold">Надіслати підтвердження</button><p class="note"></p></form>`}</section>
    ${hasEmail ? `<section class="me-panel"><div class="me-sec"><h2>Зміна пароля</h2></div><form class="auth-form" data-form="password">
      ${field('current', 'Поточний пароль', 'password', 'autocomplete="current-password"')}
      ${passwordFields('new-password')}
      <button type="submit" class="btn gold">Змінити</button><p class="note"></p></form></section>` : ''}
    <section class="me-panel"><div class="me-sec"><h2>Сесії</h2><span class="count">${me.sessions.length}</span></div><ul class="rows">${sessions}</ul>
      <div class="row-btns"><button type="button" class="btn" data-action="logout">${icon('back')}Вийти</button>
      <button type="button" class="btn danger" data-action="logout-all">${icon('x')}Вийти з усіх пристроїв</button></div></section>`;
  let rechecked = false;
  const actionButtons = new Map();
  const protect = (action, execute, confirmation, recent = true) => {
    let asking = false;
    const run = async (afterProof = false) => {
      if (asking) return;
      asking = true;
      const prompt = (typeof confirmation === 'function' ? await confirmation() : confirmation)
        || (afterProof && action.startsWith('token:') ? 'Створити ключ BattleSync?' : null);
      asking = false;
      if (!app.isConnected || (prompt && !confirm(prompt))) return;
      try { await execute(); }
      catch (err) {
        if (err.message === 'reauth_required') reauthDialog(app, me, action, () => run(true));
        else toast(esc(message(err.message)));
      }
    };
    const start = () => {
      if (recent && !me.recent && !rechecked) reauthDialog(app, me, action, () => { rechecked = true; run(true); });
      else run();
    };
    actionButtons.set(action, run);
    return start;
  };
  app.querySelectorAll('[data-provider]').forEach((b, i) => {
    b.addEventListener('click', protect(`provider:${b.dataset.provider}:${i}`, () => startProvider(b.dataset.provider, 'link'),
      'Додати вибраний спосіб входу?'));
  });
  const linkForm = app.querySelector('[data-form="link-email"]');
  if (linkForm) {
    linkForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const note = linkForm.querySelector('.note');
      protect('link-email', async () => {
        await call('/api/auth/email/link', { method: 'POST', body: { email: linkForm.elements.email.value }, withCsrf: true });
        note.textContent = 'Якщо адресу можна додати, ми надіслали лист.';
      }, 'Надіслати підтвердження на цю адресу?')();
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
        accountChanges.postMessage(null);
        note.textContent = 'Пароль змінено, інші сесії завершено.';
      } catch (err) {
        note.textContent = message(err.message);
      }
    });
  }
  const act = async (fn) => {
    try {
      const issued = await fn();
      await refreshState();
      if (!app.isConnected) return;
      if (signedIn) viewAccount(app, section, issued);
      else location.hash = '#/auth/login';
    } catch (err) {
      if (err.message === 'reauth_required') throw err;
      toast(esc(message(err.message)));
    }
  };
  app.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', protect(`identity:${b.dataset.remove}`, () => act(async () => {
    await call('/api/auth/identities/remove', { method: 'POST', body: { id: b.dataset.remove }, withCsrf: true });
  }), 'Видалити цей спосіб входу?')));
  app.querySelectorAll('[data-game]').forEach((b) => {
    const kind = b.dataset.game;
    const account = { region: 'eu', account_id: Number(b.dataset.id) };
    b.addEventListener('click', protect(`${kind}:${account.account_id}`, async () => {
      if (b.disabled) return;
      b.disabled = true;
      try {
        await act(async () => {
          if (kind === 'token') {
            const { token } = await call('/api/auth/games/tokens/create', { method: 'POST', body: account, withCsrf: true });
            return { account_id: account.account_id, token };
          }
          await call('/api/auth/games/' + kind, { method: 'POST', body: account, withCsrf: true });
          accountChanges.postMessage(null);
          if (kind === 'unlink' || kind === 'primary') app.dispatchEvent(new Event('me-game-change', { bubbles: true }));
          toast(esc({ primary: 'Основний акаунт змінено.', pause: 'Збір призупинено.', resume: 'Збір відновлено.', unlink: 'Акаунт від’єднано.' }[kind]));
        });
      } finally { b.disabled = false; }
    }, CONFIRM[kind], ['token', 'unlink'].includes(kind)));
  });
  app.querySelectorAll('[data-revoke-token]').forEach((b) => b.addEventListener('click', () => {
    if (!confirm('Відкликати ключ? Мод із цим ключем більше не зможе надсилати бої.')) return;
    act(async () => {
      await call('/api/auth/games/tokens/revoke', { method: 'POST', body: { id: b.dataset.revokeToken }, withCsrf: true });
      toast('Ключ відкликано.');
    });
  }));
  app.querySelectorAll('[data-revoke]').forEach((b) => b.addEventListener('click', () => act(() =>
    call('/api/auth/sessions/revoke', { method: 'POST', body: { id: b.dataset.revoke }, withCsrf: true }))));
  app.querySelector('[data-action="logout"]')?.addEventListener('click', () => act(async () => {
    await call('/api/auth/logout', { method: 'POST', withCsrf: true });
    accountChanges.postMessage(null);
  }));
  app.querySelector('[data-action="logout-all"]')?.addEventListener('click', () => act(async () => {
    await call('/api/auth/logout-all', { method: 'POST', withCsrf: true });
    accountChanges.postMessage(null);
  }));
  app.querySelector('[data-copy-id]')?.addEventListener('click', async ({ currentTarget }) => {
    try {
      await navigator.clipboard.writeText(me.user.public_id);
      flashCopied(currentTarget);
      toast('Id профілю скопійовано.');
    } catch { toast('Не вдалося скопіювати. Виділіть id і скопіюйте вручну.'); }
  });
  const tokenBox = app.querySelector('.token-once');
  tokenBox?.querySelector('[data-copy-token]').addEventListener('click', async () => {
    const status = tokenBox.querySelector('[role=status]');
    try {
      await navigator.clipboard.writeText(tokenBox.querySelector('code').textContent);
      status.textContent = 'Ключ скопійовано.';
    } catch { status.textContent = 'Виділіть і скопіюйте ключ вручну.'; }
  });
  tokenBox?.querySelector('[data-dismiss-token]').addEventListener('click', () => tokenBox.remove());
  if (returnedAction) {
    const pending = returnedAction;
    returnedAction = null;
    if (pending.user === me.user.public_id && pending.route === location.hash && me.recent) {
      const run = actionButtons.get(pending.action);
      if (run) run(true);
      else if (pending.action === 'link-email') app.querySelector('[data-form="link-email"] input')?.focus();
    }
  }
}

export async function viewAuthRoute(app, section, arg) {
  if (!config) {
    app.innerHTML = authPage('Вхід', '<p class="muted">Вхід поки недоступний.</p>');
    return;
  }
  if (arg && (section === 'verify' || section === 'reset')) return viewToken(app, arg, section === 'reset');
  if (section === 'register' || section === 'forgot') return viewEmailStart(app, section);
  if (section === 'result') {
    await refreshState({ keep: true });
    if (['registered', 'signed_in', 'linked', 'password_reset'].includes(arg)) accountChanges.postMessage(null);
    let pending = null;
    try {
      pending = sessionStorage.getItem(REAUTH_CONTEXT);
      sessionStorage.removeItem(REAUTH_CONTEXT);
    } catch { /* a blocked storage has no continuation */ }
    if (signedIn && pending) {
      let context;
      try { context = JSON.parse(pending); } catch { /* Discard an invalid continuation. */ }
      if (context && Date.now() - context.at < 600_000 && /^#\/me\/((games|security)(\/\d+)?|moderation(\/(appeals|people|log|team|case\/[0-9a-f]{10}))?)$/.test(context.route)) {
        // The panel of moderation has no action to repeat: the person presses again after looking.
        if (arg === 'reauthenticated' && !context.route.startsWith('#/me/moderation')) returnedAction = context;
        else toast(esc(message(arg)));
        location.replace(context.route);
        return;
      }
    }
    if (signedIn && (arg === 'signed_in' || arg === 'registered' ? openPendingInvite() : arg === 'linked' && await returnToInvite('game', () => app.isConnected))) {
      toast(esc(message(arg)));
      return;
    }
    app.innerHTML = authPage('Вхід', `<p class="note">${esc(message(arg))}</p>
      <p><a href="${signedIn ? '#/me' : '#/auth/login'}">${signedIn ? 'До профілю' : 'До входу'}</a></p>`);
    // A linking that did not happen still leaves the way back to the invitation that waits for it.
    const shown = app.querySelector('.auth');
    const invite = signedIn && await inviteWayBack('games');
    if (invite && shown.isConnected) shown.insertAdjacentHTML('beforeend', `<p><a href="#/invite/${invite}">До запрошення</a></p>`);
    return;
  }
  return viewLogin(app);
}
