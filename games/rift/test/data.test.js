import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TILE } from '../src/sim/math.js';
import { TYPES, FACTIONS, FACTION_IDS, UPGRADES, UP_KEYS, ABILITIES, ZONES, BONUS_KEYS, TECHS, EFFECT_PATHS, effectProblems, RESOURCE, MAX_SUPPLY, QUEUE_MAX, SHIELD_DELAY, START_ORE, START_WORKERS, producersOf, upgradeAt } from '../src/sim/data.js';

const posInt = (v) => Number.isInteger(v) && v > 0;
const natInt = (v) => Number.isInteger(v) && v >= 0;
// kit-only types (the Sink Governor, Chapter 2) are no part of a faction's tech tree: their own test below
const ofFaction = (f) => Object.values(TYPES).filter((t) => t.faction === f && !t.kitOnly);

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
    // a deployed form (trainable: false) is reached through its mobile form's mode, never trained
    for (const u of ofFaction(f).filter((t) => t.kind === 'unit' && t.trainable !== false)) assert.ok(producersOf(u.id).length >= 1, `${u.id} has a producer`);
    for (const u of ofFaction(f).filter((t) => t.kind === 'unit' && t.trainable === false)) assert.equal(producersOf(u.id).length, 0, `${u.id} is a form`);
  }
});

