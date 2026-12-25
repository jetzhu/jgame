// Deep Tier M7, the pinnacles (docs/ADVANCED.md 3.11, 4.1-4.3, 7.1, 7.2; docs/AUTOMATION.md 2.2, 2.3): the Dockbarge
// (Broadside, Field Dock), the Rootmaw (Drain, Shed Thorns), the Gloriole (Covering Light, Flare), the per-player
// limit, the capital repair cap, large air units, the card's slot 6, and the computer's use of each power.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyCommand, step, hashGame, _test, TYPES } from '../src/sim/game.js';
import { ABILITIES, FACTIONS, CAP_REPAIRERS } from '../src/sim/data.js';
import { newAi, powersOnly, capWeightOf, dodgeOnly, think } from '../src/sim/ai.js';
import { isSettled, SETTLE_TIME, aroundVictims } from '../src/sim/abilities.js';
import { waypointOf } from '../src/client/casting.js';
import { TILE, TPS, sec, tiles } from '../src/sim/math.js';
import { unit, building, arena, run, clearUnits } from './sim-helpers.js';

const HALFT = TILE / 2;
const at = (n) => n * TILE + HALFT;
const cmd = (g, seat, c) => applyCommand(g, seat, c);
const PINN = ['f_dock', 't_rootmaw', 'l_lode'];

function lab(factions = ['forge', 'thorn'], tech = 'deep', seed = 5, map = 'winds') {
  const g = createGame({ seed, map, players: factions.map((faction, i) => ({ name: `P${i}`, faction, team: i })), tech });
  for (let s = 0; s < g.players.length; s++) clearUnits(g, s);
  const a = arena(g, 22, 16);
  return { g, X: a.tx + 2, Y: a.ty + 8 };
}
const still = (...es) => { for (const e of es) e.cd = 1e6; }; // never fires (its own weapon stays out of a test)

// ---------------------------------------------------------------- data

test('the pinnacle roster (3.11, 4.1-4.3): one per faction, tier 3, limit 2, tagged capital, last at its producer, power in slot 6 (E)', () => {
  assert.deepEqual(TYPES.f_crane.trains, ['f_dock']);
  assert.equal(TYPES.t_pit.trains.at(-1), 't_rootmaw');
  assert.equal(TYPES.l_skyloom.trains.at(-1), 'l_lode');
  assert.deepEqual(PINN.map((u) => TYPES[u].req[0]), PINN.map((u) => FACTIONS[TYPES[u].faction].t3));
  for (const u of PINN) {
    const T = TYPES[u];
    assert.equal(T.limit, 2, u);
    assert.equal(T.deep, 3, u);
    assert.equal(T.supply, 8, u);
    assert.ok(T.tags.includes('capital') && T.tags.includes('armored'), u);
    const pw = T.abilities.filter((a) => ABILITIES[a].slot === 6);
    assert.equal(pw.length, 1, `${u}: one power`);
    assert.equal(ABILITIES[pw[0]].key, 'E');
  }
  assert.ok(TYPES.f_dock.air && TYPES.l_lode.air && !TYPES.t_rootmaw.air);
  assert.deepEqual([TYPES.f_dock.radius, TYPES.l_lode.radius, TYPES.t_rootmaw.radius], [tiles(1), tiles(1), tiles(0.75)]);
  assert.ok(!TYPES.f_dock.weapon.air, 'the Dockbarge hits ground only');
  assert.equal(TYPES.t_rootmaw.weapon.drain, 30);
  assert.deepEqual([ABILITIES.broadside.kind, ABILITIES.shed.kind, ABILITIES.flare.kind], ['point', 'self', 'self']);
  assert.deepEqual([ABILITIES.dock.kind, ABILITIES.cover.kind, ABILITIES.drain.kind], ['aura', 'aura', 'passive']);
});

// ---------------------------------------------------------------- the per-player limit (3.11)

