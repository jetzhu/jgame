// Unit, structure and resource art (original designs), plus HUD icons. Pure drawing: reads entities, never mutates.
// Everything rich is pre-rendered into cached sprites (art-kit.js SpriteCache, keyed by look, facing, frame, team
// colour and zoom bucket); per frame we blit them and draw a few cheap live overlays.
//   art-kit.js        colours, cache, lit drawing primitives
//   art-units.js      unit models (local space, facing +x)
//   art-bkit.js       oblique building kit
//   art-buildings.js  structure models, construction / damage looks, live structure overlays
import { TYPES } from '../sim/data.js';
import { TILE } from '../sim/math.js';
import { shade } from './terrain.js';
import { TAU, LIGHT, Kit, cache, budget, beginFrame, clock, zBucket, ZB, canvas, silhouette, glowSprite, blobShadow, hash, css, tint, teamTone } from './art-kit.js';
import { MODELS } from './art-units.js';
import { lightness } from './palette.js';
import { BKit, K } from './art-bkit.js';
import { drawBuildingSprite, drawBuildingIcon, renderBuildingLook } from './art-buildings.js';
export { shade };

export function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

// ================================================================== units
const DIRS = 32;
const STEP = TAU / DIRS;
const lastAng = new Map();

/**
 * Far zoom (FAR_ZOOM): a unit is only a few pixels across, so its look is washed in the team colour (hue and
 * saturation of the team colour over the model's own light and shade, then lifted toward it) and the team colour is
 * the dominant fill; the shape still tells the unit. Done once per cached look.
 */
export const FAR_ZOOM = 20;
let washC = null;
function farWash(g, size, color) {
  if (!washC || washC.width < size) washC = canvas(Math.max(size, 128), Math.max(size, 128));
  const w = washC.getContext('2d');
  w.setTransform(1, 0, 0, 1, 0, 0);
  w.globalCompositeOperation = 'source-over';
  w.clearRect(0, 0, size, size);
  w.drawImage(g.canvas, 0, 0, size, size, 0, 0, size, size);
  w.globalCompositeOperation = 'source-in';
  w.fillStyle = css(teamTone(color));
  w.fillRect(0, 0, size, size);
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'color';
  g.globalAlpha = 0.8;
  g.drawImage(washC, 0, 0, size, size, 0, 0, size, size);
  // light team colours need more lift: yellow on dark steel would read olive
  g.globalCompositeOperation = 'source-atop';
  g.globalAlpha = 0.3 + 0.9 * Math.max(0, lightness(color) - 0.7);
  g.drawImage(washC, 0, 0, size, size, 0, 0, size, size);
  g.restore();
}

/** a dark rim of w px round the opaque pixels of canvas c (drawn behind them) */
function farRim(c, size, w) {
  const sil = silhouette(c, 'rgba(12,14,18,0.9)');
  const g = c.getContext('2d');
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'destination-over';
  for (const [dx, dy] of [[-w, 0], [w, 0], [0, -w], [0, w], [-w, -w], [w, -w], [-w, w], [w, w]]) g.drawImage(sil, dx, dy);
  g.restore();
}

/** draw one look of a unit into a new canvas; r = radius in px; far: the far-zoom look (farWash) */
let scratch = null;
// A look id is a type id, or `type#b` / `type#t` for the two layers of a model with a turning top (M.base, M.top:
// the anchored Jackrig's planted legs and its drum)
const lookType = (t) => { const i = t.indexOf('#'); return i < 0 ? t : t.slice(0, i); };
function renderUnit(t, color, ang, frame, cargo, r, shadow = true, far = false) {
  const id = lookType(t), part = id === t ? '' : t.slice(id.length + 1);
  const T = TYPES[id], M = MODELS[id];
  r *= M.scale || 1;
  const half = Math.ceil(r * M.ext + 2);
  const size = half * 2;
  const flat = !shadow || T.air || M.hover;
  let body;
  if (flat) body = canvas(size, size);
  else {
    // draw into a reused scratch canvas, then compose shadow + body into the sprite
    if (!scratch || scratch.width < size) scratch = canvas(Math.max(size, 128), Math.max(size, 128));
    body = scratch;
  }
  const g = body.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (!flat) g.clearRect(0, 0, size, size);
  g.translate(half, half);
  g.rotate(ang);
  g.scale(r, r);
  const kit = new Kit(g, ang, 1 / r);
  if (part === 'b') M.base(kit, color, frame, cargo);
  else if (part === 't') M.top(kit, color, frame, cargo);
  else if (part === 's') M.settled(kit, color, frame, cargo);
  else M.draw(kit, color, frame, cargo);
  if (far) farWash(g, size, color);
  // (M7 review) an air pinnacle's far look gets a dark rim, so its block does not merge with the units under it;
  // once per cached look, never per frame
  if (far && T.air && T.limit) farRim(body, size, Math.max(1, Math.round(r / 12)));
  if (flat) return { c: body, half };
  const out = canvas(size, size);
  const o = out.getContext('2d');
  const d = r * (0.1 + (M.h || 0.6) * 0.16) + 0.5;
  o.drawImage(body, 0, 0, size, size, -LIGHT[0] * d, -LIGHT[1] * d, size, size);
  o.globalCompositeOperation = 'source-in';
  o.fillStyle = 'rgba(0,0,0,0.4)';
  o.fillRect(0, 0, size, size);
  o.globalCompositeOperation = 'source-over';
  o.drawImage(body, 0, 0, size, size, 0, 0, size, size);
  return { c: out, half };
}

// `color` in the keys and the look functions below is the team colour, with '~' appended for the far-zoom look
const ukey = (t, color, dir, frame, cargo, zb) => `u|${t}|${color}|${dir}|${frame}|${cargo}|${zb}`;
const lookColor = (color, far) => (far ? color + '~' : color);

// Fully lit renders are made for every 4th facing ("masters"); the facings between are the nearest master turned
// by up to 22.5 degrees (the light error is invisible) plus their own drop shadow, which is ~10x cheaper.
const MSTEP = 4;
function unitSprite(t, color, dir, frame, cargo, zb, idle = false) {
  const t0 = clock();
  const T = TYPES[lookType(t)], M = MODELS[lookType(t)];
  const r = (T.radius / TILE) * zb;
  const m = (Math.round(dir / MSTEP) * MSTEP) % DIRS;
  const mk = `um|${t}|${color}|${m}|${frame}|${cargo}|${zb}`;
  let mb = cache.get(mk);
  if (!mb) {
    const far = color.endsWith('~');
    const { c, half } = renderUnit(t, far ? color.slice(0, -1) : color, m * STEP, frame, cargo, r, false, far);
    mb = cache.put(mk, c, half, half);
  }
  const half = mb.ax, size = half * 2;
  let delta = (dir - m) * STEP;
  delta -= Math.round(delta / TAU) * TAU;
  const out = canvas(size, size);
  const o = out.getContext('2d');
  const put = (dx, dy) => {
    o.setTransform(1, 0, 0, 1, half + dx, half + dy);
    if (delta) o.rotate(delta);
    o.drawImage(mb.c, -half, -half);
  };
  if (!T.air && !M.hover) {
    const d = r * (0.1 + (M.h || 0.6) * 0.16) + 0.5;
    put(-LIGHT[0] * d, -LIGHT[1] * d);
    o.setTransform(1, 0, 0, 1, 0, 0);
    o.globalCompositeOperation = 'source-in';
    o.fillStyle = 'rgba(0,0,0,0.4)';
    o.fillRect(0, 0, size, size);
    o.globalCompositeOperation = 'source-over';
  }
  put(0, 0);
  if (!idle) { budget.spent += clock() - t0; budget.made++; }
  const v = cache.put(ukey(t, color, dir, frame, cargo, zb), out, half, half);
  v.dir = dir;
  return v;
}

