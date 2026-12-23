import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCommand, step, hashGame, canTrain, findPlacement, TYPES, _test } from '../src/sim/game.js';
import { TILE } from '../src/sim/math.js';
import { newGame, run, unit, building, units, hub, arena, snapshot, collect } from './sim-helpers.js';
import { NetSession } from '../src/client/session.js';

function world() {
  const g = newGame({ map: 'winds', factions: ['forge', 'thorn'] });
  run(g, 3); // hash and caches exist
  const a = arena(g);
  const w = units(g, 0)[0];
  const h = hub(g, 0);
  const rax = building(g, 'f_barracks', 0, a.tx, a.ty);
  const arm = building(g, 'f_armory', 0, a.tx + 5, a.ty);
  const rifle = unit(g, 'f_rifle', 0, a.tx + 1, a.ty + 6);
  const foe = unit(g, 't_wasp', 1, a.tx + 8, a.ty + 8);
  const foeW = units(g, 1)[0];
  const ore = g.ents.find((e) => e.t === 'ore');
  g.players[0].ore = 2000; g.players[0].flux = 2000;
  g.players[1].ore = 2000; g.players[1].flux = 2000;
  return { g, w, h, rax, arm, rifle, foe, foeW, ore, a };
}

test('commands for entities the seat does not own are ignored', () => {
  const { g, w, h, rax, arm, rifle, ore, a } = world();
  const before = snapshot(g);
  const mine = [w.id, rifle.id];
  const cmds = [
    { t: 'move', ids: mine, x: 5000, y: 5000 },
    { t: 'attack', ids: mine, x: 5000, y: 5000 },
    { t: 'attack', ids: mine, target: units(g, 1)[1].id },
    { t: 'stop', ids: mine }, { t: 'hold', ids: mine },
    { t: 'smart', ids: [...mine, h.id], x: 5000, y: 5000 },
    { t: 'gather', ids: mine, target: ore.id },
    { t: 'return', ids: mine },
    { t: 'build', ids: mine, type: 'f_supply', tx: a.tx + 1, ty: a.ty + 10 },
    { t: 'build', ids: mine, type: 't_supply', tx: a.tx + 1, ty: a.ty + 10 },
    { t: 'repair', ids: mine, target: h.id },
    { t: 'train', ids: [h.id, rax.id], type: 'f_rifle' },
    { t: 'train', ids: [h.id], type: 'f_worker' },
    { t: 'research', id: arm.id, up: 'w1' },
    { t: 'cancel', id: rax.id },
    { t: 'rally', ids: [h.id, rax.id], x: 5000, y: 5000 },
    { t: 'pulse', id: h.id },
  ];
  g.players[1].ore = 9000; // enough for a Rift Pulse: still refused from another seat's hub
  for (const c of cmds) applyCommand(g, 1, c);
  g.players[1].ore = 2000;
  assert.equal(snapshot(g), before, 'seat 1 cannot command seat 0');
  // mixed selections: only the seat's own units obey
  const own1 = units(g, 1)[2];
  applyCommand(g, 1, { t: 'move', ids: [w.id, own1.id, rifle.id], x: 6000, y: 6000 });
  assert.equal(own1.orders[0].k, 'move');
  assert.notEqual(w.orders[0] && w.orders[0].k, 'move');
  assert.equal(rifle.orders.length, 0);
});

