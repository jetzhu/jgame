// Chapter 2, "The Deep Draw": the star map and battle tables (docs/CHAPTER2.md 4, 5, 7). Plain data only: no DOM, no
// randomness, no player text beyond names (story.js has the rest). ch2/setup.js turns these tables into battles and
// ch2/rules.js moves the state across them. Chapter 1's tables (../map.js) are imported where Chapter 2 reuses them
// unchanged (Command, difficulty levels) and never changed.
// Powers: 'P' you (the 3rd Drill Corps, Forge), 'T' the deep broods (Thornkin), 'L' the First Facet (Lumen), 'B' the
// Charter Guard (the Board's army, Forge with a gold trim), 'I' Plumb Station before its relief (Mott).
import { COMMANDS as C1_COMMANDS, DIFFICULTY as C1_DIFFICULTY, LEVELS, DEFAULT_LEVEL, levelOf, lowerLevel } from '../map.js';

export { LEVELS, DEFAULT_LEVEL, levelOf, lowerLevel };

/** Faction of each power's commander in battle. */
export const POWER_FACTION = { P: 'forge', T: 'thorn', L: 'lumen', B: 'forge', I: 'forge' };
/** Each power's capital: the source of its supply. Plumb Station ('I') has none: it is besieged, never supplied. */
export const CAPITALS = { P: 'landing', T: 'amberdeep', L: 'firstlight', B: 'charter' };
export const POWERS = ['P', 'T', 'L', 'B'];

// ---------------------------------------------------------------- systems (4.3)
// The order of SYSTEM_IDS breaks every tie in the rules (the # column of 4.3).
//   x, y     star-map position in Chapter 1's 0..100 box
//   links    neighbours by normal lanes (root lanes are ROOT_LANES, open only under their rule)
//   owner    owner at the start; map: battle map (src/sim/maps.js; 'crown' is campaign-only, C5)
//   site     id into SITES; bank, F (fort level 0..4), cmd (Command index), doc (doctrine id)
export const SYSTEM_IDS = ['landing', 'cullet', 'plumb', 'quill', 'hush', 'gall', 'chalk', 'ladder', 'fathom', 'mirror', 'spindle', 'shardmere', 'amberdeep', 'firstlight', 'charter', 'crown'];

export const SYSTEMS = {
  landing: { name: 'Deepbriar Landing', short: 'Landing', region: null, x: 6, y: 50, links: ['cullet', 'plumb'], owner: 'P', map: 'kettle', site: 'mooring', bank: 0, F: 0, cmd: 0, doc: 'garrison' },
  cullet: { name: 'Cullet Pit', short: 'Cullet', region: 'rootlands', x: 20, y: 32, links: ['landing', 'quill', 'gall'], owner: 'T', map: 'drift', site: 'amber', bank: 200, F: 0, cmd: 0, doc: 'garrison' },
  plumb: { name: 'Plumb Station', short: 'Plumb', region: null, x: 20, y: 68, links: ['landing', 'chalk', 'hush'], owner: 'I', map: 'yard', site: 'mast', bank: 350, F: 0, cmd: 0, doc: 'siege' },
  quill: { name: 'Quillfen', short: 'Quill', region: 'rootlands', x: 30, y: 12, links: ['cullet', 'spindle'], owner: 'T', map: 'duel', site: 'radar', bank: 300, F: 1, cmd: 0, doc: 'garrison' },
  hush: { name: 'Hushwater', short: 'Hush', region: 'glasswaste', x: 32, y: 86, links: ['plumb', 'shardmere'], owner: 'L', map: 'ford', site: 'springs', bank: 300, F: 1, cmd: 1, doc: 'choir' },
  gall: { name: 'Gall Barrow', short: 'Gall', region: 'line', x: 40, y: 34, links: ['cullet', 'ladder', 'chalk', 'crown'], owner: 'T', map: 'crossing', site: 'relay', bank: 500, F: 3, cmd: 1, doc: 'fortress' },
  chalk: { name: 'Chalk Sound', short: 'Chalk', region: 'line', x: 42, y: 66, links: ['plumb', 'gall', 'mirror', 'crown'], owner: 'L', map: 'verge', site: 'relay', bank: 500, F: 2, cmd: 1, doc: 'choir' },
  ladder: { name: 'Brine Ladder', short: 'Ladder', region: 'line', x: 60, y: 24, links: ['gall', 'spindle', 'fathom', 'crown'], owner: 'B', map: 'rim', site: 'relay', bank: 600, F: 2, cmd: 1, doc: 'audit' },
  fathom: { name: 'Fathom Weir', short: 'Fathom', region: 'line', x: 76, y: 40, links: ['ladder', 'amberdeep', 'charter', 'crown'], owner: 'T', map: 'sluice', site: 'relay', bank: 750, F: 3, cmd: 2, doc: 'warren' },
  mirror: { name: 'Mirror Flats', short: 'Mirror', region: 'line', x: 66, y: 68, links: ['chalk', 'shardmere', 'firstlight', 'crown'], owner: 'L', map: 'folds', site: 'relay', bank: 700, F: 2, cmd: 2, doc: 'choir' },
  spindle: { name: 'Spindlewood', short: 'Spindle', region: 'rootlands', x: 62, y: 8, links: ['quill', 'ladder', 'amberdeep'], owner: 'T', map: 'throat', site: 'brood', bank: 450, F: 1, cmd: 1, doc: 'garrison' },
  shardmere: { name: 'Shardmere', short: 'Shard', region: 'glasswaste', x: 60, y: 90, links: ['hush', 'mirror', 'firstlight'], owner: 'L', map: 'winds', site: 'shards', bank: 550, F: 2, cmd: 1, doc: 'choir' },
  amberdeep: { name: 'Amberdeep', short: 'Amber', region: 'rootlands', x: 86, y: 14, links: ['spindle', 'fathom'], owner: 'T', map: 'floes', site: 'nursery', bank: 900, F: 4, cmd: 3, doc: 'garrison' },
  firstlight: { name: 'Oldlight', short: 'Oldlight', region: 'glasswaste', x: 86, y: 80, links: ['shardmere', 'mirror', 'charter'], owner: 'L', map: 'meres', site: 'seat', bank: 900, F: 3, cmd: 2, doc: 'choir' },
  charter: { name: 'Charter Slips', short: 'Slips', region: 'gilt', x: 94, y: 50, links: ['fathom', 'firstlight', 'crown'], owner: 'B', map: 'saltire', site: 'drydock', bank: 1000, F: 4, cmd: 2, doc: 'audit' },
  crown: { name: 'The Blind Crown', short: 'Crown', region: 'hub', x: 56, y: 50, links: ['gall', 'chalk', 'ladder', 'mirror', 'fathom', 'charter'], owner: 'B', map: 'crown', site: 'sink', bank: 1200, F: 4, cmd: 3, doc: 'fortress' },
};

