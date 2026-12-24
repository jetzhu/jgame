// Utility units (docs/ADVANCED.md 3.10, 4.1-4.3, milestone M5): the form switch by type swap (deploy and pack:
// health, supply, e.t in the hash, pack-first keeping the queue, no push, no chase, no leash, Hold freezes the form),
// the Jackrig's automatic anchoring, the Burrback's on-hit slow, the Carillon's Ring with its falloff, Quick
// Anchors and Clinging Burrs, and patrol with deployed forms (docs/AUTOMATION.md 2.2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyCommand, hashGame, speedOf, canTrain, _test, TYPES } from '../src/sim/game.js';
import { UPGRADES } from '../src/sim/data.js';
import { refreshTypes } from '../src/sim/game.js';
import { isForm, PACK_AFTER } from '../src/sim/abilities.js';
import { TILE, sec, tiles } from '../src/sim/math.js';
import { autoStatus } from '../src/client/routes.js';
import { cardSlots, MODE_SLOT, traitsOf } from '../src/client/card.js';
import { unit, building, arena, run, clearUnits } from './sim-helpers.js';

const HALFT = TILE / 2;
const at = (n) => n * TILE + HALFT;

function lab(factions = ['forge', 'thorn'], tech = 'deep') {
  const g = createGame({ seed: 5, map: 'winds', players: factions.map((faction, i) => ({ name: `P${i}`, faction, team: i })), tech });
  for (let s = 0; s < g.players.length; s++) clearUnits(g, s);
  const a = arena(g, 16, 16);
  return { g, X: a.tx + 2, Y: a.ty + 8 };
}
const cmd = (g, seat, c) => applyCommand(g, seat, c);
const deploy = (g, e, extra = {}) => cmd(g, e.owner, { t: 'cast', ab: 'mode', ids: [e.id], ...extra });
/** run until e has no orders and no switch going on (at most n ticks) */
const settle = (g, e, n = sec(5)) => run(g, n, () => !e.orders.length && !e.modeUntil);

// ---------------------------------------------------------------- the form switch (3.10)

test('deploy: 2 s standing still, then the anchored form with the same health, shields, supply and position; pack takes 1 s', () => {
  const { g, X, Y } = lab();
  const o = unit(g, 'f_outrig', 0, X, Y);
  o.hp = 150;
  const sup = g.players[0].supply, h0 = hashGame(g);
  deploy(g, o);
  assert.equal(o.orders[0].k, 'mode');
  run(g, 1);
  assert.ok(o.modeUntil > g.tick, 'the switch has begun');
  assert.notEqual(hashGame(g), h0, 'a switch in progress is hashed');
  const x = o.x, y = o.y;
  const n = settle(g, o);
  assert.ok(n >= sec(2) - 2 && n <= sec(2) + 2, `anchored after about 2 s (${n} ticks)`);
  assert.equal(o.t, 'f_outrig_d');
  assert.equal(o.T.speed, 0);
  assert.equal(o.hp, 150, 'health kept');
  assert.equal(o.modeUntil, 0);
  assert.deepEqual([o.x, o.y], [x, y], 'it did not move while switching');
  _test.recount(g);
  assert.equal(g.players[0].supply, sup, 'supply unchanged (both forms cost 3)');
  // pack
  deploy(g, o);
  const m = settle(g, o);
  assert.equal(o.t, 'f_outrig');
  assert.ok(m >= sec(1) - 2 && m <= sec(1) + 2, `packed after about 1 s (${m} ticks)`);
  // dir: Anchor (1) leaves a mobile unit... switching, a deployed one alone; Pack (-1) the other way round
  deploy(g, o, { dir: -1 });
  assert.equal(o.orders.length, 0, 'Pack does nothing to a mobile unit');
  deploy(g, o, { dir: 1 });
  settle(g, o);
  assert.equal(o.t, 'f_outrig_d');
  deploy(g, o, { dir: 1 });
  assert.equal(o.orders.length, 0, 'Anchor does nothing to an anchored unit');
});

test('the form is hashed: two games that differ only in a form switch hash differently, and the same switch the same', () => {
  const mk = (sw) => {
    const { g, X, Y } = lab();
    const o = unit(g, 'f_outrig', 0, X, Y);
    if (sw) deploy(g, o);
    run(g, sec(3));
    return hashGame(g);
  };
  assert.notEqual(mk(false), mk(true));
  assert.equal(mk(true), mk(true));
});

