// Automation for player units (docs/AUTOMATION.md 2, phase A1): Patrol and Guard orders, the group route records,
// the leash rules, Engineer repair on patrol and guard, and the per-player patrol point budget. Pure and deterministic
// like the rest of src/sim (integers only, id order, no clock or Math.random); part of the lockstep files.
//
// game.js calls in through hooks only: the two commands (patrolCmd, guardCmd), the two orders in updateUnit
// (patrolStep, guardStep), the automatic-repair branch of repair() (autoRepairStop), the route sweep every 20 ticks
// and the hash. Nothing here runs, and no state exists, in a game where nobody patrols or guards ("unused means
// identical", 8.6): every Classic recording keeps its hash.
//
// State (8.2), all integers:
//   patrol order { k: 'patrol', gid, s, ex, ey, ct, lt, lu, li, ar, bd, bt, bx, by, sk, su, rp }
//     gid: the route record; s: 0 walking, 1 fighting, 2 returning to the route, 3 waiting for the group; ex, ey: the
//     leave point (0: on the route); ct: last tick the target was in weapon range (give-up); lt, lu: the locked-out
//     target and until when; li: the leg this unit walks (-1 before its first tick); ar: the leg serial (R.lg) of its
//     last arrival (it waits there for the group); bd, bt, bx, by: best distance to
//     the point on this leg, when the unit last made progress (closer to the point, or a tile walked on a detour) and
//     where it stood then (stuck rule); sk, su: point sk-1 was skipped, shown until tick su;
//     rp: the last tick an automatic repair was held back by the ore floor
//   route record pl.routes[gid] = { pts: [[x, y]...], i, n, ft, fx, fy, lg, na, fa, wt, live }
//     i: the group's leg (the point it walks to); n: units named by the command (arrival radius); ft, fx, fy: last
//     tick and place where an armed member fought (unarmed members wait for it); lg: the leg serial (counts up from 1
//     at every advance); na: members arrived on this leg; fa: tick of the first arrival (0: none yet); wt: last tick a
//     member still walking to the point made progress; live: members walking the route (orders[0] is this patrol),
//     recounted by sweepRoutes. The leg advances when every live member has arrived, or once the first arrival waited
//     4 s with nobody else making progress for 2 s, or 30 s after the first arrival (2.1)
//   player pl.open: the route the seat's last successful new-route command made (0 after a refused one): `add` points
//     go only to it
//   guard order { k: 'guard', target, fx, fy, s, ct, lt, lu, rp }
//     fx, fy: where the ward stood when the guard last re-pathed; s: 0 following (or walking to the post),
//     1 fighting, 2 holding the post
//   repair orders pushed by automation carry auto (1 patrol or a guard's other targets: safety, cap and time-out;
//   2 a guard's ward: none of those) and until (the time-out tick, auto 1 only)
import { TILE, TPS, isqrt, dist2, clamp, sec, tiles } from './math.js';
import { TYPES, FACTIONS, CAP_REPAIRERS } from './data.js';
import { nearestWalkable, INF } from './path.js';
import { committed, committedNow, earmarks, ledgerView, govRepairOk } from './gov.js';
import { healAbility, supportScan, wounded, patrolAnchor } from './abilities.js';
import { hiddenFrom } from './veil.js';

/** route points per patrol (2.1) */
export const ROUTE_MAX = 8;
const ACQUIRE_EVERY = 4;
const SCAN_EVERY = 10; // Engineer repair scans (2.3)
const HALF = TILE / 2;
const ENDLESS = new Set(['gather', 'hold', 'guard', 'patrol']);
export const PATROL = {
  leash: 2, // tiles beyond sight: the leash circle around the leave point (2.2)
  giveUp: sec(2), // a chased target out of weapon range this long is dropped
  lockout: sec(3), // and ignored this long
  stuck: sec(6), // no progress to a point this long: skip it (2.1)
  arrive: tiles(2), // a leg ends within this distance (or the group arrival radius)
  waitR: tiles(8), // unarmed members wait while an armed groupmate this close fights
  repairR: tiles(6), // Engineer repair search radius (2.3)
  repairPct: 90, // targets at or above this health are skipped
  repairSafe: sec(3), // patrol: skip a target hit this recently
  repairOut: sec(20), // patrol: give up a repair after this long
  floor: 100, // ore floor of automatic repair: max(floor, committed)
  follow: tiles(3), // guard: follow a unit ward within this, re-path when it moved this far
  wardLeash: tiles(6), // guard: fights within this of a unit ward
  wardHit: sec(2), // guard: while the ward was hit this recently, look for attackers around the ward
  groupWait: sec(4), // the leg moves on this long after the first arrival when nobody else is making progress
  groupStall: sec(2), // (for this long)
  groupMax: sec(30), // and at the latest this long after the first arrival
  hitStop: sec(3), // an Engineer on patrol hit this recently stops repairing and starts no new repair
  healR: tiles(6), // a support caster steps toward wounded friends at most this far from where it left the route (2.2)
};

