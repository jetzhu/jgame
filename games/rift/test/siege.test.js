// Deep Tier M6, Siege (docs/ADVANCED.md 3.3, 3.6, 3.7, 3.9, 4.1-4.3, 7.2; docs/AUTOMATION.md 2.2): delayed hits,
// ground zones, the Shaken status, workers' half damage, minimum range for every order kind, the siege rules on patrol
// and guard, the Heliostat's forms, and Hard's dodging.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyCommand, step, hashGame, refreshTypes, _test, TYPES } from '../src/sim/game.js';
import { UPGRADES, ZONES, ZONE_CAP, SHAKE_TIME, upgradeTypes } from '../src/sim/data.js';
import { newAi, dodgeOnly, tacticsOnly, utilityOnly } from '../src/sim/ai.js';
import { SIEGE } from '../src/sim/auto.js';
import { TILE, TPS, sec, tiles } from '../src/sim/math.js';
import { unit, building, arena, run, clearUnits } from './sim-helpers.js';

const HALFT = TILE / 2;
const at = (n) => n * TILE + HALFT;

function lab(factions = ['forge', 'thorn'], tech = 'deep', seed = 5) {
  const g = createGame({ seed, map: 'winds', players: factions.map((faction, i) => ({ name: `P${i}`, faction, team: i })), tech });
  for (let s = 0; s < g.players.length; s++) clearUnits(g, s);
  const a = arena(g, 22, 16);
  return { g, X: a.tx + 2, Y: a.ty + 8 };
}
const cmd = (g, seat, c) => applyCommand(g, seat, c);
const hp = (e) => e.hp + (e.sh || 0);

// ---------------------------------------------------------------- data

test('the siege roster (4.1-4.3): Breaker, Sower, Heliostat in both forms at the end of their producers, with their kits', () => {
  assert.equal(TYPES.f_foundry.trains.at(-1), 'f_breaker');
  assert.equal(TYPES.t_pit.trains.at(-2), 't_sower'); // (M7: the Rootmaw after it)
  assert.equal(TYPES.l_resonator.trains.at(-1), 'l_helio');
  assert.deepEqual([TYPES.f_breaker.req, TYPES.t_sower.req, TYPES.l_helio.req], [['f_crane'], ['t_taproot'], ['l_lens']]);
  const B = TYPES.f_breaker.weapon, S = TYPES.t_sower.weapon, H = TYPES.l_helio_d.weapon;
  assert.deepEqual([B.range, B.min, B.land, B.splash, B.siege, B.bonus.structure], [tiles(10), tiles(3), sec(1.25), tiles(1), true, 60]);
  assert.deepEqual([S.range, S.min, S.land, S.zone, S.siege], [tiles(9), tiles(3), sec(1), 'bramble', true]);
  assert.deepEqual([H.range, H.min, H.siege, H.bonus.structure, TYPES.l_helio_d.speed], [tiles(11), tiles(4), true, 66, 0]);
  assert.ok(!TYPES.f_breaker.weapon.air && !TYPES.t_sower.weapon.air && !TYPES.l_helio_d.weapon.air, 'no siege unit hits air');
  assert.equal(TYPES.l_helio.mode.to, 'l_helio_d');
  assert.equal(TYPES.l_helio_d.mode.to, 'l_helio');
  assert.ok(!TYPES.l_helio.mode.auto, 'the Heliostat never unfolds by itself');
  assert.deepEqual([...SIEGE].sort(), ['f_breaker', 'l_helio', 'l_helio_d', 't_sower']);
  // research (6)
  assert.deepEqual(upgradeTypes(UPGRADES.f_fuses), ['f_breaker']);
  assert.deepEqual(upgradeTypes(UPGRADES.t_roots), ['t_sower'], 'a zone research improves the units that plant the zone');
  assert.deepEqual(upgradeTypes(UPGRADES.l_unfold), ['l_helio']);
  for (const k of ['f_fuses', 't_roots', 'l_unfold']) assert.equal(UPGRADES[k].tier, 3, k);
  assert.ok(UPGRADES.t_bark.effect.types.includes('t_sower'), 'Bark Hide covers the Sower');
  assert.deepEqual([ZONES.bramble.r, ZONES.bramble.life, ZONES.bramble.every, ZONES.bramble.dmg, ZONES.bramble.sdmg, ZONES.bramble.slow, ZONE_CAP, SHAKE_TIME], [tiles(1.25), sec(6), 10, 5, 10, 25, 12, sec(5)]);
});

// ---------------------------------------------------------------- delayed hits (3.7)

test('a Breaker shell lands where the target stood, 1.25 s later: a unit that walked out escapes, one that stays is hit', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const br = unit(g, 'f_breaker', 0, X, Y);
  const stay = unit(g, 'f_walker', 1, X + 7, Y);
  cmd(g, 0, { t: 'attack', ids: [br.id], target: stay.id });
  const fired = run(g, 60, () => g.hits.length > 0);
  assert.ok(fired < 60 && g.hits.length === 1, 'fired');
  const h = g.hits[0];
  assert.deepEqual([h.x, h.y, h.at - h.t0, h.owner, h.type], [stay.x, stay.y, sec(1.25), 0, 'f_breaker']);
  stay.cd = 1e6;
  const hp0 = stay.hp;
  run(g, h.at - g.tick);
  assert.equal(stay.hp, hp0, 'nothing before it lands');
  run(g, 1);
  assert.equal(g.hits.length, 0);
  // 30 + 0 bonus - armor 1 (Walker) at the centre
  assert.equal(hp0 - stay.hp, 30 - TYPES.f_walker.armor);
  // a unit that walks away is not hit
  const g2 = lab(['forge', 'forge']);
  const b2 = unit(g2.g, 'f_breaker', 0, g2.X, g2.Y);
  const run2 = unit(g2.g, 'f_rifle', 1, g2.X + 7, g2.Y);
  cmd(g2.g, 0, { t: 'attack', ids: [b2.id], target: run2.id });
  run(g2.g, 60, () => g2.g.hits.length > 0);
  cmd(g2.g, 1, { t: 'move', ids: [run2.id], x: at(g2.X + 7), y: at(g2.Y + 6) });
  const r0 = run2.hp;
  run(g2.g, sec(1.25) + 1);
  assert.equal(run2.hp, r0, 'walked out of the marker');
});

