// Patrol and Guard (docs/AUTOMATION.md 2, 8.1, 8.5; automation phase A1): the commands and their validation, the
// group route records, the leash rules, Engineer repair on patrol and guard, the point budget and hash safety.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyCommand, step, hashGame, TYPES, _test } from '../src/sim/game.js';
import { pointBudget, PATROL, ROUTE_MAX, repairFloor } from '../src/sim/auto.js';
import { TILE, TPS, isqrt, dist2 } from '../src/sim/math.js';
import { walkTile, setRect } from '../src/sim/path.js';
import { newGame, run, unit, building, arena, clearUnits, snapshot, units } from './sim-helpers.js';

const at = (t) => t * TILE + TILE / 2;
const tileOf = (v) => Math.floor(v / TILE);
const dist = (a, x, y) => isqrt(dist2(a.x, a.y, x, y));
const errs = (g) => g.events.filter((e) => e.k === 'err').map((e) => e.msg);
/** an arena game (winds, 4 seats) with the start units gone */
function lab(factions = ['forge', 'thorn'], teams = null) {
  const g = newGame({ map: 'winds', factions, teams });
  for (let s = 0; s < g.players.length; s++) clearUnits(g, s);
  const a = arena(g, 16, 16);
  return { g, a, X: a.tx + 2, Y: a.ty + 8 };
}
const route = (g, seat, e) => g.players[seat].routes[e.orders.find((o) => o.k === 'patrol').gid];

test('patrol: a new route from the group centre to the point, snapped to walkable tile centres, shared by the group', () => {
  const { g, X, Y } = lab();
  const a = unit(g, 'f_rifle', 0, X, Y), b = unit(g, 'f_rifle', 0, X, Y + 2);
  const foe = unit(g, 't_skitter', 1, X + 12, Y + 12);
  applyCommand(g, 0, { t: 'patrol', ids: [a.id, b.id, foe.id], x: at(X + 10) + 37, y: at(Y + 1) - 50 });
  assert.equal(a.orders.length, 1);
  assert.equal(a.orders[0].k, 'patrol');
  assert.equal(a.orders[0].gid, b.orders[0].gid, 'one route record for the group');
  assert.equal(foe.orders.length, 0, 'only own units');
  const R = route(g, 0, a);
  assert.deepEqual(R.pts, [[at(X), at(Y + 1)], [at(X + 10), at(Y + 1)]]);
  assert.equal(R.i, 1);
  assert.equal(R.n, 2);
  // a point on rock goes to the nearest walkable tile
  let rx = -1, ry = -1;
  for (let y = 2; y < g.map.h - 2 && rx < 0; y++) for (let x = 2; x < g.map.w - 2; x++) if (!walkTile(g.P, x, y)) { rx = x; ry = y; break; }
  applyCommand(g, 0, { t: 'patrol', ids: [a.id], x: at(rx), y: at(ry) });
  const p = route(g, 0, a).pts.at(-1);
  assert.ok(walkTile(g.P, tileOf(p[0]), tileOf(p[1])), 'the point is walkable');
  assert.equal(p[0] % TILE, TILE / 2);
  // bad input changes nothing
  const before = snapshot(g);
  for (const c of [{ t: 'patrol', ids: [a.id] }, { t: 'patrol', ids: [a.id], x: 'a', y: 3 }, { t: 'patrol', ids: [], x: 300, y: 300 }, { t: 'patrol', ids: [foe.id], x: 300, y: 300 }]) applyCommand(g, 0, c);
  assert.equal(snapshot(g), before);
});

test('patrol: the first point always starts a new route; following points (add) extend it, up to 8, always ground', () => {
  const { g, X, Y } = lab();
  const a = unit(g, 'f_rifle', 0, X, Y);
  const hab = building(g, 'f_supply', 0, X + 4, Y + 4);
  applyCommand(g, 0, { t: 'patrol', ids: [a.id], x: at(X + 6), y: at(Y), q: true });
  const g1 = a.orders[0].gid;
  for (let k = 1; k <= 7; k++) applyCommand(g, 0, { t: 'patrol', ids: [a.id], x: at(X + 6), y: at(Y + k), add: 1 });
  const R = route(g, 0, a);
  assert.equal(R.pts.length, ROUTE_MAX);
  g.events = [];
  applyCommand(g, 0, { t: 'patrol', ids: [a.id], x: at(X + 1), y: at(Y + 12), add: 1 });
  assert.equal(R.pts.length, ROUTE_MAX, 'at most 8 points');
  assert.deepEqual(errs(g), ['A patrol route has at most 8 points']);
  // a new first point, even with Queue, starts a new route (and replaces the old patrol: an endless order)
  applyCommand(g, 0, { t: 'patrol', ids: [a.id], x: hab.x, y: hab.y, q: true });
  assert.equal(a.orders.length, 1);
  assert.notEqual(a.orders[0].gid, g1);
  assert.equal(route(g, 0, a).pts.length, 2, 'a point on a friendly structure is a ground point (the nearest walkable tile)');
});

test('patrol: Queue appends after finite orders and replaces a trailing endless one; without Queue it replaces', () => {
  const { g, X, Y } = lab();
  const a = unit(g, 'f_rifle', 0, X, Y);
  const w = unit(g, 'f_worker', 0, X, Y + 3);
  applyCommand(g, 0, { t: 'move', ids: [a.id], x: at(X + 3), y: at(Y) });
  applyCommand(g, 0, { t: 'patrol', ids: [a.id], x: at(X + 8), y: at(Y), q: true });
  assert.deepEqual(a.orders.map((o) => o.k), ['move', 'patrol'], 'move there, then patrol');
  applyCommand(g, 0, { t: 'hold', ids: [a.id] });
  applyCommand(g, 0, { t: 'patrol', ids: [a.id], x: at(X + 8), y: at(Y), q: true });
  assert.deepEqual(a.orders.map((o) => o.k), ['patrol'], 'a queued patrol replaces Hold');
  applyCommand(g, 0, { t: 'move', ids: [a.id], x: at(X + 3), y: at(Y), q: true });
  applyCommand(g, 0, { t: 'move', ids: [a.id], x: at(X + 4), y: at(Y) });
  assert.deepEqual(a.orders.map((o) => o.k), ['move'], 'an order without Queue replaces the patrol');
  // a gathering worker: the patrol replaces the gather (never waits behind it forever)
  const ore = g.ents.find((e) => e.t === 'ore');
  applyCommand(g, 0, { t: 'gather', ids: [w.id], target: ore.id });
  applyCommand(g, 0, { t: 'move', ids: [w.id], x: at(X + 2), y: at(Y + 3), q: true });
  applyCommand(g, 0, { t: 'gather', ids: [w.id], target: ore.id, q: true });
  applyCommand(g, 0, { t: 'patrol', ids: [w.id], x: at(X + 8), y: at(Y + 3), q: true });
  assert.deepEqual(w.orders.map((o) => o.k), ['gather', 'move', 'patrol']);
});

