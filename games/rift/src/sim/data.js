// All game content. Original factions and units for Rift Command.
// Units: hp/armor integers; ranges & radii in sub-tiles (TILE=256); speed in sub-tiles/tick; times in ticks.
// Faction balance is measured with scripts/aimatch.mjs; every change and its reason is recorded in docs/BALANCE.md.
import { sec, tps, tiles } from './math.js';

export const MAX_SUPPLY = 200;
export const QUEUE_MAX = 5;

export const FACTIONS = {
  forge: {
    id: 'forge', name: 'Forge Union', build: 'stay',
    blurb: 'Industrial, armoured and repairable. Engineers stay on site while they build, and can repair structures and machines.',
    hub: 'f_hub', worker: 'f_worker', supply: 'f_supply', extractor: 'f_extract', tower: 'f_turret', salvage: 'Dismantle',
    lab: 'f_armory', t3: 'f_crane',
  },
  thorn: {
    id: 'thorn', name: 'Thornkin', build: 'morph', regen: true,
    blurb: 'A living swarm. Cheap, fast units; every creature and structure regenerates. Grubs become the structures they build.',
    hub: 't_hub', worker: 't_worker', supply: 't_supply', extractor: 't_extract', tower: 't_spine', salvage: 'Reabsorb',
    lab: 't_pool', t3: 't_taproot',
  },
  lumen: {
    id: 'lumen', name: 'Lumen Accord', build: 'warp', shields: true,
    blurb: 'Radiant crystal beings. Expensive, powerful units protected by energy shields that recharge. Motes start a structure and it builds itself.',
    hub: 'l_hub', worker: 'l_worker', supply: 'l_supply', extractor: 'l_extract', tower: 'l_obelisk', salvage: 'Recall',
    lab: 'l_archive', t3: 'l_lens',
  },
};
// lab: the research structure where Weapons and Armor are researched (an upgrade without `at`); t3: the tier-3
// structure (docs/ADVANCED.md 3.2, Deep Tier games only) that `tier: 3` research and units need.
export const FACTION_IDS = Object.keys(FACTIONS);

/** The tech settings of a game (setup.tech; absent = 'classic', today's game; docs/ADVANCED.md 3.12). */
export const TECHS = ['classic', 'deep'];

/**
 * Research (docs/ADVANCED.md 3.2). Each entry raises the seat's level of `key` (pl.up[key]) to `level`, from
 * level - 1. Weapons and Armor share the keys 'w' and 'a' across their levels; every other research is its own key
 * (its id), at level 1 (both filled in below when absent). Fields:
 *   at       the structure type that researches it (absent: the faction's `lab`, for Weapons and Armor)
 *   faction  only this faction (absent: every faction)
 *   req      structures (type ids) or research ('@key', done) the seat needs
 *   tier     3: needs the faction's tier-3 structure (FACTIONS[f].t3)
 *   deep     true: only in Deep Tier games (game.tech === 'deep'); upgradeTier() gives the AI's tier of an entry
 *   desc     what it does, for the card's tooltip and the How to play page
 *   effect   what it changes in the seat's effective types (game.js typeFor): { types, add } / { types, set } with
 *            dotted paths ('weapon.range', only EFFECT_PATHS, integers), { faction, shieldDelay } (that faction's units), or
 *            { ability, set } / { zone, set } (later milestones); effectProblems() checks one
 */
export const UPGRADES = {
  w1: { name: 'Weapons I', key: 'w', level: 1, cost: { ore: 100, flux: 100 }, time: sec(60), hotkey: 'W' },
  w2: { name: 'Weapons II', key: 'w', level: 2, cost: { ore: 175, flux: 175 }, time: sec(80), hotkey: 'W' },
  a1: { name: 'Armor I', key: 'a', level: 1, cost: { ore: 100, flux: 100 }, time: sec(60), hotkey: 'A' },
  a2: { name: 'Armor II', key: 'a', level: 2, cost: { ore: 175, flux: 175 }, time: sec(80), hotkey: 'A' },
  // Deep Tier (docs/ADVANCED.md 6, milestone M3): level III of Weapons and Armor, and research for existing units.
  // New keys go after the old ones (a key keeps its card slot, Weapons and Armor first).
  w3: { name: 'Weapons III', key: 'w', level: 3, cost: { ore: 250, flux: 250 }, time: sec(100), hotkey: 'W', tier: 3, deep: true },
  a3: { name: 'Armor III', key: 'a', level: 3, cost: { ore: 250, flux: 250 }, time: sec(100), hotkey: 'A', tier: 3, deep: true },
  f_barrels: { name: 'Long Barrels', faction: 'forge', at: 'f_armory', req: [], cost: { ore: 100, flux: 100 }, time: sec(60), hotkey: 'B', deep: true,
    desc: 'Riflemen reach 5.5 tiles (from 5).', effect: { types: ['f_rifle'], add: { 'weapon.range': tiles(0.5) } } },
  f_burner: { name: 'Afterburners', faction: 'forge', at: 'f_armory', req: ['f_airstrip'], cost: { ore: 150, flux: 150 }, time: sec(70), hotkey: 'U', deep: true,
    desc: 'Hawks fly at 4.5 tiles per second (from 3.6).', effect: { types: ['f_hawk'], set: { speed: tps(4.5) } } },
  t_wings: { name: 'Wing Membranes', faction: 'thorn', at: 't_pool', req: ['t_spire'], cost: { ore: 100, flux: 100 }, time: sec(60), hotkey: 'M', deep: true,
    desc: 'Wasps sting from 4 tiles (from 3).', effect: { types: ['t_wasp'], add: { 'weapon.range': tiles(1) } } },
  t_bark: { name: 'Bark Hide', faction: 'thorn', at: 't_taproot', req: [], cost: { ore: 150, flux: 150 }, time: sec(80), hotkey: 'B', deep: true, tier: 3,
    desc: 'Thrashers and Sowers get +1 armor (Thrashers 3, Sowers 2).', effect: { types: ['t_ravager', 't_sower'], add: { armor: 1 } } },
  l_resonant: { name: 'Resonant Shields', faction: 'lumen', at: 'l_archive', req: [], cost: { ore: 150, flux: 150 }, time: sec(80), hotkey: 'R', deep: true,
    desc: 'Shields of Lumen units start to recharge 5 s after a hit (from 7 s). Structures are not affected.', effect: { faction: 'lumen', shieldDelay: sec(5) } },
  l_skysail: { name: 'Skysail Facets', faction: 'lumen', at: 'l_lens', req: ['l_skyloom'], cost: { ore: 150, flux: 150 }, time: sec(70), hotkey: 'K', deep: true, tier: 3,
    desc: 'Gliders fly at 4 tiles per second (from 3.3).', effect: { types: ['l_glider'], set: { speed: tps(4) } } },
  // milestone M4: the Cantor's research
  l_chorus: { name: 'Deep Chorus', faction: 'lumen', at: 'l_archive', req: ['l_sanctum'], cost: { ore: 100, flux: 100 }, time: sec(60), hotkey: 'C', deep: true,
    desc: 'Cantors hold 200 energy (from 150) and start with 100 (from 75).', effect: { types: ['l_cantor'], set: { 'energy.max': 200, 'energy.start': 100 } } },
  // milestone M5: the utility units' research
  f_anchor: { name: 'Quick Anchors', faction: 'forge', at: 'f_armory', req: ['f_foundry'], cost: { ore: 100, flux: 100 }, time: sec(50), hotkey: 'Q', deep: true,
    desc: 'Jackrigs anchor in 0.75 s (from 2 s).', effect: { types: ['f_outrig'], set: { 'mode.time': sec(0.75) } } },
  t_cling: { name: 'Clinging Burrs', faction: 'thorn', at: 't_pool', req: [], cost: { ore: 100, flux: 100 }, time: sec(60), hotkey: 'C', deep: true,
    desc: 'Burrs slow air units by 50 % (from 30 %).', effect: { types: ['t_burr'], set: { 'weapon.onHit.airPct': 50 } } },
  // milestone M6: the siege units' research
  f_fuses: { name: 'Fast Fuses', faction: 'forge', at: 'f_armory', req: ['f_crane'], cost: { ore: 150, flux: 150 }, time: sec(70), hotkey: 'F', deep: true, tier: 3,
    desc: 'Breaker shells land 0.75 s after firing (from 1.25 s).', effect: { types: ['f_breaker'], set: { 'weapon.land': sec(0.75) } } },
  t_roots: { name: 'Deep Roots', faction: 'thorn', at: 't_taproot', req: [], cost: { ore: 150, flux: 150 }, time: sec(70), hotkey: 'D', deep: true, tier: 3,
    desc: 'Sower brambles last 9 s (from 6 s).', effect: { zone: 'bramble', set: { life: sec(9) } } },
  l_unfold: { name: 'Swift Unfolding', faction: 'lumen', at: 'l_lens', req: [], cost: { ore: 100, flux: 100 }, time: sec(50), hotkey: 'U', deep: true, tier: 3,
    desc: 'Heliostats unfold in 1.5 s (from 3 s).', effect: { types: ['l_helio'], set: { 'mode.time': sec(1.5) } } },
};
for (const [id, U] of Object.entries(UPGRADES)) { U.id = id; U.key ||= id; U.level ||= 1; U.req ||= []; }
/** every research key once, in table order ('w' and 'a' first): pl.up holds one level per key */
export const UP_KEYS = [...new Set(Object.values(UPGRADES).map((U) => U.key))];
/** the structure type where research U is done for a faction */
export const upgradeAt = (U, faction) => U.at || (FACTIONS[faction] ? FACTIONS[faction].lab : null);
/** the unit types research U improves: its effect's `types`, or for a zone effect the units whose weapon spawns that
 *  zone (Deep Roots: the Sower); [] for Weapons, Armor and faction-wide effects */
