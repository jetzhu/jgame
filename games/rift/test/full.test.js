// Base Autonomy, level 3 Full and the Surplus switch (docs/AUTOMATION.md 5.2-5.7, 7.1-7.3, 8.5, phase A4): the Full
// layer for every faction in Classic and Deep Tier, the seat-wide tech count (never a duplicate lab or tech producer,
// never a main building; a tier-3 structure only in Deep Tier, M6), limited research at your labs, the 40-supply army, Keep, Reinforce and
// Attack waves (only surplus units, only to seen bases), level changes down from Full, ledger invariants, hash safety
// and the texts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, applyCommand, hashGame, findPlacement, _test, TYPES, FACTIONS } from '../src/sim/game.js';
import { TILE, TPS } from '../src/sim/math.js';
import { GOV, PRODUCER, isGov, ledgerView, capOf, capFOf, techType, mainRally, baseResources } from '../src/sim/gov.js';
import { govLines, nowText, govMessage, autoSummary, govResearchText } from '../src/client/govview.js';
import { fullRun } from '../scripts/fulllab.mjs';
import { run, hub, newGame } from './sim-helpers.js';

const isWorker = (e) => TYPES[e.t].tags.includes('worker');
const tagged = (g, h) => g.ents.filter((e) => !e.dead && e.gov === h.id);
const armyOf = (g, h) => tagged(g, h).filter((e) => e.orders && !isWorker(e) && TYPES[e.t].weapon);
const supOf = (us) => us.reduce((s, u) => s + TYPES[u.t].supply, 0);
const errsOf = (g, s = 0) => g.events.filter((e) => e.k === 'err' && e.owner === s);
const isHub = (e) => TYPES[e.t].tags.includes('hub');

/** seat 0's main base on Full from the start (one base's income, nothing added), seat 1 idle */
function fullMain(fac, { map = 'duel', seed = 1, tech, foe } = {}) {
  const g = createGame({ seed, map, players: [{ name: 'P0', faction: fac }, { name: 'P1', faction: foe || 'forge' }], ...(tech ? { tech } : {}) });
  g.rethrow = true;
  const h = hub(g, 0);
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 3 });
  return { g, h, pl: g.players[0] };
}

/** every ledger invariant (5.3) for every seat: earmarks within 0 and the cap, sum <= bank, spent <= got */
function ledgerOk(g, where) {
  for (const pl of g.players) {
    if (!pl.govs) continue;
    let o = 0, f = 0;
    for (const id of pl.govs) {
      const G = g.byId.get(id).gov;
      assert.ok(Number.isInteger(G.ore) && G.ore >= 0 && G.ore <= capOf(G), `${where}: ore earmark ${G.ore} <= ${capOf(G)}`);
      assert.ok(Number.isInteger(G.flux) && G.flux >= 0 && G.flux <= capFOf(G), `${where}: flux earmark ${G.flux} <= ${capFOf(G)}`);
      assert.ok(G.spent <= G.got && G.spentF <= G.gotF, `${where}: spent <= got`);
      o += G.ore; f += G.flux;
    }
    assert.ok(o <= Math.max(0, pl.ore) && f <= Math.max(0, pl.flux), `${where}: earmarks within the bank`);
  }
}

for (const fac of ['forge', 'thorn', 'lumen']) {
  for (const tech of ['classic', 'deep']) {
    test(`${fac} ${tech}: a Full main base fills its 40-supply army by 12:00 with up to 3 producers, its lab, towers and research; never a main building, duplicate, tier-3 structure or err`, () => {
      const { g, h, pl } = fullMain(fac, { tech, map: tech === 'deep' ? 'crossing' : 'duel' });
      const seen = { hub: 0, t3: 0 };
      let at40 = -1;
      while (g.tick < 12 * 60 * TPS) {
        step(g);
        if (g.tick % 100) continue;
        // (Deep Tier M6: the seat's own tier-3 structure is allowed, once; seen.t3 counts any other)
        for (const e of g.ents) if (!e.dead && e.owner === 0 && typeof e.gov === 'number' && e.gov && TYPES[e.t].kind === 'building') { if (isHub(e)) seen.hub++; if (TYPES[e.t].deep >= 3 && (tech !== 'deep' || e.t !== FACTIONS[fac].t3)) seen.t3++; }
        if (at40 < 0 && supOf(armyOf(g, h)) >= GOV.army - 3) at40 = g.tick;
      }
      assert.ok(at40 > 0, `${fac} ${tech}: army ${supOf(armyOf(g, h))} supply at 12:00`);
      assert.deepEqual(seen, { hub: 0, t3: 0 });
      const mine = g.ents.filter((e) => !e.dead && e.owner === 0 && TYPES[e.t].kind === 'building');
      // (M7: the Crane Hall trains only the Dockbarge, which Full never trains: no producer of Full's)
      const prods = mine.filter((e) => e.gov === h.id && TYPES[e.t].trains.length && !isHub(e) && !TYPES[e.t].trains.every((u) => TYPES[u].limit));
      assert.ok(prods.length >= 1 && prods.length <= GOV.maxProd, `${prods.length} producers`);
      assert.ok(mine.filter((e) => e.t === FACTIONS[fac].tower).length <= GOV.towers);
      const count = {};
      for (const e of mine) count[e.t] = (count[e.t] || 0) + 1;
      for (const t in count) if (techType(fac, t)) assert.equal(count[t], 1, `one ${t} for the seat`);
      assert.equal(count[FACTIONS[fac].lab], 1, 'its lab');
      assert.ok(pl.up.w >= 1 || pl.busy.w1, 'Weapons researched');
      assert.ok(supOf(armyOf(g, h)) <= GOV.army + 3, 'within the cap');
      assert.deepEqual(errsOf(g), []);
      assert.ok(!g.events.some((e) => e.k === 'gov' && e.m === 'error'));
      // Deep Tier: the roster up to M5 (casters where they have work; utility units only against what they answer)
      if (tech === 'classic') assert.ok(g.ents.every((e) => e.dead || e.owner !== 0 || !TYPES[e.t].deep));
    });
  }
}