test('delayed hits: full damage within 0.4 tiles, half out to the radius, enemies only, workers half without the light bonus, a dead shooter still deals it and gets the kill', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const br = unit(g, 'f_breaker', 0, X, Y);
  const t = unit(g, 'f_walker', 1, X + 7, Y);
  const edge = unit(g, 'f_walker', 1, X + 7, Y, TILE + TYPES.f_walker.radius - 40, 0); // its edge within 1 tile, beyond 0.4
  const own = unit(g, 'f_rifle', 0, X + 7, Y, 0, 60);
  const worker = unit(g, 'f_worker', 1, X + 7, Y, 0, -70);
  for (const e of [t, edge, own, worker]) { e.orders.push({ k: 'hold' }); e.cd = 1e6; } // nobody else fires
  cmd(g, 0, { t: 'attack', ids: [br.id], target: t.id });
  run(g, 60, () => g.hits.length > 0);
  const before = [t.hp, edge.hp, own.hp, worker.hp];
  _test.kill(g, br, -1); // the shooter dies in flight
  run(g, sec(1.25) + 1);
  const d = [before[0] - t.hp, before[1] - edge.hp, before[2] - own.hp, before[3] - worker.hp];
  assert.equal(d[0], 30 - TYPES.f_walker.armor, 'full at the centre');
  assert.equal(d[1], Math.floor(30 / 2) - TYPES.f_walker.armor, 'half beyond 0.4 tiles');
  assert.equal(d[2], 0, 'never its own side');
  assert.equal(d[3], Math.floor(30 / 2) - TYPES.f_worker.armor, 'workers take half (3.6)');
  // the kill credit goes to the owner of a shooter that died
  const g2 = lab(['forge', 'forge']);
  const b2 = unit(g2.g, 'f_breaker', 0, g2.X, g2.Y);
  const v = unit(g2.g, 'f_rifle', 1, g2.X + 7, g2.Y);
  v.orders.push({ k: 'hold' });
  v.hp = 5;
  cmd(g2.g, 0, { t: 'attack', ids: [b2.id], target: v.id });
  run(g2.g, 60, () => g2.g.hits.length > 0);
  _test.kill(g2.g, b2, -1);
  const k0 = g2.g.players[0].stats.kills || 0;
  run(g2.g, sec(1.25) + 1);
  assert.ok(v.dead);
  assert.equal((g2.g.players[0].stats.kills || 0) - k0, 1, 'credit to the dead shooter\'s owner');
});

test('Fast Fuses cuts the Breaker\'s flight to 0.75 s', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  g.players[0].up.f_fuses = 1;
  refreshTypes(g);
  const br = unit(g, 'f_breaker', 0, X, Y);
  const t = unit(g, 'f_walker', 1, X + 7, Y);
  cmd(g, 0, { t: 'attack', ids: [br.id], target: t.id });
  run(g, 60, () => g.hits.length > 0);
  assert.equal(g.hits[0].at - g.hits[0].t0, sec(0.75));
});

// ---------------------------------------------------------------- Shaken and siege bonus (3.6)

test('siege fire Shakes a structure (5 s, no repair: manual, patrol and guard wait), the structure bonus applies', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const tw = building(g, 'f_turret', 1, X + 9, Y - 1);
  const br = unit(g, 'f_breaker', 0, X, Y);
  const eng = unit(g, 'f_worker', 1, X + 12, Y);
  g.players[1].ore = 1000;
  cmd(g, 0, { t: 'attack', ids: [br.id], target: tw.id });
  run(g, 80, () => g.hits.length > 0);
  const landAt = g.hits[0].at;
  const hp0 = tw.hp;
  run(g, sec(1.25) + 1);
  assert.equal(hp0 - tw.hp, 30 + 60 - TYPES.f_turret.armor, 'damage + structure bonus - armor');
  assert.equal(tw.shakeUntil, landAt + SHAKE_TIME, 'Shaken for 5 s from the landing');
  _test.kill(g, br, -1); // (an idle Breaker would fire again)
  cmd(g, 1, { t: 'repair', ids: [eng.id], target: tw.id });
  const h1 = tw.hp, ore = g.players[1].ore;
  run(g, sec(3));
  assert.equal(tw.hp, h1, 'no repair while Shaken');
  assert.equal(g.players[1].ore, ore, 'and nothing paid');
  run(g, SHAKE_TIME);
  assert.ok(tw.hp > h1, 'repair resumes once the Shaken status ends');
  // units are never Shaken
  const g2 = lab(['forge', 'forge']);
  const b2 = unit(g2.g, 'f_breaker', 0, g2.X, g2.Y);
  const w2 = unit(g2.g, 'f_walker', 1, g2.X + 7, g2.Y);
  cmd(g2.g, 0, { t: 'attack', ids: [b2.id], target: w2.id });
  run(g2.g, 80, () => g2.g.hits.length > 0);
  run(g2.g, sec(1.3));
  assert.equal(w2.shakeUntil, 0);
});

