// harness.py under Pyodide in Node: the same Python that grades in the browser.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { loadHarness } from './support/pyodide.js';

let H;
before(async () => {
  H = await loadHarness();
});

// ------------------------------------------------------------------------------------------------ run mode

test('run: prints stream out, input() reads lines and echoes the prompt into stdout', () => {
  const r = H.run('name = input("Name? ")\nprint("Hi", name)', { inputs: ['Mia'] });
  assert.equal(r.ok, true);
  assert.equal(r.out, 'Name? Hi Mia\n');
});

test('run: input() with nothing left raises EOFError, reported as the learner error', () => {
  const r = H.run('x = input()\n');
  assert.equal(r.ok, false);
  assert.equal(r.error.type, 'EOFError');
  assert.equal(r.error.line, 1);
});

test('run: a TypeError is trimmed to the learner frames, with line and source', () => {
  const r = H.run('a = "3"\nb = 4\nprint(a + b)\n');
  assert.equal(r.error.type, 'TypeError');
  assert.equal(r.error.line, 3);
  assert.equal(r.error.source_line, 'print(a + b)');
  assert.match(r.error.traceback, /File "<your code>", line 3/);
  assert.match(r.error.traceback, /print\(a \+ b\)/);
  assert.doesNotMatch(r.error.traceback, /jcode_harness|harness\.py/);
});

test('run: errors inside learner functions keep every learner frame', () => {
  const r = H.run('def f(x):\n    return x + 1\n\nf("5")\n');
  assert.equal(r.error.type, 'TypeError');
  assert.equal(r.error.line, 2);
  assert.match(r.error.traceback, /line 4[\s\S]*line 2/);
});

test('run: syntax errors carry the line and the 3.14 "did you mean" message', () => {
  const r = H.run('x = 5\nif x = 5:\n    print(x)\n');
  assert.equal(r.error.type, 'SyntaxError');
  assert.equal(r.error.line, 2);
  assert.match(r.error.message, /==/);
});

test('run: indentation errors are reported as IndentationError', () => {
  const r = H.run('for i in range(3):\nprint(i)\n');
  assert.equal(r.error.type, 'IndentationError');
});

test('run: show types prints repr and type, so "5" and 5 look different', () => {
  const r = H.run('print(5, "5", 2.0, True)', { showTypes: true });
  assert.equal(r.out, "5 ‹int› '5' ‹str› 2.0 ‹float› True ‹bool›\n");
  assert.equal(H.run('print(5, "5")').out, '5 5\n', 'show types is off by default');
});

test('run: show types does not leak into the next run', () => {
  H.run('print(1)', { showTypes: true });
  assert.equal(H.run('print("1")').out, '1\n');
});

test('run: exit() ends the program quietly; stderr is captured as its own stream', () => {
  assert.equal(H.run('print(1)\nexit()\nprint(2)').out, '1\n');
  const r = H.run('import sys\nprint("oops", file=sys.stderr)');
  assert.deepEqual(r.streams.at(-2), ['stderr', 'oops']);
});

test('run: runaway output is capped and flagged', () => {
  const r = H.run('for i in range(200000):\n    print("spam spam spam")');
  assert.equal(r.ok, true);
  assert.equal(r.truncated, true);
  assert.ok(r.out.length <= 100000);
});

const skips = (r) => r.streams.filter(([s]) => s === 'skip').map(([, t]) => t);

test('run: a capped run keeps the start and the end, with how much was skipped in between', () => {
  const r = H.run('for i in range(100000):\n    print(i)\nprint("the end")', { maxOutput: 10000 });
  assert.equal(r.truncated, true);
  assert.ok(r.out.length <= 10000, `kept ${r.out.length}`);
  assert.match(r.out, /^0\n1\n2\n/, 'the start');
  assert.match(r.out, /99999\nthe end\n$/, 'the end');
  const [pending, count] = skips(r);
  assert.equal(pending, 'pending');
  const [lines, chars] = count.split(',').map(Number);
  // what was skipped plus what was kept is everything printed, and the kept end starts on a fresh line
  const all = Array.from({ length: 100000 }, (_, i) => `${i}\n`).join('') + 'the end\n';
  assert.equal(r.out.length + chars, all.length);
  const kept = r.streams.slice(r.streams.findIndex(([s, t]) => s === 'skip' && t !== 'pending') + 1).map(([, t]) => t).join('');
  assert.match(kept, /^\d+\n/);
  assert.equal(Number(kept.split('\n')[0]) + kept.split('\n').length - 3, 99999, 'the kept end starts with a whole line');
  const headLines = r.out.slice(0, r.out.length - kept.length).split('\n').length - 1;
  assert.equal(headLines + lines + kept.split('\n').length - 1, 100001, 'every line is either shown or counted');
  assert.ok(lines > 90000);
});

