// Load Pyodide once per test file and import the harness, as the worker does.
import fs from 'node:fs';
import { loadPyodide } from 'pyodide';

export async function loadHarness() {
  const py = await loadPyodide();
  py.FS.writeFile('/home/pyodide/jcode_harness.py', fs.readFileSync(new URL('../../src/worker/harness.py', import.meta.url), 'utf8'));
  py.runPython('import sys; sys.path.insert(0, "/home/pyodide")');
  const h = py.pyimport('jcode_harness');
  return {
    py,
    h,
    run(code, { inputs = [], showTypes = false, files = null, maxOutput } = {}) {
      const out = [];
      const queue = [...inputs];
      const res = JSON.parse(h.run_code(code, (s, t) => out.push([s, t]), () => (queue.length ? queue.shift() : null), showTypes, files ? JSON.stringify(files) : undefined, maxOutput));
      return { ...res, out: out.filter(([s]) => s !== 'skip').map(([, t]) => t).join(''), streams: out };
    },
    tests: (code, tests, files = null) => JSON.parse(h.run_tests(code, JSON.stringify(tests), undefined, files ? JSON.stringify(files) : undefined)),
    checks: (code) => JSON.parse(h.static_checks(code)),
    inspect: (code, probe = null, files = null) => JSON.parse(h.inspect_code(code, probe, files ? JSON.stringify(files) : undefined)),
  };
}
