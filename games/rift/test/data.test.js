import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TYPES, FACTIONS, FACTION_IDS, UPGRADES, RESOURCE, MAX_SUPPLY, QUEUE_MAX, SHIELD_DELAY, START_ORE, START_WORKERS, producersOf } from '../src/sim/data.js';

const posInt = (v) => Number.isInteger(v) && v > 0;
const natInt = (v) => Number.isInteger(v) && v >= 0;
const ofFaction = (f) => Object.values(TYPES).filter((t) => t.faction === f);

test('every type id matches its key and has a known kind', () => {
  for (const [id, T] of Object.entries(TYPES)) {
    assert.equal(T.id, id);
    assert.ok(['unit', 'building', 'resource'].includes(T.kind), id);
    if (T.kind !== 'resource') assert.ok(FACTIONS[T.faction], `${id} faction`);
    assert.ok(Array.isArray(T.tags), `${id} tags`);
  }
});

test('faction hub/worker/supply/extractor/tower references exist and fit their role', () => {
  assert.deepEqual(FACTION_IDS.sort(), ['forge', 'lumen', 'thorn']);
  for (const f of FACTION_IDS) {
    const F = FACTIONS[f];
    assert.ok(['stay', 'morph', 'warp'].includes(F.build), f);
    const hub = TYPES[F.hub], worker = TYPES[F.worker], supply = TYPES[F.supply], ext = TYPES[F.extractor], tower = TYPES[F.tower];
    for (const [T, kind] of [[hub, 'building'], [worker, 'unit'], [supply, 'building'], [ext, 'building'], [tower, 'building']]) {
      assert.ok(T, `${f} reference missing`);
      assert.equal(T.faction, f);
      assert.equal(T.kind, kind, T.id);
    }
    assert.ok(hub.tags.includes('hub') && hub.tags.includes('drop') && hub.tags.includes('producer'));
    assert.ok(hub.trains.includes(F.worker));
    assert.deepEqual(hub.req, [], 'hub has no requirements');
    assert.ok(hub.provides > 0 && supply.provides > 0);
    assert.ok(worker.tags.includes('worker'));
    assert.ok(ext.tags.includes('extractor'));
    assert.deepEqual(ext.size, [2, 2], 'extractor covers a 2x2 vent');
    assert.ok(tower.weapon && tower.tags.includes('tower'));
  }
  assert.deepEqual(TYPES.vent.size, [2, 2]);
  assert.deepEqual(TYPES.ore.size, [1, 1]);
});

test('every req / trains / builds reference exists, has the right kind and faction', () => {
  for (const T of Object.values(TYPES)) {
    if (T.kind === 'resource') continue;
    for (const r of T.req) {
      assert.ok(TYPES[r], `${T.id} req ${r}`);
      assert.equal(TYPES[r].kind, 'building', `${T.id} req ${r} is a structure`);
      assert.equal(TYPES[r].faction, T.faction);
      assert.notEqual(r, T.id);
    }
    for (const u of T.trains || []) {
      assert.ok(TYPES[u], `${T.id} trains ${u}`);
      assert.equal(TYPES[u].kind, 'unit');
      assert.equal(TYPES[u].faction, T.faction);
    }
    for (const b of T.builds || []) {
      assert.ok(TYPES[b], `${T.id} builds ${b}`);
      assert.equal(TYPES[b].kind, 'building');
      assert.equal(TYPES[b].faction, T.faction);
    }
    if (T.trains && T.trains.length) assert.ok(T.tags.includes('producer'), `${T.id} trains but is not tagged producer`);
  }
  for (const f of FACTION_IDS) {
    const worker = TYPES[FACTIONS[f].worker];
    const buildings = ofFaction(f).filter((t) => t.kind === 'building').map((t) => t.id).sort();
    assert.deepEqual([...worker.builds].sort(), buildings, `${f} worker can build every structure`);
    for (const u of ofFaction(f).filter((t) => t.kind === 'unit')) assert.ok(producersOf(u.id).length >= 1, `${u.id} has a producer`);
  }
});

