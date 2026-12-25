// Unit tactics of the Hard computer player (src/sim/ai.js "unit tactics", docs/DESIGN.md 2.7): focus fire without
// overkill, healing retreats, kiting, spreading against splash, and that Easy and Normal play exactly as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyCommand, step, hashGame, _test, TYPES } from '../src/sim/game.js';
import { newAi, tacticsOnly, utilityOnly } from '../src/sim/ai.js';
import { TILE } from '../src/sim/math.js';
import { setRect } from '../src/sim/path.js';
import { buildBattle, fixtureState } from '../src/campaign/setup.js';
import { newGame, unit, building, clearUnits, arena } from './sim-helpers.js';

const MIN = 1200;

/** two seats on Four Winds with their start units cleared, an open arena, and a Hard tactics state for seat 0 */
function setup(fa = 'forge', fb = 'forge') {
  const g = newGame({ map: 'winds', factions: [fa, fb] });
  clearUnits(g, 0); clearUnits(g, 1);
  const { tx: ax, ty: ay } = arena(g, 16, 12, 20);
  const ai = newAi('hard', 1, 0);
  const tx = (ax + 14) * TILE, ty = (ay + 6) * TILE;
  Object.assign(ai.mem, { init: true, mode: 'attack', tx, ty, rx: ax * TILE, ry: ty, st: 0, pend: [] });
  return { g, ai, ax, ay };
}

/** run the tactics pass once (after a step, so the spatial hash is current); returns the commands it issued */
function tactics(g, ai) {
  step(g);
  const cmds = [];
  tacticsOnly(g, 0, ai, (c) => { cmds.push(c); applyCommand(g, 0, c); });
  return cmds;
}

test('ranged units focus a damaged enemy with just enough fire to kill it, the rest take the next target', () => {
  const { g, ai, ax, ay } = setup();
  const mine = [0, 1, 2, 3].map((i) => unit(g, 'f_rifle', 0, ax + 2, ay + 4 + i));
  for (const u of mine) u.cd = 30; // reloading: nobody fires during the step before the tactics pass
  const weak = unit(g, 'f_rifle', 1, ax + 6, ay + 5);
  weak.hp = 10; // two hits of 6 kill it
  const full = [unit(g, 'f_rifle', 1, ax + 6, ay + 6), unit(g, 'f_rifle', 1, ax + 6, ay + 4)];
  // everyone is in a fight: give each of mine the full-health enemy as its current target
  for (const u of mine) { u.target = full[0].id; }
  const cmds = tactics(g, ai);
  const at = (id) => cmds.filter((c) => c.t === 'attack' && c.target === id).flatMap((c) => c.ids);
  assert.equal(at(weak.id).length, 2, `two riflemen on the damaged one: ${JSON.stringify(cmds)}`);
  for (const u of mine) {
    if (at(weak.id).includes(u.id)) continue;
    const o = u.orders[0];
    const t = o && o.k === 'attack' && o.target ? o.target : u.target;
    assert.ok(full.some((f) => f.id === t), 'the others fire at a full-health enemy, not at the one already dying');
  }
  // every changed target comes with a queued attack-move back to the army's objective
  for (const c of cmds.filter((x) => x.t === 'attack' && x.target)) assert.ok(cmds.some((x) => x.t === 'attack' && x.q === true && x.ids.join() === c.ids.join()));
});

test('a badly damaged unit that heals walks out of the fight and comes back healed', () => {
  const { g, ai, ax, ay } = setup('lumen', 'forge');
  const hurt = unit(g, 'l_lancer', 0, ax + 3, ay + 5);
  hurt.hp = 20; hurt.sh = 0; // 20 of 160
  const friends = [0, 1, 2].map((i) => unit(g, 'l_lancer', 0, ax + 3, ay + 6 + i));
  const foe = unit(g, 'f_walker', 1, ax + 7, ay + 5);
  applyCommand(g, 1, { t: 'attack', ids: [foe.id], target: hurt.id });
  for (const u of [hurt, ...friends, foe]) { u.target = u === foe ? hurt.id : foe.id; u.cd = 30; } // in the fight, reloading
  const cmds = tactics(g, ai);
  assert.ok(cmds.some((c) => c.t === 'move' && c.ids.includes(hurt.id)), JSON.stringify(cmds));
  assert.ok(ai.mem.rt[hurt.id] !== undefined, 'remembered as healing');
  // healed (shields back): it returns with an attack-move
  hurt.hp = 80; hurt.sh = 80;
  const back = tactics(g, ai);
  assert.ok(back.some((c) => c.t === 'attack' && !c.target && c.ids.includes(hurt.id)), JSON.stringify(back));
  assert.equal(ai.mem.rt[hurt.id], undefined);
});

