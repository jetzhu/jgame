// Chapter 2 seat kits and scripts (docs/CHAPTER2.md 11.3 E1-E3, E6-E10; tests of 11.5 "Simulation"): per-seat rosters
// (the player's rules and the computer's), Weapons and Armor III and research at the start in Deep Tier only, unit
// options { hold, hp, energy, tag, at }, pre-build options, the kit-only Sink Governor, scripted casts and form
// switches, the automatic-power switch, the setup helpers that never merge tagged entries, and a resumed battle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyCommand, step, hashGame, trainBlock, researchBlock, salvageBlock, rosterBlock, NOT_ROSTER, TYPES } from '../src/sim/game.js';
import { taggedHp } from '../src/sim/goal.js';
import { reduce, unitEntries, seatKit, cardSide, supplyRule } from '../src/campaign/setup.js';
import { salvagePlan } from '../src/client/card.js';
import { LocalSession } from '../src/client/session.js';
import { TILE } from '../src/sim/math.js';
import { hub } from './sim-helpers.js';

const P = (faction, team, ai = null) => ({ name: faction, faction, team, ai });
const battle = (seats, { tech = 'deep', players = [P('forge', 0), P('thorn', 1)], ...rest } = {}) => ({ seed: 5, map: 'duel', tech, players, scenario: { seats, ...rest } });
const tile = (e) => [Math.floor(e.x / TILE), Math.floor(e.y / TILE)];
const near = (e, [tx, ty], r) => Math.abs(tile(e)[0] - tx) <= r && Math.abs(tile(e)[1] - ty) <= r;
const errs = (g) => g.events.filter((e) => e.k === 'err').map((e) => e.msg);

// ---------------------------------------------------------------- E1 rosters

test('roster (E1): a seat uses only the Deep Tier things on its list; Classic types are never limited', () => {
  const g = createGame(battle([{ start: 0, roster: ['f_fitter', 'f_barrels'] }, { start: 1 }]));
  assert.equal(g.scenarioSkipped, 0);
  assert.deepEqual(g.players[0].roster, ['f_fitter', 'f_barrels']);
  assert.equal(g.players[1].roster, null, 'no roster: everything, as in a skirmish');
  assert.equal(trainBlock(g, 0, 'f_fitter'), '');
  assert.equal(trainBlock(g, 0, 'f_breaker'), NOT_ROSTER);
  assert.equal(trainBlock(g, 0, 'f_dock'), NOT_ROSTER);
  assert.equal(trainBlock(g, 0, 'f_rifle'), '', 'Classic types stay');
  assert.equal(trainBlock(g, 1, 't_rootmaw'), '');
  assert.equal(rosterBlock(g, 0, 'f_crane'), NOT_ROSTER);
  assert.equal(rosterBlock(g, 1, 't_taproot'), '');
  assert.equal(researchBlock(g, 0, 'f_anchor'), NOT_ROSTER);
  assert.notEqual(researchBlock(g, 0, 'f_barrels'), NOT_ROSTER);
  assert.equal(researchBlock(g, 0, 'w3'), NOT_ROSTER, 'Weapons III is Deep Tier research too');
  // the build command refuses a structure outside the roster with the reason
  const w = g.ents.find((e) => e.owner === 0 && e.t === 'f_worker');
  applyCommand(g, 0, { t: 'build', ids: [w.id], type: 'f_crane', tx: 20, ty: 20 });
  assert.deepEqual(errs(g), [NOT_ROSTER]);
  assert.equal(w.orders.filter((o) => o.k === 'build').length, 0);
  // an empty roster: no Deep Tier at all in a Deep Tier game
  const e = createGame(battle([{ start: 0, roster: [] }, { start: 1 }]));
  assert.deepEqual(e.players[0].roster, []);
  assert.equal(trainBlock(e, 0, 'f_fitter'), NOT_ROSTER);
});

test('roster (E1): entries that are not the seat\'s Deep Tier things are skipped, and every entry in a Classic game', () => {
  const g = createGame(battle([{ start: 0, roster: ['f_fitter', 'f_rifle', 't_grafter', 'f_outrig_d', 'nope', 'f_fitter', 7, 'constructor', 'l_skysail', 'w3'] }, { start: 1 }]));
  assert.deepEqual(g.players[0].roster, ['f_fitter', 'w3']);
  assert.equal(g.scenarioSkipped, 8);
  const c = createGame(battle([{ start: 0, roster: ['f_fitter', 'f_breaker'] }, { start: 1, roster: 'x' }], { tech: 'classic' }));
  assert.equal(c.players[0].roster, null);
  assert.equal(c.scenarioSkipped, 3);
  assert.equal(trainBlock(c, 0, 'f_fitter'), 'Deep Tier only');
});

// ---------------------------------------------------------------- E2 levels and research at the start

