// The tutor's reply check: solution leaks, code length, language, length.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkReply, normalizeLine, shapeOf, cleanReply } from '../src/server/ai/guard.js';

const solution = 'a = int(input("First number: "))\nb = int(input("Second number: "))\nprint(a + b)\n';
const starter = 'a = input("First number: ")\nb = input("Second number: ")\nprint(a + b)\n';
const ctx = { locale: 'en', solution, starter, code: starter };

test('normalizing ignores spaces and comments, not strings', () => {
  assert.equal(normalizeLine('  total = total + n   # add it'), 'total=total+n');
  assert.equal(normalizeLine('print("a # b")  # c'), 'print("a # b")');
  assert.equal(shapeOf('score=score+1'), '_=_+1');
  assert.equal(shapeOf('n=int(input("Age: "))'), '_=int(input("Age: "))');
});

test('a short Socratic hint passes', () => {
  const r = checkReply('What type does `input()` give you? Try `print(type(a))` and see.', ctx);
  assert.deepEqual(r, { ok: true, problems: [] });
});

test('quoting a solution line is a leak, even inline or with different spacing', () => {
  assert.deepEqual(checkReply('Change the first line to `a=int( input("First number: ") )`.', ctx).problems, ['solution_leak']);
  assert.deepEqual(checkReply('Try this:\n```python\nb = int(input("Second number: "))\n```', ctx).problems, ['solution_leak']);
});

test('lines the kid already has, or that are too generic, are not leaks', () => {
  // print(a + b) is in the starter: talking about it is fine
  assert.equal(checkReply('Look at `print(a + b)`. What are a and b right now?', ctx).ok, true);
});

test('the whole solution in plain text is a leak', () => {
  const r = checkReply('Write a = int(input("First number: ")) and b = int(input("Second number: ")) then print.', ctx);
  assert.ok(r.problems.includes('solution_leak'), JSON.stringify(r));
});

test('local models: renaming variables does not get a solution line through', () => {
  const sneaky = 'Try `x = int(input("First number: "))`.';
  assert.equal(checkReply(sneaky, ctx).ok, true, 'cloud: exact lines only');
  assert.deepEqual(checkReply(sneaky, { ...ctx, local: true }).problems, ['solution_leak']);
});

test('too much code', () => {
  const four = 'Like this:\n```\nx = 1\ny = 2\nz = 3\nprint(x)\n```';
  assert.deepEqual(checkReply(four, ctx).problems, ['too_much_code']);
  const three = 'Like this:\n```\nx = 1\ny = 2\nprint(x)\n```';
  assert.equal(checkReply(three, ctx).ok, true);
  assert.deepEqual(checkReply(three, { ...ctx, local: true }).problems, ['too_much_code'], 'local: 2 lines at most');
});

test('language and length', () => {
  assert.deepEqual(checkReply('看看 `input()` 返回的是什么类型？', ctx).problems, ['wrong_language']);
  assert.equal(checkReply('看看 `input()` 返回的是什么类型？试试打印 `type(a)`。', { ...ctx, locale: 'zh' }).ok, true);
  assert.deepEqual(checkReply('What type does input give you?', { ...ctx, locale: 'zh' }).problems, ['wrong_language']);
  assert.deepEqual(checkReply('word '.repeat(130), ctx).problems, ['too_long']);
  assert.deepEqual(checkReply('', ctx).problems, ['empty']);
});

test('read challenges have no solution to leak; the other checks still apply', () => {
  assert.equal(checkReply('What do the quotes around 5 tell Python?', { locale: 'en' }).ok, true);
});

test('local reasoning models: <think> blocks are dropped', () => {
  assert.equal(cleanReply('<think>the answer is int</think>\nWhat does `type()` say?'), 'What does `type()` say?');
  assert.equal(cleanReply('<think>never closed...'), '');
});
