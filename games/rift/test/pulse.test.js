// Rift Pulse (docs/DESIGN.md 2.2.2): {t:'pulse', id} from a finished main base costs PULSE.ore and, for
// PULSE.duration ticks, shows every enemy unit and structure to the caster's team as a plain dot (display only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyCommand, step, hashGame, pulseBlock, pulseDots, pulseActiveFor, TYPES } from '../src/sim/game.js';
import { PULSE, SYSTEM_CMDS, FACTION_IDS, FACTIONS } from '../src/sim/data.js';
import { TPS } from '../src/sim/math.js';
import { tutorialSetup } from '../src/campaign/tutorial.js';
import { cardSlots, PULSE_SLOT, PULSE_KEY } from '../src/client/card.js';
import { LocalSession, NetSession } from '../src/client/session.js';
import { newGame, run, building, unit, units, hub, arena, snapshot } from './sim-helpers.js';

const evs = (g, k) => g.events.filter((e) => e.k === k);
const errs = (g, seat = 0) => g.events.filter((e) => e.k === 'err' && e.owner === seat).map((e) => e.msg);
const rich = (g, seat = 0, ore = PULSE.ore + 123) => { g.players[seat].ore = ore; return g.players[seat]; };
/** apply a command with a fresh event list, as a turn would */
const cmd = (g, seat, c) => { g.events = []; applyCommand(g, seat, c); };
/** players without the Rift Pulse fields (to compare everything else) */
const strip = (s) => { const o = JSON.parse(s); for (const p of o.players) { delete p.pulseUntil; delete p.pulseReady; delete p.pulseHub; delete p.ore; } return JSON.stringify(o); };

test('PULSE: 5000 ore, no flux, 10 s reveal, 30 s cooldown; an ordinary player command', () => {
  assert.deepEqual(PULSE, { ore: 5000, flux: 0, duration: 10 * TPS, cooldown: 30 * TPS });
  assert.ok(!SYSTEM_CMDS.includes('pulse'));
  const g = newGame();
  assert.deepEqual(g.players.map((p) => [p.pulseUntil, p.pulseReady]), [[0, 0], [0, 0]]);
  assert.equal(g.noPulse, false, 'skirmish and online setups allow it');
});

test('a cast takes the cost exactly once and sets pulseUntil and pulseReady; the event names the hub', () => {
  for (const f of FACTION_IDS) {
    const g = newGame({ factions: [f, 'forge'] });
    const h = hub(g, 0);
    assert.equal(h.t, FACTIONS[f].hub);
    const pl = rich(g);
    const flux = pl.flux;
    run(g, 7);
    const t0 = g.tick;
    cmd(g, 0, { t: 'pulse', id: h.id });
    assert.equal(pl.ore, 123, `${f}: 5000 ore taken`);
    assert.equal(pl.flux, flux, 'no flux taken');
    assert.equal(pl.pulseUntil, t0 + PULSE.duration);
    assert.equal(pl.pulseReady, t0 + PULSE.cooldown);
    assert.deepEqual(errs(g), []);
    // a second press in the same turn (online double press): refused, free
    applyCommand(g, 0, { t: 'pulse', id: h.id });
    assert.equal(pl.ore, 123);
    // the event comes with the step of that tick (step clears what commands push), once
    step(g);
    assert.deepEqual(evs(g, 'pulse'), [{ k: 'pulse', owner: 0, x: h.x, y: h.y }]);
    step(g);
    assert.equal(evs(g, 'pulse').length, 0);
    // later presses during the window: refused, free
    pl.ore = 99999;
    cmd(g, 0, { t: 'pulse', id: h.id });
    assert.equal(pl.ore, 99999, 'refused while active even with the ore');
    assert.match(errs(g)[0], /^Rift Pulse active: 10 s left$/);
    assert.equal(pl.pulseUntil, t0 + PULSE.duration, 'the window is not extended');
  }
});