test('run: output under the cap has no skip markers, and a bigger size keeps more', () => {
  const small = H.run('for i in range(3000):\n    print("x" * 50)');
  assert.equal(small.truncated, true, '153,000 characters is over the normal 100,000');
  const big = H.run('for i in range(3000):\n    print("x" * 50)', { maxOutput: 500000 });
  assert.equal(big.truncated, false);
  assert.equal(big.out.length, 153000);
  assert.deepEqual(skips(big), []);
});

test('run: an error at the end of a flood is kept, after the skipped part', () => {
  const r = H.run('import sys\nfor i in range(50000):\n    print(i)\nprint("last words", file=sys.stderr)\nprint(1 + "a")', { maxOutput: 5000 });
  assert.equal(r.error.type, 'TypeError');
  assert.deepEqual(r.streams.at(-1), ['stderr', 'last words\n']);
  assert.match(r.out, /49999\n/);
});

test('run: input() during skipping shows the held-back end and the question', () => {
  const r = H.run('for i in range(20000):\n    print(i)\nname = input("Name? ")\nprint("Hi", name)', { inputs: ['Mia'], maxOutput: 5000 });
  assert.equal(r.ok, true);
  const shownBeforeAnswer = r.out.slice(0, r.out.indexOf('Hi Mia'));
  assert.match(shownBeforeAnswer, /19999\nName\? $/);
  assert.match(r.out, /Hi Mia\n$/);
});

/** run_code with an interrupt (what Stop and the time limit do) raised from inside the page's write callback. */
function runInterrupted(code, { maxOutput, inputs = [], when }) {
  const ib = new Int32Array(new SharedArrayBuffer(4));
  H.py.setInterruptBuffer(ib);
  const streams = [];
  try {
    const queue = [...inputs];
    const res = JSON.parse(
      H.h.run_code(
        code,
        (s, t) => {
          streams.push([s, t]);
          if (when(streams)) Atomics.store(ib, 0, 2); // SIGINT: Python raises KeyboardInterrupt at its next check
        },
        () => (queue.length ? queue.shift() : null),
        false,
        undefined,
        maxOutput,
      ),
    );
    return { ...res, streams, out: streams.filter(([s]) => s !== 'skip').map(([, t]) => t).join('') };
  } finally {
    Atomics.store(ib, 0, 0);
    H.py.setInterruptBuffer(new Int32Array(new SharedArrayBuffer(4)));
  }
}
const afterCount = (streams) => streams.length >= 2 && streams.at(-2)[0] === 'skip' && streams.at(-2)[1] !== 'pending';

test('run: Stop while the kept end is being sent at the end: run_code still returns, with the end sent once', () => {
  let fired = false;
  const r = runInterrupted('for i in range(5000):\n    print(i)\nprint("bye")', {
    maxOutput: 1000,
    when: (st) => !fired && afterCount(st) && (fired = true),
  });
  assert.equal(r.truncated, true);
  assert.match(r.out, /4999\nbye\n$/);
  assert.equal(r.streams.filter(([s, t]) => s === 'skip' && t !== 'pending').length, 1, 'one count marker');
  assert.ok(r.out.length <= 1000, `kept ${r.out.length}`);
});

