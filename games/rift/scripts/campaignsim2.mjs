// Chapter 2 campaign simulator (docs/CHAPTER2.md 8.3, first version for milestone C2). Plays Chapter 2 battles and
// whole campaigns headless with computer stand-ins in the commander's seat, so the campaign can be checked end to end
// without a browser. A separate script from Chapter 1's campaignsim.mjs (untouched): that one imports Chapter 1
// statically and registers its own worker listener, so nothing here imports it inside a worker (bandOf and kitHash
// are imported from it in the main thread only).
//
//   node scripts/campaignsim2.mjs battles [--rows id,id] [--levels easy,standard,hard] [--seeds 1,2] [--jobs 2]
//        [--profile default|patient|siege] [--max 35] [--json out.json]
//      The P0 battle table (ROWS): each row's card (marks, strengths, the new thing) and the stand-in's record.
//   node scripts/campaignsim2.mjs policy <name,name|all> [--canon watch,well,closing] [--seeds 1] [--level standard]
//        [--forced] [--turns 24] [--stand full|casual] [--jobs 2] [--json out.json] [-v]
//      Whole campaigns from canon starts. --forced decides every battle as a win without playing it (fast; the
//      campaign2-reach test uses the same code). Otherwise each battle is played by the level's stand-in (profile
//      'better': default, patient, and siege where it fits) and Patience's hull is read back from her tag.
//
//   node scripts/campaignsim2.mjs odds [row regexp] [--levels easy,standard,hard] [--seeds 1,...,6] [--pinn-seeds 1,...,10]
//        [--stand full|casual] [--cache odds.jsonl] [--json out.json] [--emit] [--doc] [--jobs 2]
//      The tuning table (C7, 8.3 items 3-5): every row of ODDS_ROWS (the P0 table and VARIANTS) at each level, with
//      the level's stand-in (STAND_OF: casual on Easy and Standard, full on Hard), each profile of profilesFor on 6
//      seeds (10 with a pinnacle), the better profile's band beside the card's marks and 8.2's target (TARGETS2).
//      --cache keeps every game in a JSON-lines file keyed by row, level, kitHash2 and stand-in, so a rerun after a
//      table change plays only the battles it touched (start a new file after a sim or computer change). --emit prints
//      ch2/overrides.js entries for rows whose formula is two or more bands from the measured band; --doc the
//      LEVEL_DOC2 lines (the recorded results the tests check).
//   node scripts/campaignsim2.mjs tune --key <system|kind> --level L [--rows a,b] [--lever bank|first|first2|cut|
//        towerCut|ai.<key>] [--lo n --hi n] [--steps 5] [--set key:level:field:value] [--cache f] [--jobs 2]
//      One TUNE2 lever searched (8.3 item 4): bisection until every listed row lands inside 8.2's target. Prints the
//      TUNE2 entry to put in map.js.
//   node scripts/campaignsim2.mjs smoke [--jobs 2]
//      The 12-row smoke subset (SMOKE2, 8.3 item 8) played fresh and compared with LEVEL_DOC2: run it after any Deep Tier
//      balance or computer change (about 300 games). Exits 1 when a row's band moved.
//   node scripts/campaignsim2.mjs fit --json odds.json [--levels ...]
//      The strength refit (8.3 item 3): coordinate descent over STRENGTH and THREAT (FIT_TERMS) to put the formula's
//      marks within one band of the measured bands on as many rows as possible. Prints the values to put in map.js.
//
// The stand-in (8.3 item 2): a Normal Forge computer player with the battle's roster grants (seat 0's kit), casts 1,
// tier 3 (the roster limits it) and Patience pre-placed where the row commits her, full or casual (STANDS). Profiles:
// default, patient (first attack two minutes after the enemy's) and siege (holds its first attack for two Breakers,
// siegeWait 2). Run it with nice and at most --jobs 2 on the shared host.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { writeFileSync, readFileSync, appendFileSync, existsSync } from 'node:fs';
import { createGame, step } from '../src/sim/game.js';
import { TYPES } from '../src/sim/data.js';
import { taggedHp, goalState, eventTags } from '../src/sim/goal.js';
import { SYSTEM_IDS, LINE, ENEMY_TAGS } from '../src/campaign/ch2/map.js';
import { buildBattle, fixtureState2, clock, verdictOf } from '../src/campaign/ch2/setup.js';
import { STRENGTH, THREAT, TUNE2, DIFFICULTY } from '../src/campaign/ch2/map.js';
import { OVERRIDES } from '../src/campaign/ch2/overrides.js';
import { canonLegacy, CANON_IDS } from '../src/campaign/ch2/legacy.js';
import {
  newCampaign2, finishProving, provingBattle, reportFor, legalOps, applyFree, launch, applyResult, enemyPhase, buyBlocked,
  compactBlocked, hearingBlocked, strikeOutcome, canPost, reliefOffer, endings, medal, reconBlocked, detachOutcome, detachReach, neighboursOf, RULES, settleToggles,
} from '../src/campaign/ch2/rules.js';

const PATIENT_DELAY = 2400; // 2:00
export const PROFILES = {
  default: {},
  patient: null, // first = the enemy's first attack + 2:00 (per card)
  siege: { siegeWait: 2 },
};
/**
 * Who plays the commander's seat (8.3 item 2, as Chapter 1's campaignsim STANDS, 9.5): `full`, the Normal computer as
 * it is (a decision every 0.5 s, production never idle, retreats), and `casual`, the same player slowed to a person who
 * clicks slowly (a decision every 1.5 s, army structures and the hub busy about two thirds of the time, no retreat).
 * Each level is measured with its own stand-in (STAND_OF): Easy and Standard with the casual one (8.2's columns for a
 * first-time player), Hard with the full one (the recorded Hard column).
 */
export const STANDS = {
  full: {},
  casual: { period: 30, prodUp: 65, workUp: 65, retreat: false },
};
export const STAND_OF = { easy: 'casual', standard: 'casual', hard: 'full' };
const BATTLE_OPS = ['assault', 'relieve', 'walk', 'defend', 'hold'];

// ---------------------------------------------------------------- one battle

/**
 * One headless Chapter 2 battle with the stand-in in seat 0. `setup` is not modified. Returns
 * { result: 'win' | 'loss' | 'unfinished', ticks, payload } where payload is the battle result of campaign-flow's
 * resultOf (won, ticks, eliminated, withdrawn, keep, tagged, goal, seen), so a campaign applies it unchanged.
 */
export function runBattle2(setup0, card, { profile = 'default', max = 35, stand = 'full' } = {}) {
  const setup = structuredClone(setup0);
  setup.players[0].ai = 'normal';
  const tune = { casts: 1, tier: 3, ...STANDS[stand], ...(profile === 'patient' ? { first: card.them.first + PATIENT_DELAY } : PROFILES[profile] || {}) };
  setup.scenario.seats[0].aiTune = { ...(setup.scenario.seats[0].aiTune || {}), ...tune };
  const g = createGame(setup);
  const keepSeat = setup.scenario.client.keep;
  const hub = keepSeat != null ? g.ents.find((e) => !e.dead && e.owner === keepSeat && TYPES[e.t].tags.includes('hub')) : null;
  const seen = new Set();
  const end = max * 1200;
  while (!g.over && g.tick < end && g.players[0].alive) { step(g); eventTags(g, g.events, 0, seen); }
  const me = g.players[0];
  const won = !!(g.over && g.winner === me.team && me.alive !== false);
  const payload = {
    won, ticks: g.tick | 0, eliminated: !won && me.alive === false, withdrawn: false,
    keep: won && !!hub && g.ents.some((e) => e.id === hub.id && !e.dead && e.hp > 0),
  };
  if (g.tags) payload.tagged = taggedHp(g);
  if (g.goal) payload.goal = goalState(g);
  payload.seen = [...seen].sort();
  const result = won ? 'win' : g.over || !me.alive ? 'loss' : 'unfinished';
  return { result, ticks: g.tick, payload, skipped: g.scenarioSkipped | 0, battleSeed: setup.seed };
}

/** The band of 9.3 for `wins` of `n` games (as campaignsim.mjs bandOf). */
export function bandOf(wins, n) {
  if (!n) return null;
  const w6 = (wins * 6) / n;
  return w6 >= 4.5 ? 1 : w6 >= 2.5 ? 2 : w6 >= 0.5 ? 3 : 4;
}

// ---------------------------------------------------------------- the P0 battle table

