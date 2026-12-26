// Unit abilities (docs/ADVANCED.md 3.4-3.8, milestone M4): the validation every caster, the command card and the
// computer players share, the `cast` command and order, automatic abilities, auras and statuses. Pure and
// deterministic like the rest of the simulation: integers only, no clock, no Math.random; victims gathered through
// the spatial hash are sorted by id before anything is applied, and target choice is a total order (ties: lowest id).
// The numbers live in ABILITIES (data.js); this file holds the rules. game.js hands its internals over once (bindAbilities).
import { ABILITIES, TYPES } from './data.js';
import { TPS, TILE, tiles, sec, isqrt, dist2 } from './math.js';
import { hiddenFrom } from './veil.js';

const secsLeft = (ticks) => Math.max(1, Math.ceil(ticks / TPS));
/** ticks between two looks of an automatic ability or an aura (staggered by id), and the life of an aura's status */
export const AUTO_EVERY = 10;
export const AURA_LIFE = 12;
/** damage-path flags (game.js applyDamage): blast damage (Braced halves it, 3.6), armour ignored */
export const BLAST = 1, NO_ARMOR = 2;
/** Brace's slow, percent (3.6) */
export const BRACE_SLOW = 25;
/** Rotted: armour lost (never below 0) */
export const ROT_ARMOR = 2;
/** Covered (4.3): the share of a hit the covering Gloriole's shields take, percent */
export const COVER_PCT = ABILITIES.cover.effect.pct;
/** settled (4.3): a Gloriole that has stayed within SETTLE_SLACK of one point for SETTLE_TIME (two aura checks), and
 *  is not on patrol, covers its escort */
export const SETTLE_SLACK = tiles(0.5), SETTLE_TIME = sec(1);

let K = null;
/** game.js internals (entity, forNear, gap, edgeDist, enemies, applyDamage, moveTo, giveOrder, nextOrder, err, pt,
 *  ownUnits, stopUnit, swapType, orderMax: the order queue's length cap) */
export function bindAbilities(k) { K = k; }

/**
 * Why unit e of `seat` cannot cast ability `ab` (at point x, y for an aimed one) now, or '' when it can. The same text
 * reaches the player as the sim's error, the card's disabled reason and the AI's check (as pulseBlock does for the
 * Rift Pulse). Ability ids are looked up with Object.hasOwn: ABILITIES['constructor'] would be truthy. Range is not a
 * reason: an aimed spell out of range walks the caster into range first, as an attack does.
 */
export function castBlock(game, seat, e, ab, x, y) {
  if (typeof ab !== 'string' || !Object.hasOwn(ABILITIES, ab)) return 'Unknown ability';
  const A = ABILITIES[ab];
  if (!e || e.dead || e.owner !== seat || !e.orders) return 'Cannot cast that';
  if (game.tech !== 'deep') return 'Deep Tier only';
  const T = TYPES[e.t];
  if (!T.abilities || !T.abilities.includes(ab)) return `${T.name} cannot ${A.name}`;
  if (A.kind === 'auto' || A.kind === 'aura' || A.kind === 'passive') return `${A.name} works by itself`;
  if (A.energy && (e.en || 0) < A.energy) return `Needs ${A.energy} energy (${e.en || 0})`;
  const ready = e.ready && e.ready[ab];
  if (ready && game.tick < ready) return `Ready in ${secsLeft(ready - game.tick)} s`;
  if (A.kind === 'point' && (!Number.isInteger(x) || !Number.isInteger(y))) return 'Choose a point';
  return '';
}

/** e holds a cast of `ab` anywhere in its order queue (smart cast passes it over, 3.5) */
export const pendingCast = (e, ab) => !!e.orders && e.orders.some((o) => o.k === 'cast' && o.ab === ab);

/**
 * The `cast` command { t: 'cast', ids, ab, x, y, q } (3.5). Aimed ('point'): a smart cast: of the units in ids that
 * have the ability, hold no pending cast of it and pass castBlock, the one nearest the point (ties: lowest id) gets
 * the order; none: the first refusal's reason (in ids order) as an error. One command per press, whatever the
 * selection, so two presses inside one turn pick two casters.
 */
