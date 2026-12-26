// Campaign battle setup (docs/CAMPAIGN.md 5.1-5.3): setup.scenario.seats read by createGame, the spawn and grant
// system commands, and per-seat AI tuning. Without a scenario the game must be exactly what it was before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyCommand, step, hashGame, findPlacement, TYPES, FACTIONS } from '../src/sim/game.js';
import { newAi, AI_TUNE_KEYS } from '../src/sim/ai.js';
import { START_ORE, START_WORKERS, MAX_SUPPLY, COLORS } from '../src/sim/data.js';
import { walkTile } from '../src/sim/path.js';
import { TILE, sec, dist2 } from '../src/sim/math.js';
import { run, snapshot, ofType, units, hub, unit, arena, clearUnits } from './sim-helpers.js';

const two = (extra = {}, factions = ['forge', 'thorn']) => ({
  seed: 7, map: 'duel', players: factions.map((faction, i) => ({ name: `P${i}`, faction, team: i })), ...extra,
});
const kit = (seats, base = two()) => ({ ...base, scenario: { seats } });
const hubTile = (g, seat) => { const h = hub(g, seat); return [h.tx, h.ty]; };
const onWalkable = (g, e) => walkTile(g.P, Math.floor(e.x / TILE), Math.floor(e.y / TILE));

/** paths of numbers in the state that are not integers */
function nonIntegers(g) {
  const bad = [];
  const seen = new Set();
  const walk = (v, path) => {
    if (typeof v === 'number') { if (!Number.isInteger(v)) bad.push(`${path}=${v}`); return; }
    if (v === null || typeof v !== 'object' || seen.has(v)) return;
    seen.add(v);
    if (ArrayBuffer.isView(v)) return;
    if (v instanceof Map) { for (const [k, x] of v) walk(x, `${path}.get(${k})`); return; }
    for (const k of Object.keys(v)) if (k !== 'api') walk(v[k], `${path}.${k}`);
  };
  walk({ tick: g.tick, rng: g.rng, players: g.players, ents: g.ents, nextId: g.nextId, gid: g.gid, skipped: g.scenarioSkipped }, 'game');
  return bad;
}

// ---------------------------------------------------------------- no scenario = today's game

test('a setup without a scenario hashes as before scenarios existed', () => {
  // recorded from the simulation before setup.scenario was added; change only with an intended change to createGame
  const cases = [
    [{ seed: 7, map: 'duel', players: [{ faction: 'forge' }, { faction: 'thorn' }] }, 2000384981],
    [{ seed: -123456, map: 'winds', players: [{ faction: 'lumen', ai: 'normal' }, { faction: 'thorn', ai: 'hard' }, { faction: 'forge', ai: 'easy' }] }, 2210958164],
    [{ seed: 42, map: 'crossing', players: [{ faction: 'thorn', ai: 'normal' }, { faction: 'lumen', ai: 'normal' }] }, 770201208],
  ];
  for (const [setup, h] of cases) {
    const g = createGame(setup);
    assert.equal(hashGame(g), h, setup.map);
    assert.equal(g.scenarioSkipped, 0);
  }
});

test('an empty scenario (or one with only empty or malformed seats) changes nothing, also after AI play', () => {
  const base = { seed: 11, map: 'winds', players: [{ faction: 'forge', ai: 'normal' }, { faction: 'thorn', ai: 'hard' }, { faction: 'lumen' }] };
  const ref = createGame(base);
  run(ref, 1200);
  const variants = [
    {}, { seats: [] }, { seats: [null, null, null] }, { seats: [{}, {}, {}] }, { seats: [{}, null] },
    { client: { kind: 'assault', seat: 0, script: [] } }, 5, 'x', [], { seats: 'x' }, { seats: { 0: { ore: 999 } } },
    { seats: [5, 'x', [1, 2]] }, { seats: [{ pre: 'x', units: {}, up: 5, aiTune: 'x', zzz: 1 }, { aiTune: [1, 2], pre: null }, { units: 7 }] },
  ];
  for (const sc of variants) {
    const g = createGame({ ...base, scenario: sc });
    assert.equal(snapshot(createGame({ ...base, scenario: sc })), snapshot(createGame(base)), JSON.stringify(sc));
    run(g, 1200);
    assert.equal(hashGame(g), hashGame(ref), JSON.stringify(sc));
    assert.equal(g.scenarioSkipped, 0);
  }
});