/** One row per P0 battle on its standard-route state (7.2): fixtureState2 options and the operation. */
export const ROWS = [
  { id: 'proving', fx: { turn: 0 }, op: { op: 'proving' } },
  { id: 'cullet', fx: { turn: 1 }, op: { op: 'assault', sys: 'cullet' } },
  { id: 'quill', fx: { turn: 2, hold: ['cullet'] }, op: { op: 'assault', sys: 'quill' } },
  { id: 'beacon', fx: { turn: 2, hold: ['cullet'], legacy: canonLegacy('well'), strand: false }, op: { op: 'assault', sys: 'quill' } },
  { id: 'plumb', fx: { turn: 3, hold: ['cullet'] }, op: { op: 'relieve', sys: 'plumb' } },
  { id: 'hush', fx: { turn: 4, hold: ['cullet', 'plumb'] }, op: { op: 'assault', sys: 'hush' } },
  { id: 'gall', fx: { turn: 5, hold: ['cullet', 'quill', 'plumb'], bought: ['crane'] }, op: { op: 'assault', sys: 'gall' } },
  { id: 'chalk', fx: { turn: 6, hold: ['cullet', 'plumb'], lit: ['gall'], bought: ['jackrigs'] }, op: { op: 'assault', sys: 'chalk' } },
  { id: 'fathom', fx: { turn: 8, seen: ['casters', 'destroy', 'deploy', 'rotted', 'seared', 'siege', 'unfold'], hold: ['cullet', 'plumb', 'spindle'], dark: ['gall', 'chalk'], board: 'mutiny', ladder: true, patience: 100, bought: ['jackrigs', 'crane'] }, op: { op: 'assault', sys: 'fathom' }, more: (s) => { s.sys.ladder.owner = 'P'; s.sys.ladder.relay = 'dark'; s.sys.ladder.gar = 1; } },
  { id: 'mirror', fx: { turn: 8, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], patience: 100, bought: ['jackrigs', 'crane'] }, op: { op: 'assault', sys: 'mirror', patience: true } },
  { id: 'walk', fx: { turn: 7, hold: ['cullet', 'quill', 'plumb'], lit: ['gall'], bought: ['jackrigs'] }, op: { op: 'walk', sys: 'spindle' }, more: (s) => { s.requests.push({ id: 'hungry_walk', until: 9 }); } },
  { id: 'shardmere', fx: { turn: 9, hold: ['cullet', 'plumb', 'hush'], dark: ['gall', 'chalk'], bought: ['jackrigs', 'crane'] }, op: { op: 'assault', sys: 'shardmere' } },
  { id: 'ladder', fx: { turn: 10, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], board: 'mutiny', patience: 100, bought: ['jackrigs', 'crane'], up: { w: 1, a: 0 } }, op: { op: 'assault', sys: 'ladder', patience: true } },
  { id: 'amberdeep', fx: { turn: 11, hold: ['cullet', 'plumb', 'quill', 'spindle'], dark: ['gall', 'chalk', 'fathom'], board: 'mutiny', draw: 1, bought: ['jackrigs', 'crane', 'slips'], up: { w: 1, a: 1 } }, op: { op: 'assault', sys: 'amberdeep' } },
  { id: 'firstlight', fx: { turn: 11, hold: ['cullet', 'plumb', 'hush', 'shardmere'], dark: ['gall', 'chalk', 'mirror'], board: 'mutiny', draw: 1, hostile: true, bought: ['jackrigs', 'crane', 'slips'], up: { w: 1, a: 1 } }, op: { op: 'assault', sys: 'firstlight' } },
  { id: 'charter', fx: { turn: 12, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk', 'fathom', 'mirror'], board: 'mutiny', draw: 1, patience: 100, bought: ['jackrigs', 'crane', 'slips'], up: { w: 2, a: 1 } }, op: { op: 'assault', sys: 'charter', patience: true } },
  { id: 'defend', fx: { turn: 6, hold: ['cullet', 'plumb'], draw: 1, gar: { cullet: 1 }, strikes: [{ src: 'gall', tgt: 'cullet', S: 2 }] }, op: { op: 'defend', sys: 'cullet' } },
  { id: 'hold', fx: { turn: 12, hold: ['cullet', 'plumb'], lit: ['gall', 'chalk'], board: 'charter', draw: 3, patience: 100, bought: ['jackrigs', 'crane', 'slips'], up: { w: 1, a: 1 } }, op: { op: 'hold', sys: 'crown', patience: true } },
  { id: 'storm', fx: { turn: 13, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk', 'mirror'], board: 'mutiny', draw: 1, bought: ['jackrigs', 'crane', 'slips'], up: { w: 2, a: 1 } }, op: { op: 'assault', sys: 'crown' } },
];

/** a row's state and battle */
export function rowBattle(row, { level = 'standard', seed = 1 } = {}) {
  const s = fixtureState2({ ...row.fx, level, seed });
  if (row.more) row.more(s);
  return { state: s, op: row.op, ...buildBattle(s, row.op) };
}

// ---------------------------------------------------------------- the tuning rows (8.3 items 3-5, milestone C7)

const LATE = { hold: ['cullet', 'plumb'], board: 'mutiny', draw: 1, bought: ['jackrigs', 'crane', 'slips'] };
/**
 * The variant rows of 8.3 item 5 beside the P0 table: the battles at their expected support (8.2: "at the expected
 * support"; Shardmere, Amberdeep, Oldlight and Charter Slips at support 2 with Patience), the other support of the two
 * Act I relays, Workshop roster states (Jackrigs bought or lent, Breakers lent), Patience on and off, the Detachment
 * joining, the Draw at 0 / 2 / 4, Chapter 1's Chime Deep (Lattice banks -20 %), the finales at 1 / 2 / 3 doors with
 * both Compacts or the militia and the Detachment, the defences at strike strength 1 / 2 / 3 and the Lattice's and the
 * Board's. Ids never change once results are published under them (BALANCE.md 25).
 */
export const VARIANTS = [
  { id: 'quill_b', fx: { turn: 2, hold: ['cullet'], bought: ['jackrigs'] }, op: { op: 'assault', sys: 'quill' } },
  { id: 'plumb1', fx: { turn: 1 }, op: { op: 'relieve', sys: 'plumb' } },
  { id: 'gall_l', fx: { turn: 4, hold: ['cullet', 'quill', 'plumb'] }, op: { op: 'assault', sys: 'gall' } },
  { id: 'gall2', fx: { turn: 5, hold: ['cullet', 'plumb'], dark: ['chalk'], bought: ['crane'], seen: ['casters', 'destroy', 'deploy', 'rotted', 'seared', 'unfold'] }, op: { op: 'assault', sys: 'gall' } },
  { id: 'chalk1', fx: { turn: 6, hold: ['cullet', 'plumb'], bought: ['jackrigs'], seen: ['casters', 'destroy', 'deploy', 'rotted', 'seared', 'siege'] }, op: { op: 'assault', sys: 'chalk' } },
  { id: 'chalk_chime', fx: { turn: 6, hold: ['cullet', 'plumb'], lit: ['gall'], bought: ['jackrigs'], legacy: { ...canonLegacy('watch'), chime: true } }, op: { op: 'assault', sys: 'chalk' } },
  { id: 'fathom_p', fx: { turn: 8, seen: ['casters', 'destroy', 'deploy', 'rotted', 'seared', 'siege', 'unfold', 'burrs', 'patience'], hold: ['cullet', 'plumb', 'spindle'], dark: ['gall', 'chalk'], board: 'mutiny', patience: 100, bought: ['jackrigs', 'crane'] }, op: { op: 'assault', sys: 'fathom', patience: true }, more: (s) => { s.sys.ladder.owner = 'P'; s.sys.ladder.relay = 'dark'; s.sys.ladder.gar = 1; } },
  { id: 'mirror_np', fx: { turn: 8, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], patience: 100, bought: ['jackrigs', 'crane'] }, op: { op: 'assault', sys: 'mirror' } },
  { id: 'mirror_d2', fx: { turn: 8, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], draw: 2, patience: 100, bought: ['jackrigs', 'crane'] }, op: { op: 'assault', sys: 'mirror', patience: true } },
  { id: 'ladder_j', fx: { turn: 10, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], board: 'mutiny', strandAt: 'gall', bought: ['jackrigs', 'crane'], up: { w: 1, a: 0 } }, op: { op: 'assault', sys: 'ladder', join: true } },
  { id: 'shardmere_p', fx: { turn: 9, hold: ['cullet', 'plumb', 'hush'], dark: ['gall', 'chalk', 'mirror'], patience: 100, bought: ['jackrigs', 'crane'] }, op: { op: 'assault', sys: 'shardmere', patience: true } },
  { id: 'amberdeep_p', fx: { turn: 11, ...LATE, hold: ['cullet', 'plumb', 'quill', 'spindle'], dark: ['gall', 'chalk', 'fathom'], patience: 100, up: { w: 1, a: 1 } }, op: { op: 'assault', sys: 'amberdeep', patience: true } },
  { id: 'amberdeep_d3', fx: { turn: 11, ...LATE, hold: ['cullet', 'plumb', 'quill', 'spindle'], dark: ['gall', 'chalk', 'fathom'], draw: 3, patience: 100, up: { w: 1, a: 1 } }, op: { op: 'assault', sys: 'amberdeep', patience: true } },
  { id: 'firstlight_p', fx: { turn: 11, ...LATE, hold: ['cullet', 'plumb', 'hush', 'shardmere'], dark: ['gall', 'chalk', 'mirror'], hostile: true, patience: 100, up: { w: 1, a: 1 } }, op: { op: 'assault', sys: 'firstlight', patience: true } },
  { id: 'charter_p', fx: { turn: 12, ...LATE, hold: ['cullet', 'plumb', 'hush', 'shardmere', 'firstlight'], dark: ['gall', 'chalk', 'fathom', 'mirror'], hostile: true, patience: 100, up: { w: 2, a: 1 } }, op: { op: 'assault', sys: 'charter', patience: true } },
  { id: 'charter_j', fx: { turn: 12, ...LATE, dark: ['gall', 'chalk', 'fathom', 'mirror'], strandAt: 'fathom', patience: 100, up: { w: 2, a: 1 } }, op: { op: 'assault', sys: 'charter', patience: true, join: true } },
  { id: 'defend1', fx: { turn: 5, hold: ['cullet', 'plumb'], gar: { cullet: 1 }, strikes: [{ src: 'gall', tgt: 'cullet', S: 1 }] }, op: { op: 'defend', sys: 'cullet' } },
  { id: 'defend3', fx: { turn: 9, hold: ['cullet', 'plumb'], draw: 2, gar: { cullet: 1 }, strikes: [{ src: 'gall', tgt: 'cullet', S: 3 }] }, op: { op: 'defend', sys: 'cullet' } },
  { id: 'defend_l', fx: { turn: 8, hold: ['cullet', 'plumb'], dark: ['chalk'], draw: 1, hostile: true, gar: { chalk: 1 }, strikes: [{ power: 'L', src: 'mirror', tgt: 'chalk', S: 2 }] }, op: { op: 'defend', sys: 'chalk' } },
  { id: 'defend_b', fx: { turn: 12, hold: ['cullet', 'plumb'], dark: ['gall'], board: 'mutiny', draw: 2, gar: { gall: 1 }, strikes: [{ power: 'B', src: 'ladder', tgt: 'gall', S: 2 }] }, op: { op: 'defend', sys: 'gall' } },
  { id: 'hold1', fx: { turn: 12, hold: ['cullet', 'plumb'], lit: ['gall'], board: 'charter', draw: 3, patience: 100, bought: ['jackrigs', 'crane', 'slips'], up: { w: 1, a: 1 } }, op: { op: 'hold', sys: 'crown', patience: true } },
  { id: 'hold3', fx: { turn: 12, hold: ['cullet', 'plumb'], lit: ['gall', 'chalk', 'mirror'], board: 'charter', draw: 3, patience: 100, bought: ['jackrigs', 'crane', 'slips'], up: { w: 1, a: 1 } }, op: { op: 'hold', sys: 'crown', patience: true } },
  { id: 'storm1', fx: { turn: 13, hold: ['cullet', 'plumb'], dark: ['gall'], board: 'mutiny', draw: 1, bought: ['jackrigs', 'crane', 'slips'], up: { w: 2, a: 1 } }, op: { op: 'assault', sys: 'crown' } },
  { id: 'storm2', fx: { turn: 13, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk'], board: 'mutiny', draw: 1, bought: ['jackrigs', 'crane', 'slips'], up: { w: 2, a: 1 } }, op: { op: 'assault', sys: 'crown' } },
  { id: 'storm_c', fx: { turn: 13, hold: ['plumb'], dark: ['gall', 'chalk', 'mirror'], board: 'mutiny', draw: 1, compacts: ['burl', 'orune'], patience: 100, bought: ['jackrigs', 'crane', 'slips'], up: { w: 2, a: 1 } }, op: { op: 'assault', sys: 'crown', patience: true } },
  { id: 'storm_j', fx: { turn: 13, hold: ['cullet', 'plumb'], dark: ['gall', 'chalk', 'mirror'], board: 'mutiny', draw: 1, strandAt: 'gall', bought: ['jackrigs', 'crane', 'slips'], up: { w: 2, a: 1 } }, op: { op: 'assault', sys: 'crown', join: true } },
];
/** every measured row: the P0 table, then the variants */
export const ODDS_ROWS = [...ROWS, ...VARIANTS];

/**
 * The target group of each row (8.2's rows, at the expected support): Gall Barrow and Chalk Sound at support 1 (relay1)
 * and 2 (relay2), the late systems at support 2 with Patience, the finales by doors, the defences by strike strength at
 * Garrison 1. A row without a group is a lever row (the marks gate only).
 */
export const GROUP = {
  proving: 'proving', cullet: 'teach', quill: 'teach', beacon: 'teach', hush: 'teach', plumb: 'plumb', plumb1: 'plumb',
  gall: 'relay1', chalk1: 'relay1', chalk: 'relay2', gall2: 'relay2',
  fathom: 'line', mirror: 'line', walk: 'line', ladder: 'line',
  shardmere_p: 'late', amberdeep_p: 'late', firstlight_p: 'late', charter_p: 'late',
  hold1: 'fin1', hold: 'fin2', hold3: 'fin3', storm1: 'fin1', storm2: 'fin2', storm: 'fin3',
  defend1: 'def1', defend: 'def2', defend3: 'def3',
};
/** 8.2's targets: the better profile's wins scaled to 6, [lowest, highest] per level (Hard is the recorded column). */
export const TARGETS2 = {
  proving: { easy: [6, 6], standard: [6, 6], hard: [5, 6] },
  teach: { easy: [5, 6], standard: [4.5, 6], hard: [3, 6] },
  plumb: { easy: [5, 6], standard: [3.5, 6], hard: [2.5, 6] },
  relay1: { easy: [5, 6], standard: [2.5, 4], hard: [1.5, 6] },
  relay2: { easy: [5, 6], standard: [4, 6], hard: [3, 6] },
  line: { easy: [4.5, 6], standard: [3, 6], hard: [2, 6] },
  late: { easy: [4.5, 6], standard: [2.5, 4.5], hard: [1.5, 3] },
  fin1: { easy: [3.5, 6], standard: [1, 2], hard: [0, 1] },
  fin2: { easy: [5, 6], standard: [2, 4.5], hard: [1, 3] },
  fin3: { easy: [6, 6], standard: [4, 6], hard: [2, 4] },
  def1: { easy: [5, 6], standard: [4, 6], hard: [3, 6] },
  def2: { easy: [5, 6], standard: [3, 6], hard: [2, 6] },
  def3: { easy: [5, 6], standard: [2, 6], hard: [1, 6] },
};
/**
 * The stand-in's measured results of the final C7 pass (BALANCE.md 25, CHAPTER2.md 8.4), per row and level:
 * [best of 6 x 10 (the better profile's wins scaled to 6), that profile (d default, p patient, s siege), the card's
 * marks]. Measured 2026-12-26 with `odds --cache` (6 seeds, 10 with a pinnacle; the level's stand-in, STAND_OF). The
 * test checks that they cover ODDS_ROWS, that the marks are the cards' today and that at least 95 % are within one
 * band. Refresh with the document (`odds --doc`).
 */
export const LEVEL_DOC2 = {
  proving: { easy: [60, 'd', 1], standard: [60, 'd', 1], hard: [60, 'd', 1] },
  cullet: { easy: [60, 'd', 1], standard: [60, 'd', 1], hard: [60, 'd', 1] },
  quill: { easy: [60, 'd', 1], standard: [60, 'd', 1], hard: [60, 'd', 1] },
  beacon: { easy: [60, 'd', 1], standard: [60, 'd', 1], hard: [60, 'd', 1] },
  plumb: { easy: [60, 'd', 1], standard: [60, 'd', 1], hard: [60, 'd', 1] },
  hush: { easy: [60, 'd', 1], standard: [40, 'd', 2], hard: [40, 'p', 2] },
  gall: { easy: [60, 'p', 1], standard: [50, 'd', 1], hard: [60, 'p', 1] },
  chalk: { easy: [60, 'd', 1], standard: [40, 'd', 2], hard: [50, 'd', 2] },
  fathom: { easy: [50, 'd', 2], standard: [40, 's', 2], hard: [40, 'p', 3] },
  mirror: { easy: [54, 'p', 2], standard: [30, 'd', 2], hard: [24, 'p', 2] },
  walk: { easy: [60, 'd', 1], standard: [0, 'd', 2], hard: [0, 'd', 2] },
  shardmere: { easy: [60, 'd', 1], standard: [0, 'd', 3], hard: [0, 'd', 4] },
  ladder: { easy: [60, 'd', 1], standard: [42, 'd', 2], hard: [54, 'd', 2] },
  amberdeep: { easy: [24, 'd', 2], standard: [0, 'd', 4], hard: [6, 'd', 2] },
  firstlight: { easy: [54, 'd', 2], standard: [0, 'd', 4], hard: [30, 's', 2] },
  charter: { easy: [42, 's', 2], standard: [30, 's', 2], hard: [18, 'p', 2] },
  defend: { easy: [60, 'd', 1], standard: [50, 'd', 1], hard: [60, 'd', 1] },
  hold: { easy: [60, 'd', 2], standard: [42, 'd', 2], hard: [0, 'd', 4] },
  storm: { easy: [60, 'd', 2], standard: [48, 's', 2], hard: [36, 'p', 3] },
  quill_b: { easy: [60, 'd', 1], standard: [60, 'd', 1], hard: [60, 'd', 1] },
  plumb1: { easy: [60, 'd', 1], standard: [60, 'd', 1], hard: [60, 'd', 1] },
  gall_l: { easy: [60, 'd', 1], standard: [60, 'd', 1], hard: [60, 'p', 1] },
  gall2: { easy: [60, 'd', 1], standard: [50, 'd', 1], hard: [50, 'p', 1] },
  chalk1: { easy: [60, 'd', 1], standard: [0, 'd', 4], hard: [20, 'p', 4] },
  chalk_chime: { easy: [60, 'd', 1], standard: [10, 'd', 2], hard: [50, 'd', 2] },
  fathom_p: { easy: [54, 'p', 2], standard: [60, 's', 2], hard: [54, 's', 2] },
  mirror_np: { easy: [10, 'd', 2], standard: [10, 'd', 3], hard: [10, 'p', 3] },
  mirror_d2: { easy: [60, 'p', 2], standard: [48, 'd', 2], hard: [30, 'p', 2] },
  ladder_j: { easy: [60, 'd', 1], standard: [60, 'd', 2], hard: [60, 'd', 2] },
  shardmere_p: { easy: [60, 'd', 1], standard: [36, 'p', 2], hard: [30, 'p', 2] },
  amberdeep_p: { easy: [48, 'p', 1], standard: [24, 'd', 2], hard: [18, 'd', 2] },
  amberdeep_d3: { easy: [30, 'p', 2], standard: [36, 'd', 2], hard: [36, 's', 2] },
  firstlight_p: { easy: [48, 'p', 1], standard: [30, 's', 2], hard: [18, 's', 2] },
  charter_p: { easy: [54, 's', 2], standard: [36, 's', 2], hard: [30, 's', 2] },
  charter_j: { easy: [60, 'd', 2], standard: [60, 'd', 2], hard: [60, 'd', 2] },
  defend1: { easy: [60, 'd', 1], standard: [60, 'd', 1], hard: [60, 'd', 1] },
  defend3: { easy: [60, 'd', 1], standard: [20, 'd', 2], hard: [0, 'd', 4] },
  defend_l: { easy: [60, 'd', 1], standard: [50, 'p', 2], hard: [60, 'd', 1] },
  defend_b: { easy: [60, 'd', 1], standard: [60, 'd', 2], hard: [60, 'd', 2] },
  hold1: { easy: [60, 'd', 2], standard: [6, 'd', 2], hard: [0, 'd', 4] },
  hold3: { easy: [60, 'd', 1], standard: [60, 'd', 2], hard: [60, 'd', 2] },
  storm1: { easy: [60, 'd', 2], standard: [24, 's', 2], hard: [30, 'd', 3] },
  storm2: { easy: [60, 'd', 2], standard: [18, 'p', 2], hard: [36, 's', 3] },
  storm_c: { easy: [60, 'd', 1], standard: [60, 'd', 2], hard: [60, 'd', 2] },
  storm_j: { easy: [60, 'd', 1], standard: [60, 'd', 2], hard: [60, 'd', 2] },
};

/**
 * The Chapter 2 smoke subset (CHAPTER2.md 8.3 item 8, C7): 12 rows of LEVEL_DOC2 that each depend on a different Deep
 * Tier mechanic (casters, the unfold window, burrs, bells, the Forge mirror, Rootmaw, Gloriole, Dockbarge, Breakers
 * against a fort, a defence, both finales), none of them a sure 6 of 6. Played fresh (no cache) after any Deep Tier
 * balance or computer change (`ADVANCED.md` 11's change checklist, `TEST_PLAN.md`): unchanged code reproduces
 * LEVEL_DOC2 exactly; a row whose band moved means Chapter 2 needs a tuning pass for it.
 */
export const SMOKE2 = [
  ['hush', 'standard'], ['chalk', 'standard'], ['fathom', 'standard'], ['mirror', 'hard'], ['ladder', 'standard'],
  ['shardmere_p', 'standard'], ['amberdeep_p', 'standard'], ['firstlight_p', 'hard'], ['charter_p', 'standard'],
  ['defend3', 'standard'], ['hold', 'standard'], ['storm', 'hard'],
];

/** is `best6` inside the row's target at `level` (true for a lever row) */
export function onTarget(id, level, best6) {
  const g = GROUP[id];
  if (!g) return true;
  const [lo, hi] = TARGETS2[g][level];
  return best6 >= lo - 1e-9 && best6 <= hi + 1e-9;
}

// ---------------------------------------------------------------- policies (8.3 item 6)

/**
 * route: systems to take in order (the first with a legal operation is fought; `wait[id]` holds a system back until
 * that voice has spoken, so taking it moves trust); relay: the relay choice ('light' | 'dark' | 'proof': dark while
 * favour stays 1 for Swear, else light; after the Hearing always dark); ledger: 'hand' | 'keep' | 'auto' (keep while favour is 2 or more); hearing: 'swear' (plead at favour 0) | 'refuse' | 'plead';
 * compacts: voices to sign as soon as allowed; ending: the ending it decides for when offered; finale: when it takes
 * the finale ('ready' when its ending's gate holds, or the route is done, or turn `late`).
 */
// more: systems a policy takes, in order, once its route is done and while its finale is not open yet (Act III waits
// for the end of turn 8, 12.3 #36): a player with turns to wait fights rather than standing by
export const POLICIES2 = {
  charter: { route: ['plumb', 'cullet', 'gall', 'chalk', 'quill', 'hush'], more: ['fathom', 'mirror', 'shardmere'], relay: 'light', hearing: 'swear', ledger: 'hand', compacts: [], ending: 'well', late: 14 },
  measure: { route: ['plumb', 'cullet', 'quill', 'hush', 'spindle', 'gall', 'chalk', 'fathom', 'mirror'], relay: 'dark', hearing: 'refuse', ledger: 'hand', compacts: ['burl', 'orune'], ending: 'measure', late: 16, walk: true, wait: { gall: 'burl', fathom: 'burl', chalk: 'orune', mirror: 'orune', spindle: 'burl' } },
  breaking: { route: ['plumb', 'cullet', 'gall', 'chalk', 'ladder', 'fathom', 'mirror'], relay: 'dark', hearing: 'refuse', ledger: 'keep', compacts: [], ending: 'breaking', late: 16 },
  charter_breaking: { route: ['plumb', 'cullet', 'gall', 'chalk', 'quill', 'hush', 'fathom', 'mirror'], more: ['shardmere'], relay: 'proof', hearing: 'swear', ledger: 'auto', compacts: [], ending: 'breaking', late: 16 },
  conqueror: { route: ['plumb', 'cullet', 'quill', 'gall', 'chalk', 'hush', 'spindle', 'ladder', 'fathom', 'mirror', 'shardmere', 'amberdeep', 'firstlight', 'charter'], relay: 'light', hearing: 'refuse', ledger: 'hand', compacts: [], ending: 'breaking', late: 18 },
  rush: { route: ['cullet', 'gall', 'chalk'], more: ['plumb', 'quill', 'hush', 'fathom', 'mirror', 'shardmere'], relay: 'dark', hearing: 'refuse', ledger: 'hand', compacts: [], ending: 'well', late: 0 },
  drifter: { route: ['plumb', 'cullet', 'gall', 'chalk'], more: ['quill', 'hush', 'shardmere', 'mirror', 'fathom'], relay: 'dark', hearing: 'plead', ledger: 'keep', compacts: [], ending: 'well', late: 12, buy: false },
};
const BUY = ['jackrigs', 'crane', 'weapons', 'armor', 'slips', 'crews', 'barrels', 'fuses', 'anchors', 'burners', 'forward'];

const finaleOp = (ops) => ops.find((o) => o.op === 'hold' || (o.op === 'assault' && o.sys === 'crown'));
function finaleReady(s, pol) {
  if (pol.ending === 'measure') return s.voices.burl.compact && s.voices.orune.compact;
  if (pol.ending === 'breaking') return endings({ ...s, flags: { ...s.flags, finale: 'storm' } }).includes('breaking');
  return true;
}

/** The policy's Hearing button, when the Hearing is due (Swear falls back to Plead, Plead to Swear, both to Refuse). */
export function hearingTurn(s, pol) {
  if (!s.flags.hearingDue) return s;
  let c = pol.hearing;
  if (c === 'swear' && hearingBlocked(s, 'swear')) c = hearingBlocked(s, 'plead') ? 'refuse' : 'plead';
  if (c === 'plead' && hearingBlocked(s, 'plead')) c = hearingBlocked(s, 'swear') ? 'refuse' : 'swear';
  return applyFree(s, { a: 'hearing', choice: c }).state;
}

/**
 * The Detachment's order (5.8, C6): march next to the route's next target (or the Crown once the route is done) so it
 * can join that battle; when it already stands there (or cannot march), take a system the policy does not mean to fight
 * itself (a route system may wait for a voice), as C2's policy did.
 */
function detachTurn(s, pol, tryFree) {
  const d = s.detachment;
  const goal = pol.route.find((id) => s.sys[id].owner !== 'P') || (pol.more || []).find((id) => s.sys[id].owner !== 'P') || 'crown';
  const by = (id) => id === goal || neighboursOf(s, goal).includes(id);
  if (!by(d.at)) {
    const reach = detachReach(s);
    const to = Object.keys(reach).find(by) || Object.keys(reach).sort((a, b) => reach[b] - reach[a])[0];
    if (to && tryFree({ a: 'detach', order: 'move', sys: to })) return;
  }
  if (s.turn < RULES.detachFrom) return;
  for (const id of SYSTEM_IDS) {
    if (s.sys[id].owner === 'P' || LINE.includes(id) || pol.route.includes(id)) continue;
    const out = detachOutcome(s, 'take', id);
    if (!out.blocked && tryFree({ a: 'detach', order: 'take', sys: id })) return;
  }
}

/** The free actions every policy takes before its operation (phase 'orders'). */
export function policyFree(state, pol) {
  let s = state;
  const tryFree = (a) => { try { s = applyFree(s, a).state; return true; } catch { return false; } };
  s = hearingTurn(s, pol);
  // a Compact closes assaults on that people's systems: take the route's open systems of theirs first (the relays to
  // dark), then sign
  const ops0 = legalOps(s);
  const takeFirst = (pw) => pol.route.some((id) => s.sys[id].owner === pw && !(pol.wait && pol.wait[id] && !s.voices[pol.wait[id]].spoke)
    && ops0.some((o) => o.sys === id && o.op === 'assault'));
  for (const who of pol.compacts) if (!compactBlocked(s, who) && !takeFirst(who === 'burl' ? 'T' : 'L')) tryFree({ a: 'compact', who });
  if (pol.buy !== false) for (const it of BUY) if (!buyBlocked(s, it)) { tryFree({ a: 'buy', item: it }); break; }
  if (s.patience.have && s.patience.hull < 50 && s.patience.dock === 0 && s.cores > 3) tryFree({ a: 'refit' });
  const tgt = pol.route.find((id) => s.sys[id].owner !== 'P');
  if (tgt && !reconBlocked(s, tgt)) tryFree({ a: 'recon', sys: tgt });
  if (s.detachment.have) detachTurn(s, pol, tryFree);
  return s;
}

/**
 * The policy's free actions and operation for this turn (phase 'orders'). Returns { state, op, why }; `op` has its
 * toggles set and is legal in the returned state.
 */
export function policyTurn2(state, pol, marksOf = null) {
  let s = policyFree(state, pol);
  const ops = legalOps(s);
  const relief = !!reliefOffer(s);
  const toggles = (o, marks) => settleToggles(s, {
    op: o.op, sys: o.sys, relief, patience: !!o.can.patience, join: !!o.can.join,
    host: o.can.burl ? 'burl' : o.can.orune ? 'orune' : null, reserve: s.reserves > 0 && (marks >= 3 || o.op === 'hold' || o.sys === 'crown'),
  });
  const mk = (o) => (marksOf ? marksOf(s, { op: o.op, sys: o.sys }) : 2);
  // strikes that will land: post Reserves, else defend
  for (const k of s.pending.strikes) {
    if (k.done || s.sys[k.tgt].owner !== 'P' || strikeOutcome(s, k) !== 'fall') continue;
    const need = k.S - s.sys[k.tgt].gar;
    if (need > s.reserves) continue;
    for (let i = 0; i < need && canPost(s, k.tgt); i++) s = applyFree(s, { a: 'post', sys: k.tgt }).state;
  }
  const ops2 = legalOps(s);
  const fin = finaleOp(ops2);
  // 'proof': before the Hearing, a relay is taken only while darking it keeps favour 1 for Swear (else it waits for the
  // turn-11 Hearing)
  const waits = (id) => (pol.wait && pol.wait[id] && !s.voices[pol.wait[id]].spoke)
    || (pol.relay === 'proof' && LINE.includes(id) && s.board === 'board' && s.favour < 2);
  const open = (id) => s.sys[id].owner !== 'P' && !waits(id) && ops2.some((o) => o.sys === id && (o.op === 'assault' || o.op === 'relieve' || o.op === 'walk'));
  let target = pol.route.find(open);
  if (!target) target = (pol.more || []).find(open);
  if (fin && (finaleReady(s, pol) && (!target || s.turn >= pol.late))) return { state: s, op: toggles(fin, 4), why: 'finale' };
  const falling = s.pending.strikes.filter((k) => !k.done && s.sys[k.tgt].owner === 'P' && strikeOutcome(s, k) === 'fall');
  if (falling.length) {
    const d = ops2.find((o) => o.op === 'defend' && o.sys === falling[0].tgt);
    if (d) return { state: s, op: toggles(d, mk(d)), why: 'strike' };
  }
  if (target) {
    const cands = ops2.filter((o) => o.sys === target && (o.op === 'assault' || o.op === 'relieve' || o.op === 'walk'));
    const o = (pol.walk && cands.find((c) => c.op === 'walk')) || cands.find((c) => c.op !== 'walk') || cands[0];
    return { state: s, op: toggles(o, mk(o)), why: 'route' };
  }
  if (fin && s.turn >= pol.late) return { state: s, op: toggles(fin, 4), why: 'finale' };
  const fort = ops2.filter((o) => o.op === 'fortify').sort((a, b) => s.sys[a.sys].gar - s.sys[b.sys].gar)[0];
  void ops;
  return { state: s, op: fort ? { op: 'fortify', sys: fort.sys } : { op: 'standby' }, why: 'idle' };
}

/** the choices of a debrief: relay, Ledger, refit (their events go to `events` when given) */
function debrief(s, pol, events = null) {
  const free = (a) => { const r = applyFree(s, a); if (events) events.push(...r.events); return r.state; };
  if (s.flags.relayPending) {
    const c = pol.relay === 'proof' ? (s.board !== 'board' || s.favour >= 2 ? 'dark' : 'light') : pol.relay;
    s = free({ a: 'relay', choice: c });
  }
  if (s.flags.ledgerPending) s = free({ a: 'ledger', choice: pol.ledger === 'auto' ? (s.favour >= 2 ? 'keep' : 'hand') : pol.ledger });
  if (s.flags.refitPending) {
    const pick = ['flak', 'crane', 'magazine'].find((r) => !s.patience.refits.includes(r));
    s = free({ a: 'refitPick', choice: pick });
  }
  return hearingTurn(s, pol);
}

/**
 * Play one whole Chapter 2 campaign. `decide(setup, card, ctx)` returns a battle payload (forced mode passes one that
 * always wins; it gets (setup, card)). onState(state) receives the final state; onTurn(state, report) each turn's
 * report; onStep(kind, state, data) every step for the teaching test: 'orders' (state after the free actions, data
 * { op }), 'battle' (data { card, result, setup }), 'debrief' (data { beats, events }: the result's and the debrief choices'),
 * 'enemy' (data { events }). Returns { policy, canon, seed, finished, turns, ending, log, final }.
 */
export function playCampaign2(name, seed, { canon = 'watch', level = 'standard', turns = 24, decide = null, legacy = null, onState = null, onTurn = null, onStep = null } = {}) {
  const pol = POLICIES2[name];
  if (!pol) throw new Error(`unknown policy ${name}`);
  const L = legacy || canonLegacy(canon, { level, seed });
  let s = newCampaign2(seed, { legacy: L, level });
  const log = [];
  // forced wins: the battle's admitted enemy mechanic counts as met (a played battle marks it from its events)
  const play = decide || ((setup, card) => ({
    won: true, ticks: 6000, seen: card.offered.filter((t) => ENEMY_TAGS.includes(t) && (card.kind === 'hold' || card.kind === 'storm' || t === card.new)),
    ...(card.you.patience !== null ? { tagged: { patience: { n: 1, alive: 1, pct: card.you.patience } } } : {}),
  }));
  const pv = provingBattle(s);
  const pr = play(pv.setup, pv.card, { proving: true });
  s = finishProving(s, { won: !!pr.won }).state;
  let prev = [];
  const firstBuy = []; // the first Workshop purchase (8.3: no first purchase in more than half of the runs)
  while (s.turn <= turns && s.phase !== 'done') {
    const rep = reportFor(s, prev);
    s = { ...rep.state, phase: 'orders' };
    if (onTurn) onTurn(s, rep);
    const was = { done: s.workshop.done.slice(), up: { ...s.up } };
    const t = policyTurn2(s, pol);
    s = t.state;
    if (onStep) onStep('orders', s, { op: t.op });
    if (!firstBuy.length) {
      const item = s.workshop.done.find((id) => !was.done.includes(id)) || (s.up.w > was.up.w ? 'weapons' : s.up.a > was.up.a ? 'armor' : null);
      if (item) firstBuy.push(item);
    }
    const entry = { turn: s.turn, op: t.op.op, sys: t.op.sys || null, why: t.why, beat: rep.beat };
    const L2 = launch(s, t.op);
    s = L2.state;
    if (BATTLE_OPS.includes(t.op.op)) {
      const r = play(L2.setup, L2.card, { turn: s.turn });
      Object.assign(entry, { kind: L2.card.kind, marks: L2.card.threat.marks, you: L2.card.you.strength, them: L2.card.them.strength, new: L2.card.new, won: !!r.won, ticks: r.ticks, patience: t.op.patience ? (r.tagged && r.tagged.patience ? r.tagged.patience.pct : null) : undefined });
      // 6.3: a finale admits every leftover tag; the teaching test fails a route that reaches one with more than one.
      // The finale's own goal kind (survive at The Last Draw, destroy at Storm the Crown) is its lesson, not a leftover
      // (12.3 #37 (a)): `leftover` leaves it out
      if (L2.card.kind === 'hold' || L2.card.kind === 'storm') {
        entry.unseen = L2.card.offered.slice();
        entry.leftover = entry.unseen.filter((t) => t !== (L2.card.kind === 'hold' ? 'survive' : 'destroy'));
      }
      if (onStep) onStep('battle', s, { card: L2.card, result: r, setup: L2.setup });
      const ar = applyResult(s, r);
      const dev = ar.events.slice();
      s = debrief(ar.state, pol, dev);
      entry.beats = ar.beats;
      if (onStep) onStep('debrief', s, { beats: ar.beats, events: dev });
    }
    log.push(entry);
    if (s.phase === 'decision') {
      const ends = endings(s);
      s = applyFree(s, { a: 'decide', ending: ends.includes(pol.ending) ? pol.ending : ends[ends.length - 1] }).state;
      break;
    }
    const e = enemyPhase(s);
    s = e.state;
    prev = e.events;
    if (onStep) onStep('enemy', s, { events: prev });
    for (const ev of prev) if (ev.k === 'strike' && ev.outcome === 'fallen') log.push({ turn: s.turn - 1, lost: ev.tgt, power: ev.power });
  }
  const finished = s.phase === 'done';
  if (onState) onState(s);
  return {
    policy: name, canon: L.ending, seed, finished, turns: finished ? s.record.finalTurn : s.turn - 1, ending: s.flags.ending, log,
    final: {
      battles: s.record.battles, defeats: s.record.defeats, reliefs: s.record.reliefs, board: s.board, proof: s.proof, favour: s.favour,
      cores: s.cores, earned: s.record.earned | 0, draw: s.draw.level, compacts: [s.voices.burl.compact && 'burl', s.voices.orune.compact && 'orune'].filter(Boolean),
      workshop: s.workshop.done.slice(1), up: { ...s.up }, patience: s.patience.have ? s.patience.hull : null, medal: finished ? medal(s).medal : null,
      own: SYSTEM_IDS.filter((id) => s.sys[id].owner === 'P'), firstBuy,
    },
  };
}

/** A battle decider that plays the battle with the stand-in ('better': default, then patient). */
export function playedDecider({ max = 35, profile = 'better', stand = 'full' } = {}) {
  return (setup, card) => {
    const tries = profile === 'better' ? profilesFor(setup, card) : [profile];
    let r = null;
    for (const p of tries) {
      r = runBattle2(setup, card, { profile: p, max, stand });
      if (r.result === 'win') break;
    }
    return r.payload;
  };
}

/**
 * The stand-in profiles tried on a battle (the better one counts, 8.2): default and patient, and the siege profile
 * (holds its first attack until two Breakers stand, siegeWait 2) where you field Breakers against a Fortress or a
 * Citadel, or at the Crown (8.3 item 2).
 */
export function profilesFor(setup, card) {
  const mine = setup.scenario.seats[0];
  const breakers = (mine.roster || []).includes('f_breaker') || (mine.units || []).some((u) => u[0] === 'f_breaker');
  const fortress = card && (card.fort === 'Fortress' || card.fort === 'Citadel' || card.kind === 'storm');
  return breakers && fortress ? ['default', 'patient', 'siege'] : ['default', 'patient'];
}
const PINNACLES = ['f_dock', 't_rootmaw', 'l_lode'];
/** a battle with a pinnacle on either side (Patience included) is measured on more seeds (8.3 item 5) */
export const hasPinnacle = (setup) => setup.scenario.seats.some((k) => (k.units || []).some((u) => PINNACLES.includes(u[0])));

/**
 * A fingerprint of a battle's kits: map, seats, computer levels, the seat kits, the scripts and the goal (Chapter 1's
 * kitHash plus the scenario parts Chapter 2 adds). Part of the odds cache key, so a change to a table replays exactly
 * the battles it touches. The battle seed is left out.
 */
export function kitHash2(setup) {
  const sc = setup.scenario;
  const text = JSON.stringify([setup.map, setup.players.map((p) => [p.faction, p.team, p.ai]), sc.seats, sc.cmds || null, sc.goal || null]);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

// ---------------------------------------------------------------- workers

async function pool(tasks, jobs, data, onResult) {
  const n = Math.max(1, Math.min(jobs, tasks.length));
  if (!tasks.length) return;
  let next = 0;
  await Promise.all(Array.from({ length: n }, () => new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { ...data, cs2: true } });
    const feed = () => { if (next < tasks.length) w.postMessage(tasks[next++]); else w.terminate().then(resolve); };
    w.on('message', (r) => { onResult(r); feed(); });
    w.on('error', reject);
    feed();
  })));
}