test('an Engineer on guard or patrol does not start a repair on a Shaken structure', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const tw = building(g, 'f_turret', 0, X + 4, Y - 1);
  tw.hp = 100;
  tw.lastHit = -1e6;
  tw.shakeUntil = g.tick + sec(4);
  g.players[0].ore = 1000;
  const eng = unit(g, 'f_worker', 0, X, Y);
  cmd(g, 0, { t: 'guard', ids: [eng.id], target: tw.id });
  run(g, sec(3));
  assert.equal(tw.hp, 100, 'guard waits while Shaken');
  run(g, sec(4));
  assert.ok(tw.hp > 100, 'then repairs its ward');
});

// ---------------------------------------------------------------- zones (3.9)

test('a Sower pod plants brambles: damage every 0.5 s ignoring armour, slows units, Shakes structures, ends after 6 s; Deep Roots makes it 9 s', () => {
  const { g, X, Y } = lab(['thorn', 'forge']);
  const so = unit(g, 't_sower', 0, X, Y);
  const w = unit(g, 'f_walker', 1, X + 6, Y);
  w.orders.push({ k: 'hold' });
  cmd(g, 0, { t: 'attack', ids: [so.id], target: w.id });
  run(g, 80, () => g.zones.length > 0);
  assert.equal(g.zones.length, 1);
  const z = g.zones[0];
  assert.deepEqual([z.owner, z.kind, z.r, z.until - g.tick + 1], [0, 'bramble', tiles(1.25), sec(6)]);
  _test.kill(g, so, -1); // (an idle Sower would fire again; its zone outlives it)
  w.cd = 1e6;
  const h0 = w.hp;
  run(g, 10);
  assert.equal(h0 - w.hp, 5, '5 per pulse, armour ignored');
  assert.ok(w.slowUntil > g.tick && w.slowPct === 25, 'slowed 25 %');
  run(g, sec(6));
  assert.equal(g.zones.length, 0, 'ended');
  // Deep Roots
  const g2 = lab(['thorn', 'forge']);
  g2.g.players[0].up.t_roots = 1;
  _test.plant(g2.g, 0, 'bramble', at(g2.X), at(g2.Y));
  assert.equal(g2.g.zones[0].until - g2.g.tick, sec(9));
  // structures: 10 per pulse and Shaken
  const g3 = lab(['thorn', 'forge']);
  const tw = building(g3.g, 'f_turret', 1, g3.X + 4, g3.Y - 1);
  _test.plant(g3.g, 0, 'bramble', tw.x, tw.y);
  const t0 = tw.hp;
  run(g3.g, 11);
  assert.equal(t0 - tw.hp, 10);
  assert.ok(tw.shakeUntil > g3.g.tick, 'Shaken');
});

test('zones are order-independent: two overlapping zones planted in either order leave the same health, slows and hash', () => {
  const play = (order) => {
    const { g, X, Y } = lab(['thorn', 'forge', 'thorn'], 'deep', 9);
    const us = [];
    for (let i = 0; i < 6; i++) { const e = unit(g, i % 2 ? 'f_rifle' : 'f_worker', 1, X + 5 + (i % 3) * 0.5, Y + Math.floor(i / 3) * 0.5); e.orders.push({ k: 'hold' }); us.push(e); }
    const tw = building(g, 'f_turret', 1, X + 5, Y + 1);
    const a = [0, at(X + 5), at(Y)], b = [2, at(X + 6), at(Y + 1)];
    for (const [o, x, y] of order ? [a, b] : [b, a]) _test.plant(g, o, 'bramble', x, y);
    run(g, 41);
    return us.map((e) => [e.hp, e.slowUntil, e.slowPct]).concat([[tw.hp, tw.shakeUntil]]);
  };
  assert.deepEqual(play(true), play(false));
});

test('a player has at most 12 zones: the 13th ends its oldest; zones never block pathing', () => {
  const { g, X, Y } = lab(['thorn', 'forge']);
  for (let i = 0; i < 13; i++) _test.plant(g, 0, 'bramble', at(X + i), at(Y));
  assert.equal(g.zones.length, 12);
  assert.equal(g.zones[0].x, at(X + 1), 'the oldest went');
  _test.plant(g, 1, 'bramble', at(X), at(Y + 3));
  assert.equal(g.zones.length, 13, 'another player\'s zones do not count');
  const r = unit(g, 'f_rifle', 1, X - 1, Y);
  r.hp = 100000; // (12 overlapping brambles add up: a Rifleman would die on the way)
  cmd(g, 1, { t: 'move', ids: [r.id], x: at(X + 15), y: at(Y) });
  run(g, sec(12));
  assert.ok(Math.abs(r.x - at(X + 15)) < TILE, 'walked straight through the brambles');
});

test('hits and zones are hashed while they exist; an empty list leaves the hash as before', () => {
  const { g, X, Y } = lab(['thorn', 'forge']);
  const h0 = hashGame(g);
  _test.plant(g, 0, 'bramble', at(X), at(Y));
  const h1 = hashGame(g);
  assert.notEqual(h0, h1);
  g.zones.length = 0;
  assert.equal(hashGame(g), h0);
  const t = unit(g, 'f_rifle', 1, X + 2, Y);
  const h2 = hashGame(g);
  t.shakeUntil = 0;
  assert.equal(hashGame(g), h2);
});

// ---------------------------------------------------------------- minimum range, every order kind (3.3)

