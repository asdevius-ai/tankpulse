// Phase 05.3 regression: the private owner API in real browser contexts (cookie, CSRF, Origin),
// two independent profiles plus an anonymous visitor, and ownership changes of one game.
import { test, expect } from './fixtures.mjs';
import { addRecord, apiGet, apiSend, apiPost, count } from './support/helpers.mjs';
import { userStore } from '../worker/src/users.js';

const wg = (accountId) => ({ provider: 'wg', region: 'eu', accountId, nickname: 'P' + accountId });

test('two profiles and an anonymous visitor see only their own profile, games and history', async ({ app, seed, open }) => {
  const alice = await open(await seed({ google: 'g-alice', games: [970] }));
  const bob = await open(await seed({ google: 'g-bob', games: [971] }));
  const anon = await open();
  addRecord(app, 970);
  addRecord(app, 970, Math.floor(Date.now() / 1000) - 7200);
  addRecord(app, 971);

  const mine = await apiGet(alice.page, '/api/me/battles?game=970');
  expect(mine.status).toBe(200);
  expect(mine.body.items).toHaveLength(2);
  // A number of its own: the time of a battle or a random id may contain the same digits.
  expect(JSON.stringify(mine.body)).not.toMatch(/(?<![0-9a-f])971(?![0-9a-f])|P971|g-bob/);
  expect((await apiGet(alice.page, '/api/me/battles?game=971')).status).toBe(404);
  expect((await apiGet(alice.page, '/api/me/stats?game=971')).status).toBe(404);
  expect((await apiGet(bob.page, '/api/me/battles?game=970')).status).toBe(404);
  expect((await apiGet(bob.page, '/api/me/battles?game=971')).body.items).toHaveLength(1);
  expect((await apiGet(alice.page, '/api/me/stats?game=970')).body.battles).toBe(2);
  expect((await apiGet(bob.page, '/api/me/stats?game=971')).body.battles).toBe(1);
  for (const path of ['/api/me/profile', '/api/me/games', '/api/me/collection', '/api/me/privacy', '/api/me/stats?game=970', '/api/me/battles?game=970']) {
    expect((await apiGet(anon.page, path)).status, path).toBe(401);
  }

  // Profile edits stay with their owner; markup is refused, quotes are plain text.
  expect((await apiSend(alice.page, 'PATCH', '/api/me/profile', { display_name: 'Alice', bio: 'tank "fan" & more' })).status).toBe(200);
  expect((await apiSend(alice.page, 'PATCH', '/api/me/profile', { bio: '<img src=x onerror=alert(1)>' })).status).toBe(400);
  // Bob still has the initial name from their own game.
  expect((await apiGet(bob.page, '/api/me/profile')).body.profile.display_name).toBe('P971');
  expect((await apiGet(alice.page, '/api/me/profile')).body.profile.bio).toBe('tank "fan" & more');
  expect((await apiSend(alice.page, 'PATCH', '/api/me/privacy', { stats: 'public' })).status).toBe(409);
  expect((await apiSend(alice.page, 'PATCH', '/api/me/privacy', { stats: 'friends' })).status).toBe(200);
  expect((await apiGet(bob.page, '/api/me/privacy')).body.categories.find((c) => c.category === 'stats').level).toBe('private');
});

test('a direct request needs its own cookie, CSRF token and Origin', async ({ app, seed, request }) => {
  const user = await seed({ google: 'g-alice', games: [972] });
  const headers = { Cookie: `__Host-tankpulse=${user.cookie}` };
  expect((await request.get('/api/me/profile')).status()).toBe(401);
  expect((await request.get('/api/me/profile', { headers })).status()).toBe(200);
  const csrf = (await (await request.get('/api/auth/session', { headers })).json()).csrf;
  const patch = (extra) => request.patch('/api/me/profile', { headers: { ...headers, 'Content-Type': 'application/json', ...extra }, data: { bio: 'x' } });
  expect((await patch({ Origin: app.origin })).status()).toBe(403);
  expect((await patch({ 'X-CSRF-Token': csrf })).status()).toBe(403);
  expect((await patch({ Origin: 'https://evil.example', 'X-CSRF-Token': csrf })).status()).toBe(403);
  expect((await patch({ Origin: app.origin, 'X-CSRF-Token': csrf })).status()).toBe(200);
  const res = await request.get('/api/me/profile', { headers });
  expect(res.headers()['cache-control']).toBe('private, no-store');
});

test('A, nobody, B, nobody, A again: nobody reads the history of another owner or after unlink', async ({ app, seed, open }) => {
  const a = await seed({ google: 'g-a' });
  const b = await seed({ google: 'g-b' });
  const A = await open(a);
  const B = await open(b);
  const link = (user) => app.db && userStore(app.env).linkGame(user.userId, wg(980));
  const store = (user) => app.env.DB.batch(link(user));
  const unlink = (page) => apiPost(page, '/api/auth/games/unlink', { region: 'eu', account_id: 980 });
  const read = async (page) => (await apiGet(page, '/api/me/battles?game=980')).body;
  const live = () => Math.floor(Date.now() / 1000);

  await store(a);
  addRecord(app, 980, live() + 10); // A's first epoch
  expect((await read(A.page)).items).toHaveLength(1);
  expect((await unlink(A.page)).status).toBe(200);
  expect((await apiGet(A.page, '/api/me/battles?game=980')).status).toBe(404);
  addRecord(app, 980, live() + 20); // written while nobody holds the game

  await store(b);
  addRecord(app, 980, live() + 30); // B's epoch
  expect((await read(B.page)).items).toHaveLength(1);
  expect((await apiGet(A.page, '/api/me/battles?game=980')).status).toBe(404);
  expect((await unlink(B.page)).status).toBe(200);
  expect((await apiGet(B.page, '/api/me/stats?game=980')).status).toBe(404);

  await store(a);
  addRecord(app, 980, live() + 40); // A's second epoch
  const again = await read(A.page);
  expect(again.items).toHaveLength(2); // epoch 1 and epoch 2, not B's and not the unowned one
  expect((await apiGet(B.page, '/api/me/battles?game=980')).status).toBe(404);
  expect(count(app, 'SELECT count(*) n FROM records WHERE account_id=980')).toBe(4);
  expect(count(app, 'SELECT count(*) n FROM game_ownership_epochs WHERE account_id=980')).toBe(3);
});