/** a worker's copy of the tuning levers (the `tune` search moves TUNE2 in the main thread and sends it along) */
function syncTune2(data) {
  if (!data.tune2) return;
  for (const k of Object.keys(TUNE2)) delete TUNE2[k];
  Object.assign(TUNE2, JSON.parse(JSON.stringify(data.tune2)));
}

function work(data, t) {
  syncTune2(data);
  if (data.kind === 'odds') {
    const row = ODDS_ROWS.find((r) => r.id === t.id);
    const { setup, card } = rowBattle(row, { level: t.level, seed: t.seed });
    const r = runBattle2(setup, card, { profile: t.profile, max: data.max, stand: t.stand });
    return { ...t, result: r.result, ticks: r.ticks, skipped: r.skipped, patience: r.payload.tagged && r.payload.tagged.patience ? r.payload.tagged.patience.pct : null, seen: r.payload.seen };
  }
  if (data.kind === 'battle') {
    const row = ROWS.find((r) => r.id === t.id);
    const { setup, card } = rowBattle(row, { level: t.level, seed: t.seed });
    const r = runBattle2(setup, card, { profile: data.profile, max: data.max });
    return { id: t.id, level: t.level, seed: t.seed, result: r.result, ticks: r.ticks, skipped: r.skipped, patience: r.payload.tagged && r.payload.tagged.patience ? r.payload.tagged.patience.pct : null, seen: r.payload.seen };
  }
  const decide = data.forced ? null : playedDecider({ max: data.max, stand: data.stand || STAND_OF[data.level] });
  return playCampaign2(t.policy, t.seed, { canon: t.canon, level: data.level, turns: data.turns, decide });
}