test('not enough ore: an error, nothing spent, nothing set', () => {
  const g = newGame();
  const pl = rich(g, 0, PULSE.ore - 1);
  const before = snapshot(g);
  cmd(g, 0, { t: 'pulse', id: hub(g, 0).id });
  assert.deepEqual(errs(g), ['Not enough ore (5000)']);
  assert.equal(pl.ore, PULSE.ore - 1);
  assert.equal(snapshot(g), before, 'nothing changed');
  assert.equal(evs(g, 'pulse').length, 0);
});

test('only an own finished main base: unfinished hub, other structures, units, enemy hub and bad ids are refused', () => {
  const g = newGame();
  const pl = rich(g);
  const { tx, ty } = arena(g);
  const site = building(g, 'f_hub', 0, tx, ty, false);
  const barracks = building(g, 'f_barracks', 0, tx + 6, ty, true);
  const worker = units(g, 0)[0];
  const cases = [
    [site.id, 'Finish the main base first'],
    [barracks.id, 'Only your main base can pulse'],
    [worker.id, 'Only your main base can pulse'],
    [hub(g, 1).id, 'Only your main base can pulse'],
    [987654, 'Only your main base can pulse'],
  ];
  for (const [id, why] of cases) {
    const before = snapshot(g);
    cmd(g, 0, { t: 'pulse', id });
    assert.deepEqual(errs(g), [why], `id ${id}`);
    assert.equal(snapshot(g), before, `id ${id}: nothing changed`);
  }
  for (const bad of [null, '5', { t: 'pulse' }, { t: 'pulse', id: -1 }, { t: 'pulse', id: 1.5 }]) {
    applyCommand(g, 0, bad);
  }
  assert.equal(pl.ore, PULSE.ore + 123);
  assert.equal(pl.pulseReady, 0);
  // a finished second hub works
  const h2 = building(g, 'f_hub', 0, tx, ty + 6, true);
  cmd(g, 0, { t: 'pulse', id: h2.id });
  assert.equal(pl.ore, 123);
  // a hub being salvaged cannot pulse
  const g2 = newGame();
  rich(g2);
  building(g2, 'f_supply', 0, arena(g2).tx, arena(g2).ty, true); // so the hub is not the last structure
  applyCommand(g2, 0, { t: 'salvage', id: hub(g2, 0).id, on: true });
  assert.ok(hub(g2, 0).salv > 0);
  cmd(g2, 0, { t: 'pulse', id: hub(g2, 0).id });
  assert.deepEqual(errs(g2), ['Dismantle in progress']);
  assert.equal(g2.players[0].ore, PULSE.ore + 123);
});

test('cooldown: refused with the seconds left until pulseReady, nothing spent; then a new cast works', () => {
  const g = newGame();
  const pl = rich(g, 0, 3 * PULSE.ore);
  const h = hub(g, 0);
  cmd(g, 0, { t: 'pulse', id: h.id });
  const ready = pl.pulseReady;
  run(g, PULSE.duration);
  assert.equal(pulseActiveFor(g, 0), 0, 'the reveal is over');
  let ore = pl.ore; // the workers keep mining meanwhile
  cmd(g, 0, { t: 'pulse', id: h.id });
  assert.deepEqual(errs(g), ['Rift Pulse ready in 20 s']);
  assert.equal(pl.ore, ore);
  run(g, ready - g.tick - 1);
  assert.equal(pulseBlock(g, 0, h), 'Rift Pulse ready in 1 s');
  ore = pl.ore;
  cmd(g, 0, { t: 'pulse', id: h.id });
  assert.equal(pl.ore, ore, 'one tick early: refused');
  step(g);
  assert.equal(pulseBlock(g, 0, h), '');
  ore = pl.ore;
  cmd(g, 0, { t: 'pulse', id: h.id });
  assert.equal(pl.ore, ore - PULSE.ore, 'cast again at pulseReady');
  assert.equal(pl.pulseUntil, g.tick + PULSE.duration);
  // the cooldown is per player: the other seat may cast at once
  rich(g, 1);
  cmd(g, 1, { t: 'pulse', id: hub(g, 1).id });
  step(g);
  assert.deepEqual(evs(g, 'pulse').map((e) => e.owner), [0, 1], 'both casts of this tick, in seat order');
});

