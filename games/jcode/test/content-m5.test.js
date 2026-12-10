// The M5 challenge kinds (parsons, fill), rule tests and helper files: validation, self-test and what the browser gets.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { loadContent } from '../src/content/load.js';
import { validate, compile } from '../src/content/validate.js';
import { selfTest } from '../src/content/selftest.js';
import { parsonsBlocks, assembleParsons, fillTemplate, solutionOf, splitTemplate } from '../src/content/answers.js';
import { loadHarness } from './support/pyodide.js';

let H;
const real = loadContent();
before(async () => {
  H = await loadHarness();
});

const T = (en, zh) => ({ en, zh });
const base = { difficulty: 2, title: T('Title', '标题'), story: T('Story.', '故事。'), hints: [T('Hint one.', '提示一。'), T('Hint two.', '提示二。')] };

const PARSONS = {
  ...base,
  id: 'loop-accumulator-90',
  kp: 'loop.accumulator',
  type: 'parsons',
  solution: 'total = 0\nfor n in range(1, 4):\n    total = total + n\nprint(total)\n',
  distractors: ['total = total + 1'],
  tests: [{ kind: 'stdout', expect_stdout: '6\n', visible: true }],
};
const FILL = {
  ...base,
  id: 'io-input-90',
  kp: 'io.input',
  type: 'fill',
  template: 'a = ___(input("A: "))\nprint(a + ___)\n',
  blanks: ['int', '1'],
  tests: [
    { kind: 'stdout', stdin: '4\n', expect_stdout: '5\n', visible: true },
    { kind: 'stdout', stdin: '9\n', expect_stdout: '10\n' },
  ],
};
const RANDOM = {
  ...base,
  id: 'mod-import-random-90',
  kp: 'mod.import_random',
  type: 'write_function',
  starter: 'import random\n\ndef roll():\n    return random.randint(0, 6)\n',
  solution: 'import random\n\ndef roll():\n    return random.randint(1, 6)\n',
  tests: [{ kind: 'call', fn: 'roll', args: [], check: 'type(result) is int and 1 <= result <= 6', check_text: T('a whole number from 1 to 6', '1 到 6 之间的整数'), repeat: 60, visible: true }],
};
const MODULE = {
  ...base,
  id: 'func-modules-90',
  kp: 'func.modules',
  type: 'predict',
  files: { 'shapes.py': 'def square(n):\n    return n * n\n' },
  code: 'import shapes\nprint(shapes.square(3))\n',
  choices: ['9', '6', 'square(3)'],
  explain: T('shapes.square(3) runs the function from shapes.py.', 'shapes.square(3) 运行 shapes.py 里的函数。'),
};

const structural = (cs) => validate({ ...real, challenges: cs }).filter((e) => !/needs at least 3|has \d challenge|needs an `about`/.test(e));

test('good examples of each new kind validate and pass the self-test', () => {
  const all = [PARSONS, FILL, RANDOM, MODULE];
  assert.deepEqual(structural(all), []);
  assert.deepEqual(selfTest(all, H), []);
});

test('the browser gets shuffled blocks without the solution or blanks; distractors are mixed in', () => {
  const out = compile({ ...real, challenges: [PARSONS, FILL] });
  const p = out.challenges[PARSONS.id];
  assert.equal(p.solution, undefined);
  assert.equal(p.distractors, undefined);
  assert.equal(p.blocks.length, 5);
  assert.ok(p.blocks.every((b) => b.indent === undefined), 'the kid sets the indentation');
  assert.notDeepEqual(p.blocks.map((b) => b.text), ['total = 0', 'for n in range(1, 4):', 'total = total + n', 'print(total)', 'total = total + 1']);
  const f = out.challenges[FILL.id];
  assert.equal(f.blanks, undefined);
  assert.equal(splitTemplate(f.template).length, 3);
  assert.equal(solutionOf(FILL, 'en'), 'a = int(input("A: "))\nprint(a + 1)\n');
  assert.equal(fillTemplate(FILL.template, ['int']), 'a = int(input("A: "))\nprint(a + )\n');
});

test('assembling a Parsons program uses the kid\'s order and indentation', () => {
  const blocks = parsonsBlocks({ ...PARSONS, indent: 'kid' }, 'en');
  const at = (t) => blocks.findIndex((b) => b.text === t);
  const code = assembleParsons(blocks, [
    { b: at('total = 0'), indent: 0 },
    { b: at('for n in range(1, 4):'), indent: 0 },
    { b: at('total = total + n'), indent: 1 },
    { b: at('print(total)'), indent: 0 },
  ]);
  assert.equal(code, PARSONS.solution);
  assert.equal(H.tests(code, PARSONS.tests).passed, 1);
  const given = parsonsBlocks({ ...PARSONS, indent: 'given' }, 'en');
  assert.equal(given.find((b) => b.text === 'total = total + n').indent, 1);
});

test('the checks catch broken puzzles', () => {
  const problems = (c) => [...structural([c]), ...selfTest([c], H)].join('\n');
  assert.match(problems({ ...PARSONS, solution: 'print(1)\nprint(1)\nprint(1)\n', tests: [{ kind: 'stdout', expect_stdout: '1\n1\n1\n', visible: true }] }), /order must matter/);
  assert.match(problems({ ...PARSONS, distractors: ['print(total)'] }), /also a solution line/);
  assert.match(problems({ ...PARSONS, solution: 'print(1)\n' }), /3-12 lines/);
  assert.match(problems({ ...FILL, blanks: ['int'] }), /one answer per ___/);
  assert.match(problems({ ...FILL, blanks: ['str', '1'] }), /solution fails/);
  assert.match(problems({ ...RANDOM, tests: [{ ...RANDOM.tests[0], check_text: undefined }] }), /check_text/);
  assert.match(problems({ ...RANDOM, starter: RANDOM.solution }), /starter code already passes/);
  assert.match(problems({ ...MODULE, files: { 'Shapes.PY': 'x = 1' } }), /lowercase name/);
});
