// Chapter 2 battle builder (docs/CHAPTER2.md 5, 6.3, 7, 8.1, 11.2). Pure and deterministic: no DOM, no clock, no
// Math.random. As in Chapter 1, buildBattle(state, op) assembles ONE list of modifiers and both the game setup and the
// target card are reduced from it, so they cannot disagree. It is the single source of every Chapter 2 battle's
// numbers: roster grants (yours and the enemy's), research keys, pre-placed pairs and loans, Patience, goals, tags and
// seat-hub references, `at` placements, scripted casts, two enemy seats, ally seats, the throttle and the "Fields"
// chips. Chapter 1's exported helpers are reused (reduce, seatKit, unitEntries, battleSeed, clock, round50); no Chapter 1
// function is changed. Every Chapter 2 battle sets setup.tech = 'deep'; Chapter 1 never does. No player text lives
// here: card lines and the "Why?" rows are ids with plain arguments for ch2/story.js.
//
// Base Autonomy is off in every Chapter 2 battle (scenario.noGov, as in Chapter 1): auto.js and gov.js may adopt and
// move a unit of your seat, and a tagged unit (Patience, a guard, a loan) must stay where the battle put it (C2
// decision, CHAPTER2.md 11.6).
import { TYPES, FACTIONS, COLORS, MAX_SUPPLY, START_ORE, UPGRADES } from '../../sim/data.js';
import { mapInfo, getMap } from '../../sim/maps.js';
import { newAi } from '../../sim/ai.js';
import { battleSeed, reduce, seatKit, clock, round50 } from '../setup.js';
import {
  SYSTEMS, SYSTEM_IDS, NEIGHBOURS, ROOT_LANES, CAPITALS, POWERS, POWER_FACTION, LINE, RELAY_FX, SITES, startTable, KIT, WORKSHOP,
  DIFFICULTY, AI_DEEP, FORT, FORT_NAMES, COMMANDS, DOCTRINES, BATTLES, ALLIES, ENEMY, STRIKE_CAMP, GOAL_TAGS, THROTTLED_GOALS, OWN_TAG_ORDER, ENEMY_TAGS,
  TYPE_TAG, TYPE_NEEDS, FREE_DEEP, PINNACLE, STANDIN, STRENGTH, THREAT, OWN_TAGS, TUNE2, mapOf, levelOf,
} from './map.js';
import { OVERRIDES, overrideKey, PATIENCE_LOSS } from './overrides.js';
import { SEATS2, allyName } from './story.js';

export { clock, round50, battleSeed };

const TPS = 20;
const ORDER = Object.fromEntries(SYSTEM_IDS.map((id, i) => [id, i]));
const cost = (t) => (TYPES[t] && TYPES[t].cost ? TYPES[t].cost.ore + TYPES[t].cost.flux : 0);
const times = (units, k) => units.map(([t, n, o]) => (o === undefined ? [t, n * k] : [t, n * k, o]));
const copy = (units) => units.map((u) => u.slice());
const preType = (p) => (Array.isArray(p) ? p[0] : p);
/**
 * Seat colours by side and power (12.1 risk 5; review fix C2: they followed the seat number, so a second enemy took
 * Chapter 1's green ally colour): you blue; the broods red, the First Facet pink, the Board's Charter Guard gold as an
 * enemy and as an ally; other allies green, then cyan. No enemy ever wears an ally colour (campaign2-setup).
 */
export const SEAT_COLOR = { you: COLORS[0], T: COLORS[1], L: COLORS[6], B: COLORS[3], allies: [COLORS[2], COLORS[7]] };
/** the kinds of battle buildBattle makes */
export const KINDS = ['proving', 'assault', 'beacon', 'relieve', 'walk', 'defend', 'hold', 'storm'];
export const FINALES = ['hold', 'storm'];

// ---------------------------------------------------------------- lanes and supply (5.1, 5.4)

/** Is a root lane open (4.3, 5.2): both under the Root Compact; Cullet-Fathom also while you hold Fathom Weir dark. */
export function rootOpen(state, [a, b]) {
  if (state.voices && state.voices.burl.compact) return true;
  if ((a === 'fathom' || b === 'fathom') && (a === 'cullet' || b === 'cullet')) return state.sys.fathom.owner === 'P' && state.sys.fathom.relay === 'dark';
  return false;
}
/** Your neighbours of a system: normal lanes plus the open root lanes, in SYSTEM_IDS order. */
export function neighboursOf(state, id) {
  const extra = [];
  for (const L of ROOT_LANES) if (L.includes(id) && rootOpen(state, L)) extra.push(L[0] === id ? L[1] : L[0]);
  if (!extra.length) return NEIGHBOURS[id];
  return [...NEIGHBOURS[id], ...extra].sort((x, y) => ORDER[x] - ORDER[y]);
}

/** A power whose systems your supply passes through (5.1): Thornkin under the Root Compact, Lattice under the Facet
 *  Compact, the Board once you swore (or pleaded) at the Hearing. */
export function corridorOf(state, power) {
  if (power === 'T') return !!state.voices.burl.compact;
  if (power === 'L') return !!state.voices.orune.compact;
  if (power === 'B') return state.board === 'charter';
  return false;
}

/** Supplied systems: per power a breadth-first search from its capital in SYSTEM_IDS order (yours with corridors and
 *  open root lanes). Plumb Station before its relief is never supplied. */
export function supplied(state) {
  const out = new Set();
  const staging = new Set();
  out.staging = staging;
  for (const W of POWERS) {
    const cap = CAPITALS[W];
    if (state.sys[cap].owner !== W) continue;
    const pass = (id) => state.sys[id].owner === W || (W === 'P' && corridorOf(state, state.sys[id].owner));
    const seen = new Set([cap]);
    const queue = [cap];
    while (queue.length) {
      const id = queue.shift();
      if (state.sys[id].owner === W) out.add(id);
      if (W === 'P') staging.add(id);
      for (const n of W === 'P' ? neighboursOf(state, id) : NEIGHBOURS[id]) if (!seen.has(n) && pass(n)) { seen.add(n); queue.push(n); }
    }
  }
  return out;
}
export const holds = (state, sup, id) => state.sys[id].owner === 'P' && sup.has(id);

/** Can the owner of `id` be assaulted (5.4, 5.5): broods without the Root Compact; the Lattice without the Facet
 *  Compact (assaulting a neutral Lattice makes it hostile); the Board only after a Mutiny. */
export function assailable(state, id) {
  const o = state.sys[id].owner;
  if (o === 'T') return !state.voices.burl.compact;
  if (o === 'L') return !state.voices.orune.compact;
  if (o === 'B') return state.board === 'mutiny';
  return false;
}
/** Is the system next to your supply: a lane (or open root lane) from a supplied system of yours or from a corridor
 *  system your supply passes through (5.1: a power under its Compact, or the Board on the Charter road, blocks nothing)? */
export function inReach(state, sup, id) {
  const st = sup.staging;
  return neighboursOf(state, id).some((n) => (st ? st.has(n) : holds(state, sup, n)));
}

// ---------------------------------------------------------------- strength and threat (4.5, 4.8, 8.3)

/**
 * Strength of a kit in ore (CAM 4.5 with the terms of 8.3): ore + flux + structures + units (a pinnacle counts its
 * fixed value times its hull) + 50 per worker above 8 + 200 per upgrade level + 150 per pre-researched key + the roster
 * terms of the Workshop items granted (`items`) + `enemyRes` per research key an enemy roster allows (`kit.eres`: the
 * computer researches them during the battle, so each counts less than a key done before it, C7).
 */
export function strength(kit, items = []) {
  let s = (kit.ore | 0) + (kit.flux | 0);
  for (const p of kit.pre || []) s += preType(p) === 'x_governor' ? 0 : cost(preType(p));
  for (const [t, n, o] of kit.units || []) {
    const P = STRENGTH.pinnacle[t];
    const hp = o && typeof o === 'object' && o.hp ? o.hp : 100;
    s += (P ? Math.floor((P * hp) / 100) : cost(t)) * (n | 0);
  }
  const w = kit.workers === undefined ? KIT.workers : kit.workers | 0;
  s += STRENGTH.extraWorker * Math.max(0, w - KIT.workers);
  if (kit.up) s += STRENGTH.upgrade * ((kit.up.w | 0) + (kit.up.a | 0));
  s += STRENGTH.res * ((kit.res && kit.res.length) | 0);
  s += STRENGTH.enemyRes * (kit.eres | 0);
  for (const it of items) s += STRENGTH.roster[it] || 0;
  return s;
}

/**
 * Threat marks (CAM 4.8) for a card with any number of enemy seats: the formula, moved by the measured override's
 * delta when the battle has one (ch2/overrides.js; its key leaves the card's toggles out). Exact integer arithmetic.
 * `card.tune` is the battle's TUNE2 row `marks` (C8 review): a lever the strength formula cannot see (a computer's
 * `ai.prodUp`) shifts the formula for every kit, so a stronger kit never reads harder than the one measured; `formula`
 * includes it (clamped 1-4), so an override's delta stays relative to what the card would show without it.
 * Returns { marks, word, formula, override, pct }.
 */
export function threat(card) {
  const yours = card.you.strength + THREAT.base + THREAT.ally * card.allies.length;
  let n = THREAT.base * 10000;
  for (const t of card.them.seats) {
    const scat = t.cmd === 0 ? THREAT.scatteredPct : 100;
    const rush = t.doc === 'rush' ? THREAT.rushPct : 100;
    n += t.strength * scat * rush + (t.power === 'L' && t.cmd !== 0 ? THREAT.latticeAdd * 10000 : 0);
  }
  const d = yours * 10000;
  let formula = 1;
  for (const step of THREAT.steps[card.op === 'defend' ? 'defence' : 'assault']) if (n * 100 >= step * d) formula++;
  if (card.tune) formula = Math.max(1, Math.min(4, formula + card.tune));
  // a measured override moves the formula by its delta (C7 review: keyed without the card's toggles, so flipping Patience,
  // a Reserve, the relief, a host or the Join moves the marks only by the formula's own change)
  const o = card.key ? OVERRIDES[card.key] : null;
  const marks = o ? Math.max(1, Math.min(4, formula + (o.delta | 0))) : formula;
  return { marks, word: THREAT.words[marks - 1], formula, override: !!o, pct: Math.floor((n * 100) / d) };
}

// ---------------------------------------------------------------- reading the state

const seenTags = (state) => new Set((state.seen && state.seen.tags) || []);
const bought = (state, item) => !!state.workshop && state.workshop.done.includes(item);
const drawOf = (state) => (state.draw && state.draw.level) | 0;
/** the Draw's units in battle by difficulty (8.1): Easy none, Standard half (rounded down), Hard all */
const drawUnits = (DL, n) => (DL.draw === 'all' ? n : DL.draw === 'half' ? Math.floor(n / 2) : 0);

/**
 * A system's own battle (ch2/map.js BATTLES) while it is still held by the power it belongs to (4.3's owner), else
 * `{}`: a plain camp. BATTLES[X] names that power's types (its targets, structures, Deep units and scripts), so a system
 * a strike gave to another power (rules.js loseSystem) fights as that power's camp, with a wipe goal, no set piece and
 * no loan (review fix C2: a retaken Gall Barrow fielded Thornkin entries in a Board seat, which the sim skipped).
 * Plumb Station's battle is its relief only.
 */
export function battleOf(state, X, kind) {
  if (kind === 'walk') return BATTLES.walk;
  if (kind === 'beacon') return BATTLES.quill;
  if (kind === 'storm' || !BATTLES[X]) return {};
  if (X === 'plumb') return kind === 'relieve' ? BATTLES.plumb : {};
  return state.sys[X].owner === SYSTEMS[X].owner ? BATTLES[X] : {};
}