// ---------------------------------------------------------------- start slots

test('start: valid distinct slots are used; a duplicate, out-of-range or missing start falls back for every seat', () => {
  const plain = createGame(two());
  const g = createGame(kit([{ start: 1 }, { start: 0 }]));
  assert.deepEqual(hubTile(g, 0), hubTile(plain, 1));
  assert.deepEqual(hubTile(g, 1), hubTile(plain, 0));
  const w = { seed: 3, map: 'winds', players: [{ faction: 'forge' }, { faction: 'thorn' }, { faction: 'lumen' }] };
  const gw = createGame(kit([{ start: 3 }, { start: 1 }, { start: 2 }], w));
  const m = gw.map;
  for (const [seat, slot] of [[0, 3], [1, 1], [2, 2]]) assert.deepEqual(hubTile(gw, seat), [m.starts[slot].x - 2, m.starts[slot].y - 2]);
  const ref = createGame(w);
  for (const seats of [
    [{ start: 1 }, { start: 1 }, { start: 2 }], // duplicate
    [{ start: 0 }, { start: 4 }, { start: 2 }], // out of range
    [{ start: 3 }, { start: -1 }, { start: 2 }],
    [{ start: 3 }, {}, { start: 2 }], // missing
    [{ start: 3 }, null, { start: 2 }],
    [{ start: 3 }, { start: '1' }, { start: 2 }], // not an integer
    [{ start: 3 }, { start: 1.5 }, { start: 2 }],
    [{ start: 3 }, { start: 1 }], // a seat without a kit
  ]) {
    const gf = createGame(kit(seats, w));
    for (let s = 0; s < 3; s++) assert.deepEqual(hubTile(gf, s), hubTile(ref, s), JSON.stringify(seats));
  }
});

// ---------------------------------------------------------------- resources, workers, upgrades

test('ore, flux and up set the starting bank and upgrades, clamped', () => {
  // pl.up holds every research key (Deep Tier keys at 0: a kit sets Weapons and Armor only)
  const wa = (up) => { for (const k of Object.keys(up)) if (k !== 'w' && k !== 'a') assert.equal(up[k], 0, k); return { w: up.w, a: up.a }; };
  const g = createGame(kit([{ ore: 1200, flux: 200, up: { w: 1, a: 2, f_barrels: 1 } }, { ore: 1e9, flux: -5, up: { w: 9, a: -3 } }]));
  assert.deepEqual([g.players[0].ore, g.players[0].flux, wa(g.players[0].up)], [1200, 200, { w: 1, a: 2 }]);
  assert.deepEqual([g.players[1].ore, g.players[1].flux, wa(g.players[1].up)], [99999, 0, { w: 2, a: 0 }]);
  const d = createGame(kit([{ ore: 'lots', flux: null, up: { w: 'x' } }, { ore: 12.9 }]));
  assert.deepEqual([d.players[0].ore, d.players[0].flux, wa(d.players[0].up)], [START_ORE, 0, { w: 0, a: 0 }]);
  assert.equal(d.players[1].ore, 12);
  // upgrades take effect in combat and block researching them again
  const lab = Object.values(TYPES).find((t) => t.faction === 'forge' && t.research).id;
  const g2 = createGame(kit([{ ore: 5000, flux: 5000, up: { w: 2, a: 2 }, pre: [lab] }, null]));
  const b = ofType(g2, lab, 0)[0];
  applyCommand(g2, 0, { t: 'research', id: b.id, up: 'w1' });
  assert.equal(b.res, null);
  assert.equal(g2.players[0].ore, 5000);
});