test('a Lumen unit whose health cannot grow back returns as soon as its shields are full', () => {
  const { g, ai, ax, ay } = setup('lumen', 'forge');
  const hurt = unit(g, 'l_lancer', 0, ax + 3, ay + 5);
  hurt.hp = 20; hurt.sh = 0;
  [0, 1, 2].forEach((i) => unit(g, 'l_lancer', 0, ax + 3, ay + 6 + i));
  const foe = unit(g, 'f_rifle', 1, ax + 7, ay + 5);
  applyCommand(g, 1, { t: 'attack', ids: [foe.id], target: hurt.id });
  hurt.target = foe.id; hurt.cd = 30;
  tactics(g, ai);
  assert.ok(ai.mem.rt[hurt.id] !== undefined, 'pulled out');
  hurt.sh = 79;
  tactics(g, ai);
  assert.ok(ai.mem.rt[hurt.id] !== undefined, 'still waiting one point short of full shields');
  hurt.sh = 80; // 100 of 160: below the general 80 %, but nothing more will grow back
  const back = tactics(g, ai);
  assert.equal(ai.mem.rt[hurt.id], undefined);
  assert.ok(back.some((c) => c.t === 'attack' && !c.target && c.ids.includes(hurt.id)), JSON.stringify(back));
});

/** a damaged Walker with three friends under Spitter fire, `far` tiles from the arena's left edge */
function hurtWalker(far) {
  const s = setup('forge', 'thorn');
  s.g.players[0].ore = 500;
  const walker = unit(s.g, 'f_walker', 0, s.ax + far, s.ay + 6);
  walker.hp = 40;
  [0, 1, 2].forEach((i) => unit(s.g, 'f_walker', 0, s.ax + far, s.ay + 8 + i));
  const foe = unit(s.g, 't_spitter', 1, s.ax + far + 3, s.ay + 6);
  applyCommand(s.g, 1, { t: 'attack', ids: [foe.id], target: walker.id });
  walker.target = foe.id; walker.cd = 30;
  return { ...s, walker, foe };
}

test('a damaged Forge machine walks to a nearby base and comes back only when an engineer has fully repaired it', () => {
  const { g, ai, ax, ay, walker, foe } = hurtWalker(12);
  const yard = building(g, 'f_hub', 0, ax + 1, ay + 1);
  const eng = unit(g, 'f_worker', 0, ax + 6, ay + 2);
  const cmds = tactics(g, ai);
  const mv = cmds.find((c) => c.t === 'move' && c.ids.includes(walker.id));
  assert.ok(mv, JSON.stringify(cmds));
  assert.ok(Math.abs(mv.x - yard.x) <= 5 * TILE && Math.abs(mv.y - yard.y) <= 5 * TILE, 'to the base');
  _test.kill(g, foe, -1);
  let repaired = false, backAt = 0;
  for (let i = 0; i < 60 * 20 && !backAt; i++) {
    step(g);
    if (eng.orders[0] && eng.orders[0].k === 'repair') repaired = true;
    if (g.tick % 10 === 0) { tacticsOnly(g, 0, ai, (c) => applyCommand(g, 0, c)); if (ai.mem.rt[walker.id] === undefined) backAt = g.tick; }
  }
  assert.ok(repaired, 'an engineer repaired it');
  assert.ok(backAt, 'and it went back');
  assert.equal(walker.hp, TYPES.f_walker.hp, 'fully repaired');
});

test('far from every base a damaged Forge machine stays in the fight (it could not be repaired)', () => {
  const { g, ai, walker } = hurtWalker(12);
  const cmds = tactics(g, ai);
  assert.ok(!cmds.some((c) => c.t === 'move' && c.ids.includes(walker.id)), JSON.stringify(cmds));
  assert.equal(ai.mem.rt[walker.id], undefined);
});

test('a unit that cannot heal, or would be run down by a faster melee unit, stays in the fight', () => {
  const { g, ai, ax, ay } = setup('forge', 'thorn');
  const rifle = unit(g, 'f_rifle', 0, ax + 3, ay + 5); // Forge infantry is not repaired
  rifle.hp = 5;
  const walkers = [0, 1, 2].map((i) => unit(g, 'f_walker', 0, ax + 3, ay + 7 + i));
  walkers[0].hp = 30; // a machine (repairable), but a Skitter is faster
  const sk = unit(g, 't_skitter', 1, ax + 4, ay + 5);
  const sk2 = unit(g, 't_skitter', 1, ax + 4, ay + 7);
  applyCommand(g, 1, { t: 'attack', ids: [sk.id], target: rifle.id });
  applyCommand(g, 1, { t: 'attack', ids: [sk2.id], target: walkers[0].id });
  for (const u of [rifle, ...walkers]) { u.target = sk.id; u.cd = 30; }
  const cmds = tactics(g, ai);
  assert.ok(!sk.dead && !sk2.dead && !rifle.dead && !walkers[0].dead);
  assert.ok(!cmds.some((c) => c.t === 'move' && (c.ids.includes(rifle.id) || c.ids.includes(walkers[0].id))), JSON.stringify(cmds));
  assert.deepEqual(ai.mem.rt, {});
});

