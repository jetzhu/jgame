import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCommand, step, canPlace, canTrain, findPlacement, TYPES, FACTIONS, _test } from '../src/sim/game.js';
import { walkTile } from '../src/sim/path.js';
import { TILE } from '../src/sim/math.js';
import { MAX_SUPPLY } from '../src/sim/data.js';
import { newGame, run, building, unit, ofType, units, hub, collect } from './sim-helpers.js';

/** a free spot for `type` a few tiles in front of seat's hub */
function spot(g, seat, type) {
  const h = hub(g, seat);
  const dx = h.tx < g.map.w / 2 ? 7 : -7, dy = h.ty < g.map.h / 2 ? 7 : -7;
  const p = findPlacement(g, seat, type, h.tx + 2 + dx, h.ty + 2 + dy);
  assert.ok(p, `placement for ${type}`);
  return p;
}
/** stop all workers of the seat and return one of them */
function idleWorker(g, seat) {
  const ws = units(g, seat);
  applyCommand(g, seat, { t: 'stop', ids: ws.map((w) => w.id) });
  return ws;
}
const evOf = (g, k) => g.events.filter((e) => e.k === k);
function runUntilEvent(g, k, max) {
  for (let i = 0; i < max; i++) {
    step(g);
    const ev = evOf(g, k);
    if (ev.length) return ev[0];
  }
  return null;
}
const mainBase = (g, seat) => {
  const h = hub(g, seat);
  return g.map.bases.find((b) => b.x - 2 === h.tx && b.y - 2 === h.ty);
};

test('Forge: the worker stays to build; construction pauses when it leaves and another worker can resume it', () => {
  const g = newGame({ factions: ['forge', 'forge'] });
  const pl = g.players[0];
  pl.ore = 500;
  const [w, w2] = idleWorker(g, 0);
  const [tx, ty] = spot(g, 0, 'f_supply');
  applyCommand(g, 0, { t: 'build', ids: [w.id, w2.id].reverse(), type: 'f_supply', tx, ty });
  assert.equal(pl.ore, 500, 'cost is not paid at command time');
  const builder = w.orders.length ? w : w2;
  const other = builder === w ? w2 : w;
  assert.equal(builder.orders[0].k, 'build');
  assert.equal(other.orders.length, 0, 'only one builder is sent');
  const placed = runUntilEvent(g, 'placed', 400);
  assert.ok(placed);
  assert.equal(pl.ore, 500 - TYPES.f_supply.cost.ore, 'cost paid when construction starts');
  const site = g.byId.get(placed.id);
  assert.equal(site.done, false);
  assert.ok(site.hp < TYPES.f_supply.hp);
  assert.equal(pl.supplyCap, TYPES.f_hub.provides, 'no supply before completion');
  run(g, 100);
  assert.ok(site.prog >= 100);
  // the builder leaves: construction pauses
  applyCommand(g, 0, { t: 'move', ids: [builder.id], x: builder.x + (builder.x < site.x ? -1500 : 1500), y: builder.y });
  run(g, 2);
  const prog = site.prog, hp = site.hp;
  run(g, 100);
  assert.equal(site.prog, prog, 'paused without its worker');
  assert.equal(site.hp, hp);
  assert.equal(site.done, false);
  // another worker resumes it with a smart click on the site
  applyCommand(g, 0, { t: 'smart', ids: [other.id], x: site.x, y: site.y, target: site.id });
  assert.deepEqual([other.orders[0].k, other.orders[0].site], ['build', site.id]);
  const built = runUntilEvent(g, 'built', TYPES.f_supply.time + 400);
  assert.ok(built);
  assert.equal(built.id, site.id);
  assert.ok(site.done);
  assert.ok(site.hp >= Math.floor((TYPES.f_supply.hp * 9) / 10), `hp after construction ${site.hp}`);
  assert.equal(pl.supplyCap, TYPES.f_hub.provides + TYPES.f_supply.provides);
  assert.equal(pl.have.f_supply, 1);
  assert.equal(other.orders.length, 0, 'builder freed when done');
  assert.equal(pl.stats.structuresBuilt, 1);
  assert.ok(!walkTile(g.P, tx, ty), 'footprint blocks movement');
});

