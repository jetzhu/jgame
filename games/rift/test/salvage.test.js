// Salvage (docs/DESIGN.md 2.2): {t:'salvage', id} removes one of your finished structures after SALVAGE_TIME and
// refunds SALVAGE_PCT % of its cost; structures the game placed (the start hub, campaign kit) refund nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyCommand, step, hashGame, salvageBlock, salvageRefund, TYPES, UPGRADES } from '../src/sim/game.js';
import { SALVAGE_TIME, SALVAGE_PCT } from '../src/sim/data.js';
import { walkTile } from '../src/sim/path.js';
import { newGame, run, building, units, hub, arena, clearUnits, ofType } from './sim-helpers.js';

const evs = (g, k) => g.events.filter((e) => e.k === k);
/** step until a 'salvaged' event (or n ticks); returns [event, ticks] */
function untilSalvaged(g, n = SALVAGE_TIME + 5) {
  for (let i = 1; i <= n; i++) {
    step(g);
    const e = evs(g, 'salvaged')[0];
    if (e) return [e, i];
  }
  return [null, n];
}

test('SALVAGE_TIME is 5 seconds and the refund is half', () => {
  assert.equal(SALVAGE_TIME, 100);
  assert.equal(SALVAGE_PCT, 50);
});

test('salvage takes exactly SALVAGE_TIME ticks, refunds half the cost (floor) and frees the ground', () => {
  for (const [f, t] of [['forge', 'f_armory'], ['lumen', 'l_skyloom'], ['forge', 'f_supply']]) {
    const g = newGame({ factions: [f, f] });
    const pl = g.players[0];
    const { tx, ty } = arena(g);
    const b = building(g, t, 0, tx, ty, true);
    const T = TYPES[t];
    pl.ore = 0; pl.flux = 0;
    applyCommand(g, 0, { t: 'salvage', id: b.id });
    assert.equal(b.salv, SALVAGE_TIME);
    assert.equal(evs(g, 'salvage').length, 1);
    // the structure keeps blocking the ground during the countdown
    run(g, SALVAGE_TIME - 1);
    assert.ok(!b.dead, `${t}: still standing one tick before the end`);
    assert.equal(walkTile(g.P, tx, ty), false);
    assert.equal(pl.ore, 0, 'nothing refunded before the end');
    step(g);
    assert.ok(b.dead, `${t}: gone after ${SALVAGE_TIME} ticks`);
    const ev = evs(g, 'salvaged')[0];
    assert.ok(ev, 'salvaged event');
    assert.equal(evs(g, 'death').length, 0, 'no death event');
    assert.equal(pl.ore, Math.floor(T.cost.ore / 2));
    assert.equal(pl.flux, Math.floor(T.cost.flux / 2));
    assert.deepEqual([ev.ore, ev.flux], [pl.ore, pl.flux]);
    assert.equal(pl.stats.structuresLost, 0, 'salvage is not a loss');
    run(g, 1);
    assert.equal(walkTile(g.P, tx, ty), true, 'ground freed');
    assert.equal(pl.have[t] || 0, 0);
  }
});

test('odd costs round down', () => {
  const g = newGame({ factions: ['forge', 'forge'] });
  const { tx, ty } = arena(g);
  const b = building(g, 'f_extract', 0, tx, ty, true); // 75 ore (no vent there: still a structure)
  assert.equal(salvageRefund(b).ore, 37);
  b.t = 'f_armory'; // 125 ore, 50 flux
  assert.deepEqual(salvageRefund(b), { ore: 62, flux: 25, worker: false });
});

