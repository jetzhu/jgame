// Rift Command simulation: pure and deterministic. Integers only; entities iterated in id order.
// API: createGame(setup), applyCommand(game, seat, cmd), step(game), hashGame(game). See docs/DESIGN.md.
import { TILE, TPS, isqrt, dist2, hmix, makeRng, rint, clamp, scaleTo, sec, tiles } from './math.js';
import { TYPES, FACTIONS, UPGRADES, UP_KEYS, ABILITIES, RESOURCE, MAX_SUPPLY, QUEUE_MAX, SHIELD_DELAY, SHIELD_RATE, START_ORE, START_WORKERS, COLORS, SALVAGE_TIME, SALVAGE_PCT, PULSE, ZONES, ZONE_CAP, SHAKE_TIME, CAP_REPAIRERS, CAP_REPAIR_EVERY, hasTech, reqName, upgradeAt } from './data.js';
import { castBlock, castCmd, castStep, autoStep, bindAbilities, modeStep, autoMode, anchoredPatrol, applySlow, BLAST, NO_ARMOR, BRACE_SLOW, ROT_ARMOR, COVER_PCT } from './abilities.js';
import { getMap } from './maps.js';
import { makePather, seatView, walkTile, walkAt, stepWalkable, setRect, nearestWalkable, getField, fieldDist, steerPoint, lineWalkable, INF } from './path.js';
import { think as aiThink, newAi, AI_PERIOD } from './ai.js';
import { bindAuto, patrolCmd, guardCmd, patrolStep, guardStep, autoRepairStop, sweepRoutes, hashRoutes, dropAuto, idleRepair } from './auto.js';
import { bindVeil, veilHold, veilStep, veilAct, veilRelease, hiddenFrom, hiddenTo } from './veil.js';
import { bindGoal, setupGoal, runScript, systemCast, systemMode, checkGoal, tagOk } from './goal.js';
import { bindGov, autoCmd, fundCmd, prefCmd, untagFor, rallyByYou, runGovernors, clampAll, credit, govPlaceOk, govPlaced, govSpawned, govUnit, govCancel, govUntag, govLost, govHubDone, govOff, govRepairPay, backToWork, isGov, AUTO_SETTINGS, autoOrderStat } from './gov.js';

export const CELL = 4 * TILE; // spatial hash cell (ai.js reads the hash too)
const ACQUIRE_EVERY = 4;
const HALF = TILE / 2;
const ORDER_MAX = 16;
const SHIELD_EVERY = Math.max(1, Math.floor(TPS / SHIELD_RATE)); // ticks per shield point (units; buildings get 2)

// ---------------------------------------------------------------- creation

export function createGame(setup) {
  const map = getMap(setup.map);
  const seats = setup.players.length;
  const kits = scenarioKits(setup, seats); // campaign seat kits (docs/CAMPAIGN.md 5.1); all null without a scenario
  const game = {
    tick: 0,
    seed: setup.seed | 0,
    // the tech setting (docs/ADVANCED.md 3.12): 'deep' only when the setup asks for it, so the campaign, the tutorial,
    // tests and stored games (no setup.tech) play today's Classic game
    tech: setup.tech === 'deep' ? 'deep' : 'classic',
    map,
    rng: makeRng(setup.seed | 0),
    players: setup.players.map((p, i) => ({
      seat: i,
      name: String(p.name || `Player ${i + 1}`).slice(0, 24),
      faction: FACTIONS[p.faction] ? p.faction : 'forge',
      team: Number.isInteger(p.team) ? p.team : i,
      color: p.color || COLORS[i % COLORS.length],
      ai: p.ai ? newAi(p.ai, setup.seed, i, kits[i] ? kits[i].aiTune : null) : null,
      ore: START_ORE, flux: 0, supply: 0, supplyCap: 0,
      up: upLevels(), busy: {}, have: {}, alive: true, attackedAt: -1000, autoW: 0,
      // Base Autonomy (docs/AUTOMATION.md 5, 8.2): governed hub ids (sorted) and the settings bit field; hashed only when set
      govs: null, prefs: 0,
      seen: null, // the seen memory while the seat has a Defend base (gov.js seenRefresh; never hashed)
      // Chapter 2 seat kits (docs/CHAPTER2.md 11.3 E1, E6): the Deep Tier types and research the seat may use (null: all
      // of them, as in a skirmish), and no automatic powers (Shed Thorns) for its units. Hashed only when set
      roster: null, noAutoCast: false,
      // Rift Pulse: the reveal shows while tick < pulseUntil; the next cast at pulseReady; pulseHub: the last caster hub
      pulseUntil: 0, pulseReady: 0, pulseHub: 0,
      stats: { unitsBuilt: 0, unitsLost: 0, structuresBuilt: 0, structuresLost: 0, kills: 0, ore: 0, flux: 0 },
    })),
    ents: [],
    byId: new Map(),
    nextId: 1,
    gid: 0,
    events: [],
    over: false,
    winner: -1,
    scenarioSkipped: 0, // scenario entries that could not be applied (tests assert 0 for every campaign kit)
    noPulse: isObj(setup.scenario) && setup.scenario.noPulse === true, // the tutorial turns Rift Pulse off (2.2.2)
    // the tutorial turns Patrol and Guard off (docs/AUTOMATION.md 7.2): the commands are refused, the button hidden
    noAuto: isObj(setup.scenario) && setup.scenario.noAuto === true,
    // Base Autonomy (docs/AUTOMATION.md 7.2, 7.3): Chapter 1 battles turn it off (noGov); the lobby setting (setup.auto:
    // off, basic, limited, full; absent: full, as in a skirmish against the computer) caps the level. Not hashed.
    noGov: isObj(setup.scenario) && setup.scenario.noGov === true,
    auto: AUTO_SETTINGS.includes(setup.auto) ? setup.auto : 'full',
    govN: 0, // governed hubs in the game (derived: the step's cheap test)
    // Deep Tier M6 (docs/ADVANCED.md 3.7, 3.9): delayed hits in flight and ground zones, in creation order; hitN and
    // zoneN number them (the computer's dodging remembers which it answered). Empty in a Classic game, hashed only
    // when not empty.
    hits: [], zones: [], hitN: 0, zoneN: 0,
    // Chapter 2 battles (goal.js; docs/CHAPTER2.md 7.1, 11.3 E3, E5, E8): the tags placed by the kits, the battle goal
    // and the scripted system commands. null in every other game; hashed only when set (tagMax, the tagged entities'
    // full health at the start for the result payload, is derived from the setup and not hashed)
    tags: null, tagMax: null, goal: null, script: null,
    P: makePather(map.w, map.h, map.tiles),
  };
  game.P.lazy = true; // fields survive grid changes that only open tiles (see path.js)
  // effective types per seat (types changed by its research), derived state: never hashed, not enumerable
  Object.defineProperty(game, 'eff', { value: game.players.map(() => ({})), writable: true, enumerable: false, configurable: true });
  game.api = makeApi(game);
  // resources
  for (const base of map.bases) {
    for (const o of base.ore) spawnRes(game, 'ore', o.x, o.y, o.amount);
    for (const v of base.vents) spawnRes(game, 'vent', v.x, v.y, v.amount);
  }
  // start bases
  const order = kitStarts(kits, map.starts.length) || startOrder(map.starts.length, seats);
  for (let i = 0; i < seats; i++) {
    const s = map.starts[order[i]];
    const pl = game.players[i];
    const f = FACTIONS[pl.faction];
    const hub = spawnBuilding(game, f.hub, i, s.x - 2, s.y - 2, true);
    hub.free = true; // not paid for: salvage refunds nothing
    pl.startX = hub.x; pl.startY = hub.y;
    // workers in front of the hub (towards the map centre)
    const cx = (map.w * TILE) / 2, cy = (map.h * TILE) / 2;
    // 4.2 tiles keeps the whole 4x2 block of workers outside the 4x4 hub, also on the diagonal
    const [fx, fy] = scaleTo(cx - hub.x, cy - hub.y, tiles(4.2));
    const nWorkers = kits[i] ? kitInt(kits[i].workers, 0, 16, START_WORKERS) : START_WORKERS;
    const gather = !(kits[i] && kits[i].gather === false);
    for (let k = 0; k < nWorkers; k++) {
      const ox = ((k % 4) - 1.5) * 0.7 * TILE, oy = (Math.floor(k / 4) - 0.5) * 0.7 * TILE;
      let wx = hub.x + fx + Math.trunc(ox), wy = hub.y + fy + Math.trunc(oy);
      if (!walkAt(game.P, wx, wy)) {
        const n = nearestWalkable(game.P, Math.floor(wx / TILE), Math.floor(wy / TILE), 8);
        if (n) { wx = n[0] * TILE + HALF; wy = n[1] * TILE + HALF; }
      }
      const w = spawnUnit(game, f.worker, i, wx, wy);
      if (gather) autoGather(game, w);
    }
  }
  for (let i = 0; i < seats; i++) if (kits[i]) applyKit(game, i, kits[i]);
  if (isObj(setup.scenario) && (setup.scenario.goal !== undefined || setup.scenario.cmds !== undefined || game.ents.some((e) => e.tag))) setupGoal(game, setup.scenario);
  recount(game);
  return game;
}

/** a seat's research levels at the start: every key of UPGRADES at 0, in table order (w, a first) */
function upLevels() {
  const up = {};
  for (const k of UP_KEYS) up[k] = 0;
  return up;
}

// ---------------------------------------------------------------- effective types (docs/ADVANCED.md 3.1)
// Research may change a few fields of a type for one seat (weapon, speed, sight, armour, regeneration, energy, mode
// time, shield delay). Every entity carries its effective type in e.T, a non-enumerable property (hashGame, the
// determinism walk and snapshots skip it): TYPES[e.t] itself unless its owner's research changed that type. Code that
// reads a research-changeable field reads e.T; radius, air, kind, tags and costs keep reading TYPES.

/** the effective type of type t for a seat */
export function typeFor(game, seat, t) {
  const tab = seat >= 0 && game.eff ? game.eff[seat] : null;
  return (tab && tab[t]) || TYPES[t];
}

/** set e.T (on creation, after a type swap) */
function setT(game, e) {
  Object.defineProperty(e, 'T', { value: typeFor(game, e.owner, e.t), writable: true, enumerable: false, configurable: true });
}

/** a shallow copy of type T whose nested objects are copied on first change (see setPath) */
function cloneType(T) {
  const C = { ...T };
  Object.defineProperty(C, '_own', { value: new Set(), enumerable: false });
  return C;
}
/** apply fn(old) to the field at a dotted path ('weapon.range') of a cloned type, copying the objects on the way */
function setPath(C, path, fn) {
  const keys = path.split('.');
  let o = C;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    if (!o[k] || typeof o[k] !== 'object') return;
    if (!C._own.has(o[k])) { o[k] = Array.isArray(o[k]) ? o[k].slice() : { ...o[k] }; C._own.add(o[k]); }
    o = o[k];
  }
  const last = keys[keys.length - 1];
  o[last] = fn(o[last]);
}

/**
 * Rebuild a seat's effective types from its research (an upgrade's `effect`, docs/ADVANCED.md 3.2) and point the
 * seat's entities at them. Called when research with an effect finishes; refreshTypes(game) after a state is rebuilt.
 */
export function refreshTypes(game, seat = -1) {
  if (seat < 0) { for (const pl of game.players) refreshTypes(game, pl.seat); return; }
  const pl = game.players[seat];
  const tab = {};
  const own = (t) => (tab[t] ||= cloneType(TYPES[t]));
  for (const U of Object.values(UPGRADES)) {
    const ef = U.effect;
    if (!ef || (pl.up[U.key] || 0) < U.level || (U.faction && U.faction !== pl.faction)) continue;
    if (ef.types) {
      for (const t of ef.types) {
        if (!Object.hasOwn(TYPES, t)) continue;
        const C = own(t);
        for (const [path, v] of Object.entries(ef.add || {})) setPath(C, path, (x) => (x || 0) + v);
        for (const [path, v] of Object.entries(ef.set || {})) setPath(C, path, () => v);
      }
    }
    // shield delay: that faction's units only (structures keep SHIELD_DELAY)
    if (ef.shieldDelay) for (const T of Object.values(TYPES)) if (T.kind === 'unit' && T.faction === (ef.faction || pl.faction) && T.shields) own(T.id).shieldDelay = ef.shieldDelay;
  }
  game.eff[seat] = tab;
  for (const e of game.ents) if (e.owner === seat) e.T = typeFor(game, seat, e.t);
}

/** speed of unit e this tick (sub-tiles per tick): research through e.T, then the strongest slow (Slow or Braced,
 *  docs/ADVANCED.md 3.6). Two compares when no status is on. */
export function speedOf(game, e) {
  if (e.slowUntil > game.tick || e.braceUntil > game.tick) {
    let p = e.slowUntil > game.tick ? e.slowPct : 0;
    if (e.braceUntil > game.tick && BRACE_SLOW > p) p = BRACE_SLOW;
    return Math.floor((e.T.speed * (100 - p)) / 100);
  }
  return e.T.speed;
}
/** armour of e against a hit: its type's (research included) plus its owner's Armor level for units; Rotted takes
 *  ROT_ARMOR off, never below 0 (3.6) */
export function armorOf(game, t) {
  const T = t.T;
  let armor = T.armor;
  if (T.kind === 'unit' && t.owner >= 0) armor += game.players[t.owner].up.a;
  if (t.rotUntil > game.tick) armor = Math.max(0, armor - ROT_ARMOR);
  return armor;
}
/** the reach of e's weapon (sub-tiles, edge to edge), research included; 0 without a weapon */
export const rangeOf = (e) => (e.T.weapon ? e.T.weapon.range : 0);

// ---------------------------------------------------------------- campaign scenario (docs/CAMPAIGN.md 5.1, 5.2)
// Applied once, here. Plain data only; malformed entries are skipped (counted in game.scenarioSkipped), never thrown.

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** a number clamped to [lo, hi] and truncated to an integer; `def` for anything that is not a finite number */
const kitInt = (v, lo, hi, def) => (typeof v === 'number' && Number.isFinite(v) ? clamp(Math.trunc(v), lo, hi) || 0 : def); // || 0: no -0
const PRE_MAX = 32, UNITS_MAX = 16, AUTO_MAX = 40;

function scenarioKits(setup, seats) {
  const sc = setup.scenario;
  const list = isObj(sc) && Array.isArray(sc.seats) ? sc.seats : [];
  const kits = [];
  for (let i = 0; i < seats; i++) kits.push(isObj(list[i]) ? list[i] : null);
  return kits;
}

/** start slots from the kits: all present, in range and distinct, or null (then startOrder() applies to every seat) */
function kitStarts(kits, n) {
  if (!kits.length) return null;
  const used = new Set();
  for (const k of kits) {
    if (!k || !Number.isInteger(k.start) || k.start < 0 || k.start >= n || used.has(k.start)) return null;
    used.add(k.start);
  }
  return kits.map((k) => k.start);
}

/**
 * A seat kit (docs/CAMPAIGN.md 5.1, docs/CHAPTER2.md 11.3): money, automatic workers, Weapons and Armor levels (0-2;
 * 0-3 in a Deep Tier game, E2), research done at the start (`res`, Deep Tier only), the roster of Deep Tier types and
 * research the seat may use (`roster`, E1), no automatic powers (`noAutoCast`, E6), finished structures (`pre`) and
 * units (`units`). A unit entry is [type, n, opt]: opt is Chapter 1's 'hold' or { hold, hp, energy, tag, at } (E3,
 * E7): hp an integer percentage (1-100) of the type's, energy at most the type's, a tag (goal.js tagOk), and `at` the
 * tile the entry's block stands around instead of the front point. A pre entry is 'type', ['type', tx, ty] or
 * ['type', { tag, at }].
 */
function applyKit(game, seat, kit) {
  const pl = game.players[seat];
  const fac = pl.faction;
  const deep = game.tech === 'deep';
  pl.ore = kitInt(kit.ore, 0, 99999, START_ORE);
  pl.flux = kitInt(kit.flux, 0, 99999, 0);
  pl.autoW = kitInt(kit.autoWorkers, 0, AUTO_MAX, 0); // campaign Easy (CAMPAIGN.md 4.18): automatic workers up to this count
  if (isObj(kit.up)) {
    const hi = deep ? 3 : 2; // level III only in a Deep Tier game (E2); the Classic clamp stays 0-2
    pl.up.w = kitInt(kit.up.w, 0, hi, 0);
    pl.up.a = kitInt(kit.up.a, 0, hi, 0);
  }
  if (kit.roster !== undefined) kitRoster(game, pl, kit.roster);
  if (kit.res !== undefined) kitRes(game, pl, kit.res);
  if (kit.noAutoCast === true) pl.noAutoCast = true;
  const hub = game.ents.find((e) => !e.dead && e.owner === seat && TYPES[e.t].tags.includes('hub'));
  if (!hub) return;
  const hx = Math.floor(hub.x / TILE), hy = Math.floor(hub.y / TILE);
  const [frx, fry] = scaleTo((game.map.w * TILE) / 2 - hub.x, (game.map.h * TILE) / 2 - hub.y, tiles(7));
  const fx = Math.floor((hub.x + frx) / TILE), fy = Math.floor((hub.y + fry) / TILE);
  if (Array.isArray(kit.pre)) {
    if (kit.pre.length > PRE_MAX) game.scenarioSkipped += kit.pre.length - PRE_MAX;
    for (const entry of kit.pre.slice(0, PRE_MAX)) if (!preBuild(game, seat, fac, hub, hx, hy, fx, fy, entry)) game.scenarioSkipped++;
  }
  if (Array.isArray(kit.units)) {
    if (kit.units.length > UNITS_MAX) game.scenarioSkipped += kit.units.length - UNITS_MAX;
    let supply = 0;
    for (const e of game.ents) if (!e.dead && e.owner === seat && e.orders) supply += TYPES[e.t].supply;
    let k = 0;
    for (const entry of kit.units.slice(0, UNITS_MAX)) {
      const T = Array.isArray(entry) && typeof entry[0] === 'string' && Object.hasOwn(TYPES, entry[0]) ? TYPES[entry[0]] : null;
      // the tech rule of build/train applies to kits too: Deep Tier types only in a Deep Tier game, no mode-only forms
      if (!T || T.kind !== 'unit' || T.faction !== fac || (T.deep && game.tech !== 'deep') || T.trainable === false || typeof entry[1] !== 'number' || !Number.isFinite(entry[1])) { game.scenarioSkipped++; continue; }
      const opt = unitOpt(game, seat, T, entry[2]);
      if (!opt) { game.scenarioSkipped++; continue; }
      const n = kitInt(entry[1], 1, 32, 1);
      // a tagged entry (E3) is never split (setup.unitEntries), so units above the clamp are lost: counted (an untagged
      // entry keeps the quiet clamp it always had)
      if (opt.tag && entry[1] > 32) game.scenarioSkipped += Math.floor(entry[1]) - 32;
      let j = 0; // an entry with its own tile (E7) stands in its own block there
      for (let i = 0; i < n; i++) {
        if (supply + T.supply > MAX_SUPPLY) { game.scenarioSkipped++; continue; }
        const at = opt.at;
        const c = at ? j : k;
        const x = (at ? at[0] * TILE + HALF : hub.x + frx) + ((c % 6) - 3) * 200 + 100;
        const y = (at ? at[1] * TILE + HALF : hub.y + fry) + (Math.floor(c / 6) - 1) * 200;
        const u = placeUnit(game, T.id, seat, x, y);
        if (!u) { game.scenarioSkipped++; continue; }
        if (at) j++; else k++;
        supply += T.supply;
        if (opt.hp) u.hp = Math.max(1, Math.floor((TYPES[T.id].hp * opt.hp) / 100));
        if (opt.energy >= 0) u.en = opt.energy;
        if (opt.tag) u.tag = opt.tag;
        if (opt.hold) u.orders.push({ k: 'hold' });
      }
    }
  }
}

