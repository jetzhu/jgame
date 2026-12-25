import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, applyCommand, step, hashGame, findPlacement, refreshTypes, _test, TYPES, FACTIONS, UPGRADES } from '../src/sim/game.js';
import { UP_KEYS } from '../src/sim/data.js';
import { unit, arena } from './sim-helpers.js';

/**
 * Scripted opponents that exercise gathering, all three construction styles, extractors, training, research and
 * combat without the AI. Pure function of the game state, so two runs issue identical commands.
 */
function script(g, tick, variant = 0) {
  const out = [];
  for (const pl of g.players) {
    const s = pl.seat, F = FACTIONS[pl.faction];
    const mine = g.ents.filter((e) => !e.dead && e.owner === s);
    const workers = mine.filter((e) => e.t === F.worker);
    const hub = mine.find((e) => e.t === F.hub);
    if (!hub) continue;
    const htx = hub.tx + 2, hty = hub.ty + 2;
    const toward = (d) => [htx + (htx < g.map.w / 2 ? d : -d), hty + (hty < g.map.h / 2 ? d : -d)];
    const build = (type, d) => {
      const [cx, cy] = toward(d);
      const p = findPlacement(g, s, type, cx, cy);
      if (p && workers.length) out.push([s, { t: 'build', ids: [workers[(tick / 10 + s) % workers.length | 0].id], type, tx: p[0], ty: p[1] }]);
    };
    const prod = Object.values(TYPES).find((t) => t.faction === pl.faction && t.kind === 'building' && t.req.length === 1 && t.req[0] === F.supply).id;
    const lab = Object.values(TYPES).find((t) => t.faction === pl.faction && t.research).id;
    if (tick === 1) { pl.ore += 2500 + variant; pl.flux += 1200; }
    if (tick === 20) build(F.supply, 6);
    if (tick === 40) out.push([s, { t: 'train', ids: [hub.id], type: F.worker }]);
    if (tick === 700) build(prod, 8);
    if (tick === 720) build(F.supply, 5);
    if (tick === 760) {
      const base = g.map.bases.find((b) => b.x - 2 === hub.tx && b.y - 2 === hub.ty);
      const v = base.vents[0];
      if (workers.length) out.push([s, { t: 'build', ids: [workers[0].id], type: F.extractor, tx: v.x, ty: v.y }]);
    }
    if (tick === 1700) {
      const ext = mine.find((e) => e.t === F.extractor && e.done);
      if (ext) out.push([s, { t: 'gather', ids: workers.slice(1, 4).map((w) => w.id), target: ext.id }]);
      build(lab, 10);
    }
    if (tick >= 1800 && tick % 150 === 0) {
      const p = mine.find((e) => e.t === prod && e.done);
      const unitType = p && TYPES[prod].trains[0];
      if (unitType) out.push([s, { t: 'train', ids: [p.id], type: unitType }]);
      const l = mine.find((e) => e.t === lab && e.done);
      if (l && !l.res) out.push([s, { t: 'research', id: l.id, up: pl.up.w ? 'a1' : 'w1' }]);
    }
    if (tick >= 3000 && tick % 200 === 0) {
      const army = mine.filter((e) => e.orders && !TYPES[e.t].tags.includes('worker')).map((e) => e.id);
      const foe = g.players.find((p) => p.team !== pl.team && p.alive);
      if (army.length && foe) out.push([s, { t: 'attack', ids: army, x: foe.startX, y: foe.startY }]);
    }
    // Patrol and Guard (docs/AUTOMATION.md 8.5): a worker patrol of three points near the hub (Engineers repair on it),
    // an army patrol out to the middle, and a guard on the hub
    if (tick === 2000 && workers.length > 5) {
      const ids = workers.slice(4, 6).map((w) => w.id);
      const [ax, ay] = toward(4), [bx, by] = toward(9);
      out.push([s, { t: 'patrol', ids, x: ax * 256, y: by * 256, q: true }], [s, { t: 'patrol', ids, x: bx * 256, y: ay * 256, add: 1 }]);
    }
    if (tick === 2600) {
      const army = mine.filter((e) => e.orders && !TYPES[e.t].tags.includes('worker'));
      if (army.length > 1) out.push([s, { t: 'patrol', ids: army.slice(1).map((e) => e.id), x: (g.map.w / 2) * 256, y: (g.map.h / 2) * 256 }], [s, { t: 'guard', ids: [army[0].id], target: hub.id }]);
    }
    // Base Autonomy and the settings (docs/AUTOMATION.md 8.5): Upkeep on the main base with Add funds, both settings
    // on; seat 1 switches Off again later
    if (tick === 1200) out.push([s, { t: 'auto', ids: [hub.id], lv: 1 }], [s, { t: 'fund', ids: [hub.id], ore: 100, flux: 50 }], [s, { t: 'pref', k: 'work', on: true }], [s, { t: 'pref', k: 'repair', on: true }]);
    if (tick === 3200 && s === 1) out.push([s, { t: 'auto', ids: [hub.id], lv: 0 }]);
    // Defend (A3): seat 0 raises its main base, with flux funds; its seen memory and garrison then run
    if (tick === 2400 && s === 0) out.push([s, { t: 'auto', ids: [hub.id], lv: 2 }], [s, { t: 'fund', ids: [hub.id], ore: 100, flux: 50 }]);
    // Full (A4): seat 1 turns its main base on again at Full, then switches Surplus to Attack waves and to Reinforce
    if (tick === 3400 && s === 1) out.push([s, { t: 'auto', ids: [hub.id], lv: 3 }]);
    if (tick === 3600 && s === 1) out.push([s, { t: 'auto', ids: [hub.id], surplus: 2 }]);
    if (tick === 4600 && s === 1) out.push([s, { t: 'auto', ids: [hub.id], surplus: 1 }]);
    if (tick === 1500 && variant === 2) out.push([s, { t: 'move', ids: workers.slice(0, 2).map((w) => w.id), x: hub.x, y: hub.y + 2048 }]);
  }
  return out;
}