export function upgradeTypes(U) {
  const ef = U.effect;
  if (!ef) return [];
  if (ef.types) return ef.types;
  if (ef.zone) return Object.keys(TYPES).filter((t) => TYPES[t].kind === 'unit' && TYPES[t].weapon && TYPES[t].weapon.zone === ef.zone);
  return [];
}
/** the tech tier of research U, as the computer's `tier` tune key counts it: 3 (needs the tier-3 structure), 2 (any
 *  other Deep Tier research) or 1 (Classic: Weapons and Armor I-II) */
export const upgradeTier = (U) => (U.tier === 3 ? 3 : U.deep ? 2 : 1);

/**
 * Abilities (docs/ADVANCED.md 3.5, milestone M4). The numbers live here, the rules in abilities.js. Fields:
 *   kind    'point' (aimed at the ground: the unit walks into range, winds up `cast` ticks, pays `energy`), 'auto'
 *           (the sim casts it on its cooldown `cd`, no energy), 'aura' (passive: a 12-tick status every 10 ticks),
 *           'self' (instant, no aim: the form switch `mode`, 3.10), 'passive' (a trait line only: the rule lives in
 *           the weapon or the sim, such as Burrs, Ring and the Jackrig's anchoring; milestone M5)
 *   key, slot  the unit card's key and slot (aimed spells: Q in slot 5, the form switch: D in slot 4, 8.1)
 *   range   how far from the caster (sub-tiles, to the point for 'point', edge distance to a target otherwise)
 *   radius  the area of a 'point' spell (edge distance from the point)
 *   effect  { k: 'status', s, dur } (s: brace, rot), { k: 'sear', dmg, dur } (damage that ignores armour, then
 *           Seared), { k: 'heal', hp, tags } (own units with one of the tags), { k: 'shield', sh, min } (own units'
 *           shields, at least `min` missing), { k: 'mend', amt } (an aura: Mend amt hp per second), { k: 'mode' } (switch
 *           to the other form: TYPES[t].mode), { k: 'none' } (a passive trait)
 *   who     who it touches: 'ownForgeGround', 'enemy' (units and structures), 'enemyUnits', 'own', 'ownFaction'
 *   desc    one line for the card's tooltip, the trait line and the How to play page
 */