test('a ranged unit chased by a melee unit that is no faster steps back while reloading', () => {
  const { g, ai, ax, ay } = setup('lumen', 'lumen');
  const lancer = unit(g, 'l_lancer', 0, ax + 4, ay + 5);
  const warden = unit(g, 'l_warden', 1, ax + 6, ay + 5); // same speed as the Lancer, melee
  applyCommand(g, 1, { t: 'attack', ids: [warden.id], target: lancer.id });
  step(g);
  lancer.target = warden.id; lancer.cd = 15;
  const cmds = tactics(g, ai);
  const mv = cmds.find((c) => c.t === 'move' && c.ids.includes(lancer.id));
  assert.ok(mv, JSON.stringify(cmds));
  const d2 = (x, y) => (x - warden.x) ** 2 + (y - warden.y) ** 2;
  assert.ok(d2(mv.x, mv.y) > d2(lancer.x, lancer.y), 'away from the Warden');
  // about to fire again: no step back (same tick, so the spatial hash still holds)
  lancer.cd = 3;
  lancer.orders.length = 0;
  lancer.target = warden.id;
  const again = [];
  tacticsOnly(g, 0, ai, (c) => again.push(c));
  assert.ok(!again.some((c) => c.t === 'move' && c.ids.includes(lancer.id)), JSON.stringify(again));
});

test('Deep Tier M5: a Rifleman chased by a Carillon (close, no faster) steps back while reloading', () => {
  const { g, ai, ax, ay } = setup('forge', 'lumen');
  g.tech = 'deep';
  const r = unit(g, 'f_rifle', 0, ax + 4, ay + 5);
  const c = unit(g, 'l_carillon', 1, ax + 6, ay + 5);
  applyCommand(g, 1, { t: 'attack', ids: [c.id], target: r.id });
  step(g);
  r.target = c.id; r.cd = 15;
  const cmds = tactics(g, ai);
  const mv = cmds.find((x) => x.t === 'move' && x.ids.includes(r.id));
  assert.ok(mv, JSON.stringify(cmds));
  assert.ok((mv.x - c.x) ** 2 + (mv.y - c.y) ** 2 > (r.x - c.x) ** 2 + (r.y - c.y) ** 2, 'away from the Carillon');
});

test('Deep Tier M5: Hard tactics leave an anchored or switching Jackrig alone; utility() anchors against flyers and packs 3 s after they left', () => {
  const { g, ai, ax, ay } = setup('forge', 'thorn');
  g.tech = 'deep';
  const o = unit(g, 'f_outrig', 0, ax + 4, ay + 5);
  const w = unit(g, 't_wasp', 1, ax + 10, ay + 5);
  w.orders.push({ k: 'hold' });
  o.orders.push({ k: 'amove', x: (ax + 14) * TILE, y: (ay + 5) * TILE });
  step(g);
  const cmds = [];
  utilityOnly(g, 0, ai, (c) => { cmds.push(c); applyCommand(g, 0, c); });
  assert.deepEqual(cmds, [{ t: 'cast', ab: 'mode', ids: [o.id], dir: 1 }], 'anchors when a flyer is near and no ground unit');
  assert.equal(o.orders[0].k, 'mode');
  // switching, then anchored and shooting: the tactics give it no order
  o.lastHit = g.tick;
  assert.ok(!tactics(g, ai).some((c) => c.ids && c.ids.includes(o.id)), 'no tactics order while switching');
  // (the computer thinks every 10 ticks; while the flyer stays it keeps the Jackrig anchored)
  for (let i = 0; i < 60; i++) { step(g); if (i % 10 === 0) utilityOnly(g, 0, ai, (c) => assert.fail(JSON.stringify(c))); }
  assert.equal(o.t, 'f_outrig_d');
  o.lastHit = g.tick;
  assert.ok(!tactics(g, ai).some((c) => c.ids && c.ids.includes(o.id)), 'no tactics order while anchored');
  // the flyer leaves: packed only after 3 s
  _test.kill(g, w, -1);
  const packs = [];
  for (let i = 0; i < 80; i++) { step(g); if (i % 10 === 0) utilityOnly(g, 0, ai, (c) => { packs.push([i, c]); applyCommand(g, 0, c); }); }
  assert.equal(packs.length, 1, JSON.stringify(packs));
  assert.ok(packs[0][0] >= 50, `packed ${packs[0][0]} ticks after the flyer left`);
  assert.deepEqual(packs[0][1], { t: 'cast', ab: 'mode', ids: [o.id], dir: -1 });
});

test('Deep Tier M5 review: utility() never anchors a Jackrig the army sends somewhere (a move: retreat, rally) or pulled out to heal', () => {
  const { g, ai, ax, ay } = setup('forge', 'thorn');
  g.tech = 'deep';
  const o = unit(g, 'f_outrig', 0, ax + 8, ay + 5);
  const w = unit(g, 't_wasp', 1, ax + 12, ay + 5);
  w.orders.push({ k: 'hold' }); w.hp = 100000;
  applyCommand(g, 0, { t: 'move', ids: [o.id], x: ax * TILE, y: (ay + 5) * TILE });
  const x0 = o.x;
  // the computer re-issues its walk and runs utility() every 10 ticks (Hard's holdHome did this: anchor, move, anchor ...)
  for (let i = 0; i < 100; i++) { step(g); if (i % 10 === 0) utilityOnly(g, 0, ai, (c) => assert.fail(`anchored a walking unit: ${JSON.stringify(c)}`)); }
  assert.ok(x0 - o.x > 4 * TILE, 'it walked on');
  // pulled out to heal (ai.mem.rt), standing still: left alone too
  o.orders.length = 0;
  w.x = o.x + 5 * TILE; w.y = o.y;
  ai.mem.rt = { [o.id]: 1 };
  step(g);
  utilityOnly(g, 0, ai, (c) => assert.fail(`anchored a healing unit: ${JSON.stringify(c)}`));
  delete ai.mem.rt;
  // with neither, it anchors
  const cmds = [];
  utilityOnly(g, 0, ai, (c) => cmds.push(c));
  assert.deepEqual(cmds, [{ t: 'cast', ab: 'mode', ids: [o.id], dir: 1 }]);
});