let K = null;
/** game.js hands over the internals the orders need (moveTo, engage, acquire's filters...) once at load */
export function bindAuto(kit) { K = kit; }

const d2 = (a, x, y) => dist2(a.x, a.y, x, y);
const inR = (a, x, y, r) => d2(a, x, y) <= r * r;
const friendly = (game, a, b) => a >= 0 && b >= 0 && game.players[a].team === game.players[b].team;

/**
 * Patrol point budget (2.7): distinct route points (tiles) a player may have in use, from the flow-field cache:
 * clamp(floor(cacheMax / (2 x seats)), 6, 16), 12 on a 2-player map of 128 squared or less, 10 on an 8-player one.
 */
export function pointBudget(game) {
  return clamp(Math.floor(game.P.cacheMax / (2 * game.players.length)), 6, 16);
}

/** drop route records no unit uses any more (every 20 ticks, and before a patrol command counts the budget) */
export function sweepRoutes(game) {
  let any = false;
  for (const pl of game.players) if (pl.routes) { any = true; break; }
  if (!any) return;
  const used = game.players.map(() => null);
  for (const pl of game.players) if (pl.routes) for (const g in pl.routes) pl.routes[g].live = 0;
  for (const e of game.ents) {
    if (e.dead || e.owner < 0 || !e.orders || !game.players[e.owner].routes) continue;
    for (const o of e.orders) if (o.k === 'patrol') (used[e.owner] || (used[e.owner] = new Set())).add(o.gid);
    const o0 = e.orders[0], R = o0 && o0.k === 'patrol' && game.players[e.owner].routes[o0.gid];
    if (R) R.live++; // walking this route now (not behind other orders, not on an automatic repair)
  }
  for (const pl of game.players) {
    if (!pl.routes) continue;
    const u = used[pl.seat];
    for (const g of Object.keys(pl.routes)) if (!u || !u.has(Number(g))) delete pl.routes[g];
    if (pl.open && !pl.routes[pl.open]) pl.open = 0;
    if (!Object.keys(pl.routes).length) delete pl.routes;
  }
}

const tileKey = (p) => (Math.floor(p[1] / TILE) << 12) | Math.floor(p[0] / TILE);
/** the distinct point tiles of the seat's routes */
export function usedPoints(pl) {
  const s = new Set();
  if (pl.routes) for (const g in pl.routes) for (const p of pl.routes[g].pts) s.add(tileKey(p));
  return s;
}

/** a route point: the centre of the nearest walkable tile (2.1), or null */
function snap(game, x, y) {
  const n = nearestWalkable(game.P, Math.floor(x / TILE), Math.floor(y / TILE), 12);
  return n ? [n[0] * TILE + HALF, n[1] * TILE + HALF] : null;
}

/** give an endless order (patrol, guard): Queue appends it after the finite orders, replacing a trailing endless one */
function placeEndless(e, o, q) {
  const last = e.orders[e.orders.length - 1];
  if (q && last && ENDLESS.has(last.k)) {
    if (e.orders.length === 1) { K.giveOrder(e, o, false); return; }
    e.orders.pop();
  }
  K.giveOrder(e, o, q);
}

const newPatrol = (gid) => ({ k: 'patrol', gid, s: 0, ex: 0, ey: 0, ct: 0, lt: 0, lu: 0, li: -1, ar: 0, bd: INF, bt: 0, bx: 0, by: 0, sk: 0, su: 0, rp: 0 });
const newRoute = (pts, i, n) => ({ pts, i, n, ft: 0, fx: 0, fy: 0, lg: 1, na: 0, fa: 0, wt: 0, live: 0 });
/** the group's leg moves on (arrival of the group, or a skipped point): a fresh arrival count */
function advance(R) { R.i = (R.i + 1) % R.pts.length; R.lg++; R.na = 0; R.fa = 0; }
/** a new leg (or a new start on it): the stuck rule counts from now and from here */
const newLeg = (o, e, now) => { o.bd = INF; o.bt = now; o.bx = e.x; o.by = e.y; };