test('up (E2): Weapons and Armor III only in a Deep Tier game; the Classic clamp stays 0-2', () => {
  const d = createGame(battle([{ start: 0, up: { w: 3, a: 5 } }, { start: 1, up: { w: 1, a: 3 } }]));
  assert.deepEqual([d.players[0].up.w, d.players[0].up.a, d.players[1].up.w, d.players[1].up.a], [3, 3, 1, 3]);
  const c = createGame(battle([{ start: 0, up: { w: 3, a: 3 } }, { start: 1 }], { tech: 'classic' }));
  assert.deepEqual([c.players[0].up.w, c.players[0].up.a], [2, 2]);
  assert.equal(researchBlock(d, 0, 'w3'), 'Already researched');
});

test('res (E2): Deep Tier research done at the start rebuilds the seat\'s types; skipped in Classic and for Weapons/Armor', () => {
  const g = createGame(battle([{ start: 0, res: ['f_barrels', 'w3', 't_cling', 'f_barrels', 'nope'], units: [['f_rifle', 1]] }, { start: 1 }]));
  assert.equal(g.players[0].up.f_barrels, 1);
  assert.equal(g.scenarioSkipped, 4);
  const r = g.ents.find((e) => e.owner === 0 && e.t === 'f_rifle');
  assert.notEqual(r.T, TYPES.f_rifle, 'the rifle carries its researched type');
  assert.equal(researchBlock(g, 0, 'f_barrels'), 'Already researched');
  const c = createGame(battle([{ start: 0, res: ['f_barrels'] }, { start: 1 }], { tech: 'classic' }));
  assert.equal(c.players[0].up.f_barrels, 0);
  assert.equal(c.scenarioSkipped, 1);
});

// ---------------------------------------------------------------- E3, E7 unit and pre-build options

test('unit options (E3, E7): hold, hp percentage, energy, tag and an explicit tile', () => {
  const g = createGame(battle([{ start: 0, units: [
    ['f_fitter', 2, { tag: 'docs', hp: 40, energy: 150, at: [24, 5], hold: true }],
    ['f_walker', 3, 'hold'],
    ['f_rifle', 2],
  ] }, { start: 1 }]));
  assert.equal(g.scenarioSkipped, 0);
  const f = g.ents.filter((e) => e.owner === 0 && e.t === 'f_fitter');
  assert.equal(f.length, 2);
  for (const e of f) {
    assert.equal(e.tag, 'docs');
    assert.equal(e.hp, Math.floor((TYPES.f_fitter.hp * 40) / 100));
    assert.equal(e.en, 150);
    assert.deepEqual(e.orders, [{ k: 'hold' }]);
    assert.ok(near(e, [24, 5], 2), `at its tile: ${tile(e)}`);
  }
  const w = g.ents.filter((e) => e.owner === 0 && e.t === 'f_walker');
  assert.ok(w.every((e) => e.tag === '' && e.orders.length === 1 && e.hp === TYPES.f_walker.hp));
  const h = hub(g, 0);
  assert.ok(w.every((e) => !near(e, [24, 5], 3) && Math.abs(e.x - h.x) < 12 * TILE), 'untagged entries keep the block in front of the hub');
  // Chapter 1's kit is placed exactly as before: the same game without the options entry hashes like it did
  const plain = createGame(battle([{ start: 0, units: [['f_walker', 3, 'hold'], ['f_rifle', 2]] }, { start: 1 }]));
  const pw = plain.ents.filter((e) => e.owner === 0 && e.t === 'f_walker').map((e) => [e.x, e.y]);
  assert.deepEqual(w.map((e) => [e.x, e.y]), pw, 'an entry with its own tile does not shift the block');
});

test('unit options: malformed options skip the entry (counted)', () => {
  const bad = [{ hp: 0 }, { hp: 101 }, { hp: 50.5 }, { energy: 151 }, { energy: -1 }, { tag: 'Bad Tag' }, { tag: '' }, { at: [64, 3] }, { at: [3] }, { colour: 'red' }, { hold: 'yes' }, 'hide'];
  for (const opt of bad) {
    const g = createGame(battle([{ start: 0, units: [['f_fitter', 1, opt]] }, { start: 1 }]));
    assert.equal(g.scenarioSkipped, 1, JSON.stringify(opt));
    assert.equal(g.ents.filter((e) => e.t === 'f_fitter').length, 0);
  }
  // energy on a unit without energy
  const g = createGame(battle([{ start: 0, units: [['f_rifle', 1, { energy: 10 }]] }, { start: 1 }]));
  assert.equal(g.scenarioSkipped, 1);
});

