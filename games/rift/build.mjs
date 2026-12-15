// Build: bundle the client (app.js) and the reference page script (about.js), license files, cache-busting,
// and the GPL source tarball. No third-party code is bundled (the client has no runtime dependencies).
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';

const root = path.dirname(new URL(import.meta.url).pathname); // games/rift
const repoRoot = path.resolve(root, '../..');
const out = (p) => path.join(root, 'public', p);

await build({
  entryPoints: { app: path.join(root, 'src/client/main.js'), about: path.join(root, 'src/client/about.js') },
  bundle: true,
  minify: true,
  sourcemap: true,
  format: 'esm',
  target: ['es2020'],
  outdir: path.join(root, 'public'),
  logLevel: 'info',
});

fs.copyFileSync(path.join(repoRoot, 'LICENSE'), out('LICENSE.txt'));

// Cache-bust assets in the HTML pages with a content hash (stable across identical builds).
const hash = crypto.createHash('sha256');
for (const f of ['app.js', 'about.js', 'style.css', 'starmap.css', 'manifest.json']) hash.update(fs.readFileSync(out(f)));
const v = hash.digest('hex').slice(0, 10);
for (const page of ['index.html', 'about.html']) {
  const file = out(page);
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/(app\.js|about\.js|style\.css|starmap\.css|manifest\.json)(\?v=\w+)?/g, `$1?v=${v}`));
}

// Complete corresponding source for GPL compliance, linked from about.html.
const g = (f) => `games/rift/${f}`;
execFileSync('tar', [
  '-czf', out('rift-command-source.tar.gz'),
  '--transform', 's,^,jgame/,',
  '--exclude', 'test/fixtures/*/node_modules',
  '-C', repoRoot,
  'LICENSE',
  ...['README.md', 'package.json', 'package-lock.json', 'build.mjs', 'server.js', 'src', 'test', 'docs', 'scripts'].map(g),
  ...['index.html', 'about.html', 'style.css', 'starmap.css', 'favicon.svg', 'manifest.json', 'icon-180.png', 'icon-192.png', 'icon-512.png'].map((f) => g(`public/${f}`)),
]);
console.log('build ok', v);
