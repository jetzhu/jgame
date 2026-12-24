import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyCommand, step, TYPES, UPGRADES, _test } from '../src/sim/game.js';
import { TILE, TPS } from '../src/sim/math.js';
import { SHIELD_DELAY, SHIELD_RATE } from '../src/sim/data.js';
import { newGame, run, unit, building, arena, collect } from './sim-helpers.js';

/** game on the 4-player map with an open arena far from the bases */
function setup(factions = ['forge', 'lumen'], teams = null) {
  const g = newGame({ map: 'winds', factions, teams });
  const a = arena(g);
  return { g, a, X: a.tx + 2, Y: a.ty + 6 };
}
/** step until `attacker` fires; returns that shot event */
function firstShot(g, attacker, max = 200) {
  for (let i = 0; i < max; i++) {
    step(g);
    const s = g.events.find((e) => e.k === 'shot' && e.id === attacker.id);
    if (s) return s;
  }
  return null;
}
function hitOnce(attType, tgtType, mod = () => {}) {
  const { g, X, Y } = setup(['forge', 'lumen']);
  const a = unit(g, attType, 0, X, Y);
  const t = unit(g, tgtType, 1, X + 2, Y);
  mod(g, a, t);
  const hp = t.hp, sh = t.sh;
  applyCommand(g, 0, { t: 'attack', ids: [a.id], target: t.id });
  const s = firstShot(g, a);
  assert.ok(s, `${attType} fires at ${tgtType}`);
  assert.equal(s.tid, t.id);
  return { g, a, t, dhp: hp - t.hp, dsh: sh - t.sh };
}

// expected numbers come from the data, so balance changes don't break the rules tests
const RW = TYPES.f_rifle.weapon, WW = TYPES.f_walker.weapon, WA = TYPES.f_walker.armor, RA = TYPES.f_rifle.armor;

test('damage = dmg + armored bonus + weapon upgrade - armor, at least 1', () => {
  assert.ok(!RW.bonus && WW.bonus && WW.bonus.armored > 0 && TYPES.f_walker.tags.includes('armored') && TYPES.f_rifle.tags.includes('light'));
  assert.equal(hitOnce('f_rifle', 'f_walker').dhp, RW.dmg - WA, 'rifle vs walker armor');
  assert.equal(hitOnce('f_walker', 'f_walker').dhp, WW.dmg + WW.bonus.armored - WA, 'armored bonus');
  assert.equal(hitOnce('f_walker', 'f_rifle').dhp, WW.dmg - RA, 'no bonus against light');
  assert.equal(hitOnce('f_walker', 'f_walker', (g) => { g.players[0].up.w = 1; }).dhp, WW.dmg + WW.bonus.armored + WW.up - WA, 'weapons upgrade adds weapon.up');
  assert.equal(hitOnce('f_rifle', 'f_walker', (g) => { g.players[0].up.w = 2; }).dhp, RW.dmg + 2 * RW.up - WA);
  assert.equal(hitOnce('f_walker', 'f_rifle', (g) => { g.players[1].up.a = 2; }).dhp, WW.dmg - RA - 2, 'armor upgrade');
  assert.equal(hitOnce('f_rifle', 'f_walker', (g) => { g.players[1].up.a = 50; }).dhp, 1, 'minimum 1 damage');
});

test('shields absorb damage first, ignoring armor; the rest goes through armor', () => {
  assert.ok(TYPES.l_warden.shields > WW.dmg && TYPES.l_warden.tags.includes('light'));
  let r = hitOnce('f_walker', 'l_warden');
  assert.equal(r.dsh, WW.dmg);
  assert.equal(r.dhp, 0);
  r = hitOnce('f_walker', 'l_warden', (g) => { g.players[1].up.a = 2; });
  assert.equal(r.dsh, WW.dmg, 'armor does not reduce shield damage');
  r = hitOnce('f_walker', 'l_warden', (g, a, t) => { t.sh = 10; t.lastHit = g.tick; });
  assert.equal(r.dsh, 10);
  assert.equal(r.dhp, WW.dmg - 10 - TYPES.l_warden.armor, 'overflow minus armor');
  r = hitOnce('f_walker', 'l_lancer', (g, a, t) => { t.sh = 5; t.lastHit = g.tick; });
  assert.equal(r.dhp, WW.dmg + WW.bonus.armored - 5 - TYPES.l_lancer.armor, 'armored bonus applies before shields');
});

