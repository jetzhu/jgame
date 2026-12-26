// Lie low and detection (docs/AUTOMATION.md 4.2-4.5, milestone H1). Deep Tier games only: a ranged ground unit of 2
// supply or less (not a worker) that a player put on Hold, and that has not moved, fired, cast or been hit for 5 s, is
// hidden ("lying low"). Any of those reveals it, and it needs 5 more quiet seconds to hide again. A hidden unit is no
// target for a team that does not detect it; splash and area effects still hit it. Every faction detects with the same
// four layers (4.3): contact (anything it owns, 3 tiles), its main buildings (8), its towers (9) and the passive aura of
// its support caster (8; Survey Lamp, Scent Fronds, True Pitch). Distances are tile circles with the fog's formula.
//
// State (game.js baseEnt, 0 by default, set only on units that can lie low, hashed only when set):
//   stillSince   0: not tracked; else the tick its quiet time began (a unit on Hold that can lie low)
//   veil         0: not hidden; else the tick it went hidden
//   seen         while hidden: one bit per seat whose team detects it (a team's seats all get the bit)
//   unveilUntil  the tick 5 s after it last came out of hiding by acting (fired, cast or was hit; moving out does not
//                set it): the client's reveal ring and the computer's ambush reaction read it
// Pure and deterministic like the rest of the sim: integers only, no clock; the scan's result is an OR of bits, so the
// spatial hash's cell order cannot change it. Computer players never lie low (only a player's own Hold starts it).
import { TYPES, ABILITIES } from './data.js';
import { TILE, sec, tiles } from './math.js';

export const VEIL = {
  still: sec(5), // quiet time before hiding; also how long an action reveals it
  every: 10, // ticks between two detection scans of one unit (staggered by id)
  contact: 3, hub: 8, tower: 9, // detection reach in tiles (the caster's comes from its ability's range)
  ambushR: tiles(10), // the computer: an unseen or just-revealed shooter this close to its unit that was hit
  ambushHit: sec(2), // ... hit within this long
  react: sec(180), // how long its answer (a support caster first, a tower at the nearest base) stays wanted
};

let K = null;
/** game.js internals (forNear, enemies), handed over once */
export function bindVeil(k) { K = k; }

/** unit type T can lie low (4.2): ground, ranged (weapon reach 4 tiles or more), 2 supply or less, not a worker, a
 *  capital, a unit with a second form or one that fires delayed shells */
export function lieType(T) {
  const w = T && T.kind === 'unit' ? T.weapon : null;
  return !!w && !T.air && w.range >= tiles(4) && T.supply <= 2 && !T.tags.includes('worker') && !T.tags.includes('capital') && !T.mode && !w.land;
}
export const LIE = new Set(Object.keys(TYPES).filter((t) => lieType(TYPES[t])));

/** the detection reach (tiles) of each type: the caster's aura, a finished main building's or tower's, else contact */
const AURA = {};
for (const t in TYPES) {
  const T = TYPES[t];
  for (const ab of T.abilities || []) { const A = ABILITIES[ab]; if (A.effect.k === 'detect') AURA[t] = Math.max(AURA[t] || 0, Math.floor(A.range / TILE)); }
}
/** per type: the reach beyond contact (0: contact only) and whether it needs a finished structure; the per-tick
 *  detector list reads this table, not the tags (review: the list is made every tick a scan runs) */
const FAR = {};
for (const t in TYPES) {
  const T = TYPES[t];
  if (AURA[t]) FAR[t] = { r: AURA[t], done: false };
  else if (T.kind === 'building' && T.tags.includes('tower')) FAR[t] = { r: VEIL.tower, done: true };
  else if (T.kind === 'building' && T.tags.includes('hub')) FAR[t] = { r: VEIL.hub, done: true };
}
export function detectReach(e) {
  const T = TYPES[e.t];
  if (AURA[e.t]) return AURA[e.t];
  if (T.kind === 'building' && e.done) {
    if (T.tags.includes('tower')) return VEIL.tower;
    if (T.tags.includes('hub')) return VEIL.hub;
  }
  return VEIL.contact;
}
/** the detector aura of a type in tiles (0: none), for the card and the range rings */
export const auraOf = (t) => AURA[t] || 0;