export function castCmd(game, seat, c, q) {
  if (typeof c.ab !== 'string' || !Object.hasOwn(ABILITIES, c.ab)) return;
  const A = ABILITIES[c.ab];
  if (A.kind === 'self') return A.effect.k === 'mode' ? selfCmd(game, seat, c, A, q) : selfCast(game, seat, c, A, q);
  if (A.kind !== 'point') return;
  const us = K.ownUnits(game, seat, c.ids).filter((e) => TYPES[e.t].abilities.includes(c.ab));
  if (!us.length) return;
  const x = K.pt(game, c.x, game.map.w), y = K.pt(game, c.y, game.map.h);
  if (x === null || y === null) return;
  let best = null, bd = 0, why = '';
  for (const e of us) {
    if (pendingCast(e, c.ab)) { why ||= 'Already casting'; continue; }
    const r = castBlock(game, seat, e, c.ab, x, y);
    if (r) { why ||= r; continue; }
    const d = dist2(e.x, e.y, x, y);
    if (!best || d < bd || (d === bd && e.id < best.id)) { best = e; bd = d; }
  }
  if (!best) { if (why) K.err(game, seat, why); return; }
  const o = { k: 'cast', ab: c.ab, x, y }, os = best.orders, last = os[os.length - 1];
  // queued behind an endless order (Hold, Patrol, Guard, Gather) it would never run: it goes in front of that order
  // instead, so the caster casts and then holds, patrols or guards again
  if (q && last && ENDLESS.has(last.k)) {
    if (os.length < K.orderMax) os.splice(os.length - 1, 0, o);
    else K.err(game, seat, 'Too many orders');
    return;
  }
  if (q && os.length >= K.orderMax) { K.err(game, seat, 'Too many orders'); return; }
  K.giveOrder(best, o, q);
}
/** orders that never end by themselves (a queued cast goes in front of them) */
const ENDLESS = new Set(['hold', 'patrol', 'guard', 'gather']);

/**
 * A power cast around the caster itself ({ t: 'cast', ab, ids, q }; Deep Tier M7: Shed Thorns, Flare): every selected
 * unit that has it, holds no pending cast of it and passes castBlock casts it. It goes in front of the unit's orders,
 * which it takes up again after the wind-up (a Rootmaw fighting sheds its thorns and fights on); with Queue, behind
 * them (in front of an endless order, as a queued aimed spell). None: the first refusal as an error.
 */
function selfCast(game, seat, c, A, q) {
  let why = '', n = 0;
  for (const e of K.ownUnits(game, seat, c.ids)) {
    if (!TYPES[e.t].abilities.includes(c.ab)) continue;
    if (pendingCast(e, c.ab)) { why ||= 'Already casting'; continue; }
    const r = castBlock(game, seat, e, c.ab);
    if (r) { why ||= r; continue; }
    const o = { k: 'cast', ab: c.ab, x: 0, y: 0 }, os = e.orders, last = os[os.length - 1];
    if (os.length >= K.orderMax) { why ||= 'Too many orders'; continue; }
    n++;
    if (!q) { os.unshift(o); continue; }
    if (last && ENDLESS.has(last.k)) os.splice(os.length - 1, 0, o);
    else os.push(o);
  }
  if (!n && why) K.err(game, seat, why);
}

/** how far past its range a caster may be pushed during the wind-up (separation, a blast) and still cast (3.5) */
export const CAST_SLACK = TILE / 2;

/**
 * One tick of a cast order { k: 'cast', ab, x, y } (3.5): walk into range, wind up A.cast ticks standing still
 * (e.castAt, the until-tick the client shows; o.w marks the order that started it), check again (castBlock and the
 * range, with CAST_SLACK for a push), apply, pay the energy, set the ready tick, next order. A wind-up that this order
 * did not start (left by an order list cleared elsewhere) is dropped, so a cast never skips its walk and wind-up.
 */