test('a ranged unit a splash weapon aims at steps away from its close neighbours', () => {
  const { g, ai, ax, ay } = setup('forge', 'forge');
  const a = unit(g, 'f_rifle', 0, ax + 3, ay + 5);
  unit(g, 'f_rifle', 0, ax + 3, ay + 6);
  const gren = unit(g, 'f_gren', 1, ax + 8, ay + 5);
  applyCommand(g, 1, { t: 'attack', ids: [gren.id], target: a.id });
  step(g);
  a.target = gren.id; a.cd = 10;
  const cmds = tactics(g, ai);
  const mv = cmds.find((c) => c.t === 'move' && c.ids.includes(a.id));
  assert.ok(mv, JSON.stringify(cmds));
  assert.ok(mv.y < a.y, 'away from the neighbour below');
});

// ---------------------------------------------------------------- close range (docs/ADVANCED.md M2, BALANCE.md 9)

/** the target a unit is sent at by the tactics pass (an attack order with a target), or 0 */
const sentAt = (cmds, u) => { const c = cmds.find((x) => x.t === 'attack' && x.target && x.ids.includes(u.id)); return c ? c.target : 0; };

test('a melee unit takes a weaker enemy it can catch a few tiles away over the one it is walking at', () => {
  const { g, ai, ax, ay } = setup('thorn', 'forge');
  const th = unit(g, 't_ravager', 0, ax + 4, ay + 6);
  const far = unit(g, 'f_walker', 1, ax + 10, ay + 6); // its current target, 6 tiles off
  const soft = unit(g, 'f_rifle', 1, ax + 6, ay + 4); // slower than a Thrasher, about 2 tiles past its reach
  soft.hp = 12;
  th.target = far.id;
  const cmds = tactics(g, ai);
  assert.equal(sentAt(cmds, th), soft.id, JSON.stringify(cmds));
  assert.ok(cmds.some((c) => c.t === 'attack' && c.q === true && c.ids.includes(th.id)), 'then back to the attack-move');
});

test('a melee unit does not go for an enemy as fast as itself that it does not touch (it would be kited)', () => {
  const { g, ai, ax, ay } = setup('thorn', 'lumen');
  const th = unit(g, 't_ravager', 0, ax + 4, ay + 6);
  const lancer = unit(g, 'l_lancer', 1, ax + 6, ay + 5); // as fast as a Thrasher, 2 tiles off
  lancer.sh = 0; lancer.hp = 20; // and nearly dead: the best target if it could be caught
  const strider = unit(g, 'l_strider', 1, ax + 7, ay + 7); // slower, about 2.5 tiles off
  th.target = lancer.id;
  const cmds = tactics(g, ai);
  assert.equal(sentAt(cmds, th), strider.id, JSON.stringify(cmds));
  // once the Lancer is in its reach it is a target like any other
  const g2 = setup('thorn', 'lumen');
  const th2 = unit(g2.g, 't_ravager', 0, g2.ax + 4, g2.ay + 6);
  const l2 = unit(g2.g, 'l_lancer', 1, g2.ax + 5, g2.ay + 6);
  l2.sh = 0; l2.hp = 20;
  unit(g2.g, 'l_strider', 1, g2.ax + 7, g2.ay + 8);
  const cmds2 = tactics(g2.g, g2.ai);
  const t2 = sentAt(cmds2, th2) || th2.target;
  assert.equal(t2, l2.id, JSON.stringify(cmds2));
});

test('Deep Tier M5: a Hard Carillon (close) uses the melee rule: it takes a melee enemy it can catch past its ring, never a faster one it does not touch', () => {
  // docs/ADVANCED.md 7.1: the close flag makes the Carillon a melee unit for Hard, so it looks 3 tiles past its reach
  // at enemies it can catch (slower, or melee) and walks straight to them
  const { g, ai, ax, ay } = setup('lumen', 'thorn');
  g.tech = 'deep';
  const c = unit(g, 'l_carillon', 0, ax + 4, ay + 6);
  const far = unit(g, 't_spitter', 1, ax + 11, ay + 6); // its current target, out of reach and as fast as it
  const th = unit(g, 't_ravager', 1, ax + 8, ay + 5); // a melee unit about 1.5 tiles past its reach
  th.hp = 40;
  c.target = far.id;
  const cmds = tactics(g, ai);
  assert.equal(sentAt(cmds, c), th.id, JSON.stringify(cmds));
  // a faster ranged enemy (a Burrback, 3.8) just past its reach is left alone: it would be kited
  const g2 = setup('lumen', 'thorn');
  g2.g.tech = 'deep';
  const c2 = unit(g2.g, 'l_carillon', 0, g2.ax + 4, g2.ay + 6);
  const b2 = unit(g2.g, 't_burr', 1, g2.ax + 8, g2.ay + 6);
  b2.hp = 10;
  const sp2 = unit(g2.g, 't_spitter', 1, g2.ax + 11, g2.ay + 6);
  c2.target = sp2.id;
  const cmds2 = tactics(g2.g, g2.ai);
  assert.notEqual(sentAt(cmds2, c2), b2.id, JSON.stringify(cmds2));
});