test('costs, hp, times and other numbers are integers in sane ranges', () => {
  for (const T of Object.values(TYPES)) {
    if (T.kind === 'resource') continue;
    const id = T.id;
    assert.ok(posInt(T.hp), `${id} hp`);
    assert.ok(posInt(T.time), `${id} time`);
    // a kit-only type (the Sink Governor) is free: only its cost may be 0 (its repair rate is the capital's, not hp/time)
    assert.ok(T.kitOnly ? natInt(T.cost.ore) : posInt(T.cost.ore), `${id} ore cost`);
    assert.ok(natInt(T.cost.flux), `${id} flux cost`);
    assert.ok(natInt(T.armor), `${id} armor`);
    assert.ok(posInt(T.sight), `${id} sight`);
    assert.ok(natInt(T.supply), `${id} supply`);
    if (T.shields !== undefined) assert.ok(posInt(T.shields), `${id} shields`);
    if (T.regen !== undefined) assert.ok(posInt(T.regen), `${id} regen`);
    if (T.kind === 'unit') {
      assert.ok(posInt(T.supply), `${id} unit supply`);
      // speed 0 only for a deployed form (docs/ADVANCED.md 3.10); radius below 1 tile, up to 1 tile for air (3.11)
      if (T.trainable === false) assert.ok(natInt(T.speed) && T.speed < 256, `${id} speed`);
      else assert.ok(posInt(T.speed) && T.speed < 256, `${id} speed`);
      assert.ok(posInt(T.radius) && (T.air ? T.radius <= 256 : T.radius <= 192), `${id} radius`);
      assert.ok(natInt(T.limit) && typeof T.trainable === 'boolean' && typeof T.support === 'boolean' && typeof T.close === 'boolean', `${id} flags`);
      assert.ok(Array.isArray(T.abilities) && T.abilities.every((a) => Object.hasOwn(ABILITIES, a)), `${id} abilities`);
      // hashGame mixes ready ticks under tags 0x3111 + i, and 0x3114 is the wind-up's: at most 3 abilities per type
      assert.ok(T.abilities.length <= 3, `${id}: more than 3 abilities would share hash tag 0x3114 with castAt`);
      if (T.energy) assert.ok(posInt(T.energy.max) && natInt(T.energy.start) && T.energy.start <= T.energy.max && posInt(T.energy.every), `${id} energy`);
      if (T.mode) {
        const M = TYPES[T.mode.to];
        assert.ok(M && M.kind === 'unit' && M.faction === T.faction && posInt(T.mode.time), `${id} mode`);
        // both forms: same health, shields and supply (recount and the hp kept across a switch agree)
        assert.ok(M.hp === T.hp && M.shields === T.shields && M.supply === T.supply && M.mode && M.mode.to === id, `${id} forms match`);
      }
      if (T.trainable === false) assert.ok(T.mode, `${id}: a form that is never trained has a mode back`);
      // a form's hash tag is fixed in its data, not taken from its place in TYPES (docs/DESIGN.md 2.4)
      if (T.trainable === false) assert.ok(posInt(T.formCode), `${id} formCode`);
      else assert.equal(T.formCode, 0, `${id}: only a deployed form has a formCode`);
    } else {
      assert.ok(Array.isArray(T.size) && posInt(T.size[0]) && posInt(T.size[1]) && T.size[0] <= 4 && T.size[1] <= 4, `${id} size`);
      assert.ok(natInt(T.provides), `${id} provides`);
    }
    assert.ok([0, 2, 3].includes(T.deep), `${id} deep is 0, 2 or 3`);
    if (T.weapon) {
      const w = T.weapon;
      assert.ok(natInt(w.range) && posInt(w.dmg) && posInt(w.cd) && natInt(w.up) && natInt(w.splash), `${id} weapon`);
      assert.ok(w.air || w.ground, `${id} weapon hits something`);
      if (w.bonus) {
        assert.ok(Object.keys(w.bonus).length > 0, `${id} bonus`);
        for (const [k, v] of Object.entries(w.bonus)) assert.ok(BONUS_KEYS.includes(k) && posInt(v), `${id} bonus ${k}`);
      }
      // the Deep Tier fields (docs/ADVANCED.md 3.3): every weapon has them, 0 or null unless set
      assert.ok(natInt(w.min) && natInt(w.land) && natInt(w.nova) && natInt(w.novaFull) && natInt(w.drain) && typeof w.siege === 'boolean', `${id} weapon fields`);
      assert.ok(w.min < w.range || w.min === 0, `${id} minimum range below range`);
      // towerFire() does not check a minimum range: a structure must not have one
      if (T.kind === 'building') assert.equal(w.min, 0, `${id}: no minimum range on a structure`);
      assert.ok(w.novaFull <= w.nova, `${id} nova`);
      assert.ok(w.zone === null || Object.hasOwn(ZONES, w.zone), `${id} zone`);
      if (w.onHit) assert.ok(typeof w.onHit.status === 'string' && posInt(w.onHit.pct) && w.onHit.pct <= 100 && posInt(w.onHit.airPct) && posInt(w.onHit.dur), `${id} onHit`);
      // range never exceeds sight (docs/ADVANCED.md 2.3): a unit fires only at what it sees itself (Deep Tier types)
      if (T.deep) assert.ok(w.range + (T.radius || 0) <= T.sight * 256, `${id} range within sight`);
    }
  }
  // research (docs/ADVANCED.md 3.2)
  const lab = (f) => TYPES[FACTIONS[f].lab];
  for (const [k, U] of Object.entries(UPGRADES)) {
    assert.equal(U.id, k);
    assert.ok(posInt(U.cost.ore) && posInt(U.cost.flux) && posInt(U.time) && posInt(U.level) && typeof U.key === 'string' && typeof U.hotkey === 'string', k);
    assert.ok(U.faction === undefined || FACTIONS[U.faction], `${k} faction`);
    for (const f of U.faction ? [U.faction] : FACTION_IDS) {
      const at = TYPES[upgradeAt(U, f)];
      assert.ok(at && at.kind === 'building' && at.research && at.faction === f, `${k} is researched at a ${f} research structure`);
    }
    for (const r of U.req || []) {
      if (r[0] === '@') assert.ok(UP_KEYS.includes(r.slice(1)), `${k} req ${r}`);
      else assert.ok(TYPES[r] && TYPES[r].kind === 'building' && (!U.faction || TYPES[r].faction === U.faction), `${k} req ${r}`);
    }
    if (U.tier === 3) assert.ok(U.deep, `${k}: tier-3 research is Deep Tier only`);
    assert.deepEqual(effectProblems(U), [], `${k} effect`);
    // levels of a key run 1, 2, ... without gaps; only Weapons and Armor have more than one
    const levels = Object.values(UPGRADES).filter((V) => V.key === U.key).map((V) => V.level).sort();
    assert.deepEqual(levels, levels.map((_, i) => i + 1), `${k} levels`);
    if (!['w', 'a'].includes(U.key)) assert.ok(U.key === k && U.level === 1 && U.faction, `${k}: faction research is its own key`);
  }
  assert.deepEqual(UP_KEYS.slice(0, 2), ['w', 'a']);
  for (const k of ['w1', 'w2', 'a1', 'a2']) assert.ok(UPGRADES[k] && !UPGRADES[k].deep, `${k} in Classic`);
  assert.deepEqual(Object.keys(UPGRADES).filter((k) => !UPGRADES[k].deep).sort(), ['a1', 'a2', 'w1', 'w2'], 'Classic research is unchanged');
  for (const f of FACTION_IDS) {
    assert.ok(lab(f) && lab(f).research, `${f} lab`);
    const t3 = FACTIONS[f].t3;
    assert.ok(t3 === null || (TYPES[t3] && TYPES[t3].kind === 'building' && TYPES[t3].faction === f && TYPES[t3].deep), `${f} t3`);
  }
  assert.deepEqual(TECHS, ['classic', 'deep']);
  for (const v of Object.values(RESOURCE)) assert.ok(posInt(v));
  assert.ok(posInt(SHIELD_DELAY) && posInt(START_WORKERS) && natInt(START_ORE));
  assert.equal(MAX_SUPPLY, 200);
  assert.equal(QUEUE_MAX, 5);
});