test('minimum range for every order kind: attack, smart, attack-move, hold, idle, patrol, guard and the unfolded Heliostat never fire inside it', () => {
  const kinds = {
    attack: (g, e, t) => cmd(g, 0, { t: 'attack', ids: [e.id], target: t.id }),
    smart: (g, e, t) => cmd(g, 0, { t: 'smart', ids: [e.id], x: t.x, y: t.y, target: t.id }),
    amove: (g, e, t) => cmd(g, 0, { t: 'attack', ids: [e.id], x: t.x + TILE * 6, y: t.y }),
    hold: (g, e) => cmd(g, 0, { t: 'hold', ids: [e.id] }),
    idle: () => {},
    patrol: (g, e) => cmd(g, 0, { t: 'patrol', ids: [e.id], x: e.x, y: e.y + TILE * 4 }),
    guard: (g, e) => cmd(g, 0, { t: 'guard', ids: [e.id], x: e.x, y: e.y }),
  };
  for (const st of ['f_breaker', 't_sower', 'l_helio_d']) for (const [k, give] of Object.entries(kinds)) {
    if (st === 'l_helio_d' && !['attack', 'hold', 'idle', 'smart'].includes(k)) continue; // other orders fold it first
    const { g, X, Y } = lab([TYPES[st].faction, 'forge']);
    const e = unit(g, st, 0, X, Y);
    const close = unit(g, 'f_walker', 1, X + 2, Y); // inside the minimum range (3 or 4 tiles)
    close.orders.push({ k: 'hold' });
    close.cd = 1e6;
    e.cd = 0;
    give(g, e, close);
    // it may step back out of the dead zone and fire from there; never a shot while the target is inside it
    const min = TYPES[st].weapon.min;
    run(g, sec(4), () => {
      for (const ev of g.events) if (ev.k === 'shot' && ev.id === e.id) {
        const gp = Math.hypot(e.x - close.x, e.y - close.y) - TYPES[e.t].radius - TYPES[close.t].radius;
        assert.ok(gp >= min - 2, `${st} ${k}: fired at ${(gp / TILE).toFixed(2)} tiles, inside its minimum range`);
      }
      return false;
    });
  }
});

test('an unfolded Heliostat drops an attack order on a target inside its minimum range', () => {
  const { g, X, Y } = lab(['lumen', 'forge']);
  const h = unit(g, 'l_helio_d', 0, X, Y);
  const t = unit(g, 'f_walker', 1, X + 2, Y);
  t.orders.push({ k: 'hold' });
  cmd(g, 0, { t: 'attack', ids: [h.id], target: t.id });
  run(g, 2);
  assert.equal(h.orders.length, 0);
  assert.equal(h.t, 'l_helio_d', 'it stays unfolded');
});

// ---------------------------------------------------------------- the Heliostat (4.3)

test('the Heliostat: Unfold takes 3 s (1.5 s with Swift Unfolding), the beam hits structures from 11 tiles, a move folds it first', () => {
  const { g, X, Y } = lab(['lumen', 'forge']);
  const h = unit(g, 'l_helio', 0, X, Y);
  const tw = building(g, 'f_turret', 1, X + 11, Y - 1);
  cmd(g, 0, { t: 'cast', ab: 'mode', ids: [h.id], dir: 1 });
  run(g, sec(3) + 1, () => h.t === 'l_helio_d');
  assert.equal(h.t, 'l_helio_d');
  const t0 = tw.hp;
  run(g, sec(2));
  assert.equal(t0 - tw.hp, 24 + 66 - TYPES.f_turret.armor, 'the beam with its structure bonus, out of the turret\'s reach');
  assert.ok(tw.shakeUntil > g.tick, 'Shaken');
  cmd(g, 0, { t: 'move', ids: [h.id], x: at(X - 3), y: at(Y) });
  run(g, sec(2) + 2);
  assert.equal(h.t, 'l_helio', 'folded for the move');
  const g2 = lab(['lumen', 'forge']);
  g2.g.players[0].up.l_unfold = 1;
  refreshTypes(g2.g);
  const h2 = unit(g2.g, 'l_helio', 0, g2.X, g2.Y);
  cmd(g2.g, 0, { t: 'cast', ab: 'mode', ids: [h2.id], dir: 1 });
  const n = run(g2.g, sec(3), () => h2.t === 'l_helio_d');
  assert.ok(n <= sec(1.5) + 1, `Swift Unfolding: ${n} ticks`);
});

/** the edge gap between unit e and 2x2 structure b, in tiles (an approximation good to a few hundredths) */
const gapTo = (e, b) => {
  const hw = (TYPES[b.t].size[0] * TILE) / 2, hh = (TYPES[b.t].size[1] * TILE) / 2;
  const dx = Math.max(0, Math.abs(e.x - b.x) - hw), dy = Math.max(0, Math.abs(e.y - b.y) - hh);
  return (Math.hypot(dx, dy) - TYPES[e.t].radius) / TILE;
};

test('a folded Heliostat never targets a structure (M6 review): idle within sight of a turret it stays where it is', () => {
  const { g, X, Y } = lab(['lumen', 'forge']);
  const h = unit(g, 'l_helio', 0, X, Y);
  const tw = building(g, 'f_turret', 1, X + 9, Y - 1); // edge about 7.9 tiles away: in sight, out of the turret's reach
  const x0 = h.x;
  run(g, sec(20));
  assert.ok(Math.abs(h.x - x0) < TILE / 4, `stayed (moved ${((h.x - x0) / TILE).toFixed(2)} tiles)`);
  assert.equal(tw.hp, TYPES.f_turret.hp, 'never fired at it');
  assert.equal(hp(h), TYPES.l_helio.hp + TYPES.l_helio.shields, 'never walked into its reach');
  assert.equal(h.t, 'l_helio', 'never unfolded by itself');
  // the card's line and the right click agree: an attack order on a structure is taken (the unfolded form can hit it)
  cmd(g, 0, { t: 'smart', ids: [h.id], x: tw.x, y: tw.y, target: tw.id });
  assert.equal(h.orders[0] && h.orders[0].k, 'attack');
});