/**
 * The battle map a system's battles are played on. Until C5 the Crown used Four Winds as a stand-in; since C5 it has its
 * own map, `crown` (campaign-only: src/sim/maps.js leaves it out of the skirmish and online lists), so no map is used
 * twice (4.3). Shardmere keeps Four Winds, the map 4.3 names for it.
 */
export const mapOf = (id) => SYSTEMS[id].map;

/** The 26 lanes of 4.3 (SYSTEMS[id].links is the same graph). */
export const LANES = [
  ['cullet', 'landing'], ['plumb', 'landing'], ['quill', 'cullet'], ['gall', 'cullet'], ['chalk', 'plumb'], ['hush', 'plumb'],
  ['quill', 'spindle'], ['hush', 'shardmere'], ['gall', 'ladder'], ['gall', 'chalk'], ['gall', 'crown'], ['chalk', 'mirror'],
  ['chalk', 'crown'], ['ladder', 'spindle'], ['ladder', 'fathom'], ['ladder', 'crown'], ['fathom', 'amberdeep'], ['fathom', 'charter'],
  ['fathom', 'crown'], ['mirror', 'shardmere'], ['mirror', 'firstlight'], ['mirror', 'crown'], ['spindle', 'amberdeep'],
  ['shardmere', 'firstlight'], ['firstlight', 'charter'], ['charter', 'crown'],
];
/** The two root lanes (amber, dotted): open under the Root Compact; Cullet-Fathom also while you hold Fathom Weir dark. */
export const ROOT_LANES = [['cullet', 'fathom'], ['quill', 'amberdeep']];

/** Neighbours by normal lanes, in SYSTEM_IDS order. */
export const NEIGHBOURS = Object.fromEntries(SYSTEM_IDS.map((id) => [id, SYSTEM_IDS.filter((o) => SYSTEMS[id].links.includes(o))]));

/** The Sounding Line: the five relays with their lamp badges (R1-R5), in SYSTEM_IDS order. */
export const LINE = ['gall', 'chalk', 'ladder', 'fathom', 'mirror'];
export const RELAY_BADGE = { gall: 'R1', ladder: 'R2', fathom: 'R3', mirror: 'R4', chalk: 'R5' };
export const REGIONS = { rootlands: 'Rootlands', glasswaste: 'Glasswaste', gilt: 'Gilt Marches', line: 'Sounding Line', hub: 'Hub' };

/**
 * Each relay's own effect (5.2), lit or dark. Keys read by rules.js and setup.js:
 *   towers   +n Gun Turrets in every forward base the relay supports        beacons  Recon is never grounded over Board space
 *   recon    Recon reaches n lanes farther                                   reserve  +n Reserve, once (when lit)
 *   barrage  Board barrage strength +n                                       breaker  n Breakers on loan in every battle it supports
 *   lattice  Lattice strike strength +n                                      rootlane the root lane Cullet-Fathom opens
 *   burl     Burl's trust +n (a trust change: never after a claw-back)
 */
export const RELAY_FX = {
  gall: { lit: { towers: 1 }, dark: { burl: 1 } },
  chalk: { lit: { beacons: true }, dark: { recon: 1 } },
  ladder: { lit: { reserve: 1 }, dark: { barrage: -1 } },
  fathom: { lit: { breaker: 1 }, dark: { rootlane: true, burl: 1 } },
  mirror: { lit: { reserve: 1 }, dark: { lattice: -1 } },
};

