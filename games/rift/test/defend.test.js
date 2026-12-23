// Base Autonomy, level 2 Defend (docs/AUTOMATION.md 5.2-5.7, 7.1, 8.5 A3 gates): producer and tower caps, the garrison
// and its controller, the seen memory (no map-hack), level changes, the 3-base limit, flux in the ledgers, the hook
// guards, and the raid lab (a Defend base repels a small raid for every faction pairing on three maps).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, applyCommand, hashGame, _test, TYPES, FACTIONS } from '../src/sim/game.js';
import { TILE, TPS } from '../src/sim/math.js';
import { GOV, PRODUCER, isGov, ledgerView, baseResources, seenRefresh, inSight } from '../src/sim/gov.js';
import { govLines, nowText, govMessage } from '../src/client/govview.js';
import { raid } from '../scripts/raidlab.mjs';
import { run, hub, newGame } from './sim-helpers.js';

const isWorker = (e) => TYPES[e.t].tags.includes('worker');
const workers = (g, s) => g.ents.filter((e) => !e.dead && e.owner === s && e.orders && isWorker(e));
const errsOf = (g, s = 0) => g.events.filter((e) => e.k === 'err' && e.owner === s);
const tagged = (g, h) => g.ents.filter((e) => !e.dead && e.gov === h.id);
const garrisonOf = (g, h) => tagged(g, h).filter((e) => e.orders && !isWorker(e) && TYPES[e.t].weapon);

function expansion(g, seat = 0) {
  const s = g.map.starts[seat];
  const bases = g.map.bases.filter((b) => !g.map.starts.some((t) => t.x === b.x && t.y === b.y));
  bases.sort((a, b) => ((a.x - s.x) ** 2 + (a.y - s.y) ** 2) - ((b.x - s.x) ** 2 + (b.y - s.y) ** 2));
  return bases[0];
}

/** seat 0 with a finished second main building at its nearest expansion, 12 of its workers mining there */
function defendBase(map, fac, { seed = 1, tech, players, workersAt = 12, foe = 'forge' } = {}) {
  const g = createGame({ seed, map, players: players || [{ name: 'P0', faction: fac }, { name: 'P1', faction: foe }], ...(tech ? { tech } : {}) });
  g.rethrow = true;
  const B = expansion(g);
  const h = _test.spawnBuilding(g, FACTIONS[fac].hub, 0, B.x - 2, B.y - 2, true);
  _test.recount(g);
  const pl = g.players[0];
  // more workers for the base (the start gives 6): spawned at the main hub, sent to the base's ore
  const main = hub(g, 0);
  for (let i = workers(g, 0).length; i < workersAt; i++) _test.spawnUnit(g, FACTIONS[fac].worker, 0, main.x + TILE * 3, main.y + TILE * (i % 3));
  _test.recount(g);
  const res = baseResources(g, h).res;
  workers(g, 0).slice(0, workersAt).forEach((w, i) => applyCommand(g, 0, { t: 'gather', ids: [w.id], target: res[i % res.length] }));
  return { g, h, pl, main };
}

/** every ledger invariant for every seat, ore and flux (5.3): earmarks within 0 and the cap, sum <= bank, spent <= got */
function ledgerOk(g, where, afterCmd = false) {
  for (const pl of g.players) {
    if (!pl.govs) continue;
    if (afterCmd) {
      const v = ledgerView(g, pl.seat);
      assert.ok(v.ore <= Math.max(0, pl.ore) && v.flux <= Math.max(0, pl.flux), `${where}: clamped view within the bank`);
      continue;
    }
    let o = 0, f = 0;
    for (const id of pl.govs) {
      const G = g.byId.get(id).gov;
      assert.ok(Number.isInteger(G.ore) && G.ore >= 0 && G.ore <= GOV.cap[G.lv], `${where}: ore earmark ${G.ore}`);
      assert.ok(Number.isInteger(G.flux) && G.flux >= 0 && G.flux <= GOV.capF[G.lv], `${where}: flux earmark ${G.flux}`);
      assert.ok(G.spent <= G.got, `${where}: ore spent ${G.spent} <= got ${G.got}`);
      assert.ok(G.spentF <= G.gotF, `${where}: flux spent ${G.spentF} <= got ${G.gotF}`);
      o += G.ore; f += G.flux;
    }
    assert.ok(o <= Math.max(0, pl.ore), `${where}: ore earmarks ${o} <= bank ${pl.ore}`);
    assert.ok(f <= Math.max(0, pl.flux), `${where}: flux earmarks ${f} <= bank ${pl.flux}`);
  }
}