test('Thornkin: the worker becomes the structure (consumed, supply freed) and it grows by itself', () => {
  const g = newGame({ factions: ['thorn', 'forge'] });
  const pl = g.players[0];
  pl.ore = 500;
  const [w] = idleWorker(g, 0);
  const [tx, ty] = spot(g, 0, 't_supply');
  applyCommand(g, 0, { t: 'build', ids: [w.id], type: 't_supply', tx, ty });
  const supply = pl.supply;
  const lost = pl.stats.unitsLost;
  const placed = runUntilEvent(g, 'placed', 400);
  assert.ok(placed);
  assert.ok(w.dead, 'worker consumed');
  assert.equal(pl.supply, supply - 1, 'its supply is freed');
  assert.equal(pl.stats.unitsLost, lost, 'not counted as a loss');
  assert.equal(evOf(g, 'death').length, 0, 'no death event for a consumed worker');
  assert.equal(pl.ore, 500 - TYPES.t_supply.cost.ore);
  const site = g.byId.get(placed.id);
  const t0 = g.tick;
  const built = runUntilEvent(g, 'built', TYPES.t_supply.time + 5);
  assert.ok(built, 'finishes by itself');
  assert.ok(Math.abs(g.tick - t0 - TYPES.t_supply.time) <= 1);
  assert.ok(site.done);
  assert.equal(pl.supplyCap, TYPES.t_hub.provides + TYPES.t_supply.provides);
  run(g, 20);
  assert.equal(pl.supply, 7, 'recount agrees');
});

test('Lumen: the worker only starts the structure and is free at once; it builds itself', () => {
  const g = newGame({ factions: ['lumen', 'forge'] });
  const pl = g.players[0];
  pl.ore = 500;
  const [w] = idleWorker(g, 0);
  const [tx, ty] = spot(g, 0, 'l_supply');
  applyCommand(g, 0, { t: 'build', ids: [w.id], type: 'l_supply', tx, ty });
  const placed = runUntilEvent(g, 'placed', 400);
  assert.ok(placed);
  run(g, 1);
  assert.ok(!w.dead);
  assert.equal(w.orders.length, 0, 'worker freed immediately');
  // send it away: the structure still finishes
  applyCommand(g, 0, { t: 'move', ids: [w.id], x: w.x + (w.x < placed.x ? -1500 : 1500), y: w.y });
  const site = g.byId.get(placed.id);
  assert.equal(site.sh, 0, 'no shields while warping in');
  const built = runUntilEvent(g, 'built', TYPES.l_supply.time + 5);
  assert.ok(built);
  assert.equal(site.sh, TYPES.l_supply.shields, 'full shields when done');
  assert.equal(pl.supplyCap, TYPES.l_hub.provides + TYPES.l_supply.provides);
});

