// Base Autonomy, level 1 Upkeep, and the two Automation settings (docs/AUTOMATION.md 3.1, 5, 8.5 A2 gates).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, step, applyCommand, hashGame, _test, TYPES, FACTIONS } from '../src/sim/game.js';
import { TILE, TPS } from '../src/sim/math.js';
import { GOV, isGov, ledgerView, baseResources, spareWorkers, committed, autoBlock } from '../src/sim/gov.js';
import { run, unit, building, hub, newGame } from './sim-helpers.js';

const isWorker = (e) => TYPES[e.t].tags.includes('worker');
const workers = (g, s) => g.ents.filter((e) => !e.dead && e.owner === s && e.orders && isWorker(e));
const errsOf = (g, s = 0) => g.events.filter((e) => e.k === 'err' && e.owner === s);

/** the expansion nearest seat 0's start */
function expansion(g, seat = 0, nth = 0) {
  const s = g.map.starts[seat];
  const bases = g.map.bases.filter((b) => !(b.x === s.x && b.y === s.y) && !g.map.starts.some((t) => t.x === b.x && t.y === b.y));
  bases.sort((a, b) => ((a.x - s.x) ** 2 + (a.y - s.y) ** 2) - ((b.x - s.x) ** 2 + (b.y - s.y) ** 2));
  return bases[nth];
}

/** a game with a finished second main building for seat 0 at its nearest expansion */
function withBase(map, fac, { tech, seed = 1, players } = {}) {
  const g = createGame({ seed, map, players: players || [{ name: 'P0', faction: fac }, { name: 'P1', faction: 'forge' }], ...(tech ? { tech } : {}) });
  g.rethrow = true;
  const B = expansion(g);
  const h = _test.spawnBuilding(g, FACTIONS[fac].hub, 0, B.x - 2, B.y - 2, true);
  _test.recount(g);
  return { g, h, pl: g.players[0] };
}

/** every ledger invariant (5.3) for every seat: earmarks >= 0, each <= its cap, sum <= bank, spent <= got */
function ledgerOk(g, where, afterCmd = false) {
  // right after a command that spent by hand, the raw earmarks may exceed the bank until the next read clamps them
  // (5.3: every read clamps; step() clamps at its end): then the clamped view is what must hold
  if (afterCmd) {
    for (const pl of g.players) {
      if (!pl.govs) continue;
      const v = ledgerView(g, pl.seat);
      assert.ok(v.ore <= Math.max(0, pl.ore) && v.flux <= Math.max(0, pl.flux), `${where}: clamped view within the bank`);
      for (const id of pl.govs) { const G = g.byId.get(id).gov; assert.ok(G.ore >= 0 && G.ore <= GOV.cap[G.lv] && G.flux >= 0, `${where}: earmark range`); }
    }
    return;
  }
  for (const pl of g.players) {
    if (!pl.govs) continue;
    let o = 0, f = 0;
    for (const id of pl.govs) {
      const b = g.byId.get(id);
      assert.ok(isGov(b), `${where}: a listed hub is governed`);
      const G = b.gov;
      assert.ok(Number.isInteger(G.ore) && G.ore >= 0 && G.ore <= GOV.cap[G.lv], `${where}: ore earmark ${G.ore}`);
      assert.ok(Number.isInteger(G.flux) && G.flux >= 0 && G.flux <= GOV.capF[G.lv], `${where}: flux earmark ${G.flux}`);
      assert.ok(G.spent <= G.got, `${where}: spent ${G.spent} <= got ${G.got}`);
      o += G.ore; f += G.flux;
    }
    assert.ok(o <= Math.max(0, pl.ore), `${where}: earmarks ${o} <= bank ${pl.ore}`);
    assert.ok(f <= Math.max(0, pl.flux), `${where}: flux earmarks ${f} <= bank ${pl.flux}`);
    assert.deepEqual(pl.govs, [...pl.govs].sort((a, b) => a - b), `${where}: govs sorted`);
  }
}

/**
 * Run an Upkeep base from 'funds' (two Add funds taps, no workers there) or 'adopt' (6 workers of the main base mine
 * there at switch-on, no funds). -> { first20 (s, -1: never), log } and checks invariants and governor errors every tick.
 */
function upkeep(map, fac, mode, secs = 420) {
  const { g, h, pl } = withBase(map, fac);
  if (mode === 'adopt') {
    pl.ore = 2000;
    const ws = workers(g, 0).slice(0, 6);
    const node = g.byId.get(baseResources(g, h).res[0]);
    applyCommand(g, 0, { t: 'gather', ids: ws.map((w) => w.id), target: node.id });
    run(g, 400);
  }
  pl.ore = 200;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  if (mode === 'funds') { applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100 }); applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100 }); }
  assert.deepEqual(errsOf(g), [], 'switching on raises nothing');
  pl.ore = mode === 'funds' ? 200 : 0;
  const t0 = g.tick;
  const log = { first20: -1, ext: [], sup: [], max: 0, govEvents: [] };
  const X = FACTIONS[fac].extractor, S = FACTIONS[fac].supply;
  for (let i = 0; i < secs * TPS; i++) {
    step(g);
    for (const e of g.events) {
      if (e.k === 'err' && e.owner === 0) assert.fail(`governor err at ${g.tick}: ${e.msg}`);
      if (e.k === 'gov' && e.owner === 0) log.govEvents.push(e.m);
      if (e.k === 'placed' && e.gov === h.id) {
        if (e.t === X) log.ext.push({ t: g.tick, ore: oreWorkers(g, h) });
        if (e.t === S) log.sup.push({ t: g.tick, free: pl.supplyCap - pl.supply });
      }
    }
    if (g.tick % 20 === 0) ledgerOk(g, `${map} ${fac} ${mode} tick ${g.tick}`);
    if (log.first20 < 0 && h.gov.wk >= 20) log.first20 = (g.tick - t0) / TPS;
    log.max = Math.max(log.max, h.gov.wk);
  }
  return { g, h, pl, log };
}
/** workers gathering at the base's ore nodes */
function oreWorkers(g, h) {
  const res = new Set(h.gov.res);
  return workers(g, h.owner).filter((w) => w.orders[0] && w.orders[0].k === 'gather' && res.has(w.orders[0].target)).length;
}