for (const fac of ['forge', 'thorn', 'lumen']) {
  test(`${fac}: Defend builds one producer, one tower (a second only after an attack), a 12-supply garrison on guard, all inside the base area, never a main building or research, no err`, () => {
    for (const map of ['duel', 'crossing', 'folds']) {
      const { g, h, pl } = defendBase(map, fac);
      pl.ore = 600; pl.flux = 200;
      applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 2 });
      applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100, flux: 50 });
      applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100, flux: 50 });
      assert.deepEqual(errsOf(g), [], `${map}: switching on raises nothing`);
      assert.equal(h.gov.lv, 2);
      const errs = [], built = [];
      let research = 0;
      for (let t = 0; t < 7 * 60 * TPS; t++) {
        step(g);
        for (const e of g.events) {
          if ((e.k === 'err' && e.owner === 0) || (e.k === 'gov' && e.m === 'error')) errs.push(e);
          if (e.k === 'placed' && e.gov) built.push(e.t);
        }
        if (g.ents.some((e) => !e.dead && e.owner === 0 && e.res)) research++;
      }
      assert.deepEqual(errs, [], `${map}: no err, no governor error`);
      assert.equal(research, 0, `${map}: never researches`);
      const bld = tagged(g, h).filter((e) => !e.orders);
      const P = bld.filter((e) => e.t === PRODUCER[fac]), T = bld.filter((e) => TYPES[e.t].tags.includes('tower'));
      assert.equal(P.length, 1, `${map}: one ${PRODUCER[fac]}`);
      assert.equal(T.length, 1, `${map}: one tower before any attack`);
      assert.ok(!built.some((t) => TYPES[t].tags.includes('hub')), `${map}: never a main building`);
      for (const e of bld) {
        const [w, hh] = TYPES[e.t].size;
        for (const [cx, cy] of [[e.tx, e.ty], [e.tx + w - 1, e.ty + hh - 1]]) assert.ok(inSight(h, TYPES[h.t].sight, cx * TILE, cy * TILE), `${map}: ${e.t} inside the base area`);
      }
      const gar = garrisonOf(g, h);
      const sup = gar.reduce((n, u) => n + TYPES[u.t].supply, 0);
      assert.ok(sup >= GOV.garrison - 1 && sup <= GOV.garrison, `${map}: garrison ${sup} supply`);
      assert.ok(gar.every((u) => u.orders[0] && u.orders[0].k === 'guard' && u.orders[0].target === h.id), `${map}: on guard at the hub`);
      assert.ok(gar.every((u) => TYPES[PRODUCER[fac]].trains.includes(u.t)), `${map}: trained at its producer`);
      assert.equal(h.gov.gs, sup);
      const L = govLines(g, 0, h);
      assert.match(L.counts, new RegExp(`Garrison ${sup}/12 supply`));
      assert.equal(L.capF, 300);
      if (fac === 'forge') {
        const eng = tagged(g, h).filter((e) => isWorker(e) && e.orders.some((o) => o.k === 'guard' && o.target === h.id));
        assert.equal(eng.length, 1, `${map}: one base Engineer guards the hub`);
      }
      ledgerOk(g, map);
    }
  });
}

