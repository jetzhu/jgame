// Workers walk through their own player's structures (docs/DESIGN.md 2.6): the seat views of path.js and how the
// simulation uses them. Every other unit, and other players' workers, are blocked by structures as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePather, seatView, setRect, getField, fieldDist, walkTile, walkAt, INF } from '../src/sim/path.js';
import { applyCommand, step, hashGame, TYPES } from '../src/sim/game.js';
import { TILE } from '../src/sim/math.js';
import { newGame, run, unit, building, clearUnits, arena, ofType } from './sim-helpers.js';

/** open grid, 12 x 7: '#' terrain */
function grid(rows) {
  const h = rows.length, w = rows[0].length;
  const t = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) t[y * w + x] = rows[y][x] === '#' ? 1 : 0;
  const P = makePather(w, h, t);
  P.budget = 1000;
  return P;
}
const open = () => grid(Array.from({ length: 7 }, () => '............'));
const C = (t) => t * TILE + TILE / 2;

// ---------------------------------------------------------------- path.js

test('seat view: own structures walkable, other seats\' structures, resources and terrain blocked', () => {
  const P = grid(['#...........', '............', '............', '............', '............', '............', '............']);
  setRect(P, 5, 0, 2, 7, true, 0); // a full-height wall of seat 0's structure tiles
  setRect(P, 9, 2, 1, 1, true); // a resource (owner -1)
  const V0 = seatView(P, 0), V1 = seatView(P, 1);
  assert.equal(walkTile(P, 5, 3), false, 'the pather: every structure blocks');
  assert.equal(walkTile(V0, 5, 3), true, 'seat 0 view: own structure is walkable');
  assert.equal(walkTile(V1, 5, 3), false, 'seat 1 view: blocked');
  assert.equal(walkTile(V0, 9, 2), false, 'resources block every seat');
  assert.equal(walkTile(V0, 0, 0), false, 'terrain blocks every seat');
  assert.equal(seatView(P, 0), V0, 'one view per seat');
  // fields: seat 0's workers cross the wall, seat 1's (and everyone else) cannot
  const f0 = getField(V0, 11, 3, 12, 4), f1 = getField(V1, 11, 3, 12, 4), fp = getField(P, 11, 3, 12, 4);
  assert.notEqual(f0, fp, 'views have their own cache entries');
  assert.equal(fieldDist(f0, 0, 3), 110, 'straight through the own wall');
  assert.equal(fieldDist(f1, 0, 3), INF);
  assert.equal(fieldDist(fp, 0, 3), INF);
  assert.equal(getField(V0, 11, 3, 12, 4), f0, 'cached under the seat prefix');
});

test('seat view follows setRect: the owner\'s view never changes, other views invalidate as the pather does', () => {
  const P = open();
  P.lazy = true;
  const V0 = seatView(P, 0), V1 = seatView(P, 1);
  const f0 = getField(V0, 11, 3, 12, 4), f1 = getField(V1, 11, 3, 12, 4);
  const [v0, b0, v1, b1] = [V0.ver, V0.bver, V1.ver, V1.bver];
  setRect(P, 5, 0, 2, 7, true, 0);
  assert.deepEqual([V0.ver, V0.bver], [v0, b0], 'own structure: seat 0 view untouched');
  assert.ok(V1.ver > v1 && V1.bver > b1, 'seat 1 view: newly blocked tiles');
  assert.equal(getField(V0, 11, 3, 12, 4), f0, 'seat 0 workers keep their field');
  const g1 = getField(V1, 11, 3, 12, 4);
  assert.notEqual(g1, f1, 'seat 1 workers rebuild theirs');
  assert.equal(fieldDist(g1, 0, 3), INF);
  // a view made after the structure exists sees it the same way
  const V2 = seatView(P, 2);
  assert.equal(walkTile(V2, 5, 3), false);
  // the structure goes: tiles reopen for everyone
  setRect(P, 5, 0, 2, 7, false, 0);
  assert.equal(walkTile(V1, 5, 3), true);
  assert.equal(walkTile(V2, 5, 3), true);
  assert.equal(P.own[3 * P.w + 5], -1);
});