// ---------------------------------------------------------------- sites (4.3)
/** What each system gives while you hold it in supply. The card's reward line is story.js SITE_TEXT[site]. */
export const SITES = {
  // Landing: Patience repairs +25 % more while she stays at the mooring (a Stand-by turn: 25 + 25 = 50 %, 5.6); +100
  // flux in every battle (not after The Closing)
  mooring: { patienceRepair: 25, flux: 100 },
  amber: { cores: 1 }, // Cullet Pit: +1 Deep core, once (the Root Compact's price gives it back)
  mast: { intel: true }, // Plumb Station: exact strength everywhere while Mott keeps the Ledger
  radar: { recon: 1 }, // Quillfen: Recon reaches 3 lanes
  springs: { flux: 150 }, // Hushwater
  relay: {}, // the relays (RELAY_FX)
  brood: {}, // Spindlewood: the Hungry Walk
  shards: { flux: 200 }, // Shardmere
  nursery: {}, // Amberdeep: taking it ends Thornkin strikes and the Root Compact
  seat: {}, // Oldlight: taking it ends Lattice strikes and the Facet Compact
  drydock: {}, // Charter Slips: cuts off the Crown; the Board's files (proof +1, Mutiny only)
  sink: {}, // the Blind Crown
};

/**
 * Start slots per battle map (4.3 "start table"): you, the enemy, a second enemy seat (The Last Draw) and the allies
 * in order. 2-start maps take no ally. On 4-start maps the enemy sits opposite and the allies beside you.
 * START_TABLE is the rule by start count; MAP_STARTS the 8-start maps' tables, chosen once by hand (C5) from each map's
 * shape (starts clockwise, i + 4 opposite i): the first ally is your pair (seats 2i, 2i + 1 share a corner, fold, island
 * or plateau) or, on the maps without pairs (floes, wardstone), the start nearest you by ground; the enemy is the
 * opposite start and the second enemy beside it, so the two sides face each other.
 * Pinned by test/campaign2-setup.test.js (with the ground distances).
 */
export const START_TABLE = {
  4: { you: 0, enemy: 2, enemy2: 3, allies: [1, 3] },
  8: { you: 0, enemy: 4, enemy2: 5, allies: [1, 7] },
  2: { you: 0, enemy: 1, enemy2: null, allies: [] },
};
export const MAP_STARTS = {
  sluice: { you: 0, enemy: 4, enemy2: 5, allies: [1, 7] }, // Fathom Weir: 1 shares your canal corner
  folds: { you: 0, enemy: 4, enemy2: 5, allies: [1, 7] }, // Mirror Flats: a pairs map, 1 is your fold partner
  floes: { you: 0, enemy: 4, enemy2: 3, allies: [7, 1] }, // Amberdeep: free-for-all plates, 7 is nearest by ground
  meres: { you: 0, enemy: 4, enemy2: 5, allies: [1, 7] }, // Oldlight: 1 shares your island base
  saltire: { you: 0, enemy: 4, enemy2: 5, allies: [1, 7] }, // Charter Slips: a pairs map, 1 shares your plateau
  wardstone: { you: 0, enemy: 4, enemy2: 3, allies: [7, 1] }, // the Crown's old fallback: 7 shares your corner pocket
};
/** The start table of a battle map (MAP_STARTS, else the rule for its number of starts). */
export const startTable = (mapId, starts) => MAP_STARTS[mapId] || START_TABLE[starts] || START_TABLE[2];

// ---------------------------------------------------------------- your kit (5.1-5.6)
export const KIT = {
  baseOre: 300, // ore = baseOre + perSupport * support (+ Reserve); higher than Chapter 1 (Deep Tier units cost more)
  perSupport: 200,
  maxSupport: 3,
  workers: 8,
  battery: 150, // flux per lit relay of yours that supports the battle (5.2 "relay battery")
  crews: 2, // Field Crews: Engineers in every battle
  pair: 2, // a newly bought unit arrives with this many pre-placed (5.3)
  loans: { jackrigs: [['f_outrig', 2]], breakers: [['f_breaker', 2]] }, // a teaching battle's pair on loan (5.3)
  reserve: { ore: 300, units: [['f_rifle', 4], ['f_gren', 2]] }, // a committed Reserve, and the relief kit
  forward: [[], [], ['f_supply', 'f_barracks', 'f_turret'], ['f_supply', 'f_barracks', 'f_turret', 'f_barracks', 'f_turret']],
  garrison: {
    pre: [['f_supply'], ['f_barracks', 'f_turret', 'f_turret'], ['f_armory', 'f_turret', 'f_turret'], ['f_foundry']],
    units: [[], [], [['f_rifle', 4]], [['f_walker', 2]]],
  },
  // The Proving (7.2 row 0): a Classic base, 2 Walkers, and the Fitters the Proving grants
  proving: { pre: ['f_supply', 'f_barracks', 'f_armory'], units: [['f_fitter', 2], ['f_walker', 2]] },
  // Patience's refits (5.6), each a kit lever. Deep magazine: the Dockbarge has no energy (Broadside is a cooldown
  // power since M7), so the magazine is flux for her escort instead (CHAPTER2.md 11.6, C2 note).
  refits: { crane: { workers: 2 }, flak: { units: [['f_outrig', 2]] }, magazine: { flux: 200 } },
  supplyHeadroom: 6,
  patienceDock: 2, // turns in dock after Patience is destroyed (5.6; rules.js RULES.patience.dock)
};