test('canPlace: bounds, terrain, overlap, units, extractor on a free vent only, hub 3 tiles from resources', () => {
  const g = newGame({ factions: ['forge', 'thorn'] });
  const P = g.P;
  const [tx, ty] = spot(g, 0, 'f_barracks');
  assert.equal(canPlace(g, 0, 'f_barracks', tx, ty), true);
  assert.equal(canPlace(g, 0, 'f_barracks', 0, 5), false, 'map border');
  assert.equal(canPlace(g, 0, 'f_barracks', g.map.w - 3, 5), false, 'right border');
  assert.equal(canPlace(g, 0, 'f_barracks', -2, 5), false);
  assert.equal(canPlace(g, 0, 'f_barracks', tx + 0.5, ty), false, 'integer tiles only');
  assert.equal(canPlace(g, 0, 'f_barracks', '5', ty), false);
  assert.equal(canPlace(g, 0, 'f_rifle', tx, ty), false, 'units are not placeable');
  assert.equal(canPlace(g, 0, 'ore', tx, ty), false);
  assert.equal(canPlace(g, 0, 'nope', tx, ty), false);
  const h = hub(g, 0);
  assert.equal(canPlace(g, 0, 'f_supply', h.tx + 1, h.ty + 1), false, 'overlaps the hub');
  // rock
  let rock = null;
  for (let y = 2; y < g.map.h - 3 && !rock; y++) for (let x = 2; x < g.map.w - 3 && !rock; x++) if (g.map.tiles[y * g.map.w + x] === 1) rock = [x, y];
  assert.equal(canPlace(g, 0, 'f_supply', rock[0], rock[1]), false, 'rock');
  // units: an enemy ground unit in the footprint blocks, own units and air units don't
  const own = unit(g, 'f_rifle', 0, tx + 1, ty + 1);
  assert.equal(canPlace(g, 0, 'f_barracks', tx, ty), true, 'own unit moves aside');
  const air = unit(g, 't_wasp', 1, tx, ty);
  assert.equal(canPlace(g, 0, 'f_barracks', tx, ty), true, 'air unit does not block');
  const foe = unit(g, 't_skitter', 1, tx + 2, ty + 2);
  assert.equal(canPlace(g, 0, 'f_barracks', tx, ty), false, 'enemy unit blocks');
  for (const e of [own, air, foe]) _test.kill(g, e, -1);
  // extractor only on a free vent with flux left
  const v = mainBase(g, 0).vents[0];
  assert.equal(canPlace(g, 0, 'f_extract', v.x, v.y), true);
  assert.equal(canPlace(g, 0, 'f_extract', v.x + 1, v.y), false, 'must sit exactly on the vent');
  assert.equal(canPlace(g, 0, 'f_extract', tx, ty), false, 'not on bare ground');
  assert.equal(canPlace(g, 0, 'f_supply', v.x, v.y), false, 'vent blocks other structures');
  building(g, 'f_extract', 0, v.x, v.y);
  assert.equal(canPlace(g, 0, 'f_extract', v.x, v.y), false, 'vent already has an extractor');
  assert.equal(canPlace(g, 1, 't_extract', v.x, v.y), false);
  const v2 = mainBase(g, 0).vents[1];
  g.ents.find((e) => e.t === 'vent' && e.tx === v2.x && e.ty === v2.y).amount = 0;
  assert.equal(canPlace(g, 0, 'f_extract', v2.x, v2.y), false, 'empty vent');
  // hub keeps 3 tiles from resources
  const exp = g.map.bases.find((b) => !b.main);
  assert.equal(canPlace(g, 0, 'f_hub', exp.x - 2, exp.y - 2), true);
  const o = exp.ore[0];
  let near = 0, far = 0;
  for (let y = o.y - 7; y <= o.y + 4; y++)
    for (let x = o.x - 7; x <= o.x + 4; x++) {
      let free = true;
      for (let yy = y; yy < y + 4; yy++) for (let xx = x; xx < x + 4; xx++) if (!walkTile(P, xx, yy)) free = false;
      if (!free) continue;
      const gx = Math.max(o.x - (x + 4), x - (o.x + 1)), gy = Math.max(o.y - (y + 4), y - (o.y + 1));
      if (Math.max(gx, gy) < 3) { near++; assert.equal(canPlace(g, 0, 'f_hub', x, y), false, `hub at ${x},${y} too close to ore`); }
      else far++;
    }
  assert.ok(near > 0);
  assert.equal(canPlace(g, 0, 'f_supply', exp.x - 1 , exp.ore[0].y + (exp.ore[0].y < exp.y ? 1 : -2)), true, 'other structures may hug resources');
});