/** a tile [tx, ty] inside the map, or null */
const kitTile = (game, v) => (Array.isArray(v) && v.length === 2 && Number.isInteger(v[0]) && Number.isInteger(v[1]) && v[0] >= 0 && v[1] >= 0 && v[0] < game.map.w && v[1] < game.map.h ? [v[0], v[1]] : null);

/** a unit entry's options (E3): { hold, hp (0 = as trained), energy (-1 = as trained, at most the seat's maximum after
 *  the kit's research), tag, at }, or null when malformed */
function unitOpt(game, seat, T, o) {
  if (o === undefined || o === null) return { hold: false, hp: 0, energy: -1, tag: '', at: null };
  if (o === 'hold') return { hold: true, hp: 0, energy: -1, tag: '', at: null };
  if (!isObj(o)) return null;
  for (const k of Object.keys(o)) if (!UNIT_OPTS.includes(k)) return null;
  const out = { hold: o.hold === true, hp: 0, energy: -1, tag: '', at: null };
  if (o.hold !== undefined && typeof o.hold !== 'boolean') return null;
  if (o.hp !== undefined) { if (!Number.isInteger(o.hp) || o.hp < 1 || o.hp > 100) return null; out.hp = o.hp; }
  if (o.energy !== undefined) {
    const E = typeFor(game, seat, T.id).energy;
    if (!E || !Number.isInteger(o.energy) || o.energy < 0 || o.energy > E.max) return null;
    out.energy = o.energy;
  }
  if (o.tag !== undefined) { if (!tagOk(o.tag)) return null; out.tag = o.tag; }
  if (o.at !== undefined) { out.at = kitTile(game, o.at); if (!out.at) return null; }
  return out;
}
const UNIT_OPTS = ['hold', 'hp', 'energy', 'tag', 'at'];

/**
 * A seat's roster (E1): the Deep Tier unit types, structures and research it may use, in a Deep Tier game. Every
 * entry that is not one of its faction's Deep Tier things, and every entry in a Classic game (which has none), is
 * skipped. Classic types are never limited. A list (even empty) replaces "everything" for the seat.
 */
function kitRoster(game, pl, list) {
  if (!Array.isArray(list)) { game.scenarioSkipped++; return; }
  if (game.tech !== 'deep') { game.scenarioSkipped += list.length; return; }
  const out = [];
  for (const id of list.slice(0, 64)) {
    if (typeof id !== 'string' || out.includes(id) || !rosterId(pl.faction, id)) { game.scenarioSkipped++; continue; }
    out.push(id);
  }
  if (list.length > 64) game.scenarioSkipped += list.length - 64;
  pl.roster = out;
}
/** id names a Deep Tier unit type (not a form), structure or research of `fac` */
function rosterId(fac, id) {
  if (Object.hasOwn(TYPES, id)) { const T = TYPES[id]; return !!T.deep && T.faction === fac && T.trainable !== false && T.kind !== 'resource'; }
  if (Object.hasOwn(UPGRADES, id)) { const U = UPGRADES[id]; return !!U.deep && (!U.faction || U.faction === fac); }
  return false;
}

/**
 * Research done at the start (E2): Deep Tier research ids of the seat's faction other than Weapons and Armor (those
 * come from `up`), in a Deep Tier game only. The seat's types are rebuilt once afterwards.
 */
function kitRes(game, pl, list) {
  if (!Array.isArray(list)) { game.scenarioSkipped++; return; }
  if (game.tech !== 'deep') { game.scenarioSkipped += list.length; return; }
  let n = 0;
  for (const id of list.slice(0, 32)) {
    const U = typeof id === 'string' && Object.hasOwn(UPGRADES, id) ? UPGRADES[id] : null;
    if (!U || !U.deep || U.key === 'w' || U.key === 'a' || (U.faction && U.faction !== pl.faction) || (pl.up[U.key] || 0) >= U.level) { game.scenarioSkipped++; continue; }
    pl.up[U.key] = U.level;
    n++;
  }
  if (list.length > 32) game.scenarioSkipped += list.length - 32;
  if (n) refreshTypes(game, pl.seat);
}

/** one `pre` entry: a finished structure, placed by the rules of 5.2 (or at its own tile, E7). Returns false when skipped. */
function preBuild(game, seat, fac, hub, hx, hy, fx, fy, entry) {
  const explicit = Array.isArray(entry);
  const type = explicit ? entry[0] : entry;
  const T = typeof type === 'string' && Object.prototype.hasOwnProperty.call(TYPES, type) ? TYPES[type] : null;
  if (!T || T.kind !== 'building' || T.faction !== fac || T.tags.includes('hub')) return false; // no second hub in the first release
  if (T.deep && game.tech !== 'deep') return false; // Deep Tier structures only in a Deep Tier game
  // ['type', { tag, at }] (Chapter 2, E3, E7): a tag for goals, and its own tile
  const opt = explicit && entry.length === 2 ? entry[1] : null;
  if (explicit && entry.length === 2 && (!isObj(opt) || Object.keys(opt).some((k) => k !== 'tag' && k !== 'at') || (opt.tag !== undefined && !tagOk(opt.tag)) || (opt.at !== undefined && !kitTile(game, opt.at)))) return false;
  let at = null;
  if (opt && opt.at) {
    if (canPlace(game, seat, type, opt.at[0], opt.at[1])) at = [opt.at[0], opt.at[1]];
  } else if (explicit && !opt) {
    if (canPlace(game, seat, type, entry[1], entry[2])) at = [entry[1], entry[2]];
  } else if (T.tags.includes('extractor')) {
    let best = null, bd = tiles(12) * tiles(12) + 1;
    for (const v of game.ents) {
      if (v.dead || v.t !== 'vent' || v.link || v.amount <= 0) continue;
      const d = dist2(v.x, v.y, hub.x, hub.y);
      if (d < bd) { bd = d; best = v; } // ents are in id order: ties keep the lowest id
    }
    if (best) at = [best.tx, best.ty];
  } else if (T.tags.includes('tower')) {
    at = findPlacement(game, seat, type, fx, fy, 18, 1);
  } else {
    at = findPlacement(game, seat, type, hx, hy, 18, 1);
  }
  if (!at) return false;
  const b = spawnBuilding(game, type, seat, at[0], at[1], true);
  b.free = true; // a kit structure: salvage refunds nothing
  if (opt && opt.tag) b.tag = opt.tag;
  return true;
}

/** a unit at sub-tile point (x, y) clamped into the map; a ground unit on a blocked point moves to the nearest walkable tile */
function placeUnit(game, t, owner, x, y) {
  const W = game.map.w * TILE, H = game.map.h * TILE;
  x = clamp(x, TILE + HALF, W - TILE - HALF); y = clamp(y, TILE + HALF, H - TILE - HALF);
  if (!TYPES[t].air && !walkAt(game.P, x, y)) {
    const n = nearestWalkable(game.P, Math.floor(x / TILE), Math.floor(y / TILE), 10);
    if (!n) return null;
    x = n[0] * TILE + HALF; y = n[1] * TILE + HALF;
  }
  return spawnUnit(game, t, owner, x, y);
}

// 8-start maps (sym 8) list starts clockwise, start i + 4 opposite start i, and starts 2i, 2i + 1 are the neighbours
// that share a valley, plateau or sector. Fewer seats spread out: one seat per pair first (2: opposite, 4: one per
// quarter), then whole pairs, so every seat's nearest rival is equally far wherever the map allows it.
const ORDER8 = { 2: [0, 4], 3: [0, 2, 4], 4: [0, 2, 4, 6], 5: [0, 2, 4, 5, 6], 6: [0, 1, 2, 3, 4, 5] };

/** start slot of each seat when no campaign kit picks them (exported for tests) */
export function startOrder(n, seats) {
  if (n === 4 && seats === 2) return [0, 2];
  if (n === 4 && seats === 3) return [0, 1, 2];
  if (n === 8 && ORDER8[seats]) return ORDER8[seats];
  return Array.from({ length: n }, (_, i) => i);
}

function baseEnt(game, t, owner, x, y) {
  const T = TYPES[t];
  const e = {
    id: game.nextId++, t, owner, x, y, px: x, py: y,
    hp: T.hp || 1, sh: T.shields || 0, dead: false,
    // structures/resources
    tx: 0, ty: 0, done: true, prog: 0, queue: null, qprog: 0, rally: null, res: null, amount: 0, occ: 0, link: 0,
    // units
    orders: null, cd: 0, target: 0, carry: 0, carryKind: 0, lastHit: -1000, gid: 0, arrived: false, stuck: 0,
    inside: false, anchorX: x, anchorY: y, lastNode: 0, timer: 0, dropId: 0, contact: false, consumed: false, cancelled: false,
    // salvage: ticks left (0 = not salvaging); free: placed by the game (start hub, campaign kit), so it refunds nothing
    salv: 0, free: false,
    // Deep Tier (docs/ADVANCED.md 3.3): until-tick of a unit stepping out of its weapon's minimum range (0 = none)
    minUntil: 0,
    // Base Autonomy (docs/AUTOMATION.md 5.4, 8.2): a unit's or structure's base (hub id), or a hub's governor state
    gov: 0,
    // Deep Tier M4 (docs/ADVANCED.md 3.4-3.6): energy, ability ready ticks ({ ab: tick }, null = none), the until-tick of
    // a cast's wind-up, and the statuses (absolute until-ticks; strongest wins). All 0/null in a Classic game.
    en: 0, ready: null, castAt: 0,
    slowUntil: 0, slowPct: 0, braceUntil: 0, rotUntil: 0, searUntil: 0, mendUntil: 0, mendAmt: 0,
    // Deep Tier M5 (docs/ADVANCED.md 3.10): the until-tick of a form switch (0 = none)
    modeUntil: 0,
    // Deep Tier M6 (3.6): a structure hit by a siege weapon is Shaken (no repair) until this tick
    shakeUntil: 0,
    // Deep Tier M7 (3.6, 4.3): Covered by the Gloriole coverBy until coverUntil; cov: a Gloriole's settle record
    // ({ x, y, at }: where it stands and since when; null until its first aura check, abilities.js settle)
    coverUntil: 0, coverBy: 0, cov: null,
    // Lie low (docs/AUTOMATION.md 4.4, milestone H1; veil.js): set only on units that can lie low, in Deep Tier games
    veil: 0, stillSince: 0, seen: 0, unveilUntil: 0,
    // Chapter 2 (goal.js, docs/CHAPTER2.md 11.3 E3): a campaign kit's tag ('' = none), for goals and scripted commands
    tag: '',
  };
  setT(game, e);
  if (e.T.energy) e.en = e.T.energy.start;
  game.ents.push(e);
  game.byId.set(e.id, e);
  return e;
}

function spawnRes(game, t, tx, ty, amount) {
  const [w, h] = TYPES[t].size;
  const e = baseEnt(game, t, -1, tx * TILE + (w * TILE) / 2, ty * TILE + (h * TILE) / 2);
  e.tx = tx; e.ty = ty; e.amount = amount;
  setRect(game.P, tx, ty, w, h, true);
  return e;
}

function spawnBuilding(game, t, owner, tx, ty, done) {
  const T = TYPES[t];
  const [w, h] = T.size;
  const e = baseEnt(game, t, owner, tx * TILE + (w * TILE) / 2, ty * TILE + (h * TILE) / 2);
  e.tx = tx; e.ty = ty;
  e.queue = [];
  e.done = done;
  if (!done) { e.hp = Math.max(1, Math.floor(T.hp / 10)); e.sh = 0; e.prog = 0; }
  if (T.tags.includes('extractor')) {
    const vent = game.ents.find((v) => v.t === 'vent' && !v.dead && v.tx === tx && v.ty === ty);
    if (vent) { e.link = vent.id; vent.link = e.id; }
  } else {
    setRect(game.P, tx, ty, w, h, true, owner);
    stepOutWorkers(game, e);
  }
  if (done) onBuilt(game, e, true);
  else game.players[owner].stats.structuresBuilt++;
  return e;
}

/**
 * The owner's workers standing on a new structure's footprint step out to the nearest tile walkable for everyone, as
 * other units do (updateUnit) when a structure is placed on them; afterwards they may walk back in (seatView).
 */
function stepOutWorkers(game, b) {
  const [w, h] = TYPES[b.t].size;
  for (const e of game.ents) {
    if (e.dead || !e.orders || e.owner !== b.owner || e.inside || !WORKER.has(e.t)) continue;
    const ex = Math.floor(e.x / TILE), ey = Math.floor(e.y / TILE);
    if (ex < b.tx || ey < b.ty || ex >= b.tx + w || ey >= b.ty + h) continue;
    const n = nearestWalkable(game.P, ex, ey, 8);
    if (n) { e.x = n[0] * TILE + HALF; e.y = n[1] * TILE + HALF; }
  }
}

function spawnUnit(game, t, owner, x, y) {
  const e = baseEnt(game, t, owner, x, y);
  e.orders = [];
  return e;
}

// ---------------------------------------------------------------- queries

export const entity = (game, id) => {
  const e = game.byId.get(id);
  return e && !e.dead ? e : null;
};
export const typeOf = (e) => TYPES[e.t];
export const isUnit = (e) => TYPES[e.t].kind === 'unit';
export const isBuilding = (e) => TYPES[e.t].kind === 'building';
export const isResource = (e) => TYPES[e.t].kind === 'resource';
export const enemies = (game, a, b) => a >= 0 && b >= 0 && game.players[a].team !== game.players[b].team;

/** distance from point to entity edge (sub-tiles) */
export function edgeDist(e, x, y) {
  const T = TYPES[e.t];
  if (T.size) {
    const hw = (T.size[0] * TILE) / 2, hh = (T.size[1] * TILE) / 2;
    const dx = Math.max(Math.abs(x - e.x) - hw, 0), dy = Math.max(Math.abs(y - e.y) - hh, 0);
    return isqrt(dx * dx + dy * dy);
  }
  return Math.max(0, isqrt(dist2(x, y, e.x, e.y)) - T.radius);
}

/** gap between the edges of unit a and entity b */
export const gap = (a, b) => Math.max(0, edgeDist(b, a.x, a.y) - (TYPES[a.t].radius || 0));

export function canPlace(game, seat, type, tx, ty) {
  const T = TYPES[type];
  if (!T || T.kind !== 'building') return false;
  if (!Number.isInteger(tx) || !Number.isInteger(ty)) return false;
  const [w, h] = T.size;
  const P = game.P;
  if (tx < 1 || ty < 1 || tx + w > P.w - 1 || ty + h > P.h - 1) return false;
  if (T.tags.includes('extractor')) {
    const v = game.ents.find((v) => v.t === 'vent' && !v.dead && v.tx === tx && v.ty === ty);
    return !!v && !v.link && v.amount > 0;
  }
  for (let y = ty; y < ty + h; y++) for (let x = tx; x < tx + w; x++) if (!walkTile(P, x, y)) return false;
  if (T.tags.includes('hub')) {
    for (const r of game.ents) {
      if (r.dead || TYPES[r.t].kind !== 'resource') continue;
      const [rw, rh] = TYPES[r.t].size;
      if (r.tx + rw > tx - 3 && r.tx < tx + w + 3 && r.ty + rh > ty - 3 && r.ty < ty + h + 3) return false;
    }
  }
  // no enemy units standing in the footprint
  let blocked = false;
  const scan = (e) => {
    if (blocked || e.dead || !e.orders || TYPES[e.t].air || e.owner === seat) return;
    const ex = Math.floor(e.x / TILE), ey = Math.floor(e.y / TILE);
    if (ex >= tx && ex < tx + w && ey >= ty && ey < ty + h) blocked = true;
  };
  if (game.hash) forNear(game, (tx + w / 2) * TILE, (ty + h / 2) * TILE, Math.max(w, h) * TILE, scan);
  else for (const e of game.ents) scan(e);
  return !blocked;
}

export function canTrain(game, seat, b, type) {
  const T = TYPES[type];
  const pl = game.players[seat];
  if (!T || !b || b.owner !== seat || !b.done || !TYPES[b.t].trains.includes(type)) return { ok: false, why: 'Cannot train that here' };
  const block = trainBlock(game, seat, type);
  if (block) return { ok: false, why: block };
  if (b.salv) return { ok: false, why: `${FACTIONS[pl.faction].salvage} in progress` };
  if (b.queue.length >= QUEUE_MAX) return { ok: false, why: 'Queue is full' };
  if (!hasTech(game, seat, T.req)) return { ok: false, why: `Requires ${T.req.map(reqName).join(', ')}` };
  if (pl.ore < T.cost.ore) return { ok: false, why: 'Not enough ore' };
  if (pl.flux < T.cost.flux) return { ok: false, why: 'Not enough flux' };
  if (pl.supply + T.supply > pl.supplyCap) return { ok: false, why: pl.supplyCap >= MAX_SUPPLY ? 'Supply limit reached' : 'Not enough supply: build more' };
  return { ok: true };
}

/**
 * Why `seat` cannot train unit type `type` at all in this game, or '': the tech setting (Deep Tier types only in a
 * Deep Tier game) and the per-player `limit` (alive plus queued, both forms of a unit with modes; 1 in games with 5
 * or more players), counted now. Cheap for the computer players to ask before choosing (docs/ADVANCED.md 7.1).
 */
export function trainBlock(game, seat, type) {
  const T = TYPES[type];
  if (!T) return 'Cannot train that';
  if (T.deep && game.tech !== 'deep') return 'Deep Tier only';
  if (T.deep && rosterBlock(game, seat, type)) return NOT_ROSTER;
  if (T.limit) {
    const lim = game.players.length >= 5 ? Math.min(1, T.limit) : T.limit;
    const alt = T.mode ? T.mode.to : '';
    let n = 0;
    for (const e of game.ents) {
      if (e.dead || e.owner !== seat) continue;
      if (e.t === type || e.t === alt) n++;
      else if (e.queue) for (const q of e.queue) if (q === type) n++;
    }
    if (n >= lim) return `Limit ${lim} ${T.name}${lim > 1 ? 's' : ''}`;
  }
  return '';
}

