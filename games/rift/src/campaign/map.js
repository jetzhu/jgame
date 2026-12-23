// Campaign star map and battle tables (docs/CAMPAIGN.md sections 3 and 4). Plain data only: no DOM, no randomness.
// setup.js turns these tables into battles; rules.js (milestone 3) moves the state across them.
// Powers: 'P' you (Forge Union), 'T' Thornkin, 'L' Lumen Accord, 'I' independent (Wren Hold before relief or fall).

/** Faction of each power's commander in battle. */
export const POWER_FACTION = { P: 'forge', T: 'thorn', L: 'lumen' };
/** Each power's capital: the source of its supply (4.3). */
export const CAPITALS = { P: 'anchor', T: 'deepbriar', L: 'chime' };

// ---------------------------------------------------------------- systems (3.2, 3.3)
// The order of SYSTEM_IDS is the table order that breaks every tie in the rules.
//   x, y     star-map position in a 0..100 box
//   links    neighbours, in the order of the table in 3.2
//   owner    owner at the start of turn 1 (after the tutorial)
//   map      battle map id (src/sim/maps.js)
//   site     id into SITES
//   bank     ore the system's commander starts a battle with (4.5)
//   F        fort level (FORT_NAMES); cmd: Command (COMMANDS index); doc: doctrine (DOCTRINES key)
//   startStrength  strength on turn 1 as the map shows it (rounded to 50); test/campaign-setup.test.js checks it
export const SYSTEM_IDS = ['anchor', 'tallow', 'cinder', 'pale', 'wren', 'sunder', 'brink', 'narrows', 'glass', 'shoal', 'rootfall', 'gate', 'chime', 'deepbriar'];

export const SYSTEMS = {
  anchor: { name: 'Anchor', x: 6, y: 52, links: ['cinder', 'pale', 'tallow'], owner: 'P', map: 'kettle', site: 'capital', bank: 0, F: 0, cmd: 0, doc: 'garrison', startStrength: 0 },
  tallow: { name: 'Tallow Drift', x: 20, y: 76, links: ['anchor', 'pale', 'glass'], owner: 'T', map: 'drift', site: 'flux', bank: 100, F: 0, cmd: 0, doc: 'garrison', startStrength: 300 },
  cinder: { name: 'Cinder Step', x: 20, y: 32, links: ['anchor', 'pale', 'wren', 'brink'], owner: 'T', map: 'duel', site: 'ore', bank: 150, F: 0, cmd: 0, doc: 'garrison', startStrength: 400 },
  pale: { name: 'Pale Ford', x: 22, y: 54, links: ['anchor', 'cinder', 'tallow', 'narrows'], owner: 'T', map: 'ford', site: 'junction', bank: 250, F: 1, cmd: 1, doc: 'garrison', startStrength: 1000 },
  wren: { name: 'Wren Hold', x: 34, y: 12, links: ['cinder', 'brink', 'sunder'], owner: 'I', map: 'yard', site: 'holdout', bank: 300, F: 1, cmd: 0, doc: 'siege', startStrength: 750 },
  sunder: { name: 'Sunder Rock', x: 60, y: 12, links: ['wren', 'rootfall'], owner: 'T', map: 'rim', site: 'arsenal', bank: 250, F: 1, cmd: 0, doc: 'garrison', startStrength: 850 },
  brink: { name: 'Brink', x: 40, y: 34, links: ['cinder', 'wren', 'rootfall'], owner: 'T', map: 'yard', site: 'muster', bank: 400, F: 2, cmd: 1, doc: 'garrison', startStrength: 1600 },
  narrows: { name: 'The Narrows', x: 44, y: 56, links: ['pale', 'glass', 'gate'], owner: 'T', map: 'crossing', site: 'depot', bank: 550, F: 3, cmd: 1, doc: 'fortress', startStrength: 2650 },
  glass: { name: 'Glass Verge', x: 42, y: 80, links: ['tallow', 'narrows', 'chime'], owner: 'L', map: 'verge', site: 'archive', bank: 400, F: 0, cmd: 1, doc: 'enclave', startStrength: 900 },
  shoal: { name: 'Lantern Shoal', x: 90, y: 78, links: ['chime', 'deepbriar'], owner: 'L', map: 'ford', site: 'foundry', bank: 400, F: 1, cmd: 1, doc: 'enclave', startStrength: 1400 },
  rootfall: { name: 'Rootfall', x: 70, y: 32, links: ['sunder', 'brink', 'gate', 'deepbriar'], owner: 'T', map: 'verge', site: 'relay', bank: 550, F: 2, cmd: 2, doc: 'rush', startStrength: 2050 },
  gate: { name: 'Marrow Gate', x: 70, y: 56, links: ['narrows', 'chime', 'rootfall', 'deepbriar'], owner: 'T', map: 'rim', site: 'gate', bank: 900, F: 3, cmd: 1, doc: 'fortress', startStrength: 3150 },
  chime: { name: 'Chime Deep', x: 68, y: 80, links: ['glass', 'gate', 'shoal'], owner: 'L', map: 'winds', site: 'core', bank: 550, F: 2, cmd: 2, doc: 'enclave', startStrength: 2400 },
  deepbriar: { name: 'Deepbriar', x: 92, y: 50, links: ['shoal', 'rootfall', 'gate'], owner: 'T', map: 'throat', site: 'throat', bank: 800, F: 4, cmd: 3, doc: 'garrison', startStrength: 4050 },
};