test('a new order mid-switch cancels it (the unit keeps its form); Stop and a second press stop it too', () => {
  const { g, X, Y } = lab();
  const o = unit(g, 'f_outrig', 0, X, Y);
  deploy(g, o);
  run(g, sec(1));
  assert.ok(o.modeUntil);
  cmd(g, 0, { t: 'move', ids: [o.id], x: at(X + 4), y: at(Y) });
  assert.equal(o.modeUntil, 0);
  run(g, sec(3));
  assert.equal(o.t, 'f_outrig', 'still mobile');
  deploy(g, o);
  run(g, sec(1));
  deploy(g, o); // the toggle again: stops the switch where it stands
  assert.equal(o.modeUntil, 0);
  assert.equal(o.orders.length, 0);
  run(g, sec(3));
  assert.equal(o.t, 'f_outrig');
  deploy(g, o);
  run(g, sec(1));
  cmd(g, 0, { t: 'stop', ids: [o.id] });
  assert.equal(o.modeUntil, 0);
});

test('pack first: a move, attack-move or out-of-reach attack to an anchored unit packs it, then carries out the queue', () => {
  const { g, X, Y } = lab();
  const o = unit(g, 'f_outrig', 0, X, Y);
  deploy(g, o);
  settle(g, o);
  cmd(g, 0, { t: 'move', ids: [o.id], x: at(X + 6), y: at(Y) });
  cmd(g, 0, { t: 'move', ids: [o.id], x: at(X + 6), y: at(Y + 4), q: true });
  run(g, 1);
  assert.deepEqual(o.orders.map((x) => x.k), ['mode', 'move', 'move'], 'the pack goes in front; the queue stays');
  run(g, sec(1) + 2);
  assert.equal(o.t, 'f_outrig');
  run(g, sec(8));
  assert.ok(Math.abs(o.x - at(X + 6)) < TILE && Math.abs(o.y - at(Y + 4)) < TILE, 'it walked both legs');
  // attack-move
  deploy(g, o);
  settle(g, o);
  cmd(g, 0, { t: 'attack', ids: [o.id], x: at(X + 1), y: at(Y + 1) });
  run(g, sec(1) + 4);
  assert.equal(o.t, 'f_outrig', 'packed for an attack-move');
  // an attack on a flyer within the flak's reach does not pack it
  deploy(g, o);
  settle(g, o);
  const hawk = unit(g, 'f_hawk', 1, X + 6, Y);
  hawk.orders.push({ k: 'hold' });
  cmd(g, 0, { t: 'attack', ids: [o.id], target: hawk.id });
  const hp = hawk.hp;
  run(g, sec(2));
  assert.equal(o.t, 'f_outrig_d', 'still anchored');
  assert.ok(hawk.hp < hp, 'it shot the flyer from where it stands');
  // an attack on a ground unit (the flak drum cannot hit it): pack first, then the gun
  _test.kill(g, hawk, -1);
  const rifle = unit(g, 'f_rifle', 1, X + 9, Y);
  rifle.orders.push({ k: 'hold' });
  const rhp = rifle.hp;
  cmd(g, 0, { t: 'attack', ids: [o.id], target: rifle.id });
  run(g, 1);
  assert.deepEqual(o.orders.map((x) => x.k), ['mode', 'attack']);
  run(g, sec(4));
  assert.equal(o.t, 'f_outrig');
  assert.ok(rifle.hp < rhp, 'packed, walked in and shot the ground unit');
});

test('an anchored unit is not pushed, never chases and never leashes; it cannot shoot ground units', () => {
  const { g, X, Y } = lab();
  const o = unit(g, 'f_outrig', 0, X, Y);
  deploy(g, o);
  settle(g, o);
  const x = o.x, y = o.y;
  // friends walking through its spot
  const rs = [0, 1, 2].map((i) => unit(g, 'f_rifle', 0, X - 3, Y, 0, (i - 1) * 40));
  cmd(g, 0, { t: 'move', ids: rs.map((r) => r.id), x: at(X + 3), y: at(Y) });
  run(g, sec(4));
  assert.deepEqual([o.x, o.y], [x, y], 'not pushed aside');
  for (const r of rs) _test.kill(g, r, -1);
  // a flyer in sight but out of reach, and a ground unit in reach: it stays and fires at neither
  const hawk = unit(g, 'f_hawk', 1, X + 11, Y);
  hawk.orders.push({ k: 'hold' });
  const sk = unit(g, 't_skitter', 1, X + 3, Y);
  sk.orders.push({ k: 'hold' });
  const hh = hawk.hp, sh = sk.hp;
  run(g, sec(3));
  assert.deepEqual([o.x, o.y], [x, y], 'no chase, no leash');
  assert.equal(hawk.hp, hh, 'the flyer is out of reach');
  assert.equal(sk.hp, sh, 'the flak hits only flyers');
});

