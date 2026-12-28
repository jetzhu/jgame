// Abilities (docs/ADVANCED.md 3.4-3.8, milestone M4): energy, the `cast` command and order (smart cast, queueing,
// the wind-up and its re-check, events inside the step), automatic abilities on their cooldown, the Sapflow aura,
// the statuses (Slow, Braced, Rotted, Seared, Mend), Deep Chorus, and the support casters on patrol and guard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyCommand, step, hashGame, speedOf, armorOf, refreshTypes, _test, TYPES } from '../src/sim/game.js';
import { ABILITIES, UPGRADES } from '../src/sim/data.js';
import { castBlock, pendingCast, applySlow, applyMend, slowPct, AURA_LIFE } from '../src/sim/abilities.js';
import { TILE, TPS, tiles, sec } from '../src/sim/math.js';
import { unit, building, arena, run, collect } from './sim-helpers.js';

const HALFT = TILE / 2;
const at = (n) => n * TILE + HALFT;

/** an open arena on the 4-player map, Deep Tier unless told otherwise */
function lab(factions = ['forge', 'thorn'], tech = 'deep') {
  const g = createGame({ seed: 3, map: 'winds', players: factions.map((faction, i) => ({ name: `P${i}`, faction, team: i })), tech });
  // nothing but what the test places: the start workers and hubs stay far away
  const a = arena(g);
  return { g, X: a.tx + 2, Y: a.ty + 2 };
}
const cmd = (g, seat, c) => applyCommand(g, seat, c);
const evs = (g, k) => g.events.filter((e) => e.k === k);

// ---------------------------------------------------------------- energy (3.4)

test('energy: a new caster starts with 75 of 150 and gains 1 every 1.25 s, on (tick + id) % 25; only casters have it', () => {
  const { g, X, Y } = lab();
  const f = unit(g, 'f_fitter', 0, X, Y);
  const r = unit(g, 'f_rifle', 0, X + 2, Y);
  assert.equal(f.en, 75);
  assert.equal(r.en, 0);
  assert.equal(TYPES.f_fitter.energy.every, sec(1.25));
  run(g, sec(12.5));
  assert.equal(f.en, 85, '10 energy in 12.5 s');
  assert.equal(r.en, 0);
  f.en = 149;
  run(g, sec(5));
  assert.equal(f.en, 150, 'capped at max');
});

test('Deep Chorus: Cantors hold 200 energy and new ones start with 100; existing ones keep what they have', () => {
  const { g, X, Y } = lab(['lumen', 'forge']);
  const c = unit(g, 'l_cantor', 0, X, Y);
  assert.equal(c.en, 75);
  g.players[0].up.l_chorus = 1;
  refreshTypes(g, 0);
  assert.equal(c.T.energy.max, 200);
  assert.equal(c.en, 75);
  const c2 = unit(g, 'l_cantor', 0, X + 1, Y);
  assert.equal(c2.en, 100);
  c.en = 199;
  run(g, sec(3));
  assert.equal(c.en, 200);
  assert.equal(UPGRADES.l_chorus.at, 'l_archive');
  assert.deepEqual(UPGRADES.l_chorus.req, ['l_sanctum']);
});

// ---------------------------------------------------------------- castBlock and the cast command (3.5)

test('castBlock: reasons for the casters (energy, works by itself, cannot, choose a point, Deep Tier only)', () => {
  const { g, X, Y } = lab();
  const f = unit(g, 'f_fitter', 0, X, Y);
  assert.equal(castBlock(g, 0, f, 'brace', at(X), at(Y)), '');
  assert.equal(castBlock(g, 0, f, 'weld'), 'Weld works by itself');
  assert.equal(castBlock(g, 0, f, 'rotsap', 1, 1), 'Fitter cannot Rotsap');
  assert.equal(castBlock(g, 0, f, 'brace'), 'Choose a point');
  f.en = 42;
  assert.equal(castBlock(g, 0, f, 'brace', 1, 1), 'Needs 75 energy (42)');
  for (const ab of ['constructor', 'hasOwnProperty', '__proto__']) assert.equal(castBlock(g, 0, f, ab, 1, 1), 'Unknown ability');
  // a cooldown (an absolute ready tick; no M4 aimed spell sets one, the field serves every ability): whole seconds, rounded up
  f.en = 75;
  f.ready = { brace: g.tick + 50 };
  assert.equal(castBlock(g, 0, f, 'brace', 1, 1), 'Ready in 3 s');
  f.ready = { brace: g.tick };
  assert.equal(castBlock(g, 0, f, 'brace', 1, 1), '', 'ready on its tick');
  f.ready = null;
  const other = unit(g, 'f_fitter', 1, X + 2, Y);
  assert.equal(castBlock(g, 0, other, 'brace', 1, 1), 'Cannot cast that', 'not your unit');
  g.tech = 'classic';
  assert.equal(castBlock(g, 0, f, 'brace', 1, 1), 'Deep Tier only');
});