test('tech requirements are enforced for building and training', () => {
  const g = newGame({ factions: ['forge', 'forge'] });
  const pl = g.players[0];
  pl.ore = 5000; pl.flux = 5000;
  const [w] = idleWorker(g, 0);
  const [tx, ty] = spot(g, 0, 'f_barracks');
  applyCommand(g, 0, { t: 'build', ids: [w.id], type: 'f_barracks', tx, ty });
  assert.equal(w.orders.length, 0, 'barracks needs a habitat');
  assert.ok(evOf(g, 'err').some((e) => /Requires/.test(e.msg)));
  applyCommand(g, 0, { t: 'build', ids: [w.id], type: 't_den', tx, ty });
  assert.equal(w.orders.length, 0, 'other faction structure');
  const h = hub(g, 0);
  // an unfinished habitat does not count
  const [sx, sy] = spot(g, 0, 'f_supply');
  const site = building(g, 'f_supply', 0, sx, sy, false);
  applyCommand(g, 0, { t: 'build', ids: [w.id], type: 'f_barracks', tx, ty });
  assert.equal(w.orders.length, 0, 'unfinished structures give no tech');
  _test.kill(g, site, -1);
  const hab = building(g, 'f_supply', 0, sx, sy, true);
  const [bx, by] = spot(g, 0, 'f_barracks');
  applyCommand(g, 0, { t: 'build', ids: [w.id], type: 'f_barracks', tx: bx, ty: by });
  assert.equal(w.orders[0].k, 'build');
  // training: grenadiers need an armory
  const [rx, ry] = spot(g, 0, 'f_barracks');
  const rax = building(g, 'f_barracks', 0, rx, ry, true);
  assert.equal(canTrain(g, 0, rax, 'f_gren').ok, false);
  assert.match(canTrain(g, 0, rax, 'f_gren').why, /Armory/);
  applyCommand(g, 0, { t: 'train', ids: [rax.id], type: 'f_gren' });
  assert.equal(rax.queue.length, 0);
  assert.equal(canTrain(g, 0, rax, 'f_walker').ok, false, 'wrong producer');
  assert.equal(canTrain(g, 0, h, 'f_rifle').ok, false);
  const [ax, ay] = spot(g, 0, 'f_armory');
  building(g, 'f_armory', 0, ax, ay, true);
  assert.equal(canTrain(g, 0, rax, 'f_gren').ok, true);
  applyCommand(g, 0, { t: 'train', ids: [rax.id], type: 'f_gren' });
  assert.deepEqual(rax.queue, ['f_gren']);
  // losing the habitat loses the tech for new barracks
  _test.kill(g, hab, -1);
  assert.equal(pl.have.f_supply, 0);
  const [cx, cy] = spot(g, 0, 'f_barracks');
  const w3 = units(g, 0)[2];
  applyCommand(g, 0, { t: 'build', ids: [w3.id], type: 'f_barracks', tx: cx, ty: cy });
  assert.equal(w3.orders.length, 0);
});

test('construction start re-checks money: a worker that arrives broke builds nothing', () => {
  const g = newGame({ factions: ['forge', 'forge'] });
  const pl = g.players[0];
  pl.ore = 100;
  const [w] = idleWorker(g, 0);
  const [tx, ty] = spot(g, 0, 'f_supply');
  applyCommand(g, 0, { t: 'build', ids: [w.id], type: 'f_supply', tx, ty });
  assert.equal(w.orders[0].k, 'build');
  pl.ore = 20; // spent elsewhere meanwhile
  const evs = collect(g, 400, 'err');
  assert.ok(evs.some((e) => e.msg === 'Not enough ore'));
  assert.equal(ofType(g, 'f_supply').length, 0);
  assert.equal(pl.ore, 20);
  assert.equal(w.orders.length, 0);
});

