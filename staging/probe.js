import { userStore } from '../worker/src/users.js';
import { staging } from './index.js';

// Only fixed synthetic operations, no SQL or provider data from the caller.
const game = (accountId) => ({ provider: 'wg', region: 'eu', accountId, nickname: 'Fixture' });
const google = (sub) => ({ provider: 'google', issuer: 'https://accounts.google.com', sub });

async function run(db, action) {
  const store = userStore({ DB: db, USER_CORE: 'enabled' });
  if (['a','b','duplicate'].includes(action)) {
    return db.batch(store.registration(google(action)).statements);
  }
  const user = (sub) => db.prepare("SELECT user_id FROM auth_identities WHERE provider='google' AND subject=?")
    .bind(sub).first('user_id');
  if (action === 'claim-a' || action === 'claim-b') {
    return db.batch(store.linkGame(await user(action.slice(-1)), game(1)));
  }
  const owner = await db.prepare('SELECT user_id FROM game_accounts WHERE account_id=1').first('user_id');
  if (!owner) throw new Error('Missing fixture');
  switch (action) {
    case 'repeat': return db.batch(store.linkGame(owner, game(1)));
    case 'second': return db.batch(store.addIdentity(owner, game(2)));
    case 'third': return db.batch(store.addIdentity(owner, game(3)));
    case 'fourth': return db.batch(store.addIdentity(owner, game(4)));
    case 'pause': return db.prepare('UPDATE players SET active=0 WHERE account_id=1').run();
    case 'primary': return db.prepare('UPDATE game_accounts SET is_primary=1 WHERE slot=1').run();
    case 'conflict': return db.prepare('UPDATE game_accounts SET is_primary=1 WHERE slot=2').run();
    case 'fk': return db.prepare('DELETE FROM players WHERE account_id=1').run();
    case 'last-google':
    case 'last-wg':
      return db.prepare('DELETE FROM auth_identities WHERE user_id=? AND provider=?')
        .bind(owner, action.slice(5)).run();
    default: throw new Error('Unknown fixture');
  }
}

export default staging(async (request, env, path) => {
  const action = path.slice('/_probe/'.length);
  if (request.method !== 'POST' || request.headers.get('Origin') !== new URL(request.url).origin) {
    return Response.json({}, { status: 403 });
  }
  if (['set','expire','clear','check'].includes(action)) {
    const headers = {};
    if (action !== 'check') {
      const age = { set: 60, expire: 2, clear: 0 }[action];
      headers['Set-Cookie'] = '__Host-phase02=fixture; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + age;
    }
    const sent = request.headers.get('Cookie')?.split('; ').includes('__Host-phase02=fixture') ?? false;
    return Response.json({ sent }, { headers });
  }
  try {
    await run(env.DB, action);
    return Response.json({ ok: true });
  } catch (error) {
    const reason = error.message.match(/UNIQUE|FOREIGN KEY|NOT NULL|last login/)?.[0];
    return Response.json({ reason: reason || 'unexpected' }, { status: reason ? 409 : 500 });
  }
});