// Looks that were needed but not drawn yet are rendered in idle time (all facings of a look at once), so a
// battle warms the cache without stalling frames.
const pending = new Map();
let idleQueued = false;
// On-demand looks (needed on screen now) go to the front of the queue; prewarm() looks go to the back, and only
// for the current zoom step: a zoom change drops the prewarm entries of steps already left.
function warm(t, color, frame, cargo, zb, pre = false) {
  const k = `${t}|${color}|${frame}|${cargo}|${zb}`;
  const w = pending.get(k);
  if (w && (pre || !w[6])) return;
  if (w || !pre) {
    // (re)insert at the front
    const rest = [...pending];
    pending.clear();
    pending.set(k, w ? (w[6] = false, w) : [t, color, frame, cargo, zb, 0, false]);
    for (const [k2, v] of rest) if (k2 !== k) pending.set(k2, v);
  } else pending.set(k, [t, color, frame, cargo, zb, 0, true]);
  if (!idleQueued) {
    idleQueued = true;
    const ric = typeof requestIdleCallback === 'function' ? requestIdleCallback : (f) => setTimeout(() => f({ timeRemaining: () => 8 }), 30);
    const work = (dl) => {
      const end = clock() + Math.min(8, Math.max(3, dl.timeRemaining()));
      for (const [k2, w] of pending) {
        while (w[5] < DIRS && clock() < end) {
          const d = w[5]++;
          if (!cache.map.has(ukey(w[0], w[1], d, w[2], w[3], w[4]))) unitSprite(w[0], w[1], d, w[2], w[3], w[4], true);
        }
        if (w[5] >= DIRS) pending.delete(k2);
        if (clock() >= end) break;
      }
      if (pending.size) ric(work, { timeout: 200 });
      else idleQueued = false;
    };
    ric(work, { timeout: 200 });
  }
}

/** the cached look for a facing; over the frame's pre-render budget, the nearest cached facing (drawn rotated) */
function unitLook(t, color, dir, frame, cargo, zb) {
  const hit = cache.get(ukey(t, color, dir, frame, cargo, zb));
  if (hit) return hit;
  warm(t, color, frame, cargo, zb);
  if (budget.spent > budget.limit) {
    for (let d = 1; d <= DIRS / 2; d++)
      for (const dd of [dir + d, dir - d]) {
        const v = cache.get(ukey(t, color, (dd + DIRS) % DIRS, frame, cargo, zb));
        if (v) return v;
      }
    if (frame) return unitLook(t, color, dir, 0, cargo, zb);
    // crossing the far-zoom line: the other look (near or far) of the same step until this one is drawn
    const other = cache.get(ukey(t, color.endsWith('~') ? color.slice(0, -1) : color + '~', dir, 0, cargo, zb));
    if (other) return other;
    // after a zoom: the same look cached at another zoom step, scaled (v.zb says which)
    const i = ZB.indexOf(zb);
    for (let d = 1; d < ZB.length; d++)
      for (const j of [i - d, i + d]) {
        if (j < 0 || j >= ZB.length) continue;
        const v = cache.get(ukey(t, color, dir, 0, cargo, ZB[j]));
        if (v) { warm(t, color, 0, cargo, zb); return Object.assign(Object.create(v), { zb: ZB[j] }); }
      }
    if (budget.spent > budget.limit * 3) return null; // brand-new look on a busy frame: placeholder for a frame or two
  }
  return unitSprite(t, color, dir, frame, cargo, zb);
}

function rotorSprite(zb) {
  const key = `rotor|${zb}`;
  const v = cache.get(key);
  if (v) return v;
  const R = Math.ceil(zb * 0.62);
  const c = canvas(R * 2, R * 2);
  const g = c.getContext('2d');
  g.translate(R, R);
  g.fillStyle = 'rgba(28,32,38,0.14)';
  g.beginPath(); g.arc(0, 0, R - 1, 0, TAU); g.fill();
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU;
    g.fillStyle = 'rgba(30,34,40,0.5)';
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R - 1, a, a + 0.2); g.closePath(); g.fill();
    g.fillStyle = 'rgba(220,226,232,0.3)';
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R - 1, a + 0.2, a + 0.28); g.closePath(); g.fill();
  }
  g.strokeStyle = 'rgba(230,236,242,0.22)';
  g.lineWidth = 1;
  g.beginPath(); g.arc(0, 0, R - 1.5, 0, TAU); g.stroke();
  return cache.put(key, c, R, R);
}

/** a cached look v (for facing dir) centred at (x, y); a fallback facing is drawn rotated to the wanted one */
function blitLook(ctx, v, dir, x, y, z, zb) {
  const s = z / (v.zb || zb);
  let rot = (dir - v.dir) * STEP;
  rot -= Math.round(rot / TAU) * TAU;
  if (rot !== 0) {
    const c = Math.cos(rot) * s, si = Math.sin(rot) * s;
    const m = ctx.getTransform();
    ctx.transform(c, si, -si, c, x, y);
    ctx.drawImage(v.c, -v.ax, -v.ay);
    ctx.setTransform(m);
  } else ctx.drawImage(v.c, x - v.ax * s, y - v.ay * s, v.c.width * s, v.c.height * s);
}
/** id -> { t, d }: the base facing of a unit drawn in two layers (M.top), kept while it stays that type */
const baseDir = new Map();

/** unit centred at screen (x, y); z px per tile; ang facing (0 = +x); far: the far-zoom look (team-washed); pose: a
 *  model's second look (M.settled: the Gloriole settled, its points flared outward, M7) */
export function drawUnit(ctx, e, T, x, y, z, color, ang, now, moving, far = false, pose = false) {
  beginFrame(now);
  const M = MODELS[e.t];
  const r = (T.radius / TILE) * z;
  if (!M) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); return; }
  const zb = zBucket(z);
  const dir = ((Math.round(ang / STEP) % DIRS) + DIRS) % DIRS;
  let frame = 0;
  if (M.frames > 1) {
    if (T.air) frame = 1 + (Math.floor(now / 50 + (e.id || 0) * 1.7) % M.frames);
    else if (moving) frame = 1 + (Math.floor(now / (M.gait || 110) + (e.id || 0) * 0.37) % M.frames);
  }
  const cargo = e.carry ? e.carryKind || 1 : 0;
  if (e.id !== undefined) {
    if (lastAng.size > 4000) lastAng.clear();
    lastAng.set(e.id, ang);
  }
  if (M.top) {
    // planted base at the facing the unit had when it took this form, the top turning with the aim (two cached looks)
    let bd = dir;
    if (e.id !== undefined) {
      const k = baseDir.get(e.id);
      if (k === undefined || k.t !== e.t) { if (baseDir.size > 2000) baseDir.clear(); baseDir.set(e.id, { t: e.t, d: dir }); }
      else bd = k.d;
    }
    const lc = lookColor(color, far);
    const vb = unitLook(e.t + '#b', lc, bd, 0, 0, zb), vt = vb && unitLook(e.t + '#t', lc, dir, 0, 0, zb);
    if (vt) { blitLook(ctx, vb, bd, x, y, z, zb); blitLook(ctx, vt, dir, x, y, z, zb); return; }
    // a layer not drawn yet on a busy frame: the one-piece look below
  }
  const v = unitLook(pose && M.settled ? e.t + '#s' : e.t, lookColor(color, far), dir, frame, cargo, zb);
  if (!v) {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.arc(x + r * 0.15, y + r * 0.2, r * 0.75, 0, TAU); ctx.fill();
    ctx.fillStyle = shade(color, 0.7);
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(x, y, r * 0.7, 0, TAU); ctx.fill(); ctx.stroke();
    return;
  }
  const s = z / (v.zb || zb);
  let yy = y;
  if (M.hover) {
    const bob = Math.sin(now / 420 + (e.id || 0) * 1.3) * r * 0.08;
    const sw = r * 2.1, sh = r * 1.3;
    ctx.drawImage(blobShadow(), x + r * 0.2 - sw / 2, y + r * 0.35 - sh / 2, sw, sh);
    yy = y - r * M.hover + bob;
  }
  // a fallback facing is drawn rotated to the wanted one (axis-aligned blits are much cheaper to rasterise)
  let rot = (dir - v.dir) * STEP;
  rot -= Math.round(rot / TAU) * TAU;
  if (rot !== 0) {
    const c = Math.cos(rot) * s, si = Math.sin(rot) * s;
    const m = ctx.getTransform();
    ctx.transform(c, si, -si, c, x, yy);
    ctx.drawImage(v.c, -v.ax, -v.ay);
    ctx.setTransform(m);
  } else {
    ctx.drawImage(v.c, x - v.ax * s, yy - v.ay * s, v.c.width * s, v.c.height * s);
  }
  // live overlays
  if (e.t === 'f_hawk') {
    const rv = rotorSprite(zb);
    const rs = (r * 2.5) / rv.c.width;
    const m = ctx.getTransform();
    ctx.translate(x + Math.cos(ang) * r * 0.05, yy + Math.sin(ang) * r * 0.05);
    ctx.rotate(now / 28);
    ctx.drawImage(rv.c, -rv.ax * rs, -rv.ay * rs, rv.c.width * rs, rv.c.height * rs);
    ctx.setTransform(m);
  } else if (T.faction === 'lumen') {
    const gs = glowSprite(color);
    const pr = r * 1.1;
    const pa = ctx.globalAlpha, op = ctx.globalCompositeOperation;
    ctx.globalAlpha = pa * (0.2 + 0.14 * Math.sin(now / 300 + (e.id || 0)));
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(gs, x - pr, yy - pr, pr * 2, pr * 2);
    ctx.globalAlpha = pa;
    ctx.globalCompositeOperation = op;
  }
}