/** the reason a Deep Tier type or research outside the seat's roster gives (card, error, computer) */
export const NOT_ROSTER = 'Not available in this battle';
/**
 * Why `seat` may not use Deep Tier unit type, structure or research `id` in this battle, or '' (docs/CHAPTER2.md 11.3
 * E1): only a seat whose campaign kit gave a roster is limited, and only in what is Deep Tier. One array lookup;
 * nothing at all for a seat without a roster (every skirmish, online and Classic game).
 */
export function rosterBlock(game, seat, id) {
  const r = seat >= 0 && game.players[seat] ? game.players[seat].roster : null;
  return r && !r.includes(id) ? NOT_ROSTER : '';
}

/** the previous level's name of research U ('Weapons I' before 'Weapons II') */
function prevName(U) {
  for (const V of Object.values(UPGRADES)) if (V.key === U.key && V.level === U.level - 1) return V.name;
  return U.name;
}

/**
 * Why research `up` is closed to the seat by the rules of the game, or '' (docs/ADVANCED.md 3.2): the tech setting,
 * levels (already done, or the previous level first), the tier-3 structure and the entry's requirements. Not the
 * structure, money or a research already running: canResearch adds those. The card shows this reason on a locked
 * research button, so the two never disagree.
 */
export function researchBlock(game, seat, up) {
  const U = typeof up === 'string' && Object.hasOwn(UPGRADES, up) ? UPGRADES[up] : null;
  const pl = game.players[seat];
  if (!U || !pl) return 'Cannot research here';
  if (U.deep && game.tech !== 'deep') return 'Deep Tier only';
  if (U.deep && pl.roster && !pl.roster.includes(U.id)) return NOT_ROSTER;
  const lvl = pl.up[U.key] || 0;
  if (lvl >= U.level) return 'Already researched';
  if (lvl !== U.level - 1) return `Requires ${prevName(U)}`;
  if (U.tier === 3) {
    const t3 = FACTIONS[pl.faction].t3;
    if (!t3 || !hasTech(game, seat, [t3])) return `Requires ${t3 ? TYPES[t3].name : 'a tier-3 structure'}`;
  }
  if (U.req && U.req.length && !hasTech(game, seat, U.req)) return `Requires ${U.req.map(reqName).join(', ')}`;
  return '';
}

/** guard orders among the seat's units `ids` (the end screen's guard count: a refused guard order adds none) */
function guardOrders(game, seat, ids) {
  let n = 0;
  if (Array.isArray(ids)) for (const id of ids.slice(0, 400)) { const e = entity(game, id); if (e && e.owner === seat && e.orders) for (const o of e.orders) if (o.k === 'guard') n++; }
  return n;
}

export function canResearch(game, seat, b, up) {
  const U = typeof up === 'string' && Object.hasOwn(UPGRADES, up) ? UPGRADES[up] : null;
  const pl = game.players[seat];
  if (!U || !b || b.owner !== seat || !b.done || !TYPES[b.t].research || (U.faction && U.faction !== pl.faction) || upgradeAt(U, pl.faction) !== b.t) return { ok: false, why: 'Cannot research here' };
  if (U.deep && game.tech !== 'deep') return { ok: false, why: 'Deep Tier only' };
  if (b.salv) return { ok: false, why: `${FACTIONS[pl.faction].salvage} in progress` };
  if (b.res) return { ok: false, why: 'Already researching' };
  const why = researchBlock(game, seat, up);
  if (why) return { ok: false, why };
  if (pl.busy[up]) return { ok: false, why: 'Already researching' };
  if (pl.ore < U.cost.ore) return { ok: false, why: 'Not enough ore' };
  if (pl.flux < U.cost.flux) return { ok: false, why: 'Not enough flux' };
  return { ok: true };
}

/** Find a valid placement for `type` near tile (cx, cy), spiralling out. Deterministic. */
export function findPlacement(game, seat, type, cx, cy, maxR = 14, pad = 1) {
  const T = TYPES[type];
  const [w, h] = T.size;
  for (let r = 0; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const tx = cx + dx - (w >> 1), ty = cy + dy - (h >> 1);
        if (!canPlace(game, seat, type, tx, ty)) continue;
        if (pad > 0 && !padFree(game, tx - pad, ty - pad, w + 2 * pad, h + 2 * pad)) continue;
        return [tx, ty];
      }
  }
  return null;
}
function padFree(game, tx, ty, w, h) {
  const P = game.P;
  for (let y = ty; y < ty + h; y++)
    for (let x = tx; x < tx + w; x++) {
      if (x < 0 || y < 0 || x >= P.w || y >= P.h) return false;
      if (P.block[y * P.w + x] & 2) return false;
    }
  return true;
}

// ---------------------------------------------------------------- commands

const isId = (v) => Number.isInteger(v) && v > 0;
const ownUnits = (game, seat, ids) => {
  if (!Array.isArray(ids)) return [];
  const out = [];
  for (const id of ids.slice(0, 255)) {
    const e = isId(id) ? entity(game, id) : null;
    if (e && e.owner === seat && e.orders) out.push(e);
  }
  return out;
};
const ownBuildings = (game, seat, ids) => {
  const list = Array.isArray(ids) ? ids : [ids];
  const out = [];
  for (const id of list.slice(0, 255)) {
    const e = isId(id) ? entity(game, id) : null;
    if (e && e.owner === seat && e.queue) out.push(e);
  }
  return out;
};
const pt = (game, v, hiTiles) => (Number.isInteger(v) ? clamp(v, HALF, hiTiles * TILE - HALF) : null);

function giveOrder(e, o, queue) {
  if (!queue) {
    // a pack-first switch under way (deployedOrder, pf) keeps going in front of a new order that would pack the unit
    // anyway: an order every second (a Defend garrison, the computer's rally, a player clicking again) never restarts
    // it. Hold and a switch the player ordered stop it (an attack the deployed form can carry out where it stands
    // ends it in deployedOrder)
    const o0 = e.modeUntil ? e.orders[0] : null;
    const pf = o0 && o0.k === 'mode' && o0.pf && o.k !== 'mode' && o.k !== 'hold' ? o0 : null;
    releaseOrders(e);
    e.orders.length = 0;
    e.target = 0;
    if (e.minUntil) e.minUntil = 0; // a new order ends a minimum-range step-away
    if (e.castAt) e.castAt = 0; // ... and a cast's wind-up
    if (pf) e.orders.push(pf);
    else if (e.modeUntil) e.modeUntil = 0; // ... and a form switch (the unit stays in the form it has)
  }
  if (e.orders.length < ORDER_MAX) e.orders.push(o);
}
function releaseOrders(e) {
  if (e.inside) e.inside = false; // popped out by the extractor logic next tick
}
/** Stop: no orders, no target, no wind-up or form switch; it stands where it is */
function stopUnit(e) {
  releaseOrders(e);
  e.orders.length = 0;
  e.target = 0;
  if (e.castAt) e.castAt = 0;
  if (e.modeUntil) e.modeUntil = 0;
  e.anchorX = e.x; e.anchorY = e.y;
}
/** a form switch ends (docs/ADVANCED.md 3.10): unit e becomes type `to` (health, shields and supply are the same in
 *  both forms) and takes its owner's effective type of it */
function swapType(game, e, to) {
  e.t = to;
  setT(game, e);
}

/**
 * Apply a command from `seat` (-1 = system). Never throws on bad input.
 * source (docs/AUTOMATION.md 5.4): who gave it: 'you' (a player's own input: the logged lockstep path, the local game
 * loop and tests; the default), 'ai' (a computer player or a caretaker), 'auto' (Easy's automatic workers). Only 'you'
 * may ever take a unit away from a governed base (automation phase A2); it is never read from the command object.
 */
export function applyCommand(game, seat, cmd, source = 'you') {
  if (game._cm) game._cm.t = -1; // a command may give or drop build orders: committed() is counted again (gov.js)
  try {
    applyCommandUnsafe(game, seat, cmd, source);
  } catch {
    // malformed command: ignored (the simulation must stay in lockstep)
  }
}

function applyCommandUnsafe(game, seat, c, source) {
  if (!c || typeof c !== 'object' || game.over) return;
  if (seat === -1) {
    if (c.t === 'ai' && Number.isInteger(c.seat) && game.players[c.seat] && !game.players[c.seat].ai) {
      game.players[c.seat].ai = newAi(c.level || 'normal', game.seed, c.seat);
      dropAuto(game, c.seat); // its patrols and guards end (docs/AUTOMATION.md 7.1); nothing changes without them
      // hold: the seat's owner lost the connection and may come back (rooms.js), so the computer only covers it
      game.events.push({ k: 'aiTakeover', owner: c.seat, hold: c.hold === true });
    } else if (c.t === 'human' && Number.isInteger(c.seat) && game.players[c.seat] && game.players[c.seat].ai) {
      // the owner of a covered seat is back: the computer lets go (its units keep their current orders)
      game.players[c.seat].ai = null;
      veilRelease(game, c.seat); // its units still on the player's Hold may lie low again (H1)
      game.events.push({ k: 'aiRelease', owner: c.seat });
    } else if (c.t === 'spawn') systemSpawn(game, c);
    else if (c.t === 'grant') systemGrant(game, c);
    // Chapter 2's scripted casts and form switches (goal.js, E8): by tag, for whichever seat owns the tagged units
    else if (c.t === 'cast' && typeof c.tag === 'string') systemCast(game, c);
    else if (c.t === 'mode' && typeof c.tag === 'string') systemMode(game, c);
    return;
  }
  if (!Number.isInteger(seat)) return; // e.g. '0' would find players['0'] but own nothing (owner ids are numbers)
  const pl = game.players[seat];
  if (!pl || !pl.alive) return;
  const q = c.q === true;
  const W = game.map.w, H = game.map.h;
  // your own orders take a unit away from its base (docs/AUTOMATION.md 5.4); the computer, a caretaker and the
  // governors never untag. Nothing to do in a game without Autonomy
  if (source === 'you' && game.govN) untagFor(game, seat, c);
  // a vent covered by an extractor: the click meant the extractor (same footprint)
  if (isId(c.target)) {
    const v = entity(game, c.target);
    const ex = v && v.t === 'vent' && v.link ? entity(game, v.link) : null;
    if (ex && !ex.dead) c = { ...c, target: ex.id };
  }
  switch (c.t) {
    case 'move':
    case 'attack': {
      const us = ownUnits(game, seat, c.ids);
      if (!us.length) return;
      const tgt = isId(c.target) ? entity(game, c.target) : null;
      if (c.t === 'attack' && tgt) {
        if (!enemies(game, seat, tgt.owner)) return; // no attacking own or allied units
        if (tgt.veil && hiddenFrom(tgt, seat)) return; // a unit lying low that the seat's team does not detect (H1)
        for (const e of us) if (TYPES[e.t].weapon && orderHits(e, tgt)) giveOrder(e, { k: 'attack', target: tgt.id }, q);
        return;
      }
      const x = pt(game, c.x, W), y = pt(game, c.y, H);
      if (x === null || y === null) return;
      const gid = ++game.gid;
      const n = us.length;
      for (const e of us) giveOrder(e, { k: c.t === 'move' ? 'move' : 'amove', x, y, gid, n }, q);
      return;
    }
    case 'stop':
    case 'hold':
      for (const e of ownUnits(game, seat, c.ids)) {
        const wasHold = !!e.orders[0] && e.orders[0].k === 'hold';
        stopUnit(e);
        if (c.t === 'hold') { e.orders.push({ k: 'hold' }); veilHold(game, e, source, wasHold); } // Lie low (H1)
      }
      return;
    case 'smart':
      return smart(game, seat, c, q);
    case 'cast': // docs/ADVANCED.md 3.5
      return castCmd(game, seat, c, q);
    case 'patrol': { // docs/AUTOMATION.md 2.1, 8.1
      // the end screen counts the routes you start (7.3): a new route takes a new group id; a refused one changes nothing
      const g0 = game.gid;
      patrolCmd(game, seat, c, q);
      if (source === 'you' && game.gid !== g0 && !c.add) autoOrderStat(pl, 'patrol');
      return;
    }
    case 'guard': { // 2.4
      const n0 = source === 'you' ? guardOrders(game, seat, c.ids) : 0;
      guardCmd(game, seat, c, q);
      if (source === 'you' && guardOrders(game, seat, c.ids) !== n0) autoOrderStat(pl, 'guard');
      return;
    }
    case 'auto': // Base Autonomy (docs/AUTOMATION.md 5, 8.1)
      return autoCmd(game, seat, c);
    case 'fund': // Add funds (5.3)
      return fundCmd(game, seat, c);
    case 'pref': // the automation settings (3.1)
      return prefCmd(game, seat, c);
    case 'gather': {
      const tgt = isId(c.target) ? entity(game, c.target) : null;
      for (const e of ownUnits(game, seat, c.ids)) if (isWorker(e) && gatherable(game, seat, tgt)) giveOrder(e, { k: 'gather', target: tgt.id, ph: 0 }, q);
      return;
    }
    case 'return':
      for (const e of ownUnits(game, seat, c.ids)) if (isWorker(e) && e.carry) giveOrder(e, { k: 'return' }, q);
      return;
    case 'repair': {
      const tgt = isId(c.target) ? entity(game, c.target) : null;
      for (const e of ownUnits(game, seat, c.ids)) if (canRepair(game, e, tgt)) giveOrder(e, { k: 'repair', target: tgt.id }, q);
      return;
    }
    case 'build': {
      const T = typeof c.type === 'string' && Object.hasOwn(TYPES, c.type) ? TYPES[c.type] : null;
      if (!T || T.kind !== 'building' || T.faction !== pl.faction) return;
      if (T.deep && game.tech !== 'deep') return err(game, seat, 'Deep Tier only');
      if (T.kitOnly) return; // the Sink Governor: only a campaign kit places it (no worker builds it either)
      if (T.deep && pl.roster && !pl.roster.includes(c.type)) return err(game, seat, NOT_ROSTER);
      if (!Number.isInteger(c.tx) || !Number.isInteger(c.ty)) return;
      const us = ownUnits(game, seat, c.ids).filter((e) => (TYPES[e.t].builds || []).includes(c.type));
      if (!us.length) return;
      if (!hasTech(game, seat, T.req)) return err(game, seat, `Requires ${T.req.map(reqName).join(', ')}`);
      if (!canPlace(game, seat, c.type, c.tx, c.ty)) return err(game, seat, 'Cannot build there');
      // one builder: the nearest of the given workers
      const cx = c.tx * TILE + (T.size[0] * TILE) / 2, cy = c.ty * TILE + (T.size[1] * TILE) / 2;
      let best = us[0];
      for (const e of us) if (dist2(e.x, e.y, cx, cy) < dist2(best.x, best.y, cx, cy)) best = e;
      giveOrder(best, { k: 'build', type: c.type, tx: c.tx, ty: c.ty, site: 0 }, q);
      return;
    }
    case 'train': {
      const T = TYPES[c.type];
      if (!T) return;
      const all = ownBuildings(game, seat, c.ids).filter((b) => b.done && TYPES[b.t].trains.includes(c.type));
      const bs = all.filter((b) => !b.salv);
      if (!bs.length) { if (all.length) err(game, seat, canTrain(game, seat, all[0], c.type).why); return; }
      let best = bs[0];
      for (const b of bs) if (b.queue.length < best.queue.length) best = b;
      const ok = canTrain(game, seat, best, c.type);
      if (!ok.ok) return err(game, seat, ok.why);
      pl.ore -= T.cost.ore; pl.flux -= T.cost.flux;
      pl.supply += T.supply;
      if (best.queue.length === 0) best.qprog = 0;
      best.queue.push(c.type);
      return;
    }
    case 'research': {
      const b = ownBuildings(game, seat, c.id)[0];
      const ok = canResearch(game, seat, b, c.up);
      if (!ok.ok) return err(game, seat, ok.why);
      const U = UPGRADES[c.up];
      pl.ore -= U.cost.ore; pl.flux -= U.cost.flux;
      pl.busy[c.up] = true;
      b.res = { up: c.up, prog: 0 };
      return;
    }
    case 'cancel': {
      const b = ownBuildings(game, seat, c.id)[0];
      if (!b) return;
      if (!b.done) {
        const T = TYPES[b.t];
        pl.ore += Math.floor((T.cost.ore * 3) / 4); pl.flux += Math.floor((T.cost.flux * 3) / 4);
        if (FACTIONS[pl.faction].build === 'morph') {
          const wt = FACTIONS[pl.faction].worker;
          if (spawnNear(game, wt, seat, b)) pl.supply += TYPES[wt].supply; // the returned worker takes its supply back
        }
        b.cancelled = true;
        kill(game, b, -1);
        return;
      }
      if (b.res) {
        const U = UPGRADES[b.res.up];
        pl.ore += U.cost.ore; pl.flux += U.cost.flux;
        pl.busy[b.res.up] = false;
        b.res = null;
        return;
      }
      if (b.queue.length) {
        const t = b.queue.pop();
        const T = TYPES[t];
        pl.ore += T.cost.ore; pl.flux += T.cost.flux; pl.supply -= T.supply; // the bank only, never base funds (5.3)
        if (b.queue.length === 0) { b.qprog = 0; if (isGov(b)) b.gov.tq = 0; else if (b.gov) govCancel(game, b); }
      }
      return;
    }
    case 'salvage': {
      // on: true starts, false stops, absent toggles; the client always sends it, so a repeated press online cannot
      // undo itself (two toggles in one turn would stop and restart)
      const b = ownBuildings(game, seat, c.id)[0];
      if (!b || !b.done) return;
      if (c.on !== undefined && c.on !== true && c.on !== false) return;
      if (c.on === (b.salv > 0)) return; // already as asked
      if (b.salv) { // stop
        b.salv = 0;
        game.events.push({ k: 'salvage', id: b.id, t: b.t, owner: seat, x: b.x, y: b.y, on: false });
        return;
      }
      const why = salvageBlock(game, seat, b);
      if (why) return err(game, seat, why);
      if (isGov(b)) govOff(game, b); // Autonomy switches off first (docs/AUTOMATION.md 5.5)
      else if (b.gov) govUntag(game, b); // a base's producer or tower you salvage is yours (5.4)
      refundWork(pl, b);
      b.salv = SALVAGE_TIME;
      game.events.push({ k: 'salvage', id: b.id, t: b.t, owner: seat, x: b.x, y: b.y, on: true });
      return;
    }
    case 'pulse': {
      const b = isId(c.id) ? entity(game, c.id) : null;
      const why = pulseBlock(game, seat, b);
      if (why) return err(game, seat, why);
      pl.ore -= PULSE.ore; pl.flux -= PULSE.flux;
      pl.pulseUntil = game.tick + PULSE.duration;
      pl.pulseReady = game.tick + PULSE.cooldown;
      pl.pulseHub = b.id; // the 'pulse' event comes with this tick's step (step clears the events commands push)
      return;
    }
    case 'rally': {
      const x = pt(game, c.x, W), y = pt(game, c.y, H);
      if (x === null || y === null) return;
      let tgt = isId(c.target) ? entity(game, c.target) : null;
      if (tgt && hiddenTo(game, tgt, seat)) tgt = null; // an enemy lying low is no rally target, as in smart (H1)
      for (const b of ownBuildings(game, seat, c.ids)) if (TYPES[b.t].trains.length) b.rally = { x, y, target: tgt ? tgt.id : 0 };
      if (game.govN && source === 'you') rallyByYou(game, seat, c); // your rally on a governed hub wins (5.4)
      return;
    }
    case 'surrender':
      pl.surrendered = true;
      for (const e of game.ents) if (!e.dead && e.owner === seat) kill(game, e, -1);
      return;
    default:
  }
}

