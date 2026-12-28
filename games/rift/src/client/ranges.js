// Weapon range rings (client only, pure geometry plus one draw helper), and which rings a frame draws: the menu
// setting (ringLayers), the towers a side knows (knownTowers), a placement inside one's reach (towerReaching) and the
// sight ring's radius, and the Deep Tier detection ring's (docs/DESIGN.md 4, Range rings; docs/AUTOMATION.md 4.4).
//
// The sim measures reach edge to edge (game.js gap/edgeDist): a unit hits a target once the target's edge is within
// weapon.range of the unit's own edge, and a tower (towerFire) once the target's edge is within weapon.range plus half
// its footprint width of its centre. So a ring of radius range + own radius (a tower: half its width) round the
// attacker's centre is exact: a target is in reach as soon as any part of it is inside.
// Several rings are drawn as one outline (their union), so a selected group reads as one area, not a pile of circles.
import { TYPES } from '../sim/data.js';
import { TILE } from '../sim/math.js';
import { detectReach, VEIL } from '../sim/veil.js';

/** Weapons shorter than this (melee: workers, Skitters, Thrashers) get no ring: it would hide under the unit. */
export const MIN_RING = TILE;
/** At most this many rings in one union (a box over a huge army): the rest are left out. */
export const MAX_RINGS = 160;

/** the type behind `x`: a type id, or an entity ({ t } with its effective type e.T, docs/ADVANCED.md 3.1, when it has one) */
const typeOfX = (x) => (typeof x === 'string' ? TYPES[x] : x && (x.T || TYPES[x.t]));

/** The ring radius in tiles (range + own radius or half width) of a type id or an entity (its research included), or 0
 *  when it has none worth drawing. */
export function ringTiles(t) {
  const T = typeOfX(t);
  if (!T || !T.weapon || T.weapon.range < MIN_RING) return 0;
  return (T.weapon.range + (T.size ? (T.size[0] * TILE) / 2 : T.radius || 0)) / TILE;
}

const TAU = Math.PI * 2;

/**
 * The visible outline of the union of circles [{x, y, r}]: a list of arcs {i, a0, a1} (circle index, start and end
 * angle in radians, a0 < a1, measured like canvas arc; a0 may be negative for an arc through angle 0). A circle inside another contributes nothing; of two identical
 * circles only the first is kept.
 */
export function unionArcs(circles) {
  const out = [];
  const n = circles.length;
  const near = new Int32Array(8);
  const nearD = new Float64Array(8);
  for (let i = 0; i < n; i++) {
    const c = circles[i];
    if (!(c.r > 0)) continue;
    // fast path for the inside of a dense group: the nearest circle in each of the 8 directions usually covers the
    // whole outline already (a close neighbour hides nearly half of it). Only if they do not, every circle is tested.
    if (n > 8) {
      near.fill(-1);
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const o = circles[j];
        if (!(o.r > 0)) continue;
        const dx = o.x - c.x, dy = o.y - c.y, d2 = dx * dx + dy * dy;
        if (d2 === 0 || d2 >= (c.r + o.r) * (c.r + o.r)) continue;
        const k = (dx >= 0 ? 0 : 4) + (dy >= 0 ? 0 : 2) + (Math.abs(dx) >= Math.abs(dy) ? 0 : 1);
        if (near[k] < 0 || d2 < nearD[k]) { near[k] = j; nearD[k] = d2; }
      }
      const few = [];
      for (let k = 0; k < 8; k++) if (near[k] >= 0) few.push(near[k]);
      if (few.length >= 3 && gaps(circles, i, few) === null) continue;
    }
    const all = [];
    for (let j = 0; j < n; j++) if (j !== i) all.push(j);
    const mine = gaps(circles, i, all);
    if (mine) for (const a of mine) out.push(a);
  }
  return out;
}