export function castStep(game, e, o) {
  const A = Object.hasOwn(ABILITIES, o.ab) ? ABILITIES[o.ab] : null;
  if (!A) { K.nextOrder(e); return; }
  const why = castBlock(game, e.owner, e, o.ab, o.x, o.y);
  if (why) { K.err(game, e.owner, why); K.nextOrder(e); return; }
  if (e.castAt && !o.w) e.castAt = 0;
  const self = A.kind === 'self'; // a power around the caster: no walk, no range (Shed Thorns, Flare)
  if (!e.castAt) {
    const d = self ? 0 : isqrt(dist2(e.x, e.y, o.x, o.y));
    if (d > A.range) {
      if (K.moveTo(game, e, o.x, o.y, null, A.range) && isqrt(dist2(e.x, e.y, o.x, o.y)) > A.range) { K.err(game, e.owner, 'Out of range'); K.nextOrder(e); }
      return;
    }
    e.castAt = game.tick + Math.max(1, A.cast);
    o.w = 1;
    return;
  }
  if (game.tick < e.castAt) return;
  e.castAt = 0;
  // pushed out of range during the wind-up: walk back in and wind up again (nothing is paid)
  if (!self && isqrt(dist2(e.x, e.y, o.x, o.y)) > A.range + CAST_SLACK) { o.w = 0; return; }
  e.en -= A.energy || 0;
  if (A.cd) (e.ready ||= {})[o.ab] = game.tick + A.cd;
  const tx = self ? e.x : o.x, ty = self ? e.y : o.y;
  game.events.push({ k: 'cast', ab: o.ab, id: e.id, owner: e.owner, x: e.x, y: e.y, tx, ty, r: A.radius, ...(o.auto ? { auto: 1 } : {}) });
  if (self) applySelf(game, e, A);
  else applyArea(game, e, A, o.x, o.y);
  K.nextOrder(e);
}

// ---------------------------------------------------------------- unit modes by type swap (3.10, milestone M5)
//
// Two TYPES entries linked by `mode: { to, time }` (the Jackrig and its anchored form). The switch is an order
// { k: 'mode', dir, w } at the front of the queue: it starts the switch (e.modeUntil, the until-tick, shown on the
// client; w marks the order that started it), waits `time` ticks (no move, no fire), then swaps e.t (health, shields
// and supply are the same in both forms, so recount agrees) and e.T. dir: 1 deploy, -1 pack, 0 toggle; an order whose
// direction is already the unit's form ends at once, so a queued Deploy behind a move never packs a unit that a
// pack-first already switched. A deployed form (speed 0) behaves like Hold; an order it cannot carry out where it
// stands gets a pack in front of it, and the order stays behind (game.js deployedOrder).

/** unit type t is a deployed form (never trained; reached through its mobile form's mode) */
export const isForm = (t) => TYPES[t].trainable === false;
/** the switch of a unit now: null, or { to, at } (the form it switches to and the tick it gets there) */
export const switching = (e) => (e.modeUntil ? { to: e.T.mode ? e.T.mode.to : e.t, at: e.modeUntil } : null);

/**
 * The form switch of a selection ({ t: 'cast', ab: 'mode', ids, dir?, q? }): every selected unit that has it.
 * dir 1 (the card's Deploy) only switches mobile units, -1 (Pack) only deployed ones, absent toggles each. Without
 * Queue it replaces the unit's orders (a switch the player ordered clears orders, 3.10); a unit already switching
 * the asked way keeps going, one switching the other way stops where it is (the switch had not happened yet).
 */
function selfCmd(game, seat, c, A, q) {
  if (A.effect.k !== 'mode') return;
  const dir = c.dir === 1 || c.dir === -1 ? c.dir : 0;
  for (const e of K.ownUnits(game, seat, c.ids)) {
    const T = TYPES[e.t];
    if (!T.abilities.includes(c.ab) || !T.mode || castBlock(game, seat, e, c.ab)) continue;
    if (q) {
      // queued: behind the current orders; behind a Hold in front of it, as a queued cast goes, so a Holding unit
      // switches and holds again in its new form. Behind a Patrol or Guard it would be undone at once (a patrol
      // anchors and packs by the flyers, a guard packs to follow), so it is refused with the reason
      const os = e.orders, last = os[os.length - 1];
      if (last && (last.k === 'patrol' || last.k === 'guard')) {
        K.err(game, seat, last.k === 'patrol' ? 'On patrol it anchors and packs by itself' : 'A guard needs the mobile form: use Hold');
        continue;
      }
      if (os.length >= K.orderMax) { K.err(game, seat, 'Too many orders'); continue; }
      if (last && ENDLESS.has(last.k)) os.splice(os.length - 1, 0, { k: 'mode', dir, w: 0 });
      else os.push({ k: 'mode', dir, w: 0 });
      continue;
    }
    const deployed = isForm(e.t);
    const o0 = e.orders[0];
    if (e.modeUntil && o0 && o0.k === 'mode') {
      // mid-switch: toward the asked form, keep going; else stop the switch (and every order) where it stands
      const toDeployed = isForm(T.mode.to);
      if ((dir === 1 && toDeployed) || (dir === -1 && !toDeployed)) continue;
      K.stopUnit(e);
      continue;
    }
    if ((dir === 1 && deployed) || (dir === -1 && !deployed)) continue;
    K.giveOrder(e, { k: 'mode', dir, w: 0 }, false);
  }
}