test('patrol: 2 points go back and forth, 3 loop; a queued order runs after the current leg', () => {
  const { g, X, Y } = lab();
  const a = unit(g, 'f_rifle', 0, X, Y);
  applyCommand(g, 0, { t: 'patrol', ids: [a.id], x: at(X + 8), y: at(Y), q: true });
  applyCommand(g, 0, { t: 'patrol', ids: [a.id], x: at(X + 8), y: at(Y + 6), add: 1 });
  const R = route(g, 0, a);
  const seen = [];
  run(g, 60 * TPS, () => { if (seen.at(-1) !== R.i) seen.push(R.i); return seen.length >= 8; });
  assert.deepEqual(seen.slice(0, 7), [1, 2, 0, 1, 2, 0, 1], 'A, B, C, A...');
  // two points: back and forth
  const b = unit(g, 'f_rifle', 0, X, Y + 10);
  applyCommand(g, 0, { t: 'patrol', ids: [b.id], x: at(X + 7), y: at(Y + 10) });
  const R2 = route(g, 0, b);
  const s2 = [];
  run(g, 40 * TPS, () => { if (s2.at(-1) !== R2.i) s2.push(R2.i); return s2.length >= 5; });
  assert.deepEqual(s2, [1, 0, 1, 0, 1]);
  // a queued move behind the patrol: the patrol ends at the next point, then the move runs
  const leg = R2.i;
  applyCommand(g, 0, { t: 'move', ids: [b.id], x: at(X + 3), y: at(Y + 14), q: true });
  assert.equal(b.orders.length, 2);
  run(g, 20 * TPS, () => b.orders[0].k !== 'patrol');
  assert.equal(b.orders[0].k, 'move');
  assert.notEqual(R2.i, leg, 'it walked to the end of its leg first');
  const p = R2.pts[leg];
  assert.ok(dist(b, p[0], p[1]) <= PATROL.arrive + TILE, 'at the point of that leg');
});

test('patrol: a group keeps one leg index over 10 laps and stays together', () => {
  const { g, X, Y } = lab();
  const us = [0, 1, 2, 3].map((k) => unit(g, k < 2 ? 'f_rifle' : 'f_gren', 0, X + (k % 2), Y + (k >> 1)));
  applyCommand(g, 0, { t: 'patrol', ids: us.map((e) => e.id), x: at(X + 10), y: at(Y), q: true });
  applyCommand(g, 0, { t: 'patrol', ids: us.map((e) => e.id), x: at(X + 10), y: at(Y + 8), add: 1 });
  const R = route(g, 0, us[0]);
  let laps = 0, last = R.i, spread = 0;
  run(g, 400 * TPS, (gg) => {
    if (R.i !== last) { if (R.i === 0) laps++; last = R.i; }
    if (gg.tick % 20 === 0) {
      for (const e of us) assert.equal(e.orders[0].gid, us[0].orders[0].gid);
      for (const e of us) for (const f of us) spread = Math.max(spread, dist(e, f.x, f.y));
    }
    return laps >= 10;
  });
  assert.equal(laps, 10);
  run(g, 1); // members before the one that arrived see the new leg on their next tick
  for (const e of us) assert.equal(e.orders[0].li, R.i, 'every member walks the group leg');
  assert.ok(spread < 4 * TILE, `the group stays together (spread ${(spread / TILE).toFixed(1)} tiles)`);
});

test('patrol: add copies a shared route for the units named (copy on write); unused routes are dropped', () => {
  const { g, X, Y } = lab();
  const a = unit(g, 'f_rifle', 0, X, Y), b = unit(g, 'f_rifle', 0, X, Y + 1);
  applyCommand(g, 0, { t: 'patrol', ids: [a.id, b.id], x: at(X + 8), y: at(Y), q: true });
  const gid = a.orders[0].gid;
  applyCommand(g, 0, { t: 'patrol', ids: [a.id], x: at(X + 8), y: at(Y + 6), add: 1 });
  assert.notEqual(a.orders[0].gid, gid);
  assert.equal(b.orders[0].gid, gid, 'b keeps the old route');
  assert.equal(g.players[0].routes[gid].pts.length, 2);
  assert.equal(route(g, 0, a).pts.length, 3);
  applyCommand(g, 0, { t: 'stop', ids: [a.id, b.id] });
  run(g, 21);
  assert.equal(g.players[0].routes, undefined, 'no unit uses a route: the records go');
});

