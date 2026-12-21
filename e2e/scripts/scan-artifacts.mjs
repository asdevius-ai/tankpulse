// Scans Playwright output (reports, screenshots' sidecar files, traces) for anything that looks
// like a real secret, before the CI job may publish it. Traces are zip files, so entries are
// inflated with node:zlib and scanned too. Exit code 1 on any finding.
//
// What this proves: none of the patterns below, none of the secret-looking environment values
// of the process and no production host appear in the output. What it cannot prove: that the
// data is synthetic. That rests on the fixture (no secrets, random AUTH_SECRET, @example.test
// recipients, low account ids), see project-docs/TESTING.md.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';

// Known synthetic values of the fixture are allowed; everything matching a real shape is not.
const ALLOWED = new Set(['re_test', 'gsecret', 'gid', 'wgid']);
const PATTERNS = [
  ['Resend API key', /\bre_[A-Za-z0-9]{20,}\b/],
  ['Google OAuth client secret', /\bGOCSPX-[A-Za-z0-9_-]{20,}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/],
  ['Cloudflare/AWS style key', /\b(?:AKIA[0-9A-Z]{16}|[A-Za-z0-9_-]{40}\.cloudflare)\b/],
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['production host', /wn8-tracker\.koshyk-connector|koshyk-connector\.workers\.dev|tankpulse-phase02-staging/],
  ['staging gate cookie', /__Host-tankpulse-stage=/],
  ['WG application id (32 hex)', /(?<![0-9a-f])6ade12a6f50d9884af317a0ec3379806(?![0-9a-f])/],
];

export function envSecrets(env = process.env) {
  return Object.entries(env)
    .filter(([name, value]) => /KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL/i.test(name) && String(value).length >= 12
      && !ALLOWED.has(value) && !/^(true|false|null|undefined)$/.test(value))
    .map(([name, value]) => [name, String(value)]);
}

export function scanText(text, secrets = []) {
  const found = [];
  for (const [label, pattern] of PATTERNS) {
    const m = pattern.exec(text);
    if (m && !ALLOWED.has(m[0])) found.push(label);
  }
  for (const [name, value] of secrets) if (text.includes(value)) found.push('value of environment variable ' + name);
  return found;
}

// Minimal zip reader (central directory, stored and deflated entries).
export function* zipEntries(buf) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad central directory');
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    yield { name, data: method === 0 ? raw : inflateRawSync(raw) };
    p += 46 + nameLen + extraLen + commentLen;
  }
}

export function scanFile(path, secrets) {
  const buf = readFileSync(path);
  const findings = [];
  const add = (where, list) => list.forEach((f) => findings.push(`${where}: ${f}`));
  if (path.endsWith('.zip')) {
    for (const entry of zipEntries(buf)) add(`${path}!${entry.name}`, scanText(entry.data.toString('latin1'), secrets));
  } else {
    add(path, scanText(buf.toString('latin1'), secrets));
  }
  return findings;
}

export function scanDirectory(dir, secrets = envSecrets()) {
  const findings = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const path = join(d, name);
      if (statSync(path).isDirectory()) walk(path);
      else findings.push(...scanFile(path, secrets));
    }
  };
  walk(dir);
  return findings;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2] || 'e2e-results';
  let findings;
  try {
    findings = scanDirectory(dir);
  } catch (e) {
    if (e.code === 'ENOENT') {
      console.log(`Nothing to scan: ${dir} does not exist.`);
      process.exit(0);
    }
    throw e;
  }
  if (findings.length) {
    console.error('Possible secrets in test artifacts:\n' + findings.map((f) => ' - ' + f).join('\n'));
    process.exit(1);
  }
  console.log(`Artifact scan clean: ${dir}`);
}
