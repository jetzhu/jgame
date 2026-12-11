import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCommand, step, TYPES, _test } from '../src/sim/game.js';
import { walkTile } from '../src/sim/path.js';
import { RESOURCE, START_ORE, START_WORKERS } from '../src/sim/data.js';
import { newGame, run, unit, building, ofType, units, hub, collect } from './sim-helpers.js';

const mainBase = (g, seat) => {
  const h = hub(g, seat);
  return g.map.bases.find((b) => b.x - 2 === h.tx && b.y - 2 === h.ty);
};
const ventAt = (g, v) => g.ents.find((e) => e.t === 'vent' && e.tx === v.x && e.ty === v.y);

test('workers gather and deliver ore at a sane rate; never two miners on one node', () => {
  for (const faction of ['forge', 'thorn', 'lumen']) {
    const g = newGame({ factions: [faction, 'forge'] });
    const pl = g.players[0];
    let maxOnNode = 0;
    const check = () => {
      const on = new Map();
      for (const w of units(g, 0)) {
        const o = w.orders[0];
        if (o && o.k === 'gather' && o.ph === 1) on.set(o.target, (on.get(o.target) || 0) + 1);
      }
      for (const n of on.values()) maxOnNode = Math.max(maxOnNode, n);
    };
    for (let i = 0; i < 600; i++) { step(g); check(); }
    const ore0 = pl.stats.ore;
    for (let i = 0; i < 1200; i++) { step(g); check(); }
    const perWorkerMin = (pl.stats.ore - ore0) / START_WORKERS;
    assert.ok(perWorkerMin >= 40 && perWorkerMin <= 120, `${faction}: ${perWorkerMin} ore per worker per minute`);
    assert.equal(pl.ore, START_ORE + pl.stats.ore, 'every delivered unit of ore is credited');
    assert.equal(pl.stats.flux, 0);
    assert.equal(maxOnNode, 1, 'one miner per ore node');
    for (const w of units(g, 0)) assert.equal(w.orders[0] && w.orders[0].k, 'gather', 'workers keep gathering');
    // the mined amount left the nodes
    const left = ofType(g, 'ore').filter((o) => Math.abs(o.x - hub(g, 0).x) < 12 * 256 && Math.abs(o.y - hub(g, 0).y) < 12 * 256).reduce((s, o) => s + o.amount, 0);
    const base = mainBase(g, 0);
    const total = base.ore.reduce((s, o) => s + o.amount, 0);
    const carried = units(g, 0).reduce((s, w) => s + w.carry, 0);
    assert.equal(total - left, pl.stats.ore + carried);
  }
});

test('extractor: flux is pumped one worker at a time and carried to the hub', () => {
  const g = newGame({ factions: ['lumen', 'forge'] });
  const pl = g.players[0];
  const v = mainBase(g, 0).vents[0];
  const ext = building(g, 'l_extract', 0, v.x, v.y);
  const vent = ventAt(g, v);
  assert.equal(ext.link, vent.id);
  assert.equal(vent.link, ext.id);
  const ws = units(g, 0).slice(0, 3);
  applyCommand(g, 0, { t: 'gather', ids: ws.map((w) => w.id), target: ext.id });
  for (const w of ws) assert.equal(w.orders[0].target, ext.id);
  let maxInside = 0, sawInside = false;
  for (let i = 0; i < 1200; i++) {
    step(g);
    const inside = ws.filter((w) => w.inside).length;
    maxInside = Math.max(maxInside, inside);
    if (inside) sawInside = true;
  }
  assert.ok(sawInside);
  assert.equal(maxInside, 1, 'only one worker inside the extractor at a time');
  assert.ok(pl.stats.flux >= 40, `flux gathered ${pl.stats.flux}`);
  assert.equal(pl.flux, pl.stats.flux);
  const carried = ws.reduce((s, w) => s + (w.carryKind === 2 ? w.carry : 0), 0);
  assert.equal(RESOURCE.ventAmount - vent.amount, pl.stats.flux + carried);
  // gathering an enemy's extractor or a bare vent is refused
  const g2 = newGame({ factions: ['forge', 'forge'] });
  const v2 = mainBase(g2, 0).vents[0];
  const e2 = building(g2, 'f_extract', 0, v2.x, v2.y);
  const enemyW = units(g2, 1)[0];
  applyCommand(g2, 1, { t: 'gather', ids: [enemyW.id], target: e2.id, q: false });
  assert.notEqual(enemyW.orders[0].target, e2.id);
  const w0 = units(g2, 0)[0];
  const bare = mainBase(g2, 0).vents[1];
  applyCommand(g2, 0, { t: 'gather', ids: [w0.id], target: ventAt(g2, bare).id });
  assert.notEqual(w0.orders[0].target, ventAt(g2, bare).id, 'a bare vent cannot be gathered');
});

