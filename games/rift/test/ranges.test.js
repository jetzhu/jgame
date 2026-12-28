import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  unionArcs, ringTiles, MIN_RING, drawRings, sightTiles, detectTiles, detectRings, SIGHT_MAX, settleHover, isArmedStructure, loadRingPrefs, saveRingPrefs, ringLayers,
  RING_KEY, knownTowers, towerReaching, sightCentre,
} from '../src/client/ranges.js';
import { Vision } from '../src/client/vision.js';
import { TYPES } from '../src/sim/data.js';
import { TILE } from '../src/sim/math.js';
import { createGame, gap, edgeDist } from '../src/sim/game.js';
import { detectedBy } from '../src/sim/veil.js';
import { unit, building, arena, run } from './sim-helpers.js';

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

test('sight ring: the edge of the vision circle (vision.js: dx² + dy² <= r² + r), 4 tiles for a structure being built', () => {
  assert.equal(sightTiles('f_rifle'), Math.sqrt(TYPES.f_rifle.sight ** 2 + TYPES.f_rifle.sight));
  assert.equal(sightTiles('f_turret', false), Math.sqrt(20), 'a site sees 4 tiles');
  assert.equal(sightTiles('f_turret', true), Math.sqrt(110));
  assert.equal(sightTiles('ore'), 0);
  assert.equal(sightTiles('nope'), 0);
  // every revealed tile offset lies inside the ring, every other one outside
  const r = TYPES.f_worker.sight, R = sightTiles('f_worker');
  for (let dy = -r - 2; dy <= r + 2; dy++) for (let dx = -r - 2; dx <= r + 2; dx++) {
    assert.equal(dx * dx + dy * dy <= r * r + r, Math.hypot(dx, dy) <= R + 1e-9, `${dx},${dy}`);
  }
  for (const [id, T] of Object.entries(TYPES)) if (T.kind !== 'resource' && T.sight > 0) assert.ok(sightTiles(id) > T.sight, id);
});

test('sight ring centre: where vision.js reveals (the centre of the tile), for a 2x2 tower, a hub and a unit', () => {
  const w = 80, h = 80;
  for (const [t, x, y] of [['f_turret', 33 * TILE, 33 * TILE], ['l_hub', 40.5 * TILE, 20.5 * TILE], ['f_rifle', 30 * TILE + 37, 30 * TILE + 250]]) {
    const v = { w, h, vis: new Uint8Array(w * h), explored: new Uint8Array(w * h) };
    Vision.prototype.reveal.call(v, x, y, TYPES[t].sight);
    let x0 = w, x1 = -1, y0 = h, y1 = -1;
    for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++) if (v.vis[ty * w + tx]) {
      x0 = Math.min(x0, tx); x1 = Math.max(x1, tx); y0 = Math.min(y0, ty); y1 = Math.max(y1, ty);
    }
    const cx = sightCentre(x) / TILE, cy = sightCentre(y) / TILE, R = sightTiles(t);
    // the ring is centred on the revealed area, and its extent matches it
    assert.equal(cx, (x0 + x1 + 1) / 2, `${t} x centre`);
    assert.equal(cy, (y0 + y1 + 1) / 2, `${t} y centre`);
    assert.ok(Math.abs(cx - R - (x0 + 0.5)) < 0.5 && Math.abs(cx + R - (x1 + 0.5)) < 0.5, `${t} x extent`);
    // every revealed tile centre is inside the ring, every other one outside
    for (let ty = 0; ty < h; ty++) for (let tx = 0; tx < w; tx++) {
      const d = Math.hypot(tx + 0.5 - cx, ty + 0.5 - cy);
      assert.equal(!!v.vis[ty * w + tx], d <= R + 1e-9, `${t} tile ${tx},${ty}`);
    }
  }
});

test('armed structures: the towers of every faction, nothing else', () => {
  const armed = Object.keys(TYPES).filter(isArmedStructure).sort();
  assert.deepEqual(armed, ['f_turret', 'l_obelisk', 't_spine']);
  for (const t of armed) assert.ok(TYPES[t].tags.includes('tower'), t);
});