test('patrol: the per-player point budget (2.7) refuses a route over it; points on used tiles are free', () => {
  const { g, X, Y } = lab();
  assert.equal(pointBudget(g), Math.min(16, Math.max(6, Math.floor(g.P.cacheMax / (2 * g.players.length)))));
  assert.equal(pointBudget(newGame({ map: 'duel' })), 12, 'a 2-player map of 64 squared: 12');
  const big = createGame({ seed: 1, map: 'saltire', players: Array.from({ length: 8 }, (_, i) => ({ faction: 'forge', team: i })) });
  assert.equal(pointBudget(big), 10, 'an 8-player map larger than 128 squared: 10');
  assert.equal(pointBudget(g), 12);
  const us = [0, 1, 2, 3].map((k) => unit(g, 'f_rifle', 0, X + 3 * k, Y));
  // a route of 8 distinct points: its start (the unit's tile) and 7 more
  applyCommand(g, 0, { t: 'patrol', ids: [us[0].id], x: at(X), y: at(Y + 1), q: true });
  for (let k = 2; k <= 7; k++) applyCommand(g, 0, { t: 'patrol', ids: [us[0].id], x: at(X), y: at(Y + k), add: 1 });
  assert.equal(route(g, 0, us[0]).pts.length, 8);
  applyCommand(g, 0, { t: 'patrol', ids: [us[1].id], x: at(X + 3), y: at(Y + 6) }); // 10
  applyCommand(g, 0, { t: 'patrol', ids: [us[2].id], x: at(X + 6), y: at(Y + 6) }); // 12
  g.events = [];
  applyCommand(g, 0, { t: 'patrol', ids: [us[3].id], x: at(X + 9), y: at(Y + 6) });
  assert.deepEqual(errs(g), ['Too many patrol points (12/12): end a patrol first']);
  assert.equal(us[3].orders.length, 0, 'refused: no order');
  // a route over tiles already in use is free: from us[1]'s start to us[0]'s second point
  applyCommand(g, 0, { t: 'move', ids: [us[3].id], x: at(X + 3), y: at(Y) });
  run(g, 3 * TPS);
  g.events = [];
  applyCommand(g, 0, { t: 'patrol', ids: [us[3].id], x: at(X), y: at(Y + 1) });
  assert.deepEqual(errs(g), []);
  assert.equal(us[3].orders[0].k, 'patrol');
  // a following point on a new tile is refused at the budget; ending a patrol frees its points
  applyCommand(g, 0, { t: 'patrol', ids: [us[3].id], x: at(X + 12), y: at(Y + 12), add: 1 });
  assert.equal(route(g, 0, us[3]).pts.length, 2);
  applyCommand(g, 0, { t: 'stop', ids: [us[2].id] });
  g.events = [];
  applyCommand(g, 0, { t: 'patrol', ids: [us[3].id], x: at(X + 12), y: at(Y + 12), add: 1 });
  assert.deepEqual(errs(g), []);
  assert.equal(route(g, 0, us[3]).pts.length, 3);
});

test('guard: own or allied units and structures; never an enemy, a resource or itself; noAuto refuses both', () => {
  const { g, X, Y } = lab(['forge', 'thorn', 'forge'], [0, 1, 0]);
  const a = unit(g, 'f_rifle', 0, X, Y);
  const walker = unit(g, 'f_walker', 0, X + 2, Y);
  const ally = unit(g, 'f_walker', 2, X + 3, Y);
  const foe = unit(g, 't_skitter', 1, X + 6, Y);
  const ore = g.ents.find((e) => e.t === 'ore');
  for (const tgt of [foe, ore]) applyCommand(g, 0, { t: 'guard', ids: [a.id], target: tgt.id });
  assert.equal(a.orders.length, 0);
  applyCommand(g, 0, { t: 'guard', ids: [a.id, walker.id], target: walker.id });
  assert.deepEqual(a.orders.map((o) => [o.k, o.target]), [['guard', walker.id]]);
  assert.equal(walker.orders.length, 0, 'not itself');
  applyCommand(g, 0, { t: 'guard', ids: [a.id], target: ally.id });
  assert.equal(a.orders[0].target, ally.id, 'an allied unit');
  // the tutorial's noAuto
  const t = createGame({ seed: 1, map: 'duel', players: [{ faction: 'forge' }, { faction: 'thorn' }], scenario: { noAuto: true } });
  assert.equal(t.noAuto, true);
  const w = units(t, 0)[0];
  const before = snapshot(t);
  applyCommand(t, 0, { t: 'patrol', ids: [w.id], x: w.x + 2048, y: w.y });
  applyCommand(t, 0, { t: 'guard', ids: [w.id], target: units(t, 0)[1].id });
  assert.equal(snapshot(t), before);
  assert.deepEqual(errs(t), ['Patrol is not available in this battle', 'Guard is not available in this battle']);
});

test('fields a command could forge (auto, until, gov, source) are never read: a repair order is a manual one', () => {
  const { g, X, Y } = lab();
  const w = unit(g, 'f_worker', 0, X, Y);
  const wk = unit(g, 'f_walker', 0, X + 1, Y);
  wk.hp = 100;
  applyCommand(g, 0, { t: 'repair', ids: [w.id], target: wk.id, auto: 1, until: 5, gov: 9, source: 'gov' });
  assert.deepEqual(Object.keys(w.orders[0]).sort(), ['k', 'target']);
  applyCommand(g, 0, { t: 'patrol', ids: [w.id], x: at(X + 5), y: at(Y), auto: 1, gov: 3 });
  assert.equal(w.orders[0].auto, undefined);
  assert.equal(w.orders[0].gov, undefined);
});

/** a fast enemy that baits: it steps to `near` tiles of the patroller, then runs to `far` tiles, and repeats */
function bait(g, raider, target, near, far) {
  const d = dist(raider, target.x, target.y);
  const o = raider.orders[0];
  if (o && o.k === 'move') return;
  const dx = raider.x - target.x, dy = raider.y - target.y;
  const n = Math.max(1, isqrt(dx * dx + dy * dy));
  const go = (r) => applyCommand(g, raider.owner, { t: 'move', ids: [raider.id], x: target.x + Math.trunc((dx * r * TILE) / n), y: target.y + Math.trunc((dy * r * TILE) / n) });
  if (d > far * TILE - TILE) go(near); else if (d < near * TILE + TILE) go(far);
}

