// Deep Tier foundations (docs/ADVANCED.md milestones M0 and M1): the tech setting, effective types, generalised
// research and bonus damage, the minimum range of a weapon, trainBlock and castBlock, and the computer player's tier.
// None of it may change a Classic game: the recorded hashes in scenario.test.js and ai-micro.test.js prove that.
// Deep Tier has no content yet, so these tests give a type, a weapon or a research entry a Deep Tier field for the
// length of one test (`patch`) and put the table back afterwards.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createGame, applyCommand, step, hashGame, gap, typeFor, refreshTypes, _test, trainBlock, canResearch, researchBlock, canTrain, armorOf, speedOf, rangeOf, TYPES, UPGRADES } from '../src/sim/game.js';
import { ABILITIES, FACTIONS, hasTech, reqName, upgradeTier } from '../src/sim/data.js';
import { newAi } from '../src/sim/ai.js';
import { castBlock } from '../src/sim/abilities.js';
import { TILE, TPS, tiles, sec, tps } from '../src/sim/math.js';
import { newGame, run, unit, building, arena, hub } from './sim-helpers.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIN = 60 * TPS;

/** set fields of an object for the length of fn(), then restore them (keys that were absent are deleted) */
function patch(obj, fields, fn) {
  const old = {};
  for (const k of Object.keys(fields)) old[k] = Object.hasOwn(obj, k) ? { v: obj[k] } : null;
  Object.assign(obj, fields);
  try { return fn(); } finally {
    for (const [k, o] of Object.entries(old)) { if (o) obj[k] = o.v; else delete obj[k]; }
  }
}

/** an open arena on the 4-player map */
function arenaGame(factions = ['forge', 'thorn'], extra = {}) {
  const g = createGame({ seed: 3, map: 'winds', players: factions.map((faction, i) => ({ name: `P${i}`, faction, team: i })), ...extra });
  const a = arena(g);
  return { g, X: a.tx + 2, Y: a.ty + 6 };
}

// ---------------------------------------------------------------- the tech setting (3.12)

test('setup.tech: absent or anything but "deep" is Classic; a Deep Tier game with no Deep Tier content plays the same', () => {
  for (const [t, want] of [[undefined, 'classic'], ['classic', 'classic'], ['deep', 'deep'], ['Deep', 'classic'], [3, 'classic'], [{}, 'classic']]) {
    assert.equal(createGame({ seed: 1, map: 'duel', players: [{ faction: 'forge' }, { faction: 'thorn' }], tech: t }).tech, want, String(t));
  }
  // the same AI game in both settings: the state is the same tick for tick (only the hash tag of the setting differs),
  // as long as no Deep Tier type, research or ability exists. Since M4 the computer trains a support caster (a Deep
  // Tier type) once its army reaches 10 supply and the caster's producer stands, so the comparison stops at the first
  // Deep Tier type in a queue or on the map; it must cover at least the first 2 minutes
  const setup = { seed: 9, map: 'duel', players: [{ faction: 'lumen', ai: 'normal' }, { faction: 'thorn', ai: 'hard' }] };
  const a = createGame(setup), b = createGame({ ...setup, tech: 'deep' });
  const deepIn = (g) => g.ents.some((e) => !e.dead && (TYPES[e.t].deep || (e.queue && e.queue.some((q) => (TYPES[q] || UPGRADES[q] || {}).deep))));
  for (let i = 0; i < 4 * MIN; i++) {
    step(a); step(b);
    if (deepIn(b)) { assert.ok(i >= 2 * MIN, `Deep Tier content at tick ${i}`); break; }
    if (i % 600 === 0 || i === 4 * MIN - 1) {
      assert.notEqual(hashGame(a), hashGame(b), 'the setting is part of the hash');
      b.tech = 'classic';
      assert.equal(hashGame(a), hashGame(b), `tick ${a.tick}`);
      b.tech = 'deep';
    }
  }
});

// ---------------------------------------------------------------- effective types (3.1)

test('e.T: the type itself until research changes it; not enumerable, so hashes, walks and JSON skip it', () => {
  const g = newGame();
  for (const e of g.ents) {
    assert.equal(e.T, TYPES[e.t]);
    assert.ok(!Object.keys(e).includes('T'));
    assert.ok(!JSON.stringify(e).includes('"T"'));
  }
  assert.ok(!Object.keys(g).includes('eff'), 'game.eff is derived state');
  const r = unit(g, 'f_rifle', 0, 20, 20);
  assert.equal(speedOf(g, r), TYPES.f_rifle.speed);
  assert.equal(rangeOf(r), TYPES.f_rifle.weapon.range);
  assert.equal(armorOf(g, r), TYPES.f_rifle.armor);
  g.players[0].up.a = 2;
  assert.equal(armorOf(g, r), TYPES.f_rifle.armor + 2, 'Armor levels count for units');
  const h = hub(g, 0);
  assert.equal(armorOf(g, h), TYPES.f_hub.armor, 'but not for structures');
});

