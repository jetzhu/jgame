// Campaign battle builder (docs/CAMPAIGN.md 4.4-4.8, 4.14, 5, 6.1). Pure and deterministic: no DOM, no clock, no
// Math.random. buildBattle(state, op) assembles ONE list of modifiers; the game setup (setup.scenario.seats) and the
// target card (numbers, Why? rows, verdict) are both reduced from that list, so they cannot disagree (pillar 2).
//
// The campaign state this module reads (a subset of the save of 4.16; rules.js produces it):
//   state = {
//     seed,                    // campaign seed (integer)
//     turn,                    // 1 = the first turn after the tutorial
//     sys: { [id]: { owner, F, cmd, doc, gar } },  // every SYSTEM_IDS entry. owner 'P' | 'T' | 'L' | 'I';
//                              //   F fort level, cmd Command index, doc doctrine id (map.js); gar your Garrison 0..3
//     bloom: { level },        // Bloom level 0..3
//     gather,                  // null until Rootfall is first taken, then the Gathering's count 0..3
//     reserves,                // Reserve companies held (only used to offer the toggle on the card)
//     accord: { stance, hostUsed },   // stance 'neutral' | 'pact' | 'war'
//     tech: { w, a },          // captured upgrades (Archive, Core), kept for good
//     pending: { strikes: [{ power, src, tgt, S }] },   // announced strikes landing at the end of this turn
//     flags: { act, wren, wrenFavour },  // wren: 'besieged' | 'saved' | 'fallen'; wrenFavour: the relief's favour is paid
//     record: { battles },     // campaign battles already fought, NOT counting the tutorial (the Siege opener, tips)
//     seen: { beats: [] },     // 'contact' seen: approach cards warn that the Pact offer ends
//     level,                   // difficulty 'easy' | 'standard' | 'hard' (4.18; none: Hard)
//   }
//   op = { op: 'assault' | 'relieve' | 'defend', sys, reserve, host, relief }
//     reserve: a Reserve is committed; host: the Accord host is called; relief: relief accepted (4.15)
import { TYPES, FACTIONS, COLORS, MAX_SUPPLY, START_ORE } from '../sim/data.js';
import { MAP_INFO } from '../sim/maps.js';
import { newAi } from '../sim/ai.js';
import {
  SYSTEMS, SYSTEM_IDS, NEIGHBOURS, CAPITALS, POWER_FACTION, ACT3_SYSTEMS, SITES, KIT, MILITIA, HOST,
  FORT, FORT_NAMES, SIEGE_NAME, ENEMY, STRIKE_CAMP, COMMANDS, DOCTRINES, STRENGTH, THREAT, DIFFICULTY, levelOf,
} from './map.js';
import { OVERRIDES, overrideKey } from './overrides.js';
import { LEVEL_TEXT } from './story.js';

const OPS = ['assault', 'relieve', 'defend'];
const TPS = 20;

// Text of the generated first-attack warning (6.1 `first`), by doctrine. Moves to story.js with the rest of the text.
const FIRST_LINE = {
  garrison: "Their army moves in about a minute, Commander.",
  rush: "They're massing already. The rush is a minute out.",
  siege: "They're massing already. The rush is a minute out.",
  fortress: "The nest is boiling over. All of it comes out in a minute.",
  enclave: "Accord columns forming up. A minute, maybe less.",
};

// ---------------------------------------------------------------- small helpers

