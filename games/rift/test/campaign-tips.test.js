// The tips of the first campaign battles (docs/CAMPAIGN.md 7.6): src/campaign/tips.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTips, tipShown, TIP_GAP_MS, TIP_ORDER } from '../src/campaign/tips.js';
import { TIPS } from '../src/campaign/story.js';

test('every tip of 7.6 has text and a place in the order', () => {
  assert.deepEqual([...TIP_ORDER].sort(), Object.keys(TIPS).sort());
});

test('a tip fires on its condition, once, at most one every TIP_GAP_MS', () => {
  const t = createTips();
  assert.equal(t.update({ sec: 10 }, 0), null);
  const a = t.update({ sec: 20, supply: 14, supplyCap: 15 }, 1000);
  assert.equal(a.id, 'supply');
  assert.equal(a.speaker, 'varga');
  assert.equal(t.update({ sec: 200, pump: false }, 2000), null, 'the gap holds the next tip back');
  assert.equal(t.update({ sec: 200, pump: false }, 1000 + TIP_GAP_MS).id, 'noflux');
  assert.equal(t.update({ sec: 20, supply: 14, supplyCap: 15 }, 1000 + 3 * TIP_GAP_MS), null, 'shown once');
});

test('the profile decides: seen tips stay quiet, taught ones come back, amove and groups only when taught', () => {
  assert.equal(createTips({ seen: ['armory'] }).update({ armory: true }, 0), null);
  assert.equal(createTips({ seen: ['repair'], taught: ['repair'] }).update({ damaged: true, idleNow: true }, 0).id, 'repair');
  assert.equal(createTips().update({ plainMove: true }, 0), null);
  assert.equal(createTips({ taught: ['amove'] }).update({ plainMove: true }, 0).id, 'amove');
  assert.equal(createTips({ taught: ['groups'] }).update({}, 0).id, 'groups');
});

test('touch devices get the touch tip first and the touch wording', () => {
  const t = createTips({ touch: true });
  assert.equal(t.update({ idleWorker: true }, 0).id, 'touch');
  assert.equal(t.update({ idleWorker: true }, TIP_GAP_MS).text, TIPS.idle.touch);
});

test('the turret tip waits for the 90 s before the first attack', () => {
  const ctx = (sec) => ({ sec, barracks: true, turret: false, firstSec: 300 });
  assert.equal(createTips().update(ctx(100), 0), null);
  assert.equal(createTips().update(ctx(215), 0).id, 'turret');
  assert.equal(createTips().update(ctx(301), 0), null);
});

test('tipShown marks a tip seen and no longer left to teach', () => {
  const p = tipShown({ tips: ['a'], tutorialTips: ['repair', 'amove'], comms: 'all' }, 'repair');
  assert.deepEqual(p.tips, ['a', 'repair']);
  assert.deepEqual(p.tutorialTips, ['amove']);
  assert.equal(p.comms, 'all');
});

test('the variant is picked per update (ctx.touch), and both words come back for the caller (TOUCH.md 7.4)', () => {
  const t = createTips();
  const a = t.update({ idleWorker: true, touch: false }, 0);
  assert.equal(a.id, 'idle');
  assert.equal(a.text, TIPS.idle.text);
  assert.equal(a.mouse, TIPS.idle.text);
  assert.equal(a.touch, TIPS.idle.touch);
  const b = createTips().update({ idleWorker: true, touch: true }, 0);
  assert.equal(b.id, 'touch', 'touch only: the touch tip first');
  assert.equal(createTips().update({ damaged: true, idleNow: true, touch: true }, 0).id, 'touch');
});

test('the army tip: touch only, in the second campaign battle', () => {
  assert.equal(createTips({ seen: ['touch'] }).update({ touch: true, second: true }, 0).id, 'army');
  assert.equal(createTips({ seen: ['touch'] }).update({ touch: false, second: true }, 0), null);
  assert.equal(createTips({ seen: ['touch'] }).update({ touch: true, second: false }, 0), null);
});