for (const map of ['duel', 'crossing', 'folds']) {
  for (const fac of ['forge', 'thorn', 'lumen']) {
    test(`A2 worker gate, ${fac} on ${map}: 20 workers by 6:00 from two Add funds taps, by 4:30 from 6 adopted; extractors once crewed; supply only when short; target held`, () => {
      for (const mode of ['funds', 'adopt']) {
        const { g, h, log } = upkeep(map, fac, mode);
        const gate = mode === 'funds' ? 360 : 270;
        assert.ok(log.first20 > 0 && log.first20 <= gate, `${mode}: first 20 workers at ${log.first20} s (gate ${gate} s)`);
        // the target is held: every worker slot filled at the end (Thornkin replace the Grub a Sap Well took)
        assert.equal(h.gov.wk, h.gov.wt, `${mode}: workers ${h.gov.wk}/${h.gov.wt} at 7:00`);
        assert.ok(h.gov.wt >= 20, `${mode}: target ${h.gov.wt}`);
        // one extractor per free vent in sight, each placed only once 6 ore workers per extractor mine there
        const vents = h.gov.vents.length;
        assert.equal(log.ext.length, vents, `${mode}: ${log.ext.length} extractors for ${vents} vents`);
        log.ext.forEach((x, i) => assert.ok(x.ore >= GOV.extAt * (i + 1) - 1, `${mode}: extractor ${i + 1} placed with ${x.ore} ore workers`));
        for (const s of log.sup) assert.ok(s.free <= 10, `${mode}: supply structure placed with ${s.free} free supply`);
        assert.equal(log.govEvents.filter((m) => m === 'on').length, 1, `${mode}: one activation line`);
        assert.ok(!log.govEvents.includes('error'), `${mode}: no governor error`);
        ledgerOk(g, 'end');
      }
    });
  }
}

test('Thornkin: a Sap Well morphs a Grub of the base, and the base trains its replacement', () => {
  const { g, h, log } = upkeep('duel', 'thorn', 'funds', 330);
  assert.ok(log.ext.length >= 1);
  assert.equal(h.gov.wk, h.gov.wt);
  assert.ok(g.ents.some((e) => !e.dead && e.t === FACTIONS.thorn.extractor && e.gov === h.id), 'the Sap Well carries the base tag');
});

test('a box selection told to gather at the base keeps the tags and trains nothing extra', () => {
  const { g, h, pl } = upkeep('duel', 'forge', 'funds', 330);
  pl.ore = 5000;
  const before = workers(g, 0).length;
  const mine = workers(g, 0).filter((w) => w.gov === h.id);
  const node = g.byId.get(h.gov.res[1]);
  applyCommand(g, 0, { t: 'gather', ids: mine.map((w) => w.id), target: node.id });
  assert.ok(mine.every((w) => w.gov === h.id), 'a gather onto its own base keeps the tag');
  run(g, 60 * TPS);
  assert.equal(workers(g, 0).length, before, 'no extra training');
  // a move elsewhere takes them over: untagged
  applyCommand(g, 0, { t: 'move', ids: [mine[0].id], x: mine[0].x + 3 * TILE, y: mine[0].y });
  assert.equal(mine[0].gov, 0);
});

test('overlapping bases on Heather Folds: each base owns only its own resources (the nearer main building)', () => {
  const g = createGame({ seed: 3, map: 'folds', players: [{ faction: 'forge' }, { faction: 'forge' }] });
  g.rethrow = true;
  // the two bases closest to each other
  let pair = null, bd = Infinity;
  const B = g.map.bases;
  for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
    const d = (B[i].x - B[j].x) ** 2 + (B[i].y - B[j].y) ** 2;
    if (d < bd) { bd = d; pair = [B[i], B[j]]; }
  }
  const hs = pair.map((b) => _test.spawnBuilding(g, 'f_hub', 0, b.x - 2, b.y - 2, true));
  _test.recount(g);
  applyCommand(g, 0, { t: 'auto', ids: hs.map((x) => x.id), lv: 1 });
  const [a, b] = hs.map((x) => new Set([...x.gov.res, ...x.gov.vents]));
  for (const id of a) assert.ok(!b.has(id), `resource ${id} owned by one base only`);
  for (const [x, own] of [[hs[0], a], [hs[1], b]]) {
    for (const id of own) {
      const r = g.byId.get(id);
      const mine = (x.x - r.x) ** 2 + (x.y - r.y) ** 2;
      for (const o of g.ents) if (!o.dead && o !== x && TYPES[o.t].tags.includes('hub')) assert.ok(mine <= (o.x - r.x) ** 2 + (o.y - r.y) ** 2, 'nearest main building');
    }
  }
});