test('workers sets how many start (0 to 16) and gather: false leaves them idle', () => {
  for (const [n, want] of [[0, 0], [3, 3], [16, 16], [99, 16], [-4, 0], ['x', START_WORKERS]]) {
    for (const f of ['forge', 'thorn', 'lumen']) {
      for (const map of ['duel', 'kettle', 'throat']) {
        const g = createGame(kit([{ workers: n }, { workers: n }], { seed: 1, map, players: [{ faction: f }, { faction: 'forge' }] }));
        for (const s of [0, 1]) {
          const ws = units(g, s);
          assert.equal(ws.length, want, `${map} ${f} workers ${n}`);
          for (const w of ws) {
            assert.ok(onWalkable(g, w), `${map} worker on walkable ground`);
            assert.equal(w.orders[0] && w.orders[0].k, 'gather');
          }
          assert.equal(g.players[s].supply, want);
        }
      }
    }
  }
  const g = createGame(kit([{ gather: false }, { gather: true }]));
  assert.ok(units(g, 0).every((w) => w.orders.length === 0));
  assert.ok(units(g, 1).every((w) => w.orders[0].k === 'gather'));
  run(g, 200);
  assert.equal(g.players[0].ore, START_ORE, 'idle workers mine nothing');
  assert.ok(g.players[1].ore > START_ORE);
});

// ---------------------------------------------------------------- pre

test('pre: finished structures by the placement rules, ignoring tech, with no built event', () => {
  const g = createGame(kit([{ pre: ['f_turret', 'f_supply', 'f_barracks', 'f_extract', 'f_extract', 'f_armory'] }, { pre: ['t_spine', 't_extract'] }]));
  assert.equal(g.scenarioSkipped, 0);
  const pl = g.players[0];
  for (const t of ['f_turret', 'f_supply', 'f_barracks', 'f_armory']) {
    const [b] = ofType(g, t, 0);
    assert.ok(b && b.done && b.hp === TYPES[t].hp, t);
    assert.equal(pl.have[t], 1, `${t} counts as tech`);
  }
  assert.equal(pl.supplyCap, TYPES.f_hub.provides + TYPES.f_supply.provides);
  assert.equal(pl.stats.structuresBuilt, 0, 'pre-built structures are not counted as built');
  assert.equal(g.events.filter((e) => e.k === 'built').length, 0);
  // the turret stands towards the map centre, in front of the hub
  const h = hub(g, 0), [tur] = ofType(g, 'f_turret', 0);
  const cx = (g.map.w * TILE) / 2, cy = (g.map.h * TILE) / 2;
  assert.ok(dist2(tur.x, tur.y, cx, cy) < dist2(h.x, h.y, cx, cy));
  assert.ok(dist2(tur.x, tur.y, h.x, h.y) <= (10 * TILE) ** 2);
  // extractors take the two free vents nearest the hub, linked
  const ex = ofType(g, 'f_extract', 0);
  assert.equal(ex.length, 2);
  for (const e of ex) {
    const v = g.byId.get(e.link);
    assert.equal(v.t, 'vent');
    assert.equal(v.link, e.id);
    assert.ok(dist2(v.x, v.y, h.x, h.y) <= (12 * TILE) ** 2);
  }
  assert.equal(ofType(g, 't_spine', 1).length, 1);
  assert.equal(ofType(g, 't_extract', 1).length, 1);
  // a third extractor has no free vent within 12 tiles: skipped
  const g3 = createGame(kit([{ pre: ['f_extract', 'f_extract', 'f_extract'] }, null]));
  assert.equal(ofType(g3, 'f_extract', 0).length, 2);
  assert.equal(g3.scenarioSkipped, 1);
  // no built events or counts while the game runs either
  const built = [];
  for (let i = 0; i < 100; i++) { step(g); built.push(...g.events.filter((e) => e.k === 'built')); }
  assert.deepEqual(built, []);
  assert.equal(pl.stats.structuresBuilt, 0);
});

test('pre: [type, tx, ty] uses that tile when it can be placed there, and skips it otherwise', () => {
  const g0 = createGame(two());
  const [tx, ty] = findPlacement(g0, 0, 'f_barracks', 20, 20, 14, 1);
  const g = createGame(kit([{ pre: [['f_barracks', tx, ty], ['f_supply', 0, 0], ['f_supply', 'a', 3], ['f_supply', tx, ty]] }, null]));
  const [b] = ofType(g, 'f_barracks', 0);
  assert.deepEqual([b.tx, b.ty], [tx, ty]);
  assert.equal(ofType(g, 'f_supply', 0).length, 0);
  assert.equal(g.scenarioSkipped, 3);
});

