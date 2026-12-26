import { test, expect } from './fixtures.mjs';
import { apiGet, apiSend } from './support/helpers.mjs';

const path = (suffix) => `/api/me${suffix}`;
const get = (page, suffix) => apiGet(page, path(suffix));
const send = (page, method, suffix, body) => apiSend(page, method, path(suffix), body);
const post = (page, suffix, body = {}) => send(page, 'POST', suffix, body);
const relation = (kind, status = 200) => ({ status, body: { relation: kind } });

async function profile(app, seed, open, name, games = []) {
  const user = await seed({ google: `social-${name}`, games });
  const { page } = await open(user);
  const id = app.db.prepare('SELECT public_id FROM users WHERE id = ?').get(user.userId).public_id;
  expect((await send(page, 'PATCH', '/profile', { display_name: name, bio: 'Private profile text' })).status).toBe(200);
  return { page, id };
}

test('authorized discovery survives a block without exposing the block or private fields', async ({ app, seed, open }) => {
  const a = await profile(app, seed, open, 'Aster');
  const b = await profile(app, seed, open, 'Birch', [970]);
  const c = await profile(app, seed, open, 'Cedar');
  const anonymous = await open();
  const settings = await send(b.page, 'PATCH', '/social/settings', { discoverability: 'search' });
  expect(settings.status).toBe(200);
  const code = settings.body.friend_code;
  const getBirch = (page) => get(page, '/people/search?q=bIRCH');
  const card = { public_id: b.id, name: 'Birch', initials: 'BI', avatar: { kind: 'initials', id: null }, relation: 'none' };
  expect(await getBirch(anonymous.page)).toEqual({ status: 401, body: { error: 'login_required' } });
  expect(await getBirch(a.page)).toEqual({ status: 200, body: { people: [card] } });
  expect(await post(a.page, '/friend-requests', { to: b.id })).toEqual(relation('outgoing', 201));
  expect(await post(b.page, `/friend-requests/${a.id}/decline`)).toEqual(relation('none'));
  const refused = { status: 409, body: { error: 'request_unavailable' } };
  expect(await post(a.page, '/friend-requests', { to: b.id })).toEqual(refused);
  expect(await send(b.page, 'PUT', `/blocks/${a.id}`, {})).toEqual(relation('blocked'));
  expect(await post(a.page, '/friend-requests', { to: b.id })).toEqual(refused);
  expect(await get(a.page, '/friend-requests?direction=outgoing')).toEqual({ status: 200, body: { requests: [] } });
  expect(await getBirch(a.page)).toEqual(await getBirch(c.page));
  expect(await getBirch(a.page)).toEqual({ status: 200, body: { people: [card] } });
  expect(await post(a.page, '/people/lookup', { code })).toEqual({ status: 200, body: { person: card } });
  expect((await post(b.page, '/social/friend-code/rotate')).status).toBe(200);
  expect(await post(a.page, '/people/lookup', { code })).toEqual({ status: 404, body: { error: 'not_found' } });
  expect(await getBirch(a.page)).toEqual({ status: 200, body: { people: [card] } });
  expect(await send(b.page, 'DELETE', `/blocks/${a.id}`)).toEqual({ status: 204, body: null });
  expect(await post(a.page, '/friend-requests', { to: b.id })).toEqual(refused);
});

test('two browser sessions can form and remove a friendship without sharing game history', async ({ app, seed, open }) => {
  const a = await profile(app, seed, open, 'Aster');
  const b = await profile(app, seed, open, 'Birch', [970]);
  const outcomes = await Promise.all([
    post(a.page, '/friend-requests', { to: b.id }), post(b.page, '/friend-requests', { to: a.id }),
  ]);
  expect(outcomes.map((outcome) => outcome.status).sort()).toEqual([200, 201]);
  // Whoever asked first learns of the consent.
  const unread = outcomes[0].status === 201 ? 1 : 0;
  expect(await get(a.page, '/social/summary')).toEqual({ status: 200, body: { incoming: 0, outgoing: 0, friends: 1, unread, waiting: 0, sanctions: 0 } });
  expect((await get(a.page, '/friends')).body.friends.map(({ person }) => person.public_id)).toEqual([b.id]);
  expect((await get(b.page, '/friends')).body.friends.map(({ person }) => person.public_id)).toEqual([a.id]);
  expect(await get(a.page, '/battles?game=970')).toEqual({ status: 404, body: { error: 'not_found' } });
  expect(await send(b.page, 'DELETE', `/friends/${a.id}`)).toEqual({ status: 204, body: null });
  expect(await get(a.page, '/friends')).toEqual({ status: 200, body: { friends: [] } });
  expect(await post(a.page, '/friend-requests', { to: b.id })).toEqual(relation('outgoing', 201));
  expect(await send(a.page, 'DELETE', `/friend-requests/${b.id}`)).toEqual(relation('none'));
  expect(await post(b.page, `/friend-requests/${a.id}/accept`)).toEqual({
    status: 409, body: { error: 'not_pending', relation: 'none' },
  });
});