export const ABILITIES = {
  brace: { name: 'Brace', kind: 'point', key: 'Q', slot: 5, range: tiles(6), radius: tiles(1), energy: 75, cast: sec(0.5), cd: 0,
    effect: { k: 'status', s: 'brace', dur: sec(10) }, who: 'ownForgeGround',
    desc: 'Your Forge ground units in the area are Braced for 10 s: blast damage taken is halved, and they move 25 % slower.' },
  weld: { name: 'Weld', kind: 'auto', range: tiles(4), cd: sec(4), effect: { k: 'heal', hp: 15, tags: ['mech'] }, who: 'own',
    desc: 'Every 4 s, restores 15 health to the most damaged of your machines within 4 tiles (not structures).' },
  rotsap: { name: 'Rotsap', kind: 'point', key: 'Q', slot: 5, range: tiles(7), radius: tiles(1.75), energy: 75, cast: sec(0.75), cd: 0,
    effect: { k: 'status', s: 'rot', dur: sec(10) }, who: 'enemy',
    desc: 'Enemy units and structures in the area are Rotted for 10 s: 2 less armor, and repairs and healing on them work at half speed.' },
  quicken: { name: 'Sapflow', kind: 'aura', range: tiles(3), effect: { k: 'mend', amt: 1 }, who: 'ownFaction',
    desc: 'Your Thornkin units within 3 tiles heal 1 more health per second. Two Grafters do not add up.' },
  shatter: { name: 'Shatter Tone', kind: 'point', key: 'Q', slot: 5, range: tiles(7), radius: tiles(1.5), energy: 75, cast: sec(1), cd: 0,
    effect: { k: 'sear', dmg: 10, dur: sec(10) }, who: 'enemyUnits',
    desc: 'Enemy units in the area take 10 damage (armor ignored) and are Seared for 10 s: no regeneration, healing or shield recharge.' },
  refrain: { name: 'Refrain', kind: 'auto', range: tiles(5), cd: sec(3), effect: { k: 'shield', sh: 15, min: 15 }, who: 'own',
    desc: 'Every 3 s, restores 15 shields to the unit within 5 tiles missing the largest share of its shields, even under fire.' },
  // milestone M5 (docs/ADVANCED.md 3.10, 4.1-4.3): the form switch, and the utility units' traits
  mode: { name: 'Deploy', kind: 'self', key: 'D', slot: 4, cd: 0, effect: { k: 'mode' }, who: 'self',
    desc: 'Switch to the other form. A move or attack order to an anchored unit packs it first.' },
  anchor: { name: 'Self-anchoring', kind: 'passive', effect: { k: 'none' }, who: 'self',
    desc: 'With no orders, it anchors when enemy flyers come within 10 tiles and no enemy ground unit is within 5, and packs when ground units come within 5 and no flyer is in its reach. Hold keeps its form.' },
  burrs: { name: 'Burrs', kind: 'passive', effect: { k: 'none' }, who: 'self',
    desc: 'Each hit slows the target by 30 % for 2 s (air units 50 % with Clinging Burrs). More Burrbacks keep a target slowed, not slower.' },
  ring: { name: 'Ring', kind: 'passive', effect: { k: 'none' }, who: 'self',
    desc: 'Rings when an enemy ground unit is within 2.5 tiles: every enemy ground unit within 3 tiles is struck, full damage within 1.5 tiles, half beyond. Workers take half.' },
  // milestone M6 (docs/ADVANCED.md 3.7, 3.9, 4.1-4.3): the siege units' traits
  shells: { name: 'Drill Shells', kind: 'passive', effect: { k: 'none' }, who: 'self',
    desc: 'Its shells land 1.25 s after it fires (0.75 s with Fast Fuses), where the target stood: full damage within 0.4 tiles, half out to 1 tile. Units that move out of the dashed ring escape. Cannot fire within 3 tiles. Structures hit are Shaken: no repairs for 5 s.' },
  pods: { name: 'Seed Pods', kind: 'passive', effect: { k: 'none' }, who: 'self',
    desc: 'Its pods land 1 s after it fires, and brambles grow there for 6 s (9 s with Deep Roots): 5 damage every 0.5 s to enemy ground units, 10 to structures, armor ignored, 25 % slower inside. Workers take half (2 a hit). Cannot fire within 3 tiles.' },
  beam: { name: 'Mirror Beam', kind: 'passive', effect: { k: 'none' }, who: 'self',
    desc: 'Unfolded, it focuses a beam on one target up to 11 tiles away: 90 damage to a structure, 24 to a unit, every 3 s. Cannot fire within 4 tiles. Structures hit are Shaken: no repairs for 5 s. Folded, it carries only a weak glint that never hits structures; an attack on a structure walks it into reach and unfolds it.' },
  // milestone M7 (docs/ADVANCED.md 3.11, 4.1-4.3): the pinnacles' powers (E, slot 6) and traits. Broadside is a
  // delayed hit (3.7) the Dockbarge calls on a point; Shed Thorns and Flare burst around the caster after their wind-up
  // (Shed Thorns also by itself, `trigger`: that many enemy ground units within its radius); Field Dock and Covering
  // Light are auras (3.8; Covering Light only while the Gloriole is settled, game.js settled)
  broadside: { name: 'Broadside', kind: 'point', key: 'E', slot: 6, range: tiles(9), radius: tiles(2), energy: 0, cast: sec(0.25), cd: sec(45),
    effect: { k: 'barrage', dmg: 40, sdmg: 100, land: sec(2) }, who: 'enemyGroundAll',
    desc: 'Marks a ring of radius 2 tiles (4 across) up to 9 tiles away; 2 s later the deck guns hit everything on the ground inside: 40 damage to units (armor applies, workers take half) and 100 to structures. Move out of the ring to escape (dashed when an enemy fires). Every 45 s.' },
  dock: { name: 'Field Dock', kind: 'aura', range: tiles(3), effect: { k: 'mend', amt: 3, tags: ['mech'] }, who: 'ownFaction',
    desc: 'Your Forge machines within 3 tiles (not capitals) heal 3 health per second. Engineers repair a Dockbarge at 5 health per second each, at most two at once.' },
  shed: { name: 'Shed Thorns', kind: 'self', key: 'E', slot: 6, range: 0, radius: tiles(2.5), energy: 0, cast: sec(0.3), cd: sec(25),
    effect: { k: 'thorns', dmg: 35, slow: 25, dur: sec(3) }, who: 'enemyGround', trigger: 4,
    desc: 'Bursts thorns at every enemy ground unit within 2.5 tiles: 35 damage (armor applies, workers take half) and 25 % slower for 3 s. Also by itself when 4 or more enemy ground units are that close. Every 25 s.' },
  drain: { name: 'Drain', kind: 'passive', effect: { k: 'none' }, who: 'self',
    desc: 'Heals 30 % of the health damage its tendrils deal (shield damage gives nothing). Seared stops it, and its regeneration.' },
  flare: { name: 'Flare', kind: 'self', key: 'E', slot: 6, range: 0, radius: tiles(3), energy: 0, cast: sec(0.5), cd: sec(40),
    effect: { k: 'flare', dmg: 30, light: 30, dur: sec(5) }, who: 'enemyUnits',
    desc: 'Flares after a short glow: every enemy unit, ground or air, within 3 tiles takes 30 damage (60 if light; workers take half) and is Seared for 5 s: no regeneration, healing or shield recharge. Every 40 s.' },
  // milestone H1 (docs/AUTOMATION.md 4.3): the support casters' detector auras. Passive (a trait line, no button): the
  // rule lives in veil.js, which reads `range` (sub-tiles; the fog's tile circle of range / TILE tiles)
  lamp: { name: 'Survey Lamp', kind: 'passive', range: tiles(8), effect: { k: 'detect' }, who: 'self',
    desc: 'Reveals enemies lying low within 8 tiles, also while it lies low itself.' },
  fronds: { name: 'Scent Fronds', kind: 'passive', range: tiles(8), effect: { k: 'detect' }, who: 'self',
    desc: 'Reveals enemies lying low within 8 tiles.' }, // (the Grafter's reach is 3 tiles: it never lies low itself)
  pitch: { name: 'True Pitch', kind: 'passive', range: tiles(8), effect: { k: 'detect' }, who: 'self',
    desc: 'Reveals enemies lying low within 8 tiles, also while it lies low itself.' },
  cover: { name: 'Covering Light', kind: 'aura', range: tiles(4), effect: { k: 'cover', pct: 35 }, who: 'ownFaction',
    desc: 'Held still (1 s, not on patrol): 35 % of each hit on your Lumen units within 4 tiles (not capitals) comes off its shields. Never its health.' },
};
for (const [id, A] of Object.entries(ABILITIES)) A.id = id;
/**
 * Ground zones (docs/ADVANCED.md 3.9, milestone M6), spawned where a delayed hit with a `zone` weapon lands. Every
 * `every` ticks a zone hits the enemy ground units and structures inside (edge distance within r; collected, then
 * applied in id order): dmg to units (workers half), sdmg to structures, armor ignored unless `armor`; units inside
 * are slowed `slow` % until `every` ticks plus 1 s later; `shake`: structures it hits are Shaken. Zones never block
 * pathing; at most ZONE_CAP per player (a new one ends that player's oldest). life (ticks) is research-changeable
 * (Deep Roots: an { zone, set } effect).
 */
export const ZONES = {
  bramble: { name: 'Brambles', r: tiles(1.25), life: sec(6), every: 10, dmg: 5, sdmg: 10, armor: false, slow: 25, shake: true },
};
for (const [id, Z] of Object.entries(ZONES)) Z.id = id;
export const ZONE_CAP = 12;
/** Shaken (docs/ADVANCED.md 3.6): how long a structure hit by a siege weapon cannot be repaired */
export const SHAKE_TIME = sec(5);
/** the capital repair cap (docs/ADVANCED.md 3.11, milestone M7): Engineers repair a unit tagged `capital` at 1 hp every
 *  CAP_REPAIR_EVERY ticks each (5 hp/s), at most CAP_REPAIRERS at once; the others wait */
export const CAP_REPAIRERS = 2, CAP_REPAIR_EVERY = 4;
/** statuses (docs/ADVANCED.md 3.6) and their names, for the card and the How to play page */
export const STATUSES = {
  slow: { name: 'Slowed', field: 'slowUntil' },
  brace: { name: 'Braced', field: 'braceUntil' },
  rot: { name: 'Rotted', field: 'rotUntil' },
  sear: { name: 'Seared', field: 'searUntil' },
  mend: { name: 'Mending', field: 'mendUntil' },
  shake: { name: 'Shaken', field: 'shakeUntil' },
  cover: { name: 'Covered', field: 'coverUntil' },
};