test('ring settings: defaults, bad stored data, a round trip, and what each setting draws', () => {
  assert.deepEqual(loadRingPrefs(null), { rings: 'all', sight: true, detect: true });
  const store = (v) => ({ v, getItem(k) { return k === RING_KEY ? this.v : null; }, setItem(k, x) { assert.equal(k, RING_KEY); this.v = x; } });
  assert.deepEqual(loadRingPrefs(store('{bad json')), { rings: 'all', sight: true, detect: true });
  assert.deepEqual(loadRingPrefs(store('[1,2]')), { rings: 'all', sight: true, detect: true });
  assert.deepEqual(loadRingPrefs(store(JSON.stringify({ rings: 'some', sight: 'yes', detect: 1 }))), { rings: 'all', sight: true, detect: true });
  // settings saved before the detection switch existed keep theirs and get it on
  assert.deepEqual(loadRingPrefs(store(JSON.stringify({ rings: 'sel', sight: false }))), { rings: 'sel', sight: false, detect: true });
  const st = store(null);
  assert.deepEqual(saveRingPrefs(st, { rings: 'sel', sight: false, detect: false, junk: 1 }), { rings: 'sel', sight: false, detect: false });
  assert.deepEqual(loadRingPrefs(st), { rings: 'sel', sight: false, detect: false });
  assert.doesNotThrow(() => saveRingPrefs({ setItem() { throw new Error('quota'); } }, { rings: 'off', sight: true }));
  const all = ringLayers({ rings: 'all', sight: true });
  assert.deepEqual(all, { sel: true, hover: true, alt: true, threat: true, cover: true, ghost: true, sight: true, detect: true });
  assert.deepEqual(ringLayers(), all, 'the default is All with sight rings');
  const sel = ringLayers({ rings: 'sel', sight: true });
  assert.deepEqual(sel, { sel: true, hover: false, alt: false, threat: false, cover: true, ghost: true, sight: true, detect: true });
  const off = ringLayers({ rings: 'off', sight: false });
  assert.deepEqual(off, { sel: false, hover: false, alt: false, threat: false, cover: false, ghost: true, sight: false, detect: false }, 'Off keeps only the placed tower\'s own ring');
  assert.equal(ringLayers({ rings: 'off', sight: true }).sight, true, 'sight rings have their own switch');
  assert.equal(ringLayers({ rings: 'all', sight: true, detect: false }).detect, false, 'detection rings have their own switch');
  assert.equal(ringLayers({ rings: 'sel', sight: false }).detect, true, 'detection rings default to on');
});

test('known towers: own and allied always, enemy ones only seen now or remembered where they were last seen', () => {
  const at = (tx, ty) => [tx * TILE, ty * TILE];
  const mk = (id, t, owner, [x, y], o = {}) => ({ id, t, owner, x, y, done: true, hp: 1, ...o });
  const game = { ents: [
    mk(1, 'f_turret', 0, at(10, 10)), // own
    mk(2, 't_spine', 1, at(20, 10), { done: false }), // ally, being built
    mk(3, 'l_obelisk', 2, at(30, 10)), // enemy, visible
    mk(4, 'f_turret', 3, at(40, 10)), // enemy, never seen
    mk(5, 'f_turret', 3, at(50, 10)), // enemy, remembered (moved memory spot: the memory's place counts)
    mk(6, 'f_hub', 2, at(31, 10)), // not armed
    mk(7, 'f_rifle', 2, at(30, 11)), // a unit
    mk(8, 'f_turret', 2, at(32, 10), { dead: true }),
  ] };
  const seen = new Set(['30,10', '31,10', '30,11', '32,10', '60,10']);
  const visibleAt = (x, y) => seen.has(`${x / TILE},${y / TILE}`);
  const memory = new Map([
    [5, { t: 'f_turret', x: 50 * TILE, y: 12 * TILE, owner: 3 }],
    [9, { t: 't_spine', x: 60 * TILE, y: 10 * TILE, owner: 3 }], // its spot is in sight now: the live one (gone) counts
    [10, { t: 'f_supply', x: 70 * TILE, y: 10 * TILE, owner: 3 }],
  ]);
  const got = knownTowers(game, { seat: 0, allies: new Set([0, 1]), visibleAt, memory });
  assert.deepEqual(got.map((o) => [o.id, o.mem, o.done]), [[1, false, true], [2, false, false], [3, false, true], [5, true, true]]);
  assert.equal(got[3].y, 12 * TILE, 'a remembered tower sits where it was last seen');
  const spect = knownTowers(game, { seat: -1, allies: new Set(), all: true, visibleAt: () => false, memory });
  assert.deepEqual(spect.map((o) => o.id), [1, 2, 3, 4, 5]);
});

test('a placement inside a tower ring matches the sim (towerFire reaches the new structure), outside does not', () => {
  for (const bt of ['f_turret', 't_spine', 'l_obelisk']) {
    const b = { t: bt, x: 40 * TILE, y: 40 * TILE };
    const half = (TYPES[bt].size[0] * TILE) / 2;
    for (const st of ['f_supply', 'f_barracks', 't_pool', 'l_hub']) { // 2x2, 3x3, 3x2, 4x4
      const [w, h] = TYPES[st].size;
      let inside = 0, outside = 0;
      for (let ty = 25; ty <= 55; ty++) for (let tx = 25; tx <= 55; tx++) {
        const site = { t: st, x: (tx + w / 2) * TILE, y: (ty + h / 2) * TILE };
        const sim = edgeDist(site, b.x, b.y) - half <= TYPES[bt].weapon.range;
        const got = !!towerReaching(st, tx, ty, [b]);
        assert.equal(got, sim, `${bt} vs ${st} at ${tx},${ty}`);
        if (got) inside++; else outside++;
      }
      assert.ok(inside > 20 && outside > 20, `${bt} vs ${st}: both cases tested`);
    }
  }
  assert.equal(towerReaching('f_supply', 0, 0, []), null);
  assert.equal(towerReaching('f_rifle', 0, 0, [{ t: 'f_turret', x: 0, y: 0 }]), null, 'only structures are placed');
});