test('shields recharge only 7 s after the last hit, at SHIELD_RATE per second (structures twice as fast)', () => {
  const { g, X, Y } = setup(['forge', 'lumen']);
  const w = unit(g, 'l_warden', 1, X, Y);
  const pr = building(g, 'l_supply', 1, X + 4, Y);
  w.sh = 10; pr.sh = 10;
  w.lastHit = g.tick; pr.lastHit = g.tick;
  run(g, SHIELD_DELAY - 1);
  assert.equal(w.sh, 10, 'no recharge before the delay');
  assert.equal(pr.sh, 10);
  run(g, 1 + 5 * TPS);
  assert.ok(Math.abs(w.sh - 10 - 5 * SHIELD_RATE) <= 1, `unit shields after 5 s: ${w.sh}`);
  assert.ok(Math.abs(pr.sh - 10 - 10 * SHIELD_RATE) <= 2, `structure shields after 5 s: ${pr.sh}`);
  assert.equal(w.hp, TYPES.l_warden.hp, 'shields do not heal hp');
  run(g, 60 * TPS);
  assert.equal(w.sh, TYPES.l_warden.shields, 'capped at max');
  assert.equal(pr.sh, TYPES.l_supply.shields);
  // a new hit restarts the delay
  w.sh = 10; w.lastHit = g.tick;
  run(g, SHIELD_DELAY - 1);
  assert.equal(w.sh, 10);
});

test('Thornkin units and finished structures regenerate; others do not', () => {
  const { g, X, Y } = setup(['forge', 'thorn']);
  const s = unit(g, 't_skitter', 1, X, Y);
  const r = unit(g, 't_ravager', 1, X + 3, Y);
  const nest = building(g, 't_supply', 1, X + 6, Y);
  const site = building(g, 't_supply', 1, X + 6, Y + 4, false);
  const rifle = unit(g, 'f_rifle', 0, X, Y + 10);
  const pl = building(g, 'l_supply', 0, X + 3, Y + 10); // a shielded type owned by forge still never regenerates hp
  s.hp = 20; r.hp = 100; nest.hp = 100; rifle.hp = 20; pl.hp = 50;
  const siteHp0 = site.hp;
  run(g, 5 * TPS);
  assert.equal(s.hp, 20 + 5 * TYPES.t_skitter.regen);
  assert.equal(r.hp, 100 + 5 * TYPES.t_ravager.regen);
  assert.equal(nest.hp, 100 + 5 * TYPES.t_supply.regen);
  assert.equal(rifle.hp, 20, 'no regeneration for Forge');
  assert.equal(pl.hp, 50, 'no hp regeneration for Lumen');
  assert.ok(site.hp > siteHp0, 'construction raises hp');
  run(g, 400 * TPS / 20);
  assert.ok(s.hp <= TYPES.t_skitter.hp);
});

test('splash hits nearby enemies for half, never allies or own units, and stays on its layer', () => {
  // seat 0 and seat 2 are allies (team 0); seat 1 is the enemy
  const { g, X, Y } = setup(['forge', 'forge', 'forge'], [0, 1, 0]);
  const gren = unit(g, 'f_gren', 0, X, Y);
  const A = unit(g, 'f_worker', 1, X + 4, Y);
  const B = unit(g, 'f_worker', 1, X + 4, Y, 0, 128);
  const C = unit(g, 'f_worker', 0, X + 4, Y, 0, -128);
  const D = unit(g, 'f_worker', 2, X + 4, Y, 128, 0);
  const E = unit(g, 'f_worker', 1, X + 6, Y, 128, 0);
  const H = unit(g, 'f_hawk', 1, X + 4, Y);
  applyCommand(g, 1, { t: 'stop', ids: [H.id] });
  applyCommand(g, 0, { t: 'attack', ids: [gren.id], target: A.id });
  const shot = firstShot(g, gren);
  assert.ok(shot);
  assert.equal(shot.splash, TYPES.f_gren.weapon.splash);
  const GW = TYPES.f_gren.weapon, KA = TYPES.f_worker.armor;
  assert.equal(TYPES.f_worker.hp - A.hp, GW.dmg - KA, 'full damage to the target');
  assert.equal(TYPES.f_worker.hp - B.hp, Math.floor(GW.dmg / 2) - KA, 'half damage to an enemy in the radius');
  assert.equal(C.hp, TYPES.f_worker.hp, 'own unit untouched');
  assert.equal(D.hp, TYPES.f_worker.hp, 'allied unit untouched');
  assert.equal(E.hp, TYPES.f_worker.hp, 'enemy outside the radius untouched');
  assert.equal(H.hp, TYPES.f_hawk.hp, 'air unit above is not hit by ground splash');
});