for (const two of [false, true]) {
  test(`leash: a patrol chased by ${two ? 'two raiders taking turns' : 'a kiting raider'} never ends more than sight + 2 from its leave point`, () => {
    const { g, X, Y } = lab(['forge', 'forge']);
    const p = unit(g, 'f_walker', 0, X, Y + 4);
    p.hp = 100000; // survive the whole test
    applyCommand(g, 0, { t: 'patrol', ids: [p.id], x: at(X + 4), y: at(Y + 4) });
    const r1 = unit(g, 'f_rifle', 1, X + 2, Y + 14);
    const r2 = two ? unit(g, 'f_rifle', 1, X + 12, Y + 14) : null;
    const leash = (TYPES.f_walker.sight + PATROL.leash) * TILE;
    let worst = 0, left = 0;
    for (let i = 0; i < 90 * TPS; i++) {
      const o = p.orders[0];
      // the raiders bait in turns: the second only while the first runs away
      if (!r1.dead) bait(g, r1, p, 5, 13);
      if (r2 && !r2.dead && (!r1.orders[0] || dist(r1, p.x, p.y) > 9 * TILE)) bait(g, r2, p, 5, 13);
      step(g);
      if (o.ex) { left++; worst = Math.max(worst, dist(p, o.ex, o.ey)); }
      r1.hp = r1.hp > 0 ? 50 : r1.hp; if (r2) r2.hp = 50; // the raiders do not die either
    }
    assert.ok(left > 0, 'it left the route to fight');
    assert.ok(worst <= leash + TILE, `max ${(worst / TILE).toFixed(1)} tiles from the leave point (leash ${leash / TILE})`);
    assert.ok(dist(p, at(X), at(Y + 4)) < 12 * TILE, 'still near its route');
  });
}

test('give-up after 2 s out of range, then a 3 s lockout', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const p = unit(g, 'f_walker', 0, X + 3, Y);
  p.hp = 100000;
  // boxed in by blocked tiles: it cannot close in, so a target just out of its range stays out of range
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) setRect(g.P, X + 3 + dx, Y + dy, 1, 1, true);
  applyCommand(g, 0, { t: 'patrol', ids: [p.id], x: at(X + 3), y: at(Y) });
  const r = unit(g, 'f_rifle', 1, X + 11, Y); // 8 tiles: in the Walker's sight, out of its range of 6
  applyCommand(g, 1, { t: 'hold', ids: [r.id] });
  const o = p.orders[0];
  let took = -1, dropped = -1;
  for (let i = 0; i < 8 * TPS && dropped < 0; i++) {
    step(g);
    if (took < 0 && p.target === r.id) took = g.tick;
    if (took >= 0 && o.lt === r.id) dropped = g.tick;
  }
  assert.ok(took >= 0, 'it took the target');
  assert.ok(dropped >= 0, 'and dropped it');
  assert.ok(dropped - took >= PATROL.giveUp && dropped - took <= PATROL.giveUp + 2, `after 2 s (${(dropped - took) / TPS} s)`);
  assert.equal(o.lu, dropped - 1 + PATROL.lockout);
  // locked out: not taken again for 3 s although it is still in sight; then taken again
  for (let i = 0; i < PATROL.lockout - 2; i++) { step(g); assert.notEqual(p.target, r.id, 'locked out'); }
  run(g, 10);
  assert.equal(p.target, r.id, 'taken again after the lockout');
});

test('a returning unit takes only targets already in weapon range', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const p = unit(g, 'f_rifle', 0, X, Y);
  applyCommand(g, 0, { t: 'patrol', ids: [p.id], x: at(X + 12), y: at(Y) });
  run(g, 2);
  const o = p.orders[0];
  // as if it had just walked back from a fight 9 tiles away
  o.ex = at(X + 9); o.ey = at(Y + 6); o.s = 2;
  const foe = unit(g, 'f_rifle', 1, X + 6, Y + 6); // in sight (8), out of range (5)
  applyCommand(g, 1, { t: 'hold', ids: [foe.id] });
  foe.hp = 100000;
  run(g, 8);
  assert.notEqual(p.target, foe.id, 'not in range: left alone while returning');
});

test('guard: answers an attacker of its ward from outside its own sight; holds a post the size of the structure\'s sight', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const hab = building(g, 'f_supply', 0, X, Y);
  const gd = unit(g, 'f_rifle', 0, X + 1, Y + 3);
  applyCommand(g, 0, { t: 'guard', ids: [gd.id], target: hab.id });
  run(g, 60);
  assert.equal(gd.orders[0].s, 2, 'holding the post');
  // a Walker shells the Habitat from 6 tiles on the far side: beyond the Rifleman's sight of 8 from where it stands
  const atk = unit(g, 'f_walker', 1, X + 1, Y - 8);
  atk.hp = 100000;
  applyCommand(g, 1, { t: 'attack', ids: [atk.id], target: hab.id });
  let answered = false;
  run(g, 10 * TPS, () => { answered = gd.target === atk.id; return answered; });
  assert.ok(answered, 'the guard answers the attacker of its ward');
  // an enemy far outside the post is not chased
  _test.kill(g, atk, -1);
  run(g, PATROL.wardHit + 1); // no longer under fire: the post alone counts again
  const far = unit(g, 'f_rifle', 1, X + 1, Y - 13);
  run(g, 6 * TPS);
  assert.notEqual(gd.target, far.id);
  assert.ok(dist(gd, hab.x, hab.y) <= (TYPES.f_supply.sight + 2) * TILE, 'stays in its post');
});

test('guard: follows a unit ward within 3 tiles; stands idle when the ward dies', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const wk = unit(g, 'f_walker', 0, X, Y);
  const gd = unit(g, 'f_rifle', 0, X, Y + 3);
  applyCommand(g, 0, { t: 'guard', ids: [gd.id], target: wk.id });
  applyCommand(g, 0, { t: 'move', ids: [wk.id], x: at(X + 12), y: at(Y + 8) });
  run(g, 12 * TPS);
  assert.ok(dist(gd, wk.x, wk.y) <= 4 * TILE, `follows (${(dist(gd, wk.x, wk.y) / TILE).toFixed(1)} tiles)`);
  _test.kill(g, wk, -1);
  run(g, 2);
  assert.equal(gd.orders.length, 0, 'the ward is gone: the guard stands idle');
});