test('the reveal lasts exactly PULSE.duration ticks', () => {
  const g = newGame();
  rich(g);
  cmd(g, 0, { t: 'pulse', id: hub(g, 0).id });
  assert.equal(pulseActiveFor(g, 0), PULSE.duration);
  run(g, PULSE.duration - 1);
  assert.equal(pulseActiveFor(g, 0), 1);
  assert.ok(pulseDots(g, 0).length > 0);
  step(g);
  assert.equal(pulseActiveFor(g, 0), 0);
  assert.deepEqual(pulseDots(g, 0), []);
});

test('pulseDots: enemy units and structures (sites too) as bare positions for the caster and allies, never allies or neutral', () => {
  // 2v2 on Four Winds: seats 0 and 1 against 2 and 3
  const g = newGame({ map: 'winds', factions: ['forge', 'thorn', 'lumen', 'forge'], teams: [0, 0, 1, 1] });
  const { tx, ty } = arena(g, 14, 14, 12);
  const site = building(g, 'l_supply', 2, tx, ty, false);
  rich(g, 1);
  assert.deepEqual(pulseDots(g, 0), [], 'nothing before a pulse');
  cmd(g, 1, { t: 'pulse', id: hub(g, 1).id }); // the ally casts
  const enemy = g.ents.filter((e) => !e.dead && e.owner >= 2 && !e.inside);
  const want = enemy.flatMap((e) => [e.x, e.y]);
  for (const seat of [0, 1]) {
    const d = pulseDots(g, seat);
    assert.deepEqual(d, want, `seat ${seat} sees every enemy position`);
    assert.ok(d.every((v) => Number.isInteger(v)), 'numbers only: no type, owner or kind');
  }
  assert.ok(want.includes(site.x), 'a structure under construction shows');
  assert.ok(enemy.some((e) => TYPES[e.t].kind === 'unit') && enemy.some((e) => TYPES[e.t].kind === 'building'));
  // the enemy team sees nothing from it, and allies/neutral never show
  assert.deepEqual(pulseDots(g, 2), []);
  assert.deepEqual(pulseDots(g, 3), []);
  const xs = new Set();
  const d0 = pulseDots(g, 0);
  for (let i = 0; i < d0.length; i += 2) xs.add(`${d0[i]},${d0[i + 1]}`);
  for (const e of g.ents) if (!e.dead && (e.owner < 0 || e.owner <= 1)) {
    const clash = enemy.some((x) => x.x === e.x && x.y === e.y);
    if (!clash) assert.ok(!xs.has(`${e.x},${e.y}`), `${e.t} of owner ${e.owner} must not show`);
  }
  assert.equal(pulseDots(g, -1).length, 0, 'spectators: no dots (they see everything)');
  // a reused output array is overwritten, not appended to
  const buf = [1, 2, 3];
  assert.equal(pulseDots(g, 0, buf), buf);
  assert.deepEqual(buf, want);
  // dots follow live positions
  const u = unit(g, 'l_warden', 2, tx + 5, ty + 5);
  const d1 = pulseDots(g, 0);
  assert.equal(d1[d1.length - 2], u.x);
  u.x += 300;
  assert.equal(pulseDots(g, 0).at(-2), u.x);
});

test('the pulse gives no vision and changes no targeting: units fight exactly as without it', () => {
  const play = (pulse) => {
    const g = newGame({ factions: ['forge', 'forge'], seed: 4 });
    const { tx, ty } = arena(g, 14, 14, 10);
    for (let i = 0; i < 3; i++) unit(g, 'f_rifle', 0, tx + i, ty);
    for (let i = 0; i < 3; i++) unit(g, 'f_rifle', 1, tx + i, ty + 7); // just outside or inside sight as they move
    for (let i = 0; i < 2; i++) unit(g, 'f_rifle', 1, tx + 12, ty + 12 + i); // far away, never seen
    g.players[0].ore = PULSE.ore;
    if (pulse) applyCommand(g, 0, { t: 'pulse', id: hub(g, 0).id });
    const trace = [];
    for (let i = 0; i < PULSE.duration + 40; i++) {
      step(g);
      if (i % 10 === 0) trace.push(g.ents.filter((e) => e.orders).map((e) => [e.id, e.x, e.y, e.hp, e.target, e.orders.length]));
    }
    return { g, trace };
  };
  const a = play(true), b = play(false);
  assert.ok(a.g.players[0].pulseReady > 0 && b.g.players[0].pulseReady === 0);
  assert.deepEqual(a.trace, b.trace, 'same targets, moves and damage');
  assert.equal(strip(snapshot(a.g)), strip(snapshot(b.g)), 'same state apart from the pulse fields and the ore');
});

