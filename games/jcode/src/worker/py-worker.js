// Browser Web Worker (module): loads the self-hosted Pyodide and serves the runner protocol in core.js.
import { createSession } from './core.js';
import harnessSource from './harness.py';

// Injected by build.mjs; Pyodide lives under a versioned path so upgrades bust caches.
const PYODIDE_DIR = new URL(`vendor/pyodide-${__PYODIDE_VERSION__}/`, self.location.href).href;

const session = createSession({
  // A runtime URL, not bundled: Pyodide loads its own .wasm and stdlib next to pyodide.mjs.
  loadPyodide: async (opts) => (await import(PYODIDE_DIR + 'pyodide.mjs')).loadPyodide(opts),
  harnessSource,
  post: (msg) => self.postMessage(msg),
  loadOptions: { indexURL: PYODIDE_DIR },
});

self.onmessage = (e) => session.handle(e.data);