function playScripted(setup, ticks, checkpoints, variant = 0) {
  const g = createGame(setup);
  const hashes = [];
  let patrolled = false, governed = false, defended = false, full = false;
  for (let i = 0; i < ticks && !g.over; i++) {
    for (const [s, c] of script(g, g.tick, variant)) applyCommand(g, s, c);
    step(g);
    if (checkpoints.includes(g.tick)) hashes.push(hashGame(g));
    if (!patrolled && g.tick % 100 === 0) patrolled = g.ents.some((e) => e.orders && e.orders[0] && e.orders[0].k === 'guard') && g.players.some((p) => p.routes);
    if (g.tick === 2000) governed = g.players[0].govs !== null && g.ents.some((e) => typeof e.gov === 'number' && e.gov > 0);
    if (g.tick === 4000) full = g.ents.some((e) => !e.dead && e.owner === 1 && e.gov && typeof e.gov === 'object' && e.gov.lv === 3 && e.gov.sp === 2);
    if (g.tick === 3000) defended = !!g.players[0].seen && g.ents.some((e) => !e.dead && e.gov && typeof e.gov === 'object' && e.gov.lv === 2 && e.gov.rng);
  }
  hashes.push(g.tick, hashGame(g)); // final state (the game may end early when one side is destroyed)
  return { g, hashes, patrolled, governed, defended, full };
}

/** walk the whole state graph; return the paths of numbers that are not integers */
function nonIntegers(root) {
  const bad = [];
  const seen = new Set();
  const walk = (v, path) => {
    if (typeof v === 'number') { if (!Number.isInteger(v)) bad.push(`${path}=${v}`); return; }
    if (typeof v === 'bigint' || typeof v === 'function') { if (typeof v === 'bigint') bad.push(`${path} bigint`); return; }
    if (v === null || typeof v !== 'object' || seen.has(v)) return;
    seen.add(v);
    if (ArrayBuffer.isView(v)) {
      if (v instanceof Float32Array || v instanceof Float64Array) bad.push(`${path} float array`);
      return;
    }
    if (v instanceof Map) { for (const [k, x] of v) { walk(k, `${path}.key`); walk(x, `${path}[${String(k)}]`); } return; }
    if (v instanceof Set) { for (const x of v) walk(x, `${path}{}`); return; }
    for (const k of Object.keys(v)) walk(v[k], `${path}.${k}`);
  };
  walk(root, 'game');
  return bad;
}