test('garbage commands never throw and never change state', () => {
  const { g, w, h, rax, arm, rifle, foe, ore } = world();
  const before = snapshot(g);
  const hash = hashGame(g);
  const evil = {};
  Object.defineProperty(evil, 't', { get() { throw new Error('boom'); } });
  const loop = { t: 'move' }; loop.ids = [loop];
  const huge = new Array(1_000_000).fill(-1);
  const sparse = []; sparse[1e6] = w.id;
  const bad = [
    null, undefined, 0, 42, NaN, 'move', true, [], [1, 2], {}, () => {}, evil, loop, Symbol('x'),
    { t: null }, { t: 7 }, { t: 'nope' }, { t: 'MOVE', ids: [w.id], x: 100, y: 100 }, { t: ['move'] }, { t: { toString: () => 'move' } },
    { t: 'move' }, { t: 'move', ids: null, x: 100, y: 100 }, { t: 'move', ids: w.id, x: 100, y: 100 }, { t: 'move', ids: String(w.id), x: 100, y: 100 },
    { t: 'move', ids: [w.id], x: NaN, y: 100 }, { t: 'move', ids: [w.id], x: Infinity, y: 100 }, { t: 'move', ids: [w.id], x: '100', y: 100 },
    { t: 'move', ids: [w.id], x: 100.5, y: 100 }, { t: 'move', ids: [w.id], x: 100 }, { t: 'move', ids: [w.id], x: null, y: null },
    { t: 'move', ids: [-1, 0, 1.5, '3', null, {}, [], NaN, Infinity, -w.id, 2 ** 53, 1e300], x: 100, y: 100 },
    { t: 'move', ids: huge, x: 100, y: 100 }, { t: 'move', ids: sparse, x: 100, y: 100 },
    { t: 'move', ids: [ore.id, foe.id], x: 100, y: 100 }, { t: 'move', ids: { length: 1, 0: w.id }, x: 100, y: 100 },
    { t: 'attack', ids: [rifle.id], target: -5 }, { t: 'attack', ids: [rifle.id], target: 'x' }, { t: 'attack', ids: [rifle.id], target: ore.id },
    { t: 'attack', ids: [rifle.id], target: 1e9 }, { t: 'attack', ids: [rifle.id], target: foe.id + 0.5 }, { t: 'attack', ids: [rifle.id] },
    { t: 'stop', ids: 'all' }, { t: 'hold', ids: [{ id: w.id }] }, { t: 'stop', ids: [String(rifle.id)] },
    { t: 'smart', ids: [w.id], x: 'a', y: 5 }, { t: 'smart', ids: [w.id] }, { t: 'smart', ids: [w.id], target: -1 },
    { t: 'smart', ids: [w.id], x: 5000, y: NaN, target: foe.id }, { t: 'smart', ids: [w.id], x: NaN, y: 5000, target: foe.id },
    { t: 'smart', ids: [h.id], x: NaN, y: 100 },
    { t: 'gather', ids: [w.id], target: h.id }, { t: 'gather', ids: [w.id], target: foe.id }, { t: 'gather', ids: [rifle.id], target: ore.id },
    { t: 'gather', ids: [w.id] }, { t: 'gather', ids: [w.id], target: [ore.id] },
    { t: 'return', ids: [rifle.id] },
    { t: 'repair', ids: [w.id] }, { t: 'repair', ids: [w.id], target: h.id }, { t: 'repair', ids: [w.id], target: w.id }, { t: 'repair', ids: [w.id], target: foe.id },
    { t: 'build', ids: [w.id], type: 'f_supply', tx: NaN, ty: 5 }, { t: 'build', ids: [w.id], type: 'f_supply', tx: '5', ty: 5 },
    { t: 'build', ids: [w.id], type: 'f_supply', tx: 1e9, ty: -1e9 }, { t: 'build', ids: [w.id], type: 'f_supply', tx: 3.5, ty: 5 },
    { t: 'build', ids: [w.id], type: '__proto__', tx: 5, ty: 5 }, { t: 'build', ids: [w.id], type: 'constructor', tx: 5, ty: 5 },
    { t: 'build', ids: [w.id], type: 'toString', tx: 5, ty: 5 }, { t: 'build', ids: [w.id], type: 'f_rifle', tx: 5, ty: 5 },
    { t: 'build', ids: [w.id], type: 'ore', tx: 5, ty: 5 }, { t: 'build', ids: [w.id], type: null }, { t: 'build', ids: [rifle.id], type: 'f_supply', tx: 40, ty: 40 },
    { t: 'build', ids: [w.id], type: 'f_hub', tx: h.tx, ty: h.ty },
    { t: 'train', ids: [h.id], type: 'constructor' }, { t: 'train', ids: [h.id], type: '__proto__' }, { t: 'train', ids: [h.id], type: 'hasOwnProperty' },
    { t: 'train', ids: [h.id], type: 'f_rifle' }, { t: 'train', ids: [rax.id], type: 'f_hawk' }, { t: 'train', ids: [rax.id], type: 't_skitter' },
    { t: 'train', ids: [rifle.id], type: 'f_rifle' }, { t: 'train', ids: [ore.id], type: 'f_rifle' }, { t: 'train', ids: rax.id, type: 'f_walker' },
    { t: 'train', ids: [rax.id] }, { t: 'train' },
    { t: 'research', id: arm.id, up: 'constructor' }, { t: 'research', id: arm.id, up: '__proto__' }, { t: 'research', id: arm.id, up: 'toString' },
    { t: 'research', id: arm.id, up: 'w3' }, { t: 'research', id: arm.id, up: 'w2' }, { t: 'research', id: rax.id, up: 'w1' }, { t: 'research', id: 'x', up: 'w1' },
    { t: 'research', id: [arm.id, rax.id], up: null }, { t: 'research', id: arm.id },
    { t: 'cancel' }, { t: 'cancel', id: null }, { t: 'cancel', id: rax.id }, { t: 'cancel', id: [h.id] }, { t: 'cancel', id: ore.id }, { t: 'cancel', id: w.id },
    { t: 'rally', ids: [h.id], x: NaN, y: 100 }, { t: 'rally', ids: [h.id], x: 100 }, { t: 'rally', ids: [arm.id], x: 100, y: 100 },
    { t: 'pulse' }, { t: 'pulse', id: 'x' }, { t: 'pulse', id: [h.id] }, { t: 'pulse', id: String(h.id) }, { t: 'pulse', id: rax.id },
    { t: 'pulse', id: foe.id }, { t: 'pulse', id: ore.id }, { t: 'pulse', id: h.id }, // the last: 2000 ore, not 5000
    { t: 'ai', seat: 1, level: 'hard' }, { t: 'ai', seat: 0 },
  ];
  const show = (c) => { try { return JSON.stringify(c, (k, v) => (Array.isArray(v) && v.length > 20 ? `[${v.length} items]` : v)); } catch { return String(c && c.t); } };
  const tryCmd = (seat, c) => {
    assert.doesNotThrow(() => applyCommand(g, seat, c));
    assert.equal(snapshot(g), before, `seat ${String(seat)} command ${show(c)} changed the state`);
  };
  for (const c of bad) tryCmd(0, c);
  for (const seat of [-2, 2, 99, 0.5, NaN, null, undefined, '0', '1', [0], {}]) {
    tryCmd(seat, { t: 'surrender' });
    tryCmd(seat, { t: 'move', ids: [w.id], x: 1000, y: 1000 });
    tryCmd(seat, { t: 'train', ids: [h.id], type: 'f_worker' });
  }
  for (const c of [{ t: 'move', ids: [w.id], x: 100, y: 100 }, { t: 'surrender' }, { t: 'ai', seat: 5 }, { t: 'ai', seat: '1' }, { t: 'ai', seat: -1 }, { t: 'ai', seat: 1.5 }, null, { t: 'ai' }]) tryCmd(-1, c);
  assert.equal(hashGame(g), hash);
  // the game still runs normally afterwards, with integer positions
  run(g, 100);
  for (const e of g.ents) assert.ok(Number.isInteger(e.x) && Number.isInteger(e.y) && Number.isInteger(e.hp), `entity ${e.id} ${e.t}`);
});

