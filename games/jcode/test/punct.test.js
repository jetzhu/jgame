// Smart quotes and full-width punctuation from iPad and Chinese keyboards become the characters Python wants.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorState } from '@codemirror/state';
import { ensureSyntaxTree } from '@codemirror/language';
import { python } from '@codemirror/lang-python';
import { plainChar, plainText, inTextAt } from '../src/client/punct.js';

const inside = (doc, pos = doc.length) => {
  const s = EditorState.create({ doc, extensions: [python()] });
  return inTextAt(ensureSyntaxTree(s, s.doc.length, 5000), s.doc, pos);
};

test('curly quotes always become straight quotes', () => {
  for (const [c, p] of [['“', '"'], ['”', '"'], ['‘', "'"], ['’', "'"], ['＂', '"']]) {
    assert.equal(plainChar(c, false), p);
    assert.equal(plainChar(c, true), p, 'inside a string too: it is almost always the closing quote');
  }
});

test('full-width punctuation becomes plain in code, but stays as typed in strings and comments', () => {
  assert.equal(plainText('print（x）：', false), 'print(x):');
  assert.equal(plainChar('，', false), ',');
  assert.equal(plainChar('，', true), null, 'print("你好，世界") keeps its comma');
  assert.equal(plainChar('a', false), null);
  assert.equal(plainChar('你', false), null);
  assert.equal(plainText('abc', false), null);
});

test('text typed in one go: what is inside its own quotes or after # stays as typed', () => {
  assert.equal(plainText('“a，b”，', false), '"a，b",');
  assert.equal(plainText('x = 1  ＃ 注释，好', false), 'x = 1  # 注释，好');
  assert.equal(plainText('print（“你好，世界”）', false), 'print("你好，世界")');
});

test('inTextAt: strings and comments', () => {
  assert.equal(inside('print("hi'), true, 'typing in a string that is not closed yet');
  assert.equal(inside('print("hi")', 10), false, 'just after the closing quote');
  assert.equal(inside('print("hi")', 8), true, 'in the middle of the string');
  assert.equal(inside('print('), false);
  assert.equal(inside('x = 1  # 注释'), true, 'at the end of a comment');
  assert.equal(inside('s = """abc'), true, 'an open triple-quoted string');
  assert.equal(inside('s = f"n={n'), true, 'an open f-string');
  assert.equal(inside('name = "Mia"\nprint(name'), false, 'code after a closed string');
});