test('ringTiles and sightTiles take a type id or an entity, and an entity\'s research (its effective type e.T)', () => {
  const T = TYPES.f_rifle;
  const plain = { t: 'f_rifle' };
  assert.equal(ringTiles(plain), ringTiles('f_rifle'));
  assert.equal(sightTiles(plain), sightTiles('f_rifle'));
  const longer = { t: 'f_rifle', T: { ...T, sight: T.sight + 1, weapon: { ...T.weapon, range: T.weapon.range + 128 } } };
  assert.equal(ringTiles(longer), ringTiles('f_rifle') + 0.5);
  assert.equal(sightTiles(longer), sightTiles({ t: 'f_rifle', T: { ...T, sight: T.sight + 1 } }));
  assert.ok(sightTiles(longer) > sightTiles('f_rifle'));
});

test('detection rings (H1): finished towers 9, main buildings 8, the casters\' aura 8, measured like the sight ring; nothing in Classic', () => {
  const edge = (r) => Math.sqrt(r * r + r);
  for (const t of ['f_turret', 't_spine', 'l_obelisk']) {
    assert.equal(detectTiles({ t, done: true }, 'deep'), edge(9), t);
    assert.equal(detectTiles({ t, done: false }, 'deep'), 0, `${t} being built detects by contact only`);
  }
  for (const t of ['f_hub', 't_hub', 'l_hub']) assert.equal(detectTiles({ t, done: true }, 'deep'), edge(8), t);
  for (const t of ['f_fitter', 't_grafter', 'l_cantor']) assert.equal(detectTiles({ t, done: true }, 'deep'), edge(8), t);
  // contact only (3 tiles): no ring
  for (const t of ['f_rifle', 'f_worker', 'f_barracks', 'f_walker']) assert.equal(detectTiles({ t, done: true }, 'deep'), 0, t);
  // Classic games: nothing lies low, so nothing is drawn
  for (const t of ['f_turret', 'f_hub', 'f_fitter']) assert.equal(detectTiles({ t, done: true }, 'classic'), 0, t);
  assert.equal(detectTiles(null, 'deep'), 0);
  assert.equal(detectTiles({ t: 'nope' }, 'deep'), 0);
  // the ring is the edge of veil.js detectedBy's circle: a unit on a tile whose centre offset passes r² + r is inside
  const r = 9, R = detectTiles({ t: 'f_turret', done: true }, 'deep');
  for (let dx = 0; dx <= 10; dx++) for (let dy = 0; dy <= 10; dy++) assert.equal(dx * dx + dy * dy <= r * r + r, Math.hypot(dx, dy) <= R, `${dx},${dy}`);
});

test('hover ring settles: the first entity at once, no switching while the ids alternate, a switch after 100 ms, 0 clears', () => {
  const st = { shown: 0, cand: 0, since: 0 };
  assert.equal(settleHover(st, 0, 0), 0);
  assert.equal(settleHover(st, 7, 10), 7, 'nothing ringed: shows at once');
  // sweeping across a packed army: a new id every frame never takes over
  for (let t = 26, k = 0; t < 400; t += 16, k++) assert.equal(settleHover(st, k % 2 ? 8 : 9, t), 7, `frame at ${t}`);
  // back over the ringed one, then resting on another for 100 ms
  assert.equal(settleHover(st, 7, 410), 7);
  assert.equal(settleHover(st, 8, 420), 7);
  assert.equal(settleHover(st, 8, 500), 7, 'not yet: 80 ms');
  assert.equal(settleHover(st, 8, 520), 8, 'after 100 ms on it');
  assert.equal(settleHover(st, 8, 536), 8);
  // leaving everything clears at once, and the next entity shows at once again
  assert.equal(settleHover(st, 0, 540), 0);
  assert.equal(settleHover(st, 9, 556), 9);
  // a custom delay
  assert.equal(settleHover(st, 4, 560, 30), 9);
  assert.equal(settleHover(st, 4, 590, 30), 4);
});