/** { t: 'patrol', ids, x, y, q, add } (8.1) */
export function patrolCmd(game, seat, c, q) {
  const pl = game.players[seat];
  const add = c.add === 1 || c.add === true;
  // a refused new route leaves no route open, so the `add` points that follow it change nothing (malformed input,
  // which no client sends, changes nothing at all)
  const refuse = (msg) => { if (!add && pl.open) pl.open = 0; K.err(game, seat, msg); };
  if (game.noAuto) return refuse('Patrol is not available in this battle');
  const us = K.ownUnits(game, seat, c.ids);
  if (!us.length) return;
  const x = K.pt(game, c.x, game.map.w), y = K.pt(game, c.y, game.map.h);
  if (x === null || y === null) return;
  const p = snap(game, x, y);
  if (!p) return refuse('Cannot patrol there');
  sweepRoutes(game);
  const budget = pointBudget(game);
  const full = (n) => `Too many patrol points (${n}/${budget}): end a patrol first`;
  if (add) {
    // a following point of the route just started (2.1): only the open route, for the named units patrolling it last
    const gid = pl.open;
    let R = gid && pl.routes && pl.routes[gid];
    if (!R) return;
    const named = us.filter((e) => { const o = e.orders[e.orders.length - 1]; return o && o.k === 'patrol' && o.gid === gid; });
    if (!named.length) return;
    if (R.pts.length >= ROUTE_MAX) return K.err(game, seat, `A patrol route has at most ${ROUTE_MAX} points`);
    if (tileKey(R.pts[R.pts.length - 1]) === tileKey(p)) return;
    const used = usedPoints(pl);
    if (!used.has(tileKey(p)) && used.size + 1 > budget) return K.err(game, seat, full(used.size));
    let users = 0;
    for (const e of game.ents) if (!e.dead && e.owner === seat && e.orders) for (const o of e.orders) if (o.k === 'patrol' && o.gid === gid) { users++; break; }
    if (users > named.length) {
      // copy on write: units the command did not name keep the old route; the copy is the open route now
      const ng = ++game.gid;
      const C = newRoute(R.pts.map((q2) => q2.slice()), R.i, named.length);
      C.lg = R.lg;
      for (const e of named) {
        const o = e.orders[e.orders.length - 1];
        o.gid = ng;
        if (o.ar === R.lg) { C.na++; if (R.na) R.na--; }
        if (e.orders[0] === o) { C.live++; if (R.live) R.live--; }
      }
      if (C.na) C.fa = R.fa || game.tick;
      pl.routes[ng] = C;
      pl.open = ng;
      R = C;
    }
    R.pts.push(p);
    return;
  }
  // a new route from the group's centre to the point (the first point never extends a route)
  let sx = 0, sy = 0;
  for (const e of us) { sx += e.x; sy += e.y; }
  const c0 = snap(game, Math.trunc(sx / us.length), Math.trunc(sy / us.length)) || p;
  const pts = tileKey(c0) === tileKey(p) ? [p] : [c0, p];
  // the budget counts the routes still in use afterwards: the named units leave theirs without Queue, and with Queue
  // their trailing endless order (an old patrol) is replaced by the new route (placeEndless)
  const named = new Set(us);
  const keep = new Set();
  for (const e of game.ents) {
    if (e.dead || e.owner !== seat || !e.orders || (!q && named.has(e))) continue;
    const n = e.orders.length;
    const last = named.has(e) && n && ENDLESS.has(e.orders[n - 1].k) ? n - 1 : n;
    for (let k = 0; k < last; k++) if (e.orders[k].k === 'patrol') keep.add(e.orders[k].gid);
  }
  const after = new Set();
  for (const g of keep) if (pl.routes && pl.routes[g]) for (const pp of pl.routes[g].pts) after.add(tileKey(pp));
  const before = after.size;
  for (const pp of pts) after.add(tileKey(pp));
  if (after.size > budget) return refuse(full(before));
  const gid = ++game.gid;
  if (!pl.routes) pl.routes = {};
  const R = newRoute(pts, pts.length > 1 ? 1 : 0, us.length);
  pl.routes[gid] = R;
  for (const e of us) {
    const o = newPatrol(gid);
    placeEndless(e, o, q);
    if (e.orders[0] === o) R.live++;
  }
  pl.open = gid;
}

/** { t: 'guard', ids, target, q } (8.1): an own or allied unit or structure, alive, not the unit itself */
export function guardCmd(game, seat, c, q) {
  if (game.noAuto) return K.err(game, seat, 'Guard is not available in this battle');
  const tgt = Number.isInteger(c.target) && c.target > 0 ? K.entity(game, c.target) : null;
  if (!tgt || tgt.owner < 0 || !friendly(game, seat, tgt.owner) || TYPES[tgt.t].kind === 'resource') return;
  for (const e of K.ownUnits(game, seat, c.ids)) {
    if (e === tgt) continue;
    placeEndless(e, { k: 'guard', target: tgt.id, fx: tgt.x, fy: tgt.y, s: 0, ct: 0, lt: 0, lu: 0, rp: 0 }, q);
  }
}

/**
 * A computer player takes the seat over (a leaver, or a caretaker for a lost connection): its patrols, guards and
 * their automatic repairs end, so the computer, which re-tasks only idle units, puts those workers back to work and
 * those units into its army. Nothing changes for a seat without them (AI hashes stay as they were).
 */