test('a click on a vent covered by an extractor means the extractor (gather, smart, enemy attack)', () => {
  const g = newGame({ factions: ['forge', 'thorn'] });
  const v = mainBase(g, 0).vents[0];
  const ext = building(g, 'f_extract', 0, v.x, v.y);
  const vent = ventAt(g, v);
  const [a, b] = units(g, 0);
  applyCommand(g, 0, { t: 'gather', ids: [a.id], target: vent.id });
  assert.deepEqual([a.orders[0].k, a.orders[0].target], ['gather', ext.id]);
  applyCommand(g, 0, { t: 'smart', ids: [b.id], x: vent.x, y: vent.y, target: vent.id });
  assert.deepEqual([b.orders[0].k, b.orders[0].target], ['gather', ext.id]);
  const flux0 = g.players[0].stats.flux;
  for (let i = 0; i < 1200; i++) step(g);
  assert.ok(g.players[0].stats.flux > flux0, 'engineers ordered onto the vent pump flux');
  // an enemy right-clicking the same spot attacks the extractor
  const foe = unit(g, 't_skitter', 1, v.x + 4, v.y);
  applyCommand(g, 1, { t: 'smart', ids: [foe.id], x: vent.x, y: vent.y, target: vent.id });
  assert.deepEqual([foe.orders[0].k, foe.orders[0].target], ['attack', ext.id]);
});

test('an extractor destroyed with a worker inside releases the worker', () => {
  const g = newGame({ factions: ['forge', 'forge'] });
  const v = mainBase(g, 0).vents[0];
  const ext = building(g, 'f_extract', 0, v.x, v.y);
  const vent = ventAt(g, v);
  const w = units(g, 0)[0];
  applyCommand(g, 0, { t: 'gather', ids: [w.id], target: ext.id });
  run(g, 600, () => w.inside);
  assert.ok(w.inside);
  _test.kill(g, ext, 1);
  assert.equal(vent.link, 0, 'vent is free again');
  run(g, 3);
  assert.equal(w.inside, false);
  assert.ok(!w.dead);
  assert.ok(walkTile(g.P, Math.floor(w.x / 256), Math.floor(w.y / 256)));
  run(g, 200);
  assert.ok(!w.orders.length || w.orders[0].k !== 'gather' || g.byId.get(w.orders[0].target).t === 'ore');
});

test('a depleted node frees its tile and its miner moves on to another node', () => {
  const g = newGame({ factions: ['forge', 'forge'] });
  const pl = g.players[0];
  const ws = units(g, 0);
  const w = ws[0];
  applyCommand(g, 0, { t: 'stop', ids: ws.slice(1).map((x) => x.id) });
  const node = g.byId.get(w.orders[0].target);
  node.amount = RESOURCE.oreCarry + 2; // two trips
  const ver = g.P.ver;
  const evs = collect(g, 900, 'depleted');
  assert.equal(evs.length, 1);
  assert.equal(evs[0].id, node.id);
  assert.ok(node.dead);
  assert.ok(!g.byId.has(node.id), 'removed from the entity index');
  assert.ok(walkTile(g.P, node.tx, node.ty), 'tile freed');
  assert.ok(g.P.ver > ver, 'grid version bumped so fields are rebuilt');
  const o = w.orders[0];
  assert.equal(o && o.k, 'gather');
  assert.notEqual(o.target, node.id);
  assert.equal(g.byId.get(o.target).t, 'ore');
  const before = pl.stats.ore;
  assert.ok(before >= RESOURCE.oreCarry + 2);
  run(g, 600);
  assert.ok(pl.stats.ore > before, 'keeps mining the next node');
});

