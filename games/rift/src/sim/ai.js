// Computer players: a layered script-plus-rules AI (see docs/DESIGN.md §2.7). It runs inside the simulation on every
// client, so it must be deterministic: integers only, randomness from ai.rng, entities read in array order, and its
// only state is ai.mem (plain objects/arrays of integers, strings and booleans). It acts only through issue(cmd), the
// same validated commands a human sends. It reads the whole game state (full map knowledge).
//
// Base Autonomy (docs/AUTOMATION.md 7.1, phase A3) reuses parts of it for a governed base through three seams, so
// the computer's own code paths (and its recorded hashes) do not change:
//   1. baseContext(game, seat, hub, o): a ctx limited to one base (the hub, the base's own structures, its tagged
//      workers and army, its cached resource lists) whose enemies come from the seat's seen memory (what its team
//      has seen, never the whole map);
//   2. moneyView(pl, get): ctx.pl with getters for the money the base may spend and its supply allowance;
//   3. the issue wrapper (src/sim/gov.js): refuses forbidden types, hides refusals, tags and debits.
// A governor's ctx carries lv.layers ('def': a producer and towers only; 'full': also labs, more producers, casters and
// utility units), face (the tower side: the nearest known
// enemy), area (a placement filter: inside the base) and paid (pending builds are already held back by the money
// view). The computer's presets have none of these, so each seam costs it one falsy check.
import { TYPES, FACTIONS, UPGRADES, ABILITIES, MAX_SUPPLY, hasTech, upgradeAt, upgradeTier, upgradeTypes, sightOf } from './data.js';
import { TILE, TPS, isqrt, dist2, rint, sec, scaleTo, makeRng, clamp } from './math.js';
import { nearestWalkable, walkAt, lineWalkable } from './path.js';
// game.js imports this module; these bindings are only used inside functions (ESM cycle is safe).
import { canPlace, findPlacement, entity, gap, CELL, trainBlock, canResearch, rosterBlock } from './game.js';
import { castBlock, pendingCast, affects, anchorThreats, PACK_AFTER } from './abilities.js';
import { hiddenFrom, ambushAt, veilEver, VEIL } from './veil.js';

// Ticks between two think() calls, by level (a seat's ai.lv.period, which a campaign may tune, wins).
export const AI_PERIOD = { easy: 30, normal: 10, hard: 10 };

const T2 = (n) => n * TILE * n * TILE; // squared tile distance in sub-tile units

// ---------------------------------------------------------------- tuning

const LV = {
  easy: {
    perBase: 11, maxWorkers: 13, perExt: 2, maxExt: 1, extAt: sec(300), maxProd: 2, prodPerHub: 2, qdepth: 1,
    first: sec(480), need: 900, ratio: 0, stage: false, group: 99, expandAt: -1, maxHubs: 1, retreat: false, micro: false,
    towers: 1, towerAt: sec(420), resAt: sec(600), res: ['w1'], resArmy: 0, margin: 2, perProd: 1, bank: 400,
    rebuildHub: true, workerDefense: false, expandPow: 8, recallPct: 60, adapt: 1, period: AI_PERIOD.easy, prodUp: 100, workUp: 100,
    tier: 3, fxHard: false, t3At: -1, t3Hubs: -1, t3Bank: false, resT3: true, resMix: false, casts: 0, castGap: 0, siegeLate: false, dodge: 0, capAt: -1, siegeWait: 0,
  },
  normal: {
    perBase: 16, maxWorkers: 52, perExt: 3, maxExt: 6, extAt: 0, maxProd: 7, prodPerHub: 3, qdepth: 2,
    first: sec(300), need: 1300, ratio: 13, stage: true, group: 4, expandAt: sec(330), maxHubs: 3, retreat: true, micro: false,
    towers: 9, towerAt: sec(240), resAt: 0, res: ['w1', 'a1', 'w2', 'a2', 'w3', 'a3', 'f_barrels', 't_bark', 'l_resonant'], resArmy: 16, margin: 3, perProd: 2, bank: 260,
    rebuildHub: true, workerDefense: true, expandPow: 8, recallPct: 35, adapt: 1, period: AI_PERIOD.normal, prodUp: 100, workUp: 100,
    tier: 3, fxHard: false, t3At: sec(600), t3Hubs: sec(600), t3Bank: true, resT3: true, resMix: false, casts: 1, castGap: 0, siegeLate: false, dodge: 0, capAt: sec(720), siegeWait: 0,
  },
  hard: {
    perBase: 17, maxWorkers: 64, perExt: 3, maxExt: 8, extAt: 0, maxProd: 10, prodPerHub: 4, qdepth: 2,
    first: sec(300), need: 1300, ratio: 13, stage: true, group: 4, expandAt: sec(300), maxHubs: 4, retreat: true, micro: true,
    towers: 9, towerAt: sec(240), resAt: 0, res: ['w1', 'a1', 'w2', 'a2', 'w3', 'a3', 'f_barrels', 'f_burner', 't_bark', 't_wings', 'l_resonant', 'l_skysail', 'l_chorus', 'f_anchor', 't_cling', 'f_fuses', 't_roots', 'l_unfold'], resArmy: 16, margin: 3, perProd: 2, bank: 220,
    rebuildHub: true, workerDefense: true, expandPow: 14, recallPct: 35, adapt: 2, period: AI_PERIOD.hard, prodUp: 100, workUp: 100,
    tier: 3, fxHard: true, t3At: sec(540), t3Hubs: 0, t3Bank: false, resT3: true, resMix: true, casts: 2, castGap: sec(3), siegeLate: true, dodge: 1, capAt: sec(660), siegeWait: 0,
  },
  // Base Autonomy, level 2 Defend (docs/AUTOMATION.md 7.1): a governed base reuses the computer's placement and army
  // production, nothing else (layers 'def': a producer and towers; never a main building, never research). Normal's
  // mix rules, one item per producer (your queue always goes first), no expansion, no rebuilt hub.
  gov2: {
    perBase: 16, maxWorkers: 22, perExt: 3, maxExt: 2, extAt: 0, maxProd: 1, prodPerHub: 1, qdepth: 1,
    first: sec(300), need: 1300, ratio: 13, stage: false, group: 99, expandAt: -1, maxHubs: 1, retreat: false, micro: false,
    towers: 2, towerAt: 0, resAt: -1, res: [], resArmy: 0, margin: 3, perProd: 2, bank: 260,
    rebuildHub: false, workerDefense: false, expandPow: 8, recallPct: 35, adapt: 1, period: 20, prodUp: 100, workUp: 100,
    tier: 3, fxHard: false, t3At: -1, t3Hubs: -1, t3Bank: false, resT3: true, resMix: false, casts: 0, castGap: 0, siegeLate: false, dodge: 0, capAt: -1, siegeWait: 0, layers: 'def',
  },
  // Base Autonomy, level 3 Full (docs/AUTOMATION.md 5.2, 7.1, phase A4): as gov2, plus the base's other producers (up to
  // 3), the faction's lab and tech producers (counted across the seat by gov.js), and support casters and utility units
  // where they have work (casterWeight, utilWeight, from the seen enemy mix). Tier 3 since Deep Tier M6: gov.js builds
  // the seat's tier-3 structure once (never a duplicate) and the mix takes siege units (siegeWeight, from the towers
  // its team has seen). Never a main building, a capital or research of its own (gov.js researches a short list at
  // the seat's idle labs).
  gov3: {
    perBase: 16, maxWorkers: 22, perExt: 3, maxExt: 2, extAt: 0, maxProd: 3, prodPerHub: 3, qdepth: 1,
    first: sec(300), need: 1300, ratio: 13, stage: false, group: 99, expandAt: -1, maxHubs: 1, retreat: false, micro: false,
    towers: 2, towerAt: 0, resAt: -1, res: [], resArmy: 0, margin: 3, perProd: 2, bank: 260,
    rebuildHub: false, workerDefense: false, expandPow: 8, recallPct: 35, adapt: 1, period: 20, prodUp: 100, workUp: 100,
    tier: 3, fxHard: false, t3At: -1, t3Hubs: -1, t3Bank: false, resT3: true, resMix: false, casts: 0, castGap: 0, siegeLate: false, dodge: 0, capAt: -1, siegeWait: 0, layers: 'full',
  },
};
/** the computer players' levels (LV also holds the governor presets, which no computer seat may take) */
const AI_LEVELS = ['easy', 'normal', 'hard'];

// Deep Tier (docs/ADVANCED.md 7.2; only in a Deep Tier game, never on Easy, which always plays Classic): res lists
// Weapons and Armor III and the faction research after the Classic keys (a key of a higher tier than the computer's,
// or of another faction, is passed over, so a Classic game researches exactly as before). The tier-3 structure is
// built once the computer has two finished main bases (from t3Hubs on: Normal 10:00, Hard at once), or from t3At on:
// Normal (t3Bank) with a bank of 300 ore and 250 flux, Hard with that bank or when its army is about even with its
// nearest foe's (within a tenth) or ahead. Normal waits until 10:00 because its second base stands at about 7:30 on
// the small maps, where its games are decided by 11:00: a tier-3 structure then was money taken from the deciding
// army, and it moved the 64x64 cells by up to 19 points (docs/BALANCE.md 10).
// resT3: research other than Weapons and Armor waits for the tier-3 structure, so the lab is free for W/A III when it
// opens (Normal lists one faction item, Hard all of them). resMix (Hard): the faction items are taken in the order of
// its army mix, the one improving the most army value first (ties in list order); Weapons and Armor keep their place.

// Keys a campaign scenario may override per computer seat (docs/CAMPAIGN.md 5.2). Values must be integers or booleans
// (matching the type of the level's own value); anything else is ignored. The last three are the campaign's
// difficulty levers (CAMPAIGN.md 4.18), and at their defaults they change nothing:
//   period   ticks between two decisions (default AI_PERIOD of the level: 30 easy, 10 normal and hard)
//   prodUp   production uptime in percent: below 100 an army structure that runs empty waits, on average, long enough
//            to be busy only prodUp % of the time (as a person who forgets to queue), and queues one unit at a time
//   workUp   the same for workers at the hubs
//   tier     the highest tech tier the computer uses in a Deep Tier game (docs/ADVANCED.md 3.12): 1 = the Classic
//            roster, 2 = also the tier-2.5 units, 3 = everything (default). Easy and Classic games are always 1.
//   fxHard   Hard only: false makes Hard play exactly as before Deep Tier M2: no melee target look (unit tactics,
//            rule 1) and no faction doctrine (FX[faction].hard: today Thornkin's mix without Skitters, stepping out
//            to regenerate and keeping pace; docs/BALANCE.md 9). The campaign's Apex commander plays without it, so
//            Chapter 1's finale stays as it was tuned (docs/CAMPAIGN.md 9.3).
//   casts    aimed spells in a Deep Tier game (docs/ADVANCED.md 7.2): 0 none (Easy), 1 Normal's rules (every 2 s, a
//            cluster above a threshold, one cast per 8 s), 2 Hard's (every think, the point covering the most value)
//   dodge    Hard's dodging of damaging markers (0-1; Deep Tier M6: delayed hits and brambles, dodge())
//   siegeWait  the first attack waits until this many of the faction's siege units stand (0-8; 0: never waits, every
//            level). Chapter 2's campaignsim stand-in plays the siege profile with it (docs/CHAPTER2.md 8.3, 11.3 E10);
//            no computer player of a game sets it. Defending is never held back, and from 15:00 it attacks anyway
export const AI_TUNE_KEYS = ['first', 'need', 'ratio', 'stage', 'group', 'maxWorkers', 'maxProd', 'maxHubs', 'expandAt', 'towers', 'towerAt', 'bank', 'retreat', 'period', 'prodUp', 'workUp', 'tier', 'fxHard', 'casts', 'dodge', 'siegeWait'];
const TUNE_MIN = -1, TUNE_MAX = 1000000;
const TUNE_RANGE = { period: [1, 1200], prodUp: [1, 100], workUp: [1, 100], tier: [1, 3], casts: [0, 2], dodge: [0, 1], siegeWait: [0, 8] }; // keys with their own range

/**
 * A computer player's state. ai.lv is the level's tuning merged once with the whitelisted `tune` overrides; think()
 * reads only ai.lv. ai.rng and ai.mem are the rest of its lockstep state.
 */
export function newAi(level, seed, seat, tune) {
  const name = AI_LEVELS.includes(level) ? level : 'normal';
  const base = LV[name];
  const lv = { ...base, res: base.res.slice() };
  if (tune && typeof tune === 'object' && !Array.isArray(tune)) {
    for (const k of AI_TUNE_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(tune, k)) continue;
      const v = tune[k];
      if (typeof base[k] === 'boolean') { if (typeof v === 'boolean') lv[k] = v; }
      else if (Number.isSafeInteger(v)) lv[k] = clamp(v, ...(TUNE_RANGE[k] || [TUNE_MIN, TUNE_MAX]));
    }
  }
  return { level: name, rng: makeRng(((seed | 0) ^ Math.imul(seat + 1, 0x9e3779b1)) | 0), mem: {}, lv };
}

// Per faction: opening (structures in order), army mix (weights), extra weight per 25 % enemy air / armoured share.
const FX = {
  forge: {
    open: ['f_supply', 'f_barracks', 'f_extract', 'f_barracks', 'f_armory', 'f_supply', 'f_foundry', 'f_extract'],
    openEasy: ['f_supply', 'f_barracks', 'f_extract', 'f_armory', 'f_foundry'],
    mix: { f_rifle: 40, f_gren: 25, f_walker: 25, f_hawk: 10 },
    aa: { f_rifle: 20, f_hawk: 15, f_gren: -10, f_walker: -10 },
    arm: { f_walker: 20, f_rifle: -10 },
    light: { f_gren: 15 },
    caster: 'f_fitter', // Deep Tier support caster (docs/ADVANCED.md 7.1): its weight comes from casterWeight, in every mix
    util: 'f_outrig', // Deep Tier utility unit (7.1, M5): its weight comes from utilWeight, in every mix
    siege: 'f_breaker', // Deep Tier siege unit (7.1, M6): its weight comes from siegeWeight, in every mix
    cap: 'f_dock', // Deep Tier pinnacle (7.1, M7): its weight comes from capWeight, a computer's mix only
  },
  thorn: {
    open: ['t_supply', 't_den', 't_extract', 't_den', 't_pool', 't_supply', 't_pit', 't_extract'],
    openEasy: ['t_supply', 't_den', 't_extract', 't_pool', 't_pit'],
    mix: { t_skitter: 30, t_spitter: 35, t_ravager: 25, t_wasp: 10 },
    aa: { t_spitter: 25, t_wasp: 15, t_skitter: -15, t_ravager: -10 },
    arm: { t_ravager: 10, t_skitter: -10 },
    light: { t_ravager: 10 },
    // Hard (lv.micro) fights another way (docs/BALANCE.md 9): no Skitters, which focus fire picks off before they
    // reach anything; a melee unit closing in on an enemy melee unit or worker keeps pace with the army (unit
    // tactics, rule 7); a Spitter below `dodge` % of its health steps away from a shooter (usually out of its reach)
    // while it reloads and regenerates (rule 6); spreadCast (Deep Tier M6): it spreads as against splash while an
    // enemy caster whose aimed spell hurts an area could reach it (rule 5; BALANCE.md 17.1)
    hard: { mix: { t_skitter: 0, t_spitter: 40, t_ravager: 50, t_wasp: 10 }, pace: true, dodge: 70, spreadCast: true },
    caster: 't_grafter',
    util: 't_burr',
    siege: 't_sower',
    cap: 't_rootmaw',
  },
  lumen: {
    open: ['l_supply', 'l_sanctum', 'l_extract', 'l_sanctum', 'l_archive', 'l_supply', 'l_extract', 'l_resonator'],
    openEasy: ['l_supply', 'l_sanctum', 'l_extract', 'l_archive', 'l_resonator'],
    mix: { l_warden: 35, l_lancer: 35, l_strider: 20, l_glider: 10 },
    aa: { l_lancer: 25, l_glider: 10, l_warden: -15, l_strider: -10 },
    arm: { l_lancer: 20, l_warden: -10 },
    light: { l_strider: 15, l_warden: 10, l_lancer: -10 },
    caster: 'l_cantor',
    util: 'l_carillon',
    siege: 'l_helio',
    cap: 'l_lode',
  },
};

// a deployed form's mobile type (Deep Tier M5, docs/ADVANCED.md 3.10): the army mix counts both forms as one type
const MOBILE = {};
for (const [id, T] of Object.entries(TYPES)) if (T.mode && T.trainable !== false) MOBILE[T.mode.to] = id;

// per-type flags, computed once
const F = {};
for (const [id, T] of Object.entries(TYPES)) {
  const tg = T.tags || [];
  F[id] = {
    worker: tg.includes('worker'), hub: tg.includes('hub'),
    // a producer; capProd: one that trains only pinnacles (Deep Tier M7: the Crane Hall), which trains like one but
    // is never counted for building more producers, the supply margin or a governor's producers
    prod: tg.includes('producer') && !tg.includes('hub') && !(T.trains || []).every((u) => TYPES[u].limit),
    capProd: tg.includes('producer') && !tg.includes('hub') && (T.trains || []).length > 0 && T.trains.every((u) => TYPES[u].limit),
    ext: tg.includes('extractor'), tower: tg.includes('tower'), lab: !!T.research, air: !!T.air,
    armored: tg.includes('armored'), value: T.cost ? T.cost.ore + T.cost.flux : 0, support: !!T.support,
    maxhp: (T.hp || 0) + (T.shields || 0),
    form: T.trainable === false, // a deployed form (Deep Tier M5: the anchored Jackrig): the army's idle orders pass it over
  };
  // unit tactics (lv.micro): damage per second x10, melee, and whether the unit heals when pulled out of a fight
  // (Thornkin regenerate, Lumen shields recharge, Forge engineers repair machines)
  const w = T.weapon;
  F[id].dps = w ? Math.floor((w.dmg * TPS * 10) / w.cd) : 0;
  // melee: short reach (workers, Skitters, Thrashers, Wardens), or a unit flagged `close` (a short-reach Deep Tier unit
  // that Hard kites; docs/ADVANCED.md 7.1). No Classic type has the flag.
  F[id].melee = !!w && (w.range <= TILE || T.close === true);
  // heal: 'regen' (Thornkin: health grows back), 'shields' (Lumen: only the shields recharge), 'repair' (Forge machines:
  // an engineer at a base repairs them), or '' (the unit never heals)
  F[id].heal = T.kind !== 'unit' ? '' : T.regen ? 'regen' : T.shields ? 'shields' : T.faction === 'forge' && tg.includes('mech') ? 'repair' : '';
  // tone (Deep Tier M6): the reach (spell range + area + 1 tile) of an aimed spell this unit casts that hurts enemy
  // units in an area (Shatter Tone), else 0; Hard Thornkin spreads out within it (unit tactics, rule 5)
  F[id].tone = 0;
  for (const ab of T.abilities || []) {
    const A = ABILITIES[ab];
    if (A.kind === 'point' && A.effect.dmg && String(A.who).startsWith('enemy')) F[id].tone = Math.max(F[id].tone, A.range + A.radius + TILE);
  }
}

