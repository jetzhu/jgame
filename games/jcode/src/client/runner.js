// Page side of the Python runner: owns the worker, the time limit, Stop, and input().
// Environment-agnostic (the browser passes a Web Worker, tests pass a Node worker thread) via a tiny port adapter:
//   createPort() → { post(msg, transfer?), onMessage(cb), terminate() }
import { INPUT_HEADER, INPUT_BYTES, IN_LINE, IN_EOF, IN_STOP } from '../worker/core.js';

export const DEFAULT_TIME_LIMIT_MS = 5000;
const INTERRUPT_GRACE_MS = 1500; // after asking Python to stop, wait this long before restarting the worker

export class PyRunner {
  /**
   * @param {object} o
   * @param {() => {post: Function, onMessage: Function, terminate: Function}} o.createPort
   * @param {boolean} [o.shared] use SharedArrayBuffer (interrupts + input). Default: when available and isolated.
   * @param {number} [o.timeLimitMs] per run / per test, excluding time spent waiting for the learner to type.
   * @param {(stream: string, text: string) => void} [o.onOutput]
   * @param {(prompt: string) => void} [o.onInput] Python is waiting for a line: call provideInput() or endInput().
   * @param {(status: string, detail?: object) => void} [o.onStatus] loading | ready | running | error | restarting
   * @param {number} [o.interruptGraceMs] how long Python gets to stop before the worker is restarted. Tests raise it
   *   so a busy machine does not turn an in-place interrupt into a restart; the page keeps the default.
   */
  constructor({ createPort, shared, timeLimitMs = DEFAULT_TIME_LIMIT_MS, onOutput, onInput, onStatus, interruptGraceMs = INTERRUPT_GRACE_MS }) {
    this.createPort = createPort;
    this.shared = shared ?? (typeof SharedArrayBuffer === 'function' && globalThis.crossOriginIsolated !== false);
    this.timeLimitMs = timeLimitMs;
    this.interruptGraceMs = interruptGraceMs;
    this.onOutput = onOutput || (() => {});
    this.onInput = onInput || (() => {});
    this.onStatus = onStatus || (() => {});
    this.nextId = 1;
    this.job = null; // {id, resolve, reason, timer, graceTimer}
    this.waitingForInput = false;
    this.python = null;
    this.readyPromise = null;
    this.start();
  }

  start() {
    this.onStatus('loading');
    if (this.shared) {
      this.interruptSab = new SharedArrayBuffer(4);
      this.interrupt = new Int32Array(this.interruptSab);
      this.inputSab = new SharedArrayBuffer(INPUT_HEADER + INPUT_BYTES);
      this.inputCtrl = new Int32Array(this.inputSab, 0, 2);
      this.inputData = new Uint8Array(this.inputSab, INPUT_HEADER);
    }
    this.port = this.createPort();
    this.readyPromise = new Promise((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });
    this.readyPromise.catch(() => {}); // callers that never await must not see an unhandled rejection
    this.port.onMessage((m) => this.handle(m));
    this.port.post({ type: 'init', interrupt: this.interruptSab, input: this.inputSab });
  }

  ready() {
    return this.readyPromise;
  }

  get busy() {
    return !!this.job;
  }

  handle(m) {
    if (m.type === 'ready') {
      this.python = m.python;
      this.onStatus('ready', { python: m.python });
      return this.readyResolve(m.python);
    }
    if (m.type === 'init_error') {
      this.onStatus('error', { message: m.message });
      return this.readyReject(new Error(m.message));
    }
    const job = this.job;
    if (!job || m.id !== job.id) return; // a late message from a job that was abandoned
    switch (m.type) {
      case 'started':
      case 'test_started':
        this.armTimer();
        if (m.type === 'test_started') job.onTest?.(m.i);
        break;
      case 'out':
        this.onOutput(m.stream, m.text);
        break;
      case 'input':
        this.clearTimer(); // thinking and typing time does not count
        this.waitingForInput = true;
        this.onInput(m.prompt);
        break;
      case 'done':
        this.finish(m.result);
        break;
    }
  }

  armTimer() {
    this.clearTimer();
    if (this.timeLimitMs > 0) this.job.timer = setTimeout(() => this.interruptJob('timeout'), this.timeLimitMs);
  }

  clearTimer() {
    if (this.job?.timer) clearTimeout(this.job.timer);
    if (this.job) this.job.timer = null;
  }