test('an attack order on a structure walks a folded Heliostat to its beam reach and unfolds it there, outside the turret\'s reach; from inside 4 tiles it steps out first', () => {
  for (const [dx, why] of [[14, 'from 12.6 tiles'], [3, 'from 1.6 tiles']]) {
    const { g, X, Y } = lab(['lumen', 'forge']);
    const h = unit(g, 'l_helio', 0, X + 4, Y);
    const tw = building(g, 'f_turret', 1, X + 4 + dx, Y - 1);
    tw.cd = dx < 5 ? 1e6 : 0; // close up, the turret holds its fire: only the walk is under test
    cmd(g, 0, { t: 'attack', ids: [h.id], target: tw.id });
    let closest = 99, firedAt = -1;
    const n = run(g, sec(40), () => {
      closest = Math.min(closest, gapTo(h, tw));
      for (const ev of g.events) if (ev.k === 'shot' && ev.id === h.id && firedAt < 0) firedAt = gapTo(h, tw);
      return tw.dead;
    });
    assert.ok(tw.dead, `${why}: the turret fell (${n / TPS} s)`);
    assert.ok(firedAt >= 4 && firedAt <= 11, `${why}: fired unfolded from ${firedAt.toFixed(2)} tiles`);
    if (dx > 5) {
      assert.ok(closest > TYPES.f_turret.weapon.range / TILE + 2, `${why}: came no closer than ${closest.toFixed(2)} tiles`);
      assert.equal(hp(h), TYPES.l_helio.hp + TYPES.l_helio.shields, `${why}: never hit`);
    }
    assert.equal(h.t, 'l_helio_d', `${why}: unfolded`);
  }
});

test('an unfolded Heliostat given an attack out of its reach folds, walks back into reach and unfolds again, never closing to the glint\'s reach (M6 review)', () => {
  for (const tgt of ['f_supply', 'f_walker']) {
    const { g, X, Y } = lab(['lumen', 'forge']);
    const h = unit(g, 'l_helio_d', 0, X, Y);
    const t = tgt === 'f_supply' ? building(g, tgt, 1, X + 15, Y - 1) : unit(g, tgt, 1, X + 16, Y);
    if (t.orders) { t.orders.push({ k: 'hold' }); t.cd = 1e6; }
    cmd(g, 0, { t: 'attack', ids: [h.id], target: t.id });
    let folded = false, closest = 1e9, firedAt = -1;
    run(g, sec(25), () => {
      if (h.t === 'l_helio') folded = true;
      const gp = Math.hypot(h.x - t.x, h.y - t.y) / TILE;
      closest = Math.min(closest, gp);
      for (const ev of g.events) if (ev.k === 'shot' && ev.id === h.id && firedAt < 0) firedAt = gp;
      return firedAt >= 0;
    });
    assert.ok(folded, `${tgt}: it folded to walk`);
    assert.ok(firedAt > 0, `${tgt}: and fired`);
    assert.equal(h.t, 'l_helio_d', `${tgt}: unfolded again to fire`);
    assert.ok(closest > 9, `${tgt}: never closer than ${closest.toFixed(2)} tiles (centres)`);
  }
});

test('a Breaker idle or on Hold with an enemy inside its minimum range fires at another enemy in reach, never at the close one', () => {
  for (const hold of [false, true]) {
    const { g, X, Y } = lab(['forge', 'forge']);
    const br = unit(g, 'f_breaker', 0, X, Y);
    const close = unit(g, 'f_walker', 1, X + 2, Y);
    const far = unit(g, 'f_walker', 1, X + 7, Y + 1);
    for (const e of [close, far]) { e.orders.push({ k: 'hold' }); e.cd = 1e6; }
    if (hold) cmd(g, 0, { t: 'hold', ids: [br.id] });
    const fired = run(g, sec(3), () => g.hits.length > 0);
    assert.ok(fired < sec(3), `${hold ? 'hold' : 'idle'}: fired`);
    assert.deepEqual([g.hits[0].x, g.hits[0].y], [far.x, far.y], `${hold ? 'hold' : 'idle'}: at the enemy outside its minimum range`);
  }
});

// ---------------------------------------------------------------- patrol and guard (AUTOMATION.md 2.2)

test('siege on patrol never chases: it stops on the route to fire at a target in reach, ignores one beyond reach + 1, drops one inside the minimum range', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const br = unit(g, 'f_breaker', 0, X, Y);
  const far = unit(g, 'f_walker', 1, X + 13, Y + 8); // beyond reach + 1 of the whole route
  far.orders.push({ k: 'hold' });
  cmd(g, 0, { t: 'patrol', ids: [br.id], x: at(X), y: at(Y + 8) });
  let maxX = 0;
  run(g, sec(10), () => { maxX = Math.max(maxX, br.x); return false; });
  assert.ok(maxX < at(X) + TILE, 'never left the route for the far target');
  assert.equal(g.hits.length + (far.hp < TYPES.f_walker.hp ? 1 : 0), 0, 'never fired at it');
  // a target within reach: it stops and fires
  const near = unit(g, 'f_walker', 1, Math.floor(br.x / TILE) + 8, Math.floor(br.y / TILE));
  near.orders.push({ k: 'hold' });
  const before = { x: br.x, y: br.y };
  const fired = run(g, sec(4), () => g.hits.length > 0);
  assert.ok(fired < sec(4), 'fired at the target in reach');
  assert.ok(Math.abs(br.x - before.x) < TILE, 'without walking toward it');
});