const pow = (e) => {
  const f = F[e.t];
  return f.maxhp ? Math.floor((f.value * (e.hp + e.sh)) / f.maxhp) : 0;
};
const canHitT = (w, t) => !(w.nobld && TYPES[t.t].kind === 'building') && (F[t.t].air ? w.air : w.ground); // nobld: the folded Heliostat's glint

// ---------------------------------------------------------------- entry point

export function think(game, seat, ai, issue) {
  const pl = game.players[seat];
  const lv = ai.lv || LV[ai.level] || LV.normal;
  const fx = FX[pl.faction];
  const m = ai.mem;
  if (!m.init) {
    m.init = true;
    m.mode = 'home'; // home | attack | defend
    m.pend = []; // build orders not yet started: {w, t, x, y, at}
    m.need = lv.need; // army power needed to attack
    m.cool = 0; // no attack before this tick
    m.atk = 0; // army power when the attack started
    m.tid = 0; m.tx = 0; m.ty = 0; // attack target
    m.dx = 0; m.dy = 0; m.dt = 0; // defend point, last defend order tick
    m.home = 0; m.rx = 0; m.ry = 0; // home hub and rally point
    m.reb = 0; m.waves = 0; m.hm = 0; m.pfail = -1000;
    m.st = 0; m.sx = 0; m.sy = 0; m.st0 = 0; // staging point before an attack
  }
  const S = scan(game, seat);
  if (!S.mine.length) return;
  // the tech tier this computer plays (docs/ADVANCED.md 3.12, 7.2): Classic games and Easy always 1
  const tier = game.tech === 'deep' && ai.level !== 'easy' ? lv.tier || 3 : 1;
  const ctx = { game, seat, ai, issue, pl, lv, fx, m, S, tier, res: { ore: 0, flux: 0 } };
  // ambushed by a unit lying low (H1, docs/AUTOMATION.md 4.5): Normal and Hard answer with a support caster and a tower
  if (tier > 1) ambush(ctx);
  // Deep Tier support casters (docs/ADVANCED.md 7.1): the army's position orders pass them over; support() walks them
  // behind the army instead. Classic games and armies without one take neither branch.
  if (S.casters.length) supportIssue(ctx);
  // the enemy towers seen (m.tws, M7): remembered on every think of a tier-3 computer, not only when the siege
  // weight is asked (Hard asked it only once Weapons or Armor III was under way, so towers seen before were missed)
  if (tier >= 3 && fx.siege) towersKnown(ctx);
  idleGc(ctx);
  pending(ctx);
  homeAndRally(ctx);
  workers(ctx);
  trainWorkers(ctx);
  structures(ctx);
  research(ctx);
  trainArmy(ctx);
  army(ctx);
  if (S.casters.length) { if (lv.casts) casting(ctx); support(ctx); }
  if (S.utils.length) utility(ctx);
  if (S.caps.length && lv.casts) powers(ctx);
  if (lv.dodge && (game.hits.length || game.zones.length || m.dg)) dodge(ctx);
}

/**
 * The answer to an ambush (H1, docs/AUTOMATION.md 4.5; Normal and Hard, Deep Tier only): one of the seat's units or
 * structures was hit and an enemy that can lie low stands within 10 tiles, hidden from the seat or just out of hiding.
 * For VEIL.react after it, the seat's next production takes a support caster first (trainArmy) and the main base
 * nearest the ambush gets a tower (structures), and the army walks onto the spot while nothing else threatens (m.hunt,
 * army). m.amb: until when; m.ax, m.ay: where. A game where nothing lies low never writes these.
 */
function ambush(ctx) {
  const { game, seat, m, S } = ctx;
  if (!veilEver(game)) return; // nothing ever lay low in this game: no check (engine review H1 7)
  const u = ambushAt(game, seat, S.army.concat(S.workers, S.mine));
  if (!u) return;
  m.amb = game.tick + VEIL.react; m.ax = u.x; m.ay = u.y; m.hunt = 1;
}
/** a governed base's answer (gov.js): the same memory fields on the base's own computer memory */
export function ambushMark(mem, game, u) { mem.amb = game.tick + VEIL.react; mem.ax = u.x; mem.ay = u.y; }

// ---------------------------------------------------------------- state summary

function scan(game, seat) {
  const S = {
    workers: [], army: [], casters: [], mine: [], hubs: [], hubsAll: [], prods: [], exts: [], labs: [], sites: [], towers: [],
    count: {}, qWorkers: 0, sup: {}, armySup: 0, power: 0,
    foes: [], foeBld: [], otherBld: [], foePow: new Array(game.players.length).fill(0), foeAir: 0, foeArm: 0, foeLight: 0, foeSup: 0,
    ore: [], vents: [], utils: [], foeSwarm: 0,
    caps: [], lim: {}, // Deep Tier M7: own units with a pinnacle power; per limited type, the seat's alive plus queued
  };
  const myTeam = game.players[seat].team;
  for (const e of game.ents) {
    if (e.dead) continue;
    const T = TYPES[e.t];
    const f = F[e.t];
    if (e.owner < 0) {
      if (e.t === 'ore') { if (e.amount > 0) S.ore.push(e); } else if (e.t === 'vent') S.vents.push(e);
      continue;
    }
    if (e.owner === seat) {
      if (T.kind === 'unit') {
        // a unit whose tag a Chapter 2 battle's script names (Easy's pre-placed casters; goal.js game.held) belongs to
        // the script: the computer neither counts nor orders it. Other tagged units (a target, Patience in the
        // stand-in's seat) are ordinary units to it. No unit carries a tag in any other game. A held pinnacle still
        // counts toward its limit (trainBlock counts it), so the computer never queues one the sim would refuse
        if (e.tag && game.held && game.held.has(e.tag)) { if (T.limit) S.lim[e.t] = (S.lim[e.t] || 0) + 1; continue; }
        if (f.worker) S.workers.push(e);
        else if (T.weapon) {
          S.army.push(e);
          if (T.support) S.casters.push(e);
          if (T.mode) S.utils.push(e); // Deep Tier M5: units with a form switch (utility())
          if (T.limit) { S.lim[e.t] = (S.lim[e.t] || 0) + 1; if (POWER[e.t]) S.caps.push(e); } // M7: pinnacles
          const k = f.form ? MOBILE[e.t] : e.t;
          S.sup[k] = (S.sup[k] || 0) + T.supply;
          S.armySup += T.supply;
          S.power += pow(e);
        }
      } else {
        S.mine.push(e);
        S.count[e.t] = (S.count[e.t] || 0) + 1;
        if (f.hub) S.hubsAll.push(e);
        if (f.tower) S.towers.push(e);
        if (!e.done) S.sites.push(e);
        else {
          if (f.hub) S.hubs.push(e);
          if (f.prod || f.capProd) S.prods.push(e);
          if (f.ext) S.exts.push(e);
          if (f.lab) S.labs.push(e);
        }
        for (const q of e.queue) {
          if (F[q].worker) S.qWorkers++;
          else { S.sup[q] = (S.sup[q] || 0) + TYPES[q].supply; S.armySup += TYPES[q].supply; if (TYPES[q].limit) S.lim[q] = (S.lim[q] || 0) + 1; }
        }
      }
    } else if (game.players[e.owner].team !== myTeam) {
      if (T.kind === 'unit') {
        // a unit lying low that the seat's team does not detect: unknown to the computer (H1; its own seat's bit only)
        if (e.veil && hiddenFrom(e, seat)) continue;
        if (T.weapon && !f.worker) {
          S.foes.push(e);
          S.foePow[e.owner] += pow(e);
          S.foeSup += T.supply;
          if (f.air) S.foeAir += T.supply;
          if (f.armored) S.foeArm += T.supply;
          else S.foeLight += T.supply;
          // light melee ground units: the Carillon's work (Deep Tier M5, utilWeight)
          if (f.melee && !f.air && !f.armored) S.foeSwarm += T.supply;
        }
      } else { S.foeBld.push(e); S.otherBld.push(e); }
    } else if (T.kind === 'building') S.otherBld.push(e);
  }
  return S;
}

// ---------------------------------------------------------------- pending build orders

function pending(ctx) {
  const { game, m, S, res } = ctx;
  const keep = [];
  for (const p of m.pend) {
    const w = entity(game, p.w);
    if (!w || !w.orders) continue;
    let o = null;
    for (const x of w.orders) if (x.k === 'build' && x.type === p.t && x.tx === p.x && x.ty === p.y) { o = x; break; }
    if (!o || o.site) continue; // started (or dropped)
    if (game.tick - p.at > sec(50)) { ctx.issue({ t: 'stop', ids: [w.id] }); continue; }
    keep.push(p);
    const T = TYPES[p.t];
    if (!ctx.paid) { res.ore += T.cost.ore; res.flux += T.cost.flux; } // a governor's money view holds them back already
    S.count[p.t] = (S.count[p.t] || 0) + 1;
  }
  m.pend = keep;
}

const isPendingWorker = (m, id) => m.pend.some((p) => p.w === id);

// ---------------------------------------------------------------- home base and rally point

function homeAndRally(ctx) {
  const { game, pl, m, S } = ctx;
  let home = null, bd = -1;
  for (const h of S.hubs.length ? S.hubs : S.mine) {
    const d = dist2(h.x, h.y, pl.startX, pl.startY);
    if (!home || d < bd) { home = h; bd = d; }
  }
  ctx.home = home;
  // (H1) while an ambush is remembered (m.amb) and the rally point lies within 10 tiles of it, the rally moves to 4
  // tiles in front of the main building, inside its detection (m.rxA): new units walked into the ambush one by one
  const amb = m.amb > game.tick;
  const near = (x, y) => dist2(x, y, m.ax, m.ay) <= T2(10);
  if (home.id === m.home && m.rx && walkAt(game.P, m.rx, m.ry) && !(amb ? !m.rxA && near(m.rx, m.ry) : m.rxA)) return;
  m.home = home.id;
  const P = game.P;
  const at = (len) => {
    const [fx, fy] = front(game, home, len);
    const n = nearestWalkable(P, Math.floor((home.x + fx) / TILE), Math.floor((home.y + fy) / TILE), 10);
    if (n) { m.rx = n[0] * TILE + TILE / 2; m.ry = n[1] * TILE + TILE / 2; } else { m.rx = home.x; m.ry = home.y + 3 * TILE; }
  };
  at(9);
  if (m.rxA) m.rxA = 0;
  if (amb && near(m.rx, m.ry)) { at(4); m.rxA = 1; }
}

/** vector of `len` tiles from building b towards the map centre (sub-tiles) */
function front(game, b, len) {
  const cx = (game.map.w * TILE) / 2, cy = (game.map.h * TILE) / 2;
  if (b.x === cx && b.y === cy) return [len * TILE, 0];
  return scaleTo(cx - b.x, cy - b.y, len * TILE);
}

// ---------------------------------------------------------------- workers

function workers(ctx) {
  const { game, seat, lv, m, S, issue } = ctx;
  // ore nodes per done hub
  const R2 = T2(10);
  const assigned = {}; // target id -> workers gathering it
  for (const w of S.workers) {
    const o = w.orders[0];
    if (o && o.k === 'gather') assigned[o.target] = (assigned[o.target] || 0) + 1;
  }
  const hubInfo = S.hubs.map((h) => ({ h, nodes: [], work: 0, cap: 0 }));
  for (const n of S.ore) {
    let best = null, bd = R2 + 1;
    for (const hi of hubInfo) {
      const d = dist2(n.x, n.y, hi.h.x, hi.h.y);
      if (d < bd) { bd = d; best = hi; }
    }
    if (best) { best.nodes.push(n); best.work += assigned[n.id] || 0; }
  }
  for (const hi of hubInfo) hi.cap = Math.min(lv.perBase, hi.nodes.length * 2);
  ctx.hubInfo = hubInfo;
  // active extractors (vent not empty)
  const active = [];
  for (const x of S.exts) {
    const v = entity(game, x.link);
    if (v && v.amount > 0) active.push(x);
  }
  ctx.activeExts = active;

  const pickNode = (hi) => {
    let best = null, ba = 0, bd = 0;
    for (const n of hi.nodes) {
      const a = assigned[n.id] || 0, d = dist2(n.x, n.y, hi.h.x, hi.h.y);
      if (!best || a < ba || (a === ba && d < bd)) { best = n; ba = a; bd = d; }
    }
    return best;
  };
  const sendTo = (w, node) => {
    issue({ t: 'gather', ids: [w.id], target: node.id });
    assigned[node.id] = (assigned[node.id] || 0) + 1;
  };

  // workers pulled into a fight don't chase far from home
  for (const w of S.workers) {
    const o = w.orders[0];
    if (!o || o.k !== 'attack') continue;
    let near = false;
    for (const hi of hubInfo) if (dist2(w.x, w.y, hi.h.x, hi.h.y) <= T2(12)) { near = true; break; }
    if (!near) { issue({ t: 'stop', ids: [w.id] }); }
  }

  // idle workers -> ore
  for (const w of S.workers) {
    if (w.orders.length || w.inside || isPendingWorker(m, w.id)) continue;
    let best = null, bd = 0;
    for (const hi of hubInfo) {
      if (!hi.nodes.length) continue;
      const spare = hi.work < hi.cap;
      const d = dist2(w.x, w.y, hi.h.x, hi.h.y) + (spare ? 0 : T2(200));
      if (!best || d < bd) { best = hi; bd = d; }
    }
    if (best) { const n = pickNode(best); sendTo(w, n); best.work++; continue; }
    // no ore at any hub: nearest node anywhere within 40 tiles
    let node = null;
    for (const n of S.ore) {
      const d = dist2(n.x, n.y, w.x, w.y);
      if (d <= T2(40) && (!node || d < bd)) { node = n; bd = d; }
    }
    if (node) sendTo(w, node);
  }

  // extractors
  // fewer workers on flux while it piles up unspent
  const perExt = ctx.pl.flux > 700 ? 1 : ctx.pl.flux > 400 ? Math.min(2, lv.perExt) : lv.perExt;
  for (const x of S.exts) {
    let extra = (assigned[x.id] || 0) - (active.includes(x) ? perExt : 0);
    if (extra <= 0) continue;
    for (const w of S.workers) {
      if (extra <= 0) break;
      const o = w.orders[0];
      if (!o || o.k !== 'gather' || o.target !== x.id || w.inside || w.carry) continue;
      let best = null, bd = 0;
      for (const hi of hubInfo) {
        const d = dist2(w.x, w.y, hi.h.x, hi.h.y);
        if (hi.nodes.length && (!best || d < bd)) { best = hi; bd = d; }
      }
      if (!best) break;
      sendTo(w, pickNode(best)); best.work++; extra--;
      assigned[x.id]--;
    }
  }
  if (S.workers.length >= 9) {
    for (const x of active) {
      const have = assigned[x.id] || 0;
      if (have >= perExt) continue;
      const w = nearestOreWorker(ctx, x.x, x.y, T2(25));
      if (w) { issue({ t: 'gather', ids: [w.id], target: x.id }); assigned[x.id] = have + 1; }
    }
  }

  // rebalance between hubs (every 2 s)
  if (hubInfo.length > 1 && game.tick - m.reb >= sec(2)) {
    m.reb = game.tick;
    for (const from of hubInfo) {
      if (from.work <= from.cap + 1) continue;
      for (const to of hubInfo) {
        if (to === from || to.work + 2 > to.cap || !to.nodes.length) continue;
        let moved = 0;
        for (const w of S.workers) {
          if (moved >= 2) break;
          const o = w.orders[0];
          if (!o || o.k !== 'gather' || w.carry || isPendingWorker(m, w.id)) continue;
          if (!from.nodes.some((n) => n.id === o.target)) continue;
          sendTo(w, pickNode(to));
          moved++; from.work--; to.work++;
        }
        break;
      }
    }
  }

  // Forge: resume construction sites whose builder is gone
  if (FACTIONS[ctx.pl.faction].build === 'stay') {
    for (const s of S.sites) {
      let ok = false;
      for (const w of S.workers) {
        for (const o of w.orders) if (o.k === 'build' && (o.site === s.id || (!o.site && o.tx === s.tx && o.ty === s.ty))) { ok = true; break; }
        if (ok) break;
      }
      if (ok) continue;
      const w = nearestOreWorker(ctx, s.x, s.y, T2(60));
      if (w) issue({ t: 'smart', ids: [w.id], x: s.x, y: s.y, target: s.id });
    }
  }
  void seat;
}

/** nearest worker that is mining ore (or idle), not carrying a build order */
function nearestOreWorker(ctx, x, y, maxD2) {
  const { game, m, S } = ctx;
  let best = null, bd = maxD2 + 1, bScore = 0;
  for (const w of S.workers) {
    if (w.inside || isPendingWorker(m, w.id)) continue;
    const o = w.orders[0];
    if (o) {
      if (o.k !== 'gather') continue;
      const t = entity(game, o.target);
      if (!t || t.t !== 'ore') continue;
    }
    const d = dist2(w.x, w.y, x, y);
    const s = d + (w.carry ? T2(3) : 0);
    if (d <= maxD2 && (!best || s < bScore)) { best = w; bd = d; bScore = s; }
  }
  void bd;
  return best;
}

// ---------------------------------------------------------------- uptime (tune keys prodUp, workUp)

const AVG_TIME = {};
/** mean training time (ticks) of what structure type t trains */
function avgTime(t) {
  if (AVG_TIME[t] === undefined) {
    const tr = (TYPES[t].trains || []).filter((u) => !TYPES[u].deep); // Classic types only: the same in both settings
    AVG_TIME[t] = tr.length ? Math.floor(tr.reduce((s, u) => s + TYPES[u].time, 0) / tr.length) : 0;
  }
  return AVG_TIME[t];
}

/**
 * Below 100 % uptime a producer that is seen empty waits 0..2W ticks (uniform, from ai.rng) before it may be given
 * work again, W = T * (100 - up) / up with T its mean training time: one unit at a time, it is then busy about up %
 * of the time. m.idle = { [id]: tick from which it may be filled }; an entry goes when the producer is busy or gone.
 * Never called at 100 % (the default), so the default draws nothing from ai.rng.
 */
function idleScan(ctx, list, up) {
  const { m, game, ai } = ctx;
  if (!m.idle) m.idle = {};
  for (const p of list) {
    if (p.queue.length) { delete m.idle[p.id]; continue; }
    if (m.idle[p.id] === undefined) {
      const W = Math.floor((avgTime(p.t) * (100 - up)) / up);
      m.idle[p.id] = game.tick + rint(ai.rng, 2 * W + 1);
    }
  }
}
/** a producer still waiting out its idle time (uptime below 100 %) */
const resting = (ctx, p) => !!ctx.m.idle && ctx.m.idle[p.id] !== undefined && ctx.game.tick < ctx.m.idle[p.id];
const filled = (ctx, p) => { if (ctx.m.idle) delete ctx.m.idle[p.id]; };