test('pre-build options (E3, E7): a tag and an explicit tile; a bad one is skipped', () => {
  const g = createGame(battle([{ start: 0, pre: [['f_supply', { tag: 'mast', at: [24, 4] }], ['f_turret', { tag: 'gun' }], ['f_supply', 22, 8]] }, { start: 1 }]));
  assert.equal(g.scenarioSkipped, 0);
  const mast = g.ents.find((e) => e.tag === 'mast');
  assert.deepEqual([mast.t, mast.tx, mast.ty, mast.done, mast.free], ['f_supply', 24, 4, true, true]);
  assert.equal(g.ents.find((e) => e.tag === 'gun').t, 'f_turret');
  assert.ok(g.ents.some((e) => e.t === 'f_supply' && e.tx === 22 && e.ty === 8 && e.tag === ''));
  for (const entry of [['f_supply', { tag: 'X' }], ['f_supply', { at: [99, 1] }], ['f_supply', { size: 2 }], ['f_supply', 'tag']]) {
    const b = createGame(battle([{ start: 0, pre: [entry] }, { start: 1 }]));
    assert.equal(b.scenarioSkipped, 1, JSON.stringify(entry));
  }
});

// ---------------------------------------------------------------- E5 the Sink Governor

test('the Sink Governor is accepted only from a kit: never built, spawned or salvaged', () => {
  const g = createGame(battle([{ start: 0, pre: [['x_governor', { tag: 'guard' }]] }, { start: 1, pre: ['x_governor'] }]));
  assert.equal(g.scenarioSkipped, 1, 'a Thornkin seat cannot place the Forge Governor');
  const gov = g.ents.find((e) => e.t === 'x_governor');
  assert.ok(gov && gov.owner === 0 && gov.done && gov.tag === 'guard' && gov.hp === TYPES.x_governor.hp);
  assert.equal(salvageBlock(g, 0, gov), 'Cannot salvage that');
  applyCommand(g, 0, { t: 'salvage', ids: [gov.id] });
  assert.equal(gov.salv, 0);
  const n = g.ents.filter((e) => e.t === 'x_governor').length;
  const w = g.ents.find((e) => e.owner === 0 && e.t === 'f_worker');
  applyCommand(g, 0, { t: 'build', ids: [w.id], type: 'x_governor', tx: 24, ty: 4 });
  applyCommand(g, -1, { t: 'spawn', seat: 0, type: 'x_governor', n: 1, tx: 24, ty: 4 });
  for (let i = 0; i < 40; i++) step(g);
  assert.equal(g.ents.filter((e) => e.t === 'x_governor').length, n);
  assert.equal(w.orders.filter((o) => o.k === 'build').length, 0);
  assert.deepEqual(TYPES.x_governor.trains, []);
});

test('the Sink Governor repairs like a capital: 5 hp/s per Engineer, at most two at once', () => {
  const g = createGame(battle([{ start: 0, ore: 500, pre: [['x_governor', { tag: 'guard' }]] }, { start: 1 }], { goal: { k: 'wipe' } }));
  const gov = g.ents.find((e) => e.t === 'x_governor');
  gov.hp = 400;
  const ws = g.ents.filter((e) => e.owner === 0 && e.t === 'f_worker').slice(0, 3);
  applyCommand(g, 0, { t: 'repair', ids: ws.map((w) => w.id), target: gov.id });
  // walk there, then 60 s of work: three Engineers, of which two work, give 2 x 5 hp/s
  for (let i = 0; i < 400; i++) step(g);
  const h0 = gov.hp;
  assert.ok(h0 > 400, 'the repair started');
  for (let i = 0; i < 1200; i++) step(g);
  assert.ok(gov.hp - h0 <= 600 && gov.hp - h0 >= 560, `two Engineers repaired ${gov.hp - h0} hp in 60 s (expected about 600)`);
});

test('a structure a goal guards or targets is never salvaged (sim and Salvage button); a guard hub neither', () => {
  const g = createGame(battle([{ start: 0, pre: [['f_supply', { tag: 'guard' }], 'f_barracks'] }, { start: 1, pre: [['t_supply', { tag: 'target' }], 't_supply'] }],
    { goal: { k: 'destroy', guards: [{ seat: 0, hub: true }] } }));
  assert.equal(g.scenarioSkipped, 0);
  const dep = g.ents.find((e) => e.owner === 0 && e.t === 'f_supply'), myHub = hub(g, 0), tgt = g.ents.find((e) => e.tag === 'target');
  const bar = g.ents.find((e) => e.owner === 0 && e.t === 'f_barracks');
  assert.deepEqual([dep.tag, myHub.tag], ['guard', 'guard']);
  for (const b of [dep, myHub]) assert.equal(salvageBlock(g, 0, b), 'This battle needs it');
  assert.equal(salvageBlock(g, 1, tgt), 'This battle needs it', 'the enemy cannot salvage its own target either');
  assert.equal(salvageBlock(g, 0, bar), '');
  assert.equal(salvagePlan(g, 0, [dep, myHub]), null, 'no Salvage button for them');
  assert.deepEqual(salvagePlan(g, 0, [dep, bar]).ids, [bar.id]);
  applyCommand(g, 0, { t: 'salvage', ids: [dep.id, myHub.id] });
  applyCommand(g, 1, { t: 'salvage', ids: [tgt.id] });
  for (let i = 0; i < 200; i++) step(g);
  assert.equal(g.over, false);
  assert.deepEqual([dep.salv, myHub.salv, tgt.salv], [0, 0, 0]);
});