test('the lab: a Full expansion uses your lab at the main base (never a second) and researches there for its units; your research button names the base', async () => {
  const g = createGame({ seed: 3, map: 'crossing', players: [{ name: 'P0', faction: 'forge' }, { name: 'P1', faction: 'thorn' }] });
  g.rethrow = true;
  const pl = g.players[0];
  const main = hub(g, 0);
  const lab = _test.spawnBuilding(g, 'f_armory', 0, Math.floor(main.x / TILE) + 4, Math.floor(main.y / TILE) - 6, true);
  const s = g.map.starts[0];
  const B = g.map.bases.filter((b) => !g.map.starts.some((t) => t.x === b.x && t.y === b.y)).sort((a, b) => ((a.x - s.x) ** 2 + (a.y - s.y) ** 2) - ((b.x - s.x) ** 2 + (b.y - s.y) ** 2))[0];
  const h = _test.spawnBuilding(g, 'f_hub', 0, B.x - 2, B.y - 2, true);
  _test.recount(g);
  pl.ore = 3000; pl.flux = 1500;
  const res = baseResources(g, h).res;
  g.ents.filter((e) => e.owner === 0 && e.orders && isWorker(e)).forEach((w, i) => applyCommand(g, 0, { t: 'gather', ids: [w.id], target: res[i % res.length] }));
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 3 });
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 1000, flux: 600 });
  let byBase = false;
  const { govResearchWhy } = await import('../src/client/govview.js');
  for (let i = 0; i < 10 * 60 * TPS; i++) {
    step(g);
    if (!byBase && lab.res && lab.res.gov === h.id) { byBase = true; assert.match(govResearchWhy(g, 0, lab.res.up), /base is researching/); }
  }
  assert.ok(byBase, 'researched at your Armory');
  assert.equal(g.ents.filter((e) => !e.dead && e.owner === 0 && e.t === 'f_armory').length, 1, 'never a second Armory');
  assert.ok(g.ents.filter((e) => !e.dead && e.owner === 0 && e.t === 'f_foundry').length <= 1);
  assert.equal(lab.gov, 0, 'your lab stays yours');
});

test('Keep: units above the 12-supply home garrison stay home and tagged; no wave and nothing sent', () => {
  const { g, h } = fullMain('forge');
  run(g, 10 * 60 * TPS);
  const army = armyOf(g, h);
  assert.ok(supOf(army) > GOV.garrison + 4, `army ${supOf(army)}`);
  assert.ok(army.every((u) => (u.x - h.x) ** 2 + (u.y - h.y) ** 2 < (22 * TILE) ** 2), 'all at home');
  assert.ok(!g.events.some((e) => e.k === 'gov' && (e.m === 'wave' || e.m === 'reinf')));
  assert.equal(h.gov.wv, null);
});

test('Reinforce: the surplus walks to your main rally and becomes yours; the home garrison stays; the base trains replacements', () => {
  const { g, h, pl } = fullMain('thorn');
  run(g, 7 * 60 * TPS);
  applyCommand(g, 0, { t: 'auto', ids: [h.id], surplus: 1 });
  const before = new Set(armyOf(g, h).map((u) => u.id));
  let sent = 0;
  for (let i = 0; i < 4 * 60 * TPS; i++) {
    step(g);
    for (const e of g.events) if (e.k === 'gov' && e.m === 'reinf' && e.owner === 0) sent += e.n;
    // the units sent are yours and take your supply: you build supply for them (the base has no room left for more)
    if (i % (30 * TPS) === 0 && pl.supplyCap - pl.supply < 8) {
      const sp = findPlacement(g, 0, 't_supply', Math.floor(h.x / TILE) - 14, Math.floor(h.y / TILE) + 10, 20);
      if (sp) { _test.spawnBuilding(g, 't_supply', 0, sp[0], sp[1], true); _test.recount(g); }
    }
  }
  assert.ok(sent >= 2, `sent ${sent}`);
  const r = mainRally(g, 0);
  const mine = g.ents.filter((e) => !e.dead && e.owner === 0 && e.orders && !isWorker(e) && TYPES[e.t].weapon);
  const yours = mine.filter((u) => !u.gov);
  assert.ok(yours.length >= 2, 'handed to you');
  assert.ok(yours.some((u) => (u.x - r[0]) ** 2 + (u.y - r[1]) ** 2 < (8 * TILE) ** 2), 'at your rally');
  assert.ok(supOf(armyOf(g, h)) >= GOV.garrison - 2, 'home garrison kept');
  assert.ok(yours.some((u) => !before.has(u.id)), 'replacements trained (and sent on in turn: the garrison keeps its oldest units)');
  assert.equal(pl.stats.auto.peak, 3);
});

test('mainRally: your producer\'s rally point (not a base\'s); else 9 tiles from your main base towards the centre', () => {
  const g = newGame({ factions: ['forge', 'forge'] });
  const h = hub(g, 0);
  const r0 = mainRally(g, 0);
  const cx = g.map.w * TILE / 2, cy = g.map.h * TILE / 2;
  assert.ok((r0[0] - cx) ** 2 + (r0[1] - cy) ** 2 < (h.x - cx) ** 2 + (h.y - cy) ** 2, 'towards the centre');
  const p = _test.spawnBuilding(g, 'f_barracks', 0, Math.floor(h.x / TILE) + 5, Math.floor(h.y / TILE), true);
  _test.recount(g);
  applyCommand(g, 0, { t: 'rally', ids: [p.id], x: h.x + 5 * TILE, y: h.y + 7 * TILE });
  if (p.rally) assert.deepEqual(mainRally(g, 0), [p.rally.x, p.rally.y]);
});