/** one tick of a form switch (see the section comment); events are pushed here, inside the step */
export function modeStep(game, e, o) {
  const M = e.T.mode;
  if (e.modeUntil && !o.w) e.modeUntil = 0; // left by an order list cleared elsewhere: start anew
  if (!M || (o.dir === 1 && isForm(e.t)) || (o.dir === -1 && !isForm(e.t))) { K.nextOrder(e); return; }
  if (!e.modeUntil) {
    e.modeUntil = game.tick + Math.max(1, M.time);
    o.w = 1;
    e.target = 0;
    game.events.push({ k: 'mode', id: e.id, owner: e.owner, x: e.x, y: e.y, t: e.t, to: M.to, at: e.modeUntil });
    return;
  }
  if (game.tick < e.modeUntil) return;
  e.modeUntil = 0;
  const from = e.t;
  K.swapType(game, e, M.to);
  game.events.push({ k: 'mode', id: e.id, owner: e.owner, x: e.x, y: e.y, t: e.t, from, done: 1 });
  K.nextOrder(e);
}

/** how near enemy flyers and ground units must be for the automatic switching (4.1), edge to edge: air within 10
 *  tiles (the anchored reach, 9, plus one; the mobile form's sight, so it never reacts to a flyer it cannot see), ground
 *  within 5. (12 tiles, the anchored sight, let a flyer out of reach park a Jackrig: M5 review.) */
export const ANCHOR_AIR = tiles(10), ANCHOR_GROUND = tiles(5);
/** a patrolling Jackrig packs this long after the last flyer left (docs/AUTOMATION.md 2.2) */
export const PACK_AFTER = sec(3);

/**
 * [air, ground, reach]: an armed enemy flyer within ANCHOR_AIR of e, an armed enemy ground unit (not a worker) within
 * ANCHOR_GROUND, an armed enemy flyer within the anchored form's weapon range. A unit's own reaction (as a unit
 * acquires a target), the same for a player's and a computer's. An anchored unit packs for ground units close when no
 * flyer is in its reach (one just outside it does not keep it planted while Skitters chew on it).
 */
export function anchorThreats(game, e) {
  let air = false, ground = false, reach = false;
  const D = TYPES[isForm(e.t) ? e.t : e.T.mode.to];
  const R = D.weapon ? D.weapon.range : 0;
  K.forNear(game, e.x, e.y, ANCHOR_AIR, (o) => {
    if ((reach && ground) || o.dead || !o.orders || o.inside || !K.enemies(game, e.owner, o.owner)) return;
    if (o.veil && hiddenFrom(o, e.owner)) return; // lying low, not detected by the team (H1)
    const T = TYPES[o.t];
    if (!T.weapon || T.tags.includes('worker')) return;
    const g = K.gap(e, o);
    if (T.air) { if (g <= ANCHOR_AIR) { air = true; if (g <= R) reach = true; } } else if (g <= ANCHOR_GROUND) ground = true;
  });
  return [air, ground, reach];
}

/**
 * The Jackrig's automatic switching (4.1): with no orders and no target (game.js idle; never on Hold, which is an
 * order), every AUTO_EVERY ticks staggered by id: a mobile unit anchors when enemy air is near and no enemy ground
 * unit is close; an anchored one packs when enemy ground units are close and no flyer is in its reach. True when a
 * switch was queued.
 */
