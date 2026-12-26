// Lie low and detection (docs/AUTOMATION.md 4.2-4.5, milestone H1; src/sim/veil.js): who can hide, hiding after 5 s
// on Hold, every reveal (move, fire, cast, hit, splash), the four detection layers of every faction, seen bits per
// team, every targeting site (canHit, towers, acquire, attack and smart validation, patrol, the computer's and the
// governors' scans), determinism and resume, and the computer's answer to an ambush.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyCommand, step, hashGame, _test, TYPES, FACTIONS } from '../src/sim/game.js';
import { ABILITIES } from '../src/sim/data.js';
import { LIE, VEIL, lieType, hiddenFrom, hiddenTo, seenBy, lyingLow, detectReach, auraOf, teamBits, veilEver } from '../src/sim/veil.js';
import { _aiTest, newAi, think } from '../src/sim/ai.js';
import { _govTest, seenRefresh } from '../src/sim/gov.js';
import { _autoTest } from '../src/sim/auto.js';
import { anchorThreats } from '../src/sim/abilities.js';
import { pulseDots } from '../src/sim/game.js';
import { TILE, TPS, sec, tiles } from '../src/sim/math.js';
import { LocalSession } from '../src/client/session.js';
import { unit, building, arena, run, clearUnits } from './sim-helpers.js';

const HALFT = TILE / 2;
const at = (n) => n * TILE + HALFT;
const cmd = (g, seat, c, src) => applyCommand(g, seat, c, src);
const HIDE = VEIL.still + VEIL.every + 1; // ticks on Hold until hidden, at most

function lab(factions = ['forge', 'thorn'], { tech = 'deep', teams = null, seed = 5 } = {}) {
  const g = createGame({ seed, map: 'winds', players: factions.map((faction, i) => ({ name: `P${i}`, faction, team: teams ? teams[i] : i })), tech });
  g.rethrow = true;
  for (let s = 0; s < g.players.length; s++) clearUnits(g, s);
  const a = arena(g, 26, 16);
  return { g, X: a.tx + 2, Y: a.ty + 8 };
}
/** a unit of seat 0 lying low at (x, y); muzzled: it never fires (a test write), so nothing it sees reveals it */
function hider(g, t, x, y, { seat = 0, muzzled = false } = {}) {
  const e = unit(g, t, seat, x, y);
  cmd(g, seat, { t: 'hold', ids: [e.id] });
  if (muzzled) e.cd = 1e9;
  run(g, HIDE);
  return e;
}

// ---------------------------------------------------------------- who

test('who can lie low (4.2): ranged ground units of 2 supply or less, not workers; the three casters carry a detector aura of 8 tiles', () => {
  assert.deepEqual([...LIE].sort(), ['f_fitter', 'f_gren', 'f_rifle', 'l_cantor', 'l_lancer', 't_burr', 't_spitter']);
  for (const t of ['f_worker', 'f_walker', 'f_hawk', 'f_breaker', 'f_outrig', 't_skitter', 't_wasp', 't_grafter', 't_sower', 'l_warden', 'l_strider', 'l_helio', 'l_carillon', 'l_lode']) assert.ok(!lieType(TYPES[t]), t);
  // every faction has at least two hiders and its support caster detects
  for (const f of Object.keys(FACTIONS)) assert.ok([...LIE].filter((t) => TYPES[t].faction === f).length >= 2, f);
  assert.deepEqual(['f_fitter', 't_grafter', 'l_cantor'].map((t) => auraOf(t)), [8, 8, 8]);
  assert.deepEqual(['lamp', 'fronds', 'pitch'].map((a) => [ABILITIES[a].name, ABILITIES[a].kind, ABILITIES[a].range]), [['Survey Lamp', 'passive', tiles(8)], ['Scent Fronds', 'passive', tiles(8)], ['True Pitch', 'passive', tiles(8)]]);
  assert.equal(auraOf('f_rifle'), 0);
});

test('detection reach (4.3): contact 3 tiles for anything, a finished main building 8, a finished tower 9, the caster 8; a site detects by contact', () => {
  const { g, X, Y } = lab(['forge', 'lumen']);
  for (const f of Object.keys(FACTIONS)) {
    const F = FACTIONS[f];
    assert.equal(detectReach({ t: F.hub, done: true }), 8, f);
    assert.equal(detectReach({ t: F.tower, done: true }), 9, f);
    assert.equal(detectReach({ t: F.tower, done: false }), 3, `${f} tower site`);
    assert.equal(detectReach({ t: F.worker }), 3, f);
    assert.equal(detectReach({ t: F.supply, done: true }), 3, f);
  }
  void g; void X; void Y;
});

// ---------------------------------------------------------------- hiding

test('a Rifleman on Hold hides after 5 s quiet; the sim refuses it as a target to an enemy that does not detect it', () => {
  const { g, X, Y } = lab();
  const r = unit(g, 'f_rifle', 0, X, Y);
  cmd(g, 0, { t: 'hold', ids: [r.id] });
  assert.ok(r.stillSince > 0 && !r.veil);
  run(g, VEIL.still - 1);
  assert.ok(!r.veil, 'not before 5 s');
  run(g, VEIL.every + 2);
  assert.ok(r.veil > 0 && lyingLow(r), 'hidden');
  assert.ok(hiddenFrom(r, 1) && !seenBy(g, r, 1) && seenBy(g, r, 0) && seenBy(g, r, -1), 'hidden from the enemy only');
  // an enemy Spitter at 4.5 tiles (beyond contact) never acquires it; the hidden Rifleman (5 tiles) shoots first
  const s = unit(g, 't_spitter', 1, X + 7, Y);
  cmd(g, 1, { t: 'hold', ids: [s.id] }, 'ai'); // the computer's Hold never hides
  run(g, 4);
  assert.equal(s.target, 0, 'no target for the enemy');
  assert.equal(s.stillSince, 0, "a computer's Hold starts nothing");
});

