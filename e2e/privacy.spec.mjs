// Isolation between two profiles and an anonymous visitor, direct API requests, CSRF and Origin.
// Security rules are not relaxed for the tests: requests carry real cookies, tokens and Origin.
import { test, expect } from './fixtures.mjs';
import { SESSION_COOKIE, apiGet, apiPost, count, key } from './support/helpers.mjs';

test.use({ trace: 'off' });

const json = { 'Content-Type': 'application/json' };
const cookie = (user) => ({ Cookie: `${SESSION_COOKIE}=${user.cookie}` });

function containsProfileData(value, accountId, subject) {
  if (typeof value === 'string') {
    const diagnostic = new RegExp('(?<!\\d)' + accountId + ':');
    return value === String(accountId) || diagnostic.test(value) ||
      value.includes('P' + accountId) || (subject !== undefined && value.includes(subject));
  }
  if (Array.isArray(value)) {
    return value.some((entry) => containsProfileData(entry, accountId, subject));
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).some(([key, entry]) =>
      containsProfileData(key, accountId, subject) || containsProfileData(entry, accountId, subject));
  }
  return value === accountId;
}

function decodeEventDetail(detail) {
  try {
    return JSON.parse(detail);
  } catch {
    return detail;
  }
}

test('privacy checks distinguish identifiers from incidental digits', () => {
  const unrelated = {
    sessions: [{ expires_at: 2_000_000_961, family: 'abc-961-def' }],
  };
  expect(containsProfileData(unrelated, 961, 'g-bob')).toBe(false);
  for (const [label, leaked] of [
    ['numeric account ID', { games: [{ account_id: 961 }] }],
    ['string account ID', { games: [{ account_id: '961' }] }],
    ['account-keyed object', { accounts: { 961: {} } }],
    ['exact ID in another field', { expires_at: 961 }],
    ['account error', { errors: ['WG account=961: failed'] }],
    ['nickname in a label', { nickname: 'P961 · EU' }],
    ['provider subject', { identity: { subject: 'g-bob' } }],
    ['encoded event detail', decodeEventDetail('{"active":[961]}')],
  ]) {
    expect(containsProfileData(leaked, 961, 'g-bob'), label).toBe(true);
  }
});

async function twoProfiles(app, seed, open) {
  const alice = await seed({ google: 'g-alice', games: [960] });
  const bob = await seed({ google: 'g-bob', games: [961] });
  const a = await open(alice);
  const b = await open(bob);
  const anon = await open();
  for (const { page } of [a, b, anon]) await page.goto('/');
  app.db.prepare(`INSERT INTO mod_battles(arena_unique_id,account_id,ts,received_at,summary,detail) VALUES ('777',960,10,11,'{}',x'0001ff')`).run();
  return { alice, bob, a, b, anon };
}

test('each profile sees only its own games, keys and sessions', async ({ app, seed, open }) => {
  const { alice, a, b, anon } = await twoProfiles(app, seed, open);
  const nowSeconds = Math.floor(Date.now() / 1000);
  // Keep the session live and reproduce the account digits in its real API response.
  const expiresAt = Math.ceil(nowSeconds / 1000) * 1000 + 961;
  app.db.prepare('UPDATE sessions SET expires_at=? WHERE user_id=?').run(expiresAt, alice.userId);
  const tokenOfBob = await apiPost(b.page, '/api/auth/games/tokens/create', key(961));
  expect(tokenOfBob.status).toBe(201);
  const meA = (await apiGet(a.page, '/api/auth/me')).body;
  const meB = (await apiGet(b.page, '/api/auth/me')).body;
  expect(meA.games.map((g) => g.account_id)).toEqual([960]);
  expect(meB.games.map((g) => g.account_id)).toEqual([961]);
  expect(meA.games[0].tokens).toEqual([]);
  expect(meB.games[0].tokens).toHaveLength(1);
  expect(meB.games[0].tokens[0]).not.toHaveProperty('token');
  expect(containsProfileData(meA, 961, 'g-bob'), "Alice's response contains Bob's profile data").toBe(false);
  expect(containsProfileData(meB, 960, 'g-alice'), "Bob's response contains Alice's profile data").toBe(false);
  expect(meA.sessions).toHaveLength(1);
  expect(meA.sessions[0].expires_at).toBe(expiresAt);
  expect(meA.user.public_id).not.toBe(meB.user.public_id);
  expect((await apiGet(anon.page, '/api/auth/me')).status).toBe(401);
  // The page itself shows nothing of the other profile.
  await a.page.goto('/#/me/games');
  await expect(a.page.locator('.me-content').getByText('P960').first()).toBeVisible();
  expect(await a.page.content()).not.toContain('P961');
});

