// ADR-020: the verified nickname of the first linked game becomes the initial profile name.
import test from 'node:test';
import assert from 'node:assert/strict';
import { profileName, searchKey } from '../worker/src/social-policy.js';
import { userStore } from '../worker/src/users.js';
import { googleFlow, origin, registerByEmail, setup, userCount, wgFlow } from './harness.mjs';

const row = (t) => ({ ...t.db.prepare(`SELECT p.display_name AS name, s.search_key AS key, s.discoverability
  FROM user_profiles p JOIN user_social_settings s USING (user_id)`).get() });
const named = (name) => ({ name, key: searchKey(name), discoverability: 'code' });
const nameless = { name: null, key: null, discoverability: 'code' };
const primary = (t) => t.db.prepare('SELECT account_id FROM game_accounts WHERE is_primary=1').get()?.account_id;

async function me(t, method, path, body) {
  const res = await t.send('/api/me/' + path, { method, body,
    headers: { Origin: origin, 'X-CSRF-Token': await t.csrf() } });
  assert.ok(res.ok, `${method} ${path}: ${res.status}`);
  return res.json();
}
const rename = (t, name) => me(t, 'PATCH', 'profile', { display_name: name });
const useAccount = (t, id, nickname) => Object.assign(t.state, { wgAccount: id, nickname });

async function removeWgLogin(t, nickname) {
  const { identities } = await (await t.send('/api/auth/me')).json();
  const { id } = identities.find((i) => i.label === `${nickname} · EU`);
  assert.equal((await t.post('/api/auth/identities/remove', { id }, true)).status, 200);
}
async function unlink(t, id) {
  assert.equal((await t.post('/api/auth/games/unlink', { region: 'eu', account_id: id }, true)).status, 200);
}

test('the name rule is shared by the profile form and the nickname', () => {
  for (const [raw, stored] of [['  Tank_Player ', 'Tank_Player'], ['e\u0301', 'é'], ['x'.repeat(32), 'x'.repeat(32)], ['😀'.repeat(32), '😀'.repeat(32)]]) {
    assert.equal(profileName(raw), stored);
  }
  for (const bad of ['', '  ', 'x'.repeat(33), '<b>', 'a\u0000b', 'a\nb', 'a\u200Bb', 'a\u202Eb', '\uD800', null, undefined, 5, {}]) {
    assert.equal(profileName(bad), null, JSON.stringify(bad));
  }
});

test('WG sign-up stores the nickname from account/info with its search key', async () => {
  const t = await setup();
  useAccount(t, 500, 'Real_Owner');
  assert.equal(await wgFlow(t), 'registered'); // the callback carries nickname=Forged
  assert.deepEqual(row(t), named('Real_Owner'));
  const { profile } = await me(t, 'GET', 'profile');
  assert.equal(profile.display_name, 'Real_Owner');
  assert.equal(profile.updated_at >= profile.created_at, true);
});

for (const [login, register] of [['Google', (t) => googleFlow(t)], ['email', (t) => registerByEmail(t)]]) {
  test(`linking the first game to a profile created with ${login} stores the nickname`, async () => {
    const t = await setup();
    await register(t);
    assert.deepEqual(row(t), nameless);
    assert.equal(await wgFlow(t, 'link'), 'linked');
    assert.deepEqual(row(t), named('RealOwner'));
  });
}

test('the verified nickname wins over a stale one of an already tracked player', async () => {
  const t = await setup();
  t.db.exec("INSERT INTO players(account_id,nickname,added_at) VALUES (500,'OldNick',1)");
  assert.equal(await wgFlow(t), 'registered');
  assert.deepEqual(row(t), named('RealOwner'));
});

test('a name chosen before linking is kept, also with search turned on', async () => {
  const t = await setup();
  await googleFlow(t);
  await rename(t, 'Моє Ім’я');
  await me(t, 'PATCH', 'social/settings', { discoverability: 'search' });
  assert.equal(await wgFlow(t, 'link'), 'linked');
  assert.deepEqual(row(t), { ...named('Моє Ім’я'), discoverability: 'search' });
});

test('linking does not change who can find the profile: only an earlier own choice of search applies', async () => {
  const t = await setup();
  await googleFlow(t);
  await rename(t, 'Alias');
  await me(t, 'PATCH', 'social/settings', { discoverability: 'search' });
  await rename(t, null);
  assert.deepEqual(row(t), { ...nameless, discoverability: 'search' });
  assert.equal(await wgFlow(t, 'link'), 'linked');
  assert.deepEqual(row(t), { ...named('RealOwner'), discoverability: 'search' });
});

test('a cleared name stays cleared after sign-in and after the WG login of the same game returns', async () => {
  const t = await setup();
  await googleFlow(t);
  assert.equal(await wgFlow(t, 'link'), 'linked');
  await rename(t, null);
  assert.deepEqual(row(t), nameless);
  await t.post('/api/auth/logout', undefined, true);
  assert.equal(await wgFlow(t), 'signed_in');
  assert.equal((await googleFlow(t)).code, 'signed_in');
  assert.deepEqual(row(t), nameless);
  await removeWgLogin(t, 'RealOwner');
  assert.equal(primary(t), 500);
  assert.equal(await wgFlow(t, 'link'), 'linked');
  assert.deepEqual(row(t), nameless);
  // The same for the second game.
  useAccount(t, 501, 'SecondNick');
  assert.equal(await wgFlow(t, 'link'), 'linked');
  assert.deepEqual(row(t), nameless);
});