/** drop idle entries of producers that are gone (only kept while an uptime key is below 100) */
function idleGc(ctx) {
  const { m, S } = ctx;
  if (!m.idle) return;
  const live = {};
  for (const p of S.prods) if (m.idle[p.id] !== undefined) live[p.id] = m.idle[p.id];
  for (const h of S.hubs) if (m.idle[h.id] !== undefined) live[h.id] = m.idle[h.id];
  m.idle = live;
}

function trainWorkers(ctx) {
  const { game, lv, S, issue, pl } = ctx;
  if (!S.hubs.length) return;
  const slow = lv.workUp < 100;
  if (slow) idleScan(ctx, S.hubs, lv.workUp);
  let target = 0;
  for (const hi of ctx.hubInfo) target += hi.cap;
  target += lv.perExt * ctx.activeExts.length;
  for (const h of S.hubsAll) if (!h.done) target += 4; // pre-build for a new base
  target = Math.min(target, lv.maxWorkers);
  let have = S.workers.length + S.qWorkers;
  const wt = FACTIONS[pl.faction].worker;
  const depth = lv.qdepth >= 2 && !slow ? 2 : 1;
  for (const h of S.hubs) {
    if (have >= target) break;
    if (h.queue.length >= depth || (slow && resting(ctx, h))) continue;
    if (pl.ore - ctx.res.ore < TYPES[wt].cost.ore) break;
    const before = h.queue.length;
    issue({ t: 'train', ids: [h.id], type: wt });
    if (h.queue.length > before) { have++; if (slow) filled(ctx, h); }
  }
  void game;
}

// ---------------------------------------------------------------- structures

function structures(ctx) {
  const { game, lv, fx, S, pl } = ctx;
  const f = FACTIONS[pl.faction];
  const tick = game.tick;
  ctx.saving = false;

  // rebuild a hub when none is left
  if (!S.hubsAll.length) {
    if (lv.rebuildHub && S.workers.length) wantHub(ctx);
    return;
  }

  // supply ahead of need
  let inProg = 0;
  for (const s of S.sites) inProg += TYPES[s.t].provides || 0;
  for (const p of ctx.m.pend) inProg += TYPES[p.t].provides || 0;
  const nP = S.prods.reduce((n, p) => n + (F[p.t].prod ? 1 : 0), 0); // (not the Crane Hall, M7)
  const margin = lv.margin + lv.perProd * nP + S.hubs.length;
  if (pl.supplyCap + inProg < MAX_SUPPLY && pl.supplyCap + inProg - pl.supply < margin) {
    const pendSup = ctx.m.pend.filter((p) => p.t === f.supply).length;
    if (pendSup < (lv.perProd >= 3 && nP >= 4 ? 2 : 1)) build(ctx, f.supply);
  }

  // (H1) ambushed by a unit lying low: a tower at the main base nearest the ambush, opening or not (docs/AUTOMATION.md 4.5)
  if (ctx.m.amb > tick && S.hubs.length && hasTech(game, ctx.seat, TYPES[f.tower].req)) {
    let h = S.hubs[0];
    for (const x of S.hubs) if (dist2(x.x, x.y, ctx.m.ax, ctx.m.ay) < dist2(h.x, h.y, ctx.m.ax, ctx.m.ay)) h = x;
    let has = false;
    for (const t of S.towers) if (dist2(t.x, t.y, h.x, h.y) <= T2(14)) { has = true; break; }
    for (const p of ctx.m.pend) if (p.t === f.tower && dist2(p.x * TILE, p.y * TILE, h.x, h.y) <= T2(15)) has = true;
    if (!has) build(ctx, f.tower, h);
  }
  // ... and the support caster's requirement (Armory, Mutation Pool, Archive) when it is the one thing missing, so the
  // answer does not wait for the opening to reach it (an ambush in the first minutes found no caster to train)
  if (ctx.m.amb > tick && fx.caster && !(S.sup[fx.caster] || 0) && usable(ctx, fx.caster)) {
    const miss = TYPES[fx.caster].req.filter((r) => !(S.count[r] > 0));
    if (miss.length === 1 && hasTech(game, ctx.seat, TYPES[miss[0]].req) && !ctx.m.pend.some((p) => p.t === miss[0])) build(ctx, miss[0]);
  }

  // opening build order: the first item not yet satisfied
  const open = ctx.ai.level === 'easy' ? fx.openEasy : fx.open;
  const seen = {};
  let openDone = true;
  for (const t of open) {
    seen[t] = (seen[t] || 0) + 1;
    if ((S.count[t] || 0) < seen[t]) {
      openDone = false;
      if (TYPES[t].tags.includes('extractor') && S.workers.length < 10) break;
      if (tick < lv.extAt && F[t].ext) break;
      build(ctx, t);
      break;
    }
  }
  if (!openDone) return;

  const nExt = S.count[f.extractor] || 0;
  // extractors
  if (tick >= lv.extAt && pl.flux < 350 && nExt < Math.min(lv.maxExt, 2 * S.hubs.length) && S.workers.length >= 8 + 4 * nExt) build(ctx, f.extractor);

  // a tower per base
  if (tick >= lv.towerAt && hasTech(game, ctx.seat, TYPES[f.tower].req)) {
    let n = 0;
    for (const h of S.hubs) {
      if (n >= lv.towers) break;
      n++;
      let has = false;
      for (const t of S.towers) if (dist2(t.x, t.y, h.x, h.y) <= T2(14)) { has = true; break; }
      for (const p of ctx.m.pend) if (p.t === f.tower && dist2(p.x * TILE, p.y * TILE, h.x, h.y) <= T2(15)) has = true;
      if (!has) { build(ctx, f.tower, h); break; }
    }
  }

  // expansion
  if (lv.expandAt >= 0 && S.hubsAll.length < lv.maxHubs && S.hubsAll.length === S.hubs.length && !ctx.m.pend.some((p) => F[p.t].hub)) {
    let cap = 0, work = 0;
    for (const hi of ctx.hubInfo) { cap += hi.cap; work += hi.work; }
    const mined = cap < lv.perBase * S.hubs.length - 4; // bases running dry
    let foe = 0;
    if (lv.micro) foe = neighbourPow(ctx);
    else for (const v of S.foePow) if (v > foe) foe = v;
    const time = tick >= lv.expandAt * S.hubs.length && S.armySup >= 8 * S.hubs.length && S.power * 10 >= foe * lv.expandPow;
    if ((mined || time) && ctx.m.mode !== 'defend') wantHub(ctx);
    void work;
  }

  // tier 3 (docs/ADVANCED.md 7.1, 7.2): the faction's tier-3 structure, once (again if it is lost)
  // (Chapter 2, E9) never outside a campaign seat's roster
  if (ctx.tier >= 3 && f.t3 && !S.count[f.t3] && hasTech(game, ctx.seat, TYPES[f.t3].req) && !rosterBlock(game, ctx.seat, f.t3) && t3Time(ctx)) build(ctx, f.t3, null, null, 't3');
  // the pinnacle's producer (M7: the Skyloom for the Gloriole), once, from a minute before lv.capAt, when the seat
  // has none and could train the pinnacle there (the Crane Hall is the tier-3 structure; the Bone Pit is built early)
  const cap = ctx.fx.cap;
  if (cap && ctx.tier >= 3 && lv.capAt >= 0 && game.tick >= lv.capAt - sec(60) && hasTech(game, ctx.seat, TYPES[cap].req) && !rosterBlock(game, ctx.seat, cap)) {
    const cp = producers(cap);
    if (cp.length && !cp.some((t) => S.count[t] || ctx.m.pend.some((q) => q.t === t)) && hasTech(game, ctx.seat, TYPES[cp[0]].req)) build(ctx, cp[0], null, null, 'cap');
  }

  // more production when the bank is floating
  const maxProd = Math.min(lv.maxProd, lv.prodPerHub * Math.max(1, S.hubs.length));
  let nProd = 0;
  for (const t in S.count) if (F[t].prod) nProd += S.count[t];
  const busy = S.prods.every((p) => p.queue.length > 0 || !F[p.t].prod);
  const spare = pl.ore - ctx.res.ore;
  if (busy && nProd < maxProd && (spare >= lv.bank || (spare >= 150 && pl.flux >= 350)) && !S.sites.some((s) => F[s.t].prod) && !ctx.m.pend.some((p) => F[p.t].prod)) {
    const t = pickProducer(ctx);
    if (t) build(ctx, t);
  }
}

/** time for the tier-3 structure (7.2): two finished main bases (from lv.t3Hubs on), or from lv.t3At on with a bank
 *  of 300 ore and 250 flux (Normal), or with that bank or an army within a tenth of its nearest foe's or stronger (Hard),
 *  or (M7) from lv.t3At on once it has seen 2 or more enemy towers that still stand */
function t3Time(ctx) {
  const { game, lv, S, pl, res } = ctx;
  if (lv.t3At < 0) return false;
  if (S.hubs.length >= 2 && game.tick >= lv.t3Hubs) return true;
  if (game.tick < lv.t3At) return false;
  // (M7 completeness pass) 2 or more enemy towers seen: the siege unit needs tier 3, so the bank rule is skipped
  if ((ctx.m.tws || []).length >= 2) return true;
  const bank = pl.ore - res.ore >= 300 && pl.flux - res.flux >= 250;
  if (lv.t3Bank) return bank;
  // Hard: even (within a tenth) or ahead of its nearest foe, or floating the same bank
  return bank || S.power * 10 >= neighbourPow(ctx) * 9;
}

/**
 * Hard: the strongest army among the nearest foes (starts at most 1.5 times as far as the nearest foe's start), the
 * ones whose attacks come first; on a big map a far rival no longer holds the expansion back. On two-player maps
 * this is the one foe.
 */
function neighbourPow(ctx) {
  const { game, pl, S } = ctx;
  const myTeam = pl.team;
  let d0 = -1;
  for (const o of game.players) {
    if (!o.alive || o.team === myTeam) continue;
    const d = dist2(o.startX, o.startY, pl.startX, pl.startY);
    if (d0 < 0 || d < d0) d0 = d;
  }
  let foe = 0;
  for (const o of game.players) {
    if (!o.alive || o.team === myTeam) continue;
    if (dist2(o.startX, o.startY, pl.startX, pl.startY) * 4 <= d0 * 9 && S.foePow[o.seat] > foe) foe = S.foePow[o.seat];
  }
  return foe;
}

/** producer type with the most wanted units per existing structure */
function pickProducer(ctx) {
  const { game, seat, S } = ctx;
  const w = mixWeights(ctx);
  let best = null, bs = -1;
  for (const u in w) {
    if (w[u] <= 0 || !usable(ctx, u)) continue;
    for (const p of producers(u)) {
      // the Crane Hall (capProd) is built by the pinnacle's own line, never as a producer (M7 review: no producer
      // guard counts it, so a second one could be ordered)
      if (F[p].capProd || !hasTech(game, seat, TYPES[p].req)) continue;
      let sum = 0, fluxy = false;
      for (const v of TYPES[p].trains) if (w[v] > 0 && usable(ctx, v)) { sum += w[v]; if (TYPES[v].cost.flux >= 75) fluxy = true; }
      if (fluxy && ctx.pl.flux >= 350) sum *= 2; // banked flux: more structures for flux-heavy units
      const s = Math.floor((sum * 100) / (1 + (S.count[p] || 0)));
      if (s > bs) { bs = s; best = p; }
    }
  }
  return best;
}

/**
 * Unit type u is in this computer's roster and trainable now as far as the game allows (docs/ADVANCED.md 7.1): its
 * tier (TYPES[u].deep: 2 or 3) within the computer's tier, and trainBlock (tech setting, pinnacle limit). Classic
 * types (deep 0) are always in; trainBlock is then '' at no cost (no limit), so Classic play is unchanged.
 */
function usable(ctx, u) {
  const T = TYPES[u];
  if (T.deep && T.deep > ctx.tier) return false;
  // the pinnacle limit from the counts scan() made once per think (trainBlock's rule; the backlog's M7 item: it
  // scanned every entity per call); a governor's ctx (no counts) asks trainBlock
  if (T.limit && ctx.S && ctx.S.lim && !ctx.lv.layers) return (ctx.S.lim[u] || 0) < limitOf(ctx.game, T) && (!T.deep || ctx.game.tech === 'deep') && !rosterBlock(ctx.game, ctx.seat, u);
  return !(T.deep || T.limit) || !trainBlock(ctx.game, ctx.seat, u);
}
/** the per-player limit of type T in this game (game.js trainBlock: 1 with 5 or more players) */
const limitOf = (game, T) => (game.players.length >= 5 ? Math.min(1, T.limit) : T.limit);

const PRODUCERS = {};
function producers(u) {
  if (!PRODUCERS[u]) PRODUCERS[u] = Object.keys(TYPES).filter((k) => TYPES[k].trains && TYPES[k].trains.includes(u));
  return PRODUCERS[u];
}

function wantHub(ctx) {
  const { game, seat, S, pl, m } = ctx;
  const f = FACTIONS[pl.faction];
  let best = null, bd = 0;
  for (const b of game.map.bases) {
    const bx = b.x * TILE, by = b.y * TILE;
    let taken = false;
    for (const e of S.mine) if (dist2(e.x, e.y, bx, by) <= T2(7)) { taken = true; break; }
    if (!taken) for (const e of S.otherBld) if (dist2(e.x, e.y, bx, by) <= T2(F[e.t].hub ? 7 : 4) || (enemyBld(game, seat, e) && dist2(e.x, e.y, bx, by) <= T2(14))) { taken = true; break; }
    if (taken) continue;
    let ore = 0;
    for (const n of S.ore) if (dist2(n.x, n.y, bx, by) <= T2(9)) ore++;
    if (ore < 3) continue;
    const d = dist2(bx, by, pl.startX, pl.startY);
    if (!best || d < bd) { best = b; bd = d; }
  }
  if (!best) return;
  let spot = canPlace(game, seat, f.hub, best.x - 2, best.y - 2) ? [best.x - 2, best.y - 2] : findPlacement(game, seat, f.hub, best.x, best.y, 3, 0);
  if (!spot) return;
  build(ctx, f.hub, null, spot);
  void m;
}

const enemyBld = (game, seat, e) => game.players[e.owner].team !== game.players[seat].team;

/** try to start building `type`; reserves its cost when it can't be afforded yet */
function build(ctx, type, near = null, spot = null, own = '') {
  const { game, seat, pl, S, m, issue, res, ai } = ctx;
  const T = TYPES[type];
  if (ctx.lv.layers && !layerBuilds(ctx.lv.layers, type)) return false; // a governor's level builds only its own list
  if (!hasTech(game, seat, T.req)) return false;
  const afford = pl.ore - res.ore >= T.cost.ore && pl.flux - res.flux >= T.cost.flux;
  if (!afford) {
    // save for it, unless flux is the problem (keep spending ore meanwhile)
    if (pl.flux - res.flux >= T.cost.flux) res.ore += T.cost.ore;
    ctx.saving = true;
    return false;
  }
  if (!spot) {
    // a failed placement holds every other structure for 3 s (m.pfail); a Deep Tier key `own` keeps its own timer
    // (M7 completeness pass: a tower that never found room held the tier-3 structure back for minutes)
    const pk = own ? `pf_${own}` : 'pfail';
    if (!F[type].ext && game.tick - (own ? m[pk] || -1e9 : m.pfail) < sec(3)) return false;
    spot = placeFor(ctx, type, near);
    if (!spot) { if (!F[type].ext) m[pk] = game.tick; return false; }
  }
  const cx = spot[0] * TILE + (T.size[0] * TILE) / 2, cy = spot[1] * TILE + (T.size[1] * TILE) / 2;
  const w = nearestOreWorker(ctx, cx, cy, T2(200));
  if (!w) return false;
  issue({ t: 'build', ids: [w.id], type, tx: spot[0], ty: spot[1] });
  const o = w.orders[0];
  if (!o || o.k !== 'build') return false;
  m.pend.push({ w: w.id, t: type, x: spot[0], y: spot[1], at: game.tick });
  res.ore += T.cost.ore; res.flux += T.cost.flux;
  S.count[type] = (S.count[type] || 0) + 1;
  void ai;
  return true;
}

function placeFor(ctx, type, near) {
  const { game, seat, S, m, ai } = ctx;
  const F0 = F[type];
  if (F0.ext) {
    let best = null, bd = 0;
    for (const v of S.vents) {
      if (v.link || v.amount <= 0) continue;
      if (m.pend.some((p) => p.x === v.tx && p.y === v.ty)) continue;
      for (const h of S.hubs) {
        const d = dist2(v.x, v.y, h.x, h.y);
        if (d <= T2(12) && (!best || d < bd)) { best = v; bd = d; }
      }
    }
    return best && canPlace(game, seat, type, best.tx, best.ty) ? [best.tx, best.ty] : null;
  }
  const hub = near || ctx.home;
  const [fx, fy] = ctx.face || front(game, hub, 1); // a governor faces the nearest enemy its team knows of
  let a, b;
  if (F0.tower) { a = 4; b = 3 * (rint(ai.rng, 3) - 1); }
  else {
    // directions relative to the front: front, front-left, front-right, left, right (never the mineral line behind)
    const dirs = [[6, 0], [5, 4], [5, -4], [1, 6], [1, -6]];
    [a, b] = dirs[rint(ai.rng, 5)];
  }
  const cx = Math.floor((hub.x + fx * a - fy * b) / TILE), cy = Math.floor((hub.y + fy * a + fx * b) / TILE);
  let spot = findSpot(ctx, type, cx, cy, F0.tower ? 5 : 8);
  if (!spot && !F0.tower) spot = findSpot(ctx, type, Math.floor(hub.x / TILE), Math.floor(hub.y / TILE), 15);
  if (!spot && !F0.tower) {
    for (const h of S.hubs) {
      if (h === hub) continue;
      spot = findSpot(ctx, type, Math.floor(h.x / TILE), Math.floor(h.y / TILE), 13);
      if (spot) break;
    }
  }
  return spot;
}

/** spiral search for a free spot with a one-tile gap to other structures, off the mining paths */
function findSpot(ctx, type, cx, cy, maxR) {
  const { game, seat, m } = ctx;
  const [w, h] = TYPES[type].size;
  const P = game.P;
  for (let r = 0; r <= maxR; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = cx + dx - (w >> 1), ty = cy + dy - (h >> 1);
        if (ctx.area && !ctx.area(tx, ty, w, h)) continue; // a governor builds inside its base area only
        if (!padFree(P, tx - 1, ty - 1, w + 2, h + 2)) continue;
        if (!canPlace(game, seat, type, tx, ty)) continue;
        if (overlapsPending(m, type, [tx, ty])) continue;
        if (blocksOre(ctx, [tx, ty], [w, h])) continue;
        return [tx, ty];
      }
  return null;
}

function padFree(P, tx, ty, w, h) {
  if (tx < 0 || ty < 0 || tx + w > P.w || ty + h > P.h) return false;
  for (let y = ty; y < ty + h; y++) for (let x = tx; x < tx + w; x++) if (P.block[y * P.w + x] & 2) return false;
  return true;
}