test('research with an effect changes the seat\'s effective types only: its units, new ones, its weapon range in combat', () => {
  const effect = { types: ['f_rifle'], add: { 'weapon.range': tiles(0.5), speed: 2 } };
  const U = { id: 'x_barrels', name: 'Long Barrels (test)', key: 'x_barrels', level: 1, faction: 'forge', at: 'f_armory', req: ['@w'], cost: { ore: 100, flux: 100 }, time: sec(2), hotkey: 'B', effect };
  const base = TYPES.f_rifle.weapon.range;
  patch(UPGRADES, { x_barrels: U }, () => {
    const { g, X, Y } = arenaGame(['forge', 'forge']);
    const pl = g.players[0];
    pl.ore = pl.flux = 5000;
    const lab = building(g, 'f_armory', 0, X, Y - 6);
    const mine = unit(g, 'f_rifle', 0, X, Y);
    const theirs = unit(g, 'f_rifle', 1, X, Y + 3);
    // requirements and the research structure
    assert.equal(canResearch(g, 0, lab, 'x_barrels').why, 'Requires Weapons I');
    assert.equal(reqName('@w'), 'Weapons I');
    pl.up.w = 1;
    assert.ok(hasTech(g, 0, ['@w']) && !hasTech(g, 1, ['@w']));
    assert.ok(canResearch(g, 0, lab, 'x_barrels').ok);
    const other = building(g, 'f_armory', 1, X + 8, Y - 6);
    g.players[1].up.w = 1; g.players[1].ore = g.players[1].flux = 5000;
    assert.ok(canResearch(g, 1, other, 'x_barrels').ok, 'a Forge seat');
    applyCommand(g, 0, { t: 'research', id: lab.id, up: 'x_barrels' });
    assert.equal(pl.ore, 4900);
    run(g, sec(2) + 2);
    assert.equal(pl.up.x_barrels, 1);
    assert.equal(canResearch(g, 0, lab, 'x_barrels').why, 'Already researched');
    // the seat's rifles (old and new) reach farther and move faster; the other seat's and the table do not
    assert.equal(mine.T.weapon.range, base + tiles(0.5));
    assert.equal(speedOf(g, mine), TYPES.f_rifle.speed + 2);
    assert.equal(theirs.T, TYPES.f_rifle);
    assert.equal(TYPES.f_rifle.weapon.range, base, 'TYPES untouched');
    assert.notEqual(mine.T.weapon, TYPES.f_rifle.weapon);
    assert.equal(mine.T.weapon.dmg, TYPES.f_rifle.weapon.dmg);
    const fresh = unit(g, 'f_rifle', 0, X + 4, Y);
    assert.equal(fresh.T, mine.T);
    assert.equal(typeFor(g, 0, 'f_rifle'), mine.T);
    assert.equal(typeFor(g, 0, 'f_walker'), TYPES.f_walker);
    // rebuilding from scratch gives the same values (e.g. after a state is rebuilt)
    refreshTypes(g);
    assert.equal(mine.T.weapon.range, base + tiles(0.5));
    assert.equal(theirs.T, TYPES.f_rifle);
    // in combat: a target just beyond the old reach is shot
    const tgt = unit(g, 'f_walker', 1, X + 20, Y);
    mine.x = tgt.x - (TYPES.f_walker.radius + TYPES.f_rifle.radius + base + tiles(0.3)); mine.y = tgt.y;
    applyCommand(g, 0, { t: 'hold', ids: [mine.id] });
    let shot = false;
    for (let i = 0; i < 20 && !shot; i++) { step(g); shot = g.events.some((e) => e.k === 'shot' && e.id === mine.id && e.tid === tgt.id); }
    assert.ok(shot, 'fires from the longer range');
  });
});

test('a shield-delay effect changes that faction\'s units, never its structures (Resonant Shields)', () => {
  const U = { id: 'x_reso', name: 'Resonant Shields (test)', key: 'x_reso', level: 1, faction: 'lumen', at: 'l_archive', req: [], cost: { ore: 150, flux: 150 }, time: sec(80), hotkey: 'R', effect: { faction: 'lumen', shieldDelay: sec(5) } };
  patch(UPGRADES, { x_reso: U }, () => {
    const g = createGame({ seed: 1, map: 'duel', tech: 'deep', players: [{ name: 'a', faction: 'lumen', team: 0 }, { name: 'b', faction: 'lumen', team: 1 }] });
    g.players[0].up.x_reso = 1;
    refreshTypes(g);
    let units = 0;
    for (const T of Object.values(TYPES)) {
      if (T.faction !== 'lumen' || !T.shields) continue;
      if (T.kind === 'unit') { assert.equal(typeFor(g, 0, T.id).shieldDelay, sec(5), T.id); units++; }
      else assert.equal(typeFor(g, 0, T.id), T, `${T.id}: a structure keeps the normal delay`);
      assert.equal(typeFor(g, 1, T.id), T, 'the other seat');
    }
    assert.ok(units >= 5);
  });
});

// ---------------------------------------------------------------- generalised research (3.2)

test('canResearch: the structure named by `at` (or the faction lab), the faction, Deep Tier only, tier 3, levels', () => {
  for (const tech of ['classic', 'deep']) {
    const g = createGame({ seed: 1, map: 'duel', players: [{ faction: 'forge' }, { faction: 'thorn' }], tech });
    const pl = g.players[0];
    pl.ore = pl.flux = 9999;
    const lab = building(g, 'f_armory', 0, 20, 20);
    const rax = building(g, 'f_barracks', 0, 26, 20);
    assert.equal(canResearch(g, 0, rax, 'w1').why, 'Cannot research here');
    assert.equal(canResearch(g, 0, lab, 'nope').why, 'Cannot research here');
    assert.equal(canResearch(g, 0, lab, 'constructor').why, 'Cannot research here', 'own keys only');
    assert.equal(canResearch(g, 0, lab, 'w2').why, 'Requires Weapons I');
    pl.up.w = 2;
    assert.equal(canResearch(g, 0, lab, 'w2').why, 'Already researched');
    // Weapons III: Deep Tier only, then the tier-3 structure (the Crane Hall)
    assert.equal(canResearch(g, 0, lab, 'w3').why, tech === 'deep' ? 'Requires Crane Hall' : 'Deep Tier only');
    assert.equal(researchBlock(g, 0, 'w3'), canResearch(g, 0, lab, 'w3').why, 'the card\'s reason is the sim\'s');
    if (tech === 'deep') {
      building(g, 'f_crane', 0, 32, 20);
      assert.ok(canResearch(g, 0, lab, 'w3').ok);
      assert.equal(researchBlock(g, 0, 'w3'), '');
      // a faction without its tier-3 structure (patched away) gets the general reason
      patch(FACTIONS.thorn, { t3: null }, () => assert.equal(researchBlock(g, 1, 'w3'), 'Requires Weapons II'));
      g.players[1].up.w = 2;
      patch(FACTIONS.thorn, { t3: null }, () => assert.equal(researchBlock(g, 1, 'w3'), 'Requires a tier-3 structure'));
    }
    // a Thornkin seat researches at its pool, never at a Forge structure
    const pool = building(g, 't_pool', 1, 40, 40);
    g.players[1].ore = g.players[1].flux = 999;
    assert.ok(canResearch(g, 1, pool, 'w1').ok || g.players[1].up.w > 0);
    assert.equal(canResearch(g, 1, lab, 'w1').why, 'Cannot research here');
  }
});