/** the fields of a type research may change (docs/ADVANCED.md 3.1): a whole path, or a prefix ending in '.'. Not hp:
 *  a unit spawns with TYPES[t].hp while regeneration reads e.T.hp, so the two would disagree */
export const EFFECT_PATHS = ['weapon.', 'energy.', 'speed', 'sight', 'armor', 'regen', 'mode.time'];
const pathOk = (p) => EFFECT_PATHS.some((w) => (w.endsWith('.') ? p.startsWith(w) && p.length > w.length : p === w));
/** the number at a dotted path of o (own properties only), or undefined */
function numAt(o, path) {
  for (const k of path.split('.')) {
    if (!o || typeof o !== 'object' || !Object.hasOwn(o, k)) return undefined;
    o = o[k];
  }
  return typeof o === 'number' ? o : undefined;
}
/**
 * What is wrong with research U's `effect` (an empty list when nothing is): types that do not exist or belong to
 * another faction, paths outside EFFECT_PATHS or not holding a number on the type, values that are not integers.
 * The simulation applies effects without checks (game.js refreshTypes must never throw), so data.test calls this.
 */
export function effectProblems(U) {
  const ef = U.effect;
  if (ef === undefined) return [];
  const out = [];
  const int = (v) => Number.isInteger(v);
  if (!ef || typeof ef !== 'object') return ['effect is not an object'];
  for (const k of Object.keys(ef)) if (!['types', 'add', 'set', 'faction', 'shieldDelay', 'ability', 'zone'].includes(k)) out.push(`unknown field ${k}`);
  const kinds = ['types', 'shieldDelay', 'ability', 'zone'].filter((k) => ef[k] !== undefined);
  if (kinds.length !== 1) out.push('exactly one of types, shieldDelay, ability, zone');
  if (ef.faction !== undefined && (!FACTIONS[ef.faction] || (U.faction && ef.faction !== U.faction))) out.push(`faction ${ef.faction}`);
  if (ef.types !== undefined) {
    if (!Array.isArray(ef.types) || !ef.types.length) out.push('types is not a list');
    else {
      for (const t of ef.types) {
        const T = Object.hasOwn(TYPES, t) ? TYPES[t] : null;
        if (!T) { out.push(`no type ${t}`); continue; }
        if (U.faction && T.faction !== U.faction) out.push(`${t} is not ${U.faction}`);
        for (const [path, v] of [...Object.entries(ef.add || {}), ...Object.entries(ef.set || {})]) {
          if (!pathOk(path)) out.push(`${path} is not research-changeable`);
          else if (numAt(T, path) === undefined) out.push(`${t} has no number at ${path}`);
          // a delayed hit is damaged when it lands from TYPES[type].weapon (the shooter may be dead by then, game.js
          // landHits): its damage, bonus and per-level step must not change by research, or the change would be
          // silently ignored (the flight time, reach and splash are read from the effective type when it fires)
          if (T.weapon && T.weapon.land && /^weapon\.(dmg|up|bonus\.)/.test(path)) out.push(`${t} fires delayed hits: ${path} would not reach them`);
          if (!int(v)) out.push(`${path}: ${v} is not an integer`);
        }
      }
    }
    if (!ef.add && !ef.set) out.push('types without add or set');
  } else if (ef.add) out.push('add without types');
  if (ef.shieldDelay !== undefined && !(int(ef.shieldDelay) && ef.shieldDelay > 0)) out.push(`shieldDelay ${ef.shieldDelay}`);
  for (const [k, tab] of [['ability', ABILITIES], ['zone', ZONES]]) {
    if (ef[k] === undefined) continue;
    if (!Object.hasOwn(tab, ef[k])) { out.push(`no ${k} ${ef[k]}`); continue; }
    for (const [f, v] of Object.entries(ef.set || {})) {
      if (!Object.hasOwn(tab[ef[k]], f) || !int(tab[ef[k]][f])) out.push(`${k} ${ef[k]} has no number ${f}`);
      if (!int(v)) out.push(`${f}: ${v} is not an integer`);
    }
  }
  return out;
}

/** bonus damage keys: against units or structures tagged armored or light, and against every structure */
export const BONUS_KEYS = ['armored', 'light', 'structure'];

// Weapons. Every weapon has every field (one object shape); the Deep Tier fields (docs/ADVANCED.md 3.3) are 0 or
// null unless a weapon sets them, and the simulation ignores them then:
//   min (tiles) no fire at a target whose edge gap is below it; land (seconds) a delayed point hit; nova, novaFull
//   (tiles) hit every enemy ground unit around the shooter; onHit { status, pct, airPct, dur (seconds) }; drain
//   (percent of hp damage healed); zone (ZONES id spawned where a delayed hit lands); siege (structures hit are Shaken);
//   nobld (never targets a structure: the folded Heliostat's token glint, so it never walks into tower reach)
const W = (o) => ({
  range: tiles(o.range ?? 0.25), dmg: o.dmg, cd: sec(o.cd), ground: o.ground ?? true, air: o.air ?? false,
  bonus: o.bonus || null, splash: o.splash ? tiles(o.splash) : 0, up: o.up ?? 1, fx: o.fx || 'bullet',
  min: o.min ? tiles(o.min) : 0, land: o.land ? sec(o.land) : 0, nova: o.nova ? tiles(o.nova) : 0, novaFull: o.novaFull ? tiles(o.novaFull) : 0,
  onHit: o.onHit ? { status: o.onHit.status, pct: o.onHit.pct, airPct: o.onHit.airPct ?? o.onHit.pct, dur: sec(o.onHit.dur) } : null,
  drain: o.drain || 0, zone: o.zone || null, siege: o.siege === true, nobld: o.nobld === true,
});

// Units. Deep Tier fields (docs/ADVANCED.md 4.0), inert unless set: energy { max, start, every (seconds) }, abilities
// (ABILITIES ids), mode { to, time (seconds), auto, verb } (a form switch to type `to` taking `time`; auto: the
// Jackrig's automatic switching, 4.1; verb: the card's button name, "Anchor" or "Pack"), trainable (false: a
// deployed form, never trained),
// limit (alive plus queued per player), support (a caster the AI keeps behind its army), close (a short-reach unit
// that Hard kites), deep (only in Deep Tier games: 2 = tier 2.5, 3 = tier 3; the AI's `tier` tune key caps it),
// formCode (a deployed form's fixed hash tag, a positive integer unique among forms; 0 for every other unit, so a type
// inserted anywhere in this table never changes a recorded hash).
// (`mode` is in the defaults so its key has the same place in every unit, M5: the key order is the type object's
// hidden class, DESIGN.md 2.4; the defaults are their own literal so the override below is not a duplicate key)
const u = (o) => ({
  ...{ kind: 'unit', armor: 0, sight: 8, air: false, supply: 1, tags: [], req: [], trainable: true, limit: 0, support: false,
    close: false, deep: 0, abilities: [], formCode: 0, mode: null },
  ...o,
  radius: tiles(o.radius ?? 0.35), speed: tps(o.speed ?? 3), time: sec(o.time ?? 20),
  weapon: o.weapon ? W(o.weapon) : null,
  energy: o.energy ? { max: o.energy.max, start: o.energy.start, every: sec(o.energy.every) } : null,
  mode: o.mode ? { to: o.mode.to, time: sec(o.mode.time), auto: o.mode.auto === true, verb: o.mode.verb || 'Deploy' } : null,
});
const b = (o) => ({
  kind: 'building', armor: 1, sight: 9, supply: 0, provides: 0, tags: [], req: [], trains: [], deep: 0, ...o,
  time: sec(o.time ?? 40), weapon: o.weapon ? W(o.weapon) : null,
});

