// Weapon range rings (client only, pure geometry plus one draw helper).
//
// The sim measures reach edge to edge (game.js gap/edgeDist): a unit hits a target once the target's edge is within
// weapon.range of the unit's own edge, and a tower (towerFire) once the target's edge is within weapon.range plus half
// its footprint width of its centre. So a ring of radius range + own radius (a tower: half its width) round the
// attacker's centre is exact: a target is in reach as soon as any part of it is inside.
// Several rings are drawn as one outline (their union), so a selected group reads as one area, not a pile of circles.
import { TYPES } from '../sim/data.js';
import { TILE } from '../sim/math.js';

/** Weapons shorter than this (melee: workers, Skitters, Ravagers) get no ring: it would hide under the unit. */
export const MIN_RING = TILE;
/** At most this many rings in one union (a box over a huge army): the rest are left out. */
export const MAX_RINGS = 160;

/** The ring radius of entity type `t` in tiles (range + own radius or half width), or 0 when it has none worth drawing. */
export function ringTiles(t) {
  const T = TYPES[t];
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