test('free structures (the start hub, campaign kit structures) refund nothing', () => {
  const g = newGame({ factions: ['forge', 'thorn'] });
  const h0 = hub(g, 0), h1 = hub(g, 1);
  assert.equal(h0.free, true);
  assert.equal(h1.free, true);
  assert.deepEqual(salvageRefund(h0), { ore: 0, flux: 0, worker: false });
  assert.deepEqual(salvageRefund(h1), { ore: 0, flux: 0, worker: false }, 'no Grub back from the free Hive Heart');
  // a kit's pre-built structures are free too; a structure built in the game is not
  const kg = createGame({ seed: 3, map: 'duel', players: [{ faction: 'forge' }, { faction: 'forge' }], scenario: { seats: [{ pre: ['f_supply', 'f_barracks'] }, null] } });
  const pre = kg.ents.filter((e) => e.owner === 0 && (e.t === 'f_supply' || e.t === 'f_barracks'));
  assert.equal(pre.length, 2);
  assert.ok(pre.every((e) => e.free));
  const { tx, ty } = arena(g);
  assert.equal(building(g, 'f_supply', 0, tx, ty, true).free, false);
  // salvaging the free hub (with a second structure standing) gives nothing back
  const pl = g.players[0];
  pl.ore = 0;
  applyCommand(g, 0, { t: 'salvage', id: h0.id });
  assert.equal(h0.salv, SALVAGE_TIME);
  const [ev] = untilSalvaged(g);
  assert.ok(ev && h0.dead);
  assert.deepEqual([ev.ore, ev.flux, pl.ore, pl.flux], [0, 0, 0, 0]);
});

test('salvage again stops it; the countdown starts over next time', () => {
  const g = newGame();
  const { tx, ty } = arena(g);
  const b = building(g, 'f_barracks', 0, tx, ty, true);
  applyCommand(g, 0, { t: 'salvage', id: b.id });
  run(g, 60);
  assert.equal(b.salv, SALVAGE_TIME - 60);
  applyCommand(g, 0, { t: 'salvage', id: b.id });
  assert.equal(b.salv, 0);
  assert.equal(evs(g, 'salvage').at(-1).on, false);
  run(g, SALVAGE_TIME + 10);
  assert.ok(!b.dead, 'stopped: still standing');
  applyCommand(g, 0, { t: 'salvage', id: b.id });
  assert.equal(b.salv, SALVAGE_TIME);
});

test('destroyed during the countdown: no refund', () => {
  const g = newGame();
  const pl = g.players[0];
  const { tx, ty } = arena(g);
  const b = building(g, 'f_supply', 0, tx, ty, true);
  applyCommand(g, 0, { t: 'salvage', id: b.id });
  run(g, 50);
  pl.ore = 0;
  b.hp = 1;
  // an enemy rifleman finishes it
  const u = units(g, 1)[0];
  u.t = 'f_rifle'; u.x = b.x + 600; u.y = b.y; u.orders.length = 0;
  applyCommand(g, 1, { t: 'attack', ids: [u.id], target: b.id });
  let gone = 0;
  for (let i = 0; i < 80 && !gone; i++) { step(g); if (b.dead) gone = g.tick; assert.equal(evs(g, 'salvaged').length, 0); }
  assert.ok(gone, 'destroyed');
  assert.equal(pl.ore, 0);
  assert.equal(pl.stats.structuresLost, 1, 'a loss like any other');
});

test('the last structure cannot be salvaged; a structure being salvaged does not count as another', () => {
  const g = newGame();
  const h = hub(g, 0);
  const err = () => evs(g, 'err').map((e) => e.msg);
  applyCommand(g, 0, { t: 'salvage', id: h.id });
  assert.equal(h.salv, 0);
  assert.deepEqual(err(), ['Cannot salvage your last structure']);
  assert.equal(salvageBlock(g, 0, h), 'Cannot salvage your last structure');
  const { tx, ty } = arena(g);
  const b = building(g, 'f_supply', 0, tx, ty, true);
  assert.equal(salvageBlock(g, 0, h), '');
  applyCommand(g, 0, { t: 'salvage', id: b.id });
  assert.equal(b.salv, SALVAGE_TIME);
  run(g, 10);
  g.events.length = 0;
  applyCommand(g, 0, { t: 'salvage', id: h.id });
  assert.equal(h.salv, 0, 'the other structure is already being salvaged');
  assert.deepEqual(err(), ['Cannot salvage your last structure']);
  // an unfinished structure cannot be salvaged (cancel it instead), but it counts as another structure
  const site = building(g, 'f_barracks', 0, tx + 4, ty, false);
  assert.equal(salvageBlock(g, 0, site), 'Finish or cancel the construction first');
  applyCommand(g, 0, { t: 'salvage', id: site.id });
  assert.equal(site.salv, 0);
  applyCommand(g, 0, { t: 'salvage', id: h.id });
  assert.equal(h.salv, SALVAGE_TIME);
  // the site is cancelled: both salvages run on; the first to end goes, the other stops instead of ending the player
  applyCommand(g, 0, { t: 'cancel', id: site.id });
  const [ev] = untilSalvaged(g);
  assert.equal(ev.id, b.id);
  run(g, SALVAGE_TIME);
  assert.ok(!h.dead, 'the last structure stays');
  assert.equal(h.salv, 0);
  assert.ok(g.players[0].alive);
  // not your own: nothing happens
  applyCommand(g, 1, { t: 'salvage', id: h.id });
  assert.equal(h.salv, 0);
});