/** Is The Beacon the battle at Quillfen (2.2, 7.3): Wren Hold fell, Strand is not yet found, and it was lost less than twice. */
export const beaconDue = (state) => state.legacy && state.legacy.wren === 'fallen' && state.flags.beacon === 'lost' && state.sys.quill.owner === 'T';

/** The kind of battle an operation makes, or throws on an operation that is not legal for the state's map. */
export function battleKind(state, op) {
  const X = op && op.sys;
  if (op && op.op === 'proving') return 'proving';
  if (!SYSTEMS[X]) throw new Error(`buildBattle: unknown system ${X}`);
  const o = state.sys[X].owner;
  switch (op.op) {
    case 'assault':
      if (o === 'P' || o === 'I') throw new Error(`buildBattle: ${X} cannot be assaulted`);
      if (o === 'B' && state.board !== 'mutiny') throw new Error(`buildBattle: ${X} belongs to the Board`);
      if (X === 'crown') return 'storm';
      if (X === 'quill' && beaconDue(state)) return 'beacon';
      return 'assault';
    case 'relieve': if (o !== 'I') throw new Error(`buildBattle: ${X} is not besieged`); return 'relieve';
    case 'walk': if (X !== 'spindle' || o !== 'T') throw new Error('buildBattle: the Hungry Walk is at a brood-held Spindlewood'); return 'walk';
    case 'defend': if (o !== 'P' || X === CAPITALS.P) throw new Error(`buildBattle: ${X} is not yours to defend`); return 'defend';
    case 'hold': if (X !== 'crown' || state.board !== 'charter') throw new Error('buildBattle: The Last Draw is the Charter road\'s'); return 'hold';
    default: throw new Error(`buildBattle: unknown operation ${op.op}`);
  }
}

/** Support (4.4, 5.1): the systems you hold next to the target, +1 for a corridor; at the Crown, the relays you hold. */
export function supportOf(state, X, sup, kind) {
  if (kind === 'proving') return { support: 0, from: [], corridor: false };
  if (kind === 'hold' || kind === 'storm') {
    const from = LINE.filter((id) => holds(state, sup, id));
    return { support: Math.min(KIT.maxSupport, from.length), from, corridor: false };
  }
  const from = neighboursOf(state, X).filter((n) => holds(state, sup, n));
  const corridor = NEIGHBOURS[X].some((n) => n !== X && state.sys[n].owner !== 'P' && corridorOf(state, state.sys[n].owner));
  let support = Math.min(KIT.maxSupport, from.length + (corridor ? 1 : 0));
  if (kind !== 'defend') support = Math.max(1, support);
  return { support, from, corridor };
}

/**
 * A tile `d` tiles from start slot `slot` of `mapId` towards the map centre (E7 `at`). This runs outside the sim, once
 * per battle build: Math.sqrt, the division and Math.round are IEEE-exact and give the same integers on every machine,
 * and only the integer tile reaches the setup (never move this into src/sim, which is integer-only).
 */
export function atTile(mapId, slot, d) {
  const m = getMap(mapId);
  const s = m.starts[slot];
  const dx = m.w / 2 - s.x, dy = m.h / 2 - s.y;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  return [Math.round(s.x + (dx * d) / len), Math.round(s.y + (dy * d) / len)];
}

const spots = new Map();
/**
 * The top-left tile of a `type` structure placed `d` tiles from start slot `slot` towards the centre (a `{ at }` pre
 * entry, E7): the nearest tile, in rings around atTile, where its footprint and a 1-tile margin are bare ground inside
 * the border, 3 tiles clear of every ore field and vent and 6 tiles clear of every base site. The sim's canPlace also
 * checks the structures and units placed before it; campaign2-setup pins scenarioSkipped == 0 for every battle.
 */
export function structTile(mapId, slot, d, type) {
  return structNear(mapId, atTile(mapId, slot, d), type);
}

/**
 * A tile `d` tiles from the Sink (the map centre) towards start slot `slot` (integer, as atTile): where a held caster
 * waits in The Last Draw (ENEMY.heldCasterAt.hold).
 */
export function sinkTile(mapId, slot, d) {
  const m = getMap(mapId);
  const s = m.starts[slot];
  const dx = s.x - m.w / 2, dy = s.y - m.h / 2;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  return [Math.round(m.w / 2 + (dx * d) / len), Math.round(m.h / 2 + (dy * d) / len)];
}

/** The top-left tile of a `type` structure on the Sink, the middle of the map (the Governor, C5; 7.2). */
export const sinkStruct = (mapId, type) => { const m = getMap(mapId); return structNear(mapId, [m.w >> 1, m.h >> 1], type); };

/**
 * Up to `n` top-left tiles for `type` structures in a ring around the Sink (C5, 2.5's "industrial fortress around a
 * machine"): first the four gates' approaches (axes, `d` tiles out), then the diagonals (`d - 2` tiles out), each the
 * nearest bare ground to its point (structNear), never two on the same tile.
 */
export function sinkRing(mapId, type, n, d = 9) {
  const m = getMap(mapId);
  const c = [m.w >> 1, m.h >> 1], e = d - 2;
  const pts = [[0, -d], [d, 0], [0, d], [-d, 0], [e, -e], [e, e], [-e, e], [-e, -e]];
  const out = [];
  for (const [dx, dy] of pts.slice(0, n)) {
    const at = structNear(mapId, [c[0] + dx, c[1] + dy], type);
    if (at && !out.some((o) => o[0] === at[0] && o[1] === at[1])) out.push(at);
  }
  return out;
}

/** up to 8 of a seat kit's `tower` entries placed in the Sink's ring (sinkRing); the same entries, so the same card */
function ringTowers(kit, mapId, tower) {
  const ring = sinkRing(mapId, tower, Math.min(8, kit.pre.filter((x) => x === tower).length));
  let i = 0;
  kit.pre = kit.pre.map((x) => (x === tower && i < ring.length ? [tower, { at: ring[i++] }] : x));
}

/** structTile's search around a given tile [cx, cy] (cached per map, point and type). */
function structNear(mapId, [cx, cy], type) {
  const key = `${mapId}|${cx},${cy}|${type}`;
  if (spots.has(key)) return spots.get(key).slice();
  const m = getMap(mapId);
  const [w, h] = TYPES[type].size;
  const res = [];
  for (const b of m.bases) for (const r of [...b.ore, ...b.vents]) res.push(r);
  const ok = (tx, ty) => {
    if (tx < 2 || ty < 2 || tx + w > m.w - 2 || ty + h > m.h - 2) return false;
    for (let y = ty - 1; y < ty + h + 1; y++) for (let x = tx - 1; x < tx + w + 1; x++) if (m.tiles[y * m.w + x] !== 0) return false;
    for (const r of res) if (r.x >= tx - 3 && r.x < tx + w + 3 && r.y >= ty - 3 && r.y < ty + h + 3) return false;
    for (const b of m.bases) if (Math.abs(b.x - (tx + (w >> 1))) < 6 && Math.abs(b.y - (ty + (h >> 1))) < 6) return false;
    return true;
  };
  let at = null;
  const x0 = cx - (w >> 1), y0 = cy - (h >> 1);
  for (let r = 0; r <= 10 && !at; r++) {
    for (let dy = -r; dy <= r && !at; dy++) for (let dx = -r; dx <= r && !at; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      if (ok(x0 + dx, y0 + dy)) at = [x0 + dx, y0 + dy];
    }
  }
  if (!at) throw new Error(`structTile: no room for ${type} on ${mapId}`);
  spots.set(key, at);
  return at.slice();
}

// ---------------------------------------------------------------- the enemy seats (5.2, 5.10, 5.11, 7.2)

/**
 * The enemy commanders of a battle, before the throttle: one spec per seat with everything that decides its kit.
 * Deep units are listed with their tags so the throttle can admit or swap them.
 */
function enemySpecs(state, ctx) {
  const { kind, X, sup } = ctx;
  if (kind === 'proving') return [{ power: 'T', faction: 'thorn', F: null, cmd: 0, doc: 'garrison', proving: true, deep: [], name: 'proving' }];
  if (kind === 'defend') return [strikeSpec(state, ctx)];
  if (kind === 'hold') return ['T', 'L'].map((power) => holdSpec(state, ctx, power));
  const B = battleOf(state, X, kind);
  const besieged = kind === 'relieve';
  const power = kind === 'walk' || kind === 'storm' ? 'B' : besieged ? 'T' : state.sys[X].owner;
  const faction = POWER_FACTION[power];
  const s = state.sys[X];
  const cut = !besieged && kind !== 'walk' && !sup.has(X);
  let F = kind === 'walk' ? B.F : s.F, cmd = kind === 'walk' ? B.cmd : s.cmd;
  if (cut) { F = Math.max(0, F - 1); cmd = Math.max(0, cmd - 1); }
  if (ctx.op.relief) cmd = Math.max(0, cmd - 1);
  const doc = kind === 'walk' ? B.doc : DOCTRINES[s.doc] ? s.doc : 'garrison';
  const deep = [];
  for (const [t, n, where, o] of (DOCTRINES[doc] && DOCTRINES[doc].deep) || []) deep.push([t, n, where, o]);
  for (const [t, n, where, o] of B.deep || []) deep.push([t, n, where, o]);
  if (kind === 'storm') {
    for (const e of BATTLES.storm.deep) deep.push(e);
    if (state.sys.charter.owner !== 'P') for (const e of BATTLES.storm.uncut) deep.push(e);
    const boardLit = LINE.filter((id) => state.sys[id].owner === 'B').length; // the Board's relays are lit (5.2)
    for (const [t, n, where] of BATTLES.storm.perLit) if (boardLit) deep.push([t, n * boardLit, where]);
  }
  const targets = B.targets || {};
  return [{
    power, faction, F: besieged ? null : F, cmd, doc, cut, siege: besieged, bank: kind === 'walk' ? B.bank : SYSTEMS[X].bank,
    deep, targetPre: targets.pre || [], targetUnits: targets.units || [], hubTarget: !!B.hubTarget, pre: B.pre || [],
    units: kind === 'beacon' ? BATTLES.beacon.units : B.units || [], tune: B.tune || null, pinn: B.pinn || (kind === 'storm'),
    script: B.script || [], name: kind,
  }];
}

/** the strike that lands on X (defence): the pending one, else op.strike, else a Thornkin strike of the Draw's strength */
export function strikeOn(state, X, op = {}) {
  const k = ((state.pending && state.pending.strikes) || []).find((s) => s.tgt === X && !s.done);
  if (k) return k;
  if (op.strike) return op.strike;
  return { power: 'T', src: null, tgt: X, S: Math.min(3, 1 + Math.ceil(drawOf(state) / 2)) };
}

function strikeSpec(state, ctx) {
  const k = strikeOn(state, ctx.X, ctx.op);
  const power = k.power === 'L' || k.power === 'B' ? k.power : 'T';
  return { power, faction: POWER_FACTION[power], F: null, cmd: ctx.op.relief ? 0 : 1, doc: 'camp', camp: true, S: Math.max(1, Math.min(3, k.S | 0)), src: k.src || null, deep: campDeep(state, power, k.S), name: 'camp' };
}
/** the Deep units of a landing camp (5.10) */
function campDeep(state, power, S) {
  const draw = drawOf(state);
  if (power === 'T') return [...(draw >= 1 ? STRIKE_CAMP.thorn.hunger1.map(([t, n]) => [t, n, 4]) : []), ...(draw >= 2 ? STRIKE_CAMP.thorn.hunger2.map(([t, n]) => [t, n, 4]) : [])];
  if (power === 'L') return draw >= 1 ? STRIKE_CAMP.lumen.draw1.map(([t, n]) => [t, n, 4]) : [];
  return [...STRIKE_CAMP.forge.deep.map(([t, n]) => [t, n, 4]), ...((S | 0) >= 2 ? STRIKE_CAMP.forge.s2.map(([t, n]) => [t, n, 5]) : [])];
}