test('seat view: an unfinished field keeps the view grid it started on (as on the pather)', () => {
  const rows = Array.from({ length: 40 }, (_, y) => Array.from({ length: 40 }, (_, x) => (x === 20 && y % 13 !== 6 ? '#' : '.')).join(''));
  const P = grid(rows), Q = grid(rows);
  const V = seatView(P, 1), W = seatView(Q, 1);
  const full = getField(W, 35, 35, 36, 36).dist;
  const f = getField(V, 35, 35, 36, 36);
  assert.equal(fieldDist(f, 34, 34), full[34 * 40 + 34]);
  assert.equal(f.done, false);
  setRect(P, 21, 5, 3, 3, true, 0); // another seat's structure: seat 1's view changes
  assert.deepEqual([...f.dist], [...full], 'every value equals the field on the old grid');
  assert.equal(V.open.size, 0);
});

// ---------------------------------------------------------------- simulation

/** a closed ring of seat `owner`'s Habitats (2x2) around the 4x4 hole at (ax + 2, ay + 2) */
function ring(g, owner, ax, ay) {
  const out = [];
  for (let i = 0; i < 8; i += 2) {
    out.push(building(g, 'f_supply', owner, ax + i, ay));
    out.push(building(g, 'f_supply', owner, ax + 6, ay + i));
    out.push(building(g, 'f_supply', owner, ax + 2 + i, ay + 6));
    out.push(building(g, 'f_supply', owner, ax, ay + 2 + i));
  }
  return out;
}
const tileOf = (e) => [Math.floor(e.x / TILE), Math.floor(e.y / TILE)];
const inRect = (e, x, y, w, h) => { const [tx, ty] = tileOf(e); return tx >= x && ty >= y && tx < x + w && ty < y + h; };

test('an Engineer walled in by its own structures walks out and builds outside; a Rifleman cannot leave', () => {
  const g = newGame({ map: 'crossing' });
  clearUnits(g, 0); clearUnits(g, 1);
  const { tx: ax, ty: ay } = arena(g, 20, 12);
  ring(g, 0, ax, ay);
  g.players[0].ore = 1000;
  const eng = unit(g, 'f_worker', 0, ax + 3, ay + 3);
  const rif = unit(g, 'f_rifle', 0, ax + 4, ay + 4);
  const foe = unit(g, 'f_worker', 1, ax + 4, ay + 3); // another player's worker trapped in the same ring
  const out = [ax + 14, ay + 3];
  assert.ok(g.api.canPlace(0, 'f_supply', out[0], out[1]));
  applyCommand(g, 0, { t: 'build', ids: [eng.id], type: 'f_supply', tx: out[0], ty: out[1] });
  applyCommand(g, 0, { t: 'move', ids: [rif.id], x: C(out[0]), y: C(out[1] + 4) });
  applyCommand(g, 1, { t: 'move', ids: [foe.id], x: C(out[0]), y: C(out[1] + 4) });
  const ticks = run(g, 30 * 20, () => ofType(g, 'f_supply', 0).some((b) => b.tx === out[0] && b.ty === out[1] && b.done));
  assert.ok(ticks < 30 * 20, 'the Habitat outside the ring is finished');
  assert.ok(!inRect(eng, ax, ay, 8, 8), 'the Engineer is outside the ring');
  assert.ok(inRect(rif, ax + 2, ay + 2, 4, 4), 'the Rifleman is still inside');
  assert.ok(inRect(foe, ax + 2, ay + 2, 4, 4), 'the other player\'s worker is still inside');
  // and back in: the Engineer walks through the ring to the hole
  applyCommand(g, 0, { t: 'move', ids: [eng.id], x: C(ax + 3), y: C(ay + 4) });
  run(g, 20 * 20, () => inRect(eng, ax + 2, ay + 2, 4, 4) && eng.orders.length === 0);
  assert.ok(inRect(eng, ax + 2, ay + 2, 4, 4), 'the Engineer walked back in');
});