test('run: Stop while input() sends the held-back output: nothing is sent twice', () => {
  let fired = false;
  const r = runInterrupted('for i in range(5000):\n    print(i)\nname = input("Name? ")\nprint("Hi", name)', {
    maxOutput: 1000,
    inputs: ['Mia'],
    when: (st) => !fired && afterCount(st) && (fired = true),
  });
  assert.equal(r.interrupted, true);
  assert.equal(r.streams.filter(([s, t]) => s === 'skip' && t !== 'pending').length, 1, 'one count marker');
  assert.ok(r.out.length <= 1000, `kept ${r.out.length}`);
  assert.match(r.out, /4999\nName\? $/, 'the end and the question were sent');
});

/** Every character the endless counter printed is either shown once or counted as skipped. */
function assertAccounted(r, what) {
  // what the program printed before the Stop: 0, 1, 2 ... up to the last number shown (with its newline if shown)
  const last = Number(r.out.trimEnd().split('\n').at(-1));
  let printed = Array.from({ length: last + 1 }, (_, k) => `${k}\n`).join('');
  if (!r.out.endsWith('\n')) printed = printed.slice(0, -1);
  const count = r.streams.find(([s, t]) => s === 'skip' && t !== 'pending');
  const skipped = count ? Number(count[1].split(',')[1]) : 0;
  assert.equal(r.out.length + skipped, printed.length, what);
}

test('run: a Stop while output is still live: every character is shown once or counted', () => {
  for (let n = 3; n < 440; n += 7) { // the page sees about 440 writes before skipping starts
    let writes = 0;
    const r = runInterrupted('i = 0\nwhile True:\n    print(i)\n    i += 1', { maxOutput: 1000, when: () => ++writes === n });
    assert.equal(r.interrupted, true);
    assertAccounted(r, `stop after ${n} writes`);
  }
});

test('run: a Stop at any moment while output is being skipped: every character is shown once or counted', async () => {
  // the Stop comes from another thread after a delay, as the page's Stop button and time limit do
  const { Worker } = await import('node:worker_threads');
  const timer = new Worker('const { parentPort } = require("node:worker_threads"); parentPort.on("message", ({ ib, ms }) => setTimeout(() => { Atomics.store(ib, 0, 2); const again = setInterval(() => (Atomics.load(ib, 1) ? clearInterval(again) : Atomics.store(ib, 0, 2)), 100); }, ms)); parentPort.postMessage("ready");', { eval: true });
  await new Promise((r) => timer.once('message', r)); // started: the runs below keep this thread busy
  H.run('print("warm")'); // the first run imports things: a Stop should land in the program, not there
  try {
    for (let k = 0; k < 60; k++) {
      // [0]: the interrupt; [1]: set when the run is over. Like the page, the timer sends the Stop again until it
      // lands (Pyodide now and then takes one without raising it).
      const ib = new Int32Array(new SharedArrayBuffer(8));
      H.py.setInterruptBuffer(ib.subarray(0, 1));
      timer.postMessage({ ib, ms: 15 + (k % 20) * 4 });
      const streams = [];
      const res = JSON.parse(H.h.run_code('i = 0\nwhile True:\n    print(i)\n    i += 1', (s, t) => streams.push([s, t]), () => null, false, undefined, 1000));
      Atomics.store(ib, 1, 1);
      assert.equal(res.interrupted, true);
      assertAccounted({ streams, out: streams.filter(([s]) => s !== 'skip').map(([, t]) => t).join('') }, `timed stop ${k}`);
    }
  } finally {
    H.py.setInterruptBuffer(new Int32Array(new SharedArrayBuffer(4)));
    await timer.terminate();
  }
});