  /**
   * Run a whole program. Resolves {ok, error, interrupted, truncated, reason?: 'timeout'|'stopped'}.
   * maxOutput: characters of output kept (the start and the end; the worker clamps it). Omitted: the default.
   */
  run(code, { showTypes = false, files = null, maxOutput = null } = {}) {
    return this.submit({ type: 'run', code, showTypes, files, maxOutput });
  }

  /** Run challenge tests. Resolves {compile_error, results, passed, total, timed_out, reason?}. */
  test(code, tests, { onTest, files = null } = {}) {
    return this.submit({ type: 'test', code, tests, files }, onTest);
  }

  /** Run a snippet the learner reads: {stdout, error, value_repr, type_name} (predict / type-detective answers). */
  inspect(code, probe, files = null) {
    return this.submit({ type: 'inspect', code, probe, files });
  }

  /** Static findings (AST signals) for the classifier. */
  check(code) {
    return this.submit({ type: 'check', code });
  }

  async submit(msg, onTest) {
    await this.ready();
    if (this.job) throw new Error('runner is busy');
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.job = { id, resolve, reason: null, timer: null, graceTimer: null, kind: msg.type, onTest };
      this.onStatus('running');
      this.port.post({ ...msg, id });
    });
  }

  finish(result) {
    const job = this.job;
    this.clearTimer();
    if (job.graceTimer) clearTimeout(job.graceTimer);
    if (job.resignal) clearInterval(job.resignal);
    this.job = null;
    this.waitingForInput = false;
    if (job.reason) {
      result = { ...result, reason: job.reason };
      if (job.kind === 'run') result.interrupted = true;
    }
    this.onStatus('ready', { python: this.python });
    job.resolve(result);
  }

  /** Send a typed line to input(). */
  provideInput(line) {
    if (!this.waitingForInput) return;
    const bytes = new TextEncoder().encode(String(line)).slice(0, INPUT_BYTES);
    this.inputData.set(bytes);
    Atomics.store(this.inputCtrl, 1, bytes.length);
    this.wakeInput(IN_LINE);
    this.armTimer();
  }

  /** Signal end of input (input() raises EOFError). */
  endInput() {
    if (!this.waitingForInput) return;
    this.wakeInput(IN_EOF);
    this.armTimer();
  }

  wakeInput(state) {
    this.waitingForInput = false;
    Atomics.store(this.inputCtrl, 0, state);
    Atomics.notify(this.inputCtrl, 0);
  }

  /** The Stop button. */
  stop() {
    if (this.job) this.interruptJob('stopped');
  }

  interruptJob(reason) {
    const job = this.job;
    if (!job || job.reason) return;
    job.reason = reason;
    this.clearTimer();
    if (this.shared) {
      Atomics.store(this.interrupt, 0, 2); // SIGINT: Python raises KeyboardInterrupt at its next check
      if (this.waitingForInput) this.wakeInput(IN_STOP);
    }
    // If Python does not stop (no shared memory, or stuck outside the interpreter), restart the worker. Pyodide
    // now and then takes the signal without raising it, so it is sent again a few times first: a restart loses what
    // the run was still going to show (the end of a long output).
    if (this.shared) {
      job.resignal = setInterval(() => {
        if (this.job === job) Atomics.store(this.interrupt, 0, 2);
      }, Math.max(50, Math.floor(this.interruptGraceMs / 4)));
    }
    job.graceTimer = setTimeout(() => this.restartFor(job), this.shared ? this.interruptGraceMs : 0);
  }

  restartFor(job) {
    if (this.job !== job) return;
    this.onStatus('restarting');
    this.port.terminate();
    const result =
      job.kind === 'test'
        ? { compile_error: null, results: [], passed: 0, total: 0, timed_out: job.reason === 'timeout', restarted: true }
        : { ok: false, error: null, interrupted: true, truncated: false, restarted: true };
    this.finish(result);
    this.start();
  }

  terminate() {
    this.clearTimer();
    this.port.terminate();
  }
}

/** Browser port: a module Web Worker. */
export function browserPort(url) {
  return () => {
    const w = new Worker(url, { type: 'module' });
    return {
      post: (msg) => w.postMessage(msg),
      onMessage: (cb) => (w.onmessage = (e) => cb(e.data)),
      terminate: () => w.terminate(),
    };
  };
}
