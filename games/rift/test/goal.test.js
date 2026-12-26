// Chapter 2 battle goals (src/sim/goal.js; docs/CHAPTER2.md 7.1, 11.3 E4, E5; tests of 11.5 "Simulation"): each goal
// kind, seat-hub references, game.over and winner set by the goal, the guard loss rule (an ally's guard too), two enemy
// seats on one team, integer-only state, order independence and determinism. Without a goal nothing changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, hashGame, _test, TYPES } from '../src/sim/game.js';
import { goalState, taggedHp, eventTags, GOAL_KINDS } from '../src/sim/goal.js';
import { hub, ofType } from './sim-helpers.js';

const P = (faction, team, ai = null) => ({ name: faction, faction, team, ai });
/** a Chapter 2 style battle: Deep Tier, duel map, seat kits and a goal */
const battle = (scenario, players = [P('forge', 0), P('forge', 1)], extra = {}) => ({ seed: 11, map: 'duel', tech: 'deep', players, scenario, ...extra });
const kill = (g, e) => { _test.kill(g, e, -1); };
const stepTo = (g, n) => { for (let i = 0; i < n && !g.over; i++) step(g); };
const overEvents = (g, n) => { const out = []; for (let i = 0; i < n && !g.over; i++) { step(g); for (const ev of g.events) if (ev.k === 'over') out.push(ev); } return out; };

/** paths of numbers in the state that are not integers (the determinism walker, goal and tags included) */
function nonIntegers(root) {
  const bad = [];
  const seen = new Set();
  const walk = (v, path) => {
    if (typeof v === 'number') { if (!Number.isInteger(v)) bad.push(`${path}=${v}`); return; }
    if (v === null || typeof v !== 'object' || seen.has(v)) return;
    seen.add(v);
    if (ArrayBuffer.isView(v)) return;
    if (v instanceof Map) { for (const [k, x] of v) walk(x, `${path}[${String(k)}]`); return; }
    for (const k of Object.keys(v)) if (k !== 'api' && k !== 'P') walk(v[k], `${path}.${k}`);
  };
  walk(root, 'game');
  return bad;
}

test('no goal: game.goal, tags and script stay null, and a plain kit hashes as before', () => {
  const g = createGame(battle({ seats: [{ start: 0 }, { start: 1 }] }));
  assert.deepEqual([g.goal, g.tags, g.script, g.scenarioSkipped], [null, null, null, 0]);
  assert.equal(goalState(g), null);
  assert.deepEqual(taggedHp(g), {});
  const h = createGame({ seed: 11, map: 'duel', tech: 'deep', players: [P('forge', 0), P('forge', 1)], scenario: { seats: [{ start: 0 }, { start: 1 }], goal: undefined } });
  assert.equal(hashGame(h), hashGame(g));
});

test('wipe: the default rule, with the goal recorded', () => {
  const g = createGame(battle({ seats: [{ start: 0 }, { start: 1, pre: ['f_supply'] }], goal: { k: 'wipe' } }));
  assert.equal(g.scenarioSkipped, 0);
  assert.equal(g.goal.k, 'wipe');
  stepTo(g, 40);
  assert.equal(g.over, false);
  for (const e of g.ents.filter((x) => x.owner === 1 && x.queue)) kill(g, e);
  const ev = overEvents(g, 40);
  assert.ok(g.over);
  assert.equal(g.winner, 0);
  assert.equal(ev[0].goal, undefined, 'the elimination rule ended it');
});