test('smart cast: the eligible caster nearest the point gets the order (ties: lowest id); a pending cast is not eligible', () => {
  const { g, X, Y } = lab();
  const a = unit(g, 'f_fitter', 0, X, Y);
  const b = unit(g, 'f_fitter', 0, X + 4, Y);
  const c = unit(g, 'f_fitter', 0, X + 8, Y); // as far from the point as a
  const r = unit(g, 'f_rifle', 0, X + 4, Y + 1);
  const ids = [r.id, c.id, b.id, a.id];
  cmd(g, 0, { t: 'cast', ids, ab: 'brace', x: at(X + 4), y: at(Y + 3) });
  assert.ok(pendingCast(b, 'brace') && !pendingCast(a, 'brace') && !pendingCast(c, 'brace'), 'nearest');
  assert.equal(r.orders.length, 0, 'the Rifleman is not a caster');
  // a second press inside the same turn: b is busy, a and c are as far: lowest id
  cmd(g, 0, { t: 'cast', ids, ab: 'brace', x: at(X + 4), y: at(Y + 3) });
  assert.ok(pendingCast(a, 'brace') && !pendingCast(c, 'brace'));
  cmd(g, 0, { t: 'cast', ids, ab: 'brace', x: at(X + 4), y: at(Y + 3) });
  assert.ok(pendingCast(c, 'brace'));
  // a fourth: nobody is eligible, nothing changes
  const before = JSON.stringify([a.orders, b.orders, c.orders]);
  cmd(g, 0, { t: 'cast', ids, ab: 'brace', x: at(X + 4), y: at(Y + 3) });
  assert.equal(JSON.stringify([a.orders, b.orders, c.orders]), before);
  // a caster without the energy is passed over
  const { g: g2, X: X2, Y: Y2 } = lab();
  const p = unit(g2, 'f_fitter', 0, X2, Y2), q = unit(g2, 'f_fitter', 0, X2 + 6, Y2);
  p.en = 10;
  cmd(g2, 0, { t: 'cast', ids: [p.id, q.id], ab: 'brace', x: at(X2), y: at(Y2) });
  assert.ok(!pendingCast(p, 'brace') && pendingCast(q, 'brace'));
});

test('cast command: refuses other seats, unknown abilities, automatic abilities, Classic games and bad points', () => {
  const { g, X, Y } = lab();
  const f = unit(g, 'f_fitter', 0, X, Y);
  for (const c of [
    { t: 'cast', ids: [f.id], ab: 'weld', x: at(X), y: at(Y) },
    { t: 'cast', ids: [f.id], ab: 'toString', x: at(X), y: at(Y) },
    { t: 'cast', ids: [f.id], ab: 'brace', x: 1.5, y: at(Y) },
    { t: 'cast', ids: [f.id], ab: 'brace' },
    { t: 'cast', ids: 'x', ab: 'brace', x: at(X), y: at(Y) },
  ]) { cmd(g, 0, c); assert.equal(f.orders.length, 0, JSON.stringify(c)); }
  cmd(g, 1, { t: 'cast', ids: [f.id], ab: 'brace', x: at(X), y: at(Y) });
  assert.equal(f.orders.length, 0, 'not your unit');
  const { g: gc, X: Xc, Y: Yc } = lab(['forge', 'thorn'], 'classic');
  const fc = unit(gc, 'f_fitter', 0, Xc, Yc);
  cmd(gc, 0, { t: 'cast', ids: [fc.id], ab: 'brace', x: at(Xc), y: at(Yc) });
  assert.equal(fc.orders.length, 0, 'Classic');
});

test('cast order: walks into range, winds up standing still, then applies, pays and fires the event inside the step', () => {
  const { g, X, Y } = lab();
  const f = unit(g, 'f_fitter', 0, X, Y);
  const r = unit(g, 'f_rifle', 0, X + 10, Y);
  cmd(g, 0, { t: 'cast', ids: [f.id], ab: 'brace', x: r.x, y: r.y });
  assert.equal(g.events.filter((e) => e.k === 'cast').length, 0, 'no event from applyCommand');
  let start = 0, castTick = 0, x0 = 0;
  for (let i = 0; i < sec(10) && !castTick; i++) {
    step(g);
    if (f.castAt && !start) { start = g.tick; x0 = f.x; assert.ok(Math.abs(f.x - r.x) <= ABILITIES.brace.range + 2, 'in range when it starts'); }
    if (start && !castTick) assert.equal(f.x, x0, 'stands still while winding up');
    if (evs(g, 'cast').length) castTick = g.tick;
  }
  assert.ok(start && castTick, 'cast');
  assert.equal(castTick - start, ABILITIES.brace.cast, 'the wind-up is A.cast ticks');
  assert.ok(f.en < 10, `75 paid (${f.en} left: energy gained on the way)`);
  assert.equal(f.orders.length, 0);
  assert.equal(f.castAt, 0);
  assert.ok(r.braceUntil > g.tick && r.braceUntil <= g.tick + sec(10));
  assert.ok(f.braceUntil === 0, 'the Fitter was 6 tiles away');
});

test('cast order: queued after a move with Shift; a new order during the wind-up cancels it and nothing is paid', () => {
  const { g, X, Y } = lab();
  const f = unit(g, 'f_fitter', 0, X, Y);
  cmd(g, 0, { t: 'move', ids: [f.id], x: at(X + 3), y: at(Y) });
  cmd(g, 0, { t: 'cast', ids: [f.id], ab: 'brace', x: at(X + 3), y: at(Y), q: true });
  assert.deepEqual(f.orders.map((o) => o.k), ['move', 'cast']);
  run(g, sec(1.2), () => f.castAt > 0);
  assert.ok(f.castAt > 0);
  cmd(g, 0, { t: 'move', ids: [f.id], x: at(X), y: at(Y) });
  assert.equal(f.castAt, 0);
  run(g, sec(3));
  assert.equal(f.en >= 75, true, 'nothing paid');
  assert.equal(f.braceUntil, 0);
});