export function dropAuto(game, seat) {
  const pl = game.players[seat];
  for (const e of game.ents) {
    if (e.dead || e.owner !== seat || !e.orders || !e.orders.some((o) => o.k === 'patrol' || o.k === 'guard')) continue;
    const first = e.orders[0];
    const rest = e.orders.filter((o) => o.k !== 'patrol' && o.k !== 'guard' && !o.auto);
    e.orders.length = 0;
    for (const o of rest) e.orders.push(o);
    if (e.orders[0] !== first) { e.target = 0; e.arrived = false; e.stuck = 0; if (e.castAt) e.castAt = 0; if (!e.orders.length) { e.anchorX = e.x; e.anchorY = e.y; } }
  }
  if (pl.open) pl.open = 0;
  sweepRoutes(game);
}

// ---------------------------------------------------------------- per tick

/** the group arrival radius of a route (as moveTo's for a group move), at least PATROL.arrive */
const arriveR = (R) => Math.max(PATROL.arrive, Math.floor((isqrt(R.n) * TILE * 6) / 10));

/**
 * best enemy target for armed e within r (edge distance from e, or from `around` when given), whose centre lies inside
 * the leash circle (lx, ly, leash), skipping the locked-out target: acquire()'s scoring and tie-break otherwise
 */
function leashAcquire(game, e, r, around, lx, ly, leash, lt, lu) {
  if (game.prof) game.prof.acquire++;
  let best = null, bs = INF;
  const minR = e.T.weapon.min;
  const cx = around ? around.x : e.x, cy = around ? around.y : e.y;
  const lock = game.tick < lu ? lt : 0;
  K.forNear(game, cx, cy, r, (o) => {
    if (o.dead || o.id === lock || !K.enemies(game, e.owner, o.owner) || !K.canHit(e, o)) return;
    const d = K.gap(e, o);
    if (d < minR) return;
    if (around ? K.edgeDist(o, cx, cy) > r : d > r) return;
    if (leash < INF && !inR(o, lx, ly, leash)) return;
    const T = TYPES[o.t];
    let s = d;
    if (!T.weapon || T.tags.includes('worker')) s += tiles(3);
    if (T.kind === 'building' && !T.weapon) s += tiles(6);
    if ((s < bs || (s === bs && o.id < best.id)) && !K.outOfReach(game, e, o)) { bs = s; best = o; }
  });
  return best;
}

/**
 * The fight of an armed patroller or guard with the leash rules (2.2): o.ex/ey (patrol) or the ward (guard) is the
 * leash centre. Returns true while the unit is busy fighting (the caller does not walk).
 *   lx, ly, leash: the leash circle; around: search for attackers around this entity instead of e (a guard's ward
 *   under fire), first within `near` when given (the cheaper search finds the close attackers), then within the
 *   leash; returning: only targets already in weapon range
 */
function fight(game, e, o, lx, ly, leash, around, returning, near = 0) {
  const w = e.T.weapon;
  const now = game.tick;
  let t = e.target ? K.entity(game, e.target) : null;
  if (t && (!K.canHit(e, t) || !K.enemies(game, e.owner, t.owner) || K.outOfReach(game, e, t))) t = null;
  if (t) {
    const inRange = K.gap(e, t) <= w.range;
    if (inRange) o.ct = now;
    else if (returning || !inR(t, lx, ly, leash) || now - o.ct > PATROL.giveUp) {
      // out of reach: it left the leash circle, or ran for 2 s, or the unit is walking back: drop and lock it out
      o.lt = t.id; o.lu = now + PATROL.lockout;
      t = null;
      e.target = 0;
      return false;
    }
  }
  if (!t) {
    e.target = 0; // a dead or lost target is not shown as one (the card's "under fire, cannot reach attacker")
    if ((now + e.id) % ACQUIRE_EVERY !== 0) return o.s === 1; // between looks a fighter stays put
    t = returning ? leashAcquire(game, e, w.range, null, 0, 0, INF, o.lt, o.lu)
      : (around && near > 0 && near < leash && leashAcquire(game, e, near, around, lx, ly, near, o.lt, o.lu))
        || leashAcquire(game, e, around ? leash : tiles(e.T.sight), around, lx, ly, leash, o.lt, o.lu);
    if (!t) return false;
    o.ct = now;
  }
  e.target = t.id;
  if (!K.engage(game, e, t)) { e.target = 0; return false; }
  return true;
}

/**
 * Siege units (Deep Tier M6: Breaker, Sower, the Heliostat in either form; docs/AUTOMATION.md 2.2) on patrol or guard
 * never chase: they take targets within weapon range + 1 tile only, stop where they are to fire at a target in range,
 * walk on (the caller) while the target is not yet in range, and drop a target inside their minimum range or beyond
 * range + 1 (locked out like a leash drop). Returns true while firing (the caller does not walk).
 */