/** The 22 lanes of 3.2. SYSTEMS[id].links is the same graph, with neighbours in table order. */
export const LANES = [
  ['anchor', 'cinder'], ['anchor', 'pale'], ['anchor', 'tallow'], ['cinder', 'pale'], ['pale', 'tallow'], ['cinder', 'wren'], ['cinder', 'brink'],
  ['wren', 'brink'], ['wren', 'sunder'], ['sunder', 'rootfall'], ['brink', 'rootfall'], ['pale', 'narrows'], ['narrows', 'gate'], ['tallow', 'glass'],
  ['glass', 'narrows'], ['glass', 'chime'], ['chime', 'gate'], ['chime', 'shoal'], ['shoal', 'deepbriar'], ['rootfall', 'gate'], ['rootfall', 'deepbriar'],
  ['gate', 'deepbriar'],
];

/** Neighbours of a system in table order (links sorted by SYSTEM_IDS). */
export const NEIGHBOURS = Object.fromEntries(SYSTEM_IDS.map((id) => [id, SYSTEM_IDS.filter((o) => SYSTEMS[id].links.includes(o))]));

/** Systems whose first capture begins Act III (4.13): from then on the Pact offer is closed. */
export const ACT3_SYSTEMS = ['rootfall', 'gate', 'shoal'];

// ---------------------------------------------------------------- sites (3.3, 4.4)
// What each system gives while you hold it in supply. `effect` is the reward line on the card.
export const SITES = {
  capital: { name: 'Capital', effect: 'the source of your supply' },
  flux: { name: 'Flux fields', effect: 'Flux fields (a Flux Pump and 200 flux in every battle)' },
  ore: { name: 'Ore world', effect: 'Ore world (300 ore and 2 Engineers in every battle)' },
  junction: { name: 'Junction', effect: 'Junction (counts as two supporting systems next door)' },
  holdout: { name: 'Holdout', effect: 'Holdout (the Wren militia fights at Sunder Rock and Brink)' },
  arsenal: { name: 'Arsenal', effect: 'Arsenal (an Armory in every battle)' },
  muster: { name: 'Muster yard', effect: 'Muster yard (4 Riflemen in every battle)' },
  depot: { name: 'Depot', effect: 'Depot (one Reserve company, once)' },
  archive: { name: 'Archive', effect: 'Archive (Weapons I, kept for good)' },
  foundry: { name: 'Foundry', effect: 'Foundry (2 Walkers in every battle)' },
  relay: { name: 'Relay Six', effect: 'Relay Six (the Bloom stops or slows)' },
  gate: { name: 'The Gate', effect: 'The Gate (its brood no longer stands at Deepbriar)' },
  core: { name: 'Core', effect: 'Core (Armor I, kept for good; the other Accord systems are cut off)' },
  throat: { name: 'The Throat', effect: 'the campaign' },
};

