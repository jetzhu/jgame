// Rule tests (check / repeat) and helper files: what M5's random and module challenges need from the grader.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { loadHarness } from './support/pyodide.js';

let H;
before(async () => {
  H = await loadHarness();
});

test('a rule test passes when the rule holds for the returned value', () => {
  const code = 'import random\ndef roll():\n    return random.randint(1, 6)\n';
  const t = [{ kind: 'call', fn: 'roll', args: [], check: 'type(result) is int and 1 <= result <= 6', check_text: 'a whole number from 1 to 6', repeat: 40, visible: true }];
  const ok = H.tests(code, t);
  assert.equal(ok.passed, 1);
  const bad = H.tests('import random\ndef roll():\n    return random.randint(0, 6)\n', t);
  assert.equal(bad.passed, 0, 'randint(0, 6) gives a 0 sooner or later in 40 runs');
  assert.equal(bad.results[0].expected, 'a whole number from 1 to 6');
  const str = H.tests('def roll():\n    return "4"\n', t);
  assert.equal(str.passed, 0);
  assert.equal(str.results[0].actual_type, 'str');
});

test('a rule test on printed output sees out and lines; a broken rule counts as failing, not as a crash', () => {
  const code = 'import random\nprint(random.choice(["heads", "tails"]))\n';
  assert.equal(H.tests(code, [{ kind: 'stdout', check: 'out in ("heads", "tails")', repeat: 20 }]).passed, 1);
  assert.equal(H.tests('print(1)\nprint(2)\n', [{ kind: 'stdout', check: 'len(lines) == 2 and lines[1] == "2"' }]).passed, 1);
  assert.equal(H.tests('print(1)\n', [{ kind: 'stdout', check: 'lines[5] == "x"' }]).passed, 0);
});

test('helper files can be imported, are fresh for every test, and go away for the next challenge', () => {
  const files = { 'shapes.py': 'count = 0\ndef square(n):\n    global count\n    count += 1\n    return n * n\n' };
  const code = 'import shapes\nprint(shapes.square(3), shapes.count)\n';
  const r = H.tests(code, [{ kind: 'stdout', expect_stdout: '9 1\n' }, { kind: 'stdout', expect_stdout: '9 1\n' }], files);
  assert.equal(r.passed, 2, 'the second test does not see the first one\'s count');
  assert.equal(H.inspect('import shapes\nx = shapes.square(4)', 'x', files).value_repr, '16');
  const run = H.run('from shapes import square\nprint(square(5))', { files });
  assert.equal(run.out, '25\n');
  const gone = H.inspect('import shapes', null, null);
  assert.equal(gone.error?.type, 'ModuleNotFoundError');
});

test('a class can be tested with a rule; a failing object shows its class (or its __str__), never a memory address', () => {
  const plain = 'class Pet:\n    def __init__(self, name):\n        self.name = name\n';
  const t = [
    { kind: 'call', fn: 'Pet', args: ['Rex'], check: "result.name == 'Rex'", check_text: 'the name is Rex', visible: true },
    { kind: 'call', fn: 'Pet', args: ['Bo'], check: "result.name == 'Max'", check_text: 'the name is Max', visible: true },
  ];
  const r = H.tests(plain, t);
  assert.deepEqual(r.results.map((x) => x.passed), [true, false]);
  assert.equal(r.results[1].actual, 'Pet object');
  const withStr = plain + '    def __str__(self):\n        return "Pet " + self.name\n';
  assert.equal(H.tests(withStr, t).results[1].actual, 'Pet(Pet Bo)');
  assert.doesNotMatch(JSON.stringify(H.tests(plain, t)), /0x[0-9a-f]+/);
});