test('cast order: Shift on a caster that holds, patrols or guards casts first, then the endless order goes on', () => {
  const { g, X, Y } = lab();
  const f = unit(g, 'f_fitter', 0, X, Y);
  const r = unit(g, 'f_rifle', 0, X + 2, Y);
  cmd(g, 0, { t: 'hold', ids: [f.id] });
  cmd(g, 0, { t: 'cast', ids: [f.id], ab: 'brace', x: r.x, y: r.y, q: true });
  assert.deepEqual(f.orders.map((o) => o.k), ['cast', 'hold'], 'in front of Hold, not behind it (it would never run)');
  run(g, sec(2), () => r.braceUntil > 0);
  assert.ok(r.braceUntil > g.tick, 'cast');
  run(g, 2);
  assert.deepEqual(f.orders.map((o) => o.k), ['hold'], 'holding again');
  // behind a finite order it stays behind it (plain Shift queueing)
  const f2 = unit(g, 'f_fitter', 0, X, Y + 3);
  cmd(g, 0, { t: 'move', ids: [f2.id], x: at(X + 1), y: at(Y + 3) });
  cmd(g, 0, { t: 'cast', ids: [f2.id], ab: 'brace', x: at(X + 1), y: at(Y + 3), q: true });
  assert.deepEqual(f2.orders.map((o) => o.k), ['move', 'cast']);
  // Patrol: the cast goes in front of the route, which then goes on
  const f3 = unit(g, 'f_fitter', 0, X + 4, Y + 3);
  cmd(g, 0, { t: 'patrol', ids: [f3.id], x: at(X + 8), y: at(Y + 3) });
  assert.equal(f3.orders.at(-1).k, 'patrol');
  cmd(g, 0, { t: 'cast', ids: [f3.id], ab: 'brace', x: at(X + 4), y: at(Y + 3), q: true });
  assert.deepEqual(f3.orders.map((o) => o.k), ['cast', 'patrol']);
});

test('cast order: re-checked when the wind-up ends (energy spent meanwhile: no cast, no payment)', () => {
  const { g, X, Y } = lab();
  const f = unit(g, 'f_fitter', 0, X, Y);
  cmd(g, 0, { t: 'cast', ids: [f.id], ab: 'brace', x: f.x, y: f.y });
  step(g);
  assert.ok(f.castAt > 0);
  f.en = 40;
  const got = collect(g, sec(1), 'cast');
  assert.equal(got.length, 0);
  assert.equal(f.braceUntil, 0);
  assert.equal(f.orders.length, 0, 'the order ends');
});

// ---------------------------------------------------------------- the spells

test('Brace: own Forge ground units in the area only; blast damage halved, 25 % slower; bites are no blast', () => {
  const { g, X, Y } = lab(['forge', 'lumen']);
  const f = unit(g, 'f_fitter', 0, X, Y);
  const rs = [unit(g, 'f_rifle', 0, X + 3, Y), unit(g, 'f_rifle', 0, X + 3, Y + 1)];
  const out = unit(g, 'f_rifle', 0, X + 8, Y);
  const foe = unit(g, 'l_warden', 1, X + 3, Y + 6);
  for (const e of [...rs, out, foe]) e.orders.push({ k: 'hold' });
  const speed = speedOf(g, rs[0]);
  cmd(g, 0, { t: 'cast', ids: [f.id], ab: 'brace', x: rs[0].x, y: rs[0].y });
  run(g, sec(1));
  for (const r of rs) assert.ok(r.braceUntil > g.tick, 'braced');
  assert.equal(out.braceUntil, 0);
  assert.equal(foe.braceUntil, 0, 'never enemies');
  assert.equal(speedOf(g, rs[0]), Math.floor((speed * 75) / 100));
  assert.equal(slowPct(g, rs[0]), 25);
  // a Strider shot (blast) on a braced Rifleman: 27 -> 13, splash 13 -> 6
  const st = unit(g, 'l_strider', 1, X + 9, Y + 1);
  rs[0].hp = rs[1].hp = 50;
  foe.x = rs[1].x; foe.y = rs[1].y + TILE; foe.cd = 0;
  _test.engage(g, st, rs[0]);
  // after the shot, the main target lost 13; its neighbour within splash lost 6
  assert.equal(50 - rs[0].hp, 13);
  assert.equal(50 - rs[1].hp, 6);
  // the Warden's beam is no blast: full damage
  const hp = rs[1].hp;
  _test.engage(g, foe, rs[1]);
  assert.equal(hp - rs[1].hp, 16);
  // it wears off after 10 s
  run(g, sec(10));
  assert.equal(speedOf(g, rs[0]), speed);
});