test('raid lab, Ember Basin: a Defend base repels a 10-supply raid at 8:00 for every faction pairing; the garrison stays near the base', () => labOn('duel'));
test('raid lab, Ashen Crossing: the same', () => labOn('crossing'));
test('raid lab, Heather Folds: the same', () => labOn('folds'));
function labOn(map) {
  for (const fac of ['forge', 'thorn', 'lumen']) {
    for (const foe of ['forge', 'thorn', 'lumen']) {
      let far = 0;
      const R = TYPES[FACTIONS[fac].hub].sight + GOV.leash + 2;
      const r = raid({ map, fac, foe, seed: 1, onTick: (g, h) => {
        if (g.tick % 20 || h.dead) return;
        for (const u of garrisonOf(g, h)) if ((u.x - h.x) ** 2 + (u.y - h.y) ** 2 > (R * TILE) ** 2) far++;
      } });
      assert.ok(r.held, `${map} ${fac} vs ${foe}: held (${JSON.stringify(r)})`);
      assert.equal(r.garrison, GOV.garrison, `${map} ${fac} vs ${foe}: full garrison at 8:00`);
      assert.equal(r.errs + r.govErr, 0);
      assert.equal(far, 0, `${map} ${fac} vs ${foe}: no garrison unit beyond the area + ${GOV.leash + 2} tiles`);
    }
  }
}

test('no map-hack: an enemy air group the team has not seen changes neither the mix, nor the threat, nor the towers, nor any status line; seen, it does', () => {
  const runIt = (hawks) => {
    const { g, h, pl } = defendBase('crossing', 'forge');
    pl.ore = 1500; pl.flux = 500;
    applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 2 });
    applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100, flux: 50 });
    // seat 1's air group, far from anything of seat 0 (its own start corner), idle the whole time
    const s1 = g.map.starts[1];
    if (hawks) { for (let i = 0; i < 6; i++) _test.spawnUnit(g, 'f_hawk', 1, s1.x * TILE + i * TILE, s1.y * TILE + 4 * TILE); _test.recount(g); }
    const log = [];
    for (let t = 0; t < 6 * 60 * TPS; t++) {
      step(g);
      if (t % 20 === 0) log.push(`${h.gov.st}|${h.gov.sx}|${h.gov.sa}|${h.gov.thr}|${h.gov.gs}|${nowText(g, h)}|${govLines(g, 0, h).counts}`);
    }
    const trained = garrisonOf(g, h).map((u) => u.t).sort().join();
    const towers = tagged(g, h).filter((e) => TYPES[e.t].tags.includes('tower')).map((e) => `${e.tx},${e.ty}`).join();
    return { g, h, log, trained, towers, mem: pl.seen ? Object.keys(pl.seen.mem).length : -1 };
  };
  const a = runIt(false), b = runIt(true);
  assert.equal(b.mem, 0, 'never seen');
  assert.deepEqual(b.log, a.log, 'the same status lines, threat flags and garrison counts');
  assert.equal(b.trained, a.trained, 'the same garrison mix');
  assert.equal(b.towers, a.towers, 'the same tower spot');
  // seen: the same group parked inside the base area is a threat and alerts
  const { g, h, pl } = defendBase('crossing', 'forge');
  pl.ore = 1500;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 2 });
  run(g, 60);
  for (let i = 0; i < 3; i++) _test.spawnUnit(g, 'f_hawk', 1, h.x + 6 * TILE + i * TILE, h.y);
  _test.recount(g);
  let attack = 0;
  run(g, 120, (gg) => { attack += gg.events.filter((e) => e.k === 'gov' && e.m === 'attack').length; return false; });
  assert.ok(pl.seen.units.length >= 1 && Object.keys(pl.seen.mem).length >= 1, 'seen');
  assert.equal(h.gov.thr, 1);
  assert.ok(attack >= 1, 'one attack alert');
});