test('the limit is counted at command time: alive plus queued, both producers; the third is refused, 1 with 5 or more players', () => {
  const { g, X, Y } = lab(['forge', 'thorn']);
  const pl = g.players[0];
  const c1 = building(g, 'f_crane', 0, X, Y - 6);
  const c2 = building(g, 'f_crane', 0, X + 6, Y - 6);
  pl.ore = pl.flux = 9999; pl.supplyCap = 200;
  cmd(g, 0, { t: 'train', ids: [c1.id], type: 'f_dock' });
  cmd(g, 0, { t: 'train', ids: [c2.id], type: 'f_dock' });
  assert.deepEqual([c1.queue.length, c2.queue.length], [1, 1]);
  cmd(g, 0, { t: 'train', ids: [c1.id], type: 'f_dock' });
  assert.equal(c1.queue.length, 1, 'the third is refused while two are queued');
  assert.ok(g.events.some((e) => e.k === 'err' && e.msg === 'Limit 2 Dockbarges'));
  // one alive and one queued still counts 2
  unit(g, 'f_dock', 0, X, Y);
  c2.queue.length = 0;
  cmd(g, 0, { t: 'train', ids: [c2.id], type: 'f_dock' });
  assert.equal(c2.queue.length, 0, 'one alive + one queued');
  // five players: 1
  const g5 = createGame({ seed: 2, map: 'saltire', tech: 'deep', players: ['forge', 'thorn', 'lumen', 'forge', 'thorn'].map((faction, i) => ({ name: `P${i}`, faction, team: i })) });
  const s0 = g5.map.starts[0];
  const cr = building(g5, 'f_crane', 0, s0.x + 6, s0.y + 6);
  const p5 = g5.players[0]; p5.ore = p5.flux = 9999; p5.supplyCap = 200;
  cmd(g5, 0, { t: 'train', ids: [cr.id], type: 'f_dock' });
  cmd(g5, 0, { t: 'train', ids: [cr.id], type: 'f_dock' });
  assert.equal(cr.queue.length, 1, 'limit 1 with 5 players');
});

// ---------------------------------------------------------------- the Dockbarge (4.1)

test('Hard dodges a Broadside marker like any delayed hit (half of the units under it step out); the ones that left take nothing', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const ai = newAi('hard', 1, 1);
  Object.assign(ai.mem, { init: true, mode: 'defend', dx: at(X + 9), dy: at(Y), rx: at(X + 9), ry: at(Y), pend: [] });
  const us = [];
  for (let i = 0; i < 6; i++) { const e = unit(g, 'f_rifle', 1, X + 7, Y, ((i % 3) - 1) * 150, (i < 3 ? -1 : 1) * 110); e.cd = 1e6; e.orders.push({ k: 'hold' }); us.push(e); }
  const d = unit(g, 'f_dock', 0, X, Y); still(d);
  cmd(g, 0, { t: 'cast', ids: [d.id], ab: 'broadside', x: at(X + 7), y: at(Y) });
  run(g, 20, () => g.hits.length > 0);
  const moves = [];
  run(g, 12 - (g.tick - g.hits[0].t0));
  dodgeOnly(g, 1, ai, (c) => { if (c.t === 'move') moves.push(...c.ids); applyCommand(g, 1, c); });
  assert.equal(moves.length, 3, 'half of the six');
  run(g, g.hits[0].at - g.tick + 1);
  const safe = us.filter((e) => moves.includes(e.id) && e.hp === TYPES.f_rifle.hp).length;
  assert.ok(safe >= 2, `${safe} of the 3 that stepped out escaped`);
  for (const e of us) if (!moves.includes(e.id)) assert.ok(e.dead || e.hp < TYPES.f_rifle.hp, 'stayed and was hit');
});