/** one enemy seat of The Last Draw (7.2 row 15a): sized by its own supplied systems next to the Crown, and the Draw */
function holdSpec(state, ctx, power) {
  const H = BATTLES.hold;
  const faction = POWER_FACTION[power];
  const feeders = NEIGHBOURS.crown.filter((n) => state.sys[n].owner === power && ctx.sup.has(n)).slice(0, ENEMY.maxFed);
  return { power, faction, F: 2, cmd: H.seat.cmd, doc: 'garrison', hold: true, feeders, bank: H.seat.bank + H.seat.perFeeder * feeders.length, deep: H.deep[faction].slice(), name: power === 'T' ? 'broods' : 'facet', ...(H.seat.tune ? { tune: { ...H.seat.tune } } : {}) };
}

// ---------------------------------------------------------------- the throttle (6.3)

/** The own new things a battle offers: Workshop pairs, loans, the relay's Breaker, Patience (with their tags). */
function ownOffers(state, ctx) {
  const out = [];
  if (ctx.kind === 'proving') return out;
  const seen = ctx.seen;
  for (const item of ['fitters', 'jackrigs', 'crane']) {
    const W = WORKSHOP[item];
    if (bought(state, item) && !seen.has(W.tag)) out.push({ tag: W.tag, src: 'pair', item, units: [[W.roster[W.roster.length - 1], KIT.pair]] });
  }
  const B = ctx.kind === 'beacon' ? BATTLES.beacon : ctx.kind === 'assault' ? battleOf(state, ctx.X, ctx.kind) : null;
  const loanItem = B && B.loan === 'jackrigs' ? 'jackrigs' : B && B.loan === 'breakers' ? 'crane' : ctx.kind === 'beacon' ? 'jackrigs' : null;
  if (loanItem && !bought(state, loanItem)) out.push({ tag: WORKSHOP[loanItem].tag, src: 'loan', item: loanItem, units: copy(KIT.loans[loanItem === 'crane' ? 'breakers' : 'jackrigs']) });
  return out;
}

/**
 * The throttle (6.3): at most one unseen tag per battle, yours or theirs. The battle's set piece (its named lesson,
 * fixed per system in ch2/map.js BATTLES) always wins; otherwise Patience, your new unit, an unseen goal kind (`destroy`
 * or `survive`; `guard` never takes the slot, 7.2), the enemy's pre-placed mechanics in the order of 6.2, and last
 * what the enemy's roster could field. A goal is structural (it cannot become a stand-in), so an unseen goal kind that
 * is not admitted still plays and is marked seen when fought; Patience's first flight is refused into such a battle
 * (patienceBlocked). The finales admit everything. Returns { admitted, offered, allowed(tag), newTag }.
 */
function throttle(state, ctx, specs, own, goalTags) {
  const seen = ctx.seen;
  const unseen = (t) => t && !seen.has(t);
  const enemyPre = new Set(), enemyRoster = new Set();
  for (const s of specs) {
    for (const [t] of [...s.deep, ...(s.targetUnits || [])]) if (TYPE_TAG[t]) enemyPre.add(TYPE_TAG[t]);
    for (const t of rosterCandidates(state, ctx, s)) if (TYPE_TAG[t] && !enemyPre.has(TYPE_TAG[t])) enemyRoster.add(TYPE_TAG[t]);
  }
  const lesson = ctx.lesson;
  const offered = [
    ...(unseen(lesson) && (enemyPre.has(lesson) || own.some((o) => o.tag === lesson) || GOAL_TAGS.includes(lesson) || lesson === 'casters') ? [lesson] : []),
    ...(ctx.op.patience && unseen('patience') ? ['patience'] : []),
    ...OWN_TAG_ORDER.filter((t) => own.some((o) => o.tag === t) && unseen(t)),
    ...goalTags.filter((t) => THROTTLED_GOALS.includes(t) && unseen(t)),
    ...ENEMY_TAGS.filter((t) => enemyPre.has(t) && unseen(t)),
    ...(ctx.easy ? [] : ENEMY_TAGS.filter((t) => enemyRoster.has(t) && unseen(t))),
  ].filter((t, i, a) => a.indexOf(t) === i);
  if (ctx.finale) return { admitted: offered, offered, allowed: () => true, newTag: null };
  const admitted = offered.length ? [offered[0]] : [];
  return { admitted, offered, allowed: (t) => !t || seen.has(t) || admitted.includes(t), newTag: admitted[0] || null };
}

/** The Deep types an enemy seat's computer could train (its faction's, within the act's tier) before the throttle. */
function rosterCandidates(state, ctx, spec) {
  if (spec.proving || spec.camp) return [];
  const fac = spec.faction;
  const out = [];
  for (const [id, T] of Object.entries(TYPES)) {
    if (!T.deep || T.kind !== 'unit' || T.faction !== fac || T.trainable === false) continue;
    if (T.deep > ctx.tier) continue;
    if (id === PINNACLE[fac]) { if (!(spec.pinn === true || (spec.pinn === 'hard' && ctx.lvl === 'hard'))) continue; }
    out.push(id);
  }
  return out;
}

/**
 * An enemy seat's roster (E9): the Deep types whose mechanic is seen or admitted (or that teach none), their tier-3
 * structures, the faction's Deep Tier research that improves only what the seat may field (review fix C2: a roster
 * replaces everything, so without these keys every Chapter 2 enemy was weaker than its Deep Tier skirmish self), and
 * Weapons and Armor III on Hard from Act II.
 */
function enemyRoster(state, ctx, spec, th) {
  const out = [];
  for (const t of rosterCandidates(state, ctx, spec)) {
    if (TYPE_TAG[t] ? !th.allowed(TYPE_TAG[t]) : !FREE_DEEP[spec.faction].includes(t) && t !== PINNACLE[spec.faction]) continue;
    out.push(t);
    for (const s of TYPE_NEEDS[t] || []) if (!out.includes(s)) out.push(s);
  }
  if (!ctx.easy) for (const id of researchFor(spec.faction, ctx.tier, out)) out.push(id);
  if (ctx.lvl === 'hard' && ctx.act >= 2) out.push('w3', 'a3');
  return out;
}

/**
 * The faction's Deep Tier research keys (not Weapons and Armor III) a roster allows, in UPGRADES order: within the act's
 * tier (a key without one is tier 2), done at and requiring Classic structures or ones in the roster, and improving only
 * Classic types or types in the roster (a zone key, its unit's; a faction-wide key, always).
 */
export function researchFor(faction, tier, roster) {
  const have = (t) => !TYPES[t] || !TYPES[t].deep || roster.includes(t);
  const out = [];
  for (const [id, U] of Object.entries(UPGRADES)) {
    if (!U.deep || U.faction !== faction || (U.tier || 2) > tier) continue;
    if (!have(U.at) || !U.req.every(have)) continue;
    const e = U.effect || {};
    if (e.types && !e.types.every(have)) continue;
    if (e.zone && !have(ZONE_UNIT[e.zone])) continue;
    out.push(id);
  }
  return out;
}
/** the unit whose zone a research key improves */
const ZONE_UNIT = { bramble: 't_sower' };

/** the pre-placed casters a script makes cast when their seat cannot (E8): the tag that names them and the spell */
const CAST_OF = { t_grafter: { tag: 'cast_rotsap', ab: 'rotsap' }, l_cantor: { tag: 'cast_shatter', ab: 'shatter' } };

/** a Deep unit not taught yet, as Classic stand-ins of about the same cost (6.3); options (tag, at, hp) are kept */
function standIn(faction, t, n, o) {
  const total = cost(t) * n;
  const [big, small] = STANDIN[faction];
  const pick = total >= cost(big) ? big : small;
  const k = Math.max(1, Math.round(total / cost(pick)));
  const opts = o && typeof o === 'object' ? { ...o } : null;
  if (opts) { delete opts.energy; if (opts.tag && opts.tag.startsWith('cast_')) delete opts.tag; }
  return opts && Object.keys(opts).length ? [pick, k, opts] : [pick, k];
}

// ---------------------------------------------------------------- the modifier list

/**
 * The computer level and tune of a Command (CAM 4.18's table) at a level: on Chapter 2's Hard, Elite plays as the Hard
 * computer too (DIFFICULTY.hard.hardFrom, C7: Hard fielded Normal computers everywhere but Amberdeep and the Crown),
 * without the Hard Thornkin doctrine as Apex.
 */
function commandOf(DL, cmd) {
  const C = COMMANDS[cmd];
  if (DL.hardFrom !== undefined && cmd >= DL.hardFrom && C.level !== 'hard') return { level: 'hard', tune: { ...(C.tune || {}), ...COMMANDS[3].tune } };
  return C;
}
/** the TUNE2 key of a battle: its kind for the battles that are not a system's own, else the system */
export const tuneKey = (kind, X) => (kind === 'walk' || kind === 'hold' || kind === 'storm' || kind === 'defend' || kind === 'beacon' ? kind : X);
/**
 * A battle's tuning row at a level (map.js TUNE2), keyed by its kind or system, with the row's entry for the battle's
 * support (`s[1..3]`, C7 review: the finales move by the doors you hold) or, in a defence, for the strike's strength
 * (`s.S1..S3`, so the strengths do not pull one lever against each other) laid over it (`ai` and `ally` key by key).
 */
export function tuneRow(ctx) {
  const t = TUNE2[tuneKey(ctx.kind, ctx.X)];
  const r = t && t[ctx.lvl];
  if (!r) return null;
  const o = r.s && r.s[ctx.kind === 'defend' ? `S${ctx.strikeS}` : ctx.support];
  if (!o) return r;
  const out = { ...r, ...o };
  if (r.ai || o.ai) out.ai = { ...(r.ai || {}), ...(o.ai || {}) };
  if (r.ally || o.ally) out.ally = { ...(r.ally || {}), ...(o.ally || {}), ai: { ...((r.ally && r.ally.ai) || {}), ...((o.ally && o.ally.ai) || {}) } };
  return out;
}
const pctOf = (n, p) => (p === undefined || p === null ? n : Math.floor((n * p) / 100));