test('the seen memory follows vision.js: a site sees 4 tiles, allies share sight, structures are remembered until seen gone', () => {
  const g = createGame({ seed: 1, map: 'winds', players: [{ faction: 'forge', team: 0 }, { faction: 'forge', team: 1 }, { faction: 'lumen', team: 0 }] });
  const pl = g.players[0];
  const s = g.map.starts[0];
  const cx = g.map.w >> 1, cy = g.map.h >> 1;
  const dx = Math.sign(cx - s.x), dy = Math.sign(cy - s.y);
  // an enemy rifleman 6 tiles from a site of seat 0 far from anything else: not seen (a site sees 4 tiles)
  const site = _test.spawnBuilding(g, 'f_barracks', 0, s.x + 20 * dx, s.y + 20 * dy, false);
  const r = _test.spawnUnit(g, 'f_rifle', 1, site.x + 6 * TILE * dx, site.y);
  _test.recount(g);
  seenRefresh(g, pl);
  assert.ok(!pl.seen.units.some((u) => u.id === r.id), 'a site sees only 4 tiles');
  site.done = true;
  seenRefresh(g, pl);
  assert.ok(pl.seen.units.some((u) => u.id === r.id), 'finished, it sees its full sight');
  // an ally's unit sees for the team (the middle of the map, far from every start)
  const far = _test.spawnUnit(g, 'f_rifle', 1, cx * TILE, cy * TILE);
  const ally = _test.spawnUnit(g, 'l_warden', 2, (cx + 2) * TILE, cy * TILE);
  _test.recount(g);
  seenRefresh(g, pl);
  assert.ok(pl.seen.units.some((u) => u.id === far.id), 'allied sight counts');
  // an enemy structure is remembered while out of sight, dropped once its spot is seen empty
  const tower = _test.spawnBuilding(g, 'f_turret', 1, cx - 2, cy - 2, true);
  _test.recount(g);
  seenRefresh(g, pl);
  assert.ok(pl.seen.bld[tower.id]);
  _test.kill(g, ally); _test.kill(g, far);
  _test.kill(g, tower);
  seenRefresh(g, pl);
  assert.ok(pl.seen.bld[tower.id], 'destroyed out of sight: still remembered');
  _test.spawnUnit(g, 'f_rifle', 0, cx * TILE, (cy + 1) * TILE);
  _test.recount(g);
  seenRefresh(g, pl);
  assert.equal(pl.seen.bld[tower.id], undefined, 'seen gone: forgotten');
});

test('level changes: Upkeep to Defend posts what it adds; Defend to Upkeep hands the garrison to you idle, untags the producer and towers, drops their builds and the flux; Off untags all', () => {
  const { g, h, pl } = defendBase('duel', 'lumen');
  pl.ore = 2000; pl.flux = 600;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  run(g, 40);
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 2 });
  assert.equal(h.gov.lv, 2);
  assert.ok(h.gov.rng && h.gov.mem, 'Defend state');
  let on = null;
  run(g, 40, (gg) => { on = on || gg.events.find((e) => e.k === 'gov' && e.m === 'on'); return false; });
  assert.ok(on && on.lv === 2 && on.tp === 1 && on.tt === 1 && on.tg === 12, JSON.stringify(on));
  assert.match(govMessage(g, on), /Defend: will .*build .*a Sanctum and an Obelisk, keep 12 supply of units at home/);
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100, flux: 50 });
  assert.ok(h.gov.flux > 0, 'Defend takes flux');
  run(g, 5 * 60 * TPS);
  const gar = garrisonOf(g, h);
  assert.ok(gar.length >= 3, `a garrison (${gar.length})`);
  const bld = tagged(g, h).filter((e) => !e.orders && (e.t === 'l_sanctum' || e.t === 'l_obelisk'));
  assert.ok(bld.length >= 2);
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  assert.equal(h.gov.lv, 1);
  assert.equal(h.gov.flux, 0, 'Upkeep holds no flux');
  assert.equal(h.gov.rng, null);
  assert.ok(gar.every((u) => u.gov === 0 && u.orders.length === 0), 'the garrison is yours, idle');
  assert.ok(bld.every((e) => e.gov === 0), 'producer and tower are yours');
  assert.ok(!g.ents.some((e) => e.orders && e.orders.some((o) => o.k === 'build' && o.gov === h.id && (o.type === 'l_sanctum' || o.type === 'l_obelisk'))), 'no defence build left');
  const ev = g.events.find((e) => e.k === 'gov' && e.m === 'lower');
  assert.equal(ev.n, gar.length);
  assert.match(govMessage(g, ev), new RegExp(`lowered to Upkeep: ${gar.length} units are yours`));
  assert.equal(pl.seen, null, 'no Defend base left: no seen memory');
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 2 });
  run(g, 60);
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 0 });
  assert.equal(tagged(g, h).length, 0, 'Off untags everything');
  assert.equal(pl.govs, null);
  assert.equal(pl.seen, null);
});