test('Engineers on patrol repair a worn machine near the route (paid), skip one above 90 % or under fire; guard repairs its ward under fire', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const pl = g.players[0];
  pl.ore = 1000;
  const eng = unit(g, 'f_worker', 0, X, Y);
  const wk = unit(g, 'f_walker', 0, X + 4, Y + 3);
  applyCommand(g, 0, { t: 'hold', ids: [wk.id] });
  wk.hp = Math.floor(TYPES.f_walker.hp * 0.92);
  applyCommand(g, 0, { t: 'patrol', ids: [eng.id], x: at(X + 8), y: at(Y) });
  run(g, 3 * TPS);
  assert.notEqual(eng.orders[0].k, 'repair', 'above 90 %: skipped');
  wk.hp = 120;
  wk.lastHit = g.tick; // just hit: under fire
  run(g, 2 * TPS);
  assert.notEqual(eng.orders[0].k, 'repair', 'hit in the last 3 s: skipped on patrol');
  run(g, 3 * TPS, () => eng.orders[0].k === 'repair');
  assert.equal(eng.orders[0].k, 'repair');
  assert.equal(eng.orders[0].auto, 1);
  assert.equal(eng.orders[1].k, 'patrol', 'the patrol waits behind the repair');
  const ore0 = pl.ore;
  run(g, 60 * TPS, () => wk.hp >= TYPES.f_walker.hp);
  assert.equal(wk.hp, TYPES.f_walker.hp);
  assert.ok(pl.ore < ore0, 'repair costs ore');
  run(g, 2);
  assert.equal(eng.orders[0].k, 'patrol', 'back on patrol');
  // guard: its ward under fire is repaired anyway
  const eng2 = unit(g, 'f_worker', 0, X + 6, Y + 6);
  wk.hp = 120;
  applyCommand(g, 0, { t: 'guard', ids: [eng2.id], target: wk.id });
  let rep = false;
  for (let i = 0; i < 30 && !rep; i++) { wk.lastHit = g.tick; step(g); rep = eng2.orders[0].k === 'repair'; }
  assert.ok(rep, 'the guard repairs its ward even while it is hit');
  assert.equal(eng2.orders[0].auto, 2);
});

test('automatic repair stops silently at the ore floor max(100, committed); a manual repair still reports it', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const pl = g.players[0];
  const eng = unit(g, 'f_worker', 0, X, Y);
  const wk = unit(g, 'f_walker', 0, X + 2, Y + 2);
  applyCommand(g, 0, { t: 'hold', ids: [wk.id] });
  wk.hp = 100;
  pl.ore = 99;
  applyCommand(g, 0, { t: 'patrol', ids: [eng.id], x: at(X + 6), y: at(Y) });
  const bad = [];
  for (let i = 0; i < 3 * TPS; i++) { step(g); bad.push(...errs(g)); }
  assert.deepEqual(bad, [], 'no error sound from automation');
  assert.equal(eng.orders[0].k, 'patrol');
  assert.ok(eng.orders[0].rp > 0, 'the card can say "Repair paused"');
  assert.equal(repairFloor(g, 0), 100);
  // a walking builder's order raises the floor: its Barracks money comes first
  const b2 = unit(g, 'f_worker', 0, X, Y + 10);
  building(g, 'f_supply', 0, X - 6, Y - 6);
  applyCommand(g, 0, { t: 'build', ids: [b2.id], type: 'f_barracks', tx: X + 10, ty: Y + 12 });
  assert.equal(repairFloor(g, 0), Math.max(100, TYPES.f_barracks.cost.ore));
  pl.ore = 120;
  run(g, 2 * TPS);
  assert.equal(eng.orders[0].k, 'patrol', 'saving for the Barracks');
  // an automatic repair already running ends silently when the bank falls below the floor
  pl.ore = 1000;
  run(g, 2 * TPS, () => eng.orders[0].k === 'repair');
  assert.equal(eng.orders[0].k, 'repair');
  pl.ore = 50;
  const evs = [];
  for (let i = 0; i < 20; i++) { step(g); evs.push(...errs(g)); }
  assert.deepEqual(evs, []);
  assert.equal(eng.orders[0].k, 'patrol');
  // a manual repair still says so
  applyCommand(g, 0, { t: 'repair', ids: [eng.id], target: wk.id });
  pl.ore = 0;
  const m = [];
  for (let i = 0; i < 2 * TPS; i++) { step(g); m.push(...errs(g)); }
  assert.ok(m.includes('Not enough ore'));
});

test('Thornkin and Lumen workers on patrol only walk: they never fight or repair; unarmed members wait while the group fights', () => {
  for (const f of ['thorn', 'lumen']) {
    const { g, X, Y } = lab([f, 'forge']);
    const W = f === 'thorn' ? 't_worker' : 'l_worker';
    const w = unit(g, W, 0, X, Y);
    applyCommand(g, 0, { t: 'patrol', ids: [w.id], x: at(X + 8), y: at(Y) });
    const foe = unit(g, 'f_rifle', 1, X + 4, Y + 1);
    applyCommand(g, 1, { t: 'hold', ids: [foe.id] });
    let fired = false;
    for (let i = 0; i < 6 * TPS && !w.dead; i++) { step(g); fired = fired || g.events.some((e) => e.k === 'shot' && e.id === w.id); }
    assert.ok(!fired, `${f}: the worker never fights`);
  }
  // a mixed group: the Engineer waits while a Rifleman of its group fights within 8 tiles
  const { g, X, Y } = lab(['forge', 'thorn']);
  const r = unit(g, 'f_rifle', 0, X, Y);
  const e = unit(g, 'f_worker', 0, X, Y + 1);
  r.hp = 100000;
  applyCommand(g, 0, { t: 'patrol', ids: [r.id, e.id], x: at(X + 12), y: at(Y) });
  const foe = unit(g, 't_spitter', 1, X + 6, Y - 3);
  foe.hp = 100000;
  applyCommand(g, 1, { t: 'hold', ids: [foe.id] });
  let waited = false;
  run(g, 8 * TPS, () => { waited = waited || e.orders[0].s === 3; return waited; });
  assert.ok(waited, 'the Engineer waits for the group');
});