export function autoMode(game, e) {
  if ((game.tick + e.id) % AUTO_EVERY !== 0 || e.target) return false;
  const deployed = isForm(e.t);
  const [air, ground, reach] = anchorThreats(game, e);
  if (deployed ? !(ground && !reach) : !(air && !ground)) return false;
  e.orders.push({ k: 'mode', dir: deployed ? -1 : 1, w: 0 });
  return true;
}

/**
 * A mobile Jackrig on patrol (docs/AUTOMATION.md 2.2): every AUTO_EVERY ticks, when flyers come (and no enemy ground
 * unit is close) it stops and anchors, the patrol staying behind the switch (marked `air`, for the card line). True
 * when it did. o.aw: the last tick a flyer was near (the anchored form packs PACK_AFTER after it, anchoredPatrol).
 * The switch goes in front of a full queue too (one over the cap for its second; the queue only shrinks after it).
 */
export function patrolAnchor(game, e, o) {
  if ((game.tick + e.id) % AUTO_EVERY !== 0) return false;
  const [air, ground] = anchorThreats(game, e);
  if (!air || ground) return false;
  o.aw = game.tick;
  o.bt = game.tick; // the switch is no lack of progress (auto.js stuck rule)
  e.orders.unshift({ k: 'mode', dir: 1, w: 0, air: 1 });
  e.target = 0;
  return true;
}
/** an anchored Jackrig whose order is a patrol: true while it stays anchored (a flyer near in the last PACK_AFTER;
 *  enemy ground units close with no flyer in reach pack it at once, to fight them on the move) */
export function anchoredPatrol(game, e, o) {
  if (o.aw === undefined || (game.tick + e.id) % AUTO_EVERY === 0) {
    const [air, ground, reach] = anchorThreats(game, e);
    if (ground && !reach) o.aw = -PACK_AFTER;
    else if (air) o.aw = game.tick;
    else if (o.aw === undefined) o.aw = -PACK_AFTER;
  }
  return game.tick - o.aw < PACK_AFTER;
}

/** the victims of an aimed spell: within A.radius (edge distance) of the point, by A.who, in id order */
export function victims(game, e, A, x, y) {
  const out = [];
  K.forNear(game, x, y, A.radius + TILE, (o) => {
    if (o.dead || o.owner < 0 || K.edgeDist(o, x, y) > A.radius) return;
    if (affects(game, e.owner, A, o)) out.push(o);
  });
  return out.sort((a, b) => a.id - b.id);
}
/** aimed spell A of `seat` would touch entity o (by A.who; position not checked) */
export function affects(game, seat, A, o) {
  const T = TYPES[o.t];
  switch (A.who) {
    case 'ownForgeGround': return o.owner === seat && T.kind === 'unit' && !T.air && T.faction === 'forge';
    case 'enemy': return K.enemies(game, seat, o.owner);
    case 'enemyUnits': return K.enemies(game, seat, o.owner) && T.kind === 'unit';
    // Broadside (M7): enemy ground units and structures; Shed Thorns: enemy ground units
    case 'enemyGroundAll': return K.enemies(game, seat, o.owner) && !T.air && T.kind !== 'resource';
    case 'enemyGround': return K.enemies(game, seat, o.owner) && T.kind === 'unit' && !T.air;
    default: return false;
  }
}

function applyArea(game, e, A, x, y) {
  const ef = A.effect;
  if (ef.k === 'barrage') { barrage(game, e, A, x, y); return; }
  const until = game.tick + (ef.dur || 0);
  for (const o of victims(game, e, A, x, y)) {
    if (ef.k === 'status') {
      if (ef.s === 'brace') { if (until > o.braceUntil) o.braceUntil = until; } else if (ef.s === 'rot') { if (until > o.rotUntil) o.rotUntil = until; }
    } else if (ef.k === 'sear') {
      if (until > o.searUntil) o.searUntil = until;
      // workers take half from ability effects (3.6); blast, so Brace halves it too
      const dmg = TYPES[o.t].tags.includes('worker') ? Math.floor(ef.dmg / 2) : ef.dmg;
      K.applyDamage(game, e, o, dmg, BLAST | NO_ARMOR);
    }
  }
}

// ---------------------------------------------------------------- the pinnacles' powers (Deep Tier M7, 4.1-4.3)

