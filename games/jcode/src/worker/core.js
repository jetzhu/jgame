// The Pyodide session behind the runner. Environment-agnostic: the browser wraps it in a Web Worker (py-worker.js),
// tests wrap it in a Node worker thread, so Stop, timeouts and input() are tested in CI without a browser.
//
// Messages in:  {type:'init', interrupt?, input?}  {type:'run', id, code, showTypes, maxOutput?}  {type:'test', id, code, tests}
//               {type:'check', id, code}  {type:'inspect', id, code, probe?}
// Messages out: {type:'ready', python}  {type:'init_error', message}  {type:'started', id}  {type:'out', id, stream, text}
//               {type:'input', id, prompt}  {type:'test_started', id, i}  {type:'done', id, result}
//               An 'out' with stream 'skip' marks skipped output: text 'pending', then '<lines>,<chars>' (harness _HeadTail).
//
// Shared memory (present only when the page is cross-origin isolated):
//   interrupt: Int32Array(1) given to pyodide.setInterruptBuffer; the page writes 2 (SIGINT) to stop Python.
//   input:     Int32Array header [state, byteLength] + bytes at offset 8. The worker sets state 0 and sleeps
//              (Atomics.wait); the page writes the line and sets state 1 (a line), 2 (end of input) or 3 (stopped).

export const INPUT_HEADER = 8;
export const INPUT_BYTES = 64 * 1024;
export const IN_WAIT = 0;
export const IN_LINE = 1;
export const IN_EOF = 2;
export const IN_STOP = 3;

const FLUSH_MS = 50;
const FLUSH_CHARS = 8192;
const LIVE_LINES = 20; // per FLUSH_MS window; beyond that, output is batched

export function createSession({ loadPyodide, harnessSource, post, loadOptions = {} }) {
  let py = null;
  let harness = null;
  let interrupt = null;
  let inputCtrl = null;
  let inputData = null;

  async function init(msg) {
    try {
      py = await loadPyodide(loadOptions);
      if (msg.interrupt) {
        interrupt = new Int32Array(msg.interrupt);
        py.setInterruptBuffer(interrupt);
      }
      if (msg.input) {
        inputCtrl = new Int32Array(msg.input, 0, 2);
        inputData = new Uint8Array(msg.input, INPUT_HEADER);
      }
      py.FS.writeFile('/home/pyodide/jcode_harness.py', harnessSource);
      py.runPython('import sys; sys.path.insert(0, "/home/pyodide")');
      harness = py.pyimport('jcode_harness');
      post({ type: 'ready', python: py.runPython('import sys; sys.version.split()[0]') });
    } catch (e) {
      post({ type: 'init_error', message: String(e?.message || e) });
    }
  }

  // Output goes to the page as it happens: each finished line at once (a print just before a long loop must show,
  // and must not be lost if the worker is restarted), but a flood of prints is batched so it can't swamp the page.
  function makeWriter(id) {
    let buf = '';
    let stream = 'stdout';
    let last = 0;
    let windowStart = 0;
    let sent = 0; // messages in the current FLUSH_MS window
    const flush = () => {
      if (buf) {
        post({ type: 'out', id, stream, text: buf });
        sent++;
      }
      buf = '';
      last = Date.now();
    };
    const write = (s, text) => {
      if (s === 'skip') {
        // a marker: sent on its own, in order, never merged with output or another marker
        flush();
        post({ type: 'out', id, stream: s, text: String(text) });
        sent++;
        return;
      }
      if (s !== stream) flush();
      stream = s;
      buf += text;
      const now = Date.now();
      if (now - windowStart >= FLUSH_MS) {
        windowStart = now;
        sent = 0;
      }
      if (buf.length >= FLUSH_CHARS || now - last >= FLUSH_MS || (text.includes('\n') && sent < LIVE_LINES)) flush();
    };
    return { write, flush };
  }

  function makeReadLine(id, flush) {
    return (prompt) => {
      flush();
      if (!inputCtrl) return null; // not isolated: input() raises EOFError
      Atomics.store(inputCtrl, 0, IN_WAIT);
      post({ type: 'input', id, prompt: String(prompt ?? '') });
      while (Atomics.load(inputCtrl, 0) === IN_WAIT) Atomics.wait(inputCtrl, 0, IN_WAIT);
      const state = Atomics.load(inputCtrl, 0);
      if (state === IN_STOP) {
        if (interrupt) Atomics.store(interrupt, 0, 0); // the harness raises KeyboardInterrupt itself
        return false;
      }
      if (state === IN_EOF) return null;
      const len = Atomics.load(inputCtrl, 1);
      return new TextDecoder().decode(inputData.slice(0, len));
    };
  }

  function clearInterrupt() {
    if (interrupt) Atomics.store(interrupt, 0, 0);
  }

  /** A challenge's helper modules as JSON for the harness (undefined: none, which also removes the last ones). */
  const files = (msg) => (msg.files && Object.keys(msg.files).length ? JSON.stringify(msg.files) : undefined);

  function handle(msg) {
    if (msg.type === 'init') return init(msg);
    if (!harness) return post({ type: 'done', id: msg.id, result: { ok: false, error: { type: 'NotReady', message: 'Python is not loaded yet' } } });
    clearInterrupt();
    post({ type: 'started', id: msg.id });
    let result;
    if (msg.type === 'run') {
      const w = makeWriter(msg.id);
      result = JSON.parse(harness.run_code(msg.code, w.write, makeReadLine(msg.id, w.flush), !!msg.showTypes, files(msg), msg.maxOutput ?? null));
      w.flush();
    } else if (msg.type === 'test') {
      result = JSON.parse(harness.run_tests(msg.code, JSON.stringify(msg.tests), (i) => post({ type: 'test_started', id: msg.id, i }), files(msg)));
    } else if (msg.type === 'inspect') {
      result = JSON.parse(harness.inspect_code(msg.code, msg.probe ?? null, files(msg)));
    } else if (msg.type === 'check') {
      result = JSON.parse(harness.static_checks(msg.code));
    } else {
      result = { ok: false, error: { type: 'BadRequest', message: `unknown message ${msg.type}` } };
    }
    clearInterrupt();
    post({ type: 'done', id: msg.id, result });
  }

  return { handle };
}
