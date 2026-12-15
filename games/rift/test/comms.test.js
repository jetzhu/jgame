// The in-battle radio panel (docs/CAMPAIGN.md 8.5) over a minimal fake DOM: on touch, a tap on the story card
// hides it and tells the director (onDismiss), like the dismiss button, so the next queued line is not held back.
import { test } from 'node:test';
import assert from 'node:assert/strict';

function fakeEl(id) {
  return {
    id, hidden: false, innerHTML: '', textContent: '', dataset: {}, offsetWidth: 0, onclick: null, scrollTop: 0, scrollHeight: 0,
    classList: { toggle() {}, add() {}, remove() {} },
    querySelector: () => fakeEl('q'),
  };
}
const els = new Map();
// a canvas whose 2D context accepts any drawing call (the portraits are drawn, then read back as a data URL)
const noop = new Proxy(function () {}, { get: () => noop, apply: () => noop, set: () => true });
const fakeCanvas = () => ({ width: 0, height: 0, getContext: () => noop, toDataURL: () => 'data:,' });
globalThis.document = {
  getElementById: (id) => { if (!els.has(id)) els.set(id, fakeEl(id)); return els.get(id); },
  createElement: fakeCanvas,
};
const { Radio, TOUCH_STORY_MS } = await import('../src/client/comms.js');

const target = (x) => ({ closest: (sel) => (sel === '[data-x]' && x ? {} : null) });
const line = (pri, ms = 5000) => ({ speaker: 'varga', text: 'Hold the line.', pri, slot: 'radio', ms });

test('touch: tapping the story card hides it and calls onDismiss', () => {
  let n = 0;
  const r = new Radio({ touch: true, onDismiss: () => n++ });
  r.show(line('story'), 0);
  assert.equal(r.el.hidden, false);
  r.tick(5000);
  assert.equal(r.el.hidden, false, 'a touch story card stays at least 12 s');
  r.el.onclick({ target: target(false) });
  assert.equal(r.el.hidden, true);
  assert.equal(n, 1);
  r.el.onclick({ target: target(false) }); // nothing on show: no second dismiss
  assert.equal(n, 1);
  r.show(line('story'), 0);
  r.tick(TOUCH_STORY_MS);
  assert.equal(r.el.hidden, true);
  r.destroy();
});

test('desktop: only the dismiss button dismisses; a click on the panel does nothing', () => {
  let n = 0;
  const r = new Radio({ touch: false, onDismiss: () => n++ });
  r.show(line('story'), 0);
  r.el.onclick({ target: target(false) });
  assert.equal(r.el.hidden, false);
  assert.equal(n, 0);
  r.el.onclick({ target: target(true) });
  assert.equal(r.el.hidden, true);
  assert.equal(n, 1);
  r.destroy();
});

test('setTouch switches the card behaviour; hold() keeps a held line on (TOUCH.md 5.1, 7.1)', () => {
  let n = 0;
  const r = new Radio({ touch: false, onDismiss: () => n++ });
  r.setTouch(true);
  r.show(line('story'), 0);
  r.el.onclick({ target: target(false) });
  assert.equal(r.el.hidden, true, 'a tap on the touch card dismisses it');
  assert.equal(n, 1);
  // held by the lane for 10 s: still on show past its 12 s
  r.show(line('story'), 0);
  r.hold(true, 2000);
  r.tick(6000);
  r.tick(12000);
  r.hold(false, 12000);
  r.tick(TOUCH_STORY_MS + 9000);
  assert.equal(r.el.hidden, false, 'ten held seconds are added');
  r.tick(TOUCH_STORY_MS + 10000);
  assert.equal(r.el.hidden, true);
  r.setTouch(false);
  r.show(line('story'), 0);
  r.el.onclick({ target: target(false) });
  assert.equal(r.el.hidden, false, 'back on the desktop panel a click does nothing');
  r.destroy();
});
