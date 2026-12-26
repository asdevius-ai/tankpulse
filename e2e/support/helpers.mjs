import { expect } from '@playwright/test';
import { issueSession } from '../../worker/src/sessions.js';
import { userStore } from '../../worker/src/users.js';

export const PASSWORD = 'correct horse battery';
export const SESSION_COOKIE = '__Host-tankpulse';
const GOOGLE_ISSUER = 'https://accounts.google.com';

// --- browser contexts ---------------------------------------------------------------------

// Playwright removes a handler (unroute, `times`) while a request may still be passing through it, and
// now and then that request is then handled twice («Route is already handled!»). Here a handler that is
// over stays and lets every request through.
function keepRoutes(page) {
  const route = page.route.bind(page);
  const handlers = [];
  page.route = (url, answer, { times = Infinity } = {}) => {
    const own = { url: String(url), answer, left: times };
    handlers.push(own);
    return route(url, (request) => (own.left-- > 0 ? answer(request) : request.fallback()));
  };
  page.unroute = async (url, answer) => {
    for (const own of handlers) if (own.url === String(url) && (!answer || own.answer === answer)) own.left = 0;
  };
}

// Every context gets the same guard: other origins are aborted and recorded, and the two
// browser-visible provider pages (Google consent, WG OpenID) are answered locally with a
// redirect to the Worker's own callback, exactly where the real providers would send the user.
export async function installGuards(context, app) {
  context.external = [];
  context.allowExternal = false;
  // confirm() prompts of the account page are accepted and logged, so tests can assert the wording.
  context.dialogs = [];
  context.on('page', (page) => {
    keepRoutes(page);
    page.on('dialog', async (d) => { context.dialogs.push(d.message()); await d.accept(); });
  });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === app.origin || url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
    context.external.push(url.origin);
    return route.abort('blockedbyclient');
  });
  const redirect = (route, location) => route.fulfill({ status: 302, headers: { location, 'cache-control': 'no-store' } });
  await context.route('https://accounts.google.com/o/oauth2/v2/auth**', (route) => {
    const u = new URL(route.request().url());
    const { google } = app.provider;
    const callback = new URL(u.searchParams.get('redirect_uri'));
    app.state.nonce = u.searchParams.get('nonce');
    callback.searchParams.set('state', google.state ?? u.searchParams.get('state'));
    if (google.mode === 'cancel') callback.searchParams.set('error', 'access_denied');
    else callback.searchParams.set('code', 'synthetic-code');
    app.provider.lastCallback = callback.href;
    return redirect(route, callback.href);
  });
  await context.route('https://eu.wargaming.net/id/openid/**', (route) => {
    const callback = new URL(app.state.redirect);
    if (app.provider.wg.mode === 'cancel') callback.searchParams.set('status', 'error');
    else {
      callback.searchParams.set('status', 'ok');
      callback.searchParams.set('access_token', 'a'.repeat(40));
      callback.searchParams.set('nickname', 'Forged');
      callback.searchParams.set('account_id', String(app.state.wgAccount));
      callback.searchParams.set('expires_at', '1');
    }
    app.provider.lastCallback = callback.href;
    return redirect(route, callback.href);
  });
}

// Answers the first matching request only.
export const routeOnce = (page, url, answer) => page.route(url, answer, { times: 1 });

export const freshProvider = () => ({ google: { mode: 'approve', state: null }, wg: { mode: 'approve' }, lastCallback: null });

// --- seeded users (in-process, never a production hook) ------------------------------------

// Creates a user the way the Worker would after a verified sign-in, then issues a session.
// Games are linked without a WG login unless wgLogin is set.
export async function seedUser(app, { google, wgLogin, games = [] } = {}) {
  const store = userStore(app.env);
  const wgProof = wgLogin && { provider: 'wg', region: 'eu', accountId: wgLogin, nickname: 'P' + wgLogin };
  // With both given, the user registers with Google and later adds the WG login (and game).
  const proof = wgProof && !google
    ? wgProof
    : { provider: 'google', issuer: GOOGLE_ISSUER, sub: google ?? 'g-' + crypto.randomUUID() };
  if (wgLogin) app.world.add(wgLogin);
  const reg = store.registration(proof);
  await app.env.DB.batch(reg.statements);
  if (wgProof && proof !== wgProof) await app.env.DB.batch(store.addIdentity(reg.userId, wgProof));
  for (const id of games) {
    app.world.add(id);
    await app.env.DB.batch(store.linkGame(reg.userId, { provider: 'wg', region: 'eu', accountId: id, nickname: 'P' + id }));
  }
  const cookie = (await issueSession(app.env, reg.userId)).split(';')[0].slice(SESSION_COOKIE.length + 1);
  return { userId: reg.userId, publicId: reg.publicId, cookie };
}

