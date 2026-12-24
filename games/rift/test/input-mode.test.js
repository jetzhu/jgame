// Input style and layout class (docs/TOUCH.md 1.2, 1.3; test list 8.2), with a fake window.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputMode, layoutClass, clearRect, LAYOUTS } from '../src/client/input-mode.js';

/** Evaluate the small media-query subset the game uses against a window size and pointer state. */
function evalQuery(q, env) {
  return q.split(',').some((alt) => alt.trim().split(/\s+and\s+/).every((part) => {
    const m = part.trim().match(/^\(([\w-]+):\s*([^)]+)\)$/);
    if (!m) throw new Error(`unknown query ${part}`);
    const [, f, v] = m;
    const ratio = (s) => { const [a, b] = s.split('/').map(Number); return a / b; };
    switch (f) {
      case 'max-width': return env.w <= parseFloat(v);
      case 'max-height': return env.h <= parseFloat(v);
      case 'min-aspect-ratio': return env.w / env.h >= ratio(v);
      case 'max-aspect-ratio': return env.w / env.h <= ratio(v);
      case 'any-pointer': return v === 'coarse' ? env.anyCoarse : !env.anyCoarse;
      case 'pointer': return v === 'coarse' ? env.coarse : !env.coarse;
      default: throw new Error(`unknown feature ${f}`);
    }
  }));
}

function fakeWindow({ w = 1280, h = 800, anyCoarse = false, coarse = false } = {}) {
  const env = { w, h, anyCoarse, coarse };
  const listeners = {};
  const mqls = [];
  const classes = new Set();
  const win = {
    env,
    addEventListener(ev, fn) { (listeners[ev] ||= []).push(fn); },
    fire(ev, e) { for (const fn of listeners[ev] || []) fn(e); },
    matchMedia(q) {
      const mql = { media: q, fns: [], get matches() { return evalQuery(q, env); }, addEventListener(ev, fn) { this.fns.push(fn); } };
      mqls.push(mql);
      return mql;
    },
    changeMedia() { for (const m of mqls) for (const fn of m.fns) fn(); },
    document: { documentElement: { classList: { toggle(c, on) { if (on) classes.add(c); else classes.delete(c); }, contains: (c) => classes.has(c) }, dataset: {} } },
  };
  return win;
}

test('a touch pointerdown sets last and the touch UI; a mouse move over 4 px switches back', () => {
  const win = fakeWindow();
  const inp = createInputMode(win);
  const root = win.document.documentElement;
  assert.equal(inp.last, 'mouse');
  assert.equal(inp.touchUI, false);
  assert.equal(root.classList.contains('touchui'), false);
  assert.equal(root.dataset.input, 'mouse');
  win.fire('pointerdown', { pointerType: 'touch' });
  assert.equal(inp.last, 'touch');
  assert.equal(inp.touchUI, true);
  assert.equal(root.classList.contains('touchui'), true);
  assert.equal(root.dataset.input, 'touch');
  win.fire('pointermove', { pointerType: 'mouse', clientX: 100, clientY: 100 });
  win.fire('pointermove', { pointerType: 'mouse', clientX: 103, clientY: 102 });
  assert.equal(inp.last, 'touch'); // within 4 px: a stray compatibility move does not count
  win.fire('pointermove', { pointerType: 'mouse', clientX: 106, clientY: 100 });
  assert.equal(inp.last, 'mouse');
  assert.equal(inp.touchUI, false);
  win.fire('pointerdown', { pointerType: 'pen' });
  assert.equal(inp.last, 'pen');
  assert.equal(inp.touchUI, true);
});

test('keydown in a text field does not set keyboard; elsewhere it does', () => {
  const win = fakeWindow();
  const inp = createInputMode(win);
  win.fire('keydown', { target: { tagName: 'INPUT' } });
  win.fire('keydown', { target: { tagName: 'TEXTAREA' } });
  assert.equal(inp.keyboard, false);
  win.fire('keydown', { target: { tagName: 'CANVAS' } });
  assert.equal(inp.keyboard, true);
  assert.equal(win.document.documentElement.classList.contains('kbd'), true);
});

test('listeners fire once per change', () => {
  const win = fakeWindow();
  const inp = createInputMode(win);
  let n = 0;
  const fn = () => n++;
  inp.on(fn);
  win.fire('pointerdown', { pointerType: 'touch' });
  win.fire('pointerdown', { pointerType: 'touch' });
  assert.equal(n, 1);
  win.fire('keydown', { target: { tagName: 'BODY' } });
  win.fire('keydown', { target: { tagName: 'BODY' } });
  assert.equal(n, 2);
  inp.off(fn);
  win.fire('pointerdown', { pointerType: 'mouse' });
  assert.equal(n, 2);
});