// ---------------------------------------------------------------- E8 scripted casts and form switches

/** seat 0's workers holding at [24, 5] (no reach: the casters live) and seat 1's tagged units (an Easy computer
 *  seat, which leaves tagged units to the script) */
const scripted = (enemy, cmds, ai = 'easy') => battle([
  { start: 0, units: [['f_worker', 3, { hold: true, at: [24, 5] }]] },
  { start: 1, units: enemy },
], { players: [P('forge', 0), P(enemy[0][0][0] === 'l' ? 'lumen' : 'thorn', 1, ai)], cmds });

test('scripted cast (E8): Easy\'s pre-placed casters apply their statuses (Rotsap, Shatter Tone), at the set tick', () => {
  for (const [type, ab, field] of [['t_grafter', 'rotsap', 'rotUntil'], ['l_cantor', 'shatter', 'searUntil']]) {
    const g = createGame(scripted([[type, 1, { tag: 'cast', hold: true, energy: 150, at: [28, 5] }]], [[40, { t: 'cast', tag: 'cast', ab }]]));
    assert.equal(g.scenarioSkipped, 0);
    assert.equal(g.script.length, 1);
    const c = g.ents.find((e) => e.t === type);
    let castAt = -1;
    for (let i = 0; i < 120; i++) {
      step(g);
      for (const ev of g.events) if (ev.k === 'cast' && ev.ab === ab && castAt < 0) castAt = g.tick;
    }
    assert.ok(castAt > 40, `${type} cast after its tick (${castAt})`);
    const hit = g.ents.filter((e) => e.owner === 0 && e.t === 'f_worker' && e[field] > 0);
    assert.ok(hit.length >= 1, `${type}: a worker got the status`);
    assert.ok(c.en < 150, 'it paid the energy');
    assert.deepEqual(c.orders.map((o) => o.k), ['hold'], 'and holds again');
  }
});

test('scripted cast: nothing in range or no energy, nothing happens; `every` repeats it; a malformed entry is skipped', () => {
  // out of range (16 tiles away)
  let g = createGame(scripted([['t_grafter', 1, { tag: 'g', hold: true, energy: 150, at: [40, 5] }]], [[20, { t: 'cast', tag: 'g', ab: 'rotsap' }]]));
  for (let i = 0; i < 80; i++) step(g);
  assert.equal(g.ents.find((e) => e.t === 't_grafter').en, 150);
  // no energy: refused quietly
  g = createGame(scripted([['t_grafter', 1, { tag: 'g', hold: true, energy: 0, at: [28, 5] }]], [[20, { t: 'cast', tag: 'g', ab: 'rotsap' }]]));
  for (let i = 0; i < 80; i++) step(g);
  assert.ok(!g.events.some((e) => e.k === 'err'));
  // every 100 ticks from tick 20: two casts by tick 160 with energy for two
  g = createGame(scripted([['t_grafter', 1, { tag: 'g', hold: true, energy: 150, at: [28, 5] }]], [[20, { t: 'cast', tag: 'g', ab: 'rotsap' }, 100]]));
  let casts = 0;
  for (let i = 0; i < 160; i++) { step(g); casts += g.events.filter((e) => e.k === 'cast').length; }
  assert.equal(casts, 2);
  const bad = createGame(scripted([['t_grafter', 1, { tag: 'g' }]], [[20, { t: 'cast', tag: 'g', ab: 'nope' }], [-1, { t: 'mode', tag: 'g', mode: 'deploy' }], [5, { t: 'mode', tag: 'g', mode: 'fly' }], [5, { t: 'cast', tag: 'g', ab: 'rotsap' }, 3], 'x']));
  assert.equal(bad.scenarioSkipped, 5);
  assert.equal(bad.script, null);
});