// ---------------------------------------------------------------- your kit (4.4, 4.9, 4.12)
export const KIT = {
  baseOre: 200, // ore = baseOre + perSupport * support (+ ore world, + Reserve)
  perSupport: 200,
  maxSupport: 3,
  workers: 8,
  oreWorld: { ore: 300, workers: 2 }, // Cinder Step
  fluxFields: { flux: 200, pre: ['f_extract'] }, // Tallow Drift
  arsenal: { pre: ['f_armory'] }, // Sunder Rock
  muster: { units: [['f_rifle', 4]] }, // Brink
  foundry: { units: [['f_walker', 2]] }, // Lantern Shoal
  reserve: { ore: 300, units: [['f_rifle', 4], ['f_gren', 2]] }, // a committed Reserve, and the relief kit (4.15)
  // forward base by support (assault, relief)
  forward: [[], [], ['f_supply', 'f_barracks', 'f_turret'], ['f_supply', 'f_barracks', 'f_turret', 'f_barracks', 'f_turret']],
  // The second road (4.4): in an assault on a system of `at` while its doctrine is `doc`, each Gun Turret of the
  // forward base is left out and a column of soldiers stands in your base in its place. Marrow Gate's garrison comes
  // out once, at 8:00: by then a forward base has added nothing to your army, and its turret sent the stand-in's own
  // tower to its second base, where the sortie then struck. With it two sides measured worse than one (9.3,
  // exception 1). The Narrows is not in `at`: the same column made the centre road's first fortress easy
  column: { at: ['gate'], doc: 'fortress', units: [['f_rifle', 4], ['f_gren', 2]] },
  // Garrison base (defence), cumulative by Garrison 0..3 (4.9); the Command Yard is the starting hub
  garrison: {
    pre: [['f_supply'], ['f_barracks', 'f_turret', 'f_turret'], ['f_armory', 'f_turret', 'f_turret'], ['f_foundry']],
    units: [[], [], [['f_rifle', 4]], [['f_walker', 2]]],
  },
  supplyHeadroom: 6, // supply structures are appended until the cap is this far above the starting supply (both sides)
};

/** Allies on your team (4.4). `start` is the start slot on a four-start map. */
export const MILITIA = {
  name: 'Wren militia', faction: 'forge', level: 'easy', start: 1,
  pre: ['f_supply', 'f_barracks', 'f_turret', 'f_turret'], units: [['f_rifle', 6, 'hold']],
  at: ['sunder', 'brink'], // battles the militia joins while Wren Hold is yours in supply (and the relief itself)
};
export const HOST = {
  name: 'Accord host', faction: 'lumen', level: 'normal', start: 1, tune: { first: 8400 }, up: { w: 1, a: 0 },
  at: ['gate', 'deepbriar'], // the host can be called to these battles under the Pact
};

// ---------------------------------------------------------------- difficulty (4.18)
/**
 * The three levels, easiest first. Hard is the campaign as it was first balanced against the full-speed stand-in
 * (9.3): it has no lever at all. Standard and Easy are measured against the casual stand-in (9.1, 9.5). Every lever
 * reaches the battle through buildBattle's modifier list (setup.js), so the target card shows it.
 *   shift      steps the enemy's Command moves (-1: Apex plays as Elite, Elite as Organised, Organised as Scattered;
 *              never below Scattered)
 *   maxCmd     the highest Command that plays (2: an Apex commander plays as Elite), after the shift
 *   cut        percent of the enemy's starting ore and flux taken away (rounded), and of each standing unit count
 *              (rounded down)
 *   towerCut   percent of the enemy's pre-built towers taken away (rounded down)
 *   tune       aiTune for every enemy commander (ai.js): period (ticks per decision), prodUp / workUp (uptime, percent);
 *              Easy also maxProd 2 (at most two army structures: Chime Deep, measured 2026-12-22, 9.5)
 *   firstMin   no enemy commander attacks before this tick (0: no floor)
 *   gatherMax  the Gathering counts at most this many turns at Deepbriar
 *   gatherUnits  false: the Gathering adds its ore but not its units
 *   you        added to your kit: ore and pre-built structures (what the Assist setting gave before levels)
 *   autoWorkers  your main base trains workers on its own up to this count, and new workers mine (0: off)
 *   speed      the game speed a campaign battle starts at (the pause menu still changes it)
 */
