// Adds ?v=<version> to the site's CSS/JS references so browsers load fresh files after each deploy
// (GitHub Pages lets browsers cache them for 10 minutes, and modules imported by other modules longer).
// Run before committing site changes: npm run stamp
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const v = Date.now().toString(36);
const docs = new URL('../docs/', import.meta.url);
const files = ['index.html', ...readdirSync(new URL('js/', docs)).filter((f) => f.endsWith('.js')).map((f) => 'js/' + f)];
for (const f of files) {
  const url = new URL(f, docs);
  const src = readFileSync(url, 'utf8');
  const out = src
    .replace(/((?:href|src)="(?:css|js)\/[\w-]+\.(?:css|js))(?:\?v=\w+)?"/g, `$1?v=${v}"`)
    .replace(/(from '\.\/[\w-]+\.js)(?:\?v=\w+)?'/g, `$1?v=${v}'`);
  if (out !== src) writeFileSync(url, out);
}
console.log('site version', v);