test('Rotsap: enemy units and structures Rotted 10 s: armour -2 (never below 0), repairs at half speed, Weld halved', () => {
  const { g, X, Y } = lab(['thorn', 'forge']);
  const gr = unit(g, 't_grafter', 0, X, Y);
  const w = unit(g, 'f_walker', 1, X + 5, Y);
  const rf = unit(g, 'f_rifle', 1, X + 5, Y + 1);
  const tur = building(g, 'f_turret', 1, X + 6, Y + 2);
  const own = unit(g, 't_skitter', 0, X + 5, Y + 2);
  assert.equal(armorOf(g, w), 2);
  cmd(g, 0, { t: 'cast', ids: [gr.id], ab: 'rotsap', x: at(X + 5), y: at(Y + 1) + HALFT });
  run(g, sec(1.5));
  assert.ok(w.rotUntil > g.tick && rf.rotUntil > g.tick && tur.rotUntil > g.tick, 'units and structures');
  assert.equal(own.rotUntil, 0, 'never own units');
  assert.equal(armorOf(g, w), 0);
  assert.equal(armorOf(g, rf), 0, 'never below 0');
  assert.equal(armorOf(g, tur), 0);
  // a Rotted machine gets half a Weld
  const fit = unit(g, 'f_fitter', 1, X + 6, Y);
  w.hp = 100;
  run(g, 12, () => w.hp > 100);
  assert.equal(w.hp, 107, 'Weld 15 halved and floored');
  // repair of a Rotted structure: only on even ticks
  tur.hp = 100;
  const eng = unit(g, 'f_worker', 1, X + 8, Y + 3);
  g.players[1].ore = 1000;
  cmd(g, 1, { t: 'repair', ids: [eng.id], target: tur.id });
  run(g, sec(2), () => tur.hp > 100);
  const h0 = tur.hp, t0 = g.tick;
  run(g, 20);
  const rotted = tur.hp - h0;
  tur.rotUntil = 0;
  const h1 = tur.hp;
  run(g, 20);
  assert.equal(rotted * 2, tur.hp - h1, `half speed (${rotted} against ${tur.hp - h1} from tick ${t0})`);
  void fit;
});

test('Shatter Tone: 10 damage that ignores armour and Seared 10 s: no regeneration, Mend or shield recharge; repair and Weld still work', () => {
  const { g, X, Y } = lab(['lumen', 'thorn']);
  const c = unit(g, 'l_cantor', 0, X, Y);
  const th = unit(g, 't_ravager', 1, X + 5, Y);
  const sk = unit(g, 't_skitter', 1, X + 5, Y + 1);
  const wk = unit(g, 't_worker', 1, X + 6, Y);
  for (const e of [th, sk, wk]) e.orders.push({ k: 'hold' });
  cmd(g, 0, { t: 'cast', ids: [c.id], ab: 'shatter', x: at(X + 5), y: at(Y) + HALFT });
  run(g, sec(1.6), () => th.searUntil > 0);
  c.dead = true; // out of the way: its weapon would hit the Thrasher too
  assert.equal(TYPES.t_ravager.hp - th.hp, 10, 'armour 2 ignored');
  assert.equal(TYPES.t_skitter.hp - sk.hp, 10);
  assert.equal(TYPES.t_worker.hp - wk.hp, 5, 'workers take half');
  const hp = th.hp;
  run(g, sec(5));
  assert.equal(th.hp, hp, 'no regeneration while Seared');
  applyMend(g, th, 2, g.tick + sec(3));
  run(g, sec(2));
  assert.equal(th.hp, hp, 'no Mend while Seared');
  run(g, sec(5));
  assert.ok(th.hp > hp, 'regenerates once it wears off');
  // shields do not recharge while Seared; a Weld still lands on a Seared machine
  const { g: g2, X: X2, Y: Y2 } = lab(['forge', 'lumen']);
  const ln = unit(g2, 'l_lancer', 1, X2 + 2, Y2);
  ln.sh = 10; ln.lastHit = -10000; ln.searUntil = sec(30);
  run(g2, sec(5));
  assert.equal(ln.sh, 10);
  ln.searUntil = 0;
  run(g2, sec(1));
  assert.ok(ln.sh > 10);
  ln.dead = true; // out of the way
  const fit = unit(g2, 'f_fitter', 0, X2, Y2 + 3), wl = unit(g2, 'f_walker', 0, X2 + 2, Y2 + 3);
  wl.hp = 100; wl.searUntil = sec(60);
  run(g2, 12);
  assert.equal(wl.hp, 115, 'Weld works on a Seared machine');
  void fit;
});

test('Weld: every 4 s, 15 hp to the own machine with the lowest health share within 4 tiles (ties lowest id); never structures or infantry', () => {
  const { g, X, Y } = lab();
  const f = unit(g, 'f_fitter', 0, X, Y);
  const a = unit(g, 'f_walker', 0, X + 2, Y), b = unit(g, 'f_walker', 0, X, Y + 2);
  const far = unit(g, 'f_walker', 0, X + 9, Y);
  const r = unit(g, 'f_rifle', 0, X + 1, Y + 1);
  const bar = building(g, 'f_turret', 0, X - 3, Y);
  a.hp = 200; b.hp = 200; far.hp = 10; r.hp = 10; bar.hp = 10;
  const heals = collect(g, 30, 'heal');
  assert.equal(heals.length, 1, 'one per cooldown');
  assert.equal(heals[0].tid, Math.min(a.id, b.id), 'tie: lowest id');
  assert.equal(heals[0].ab, 'weld');
  b.hp = 150;
  const more = collect(g, sec(4), 'heal');
  assert.equal(more.length, 1);
  assert.equal(more[0].tid, b.id, 'lowest share');
  assert.equal(far.hp, 10); assert.equal(r.hp, 10); assert.equal(bar.hp, 10);
});