test('scripted cast: an enemy just out of range (centre distance squared = range squared + 1) never stops the next caster', () => {
  const run = (dx) => {
    const g = createGame(battle([
      { start: 0, units: [['f_rifle', 1, { hold: true, tag: 'w1', at: [20, 30] }], ['f_rifle', 1, { hold: true, tag: 'w2', at: [44, 30] }]] },
      { start: 1, units: [['t_grafter', 1, { tag: 'g', hold: true, energy: 150, at: [20, 30] }], ['t_grafter', 1, { tag: 'g', hold: true, energy: 150, at: [44, 30] }]] },
    ], { cmds: [[10, { t: 'cast', tag: 'g', ab: 'rotsap' }]] }));
    const [g1, g2] = g.ents.filter((e) => e.tag === 'g').sort((a, b) => a.id - b.id);
    const w1 = g.ents.find((e) => e.tag === 'w1'), w2 = g.ents.find((e) => e.tag === 'w2');
    // rotsap's range is 7 tiles: (dx, 7 tiles) with dx = 1 sits at range squared + 1
    g1.x = 20 * TILE + 128; g1.y = 22 * TILE + 128; w1.x = g1.x + dx; w1.y = g1.y + 7 * TILE;
    g2.x = 44 * TILE + 128; g2.y = 22 * TILE + 128; w2.x = g2.x; w2.y = g2.y + 3 * TILE;
    for (let i = 0; i < 11; i++) step(g);
    return [g1, g2].map((e) => e.orders.map((o) => o.k).join(','));
  };
  for (const dx of [0, 1, 2]) {
    const [a, b] = run(dx);
    assert.equal(b, 'cast,hold', `dx ${dx}: the second Grafter casts`);
    assert.equal(a, dx === 0 ? 'cast,hold' : 'hold', `dx ${dx}: the first only at the range itself`);
  }
});

test('scripted cast: only enemy-facing abilities, and only at units the ability affects (no Shed Thorns for a flyer)', () => {
  const bad = createGame(scripted([['t_grafter', 1, { tag: 'g' }]], [[20, { t: 'cast', tag: 'g', ab: 'brace' }], [20, { t: 'cast', tag: 'g', ab: 'mode' }], [20, { t: 'cast', tag: 'g', ab: 'weld' }], [20, { t: 'cast', tag: 'g', ab: 'broadside' }]]));
  assert.equal(bad.scenarioSkipped, 3, 'Brace, the form switch and Weld are refused; Broadside is accepted');
  assert.equal(bad.script.length, 1);
  const maw = (enemy) => {
    const g = createGame(battle([{ start: 0, units: [[enemy, 2, { hold: true, at: [28, 6] }]] }, { start: 1, units: [['t_rootmaw', 1, { tag: 'maw', hold: true, at: [28, 5] }]] }],
      { players: [P('forge', 0), P('thorn', 1, 'easy')], cmds: [[10, { t: 'cast', tag: 'maw', ab: 'shed' }]] }));
    let n = 0;
    for (let i = 0; i < 40; i++) { step(g); n += g.events.filter((e) => e.k === 'cast' && e.ab === 'shed').length; }
    return n;
  };
  assert.equal(maw('f_hawk'), 0, 'only flyers near: no Shed Thorns');
  assert.equal(maw('f_rifle'), 1);
});

test('scripted form switch (E8): a Heliostat unfolds at its tick and folds again', () => {
  const g = createGame(scripted([['l_helio', 1, { tag: 'helio', hold: true, at: [40, 5] }]], [[40, { t: 'mode', tag: 'helio', mode: 'deploy' }], [300, { t: 'mode', tag: 'helio', mode: 'pack' }]]));
  assert.equal(g.scenarioSkipped, 0);
  const h = g.ents.find((e) => e.tag === 'helio');
  for (let i = 0; i < 39; i++) step(g);
  assert.equal(h.t, 'l_helio');
  for (let i = 0; i < 130; i++) step(g);
  assert.equal(h.t, 'l_helio_d', 'unfolded');
  assert.equal(h.tag, 'helio', 'the tag survives the switch');
  for (let i = 0; i < 200; i++) step(g);
  assert.equal(h.t, 'l_helio', 'folded again');
});

test('noAutoCast (E6): the seat\'s automatic powers (Shed Thorns) stay off; auras and heals are not touched', () => {
  const run = (off) => {
    const g = createGame(battle([
      { start: 0, units: [['f_rifle', 6, { hold: true, at: [26, 5] }]] },
      { start: 1, units: [['t_rootmaw', 1, { hold: true, at: [26, 5] }]], noAutoCast: off },
    ]));
    assert.equal(g.scenarioSkipped, 0);
    assert.equal(g.players[1].noAutoCast, off);
    let n = 0;
    for (let i = 0; i < 200; i++) { step(g); n += g.events.filter((e) => e.k === 'cast' && e.ab === 'shed').length; }
    return n;
  };
  assert.ok(run(false) >= 1, 'Shed Thorns fires by itself');
  assert.equal(run(true), 0, 'not with the switch');
});

// ---------------------------------------------------------------- E9 the computer respects rosters