test('pre: unknown, wrong-faction, unit and hub ids are skipped and counted; at most 32 entries', () => {
  const g = createGame(kit([{ pre: ['nope', 't_supply', 'f_rifle', 'f_hub', ['x', 3, 3], 5, null, {}, [], 'toString', 'f_supply'] }, null]));
  assert.equal(g.scenarioSkipped, 10);
  assert.equal(ofType(g, 'f_supply', 0).length, 1);
  assert.equal(ofType(g, 'f_hub', 0).length, 1);
  assert.equal(g.ents.filter((e) => e.owner === 1 && TYPES[e.t].kind === 'building').length, 1);
  const many = createGame(kit([{ ore: 100, pre: Array(40).fill('f_turret') }, null], { ...two(), map: 'crossing' }));
  const placed = ofType(many, 'f_turret', 0).length;
  assert.ok(placed <= 32);
  assert.equal(placed + many.scenarioSkipped, 40);
});

// ---------------------------------------------------------------- units

test('units: starting units in front of the hub, hold orders, clamped counts', () => {
  const g = createGame(kit([{ units: [['f_rifle', 4], ['f_gren', 2, 'hold'], ['f_hawk', 1]] }, { units: [['t_skitter', 100], ['t_spitter', 0]] }]));
  assert.equal(g.scenarioSkipped, 0);
  const h = hub(g, 0);
  const rif = ofType(g, 'f_rifle', 0), gren = ofType(g, 'f_gren', 0), hawk = ofType(g, 'f_hawk', 0);
  assert.deepEqual([rif.length, gren.length, hawk.length], [4, 2, 1]);
  for (const u of [...rif, ...gren, ...hawk]) {
    assert.ok(TYPES[u.t].air || onWalkable(g, u));
    assert.ok(dist2(u.x, u.y, h.x, h.y) <= (11 * TILE) ** 2, 'near the hub');
  }
  assert.ok(rif.every((u) => u.orders.length === 0));
  assert.ok(gren.every((u) => u.orders.length === 1 && u.orders[0].k === 'hold'));
  assert.equal(g.players[0].supply, START_WORKERS + 4 + 2 * 2 + 2);
  assert.equal(ofType(g, 't_skitter', 1).length, 32);
  assert.equal(ofType(g, 't_spitter', 1).length, 1);
  // held units stay put once the game runs
  const at = gren.map((u) => [u.x, u.y]);
  run(g, 100);
  assert.deepEqual(gren.map((u) => [u.x, u.y]), at);
});

test('units: a unit that would take starting supply above 200 is skipped; bad entries are skipped', () => {
  const g = createGame(kit([{ units: Array(5).fill(['f_walker', 32]) }, null], { ...two(), map: 'crossing' }));
  const n = ofType(g, 'f_walker', 0).length;
  assert.equal(n, Math.floor((MAX_SUPPLY - START_WORKERS) / TYPES.f_walker.supply));
  assert.ok(g.players[0].supply <= MAX_SUPPLY);
  assert.equal(g.scenarioSkipped, 5 * 32 - n);
  const b = createGame(kit([{ units: [['nope', 2], ['f_barracks', 1], ['t_skitter', 2], 'f_rifle', [], ['f_rifle', 'x'], ['f_rifle', 2]] }, null]));
  assert.equal(b.scenarioSkipped, 6);
  assert.equal(units(b, 0).length, START_WORKERS + 2);
  const many = createGame(kit([{ units: Array(20).fill(['f_rifle', 1]) }, null]));
  assert.equal(ofType(many, 'f_rifle', 0).length, 16);
  assert.equal(many.scenarioSkipped, 4);
});

// ---------------------------------------------------------------- determinism