const SETUP = (seed, factions, map = 'duel', ai = null) => ({
  seed, map, players: factions.map((faction, i) => ({ name: `P${i}`, faction, team: i, ai: ai ? ai[i] : null })),
});
const CHECK = [100, 1000, 2500, 4000];

test('scripted games: identical setup and commands give identical hashes; every number stays an integer', () => {
  for (const factions of [['forge', 'thorn'], ['lumen', 'forge'], ['thorn', 'lumen']]) {
    const a = playScripted(SETUP(11, factions), 5500, CHECK);
    const b = playScripted(SETUP(11, factions), 5500, CHECK);
    assert.equal(a.hashes.length, CHECK.length + 2, `${factions} reached every checkpoint`);
    assert.deepEqual(a.hashes, b.hashes, `${factions}: same hashes`);
    // the script really exercised the systems
    const p = a.g.players;
    assert.ok(p.every((x) => x.stats.ore > 0), 'gathered ore');
    assert.ok(p.every((x) => x.stats.flux > 0), `${factions} gathered flux`);
    assert.ok(p.every((x) => x.stats.structuresBuilt >= 3), `${factions} built structures`);
    assert.ok(p.every((x) => x.stats.unitsBuilt >= 5), `${factions} trained units`);
    assert.ok(p.some((x) => x.stats.kills > 0), `${factions} fought`);
    assert.ok(p.some((x) => x.up.w > 0), `${factions} researched`);
    assert.ok(a.patrolled, `${factions}: patrol and guard orders ran`);
    assert.ok(a.governed, `${factions}: an Upkeep base ran and tagged units`);
    assert.ok(a.defended, `${factions}: a Defend base ran with its seen memory`);
    assert.ok(a.full || a.g.tick < 4000, `${factions}: a Full base ran with Attack waves`);
    assert.deepEqual(nonIntegers(a.g), [], `${factions}: non-integer state`);
  }
});

test('different seeds or different commands give different hashes', () => {
  const base = playScripted(SETUP(11, ['forge', 'thorn']), 1600, []);
  const seed = playScripted(SETUP(12, ['forge', 'thorn']), 1600, []);
  const cmds = playScripted(SETUP(11, ['forge', 'thorn']), 1600, [], 2);
  const money = playScripted(SETUP(11, ['forge', 'thorn']), 1600, [], 1);
  assert.deepEqual(playScripted(SETUP(11, ['forge', 'thorn']), 1600, []).hashes, base.hashes);
  assert.notEqual(cmds.hashes[1], base.hashes[1], 'one extra move command changes the hash');
  assert.notEqual(money.hashes[1], base.hashes[1], 'one ore changes the hash');
  // the seed feeds the game rng; with no random draws so far it may only show in AI games
  const ai1 = createGame(SETUP(1, ['forge', 'thorn'], 'duel', ['normal', 'normal']));
  const ai2 = createGame(SETUP(2, ['forge', 'thorn'], 'duel', ['normal', 'normal']));
  assert.notEqual(hashGame(ai1), hashGame(ai2), 'AI random streams depend on the seed');
  assert.equal(seed.hashes.length, 2);
});

test('AI games (normal vs normal) are deterministic and keep integer state', () => {
  for (const [map, factions, ticks] of [['duel', ['forge', 'thorn'], 3600], ['duel', ['lumen', 'thorn'], 2400]]) {
    const run = () => {
      const g = createGame(SETUP(5, factions, map, ['normal', 'normal']));
      const hashes = [];
      for (let i = 0; i < ticks && !g.over; i++) {
        step(g);
        if (g.tick % 600 === 0) hashes.push(hashGame(g));
      }
      return { g, hashes };
    };
    const a = run(), b = run();
    assert.deepEqual(a.hashes, b.hashes, `${factions}: AI vs AI hashes`);
    assert.ok(a.hashes.length >= 4);
    assert.deepEqual(nonIntegers(a.g), [], `${factions}: non-integer state (AI)`);
    assert.ok(a.g.players.every((p) => p.ai && typeof p.ai.mem === 'object'));
    assert.ok(a.g.players.every((p) => p.stats.unitsBuilt > 0), 'the AI plays');
  }
});