test('Off on a Defend base: the garrison is yours, idle (one message), the guard Engineer goes back to mining; Add funds takes free flux alone', async () => {
  const { cardSlots } = await import('../src/client/card.js');
  const { g, h, pl } = defendBase('duel', 'forge');
  pl.ore = 2000; pl.flux = 600;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 2 });
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100 });
  run(g, 5 * 60 * TPS);
  const gar = garrisonOf(g, h);
  const eng = tagged(g, h).filter((e) => isWorker(e) && e.orders.some((o) => o.k === 'guard' && o.target === h.id));
  assert.ok(gar.length >= 2, `a garrison (${gar.length})`);
  assert.equal(eng.length, 1, 'a guard Engineer');
  // free flux but no free ore: Add funds still moves the flux
  pl.ore = h.gov.ore;
  const sub = cardSlots(g, 0, [h], 'auto', null, { sub: 'auto', setMode() {}, send() {} });
  if (h.gov.flux < GOV.capF[2]) {
    assert.equal(sub[5].disabled, false, `free flux alone: ${sub[5].why}`);
    const f0 = h.gov.flux;
    applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100, flux: 50 });
    assert.ok(h.gov.flux > f0, 'the flux moved');
  }
  pl.ore = 2000;
  const k = g.events.length;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 0 });
  assert.equal(h.gov, 0);
  assert.ok(gar.every((u) => u.gov === 0 && u.orders.length === 0), 'the garrison is yours, idle');
  assert.ok(eng[0].gov === 0 && eng[0].orders[0] && eng[0].orders[0].k === 'gather', 'the Engineer mines again');
  const ev = g.events.slice(k).filter((e) => e.k === 'gov');
  assert.equal(ev.length, 1);
  assert.equal(ev[0].m, 'lower');
  assert.equal(ev[0].lv, 0);
  assert.equal(ev[0].n, gar.length);
  assert.match(govMessage(g, ev[0]), new RegExp(`, Autonomy off: ${gar.length} units are yours$`));
  // Off on an Upkeep base says nothing (no units to hand back)
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  const k2 = g.events.length;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 0 });
  assert.equal(g.events.slice(k2).filter((e) => e.k === 'gov').length, 0);
});

test('at most 3 bases on Defend (Upkeep stays allowed); the card says why', async () => {
  const { cardSlots } = await import('../src/client/card.js');
  const g = createGame({ seed: 1, map: 'saltire', players: [{ faction: 'forge' }, { faction: 'forge' }] });
  g.rethrow = true;
  const hubs = [hub(g, 0)];
  for (const b of g.map.bases) if (hubs.length < 5 && !g.map.starts.some((s) => s.x === b.x && s.y === b.y)) hubs.push(_test.spawnBuilding(g, 'f_hub', 0, b.x - 2, b.y - 2, true));
  _test.recount(g);
  applyCommand(g, 0, { t: 'auto', ids: hubs.map((x) => x.id), lv: 2 });
  assert.equal(hubs.filter((x) => isGov(x) && x.gov.lv === 2).length, GOV.maxDefend);
  assert.match(errsOf(g).at(-1).msg, /At most 3 bases on Defend/);
  applyCommand(g, 0, { t: 'auto', ids: [hubs[4].id], lv: 1 });
  assert.equal(hubs[4].gov.lv, 1, 'a fourth base on Upkeep');
  const sub = cardSlots(g, 0, [hubs[4]], 'auto', null, { sub: 'auto', setMode() {}, send() {} });
  assert.equal(sub[2].disabled, true);
  assert.match(sub[2].why, /At most 3 bases on Defend/);
  assert.match(sub[5].name, /\+100 ore$/, 'an Upkeep base takes no flux');
  const sub2 = cardSlots(g, 0, [hubs[0]], 'auto', null, { sub: 'auto', setMode() {}, send() {} });
  assert.equal(sub2[2].on, true, 'the level in force glows');
  assert.match(sub2[5].name, /\+100 ore \/ \+50 flux/);
});