test('a Heliostat on patrol stays folded; an unfolded one given a patrol folds first', () => {
  const { g, X, Y } = lab(['lumen', 'forge']);
  const h = unit(g, 'l_helio', 0, X, Y);
  building(g, 'f_turret', 1, X + 10, Y + 2);
  cmd(g, 0, { t: 'patrol', ids: [h.id], x: at(X), y: at(Y + 6) });
  let unfolded = false;
  run(g, sec(10), () => { if (h.t !== 'l_helio') unfolded = true; return false; });
  assert.ok(!unfolded, 'never unfolds on patrol');
  const h2 = unit(g, 'l_helio_d', 0, X - 2, Y);
  cmd(g, 0, { t: 'patrol', ids: [h2.id], x: at(X - 2), y: at(Y + 6) });
  run(g, sec(2) + 2);
  assert.equal(h2.t, 'l_helio');
  assert.equal(h2.orders[0].k, 'patrol', 'the patrol kept behind the fold');
});

// ---------------------------------------------------------------- Hard's dodging (7.2)

test('Hard dodges a delayed hit only from age 12 ticks, moves at most half of the units under it (nearest the edge first), answers it once', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const ai = newAi('hard', 1, 1);
  Object.assign(ai.mem, { init: true, mode: 'defend', dx: at(X + 9), dy: at(Y), rx: at(X + 9), ry: at(Y), pend: [] });
  const us = [];
  for (let i = 0; i < 5; i++) { const e = unit(g, 'f_rifle', 1, X + 8, Y, (i - 2) * 50, (i % 2) * 40); e.orders.push({ k: 'hold' }); us.push(e); }
  const br = unit(g, 'f_breaker', 0, X, Y);
  cmd(g, 0, { t: 'attack', ids: [br.id], x: 0, y: 0, target: us[2].id });
  run(g, 60, () => g.hits.length > 0);
  cmd(g, 0, { t: 'stop', ids: [br.id] });
  const moves = [];
  const think = () => dodgeOnly(g, 1, ai, (c) => { if (c.t === 'move') moves.push(...c.ids); applyCommand(g, 1, c); });
  run(g, 11 - (g.tick - g.hits[0].t0));
  think();
  assert.equal(moves.length, 0, 'not before 12 ticks');
  run(g, 1);
  think();
  const h = g.hits[0];
  const under = us.filter((e) => Math.hypot(e.x - h.x, e.y - h.y) - TYPES[e.t].radius <= h.r);
  assert.equal(moves.length, under.length >> 1, `half of ${under.length} under it`);
  // nearest the edge first: every unit moved is at least as far out as every one that stayed
  const dist = (e) => Math.hypot(e.x - h.x, e.y - h.y);
  const moved = us.filter((e) => moves.includes(e.id)), stayed = under.filter((e) => !moves.includes(e.id));
  for (const a of moved) for (const b of stayed) assert.ok(dist(a) >= dist(b) - 1);
  run(g, 1);
  think();
  assert.equal(moves.length, under.length >> 1, 'answered once');
  // Normal never dodges
  assert.equal(newAi('normal', 1, 1).lv.dodge, 0);
  assert.equal(newAi('hard', 1, 1).lv.dodge, 1);
});

test('Hard ignores its own team\'s markers and dodges brambles it stands in', () => {
  const { g, X, Y } = lab(['thorn', 'forge']);
  const ai = newAi('hard', 1, 1);
  Object.assign(ai.mem, { init: true, mode: 'defend', dx: at(X + 9), dy: at(Y), rx: at(X + 9), ry: at(Y), pend: [] });
  const us = [0, 1].map((i) => { const e = unit(g, 'f_rifle', 1, X + 5, Y, i * 60, 0); e.orders.push({ k: 'hold' }); return e; });
  _test.plant(g, 1, 'bramble', at(X + 5), at(Y)); // its own
  const moves = [];
  const think = () => dodgeOnly(g, 1, ai, (c) => { if (c.t === 'move') moves.push(...c.ids); applyCommand(g, 1, c); });
  run(g, 15); think();
  assert.equal(moves.length, 0, 'own brambles');
  _test.plant(g, 0, 'bramble', at(X + 5), at(Y));
  run(g, 15); think();
  assert.equal(moves.length, 1, 'one of two steps out of the enemy brambles');
  run(g, sec(1));
  const z = g.zones.find((zz) => zz.owner === 0);
  const out = us.find((e) => e.id === moves[0]);
  assert.ok(Math.hypot(out.x - z.x, out.y - z.y) - TYPES[out.t].radius > z.r, 'outside the brambles');
});

test('Hard: a unit walking out to heal or on a move walks on through a marker (M6 review); the others still step out', () => {
  const { g, X, Y } = lab(['thorn', 'forge']);
  const ai = newAi('hard', 1, 1);
  Object.assign(ai.mem, { init: true, mode: 'attack', st: 0, tx: at(X + 16), ty: at(Y), rx: at(X), ry: at(Y), pend: [] });
  const us = [0, 1, 2, 3].map((i) => unit(g, 'f_rifle', 1, X + 6, Y, (i - 1.5) * 40, 0));
  for (const e of us) { e.orders.push({ k: 'hold' }); e.cd = 1e6; }
  _test.plant(g, 0, 'bramble', at(X + 6), at(Y));
  const cmds = [];
  run(g, 15);
  // the marker is old enough to answer; now two of the four set off: one walking out to heal, one on a move
  us[0].orders = [{ k: 'move', x: at(X), y: at(Y) }];
  us[1].orders = [{ k: 'move', x: at(X), y: at(Y + 2) }];
  ai.mem.rt = { [us[0].id]: g.tick };
  dodgeOnly(g, 1, ai, (c) => { cmds.push(c); applyCommand(g, 1, c); });
  const moved = new Set(cmds.filter((c) => c.t === 'move').flatMap((c) => c.ids));
  assert.ok(!moved.has(us[0].id) && !moved.has(us[1].id), 'the healing unit and the one on a move were left alone');
  assert.equal(moved.size, 1, 'one of the two others steps out (the half cap)');
  assert.ok(!cmds.some((c) => c.t === 'attack' && (c.ids.includes(us[0].id) || c.ids.includes(us[1].id))), 'neither was sent back to the attack');
  assert.deepEqual([us[0].orders.length, us[0].orders[0].k, us[1].orders[0].k], [1, 'move', 'move']);
});