test('splash damage also applies the armored bonus and the target armor', () => {
  const { g, X, Y } = setup(['lumen', 'forge']);
  const st = unit(g, 'l_strider', 0, X, Y);
  const A = unit(g, 'f_worker', 1, X + 5, Y);
  const B = unit(g, 'f_walker', 1, X + 5, Y, 0, 200);
  applyCommand(g, 1, { t: 'hold', ids: [A.id, B.id] });
  applyCommand(g, 0, { t: 'attack', ids: [st.id], target: A.id });
  assert.ok(firstShot(g, st));
  const SW = TYPES.l_strider.weapon;
  assert.equal(TYPES.f_walker.hp - B.hp, Math.floor((SW.dmg + (SW.bonus ? SW.bonus.armored : 0)) / 2) - WA);
});

test('air and ground targeting rules', () => {
  const { g, X, Y } = setup(['forge', 'thorn']);
  const walker = unit(g, 'f_walker', 0, X, Y);
  const rifle = unit(g, 'f_rifle', 0, X, Y + 2);
  const wasp = unit(g, 't_wasp', 1, X + 3, Y + 1);
  applyCommand(g, 0, { t: 'attack', ids: [walker.id, rifle.id], target: wasp.id });
  assert.equal(walker.orders.length, 0, 'ground-only weapon cannot be ordered to attack air');
  assert.equal(rifle.orders[0].k, 'attack');
  // a melee ground unit never acquires an air target
  const g2 = setup(['thorn', 'forge']);
  const sk = unit(g2.g, 't_skitter', 0, g2.X, g2.Y);
  const hawk = unit(g2.g, 'f_hawk', 1, g2.X + 2, g2.Y);
  applyCommand(g2.g, 1, { t: 'stop', ids: [hawk.id] });
  hawk.hp = 1000;
  const shots = collect(g2.g, 100, 'shot');
  assert.ok(!shots.some((s) => s.id === sk.id), 'skitter cannot hit air');
  assert.ok(shots.some((s) => s.id === hawk.id && s.tid === sk.id), 'the hawk shoots the skitter');
  // air units fly over water and rock
  const g3 = newGame({ map: 'duel', factions: ['forge', 'forge'] });
  const c = g3.map.w / 2;
  const h3 = unit(g3, 'f_hawk', 0, c - 8, c);
  const w3 = unit(g3, 'f_rifle', 0, c - 8, c + 1);
  applyCommand(g3, 0, { t: 'move', ids: [h3.id], x: (c + 8) * TILE, y: c * TILE + 128 });
  applyCommand(g3, 0, { t: 'move', ids: [w3.id], x: (c + 8) * TILE, y: (c + 1) * TILE + 128 });
  run(g3, 200);
  assert.ok(Math.abs(h3.x - (c + 8) * TILE) < TILE, 'hawk crossed the lake');
  assert.equal(g3.map.tiles[Math.floor(w3.y / TILE) * g3.map.w + Math.floor(w3.x / TILE)], 0, 'ground unit stays on ground');
});

test('target priority: armed units before workers and structures', () => {
  const { g, X, Y } = setup(['forge', 'forge']);
  const r = unit(g, 'f_rifle', 0, X, Y);
  const wk = unit(g, 'f_worker', 1, X + 2, Y);
  const bld = building(g, 'f_supply', 1, X - 3, Y);
  const foe = unit(g, 'f_rifle', 1, X + 4, Y + 2);
  run(g, ACQ());
  assert.equal(r.target, foe.id, 'armed enemy first');
  _test.kill(g, foe, -1);
  run(g, ACQ() + 1);
  assert.equal(r.target, wk.id, 'then the worker');
  _test.kill(g, wk, -1);
  run(g, ACQ() + 1);
  assert.equal(r.target, bld.id, 'then the structure');
});
const ACQ = () => 6;