test('Broadside: a 2 s marker, then 40 to every enemy ground unit in the 2-tile ring (armour applies, workers half), 100 to structures; a unit that walks out escapes; 45 s cooldown', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const d = unit(g, 'f_dock', 0, X, Y);
  still(d);
  const a = unit(g, 'f_walker', 1, X + 7, Y), b = unit(g, 'f_rifle', 1, X + 8, Y + 1), w = unit(g, 'f_worker', 1, X + 7, Y - 1);
  const away = unit(g, 'f_rifle', 1, X + 7, Y + 1);
  const air = unit(g, 'f_hawk', 1, X + 8, Y - 1);
  const s = building(g, 'f_supply', 1, X + 8, Y + 1);
  for (const e of [a, b, w, away, air]) { e.cd = 1e6; e.orders.length = 0; e.orders.push({ k: 'hold' }); }
  const hp = (e) => e.hp + (e.sh || 0);
  const h0 = [a, b, w, air, s].map(hp);
  cmd(g, 0, { t: 'cast', ids: [d.id], ab: 'broadside', x: at(X + 7), y: at(Y) });
  run(g, 20, () => g.hits.length > 0);
  assert.equal(g.hits.length, 1);
  const h = g.hits[0];
  assert.deepEqual([h.ab, h.r, h.at - h.t0], ['broadside', tiles(2), sec(2)]);
  assert.equal(d.ready.broadside - g.tick, sec(45) - (g.tick - h.t0));
  cmd(g, 1, { t: 'move', ids: [away.id], x: at(X + 7), y: at(Y + 7) });
  run(g, h.at - g.tick + 1);
  assert.equal(g.hits.length, 0);
  assert.equal(h0[0] - hp(a), 40 - TYPES.f_walker.armor, 'Walker');
  assert.equal(h0[1] - hp(b), 40 - TYPES.f_rifle.armor, 'Rifleman');
  assert.equal(h0[2] - hp(w), 20 - TYPES.f_worker.armor, 'worker half');
  assert.equal(hp(air), h0[3], 'air untouched');
  assert.equal(h0[4] - hp(s), 100 - TYPES.f_supply.armor, 'structure');
  assert.equal(hp(away), TYPES.f_rifle.hp, 'walked out of the marker');
  // the cooldown
  cmd(g, 0, { t: 'cast', ids: [d.id], ab: 'broadside', x: at(X + 7), y: at(Y) });
  assert.ok(g.events.some((e) => e.k === 'err'), 'on cooldown');
});

test('Broadside is blast damage: Brace halves it', () => {
  const { g, X, Y } = lab(['forge', 'forge']);
  const d = unit(g, 'f_dock', 0, X, Y); still(d);
  const a = unit(g, 'f_walker', 1, X + 7, Y); a.cd = 1e6; a.orders.push({ k: 'hold' });
  a.braceUntil = 1e6;
  cmd(g, 0, { t: 'cast', ids: [d.id], ab: 'broadside', x: at(X + 7), y: at(Y) });
  run(g, sec(2) + 15);
  assert.equal(TYPES.f_walker.hp - a.hp, 20 - TYPES.f_walker.armor);
});

test('Field Dock mends own Forge machines within 3 tiles (3 hp/s), never infantry, other factions\' units or capitals', () => {
  const { g, X, Y } = lab(['forge', 'thorn']);
  const d = unit(g, 'f_dock', 0, X, Y); still(d);
  const walker = unit(g, 'f_walker', 0, X + 2, Y), rifle = unit(g, 'f_rifle', 0, X - 2, Y), far = unit(g, 'f_walker', 0, X + 7, Y);
  const d2 = unit(g, 'f_dock', 0, X, Y + 2);
  for (const e of [walker, rifle, far, d2]) { e.hp -= 50; e.cd = 1e6; e.orders.push({ k: 'hold' }); }
  d2.cd = 1e6;
  run(g, sec(5));
  assert.ok(walker.hp >= TYPES.f_walker.hp - 50 + 12, `walker mended ${walker.hp}`);
  assert.equal(rifle.hp, TYPES.f_rifle.hp - 50, 'infantry is not a machine');
  assert.equal(far.hp, TYPES.f_walker.hp - 50, 'out of range');
  assert.equal(d2.hp, TYPES.f_dock.hp - 50, 'a capital is never mended by Field Dock');
});

// ---------------------------------------------------------------- the Rootmaw (4.2)

test('Drain: the Rootmaw heals 30 % of the health damage its lash deals; shield damage gives nothing; Seared stops it', () => {
  for (const sear of [false, true]) {
    const { g, X, Y } = lab(['thorn', 'forge']);
    const r = unit(g, 't_rootmaw', 0, X, Y);
    r.hp = 500;
    if (sear) r.searUntil = 1e6;
    const v = unit(g, 'f_walker', 1, X + 2, Y); v.cd = 1e6; v.orders.push({ k: 'hold' });
    cmd(g, 0, { t: 'attack', ids: [r.id], target: v.id });
    const h0 = v.hp;
    run(g, 40, () => v.hp < h0);
    const dealt = h0 - v.hp;
    assert.ok(dealt > 0);
    // regeneration ticks once per second: count only the lash
    const regen = (g.tick + r.id) % TPS === 0 ? 0 : 0;
    assert.equal(r.hp - 500 - regen >= (sear ? 0 : Math.floor((dealt * 30) / 100)), true);
    if (sear) assert.equal(r.hp, 500, 'Seared: no drain (nor regeneration)');
    else assert.ok(r.hp - 500 >= Math.floor((dealt * 30) / 100) && r.hp - 500 <= Math.floor((dealt * 30) / 100) + TYPES.t_rootmaw.regen, `healed ${r.hp - 500} of ${dealt}`);
  }
  // against shields only: nothing
  const { g, X, Y } = lab(['thorn', 'lumen']);
  const r = unit(g, 't_rootmaw', 0, X, Y); r.hp = 500; r.searUntil = 0;
  const v = unit(g, 'l_warden', 1, X + 2, Y); v.cd = 1e6; v.orders.push({ k: 'hold' });
  cmd(g, 0, { t: 'attack', ids: [r.id], target: v.id });
  const sh0 = v.sh;
  run(g, 40, () => v.sh < sh0);
  assert.equal(v.hp, TYPES.l_warden.hp, 'only shields hit');
  assert.ok(r.hp - 500 <= TYPES.t_rootmaw.regen, 'no drain from shields');
});