test('train validation: cost, supply, tech, finished producer, queue max 5, least busy structure', () => {
  const { g, h, rax, arm } = world();
  const pl = g.players[0];
  pl.ore = 49;
  applyCommand(g, 0, { t: 'train', ids: [h.id], type: 'f_worker' });
  assert.equal(h.queue.length, 0, 'cost');
  pl.ore = 10000; pl.flux = 0;
  const rax2 = building(g, 'f_barracks', 0, rax.tx, rax.ty + 4);
  applyCommand(g, 0, { t: 'train', ids: [rax.id, rax2.id], type: 'f_rifle' });
  applyCommand(g, 0, { t: 'train', ids: [rax.id, rax2.id], type: 'f_rifle' });
  assert.deepEqual([rax.queue.length, rax2.queue.length], [1, 1], 'spread over the least busy structure');
  const fdy = building(g, 'f_foundry', 0, rax.tx + 5, rax.ty + 4);
  applyCommand(g, 0, { t: 'train', ids: [fdy.id], type: 'f_walker' });
  assert.equal(fdy.queue.length, 0, 'not enough flux');
  pl.flux = 10000;
  // supply: 8 workers + 1 rifle spawned + 2 queued rifles
  const used = 8 + 3 * TYPES.f_rifle.supply, ws = TYPES.f_walker.supply;
  assert.equal(pl.supply, used);
  const room = Math.floor((pl.supplyCap - used) / ws);
  assert.ok(room < 5, 'the test must hit the supply limit');
  for (let i = 0; i < 5; i++) applyCommand(g, 0, { t: 'train', ids: [fdy.id], type: 'f_walker' });
  assert.equal(fdy.queue.length, room, 'walkers beyond the supply cap are refused');
  assert.equal(pl.supply, used + room * ws);
  for (let i = 0; i < 10; i++) building(g, 'f_supply', 0, 2 + (i % 5) * 3, 50 + Math.floor(i / 5) * 3);
  for (let i = 0; i < 8; i++) applyCommand(g, 0, { t: 'train', ids: [rax.id], type: 'f_rifle' });
  assert.equal(rax.queue.length, 5, 'queue max 5');
  const site = building(g, 'f_barracks', 0, rax.tx + 5, rax.ty + 8, false);
  applyCommand(g, 0, { t: 'train', ids: [site.id], type: 'f_rifle' });
  assert.equal(site.queue.length, 0, 'unfinished producer');
  assert.equal(canTrain(g, 0, rax2, 'f_gren').ok, true);
  _test.kill(g, arm, 1);
  assert.equal(canTrain(g, 0, rax2, 'f_gren').ok, false, 'tech lost with the armory');
  assert.equal(canTrain(g, 1, rax2, 'f_rifle').ok, false, 'owner');
});