test('never in Classic, never for a unit that cannot lie low, never from a computer, caretaker or Hold given while a computer covers the seat', () => {
  for (const tech of ['classic', 'deep']) {
    const { g, X, Y } = lab(['forge', 'thorn'], { tech });
    const r = unit(g, 'f_rifle', 0, X, Y), w = unit(g, 'f_walker', 0, X, Y + 3), a = unit(g, 'f_rifle', 0, X, Y + 6);
    cmd(g, 0, { t: 'hold', ids: [r.id, w.id] });
    cmd(g, 0, { t: 'hold', ids: [a.id] }, 'ai');
    run(g, HIDE);
    assert.equal(!!r.veil, tech === 'deep', tech);
    assert.ok(!w.veil && !w.stillSince && !a.veil && !a.stillSince, tech);
    if (tech === 'deep') {
      // a computer takes the seat over: hiding ends at once
      cmd(g, -1, { t: 'ai', seat: 0, level: 'normal', hold: true });
      run(g, 1);
      assert.ok(!r.veil && !r.stillSince);
    }
  }
});

test('a Classic game with Hold orders hashes exactly as if the hiding rules did not exist (no field is ever set)', () => {
  const { g, X, Y } = lab(['forge', 'thorn'], { tech: 'classic' });
  const r = unit(g, 'f_rifle', 0, X, Y);
  cmd(g, 0, { t: 'hold', ids: [r.id] });
  run(g, 300);
  for (const e of g.ents) assert.deepEqual([e.veil, e.stillSince, e.seen, e.unveilUntil], [0, 0, 0, 0]);
});

test('reveals (4.2): moving ends it at once; firing reveals for 5 s and it hides again on Hold; Hold pressed again keeps it hidden', () => {
  const { g, X, Y } = lab();
  const r = hider(g, 'f_rifle', X, Y);
  assert.ok(r.veil);
  const v0 = r.veil;
  cmd(g, 0, { t: 'hold', ids: [r.id] });
  run(g, 1);
  assert.equal(r.veil, v0, 'a second Hold keeps the state');
  // an enemy walks into its reach (not into contact): it fires and is revealed
  const s = unit(g, 't_spitter', 1, X + 9, Y);
  cmd(g, 1, { t: 'move', ids: [s.id], x: at(X + 5), y: at(Y) });
  const n = run(g, 200, () => r.veil === 0);
  assert.ok(n < 200 && r.veil === 0, 'revealed');
  assert.ok(r.unveilUntil > g.tick, 'out of hiding (the reveal ring, the ambush check)');
  assert.ok(!hiddenFrom(r, 1));
  _test.kill(g, s, 0);
  run(g, HIDE + 2);
  assert.ok(r.veil > 0, 'hides again after 5 quiet seconds');
  cmd(g, 0, { t: 'move', ids: [r.id], x: at(X), y: at(Y + 3) });
  run(g, 1);
  assert.deepEqual([r.veil, r.stillSince, r.seen], [0, 0, 0], 'moving ends tracking');
});

test('a hit reveals at once (lazily through lastHit), also splash from a shot at a neighbour; splash still hits a hidden unit', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const r = hider(g, 'f_rifle', X, Y);
  assert.ok(r.veil);
  // an enemy Grenadier shoots a visible Walker beside the hidden Rifleman: the splash hits the Rifleman
  const wk = unit(g, 'f_walker', 0, X, Y, 0, TILE / 2);
  const gr = unit(g, 'f_gren', 1, X + 6, Y);
  const hp0 = r.hp;
  cmd(g, 1, { t: 'attack', ids: [gr.id], target: wk.id });
  run(g, 60, () => r.hp < hp0);
  assert.ok(r.hp < hp0, 'splash reached the hidden unit');
  assert.ok(!hiddenFrom(r, 1), 'revealed by the hit at once');
  run(g, VEIL.every);
  assert.equal(r.veil, 0, 'the next scan clears it');
});

test('a cast queued in front of Hold reveals the caster while it runs, then it hides again on Hold', () => {
  const { g, X, Y } = lab(['forge', 'thorn']);
  const f = hider(g, 'f_fitter', X, Y);
  assert.ok(f.veil);
  f.en = 150;
  cmd(g, 0, { t: 'cast', ids: [f.id], ab: 'brace', x: at(X + 1), y: at(Y), q: true });
  run(g, 2);
  assert.equal(f.veil, 0);
  assert.ok(f.stillSince > 0, 'still tracked behind the cast');
  run(g, HIDE + sec(1));
  assert.ok(f.veil > 0 && f.orders[0].k === 'hold');
});

// ---------------------------------------------------------------- detection