/** {seat, src, ...} as in Chapter 1 (setup.js reduce); `src` names the rule for the card's "Why?" rows (story.js) */
function enemyMods(state, ctx, spec, seat, slot, th, mods) {
  const { DL, lvl, X } = ctx;
  const TR = tuneRow(ctx) || {};
  // a seat's `first` from TUNE2: one value, or one per power (The Last Draw's two seats)
  const firstOf = TR.first === undefined ? null : typeof TR.first === 'object' ? TR.first[spec.power] ?? null : TR.first;
  const info = { power: spec.power, faction: spec.faction, seat, slot, fed: [], cut: !!spec.cut, draw: 0, raid: false, deep: [], swapped: [] };
  const shift = (c) => Math.max(0, Math.min(DL.maxCmd, c + DL.shift));
  const fac = spec.faction;
  const draw = drawOf(state);
  const tune = [];
  const at = (d) => atTile(ctx.mapId, slot, d);
  const put = (src, units, extra = null) => { if (units.length) mods.push({ seat, src, units, ...extra }); };
  // The seat's computer level, known before its kit: an Easy computer (Easy's Command shift, a Scattered camp, a relief
  // camp, Plumb Station's besiegers) plays tier 1 and never casts (ai.js), so its pre-placed casters cast by script
  // (E8) on every level, not only on Easy (review fix C2: Plumb Station never taught Rotted on Standard or Hard)
  const cmdNow = shift(spec.proving ? 0 : spec.cmd);
  const levelNow = spec.proving ? 'easy' : spec.camp ? (cmdNow === 0 ? COMMANDS[0].level : STRIKE_CAMP[fac].level) : commandOf(DL, cmdNow).level;
  const scripted = ctx.easy || levelNow === 'easy';
  info.scripted = scripted;
  const deepEntry = (src, [t, n, where, o]) => {
    let opts = { ...(o || {}) };
    if (where !== undefined && where !== null) opts.at = at(where);
    if (DL.pinnHp && TYPES[t].tags.includes('capital')) opts.hp = Math.min(opts.hp || 100, DL.pinnHp);
    const allowed = th.allowed(TYPE_TAG[t]);
    if (scripted && allowed && CAST_OF[t] && !opts.tag) {
      opts.tag = CAST_OF[t].tag;
      // a script owns the unit (game.held), so it never walks: in a defence it waits on your side of the map, where
      // the attack comes, or a defending player would never meet it (review note C2). The Last Draw (C5): inside the
      // Sink's plaza on its own seat's side, out of reach of the Governor but where its defenders stand
      if (ctx.kind === 'defend') opts.at = atTile(ctx.mapId, ctx.table.you, ENEMY.heldCasterAt.defend);
      if (ctx.kind === 'hold') opts.at = sinkTile(ctx.mapId, slot, ENEMY.heldCasterAt.hold);
    }
    // Easy (8.1): half of each placed Deep entry (rounded up, so every teaching unit stays); targets and pinnacles whole
    let extra = null;
    if (ctx.easy && n > 1 && opts.tag !== 'target' && !TYPES[t].tags.includes('capital')) { extra = { easy: n }; n = Math.ceil(n / 2); }
    if (!allowed) {
      info.swapped.push(t);
      put(src, [standIn(fac, t, n, opts)], extra);
      return;
    }
    info.deep.push([t, n]);
    put(src, [Object.keys(opts).length ? [t, n, opts] : [t, n]], extra);
  };

  if (spec.proving) {
    mods.push({ seat, src: 'proving', ore: 200, flux: 50, workers: 6, pre: ['t_supply', 't_den'], units: [['t_skitter', 6], ['t_spitter', 4]] });
    Object.assign(info, { cmd: 0, doc: 'garrison', level: 'easy', F: null });
  } else if (spec.camp) {
    const camp = STRIKE_CAMP[fac];
    const S = spec.S;
    const ore = pctOf(camp.ore[0] + camp.ore[1] * S, TR.bank);
    mods.push({ seat, src: 'camp', S, ore, flux: Math.floor(ore / 4), workers: KIT.workers, pre: camp.pre.slice(), units: times(camp.units, fac === 'forge' ? 1 : S) });
    for (const e of spec.deep) deepEntry('camp', e);
    const cmd0 = spec.cmd, cmd = shift(cmd0);
    if (COMMANDS[cmd].tune) tune.push(COMMANDS[cmd].tune);
    tune.push(camp.tune);
    Object.assign(info, { cmd, cmdFrom: cmd !== cmd0 ? cmd0 : null, doc: 'camp', level: cmd === 0 ? COMMANDS[0].level : camp.level, F: null, S, src: spec.src });
  } else if (spec.hold) {
    const H = BATTLES.hold;
    mods.push({ seat, src: 'bank', ore: pctOf(spec.bank, TR.bank) });
    if (spec.faction === 'thorn' && draw) { info.draw = draw; mods.push({ seat, src: 'hunger', level: draw, ore: ENEMY.hungerOre * draw }); }
    const ore = reduce(mods, seat).ore;
    mods.push({ seat, src: 'flux', flux: Math.floor(ore / 4), workers: KIT.workers });
    fortRows(fac, spec.F, DOCTRINES.garrison, seat, mods);
    if (spec.feeders.length) mods.push({ seat, src: 'fed', feeders: spec.feeders, units: times(H.feeders[fac], spec.feeders.length) });
    for (const e of spec.deep) deepEntry('deep', e);
    if (spec.faction === 'thorn') hunger(state, ctx, seat, mods, th, info);
    info.fed = spec.feeders;
    const cmd = shift(spec.cmd);
    const CM = commandOf(DL, cmd);
    if (CM.tune) tune.push(CM.tune);
    if (spec.tune) tune.push(spec.tune);
    Object.assign(info, { cmd, cmdFrom: cmd !== spec.cmd ? spec.cmd : null, doc: 'garrison', level: CM.level, F: spec.F });
  } else {
    const D = DOCTRINES[spec.doc];
    // the bank: half when cut off; the Lattice fades with the Draw and after Chapter 1's Chime Deep; a raid takes a quarter
    let bank = pctOf(spec.bank, TR.bank);
    if (spec.cut) { bank = Math.floor(bank / 2); mods.push({ seat, src: 'bankCut', ore: bank, full: spec.bank }); } else mods.push({ seat, src: 'bank', ore: bank });
    if (spec.power === 'L') {
      const pct = Math.min(90, ENEMY.fadePct * draw + (state.legacy && state.legacy.chime ? ENEMY.chimePct : 0));
      if (pct) mods.push({ seat, src: 'fade', pct, draw, chime: !!(state.legacy && state.legacy.chime), ore: -Math.floor((bank * pct) / 100) });
    }
    const raid = state.raids && state.raids[X] && state.raids[X].until >= (state.turn | 0);
    if (raid && ctx.kind === 'assault') { info.raid = true; mods.push({ seat, src: 'raid', pct: ENEMY.raidPct, ore: -Math.floor((bank * ENEMY.raidPct) / 100) }); }
    if (spec.power === 'T' && !spec.cut && draw) { info.draw = draw; mods.push({ seat, src: 'hunger', level: draw, ore: ENEMY.hungerOre * draw }); }
    const ore = reduce(mods, seat).ore;
    mods.push({ seat, src: 'flux', flux: Math.floor(Math.max(0, ore) / 4), workers: KIT.workers });
    // the fort (or the besiegers), its targets, the battle's own structures and units
    if (spec.siege) mods.push({ seat, src: 'fort', siege: true, pre: ENEMY.siege.pre.slice(), units: copy(ENEMY.siege.units) });
    else fortRows(fac, spec.F, D, seat, mods);
    if (spec.targetPre.length) {
      const pre = reduce(mods, seat).pre;
      const drop = [];
      const tagged = [];
      for (const [t, n] of spec.targetPre) {
        const have = pre.filter((p) => p === t).length;
        for (let i = 0; i < Math.min(have, n); i++) drop.push(t);
        for (let i = 0; i < n; i++) tagged.push([t, { tag: 'target' }]);
      }
      mods.push({ seat, src: 'target', drop, pre: tagged });
    }
    if (spec.pre.length) mods.push({ seat, src: 'battle', pre: spec.pre.slice() });
    if (spec.units.length) mods.push({ seat, src: 'battle', units: ctx.kind === 'beacon' ? spec.units.map(([t, n]) => [t, n, { at: atTile(ctx.mapId, ctx.table.you, BATTLES.beacon.unitsAt) }]) : copy(spec.units) });
    if (raid && ctx.kind === 'assault') {
      const tower = FACTIONS[fac].tower;
      if (reduce(mods, seat).pre.includes(tower)) mods.push({ seat, src: 'raid', drop: [tower] });
    }
    for (const e of spec.targetUnits) deepEntry('target', [e[0], e[1], e[2], { ...(e[3] || {}), tag: 'target' }]);
    for (const e of spec.deep) deepEntry('deep', e);
    if (!spec.cut && !spec.siege) {
      const feeders = NEIGHBOURS[X].filter((n) => n !== X && state.sys[n].owner === spec.power && ctx.sup.has(n)).slice(0, ENEMY.maxFed);
      info.fed = feeders;
      if (feeders.length && ctx.kind !== 'walk') mods.push({ seat, src: 'fed', feeders, units: times(ENEMY.fed[fac], feeders.length) });
    }
    if (spec.power === 'T' && !spec.cut) hunger(state, ctx, seat, mods, th, info);
    for (const [lv, units] of D.draw || []) if (draw >= lv) for (const [t, n] of units) deepEntry('doctrine', [t, n, 5]);
    if (D.up) mods.push({ seat, src: 'doctrine', doc: spec.doc, up: { ...D.up } });
    let cmd = spec.cmd;
    const cmd0 = cmd;
    cmd = shift(cmd);
    const CM = commandOf(DL, cmd);
    if (CM.tune) tune.push(CM.tune);
    if (D.tune) tune.push(D.tune);
    if (spec.tune) tune.push(spec.tune);
    Object.assign(info, { cmd, cmdFrom: cmd !== cmd0 ? cmd0 : null, doc: spec.doc, level: CM.level, F: spec.F, siege: !!spec.siege });
  }
  if (firstOf !== null) tune.push({ first: firstOf });
  if (DL.tune) tune.push(DL.tune);
  if (TR.ai) tune.push(TR.ai);
  // TUNE2's `units`: standing units added to the seat's kit (on the card as its garrison; Storm holds them at the Sink)
  if (TR.units && !spec.proving) put('garrison', copy(TR.units));
  // the computer's Deep Tier ceiling (8.1): tier by act, Standard casts once. On Easy every enemy seat plays Classic
  // (6.5, ADV decision 12), whatever its Command makes its computer level: tier 1, no aimed casts; its Deep threats
  // are the pre-placed units, and the scripted casts (E8) make Easy's casters cast
  const deep = AI_DEEP[lvl];
  if (ctx.easy) tune.push({ tier: 1, casts: 0 });
  else if (deep && info.level !== 'easy') tune.push({ tier: deep.tier[Math.min(3, ctx.act)], ...(deep.casts !== undefined ? { casts: deep.casts } : {}) });
  let t = Object.assign({}, ...tune);
  if (DL.firstMin && newAi(info.level, 0, 1, t).lv.first < DL.firstMin) { t = { ...t, first: DL.firstMin }; info.firstFloor = true; }
  info.tune = t;
  info.first = newAi(info.level, 0, 1, t).lv.first;
  mods.push({ seat, src: 'command', cmd: info.cmd, level: info.level, first: info.first, tune: t });
  // TUNE2's `cut` and `towerCut` replace the level's for this battle (8.3 item 4: the count of placed units)
  difficultyCut(mods, seat, fac, TR.cut === undefined && TR.towerCut === undefined ? DL : { ...DL, cut: TR.cut ?? DL.cut, towerCut: TR.towerCut ?? DL.towerCut }, lvl);
  info.roster = spec.proving || spec.camp ? null : enemyRoster(state, ctx, spec, th);
  // the research its roster allows, as a row of the card's Why? list (C7 review: the strength counted it with no row);
  // no kit field, so the seat's kit is unchanged
  const nRes = rosterRes(info.roster);
  if (nRes) mods.push({ seat, src: 'research', keys: nRes, strength: STRENGTH.enemyRes * nRes });
  supplyRule(mods, seat, fac);
  return info;
}

/** fort rows (cumulative) with the doctrine's tower and unit rules */
function fortRows(fac, F, D, seat, mods) {
  const tower = FACTIONS[fac].tower;
  let pre = [];
  const per = new Map();
  for (let f = 1; f <= F && f < FORT[fac].pre.length; f++) {
    pre.push(...FORT[fac].pre[f]);
    for (const [t, n] of FORT[fac].units[f]) per.set(t, (per.get(t) || 0) + n);
  }
  let units = [...per.entries()];
  if (D.maxTowers !== undefined) { let kept = 0; pre = pre.filter((t) => t !== tower || ++kept <= D.maxTowers); }
  if (D.unitMul) units = units.map(([t, n]) => [t, Math.floor((n * D.unitMul[0]) / D.unitMul[1])]);
  mods.push({ seat, src: 'fort', F, pre, units });
  if (D.towers) mods.push({ seat, src: 'doctrine', towers: D.towers, pre: Array(D.towers).fill(tower) });
}

/** the broods' hunger (5.2): per Draw level +2 Skitters, and from level 2 a Burrback once Burrs have been seen */
function hunger(state, ctx, seat, mods, th, info) {
  const draw = drawOf(state);
  if (!draw) return;
  const units = times(ENEMY.hungerUnits, drawUnits(ctx.DL, draw)).filter(([, n]) => n > 0);
  if (draw >= ENEMY.hungerBurr && ctx.seen.has('burrs') && drawUnits(ctx.DL, 1)) units.push(['t_burr', 1]);
  if (units.length) { info.draw = draw; mods.push({ seat, src: 'hunger', level: draw, units }); }
}

