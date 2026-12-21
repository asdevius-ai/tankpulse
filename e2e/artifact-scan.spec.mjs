// The artifact scanner itself: it must catch real-looking secrets, also inside a trace zip,
// and must not trip on the fixture's synthetic values.
import { test, expect } from '@playwright/test';
import { crc32, deflateRawSync } from 'node:zlib';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { envSecrets, scanDirectory, scanText, zipEntries } from './scripts/scan-artifacts.mjs';

function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const data = Buffer.from(text);
    const packed = deflateRawSync(data);
    const n = Buffer.from(name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8);
    head.writeUInt32LE(crc32(data), 14); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc32(data), 16); central.writeUInt32LE(packed.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(n.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(head, n, packed);
    centrals.push(central, n);
    offset += 30 + n.length + packed.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(entries).length, 8); end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

test('real-looking secrets and production hosts are found, synthetic fixture values are not', () => {
  expect(scanText('Authorization: Bearer abc re_test gsecret wgid')).toEqual([]);
  expect(scanText('key re_' + 'A1b2C3d4E5f6G7h8I9j0K1')).toEqual(['Resend API key']);
  expect(scanText('GOCSPX-' + 'a'.repeat(24))).toEqual(['Google OAuth client secret']);
  expect(scanText('https://wn8-tracker.koshyk-connector.workers.dev/api')).toEqual(['production host']);
  expect(scanText('-----BEGIN PRIVATE KEY-----')).toEqual(['private key block']);
  expect(scanText('x me@example.test x', [['SOME_TOKEN', 'zzzzzzzzzzzz']])).toEqual([]);
  expect(scanText('has zzzzzzzzzzzz inside', [['SOME_TOKEN', 'zzzzzzzzzzzz']])).toEqual(['value of environment variable SOME_TOKEN']);
});

test('secret-looking environment values are collected, short and synthetic ones are not', () => {
  const secrets = envSecrets({ GITHUB_TOKEN: 'ghs_' + 'x'.repeat(30), PATH: '/usr/bin', MY_KEY: 'short', RESEND_API_KEY: 're_test' });
  expect(secrets.map(([n]) => n)).toEqual(['GITHUB_TOKEN']);
});

test('a trace-like zip is scanned entry by entry', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scan-'));
  try {
    const clean = zip({ 'trace.network': '{"url":"https://localhost:1/api/auth/me"}', 'a.txt': 'ok' });
    expect([...zipEntries(clean)].map((e) => e.name)).toEqual(['trace.network', 'a.txt']);
    writeFileSync(join(dir, 'clean.zip'), clean);
    expect(scanDirectory(dir, [])).toEqual([]);
    writeFileSync(join(dir, 'dirty.zip'), zip({ 'trace.network': '{"headers":"GOCSPX-' + 'q'.repeat(30) + '"}' }));
    expect(scanDirectory(dir, [])).toEqual([expect.stringContaining('dirty.zip!trace.network: Google OAuth client secret')]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