// ---------------------------------------------------------------- command line

function args(argv) {
  const opt = (name, def) => { const i = argv.indexOf(`--${name}`); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : def; };
  const list = (name, def) => String(opt(name, def)).split(',').filter(Boolean);
  return { opt, list, flag: (n) => argv.includes(`--${n}`), jobs: Math.max(1, Math.min(2, Number(opt('jobs', 1)))) };
}

async function mainBattles(argv) {
  const { opt, list, jobs } = args(argv);
  const rows = list('rows', ROWS.map((r) => r.id).join(','));
  const levels = list('levels', 'standard');
  const seeds = list('seeds', '1,2').map(Number);
  const tasks = [];
  for (const id of rows) for (const level of levels) for (const seed of seeds) tasks.push({ id, level, seed });
  const out = [];
  const t0 = performance.now();
  const data = { kind: 'battle', profile: opt('profile', 'default'), max: Number(opt('max', 35)) };
  if (jobs <= 1) for (const t of tasks) out.push(work(data, t));
  else await pool(tasks, jobs, data, (r) => out.push(r));
  console.log('row          level     marks  you    them   new        wins  band  ticks(avg)  patience  seen');
  const table = [];
  for (const id of rows) for (const level of levels) {
    const rs = out.filter((r) => r.id === id && r.level === level);
    const { card } = rowBattle(ROWS.find((r) => r.id === id), { level, seed: 1 });
    const wins = rs.filter((r) => r.result === 'win').length;
    const band = bandOf(wins, rs.length);
    const avg = rs.length ? Math.round(rs.reduce((n, r) => n + r.ticks, 0) / rs.length) : 0;
    const pat = rs.filter((r) => r.patience !== null).map((r) => r.patience);
    const seen = [...new Set(rs.flatMap((r) => r.seen || []))].sort();
    const unf = rs.filter((r) => r.result === 'unfinished').length;
    table.push({ id, level, marks: card.threat.marks, you: card.you.strength, them: card.them.strength, new: card.new, wins, n: rs.length, unf, band, ticks: avg, patience: pat, seen, skipped: rs.reduce((n, r) => n + r.skipped, 0) });
    console.log(`${id.padEnd(12)} ${level.padEnd(9)} ${String(card.threat.marks).padEnd(6)} ${String(card.you.strength).padEnd(6)} ${String(card.them.strength).padEnd(6)} ${String(card.new || '-').padEnd(10)} ${`${wins}/${rs.length}${unf ? ` (${unf}u)` : ''}`.padEnd(5)} ${String(band).padEnd(5)} ${clock(avg).padEnd(11)} ${(pat.join(',') || '-').padEnd(9)} ${seen.join(',') || '-'}`);
  }
  const within = table.filter((r) => Math.abs(r.band - r.marks) <= 1).length;
  console.log(`\nmarks within one band of the stand-in: ${within} of ${table.length}; scenarioSkipped ${table.reduce((n, r) => n + r.skipped, 0)}; ${Math.round((performance.now() - t0) / 1000)} s`);
  const json = opt('json', null);
  if (json) { writeFileSync(json, JSON.stringify(table, null, 1)); console.log(`saved ${json}`); }
}