test('a second game, a primary switch, an unlink and a WG rename do not change the name', async () => {
  const t = await setup();
  await googleFlow(t);
  assert.equal(await wgFlow(t, 'link'), 'linked');
  useAccount(t, 501, 'SecondNick');
  assert.equal(await wgFlow(t, 'link'), 'linked');
  assert.deepEqual(row(t), named('RealOwner'));
  assert.equal((await t.post('/api/auth/games/primary', { region: 'eu', account_id: 501 }, true)).status, 200);
  assert.equal(primary(t), 501);
  assert.deepEqual(row(t), named('RealOwner'));
  await removeWgLogin(t, 'SecondNick');
  await unlink(t, 501);
  assert.equal(primary(t), 500);
  assert.deepEqual(row(t), named('RealOwner'));
  t.db.exec("UPDATE players SET nickname='Renamed' WHERE account_id=500"); // as the poll does
  useAccount(t, 500, 'Renamed');
  assert.equal(await wgFlow(t), 'signed_in');
  assert.deepEqual(row(t), named('RealOwner'));
});

test('a profile that has no game again gets the next first nickname only while it has no name', async () => {
  const t = await setup();
  await googleFlow(t);
  assert.equal(await wgFlow(t, 'link'), 'linked');
  const change = async (from, nickname, id, next) => {
    await removeWgLogin(t, nickname);
    await unlink(t, from);
    useAccount(t, id, next);
    assert.equal(await wgFlow(t, 'link'), 'linked');
  };
  await change(500, 'RealOwner', 501, 'SecondNick');
  assert.deepEqual(row(t), named('RealOwner'));
  await rename(t, null);
  await change(501, 'SecondNick', 502, 'ThirdNick');
  assert.deepEqual(row(t), named('ThirdNick'));
});

test('a nickname that breaks the name rules leaves the name empty and does not stop the link', async () => {
  for (const nickname of ['x'.repeat(33), '<b>nick</b>', 'a\u202Eb', 'a\nb']) {
    const t = await setup();
    useAccount(t, 500, nickname);
    assert.equal(await wgFlow(t), 'registered', JSON.stringify(nickname));
    assert.equal(primary(t), 500);
    assert.deepEqual(row(t), nameless);
  }
  // A one-letter name is valid but too short to be searched for.
  const t = await setup();
  useAccount(t, 500, 'x');
  assert.equal(await wgFlow(t), 'registered');
  assert.deepEqual(row(t), { name: 'x', key: null, discoverability: 'code' });
});

test('without any nickname WG has not confirmed the account: nothing is created', async () => {
  for (const nickname of [undefined, null, '', '   ', 5, 'x'.repeat(65)]) {
    const t = await setup();
    useAccount(t, 500, nickname);
    assert.equal(await wgFlow(t), 'provider_error');
    assert.equal(userCount(t.db), 0);
  }
});

test('a failed link leaves no name behind', async () => {
  const t = await setup();
  await googleFlow(t);
  const { id } = t.db.prepare('SELECT id FROM users').get();
  const { DB } = t.env;
  const link = userStore(t.env).linkGame(id, { provider: 'wg', region: 'eu', accountId: 500, nickname: 'RealOwner' });
  await assert.rejects(DB.batch([...link, DB.prepare('INSERT INTO write_guards SELECT 0')]), /CHECK/);
  assert.deepEqual(row(t), nameless);
  assert.equal(primary(t), undefined);
});

test('a link and a rename keep the chosen name in either order', async () => {
  for (const renameFirst of [true, false]) {
    const t = await setup();
    await googleFlow(t);
    const { id } = t.db.prepare('SELECT id FROM users').get();
    const link = () => t.env.DB.batch(userStore(t.env).linkGame(id, { provider: 'wg', region: 'eu', accountId: 500, nickname: 'RealOwner' }));
    if (renameFirst) await rename(t, 'Chosen');
    await link();
    if (!renameFirst) await rename(t, 'Chosen');
    assert.deepEqual(row(t), named('Chosen'));
  }
});

test('other people get the nickname only as the name of the card', async () => {
  const t = await setup();
  await googleFlow(t);
  assert.equal(await wgFlow(t, 'link'), 'linked');
  useAccount(t, 777000111, 'SecondNick');
  assert.equal(await wgFlow(t, 'link'), 'linked');
  const { friend_code: code } = await me(t, 'GET', 'social/settings');
  const { public_id: owner } = t.db.prepare('SELECT public_id FROM users').get();
  const ownerJar = new Map(t.jar);
  t.jar.clear();
  assert.equal((await googleFlow(t, 'login', (u) => { t.state.googleClaims.sub = 'g-2'; return u; })).code, 'registered');
  await rename(t, 'Viewer');
  const card = (relation) => ({ public_id: owner, name: 'RealOwner', initials: 'RE', avatar: { kind: 'initials', id: null }, relation });
  assert.deepEqual(await me(t, 'POST', 'people/lookup', { code }), { person: card('none') });
  await me(t, 'POST', 'friend-requests', { to: owner });
  const outgoing = await me(t, 'GET', 'friend-requests?direction=outgoing');
  assert.deepEqual(outgoing.requests.map((r) => r.person), [card('outgoing')]);
  // Not findable by name until the owner turns search on.
  assert.deepEqual(await me(t, 'GET', 'people/search?q=RealOwner'), { people: [] });
  const viewerJar = new Map(t.jar);
  const { public_id: viewer } = t.db.prepare('SELECT public_id FROM users WHERE public_id<>?').get(owner);
  const as = (jar) => { t.jar.clear(); for (const [k, v] of jar) t.jar.set(k, v); };
  as(ownerJar);
  await me(t, 'POST', `friend-requests/${viewer}/accept`, {});
  as(viewerJar);
  const friends = await me(t, 'GET', 'friends');
  assert.deepEqual(friends.friends.map((f) => f.person), [card('friend')]);
  assert.doesNotMatch(JSON.stringify([outgoing, friends]), /777000111|SecondNick|"eu"|account_id|nickname/);
});
