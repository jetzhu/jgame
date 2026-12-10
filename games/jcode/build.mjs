// Build: bundle the client (Preact + JSX) into public/, copy CSS, and stamp cache-busters into index.html.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = path.dirname(new URL(import.meta.url).pathname); // games/jcode
const src = (p) => path.join(root, 'src/client', p);
const out = (p) => path.join(root, 'public', p);
fs.mkdirSync(out(''), { recursive: true });

await build({
  entryPoints: [src('main.jsx')],
  bundle: true,
  minify: true,
  sourcemap: true,
  format: 'esm',
  target: ['es2020'],
  jsx: 'automatic',
  jsxImportSource: 'preact',
  outfile: out('app.js'),
  logLevel: 'info',
});

fs.copyFileSync(src('style.css'), out('style.css'));

const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 10);
const html = fs
  .readFileSync(src('index.html'), 'utf8')
  .replace('__JS_HASH__', hash(out('app.js')))
  .replace('__CSS_HASH__', hash(out('style.css')));
fs.writeFileSync(out('index.html'), html);

// The site is GPL-3.0-or-later (repo LICENSE); ship the license text with the bundle.
fs.copyFileSync(path.resolve(root, '../../LICENSE'), out('LICENSE.txt'));
console.log('jcode build done');