test('a point it cannot reach is skipped after 6 s and said so; the patrol never freezes', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const a = unit(g, 'f_rifle', 0, X, Y);
  applyCommand(g, 0, { t: 'patrol', ids: [a.id], x: at(X + 6), y: at(Y) });
  const R = route(g, 0, a);
  // wall the point in (a 7x7 block of blocked tiles around its tile, as if structures closed it off later)
  const [px, py] = R.pts[1].map(tileOf);
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) if (dx || dy) setRect(g.P, px + dx, py + dy, 1, 1, true);
  const o = a.orders[0];
  run(g, 20 * TPS, () => o.sk > 0);
  assert.equal(o.sk, 2, 'point 2 skipped');
  assert.equal(R.i, 0, 'on to the next point');
  run(g, 10 * TPS);
  assert.equal(a.orders[0].k, 'patrol');
});

test('hash safety: patrol state is hashed; a refused patrol leaves the game exactly as it was', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const a = unit(g, 'f_rifle', 0, X, Y);
  const h0 = hashGame(g);
  applyCommand(g, 0, { t: 'patrol', ids: [a.id], x: 'no', y: at(Y) });
  assert.equal(hashGame(g), h0);
  applyCommand(g, 0, { t: 'patrol', ids: [a.id], x: at(X + 5), y: at(Y) });
  assert.notEqual(hashGame(g), h0, 'the order and the route are hashed');
  // two identical games with patrols and guards replay identically
  const play = () => {
    const G = lab(['forge', 'thorn']);
    const us = [unit(G.g, 'f_rifle', 0, G.X, G.Y), unit(G.g, 'f_worker', 0, G.X, G.Y + 1), unit(G.g, 'f_walker', 0, G.X + 1, G.Y)];
    unit(G.g, 't_skitter', 1, G.X + 10, G.Y + 4);
    applyCommand(G.g, 0, { t: 'patrol', ids: [us[0].id, us[1].id], x: at(G.X + 10), y: at(G.Y), q: true });
    applyCommand(G.g, 0, { t: 'patrol', ids: [us[0].id, us[1].id], x: at(G.X + 10), y: at(G.Y + 6), add: 1 });
    applyCommand(G.g, 0, { t: 'guard', ids: [us[2].id], target: us[0].id });
    const hs = [];
    for (let i = 0; i < 1200; i++) { step(G.g); if (i % 200 === 0) hs.push(hashGame(G.g)); }
    return hs;
  };
  assert.deepEqual(play(), play());
});

test('a leg around a wall is walked, not skipped: walking away from the point on a detour is progress', () => {
  // a cup open to the west: the point lies 6 tiles east, behind its back wall, so the unit first walks away from it
  const g = newGame({ map: 'crossing', factions: ['forge', 'forge'] });
  for (let s = 0; s < g.players.length; s++) clearUnits(g, s);
  const a = arena(g, 22, 22, 8);
  const X = a.tx + 9, Y = a.ty + 11;
  for (let y = Y - 9; y <= Y + 9; y++) setRect(g.P, X + 2, y, 1, 1, true);
  for (let x = X - 5; x <= X + 2; x++) { setRect(g.P, x, Y - 9, 1, 1, true); setRect(g.P, x, Y + 9, 1, 1, true); }
  const u = unit(g, 'f_rifle', 0, X, Y);
  applyCommand(g, 0, { t: 'patrol', ids: [u.id], x: at(X + 6), y: at(Y) });
  const R = route(g, 0, u);
  const o = u.orders[0];
  let reached = false;
  run(g, 30 * TPS, () => { reached = reached || dist(u, R.pts[1][0], R.pts[1][1]) <= PATROL.arrive; return reached || o.sk > 0; });
  assert.equal(o.sk, 0, 'no point skipped');
  assert.ok(reached, 'the unit walked round the wall to the point');
});

// ---------------------------------------------------------------- review fixes (A1 review, 2026-12-23)

test('patrol: a group of mixed speeds waits at each point and stays together, lap after lap (Hawk and Riflemen, Skitters and Spitters, Riflemen and Walkers)', () => {
  const mixes = [['f_hawk', 'f_rifle', 'f_rifle', 'f_rifle'], ['t_skitter', 't_skitter', 't_spitter', 't_spitter'], ['f_rifle', 'f_rifle', 'f_walker', 'f_walker']];
  for (const mix of mixes) {
    const { g, X, Y } = lab([mix[0][0] === 't' ? 'thorn' : 'forge', 'lumen']);
    const us = mix.map((t, k) => unit(g, t, 0, X, Y + k - 1));
    applyCommand(g, 0, { t: 'patrol', ids: us.map((e) => e.id), x: at(X + 13), y: at(Y) });
    const R = route(g, 0, us[0]);
    let legs = 0, last = R.i, worst = 0;
    run(g, 300 * TPS, () => {
      if (R.i !== last) {
        // the point just reached: every member is there
        const p = R.pts[last];
        for (const e of us) worst = Math.max(worst, dist(e, p[0], p[1]));
        legs++; last = R.i;
      }
      return legs >= 20;
    });
    assert.equal(legs, 20, `${mix}: 10 laps`);
    assert.ok(worst <= 3 * TILE, `${mix}: every member reached each point (worst ${(worst / TILE).toFixed(1)} tiles away)`);
    assert.ok(g.tick < 200 * TPS, `${mix}: no freeze (${g.tick / TPS} s)`);
  }
});