// ---- odds (8.3: the tuning passes)

const WORDS = ['Favourable', 'Even', 'Hard', 'Desperate'];
/** the better profile's wins scaled to 6 (and its band) of one row's games */
export function tally2(rs) {
  const by = {};
  for (const r of rs) (by[r.profile] ||= { wins: 0, n: 0, unf: 0 }), by[r.profile].n++, (r.result === 'win' && by[r.profile].wins++), (r.result === 'unfinished' && by[r.profile].unf++);
  let best = null, best6 = -1;
  for (const p of Object.keys(by)) { const v = (by[p].wins * 6) / by[p].n; if (v > best6) { best6 = v; best = { profile: p, ...by[p] }; } }
  return { by, best, best6, band: best ? bandOf(best.wins, best.n) : null };
}

/** read an odds cache (JSON lines) into a map key|seed|profile|max -> record */
export function readCache(file) {
  const have = new Map();
  if (!file || !existsSync(file)) return have;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    have.set(`${r.key}|${r.seed}|${r.profile}|${r.max}`, r);
  }
  return have;
}

/**
 * The measured table: for each row and level its card (marks, formula, override, strengths), the games of each profile
 * on the wanted seeds, the better profile's band and 8.2's target. Plays only the games the cache lacks.
 */
export async function oddsTable({ rows, levels, seeds, pinnSeeds, stand = null, max = 35, cache = null, jobs = 1, log = console.log, play = true }) {
  const specs = [];
  for (const row of rows) for (const level of levels) {
    const { setup, card } = rowBattle(row, { level, seed: 1 });
    const st = stand || STAND_OF[level];
    const key = `${row.id}@${level}#${kitHash2(setup)}@${st}`;
    const sd = hasPinnacle(setup) ? pinnSeeds : seeds;
    specs.push({ row, id: row.id, level, stand: st, key, card, seeds: sd, profiles: profilesFor(setup, card) });
  }
  const have = readCache(cache);
  const tasks = [];
  for (const sp of specs) for (const profile of sp.profiles) for (const seed of sp.seeds) {
    if (!have.has(`${sp.key}|${seed}|${profile}|${max}`)) tasks.push({ id: sp.id, level: sp.level, stand: sp.stand, key: sp.key, profile, seed });
  }
  log(`${specs.length} rows, ${tasks.length} games to play (${have.size} cached games on file)`);
  if (!play) tasks.length = 0;
  const t0 = performance.now();
  let n = 0;
  const done = (r) => {
    const rec = { key: r.key, id: r.id, level: r.level, stand: r.stand, profile: r.profile, seed: r.seed, max, result: r.result, ticks: r.ticks, patience: r.patience, seen: r.seen, skipped: r.skipped };
    have.set(`${rec.key}|${rec.seed}|${rec.profile}|${max}`, rec);
    if (cache) appendFileSync(cache, `${JSON.stringify(rec)}\n`);
    if (++n % 50 === 0) log(`  ${n}/${tasks.length} games, ${Math.round((performance.now() - t0) / 1000)} s`);
  };
  const wd = { kind: 'odds', max, tune2: JSON.parse(JSON.stringify(TUNE2)) };
  if (jobs <= 1) for (const t of tasks) done(work(wd, t));
  else await pool(tasks, jobs, wd, done);
  return specs.map((sp) => {
    const rs = [];
    for (const profile of sp.profiles) for (const seed of sp.seeds) { const r = have.get(`${sp.key}|${seed}|${profile}|${max}`); if (r) rs.push(r); }
    const t = tally2(rs);
    const c = sp.card;
    return {
      id: sp.id, level: sp.level, stand: sp.stand, group: GROUP[sp.id] || null, marks: c.threat.marks, formula: c.threat.formula, override: c.threat.override,
      you: c.you.strength, them: c.them.strength, new: c.new, key: c.key, ...t, target: onTarget(sp.id, sp.level, t.best6),
      ticks: rs.length ? Math.round(rs.reduce((a, r) => a + r.ticks, 0) / rs.length) : 0,
      seen: [...new Set(rs.flatMap((r) => r.seen || []))].sort(), skipped: rs.reduce((a, r) => a + (r.skipped | 0), 0),
      patience: rs.filter((r) => r.patience !== null && r.patience !== undefined).map((r) => r.patience),
    };
  });
}