/** queue the standing and first moving look of every unit of each player's faction for zoom z (idle time) */
export function prewarmUnits(players, z, far = false) {
  const zb = zBucket(z);
  for (const [k, w] of pending) if (w[6] && (w[4] !== zb || w[1].endsWith('~') !== far)) pending.delete(k);
  for (const p of players) {
    if (!p || !p.color) continue;
    for (const T of Object.values(TYPES)) {
      if (T.kind !== 'unit' || T.faction !== p.faction || !MODELS[T.id]) continue;
      const c = lookColor(p.color, far);
      if (MODELS[T.id].top) { warm(T.id + '#b', c, 0, 0, zb, true); warm(T.id + '#t', c, 0, 0, zb, true); continue; }
      warm(T.id, c, 0, 0, zb, true);
      if (MODELS[T.id].frames > 1) warm(T.id, c, 1, 0, zb, true);
    }
  }
}

/** far zoom: a team-coloured ground ring under a unit so owners read at a glance; a = opacity 0..1 */
export function drawTeamRing(ctx, x, y, r, color, a) {
  const key = `ring|${color}`;
  let v = cache.get(key);
  if (!v) {
    const R = 32, c = canvas(R * 2, R * 2), g = c.getContext('2d');
    g.translate(R, R);
    g.globalAlpha = 0.45;
    g.fillStyle = color;
    g.beginPath(); g.ellipse(0, 0, R - 3, (R - 3) * 0.8, 0, 0, TAU); g.fill();
    g.globalAlpha = 0.9;
    g.strokeStyle = color; g.lineWidth = 4;
    g.beginPath(); g.ellipse(0, 0, R - 3, (R - 3) * 0.8, 0, 0, TAU); g.stroke();
    v = cache.put(key, c, R, R);
  }
  const pa = ctx.globalAlpha;
  ctx.globalAlpha = pa * a;
  ctx.drawImage(v.c, x - r, y - r + r * 0.25, r * 2, r * 2);
  ctx.globalAlpha = pa;
}

/** ground shadow of an air unit at its ground position (x, y): its silhouette, offset toward the bottom-right */
export function drawAirShadow(ctx, e, T, x, y, z) {
  const M = MODELS[e.t];
  if (!M) return;
  const zb = zBucket(z);
  const ang = lastAng.get(e.id) ?? 0;
  const dir = ((Math.round(ang / STEP) % DIRS) + DIRS) % DIRS;
  const key = `s|${e.t}|${dir}|${zb}`;
  let v = cache.get(key);
  if (!v) {
    const body = unitLook(e.t, '#808080', dir, M.frames > 1 ? 1 : 0, 0, zb);
    if (!body || (body.zb && body.zb !== zb)) return; // a look from another zoom step: skip the shadow this frame
    const rot = (dir - body.dir) * STEP;
    v = cache.put(key, silhouette(body.c, 'rgba(0,0,0,0.3)'), body.ax, body.ay);
    v.rot = rot;
  }
  const s = z / zb;
  if (v.rot) {
    const m = ctx.getTransform();
    ctx.translate(x + z * 0.22, y + z * 0.3); ctx.rotate(v.rot); ctx.scale(s, s);
    ctx.drawImage(v.c, -v.ax, -v.ay);
    ctx.setTransform(m);
  } else ctx.drawImage(v.c, x + z * 0.22 - v.ax * s, y + z * 0.3 - v.ay * s, v.c.width * s, v.c.height * s);
}

// ================================================================== structures
/** structure centred at screen (x, y); e may be a fake {t,done,owner,hp,prog,queue,x,y} (ghost, fog memory).
 *  ang (optional): facing for a structure's weapon (turrets). */