test('every Deep Tier unit type has the property order of a Classic unit type of its faction (one hidden class)', () => {
  // separate(), acquire() and the other hot loops read TYPES[e.t].radius, .air, .weapon ... for every pair of units. V8
  // keeps those reads fast while they see at most 4 object shapes; Classic armies show 4 (one per key order of the
  // u() literals), and three casters with their own key order made a forced clash 20-35 % slower (TEST_PLAN.md "M4
  // completeness pass"). A u() literal's own keys keep the order they are written in: write a new unit's fields in
  // the order of its faction's Classic units (hp, shields, cost, supply, time, speed, radius, regen, sight, tags, req,
  // hotkey, ..., weapon, then energy and the other Deep Tier fields).
  const order = (T) => Object.keys(T).join(',');
  for (const T of Object.values(TYPES)) {
    if (T.kind !== 'unit' || !T.deep) continue;
    const classic = Object.values(TYPES).filter((C) => C.kind === 'unit' && !C.deep && C.faction === T.faction && !C.tags.includes('worker'));
    assert.ok(classic.some((C) => order(C) === order(T)), `${T.id}: key order ${order(T)}`);
  }
});

test('deployed forms have unique fixed hash codes', () => {
  const codes = Object.values(TYPES).filter((T) => T.kind === 'unit' && T.trainable === false).map((T) => T.formCode);
  assert.equal(new Set(codes).size, codes.length);
});