const BRINK = {
  seed: 1457525633, map: 'yard',
  players: [
    { name: 'Commander', faction: 'forge', team: 0, color: COLORS[0], ai: null },
    { name: 'Brink', faction: 'thorn', team: 1, color: COLORS[1], ai: 'normal' },
    { name: 'Wren militia', faction: 'forge', team: 0, color: COLORS[2], ai: 'easy' },
  ],
  scenario: {
    seats: [
      { start: 0, ore: 1200, flux: 200, workers: 10, up: { w: 0, a: 0 }, pre: ['f_supply', 'f_barracks', 'f_turret', 'f_extract'], units: [['f_rifle', 4], ['f_gren', 2]] },
      { start: 2, ore: 500, flux: 125, up: { w: 0, a: 0 }, pre: ['t_supply', 't_den', 't_spine', 't_pool', 't_extract', 't_spine'], units: [['t_skitter', 8], ['t_spitter', 3]], aiTune: { maxWorkers: 30, maxProd: 4, maxHubs: 2 } },
      { start: 1, pre: ['f_supply', 'f_barracks', 'f_turret', 'f_turret'], units: [['f_rifle', 6]] },
    ],
    client: { kind: 'assault', sys: 'brink', turn: 5, seat: 0 },
  },
};

test('the same scenario gives the same hash twice and an integer-only state (the Brink example of 5.7)', () => {
  const play = () => {
    const g = createGame(BRINK);
    const hs = [hashGame(g)];
    for (let i = 0; i < 3 * 1200 && !g.over; i++) { step(g); if (g.tick % 600 === 0) hs.push(hashGame(g)); }
    return { g, hs };
  };
  const a = play(), b = play();
  assert.deepEqual(a.hs, b.hs);
  assert.equal(a.g.scenarioSkipped, 0);
  assert.deepEqual(nonIntegers(a.g), []);
  assert.deepEqual(nonIntegers(createGame(BRINK)), []);
  assert.notEqual(a.hs[0], hashGame(createGame({ ...BRINK, scenario: undefined })));
  const g = createGame(BRINK);
  assert.equal(g.players[1].ai.lv.maxWorkers, 30);
  assert.equal(ofType(g, 't_spine', 1).length, 2);
});

// ---------------------------------------------------------------- system commands

test('spawn and grant work from seat -1 and are ignored from seats 0 and up', () => {
  const g = createGame(two());
  const { tx, ty } = arena(g, 8, 8, 6);
  for (const seat of [0, 1, 2, '-1', null]) {
    const before = snapshot(g);
    applyCommand(g, seat, { t: 'spawn', seat: 0, type: 'f_rifle', n: 5, tx: tx + 4, ty: ty + 4 });
    applyCommand(g, seat, { t: 'grant', seat: 0, ore: 500, flux: 500 });
    assert.equal(snapshot(g), before, `seat ${seat}`);
  }
  const sup = g.players[0].supply;
  applyCommand(g, -1, { t: 'spawn', seat: 0, type: 'f_rifle', n: 5, tx: tx + 4, ty: ty + 4 });
  const rif = ofType(g, 'f_rifle', 0);
  assert.equal(rif.length, 5);
  assert.equal(g.players[0].supply, sup + 5);
  for (const u of rif) {
    assert.ok(onWalkable(g, u));
    assert.ok(Math.abs(u.x - (tx + 4) * TILE) <= 4 * TILE && Math.abs(u.y - (ty + 4) * TILE) <= 4 * TILE);
    assert.equal(u.orders.length, 0);
  }
  applyCommand(g, -1, { t: 'spawn', seat: 1, type: 't_skitter', n: 3, tx: tx + 2, ty: ty + 2, amove: [5, 5] });
  const sk = ofType(g, 't_skitter', 1);
  assert.equal(sk.length, 3);
  assert.ok(sk.every((u) => u.orders.length === 1 && u.orders[0].k === 'amove' && u.orders[0].x === 5 * TILE + TILE / 2));
  applyCommand(g, -1, { t: 'spawn', seat: 0, type: 'f_rifle', n: 99, tx: tx + 4, ty: ty + 4 });
  assert.equal(ofType(g, 'f_rifle', 0).length, 5 + 24, 'n is at most 24');
  // ignored: wrong faction, a structure, unknown seat, bad numbers
  const before = snapshot(g);
  for (const c of [
    { t: 'spawn', seat: 0, type: 't_skitter', n: 2, tx, ty }, { t: 'spawn', seat: 0, type: 'f_barracks', n: 1, tx, ty },
    { t: 'spawn', seat: 5, type: 'f_rifle', n: 1, tx, ty }, { t: 'spawn', seat: 0, type: 'f_rifle', n: 1.5, tx, ty },
    { t: 'spawn', seat: 0, type: 'f_rifle', n: 1, tx: 'a', ty }, { t: 'grant', seat: 9, ore: 100 }, { t: 'grant', seat: 0, ore: '100' },
  ]) applyCommand(g, -1, c);
  assert.equal(snapshot(g), before);
  // a point in rock moves to the nearest walkable tile
  applyCommand(g, -1, { t: 'spawn', seat: 1, type: 't_skitter', n: 1, tx: 0, ty: 0 });
  assert.ok(ofType(g, 't_skitter', 1).every((u) => onWalkable(g, u)));
  const [o, f] = [g.players[0].ore, g.players[0].flux];
  applyCommand(g, -1, { t: 'grant', seat: 0, ore: 300, flux: 200 });
  assert.deepEqual([g.players[0].ore, g.players[0].flux], [o + 300, f + 200]);
  applyCommand(g, -1, { t: 'grant', seat: 0, ore: 1e6, flux: -50 });
  assert.deepEqual([g.players[0].ore, g.players[0].flux], [o + 5300, f + 200]);
  applyCommand(g, -1, { t: 'grant', seat: 0, flux: 10 });
  assert.equal(g.players[0].flux, f + 210);
  assert.deepEqual(nonIntegers(g), []);
});