/** The Workshop (5.3). cost: cores; from: 'turn:n' | 'act:n' | 'patience'; needs: item ids. Effects in setup.js. */
export const WORKSHOP = {
  fitters: { cost: 0, granted: true, roster: ['f_fitter'], tag: 'casters' },
  jackrigs: { cost: 1, from: { turn: 2 }, roster: ['f_outrig'], tag: 'deploy' },
  weapons: { cost: [1, 1, 2], from: { turn: 3 }, up: 'w' }, // levels I, II, III (III needs the Crane Hall and Act III)
  armor: { cost: [1, 1, 2], from: { turn: 3 }, up: 'a' },
  crane: { cost: 2, from: { act: 2 }, roster: ['f_crane', 'f_breaker'], tag: 'siege' },
  crews: { cost: 1, from: { act: 2 } },
  barrels: { cost: 1, from: { turn: 3 }, res: 'f_barrels' }, // Long Barrels (Riflemen: always fielded)
  anchors: { cost: 1, from: { turn: 2 }, needs: ['jackrigs'], res: 'f_anchor' },
  fuses: { cost: 1, from: { act: 2 }, needs: ['crane'], res: 'f_fuses' },
  burners: { cost: 1, from: { act: 2 }, res: 'f_burner' }, // Afterburners (Hawks: always fielded)
  slips: { cost: 2, from: { patience: true }, needs: ['crane'], roster: ['f_dock'] },
  forward: { cost: 2, from: { act: 3 }, needs: ['crane'] },
};
export const WORKSHOP_IDS = Object.keys(WORKSHOP);
/** which unit a Workshop item's roster grant teaches (6.1) and the tag that marks it seen */
export const OWN_TAGS = { f_fitter: 'casters', f_outrig: 'deploy', f_breaker: 'siege' };

// ---------------------------------------------------------------- difficulty (8.1)
/**
 * Chapter 1's three levels (CAM 4.18) with Chapter 2's rows of 8.1, and C7's measured changes (BALANCE.md 25):
 * Standard's computers play slower and lighter than Chapter 1's (Easy's pace, a 30 % cut, first attack not before
 * 5:00): with Chapter 1's Standard the casual stand-in lost almost every Act II battle (pass 1); on Hard, Elite plays as
 * the Hard computer (`hardFrom`: the lowest Command that does; Chapter 1 has only Apex). Easy cuts 40 % (Chapter 1's
 * 25 % was less than Standard's 30 after C7, C7 review).
 */
export const DIFFICULTY = {
  easy: { ...C1_DIFFICULTY.easy, cut: 40, draw: 'ore', pinnHp: 60, noAutoCast: true, patienceFull: true, patienceFavour: false, surviveCut: 25, script: true },
  standard: {
    ...C1_DIFFICULTY.standard, cut: 30, firstMin: 6000, tune: { ...C1_DIFFICULTY.standard.tune, period: 40, prodUp: 55 },
    draw: 'half', pinnHp: 0, noAutoCast: false, patienceFull: false, patienceFavour: true, surviveCut: 0, script: false,
  },
  hard: { ...C1_DIFFICULTY.hard, hardFrom: 2, draw: 'all', pinnHp: 0, noAutoCast: false, patienceFull: false, patienceFavour: true, surviveCut: 0, script: false },
};
/**
 * The computer's Deep Tier ceiling by level and act (8.1): tier 2 (casters and the tier-2.5 units) before Act II and
 * 3 from it; Standard casts once at a time. Easy is always Classic (ADV decision 12).
 */
export const AI_DEEP = {
  easy: null,
  standard: { tier: [2, 2, 3, 3], casts: 1 },
  hard: { tier: [2, 2, 3, 3] },
};

// ---------------------------------------------------------------- the enemy's kit (4.3, 5.10, 5.11)
export const FORT_NAMES = ['Outpost', 'Camp', 'Stronghold', 'Fortress', 'Citadel'];

/** Fort levels, cumulative (Chapter 1's rows, the Deep rows of 5.11, and the Charter Guard's forts). */
export const FORT = {
  thorn: {
    pre: [[], ['t_supply', 't_den', 't_spine'], ['t_pool', 't_extract', 't_spine'], ['t_supply', 't_spine', 't_spine'], ['t_pit', 't_taproot']],
    units: [[], [['t_skitter', 4]], [['t_spitter', 2]], [['t_skitter', 4], ['t_spitter', 2]], []],
  },
  lumen: {
    pre: [[], ['l_supply', 'l_sanctum', 'l_obelisk'], ['l_archive', 'l_extract', 'l_obelisk'], ['l_supply', 'l_obelisk', 'l_obelisk', 'l_resonator'], ['l_lens', 'l_skyloom']],
    units: [[], [['l_warden', 2]], [['l_lancer', 1]], [['l_warden', 2], ['l_lancer', 1]], []],
  },
  forge: {
    pre: [[], ['f_supply', 'f_barracks', 'f_turret', 'f_turret'], ['f_armory', 'f_foundry', 'f_turret', 'f_turret'], ['f_crane', 'f_turret', 'f_turret'], ['f_airstrip', 'f_turret', 'f_turret']],
    units: [[], [['f_rifle', 4]], [['f_walker', 2]], [['f_outrig', 2]], []],
  },
};