test('adoption happens at switch-on only: a worker idle in the base area later stays yours', () => {
  const { g, h } = withBase('duel', 'forge');
  g.players[0].ore = 0;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  run(g, 2);
  const w = unit(g, 'f_worker', 0, h.x / TILE + 3, h.y / TILE + 3);
  run(g, 5 * TPS);
  assert.equal(w.gov, 0);
  assert.equal(w.orders.length, 0, 'the base never orders a worker it does not own');
  // a worker you send to mine there joins the base (it works there)
  applyCommand(g, 0, { t: 'gather', ids: [w.id], target: h.gov.res[0] });
  run(g, 2 * TPS);
  assert.equal(w.gov, h.id);
});

test('Take spare workers: only workers above two per node at your other bases, at most what the base needs; refused with nothing spare', () => {
  const { g, h, pl } = withBase('duel', 'lumen');
  const main = hub(g, 0);
  assert.deepEqual(spareWorkers(g, 0, h), [], 'the starting workers are not spare');
  applyCommand(g, 0, { t: 'auto', ids: [h.id], take: 1 });
  assert.equal(errsOf(g).length, 1, 'refused with a reason');
  // 10 more workers at the main base: 8 nodes x 2 = 16 is saturation
  pl.ore = 5000;
  const node = g.ents.find((e) => e.t === 'ore' && (e.x - main.x) ** 2 + (e.y - main.y) ** 2 < (8 * TILE) ** 2);
  for (let i = 0; i < 16; i++) { const w = unit(g, 'l_worker', 0, main.x / TILE + 3, main.y / TILE + 3); applyCommand(g, 0, { t: 'gather', ids: [w.id], target: node.id }); }
  run(g, 10);
  const spare = spareWorkers(g, 0, h);
  assert.ok(spare.length > 0);
  g.events.length = 0;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  applyCommand(g, 0, { t: 'auto', ids: [h.id], take: 1 });
  assert.ok(spare.every((id) => g.byId.get(id).gov === h.id && g.byId.get(id).orders[0].k === 'gather'), 'they go to work at the base, tagged');
  assert.ok(spare.every((id) => h.gov.res.includes(g.byId.get(id).orders[0].target)));
  assert.ok(g.events.some((e) => e.k === 'gov' && e.m === 'take' && e.n === spare.length));
});

test('hub destroyed during a Forge build: the base build is dropped, its workers go home, one message, no err', () => {
  const { g, h, pl } = withBase('duel', 'forge');
  pl.ore = 200;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100 }); applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 100 });
  pl.ore = 300;
  run(g, 200 * TPS, () => g.ents.some((e) => !e.dead && e.orders && e.orders.some((o) => o.k === 'build' && o.gov === h.id)));
  const builder = g.ents.find((e) => !e.dead && e.orders && e.orders.some((o) => o.k === 'build' && o.gov === h.id));
  assert.ok(builder, 'the base gave a build order');
  const tagged = workers(g, 0).filter((w) => w.gov === h.id);
  g.events.length = 0;
  _test.kill(g, h);
  assert.ok(!builder.orders.some((o) => o.k === 'build' && o.gov), 'the build is dropped');
  assert.ok(tagged.every((w) => w.gov === 0), 'everything untagged');
  assert.equal(pl.govs, null);
  const lost = g.events.filter((e) => e.k === 'gov' && e.m === 'lost');
  assert.equal(lost.length, 1);
  run(g, 5 * TPS);
  assert.deepEqual(errsOf(g), []);
  assert.ok(tagged.filter((w) => !w.dead && !w.inside).every((w) => w.orders.length && w.orders[0].k === 'gather'), 'workers sent to another base');
});

test('hub destroyed during a Thornkin morph: the Sap Well goes on as yours, nothing breaks', () => {
  const { g, h, pl } = withBase('duel', 'thorn');
  pl.ore = 200;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 200 });
  pl.ore = 300;
  run(g, 300 * TPS, () => g.ents.some((e) => !e.dead && !e.done && e.t === FACTIONS.thorn.extractor && e.gov === h.id));
  const site = g.ents.find((e) => !e.dead && !e.done && e.t === FACTIONS.thorn.extractor && e.gov === h.id);
  assert.ok(site, 'a Sap Well is morphing');
  _test.kill(g, h);
  assert.equal(site.gov, 0);
  run(g, 60 * TPS);
  assert.ok(site.done && !site.dead, 'it finished');
  assert.deepEqual(errsOf(g), []);
});

test('salvage switches Autonomy off first; Off untags everything and releases the funds; set again keeps state sane', () => {
  const { g, h, pl } = withBase('duel', 'forge');
  pl.ore = 1000;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 300 });
  assert.equal(h.gov.ore, 300);
  assert.equal(ledgerView(g, 0).ore, 300);
  run(g, 60 * TPS);
  const tagged = g.ents.filter((e) => !e.dead && e.gov === h.id);
  assert.ok(tagged.length > 0);
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 0 });
  assert.equal(h.gov, 0);
  assert.ok(tagged.every((e) => !e.gov));
  assert.equal(ledgerView(g, 0).ore, 0, 'funds released');
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  assert.ok(isGov(h));
  applyCommand(g, 0, { t: 'salvage', id: h.id });
  assert.equal(h.gov, 0, 'salvage turns it off');
  assert.ok(h.salv > 0);
  assert.match(autoBlock(g, 0, h, 1), /in progress/);
});