test('spawn stops at the supply limit of 200', () => {
  const g = createGame(two({ map: 'crossing' }));
  for (let i = 0; i < 10; i++) applyCommand(g, -1, { t: 'spawn', seat: 0, type: 'f_walker', n: 24, tx: 48, ty: 48 });
  assert.ok(g.players[0].supply <= MAX_SUPPLY);
  assert.equal(ofType(g, 'f_walker', 0).length, Math.floor((MAX_SUPPLY - START_WORKERS) / TYPES.f_walker.supply));
  run(g, 20);
  assert.ok(g.players[0].supply <= MAX_SUPPLY);
});

test('a replayed log with system commands reaches the same hash', () => {
  const log = [[10, -1, { t: 'grant', seat: 0, ore: 400 }], [30, -1, { t: 'spawn', seat: 1, type: 't_skitter', n: 6, tx: 30, ty: 30, amove: [12, 12] }]];
  const play = () => {
    const g = createGame(two({ players: [{ faction: 'forge', ai: 'normal' }, { faction: 'thorn' }] }));
    while (g.tick < 900) {
      for (const [t, s, c] of log) if (t === g.tick) applyCommand(g, s, c);
      step(g);
    }
    return hashGame(g);
  };
  assert.equal(play(), play());
});

// ---------------------------------------------------------------- aiTune