test("system seat -1: 'ai' takes over a seat once; nobody else can send it", () => {
  const g = newGame({ factions: ['forge', 'lumen'] });
  applyCommand(g, 0, { t: 'ai', seat: 1, level: 'hard' });
  assert.equal(g.players[1].ai, null, 'players cannot hand a seat to the AI');
  applyCommand(g, -1, { t: 'move', ids: [units(g, 0)[0].id], x: 100, y: 100 });
  assert.notEqual(units(g, 0)[0].orders[0].k, 'move', 'the system seat owns no units');
  applyCommand(g, -1, { t: 'ai', seat: 1, level: 'hard' });
  assert.equal(g.players[1].ai.level, 'hard');
  assert.ok(g.events.some((e) => e.k === 'aiTakeover' && e.owner === 1));
  assert.ok(Number.isInteger(g.players[1].ai.rng.s));
  const ai = g.players[1].ai;
  applyCommand(g, -1, { t: 'ai', seat: 1, level: 'easy' });
  assert.equal(g.players[1].ai, ai, 'a second takeover is ignored');
  applyCommand(g, -1, { t: 'ai', seat: 0, level: 'godlike' });
  assert.equal(g.players[0].ai.level, 'normal', 'unknown levels fall back to normal');
  run(g, 60);
  assert.equal(g.over, false);
});