function overlapsPending(m, type, [tx, ty]) {
  const [w, h] = TYPES[type].size;
  for (const p of m.pend) {
    const [pw, ph] = TYPES[p.t].size;
    if (tx - 1 < p.x + pw && tx + w + 1 > p.x && ty - 1 < p.y + ph && ty + h + 1 > p.y) return true;
  }
  return false;
}

/** true when the rect lies between a hub and one of its ore nodes or vents */
function blocksOre(ctx, [tx, ty], [w, h]) {
  const cx = tx * TILE + (w * TILE) / 2, cy = ty * TILE + (h * TILE) / 2;
  for (const hub of ctx.S.hubsAll) {
    if (dist2(cx, cy, hub.x, hub.y) > T2(9)) continue;
    for (const n of ctx.S.ore) {
      if (dist2(n.x, n.y, hub.x, hub.y) > T2(9)) continue;
      // point-to-segment test (hub -> node), with a 1.5 tile margin
      if (segNear(cx, cy, hub.x, hub.y, n.x, n.y, Math.floor((Math.max(w, h) * TILE) / 2) + TILE + TILE / 2)) return true;
    }
    for (const v of ctx.S.vents) {
      if (dist2(v.x, v.y, hub.x, hub.y) > T2(10)) continue;
      if (segNear(cx, cy, hub.x, hub.y, v.x, v.y, Math.floor((Math.max(w, h) * TILE) / 2) + TILE)) return true;
    }
  }
  return false;
}

function segNear(px, py, ax, ay, bx, by, r) {
  const dx = bx - ax, dy = by - ay;
  const L = dx * dx + dy * dy;
  if (L === 0) return dist2(px, py, ax, ay) <= r * r;
  let num = (px - ax) * dx + (py - ay) * dy;
  if (num < 0) num = 0;
  if (num > L) num = L;
  const qx = ax + Math.trunc((dx * num) / L), qy = ay + Math.trunc((dy * num) / L);
  return dist2(px, py, qx, qy) <= r * r;
}

// ---------------------------------------------------------------- research

/**
 * Research the next key of lv.res that is open (docs/ADVANCED.md 7.1): each key only at the structure type that does
 * it (`at`, or the faction's lab for Weapons and Armor), its level read as pl.up[key] || 0, and every other rule
 * (faction, requirements, tier 3, the tech setting) asked of canResearch. Keys of a higher tier than the computer's
 * are passed over. A key it cannot afford yet (after its reservations) ends the look at that structure (it saves).
 */
/** research a computer takes only while its army has a unit it improves (the utility units', Deep Tier M5) */
const UNIT_RES = new Set(['f_anchor', 't_cling', 'f_fuses', 't_roots', 'l_unfold']);
function research(ctx) {
  const { game, seat, lv, S, pl, issue, res } = ctx;
  if (game.tick < lv.resAt || S.armySup < lv.resArmy) return;
  let list = null; // Hard's army-mix order, worked out only once a lab is free
  for (const lab of S.labs) {
    if (lab.res) continue;
    list ||= lv.resMix && ctx.tier >= 3 ? resByMix(ctx) : lv.res;
    for (const up of list) {
      const U = UPGRADES[up];
      if (!U || upgradeAt(U, pl.faction) !== lab.t || upgradeTier(U) > ctx.tier) continue;
      const lvl = pl.up[U.key] || 0;
      if (lvl >= U.level || lvl !== U.level - 1 || pl.busy[up]) continue;
      // the utility units' research (Deep Tier M5) only once the army has one of them
      if (UNIT_RES.has(up) && !upgradeTypes(U).some((t) => S.sup[t])) continue;
      // the rules beyond level and money (faction, requirements, tier 3, the tech setting): a key that is not open is
      // passed over, one that only lacks money is saved for below. Weapons and Armor I-II have no such rules, so a
      // Classic game asks nothing more than before.
      if (U.faction || (U.req && U.req.length) || U.tier || U.deep) {
        const ok = canResearch(game, seat, lab, up);
        if (!ok.ok && !ok.why.startsWith('Not enough')) continue;
        // research other than Weapons and Armor once the tier-3 structure stands (7.2), so a lab is free for W/A III
        // when it opens; a computer below tier 3 never builds that structure and researches its tier-2 keys freely
        // (Chapter 2, E9) a seat whose roster leaves the tier-3 structure out never builds it: it researches freely too
        if (lv.resT3 && ctx.tier >= 3 && U.key !== 'w' && U.key !== 'a' && !hasTech(game, seat, [FACTIONS[pl.faction].t3]) && !rosterBlock(game, seat, FACTIONS[pl.faction].t3)) continue;
      }
      if (pl.ore - res.ore < U.cost.ore || pl.flux - res.flux < U.cost.flux) {
        // Deep Tier research (W/A III, faction research) is saved for, like a structure (build()): ore is held back
        // only while the flux is there, the flux held back never exceeds the bank (as trainArmy), and only one item
        // per think, however many labs are free, so the army keeps training around it. Classic keys only wait, as
        // they always did.
        if (U.deep && !ctx.resSaved) {
          const fl = pl.flux - res.flux;
          if (fl >= U.cost.flux) res.ore += U.cost.ore;
          res.flux += Math.min(U.cost.flux, Math.max(0, fl));
          ctx.resSaved = true;
        }
        break;
      }
      issue({ t: 'research', id: lab.id, up });
      break;
    }
  }
}

/**
 * Hard's research order (docs/ADVANCED.md 7.2, lv.resMix): lv.res with the research other than Weapons and Armor
 * sorted by the value of the army it improves (an effect's `types`, or every unit of its faction), most first; ties
 * and Weapons and Armor keep their list order (a stable sort of integers, so every client agrees).
 */
function resByMix(ctx) {
  const { lv, S } = ctx;
  const gain = new Map();
  for (const up of lv.res) {
    const U = UPGRADES[up];
    if (!U || U.key === 'w' || U.key === 'a' || !U.effect) continue;
    const fx = U.effect, ts = upgradeTypes(U);
    let v = 0;
    for (const e of S.army) if (ts.includes(e.t) || ts.includes(MOBILE[e.t]) || (fx.faction && TYPES[e.t].faction === fx.faction)) v += F[e.t].value;
    gain.set(up, v);
  }
  if (!gain.size) return lv.res;
  const items = lv.res.filter((up) => gain.has(up)).sort((a, b) => gain.get(b) - gain.get(a));
  let i = 0;
  return lv.res.map((up) => (gain.has(up) ? items[i++] : up));
}

// ---------------------------------------------------------------- army production

function mixWeights(ctx) {
  const { fx, S } = ctx;
  const w = {};
  const mix = ctx.lv.micro && ctx.lv.fxHard && fx.hard ? fx.hard.mix : fx.mix;
  for (const u in mix) w[u] = mix[u];
  if (S.foeSup > 0) {
    const air = Math.floor((S.foeAir * 100) / S.foeSup), arm = Math.floor((S.foeArm * 100) / S.foeSup);
    const light = 100 - arm;
    const k = ctx.lv.adapt; // how strongly the mix follows the enemy's
    for (const u in fx.aa) w[u] += Math.floor((fx.aa[u] * air * k) / 25);
    for (const u in fx.arm) w[u] += Math.floor((fx.arm[u] * Math.max(0, arm - 30) * k) / 25);
    for (const u in fx.light) w[u] += Math.floor((fx.light[u] * Math.max(0, light - 50) * k) / 25);
  }
  // spend floating flux on flux-heavy units
  if (ctx.pl.flux >= 400) for (const u in w) if (TYPES[u].cost.flux >= 75) w[u] += 15;
  // Deep Tier support caster (7.1): one per 10 army supply, at most 2 (a computer only, never a governed base);
  // after the flux bonus, so floating flux never trains a caster past the cap
  // A Full base (layers 'full', AUTOMATION.md 5.2) trains them too, by the same rules over the enemies its seat has
  // seen; Defend ('def') never does. The computer's presets have no layers.
  const lay = ctx.lv.layers;
  if (fx.caster && ctx.tier >= 2 && (!lay || lay === 'full')) w[fx.caster] = casterWeight(ctx, fx.caster);
  if (fx.util && ctx.tier >= 2 && (!lay || lay === 'full')) w[fx.util] = utilWeight(ctx, fx.util);
  // (a Full base trains Breakers and Sowers, never the Heliostat: nothing there would unfold it, and folded it only glints)
  if (fx.siege && ctx.tier >= 3 && (!lay || (lay === 'full' && !TYPES[fx.siege].mode))) w[fx.siege] = siegeWeight(ctx, fx.siege);
  // Deep Tier pinnacle (7.1, 7.2; M7): a computer's mix only (a governed base never trains a capital, decision 13 of
  // docs/AUTOMATION.md), from lv.capAt on
  if (fx.cap && ctx.tier >= 3 && !lay && ctx.lv.capAt >= 0 && ctx.game.tick >= ctx.lv.capAt) w[fx.cap] = capWeight(ctx, fx.cap);
  for (const u in w) if (w[u] < 0) w[u] = 0;
  return w;
}

function trainArmy(ctx) {
  const { game, seat, lv, S, pl, issue, res } = ctx;
  if (!S.prods.length) return;
  const w = mixWeights(ctx);
  const slow = lv.prodUp < 100;
  if (slow) idleScan(ctx, S.prods, lv.prodUp);
  // one free slot per producer; deeper queues only while the bank is large (and never below full uptime)
  for (let round = 0; round < (slow ? 1 : lv.qdepth); round++) {
    if (round > 0 && pl.ore - res.ore < 250) break;
    const cands = [];
    for (const p of S.prods) {
      if (p.queue.length > round || (slow && resting(ctx, p))) continue;
      for (const u of TYPES[p.t].trains) if (w[u] > 0 && hasTech(game, seat, TYPES[u].req) && usable(ctx, u)) cands.push([p, u]);
    }
    // greedy by deficit: the most wanted unit first; save for it when ore is short. A Full base (layers 'full')
    // takes the first of each caster, utility or siege unit its mix wants ahead of the rest (FULL_FIRST): their weight
    // of 30 never beats line units the enemy's mix raised (Thornkin's Spitters at 135 against flyers), so a 40-supply
    // army would never get one (BACKLOG, A4 review)
    const first = lv.layers === 'full' && S.armySup >= FULL_FIRST_AT ? fullFirst(ctx, w) : null;
    // (M7) a wanted pinnacle goes first: weight 30 never beat the line units at a shared producer (Bone Pit,
    // Skyloom), so Hard Thornkin and Lumen trained one in 17 and 5 % of their games over 14 minutes; short of ore,
    // the computer saves for it (below)
    let capU = ctx.fx.cap && w[ctx.fx.cap] > 0 ? ctx.fx.cap : '';
    // (M7 completeness pass) a computer that has seen 2 or more enemy towers and has no siege unit takes its first
    // one ahead of the line units too (BACKLOG's "first siege unit ahead"): at weight 30 it could lose to them at a
    // shared producer for the rest of the game (the siege-use gate, BALANCE.md 18.1)
    let sgU = !lv.layers && ctx.fx.siege && w[ctx.fx.siege] > 0 && !(S.sup[ctx.fx.siege] || 0) && (ctx.m.tws || []).length >= 2 ? ctx.fx.siege : '';
    // (M7 review) so does the first utility unit once it has work (utilWeight: enemy flyers for the Jackrig and the
    // Burrback, light melee for the Carillon): at weight 30 it lost to the line units at a shared producer, and Hard
    // Forge trained no Jackrig in the rule-picked deep-roster games against flyers
    let utU = !lv.layers && ctx.fx.util && w[ctx.fx.util] > 0 && !(S.sup[ctx.fx.util] || 0) ? ctx.fx.util : '';
    // (H1) ambushed by a unit lying low (ambush): the first support caster, a detector, goes ahead of everything (a
    // Defend base, which never trains casters otherwise, too)
    let dtU = ctx.m.amb > game.tick && ctx.fx.caster && !(S.sup[ctx.fx.caster] || 0) && usable(ctx, ctx.fx.caster) ? ctx.fx.caster : '';
    if (dtU && !(w[dtU] > 0)) {
      w[dtU] = 30;
      if (round === 0) for (const p of S.prods) if (!p.queue.length && !(slow && resting(ctx, p)) && TYPES[p.t].trains.includes(dtU) && hasTech(game, seat, TYPES[dtU].req)) cands.push([p, dtU]);
    }
    while (cands.length) {
      let bi = 0, bs = 0;
      for (let i = 0; i < cands.length; i++) {
        const u = cands[i][1];
        const s = (first && first.has(u)) || u === capU || u === sgU || u === utU || u === dtU ? FULL_FIRST : w[u] * (S.armySup + 10) - 100 * (S.sup[u] || 0);
        if (i === 0 || s > bs) { bi = i; bs = s; }
      }
      const [p, u] = cands[bi];
      const T = TYPES[u];
      if (pl.supply + T.supply > pl.supplyCap) {
        // (M7 review) a pinnacle, first siege or first utility unit that does not fit drops out and the rest still train: the
        // return stopped all army training at 193-199 of 200 supply while a second pinnacle was wanted
        if (u !== capU && u !== sgU && u !== utU && u !== dtU) return;
        for (let i = cands.length - 1; i >= 0; i--) if (cands[i][1] === u) cands.splice(i, 1);
        if (u === capU) capU = ''; else if (u === sgU) sgU = ''; else if (u === utU) utU = ''; else dtU = '';
        continue;
      }
      const ore = pl.ore - res.ore, flux = pl.flux - res.flux;
      if (ore >= T.cost.ore && flux >= T.cost.flux) {
        const before = p.queue.length;
        issue({ t: 'train', ids: [p.id], type: u });
        if (p.queue.length > before) { S.sup[u] = (S.sup[u] || 0) + T.supply; S.armySup += T.supply; if (T.limit && S.lim) S.lim[u] = (S.lim[u] || 0) + 1; if (slow) filled(ctx, p); if (first) first.delete(u); }
        for (let i = cands.length - 1; i >= 0; i--) if (cands[i][0] === p) cands.splice(i, 1);
      } else if (ore >= T.cost.ore) {
        // flux is the bottleneck: try other units
        for (let i = cands.length - 1; i >= 0; i--) if (cands[i][1] === u) cands.splice(i, 1);
      } else {
        res.ore += T.cost.ore;
        res.flux += Math.min(T.cost.flux, Math.max(0, flux));
        for (let i = cands.length - 1; i >= 0; i--) if (cands[i][0] === p) cands.splice(i, 1);
      }
    }
  }
}

/** the score that puts a Full base's first caster, utility or siege unit ahead of every line unit */
const FULL_FIRST = 1e9;
/** ... once the army has this much supply (its line first) */
const FULL_FIRST_AT = 20;
/** the caster, utility and siege units a Full base's mix wants (weight > 0) and it has none of yet */
function fullFirst(ctx, w) {
  const fx = FX[ctx.pl.faction], out = new Set();
  for (const u of [fx.caster, fx.util, fx.siege]) if (u && w[u] > 0 && !(ctx.S.sup[u] || 0)) out.add(u);
  return out;
}

// ---------------------------------------------------------------- army control

function army(ctx) {
  const { game, seat, lv, m, S, issue } = ctx;
  const tick = game.tick;

  // rally point for production structures
  const ral = [];
  for (const p of S.prods) if (!p.rally || p.rally.x !== m.rx || p.rally.y !== m.ry) ral.push(p.id);
  if (ral.length) issue({ t: 'rally', ids: ral, x: m.rx, y: m.ry });

  // threats: armed enemy units near my structures
  let threat = 0, tx = 0, ty = 0, td = -1;
  if (S.foes.length) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of S.mine) { if (b.x < x0) x0 = b.x; if (b.y < y0) y0 = b.y; if (b.x > x1) x1 = b.x; if (b.y > y1) y1 = b.y; }
    const R = 11 * TILE;
    for (const e of S.foes) {
      if (e.x < x0 - R || e.x > x1 + R || e.y < y0 - R || e.y > y1 + R) continue;
      let dmin = -1;
      for (const b of S.mine) {
        const d = dist2(e.x, e.y, b.x, b.y);
        if (dmin < 0 || d < dmin) dmin = d;
      }
      if (dmin > R * R) continue;
      threat += pow(e);
      if (td < 0 || dmin < td) { td = dmin; tx = e.x; ty = e.y; }
    }
  }
  ctx.threat = threat;

  if (lv.workerDefense && threat > 0) workerDefense(ctx, tx, ty);
  // (H1) the answer to an ambush, part three: with no threat in sight, the army walks onto the spot it was hit from
  // (contact reveals units lying low within 3 tiles; firing reveals the rest) until one of its units stands within 2
  // tiles of it, once it has 8 supply. Without this the army went home each time the ambushers hid again, 5 s after
  // their last shot
  if (threat === 0 && m.hunt && m.amb > tick && S.armySup >= 8) {
    let there = false;
    for (const u of S.army) if (dist2(u.x, u.y, m.ax, m.ay) <= T2(2)) { there = true; break; }
    if (there) m.hunt = 0;
    else { threat = 1; tx = m.ax; ty = m.ay; }
  }

  // mode transitions
  if (threat > 0) {
    if (m.mode !== 'attack') { m.mode = 'defend'; m.dx = tx; m.dy = ty; }
    else if (threat * 100 >= lv.recallPct * Math.max(1, S.power)) { m.mode = 'defend'; m.dx = tx; m.dy = ty; m.dt = 0; }
  } else if (m.mode === 'defend') {
    m.mode = 'home';
    sendHome(ctx, true);
  }
  if (m.mode === 'defend') {
    m.dx = tx; m.dy = ty;
    // Hard (micro): against a stronger raid away from the main base, wait at the rally point (in front of the main
    // base and its tower, where reinforcements arrive) instead of feeding the army into it; engage once strong enough
    if (lv.micro) {
      const far = ctx.home && dist2(tx, ty, ctx.home.x, ctx.home.y) > T2(12);
      let raid = 0; // the whole raiding force, also the part not yet near a structure
      if (far) for (const e of S.foes) if (dist2(e.x, e.y, tx, ty) <= T2(12)) raid += pow(e);
      // hold while the raid is stronger than the army (until it is below 80 % of it)
      if (far && raid * 10 > S.power * (m.th ? 8 : 10)) { m.th = 1; m.dx = m.rx; m.dy = m.ry; } else m.th = 0;
    }
  }

  if (m.mode === 'home') {
    if (readyToAttack(ctx)) startAttack(ctx);
    else if (tick - m.hm >= sec(2)) { m.hm = tick; sendHome(ctx, false); }
  }
  if (m.mode === 'attack') attack(ctx);
  else if (m.mode === 'defend') defend(ctx);
  if (lv.micro) tactics(ctx);
}

/** a unit pulled out of the fight to heal (lv.micro); the army orders leave it alone until it is back */
const healing = (m, u) => m.rt !== undefined && m.rt[u.id] !== undefined;

function sendHome(ctx, all) {
  const { m, S, issue } = ctx;
  const ids = [];
  for (const u of S.army) {
    if ((!all && (u.orders.length || F[u.t].form)) || healing(m, u)) continue;
    if (dist2(u.x, u.y, m.rx, m.ry) > T2(7)) ids.push(u.id);
  }
  if (ids.length) issue({ t: 'attack', ids, x: m.rx, y: m.ry });
}