test('aiTune: only whitelisted keys with integer or boolean values are merged into ai.lv', () => {
  const plain = newAi('normal', 1, 0);
  const ai = newAi('normal', 1, 0, {
    first: sec(100), maxHubs: 1, retreat: false, perBase: 1, need: 'x', stage: 1, bank: 2.5, group: 1e12, towers: -9, res: [], level: 'hard',
  });
  assert.equal(ai.level, 'normal');
  assert.equal(ai.lv.first, sec(100));
  assert.equal(ai.lv.maxHubs, 1);
  assert.equal(ai.lv.retreat, false);
  assert.equal(ai.lv.perBase, plain.lv.perBase, 'not whitelisted');
  assert.equal(ai.lv.need, plain.lv.need, 'not an integer');
  assert.equal(ai.lv.stage, plain.lv.stage, 'not a boolean');
  assert.equal(ai.lv.bank, plain.lv.bank, 'not an integer');
  assert.equal(ai.lv.group, 1000000, 'clamped');
  assert.equal(ai.lv.towers, -1, 'clamped');
  assert.deepEqual(ai.lv.res, plain.lv.res);
  assert.deepEqual(ai.rng, plain.rng, 'tuning does not touch the random stream');
  assert.deepEqual(AI_TUNE_KEYS, ['first', 'need', 'ratio', 'stage', 'group', 'maxWorkers', 'maxProd', 'maxHubs', 'expandAt', 'towers', 'towerAt', 'bank', 'retreat', 'period', 'prodUp', 'workUp', 'tier', 'fxHard', 'casts', 'dodge', 'siegeWait']);
  for (const v of Object.values(ai.lv)) assert.ok(Number.isInteger(v) || typeof v === 'boolean' || Array.isArray(v), String(v));
  for (const t of [null, undefined, 'x', 5, [1]]) assert.deepEqual(newAi('hard', 3, 1, t), newAi('hard', 3, 1));
  // through createGame: a computer seat gets its tune, a human seat ignores it, a takeover has none
  const g = createGame(kit([{ aiTune: { first: 123 } }, { aiTune: { first: 456 } }], two({ players: [{ faction: 'forge', ai: 'easy' }, { faction: 'thorn' }] })));
  assert.equal(g.players[0].ai.lv.first, 123);
  assert.equal(g.players[1].ai, null);
  applyCommand(g, -1, { t: 'ai', seat: 1, level: 'hard', aiTune: { first: 5 }, tune: { first: 5 } });
  assert.deepEqual(g.players[1].ai.lv, newAi('hard', 7, 1).lv);
});

test('aiTune changes behaviour: a later first delays the first attack', () => {
  const firstAttack = (tune) => {
    const g = createGame(kit([{ aiTune: tune }, null], { seed: 3, map: 'duel', players: [{ faction: 'forge', ai: 'normal' }, { faction: 'thorn' }] }));
    while (g.tick < 12 * 1200) {
      step(g);
      if (g.players[0].ai.mem.mode === 'attack') return g.tick;
    }
    return -1;
  };
  const base = firstAttack(null);
  const late = firstAttack({ first: sec(480) });
  const early = firstAttack({ first: sec(120), need: 1, ratio: 0 });
  assert.ok(base > 0 && late > 0 && early > 0, `${base} ${late} ${early}`);
  assert.ok(late >= sec(480) && late > base, `default ${base}, first 480 s: ${late}`);
  assert.ok(early < base, `default ${base}, first 120 s: ${early}`);
});

// ---------------------------------------------------------------- attacked event

test('the attacked event names the entity that was hit', () => {
  const g = createGame(two());
  clearUnits(g, 0); clearUnits(g, 1);
  const { tx, ty } = arena(g, 8, 8, 10);
  const victim = unit(g, 'f_rifle', 0, tx + 2, ty + 2);
  unit(g, 't_skitter', 1, tx + 3, ty + 2);
  let ev = null;
  for (let i = 0; i < 100 && !ev; i++) { step(g); ev = g.events.find((e) => e.k === 'attacked' && e.owner === 0); }
  assert.ok(ev, 'an attacked event');
  assert.equal(ev.id, victim.id);
});

test('createGame never throws on malformed seat kits', () => {
  const junk = [5, 'x', null, [], {}, { a: 1 }, [1, 2], -1, 1e308, NaN, Infinity, true, ['f_rifle'], ['f_rifle', NaN], ['f_rifle', 2, 'hold', 9]];
  for (const a of junk)
    for (const b of junk) {
      const seat = { start: a, ore: a, flux: b, workers: a, gather: b, up: { w: a, a: b }, pre: [a, b, [a, b, a]], units: [a, b, [a, b]], aiTune: { first: a, need: b } };
      const g = createGame(kit([seat, { pre: a, units: b, up: a, aiTune: b }], two({ players: [{ faction: 'lumen', ai: 'hard' }, { faction: 'forge', ai: 'easy' }] })));
      assert.deepEqual(nonIntegers(g), []);
      run(g, 2);
    }
});