/** Command: Chapter 1's table (Scattered, Organised, Elite, Apex). */
export const COMMANDS = C1_COMMANDS;

/**
 * Doctrines: Chapter 1's (CAM 4.7) and the three of 5.11. Keys as in Chapter 1; `deep` adds pre-placed units
 * ([type, n, where]: where = tiles from the enemy hub towards the map centre, for E7 `at`), `drawUnits` per Draw step.
 */
export const DOCTRINES = {
  garrison: { tune: null },
  fortress: { towers: 2, tune: { first: 9600 } },
  rush: { maxTowers: 1, unitMul: [3, 2], tune: { first: 4200, need: 500 } },
  siege: { tune: { first: 5400, need: 500 } },
  enclave: { tune: { first: 8400 }, up: { w: 1, a: 0 } },
  audit: { towers: 1, tune: { first: 7200 }, draw: [[1, [['f_outrig', 1]]], [2, [['f_breaker', 1]]]] },
  warren: { tune: { first: 9600 }, deep: [['t_burr', 2, 4], ['t_sower', 2, 4]] },
  choir: { tune: { first: 8400 }, up: { w: 1, a: 0 }, deep: [['l_cantor', 2, 0]] },
};

/**
 * The battle of each system (7.2), beyond its fort and doctrine. Every Deep unit listed here is "pre-placed" (on every
 * level; Easy's casters cast by script, 6.5).
 *   goal      'wipe' (default) | 'destroy'; targets: pre entries [type, n] tagged 'target' (they replace the same
 *             structures of the fort, if any) and units [type, n, where]; hubTarget: the enemy's start hub is a target
 *   pre       extra structures; units: extra Classic units; deep: extra Deep units [type, n, where, opts]
 *   tune      aiTune for the enemy; loan: KIT.loans key lent when the unit is not bought; lesson: the set piece (6.3)
 *   ally      an allied seat (ALLIES key); script: scripted system commands [tick, cmd, every] (E8)
 *   pinn      the enemy roster allows its pinnacle: 'hard' (Hard only) | true
 */
export const BATTLES = {
  cullet: { goal: 'destroy', targets: { pre: [['t_supply', 1]] }, lesson: 'destroy' },
  quill: { pre: ['t_pit', 't_spire'], units: [['t_wasp', 4]], tune: { first: 3600 }, loan: 'jackrigs', lesson: 'deploy' },
  plumb: { deep: [['t_grafter', 2, 6]], ally: 'mott', lesson: 'rotted' },
  hush: { lesson: 'seared' },
  gall: { goal: 'destroy', hubTarget: true, targets: { pre: [['t_supply', 1]] }, pre: ['t_pool'], loan: 'breakers', lesson: 'siege' },
  chalk: { goal: 'destroy', targets: { pre: [['l_supply', 1], ['l_sanctum', 1]] }, pre: ['l_resonator', 'l_lens'], deep: [['l_helio', 1, 11, { tag: 'helio' }]], script: [[6000, { t: 'mode', tag: 'helio', mode: 'deploy' }]], lesson: 'unfold' },
  fathom: { pre: ['t_pit', 't_taproot'] },
  mirror: { goal: 'destroy', targets: { pre: [['l_lens', 2]] }, pre: [], deep: [['l_carillon', 2, 5]], lesson: 'bells' },
  spindle: { walk: true },
  shardmere: { pre: ['l_resonator', 'l_lens'], deep: [['l_helio', 2, 10], ['l_carillon', 2, 6]] },
  ladder: { goal: 'destroy', targets: { pre: [['f_supply', 2]] }, deep: [['f_fitter', 2, 5], ['f_outrig', 2, 6], ['f_breaker', 1, 6]] },
  amberdeep: { goal: 'destroy', targets: { units: [['t_rootmaw', 1, 3]] }, deep: [['t_sower', 2, 5], ['t_grafter', 2, 6]], pinn: 'hard', lesson: 'drain' },
  firstlight: { goal: 'destroy', targets: { units: [['l_lode', 1, 3]] }, pre: ['l_lens'], deep: [['l_helio', 2, 10]], lesson: 'cover' },
  charter: { goal: 'destroy', targets: { pre: [['f_crane', 2]] }, deep: [['f_dock', 1, 4, { hp: 60 }], ['f_breaker', 2, 5], ['f_outrig', 2, 5]], pinn: true },
  // The Hungry Walk (Spindlewood, 7.2 row 9): the Charter Guard's purge, Forge Organised, against Burl's brood. escort:
  // your squad already at the brood, escortAt tiles from the brood's start towards the centre, free to fight (C7 review:
  // the brood is 100 tiles from your base and the purge reached it before any army could; held, the squad died in place)
  walk: { F: 1, cmd: 1, doc: 'garrison', bank: 450, deep: [['f_breaker', 2, 6], ['f_fitter', 2, 6]], ally: 'brood', lesson: 'shells', escort: [['f_rifle', 8], ['f_walker', 4], ['f_gren', 4]], escortAt: 7 },
  // The Beacon (Quillfen when Wren Hold fell, 7.2 row 2b): Strand's Habitat to guard, 4 Skitters at its walls
  // (tiles from your start towards the centre: the Habitat guardAt, Strand's Riflemen strandAt, the Skitters unitsAt)
  beacon: { guardPre: [['f_supply', 1]], guardAt: 18, units: [['t_skitter', 4]], unitsAt: 23, strand: [['f_rifle', 6]], strandAt: 17, lesson: 'deploy' },
  // The finales (7.2 rows 15a and 15b) are assembled in setup.js from these numbers; in both the Governor stands on the
  // Sink, the middle of the `crown` map (setup.js sinkStruct, C5)
  // the seats' first attacks are TUNE2.hold's, per level and power (C7, BALANCE.md 25; C5 had one 9:00 for both)
  hold: { sec: 840, seat: { bank: 500, perFeeder: 300, cmd: 2 }, feeders: { thorn: [['t_skitter', 4], ['t_spitter', 2]], lumen: [['l_warden', 2], ['l_lancer', 1]] }, deep: { thorn: [['t_grafter', 2, 6], ['t_sower', 1, 6]], lumen: [['l_cantor', 2, 6], ['l_carillon', 1, 6]] } },
  // Storm the Crown (7.2 row 15b): Dockbarges (1, +1 while Charter Slips is not yours), +1 Breaker per lit relay the
  // Board still holds, Jackrigs, Fitters
  storm: { deep: [['f_dock', 1, 4], ['f_outrig', 2, 5], ['f_fitter', 2, 5]], perLit: [['f_breaker', 1, 5]], uncut: [['f_dock', 1, 4]] },
};