test('a Deep Tier game (hard vs normal) is deterministic and keeps integer state, effective types included', () => {
  const run = () => {
    const g = createGame({ ...SETUP(7, ['thorn', 'lumen'], 'duel', ['hard', 'normal']), tech: 'deep' });
    const hashes = [];
    for (let i = 0; i < 3000 && !g.over; i++) {
      step(g);
      if (g.tick % 600 === 0) hashes.push(hashGame(g));
    }
    return { g, hashes };
  };
  const a = run(), b = run();
  assert.equal(a.g.tech, 'deep');
  assert.deepEqual(a.hashes, b.hashes);
  assert.ok(a.hashes.length >= 4);
  assert.deepEqual(nonIntegers(a.g), [], 'non-integer state (Deep Tier)');
  // e.T and game.eff are not enumerable (hashGame and the walk above skip them): walk them on purpose
  assert.deepEqual(nonIntegers({ eff: a.g.eff, T: a.g.ents.map((e) => e.T) }), [], 'non-integer effective types');
  assert.ok(a.g.players.every((p) => p.stats.unitsBuilt > 0), 'the AI plays');
});

test('a Deep Tier game with every M3 research done and the tier-3 structures up is deterministic, integer and hashes the research', () => {
  // ADVANCED.md M3: the research effects (range, speed, armor, shield delay) live in e.T; a researched Deep Tier key
  // is mixed into hashGame, so two seats differing only by it hash differently
  const run = (factions, all = true) => {
    const g = createGame({ ...SETUP(5, factions, 'crossing', ['normal', 'hard']), tech: 'deep' });
    for (const pl of g.players) {
      const hub = g.ents.find((e) => e.owner === pl.seat && TYPES[e.t].tags.includes('hub'));
      _test.spawnBuilding(g, FACTIONS[pl.faction].t3, pl.seat, hub.tx + (hub.tx < g.map.w / 2 ? 5 : -7), hub.ty + 4, true);
      if (all) for (const k of UP_KEYS) if (UPGRADES[k] && UPGRADES[k].faction === pl.faction) pl.up[k] = 1;
      pl.up.w = pl.up.a = 3;
    }
    _test.recount(g);
    refreshTypes(g);
    const hashes = [];
    for (let i = 0; i < 4800 && !g.over; i++) { step(g); if (g.tick % 600 === 0) hashes.push(hashGame(g)); }
    return { g, hashes };
  };
  for (const factions of [['forge', 'thorn'], ['lumen', 'forge'], ['thorn', 'lumen']]) {
    const a = run(factions), b = run(factions);
    assert.deepEqual(a.hashes, b.hashes, `${factions}`);
    assert.deepEqual(nonIntegers(a.g), [], `${factions}: non-integer state`);
    assert.deepEqual(nonIntegers({ eff: a.g.eff, T: a.g.ents.map((e) => e.T) }), [], `${factions}: non-integer effective types`);
    assert.notDeepEqual(run(factions, false).hashes[0], a.hashes[0], `${factions}: the faction research is hashed`);
  }
});