test('levels need the lobby setting (Basic: Upkeep, Limited: Defend, Full: Full and Surplus); at most 6 bases on Upkeep', () => {
  for (const [auto, ok] of [['basic', false], ['limited', true], ['full', true]]) {
    const L = createGame({ seed: 1, map: 'duel', auto, players: [{ faction: 'forge' }, { faction: 'forge' }] });
    applyCommand(L, 0, { t: 'auto', ids: [hub(L, 0).id], lv: 2 });
    assert.equal(isGov(hub(L, 0)) && hub(L, 0).gov.lv === 2, ok, auto);
    if (!ok) assert.match(L.events.filter((e) => e.k === 'err').at(-1).msg, /not allowed/);
    // Full (phase A4) only with the Full setting; the Surplus switch likewise
    applyCommand(L, 0, { t: 'auto', ids: [hub(L, 0).id], lv: 3 });
    assert.equal(isGov(hub(L, 0)) && hub(L, 0).gov.lv === 3, auto === 'full', auto);
    applyCommand(L, 0, { t: 'auto', ids: [hub(L, 0).id], surplus: 1 });
    assert.equal(isGov(hub(L, 0)) ? hub(L, 0).gov.sp : 0, auto === 'full' ? 1 : 0, auto);
    if (auto !== 'full') assert.match(L.events.filter((e) => e.k === 'err').at(-1).msg, /Surplus is for/);
  }
  const off = createGame({ seed: 1, map: 'duel', auto: 'off', players: [{ faction: 'forge' }, { faction: 'forge' }] });
  applyCommand(off, 0, { t: 'auto', ids: [hub(off, 0).id], lv: 1 });
  assert.equal(hub(off, 0).gov, 0);
  applyCommand(off, 0, { t: 'fund', ids: [hub(off, 0).id], ore: 100 });
  assert.equal(off.players[0].govs, null);
  const basic = createGame({ seed: 1, map: 'duel', auto: 'basic', players: [{ faction: 'forge' }, { faction: 'forge' }] });
  applyCommand(basic, 0, { t: 'auto', ids: [hub(basic, 0).id], lv: 1 });
  assert.ok(isGov(hub(basic, 0)));
  // seven hubs: the seventh is refused
  const big = createGame({ seed: 1, map: 'saltire', players: [{ faction: 'forge' }, { faction: 'forge' }] });
  const hubs = [hub(big, 0)];
  for (const b of big.map.bases.slice(0, 8)) if (hubs.length < 7 && !big.map.starts.some((s) => s.x === b.x && s.y === b.y)) hubs.push(_test.spawnBuilding(big, 'f_hub', 0, b.x - 2, b.y - 2, true));
  _test.recount(big);
  applyCommand(big, 0, { t: 'auto', ids: hubs.map((x) => x.id), lv: 1 });
  assert.equal(hubs.filter(isGov).length, GOV.maxUpkeep);
  assert.match(big.events.filter((e) => e.k === 'err').at(-1).msg, /At most 6/);
});

test('noAuto (tutorial) and noGov (Chapter 1) refuse Autonomy; noAuto also refuses the settings', () => {
  for (const flag of ['noAuto', 'noGov']) {
    const g = createGame({ seed: 1, map: 'duel', players: [{ faction: 'forge' }, { faction: 'forge' }], scenario: { [flag]: true } });
    const h0 = hub(g, 0);
    applyCommand(g, 0, { t: 'auto', ids: [h0.id], lv: 1 });
    applyCommand(g, 0, { t: 'fund', ids: [h0.id], ore: 100 });
    applyCommand(g, 0, { t: 'pref', k: 'work', on: true });
    assert.equal(h0.gov, 0, flag);
    assert.equal(g.players[0].govs, null, flag);
    assert.equal(g.players[0].prefs, flag === 'noAuto' ? 0 : 1, flag);
  }
});

test('caretaker: while a computer covers the seat the base pauses and keeps every tag; after the release it goes on', () => {
  const { g, h, pl } = upkeep('duel', 'lumen', 'funds', 150);
  const tagged = g.ents.filter((e) => !e.dead && e.gov === h.id).map((e) => e.id);
  assert.ok(tagged.length > 5);
  applyCommand(g, -1, { t: 'ai', seat: 0, level: 'normal', hold: true });
  run(g, 30 * TPS);
  assert.equal(h.gov.st, 'caretaker');
  assert.ok(tagged.every((id) => { const e = g.byId.get(id); return !e || e.dead || e.gov === h.id; }), 'the computer never untags');
  applyCommand(g, -1, { t: 'human', seat: 0 });
  assert.equal(pl.ai, null);
  run(g, 3 * TPS);
  assert.notEqual(h.gov.st, 'caretaker');
  ledgerOk(g, 'after release');
});

test('computer players never use Autonomy; Easy automatic workers skip a governed hub and count only untagged workers', () => {
  const g = createGame({ seed: 4, map: 'duel', players: [{ faction: 'forge', ai: 'easy' }, { faction: 'thorn', ai: 'hard' }] });
  run(g, 4 * 60 * TPS);
  assert.ok(g.players.every((p) => p.govs === null && p.prefs === 0));
  assert.ok(g.ents.every((e) => !e.gov));
  // an Easy human (automatic workers) with a governed base: autoWorkers trains nowhere there
  const { g: e, h, pl } = withBase('duel', 'forge', { players: [{ faction: 'forge', ai: null }, { faction: 'forge' }] });
  pl.autoW = 1;
  pl.ore = 0;
  applyCommand(e, 0, { t: 'auto', ids: [h.id], lv: 1 });
  run(e, 10 * TPS);
  assert.equal(h.queue.length, 0, 'no worker queued at the governed hub without funds');
});