/** The arcs of circle i outside the circles `others` (indices), [] when it has none, null when it is hidden. */
function gaps(circles, i, others) {
  const c = circles[i];
  const cover = [];
  for (const j of others) {
    const o = circles[j];
    if (!(o.r > 0)) continue;
    const dx = o.x - c.x, dy = o.y - c.y;
    const d2 = dx * dx + dy * dy;
    if (d2 >= (c.r + o.r) * (c.r + o.r)) continue; // apart (or touching)
    const d = Math.sqrt(d2);
    if (d + c.r <= o.r) {
      // c lies inside o; identical circles: the lower index stays
      if (d + o.r <= c.r && j > i) continue;
      return null;
    }
    if (d + o.r <= c.r) continue; // o lies inside c
    const mid = Math.atan2(dy, dx);
    const half = Math.acos(Math.max(-1, Math.min(1, (c.r * c.r + d2 - o.r * o.r) / (2 * c.r * d))));
    let a = mid - half;
    a -= Math.floor(a / TAU) * TAU; // onto [0, 2π)
    const b = a + 2 * half;
    if (b > TAU) cover.push(a, TAU, 0, b - TAU); else cover.push(a, b);
  }
  if (!cover.length) return [{ i, a0: 0, a1: TAU }];
  // sort the covered intervals by start (indices into the flat list), merge them, and keep the gaps
  const m = cover.length >> 1;
  const order = new Uint32Array(m);
  for (let k = 0; k < m; k++) order[k] = k;
  order.sort((p, q) => cover[2 * p] - cover[2 * q]);
  const mine = [];
  let at = 0;
  for (let k = 0; k < m; k++) {
    const s = cover[2 * order[k]], e = cover[2 * order[k] + 1];
    if (s > at + 1e-9) mine.push({ i, a0: at, a1: s });
    if (e > at) at = e;
  }
  if (at < TAU - 1e-9) mine.push({ i, a0: at, a1: TAU });
  if (!mine.length) return null;
  // a gap running through angle 0 is one arc, not two: start it below 0
  if (mine.length > 1 && mine[0].a0 === 0 && mine[mine.length - 1].a1 === TAU) {
    const last = mine.pop();
    mine[0].a0 = last.a0 - TAU;
  }
  return mine;
}

/**
 * Draw one union of rings. circles: [{x, y, r}] in screen px. style: { color, fill (alpha of the inside tint, 0 for
 * none), alpha (outline), lw (px), dash (true for a dashed outline) }. Pass `part` 'fill' or 'line' to draw only the
 * tint (under the entities) or only the outline (over them); arcs may be passed in to reuse one computation.
 */