export const LEVELS = ['easy', 'standard', 'hard'];
export const DEFAULT_LEVEL = 'standard';
export const DIFFICULTY = {
  easy: {
    shift: -1, maxCmd: 2, cut: 25, towerCut: 50, tune: { period: 40, prodUp: 55, workUp: 65, maxProd: 2 }, firstMin: 8400, gatherMax: 0, gatherUnits: false,
    you: { ore: 200, pre: ['f_turret'] }, autoWorkers: 18, speed: 0.75,
  },
  standard: {
    shift: 0, maxCmd: 2, cut: 20, towerCut: 25, tune: { period: 30, prodUp: 65, workUp: 65 }, firstMin: 0, gatherMax: 1, gatherUnits: false,
    you: null, autoWorkers: 0, speed: 1,
  },
  hard: { shift: 0, maxCmd: 3, cut: 0, towerCut: 0, tune: null, firstMin: 0, gatherMax: 3, gatherUnits: true, you: null, autoWorkers: 0, speed: 1 },
};
/** the level of a state: a known level, else Hard (fixtures and saves from before levels name none) */
export const levelOf = (state) => (state && LEVELS.includes(state.level) ? state.level : 'hard');
/** the lower of two levels (null counts as none) */
export const lowerLevel = (a, b) => (!LEVELS.includes(a) ? b : !LEVELS.includes(b) ? a : LEVELS[Math.min(LEVELS.indexOf(a), LEVELS.indexOf(b))]);

// ---------------------------------------------------------------- the enemy's kit (4.5, 4.6, 4.10)
export const FORT_NAMES = ['Outpost', 'Camp', 'Stronghold', 'Fortress', 'Citadel'];
export const SIEGE_NAME = 'Siege camp';

/**
 * Fort levels, cumulative: structures and standing units added at each level (4.6), in placement order. The Citadel
 * (Deepbriar only) adds its Thrasher Pit and no standing units: its Thrashers are the Gathering's (2026-12-22, 9.3: once
 * Thrashers had 2 armour, its two standing Thrashers made the two-door finale a coin flip before the Gathering began).
 */
export const FORT = {
  thorn: {
    pre: [[], ['t_supply', 't_den', 't_spine'], ['t_pool', 't_extract', 't_spine'], ['t_supply', 't_spine', 't_spine'], ['t_pit']],
    units: [[], [['t_skitter', 4]], [['t_spitter', 2]], [['t_skitter', 4], ['t_spitter', 2]], []],
  },
  lumen: {
    pre: [[], ['l_supply', 'l_sanctum', 'l_obelisk'], ['l_archive', 'l_extract', 'l_obelisk'], ['l_supply', 'l_obelisk', 'l_obelisk']],
    units: [[], [['l_warden', 2]], [['l_lancer', 1]], [['l_warden', 2], ['l_lancer', 1]]],
  },
};