test('the computer never trains, builds or researches outside its seat\'s roster in a 20-minute game (E9)', () => {
  const rosters = [['f_fitter', 'f_outrig', 'f_barrels'], ['t_grafter']];
  const g = createGame({ seed: 3, map: 'duel', tech: 'deep', players: [P('forge', 0, 'hard'), P('thorn', 1, 'normal')], scenario: { seats: [{ start: 0, roster: rosters[0] }, { start: 1, roster: rosters[1] }] } });
  assert.equal(g.scenarioSkipped, 0);
  const mobile = (t) => (TYPES[t].trainable === false ? Object.values(TYPES).find((M) => M.mode && M.mode.to === t && M.trainable !== false).id : t);
  const seen = new Set();
  for (let i = 0; i < 24000 && !g.over; i++) {
    step(g);
    if (i % 100) continue;
    for (const e of g.ents) {
      if (e.dead || e.owner < 0) continue;
      const r = rosters[e.owner];
      const T = TYPES[e.t];
      if (T.deep) { assert.ok(r.includes(mobile(e.t)), `seat ${e.owner} has a ${e.t} at ${g.tick}`); seen.add(mobile(e.t)); }
      for (const q of e.queue || []) assert.ok(!TYPES[q].deep || r.includes(q), `seat ${e.owner} queued ${q}`);
      if (e.res) assert.ok(!e.res.deep || r.includes(e.res), `seat ${e.owner} researches ${e.res}`);
    }
    for (const pl of g.players) for (const k of Object.keys(pl.busy)) assert.ok(rosters[pl.seat].includes(k) || !k.match(/^(w3|a3|[ftl]_)/), `seat ${pl.seat} researches ${k}`);
  }
  for (const pl of g.players) for (const [k, v] of Object.entries(pl.up)) if (v && k !== 'w' && k !== 'a') assert.ok(rosters[pl.seat].includes(k), `seat ${pl.seat} researched ${k}`);
  assert.ok(g.players.every((pl) => pl.up.w <= 2 && pl.up.a <= 2), 'Weapons and Armor III are not on either roster');
  assert.ok(seen.size >= 1, `some allowed Deep Tier unit was used (${[...seen]})`);
});

// ---------------------------------------------------------------- E10 the stand-in's siege profile

test('siegeWait (E10): the first attack waits for the siege units (computer-only key, 0 everywhere else)', async () => {
  const { newAi } = await import('../src/sim/ai.js');
  for (const lv of ['easy', 'normal', 'hard']) assert.equal(newAi(lv, 1, 0).lv.siegeWait, 0);
  assert.equal(newAi('normal', 1, 0, { siegeWait: 3 }).lv.siegeWait, 3);
  assert.equal(newAi('normal', 1, 0, { siegeWait: 99 }).lv.siegeWait, 8);
  const play = (tune) => {
    const g = createGame({ seed: 2, map: 'duel', tech: 'deep', players: [P('forge', 0, 'normal'), P('thorn', 1, 'normal')], scenario: { seats: [{ start: 0, aiTune: tune }, { start: 1 }] } });
    let first = -1;
    for (let i = 0; i < 16000 && !g.over && first < 0; i++) { step(g); if (g.players[0].ai.mem.waves > 0) first = g.tick; }
    const breakers = g.ents.filter((e) => e.owner === 0 && e.t === 'f_breaker').length;
    return { first, breakers };
  };
  const base = play(null), wait = play({ siegeWait: 2 });
  assert.ok(base.first > 0);
  assert.ok(wait.first < 0 || wait.first > base.first, `waits (${base.first} -> ${wait.first})`);
  if (wait.first > 0 && wait.first < 18000) assert.ok(wait.breakers >= 2, 'it attacked with its Breakers');
});

// ---------------------------------------------------------------- setup helpers (campaign side of E3)

test('setup.reduce and unitEntries: entries merge per type and options, tagged entries never merge or split', () => {
  const mods = [
    { seat: 1, units: [['f_rifle', 4], ['f_rifle', 2, 'hold'], ['f_fitter', 1, { tag: 'pair', energy: 150 }]] },
    { seat: 1, units: [['f_rifle', 3], ['f_rifle', 1, 'hold'], ['f_fitter', 1, { tag: 'pair', energy: 150 }], ['f_walker', 2, { hp: 60, hold: true }], ['f_walker', 1, { hold: true, hp: 60 }], ['f_walker', 1, { hp: 70 }]] },
    { seat: 1, up: { w: 2, a: 1 } }, { seat: 1, up: { w: 2, a: 3 } },
    { seat: 0, units: [['f_rifle', 9]] },
  ];
  const k = reduce(mods, 1);
  assert.deepEqual(k.units, [
    ['f_rifle', 7], ['f_rifle', 3, 'hold'], ['f_fitter', 1, { tag: 'pair', energy: 150 }],
    ['f_fitter', 1, { tag: 'pair', energy: 150 }], ['f_walker', 3, { hp: 60, hold: true }], ['f_walker', 1, { hp: 70 }],
  ]);
  assert.deepEqual(k.up, { w: 2, a: 2 }, 'Chapter 1 caps at II');
  assert.deepEqual(reduce(mods, 1, 3).up, { w: 3, a: 3 }, 'a Deep Tier seat may have III');
  // the options objects are copies
  mods[0].units[2][2].energy = 1;
  assert.equal(k.units[2][2].energy, 150);
  assert.deepEqual(unitEntries([['f_rifle', 70, 'hold'], ['f_dock', 40, { tag: 'patience' }], ['f_walker', 33, { hp: 50 }]]), [
    ['f_rifle', 32, 'hold'], ['f_rifle', 32, 'hold'], ['f_rifle', 6, 'hold'], ['f_dock', 40, { tag: 'patience' }],
    ['f_walker', 32, { hp: 50 }], ['f_walker', 1, { hp: 50 }],
  ]);
});