test('Attack waves: none while no enemy main building was seen; then only surplus units leave, at 16 supply, for the seen base; the garrison stays home', () => {
  const { g, h, pl } = fullMain('lumen', { seed: 2 });
  applyCommand(g, 0, { t: 'auto', ids: [h.id], surplus: 2 });
  run(g, 8 * 60 * TPS);
  assert.ok(!g.events.some((e) => e.k === 'gov' && e.m === 'wave'));
  assert.equal(h.gov.wv, null, 'no enemy base seen: no wave');
  assert.match(govLines(g, 0, h).now, /no enemy base seen/);
  const eh = hub(g, 1);
  pl.seen.bld[eh.id] = { id: eh.id, t: eh.t, x: eh.x, y: eh.y, owner: 1 }; // as if scouted
  let wave = null;
  for (let i = 0; i < 4 * 60 * TPS && !wave; i++) { step(g); wave = g.events.find((e) => e.k === 'gov' && e.m === 'wave' && e.owner === 0) || null; }
  assert.ok(wave, 'a wave left');
  const W = h.gov.wv;
  const out = W.ids.map((id) => g.byId.get(id));
  assert.ok(supOf(out) >= GOV.waveAt, `wave of ${supOf(out)} supply`);
  assert.equal(W.t, eh.id);
  const home = armyOf(g, h).filter((u) => !W.ids.includes(u.id));
  assert.ok(supOf(home) >= GOV.garrison - 2, `home garrison ${supOf(home)}`);
  assert.ok(out.every((u) => !(TYPES[u.t].mode && TYPES[u.t].mode.auto)), 'no Jackrig on a wave');
  assert.ok(out.every((u) => u.orders[0] && u.orders[0].k === 'amove'), 'attack-moving');
  run(g, 60 * TPS);
  assert.ok(eh.dead || eh.hp < TYPES[eh.t].hp || W.ids.some((id) => { const u = g.byId.get(id); return u && !u.dead && (u.x - eh.x) ** 2 + (u.y - eh.y) ** 2 < (20 * TILE) ** 2; }), 'the wave reached the target');
});

test('waves end when the target is seen destroyed and none is left: the units come home; leaving Attack waves ends the wave', () => {
  const { g, h, pl } = fullMain('forge', { seed: 2 });
  applyCommand(g, 0, { t: 'auto', ids: [h.id], surplus: 2 });
  run(g, 8 * 60 * TPS);
  const eh = hub(g, 1);
  pl.seen.bld[eh.id] = { id: eh.id, t: eh.t, x: eh.x, y: eh.y, owner: 1 };
  for (let i = 0; i < 4 * 60 * TPS && !h.gov.wv; i++) step(g);
  assert.ok(h.gov.wv);
  const ids = h.gov.wv.ids.slice();
  applyCommand(g, 0, { t: 'auto', ids: [h.id], surplus: 0 });
  assert.equal(h.gov.wv, null);
  const back = ids.map((id) => g.byId.get(id)).filter((u) => u && !u.dead);
  assert.ok(back.every((u) => u.gov === h.id && u.orders[0] && u.orders[0].k === 'guard'), 'home on guard');
});

test('Surplus: refused below the Full setting and on bases not on Full; each press carries the target state; hashed only when set', () => {
  const lim = createGame({ seed: 1, map: 'duel', auto: 'limited', players: [{ faction: 'forge' }, { faction: 'forge' }] });
  applyCommand(lim, 0, { t: 'auto', ids: [hub(lim, 0).id], lv: 2 });
  applyCommand(lim, 0, { t: 'auto', ids: [hub(lim, 0).id], surplus: 1 });
  assert.match(lim.events.filter((e) => e.k === 'err').at(-1).msg, /does not allow/);
  const a = newGame({ factions: ['forge', 'thorn'] });
  applyCommand(a, 0, { t: 'auto', ids: [hub(a, 0).id], lv: 2 });
  applyCommand(a, 0, { t: 'auto', ids: [hub(a, 0).id], surplus: 1 });
  assert.match(a.events.filter((e) => e.k === 'err').at(-1).msg, /bases on Full/);
  const b = newGame({ factions: ['forge', 'thorn'] }), c = newGame({ factions: ['forge', 'thorn'] });
  for (const x of [b, c]) applyCommand(x, 0, { t: 'auto', ids: [hub(x, 0).id], lv: 3 });
  applyCommand(c, 0, { t: 'auto', ids: [hub(c, 0).id], surplus: 0 }); // Keep is the default: identical
  assert.equal(hashGame(b), hashGame(c));
  applyCommand(c, 0, { t: 'auto', ids: [hub(c, 0).id], surplus: 2 });
  applyCommand(c, 0, { t: 'auto', ids: [hub(c, 0).id], surplus: 2 });
  assert.equal(hub(c, 0).gov.sp, 2);
  assert.notEqual(hashGame(b), hashGame(c));
  for (const bad of [-1, 3, 1.5, '2', null]) { applyCommand(c, 0, { t: 'auto', ids: [hub(c, 0).id], surplus: bad }); assert.equal(hub(c, 0).gov.sp, 2, String(bad)); }
});

test('Full down to Defend keeps one basic producer, 2 towers and a 12-supply garrison, hands the rest to you; Off untags all; the lab is never taken', () => {
  const { g, h } = fullMain('forge');
  run(g, 10 * 60 * TPS);
  const prods0 = tagged(g, h).filter((e) => TYPES[e.t].trains && TYPES[e.t].trains.length && !isHub(e) && !TYPES[e.t].tags.includes('extractor'));
  assert.ok(prods0.length >= 2, `${prods0.length} producers on Full`);
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 2 });
  assert.equal(h.gov.lv, 2);
  const prods = tagged(g, h).filter((e) => TYPES[e.t].kind === 'building' && TYPES[e.t].trains.length && !isWorker(e));
  assert.ok(prods.length <= 1 && prods.every((p) => p.t === PRODUCER.forge), prods.map((p) => p.t).join());
  assert.ok(supOf(armyOf(g, h)) <= GOV.garrison + 2, `garrison ${supOf(armyOf(g, h))}`);
  assert.ok(tagged(g, h).every((e) => !TYPES[e.t].research), 'no lab tagged');
  assert.equal(h.gov.sp, 0);
  run(g, 200);
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 0 });
  assert.deepEqual(tagged(g, h), []);
  assert.ok(!isGov(h));
});