test('Deep Tier M3: tier-3 structures, W/A III and unit research are reachable, appended after Classic, and do what they say', () => {
  // ADVANCED.md 4 and 11.3 M3: Crane Hall, Taproot and Lens Garden; their types go at the END of each worker's build
  // list (Classic buttons keep their slots); every research is reachable through the tech tree from the hub
  const reach = (f) => {
    const got = new Set([FACTIONS[f].hub, FACTIONS[f].worker]);
    for (let grew = true; grew;) {
      grew = false;
      for (const [id, T] of Object.entries(TYPES)) {
        if (got.has(id) || T.faction !== f || !T.req.every((r) => got.has(r))) continue;
        const by = T.kind === 'building' ? Object.values(TYPES).some((w) => got.has(w.id) && w.builds && w.builds.includes(id)) : Object.values(TYPES).some((b) => got.has(b.id) && (b.trains || []).includes(id));
        if (by) { got.add(id); grew = true; }
      }
    }
    return got;
  };
  const want = { forge: ['f_crane', 'Crane Hall'], thorn: ['t_taproot', 'Taproot'], lumen: ['l_lens', 'Lens Garden'] };
  for (const f of FACTION_IDS) {
    const [t3, name] = want[f];
    assert.equal(FACTIONS[f].t3, t3);
    const T = TYPES[t3];
    assert.equal(T.name, name);
    assert.equal(T.deep, 3);
    // M7: only the Crane Hall trains (the Forge pinnacle, the Dockbarge); the Taproot and the Lens Garden unlock theirs
    assert.deepEqual(T.trains, f === 'forge' ? ['f_dock'] : [], `${t3} trains only its pinnacle (M7)`);
    assert.equal(T.tags.includes('producer'), f === 'forge');
    const builds = TYPES[FACTIONS[f].worker].builds;
    assert.equal(builds[builds.length - 1], t3, `${t3} last in the build list`);
    assert.ok(builds.slice(0, -1).every((b) => !TYPES[b].deep), 'Classic structures first');
    const got = reach(f);
    assert.ok(got.has(t3), `${t3} reachable`);
    // every research of the faction: its structure and requirements reachable, tier 3 behind the tier-3 structure
    for (const [k, U] of Object.entries(UPGRADES)) {
      if (U.faction && U.faction !== f) continue;
      assert.ok(got.has(upgradeAt(U, f)), `${f} ${k}: research structure reachable`);
      for (const r of U.req) if (r[0] !== '@') assert.ok(got.has(r), `${f} ${k}: ${r} reachable`);
      if (U.deep && U.key !== 'w' && U.key !== 'a') assert.ok(U.desc && U.effect, `${k}: says and does something`);
    }
  }
  // W/A III: tier 3, Deep Tier only, one level past II
  for (const k of ['w3', 'a3']) assert.ok(UPGRADES[k].deep && UPGRADES[k].tier === 3 && UPGRADES[k].level === 3, k);
  // the M3 unit research (ADVANCED.md 6)
  const M3 = { f_barrels: ['forge', 'f_armory'], f_burner: ['forge', 'f_armory'], t_wings: ['thorn', 't_pool'], t_bark: ['thorn', 't_taproot'], l_resonant: ['lumen', 'l_archive'], l_skysail: ['lumen', 'l_lens'] };
  for (const [k, [f, at]] of Object.entries(M3)) {
    const U = UPGRADES[k];
    assert.ok(U && U.deep && U.faction === f && U.at === at, k);
  }
  assert.deepEqual(UPGRADES.l_resonant.effect, { faction: 'lumen', shieldDelay: 5 * 20 }, 'Resonant Shields: units, 5 s');
  assert.equal(SHIELD_DELAY, 7 * 20, 'from 7 s');
  // per research structure: the research keys of one faction have distinct hotkeys
  for (const f of FACTION_IDS) {
    const by = {};
    for (const U of Object.values(UPGRADES)) if (!U.faction || U.faction === f) (by[upgradeAt(U, f)] ||= new Set()).add(`${U.key}:${U.hotkey}`);
    for (const [at, set] of Object.entries(by)) {
      const keys = [...set].map((x) => x.split(':')[1]);
      const perKey = new Map([...set].map((x) => x.split(':')));
      assert.equal(new Set(perKey.values()).size, perKey.size, `${f} ${at}: hotkeys ${keys}`);
    }
  }
});

test('effectProblems accepts the research effects of docs/ADVANCED.md 6 and refuses malformed ones', () => {
  const U = (effect, faction = 'forge') => ({ id: 'x', faction, effect });
  // shapes from the plan (paths that exist on today's types)
  for (const ef of [
    { types: ['f_rifle'], add: { 'weapon.range': 128 } },
    { types: ['f_hawk'], add: { speed: 5 } },
    { types: ['f_rifle', 'f_walker'], set: { armor: 3, 'weapon.cd': 10 } },
    { types: ['f_rifle'], add: { sight: 1 } },
    { types: ['f_breaker'], set: { 'weapon.land': 15 } }, // Fast Fuses: the flight time is read when it fires
  ]) assert.deepEqual(effectProblems(U(ef)), [], JSON.stringify(ef));
  assert.deepEqual(effectProblems(U({ types: ['t_skitter'], add: { regen: 1 } }, 'thorn')), []);
  assert.deepEqual(effectProblems(U({ faction: 'lumen', shieldDelay: 100 }, 'lumen')), []);
  assert.deepEqual(effectProblems({ id: 'w3' }), [], 'no effect');
  assert.ok(EFFECT_PATHS.includes('weapon.') && !EFFECT_PATHS.includes('hp'));
  // each of these is refused
  for (const [ef, why] of [
    [{ types: ['f_rifle'], add: { 'wepon.range': 64 } }, /not research-changeable/],
    [{ types: ['f_rifle'], add: { sped: 1 } }, /not research-changeable/],
    [{ types: ['f_rifle'], add: { speed: 0.5 } }, /not an integer/],
    [{ types: ['f_rifle'], add: { 'weapon.rang': 64 } }, /no number at weapon.rang/],
    [{ types: ['f_rifle'], add: { 'weapon.': 64 } }, /not research-changeable/],
    [{ types: ['f_rifle'], add: { hp: 10 } }, /not research-changeable/],
    [{ types: ['f_rifle'], add: { 'energy.max': 50 } }, /no number at energy.max/],
    [{ types: ['t_skitter'], add: { speed: 1 } }, /is not forge/],
    [{ types: ['f_nobody'], add: { speed: 1 } }, /no type/],
    [{ types: ['toString'], add: { speed: 1 } }, /no type/],
    [{ types: ['f_rifle'] }, /without add or set/],
    [{ types: ['f_rifle'], add: { speed: 1 }, speed: 2 }, /unknown field/],
    [{ faction: 'lumen', shieldDelay: 1.5 }, /shieldDelay/],
    [{ faction: 'thorn', shieldDelay: 100 }, /faction thorn/],
    [{ ability: 'nope', set: { cd: 3 } }, /no ability/],
    [{ types: ['f_rifle'], add: { speed: 1 }, shieldDelay: 100 }, /exactly one/],
    // a delayed hit is damaged from the base type when it lands (game.js landHits, M6 review)
    [{ types: ['f_breaker'], add: { 'weapon.dmg': 5 } }, /fires delayed hits/],
    [{ types: ['f_breaker'], add: { 'weapon.bonus.structure': 10 } }, /fires delayed hits/],
  ]) assert.match(effectProblems(U(ef, ef.shieldDelay ? 'lumen' : 'forge')).join('; '), why, JSON.stringify(ef));
});