test('patrol: a member that is busy or cannot come does not hold the group: the leg moves on after a short wait', () => {
  const { g, X, Y } = lab(['forge', 'thorn']);
  const a = unit(g, 'f_rifle', 0, X, Y), b = unit(g, 'f_rifle', 0, X, Y + 1);
  applyCommand(g, 0, { t: 'patrol', ids: [a.id, b.id], x: at(X + 8), y: at(Y) });
  const R = route(g, 0, a);
  run(g, 21); // the route sweep counts the walking members
  assert.equal(R.live, 2);
  // b stops for good (a hold order in front of its patrol, as if busy elsewhere, keeping its patrol queued)
  b.orders.unshift({ k: 'hold' });
  run(g, 21);
  assert.equal(R.live, 1, 'b is not walking the route now');
  const leg = R.i;
  run(g, 10 * TPS, () => R.i !== leg);
  assert.notEqual(R.i, leg, 'a alone moves the leg on');
  // b back on the route but walled in (it never arrives, never makes progress): a waits at most 4 s + 2 s per point
  b.orders.shift();
  const bx = tileOf(b.x), by = tileOf(b.y);
  for (let y = by - 1; y <= by + 1; y++) for (let x = bx - 1; x <= bx + 1; x++) if (x !== bx || y !== by) setRect(g.P, x, y, 1, 1, true);
  run(g, 21);
  assert.equal(R.live, 2);
  const t0 = g.tick;
  let legs = 0, l2 = R.i;
  run(g, 60 * TPS, () => { if (R.i !== l2) { legs++; l2 = R.i; } return legs >= 4; });
  assert.equal(legs, 4, 'the group goes on without the member that cannot come');
  assert.ok(g.tick - t0 < 4 * (8 + 4 + 2) * TPS, `about a leg per walk and wait (${((g.tick - t0) / TPS).toFixed(1)} s for 4)`);
});

test('patrol: a refused first point leaves no route open, so the next Shift points change no old route', () => {
  const { g, X, Y } = lab();
  const u = unit(g, 'f_rifle', 0, X, Y), v = unit(g, 'f_rifle', 0, X, Y);
  applyCommand(g, 0, { t: 'patrol', ids: [u.id], x: at(X + 4), y: at(Y) });
  applyCommand(g, 0, { t: 'patrol', ids: [v.id], x: at(X + 4), y: at(Y) }); // the same two tiles
  const w1 = unit(g, 'f_rifle', 0, X + 6, Y + 2), w2 = unit(g, 'f_rifle', 0, X + 9, Y + 2);
  applyCommand(g, 0, { t: 'patrol', ids: [w1.id], x: at(X + 6), y: at(Y + 3) });
  for (let k = 4; k <= 9; k++) applyCommand(g, 0, { t: 'patrol', ids: [w1.id], x: at(X + 6), y: at(Y + k), add: 1 });
  applyCommand(g, 0, { t: 'patrol', ids: [w2.id], x: at(X + 9), y: at(Y + 6) });
  g.events = [];
  const gid = u.orders[0].gid;
  const old = JSON.stringify(g.players[0].routes);
  // Shift held: a new first point for u (its old tiles stay in use by v), refused at the budget
  applyCommand(g, 0, { t: 'patrol', ids: [u.id], x: at(X + 12), y: at(Y + 12), q: true });
  assert.deepEqual(errs(g), ['Too many patrol points (12/12): end a patrol first']);
  // the next Shift point (a client that took the route as started) changes nothing, on a free tile too
  applyCommand(g, 0, { t: 'patrol', ids: [u.id], x: at(X + 6), y: at(Y + 5), add: 1 });
  assert.equal(u.orders[0].gid, gid);
  assert.equal(JSON.stringify(g.players[0].routes), old, 'no route grew');
  // noAuto refuses too, and leaves nothing open
  applyCommand(g, 0, { t: 'stop', ids: [w2.id] });
  applyCommand(g, 0, { t: 'patrol', ids: [u.id], x: at(X + 1), y: at(Y + 5) });
  const gid2 = u.orders[0].gid;
  g.noAuto = true;
  applyCommand(g, 0, { t: 'patrol', ids: [u.id], x: at(X + 12), y: at(Y + 12), q: true });
  g.noAuto = false;
  applyCommand(g, 0, { t: 'patrol', ids: [u.id], x: at(X + 6), y: at(Y + 5), add: 1 });
  assert.equal(route(g, 0, u).pts.length, 2, 'the route before the refusal is unchanged');
  assert.equal(u.orders[0].gid, gid2);
});

test('patrol: with Queue the budget leaves out the old patrol the new route replaces', () => {
  const { g, X, Y } = lab();
  const u = unit(g, 'f_rifle', 0, X, Y);
  applyCommand(g, 0, { t: 'patrol', ids: [u.id], x: at(X + 4), y: at(Y) }); // 2 points, u's alone
  const w1 = unit(g, 'f_rifle', 0, X + 6, Y + 2), w2 = unit(g, 'f_rifle', 0, X + 9, Y + 2);
  applyCommand(g, 0, { t: 'patrol', ids: [w1.id], x: at(X + 6), y: at(Y + 3) });
  for (let k = 4; k <= 9; k++) applyCommand(g, 0, { t: 'patrol', ids: [w1.id], x: at(X + 6), y: at(Y + k), add: 1 });
  applyCommand(g, 0, { t: 'patrol', ids: [w2.id], x: at(X + 9), y: at(Y + 6) }); // 12 of 12
  g.events = [];
  applyCommand(g, 0, { t: 'patrol', ids: [u.id], x: at(X + 1), y: at(Y + 12), q: true });
  assert.deepEqual(errs(g), [], 'u\'s old route is replaced, so its two points are free');
  assert.equal(u.orders.length, 1);
  assert.equal(route(g, 0, u).pts[1][1], at(Y + 12));
});