test('detection rings, which: own detectors only, never a spectator, Deep Tier only, the switch, Alt vs selection, a selection cap (client-ui review)', () => {
  const g = createGame({ seed: 3, map: 'winds', tech: 'deep', players: ['forge', 'thorn', 'lumen'].map((faction, i) => ({ name: `P${i}`, faction, team: i < 2 ? 0 : 1 })) });
  const a = arena(g, 30, 14);
  const X = a.tx + 2, Y = a.ty + 2;
  const tur = building(g, 'f_turret', 0, X, Y);
  const site = building(g, 'f_turret', 0, X + 3, Y, false);
  const fit = unit(g, 'f_fitter', 0, X + 6, Y);
  const rifle = unit(g, 'f_rifle', 0, X + 7, Y);
  const ally = building(g, 't_spine', 1, X + 10, Y);
  const foe = building(g, 'l_obelisk', 2, X + 14, Y);
  const cantor = unit(g, 'l_cantor', 2, X + 18, Y);
  const L = ringLayers();
  const ids = (o) => detectRings({ tech: 'deep', seat: 0, layers: L, sel: new Set(), ...o }, g.ents).map(([e]) => e.id);
  const hubs = g.ents.filter((e) => e.owner === 0 && e.t === 'f_hub').map((e) => e.id);
  // the Alt view: every own detector (finished towers, main buildings, casters), no site, no rifle, no ally or enemy
  const alt = ids({ alt: true });
  assert.deepEqual(alt.slice().sort((p, q) => p - q), [...hubs, tur.id, fit.id].sort((p, q) => p - q));
  for (const e of [site, rifle, ally, foe, cantor]) assert.ok(!alt.includes(e.id), e.t);
  // the selection: only the selected own detectors, whatever else is selected
  assert.deepEqual(ids({ sel: new Set([tur.id, rifle.id, foe.id, cantor.id, ally.id]) }), [tur.id]);
  assert.deepEqual(ids({ sel: new Set() }), []);
  // a spectator, a Classic game, the switch off, Range rings Off: nothing (Alt held or not)
  for (const o of [{ seat: -1 }, { tech: 'classic' }, { layers: ringLayers({ rings: 'all', detect: false }) }, { layers: ringLayers({ rings: 'off' }) }])
    for (const alt2 of [true, false]) assert.deepEqual(ids({ alt: alt2, sel: new Set([tur.id, fit.id]), ...o }), [], JSON.stringify(o));
  // Selection only: no Alt view, the selection still shows
  const selOnly = ringLayers({ rings: 'sel' });
  assert.deepEqual(ids({ layers: selOnly, alt: true }), []);
  assert.deepEqual(ids({ layers: selOnly, alt: true, sel: new Set([fit.id]) }), [fit.id]);
  // another seat sees its own: the enemy's obelisk and Cantor, never seat 0's
  assert.deepEqual(ids({ seat: 2, alt: true }).filter((id) => id === foe.id || id === cantor.id || id === tur.id).sort(), [foe.id, cantor.id].sort());
  // a selection past SIGHT_MAX gets none (like the sight ring); the Alt view has no cap
  const many = new Set([tur.id, fit.id]);
  for (let i = 0; many.size <= SIGHT_MAX; i++) many.add(10000 + i);
  assert.deepEqual(ids({ sel: many }), []);
  assert.ok(ids({ sel: many, alt: true }).includes(tur.id));
  // the radius is the sim's: an enemy unit is detected by the turret exactly when its tile centre is inside the ring
  // drawn round the turret (a game with nothing else near, one step for the spatial hash)
  const h = createGame({ seed: 3, map: 'winds', tech: 'deep', players: ['forge', 'thorn'].map((faction, i) => ({ name: `P${i}`, faction, team: i })) });
  const b = arena(h, 14, 14, 24); // the start hubs (8 tiles) stay out of reach of every spot scanned
  const t2 = building(h, 'f_turret', 0, b.tx + 6, b.ty + 6);
  const scout = unit(h, 't_skitter', 1, b.tx + 1, b.ty + 1);
  run(h, 1);
  const [[, R]] = detectRings({ tech: 'deep', seat: 0, layers: L, sel: new Set([t2.id]) }, h.ents);
  let inside = 0, outside = 0;
  for (let dx = -11; dx <= 11; dx++) for (let dy = -11; dy <= 11; dy++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) <= 3) continue; // contact (3 tiles) detects whatever stands there
    scout.x = t2.x + dx * TILE; scout.y = t2.y + dy * TILE;
    const ringIn = Math.hypot(sightCentre(scout.x) - sightCentre(t2.x), sightCentre(scout.y) - sightCentre(t2.y)) <= R * TILE;
    assert.equal(!!(detectedBy(h, scout) & 1), ringIn, `${dx},${dy}`);
    if (ringIn) inside++; else outside++;
  }
  assert.ok(inside > 100 && outside > 100, `${inside} in, ${outside} out`);
});