export const SIEGE = new Set(Object.keys(TYPES).filter((t) => {
  const T = TYPES[t];
  if (T.kind !== 'unit' || !T.weapon) return false;
  return T.weapon.siege || (!!T.mode && !!TYPES[T.mode.to].weapon && TYPES[T.mode.to].weapon.siege);
}));
function siegeFight(game, e, o) {
  const w = e.T.weapon;
  const now = game.tick;
  const look = w.range + TILE;
  let t = e.target ? K.entity(game, e.target) : null;
  if (t && (!K.canHit(e, t) || !K.enemies(game, e.owner, t.owner))) t = null;
  if (t) {
    const g = K.gap(e, t);
    if (g < w.min || g > look) { o.lt = t.id; o.lu = now + PATROL.lockout; t = null; }
  }
  if (!t) {
    e.target = 0;
    if ((now + e.id) % ACQUIRE_EVERY !== 0) return false;
    t = leashAcquire(game, e, look, null, 0, 0, INF, o.lt, o.lu);
    if (!t) return false;
  }
  e.target = t.id;
  if (K.gap(e, t) > w.range) return false; // not yet in reach: walk on along the route
  if (e.cd === 0) K.fire(game, e, t);
  return true;
}

/** an Engineer (a worker that stays to build) */
const repairer = (game, e) => K.isWorker(e) && FACTIONS[game.players[e.owner].faction].build === 'stay';

export { committed };
/** for tests (H1): the Engineer's threat check */
export const _autoTest = { threatened: (game, e, t) => threatened(game, e, t) };
/**
 * Automatic repair paid by you stops (silently) while the bank is below this (2.3): max(100, your walking builds) on
 * your free money, so it never spends what your bases hold (their earmarks, A2) nor what your builders still need.
 * Sim only (committed once per tick, ledgers clamped); the HUD reads repairFloorView.
 */
export const repairFloor = (game, seat) => Math.max(PATROL.floor, committedNow(game, seat)) + earmarks(game, game.players[seat]);
/** repairFloor for the HUD: no cache, no writes */
export const repairFloorView = (game, seat) => Math.max(PATROL.floor, committed(game, seat)) + ledgerView(game, seat).ore;
/** may Engineer e's automatic repair go on: a base's Engineer pays from its funds, any other from your free money */
const floorOk = (game, e) => { const b = govRepairOk(game, e); return b === null ? game.players[e.owner].ore >= repairFloor(game, e.owner) : b; };

/** an armed enemy the seat's team can see within PATROL.repairR of t (seen by t or e: the fog formula, 4.3) */
function threatened(game, e, t) {
  let hit = false;
  const ts = (t.T || TYPES[t.t]).sight || 0, es = e.T.sight || 0;
  const ttx = Math.floor(t.x / TILE), tty = Math.floor(t.y / TILE), etx = Math.floor(e.x / TILE), ety = Math.floor(e.y / TILE);
  const sees = (ox, oy, sx, sy, r) => (ox - sx) * (ox - sx) + (oy - sy) * (oy - sy) <= r * r + r;
  K.forNear(game, t.x, t.y, PATROL.repairR, (o) => {
    if (hit || o.dead || !K.enemies(game, e.owner, o.owner) || !(o.T || TYPES[o.t]).weapon || K.isWorker(o)) return;
    if (o.veil && hiddenFrom(o, e.owner)) return; // lying low, not detected by the team (H1)
    if (!inR(o, t.x, t.y, PATROL.repairR)) return;
    const ox = Math.floor(o.x / TILE), oy = Math.floor(o.y / TILE);
    if (sees(ox, oy, ttx, tty, ts) || sees(ox, oy, etx, ety, es)) hit = true;
  });
  return hit;
}

/** below repairPct of full health */
const worn = (t) => t.hp * 100 < TYPES[t.t].hp * PATROL.repairPct;
/** Shaken by siege fire (Deep Tier M6, docs/ADVANCED.md 3.6): no repair can start on it (2.3) */
const shaken = (game, t) => t.shakeUntil > game.tick;

/**
 * Engineer repair on patrol or guard (2.3): every SCAN_EVERY ticks. A guard's ward first (no safety rule, cap or
 * time-out), then the most worn own structure or machine within PATROL.repairR (not hit in the last 3 s, no visible
 * armed enemy near it, at most 2 automatic repairers on a structure or 1 on a unit). Pushes a repair in front of the
 * patrol or guard and returns true; below the ore floor it pushes nothing and marks o.rp (the card's status line).
 */