/** the seats of seat s's team as bits (derived, cached on the game; never hashed) */
export function teamBits(game, s) {
  let tb = game._tb;
  if (!tb || tb.length !== game.players.length) {
    tb = game.players.map((p) => game.players.reduce((m, q, j) => (q.team === p.team ? m | (1 << j) : m), 0));
    Object.defineProperty(game, '_tb', { value: tb, writable: true, enumerable: false, configurable: true });
  }
  return tb[s] || 0;
}

/** t is hidden from `seat` now: lying low, not detected by the seat's team, and not hit since it went hidden (the
 *  lazy reveal on damage: the damage path writes nothing new). Reads only that seat's own bit. */
export const hiddenFrom = (t, seat) => t.veil !== 0 && seat >= 0 && (t.seen & (1 << seat)) === 0 && t.lastHit < t.veil;

/** the sim's rule wherever a command names a target that may be own, allied or neutral (smart, rally): t is an enemy
 *  of `seat` hidden from it. hiddenFrom alone would also call an own or allied unit lying low hidden (seen bits are
 *  only set for enemy teams; engine review H1 2). */
export const hiddenTo = (game, t, seat) => t.veil !== 0 && t.owner >= 0 && seat >= 0 && K.enemies(game, seat, t.owner) && hiddenFrom(t, seat);

/** the client's and the director's rule: `seat` (-1: a spectator, who sees everything) sees e, as far as hiding goes
 *  (fog is separate). Own and allied units are always seen. */
export function seenBy(game, e, seat) {
  if (!e.veil || seat < 0 || e.owner < 0) return true;
  if (game.players[seat] && game.players[e.owner] && game.players[seat].team === game.players[e.owner].team) return true;
  return !hiddenFrom(e, seat);
}

/** e is lying low (hidden from its enemies unless they detect it), as its owner's card and art show it */
export const lyingLow = (e) => e.veil !== 0 && e.lastHit < e.veil;

/**
 * A Hold order from `source` reached unit e: a player's own Hold on a unit that can lie low, in a Deep Tier game, starts
 * its quiet time. wasHold: it was already holding (pressing Hold again keeps its state, hidden or not).
 */
export function veilHold(game, e, source, wasHold) {
  if (game.tech !== 'deep' || source !== 'you' || !LIE.has(e.t) || game.players[e.owner].ai) return;
  if (wasHold && e.stillSince) return;
  quiet(game, e, game.tick + 1);
}

/**
 * A computer took seat `seat` and let it go again (game.js 'human'): the cover dropped its units' tracking (veilStep),
 * so a unit that can lie low and is still on the player's Hold alone starts its quiet time again (engine review H1 6;
 * the computer never gives Hold, so a Hold left in the queue is the player's own).
 */
export function veilRelease(game, seat) {
  if (game.tech !== 'deep') return;
  for (const e of game.ents) {
    if (e.dead || e.owner !== seat || !LIE.has(e.t) || e.stillSince || e.orders.length !== 1 || e.orders[0].k !== 'hold') continue;
    quiet(game, e, game.tick + 1);
  }
}

/** something was ever tracked in this game (derived, not hashed: a resumed or replayed game rebuilds it the same way
 *  at the same tick); the computer's and the governors' ambush check costs nothing while it is false */
export const veilEver = (game) => !!game._veil;

/** the quiet time starts again at tick t (an action at t - 1): out of hiding, revealed for VEIL.still */
function quiet(game, e, t) {
  if (!game._veil) Object.defineProperty(game, '_veil', { value: 1, writable: true, enumerable: false, configurable: true });
  if (e.veil) e.unveilUntil = t - 1 + VEIL.still;
  e.veil = 0; e.seen = 0;
  e.stillSince = t;
}

/** e no longer holds (a new order, a computer took the seat): tracking ends, a hidden unit comes out. Moving out is no
 *  reveal by acting: unveilUntil (the computer's ambush check) is left alone, so an army that lay low and then
 *  attacks in the open is no ambush (gameplay review H1 3); the client's reveal ring finds it by its own watch. */
function drop(game, e) {
  e.veil = 0; e.seen = 0; e.stillSince = 0;
}

/** e fired (game.js fire; a cast in front of the Hold reveals through veilStep): seen at once, quiet again from the next tick */
export function veilAct(game, e) { quiet(game, e, game.tick + 1); }