test('destroy: every target dead wins, though the enemy still has structures; a seat-hub reference tags the start hub', () => {
  const setup = battle({ seats: [{ start: 0 }, { start: 1, pre: [['f_supply', { tag: 'target' }], 'f_barracks'] }], goal: { k: 'destroy', targets: [{ seat: 1, hub: true }] } });
  const g = createGame(setup);
  assert.equal(g.scenarioSkipped, 0);
  const tg = g.ents.filter((e) => e.tag === 'target');
  assert.equal(tg.length, 2);
  assert.ok(tg.includes(hub(g, 1)), 'the start hub carries the tag');
  assert.deepEqual(g.goal.tids, tg.map((e) => e.id));
  assert.deepEqual(g.tags, { target: tg.map((e) => e.id) });
  let st = goalState(g);
  assert.deepEqual([st.k, st.targets, st.targetsLeft, st.done], ['destroy', 2, 2, '']);
  kill(g, tg[0]);
  stepTo(g, 40);
  assert.equal(g.over, false, 'one target left');
  assert.equal(goalState(g).targetsLeft, 1);
  kill(g, tg[1]);
  const ev = overEvents(g, 40);
  assert.ok(g.over);
  assert.equal(g.winner, 0);
  assert.equal(ev[0].goal, 'destroy');
  assert.ok(g.ents.some((e) => e.owner === 1 && e.t === 'f_barracks' && !e.dead), 'won with enemy structures standing');
  assert.equal(g.tick % 20, 0, 'checked with the victory check');
  st = goalState(g);
  assert.deepEqual([st.targetsLeft, st.done], [0, 'won']);
});

test('survive: the timer wins at its second, and the HUD view counts down', () => {
  const g = createGame(battle({ seats: [{ start: 0 }, { start: 1 }], goal: { k: 'survive', sec: 6 } }));
  assert.equal(g.goal.at, 120);
  step(g);
  assert.equal(goalState(g).left, 119);
  const ev = overEvents(g, 400);
  assert.ok(g.over);
  assert.equal(g.tick, 120);
  assert.equal(g.winner, 0);
  assert.equal(ev[0].goal, 'survive');
  assert.equal(goalState(g).done, 'won');
});

test('guard: losing a guard loses the battle, also an ally seat\'s; a goal for the other side works too', () => {
  const players = [P('forge', 0), P('forge', 1), P('forge', 0)];
  const scen = (goal) => ({ seats: [{ start: 0 }, { start: 1 }, { start: 2, pre: [['f_supply', { tag: 'guard' }]] }], goal });
  // the ally's guard
  let g = createGame(battle(scen({ k: 'survive', sec: 600 }), players, { map: 'saltire' }));
  assert.equal(g.scenarioSkipped, 0);
  assert.equal(g.goal.gids.length, 1);
  kill(g, g.ents.find((e) => e.tag === 'guard'));
  let ev = overEvents(g, 40);
  assert.ok(g.over);
  assert.equal(g.winner, 1, 'the enemy team wins');
  assert.equal(ev[0].goal, 'guard');
  assert.equal(goalState(g).done, 'lost');
  // your own hub as the guard (a seat-hub reference)
  g = createGame(battle({ seats: [{ start: 0 }, { start: 1 }], goal: { k: 'survive', sec: 600, guards: [{ seat: 0, hub: true }] } }));
  assert.equal(hub(g, 0).tag, 'guard');
  kill(g, hub(g, 0));
  overEvents(g, 40);
  assert.equal(g.winner, 1);
  // a guard of the goal's side only: an enemy entity tagged 'guard' is no guard of yours
  g = createGame(battle({ seats: [{ start: 0 }, { start: 1, pre: [['f_supply', { tag: 'guard' }]] }], goal: { k: 'survive', sec: 600 } }));
  assert.deepEqual(g.goal.gids, []);
  kill(g, g.ents.find((e) => e.tag === 'guard'));
  stepTo(g, 40);
  assert.equal(g.over, false);
  // the goal for seat 1 (team 1): seat 0's hub is its target
  g = createGame(battle({ seats: [{ start: 0 }, { start: 1 }], goal: { k: 'destroy', seat: 1, targets: [{ seat: 0, hub: true }] } }));
  assert.equal(g.goal.team, 1);
  kill(g, hub(g, 0));
  overEvents(g, 40);
  assert.equal(g.winner, 1);
});