test('the supply reserve: the base never trains into the last max(4, cap/10) free supply, and builds supply instead', () => {
  const { g, h, pl } = withBase('duel', 'forge');
  pl.ore = 400;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 300 });
  pl.ore = 300;
  let trains = 0;
  for (let i = 0; i < 300 * TPS; i++) {
    const q = h.queue.length;
    step(g);
    if (h.queue.length > q && h.gov.tq) {
      trains++;
      const R = Math.max(GOV.reserve, Math.ceil(pl.supplyCap / 10));
      assert.ok(pl.supplyCap - pl.supply >= R, `trained with ${pl.supplyCap - pl.supply} free supply (reserve ${R})`);
    }
  }
  assert.ok(trains >= 5, `${trains} workers trained`);
  assert.ok(g.ents.some((e) => !e.dead && e.t === 'f_supply' && e.gov === h.id), 'a Habitat when short');
});

test('governor exception path: with rethrow off one message and that governor off; with it on the error surfaces', () => {
  const { g, h } = withBase('duel', 'forge');
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  h.gov.res = null; // corrupt state: think() throws
  assert.throws(() => run(g, GOV.every + 1));
  const b = withBase('duel', 'forge');
  b.g.rethrow = false;
  applyCommand(b.g, 0, { t: 'auto', ids: [b.h.id], lv: 1 });
  b.h.gov.res = null;
  const evs = [];
  for (let i = 0; i < GOV.every + 1; i++) { step(b.g); evs.push(...b.g.events.filter((e) => e.k === 'gov')); }
  assert.deepEqual(evs.map((e) => e.m), ['error']);
  assert.equal(b.h.gov, 0);
  assert.equal(b.g.players[0].govs, null);
});

test('ledger invariants over 200 seeded random scripts (switch on and off, funds, takes, spending, kills), after every command and tick', () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let s = 0; s < 200; s++) {
    const fac = ['forge', 'thorn', 'lumen'][s % 3];
    const { g, h, pl } = withBase(s % 2 ? 'duel' : 'crossing', fac, { seed: s + 1 });
    pl.ore = 100 + rnd(900);
    pl.flux = rnd(300);
    const main = hub(g, 0);
    for (let k = 0; k < 40; k++) {
      const r = rnd(10);
      const ids = r < 5 ? [h.id] : [h.id, main.id];
      if (r === 0) applyCommand(g, 0, { t: 'auto', ids, lv: 1 });
      else if (r === 1) applyCommand(g, 0, { t: 'fund', ids, ore: rnd(400), flux: rnd(100) });
      else if (r === 2) applyCommand(g, 0, { t: 'auto', ids, lv: rnd(3) === 0 ? 0 : 1 });
      else if (r === 3) applyCommand(g, 0, { t: 'auto', ids: [h.id], take: 1 });
      else if (r === 4) pl.ore = Math.max(0, pl.ore - rnd(300)); // spending by hand
      else if (r === 5) applyCommand(g, 0, { t: 'train', ids: [rnd(2) ? main.id : h.id], type: FACTIONS[fac].worker }); // your queue, also at the base
      else if (r === 6) { const w = workers(g, 0)[rnd(8)]; if (w) applyCommand(g, 0, { t: 'move', ids: [w.id], x: w.x + TILE, y: w.y }); }
      else if (r === 7) pl.ore += rnd(200);
      else if (r === 8 && rnd(20) === 0 && !h.dead) _test.kill(g, h);
      else { const w = workers(g, 0)[rnd(8)]; if (w) applyCommand(g, 0, { t: 'build', ids: [w.id], type: FACTIONS[fac].supply, tx: (main.x >> 8) + 4 + rnd(4), ty: (main.y >> 8) + 4 + rnd(4) }); }
      ledgerOk(g, `script ${s} cmd ${k}`, true);
      for (let i = 0; i < 10; i++) { step(g); ledgerOk(g, `script ${s} cmd ${k} tick ${i}`); }
    }
  }
});

test("a player's walking build always succeeds when the bank covered it at order time, with an Upkeep base spending beside it", () => {
  const { g, h, pl } = withBase('duel', 'forge');
  pl.ore = 400;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 300 });
  pl.ore = 300 + TYPES.f_barracks.cost.ore;
  const main = hub(g, 0);
  const w = workers(g, 0).find((e) => !e.gov);
  // far from the builder: it walks a while, the base trains meanwhile
  applyCommand(g, 0, { t: 'build', ids: [w.id], type: 'f_supply', tx: (main.x >> 8) + 6, ty: (main.y >> 8) - 6 });
  assert.ok(committed(g, 0) >= TYPES.f_supply.cost.ore);
  const evs = [];
  run(g, 30 * TPS, (gg) => { evs.push(...errsOf(gg)); return gg.ents.some((e) => !e.dead && e.t === 'f_supply' && e.owner === 0 && !e.gov && !e.done); });
  assert.deepEqual(evs, []);
  assert.ok(g.ents.some((e) => !e.dead && e.t === 'f_supply' && e.owner === 0 && !e.gov), 'your build was placed');
});