test('a Deep Tier fight casting every ability (Brace, Rotsap, Shatter Tone, Weld, Refrain, Sapflow) replays identically and keeps integer state', () => {
  // docs/ADVANCED.md 10.2: the determinism script casts every ability. Three armies with their support casters meet
  // in an open arena; every 40 ticks each seat casts its aimed spell with all its casters named (the sim picks one),
  // at the enemy's (Brace: its own) centre; Deep Chorus is researched for the Cantors
  const run = () => {
    const g = createGame({ seed: 4, map: 'winds', players: ['forge', 'thorn', 'lumen'].map((faction, i) => ({ name: `P${i}`, faction, team: i })), tech: 'deep' });
    const { tx, ty } = arena(g, 16, 16);
    const army = { forge: ['f_walker', 'f_walker', 'f_gren', 'f_rifle', 'f_rifle', 'f_fitter', 'f_fitter'],
      thorn: ['t_ravager', 't_spitter', 't_spitter', 't_skitter', 't_grafter', 't_grafter'],
      lumen: ['l_strider', 'l_warden', 'l_lancer', 'l_cantor', 'l_cantor'] };
    const spots = [[tx + 1, ty + 1], [tx + 14, ty + 1], [tx + 7, ty + 14]];
    g.players[2].up.l_chorus = 1;
    refreshTypes(g, 2);
    g.players.forEach((pl, s) => army[pl.faction].forEach((t, k) => unit(g, t, s, spots[s][0] + (k % 3), spots[s][1] + Math.floor(k / 3))));
    // the machines start hurt, so Weld has work from the first look
    for (const e of g.ents) if (e.t === 'f_walker') e.hp -= 60;
    const centre = (s) => {
      const us = g.ents.filter((e) => !e.dead && e.owner === s && e.orders);
      return us.length ? [Math.floor(us.reduce((a, e) => a + e.x, 0) / us.length), Math.floor(us.reduce((a, e) => a + e.y, 0) / us.length)] : null;
    };
    const seen = new Set(), hashes = [];
    for (let i = 0; i < 1200 && !g.over; i++) {
      if (g.tick === 2) for (let s = 0; s < 3; s++) { const c = centre((s + 1) % 3); if (c) applyCommand(g, s, { t: 'attack', ids: g.ents.filter((e) => e.owner === s && e.orders && !TYPES[e.t].tags.includes('worker')).map((e) => e.id), x: c[0], y: c[1] }); }
      if (g.tick % 40 === 10) {
        for (let s = 0; s < 3; s++) {
          const cs = g.ents.filter((e) => !e.dead && e.owner === s && TYPES[e.t].support);
          if (!cs.length) continue;
          const ab = TYPES[cs[0].t].abilities.find((a) => a === 'brace' || a === 'rotsap' || a === 'shatter');
          const c = centre(ab === 'brace' ? s : (s + 1) % 3);
          if (c) applyCommand(g, s, { t: 'cast', ids: cs.map((e) => e.id), ab, x: c[0], y: c[1] });
        }
      }
      step(g);
      for (const ev of g.events) if (ev.k === 'cast' || ev.k === 'heal') seen.add(ev.ab);
      if (g.ents.some((e) => e.mendUntil > g.tick)) seen.add('quicken');
      if (g.tick % 200 === 0) hashes.push(hashGame(g));
    }
    hashes.push(g.tick, hashGame(g));
    return { g, hashes, seen };
  };
  const a = run(), b = run();
  assert.deepEqual(a.hashes, b.hashes, 'same hashes');
  assert.deepEqual([...a.seen].sort(), ['brace', 'quicken', 'refrain', 'rotsap', 'shatter', 'weld'], 'every ability ran');
  assert.deepEqual(nonIntegers(a.g), [], 'non-integer state (abilities and statuses)');
  assert.deepEqual(nonIntegers({ eff: a.g.eff, T: a.g.ents.map((e) => e.T) }), [], 'non-integer effective types');
});