export function drawBuilding(ctx, e, x, y, z, color, T, now, ang) {
  beginFrame(now);
  drawBuildingSprite(ctx, e, x, y, z, color, T, now, zBucket(z), ang);
  // production in progress: a small ring at the top-right corner
  if (e.done && e.queue && e.queue.length && e.qprog !== undefined) {
    const q = TYPES[e.queue[0]];
    const f = Math.max(0, Math.min(1, e.qprog / q.time));
    const cx = x + (T.size[0] / 2) * z - z * 0.3, cy = y - (T.size[1] / 2) * z + z * 0.3;
    const rr = Math.max(4, z * 0.2);
    ctx.fillStyle = 'rgba(8,12,16,0.7)';
    ctx.beginPath(); ctx.arc(cx, cy, rr + 2, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = Math.max(2, z * 0.06);
    ctx.beginPath(); ctx.arc(cx, cy, rr, 0, TAU); ctx.stroke();
    ctx.strokeStyle = '#e8f4ff';
    ctx.beginPath(); ctx.arc(cx, cy, rr, -Math.PI / 2, -Math.PI / 2 + f * TAU); ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(cx, cy, rr * 0.45, 0, TAU); ctx.fill();
  }
}

// ================================================================== resources
const ORE = '#e8892a';

function oreSprite(variant, step, zb) {
  const key = `ore|${variant}|${step}|${zb}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const t0 = clock();
  const W = 1.9, Ht = 2.0;
  const c = canvas(W * zb, Ht * zb);
  const g = c.getContext('2d');
  const ox = 0.8 * zb, oy = 1.1 * zb;
  const f = 0.55 + 0.45 * (step / 5);
  // nuggets: faceted chunks of amber ore lying in a bed of dark rock
  const all = [];
  for (let i = 0; i < 7; i++) {
    const a = hash(variant, i, 1) * TAU + i * 0.9, rr = i === 0 ? 0.04 : 0.17 + hash(variant, i, 2) * 0.2;
    all.push({ x: Math.cos(a) * rr, y: Math.sin(a) * rr * 0.85, r: (0.21 - i * 0.014 + hash(variant, i, 3) * 0.05) * f, h: (0.2 + hash(variant, i, 4) * 0.16) * f, rot: hash(variant, i, 5) * 3, n: 5 + (i % 3), tall: i === 0 || i === 3 });
  }
  const shown = all.slice(0, 2 + step).sort((p, q) => p.y - q.y);
  const pass = (ctx, mode) => {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(zb, zb);
    const b = new BKit(ctx, zb, mode, 1);
    b.mound(b.blob(0, 0.05, 0.42 * f + 0.06, 0.36 * f + 0.05, 0, 0, variant, { n: 9, jit: 0.2 }), 0.1, '#3e3a33', { top: 0.85, hi: 0.25, lo: 0.6 });
    for (const ch of shown) {
      b.prism(regularPts(ch.x, ch.y, ch.r, ch.n, ch.rot), ch.h, ORE, { bev: ch.r * 0.45, roof: '#ffb042', wall: '#9a5418', z0: 0.04 });
      if (ch.tall) b.spire(ch.x + ch.r * 0.1, ch.y - ch.r * 0.1, ch.r * 0.55, ch.h * 1.6, '#ffb84a', { z0: 0.04 + ch.h, n: 5, rot: ch.rot, hi: 0.7, lo: 0.4 });
    }
    if (mode === 'draw') for (const ch of shown) b.glow(ch.x - ch.r * 0.3, ch.y - ch.r * 0.3, ch.h + 0.04, ch.r * 0.55, '#fff6d0', 0.6, true);
    ctx.restore();
  };
  const sh = canvas(W * zb, Ht * zb);
  pass(sh.getContext('2d'), 'shadow');
  g.globalAlpha = 0.4; g.drawImage(sh, 0, 0); g.globalAlpha = 1;
  pass(g, 'draw');
  budget.spent += clock() - t0;
  return cache.put(key, c, ox, oy);
}
function regularPts(x, y, r, n, rot) {
  const pts = [];
  for (let i = 0; i < n; i++) { const a = rot + (i / n) * TAU; pts.push(x + Math.cos(a) * r * (0.8 + hash(i, n) * 0.4), y + Math.sin(a) * r * (0.8 + hash(n, i) * 0.4)); }
  return pts;
}

function ventSprite(empty, zb) {
  const key = `vent|${empty ? 1 : 0}|${zb}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = canvas(2.4 * zb, 2.5 * zb);
  const g = c.getContext('2d');
  const ox = 1.15 * zb, oy = 1.3 * zb;
  g.translate(ox, oy);
  g.scale(zb, zb);
  const b = new BKit(g, zb, 'draw', 1);
  // scorched ground, a rocky rim and the glowing pit
  b.flat(b.blob(0, 0.02, 1.0, 0.92, 0, 0, 3, { n: 14, jit: 0.1 }), 0, 'rgba(20,26,18,0.55)');
  b.mound(b.blob(0, 0.02, 0.82, 0.72, 0, 0, 5, { n: 12, jit: 0.12 }), 0.16, '#55574f', { top: 0.8, hi: 0.3, lo: 0.55 });
  b.flat(b.blob(0, 0.05, 0.55, 0.47, 0, 0, 6, { n: 12, jit: 0.1 }), 0.16, '#141812');
  if (!empty) {
    b.flat(b.blob(0, 0.07, 0.4, 0.32, 0, 0, 7, { n: 10, jit: 0.1 }), 0.16, '#3dbb5a');
    b.glow(0, 0.07, 0.16, 0.42, '#c8ffb0', 0.8, true);
  }
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + 0.3;
    b.spire(Math.cos(a) * 0.72, Math.sin(a) * 0.62 + 0.02, 0.1 + hash(i, 4) * 0.06, 0.18 + hash(i, 5) * 0.12, '#6a6a60', { n: 5, rot: i, hi: 0.4, lo: 0.6 });
  }
  return cache.put(key, c, ox, oy);
}

