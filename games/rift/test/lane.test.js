// The touch message lane (docs/TOUCH.md 5.1, 8.2): src/client/lane.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { arbitrate, laneMode, LANE, STACK_MIN, stackWidth } from '../src/client/lane.js';

const all = Object.fromEntries(LANE.map((id) => [id, true]));
const ids = (s) => [...s].sort();

test('phones show exactly one item, in priority order', () => {
  for (const layout of ['phoneL', 'phoneP']) {
    let wants = { ...all };
    const order = [];
    for (let i = 0; i < LANE.length; i++) {
      const r = arbitrate(wants, layout, 844);
      assert.equal(r.mode, 'one');
      assert.ok(r.show.size <= 1, `${layout}: ${[...r.show]}`);
      if (!r.show.size) break;
      const [id] = r.show;
      order.push(id);
      wants = { ...wants, [id]: false };
    }
    assert.deepEqual(order, ['mode', 'tutorial', 'story', 'tip', 'warn', 'coach'], 'alerts never take the lane on a phone');
  }
});

test('a held story line comes back when the mode bar goes', () => {
  const a = arbitrate({ mode: true, story: true }, 'phoneL', 844);
  assert.deepEqual(ids(a.show), ['mode']);
  assert.deepEqual(ids(a.held), ['story']);
  const b = arbitrate({ mode: false, story: true }, 'phoneL', 844);
  assert.deepEqual(ids(b.show), ['story']);
  assert.equal(b.held.size, 0);
});

test('alerts on phones never show in the lane but light the Alert dot', () => {
  const r = arbitrate({ alert: true }, 'phoneP', 390);
  assert.equal(r.show.size, 0);
  assert.equal(r.dot, true);
  assert.equal(arbitrate({ coach: true }, 'phoneP', 390).dot, false);
});

test('tablets stack: the mode bar replaces the story line, alerts and the tutorial stack below', () => {
  const r = arbitrate({ mode: true, story: true, alert: true, warn: true, tutorial: true }, 'desk', 1180);
  assert.equal(r.mode, 'stack');
  assert.deepEqual(ids(r.show), ['alert', 'mode', 'tutorial', 'warn']);
  assert.deepEqual(ids(r.held), ['story']);
  assert.equal(r.dot, false);
  assert.deepEqual(ids(arbitrate({ story: true, alert: true }, 'desk', 1180).show), ['alert', 'story']);
});

test('a tablet whose stack would be narrower than 320 px falls back to one item; no touch UI: off', () => {
  assert.ok(stackWidth(820) < STACK_MIN);
  assert.equal(laneMode('compact', 820), 'one');
  assert.equal(laneMode('desk', 1180), 'stack');
  assert.equal(laneMode('desk', 1366), 'stack');
  assert.equal(laneMode('compact', 1023), 'one');
  const r = arbitrate({ mode: true, story: true }, 'mouse', 1280);
  assert.equal(r.mode, 'off');
  assert.deepEqual(ids(r.show), ['mode', 'story']);
});