test('a melee unit takes a tower or a worker only when it touches it', () => {
  // in a fight (hit just now) with nothing else around: a tower or a worker within its look is not walked to
  for (const [type, isBuilding, dx] of [['f_turret', true, 2], ['f_worker', false, 3]]) {
    const { g, ai, ax, ay } = setup('thorn', 'forge');
    const th = unit(g, 't_ravager', 0, ax + 4, ay + 6);
    if (isBuilding) building(g, type, 1, ax + 4 + dx, ay + 5); else unit(g, type, 1, ax + 4 + dx, ay + 6); // 1.5-2 tiles off
    th.lastHit = g.tick + 1;
    const cmds = tactics(g, ai);
    assert.ok(!sentAt(cmds, th), `${type}: ${JSON.stringify(cmds)}`);
  }
});

test('a melee unit takes the enemy it touches over a slightly weaker one it would walk two tiles to', () => {
  const { g, ai, ax, ay } = setup('thorn', 'forge');
  const th = unit(g, 't_ravager', 0, ax + 4, ay + 6);
  const far = unit(g, 'f_rifle', 1, ax + 7, ay + 6); // about 2 tiles past its reach, slower: catchable
  const near = unit(g, 'f_rifle', 1, ax + 4, ay + 7); // touching
  far.hp = Math.floor((near.hp * 4) / 5); // the better target, were it not for the walk
  th.lastHit = g.tick + 1;
  const cmds = tactics(g, ai);
  assert.equal(sentAt(cmds, th), near.id, JSON.stringify(cmds));
});

test('a melee unit does not walk around a wall to an enemy that is close in a straight line', () => {
  const { g, ai, ax, ay } = setup('thorn', 'forge');
  const th = unit(g, 't_ravager', 0, ax + 4, ay + 6);
  const soft = unit(g, 'f_rifle', 1, ax + 6, ay + 6); // the best target 2 tiles off, behind a wall
  soft.hp = 12;
  setRect(g.P, ax + 5, ay + 2, 1, 9, true); // a wall 9 tiles long between them
  th.lastHit = g.tick + 1;
  const cmds = tactics(g, ai);
  assert.ok(!sentAt(cmds, th), JSON.stringify(cmds));
  // without the wall it goes
  const open = setup('thorn', 'forge');
  const th2 = unit(open.g, 't_ravager', 0, open.ax + 4, open.ay + 6);
  unit(open.g, 'f_rifle', 1, open.ax + 6, open.ay + 6).hp = 12;
  th2.lastHit = open.g.tick + 1;
  assert.ok(sentAt(tactics(open.g, open.ai), th2));
});

test('a melee unit still walking to its target leaves the kill to a shooter in range', () => {
  const { g, ai, ax, ay } = setup('thorn', 'forge');
  const th = unit(g, 't_ravager', 0, ax + 4, ay + 6); // processed first (lower id)
  const sp = unit(g, 't_spitter', 0, ax + 4, ay + 9);
  const weak = unit(g, 'f_rifle', 1, ax + 7, ay + 7); // ~2.4 tiles past the Thrasher's reach; one Spitter shot kills it
  weak.hp = 10;
  const full = unit(g, 'f_rifle', 1, ax + 8, ay + 10); // in the Spitter's range only
  th.target = full.id; sp.target = full.id; th.cd = 30; sp.cd = 30;
  const cmds = tactics(g, ai);
  assert.equal(sentAt(cmds, th), weak.id, JSON.stringify(cmds));
  assert.equal(sentAt(cmds, sp), weak.id, 'the Spitter is not kept off the weak Rifleman by the Thrasher walking there');
});

test('the campaign\'s Apex (fxHard: false) plays Hard as before M2: a melee unit takes only enemies it touches', () => {
  const { g, ai, ax, ay } = setup('thorn', 'forge');
  ai.lv.fxHard = false;
  const th = unit(g, 't_ravager', 0, ax + 4, ay + 6);
  const far = unit(g, 'f_walker', 1, ax + 10, ay + 6);
  unit(g, 'f_rifle', 1, ax + 6, ay + 4).hp = 12; // the target the doctrine's look would take
  th.target = far.id;
  assert.ok(!sentAt(tactics(g, ai), th));
});

test('the Chapter 1 finale (Deepbriar, Apex) plays exactly as before Deep Tier M2 (recorded hashes)', () => {
  // recorded with the code from before M2 (ccd5e21): the two-door finale, the commander's seat a Normal computer
  // player as in campaignsim. Chapter 1 keeps its tuned numbers (docs/CAMPAIGN.md 9.3).
  const N = ['cinder', 'tallow', 'brink', 'sunder', 'rootfall'];
  const { setup: s0 } = buildBattle(fixtureState({ hold: [...N, 'gate'], bloom: 1, gather: 0, seed: 1 }), { op: 'assault', sys: 'deepbriar' });
  const setupDef = structuredClone(s0);
  setupDef.players[0].ai = 'normal';
  const g = createGame(setupDef);
  const got = [];
  while (!g.over && g.tick < 8 * MIN) { step(g); if (g.tick % (2 * MIN) === 0) got.push(hashGame(g)); }
  assert.deepEqual(got, [2537857013, 3091038325, 2838581434, 1205674437]);
});

