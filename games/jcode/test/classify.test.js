// The misconception classifier, fed with real grader output (harness.py under Pyodide).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { loadHarness } from './support/pyodide.js';
import { classify, tagsForError } from '../src/content/classify.js';
import { loadContent } from '../src/content/load.js';

let H;
before(async () => {
  H = await loadHarness();
});

const ADD = [
  { kind: 'stdout', stdin: '3\n4\n', expect_stdout: '7\n' },
  { kind: 'stdout', stdin: '10\n5\n', expect_stdout: '15\n' },
];
const DOUBLE = [
  { kind: 'call', fn: 'double', args: [5], expect: 10 },
  { kind: 'call', fn: 'double', args: [0], expect: 0 },
];
const tagsOf = (code, tests, type) => classify(H.tests(code, tests), H.checks(code), { type });

test('input() used as a number: "3" + "4" gives 34', () => {
  const tags = tagsOf('a = input()\nb = input()\nprint(a + b)', ADD, 'fix_bug');
  assert.equal(tags[0], 'io.input_is_str');
});

test('mixing text and numbers: TypeError', () => {
  assert.deepEqual(tagsOf('a = input()\nprint(a + 1)', ADD, 'write_program').slice(0, 2), ['io.input_is_str', 'types.mixing_error']);
  assert.deepEqual(tagsOf('a = int(input())\nb = int(input())\nprint("sum: " + (a + b))', ADD, 'write_program'), ['types.mixing_error']);
});

test('functions: print instead of return, None, text instead of a number', () => {
  assert.equal(tagsOf('def double(n):\n    print(n * 2)', DOUBLE, 'write_function')[0], 'func.print_not_return');
  assert.deepEqual(tagsOf('def double(n):\n    n * 2', DOUBLE, 'write_function'), ['func.return_none']);
  assert.deepEqual(tagsOf('def double(n):\n    return str(n * 2)', DOUBLE, 'write_function'), ['func.return_str_not_number']);
  assert.ok(tagsOf('def double(n)\n    return n * 2', DOUBLE, 'write_function').includes('syntax.missing_colon'));
});

test('authored test tags come first, and only from failed tests', () => {
  const tests = [
    { ...ADD[0], tags_on_fail: ['types.str_join_not_add'] },
    { ...ADD[1], tags_on_fail: ['output.format'] },
  ];
  const res = H.tests('a = int(input())\nb = int(input())\nprint(a + b if a < 5 else a * b)', tests);
  assert.deepEqual(classify(res), ['output.format']);
});

test('format-only misses and timeouts', () => {
  const t = [{ kind: 'stdout', stdin: '', expect_stdout: 'Hello World\n' }];
  assert.deepEqual(classify(H.tests('print("hello   world")', t)), ['output.format']);
  assert.ok(classify({ results: [{ passed: false, timeout: true }] }).includes('loop.infinite_while'));
});

test('error rules', () => {
  assert.deepEqual(tagsForError({ type: 'NameError', message: "name 'totl' is not defined" }), ['var.typo_name']);
  assert.deepEqual(tagsForError({ type: 'ValueError', message: "invalid literal for int() with base 10: '3.5'" }), ['types.int_of_float_text']);
  assert.deepEqual(tagsForError({ type: 'ValueError', message: "invalid literal for int() with base 10: 'abc'" }), []);
  assert.deepEqual(tagsForError({ type: 'IndentationError', message: 'expected an indented block' }), ['syntax.indent']);
  assert.deepEqual(tagsForError(H.inspect('if 3 = 3:\n    pass').error), ['bool.assign_vs_equal']);
  assert.deepEqual(tagsForError(H.inspect('print("5" < 3)').error), ['io.input_is_str']);
  assert.deepEqual(tagsForError(H.inspect('def f(a, b):\n    return a\nf(1)').error), ['func.missing_args']);
});

test('every tag the classifier can produce exists in the catalogue', async () => {
  const src = new URL('../src/content/classify.js', import.meta.url);
  const text = (await import('node:fs')).readFileSync(src, 'utf8');
  const known = new Set(loadContent().misconceptions.misconceptions.map((m) => m.id));
  const used = [...text.matchAll(/'([a-z]+\.[a-z_]+)'/g)].map((m) => m[1]).filter((t) => !/^(func_|print_)/.test(t));
  assert.ok(used.length > 10);
  for (const t of used) assert.ok(known.has(t), `classify.js uses unknown tag ${t}`);
});
