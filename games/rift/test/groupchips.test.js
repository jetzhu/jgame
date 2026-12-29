// The group chips' plan (docs/CAMPAIGN.md 7.2, docs/TOUCH.md 2.2): src/client/groupchips.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GROUP_KEYS, LOW_KEYS, chipPlan } from '../src/client/groupchips.js';

test('ten chips in keyboard order, 0 last and a real group; - and = are not groups', () => {
  assert.deepEqual(GROUP_KEYS, [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]);
  assert.equal(new Set(GROUP_KEYS).size, 10);
  assert.equal(LOW_KEYS, 4);
});

test('a landscape phone shows the first filled higher groups inline, the rest only behind the more chip', () => {
  const counts = (o) => GROUP_KEYS.map((n) => o[n] || 0);
  assert.deepEqual(chipPlan(counts({}), 3), { inline: [], behind: [], sig: '0,0,0,0,0,0,0,0,0,0|3' });
  // groups 1-4 never count: they are always shown
  assert.deepEqual(chipPlan(counts({ 1: 2, 4: 1 }), 3).inline, []);
  // group 0 is filled (count at the last index): it is a higher group like 5-9
  assert.deepEqual(chipPlan(counts({ 0: 3 }), 3), { inline: [0], behind: [], sig: '0,0,0,0,0,0,0,0,0,3|3' });
  const p = chipPlan(counts({ 5: 1, 7: 2, 9: 4, 0: 1 }), 3);
  assert.deepEqual(p.inline, [5, 7, 9]);
  assert.deepEqual(p.behind, [0]);
  // a short screen has room for one
  assert.deepEqual(chipPlan(counts({ 5: 1, 0: 1 }), 1), { inline: [5], behind: [0], sig: '0,0,0,0,1,0,0,0,0,1|1' });
  // the signature changes with the cap (a resize), so the chips are redrawn
  assert.notEqual(chipPlan(counts({ 5: 1 }), 1).sig, chipPlan(counts({ 5: 1 }), 3).sig);
});
