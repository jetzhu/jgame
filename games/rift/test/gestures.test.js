// The touch gesture machine (docs/TOUCH.md 2.3, test list 8.2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGestures, createTouchGuard, G, STALE_MS } from '../src/client/gestures.js';

const ks = (evs) => evs.map((e) => e.k);
const has = (evs, k) => evs.some((e) => e.k === k);

test('1: a quick tap inside the slop is a tap; a move past the slop pans and gives no tap', () => {
  let g = createGestures();
  g.down({ id: 1, x: 100, y: 100, t: 0, holdAs: 'box' });
  g.tick(100);
  const up = g.up({ id: 1, x: 109, y: 100, t: 200 });
  assert.deepEqual(up.filter((e) => e.k === 'tap'), [{ k: 'tap', x: 100, y: 100, n: 1 }]);
  g = createGestures();
  g.down({ id: 1, x: 100, y: 100, t: 0, holdAs: 'box' });
  const mv = g.move({ id: 1, x: 111, y: 100, t: 100 });
  assert.deepEqual(ks(mv), ['panStart', 'pan']);
  assert.equal(mv[1].dx, 11);
  const end = g.up({ id: 1, x: 111, y: 100, t: 200 });
  assert.deepEqual(ks(end), ['panEnd']);
});

test('2: double tap within 300 ms and 30 px; not at 400 ms or 40 px', () => {
  const two = (dt, dx) => {
    const g = createGestures();
    g.down({ id: 1, x: 100, y: 100, t: 0 });
    g.up({ id: 1, x: 100, y: 100, t: 50 });
    g.down({ id: 2, x: 100 + dx, y: 100, t: dt });
    return g.up({ id: 2, x: 100 + dx, y: 100, t: dt + 50 }).find((e) => e.k === 'tap').n;
  };
  assert.equal(two(250, 20), 2);
  assert.equal(two(400, 20), 1);
  assert.equal(two(250, 40), 1);
});

test('3: holdAs box starts the box at 450 ms; moves resize it; the up selects', () => {
  const g = createGestures();
  g.down({ id: 1, x: 50, y: 50, t: 0, holdAs: 'box' });
  assert.ok(!has(g.tick(449), 'boxStart'));
  const t = g.tick(450);
  assert.deepEqual(t.find((e) => e.k === 'boxStart'), { k: 'boxStart', x: 50, y: 50 });
  assert.equal(g.state(), 'box');
  const mv = g.move({ id: 1, x: 120, y: 90, t: 500 });
  assert.deepEqual(mv, [{ k: 'box', x0: 50, y0: 50, x1: 120, y1: 90 }]);
  assert.deepEqual(g.up({ id: 1, x: 120, y: 90, t: 600 }), [{ k: 'boxEnd', x0: 50, y0: 50, x1: 120, y1: 90 }]);
});

test('4: holdAs inspect scrubs at 350 ms; the up ends it with no tap and no box', () => {
  const g = createGestures();
  g.down({ id: 1, x: 10, y: 10, t: 0, holdAs: 'inspect' });
  assert.ok(!has(g.tick(349), 'inspect'));
  assert.ok(has(g.tick(350), 'inspect'));
  const mv = g.move({ id: 1, x: 60, y: 10, t: 400 });
  assert.deepEqual(mv, [{ k: 'inspect', x: 60, y: 10 }]);
  const up = g.up({ id: 1, x: 60, y: 10, t: 500 });
  assert.deepEqual(ks(up), ['inspectEnd']);
});

test('5: a move past the slop after the box hold fired resizes the box, it does not pan', () => {
  const g = createGestures();
  g.down({ id: 1, x: 0, y: 0, t: 0, holdAs: 'box' });
  g.tick(460);
  const mv = g.move({ id: 1, x: 80, y: 0, t: 500 });
  assert.deepEqual(ks(mv), ['box']);
  assert.ok(!has(mv, 'pan'));
});