function repairScan(game, e, o, ward) {
  if (e.orders.length >= 16) return false;
  const now = game.tick;
  const floor = () => floorOk(game, e);
  if (ward && K.canRepair(game, e, ward) && worn(ward) && !shaken(game, ward)) {
    if (!floor()) { o.rp = now; return false; }
    e.orders.unshift({ k: 'repair', target: ward.id, auto: 2, until: 0 });
    e.target = 0;
    return true;
  }
  if (now - e.lastHit < PATROL.hitStop) return false; // an Engineer under fire starts no other repair
  let best = null;
  const held = new Map(); // target id -> automatic repairers on it
  const all = new Map(); // target id -> every repairer on it (a capital takes at most 2, Deep Tier M7)
  K.forNear(game, e.x, e.y, PATROL.repairR * 2, (t) => {
    if (t.dead || t.owner !== e.owner) return;
    const o0 = t.orders && t.orders[0];
    if (o0 && o0.k === 'repair') { all.set(o0.target, (all.get(o0.target) || 0) + 1); if (o0.auto) held.set(o0.target, (held.get(o0.target) || 0) + 1); }
  });
  K.forNear(game, e.x, e.y, PATROL.repairR, (t) => {
    if (t.dead || t === ward || !K.canRepair(game, e, t) || !worn(t) || !inR(t, e.x, e.y, PATROL.repairR + (TYPES[t.t].size ? TYPES[t.t].size[0] * HALF : 0))) return;
    if (now - t.lastHit < PATROL.repairSafe || shaken(game, t)) return;
    if ((held.get(t.id) || 0) >= (TYPES[t.t].kind === 'building' ? 2 : 1)) return;
    // the capital repair cap (docs/ADVANCED.md 3.11): a capital (or a Chapter 2 objective) with 2 repairers already is
    // skipped (a third would wait)
    if ((all.get(t.id) || 0) >= CAP_REPAIRERS && (TYPES[t.t].tags.includes('capital') || TYPES[t.t].tags.includes('objective'))) return;
    // lowest health share first, ties by lowest id (never by visiting order)
    if (best) {
      const a = t.hp * TYPES[best.t].hp, b = best.hp * TYPES[t.t].hp;
      if (a > b || (a === b && t.id > best.id)) return;
    }
    if (threatened(game, e, t)) return;
    best = t;
  });
  if (!best) return false;
  if (!floor()) { o.rp = now; return false; }
  e.orders.unshift({ k: 'repair', target: best.id, auto: 1, until: now + PATROL.repairOut });
  e.target = 0;
  return true;
}

/**
 * repair() asks this before a tick of an automatic repair: true when it must end, silently (no `err`, 2.3): a patrol
 * repair at its time-out, as soon as the Engineer is hit, or (checked every 10 ticks) once an armed enemy comes near
 * the target; any automatic repair when the bank is below the ore floor (checked on the paying ticks).
 */
export function autoRepairStop(game, e, o) {
  if (o.auto === 1 && (game.tick >= o.until || game.tick - e.lastHit < PATROL.hitStop)) return true;
  if (game.tick % 10 !== 0) return false;
  if (o.auto === 1) { const t = K.entity(game, o.target); if (t && threatened(game, e, t)) return true; }
  if (floorOk(game, e)) return false;
  const next = e.orders[1];
  if (next && (next.k === 'patrol' || next.k === 'guard')) next.rp = game.tick;
  return true;
}

/**
 * The setting "Idle Engineers repair nearby" (3.1): an Engineer with no orders looks every 10 ticks (staggered by id)
 * for own structures and machines within 6 tiles to repair, under the patrol rules of 2.3 (90 %, not under fire, no
 * visible armed enemy near, the repairer cap, the 20 s time-out, the ore floor).
 */
export function idleRepair(game, e) {
  if ((game.tick + e.id) % SCAN_EVERY !== 0 || e.inside || !repairer(game, e)) return;
  repairScan(game, e, { rp: 0 }, null);
}

/**
 * A support caster (Fitter, Grafter, Cantor: Deep Tier M4) on patrol or guard (2.2, 2.4): every SCAN_EVERY ticks, a
 * wounded friend in sight but outside the reach of its automatic heal or aura, within PATROL.healR of (lx, ly), or the
 * ward first; then it steps toward that friend until it is in reach and stays while the friend is still wounded. The
 * heal itself fires on its own (abilities.js autoStep). It never chases enemies, and casts no aimed spell. Returns true
 * while busy with a friend (the caller does not walk).
 */
function supportStep(game, e, o, ward, lx, ly) {
  const A = healAbility(TYPES[e.t]);
  if (!A) return false;
  let t = o.ht ? K.entity(game, o.ht) : null;
  if (t && (!wounded(game, e, A, t) || !inR(t, lx, ly, PATROL.healR))) t = null;
  if (!t && (game.tick + e.id) % SCAN_EVERY === 0) t = supportScan(game, e, A, ward, lx, ly, PATROL.healR);
  o.ht = t ? t.id : 0;
  if (!t) return false;
  const reach = Math.max(HALF, A.range - HALF);
  if (K.gap(e, t) > reach) K.moveTo(game, e, t.x, t.y, null, reach + TYPES[t.t].radius);
  return true;
}