test('Thornkin cancel of a base\'s Sap Well: the refund and the Grub go to you (the bank), never back into the base funds', () => {
  const { g, h, pl } = withBase('duel', 'thorn');
  pl.ore = 3000;
  const ws = workers(g, 0).slice(0, 7);
  applyCommand(g, 0, { t: 'gather', ids: ws.map((w) => w.id), target: baseResources(g, h).res[0] });
  run(g, 200);
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 300 });
  let site = null;
  run(g, 120 * TPS, (gg) => { site = gg.ents.find((e) => !e.dead && e.t === FACTIONS.thorn.extractor && e.gov === h.id && !e.done) || null; return !!site; });
  assert.ok(site, 'the base placed a Sap Well');
  const funds = h.gov.ore, bank = pl.ore, got = h.gov.got;
  const grubs = new Set(workers(g, 0).map((w) => w.id));
  applyCommand(g, 0, { t: 'cancel', id: site.id });
  assert.ok(site.dead);
  assert.equal(pl.ore, bank + Math.floor((TYPES[FACTIONS.thorn.extractor].cost.ore * 3) / 4), 'the refund goes to the bank');
  assert.equal(h.gov.ore, funds, 'not to the base funds');
  assert.equal(h.gov.got, got);
  const back = workers(g, 0).filter((w) => !grubs.has(w.id));
  assert.equal(back.length, 1, 'the Grub comes back');
  assert.equal(back[0].gov, 0, 'as an ordinary worker of yours');
  assert.deepEqual(errsOf(g), []);
  ledgerOk(g, 'after the cancel', true);
});

test('repair floors with base funds (2.3, 5.3): your Engineers never repair with the ore your bases hold; a base\'s Engineer pays from its funds and stops silently when they run short', () => {
  const { g, h, pl } = withBase('duel', 'forge');
  pl.ore = 1000;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 300 });
  const main = hub(g, 0);
  const X = (main.x >> 8) + 5, Y = (main.y >> 8) - 6;
  const s = building(g, 'f_supply', 0, X, Y);
  const half = Math.floor(TYPES.f_supply.hp / 2);
  s.hp = half;
  // yours, with the idle setting: the floor is max(100, your walking builds) plus what the bases hold
  applyCommand(g, 0, { t: 'pref', k: 'repair', on: true });
  const w = unit(g, 'f_worker', 0, X + 3, Y + 1);
  pl.ore = 350; // 300 held by the base: 50 free, below the floor of 100 + 300
  run(g, 4 * TPS);
  assert.equal(s.hp, half, 'no repair with the base\'s ore');
  assert.deepEqual(errsOf(g), []);
  pl.ore = 1000;
  run(g, 4 * TPS);
  assert.ok(s.hp > half, 'free money above the floor: it repairs');
  // a base's Engineer: an automatic repair paid from the base funds (the bank pays as for any repair)
  applyCommand(g, 0, { t: 'stop', ids: [w.id] });
  applyCommand(g, 0, { t: 'pref', k: 'repair', on: false });
  s.hp = half;
  w.gov = h.id;
  w.orders.length = 0;
  w.orders.push({ k: 'repair', target: s.id, auto: 1, until: g.tick + 20 * TPS });
  applyCommand(g, 0, { t: 'train', ids: [h.id], type: 'f_worker' }); // your queue first: the base trains nothing now
  const f0 = h.gov.ore;
  const errs = [];
  const watch = (gg) => { errs.push(...errsOf(gg)); return false; };
  run(g, 3 * TPS, watch);
  assert.ok(s.hp > half, 'the base\'s Engineer repairs');
  const paid = f0 - h.gov.ore;
  assert.ok(paid >= 1 && paid <= (3 * TPS) / 10, `${paid} ore from the base funds (1 per 10 ticks of repair)`);
  // the funds run short: it stops silently, though your free money would cover it
  h.gov.ore = 0;
  pl.ore = 5000;
  run(g, 2 * TPS, watch);
  assert.ok(!w.orders.some((o) => o.k === 'repair'), 'the repair ended');
  assert.deepEqual(errs, []);
});

test('setting Back to work: a Forge Engineer goes back to its node after a build; off: it stands idle (and only near a drop-off)', () => {
  for (const on of [false, true]) {
    const g = newGame({ factions: ['forge', 'forge'] });
    g.rethrow = true;
    const pl = g.players[0];
    pl.ore = 1000;
    if (on) applyCommand(g, 0, { t: 'pref', k: 'work', on: true });
    assert.equal(pl.prefs, on ? 1 : 0);
    const main = hub(g, 0);
    const w = workers(g, 0)[0];
    run(g, 6 * TPS); // it mines: lastNode set
    const node = w.lastNode;
    assert.ok(node);
    applyCommand(g, 0, { t: 'build', ids: [w.id], type: 'f_supply', tx: (main.x >> 8) + 4, ty: (main.y >> 8) - 5 });
    run(g, 60 * TPS, () => g.ents.some((e) => !e.dead && e.t === 'f_supply' && e.done && e.owner === 0));
    run(g, 2);
    if (on) { assert.equal(w.orders[0] && w.orders[0].k, 'gather'); assert.equal(w.orders[0].target, node); } else assert.equal(w.orders.length, 0);
  }
});

test('setting Back to work for Lumen: a Mote goes back to mining as soon as the warp-in starts', () => {
  const g = newGame({ factions: ['lumen', 'forge'] });
  g.rethrow = true;
  g.players[0].ore = 1000;
  applyCommand(g, 0, { t: 'pref', k: 'work', on: true });
  const main = hub(g, 0);
  const w = workers(g, 0)[0];
  run(g, 6 * TPS);
  applyCommand(g, 0, { t: 'build', ids: [w.id], type: FACTIONS.lumen.supply, tx: (main.x >> 8) + 4, ty: (main.y >> 8) - 5 });
  run(g, 30 * TPS, () => g.ents.some((e) => !e.dead && e.t === FACTIONS.lumen.supply && e.owner === 0));
  run(g, 2);
  assert.equal(w.orders[0] && w.orders[0].k, 'gather');
});