test('cancel: unfinished structures refund 75% (Thornkin get the worker back); queued units refund fully', () => {
  for (const f of ['forge', 'thorn', 'lumen']) {
    const g = newGame({ factions: [f, 'forge'] });
    const pl = g.players[0];
    const F = FACTIONS[f];
    pl.ore = 1000;
    const [w] = idleWorker(g, 0);
    const type = F.supply;
    const [tx, ty] = spot(g, 0, type);
    applyCommand(g, 0, { t: 'build', ids: [w.id], type, tx, ty });
    const placed = runUntilEvent(g, 'placed', 400);
    assert.ok(placed);
    run(g, 5);
    const site = g.byId.get(placed.id);
    const ore = pl.ore;
    assert.equal(ore, 1000 - TYPES[type].cost.ore);
    const workers = ofType(g, F.worker, 0).length;
    const lost = pl.stats.structuresLost;
    applyCommand(g, 0, { t: 'cancel', id: site.id });
    assert.ok(site.dead);
    assert.equal(pl.ore, ore + Math.floor((TYPES[type].cost.ore * 3) / 4), `${f} 75% refund`);
    assert.equal(pl.stats.structuresLost, lost, 'a cancel is not a loss');
    assert.equal(ofType(g, F.worker, 0).length, workers + (f === 'thorn' ? 1 : 0), `${f} worker count after cancel`);
    assert.equal(pl.supply, units(g, 0).reduce((s, u) => s + TYPES[u.t].supply, 0), `${f}: supply right after cancel`);
    run(g, 1);
    assert.ok(walkTile(g.P, tx, ty), 'footprint freed');
    const sup = pl.supply;
    run(g, 20);
    assert.equal(pl.supply, sup, `${f}: supply bookkeeping matches a recount`);
    if (f === 'forge') assert.equal(w.orders.length, 0, 'builder stops');
    // finished structure: cancel only touches its queue
    const h = hub(g, 0);
    const ore2 = pl.ore, sup2 = pl.supply;
    applyCommand(g, 0, { t: 'train', ids: [h.id], type: F.worker });
    applyCommand(g, 0, { t: 'train', ids: [h.id], type: F.worker });
    assert.equal(h.queue.length, 2);
    const wc = TYPES[F.worker].cost.ore;
    assert.equal(pl.ore, ore2 - 2 * wc);
    assert.equal(pl.supply, sup2 + 2);
    applyCommand(g, 0, { t: 'cancel', id: h.id });
    assert.equal(h.queue.length, 1);
    assert.equal(pl.ore, ore2 - wc);
    assert.equal(pl.supply, sup2 + 1);
    applyCommand(g, 0, { t: 'cancel', id: h.id });
    applyCommand(g, 0, { t: 'cancel', id: h.id });
    assert.equal(h.queue.length, 0);
    assert.equal(pl.ore, ore2);
    assert.equal(pl.supply, sup2);
    assert.ok(!h.dead, 'a finished structure is never cancelled away');
  }
});

test('supply: hub and supply structures add capacity, capped at 200; training needs supply', () => {
  const g = newGame({ factions: ['forge', 'forge'], map: 'winds' });
  const pl = g.players[0];
  pl.ore = 100000;
  assert.equal(pl.supplyCap, TYPES.f_hub.provides);
  const h = hub(g, 0);
  // fill the remaining supply
  for (let i = 0; i < 7; i++) applyCommand(g, 0, { t: 'train', ids: [h.id], type: 'f_worker' });
  assert.equal(h.queue.length, 5, 'queue max 5');
  assert.equal(pl.supply, 13);
  const [rx, ry] = spot(g, 0, 'f_barracks');
  const rax = building(g, 'f_barracks', 0, rx, ry, true);
  const rax2 = building(g, 'f_barracks', 0, rx, ry + 4, true);
  for (let i = 0; i < 10; i++) applyCommand(g, 0, { t: 'train', ids: [rax.id, rax2.id], type: 'f_rifle' });
  const fits = Math.min(10, Math.floor((pl.supplyCap - 13) / TYPES.f_rifle.supply));
  assert.ok(fits < 10, 'the test must hit the supply limit');
  assert.equal(rax.queue.length + rax2.queue.length, fits, 'supply blocked');
  assert.equal(pl.supply, 13 + fits * TYPES.f_rifle.supply);
  assert.match(canTrain(g, 0, rax, 'f_rifle').why, /supply/i);
  const ore = pl.ore;
  // many habitats: cap at 200
  let n = 0;
  for (let y = 20; y < 110 && n < 25; y += 3)
    for (let x = 30; x < 110 && n < 25; x += 3) if (canPlace(g, 0, 'f_supply', x, y)) { building(g, 'f_supply', 0, x, y, true); n++; }
  assert.equal(n, 25);
  assert.equal(pl.supplyCap, MAX_SUPPLY);
  run(g, 20);
  assert.equal(pl.supplyCap, MAX_SUPPLY, 'recount keeps the cap');
  pl.supply = 199;
  assert.equal(canTrain(g, 0, rax, 'f_rifle').ok, true);
  pl.supply = 200;
  assert.match(canTrain(g, 0, rax, 'f_rifle').why, /limit/);
  pl.supply = 198;
  const [fx, fy] = spot(g, 0, 'f_foundry');
  const fdy = building(g, 'f_foundry', 0, fx, fy, true);
  assert.equal(canTrain(g, 0, fdy, 'f_walker').ok, false, 'walker needs 3 supply');
  assert.equal(pl.ore, ore);
  // losing a habitat lowers the cap at the next recount
  const g2 = newGame({ factions: ['forge', 'forge'] });
  const [sx, sy] = spot(g2, 0, 'f_supply');
  const hab = building(g2, 'f_supply', 0, sx, sy, true);
  assert.equal(g2.players[0].supplyCap, TYPES.f_hub.provides + TYPES.f_supply.provides);
  _test.kill(g2, hab, 1);
  run(g2, 20);
  assert.equal(g2.players[0].supplyCap, TYPES.f_hub.provides);
});