/** ore node or flux vent centred at screen (x, y) */
export function drawResource(ctx, e, x, y, z, now) {
  beginFrame(now);
  const zb = zBucket(z);
  const s = z / zb;
  if (e.t === 'ore') {
    const step = Math.max(0, Math.min(5, Math.ceil((e.amount / 1500) * 5)));
    const v = oreSprite((e.id || 0) % 5, step, zb);
    ctx.drawImage(v.c, x - v.ax * s, y - v.ay * s, v.c.width * s, v.c.height * s);
    return;
  }
  if (e.link) return; // an extractor stands on it and draws the machinery
  const empty = !(e.amount > 0);
  const v = ventSprite(empty, zb);
  ctx.drawImage(v.c, x - v.ax * s, y - v.ay * s, v.c.width * s, v.c.height * s);
  if (empty) return;
  const pa = ctx.globalAlpha, op = ctx.globalCompositeOperation;
  const gs = glowSprite('#7dff8e');
  const r = z * 0.75;
  const cy = y - 0.16 * K * z;
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = pa * (0.22 + 0.12 * Math.sin(now / 500 + (e.id || 0)));
  ctx.drawImage(gs, x - r, cy - r, r * 2, r * 2);
  ctx.globalCompositeOperation = op;
  for (let i = 0; i < 3; i++) {
    const t = (now / 1800 + i / 3 + hash(e.id || 0, i, 1)) % 1;
    ctx.globalAlpha = pa * 0.3 * (1 - t) * Math.min(1, t * 5);
    ctx.fillStyle = '#b8ffc4';
    ctx.beginPath(); ctx.arc(x + Math.sin(t * 5 + i) * z * 0.18, cy - t * z * 1.3, z * (0.12 + t * 0.28), 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = pa;
}

// ================================================================== icons for the HUD
const iconCache = new Map();
/** data URL of an icon for a type in a colour (cached) */
export function iconURL(typeId, color, size = 64) {
  const key = `${typeId}|${color}|${size}`;
  if (iconCache.has(key)) return iconCache.get(key);
  const c = canvas(size, size);
  const ctx = c.getContext('2d');
  const S = 2; // supersample, then scale down for clean edges
  const big = canvas(size * S, size * S);
  drawTypeIcon(big.getContext('2d'), typeId, color, size * S);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(big, 0, 0, size, size);
  const url = c.toDataURL();
  iconCache.set(key, url);
  return url;
}

/** a type's icon drawn into a square of n px (a unit's model, or a structure's finished look) */
function drawTypeIcon(g, typeId, color, n) {
  const T = TYPES[typeId];
  if (T.kind === 'unit' && MODELS[typeId]) {
    const M = MODELS[typeId];
    const r = ((n * 0.5) / (M.ext * (M.scale || 1))) * (M.icon || 1);
    const { c: u, half } = renderUnit(typeId, color, -Math.PI / 4 - 0.25, 0, 0, r);
    if (M.hover || T.air) {
      g.globalAlpha = 0.8;
      g.drawImage(blobShadow(), n * 0.5 - r * 0.9 + r * 0.25, n * 0.5 + r * 0.25, r * 1.8, r * 1.1);
      g.globalAlpha = 1;
    }
    g.drawImage(u, n * 0.5 - half, n * 0.5 - half - (M.hover || T.air ? r * 0.15 : 0));
  } else if (T.kind === 'building') {
    drawBuildingIcon(g, T, color, n);
  }
}

/** a round badge in the top-right corner of an n px icon (bottom-left when `low`): a dark disc with a pale rim and a
 * glyph drawn by fn */
function badge(g, n, fn, low = false) {
  const cx = low ? n * 0.22 : n * 0.78, cy = low ? n * 0.78 : n * 0.22, r = n * 0.17;
  g.fillStyle = 'rgba(6,12,20,0.9)';
  g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fill();
  g.lineWidth = n * 0.025; g.strokeStyle = '#e8f4ff';
  g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke();
  g.strokeStyle = '#fff3b0'; g.fillStyle = '#fff3b0'; g.lineWidth = n * 0.04; g.lineCap = 'round'; g.lineJoin = 'round';
  fn(cx, cy, r);
}

/**
 * data URL of a command icon that is no type (cached): 'up:<type>' is a research that improves a unit type (the
 * unit with an upward chevron badge, bottom-left); 'adv:<type>' is the Advanced build page (its tier-3 structure, smaller, with a
 * right-pointing chevron badge); 'mode:<type>' is a form switch (the form it switches to, with a turning-arrows badge,
 * Deep Tier M5); 'patrol' is Patrol and Guard (a looping route of three waypoints with chevrons and a
 * team-coloured walker); 'pulse' is the Rift Pulse, a small team-coloured core with
 * three widening arcs of light around it and four faint dots in the arcs (positions found, not what is there);
 * 'auto:<0-3>' is Base Autonomy at a level (Full adds a gold pennant); 'surplus:<0-2>' the Surplus state a press sets.
 * Drawn once per colour, supersampled like the type icons.
 */
export function actionIconURL(action, color, size = 64) {
  const key = `act:${action}|${color}|${size}`;
  if (iconCache.has(key)) return iconCache.get(key);
  const S = 2;
  const big = canvas(size * S, size * S);
  const g = big.getContext('2d');
  const n = size * S, cx = n / 2, cy = n * 0.53;
  const [kind, arg] = action.split(':');
  if ((kind === 'up' || kind === 'adv' || kind === 'mode') && TYPES[arg]) {
    if (kind === 'adv') {
      // the page's tier-3 structure, a little smaller and lower so the badge has room
      const sub = canvas(n, n);
      drawTypeIcon(sub.getContext('2d'), arg, color, n);
      g.drawImage(sub, n * 0.04, n * 0.1, n * 0.86, n * 0.86);
    } else drawTypeIcon(g, arg, color, n);
    badge(g, n, (bx, by, r) => {
      g.beginPath();
      if (kind === 'up') { g.moveTo(bx - r * 0.5, by + r * 0.3); g.lineTo(bx, by - r * 0.25); g.lineTo(bx + r * 0.5, by + r * 0.3); }
      else if (kind === 'mode') {
        // the form switch (Deep Tier M5): two arrows turning into each other, over the form it switches to
        g.moveTo(bx - r * 0.45, by - r * 0.05); g.arc(bx, by, r * 0.45, Math.PI, Math.PI * 1.75);
        g.moveTo(bx + r * 0.45, by + r * 0.05); g.arc(bx, by, r * 0.45, 0, Math.PI * 0.75);
        g.stroke();
        g.beginPath();
        g.moveTo(bx + r * 0.1, by - r * 0.62); g.lineTo(bx + r * 0.38, by - r * 0.36); g.lineTo(bx + r * 0.02, by - r * 0.22);
        g.moveTo(bx - r * 0.1, by + r * 0.62); g.lineTo(bx - r * 0.38, by + r * 0.36); g.lineTo(bx - r * 0.02, by + r * 0.22);
      } else { g.moveTo(bx - r * 0.25, by - r * 0.5); g.lineTo(bx + r * 0.3, by); g.lineTo(bx - r * 0.25, by + r * 0.5); }
      g.stroke();
    }, kind === 'up'); // a research badge sits bottom-left: a locked button's lock is top-right, the cost bottom-right
  } else if (action === 'patrol') {
    // a looping route over the ground: three waypoints on a rounded track (flattened like the ground plane), light
    // chevrons showing the way round and a small team-coloured marker walking it
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.beginPath(); g.ellipse(cx, cy + n * 0.06, n * 0.38, n * 0.2, 0, 0, TAU); g.fill();
    const P = [[cx - n * 0.3, cy - n * 0.14], [cx + n * 0.32, cy - n * 0.02], [cx - n * 0.14, cy + n * 0.24]];
    const loop = () => {
      g.beginPath();
      for (let k = 0; k < 3; k++) {
        const a = P[k], b = P[(k + 1) % 3], c = P[(k + 2) % 3];
        const m1 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], m2 = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2];
        if (k === 0) g.moveTo(m1[0], m1[1]);
        g.quadraticCurveTo(b[0], b[1], m2[0], m2[1]);
      }
      g.closePath();
    };
    loop(); g.strokeStyle = 'rgba(6,12,20,0.85)'; g.lineWidth = n * 0.11; g.stroke();
    loop(); g.strokeStyle = css(tint(color, 0.35)); g.lineWidth = n * 0.05; g.stroke();
    // dashes of light on the track
    g.setLineDash([n * 0.05, n * 0.07]);
    loop(); g.strokeStyle = 'rgba(240,248,255,0.85)'; g.lineWidth = n * 0.018; g.stroke();
    g.setLineDash([]);
    for (const [x, y] of P) {
      g.fillStyle = 'rgba(6,12,20,0.9)';
      g.beginPath(); g.arc(x, y, n * 0.065, 0, TAU); g.fill();
      g.fillStyle = '#f4f8ff';
      g.beginPath(); g.arc(x, y, n * 0.04, 0, TAU); g.fill();
    }
    // chevrons on two legs, pointing round the loop
    for (const k of [0, 1]) {
      const a = P[k], b = P[(k + 1) % 3];
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, r = n * 0.07;
      for (const [col, lw] of [['rgba(6,12,20,0.85)', n * 0.07], ['#fff3b0', n * 0.032]]) {
        g.strokeStyle = col; g.lineWidth = lw; g.lineCap = 'round'; g.lineJoin = 'round';
        g.beginPath();
        g.moveTo(mx - ux * r - uy * r, my - uy * r + ux * r); g.lineTo(mx + ux * r * 0.4, my + uy * r * 0.4); g.lineTo(mx - ux * r + uy * r, my - uy * r - ux * r);
        g.stroke();
      }
    }
    // the walker: a squat team-coloured diamond on the third leg
    const wx = (P[2][0] + P[0][0]) / 2, wy = (P[2][1] + P[0][1]) / 2 - n * 0.02, wr = n * 0.075;
    g.fillStyle = 'rgba(6,12,20,0.9)';
    g.beginPath(); g.moveTo(wx, wy - wr * 1.6); g.lineTo(wx + wr * 1.3, wy); g.lineTo(wx, wy + wr * 1.1); g.lineTo(wx - wr * 1.3, wy); g.closePath(); g.fill();
    g.fillStyle = css(tint(color, 0.1));
    g.beginPath(); g.moveTo(wx, wy - wr * 1.2); g.lineTo(wx + wr * 0.95, wy); g.lineTo(wx, wy + wr * 0.75); g.lineTo(wx - wr * 0.95, wy); g.closePath(); g.fill();
  } else if (kind === 'auto') {
    // Base Autonomy (docs/AUTOMATION.md 5.6): a light cog over a small team-coloured base block, the level as three
    // pips under it (lit: the level); level 0 (Off) crosses the cog out
    const lv = Number(arg) || 0;
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.beginPath(); g.ellipse(cx, cy + n * 0.2, n * 0.3, n * 0.1, 0, 0, TAU); g.fill();
    g.fillStyle = css(tint(color, -0.2));
    g.fillRect(cx - n * 0.22, cy + n * 0.06, n * 0.44, n * 0.14);
    g.fillStyle = css(tint(color, 0.3));
    g.fillRect(cx - n * 0.22, cy + n * 0.02, n * 0.44, n * 0.05);
    const gy = cy - n * 0.12, R = n * 0.2, teeth = 8;
    g.beginPath();
    for (let i = 0; i < teeth * 2; i++) {
      const a0 = (i / (teeth * 2)) * TAU, r = i % 2 ? R * 0.78 : R;
      const a1 = ((i + 1) / (teeth * 2)) * TAU;
      g.lineTo(cx + Math.cos(a0) * r, gy + Math.sin(a0) * r);
      g.lineTo(cx + Math.cos(a1) * r, gy + Math.sin(a1) * r);
    }
    g.closePath();
    g.fillStyle = 'rgba(6,12,20,0.9)'; g.lineWidth = n * 0.05; g.strokeStyle = 'rgba(6,12,20,0.9)'; g.stroke();
    g.fillStyle = lv ? '#e8f4ff' : '#8a96a4'; g.fill();
    g.fillStyle = 'rgba(6,12,20,0.95)';
    g.beginPath(); g.arc(cx, gy, R * 0.36, 0, TAU); g.fill();
    for (let i = 0; i < 3; i++) {
      const px = cx + (i - 1) * n * 0.14, py = cy + n * 0.33;
      g.fillStyle = 'rgba(6,12,20,0.9)';
      g.beginPath(); g.arc(px, py, n * 0.055, 0, TAU); g.fill();
      g.fillStyle = i < lv ? '#5dff86' : '#3a4654';
      g.beginPath(); g.arc(px, py, n * 0.036, 0, TAU); g.fill();
    }
    if (!lv) {
      for (const [col, lw] of [['rgba(6,12,20,0.9)', n * 0.09], ['#ff7a6a', n * 0.045]]) {
        g.strokeStyle = col; g.lineWidth = lw; g.lineCap = 'round';
        g.beginPath(); g.moveTo(cx - R * 1.05, gy + R * 1.05); g.lineTo(cx + R * 1.05, gy - R * 1.05); g.stroke();
      }
    }
    if (lv >= 2) {
      // Defend and above: a small steel shield with a team-coloured boss at the cog's lower right
      const sx = cx + n * 0.24, sy = cy - n * 0.02, sw = n * 0.12, sh = n * 0.16;
      const shield = (k) => {
        g.beginPath();
        g.moveTo(sx - sw * k, sy - sh * 0.55 * k); g.lineTo(sx + sw * k, sy - sh * 0.55 * k);
        g.lineTo(sx + sw * k, sy + sh * 0.05 * k); g.quadraticCurveTo(sx + sw * 0.8 * k, sy + sh * 0.6 * k, sx, sy + sh * k);
        g.quadraticCurveTo(sx - sw * 0.8 * k, sy + sh * 0.6 * k, sx - sw * k, sy + sh * 0.05 * k);
        g.closePath();
      };
      g.fillStyle = 'rgba(6,12,20,0.92)'; shield(1.3); g.fill();
      g.fillStyle = '#c8d4e0'; shield(1); g.fill();
      g.fillStyle = css(tint(color, 0.15));
      g.beginPath(); g.arc(sx, sy + sh * 0.05, sw * 0.42, 0, TAU); g.fill();
    }
    if (lv >= 3) {
      // Full (phase A4): a small gold pennant on a staff at the cog's upper left (the base runs its own army)
      const fx = cx - n * 0.27, fy = cy - n * 0.36;
      for (const [col, lw] of [['rgba(6,12,20,0.9)', n * 0.065], ['#e8f4ff', n * 0.03]]) {
        g.strokeStyle = col; g.lineWidth = lw; g.lineCap = 'round';
        g.beginPath(); g.moveTo(fx, fy); g.lineTo(fx, fy + n * 0.3); g.stroke();
      }
      g.fillStyle = 'rgba(6,12,20,0.9)';
      g.beginPath(); g.moveTo(fx, fy - n * 0.025); g.lineTo(fx + n * 0.2, fy + n * 0.06); g.lineTo(fx, fy + n * 0.15); g.closePath(); g.fill();
      g.fillStyle = '#ffc84a';
      g.beginPath(); g.moveTo(fx + n * 0.01, fy + n * 0.005); g.lineTo(fx + n * 0.16, fy + n * 0.06); g.lineTo(fx + n * 0.01, fy + n * 0.115); g.closePath(); g.fill();
    }
  } else if (kind === 'surplus') {
    // the Surplus switch (phase A4), the state the press sets: 0 Keep (three team-coloured units inside a ring around
    // a base block), 1 Reinforce (units walking along a light arrow to a flag), 2 Attack waves (units behind a red
    // double chevron pointing at an enemy tower)
    const st = Number(arg) || 0;
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.beginPath(); g.ellipse(cx, cy + n * 0.22, n * 0.38, n * 0.09, 0, 0, TAU); g.fill();
    const dot = (x, y, r = n * 0.065) => {
      g.fillStyle = 'rgba(6,12,20,0.9)'; g.beginPath(); g.arc(x, y, r + n * 0.025, 0, TAU); g.fill();
      g.fillStyle = css(tint(color, 0.2)); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.45)'; g.beginPath(); g.arc(x - r * 0.3, y - r * 0.3, r * 0.35, 0, TAU); g.fill();
    };
    const line = (pts, col, lw) => { g.strokeStyle = col; g.lineWidth = lw; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
    if (st === 0) {
      g.fillStyle = 'rgba(6,12,20,0.9)'; g.fillRect(cx - n * 0.13, cy - n * 0.09, n * 0.26, n * 0.2);
      g.fillStyle = css(tint(color, -0.2)); g.fillRect(cx - n * 0.1, cy - n * 0.06, n * 0.2, n * 0.14);
      for (const [col, lw] of [['rgba(6,12,20,0.85)', n * 0.08], ['#e8f4ff', n * 0.035]]) { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.arc(cx, cy, n * 0.32, 0, TAU); g.stroke(); }
      for (const [dx, dy] of [[-0.22, -0.16], [0.22, -0.16], [0, 0.26]]) dot(cx + dx * n, cy + dy * n);
    } else if (st === 1) {
      for (const [col, lw] of [['rgba(6,12,20,0.85)', n * 0.1], ['#fff3b0', n * 0.045]]) {
        line([[cx - n * 0.36, cy + n * 0.14], [cx + n * 0.18, cy + n * 0.14]], col, lw);
        line([[cx + n * 0.08, cy + n * 0.04], [cx + n * 0.2, cy + n * 0.14], [cx + n * 0.08, cy + n * 0.24]], col, lw);
      }
      const fx = cx + n * 0.3, fy = cy - n * 0.34;
      line([[fx, fy], [fx, fy + n * 0.5]], 'rgba(6,12,20,0.9)', n * 0.065);
      line([[fx, fy], [fx, fy + n * 0.5]], '#e8f4ff', n * 0.03);
      g.fillStyle = 'rgba(6,12,20,0.9)';
      g.beginPath(); g.moveTo(fx, fy - n * 0.025); g.lineTo(fx - n * 0.22, fy + n * 0.07); g.lineTo(fx, fy + n * 0.16); g.closePath(); g.fill();
      g.fillStyle = css(tint(color, 0.25));
      g.beginPath(); g.moveTo(fx - n * 0.01, fy + n * 0.005); g.lineTo(fx - n * 0.18, fy + n * 0.07); g.lineTo(fx - n * 0.01, fy + n * 0.13); g.closePath(); g.fill();
      dot(cx - n * 0.28, cy - n * 0.06); dot(cx - n * 0.1, cy - n * 0.1);
    } else {
      // the enemy tower: a dark red block with a light top at the upper right
      const tx = cx + n * 0.24, ty = cy - n * 0.2;
      g.fillStyle = 'rgba(6,12,20,0.9)'; g.fillRect(tx - n * 0.11, ty - n * 0.15, n * 0.22, n * 0.3);
      g.fillStyle = '#a83a32'; g.fillRect(tx - n * 0.08, ty - n * 0.12, n * 0.16, n * 0.24);
      g.fillStyle = '#ff8a72'; g.fillRect(tx - n * 0.08, ty - n * 0.12, n * 0.16, n * 0.05);
      for (const [col, lw] of [['rgba(6,12,20,0.85)', n * 0.1], ['#ff6a50', n * 0.05]]) {
        for (const k of [0, 1]) {
          const ox = cx - n * 0.06 + k * n * 0.12, oy = cy + n * 0.04 - k * n * 0.1;
          line([[ox - n * 0.1, oy - n * 0.04], [ox, oy - n * 0.02], [ox - n * 0.02, oy + n * 0.08]], col, lw);
        }
      }
      dot(cx - n * 0.3, cy + n * 0.16); dot(cx - n * 0.14, cy + n * 0.22); dot(cx - n * 0.3, cy - 0.0 * n);
    }
  } else if (action === 'fund') {
    // Add funds: a stack of ore crystals with a light plus badge
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.beginPath(); g.ellipse(cx, cy + n * 0.16, n * 0.3, n * 0.09, 0, 0, TAU); g.fill();
    for (const [dx, dy, s] of [[-0.12, 0.04, 0.8], [0.12, 0.06, 0.75], [0, -0.04, 1]]) {
      const x = cx + dx * n, y = cy + dy * n, w = n * 0.1 * s, h = n * 0.2 * s;
      g.fillStyle = 'rgba(6,12,20,0.9)';
      g.beginPath(); g.moveTo(x, y - h - n * 0.02); g.lineTo(x + w + n * 0.02, y); g.lineTo(x, y + h * 0.5 + n * 0.02); g.lineTo(x - w - n * 0.02, y); g.closePath(); g.fill();
      g.fillStyle = '#e0a050';
      g.beginPath(); g.moveTo(x, y - h); g.lineTo(x + w, y); g.lineTo(x, y + h * 0.5); g.lineTo(x - w, y); g.closePath(); g.fill();
      g.fillStyle = '#ffd890';
      g.beginPath(); g.moveTo(x, y - h); g.lineTo(x - w, y); g.lineTo(x, y); g.closePath(); g.fill();
    }
    badge(g, n, (bx, by, r) => { g.beginPath(); g.moveTo(bx - r * 0.5, by); g.lineTo(bx + r * 0.5, by); g.moveTo(bx, by - r * 0.5); g.lineTo(bx, by + r * 0.5); g.stroke(); });
  } else if (action === 'take') {
    // Take spare workers: two team-coloured workers (a body, a head in a yellow hard hat) and a curved arrow from the
    // left base to the right one
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.beginPath(); g.ellipse(cx, cy + n * 0.22, n * 0.38, n * 0.09, 0, 0, TAU); g.fill();
    for (const [x, col] of [[cx - n * 0.24, tint(color, -0.15)], [cx + n * 0.24, tint(color, 0.25)]]) {
      const by = cy + n * 0.14, hy = cy + n * 0.0, bw = n * 0.09, bh = n * 0.1, hr = n * 0.05;
      g.fillStyle = 'rgba(6,12,20,0.9)';
      g.beginPath(); g.ellipse(x, by, bw + n * 0.025, bh + n * 0.025, 0, 0, TAU); g.fill();
      g.beginPath(); g.arc(x, hy, hr + n * 0.025, 0, TAU); g.fill();
      g.fillStyle = css(col);
      g.beginPath(); g.ellipse(x, by, bw, bh, 0, 0, TAU); g.fill();
      g.fillStyle = '#e8c9a0';
      g.beginPath(); g.arc(x, hy, hr, 0, TAU); g.fill();
      g.fillStyle = '#ffd040';
      g.beginPath(); g.arc(x, hy - hr * 0.15, hr * 1.15, Math.PI, TAU); g.fill();
    }
    for (const [col, lw] of [['rgba(6,12,20,0.85)', n * 0.09], ['#fff3b0', n * 0.042]]) {
      g.strokeStyle = col; g.lineWidth = lw; g.lineCap = 'round'; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(cx - n * 0.22, cy - n * 0.06); g.quadraticCurveTo(cx, cy - n * 0.34, cx + n * 0.2, cy - n * 0.08); g.stroke();
      g.beginPath(); g.moveTo(cx + n * 0.06, cy - n * 0.1); g.lineTo(cx + n * 0.2, cy - n * 0.08); g.lineTo(cx + n * 0.2, cy - n * 0.22); g.stroke();
    }
  } else if (action === 'pulse') {
    // ground shadow and the core: a squat team-coloured crystal with a lit top face
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath(); g.ellipse(cx, cy + n * 0.1, n * 0.17, n * 0.06, 0, 0, TAU); g.fill();
    const top = css(tint(color, 0.45)), side = css(tint(color, -0.25)), dark = css(tint(color, -0.55));
    const w = n * 0.11, h = n * 0.17;
    g.fillStyle = side;
    g.beginPath(); g.moveTo(cx - w, cy - h * 0.1); g.lineTo(cx, cy + h * 0.55); g.lineTo(cx, cy - h * 0.25); g.closePath(); g.fill();
    g.fillStyle = dark;
    g.beginPath(); g.moveTo(cx + w, cy - h * 0.1); g.lineTo(cx, cy + h * 0.55); g.lineTo(cx, cy - h * 0.25); g.closePath(); g.fill();
    g.fillStyle = top;
    g.beginPath(); g.moveTo(cx - w, cy - h * 0.1); g.lineTo(cx, cy - h); g.lineTo(cx + w, cy - h * 0.1); g.lineTo(cx, cy - h * 0.25); g.closePath(); g.fill();
    g.drawImage(glowSprite('#e8f4ff'), cx - n * 0.14, cy - h - n * 0.1, n * 0.28, n * 0.28);
    // three arcs, wider and fainter outward, flattened like the ground plane; a dark under-stroke keeps them crisp
    for (let i = 0; i < 3; i++) {
      const r = n * (0.22 + i * 0.1), a = 0.95 - i * 0.22;
      for (const [col, lw] of [['rgba(6,12,20,0.7)', n * 0.045], [`rgba(226,240,255,${a})`, n * 0.022]]) {
        g.strokeStyle = col; g.lineWidth = lw; g.lineCap = 'round';
        g.beginPath(); g.ellipse(cx, cy - n * 0.02, r, r * 0.72, 0, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
        g.beginPath(); g.ellipse(cx, cy - n * 0.02, r, r * 0.72, 0, Math.PI * 0.12, Math.PI * 0.88); g.stroke();
      }
    }
    // the dots it finds: identical light points with a dark rim
    for (const [dx, dy] of [[-0.33, -0.16], [0.36, -0.08], [-0.24, 0.27], [0.29, 0.25]]) {
      g.fillStyle = 'rgba(6,12,20,0.85)';
      g.beginPath(); g.arc(cx + dx * n, cy + dy * n, n * 0.03, 0, TAU); g.fill();
      g.fillStyle = '#f4f8ff';
      g.beginPath(); g.arc(cx + dx * n, cy + dy * n, n * 0.019, 0, TAU); g.fill();
    }
  } else if (kind === 'ab') {
    // Deep Tier aimed spells (docs/ADVANCED.md 8.1): the area on the ground (a flattened ring in the team colour)
    // and the spell's own mark over it, in the status colour it leaves (casting.js STATUS_COLORS)
    const team = css(color), rim = 'rgba(6,12,20,0.85)';
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.beginPath(); g.ellipse(cx, cy + n * 0.12, n * 0.36, n * 0.17, 0, 0, TAU); g.fill();
    for (const [col, lw] of [[rim, n * 0.06], [team, n * 0.03]]) { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.ellipse(cx, cy + n * 0.12, n * 0.34, n * 0.15, 0, 0, TAU); g.stroke(); }
    g.lineCap = 'round'; g.lineJoin = 'round';
    if (arg === 'brace') {
      // two steel plates leaning together over the ring, riveted
      for (const sgn of [-1, 1]) {
        g.beginPath();
        g.moveTo(cx + sgn * n * 0.05, cy - n * 0.26); g.lineTo(cx + sgn * n * 0.24, cy - n * 0.16);
        g.lineTo(cx + sgn * n * 0.22, cy + n * 0.14); g.lineTo(cx + sgn * n * 0.04, cy + n * 0.06); g.closePath();
        g.fillStyle = sgn < 0 ? '#c3ccd6' : '#8c96a2'; g.fill();
        g.strokeStyle = rim; g.lineWidth = n * 0.03; g.stroke();
        g.fillStyle = '#eef2f6';
        g.beginPath(); g.arc(cx + sgn * n * 0.14, cy - n * 0.08, n * 0.022, 0, TAU); g.fill();
      }
    } else if (arg === 'rotsap') {
      // a fat sap drop splashing on the ring
      g.beginPath();
      g.moveTo(cx, cy - n * 0.3); g.quadraticCurveTo(cx + n * 0.2, cy - n * 0.02, cx, cy + n * 0.08);
      g.quadraticCurveTo(cx - n * 0.2, cy - n * 0.02, cx, cy - n * 0.3);
      g.fillStyle = '#8fa83a'; g.fill(); g.strokeStyle = rim; g.lineWidth = n * 0.03; g.stroke();
      g.fillStyle = '#e2f0b4';
      g.beginPath(); g.arc(cx - n * 0.05, cy - n * 0.07, n * 0.035, 0, TAU); g.fill();
      for (const [dx, dy] of [[-0.24, 0.1], [0.25, 0.08], [-0.12, 0.2], [0.14, 0.2]]) {
        g.fillStyle = rim; g.beginPath(); g.arc(cx + dx * n, cy + dy * n, n * 0.04, 0, TAU); g.fill();
        g.fillStyle = '#8fa83a'; g.beginPath(); g.arc(cx + dx * n, cy + dy * n, n * 0.026, 0, TAU); g.fill();
      }
    } else if (arg === 'shatter') {
      // a four-point white-gold spark with cracks running out over the ring
      for (const [col, lw] of [[rim, n * 0.06], ['#fff2b8', n * 0.026]]) {
        g.strokeStyle = col; g.lineWidth = lw;
        g.beginPath();
        g.moveTo(cx, cy - n * 0.02); g.lineTo(cx - n * 0.2, cy + n * 0.1);
        g.moveTo(cx, cy - n * 0.02); g.lineTo(cx + n * 0.22, cy + n * 0.06);
        g.moveTo(cx, cy - n * 0.02); g.lineTo(cx + n * 0.04, cy + n * 0.2);
        g.stroke();
      }
      const sy = cy - n * 0.12, a = n * 0.22, b = n * 0.05;
      g.beginPath();
      g.moveTo(cx, sy - a); g.lineTo(cx + b, sy - b); g.lineTo(cx + a, sy); g.lineTo(cx + b, sy + b);
      g.lineTo(cx, sy + a); g.lineTo(cx - b, sy + b); g.lineTo(cx - a, sy); g.lineTo(cx - b, sy - b); g.closePath();
      g.fillStyle = '#fff2b8'; g.fill(); g.strokeStyle = rim; g.lineWidth = n * 0.025; g.stroke();
    } else if (arg === 'broadside') {
      // Broadside (M7): three shells falling in a fan onto the ring, each with a short trail, and a burst in the middle
      for (const [dx, k] of [[-0.18, 0.9], [0, 1], [0.18, 0.9]]) {
        const tx = cx + dx * n, ty = cy + n * 0.08, sx = cx + dx * n * 0.4 - n * 0.16, sy = cy - n * 0.34 * k;
        for (const [col, lw] of [[rim, n * 0.05], ['#ffd08a', n * 0.022]]) { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(sx, sy); g.lineTo(tx - (tx - sx) * 0.35, ty - (ty - sy) * 0.35); g.stroke(); }
        g.fillStyle = rim; g.beginPath(); g.arc(tx - (tx - sx) * 0.3, ty - (ty - sy) * 0.3, n * 0.045, 0, TAU); g.fill();
        g.fillStyle = '#e9edf2'; g.beginPath(); g.arc(tx - (tx - sx) * 0.3, ty - (ty - sy) * 0.3, n * 0.03, 0, TAU); g.fill();
      }
      g.fillStyle = '#ffb347';
      g.beginPath();
      for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, r = i & 1 ? n * 0.06 : n * 0.13; g.lineTo(cx + Math.cos(a) * r, cy + n * 0.12 + Math.sin(a) * r * 0.55); }
      g.closePath(); g.fill(); g.strokeStyle = rim; g.lineWidth = n * 0.02; g.stroke();
    } else if (arg === 'shed') {
      // Shed Thorns (M7): a ring of thorns flung outwards from a dark bark knot, slow chevrons in the status colour
      g.fillStyle = '#4a3a26'; g.beginPath(); g.arc(cx, cy, n * 0.1, 0, TAU); g.fill();
      g.strokeStyle = rim; g.lineWidth = n * 0.025; g.stroke();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + 0.2, c0 = Math.cos(a), s0 = Math.sin(a);
        const bx = cx + c0 * n * 0.14, by = cy + s0 * n * 0.14, tx = cx + c0 * n * 0.33, ty = cy + s0 * n * 0.27;
        g.beginPath(); g.moveTo(bx - s0 * n * 0.035, by + c0 * n * 0.035); g.lineTo(tx, ty); g.lineTo(bx + s0 * n * 0.035, by - c0 * n * 0.035); g.closePath();
        g.fillStyle = '#c9b27a'; g.fill(); g.strokeStyle = rim; g.lineWidth = n * 0.018; g.stroke();
      }
      for (const [col, lw] of [[rim, n * 0.05], ['#a9b8d8', n * 0.025]]) { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(cx - n * 0.08, cy + n * 0.29); g.lineTo(cx, cy + n * 0.35); g.lineTo(cx + n * 0.08, cy + n * 0.29); g.stroke(); }
    } else if (arg === 'flare') {
      // Flare (M7): a white-gold burst over the ring with eight rays, the outer ring of light broken into arcs
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU, r0 = n * 0.12, r1 = i & 1 ? n * 0.26 : n * 0.34;
        for (const [col, lw] of [[rim, n * 0.055], ['#fff2b8', n * 0.026]]) { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy - n * 0.04 + Math.sin(a) * r0 * 0.8); g.lineTo(cx + Math.cos(a) * r1, cy - n * 0.04 + Math.sin(a) * r1 * 0.8); g.stroke(); }
      }
      g.fillStyle = rim; g.beginPath(); g.arc(cx, cy - n * 0.04, n * 0.11, 0, TAU); g.fill();
      g.fillStyle = '#fffbe6'; g.beginPath(); g.arc(cx, cy - n * 0.04, n * 0.085, 0, TAU); g.fill();
      g.fillStyle = team; g.beginPath(); g.arc(cx, cy - n * 0.04, n * 0.035, 0, TAU); g.fill();
    }
  }
  const c = canvas(size, size);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(big, 0, 0, size, size);
  const url = c.toDataURL();
  iconCache.set(key, url);
  return url;
}