/**
 * Hard Thornkin: a Thrasher `ahead` tiles in front of three Spitters and a Thrasher, its target (a Lumen Warden, a
 * melee front line, unless `foeType` says otherwise) 3 tiles further on
 */
function paceCase(ahead, foeType = 'l_warden') {
  const s = setup('thorn', 'lumen');
  const { g, ax, ay } = s;
  const back = [0, 1, 2].map((i) => unit(g, 't_spitter', 0, ax + 2, ay + 4 + i));
  back.push(unit(g, 't_ravager', 0, ax + 2, ay + 7));
  const lead = unit(g, 't_ravager', 0, ax + 2 + ahead, ay + 6);
  const foe = unit(g, foeType, 1, ax + 5 + ahead, ay + 6);
  lead.target = foe.id;
  return { ...s, lead, foe, back };
}

test('Hard Thornkin: a melee unit that ran ahead of its army towards a melee front line or a worker falls back to it', () => {
  const { g, ai, lead, back } = paceCase(7);
  const off = paceCase(7);
  off.ai.lv.fxHard = false;
  assert.ok(!tactics(off.g, off.ai).some((c) => c.t === 'move' && c.ids.includes(off.lead.id)), 'not without the doctrine');
  const cmds = tactics(g, ai);
  const mv = cmds.find((c) => c.t === 'move' && c.ids.includes(lead.id));
  assert.ok(mv, JSON.stringify(cmds));
  const cx = back.reduce((a, u) => a + u.x, 0) / back.length;
  assert.ok(Math.abs(mv.x - cx) < Math.abs(lead.x - cx), 'towards its friends');
  assert.ok(cmds.some((c) => c.t === 'attack' && c.q === true && c.ids.includes(lead.id)), 'and resumes the attack-move');
  // with the army close behind it goes on
  const near = paceCase(2);
  const again = tactics(near.g, near.ai);
  assert.ok(!again.some((c) => c.t === 'move' && c.ids.includes(near.lead.id)), JSON.stringify(again));
  // a ranged target is not waited for: under fire, arriving early costs less than waiting (BALANCE.md 9)
  const ranged = paceCase(7, 'l_lancer');
  const r = tactics(ranged.g, ranged.ai);
  assert.ok(!r.some((c) => c.t === 'move' && c.ids.includes(ranged.lead.id)), JSON.stringify(r));
  // a worker is (its short reach makes it "melee"): a lone unit does not run into the enemy's mineral line ahead of
  // its army (BALANCE.md 9: worth about 6 points against Normal Lumen)
  const wk = paceCase(7, 'l_worker');
  const k = tactics(wk.g, wk.ai);
  assert.ok(k.some((c) => c.t === 'move' && c.ids.includes(wk.lead.id)), JSON.stringify(k));
});

test('pacing is Thornkin\'s: a Lumen Warden ahead of its army keeps going', () => {
  const { g, ai, ax, ay } = setup('lumen', 'thorn');
  [0, 1, 2].forEach((i) => unit(g, 'l_lancer', 0, ax + 2, ay + 4 + i));
  const w = unit(g, 'l_warden', 0, ax + 9, ay + 6);
  const foe = unit(g, 't_ravager', 1, ax + 12, ay + 6); // a melee target, which a Thornkin unit would wait for
  w.target = foe.id;
  const cmds = tactics(g, ai);
  assert.ok(!cmds.some((c) => c.t === 'move' && c.ids.includes(w.id)), JSON.stringify(cmds));
});

/** a Spitter (or a Lumen Lancer) at `pct` % health that a Rifleman aims at, reloading */
function dodgeCase(fa, type, pct) {
  const s = setup(fa, 'forge');
  const { g, ax, ay } = s;
  const u = unit(g, type, 0, ax + 4, ay + 6);
  const T = TYPES[type];
  const max = T.hp + (T.shields || 0);
  u.sh = 0; u.hp = Math.floor((max * pct) / 100);
  const rifle = unit(g, 'f_rifle', 1, ax + 8, ay + 6);
  applyCommand(g, 1, { t: 'attack', ids: [rifle.id], target: u.id });
  step(g);
  u.target = rifle.id; u.cd = 12;
  return { ...s, u, rifle };
}