test('direct requests cannot act on another profile (IDOR)', async ({ app, seed, open }) => {
  const { a, b } = await twoProfiles(app, seed, open);
  const bobsToken = (await apiPost(b.page, '/api/auth/games/tokens/create', key(961))).body;
  for (const path of ['primary', 'pause', 'resume', 'unlink', 'tokens/create']) {
    const res = await apiPost(a.page, '/api/auth/games/' + path, key(961));
    expect([path, res.status]).toEqual([path, 404]);
  }
  expect((await apiPost(a.page, '/api/auth/games/tokens/revoke', { id: bobsToken.id })).status).toBe(404);
  // Nothing about Bob changed.
  expect(count(app, 'SELECT count(*) n FROM game_accounts WHERE account_id=961')).toBe(1);
  expect(count(app, 'SELECT count(*) n FROM battlesync_tokens WHERE revoked_at IS NULL')).toBe(1);
  expect(app.db.prepare('SELECT paused_at p FROM player_state WHERE account_id=961').get().p).toBeNull();
  // Sessions and identities of Bob are not reachable by id either.
  const bobUser = app.db.prepare('SELECT user_id u FROM game_accounts WHERE account_id=961').get().u;
  const bobSession = app.db.prepare('SELECT family f FROM sessions WHERE user_id=?').get(bobUser).f;
  expect((await apiPost(a.page, '/api/auth/sessions/revoke', { id: bobSession })).status).toBe(404);
  const bobIdentity = app.db.prepare('SELECT id FROM auth_identities WHERE user_id=?').get(bobUser).id;
  expect((await apiPost(a.page, '/api/auth/identities/remove', { id: bobIdentity })).status).toBe(404);
  expect(count(app, 'SELECT count(*) n FROM auth_identities')).toBe(2);
  expect((await apiGet(b.page, '/api/auth/me')).status).toBe(200);
});