test('a research command for a key of another faction or structure is refused and costs nothing', () => {
  const U = { id: 'x_only', name: 'Lumen only (test)', key: 'x_only', level: 1, faction: 'lumen', at: 'l_archive', cost: { ore: 100, flux: 100 }, time: sec(5), hotkey: 'Z' };
  patch(UPGRADES, { x_only: U }, () => {
    const g = newGame();
    const pl = g.players[0];
    pl.ore = pl.flux = 999;
    const lab = building(g, 'f_armory', 0, 20, 20);
    assert.equal(canResearch(g, 0, lab, 'x_only').why, 'Cannot research here');
    applyCommand(g, 0, { t: 'research', id: lab.id, up: 'x_only' });
    assert.equal(pl.ore, 999);
    assert.equal(lab.res, null);
  });
});

// ---------------------------------------------------------------- bonus damage (3.3)

test('bonus damage: light and structure bonuses; the armored bonus as before', () => {
  const W = TYPES.f_rifle.weapon;
  patch(W, { bonus: { light: 4, structure: 30 } }, () => {
    const { g, X, Y } = arenaGame(['forge', 'thorn']);
    const r = unit(g, 'f_rifle', 0, X, Y);
    const sk = unit(g, 't_skitter', 1, X + 2, Y); // light
    const th = unit(g, 't_ravager', 1, X + 2, Y + 3); // armored
    const sp = building(g, 't_supply', 1, X + 5, Y - 2);
    const hit = (t) => {
      const hp = t.hp;
      applyCommand(g, 0, { t: 'attack', ids: [r.id], target: t.id });
      for (let i = 0; i < 80 && t.hp === hp; i++) step(g);
      return hp - t.hp;
    };
    assert.equal(hit(sk), W.dmg + 4 - TYPES.t_skitter.armor);
    assert.equal(hit(th), Math.max(1, W.dmg - TYPES.t_ravager.armor), 'no armored bonus, light bonus does not apply');
    const d = hit(sp);
    assert.ok(d >= W.dmg + 30 - TYPES.t_supply.armor - TYPES.t_supply.regen, `structure bonus (${d})`);
  });
});

// ---------------------------------------------------------------- minimum range (3.3)

/** a Walker with a 3-tile minimum range and an enemy `gapTiles` away (edge to edge): a Rifleman that holds, or a
 *  Skitter that keeps biting it (always inside the minimum range) */
function minSetup(gapTiles, order, foe = 'f_rifle') {
  const { g, X, Y } = arenaGame(['forge', foe[0] === 't' ? 'thorn' : 'forge']);
  const w = unit(g, 'f_walker', 0, X, Y + 3);
  const r = unit(g, foe, 1, X, Y + 3);
  r.x = w.x + TYPES.f_walker.radius + TYPES[foe].radius + tiles(gapTiles);
  if (foe === 'f_rifle') applyCommand(g, 1, { t: 'hold', ids: [r.id] }); // stays where it is (and shoots back)
  else applyCommand(g, 1, { t: 'attack', ids: [r.id], target: w.id }); // follows and bites
  if (order === 'attack') applyCommand(g, 0, { t: 'attack', ids: [w.id], target: r.id });
  if (order === 'amove') applyCommand(g, 0, { t: 'attack', ids: [w.id], x: w.x - tiles(10), y: w.y });
  if (order === 'hold') applyCommand(g, 0, { t: 'hold', ids: [w.id] });
  return { g, w, r };
}
/** step n ticks; shots by e, and whether any was fired at a target inside the minimum range */
function shotsBy(g, e, n) {
  let k = 0, inside = 0;
  for (let i = 0; i < n; i++) {
    step(g);
    for (const x of g.events) {
      if (x.k !== 'shot' || x.id !== e.id) continue;
      k++;
      const t = g.byId.get(x.tid);
      if (t && gap(e, t) < e.T.weapon.min - TYPES.f_walker.speed) inside++; // (it may have moved this tick)
    }
  }
  return { k, inside };
}

test('minimum range: no shot at a target inside it; a mobile unit steps away for 1 s, then drops it (every order kind)', () => {
  const W = TYPES.f_walker.weapon;
  patch(W, { min: tiles(3) }, () => {
    // outside the minimum range it fires as usual
    const far = minSetup(4, 'attack');
    assert.ok(shotsBy(far.g, far.w, 40).k > 0);
    assert.equal(far.w.minUntil, 0);
    // a target that stays put 1 tile away: the Walker backs off until it is outside the minimum range, then fires
    const back = minSetup(1, 'attack');
    const x0 = back.w.x;
    const s = shotsBy(back.g, back.w, 3 * TPS);
    assert.equal(s.inside, 0);
    assert.ok(back.w.x < x0 - tiles(1.5), 'stepped straight away from the target');
    assert.ok(s.k > 0, 'and fires once outside it');
    // a Skitter that keeps biting: never shot; after 1 s of stepping away the order ends, and nothing acquires it
    for (const order of ['attack', 'amove', 'idle', 'hold']) {
      const { g, w, r } = minSetup(0, order, 't_skitter');
      const y0 = w.y, x1 = w.x;
      const out = shotsBy(g, w, TPS + 5);
      assert.equal(out.k, 0, `${order}: never fires inside the minimum range`);
      if (order === 'attack') {
        assert.equal(w.orders.length, 0, 'the attack order ended after 1 s');
        assert.equal(w.minUntil, 0);
      }
      if (order === 'hold') assert.ok(w.x === x1 && w.y === y0, 'hold never moves');
      assert.notEqual(w.target, r.id, order);
    }
    // the timer is state: hashed only while it runs
    const m = minSetup(0, 'attack', 't_skitter');
    step(m.g);
    assert.ok(m.w.minUntil > 0);
    const h1 = hashGame(m.g);
    const save = m.w.minUntil;
    m.w.minUntil = 0;
    assert.notEqual(hashGame(m.g), h1);
    m.w.minUntil = save;
  });
});

test('minimum range: a unit that cannot move drops a target inside it at once', () => {
  const W = TYPES.f_walker.weapon;
  patch(W, { min: tiles(3) }, () => {
    const { g, w } = minSetup(1, 'attack');
    w.T = { ...w.T, speed: 0 }; // stands in for a deployed form (docs/ADVANCED.md 3.10)
    const x0 = w.x;
    step(g);
    assert.equal(w.x, x0);
    assert.equal(w.orders.length, 0);
  });
});