/**
 * The tuning levers per battle and level (8.3 item 4, set with campaignsim2 in C7; BALANCE.md 25): keyed by system id,
 * or by battle kind for the battles that are not a system's own (walk, beacon, defend, hold, storm).
 *   bank   percent of the enemy bank (a landing camp's ore; The Last Draw's seat banks)
 *   first  the enemy computer's first attack in ticks (one number, or per power for The Last Draw's two seats);
 *          Easy's floor (DIFFICULTY.easy.firstMin, 7:00) still applies
 *   ai     computer tune keys (ai.js AI_TUNE_KEYS) for the enemy seats, after the level's own (an economy cap such as
 *          maxWorkers or prodUp: The Last Draw's seats trained so much from mining that their bank hardly mattered)
 *   cut, towerCut  the level's difficulty cut for this battle (DIFFICULTY: percent of the ore, flux and plain unit
 *          counts, percent of the towers; tagged and placed entries are never cut)
 *   units  standing units added to each enemy seat's kit, [type, n] (the card's "Garrison"; Storm holds them at the
 *          Sink with the rest of the Guard's standing units)
 *   marks  bands added to the card's threat formula for every kit (C8 review; setup.js threat): for a lever the
 *          strength formula cannot see (ai.prodUp), measured with `campaignsim2 odds`; never sent to the sim
 */