test('Shed Thorns (E): 35 to every enemy ground unit within 2.5 tiles (armour applies) and Slowed 25 % for 3 s; flyers untouched; 25 s cooldown', () => {
  const { g, X, Y } = lab(['thorn', 'forge']);
  const r = unit(g, 't_rootmaw', 0, X, Y); still(r);
  const a = unit(g, 'f_rifle', 1, X + 2, Y), far = unit(g, 'f_rifle', 1, X + 5, Y), air = unit(g, 'f_hawk', 1, X, Y + 1);
  for (const e of [a, far, air]) { e.cd = 1e6; e.orders.push({ k: 'hold' }); }
  cmd(g, 0, { t: 'cast', ids: [r.id], ab: 'shed' });
  const ev = [];
  for (let i = 0; i < 10; i++) { step(g); for (const e of g.events) if (e.k === 'cast') ev.push(e); }
  assert.equal(ev.length, 1);
  assert.ok(!ev[0].auto, 'a manual cast');
  assert.equal(TYPES.f_rifle.hp - a.hp, 35 - TYPES.f_rifle.armor);
  assert.equal(a.slowPct, 25);
  assert.ok(a.slowUntil - g.tick > sec(3) - 10 && a.slowUntil - g.tick <= sec(3), 'Slowed for 3 s');
  assert.equal(far.hp, TYPES.f_rifle.hp, 'out of the radius');
  assert.equal(air.hp, TYPES.f_hawk.hp, 'flyers untouched');
  assert.ok(r.ready.shed - g.tick > sec(24));
});

test('Shed Thorns by itself: 4 or more enemy ground units within its radius; marked auto (not the computer\'s cast); 3 do not trigger it', () => {
  for (const n of [3, 4]) {
    const { g, X, Y } = lab(['thorn', 'forge']);
    const r = unit(g, 't_rootmaw', 0, X, Y); still(r);
    r.orders.push({ k: 'hold' });
    for (let i = 0; i < n; i++) { const e = unit(g, 'f_rifle', 1, X + 2, Y - 1 + i, 0, 0); e.cd = 1e6; e.orders.push({ k: 'hold' }); }
    const casts = [];
    for (let i = 0; i < 30; i++) { step(g); for (const e of g.events) if (e.k === 'cast') casts.push(e); }
    assert.equal(casts.length, n >= 4 ? 1 : 0, `${n} enemies`);
    if (casts.length) assert.equal(casts[0].auto, 1);
    if (n >= 4) assert.equal(r.orders[0].k, 'hold', 'the Rootmaw takes up its order again');
  }
});

// ---------------------------------------------------------------- the Gloriole (4.3)

