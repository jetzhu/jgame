// Local progress: attempts, first-try credit, simple levels, and what comes next.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { _useStorage, record, getProgress, kpLevel, nextChallenge } from '../src/client/progress.js';

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m };
};
let store;
beforeEach(() => {
  store = memory();
  _useStorage(store);
});

test('first-try credit only without earlier tries, hints or a reveal', () => {
  record('a', 'solved');
  record('b', 'wrong', { tags: ['io.input_is_str'] });
  record('b', 'solved');
  record('c', 'solved', { hints: 1 });
  const p = getProgress();
  assert.deepEqual([p.c.a.first, p.c.b.first, p.c.c.first], [true, false, false]);
  assert.equal(p.c.b.tries, 2);
  assert.deepEqual(p.tags, { 'io.input_is_str': 1 });
  assert.equal(p.log.length, 4);
  assert.ok(JSON.parse(store.m.get('jcode.progress.v1')).c.a.solved, 'saved to storage');
  _useStorage(store);
  assert.equal(getProgress().c.b.tries, 2, 'read back from storage');
});

test('a solve after a reveal is not first-try, and a second solve changes nothing', () => {
  record('a', 'wrong');
  record('a', 'revealed');
  record('a', 'solved');
  assert.equal(getProgress().c.a.first, false);
  record('x', 'solved');
  record('x', 'solved', { hints: 2 });
  assert.equal(getProgress().c.x.first, true);
});

test('levels', () => {
  const ids = ['a', 'b', 'c'];
  const p = (c) => ({ c, tags: {}, log: [] });
  const s = (first) => ({ solved: true, first, tries: 1 });
  assert.equal(kpLevel(ids, p({})), 'new');
  assert.equal(kpLevel(ids, p({ a: { solved: false, tries: 1 } })), 'attempted');
  assert.equal(kpLevel(ids, p({ a: s(true) })), 'familiar');
  assert.equal(kpLevel(ids, p({ a: s(false), b: s(false), c: s(true) })), 'proficient');
  assert.equal(kpLevel(ids, p({ a: s(true), b: s(false), c: s(true) })), 'mastered');
});

test('next challenge: the first unsolved after this one, wrapping around', () => {
  const order = ['a', 'b', 'c', 'd'];
  const p = { c: { a: { solved: true }, c: { solved: true } } };
  assert.equal(nextChallenge(order, p), 'b');
  assert.equal(nextChallenge(order, p, 'b'), 'd');
  assert.equal(nextChallenge(order, p, 'd'), 'b');
  assert.equal(nextChallenge(order, { c: Object.fromEntries(order.map((x) => [x, { solved: true }])) }), null);
});