test('hub lost with a garrison: one message, the garrison and the structures are yours, the seen memory goes', () => {
  const { g, h, pl } = defendBase('duel', 'forge');
  pl.ore = 2000; pl.flux = 600;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 2 });
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100 });
  run(g, 4 * 60 * TPS);
  const gar = garrisonOf(g, h);
  assert.ok(gar.length >= 2);
  const eng = tagged(g, h).filter((e) => isWorker(e) && e.orders.some((o) => o.k === 'guard' && o.target === h.id));
  assert.equal(eng.length, 1);
  _test.kill(g, h);
  const ev = g.events.find((e) => e.k === 'gov' && e.m === 'lost');
  assert.equal(ev.u, gar.length);
  assert.ok(gar.every((u) => u.gov === 0));
  assert.ok(eng[0].orders[0] && eng[0].orders[0].k === 'gather', 'the guard Engineer is sent to the main base\'s ore');
  assert.equal(pl.seen, null);
  run(g, 100); // nothing breaks
});

test('your queue at the base producer goes first and its units are yours; a governor unit cancelled by you is not waited for', () => {
  const { g, h, pl } = defendBase('duel', 'forge');
  pl.ore = 3000; pl.flux = 600;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 2 });
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100 });
  let prod = null;
  run(g, 5 * 60 * TPS, () => { prod = g.ents.find((e) => !e.dead && e.t === 'f_barracks' && e.gov === h.id && e.done); return !!prod && prod.queue.length === 0; });
  assert.ok(prod);
  applyCommand(g, 0, { t: 'train', ids: [prod.id], type: 'f_rifle' });
  applyCommand(g, 0, { t: 'train', ids: [prod.id], type: 'f_rifle' });
  assert.equal(h.gov.pq, 0, 'your items');
  const before = new Set(g.ents.map((e) => e.id));
  run(g, 40 * TPS);
  const mine = g.ents.filter((e) => !before.has(e.id) && e.t === 'f_rifle' && e.owner === 0);
  assert.ok(mine.slice(0, 2).every((u) => !u.gov), 'your two Riflemen are yours');
  // a governor item, then you cancel it
  run(g, 60, () => h.gov.pq === prod.id);
  if (h.gov.pq === prod.id) {
    applyCommand(g, 0, { t: 'cancel', id: prod.id });
    assert.equal(h.gov.pq, 0);
  }
});

test('a governor exception in a hook outside think() switches that governor off (rethrow off), and fails a test (rethrow on)', () => {
  for (const rethrow of [false, true]) {
    const { g, h, pl } = defendBase('duel', 'forge');
    g.rethrow = rethrow;
    pl.ore = 1000;
    applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 2 });
    run(g, 200);
    // break the base's cached resource list: the credit and the list refresh read it
    Object.defineProperty(h.gov, 'res', { get() { throw new Error('boom'); }, configurable: true });
    if (rethrow) { assert.throws(() => run(g, 400), /boom/); continue; }
    let msgs = 0;
    run(g, 400, (gg) => { msgs += gg.events.filter((e) => e.k === 'gov' && e.m === 'error').length; return false; });
    assert.equal(h.gov, 0, 'switched off');
    assert.equal(msgs, 1, 'one message');
    assert.equal(pl.govs, null);
  }
});