test('minimum range: a step-away that ends early (new order, dead target, stale timer) leaves no timer behind', () => {
  const W = TYPES.f_walker.weapon;
  patch(W, { min: tiles(3) }, () => {
    /** the Walker attacks a Rifleman 1 tile away: it must step away (moved, order kept) on the first tick */
    const fresh = (g, w, r) => {
      r.x = w.x + TYPES.f_walker.radius + TYPES.f_rifle.radius + tiles(1);
      r.y = w.y;
      applyCommand(g, 0, { t: 'attack', ids: [w.id], target: r.id });
      const x0 = w.x;
      step(g);
      assert.ok(w.x < x0, 'stepped away');
      assert.equal(w.orders.length, 1, 'the attack order goes on');
    };
    // interrupted by a new order: giveOrder clears the timer
    {
      const { g, w, r } = minSetup(1, 'attack');
      for (let i = 0; i < 5; i++) step(g);
      assert.ok(w.minUntil > 0);
      applyCommand(g, 0, { t: 'move', ids: [w.id], x: w.x, y: w.y });
      assert.equal(w.minUntil, 0, 'a new order ends the step-away');
      for (let i = 0; i < 2 * TPS; i++) step(g);
      fresh(g, w, r);
    }
    // the target dies mid step-away: the attack order ends (nextOrder clears the timer)
    {
      const { g, w, r } = minSetup(1, 'attack');
      for (let i = 0; i < 5; i++) step(g);
      _test.kill(g, r, -1);
      for (let i = 0; i < 2 * TPS; i++) step(g);
      assert.equal(w.minUntil, 0);
      const r2 = unit(g, 'f_rifle', 1, Math.floor(w.x / TILE) + 2, Math.floor(w.y / TILE));
      applyCommand(g, 1, { t: 'hold', ids: [r2.id] });
      fresh(g, w, r2);
    }
    // a timer left in the past (an idle unit whose target was swapped) starts a new step-away
    {
      const { g, w, r } = minSetup(1, 'idle');
      for (let i = 0; i < 2 * TPS; i++) step(g);
      w.minUntil = g.tick - 5;
      fresh(g, w, r);
      assert.equal(w.minUntil, g.tick - 1 + TPS);
    }
  });
});

// ---------------------------------------------------------------- trainBlock, castBlock (7.1, 3.5)

test('scenario kits follow the tech rule: Deep Tier units and structures only in a Deep Tier game, no mode-only forms', () => {
  const kitGame = (tech) => createGame({ seed: 2, map: 'duel', ...(tech ? { tech } : {}), players: [{ name: 'a', faction: 'forge', team: 0 }, { name: 'b', faction: 'thorn', team: 1 }],
    scenario: { seats: [{ units: [['f_hawk', 2], ['f_rifle', 1], ['toString', 1]], pre: ['f_armory'] }, null] } });
  const count = (g, t) => g.ents.filter((e) => e.owner === 0 && e.t === t).length;
  patch(TYPES.f_hawk, { deep: 3 }, () => patch(TYPES.f_armory, { deep: 2 }, () => {
    const c = kitGame();
    assert.equal(count(c, 'f_hawk'), 0);
    assert.equal(count(c, 'f_armory'), 0);
    assert.equal(count(c, 'f_rifle'), 1);
    assert.equal(c.scenarioSkipped, 3, 'the Hawks, the Armory and the inherited name');
    const d = kitGame('deep');
    assert.equal(count(d, 'f_hawk'), 2);
    assert.equal(count(d, 'f_armory'), 1);
    assert.equal(d.scenarioSkipped, 1, 'the inherited name only');
  }));
  patch(TYPES.f_hawk, { trainable: false }, () => assert.equal(count(kitGame('deep'), 'f_hawk'), 0, 'a form that is never trained'));
});

test('trainBlock: Deep Tier types only in a Deep Tier game; the per-player limit counts alive and queued, 1 with 5+ players', () => {
  patch(TYPES.f_hawk, { deep: 3, limit: 2 }, () => {
    const g = newGame();
    assert.equal(trainBlock(g, 0, 'f_hawk'), 'Deep Tier only');
    assert.equal(trainBlock(g, 0, 'f_rifle'), '');
    const pl = g.players[0];
    pl.ore = pl.flux = 9999;
    const strip = building(g, 'f_airstrip', 0, 20, 20);
    building(g, 'f_supply', 0, 26, 20);
    assert.equal(canTrain(g, 0, strip, 'f_hawk').why, 'Deep Tier only');
    applyCommand(g, 0, { t: 'train', ids: [strip.id], type: 'f_hawk' });
    assert.equal(strip.queue.length, 0);
    // a system spawn of a Deep Tier type in a Classic game is ignored too
    applyCommand(g, -1, { t: 'spawn', seat: 0, type: 'f_hawk', n: 1, tx: 30, ty: 30 });
    assert.equal(g.ents.filter((e) => e.t === 'f_hawk').length, 0);

    const d = createGame({ seed: 1, map: 'duel', players: [{ faction: 'forge' }, { faction: 'thorn' }], tech: 'deep' });
    const dp = d.players[0];
    dp.ore = dp.flux = 9999;
    const ds = building(d, 'f_airstrip', 0, 20, 20);
    building(d, 'f_supply', 0, 26, 20);
    assert.equal(trainBlock(d, 0, 'f_hawk'), '');
    unit(d, 'f_hawk', 0, 30, 30);
    applyCommand(d, 0, { t: 'train', ids: [ds.id], type: 'f_hawk' });
    assert.equal(ds.queue.length, 1);
    assert.equal(trainBlock(d, 0, 'f_hawk'), 'Limit 2 Hawks', 'one alive + one queued');
    assert.equal(canTrain(d, 0, ds, 'f_hawk').why, 'Limit 2 Hawks');
    applyCommand(d, 0, { t: 'train', ids: [ds.id], type: 'f_hawk' });
    assert.equal(ds.queue.length, 1, 'refused at the limit');
    assert.equal(trainBlock(d, 1, 'f_hawk'), '', 'per player');
    const big = createGame({ seed: 1, map: 'saltire', players: Array.from({ length: 5 }, (_, i) => ({ faction: 'forge', team: i })), tech: 'deep' });
    unit(big, 'f_hawk', 0, 30, 30);
    assert.equal(trainBlock(big, 0, 'f_hawk'), 'Limit 1 Hawk');
  });
});