test('Hard dodging while retreating ends with the walk to its rally point, not an attack; a lone unit under a marker stays (the half cap\'s floor)', () => {
  const { g, X, Y } = lab(['thorn', 'forge']);
  const ai = newAi('hard', 1, 1);
  Object.assign(ai.mem, { init: true, mode: 'retreat', rx: at(X + 14), ry: at(Y + 2), pend: [] });
  const us = [0, 1].map((i) => { const e = unit(g, 'f_rifle', 1, X + 6, Y, i * 60, 0); e.orders.push({ k: 'hold' }); return e; });
  const lone = unit(g, 'f_rifle', 1, X + 6, Y + 6);
  lone.orders.push({ k: 'hold' });
  _test.plant(g, 0, 'bramble', at(X + 6), at(Y));
  _test.plant(g, 0, 'bramble', at(X + 6), at(Y + 6));
  const cmds = [];
  run(g, 15);
  dodgeOnly(g, 1, ai, (c) => cmds.push(c));
  const mv = cmds.filter((c) => c.t === 'move');
  assert.equal(mv.length, 1, 'one of the pair steps out; the lone unit stays');
  assert.ok(!mv[0].ids.includes(lone.id));
  const back = cmds.find((c) => c.t === 'attack' && c.q);
  assert.ok(back && back.x === at(X + 14) && back.y === at(Y + 2), `then on to the rally point: ${JSON.stringify(back)}`);
});

// ---------------------------------------------------------------- Hard's siege and spell tactics (M6 completeness pass)

/** a Hard state for seat s on lab g, attacking towards (tx, ty) */
function hardAi(g, s, tx, ty) {
  const ai = newAi('hard', 1, s);
  Object.assign(ai.mem, { init: true, mode: 'attack', tx: at(tx), ty: at(ty), rx: at(tx - 12), ry: at(ty), st: 0, pend: [] });
  return ai;
}
const tacticsCmds = (g, s, ai) => { step(g); const out = []; tacticsOnly(g, s, ai, (c) => out.push(c)); return out; };

test('Hard: a Breaker holds 1 tile outside a turret\'s reach (7.2): inside reach + 1 it steps straight away while it reloads', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const tw = building(g, 'f_turret', 1, X + 14, Y);
  const ai = hardAi(g, 0, X + 15, Y);
  // gap to the turret about 7.6 tiles: outside its 7-tile reach but inside reach + 1
  const br = unit(g, 'f_breaker', 0, X + 5, Y, 64, 128);
  br.target = tw.id; br.cd = sec(2);
  let cmds = tacticsCmds(g, 0, ai);
  const mv = cmds.find((c) => c.t === 'move' && c.ids.includes(br.id));
  assert.ok(mv, `steps out: ${JSON.stringify(cmds)}`);
  assert.ok(mv.x < br.x, 'away from the turret');
  assert.ok(cmds.some((c) => c.t === 'attack' && c.q && c.ids.includes(br.id)), 'then back to the attack');
  // 9.6 tiles from the turret's edge (outside reach + 1, still in its own 10-tile reach): it stays and fires
  const { g: g2, X: X2, Y: Y2 } = lab(['forge', 'forge']);
  const tw2 = building(g2, 'f_turret', 1, X2 + 14, Y2);
  const ai2 = hardAi(g2, 0, X2 + 15, Y2);
  const b2 = unit(g2, 'f_breaker', 0, X2 + 3, Y2, 64, 128);
  b2.target = tw2.id; b2.cd = sec(2);
  cmds = tacticsCmds(g2, 0, ai2);
  assert.ok(!cmds.some((c) => c.t === 'move' && c.ids.includes(b2.id)), `stays: ${JSON.stringify(cmds)}`);
  // loaded, it fires first (the step before the tactics pass), and steps out only while it reloads
  const { g: g3, X: X3, Y: Y3 } = lab(['forge', 'forge']);
  const tw3 = building(g3, 'f_turret', 1, X3 + 14, Y3);
  const b3 = unit(g3, 'f_breaker', 0, X3 + 5, Y3, 64, 128);
  cmd(g3, 0, { t: 'attack', ids: [b3.id], target: tw3.id });
  cmds = tacticsCmds(g3, 0, hardAi(g3, 0, X3 + 15, Y3));
  assert.equal(g3.hits.length, 1, 'fired');
  assert.ok(cmds.some((c) => c.t === 'move' && c.ids.includes(b3.id)), 'then steps out');
});

test('Hard: rule 4b counts only finished towers: a turret still being built does not push a Breaker back', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const tw = building(g, 'f_turret', 1, X + 14, Y, false);
  const ai = hardAi(g, 0, X + 15, Y);
  const br = unit(g, 'f_breaker', 0, X + 5, Y, 64, 128); // inside the finished turret's reach + 1
  br.target = tw.id; br.cd = sec(2);
  const cmds = tacticsCmds(g, 0, ai);
  assert.ok(!cmds.some((c) => c.t === 'move' && c.ids.includes(br.id)), `stays: ${JSON.stringify(cmds)}`);
});