test('contact (3 tiles), main building (8), tower (9) and caster aura (8) detect, for every faction; the seen bits are per seat and the team shares them', () => {
  for (const f of Object.keys(FACTIONS)) {
    const { g, X, Y } = lab(['forge', f, 'lumen'], { teams: [0, 1, 1] });
    const r = hider(g, 'f_rifle', X, Y, { muzzled: true });
    assert.equal(r.seen, 0, f);
    // a structure's centre tile dx tiles east of the hider (2x2: top-left dx - 1; the 4x4 main building: dx - 2, one
    // tile lower: 64 + 1 is still inside the 8-tile circle)
    const near = (t, dx, done = true) => (TYPES[t].kind === 'building' ? building(g, t, 1, X + dx - TYPES[t].size[0] / 2, Y - 1, done) : unit(g, t, 1, X + dx, Y));
    const check = (o, want, why) => { run(g, VEIL.every + 1); assert.equal(r.seen === teamBits(g, 1), want, `${f}: ${why}`); assert.equal(hiddenFrom(r, 2), !want, `${f}: the ally (seat 2) shares it`); _test.kill(g, o, -1); run(g, VEIL.every + 1); };
    // contact: a worker at 3 tiles, not at 4
    check(near(FACTIONS[f].worker, 3), true, 'contact 3');
    check(near(FACTIONS[f].worker, 4), false, 'contact not 4');
    // a finished tower at 9 tiles (its centre, the tile circle), a site at that distance does not
    check(near(FACTIONS[f].tower, 9), true, 'tower 9');
    check(near(FACTIONS[f].tower, 9, false), false, 'a tower site');
    check(near(FACTIONS[f].hub, 8), true, 'main building 8');
    const caster = { forge: 'f_fitter', thorn: 't_grafter', lumen: 'l_cantor' }[f];
    check(near(caster, 8), true, 'caster 8');
    check(near(caster, 10), false, 'caster not 10');
    assert.equal(r.seen & 1, 0, "never the owner's own bit");
  }
});

test('a detected hidden unit is a target for the detecting team, not for a third team', () => {
  const { g, X, Y } = lab(['forge', 'thorn', 'lumen']);
  const r = hider(g, 'f_rifle', X, Y, { muzzled: true });
  building(g, 't_spine', 1, X + 8, Y - 1); // centre tile 9 east
  run(g, VEIL.every + 1);
  assert.ok(!hiddenFrom(r, 1) && hiddenFrom(r, 2));
});

// ---------------------------------------------------------------- targeting sites

test('every targeting site refuses an undetected hidden unit: towers, acquire (idle, attack-move, hold), attack orders, attack and smart commands, patrol', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const r = hider(g, 'f_rifle', X, Y, { muzzled: true });
  r.hp = 1000; // survives everything below
  // a tower always detects what it can reach (9 tiles against 7), so the tower's own check matters until the hidden
  // unit's next scan: a turret built 5 tiles away holds fire until then, and fires once the scan sets its team's bit
  const tw = building(g, 'f_turret', 1, X + 4, Y - 1);
  while ((g.tick + r.id) % VEIL.every !== 0) step(g);
  step(g); // the scan's own tick: the structures fire before the units' step
  assert.equal(r.hp, 1000, 'the tower held fire while it did not detect it');
  run(g, 12);
  assert.ok(r.hp < 1000, 'detected: the tower fires');
  _test.kill(g, tw, -1);
  r.hp = 1000;
  run(g, 2 * VEIL.every + VEIL.still + 2); // hit: quiet again, then hidden again
  assert.ok(r.veil && r.seen === 0, 'hidden again, undetected');
  // units within their reach of it but beyond contact (4 tiles or more): idle, attack-move, hold, patrol
  const idle = unit(g, 'f_rifle', 1, X + 4, Y + 1);
  const am = unit(g, 'f_walker', 1, X + 5, Y - 2);
  const hold = unit(g, 'f_rifle', 1, X + 4, Y - 1);
  const pat = unit(g, 'f_rifle', 1, X + 4, Y + 2);
  cmd(g, 1, { t: 'attack', ids: [am.id], x: at(X + 5), y: at(Y - 2) });
  cmd(g, 1, { t: 'hold', ids: [hold.id] });
  cmd(g, 1, { t: 'patrol', ids: [pat.id], x: at(X + 4), y: at(Y + 3) });
  // the commands: attack naming it is refused, smart naming it is a move to the ground under it
  cmd(g, 1, { t: 'attack', ids: [idle.id], target: r.id });
  assert.ok(!idle.orders.length, 'attack command refused');
  cmd(g, 1, { t: 'smart', ids: [idle.id], target: r.id, x: at(X + 4), y: at(Y + 1) });
  assert.equal(idle.orders[0].k, 'move', 'smart on it: a move');
  idle.orders.length = 0;
  for (let i = 0; i < 40; i++) {
    step(g);
    r.cd = 1e9;
    for (const e of [idle, am, hold, pat]) {
      assert.notEqual(e.target, r.id, `tick ${i}: ${e.t} took it`);
      assert.ok(!e.orders.some((o) => o.k === 'attack' && o.target === r.id), `tick ${i}: ${e.t} attacks it`);
    }
  }
  assert.equal(r.hp, 1000, 'nobody shot it');
  // an attack order given while it was detected ends once it hides from that team (the attack order's canHit)
  r.seen = teamBits(g, 1);
  cmd(g, 1, { t: 'attack', ids: [idle.id], target: r.id });
  assert.equal(idle.orders[0].k, 'attack');
  r.seen = 0;
  step(g);
  assert.ok(!idle.orders.length || idle.orders[0].k !== 'attack', 'dropped');
});