test('the Jackrig anchors by itself against flyers and packs against ground units; Hold freezes the form', () => {
  const { g, X, Y } = lab();
  const o = unit(g, 'f_outrig', 0, X, Y);
  const hawk = unit(g, 'f_hawk', 1, X + 9, Y);
  hawk.orders.push({ k: 'hold' });
  run(g, sec(4));
  assert.equal(o.t, 'f_outrig_d', 'anchored when a flyer came within 12 tiles');
  _test.kill(g, hawk, -1);
  const sk = unit(g, 't_skitter', 1, X + 4, Y);
  sk.orders.push({ k: 'hold' });
  run(g, sec(3));
  assert.equal(o.t, 'f_outrig', 'packed when a ground unit came within 5 and no flyer was near');
  // Hold: no switch either way
  const p = unit(g, 'f_outrig', 0, X, Y + 5);
  cmd(g, 0, { t: 'hold', ids: [p.id] });
  _test.kill(g, sk, -1);
  const h2 = unit(g, 'f_hawk', 1, X + 9, Y + 5);
  h2.orders.push({ k: 'hold' });
  run(g, sec(4));
  assert.equal(p.t, 'f_outrig', 'Hold keeps the mobile form');
});

test('Quick Anchors: the Jackrig anchors in 0.75 s; packing stays 1 s', () => {
  const { g, X, Y } = lab();
  g.players[0].up.f_anchor = 1;
  refreshTypes(g, 0);
  const o = unit(g, 'f_outrig', 0, X, Y);
  assert.equal(o.T.mode.time, sec(0.75));
  deploy(g, o);
  const n = settle(g, o);
  assert.ok(n <= sec(0.75) + 2, `${n} ticks`);
  assert.equal(o.T.mode.time, sec(1), 'the anchored form packs in 1 s');
  assert.equal(TYPES.f_outrig.mode.time, sec(2), 'the type itself is unchanged');
  assert.ok(UPGRADES.f_anchor.deep && UPGRADES.t_cling.deep);
});

test('the utility units are Deep Tier only; the deployed form is never trained', () => {
  for (const tech of ['classic', 'deep']) {
    const { g, X, Y } = lab(['forge', 'thorn'], tech);
    for (const t of ['f_armory', 'f_foundry']) building(g, t, 0, X + (t === 'f_armory' ? 0 : 5), Y - 6);
    const f = g.ents.find((e) => e.t === 'f_foundry');
    g.players[0].ore = 5000; g.players[0].flux = 5000;
    assert.equal(canTrain(g, 0, f, 'f_outrig').ok, tech === 'deep', tech);
    assert.equal(canTrain(g, 0, f, 'f_outrig_d').ok, false);
  }
  assert.ok(isForm('f_outrig_d') && !isForm('f_outrig'));
});

// ---------------------------------------------------------------- Burrs (4.2)

test('Burrs: each hit slows the target 30 % for 2 s (air too); Clinging Burrs makes it 50 % against air', () => {
  const { g, X, Y } = lab(['thorn', 'forge']);
  const b = unit(g, 't_burr', 0, X, Y);
  const r = unit(g, 'f_rifle', 1, X + 3, Y);
  r.orders.push({ k: 'hold' });
  r.hp = 10000; // keep it alive
  cmd(g, 0, { t: 'attack', ids: [b.id], target: r.id });
  run(g, sec(2), () => r.slowUntil > 0);
  assert.equal(r.slowPct, 30);
  assert.ok(r.slowUntil - g.tick <= sec(2) && r.slowUntil - g.tick > sec(1.5));
  const s0 = speedOf(g, r);
  assert.equal(s0, Math.floor((r.T.speed * 70) / 100) || s0, 'a slowed unit walks at 70 %');
  // a flyer
  const h = unit(g, 'f_hawk', 1, X - 3, Y);
  h.orders.push({ k: 'hold' }); h.hp = 10000;
  cmd(g, 0, { t: 'attack', ids: [b.id], target: h.id });
  run(g, sec(2), () => h.slowUntil > 0);
  assert.equal(h.slowPct, 30);
  g.players[0].up.t_cling = 1;
  refreshTypes(g, 0);
  h.slowUntil = 0; h.slowPct = 0;
  run(g, sec(2), () => h.slowUntil > 0);
  assert.equal(h.slowPct, 50, 'Clinging Burrs');
  r.slowUntil = 0; r.slowPct = 0;
  cmd(g, 0, { t: 'attack', ids: [b.id], target: r.id });
  run(g, sec(2), () => r.slowUntil > 0);
  assert.equal(r.slowPct, 30, 'ground stays 30 %');
  assert.deepEqual(traitsOf('t_burr').map((A) => A.name), ['Burrs']);
});