/** The difficulty row (CAM 4.18), as Chapter 1's: `cut` percent of ore, flux and each plain unit count, `towerCut`
 *  percent of the towers. Tagged and placed entries are never cut. */
function difficultyCut(mods, seat, fac, DL, lvl) {
  if (!DL.cut && !DL.towerCut) return;
  const k = reduce(mods, seat, 3);
  const pct = (n, p) => Math.floor((n * p + 50) / 100);
  const ore = pct(k.ore, DL.cut), flux = pct(k.flux, DL.cut);
  const units = k.units.filter((u) => u[2] === undefined).map(([t, n]) => [t, -Math.floor((n * DL.cut) / 100)]).filter(([, n]) => n < 0);
  const tower = FACTIONS[fac].tower;
  const nT = k.pre.filter((t) => t === tower).length;
  const drop = Array(Math.floor((nT * DL.towerCut) / 100)).fill(tower);
  if (!ore && !flux && !units.length && !drop.length) return;
  const m = { seat, src: 'difficulty', level: lvl, pct: DL.cut, ore: -ore, flux: -flux };
  if (units.length) m.units = units;
  if (drop.length) m.drop = drop;
  mods.push(m);
}

/** supply used at tick 0 and the cap the kit's structures give (array pre entries count by their type) */
function supplyOf(kit, faction) {
  let used = kit.workers * TYPES[FACTIONS[faction].worker].supply;
  for (const [t, n] of kit.units) used += TYPES[t].supply * n;
  let cap = TYPES[FACTIONS[faction].hub].provides;
  for (const p of kit.pre) cap += TYPES[preType(p)].provides || 0;
  return { used, cap: Math.min(MAX_SUPPLY, cap) };
}
/** CAM 4.4's supply rule with Chapter 2's pre entries ([type, { tag, at }] counts as its type) */
function supplyRule(mods, seat, faction) {
  const k = reduce(mods, seat, 3);
  let { used, cap } = supplyOf(k, faction);
  const t = FACTIONS[faction].supply;
  const add = [];
  while (cap < used + KIT.supplyHeadroom && cap < MAX_SUPPLY) { add.push(t); cap = Math.min(MAX_SUPPLY, cap + TYPES[t].provides); }
  if (add.length) mods.push({ seat, src: 'supply', pre: add });
}

// ---------------------------------------------------------------- your kit (5.1-5.8)

/** Workshop items in effect for your seat: the roster grants and research keys of the items bought */
export function workshopKit(state) {
  const roster = [], res = [], items = [];
  for (const id of state.workshop.done) {
    const W = WORKSHOP[id];
    if (!W) continue;
    items.push(id);
    for (const t of W.roster || []) if (!roster.includes(t)) roster.push(t);
    if (W.res) res.push(W.res);
  }
  return { roster, res, items: items.sort() };
}

function yourMods(state, ctx, sp, own, th, mods) {
  const { kind, X, sup, DL, lvl } = ctx;
  const out = { sites: [], placed: [], loans: [], patience: null };
  if (ctx.op.detach) { // the Detachment alone (5.8: a Take or a Raid's band)
    const A = ALLIES.detachment;
    mods.push({ seat: 0, src: 'detachment', ore: START_ORE, workers: KIT.workers, pre: A.pre.slice(), units: copy(A.units) });
    supplyRule(mods, 0, 'forge');
    return out;
  }
  if (kind === 'proving') {
    mods.push({ seat: 0, src: 'base', ore: KIT.baseOre, flux: 100, workers: KIT.workers });
    mods.push({ seat: 0, src: 'proving', pre: KIT.proving.pre.slice(), units: copy(KIT.proving.units) });
    supplyRule(mods, 0, 'forge');
    return out;
  }
  // The Beacon (7.2 row 2b): Strand's Habitat out towards the centre, his Riflemen at its walls (review fix C2: without
  // `at` it was a depot inside your own base); The Last Draw: the Governor on the Sink, the middle of the `crown` map,
  // where both enemy seats come for it (C5; before, 26 tiles forward of your base on the stand-in map). First in the
  // kit, so the structures placed around the base and the towers placed in front of it never take their tiles.
  if (kind === 'beacon') {
    const B = BATTLES.beacon;
    mods.push({ seat: 0, src: 'strand', pre: B.guardPre.map(([t]) => [t, { tag: 'guard', at: structTile(ctx.mapId, ctx.table.you, B.guardAt, t) }]), units: B.strand.map(([t, n]) => [t, n, { at: atTile(ctx.mapId, ctx.table.you, B.strandAt) }]) });
  }
  if (kind === 'hold') mods.push({ seat: 0, src: 'governor', pre: [['x_governor', { tag: 'guard', at: sinkStruct(ctx.mapId, 'x_governor') }]] });
  // The Hungry Walk (C7 review): a squad of yours already stands at the brood, in front of its Hive Heart, so the purge
  // meets someone while you march (the brood is 100 tiles from your base); a script tag keeps a computer from
  // calling it home (goal.js game.held), and a player orders it as any unit
  if (kind === 'walk') {
    const units = escortOf(ctx);
    const slot = ctx.table.allies.find((x) => x !== ctx.table.enemy);
    if (units.length && slot !== undefined) mods.push({ seat: 0, src: 'escort', units: units.map(([t, n]) => [t, n, { at: atTile(ctx.mapId, slot, BATTLES.walk.escortAt), tag: ESCORT_TAG }]) });
  }
  mods.push({ seat: 0, src: 'base', ore: KIT.baseOre, workers: KIT.workers });
  if (sp.support) mods.push({ seat: 0, src: 'support', n: sp.support, from: sp.from, corridor: sp.corridor, ore: KIT.perSupport * sp.support });
  if (!(state.legacy && state.legacy.ending === 'closing')) { out.sites.push('mooring'); mods.push({ seat: 0, src: 'mooring', flux: SITES.mooring.flux }); }
  const lit = sp.from.filter((id) => LINE.includes(id) && state.sys[id].relay === 'lit');
  if (lit.length) mods.push({ seat: 0, src: 'battery', relays: lit, flux: KIT.battery * lit.length });
  for (const id of ['hush', 'shardmere']) if (holds(state, sup, id)) { out.sites.push(SYSTEMS[id].site); mods.push({ seat: 0, src: 'site', site: SYSTEMS[id].site, sys: id, flux: SITES[SYSTEMS[id].site].flux }); }
  if (ctx.op.reserve) mods.push({ seat: 0, src: 'reserve', ore: KIT.reserve.ore, units: copy(KIT.reserve.units) });
  if (ctx.op.relief) mods.push({ seat: 0, src: 'relief', ore: KIT.reserve.ore, units: copy(KIT.reserve.units) });
  if (DL.you && DL.you.ore) mods.push({ seat: 0, src: 'difficulty', level: lvl, ore: DL.you.ore });
  // structures: the Garrison base or the forward base (Board crews, the Forward Crane), then the level's
  if (kind === 'defend') {
    const g = Math.max(0, Math.min(3, state.sys[X].gar | 0));
    const pre = [], units = [];
    for (let i = 0; i <= g; i++) { pre.push(...KIT.garrison.pre[i]); units.push(...copy(KIT.garrison.units[i])); }
    mods.push({ seat: 0, src: 'garrison', gar: g, pre, units });
  } else if (KIT.forward[sp.support].length) {
    mods.push({ seat: 0, src: 'forward', n: sp.support, pre: KIT.forward[sp.support].slice() });
    const crews = sp.from.filter((id) => state.sys[id].relay === 'lit' && RELAY_FX[id] && RELAY_FX[id].lit.towers);
    if (crews.length) mods.push({ seat: 0, src: 'relayTowers', relays: crews, pre: Array(crews.length).fill('f_turret') });
    if (bought(state, 'forward') && sp.support >= 2) mods.push({ seat: 0, src: 'forwardCrane', pre: ['f_crane'] });
  }
  if (DL.you && DL.you.pre) mods.push({ seat: 0, src: 'difficulty', level: lvl, pre: DL.you.pre.slice() });
  if (DL.autoWorkers) mods.push({ seat: 0, src: 'difficulty', level: lvl, auto: DL.autoWorkers });
  if (bought(state, 'crews')) mods.push({ seat: 0, src: 'crews', workers: KIT.crews });
  // new units: a pair for a unit bought and not yet met, a teaching battle's loan, the Fathom Weir relay's Breaker
  for (const o of own) {
    if (!th.allowed(o.tag)) continue;
    if (o.src === 'loan') out.loans.push(o.item);
    out.placed.push(o.tag);
    mods.push({ seat: 0, src: o.src, item: o.item, units: copy(o.units) });
  }
  const breakers = sp.from.filter((id) => state.sys[id].relay === 'lit' && RELAY_FX[id] && RELAY_FX[id].lit.breaker);
  if (breakers.length && th.allowed('siege')) { out.placed.push('siege'); mods.push({ seat: 0, src: 'relayBreaker', relays: breakers, units: [['f_breaker', breakers.length]] }); }
  // Patience (5.6): pre-placed with her stored hull, tagged so it reads back; her refits
  if (ctx.op.patience && state.patience && th.allowed('patience')) {
    const P = state.patience;
    out.patience = P.hull;
    out.placed.push('patience');
    mods.push({ seat: 0, src: 'patience', hull: P.hull, units: [['f_dock', 1, { tag: 'patience', hp: P.hull }]] });
    for (const r of P.refits) {
      const R = KIT.refits[r];
      if (!R) continue;
      if (R.units && !th.allowed('deploy')) continue;
      mods.push({ seat: 0, src: 'refit', refit: r, ...(R.workers ? { workers: R.workers } : {}), ...(R.flux ? { flux: R.flux } : {}), ...(R.units ? { units: copy(R.units) } : {}) });
    }
  }
  const up = { w: state.up.w | 0, a: state.up.a | 0 };
  if (up.w || up.a) mods.push({ seat: 0, src: 'up', up });
  supplyRule(mods, 0, 'forge');
  out.sites.sort();
  return out;
}

// ---------------------------------------------------------------- allies (5.4, 5.5, 5.8, 7.2)

/** Which allied seats fight (in seat order), within the map's starts. */
function alliesOf(state, ctx) {
  const { kind, table } = ctx;
  // the ally starts left once the enemy seats are placed (The Last Draw's second enemy takes one on a 4-start map)
  const max = table.allies.filter((slot) => !(kind === 'hold' && slot === table.enemy2)).length;
  if (!max) return [];
  const list = [];
  const host = ctx.op.host && hostReady(state, ctx.op.host, kind) ? ctx.op.host : null;
  if (kind === 'relieve') list.push('mott');
  if (kind === 'walk') list.push('brood');
  if (kind === 'hold') list.push('guard');
  if (kind === 'storm') {
    if (state.voices.burl.compact) list.push('burl');
    if (state.voices.orune.compact) list.push('orune');
    if (!state.voices.burl.compact && !state.voices.orune.compact) list.push('militia');
    if (ctx.op.join && !joinBase(state, ctx)) list.push('detachment');
  } else {
    if (host) list.push(host);
    if (ctx.op.join && !joinBase(state, ctx) && !list.includes('detachment')) list.push('detachment');
  }
  return list.slice(0, Math.min(2, max));
}
/** the turn the Detachment's orders open (rules.js RULES.detachFrom, 6.4): by then it has always been introduced */
export const DETACH_FROM = 7;
/**
 * Whether the player has met Strand's Detachment (C4 review, made a rule in C7 for 6.4's pacing): it can be with you
 * from turn 1 (a saved Wren), but its token, its Join toggle and its orders wait for the report beat that introduces it
 * ('column', from turn 5, or 'strand_found' after The Beacon), or the turn its Take and Raid open.
 */