test('run: a Stop at any moment never lets a run show more than its size, even with big prints', async () => {
  const { Worker } = await import('node:worker_threads');
  const timer = new Worker('const { parentPort } = require("node:worker_threads"); parentPort.on("message", ({ ib, ms }) => setTimeout(() => { Atomics.store(ib, 0, 2); const again = setInterval(() => (Atomics.load(ib, 1) ? clearInterval(again) : Atomics.store(ib, 0, 2)), 100); }, ms)); parentPort.postMessage("ready");', { eval: true });
  await new Promise((r) => timer.once('message', r));
  H.run('print("warm")');
  try {
    for (let k = 0; k < 30; k++) {
      const ib = new Int32Array(new SharedArrayBuffer(8));
      H.py.setInterruptBuffer(ib.subarray(0, 1));
      timer.postMessage({ ib, ms: 10 + (k % 15) * 7 });
      let shown = 0;
      JSON.parse(H.h.run_code('while True:\n    for i in range(300):\n        print(i)\n    print("x" * 5000)', (s, t) => s !== 'skip' && (shown += t.length), () => null, false, undefined, 1000));
      Atomics.store(ib, 1, 1);
      assert.ok(shown <= 1000, `timed stop ${k}: shown ${shown}`);
    }
  } finally {
    H.py.setInterruptBuffer(new Int32Array(new SharedArrayBuffer(4)));
    await timer.terminate();
  }
});

test('run: answers to input() can not make a run show much more than twice its size', () => {
  const code = 'for k in range(12):\n    for i in range(10000):\n        print("line", k, i)\n    input("again? ")\nprint("bye")';
  const r = H.run(code, { inputs: Array(12).fill('y'), maxOutput: 100000 });
  assert.ok(r.out.length < 2 * 100000 + 12 * 2100, `shown ${r.out.length}`);
  assert.match(r.out, /line 11 9999\nagain\? bye\n$/, 'each answer still shows the end and the question');
});

test('run: answers that print almost nothing use up none of the room: the end of the run is kept in full', () => {
  const r = H.run('for k in range(8):\n    input("q? ")\nfor i in range(30000):\n    print("line", i)', { inputs: Array(8).fill('y') });
  const count = r.streams.findIndex(([s, t]) => s === 'skip' && t !== 'pending');
  const kept = r.streams.slice(count + 1).map(([, t]) => t).join('');
  assert.ok(kept.length > 19000, `kept end ${kept.length}`);
  const r2 = H.run('for k in range(6):\n    input("q? ")\nfor i in range(30000):\n    print("line", i)\nx = input("Last? ")\nprint("Thinking about", x)\nfor i in range(3000):\n    print("more", i)', { inputs: Array(7).fill('y') });
  assert.match(r2.out, /Last\? Thinking about y\n/, 'the reply to the last answer is shown');
});

test('run: after input(), a reply streams live again even when earlier output was skipped', () => {
  const r = H.run('for i in range(30000):\n    print(i)\nname = input("Name? ")\nprint("Working on it, " + name)', { inputs: ['Mia'], maxOutput: 5000 });
  const reply = r.streams.findIndex(([, t]) => t.includes('Working on it'));
  assert.ok(reply > 0);
  assert.equal(r.streams.slice(reply).filter(([s]) => s === 'skip').length, 0, 'no skipping after the answer');
  assert.match(r.out, /Name\? Working on it, Mia\n$/);
});

test('run: the output size is clamped, and a bad value means the default', () => {
  const tiny = H.run('print("y" * 5000)', { maxOutput: 10 });
  assert.equal(tiny.truncated, true);
  assert.ok(tiny.out.length >= 900 && tiny.out.length <= 1000, `kept ${tiny.out.length}`);
  const bad = H.run('print("y" * 150000)', { maxOutput: 'lots' });
  assert.ok(bad.out.length <= 100000 && bad.out.length > 99000);
  assert.ok(H.run('print("y" * 150000)', { maxOutput: Infinity }).out.length <= 100000, 'infinity means the default');
  const huge = H.run('print("y" * 2100000)', { maxOutput: 1e12 });
  assert.ok(huge.out.length <= 2000000 && huge.out.length > 1990000);
});

test('run: deep recursion is a RecursionError, not a crash', () => {
  const r = H.run('def f(n):\n    return f(n + 1)\nf(0)');
  assert.equal(r.error.type, 'RecursionError');
});

test('run: each run starts with a fresh namespace', () => {
  H.run('secret = 1');
  assert.equal(H.run('print(secret)').error.type, 'NameError');
});

// ------------------------------------------------------------------------------------------------ test mode

const calc = [
  { kind: 'stdout', stdin: '3\n4\n', expect_stdout: '7\n' },
  { kind: 'stdout', stdin: '10\n5\n', expect_stdout: '15\n', tags_on_fail: ['io.input_is_str'] },
];