test('castBlock: unknown ids (also inherited names), ownership, the tech setting, the unit\'s abilities, energy, cooldown', () => {
  const g = newGame();
  const r = unit(g, 'f_rifle', 0, 20, 20);
  for (const ab of ['constructor', 'toString', '__proto__', 'x', 5, null]) assert.equal(castBlock(g, 0, r, ab), 'Unknown ability', String(ab));
  patch(ABILITIES, { zap: { name: 'Zap', kind: 'point', energy: 75 }, hum: { name: 'Hum', kind: 'auto' } }, () => {
    assert.equal(castBlock(g, 1, r, 'zap', 1, 1), 'Cannot cast that');
    assert.equal(castBlock(g, 0, r, 'zap', 1, 1), 'Deep Tier only');
    g.tech = 'deep';
    assert.equal(castBlock(g, 0, r, 'zap', 1, 1), 'Rifleman cannot Zap');
    patch(TYPES.f_rifle, { abilities: ['zap', 'hum'] }, () => {
      assert.equal(castBlock(g, 0, r, 'hum'), 'Hum works by itself');
      assert.equal(castBlock(g, 0, r, 'zap', 1, 1), 'Needs 75 energy (0)');
      r.en = 80;
      assert.equal(castBlock(g, 0, r, 'zap'), 'Choose a point');
      assert.equal(castBlock(g, 0, r, 'zap', 1, 1), '');
      r.ready = { zap: g.tick + sec(12) };
      assert.equal(castBlock(g, 0, r, 'zap', 1, 1), 'Ready in 12 s');
      assert.equal(g.api.castBlock(0, r, 'zap', 1, 1), 'Ready in 12 s', 'through makeApi');
    });
  });
});

// ---------------------------------------------------------------- the computer player (7.1)

test('AI tune key tier: an integer 1-3, default 3 on every level', () => {
  for (const lvl of ['easy', 'normal', 'hard']) assert.equal(newAi(lvl, 1, 0).lv.tier, 3);
  assert.equal(newAi('normal', 1, 0, { tier: 2 }).lv.tier, 2);
  assert.equal(newAi('normal', 1, 0, { tier: 9 }).lv.tier, 3);
  assert.equal(newAi('normal', 1, 0, { tier: 0 }).lv.tier, 1);
  assert.equal(newAi('normal', 1, 0, { tier: '2' }).lv.tier, 3);
});

/** Walkers trained by a Forge computer of `level` in 9 minutes against an idle seat, with Walkers marked Deep Tier `deep` */
function walkersTrained({ tech, level = 'normal', tier, deep }) {
  return patch(TYPES.f_walker, { deep }, () => {
    const setup = { seed: 4, map: 'duel', players: [{ faction: 'forge', ai: level }, { faction: 'thorn' }], ...(tech ? { tech } : {}) };
    if (tier) setup.scenario = { seats: [{ aiTune: { tier } }, null] };
    const g = createGame(setup);
    let n = 0;
    while (g.tick < 9 * MIN && !g.over) { step(g); for (const e of g.events) if (e.k === 'trained' && e.t === 'f_walker') n++; }
    return n;
  });
}

test('the computer trains a Deep Tier unit only in a Deep Tier game, within its tier, and never on Easy', () => {
  assert.ok(walkersTrained({ tech: 'deep', deep: 3 }) > 0, 'Normal, tier 3 (default): trained');
  assert.equal(walkersTrained({ tech: 'deep', deep: 3, tier: 2 }), 0, 'tier 2 caps tier-3 units');
  assert.ok(walkersTrained({ tech: 'deep', deep: 2, tier: 2 }) > 0, 'tier 2 trains tier-2.5 units');
  assert.equal(walkersTrained({ tech: 'classic', deep: 2 }), 0, 'Classic game');
  assert.equal(walkersTrained({ tech: 'deep', deep: 2, level: 'easy' }), 0, 'Easy plays Classic');
});

test('the computer researches a key only at its structure, and asks canResearch for its rules', () => {
  const U = { id: 'x_drill', name: 'Drill (test)', key: 'x_drill', level: 1, faction: 'forge', at: 'f_armory', req: ['@a'], cost: { ore: 50, flux: 50 }, time: sec(5), hotkey: 'D' };
  patch(UPGRADES, { x_drill: U }, () => {
    const g = createGame({ seed: 4, map: 'duel', players: [{ faction: 'forge', ai: 'normal' }, { faction: 'thorn' }] });
    const ai = g.players[0].ai;
    ai.lv.res = ['x_drill', 'w1'];
    let first = null;
    while (g.tick < 12 * MIN && !g.over) {
      step(g);
      for (const e of g.events) if (e.k === 'research' && e.owner === 0 && !first) first = e.up;
    }
    assert.equal(first, 'w1', 'x_drill needs Armor I first (canResearch), so Weapons I comes first');
    assert.ok(g.players[0].up.w >= 1);
  });
});

/** the research a Forge computer finishes (in order) in 12 minutes, with lv.res = keys; '@t3' marks when its
 *  tier-3 structure was finished */
function firstResearch({ keys, tech, tier, level = 'hard' }) {
  const setup = { seed: 4, map: 'duel', players: [{ faction: 'forge', ai: level }, { faction: 'thorn' }], ...(tech ? { tech } : {}) };
  if (tier) setup.scenario = { seats: [{ aiTune: { tier } }, null] };
  const g = createGame(setup);
  g.players[0].ai.lv.res = keys;
  const done = [];
  while (g.tick < 12 * MIN && !g.over) {
    step(g);
    for (const e of g.events) {
      if (e.k === 'research' && e.owner === 0) done.push(e.up);
      else if (e.k === 'built' && e.owner === 0 && e.t === FACTIONS.forge.t3 && !done.includes('@t3')) done.push('@t3');
    }
  }
  return done;
}