test('towers fire at enemies in range with their own cooldown, and not while under construction', () => {
  const { g, X, Y } = setup(['forge', 'thorn']);
  const tur = building(g, 'f_turret', 0, X, Y);
  const site = building(g, 'f_turret', 0, X, Y + 8, false);
  const sk = unit(g, 't_ravager', 1, X + 6, Y);
  applyCommand(g, 1, { t: 'hold', ids: [sk.id] });
  sk.hp = 5000;
  const far = unit(g, 't_skitter', 1, X + 13, Y + 8);
  applyCommand(g, 1, { t: 'hold', ids: [far.id] });
  const shots = collect(g, 200, 'shot').filter((s) => s.id === tur.id || s.id === site.id);
  assert.ok(shots.length >= 5);
  assert.ok(shots.every((s) => s.id === tur.id && s.tid === sk.id), 'only the finished tower shoots, at the unit in range');
  for (let i = 1; i < shots.length; i++) assert.equal(shots[i].tick - shots[i - 1].tick, TYPES.f_turret.weapon.cd, 'tower fires every cd ticks');
  assert.equal(far.hp, TYPES.t_skitter.hp);
  // towers prefer units over structures
  const g2 = setup(['forge', 'thorn']);
  const t2 = building(g2.g, 'f_turret', 0, g2.X, g2.Y);
  building(g2.g, 't_supply', 1, g2.X + 3, g2.Y);
  const u2 = unit(g2.g, 't_worker', 1, g2.X + 7, g2.Y + 3);
  applyCommand(g2.g, 1, { t: 'stop', ids: [u2.id] });
  const s2 = collect(g2.g, 10, 'shot').filter((s) => s.id === t2.id);
  assert.ok(s2.length >= 1);
  assert.equal(s2[0].tid, u2.id);
});

test('units fire every weapon.cd ticks', () => {
  const { g, X, Y } = setup(['forge', 'forge']);
  const r = unit(g, 'f_rifle', 0, X, Y);
  const w = unit(g, 'f_worker', 1, X + 3, Y); // idle workers don't shoot back
  w.hp = 100000;
  applyCommand(g, 1, { t: 'stop', ids: [w.id] });
  applyCommand(g, 0, { t: 'attack', ids: [r.id], target: w.id });
  const shots = collect(g, 100, 'shot').filter((s) => s.id === r.id);
  assert.ok(shots.length >= 5);
  for (let i = 1; i < shots.length; i++) assert.equal(shots[i].tick - shots[i - 1].tick, TYPES.f_rifle.weapon.cd);
});

test('kills: death event, kill and loss stats, supply freed', () => {
  const { g, X, Y } = setup(['forge', 'thorn']);
  const r = unit(g, 'f_walker', 0, X, Y);
  const v = unit(g, 't_worker', 1, X + 3, Y);
  applyCommand(g, 1, { t: 'stop', ids: [v.id] });
  const sup = g.players[1].supply;
  applyCommand(g, 0, { t: 'attack', ids: [r.id], target: v.id });
  const deaths = collect(g, 200, 'death');
  assert.equal(deaths.length, 1);
  assert.deepEqual([deaths[0].id, deaths[0].owner, deaths[0].building], [v.id, 1, false]);
  assert.ok(v.dead);
  assert.equal(g.players[0].stats.kills, 1);
  assert.equal(g.players[1].stats.unitsLost, 1);
  assert.equal(g.players[1].supply, sup - 1);
  assert.equal(r.orders.length, 0, 'attack order ends with the target');
  // structures count as structuresLost
  const b = building(g, 't_supply', 1, X + 3, Y + 3);
  b.hp = 1;
  applyCommand(g, 0, { t: 'attack', ids: [r.id], target: b.id });
  const d2 = collect(g, 200, 'death');
  assert.ok(d2.some((d) => d.id === b.id && d.building));
  assert.equal(g.players[1].stats.structuresLost, 1);
  assert.equal(g.players[0].stats.kills, 2);
});

