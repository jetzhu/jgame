// The client's wall-in checks (src/client/wallin.js): the base-exit warning while placing, and the walled-in tip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWallCheck } from '../src/client/wallin.js';
import { makePather, setRect } from '../src/sim/path.js';
import { TILE } from '../src/sim/math.js';
import { newGame, building, unit, hub } from './sim-helpers.js';

/**
 * A 40x40 map: a walled room (x 2..15, y 2..15) holding seat 0's hub, with doors given as [x, y] tiles in its wall.
 * Seat 1 starts in the far corner.
 */
function room(doors) {
  const w = 40, h = 40;
  const terrain = new Uint8Array(w * h);
  for (let i = 0; i < 16; i++) for (const [x, y] of [[i, 1], [i, 16], [1, i], [16, i]]) terrain[y * w + x] = 1;
  terrain[16 * w + 16] = 1;
  for (const [x, y] of doors) terrain[y * w + x] = 0;
  const P = makePather(w, h, terrain);
  const hubE = { id: 1, t: 'f_hub', owner: 0, tx: 6, ty: 6, x: 8 * TILE, y: 8 * TILE, dead: false, queue: [] };
  setRect(P, 6, 6, 4, 4, true);
  return {
    P, ents: [hubE], byId: new Map([[1, hubE]]),
    map: { w, h, starts: [{ x: 8, y: 8 }, { x: 34, y: 34 }] },
    players: [{ startX: hubE.x, startY: hubE.y }, { startX: 34 * TILE, startY: 34 * TILE }],
  };
}

test('blocksExit: a structure on the only door cuts the base off; elsewhere, or with a second door, it does not', () => {
  const W = createWallCheck();
  const g = room([[16, 8], [16, 9]]); // a 2-tile door in the east wall
  assert.equal(W.blocksExit(g, 0, 'f_supply', 16, 8), true, 'a Habitat in the door');
  assert.equal(W.blocksExit(g, 0, 'f_supply', 15, 8), true, 'a Habitat just inside the door');
  assert.equal(W.blocksExit(g, 0, 'f_supply', 16, 7), false, 'half the door stays open');
  assert.equal(W.blocksExit(g, 0, 'f_supply', 12, 12), false, 'inside the room, off the way');
  assert.equal(W.blocksExit(g, 0, 'f_supply', 25, 25), false, 'outside');
  assert.equal(W.blocksExit(g, 0, 'f_extract', 16, 8), false, 'extractors stand on vents, never in a door');
  // a second door: closing one of them is fine
  const g2 = room([[16, 8], [16, 9], [8, 16]]);
  assert.equal(W.blocksExit(g2, 0, 'f_supply', 16, 8), false);
  // the cache follows the grid: a structure placed in the second door makes the first one critical
  setRect(g2.P, 8, 16, 1, 1, true);
  assert.equal(W.blocksExit(g2, 0, 'f_supply', 16, 8), true);
  // a base that is already walled in gives no warning (the walled-in tip covers it)
  setRect(g2.P, 16, 8, 1, 2, true);
  assert.equal(W.blocksExit(g2, 0, 'f_supply', 12, 12), false);
  // no hub: no check
  g.ents[0].dead = true;
  assert.equal(W.blocksExit(g, 0, 'f_supply', 16, 8), false);
});

test('blocksExit: a structure closing off the hub itself counts (the hub ring is the base)', () => {
  const W = createWallCheck();
  const g = room([[16, 8], [16, 9]]);
  // fill the room except a 2-wide corridor from the hub's east side to the door
  for (let y = 2; y < 16; y++) for (let x = 2; x < 16; x++) {
    const corridor = (y === 8 || y === 9) && x >= 10;
    const hubArea = x >= 6 && x < 10 && y >= 6 && y < 10;
    if (!corridor && !hubArea) setRect(g.P, x, y, 1, 1, true);
  }
  assert.equal(W.blocksExit(g, 0, 'f_supply', 10, 8), true, 'against the hub, in the corridor');
  assert.equal(W.blocksExit(g, 0, 'f_supply', 12, 8), true, 'further along the corridor');
});

test('blocksExit runs on a real 160x160 map in well under a few milliseconds per ghost move', () => {
  const W = createWallCheck();
  const g = newGame({ map: 'saltire', factions: ['forge', 'forge', 'forge', 'forge'] });
  const h = hub(g, 0);
  assert.equal(W.blocksExit(g, 0, 'f_supply', h.tx + 6, h.ty + 6), false);
  const t0 = performance.now();
  let n = 0;
  for (let k = 0; k < 40; k++) if (W.blocksExit(g, 0, 'f_supply', h.tx - 6 + (k % 12), h.ty + 6 + (k >> 3))) n++;
  const per = (performance.now() - t0) / 40;
  assert.equal(n, 0, 'nothing near an open main walls it in');
  assert.ok(per < 8, `${per.toFixed(2)} ms per check`);
});

test('walledIn: units boxed in by their own structures, not by terrain or by enemy structures', () => {
  const W = createWallCheck();
  const g = newGame();
  const h = hub(g, 0);
  // an arena well away from both bases: a ring of own Habitats around a rifleman
  let ax = -1, ay = -1;
  for (let ty = 4; ty < g.map.h - 16 && ax < 0; ty++)
    for (let tx = 4; tx < g.map.w - 16 && ax < 0; tx++) {
      let ok = Math.abs(tx - h.tx) > 14 || Math.abs(ty - h.ty) > 14;
      const h1 = hub(g, 1);
      ok = ok && (Math.abs(tx - h1.tx) > 14 || Math.abs(ty - h1.ty) > 14);
      for (let y = ty; y < ty + 10 && ok; y++) for (let x = tx; x < tx + 10 && ok; x++) if (g.P.block[y * g.map.w + x]) ok = false;
      if (ok) { ax = tx; ay = ty; }
    }
  assert.ok(ax >= 0, 'an open 10x10 arena');
  const ring = (owner) => {
    const out = [];
    for (let i = 0; i < 8; i += 2) for (const [x, y] of [[ax + 1 + i, ay + 1], [ax + 1 + i, ay + 7], [ax + 1, ay + 1 + i], [ax + 7, ay + 1 + i]]) out.push(building(g, 'f_supply', owner, x, y, true));
    out.push(building(g, 'f_supply', owner, ax + 7, ay + 7, true));
    return out;
  };
  const walls = ring(0);
  const r = unit(g, 'f_rifle', 0, ax + 4, ay + 4);
  const w = unit(g, 'f_worker', 0, ax + 4, ay + 5);
  const out = [(ax + 12) * TILE, (ay + 4) * TILE];
  assert.equal(W.walledIn(g, 0, [r.id], ...out), true);
  assert.equal(W.walledIn(g, 0, [w.id], ...out), false, 'workers do not count');
  assert.equal(W.walledIn(g, 0, [r.id], (ax + 5) * TILE, (ay + 5) * TILE), false, 'a target inside the ring');
  assert.equal(W.walledIn(g, 1, [r.id], ...out), false, 'not your unit');
  // the same ring owned by the enemy: not the player's own doing, no tip
  for (const b of walls) { b.owner = 1; }
  assert.equal(W.walledIn(g, 0, [r.id], ...out), false);
  for (const b of walls) { b.owner = 0; }
  // one Habitat gone: a way out
  setRect(g.P, walls[4].tx, walls[4].ty, 2, 2, false); // the top row's second Habitat (a corner one would not do)
  walls[4].dead = true;
  assert.equal(W.walledIn(g, 0, [r.id], ...out), false);
});
