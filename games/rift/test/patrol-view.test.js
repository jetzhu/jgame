// Patrol and Guard on screen (docs/AUTOMATION.md 2.6, TOUCH.md 3.3, 4.3): the status lines, the glyphs, the hold card's
// Stop patrol button and the touch mode bar, without a DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyCommand, step, TYPES } from '../src/sim/game.js';
import { TILE, TPS } from '../src/sim/math.js';
import { autoStatus, autoGlyph, autoOrder, drawRoutes } from '../src/client/routes.js';
import { holdActions, tapHint, patrolPoint } from '../src/client/picking.js';
import { newGame, run, unit, building, arena, clearUnits } from './sim-helpers.js';

const at = (t) => t * TILE + TILE / 2;
function lab(factions = ['forge', 'thorn'], teams = null) {
  const g = newGame({ map: 'winds', factions, teams });
  for (let s = 0; s < g.players.length; s++) clearUnits(g, s);
  const a = arena(g, 16, 16);
  return { g, X: a.tx + 2, Y: a.ty + 8 };
}

test('status lines: walking, fighting, returning, waiting, skipped, repairing, repair paused, guarding', () => {
  const { g, X, Y } = lab();
  const r = unit(g, 'f_rifle', 0, X, Y);
  assert.equal(autoStatus(g, r), null, 'no patrol, no line');
  applyCommand(g, 0, { t: 'patrol', ids: [r.id], x: at(X + 8), y: at(Y), q: true });
  applyCommand(g, 0, { t: 'patrol', ids: [r.id], x: at(X + 8), y: at(Y + 5), add: 1 });
  applyCommand(g, 0, { t: 'patrol', ids: [r.id], x: at(X + 3), y: at(Y + 6), add: 1 });
  applyCommand(g, 0, { t: 'patrol', ids: [r.id], x: at(X + 1), y: at(Y + 3), add: 1 });
  run(g, 2);
  assert.equal(autoStatus(g, r), 'Patrol · 5 points · walking');
  assert.equal(autoGlyph(r), 'patrol');
  const o = r.orders[0];
  o.s = 2; assert.equal(autoStatus(g, r), 'Patrol · 5 points · returning');
  o.s = 3; assert.equal(autoStatus(g, r), 'Patrol · 5 points · waiting for group');
  o.s = 0; o.sk = 3; o.su = g.tick + 10; assert.equal(autoStatus(g, r), 'Patrol · 5 points · point 3 unreachable, skipped');
  o.sk = 0;
  r.lastHit = g.tick; assert.equal(autoStatus(g, r), 'Patrol · 5 points · under fire, cannot reach attacker');
  const sk = unit(g, 't_skitter', 1, X + 3, Y);
  r.target = sk.id; o.s = 1; assert.equal(autoStatus(g, r), 'Patrol · 5 points · fighting Skitter');
  // an Engineer: repairing, and the ore floor
  const e = unit(g, 'f_worker', 0, X, Y + 2);
  const tur = building(g, 'f_turret', 0, X + 2, Y + 3);
  tur.hp = 100;
  g.players[0].ore = 1000;
  applyCommand(g, 0, { t: 'patrol', ids: [e.id], x: at(X + 6), y: at(Y + 2) });
  run(g, 3 * TPS, () => e.orders[0].k === 'repair');
  assert.equal(autoStatus(g, e), 'Patrol · 2 points · repairing Gun Turret');
  assert.equal(autoGlyph(e), 'patrol', 'still a patroller while it repairs');
  e.orders.shift();
  e.orders[0].rp = g.tick;
  g.players[0].ore = 40;
  assert.equal(autoStatus(g, e), 'Patrol · 2 points · repair paused: ore below 100');
  const b = unit(g, 'f_worker', 0, X, Y + 9);
  applyCommand(g, 0, { t: 'build', ids: [b.id], type: 'f_hub', tx: X + 9, ty: Y - 6 });
  if (b.orders.length) assert.equal(autoStatus(g, e), `Patrol · 2 points · repair paused: saving ${TYPES.f_hub.cost.ore} ore for your Command Yard`);
  // guard
  const wk = unit(g, 'f_walker', 0, X + 4, Y + 8);
  const gd = unit(g, 'f_rifle', 0, X + 4, Y + 10);
  applyCommand(g, 0, { t: 'guard', ids: [gd.id], target: wk.id });
  run(g, 2);
  assert.match(autoStatus(g, gd), /^Guarding Walker · (holding|following)$/);
  assert.equal(autoGlyph(gd), 'guard');
});

test('an Engineer guarding an allied unit says it cannot repair allies; status lines are for the owner and allies only', () => {
  const { g, X, Y } = lab(['forge', 'thorn', 'forge'], [0, 1, 0]);
  const ally = unit(g, 'f_walker', 2, X + 3, Y);
  const e = unit(g, 'f_worker', 0, X, Y);
  applyCommand(g, 0, { t: 'guard', ids: [e.id], target: ally.id });
  run(g, 2);
  assert.equal(autoStatus(g, e), 'Guarding Walker (ally) · cannot repair allies');
  assert.ok(autoOrder(e));
});

test('hold card: Stop patrol for an own unit on Patrol or Guard; the touch mode bar names Patrol', () => {
  const sel = { units: true, workers: false, combat: true, structures: false, any: true };
  assert.deepEqual(holdActions(sel, { kind: 'unit', rel: 'own', patrol: true }), ['select', 'selectType', 'stopPatrol']);
  assert.deepEqual(holdActions(sel, { kind: 'unit', rel: 'own' }), ['select', 'selectType']);
  assert.deepEqual(holdActions({ ...sel, workers: true }, { kind: 'unit', rel: 'own', patrol: true }), ['select', 'stopPatrol']);
  assert.equal(tapHint(sel, { mode: 'patrol' }), 'Patrol: tap points · first tap on a friendly guards it');
});