test('6: holdAs none (mode armed or placement): a long still press is one tap, no hold ever fires', () => {
  const g = createGestures();
  g.down({ id: 1, x: 30, y: 30, t: 0, holdAs: 'none' });
  const ticks = [100, 300, 500, 800].flatMap((t) => g.tick(t));
  assert.deepEqual(ticks, []);
  const up = g.up({ id: 1, x: 31, y: 30, t: 900 });
  assert.deepEqual(up, [{ k: 'tap', x: 30, y: 30, n: 1 }]);
});

test('7: boxNow starts the box on down', () => {
  const g = createGestures();
  assert.deepEqual(g.down({ id: 1, x: 5, y: 6, t: 0, boxNow: true }), [{ k: 'boxStart', x: 5, y: 6 }]);
  assert.deepEqual(ks(g.move({ id: 1, x: 50, y: 60, t: 50 })), ['box']);
  assert.deepEqual(ks(g.up({ id: 1, x: 50, y: 60, t: 100 })), ['boxEnd']);
});

test('8: a second finger while pending pinches, and lifting gives no tap; during a box it cancels the box', () => {
  let g = createGestures();
  g.down({ id: 1, x: 100, y: 100, t: 0, holdAs: 'box' });
  const p = g.down({ id: 2, x: 200, y: 100, t: 300 });
  assert.deepEqual(ks(p), ['holdFeedback', 'pinchStart']);
  assert.deepEqual(p[1], { k: 'pinchStart', mx: 150, my: 100, d: 100 });
  const lift = [...g.up({ id: 1, x: 100, y: 100, t: 400 }), ...g.up({ id: 2, x: 200, y: 100, t: 450 })];
  assert.ok(!has(lift, 'tap'));
  assert.ok(!has(lift, 'twoTap'));
  g = createGestures();
  g.down({ id: 1, x: 100, y: 100, t: 0, holdAs: 'box' });
  g.tick(500);
  g.move({ id: 1, x: 140, y: 100, t: 550 });
  assert.deepEqual(ks(g.down({ id: 2, x: 300, y: 100, t: 600 })), ['cancel', 'pinchStart']);
  const pz = g.move({ id: 2, x: 340, y: 100, t: 650 });
  assert.deepEqual(pz, [{ k: 'pinch', mx: 240, my: 100, d: 200 }]);
});

test('9: after a pinch the finger that stays down pans, never taps or boxes', () => {
  const g = createGestures();
  g.down({ id: 1, x: 100, y: 100, t: 0, holdAs: 'box' });
  g.down({ id: 2, x: 200, y: 100, t: 20 });
  g.move({ id: 2, x: 260, y: 100, t: 100 });
  assert.deepEqual(ks(g.up({ id: 1, x: 100, y: 100, t: 200 })), ['pinchEnd']);
  assert.equal(g.state(), 'pan');
  const t = g.tick(2000);
  assert.deepEqual(t, []);
  const mv = g.move({ id: 2, x: 250, y: 90, t: 2100 });
  assert.deepEqual(mv, [{ k: 'panStart' }, { k: 'pan', dx: -10, dy: -10 }]);
  const up = g.up({ id: 2, x: 250, y: 90, t: 2200 });
  assert.deepEqual(ks(up), ['panEnd']);
});

test('10: two fingers down and up within 250 ms inside the slop is a two-finger tap; at 300 ms it is not', () => {
  const run = (tEnd) => {
    const g = createGestures();
    g.down({ id: 1, x: 100, y: 100, t: 0, holdAs: 'box' });
    g.down({ id: 2, x: 160, y: 100, t: 30 });
    g.move({ id: 2, x: 163, y: 101, t: 60 });
    return [...g.up({ id: 1, x: 100, y: 100, t: tEnd - 20 }), ...g.up({ id: 2, x: 163, y: 101, t: tEnd })];
  };
  const ok = run(240);
  assert.ok(has(ok, 'twoTap'));
  assert.ok(!has(ok, 'tap'));
  assert.ok(!has(run(300), 'twoTap'));
  // a finger that moves past the slop spoils it
  const g = createGestures();
  g.down({ id: 1, x: 100, y: 100, t: 0 });
  g.down({ id: 2, x: 160, y: 100, t: 30 });
  g.move({ id: 2, x: 190, y: 100, t: 60 });
  assert.ok(![...g.up({ id: 1, t: 100 }), ...g.up({ id: 2, t: 120 })].some((e) => e.k === 'twoTap'));
});