test('two enemy seats on one team (E4): wipe needs both gone; destroy takes targets on both', () => {
  const players = [P('forge', 0), P('thorn', 1, 'normal'), P('lumen', 1, 'normal')];
  let g = createGame(battle({ seats: [{ start: 0 }, { start: 1 }, { start: 2 }], goal: { k: 'wipe' } }, players, { map: 'saltire' }));
  assert.equal(g.scenarioSkipped, 0);
  for (const e of g.ents.filter((x) => x.owner === 1 && x.queue)) kill(g, e);
  stepTo(g, 40);
  assert.equal(g.over, false, 'the second enemy seat still stands');
  assert.equal(g.players[1].alive, false);
  for (const e of g.ents.filter((x) => x.owner === 2 && x.queue)) kill(g, e);
  stepTo(g, 40);
  assert.ok(g.over);
  assert.equal(g.winner, 0);
  g = createGame(battle({ seats: [{ start: 0 }, { start: 1, pre: ['t_supply'] }, { start: 2, pre: ['l_supply'] }], goal: { k: 'destroy', targets: [{ seat: 2, hub: true }, { seat: 1, hub: true }] } }, players, { map: 'saltire' }));
  assert.equal(g.scenarioSkipped, 0);
  assert.equal(g.goal.tids.length, 2);
  kill(g, hub(g, 1));
  stepTo(g, 40);
  assert.equal(g.over, false);
  kill(g, hub(g, 2));
  stepTo(g, 40);
  assert.ok(g.over);
  assert.equal(g.winner, 0);
  assert.ok(g.players[2].alive && g.players[1].alive, 'won by the goal, not by elimination (their other structures stand)');
});

test('a malformed goal is skipped (counted), never thrown, and the game plays the default rule', () => {
  const bad = [
    { k: 'nope' },
    { k: 'destroy' }, // no target
    { k: 'destroy', targets: [{ seat: 7, hub: true }] },
    { k: 'survive' },
    { k: 'survive', sec: 0 },
    { k: 'survive', sec: 1.5 },
    { k: 'survive', sec: 99999 },
  ];
  for (const goal of bad) {
    const g = createGame(battle({ seats: [{ start: 0 }, { start: 1 }], goal }));
    assert.equal(g.goal, null, JSON.stringify(goal));
    assert.ok(g.scenarioSkipped >= 1, JSON.stringify(goal));
  }
  // a reference that is not a seat-hub one, and a hub named twice
  const g = createGame(battle({ seats: [{ start: 0 }, { start: 1 }], goal: { k: 'destroy', targets: [{ seat: 1 }, { seat: 1, hub: true }, { seat: 1, hub: true }], guards: 'x' } }));
  assert.equal(g.scenarioSkipped, 3);
  assert.equal(g.goal.tids.length, 1);
  assert.deepEqual(GOAL_KINDS, ['wipe', 'destroy', 'survive']);
});

test('a target or guard on the wrong side is skipped and counted, and a wrong-side hub reference tags nothing', () => {
  // a guard reference to the enemy hub, a target reference to your own, a target tag on your own depot, a guard tag on
  // the enemy's: four skips; the one good target stays
  const g = createGame(battle({
    seats: [{ start: 0, pre: [['f_supply', { tag: 'target' }]] }, { start: 1, pre: [['f_supply', { tag: 'target' }], ['f_barracks', { tag: 'guard' }]] }],
    goal: { k: 'destroy', guards: [{ seat: 1, hub: true }], targets: [{ seat: 0, hub: true }] },
  }));
  assert.equal(g.scenarioSkipped, 4);
  assert.equal(hub(g, 0).tag, '', 'your hub is not tagged by the wrong-side target reference');
  assert.equal(hub(g, 1).tag, '', 'the enemy hub is not tagged by the wrong-side guard reference');
  const enemyDepot = g.ents.find((e) => e.owner === 1 && e.t === 'f_supply');
  assert.deepEqual([g.goal.tids, g.goal.gids], [[enemyDepot.id], []]);
});