test('ledger invariants with Defend (ore and flux) over 24 seeded random scripts, after every command and tick', () => {
  let seed = 11;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let s = 0; s < 24; s++) {
    const fac = ['forge', 'thorn', 'lumen'][s % 3];
    const { g, h, pl, main } = defendBase(s % 2 ? 'duel' : 'crossing', fac, { seed: s + 1 });
    pl.ore = 300 + rnd(1500); pl.flux = rnd(600);
    applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 2 });
    for (let k = 0; k < 50; k++) {
      const r = rnd(10);
      if (r === 0) applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: rnd(3) });
      else if (r === 1) applyCommand(g, 0, { t: 'fund', ids: [h.id, main.id], ore: rnd(400), flux: rnd(200) });
      else if (r === 2) pl.ore = Math.max(0, pl.ore - rnd(400)); // spending by hand
      else if (r === 3) pl.flux = Math.max(0, pl.flux - rnd(200));
      else if (r === 4) { const p = g.ents.find((e) => !e.dead && e.gov === h.id && e.queue && e.done && TYPES[e.t].trains.length); if (p) applyCommand(g, 0, { t: 'train', ids: [p.id], type: TYPES[p.t].trains[0] }); }
      else if (r === 5) { const u = garrisonOf(g, h)[0]; if (u) applyCommand(g, 0, { t: 'move', ids: [u.id], x: u.x + TILE, y: u.y }); } // you take a unit
      else if (r === 6) { pl.ore += rnd(300); pl.flux += rnd(150); }
      else if (r === 7) { const p = g.ents.find((e) => !e.dead && e.gov === h.id && e.queue && e.queue.length); if (p) applyCommand(g, 0, { t: 'cancel', id: p.id }); }
      else if (r === 8 && rnd(25) === 0 && !h.dead) _test.kill(g, h);
      else applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100, flux: 50 });
      ledgerOk(g, `script ${s} cmd ${k}`, true);
      for (let i = 0; i < 40; i++) { step(g); ledgerOk(g, `script ${s} cmd ${k} tick ${i}`); }
    }
    assert.ok(!g.events.some((e) => e.k === 'gov' && e.m === 'error'));
  }
});

test('caretaker: Defend pauses while a computer covers the seat (its guards end, tags stay); after the release the garrison goes back on guard', () => {
  const { g, h, pl } = defendBase('duel', 'thorn');
  pl.ore = 2000; pl.flux = 400;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 2 });
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100 });
  run(g, 5 * 60 * TPS);
  const gar = garrisonOf(g, h);
  assert.ok(gar.length >= 2);
  applyCommand(g, -1, { t: 'ai', seat: 0, level: 'normal', hold: true });
  run(g, 200);
  assert.equal(h.gov.st, 'caretaker');
  assert.ok(gar.filter((u) => !u.dead).every((u) => u.gov === h.id), 'tags kept');
  applyCommand(g, -1, { t: 'human', seat: 0 });
  run(g, 30 * TPS);
  const live = garrisonOf(g, h);
  assert.ok(live.length >= 1 && live.every((u) => u.orders[0] && u.orders[0].k === 'guard' && u.orders[0].target === h.id), 'back on guard');
});

test('unused means identical: Defend on and off before any think leaves nothing behind; an Upkeep-only game never creates Defend state', () => {
  const a = newGame({ factions: ['forge', 'lumen'], seed: 9 });
  const b = newGame({ factions: ['forge', 'lumen'], seed: 9 });
  run(a, 100); run(b, 100);
  applyCommand(b, 0, { t: 'auto', ids: [hub(b, 0).id], lv: 2 });
  assert.notEqual(hashGame(a), hashGame(b));
  applyCommand(b, 0, { t: 'auto', ids: [hub(b, 0).id], lv: 0 });
  assert.equal(hashGame(a), hashGame(b));
  assert.ok(b.players.every((p) => p.seen === null && p.govs === null));
  run(a, 100); run(b, 100);
  assert.equal(hashGame(a), hashGame(b));
  const c = newGame({ factions: ['forge', 'lumen'], seed: 9 });
  applyCommand(c, 0, { t: 'auto', ids: [hub(c, 0).id], lv: 1 });
  run(c, 400);
  assert.equal(c.players[0].seen, null);
  assert.equal(hub(c, 0).gov.rng, null);
});