test('a coarse pointer anywhere turns the touch UI on; a coarse primary pointer starts as touch', () => {
  const win = fakeWindow({ anyCoarse: true });
  const inp = createInputMode(win);
  assert.equal(inp.touchUI, true);
  assert.equal(inp.last, 'mouse');
  let n = 0;
  inp.on(() => n++);
  win.env.anyCoarse = false; // the touch screen goes away (a keyboard dock attached)
  win.changeMedia();
  assert.equal(inp.touchUI, false);
  assert.equal(n, 1);
  const phone = createInputMode(fakeWindow({ anyCoarse: true, coarse: true }));
  assert.equal(phone.last, 'touch');
});

test('layoutClass is mouse without the touch UI, whatever the size, and the four classes with it', () => {
  const sizes = { phoneL: [844, 390], phoneL2: [667, 320], phoneP: [390, 844], phoneP2: [375, 667], compact: [820, 1180], compact2: [744, 1133], desk: [1180, 820], desk2: [1366, 1024] };
  for (const [w, h] of Object.values(sizes)) {
    const win = fakeWindow({ w, h });
    const inp = createInputMode(win);
    assert.equal(layoutClass(win, inp), 'mouse', `${w}x${h}`);
  }
  const expect = { phoneL: 'phoneL', phoneL2: 'phoneL', phoneP: 'phoneP', phoneP2: 'phoneP', compact: 'compact', compact2: 'compact', desk: 'desk', desk2: 'desk' };
  for (const [k, [w, h]] of Object.entries(sizes)) {
    const win = fakeWindow({ w, h, anyCoarse: true, coarse: true });
    const inp = createInputMode(win);
    assert.equal(layoutClass(win, inp), expect[k], `${w}x${h}`);
  }
  // a short desktop-sized window with touch is compact, a small Stage Manager window is a phone layout
  assert.equal(layoutClass(fakeWindow({ w: 1280, h: 600, anyCoarse: true }), { touchUI: true }), 'compact');
  assert.equal(layoutClass(fakeWindow({ w: 400, h: 700, anyCoarse: true }), { touchUI: true }), 'phoneP');
  assert.ok(LAYOUTS.phoneL.includes('max-height: 500px'));
});

test('clearRect: the top bar pushes the top down, the bottom HUD pulls the bottom up, phone columns push the sides in', () => {
  const R = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
  // desktop-like: top bar right-aligned, bottom panels, chips above the panel
  let v = clearRect(1180, 820, [R(700, 0, 480, 44), R(8, 620, 192, 192), R(216, 662, 600, 150), R(880, 640, 290, 172), R(216, 624, 188, 30), R(0, 0, 0, 0)]);
  assert.deepEqual([v.left, v.top, v.right, v.bottom], [0, 44, 1180, 620]);
  assert.equal(v.w, 1180);
  assert.equal(v.h, 576);
  // phone landscape: tall columns at both sides
  v = clearRect(844, 390, [R(0, 0, 844, 40), R(6, 178, 108, 206), R(686, 96, 152, 290)]);
  assert.deepEqual([v.left, v.top, v.right, v.bottom], [114, 40, 686, 390]);
  // phone portrait: the vertical rail on the right edge pushes the right side in, not the bottom up
  v = clearRect(390, 780, [R(0, 0, 390, 52), R(8, 658, 374, 114), R(332, 362, 50, 292)]);
  assert.deepEqual([v.left, v.top, v.right, v.bottom], [0, 52, 332, 658]);
  // a row tagged as standing on the bottom HUD pulls the bottom up even above the middle
  v = clearRect(844, 390, [R(0, 0, 844, 46), { ...R(548, 173, 288, 44), edge: 'bottom' }]);
  assert.deepEqual([v.left, v.top, v.right, v.bottom], [0, 46, 844, 173]);
  // hidden (zero-size) and off-screen rects are ignored
  v = clearRect(800, 600, [R(0, 0, 0, 0), R(-300, 100, 200, 200)]);
  assert.deepEqual([v.left, v.top, v.right, v.bottom], [0, 0, 800, 600]);
});

test('the cast mode line follows the input (docs/ADVANCED.md 8.2, 8.3): click with a mouse, two taps on touch', async () => {
  const { castHint, tapHint } = await import('../src/client/picking.js');
  const win = fakeWindow();
  const inp = createInputMode(win);
  const line = (mode) => castHint(mode, inp.touchUI, 'Brace');
  assert.equal(line({ k: 'cast', ab: 'brace' }), 'Brace: click a point');
  win.fire('pointerdown', { pointerType: 'touch' });
  assert.equal(line({ k: 'cast', ab: 'brace' }), 'Brace: tap a point');
  assert.equal(line({ k: 'cast', ab: 'brace', pt: { x: 1, y: 1 } }), 'Brace: tap inside the ring to cast');
  win.fire('pointermove', { pointerType: 'mouse', clientX: 100, clientY: 100 });
  win.fire('pointermove', { pointerType: 'mouse', clientX: 110, clientY: 100 });
  assert.equal(line({ k: 'cast', ab: 'brace', pt: { x: 1, y: 1 } }), 'Brace: click a point', 'back on the mouse: one click');
  // the standing tap hint names the two taps too
  assert.equal(tapHint({ units: 1 }, { mode: 'cast' }), 'Cast: tap a point, then tap inside the ring');
});