function readyToAttack(ctx) {
  const { game, lv, m, S, pl } = ctx;
  const tick = game.tick;
  if (tick < lv.first || tick < m.cool || !S.army.length) return false;
  // (Chapter 2, E10) the stand-in's siege profile: the first attack waits for its siege units, at most until 15:00
  if (lv.siegeWait && !m.waves && tick < sec(900) && siegeCount(ctx) < lv.siegeWait) return false;
  if (pl.supply >= 150 || S.power >= 3 * m.need) return true;
  if (S.power < m.need) return false;
  if (!lv.ratio || tick >= sec(900)) return true;
  // compare with the nearest enemy's army
  const tgt = pickTarget(ctx, m.rx, m.ry);
  if (!tgt) return false;
  // their army plus the towers around the target
  let foe = S.foePow[tgt.owner];
  for (const b of S.foeBld) if (F[b.t].tower && b.done && b.owner === tgt.owner && dist2(b.x, b.y, tgt.x, tgt.y) <= T2(14)) foe += 250;
  return S.power * 10 >= foe * lv.ratio;
}

/** the faction's siege units standing (both forms; not queued) */
function siegeCount(ctx) {
  const sg = ctx.fx.siege;
  let n = 0;
  if (sg) for (const u of ctx.S.army) if ((F[u.t].form ? MOBILE[u.t] : u.t) === sg) n++;
  return n;
}

function pickTarget(ctx, x, y) {
  const { S } = ctx;
  let best = null, bd = 0;
  for (const b of S.foeBld) {
    const d = dist2(b.x, b.y, x, y) + (F[b.t].tower ? T2(4) : 0);
    if (!best || d < bd) { best = b; bd = d; }
  }
  return best;
}

function startAttack(ctx) {
  const { m, S } = ctx;
  const t = pickTarget(ctx, m.rx, m.ry);
  if (!t) return;
  m.mode = 'attack';
  m.atk = S.power;
  m.waves++;
  m.st = 0;
  const { game, lv } = ctx;
  const d = isqrt(dist2(t.x, t.y, m.rx, m.ry));
  if (lv.stage && d > 24 * TILE) {
    // gather at a staging point short of the target first, so the army arrives together
    const sx = t.x + Math.trunc(((m.rx - t.x) * 14 * TILE) / d), sy = t.y + Math.trunc(((m.ry - t.y) * 14 * TILE) / d);
    const n = nearestWalkable(game.P, Math.floor(sx / TILE), Math.floor(sy / TILE), 8);
    if (n) {
      m.st = 1; m.sx = n[0] * TILE + TILE / 2; m.sy = n[1] * TILE + TILE / 2; m.st0 = game.tick;
      m.tid = t.id; m.tx = t.x; m.ty = t.y;
      ctx.issue({ t: 'attack', ids: S.army.filter((u) => !healing(m, u)).map((u) => u.id), x: m.sx, y: m.sy });
      return;
    }
  }
  setTarget(ctx, t, true);
}

function setTarget(ctx, t, all) {
  const { m, S, issue } = ctx;
  m.tid = t.id; m.tx = t.x; m.ty = t.y; m.st = 0;
  const ids = [];
  for (const u of S.army) if ((all || !u.orders.length) && !healing(m, u)) ids.push(u.id);
  if (ids.length) issue({ t: 'attack', ids, x: t.x, y: t.y });
}

function attack(ctx) {
  const { game, lv, m, S, issue } = ctx;
  // wave: units away from home or already marching
  const away = [];
  let wx = 0, wy = 0, wp = 0;
  for (const u of S.army) {
    const o = u.orders[0];
    if (healing(m, u)) continue;
    if (dist2(u.x, u.y, m.rx, m.ry) > T2(12) || (o && (o.k === 'amove' || o.k === 'attack') && o.x !== m.rx)) {
      away.push(u); wx += u.x; wy += u.y; wp += pow(u);
    }
  }
  if (!away.length) {
    if (lv.group >= 99 || !S.army.length) { m.mode = 'home'; m.cool = game.tick + sec(20); return; }
  }
  let t = entity(game, m.tid);
  if (!t) {
    const cx = away.length ? Math.floor(wx / away.length) : m.rx, cy = away.length ? Math.floor(wy / away.length) : m.ry;
    t = pickTarget(ctx, cx, cy);
    if (!t) { m.mode = 'home'; return; }
    setTarget(ctx, t, true);
  }
  if (m.st === 1) {
    // staging: wait until most of the army is there (or 25 s)
    let near = 0;
    for (const u of S.army) if (dist2(u.x, u.y, m.sx, m.sy) <= T2(7)) near++;
    if (near * 10 >= S.army.length * 7 || game.tick - m.st0 > sec(25)) { m.st = 0; setTarget(ctx, t, true); }
    else {
      const idle = S.army.filter((u) => !u.orders.length && !F[u.t].form && !healing(m, u) && dist2(u.x, u.y, m.sx, m.sy) > T2(7)).map((u) => u.id);
      if (idle.length) issue({ t: 'attack', ids: idle, x: m.sx, y: m.sy });
      return;
    }
  }
  // retreat when losing badly
  if (lv.retreat && away.length) {
    const cx = Math.floor(wx / away.length), cy = Math.floor(wy / away.length);
    let local = 0;
    for (const e of S.foes) if (dist2(e.x, e.y, cx, cy) <= T2(11)) local += pow(e);
    for (const b of S.foeBld) if (F[b.t].tower && b.done && dist2(b.x, b.y, cx, cy) <= T2(10)) local += 250;
    // Normal: after losing half the wave and outnumbered; Hard (micro): as soon as it is clearly outnumbered there
    if ((lv.micro || wp * 2 < m.atk) && wp * 10 < local * 7) {
      const ids = away.map((u) => u.id);
      issue({ t: 'move', ids, x: m.rx, y: m.ry });
      m.mode = 'home';
      m.cool = game.tick + sec(30);
      m.need = Math.min(m.need + Math.floor(m.need / 4), lv.need * 3);
      return;
    }
  }
  // reinforcements and idle units
  const idleHome = [], idleAway = [];
  for (const u of S.army) {
    if (u.orders.length || healing(m, u) || F[u.t].form) continue; // an anchored unit stays until utility() packs it
    if (dist2(u.x, u.y, m.rx, m.ry) <= T2(12)) idleHome.push(u.id); else idleAway.push(u.id);
  }
  if (idleAway.length) issue({ t: 'attack', ids: idleAway, x: t.x, y: t.y });
  if (idleHome.length >= lv.group) issue({ t: 'attack', ids: idleHome, x: t.x, y: t.y });
}

function defend(ctx) {
  const { game, m, S, issue } = ctx;
  if (m.th) { holdHome(ctx); return; }
  const ids = [];
  const fresh = game.tick - m.dt >= sec(2);
  for (const u of S.army) {
    const o = u.orders[0];
    if (healing(m, u)) continue;
    if (!o) { if (!F[u.t].form) ids.push(u.id); continue; }
    if (!fresh) continue;
    if (o.k === 'move' || (o.k === 'amove' && dist2(o.x, o.y, m.dx, m.dy) > T2(8))) ids.push(u.id);
    // patrol and guard (docs/AUTOMATION.md 7.1) are re-tasked like an attack-move away from the threat; the computer
    // never gives these orders (a seat it takes over loses them, dropAuto), so this is reached only if one remains
    else if ((o.k === 'patrol' || o.k === 'guard') && dist2(u.x, u.y, m.dx, m.dy) > T2(8)) ids.push(u.id);
  }
  if (ids.length) { issue({ t: 'attack', ids, x: m.dx, y: m.dy }); if (fresh) m.dt = game.tick; }
}

/** Hard against a stronger raid: walk (not fight) back to the rally point and wait there */
function holdHome(ctx) {
  const { m, S, issue } = ctx;
  const walk = [], wait = [];
  for (const u of S.army) {
    if (healing(m, u)) continue;
    const o = u.orders[0];
    if (dist2(u.x, u.y, m.rx, m.ry) > T2(8)) { if (!o || o.k !== 'move' || o.x !== m.rx || o.y !== m.ry) walk.push(u.id); }
    else if (!o && !F[u.t].form) wait.push(u.id);
  }
  if (walk.length) issue({ t: 'move', ids: walk, x: m.rx, y: m.ry });
  if (wait.length) issue({ t: 'attack', ids: wait, x: m.rx, y: m.ry });
}

/** with no army at home, nearby workers fight off a small raid */
function workerDefense(ctx, tx, ty) {
  const { m, S, issue } = ctx;
  if (ctx.threat > 260) return;
  for (const u of S.army) if (dist2(u.x, u.y, tx, ty) <= T2(14)) return;
  let tgt = null, bd = 0;
  for (const e of S.foes) {
    if (F[e.t].air) continue;
    const d = dist2(e.x, e.y, tx, ty);
    if (d <= T2(4) && (!tgt || d < bd)) { tgt = e; bd = d; }
  }
  if (!tgt) return;
  const ids = [];
  for (const w of S.workers) {
    if (ids.length >= 5 || w.inside || isPendingWorker(m, w.id)) continue;
    const o = w.orders[0];
    if (o && o.k === 'attack') continue;
    if (dist2(w.x, w.y, tgt.x, tgt.y) <= T2(6)) ids.push(w.id);
  }
  if (ids.length) issue({ t: 'attack', ids, target: tgt.id });
}

// ---------------------------------------------------------------- support casters and aimed spells (Deep Tier M4)
//
// docs/ADVANCED.md 7.1, 7.2. Casters (TYPES[u].support) are trained at one per 10 army supply, at most 2 (7.1 says
// about one per 8, at most 3: tuned with aimatch, BALANCE.md 14). The
// army's position orders (attack-moves and moves) pass them over: support() gives each a plain move to the centre of
// the fighters around it, snapped to a 4-tile grid, re-issued only when that point changes or the caster strayed more
// than 3 tiles from it (attack-move would walk a caster to the front). Aimed spells (lv.casts) read only what the
// seat sees: a candidate point and every unit counted there must be inside the sight of one of its own units or
// structures (the fog formula), so the computer never casts into the fog.
//   casts 1 (Normal): every 2 s, at most one cast per 8 s: Rotsap or Shatter Tone at 4 or more armed enemies in the
//     area, Brace at 4 or more own Forge ground units in the reach of enemy blast weapons.
//   casts 2 (Hard): every think: the point covering the most value: Rotsap weighted to armour and machines, Shatter
//     Tone to regeneration and shields, Brace where enemy blast weapons are aimed; never on units already affected.

// ---------------------------------------------------------------- utility units (Deep Tier M5)
//
// docs/ADVANCED.md 7.1. One utility unit per faction (FX[f].util), trained only against the enemy it answers: the
// Jackrig and the Burrback one per UTIL[u].per supply of enemy air units, the Carillon one per `per` supply of
// enemy light melee units (S.foeSwarm: Skitters, Wardens; ADVANCED.md 7.1); at most `max`, and never past `share` % of
// the army's supply. (Counting light ranged units too made Normal Lumen train Carillons in every game, against
// Riflemen and Spitters that outrange them: Forge-Lumen 72 %, Thornkin-Lumen 66 %; one per 6 left Tallow Drift
// Thornkin-Lumen at 78 %, one per 10 at 72 %: BALANCE.md 15.) The Jackrig's form: utility() anchors a mobile one
// when enemy flyers come within 10 tiles and no enemy ground unit is within 5 (the sim's own test, anchorThreats:
// what the unit itself would react to; never one walking a move order or pulled out to heal), and packs an anchored
// one PACK_AFTER after the last flyer left, or at once for ground units close with no flyer in its reach; the army's
// idle orders pass anchored units over (F.form).
const UTIL = {
  f_outrig: { per: 4, max: 4, share: 25, by: 'air' },
  t_burr: { per: 3, max: 6, share: 30, by: 'air' },
  l_carillon: { per: 10, max: 4, share: 20, by: 'swarm' },
};
/** the utility unit's weight in the army mix: 30 while fewer than wanted, else 0 */
function utilWeight(ctx, u) {
  const { S } = ctx;
  const U = UTIL[u];
  if (!U) return 0;
  const work = U.by === 'air' ? S.foeAir : S.foeSwarm;
  const want = Math.min(U.max, Math.floor(work / U.per));
  const have = S.sup[u] || 0;
  if (have * 100 >= U.share * Math.max(1, S.armySup)) return 0;
  return Math.floor(have / TYPES[u].supply) < want ? 30 : 0;
}
/** the Jackrig's form for the computer (see the section comment); m.ow: id -> the last tick a flyer was near */
function utility(ctx) {
  const { game, m, S, issue } = ctx;
  if (!m.ow) m.ow = {};
  const ow = {}, up = [], down = [];
  const hz = {}, hup = [], hdown = [];
  for (const u of S.utils) {
    const T = TYPES[u.t];
    if (!T.mode.auto) { helioMode(ctx, u, hz, hup, hdown); continue; }
    const o = u.orders[0];
    if (o && o.k === 'mode') { if (m.ow[u.id] !== undefined) ow[u.id] = m.ow[u.id]; continue; }
    // a mobile one the army sends somewhere (a retreat, the rally, out to heal) walks on: anchoring would leave it behind
    if (!F[u.t].form && ((o && o.k === 'move') || healing(m, u))) continue;
    const [air, ground, reach] = anchorThreats(game, u);
    if (!F[u.t].form) { if (air && !ground) { up.push(u.id); ow[u.id] = game.tick; } continue; }
    const last = air ? game.tick : m.ow[u.id] !== undefined ? m.ow[u.id] : game.tick;
    if (game.tick - last >= PACK_AFTER || (ground && !reach)) down.push(u.id);
    else ow[u.id] = last;
  }
  m.ow = ow;
  m.hz = hz;
  if (up.length || hup.length) issue({ t: 'cast', ab: 'mode', ids: up.concat(hup), dir: 1 });
  if (down.length || hdown.length) issue({ t: 'cast', ab: 'mode', ids: down.concat(hdown), dir: -1 });
}

// ---------------------------------------------------------------- siege units (Deep Tier M6)
//
// docs/ADVANCED.md 7.1, 7.2. One siege unit per faction (FX[f].siege: Breaker, Sower, Heliostat), trained once the
// computer plays tier 3 and can make it: one while the enemy shows fewer than 2 towers (SIEGE_BASE), up to SIEGE_MAX
// once it has seen 2 or more enemy towers or an attack of its failed (m.need raised by a retreat), never past
// SIEGE_SHARE % of the army's supply. The towers counted are the ones its own units or structures have seen (m.tws,
// the fog formula; a governed base counts the towers in its seat's seen memory). Breakers and Sowers fire on what they
// see by themselves (sight covers their reach); Hard steps a siege unit back from enemies inside its minimum range
// (tactics, rule 4). The Heliostat (helioMode) unfolds only by the computer's order: Normal when its army attacks and
// an enemy structure is in the unfolded reach, Hard also against enemy units in reach when none is within HELIO_SAFE
// (behind its line); both fold again when nothing was in reach for HELIO_IDLE, at once when an armed enemy ground unit
// comes inside the minimum range; an army order to a deployed one packs it (the sim), so it leapfrogs with the front.
// M7 completeness pass (the siege-use gate, BALANCE.md 18.1): with 2 or more enemy towers seen (alive), the first
// siege unit goes ahead of the line units in trainArmy (like the pinnacle), and from lv.t3At on the tier-3 structure
// no longer waits for the bank (t3Time); the tier-3 structure and the pinnacle's producer keep their own placement
// timer in build() (`own`), so a tower that finds no room no longer holds them back.
const SIEGE_BASE = 1, SIEGE_MAX = 3, SIEGE_SHARE = 25;
const HELIO_SAFE = 6 * TILE, HELIO_IDLE = sec(3);

/** the enemy towers this computer knows: seen by its own units or structures (m.tws, ids), or in a governed base's
 *  seen memory */
function towersKnown(ctx) {
  const { S, m } = ctx;
  if (ctx.lv.layers) { let n = 0; for (const b of S.foeBld) if (F[b.t] && F[b.t].tower) n++; return n; }
  const ids = (m.tws || []).filter((id) => entity(ctx.game, id));
  let vis = null;
  for (const b of S.foeBld) {
    if (!F[b.t].tower || !b.done || ids.includes(b.id)) continue;
    vis ||= new Map();
    if (seenBySeat(ctx, b, vis)) ids.push(b.id);
  }
  m.tws = ids;
  return ids.length;
}

/** the siege unit's weight in the army mix: 30 while fewer than wanted (see the section comment), else 0 */
function siegeWeight(ctx, u) {
  const { S, m, lv } = ctx;
  const T = TYPES[u];
  const have = S.sup[u] || 0;
  if (have * 100 >= SIEGE_SHARE * Math.max(1, S.armySup)) return 0;
  // Hard (lv.siegeLate): no siege unit before Weapons or Armor III is under way, so the siege units do not take the
  // flux that research needs (Hard's W/A III adoption fell from 59 to 44 % without it, BALANCE.md 17); except once
  // it has seen 2 or more enemy towers (M7, the siege-use gate: then the towers are what holds it back)
  const tws = towersKnown(ctx);
  if (lv.siegeLate && !siegeTime(ctx.pl) && tws < 2) return 0;
  const want = tws >= 2 || (!lv.layers && m.need > lv.need) ? SIEGE_MAX : SIEGE_BASE;
  return Math.floor(have / T.supply) < want ? 30 : 0;
}

/** Weapons III or Armor III done or under way at the seat (lv.siegeLate) */
const siegeTime = (pl) => (pl.up.w || 0) >= 3 || (pl.up.a || 0) >= 3 || !!pl.busy.w3 || !!pl.busy.a3;

/** what a Heliostat u could hit unfolded: [a structure in reach, an armed enemy ground unit in reach, the gap of the
 *  nearest armed enemy ground unit, a seen enemy tower whose reach covers u or null] (edge distances; only what the
 *  seat's units and structures see now, the fog formula: the unfolded reach goes past the folded walker's own sight) */
function helioView(ctx, u, vis) {
  const { game, seat } = ctx;
  const D = TYPES[F[u.t].form ? u.t : TYPES[u.t].mode.to].weapon;
  let bld = false, unit = false, near = 1 << 30, tw = null;
  nearby(game, u.x, u.y, D.range + 2 * TILE, (e) => {
    if (e.dead || e.inside || e.owner < 0 || game.players[e.owner].team === game.players[seat].team) return;
    const E = TYPES[e.t];
    if (E.air || E.kind === 'resource') return;
    const g = gap(u, e);
    if (g > D.range && (E.kind === 'building' || !E.weapon || F[e.t].worker)) return; // (no sight test needed)
    if (!seenBySeat(ctx, e, vis)) return;
    if (E.kind === 'building') {
      if (g <= D.range - TILE / 2 && g >= D.min) bld = true;
      // (M7, the M6 review's item) a finished tower whose reach covers the walker: like an enemy within HELIO_SAFE
      if (F[e.t].tower && e.done && covers(e, u.x, u.y, TYPES[u.t].radius + TILE / 2) && (!tw || e.id < tw.id)) tw = e;
      return;
    }
    if (!E.weapon || F[e.t].worker) return;
    if (g < near) near = g;
    if (g <= D.range && g >= D.min) unit = true;
  });
  return [bld, unit, near, tw];
}