// ---------------------------------------------------------------- Rift Pulse (docs/DESIGN.md 2.2.2)

const secsLeft = (ticks) => Math.max(1, Math.ceil(ticks / TPS));

/** Why `seat` cannot cast a Rift Pulse from structure b now, or '' when it can: an own finished main base (not being
 *  salvaged), the battle allows it (no `scenario.noPulse`), no pulse of the seat active or cooling down, and the ore. */
export function pulseBlock(game, seat, b) {
  const pl = Number.isInteger(seat) && seat >= 0 ? game.players[seat] : null;
  if (!pl || !pl.alive) return 'Cannot pulse';
  if (game.noPulse) return 'Rift Pulse is not available in this battle';
  if (!b || b.dead || b.owner !== seat || !b.queue || !TYPES[b.t].tags.includes('hub')) return 'Only your main base can pulse';
  if (!b.done) return 'Finish the main base first';
  if (b.salv) return `${FACTIONS[pl.faction].salvage} in progress`;
  if (game.tick < pl.pulseUntil) return `Rift Pulse active: ${secsLeft(pl.pulseUntil - game.tick)} s left`;
  if (game.tick < pl.pulseReady) return `Rift Pulse ready in ${secsLeft(pl.pulseReady - game.tick)} s`;
  if (pl.ore < PULSE.ore) return `Not enough ore (${PULSE.ore})`;
  if (pl.flux < PULSE.flux) return `Not enough flux (${PULSE.flux})`;
  return '';
}

/** Ticks the Rift Pulse reveal still shows for `seat`'s team (the longest of its players' pulses), 0 when none. */
export function pulseActiveFor(game, seat) {
  const me = Number.isInteger(seat) && seat >= 0 ? game.players[seat] : null;
  if (!me) return 0;
  let left = 0;
  for (const p of game.players) if (p.team === me.team && p.pulseUntil - game.tick > left) left = p.pulseUntil - game.tick;
  return left;
}

/**
 * The positions a Rift Pulse shows to `seat` (display only): every living unit and structure (under construction
 * too) of a player on another team, while a pulse of the seat's team is active. Written into `out` as a flat list
 * [x0, y0, x1, y1, ...] (sub-tile units, entity order) so the renderer can reuse one array; nothing else about the
 * entities (type, size, owner, kind) leaves here. Returns `out` (empty when no pulse is active).
 */
export function pulseDots(game, seat, out = []) {
  out.length = 0;
  if (!pulseActiveFor(game, seat)) return out;
  for (const e of game.ents) {
    if (e.dead || e.inside || e.owner < 0 || !enemies(game, seat, e.owner)) continue;
    if (e.veil && hiddenFrom(e, seat)) continue; // lying low (H1): the pulse does not reveal it either
    out.push(e.x, e.y);
  }
  return out;
}

// ---------------------------------------------------------------- salvage (docs/DESIGN.md 2.2)

/** Why `seat` cannot start salvaging structure b now, or '' when it can: it must be finished, and another of the
 *  seat's structures (finished or not) that is not being salvaged must remain, so salvage never ends a player. */
export function salvageBlock(game, seat, b) {
  if (!b || b.dead || b.owner !== seat || !b.queue || TYPES[b.t].kitOnly) return 'Cannot salvage that'; // never the Sink Governor
  if (b.tag === 'guard' || b.tag === 'target') return 'This battle needs it'; // a Chapter 2 goal's structure (goal.js)
  if (!b.done) return 'Finish or cancel the construction first';
  for (const e of game.ents) if (e !== b && !e.dead && e.owner === seat && e.queue && !e.salv) return '';
  return 'Cannot salvage your last structure';
}

/** what salvaging b gives back: half its cost (floor), nothing for a structure the seat did not pay for */
export function salvageRefund(b) {
  const T = TYPES[b.t];
  if (b.free) return { ore: 0, flux: 0, worker: false };
  return { ore: Math.floor((T.cost.ore * SALVAGE_PCT) / 100), flux: Math.floor((T.cost.flux * SALVAGE_PCT) / 100), worker: FACTIONS[T.faction].build === 'morph' };
}

/** full refund of everything queued and the research in progress (what 'cancel' gives, item by item) */
function refundWork(pl, b) {
  if (b.res) {
    const U = UPGRADES[b.res.up];
    pl.ore += U.cost.ore; pl.flux += U.cost.flux;
    pl.busy[b.res.up] = false;
    b.res = null;
  }
  while (b.queue.length) {
    const T = TYPES[b.queue.pop()];
    pl.ore += T.cost.ore; pl.flux += T.cost.flux; pl.supply -= T.supply;
  }
  b.qprog = 0;
}

/** the countdown of a salvaging structure; at 0 it is removed and refunds (never the seat's last structure) */
function updateSalvage(game, b) {
  if (--b.salv > 0) return;
  const pl = game.players[b.owner];
  let other = false;
  for (const e of game.ents) if (e !== b && !e.dead && e.owner === b.owner && e.queue) { other = true; break; }
  if (!other) {
    game.events.push({ k: 'salvage', id: b.id, t: b.t, owner: b.owner, x: b.x, y: b.y, on: false });
    err(game, b.owner, 'Cannot salvage your last structure');
    return;
  }
  const r = salvageRefund(b);
  pl.ore += r.ore; pl.flux += r.flux;
  if (r.worker) {
    // Thornkin: the Grub that grew into the structure comes back, as with a cancelled construction
    const wt = FACTIONS[pl.faction].worker;
    if (spawnNear(game, wt, b.owner, b)) pl.supply += TYPES[wt].supply;
  }
  game.events.push({ k: 'salvaged', id: b.id, t: b.t, owner: b.owner, x: b.x, y: b.y, ore: r.ore, flux: r.flux });
  b.cancelled = true; // removed by its owner: no death, not counted as lost
  kill(game, b, -1);
  // the supply cap drops now, not at the next recount: the player picks this tick, so a stale cap must not let them
  // queue over the real one
  if (TYPES[b.t].provides) {
    let cap = 0;
    for (const e of game.ents) if (!e.dead && e.owner === b.owner && e.done && TYPES[e.t].kind === 'building') cap += TYPES[e.t].provides;
    pl.supplyCap = Math.min(MAX_SUPPLY, cap);
  }
}

// System commands (seat -1 only; docs/CAMPAIGN.md 5.3). The server never relays them from clients.
const SPAWN_MAX = 24, GRANT_MAX = 5000;

function systemSpawn(game, c) {
  const pl = Number.isInteger(c.seat) ? game.players[c.seat] : null;
  if (!pl || !pl.alive) return;
  const T = typeof c.type === 'string' && Object.prototype.hasOwnProperty.call(TYPES, c.type) ? TYPES[c.type] : null;
  if (!T || T.kind !== 'unit' || T.faction !== pl.faction || (T.deep && game.tech !== 'deep') || T.trainable === false) return;
  if (!Number.isInteger(c.n) || !Number.isInteger(c.tx) || !Number.isInteger(c.ty)) return;
  const n = clamp(c.n, 1, SPAWN_MAX);
  const W = game.map.w, H = game.map.h;
  const tx = clamp(c.tx, 1, W - 2), ty = clamp(c.ty, 1, H - 2);
  let am = null;
  if (Array.isArray(c.amove) && Number.isInteger(c.amove[0]) && Number.isInteger(c.amove[1])) {
    am = { x: clamp(c.amove[0], 0, W - 1) * TILE + HALF, y: clamp(c.amove[1], 0, H - 1) * TILE + HALF, gid: ++game.gid };
  }
  const made = [];
  for (let k = 0; k < n; k++) {
    if (pl.supply + T.supply > MAX_SUPPLY) break;
    const x = tx * TILE + HALF + ((k % 6) - 3) * 200 + 100, y = ty * TILE + HALF + (Math.floor(k / 6) - 1) * 200;
    const u = placeUnit(game, T.id, c.seat, x, y);
    if (!u) break;
    pl.supply += T.supply;
    made.push(u);
  }
  if (am) for (const u of made) u.orders.push({ k: 'amove', x: am.x, y: am.y, gid: am.gid, n: made.length });
}

function systemGrant(game, c) {
  const pl = Number.isInteger(c.seat) ? game.players[c.seat] : null;
  if (!pl) return;
  if (Number.isInteger(c.ore)) pl.ore += clamp(c.ore, 0, GRANT_MAX);
  if (Number.isInteger(c.flux)) pl.flux += clamp(c.flux, 0, GRANT_MAX);
}

function err(game, seat, msg) {
  game.events.push({ k: 'err', owner: seat, msg });
}

const WORKER = new Set(Object.keys(TYPES).filter((t) => TYPES[t].tags.includes('worker')));
const isWorker = (e) => WORKER.has(e.t);
/** the grid a ground unit moves on: a worker's seat view (its own structures are walkable), the pather for the rest */
const nav = (game, e) => (WORKER.has(e.t) && e.owner >= 0 ? seatView(game.P, e.owner) : game.P);

function gatherable(game, seat, t) {
  if (!t) return false;
  if (t.t === 'ore') return t.amount > 0;
  return t.owner === seat && t.done && TYPES[t.t].tags.includes('extractor') && !!t.link;
}

function canRepair(game, e, t) {
  if (!t || t.owner !== e.owner || t === e) return false;
  if (FACTIONS[game.players[e.owner].faction].build !== 'stay' || !isWorker(e)) return false;
  const T = TYPES[t.t];
  if (T.kind === 'building') return t.done && t.hp < T.hp;
  return T.tags.includes('mech') && t.hp < T.hp;
}

function smart(game, seat, c, q) {
  const W = game.map.w, H = game.map.h;
  const x = pt(game, c.x, W), y = pt(game, c.y, H);
  let tgt = isId(c.target) ? entity(game, c.target) : null;
  // a unit lying low that the seat's team does not detect is no target (a modified client can send any id; H1): the
  // command is taken as one on the ground under it. Own and allied units lying low stay targets (hiddenTo).
  if (tgt && hiddenTo(game, tgt, seat)) tgt = null;
  // structures selected: set rally
  const bs = ownBuildings(game, seat, c.ids);
  if (bs.length && x !== null && y !== null) {
    for (const b of bs) if (TYPES[b.t].trains.length) b.rally = { x, y, target: tgt ? tgt.id : 0 };
    if (game.govN) rallyByYou(game, seat, c); // smart is the player's own command (the computer sends 'rally')
  }
  const us = ownUnits(game, seat, c.ids);
  if (!us.length) return;
  const hasPt = x !== null && y !== null;
  const gid = hasPt ? ++game.gid : 0; // only a command that can issue a move uses up a group id
  const n = us.length;
  for (const e of us) {
    const T = TYPES[e.t];
    if (tgt && tgt.owner >= 0 && enemies(game, seat, tgt.owner)) {
      if (T.weapon && orderHits(e, tgt)) giveOrder(e, { k: 'attack', target: tgt.id }, q);
      else if (hasPt) giveOrder(e, { k: 'move', x, y, gid, n }, q);
      continue;
    }
    if (tgt && isWorker(e)) {
      if (gatherable(game, seat, tgt)) { giveOrder(e, { k: 'gather', target: tgt.id, ph: 0 }, q); continue; }
      if (tgt.owner === seat && !tgt.done && FACTIONS[game.players[seat].faction].build === 'stay') {
        giveOrder(e, { k: 'build', type: tgt.t, tx: tgt.tx, ty: tgt.ty, site: tgt.id }, q);
        continue;
      }
      if (canRepair(game, e, tgt)) { giveOrder(e, { k: 'repair', target: tgt.id }, q); continue; }
      if (tgt.owner === seat && tgt.done && TYPES[tgt.t].tags.includes('drop') && e.carry) { giveOrder(e, { k: 'return' }, q); continue; }
    }
    if (hasPt) giveOrder(e, { k: 'move', x, y, gid, n }, q);
  }
}

// ---------------------------------------------------------------- combat helpers

function canHit(e, t) {
  const w = e.T.weapon;
  if (!w || !t || t.dead || t.owner < 0) return false;
  const T = TYPES[t.t];
  if (w.nobld && T.kind === 'building') return false; // the folded Heliostat's glint (M6 review)
  if (t.veil && hiddenFrom(t, e.owner)) return false; // lying low and not detected by e's team (H1, veil.js)
  return T.air ? w.air : w.ground;
}

/** an attack order on t is taken: e can hit t, or e's other form can (a deployed form packs first, a mobile one walks
 *  into the deployed reach and switches; 3.10) */
function orderHits(e, t) {
  return canHit(e, t) || (!!e.T.mode && formHits(e, t));
}

function damageFor(game, a, t, base) {
  const T = TYPES[t.t];
  const w = a.T.weapon;
  let dmg = base;
  const B = w.bonus;
  if (B) {
    // bonus damage by target (docs/ADVANCED.md 3.3): armored, light (tags), structure (any building)
    if (B.armored && T.tags.includes('armored')) dmg += B.armored;
    if (B.light && T.tags.includes('light')) dmg += B.light;
    if (B.structure && T.kind === 'building') dmg += B.structure;
  }
  if (a.owner >= 0) dmg += w.up * game.players[a.owner].up.w;
  return dmg;
}

/** flags (abilities.js): BLAST (Braced halves it, docs/ADVANCED.md 3.6), NO_ARMOR (Shatter Tone, brambles) */
function applyDamage(game, a, t, dmg, flags = 0) {
  if (t.dead) return;
  const T = TYPES[t.t];
  let armor = armorOf(game, t);
  if (flags) {
    if (flags & BLAST && t.braceUntil > game.tick) dmg = Math.floor(dmg / 2);
    if (flags & NO_ARMOR) armor = 0;
  }
  // Covered (docs/ADVANCED.md 4.3): a share of the hit goes to the covering Gloriole's shields (never its health),
  // before the target's own shields and armour; the Gloriole does not recharge while it covers
  if (t.coverUntil > game.tick) {
    const c = game.byId.get(t.coverBy);
    if (c && !c.dead && c.sh > 0) {
      const cut = Math.min(c.sh, Math.floor((dmg * COVER_PCT) / 100));
      if (cut > 0) {
        c.sh -= cut; c.lastHit = game.tick; dmg -= cut;
        // the client's facet glint (at most one per covered unit every 8 ticks; events are not state)
        if ((game.tick + t.id) % 8 === 0 || dmg <= 0) game.events.push({ k: 'cover', id: t.id, by: c.id, owner: c.owner, x: t.x, y: t.y, tx: c.x, ty: c.y });
      }
    }
  }
  if (t.sh > 0) {
    const ab = Math.min(t.sh, dmg);
    t.sh -= ab;
    dmg -= ab;
    if (dmg > 0) t.hp -= Math.max(1, dmg - armor);
  } else {
    t.hp -= Math.max(1, dmg - armor);
  }
  t.lastHit = game.tick;
  const pl = game.players[t.owner];
  if (pl && game.tick - pl.attackedAt > sec(4)) {
    pl.attackedAt = game.tick;
    game.events.push({ k: 'attacked', id: t.id, owner: t.owner, x: t.x, y: t.y });
  }
  if (t.hp <= 0) kill(game, t, a.owner);
}

function fire(game, e, t) {
  const w = e.T.weapon;
  e.cd = w.cd;
  if (e.stillSince) veilAct(game, e); // firing reveals a unit lying low (H1)
  if (w.nova) { ring(game, e, t, w); return; } // the Carillon's Ring (docs/ADVANCED.md 3.3)
  if (w.land) { lob(game, e, t, w); return; } // a delayed hit: the Breaker's shell, the Sower's pod (3.7)
  const dmg = damageFor(game, e, t, w.dmg);
  game.events.push({ k: 'shot', fx: w.fx, id: e.id, owner: e.owner, x: e.x, y: e.y, tx: t.x, ty: t.y, tid: t.id, air: !!TYPES[t.t].air, splash: w.splash });
  const tx = t.x, ty = t.y, tAir = !!TYPES[t.t].air;
  // blast damage (docs/ADVANCED.md 3.6): a splash weapon reaching 2 tiles or more, to its target and the splash
  const blast = w.splash && w.range >= tiles(2) ? BLAST : 0;
  if (w.drain) { drainHit(game, e, t, dmg, w.drain); return; } // the Rootmaw (no splash, no siege, no on-hit status)
  applyDamage(game, e, t, dmg, blast);
  if (w.siege && !t.dead && !t.orders) shake(game, t); // a siege weapon's hit on a structure: Shaken (3.6)
  // on-hit status (the Burrback's Burrs, 3.3): units only, the air figure against flyers; strongest wins (3.6)
  if (w.onHit && !t.dead && t.orders) applySlow(game, t, tAir ? w.onHit.airPct : w.onHit.pct, game.tick + w.onHit.dur);
  if (w.splash) {
    const r = w.splash;
    forNear(game, tx, ty, r + tiles(1), (o) => {
      if (o === t || o.dead || o.owner < 0 || !enemies(game, e.owner, o.owner)) return;
      if (!!TYPES[o.t].air !== tAir) return;
      if (edgeDist(o, tx, ty) > r) return;
      applyDamage(game, e, o, Math.floor(damageFor(game, e, o, w.dmg) / 2), blast);
    });
  }
}

/** a draining hit (docs/ADVANCED.md 3.3, the Rootmaw's Drain): the shooter heals pct % of the health damage dealt
 *  (shield damage gives nothing), never above its maximum; Seared stops it (3.6) */
function drainHit(game, e, t, dmg, pct) {
  const hp0 = t.hp;
  applyDamage(game, e, t, dmg, 0);
  const n = Math.floor(((hp0 - Math.max(0, t.hp)) * pct) / 100);
  if (n > 0 && !e.dead && !(e.searUntil > game.tick) && e.hp < e.T.hp) e.hp = Math.min(e.T.hp, e.hp + n);
}

/**
 * A nova shot (docs/ADVANCED.md 3.3, the Carillon's Ring): every enemy ground unit whose edge is within w.nova of the
 * shooter's edge is struck, collected and then damaged in id order: full damage within w.novaFull, half beyond. It is
 * blast damage (Braced halves it, 3.6); workers take half and no light bonus. A structure the shooter aimed at takes
 * the shot's damage as well (it is not a unit, so the ring alone would never reach it).
 */