// ---------------------------------------------------------------- the Ring (4.3)

test('the Ring: every enemy ground unit within 3 tiles, full within 1.5, half beyond; workers half without the light bonus; never flyers', () => {
  const { g, X, Y } = lab(['lumen', 'thorn']);
  const c = unit(g, 'l_carillon', 0, X, Y);
  const r = TYPES.l_carillon.radius;
  // a Skitter close by (the target), one at about 2.5 tiles edge to edge, one beyond 3, a worker close, a Wasp above
  const place = (t, gapT, dy = 0) => {
    const e = _test.spawnUnit(g, t, 1, c.x + r + TYPES[t].radius + tiles(gapT), c.y + dy);
    e.orders.push({ k: 'hold' }); e.hp = 10000; return e;
  };
  const near = place('t_skitter', 0.5), mid = place('t_skitter', 2.4, TILE), far = place('t_skitter', 3.4, -TILE);
  const wk = _test.spawnUnit(g, 't_worker', 1, c.x - r - TYPES.t_worker.radius - tiles(0.5), c.y);
  wk.orders.push({ k: 'hold' }); wk.hp = 10000;
  const wasp = place('t_wasp', 0.5, -2 * TILE);
  _test.recount(g);
  const hp = (e) => e.hp + e.sh;
  const before = [near, mid, far, wk, wasp].map(hp);
  cmd(g, 0, { t: 'attack', ids: [c.id], target: near.id });
  run(g, sec(3), () => hp(near) < before[0]);
  const d = [near, mid, far, wk, wasp].map((e, i) => before[i] - hp(e));
  const T = TYPES.l_carillon.weapon;
  const full = T.dmg + T.bonus.light - TYPES.t_skitter.armor;
  assert.equal(d[0], full, `full damage close (${d[0]})`);
  assert.equal(d[1], Math.floor((T.dmg + T.bonus.light) / 2) - TYPES.t_skitter.armor, `half at the edge (${d[1]})`);
  assert.equal(d[2], 0, 'beyond 3 tiles: untouched');
  assert.equal(d[3], Math.floor(T.dmg / 2) - TYPES.t_worker.armor, `a worker: half, no light bonus (${d[3]})`);
  assert.equal(d[4], 0, 'never a flyer');
  const shot = g.events.length >= 0; assert.ok(shot);
  assert.deepEqual(traitsOf('l_carillon').map((A) => A.name), ['Ring']);
});

// ---------------------------------------------------------------- patrol (docs/AUTOMATION.md 2.2)

test('patrol with deployed forms: an anchored unit packs first, then walks the route', () => {
  const { g, X, Y } = lab();
  const o = unit(g, 'f_outrig', 0, X, Y);
  deploy(g, o);
  settle(g, o);
  cmd(g, 0, { t: 'patrol', ids: [o.id], x: at(X + 8), y: at(Y) });
  run(g, 1);
  assert.equal(o.orders[0].k, 'mode', 'pack first');
  assert.equal(o.orders[1].k, 'patrol', 'the patrol stays behind it');
  assert.equal(autoStatus(g, o), 'Patrol · 2 points · packing');
  run(g, sec(1) + 2);
  assert.equal(o.t, 'f_outrig');
  let mx = o.x;
  run(g, sec(4), () => { mx = Math.max(mx, o.x); return false; });
  assert.ok(mx > at(X + 4), 'walking the route');
});

test('patrol: a Jackrig stops and anchors when flyers come, packs 3 s after they left, then resumes the leg', () => {
  const { g, X, Y } = lab();
  const o = unit(g, 'f_outrig', 0, X, Y);
  cmd(g, 0, { t: 'patrol', ids: [o.id], x: at(X + 12), y: at(Y) });
  run(g, sec(1));
  const hawk = unit(g, 'f_hawk', 1, X + 10, Y - 4);
  hawk.orders.push({ k: 'hold' });
  hawk.hp = 100000;
  run(g, sec(4));
  assert.equal(o.t, 'f_outrig_d', 'anchored on the route');
  assert.equal(o.orders.at(-1).k, 'patrol', 'still on patrol');
  assert.equal(autoStatus(g, o), 'Patrolling · anchored (air)');
  const x = o.x;
  _test.kill(g, hawk, -1);
  run(g, PACK_AFTER - sec(1));
  assert.equal(o.t, 'f_outrig_d', 'stays anchored for 3 s after the flyer left');
  run(g, sec(3));
  assert.equal(o.t, 'f_outrig', 'packed');
  let mx = o.x;
  run(g, sec(4), () => { mx = Math.max(mx, o.x); return false; });
  assert.ok(mx > x + TILE, 'resumed the leg');
});