test('ledger invariants with Full and Surplus over 12 seeded random scripts, after every tick', () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let s = 0; s < 12; s++) {
    const fac = ['forge', 'thorn', 'lumen'][s % 3];
    const { g, h, pl } = fullMain(fac, { seed: s + 1, map: s % 2 ? 'duel' : 'crossing', tech: s % 4 < 2 ? 'classic' : 'deep' });
    run(g, 3 * 60 * TPS);
    for (let k = 0; k < 30; k++) {
      const r = rnd(9);
      if (r === 0) applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: rnd(4) });
      else if (r === 1) applyCommand(g, 0, { t: 'auto', ids: [h.id], surplus: rnd(3) });
      else if (r === 2) pl.ore = Math.max(0, pl.ore - rnd(500));
      else if (r === 3) pl.flux = Math.max(0, pl.flux - rnd(300));
      else if (r === 4) { const p = g.ents.find((e) => !e.dead && e.gov === h.id && e.queue && e.queue.length); if (p) applyCommand(g, 0, { t: 'cancel', id: p.id }); }
      else if (r === 5) { const u = armyOf(g, h)[0]; if (u) applyCommand(g, 0, { t: 'move', ids: [u.id], x: u.x + TILE, y: u.y }); }
      else if (r === 6) { pl.ore += rnd(600); pl.flux += rnd(300); }
      else applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100, flux: 50 });
      for (let i = 0; i < 60; i++) { step(g); ledgerOk(g, `script ${s} cmd ${k} tick ${i}`); }
    }
    assert.ok(!g.events.some((e) => e.k === 'gov' && e.m === 'error'));
  }
});

test('a player\'s walking build always succeeds when the bank covered it at order time, with a Full base spending beside it', () => {
  for (const fac of ['forge', 'thorn', 'lumen']) {
    const { g, h, pl } = fullMain(fac, { seed: 4 });
    run(g, 5 * 60 * TPS);
    const free = () => pl.ore - ledgerView(g, 0).ore;
    const w = g.ents.find((e) => !e.dead && e.owner === 0 && e.orders && isWorker(e) && e.gov !== h.id) || g.ents.find((e) => !e.dead && e.owner === 0 && e.orders && isWorker(e));
    pl.ore += TYPES[FACTIONS[fac].supply].cost.ore;
    if (free() < TYPES[FACTIONS[fac].supply].cost.ore) continue;
    const tx = Math.floor(h.x / TILE) - 10, ty = Math.floor(h.y / TILE) + 8;
    const spot = findPlacement(g, 0, FACTIONS[fac].supply, tx, ty);
    const n0 = g.ents.filter((e) => !e.dead && e.owner === 0 && e.t === FACTIONS[fac].supply).length;
    applyCommand(g, 0, { t: 'build', ids: [w.id], type: FACTIONS[fac].supply, tx: spot[0], ty: spot[1] });
    run(g, 60 * TPS);
    const n1 = g.ents.filter((e) => !e.dead && e.owner === 0 && e.t === FACTIONS[fac].supply).length;
    assert.ok(n1 > n0, `${fac}: your build went up`);
    assert.ok(!errsOf(g).some((e) => /Not enough/.test(e.msg)), `${fac}: no money error`);
  }
});

test('unused means identical: Full on and off before any think leaves nothing behind', () => {
  const a = newGame({ factions: ['thorn', 'lumen'], seed: 9 });
  const b = newGame({ factions: ['thorn', 'lumen'], seed: 9 });
  run(a, 100); run(b, 100);
  applyCommand(b, 0, { t: 'auto', ids: [hub(b, 0).id], lv: 3 });
  applyCommand(b, 0, { t: 'auto', ids: [hub(b, 0).id], lv: 0 });
  assert.equal(hashGame(a), hashGame(b));
  run(a, 300); run(b, 300);
  assert.equal(hashGame(a), hashGame(b));
});

test('texts: the activation line, the counts line, the status lines and the end-screen summary', () => {
  const { g, h, pl } = fullMain('forge');
  let on = null;
  for (let i = 0; i < 60 && !on; i++) { step(g); on = g.events.find((e) => e.k === 'gov' && e.m === 'on'); }
  assert.match(govMessage(g, on), /Full \(about [\d,]+ ore\): .*producers.*Armory.*40-supply army/);
  run(g, 6 * 60 * TPS);
  assert.match(govLines(g, 0, h).counts, /Army \d+\/40 supply · Surplus: Keep/);
  const G = { ...h.gov };
  const T = (st, extra = {}) => nowText(g, { t: h.t, owner: 0, gov: { ...G, st, ...extra } });
  assert.equal(T('wave', { sa: 9, sb: 16 }), 'Attack waves: gathering 9/16 supply');
  assert.match(T('nowave', { sa: 9, sb: 16 }), /no enemy base seen yet/);
  assert.match(T('waveon', { sa: 7, sx: 'l_hub' }), /7 units attacking an enemy/);
  assert.equal(T('reinf', { sa: 5 }), 'Reinforce: 5 units sent to your rally so far');
  assert.equal(T('research', { rs: 'w1' }), 'Researching Weapons I');
  assert.match(T('army', { sx: 'f_rifle' }), /for the base army/);
  assert.equal(T('fluxw'), 'Waiting: flux for the army');
  assert.match(T('nospott', { sx: 'f_turret' }), /^Army full · no room for a Gun Turret/);
  assert.match(govMessage(g, { k: 'gov', m: 'wave', owner: 0, id: h.id, n: 8, tt: 'l_hub' }), /a wave of 8 units is attacking an enemy/);
  applyCommand(g, 0, { t: 'patrol', ids: [armyOf(g, h)[0].id], x: h.x + 6 * TILE, y: h.y });
  assert.match(autoSummary(pl), /^Autonomy: 1 base, peak Full, \d+ min · 1 patrol order$/);
  assert.equal(autoSummary(g.players[1]), '');
});

test('a Jackrig of a governed base is never put on guard (BACKLOG, M5 review): it anchors against a flyer at the base and stays the base\'s', () => {
  const g = createGame({ seed: 1, map: 'duel', tech: 'deep', players: [{ name: 'P0', faction: 'forge' }, { name: 'P1', faction: 'thorn' }] });
  g.rethrow = true;
  const h = hub(g, 0);
  const hx = Math.floor(h.x / TILE), hy = Math.floor(h.y / TILE);
  const j = _test.spawnUnit(g, 'f_outrig', 0, (hx + 4) * TILE, (hy + 4) * TILE);
  _test.recount(g);
  g.players[0].ore = 2000; g.players[0].flux = 600;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 2 });
  run(g, 200);
  assert.equal(j.gov, h.id, 'adopted');
  assert.ok(!j.orders.some((o) => o.k === 'guard'), 'never on guard');
  const w = _test.spawnUnit(g, 't_wasp', 1, (hx + 9) * TILE, (hy + 4) * TILE);
  _test.recount(g);
  run(g, 5 * TPS);
  assert.equal(j.t, 'f_outrig_d', 'anchored against the flyer');
  _test.kill(g, w);
  run(g, 10 * TPS);
  assert.equal(j.gov, h.id, 'still the base\'s');
  assert.ok(!j.orders.some((o) => o.k === 'guard'));
});