test('research: weapons I raises damage; level II needs level I; one at a time; cancel refunds', () => {
  const { g, X, Y } = setup(['forge', 'forge']);
  const pl = g.players[0];
  pl.ore = 1000; pl.flux = 1000;
  const arm = building(g, 'f_armory', 0, X, Y);
  const arm2 = building(g, 'f_armory', 0, X, Y + 4);
  applyCommand(g, 0, { t: 'research', id: arm.id, up: 'w2' });
  assert.equal(arm.res, null, 'w2 needs w1');
  applyCommand(g, 0, { t: 'research', id: arm.id, up: 'w1' });
  assert.deepEqual(arm.res, { up: 'w1', prog: 0 });
  assert.equal(pl.ore, 900);
  applyCommand(g, 0, { t: 'research', id: arm2.id, up: 'w1' });
  assert.equal(arm2.res, null, 'same upgrade not researched twice at once');
  applyCommand(g, 0, { t: 'research', id: arm2.id, up: 'a1' });
  assert.equal(arm2.res.up, 'a1');
  applyCommand(g, 0, { t: 'cancel', id: arm2.id });
  assert.equal(arm2.res, null);
  assert.deepEqual([pl.ore, pl.flux], [900, 900], 'research cancel refunds fully');
  const evs = collect(g, UPGRADES.w1.time, 'research');
  assert.equal(evs.length, 1);
  assert.equal(pl.up.w, 1);
  assert.equal(arm.res, null);
  applyCommand(g, 0, { t: 'research', id: arm.id, up: 'w1' });
  assert.equal(arm.res, null, 'already researched');
  // the upgrade is used by every unit
  const r = unit(g, 'f_rifle', 0, X + 6, Y);
  const t = unit(g, 'f_walker', 1, X + 9, Y);
  applyCommand(g, 1, { t: 'stop', ids: [t.id] });
  applyCommand(g, 0, { t: 'attack', ids: [r.id], target: t.id });
  assert.ok(firstShot(g, r));
  assert.equal(TYPES.f_walker.hp - t.hp, RW.dmg + RW.up - WA);
  // a destroyed research structure frees the upgrade for another
  applyCommand(g, 0, { t: 'research', id: arm.id, up: 'w2' });
  assert.equal(arm.res.up, 'w2');
  _test.kill(g, arm, 1);
  applyCommand(g, 0, { t: 'research', id: arm2.id, up: 'w2' });
  assert.equal(arm2.res && arm2.res.up, 'w2');
});

test('hold position fires in range but never chases; idle units chase within their leash', () => {
  const { g, X, Y } = setup(['forge', 'forge']);
  const r = unit(g, 'f_rifle', 0, X, Y);
  const wk = unit(g, 'f_worker', 1, X + 7, Y);
  applyCommand(g, 0, { t: 'hold', ids: [r.id] });
  const x0 = r.x, y0 = r.y;
  run(g, 100);
  assert.deepEqual([r.x, r.y], [x0, y0], 'held in place');
  assert.equal(wk.hp, TYPES.f_worker.hp, 'target out of range is not chased');
  // in range: fires without moving
  wk.x = r.x + 4 * TILE;
  run(g, 20);
  assert.ok(wk.hp < TYPES.f_worker.hp);
  assert.deepEqual([r.x, r.y], [x0, y0]);
  // a held unit is not pushed by friendly traffic
  const pusher = unit(g, 'f_rifle', 0, X, Y, 20, 0);
  applyCommand(g, 0, { t: 'move', ids: [pusher.id], x: r.x - 3 * TILE, y: r.y });
  run(g, 30);
  assert.deepEqual([r.x, r.y], [x0, y0], 'not pushed');
  // idle: chases a target in sight
  const { g: g2, X: X2, Y: Y2 } = setup(['forge', 'forge']);
  const r2 = unit(g2, 'f_rifle', 0, X2, Y2);
  const w2 = unit(g2, 'f_worker', 1, X2 + 7, Y2);
  run(g2, 100);
  assert.ok(w2.hp < TYPES.f_worker.hp, 'idle unit engages');
  assert.ok(r2.x > X2 * TILE + TILE, 'by moving into range');
});