test('an attack order whose target lies low ends; a Heliostat does not fold and unfold for it (engine review H1 1)', () => {
  const { g, X, Y } = lab(['forge', 'lumen']);
  const r = unit(g, 'f_rifle', 0, X, Y);
  r.cd = 1e9;
  const h = unit(g, 'l_helio', 1, X + 22, Y);
  cmd(g, 0, { t: 'hold', ids: [r.id] });
  cmd(g, 1, { t: 'attack', ids: [h.id], target: r.id }); // given while it is still seen
  let switches = 0, last = h.t;
  for (let i = 0; i < 40 * TPS; i++) { step(g); if (h.t !== last) { switches++; last = h.t; } }
  assert.ok(hiddenFrom(r, 1), 'hidden from the Heliostat');
  assert.ok(switches <= 2, `form switches: ${switches}`);
  assert.ok(!h.orders.some((o) => o.k === 'attack'), 'the attack order ended');
  assert.equal(r.hp, TYPES.f_rifle.hp, 'never hit');
  // an unfolded Heliostat with an attack on a hidden unit its team detected, once the detection is gone: the order
  // is dropped where it stands, never a pack
  const { g: g2, X: X2, Y: Y2 } = lab(['forge', 'lumen']);
  const r2 = hider(g2, 'f_rifle', X2, Y2, { muzzled: true });
  const d = unit(g2, 'l_helio_d', 1, X2 + 8, Y2);
  r2.seen = teamBits(g2, 1);
  cmd(g2, 1, { t: 'attack', ids: [d.id], target: r2.id });
  assert.equal(d.orders[0].k, 'attack');
  r2.seen = 0; d.cd = 1e9;
  step(g2);
  assert.ok(!d.orders.length, 'dropped');
  run(g2, 4 * TPS);
  assert.equal(d.t, 'l_helio_d', 'stays unfolded');
});

test('own and allied units lying low stay targets of your own commands (smart rally); an enemy lying low is no rally target (engine review H1 2, 3)', () => {
  // seats 0 and 2 allied, seat 1 the enemy
  const { g, X, Y } = lab(['forge', 'forge', 'forge'], { teams: [0, 1, 0] });
  const b = building(g, 'f_barracks', 0, X + 10, Y - 4);
  const own = hider(g, 'f_rifle', X, Y, { muzzled: true });
  const ally = hider(g, 'f_rifle', X, Y + 2, { seat: 2, muzzled: true });
  assert.ok(own.veil && ally.veil);
  assert.ok(!hiddenTo(g, own, 0) && !hiddenTo(g, ally, 0) && hiddenTo(g, own, 1), 'hiddenTo: enemies only');
  cmd(g, 0, { t: 'smart', ids: [b.id], x: own.x, y: own.y, target: own.id });
  assert.equal(b.rally.target, own.id, 'smart onto an own unit lying low: the rally follows it');
  cmd(g, 0, { t: 'rally', ids: [b.id], x: ally.x, y: ally.y, target: ally.id });
  assert.equal(b.rally.target, ally.id, 'rally onto an allied unit lying low');
  // the enemy's Barracks: a rally (or smart) naming the hidden unit is taken as a spot on the ground
  const eb = building(g, 'f_barracks', 1, X + 14, Y + 4);
  cmd(g, 1, { t: 'rally', ids: [eb.id], x: at(X + 3), y: at(Y + 6), target: own.id });
  assert.deepEqual([eb.rally.target, eb.rally.x, eb.rally.y], [0, at(X + 3), at(Y + 6)], 'rally: no hidden enemy target');
  cmd(g, 1, { t: 'smart', ids: [eb.id], x: at(X + 3), y: at(Y + 6), target: own.id });
  assert.equal(eb.rally.target, 0, 'smart: no hidden enemy target');
  // a rally set onto the enemy while it was seen: new units walk to the rally spot, not to where it hides
  own.seen = teamBits(g, 1);
  cmd(g, 1, { t: 'rally', ids: [eb.id], x: at(X + 3), y: at(Y + 6), target: own.id });
  assert.equal(eb.rally.target, own.id);
  own.seen = 0;
  g.players[1].ore = 1000;
  cmd(g, 1, { t: 'train', ids: [eb.id], type: 'f_rifle' });
  const u = run(g, 60 * TPS, () => g.ents.some((e) => e.owner === 1 && e.t === 'f_rifle' && !e.dead)) && g.ents.find((e) => e.owner === 1 && e.t === 'f_rifle');
  assert.ok(u && u.orders[0], 'trained, with a rally order');
  assert.deepEqual([u.orders[0].x, u.orders[0].y], [at(X + 3), at(Y + 6)], 'walks to the spot');
});

test('a seat a computer covered and gave back: its units still on Hold start lying low again (engine review H1 6)', () => {
  const { g, X, Y } = lab();
  const r = hider(g, 'f_rifle', X, Y, { muzzled: true });
  const m = unit(g, 'f_rifle', 0, X, Y + 3);
  assert.ok(r.veil);
  cmd(g, -1, { t: 'ai', seat: 0, level: 'normal', hold: true });
  run(g, 1);
  assert.ok(!r.veil && !r.stillSince, 'the cover ends tracking');
  r.orders.length = 0; r.orders.push({ k: 'hold' }); // still on the player's Hold (the computer never gives Hold)
  cmd(g, -1, { t: 'human', seat: 0 });
  assert.ok(r.stillSince > 0 && !m.stillSince, 'tracking again; a unit not on Hold stays untracked');
  run(g, HIDE);
  assert.ok(r.veil > 0 && lyingLow(r), 'lies low again');
  // Classic: nothing
  const c = lab(['forge', 'thorn'], { tech: 'classic' });
  const cr = unit(c.g, 'f_rifle', 0, c.X, c.Y);
  cmd(c.g, 0, { t: 'hold', ids: [cr.id] });
  cmd(c.g, -1, { t: 'ai', seat: 0, level: 'normal', hold: true });
  run(c.g, 1);
  cr.orders.length = 0; cr.orders.push({ k: 'hold' });
  cmd(c.g, -1, { t: 'human', seat: 0 });
  assert.deepEqual([cr.stillSince, cr.veil], [0, 0]);
});