test('the computer researches Deep Tier keys only in a Deep Tier game, within its tier (upgradeTier), never on Easy', () => {
  const deep2 = { id: 'x_bore', name: 'Bore (test)', key: 'x_bore', level: 1, faction: 'forge', at: 'f_armory', req: [], deep: true, cost: { ore: 50, flux: 50 }, time: sec(5), hotkey: 'D' };
  const deep3 = { ...deep2, id: 'x_core', name: 'Core (test)', key: 'x_core', tier: 3 };
  assert.equal(upgradeTier(UPGRADES.w1), 1);
  assert.equal(upgradeTier(deep2), 2);
  assert.equal(upgradeTier(deep3), 3);
  patch(UPGRADES, { x_bore: deep2, x_core: deep3 }, () => {
    const keys = ['x_core', 'x_bore', 'w1'];
    // Hard, tier 3 (default): faction research (x_bore, x_core) waits for the Crane Hall (resT3), so Weapons I comes
    // first; x_core also needs it (tier 3)
    const hard = firstResearch({ keys, tech: 'deep' });
    assert.equal(hard[0], 'w1');
    for (const k of ['x_bore', 'x_core']) if (hard.includes(k)) assert.ok(hard.indexOf('@t3') >= 0 && hard.indexOf('@t3') < hard.indexOf(k), `${k} after the Crane Hall: ${hard}`);
    // tier 2: no tier-3 structure, so tier-2 research goes ahead freely
    const t2 = firstResearch({ keys, tech: 'deep', tier: 2 });
    assert.deepEqual(t2.slice(0, 2), ['x_bore', 'w1']);
    assert.ok(!t2.includes('@t3') && !t2.includes('x_core'), 'tier 2: no tier-3 structure, no tier-3 research');
    assert.deepEqual(firstResearch({ keys, tech: 'deep', tier: 1 })[0], 'w1');
    assert.ok(!firstResearch({ keys, tech: 'deep', tier: 1 }).includes('x_bore'), 'tier 1: the Classic research only');
    assert.ok(!firstResearch({ keys }).includes('x_bore'), 'Classic game');
    assert.ok(!firstResearch({ keys, tech: 'deep', level: 'easy' }).includes('x_bore'), 'Easy plays Classic');
    // Normal: the same rule
    const normal = firstResearch({ keys, tech: 'deep', level: 'normal' });
    assert.equal(normal[0], 'w1');
    if (normal.includes('x_bore')) assert.ok(normal.indexOf('@t3') >= 0 && normal.indexOf('@t3') < normal.indexOf('x_bore'), normal.join());
  });
});

/** per seat: when its tier-3 structure was finished and the research it finished, in a 2-computer game */
function deepGame({ tech, level, factions, map = 'crossing', seed = 1, mins = 16 }) {
  const g = createGame({ seed, map, players: factions.map((f) => ({ faction: f, ai: level })), ...(tech ? { tech } : {}) });
  const out = g.players.map(() => ({ t3: 0, res: [] }));
  while (g.tick < mins * MIN && !g.over) {
    step(g);
    for (const e of g.events) {
      if (e.k === 'built' && e.t === FACTIONS[g.players[e.owner].faction].t3 && !out[e.owner].t3) out[e.owner].t3 = g.tick;
      if (e.k === 'research') out[e.owner].res.push(e.up);
    }
  }
  return { g, out };
}

test('the computer builds its tier-3 structure and researches Weapons or Armor III in a Deep Tier game (Normal and Hard), never in Classic or on Easy', () => {
  // ADVANCED.md 11.3 M3: Normal and Hard build the tier-3 structure and research W/A III in at least half the Deep Tier
  // games longer than 14 minutes (scripts/aimatch.mjs --tech deep reports the rate; here one game per level)
  // (two games on Ashen Crossing that last past 14 minutes)
  for (const [level, factions, seed] of [['normal', ['thorn', 'forge'], 2], ['hard', ['thorn', 'forge'], 5]]) { // Hard seed 5 as in M3 again since the M4 review (2 and 12 in between; the rate itself is aimatch's, BALANCE.md 14.2)
    const { g, out } = deepGame({ tech: 'deep', level, factions, seed });
    assert.ok(g.tick > 14 * MIN, `${level}: a game longer than 14 minutes`);
    assert.ok(out.some((o) => o.t3 > 0), `${level}: a tier-3 structure`);
    assert.ok(out.some((o) => o.res.includes('w3') || o.res.includes('a3')), `${level}: Weapons or Armor III ${JSON.stringify(out)}`);
    for (const o of out) for (const k of o.res) if (k === 'w3' || k === 'a3' || UPGRADES[k].tier === 3) assert.ok(o.t3 > 0, `${k} without the tier-3 structure`);
  }
  const classic = deepGame({ level: 'hard', factions: ['thorn', 'forge'], mins: 14 }).out;
  assert.ok(classic.every((o) => !o.t3 && o.res.every((k) => !UPGRADES[k].deep)), 'Classic: nothing of Deep Tier');
  const easy = deepGame({ tech: 'deep', level: 'easy', factions: ['lumen', 'forge'], mins: 14 }).out;
  assert.ok(easy.every((o) => !o.t3 && o.res.every((k) => !UPGRADES[k].deep)), 'Easy plays Classic');
});

test('Hard takes its faction research in the order of its army mix (resMix, ADVANCED.md 7.2); Normal keeps its list order', () => {
  // a Forge computer with every structure and Weapons and Armor III done: Long Barrels (Riflemen) and Afterburners
  // (Hawks) are both open at the Armory; the first one it starts follows what its army is made of
  const first = (level, army) => {
    const g = createGame({ seed: 2, map: 'duel', players: [{ faction: 'forge', ai: level }, { faction: 'thorn' }], tech: 'deep' });
    const pl = g.players[0];
    const h = g.ents.find((e) => e.owner === 0 && e.t === 'f_hub');
    let y = h.ty - 4;
    for (const t of ['f_barracks', 'f_armory', 'f_foundry', 'f_airstrip', 'f_crane']) { building(g, t, 0, h.tx + 6, y); y += 4; }
    const lab = g.ents.find((e) => e.owner === 0 && e.t === 'f_armory');
    Object.assign(pl.up, { w: 3, a: 3 });
    pl.ore = 9000; pl.flux = 9000;
    for (const [t, n] of army) for (let i = 0; i < n; i++) unit(g, t, 0, h.tx - 4 + (i % 6), h.ty + 4 + Math.floor(i / 6));
    _test.recount(g);
    for (let i = 0; i < 40 * TPS && !g.over; i++) {
      step(g);
      if (lab.res) return lab.res.up; // the first research it starts
    }
    return null;
  };
  assert.equal(first('hard', [['f_hawk', 10], ['f_rifle', 2]]), 'f_burner', 'Hawks: Afterburners first');
  assert.equal(first('hard', [['f_rifle', 16], ['f_hawk', 1]]), 'f_barrels', 'Riflemen: Long Barrels first');
  assert.equal(first('normal', [['f_hawk', 10], ['f_rifle', 2]]), 'f_barrels', 'Normal lists only Long Barrels');
});