test('Refrain: 15 shields every 3 s to the unit (not itself) missing the largest share, at least 15; skips Seared; lastHit untouched', () => {
  const { g, X, Y } = lab(['lumen', 'forge']);
  const c = unit(g, 'l_cantor', 0, X, Y);
  const wd = unit(g, 'l_warden', 0, X + 2, Y); // 60 shields
  const st = unit(g, 'l_strider', 0, X, Y + 3); // 150 shields
  wd.sh = 30; wd.lastHit = g.tick; // misses 50 %
  st.sh = 50; st.lastHit = g.tick; // misses 67 %
  const ev = collect(g, 11, 'heal');
  assert.equal(ev.length, 1);
  assert.equal(ev[0].tid, st.id, 'the largest share, not the largest amount');
  assert.equal(st.sh, 65);
  assert.equal(st.lastHit, 0, 'the shield delay keeps running');
  st.searUntil = g.tick + sec(20);
  const ev2 = collect(g, sec(3) + 1, 'heal');
  assert.equal(ev2.length, 1);
  assert.equal(ev2[0].tid, wd.id, 'the Seared Strider is skipped');
  wd.sh = 50; st.searUntil = 0; st.sh = 140;
  assert.equal(collect(g, sec(3) + 1, 'heal').length, 0, 'under 15 missing: nothing');
  c.sh = 0; c.lastHit = g.tick; wd.sh = 60; st.sh = 150;
  assert.ok(collect(g, sec(3) + 1, 'heal').every((e) => e.tid !== c.id), 'never itself');
});

test('Sapflow: own Thornkin units within 3 tiles Mend 1 hp/s on top of regeneration; two Grafters do not add up', () => {
  const { g, X, Y } = lab(['thorn', 'forge']);
  const gr = unit(g, 't_grafter', 0, X, Y);
  const th = unit(g, 't_ravager', 0, X + 2, Y);
  const far = unit(g, 't_ravager', 0, X + 8, Y);
  th.hp = 100; far.hp = 100;
  run(g, sec(10));
  assert.equal(far.hp, 130, 'regeneration 3 hp/s');
  assert.ok(th.hp >= 139, `regeneration 3 + Mend 1 (${th.hp}; Mend starts at the first aura tick)`);
  unit(g, 't_grafter', 0, X + 3, Y + 1);
  th.hp = 100;
  run(g, sec(10));
  assert.equal(th.hp, 140, 'a second Grafter does not stack');
  assert.ok(gr.mendUntil > g.tick && gr.mendUntil <= g.tick + AURA_LIFE, 'the carrier itself too, a 12-tick status');
});

test('statuses: strongest wins, never additive (Slow by percent then end, Mend by amount)', () => {
  const { g, X, Y } = lab();
  const r = unit(g, 'f_rifle', 0, X, Y);
  applySlow(g, r, 30, 100);
  applySlow(g, r, 20, 400);
  assert.deepEqual([r.slowPct, r.slowUntil], [30, 100]);
  applySlow(g, r, 30, 200);
  assert.deepEqual([r.slowPct, r.slowUntil], [30, 200]);
  applyMend(g, r, 3, 50);
  applyMend(g, r, 2, 90);
  assert.deepEqual([r.mendAmt, r.mendUntil], [3, 50]);
  r.braceUntil = 300;
  assert.equal(slowPct(g, r), 30, 'Slow 30 over Brace 25');
});

// ---------------------------------------------------------------- hashing and Classic

test('hash: energy, ready ticks, the wind-up and statuses change it; a Classic game never sets them', () => {
  const { g, X, Y } = lab();
  const f = unit(g, 'f_fitter', 0, X, Y);
  const fields = [['en', 3], ['castAt', 5], ['slowUntil', 9], ['slowPct', 10], ['braceUntil', 9], ['rotUntil', 9], ['searUntil', 9], ['mendUntil', 9], ['mendAmt', 2]];
  for (const [k, v] of fields) {
    const old = f[k], h0 = hashGame(g);
    f[k] = v;
    assert.notEqual(hashGame(g), h0, k);
    f[k] = old;
    assert.equal(hashGame(g), h0, k);
  }
  const h0 = hashGame(g);
  f.ready = { weld: 50 };
  assert.notEqual(hashGame(g), h0, 'ready');
  // a Classic AI game: no entity ever carries an M4 field
  const c = createGame({ seed: 4, map: 'duel', players: [{ faction: 'forge', ai: 'hard' }, { faction: 'lumen', ai: 'hard' }] });
  for (let i = 0; i < 6 * 60 * TPS; i++) {
    step(c);
    if (i % 600 === 0) for (const e of c.ents) assert.ok(!e.en && !e.ready && !e.castAt && !e.slowUntil && !e.braceUntil && !e.rotUntil && !e.searUntil && !e.mendUntil, e.t);
  }
});

// ---------------------------------------------------------------- support casters on patrol and guard (AUTOMATION.md 2.2, 2.4)

for (const [fac, caster, hurt, foe] of [['forge', 'f_fitter', 'f_walker', 'thorn'], ['thorn', 't_grafter', 't_ravager', 'forge'], ['lumen', 'l_cantor', 'l_strider', 'forge']]) {
  test(`patrol: a ${TYPES[caster].name} steps toward a wounded friend in sight (at most 6 tiles off its route) and heals it`, () => {
    const { g, X, Y } = lab([fac, foe]);
    const c = unit(g, caster, 0, X, Y);
    const u = unit(g, hurt, 0, X + 6, Y + 5); // outside heal reach, in sight
    u.hp = Math.floor(TYPES[hurt].hp / 2);
    if (TYPES[hurt].shields) u.sh = 0;
    u.orders.push({ k: 'hold' });
    const hp = u.hp + u.sh;
    cmd(g, 0, { t: 'patrol', ids: [c.id], x: at(X + 6), y: at(Y) });
    run(g, sec(12));
    assert.ok(u.hp + u.sh > hp + 20, `healed: ${hp} -> ${u.hp + u.sh}`);
    assert.ok(c.orders[0] && c.orders[0].k === 'patrol', 'still patrolling');
    assert.equal(c.en >= 75, true, 'no aimed spell cast on patrol');
  });
}

