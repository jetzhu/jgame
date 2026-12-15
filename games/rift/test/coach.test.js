// Coach marks for players who skip the tutorial (docs/TOUCH.md 4.5; test list 8.2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCoach, COACH_MARKS, COACH_FIRST_MS, COACH_GAP_MS, loadTouchPrefs, saveTouchPrefs, TOUCH_KEY } from '../src/client/coach.js';

test('the three marks come in order, never in the first 10 s, at most one per 20 s', () => {
  const c = createCoach();
  assert.equal(c.update(0), null);
  assert.equal(c.update(COACH_FIRST_MS - 1), null);
  assert.equal(c.update(COACH_FIRST_MS).id, 1);
  assert.equal(c.update(COACH_FIRST_MS + 5000).id, 1, 'the mark stays until done or dismissed');
  c.done(1);
  assert.equal(c.update(COACH_FIRST_MS + 6000), null, 'the next one waits 20 s after the last one showed');
  assert.equal(c.update(COACH_FIRST_MS + COACH_GAP_MS).id, 2);
  assert.ok(c.dismiss());
  assert.equal(c.update(COACH_FIRST_MS + COACH_GAP_MS + 1), null);
  assert.equal(c.update(COACH_FIRST_MS + 2 * COACH_GAP_MS).id, 3);
  c.done(3);
  assert.equal(c.update(1e9), null);
  assert.ok(c.finished());
  assert.deepEqual(c.seen(), [1, 2, 3]);
  assert.equal(COACH_MARKS.length, 3);
});

test('never in a campaign battle', () => {
  const c = createCoach({ campaign: true });
  for (const t of [0, 10000, 60000, 1e6]) assert.equal(c.update(t), null);
});

test('a seen mark never returns; a gesture made before its mark shows counts', () => {
  const c = createCoach({ seen: [1] });
  assert.equal(c.update(0), null);
  assert.equal(c.update(COACH_FIRST_MS).id, 2);
  assert.equal(c.done(3), true, 'two-finger tap made early');
  assert.equal(c.done(3), false, 'only news once');
  c.done(2);
  assert.equal(c.update(1e9), null);
  assert.ok(c.finished());
  const d = createCoach({ seen: [1, 2, 3, 99] });
  assert.ok(d.finished());
  assert.equal(d.update(1e9), null);
});

test('touch prefs survive a broken store', () => {
  const mem = {};
  const st = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
  assert.deepEqual(loadTouchPrefs(st), {});
  saveTouchPrefs(st, { coach: [1, 2] });
  assert.deepEqual(loadTouchPrefs(st), { coach: [1, 2] });
  mem[TOUCH_KEY] = '{oops';
  assert.deepEqual(loadTouchPrefs(st), {});
  assert.deepEqual(loadTouchPrefs(null), {});
  saveTouchPrefs({ setItem() { throw new Error('quota'); } }, { coach: [] });
});