test("the computer's and the governors' scans leave an undetected hidden unit out (scan, threats, enemies at a base, seen memory)", () => {
  const { g, X, Y } = lab(['forge', 'thorn']);
  const r = hider(g, 'f_rifle', X, Y);
  const S = _aiTest.scan(g, 1);
  assert.ok(!S.foes.includes(r), 'scan');
  const h = building(g, 't_hub', 1, X + 12, Y - 2);
  r.seen = 0;
  // threats and enemiesAt read the base's area: move the hidden unit into it (hiding kept: a test write)
  r.x = h.x - tiles(6); r.y = h.y;
  _test.recount(g);
  step(g); r.seen = 0; r.veil = r.veil || g.tick;
  const B = { army: [], bld: [h], workers: [] };
  assert.equal(_govTest.enemiesAt(g, h), false, 'enemiesAt');
  assert.equal(_govTest.threats(g, g.players[1], h, B).n, 0, 'threats');
  seenRefresh(g, g.players[1]);
  assert.ok(!g.players[1].seen.units.some((u) => u.id === r.id), 'seen memory');
  // detected: every one of them sees it
  r.seen = teamBits(g, 1);
  assert.ok(_aiTest.scan(g, 1).foes.includes(r));
  assert.equal(_govTest.enemiesAt(g, h), true);
});

test("the computer's think (unit tactics, worker defence, threat and casts), an Engineer's threat check and the Rift Pulse leave an undetected hidden unit out", () => {
  for (const level of ['normal', 'hard']) {
    const { g, X, Y } = lab(['forge', 'forge']);
    g.players[1].ai = newAi(level, 5, 1);
    const r = hider(g, 'f_rifle', X, Y, { muzzled: true });
    // the computer's units in a fight (just hit) within their reach of it but beyond contact, its workers, a damaged
    // structure of its own: nothing it does may name the hidden unit, and it sees no threat there (no Fitter: its
    // Survey Lamp would detect it; casts are seenBySeat's, below)
    const us = [0, 1, 2].map((i) => unit(g, 'f_rifle', 1, X + 4, Y - 1 + i));
    const ws = [0, 1].map((i) => unit(g, 'f_worker', 1, X - 4, Y + i));
    const sup = building(g, 'f_supply', 1, X - 6, Y - 6); sup.hp = 50;
    for (const u of us) u.lastHit = g.tick;
    const cmds = [];
    for (let t = 0; t < 3; t++) { think(g, 1, g.players[1].ai, (c) => { cmds.push(c); applyCommand(g, 1, c, 'ai'); }); step(g); r.cd = 1e9; for (const u of us) u.lastHit = g.tick; }
    assert.ok(!cmds.some((c) => c.target === r.id), `${level}: no order names it ${JSON.stringify(cmds.filter((c) => c.target))}`);
    assert.ok(!cmds.some((c) => c.t === 'cast' && Math.abs(c.x - r.x) <= TILE && Math.abs(c.y - r.y) <= TILE), `${level}: no spell aimed at it`);
    { const m = g.players[1].ai.mem; assert.ok(!(m.mode === 'defend' && m.dx === r.x && m.dy === r.y), `${level}: no threat seen there`); }
    assert.ok(ws.every((w) => !w.orders.some((o) => o.k === 'attack' && o.target === r.id)), `${level}: workers do not fight it`);
    assert.equal(_aiTest.seenBySeat({ game: g, seat: 1 }, r, new Map()), false, 'seenBySeat');
    // the Engineer's repair is not held back by it
    assert.equal(_autoTest.threatened(g, ws[0], sup), false, 'threatened');
    r.seen = teamBits(g, 1);
    assert.equal(_autoTest.threatened(g, ws[0], sup), false, 'a worker is no threat; the rifle is out of the repair radius or seen');
    r.seen = 0;
    // the Rift Pulse shows no dot for it
    g.players[1].pulseUntil = g.tick + 100;
    const dots = pulseDots(g, 1, []);
    for (let i = 0; i < dots.length; i += 2) assert.ok(!(dots[i] === r.x && dots[i + 1] === r.y), 'no pulse dot');
    r.seen = teamBits(g, 1);
    const seen = pulseDots(g, 1, []);
    let has = false;
    for (let i = 0; i < seen.length; i += 2) if (seen[i] === r.x && seen[i + 1] === r.y) has = true;
    assert.ok(has, 'a dot once detected');
  }
});

test("a unit's own threat checks leave an undetected hidden unit out: the Engineer's repair, the Jackrig's anchor and pack, the Rootmaw's Shed Thorns trigger", () => {
  // the Engineer (auto.js threatened): a hidden Rifleman within the repair radius of a damaged depot holds nothing
  // back; detected, it does
  {
    const { g, X, Y } = lab(['thorn', 'forge']);
    const r = hider(g, 't_spitter', X, Y, { muzzled: true });
    const dep = building(g, 'f_supply', 1, X + 4, Y - 1); dep.hp = 50;
    const eng = unit(g, 'f_worker', 1, X + 7, Y);
    r.seen = 0;
    assert.equal(_autoTest.threatened(g, eng, dep), false, 'hidden: no threat');
    r.seen = teamBits(g, 1);
    assert.equal(_autoTest.threatened(g, eng, dep), true, 'detected: a threat');
  }
  // the Jackrig (abilities.js anchorThreats): an armed ground unit within 5 tiles packs an anchored one
  {
    const { g, X, Y } = lab(['forge', 'forge']);
    const r = hider(g, 'f_rifle', X, Y, { muzzled: true });
    const jr = unit(g, 'f_outrig', 1, X + 4, Y);
    r.seen = 0;
    assert.equal(anchorThreats(g, jr)[1], false, 'hidden: no ground threat');
    r.seen = teamBits(g, 1);
    assert.equal(anchorThreats(g, jr)[1], true, 'detected: a ground threat');
  }
  // the Rootmaw's Shed Thorns (4 enemy ground units within 2.5 tiles cast it by itself): four hidden Riflemen do not
  // trigger it (the blast would still hit them), four detected ones do. The Rootmaw is made first, so its automatic
  // step runs before the Riflemen's scan in each tick, and their bits are cleared after each tick
  for (const detected of [false, true]) {
    const { g, X, Y } = lab(['forge', 'thorn']);
    const rm = unit(g, 't_rootmaw', 1, X + 20, Y);
    const rs = [[0, 0], [0, 1], [1, 0], [1, 1]].map(([dx, dy]) => unit(g, 'f_rifle', 0, X + dx, Y + dy));
    cmd(g, 0, { t: 'hold', ids: rs.map((e) => e.id) });
    for (const e of rs) e.cd = 1e9;
    run(g, HIDE);
    assert.ok(rs.every((e) => e.veil), 'all four hidden');
    rm.x = at(X + 3); rm.y = at(Y); rm.px = rm.x; rm.py = rm.y;
    _test.recount(g);
    let cast = false;
    for (let i = 0; i < 2 * VEIL.every; i++) {
      for (const e of rs) { e.seen = detected ? teamBits(g, 1) : 0; e.cd = 1e9; }
      step(g);
      if (rm.orders.some((o) => o.k === 'cast' && o.ab === 'shed')) cast = true;
    }
    assert.equal(cast, detected, detected ? 'detected: it sheds' : 'hidden: no trigger');
  }
});