/** a Forge computer of `level` on Ember Basin with its production, the Crane Hall (when `crane`) and `labs` Armories
 * standing, 18 Riflemen and Weapons and Armor at `wa` (so Weapons and Armor III are open when wa = 2) */
function forgeBase({ level = 'normal', labs = 1, wa = 2, crane = true, hubs = 1 } = {}) {
  const g = createGame({ seed: 2, map: 'duel', tech: 'deep', players: [{ faction: 'forge', ai: level }, { faction: 'thorn' }] });
  const pl = g.players[0];
  const h = g.ents.find((e) => e.owner === 0 && e.t === 'f_hub');
  let y = h.ty - 6;
  const put = (t) => { const b = _test.spawnBuilding(g, t, 0, h.tx + 6, y, true); y += TYPES[t].size[1] + 1; return b; };
  for (const t of ['f_supply', 'f_supply', 'f_supply', 'f_barracks', 'f_barracks', 'f_foundry', ...(crane ? ['f_crane'] : [])]) put(t);
  for (let i = 0; i < labs; i++) put('f_armory');
  if (hubs > 1) _test.spawnBuilding(g, 'f_hub', 0, h.tx - 2, h.ty - 9, true);
  for (let i = 0; i < 18; i++) _test.spawnUnit(g, 'f_rifle', 0, (h.tx - 4 + (i % 6)) * TILE + TILE / 2, (h.ty + 5 + Math.floor(i / 6)) * TILE + TILE / 2);
  Object.assign(pl.up, { w: wa, a: wa });
  _test.recount(g);
  return { g, pl };
}

test('saving for Deep Tier research never holds back flux the computer lacks: the army keeps training (M3 review)', () => {
  // Weapons III (250/250) is open but the bank has only 100 flux: the computer must keep queuing Riflemen (0 flux)
  // with its ore instead of saving everything for it, with one Armory or two (one item saved for per think)
  const riflemen = (o) => {
    const { g, pl } = forgeBase(o);
    pl.ore = 450; pl.flux = 100;
    for (let i = 0; i < 8 * TPS; i++) { pl.flux = Math.min(pl.flux, 100); step(g); }
    let n = 0;
    for (const e of g.ents) if (e.owner === 0 && e.queue) n += e.queue.filter((q) => q === 'f_rifle').length;
    assert.ok(!g.ents.some((e) => e.owner === 0 && e.res && e.res.up === 'w3'), 'Weapons III cannot start without the flux');
    return n;
  };
  const done = riflemen({ wa: 3 }); // nothing to save for
  assert.ok(done >= 2, `with W/A III done it trains (${done})`);
  assert.ok(riflemen({}) >= done, 'saving for Weapons III with flux short: it still trains at least as much');
  assert.equal(riflemen({ labs: 2 }), riflemen({}), 'two free Armories save for one item, not two');
  // with the flux there it does save: the ore for Weapons III is held back and the research starts
  const { g, pl } = forgeBase({});
  pl.ore = 300; pl.flux = 300;
  for (let i = 0; i < 4 * TPS && !g.ents.some((e) => e.owner === 0 && e.res && e.res.up === 'w3'); i++) step(g);
  assert.ok(g.ents.some((e) => e.owner === 0 && e.res && e.res.up === 'w3'), 'Weapons III started once affordable');
});

test('the computer rebuilds a lost tier-3 structure (M3 review)', () => {
  // Hard with two main bases (its two-base rule applies at once) and the bank: its Crane Hall is destroyed, a new site
  // follows within about 30 seconds
  const { g, pl } = forgeBase({ level: 'hard', wa: 3, hubs: 2 });
  pl.ore = 2000; pl.flux = 2000;
  for (let i = 0; i < 2 * TPS; i++) step(g);
  const crane = g.ents.find((e) => e.owner === 0 && e.t === 'f_crane');
  _test.kill(g, crane, 1);
  let site = null;
  for (let i = 0; i < 30 * TPS && !site; i++) { step(g); site = g.ents.find((e) => !e.dead && e.owner === 0 && e.t === 'f_crane'); }
  assert.ok(site, 'a new Crane Hall site within 30 s');
});

test('Normal starts its tier-3 structure from 10:00 only (t3Hubs); Hard may start earlier (M3 completeness pass)', () => {
  // 64x64 maps, where the early tier-3 structure moved the balance (BALANCE.md 10.1)
  const firstSite = (map, seed, level, factions) => {
    const g = createGame({ seed, map, tech: 'deep', players: factions.map((f) => ({ faction: f, ai: level })) });
    let first = 0;
    while (!g.over && g.tick < sec(620) && !first) {
      step(g);
      if (g.ents.some((e) => !e.dead && e.owner >= 0 && e.t === FACTIONS[g.players[e.owner].faction].t3)) first = g.tick;
    }
    return first;
  };
  for (const [map, seed, f] of [['kettle', 1, ['forge', 'lumen']], ['drift', 2, ['thorn', 'forge']]]) {
    const t = firstSite(map, seed, 'normal', f);
    assert.ok(t >= sec(600), `Normal on ${map}: a tier-3 site at 10:00 or later (tick ${t})`);
  }
  const hard = firstSite('kettle', 1, 'hard', ['forge', 'lumen']);
  assert.ok(hard > 0 && hard < sec(600), `Hard on Kettle Yard: a tier-3 site before 10:00 (tick ${hard})`);
});

test('tier-3 research already running finishes when the tier-3 structure is lost; new tier-3 research cannot start (ADVANCED.md 3.2)', () => {
  const g = createGame({ seed: 1, map: 'duel', players: [{ faction: 'forge' }, { faction: 'thorn' }], tech: 'deep' });
  const pl = g.players[0];
  const h = hub(g, 0);
  const lab = building(g, 'f_armory', 0, h.tx + 6, h.ty - 4);
  building(g, 'f_foundry', 0, h.tx + 6, h.ty);
  const crane = building(g, 'f_crane', 0, h.tx + 10, h.ty - 4);
  Object.assign(pl.up, { w: 2, a: 2 });
  pl.ore = 2000; pl.flux = 2000;
  applyCommand(g, 0, { t: 'research', id: lab.id, up: 'w3' });
  assert.equal(lab.res && lab.res.up, 'w3');
  step(g);
  _test.kill(g, crane, 1);
  run(g, UPGRADES.w3.time + TPS);
  assert.equal(pl.up.w, 3, 'Weapons III finished without the Crane Hall');
  const why = canResearch(g, 0, lab, 'a3');
  assert.ok(!why.ok && /Crane Hall/.test(why.why), `Armor III needs the Crane Hall again: ${why.why}`);
});