export const detachKnown = (state) => !!(state.detachment && state.detachment.have)
  && (state.seen.beats.includes('column') || state.seen.beats.includes('strand_found') || (state.turn | 0) >= DETACH_FROM);

/** joinBlocked without the free-seat check (alliesOf uses it, so the two never call each other) */
function joinBase(state, ctx) {
  const d = state.detachment;
  if (!d || !d.have || ctx.kind === 'proving' || !detachKnown(state)) return 'none';
  if ((d.rest | 0) > 0) return 'rest';
  if (mapInfo(ctx.mapId).players < 4) return 'starts';
  const X = ctx.X || (ctx.kind === 'hold' || ctx.kind === 'storm' ? 'crown' : null);
  if (X && d.at && X !== d.at && !neighboursOf(state, X).includes(d.at)) return 'far';
  return null;
}
/**
 * The Detachment can join this battle (5.8): with you, not resting, on a map of four or more starts, the target is
 * its own system or next to it (the token at `detachment.at`, which you march, C6), and an allied start is left for it
 * once the battle's own allies stand ('full': The Last Draw's Charter Guard takes the only one; both Compacts' hosts
 * at the Crown; a called host beside Mott or the brood). ctx: { kind, mapId, X, table?, op? } (legalOps passes the
 * operation without a host; the card passes its toggles). Returns the reason it cannot, or null; joinReady is the
 * boolean.
 */
export function joinBlocked(state, ctx) {
  const why = joinBase(state, ctx);
  if (why) return why;
  const table = ctx.table || startTable(ctx.mapId, mapInfo(ctx.mapId).players);
  if (!alliesOf(state, { ...ctx, table, op: { ...(ctx.op || {}), join: true } }).includes('detachment')) return 'full';
  return null;
}
export const joinReady = (state, ctx) => !joinBlocked(state, ctx);
/** A Compact's host can be called (5.4): signed, once before the finale, and again at the finale */
export function hostReady(state, who, kind) {
  const v = state.voices[who];
  if (!v || !v.compact) return false;
  return kind === 'storm' || kind === 'hold' || !v.hostUsed;
}

/** Who the militia of a Mutiny without a Compact is (5.5): Mott's station crews if Plumb Station is yours, else Hale's
 *  defectors in the Watch legacy, else Varga's yard crews (one kit; story.js names it). */
export function militiaOf(state) {
  if (state.sys.plumb.owner === 'P') return 'mott';
  if (state.legacy && state.legacy.ending === 'watch') return 'hale';
  return 'varga';
}

/** an allied seat's computer level and tune in this battle: ALLIES, then TUNE2's `ally` (C7 review: the finales' allies
 *  won them alone, so they support at a level's pace instead of carrying) */
function allyPlay(ctx, kind) {
  const A = ALLIES[kind];
  const TA = (tuneRow(ctx) || {}).ally || null;
  const tune = { ...(A.tune || {}), ...((TA && TA.ai) || {}) };
  return { level: (TA && TA.level) || A.level, tune: Object.keys(tune).length ? tune : null };
}

function allyMods(state, ctx, kind, seat, mods) {
  const A = ALLIES[kind];
  const play = allyPlay(ctx, kind);
  mods.push({ seat, src: 'allyBase', ore: START_ORE, flux: 0, workers: KIT.workers });
  let units = copy(A.units);
  if (kind === 'orune' && ctx.finale) units.push(...copy(A.finale));
  if (kind === 'detachment' && bought(state, 'jackrigs')) units.push(['f_outrig', 1]);
  // in a finale the Detachment's units are tagged so the result tells whether Strand came back (the epilogue, 9.2)
  if (kind === 'detachment' && ctx.finale) units = units.map(([t, n, o]) => [t, n, { ...(o && typeof o === 'object' ? o : {}), tag: 'strand' }]);
  mods.push({ seat, src: 'ally', ally: kind, ...(kind === 'militia' ? { from: militiaOf(state) } : {}), pre: A.pre.slice(), units, ...(play.tune ? { tune: play.tune } : {}), ...(play.level !== A.level ? { level: play.level } : {}) });
  supplyRule(mods, seat, A.faction);
}

// ---------------------------------------------------------------- assembly

function assemble(state, op) {
  const kind = battleKind(state, op);
  const X = kind === 'proving' ? 'landing' : op.sys;
  const lvl = levelOf(state), DL = DIFFICULTY[lvl];
  const mapId = mapOf(X);
  const starts = mapInfo(mapId).players;
  const table = startTable(mapId, starts);
  const sup = supplied(state);
  const act = Math.max(1, Math.min(3, (state.flags && state.flags.act) | 0 || 1));
  const tier = AI_DEEP[lvl] ? AI_DEEP[lvl].tier[act] : 1;
  const lesson = kind === 'proving' ? 'casters' : kind === 'beacon' ? BATTLES.beacon.lesson : kind === 'walk' ? BATTLES.walk.lesson : kind === 'assault' || kind === 'relieve' ? battleOf(state, X, kind).lesson || null : null;
  const ctx = { state, op, kind, X, lvl, DL, mapId, starts, table, sup, act, tier, lesson, seen: seenTags(state), finale: FINALES.includes(kind), easy: lvl === 'easy' };
  const sp = supportOf(state, X, sup, kind);
  ctx.support = sp.support;
  if (kind === 'defend') ctx.strikeS = Math.max(1, Math.min(3, strikeOn(state, X, op).S | 0));
  const specs = enemySpecs(state, ctx);
  const own = op.detach ? [] : ownOffers(state, ctx);
  const goal = goalOf(state, ctx);
  const th = throttle(state, ctx, specs, own, goal.tags);
  const mods = [];
  const yours = yourMods(state, ctx, sp, own, th, mods);
  const allies = op.detach ? [] : alliesOf(state, ctx);
  // seats: you, the enemy (and the second enemy of The Last Draw), then the allies
  const slots = { 0: table.you };
  // Storm the Crown: the Governor stands on the Sink, the middle of the `crown` map (C5; until then it stood in front of
  // the Guard's fortress on the stand-in map); first in the seat's kit, so nothing else takes its tiles.
  if (kind === 'storm') mods.push({ seat: 1, src: 'governor', pre: [['x_governor', { tag: 'target', at: sinkStruct(mapId, 'x_governor') }]] });
  const them = specs.map((spec, i) => {
    const seat = 1 + i;
    const slot = i === 0 ? table.enemy : table.enemy2;
    slots[seat] = slot;
    return enemyMods(state, ctx, spec, seat, slot, th, mods);
  });
  const allySeats = allies.map((k, i) => {
    const seat = 1 + specs.length + i;
    const free = table.allies.filter((s) => !Object.values(slots).includes(s));
    slots[seat] = free[0];
    allyMods(state, ctx, k, seat, mods);
    return { kind: k, seat, slot: free[0] };
  });
  return { kind, X, ctx, sp, specs, own, goal, th, mods, yours, them, allies: allySeats, slots, mapId };
}

/** The battle's goal (7.1) and the goal kinds it carries (for the throttle). */
function goalOf(state, ctx) {
  const { kind, X } = ctx;
  const B = kind === 'assault' ? battleOf(state, X, kind) : {};
  if (kind === 'hold') {
    const sec = Math.floor((BATTLES.hold.sec * (100 - ctx.DL.surviveCut)) / 100);
    return { k: 'survive', sec, tags: ['survive', 'guard'] };
  }
  if (kind === 'storm') return { k: 'destroy', tags: ['destroy'] };
  if (kind === 'defend') return { k: 'wipe', guardHub: 0, tags: ['guard'] };
  if (kind === 'walk') return { k: 'wipe', guardAlly: 'brood', tags: ['guard'] };
  if (kind === 'beacon') return { k: 'wipe', tags: ['guard'] };
  if (B.goal === 'destroy') return { k: 'destroy', hubTarget: !!B.hubTarget, tags: ['destroy'] };
  return { k: 'wipe', tags: [] };
}

/** scenario.goal from the goal and the seats */
function scenarioGoal(a) {
  const g = a.goal;
  if (g.k === 'wipe' && g.guardHub === undefined && !g.guardAlly && a.kind !== 'beacon') return null;
  const out = { k: g.k };
  if (g.sec) out.sec = g.sec;
  if (g.hubTarget) out.targets = [{ seat: 1, hub: true }];
  if (g.guardHub !== undefined) out.guards = [{ seat: g.guardHub, hub: true }];
  if (g.guardAlly) { const s = a.allies.find((x) => x.kind === g.guardAlly); if (s) out.guards = [{ seat: s.seat, hub: true }]; }
  return out;
}

const SINK_TAG = 'sink';
/** the Hungry Walk's squad at the brood (yourMods): BATTLES.walk.escort, or the level's TUNE2 `escort` */
const ESCORT_TAG = 'escort';
const escortOf = (ctx) => copy((tuneRow(ctx) || {}).escort || BATTLES.walk.escort || []);
/** the radius explored at a finale's start: the `crown` map's black rock ring round the Sink (maps.js) */
const SINK_SEEN = 23;
/**
 * The Sink's garrison (C5): every untagged unit entry of `kit` stands at the Sink (inside the tower ring, by the four
 * gates in turn), holding, tagged SINK_TAG; the script then names the tag (a harmless pack: none of them is deployed),
 * so the seat's computer leaves them there (goal.js game.held). Placement only: the same entries, the same card.
 * Returns whether any entry moved.
 */
function sinkGarrison(kit, mapId) {
  if (!kit || !kit.units) return false;
  const m = getMap(mapId);
  const c = [m.w >> 1, m.h >> 1];
  const pts = [[0, -6], [6, 0], [0, 6], [-6, 0]];
  let i = 0;
  kit.units = kit.units.map((u) => {
    if (u[2] && typeof u[2] === 'object' && u[2].tag) return u;
    const [dx, dy] = pts[i++ % pts.length];
    return [u[0], u[1], { ...(u[2] && typeof u[2] === 'object' ? u[2] : {}), at: [c[0] + dx, c[1] + dy], hold: true, tag: SINK_TAG }];
  });
  return i > 0;
}

/** the scripted system commands (E8): the battle's own (the Heliostat's unfold) and the casts of the pre-placed casters
 *  whose seat cannot cast (every enemy seat on Easy, and an Easy computer on any level: enemyMods tags them cast_*) */
function scriptOf(a) {
  const cmds = [];
  for (const spec of a.specs) for (const c of spec.script || []) cmds.push(c);
  const tags = new Set();
  for (const m of a.mods) for (const u of m.units || []) if (u[2] && typeof u[2] === 'object' && typeof u[2].tag === 'string' && u[2].tag.startsWith('cast_')) tags.add(u[2].tag);
  // every 20 ticks (E8's least): a held caster casts within a second of an enemy coming into range, before an army
  // that walks onto it kills it; its energy, not the script, sets how often it casts
  for (const C of Object.values(CAST_OF)) if (tags.has(C.tag)) cmds.push([20, { t: 'cast', tag: C.tag, ab: C.ab }, 20]);
  // a script naming a unit that a stand-in replaced does nothing; leave it out
  const tagsInKits = new Set();
  for (const m of a.mods) for (const u of m.units || []) if (u[2] && typeof u[2] === 'object' && u[2].tag) tagsInKits.add(u[2].tag);
  return cmds.filter(([, c]) => tagsInKits.has(c.tag));
}

function battleKey(state, a, card) {
  const t = a.them[0];
  const ws = workshopKit(state);
  return overrideKey({
    sys: a.X, kind: a.kind, fort: a.kind === 'defend' ? `S${t.S}` : t.siege ? 'siege' : t.F === null ? '-' : t.F, cmd: t.cmd, support: a.sp.support,
    fed: a.them.reduce((n, x) => n + x.fed.length, 0), sites: a.yours.sites, up: state.up, roster: ws.items, res: ws.res.slice().sort(),
    draw: drawOf(state), goal: a.goal.k,
    // the battle's own allies only: a called host and the Detachment are the card's toggles (at the Crown the Compacts'
    // hosts are the battle's own)
    allies: a.allies.map((x) => x.kind).filter((k) => k !== 'detachment' && (a.kind === 'storm' || (k !== 'burl' && k !== 'orune'))), raid: !!t.raid, new: card.new, level: a.ctx.lvl,
  });
}