/** one tick of a patrol order (2.1, 2.2) */
export function patrolStep(game, e, o) {
  const now = game.tick;
  const pl = game.players[e.owner];
  const R = pl.routes && pl.routes[o.gid];
  if (!R) { K.nextOrder(e); return; }
  if (o.li < 0) { o.li = R.i; newLeg(o, e, now); }
  if (R.i !== o.li) {
    // the group's leg moved on: a queued order runs at the end of a leg (2.1)
    if (e.orders.length > 1) { K.nextOrder(e); return; }
    o.li = R.i; newLeg(o, e, now);
    if (o.s === 3) o.s = 0;
  }
  const P = R.pts[R.i];
  const worker = K.isWorker(e);
  const support = !!e.T.support; // a caster heals and never chases enemies on patrol (2.2)
  const armed = !!e.T.weapon && !worker && !support;
  if (worker && (now + e.id) % SCAN_EVERY === 0 && repairer(game, e) && repairScan(game, e, o, null)) { o.s = 0; return; }
  if (support) {
    if (supportStep(game, e, o, null, o.ex || e.x, o.ey || e.y)) {
      if (!o.ex) { o.ex = e.x; o.ey = e.y; } // the leave point, as for a fight
      o.s = 1; o.bt = now;
      return;
    }
    if (o.s === 1) o.s = o.ex ? 2 : 0;
  }
  // a mobile Jackrig stops and anchors when flyers come (2.2; the anchored form packs 3 s after they left, game.js)
  if (e.T.mode && e.T.mode.auto && patrolAnchor(game, e, o)) return;
  if (armed && SIEGE.has(e.t)) {
    // siege on patrol (2.2): stops on the route to fire, never leaves it, so no leave point
    if (siegeFight(game, e, o)) { o.s = 1; o.bt = now; R.ft = now; R.fx = e.x; R.fy = e.y; return; }
    if (o.s === 1) o.s = 0;
  } else if (armed) {
    const returning = o.s === 2;
    const leash = tiles(e.T.sight + PATROL.leash);
    const lx = o.ex || e.x, ly = o.ey || e.y;
    if (fight(game, e, o, lx, ly, leash, null, returning)) {
      if (!o.ex) { o.ex = e.x; o.ey = e.y; } // the leave point: set when it leaves the route, kept through a chain
      o.s = 1; o.bt = now;
      R.ft = now; R.fx = e.x; R.fy = e.y;
      return;
    }
    if (o.s === 1) o.s = o.ex ? 2 : 0;
  } else if (R.ft && now - R.ft <= 2 && inR(e, R.fx, R.fy, PATROL.waitR)) {
    // unarmed members do not walk on alone into the next ambush while the group fights nearby (2.2)
    o.s = 3; o.bt = now;
    return;
  } else if (o.s === 3) o.s = 0;
  const d = isqrt(d2(e, P[0], P[1]));
  if (d <= arriveR(R)) {
    o.ex = 0; o.ey = 0;
    if (R.pts.length > 1) {
      // the group waits at the point (2.1): the leg moves on when every member walking the route has arrived, or when
      // the first arrival has waited 4 s and nobody else made progress for 2 s (the others fight, or are stuck), or
      // at the latest 30 s after the first arrival
      if (o.ar !== R.lg) { o.ar = R.lg; R.na++; if (!R.fa) R.fa = now; }
      const waited = now - R.fa;
      if (R.na >= R.live || (waited >= PATROL.groupWait && now - R.wt >= PATROL.groupStall) || waited >= PATROL.groupMax) {
        advance(R); o.li = R.i; newLeg(o, e, now);
        o.s = 0;
      } else if (e.orders.length === 1) { o.s = 3; o.bt = now; } // waiting for group
    } else if (o.s === 2) o.s = 0;
    // a queued order runs at the end of the leg; the unit's arrival still counts for the group
    if (e.orders.length > 1) K.nextOrder(e);
    return;
  }
  // back on the route: as close to the point as where it left it (or at the leave point)
  if (o.ex && (d <= isqrt(dist2(o.ex, o.ey, P[0], P[1])) + TILE || inR(e, o.ex, o.ey, PATROL.arrive))) { o.ex = 0; o.ey = 0; o.s = 0; }
  if (o.s === 3) o.s = 0; // pushed off the point while waiting: walk back to it
  if (d + tiles(0.5) < o.bd) { o.bd = d; o.bt = now; o.bx = e.x; o.by = e.y; R.wt = now; }
  else if (!inR(e, o.bx, o.by, TILE)) { o.bt = now; o.bx = e.x; o.by = e.y; R.wt = now; } // a tile walked on a detour round a wall
  else if (now - o.bt > PATROL.stuck) {
    // no progress for 6 s: skip the point and say so (a patrol never freezes and never skips silently)
    o.sk = R.i + 1; o.su = now + PATROL.stuck;
    advance(R); o.li = R.i; newLeg(o, e, now);
    return;
  }
  K.moveTo(game, e, P[0], P[1], null);
}