test('a computer taking over a seat ends its patrols and guards: workers go back to work', () => {
  const g = newGame({ map: 'duel', factions: ['forge', 'thorn'] });
  const ws = units(g, 0).filter((e) => TYPES[e.t].tags.includes('worker'));
  const hub = g.ents.find((e) => e.owner === 0 && e.t === 'f_hub');
  assert.ok(ws.length >= 4);
  applyCommand(g, 0, { t: 'patrol', ids: [ws[0].id, ws[1].id], x: hub.x + 6 * TILE, y: hub.y });
  applyCommand(g, 0, { t: 'guard', ids: [ws[2].id, ws[3].id], target: hub.id });
  run(g, 5 * TPS);
  applyCommand(g, -1, { t: 'ai', seat: 0 });
  for (const w of ws) assert.ok(!w.orders.some((o) => o.k === 'patrol' || o.k === 'guard' || o.auto), 'no patrol or guard left');
  assert.equal(g.players[0].routes, undefined);
  run(g, 60 * TPS);
  const working = ws.filter((w) => !w.dead && (w.carry > 0 || w.orders.some((o) => ['gather', 'return', 'build', 'repair'].includes(o.k))));
  assert.ok(working.length >= 3, `back to work: ${working.length} of ${ws.length}`);
});

test('air units patrol (both points reached) and guard (follow a walking ward)', () => {
  const { g, X, Y } = lab();
  const h = unit(g, 'f_hawk', 0, X, Y);
  applyCommand(g, 0, { t: 'patrol', ids: [h.id], x: at(X + 10), y: at(Y + 4) });
  const R = route(g, 0, h);
  const near = [Infinity, Infinity];
  run(g, 20 * TPS, () => { R.pts.forEach((p, k) => { near[k] = Math.min(near[k], dist(h, p[0], p[1])); }); return false; });
  assert.ok(near[0] <= PATROL.arrive && near[1] <= PATROL.arrive, 'the Hawk flies both ends of its route');
  const ward = unit(g, 'f_rifle', 0, X, Y + 10);
  applyCommand(g, 0, { t: 'guard', ids: [h.id], target: ward.id });
  applyCommand(g, 0, { t: 'move', ids: [ward.id], x: at(X + 12), y: at(Y + 12) });
  run(g, 12 * TPS);
  assert.ok(dist(h, ward.x, ward.y) <= 4 * TILE, `the Hawk follows its ward (${(dist(h, ward.x, ward.y) / TILE).toFixed(1)} tiles)`);
});

test('guard: answers an attacker shooting a unit ward from beyond 6 tiles (a Walker at 7)', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const w = unit(g, 'f_walker', 0, X + 1, Y);
  applyCommand(g, 0, { t: 'hold', ids: [w.id] });
  w.hp = 100000;
  const gs = [0, 1, 2].map((k) => unit(g, 'f_rifle', 0, X, Y - 1 + k));
  applyCommand(g, 0, { t: 'guard', ids: gs.map((e) => e.id), target: w.id });
  const foe = unit(g, 'f_walker', 1, X + 8, Y);
  foe.hp = 100000;
  applyCommand(g, 1, { t: 'attack', ids: [foe.id], target: w.id });
  let fought = 0;
  run(g, 10 * TPS, () => { if (gs.some((e) => e.target === foe.id)) fought++; return false; });
  assert.ok(fought > 3 * TPS, `the guards fight the Walker (${(fought / TPS).toFixed(1)} s)`);
});

test('guard: guards behind a moving ward head where it is going (its own flow field), not to a new goal every 3 tiles', () => {
  const { g, a } = lab(['forge', 'forge']);
  // a wall across the arena with a gap at the bottom: the walk round it needs a flow field
  for (let y = a.ty - 1; y <= a.ty + 12; y++) setRect(g.P, a.tx + 8, y, 1, 1, true);
  const X = a.tx + 2, Y = a.ty + 3;
  const w = unit(g, 'f_walker', 0, X + 2, Y);
  const gs = [0, 1, 2, 3].map((k) => unit(g, 'f_rifle', 0, X, Y - 1 + k));
  applyCommand(g, 0, { t: 'guard', ids: gs.map((e) => e.id), target: w.id });
  applyCommand(g, 0, { t: 'move', ids: [w.id], x: at(X + 12), y: at(Y) });
  g.P.stats = { hit: 0, build: 0, stale: 0, starved: 0 };
  run(g, 40 * TPS, () => dist(w, at(X + 12), at(Y)) < TILE && gs.every((e) => dist(e, w.x, w.y) <= 4 * TILE));
  for (const e of gs) assert.ok(dist(e, w.x, w.y) <= 4 * TILE, `with the ward (${(dist(e, w.x, w.y) / TILE).toFixed(1)} tiles)`);
  assert.ok(g.P.stats.build <= 4, `fields built: ${g.P.stats.build}`);
});

test('an Engineer on patrol that is hit stops its repair and starts none for 3 s; a lost target is cleared', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  g.players[0].ore = 1000;
  const eng = unit(g, 'f_worker', 0, X, Y);
  const wk = unit(g, 'f_walker', 0, X + 3, Y + 2);
  applyCommand(g, 0, { t: 'hold', ids: [wk.id] });
  wk.hp = 120;
  applyCommand(g, 0, { t: 'patrol', ids: [eng.id], x: at(X + 8), y: at(Y) });
  run(g, 3 * TPS, () => eng.orders[0].k === 'repair');
  assert.equal(eng.orders[0].k, 'repair');
  eng.lastHit = g.tick;
  run(g, 1);
  assert.equal(eng.orders[0].k, 'patrol', 'hit: back to the route');
  let again = -1;
  run(g, 5 * TPS, () => { if (eng.orders[0].k === 'repair') again = g.tick; return again >= 0; });
  assert.ok(again < 0 || again - eng.lastHit >= PATROL.hitStop, 'no repair within 3 s of the hit');
  // a patroller whose target dies keeps no dead target (its card can say "under fire, cannot reach attacker")
  const r = unit(g, 'f_rifle', 0, X, Y + 6);
  applyCommand(g, 0, { t: 'patrol', ids: [r.id], x: at(X + 8), y: at(Y + 6) });
  const foe = unit(g, 'f_rifle', 1, X + 4, Y + 7);
  foe.hp = 1;
  run(g, 6 * TPS, () => foe.dead);
  assert.ok(foe.dead);
  run(g, 2);
  assert.equal(r.target, 0);
});