/** Broadside (4.1): a delayed hit (3.7) on the point, landing ef.land ticks later with the ability's damage (game.js
 *  landPower); everyone who sees the point sees its marker for the whole flight, and units can walk out of it */
function barrage(game, e, A, x, y) {
  const ef = A.effect;
  const h = { id: ++game.hitN, t0: game.tick, at: game.tick + ef.land, owner: e.owner, type: e.t, upw: 0, x, y, r: A.radius, full: A.radius,
    zone: null, sx: e.x, sy: e.y, ab: A.id };
  game.hits.push(h);
  game.events.push({ k: 'shot', fx: A.id, id: e.id, owner: e.owner, x: e.x, y: e.y, tx: x, ty: y, tid: 0, air: false, splash: A.radius, land: ef.land, hid: h.id });
}

/** the enemy units a power around e reaches (edge to edge within A.radius; ground only for 'enemyGround'), in id order */
export function aroundVictims(game, e, A) {
  const out = [], ground = A.who === 'enemyGround';
  K.forNear(game, e.x, e.y, A.radius + TILE, (o) => {
    if (o.dead || !o.orders || o.inside || o.owner < 0 || !K.enemies(game, e.owner, o.owner)) return;
    if (ground && TYPES[o.t].air) return;
    if (K.gap(e, o) <= A.radius) out.push(o);
  });
  return out.sort((a, b) => a.id - b.id);
}

/** Shed Thorns and Flare (4.2, 4.3): damage around the caster (blast; workers take half, and no light bonus), then a
 *  slow (thorns) or Seared (flare) */
function applySelf(game, e, A) {
  const ef = A.effect, until = game.tick + (ef.dur || 0);
  for (const o of aroundVictims(game, e, A)) {
    const T = TYPES[o.t], worker = T.tags.includes('worker');
    let dmg = ef.dmg + (ef.light && !worker && T.tags.includes('light') ? ef.light : 0);
    if (worker) dmg = Math.floor(dmg / 2);
    K.applyDamage(game, e, o, dmg, BLAST);
    if (o.dead) continue;
    if (ef.k === 'thorns') applySlow(game, o, ef.slow, until);
    else if (ef.k === 'flare' && until > o.searUntil) o.searUntil = until;
  }
}

/** Shed Thorns by itself (A.trigger): with no cast under way, A.trigger or more enemy ground units within its radius
 *  put the cast in front of the unit's orders (marked auto) */
function autoSelf(game, e, A) {
  const o0 = e.orders[0];
  // a cast at the front, or the player's own one queued behind other orders (M7 review: the trigger fired first and
  // the queued cast then failed on the cooldown), waits
  if ((o0 && o0.k === 'cast') || pendingCast(e, A.id) || e.modeUntil || castBlock(game, e.owner, e, A.id)) return;
  let n = 0;
  K.forNear(game, e.x, e.y, A.radius + TILE, (o) => {
    if (o.dead || !o.orders || o.inside || o.owner < 0 || TYPES[o.t].air || !K.enemies(game, e.owner, o.owner)) return;
    if (o.veil && hiddenFrom(o, e.owner)) return; // lying low, not detected (H1): no trigger (the blast still hits it)
    if (K.gap(e, o) <= A.radius) n++;
  });
  if (n >= A.trigger) e.orders.unshift({ k: 'cast', ab: A.id, x: 0, y: 0, auto: 1 });
}

/**
 * The settle record of a Gloriole (4.3), updated at each of its aura checks: it is settled once it has stayed within
 * SETTLE_SLACK of one point for SETTLE_TIME (separation's small pushes do not unsettle it) and is not on patrol
 * (docs/AUTOMATION.md 2.2: a patrolling Gloriole never covers). True when settled.
 */
export function settle(game, e) {
  const o = e.orders[0];
  const c = e.cov;
  if (!c) { e.cov = { x: e.x, y: e.y, at: game.tick }; return false; }
  if (Math.abs(e.x - c.x) > SETTLE_SLACK || Math.abs(e.y - c.y) > SETTLE_SLACK || (o && o.k === 'patrol')) { c.x = e.x; c.y = e.y; c.at = game.tick; }
  return game.tick - c.at >= SETTLE_TIME;
}
/** Gloriole e is settled now, as its last aura check found (the card and the art read this; no write) */
export const isSettled = (game, e) => !!e.cov && game.tick - e.cov.at >= SETTLE_TIME && !(e.orders && e.orders[0] && e.orders[0].k === 'patrol');