// ---------------------------------------------------------------- determinism, resume

test('a Deep Tier fight with units lying low replays identically, keeps integer state, and the hash covers the hiding fields', () => {
  const play = () => {
    const { g, X, Y } = lab(['forge', 'lumen']);
    const rs = [0, 1, 2].map((i) => unit(g, 'f_rifle', 0, X, Y + i));
    const ln = unit(g, 'l_lancer', 1, X + 16, Y + 1);
    cmd(g, 0, { t: 'hold', ids: rs.map((e) => e.id) });
    const hs = [];
    for (let t = 0; t < 600; t++) {
      if (t === 200) cmd(g, 1, { t: 'move', ids: [ln.id], x: at(X + 6), y: at(Y + 1) });
      step(g);
      if (t % 50 === 0) hs.push(hashGame(g));
    }
    return { g, hs };
  };
  const a = play(), b = play();
  assert.deepEqual(a.hs, b.hs);
  for (const e of a.g.ents) for (const k of ['veil', 'stillSince', 'seen', 'unveilUntil']) assert.ok(Number.isInteger(e[k]), k);
  // the hash changes with each field
  const r = a.g.ents.find((e) => e.t === 'f_rifle' && e.stillSince);
  assert.ok(r, 'a tracked Rifleman');
  for (const k of ['veil', 'seen', 'unveilUntil', 'stillSince']) {
    const h0 = hashGame(a.g), v = r[k];
    r[k] = v + 7;
    assert.notEqual(hashGame(a.g), h0, k);
    r[k] = v;
  }
});

test('a Deep Tier game saved with units lying low (one detected, one revealed) rebuilds from its log to the same hash', async () => {
  const setup = { seed: 9, map: 'duel', tech: 'deep', players: [{ name: 'A', faction: 'forge', team: 0 }, { name: 'B', faction: 'thorn', team: 1 }] };
  const s = new LocalSession(setup, 0);
  const rifles = () => s.game.ents.filter((e) => !e.dead && e.owner === 0 && e.t === 'f_rifle').map((e) => e.id);
  for (let i = 0; i < 700; i++) {
    if (i === 5) { s.system({ t: 'spawn', seat: 0, type: 'f_rifle', n: 4, tx: 30, ty: 30 }); s.system({ t: 'spawn', seat: 1, type: 't_grafter', n: 1, tx: 30, ty: 22 }); }
    if (i === 8) s.send({ t: 'hold', ids: rifles() });
    if (i === 400) s.system({ t: 'spawn', seat: 1, type: 't_skitter', n: 2, tx: 36, ty: 30 });
    if (i === 600) s.send({ t: 'move', ids: rifles().slice(0, 1), x: 20 * TILE, y: 20 * TILE });
    s.tick();
  }
  assert.ok(s.game.ents.some((e) => e.stillSince), 'tracked units at the save');
  const rep = JSON.parse(JSON.stringify(s.snapshot()));
  const r = await LocalSession.resume(rep, () => {}, { slice: 0 });
  assert.ok(r.ok, `resume failed: ${r.reason}`);
  assert.equal(hashGame(r.session.game), hashGame(s.game));
  const pick = (g) => g.ents.filter((e) => e.stillSince || e.unveilUntil).map((e) => [e.id, e.veil, e.stillSince, e.seen, e.unveilUntil]);
  assert.deepEqual(pick(r.session.game), pick(s.game));
});

// ---------------------------------------------------------------- the computer's answer (4.5)