test('guard: a caster heals its ward first, and never chases enemies', () => {
  const { g, X, Y } = lab(['forge', 'thorn']);
  const c = unit(g, 'f_fitter', 0, X, Y);
  const w = unit(g, 'f_walker', 0, X + 2, Y);
  w.hp = 100;
  cmd(g, 0, { t: 'guard', ids: [c.id], target: w.id });
  const foe = unit(g, 't_skitter', 1, X + 9, Y);
  foe.orders.push({ k: 'hold' });
  run(g, sec(8));
  assert.ok(w.hp >= 100 + 15, 'welded');
  assert.ok(Math.abs(c.x - at(X)) < tiles(4), 'did not go after the Skitter');
});

// ---------------------------------------------------------------- the computer's information limit (ADVANCED.md 7.1)

test('the computer casts only at what its own units see: unseen enemies next to a seen pair do not count', () => {
  for (const level of ['normal', 'hard']) {
    const shatterCast = (seer, site = false) => {
      const g = createGame({ seed: 3, map: 'winds', tech: 'deep', players: [{ name: 'A', faction: 'lumen', team: 0, ai: level }, { name: 'B', faction: 'thorn', team: 1 }] });
      const a = arena(g);
      const X = a.tx + 1, Y = a.ty + 6;
      const c = unit(g, 'l_cantor', 0, X, Y);
      c.en = 150;
      // two Spitters 9 tiles away (inside the Cantor's sight of 9) and three a tile further, out of it
      for (const dy of [0, 1]) unit(g, 't_spitter', 1, X + 9, Y + dy);
      for (const dy of [-1, 0, 1]) unit(g, 't_spitter', 1, X + 10, Y + dy);
      if (seer) unit(g, 'l_warden', 0, X + 12, Y);
      // a Beacon site (sight 11, but 4 while it is built, as the fog draws it) 7 tiles from the far three
      if (site) building(g, 'l_hub', 0, X + 1, Y + 2, false);
      _test.recount(g);
      for (let i = 0; i < 40; i++) { step(g); if (pendingCast(c, 'shatter') || c.castAt) return true; }
      return false;
    };
    // Normal casts at 4 or more armed enemies, Hard at 2 or more worth 250: the seen pair alone is not enough for
    // Normal, and for Hard the point it picks must lie on a seen unit; with a Warden that sees the far three, both cast
    if (level === 'normal') assert.equal(shatterCast(false), false, 'Normal: only the seen pair counts (2 < 4)');
    // a structure under construction sees 4 tiles (the player's fog, sightOf), not its finished sight
    if (level === 'normal') assert.equal(shatterCast(false, true), false, 'Normal: a Beacon site does not see the far three');
    assert.equal(shatterCast(true), true, `${level}: with the far three in sight it casts`);
  }
});

// ---------------------------------------------------------------- M4 review fixes

test('the computer: two casters never spend a spell on an area another cast of it already takes (pending or this think)', () => {
  for (const level of ['normal', 'hard']) {
    const g = createGame({ seed: 3, map: 'winds', tech: 'deep', players: [{ name: 'A', faction: 'lumen', team: 0, ai: level }, { name: 'B', faction: 'thorn', team: 1 }] });
    const a = arena(g);
    const X = a.tx + 1, Y = a.ty + 6;
    const cs = [unit(g, 'l_cantor', 0, X, Y), unit(g, 'l_cantor', 0, X, Y + 1)];
    for (const c of cs) c.en = 150;
    // one tight group of five Spitters in sight: one Shatter Tone covers it
    for (const [dx, dy] of [[0, 0], [0, 1], [1, 0], [1, 1], [0, -1]]) unit(g, 't_spitter', 1, X + 6 + dx, Y + dy);
    for (const e of g.ents) if (e.owner === 1 && e.orders) { e.orders.push({ k: 'hold' }); }
    _test.recount(g);
    const casts = [];
    for (let i = 0; i < 60; i++) {
      step(g);
      for (const c of cs) { const o = c.orders.find((q) => q.k === 'cast'); if (o && !casts.some((k) => k.o === o)) casts.push({ c: c.id, o }); }
    }
    assert.ok(casts.length >= 1, `${level}: casts once`);
    for (let i = 1; i < casts.length; i++) {
      for (let j = 0; j < i; j++) {
        const d = Math.hypot(casts[i].o.x - casts[j].o.x, casts[i].o.y - casts[j].o.y);
        assert.ok(d > ABILITIES.shatter.radius, `${level}: two casts ${Math.round(d / TILE * 10) / 10} tiles apart on one group`);
      }
    }
  }
});