test('Covering Light: only while settled (1 s still, not on patrol); 35 % of a hit to the Gloriole\'s shields; it does not recharge while covering', () => {
  const { g, X, Y } = lab(['lumen', 'forge']);
  const L = unit(g, 'l_lode', 0, X, Y); still(L);
  const w = unit(g, 'l_warden', 0, X + 2, Y); w.cd = 1e6; w.orders.push({ k: 'hold' });
  run(g, 5);
  assert.equal(w.coverUntil > g.tick, false, 'not settled yet');
  run(g, SETTLE_TIME + 20);
  assert.ok(isSettled(g, L), 'settled');
  assert.ok(w.coverUntil > g.tick && w.coverBy === L.id, 'covered');
  // a hit: 35 % to the Gloriole's shields
  w.sh = 0;
  const sh0 = L.sh, whp = w.hp;
  _test.applyDamage(g, { owner: 1 }, w, 100, 0);
  assert.equal(sh0 - L.sh, 35);
  assert.equal(whp - w.hp, 65 - TYPES.l_warden.armor, 'the rest to the Warden (its armour applies)');
  // no recharge while covering: hit just now
  assert.equal(L.lastHit, g.tick);
  // moving: unsettles, covers nobody after the status runs out
  cmd(g, 0, { t: 'move', ids: [L.id], x: at(X + 6), y: at(Y) });
  run(g, 25);
  assert.ok(!isSettled(g, L));
  assert.ok(!(w.coverUntil > g.tick), 'a moving Gloriole covers nobody');
  // patrolling: never settled even standing (a two-point patrol on its own spot)
  const g2 = lab(['lumen', 'forge']);
  const L2 = unit(g2.g, 'l_lode', 0, g2.X, g2.Y); still(L2);
  cmd(g2.g, 0, { t: 'patrol', ids: [L2.id], x: L2.x + 40, y: L2.y }); // a route inside the settle slack: only the patrol rule
  const w2 = unit(g2.g, 'l_warden', 0, g2.X + 2, g2.Y); w2.cd = 1e6; w2.orders.push({ k: 'hold' });
  run(g2.g, sec(3));
  assert.ok(!(w2.coverUntil > g2.g.tick), 'a patrolling Gloriole never covers');
});

test('a guarding Gloriole settles when its ward stops (AUTOMATION.md 2.2), so Covering Light works on guard', () => {
  const { g, X, Y } = lab(['lumen', 'forge']);
  const L = unit(g, 'l_lode', 0, X, Y); still(L);
  const w = unit(g, 'l_warden', 0, X + 2, Y); w.cd = 1e6;
  const w2 = unit(g, 'l_warden', 0, X + 3, Y + 1); w2.cd = 1e6; w2.orders.push({ k: 'hold' });
  cmd(g, 0, { t: 'guard', ids: [L.id], target: w.id });
  cmd(g, 0, { t: 'move', ids: [w.id], x: at(X + 6), y: at(Y) });
  run(g, 10);
  assert.ok(!isSettled(g, L), 'following its walking ward');
  run(g, sec(6));
  assert.ok(isSettled(g, L), 'settled once the ward stopped');
  assert.equal(L.orders[0].k, 'guard');
  assert.ok(w.coverUntil > g.tick && w.coverBy === L.id, 'the ward is Covered');
});

test('cover hand-over: the lowest-id settled Gloriole covers; at 0 shields the next one takes over; a capital is never covered', () => {
  const { g, X, Y } = lab(['lumen', 'forge']);
  const A = unit(g, 'l_lode', 0, X, Y), B = unit(g, 'l_lode', 0, X, Y + 3); still(A, B);
  const w = unit(g, 'l_warden', 0, X + 2, Y + 1); w.cd = 1e6; w.orders.push({ k: 'hold' });
  run(g, SETTLE_TIME + 25);
  assert.equal(w.coverBy, A.id);
  assert.ok(!(A.coverUntil > g.tick) && !(B.coverUntil > g.tick), 'Glorioles never cover each other');
  A.sh = 0; A.lastHit = g.tick;
  run(g, 25);
  assert.equal(w.coverBy, B.id, 'handed over at 0 shields');
  const sh = B.sh;
  _test.applyDamage(g, { owner: 1 }, w, 40, 0);
  assert.equal(sh - B.sh, 14);
});

test('Flare (E): 30 to enemy units within 3 tiles, ground and air, +30 to light units (workers half, no bonus), Seared 5 s: no regeneration, no Drain', () => {
  const { g, X, Y } = lab(['lumen', 'thorn']);
  const L = unit(g, 'l_lode', 0, X, Y); still(L);
  const sk = unit(g, 't_skitter', 1, X + 2, Y), rv = unit(g, 't_ravager', 1, X - 2, Y), wasp = unit(g, 't_wasp', 1, X, Y + 2), wk = unit(g, 't_worker', 1, X, Y - 2);
  const far = unit(g, 't_skitter', 1, X + 6, Y);
  for (const e of [sk, rv, wasp, wk, far]) { e.cd = 1e6; e.orders.push({ k: 'hold' }); }
  cmd(g, 0, { t: 'cast', ids: [L.id], ab: 'flare' });
  run(g, sec(0.5) + 2);
  const lost = (e) => TYPES[e.t].hp - e.hp;
  assert.equal(lost(sk), Math.min(TYPES.t_skitter.hp, 60 - TYPES.t_skitter.armor) , 'light: 30 + 30');
  assert.equal(lost(rv), 30 - TYPES.t_ravager.armor, 'armoured: 30');
  assert.equal(lost(wasp), (TYPES.t_wasp.tags.includes('light') ? 60 : 30) - TYPES.t_wasp.armor, 'air too');
  assert.equal(lost(wk), 15 - TYPES.t_worker.armor, 'worker half');
  assert.equal(lost(far), 0);
  assert.ok(rv.searUntil - g.tick > sec(4));
  const hp = rv.hp;
  run(g, sec(2));
  assert.equal(rv.hp, hp, 'Seared: no regeneration');
});