const wl = (x) => (x ? `${x.wins}-${x.n - x.wins}${x.unf ? `(${x.unf}u)` : ''}` : '-');

async function mainOdds(argv) {
  const { opt, list, flag, jobs } = args(argv);
  const filter = argv[1] && !argv[1].startsWith('--') ? new RegExp(argv[1]) : null;
  let rows = ODDS_ROWS;
  if (filter) rows = rows.filter((r) => filter.test(r.id));
  const levels = list('levels', 'easy,standard,hard');
  const seeds = list('seeds', '1,2,3,4,5,6').map(Number);
  const pinnSeeds = list('pinn-seeds', '1,2,3,4,5,6,7,8,9,10').map(Number);
  const max = Number(opt('max', 35));
  const t0 = performance.now();
  const table = await oddsTable({ rows, levels, seeds, pinnSeeds, stand: opt('stand', null), max, cache: opt('cache', null), jobs });
  console.log('\nrow           level    stand  marks(f)  you   them  new       default  patient  siege   best  band  target      ticks  seen');
  for (const r of table) {
    const g = r.group ? `${r.group}${r.target ? '' : '!'}` : '-';
    console.log(`${r.id.padEnd(13)} ${r.level.padEnd(8)} ${r.stand.padEnd(6)} ${`${r.marks}(${r.formula}${r.override ? 'o' : ''})`.padEnd(9)} ${String(r.you).padEnd(5)} ${String(r.them).padEnd(5)} ${String(r.new || '-').padEnd(9)} ${wl(r.by.default).padEnd(8)} ${wl(r.by.patient).padEnd(8)} ${wl(r.by.siege).padEnd(7)} ${r.best6.toFixed(1).padEnd(5)} ${String(r.band).padEnd(5)} ${(Math.abs(r.band - r.marks) <= 1 ? '' : 'MARKS ') + g}`.padEnd(150) + `${clock(r.ticks)}  ${r.seen.join(',')}`);
  }
  const within = table.filter((r) => Math.abs(r.band - r.marks) <= 1).length;
  console.log(`\nmarks within one band of the stand-in: ${within} of ${table.length} (${Math.round((100 * within) / table.length)} %, target 95 %); scenarioSkipped ${table.reduce((a, r) => a + r.skipped, 0)}`);
  for (const level of levels) {
    const ts = table.filter((r) => r.level === level && r.group);
    const miss = ts.filter((r) => !r.target);
    console.log(`${level}: ${ts.length - miss.length} of ${ts.length} rows on 8.2's target${miss.length ? `; outside: ${miss.map((r) => `${r.id} ${r.best6.toFixed(1)} (want ${TARGETS2[r.group][level].join('-')})`).join(', ')}` : ''}`);
  }
  if (flag('emit')) {
    console.log('\n// overrides for ch2/overrides.js (formula two or more bands from the measured band)');
    for (const r of table) {
      if (Math.abs(r.formula - r.band) < 2 || !r.key) continue;
      console.log(`  ${JSON.stringify(r.key)}: { marks: ${r.band}, note: 'measured ${wl(r.best)} ${r.best.profile}, ${r.stand} (campaignsim2 odds)' }, // ${r.id} ${r.level}`);
    }
  }
  if (flag('doc')) {
    console.log('\n// LEVEL_DOC2 entries (row: { level: [best of 6 x 10, profile, marks] })');
    const by = {};
    for (const r of table) (by[r.id] ||= {})[r.level] = [Math.round(r.best6 * 10), r.best ? r.best.profile[0] : '-', r.marks];
    for (const [id, v] of Object.entries(by)) console.log(`  ${id}: { ${Object.entries(v).map(([l, [b, p, m]]) => `${l}: [${b}, '${p}', ${m}]`).join(', ')} },`);
  }
  console.log(`${Math.round((performance.now() - t0) / 1000)} s`);
  const json = opt('json', null);
  if (json) { writeFileSync(json, JSON.stringify(table, null, 1)); console.log(`saved ${json}`); }
}