export const TYPES = {
  // ---------------- resources (neutral) ----------------
  ore: { id: 'ore', name: 'Ore Node', kind: 'resource', size: [1, 1], tags: ['ore'], sight: 0, armor: 0 },
  vent: { id: 'vent', name: 'Flux Vent', kind: 'resource', size: [2, 2], tags: ['vent'], sight: 0, armor: 0 },

  // ---------------- Forge Union ----------------
  f_worker: u({ name: 'Engineer', faction: 'forge', hp: 45, cost: { ore: 50, flux: 0 }, time: 12, speed: 2.8, radius: 0.3,
    tags: ['light', 'bio', 'worker'], hotkey: 'E', sight: 7,
    weapon: { range: 0.2, dmg: 5, cd: 1.5 }, builds: ['f_hub', 'f_supply', 'f_extract', 'f_barracks', 'f_armory', 'f_foundry', 'f_airstrip', 'f_turret', 'f_crane'] }),
  f_rifle: u({ name: 'Rifleman', faction: 'forge', hp: 50, cost: { ore: 50, flux: 0 }, time: 18, speed: 2.8, tags: ['light', 'bio'], hotkey: 'R',
    weapon: { range: 5, dmg: 6, cd: 0.75, air: true } }),
  f_gren: u({ name: 'Grenadier', faction: 'forge', hp: 95, armor: 1, cost: { ore: 100, flux: 25 }, supply: 2, time: 24, speed: 2.6, radius: 0.4,
    tags: ['light', 'bio'], req: ['f_armory'], hotkey: 'G', weapon: { range: 6, dmg: 14, cd: 1.5, splash: 0.9, up: 2, fx: 'shell' } }),
  f_walker: u({ name: 'Walker', faction: 'forge', hp: 280, armor: 2, cost: { ore: 150, flux: 75 }, supply: 3, time: 34, speed: 2.25, radius: 0.6,
    tags: ['armored', 'mech'], hotkey: 'W', sight: 10, weapon: { range: 6, dmg: 22, cd: 1.4, bonus: { armored: 14 }, up: 2, fx: 'cannon' } }),
  f_hawk: u({ name: 'Hawk', faction: 'forge', hp: 140, armor: 1, cost: { ore: 150, flux: 75 }, supply: 2, time: 30, speed: 3.6, radius: 0.5, air: true,
    tags: ['armored', 'mech'], hotkey: 'H', sight: 10, weapon: { range: 5, dmg: 11, cd: 0.9, air: true, fx: 'bullet' } }),
  // Deep Tier (docs/ADVANCED.md 4.1, milestone M4): the support caster
  f_fitter: u({ name: 'Fitter', faction: 'forge', hp: 70, armor: 1, cost: { ore: 75, flux: 50 }, supply: 2, time: 26, speed: 2.8, radius: 0.35,
    sight: 9, tags: ['light', 'bio'], req: ['f_armory'], hotkey: 'F', support: true, deep: 2,
    weapon: { range: 4, dmg: 4, cd: 1.0, fx: 'rivet' }, energy: { max: 150, start: 75, every: 1.25 }, abilities: ['brace', 'weld', 'lamp'] }),
  // Deep Tier (4.1, M5): the utility unit, a crane tractor that anchors into a flak battery (two forms, 3.10): mobile, it
  // has a ground-only cab gun; anchored, a flak drum that hits only air
  f_outrig: u({ name: 'Jackrig', faction: 'forge', hp: 200, armor: 2, cost: { ore: 125, flux: 75 }, supply: 3, time: 30, speed: 2.6, radius: 0.55,
    sight: 10, tags: ['armored', 'mech'], req: ['f_armory'], hotkey: 'O', deep: 2,
    weapon: { range: 5, dmg: 6, cd: 1.0 }, abilities: ['mode', 'anchor'], mode: { to: 'f_outrig_d', time: 2, auto: true, verb: 'Anchor' } }),
  f_outrig_d: u({ name: 'Jackrig (anchored)', faction: 'forge', hp: 200, armor: 2, cost: { ore: 125, flux: 75 }, supply: 3, time: 30, speed: 0, radius: 0.55,
    sight: 12, tags: ['armored', 'mech'], req: ['f_armory'], hotkey: 'O', trainable: false, deep: 2, formCode: 1,
    weapon: { range: 9, dmg: 12, cd: 1.0, ground: false, air: true, splash: 0.8, bonus: { armored: 6 }, fx: 'flak' },
    abilities: ['mode', 'anchor'], mode: { to: 'f_outrig', time: 1, auto: true, verb: 'Pack' } }),
  // Deep Tier (4.1, M6): the siege unit, a wheeled mortar carriage whose drill-charge shells land after a visible
  // flight (a delayed hit, 3.7); no deploy, a minimum range, no anti-air
  f_breaker: u({ name: 'Breaker', faction: 'forge', hp: 220, armor: 1, cost: { ore: 200, flux: 150 }, supply: 4, time: 40, speed: 2.0, radius: 0.6,
    sight: 11, tags: ['armored', 'mech'], req: ['f_crane'], hotkey: 'B', deep: 3,
    weapon: { range: 10, min: 3, dmg: 30, cd: 4.0, splash: 1.0, land: 1.25, siege: true, bonus: { structure: 60 }, up: 3, fx: 'lob' }, abilities: ['shells'] }),
  // Deep Tier (4.1, M7): the pinnacle, a flying repair dock built at the Crane Hall; deck guns hit only the ground, its
  // cranes mend the machines below it (Field Dock) and it calls one marked barrage (Broadside)
  f_dock: u({ name: 'Dockbarge', faction: 'forge', hp: 1200, armor: 3, cost: { ore: 400, flux: 300 }, supply: 8, time: 75, speed: 2.2, radius: 1.0, air: true,
    sight: 11, tags: ['armored', 'mech', 'capital'], req: ['f_crane'], hotkey: 'D', limit: 2, deep: 3,
    weapon: { range: 6, dmg: 24, cd: 1.2, bonus: { armored: 8 }, up: 3, fx: 'cannon' }, abilities: ['broadside', 'dock'] }),

  f_hub: b({ name: 'Command Yard', faction: 'forge', hp: 1500, size: [4, 4], cost: { ore: 400, flux: 0 }, time: 70, provides: 15,
    tags: ['armored', 'mech', 'drop', 'producer', 'hub'], trains: ['f_worker'], hotkey: 'C', sight: 11 }),
  f_supply: b({ name: 'Habitat', faction: 'forge', hp: 400, size: [2, 2], cost: { ore: 100, flux: 0 }, time: 25, provides: 10, tags: ['armored', 'mech'], hotkey: 'S' }),
  f_extract: b({ name: 'Flux Pump', faction: 'forge', hp: 450, size: [2, 2], cost: { ore: 75, flux: 0 }, time: 20, tags: ['armored', 'mech', 'extractor'], hotkey: 'F' }),
  f_barracks: b({ name: 'Barracks', faction: 'forge', hp: 1000, size: [3, 3], cost: { ore: 150, flux: 0 }, time: 45, req: ['f_supply'],
    tags: ['armored', 'mech', 'producer'], trains: ['f_rifle', 'f_gren', 'f_fitter'], hotkey: 'B' }),
  f_armory: b({ name: 'Armory', faction: 'forge', hp: 700, size: [3, 2], cost: { ore: 125, flux: 50 }, time: 40, req: ['f_barracks'],
    tags: ['armored', 'mech'], research: true, hotkey: 'R' }),
  f_foundry: b({ name: 'Foundry', faction: 'forge', hp: 1200, size: [3, 3], cost: { ore: 150, flux: 100 }, time: 50, req: ['f_barracks'],
    tags: ['armored', 'mech', 'producer'], trains: ['f_walker', 'f_outrig', 'f_breaker'], hotkey: 'Y' }),
  f_airstrip: b({ name: 'Airstrip', faction: 'forge', hp: 1100, size: [3, 3], cost: { ore: 150, flux: 100 }, time: 50, req: ['f_foundry'],
    tags: ['armored', 'mech', 'producer'], trains: ['f_hawk'], hotkey: 'A' }),
  f_turret: b({ name: 'Gun Turret', faction: 'forge', hp: 300, size: [2, 2], cost: { ore: 100, flux: 0 }, time: 25, req: ['f_barracks'],
    tags: ['armored', 'mech', 'tower'], hotkey: 'T', sight: 10, weapon: { range: 7, dmg: 12, cd: 0.8, air: true, fx: 'bullet' } }),
  // Deep Tier (docs/ADVANCED.md 4.1): the tier-3 structure. It gates Weapons and Armor III, Fast Fuses and the Breaker
  // (milestone M6) and trains the Dockbarge (M7)
  f_crane: b({ name: 'Crane Hall', faction: 'forge', hp: 1000, size: [3, 3], cost: { ore: 200, flux: 200 }, time: 60, req: ['f_foundry', 'f_armory'],
    tags: ['armored', 'mech', 'producer'], trains: ['f_dock'], hotkey: 'K', deep: 3 }),

  // ---------------- Thornkin ----------------
  t_worker: u({ name: 'Grub', faction: 'thorn', hp: 40, cost: { ore: 50, flux: 0 }, time: 9, speed: 2.9, radius: 0.3, regen: 1,
    tags: ['light', 'bio', 'worker'], hotkey: 'G', sight: 7,
    weapon: { range: 0.2, dmg: 5, cd: 1.5, fx: 'bite' }, builds: ['t_hub', 't_supply', 't_extract', 't_den', 't_pool', 't_pit', 't_spire', 't_spine', 't_taproot'] }),
  t_skitter: u({ name: 'Skitter', faction: 'thorn', hp: 45, armor: 1, cost: { ore: 40, flux: 0 }, time: 12, speed: 4.1, radius: 0.3, regen: 1,
    tags: ['light', 'bio'], hotkey: 'S', weapon: { range: 0.2, dmg: 6, cd: 0.6, fx: 'bite' } }),
  t_spitter: u({ name: 'Spitter', faction: 'thorn', hp: 85, armor: 1, cost: { ore: 75, flux: 25 }, time: 18, speed: 3.0, radius: 0.4, regen: 1, req: ['t_pool'],
    tags: ['light', 'bio'], hotkey: 'P', weapon: { range: 5, dmg: 12, cd: 1.0, air: true, fx: 'spit' } }),
  t_ravager: u({ name: 'Thrasher', faction: 'thorn', hp: 320, armor: 2, cost: { ore: 150, flux: 75 }, supply: 3, time: 32, speed: 3.0, radius: 0.6, regen: 3,
    tags: ['armored', 'bio'], hotkey: 'R', weapon: { range: 0.4, dmg: 20, cd: 1.0, splash: 0.7, up: 2, fx: 'bite' } }),
  t_wasp: u({ name: 'Wasp', faction: 'thorn', hp: 110, cost: { ore: 100, flux: 100 }, supply: 2, time: 26, speed: 4.2, radius: 0.45, air: true, regen: 1,
    tags: ['light', 'bio'], hotkey: 'W', sight: 9, weapon: { range: 3, dmg: 9, cd: 0.8, air: true, fx: 'spit' } }),
  // Deep Tier (4.2, M4): the support caster
  t_grafter: u({ name: 'Grafter', faction: 'thorn', hp: 90, armor: 0, cost: { ore: 75, flux: 75 }, supply: 2, time: 24, speed: 3.0, radius: 0.4, regen: 2,
    sight: 9, tags: ['light', 'bio'], req: ['t_pool'], hotkey: 'G', support: true, deep: 2,
    weapon: { range: 3, dmg: 5, cd: 1.0, fx: 'sap' }, energy: { max: 150, start: 75, every: 1.25 }, abilities: ['rotsap', 'quicken', 'fronds'] }),
  // Deep Tier (4.2, M5): the catcher; its burrs slow whatever they hit (weapon onHit)
  t_burr: u({ name: 'Burrback', faction: 'thorn', hp: 100, armor: 1, cost: { ore: 75, flux: 50 }, supply: 2, time: 22, speed: 3.8, radius: 0.42, regen: 1,
    sight: 9, tags: ['light', 'bio'], req: ['t_pool'], hotkey: 'B', deep: 2,
    weapon: { range: 4.5, dmg: 7, cd: 1.0, air: true, onHit: { status: 'slow', pct: 30, dur: 2 }, fx: 'burr' }, abilities: ['burrs'] }),
  // Deep Tier (4.2, M6): the siege unit; its seed pods land after a flight (3.7) and grow brambles (a zone, 3.9)
  t_sower: u({ name: 'Sower', faction: 'thorn', hp: 260, armor: 1, cost: { ore: 150, flux: 150 }, supply: 4, time: 36, speed: 2.6, radius: 0.6, regen: 3,
    sight: 10, tags: ['armored', 'bio'], req: ['t_taproot'], hotkey: 'S', deep: 3,
    weapon: { range: 9, min: 3, dmg: 15, cd: 5.0, land: 1.0, splash: 0.75, zone: 'bramble', siege: true, up: 2, fx: 'pod' }, abilities: ['pods'] }),
  // Deep Tier (4.2, M7): the pinnacle, a slow walking knot of root and jaw; its tendrils drink what they bite (weapon
  // drain) and it sheds thorns when crowded
  t_rootmaw: u({ name: 'Rootmaw', faction: 'thorn', hp: 1100, armor: 3, cost: { ore: 350, flux: 250 }, supply: 8, time: 70, speed: 2.0, radius: 0.75, regen: 6,
    sight: 9, tags: ['armored', 'bio', 'capital'], req: ['t_taproot'], hotkey: 'M', limit: 2, close: true, deep: 3,
    weapon: { range: 2.5, dmg: 28, cd: 1.0, drain: 30, up: 3, fx: 'tendril' }, abilities: ['shed', 'drain'] }),

  t_hub: b({ name: 'Hive Heart', faction: 'thorn', hp: 1300, size: [4, 4], cost: { ore: 350, flux: 0 }, time: 65, provides: 15, regen: 4,
    tags: ['armored', 'bio', 'drop', 'producer', 'hub'], trains: ['t_worker'], hotkey: 'H', sight: 11 }),
  t_supply: b({ name: 'Brood Nest', faction: 'thorn', hp: 300, size: [2, 2], cost: { ore: 75, flux: 0 }, time: 22, provides: 10, regen: 2,
    tags: ['armored', 'bio'], hotkey: 'N' }),
  t_extract: b({ name: 'Sap Well', faction: 'thorn', hp: 400, size: [2, 2], cost: { ore: 50, flux: 0 }, time: 20, regen: 2,
    tags: ['armored', 'bio', 'extractor'], hotkey: 'E' }),
  t_den: b({ name: 'Spawning Den', faction: 'thorn', hp: 900, size: [3, 3], cost: { ore: 125, flux: 0 }, time: 40, req: ['t_supply'], regen: 3,
    tags: ['armored', 'bio', 'producer'], trains: ['t_skitter', 't_spitter', 't_grafter', 't_burr'], hotkey: 'D' }),
  t_pool: b({ name: 'Mutation Pool', faction: 'thorn', hp: 650, size: [3, 2], cost: { ore: 100, flux: 50 }, time: 40, req: ['t_den'], regen: 3,
    tags: ['armored', 'bio'], research: true, hotkey: 'M' }),
  t_pit: b({ name: 'Bone Pit', faction: 'thorn', hp: 1000, size: [3, 3], cost: { ore: 125, flux: 100 }, time: 45, req: ['t_den'], regen: 3,
    tags: ['armored', 'bio', 'producer'], trains: ['t_ravager', 't_sower', 't_rootmaw'], hotkey: 'B' }),
  t_spire: b({ name: 'Wasp Spire', faction: 'thorn', hp: 900, size: [3, 3], cost: { ore: 125, flux: 150 }, time: 50, req: ['t_pit'], regen: 3,
    tags: ['armored', 'bio', 'producer'], trains: ['t_wasp'], hotkey: 'W' }),
  t_spine: b({ name: 'Thorn Spine', faction: 'thorn', hp: 350, size: [2, 2], cost: { ore: 100, flux: 0 }, time: 25, req: ['t_den'], regen: 3,
    tags: ['armored', 'bio', 'tower'], hotkey: 'T', sight: 10, weapon: { range: 6, dmg: 16, cd: 1.0, air: true, fx: 'spit' } }),
  // Deep Tier (4.2): the tier-3 structure; researches Bark Hide and Deep Roots (M6), and gates the Sower
  t_taproot: b({ name: 'Taproot', faction: 'thorn', hp: 850, size: [3, 3], cost: { ore: 175, flux: 200 }, time: 55, req: ['t_pit', 't_pool'], regen: 3,
    tags: ['armored', 'bio'], research: true, hotkey: 'R', deep: 3 }),

  // ---------------- Lumen Accord ----------------
  l_worker: u({ name: 'Mote', faction: 'lumen', hp: 25, shields: 25, cost: { ore: 50, flux: 0 }, time: 12, speed: 2.9, radius: 0.3,
    tags: ['light', 'energy', 'worker'], hotkey: 'M', sight: 7,
    weapon: { range: 0.2, dmg: 5, cd: 1.5, fx: 'beam' }, builds: ['l_hub', 'l_supply', 'l_extract', 'l_sanctum', 'l_archive', 'l_resonator', 'l_skyloom', 'l_obelisk', 'l_lens'] }),
  l_warden: u({ name: 'Warden', faction: 'lumen', hp: 90, shields: 60, armor: 1, cost: { ore: 100, flux: 0 }, supply: 2, time: 24, speed: 3.0, radius: 0.42,
    tags: ['light', 'energy'], hotkey: 'W', weapon: { range: 1, dmg: 16, cd: 1.2, up: 2, fx: 'beam' } }),
  l_lancer: u({ name: 'Lancer', faction: 'lumen', hp: 80, shields: 80, armor: 1, cost: { ore: 125, flux: 50 }, supply: 2, time: 26, speed: 3.0, radius: 0.42,
    req: ['l_archive'], tags: ['armored', 'energy'], hotkey: 'L', sight: 10, weapon: { range: 7, dmg: 16, cd: 1.2, air: true, bonus: { armored: 8 }, fx: 'beam' } }),
  l_strider: u({ name: 'Strider', faction: 'lumen', hp: 200, shields: 150, armor: 1, cost: { ore: 200, flux: 125 }, supply: 4, time: 40, speed: 2.6, radius: 0.7,
    tags: ['armored', 'energy'], hotkey: 'S', sight: 10, weapon: { range: 6, dmg: 27, cd: 1.4, splash: 0.95, up: 2, fx: 'arc' } }),
  l_glider: u({ name: 'Glider', faction: 'lumen', hp: 120, shields: 90, cost: { ore: 175, flux: 125 }, supply: 3, time: 36, speed: 3.3, radius: 0.55, air: true,
    tags: ['armored', 'energy'], hotkey: 'G', sight: 10, weapon: { range: 6, dmg: 20, cd: 1.6, air: true, bonus: { armored: 6 }, up: 2, fx: 'beam' } }),
  // Deep Tier (4.3, M4): the support caster
  l_cantor: u({ name: 'Cantor', faction: 'lumen', hp: 60, shields: 90, armor: 0, cost: { ore: 75, flux: 75 }, supply: 2, time: 28, speed: 3.0, radius: 0.4,
    sight: 9, tags: ['light', 'energy'], req: ['l_archive'], hotkey: 'C', support: true, deep: 2,
    weapon: { range: 4, dmg: 6, cd: 1.2, fx: 'tone' }, energy: { max: 150, start: 75, every: 1.25 }, abilities: ['shatter', 'refrain', 'pitch'] }),
  // Deep Tier (4.3, M5): the anti-swarm front line; its shot is a ring around itself (weapon nova)
  l_carillon: u({ name: 'Carillon', faction: 'lumen', hp: 200, shields: 150, armor: 1, cost: { ore: 175, flux: 100 }, supply: 3, time: 32, speed: 2.8, radius: 0.55,
    sight: 9, tags: ['armored', 'energy'], hotkey: 'C', close: true, deep: 2,
    weapon: { range: 2.5, nova: 3.0, novaFull: 1.5, dmg: 12, cd: 1.6, bonus: { light: 8 }, fx: 'chime' }, abilities: ['ring'] }),
  // Deep Tier (4.3, M6): the siege walker; folded it walks with a token glint, unfolded (the player's order, never by
  // itself) it focuses a long beam that breaks structures (two forms, 3.10)
  l_helio: u({ name: 'Heliostat', faction: 'lumen', hp: 150, shields: 150, armor: 1, cost: { ore: 225, flux: 175 }, supply: 4, time: 40, speed: 2.4, radius: 0.6,
    sight: 10, tags: ['armored', 'energy'], req: ['l_lens'], hotkey: 'H', deep: 3,
    weapon: { range: 3, dmg: 4, cd: 1.5, fx: 'glint', nobld: true }, abilities: ['mode', 'beam'], mode: { to: 'l_helio_d', time: 3, verb: 'Unfold' } }),
  l_helio_d: u({ name: 'Heliostat (unfolded)', faction: 'lumen', hp: 150, shields: 150, armor: 1, cost: { ore: 225, flux: 175 }, supply: 4, time: 40, speed: 0, radius: 0.6,
    sight: 12, tags: ['armored', 'energy'], req: ['l_lens'], hotkey: 'H', trainable: false, deep: 3, formCode: 2,
    weapon: { range: 11, min: 4, dmg: 24, cd: 3.0, siege: true, bonus: { structure: 66 }, up: 2, fx: 'helio' },
    abilities: ['mode', 'beam'], mode: { to: 'l_helio', time: 2, verb: 'Fold' } }),
  // Deep Tier (4.3, M7): the pinnacle, a floating crystal star; while it holds still its shields take part of the blows
  // meant for its escort (Covering Light), and it flares to sear small creatures around it
  l_lode: u({ name: 'Gloriole', faction: 'lumen', hp: 500, shields: 750, armor: 2, cost: { ore: 400, flux: 350 }, supply: 8, time: 80, speed: 2.0, radius: 1.0, air: true,
    sight: 11, tags: ['armored', 'energy', 'capital'], req: ['l_lens'], hotkey: 'O', limit: 2, deep: 3,
    weapon: { range: 7, dmg: 36, cd: 1.8, air: true, bonus: { armored: 14 }, up: 3, fx: 'beam' }, abilities: ['flare', 'cover'] }),

  l_hub: b({ name: 'Beacon', faction: 'lumen', hp: 1000, shields: 1000, size: [4, 4], cost: { ore: 400, flux: 0 }, time: 70, provides: 15,
    tags: ['armored', 'energy', 'drop', 'producer', 'hub'], trains: ['l_worker'], hotkey: 'B', sight: 11 }),
  l_supply: b({ name: 'Prism', faction: 'lumen', hp: 200, shields: 200, size: [2, 2], cost: { ore: 100, flux: 0 }, time: 22, provides: 10,
    tags: ['armored', 'energy'], hotkey: 'P' }),
  l_extract: b({ name: 'Condenser', faction: 'lumen', hp: 300, shields: 300, size: [2, 2], cost: { ore: 75, flux: 0 }, time: 20,
    tags: ['armored', 'energy', 'extractor'], hotkey: 'C' }),
  l_sanctum: b({ name: 'Sanctum', faction: 'lumen', hp: 550, shields: 500, size: [3, 3], cost: { ore: 150, flux: 0 }, time: 45, req: ['l_supply'],
    tags: ['armored', 'energy', 'producer'], trains: ['l_warden', 'l_lancer', 'l_cantor'], hotkey: 'S' }),
  l_archive: b({ name: 'Archive', faction: 'lumen', hp: 450, shields: 450, size: [3, 2], cost: { ore: 125, flux: 50 }, time: 40, req: ['l_sanctum'],
    tags: ['armored', 'energy'], research: true, hotkey: 'A' }),
  l_resonator: b({ name: 'Resonator', faction: 'lumen', hp: 600, shields: 600, size: [3, 3], cost: { ore: 150, flux: 100 }, time: 50, req: ['l_archive'],
    tags: ['armored', 'energy', 'producer'], trains: ['l_strider', 'l_carillon', 'l_helio'], hotkey: 'R' }),
  l_skyloom: b({ name: 'Skyloom', faction: 'lumen', hp: 600, shields: 600, size: [3, 3], cost: { ore: 150, flux: 150 }, time: 55, req: ['l_archive'],
    tags: ['armored', 'energy', 'producer'], trains: ['l_glider', 'l_lode'], hotkey: 'K' }),
  l_obelisk: b({ name: 'Obelisk', faction: 'lumen', hp: 200, shields: 200, size: [2, 2], cost: { ore: 125, flux: 0 }, time: 30, req: ['l_sanctum'],
    tags: ['armored', 'energy', 'tower'], hotkey: 'O', sight: 10, weapon: { range: 7, dmg: 14, cd: 1.0, air: true, fx: 'beam' } }),
  // Deep Tier (4.3): the tier-3 structure; researches Skysail Facets and Swift Unfolding (M6), and gates the Heliostat
  l_lens: b({ name: 'Lens Garden', faction: 'lumen', hp: 500, shields: 500, size: [3, 3], cost: { ore: 200, flux: 200 }, time: 60, req: ['l_resonator'],
    tags: ['armored', 'energy'], research: true, hotkey: 'L', deep: 3 }),

  // ---------------- campaign objectives (Chapter 2, docs/CHAPTER2.md 7.1, E5) ----------------
  // The Sink Governor: kit-only (in no builds list; only a campaign kit's `pre` places it, game.js preBuild), no
  // weapon, no production, never salvaged. Forge so a Forge seat's kit may place it (your guard in The Last Draw, the
  // Charter Guard's target in Storm the Crown). Last in TYPES, so every other type keeps its place.
  // never built (time 1 is a placeholder); the `objective` tag gives it the capital repair rule: 5 hp/s per Engineer, at
  // most two at once (game.js repair), so one Engineer cannot undo a siege
  x_governor: b({ name: 'Sink Governor', faction: 'forge', hp: 4000, armor: 3, size: [4, 4], cost: { ore: 0, flux: 0 }, time: 1, sight: 8,
    tags: ['armored', 'mech', 'objective'], kitOnly: true, hotkey: '' }),
};
for (const [id, t] of Object.entries(TYPES)) {
  t.id = id;
  // the automatic and passive abilities of a unit type (null: none), so the unit loop pays one check for them
  if (t.kind === 'unit') { const au = t.abilities.filter((a) => ABILITIES[a].kind === 'auto' || ABILITIES[a].kind === 'aura' || ABILITIES[a].trigger); t.auto = au.length ? au : null; }
}