test('attack-move engages enemies on the way; a plain move does not', () => {
  for (const kind of ['attack', 'move']) {
    const { g, X, Y } = setup(['forge', 'forge']);
    const r = unit(g, 'f_rifle', 0, X, Y);
    const wk = unit(g, 'f_worker', 1, X + 6, Y + 2);
    applyCommand(g, 1, { t: 'hold', ids: [wk.id] }); // keep it in place (workers have a weak weapon)
    wk.hp = 20;
    const gx = (X + 11) * TILE + 128, gy = Y * TILE + 128;
    applyCommand(g, 0, { t: kind, ids: [r.id], x: gx, y: gy });
    assert.equal(r.orders[0].k, kind === 'attack' ? 'amove' : 'move');
    let fired = false;
    for (let i = 0; i < 400; i++) {
      const k = r.orders[0] && r.orders[0].k;
      step(g);
      if (k && g.events.some((e) => e.k === 'shot' && e.id === r.id)) fired = true; // fired while still under orders
    }
    if (kind === 'attack') {
      assert.ok(fired && wk.dead, 'attack-move kills the enemy on its path');
      assert.ok(Math.abs(r.x - gx) < TILE && Math.abs(r.y - gy) < TILE, 'then reaches its destination');
      assert.equal(r.orders.length, 0);
    } else {
      assert.ok(!fired, 'a move order ignores enemies');
      assert.ok(Math.abs(r.x - gx) < TILE);
    }
  }
});

test('queued orders run in sequence (shift)', () => {
  const { g, X, Y } = setup(['forge', 'forge']);
  const r = unit(g, 'f_rifle', 0, X, Y);
  const p1 = [(X + 4) * TILE + 128, Y * TILE + 128], p2 = [(X + 4) * TILE + 128, (Y + 4) * TILE + 128];
  applyCommand(g, 0, { t: 'move', ids: [r.id], x: p1[0], y: p1[1] });
  applyCommand(g, 0, { t: 'move', ids: [r.id], x: p2[0], y: p2[1], q: true });
  assert.equal(r.orders.length, 2);
  run(g, 300);
  assert.ok(Math.abs(r.x - p2[0]) < 64 && Math.abs(r.y - p2[1]) < 64);
  assert.equal(r.orders.length, 0);
});

test('blast (docs/ADVANCED.md 3.6, Deep Tier M4): a weapon with splash and at least 2 tiles of reach; Braced halves it, never a melee cleave', async () => {
  const { BLAST } = await import('../src/sim/abilities.js');
  const blast = Object.values(TYPES).filter((T) => T.weapon && T.weapon.splash && T.weapon.range >= 2 * TILE).map((T) => T.id).sort();
  // (M5: the anchored Jackrig's flak is blast too, but it hits only flyers, which are never Braced)
  // (M6: the Breaker's shell and the Sower's pod are delayed blasts)
  assert.deepEqual(blast, ['f_breaker', 'f_gren', 'f_outrig_d', 'l_strider', 't_sower'], 'the Grenadier and the Strider are the blast weapons (the Thrasher cleave is not)');
  assert.equal(BLAST, 1);
  // a Braced Rifleman takes half a Grenadier shell, a Braced Skitter the whole of a Thrasher bite
  const shell = (brace) => {
    const { g, X, Y } = setup(['forge', 'forge']);
    g.tech = 'deep';
    const a = unit(g, 'f_gren', 0, X, Y), t = unit(g, 'f_rifle', 1, X + 3, Y);
    t.orders.push({ k: 'hold' });
    if (brace) t.braceUntil = 100000;
    const hp = t.hp;
    applyCommand(g, 0, { t: 'attack', ids: [a.id], target: t.id });
    firstShot(g, a);
    run(g, 40);
    return hp - t.hp;
  };
  const full = shell(false), half = shell(true);
  assert.ok(full > 0 && half === Math.floor(full / 2), `shell ${full} -> braced ${half}`);
  const bite = (brace) => {
    const { g, X, Y } = setup(['thorn', 'thorn']);
    g.tech = 'deep';
    const a = unit(g, 't_ravager', 0, X, Y), t = unit(g, 't_skitter', 1, X + 1, Y);
    t.orders.push({ k: 'hold' });
    if (brace) t.braceUntil = 100000;
    const hp = t.hp;
    applyCommand(g, 0, { t: 'attack', ids: [a.id], target: t.id });
    firstShot(g, a);
    return hp - t.hp;
  };
  assert.equal(bite(true), bite(false), 'a melee cleave is not blast');
});