test('return order delivers cargo and resumes gathering the last node', () => {
  const g = newGame({ factions: ['thorn', 'forge'] });
  const pl = g.players[0];
  const w = units(g, 0)[0];
  run(g, 400, () => w.carry > 0);
  assert.ok(w.carry > 0);
  const node = w.lastNode;
  applyCommand(g, 0, { t: 'move', ids: [w.id], x: w.x + 1024, y: w.y });
  run(g, 10);
  const ore = pl.ore, c = w.carry;
  assert.ok(c > 0, 'cargo kept while moving');
  applyCommand(g, 0, { t: 'return', ids: [w.id] });
  assert.equal(w.orders[0].k, 'return');
  run(g, 300, () => w.carry === 0);
  assert.equal(w.carry, 0);
  assert.equal(pl.ore - ore >= c, true);
  run(g, 1);
  assert.equal(w.orders[0].k, 'gather');
  assert.equal(w.orders[0].target, node);
  // return without cargo is ignored
  const w2 = units(g, 0)[1];
  applyCommand(g, 0, { t: 'stop', ids: [w2.id] });
  w2.carry = 0;
  applyCommand(g, 0, { t: 'return', ids: [w2.id] });
  assert.equal(w2.orders.length, 0);
});

test('smart click: ore -> gather, own drop-off with cargo -> return', () => {
  const g = newGame({ factions: ['forge', 'forge'] });
  const w = units(g, 0)[0];
  const node = ofType(g, 'ore').find((o) => o.id !== w.orders[0].target && Math.abs(o.x - w.x) < 4000);
  applyCommand(g, 0, { t: 'smart', ids: [w.id], x: node.x, y: node.y, target: node.id });
  assert.deepEqual([w.orders[0].k, w.orders[0].target], ['gather', node.id]);
  w.carry = 5; w.carryKind = 1;
  const h = hub(g, 0);
  applyCommand(g, 0, { t: 'smart', ids: [w.id], x: h.x, y: h.y, target: h.id });
  assert.equal(w.orders[0].k, 'return');
});

test('rally: a new worker rallied to ore gathers it; without a rally it auto-gathers; rally point = move', () => {
  const g = newGame({ factions: ['forge', 'forge'] });
  const pl = g.players[0];
  pl.ore = 1000;
  const h = hub(g, 0);
  const node = ofType(g, 'ore').filter((o) => Math.abs(o.x - h.x) < 3000 && Math.abs(o.y - h.y) < 3000).pop();
  applyCommand(g, 0, { t: 'rally', ids: [h.id], x: node.x, y: node.y, target: node.id });
  assert.equal(h.rally.target, node.id);
  applyCommand(g, 0, { t: 'train', ids: [h.id], type: 'f_worker' });
  const evs = collect(g, TYPES.f_worker.time + 2, 'trained');
  assert.equal(evs.length, 1);
  const nw = g.byId.get(evs[0].id);
  assert.deepEqual([nw.orders[0].k, nw.orders[0].target], ['gather', node.id]);
  // rally to a point
  applyCommand(g, 0, { t: 'rally', ids: [h.id], x: h.x + 2048, y: h.y + 2048 });
  applyCommand(g, 0, { t: 'train', ids: [h.id], type: 'f_worker' });
  const e2 = collect(g, TYPES.f_worker.time + 2, 'trained');
  const w2 = g.byId.get(e2[0].id);
  assert.deepEqual([w2.orders[0].k, w2.orders[0].x, w2.orders[0].y], ['move', h.x + 2048, h.y + 2048]);
  // no rally: auto gather
  h.rally = null;
  applyCommand(g, 0, { t: 'train', ids: [h.id], type: 'f_worker' });
  const e3 = collect(g, TYPES.f_worker.time + 2, 'trained');
  assert.equal(g.byId.get(e3[0].id).orders[0].k, 'gather');
  assert.equal(pl.stats.unitsBuilt, 3);
});