function ring(game, e, t, w) {
  game.events.push({ k: 'shot', fx: w.fx, id: e.id, owner: e.owner, x: e.x, y: e.y, tx: t.x, ty: t.y, tid: t.id, air: false, splash: 0, nova: w.nova });
  const vs = [];
  forNear(game, e.x, e.y, w.nova + tiles(1), (o) => {
    if (o.dead || !o.orders || o.inside || o.owner < 0 || TYPES[o.t].air || !enemies(game, e.owner, o.owner)) return;
    if (gap(e, o) <= w.nova) vs.push(o);
  });
  vs.sort((a, b) => a.id - b.id);
  for (const o of vs) {
    let dmg = damageFor(game, e, o, w.dmg);
    if (WORKER.has(o.t)) dmg = Math.floor((dmg - (w.bonus && w.bonus.light && TYPES[o.t].tags.includes('light') ? w.bonus.light : 0)) / 2);
    if (gap(e, o) > w.novaFull) dmg = Math.floor(dmg / 2);
    applyDamage(game, e, o, dmg, BLAST);
  }
  if (!t.orders && !t.dead) applyDamage(game, e, t, damageFor(game, e, t, w.dmg));
}

// ---------------------------------------------------------------- delayed hits and zones (docs/ADVANCED.md 3.7, 3.9)

/** Shaken (3.6): structure b cannot be repaired for SHAKE_TIME */
function shake(game, b) {
  const until = game.tick + SHAKE_TIME;
  if (until > b.shakeUntil) b.shakeUntil = until;
}

/**
 * A delayed point hit (3.7): weapon w of e fires at t's position now and lands w.land ticks later at that point, where
 * it hits whatever enemy ground unit or structure is inside then (a unit that walked out escapes; structures cannot).
 * The hit carries the firing type and its owner's weapon level now (damage is worked out per victim when it lands,
 * from those, so a shooter that died meanwhile still deals it and gets the credit); its full and outer radius; the
 * zone it plants. t0: the tick it was fired (its marker's age, which the computer's dodging reads).
 */
function lob(game, e, t, w) {
  const at = game.tick + w.land;
  const h = { id: ++game.hitN, t0: game.tick, at, owner: e.owner, type: e.t, upw: e.owner >= 0 ? game.players[e.owner].up.w : 0,
    x: t.x, y: t.y, r: w.splash || tiles(0.4), full: Math.min(w.splash || tiles(0.4), tiles(0.4)), zone: w.zone || null, sx: e.x, sy: e.y, ab: null };
  game.hits.push(h);
  game.events.push({ k: 'shot', fx: w.fx, id: e.id, owner: e.owner, x: e.x, y: e.y, tx: t.x, ty: t.y, tid: t.id, air: false, splash: h.r, land: w.land, hid: h.id });
}

/** damage of a landed hit h (or a zone, w = null) to victim o: the weapon's damage, bonus and the owner's weapon level
 *  at fire time; workers take half and no light bonus (3.6) */
function hitDamage(W, upw, o) {
  const T = TYPES[o.t];
  const worker = WORKER.has(o.t);
  let d = W.dmg;
  const B = W.bonus;
  if (B) {
    if (B.armored && T.tags.includes('armored')) d += B.armored;
    if (B.light && !worker && T.tags.includes('light')) d += B.light;
    if (B.structure && T.kind === 'building') d += B.structure;
  }
  d += W.up * upw;
  return worker ? Math.floor(d / 2) : d;
}

/** the enemy ground units and structures of `owner` whose edge lies within r of (x, y), in id order */
function groundVictims(game, owner, x, y, r) {
  const vs = [];
  forNear(game, x, y, r + tiles(1), (o) => {
    if (o.dead || o.owner < 0 || o.inside || !enemies(game, owner, o.owner)) return;
    const T = TYPES[o.t];
    if (T.air || T.kind === 'resource' || edgeDist(o, x, y) > r) return;
    vs.push(o);
  });
  return vs.sort((a, b) => a.id - b.id);
}

/** land the delayed hits that are due (in insertion order; damage per victim now, credit to the owner) */
function landHits(game) {
  const now = game.tick;
  let left = 0;
  for (const h of game.hits) {
    if (h.at > now) { game.hits[left++] = h; continue; }
    const by = { owner: h.owner };
    if (h.ab) { landPower(game, h, by); continue; }
    const W = TYPES[h.type].weapon;
    for (const o of groundVictims(game, h.owner, h.x, h.y, h.r)) {
      let dmg = hitDamage(W, h.upw, o);
      if (edgeDist(o, h.x, h.y) > h.full) dmg = Math.floor(dmg / 2);
      applyDamage(game, by, o, dmg, BLAST);
      if (W.siege && !o.orders && !o.dead) shake(game, o);
    }
    game.events.push({ k: 'land', owner: h.owner, x: h.x, y: h.y, r: h.r, fx: W.fx, hid: h.id });
    if (h.zone) plant(game, h.owner, h.zone, h.x, h.y);
  }
  game.hits.length = left;
}

/** a delayed hit an ability called (h.ab; Deep Tier M7, the Dockbarge's Broadside): its effect's damage, full in the
 *  whole ring, to the enemy ground units (armour applies, workers take half) and structures inside; blast (3.6) */
function landPower(game, h, by) {
  const ef = ABILITIES[h.ab].effect;
  for (const o of groundVictims(game, h.owner, h.x, h.y, h.r)) {
    const dmg = !o.orders ? ef.sdmg : WORKER.has(o.t) ? Math.floor(ef.dmg / 2) : ef.dmg;
    applyDamage(game, by, o, dmg, BLAST);
  }
  game.events.push({ k: 'land', owner: h.owner, x: h.x, y: h.y, r: h.r, fx: h.ab, hid: h.id });
}

/** the life of zone kind k for a seat: ZONES' own, changed by the seat's research ({ zone, set }, Deep Roots) */
export function zoneLife(game, seat, k) {
  let life = ZONES[k].life;
  const pl = seat >= 0 ? game.players[seat] : null;
  if (pl) for (const U of Object.values(UPGRADES)) if (U.effect && U.effect.zone === k && U.effect.set && U.effect.set.life && (pl.up[U.key] || 0) >= U.level) life = U.effect.set.life;
  return life;
}

/** a new zone of kind k (3.9); over ZONE_CAP for its owner, that owner's oldest zone ends */
function plant(game, owner, k, x, y) {
  const Z = ZONES[k];
  let mine = 0, oldest = -1;
  for (let i = 0; i < game.zones.length; i++) if (game.zones[i].owner === owner) { if (oldest < 0) oldest = i; mine++; }
  if (mine >= ZONE_CAP) game.zones.splice(oldest, 1);
  game.zones.push({ id: ++game.zoneN, owner, kind: k, x, y, r: Z.r, t0: game.tick, until: game.tick + zoneLife(game, owner, k), next: game.tick + Z.every });
}

/**
 * Zones (3.9), in creation order: every `every` ticks each hits the enemy ground units and structures inside it
 * (collected, then applied in id order, so neither the spatial hash nor another zone changes who is hit or for how
 * much: overlapping zones add up, their slows do not, strongest wins), and slows the units; an ended zone is removed.
 */
function zoneStep(game) {
  const now = game.tick;
  let left = 0;
  for (const z of game.zones) {
    if (now >= z.until) continue;
    game.zones[left++] = z;
    if (now < z.next) continue;
    const Z = ZONES[z.kind];
    z.next = now + Z.every;
    const by = { owner: z.owner };
    const flags = BLAST | (Z.armor ? 0 : NO_ARMOR);
    for (const o of groundVictims(game, z.owner, z.x, z.y, z.r)) {
      if (o.orders) {
        const dmg = WORKER.has(o.t) ? Math.floor(Z.dmg / 2) : Z.dmg;
        applyDamage(game, by, o, Math.max(1, dmg), flags);
        if (Z.slow && !o.dead) applySlow(game, o, Z.slow, now + Z.every + TPS);
      } else {
        applyDamage(game, by, o, Z.sdmg, flags);
        if (Z.shake && !o.dead) shake(game, o);
      }
    }
  }
  game.zones.length = left;
}

function kill(game, e, by) {
  if (e.dead) return;
  e.dead = true;
  e.hp = 0;
  const T = TYPES[e.t];
  if (T.kind === 'resource') {
    setRect(game.P, e.tx, e.ty, T.size[0], T.size[1], false);
    game.events.push({ k: 'depleted', id: e.id, x: e.x, y: e.y });
    return;
  }
  const pl = game.players[e.owner];
  if (by >= 0 && by !== e.owner) game.players[by].stats.kills++;
  if (e.gov && typeof e.gov === 'object') govLost(game, e); // a governed base is released at once (docs/AUTOMATION.md 5.5)
  else if (game.govN && T.kind === 'building' && T.tags && T.tags.includes('hub')) govHubDone(game); // its nodes go to the next base (5.1)
  if (T.kind === 'building') {
    if (!T.tags.includes('extractor')) setRect(game.P, e.tx, e.ty, T.size[0], T.size[1], false, e.owner);
    else {
      const v = entity(game, e.link);
      if (v) v.link = 0;
    }
    if (e.done) pl.have[e.t] = Math.max(0, (pl.have[e.t] || 1) - 1);
    if (!e.cancelled) pl.stats.structuresLost++;
    // refund queued units' supply (resources are lost)
    if (e.queue) for (const q of e.queue) pl.supply -= TYPES[q].supply;
    if (e.res) pl.busy[e.res.up] = false;
  } else {
    pl.supply -= T.supply;
    if (!e.consumed) pl.stats.unitsLost++;
  }
  if (!e.consumed && !e.cancelled) game.events.push({ k: 'death', id: e.id, t: e.t, owner: e.owner, x: e.x, y: e.y, building: T.kind === 'building' });
}

// ---------------------------------------------------------------- spatial hash

function buildHash(game) {
  const cw = Math.ceil((game.map.w * TILE) / CELL), ch = Math.ceil((game.map.h * TILE) / CELL);
  // cells: every owned entity; sep: scratch cells for separate()
  if (!game.hash || game.hash.cw !== cw) game.hash = { cw, ch, cells: Array.from({ length: cw * ch }, () => []), sep: Array.from({ length: cw * ch }, () => []) };
  const H = game.hash;
  for (const c of H.cells) if (c.length) c.length = 0;
  for (const e of game.ents) {
    if (e.dead || e.owner < 0 || e.inside) continue;
    const cx = clamp(Math.floor(e.x / CELL), 0, cw - 1), cy = clamp(Math.floor(e.y / CELL), 0, ch - 1);
    H.cells[cy * cw + cx].push(e);
  }
}

function forNear(game, x, y, r, fn) {
  const H = game.hash;
  const x0 = clamp(Math.floor((x - r - 2 * TILE) / CELL), 0, H.cw - 1), x1 = clamp(Math.floor((x + r + 2 * TILE) / CELL), 0, H.cw - 1);
  const y0 = clamp(Math.floor((y - r - 2 * TILE) / CELL), 0, H.ch - 1), y1 = clamp(Math.floor((y + r + 2 * TILE) / CELL), 0, H.ch - 1);
  for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) for (const e of H.cells[cy * H.cw + cx]) fn(e);
}

/** best enemy target for e within radius r (edge distance); prefers armed units */
function acquire(game, e, r) {
  if (game.prof) game.prof.acquire++;
  let best = null, bs = INF;
  const minR = e.T.weapon.min; // a target inside the weapon's minimum range is no target (docs/ADVANCED.md 3.3)
  forNear(game, e.x, e.y, r, (o) => {
    if (o.dead || !enemies(game, e.owner, o.owner) || !canHit(e, o)) return;
    const d = gap(e, o);
    if (d > r || d < minR) return;
    const T = TYPES[o.t];
    let s = d;
    if (!T.weapon || T.tags.includes('worker')) s += tiles(3);
    if (T.kind === 'building' && !T.weapon) s += tiles(6);
    if ((s < bs || (s === bs && o.id < best.id)) && !outOfReach(game, e, o)) { bs = s; best = o; }
  });
  return best;
}

/**
 * true when ground unit e can never get its weapon onto t: t stands where e cannot walk (a worker inside its own
 * structure, docs/DESIGN.md 2.6) deeper than e's range reaches from the nearest tile e can stand on. Such a target is
 * no target for e (acquire skips it, attack-move and idle drop it), so e hits the structure or something else instead.
 */
function outOfReach(game, e, t) {
  const A = TYPES[e.t], T = TYPES[t.t];
  if (A.kind !== 'unit' || A.air || T.kind !== 'unit' || T.air) return false;
  const P = nav(game, e);
  const ttx = Math.floor(t.x / TILE), tty = Math.floor(t.y / TILE);
  const range = e.T.weapon.range;
  if (walkTile(P, ttx, tty) || gap(e, t) <= range) return false;
  const n = nearestWalkable(P, ttx, tty, 8);
  if (!n) return true;
  // e can press up to the edge of tile n (chase steps straight at a target it cannot walk to); keep a small margin
  const cx = clamp(t.x, n[0] * TILE, n[0] * TILE + TILE - 1), cy = clamp(t.y, n[1] * TILE, n[1] * TILE + TILE - 1);
  return isqrt(dist2(t.x, t.y, cx, cy)) - T.radius - A.radius + tiles(0.1) > range;
}

/** the structure of t's owner that t stands inside, if any */
function shelterOf(game, t) {
  const ttx = Math.floor(t.x / TILE), tty = Math.floor(t.y / TILE);
  let best = null;
  forNear(game, t.x, t.y, tiles(3), (b) => {
    if (b.dead || b.owner !== t.owner || !TYPES[b.t].size || TYPES[b.t].kind !== 'building') return;
    const [w, h] = TYPES[b.t].size;
    if (ttx < b.tx || tty < b.ty || ttx >= b.tx + w || tty >= b.ty + h) return;
    if (!best || b.id < best.id) best = b;
  });
  return best;
}

export function makeApi(game) {
  return {
    canPlace: (seat, type, tx, ty) => canPlace(game, seat, type, tx, ty),
    findPlacement: (seat, type, cx, cy, maxR, pad) => findPlacement(game, seat, type, cx, cy, maxR, pad),
    canTrain: (seat, b, type) => canTrain(game, seat, b, type),
    canResearch: (seat, b, up) => canResearch(game, seat, b, up),
    researchBlock: (seat, up) => researchBlock(game, seat, up),
    trainBlock: (seat, type) => trainBlock(game, seat, type),
    castBlock: (seat, e, ab, x, y) => castBlock(game, seat, e, ab, x, y),
    salvageBlock: (seat, b) => salvageBlock(game, seat, b),
    pulseBlock: (seat, b) => pulseBlock(game, seat, b),
    entity: (id) => entity(game, id),
    walkable: (tx, ty) => walkTile(game.P, tx, ty),
  };
}

// ---------------------------------------------------------------- tick

/**
 * Profiling for scripts/stress.mjs (docs/ADVANCED.md 10.3), off unless the script sets it: step() calls
 * game.onPhase(name) at its phase boundaries, and game.prof = { acquire, steer } counts target searches and steering
 * calls (moveTo). Neither is game state: nothing reads them back, and they are never hashed.
 */
export const PHASE_HOOK = true;

export function step(game) {
  if (game.over) return;
  const ph = game.onPhase;
  if (ph) ph('ai');
  game.events = [];
  // a Rift Pulse cast by a command before this step: its event rides in this tick's events, which clients collect
  for (const pl of game.players) {
    if (!pl.pulseReady || pl.pulseReady - PULSE.cooldown !== game.tick) continue;
    const hub = game.byId.get(pl.pulseHub);
    game.events.push({ k: 'pulse', owner: pl.seat, x: hub ? hub.x : pl.startX, y: hub ? hub.y : pl.startY });
  }
  game.P.budget = game.P.fieldBudget;
  game.P.now = game.tick;
  buildHash(game);
  // 1. computer players
  for (const pl of game.players) {
    if (!pl.ai || !pl.alive) continue;
    const period = (pl.ai.lv && pl.ai.lv.period) || AI_PERIOD[pl.ai.level] || 10;
    if ((game.tick + pl.seat * 3) % period === 0) {
      aiThink(game, pl.seat, pl.ai, (cmd) => applyCommand(game, pl.seat, cmd, 'ai'));
    }
  }
  // 1a. a Chapter 2 battle's scripted system commands (goal.js, docs/CHAPTER2.md 11.3 E8): never in another game
  if (game.script) runScript(game, (c) => applyCommand(game, -1, c, 'ai'));
  // 1b. automatic workers (a campaign seat kit's autoWorkers, CAMPAIGN.md 4.18)
  for (const pl of game.players) if (pl.autoW && pl.alive && (game.tick + pl.seat * 7) % AUTO_EVERY === 0) autoWorkers(game, pl);
  // 1c. governors (Base Autonomy, docs/AUTOMATION.md 8.3): only in a game where some hub has Autonomy on
  if (game.govN) { if (ph) ph('gov'); runGovernors(game); }
  for (const e of game.ents) { e.px = e.x; e.py = e.y; }
  // 2-3. structures
  if (ph) ph('structures');
  for (const e of game.ents) if (!e.dead && e.queue) updateBuilding(game, e);
  // regen/shields
  if (ph) ph('regen');
  for (const e of game.ents) if (!e.dead && e.owner >= 0) regen(game, e);
  // 4. units: first the delayed hits that land now and the zones (docs/ADVANCED.md 3.7, 3.9; never in Classic)
  if (ph) ph('units');
  if (game.hits.length) landHits(game);
  if (game.zones.length) zoneStep(game);
  const n = game.ents.length;
  for (let i = 0; i < n; i++) {
    const e = game.ents[i];
    if (!e.dead && e.orders) updateUnit(game, e);
  }
  // 5. separation
  if (ph) ph('separation');
  separate(game);
  if (ph) ph('rest');
  if (game.govN) clampAll(game); // base funds never above the bank between two steps (docs/AUTOMATION.md 5.3)
  // 6. cleanup
  if (game.ents.some((e) => e.dead)) {
    game.ents = game.ents.filter((e) => {
      if (e.dead) game.byId.delete(e.id);
      return !e.dead;
    });
  }
  game.tick++;
  if (game.tick % 20 === 0) { recount(game); checkVictory(game); sweepRoutes(game); }
  if (ph) ph('end');
}

const AUTO_EVERY = 10; // ticks between two looks at the main base
const AUTO_ROOM = 3; // supply the automatic workers always leave free for the army (three Riflemen)

/**
 * Automatic workers: the main base (the finished hub nearest the start, not being salvaged) trains one worker at a
 * time while the seat has fewer than pl.autoW workers, trained and queued, the order is legal (ore, supply) and at
 * least AUTO_ROOM supply stays free after it, so the automatic workers never take the supply the player's army needs
 * (they resume when the player builds supply). It goes through applyCommand like any order. New workers mine
 * (rallyUnit).
 */