/** a Heliostat's form for the computer (see the section comment); hz: id -> the last tick it had something in reach */
function helioMode(ctx, u, hz, up, down) {
  const { game, seat, m, lv } = ctx;
  const o = u.orders[0];
  if (o && o.k === 'mode') { if (m.hz && m.hz[u.id] !== undefined) hz[u.id] = m.hz[u.id]; return; }
  if (healing(m, u)) return;
  const D = TYPES[F[u.t].form ? u.t : TYPES[u.t].mode.to].weapon;
  const [bld, unit, near, tw] = helioView(ctx, u, ctx.hvis || (ctx.hvis = new Map()));
  const hard = lv.micro;
  if (tw && !(o && o.k === 'move')) {
    // inside a seen tower's reach (BACKLOG, M6 review): never unfold there; walk out of it (a deployed one is packed
    // first by the move, the sim's pack-first), to unfold from outside the tower's reach, which the beam outranges
    const T = TYPES[tw.t], hw = (T.size[0] * TILE) / 2;
    const out = tw.T.weapon.range + hw + TYPES[u.t].radius + TILE + TILE / 2 - isqrt(dist2(u.x, u.y, tw.x, tw.y));
    const p = out > 0 && stepAway(game, u, tw.x, tw.y, out);
    // (no attack queued behind: the army's idle orders send it on, and the next look unfolds it before it is back in)
    if (p) ctx.issue({ t: 'move', ids: [u.id], x: p[0], y: p[1] });
    return;
  }
  if (!F[u.t].form) {
    if (o && o.k === 'move') return; // a retreat, a regroup: walks on
    if (near <= D.min + TILE) return; // too close to fire unfolded
    if ((bld && (hard || m.mode === 'attack')) || (hard && unit && near >= HELIO_SAFE)) { up.push(u.id); hz[u.id] = game.tick; }
    return;
  }
  if (near < D.min) { down.push(u.id); return; }
  const busy = bld || (unit && (hard || u.target));
  const last = busy ? game.tick : m.hz && m.hz[u.id] !== undefined ? m.hz[u.id] : game.tick;
  if (game.tick - last >= HELIO_IDLE) down.push(u.id);
  else hz[u.id] = last;
}

// ---------------------------------------------------------------- pinnacles (Deep Tier M7)
//
// docs/ADVANCED.md 3.11, 7.1, 7.2. One pinnacle per faction (FX[f].cap: Dockbarge, Rootmaw, Gloriole), trained by a
// computer playing tier 3 from lv.capAt on (Normal 12:00, Hard 11:00): one per CAP_PER army supply, the pinnacle's
// own supply counted in (the first at 22 army supply; queued units count), within the per-player limit (2; 1 with 5
// or more players: usable); it goes first in trainArmy, and the seat builds the pinnacle's producer a minute before
// lv.capAt if it has none. Never by a governed base. In the army it is an ordinary unit (Field Dock, Drain, Covering Light and Shed Thorns' own trigger run in the sim). powers() casts
// the pinnacle powers (slot 6) within the information limits of the aimed spells: only at what the seat sees now.
//   Broadside (point): Normal every 2 s at the point with the most seen enemy units (at least 5) or structures (at
//     least 2) in the ring; Hard every think at the point covering the most value (units by pow, structures at half
//     their value), at least 300.
//   Shed Thorns (self): Normal and Hard at 2 or more enemy ground units within its radius (the sim casts it at 4),
//     Hard also at 1 while the Rootmaw is below half health. (Normal's first rule, 3, was never met in the M7 gate
//     run: the Rootmaw meets ranged armies, so only the sim's own trigger cast it; BALANCE.md 18.)
//   Flare (self): Normal at 300 or more light value within its radius (cost; workers not counted), Hard at a value of
//     250 or more with light units counted twice.
// 30, measured (BALANCE.md 18): at 40 Normal's pinnacle came only to the side already ahead, and that side won 81 %
// of the games in which only one side trained one (gate 75 %); at 30, 72 %
const CAP_PER = 30;

/** the pinnacle's weight in the army mix: 30 while the seat has (alive plus queued) fewer than one per CAP_PER army
 *  supply (the next pinnacle's own supply counted in), within the limit; else 0 */
function capWeight(ctx, u) {
  const { S, game } = ctx;
  const have = S.lim[u] || 0;
  // the army supply counted with the pinnacle in it (one at 22 army supply plus its own 8, the next at 52 plus 8)
  const want = Math.min(limitOf(game, TYPES[u]), Math.floor((S.armySup + (have + 1) * TYPES[u].supply - (S.sup[u] || 0)) / CAP_PER));
  return have < want ? 30 : 0;
}

/** the pinnacle power of each pinnacle type (its 'point' or 'self' ability other than a form switch) */
const POWER = {};
for (const [id, T] of Object.entries(TYPES)) {
  if (!T.limit || T.kind !== 'unit') continue;
  const ab = T.abilities.find((a) => ABILITIES[a].slot === 6);
  if (ab) POWER[id] = ab;
}

/** a power's value at point (x, y) for the seat: [units hit, structures hit, Hard's score], counting only what it sees */
function powerAt(ctx, A, x, y, vis, light, c) {
  const { game, seat } = ctx;
  let n = 0, b = 0, score = 0;
  const ground = A.who === 'enemyGround' || A.who === 'enemyGroundAll';
  nearby(game, x, y, A.radius + 2 * TILE, (o) => {
    if (o.dead || o.owner < 0 || o.inside || game.players[o.owner].team === game.players[seat].team) return;
    const T = TYPES[o.t];
    if (T.kind === 'resource' || (ground && T.air)) return;
    // a self power (caster c) hits by edge gap, as the sim's aroundVictims does (M7 review: the centre distance left
    // out a tile of the Gloriole's reach); a point power by the distance from its point minus the victim's size
    if (c ? gap(c, o) > A.radius : isqrt(dist2(o.x, o.y, x, y)) - (T.size ? T.size[0] * TILE / 2 : T.radius) > A.radius) return;
    if (!seenBySeat(ctx, o, vis)) return;
    if (T.kind === 'building') { if (A.who === 'enemyGroundAll') { b++; score += F[o.t].value >> 1; } return; }
    const wk = F[o.t].worker;
    if (light) { if (!wk && T.tags.includes('light')) { n++; score += 2 * pow(o); } else if (!wk) score += pow(o); return; }
    n++;
    score += wk ? pow(o) >> 1 : pow(o);
  });
  return [n, b, score];
}

/** the pinnacle powers of the computer's pinnacles (lv.casts 1 or 2; see the section comment) */
function powers(ctx) {
  const { game, seat, lv, m, S } = ctx;
  const tick = game.tick;
  const hard = lv.casts >= 2;
  if (!hard) { if (tick < (m.pn || 0)) return; m.pn = tick + sec(2); }
  const vis = ctx.hvis || (ctx.hvis = new Map());
  const claimed = [];
  for (const c of S.caps) for (const o of c.orders) if (o.k === 'cast' && o.ab === 'broadside') claimed.push([o.x, o.y]);
  for (const c of S.caps) {
    const ab = POWER[c.t];
    if (!ab || pendingCast(c, ab) || healing(m, c) || castBlock(game, seat, c, ab, c.x, c.y)) continue;
    const A = ABILITIES[ab];
    if (A.kind === 'self') {
      const T = TYPES[c.t];
      const [n, , score] = powerAt(ctx, A, c.x, c.y, vis, A.effect.k === 'flare', c);
      let go;
      if (A.effect.k === 'flare') {
        go = hard ? score >= 250 : powerLight(ctx, A, c, vis) >= 300;
        // (M7 review) Hard closes in on a seen clump just out of the Flare's reach: the Gloriole fights from 7 tiles,
        // so the 3-tile Flare almost never had a target (4 casts in 576 Hard Lumen seat-games)
        if (!go && hard) {
          const p = flareStep(ctx, A, c, vis);
          if (p) ctx.issue({ t: 'move', ids: [c.id], x: p[0], y: p[1] });
        }
      } else go = hard ? n >= 2 || (n >= 1 && c.hp * 2 < T.hp) : n >= 2;
      if (go) ctx.issue({ t: 'cast', ids: [c.id], ab });
      continue;
    }
    // Broadside: candidate points are the seen enemy units and structures within its range (plus a little walk)
    const reach = A.range + CAST_LOOK;
    let best = null, bs = 0;
    nearby(game, c.x, c.y, reach + TILE, (o) => {
      if (o.dead || o.owner < 0 || o.inside || game.players[o.owner].team === game.players[seat].team) return;
      const T = TYPES[o.t];
      if (T.kind === 'resource' || T.air || dist2(o.x, o.y, c.x, c.y) > reach * reach) return;
      if (claimed.some(([x, y]) => isqrt(dist2(o.x, o.y, x, y)) <= A.radius)) return;
      if (!seenBySeat(ctx, o, vis)) return;
      const [n, b, score] = powerAt(ctx, A, o.x, o.y, vis, false);
      const ok = hard ? score >= 300 : n >= 5 || b >= 2;
      if (!ok) return;
      const s = hard ? score : n * 2 + b * 3;
      if (!best || s > bs || (s === bs && o.id < best.id)) { best = o; bs = s; }
    });
    if (!best) continue;
    claimed.push([best.x, best.y]);
    ctx.issue({ t: 'cast', ids: [c.id], ab, x: best.x, y: best.y });
  }
}
/** how far past the Flare's reach Hard looks for a clump to close in on (flareStep) */
const FLARE_STEP = 2 * TILE;
/** Hard's Flare approach: with Hard's Flare score (powerAt's light weighting) of 250 or more among the seen enemy
 *  units within FLARE_STEP past the Flare's reach, the point to move to (their score-weighted centre); else null */
function flareStep(ctx, A, c, vis) {
  const [, , score] = powerAt(ctx, { ...A, radius: A.radius + FLARE_STEP }, c.x, c.y, vis, true, c);
  if (score < 250) return null;
  const { game, seat } = ctx;
  let sx = 0, sy = 0, sw = 0;
  nearby(game, c.x, c.y, A.radius + FLARE_STEP + 2 * TILE, (o) => {
    if (o.dead || !o.orders || o.owner < 0 || o.inside || game.players[o.owner].team === game.players[seat].team) return;
    if (F[o.t].worker || gap(c, o) > A.radius + FLARE_STEP || !seenBySeat(ctx, o, vis)) return;
    const w = TYPES[o.t].tags.includes('light') ? 2 : 1;
    sx += o.x * w; sy += o.y * w; sw += w;
  });
  return sw ? [Math.trunc(sx / sw), Math.trunc(sy / sw)] : null;
}
/** Normal's Flare test: the light value (cost; not workers) of the seen enemy units within the Flare's radius */
function powerLight(ctx, A, c, vis) {
  const { game, seat } = ctx;
  let v = 0;
  nearby(game, c.x, c.y, A.radius + 2 * TILE, (o) => {
    if (o.dead || !o.orders || o.owner < 0 || o.inside || game.players[o.owner].team === game.players[seat].team) return;
    const T = TYPES[o.t];
    if (F[o.t].worker || !T.tags.includes('light') || gap(c, o) > A.radius || !seenBySeat(ctx, o, vis)) return;
    v += F[o.t].value;
  });
  return v;
}

// ---------------------------------------------------------------- dodging (Deep Tier M6, Hard: lv.dodge)
//
// docs/ADVANCED.md 7.2 and decision 14: Hard steps its units out of damaging markers (delayed hits in flight and
// brambles; never a status spell) with human-like limits: only markers inside the sight of one of its own units or
// structures (the fog formula), each answered once, on the first think after it has existed DODGE_AGE ticks (so 12-21
// ticks of reaction at the 10-tick cadence); of its ground units under it, at most half step out (floor: a unit alone
// under a marker stays), those nearest the edge first (ties lowest id). A unit holding a cast, deployed or switching
// forms stays, and so does one on a move or walking out to heal (it walks on). Only units under a marker step, and a
// unit always sees the point it stands near, so the fog test never refuses today (documented, not a gate); it
// keeps the information limit if a rule ever reacts to markers away from its units. A stepping unit
// walks just outside the ring, straight away from its centre, then resumes the army's attack-move (as rule 4's step
// aside). m.dg: the marker keys answered and still alive (hits by id, zones by -id).
const DODGE_AGE = 12;
function dodge(ctx) {
  const { game, seat, m, S, issue } = ctx;
  const tick = game.tick, myTeam = game.players[seat].team;
  const done = m.dg || [];
  const live = [], marks = [];
  for (const h of game.hits) {
    if (h.owner < 0 || game.players[h.owner].team === myTeam) continue;
    if (done.includes(h.id)) { live.push(h.id); continue; }
    if (tick - h.t0 >= DODGE_AGE) marks.push([h.id, h.x, h.y, h.r]);
  }
  for (const z of game.zones) {
    if (z.owner < 0 || game.players[z.owner].team === myTeam) continue;
    if (done.includes(-z.id)) { live.push(-z.id); continue; }
    if (tick - z.t0 >= DODGE_AGE) marks.push([-z.id, z.x, z.y, z.r]);
  }
  m.dg = live.length || marks.length ? live : null;
  if (!marks.length) return;
  let ox = m.rx, oy = m.ry;
  if (m.mode === 'attack') { if (m.st === 1) { ox = m.sx; oy = m.sy; } else { ox = m.tx; oy = m.ty; } }
  else if (m.mode === 'defend') { ox = m.dx; oy = m.dy; }
  const vis = new Map(), moved = new Set();
  const move = ctx.issue0 || issue;
  for (const [key, x, y, r] of marks) {
    live.push(key);
    if (!seenBySeat(ctx, { id: -1000000 - live.length, x, y }, vis)) continue; // never into the fog
    const under = [];
    for (const u of S.army) {
      if (moved.has(u.id) || F[u.t].air || F[u.t].form) continue;
      const o = u.orders[0];
      // a cast or form switch under way holds; a unit on a move (a retreat, a regroup, a step aside) or walking out to
      // heal walks on: the step out would end with the army's attack and send it back into the fight (M6 review)
      if (o && (o.k === 'mode' || o.k === 'cast' || o.k === 'move')) continue;
      if (healing(m, u)) continue;
      const d = isqrt(dist2(u.x, u.y, x, y)) - TYPES[u.t].radius;
      if (d <= r) under.push([u, r - d]);
    }
    under.sort((a, b) => a[1] - b[1] || a[0].id - b[0].id); // nearest the edge first
    const n = under.length >> 1;
    for (let i = 0; i < n; i++) {
      const u = under[i][0];
      const out = r + TYPES[u.t].radius + TILE / 2 - (isqrt(dist2(u.x, u.y, x, y)));
      let p = u.x === x && u.y === y ? (ox !== undefined ? stepAway(game, u, ox, oy, -out) : null) : stepAway(game, u, x, y, out);
      if (!p) p = stepAway(game, u, x + (u.id & 1 ? TILE : -TILE), y, out);
      if (!p) continue;
      moved.add(u.id);
      move({ t: 'move', ids: [u.id], x: p[0], y: p[1] });
      if (ox !== undefined) issue({ t: 'attack', ids: [u.id], x: ox, y: oy, q: true });
    }
  }
}

const CASTER_MAX = 2, CASTER_PER = 10; // casters wanted: one per CASTER_PER army supply, at most CASTER_MAX
const CAST_LOOK = 2 * TILE; // a caster walks this far past its spell's range to cast
const CAST_FRESH = sec(2); // a unit whose status lasts longer than this counts as already affected

/** the caster weight of the army mix: a high weight while the army has fewer casters than one per 10 supply (max 2),
 * fewer or none when they have little work against this enemy (casterUse) */
function casterWeight(ctx, c) {
  const { S } = ctx;
  let want = Math.min(CASTER_MAX, Math.floor(S.armySup / CASTER_PER));
  // reactive (7.1): as many as that only while the caster has work against this enemy, 1 while it has some, else none
  const use = casterUse(S, c, ctx.lv.casts >= 2);
  if (use < 20) want = 0;
  else if (use < 50) want = Math.min(want, 1);
  return Math.floor((S.sup[c] || 0) / TYPES[c].supply) < want ? 30 : 0;
}

/**
 * How much work caster type c has, 0-100 (docs/ADVANCED.md 7.1: the Grafter scales with the enemy's armoured and
 * repairable share, the Cantor with its regenerating value): the largest of, per ability, Shatter Tone the share of
 * the enemy's army supply that regenerates or recharges shields, Rotsap its armoured share, Brace twice its share with
 * blast weapons. Hard (`strict`, lv.casts 2) reads the enemy closely: armoured means 2 or more armour or a machine
 * (Rotsap takes 2 armour; machines are repaired, which it halves), only aimed spells count, and no enemy army means no
 * caster. Normal reads it coarsely: the armoured tag, Weld's work (its own machine share) and one caster before it
 * sees an army. Both rules come from the balance runs (BALANCE.md 14): a Hard Grafter against Lumen (armour 1), a Hard
 * Fitter against Thornkin (no blast weapon) or a Cantor against Forge (no regeneration or shields) cost its army more
 * than it gave, while Normal, which casts at most once per 8 s, kept its balance with the coarse rule.
 */
function casterUse(S, c, strict) {
  if (!S.foeSup) return strict ? 0 : 50;
  let regen = 0, arm = 0, blast = 0, mech = 0, own = 0;
  // a governed base reads the enemy types its team saw in the last 2 minutes, as its mix does (the computer: S.foes)
  for (const e of S.foeMem || S.foes) {
    const T = TYPES[e.t], sp = T.supply;
    if (T.regen || T.shields) regen += sp;
    if (strict ? T.armor >= 2 || T.tags.includes('mech') : T.tags.includes('armored') || T.tags.includes('mech')) arm += sp;
    // blast against ground units (a flyer's flak is never Braced): splash with reach, or the Carillon's Ring (M5)
    if ((T.weapon.splash && T.weapon.range >= 2 * TILE && T.weapon.ground) || T.weapon.nova) blast += sp;
  }
  if (!strict) for (const e of S.army) { const T = TYPES[e.t]; if (!T.support) { own += T.supply; if (T.tags.includes('mech')) mech += T.supply; } }
  let use = 0;
  for (const ab of TYPES[c].abilities) {
    const ef = ABILITIES[ab].effect;
    let v = 0;
    if (ef.k === 'sear') v = (regen * 100) / S.foeSup;
    else if (ef.s === 'rot') v = (arm * 100) / S.foeSup;
    else if (ef.s === 'brace') v = (blast * 200) / S.foeSup;
    else if (ef.k === 'heal' && own) v = (mech * 100) / own;
    if (v > use) use = v;
  }
  return Math.floor(use);
}