// ---------------------------------------------------------------- completeness pass (A4): 8.5 items for Full

test('no map-hack (Full, Deep Tier): an enemy air group the team has not seen changes neither the army mix (no Jackrig), nor wave readiness, nor the threat, nor the towers, nor any status line', () => {
  const runIt = (hawks) => {
    const { g, h, pl } = fullMain('forge', { tech: 'deep', map: 'crossing', seed: 2 });
    applyCommand(g, 0, { t: 'auto', ids: [h.id], surplus: 2 });
    // seat 1's air group in its own start corner, idle the whole time, never inside seat 0's sight
    const s1 = g.map.starts[1];
    if (hawks) { for (let i = 0; i < 6; i++) _test.spawnUnit(g, 'f_hawk', 1, s1.x * TILE + i * TILE, s1.y * TILE + 4 * TILE); _test.recount(g); }
    const log = [];
    for (let t = 0; t < 9 * 60 * TPS; t++) {
      step(g);
      if (t % 20 === 0) log.push(`${h.gov.st}|${h.gov.sx}|${h.gov.sa}|${h.gov.sb}|${h.gov.thr}|${h.gov.as}|${h.gov.ss}|${nowText(g, h)}|${govLines(g, 0, h).counts}`);
    }
    const army = armyOf(g, h).map((u) => u.t).sort().join();
    const blds = tagged(g, h).filter((e) => TYPES[e.t].kind === 'building').map((e) => `${e.t}@${e.tx},${e.ty}`).sort().join();
    return { g, h, log, army, blds, mem: pl.seen ? Object.keys(pl.seen.mem).filter((id) => g.byId.get(+id) && g.byId.get(+id).t === 'f_hawk').length : -1 };
  };
  const a = runIt(false), b = runIt(true);
  assert.equal(b.mem, 0, 'never seen');
  assert.deepEqual(b.log, a.log, 'the same status lines, threat flags, army and surplus counts');
  assert.equal(b.army, a.army, 'the same army mix');
  assert.ok(!/f_outrig/.test(b.army), 'no Jackrig against flyers nobody saw');
  assert.equal(b.blds, a.blds, 'the same structures and tower spots');
  assert.ok(!b.g.events.some((e) => e.k === 'gov' && e.m === 'wave') && b.h.gov.wv === null, 'no wave: no enemy base seen');
});

/** a Full forge base on Attack waves with a wave under way (the enemy main building marked as seen) */
function fullWave(seed = 2) {
  const { g, h, pl } = fullMain('forge', { seed });
  applyCommand(g, 0, { t: 'auto', ids: [h.id], surplus: 2 });
  run(g, 8 * 60 * TPS);
  const eh = hub(g, 1);
  pl.seen.bld[eh.id] = { id: eh.id, t: eh.t, x: eh.x, y: eh.y, owner: 1 };
  for (let i = 0; i < 4 * 60 * TPS && !h.gov.wv; i++) step(g);
  assert.ok(h.gov.wv, 'a wave left');
  run(g, 15 * TPS); // on its way, away from home
  return { g, h, pl, wave: h.gov.wv.ids.map((id) => g.byId.get(id)).filter((u) => u && !u.dead) };
}

test('hub lost on Full with a wave under way: one message, every tag cleared, the wave goes on as yours, research at your lab is yours', () => {
  const { g, h, pl, wave } = fullWave();
  assert.ok(wave.length >= 2);
  const labs = g.ents.filter((e) => !e.dead && e.owner === 0 && e.res);
  for (const l of labs) l.res.gov = h.id; // as if the base had started each research running there
  const home = armyOf(g, h).filter((u) => !wave.includes(u));
  g.events.length = 0;
  _test.kill(g, h);
  const lost = g.events.filter((e) => e.k === 'gov' && e.m === 'lost');
  assert.equal(lost.length, 1);
  assert.equal(lost[0].u, wave.length + home.length);
  assert.ok(g.ents.every((e) => e.dead || e.gov !== h.id), 'no tag left');
  assert.ok(wave.every((u) => u.orders[0] && u.orders[0].k === 'amove'), 'the wave keeps attacking');
  assert.ok(labs.every((l) => !l.res || !l.res.gov), 'research goes on as yours');
  assert.equal(pl.govs, null);
  run(g, 200);
  assert.ok(!g.events.some((e) => e.k === 'gov' && e.m === 'error'));
});

test('Off on Full with a wave under way: the units at home are yours and idle, the wave keeps its orders (as when the level is lowered)', () => {
  const { g, h, wave } = fullWave(3);
  const home = armyOf(g, h).filter((u) => !wave.includes(u) && !u.inside);
  g.events.length = 0;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 0 });
  assert.ok(!isGov(h));
  assert.ok(wave.every((u) => u.gov === 0 && u.orders[0] && u.orders[0].k === 'amove'), 'the wave goes on');
  assert.ok(home.every((u) => u.gov === 0 && !u.orders.length), 'home units idle');
  const msg = g.events.filter((e) => e.k === 'gov' && e.m === 'lower');
  assert.equal(msg.length, 1);
  assert.equal(msg[0].lv, 0);
});

test('caretaker: Full pauses while a computer covers the seat (tags stay, no wave leaves); after the release it goes on', () => {
  const { g, h, pl } = fullMain('lumen', { seed: 3 });
  run(g, 6 * 60 * TPS);
  const army = armyOf(g, h);
  assert.ok(supOf(army) >= GOV.garrison, `army ${supOf(army)}`);
  applyCommand(g, 0, { t: 'auto', ids: [h.id], surplus: 2 });
  const eh = hub(g, 1);
  pl.seen.bld[eh.id] = { id: eh.id, t: eh.t, x: eh.x, y: eh.y, owner: 1 };
  applyCommand(g, -1, { t: 'ai', seat: 0, level: 'normal', hold: true });
  let waves = 0;
  run(g, 20 * TPS, (gg) => { waves += gg.events.filter((e) => e.k === 'gov' && e.m === 'wave').length; return false; });
  assert.equal(h.gov.st, 'caretaker');
  assert.equal(waves, 0, 'no wave while the caretaker plays');
  assert.ok(army.filter((u) => !u.dead).every((u) => u.gov === h.id), 'tags kept');
  applyCommand(g, -1, { t: 'human', seat: 0 });
  assert.ok(!g.over && !pl.ai, 'released');
  run(g, 30 * TPS);
  assert.notEqual(h.gov.st, 'caretaker');
  assert.ok(isGov(h) && h.gov.lv === 3);
  assert.ok(!g.events.some((e) => e.k === 'gov' && e.m === 'error'));
});