export const RESOURCE = {
  oreAmount: 1500, oreRich: 900, ventAmount: 2000,
  oreCarry: 5, fluxCarry: 4, mineTicks: sec(2.2), pumpTicks: sec(1.6),
};

export const SHIELD_DELAY = sec(7);
export const SHIELD_RATE = 4; // shield points per second (units); buildings twice that. Must divide TPS (20).
export const START_ORE = 50;
/** Salvage (the faction's `salvage` verb): a finished structure is removed after SALVAGE_TIME and refunds
 *  SALVAGE_PCT % of its cost (floor); structures the player did not pay for (`free`) refund nothing. */
export const SALVAGE_TIME = sec(5);
export const SALVAGE_PCT = 50;
/** Rift Pulse (docs/DESIGN.md 2.2.2): a finished main base shows every enemy unit and structure to its team as a
 *  plain dot for `duration` ticks (display only: no vision, no targeting); one cast per `cooldown` ticks per player. */
export const PULSE = { ore: 5000, flux: 0, duration: sec(10), cooldown: sec(30) };
export const START_WORKERS = 8;

/** Commands only the system (seat -1) may issue; the server drops them from clients. */
export const SYSTEM_CMDS = ['ai', 'human', 'spawn', 'grant'];

/** Player colours (blue, red, green, yellow, violet, orange, pink, sky): far apart for normal vision and kept apart by
 *  lightness for red-green colour blindness, clear of the faction accents (test/palette.test.js, src/client/palette.js). */