test('setting Idle Engineers repair nearby: an idle Engineer repairs a damaged structure within 6 tiles; off: it does not', () => {
  for (const on of [false, true]) {
    const g = newGame({ factions: ['forge', 'forge'] });
    g.rethrow = true;
    g.players[0].ore = 500;
    if (on) applyCommand(g, 0, { t: 'pref', k: 'repair', on: true });
    const X = 20, Y = 20;
    const s = building(g, 'f_supply', 0, X, Y);
    s.hp = Math.floor(TYPES.f_supply.hp / 2);
    unit(g, 'f_worker', 0, X + 4, Y + 1);
    run(g, 10 * TPS);
    if (on) assert.ok(s.hp > TYPES.f_supply.hp / 2, 'repaired'); else assert.equal(s.hp, Math.floor(TYPES.f_supply.hp / 2));
    assert.deepEqual(errsOf(g), []);
  }
});

test('unused means identical: a game where nobody uses Autonomy has no new state; switching on and off returns to it', () => {
  const a = newGame({ factions: ['forge', 'lumen'], seed: 9 });
  const b = newGame({ factions: ['forge', 'lumen'], seed: 9 });
  run(a, 100); run(b, 100);
  assert.equal(hashGame(a), hashGame(b));
  assert.equal(a.govN, 0);
  assert.ok(a.players.every((p) => p.govs === null && p.prefs === 0));
  // a pref set and cleared hashes as never set
  applyCommand(b, 0, { t: 'pref', k: 'repair', on: true });
  applyCommand(b, 0, { t: 'pref', k: 'repair', on: false });
  assert.equal(hashGame(a), hashGame(b));
  // Off right after On (before any think) leaves nothing behind
  applyCommand(b, 0, { t: 'auto', ids: [hub(b, 0).id], lv: 1 });
  assert.notEqual(hashGame(a), hashGame(b), 'a governed hub is hashed');
  applyCommand(b, 0, { t: 'auto', ids: [hub(b, 0).id], lv: 0 });
  assert.equal(hashGame(a), hashGame(b));
  run(a, 100); run(b, 100);
  assert.equal(hashGame(a), hashGame(b));
});

test('Deep Tier: Upkeep works the same (Forge on Ford Crossing reaches its target)', () => {
  const { g, h, pl } = withBase('ford', 'forge', { tech: 'deep' });
  pl.ore = 200;
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  applyCommand(g, 0, { t: 'fund', ids: [h.id], ore: 200 });
  pl.ore = 200;
  run(g, 360 * TPS);
  assert.ok(h.gov.wk >= 20, `workers ${h.gov.wk}`);
  assert.deepEqual(errsOf(g), []);
});

// ---------------------------------------------------------------- A2 review fixes

/** workers gathering at hub h's nodes (by the cached list of a governed hub, else a fresh one) */
const baseOf = (g, hubs) => (w) => {
  const o = w.orders && w.orders[0];
  if (!o || o.k !== 'gather') return 0;
  for (const x of hubs) if ((isGov(x) ? x.gov.res : baseResources(g, x).res).includes(o.target)) return x.id;
  return 0;
};

test('two bases above their targets never trade workers back and forth; a spare worker goes only to a base with room', () => {
  const { g, h, pl } = withBase('duel', 'forge');
  const main = hub(g, 0);
  pl.supplyCap = 200;
  for (const hb of [main, h]) {
    const res = baseResources(g, hb).res;
    for (let i = 0; i < 30; i++) {
      const w = _test.spawnUnit(g, 'f_worker', 0, hb.x + TILE * 3, hb.y + TILE * 3);
      applyCommand(g, 0, { t: 'gather', ids: [w.id], target: res[i % res.length] });
    }
  }
  _test.recount(g);
  run(g, 60);
  applyCommand(g, 0, { t: 'auto', ids: [main.id, h.id], lv: 1 });
  const where = baseOf(g, [main, h]);
  const seen = new Map();
  let moves = 0;
  for (let t = 0; t < 180 * TPS; t++) {
    step(g);
    if (t % 10) continue;
    for (const w of workers(g, 0)) {
      const b = where(w);
      if (!b) continue;
      if (seen.has(w.id) && seen.get(w.id) !== b) moves++;
      seen.set(w.id, b);
    }
  }
  assert.equal(moves, 0, 'no worker changed base');
  assert.ok(main.gov.wk > main.gov.wt && h.gov.wk > h.gov.wt, 'both stay above target (no base has room)');
  // an expansion with room takes them: switch it off, take its workers away, and the main base sends its spares there
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 0 });
  for (const w of workers(g, 0)) if (where(w) === h.id) applyCommand(g, 0, { t: 'move', ids: [w.id], x: main.x + 4 * TILE, y: main.y });
  run(g, 60 * TPS);
  const at = workers(g, 0).filter((w) => where(w) === h.id).length;
  assert.ok(at > 0 && at <= 2 * baseResources(g, h).res.length, `${at} spare workers went to the base with room, never above two per node`);
});