test('drawRoutes: selected patrollers draw their route, guards their tether, Alt every own route; never an enemy route', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const a = unit(g, 'f_rifle', 0, X, Y), b = unit(g, 'f_rifle', 0, X, Y + 2), c = unit(g, 'f_rifle', 0, X, Y + 4);
  const foe = unit(g, 'f_rifle', 1, X + 9, Y + 9);
  applyCommand(g, 0, { t: 'patrol', ids: [a.id], x: at(X + 6), y: at(Y) });
  applyCommand(g, 0, { t: 'patrol', ids: [b.id], x: at(X + 6), y: at(Y + 2) });
  applyCommand(g, 0, { t: 'guard', ids: [c.id], target: a.id });
  applyCommand(g, 1, { t: 'patrol', ids: [foe.id], x: at(X + 2), y: at(Y + 9) });
  step(g);
  const calls = [];
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : (...args) => calls.push(k)), set: (o, k, v) => { o[k] = v; return true; } });
  const S = (x) => x / 8, Sy = (y) => y / 8;
  const view = (sel, all) => ({ seat: 0, sel: new Set(sel), allies: new Set([0]), all, nums: true, dpr: 1, now: 0 });
  assert.deepEqual(drawRoutes(ctx, g, view([a.id], false), S, Sy), { routes: 1, tethers: 0 });
  assert.deepEqual(drawRoutes(ctx, g, view([c.id], false), S, Sy), { routes: 0, tethers: 1 });
  assert.deepEqual(drawRoutes(ctx, g, view([], true), S, Sy), { routes: 2, tethers: 1 }, 'Alt: every own route and tether');
  assert.deepEqual(drawRoutes(ctx, g, view([foe.id], false), S, Sy), { routes: 0, tethers: 0 }, 'an enemy route stays hidden');
  assert.ok(!calls.includes('setLineDash'), 'no setLineDash per frame');
});

test('drawRoutes draws only what is on screen: a route off the view costs nothing, a long leg dashes only its visible part', () => {
  const g = createGame({ seed: 1, map: 'saltire', players: [{ faction: 'forge', team: 0 }, { faction: 'forge', team: 1 }] });
  const h = g.ents.find((e) => e.owner === 0 && e.orders);
  // a 4-point loop round the whole map (8 points max, so 4 long legs)
  const W = g.map.w, H = g.map.h;
  h.x = at(10); h.y = at(10); // the route starts where the unit stands
  const P = [[W - 10, 10], [W - 10, H - 10], [10, H - 10]];
  applyCommand(g, 0, { t: 'patrol', ids: [h.id], x: at(P[0][0]), y: at(P[0][1]) });
  for (const p of P.slice(1)) applyCommand(g, 0, { t: 'patrol', ids: [h.id], x: at(p[0]), y: at(p[1]), add: 1 });
  let ops = 0;
  const ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : k === 'moveTo' || k === 'lineTo' ? () => { ops++; } : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  const z = 48 / TILE; // near zoom: the map is 7,680 px wide
  const view = (w, h2) => ({ seat: 0, sel: new Set([h.id]), allies: new Set([0]), all: false, nums: false, dpr: 1, now: 0, w, h: h2 });
  // the whole route, no view given: thousands of dash segments
  ops = 0;
  drawRoutes(ctx, g, view(0, 0), (x) => x * z, (y) => y * z);
  const all = ops;
  assert.ok(all > 5000, `everything: ${all}`);
  // a 1400 x 850 view inside the loop, away from every leg: no dash drawn
  ops = 0;
  drawRoutes(ctx, g, view(1400, 850), (x) => x * z - 2000, (y) => y * z - 1500);
  assert.equal(ops, 0);
  // a view wholly outside the route's box: the route is skipped at once
  assert.deepEqual(drawRoutes(ctx, g, view(1400, 850), (x) => x * z - 7700, (y) => y * z - 1500), { routes: 0, tethers: 0 });
  assert.equal(ops, 0);
  // the view over the west leg: only its visible part (about 850 px of dashes, 12 px a period, two passes)
  ops = 0;
  assert.deepEqual(drawRoutes(ctx, g, view(1400, 850), (x) => x * z, (y) => y * z - 1500), { routes: 1, tethers: 0 });
  assert.ok(ops > 0 && ops < 600, `visible part only: ${ops}`);
});

test('Patrol mode points (AUTOMATION.md 2.1, 2.4, 6): only the first point without Queue guards a friendly; the first point always starts a route; later points are ground, up to 8', () => {
  assert.equal(patrolPoint(0, false, true), 'guard', 'first point on a friendly, Queue off: Guard');
  assert.equal(patrolPoint(0, false, false), 'new', 'first point on ground: a new route');
  assert.equal(patrolPoint(0, true, true), 'new', 'Queue on (Shift or the sticky touch Queue): a friendly is a ground point');
  assert.equal(patrolPoint(0, true, false), 'new');
  for (let n = 2; n < 8; n++) {
    assert.equal(patrolPoint(n, true, true), 'add', `point ${n + 1} on a friendly is still ground`);
    assert.equal(patrolPoint(n, false, false), 'add');
  }
  assert.equal(patrolPoint(8, true, false), 'full', 'a ninth point is refused');
});