test("system seat -1: 'human' releases a covered seat (aiRelease); players cannot send it", () => {
  const g = newGame({ factions: ['forge', 'lumen'] });
  applyCommand(g, -1, { t: 'ai', seat: 1, level: 'normal', hold: true });
  assert.ok(g.events.some((e) => e.k === 'aiTakeover' && e.owner === 1 && e.hold === true), 'hold travels to the event');
  run(g, 40); // the computer plays the seat for a while
  applyCommand(g, 1, { t: 'human', seat: 1 });
  applyCommand(g, 0, { t: 'human', seat: 1 });
  assert.ok(g.players[1].ai, 'only the system seat releases a computer');
  g.events.length = 0;
  applyCommand(g, -1, { t: 'human', seat: 1 });
  assert.equal(g.players[1].ai, null);
  assert.deepEqual(g.events.filter((e) => e.k === 'aiRelease'), [{ k: 'aiRelease', owner: 1 }]);
  g.events.length = 0;
  applyCommand(g, -1, { t: 'human', seat: 1 }); // nothing to release
  applyCommand(g, -1, { t: 'human', seat: 0 });
  applyCommand(g, -1, { t: 'human', seat: 9 });
  applyCommand(g, -1, { t: 'human', seat: '1' });
  assert.equal(g.events.length, 0);
  // the owner's orders apply again and the seat can be covered a second time
  applyCommand(g, 1, { t: 'hold', ids: [units(g, 1)[0].id] });
  assert.equal(units(g, 1)[0].orders[0].k, 'hold');
  applyCommand(g, -1, { t: 'ai', seat: 1, level: 'normal', hold: true });
  assert.equal(g.players[1].ai.level, 'normal');
  run(g, 20);
});

test('online: the HUD gets aiTakeover and aiRelease although step() clears game.events (NetSession)', () => {
  const setup = { seed: 7, map: 'duel', players: [{ name: 'A', faction: 'forge', team: 0 }, { name: 'B', faction: 'lumen', team: 1 }] };
  const s = new NetSession({ send() {} }, { setup, seat: 0, turnMs: 100, ticksPerTurn: 2 });
  s.onTurn({ n: 0, c: [[-1, { t: 'ai', seat: 1, level: 'normal', hold: true }]] });
  s.onTurn({ n: 1, c: [[-1, { t: 'human', seat: 1 }]] });
  s.runTick();
  s.runTick();
  assert.ok(s.game.players[1].ai);
  assert.deepEqual(s.drainEvents().filter((e) => e.k.startsWith('ai')), [{ k: 'aiTakeover', owner: 1, hold: true }]);
  s.runTick();
  s.runTick();
  assert.equal(s.game.players[1].ai, null);
  assert.deepEqual(s.drainEvents().filter((e) => e.k.startsWith('ai')), [{ k: 'aiRelease', owner: 1 }]);
});

test('surrender: the seat loses its whole side and the other team wins', () => {
  const g = newGame({ factions: ['forge', 'thorn'] });
  applyCommand(g, 1, { t: 'surrender' });
  assert.equal(g.ents.filter((e) => !e.dead && e.owner === 1).length, 0);
  run(g, 20);
  assert.equal(g.players[1].alive, false);
  assert.equal(g.over, true);
  assert.equal(g.winner, 0);
  const tick = g.tick, hash = hashGame(g);
  step(g);
  assert.equal(g.tick, tick, 'a finished game does not advance');
  applyCommand(g, 0, { t: 'move', ids: [units(g, 0)[0].id], x: 100, y: 100 });
  assert.equal(hashGame(g), hash, 'commands after the end are ignored');
});

test('victory: a team with no structures loses (units do not keep it alive)', () => {
  const g = newGame({ map: 'winds', factions: ['forge', 'thorn', 'lumen', 'forge'], teams: [0, 1, 0, 1] });
  const killB = (seat) => { for (const e of g.ents) if (!e.dead && e.owner === seat && e.queue) _test.kill(g, e, seat === 1 ? 0 : 1); };
  killB(1);
  const evs = collect(g, 20, 'defeat');
  assert.deepEqual(evs.map((e) => e.owner), [1]);
  assert.equal(g.players[1].alive, false);
  assert.equal(units(g, 1).length, 0, 'a defeated side loses its units too');
  assert.equal(g.over, false, 'its ally keeps the team alive');
  // a building under construction counts as a structure
  for (const e of g.ents) if (!e.dead && e.owner === 3 && e.queue) _test.kill(g, e, 0);
  building(g, 'f_supply', 3, 100, 60, false);
  run(g, 40);
  assert.equal(g.players[3].alive, true);
  assert.equal(g.over, false);
  killB(3);
  const over = collect(g, 20, 'over');
  assert.equal(over.length, 1);
  assert.equal(g.over, true);
  assert.equal(g.winner, 0);
  assert.equal(over[0].winner, 0);
  assert.equal(g.players[0].alive && g.players[2].alive, true);
});

