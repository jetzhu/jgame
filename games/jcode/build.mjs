// Build: bundle the client (Preact + JSX) and the Python worker into public/, self-host Pyodide under a versioned
// path, collect third-party licenses, and stamp cache-busters into index.html. public/ is fully generated.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { loadContent } from './src/content/load.js';
import { validate, compile } from './src/content/validate.js';
import { solutionOf } from './src/content/answers.js';

const root = path.dirname(new URL(import.meta.url).pathname); // games/jcode
const src = (p) => path.join(root, 'src', p);
const out = (p) => path.join(root, 'public', p);
const nm = (p) => path.join(root, 'node_modules', p);
fs.rmSync(out(''), { recursive: true, force: true });
fs.mkdirSync(out(''), { recursive: true });

const PYODIDE_VERSION = JSON.parse(fs.readFileSync(nm('pyodide/package.json'), 'utf8')).version;
const common = { bundle: true, minify: true, sourcemap: true, format: 'esm', target: ['es2022'], logLevel: 'info', metafile: true };

const hash = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 10);

// The worker first: the app embeds its hashed URL, so a new worker is never served from an old cache.
const worker = await build({
  ...common,
  entryPoints: [src('worker/py-worker.js')],
  loader: { '.py': 'text' },
  define: { __PYODIDE_VERSION__: JSON.stringify(PYODIDE_VERSION) },
  outfile: out('py-worker.js'),
});
// Content: validate (structure + both languages; the Python self-test runs in npm test), then compile without solutions.
const content = loadContent();
const contentErrors = validate(content);
if (contentErrors.length) {
  console.error(contentErrors.map((e) => `✖ ${e}`).join('\n'));
  throw new Error(`content has ${contentErrors.length} error(s); see content/AUTHORING.md`);
}
fs.writeFileSync(out('content.json'), JSON.stringify(compile(content)));
// Reference solutions for the AI tutor's prompt and its leak check: server only, outside public/.
fs.mkdirSync(path.join(import.meta.dirname, 'build'), { recursive: true });
fs.writeFileSync(
  path.join(import.meta.dirname, 'build', 'solutions.json'),
  JSON.stringify(
    Object.fromEntries(
      content.challenges
        .filter((c) => c.solution != null || c.type === 'fill')
        .map((c) => [c.id, c.type === 'fill' ? { en: solutionOf(c, 'en'), zh: solutionOf(c, 'zh') } : c.solution]),
    ),
  ),
);

const app = await build({
  ...common,
  entryPoints: [src('client/main.jsx')],
  jsx: 'automatic',
  jsxImportSource: 'preact',
  define: {
    __WORKER_URL__: JSON.stringify(`py-worker.js?v=${hash(out('py-worker.js'))}`),
    __CONTENT_URL__: JSON.stringify(`content.json?v=${hash(out('content.json'))}`),
  },
  outfile: out('app.js'),
});

// Pyodide core (CPython + stdlib as WebAssembly). Self-hosted: cross-origin isolation forbids CDNs anyway.
const pyDir = out(`vendor/pyodide-${PYODIDE_VERSION}`);
fs.mkdirSync(pyDir, { recursive: true });
for (const f of ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']) {
  fs.copyFileSync(nm(`pyodide/${f}`), path.join(pyDir, f));
}

fs.copyFileSync(src('client/style.css'), out('style.css'));

// Licenses: the site is GPL-3.0-or-later; list every bundled package (from esbuild's metafile) with its license text.
fs.copyFileSync(path.resolve(root, '../../LICENSE'), out('LICENSE.txt'));
const pkgs = new Set();
for (const meta of [app.metafile, worker.metafile]) {
  for (const input of Object.keys(meta.inputs)) {
    const m = input.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//);
    if (m) pkgs.add(m[1]);
  }
}
pkgs.add('pyodide'); // loaded at runtime, not bundled
const notice = (title, body) => `${'='.repeat(72)}\n${title}\n${'='.repeat(72)}\n\n${body.trim()}\n\n`;
let third = 'Third-party software shipped with jcode (https://jgame.duckdns.org/jcode/)\n\n';
for (const name of [...pkgs].sort()) {
  const dir = nm(name);
  const pj = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const lic = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f));
  let body = lic ? fs.readFileSync(path.join(dir, lic), 'utf8') : `License: ${pj.license}`;
  if (name === 'pyodide') {
    body =
      'License: Mozilla Public License 2.0 (https://www.mozilla.org/MPL/2.0/).\n' +
      'Source code: https://github.com/pyodide/pyodide (unmodified release files).\n' +
      'Pyodide includes CPython, licensed under the Python Software Foundation License\n' +
      '(https://docs.python.org/3/license.html), and other components listed in its repository.';
  }
  third += notice(`${name} ${pj.version}`, body);
}
fs.writeFileSync(out('THIRD-PARTY-LICENSES.txt'), third);

const html = fs
  .readFileSync(src('client/index.html'), 'utf8')
  .replace('__JS_HASH__', hash(out('app.js')))
  .replace('__CSS_HASH__', hash(out('style.css')));
fs.writeFileSync(out('index.html'), html);
console.log(`jcode build done (pyodide ${PYODIDE_VERSION}, ${pkgs.size} third-party packages, ${content.challenges.length} challenges)`);