// ================================================================== debug: team-colour coverage
/**
 * Debug (#debug: window.__riftArt.coverage()): how much of each unit and structure shows the team colour. Every look
 * is drawn twice, in two far-apart colours; a solid pixel counts as team-coloured when the two renders differ by more
 * than `strong` (sum of RGB differences, of 765). Returns { id: fraction } for the given zoom step (px per tile).
 */
export function teamCoverage(zb = 47, strong = 150) {
  const A = '#ff00ff', B = '#00c000';
  const count = (ca, cb) => {
    const w = ca.width, h = ca.height;
    const da = ca.getContext('2d').getImageData(0, 0, w, h).data, db = cb.getContext('2d').getImageData(0, 0, w, h).data;
    let solid = 0, team = 0;
    for (let i = 0; i < da.length; i += 4) {
      if (da[i + 3] < 170) continue;
      solid++;
      if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > strong) team++;
    }
    return solid ? team / solid : 0;
  };
  const out = {};
  for (const T of Object.values(TYPES)) {
    if (T.kind === 'unit' && MODELS[T.id]) {
      const r = (T.radius / TILE) * zb;
      out[T.id] = count(renderUnit(T.id, A, 0.4, 0, 0, r, false).c, renderUnit(T.id, B, 0.4, 0, 0, r, false).c);
      out[T.id + ':far'] = count(renderUnit(T.id, A, 0.4, 0, 0, r, false, true).c, renderUnit(T.id, B, 0.4, 0, 0, r, false, true).c);
    } else if (T.kind === 'building') {
      out[T.id] = count(renderBuildingLook(T, A, zb, 'n'), renderBuildingLook(T, B, zb, 'n'));
      out[T.id + ':build'] = count(renderBuildingLook(T, A, zb, 'c5'), renderBuildingLook(T, B, zb, 'c5'));
    }
  }
  return out;
}
if (typeof location !== 'undefined' && location.hash.includes('debug') && globalThis.__riftArt) globalThis.__riftArt.coverage = teamCoverage;