test('tests: the classic str + str bug fails with its tag; the fix passes; prompts are not graded', () => {
  const bad = H.tests('a = input()\nb = input()\nprint(a + b)', calc);
  assert.equal(bad.passed, 0);
  assert.equal(bad.results[0].actual, '34\n');
  assert.deepEqual(bad.results[1].tags, ['io.input_is_str']);
  const good = H.tests('a = int(input("First: "))\nb = int(input("Second: "))\nprint(a + b)', calc);
  assert.equal(good.passed, 2);
  assert.equal(good.total, 2);
});

test('tests: function tests are strict about types ("5" is not 5, 2.0 is not 2)', () => {
  const tests = [{ kind: 'call', fn: 'double', args: [5], expect: 10 }];
  assert.equal(H.tests('def double(n):\n    return n * 2', tests).passed, 1);
  const asText = H.tests('def double(n):\n    return str(n * 2)', tests).results[0];
  assert.equal(asText.passed, false);
  assert.equal(asText.actual, "'10'");
  assert.equal(asText.actual_type, 'str');
  assert.equal(asText.expected_type, 'int');
  assert.equal(asText.input, 'double(5)');
  const asFloat = H.tests('def double(n):\n    return n * 2.0', tests).results[0];
  assert.equal(asFloat.passed, false);
});

test('tests: floats compare approximately; tuples via expect_py', () => {
  const r = H.tests('def third(x):\n    return x / 3\ndef pair():\n    return (1, "a")', [
    { kind: 'call', fn: 'third', args: [1], expect: 0.3333333333333333 },
    { kind: 'call', fn: 'third', args: [0.3], expect: 0.1 },
    { kind: 'call', fn: 'pair', args: [], expect_py: "(1, 'a')" },
    { kind: 'call', fn: 'pair', args: [], expect: [1, 'a'] },
  ]);
  assert.deepEqual(r.results.map((x) => x.passed), [true, true, true, false]);
});

test('tests: print instead of return shows up as None with the printed text kept', () => {
  const r = H.tests('def double(n):\n    print(n * 2)', [{ kind: 'call', fn: 'double', args: [5], expect: 10 }]).results[0];
  assert.equal(r.passed, false);
  assert.equal(r.actual, 'None');
  assert.equal(r.stdout, '10\n');
});

test('tests: a missing function is reported clearly', () => {
  const r = H.tests('def dubble(n):\n    return n * 2', [{ kind: 'call', fn: 'double', args: [5], expect: 10 }]).results[0];
  assert.equal(r.error.type, 'MissingFunction');
});

test('tests: whitespace/case-only differences fail but are flagged format_only', () => {
  const r = H.tests('print("hello  world")', [{ kind: 'stdout', expect_stdout: 'Hello world\n' }]).results[0];
  assert.equal(r.passed, false);
  assert.equal(r.format_only, true);
  const ok = H.tests('print("Hello world   ")\nprint()', [{ kind: 'stdout', expect_stdout: 'Hello world' }]);
  assert.equal(ok.passed, 1, 'trailing spaces and blank lines are ignored');
});

test('tests: a syntax error is a compile_error and no test runs', () => {
  const r = H.tests('print("hi"', calc);
  assert.equal(r.compile_error.type, 'SyntaxError');
  assert.ok(r.results.every((x) => x.not_run));
});

test('tests: arguments are deep-copied, so mutating them does not affect other tests', () => {
  const tests = [
    { kind: 'call', fn: 'grow', args: [[1]], expect: [1, 0] },
    { kind: 'call', fn: 'grow', args: [[1]], expect: [1, 0] },
  ];
  assert.equal(H.tests('def grow(xs):\n    xs.append(0)\n    return xs', tests).passed, 2);
});

// ------------------------------------------------------------------------------------------------ static checks

const ids = (code) => H.checks(code).map((f) => f.id);

test('checks: print without return in a function; a function never called', () => {
  const f = H.checks('def double(n):\n    print(n * 2)\n');
  assert.deepEqual(f.map((x) => x.id).sort(), ['func_defined_not_called', 'print_in_function_no_return']);
  assert.equal(f[0].line, 1);
  assert.deepEqual(ids('def double(n):\n    return n * 2\nprint(double(3))'), []);
});