/**
 * One tick of a tracked unit (e.stillSince set; game.js updateUnit): off Hold, tracking ends at once (moving reveals);
 * a cast queued in front of the Hold reveals it while it runs (casting reveals).
 * Every VEIL.every ticks (staggered by id): a hit since its quiet time began starts it again (the lazy reveal), and
 * after VEIL.still of quiet it is hidden and its seen bits are filled.
 */
export function veilStep(game, e) {
  const o = e.orders[0];
  if (!o || game.players[e.owner].ai) { drop(game, e); return; }
  if (o.k !== 'hold') {
    // a cast (or a form switch) put in front of the Hold: seen while it runs, then quiet again on Hold; anything else
    // replaced the Hold (a move, an attack): tracking ends
    if (e.orders[e.orders.length - 1].k === 'hold') quiet(game, e, game.tick + 1); else drop(game, e);
    return;
  }
  if ((game.tick + e.id) % VEIL.every !== 0) return;
  if (e.lastHit >= e.stillSince) quiet(game, e, e.lastHit + 1);
  if (game.tick - e.stillSince < VEIL.still) return;
  if (!e.veil) e.veil = game.tick;
  e.seen = detectedBy(game, e);
}

/** the seats (bits) whose team detects e now: an enemy entity with e's tile inside its detection circle */
export function detectedBy(game, e) {
  let m = 0;
  const tx = Math.floor(e.x / TILE), ty = Math.floor(e.y / TILE);
  // the cheap rejections first (a unit lying low mostly has its own side round it), and nothing more once every
  // enemy team's bits are set
  const own = teamBits(game, e.owner), all = ((1 << game.players.length) - 1) & ~own;
  const look = (o, r) => {
    if (m === all) return;
    const w = o.owner;
    if (w < 0 || w === e.owner) return;
    const b = teamBits(game, w);
    if (b & own || (m & b) === b || o.dead || o.inside) return;
    const dx = Math.floor(o.x / TILE) - tx, dy = Math.floor(o.y / TILE) - ty;
    if (dx * dx + dy * dy <= r * r + r) m |= b;
  };
  // contact: anything within 3 tiles (one small neighbourhood of the spatial hash) ...
  K.forNear(game, e.x, e.y, tiles(VEIL.contact + 1), (o) => look(o, VEIL.contact));
  // ... and the few entities that see farther (finished towers and main buildings, the casters), from a list made
  // once per tick: a 10-tile neighbourhood scan per hidden unit cost 12 % of a crowded clash
  for (const o of detectors(game)) look(o, detectReach(o));
  return m;
}

/** the entities that detect beyond contact this tick (finished towers and main buildings, units with a detector aura),
 *  in id order; made at the first scan of a tick and kept on the game, not hashed (the same on every client) */
function detectors(game) {
  let d = game._det;
  if (d && d.t === game.tick) return d.list;
  const list = [];
  for (const o of game.ents) {
    const f = FAR[o.t];
    if (f && !o.dead && o.owner >= 0 && (o.done || !f.done) && f.r > VEIL.contact) list.push(o);
  }
  if (!d) { d = { t: 0, list }; Object.defineProperty(game, '_det', { value: d, writable: true, enumerable: false, configurable: true }); }
  d.t = game.tick; d.list = list;
  return list;
}

/**
 * The computer's and a Defend or Full base's ambush check (4.5): one of the units or structures in `list` (own) was
 * hit in the last VEIL.ambushHit, and within VEIL.ambushR of it stands an enemy that can lie low and is hidden from
 * `seat` or came out of hiding in the last 5 s. Returns the hit entity or null. Reads only the seat's own bit; a game
 * where nothing ever lay low never finds one (and nothing is written), so its hashes stay as they were.
 */
export function ambushAt(game, seat, list) {
  if (!game._veil) return null;
  for (const u of list) {
    if (u.dead || game.tick - u.lastHit >= VEIL.ambushHit) continue;
    let hit = false;
    K.forNear(game, u.x, u.y, VEIL.ambushR, (o) => {
      if (hit || o.dead || !LIE.has(o.t) || !K.enemies(game, seat, o.owner)) return;
      if (!(hiddenFrom(o, seat) || o.unveilUntil > game.tick)) return;
      const dx = o.x - u.x, dy = o.y - u.y;
      if (dx * dx + dy * dy <= VEIL.ambushR * VEIL.ambushR) hit = true;
    });
    if (hit) return u;
  }
  return null;
}