test("Normal and Hard answer an ambush by units lying low: a support caster first, a tower at the base nearest it; Easy does not; nothing is written without one", () => {
  for (const level of ['easy', 'normal', 'hard']) {
    const g = createGame({ seed: 3, map: 'duel', tech: 'deep', players: [{ name: 'A', faction: 'forge', team: 0 }, { name: 'B', faction: 'forge', team: 1, ai: level }] });
    g.rethrow = true;
    const ai = g.players[1].ai;
    // the computer's base with a Barracks and an Armory (the Fitter's requirements), money, and no army yet
    const hb = g.ents.find((e) => e.owner === 1 && e.t === 'f_hub');
    const htx = Math.floor(hb.x / TILE), hty = Math.floor(hb.y / TILE), dir = hb.x < 32 * TILE ? 1 : -1;
    for (const [t, dx, dy] of [['f_supply', -2, -6], ['f_supply', 1, -6], ['f_barracks', -6, -1], ['f_armory', -6, 3]]) _test.spawnBuilding(g, t, 1, htx + (dir > 0 ? -dx - 3 : dx), hty + dy, true);
    _test.recount(g);
    g.players[1].ore = 3000; g.players[1].flux = 1000;
    run(g, sec(2));
    assert.equal(ai.mem.amb, undefined, `${level}: no ambush, nothing written`);
    // two Riflemen of seat 0 lie low 11 tiles from the computer's main building (muzzled until hidden)
    const rs = [0, 1].map((i) => _test.spawnUnit(g, 'f_rifle', 0, hb.x + dir * tiles(11), hb.y + tiles(i)));
    _test.recount(g);
    cmd(g, 0, { t: 'hold', ids: rs.map((e) => e.id) });
    rs.forEach((e) => { e.cd = 1e9; });
    run(g, HIDE);
    assert.ok(rs.every((e) => e.veil), `${level}: hidden`);
    // one of the computer's workers stands 4 tiles from them: they open fire (out of hiding) and hit it
    rs.forEach((e) => { e.cd = 0; });
    const w = g.ents.find((e) => e.owner === 1 && e.t === 'f_worker' && !e.inside);
    w.x = rs[0].x - dir * tiles(4); w.y = rs[0].y; w.orders.length = 0;
    for (let t = 0; t < 40; t++) step(g);
    assert.ok(w.lastHit > g.tick - 40, `${level}: the worker was hit`);
    if (level === 'easy') { assert.equal(ai.mem.amb, undefined, 'Easy never reacts'); continue; }
    assert.ok(ai.mem.amb > g.tick, `${level}: the ambush is remembered`);
    assert.equal(ai.mem.hunt, 1, `${level}: the army will walk onto the spot once it has 8 supply`);
    let fitter = false, tower = false;
    for (let t = 0; t < 60 * TPS && !(fitter && tower); t++) {
      step(g);
      fitter ||= g.ents.some((e) => e.owner === 1 && (e.t === 'f_fitter' || (e.queue && e.queue.includes('f_fitter'))));
      tower ||= g.ents.some((e) => e.owner === 1 && e.t === 'f_turret' && Math.abs(e.x - hb.x) < tiles(14) && Math.abs(e.y - hb.y) < tiles(14));
    }
    assert.ok(fitter, `${level}: a Fitter`);
    assert.ok(tower, `${level}: a tower at that base`);
  }
});

test('units that lay low and then attack in the open are no ambush: moving out does not count, only firing, casting or a hit does (gameplay review H1 3)', () => {
  const g = createGame({ seed: 3, map: 'duel', tech: 'deep', players: [{ name: 'A', faction: 'forge', team: 0 }, { name: 'B', faction: 'forge', team: 1, ai: 'normal' }] });
  g.rethrow = true;
  const ai = g.players[1].ai;
  assert.ok(!veilEver(g), 'nothing tracked yet: the ambush check is skipped');
  const hb = g.ents.find((e) => e.owner === 1 && e.t === 'f_hub');
  const dir = hb.x < 32 * TILE ? 1 : -1;
  const rs = [0, 1, 2].map((i) => _test.spawnUnit(g, 'f_rifle', 0, hb.x + dir * tiles(16), hb.y + tiles(i)));
  _test.recount(g);
  cmd(g, 0, { t: 'hold', ids: rs.map((e) => e.id) });
  assert.ok(veilEver(g));
  rs.forEach((e) => { e.cd = 1e9; });
  run(g, HIDE);
  assert.ok(rs.every((e) => e.veil), 'hidden');
  rs.forEach((e) => { e.cd = 0; });
  // an attack-move on the computer's base: out of hiding by moving, seen all the way, firing on what it meets
  cmd(g, 0, { t: 'attack', ids: rs.map((e) => e.id), x: hb.x, y: hb.y });
  run(g, 1);
  assert.ok(rs.every((e) => !e.veil && !e.stillSince && e.unveilUntil === 0), 'out, and no reveal-by-acting mark');
  let shot = 0;
  for (let t = 0; t < 30 * TPS; t++) {
    step(g);
    if (!shot && g.ents.some((e) => e.owner === 1 && g.tick - e.lastHit < 2)) shot = g.tick;
    if (ai.mem.amb) break;
  }
  assert.ok(shot > 0, 'the attack hit something of the computer');
  assert.equal(ai.mem.amb, undefined, 'no ambush remembered');
});