test('11: cancel during a box gives cancel and no boxEnd; a later down starts fresh', () => {
  const g = createGestures();
  g.down({ id: 1, x: 0, y: 0, t: 0, holdAs: 'box' });
  g.tick(500);
  g.move({ id: 1, x: 50, y: 50, t: 550 });
  assert.deepEqual(g.cancel(600), [{ k: 'cancel' }]);
  assert.equal(g.state(), 'idle');
  assert.deepEqual(g.up({ id: 1, x: 50, y: 50, t: 650 }), []);
  g.down({ id: 7, x: 10, y: 10, t: 1000 });
  assert.deepEqual(g.up({ id: 7, x: 10, y: 10, t: 1050 }), [{ k: 'tap', x: 10, y: 10, n: 1 }]);
  assert.deepEqual(g.cancel(1100), []);
});

test('12: a pen uses a 6 px slop; a drag on the ghost moves it after 4 px and never taps', () => {
  let g = createGestures();
  g.down({ id: 1, x: 0, y: 0, t: 0, type: 'pen' });
  assert.deepEqual(ks(g.move({ id: 1, x: 7, y: 0, t: 50 })), ['panStart', 'pan']);
  g = createGestures();
  g.down({ id: 1, x: 0, y: 0, t: 0, type: 'touch' });
  assert.deepEqual(g.move({ id: 1, x: 7, y: 0, t: 50 }), []);
  g = createGestures();
  g.down({ id: 1, x: 0, y: 0, t: 0, on: 'ghost' });
  assert.deepEqual(g.move({ id: 1, x: 3, y: 0, t: 20 }), []);
  assert.deepEqual(g.move({ id: 1, x: 5, y: 0, t: 40 }), [{ k: 'ghostStart', x: 0, y: 0 }, { k: 'ghost', x: 5, y: 0 }]);
  assert.deepEqual(g.up({ id: 1, x: 5, y: 0, t: 90 }), [{ k: 'ghostEnd' }]);
});

test('13: a third finger is ignored; the pinch continues on the first two', () => {
  const g = createGestures();
  g.down({ id: 1, x: 0, y: 0, t: 0 });
  g.down({ id: 2, x: 100, y: 0, t: 10 });
  assert.deepEqual(g.down({ id: 3, x: 50, y: 50, t: 20 }), []);
  assert.deepEqual(g.move({ id: 3, x: 80, y: 80, t: 30 }), []);
  assert.deepEqual(g.move({ id: 2, x: 200, y: 0, t: 40 }), [{ k: 'pinch', mx: 100, my: 0, d: 200 }]);
  assert.deepEqual(g.up({ id: 3, x: 80, y: 80, t: 50 }), []);
  assert.equal(g.state(), 'pinch');
});

test('14: hold feedback runs from 150 ms, f rising to 1 at the hold (350 ms for inspect), with its label', () => {
  const g = createGestures();
  g.down({ id: 1, x: 0, y: 0, t: 0, holdAs: 'box' });
  assert.deepEqual(g.tick(149), []);
  const a = g.tick(150).find((e) => e.k === 'holdFeedback');
  assert.deepEqual(a, { k: 'holdFeedback', x: 0, y: 0, f: 0, label: 'box' });
  assert.equal(g.tick(300).find((e) => e.k === 'holdFeedback').f, 0.5);
  assert.equal(g.tick(450).find((e) => e.k === 'holdFeedback').f, 1);
  const h = createGestures();
  h.down({ id: 1, x: 0, y: 0, t: 0, holdAs: 'inspect' });
  assert.equal(h.tick(250).find((e) => e.k === 'holdFeedback').f, 0.5);
  assert.equal(h.tick(250).find((e) => e.k === 'holdFeedback').label, 'info');
  const c = createGestures();
  c.down({ id: 1, x: 0, y: 0, t: 0, holdAs: 'hold' });
  assert.equal(c.tick(200).find((e) => e.k === 'holdFeedback').label, 'info');
});

