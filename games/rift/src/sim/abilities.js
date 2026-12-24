// Unit abilities (docs/ADVANCED.md 3.4-3.8, milestone M4): the validation every caster, the command card and the
// computer players share, the `cast` command and order, automatic abilities, auras and statuses. Pure and
// deterministic like the rest of the simulation: integers only, no clock, no Math.random; victims gathered through
// the spatial hash are sorted by id before anything is applied, and target choice is a total order (ties: lowest id).
// The numbers live in ABILITIES (data.js); this file holds the rules. game.js hands its internals over once (bindAbilities).
import { ABILITIES, TYPES } from './data.js';
import { TPS, TILE, tiles, isqrt, dist2 } from './math.js';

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

let K = null;
/** game.js internals (entity, forNear, gap, edgeDist, enemies, applyDamage, moveTo, giveOrder, nextOrder, err, pt,
 *  ownUnits, orderMax: the order queue's length cap) */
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
  if (A.kind === 'auto' || A.kind === 'aura') return `${A.name} works by itself`;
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
  if (!e.castAt) {
    const d = isqrt(dist2(e.x, e.y, o.x, o.y));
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
  if (isqrt(dist2(e.x, e.y, o.x, o.y)) > A.range + CAST_SLACK) { o.w = 0; return; }
  e.en -= A.energy || 0;
  if (A.cd) (e.ready ||= {})[o.ab] = game.tick + A.cd;
  game.events.push({ k: 'cast', ab: o.ab, id: e.id, owner: e.owner, x: e.x, y: e.y, tx: o.x, ty: o.y, r: A.radius });
  applyArea(game, e, A, o.x, o.y);
  K.nextOrder(e);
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
    default: return false;
  }
}

function applyArea(game, e, A, x, y) {
  const ef = A.effect;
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
    else if (!(e.ready && e.ready[ab] > game.tick)) autoCast(game, e, A);
  }
}

function aura(game, e, A) {
  const ef = A.effect, fac = TYPES[e.t].faction, until = game.tick + AURA_LIFE;
  K.forNear(game, e.x, e.y, A.range + TILE, (o) => {
    if (o.dead || o.owner !== e.owner || !o.orders) return;
    if (A.who === 'ownFaction' && TYPES[o.t].faction !== fac) return;
    if (K.gap(e, o) > A.range) return;
    if (ef.k === 'mend') applyMend(game, o, ef.amt, until);
  });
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