/** one side of the card (seat); `res` are the seat's pre-researched keys (they reach the kit outside the modifiers);
 *  `eres` the research keys an enemy seat's roster allows (C7: the card counts them, BALANCE.md 25) */
function side(mods, seat, items = [], res = [], eres = 0) {
  const k = reduce(mods, seat, 3);
  return { strength: strength({ ...k, res, eres }, items), ore: k.ore, flux: k.flux, workers: k.workers, up: k.up, pre: k.pre, units: k.units, ...(eres ? { eres } : {}) };
}
/** the research keys an enemy roster allows (Deep Tier research and Weapons and Armor III) */
const rosterRes = (roster) => (roster || []).filter((id) => UPGRADES[id]).length;

/** card numbers only (the toggles' verdicts and the Workshop's "Helps" line) */
export function verdictOf(state, op) {
  const a = assemble(state, op);
  const card = cardNumbers(state, a);
  return { you: card.you.strength, them: card.them.strength, youShown: round50(card.you.strength), marks: card.threat.marks, word: card.threat.word };
}

function cardNumbers(state, a) {
  const ws = workshopKit(state);
  const you = side(a.mods, 0, a.ctx.op.detach ? [] : ws.items, a.ctx.op.detach || a.kind === 'proving' ? [] : ws.res);
  const seats = a.them.map((t) => ({ ...side(a.mods, t.seat, [], [], rosterRes(t.roster)), power: t.power, faction: t.faction, cmd: t.cmd, doc: t.doc, level: t.level }));
  const them = { strength: seats.reduce((n, s) => n + s.strength, 0), seats };
  const card = { op: a.kind === 'defend' ? 'defend' : 'assault', you, them, allies: a.allies.map((x) => ({ kind: x.kind, ...(x.kind === 'militia' ? { from: militiaOf(state) } : {}), ...side(a.mods, x.seat) })), new: a.th.newTag };
  card.key = battleKey(state, a, card);
  const TR = tuneRow(a.ctx);
  if (TR && TR.marks) card.tune = TR.marks;
  card.threat = threat(card);
  return card;
}

/**
 * Build a Chapter 2 battle: the game setup and the target card, both from one modifier list. `op`:
 *   { op: 'proving' | 'assault' | 'relieve' | 'walk' | 'defend' | 'hold', sys, reserve, patience, join, host, relief,
 *     strike?, detach?, name? }  (host: 'burl' | 'orune'; detach: the Detachment's own kit in your seat, 5.8)
 * Throws only on an operation that is not legal for the map (a programming error); never on the numbers.
 */
export function buildBattle(state, op) {
  const a = assemble(state, op);
  const { X, mods, them, ctx, kind } = a;
  const nSeats = 1 + them.length + a.allies.length;
  // ---- setup
  const players = [{ name: op.name || 'Commander', faction: 'forge', team: 0, color: SEAT_COLOR.you, ai: null }];
  const seats = [seatKit(mods, 0, a.slots[0], false, true, 3)];
  const ws = workshopKit(state);
  if (kind === 'proving') seats[0].roster = ['f_fitter'];
  else if (!op.detach) { seats[0].roster = ws.roster.slice(); if (ws.res.length) seats[0].res = ws.res.slice(); }
  else seats[0].roster = ['f_fitter'];
  for (const t of them) {
    players.push({ name: kind === 'proving' ? SEATS2.proving : SEATS2.enemy[t.power], faction: t.faction, team: 1, color: SEAT_COLOR[t.power], ai: t.level });
    const kit = seatKit(mods, t.seat, a.slots[t.seat], true, true, 3);
    // Storm the Crown (C5): the Guard's fortress stands around the machine (2.5), so up to 8 of its towers ring the
    // Sink and its gates instead of its base. Placement only: the kit (and so the card) holds the same entries.
    if (kind === 'storm' && t.seat === 1) ringTowers(kit, a.mapId, FACTIONS[t.faction].tower);
    if (t.roster) kit.roster = t.roster;
    if (ctx.DL.noAutoCast) kit.noAutoCast = true; // Easy: no automatic Shed Thorns on any enemy seat (6.5, E6)
    seats.push(kit);
  }
  const allyColors = SEAT_COLOR.allies.slice();
  for (const al of a.allies) {
    const A = ALLIES[al.kind];
    const color = al.kind === 'guard' ? SEAT_COLOR.B : allyColors.shift();
    players.push({ name: allyName(al.kind, al.kind === 'militia' ? militiaOf(state) : null), faction: A.faction, team: 0, color, ai: allyPlay(ctx, al.kind).level });
    const kit = seatKit(mods, al.seat, al.slot, true, true, 3);
    if (A.roster) kit.roster = A.roster.slice();
    seats.push(kit);
  }
  if (players.length !== nSeats) throw new Error('buildBattle: seat count');
  const seed = battleSeed(state.seed, state.turn | 0, X);
  // Easy (6.5): the battle's admitted enemy mechanic stands pre-placed and casts by script, so fighting the battle meets
  // it (C7 review: a held caster was often never in range, and played Easy routes reached a finale with three unseen)
  const easyMet = ctx.easy && a.th.newTag && ENEMY_TAGS.includes(a.th.newTag) ? [a.th.newTag] : [];
  const tags = [...new Set([...a.goal.tags, ...a.yours.placed, ...easyMet, ...(kind === 'proving' ? ['casters'] : [])])].sort();
  const client = {
    chapter: 2, kind: kind === 'defend' ? 'defend' : kind, sys: X, turn: state.turn | 0, seat: 0, level: ctx.lvl, tips: true,
    script: [], newTag: a.th.newTag, tags,
    ending: (state.legacy && state.legacy.ending) || 'watch', // the battle shell's Hale title (2.2, campaign/shell.js)
  };
  if (ctx.DL.speed !== 1) client.speed = ctx.DL.speed;
  // the finales: the Sink's walled plaza starts explored (display only, play.js; the Governor sees 8 tiles, the plaza
  // is 18.5 wide and its rock ring 23, so the player never saw the ground it fights for, C6 review)
  if (kind === 'hold' || kind === 'storm') { const m = getMap(a.mapId); client.reveal = [[m.w >> 1, m.h >> 1, SINK_SEEN]]; }
  const mott = a.allies.find((x) => x.kind === 'mott');
  if (mott) client.keep = mott.seat;
  const scenario = { seats, client, noGov: true };
  const g = scenarioGoal(a);
  if (g) scenario.goal = g;
  const cmds = scriptOf(a);
  // Storm the Crown on the Sink (C5): the Guard garrisons its machine with its standing units, held there by a script
  // tag so its computer neither counts nor sends them away. (The Last Draw keeps the Charter Guard's units free: held
  // at the Sink they defended worse than its computer does, campaignsim2 hold 0 of 6 against 2 of 6.)
  if (kind === 'storm' && sinkGarrison(seats[1], a.mapId)) cmds.push([20, { t: 'mode', tag: SINK_TAG, mode: 'pack' }]);
  // the Hungry Walk's squad at the brood: the same harmless pack names its tag, so the stand-in's computer leaves it there
  if (kind === 'walk' && (seats[0].units || []).some((u) => u[2] && typeof u[2] === 'object' && u[2].tag === ESCORT_TAG)) cmds.push([20, { t: 'mode', tag: ESCORT_TAG, mode: 'pack' }]);
  if (cmds.length) scenario.cmds = cmds;
  const setup = { seed, map: a.mapId, tech: 'deep', players, scenario };

  // ---- card
  const nums = cardNumbers(state, a);
  const t0 = them[0];
  const card = {
    chapter: 2, sys: X, name: SYSTEMS[X].name, op: op.op, kind, owner: kind === 'defend' ? t0.power : state.sys[X].owner, faction: t0.faction,
    fort: t0.F === null ? (t0.siege ? 'siege' : t0.doc === 'camp' ? 'camp' : null) : FORT_NAMES[t0.F], command: COMMANDS[t0.cmd].name, doctrine: t0.doc, level: ctx.lvl,
    you: { ...nums.you, support: a.sp.support, from: a.sp.from, corridor: a.sp.corridor, sites: a.yours.sites, roster: seats[0].roster, res: seats[0].res || [], loans: a.yours.loans, patience: a.yours.patience },
    them: {
      ...nums.them, power: t0.power, cmd: t0.cmd, doc: t0.doc, level: t0.level, aiTune: t0.tune, first: Math.min(...them.map((t) => t.first)),
      fed: them.flatMap((t) => t.fed), cut: t0.cut, draw: t0.draw, raid: t0.raid, S: t0.S || null, swapped: them.flatMap((t) => t.swapped),
      towers: them.reduce((n, t) => n + reduce(mods, t.seat).pre.filter((p) => TYPES[preType(p)].tags.includes('tower')).length, 0),
    },
    allies: nums.allies, goal: g || { k: 'wipe' }, new: a.th.newTag, offered: a.th.offered, tags,
    why: mods.map((m) => ({ ...m })), key: nums.key, ...(nums.tune ? { tune: nums.tune } : {}), threat: nums.threat,
  };
  card.verdict = { word: card.threat.word, marks: card.threat.marks, you: round50(card.you.strength), them: round50(card.them.strength), first: clock(card.them.first) };
  card.fields = fieldsOf(a, them);
  card.risk = riskOf(state, a, mods);
  card.lines = cardLines(state, a, card);
  card.toggles = kind === 'proving' || op.detach ? {} : toggles(state, op, a);
  return { setup, card };
}

/** The "Fields:" chips (5.7): each enemy seat's pre-placed Deep units and what its roster allows, with timing. */
export function fieldsOf(a, them) {
  const out = [];
  // one chip per type (review fix C2: Storm the Crown listed its two Dockbarge entries as two chips): pre-placed counts
  // add up; a roster chip keeps the earliest time any seat can field the type
  for (const t of them) {
    for (const [type, n] of t.deep) {
      const f = out.find((x) => x.type === type && x.pre);
      if (f) f.n += n; else out.push({ type, n, pre: true });
    }
  }
  for (const t of them) {
    const tierAt = t.level === 'hard' ? 540 * TPS : 600 * TPS;
    for (const type of t.roster || []) {
      const T = TYPES[type];
      if (!T || T.kind !== 'unit') continue;
      const from = T.deep >= 3 ? tierAt : t.first;
      const f = out.find((x) => x.type === type);
      if (!f) out.push({ type, n: 0, pre: false, from });
      else if (!f.pre && from < f.from) f.from = from;
    }
  }
  return out;
}

/**
 * Patience's risk line (5.6): how often she was shot down in battles like this one (overrides.js PATIENCE_LOSS,
 * measured by the stand-in: `lost` of 10, C8) sets the level; a battle without its own row reads its level's pool
 * (`pooled`, and the line says so: C8 review). The anti-air in the enemy kit (Jackrigs and Glorioles count three, towers
 * one) is kept beside it as `score`, which no longer sets the level (it did not predict her losses).
 */
function riskOf(state, a, mods) {
  let jack = 0, glor = 0, towers = 0, air = 0;
  for (const t of a.them) {
    const k = reduce(mods, t.seat, 3);
    for (const [u, n] of k.units) {
      if (u === 'f_outrig') jack += n;
      else if (u === 'l_lode') glor += n;
      else if (TYPES[u].weapon && TYPES[u].weapon.air) air += n;
    }
    towers += k.pre.filter((p) => { const T = TYPES[preType(p)]; return T.tags.includes('tower') && T.weapon && T.weapon.air; }).length;
  }
  const score = 3 * (jack + glor) + towers + Math.floor(air / 4);
  const own = PATIENCE_LOSS[tuneKey(a.kind, a.X)];
  const pooled = !own || own[a.ctx.lvl] === undefined;
  const lost = pooled ? PATIENCE_LOSS['*'][a.ctx.lvl] : own[a.ctx.lvl];
  return { level: lost >= 7 ? 'high' : lost >= 4 ? 'medium' : 'low', lost, lvl: a.ctx.lvl, ...(pooled ? { pooled: true } : {}), jackrigs: jack, glorioles: glor, towers, score };
}

