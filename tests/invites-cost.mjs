// What invitations cost in D1 rows (Phase 08.3), with thresholds: it fails when one is missed.
// Usage: node tests/invites-cost.mjs <path-to-miniflare> [unrelated people], about a minute.
// Rows are those that the local D1 reports. Nothing here measures Cloudflare itself.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeD1, migrations } from './d1-sqlite.mjs';
import worker from '../worker/src/index.js';
import { issueSession } from '../worker/src/sessions.js';
import { userStore } from '../worker/src/users.js';

const bystanders = Number(process.argv[3] ?? 500);
const JOINED = 300; // people who came by one inviter
// Rows read by the whole request, session and audit included.
const LIMITS = {
  overview: 20, // an inviter with nobody
  overviewMany: 20 + JOINED,
  createRead: 30,
  open: 40,
  press: 180, // the newness check is repeated by the four statements of the batch
  pressExtra: 90, // above an ordinary request
  // At the bounds. Without MATERIALIZED on the ordinary decision a press there costs over 3000.
  ordinaryFull: 2000,
  pressFull: 2400,
  pressBusy: 2200,
};

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)(process.argv[2] || 'miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({ modules: true, script: 'export default {}', d1Databases: ['DB'] }));
const origin = 'https://app.test';
const T = Math.floor(Date.now() / 1000);
// The budget charges a small read by chance; never here, so that rows compare.
Math.random = () => 0.999999;

function counting(DB) {
  const log = [];
  const note = (r) => { log.push({ read: r.meta.rows_read, written: r.meta.rows_written }); return r; };
  const statement = (inner) => ({
    inner,
    bind: (...args) => statement(inner.bind(...args)),
    all: async () => note(await inner.all()),
    run: async () => note(await inner.run()),
    first: async (column) => { const row = note(await inner.all()).results[0] ?? null; return row && column ? row[column] : row; },
  });
  return { log, prepare: (sql) => statement(DB.prepare(sql)), batch: async (list) => (await DB.batch(list.map((s) => s.inner))).map(note) };
}

try {
  const D = await mf.getD1Database('DB');
  const schema = makeD1().raw;
  for (const { sql } of migrations()) schema.exec(sql);
  await D.batch(schema.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid")
    .all().map(({ sql }) => D.prepare(sql)));
  schema.close();
  const DB = counting(D);
  const env = { DB, APP_ORIGIN: origin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled', AUTH_SECRET: 'x'.repeat(40) };

  const batches = async (list) => { for (let i = 0; i < list.length; i += 90) await D.batch(list.slice(i, i + 90)); };
  async function users(count, tag, last = false) {
    const list = Array.from({ length: count }, (_, i) => ({ id: last ? 'ffffffff' + crypto.randomUUID().slice(8) : crypto.randomUUID(), pub: crypto.randomUUID(), i }));
    await batches(list.map((u) => D.prepare("INSERT INTO users VALUES (?,?,'active',1,1,1)").bind(u.id, u.pub)));
    await batches(list.map((u) => D.prepare('UPDATE user_profiles SET display_name = ? WHERE user_id = ?').bind(tag + u.i, u.id)));
    return list;
  }
  let games = 0;
  async function person(name, { age = 0, game = false } = {}) {
    const store = userStore({ ...env, DB: D });
    const reg = store.registration({ provider: 'google', issuer: 'https://accounts.google.com', sub: name });
    await D.batch(reg.statements);
    await D.prepare('UPDATE user_profiles SET display_name = ? WHERE user_id = ?').bind(name, reg.userId).run();
    await D.prepare('UPDATE users SET created_at = ? WHERE id = ?').bind(T - age * 86400, reg.userId).run();
    if (game) await D.batch(store.linkGame(reg.userId, { region: 'eu', accountId: 900000 + ++games, nickname: 'g' + games }));
    const cookie = (await issueSession(env, reg.userId)).split(';')[0];
    const session = await worker.fetch(new Request(origin + '/api/auth/session', { headers: { Cookie: cookie } }), env, {});
    return { id: reg.userId, pub: reg.publicId, cookie, csrf: (await session.json()).csrf };
  }
  async function ask(user, method, path, body) {
    const headers = { Cookie: user.cookie, 'CF-Connecting-IP': '203.0.113.9' };
    if (method !== 'GET') Object.assign(headers, { Origin: origin, 'X-CSRF-Token': user.csrf });
    if (body) headers['Content-Type'] = 'application/json';
    DB.log.length = 0;
    const res = await worker.fetch(new Request(origin + '/api/me/' + path, { method, headers, body: body && JSON.stringify(body) }), env, {});
    const json = res.status === 204 ? null : await res.json();
    assert.ok(res.status < 300, `${path}: ${res.status} ${JSON.stringify(json)}`);
    return { json, read: DB.log.reduce((n, s) => n + s.read, 0), written: DB.log.reduce((n, s) => n + s.written, 0) };
  }
  const show = (name, cost) => console.log(`${name.padEnd(52)} ${cost.read} / ${cost.written}`);

  // Strangers with games, epochs, links and joins of their own: none of it may show in the rows.
  const crowd = await users(bystanders, 'bg');
  await batches(crowd.flatMap((u, i) => [
    D.prepare("INSERT INTO players(account_id, nickname, added_at) VALUES (?, 'n', 1)").bind(100000 + i),
    D.prepare('INSERT INTO game_accounts(id, user_id, region, account_id, slot, tracked_account_id, verified_at, created_at) VALUES (?,?,?,?,1,?,1,1)')
      .bind('g' + u.id, u.id, 'eu', 100000 + i, 100000 + i),
    D.prepare('INSERT INTO invite_links VALUES (?,?,1)').bind(u.id, String(i).padStart(22, '0')),
  ]));
  await batches(crowd.slice(1).map((u, i) => D.prepare('INSERT INTO invite_joins VALUES (?,?,1)').bind(u.id, crowd[i].id)));

  const inviter = await person('inviter', { age: 40 });
  const popular = await person('popular', { age: 40 });
  const many = await users(JOINED, 'came');
  await batches(many.map((u) => D.prepare('INSERT INTO invite_joins VALUES (?,?,1)').bind(u.id, popular.id)));
  const plain = await person('plain', { game: true }), invited = await person('invited', { game: true });

  console.log(`rows read / written, ${bystanders} unrelated people`);
  const costs = {};
  const none = await ask(inviter, 'GET', 'invites');
  show('GET invites, nobody came', none);
  const full = await ask(popular, 'GET', 'invites');
  assert.equal(full.json.joined, JOINED);
  show(`GET invites, ${JOINED} came`, full);
  const made = await ask(inviter, 'POST', 'invites/link', {});
  show('create a link', made);
  show('replace it', await ask(inviter, 'POST', 'invites/link', {}));
  const { code } = (await ask(inviter, 'GET', 'invites')).json.link;
  const card = await ask(invited, 'POST', 'invites/open', { code });
  assert.equal(card.json.join, 'yes');
  show('open by a new profile', card);
  const ordinary = await ask(plain, 'POST', 'friend-requests', { to: inviter.pub });
  show('ordinary request', ordinary);
  const press = await ask(invited, 'POST', 'friend-requests', { to: inviter.pub, invite: code });
  show('press by invitation', press);
  show('the press again', await ask(invited, 'POST', 'friend-requests', { to: inviter.pub, invite: code }));
  show('switch off', await ask(inviter, 'DELETE', 'invites/link'));
  show('switch off again', await ask(inviter, 'DELETE', 'invites/link'));
  // At the bounds: an inviter with 180 friends and 99 waiting requests (one place left), and a new
  // profile with 170 friends and 29 requests of its own.
  const pair = (from, to, status) => D.prepare('INSERT INTO friendships VALUES (?,?,?,?,?,?,?,NULL,NULL)')
    .bind(...[from, to].sort(), status, from, T - 100, T - 100, status === 'accepted' ? T - 100 : null);
  async function fill(me, friends, incoming, outgoing) {
    // Ids that sort after everybody: the costliest order of the pairs. Random ids gave 1445 to 2340 rows.
    const list = await users(friends + incoming + outgoing, 'p', true);
    await batches(list.map((u, i) => (i < friends ? pair(me.id, u.id, 'accepted')
      : i < friends + incoming ? pair(u.id, me.id, 'pending') : pair(me.id, u.id, 'pending'))));
  }
  const first = await person('first-full', { age: 40 }), second = await person('second-full', { age: 40 });
  await fill(first, 180, 99, 0);
  await fill(second, 180, 99, 0);
  const asker = await person('asker', { game: true }), comer = await person('comer', { game: true });
  const busy = await person('busy', { game: true }), quiet = await person('quiet', { age: 40 });
  await fill(busy, 170, 0, 29);
  const code2 = (await ask(second, 'POST', 'invites/link', {})).json.link.code;
  const code3 = (await ask(quiet, 'POST', 'invites/link', {})).json.link.code;
  const ordinaryFull = await ask(asker, 'POST', 'friend-requests', { to: first.pub });
  show('ordinary request, inviter with 180 + 99', ordinaryFull);
  const pressFull = await ask(comer, 'POST', 'friend-requests', { to: second.pub, invite: code2 });
  show('press, inviter with 180 + 99', pressFull);
  const pressBusy = await ask(busy, 'POST', 'friend-requests', { to: quiet.pub, invite: code3 });
  show('press by one with 170 friends + 29 requests', pressBusy);
  assert.equal((await D.prepare('SELECT count(*) n FROM invite_joins WHERE inviter_id IN (?, ?)').bind(second.id, quiet.id).first('n')), 2);
  Object.assign(costs, { ordinaryFull: ordinaryFull.read, pressFull: pressFull.read, pressBusy: pressBusy.read });

  Object.assign(costs, { overview: none.read, overviewMany: full.read, createRead: made.read, open: card.read,
    press: press.read, pressExtra: press.read - ordinary.read });

  for (const [name, limit] of Object.entries(LIMITS)) assert.ok(costs[name] <= limit, `${name}: ${costs[name]} > ${limit}`);
  console.log('Passed: ' + Object.entries(LIMITS).map(([k, v]) => `${k} ${costs[k]} <= ${v}`).join(', '));
} finally {
  await mf.dispose();
}
