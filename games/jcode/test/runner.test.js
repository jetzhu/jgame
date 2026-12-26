// PyRunner + the worker session in a real worker thread with shared memory: time limits, Stop, input(), recovery.
import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { PyRunner } from '../src/client/runner.js';
import { nodePort } from './support/node-port.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Timing has slack for a busy machine (the deploy check shares 4 cores with other work): a tight limit or stop
// window failed deploys under load. LIMIT is the per-run limit; GRACE is how long Python gets to stop before the
// runner restarts the worker (the page keeps its own 1.5 s default). Stop latency is reported, not asserted tightly.
const LIMIT = 1500;
const GRACE = 5000;

function makeRunner(opts = {}) {
  const log = { out: [], inputs: [], statuses: [] };
  const runner = new PyRunner({
    createPort: nodePort(),
    timeLimitMs: LIMIT,
    interruptGraceMs: GRACE,
    onOutput: (stream, text) => log.out.push([stream, text]),
    onInput: (prompt) => {
      log.inputs.push(prompt);
      log.onInput?.(prompt);
    },
    onStatus: (s) => log.statuses.push(s),
    ...opts,
  });
  log.text = () => log.out.map(([, t]) => t).join('');
  log.reset = () => {
    log.out.length = 0;
    log.inputs.length = 0;
    log.onInput = null;
  };
  return { runner, log };
}

let R;
let L;
before(async () => {
  ({ runner: R, log: L } = makeRunner());
  await R.ready();
});
after(() => R.terminate());
// A restart left by a slow test must finish before the next one starts, so one slow moment cannot fail the rest.
beforeEach(() => R.ready());

test('loads Python 3 in a worker and runs a program, streaming output', async () => {
  assert.match(R.python, /^3\.\d+/);
  L.reset();
  const res = await R.run('for i in range(3):\n    print(i)');
  assert.equal(res.ok, true);
  assert.equal(L.text(), '0\n1\n2\n');
});

test('input(): the page answers a prompt and the program continues', async () => {
  L.reset();
  L.onInput = () => setTimeout(() => R.provideInput('7'), 10);
  const res = await R.run('n = int(input("Number? "))\nprint(n * 2)');
  assert.equal(res.ok, true);
  assert.deepEqual(L.inputs, ['Number? ']);
  assert.equal(L.text(), 'Number? 14\n');
});

test('input(): Chinese text survives the shared-memory round trip', async () => {
  L.reset();
  L.onInput = () => R.provideInput('你好，世界');
  await R.run('print(input())');
  assert.equal(L.text(), '你好，世界\n');
});

test('input(): ending input raises EOFError in the program', async () => {
  L.reset();
  L.onInput = () => R.endInput();
  const res = await R.run('x = input()');
  assert.equal(res.error.type, 'EOFError');
});

test('time spent waiting for the learner to type does not count toward the limit', async () => {
  L.reset();
  L.onInput = () => setTimeout(() => R.provideInput('ok'), LIMIT + 400); // longer than the limit
  const res = await R.run('print(input())');
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.reason, undefined);
});

test('an infinite loop hits the time limit, is interrupted in place, and the runner keeps working', async (t) => {
  L.reset();
  const t0 = Date.now();
  const res = await R.run('print("start")\nwhile True:\n    pass');
  const elapsed = Date.now() - t0;
  t.diagnostic(`stopped ${elapsed - LIMIT} ms after the ${LIMIT} ms limit`);
  assert.equal(res.reason, 'timeout');
  assert.equal(res.interrupted, true);
  assert.equal(res.restarted, undefined, 'interrupt buffer stopped Python without restarting the worker');
  assert.ok(elapsed >= LIMIT - 20, `stopped early, after ${elapsed} ms`);
  assert.ok(elapsed < LIMIT + 2000, `stopped late, after ${elapsed} ms`);
  assert.match(L.text(), /^start\n/, 'output printed before the loop was shown');
  const next = await R.run('print("again")');
  assert.equal(next.ok, true);
});

test('a print just before a long loop shows right away, not only when the program ends', async () => {
  L.reset();
  let settled = false;
  const p = R.run('print("working...")\nwhile True:\n    pass').then((res) => ((settled = true), res));
  // The print must arrive while the loop is still running, not with the result.
  while (!/^working\.\.\.\n/.test(L.text()) && !settled) await sleep(10);
  assert.equal(settled, false, 'the output only arrived when the program ended');
  assert.match(L.text(), /^working\.\.\.\n/);
  assert.equal((await p).reason, 'timeout');
});

test('Stop interrupts a running program', async () => {
  L.reset();
  await R.ready(); // a restart left by the previous test must finish first, or Stop arrives before the run starts
  const p = R.run('i = 0\nwhile True:\n    i += 1');
  await sleep(200);
  R.stop();
  const res = await p;
  assert.equal(res.reason, 'stopped');
  assert.equal(res.interrupted, true);
});

test('Stop while waiting for input ends the program without a restart', async () => {
  L.reset();
  L.onInput = () => setTimeout(() => R.stop(), 50);
  const res = await R.run('x = input("Name? ")\nprint("never")');
  assert.equal(res.reason, 'stopped');
  assert.equal(res.restarted, undefined);
  assert.doesNotMatch(L.text(), /never/);
  assert.equal((await R.run('print(1)')).ok, true);
});

test('tests: a test that loops forever times out; the rest are marked not run', async () => {
  const tests = [
    { kind: 'call', fn: 'f', args: [1], expect: 1 },
    { kind: 'call', fn: 'f', args: [0], expect: 0 },
    { kind: 'call', fn: 'f', args: [2], expect: 2 },
  ];
  const seen = [];
  const res = await R.test('def f(n):\n    while n == 0:\n        pass\n    return n', tests, { onTest: (i) => seen.push(i) });
  assert.equal(res.timed_out, true);
  assert.equal(res.reason, 'timeout');
  assert.deepEqual(res.results.map((r) => [r.passed, !!r.timeout, !!r.not_run]), [[true, false, false], [false, true, false], [false, false, true]]);
  assert.deepEqual(seen, [0, 1]);
});

test('tests: each test gets its own time limit', async () => {
  // 3 tests x 600 ms each would exceed one 1500 ms limit, but each test alone is fine.
  const tests = [0, 1, 2].map((i) => ({ kind: 'call', fn: 'slow', args: [i], expect: i }));
  const res = await R.test('import time\ndef slow(n):\n    time.sleep(0.6)\n    return n', tests);
  assert.equal(res.passed, 3, JSON.stringify(res));
});

test('static checks run in the worker', async () => {
  const f = await R.check('def f(n):\n    print(n)\n');
  assert.ok(f.some((x) => x.id === 'print_in_function_no_return'));
});

test('one job at a time', async () => {
  const p = R.run('import time\ntime.sleep(0.2)');
  await assert.rejects(R.run('print(1)'), /busy/);
  await p;
});

test('without shared memory, Stop falls back to restarting the worker', async () => {
  const { runner, log } = makeRunner({ shared: false });
  try {
    await runner.ready();
    const p = runner.run('while True:\n    pass');
    await sleep(100);
    runner.stop();
    const res = await p;
    assert.equal(res.restarted, true);
    assert.equal(res.reason, 'stopped');
    assert.ok(log.statuses.includes('restarting'));
    const next = await runner.run('print("back")');
    assert.equal(next.ok, true);
    assert.match(log.text(), /back/);
    log.reset();
    log.onInput = () => assert.fail('no input prompt without shared memory');
    const noInput = await runner.run('input()');
    assert.equal(noInput.error.type, 'EOFError');
  } finally {
    runner.terminate();
  }
});