// ---------------------------------------------------------------- card toggles and lines (4.14, 5.3-5.8)

/** Why Patience cannot fly this battle, or null (5.6). */
export function patienceBlocked(state, op, a = null) {
  const P = state.patience;
  if (!P || !P.have) return 'none';
  if ((P.dock | 0) > 0) return 'dock';
  if ((P.hull | 0) < 50) return 'hull';
  const kind = a ? a.kind : battleKind(state, op);
  if (kind === 'proving') return 'none';
  const sup = supplied(state);
  if (kind !== 'defend' && !inReach(state, sup, op.sys) && !(kind === 'hold' || kind === 'storm')) return 'reach';
  if (!(state.seen.tags || []).includes('patience')) {
    // her first flight is that battle's new thing: not into an unseen set piece or an unseen goal kind (6.3, 12.2 #32)
    const ctxA = a || assemble(state, { ...op, patience: false });
    const off = ctxA.th.offered.filter((t) => t !== 'patience');
    if (!ctxA.ctx.finale && off.some((t) => t === ctxA.ctx.lesson || THROTTLED_GOALS.includes(t))) return 'firstFlight';
  }
  return null;
}

function toggles(state, op, a) {
  const out = {};
  const flip = (k, v) => ({ ...op, [k]: v });
  if ((state.reserves | 0) > 0 || op.reserve) out.reserve = { on: !!op.reserve, ...verdictOf(state, flip('reserve', !op.reserve)) };
  const pb = op.patience ? null : patienceBlocked(state, op, null);
  if (state.patience && state.patience.have) out.patience = { on: !!op.patience, blocked: op.patience ? null : pb, hull: state.patience.hull, ...(op.patience || !pb ? verdictOf(state, flip('patience', !op.patience)) : {}) };
  if (state.detachment && state.detachment.have) {
    // at the Crown it joins beside the Compacts' hosts up to two allied seats ('full' when both Compacts fight)
    const why = joinBlocked(state, a.ctx);
    out.join = { on: !!op.join, blocked: why, ...(why ? {} : verdictOf(state, flip('join', !op.join))) };
  }
  for (const who of ['burl', 'orune']) {
    if (a.kind === 'storm' || a.kind === 'hold') continue;
    if (hostReady(state, who, a.kind) && a.ctx.table.allies.length) out[who] = { on: op.host === who, ...verdictOf(state, { ...op, host: op.host === who ? null : who }) };
  }
  return out;
}

/** Card lines (4.14) as ids with arguments; ch2/story.js CARD_TEXT renders them. */
function cardLines(state, a, card) {
  const { kind, X, sp } = a;
  const pros = [], cons = [];
  const pro = (id, args = {}) => pros.push({ id, args });
  const con = (id, args = {}, always = false) => cons.push({ id, args, always });
  let reward;
  if (kind === 'defend') reward = { id: 'holds', args: { sys: X, gar: state.sys[X].gar | 0 } };
  else if (kind === 'hold' || kind === 'storm') reward = { id: 'finale', args: { kind } };
  else if (kind === 'walk') reward = { id: 'walk', args: {} };
  else if (kind === 'relieve') reward = { id: 'relieve', args: {} };
  else reward = { id: 'site', args: { sys: X, site: SYSTEMS[X].site, relay: LINE.includes(X) } };
  if (card.new) pro('new', { tag: card.new });
  if (card.them.cut) pro('cut', {});
  if (card.allies.length) pro('ally', { allies: card.allies.map((x) => x.kind) });
  if (a.mods.some((m) => m.seat === 0 && m.src === 'escort')) pro('escort', {});
  if (sp.support >= 2) pro('support', { n: sp.support, from: sp.from, corridor: sp.corridor });
  if (card.you.patience !== null) pro('patience', { hull: card.you.patience });
  if (card.you.loans.length) pro('loan', { items: card.you.loans });
  // trust and stances (5.4): only once the voice has spoken; the first assault on the Lattice warns first
  const o = state.sys[X] ? state.sys[X].owner : null;
  if ((kind === 'assault') && o === 'L' && !state.voices.orune.hostile) con('hostile', {}, true);
  if ((kind === 'assault') && o === 'T' && state.voices.burl.spoke && !LINE.includes(X)) con('trust', { who: 'burl' }, true);
  if ((kind === 'assault') && o === 'L' && state.voices.orune.spoke && !LINE.includes(X)) con('trust', { who: 'orune' }, true);
  if (kind === 'walk' && state.board === 'board') con('favour', { why: 'walk' }, true);
  if (X === CAPITALS.T && kind === 'assault' && state.voices.burl.spoke) con('compactEnds', { who: 'burl' }, true);
  if (X === CAPITALS.L && kind === 'assault' && state.voices.orune.spoke) con('compactEnds', { who: 'orune' }, true);
  if (kind !== 'defend' && sp.support === 1 && kind !== 'hold' && kind !== 'storm') con('thin', {});
  if (card.them.draw) con('hunger', { level: card.them.draw, ore: ENEMY.hungerOre * card.them.draw });
  if (card.them.towers) con('towers', { n: card.them.towers });
  if (card.you.patience !== null) con('patienceFalls', { dock: KIT.patienceDock, favour: !!(DIFFICULTY[a.ctx.lvl].patienceFavour && state.board !== 'mutiny') }, true);
  if (card.risk && card.you.patience !== null && card.risk.level !== 'low') con(card.risk.pooled ? 'riskPool' : 'risk', { ...card.risk }, true);
  if (card.them.swapped.length) con('standins', { types: card.them.swapped });
  // survive and guard battles always say when the first attack comes (C7 review: three other lines pushed it off The
  // Last Draw and the Hungry Walk, where it decides the battle)
  con('first', { at: card.them.first }, kind === 'hold' || kind === 'walk' || kind === 'defend' || kind === 'beacon');
  const lose = kind === 'defend' ? { id: 'loseDefend', args: { sys: X } } : kind === 'relieve' ? { id: 'loseRelieve', args: {} } : { id: 'lose', args: { sys: X } };
  const always = cons.filter((c) => c.always);
  const rest = cons.filter((c) => !c.always);
  return { reward, pros: pros.slice(0, 3), cons: [...always, ...rest.slice(0, Math.max(0, 3 - always.length))], lose, allPros: pros, allCons: cons };
}

// ---------------------------------------------------------------- fixtures (tests and scripts/campaignsim2.mjs only)

/**
 * A Chapter 2 state for tests and campaignsim2, from a history (the Watch canon by default). Not the campaign's own
 * constructor (rules.newCampaign2 is). Systems start as in the table of 4.3 unless named here.
 *   hold      systems you own (Garrison 1, or gar[id]); lit / dark: relays of yours lit or dark (they are held too)
 *   lost      systems the broods took from you (Camps); draw: the Draw level; act; bought: Workshop items
 *   patience  her hull (0 = she has not joined); strand: the Detachment is with you; compacts: ['burl', 'orune']
 *   board     'board' | 'charter' | 'mutiny'; seen: tags already met (default: those of a standard route to `turn`)
 */
export function fixtureState2({
  seed = 1, turn = 3, level = 'standard', hold = [], lit = [], dark = [], lost = [], draw = 0, act = null, bought = [], up = { w: 0, a: 0 },
  patience = 0, strand = true, strandAt = 'landing', compacts = [], board = 'board', seen = null, gar = {}, strikes = [], legacy = null, reserves = 1, hostile = false, raids = {},
} = {}) {
  const sys = {};
  for (const id of SYSTEM_IDS) {
    const d = SYSTEMS[id];
    sys[id] = { owner: d.owner, F: d.F, cmd: d.cmd, doc: d.doc, gar: 0 };
    if (LINE.includes(id)) sys[id].relay = d.owner === 'B' ? 'lit' : null;
  }
  for (const id of lost) sys[id] = { ...sys[id], owner: 'T', F: 1, cmd: 1, doc: 'garrison' };
  for (const id of [...hold, ...lit, ...dark]) sys[id].owner = 'P';
  for (const id of lit) sys[id].relay = 'lit';
  for (const id of dark) sys[id].relay = 'dark';
  for (const id of SYSTEM_IDS) if (sys[id].owner === 'P' && id !== 'landing') sys[id].gar = gar[id] ?? 1;
  if (compacts.includes('burl') && sys.cullet.owner === 'P') sys.cullet = { ...sys.cullet, owner: 'T', gar: 0 };
  const lineHeld = LINE.filter((id) => sys[id].owner === 'P').length;
  const actN = act || ((lineHeld >= 2 && turn >= 9) || turn >= 12 ? 3 : lineHeld >= 1 || turn >= 7 ? 2 : 1);
  const L = legacy || { ending: 'watch', stance: 'neutral', chime: false, relay: 'shut', wren: 'saved', favour: 1, reserves: 1, tech: { w: 0, a: 0 }, medal: 'silver', level, seed: 0, source: 'chosen' };
  const std = ['casters', 'destroy', 'deploy', 'rotted', 'seared', 'siege', 'unfold', 'burrs', 'patience', 'bells', 'shells', 'guard'];
  const order = [0, 1, 2, 3, 4, 5, 6, 7, 7, 8, 9, 9];
  return {
    v: 1, chapter: 2, seed, level, phase: 'orders', turn,
    legacy: L, sys,
    draw: { level: draw, pips: 0 }, cores: 2, proof: 0,
    workshop: { done: ['fitters', ...bought], boughtTurn: null }, up: { w: up.w | 0, a: up.a | 0 },
    favour: board === 'mutiny' ? 0 : 2, reserves, board,
    voices: {
      burl: { spoke: turn >= 6, trust: compacts.includes('burl') ? 2 : 0, compact: compacts.includes('burl'), hostUsed: false, closed: false, bonus: 0 },
      orune: { spoke: turn >= 8, trust: compacts.includes('orune') ? 2 : 0, compact: compacts.includes('orune'), hostUsed: false, closed: false, hostile: !!hostile, since: hostile ? 1 : null, warBonus: false },
    },
    patience: { have: patience > 0, hull: patience || 100, dock: 0, battles: 0, flown: patience > 0, refits: [], lost: 0, joined: patience > 0 ? 1 : null, deployed: false },
    detachment: { have: !!strand, at: strandAt, rest: 0, arrives: L.wren === 'fallen' ? null : 1, used: false },
    recon: { sys: null, until: -1, grounded: -1, turn: -1 },
    requests: [], pending: { strikes: strikes.map((s) => ({ power: 'T', ...s })), skipNext: false, waiting: [] }, raids,
    battle: null,
    flags: { act: actN, ledger: null, hearing: board === 'board' ? null : board === 'charter' ? 'swear' : 'refuse', ending: null, beacon: L.wren === 'fallen' && !strand ? 'lost' : null, beaconLosses: 0, testimony: false, plumb: sys.plumb.owner === 'P' ? 'saved' : 'besieged', files: false, depot: false, relayPending: null, ledgerPending: false, refitPending: false, hearingDue: false, mutinyTurn: board === 'mutiny' ? turn - 1 : null, act2Turn: null, act3Turn: null, desperate: false, offered: [], requestsDone: [], lineFirst: null, cullet: false },
    record: { battles: turn, defeats: 0, streak: 0, reliefs: 0, restarts: 0, lowest: null, finalTurn: null, patienceLost: 0, struck: 0 },
    seen: { beats: ['undertow'], tags: seen ? seen.slice() : std.filter((t, i) => order[i] < turn) },
    report: null,
  };
}