test('Hard unit tactics leave a caster with a cast alone, keep casters out of focus fire, and let a hurt one walk out', async () => {
  const { newAi, tacticsOnly } = await import('../src/sim/ai.js');
  const setup = () => {
    const { g, X, Y } = lab(['lumen', 'thorn']);
    const ai = newAi('hard', 1, 0);
    Object.assign(ai.mem, { init: true, mode: 'attack', tx: (X + 14) * TILE, ty: Y * TILE, rx: X * TILE, ry: Y * TILE, st: 0, pend: [] });
    // an army for the caster to belong to, and three Spitters in reach
    for (let i = 0; i < 4; i++) unit(g, 'l_warden', 0, X + 1, Y + i);
    const c = unit(g, 'l_cantor', 0, X, Y + 3);
    const foes = [0, 1, 2].map((i) => unit(g, 't_spitter', 1, X + 4, Y + 2 + i));
    return { g, X, Y, ai, c, foes };
  };
  // 1. in its wind-up and shot at: the cast stays
  {
    const { g, ai, c, foes } = setup();
    cmd(g, 0, { t: 'cast', ids: [c.id], ab: 'shatter', x: foes[1].x, y: foes[1].y });
    for (let i = 0; i < 3 && !c.castAt; i++) step(g);
    assert.ok(c.castAt, 'winding up');
    const o = c.orders[0];
    c.lastHit = g.tick;
    step(g);
    const sent = [];
    tacticsOnly(g, 0, ai, (k) => { sent.push(k); applyCommand(g, 0, k); });
    assert.ok(c.orders.includes(o) && c.castAt, `cast kept (${JSON.stringify(sent.filter((k) => k.ids.includes(c.id)))})`);
  }
  // 2. in a fight without a cast: no focus-fire order for the caster
  {
    const { g, ai, c } = setup();
    c.lastHit = g.tick;
    step(g);
    const sent = [];
    tacticsOnly(g, 0, ai, (k) => sent.push(k));
    assert.ok(!sent.some((k) => k.t === 'attack' && k.target && k.ids.includes(c.id)), 'no focus fire for a caster');
  }
  // 3. badly hurt under fire (a Cantor heals by its shields): it walks out with the move of the retreat
  {
    const { g, ai, c } = setup();
    c.hp = 10; c.sh = 0; c.lastHit = g.tick;
    for (let i = 0; i < 20; i++) step(g);
    c.hp = 10; c.sh = 0; c.lastHit = g.tick;
    const sent = [];
    tacticsOnly(g, 0, ai, (k) => sent.push(k));
    assert.ok(sent.some((k) => k.t === 'move' && k.ids.includes(c.id)) && ai.mem.rt[c.id] !== undefined, `retreat (${JSON.stringify(sent)})`);
  }
});

test('cast order: a wind-up left behind by orders cleared elsewhere never lets the next cast skip its walk', () => {
  const { g, X, Y } = lab();
  const f = unit(g, 'f_fitter', 0, X, Y); f.en = 150;
  const r = unit(g, 'f_rifle', 0, X + 2, Y);
  cmd(g, 0, { t: 'cast', ids: [f.id], ab: 'brace', x: r.x, y: r.y });
  for (let i = 0; i < 3 && !f.castAt; i++) step(g);
  assert.ok(f.castAt);
  f.orders.length = 0; f.target = 0; // what a governor's or an automation's direct clear does
  run(g, 40);
  const far = unit(g, 'f_rifle', 0, X + 14, Y);
  cmd(g, 0, { t: 'cast', ids: [f.id], ab: 'brace', x: far.x, y: far.y, q: true });
  step(g);
  assert.equal(far.braceUntil, 0, 'no cast from 14 tiles');
  run(g, 200, () => far.braceUntil > 0);
  assert.ok(far.braceUntil > 0 && Math.hypot(f.x - far.x, f.y - far.y) <= ABILITIES.brace.range + TILE, 'cast after the walk');
});

test('cast order: pushed out of range during the wind-up, the caster walks back and winds up again (nothing paid)', () => {
  const { g, X, Y } = lab();
  const f = unit(g, 'f_fitter', 0, X, Y); f.en = 150;
  const r = unit(g, 'f_rifle', 0, X + 6, Y);
  cmd(g, 0, { t: 'cast', ids: [f.id], ab: 'brace', x: r.x, y: r.y });
  for (let i = 0; i < 3 && !f.castAt; i++) step(g);
  assert.ok(f.castAt);
  f.x -= 3 * TILE; // a blast or a crowd pushes it 3 tiles back
  run(g, 200, () => !f.castAt);
  assert.equal(f.en >= 75 && r.braceUntil === 0, true, 'not cast from out of range');
  run(g, 300, () => r.braceUntil > 0);
  assert.ok(r.braceUntil > 0, 'cast once back in range');
});

test('cast command: says why when every caster already holds that cast, or the queue is full', () => {
  const { g, X, Y } = lab();
  const f = unit(g, 'f_fitter', 0, X, Y); f.en = 150;
  const r = unit(g, 'f_rifle', 0, X + 9, Y);
  cmd(g, 0, { t: 'cast', ids: [f.id], ab: 'brace', x: r.x, y: r.y });
  g.events.length = 0;
  cmd(g, 0, { t: 'cast', ids: [f.id], ab: 'brace', x: r.x, y: r.y, q: true });
  assert.deepEqual(evs(g, 'err').map((e) => e.msg), ['Already casting']);
  const f2 = unit(g, 'f_fitter', 0, X, Y + 2); f2.en = 150;
  for (let i = 0; i < 16; i++) cmd(g, 0, { t: 'move', ids: [f2.id], x: at(X + (i % 3)), y: at(Y + 2), q: true });
  g.events.length = 0;
  cmd(g, 0, { t: 'cast', ids: [f2.id], ab: 'brace', x: r.x, y: r.y, q: true });
  assert.deepEqual(evs(g, 'err').map((e) => e.msg), ['Too many orders']);
});