test('determinism: two runs with a pulse give the same hashes, the state stays integer, and the pulse enters the hash', () => {
  const run2 = () => {
    const g = newGame({ factions: ['thorn', 'lumen'], seed: 7, ai: [null, 'normal'] });
    const hashes = [];
    for (let i = 0; i < 900; i++) {
      if (g.tick === 100) { g.players[0].ore += PULSE.ore; applyCommand(g, 0, { t: 'pulse', id: hub(g, 0).id }); }
      if (g.tick === 400) applyCommand(g, 0, { t: 'pulse', id: hub(g, 0).id }); // cooling: refused
      step(g);
      if (g.tick % 100 === 0) hashes.push(hashGame(g));
    }
    return { g, hashes };
  };
  const a = run2(), b = run2();
  assert.deepEqual(a.hashes, b.hashes);
  for (const p of a.g.players) for (const k of ['pulseUntil', 'pulseReady']) assert.ok(Number.isInteger(p[k]));
  assert.equal(a.g.players[0].pulseUntil, 100 + PULSE.duration);
  // a game without any pulse hashes as before (the fields enter only once set); a pulse changes the hash
  const g = newGame();
  const h0 = hashGame(g);
  g.players[0].pulseUntil = 0;
  assert.equal(hashGame(g), h0);
  g.players[0].pulseReady = 600; g.players[0].pulseUntil = 200;
  assert.notEqual(hashGame(g), h0);
});

test('scenario.noPulse refuses it; the tutorial carries noPulse; campaign-like scenarios without it allow it', () => {
  const t = tutorialSetup('Tester');
  assert.equal(t.scenario.noPulse, true);
  const g = createGame(t);
  assert.equal(g.noPulse, true);
  const pl = rich(g);
  cmd(g, 0, { t: 'pulse', id: hub(g, 0).id });
  assert.deepEqual(errs(g), ['Rift Pulse is not available in this battle']);
  assert.equal(pl.ore, PULSE.ore + 123);
  assert.equal(pl.pulseReady, 0);
  // no button on the hub card there
  assert.equal(cardSlots(g, 0, [hub(g, 0)], null, null)[PULSE_SLOT], null);
  const g2 = createGame({ ...newGameSetup(), scenario: { seats: [{ ore: PULSE.ore }, null] } });
  assert.equal(g2.noPulse, false);
  cmd(g2, 0, { t: 'pulse', id: hub(g2, 0).id });
  step(g2);
  assert.equal(evs(g2, 'pulse').length, 1);
  for (const v of [1, 'true', {}]) assert.equal(createGame({ ...newGameSetup(), scenario: { noPulse: v } }).noPulse, false, `noPulse ${JSON.stringify(v)}`);
});

function newGameSetup() {
  return { seed: 1, map: 'duel', players: [{ name: 'A', faction: 'forge', team: 0 }, { name: 'B', faction: 'thorn', team: 1 }] };
}