test('a governor exception inside a Full think switches that governor off with one message (rethrow off), and fails a test (rethrow on)', () => {
  for (const rethrow of [false, true]) {
    const { g, h, pl } = fullMain('thorn', { seed: 5 });
    g.rethrow = rethrow;
    run(g, 3 * 60 * TPS);
    // break Full's own state: its spending reads the producers it queued at
    Object.defineProperty(h.gov, 'pqs', { get() { throw new Error('boom'); }, set() {}, configurable: true });
    if (rethrow) { assert.throws(() => run(g, 400), /boom/); continue; }
    let msgs = 0;
    run(g, 400, (gg) => { msgs += gg.events.filter((e) => e.k === 'gov' && e.m === 'error').length; return false; });
    assert.equal(h.gov, 0, 'switched off');
    assert.equal(msgs, 1, 'one message');
    assert.equal(pl.govs, null);
    assert.ok(g.ents.every((e) => e.dead || e.gov !== h.id), 'no tag left');
  }
});

/** every number in the state (the governors' and the waves' included) is an integer (determinism.test.js's walk) */
function nonInt(o, path = '', seen = new Set(), out = []) {
  if (typeof o === 'number') { if (!Number.isInteger(o)) out.push(path); return out; }
  if (!o || typeof o !== 'object' || seen.has(o)) return out;
  seen.add(o);
  if (o instanceof Map) { for (const [k, v] of o) nonInt(v, `${path}.${k}`, seen, out); return out; }
  for (const k of Object.keys(o)) nonInt(o[k], `${path}.${k}`, seen, out);
  return out;
}

test('determinism and resume with Full at work (A4 review): Attack waves, Reinforce, research and the extra producers replay to the same hashes', async () => {
  const { LocalSession } = await import('../src/client/session.js');
  const setup = { seed: 5, map: 'crossing', tech: 'deep', players: [{ name: 'A', faction: 'lumen', team: 0 }, { name: 'B', faction: 'thorn', team: 1, ai: 'normal' }] };
  const s = new LocalSession(setup, 0);
  const g0 = s.game;
  const h = hub(g0, 0);
  const ev = {};
  const hs = [];
  const tickOn = (x, until, rec) => {
    while (x.game.tick < until && !x.game.over) {
      const t = x.game.tick;
      if (x === s) {
        if (t === 1) { s.send({ t: 'auto', ids: [h.id], lv: 3 }); s.send({ t: 'auto', ids: [h.id], surplus: 2 }); }
        if (t % 600 === 2) { s.system({ t: 'grant', seat: 0, ore: t === 2 ? 3000 : 600, flux: t === 2 ? 1500 : 200 }); }
        if (t % 600 === 3) s.send({ t: 'fund', ids: [h.id], ore: t === 3 ? 3000 : 600, flux: t === 3 ? 1500 : 200 });
        // the team sees the enemy base early: a scout at its start (the waves go only to seen bases)
        if (t === 60 * TPS) { const p1 = s.game.players[1]; s.system({ t: 'spawn', seat: 0, type: 'l_warden', n: 1, tx: Math.floor(p1.startX / TILE) - 5, ty: Math.floor(p1.startY / TILE) - 5 }); }
        if (t === 9 * 60 * TPS) s.send({ t: 'auto', ids: [h.id], surplus: 1 });
      }
      x.tick();
      if (rec) {
        for (const e of x.game.events) {
          if (e.k === 'gov' && e.owner === 0) ev[e.m] = (ev[e.m] || 0) + 1;
          if (e.k === 'research' && e.owner === 0 && e.gov) ev.research = (ev.research || 0) + 1;
        }
        if (x.game.tick % 600 === 0) hs.push(hashGame(x.game));
      }
    }
  };
  tickOn(s, 11 * 60 * TPS, true);
  assert.ok((ev.wave || 0) >= 1, `waves ${JSON.stringify(ev)}`);
  assert.ok((ev.reinf || 0) >= 1, `Reinforce sends ${JSON.stringify(ev)}`);
  assert.ok((ev.research || 0) >= 1, `research by the base ${JSON.stringify(ev)}`);
  assert.ok(!ev.error, 'no governor error');
  const prods = g0.ents.filter((e) => !e.dead && e.gov === h.id && TYPES[e.t].kind === 'building' && TYPES[e.t].tags.includes('producer') && !isHub(e));
  assert.ok(prods.length >= 2, `${prods.length} producers`);
  assert.deepEqual(nonInt(g0), []);
  // resume from the log: the same hash at the same tick, then both go on identically (the Surplus changed again)
  const rep = JSON.parse(JSON.stringify(s.snapshot()));
  const r = await LocalSession.resume(rep, () => {}, { slice: 0 });
  assert.ok(r.ok, `resume failed: ${r.reason}`);
  assert.equal(r.session.game.tick, g0.tick);
  assert.equal(hashGame(r.session.game), hashGame(g0));
  for (const x of [s, r.session]) {
    x.paused = false;
    x.send({ t: 'auto', ids: [h.id], surplus: 2 });
    for (let i = 0; i < 90 * TPS && !x.game.over; i++) x.tick();
  }
  assert.equal(hashGame(r.session.game), hashGame(g0));
  assert.ok(hs.length >= 10);
});