test('a worker can stop inside its own structure and stays there; an enemy worker sent there stops outside', () => {
  const g = newGame({ factions: ['lumen', 'thorn'] });
  clearUnits(g, 0); clearUnits(g, 1);
  const { tx: ax, ty: ay } = arena(g, 16, 10);
  const gate = building(g, 'l_sanctum', 0, ax + 6, ay + 3); // 3x3
  const [w, h] = TYPES.l_sanctum.size;
  const mote = unit(g, 'l_worker', 0, ax + 1, ay + 4);
  const grub = unit(g, 't_worker', 1, ax + 14, ay + 4);
  const cx = gate.x, cy = gate.y;
  applyCommand(g, 0, { t: 'move', ids: [mote.id], x: cx, y: cy });
  applyCommand(g, 1, { t: 'move', ids: [grub.id], x: cx, y: cy });
  run(g, 15 * 20, () => mote.orders.length === 0 && grub.orders.length === 0);
  assert.equal(mote.orders.length, 0, 'the Mote arrived');
  assert.ok(inRect(mote, gate.tx, gate.ty, w, h), 'standing in its own Sanctum');
  assert.ok(!inRect(grub, gate.tx, gate.ty, w, h), 'the enemy Grub never enters');
  assert.ok(walkAt(g.P, grub.x, grub.y));
  const at = [mote.x, mote.y];
  run(g, 5 * 20);
  assert.deepEqual([mote.x, mote.y], at, 'idle inside: not pushed out');
  // a soldier sent to the same point stops outside
  const zeal = unit(g, 'l_warden', 0, ax + 1, ay + 6);
  applyCommand(g, 0, { t: 'move', ids: [zeal.id], x: cx, y: cy });
  run(g, 15 * 20, () => zeal.orders.length === 0);
  assert.ok(walkAt(g.P, zeal.x, zeal.y), 'the soldier stands on open ground');
});

/** enemy units of type `att` attack-move (or attack the worker) past structure `bt` with an own Engineer at tile (ix, iy) inside */
function hidden(bt, att, ix, iy, mode = 'amove', n = 6) {
  const g = newGame({ map: 'crossing', factions: ['forge', 'thorn'] });
  clearUnits(g, 0); clearUnits(g, 1);
  const { tx: ax, ty: ay } = arena(g, 18, 12, 14);
  const b = building(g, bt, 0, ax + 7, ay + 4);
  const wk = unit(g, 'f_worker', 0, ax + 7 + ix, ay + 4 + iy);
  const a = [];
  for (let i = 0; i < n; i++) a.push(unit(g, att, 1, ax + 1, ay + 2 + i));
  if (mode === 'amove') applyCommand(g, 1, { t: 'amove', ids: a.map((e) => e.id), x: C(ax + 17), y: C(ay + 6) });
  else applyCommand(g, 1, { t: 'attack', ids: a.map((e) => e.id), target: wk.id });
  const bh = b.hp, wh = wk.hp;
  const ticks = run(g, 20 * 20, () => b.hp < bh || wk.hp < wh);
  return { ticks, hit: b.hp < bh ? 'structure' : wk.hp < wh ? 'worker' : null, g, b, wk, a };
}

test('a worker inside its own structure does not stall enemy melee: they hit it from the wall or hit the structure', () => {
  // centre of a Barracks: too deep for melee, so Skitters and Thrashers attack the Barracks itself
  for (const att of ['t_skitter', 't_ravager']) {
    const r = hidden('f_barracks', att, 1, 1);
    assert.equal(r.hit, 'structure', `${att} vs Barracks with a hidden Engineer`);
    assert.ok(r.a.every((e) => e.target !== r.wk.id), 'nobody holds the unreachable worker as target');
  }
  // the 4x4 Command Yard, worker deep inside: Skitters and Wardens (range 1) do damage
  for (const att of ['t_skitter', 'l_warden']) assert.ok(hidden('f_hub', att, 2, 1).hit, `${att} vs Command Yard`);
  // a worker on the edge tile of a Habitat is within a Skitter's bite from the wall
  assert.ok(hidden('f_supply', 't_skitter', 0, 1).hit, 'Skitters vs Habitat');
  // an explicit attack order on an unreachable worker turns on its structure
  const r = hidden('f_barracks', 't_skitter', 1, 1, 'attack', 3);
  assert.equal(r.hit, 'structure');
  assert.ok(r.a.every((e) => e.orders[0] && e.orders[0].k === 'attack' && e.orders[0].target === r.b.id));
  // ranged units still shoot the worker
  assert.equal(hidden('f_barracks', 't_spitter', 1, 1, 'attack', 2).hit, 'worker');
});