export const ENEMY = {
  maxFed: 3, // feeders counted at most
  fed: { thorn: [['t_skitter', 2]], lumen: [['l_warden', 1]] }, // per supplied neighbour of the same power
  bloomOre: 100, // per Bloom level, Thornkin systems in supply only
  bloomUnits: [['t_skitter', 2], ['t_spitter', 1]], // per Bloom level
  // half an announced strike force still at home, when the strike starts from the target (S = strike strength)
  strikeHome: { thorn: [['t_skitter', 2], ['t_spitter', 1]], lumen: [['l_warden', 1]] }, // thorn: per S; lumen: fixed
  gateBrood: [['t_ravager', 2], ['t_skitter', 6], ['t_spitter', 3]], // at Deepbriar while the Thornkin hold Marrow Gate in supply
  gathering: { ore: 50, units: [['t_ravager', 1]], max: 3 }, // at Deepbriar, per turn of the Gathering (50, not 100: measured, 9.3)
  // the besiegers of Wren Hold: a fixed kit (6.6), growing with the Bloom
  siege: { pre: ['t_supply'], units: [['t_skitter', 8]] },
};

/** A strike of strength S lands a camp at the start opposite yours (4.9). */
export const STRIKE_CAMP = {
  thorn: {
    name: 'Landing camp', pre: ['t_supply', 't_supply', 't_den'], ore: [100, 150], // ore = ore[0] + ore[1] * S; flux = ore / 4
    units: [['t_skitter', 4], ['t_spitter', 2]], // per S
    level: 'normal', tune: { first: 3600, need: 0, ratio: 0, stage: false },
  },
  lumen: { // always S = 2 (Should list)
    name: 'Landing camp', pre: ['l_supply', 'l_supply', 'l_sanctum'], ore: 400, flux: 100,
    units: [['l_warden', 2], ['l_lancer', 1]],
    level: 'normal', tune: { first: 4800, need: 0, ratio: 0, stage: false },
  },
};

// ---------------------------------------------------------------- Command and doctrine (4.7)
/** Command: index 0..3. One step down (cut off, relief) never goes below Scattered. */
export const COMMANDS = [
  { name: 'Scattered', level: 'easy', tune: null },
  { name: 'Organised', level: 'normal', tune: { maxWorkers: 30, maxProd: 4, maxHubs: 2 } },
  { name: 'Elite', level: 'normal', tune: null },
  { name: 'Apex', level: 'hard', tune: { fxHard: false } }, // without Hard Thornkin's doctrine (ai.js AI_TUNE_KEYS; CAMPAIGN.md 9.3)
];

/**
 * Doctrine: changes to the fort and the timing (4.7).
 *   towers      extra towers appended to the fort
 *   maxTowers   towers kept at most
 *   unitMul     [num, den] applied to each fort unit count (rounded down)
 *   tune        aiTune overrides (ticks: 20 per second)
 *   opener      the Siege opener when the relief is one of your first two battles (6.6)
 *   up          upgrades the commander starts with; capitalUp at the power's capital
 */
export const DOCTRINES = {
  garrison: { name: 'Garrison', tune: null },
  fortress: { name: 'Fortress', towers: 2, tune: { first: 9600 } },
  rush: { name: 'Rush', maxTowers: 1, unitMul: [3, 2], tune: { first: 4200, need: 500 } },
  siege: { name: 'Siege', tune: { first: 5400, need: 500 }, opener: { first: 8400 } },
  enclave: { name: 'Enclave', tune: { first: 8400 }, up: { w: 1, a: 0 }, capitalUp: { w: 1, a: 1 } },
};

// ---------------------------------------------------------------- strength and threat marks (4.5, 4.8)
export const STRENGTH = {
  upgrade: 200, // per upgrade level already researched
  extraWorker: 50, // per worker above KIT.workers
  round: 50, // the map and the verdict line round to this
};

/**
 * Threat marks (4.8). Fitted to headless battles; percentages so that the comparison stays exact in integers.
 *   yours  = strength(your kit) + base + ally * allied commanders
 *   theirs = strength(enemy kit) * scatteredPct% (Scattered) * rushPct% (Rush) + accordAdd (Accord, not Scattered) + base
 *   marks  = 1 + the number of steps (percent) that theirs / yours reaches
 */
export const THREAT = {
  base: 800,
  ally: 800,
  scatteredPct: 30,
  rushPct: 115,
  accordAdd: 600,
  steps: { assault: [115, 160, 200], defence: [115, 130, 150] },
  words: ['Favourable', 'Even', 'Hard', 'Desperate'],
};
