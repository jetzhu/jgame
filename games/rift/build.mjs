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

// Simulation version: a hash of everything a lockstep replay depends on, baked into the bundle as __RIFT_SIM__
// (SIM_VERSION in session.js): every file under src/sim, and src/client/session.js, whose NetSession applies each
// turn's commands and steps the sim. Online rooms keep the version they were created with and refuse a page with
// another one: after a deploy, a reloaded page must not replay an older game with other code (DESIGN.md §3, "Versions").
const LOCKSTEP_FILES = ['src/client/session.js'];
function simVersion() {
  const h = crypto.createHash('sha256');
  const walk = (d) =>
    fs.readdirSync(d, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      .flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of [...walk(path.join(root, 'src/sim')), ...LOCKSTEP_FILES.map((f) => path.join(root, f))]) h.update(`${path.relative(root, f)}\0`).update(fs.readFileSync(f)).update('\0');
  return h.digest('hex').slice(0, 12);
}
const sim = simVersion();

// The client is split (docs/CHAPTER2.md 11.6 C4): Chapter 2's controller, star map and campaign modules are a chunk
// that main.js loads with import() only when a player opens Chapter 2, so Chapter 1 and skirmish players never download
// it. esbuild puts code that both need in a shared chunk; every chunk name carries its content hash (public/chunks/,
// git-ignored, emptied before each build so stale chunks never pile up). The reference page (about.js) is built on
// its own, without splitting, so it shares no chunk with the game.
const common = { bundle: true, minify: true, sourcemap: true, format: 'esm', target: ['es2020'], define: { __RIFT_SIM__: JSON.stringify(sim) }, logLevel: 'info' };
fs.rmSync(out('chunks'), { recursive: true, force: true });
const app = await build({
  ...common,
  entryPoints: { app: path.join(root, 'src/client/main.js') },
  splitting: true,
  chunkNames: 'chunks/[name]-[hash]',
  outdir: path.join(root, 'public'),
  metafile: true,
});
// the chunks app.js imports statically (the shared chunk): preloaded from index.html, so a phone's first visit does not
// wait for app.js to be parsed before it asks for them (C4 review); Chapter 2's own chunk (a dynamic import) is not
const appOut = Object.entries(app.metafile.outputs).find(([f, o]) => o.entryPoint && f.endsWith('public/app.js'));
const preload = appOut ? appOut[1].imports.filter((i) => i.kind === 'import-statement').map((i) => path.relative(path.join(root, 'public'), path.resolve(process.cwd(), i.path)).split(path.sep).join('/')) : [];
await build({ ...common, entryPoints: { about: path.join(root, 'src/client/about.js') }, outdir: path.join(root, 'public') });

fs.copyFileSync(path.join(repoRoot, 'LICENSE'), out('LICENSE.txt'));

// Cache-bust assets in the HTML pages with a content hash (stable across identical builds).
const hash = crypto.createHash('sha256');
for (const f of ['app.js', 'about.js', 'style.css', 'starmap.css', 'manifest.json']) hash.update(fs.readFileSync(out(f)));
const v = hash.digest('hex').slice(0, 10);
for (const page of ['index.html', 'about.html']) {
  const file = out(page);
  let html = fs.readFileSync(file, 'utf8').replace(/(app\.js|about\.js|style\.css|starmap\.css|manifest\.json)(\?v=\w+)?/g, `$1?v=${v}`);
  if (page === 'index.html') {
    html = html.replace(/[ \t]*<link rel="modulepreload" href="chunks\/[^"]*">\n/g, '');
    html = html.replace(/([ \t]*)(<script type="module" src="app\.js)/, (m, ind, tag) => preload.map((f) => `${ind}<link rel="modulepreload" href="${f}">\n`).join('') + ind + tag);
  }
  fs.writeFileSync(file, html);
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
console.log('build ok', v, 'sim', sim);
