// Screenshots of the CURRENT frontend (docs/) against the isolated HTTPS fixture of e2e/support.
// Synthetic data only. Not part of the E2E suite (it writes images), run by hand:
//   node design/phase-05.4/tools/capture-audit.mjs
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startServer } from '../../../e2e/support/server.mjs';
import { age, cookieFor, freshProvider, installGuards, seedUser, RECENT_PLUS } from '../../../e2e/support/helpers.mjs';
import { expected, makeRecords } from './synthetic.mjs';

const OUT = fileURLToPath(new URL('../shots/audit/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const NOW = Math.floor(Date.now() / 1000);

const server = await startServer();
const fresh = server.reset();
const app = { ...fresh, origin: server.origin, env: server.env, server, provider: freshProvider() };

function seedPlayer(id, nickname, skill, seed) {
  const recs = makeRecords({ seed, skill, now: NOW });
  app.db.prepare('INSERT INTO players(account_id,nickname,active,random_battles,last_battle_time,baseline_at,added_at) VALUES (?,?,1,?,?,?,?)')
    .run(id, nickname, 5000, recs.at(-1).ts, NOW - 31 * 86400, NOW - 40 * 86400);
  const ins = app.db.prepare(`INSERT INTO records(account_id,tank_id,ts,battles,wins,losses,damage,spotted,frags,def,survived,xp,detected_at,source)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'api')`);
  let battles = 0, single = 0;
  for (const r of recs) {
    ins.run(id, r.tank_id, r.ts, r.battles, r.wins, r.losses, r.damage, r.spotted, r.frags, r.def, r.survived, r.xp, r.ts + 40);
    battles += r.battles; single += r.battles === 1 ? 1 : 0;
  }
  app.db.prepare('UPDATE players SET rec_battles=?, rec_records=?, rec_single=?, last_record_at=? WHERE account_id=?')
    .run(battles, recs.length, single, recs.at(-1).ts, id);
  return recs;
}
const recs = seedPlayer(201, 'Synth_Alpha', 1.35, 11);
seedPlayer(202, 'Synth_Bravo', 1.05, 22);
seedPlayer(203, 'Synth_Charlie', 0.85, 33);

// WG public API stand-in for the "Загальна статистика" page, derived from the same records.
function wgDouble(route) {
  const url = new URL(route.request().url());
  const id = url.searchParams.get('account_id');
  const per = {};
  for (const r of recs) {
    const t = (per[r.tank_id] ||= { battles: 0, wins: 0, losses: 0, damage_dealt: 0, spotted: 0, frags: 0, dropped_capture_points: 0, survived_battles: 0, xp: 0 });
    t.battles += r.battles * 24; t.wins += r.wins * 24; t.losses += r.losses * 24; t.damage_dealt += r.damage * 24;
    t.spotted += r.spotted * 24; t.frags += r.frags * 24; t.dropped_capture_points += r.def * 24; t.survived_battles += r.survived * 24; t.xp += r.xp * 24;
  }
  const sum = Object.values(per).reduce((a, t) => { for (const k in t) a[k] = (a[k] || 0) + t[k]; return a; }, {});
  const body = url.pathname.endsWith('/account/info/')
    ? { [id]: { nickname: 'Synth_Alpha', created_at: NOW - 4 * 365 * 86400, last_battle_time: NOW - 600, global_rating: 7412, statistics: { random: sum } } }
    : { [id]: Object.entries(per).map(([tank_id, random]) => ({ tank_id: Number(tank_id), random })) };
  return route.fulfill({ json: { status: 'ok', data: body } });
}

const browser = await chromium.launch({
  args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost'],
  proxy: { server: 'http://127.0.0.1:9', bypass: 'localhost,127.0.0.1' },
});

async function shoot(name, { user, hash, mobile = false, prep, full = true }) {
  const context = await browser.newContext({
    baseURL: app.origin, ignoreHTTPSErrors: true, serviceWorkers: 'block', reducedMotion: 'reduce',
    viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile, colorScheme: 'dark',
  });
  await installGuards(context, app);
  await context.route('**/disabled-wg/**', wgDouble);
  if (user) await context.addCookies([cookieFor(app, user)]);
  const page = await context.newPage();
  await page.goto('/' + hash);
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(900);
  if (prep) await prep(page);
  await page.screenshot({ path: `${OUT}${name}${mobile ? '-m' : ''}.png`, fullPage: full });
  await context.close();
}

const pages = [
  ['01-recorded', '#/', null],
  ['02-player', '#/player/201', null],
  ['03-overall', '#/overall/201', null],
  ['04-services', '#/services', null],
  ['05-login', '#/auth/login', null],
];
for (const [n, h] of pages) { await shoot(n, { hash: h }); await shoot(n, { hash: h, mobile: true }); }

// Account page in its states.
const empty = await seedUser(app, { google: 'g-new' });
const one = await seedUser(app, { google: 'g-one', games: [301] });
const two = await seedUser(app, { google: 'g-two', wgLogin: 302, games: [303] });
app.db.prepare('UPDATE players SET nickname = ? WHERE account_id = 301').run('Synth_Delta');
app.db.prepare('UPDATE players SET nickname = ? WHERE account_id = 302').run('Synth_Echo');
app.db.prepare('UPDATE players SET nickname = ? WHERE account_id = 303').run('Synth_Foxtrot');
for (const [n, u] of [['10-account-new', empty], ['11-account-one', one], ['12-account-two', two]]) {
  await shoot(n, { user: u, hash: '#/account' });
  await shoot(n, { user: u, hash: '#/account', mobile: true });
}
age.signIn(app, RECENT_PLUS);
await shoot('13-account-two-reauth-needed', { user: two, hash: '#/account' });

await browser.close();
await server.close();
console.log('blocked by the Worker guard:', server.blocked.length);