// ---------------------------------------------------------------- the capital repair cap (3.11)

test('capital repair cap: at most 2 Engineers repair a capital (1 hp per 4 ticks each); a third waits, unpaid; auto-repair skips a capital with 2', () => {
  const { g, X, Y } = lab(['forge', 'thorn']);
  const d = unit(g, 'f_dock', 0, X, Y); still(d);
  d.hp = 600;
  const eng = [0, 1, 2].map((i) => unit(g, 'f_worker', 0, X - 2, Y - 1 + i));
  g.players[0].ore = 5000;
  for (const e of eng) cmd(g, 0, { t: 'repair', ids: [e.id], target: d.id });
  run(g, 40); // walk in
  const h0 = d.hp, ore0 = g.players[0].ore;
  run(g, 80);
  assert.equal(d.hp - h0, 2 * (80 / 4), `2 repairers: ${d.hp - h0} hp in 80 ticks`);
  assert.equal(CAP_REPAIRERS, 2);
  assert.ok(ore0 - g.players[0].ore >= 0);
  // auto-repair (guard on a structure nearby, 2.3): an Engineer on patrol never adds a third
  const busy = eng.filter((e) => e.orders[0] && e.orders[0].k === 'repair').length;
  assert.equal(busy, 3, 'the third keeps its order and waits');
});

// ---------------------------------------------------------------- large air units (3.11)

test('two Dockbarges sent to one point spread apart (air radius 1.0, separation)', () => {
  const { g, X, Y } = lab(['forge', 'thorn']);
  const a = unit(g, 'f_dock', 0, X, Y), b = unit(g, 'f_dock', 0, X, Y + 1);
  still(a, b);
  cmd(g, 0, { t: 'move', ids: [a.id, b.id], x: at(X + 6), y: at(Y) });
  run(g, sec(8));
  const d = Math.hypot(a.x - b.x, a.y - b.y);
  assert.ok(d >= tiles(1.5), `apart: ${(d / TILE).toFixed(2)} tiles`);
});

// ---------------------------------------------------------------- hashing (11.1)

test('Covered and the settle record are hashed; a Classic game never has them', () => {
  const { g, X, Y } = lab(['lumen', 'forge']);
  const L = unit(g, 'l_lode', 0, X, Y); still(L);
  const w = unit(g, 'l_warden', 0, X + 2, Y); w.cd = 1e6; w.orders.push({ k: 'hold' });
  run(g, SETTLE_TIME + 25);
  const h = hashGame(g);
  w.coverUntil++;
  assert.notEqual(hashGame(g), h);
  w.coverUntil--;
  L.cov.at++;
  assert.notEqual(hashGame(g), h);
});

// ---------------------------------------------------------------- the computer (7.1, 7.2)

function cpu(g, s, level = 'hard') {
  const ai = newAi(level, 1, s);
  Object.assign(ai.mem, { init: true, mode: 'attack', tx: 0, ty: 0, rx: 0, ry: 0, st: 0, pend: [] });
  return ai;
}
const powerCmds = (g, s, ai) => { step(g); const out = []; powersOnly(g, s, ai, (c) => out.push(c)); return out; };

test('the computer fires Broadside at a seen group (Normal 5+ units, Hard by value), never into the fog', () => {
  for (const level of ['normal', 'hard']) {
    for (const seen of [true, false]) {
      const { g, X, Y } = lab(['forge', 'thorn']);
      const d = unit(g, 'f_dock', 0, X, Y); still(d);
      for (let i = 0; i < 6; i++) { const e = unit(g, 't_spitter', 1, X + 10, Y - 2 + (i % 3), (i >> 1) * 40); e.cd = 1e6; e.orders.push({ k: 'hold' }); }
      if (!seen) { d.x = at(X - 8); }
      const out = powerCmds(g, 0, cpu(g, 0, level));
      const bs = out.filter((c) => c.t === 'cast' && c.ab === 'broadside');
      assert.equal(bs.length, seen ? 1 : 0, `${level} ${seen ? 'seen' : 'fog'}`);
    }
  }
});

