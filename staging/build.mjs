import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const database_id = process.env.STAGING_D1_ID;
const name = 'tankpulse-phase02-staging';
if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(database_id)
    || readFileSync('../worker/wrangler.toml', 'utf8').includes(database_id)) {
  throw new Error('Expected a separate staging D1');
}
const appOrigin = process.env.STAGING_URL;
if (!/^https:\/\/tankpulse-phase02-staging\.[a-z0-9-]+\.workers\.dev$/.test(appOrigin || '')) {
  throw new Error('Expected STAGING_URL of the staging Worker');
}
const probe = process.argv[2] === '--probe';
// Phase 04: real WG polling stays off unless STAGING_POLL=enabled. Cron is added only with
// STAGING_CRON (every 5 minutes or slower) and stops on its own at STAGING_POLL_UNTIL.
const pollOn = process.env.STAGING_POLL === 'enabled';
const cron = process.env.STAGING_CRON || '';
if (cron && !(pollOn && /^\*\/(5|10|15|30) \* \* \* \*$/.test(cron))) throw new Error('Unexpected STAGING_CRON');
const pollUntil = Number(process.env.STAGING_POLL_UNTIL || 0);
if (cron && !(pollUntil > Date.now() / 1000 && pollUntil <= Date.now() / 1000 + 3 * 3600)) {
  throw new Error('STAGING_POLL_UNTIL must be within the next 3 hours when cron is on');
}
const assets = 'build.local/assets-' + crypto.randomUUID();
mkdirSync(assets, { recursive: true });
const files = execFileSync('git', ['ls-files', '-z', 'index.html', 'css', 'js', 'img', 'data'],
  { cwd: '../docs', encoding: 'utf8' });
for (const path of files.split('\0')) {
  if (!path || path === 'js/config.js') continue;
  mkdirSync(dirname(assets + '/' + path), { recursive: true });
  copyFileSync('../docs/' + path, assets + '/' + path);
}
writeFileSync(assets + '/js/config.js', `export const CONFIG = {
  API_BASE: location.origin,
  WG_API: location.origin + '/disabled-wg',
  WG_APP_ID: '',
  REPO_URL: 'https://github.com/asdevius-ai/tankpulse',
};\n`);
writeFileSync('build.local/wrangler.json', JSON.stringify({
  name, main: probe ? '../probe.js' : '../index.js',
  compatibility_date: '2026-06-01', workers_dev: true, preview_urls: false,
  // Secrets stay in Cloudflare: STAGE_KEY, AUTH_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET,
  // WG_APPLICATION_ID, RESEND_API_KEY, the optional EMAIL_ALLOWLIST and STAGE_POLL_ACCOUNTS.
  vars: {
    STAGE: 'phase02', APP_ORIGIN: appOrigin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled',
    EMAIL_FROM: 'TankPulse Staging <onboarding@resend.dev>', EMAIL_SIGNUP: 'enabled',
    STAGE_POLL: pollOn ? 'enabled' : 'disabled', STAGE_POLL_UNTIL: String(cron ? pollUntil : 0),
    STAGE_BATTLESYNC: 'disabled',
    MODERATION: process.env.STAGING_MODERATION === 'enabled' ? 'enabled' : 'disabled',
  },
  observability: { enabled: false },
  triggers: { crons: cron ? [cron] : [] },
  assets: { binding: 'ASSETS', directory: assets.slice('build.local/'.length),
    run_worker_first: true, not_found_handling: 'none' },
  // BURST in worker/src/auth/quota.js. A namespace is shared by the whole account: production needs its own.
  ratelimits: [{ name: 'RATE_LIMITER', namespace_id: '6201', simple: { limit: 600, period: 60 } }],
  d1_databases: [{ binding: 'DB', database_name: name, database_id,
    migrations_dir: '../../worker/migrations' }],
}, null, 2));