export const TUNE2 = {
  quill: { hard: { first: 7800 } },
  hush: { standard: { bank: 35 }, hard: { bank: 65 } },
  // Chalk Sound at support 1 on Standard (C8, BALANCE.md 27): the computer's production share 31 % (`tune --support 1
  // --lever ai.prodUp`: 0 of 6 to 3.0; bank 20-40 and the Heliostat left it at 0). The strength formula cannot see
  // prodUp, so `marks: -2` moves every kit's card by the two bands measured (C8 review: an override on one kit made a
  // stronger kit read harder)
  chalk: { standard: { bank: 40, s: { 1: { ai: { prodUp: 31 }, marks: -2 } } }, hard: { bank: 40 } },
  fathom: { easy: { bank: 65 }, standard: { bank: 65, cut: 75 } },
  mirror: { easy: { bank: 65, cut: 65 }, standard: { bank: 50, cut: 60 }, hard: { bank: 50, first: 15000 } },
  shardmere: { standard: { bank: 50 }, hard: { bank: 150 } },
  amberdeep: { easy: { cut: 60 }, standard: { bank: 45 }, hard: { bank: 65 } },
  firstlight: { easy: { bank: 40, cut: 60 }, standard: { bank: 50 }, hard: { bank: 135 } },
  charter: { easy: { bank: 65, cut: 60 }, standard: { bank: 30 } },
  // the defences: one cut on every level, so a strike camp is never weaker on a higher level (C7 review: Hard's 80 against
  // Easy's 25 made Easy's camps the largest); Hard's strength-3 strike lands at 8:00 (s.S3: a defence's entry per strike
  // strength), as the full stand-in lost every game to it at 3:00
  defend: { easy: { bank: 65, cut: 80 }, standard: { bank: 65, cut: 80 }, hard: { bank: 65, cut: 80, s: { S3: { first: 9600 } } } },
  // the Hungry Walk: the purge's computer builds from one army structure at part pace, so your squad at the brood
  // (BATTLES.walk.escort) and the brood hold its first wave while you march (C7 review)
  walk: { standard: { ai: { maxProd: 1, prodUp: 40 } }, hard: { ai: { maxProd: 1, prodUp: 60 } } },
  // The Last Draw: the broods probe four minutes before the Facet's wave (T, L), and the seats' mining is capped (their
  // banks hardly mattered: they trained from what they mined)
  hold: {
    // Easy keeps the broods at 7:00 and the Facet at 9:00: later waves let the Charter Guard ally hold alone (a passive
    // commander won), and a weaker Guard lost the casual stand-in nearly every game (BALANCE.md 26)
    easy: { first: { T: 8400, L: 10800 }, ai: { prodUp: 45, maxWorkers: 10 } },
    standard: { first: { T: 7200, L: 12000 }, ai: { maxWorkers: 10, prodUp: 45 }, s: { 1: { first: { T: 7800, L: 12600 } } } },
    // Hard by doors (C7 review: one cliff for every door count): with two or three doors the broods come at 7:00 and the
    // Facet at 11:00, with one at 3:00 and 7:00
    hard: { first: { T: 3600, L: 8400 }, ai: { prodUp: 60, maxWorkers: 10 }, s: { 2: { first: { T: 8400, L: 13200 }, ai: { prodUp: 80 } }, 3: { first: { T: 8400, L: 13200 }, ai: { prodUp: 70 } } } },
  },
  // Storm the Crown: a larger garrison held at the Sink (the Guard's own army gathers at its corner, 50 tiles away); the
  // allies (militia, the Compacts' hosts, the Detachment) attack from 12:00 with one army structure at a quarter's pace,
  // so they support your storm and never win it alone (C7 review)
  storm: {
    // Easy: the Guard's first attack waits until 16:30, so the allies wait until 20:00 (a passive commander must not win)
    easy: { first: 19800, ally: { ai: { first: 24000, maxProd: 1, prodUp: 25, maxWorkers: 10 } } },
    // the Guard's bank by the doors you hold (C7 review: the doors changed only your side, so they barely moved Storm)
    standard: { bank: 150, units: [['f_rifle', 8], ['f_walker', 2], ['f_outrig', 2]], ally: { ai: { first: 14400, maxProd: 1, prodUp: 25, maxWorkers: 10 } }, s: { 1: { bank: 300 }, 2: { bank: 295 } } },
    hard: { bank: 200, units: [['f_rifle', 12], ['f_walker', 4], ['f_outrig', 4]], ally: { ai: { first: 14400, maxProd: 1, prodUp: 25, maxWorkers: 10 } }, s: { 1: { bank: 350 }, 2: { bank: 275 }, 3: { bank: 225 } } },
  },
};

/**
 * Allied seats (5.4, 5.5, 5.8, 7.2). level: computer level; units/pre: the seat kit; roster: its Deep Tier list; tune:
 * its computer's tune keys (TUNE2's `ally` adds a battle's own). Allies support, they do not carry (C7 review: a
 * commander who gave no orders won both finales and several battles through them): one army structure at a part-time
 * pace (maxProd 1, prodUp 40), and Mott holds his station without attacking (the relief is yours).
 */
export const ALLIES = {
  mott: { faction: 'forge', level: 'easy', pre: ['f_supply', 'f_barracks', 'f_turret', 'f_turret'], units: [['f_rifle', 4, 'hold']], keep: true, tune: { first: 42000 } },
  detachment: { faction: 'forge', level: 'normal', pre: ['f_supply', 'f_barracks', 'f_armory'], units: [['f_rifle', 6], ['f_fitter', 2]], roster: ['f_fitter'], tune: { tier: 2, maxProd: 1, prodUp: 40 } },
  militia: { faction: 'forge', level: 'normal', pre: ['f_supply', 'f_barracks'], units: [['f_rifle', 6], ['f_fitter', 2]], roster: ['f_fitter'], tune: { tier: 2, maxProd: 1, prodUp: 40 } },
  burl: { faction: 'thorn', level: 'normal', pre: ['t_supply', 't_den'], units: [['t_skitter', 6], ['t_grafter', 2]], roster: ['t_grafter', 't_burr'], tune: { first: 8400, tier: 2, maxProd: 1, prodUp: 40 } },
  orune: { faction: 'lumen', level: 'normal', pre: ['l_supply', 'l_sanctum'], units: [['l_cantor', 2], ['l_carillon', 2]], roster: ['l_cantor', 'l_carillon'], tune: { first: 8400, tier: 2, maxProd: 1, prodUp: 40 }, finale: [['l_lode', 1]] },
  guard: { faction: 'forge', level: 'normal', pre: ['f_supply', 'f_barracks', 'f_armory', 'f_foundry'], units: [['f_rifle', 6], ['f_dock', 1]], roster: ['f_fitter', 'f_outrig', 'f_crane', 'f_breaker'] },
  brood: { faction: 'thorn', level: 'easy', pre: ['t_supply', 't_den', 't_spine'], units: [['t_skitter', 6, 'hold']], guardHub: true },
};