test('queued units and research are refunded in full first; a salvaging structure cannot train or research', () => {
  const g = newGame();
  const pl = g.players[0];
  const { tx, ty } = arena(g);
  const bar = building(g, 'f_barracks', 0, tx, ty, true);
  const lab = building(g, 'f_armory', 0, tx + 4, ty, true);
  building(g, 'f_supply', 0, tx, ty + 4, true);
  clearUnits(g, 0); // no ore delivered meanwhile
  pl.ore = 1000; pl.flux = 1000;
  run(g, 20);
  applyCommand(g, 0, { t: 'train', ids: [bar.id], type: 'f_rifle' });
  applyCommand(g, 0, { t: 'train', ids: [bar.id], type: 'f_gren' });
  applyCommand(g, 0, { t: 'research', id: lab.id, up: 'w1' });
  run(g, 5);
  const supply = pl.supply;
  applyCommand(g, 0, { t: 'salvage', id: bar.id });
  applyCommand(g, 0, { t: 'salvage', id: lab.id });
  assert.equal(pl.ore, 1000, 'every ore back');
  assert.equal(pl.flux, 1000, 'every flux back');
  assert.equal(pl.supply, supply - TYPES.f_rifle.supply - TYPES.f_gren.supply);
  assert.deepEqual([bar.queue.length, lab.res, pl.busy.w1], [0, null, false]);
  g.events.length = 0;
  applyCommand(g, 0, { t: 'train', ids: [bar.id], type: 'f_rifle' });
  applyCommand(g, 0, { t: 'research', id: lab.id, up: 'w1' });
  assert.equal(bar.queue.length, 0);
  assert.equal(lab.res, null);
  assert.deepEqual(evs(g, 'err').map((e) => e.msg), ['Dismantle in progress', 'Dismantle in progress']);
  untilSalvaged(g);
  assert.equal(pl.ore, 1000 + 75 + 62);
  assert.equal(pl.flux, 1000 + 25);
  assert.equal(pl.up.w, 0);
  void UPGRADES;
});

test('Thornkin: reabsorbing a structure brings its Grub back (and takes its supply)', () => {
  const g = newGame({ factions: ['thorn', 'thorn'] });
  const pl = g.players[0];
  clearUnits(g, 0);
  const { tx, ty } = arena(g);
  const b = building(g, 't_den', 0, tx, ty, true);
  pl.ore = 0;
  applyCommand(g, 0, { t: 'salvage', id: b.id });
  const [ev] = untilSalvaged(g);
  assert.ok(ev);
  assert.equal(pl.ore, Math.floor(TYPES.t_den.cost.ore / 2));
  const grubs = ofType(g, 't_worker', 0);
  assert.equal(grubs.length, 1, 'one Grub back');
  assert.equal(pl.supply, TYPES.t_worker.supply);
  // next to where the structure stood
  assert.ok(Math.abs(grubs[0].x - b.x) < 3 * 256 && Math.abs(grubs[0].y - b.y) < 3 * 256);
});

test('a salvaging supply structure still counts until it goes; units over the cap stay', () => {
  const g = newGame();
  const pl = g.players[0];
  const { tx, ty } = arena(g);
  const s = building(g, 'f_supply', 0, tx, ty, true);
  assert.equal(pl.supplyCap, 25);
  applyCommand(g, 0, { t: 'salvage', id: s.id });
  run(g, 40);
  assert.equal(pl.supplyCap, 25);
  untilSalvaged(g);
  assert.equal(pl.supplyCap, 15, 'the cap drops on the tick it goes');
  run(g, 20);
  assert.equal(pl.supplyCap, 15);
  assert.equal(units(g, 0).length, 8, 'the workers stay');
});