test('a Full base that mines out keeps its army working (A4 review): a wave under way still ends and comes home, the army count stays live', () => {
  const { g, h, wave } = fullWave();
  for (const id of [...h.gov.res, ...h.gov.vents]) { const o = g.byId.get(id); if (o) o.amount = 0; }
  run(g, 2 * TPS);
  assert.equal(h.gov.st, 'mined');
  assert.ok(h.gov.wv, 'the wave goes on');
  // the wave falls below a third of its power: it turns home although the base mines nothing
  const alive = wave.filter((u) => !u.dead);
  for (const u of alive.slice(0, Math.ceil(alive.length * 0.8))) _test.kill(g, u);
  const left = alive.filter((u) => !u.dead);
  const as0 = h.gov.as;
  run(g, 2 * TPS);
  assert.equal(h.gov.wv, null, 'the wave ended');
  assert.ok(left.every((u) => u.gov === h.id && u.orders[0] && u.orders[0].k === 'guard'), 'its survivors walk home on guard');
  assert.ok(h.gov.as < as0, `the army count follows (${as0} -> ${h.gov.as})`);
  assert.ok(!g.events.some((e) => e.k === 'gov' && e.m === 'error'));
});

test('a wave that comes no closer to its target for 90 s turns home (A4 review: an unreachable target never holds it forever)', () => {
  const { g, h, wave } = fullWave();
  const at = new Map(wave.map((u) => [u.id, [u.x, u.y]]));
  let ended = -1;
  for (let i = 0; i < 100 * TPS && ended < 0; i++) {
    for (const u of wave) if (!u.dead) { const [x, y] = at.get(u.id); u.x = x; u.y = y; } // held where it stands
    step(g);
    if (!h.gov.wv) ended = i;
  }
  assert.ok(ended >= GOV.waveStall - 2 * 20 && ended <= GOV.waveStall + 40, `ended after ${ended} ticks`);
  assert.ok(wave.filter((u) => !u.dead).every((u) => u.gov === h.id && u.orders[0] && u.orders[0].k === 'guard'), 'home on guard');
});

test('Reinforce never sends a Jackrig (A4 review): it stays the base\'s anti-air while the other surplus units go', () => {
  const g = createGame({ seed: 1, map: 'duel', tech: 'deep', players: [{ name: 'P0', faction: 'forge' }, { name: 'P1', faction: 'thorn' }] });
  g.rethrow = true;
  const h = hub(g, 0);
  const hx = Math.floor(h.x / TILE), hy = Math.floor(h.y / TILE);
  for (let i = 0; i < 12; i++) _test.spawnUnit(g, 'f_rifle', 0, (hx + 3 + (i % 4)) * TILE, (hy + 4 + (i >> 2)) * TILE);
  const j = _test.spawnUnit(g, 'f_outrig', 0, (hx + 5) * TILE, (hy - 4) * TILE);
  const r = [0, 1, 2].map((i) => _test.spawnUnit(g, 'f_rifle', 0, (hx + 6 + i) * TILE, (hy - 4) * TILE));
  _test.recount(g);
  g.players[0].ore = 3000; g.players[0].flux = 1000;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 3 });
  applyCommand(g, 0, { t: 'auto', ids: [h.id], surplus: 1 });
  assert.equal(j.gov, h.id);
  run(g, 20 * TPS);
  assert.ok(r.every((u) => u.gov === 0), 'the other surplus units are yours');
  assert.equal(j.gov, h.id, 'the Jackrig stays the base\'s');
  assert.ok((j.x - h.x) ** 2 + (j.y - h.y) ** 2 < (12 * TILE) ** 2, 'at home');
});

test('hash tags (A4 review): the Surplus, the wave and its cooldown each have their own tag, apart from the seat\'s settings', () => {
  const mk = () => {
    const g = newGame({ factions: ['forge', 'thorn'] });
    const h = hub(g, 0);
    applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 3 });
    run(g, 50);
    return { g, h };
  };
  const A = mk(), B = mk();
  assert.equal(hashGame(A.g), hashGame(B.g));
  A.h.gov.sp = 1; B.g.players[0].prefs = 1;
  assert.notEqual(hashGame(A.g), hashGame(B.g), 'Surplus 1 is not the settings 1');
  A.h.gov.sp = 0; B.g.players[0].prefs = 0;
  assert.equal(hashGame(A.g), hashGame(B.g));
  A.h.gov.wc = 1234;
  assert.notEqual(hashGame(A.g), hashGame(B.g), 'the wave cooldown is hashed');
  A.h.gov.wc = 0; A.h.gov.wv = { ids: [], t: 0, tt: '', x: 0, y: 0, p0: 0, bd: 0, bt: 0 };
  assert.notEqual(hashGame(A.g), hashGame(B.g), 'a wave (even an empty one) is hashed');
});

test('Full lowered to Defend (A4 review): research the base started is yours, and Full\'s item at the producer Defend keeps joins the garrison', () => {
  const { g, h } = fullMain('forge');
  run(g, 6 * 60 * TPS);
  const lab = g.ents.find((e) => !e.dead && e.owner === 0 && e.t === FACTIONS.forge.lab && e.done);
  assert.ok(lab, 'the base built its lab');
  if (!lab.res) { lab.res = { up: 'a1', prog: 0, gov: h.id }; g.players[0].busy.a1 = true; } else lab.res.gov = h.id;
  const keep = tagged(g, h).filter((e) => e.t === PRODUCER.forge && e.done).sort((a, b) => a.id - b.id)[0];
  keep.queue.length = 0; keep.queue.push('f_rifle'); keep.prog = 0;
  h.gov.pqs = [keep.id]; h.gov.pq = 0;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 2 });
  assert.equal(lab.res.gov, 0, 'the research button no longer names the base');
  assert.equal(h.gov.pq, keep.id, 'Defend tracks the item');
  const before = new Set(g.ents.map((e) => e.id));
  let u = null;
  for (let i = 0; i < 40 * TPS && !u; i++) { step(g); u = g.ents.find((e) => !before.has(e.id) && e.t === 'f_rifle' && e.owner === 0) || null; }
  assert.ok(u, 'the unit came out');
  assert.equal(u.gov, h.id, 'it joins the garrison');
});