test('checks: while loop whose condition never changes', () => {
  assert.deepEqual(ids('i = 0\nwhile i < 5:\n    print(i)\n'), ['while_var_not_updated']);
  assert.deepEqual(ids('i = 0\nwhile i < 5:\n    i += 1\n'), []);
  assert.deepEqual(ids('while True:\n    print(1)\n'), ['while_var_not_updated']);
  assert.deepEqual(ids('while True:\n    if input() == "q":\n        break\n'), []);
});

test('checks: accumulator reset inside the loop', () => {
  assert.deepEqual(ids('for x in [1, 2]:\n    total = 0\n    total += x\nprint(total)'), ['accumulator_init_in_loop']);
  assert.deepEqual(ids('total = 0\nfor x in [1, 2]:\n    total += x\nprint(total)'), []);
});

test('checks: input() used as a number without converting', () => {
  assert.deepEqual(ids('age = input()\nif age > 10:\n    print("big")'), ['input_used_as_number']);
  assert.deepEqual(ids('age = input()\nprint(age + 1)'), ['input_used_as_number']);
  assert.deepEqual(ids('age = int(input())\nif age > 10:\n    print("big")'), []);
  assert.deepEqual(ids('age = input()\nage = int(age)\nprint(age + 1)'), []);
});

test('checks: method results lost or misused', () => {
  assert.deepEqual(ids('xs = [3, 1]\nxs = xs.sort()'), ['none_method_result_assigned']);
  assert.deepEqual(ids('s = "hi"\ns.upper()\nprint(s)'), ['str_method_result_discarded']);
  assert.deepEqual(ids('s = "hi"\ns = s.upper()\nprint(s)'), []);
});

test('checks: loop shapes - remove while iterating, return on the first item, range(len+1)', () => {
  assert.deepEqual(ids('xs = [1, 2]\nfor x in xs:\n    xs.remove(x)'), ['remove_while_iterating']);
  const early = 'def has_even(xs):\n    for x in xs:\n        if x % 2 == 0:\n            return True\n        else:\n            return False\nprint(has_even([1, 2]))';
  assert.deepEqual(ids(early), ['return_in_loop_first_iteration']);
  assert.deepEqual(ids('xs = [1]\nfor i in range(len(xs) + 1):\n    print(xs[i])'), ['range_len_plus_one']);
});

test('checks: a syntax error gives no findings (the error itself is the signal)', () => {
  assert.deepEqual(H.checks('if x = 5:\n  pass'), []);
});

// ------------------------------------------------------------------------------------------------ inspect

test('inspect: output, value and type of a probe expression', () => {
  const r = H.inspect('a = "3"\nb = "4"\nc = a + b\nprint(c)', 'c');
  assert.equal(r.stdout, '34\n');
  assert.equal(r.value_repr, "'34'");
  assert.equal(r.type_name, 'str');
  assert.equal(r.error, null);
  assert.equal(H.inspect('x = 7 / 7', 'x').value_repr, '1.0');
  assert.equal(H.inspect('x = 7 / 7', 'x').type_name, 'float');
});

test('inspect: errors are reported by type, and input() is not available', () => {
  assert.equal(H.inspect('print("a" + 1)').error.type, 'TypeError');
  assert.equal(H.inspect('print(int("3.5"))').error.type, 'ValueError');
  assert.equal(H.inspect('x = input()').error.type, 'EOFError');
  const r = H.inspect('print("before")\nprint(1 + "x")', 'nothing');
  assert.equal(r.stdout, 'before\n');
  assert.equal(r.value_repr, null, 'the probe is skipped after an error');
});

test('checks: adding two raw input() values is flagged', () => {
  const f = H.checks('a = input()\nb = input()\nprint(a + b)');
  assert.deepEqual(f.map((x) => [x.id, x.kind, x.line]), [['input_used_as_number', 'join', 3]]);
  assert.deepEqual(H.checks('a = int(input())\nb = int(input())\nprint(a + b)'), []);
});