function autoWorkers(game, pl) {
  const wt = FACTIONS[pl.faction].worker;
  let n = 0, hub = null, bd = INF;
  for (const e of game.ents) {
    if (e.dead || e.owner !== pl.seat) continue;
    // Base Autonomy (docs/AUTOMATION.md 7.2): workers of a base and hubs with Autonomy are not the automatic workers'
    // business (no-ops in a game without tags: every recorded campaign battle)
    if (e.t === wt) { if (!e.gov) n++; continue; }
    if (!e.queue || e.gov) continue;
    for (const q of e.queue) if (q === wt) n++;
    if (e.done && !e.salv && TYPES[e.t].tags.includes('hub')) {
      const d = dist2(e.x, e.y, pl.startX, pl.startY);
      if (d < bd) { bd = d; hub = e; }
    }
  }
  if (!hub || n >= pl.autoW || hub.queue.length || pl.supply + TYPES[wt].supply + AUTO_ROOM > pl.supplyCap) return;
  if (!canTrain(game, pl.seat, hub, wt).ok) return;
  applyCommand(game, pl.seat, { t: 'train', ids: [hub.id], type: wt }, 'auto');
}

function recount(game) {
  for (const pl of game.players) { pl.supply = 0; pl.supplyCap = 0; }
  for (const e of game.ents) {
    if (e.dead || e.owner < 0) continue;
    const T = TYPES[e.t];
    const pl = game.players[e.owner];
    if (T.kind === 'unit') pl.supply += T.supply;
    else if (T.kind === 'building') {
      if (e.done) pl.supplyCap += T.provides;
      for (const q of e.queue) pl.supply += TYPES[q].supply;
    }
  }
  for (const pl of game.players) pl.supplyCap = Math.min(MAX_SUPPLY, pl.supplyCap);
}

function checkVictory(game) {
  const hasB = new Array(game.players.length).fill(false);
  for (const e of game.ents) if (!e.dead && e.owner >= 0 && TYPES[e.t].kind === 'building') hasB[e.owner] = true;
  for (const pl of game.players) {
    if (pl.alive && !hasB[pl.seat]) {
      pl.alive = false;
      game.events.push({ k: 'defeat', owner: pl.seat });
      for (const e of game.ents) if (!e.dead && e.owner === pl.seat) kill(game, e, -1);
    }
  }
  const teams = new Set(game.players.filter((p) => p.alive).map((p) => p.team));
  if (teams.size <= 1) {
    game.over = true;
    game.winner = teams.size === 1 ? [...teams][0] : -1;
    game.events.push({ k: 'over', winner: game.winner });
    return;
  }
  if (game.goal) checkGoal(game); // a Chapter 2 battle's goal (goal.js): destroy, survive, and the guard loss rule
}

function regen(game, e) {
  const T = e.T;
  // Seared (docs/ADVANCED.md 3.6): no natural regeneration, Mend or shield recharge; read last, so it costs nothing
  // while nothing would heal
  if (T.regen && e.hp < T.hp && (game.tick + e.id) % TPS === 0 && (e.done || T.kind === 'unit') && !(e.searUntil > game.tick)) e.hp = Math.min(T.hp, e.hp + T.regen);
  if (T.shields && e.sh < T.shields && e.done && game.tick - e.lastHit >= (T.shieldDelay || SHIELD_DELAY) && (game.tick + e.id) % SHIELD_EVERY === 0 && !(e.searUntil > game.tick)) {
    e.sh = Math.min(T.shields, e.sh + (T.kind === 'building' ? 2 : 1));
  }
  // Mend (an aura's +n hp per second, halved on a Rotted unit) and energy (3.4)
  if (e.mendUntil > game.tick && e.hp < T.hp && (game.tick + e.id) % TPS === 0 && !(e.searUntil > game.tick)) {
    e.hp = Math.min(T.hp, e.hp + (e.rotUntil > game.tick ? Math.floor(e.mendAmt / 2) : e.mendAmt));
  }
  const En = T.energy;
  if (En && e.en < En.max && (game.tick + e.id) % En.every === 0) e.en++;
}

function onBuilt(game, b, initial) {
  const pl = game.players[b.owner];
  const T = TYPES[b.t];
  b.done = true;
  b.prog = T.time;
  b.hp = Math.max(b.hp, 1);
  if (T.shields) b.sh = T.shields;
  pl.have[b.t] = (pl.have[b.t] || 0) + 1;
  if (initial) b.hp = T.hp;
  // a structure a base placed is tagged (a quiet line on screen); a main building you set to Upkeep as a site is yours
  else game.events.push(b.gov && typeof b.gov === 'number' ? { k: 'built', id: b.id, t: b.t, owner: b.owner, x: b.x, y: b.y, gov: b.gov } : { k: 'built', id: b.id, t: b.t, owner: b.owner, x: b.x, y: b.y });
  if (game.govN && !initial && T.tags.includes('hub')) govHubDone(game);
  pl.supplyCap = Math.min(MAX_SUPPLY, pl.supplyCap + T.provides);
}

function updateBuilding(game, b) {
  const T = TYPES[b.t];
  const pl = game.players[b.owner];
  if (!b.done) {
    const style = FACTIONS[T.faction].build;
    if (style === 'stay') return; // progressed by the builder
    advanceConstruction(game, b);
    return;
  }
  if (T.weapon) towerFire(game, b);
  if (b.salv) { updateSalvage(game, b); return; } // nothing queued or researched while salvaging
  if (b.res) {
    b.res.prog++;
    if (b.res.prog >= UPGRADES[b.res.up].time) {
      const U = UPGRADES[b.res.up];
      pl.up[U.key] = Math.max(pl.up[U.key] || 0, U.level);
      pl.busy[b.res.up] = false;
      game.events.push({ k: 'research', owner: b.owner, up: b.res.up, x: b.x, y: b.y, ...(b.res.gov ? { gov: b.res.gov } : {}) });
      b.res = null;
      if (U.effect) refreshTypes(game, b.owner); // the seat's units take the research's changes now
    }
  }
  if (b.queue.length) {
    const ut = b.queue[0];
    b.qprog++;
    if (b.qprog >= TYPES[ut].time) {
      const u = spawnNear(game, ut, b.owner, b);
      if (u) {
        b.queue.shift();
        b.qprog = 0;
        pl.stats.unitsBuilt++;
        // a worker a base's governor queued belongs to the base and goes to its ore (docs/AUTOMATION.md 5.4)
        if (b.gov && b.gov.tq) {
          game.events.push({ k: 'trained', id: u.id, t: ut, owner: b.owner, x: u.x, y: u.y, gov: b.id });
          if (!govSpawned(game, b, u)) rallyUnit(game, b, u);
        } else if (typeof b.gov === 'number' && b.gov && govUnit(game, b, u)) {
          // the garrison unit a Defend base queued at its producer: it joins the base and guards the hub (5.2)
          game.events.push({ k: 'trained', id: u.id, t: ut, owner: b.owner, x: u.x, y: u.y, gov: b.gov });
        } else {
          game.events.push({ k: 'trained', id: u.id, t: ut, owner: b.owner, x: u.x, y: u.y });
          rallyUnit(game, b, u);
        }
      } else b.qprog--; // blocked exit: wait
    }
  }
}

function advanceConstruction(game, b) {
  const T = TYPES[b.t];
  const gainNow = Math.floor((T.hp * 9 * (b.prog + 1)) / (10 * T.time)) - Math.floor((T.hp * 9 * b.prog) / (10 * T.time));
  b.prog++;
  b.hp = Math.min(T.hp, b.hp + gainNow);
  if (b.prog >= T.time) onBuilt(game, b, false);
}

function towerFire(game, b) {
  if (b.cd > 0) b.cd--; // same cadence as units: decrement, then fire on the tick it reaches 0
  if (b.cd > 0) return;
  const w = b.T.weapon;
  let t = entity(game, b.target);
  if (!t || !enemies(game, b.owner, t.owner) || (t.veil && hiddenFrom(t, b.owner)) || edgeDist(t, b.x, b.y) - (TYPES[b.t].size[0] * TILE) / 2 > w.range) {
    t = null;
    if ((game.tick + b.id) % ACQUIRE_EVERY === 0) {
      let best = null, bs = INF;
      forNear(game, b.x, b.y, w.range + tiles(2), (o) => {
        if (o.dead || !enemies(game, b.owner, o.owner) || !canHitW(w, o) || (o.veil && hiddenFrom(o, b.owner))) return;
        const d = edgeDist(o, b.x, b.y) - (TYPES[b.t].size[0] * TILE) / 2;
        if (d > w.range) return;
        const s = d + (TYPES[o.t].kind === 'building' ? tiles(8) : 0);
        if (s < bs) { bs = s; best = o; }
      });
      t = best;
      b.target = t ? t.id : 0;
    }
  }
  if (t) {
    b.cd = w.cd;
    const fake = b; // structure acts as attacker
    const dmg = damageFor(game, fake, t, w.dmg);
    game.events.push({ k: 'shot', fx: w.fx, id: b.id, owner: b.owner, x: b.x, y: b.y, tx: t.x, ty: t.y, tid: t.id, air: !!TYPES[t.t].air, splash: 0 });
    applyDamage(game, b, t, dmg);
  }
}
const canHitW = (w, o) => (TYPES[o.t].air ? w.air : w.ground);

/** spawn a unit on a free tile around structure b (nearest its rally point) */
function spawnNear(game, t, owner, b) {
  const T = TYPES[b.t];
  const [w, h] = T.size;
  const P = game.P;
  const tx0 = b.tx - 1, ty0 = b.ty - 1, tx1 = b.tx + w, ty1 = b.ty + h;
  const gx = b.rally ? b.rally.x : (game.map.w * TILE) / 2, gy = b.rally ? b.rally.y : (game.map.h * TILE) / 2;
  const air = TYPES[t].air;
  let best = null, bd = INF;
  for (let ring = 0; ring < 3; ring++) {
    for (let y = ty0 - ring; y <= ty1 + ring; y++)
      for (let x = tx0 - ring; x <= tx1 + ring; x++) {
        if (x !== tx0 - ring && x !== tx1 + ring && y !== ty0 - ring && y !== ty1 + ring) continue;
        if (!air && !walkTile(P, x, y)) continue;
        if (air && (x < 1 || y < 1 || x >= P.w - 1 || y >= P.h - 1)) continue;
        const cx = x * TILE + HALF, cy = y * TILE + HALF;
        const d = dist2(cx, cy, gx, gy);
        if (d < bd) { bd = d; best = [cx, cy]; }
      }
    if (best) break;
  }
  if (!best) return null;
  return spawnUnit(game, t, owner, best[0], best[1]);
}

function rallyUnit(game, b, u) {
  const r = b.rally;
  if (isWorker(u)) {
    const tgt = r && r.target ? entity(game, r.target) : null;
    if (tgt && gatherable(game, u.owner, tgt)) { u.orders.push({ k: 'gather', target: tgt.id, ph: 0 }); return; }
    // with automatic workers (autoW) a new worker mines even when the rally point is a spot on the ground
    if (!r || game.players[u.owner].autoW) { autoGather(game, u); if (!r || u.orders.length) return; }
  }
  if (r) {
    let tgt = r.target ? entity(game, r.target) : null;
    if (tgt && hiddenTo(game, tgt, u.owner)) tgt = null; // an enemy that lay low since the rally was set: the spot (H1)
    const x = tgt ? tgt.x : r.x, y = tgt ? tgt.y : r.y;
    u.orders.push({ k: TYPES[u.t].weapon && !isWorker(u) ? 'amove' : 'move', x, y, gid: ++game.gid, n: 1 });
  }
}

function autoGather(game, w) {
  const node = nearestOre(game, w.x, w.y, tiles(12), 0);
  if (node) w.orders.push({ k: 'gather', target: node.id, ph: 0 });
}