test('15: slow tap: a box that never left the slop is a tap, not a box select', () => {
  const g = createGestures();
  g.down({ id: 1, x: 40, y: 40, t: 0, holdAs: 'box' });
  assert.ok(has(g.tick(600), 'boxStart'));
  const up = g.up({ id: 1, x: 45, y: 40, t: 700 });
  assert.ok(has(up, 'tap'));
  assert.equal(up.find((e) => e.k === 'tap').n, 1);
  assert.ok(!has(up, 'boxEnd'));
});

test('16: rest, then drag: a 300 ms rest followed by a 40 px move pans', () => {
  const g = createGestures();
  g.down({ id: 1, x: 0, y: 0, t: 0, holdAs: 'box' });
  g.tick(300);
  const mv = g.move({ id: 1, x: 40, y: 0, t: 320 });
  assert.ok(has(mv, 'panStart'));
  assert.ok(!has(mv, 'boxStart'));
});

test('17: held, then move: the hold turns into a box from the down point, no card', () => {
  const g = createGestures();
  g.down({ id: 1, x: 10, y: 20, t: 0, holdAs: 'hold' });
  assert.deepEqual(g.tick(450).filter((e) => e.k !== 'holdFeedback'), [{ k: 'held', x: 10, y: 20 }]);
  const mv = g.move({ id: 1, x: 60, y: 20, t: 500 });
  assert.deepEqual(mv, [{ k: 'boxStart', x: 10, y: 20 }, { k: 'box', x0: 10, y0: 20, x1: 60, y1: 20 }]);
  const up = g.up({ id: 1, x: 60, y: 20, t: 600 });
  assert.deepEqual(up, [{ k: 'boxEnd', x0: 10, y0: 20, x1: 60, y1: 20 }]);
});

test('18: held, then lift: the hold card, no tap', () => {
  const g = createGestures();
  g.down({ id: 1, x: 10, y: 20, t: 0, holdAs: 'hold' });
  g.tick(450);
  assert.deepEqual(g.up({ id: 1, x: 13, y: 22, t: 700 }), [{ k: 'card', x: 10, y: 20 }]);
});

test('19: holdAs card fires the card at 450 ms; the rest of the gesture is ignored', () => {
  const g = createGestures();
  g.down({ id: 1, x: 10, y: 20, t: 0, holdAs: 'card' });
  assert.ok(has(g.tick(450), 'card'));
  assert.deepEqual(g.move({ id: 1, x: 90, y: 90, t: 500 }), []);
  assert.deepEqual(g.up({ id: 1, x: 90, y: 90, t: 600 }), []);
});

test('a late frame cannot lose a hold: a move after the hold time first fires it', () => {
  const g = createGestures();
  g.down({ id: 1, x: 0, y: 0, t: 0, holdAs: 'box' });
  const mv = g.move({ id: 1, x: 50, y: 0, t: 520 });
  assert.deepEqual(ks(mv), ['holdFeedback', 'boxStart', 'box']);
});

test('thresholds are the documented constants', () => {
  assert.deepEqual(G.SLOP, { touch: 10, pen: 6, ghost: 4 });
  assert.equal(G.HOLD_MS, 450);
  assert.equal(G.INSPECT_MS, 350);
  assert.equal(G.HOLD_FEEDBACK_MS, 150);
  assert.equal(G.TWO_TAP_MS, 250);
});

test('edge rejection: touches at the screen edge start nothing; any finger size counts; a pen always counts (3.7)', async () => {
  const { rejectTouch } = await import('../src/client/gestures.js');
  const at = (o) => rejectTouch({ type: 'touch', width: 8, x: 400, y: 200, W: 844, H: 390, ...o });
  assert.equal(at({}), false);
  // an iPad finger pressed flat reports width 70 to 90 (twice the radius): it must count (no palm check)
  for (const width of [42, 61, 70, 90, 140]) assert.equal(at({ width }), false);
  assert.equal(at({ x: 7 }), true);
  assert.equal(at({ x: 8 }), false);
  assert.equal(at({ y: 385 }), true);
  assert.equal(at({ x: 840 }), true);
  assert.equal(rejectTouch({ type: 'pen', width: 80, x: 2, y: 2, W: 844, H: 390 }), false);
});

