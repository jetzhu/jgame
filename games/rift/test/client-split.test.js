// The client's code split (docs/CHAPTER2.md 11.6 C4, CLAUDE.md): Chapter 2 is a lazy chunk that main.js reaches only
// through import('./campaign2.js'), so a player who never opens Chapter 2 never downloads it. This walks the static
// import graph of src/client/main.js (the main bundle and its shared chunk) and fails if any Chapter 2 module is in it,
// except ch2/strings.js (the chapter card's plain words).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATIC = /^\s*(?:import|export)\s[^;]*?from\s+['"](\.[^'"]+)['"]|^\s*import\s+['"](\.[^'"]+)['"]/gm;

function staticGraph(entry) {
  const seen = new Set();
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(STATIC)) walk(path.resolve(path.dirname(file), m[1] || m[2]));
  };
  walk(entry);
  return [...seen].map((f) => path.relative(root, f));
}

test('the main bundle never imports Chapter 2 statically (only ch2/strings.js); main.js loads campaign2.js with import()', () => {
  const files = staticGraph(path.join(root, 'src/client/main.js'));
  assert.ok(files.includes('src/client/play.js') && files.includes('src/campaign/shell.js'), 'the walk follows imports');
  const ch2 = files.filter((f) => f.startsWith('src/campaign/ch2/') || /src\/client\/(campaign2|starmap2)/.test(f));
  assert.deepEqual(ch2, ['src/campaign/ch2/strings.js']);
  assert.match(fs.readFileSync(path.join(root, 'src/client/main.js'), 'utf8'), /import\(\s*['"]\.\/campaign2\.js['"]\s*\)/);
  // strings.js stays plain: it imports nothing
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'src/campaign/ch2/strings.js'), 'utf8'), /^\s*import\s/m);
});

test('the release switch is open: Chapter 2 shipped whole in C8 (CHAPTER2.md 11.6), and the debug switch still opens it', async () => {
  const R = await import('../src/client/release.js');
  assert.equal(R.CHAPTER2_OPEN, true);
  assert.equal(R.chapter2Open(), true);
  R.openChapter2ForDebug();
  assert.equal(R.chapter2Open(), true);
});