// A second, independent session of the same user (another browser or device).
export async function extraSession(app, user) {
  const value = (await issueSession(app.env, user.userId)).split(';')[0].slice(SESSION_COOKIE.length + 1);
  return { ...user, cookie: value };
}

export const cookieFor = (app, user) => ({
  name: SESSION_COOKIE, value: user.cookie, url: app.origin, secure: true, httpOnly: true, sameSite: 'Lax',
});

// --- time ----------------------------------------------------------------------------------
// The server reads stored timestamps, so "later" is made by moving them back: no real waiting
// and no clock patching of the process that runs Playwright.
export const age = {
  // The sign-in is older, the session itself is still in use.
  signIn: (app, seconds) => app.db.prepare('UPDATE sessions SET issued_at = issued_at - ?').run(seconds),
  // Nothing happened on the session for this long.
  idle: (app, seconds) => app.db.prepare('UPDATE sessions SET issued_at = issued_at - ?1, last_seen_at = last_seen_at - ?1').run(seconds),
  // The whole session lived this much longer ago, so its absolute lifetime may have ended.
  lifetime: (app, seconds) => app.db.prepare('UPDATE sessions SET issued_at = issued_at - ?1, last_seen_at = last_seen_at - ?1, expires_at = expires_at - ?1').run(seconds),
  mailLinks: (app, seconds) => app.db.prepare('UPDATE auth_attempts SET created_at = created_at - ?1, expires_at = expires_at - ?1').run(seconds),
};
export const RECENT_PLUS = 16 * 60; // past the 15 minute fresh-sign-in window

// --- UI flows ------------------------------------------------------------------------------

export const count = (app, sql, ...args) => app.db.prepare(sql).get(...args).n;

export async function registerByEmail(page, app, email, password = PASSWORD) {
  app.env.EMAIL_ALLOWLIST = [app.env.EMAIL_ALLOWLIST, email].filter(Boolean).join(',');
  await page.goto('/#/auth/register');
  await page.getByLabel('Пошта').fill(email);
  await page.getByRole('button', { name: 'Надіслати посилання' }).click();
  await expect(page.locator('.note')).toContainText('надіслали лист');
  await page.goto(mailLink(app, 'verify'));
  await page.getByLabel(/Пароль/).fill(password);
  await page.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.locator('.note')).toContainText('Профіль створено, ви увійшли.');
}

export function mailLink(app, kind) {
  const mail = app.mail.at(-1);
  expect(mail, 'no mail was sent').toBeTruthy();
  const m = mail.text.match(new RegExp(`#/auth/${kind}/([A-Za-z0-9_-]{43})`));
  expect(m, `no ${kind} link in the mail`).toBeTruthy();
  return '/' + m[0];
}

export async function loginByEmail(page, email, password = PASSWORD) {
  await page.goto('/#/auth/login');
  await page.getByLabel('Пошта').fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Увійти', exact: true }).click();
}

// Starts a provider from the login page or the account page; the context route answers.
export async function viaProvider(page, app, provider, { account, nickname, sub, email, purpose = 'login' } = {}) {
  if (provider === 'wg') {
    app.state.wgAccount = account;
    app.state.nickname = nickname ?? 'P' + account;
    app.world.add(account);
  } else {
    app.state.googleClaims = { sub, ...(email ? { email, email_verified: true } : {}) };
  }
  const label = provider === 'google' ? 'Google' : 'Wargaming (EU)';
  if (purpose === 'login') await page.goto('/#/auth/login');
  await page.getByRole('button', { name: label, exact: true }).click();
  await page.waitForURL(/#\/auth\/result\//);
}

// A same-origin API call from inside the page, with the session cookie and the CSRF token.
export async function apiPost(page, path, body) {
  await ready(page);
  return page.evaluate(async ([p, b]) => {
    const csrf = (await (await fetch('/api/auth/session')).json()).csrf;
    const res = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify(b) });
    return { status: res.status, body: await res.json().catch(() => null) };
  }, [path, body]);
}