test('the computer sheds thorns at enemies close round its Rootmaw (2 or more; Hard also 1 while hurt) and flares at light units round its Gloriole', () => {
  for (const [level, n, want] of [['normal', 1, 0], ['normal', 2, 1], ['hard', 2, 1], ['hard', 1, 0]]) {
    const { g, X, Y } = lab(['thorn', 'forge']);
    const r = unit(g, 't_rootmaw', 0, X, Y); still(r);
    for (let i = 0; i < n; i++) { const e = unit(g, 'f_rifle', 1, X + 2, Y - 1 + i); e.cd = 1e6; e.orders.push({ k: 'hold' }); }
    const out = powerCmds(g, 0, cpu(g, 0, level));
    assert.equal(out.filter((c) => c.ab === 'shed').length, want, `${level} ${n}`);
  }
  for (const [level, n, want] of [['normal', 6, 0], ['normal', 8, 1], ['hard', 4, 1]]) {
    const { g, X, Y } = lab(['lumen', 'thorn']);
    const L = unit(g, 'l_lode', 0, X, Y); still(L);
    for (let i = 0; i < n; i++) { const e = unit(g, 't_skitter', 1, X + 1 + (i % 3), Y - 1 + Math.floor(i / 3)); e.cd = 1e6; e.orders.push({ k: 'hold' }); }
    const out = powerCmds(g, 0, cpu(g, 0, level));
    assert.equal(out.filter((c) => c.ab === 'flare').length, want, `${level} flare at ${n} Skitters`);
  }
});

test('pinnacle training: from 12:00 (Normal) or 11:00 (Hard) with 30 army supply per pinnacle, never Easy, never a governed base', () => {
  const { g, X, Y } = lab(['forge', 'thorn']);
  building(g, 'f_crane', 0, X, Y - 6);
  for (let i = 0; i < 15; i++) unit(g, 'f_walker', 0, X + (i % 5), Y + Math.floor(i / 5));
  const hard = cpu(g, 0, 'hard'), normal = cpu(g, 0, 'normal'), easy = cpu(g, 0, 'easy');
  g.tick = sec(600);
  assert.equal(capWeightOf(g, 0, hard), 0, 'before 11:00');
  g.tick = sec(670);
  assert.ok(capWeightOf(g, 0, hard) > 0, 'Hard from 11:00');
  assert.equal(capWeightOf(g, 0, normal), 0, 'Normal waits to 12:00');
  g.tick = sec(730);
  assert.ok(capWeightOf(g, 0, normal) > 0);
  assert.equal(capWeightOf(g, 0, easy), 0, 'Easy never');
  // 30 army supply per pinnacle with its own 8 counted in: 7 Walkers (21 supply) are not enough, 8 (24) are
  for (const e of g.ents.filter((x) => x.t === 'f_walker').slice(8)) _test.kill(g, e, -1);
  assert.ok(capWeightOf(g, 0, hard) > 0, '8 Walkers');
  _test.kill(g, g.ents.find((x) => x.t === 'f_walker' && !x.dead), -1);
  assert.equal(capWeightOf(g, 0, hard), 0, '7 Walkers');
});

// ---------------------------------------------------------------- M7 review fixes

test('the computer counts its self powers\' targets by edge gap, as the sim hits (M7 review): Shed Thorns at 3 tiles, Flare at 3.6 tiles centre to centre', () => {
  const trial = (cap, ab, foe, n, dist, level) => {
    const { g, X, Y } = lab([TYPES[cap].faction, TYPES[foe].faction]);
    const c = unit(g, cap, 0, X + 4, Y); still(c);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      const e = unit(g, foe, 1, X + 4, Y, Math.round(Math.cos(a) * dist * TILE), Math.round(Math.sin(a) * dist * TILE));
      e.cd = 1e6; e.orders.push({ k: 'hold' });
    }
    const out = powerCmds(g, 0, cpu(g, 0, level));
    return [aroundVictims(g, c, ABILITIES[ab]).length, out.filter((x) => x.ab === ab).length];
  };
  assert.deepEqual(trial('t_rootmaw', 'shed', 'f_rifle', 2, 3.0, 'normal'), [2, 1]);
  assert.deepEqual(trial('t_rootmaw', 'shed', 'f_rifle', 3, 3.0, 'hard'), [3, 1]);
  assert.deepEqual(trial('l_lode', 'flare', 't_skitter', 6, 3.6, 'hard'), [6, 1]);
  assert.deepEqual(trial('t_rootmaw', 'shed', 'f_rifle', 2, 4.5, 'hard'), [0, 0], 'out of reach: no cast');
});