test('the supply cap drops on the very tick a salvage ends, off the 20-tick recount: no training over it', () => {
  const g = newGame();
  const pl = g.players[0];
  const { tx, ty } = arena(g);
  const s = building(g, 'f_supply', 0, tx, ty, true);
  const bar = building(g, 'f_barracks', 0, tx + 4, ty, true);
  clearUnits(g, 0);
  run(g, 20 - (g.tick % 20) + 7); // start off a recount tick
  assert.equal(pl.supplyCap, 25);
  pl.ore = 5000;
  applyCommand(g, 0, { t: 'salvage', id: s.id });
  const [ev] = untilSalvaged(g);
  assert.ok(ev);
  assert.notEqual(g.tick % 20, 0, 'the salvage ended between recounts');
  assert.equal(pl.supplyCap, TYPES[hub(g, 0).t].provides);
  // an army at the new cap (stands in for 15 supply of units until the next recount)
  pl.supply = pl.supplyCap;
  g.events.length = 0;
  applyCommand(g, 0, { t: 'train', ids: [bar.id], type: 'f_rifle' });
  assert.equal(bar.queue.length, 0, 'refused');
  assert.deepEqual(evs(g, 'err').map((e) => e.msg), ['Not enough supply: build more']);
});

test('on: true starts and on: false stops, and a repeat of either does nothing (two in one turn cannot undo a stop)', () => {
  const g = newGame();
  const { tx, ty } = arena(g);
  const b = building(g, 'f_barracks', 0, tx, ty, true);
  applyCommand(g, 0, { t: 'salvage', id: b.id, on: false });
  assert.equal(b.salv, 0, 'stop on a structure not being salvaged: nothing');
  applyCommand(g, 0, { t: 'salvage', id: b.id, on: true });
  applyCommand(g, 0, { t: 'salvage', id: b.id, on: true });
  assert.equal(b.salv, SALVAGE_TIME, 'a second start is ignored');
  assert.equal(evs(g, 'salvage').length, 1);
  run(g, 60);
  applyCommand(g, 0, { t: 'salvage', id: b.id, on: false });
  applyCommand(g, 0, { t: 'salvage', id: b.id, on: false });
  assert.equal(b.salv, 0, 'a double Stop stays stopped');
  run(g, SALVAGE_TIME + 10);
  assert.ok(!b.dead);
  for (const on of [1, 'yes', null]) applyCommand(g, 0, { t: 'salvage', id: b.id, on });
  assert.equal(b.salv, 0, 'a malformed on is ignored');
});

test('malformed salvage commands are ignored; salvage is deterministic and keeps the state integer', () => {
  const play = () => {
    const g = newGame({ factions: ['thorn', 'lumen'] });
    const { tx, ty } = arena(g);
    const b = building(g, 't_pit', 0, tx, ty, true);
    const c = building(g, 'l_supply', 1, tx + 5, ty, true);
    for (const bad of [{ t: 'salvage' }, { t: 'salvage', id: 'x' }, { t: 'salvage', id: -1 }, { t: 'salvage', id: 99999 }, { t: 'salvage', id: 1.5 }]) applyCommand(g, 0, bad);
    applyCommand(g, 0, { t: 'salvage', id: b.id });
    applyCommand(g, 1, { t: 'salvage', id: c.id });
    const hs = [];
    for (let i = 0; i < 160; i++) { step(g); if (i % 20 === 0) hs.push(hashGame(g)); }
    for (const e of g.ents) for (const k of ['salv', 'x', 'y', 'hp']) assert.ok(Number.isInteger(e[k]), `${e.t}.${k}`);
    for (const p of g.players) for (const k of ['ore', 'flux', 'supply']) assert.ok(Number.isInteger(p[k]));
    return { hs, g, b, c };
  };
  const a = play(), b = play();
  assert.deepEqual(a.hs, b.hs);
  assert.ok(a.b.dead && a.c.dead);
  // the salvage countdown is part of the hash
  const g1 = newGame(), g2 = newGame();
  const { tx, ty } = arena(g1);
  const s1 = building(g1, 'f_supply', 0, tx, ty, true);
  building(g2, 'f_supply', 0, tx, ty, true);
  applyCommand(g1, 0, { t: 'salvage', id: s1.id });
  assert.notEqual(hashGame(g1), hashGame(g2));
});