// ---------------------------------------------------------------- the touch guard (2.3.4)

test('touch guard: the second finger of a touch that closed an overlay is part of it (no order)', () => {
  const tg = createTouchGuard();
  tg.consume(1, 0);
  assert.equal(tg.drop(2, 300, 300, 40), true, 'the second finger, 40 ms later, far away');
  tg.lift(1, 120);
  assert.equal(tg.drop(3, 300, 300, 200), true, 'a third finger while the second is still down');
  tg.lift(2, 150); tg.lift(3, 220);
  assert.equal(tg.drop(4, 300, 300, 220 + G.TWO_TAP_MS - 1), true, 'just after the last lift');
  tg.lift(4, 500);
  assert.equal(tg.drop(5, 300, 300, 500 + G.TWO_TAP_MS + 1), false, 'a new touch later is a touch');
});

test('touch guard: a canvas tap right where a HUD control was just pressed is dropped (a double tap on ✓)', () => {
  const tg = createTouchGuard();
  tg.hud(500, 700, 0); tg.hud(501, 700, 80); // the ✓ down and up; ✓ hides
  assert.equal(tg.drop(1, 502, 701, 150), true, 'the second tap falls through');
  tg.lift(1, 220);
  assert.equal(tg.drop(2, 100, 100, 220 + G.TWO_TAP_MS + 1), false);
  tg.hud(500, 700, 1000);
  assert.equal(tg.drop(3, 500 + G.DOUBLE_PX + 1, 700, 1100), false, 'elsewhere on the map: a tap');
  tg.hud(500, 700, 2000);
  assert.equal(tg.drop(4, 500, 700, 2000 + G.HUD_GUARD_MS + 1), false, 'later: a tap');
});

test('touch guard: a consumed pointer whose lift never came is forgotten; reset clears everything', () => {
  const tg = createTouchGuard();
  tg.consume(1, 0);
  assert.equal(tg.drop(2, 0, 0, STALE_MS + 10), false, 'pointer 1 lost its lift: the map is not blocked for good');
  tg.consume(3, 0);
  tg.hud(0, 0, 0);
  tg.reset();
  assert.equal(tg.drop(4, 0, 0, 10), false);
});

test('the touch two-step of an aimed spell (docs/ADVANCED.md 8.3): place, move outside, cast inside; the inside takes a finger at any zoom', async () => {
  const { castTapStep, castTapRadius, CAST_TAP_PX } = await import('../src/client/gestures.js');
  const r = 384; // 1.5 tiles
  assert.equal(castTapStep(null, 1000, 1000, r), 'place', 'the first tap places the ring');
  const pt = { x: 1000, y: 1000 };
  assert.equal(castTapStep(pt, 1000 + 383, 1000, r), 'cast', 'inside: cast');
  assert.equal(castTapStep(pt, 1000 + 271, 1000 + 271, r), 'cast', 'inside on the diagonal');
  assert.equal(castTapStep(pt, 1000 + 272, 1000 + 273, r), 'move', 'just outside: the ring moves');
  assert.equal(castTapStep(pt, 3000, 1000, r), 'move');
  // the inside is the area, but never under half a 44 px target: at 10 px per tile 22 px is 2.2 tiles
  assert.equal(CAST_TAP_PX, 22);
  assert.equal(castTapRadius(r, 40), r, 'near: the area itself');
  assert.equal(castTapRadius(r, 10), Math.ceil((22 * 256) / 10), 'far: half a finger target');
  assert.ok(castTapRadius(r, 10) > r);
  // unlike the Confirm orders gate, the two-step is always on: it has no setting and no time limit
  assert.equal(castTapStep.length, 4);
});
