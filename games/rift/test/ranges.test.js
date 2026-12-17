import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unionArcs, ringTiles, MIN_RING, drawRings } from '../src/client/ranges.js';
import { TYPES } from '../src/sim/data.js';
import { TILE } from '../src/sim/math.js';
import { createGame, gap, edgeDist } from '../src/sim/game.js';

const TAU = Math.PI * 2;
const span = (arcs) => arcs.reduce((n, a) => n + (a.a1 - a.a0), 0);
const onCircle = (c, a) => [c.x + c.r * Math.cos(a), c.y + c.r * Math.sin(a)];
const inside = (c, [x, y]) => Math.hypot(x - c.x, y - c.y) < c.r - 1e-6;

test('ring radius is weapon range plus own radius (a tower: half its width); melee gets none', () => {
  assert.equal(ringTiles('f_rifle'), (TYPES.f_rifle.weapon.range + TYPES.f_rifle.radius) / TILE);
  assert.equal(ringTiles('f_turret'), TYPES.f_turret.weapon.range / TILE + 1, 'a 2x2 tower reaches one tile past its range');
  for (const t of ['f_worker', 't_worker', 'l_worker', 't_skitter', 't_ravager', 'f_hub', 'ore']) assert.equal(ringTiles(t), 0, t);
  assert.ok(ringTiles('l_warden') > 1, 'the Warden reaches one tile, so it gets a (small) ring');
  for (const [id, T] of Object.entries(TYPES)) if (T.weapon && T.weapon.range >= MIN_RING) assert.ok(ringTiles(id) > 0, id);
});

test('the ring matches the sim reach: a target touching the ring from inside is in range, just outside is not', () => {
  const g = createGame({ map: 'duel', seed: 3, players: [{ faction: 'forge' }, { faction: 'thorn' }] });
  const A = g.ents.find((e) => e.owner === 0 && e.t === 'f_hub');
  const mk = (t, owner, x, y) => ({ id: 99999, t, owner, x, y, hp: 1, done: true });
  for (const at of ['f_rifle', 'f_walker', 'l_lancer']) {
    const a = mk(at, 0, A.x, A.y);
    for (const tt of ['t_skitter', 't_ravager', 'l_strider']) {
      const R = ringTiles(at) * TILE, rr = TYPES[tt].radius;
      const near = mk(tt, 1, A.x + R + rr - 2, A.y); // its edge just inside the ring
      const far = mk(tt, 1, A.x + R + rr + 4, A.y);
      assert.ok(gap(a, near) <= TYPES[at].weapon.range, `${at} reaches ${tt} touching its ring`);
      assert.ok(gap(a, far) > TYPES[at].weapon.range, `${at} does not reach ${tt} beyond its ring`);
    }
  }
});

test('a tower ring matches towerFire: a target touching it from inside is in range, just outside is not', () => {
  const mk = (t, owner, x, y) => ({ id: 99999, t, owner, x, y, hp: 1, done: true });
  const towers = Object.keys(TYPES).filter((t) => TYPES[t].size && TYPES[t].weapon);
  assert.ok(towers.length >= 3);
  for (const bt of towers) {
    const b = mk(bt, 0, 40 * TILE, 40 * TILE), half = (TYPES[bt].size[0] * TILE) / 2;
    const R = ringTiles(bt) * TILE;
    // the sim's test (game.js towerFire): edgeDist(target, tower centre) - half width > range means out of reach
    const reach = (o) => edgeDist(o, b.x, b.y) - half <= TYPES[bt].weapon.range;
    for (const tt of ['f_rifle', 't_ravager', 'l_strider']) {
      const rr = TYPES[tt].radius;
      for (const [dx, dy] of [[1, 0], [0, 1], [0.6, 0.8]]) {
        assert.ok(reach(mk(tt, 1, b.x + dx * (R + rr - 3), b.y + dy * (R + rr - 3))), `${bt} reaches ${tt} touching its ring`);
        assert.ok(!reach(mk(tt, 1, b.x + dx * (R + rr + 4), b.y + dy * (R + rr + 4))), `${bt} does not reach ${tt} beyond its ring`);
      }
    }
    const site = mk('f_supply', 1, b.x + R + (TYPES.f_supply.size[0] * TILE) / 2 - 3, b.y);
    assert.ok(reach(site), `${bt} reaches a structure whose edge is inside its ring`);
  }
});

test('one circle is a full arc; a circle inside another vanishes; identical circles keep one', () => {
  assert.deepEqual(unionArcs([{ x: 0, y: 0, r: 5 }]), [{ i: 0, a0: 0, a1: TAU }]);
  const inner = unionArcs([{ x: 0, y: 0, r: 10 }, { x: 2, y: 0, r: 3 }]);
  assert.deepEqual(inner.map((a) => a.i), [0]);
  const same = unionArcs([{ x: 1, y: 1, r: 4 }, { x: 1, y: 1, r: 4 }, { x: 1, y: 1, r: 4 }]);
  assert.equal(same.length, 1);
  assert.equal(same[0].i, 0);
  assert.equal(unionArcs([]).length, 0);
  assert.equal(unionArcs([{ x: 0, y: 0, r: 0 }]).length, 0);
});