test('training costs money and supply up front, and units appear after their build time', () => {
  const g = newGame({ factions: ['thorn', 'forge'] });
  const pl = g.players[0];
  const h = hub(g, 0);
  pl.ore = 40;
  applyCommand(g, 0, { t: 'train', ids: [h.id], type: 't_worker' });
  assert.equal(h.queue.length, 0, 'not enough ore');
  assert.ok(evOf(g, 'err').some((e) => e.msg === 'Not enough ore'));
  pl.ore = 50;
  applyCommand(g, 0, { t: 'train', ids: [h.id], type: 't_worker' });
  assert.equal(pl.ore, 0);
  assert.equal(pl.supply, 9);
  const t0 = g.tick;
  const ev = collect(g, TYPES.t_worker.time + 1, 'trained');
  assert.equal(ev.length, 1);
  assert.equal(ev[0].tick - t0, TYPES.t_worker.time);
  const u = g.byId.get(ev[0].id);
  assert.ok(walkTile(g.P, Math.floor(u.x / TILE), Math.floor(u.y / TILE)), 'spawned on a free tile');
  run(g, 20);
  assert.equal(pl.supply, 9);
  // a structure destroyed with a queue refunds the queued supply
  pl.ore = 500;
  applyCommand(g, 0, { t: 'train', ids: [h.id], type: 't_worker' });
  applyCommand(g, 0, { t: 'train', ids: [h.id], type: 't_worker' });
  assert.equal(pl.supply, 11);
  const [sx, sy] = spot(g, 0, 't_supply');
  building(g, 't_supply', 0, sx, sy, true); // keep a structure so the game goes on
  _test.kill(g, h, 1);
  assert.equal(pl.supply, 9);
});

test('Forge repair restores structures and machines for a little ore; others cannot repair', () => {
  const g = newGame({ factions: ['forge', 'thorn'] });
  const pl = g.players[0];
  const [w] = idleWorker(g, 0);
  const h = hub(g, 0);
  h.hp = 1000;
  pl.ore = 100;
  applyCommand(g, 0, { t: 'repair', ids: [w.id], target: h.id });
  assert.equal(w.orders[0].k, 'repair');
  run(g, 400);
  assert.ok(h.hp > 1000);
  assert.ok(pl.ore < 100);
  // fully repaired: order ends
  h.hp = TYPES.f_hub.hp - 3;
  applyCommand(g, 0, { t: 'repair', ids: [w.id], target: h.id });
  run(g, 200);
  assert.equal(h.hp, TYPES.f_hub.hp);
  assert.equal(w.orders.length, 0);
  // bio units can't be repaired; mech can
  const rifle = unit(g, 'f_rifle', 0, Math.floor(w.x / TILE), Math.floor(w.y / TILE));
  rifle.hp = 10;
  applyCommand(g, 0, { t: 'repair', ids: [w.id], target: rifle.id });
  assert.equal(w.orders.length, 0);
  const walker = unit(g, 'f_walker', 0, Math.floor(w.x / TILE) + 1, Math.floor(w.y / TILE));
  walker.hp = 100;
  applyCommand(g, 0, { t: 'stop', ids: [walker.id, rifle.id] });
  applyCommand(g, 0, { t: 'hold', ids: [walker.id] });
  applyCommand(g, 0, { t: 'repair', ids: [w.id], target: walker.id });
  assert.equal(w.orders[0].k, 'repair');
  run(g, 100);
  assert.ok(walker.hp > 100);
  // Thornkin workers have no repair
  const g2 = newGame({ factions: ['thorn', 'forge'] });
  const h2 = hub(g2, 0);
  h2.hp = 100;
  const [t] = idleWorker(g2, 0);
  applyCommand(g2, 0, { t: 'repair', ids: [t.id], target: h2.id });
  assert.equal(t.orders.length, 0);
});