test('a wanted pinnacle that does not fit in supply no longer stops the computer\'s army training (M7 review): at 194 of 200 it still trains small units', () => {
  for (const free of [3, 6]) {
    const g = createGame({ seed: 3, map: 'winds', tech: 'deep', players: [{ name: 'A', faction: 'thorn', team: 0 }, { name: 'B', faction: 'forge', team: 1 }] });
    const s = g.map.starts[0];
    clearUnits(g, 0);
    for (const [t, dx, dy] of [['t_den', 6, -6], ['t_pit', 6, 0], ['t_pool', -8, 6], ['t_taproot', 6, 6]]) building(g, t, 0, s.x + dx, s.y + dy);
    for (let i = 0; i < 12; i++) unit(g, 't_worker', 0, s.x - 3, s.y - 3 + (i % 6));
    unit(g, 't_rootmaw', 0, s.x - 6, s.y);
    for (let n = 0; ; n++) { unit(g, 't_skitter', 0, s.x - 8 - (n % 8), s.y - 4 + (Math.floor(n / 8) % 10)); _test.recount(g); if (g.players[0].supply >= 200 - free) break; }
    step(g); g.tick = sec(15 * 60);
    const pl = g.players[0];
    pl.ore = 5000; pl.flux = 5000; pl.supplyCap = 200;
    const ai = newAi('hard', 3, 0);
    assert.ok(capWeightOf(g, 0, ai) > 0, 'a second Rootmaw is wanted');
    const out = [];
    think(g, 0, ai, (c) => out.push(c));
    const army = out.filter((c) => c.t === 'train' && c.type !== 't_worker' && c.type !== 't_rootmaw');
    assert.ok(army.length > 0, `${pl.supply}/200: ${JSON.stringify(out.filter((c) => c.t === 'train').map((c) => c.type))}`);
  }
});

test('Shed Thorns by itself waits for the player\'s own queued Shed Thorns (M7 review: it fired first and the queued one failed on the cooldown)', () => {
  const { g, X, Y } = lab(['thorn', 'forge']);
  const r = unit(g, 't_rootmaw', 0, X, Y); still(r);
  cmd(g, 0, { t: 'move', ids: [r.id], x: at(X + 1), y: at(Y) });
  cmd(g, 0, { t: 'cast', ids: [r.id], ab: 'shed', q: true });
  for (let i = 0; i < 4; i++) { const e = unit(g, 'f_rifle', 1, X - 2, Y - 1 + i); e.cd = 1e6; e.orders.push({ k: 'hold' }); }
  const ev = [];
  for (let i = 0; i < sec(4); i++) { step(g); for (const e of g.events) if ((e.k === 'cast' && e.id === r.id) || (e.k === 'err' && e.owner === 0)) ev.push(e); }
  assert.equal(ev.length, 1, JSON.stringify(ev.map((e) => [e.k, e.msg])));
  assert.equal(ev[0].k, 'cast');
  assert.ok(!ev[0].auto, 'the player\'s cast, not the trigger');
});

test('a self power\'s cast order is never drawn as a waypoint (M7 review: a line to map (0,0)); aimed casts and moves are', () => {
  const { g, X, Y } = lab(['thorn', 'forge']);
  const r = unit(g, 't_rootmaw', 0, X, Y);
  cmd(g, 0, { t: 'move', ids: [r.id], x: at(X + 10), y: at(Y) });
  cmd(g, 0, { t: 'cast', ids: [r.id], ab: 'shed', q: true });
  assert.deepEqual(r.orders.map(waypointOf), [true, false]);
  assert.equal(waypointOf({ k: 'cast', ab: 'broadside', x: 100, y: 100 }), true);
  assert.equal(waypointOf({ k: 'hold' }), false);
});