test('costs, hp, times and other numbers are integers in sane ranges', () => {
  for (const T of Object.values(TYPES)) {
    if (T.kind === 'resource') continue;
    const id = T.id;
    assert.ok(posInt(T.hp), `${id} hp`);
    assert.ok(posInt(T.time), `${id} time`);
    assert.ok(posInt(T.cost.ore), `${id} ore cost`);
    assert.ok(natInt(T.cost.flux), `${id} flux cost`);
    assert.ok(natInt(T.armor), `${id} armor`);
    assert.ok(posInt(T.sight), `${id} sight`);
    assert.ok(natInt(T.supply), `${id} supply`);
    if (T.shields !== undefined) assert.ok(posInt(T.shields), `${id} shields`);
    if (T.regen !== undefined) assert.ok(posInt(T.regen), `${id} regen`);
    if (T.kind === 'unit') {
      assert.ok(posInt(T.supply), `${id} unit supply`);
      assert.ok(posInt(T.speed) && T.speed < 256, `${id} speed`);
      assert.ok(posInt(T.radius) && T.radius < 256, `${id} radius`);
    } else {
      assert.ok(Array.isArray(T.size) && posInt(T.size[0]) && posInt(T.size[1]) && T.size[0] <= 4 && T.size[1] <= 4, `${id} size`);
      assert.ok(natInt(T.provides), `${id} provides`);
    }
    if (T.weapon) {
      const w = T.weapon;
      assert.ok(natInt(w.range) && posInt(w.dmg) && posInt(w.cd) && natInt(w.up) && natInt(w.splash), `${id} weapon`);
      assert.ok(w.air || w.ground, `${id} weapon hits something`);
      if (w.bonus) assert.ok(posInt(w.bonus.armored), `${id} bonus`);
    }
  }
  for (const [k, U] of Object.entries(UPGRADES)) {
    assert.ok(posInt(U.cost.ore) && posInt(U.cost.flux) && posInt(U.time), k);
    assert.ok(['w', 'a'].includes(U.key) && [1, 2].includes(U.level), k);
  }
  assert.deepEqual(Object.keys(UPGRADES).sort(), ['a1', 'a2', 'w1', 'w2']);
  for (const v of Object.values(RESOURCE)) assert.ok(posInt(v));
  assert.ok(posInt(SHIELD_DELAY) && posInt(START_WORKERS) && natInt(START_ORE));
  assert.equal(MAX_SUPPLY, 200);
  assert.equal(QUEUE_MAX, 5);
});

test('each faction can reach every unit and structure through the tech tree from its hub', () => {
  for (const f of FACTION_IDS) {
    const F = FACTIONS[f];
    const have = new Set([F.hub]);
    const units = new Set([F.worker]);
    const ok = (T) => T.req.every((r) => have.has(r));
    for (let changed = true; changed;) {
      changed = false;
      for (const b of TYPES[F.worker].builds) if (!have.has(b) && ok(TYPES[b])) { have.add(b); changed = true; }
      for (const b of have) for (const u of TYPES[b].trains) if (!units.has(u) && ok(TYPES[u])) { units.add(u); changed = true; }
    }
    for (const T of ofFaction(f)) {
      if (T.kind === 'unit') assert.ok(units.has(T.id), `${f} cannot reach ${T.id}`);
      else assert.ok(have.has(T.id), `${f} cannot reach ${T.id}`);
    }
  }
});

test('each faction meets requirement G1', () => {
  for (const f of FACTION_IDS) {
    const all = ofFaction(f);
    const units = all.filter((t) => t.kind === 'unit');
    const workers = units.filter((t) => t.tags.includes('worker'));
    const combat = units.filter((t) => !t.tags.includes('worker') && t.weapon);
    const bld = all.filter((t) => t.kind === 'building');
    assert.equal(workers.length, 1, `${f} one worker`);
    assert.ok(combat.length >= 4, `${f} at least 4 combat units`);
    assert.ok(combat.some((t) => t.air), `${f} an air unit`);
    assert.ok(combat.some((t) => t.weapon.air), `${f} anti-air unit`);
    assert.equal(bld.filter((t) => t.tags.includes('hub')).length, 1, `${f} main base`);
    assert.ok(bld.some((t) => t.provides > 0 && !t.tags.includes('hub')), `${f} supply structure`);
    assert.ok(bld.some((t) => t.tags.includes('extractor')), `${f} extractor`);
    const production = bld.filter((t) => !t.tags.includes('hub') && t.trains.some((u) => !TYPES[u].tags.includes('worker')));
    assert.ok(production.length >= 3, `${f} 3 production structures`);
    assert.ok(bld.some((t) => t.research), `${f} research structure`);
    assert.ok(bld.some((t) => t.tags.includes('tower') && t.weapon), `${f} tower`);
    // G2 faction mechanics are encoded in the data
    if (f === 'thorn') for (const t of all) assert.ok(posInt(t.regen), `${t.id} regenerates`);
    if (f === 'lumen') for (const t of all) assert.ok(posInt(t.shields), `${t.id} has shields`);
    if (f === 'forge') assert.ok(units.some((t) => t.tags.includes('mech')), 'forge has repairable machines');
  }
});