/** army orders pass the casters over (they reach the army through support()) */
function supportIssue(ctx) {
  const raw = ctx.issue;
  const ids = new Set(ctx.S.casters.map((u) => u.id));
  ctx.issue0 = raw;
  ctx.issue = (c) => {
    if ((c.t === 'attack' || c.t === 'move') && Array.isArray(c.ids) && c.x !== undefined) {
      const left = c.ids.filter((id) => !ids.has(id));
      if (left.length < c.ids.length) { if (left.length) raw({ ...c, ids: left }); return; }
    }
    raw(c);
  };
}

function support(ctx) {
  const { game, m, S } = ctx;
  const sp = {};
  const groups = new Map(); // snapped point -> caster ids (one command per point, in caster id order)
  for (const c of S.casters) {
    const o = c.orders[0];
    // a cast to make, or (Hard) walking out of the fight to heal: left alone, its snapped point kept
    if ((o && o.k === 'cast') || healing(m, c)) { if (m.sp && m.sp[c.id] !== undefined) sp[c.id] = m.sp[c.id]; continue; }
    let n = 0, sx = 0, sy = 0;
    for (const u of S.army) if (!TYPES[u.t].support && dist2(u.x, u.y, c.x, c.y) <= T2(14)) { n++; sx += u.x; sy += u.y; }
    if (!n) for (const u of S.army) if (!TYPES[u.t].support) { n++; sx += u.x; sy += u.y; }
    const x = n ? Math.floor(sx / n) : m.rx, y = n ? Math.floor(sy / n) : m.ry;
    const gx = Math.floor(x / (4 * TILE)), gy = Math.floor(y / (4 * TILE));
    const key = gx * 10000 + gy;
    sp[c.id] = key;
    const px = gx * 4 * TILE + 2 * TILE, py = gy * 4 * TILE + 2 * TILE;
    const same = m.sp && m.sp[c.id] === key;
    if (same && (o || dist2(c.x, c.y, px, py) <= T2(3))) continue;
    if (!same && !o && dist2(c.x, c.y, px, py) <= T2(3)) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c.id);
  }
  m.sp = sp;
  for (const [key, ids] of groups) {
    const gx = Math.floor(key / 10000), gy = key % 10000;
    const n = nearestWalkable(game.P, gx * 4 + 2, gy * 4 + 2, 4);
    if (n) ctx.issue0({ t: 'move', ids, x: n[0] * TILE + TILE / 2, y: n[1] * TILE + TILE / 2 });
  }
}

/** unit or structure e is inside the sight of one of the seat's own units or structures (the fog formula) */
function seenBySeat(ctx, e, vis) {
  if (e.veil && hiddenFrom(e, ctx.seat)) return false; // lying low, not detected (H1): never a cast or power target
  let v = vis.get(e.id);
  if (v !== undefined) return v;
  v = false;
  const { game, seat } = ctx;
  const tx = Math.floor(e.x / TILE), ty = Math.floor(e.y / TILE);
  nearby(game, e.x, e.y, 12 * TILE, (o) => {
    if (v || o.owner !== seat || o.dead) return;
    const r = sightOf(o), dx = Math.floor(o.x / TILE) - tx, dy = Math.floor(o.y / TILE) - ty;
    if (dx * dx + dy * dy <= r * r + r) v = true;
  });
  vis.set(e.id, v);
  return v;
}

/** status field an aimed spell gives (to skip units already affected) */
const castField = (A) => (A.effect.k === 'sear' ? 'searUntil' : A.effect.s === 'brace' ? 'braceUntil' : 'rotUntil');

/** what one victim of spell A is worth to Hard (an enemy's value for Rotsap and Shatter Tone, an own unit's for Brace) */
function castWorth(game, A, e) {
  const T = TYPES[e.t], p = pow(e) + 10;
  if (A.effect.k === 'sear') return p * (1 + (T.regen ? 1 : 0) + (T.shields ? 1 : 0));
  if (A.effect.s === 'rot') return Math.floor((p * (2 + T.armor + (T.tags.includes('mech') ? 1 : 0))) / 2);
  return p;
}

/** the point caster c aims spell A at, or null (see the section comment) */
function castPoint(ctx, c, A, vis, claimed) {
  const { game, seat, lv, S } = ctx;
  const tick = game.tick, field = castField(A), own = A.who === 'ownForgeGround';
  const reach = A.range + CAST_LOOK;
  const look = reach + A.radius + TILE;
  // the units the spell would touch near the caster, and the candidate points (positions of those units)
  const pool = [];
  if (own) {
    // own Forge ground units in the reach of a seen enemy blast weapon (Hard: one aimed at them)
    // (blast against ground: splash with reach, or the Carillon's Ring, M5; never a flak drum, which hits only flyers)
    const blasts = S.foes.filter((f) => { const w = f.T.weapon; return w && ((w.splash && w.range >= 2 * TILE && w.ground) || w.nova) && dist2(f.x, f.y, c.x, c.y) <= (look + w.range + 3 * TILE) ** 2 && seenBySeat(ctx, f, vis); });
    if (!blasts.length) return null;
    for (const u of S.army) {
      if (!affects(game, seat, A, u) || dist2(u.x, u.y, c.x, c.y) > look * look) continue;
      let under = false;
      for (const f of blasts) {
        // Hard: aimed at it and already fired (reloading), what a player sees as an attack line; Normal: in its reach
        if (lv.casts === 2 ? f.target === u.id && f.cd > 0 : gap(f, u) <= f.T.weapon.range + TILE) { under = true; break; }
      }
      pool.push([u, under]);
    }
  } else {
    for (const f of S.foes) {
      if (dist2(f.x, f.y, c.x, c.y) > look * look || !affects(game, seat, A, f) || !seenBySeat(ctx, f, vis)) continue;
      pool.push([f, true]);
    }
  }
  // inside an area another cast of this spell by the seat already takes (pending, or chosen earlier in this think)
  const taken = (x, y, pad) => claimed.some(([cx, cy]) => isqrt(dist2(x, y, cx, cy)) - pad <= A.radius);
  let best = null, bs = 0, bid = 0;
  for (const [p, cand] of pool) {
    if (!cand || dist2(p.x, p.y, c.x, c.y) > reach * reach || taken(p.x, p.y, 0)) continue;
    let n = 0, score = 0;
    for (const [v] of pool) {
      if (v[field] > tick + CAST_FRESH) continue;
      if (isqrt(dist2(v.x, v.y, p.x, p.y)) - TYPES[v.t].radius > A.radius) continue;
      if (taken(v.x, v.y, TYPES[v.t].radius)) continue;
      n++;
      score += castWorth(game, A, v);
    }
    const ok = lv.casts === 1 ? n >= 4 : own ? n >= 3 : n >= 2 && score >= 250;
    if (!ok) continue;
    const s = lv.casts === 1 ? n : score;
    if (!best || s > bs || (s === bs && p.id < bid)) { best = p; bs = s; bid = p.id; }
  }
  return best ? [best.x, best.y] : null;
}

/** aimed spells of the computer's casters (lv.casts 1 or 2) */
function casting(ctx) {
  const { game, seat, lv, m, S } = ctx;
  const tick = game.tick;
  // Hard (lv.castGap): one aimed cast per seat every 3 s (the M4 option of a cast spacing, taken in M6 for the
  // small-map Hard Thornkin cells: 2 s left 4 of those 9 cells outside 30-70 %, 3 s 2; Hard's casts are then about
  // half of what its casters could afford, so its cast-share gate reads 45 % instead of 60 %; BALANCE.md 17)
  if (lv.castGap && tick < (m.cg || 0)) return;
  if (lv.casts === 1) {
    if (tick < (m.cn || 0)) return;
    m.cn = tick + sec(2);
    if (m.ca && tick - m.ca < sec(8)) return;
  }
  const vis = new Map();
  // the areas the seat's casts already take, per spell: its casters' pending casts, then each cast chosen below, so
  // two casters (or a second think during a wind-up) never spend energy on the same units
  const claimed = {};
  for (const c of S.casters) for (const o of c.orders) if (o.k === 'cast') (claimed[o.ab] ||= []).push([o.x, o.y]);
  for (const c of S.casters) {
    if (healing(m, c)) continue; // (Hard) walking out of the fight to heal
    for (const ab of TYPES[c.t].abilities) {
      const A = ABILITIES[ab];
      if (A.kind !== 'point' || pendingCast(c, ab) || castBlock(game, seat, c, ab, c.x, c.y)) continue;
      const cl = claimed[ab] ||= [];
      const p = castPoint(ctx, c, A, vis, cl);
      if (!p) continue;
      cl.push(p);
      ctx.issue({ t: 'cast', ids: [c.id], ab, x: p[0], y: p[1] });
      if (lv.casts === 1) { m.ca = tick; return; }
      if (lv.castGap) { m.cg = tick + lv.castGap; return; }
    }
  }
}

// ---------------------------------------------------------------- unit tactics (lv.micro: Hard)
//
// Run after the army orders on every think (0.5 s). Only units in a fight are looked at (a target, or hit in the last
// 2 s), each with one spatial-hash query; orders go out only where they change something, grouped by target, and a
// unit that stepped aside resumes its attack-move by a queued order. docs/DESIGN.md 2.7 has the measurements.
//   1. focus fire: every engaged unit takes the enemy in its reach that dies fastest for the threat it poses (damage
//      per second and cost over effective health, three times that for a support caster, times the unit's own
//      per-shot damage after armour, shields and bonuses), and stops adding to a target that the next volley already
//      kills (no gross overkill). A ranged unit looks one tile past its range. With the Hard doctrine (fxHard) a
//      melee unit looks three tiles past its reach, but only at enemies it can catch (slower than itself, or melee
//      too, or already touching) and walk straight to; a target's score is divided by one plus a third per tile of
//      walk (3/4 at 1 tile, 1/2 at 3), and a unit still walking does not count towards the kill. Towers and workers only when it touches them. Enemy workers
//      count only when no armed enemy is in reach (raids kill workers before structures).
//   2. no chasing into towers: a target under an enemy tower that the unit is not already under is skipped unless
//      the unit's side of the local fight is clearly stronger.
//   3. healing: a badly damaged unit that heals (Thornkin regenerate, Lumen shields recharge, Forge machines get an
//      engineer) and is under fire walks out of the fight towards home; it returns once healed (Lumen: shields full;
//      Forge: fully repaired) or after a while. A Forge machine leaves only when a base is close (it walks to that
//      base, where an engineer repairs it); far from one it would only stand idle, so it stays in the fight.
//   4. kiting: a ranged unit chased by a melee unit that is no faster steps back while its weapon reloads.
//   5. spreading: a ranged unit that a splash weapon is aiming at steps away from its close neighbours while reloading.
//   6. (Thornkin, FX.thorn.hard) a hurt Spitter (below `dodge` % of its health) that a ranged enemy aims at steps
//      straight away from that enemy (STEP far) while it reloads, usually out of its reach, and regenerates.
//   7. (Thornkin) a melee unit closing in on an enemy melee unit (a front line) or worker (short reach makes it
//      "melee": a mineral line, inside the enemy's base) does not run more than PACE_LEAD ahead of the army around
//      it: it falls back towards its friends and arrives with them. Not against ranged combat units: there waiting
//      under fire costs more than arriving early (BALANCE.md 9). Pacing before workers wins about 6 points against
//      Normal Lumen and 2 against Normal Forge (BALANCE.md 9, review fixes).
//   Hard Thornkin also train no Skitters (FX.thorn.hard.mix): against focus fire they die before they reach anything.
// Army-level rules for Hard are elsewhere: the pull back when outnumbered in attack(), holding at home against a
// stronger raid (army(), holdHome()).

const REACH_RANGED = TILE; // focus fire: how far past its range a ranged unit looks for a target
const REACH_MELEE = 3 * TILE; // melee target choice: how far past its reach a melee unit looks for a target it can catch
const PACE_LEAD = 3 * TILE; // pace: how far a melee unit may run ahead of the army around it
const HEAL_LOW = 20, HEALED = 80; // healing: leave below HEAL_LOW % of health and shields, return at HEALED %
const HEAL_MAX = sec(45); // ... or after this long
const TOWER_PAD = TILE; // a target this close to a tower's reach counts as under it
const STEP = TILE + TILE / 2; // kiting and spreading: length of the step aside

/** every entity in the spatial hash (built at the start of the tick) whose cell lies within about r of (x, y) */
function nearby(game, x, y, r, fn) {
  const H = game.hash;
  const x0 = clamp(Math.floor((x - r - TILE) / CELL), 0, H.cw - 1), x1 = clamp(Math.floor((x + r + TILE) / CELL), 0, H.cw - 1);
  const y0 = clamp(Math.floor((y - r - TILE) / CELL), 0, H.ch - 1), y1 = clamp(Math.floor((y + r + TILE) / CELL), 0, H.ch - 1);
  for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) for (const e of H.cells[cy * H.cw + cx]) fn(e);
}

/** damage one shot of unit u does to t (bonus, upgrades, armour; shields soak whole shots) */
function shotOn(game, u, t) {
  const w = u.T.weapon, T = TYPES[t.t];
  if (!w) return 0;
  let d = w.dmg + w.up * game.players[u.owner].up.w;
  const B = w.bonus; // the bonus keys of game.js damageFor (docs/ADVANCED.md 3.3)
  if (B) {
    if (B.armored && F[t.t].armored) d += B.armored;
    if (B.light && T.tags.includes('light')) d += B.light;
    if (B.structure && T.kind === 'building') d += B.structure;
  }
  if (t.sh > 0) return d;
  let a = t.T.armor + (T.kind === 'unit' ? game.players[t.owner].up.a : 0);
  if (t.rotUntil > game.tick) a = Math.max(0, a - 2); // Rotted (docs/ADVANCED.md 3.6): Hard focuses it
  return Math.max(1, d - a);
}

/** what killing t is worth per point of its health: its damage per second and cost over its effective health; a
 *  support caster (Deep Tier) three times that, since what it does for its army is neither damage nor cost ("focus
 *  the caster before it casts", docs/ADVANCED.md 4.1-4.3; BALANCE.md 14, completeness pass). Classic has none. */
const SUPPORT_WORTH = 3;
const worth = (t) => {
  const v = Math.floor((((F[t.t].dps + 5) * 6 + F[t.t].value) * 1000) / (t.hp + t.sh + 30));
  return F[t.t].support ? v * SUPPORT_WORTH : v;
};

/** the target unit u is busy with (an attack order, else what it acquired) */
function curTarget(u) {
  const o = u.orders[0];
  return o && o.k === 'attack' && o.target ? o.target : u.target;
}

/** a tower t covers point (x, y) (tower reach as game.js towerFire, plus a margin) */
function covers(t, x, y, pad) {
  const T = TYPES[t.t];
  const w = t.T.weapon;
  if (!w) return false;
  const hw = (T.size[0] * TILE) / 2;
  const dx = Math.max(Math.abs(x - t.x) - hw, 0), dy = Math.max(Math.abs(y - t.y) - hw, 0);
  return isqrt(dx * dx + dy * dy) <= w.range + pad;
}

/** a point `len` from unit u straight away from (ax, ay), if u can walk (or fly) there in a straight line */
function stepAway(game, u, ax, ay, len) {
  const [vx, vy] = scaleTo(u.x - ax, u.y - ay, len);
  if (!vx && !vy) return null;
  const kx = u.x + vx, ky = u.y + vy;
  if (TYPES[u.t].air) return [clamp(kx, TILE, game.map.w * TILE - TILE), clamp(ky, TILE, game.map.h * TILE - TILE)];
  return walkAt(game.P, kx, ky) && lineWalkable(game.P, u.x, u.y, kx, ky) ? [kx, ky] : null;
}