test('two overlapping circles: each loses the arc inside the other, and the kept arcs lie outside it', () => {
  const C = [{ x: 0, y: 0, r: 5 }, { x: 6, y: 0, r: 5 }];
  const arcs = unionArcs(C);
  // by symmetry each circle keeps 2π − 2·acos(0.6)
  const keep = TAU - 2 * Math.acos(0.6);
  for (const i of [0, 1]) assert.ok(Math.abs(span(arcs.filter((a) => a.i === i)) - keep) < 1e-9, `circle ${i}`);
  for (const a of arcs) {
    const other = C[1 - a.i];
    for (let k = 1; k < 10; k++) assert.ok(!inside(other, onCircle(C[a.i], a.a0 + ((a.a1 - a.a0) * k) / 10)), 'a kept point lies outside the other circle');
  }
});

test('a covered interval across angle 0 wraps correctly, and a kept arc through angle 0 is one arc', () => {
  // the second circle sits to the right (angle 0) of the first, so the first's covered interval straddles 0
  const arcs = unionArcs([{ x: 0, y: 0, r: 5 }, { x: 8, y: 0, r: 5 }]).filter((a) => a.i === 0);
  assert.equal(arcs.length, 1);
  const half = Math.acos(0.8);
  assert.ok(Math.abs(arcs[0].a0 - half) < 1e-9 && Math.abs(arcs[0].a1 - (TAU - half)) < 1e-9);
  const left = unionArcs([{ x: 0, y: 0, r: 5 }, { x: -8, y: 0, r: 5 }]).filter((a) => a.i === 0);
  assert.equal(left.length, 1);
  assert.ok(Math.abs(left[0].a0 - (-(Math.PI - half))) < 1e-9 && Math.abs(left[0].a1 - (Math.PI - half)) < 1e-9);
});

test('random unions: every kept arc point is outside all other circles, every dropped point is inside one', () => {
  let s = 12345;
  const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let round = 0; round < 60; round++) {
    const C = Array.from({ length: 2 + Math.floor(rnd() * 14) }, () => ({ x: rnd() * 60, y: rnd() * 60, r: 3 + rnd() * 18 }));
    const arcs = unionArcs(C);
    for (let i = 0; i < C.length; i++) {
      for (let k = 0; k < 90; k++) {
        const ang = (k + 0.37) * (TAU / 90);
        const p = onCircle(C[i], ang);
        const covered = C.some((o, j) => j !== i && inside(o, p));
        const kept = arcs.some((a) => a.i === i && [ang, ang - TAU].some((v) => v > a.a0 + 1e-9 && v < a.a1 - 1e-9));
        const nearEdge = C.some((o, j) => j !== i && Math.abs(Math.hypot(p[0] - o.x, p[1] - o.y) - o.r) < 1e-6);
        if (!nearEdge) assert.equal(kept, !covered, `round ${round} circle ${i} angle ${ang.toFixed(3)}`);
      }
    }
  }
});

test('drawRings: one fill path for the union, outline from the arcs, line dash restored', () => {
  const calls = [];
  const ctx = new Proxy({}, {
    get: (o, k) => (k in o ? o[k] : (...a) => calls.push([k, ...a])),
    set: (o, k, v) => { o[k] = v; calls.push(['set', k, v]); return true; },
  });
  const C = [{ x: 0, y: 0, r: 5 }, { x: 6, y: 0, r: 5 }];
  const arcs = drawRings(ctx, C, { color: '#fff', fill: 0.1, alpha: 0.9, lw: 2, dash: true }, 'fill');
  assert.equal(arcs, undefined);
  assert.equal(calls.filter((c) => c[0] === 'fill').length, 1);
  assert.equal(calls.filter((c) => c[0] === 'stroke').length, 0);
  calls.length = 0;
  const got = drawRings(ctx, C, { color: '#fff', fill: 0.1, alpha: 0.9, lw: 2, dash: true }, 'line');
  assert.equal(got.length, 2, 'one arc per circle (the gap through angle 0 is one arc)');
  assert.equal(calls.filter((c) => c[0] === 'fill').length, 0);
  assert.equal(calls.filter((c) => c[0] === 'stroke').length, 2, 'dark under-stroke, then the colour');
  const dashes = calls.filter((c) => c[0] === 'setLineDash');
  assert.deepEqual(dashes.at(-1)[1], [], 'dash cleared after drawing');
  assert.equal(ctx.globalAlpha, 1);
});