test('the hub card: Rift Pulse in slot 12 (key P, free on every hub card), two presses, locked with the reason', () => {
  for (const f of FACTION_IDS) {
    const g = newGame({ factions: [f, 'forge'] });
    const h = hub(g, 0);
    const sent = [];
    const ui = { send: (c) => sent.push(c), pulse: (b) => sent.push({ t: 'pulse', id: b.id }) };
    let slots = cardSlots(g, 0, [h], null, null, ui);
    const s = slots[PULSE_SLOT];
    assert.equal(s.name, 'Rift Pulse');
    assert.equal(s.hotkey, PULSE_KEY);
    assert.equal(PULSE_KEY, 'P');
    assert.equal(slots.filter((x) => x && x.hotkey === 'P').length, 1, `${f}: P is used once on the hub card`);
    assert.deepEqual(s.cost, { ore: 5000, flux: 0 });
    assert.ok(s.confirm, 'two presses on every input');
    assert.ok(s.disabled);
    assert.equal(s.why, 'Not enough ore (5000)');
    assert.match(s.tipx, /Shows where, not what\./);
    assert.match(s.tipx, /ground you cannot see/, 'markers show wherever the side cannot see, explored or not');
    assert.equal(s.armMsg(false), 'Press P again to pulse for 5000 ore');
    assert.equal(s.armMsg(true), 'Tap again to pulse for 5000 ore');
    rich(g);
    slots = cardSlots(g, 0, [h], null, null, ui);
    assert.ok(!slots[PULSE_SLOT].disabled);
    slots[PULSE_SLOT].act();
    assert.deepEqual(sent, [{ t: 'pulse', id: h.id }]);
    applyCommand(g, 0, sent[0]);
    const cool = cardSlots(g, 0, [h], null, null, ui)[PULSE_SLOT];
    assert.ok(cool.disabled);
    assert.equal(cool.why, 'Rift Pulse active: 10 s left');
    // no button on other structures, an unfinished hub, or for a spectator
    const { tx, ty } = arena(g);
    const site = building(g, FACTIONS[f].hub, 0, tx, ty, false);
    assert.equal(cardSlots(g, 0, [site], null, null)[PULSE_SLOT], null);
    const sup = building(g, FACTIONS[f].supply, 0, tx, ty + 6, true);
    assert.equal(cardSlots(g, 0, [sup], null, null)[PULSE_SLOT], null);
    assert.ok(cardSlots(g, -1, [h], null, null).every((x) => x === null));
  }
});

test('the armed pulse belongs to its hub: another main base needs its own two presses', () => {
  const g = newGame();
  rich(g);
  const h = hub(g, 0);
  const { tx, ty } = arena(g);
  const h2 = building(g, FACTIONS.forge.hub, 0, tx, ty, true);
  const k1 = cardSlots(g, 0, [h], null, null, {})[PULSE_SLOT].armKey;
  const k2 = cardSlots(g, 0, [h2], null, null, {})[PULSE_SLOT].armKey;
  assert.ok(k1 && k2);
  assert.notEqual(k1, k2, 'switching hubs disarms (Hud.isArmed compares armKey)');
  assert.equal(cardSlots(g, 0, [h], null, null, {})[PULSE_SLOT].armKey, k1, 'the same hub stays armed across card rebuilds');
});

test('a pulse the simulation refuses reaches the player: both sessions keep the err that step() would clear', () => {
  const setup = newGameSetup();
  // LocalSession: a worker queued in the same tick leaves too little ore, so the pulse is refused
  const ls = new LocalSession(setup, 0);
  ls.game.players[0].ore = PULSE.ore + 40;
  const h = hub(ls.game, 0);
  ls.send({ t: 'train', ids: [h.id], type: 'f_worker' });
  ls.send({ t: 'pulse', id: h.id });
  ls.tick();
  assert.equal(ls.game.players[0].pulseReady, 0, 'refused');
  assert.deepEqual(ls.drainEvents().filter((e) => e.k === 'err').map((e) => [e.owner, e.msg]), [[0, 'Not enough ore (5000)']]);
  // NetSession: a second P P sent before the first cast's turn arrived
  const ns = new NetSession({ send() {} }, { setup, seat: 1, turnMs: 100, ticksPerTurn: 2 });
  ns.game.players[0].ore = PULSE.ore * 2;
  const nh = hub(ns.game, 0);
  ns.onTurn({ n: 0, c: [[0, { t: 'pulse', id: nh.id }], [0, { t: 'pulse', id: nh.id }]] });
  ns.runTick();
  assert.equal(ns.game.players[0].ore, PULSE.ore, 'spent once');
  const got = ns.drainEvents();
  assert.deepEqual(got.filter((e) => e.k === 'err').map((e) => [e.owner, e.msg]), [[0, 'Rift Pulse active: 10 s left']], 'kept for every seat; the HUD filters by owner');
  assert.equal(got.filter((e) => e.k === 'pulse').length, 1, 'the cast event once');
});