test('a Deep Tier fight with the utility units (deploy and pack, Burrs, the Ring, patrol) replays identically and keeps integer state', () => {
  // docs/ADVANCED.md 10.2 for M5: Jackrigs anchor by command and by themselves (enemy Wasps and Gliders), pack for
  // an attack-move and on patrol, Burrbacks slow, Carillons ring; Quick Anchors and Clinging Burrs are researched
  const run = () => {
    const g = createGame({ seed: 6, map: 'winds', players: ['forge', 'thorn', 'lumen'].map((faction, i) => ({ name: `P${i}`, faction, team: i })), tech: 'deep' });
    const { tx, ty } = arena(g, 16, 16);
    const army = { forge: ['f_outrig', 'f_outrig', 'f_outrig', 'f_rifle', 'f_rifle', 'f_gren'],
      thorn: ['t_burr', 't_burr', 't_burr', 't_skitter', 't_skitter', 't_wasp', 't_wasp'],
      lumen: ['l_carillon', 'l_carillon', 'l_warden', 'l_glider', 'l_lancer'] };
    const spots = [[tx + 1, ty + 1], [tx + 14, ty + 1], [tx + 7, ty + 14]];
    g.players[0].up.f_anchor = 1; refreshTypes(g, 0);
    g.players[1].up.t_cling = 1; refreshTypes(g, 1);
    g.players.forEach((pl, s) => army[pl.faction].forEach((t, k) => unit(g, t, s, spots[s][0] + (k % 3), spots[s][1] + Math.floor(k / 3))));
    const outs = g.ents.filter((e) => e.t === 'f_outrig').map((e) => e.id);
    const centre = (s) => { // the army's centre (the start workers stay at home)
      const us = g.ents.filter((e) => !e.dead && e.owner === s && e.orders && !TYPES[e.t].tags.includes('worker'));
      return us.length ? [Math.floor(us.reduce((a, e) => a + e.x, 0) / us.length), Math.floor(us.reduce((a, e) => a + e.y, 0) / us.length)] : null;
    };
    const seen = new Set(), hashes = [];
    for (let i = 0; i < 1200 && !g.over; i++) {
      if (g.tick === 2) {
        applyCommand(g, 0, { t: 'cast', ab: 'mode', ids: outs.slice(0, 2), dir: 1 });
        applyCommand(g, 0, { t: 'patrol', ids: [outs[2]], x: (tx + 8) * 256, y: (ty + 2) * 256 });
        for (let s = 1; s < 3; s++) { const c = centre((s + 1) % 3); if (c) applyCommand(g, s, { t: 'attack', ids: g.ents.filter((e) => e.owner === s && e.orders && !TYPES[e.t].tags.includes('worker')).map((e) => e.id), x: c[0], y: c[1] }); }
      }
      if (g.tick === 300) { const c = centre(1); if (c) applyCommand(g, 0, { t: 'attack', ids: outs.slice(0, 2), x: c[0], y: c[1] }); }
      step(g);
      for (const ev of g.events) {
        if (ev.k === 'mode' && ev.done) seen.add(TYPES[ev.t].trainable === false ? 'anchor' : 'pack');
        if (ev.k === 'shot' && ev.nova) seen.add('ring');
      }
      if (g.ents.some((e) => e.slowUntil > g.tick)) seen.add('slow');
      if (g.tick % 200 === 0) hashes.push(hashGame(g));
    }
    hashes.push(g.tick, hashGame(g));
    return { g, hashes, seen };
  };
  const a = run(), b = run();
  assert.deepEqual(a.hashes, b.hashes, 'same hashes');
  assert.deepEqual([...a.seen].sort(), ['anchor', 'pack', 'ring', 'slow'], 'every utility rule ran');
  assert.deepEqual(nonIntegers(a.g), [], 'non-integer state (utility units)');
  assert.deepEqual(nonIntegers({ eff: a.g.eff, T: a.g.ents.map((e) => e.T) }), [], 'non-integer effective types');
});

test('a Deep Tier siege fight (shells, pods, brambles, Shaken, the Heliostat unfolded) replays identically and keeps integer state', () => {
  // docs/ADVANCED.md 10.2 for M6: delayed hits land, brambles grow and tick, structures are Shaken, the Heliostat
  // unfolds and beams; Fast Fuses and Deep Roots are researched
  const run = () => {
    const g = createGame({ seed: 7, map: 'winds', players: ['forge', 'thorn', 'lumen'].map((faction, i) => ({ name: `P${i}`, faction, team: i })), tech: 'deep' });
    const { tx, ty } = arena(g, 16, 16);
    const army = { forge: ['f_breaker', 'f_breaker', 'f_rifle', 'f_rifle', 'f_worker'], thorn: ['t_sower', 't_sower', 't_spitter', 't_skitter'], lumen: ['l_helio', 'l_helio', 'l_warden', 'l_lancer'] };
    const spots = [[tx + 1, ty + 1], [tx + 14, ty + 1], [tx + 7, ty + 14]];
    g.players[0].up.f_fuses = 1; g.players[1].up.t_roots = 1; refreshTypes(g);
    g.players.forEach((pl, s) => army[pl.faction].forEach((t, k) => unit(g, t, s, spots[s][0] + (k % 3), spots[s][1] + Math.floor(k / 3))));
    _test.spawnBuilding(g, 'f_turret', 0, tx + 3, ty + 4, true);
    _test.recount(g);
    const helios = g.ents.filter((e) => e.t === 'l_helio').map((e) => e.id);
    const seen = new Set(), hashes = [];
    for (let i = 0; i < 1200 && !g.over; i++) {
      if (g.tick === 2) {
        applyCommand(g, 2, { t: 'cast', ab: 'mode', ids: helios, dir: 1 });
        for (let s = 0; s < 2; s++) { const o = spots[(s + 1) % 3]; applyCommand(g, s, { t: 'attack', ids: g.ents.filter((e) => e.owner === s && e.orders && e.t !== 'f_worker').map((e) => e.id), x: o[0] * 256, y: o[1] * 256 }); }
      }
      step(g);
      for (const ev of g.events) {
        if (ev.k === 'land') seen.add('land');
        if (ev.k === 'mode' && ev.done) seen.add('unfold');
        if (ev.k === 'shot' && ev.fx === 'helio') seen.add('beam');
      }
      if (g.zones.length) seen.add('zone');
      if (g.ents.some((e) => e.shakeUntil > g.tick)) seen.add('shake');
      if (g.tick % 200 === 0) hashes.push(hashGame(g));
    }
    hashes.push(g.tick, hashGame(g));
    return { g, hashes, seen };
  };
  const a = run(), b = run();
  assert.deepEqual(a.hashes, b.hashes, 'same hashes');
  for (const k of ['land', 'zone', 'shake', 'unfold']) assert.ok(a.seen.has(k), `${k} ran (${[...a.seen]})`);
  assert.deepEqual(nonIntegers(a.g), [], 'non-integer state (siege)');
  assert.deepEqual(nonIntegers({ eff: a.g.eff, T: a.g.ents.map((e) => e.T) }), [], 'non-integer effective types');
});