test('the info card: a Rotted unit or structure shows the armour a hit meets now; Mending (an aura) is never listed', async () => {
  const { armorHTML, statusList } = await import('../src/client/hud.js');
  const { g, X, Y } = lab();
  const w = unit(g, 'f_walker', 0, X, Y);
  const t = building(g, 'f_turret', 0, X + 4, Y);
  const base = TYPES.f_walker.armor;
  assert.equal(armorHTML(g, w), `Armor <b>${base}</b>`);
  w.rotUntil = t.rotUntil = g.tick + sec(10);
  assert.equal(armorHTML(g, w), `Armor <b>${Math.max(0, base - 2)}</b> (${base}, Rotted)`);
  assert.equal(armorHTML(g, t), `Armor <b>${Math.max(0, TYPES.f_turret.armor - 2)}</b> (${TYPES.f_turret.armor}, Rotted)`);
  const th = unit(g, 't_spitter', 1, X, Y + 4);
  th.mendUntil = g.tick + AURA_LIFE; th.mendAmt = 1; th.searUntil = g.tick + sec(10);
  assert.deepEqual(statusList(th, g), [['Seared', 10]]);
});

test('descFor: a Chapter 2 roster turns the "(in Deep Tier also ...)" promise into what the battle allows (BACKLOG)', async () => {
  const { descFor, DESC } = await import('../src/client/hud.js');
  const { workshopKit } = await import('../src/campaign/ch2/setup.js');
  const P = (faction, i) => ({ name: `P${i}`, faction, team: i, color: '#fff', ai: null });
  // a real Chapter 2 seat (client-ui review): Workshop items Fitters, Crane and Long Barrels give the roster
  // [f_fitter, f_crane, f_breaker] and Long Barrels as research done at the start (res), never in the roster
  const kit = workshopKit({ workshop: { done: ['fitters', 'crane', 'barrels'] } });
  assert.deepEqual(kit.roster, ['f_fitter', 'f_crane', 'f_breaker']);
  assert.deepEqual(kit.res, ['f_barrels']);
  const mk = (seat0, tech = 'deep') => createGame({ seed: 5, map: 'duel', tech, players: [P('forge', 0), P('thorn', 1)], scenario: { seats: [{ start: 0, ...seat0 }, { start: 1 }] } });
  const g = mk({ roster: kit.roster, res: kit.res });
  assert.equal(g.players[0].up.f_barrels, 1);
  // no roster (skirmish, online, Chapter 1: the enemy seat here, a skirmish) and a Classic game: the text as written
  const sk = createGame({ seed: 5, map: 'duel', tech: 'deep', players: [P('forge', 0), P('thorn', 1)] });
  const classic = mk({ roster: kit.roster, res: kit.res }, 'classic');
  for (const t of ['f_foundry', 'f_barracks', 'f_armory', 'f_crane', 'f_turret', 't_taproot']) {
    assert.equal(descFor(sk, t, 0), DESC[t]);
    assert.equal(descFor(g, t), DESC[t]);
    assert.equal(descFor(classic, t, 0), DESC[t]);
  }
  // research the seat has is in this battle, not "Not in this battle" (the bug: Long Barrels was listed as absent)
  assert.equal(descFor(g, 'f_armory', 0), 'Researches weapon and armor upgrades. Unlocks Grenadiers. In this battle also: Fitters, Long Barrels. Not in this battle: Jackrigs, Afterburners, Quick Anchors, Fast Fuses.');
  assert.equal(descFor(g, 'f_foundry', 0), 'Builds Walkers. In this battle also: Breakers. Not in this battle: Jackrigs.');
  assert.equal(descFor(g, 'f_barracks', 0), 'Trains Riflemen and Grenadiers. In this battle also: Fitters.');
  // a tier-3 structure drops its own list (it said "builds Dockbarges" beside "Not in this battle: the Dockbarge")
  const crane = descFor(g, 'f_crane', 0);
  assert.equal(crane, 'Deep Tier. Heavy fabrication hall. In this battle: Breakers. Not in this battle: the Dockbarge, Weapons III, Armor III, Fast Fuses.');
  assert.doesNotMatch(crane, /builds Dockbarges/);
  // Weapons and Armor III the seat already has (a seat kit's `up` III) are in this battle, named for the faction
  g.players[0].up.w = 3; g.players[0].up.a = 3;
  assert.match(descFor(g, 'f_crane', 0), /In this battle: Breakers, Weapons III, Armor III\. Not in this battle: the Dockbarge, Fast Fuses\.$/);
  // a unit the roster locks but the seat fields (Quillfen lends two Jackrigs) is not called absent, anchored or not
  const lent = mk({ roster: kit.roster, res: kit.res, units: [['f_outrig', 2]] });
  assert.ok(lent.ents.some((e) => e.owner === 0 && e.t === 'f_outrig'), 'the loan is on the field');
  assert.equal(descFor(lent, 'f_foundry', 0), 'Builds Walkers. In this battle also: Breakers.');
  assert.doesNotMatch(descFor(lent, 'f_armory', 0), /Jackrigs/);
  for (const e of lent.ents) if (e.t === 'f_outrig') e.t = 'f_outrig_d';
  assert.equal(descFor(lent, 'f_foundry', 0), 'Builds Walkers. In this battle also: Breakers.');
  for (const e of lent.ents) if (e.t === 'f_outrig_d') e.dead = true;
  assert.equal(descFor(lent, 'f_foundry', 0), 'Builds Walkers. In this battle also: Breakers. Not in this battle: Jackrigs.');
  // every structure of every faction under an empty roster: no throw, no leftover promise, the tier-3 plain line
  const empty = mk({ roster: [] });
  for (const [t, T] of Object.entries(TYPES)) {
    if (T.kind !== 'building' || !DESC[t]) continue;
    const d = descFor(empty, t, 0);
    assert.doesNotMatch(d, /\(in Deep Tier also/, t);
  }
  assert.equal(descFor(g, 'f_turret', 0), DESC.f_turret);
  assert.equal(descFor(g, 'f_outrig', 0), DESC.f_outrig);
});
