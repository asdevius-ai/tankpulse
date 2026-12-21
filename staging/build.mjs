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
  // WG_APPLICATION_ID, RESEND_API_KEY and the optional EMAIL_ALLOWLIST.
  vars: {
    STAGE: 'phase02', APP_ORIGIN: appOrigin, USER_CORE: 'enabled', AUTH_SESSIONS: 'enabled',
    EMAIL_FROM: 'TankPulse Staging <onboarding@resend.dev>',
  },
  observability: { enabled: false },
  triggers: { crons: [] },
  assets: { binding: 'ASSETS', directory: assets.slice('build.local/'.length),
    run_worker_first: true, not_found_handling: 'none' },
  d1_databases: [{ binding: 'DB', database_name: name, database_id,
    migrations_dir: '../../worker/migrations' }],
}, null, 2));