// ---- smoke (8.3 item 8: the 12-row subset for Deep Tier's change checklist)

async function mainSmoke(argv) {
  const { opt, jobs } = args(argv);
  const t0 = performance.now();
  const out = [];
  for (const level of ['easy', 'standard', 'hard']) {
    const rows = SMOKE2.filter(([, l]) => l === level).map(([id]) => ODDS_ROWS.find((r) => r.id === id));
    if (!rows.length) continue;
    // no cache unless asked: the point is to replay the games with today's simulation and computer
    out.push(...await oddsTable({ rows, levels: [level], seeds: [1, 2, 3, 4, 5, 6], pinnSeeds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], cache: opt('cache', null), jobs }));
  }
  let same = 0, moved = 0;
  console.log('\nrow           level     recorded       now            band');
  for (const r of out) {
    const [w10, p, marks] = LEVEL_DOC2[r.id][r.level];
    const was = bandOf(w10, 60), now = r.band;
    const exact = Math.round(r.best6 * 10) === w10 && r.marks === marks;
    if (exact) same++;
    if (was !== now) moved++;
    console.log(`${r.id.padEnd(13)} ${r.level.padEnd(9)} ${`${(w10 / 10).toFixed(1)} ${p} m${marks}`.padEnd(14)} ${`${r.best6.toFixed(1)} ${r.best ? r.best.profile[0] : '-'} m${r.marks}`.padEnd(14)} ${was === now ? (exact ? 'same' : 'same band') : `MOVED ${was} -> ${now}`}`);
  }
  console.log(`\nsmoke: ${same} of ${out.length} rows exactly as recorded, ${moved} moved band (LEVEL_DOC2); ${Math.round((performance.now() - t0) / 1000)} s`);
  if (moved) process.exitCode = 1;
}

// ---- fit (8.3 item 3: the strength refit)

/** The terms the refit may move, with the values it tries (STRENGTH and THREAT of ch2/map.js). */
export const FIT_TERMS = [
  ['STRENGTH.res', [0, 50, 100, 150, 200, 300, 400]],
  ['STRENGTH.enemyRes', [0, 25, 50, 75, 100, 150, 200, 300]],
  ['STRENGTH.upgrade', [100, 150, 200, 250, 300, 400]],
  ['STRENGTH.roster.fitters', [0, 50, 100, 150, 200, 300]],
  ['STRENGTH.roster.jackrigs', [0, 50, 100, 150, 200, 300, 400]],
  ['STRENGTH.roster.crane', [0, 100, 150, 250, 350, 500, 700]],
  ['STRENGTH.roster.slips', [0, 100, 200, 300, 400]],
  ['STRENGTH.pinnacle.f_dock', [300, 500, 700, 900, 1100, 1400, 1800]],
  ['STRENGTH.pinnacle.t_rootmaw', [300, 450, 600, 800, 1000, 1300]],
  ['STRENGTH.pinnacle.l_lode', [300, 500, 750, 1000, 1300, 1600]],
  ['THREAT.base', [400, 600, 800, 1000, 1200, 1500]],
  ['THREAT.ally', [200, 400, 600, 800, 1000, 1300]],
  ['THREAT.latticeAdd', [0, 200, 400, 600, 900, 1200]],
  ['THREAT.scatteredPct', [20, 30, 45, 60, 80]],
  ['THREAT.steps.assault.0', [95, 105, 115, 125, 140]],
  ['THREAT.steps.assault.1', [130, 145, 160, 175, 190, 210]],
  ['THREAT.steps.assault.2', [170, 185, 200, 220, 240, 270]],
  ['THREAT.steps.defence.0', [90, 100, 115, 130]],
  ['THREAT.steps.defence.1', [115, 130, 145, 160]],
  ['THREAT.steps.defence.2', [135, 150, 170, 190, 220]],
];
const TERM_ROOTS = { STRENGTH, THREAT };
const getTerm = (path) => path.split('.').reduce((o, k) => o[k], TERM_ROOTS);
function setTerm(path, v) { const ks = path.split('.'); const last = ks.pop(); ks.reduce((o, k) => o[k], TERM_ROOTS)[last] = v; }

/**
 * Coordinate descent over FIT_TERMS on measured rows ({ id, level, band }): the formula's marks (overrides left out)
 * within one band of the measured band on as many rows as possible, then the fewest marks two or more off, then the
 * smallest squared miss, then the least change from today's values. Returns the best values; STRENGTH and THREAT are
 * left as they were.
 */
export function fitTerms(measured, { sweeps = 4, log = () => {} } = {}) {
  const saved = Object.fromEntries(FIT_TERMS.map(([k]) => [k, getTerm(k)]));
  const ov = { ...OVERRIDES };
  for (const k of Object.keys(OVERRIDES)) delete OVERRIDES[k];
  const cases = measured.map((m) => { const row = ODDS_ROWS.find((r) => r.id === m.id); const st = fixtureState2({ ...row.fx, level: m.level, seed: 1 }); if (row.more) row.more(st); return { ...m, state: st, op: row.op }; });
  const score = () => {
    let within = 0, far = 0, sq = 0;
    for (const c of cases) { const d = Math.abs(verdictOf(c.state, c.op).marks - c.band); if (d <= 1) within++; else far++; sq += d * d; }
    let drift = 0;
    for (const [k] of FIT_TERMS) drift += Math.abs(getTerm(k) - saved[k]) / Math.max(1, Math.abs(saved[k]));
    return [within, -far, -sq, -drift];
  };
  const better = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i]; return false; };
  try {
    let best = score();
    log(`start: within ${best[0]} of ${cases.length}, two or more off ${-best[1]}`);
    for (let sw = 0; sw < sweeps; sw++) {
      let moved = false;
      for (const [k, vals] of FIT_TERMS) {
        const cur = getTerm(k);
        let bv = cur;
        for (const v of vals) { if (v === cur) continue; setTerm(k, v); const sc = score(); if (better(sc, best)) { best = sc; bv = v; } }
        setTerm(k, bv);
        if (bv !== cur) { moved = true; log(`  sweep ${sw + 1}: ${k} ${cur} -> ${bv} (within ${best[0]}, two or more off ${-best[1]})`); }
      }
      if (!moved) break;
    }
    const out = Object.fromEntries(FIT_TERMS.map(([k]) => [k, getTerm(k)]));
    const misses = cases.map((c) => ({ id: c.id, level: c.level, band: c.band, marks: verdictOf(c.state, c.op).marks })).filter((c) => Math.abs(c.marks - c.band) > 1);
    return { values: out, within: best[0], n: cases.length, misses };
  } finally {
    for (const [k, v] of Object.entries(saved)) setTerm(k, v);
    Object.assign(OVERRIDES, ov);
  }
}

async function mainFit(argv) {
  const { opt, list } = args(argv);
  const file = opt('json', null);
  if (!file) usage();
  const table = JSON.parse(readFileSync(file, 'utf8'));
  const levels = list('levels', 'easy,standard,hard');
  const measured = table.filter((r) => levels.includes(r.level) && r.band).map((r) => ({ id: r.id, level: r.level, band: r.band }));
  const res = fitTerms(measured, { sweeps: Number(opt('sweeps', 4)), log: console.log });
  console.log(`\nfitted: within one band ${res.within} of ${res.n} (${Math.round((100 * res.within) / res.n)} %)`);
  for (const [k, v] of Object.entries(res.values)) if (v !== getTerm(k)) console.log(`  ${k}: ${getTerm(k)} -> ${v}`);
  console.log(`still two or more off: ${res.misses.map((m) => `${m.id} ${m.level} (marks ${m.marks}, band ${m.band})`).join(', ') || 'none'}`);
}

// ---- tune (8.3 item 4: one lever per row, searched)

/**
 * Search one lever of TUNE2 (`bank` percent, or `first` in ticks) for one key and level until every target row of that
 * key lands inside 8.2's target (or the bounds are reached): bisection between `lo` and `hi`, starting from today's
 * value; each value is measured with oddsTable (cached by kit, so a value already tried is free). Returns the value and
 * the rows' best6 at each value tried.
 */