test('Hard Thornkin: a hurt Spitter a ranged enemy aims at steps out of its reach while reloading', () => {
  const { g, ai, u, rifle } = dodgeCase('thorn', 't_spitter', 50);
  const cmds = tactics(g, ai);
  const mv = cmds.find((c) => c.t === 'move' && c.ids.includes(u.id));
  assert.ok(mv, JSON.stringify(cmds));
  const d2 = (x, y) => (x - rifle.x) ** 2 + (y - rifle.y) ** 2;
  assert.ok(d2(mv.x, mv.y) > d2(u.x, u.y), 'away from the Rifleman');
  // healthy, about to fire, or another faction: it stays
  const fresh = dodgeCase('thorn', 't_spitter', 90);
  assert.ok(!tactics(fresh.g, fresh.ai).some((c) => c.t === 'move' && c.ids.includes(fresh.u.id)));
  const loaded = dodgeCase('thorn', 't_spitter', 50);
  loaded.u.cd = 3;
  const out = [];
  tacticsOnly(loaded.g, 0, loaded.ai, (c) => out.push(c));
  assert.ok(!out.some((c) => c.t === 'move' && c.ids.includes(loaded.u.id)), JSON.stringify(out));
  const lumen = dodgeCase('lumen', 'l_lancer', 50);
  assert.ok(!tactics(lumen.g, lumen.ai).some((c) => c.t === 'move' && c.ids.includes(lumen.u.id)));
  // the campaign's Apex commander plays Hard without the doctrine (aiTune fxHard: false)
  const apex = dodgeCase('thorn', 't_spitter', 50);
  apex.ai.lv.fxHard = false;
  assert.ok(!tactics(apex.g, apex.ai).some((c) => c.t === 'move' && c.ids.includes(apex.u.id)));
});

test('Easy and Normal play exactly as before the Hard tactics (recorded hashes)', () => {
  // recorded with the computer player from before the Hard unit tactics (and the unit numbers of the 2026-12-22 balance
  // pass in data.js); Easy and Normal must not change. Re-record only when unit numbers or other sim rules change.
  const cases = [
    [{ seed: 21, map: 'duel', players: [{ faction: 'forge', ai: 'normal' }, { faction: 'thorn', ai: 'normal' }] }, 8, [3254452463, 3448157035, 3201190661, 2048299247]],
    [{ seed: 23, map: 'winds', players: [{ faction: 'thorn', ai: 'normal' }, { faction: 'lumen', ai: 'easy' }, { faction: 'forge', ai: 'normal' }, { faction: 'lumen', ai: 'normal' }] }, 6, [1380673784, 932507697, 187473254]],
  ];
  for (const [setupDef, min, want] of cases) {
    const g = createGame(setupDef);
    const got = [];
    while (!g.over && g.tick < min * MIN) { step(g); if (g.tick % (2 * MIN) === 0) got.push(hashGame(g)); }
    assert.deepEqual(got, want, setupDef.map);
  }
});

test('Hard plays as recorded (Deep Tier M2, Classic and Deep Tier): later milestones must not change these', () => {
  // recorded 2026-12-22 after the Hard close-range tactics and their review fixes (docs/ADVANCED.md M2). Re-record
  // only with an intended change to the Hard computer player or to the rules, and say so in docs/BALANCE.md. The two
  // 12-minute Thornkin-Lumen games change when pacing (rule 7) is off or leaves out workers.
  const tl = [{ faction: 'thorn', ai: 'hard' }, { faction: 'lumen', ai: 'hard' }];
  const cases = [
    [{ seed: 31, map: 'duel', players: [{ faction: 'thorn', ai: 'hard' }, { faction: 'forge', ai: 'hard' }] }, 8, [3133795348, 3447947009, 2894267756, 189833893]],
    [{ seed: 32, map: 'crossing', players: [{ faction: 'lumen', ai: 'hard' }, { faction: 'thorn', ai: 'normal' }] }, 8, [1779491691, 90936953, 4154115554, 1339320938]],
    [{ seed: 37, map: 'crossing', players: tl }, 12, [1875813429, 2435357944, 2957560645, 1353597349, 2504960837, 3151568622]],
    // Deep Tier, re-recorded for M3 (tier 3 and research) and for M4 (casters: Lumen trains Cantors at 3:26 and 4:20
    // and casts Shatter Tone from 7:45; Hard Thornkin trains no Grafter against Lumen, whose armour 1 gives Rotsap
    // nothing to take; Lumen wins at 9:14), and for the M4 completeness pass (Hard focuses support casters three times
    // as hard, BALANCE.md 14: Lumen wins at 9:04), and for the M4 review (Hard's tactics leave casters and their casts
    // alone, no two casts on one area, BALANCE.md 14.2: Lumen wins at 9:03). The first hash is M2's. Unchanged by M5:
    // Hard Thornkin fields no light melee unit and no flyer here, so neither side trains its utility unit. Re-recorded
    // for M6 (Hard's 3 s cast spacing, BALANCE.md 17): the first three checkpoints (to 6:00, before any cast) are
    // M4's; Lumen casts Shatter Tone from 7:45 as before and wins at 9:15. Re-recorded for the M6 completeness pass
    // (Hard Thornkin keeps its spacing near an enemy Cantor and does not walk out to regenerate while Seared,
    // BALANCE.md 17.1): the first three checkpoints are M4's, and Thornkin now holds and wins at 10:05
    [{ seed: 37, map: 'crossing', tech: 'deep', players: tl }, 12, [3615765132, 2950635490, 2167897057, 3150117328, 925747895]],
  ];
  for (const [setupDef, min, want] of cases) {
    const g = createGame(setupDef);
    const got = [];
    while (!g.over && g.tick < min * MIN) { step(g); if (g.tick % (2 * MIN) === 0) got.push(hashGame(g)); }
    assert.deepEqual(got, want, setupDef.map);
  }
});