// Pages opened without a URL cannot make same-origin requests yet.
async function ready(page) {
  if (page.url() === 'about:blank') await page.goto('/');
}

// Any method, with the CSRF token of the page's session (PATCH for /api/me).
export async function apiSend(page, method, path, body) {
  await ready(page);
  return page.evaluate(async ([m, p, b]) => {
    const csrf = (await (await fetch('/api/auth/session')).json()).csrf;
    const res = await fetch(p, { method: m, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify(b) });
    return { status: res.status, body: await res.json().catch(() => null) };
  }, [method, path, body]);
}

export const apiGet = async (page, path) => ready(page).then(() => page.evaluate(async (p) => {
  const res = await fetch(p);
  return { status: res.status, body: await res.json().catch(() => null) };
}, path));

export const key = (account_id) => ({ region: 'eu', account_id });

// --- BattleSync ----------------------------------------------------------------------------

export function battleBody(account, arena, ts = Math.floor(Date.now() / 1000) - 50, extra = {}) {
  return { schema: 1, mod: '0.4.0', key: { arena_unique_id: String(arena), account_id: account },
    summary: { tank_id: 1, ts, bonus_type: 1, wins: 1, losses: 0, damage: 1000, spotted: 0, frags: 0, def: 0,
      survived: 0, xp: 500, ...extra } };
}

export async function sendBattle(request, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token !== undefined) headers.Authorization = 'Bearer ' + token;
  const res = await request.post('/battle', { data: body, headers });
  return { status: res.status(), body: await res.json().catch(() => null) };
}