export const ENEMY = {
  maxFed: 3,
  fed: { thorn: [['t_skitter', 2]], lumen: [['l_warden', 1]], forge: [['f_rifle', 2]] }, // per supplied neighbour of the same power
  hungerOre: 100, // per Draw level, Thornkin kits (5.2)
  hungerUnits: [['t_skitter', 2]], // per Draw level
  hungerBurr: 2, // from this Draw level, +1 Burrback once Burrs have been seen
  fadePct: 10, // Lattice banks -10 % per Draw level
  chimePct: 20, // Lattice banks -20 % after Chapter 1's Chime Deep was taken
  raidPct: 25, // a Detachment raid: bank -25 % and one tower fewer (5.8)
  siege: { pre: ['t_supply'], units: [['t_skitter', 8]] }, // Plumb Station's besiegers
  // a script-held caster in a defence waits this many tiles from your start towards the centre, beyond your towers'
  // reach (they stand up to ~9 tiles out and shoot 7); in The Last Draw this many tiles from the Sink towards its own
  // seat's start: inside the plaza, by the ring, out of the Governor's reach but where its defenders stand (C5)
  heldCasterAt: { defend: 24, hold: 17 },
};

/** Strike camps (5.10). S is the strike strength; ore = ore[0] + ore[1] * S; flux = ore / 4. */
export const STRIKE_CAMP = {
  thorn: { pre: ['t_supply', 't_supply', 't_den'], ore: [100, 150], units: [['t_skitter', 4], ['t_spitter', 2]], hunger1: [['t_sower', 1]], hunger2: [['t_grafter', 2], ['t_sower', 1]], level: 'normal', tune: { first: 3600, need: 0, ratio: 0, stage: false } },
  lumen: { pre: ['l_supply', 'l_sanctum'], ore: [250, 150], units: [['l_warden', 2], ['l_lancer', 1]], draw1: [['l_cantor', 1]], level: 'normal', tune: { first: 4800, need: 0, ratio: 0, stage: false } },
  // the Board's firebase: 4 Riflemen here; its 2 Fitters, 1 Jackrig and (S 2 or more) 2 Breakers are placed by
  // setup.js campDeep with `at`, like the other camps' Deep units
  forge: { pre: ['f_supply', 'f_barracks', 'f_foundry'], ore: [200, 150], units: [['f_rifle', 4]], deep: [['f_fitter', 2], ['f_outrig', 1]], s2: [['f_breaker', 2]], level: 'normal', tune: { first: 4200, need: 0, ratio: 0, stage: false } },
};

// ---------------------------------------------------------------- the throttle (6.2, 6.3)
/** Tags in the priority order of 6.3: goal kinds, yours, theirs (6.2 order). */
export const GOAL_TAGS = ['destroy', 'survive', 'guard'];
/** the goal kinds the throttle counts as a battle's new thing (7.2: `guard` always rides with another lesson, so it is
 *  marked seen when fought but never takes the battle's one slot) */
export const THROTTLED_GOALS = ['destroy', 'survive'];
export const OWN_TAG_ORDER = ['patience', 'casters', 'deploy', 'siege'];
export const ENEMY_TAGS = ['rotted', 'seared', 'unfold', 'burrs', 'bells', 'shells', 'brambles', 'drain', 'cover'];
/** the enemy mechanic each Deep unit type brings (an untagged Deep type, e.g. the Board's Fitter, brings none) */
export const TYPE_TAG = { t_grafter: 'rotted', l_cantor: 'seared', l_helio: 'unfold', t_burr: 'burrs', l_carillon: 'bells', f_breaker: 'shells', t_sower: 'brambles', t_rootmaw: 'drain', l_lode: 'cover' };
/** the structures an enemy roster needs for a type (the tier-3 producers and labs) */
export const TYPE_NEEDS = { t_sower: ['t_taproot'], t_rootmaw: ['t_taproot'], l_helio: ['l_lens'], l_lode: ['l_lens'], f_breaker: ['f_crane'], f_dock: ['f_crane'] };
/** Deep types the Charter Guard may always field (no mechanic of its own to teach) and the pinnacles kept for 'pinn' */
export const FREE_DEEP = { forge: ['f_fitter', 'f_outrig'], thorn: [], lumen: [] };
export const PINNACLE = { forge: 'f_dock', thorn: 't_rootmaw', lumen: 'l_lode' };
/** a Classic stand-in of each faction for a Deep unit that is not taught yet (6.3), by cost */
export const STANDIN = { thorn: ['t_ravager', 't_skitter'], lumen: ['l_strider', 'l_warden'], forge: ['f_walker', 'f_rifle'] };

// ---------------------------------------------------------------- strength and threat (4.5, 4.8, 8.3)
/**
 * Strength terms (8.3 start values, refitted in C7 with `campaignsim2 fit` against the measured table, BALANCE.md 25):
 * pinnacles count a fixed value times their hull instead of their cost; each pre-researched key of yours 150, each
 * Deep research key of an enemy roster 50 (enemyRes; 0 to 50 fit equally well, more fit worse); roster terms per
 * Workshop item (so its "Helps" line can move, 5.3).
 */
export const STRENGTH = {
  upgrade: 400, extraWorker: 50, round: 50, res: 150, enemyRes: 50,
  pinnacle: { f_dock: 700, t_rootmaw: 1300, l_lode: 750 },
  roster: { fitters: 100, jackrigs: 100, crane: 700, slips: 400 },
};
export const THREAT = {
  base: 800, ally: 1300, scatteredPct: 30, rushPct: 115, latticeAdd: 600,
  steps: { assault: [95, 210, 270], defence: [115, 145, 150] },
  words: ['Favourable', 'Even', 'Hard', 'Desperate'],
};