function tactics(ctx) {
  const { game, seat, m, S, issue } = ctx;
  const tick = game.tick;
  if (!m.rt) m.rt = {}; // healing units: id -> tick they left the fight
  // where units resume after a focus target dies or they are healed
  let ox = m.rx, oy = m.ry;
  if (m.mode === 'attack') { if (m.st === 1) { ox = m.sx; oy = m.sy; } else { ox = m.tx; oy = m.ty; } }
  else if (m.mode === 'defend') { ox = m.dx; oy = m.dy; }

  // healing units: back to the fight when healed or after HEAL_MAX
  const rt = {}, back = [];
  for (const k in m.rt) {
    const u = entity(game, Number(k));
    if (!u || u.dead || u.owner !== seat) continue;
    const f = F[u.t];
    let healed = (u.hp + u.sh) * 100 >= f.maxhp * HEALED;
    if (f.heal === 'shields') healed = healed || u.sh >= TYPES[u.t].shields; // its health does not grow back
    else if (f.heal === 'repair') healed = u.hp >= TYPES[u.t].hp; // the engineer finishes before it walks off
    let fixer = null; // Forge: the engineer repairing it
    if (f.heal === 'repair') for (const w of S.workers) { const o = w.orders[0]; if (o && o.k === 'repair' && o.target === u.id) { fixer = w; break; } }
    if (healed || tick - m.rt[k] >= HEAL_MAX) {
      back.push(u.id);
      if (fixer) issue({ t: 'stop', ids: [fixer.id] }); // not after the machine into the fight (back to the ore)
      continue;
    }
    rt[k] = m.rt[k];
    // Forge: an engineer repairs a machine waiting near a base
    if (f.heal === 'repair' && !u.orders.length) {
      if (!fixer && ctx.pl.ore >= 20) {
        let nearHub = false;
        for (const h of S.hubs) if (dist2(h.x, h.y, u.x, u.y) <= T2(16)) { nearHub = true; break; }
        const w = nearHub ? nearestOreWorker(ctx, u.x, u.y, T2(16)) : null;
        if (w) issue({ t: 'repair', ids: [w.id], target: u.id });
      }
    }
  }
  m.rt = rt;
  if (back.length) issue({ t: 'attack', ids: back, x: ox, y: oy });

  // enemy towers that can matter
  const towers = [];
  for (const b of S.foeBld) if (F[b.t].tower && b.done) towers.push(b);

  const hard = ctx.lv.fxHard && ctx.fx && ctx.fx.hard;
  const tmap = new Map(); // target id -> { t, ehp, worth, asg }
  const plan = new Map(); // target id -> unit ids to send at it
  const leave = [], fix = [], aside = [];
  for (const u of S.army) {
    if (healing(m, u) || (u.orders.length && u.orders[0].k === 'move')) continue; // walking out (step aside, regroup)
    // a support caster (Deep Tier) or a pinnacle (M7) with a cast to make is left alone: any order would drop the
    // cast and its wind-up (M7 review: a pinnacle's re-target every think dropped its cast, and powers() gave it
    // again, so the Flare's 0.5 s wind-up, as long as Hard's think period, never ended in a fight)
    if ((F[u.t].support || TYPES[u.t].limit) && u.orders.some((o) => o.k === 'cast')) continue;
    // a deployed form or a unit switching forms (Deep Tier M5) is left alone: it cannot step, and an order would pack it
    if (F[u.t].form || (u.orders.length && u.orders[0].k === 'mode')) continue;
    const cur = curTarget(u);
    if (!cur && tick - u.lastHit >= sec(2)) continue; // not in a fight
    const U = TYPES[u.t], w = u.T.weapon, fu = F[u.t];
    if (!w) continue; // every army unit is armed (scan); a guard, as an exception here would stop every client
    // a melee unit looks past its weapon only with the Hard doctrine (fxHard; the campaign's Apex plays as before M2)
    const reach = w.range + (fu.melee ? (ctx.lv.fxHard ? REACH_MELEE : 0) : REACH_RANGED);
    // one look around: targets in reach (and how far), threats, local strength, melee and splash attackers aiming at
    // it, the nearest ranged attacker aiming at it, neighbours
    const armed = [], gaps = [], workers = [];
    let mine = 0, theirs = 0, danger = false, chased = null, doomed = false, splashed = false, shot = null, sg = 0;
    let close = null, cg = 0; // (a unit with a minimum range, Deep Tier M6) the nearest armed enemy ground unit inside it
    let toned = false; // (Thornkin doctrine, M6) an enemy caster whose aimed spell hurts an area could reach it
    let nx = 0, ny = 0, nn = 0;
    const near = [];
    for (const t of towers) if (dist2(t.x, t.y, u.x, u.y) <= T2(16)) near.push(t);
    nearby(game, u.x, u.y, 9 * TILE, (e) => {
      if (e.dead || e.inside) return;
      const E = TYPES[e.t];
      if (e.owner === seat) {
        if (E.kind !== 'unit' || E.air !== U.air) return;
        if (E.weapon && !F[e.t].worker && dist2(e.x, e.y, u.x, u.y) <= T2(8)) mine += pow(e);
        if (e !== u && dist2(e.x, e.y, u.x, u.y) <= T2(1.5)) { nx += e.x; ny += e.y; nn++; } // close neighbours
        return;
      }
      if (e.owner < 0 || game.players[e.owner].team === game.players[seat].team) return;
      if (e.veil && hiddenFrom(e, seat)) return; // lying low, not detected (H1)
      const fe = F[e.t];
      const g = gap(u, e);
      if (E.kind === 'building') {
        // a melee unit takes a tower (or a worker) only within its weapon's reach, as before
        if (fe.tower && e.done) { if (g <= 8 * TILE) theirs += 250; if (canHitT(w, e) && g <= (fu.melee ? w.range : reach)) { armed.push(e); gaps.push(g); } }
        return;
      }
      if (fe.worker) { if (canHitT(w, e) && g <= (fu.melee ? w.range : reach) && walkAt(game.P, e.x, e.y)) workers.push(e); return; }
      const ew = e.T.weapon;
      if (!ew) return;
      if (g <= 8 * TILE) theirs += pow(e);
      if (w.min && !E.air && g < w.min + TILE / 2 && (!close || g < cg)) { close = e; cg = g; }
      if (hard && hard.spreadCast && !toned && fe.tone && g <= fe.tone) toned = true;
      if (canHitT(ew, u) && g <= ew.range + TILE) {
        danger = true;
        if (ew.splash && curTarget(e) === u.id) splashed = true;
        if (fe.melee && curTarget(e) === u.id) {
          if (e.T.speed > u.T.speed) doomed = true;
          else if (!chased || g < gap(u, chased)) chased = e;
        }
        if (!fe.melee && curTarget(e) === u.id && (!shot || g < sg)) { shot = e; sg = g; }
      }
      // a melee unit takes a target beyond its weapon only if it can catch it (slower than itself, or melee as well)
      // and can walk straight to it (not around a cliff or a wall)
      if (canHitT(w, e) && g <= reach && g >= w.min && (!fu.melee || g <= w.range || ((e.T.speed < u.T.speed || fe.melee) && lineWalkable(game.P, u.x, u.y, e.x, e.y)))) { armed.push(e); gaps.push(g); }
    });

    // 3. pull a badly damaged unit that heals out of the fight (not when a faster melee unit is on it)
    // (Deep Tier M6) a regenerating unit does not walk out while Seared: it would not regenerate out there (docs/ADVANCED.md
    // 3.6). Not for shields: a Lumen unit walking out while Seared measured worse in the Lumen mirror (BALANCE.md 17.1)
    const seared = fu.heal === 'regen' && u.searUntil > tick;
    if (fu.heal && !seared && danger && !doomed && (u.hp + u.sh) * 100 < fu.maxhp * HEAL_LOW && mine > pow(u) * 3) {
      if (fu.heal !== 'repair') { leave.push(u); continue; }
      // Forge machine: to the nearest base within 20 tiles (and ore for the repair), else it stays in the fight
      let hub = null, hd = T2(20) + 1;
      if (ctx.pl.ore >= 20) for (const h of S.hubs) { const d = dist2(h.x, h.y, u.x, u.y); if (d < hd) { hd = d; hub = h; } }
      if (hub) { fix.push([u, hub]); continue; }
    }

    // 4. kiting: step back from a melee chaser while reloading (5 ticks or more to go); a siege unit (Deep Tier M6)
    // also steps back from any enemy ground unit inside its minimum range (docs/ADVANCED.md 7.2)
    if (close && u.cd > 4) {
      const p = stepAway(game, u, close.x, close.y, 2 * STEP);
      if (p) { aside.push([u, p]); continue; }
    }
    // 4b. (Deep Tier M6, docs/ADVANCED.md 7.2) a siege unit that outranges towers holds 1 tile outside their reach: while
    // it reloads it steps straight away from a known enemy tower whose reach + 1 tile covers it
    if (w.siege && u.cd > 4) {
      let tw = null;
      for (const b of near) if (b.T.weapon.range < w.range && covers(b, u.x, u.y, U.radius + TILE)) { tw = b; break; }
      const p = tw && stepAway(game, u, tw.x, tw.y, 2 * STEP);
      if (p) { aside.push([u, p]); continue; }
    }
    if (!fu.melee && chased && u.cd > 4) {
      const p = stepAway(game, u, chased.x, chased.y, STEP);
      if (p) { aside.push([u, p]); continue; }
    }

    // 6. (Thornkin) a hurt unit that regenerates steps out of the reach of a ranged attacker while it reloads
    if (hard && hard.dodge && !fu.melee && fu.heal === 'regen' && !seared && shot && u.cd > 6 && (u.hp + u.sh) * 100 < fu.maxhp * hard.dodge) {
      const p = stepAway(game, u, shot.x, shot.y, STEP);
      if (p) { aside.push([u, p]); continue; }
    }

    // 5. spreading: step away from close neighbours while a splash weapon aims at this unit
    if (!fu.melee && (splashed || toned) && nn && u.cd > 4) {
      const p = stepAway(game, u, Math.floor(nx / nn), Math.floor(ny / nn), STEP);
      if (p) { aside.push([u, p]); continue; }
    }

    // 7. (Thornkin) a melee unit closing in on an enemy melee unit or worker keeps pace with the army around it: when
    // it is more than PACE_LEAD closer to the target than its friends within 12 tiles (their centre, weighted by
    // power), it falls back towards them instead of arriving alone
    if (hard && hard.pace && fu.melee && cur) {
      const ct = entity(game, cur);
      if (ct && F[ct.t].melee && gap(u, ct) > w.range + TILE / 2) {
        let sx = 0, sy = 0, sp = 0;
        for (const a of S.army) {
          if (TYPES[a.t].air || healing(m, a) || dist2(a.x, a.y, u.x, u.y) > T2(12)) continue;
          const p = pow(a) >> 4;
          sx += a.x * p; sy += a.y * p; sp += p;
        }
        if (sp) {
          const cx = Math.floor(sx / sp), cy = Math.floor(sy / sp);
          if (isqrt(dist2(u.x, u.y, ct.x, ct.y)) + PACE_LEAD < isqrt(dist2(cx, cy, ct.x, ct.y))) {
            const [vx, vy] = scaleTo(cx - u.x, cy - u.y, 2 * TILE);
            const n = nearestWalkable(game.P, Math.floor((u.x + vx) / TILE), Math.floor((u.y + vy) / TILE), 2);
            if (n) { aside.push([u, [n[0] * TILE + TILE / 2, n[1] * TILE + TILE / 2]]); continue; }
          }
        }
      }
    }

    // 1-2. focus fire; never for a support caster, which support() keeps behind the army (docs/ADVANCED.md 7.1)
    if (fu.support) continue;
    const list = armed.length ? armed : workers;
    if (!list.length) continue;
    const strong = mine * 10 >= theirs * 15;
    let best = null, bs = -1, keep = false, bi = -1;
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      if (!strong && !F[t.t].tower) {
        let under = false;
        for (const b of near) if (covers(b, t.x, t.y, TOWER_PAD) && !covers(b, u.x, u.y, 0)) { under = true; break; }
        if (under) continue;
      }
      let r = tmap.get(t.id);
      if (!r) { r = { t, ehp: t.hp + t.sh, worth: worth(t), asg: 0 }; tmap.set(t.id, r); }
      if (r.asg >= r.ehp + (r.ehp >> 3)) continue; // the next volley kills it already
      let sc = Math.floor((r.worth * shotOn(game, u, t)) / 16);
      // melee: a target beyond the weapon is worth less for the walk: divided by 1 + a third per tile
      if (fu.melee && list === armed && gaps[i] > w.range) sc = Math.floor((sc * 3 * TILE) / (3 * TILE + gaps[i] - w.range));
      if (t.id === cur) sc += sc >> 2; // stick to the current target unless another is clearly better
      if (sc > bs) { bs = sc; best = r; keep = t.id === cur; bi = i; }
    }
    if (!best) continue;
    // a melee unit still walking to its target does not claim the kill: a shooter in range may take it first
    if (!(fu.melee && list === armed && gaps[bi] > w.range)) best.asg += shotOn(game, u, best.t);
    if (keep) continue;
    let ids = plan.get(best.t.id);
    if (!ids) { ids = []; plan.set(best.t.id, ids); }
    ids.push(u.id);
  }

  for (const [tid, ids] of plan) {
    issue({ t: 'attack', ids, target: tid });
    issue({ t: 'attack', ids, x: ox, y: oy, q: true });
  }
  // the moves of this pass (step aside, retreat) reach support casters too (supportIssue passes army position orders
  // over them, so these go out unfiltered); their attack-move back does not: support() walks them back to the army
  const move = ctx.issue0 || issue;
  for (const [u, [kx, ky]] of aside) {
    move({ t: 'move', ids: [u.id], x: kx, y: ky });
    issue({ t: 'attack', ids: [u.id], x: ox, y: oy, q: true });
  }
  for (const [u, h] of fix) {
    // just in front of the base, on the machine's side
    const [vx, vy] = scaleTo(u.x - h.x, u.y - h.y, 4 * TILE);
    const n = nearestWalkable(game.P, Math.floor((h.x + vx) / TILE), Math.floor((h.y + vy) / TILE), 4);
    if (n) { move({ t: 'move', ids: [u.id], x: n[0] * TILE + TILE / 2, y: n[1] * TILE + TILE / 2 }); m.rt[u.id] = tick; }
  }
  if (leave.length) {
    // one shared point (one flow field): home's rally point, or 12 tiles from the fight towards it
    let cx = 0, cy = 0;
    for (const u of leave) { cx += u.x; cy += u.y; }
    cx = Math.floor(cx / leave.length); cy = Math.floor(cy / leave.length);
    let hx = m.rx, hy = m.ry;
    if (m.mode === 'defend' && ctx.home) { hx = ctx.home.x; hy = ctx.home.y; }
    const d2 = dist2(cx, cy, hx, hy);
    if (d2 > T2(16)) {
      const [vx, vy] = scaleTo(hx - cx, hy - cy, 12 * TILE);
      hx = cx + vx; hy = cy + vy;
    }
    // snapped to a 4-tile grid, so retreats in successive thinks share their flow field
    const n = nearestWalkable(game.P, Math.floor(hx / (4 * TILE)) * 4 + 2, Math.floor(hy / (4 * TILE)) * 4 + 2, 6);
    if (n) {
      const ids = leave.map((u) => u.id);
      move({ t: 'move', ids, x: n[0] * TILE + TILE / 2, y: n[1] * TILE + TILE / 2 });
      for (const u of leave) m.rt[u.id] = tick;
    }
  }
}

/** The unit tactics pass alone, for tests and battle experiments: the caller sets ai.mem (mode, rally and target). */
export function tacticsOnly(game, seat, ai, issue) {
  const m = ai.mem;
  const S = scan(game, seat);
  const pl = game.players[seat];
  tactics({ game, seat, ai, issue, pl, lv: ai.lv, fx: FX[pl.faction], m, S, tier: 1, res: { ore: 0, flux: 0 }, home: S.hubs[0] || null });
}

/** dodge() alone, for tests (Deep Tier M6): Hard's step out of the damaging markers seat's units are under */
export function dodgeOnly(game, seat, ai, issue) {
  const S = scan(game, seat);
  const pl = game.players[seat];
  dodge({ game, seat, ai, issue, pl, lv: ai.lv, fx: FX[pl.faction], m: ai.mem, S, tier: 3, res: { ore: 0, flux: 0 } });
}

/** utility() alone, for tests (Deep Tier M5): the Jackrig anchoring and packing of seat's units */
export function utilityOnly(game, seat, ai, issue) {
  const S = scan(game, seat);
  const pl = game.players[seat];
  utility({ game, seat, ai, issue, pl, lv: ai.lv, fx: FX[pl.faction], m: ai.mem, S, tier: 2, res: { ore: 0, flux: 0 } });
}

/** powers() alone, for tests (Deep Tier M7): the pinnacle powers of seat's pinnacles; mixWeights' pinnacle weight */
export function powersOnly(game, seat, ai, issue) {
  const S = scan(game, seat);
  const pl = game.players[seat];
  powers({ game, seat, ai, issue, pl, lv: ai.lv, fx: FX[pl.faction], m: ai.mem, S, tier: 3, res: { ore: 0, flux: 0 } });
}
export function capWeightOf(game, seat, ai) {
  const S = scan(game, seat);
  const pl = game.players[seat];
  return mixWeights({ game, seat, ai, issue: () => {}, pl, lv: ai.lv, fx: FX[pl.faction], m: ai.mem, S, tier: 3, res: { ore: 0, flux: 0 } })[FX[pl.faction].cap] || 0;
}

// ---------------------------------------------------------------- Base Autonomy seams (docs/AUTOMATION.md 7.1, A3)

/** what a governor level may build through build(): 'def' (Defend) a producer or a tower, 'full' (Full) also labs;
 *  never a main building */
function layerBuilds(layers, type) {
  const f = F[type];
  if (!f || f.hub) return false;
  if (layers === 'def') return f.prod || f.tower;
  // Full: producers, towers and labs, the faction's tier-3 structure (M6), and a supply structure where gov.js's own
  // spot search finds no room; gov.js decides which and counts the lab, the tech producers and the tier-3 structure
  // across the seat (never a duplicate)
  if (layers === 'full') return (f.prod || f.tower || f.lab || !!TYPES[type].provides || type === FACTIONS[TYPES[type].faction].t3) && (!(TYPES[type].deep >= 3) || type === FACTIONS[TYPES[type].faction].t3);
  return false;
}

/**
 * Seam 2, the money and supply view: ctx.pl for a governed base. ore, flux and supplyCap are getters (the money the
 * base may spend now, and the supply its garrison may still use); everything else is the seat's own player object.
 * get = { ore: () => n, flux: () => n, supplyCap: () => n }
 */
export function moneyView(pl, get) {
  return Object.create(pl, {
    ore: { get: get.ore, enumerable: true },
    flux: { get: get.flux, enumerable: true },
    supplyCap: { get: get.supplyCap, enumerable: true },
  });
}

/**
 * Seam 1: the ctx of one governed base (docs/AUTOMATION.md 7.1) for build(), pending(), trainArmy() and mixWeights().
 * o = {
 *   preset: 'gov2', pl: moneyView(...), issue: the wrapper (seam 3), mem: the base's { pend, pfail }, rng: its own,
 *   workers, army, bld: the base's tagged workers, armed units and structures (id order), queued: [type] the base's
 *   own items queued at its producers, ore, vents: its resource entities (cached lists),
 *   seen: { units: [{ id, t, x, y, owner, p }], mix: { sup, air, arm, light, swarm }, bld: [{ id, t, x, y, owner }],
 *   mem: [{ t }] (optional: the types seen in the last 2 minutes, for casterUse) } (the seat's seen memory), face: [dx, dy] (a tile towards the nearest known enemy, or null), area(tx, ty, w, h)
 * }
 * Tech requirements are the seat's (hasTech); structure counts and producers are the base's.
 */
export function baseContext(game, seat, hub, o) {
  const real = game.players[seat];
  const lv = LV[o.preset] || LV.gov2;
  const S = {
    workers: o.workers, army: o.army, mine: [hub], hubs: hub.done ? [hub] : [], hubsAll: [hub], prods: [], exts: [], labs: [],
    sites: [], towers: [], count: {}, qWorkers: 0, sup: {}, armySup: 0, power: 0,
    foes: [], foeBld: [], otherBld: [], foePow: new Array(game.players.length).fill(0), foeAir: 0, foeArm: 0, foeLight: 0, foeSup: 0,
    foeSwarm: 0, ore: o.ore, vents: o.vents,
  };
  for (const e of o.bld) {
    const f = F[e.t];
    S.mine.push(e);
    S.count[e.t] = (S.count[e.t] || 0) + 1;
    if (f.tower) S.towers.push(e);
    if (!e.done) S.sites.push(e);
    else { if (f.prod) S.prods.push(e); if (f.ext) S.exts.push(e); }
  }
  for (const e of o.army) {
    const T = TYPES[e.t];
    S.sup[e.t] = (S.sup[e.t] || 0) + T.supply;
    S.armySup += T.supply;
    S.power += pow(e);
  }
  for (const t of o.queued) { S.sup[t] = (S.sup[t] || 0) + TYPES[t].supply; S.armySup += TYPES[t].supply; }
  const seen = o.seen;
  if (seen) {
    for (const u of seen.units) { S.foes.push(u); S.foePow[u.owner] += u.p; }
    S.foeSup = seen.mix.sup; S.foeAir = seen.mix.air; S.foeArm = seen.mix.arm; S.foeLight = seen.mix.light; S.foeSwarm = seen.mix.swarm || 0;
    // the types seen in the last 2 minutes (a Full base's caster work, casterUse; the units seen now may be none)
    if (seen.mem) S.foeMem = seen.mem;
    for (const b of seen.bld) { S.foeBld.push(b); S.otherBld.push(b); }
  }
  const tier = game.tech === 'deep' ? lv.tier || 3 : 1;
  return {
    game, seat, ai: { level: 'gov', rng: o.rng, mem: o.mem, lv }, issue: o.issue, pl: o.pl, lv, fx: FX[real.faction], m: o.mem, S, tier,
    res: { ore: 0, flux: 0 }, home: hub, face: o.face || null, area: o.area || null, paid: true,
  };
}

/** the computer's steps a governor reuses on a baseContext (7.1): pending builds, placement, army production, the mix */
export const GOV_AI = { pending, build, trainArmy, mixWeights, usable, pow: (e) => pow(e) };

/** internals for unit tests only (test/veil.test.js: the hiding checks at each site) */
export const _aiTest = { scan, seenBySeat };