/** m:ss of a tick count */
export function clock(ticks) {
  const s = Math.floor(ticks / TPS);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
/** 1,650 */
export const num = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** strength as the map and the verdict line show it: nearest 50, halves up */
export const round50 = (n) => Math.floor((n + STRENGTH.round / 2) / STRENGTH.round) * STRENGTH.round;
const names = (ids) => ids.map((id) => SYSTEMS[id].name).join(', ');
const cost = (t) => (TYPES[t] && TYPES[t].cost ? TYPES[t].cost.ore + TYPES[t].cost.flux : 0);
const times = (units, k) => units.map(([t, n]) => [t, n * k]);

/** Battle seed: a hash of (campaign seed, turn, system id). Deterministic, may be negative. */
export function battleSeed(seed, turn, sys) {
  const fmix = (h) => {
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return h ^ (h >>> 16);
  };
  let h = fmix((seed | 0) ^ 0x9e3779b9);
  h = fmix(h ^ Math.imul((turn | 0) + 1, 0x27d4eb2d));
  for (let i = 0; i < sys.length; i++) h = fmix(h ^ Math.imul(sys.charCodeAt(i) + 0x100 * (i + 1), 0x165667b1));
  return h | 0;
}

// ---------------------------------------------------------------- supply (4.3)

/** Supplied systems for a system table: per power, a breadth-first search from its capital in table order. */
export function suppliedIn(sys, stance) {
  const out = new Set();
  for (const W of ['P', 'T', 'L']) {
    const cap = CAPITALS[W];
    if (sys[cap].owner !== W) continue;
    const pass = (id) => sys[id].owner === W || (W === 'P' && stance === 'pact' && sys[id].owner === 'L');
    const seen = new Set([cap]);
    const queue = [cap];
    while (queue.length) {
      const id = queue.shift();
      if (sys[id].owner === W) out.add(id);
      for (const n of NEIGHBOURS[id]) if (!seen.has(n) && pass(n)) { seen.add(n); queue.push(n); }
    }
  }
  return out;
}
/** The set of supplied system ids (4.3). rules.js may re-export this. */
export const supplied = (state) => suppliedIn(state.sys, state.accord.stance);

/** Enemy systems that are legal assault targets (4.2) for a system table (relief of Wren Hold not included). */
function legalTargets(sys, stance, sup) {
  const out = [];
  for (const id of SYSTEM_IDS) {
    const o = sys[id].owner;
    if (!(o === 'T' || (o === 'L' && stance !== 'pact'))) continue;
    const near = NEIGHBOURS[id].some((n) => sys[n].owner === 'P' && sup.has(n))
      || (stance === 'pact' && o === 'T' && NEIGHBOURS[id].some((n) => sys[n].owner === 'L'));
    if (near) out.push(id);
  }
  return out;
}

const holds = (state, sup, id) => state.sys[id].owner === 'P' && sup.has(id);
const militiaReady = (state, sup) => holds(state, sup, 'wren') && state.flags && state.flags.wren === 'saved';

// ---------------------------------------------------------------- strength and threat (4.5, 4.8)

/**
 * Strength of a kit in ore (4.5): ore + flux + the cost of every pre-built structure (the starting hub is not in
 * `pre`) + the cost of every starting unit + 50 per worker above 8 + 200 per upgrade level.
 * kit: { ore, flux, workers, pre, units, up } as in a scenario seat (missing fields count as their defaults).
 */
export function strength(kit) {
  let s = (kit.ore | 0) + (kit.flux | 0);
  for (const p of kit.pre || []) s += cost(Array.isArray(p) ? p[0] : p);
  for (const u of kit.units || []) s += cost(u[0]) * (u[1] | 0);
  const w = kit.workers === undefined ? KIT.workers : kit.workers | 0;
  s += STRENGTH.extraWorker * Math.max(0, w - KIT.workers);
  if (kit.up) s += STRENGTH.upgrade * ((kit.up.w | 0) + (kit.up.a | 0));
  return s;
}

/**
 * Threat marks for a card (4.8): the measured override for the exact battle if there is one, else the formula.
 * Exact integer arithmetic: theirs / yours is compared with the steps as a fraction.
 * Returns { marks, word, formula, override, pct } (pct = floor(100 * theirs / yours)).
 */
export function threat(card) {
  const yours = card.you.strength + THREAT.base + THREAT.ally * card.allies.length;
  const them = card.them;
  const scat = them.cmd === 0 ? THREAT.scatteredPct : 100;
  const rush = them.doc === 'rush' ? THREAT.rushPct : 100;
  const add = (them.power === 'L' && them.cmd !== 0 ? THREAT.accordAdd : 0) + THREAT.base;
  const n = card.them.strength * scat * rush + add * 10000; // theirs * 10000
  const d = yours * 10000;
  let formula = 1;
  for (const step of THREAT.steps[card.op === 'defend' ? 'defence' : 'assault']) if (n * 100 >= step * d) formula++;
  const o = card.key ? OVERRIDES[card.key] : null;
  const marks = o ? o.marks : formula;
  return { marks, word: THREAT.words[marks - 1], formula, override: !!o, pct: Math.floor((n * 100) / d) };
}

// ---------------------------------------------------------------- the modifier list

/**
 * One modifier: what one rule adds to one seat. Every number on the card and in the setup comes from these.
 *   { seat, src, label, ore?, flux?, workers?, pre?, drop?, units?, up?, tune?, auto? }
 * seat 0 is you, 1 the enemy commander, 2 the ally. `workers` is added (the base row carries the 8). Only the
 * difficulty row takes away: negative ore, flux and unit counts, and `drop`, structures removed from the `pre` before
 * it (the last of each). `auto`: automatic workers up to this count (the largest wins).
 *
 * Exported for Chapter 2 (docs/CHAPTER2.md 11.1: additive exports, no Chapter 1 behaviour change). `maxUp` caps the
 * Weapons and Armor levels (Chapter 1: 2; a Deep Tier seat may have 3, 11.3 E2). A unit entry's third element is its
 * options (11.3 E3): Chapter 1's 'hold', or an object { hold, hp, energy, tag, at }. Entries merge per type and
 * options (an object keyed by its fields in sorted order), and an entry with a `tag` is never merged with another.
 * A difficulty row cannot cut a tagged entry (nothing merges into it; a negative tagged entry is dropped at the end).
 */
export function reduce(mods, seat, maxUp = 2) {
  const k = { ore: 0, flux: 0, workers: 0, pre: [], units: [], up: { w: 0, a: 0 }, tune: {}, auto: 0 };
  const at = new Map();
  for (const m of mods) {
    if (m.seat !== seat) continue;
    k.ore += m.ore || 0;
    k.flux += m.flux || 0;
    k.workers += m.workers || 0;
    if (m.pre) k.pre.push(...m.pre);
    if (m.drop) for (const t of m.drop) { const i = k.pre.lastIndexOf(t); if (i >= 0) k.pre.splice(i, 1); }
    if (m.auto) k.auto = Math.max(k.auto, m.auto);
    if (m.units) {
      for (const [t, n, opt] of m.units) {
        if (!n) continue;
        if (tagged(opt)) { k.units.push([t, n, { ...opt }]); continue; } // a tagged entry stands alone
        const key = opt ? `${t}|${optKey(opt)}` : t;
        if (at.has(key)) k.units[at.get(key)][1] += n;
        else { at.set(key, k.units.length); k.units.push(opt ? [t, n, typeof opt === 'object' ? { ...opt } : opt] : [t, n]); }
      }
    }
    if (m.up) { k.up.w = Math.min(maxUp, k.up.w + (m.up.w | 0)); k.up.a = Math.min(maxUp, k.up.a + (m.up.a | 0)); }
    if (m.tune) Object.assign(k.tune, m.tune);
  }
  k.units = k.units.filter((u) => u[1] > 0);
  return k;
}
/** a unit entry's options carry a tag (never merged, never split: E3) */
const tagged = (opt) => !!opt && typeof opt === 'object' && typeof opt.tag === 'string' && opt.tag !== '';
/** the merge key of a unit entry's options: Chapter 1's 'hold' as itself, an object by its fields in sorted order */
const optKey = (opt) => (typeof opt === 'object' ? JSON.stringify(Object.keys(opt).sort().map((f) => [f, opt[f]])) : String(opt));

/** supply used by a kit at tick 0, and the cap its structures give */
function supplyOf(kit, faction) {
  let used = kit.workers * TYPES[FACTIONS[faction].worker].supply;
  for (const [t, n] of kit.units) used += TYPES[t].supply * n;
  let cap = TYPES[FACTIONS[faction].hub].provides;
  for (const p of kit.pre) cap += TYPES[p].provides || 0;
  return { used, cap: Math.min(MAX_SUPPLY, cap) };
}

/** 4.4: append supply structures until the cap is at least 6 above the starting supply (exported for Chapter 2;
 *  `maxUp` as in reduce, it does not change the supply) */
export function supplyRule(mods, seat, faction, maxUp = 2) {
  const k = reduce(mods, seat, maxUp);
  let { used, cap } = supplyOf(k, faction);
  const t = FACTIONS[faction].supply;
  const add = [];
  while (cap < used + KIT.supplyHeadroom && cap < MAX_SUPPLY) { add.push(t); cap = Math.min(MAX_SUPPLY, cap + TYPES[t].provides); }
  if (add.length) mods.push({ seat, src: 'supply', label: 'supply for the starting units', pre: add });
}

/** a scenario unit list with no entry above createGame's per-entry clamp of 32 (exported for Chapter 2). A tagged
 *  entry (E3) is never split: it keeps its count (the sim places at most 32 of one entry). */
export function unitEntries(units) {
  const out = [];
  for (const [t, n, opt] of units) {
    if (tagged(opt)) { out.push([t, n, opt]); continue; }
    for (let left = n; left > 0; left -= 32) out.push(opt ? [t, Math.min(32, left), opt] : [t, Math.min(32, left)]);
  }
  return out;
}

const mergedFirst = (level, tune) => newAi(level, 0, 1, tune).lv.first;

// ---------------------------------------------------------------- the enemy's kit (4.5, 4.9)

function enemyMods(state, op, X, sup, mods, hostCalled) {
  const S = SYSTEMS[X];
  const s = state.sys[X];
  const lvl = levelOf(state), DL = DIFFICULTY[lvl];
  const shift = (c) => Math.max(0, Math.min(DL.maxCmd, c + DL.shift));
  const bloom = (state.bloom && state.bloom.level) | 0;
  const battles = (state.record && state.record.battles) | 0;
  const tune = [];
  const info = { fed: [], cut: false, bloom: 0, gather: 0, brood: false, home: 0, relief: !!op.relief };

  if (op.op === 'defend') {
    const strike = strikeOn(state, X, op);
    const power = strike.power === 'L' ? 'L' : 'T';
    const faction = POWER_FACTION[power];
    const camp = STRIKE_CAMP[faction];
    const Sx = Math.max(1, Math.min(3, strike.S | 0));
    const ore = faction === 'thorn' ? camp.ore[0] + camp.ore[1] * Sx : camp.ore;
    const flux = faction === 'thorn' ? Math.floor(ore / 4) : camp.flux;
    mods.push({ seat: 1, src: 'camp', label: `landing camp, strength ${Sx}`, ore, flux, workers: KIT.workers, pre: camp.pre.slice(),
      units: faction === 'thorn' ? times(camp.units, Sx) : camp.units.map((u) => u.slice()) });
    const cmd0 = op.relief ? 0 : 1, cmd = shift(cmd0);
    // 5.2: Command overrides, then the strike camp's (a camp has no doctrine)
    if (COMMANDS[cmd].tune) tune.push(COMMANDS[cmd].tune);
    tune.push(camp.tune);
    Object.assign(info, { power, faction, F: null, fortName: camp.name, cmd, doc: 'camp', docName: 'Landing camp', level: cmd === 0 ? COMMANDS[0].level : camp.level,
      name: camp.name, strikeS: Sx, strikeSrc: strike.src || null, cmdFrom: cmd !== cmd0 ? cmd0 : null });
  } else {
    const besieged = s.owner === 'I';
    const power = besieged ? 'T' : s.owner;
    const faction = POWER_FACTION[power];
    const siege = s.doc === 'siege';
    const cut = !besieged && !sup.has(X);
    let F = s.F, cmd = s.cmd;
    if (cut) { F = Math.max(0, F - 1); cmd = Math.max(0, cmd - 1); }
    if (op.relief) cmd = Math.max(0, cmd - 1);
    const cmd0 = cmd;
    cmd = shift(cmd);
    info.cmdFrom = cmd !== cmd0 ? cmd0 : null;
    const doc = DOCTRINES[s.doc] ? s.doc : 'garrison';
    const D = DOCTRINES[doc];
    Object.assign(info, { power, faction, F: siege ? null : F, fortName: siege ? SIEGE_NAME : FORT_NAMES[F], cmd, doc, docName: D.name, level: COMMANDS[cmd].level,
      name: `${S.name} ${faction === 'lumen' ? 'enclave' : 'brood'}`, cut });
    // ore and flux
    if (cut) mods.push({ seat: 1, src: 'bank', label: `half the bank of ${num(S.bank)}: cut off`, ore: Math.floor(S.bank / 2) });
    else mods.push({ seat: 1, src: 'bank', label: 'bank', ore: S.bank });
    if (power === 'T' && !cut && bloom > 0) { info.bloom = bloom; mods.push({ seat: 1, src: 'bloom', label: `Bloom ${bloom}`, ore: ENEMY.bloomOre * bloom }); }
    const turns = X === CAPITALS.T && state.gather ? Math.min(ENEMY.gathering.max, state.gather | 0) : 0;
    const gather = Math.min(DL.gatherMax, turns);
    const gNote = !gather ? LEVEL_TEXT.rows.gatherNone : gather < turns ? LEVEL_TEXT.rows.gather : '';
    const gLabel = `the Gathering, ${turns} of ${ENEMY.gathering.max}${gNote || (gather && !DL.gatherUnits) ? fillText(LEVEL_TEXT.rows.gatherNote, {
      level: LEVEL_TEXT[lvl].name, what: [fillText(gNote, { n: gather }), gather && !DL.gatherUnits ? LEVEL_TEXT.rows.gatherOre : ''].filter(Boolean).join(', ') }) : ''}`;
    if (gather > 0) { info.gather = gather; mods.push({ seat: 1, src: 'gathering', label: gLabel, ore: ENEMY.gathering.ore * gather }); }
    else if (turns > 0) mods.push({ seat: 1, src: 'gathering', label: gLabel }); // the level does not count it: shown, adds nothing
    const ore = reduce(mods, 1).ore;
    mods.push({ seat: 1, src: 'flux', label: 'a quarter of the ore', flux: Math.floor(ore / 4), workers: KIT.workers });
    // the fort, or the besiegers' fixed kit
    if (siege) {
      mods.push({ seat: 1, src: 'fort', label: SIEGE_NAME, pre: ENEMY.siege.pre.slice(), units: ENEMY.siege.units.map((u) => u.slice()) });
    } else {
      const tower = FACTIONS[faction].tower;
      let pre = [];
      const per = new Map();
      for (let f = 1; f <= F && f < FORT[faction].pre.length; f++) {
        pre.push(...FORT[faction].pre[f]);
        for (const [t, n] of FORT[faction].units[f]) per.set(t, (per.get(t) || 0) + n);
      }
      let units = [...per.entries()];
      if (D.maxTowers !== undefined) {
        let kept = 0;
        pre = pre.filter((t) => t !== tower || ++kept <= D.maxTowers);
      }
      if (D.unitMul) units = units.map(([t, n]) => [t, Math.floor((n * D.unitMul[0]) / D.unitMul[1])]);
      mods.push({ seat: 1, src: 'fort', label: `${FORT_NAMES[F]}${D.unitMul ? `, units x${D.unitMul[0]}/${D.unitMul[1]} (${D.name})` : ''}${D.maxTowers !== undefined ? `, ${D.maxTowers} tower at most` : ''}`, pre, units });
      if (D.towers) mods.push({ seat: 1, src: 'doctrine', label: `${D.name}: ${D.towers} extra towers`, pre: Array(D.towers).fill(tower) });
      // feeders
      if (!cut) {
        const feeders = NEIGHBOURS[X].filter((n) => state.sys[n].owner === power && sup.has(n)).slice(0, ENEMY.maxFed);
        info.fed = feeders;
        if (feeders.length) mods.push({ seat: 1, src: 'fed', label: `fed by ${names(feeders)}`, units: times(ENEMY.fed[faction], feeders.length) });
      }
    }
    if (info.bloom) mods.push({ seat: 1, src: 'bloom', label: `Bloom ${bloom}`, units: times(ENEMY.bloomUnits, bloom) });
    // half a strike force still at home
    const home = !cut && ((state.pending && state.pending.strikes) || []).find((k) => k.src === X && (k.power || 'T') === power);
    if (home) {
      const Sx = Math.max(1, Math.min(3, home.S | 0));
      info.home = Sx; info.homeTgt = home.tgt;
      mods.push({ seat: 1, src: 'strikeHome', label: `half the strike force on ${SYSTEMS[home.tgt] ? SYSTEMS[home.tgt].name : home.tgt}`,
        units: faction === 'thorn' ? times(ENEMY.strikeHome.thorn, Sx) : ENEMY.strikeHome.lumen.map((u) => u.slice()) });
    }
    // Deepbriar: the Gate brood and the Gathering's Thrashers
    if (X === CAPITALS.T && state.sys.gate.owner === 'T' && sup.has('gate') && !hostCalled) {
      info.brood = true;
      mods.push({ seat: 1, src: 'gateBrood', label: 'the Gate brood (Marrow Gate held)', units: ENEMY.gateBrood.map((u) => u.slice()) });
    }
    if (gather > 0 && DL.gatherUnits) mods.push({ seat: 1, src: 'gathering', label: gLabel, units: times(ENEMY.gathering.units, gather) });
    if (D.up) mods.push({ seat: 1, src: 'doctrine', label: `${D.name}: upgrades`, up: { ...(X === CAPITALS.L && D.capitalUp ? D.capitalUp : D.up) } });
    // timing: Command, then doctrine, then battle modifiers
    if (COMMANDS[cmd].tune) tune.push(COMMANDS[cmd].tune);
    if (D.tune) tune.push(D.tune);
    if (siege && D.opener && battles < 2) { tune.push(D.opener); info.opener = true; }
  }
  // difficulty (4.18): the enemy's slowness, and a later first attack
  if (DL.tune) tune.push(DL.tune);
  let t = Object.assign({}, ...tune);
  if (DL.firstMin && mergedFirst(info.level, t) < DL.firstMin) { t = { ...t, first: DL.firstMin }; info.firstFloor = true; }
  info.tune = t;
  info.first = mergedFirst(info.level, t);
  info.lvl = lvl;
  difficultyCut(mods, info, DL, LEVEL_TEXT[lvl].name);
  const lt = LEVEL_TEXT.rows;
  const notes = [info.cmdFrom != null ? fillText(lt.shift, { level: LEVEL_TEXT[lvl].name, from: COMMANDS[info.cmdFrom].name, to: COMMANDS[info.cmd].name }) : '', DL.tune ? fillText(lt.slow, { level: LEVEL_TEXT[lvl].name, up: t.prodUp ?? 100, sec: ((t.period || 10) / TPS).toFixed(1).replace(/\.0$/, '') }) + (DL.tune.maxProd ? fillText(lt.prod, { n: DL.tune.maxProd }) : '') : ''].filter(Boolean);
  mods.push({ seat: 1, src: 'command', label: `${COMMANDS[info.cmd].name} (${info.level}), can attack from ${clock(info.first)}${notes.length ? `; ${notes.join('; ')}` : ''}`, tune: t });
  supplyRule(mods, 1, info.faction);
  return info;
}

/** {placeholders} in a LEVEL_TEXT row (exported for Chapter 2) */
export const fillText = (text, vars) => String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

/**
 * The difficulty row of the enemy's kit (4.18): `cut` percent of its ore and flux (rounded) and of each standing unit
 * count (rounded down), and `towerCut` percent of its towers (rounded down). Reduced from the kit as it stands, so it
 * takes the same share of every rule before it. No row when nothing is taken.
 */
function difficultyCut(mods, info, DL, name) {
  if (!DL.cut && !DL.towerCut) return;
  const k = reduce(mods, 1);
  const pct = (n, p) => Math.floor((n * p + 50) / 100);
  const ore = pct(k.ore, DL.cut), flux = pct(k.flux, DL.cut);
  const units = k.units.map(([t, n]) => [t, -Math.floor((n * DL.cut) / 100)]).filter(([, n]) => n < 0);
  const tower = FACTIONS[info.faction].tower;
  const nT = k.pre.filter((t) => t === tower).length;
  const drop = Array(Math.floor((nT * DL.towerCut) / 100)).fill(tower);
  if (!ore && !flux && !units.length && !drop.length) return;
  const m = { seat: 1, src: 'difficulty', label: fillText(LEVEL_TEXT.rows.cut, { level: name, pct: DL.cut }), ore: -ore, flux: -flux };
  if (units.length) m.units = units;
  if (drop.length) { m.drop = drop; m.label += fillText(LEVEL_TEXT.rows.towers, { n: drop.length, of: nT }); }
  info.cut2 = { ore, flux, units, drop: drop.length };
  mods.push(m);
}

/** the strike that lands on X (defence): the pending one, else op.strike, else strength 1 + Bloom */
function strikeOn(state, X, op) {
  const k = ((state.pending && state.pending.strikes) || []).find((s) => s.tgt === X);
  if (k) return k;
  if (op.strike) return op.strike;
  return { power: 'T', src: null, tgt: X, S: Math.min(3, 1 + ((state.bloom && state.bloom.level) | 0)) };
}

// ---------------------------------------------------------------- your kit (4.4, 4.9)

function supportOf(state, X, sup, op) {
  const from = NEIGHBOURS[X].filter((n) => holds(state, sup, n));
  const junction = from.includes('pale');
  const corridor = state.accord.stance === 'pact' && NEIGHBOURS[X].some((n) => state.sys[n].owner === 'L');
  const n = from.length + (junction ? 1 : 0) + (corridor ? 1 : 0);
  let support = Math.min(KIT.maxSupport, n);
  if (op.op !== 'defend') support = Math.max(1, support);
  return { support, from, junction, corridor };
}

function yourMods(state, op, X, sup, mods, sp) {
  const sites = [];
  mods.push({ seat: 0, src: 'base', label: 'base', ore: KIT.baseOre, workers: KIT.workers });
  if (sp.support) {
    mods.push({ seat: 0, src: 'support', label: `${sp.support} x ${KIT.perSupport} support: ${[names(sp.from), sp.junction ? 'the Junction' : '', sp.corridor ? 'the corridor' : ''].filter(Boolean).join(', ')}`,
      ore: KIT.perSupport * sp.support });
  }
  if (holds(state, sup, 'cinder')) { sites.push('ore'); mods.push({ seat: 0, src: 'oreWorld', label: 'ore world (Cinder Step)', ore: KIT.oreWorld.ore, workers: KIT.oreWorld.workers }); }
  if (op.reserve) mods.push({ seat: 0, src: 'reserve', label: 'Reserve company', ore: KIT.reserve.ore, units: KIT.reserve.units.map((u) => u.slice()) });
  if (op.relief) mods.push({ seat: 0, src: 'relief', label: 'relief (the Reserve kit)', ore: KIT.reserve.ore, units: KIT.reserve.units.map((u) => u.slice()) });
  const lvl = levelOf(state), DL = DIFFICULTY[lvl];
  if (DL.you && DL.you.ore) mods.push({ seat: 0, src: 'difficulty', label: LEVEL_TEXT[lvl].name, ore: DL.you.ore });
  if (holds(state, sup, 'tallow')) sites.push('flux');
  if (holds(state, sup, 'tallow')) mods.push({ seat: 0, src: 'fluxFields', label: 'flux fields (Tallow Drift)', flux: KIT.fluxFields.flux });
  // structures: the forward base or the Garrison base, then the sites
  if (op.op === 'defend') {
    const g = Math.max(0, Math.min(3, state.sys[X].gar | 0));
    const pre = [], units = [];
    for (let i = 0; i <= g; i++) { pre.push(...KIT.garrison.pre[i]); units.push(...KIT.garrison.units[i].map((u) => u.slice())); }
    mods.push({ seat: 0, src: 'garrison', label: `Garrison ${g} base`, pre, units });
  } else if (KIT.forward[sp.support].length) {
    // the second road (4.4): at Marrow Gate while it is a Fortress, a column of soldiers for each Gun Turret
    const tower = FACTIONS.forge.tower, col = KIT.column;
    const marches = op.op === 'assault' && col.at.includes(X) && state.sys[X].doc === col.doc;
    const columns = marches ? KIT.forward[sp.support].filter((t) => t === tower).length : 0;
    const pre = KIT.forward[sp.support].filter((t) => !columns || t !== tower);
    mods.push({ seat: 0, src: 'forward', label: `forward base, support ${sp.support}`, pre });
    if (columns) {
      mods.push({ seat: 0, src: 'column', label: `the second road: ${columns > 1 ? `${columns} columns` : 'a column'} in place of the ${TYPES[tower].name}${columns > 1 ? 's' : ''}`,
        units: times(col.units, columns) });
    }
  }
  if (holds(state, sup, 'tallow')) mods.push({ seat: 0, src: 'fluxFields', label: 'flux fields: a Flux Pump', pre: KIT.fluxFields.pre.slice() });
  if (holds(state, sup, 'sunder')) {
    sites.push('arsenal');
    // one Armory: a Garrison base that already has one is not given a second
    if (!reduce(mods, 0).pre.includes('f_armory')) mods.push({ seat: 0, src: 'arsenal', label: 'arsenal (Sunder Rock): an Armory', pre: KIT.arsenal.pre.slice() });
  }
  // the second road leaves the Gun Turrets out at Marrow Gate (4.4, 9.3 exception 1), so this one too
  if (DL.you && DL.you.pre && !mods.some((m) => m.seat === 0 && m.src === 'column')) mods.push({ seat: 0, src: 'difficulty', label: `${LEVEL_TEXT[lvl].name}: ${LEVEL_TEXT.rows.pre}`, pre: DL.you.pre.slice() });
  if (DL.autoWorkers) mods.push({ seat: 0, src: 'difficulty', label: fillText(LEVEL_TEXT.rows.auto, { level: LEVEL_TEXT[lvl].name, n: DL.autoWorkers }), auto: DL.autoWorkers });
  if (holds(state, sup, 'brink')) { sites.push('muster'); mods.push({ seat: 0, src: 'muster', label: 'muster yard (Brink)', units: KIT.muster.units.map((u) => u.slice()) }); }
  if (holds(state, sup, 'shoal')) { sites.push('foundry'); mods.push({ seat: 0, src: 'foundry', label: 'foundry (Lantern Shoal)', units: KIT.foundry.units.map((u) => u.slice()) }); }
  const tech = { w: Math.max(0, Math.min(2, (state.tech && state.tech.w) | 0)), a: Math.max(0, Math.min(2, (state.tech && state.tech.a) | 0)) };
  if (tech.w || tech.a) mods.push({ seat: 0, src: 'tech', label: 'captured technology', up: tech });
  supplyRule(mods, 0, 'forge');
  return { sites: sites.sort(), tech };
}

// ---------------------------------------------------------------- assembly

function assemble(state, op) {
  if (!op || !OPS.includes(op.op)) throw new Error(`buildBattle: unknown operation ${op && op.op}`);
  const X = op.sys;
  if (!SYSTEMS[X] || X === CAPITALS.P) throw new Error(`buildBattle: no battle at ${X}`);
  const s = state.sys[X];
  if (op.op === 'defend' && s.owner !== 'P') throw new Error(`buildBattle: ${X} is not yours to defend`);
  if (op.op === 'assault' && (s.owner === 'P' || s.owner === 'I')) throw new Error(`buildBattle: ${X} cannot be assaulted`);
  if (op.op === 'relieve' && s.owner !== 'I') throw new Error(`buildBattle: ${X} is not besieged`);

  const sup = supplied(state);
  const stance = state.accord.stance;
  const hostCalled = !!op.host && op.op === 'assault' && stance === 'pact' && !state.accord.hostUsed && HOST.at.includes(X);
  const militia = !hostCalled && (op.op === 'relieve' || (MILITIA.at.includes(X) && militiaReady(state, sup)));
  const mapId = SYSTEMS[X].map;
  const four = MAP_INFO[mapId].players === 4;
  const ally = four ? (hostCalled ? 'host' : militia ? 'militia' : 'none') : 'none';

  const mods = [];
  const sp = supportOf(state, X, sup, op);
  const yours = yourMods(state, op, X, sup, mods, sp);
  const them = enemyMods(state, op, X, sup, mods, hostCalled);
  // an ally starts with createGame's plain resources, written out so the card and the setup read the same row
  if (ally !== 'none') mods.push({ seat: 2, src: 'base', label: 'a plain start', ore: START_ORE, flux: 0, workers: KIT.workers });
  if (ally === 'militia') {
    mods.push({ seat: 2, src: 'militia', label: MILITIA.name, pre: MILITIA.pre.slice(), units: MILITIA.units.map((u) => u.slice()) });
    supplyRule(mods, 2, MILITIA.faction);
  } else if (ally === 'host') {
    mods.push({ seat: 2, src: 'host', label: HOST.name, up: { ...HOST.up }, tune: { ...HOST.tune } });
    supplyRule(mods, 2, HOST.faction);
  }
  return { X, sup, stance, mods, sp, yours, them, ally, mapId, four, hostCalled };
}

/** one seat of setup.scenario.seats from the modifier list (exported for Chapter 2; `maxUp` as in reduce) */
export function seatKit(mods, seat, start, isAi, withRes, maxUp = 2) {
  const k = reduce(mods, seat, maxUp);
  const kit = { start };
  if (withRes) { kit.ore = k.ore; kit.flux = k.flux; }
  kit.workers = k.workers;
  kit.up = k.up;
  if (k.pre.length) kit.pre = k.pre;
  if (k.units.length) kit.units = unitEntries(k.units);
  if (isAi && Object.keys(k.tune).length) kit.aiTune = k.tune;
  if (k.auto) kit.autoWorkers = k.auto;
  return kit;
}

/** one side of the target card from the modifier list (exported for Chapter 2; `maxUp` as in reduce) */
export function cardSide(mods, seat, maxUp = 2) {
  const k = reduce(mods, seat, maxUp);
  return { strength: strength(k), ore: k.ore, flux: k.flux, workers: k.workers, up: k.up, pre: k.pre, units: k.units };
}

function battleKey(state, op, a) {
  const t = a.them;
  return overrideKey({
    sys: a.X, op: op.op, fort: op.op === 'defend' ? `S${t.strikeS}` : t.F === null ? 'siege' : t.F, cmd: t.cmd, support: a.sp.support,
    fed: t.fed.length, sites: a.yours.sites, tech: a.yours.tech, reserve: !!op.reserve, relief: !!op.relief, ally: a.ally,
    bloom: (state.bloom && state.bloom.level) | 0, gar: op.op === 'defend' ? state.sys[a.X].gar | 0 : '-', gather: t.gather, level: t.lvl,
  });
}

/** card numbers only (for the toggles) */
function verdictOf(state, op) {
  const a = assemble(state, op);
  const card = { op: op.op, you: cardSide(a.mods, 0), them: { ...cardSide(a.mods, 1), cmd: a.them.cmd, doc: a.them.doc, power: a.them.power },
    allies: a.ally === 'none' ? [] : [a.ally], key: battleKey(state, op, a) };
  const th = threat(card);
  return { you: card.you.strength, them: card.them.strength, youShown: round50(card.you.strength), marks: th.marks, word: th.word };
}

/**
 * Build a campaign battle: the game setup (docs/CAMPAIGN.md 5.1) and the target card (4.14), both from one modifier
 * list. Throws only on an operation that is not legal for the state (a programming error); never on the numbers.
 */
export function buildBattle(state, op) {
  const a = assemble(state, op);
  const { X, mods, them, ally, four } = a;
  const enemyFaction = them.faction;

  // ---- setup
  const players = [
    { name: op.name || 'Commander', faction: 'forge', team: 0, color: COLORS[0], ai: null },
    { name: them.name, faction: enemyFaction, team: 1, color: COLORS[1], ai: them.level },
  ];
  const seats = [seatKit(mods, 0, 0, false, true), seatKit(mods, 1, four ? 2 : 1, true, true)];
  let allyInfo = null;
  if (ally !== 'none') {
    const A = ally === 'host' ? HOST : MILITIA;
    players.push({ name: A.name, faction: A.faction, team: 0, color: COLORS[2], ai: A.level });
    seats.push(seatKit(mods, 2, A.start, true, true));
    allyInfo = { name: A.name, kind: ally, ...cardSide(mods, 2) };
  }
  const seed = battleSeed(state.seed, state.turn | 0, X);
  const client = {
    kind: op.op, sys: X, turn: state.turn | 0, seat: 0, tips: ((state.record && state.record.battles) | 0) < 2,
    script: [firstWarning(them)], level: them.lvl,
  };
  if (DIFFICULTY[them.lvl].speed !== 1) client.speed = DIFFICULTY[them.lvl].speed; // the speed the battle starts at
  if (op.op === 'relieve' && ally === 'militia') client.keep = 2;
  // Chapter 1 is Classic and without Base Autonomy (docs/AUTOMATION.md 7.2): noGov hides it and the sim refuses it
  const setup = { seed, map: a.mapId, players, scenario: { seats, client, noGov: true } };

  // ---- card
  const card = {
    sys: X, name: SYSTEMS[X].name, op: op.op, owner: op.op === 'defend' ? them.power : state.sys[X].owner,
    faction: enemyFaction, fort: them.fortName, command: COMMANDS[them.cmd].name, doctrine: them.docName, level: them.lvl,
    you: { ...cardSide(mods, 0), support: a.sp.support, from: a.sp.from, junction: a.sp.junction, corridor: a.sp.corridor, sites: a.yours.sites },
    them: {
      ...cardSide(mods, 1), power: them.power, cmd: them.cmd, doc: them.doc, level: them.level, aiTune: them.tune, first: them.first,
      fed: them.fed, cut: them.cut, bloom: them.bloom, gather: them.gather, brood: them.brood, home: them.home,
      towers: reduce(mods, 1).pre.filter((t) => TYPES[t].tags.includes('tower')).length,
    },
    allies: allyInfo ? [allyInfo] : [],
    why: mods.map((m) => ({ ...m })),
    key: battleKey(state, op, a),
  };
  card.threat = threat(card);
  card.verdict = { word: card.threat.word, marks: card.threat.marks, you: round50(card.you.strength), them: round50(card.them.strength), first: clock(them.first) };
  card.lines = cardLines(state, op, a, card);
  card.toggles = {
    reserve: (state.reserves | 0) > 0 || op.reserve ? { on: !!op.reserve, ...verdictOf(state, { ...op, reserve: !op.reserve }) } : null,
    host: op.op === 'assault' && state.accord.stance === 'pact' && !state.accord.hostUsed && HOST.at.includes(X)
      ? { on: !!op.host, ...verdictOf(state, { ...op, host: !op.host }) } : null,
  };
  return { setup, card };
}

/** The generated first-attack warning (5.5): Penn, 60 s before the enemy commander's effective `first`. */
export function firstWarning(them) {
  const doc = them.doc === 'camp' ? (them.faction === 'lumen' ? 'enclave' : 'garrison') : them.doc;
  return {
    id: 'first', when: { k: 'time', sec: Math.max(0, Math.floor(them.first / TPS) - 60) },
    say: ['penn', FIRST_LINE[doc] || FIRST_LINE.garrison], pri: 'story', once: true,
  };
}

// ---------------------------------------------------------------- card lines (4.14)

function cardLines(state, op, a, card) {
  const { X, sup, stance, sp, them } = a;
  const nm = SYSTEMS[X].name;
  const strikes = (state.pending && state.pending.strikes) || [];
  const pros = [], cons = [];
  const pro = (id, text) => pros.push({ id, text: `+ ${text}` });
  const con = (id, text, always = false) => cons.push({ id, text: `− ${text}`, always });

  // the world after a win
  let reward;
  if (op.op === 'defend') {
    reward = `+ Win: ${nm} holds and keeps Garrison ${state.sys[X].gar | 0}, and the next strike is skipped`;
  } else {
    const after = {};
    for (const id of SYSTEM_IDS) after[id] = { ...state.sys[id] };
    after[X].owner = 'P';
    const stanceAfter = state.sys[X].owner === 'L' && stance === 'neutral' ? 'war' : stance;
    const supAfter = suppliedIn(after, stanceAfter);
    const before = new Set(legalTargets(state.sys, stance, sup));
    const enemyAfter = (id) => after[id].owner === 'T' || (after[id].owner === 'L' && stanceAfter === 'war');
    const opens = legalTargets(after, stanceAfter, supAfter).filter((id) => !before.has(id) && id !== X && enemyAfter(id));
    const site = SITES[SYSTEMS[X].site];
    const holdoutLost = X === 'wren' && op.op !== 'relieve';
    reward = `+ Win: ${holdoutLost ? 'Wren Hold (the militia is gone for good)' : site.effect}${opens.length ? `. Opens ${names(opens)}` : ''}`;
    const cutNow = SYSTEM_IDS.filter((id) => id !== X && (after[id].owner === 'T' || after[id].owner === 'L') && sup.has(id) && !supAfter.has(id));
    // pros, in priority order
    for (const k of strikes) if (k.src === X) pro('cancels', `Cancels the strike on ${SYSTEMS[k.tgt].name}`);
    if (X === 'rootfall') pro('special', 'Stops the Bloom');
    else if (X === 'gate' && state.sys.gate.owner === 'T') pro('special', 'Removes the Gate brood from Deepbriar');
    else if (op.op === 'relieve') pro('special', 'Saves Wren Hold');
    if (them.cut) pro('cut', 'Cut off: half strength');
    if (card.allies.length) pro('ally', `An ally fights beside you: the ${card.allies[0].name}`);
    if (cutNow.length) pro('cutsOff', `Cuts off ${names(cutNow)}`);
  }
  if (op.op === 'defend' && card.allies.length) pro('ally', `An ally fights beside you: the ${card.allies[0].name}`);
  if (sp.support >= 2) {
    const extra = [sp.junction ? 'the Junction' : '', sp.corridor ? 'the corridor' : ''].filter(Boolean);
    pro('support', `Supported from ${sp.support} sides: ${[names(sp.from), ...extra].filter(Boolean).join(', ')}`);
  }

  // cons, in priority order
  for (const k of strikes) {
    if (k.tgt === X || k.src === X || !state.sys[k.tgt]) continue;
    const g = state.sys[k.tgt].gar | 0;
    if (g >= k.S) continue;
    const site = SITES[SYSTEMS[k.tgt].site];
    con('strike', `${SYSTEMS[k.tgt].name} (Garrison ${g}) is left to the strike from ${k.src && SYSTEMS[k.src] ? SYSTEMS[k.src].name : 'the enemy'} (strength ${k.S}): it will fall, and the ${site.name.toLowerCase()} with it`, true);
  }
  if (op.op === 'assault' && state.sys[X].owner === 'L' && stance === 'neutral') con('war', 'Rouses the Accord: war, and no Pact afterwards', true);
  if (op.op === 'relieve' && !(state.flags && state.flags.wrenFavour)) con('favour', 'Costs Board favour: Hale ordered you to leave it', true);
  const contact = (state.seen && state.seen.beats && state.seen.beats.includes('contact')) || (state.turn | 0) >= 4;
  if (op.op === 'assault' && stance === 'neutral' && contact && ACT3_SYSTEMS.includes(X) && !(state.flags && state.flags.act >= 3)) con('talks', 'Taking this ends the talks with Ilun', true);
  if (op.op === 'defend') {
    const g = state.sys[X].gar | 0;
    if (g >= them.strikeS) pro('holds', `Holds without you: Garrison ${g} against strength ${them.strikeS}`);
    else con('falls', `Falls without you: Garrison ${g} against strength ${them.strikeS}`);
    con('camp', `The camp attacks from ${clock(them.first)} and keeps coming`);
  }
  if (op.op !== 'defend' && sp.support === 1) con('thin', 'Thin support: one lane, no forward base');
  if (them.brood) con('brood', 'The Gate brood stands here too: 2 Thrashers, 6 Skitters, 3 Spitters');
  if (them.home) con('home', 'Part of the strike force is still here');
  const at = clock(them.first);
  if (them.doc === 'rush') con('doctrine', `Rush: it can attack from ${at}`);
  else if (them.doc === 'siege') con('doctrine', `Siege: it can attack from ${at}`);
  else if (them.doc === 'fortress') con('doctrine', `${card.them.towers} towers: it sits back until ${at}, then comes in force`);
  else if (them.doc === 'enclave') con('doctrine', `Shielded and patient: its army arrives after ${at}`);
  if (them.bloom) {
    const n = ENEMY.bloomUnits.reduce((s, [, k]) => s + k, 0) * them.bloom;
    con('bloom', `Bloom ${them.bloom}: +${ENEMY.bloomOre * them.bloom} ore and ${n} more defenders`);
  }
  if (them.fed.length >= 2) con('fed', `Fed by ${them.fed.length} neighbours: ${names(them.fed)}, ${ENEMY.fed[them.faction][0][1]} defender${ENEMY.fed[them.faction][0][1] > 1 ? 's' : ''} each`);
  if (card.them.towers && them.doc !== 'fortress') con('towers', `Towers: ${card.them.towers}`);

  let lose;
  if (op.op === 'defend') {
    const site = SITES[SYSTEMS[X].site];
    lose = `If you lose: ${nm} falls, and the ${site.name.toLowerCase()} with it`;
  } else if (op.op === 'relieve') lose = 'If you lose: the turn is spent and Wren Hold is still besieged';
  else lose = `If you lose: the turn is spent and ${nm} is as strong as before`;

  // shown: the reward, two more pros; every `always` con, then the others up to three
  const shownPros = pros.slice(0, 2);
  const always = cons.filter((c) => c.always);
  const rest = cons.filter((c) => !c.always);
  const shownCons = [...always, ...rest.slice(0, Math.max(0, 3 - always.length))];
  return { reward, pros: shownPros, cons: shownCons, lose, allPros: pros, allCons: cons };
}

// ---------------------------------------------------------------- fixtures (tests and scripts/campaignsim.mjs only)

/**
 * A campaign state for tests and campaignsim, in the shape described at the top of this file. Not the campaign's
 * own constructor: rules.js owns newCampaign(). Every system starts as in the table of 3.2 unless named here.
 *   hold      systems you own (Garrison 1, or gar[id]); 'wren' in hold means Wren Hold was relieved
 *   lost      systems the enemy took from you: Thornkin Camps under Organised commanders (4.9)
 *   wren      'besieged' | 'saved' | 'fallen' (fallen: a Thornkin Camp under an Organised commander, 4.10)
 *   stance    'neutral' | 'pact' (Tallow Drift ceded to the Accord) | 'war'
 *   strikes   pending strikes [{ power, src, tgt, S }]
 *   level     difficulty (4.18); 'hard' by default, the campaign every measured row of 9.3 was played on
 */
export function fixtureState({
  seed = 1, turn = 1, hold = [], lost = [], bloom = 0, gather = null, stance = 'neutral', reserves = 1, tech = { w: 0, a: 0 },
  wren = null, gar = {}, strikes = [], battles = 0, level = 'hard', hostUsed = false, contact = false,
} = {}) {
  const sys = {};
  for (const id of SYSTEM_IDS) {
    const d = SYSTEMS[id];
    sys[id] = { owner: d.owner, F: d.F, cmd: d.cmd, doc: d.doc, gar: 0 };
  }
  const wrenState = wren || (hold.includes('wren') ? 'saved' : 'besieged');
  if (wrenState === 'fallen') sys.wren = { owner: 'T', F: 1, cmd: 1, doc: 'garrison', gar: 0 };
  if (stance === 'pact') sys.tallow.owner = 'L';
  for (const id of lost) sys[id] = { owner: 'T', F: 1, cmd: 1, doc: 'garrison', gar: 0 };
  for (const id of hold) sys[id].owner = 'P';
  for (const id of SYSTEM_IDS) if (sys[id].owner === 'P' && id !== 'anchor') sys[id].gar = gar[id] ?? 1;
  return {
    v: 2, seed, turn, sys,
    bloom: { level: bloom, pips: 0 }, gather,
    reserves, favour: 2,
    accord: { stance, since: 0, hostUsed, offer: 'none' },
    relay: null, tech: { w: tech.w | 0, a: tech.a | 0 },
    pending: { strikes: strikes.map((s) => ({ power: 'T', ...s })), skipNext: false },
    flags: { act: 1, wren: wrenState, wrenFavour: wrenState === 'saved', depot: false, ending: null },
    record: { battles, defeats: 0, streak: 0, reliefs: 0, restarts: 0 },
    seen: { beats: contact ? ['contact'] : [] },
    level,
  };
}