export async function tuneLever({ key, level, rows, lever = 'bank', lo, hi, start = null, steps = 5, cache, jobs, log = console.log }) {
  // 'first2' (The Last Draw): the Facet's first attack at v and the broods' four minutes sooner (a probe, then the
  // wave); 'ai.<key>': a computer tune key (an economy cap)
  const aiKey = lever.startsWith('ai.') ? lever.slice(3) : null;
  const field = lever === 'first2' ? 'first' : lever;
  const row0 = (TUNE2[key] && TUNE2[key][level]) || {};
  const raw = aiKey ? (row0.ai || {})[aiKey] : row0[field];
  const cur = raw && typeof raw === 'object' ? raw.L : raw;
  const def = lever === 'bank' ? 100 : null;
  const set = (v) => {
    TUNE2[key] ||= {};
    const r = { ...(TUNE2[key][level] || {}) };
    if (aiKey) r.ai = { ...(r.ai || {}), [aiKey]: v }; else r[field] = lever === 'first2' ? { T: v - 4800, L: v } : v;
    TUNE2[key][level] = r;
  };
  const measure = async (v) => {
    if (v !== null && v !== undefined) set(v);
    const t = await oddsTable({ rows: ODDS_ROWS.filter((r) => rows.includes(r.id)), levels: [level], seeds: [1, 2, 3, 4, 5, 6], pinnSeeds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], cache, jobs, log: () => {} });
    // -1: too hard for the stand-in (make the enemy weaker), +1: too easy, 0: on target
    const dir = t.map((r) => { if (!r.group) return 0; const [a, b] = TARGETS2[r.group][level]; return r.best6 < a - 1e-9 ? -1 : r.best6 > b + 1e-9 ? 1 : 0; });
    log(`  ${key} ${level} ${lever} ${v ?? '(none)'}: ${t.map((r) => `${r.id} ${r.best6.toFixed(1)} m${r.marks}`).join(', ')}`);
    return { dir: dir.includes(-1) ? -1 : dir.includes(1) ? 1 : 0, t };
  };
  // bank and economy caps: weaker enemy = lower value; first: weaker enemy = later attack (higher value)
  const weaker = lever === 'bank' || aiKey ? -1 : 1; // cut, towerCut: weaker = a higher percent cut
  const pctLever = lever === 'cut' || lever === 'towerCut';
  if (lo === undefined || lo === null) lo = lever === 'bank' ? 30 : aiKey ? 2 : pctLever ? 0 : 3600;
  if (hi === undefined || hi === null) hi = lever === 'bank' ? 160 : aiKey ? 40 : pctLever ? 90 : 18000;
  if (pctLever && (cur ?? start) === null) start = DIFFICULTY[level].cut | 0;
  let a = lo, b = hi;
  // first: without a TUNE2 value the search starts from the card's first attack today (its first row's); that value is
  // measured as it is (no TUNE2 entry), so the cache serves it
  let v = cur ?? start ?? def;
  const r0 = v === null || v === undefined;
  if (r0) v = Math.round(rowBattle(ODDS_ROWS.find((x) => x.id === rows[0]), { level }).card.them.first / 600) * 600;
  let r = await measure(r0 ? null : v);
  for (let i = 0; i < steps && r.dir !== 0; i++) {
    if (r.dir === -1) { if (weaker < 0) b = v; else a = v; } else { if (weaker < 0) a = v; else b = v; }
    const nv = lever === 'bank' || pctLever ? Math.round((a + b) / 10) * 5 : aiKey ? Math.round((a + b) / 2) : Math.round((a + b) / 1200) * 600;
    if (nv === v) break;
    v = nv;
    r = await measure(v);
  }
  return { value: v, dir: r.dir, rows: r.t };
}

async function mainTune(argv) {
  const { opt, list, jobs } = args(argv);
  const key = opt('key', null), level = opt('level', 'standard'), lever = opt('lever', 'bank');
  if (!key) usage();
  const rows = list('rows', key);
  const num = (k) => { const v = opt(k, null); return v === null ? undefined : Number(v); }; // tuneLever's defaults per lever
  const lo = num('lo'), hi = num('hi');
  for (const kv of list('set', '')) { const [k2, l2, f2, v2] = kv.split(':'); TUNE2[k2] ||= {}; TUNE2[k2][l2] = { ...(TUNE2[k2][l2] || {}), [f2]: Number(v2) }; }
  const res = await tuneLever({ key, level, rows, lever, lo, hi, steps: Number(opt('steps', 5)), cache: opt('cache', null), jobs });
  console.log(`TUNE2.${key}.${level}.${lever} = ${JSON.stringify(TUNE2[key][level])} (${res.dir === 0 ? 'on target' : res.dir < 0 ? 'still too hard' : 'still too easy'})`);
}

function campaignLine(c, verbose) {
  const f = c.final;
  let line = `${c.policy.padEnd(17)} ${c.canon.padEnd(8)} seed ${c.seed}: ${c.finished ? `${c.ending} in ${c.turns}` : `unfinished after ${c.turns}`};`
    + ` ${f.battles} battles, ${f.defeats} lost; road ${f.board}, proof ${f.proof}, draw ${f.draw}, cores ${f.cores} (earned ${f.earned}), compacts ${f.compacts.join('+') || '-'},`
    + ` workshop ${f.workshop.join('+') || '-'} w${f.up.w}a${f.up.a} (first ${f.firstBuy[0] || '-'}), medal ${f.medal || '-'}`;
  const fin = c.log.find((e) => e.unseen);
  if (fin) line += `; unseen at the finale ${fin.unseen.length}${fin.unseen.length ? ` (${fin.unseen.join(',')})` : ''}, leftover ${fin.leftover.length}`;
  if (verbose) for (const e of c.log) line += `\n    T${e.turn} ${e.lost ? `lost ${e.lost} to ${e.power}` : `${e.op} ${e.sys || ''}${e.kind ? ` (${e.kind}, marks ${e.marks}, new ${e.new || '-'}) ${e.won ? 'won' : 'lost'}${e.patience != null ? ` patience ${e.patience}` : ''}` : ''} ${e.why}`}`;
  return line;
}

async function mainPolicy(argv) {
  const { opt, list, flag, jobs } = args(argv);
  const names = argv[1] === 'all' ? Object.keys(POLICIES2) : String(argv[1] || '').split(',');
  if (!names.every((n) => POLICIES2[n])) usage();
  const canons = list('canon', CANON_IDS.join(','));
  const seeds = list('seeds', '1').map(Number);
  const data = { kind: 'policy', forced: flag('forced'), level: opt('level', 'standard'), turns: Number(opt('turns', 24)), max: Number(opt('max', 35)), stand: opt('stand', null) };
  const tasks = [];
  for (const policy of names) for (const canon of canons) for (const seed of seeds) tasks.push({ policy, canon, seed });
  const out = [];
  const t0 = performance.now();
  const verbose = argv.includes('-v');
  const done = (c) => { out.push(c); console.log(campaignLine(c, verbose)); };
  if (jobs <= 1 || data.forced) for (const t of tasks) done(work(data, t));
  else await pool(tasks, jobs, data, done);
  console.log('');
  for (const name of names) {
    const cs = out.filter((c) => c.policy === name);
    const fin = cs.filter((c) => c.finished);
    const avg = (f, l) => (l.length ? (l.reduce((n, c) => n + f(c), 0) / l.length).toFixed(1) : '-');
    console.log(`${name}: finished ${fin.length} of ${cs.length}; turns avg ${avg((c) => c.turns, fin)}; battles avg ${avg((c) => c.final.battles, cs)}, lost avg ${avg((c) => c.final.defeats, cs)}; cores earned avg ${avg((c) => c.final.earned, cs)}; endings ${fin.map((c) => c.ending).join(',') || '-'}`);
  }
  const first = {};
  for (const c of out) { const k = c.final.firstBuy[0] || '-'; first[k] = (first[k] || 0) + 1; }
  console.log(`first Workshop purchase: ${Object.entries(first).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')} (of ${out.length}; 8.3: none above half)`);
  if (flag('doc')) {
    console.log('\n// LEVEL_DOC2 entries (row: { level: [best of 6 x 10, profile, marks] })');
    const by = {};
    for (const r of table) (by[r.id] ||= {})[r.level] = [Math.round(r.best6 * 10), r.best ? r.best.profile[0] : '-', r.marks];
    for (const [id, v] of Object.entries(by)) console.log(`  ${id}: { ${Object.entries(v).map(([l, [b, p, m]]) => `${l}: [${b}, '${p}', ${m}]`).join(', ')} },`);
  }
  console.log(`${Math.round((performance.now() - t0) / 1000)} s`);
  const json = opt('json', null);
  if (json) { writeFileSync(json, JSON.stringify(out)); console.log(`saved ${json}`); }
}

function usage() {
  console.log('usage: node scripts/campaignsim2.mjs odds [row regexp] [--levels easy,standard,hard] [--seeds 1-6 list] [--pinn-seeds 1..10] [--stand full|casual] [--cache f.jsonl] [--json out.json] [--emit] [--doc] [--jobs 2]\n'
    + '       node scripts/campaignsim2.mjs fit --json odds.json [--levels ...] [--sweeps 4]\n'
    + '       node scripts/campaignsim2.mjs tune --key <system|kind> --level L [--rows a,b] [--lever bank|first|first2|cut|towerCut|ai.<key>] [--lo n --hi n] [--cache f] [--jobs 2]\n'
    + '       node scripts/campaignsim2.mjs smoke [--jobs 2]\n'
    + '       node scripts/campaignsim2.mjs battles [--rows a,b] [--levels easy,standard,hard] [--seeds 1,2] [--profile default|patient|siege] [--jobs 2]\n'
    + '       node scripts/campaignsim2.mjs policy <name,...|all> [--canon watch,well,closing] [--seeds 1] [--level standard] [--forced] [--jobs 2] [-v]');
  process.exit(1);
}

if (!isMainThread && workerData && workerData.cs2) {
  parentPort.on('message', (t) => parentPort.postMessage(work(workerData, t)));
} else if (isMainThread && process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const argv = process.argv.slice(2);
  const cmd = { battles: mainBattles, policy: mainPolicy, odds: mainOdds, fit: mainFit, tune: mainTune, smoke: mainSmoke }[argv[0]];
  if (!cmd) usage();
  cmd(argv);
}