test('seatKit, cardSide and supplyRule pass a level cap through (Chapter 2: III); the default stays II', () => {
  const mods = [{ seat: 0, workers: 8, up: { w: 2, a: 1 } }, { seat: 0, up: { w: 2, a: 3 }, units: [['f_rifle', 40]] }];
  assert.deepEqual(seatKit(mods, 0, 0, false, false).up, { w: 2, a: 2 });
  assert.deepEqual(seatKit(mods, 0, 0, false, false, 3).up, { w: 3, a: 3 });
  assert.deepEqual(cardSide(mods, 0).up, { w: 2, a: 2 });
  assert.deepEqual(cardSide(mods, 0, 3).up, { w: 3, a: 3 });
  const a = mods.map((m) => ({ ...m })), b = mods.map((m) => ({ ...m }));
  supplyRule(a, 0, 'forge');
  supplyRule(b, 0, 'forge', 3);
  assert.deepEqual(a, b, 'the cap does not change the supply rule');
});

test('a tagged unit entry above 32 is clamped and the rest counted; energy is checked against the seat\'s researched maximum', () => {
  const g = createGame(battle([{ start: 0, units: [['f_rifle', 35, { tag: 'many' }]] }, { start: 1 }]));
  assert.equal(g.ents.filter((e) => e.tag === 'many').length, 32);
  assert.equal(g.scenarioSkipped, 3);
  const L = [P('lumen', 0), P('thorn', 1)];
  const ok = createGame(battle([{ start: 0, res: ['l_chorus'], units: [['l_cantor', 1, { energy: 200 }]] }, { start: 1 }], { players: L }));
  assert.equal(ok.scenarioSkipped, 0);
  assert.equal(ok.ents.find((e) => e.t === 'l_cantor').en, 200);
  const no = createGame(battle([{ start: 0, units: [['l_cantor', 1, { energy: 200 }]] }, { start: 1 }], { players: L }));
  assert.equal(no.scenarioSkipped, 1, 'without Deep Chorus the most is 150');
});

// ---------------------------------------------------------------- resume

test('a battle with a goal, tags and a script resumes to the same hash and the same tagged hp', async () => {
  const setup = {
    seed: 77, map: 'duel', tech: 'deep',
    players: [P('forge', 0), P('thorn', 1, 'easy')],
    scenario: {
      seats: [{ start: 0, units: [['f_walker', 3, { hold: true, at: [24, 5], tag: 'squad' }]], pre: [['f_supply', { tag: 'guard' }]] },
        { start: 1, units: [['t_grafter', 1, { tag: 'g', hold: true, energy: 150, at: [28, 5] }]], pre: [['t_supply', { tag: 'target' }]] }],
      goal: { k: 'destroy', targets: [{ seat: 1, hub: true }] },
      cmds: [[40, { t: 'cast', tag: 'g', ab: 'rotsap' }, 400]],
    },
  };
  const s = new LocalSession(setup, 0);
  assert.equal(s.game.scenarioSkipped, 0);
  for (let i = 0; i < 700; i++) {
    if (i === 100) s.send({ t: 'attack', ids: s.game.ents.filter((e) => e.tag === 'squad').map((e) => e.id), x: 28 * TILE, y: 5 * TILE });
    if (i === 200) s.system({ t: 'grant', seat: 0, ore: 100 });
    s.tick();
  }
  const rep = JSON.parse(JSON.stringify(s.snapshot({ kind: 'test' })));
  const r = await LocalSession.resume(rep, () => {}, { slice: 0 });
  assert.ok(r.ok, r.reason);
  assert.equal(hashGame(r.session.game), hashGame(s.game));
  assert.deepEqual(taggedHp(r.session.game), taggedHp(s.game));
  assert.deepEqual(r.session.game.goal, s.game.goal);
  for (const x of [s, r.session]) for (let i = 0; i < 500; i++) x.tick();
  assert.equal(hashGame(r.session.game), hashGame(s.game));
});

// ---------------------------------------------------------------- the computer and tagged units, the result payload