test('Hard Thornkin spreads out within reach of an enemy Cantor (Shatter Tone hurts an area); no Cantor, no spreading', () => {
  for (const withCantor of [true, false]) {
    const { g, X, Y } = lab(['thorn', 'lumen']);
    const ai = hardAi(g, 0, X + 14, Y);
    const sp = [0, 1, 2].map((i) => unit(g, 't_spitter', 0, X + 4, Y, 0, (i - 1) * 90));
    const foe = unit(g, 'l_warden', 1, X + 9, Y + 3);
    foe.orders.push({ k: 'hold' });
    if (withCantor) unit(g, 'l_cantor', 1, X + 10, Y).orders.push({ k: 'hold' });
    for (const u of sp) { u.target = foe.id; u.cd = sec(1); }
    const cmds = tacticsCmds(g, 0, ai);
    const moved = cmds.filter((c) => c.t === 'move').flatMap((c) => c.ids);
    if (withCantor) assert.ok(moved.length >= 2, `spreads: ${JSON.stringify(cmds)}`);
    else assert.equal(moved.length, 0, `no Cantor: ${JSON.stringify(cmds)}`);
  }
});

test('Hard: a Seared Spitter does not walk out of the fight to regenerate (it could not)', () => {
  for (const seared of [false, true]) {
    const { g, X, Y } = lab(['thorn', 'forge']);
    const ai = hardAi(g, 0, X + 14, Y);
    const hurt = unit(g, 't_spitter', 0, X + 4, Y);
    hurt.hp = 15; hurt.target = 0;
    for (let i = 0; i < 4; i++) unit(g, 't_spitter', 0, X + 4, Y + 2 + i);
    const foe = unit(g, 'f_rifle', 1, X + 7, Y);
    foe.orders.push({ k: 'hold' });
    hurt.target = foe.id; hurt.cd = sec(1);
    if (seared) hurt.searUntil = g.tick + sec(10);
    foe.target = hurt.id;
    const cmds = tacticsCmds(g, 0, ai);
    const left = cmds.some((c) => c.t === 'move' && c.ids.includes(hurt.id));
    assert.equal(left, !seared, `${seared ? 'Seared: stays' : 'leaves to regenerate'}: ${JSON.stringify(cmds)}`);
  }
});

test('Hard unfolds a Heliostat only at a structure its seat sees (information limit): the unfolded reach is past the walker\'s own sight', () => {
  for (const scout of [false, true]) {
    const { g, X, Y } = lab(['lumen', 'forge']);
    const ai = hardAi(g, 0, X + 16, Y);
    const h = unit(g, 'l_helio', 0, X, Y);
    // a Habitat whose edge is about 10.3 tiles away: in the unfolded reach (11), its centre beyond the 10-tile sight
    building(g, 'f_supply', 1, X + 11, Y - 1);
    if (scout) unit(g, 'l_warden', 0, X + 6, Y + 4).orders.push({ k: 'hold' });
    step(g);
    const cmds = [];
    utilityOnly(g, 0, ai, (c) => cmds.push(c));
    const unfold = cmds.some((c) => c.t === 'cast' && c.ab === 'mode' && c.ids.includes(h.id));
    assert.equal(unfold, scout, scout ? 'seen by a Warden: unfolds' : 'unseen: stays folded');
  }
});

// ---------------------------------------------------------------- a tower line (5.4)

test('three Breakers destroy a four-turret line repaired by two Engineers, from outside its reach', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const tw = [0, 1, 2, 3].map((i) => building(g, 'f_turret', 1, X + 13, Y - 6 + i * 3));
  const br = [-3, 0, 3].map((dy) => unit(g, 'f_breaker', 0, X, Y + dy));
  const eng = [unit(g, 'f_worker', 1, X + 16, Y - 3), unit(g, 'f_worker', 1, X + 16, Y + 3)];
  g.players[1].ore = 5000;
  cmd(g, 0, { t: 'attack', ids: br.map((e) => e.id), x: at(X + 13), y: at(Y) });
  let t = 0;
  for (; t < sec(60) && !tw.every((x) => x.dead); t++) {
    if (t % 20 === 0) for (const e of eng) if (!e.dead && !e.orders.length) { const w = tw.find((x) => !x.dead && x.hp < TYPES.f_turret.hp); if (w) cmd(g, 1, { t: 'repair', ids: [e.id], target: w.id }); }
    step(g);
  }
  assert.ok(tw.every((x) => x.dead), 'the line fell');
  assert.ok(t <= sec(30), `in ${t / TPS} s`);
  assert.ok(br.every((b) => b.hp === TYPES.f_breaker.hp), 'from outside the turrets\' reach');
});

test('the Heliostat\'s card (8.1): slot 4 Unfold (D) with the unfolded form\'s picture, Fold when every selected one is unfolded; the tooltip says what it does', async () => {
  const { cardSlots, MODE_SLOT } = await import('../src/client/card.js');
  const { g, X, Y } = lab(['lumen', 'forge']);
  const a = unit(g, 'l_helio', 0, X, Y), b = unit(g, 'l_helio_d', 0, X + 2, Y);
  const s1 = cardSlots(g, 0, [a, b], null, null)[MODE_SLOT];
  assert.deepEqual([s1.name, s1.hotkey, s1.iconAction], ['Unfold', 'D', 'mode:l_helio_d']);
  assert.match(s1.tipx, /4 to 11 tiles/);
  assert.match(s1.tipx, /structures/);
  const s2 = cardSlots(g, 0, [b], null, null)[MODE_SLOT];
  assert.deepEqual([s2.name, s2.iconAction], ['Fold', 'mode:l_helio']);
  assert.match(s2.tipx, /^Fold: back to the mobile form in 2 s\. A move or attack order folds it/);
});