/** one tick of a guard order (2.4) */
export function guardStep(game, e, o) {
  const now = game.tick;
  const W = K.entity(game, o.target);
  if (!W || W.owner < 0 || !friendly(game, e.owner, W.owner)) { K.nextOrder(e); return; } // the ward is gone: stand
  if (e.orders.length > 1) { K.nextOrder(e); return; } // a queued order runs now
  const TW = TYPES[W.t];
  const bld = TW.kind === 'building';
  const post = bld ? tiles(TW.sight) : PATROL.wardLeash;
  const worker = K.isWorker(e);
  if (worker && (now + e.id) % SCAN_EVERY === 0 && repairer(game, e) && repairScan(game, e, o, W)) { o.s = 0; return; }
  // a support caster heals the ward first, then friends near it, and never chases enemies (2.4)
  if (e.T.support) { if (supportStep(game, e, o, W, W.x, W.y)) { o.s = 1; return; } if (o.s === 1) o.s = 0; }
  else if (e.T.weapon && !worker && SIEGE.has(e.t)) {
    // siege on guard: fires at what comes within its reach + 1 and never chases (2.2, 2.4)
    if (siegeFight(game, e, o)) { o.s = 1; return; }
    if (o.s === 1) o.s = 0;
  } else if (e.T.weapon && !worker) {
    // while the ward is under fire, attackers around it within the post or the guard's sight + 2 (whichever is more):
    // a Walker shooting a unit ward from 7 tiles is answered
    const underFire = now - W.lastHit < PATROL.wardHit;
    const leash = underFire ? Math.max(post, tiles(e.T.sight + PATROL.leash)) : post;
    if (fight(game, e, o, W.x, W.y, leash, underFire ? W : null, false, post)) { o.s = 1; return; }
    if (o.s === 1) o.s = 0;
  }
  if (bld) {
    // hold the post: walk in close, stay anywhere inside the post radius, walk back in when outside it
    const g = K.edgeDist(W, e.x, e.y);
    if (o.s === 2 && g > post) o.s = 0;
    if (o.s !== 2) {
      if (g <= tiles(2.5)) { o.s = 2; return; }
      const [w, h] = TW.size;
      K.moveToRect(game, e, W.tx, W.ty, w, h, tiles(2));
    }
    return;
  }
  // a unit ward: follow within 3 tiles, re-path only when it moved more than 3 tiles
  if (inR(e, W.x, W.y, PATROL.follow)) { o.s = 2; return; }
  o.s = 0;
  // a guard behind a ward on the move heads where the ward is going: the ward's own flow field, already cached, and
  // one goal for every guard of it (a goal at the ward every 3 tiles would build a new field each time)
  const g = wardGoal(game, W);
  if (g && isqrt(d2(e, g[0], g[1])) > isqrt(d2(W, g[0], g[1])) + TILE) { K.moveTo(game, e, g[0], g[1], null, tiles(2)); return; }
  // re-path when the ward moved more than 3 tiles, or when the guard reached the old spot and the ward is not there
  if (!inR(W, o.fx, o.fy, PATROL.follow) || inR(e, o.fx, o.fy, tiles(2.5))) { o.fx = W.x; o.fy = W.y; }
  K.moveTo(game, e, o.fx, o.fy, null, tiles(2));
}

/** where a moving unit ward is going: its move or attack-move point, or the point its patrol walks to; else null */
function wardGoal(game, W) {
  const w = W.orders && W.orders[0];
  if (!w) return null;
  if ((w.k === 'move' || w.k === 'amove') && Number.isInteger(w.x)) return [w.x, w.y];
  if (w.k === 'patrol') {
    const routes = game.players[W.owner].routes, R = routes && routes[w.gid];
    return R ? R.pts[R.i] : null;
  }
  return null;
}

/** the hash of the automation state (8.2, 8.6): a player's routes; nothing when it has none */
export function hashRoutes(h, hmix, p) {
  if (!p.routes) return h;
  for (const g in p.routes) {
    const R = p.routes[g];
    h = hmix(h, 0x7a0000 + R.pts.length);
    h = hmix(h, Number(g));
    h = hmix(h, R.i);
  }
  return h;
}

export { TPS };