test('a unit the script names is left to it by the computer (a held pinnacle still counts toward its limit); other tagged units are its own', async () => {
  const { _aiTest } = await import('../src/sim/ai.js');
  const g = createGame(battle([{ start: 0 }, { start: 1, units: [['t_rootmaw', 1, { tag: 'mawkeeper', at: [40, 40] }], ['t_rootmaw', 1], ['t_grafter', 2, { tag: 'g' }], ['t_skitter', 3, { tag: 'pack' }]] }],
    { players: [P('forge', 0), P('thorn', 1, 'hard')], cmds: [[20, { t: 'cast', tag: 'g', ab: 'rotsap' }, 40], [20, { t: 'cast', tag: 'mawkeeper', ab: 'shed' }]] }));
  assert.equal(g.scenarioSkipped, 0);
  const S = _aiTest.scan(g, 1);
  assert.equal(S.army.filter((e) => e.tag === 'g' || e.tag === 'mawkeeper').length, 0, 'no script-held unit in the computer\'s army');
  assert.equal(S.army.filter((e) => e.t === 't_skitter').length, 3, 'a tag no script names is an ordinary unit');
  assert.equal(S.army.filter((e) => e.t === 't_rootmaw').length, 1, 'the untagged Rootmaw is the computer\'s');
  assert.equal(S.lim.t_rootmaw, 2, 'the Mawkeeper counts toward the limit of 2 too');
  assert.match(trainBlock(g, 1, 't_rootmaw'), /^Limit/);
});

test('the campaignsim2 stand-in: a Normal Forge seat takes a `patience`-tagged Dockbarge out with its attack', () => {
  // the same battle with and without the tag: the Dockbarge moves exactly alike, and it goes out with the first attack
  const trail = (opt) => {
    const g = createGame({ seed: 3, map: 'duel', tech: 'deep', players: [P('forge', 0, 'normal'), P('thorn', 1, 'easy')],
      scenario: { seats: [{ start: 0, ore: 1500, flux: 600, units: [['f_dock', 1, opt], ['f_rifle', 12], ['f_walker', 3]] }, { start: 1 }] } });
    assert.equal(g.scenarioSkipped, 0);
    const d = g.ents.find((e) => e.t === 'f_dock');
    const out = [];
    for (let i = 0; i < 20 * 60 * 6 && !g.over; i++) { step(g); if (i % 100 === 0) out.push(d.dead ? -1 : Math.floor(d.x / TILE) * 1000 + Math.floor(d.y / TILE)); }
    return out;
  };
  const tagged = trail({ tag: 'patience', hp: 80 });
  assert.deepEqual(tagged, trail({ hp: 80 }));
  const far = Math.max(...tagged.map((v) => Math.abs(Math.floor(v / 1000) - Math.floor(tagged[0] / 1000)) + Math.abs((v % 1000) - (tagged[0] % 1000))));
  assert.ok(far >= 20, `Patience went out with the army (${far} tiles)`);
});

test('resultOf carries a Chapter 2 battle\'s tagged hp, goal state and the enemy mechanics met; nothing extra otherwise', async () => {
  const { resultOf } = await import('../src/client/campaign-flow.js');
  const { eventTags } = await import('../src/sim/goal.js');
  const g = createGame(scripted([['t_grafter', 1, { tag: 'cast', hold: true, energy: 150, at: [28, 5] }]], [[40, { t: 'cast', tag: 'cast', ab: 'rotsap' }]]));
  const seen = new Set();
  for (let i = 0; i < 200; i++) { step(g); eventTags(g, g.events, 0, seen); }
  const r = resultOf(g, 0, { seen });
  assert.deepEqual(Object.keys(r), ['won', 'ticks', 'eliminated', 'withdrawn', 'keep', 'tagged', 'seen']);
  assert.deepEqual(r.tagged, taggedHp(g));
  assert.equal(r.tagged.cast.n, 1);
  assert.deepEqual(r.seen, ['rotted']);
  const s = createGame(battle([{ start: 0, pre: [['f_supply', { tag: 'guard' }]] }, { start: 1 }], { goal: { k: 'survive', sec: 5 } }));
  for (let i = 0; i < 120; i++) step(s);
  const w = resultOf(s, 0);
  assert.equal(w.won, true);
  assert.deepEqual(w.goal, { k: 'survive', team: 0, at: 100, left: 0, targets: 0, targetsLeft: 0, guards: 1, guardsLeft: 1, done: 'won' });
  assert.equal(w.tagged.guard.alive, 1);
  // a game without goals or tags (every Chapter 1 battle) gives exactly the fields it always gave
  const c = createGame({ seed: 5, map: 'duel', players: [P('forge', 0), P('thorn', 1)], scenario: { seats: [{ start: 0, units: [['f_rifle', 2, 'hold']] }, { start: 1 }] } });
  step(c);
  assert.deepEqual(Object.keys(resultOf(c, 0)), ['won', 'ticks', 'eliminated', 'withdrawn', 'keep']);
});