test('victory: free-for-all goes on until one player is left; simultaneous wipe is a draw', () => {
  const g = newGame({ map: 'winds', factions: ['forge', 'thorn', 'lumen'] });
  for (const e of g.ents) if (!e.dead && e.owner === 2 && e.queue) _test.kill(g, e, 0);
  run(g, 20);
  assert.equal(g.over, false);
  for (const e of g.ents) if (!e.dead && e.owner === 1 && e.queue) _test.kill(g, e, 0);
  run(g, 20);
  assert.equal(g.over, true);
  assert.equal(g.winner, 0);
  const d = newGame({ factions: ['forge', 'thorn'] });
  for (const e of d.ents) if (!e.dead && e.owner >= 0 && e.queue) _test.kill(d, e, -1);
  run(d, 20);
  assert.equal(d.over, true);
  assert.equal(d.winner, -1);
});

test('allies (same team) never fight each other', () => {
  const g = newGame({ map: 'winds', factions: ['forge', 'thorn', 'lumen'], teams: [0, 0, 1] });
  const a = arena(g);
  const r = unit(g, 'f_rifle', 0, a.tx + 2, a.ty + 2);
  const s = unit(g, 't_spitter', 1, a.tx + 4, a.ty + 2);
  const tur = building(g, 'f_turret', 0, a.tx + 2, a.ty + 5);
  const sp = building(g, 't_spine', 1, a.tx + 6, a.ty + 5);
  const shots = collect(g, 200, 'shot');
  assert.equal(shots.length, 0, 'no fire between allies');
  assert.equal(r.hp, TYPES.f_rifle.hp);
  assert.equal(s.hp, TYPES.t_spitter.hp);
  // smart click on an ally is a move, not an attack
  applyCommand(g, 0, { t: 'smart', ids: [r.id], x: s.x, y: s.y, target: s.id });
  assert.equal(r.orders[0].k, 'move');
  // ...but the common enemy is attacked by both
  const foe = unit(g, 'l_warden', 2, a.tx + 4, a.ty + 4);
  foe.hp = 100000;
  const s2 = collect(g, 60, 'shot');
  assert.ok(s2.some((x) => x.id === s.id && x.tid === foe.id));
  assert.ok(s2.some((x) => (x.id === tur.id || x.id === sp.id) && x.tid === foe.id));
});

test('smart click: enemy -> attack, own unfinished Forge structure -> build, ground -> move', () => {
  const { g, w, rifle, foeW, a } = world();
  applyCommand(g, 0, { t: 'smart', ids: [rifle.id], x: foeW.x, y: foeW.y, target: foeW.id });
  assert.deepEqual([rifle.orders[0].k, rifle.orders[0].target], ['attack', foeW.id]);
  const site = building(g, 'f_supply', 0, a.tx + 1, a.ty + 10, false);
  applyCommand(g, 0, { t: 'smart', ids: [w.id], x: site.x, y: site.y, target: site.id });
  assert.deepEqual([w.orders[0].k, w.orders[0].site], ['build', site.id]);
  applyCommand(g, 0, { t: 'smart', ids: [w.id, rifle.id], x: 3000, y: 3000 });
  assert.equal(w.orders[0].k, 'move');
  assert.equal(rifle.orders[0].k, 'move');
  assert.equal(w.orders[0].gid, rifle.orders[0].gid, 'one group move');
  // shift-queue
  applyCommand(g, 0, { t: 'smart', ids: [rifle.id], x: 4000, y: 4000, q: true });
  assert.equal(rifle.orders.length, 2);
  // a worker that cannot hit an air target moves to the clicked point instead
  const { g: g2, w: w2, foe } = world();
  applyCommand(g2, 0, { t: 'smart', ids: [w2.id], x: foe.x, y: foe.y, target: foe.id });
  assert.deepEqual([w2.orders[0].k, w2.orders[0].x, w2.orders[0].y], ['move', foe.x, foe.y]);
  // points are clamped into the map
  applyCommand(g2, 0, { t: 'move', ids: [w2.id], x: -500000, y: 10 ** 12 });
  assert.deepEqual([w2.orders[0].x, w2.orders[0].y], [TILE / 2, g2.map.h * TILE - TILE / 2]);
  assert.ok(findPlacement(g2, 0, 'f_supply', 20, 20));
});