// M6 (BACKLOG, A4 review): a Thornkin base raided by Hawks trains a Burrback (its first one goes ahead of the Spitters
// the flyers raised, ai.js fullFirst)
for (const [fac, foe, raider, n, want] of [['forge', 'thorn', 't_wasp', 3, 'f_outrig'], ['lumen', 'thorn', 't_skitter', 6, 'l_cantor'], ['thorn', 'forge', 'f_hawk', 3, 't_burr']]) {
  test(`${fac} under repeated raids by ${raider} (A4 review): the base still builds its tech producer and trains a ${want}`, () => {
    const g = createGame({ seed: 3, map: 'duel', tech: 'deep', players: [{ name: 'P0', faction: fac }, { name: 'P1', faction: foe }] });
    g.rethrow = true;
    const h = hub(g, 0);
    applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 3 });
    let made = 0;
    while (g.tick < 10 * 60 * TPS && !g.over) {
      step(g);
      for (const e of g.events) if (e.k === 'trained' && e.owner === 0 && (e.t || e.type) === want) made++;
      if (g.tick >= 3 * 60 * TPS && g.tick % (90 * TPS) === 0) {
        const ids = [];
        for (let i = 0; i < n; i++) ids.push(_test.spawnUnit(g, raider, 1, h.x + 16 * TILE + (i % 3) * TILE, h.y + Math.floor(i / 3) * TILE).id);
        _test.recount(g);
        applyCommand(g, 1, { t: 'attack', ids, x: h.x, y: h.y });
      }
    }
    const have = (t) => g.ents.some((e) => !e.dead && e.owner === 0 && e.t === t);
    const tp = { forge: 'f_foundry', lumen: 'l_resonator', thorn: 't_den' }[fac];
    assert.ok(have(tp), `a ${tp}`);
    const alive = g.ents.filter((e) => !e.dead && e.owner === 0 && (e.t === want || TYPES[e.t].mode && TYPES[e.t].mode.to === want)).length;
    assert.ok(made + alive >= 1, `${want}: ${made} trained, ${alive} alive`);
  });
}

test('texts (A4 review): the Attack waves hint, research a base finished, a Thornkin base that builds both Thorn Spines says so', () => {
  const { g, h } = fullMain('thorn', { seed: 2 });
  const T = (st, extra = {}) => nowText(g, { ...h, gov: { ...h.gov, st, ...extra } });
  assert.match(T('nowave', { sa: 9, sb: 16 }), /no enemy base seen yet, scout one to start \(9\/16 supply ready\)/);
  assert.match(govResearchText(g, { k: 'research', owner: 0, up: 'w2', gov: h.id }), /base: Weapons II complete$/);
  assert.match(govResearchText(g, { k: 'research', owner: 0, up: 'a1', gov: h.id }), /Carapace I complete$/);
  let on = null;
  for (let i = 0; i < 40 && !on; i++) { step(g); on = g.events.find((e) => e.k === 'gov' && e.m === 'on') || null; }
  assert.ok(on);
  assert.equal(on.tt, 2, 'a Skitter army gets both Thorn Spines');
  assert.match(govMessage(g, on), /2 Thorn Spines/);
});

test('M6 (AUTOMATION.md 9 row M6): in Deep Tier a Full base builds its tier-3 structure after 10:00 (just beyond a crowded area if need be) and trains its first siege unit ahead of line units when its army has room; never in Classic', () => {
  for (const [fac, siege] of [['forge', 'f_breaker'], ['lumen', null]]) {
    const { g, h } = fullMain(fac, { tech: 'deep' });
    const t3 = FACTIONS[fac].t3;
    let at = 0;
    while (g.tick < 12 * 60 * TPS && !at) { step(g); if (g.ents.some((e) => !e.dead && e.owner === 0 && e.t === t3)) at = g.tick; }
    assert.ok(at >= GOV.t3At, `${fac}: the ${t3} placed after 10:00 (${at / TPS} s)`);
    const site = g.ents.find((e) => e.owner === 0 && e.t === t3);
    while (!site.done && !site.dead && g.tick < 14 * 60 * TPS) step(g);
    assert.ok(site.done, `${fac}: the ${t3} finished`);
    // losses: 8 supply of the army dies, the base refills it
    let freed = 0;
    for (const u of armyOf(g, h)) if (freed < 8) { freed += TYPES[u.t].supply; _test.kill(g, u, -1); }
    _test.recount(g);
    const made = new Set();
    const t0 = g.tick;
    while (g.tick < t0 + 90 * TPS) { step(g); for (const e of g.events) if (e.k === 'trained' && e.owner === 0) made.add(e.t); }
    if (siege) assert.ok(made.has(siege), `${fac}: a ${siege} among ${[...made]}`);
    else assert.ok(![...made].some((t) => t.startsWith('l_helio')), 'a Full Lumen base never trains a Heliostat (unfolding is the player\'s decision)');
  }
  const { g } = fullMain('forge');
  while (g.tick < 13 * 60 * TPS) step(g);
  assert.ok(!g.ents.some((e) => e.owner === 0 && e.t === FACTIONS.forge.t3), 'Classic: no tier-3 structure');
});

test('a governed base never adopts a Heliostat (M6 review): an idle unfolded one in its area stays yours, unfolded, at Defend and at Full', () => {
  for (const lv of [2, 3]) {
    const g = createGame({ seed: 1, map: 'duel', tech: 'deep', players: [{ name: 'P0', faction: 'lumen' }, { name: 'P1', faction: 'forge' }] });
    g.rethrow = true;
    const h = hub(g, 0);
    const hx = Math.floor(h.x / TILE), hy = Math.floor(h.y / TILE);
    const he = _test.spawnUnit(g, 'l_helio_d', 0, hx * TILE + 5 * TILE, hy * TILE + 4 * TILE);
    const folded = _test.spawnUnit(g, 'l_helio', 0, hx * TILE + 4 * TILE, hy * TILE + 6 * TILE);
    const warden = _test.spawnUnit(g, 'l_warden', 0, hx * TILE + 3 * TILE, hy * TILE + 5 * TILE);
    _test.recount(g);
    applyCommand(g, 0, { t: 'auto', ids: [h.id], lv });
    run(g, 30 * TPS);
    assert.equal(he.gov || 0, 0, `level ${lv}: not adopted`);
    assert.equal(folded.gov || 0, 0, `level ${lv}: a folded one neither`);
    assert.equal(he.t, 'l_helio_d', `level ${lv}: still unfolded`);
    assert.equal(he.orders.length, 0, `level ${lv}: no order given`);
    assert.equal(warden.gov, h.id, `level ${lv}: other idle units still join`);
  }
});