test('integer-only state, determinism, and order independence of the references', () => {
  const players = [P('forge', 0, 'normal'), P('thorn', 1, 'normal'), P('lumen', 1, 'normal')];
  const seats = [{ start: 0, pre: [['f_supply', { tag: 'guard' }]] }, { start: 1, pre: [['t_supply', { tag: 'target' }]] }, { start: 2 }];
  const a = createGame(battle({ seats, goal: { k: 'destroy', targets: [{ seat: 1, hub: true }, { seat: 2, hub: true }], guards: [{ seat: 0, hub: true }] } }, players, { map: 'saltire' }));
  const b = createGame(battle({ seats, goal: { k: 'destroy', guards: [{ seat: 0, hub: true }], targets: [{ seat: 2, hub: true }, { seat: 1, hub: true }] } }, players, { map: 'saltire' }));
  assert.equal(hashGame(a), hashGame(b), 'the order of the references does not matter');
  assert.deepEqual(a.goal, b.goal);
  for (let i = 0; i < 1200; i++) { step(a); step(b); }
  assert.equal(hashGame(a), hashGame(b));
  assert.deepEqual(nonIntegers(a), []);
  assert.deepEqual(nonIntegers(goalState(a)), []);
  assert.deepEqual(nonIntegers(taggedHp(a)), []);
  // the goal is hashed: the same battle without it differs
  const c = createGame(battle({ seats }, players, { map: 'saltire' }));
  assert.notEqual(hashGame(c), hashGame(createGame(battle({ seats, goal: { k: 'destroy', targets: [{ seat: 1, hub: true }] } }, players, { map: 'saltire' }))));
});

test('taggedHp: each tag\'s summed health and shields as an integer percentage, the dead counting 0', () => {
  const g = createGame(battle({ seats: [{ start: 0, units: [['f_walker', 2, { tag: 'pair', hp: 50 }]] }, { start: 1 }] }));
  assert.equal(g.scenarioSkipped, 0);
  const w = g.ents.filter((e) => e.tag === 'pair');
  assert.equal(w.length, 2);
  assert.deepEqual(taggedHp(g), { pair: { n: 2, alive: 2, pct: 50 } });
  kill(g, w[0]);
  assert.deepEqual(taggedHp(g), { pair: { n: 2, alive: 1, pct: 25 } });
  // the step sweeps the dead one out of game.byId: it still counts at its full health in the total
  step(g);
  assert.ok(!g.byId.has(w[0].id));
  assert.deepEqual(taggedHp(g), { pair: { n: 2, alive: 1, pct: 25 } });
  assert.equal(w[1].hp, Math.floor(TYPES.f_walker.hp / 2));
  kill(g, w[1]);
  step(g);
  assert.deepEqual(taggedHp(g), { pair: { n: 2, alive: 0, pct: 0 } });
  assert.deepEqual(nonIntegers(g.tagMax), []);
});

test('eventTags: the enemy mechanics met, from real events only (docs/CHAPTER2.md 6.3)', () => {
  const g = createGame(battle({ seats: [{ start: 0 }, { start: 1 }] }, [P('forge', 0), P('thorn', 1)]));
  const evs = [
    { k: 'cast', ab: 'rotsap', owner: 1 }, { k: 'shot', fx: 'pod', owner: 1 }, { k: 'shot', fx: 'burr', owner: 1 },
    { k: 'cast', ab: 'brace', owner: 0 }, // your own: nothing
    { k: 'shot', fx: 'rifle', owner: 1 }, // a Classic shot: nothing
    { k: 'mode', t: 'l_helio', owner: 1 }, { k: 'mode', t: 'l_helio', owner: 1, done: 1 },
  ];
  assert.deepEqual([...eventTags(g, evs, 0)].sort(), ['brambles', 'burrs', 'rotted', 'unfold']);
  assert.deepEqual([...eventTags(g, evs, 1)], [], 'seat 1 met nothing of its own');
});

test('a goal ends a computer-only game by itself (survive), so a battle never runs past its timer', () => {
  const g = createGame(battle({ seats: [{ start: 0 }, { start: 1 }], goal: { k: 'survive', sec: 60 } }, [P('forge', 0, 'normal'), P('thorn', 1, 'hard')]));
  stepTo(g, 5000);
  assert.ok(g.over);
  assert.ok(g.tick <= 1200);
  assert.equal(g.winner, g.players[0].alive ? 0 : 1);
  assert.ok(ofType(g, 'f_hub', 0).length >= 1);
});