test('auto, fund, pref (docs/AUTOMATION.md 8.1): validation, clamps and idempotence; gov and auto fields in a command are ignored', async () => {
  const { GOV, isGov } = await import('../src/sim/gov.js');
  const g = newGame({ factions: ['forge', 'lumen'] });
  g.rethrow = true;
  const pl = g.players[0];
  const h0 = hub(g, 0), h1 = hub(g, 1);
  // bad shapes do nothing
  for (const c of [{ t: 'auto' }, { t: 'auto', ids: [h0.id] }, { t: 'auto', ids: [h0.id], lv: 1.5 }, { t: 'auto', ids: [h0.id], lv: '1' }, { t: 'auto', ids: [h0.id], lv: 9 }, { t: 'auto', ids: 'x', lv: 1 }, { t: 'auto', ids: [h1.id], lv: 1 }, { t: 'auto', ids: [units(g, 0)[0].id], lv: 1 }]) {
    applyCommand(g, 0, c);
    assert.equal(pl.govs, null, JSON.stringify(c));
    assert.equal(h1.gov, 0);
  }
  // the target state: twice is once
  applyCommand(g, 0, { t: 'auto', ids: [h0.id, h0.id], lv: 1 });
  applyCommand(g, 0, { t: 'auto', ids: [h0.id], lv: 1 });
  assert.deepEqual(pl.govs, [h0.id]);
  assert.equal(g.govN, 1);
  // funds: non-negative integers, clamped to free money and the cap
  pl.ore = 1000; pl.flux = 20;
  for (const c of [{ ore: -50 }, { ore: 1.5 }, { ore: '100' }, { ore: 0 }]) applyCommand(g, 0, { t: 'fund', ids: [h0.id], ...c });
  assert.equal(h0.gov.ore, 0);
  applyCommand(g, 0, { t: 'fund', ids: [h0.id], ore: 250, flux: 50 });
  assert.equal(h0.gov.ore, 250);
  assert.equal(h0.gov.flux, 0, 'Upkeep keeps no flux (cap 0)');
  applyCommand(g, 0, { t: 'fund', ids: [h0.id], ore: 250 });
  assert.equal(h0.gov.ore, GOV.cap[1], 'up to the cap');
  pl.ore = 100;
  applyCommand(g, 0, { t: 'fund', ids: [h1.id], ore: 100 });
  assert.equal(h1.gov, 0, 'not an own hub');
  // settings: only known keys and booleans, as the target state
  for (const c of [{ k: 'nope', on: true }, { k: 'work', on: 1 }, { k: 'work' }, { k: '__proto__', on: true }]) applyCommand(g, 0, { t: 'pref', ...c });
  assert.equal(pl.prefs, 0);
  applyCommand(g, 0, { t: 'pref', k: 'work', on: true }); applyCommand(g, 0, { t: 'pref', k: 'work', on: true });
  assert.equal(pl.prefs, 1);
  applyCommand(g, 0, { t: 'pref', k: 'repair', on: true }); applyCommand(g, 0, { t: 'pref', k: 'work', on: false });
  assert.equal(pl.prefs, 2);
  // a forged build or repair: the gov and auto fields of a command never reach an order
  const w = unit(g, 'f_worker', 0, (h0.x >> 8) + 4, (h0.y >> 8) + 4);
  applyCommand(g, 0, { t: 'build', ids: [w.id], type: 'f_supply', tx: (h0.x >> 8) + 5, ty: (h0.y >> 8) + 5, gov: h0.id, auto: 1 });
  assert.ok(w.orders[0] && w.orders[0].k === 'build');
  assert.equal(w.orders[0].gov, undefined);
  assert.equal(w.orders[0].auto, undefined);
  assert.ok(!w.gov, 'and the unit is not tagged');
  // Off: everything back
  applyCommand(g, 0, { t: 'auto', ids: [h0.id], lv: 0 });
  assert.equal(pl.govs, null);
  assert.equal(isGov(h0), false);
  assert.equal(g.govN, 0);
});
