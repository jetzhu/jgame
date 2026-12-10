// Every challenge, checked for structure and both languages, then run through the real grader.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { loadHarness } from './support/pyodide.js';
import { loadContent } from '../src/content/load.js';
import { validate, compile, TYPES } from '../src/content/validate.js';
import { selfTest } from '../src/content/selftest.js';
import { matchingChoices, normalizeOutput, shuffledOrder, localizeTests } from '../src/content/answers.js';

const content = loadContent();
let H;
before(async () => {
  H = await loadHarness();
});

test('content is valid: structure, both languages, references, ≥3 challenges per practiced KP', () => {
  const errors = validate(content);
  assert.deepEqual(errors, [], errors.join('\n'));
});

test('every challenge works in Python: solutions pass, starters fail, exactly one right choice', () => {
  const problems = selfTest(content.challenges, H);
  assert.deepEqual(problems, [], problems.join('\n'));
});

test('M2 coverage: the types unit and the first functions KPs have practice', () => {
  const kps = new Set(content.challenges.map((c) => c.kp));
  for (const k of ['var.assign', 'types.quotes', 'types.type_func', 'types.plus_depends', 'types.convert', 'io.input', 'types.compare',
    'func.define_call', 'func.params', 'func.return', 'func.design_patterns', 'func.return_types']) {
    assert.ok(kps.has(k), `no challenges for ${k}`);
  }
  const types = new Set(content.challenges.map((c) => c.type));
  for (const t of ['predict', 'type_detective', 'fix_bug', 'write_function']) assert.ok(types.has(t), `no ${t} challenges`);
  assert.ok(content.challenges.length >= 50, `only ${content.challenges.length} challenges`);
});

test('the compiled browser content has no solutions and keeps the curriculum order', () => {
  const out = compile(content);
  const json = JSON.stringify(out);
  for (const c of content.challenges.filter((c) => c.solution)) {
    assert.equal(out.challenges[c.id].solution, undefined);
  }
  assert.ok(!json.includes('"solution"'));
  assert.ok(!json.includes('"_file"'));
  assert.deepEqual(out.units.map((u) => u.id), content.curriculum.units.map((u) => u.id));
  const listed = out.units.flatMap((u) => u.kps.flatMap((k) => k.challenges));
  assert.equal(listed.length, content.challenges.length);
  for (const id of listed) assert.ok(TYPES.includes(out.challenges[id].type));
});

test('validation catches broken content', () => {
  const broken = structuredClone(content);
  const c = broken.challenges.find((x) => x.id === 'types-quotes-01');
  c.title = { en: 'Only English' };
  c.story = { en: 'Same Look', ' Different Type': null, zh: '一样' };
  c.choice_tags = { int: ['no.such_tag'] };
  c.kp = 'types.nope';
  broken.curriculum.units[1].kps[0].needs = ['var.assign'];
  const errors = validate(broken).join('\n');
  assert.match(errors, /types-quotes-01 title: zh text missing/);
  assert.match(errors, /unknown misconception tag no\.such_tag/);
  assert.match(errors, /unknown kp types\.nope/);
  assert.match(errors, /prerequisite cycle/);
  assert.match(errors, /types-quotes-01 story: unexpected key\(s\)  Different Type/);
});

test('self-test catches a wrong answer key and a starter that already passes', () => {
  const bad = [
    { id: 'x1', type: 'type_detective', ask: 'type', probe: 'b', code: 'b = "5"', choices: ['int', 'float'] },
    { id: 'x2', type: 'fix_bug', starter: 'print(7)', solution: 'print(7)', tests: [{ kind: 'stdout', stdin: '', expect_stdout: '7\n' }] },
    { id: 'x3', type: 'predict', code: 'print(1)\nprint(1)', choices: ['1\n1', '1\n1\n'] },
  ];
  const p = selfTest(bad, H).join('\n');
  assert.match(p, /x1 \(en\): 0 choices match/);
  assert.match(p, /x2 \(en\): the starter code already passes/);
  assert.match(p, /x3 \(en\): 2 choices match/);
});

test('answer helpers', () => {
  assert.equal(normalizeOutput('a  \nb\n\n\n'), 'a\nb');
  const ch = { type: 'type_detective', ask: 'error' };
  assert.deepEqual(matchingChoices(ch, ['TypeError', 'none'], { error: { type: 'TypeError' } }), [0]);
  assert.deepEqual(matchingChoices(ch, ['TypeError', 'none'], { error: null }), [1]);
  const o = shuffledOrder(4, 'types-quotes-01');
  assert.deepEqual([...o].sort(), [0, 1, 2, 3]);
  assert.deepEqual(o, shuffledOrder(4, 'types-quotes-01'), 'stable for the same id');
  assert.deepEqual(localizeTests([{ expect_stdout: { en: 'Hi\n', zh: '你好\n' }, stdin: 'x\n' }], 'zh'), [{ expect_stdout: '你好\n', stdin: 'x\n' }]);
});

test('Khan Academy links: every unit and most skills point at the real course pages', () => {
  const out = compile(content);
  const kps = out.units.flatMap((u) => u.kps);
  const fp = kps.find((k) => k.id === 'func.design_patterns').khan;
  assert.equal(
    fp.url,
    'https://www.khanacademy.org/computing/intro-to-python-fundamentals/x5279a44ae0ab15d6:playing-games-with-functions/x5279a44ae0ab15d6:function-definitions/a/function-design-patterns',
  );
  assert.equal(fp.unit_title, 'Playing games with functions');
  for (const u of out.units.filter((x) => x.khan)) assert.match(u.khan.url, /intro-to-python-fundamentals\/x5279a44ae0ab15d6:[a-z-]+$/);
  for (const k of kps.filter((x) => x.challenges.length)) assert.ok(k.khan?.url, `${k.id} has no Khan link`);
  assert.ok(kps.filter((x) => x.challenges.length && !x.khan.title).length <= 2, 'most practiced skills link to a page, not just a unit');
  const broken = structuredClone(content);
  broken.curriculum.units[0].kps[0].khan = { unit: 9, lesson: 'x', page: 'a/y', title: 'T' };
  broken.curriculum.units[1].kps[0].khan = { unit: 1, lesson: 'Bad Slug', page: 'q', title: '' };
  const errors = validate(broken).join('\n');
  assert.match(errors, /khan.unit 9 is not in khan_course/);
  assert.match(errors, /khan.lesson must be the lesson slug/);
  assert.match(errors, /khan.page must look like/);
});