test('placing a structure on standing own workers: they step out; other units pop out as before', () => {
  const g = newGame();
  clearUnits(g, 0); clearUnits(g, 1);
  const { tx: ax, ty: ay } = arena(g, 12, 12);
  g.players[0].ore = 1000;
  building(g, 'f_supply', 0, ax + 9, ay + 9); // the Barracks needs a Habitat
  const builder = unit(g, 'f_worker', 0, ax + 1, ay + 1);
  const idle = [unit(g, 'f_worker', 0, ax + 5, ay + 5), unit(g, 'f_worker', 0, ax + 6, ay + 6)];
  const rif = unit(g, 'f_rifle', 0, ax + 5, ay + 6);
  applyCommand(g, 0, { t: 'build', ids: [builder.id], type: 'f_barracks', tx: ax + 4, ty: ay + 4 });
  const [w, h] = TYPES.f_barracks.size;
  run(g, 10 * 20, () => ofType(g, 'f_barracks', 0).length > 0);
  assert.equal(ofType(g, 'f_barracks', 0).length, 1, 'placed');
  run(g, 2);
  for (const e of [...idle, rif]) assert.ok(!inRect(e, ax + 4, ay + 4, w, h), `${e.t} ${e.id} stepped out`);
  for (const e of [...idle, rif]) assert.ok(walkAt(g.P, e.x, e.y));
});

test('separation never pushes a non-worker into a structure; workers end only on tiles their seat may walk', () => {
  const g = newGame({ map: 'crossing' });
  clearUnits(g, 0); clearUnits(g, 1);
  const { tx: ax, ty: ay } = arena(g, 20, 14);
  for (let i = 0; i < 4; i++) building(g, 'f_supply', 0, ax + 8, ay + 2 + 2 * i); // a wall of own Habitats
  const crowd = [];
  for (let k = 0; k < 10; k++) crowd.push(unit(g, 'f_worker', 0, ax + 2 + (k % 3), ay + 3 + (k >> 1) % 6, (k * 37) % 90, (k * 53) % 90));
  for (let k = 0; k < 8; k++) crowd.push(unit(g, 'f_rifle', 0, ax + 6 + (k % 2), ay + 3 + (k >> 1), (k * 29) % 80, 0));
  for (let k = 0; k < 4; k++) crowd.push(unit(g, 'f_worker', 1, ax + 10, ay + 3 + k));
  const V0 = () => g.P.views[0], V1 = () => g.P.views[1];
  // seat 0 workers stream through the wall towards the far side, soldiers mill around it, seat 1 workers go round it
  applyCommand(g, 0, { t: 'move', ids: crowd.filter((e) => e.t === 'f_worker' && e.owner === 0).map((e) => e.id), x: C(ax + 14), y: C(ay + 6) });
  applyCommand(g, 0, { t: 'move', ids: crowd.filter((e) => e.t === 'f_rifle').map((e) => e.id), x: C(ax + 7), y: C(ay + 6) });
  applyCommand(g, 1, { t: 'move', ids: crowd.filter((e) => e.owner === 1).map((e) => e.id), x: C(ax + 2), y: C(ay + 6) });
  for (let t = 0; t < 20 * 20; t++) {
    step(g);
    for (const e of crowd) {
      const P = e.t === 'f_rifle' ? g.P : e.owner === 0 ? V0() : V1();
      assert.ok(walkAt(P, e.x, e.y), `tick ${g.tick}: ${e.t} of seat ${e.owner} at ${tileOf(e)}`);
    }
  }
  assert.ok(crowd.filter((e) => e.t === 'f_worker' && e.owner === 0).every((e) => Math.floor(e.x / TILE) > ax + 9), 'seat 0 workers crossed');
});

test('determinism: seat views are pure caches (making one early changes nothing), runs repeat exactly', () => {
  const play = (early) => {
    const g = newGame({ map: 'crossing', factions: ['thorn', 'lumen'], ai: ['normal', 'normal'], seed: 5 });
    if (early) for (let s = 0; s < 4; s++) seatView(g.P, s);
    const hs = [];
    for (let i = 0; i < 3 * 1200; i++) { step(g); if (g.tick % 300 === 0) hs.push(hashGame(g)); }
    return hs;
  };
  const a = play(false);
  assert.deepEqual(play(false), a);
  assert.deepEqual(play(true), a);
});