test('a Deep Tier fight with the pinnacles (Broadside, Field Dock, capital repair, Drain, Shed Thorns, Covering Light, Flare) replays identically and keeps integer state', () => {
  // docs/ADVANCED.md 10.2 for M7: each seat fields its pinnacle with an escort; the Dockbarge calls Broadside on the
  // Thornkin and mends the hurt Walkers below it while two of three Engineers repair it; the Rootmaw drains and sheds
  // thorns (by command and by itself); the Gloriole holds still (Covering Light on its Wardens) and flares
  const run = () => {
    const g = createGame({ seed: 8, map: 'winds', players: ['forge', 'thorn', 'lumen'].map((faction, i) => ({ name: `P${i}`, faction, team: i })), tech: 'deep' });
    const { tx, ty } = arena(g, 16, 16);
    const army = { forge: ['f_dock', 'f_walker', 'f_walker', 'f_worker', 'f_worker', 'f_worker'],
      thorn: ['t_rootmaw', 't_skitter', 't_skitter', 't_skitter', 't_skitter', 't_spitter'],
      lumen: ['l_lode', 'l_warden', 'l_warden', 'l_warden', 'l_lancer'] };
    const spots = [[tx + 2, ty + 2], [tx + 12, ty + 3], [tx + 7, ty + 9]];
    g.players.forEach((pl, s) => army[pl.faction].forEach((t, k) => unit(g, t, s, spots[s][0] + (k % 3), spots[s][1] + Math.floor(k / 3))));
    const dock = g.ents.find((e) => e.t === 'f_dock'), root = g.ents.find((e) => e.t === 't_rootmaw'), lode = g.ents.find((e) => e.t === 'l_lode');
    dock.hp -= 400; root.hp -= 300;
    for (const e of g.ents) if (e.t === 'f_walker') e.hp -= 80;
    const engs = g.ents.filter((e) => e.t === 'f_worker' && e.owner === 0 && e.x < dock.x + 4 * 256).map((e) => e.id);
    const centre = (s) => {
      const us = g.ents.filter((e) => !e.dead && e.owner === s && e.orders && !TYPES[e.t].tags.includes('worker'));
      return us.length ? [Math.floor(us.reduce((a, e) => a + e.x, 0) / us.length), Math.floor(us.reduce((a, e) => a + e.y, 0) / us.length)] : null;
    };
    const seen = new Set(), hashes = [];
    for (let i = 0; i < 1400 && !g.over; i++) {
      if (g.tick === 2) {
        applyCommand(g, 0, { t: 'repair', ids: engs, target: dock.id });
        applyCommand(g, 1, { t: 'attack', ids: g.ents.filter((e) => e.owner === 1 && e.orders && !TYPES[e.t].tags.includes('worker')).map((e) => e.id), x: spots[2][0] * 256, y: spots[2][1] * 256 });
        applyCommand(g, 2, { t: 'hold', ids: g.ents.filter((e) => e.owner === 2 && e.orders && !TYPES[e.t].tags.includes('worker')).map((e) => e.id) });
      }
      if (g.tick === 200) applyCommand(g, 0, { t: 'attack', ids: g.ents.filter((e) => e.owner === 0 && e.orders && (e.t === 'f_dock' || e.t === 'f_walker')).map((e) => e.id), x: spots[1][0] * 256, y: spots[1][1] * 256 });
      if (g.tick % 60 === 30) {
        const c = centre(1);
        if (c && !dock.dead) applyCommand(g, 0, { t: 'cast', ids: [dock.id], ab: 'broadside', x: c[0], y: c[1] });
        if (!root.dead) applyCommand(g, 1, { t: 'cast', ids: [root.id], ab: 'shed' });
        if (!lode.dead && g.tick > 150) applyCommand(g, 2, { t: 'cast', ids: [lode.id], ab: 'flare' });
      }
      const hp = { d: dock.hp, r: root.hp };
      step(g);
      for (const ev of g.events) {
        if (ev.k === 'land' && ev.fx === 'broadside') seen.add('broadside');
        if (ev.k === 'cast' && (ev.ab === 'shed' || ev.ab === 'flare')) seen.add(ev.auto ? `${ev.ab}-auto` : ev.ab);
        if (ev.k === 'cover') seen.add('cover');
        if (ev.k === 'shot' && ev.fx === 'tendril' && root.hp > hp.r) seen.add('drain');
      }
      if (!dock.dead && dock.hp > hp.d) seen.add('repair');
      if (g.ents.some((e) => e.t === 'f_walker' && e.mendUntil > g.tick)) seen.add('dock');
      if (g.ents.some((e) => e.searUntil > g.tick)) seen.add('sear');
      if (g.tick % 200 === 0) hashes.push(hashGame(g));
    }
    hashes.push(g.tick, hashGame(g));
    return { g, hashes, seen };
  };
  const a = run(), b = run();
  assert.deepEqual(a.hashes, b.hashes, 'same hashes');
  for (const k of ['broadside', 'cover', 'dock', 'drain', 'flare', 'repair', 'sear', 'shed']) assert.ok(a.seen.has(k), `${k} ran (${[...a.seen].sort()})`);
  assert.deepEqual(nonIntegers(a.g), [], 'non-integer state (pinnacles)');
  assert.deepEqual(nonIntegers({ eff: a.g.eff, T: a.g.ents.map((e) => e.T) }), [], 'non-integer effective types');
});