test('a base gets its nodes back when the main building next to it dies, and a site never takes them', () => {
  const { g, h } = withBase('duel', 'forge');
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 });
  const full = h.gov.res.length;
  assert.ok(full >= 6);
  const res = h.gov.res.map((id) => g.byId.get(id));
  const cx = Math.round(res.reduce((a, o) => a + o.x, 0) / res.length / TILE), cy = Math.round(res.reduce((a, o) => a + o.y, 0) / res.length / TILE);
  // an enemy site in the ore line takes nothing
  const site = _test.spawnBuilding(g, 'f_hub', 1, cx - 2, cy - 2, false);
  _test.recount(g);
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 0 });
  applyCommand(g, 0, { t: 'auto', ids: [h.id], lv: 1 }); // a refresh of the lists
  assert.equal(h.gov.res.length, full, 'an unfinished site takes no nodes');
  // finished, it takes the nodes nearer to it; destroyed, they come back at once
  _test.onBuilt(g, site, false);
  assert.ok(h.gov.res.length < full, `the finished enemy hub took nodes (${h.gov.res.length})`);
  _test.kill(g, site, 0);
  assert.equal(h.gov.res.length, full, 'nodes back after it died');
  run(g, 3 * TPS);
  assert.notEqual(h.gov.st, 'mined');
});

test('setting Back to work: every builder of a shared site goes back to work, not only the one that finished it', () => {
  const g = newGame({ factions: ['forge', 'forge'] });
  g.rethrow = true;
  g.players[0].ore = 1000;
  applyCommand(g, 0, { t: 'pref', k: 'work', on: true });
  run(g, 200);
  const main = hub(g, 0);
  const [a, b] = workers(g, 0);
  applyCommand(g, 0, { t: 'build', ids: [a.id], type: 'f_supply', tx: (main.x >> 8) + 4, ty: (main.y >> 8) - 5 });
  let site = null;
  run(g, 400, () => (site = g.ents.find((e) => e.t === 'f_supply' && e.owner === 0 && !e.done)));
  assert.ok(site);
  applyCommand(g, 0, { t: 'smart', ids: [b.id], target: site.id, x: site.x, y: site.y });
  run(g, 2000, () => site.done);
  run(g, 2);
  assert.ok(site.done);
  for (const w of [a, b]) assert.equal(w.orders[0] && w.orders[0].k, 'gather', `builder ${w.id} back at work`);
});

test('Take spare workers to a main building without Autonomy: the moved workers carry no base tag', () => {
  const { g, h, pl } = withBase('duel', 'forge');
  const main = hub(g, 0);
  pl.supplyCap = 200;
  const res = baseResources(g, main).res;
  for (let i = 0; i < 24; i++) { const w = _test.spawnUnit(g, 'f_worker', 0, main.x + 3 * TILE, main.y + 3 * TILE); applyCommand(g, 0, { t: 'gather', ids: [w.id], target: res[i % res.length] }); }
  _test.recount(g);
  run(g, 40);
  applyCommand(g, 0, { t: 'auto', ids: [main.id], lv: 1 });
  run(g, 40);
  const ids = spareWorkers(g, 0, h);
  assert.ok(ids.length > 0);
  applyCommand(g, 0, { t: 'auto', ids: [h.id], take: 1 });
  run(g, 200);
  for (const id of ids) assert.equal(g.byId.get(id).gov, 0, 'untagged');
  // and the lobby setting Off refuses Take spare workers in the sim too (the rule rooms.js checks)
  const g2 = createGame({ seed: 1, map: 'duel', auto: 'off', players: [{ faction: 'forge' }, { faction: 'forge' }] });
  applyCommand(g2, 0, { t: 'auto', ids: [hub(g2, 0).id], take: 1 });
  assert.equal(errsOf(g2)[0] && errsOf(g2)[0].msg, 'Autonomy is off in this game');
});

test("a full base keeps only 100 ore of its funds; the rest is your free money, and it pays for a lost worker's replacement from what it kept", () => {
  const { g, h, pl } = upkeep('duel', 'forge', 'adopt', 420);
  assert.equal(h.gov.st, 'full');
  pl.ore += 1000;
  run(g, 60 * TPS);
  assert.ok(h.gov.ore <= GOV.keep, `funds ${h.gov.ore} while full`);
  assert.ok(h.gov.sent > 0);
  // a worker of the base dies: it pays for a replacement from the funds it kept
  const w = workers(g, 0).find((x) => x.gov === h.id && !x.inside);
  _test.kill(g, w, 1);
  run(g, 2 * TPS);
  assert.ok(h.gov.tq === 1 && h.queue.length === 1, 'a replacement is training');
  ledgerOk(g, 'after');
});

test('settings rest while a caretaker covers the seat (no automatic repair, no Back to work)', () => {
  const g = newGame({ factions: ['forge', 'forge'] });
  g.rethrow = true;
  g.players[0].ore = 500;
  applyCommand(g, 0, { t: 'pref', k: 'repair', on: true });
  applyCommand(g, -1, { t: 'ai', seat: 0, level: 'normal', hold: true });
  const s = building(g, 'f_supply', 0, 20, 20);
  s.hp = Math.floor(TYPES.f_supply.hp / 2);
  const w = unit(g, 'f_worker', 0, 24, 21);
  run(g, 3 * TPS);
  assert.ok(!w.orders.some((o) => o.k === 'repair' && o.auto), 'no automatic repair under a caretaker');
});

test('a main building you set to Upkeep while it was a site completes with the ordinary (loud) line', () => {
  const g = newGame({ factions: ['forge', 'forge'] });
  g.rethrow = true;
  const site = building(g, 'f_hub', 0, 30, 30, false);
  applyCommand(g, 0, { t: 'auto', ids: [site.id], lv: 1 });
  assert.ok(isGov(site));
  g.events.length = 0;
  _test.onBuilt(g, site, false);
  const ev = g.events.find((e) => e.k === 'built' && e.id === site.id);
  assert.ok(ev && ev.gov === undefined);
});