// A tracker record for a game, as the poller or the mod would have written it.
export function addRecord(app, accountId, ts = Math.floor(Date.now() / 1000) - 3600) {
  app.db.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source)
    VALUES (?,1,?,1,1,0,500,0,0,0,1,100,?, 'api')`).run(accountId, ts, ts + 30);
  app.db.prepare('UPDATE players SET rec_battles = rec_battles + 1, rec_records = rec_records + 1, rec_single = rec_single + 1 WHERE account_id=?').run(accountId);
}

// --- keyboard ------------------------------------------------------------------------------

// Enter held down on a control: the second press is the repeat that a keyboard sends on its own.
export async function holdEnter(page, control) {
  await control.focus();
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
}

// Two frames: a barrier with no clock in it, for what the page does right after an answer.
export const settle = (page) => page.evaluate(() => new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); }));

// Waits until the page has got every one of these reads that the trigger leads to, and has drawn what
// follows from them. Two frames are a barrier with no clock in it.
export async function readAll(page, patterns, trigger) {
  const reads = patterns.map((pattern) => page.waitForResponse(pattern));
  await trigger();
  for (const response of await Promise.all(reads)) await response.finished();
  await settle(page);
}
// The lists that tell the relation with a person after a lost answer.
export const RELATION_LISTS = ['**/api/me/blocks', '**/api/me/friends', '**/api/me/friend-requests?direction=incoming', '**/api/me/friend-requests?direction=outgoing'];

// --- look and motion ----------------------------------------------------------------------

export const setHidden = (page, hidden) => page.evaluate((value) => {
  if (value) Object.defineProperty(document, 'hidden', { value: true, configurable: true });
  else delete document.hidden;
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);

// Everything that starts to move inside the profile, both script and stylesheet animations.
export async function recordMotion(page) {
  await page.addInitScript(() => {
    const motion = [];
    const note = (element, frames) => {
      if (element.closest?.('.me-view')) motion.push({ text: element.textContent.trim(), frames });
    };
    const { animate } = Element.prototype;
    Element.prototype.animate = function (frames, options) {
      note(this, frames);
      return animate.call(this, frames, options);
    };
    // The skeleton shimmer is the one endless animation of the site.
    addEventListener('animationstart', (event) => {
      if (event.animationName !== 'shimmer') note(event.target, event.animationName);
    }, true);
    window.takeMotion = () => motion.splice(0);
  });
}
export const still = (page) => expect.poll(() => page.locator('.me-view').evaluate((view) =>
  view.getAnimations({ subtree: true }).filter((animation) => animation.playState === 'running').length)).toBe(0);
// Fonts of other systems are wider than those of Windows: the sections took 24% more on the Linux of the CI.
// `measure` and `scope` are for a page without the menu of the profile.
export async function widerText(page, { measure = '.me-navigation a > span:not([data-incoming-requests]), .me-content .btn', scope = '#sections, #sections *, .me-view, .me-view *', spacing = '.18em' } = {}) {
  // The text itself, line by line: a button that already fills a narrow window grows in height only.
  const width = () => page.locator(measure).evaluateAll((list) => list.reduce((sum, el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return sum + [...range.getClientRects()].reduce((all, rect) => all + rect.width, 0);
  }, 0));
  const before = await width();
  await page.addStyleTag({ content: `${scope} { letter-spacing: ${spacing} !important; }` });
  expect(await width()).toBeGreaterThan(before * 1.24);
}
// The left and right edges of everything that matches lie inside the window, nothing hides behind a scroll.
export async function inReach(page, links) {
  const width = page.viewportSize().width;
  for (const link of await links.all()) {
    const box = await link.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
  }
}
export const fits = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

// --- the menu of the site ------------------------------------------------------------------
// The specs reach the menu only through these, so a new menu changes this block alone. Not here:
// the tabs of the page of one friend and of the moderation panel.

const TABS = { overview: 'me', stats: 'me', battles: 'me', friends: 'friends', ratings: 'ratings' };
const OWN = { overview: 'Огляд', stats: 'Статистика', battles: 'Бої' };
const ACCOUNT = { games: 'WG-акаунти', settings: 'Налаштування', security: 'Безпека' };
const FRIENDS_TABS = { friends: 'Список', requests: 'Запити', find: 'Знайти', blocks: 'Заблоковані' };
const BOARDS = { friends: 'Друзі', all: 'Усі гравці' };

// The header. A guest has the link «Увійти», the others the bell and the avatar with its menu.
export const signInLink = (page) => page.locator('#auth-link');
export const accountButton = (page) => page.locator('#account');
export const accountMenu = (page) => page.locator('#account-menu');
export const expectSignedIn = async (page) => {
  await expect(accountButton(page)).toBeVisible();
  await expect(accountButton(page)).toHaveAccessibleName(/^Ваш акаунт/);
};
export const expectSignedOut = (page) => expect(signInLink(page)).toHaveText('Увійти');
export async function openAccountMenu(page) {
  await accountButton(page).click();
  await expect(accountMenu(page)).toBeVisible();
}
// The name of the person in the menu of the avatar, also while the menu is closed.
export const accountName = (page) => accountMenu(page).locator('[data-account-name]');
export const accountDot = (page) => accountButton(page).locator('.nv-dot');
export const bell = (page) => page.locator('#bell');
export const bellNumber = (page) => bell(page).locator('b');
export const shield = (page) => page.locator('#staff-link');
export async function openModeration(page) {
  await openAccountMenu(page);
  await shield(page).click();
}
export const headerLinks = (page) => page.locator('.top .auth-link:visible');
export const siteMenu = (page) => page.getByRole('navigation', { name: 'Головне меню' });
export const siteLinks = (page) => siteMenu(page).getByRole('link');
export const siteTab = (page, key) => page.locator(`.tabs [data-tab="${key}"]`);
export const currentSiteLink = (page) => page.locator('.tabs a.on');
export const statusLine = (page) => page.locator('#status');

// The row of sections under the header.
export const sectionRow = (page) => page.locator('#sections');
export const sectionLink = (page, key) => (ACCOUNT[key] ? sectionRow(page).getByRole('link', { name: ACCOUNT[key], exact: true })
  : OWN[key] ? sectionRow(page).getByRole('link', { name: OWN[key], exact: true }) : siteTab(page, TABS[key]));
// As a person would: the tab first, or the menu of the avatar.
export async function openSection(page, key) {
  if (ACCOUNT[key]) {
    await openAccountMenu(page);
    return accountMenu(page).getByRole('link', { name: ACCOUNT[key], exact: true }).click();
  }
  if (OWN[key] && key !== 'overview' && await sectionLink(page, key).count()) return sectionLink(page, key).click();
  await siteTab(page, TABS[key]).click();
  if (OWN[key] && key !== 'overview') await sectionLink(page, key).click();
}
export const currentSection = (page) => sectionRow(page).locator('[aria-current=page]');
export async function expectSection(page, key) {
  await expect(currentSection(page)).toHaveCount(1);
  await expect(sectionLink(page, key)).toHaveAttribute('aria-current', TABS[key] && !OWN[key] ? 'true' : 'page');
}
export const friendsNumber = (page) => siteTab(page, 'friends').locator('[data-incoming-requests]');

// Numbers and dots of requests and notices that are shown anywhere.
export const shownNumbers = (page) => page.locator('[data-incoming-requests]:not([hidden]), #bell b:not([hidden])');
export const shownRequestMarks = (page) => page.locator('[data-incoming-requests]:not([hidden])');

// The sections of «Друзі» and the two boards of «Рейтинги».
export const friendsTab = (page, key) => sectionRow(page).getByRole('link', { name: new RegExp('^' + FRIENDS_TABS[key]) });
export const friendsTabNumber = (page, key) => (key === 'friends' ? page.locator('[data-friends-total]') : friendsTab(page, key).locator('[data-incoming-requests]'));
export const openFriendsTab = (page, key) => friendsTab(page, key).click();
export const expectFriendsTab = (page, key) => expect(friendsTab(page, key)).toHaveAttribute('aria-current', 'page');
export const ratingsTab = (page, key) => sectionRow(page).getByRole('link', { name: BOARDS[key], exact: true });
export const openBoard = (page, key) => ratingsTab(page, key).click();
export const expectBoard = (page, key) => expect(ratingsTab(page, key)).toHaveAttribute('aria-current', 'page');

// Every link and tab of the profile that a width check goes over.
export const menuLinks = (page) => page.locator('#sections a');

// --- people for the ratings (Phase 07.4), written straight to the database ------------------

const DAY = 86400;
// One record of many battles in tank 49, `days` days ago. The poll writes such a record when a person
// played more than one battle between two readings. Changing rec_records marks the ready sums stale.
export function addBattles(app, accountId, { battles, wins = battles / 2, damage, days = 1, frags = battles, spotted = battles, survived = battles / 4, xp = battles * 600 }) {
  const ts = Math.floor(Date.now() / 1000) - days * DAY;
  app.db.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source)
    VALUES (?,49,?,?,?,?,?,?,?,0,?,?,?,'api')`).run(accountId, ts, battles, wins, battles - wins, battles * damage, spotted, frags, survived, xp, ts + 30);
  app.db.prepare('UPDATE players SET rec_battles = rec_battles + ?2, rec_records = rec_records + 1 WHERE account_id = ?1').run(accountId, battles);
}

export function befriend(app, a, b, accepted = Math.floor(Date.now() / 1000) - 40 * DAY) {
  const [lo, hi] = [a.userId, b.userId].sort();
  app.db.prepare(`INSERT INTO friendships(user_lo,user_hi,status,requested_by,created_at,updated_at,accepted_at)
    VALUES (?,?,'accepted',?,?,?,?)`).run(lo, hi, a.userId, accepted, accepted, accepted);
}

export const setProfile = (app, user, { name = null, bio = '' } = {}) =>
  app.db.prepare('UPDATE user_profiles SET display_name = ?, bio = ? WHERE user_id = ?').run(name, bio, user.userId);

export function setLevels(app, user, level, ...categories) {
  for (const category of categories) app.db.prepare('UPDATE user_privacy SET level = ? WHERE user_id = ? AND category = ?').run(level, user.userId, category);
}

export const gameCard = (page, nickname) => page.locator('li.game', { hasText: nickname });
export const startLink = async (page, provider) => (await apiPost(page, `/api/auth/${provider}/start`, { purpose: 'link' })).body.url;