for (const [lv, name] of [[2, 'Defend'], [3, 'Full']]) test(`a ${name} base answers an ambush by units lying low (4.5): the second tower at once and a support caster first in its next production, from base funds`, () => {
  const g = createGame({ seed: 1, map: 'duel', tech: 'deep', players: [{ name: 'P0', faction: 'forge' }, { name: 'P1', faction: 'forge' }] });
  g.rethrow = true;
  const s = g.map.starts[0];
  const B = g.map.bases.filter((b) => !g.map.starts.some((t) => t.x === b.x && t.y === b.y)).sort((a, b) => ((a.x - s.x) ** 2 + (a.y - s.y) ** 2) - ((b.x - s.x) ** 2 + (b.y - s.y) ** 2))[0];
  const h = _test.spawnBuilding(g, 'f_hub', 0, B.x - 2, B.y - 2, true);
  const main = g.ents.find((e) => e.owner === 0 && e.t === 'f_hub' && e !== h);
  _test.spawnBuilding(g, 'f_armory', 0, Math.floor(main.x / TILE) - 6, Math.floor(main.y / TILE) - 6, true); // the Fitter's requirement
  for (let i = 0; i < 6; i++) _test.spawnUnit(g, 'f_worker', 0, main.x + TILE * 3, main.y + TILE * (i % 3));
  _test.recount(g);
  const ws = g.ents.filter((e) => e.owner === 0 && e.t === 'f_worker');
  const ores = g.ents.filter((e) => e.t === 'ore' && Math.abs(e.x - h.x) < tiles(9) && Math.abs(e.y - h.y) < tiles(9));
  ws.slice(0, 12).forEach((w, i) => applyCommand(g, 0, { t: 'gather', ids: [w.id], target: ores[i % ores.length].id }));
  g.players[0].ore = 4000; g.players[0].flux = 1000;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv });
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 1500, flux: 300 });
  const towers = () => g.ents.filter((e) => !e.dead && e.gov === h.id && TYPES[e.t].tags.includes('tower')).length;
  run(g, 4 * 60 * TPS, () => towers() >= 1 && h.gov.gs >= 10);
  assert.equal(towers(), 1, 'one tower before the ambush');
  assert.ok(!h.gov.mem.amb && !h.gov.hit, 'no ambush, nothing written');
  // two Riflemen of seat 1 lie low 14 tiles from the base's hub (outside its area), then open fire on one of its workers
  // (they hide farther out and are put there hidden: a Full garrison hunts them down while they wait 5 s in sight)
  const away = [Math.sign(32 * TILE - h.x) || 1, Math.sign(32 * TILE - h.y) || 1];
  const rs = [0, 1].map((i) => _test.spawnUnit(g, 'f_rifle', 1, h.x + away[0] * tiles(18), h.y + away[1] * tiles(18) + tiles(i)));
  _test.recount(g);
  applyCommand(g, 1, { t: 'hold', ids: rs.map((e) => e.id) });
  rs.forEach((e) => { e.cd = 1e9; });
  run(g, HIDE);
  assert.ok(rs.every((e) => !e.dead && e.veil), 'both lie low');
  rs.forEach((e, i) => { e.x = e.px = h.x + away[0] * tiles(10); e.y = e.py = h.y + away[1] * tiles(10) + tiles(i); });
  _test.recount(g);
  rs.forEach((e) => { e.cd = 0; e.seen = 0; });
  const w = g.ents.find((e) => e.owner === 0 && e.gov === h.id && e.t === 'f_worker' && !e.inside);
  w.x = rs[0].x - away[0] * tiles(4); w.y = rs[0].y; w.orders.length = 0;
  // room in the garrison for one more unit
  const gar = g.ents.find((e) => e.owner === 0 && e.gov === h.id && e.orders && e.t === 'f_rifle');
  if (gar) _test.kill(g, gar, -1);
  run(g, 40);
  assert.ok(h.gov.mem.amb > g.tick && h.gov.hit > 0, 'the ambush is remembered');
  let fitter = false;
  run(g, 90 * TPS, () => (fitter ||= g.ents.some((e) => e.owner === 0 && (e.t === 'f_fitter' || (e.queue && e.queue.includes('f_fitter'))))) && towers() >= 2);
  assert.ok(fitter, 'a Fitter in the base production');
  assert.equal(towers(), 2, 'the second tower');
});

test('while an ambush is remembered, a rally point within 10 tiles of it moves to 4 tiles in front of the main building, and back after', () => {
  const g = createGame({ seed: 2, map: 'duel', tech: 'deep', players: [{ name: 'A', faction: 'forge', team: 0 }, { name: 'B', faction: 'thorn', team: 1, ai: 'normal' }] });
  g.rethrow = true;
  run(g, 60 * TPS);
  const m = g.players[1].ai.mem;
  const hub = g.ents.find((e) => e.owner === 1 && e.t === 't_hub');
  const r0 = [m.rx, m.ry];
  const far = Math.hypot(m.rx - hub.x, m.ry - hub.y);
  m.amb = g.tick + sec(60); m.ax = m.rx + TILE; m.ay = m.ry;
  run(g, 40);
  assert.equal(m.rxA, 1, 'moved');
  assert.ok(Math.hypot(m.rx - hub.x, m.ry - hub.y) < far - 3 * TILE, 'closer to the main building');
  m.amb = g.tick - 1;
  run(g, 40);
  assert.equal(m.rxA, 0, 'back');
  assert.deepEqual([m.rx, m.ry], r0);
});

test('the Lie low lab (scripts/lielab.mjs), a slice: a human-like seat lies low against Easy and Normal (also pushing an army); the computer never loses to it, Easy never answers, Normal has its caster and a tower', async () => {
  const { lieRun } = await import('../scripts/lielab.mjs');
  for (const [level, fac, foe] of [['easy', 'lumen', 'forge'], ['normal', 'thorn', 'lumen'], ['normal', 'forge', 'forge']]) {
    const r = lieRun({ map: 'duel', fac, foe, level, seed: 1, mins: 12 });
    assert.ok(r.won || r.hubStood, `${level} ${fac} vs ${foe}: never lost ${JSON.stringify(r)}`);
    if (level === 'easy') assert.ok(!r.amb, 'Easy never answers');
    else { assert.ok(r.amb, 'ambushed'); assert.ok(r.answered || r.short, `${level}: answered ${JSON.stringify(r)}`); }
  }
  // with an army pushing at 4:30 (so the computer can lose at all): hiding never loses a game its control does not
  // lose, and the control (nothing ever lay low) is never taken for an ambush
  for (const [level, fac, foe] of [['easy', 'forge', 'thorn'], ['normal', 'lumen', 'forge']]) {
    const o = { map: 'duel', fac, foe, level, seed: 1, mins: 12, push: 270, army: 70 };
    const h = lieRun(o), c = lieRun({ ...o, control: true });
    assert.ok(!(h.lost && !c.lost), `${level} ${fac} vs ${foe}: lost to the ambush ${JSON.stringify([h, c])}`);
    assert.ok(!c.amb, 'the control is no ambush');
  }
});