test('no research changes what the AI power table and the tower rings read from the base type (ADVANCED.md 3.1 follow-ups)', () => {
  // ai.js builds F[t].dps and F[t].melee from TYPES at import, and the Alt / threat tower rings (render.js, ranges.js
  // towerReaching) use the base range. Until those follow research, no research may change a weapon's damage or
  // cooldown, move a weapon across the melee line (range <= 1 tile), or change a structure at all.
  for (const [id, U] of Object.entries(UPGRADES)) {
    const fx = U.effect;
    if (!fx || !fx.types) continue;
    for (const t of fx.types) {
      assert.equal(TYPES[t].kind, 'unit', `${id} changes ${t}, a structure`);
      for (const [path, v] of Object.entries({ ...fx.add, ...fx.set })) {
        assert.ok(!/^weapon\.(dmg|cd|up|bonus)/.test(path), `${id}: ${path} changes damage, which F[t].dps does not follow`);
        if (path === 'weapon.range') {
          const base = TYPES[t].weapon.range, now = fx.set && 'weapon.range' in fx.set ? v : base + v;
          assert.equal(base <= TILE, now <= TILE, `${id}: ${t} crosses the melee line, which F[t].melee does not follow`);
        }
      }
    }
  }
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
      if (T.kind === 'unit') assert.ok(units.has(T.trainable === false ? Object.values(TYPES).find((M) => M.mode && M.mode.to === T.id && M.trainable !== false).id : T.id), `${f} cannot reach ${T.id}`);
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

test('kit-only types (Chapter 2 E5): the Sink Governor is placed only by a kit, trains, researches and fires nothing, and is last', () => {
  const kit = Object.values(TYPES).filter((T) => T.kitOnly);
  assert.deepEqual(kit.map((T) => T.id), ['x_governor']);
  const ids = Object.keys(TYPES);
  assert.equal(ids[ids.length - 1], 'x_governor', 'last in TYPES: every other type keeps its place');
  const G = TYPES.x_governor;
  assert.equal(G.kind, 'building');
  assert.equal(G.faction, 'forge', 'Forge, so a Forge seat kit may place it');
  assert.ok(posInt(G.hp) && G.hp >= 3000 && natInt(G.armor) && posInt(G.sight) && posInt(G.time));
  assert.deepEqual([G.cost.ore, G.cost.flux, G.supply, G.provides, G.deep], [0, 0, 0, 0, 0]);
  assert.deepEqual(G.trains, []);
  assert.ok(!G.research && !G.weapon && !G.tags.includes('producer') && !G.tags.includes('hub') && !G.tags.includes('tower'));
  assert.ok(G.tags.includes('objective'), 'the objective tag gives it the capital repair rule (game.js repair, auto.js)');
  for (const T of Object.values(TYPES)) assert.ok(!(T.builds || []).includes('x_governor'), `${T.id} builds the Governor`);
  for (const U of Object.values(UPGRADES)) assert.ok(!(U.req || []).includes('x_governor') && !(U.at === 'x_governor'));
  for (const T of Object.values(TYPES)) assert.ok(!(T.req || []).includes('x_governor'), `${T.id} requires the Governor`);
});