export function drawRings(ctx, circles, style, part, arcs) {
  if (!circles.length) return arcs;
  if (part !== 'line' && style.fill > 0) {
    // one path of whole circles, all clockwise: the nonzero fill tints the union once, overlaps do not stack up
    ctx.beginPath();
    for (const c of circles) { ctx.moveTo(c.x + c.r, c.y); ctx.arc(c.x, c.y, c.r, 0, TAU); }
    ctx.globalAlpha = style.fill;
    ctx.fillStyle = style.color;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  if (part === 'fill') return arcs;
  arcs = arcs || unionArcs(circles);
  if (!arcs.length) return arcs;
  ctx.beginPath();
  for (const a of arcs) {
    const c = circles[a.i];
    ctx.moveTo(c.x + c.r * Math.cos(a.a0), c.y + c.r * Math.sin(a.a0));
    ctx.arc(c.x, c.y, c.r, a.a0, a.a1);
  }
  if (style.dash) ctx.setLineDash([style.lw * 4, style.lw * 3]);
  ctx.globalAlpha = (style.alpha ?? 0.9) * 0.45;
  ctx.strokeStyle = '#000';
  ctx.lineWidth = style.lw + 2;
  ctx.stroke();
  ctx.globalAlpha = style.alpha ?? 0.9;
  ctx.strokeStyle = style.color;
  ctx.lineWidth = style.lw;
  ctx.stroke();
  if (style.dash) ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  return arcs;
}

// ---------------------------------------------------------------- which rings, and the settings

/** A structure with a ranged weapon (a tower): it gets a ring in the Alt view and counts as a threat to a placement. */
export const isArmedStructure = (t) => !!(TYPES[t] && TYPES[t].kind === 'building' && ringTiles(t) > 0);

/** Where vision.js centres an entity's sight (sub-tile units, per axis): the centre of the tile it stands on, not
 *  its exact position (a 2x2 tower's centre is a tile corner; its vision circle is centred half a tile right and down).
 *  Use the sim position: the fog moves in whole tiles, so the ring should too. */
export const sightCentre = (v) => (Math.floor(v / TILE) + 0.5) * TILE;

/**
 * The sight ring radius of entity type `t` in tiles: the edge of the vision circle (vision.js reveals every tile
 * whose centre offset dx² + dy² ≤ r² + r), and a structure still being built sees at most 4 tiles. 0: none.
 */
export function sightTiles(t, done = true) {
  const T = typeOfX(t);
  if (!T || !(T.sight > 0)) return 0;
  const r = T.kind === 'building' && !done && T.sight > 4 ? 4 : T.sight;
  return Math.sqrt(r * r + r);
}

/**
 * The detection ring radius of entity e ({ t, done }) in tiles, in a game of `tech`: how far it reveals enemies lying
 * low (veil.js detectedBy: a hidden unit whose tile centre is within dx² + dy² ≤ r² + r of the detector's tile, so
 * the ring is centred like the sight ring, sightCentre). Only the detectors that reach beyond contact get one:
 * finished towers (9) and main buildings (8) and the support casters' aura (8). 0 outside Deep Tier (nothing hides).
 */
export function detectTiles(e, tech) {
  if (tech !== 'deep' || !e || !TYPES[e.t]) return 0;
  const r = detectReach(e);
  return r > VEIL.contact ? Math.sqrt(r * r + r) : 0;
}

/** A selection of more than this many units and structures gets no sight ring: one outline round a whole army says
 *  little, and its union costs about a millisecond a frame. */
export const SIGHT_MAX = 64;

/**
 * The detection rings a frame draws ([[entity, tiles]], ids in `ents` order): only in a Deep Tier game, only for a
 * player (never a spectator: it would show every side's reach), only the player's own detectors (an enemy's ring
 * would tell where its towers and casters see; allies are left out), and only with the detect layer on (its switch,
 * and nothing with Range rings Off). With the Alt view (`alt`: the alt layer and Alt or the Rings toggle held) all of
 * the player's detectors; otherwise the selected ones (the sel layer), none for a selection of more than SIGHT_MAX
 * (one outline round a whole army says little and its union costs a frame, like the sight ring's).
 */
export function detectRings({ tech, seat, layers, alt = false, sel }, ents) {
  const out = [];
  if (!layers || !layers.detect || tech !== 'deep' || !(seat >= 0)) return out;
  const all = !!(layers.alt && alt);
  if (!all && (!layers.sel || !sel || !sel.size || sel.size > SIGHT_MAX)) return out;
  for (const e of ents) {
    if (e.dead || e.owner !== seat || (!all && !sel.has(e.id))) continue;
    const r = detectTiles(e, tech);
    if (r) out.push([e, r]);
  }
  return out;
}

/** "Range rings" in the menu: All (hover, Alt, placement, selection), Selection only, Off; sight and detection rings
 *  have a switch each (detection: Deep Tier games only). */
export const RING_MODES = ['all', 'sel', 'off'];
export const RING_KEY = 'rift.rings.v1';
export const RING_DEFAULTS = Object.freeze({ rings: 'all', sight: true, detect: true });

/** The ring settings from storage (localStorage or a stand-in with getItem), defaults for anything missing or bad. */
export function loadRingPrefs(storage) {
  let v = null;
  try { v = JSON.parse((storage && storage.getItem(RING_KEY)) || 'null'); } catch { v = null; }
  const o = v && typeof v === 'object' ? v : {};
  const flag = (k) => (typeof o[k] === 'boolean' ? o[k] : RING_DEFAULTS[k]);
  return { rings: RING_MODES.includes(o.rings) ? o.rings : RING_DEFAULTS.rings, sight: flag('sight'), detect: flag('detect') };
}
export function saveRingPrefs(storage, prefs) {
  const p = loadRingPrefs({ getItem: () => JSON.stringify(prefs) });
  try { if (storage) storage.setItem(RING_KEY, JSON.stringify(p)); } catch { /* not stored */ }
  return p;
}

/**
 * Which ring layers a setting draws: sel (the selection's weapon rings), hover (the hovered or inspected entity),
 * alt (every known tower while Alt or the rail's Rings toggle is on), threat (known enemy towers and the orange
 * ghost while placing), cover (the player's own towers while placing a tower), ghost (the placed tower's own ring,
 * always), sight (the selection's sight ring, its own switch) and detect (the detection rings of the player's own
 * towers, main buildings and casters, selected or in the Alt view: its own switch, and nothing with Range rings Off).
 */
export function ringLayers(prefs = RING_DEFAULTS) {
  const m = RING_MODES.includes(prefs.rings) ? prefs.rings : 'all';
  return { sel: m !== 'off', hover: m === 'all', alt: m === 'all', threat: m === 'all', cover: m !== 'off', ghost: true, sight: prefs.sight !== false,
    detect: m !== 'off' && prefs.detect !== false };
}

/**
 * The armed structures a side knows: [{ id, t, x, y, owner, done, mem }]. Own and allied ones always; others while
 * visible (`visibleAt(x, y)`), or where they were last seen when remembered in the fog (`memory`, vision.js: id ->
 * { t, x, y, owner }; mem true). `all` (a spectator) knows every one. Never anything the side has not seen.
 */
export function knownTowers(game, { seat, allies, all = false, visibleAt, memory }) {
  const out = [];
  for (const e of game.ents) {
    if (e.dead || e.owner < 0 || !isArmedStructure(e.t)) continue;
    if (all || e.owner === seat || (allies && allies.has(e.owner)) || visibleAt(e.x, e.y)) out.push({ id: e.id, t: e.t, x: e.x, y: e.y, owner: e.owner, done: !!e.done, mem: false });
  }
  if (!all && memory) {
    for (const [id, m] of memory) {
      if (!isArmedStructure(m.t) || visibleAt(m.x, m.y)) continue; // seen now: the live one (or none) counts
      out.push({ id, t: m.t, x: m.x, y: m.y, owner: m.owner, done: true, mem: true });
    }
  }
  return out;
}

/**
 * The entity whose hover ring shows (BACKLOG "hover flicker in a crowd"): the id under the cursor this frame is `id`
 * (0: nothing), `st` ({ shown, cand, since }) is the caller's state, kept between frames. With nothing ringed a new id
 * shows at once, and 0 clears at once; a different id takes over only after it has stayed under the cursor for `ms`,
 * so sweeping the mouse across a packed army no longer switches the ring every frame. Returns the id to ring.
 */
export function settleHover(st, id, now, ms = 100) {
  if (!id || !st.shown || id === st.shown) { st.shown = id || 0; st.cand = st.shown; st.since = now; return st.shown; }
  if (id !== st.cand) { st.cand = id; st.since = now; }
  if (now - st.since >= ms) st.shown = id;
  return st.shown;
}

/**
 * The first tower of `towers` ([{ t, x, y }], world sub-tiles) that would reach a structure of type `type` placed at
 * tile (tx, ty), or null. The sim's rule (game.js towerFire): a structure is in reach once any part of its footprint
 * is inside the ring.
 */
export function towerReaching(type, tx, ty, towers) {
  const T = TYPES[type];
  if (!T || !T.size) return null;
  const x0 = tx * TILE, y0 = ty * TILE, x1 = x0 + T.size[0] * TILE, y1 = y0 + T.size[1] * TILE;
  for (const o of towers) {
    const R = ringTiles(o.t) * TILE;
    if (!R) continue;
    const dx = Math.max(x0 - o.x, 0, o.x - x1), dy = Math.max(y0 - o.y, 0, o.y - y1);
    if (dx * dx + dy * dy <= R * R) return o;
  }
  return null;
}