test('every M3 research does what its card says, for its seat only (docs/ADVANCED.md 6)', () => {
  const g = createGame({ seed: 1, map: 'duel', players: [{ faction: 'forge' }, { faction: 'thorn' }], tech: 'deep' });
  const h = createGame({ seed: 1, map: 'duel', players: [{ faction: 'lumen' }, { faction: 'lumen' }], tech: 'deep' });
  const unit = (game, t, seat) => _test.spawnUnit(game, t, seat, 20 * TILE, 20 * TILE);
  const cases = [
    [g, 0, 'f_barrels', 'f_rifle', (e) => e.T.weapon.range, TYPES.f_rifle.weapon.range + TILE / 2],
    [g, 0, 'f_burner', 'f_hawk', (e) => e.T.speed, tps(4.5)],
    [g, 1, 't_wings', 't_wasp', (e) => e.T.weapon.range, TYPES.t_wasp.weapon.range + TILE],
    [g, 1, 't_bark', 't_ravager', (e) => e.T.armor, TYPES.t_ravager.armor + 1],
    [h, 0, 'l_skysail', 'l_glider', (e) => e.T.speed, tps(4)],
    [h, 0, 'l_resonant', 'l_warden', (e) => e.T.shieldDelay, sec(5)],
  ];
  for (const [game, seat, up, t, get, want] of cases) {
    const mine = unit(game, t, seat), other = game === h ? unit(game, t, 1) : null;
    const before = get(mine);
    game.players[seat].up[up] = 1;
    refreshTypes(game, seat);
    assert.equal(get(mine), want, `${up} on ${t}`);
    assert.notEqual(before, want, `${up} changes something`);
    if (other) assert.equal(get(other), before, `${up}: the other seat unchanged`);
  }
  // Resonant Shields: Lumen units only, never Lumen structures
  const lab = building(h, 'l_archive', 0, 30, 30);
  assert.ok(!lab.T || !lab.T.shieldDelay, 'structures keep the normal shield delay');
});

// ---------------------------------------------------------------- tooling (M0)

test('aimatch --hash prints one line per game (hash, winner, ticks), sorted, the same on every run', () => {
  const runIt = () => execFileSync(process.execPath, ['scripts/aimatch.mjs', '--hash', '--seeds', '1-2', '--max', '1', '--jobs', '2'], { cwd: root, encoding: 'utf8' });
  const a = runIt();
  const lines = a.split('\n').filter((l) => l.includes(' seed '));
  assert.equal(lines.length, 2);
  for (const l of lines) assert.match(l, /^forge:normal vs thorn:normal seed \d+: hash [0-9a-f]{8} winner \S+ ticks \d+$/);
  assert.deepEqual(lines, [...lines].sort());
  assert.ok(!/ms/.test(a), 'no timings');
  assert.equal(runIt(), a);
});

test('aimatch refuses a mistyped --set key, a value that is not an integer and an unknown --tech', () => {
  const runIt = (...extra) => execFileSync(process.execPath, ['scripts/aimatch.mjs', '--hash', '--map', 'duel', '--seeds', '1', '--max', '1', ...extra], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
  assert.match(runIt('--set', 'UPGRADES.w1.cost.ore=50,t_spitter.weapon.dmg=11', '--tech', 'deep'), / seed 1: hash /);
  for (const bad of [['--set', 't_spitter.weapon.dmgg=11'], ['--set', 't_spitter.weapon.dmg=abc'], ['--set', 't_spitter.weapon.dmg=1.5'],
    ['--set', 't_spitter.weapon=3'], ['--set', 't_nobody.hp=3'], ['--set', 't_spitter.toString=3'], ['--tech', 'dep']]) {
    assert.throws(() => runIt(...bad), /Error: --(set|tech) /, bad.join(' '));
  }
});

test('scripts/stress.mjs runs a clash and reports the phases of step() and per-subsystem counters', () => {
  const out = execFileSync(process.execPath, ['scripts/stress.mjs', '--map', 'duel', '--players', '2', '--units', '20', '--warm', '5', '--ticks', '20', '--runs', '1', '--json'], { cwd: root, encoding: 'utf8' });
  const r = JSON.parse(out);
  assert.equal(r.players, 2);
  assert.ok(r.spawned > 20 && r.cpu > 0);
  assert.deepEqual(r.phases.map(([p]) => p), ['ai', 'structures', 'regen', 'units', 'separation', 'rest']);
  assert.ok(Math.abs(r.phases.reduce((s, [, v]) => s + v, 0) - 100) < 0.01);
  assert.ok(r.counters.steer > 0 && Number.isFinite(r.counters.acquire), 'per-subsystem counters (game.prof)');
  // --no-prof (speed comparisons against code without the hook): no phases, no counters beyond shots and deaths
  const off = JSON.parse(execFileSync(process.execPath, ['scripts/stress.mjs', '--map', 'duel', '--players', '2', '--units', '20', '--warm', '5', '--ticks', '20', '--runs', '1', '--no-prof', '--json'], { cwd: root, encoding: 'utf8' }));
  assert.equal(off.phases, null);
  assert.deepEqual(Object.keys(off.counters), ['shots', 'deaths']);
});

test('scripts/stress.mjs --casters (Deep Tier M4): casters in every army cast their aimed spell, statuses and casts are counted', () => {
  const r = JSON.parse(execFileSync(process.execPath, ['scripts/stress.mjs', '--map', 'duel', '--players', '2', '--units', '20', '--roster', 'deep', '--casters', '3', '--warm', '20', '--ticks', '80', '--runs', '1', '--no-prof', '--json'], { cwd: root, encoding: 'utf8' }));
  assert.ok(r.counters.casts > 0 && r.counters.statuses > 0, JSON.stringify(r.counters));
  assert.throws(() => execFileSync(process.execPath, ['scripts/stress.mjs', '--casters', '3', '--runs', '1'], { cwd: root, encoding: 'utf8', stdio: 'pipe' }), /needs --roster deep/);
});