test('an anchored unit is not pushed while it fires from an attack order or stays anchored on patrol (completeness pass)', () => {
  // mobility() read only the order before: an anchored Jackrig with an attack in reach or an anchored patrol could
  // be shoved aside by friends walking through it
  for (const how of ['attack', 'patrol']) {
    const { g, X, Y } = lab();
    const o = unit(g, 'f_outrig', 0, X, Y);
    const hawk = unit(g, 'f_hawk', 1, X + 7, Y - 3);
    hawk.orders.push({ k: 'hold' });
    hawk.hp = 100000;
    if (how === 'patrol') {
      cmd(g, 0, { t: 'patrol', ids: [o.id], x: at(X + 1), y: at(Y + 10) });
      run(g, sec(4));
      assert.equal(autoStatus(g, o), 'Patrolling · anchored (air)');
    } else {
      deploy(g, o);
      settle(g, o);
      cmd(g, 0, { t: 'attack', ids: [o.id], target: hawk.id });
      run(g, 2);
      assert.equal(o.orders[0].k, 'attack', 'fires from where it stands');
    }
    assert.equal(o.t, 'f_outrig_d');
    const x = o.x, y = o.y;
    const rs = [0, 1, 2, 3].map((i) => unit(g, 'f_rifle', 0, X - 3, Y, 0, (i - 1.5) * 40));
    cmd(g, 0, { t: 'move', ids: rs.map((r) => r.id), x: at(X + 3), y: at(Y) });
    run(g, sec(4));
    assert.deepEqual([o.x, o.y], [x, y], `not pushed aside (${how})`);
    assert.equal(o.t, 'f_outrig_d');
  }
});

test('a queued switch (Shift+D) behind Hold goes in front of it: the unit anchors and holds again; behind a move it waits', () => {
  const { g, X, Y } = lab();
  const o = unit(g, 'f_outrig', 0, X, Y);
  cmd(g, 0, { t: 'hold', ids: [o.id] });
  deploy(g, o, { dir: 1, q: true });
  assert.deepEqual(o.orders.map((x) => x.k), ['mode', 'hold']);
  run(g, sec(3));
  assert.equal(o.t, 'f_outrig_d', 'anchored');
  assert.deepEqual(o.orders.map((x) => x.k), ['hold'], 'holding again, in its anchored form');
  run(g, sec(2));
  assert.equal(o.t, 'f_outrig_d', 'Hold keeps the form');
  // behind a move: the switch runs at the destination
  const p = unit(g, 'f_outrig', 0, X, Y + 4);
  cmd(g, 0, { t: 'move', ids: [p.id], x: at(X + 6), y: at(Y + 4) });
  deploy(g, p, { dir: 1, q: true });
  assert.deepEqual(p.orders.map((x) => x.k), ['move', 'mode']);
  run(g, sec(6));
  assert.equal(p.t, 'f_outrig_d');
  assert.ok(p.x > at(X + 4), 'anchored at the destination');
});

// ---------------------------------------------------------------- the card (8.1)

test('card slot 4: Anchor for a mobile Jackrig, Pack for an anchored one, Shift queues; Classic shows none', () => {
  const { g, X, Y } = lab();
  const o = unit(g, 'f_outrig', 0, X, Y);
  const sent = [];
  const ui = { send: (c) => sent.push(c), setMode() {}, queue: false };
  let s = cardSlots(g, 0, [o], null, null, ui)[MODE_SLOT];
  assert.equal(s.name, 'Anchor');
  assert.equal(s.hotkey, 'D');
  s.act({ shiftKey: true });
  assert.deepEqual(sent.pop(), { t: 'cast', ab: 'mode', ids: [o.id], dir: 1, q: true });
  deploy(g, o);
  settle(g, o);
  s = cardSlots(g, 0, [o], null, null, ui)[MODE_SLOT];
  assert.equal(s.name, 'Pack');
  s.act();
  assert.deepEqual(sent.pop(), { t: 'cast', ab: 'mode', ids: [o.id], dir: -1 });
  assert.deepEqual(traitsOf('f_outrig').map((A) => A.name), ['Self-anchoring']);
  const r = unit(g, 'f_rifle', 0, X, Y + 2);
  assert.equal(cardSlots(g, 0, [r], null, null, ui)[MODE_SLOT], null, 'no Deploy without a unit that has it');
});