test("a seat covered by a computer and released ({t:'human'}) replays identically and keeps integer state", () => {
  const run = () => {
    const g = createGame(SETUP(9, ['forge', 'thorn'], 'duel', [null, 'normal']));
    const hashes = [];
    for (let i = 0; i < 2400 && !g.over; i++) {
      if (g.tick === 300) applyCommand(g, -1, { t: 'ai', seat: 0, level: 'normal', hold: true });
      if (g.tick === 1500) applyCommand(g, -1, { t: 'human', seat: 0 });
      step(g);
      if (g.tick % 300 === 0) hashes.push(hashGame(g));
    }
    return { g, hashes };
  };
  const a = run(), b = run();
  assert.deepEqual(a.hashes, b.hashes);
  assert.equal(a.g.players[0].ai, null, 'released');
  assert.ok(a.g.players[0].stats.unitsBuilt > 0, 'the computer played the seat while it covered it');
  assert.deepEqual(nonIntegers(a.g), []);
});

test('hashGame covers positions, hp, resources, orders and tick', () => {
  const g = createGame(SETUP(3, ['forge', 'lumen']));
  const h0 = hashGame(g);
  assert.equal(hashGame(g), h0, 'pure');
  assert.ok(Number.isInteger(h0) && h0 >= 0 && h0 < 2 ** 32);
  const e = g.ents.find((x) => x.orders);
  const mut = [
    () => { e.x += 1; }, () => { e.hp -= 1; }, () => { g.players[1].ore += 1; }, () => { g.players[0].flux += 1; },
    () => { e.orders.length = 0; }, () => { g.tick += 1; }, () => { g.ents.find((x) => x.t === 'ore').amount -= 1; },
  ];
  for (const m of mut) {
    const before = hashGame(g);
    m();
    assert.notEqual(hashGame(g), before);
  }
});