test('Normal plays a Deep Tier game as recorded (M3: tier-3 structure, W/A III, faction research)', () => {
  // recorded 2026-12-22 for Deep Tier M3 (docs/ADVANCED.md 11.3), re-recorded 2026-12-23 (the M3 completeness pass:
  // Normal's tier-3 structure not before 10:00, the Crane Hall at 200/200; BALANCE.md 10) and again for the M3 review
  // (saving for Deep Tier research no longer holds back flux the computer does not have; BALANCE.md 10.2), and for M4
  // (casters; BALANCE.md 14). A 16-minute Normal Thornkin-Forge game on Ashen Crossing: Thornkin trains a Grafter at
  // 5:18 (Forge a Fitter at 5:21), finishes its Taproot at 11:01, researches Bark Hide, Weapons III and Carapace III
  // and casts Rotsap at 14:00; Forge finishes its Crane Hall at 13:56. The first two checkpoints (to 4:00, before any
  // caster) are the earlier recording's. Re-recorded for M5 (utility units, BALANCE.md 15): the first five
  // checkpoints (to 10:00) are M4's; Forge trains a Jackrig against the Thornkin Wasps at 11:55 and it anchors
  // at 13:46. Re-recorded for the M5 review (the Jackrig reacts to flyers within 10 tiles, not 12): the first six
  // checkpoints (to 12:00) are M5's; the Jackrig anchors at 13:50 and 14:35 for Wasps passing by and packs after them.
  // Re-recorded for M6 (siege, BALANCE.md 17): the first four checkpoints (to 8:00) are M5's; at 8:11 Forge builds
  // a Foundry where it built an Airstrip (the Breaker's weight counts for its producer once tier 3 is open), Thornkin
  // finishes its Taproot at 11:00 and trains Sowers at 14:08 and 15:45, Forge its Crane Hall at 13:29 and a Breaker
  // at 14:42. Re-recorded for the M6 review: the hash now also covers each delayed hit's weapon level, radius and
  // zone and each zone's owner; the game is the same (with the old hash formula all eight checkpoints match the M6
  // recording), only the last checkpoint, with a pod and a bramble patch alive, hashes differently.
  // Re-recorded for M7 (pinnacles, BALANCE.md 18): the first six checkpoints (to 12:00) are M6's; from 12:00 the
  // pinnacle is in Normal's mix, Forge finishes its Crane Hall at 13:29 and trains a Dockbarge at 15:46.
  // Re-recorded for the M7 review (the first utility unit goes ahead of the line units once it has work, as the
  // first siege unit does; BALANCE.md 18.2): the first six checkpoints (to 12:00) are M7's; Thornkin trains a
  // Burrback against the Forge Hawks at 14:22, and Forge, at 149 of 165 supply with 140 ore, trains no Dockbarge
  // before 16:00 (its Breaker at 14:42 as before).
  // Re-record only with an intended change to Deep Tier content or to the computer's Deep Tier play, and say so in
  // docs/BALANCE.md.
  const setupDef = { seed: 2, map: 'crossing', tech: 'deep', players: [{ faction: 'thorn', ai: 'normal' }, { faction: 'forge', ai: 'normal' }] };
  const want = [1114185665, 1534461777, 3824474605, 2410435664, 4140195597, 1963317644, 1835147160, 3521381140];
  const g = createGame(setupDef);
  const got = [];
  while (!g.over && g.tick < 16 * MIN) { step(g); if (g.tick % (2 * MIN) === 0) got.push(hashGame(g)); }
  assert.deepEqual(got, want);
});

test('Hard against Hard is deterministic, its memory stays plain integers, and pulled-out units come back healed', () => {
  const setupDef = { seed: 5, map: 'duel', players: [{ faction: 'lumen', ai: 'hard' }, { faction: 'thorn', ai: 'hard' }] };
  const ints = (v, path) => {
    if (typeof v === 'number') assert.ok(Number.isInteger(v), `${path} = ${v}`);
    else if (v && typeof v === 'object') for (const k of Object.keys(v)) ints(v[k], `${path}.${k}`);
  };
  const run = () => {
    const g = createGame(setupDef);
    const out = new Map(); // healing unit id -> its health and shields when it left
    let back = 0, skitters = 0;
    while (!g.over && g.tick < 9 * MIN) {
      step(g);
      for (const ev of g.events) if (ev.k === 'trained' && ev.t === 't_skitter') skitters++;
      for (const pl of g.players) {
        const rt = pl.ai.mem.rt || {};
        for (const k in rt) { const e = g.byId.get(Number(k)); if (e && !out.has(e.id)) out.set(e.id, e.hp + e.sh); }
      }
      for (const [id, hp0] of out) {
        const e = g.byId.get(id);
        if (!e || e.dead) { out.delete(id); continue; }
        if (g.players[e.owner].ai.mem.rt[id] === undefined) { if (e.hp + e.sh >= hp0 * 2) back++; out.delete(id); }
      }
    }
    const mem = g.players.map((x) => x.ai.mem);
    ints(mem, 'mem');
    // Hard Thornkin train no Skitters (FX.thorn.hard: focus fire picks them off before they reach anything)
    assert.equal(skitters, 0);
    return [g.tick, hashGame(g), JSON.stringify(mem), back];
  };
  const a = run();
  assert.deepEqual(a, run());
  assert.ok(a[3] > 0, 'some unit was pulled out of a fight and came back with at least twice its health');
});