export const COLORS = ['#364efa', '#d0362a', '#2ee84a', '#f4f070', '#b06cff', '#ea8226', '#ff55c0', '#30b4e8'];

/** Computer levels with their display names, and a computer seat's name: numbered by its row (lobby seat or skirmish
 *  row, from 0), so up to seven computers in one game stay apart in messages and results. */
export const AI_LEVEL_NAMES = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };
export const aiName = (row, level) => `Computer ${row + 1} (${AI_LEVEL_NAMES[level] || level})`;

/** True when the player has finished structures of every type in `req`; an entry '@key' asks for research `key` done
 *  (level 1 or more). */
/** the sight of entity e in tiles, as the fog draws it (src/client/vision.js): its type's with the owner's research
 *  (e.T), and a structure under construction sees at most 4 tiles. The computer's and the governors' "seen" rules
 *  use the same number, so neither casts nor reacts beyond what a player in that seat would see. */
export function sightOf(e) {
  const T = e.T || TYPES[e.t];
  return T.kind === 'building' && !e.done && T.sight > 4 ? 4 : T.sight | 0;
}

export function hasTech(game, seat, req) {
  if (!req || req.length === 0) return true;
  const pl = game.players[seat];
  const have = pl.have;
  return req.every((r) => (r[0] === '@' ? (pl.up[r.slice(1)] || 0) > 0 : (have[r] || 0) > 0));
}

/** the name of a requirement entry: a structure type, or '@key' research */
export function reqName(r) {
  if (r[0] !== '@') return TYPES[r] ? TYPES[r].name : r;
  const U = Object.values(UPGRADES).find((x) => x.key === r.slice(1));
  return U ? U.name : r;
}

/** Producer structures for a unit type in a faction. */
export function producersOf(typeId) {
  return Object.values(TYPES).filter((t) => t.trains && t.trains.includes(typeId)).map((t) => t.id);
}