test('legacy statistics routes do not return linked games to anyone', async ({ app, seed, open, request }) => {
  const { a, b, anon } = await twoProfiles(app, seed, open);
  app.db.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source)
    VALUES (960,1,100,1,1,0,10,0,0,0,1,1,101,'api')`).run();
  // Bob's session, Alice's session and no session: all get the same answers, for her game.
  for (const who of [a.page, b.page, anon.page]) {
    for (const path of ['/api/records?account_id=960', '/api/battle?account_id=960&arena=777']) {
      expect([path, (await apiGet(who, path)).status]).toEqual([path, 404]);
    }
    const players = (await apiGet(who, '/api/players')).body.players;
    const status = (await apiGet(who, '/api/status')).body;
    const eventDetails = status.events.map(({ detail }) => decodeEventDetail(detail));
    for (const accountId of [960, 961]) {
      expect(containsProfileData(players, accountId), '/api/players returned game ' + accountId).toBe(false);
      expect(containsProfileData([status, eventDetails], accountId), '/api/status returned game ' + accountId).toBe(false);
    }
    const aggregate = (await apiGet(who, '/api/aggregate?account_id=960')).body;
    expect(aggregate).toEqual({ mode: null, players: [] });
  }
  // Same without any cookie at all, from outside the browser.
  expect((await request.get('/api/records?account_id=960')).status()).toBe(404);
  expect((await request.get('/api/battle?account_id=960&arena=777')).status()).toBe(404);
  // After unlink the history stays hidden.
  const user = app.db.prepare("SELECT user_id u FROM game_accounts WHERE account_id=960").get().u;
  app.db.prepare('DELETE FROM game_accounts WHERE user_id=? AND account_id=960').run(user);
  expect((await request.get('/api/records?account_id=960')).status()).toBe(404);
  // The untouched fixture player is still public: the legacy tracker keeps working.
  expect((await request.get('/api/records?account_id=1')).status()).toBe(200);
});

test('requests without a session are refused on every account route', async ({ app, request }) => {
  const routes = ['/api/auth/identities/remove', '/api/auth/sessions/revoke', '/api/auth/logout-all',
    '/api/auth/email/link', '/api/auth/password/change', '/api/auth/games/primary', '/api/auth/games/pause',
    '/api/auth/games/resume', '/api/auth/games/unlink', '/api/auth/games/tokens/create', '/api/auth/games/tokens/revoke'];
  for (const path of routes) {
    const res = await request.post(path, { headers: { ...json, Origin: app.origin, 'X-CSRF-Token': 'x'.repeat(64) }, data: key(960) });
    expect([path, res.status()]).toEqual([path, 401]);
  }
  expect((await request.get('/api/auth/me')).status()).toBe(401);
  expect((await request.get('/api/auth/session')).status()).toBe(401);
});

test('CSRF token and exact Origin are required for every state change', async ({ app, seed, request }) => {
  const user = await seed({ google: 'g-alice', games: [960] });
  const csrf = (await (await request.get('/api/auth/session', { headers: cookie(user) })).json()).csrf;
  const post = (headers, path = '/api/auth/games/pause') => request.post(path, { headers: { ...json, ...cookie(user), ...headers }, data: key(960) });
  expect((await post({ Origin: app.origin })).status()).toBe(403); // no CSRF token
  expect((await post({ Origin: app.origin, 'X-CSRF-Token': 'wrong' })).status()).toBe(403);
  expect((await post({ 'X-CSRF-Token': csrf })).status()).toBe(403); // no Origin
  expect((await post({ Origin: 'https://evil.example', 'X-CSRF-Token': csrf })).status()).toBe(403);
  expect((await post({ Origin: app.origin.replace('localhost', '127.0.0.1'), 'X-CSRF-Token': csrf })).status()).toBe(403);
  expect(app.db.prepare('SELECT paused_at p FROM player_state WHERE account_id=960').get().p).toBeNull();
  expect((await post({ Origin: app.origin, 'X-CSRF-Token': csrf })).status()).toBe(200);
  expect(app.db.prepare('SELECT pause_reason r FROM player_state WHERE account_id=960').get().r).toBe('manual');
  // Another user's CSRF token is worthless for this session.
  const other = await seed({ google: 'g-bob', games: [961] });
  const otherCsrf = (await (await request.get('/api/auth/session', { headers: cookie(other) })).json()).csrf;
  expect((await post({ Origin: app.origin, 'X-CSRF-Token': otherCsrf }, '/api/auth/games/resume')).status()).toBe(403);
});

test('a revoked session stops working at once, with its CSRF token', async ({ app, seed, open, request }) => {
  const user = await seed({ google: 'g-alice', games: [960] });
  const a = await open(user);
  await a.page.goto('/#/me/security');
  const csrf = (await (await request.get('/api/auth/session', { headers: cookie(user) })).json()).csrf;
  expect((await request.get('/api/auth/me', { headers: cookie(user) })).status()).toBe(200);
  await a.page.getByRole('button', { name: 'Вийти з усіх пристроїв' }).click();
  await expect(a.page.getByRole('heading', { name: 'Вхід', exact: true })).toBeVisible();
  expect((await request.get('/api/auth/me', { headers: cookie(user) })).status()).toBe(401);
  const replay = await request.post('/api/auth/games/pause', {
    headers: { ...json, ...cookie(user), Origin: app.origin, 'X-CSRF-Token': csrf }, data: key(960) });
  expect(replay.status()).toBe(401);
  expect(app.db.prepare('SELECT paused_at p FROM player_state WHERE account_id=960').get().p).toBeNull();
});