// ---------------------------------------------------------------- statuses (3.6)

/** the strongest slow on e now (percent; Braced counts as BRACE_SLOW), 0 = none */
export function slowPct(game, e) {
  let p = e.slowUntil > game.tick ? e.slowPct : 0;
  if (e.braceUntil > game.tick && BRACE_SLOW > p) p = BRACE_SLOW;
  return p;
}
/** Slow: strongest wins (higher percent, then the later end), never additive */
export function applySlow(game, e, pct, until) {
  if (e.slowUntil > game.tick && e.slowPct > pct) return;
  if (e.slowUntil > game.tick && e.slowPct === pct) { if (until > e.slowUntil) e.slowUntil = until; return; }
  e.slowPct = pct; e.slowUntil = until;
}
/** Mend amt hp per second until `until`: strongest wins, never additive */
export function applyMend(game, e, amt, until) {
  if (e.mendUntil > game.tick && e.mendAmt > amt) return;
  if (e.mendUntil > game.tick && e.mendAmt === amt) { if (until > e.mendUntil) e.mendUntil = until; return; }
  e.mendAmt = amt; e.mendUntil = until;
}
/** healing received by a Rotted target is halved (floored): Weld, Mend, Field Dock (3.6) */
export const rotHeal = (game, t, n) => (t.rotUntil > game.tick ? Math.floor(n / 2) : n);
export const seared = (game, t) => t.searUntil > game.tick;

// ---------------------------------------------------------------- automatic abilities and auras (3.5, 3.8)

/**
 * The automatic abilities and auras of unit e (TYPES[e.t].auto), every AUTO_EVERY ticks staggered by id. An automatic
 * ability that is ready picks its target by a total order and goes on its cooldown; an aura gives every unit it
 * reaches a AURA_LIFE-tick status (strongest wins, so two carriers never add up). Events are pushed here, inside step.
 */
export function autoStep(game, e) {
  if ((game.tick + e.id) % AUTO_EVERY !== 0 || e.inside) return;
  for (const ab of TYPES[e.t].auto) {
    const A = ABILITIES[ab];
    if (A.kind === 'aura') aura(game, e, A);
    else if (!(e.ready && e.ready[ab] > game.tick)) {
      // a Chapter 2 seat kit's noAutoCast (docs/CHAPTER2.md 6.5, E6: Easy's pinnacles) turns the automatic powers off
      if (A.trigger) { if (!game.players[e.owner].noAutoCast) autoSelf(game, e, A); } else autoCast(game, e, A);
    }
  }
}

function aura(game, e, A) {
  const ef = A.effect, fac = TYPES[e.t].faction, until = game.tick + AURA_LIFE;
  // Covering Light (4.3) only while the Gloriole is settled and has shields
  if (ef.k === 'cover' && (!settle(game, e) || e.sh <= 0)) return;
  // Field Dock and Covering Light (M7) reach only units with one of ef.tags (if any), never capitals
  const pick = ef.k === 'cover' || ef.tags;
  K.forNear(game, e.x, e.y, A.range + TILE, (o) => {
    if (o.dead || o.owner !== e.owner || !o.orders) return;
    if (A.who === 'ownFaction' && TYPES[o.t].faction !== fac) return;
    if (K.gap(e, o) > A.range) return;
    if (pick) {
      const tg = TYPES[o.t].tags;
      if (tg.includes('capital') || (ef.tags && !ef.tags.some((t) => tg.includes(t)))) return;
    }
    if (ef.k === 'mend') applyMend(game, o, ef.amt, until);
    else if (ef.k === 'cover') cover(game, e, A, o, until);
  });
}

/** Covered (3.8, 4.3): the lowest-id settled Gloriole in range that has shields covers o outright; a higher one takes
 *  over at its own check once that one stopped (no shields, moved, out of range) */