function nearestOre(game, x, y, r, preferFreeFor) {
  let best = null, bd = INF;
  for (const o of game.ents) {
    if (o.dead || o.t !== 'ore' || o.amount <= 0) continue;
    let d = dist2(o.x, o.y, x, y);
    if (d > r * r) continue;
    if (preferFreeFor && o.occ && o.occ !== preferFreeFor && occupied(game, o)) d += tiles(8) * tiles(8);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

function occupied(game, node) {
  const m = entity(game, node.occ);
  if (!m) return false;
  const o = m.orders && m.orders[0];
  return !!o && o.k === 'gather' && o.target === node.id && o.ph === 1;
}

function nearestDrop(game, seat, x, y) {
  let best = null, bd = INF;
  for (const b of game.ents) {
    if (b.dead || b.owner !== seat || !b.done || !b.queue) continue;
    if (!TYPES[b.t].tags.includes('drop')) continue;
    const d = dist2(b.x, b.y, x, y);
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

// ---------------------------------------------------------------- units

function updateUnit(game, e) {
  const T = TYPES[e.t];
  if (e.cd > 0) e.cd--;
  if (e.inside) { insideExtractor(game, e); return; }
  if (e.stillSince) veilStep(game, e); // a unit on Hold that can lie low (H1, veil.js): never set in Classic
  if (T.auto) autoStep(game, e); // automatic abilities and auras (docs/ADVANCED.md 3.5, 3.8)
  // unit standing in a blocked tile (structure placed on it): pop out (a worker inside its own structure is fine)
  if (!T.air) {
    const P = nav(game, e);
    if (!walkAt(P, e.x, e.y)) {
      const n = nearestWalkable(P, Math.floor(e.x / TILE), Math.floor(e.y / TILE), 8);
      if (n) { e.x = n[0] * TILE + HALF; e.y = n[1] * TILE + HALF; }
    }
  }
  const o = e.orders[0];
  if (!o) return idle(game, e);
  if (!e.T.speed && deployedOrder(game, e, o)) return; // a deployed form (docs/ADVANCED.md 3.10)
  switch (o.k) {
    case 'move':
      if (moveTo(game, e, o.x, o.y, o)) nextOrder(e);
      return;
    case 'amove':
      return attackMove(game, e, o);
    case 'attack': {
      const t = entity(game, o.target);
      if (!t || !canHit(e, t) || o.fa) {
        // only the deployed form hits it, or the order came to a deployed unit out of its reach (o.fa, deployedOrder)
        if (t && e.T.mode && formHits(e, t)) { formAttack(game, e, t, o); return; }
        if (t && o.fa) { delete o.fa; return; } // the walking form can still hit it: an ordinary attack from now on
        nextOrder(e);
        return;
      }
      if (outOfReach(game, e, t)) {
        // a worker inside its own structure that e cannot reach: attack the structure instead
        const b = shelterOf(game, t);
        if (b && canHit(e, b)) { o.target = b.id; e.target = b.id; if (!engage(game, e, b)) nextOrder(e); } else nextOrder(e);
        return;
      }
      if (!engage(game, e, t)) nextOrder(e); // inside the weapon's minimum range for too long: the order ends
      return;
    }
    case 'hold':
      return holdFire(game, e);
    case 'gather': return gather(game, e, o);
    case 'return': return returnCargo(game, e, o);
    case 'build': return build(game, e, o);
    case 'repair': return repair(game, e, o);
    case 'patrol': return patrolStep(game, e, o); // docs/AUTOMATION.md 2.2
    case 'guard': return guardStep(game, e, o); // 2.4
    case 'cast': return castStep(game, e, o); // docs/ADVANCED.md 3.5
    case 'mode': return modeStep(game, e, o); // 3.10
    default: nextOrder(e);
  }
}

/** Hold: fire at what is in weapon range (outside a minimum range), never move */
function holdFire(game, e) {
  const w = e.T.weapon;
  if (!w) return;
  let t = entity(game, e.target);
  if (!t || !canHit(e, t) || outRange(e, t, w)) {
    t = (game.tick + e.id) % ACQUIRE_EVERY === 0 ? acquire(game, e, w.range) : null;
    e.target = t ? t.id : 0;
  }
  if (t && e.cd === 0) fire(game, e, t);
}

/**
 * Order o at the front of a deployed form's queue (speed 0: an anchored Jackrig; docs/ADVANCED.md 3.10). Hold, a
 * form switch and a cast run as usual (false). An attack on a target it can hit in weapon range fires as Hold does. An anchored
 * Jackrig on patrol stays anchored while flyers are near (docs/AUTOMATION.md 2.2). Anything it cannot carry out
 * where it stands (move, attack-move, patrol, guard, an attack out of reach) gets a pack in front of it, and the
 * order stays behind: "pack, then move", with the rest of the queue kept. True when handled here.
 */
function deployedOrder(game, e, o) {
  switch (o.k) {
    case 'hold': case 'cast': return false;
    case 'mode': {
      // a pack-first whose attack the deployed form can carry out where it stands (the target came back into reach,
      // or a new one was given while packing): the pack ends and the unit fires
      const n = o.pf && e.orders[1];
      if (n && n.k === 'attack') {
        const t = entity(game, n.target);
        if (t && canHit(e, t) && !outRange(e, t, e.T.weapon)) { e.modeUntil = 0; nextOrder(e); return true; }
      }
      return false;
    }
    case 'attack': {
      const t = entity(game, o.target);
      // gone, or lying low and not detected (H1): the order ends, and the deployed unit stays as it is (it would pack
      // for a target neither form can see, and unfold again: engine review H1 1)
      if (!t || (t.veil && hiddenFrom(t, e.owner))) { nextOrder(e); return true; }
      // in reach of the deployed weapon: fire from here; a target only the other form can hit (a ground unit for an
      // anchored Jackrig) or one out of reach: pack first, then the attack (a flyer out of reach: the mobile form walks
      // into reach and anchors again, updateUnit)
      if (canHit(e, t) && !outRange(e, t, e.T.weapon)) { e.target = t.id; if (e.cd === 0) fire(game, e, t); return true; }
      // inside the deployed weapon's minimum range (an unfolded Heliostat, 3.3): the deployed unit drops the target
      if (canHit(e, t) && gap(e, t) < e.T.weapon.min) { nextOrder(e); return true; }
      // out of the reach of a form the player switches by hand (an unfolded Heliostat): it packs, walks back into the
      // deployed reach and switches again (formAttack, o.fa), never closing to the mobile form's short reach (M6 review)
      if (canHit(e, t) && e.T.mode && !e.T.mode.auto) o.fa = 1;
      break;
    }
    case 'patrol':
      if (e.T.mode && e.T.mode.auto && anchoredPatrol(game, e, o)) {
        // standing anchored is no lack of progress: the patrol's stuck rule must not skip the point (auto.js)
        o.bt = game.tick; o.bx = e.x; o.by = e.y;
        holdFire(game, e);
        return true;
      }
      break;
    default:
  }
  if (!e.T.mode) { nextOrder(e); return true; } // no form to switch to (no such type): drop what it cannot do
  // pf: a pack-first (giveOrder keeps it going under new orders). In front of a full queue the queue is one over the
  // cap until the pack ends (nothing is dropped; giveOrder's queued path refuses more meanwhile)
  e.orders.unshift({ k: 'mode', dir: -1, w: 0, pf: 1 });
  e.target = 0;
  return true;
}

/** the anchored (or mobile) form of e could hit t: an attack order on t is taken by e (orderHits) */
function formHits(e, t) {
  const w = TYPES[e.T.mode.to].weapon;
  if (!w || t.dead || t.owner < 0) return false;
  if (t.veil && hiddenFrom(t, e.owner)) return false; // lying low and not detected: no form can hit it (H1)
  const T = TYPES[t.t];
  return !(w.nobld && T.kind === 'building') && (T.air ? !!w.air : !!w.ground);
}
/** a mobile unit ordered to attack a target only its deployed form can hit (a flyer for a Jackrig, a structure for a
 *  folded Heliostat), or one that was deployed when the order came (o.fa): walk until the target is half a tile
 *  inside the deployed reach (stepping out of its minimum range first), then switch in front of the attack (the
 *  deployed form fires). No
 *  closer for a second (an anchored friend in the way): switch if it is in reach at all; no closer for 3 s and still
 *  out of reach (a flyer that flies off faster): the order ends. o.fg / o.ft: the best gap so far and its tick */
function formAttack(game, e, t, o) {
  e.target = 0;
  const D = TYPES[e.T.mode.to].weapon;
  const g = gap(e, t), R = D.range;
  if (D.min && g < D.min + HALF) {
    // inside (or at the edge of) the deployed form's minimum range (a Heliostat at a structure 3 tiles off): step
    // straight away first, for up to 3 s (a wall behind it), then the closing rule below starts anew
    if (o.fm === undefined) o.fm = game.tick;
    if (game.tick - o.fm > 3 * TPS) { nextOrder(e); return; }
    o.fg = undefined;
    const [vx, vy] = scaleTo(e.x - t.x, e.y - t.y, tiles(2));
    if (vx || vy) stepToward(game, e, e.x + vx, e.y + vy, !!TYPES[e.t].air);
    return;
  }
  if (o.fg === undefined || g + tiles(0.25) < o.fg) { o.fg = g; o.ft = game.tick; }
  const still = game.tick - o.ft;
  if (g <= R - HALF || (g <= R && still > TPS)) { e.orders.unshift({ k: 'mode', dir: 1, w: 0 }); o.fg = undefined; o.fm = undefined; return; }
  if (still > 3 * TPS) { nextOrder(e); return; }
  moveTo(game, e, t.x, t.y, null);
}

function nextOrder(e) {
  e.orders.shift();
  e.target = 0;
  e.arrived = false;
  e.stuck = 0;
  if (e.minUntil) e.minUntil = 0;
  if (e.castAt) e.castAt = 0;
  if (e.modeUntil) e.modeUntil = 0;
  if (!e.orders.length) { e.anchorX = e.x; e.anchorY = e.y; }
}

function idle(game, e) {
  const T = e.T;
  // the Jackrig's automatic switching (docs/ADVANCED.md 4.1; Hold is an order, so it freezes the form)
  if (T.mode && T.mode.auto && autoMode(game, e)) return;
  if (!T.weapon || isWorker(e)) {
    // the setting "Idle Engineers repair nearby" (docs/AUTOMATION.md 3.1): off unless the player turned it on
    // a caretaker or computer playing the seat leaves the settings resting (3.1)
    if (game.players[e.owner].prefs & 2 && !game.players[e.owner].ai && isWorker(e)) idleRepair(game, e);
    return;
  }
  if (!T.speed) return holdFire(game, e); // a deployed form acquires only in weapon range, never chases or leashes (3.10)
  let t = entity(game, e.target);
  if (t && (!canHit(e, t) || gap(e, t) > tiles(T.sight + 1) || outOfReach(game, e, t))) t = null;
  if (!t && (game.tick + e.id) % ACQUIRE_EVERY === 0) t = acquire(game, e, tiles(T.sight));
  e.target = t ? t.id : 0;
  if (t) {
    // leash: don't chase farther than sight+3 tiles from where we were standing
    if (isqrt(dist2(e.x, e.y, e.anchorX, e.anchorY)) > tiles(T.sight + 3) && gap(e, t) > T.weapon.range) {
      e.target = 0;
      e.orders.push({ k: 'move', x: e.anchorX, y: e.anchorY, gid: ++game.gid, n: 1 });
      return;
    }
    if (!engage(game, e, t)) e.target = 0;
  }
}

function attackMove(game, e, o) {
  const T = e.T;
  if (!T.weapon) { if (moveTo(game, e, o.x, o.y, o)) nextOrder(e); return; }
  let t = entity(game, e.target);
  if (t && (!canHit(e, t) || gap(e, t) > tiles(T.sight + 2) || outOfReach(game, e, t))) t = null;
  if ((!t || gap(e, t) > T.weapon.range) && (game.tick + e.id) % ACQUIRE_EVERY === 0) {
    const n = acquire(game, e, tiles(T.sight));
    if (n) t = n;
  }
  e.target = t ? t.id : 0;
  if (t) { if (!engage(game, e, t)) e.target = 0; return; }
  if (moveTo(game, e, o.x, o.y, o)) nextOrder(e);
}

/** t is beyond e's weapon range, or inside its minimum range (hold: drop it, acquire another) */
function outRange(e, t, w) {
  const g = gap(e, t);
  return g > w.range || g < w.min;
}

/**
 * Fire at t when in range and loaded, else close in. Returns false when e must drop t: t stood inside the weapon's
 * minimum range (docs/ADVANCED.md 3.3) for a whole second while e stepped away from it (a unit that cannot move drops
 * it at once); the caller then ends an attack order or clears the target, and acquire() finds one outside it.
 */
function engage(game, e, t) {
  const w = e.T.weapon;
  const g = gap(e, t);
  if (g <= w.range) {
    if (g < w.min) return minAway(game, e, t);
    if (e.minUntil) e.minUntil = 0;
    if (e.cd === 0) fire(game, e, t);
  } else {
    if (e.minUntil) e.minUntil = 0;
    chase(game, e, t);
  }
  return true;
}

/**
 * inside the minimum range: a mobile unit steps straight away from t for up to 1 s; then (or at once) false. A timer
 * already in the past is left over from a step-away that ended another way (its target died or was swapped): start anew.
 */
function minAway(game, e, t) {
  if (!e.minUntil || game.tick > e.minUntil) e.minUntil = game.tick + TPS;
  const sp = speedOf(game, e);
  if (sp > 0 && game.tick < e.minUntil) {
    const [vx, vy] = scaleTo(e.x - t.x, e.y - t.y, tiles(2));
    if (vx || vy) stepToward(game, e, e.x + vx, e.y + vy, !!TYPES[e.t].air);
    return true;
  }
  e.minUntil = 0;
  return false;
}

function chase(game, e, t) {
  const T = TYPES[t.t];
  const range = e.T.weapon.range;
  if (T.size) moveToRect(game, e, t.tx, t.ty, T.size[0], T.size[1], range);
  else moveTo(game, e, t.x, t.y, null, range + T.radius);
}

// ------------------------------------------------ movement

/** move towards (gx, gy). Returns true on arrival. `o` (a move order) enables group arrival. */
function moveTo(game, e, gx, gy, o, reach = 0) {
  if (game.prof) game.prof.steer++;
  const T = TYPES[e.t];
  const d = isqrt(dist2(e.x, e.y, gx, gy));
  let arriveR = Math.max(speedOf(game, e), reach, tiles(0.15));
  if (o && o.n > 1) arriveR = Math.max(arriveR, Math.floor((isqrt(o.n) * TILE * 6) / 10));
  if (d <= arriveR) { e.arrived = true; return true; }
  if (o && o.n > 1 && e.contact && d <= arriveR + tiles(2.5)) { e.arrived = true; return true; }
  e.arrived = false;
  if (T.air) return stepToward(game, e, gx, gy, true);
  let sx = gx, sy = gy;
  const gtx = Math.floor(gx / TILE), gty = Math.floor(gy / TILE);
  const P = nav(game, e);
  if (d > tiles(10) || !lineWalkable(P, e.x, e.y, gx, gy)) {
    const f = getField(P, gtx, gty, gtx + 1, gty + 1);
    const sp = f && steerPoint(P, f, e.x, e.y);
    if (sp) { sx = sp[0]; sy = sp[1]; }
    else if (f && fieldDist(f, Math.floor(e.x / TILE), Math.floor(e.y / TILE)) === 0) {
      // goal tile unreachable: closest point reached. A chase (reach > 0) presses on straight at the target, up to the
      // wall: a worker just inside its own structure is then within a melee weapon's reach.
      if (reach > 0) stepToward(game, e, gx, gy, false);
      e.arrived = true;
      return true;
    }
  }
  stepToward(game, e, sx, sy, false);
  if (e.stuck > TPS * 3) { e.stuck = 0; return true; } // give up
  return false;
}

/** move to within `reach` of a rect of tiles. Returns true when in reach. */
function moveToRect(game, e, tx, ty, w, h, reach) {
  const T = TYPES[e.t];
  const x0 = tx * TILE, y0 = ty * TILE, x1 = (tx + w) * TILE, y1 = (ty + h) * TILE;
  const cx = clamp(e.x, x0, x1), cy = clamp(e.y, y0, y1);
  const d = isqrt(dist2(e.x, e.y, cx, cy)) - T.radius;
  if (d <= reach) return true;
  if (T.air) { stepToward(game, e, cx, cy, true); return false; }
  let sx = cx, sy = cy;
  const P = nav(game, e);
  if (d > tiles(6) || !lineWalkable(P, e.x, e.y, clamp(cx, x0 - HALF, x1 + HALF), clamp(cy, y0 - HALF, y1 + HALF))) {
    const f = getField(P, tx, ty, tx + w, ty + h);
    const sp = f && steerPoint(P, f, e.x, e.y);
    if (sp) { sx = sp[0]; sy = sp[1]; }
  }
  stepToward(game, e, sx, sy, false);
  return false;
}

function stepToward(game, e, sx, sy, air) {
  const speed = speedOf(game, e);
  const dx = sx - e.x, dy = sy - e.y;
  const d = isqrt(dx * dx + dy * dy);
  if (d === 0) return false;
  const s = Math.min(speed, d);
  const mx = Math.trunc((dx * s) / d), my = Math.trunc((dy * s) / d);
  if (air) {
    e.x = clamp(e.x + mx, HALF, game.map.w * TILE - HALF);
    e.y = clamp(e.y + my, HALF, game.map.h * TILE - HALF);
    return d <= speed;
  }
  const P = nav(game, e);
  if (stepWalkable(P, e.x, e.y, e.x + mx, e.y + my)) { e.x += mx; e.y += my; e.stuck = 0; }
  else if (mx !== 0 && walkAt(P, e.x + mx, e.y)) { e.x += mx; e.stuck++; }
  else if (my !== 0 && walkAt(P, e.x, e.y + my)) { e.y += my; e.stuck++; }
  else e.stuck += 2;
  return d <= speed;
}

/** separate()'s scratch (per game, not enumerable: never hashed, saved or walked): per participant its start
 *  position, radius, air flag and id in typed arrays, and participant index by entity id */
function sepScratch(game, n, maxId) {
  let S = game._sep;
  if (!S) {
    S = { P: [], cap: 0, at: new Int32Array(0) };
    Object.defineProperty(game, '_sep', { value: S, writable: true, enumerable: false, configurable: true });
  }
  if (S.cap < n) {
    S.cap = Math.max(n, 2 * S.cap, 256);
    S.px = new Int32Array(S.cap); S.py = new Int32Array(S.cap); S.pr = new Int32Array(S.cap);
    S.air = new Uint8Array(S.cap); S.pid = new Int32Array(S.cap);
  }
  if (S.at.length <= maxId) S.at = new Int32Array(Math.max(maxId + 1, 2 * S.at.length, 1024));
  return S;
}

function separate(game) {
  const H = game.hash;
  // rebuild positions are slightly stale (hash built at tick start); fine for soft separation
  for (const e of game.ents) e.contact = false;
  // Only units that can push take part: dead units, units inside an extractor and workers on the job (they pass
  // through everyone) never do, and none of that changes during separation, so filter once (same order).
  // Every pair is visited and pushed in exactly the order of the plain version (entity order; for each, the 3x3
  // cells round it, each in id order, ids above its own); the typed arrays only skip, without touching the entity, a
  // unit that cannot be in reach: one that started more than ra + rmax + D away on an axis, where D is the furthest any
  // unit has been pushed from its start so far in this pass (stress clash: 97 % of the pairs looked at are skipped)
  let n = 0, maxId = 0;
  for (const e of game.ents) if (!e.dead && e.orders && !e.inside && !gathering(e)) { n++; if (e.id > maxId) maxId = e.id; }
  const S = sepScratch(game, n, maxId);
  const P = S.P, px = S.px, py = S.py, pr = S.pr, air = S.air, pid = S.pid, at = S.at;
  P.length = 0;
  let rmax = 0;
  for (const e of game.ents) {
    if (e.dead || !e.orders || e.inside || gathering(e)) continue;
    const i = P.length, T = TYPES[e.t];
    P.push(e);
    px[i] = e.x; py[i] = e.y; pr[i] = T.radius; air[i] = T.air ? 1 : 0; pid[i] = e.id; at[e.id] = i;
    if (T.radius > rmax) rmax = T.radius;
  }
  // cells: the participants of each spatial hash cell (participant indices, in entity order)
  const cells = H.sep;
  for (let c = 0; c < cells.length; c++) {
    const out = cells[c];
    out.length = 0;
    for (const e of H.cells[c]) if (!e.dead && e.orders && !e.inside && !gathering(e)) out.push(at[e.id]);
  }
  let D = 0;
  for (let i = 0; i < n; i++) {
    const a = P[i];
    const ra = pr[i], airA = air[i];
    const cx = clamp(Math.floor(a.x / CELL), 0, H.cw - 1), cy = clamp(Math.floor(a.y / CELL), 0, H.ch - 1);
    for (let yy = Math.max(0, cy - 1); yy <= Math.min(H.ch - 1, cy + 1); yy++)
      for (let xx = Math.max(0, cx - 1); xx <= Math.min(H.cw - 1, cx + 1); xx++) {
        // cells keep the entity order (ascending ids): start at the first id above a's
        const list = cells[yy * H.cw + xx];
        let lo = 0, hi = list.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (pid[list[mid]] <= a.id) lo = mid + 1; else hi = mid; }
        for (let k = lo; k < list.length; k++) {
          const j = list[k];
          if (air[j] !== airA) continue;
          const lim = ra + rmax + D;
          const ex = px[j] - a.x;
          if (ex >= lim || ex <= -lim) continue;
          const ey = py[j] - a.y;
          if (ey >= lim || ey <= -lim) continue;
          const b = P[j];
          const rr = ra + pr[j];
          const dx = b.x - a.x, dy = b.y - a.y;
          if (Math.abs(dx) >= rr || Math.abs(dy) >= rr) continue;
          const d2 = dx * dx + dy * dy;
          if (d2 >= rr * rr) continue;
          const sameOwner = a.owner === b.owner;
          if (sameOwner && a.orders[0] && b.orders[0] && a.orders[0].gid && a.orders[0].gid === b.orders[0].gid) {
            if (a.arrived) b.contact = true;
            if (b.arrived) a.contact = true;
          } else if (sameOwner) {
            if (a.arrived || !a.orders.length) b.contact = b.contact || (b.orders[0] && b.orders[0].k === 'move' && isqrt(dist2(b.x, b.y, a.x, a.y)) < rr);
          }
          const d = isqrt(d2);
          const overlap = rr - d;
          let nx, ny;
          if (d === 0) { nx = ((a.id * 37 + b.id) % 3) - 1 || 1; ny = ((a.id * 17 + b.id) % 3) - 1; [nx, ny] = scaleTo(nx, ny, 1024); }
          else { nx = Math.trunc((dx * 1024) / d); ny = Math.trunc((dy * 1024) / d); }
          const ma = mobility(a), mb = mobility(b);
          let pa = 50, pb = 50;
          if (ma === 0 && mb === 0) continue;
          if (ma === 0) { pa = 0; pb = 100; } else if (mb === 0) { pa = 100; pb = 0; } else if (sameOwner && ma === 2 && mb === 1) { pa = 15; pb = 85; } else if (sameOwner && mb === 2 && ma === 1) { pa = 85; pb = 15; }
          const push = Math.min(overlap, tiles(0.2));
          const ax = Math.trunc((nx * push * pa) / (1024 * 100)), ay = Math.trunc((ny * push * pa) / (1024 * 100));
          const bx = Math.trunc((nx * push * pb) / (1024 * 100)), by = Math.trunc((ny * push * pb) / (1024 * 100));
          nudge(game, a, -ax, -ay);
          nudge(game, b, bx, by);
          // the furthest any unit has moved from its start (either axis), for the skip above
          const da = Math.max(Math.abs(a.x - px[i]), Math.abs(a.y - py[i])), db = Math.max(Math.abs(b.x - px[j]), Math.abs(b.y - py[j]));
          if (da > D) D = da;
          if (db > D) D = db;
        }
      }
  }
}
function nudge(game, e, dx, dy) {
  if (dx === 0 && dy === 0) return;
  if (TYPES[e.t].air) { e.x = clamp(e.x + dx, HALF, game.map.w * TILE - HALF); e.y = clamp(e.y + dy, HALF, game.map.h * TILE - HALF); return; }
  const P = nav(game, e); // non-workers are never pushed into a structure; workers only into their own
  if (stepWalkable(P, e.x, e.y, e.x + dx, e.y + dy)) { e.x += dx; e.y += dy; }
  else if (walkAt(P, e.x + dx, e.y)) e.x += dx;
  else if (walkAt(P, e.x, e.y + dy)) e.y += dy;
}
function mobility(e) {
  const o = e.orders[0];
  if (!o) return e.T.speed ? 1 : 0; // an idle deployed form (speed 0) pushes and is not pushed (3.10)
  if (o.k === 'hold' || o.k === 'mode') return 0; // ... nor is a unit switching forms
  if (o.k === 'build' && o.site) return 0;
  // ... nor a deployed form firing from an attack order or anchored on patrol, the only other orders it keeps in front
  // (deployedOrder packs it for every other one); read only for those two, so the crowd's usual orders pay nothing
  if ((o.k === 'attack' || o.k === 'patrol') && !e.T.speed) return 0;
  if ((o.k === 'attack' || o.k === 'amove') && e.target && e.cd > 0) return 1; // firing units yield a little
  return 2;
}
const gathering = (e) => {
  const o = e.orders[0];
  return !!o && (o.k === 'gather' || o.k === 'return') && isWorker(e);
};

// ------------------------------------------------ economy

function gather(game, e, o) {
  let t = entity(game, o.target);
  const kind = t && t.t === 'ore' ? 1 : 2;
  if (e.carry && o.ph !== 2) o.ph = 2;
  if (o.ph === 2) {
    if (deliver(game, e)) { o.ph = 0; }
    return;
  }
  if (!t || !gatherable(game, e.owner, t)) {
    // node gone: find another ore node nearby
    const lastX = t ? t.x : e.x, lastY = t ? t.y : e.y;
    const n = kind === 1 || !t ? nearestOre(game, lastX, lastY, tiles(10), e.id) : null;
    if (n) { o.target = n.id; o.ph = 0; return; }
    nextOrder(e);
    return;
  }
  e.lastNode = t.id;
  if (o.ph === 0) {
    const T = TYPES[t.t];
    const ext = t.t !== 'ore';
    if (!moveToRect(game, e, t.tx, t.ty, T.size[0], T.size[1], tiles(0.35))) return;
    if (t.occ && t.occ !== e.id && (ext ? entity(game, t.occ) && entity(game, t.occ).inside : occupied(game, t))) {
      if (!ext) {
        const alt = nearestOre(game, t.x, t.y, tiles(6), e.id);
        if (alt && alt.id !== t.id && !(alt.occ && occupied(game, alt))) { o.target = alt.id; return; }
      }
      return; // wait our turn
    }
    t.occ = e.id;
    o.ph = 1;
    e.timer = ext ? RESOURCE.pumpTicks : RESOURCE.mineTicks;
    if (ext) e.inside = true;
    return;
  }
  if (o.ph === 1) {
    if (--e.timer > 0) return;
    finishMining(game, e, t, o);
  }
}

function finishMining(game, e, t, o) {
  t.occ = 0;
  if (t.t === 'ore') {
    const n = Math.min(RESOURCE.oreCarry, t.amount);
    t.amount -= n;
    e.carry = n; e.carryKind = 1;
    if (t.amount <= 0) kill(game, t, -1);
  } else {
    const v = entity(game, t.link);
    const n = v ? Math.min(RESOURCE.fluxCarry, v.amount) : 0;
    if (v) v.amount -= n;
    e.carry = n; e.carryKind = 2;
    e.inside = false;
    if (n === 0) { nextOrder(e); return; }
  }
  o.ph = 2;
}

function insideExtractor(game, e) {
  const o = e.orders[0];
  const t = o && o.k === 'gather' ? entity(game, o.target) : null;
  if (!t) {
    e.inside = false;
    return;
  }
  if (--e.timer > 0) return;
  finishMining(game, e, t, o);
  // pop out on the side facing the drop-off
  const d = nearestDrop(game, e.owner, e.x, e.y);
  if (d) {
    const T = TYPES[t.t];
    const x0 = t.tx * TILE - HALF, x1 = (t.tx + T.size[0]) * TILE + HALF, y0 = t.ty * TILE - HALF, y1 = (t.ty + T.size[1]) * TILE + HALF;
    const nx = clamp(d.x, x0, x1), ny = clamp(d.y, y0, y1);
    if (walkAt(game.P, nx, ny)) { e.x = nx; e.y = ny; e.px = nx; e.py = ny; }
  }
}

/** walk to the nearest drop-off and unload; true when unloaded */
function deliver(game, e) {
  let d = entity(game, e.dropId);
  if (!d || d.owner !== e.owner || (game.tick + e.id) % 40 === 0) {
    d = nearestDrop(game, e.owner, e.x, e.y);
    e.dropId = d ? d.id : 0;
  }
  if (!d) { nextOrder(e); return false; }
  const T = TYPES[d.t];
  if (!moveToRect(game, e, d.tx, d.ty, T.size[0], T.size[1], tiles(0.35))) return false;
  const pl = game.players[e.owner];
  if (e.carryKind === 1) { pl.ore += e.carry; pl.stats.ore += e.carry; } else { pl.flux += e.carry; pl.stats.flux += e.carry; }
  if (d.gov) credit(game, d, e.carryKind, e.carry); // what the base collected goes to its funds (docs/AUTOMATION.md 5.3)
  game.events.push({ k: 'deliver', id: e.id, owner: e.owner, kind: e.carryKind, n: e.carry });
  e.carry = 0; e.carryKind = 0;
  return true;
}

function returnCargo(game, e, o) {
  if (!e.carry) { nextOrder(e); return; }
  if (deliver(game, e)) {
    const last = entity(game, e.lastNode);
    nextOrder(e);
    if (!e.orders.length && last && gatherable(game, e.owner, last)) e.orders.push({ k: 'gather', target: last.id, ph: 0 });
  }
}

// ------------------------------------------------ construction / repair

function build(game, e, o) {
  const T = TYPES[o.type];
  const pl = game.players[e.owner];
  const style = FACTIONS[pl.faction].build;
  let site = o.site ? entity(game, o.site) : null;
  if (o.site && (!site || site.done)) {
    nextOrder(e);
    if (site && pl.prefs & 1) backToWork(game, e); // a helper on a site another builder finished (AUTOMATION 3.1)
    return;
  }
  if (!moveToRect(game, e, o.tx, o.ty, T.size[0], T.size[1], tiles(0.6))) return;
  if (!site) {
    // a base's build: dropped silently when the base, the funds, the requirements or the site are gone (AUTOMATION 5.3)
    if (o.gov && !govPlaceOk(game, e, o, T)) { nextOrder(e); return; }
    if (!hasTech(game, e.owner, T.req)) { err(game, e.owner, 'Requirements lost'); nextOrder(e); return; }
    if (pl.ore < T.cost.ore || pl.flux < T.cost.flux) { err(game, e.owner, pl.ore < T.cost.ore ? 'Not enough ore' : 'Not enough flux'); nextOrder(e); return; }
    if (!canPlace(game, e.owner, o.type, o.tx, o.ty)) { err(game, e.owner, 'Cannot build there'); nextOrder(e); return; }
    pl.ore -= T.cost.ore; pl.flux -= T.cost.flux;
    if (game._cm) game._cm.t = -1; // this build is placed: no longer committed
    site = spawnBuilding(game, o.type, e.owner, o.tx, o.ty, false);
    if (o.gov) govPlaced(game, o, T, site);
    game.events.push(o.gov ? { k: 'placed', id: site.id, t: site.t, owner: e.owner, x: site.x, y: site.y, gov: o.gov } : { k: 'placed', id: site.id, t: site.t, owner: e.owner, x: site.x, y: site.y });
    if (style === 'morph') {
      e.consumed = true;
      kill(game, e, -1);
      return;
    }
    if (style === 'warp') { nextOrder(e); if (pl.prefs & 1) backToWork(game, e); return; }
    o.site = site.id;
  }
  // 'stay': this worker advances construction
  if (style === 'stay') {
    advanceConstruction(game, site);
    if (site.done) { nextOrder(e); if (pl.prefs & 1) backToWork(game, e); } // the setting "Back to work" (AUTOMATION 3.1)
  } else nextOrder(e);
}

function repair(game, e, o) {
  const t = entity(game, o.target);
  if (!t || !canRepair(game, e, t)) { nextOrder(e); return; }
  // an automatic repair (patrol, guard: docs/AUTOMATION.md 2.3) ends silently at its time-out or the ore floor
  if (o.auto && autoRepairStop(game, e, o)) { nextOrder(e); return; }
  const T = TYPES[t.t];
  const reached = T.size ? moveToRect(game, e, t.tx, t.ty, T.size[0], T.size[1], tiles(0.6)) : (gap(e, t) <= tiles(0.6) || (moveTo(game, e, t.x, t.y, null, tiles(0.6) + T.radius), false));
  if (!reached) return;
  if (t.shakeUntil > game.tick) return; // Shaken by siege fire (docs/ADVANCED.md 3.6): the Engineer waits, unpaid
  // a capital, and a battle objective (the Sink Governor, Chapter 2), repairs slowly (3.11; docs/CHAPTER2.md 11.3 E5)
  const cap = T.tags.includes('capital') || T.tags.includes('objective');
  if (cap && !repairSlot(game, t)) return; // at most CAP_REPAIRERS Engineers at once (3.11): this one waits, unpaid
  const pl = game.players[e.owner];
  if (game.tick % 10 === 0) {
    if (pl.ore < 1) { if (!o.auto) err(game, e.owner, 'Not enough ore'); nextOrder(e); return; } // automatic: silent (2.3)
    pl.ore -= 1;
    if (o.auto && e.gov) govRepairPay(game, e); // a base's Engineer pays from its base funds (2.3)
  }
  const time = T.time || sec(30);
  // a capital or an objective (3.11): 1 hp every CAP_REPAIR_EVERY ticks per Engineer (5 hp/s), twice as slowly when Rotted
  if (cap) { if (game.tick % (t.rotUntil > game.tick ? 2 * CAP_REPAIR_EVERY : CAP_REPAIR_EVERY) === 0) t.hp = Math.min(T.hp, t.hp + 1); }
  // a Rotted target (docs/ADVANCED.md 3.6) is repaired at half speed: only on even ticks
  else if (!(t.rotUntil > game.tick && game.tick & 1)) t.hp = Math.min(T.hp, t.hp + Math.max(1, Math.ceil(T.hp / time)));
  if (t.hp >= T.hp) nextOrder(e);
}

/** a repair slot on capital t for this tick: units update in id order, so the lowest-id Engineers in reach work.
 *  The count lives on the game for one tick only (not state: nothing reads it on a later tick) */
function repairSlot(game, t) {
  let R = game.capRep;
  if (!R) { R = { tick: -1, m: new Map() }; Object.defineProperty(game, 'capRep', { value: R, writable: true, enumerable: false, configurable: true }); }
  if (R.tick !== game.tick) { R.tick = game.tick; R.m.clear(); }
  const n = R.m.get(t.id) || 0;
  if (n >= CAP_REPAIRERS) return false;
  R.m.set(t.id, n + 1);
  return true;
}

// ---------------------------------------------------------------- hashing

// 9 cast (docs/ADVANCED.md 3.5); 10 patrol and 11 guard (docs/AUTOMATION.md 8.2)
// 12 the form switch (docs/ADVANCED.md 3.10)
const ORDER_CODE = { move: 1, amove: 2, attack: 3, hold: 4, gather: 5, return: 6, build: 7, repair: 8, cast: 9, patrol: 10, guard: 11, mode: 12 };

// Conditional hashing (docs/ADVANCED.md 10.2): state that Classic games never set is mixed in only when it is set, so
// a Classic game hashes exactly as before Deep Tier. Each tag keeps one field apart from another with the same value.
/** mix tag and v into h when v is not 0 */
const mixIf = (h, tag, v) => (v ? hmix(hmix(h, tag), v) : h);
/** research keys other than Weapons and Armor (hashed by level when not 0) */
const EXTRA_UP = UP_KEYS.filter((k) => k !== 'w' && k !== 'a');
/** types that are a deployed form (never trained): e.t is hashed for those, as a unit changes between forms. Each form
 * carries its own fixed code (`formCode`), so the position of a type in TYPES never reaches a hash. */
const FORM_CODE = {};
for (const t in TYPES) if (TYPES[t].trainable === false) FORM_CODE[t] = TYPES[t].formCode;

/** a 31-bit integer from a short string (tags, roster ids) for the hash */
function strHash(t) {
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (Math.imul(h, 31) + t.charCodeAt(i)) & 0x7fffffff;
  return h;
}
const GOAL_CODE = { wipe: 1, destroy: 2, survive: 3 };

export function hashGame(game) {
  let h = 2166136261;
  h = hmix(h, game.tick);
  h = hmix(h, game.rng.s);
  if (game.tech === 'deep') h = hmix(h, 0xdee9);
  // Deep Tier M6 (docs/ADVANCED.md 3.7, 3.9): delayed hits in flight and zones, only while there are any
  // (the hit's weapon level, radius and zone and the zone's owner too, so a client that disagrees on them is caught
  // before the damage shows it; M6 review)
  if (game.hits.length) { h = hmix(h, 0x417000 + game.hits.length); for (const x of game.hits) { h = hmix(h, x.at); h = hmix(h, x.x); h = hmix(h, x.y); h = hmix(h, x.owner); h = hmix(h, x.upw * 2 + (x.zone ? 1 : 0) + (x.ab ? 4 : 0)); h = hmix(h, x.r); } }
  if (game.zones.length) { h = hmix(h, 0x20e000 + game.zones.length); for (const z of game.zones) { h = hmix(h, z.x); h = hmix(h, z.y); h = hmix(h, z.until); h = hmix(h, z.next); h = hmix(h, z.owner); } }
  for (const p of game.players) {
    h = hmix(h, p.ore); h = hmix(h, p.flux); h = hmix(h, p.supply); h = hmix(h, p.supplyCap);
    h = hmix(h, p.up.w * 4 + p.up.a); h = hmix(h, p.alive ? 1 : 0);
    if (p.ai) h = hmix(h, p.ai.rng.s);
    if (p.pulseReady) { h = hmix(h, 0x9e1500 + p.pulseUntil); h = hmix(h, p.pulseReady); } // only after a Rift Pulse
    for (let i = 0; i < EXTRA_UP.length; i++) h = mixIf(h, 0x0b0000 + i, p.up[EXTRA_UP[i]] || 0);
    if (p.routes) h = hashRoutes(h, hmix, p); // patrol routes (docs/AUTOMATION.md 8.2), only while some exist
    // Base Autonomy (8.2): the governed hubs with their level and funds, a Full base's Surplus, wave and wave cooldown (each
    // with its own tag), and the settings; only when set
    if (p.govs) for (const id of p.govs) { const b = game.byId.get(id); h = hmix(h, 0x60a000 + id); if (b && isGov(b)) { h = hmix(h, b.gov.lv); h = hmix(h, b.gov.ore); h = hmix(h, b.gov.flux); if (b.gov.rng) h = hmix(h, b.gov.rng.s); h = mixIf(h, 0x60c000, b.gov.sp); h = mixIf(h, 0x60c001, b.gov.wv ? b.gov.wv.ids.length + 1 : 0); h = mixIf(h, 0x60c002, b.gov.wc); } }
    h = mixIf(h, 0x60b000, p.prefs);
    // Chapter 2 seat kits (E1, E6): the roster (its length and each id) and the automatic-power switch, only when set
    if (p.roster) { h = hmix(h, 0x60d000 + p.roster.length); for (const id of p.roster) h = hmix(h, strHash(id)); }
    h = mixIf(h, 0x60d100, p.noAutoCast ? 1 : 0);
  }
  // Chapter 2 battles (goal.js): the goal (kind, side, timer, targets and guards) and the script's length, only when set
  if (game.goal) { const g = game.goal; h = hmix(h, 0x60e000 + GOAL_CODE[g.k]); h = hmix(h, g.seat); h = hmix(h, g.at); for (const id of g.tids) h = hmix(h, id); h = hmix(h, 0x60e100); for (const id of g.gids) h = hmix(h, id); }
  if (game.script) h = hmix(h, 0x60e200 + game.script.length);
  for (const e of game.ents) {
    h = hmix(h, e.id); h = hmix(h, e.x); h = hmix(h, e.y); h = hmix(h, e.hp); h = hmix(h, e.sh);
    if (e.orders) {
      h = hmix(h, e.orders.length); if (e.orders[0]) h = hmix(h, ORDER_CODE[e.orders[0].k] || 0); h = hmix(h, e.carry);
      h = mixIf(h, 0x3100, e.minUntil);
      h = mixIf(h, 0x3101, FORM_CODE[e.t] || 0);
      const o0 = e.orders[0];
      if (o0) { // patrol, guard and their automatic repairs (docs/AUTOMATION.md 8.2): never set in a game without them
        if (o0.k === 'patrol') h = mixIf(h, 0x3102, o0.gid);
        else if (o0.k === 'guard') h = mixIf(h, 0x3103, o0.target);
        else if (o0.auto) h = mixIf(h, 0x3104, o0.auto);
        else if (o0.k === 'build') h = mixIf(h, 0x3106, o0.gov); // a base's build (docs/AUTOMATION.md 8.2)
      }
    }
    if (e.gov && typeof e.gov === 'number') h = mixIf(h, 0x3105, e.gov); // the base of a unit or structure
    // Deep Tier M4 (docs/ADVANCED.md 3.4-3.6): energy, ready ticks, wind-up and statuses, each only when set
    h = mixIf(h, 0x3110, e.en);
    if (e.ready) { const ab = TYPES[e.t].abilities; for (let i = 0; i < ab.length; i++) h = mixIf(h, 0x3111 + i, e.ready[ab[i]] || 0); }
    h = mixIf(h, 0x3114, e.castAt);
    h = mixIf(h, 0x3115, e.slowUntil); h = mixIf(h, 0x3116, e.slowPct); h = mixIf(h, 0x3117, e.braceUntil);
    h = mixIf(h, 0x3118, e.rotUntil); h = mixIf(h, 0x3119, e.searUntil); h = mixIf(h, 0x311a, e.mendUntil); h = mixIf(h, 0x311b, e.mendAmt);
    h = mixIf(h, 0x311c, e.modeUntil); // Deep Tier M5: a form switch in progress (e.t itself is hashed by FORM_CODE above)
    h = mixIf(h, 0x311d, e.shakeUntil); // Deep Tier M6: Shaken
    // Deep Tier M7: Covered, and a Gloriole's settle record
    h = mixIf(h, 0x311e, e.coverUntil); h = mixIf(h, 0x311f, e.coverBy);
    if (e.cov) { h = hmix(h, 0x3120); h = hmix(h, e.cov.x); h = hmix(h, e.cov.y); h = hmix(h, e.cov.at); }
    if (e.stillSince || e.unveilUntil) { // Lie low (H1): only on a unit a player has put on Hold in a Deep Tier game
      h = mixIf(h, 0x3121, e.stillSince); h = mixIf(h, 0x3122, e.veil); h = mixIf(h, 0x3123, e.seen); h = mixIf(h, 0x3124, e.unveilUntil);
    }
    if (e.tag) h = hmix(h, 0x3125 ^ strHash(e.tag)); // a Chapter 2 kit's tag (goal.js), only when set
    if (e.queue) { h = hmix(h, e.queue.length); h = hmix(h, e.qprog); h = hmix(h, e.prog); if (e.salv) h = hmix(h, 0x5a1000 + e.salv); }
    if (e.t === 'ore' || e.t === 'vent') h = hmix(h, e.amount);
  }
  return h >>> 0;
}

export { TYPES, FACTIONS, UPGRADES, TILE, TPS };
/** Internal constructors, exported for unit tests only (they bypass every rule check). */
export const _test = { spawnUnit, spawnBuilding, kill, recount, engage, setT, onBuilt, swapType, plant, applyDamage };

// the internals the automation orders use (src/sim/auto.js), handed over once
bindAuto({ entity, ownUnits, giveOrder, nextOrder, err, pt, moveTo, moveToRect, engage, gap, edgeDist, canHit, enemies, outOfReach, forNear, isWorker, canRepair, fire });
// ... and those the abilities use (src/sim/abilities.js)
bindAbilities({ entity, ownUnits, giveOrder, nextOrder, stopUnit, swapType, err, pt, moveTo, gap, edgeDist, enemies, forNear, applyDamage, orderMax: ORDER_MAX });
// ... and those the hiding rules use (src/sim/veil.js)
bindVeil({ forNear, enemies });
// ... and those the battle goals and scripts use (src/sim/goal.js)
bindGoal({ entity, enemies, forNear, orderMax: ORDER_MAX });
// ... and those the governors use (src/sim/gov.js)
bindGov({ entity, applyCommand, giveOrder, err, canPlace, padFree, hasTech, forNear, enemies, gatherable, nearestDrop, canResearch, nearestWalkable });