function cover(game, e, A, o, until) {
  if (o.coverUntil > game.tick && o.coverBy !== e.id && o.coverBy < e.id) {
    const c = K.entity(game, o.coverBy);
    if (c && !c.dead && c.sh > 0 && isSettled(game, c) && K.gap(c, o) <= A.range) return;
  }
  o.coverUntil = until;
  o.coverBy = e.id;
}

/** the target of automatic ability A for e, or null: a total order, ties to the lowest id */
export function autoTarget(game, e, A) {
  const ef = A.effect;
  let best = null;
  K.forNear(game, e.x, e.y, A.range + TILE, (o) => {
    if (o.dead || o === e || o.owner !== e.owner || !o.orders || K.gap(e, o) > A.range) return;
    const T = TYPES[o.t];
    if (ef.k === 'heal') {
      // lowest health share first
      if (o.hp >= T.hp || !ef.tags.some((t) => T.tags.includes(t))) return;
      if (best) { const a = o.hp * TYPES[best.t].hp, b = best.hp * T.hp; if (a > b || (a === b && o.id > best.id)) return; }
      best = o;
    } else if (ef.k === 'shield') {
      // the largest missing share of its shields, at least ef.min missing; a Seared target is skipped
      const miss = (T.shields || 0) - o.sh;
      if (miss < ef.min || seared(game, o)) return;
      if (best) { const B = TYPES[best.t], bm = B.shields - best.sh; const a = miss * B.shields, b = bm * T.shields; if (a < b || (a === b && o.id > best.id)) return; }
      best = o;
    }
  });
  return best;
}

function autoCast(game, e, A) {
  const t = autoTarget(game, e, A);
  if (!t) return;
  const ef = A.effect, T = TYPES[t.t];
  let n = 0;
  if (ef.k === 'heal') { n = Math.min(T.hp - t.hp, rotHeal(game, t, ef.hp)); t.hp += n; }
  else if (ef.k === 'shield') { n = Math.min(T.shields - t.sh, ef.sh); t.sh += n; } // lastHit is left alone (4.3)
  (e.ready ||= {})[A.id] = game.tick + A.cd;
  game.events.push({ k: 'heal', ab: A.id, id: e.id, tid: t.id, owner: e.owner, x: e.x, y: e.y, tx: t.x, ty: t.y, n });
}

// ---------------------------------------------------------------- support casters on patrol and guard

/** the automatic heal or aura of a support caster type (its first auto or aura ability), or null */
export function healAbility(T) {
  if (!T.support || !T.auto) return null;
  return ABILITIES[T.auto[0]];
}
/** t is someone e's heal or aura would help: an own unit (not e), wounded the way the ability mends */
export function wounded(game, e, A, t) {
  if (t.dead || t === e || t.owner !== e.owner || !t.orders) return false;
  const T = TYPES[t.t], ef = A.effect;
  if (ef.k === 'heal') return t.hp < T.hp && ef.tags.some((g) => T.tags.includes(g));
  if (ef.k === 'shield') return (T.shields || 0) - t.sh >= ef.min && !seared(game, t);
  if (ef.k === 'mend') return t.hp < T.hp && T.faction === TYPES[e.t].faction && !seared(game, t);
  return false;
}
/**
 * The wounded friend a patrolling or guarding support caster steps toward (docs/AUTOMATION.md 2.2, 2.4): the ward
 * first (when wounded), else the most wounded friend in sight but outside heal reach whose position is within `leash`
 * of (lx, ly). Lowest health share (shield share for Refrain) first, ties lowest id. Null: none.
 */
export function supportScan(game, e, A, ward, lx, ly, leash) {
  if (ward && wounded(game, e, A, ward)) return ward;
  const sight = tiles(e.T.sight);
  let best = null, bs = 0;
  K.forNear(game, e.x, e.y, sight, (t) => {
    if (!wounded(game, e, A, t) || K.gap(e, t) <= A.range || K.gap(e, t) > sight) return;
    if (isqrt(dist2(t.x, t.y, lx, ly)) > leash) return;
    const T = TYPES[t.t];
    const s = A.effect.k === 'shield' ? Math.floor((t.sh * 1000) / T.shields) : Math.floor((t.hp * 1000) / T.hp);
    if (!best || s < bs || (s === bs && t.id < best.id)) { best = t; bs = s; }
  });
  return best;
}
