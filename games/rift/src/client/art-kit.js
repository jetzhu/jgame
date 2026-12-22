// Art toolkit: colours, the sprite cache and lit drawing primitives shared by art-units.js and art-buildings.js.
// Everything here runs while pre-rendering sprites (gradients are fine); per-frame code only blits the results.
// Light comes from the top-left of the screen: highlights on top/left edges, shadows fall to the bottom-right.

import { factionAccents } from './palette.js';

export const TAU = Math.PI * 2;
/** screen-space direction toward the light (unit vector) */
export const LIGHT = [-0.6, -0.8];

// ------------------------------------------------------------------ colours
const rgbMemo = new Map();
/** '#rrggbb' or [r,g,b] -> [r,g,b] */
export function rgbOf(c) {
  if (typeof c !== 'string') return c;
  let v = rgbMemo.get(c);
  if (!v) {
    const n = parseInt(c.slice(1), 16);
    v = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    rgbMemo.set(c, v);
  }
  return v;
}
const cl = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
const cssMemo = new Map();
export function css(c, a = 1) {
  c = rgbOf(c);
  const r = cl(c[0]), g = cl(c[1]), b = cl(c[2]);
  const ai = a >= 1 ? 100 : a <= 0 ? 0 : Math.round(a * 100);
  const key = ((r * 256 + g) * 256 + b) * 101 + ai;
  let v = cssMemo.get(key);
  if (v === undefined) {
    v = ai >= 100 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${ai / 100})`;
    if (cssMemo.size > 20000) cssMemo.clear();
    cssMemo.set(key, v);
  }
  return v;
}
/** k > 0 mixes toward white, k < 0 toward black */
export function tint(c, k) {
  c = rgbOf(c);
  return k >= 0 ? [c[0] + (255 - c[0]) * k, c[1] + (255 - c[1]) * k, c[2] + (255 - c[2]) * k] : [c[0] * (1 + k), c[1] * (1 + k), c[2] * (1 + k)];
}
export function mixc(a, b, t) {
  a = rgbOf(a); b = rgbOf(b);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
/** a team colour pushed to stay saturated and readable on armour (very light colours get a little darker) */
export function teamTone(c) {
  c = rgbOf(c);
  const l = (c[0] + c[1] + c[2]) / 3;
  return l > 200 ? tint(c, -0.12) : c;
}

/**
 * Faction accents that are not team colour, moved aside when the team colour is close to them (palette.js
 * factionAccents): Thornkin amber eyes and glands, Lumen teal crystal light and violet halos, Forge hazard yellow.
 */
const accMemo = new Map();
export function accents(team) {
  const key = typeof team === 'string' ? team : css(team);
  let v = accMemo.get(key);
  if (!v) {
    const c = rgbOf(team);
    const hex = '#' + c.map((x) => cl(x).toString(16).padStart(2, '0')).join('');
    v = factionAccents(hex);
    accMemo.set(key, v);
  }
  return v;
}

export function hash(a, b = 0, c = 0) {
  let h = (a * 374761393 + b * 668265263 + c * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ------------------------------------------------------------------ canvases and the sprite cache
export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

/**
 * Bounded sprite cache: entries are {c: canvas, ax, ay (anchor px), u (last use tick)}. When the pixel bytes pass
 * `max`, the least recently used entries are dropped down to 75%.
 */
export class SpriteCache {
  constructor(max) {
    this.map = new Map();
    this.bytes = 0;
    this.max = max;
    this.tick = 0;
  }
  get(key) {
    const v = this.map.get(key);
    if (v) v.u = this.tick;
    return v;
  }
  put(key, c, ax, ay) {
    const v = { c, ax, ay, u: this.tick };
    const old = this.map.get(key);
    if (old) this.bytes -= old.c.width * old.c.height * 4;
    this.map.set(key, v);
    this.bytes += c.width * c.height * 4;
    if (this.bytes > this.max) this.evict();
    return v;
  }
  evict() {
    const all = [...this.map.entries()].sort((a, b) => a[1].u - b[1].u);
    for (const [k, v] of all) {
      if (this.bytes <= this.max * 0.75) break;
      if (v.u === this.tick) break; // never drop what this frame is using
      this.map.delete(k);
      this.bytes -= v.c.width * v.c.height * 4;
    }
  }
  clear() { this.map.clear(); this.bytes = 0; }
}

export const cache = new SpriteCache(80 * 1024 * 1024);

/** per-frame pre-render budget (ms); callers fall back to a nearby cached sprite once it is spent */
export const budget = { frame: -1, spent: 0, limit: 3, made: 0, total: 0 };
function resetBudget() {
  budget.total += budget.spent;
  budget.spent = 0;
  cache.tick++;
}
/** the renderer calls this once per drawn frame (the animation clock stands still while paused, so a frame can't be
 *  told from the clock alone); drawing outside the renderer falls back to beginFrame(now) */
export function newFrame() {
  budget.driven = true;
  budget.frame++;
  resetBudget();
}
export function beginFrame(now) {
  if (budget.driven || now === budget.frame) return;
  budget.frame = now;
  resetBudget();
}
// debug builds (#debug in the URL) can read the sprite cache stats
if (typeof location !== 'undefined' && location.hash.includes('debug')) globalThis.__riftArt = { budget, cache };
export const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** zoom buckets (px per tile): sprites are drawn for the bucket at or above z and scaled down a little */
export const ZB = [10, 13, 16, 20, 25, 31, 38, 47, 58, 72, 90, 112];
export function zBucket(z) {
  for (const b of ZB) if (b >= z) return b;
  return ZB[ZB.length - 1];
}

// ------------------------------------------------------------------ paths
export function pPoly(pts) {
  const p = new Path2D();
  p.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) p.lineTo(pts[i], pts[i + 1]);
  p.closePath();
  return p;
}
/** smooth closed curve through the midpoints of a polygon (organic shapes) */
export function pBlob(pts) {
  const n = pts.length / 2;
  const p = new Path2D();
  const mx = (i) => (pts[(2 * i) % pts.length] + pts[(2 * (i + 1)) % pts.length]) / 2;
  const my = (i) => (pts[(2 * i + 1) % pts.length] + pts[(2 * (i + 1) + 1) % pts.length]) / 2;
  p.moveTo(mx(n - 1), my(n - 1));
  for (let i = 0; i < n; i++) p.quadraticCurveTo(pts[2 * i], pts[2 * i + 1], mx(i), my(i));
  p.closePath();
  return p;
}
export function pEll(x, y, rx, ry, rot = 0) {
  const p = new Path2D();
  p.ellipse(x, y, Math.max(0.001, rx), Math.max(0.001, ry), rot, 0, TAU);
  return p;
}
export function pRect(x, y, w, h, r = 0) {
  const p = new Path2D();
  r = Math.min(r, w / 2, h / 2);
  if (r <= 0) { p.rect(x, y, w, h); return p; }
  p.moveTo(x + r, y);
  p.arcTo(x + w, y, x + w, y + h, r);
  p.arcTo(x + w, y + h, x, y + h, r);
  p.arcTo(x, y + h, x, y, r);
  p.arcTo(x, y, x + w, y, r);
  p.closePath();
  return p;
}
/** mirror a half outline (front to back, y <= 0) about the x axis into a closed symmetric polygon */
export function sym(half) {
  const out = half.slice();
  for (let i = half.length - 2; i >= 0; i -= 2) {
    if (half[i + 1] === 0) continue;
    out.push(half[i], -half[i + 1]);
  }
  return out;
}
export function regular(x, y, r, n, rot = 0, sq = 1) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * TAU;
    pts.push(x + Math.cos(a) * r, y + Math.sin(a) * r * sq);
  }
  return pts;
}

// ------------------------------------------------------------------ the unit kit (rotating local space)
/**
 * Draws lit parts in a unit's local space (facing +x, 1 unit = the unit's radius). The light stays fixed on screen,
 * so it is converted into local coordinates for the facing `ang`.
 */
export class Kit {
  constructor(ctx, ang, px) {
    this.ctx = ctx;
    const [sx, sy] = LIGHT;
    const c = Math.cos(ang), s = Math.sin(ang);
    this.lx = sx * c + sy * s;
    this.ly = -sx * s + sy * c;
    this.px = px; // one screen pixel in local units
  }
  /** lit solid: gradient across the light direction, bevel bands, thin dark outline. o: {x,y,R,hi,lo,bev,ol,lift,gloss} */
  solid(p, col, o = {}) {
    const { ctx, lx, ly, px } = this;
    const c = rgbOf(col);
    const x = o.x || 0, y = o.y || 0, R = o.R || 1;
    const pxR = R / px; // size on screen
    if (o.lift) this.cast(p, o.lift, o.liftA);
    if (pxR < 3.5) {
      ctx.fillStyle = css(tint(c, -0.08));
      ctx.fill(p);
    } else {
      const g = ctx.createLinearGradient(x + lx * R, y + ly * R, x - lx * R, y - ly * R);
      g.addColorStop(0, css(tint(c, o.hi ?? 0.32)));
      g.addColorStop(0.45, css(c));
      g.addColorStop(1, css(tint(c, -(o.lo ?? 0.5))));
      ctx.fillStyle = g;
      ctx.fill(p);
    }
    const b = Math.max(o.bev ?? R * 0.14, px * 0.9);
    if (b > 0 && pxR >= 7 && b / px >= 0.7) {
      ctx.save();
      ctx.clip(p);
      ctx.lineWidth = b * 1.6;
      ctx.translate(-lx * b * 0.8, -ly * b * 0.8);
      ctx.strokeStyle = css(tint(c, 0.62), 0.75);
      ctx.stroke(p);
      ctx.translate(lx * b * 1.6, ly * b * 1.6);
      ctx.strokeStyle = css(tint(c, -0.6), 0.5);
      ctx.stroke(p);
      ctx.restore();
    }
    if (o.gloss && pxR >= 4) this.gloss(x + lx * R * 0.35, y + ly * R * 0.35, R * 0.45 * (o.glossR || 1), o.gloss);
    if (o.ol !== 0) {
      ctx.lineWidth = (o.ol || 0.9) * px;
      ctx.strokeStyle = 'rgba(8,10,12,0.5)';
      ctx.stroke(p);
    }
  }
  /** shadow of a raised part onto what is already drawn (not onto empty pixels) */
  cast(p, lift, a = 0.38) {
    const { ctx, lx, ly } = this;
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.translate(-lx * lift, -ly * lift);
    ctx.fillStyle = `rgba(0,0,0,${a})`;
    ctx.fill(p);
    ctx.restore();
  }
  /** shaded ball */
  sphere(x, y, r, col, o = {}) {
    const { ctx, lx, ly, px } = this;
    const c = rgbOf(col);
    if (o.lift) this.cast(pEll(x, y, r, r), o.lift);
    if (r / px < 2.5) {
      ctx.fillStyle = css(c);
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      return;
    }
    const g = ctx.createRadialGradient(x + lx * r * 0.45, y + ly * r * 0.45, r * 0.05, x, y, r);
    g.addColorStop(0, css(tint(c, o.hi ?? 0.55)));
    g.addColorStop(0.5, css(c));
    g.addColorStop(1, css(tint(c, -(o.lo ?? 0.55))));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    if (o.gloss) this.gloss(x + lx * r * 0.42, y + ly * r * 0.42, r * 0.35, o.gloss);
    if (o.ol !== 0) { ctx.lineWidth = 0.9 * px; ctx.strokeStyle = 'rgba(8,10,12,0.55)'; ctx.stroke(); }
  }
  /** soft white specular spot */
  gloss(x, y, r, a = 0.6) {
    const { ctx } = this;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  /** cockpit glass / visor: dark toward the shade side, a bright streak toward the light */
  glass(p, x, y, R, col = '#8fe6ff') {
    const { ctx, lx, ly, px } = this;
    const c = rgbOf(col);
    const g = ctx.createLinearGradient(x + lx * R, y + ly * R, x - lx * R, y - ly * R);
    g.addColorStop(0, css(tint(c, 0.7)));
    g.addColorStop(0.35, css(c));
    g.addColorStop(1, css(tint(c, -0.75)));
    ctx.fillStyle = g;
    ctx.fill(p);
    ctx.lineWidth = 0.8 * px;
    ctx.strokeStyle = 'rgba(6,10,14,0.7)';
    ctx.stroke(p);
  }
  /** emissive glow (lights, eyes, crystal cores) */
  glow(x, y, r, col, a = 1, core = true) {
    const { ctx } = this;
    const c = rgbOf(col);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    if (core) g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(core ? 0.25 : 0, css(tint(c, 0.3), a));
    g.addColorStop(0.6, css(c, a * 0.45));
    g.addColorStop(1, css(c, 0));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
  }
  /** cylinder seen from the side (barrels, pipes, legs): dark body, lit stripe on the light side */
  tube(pts, w, col, o = {}) {
    const { ctx, lx, ly, px } = this;
    const c = rgbOf(col);
    ctx.lineCap = o.cap || 'round';
    ctx.lineJoin = 'round';
    const path = new Path2D();
    path.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) path.lineTo(pts[i], pts[i + 1]);
    if (o.lift) {
      ctx.save(); ctx.globalCompositeOperation = 'source-atop'; ctx.translate(-lx * o.lift, -ly * o.lift);
      ctx.lineWidth = w; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.stroke(path); ctx.restore();
    }
    ctx.lineWidth = w + px * 1.4;
    ctx.strokeStyle = 'rgba(8,10,12,0.65)';
    ctx.stroke(path);
    ctx.lineWidth = w;
    ctx.strokeStyle = css(tint(c, -0.35));
    ctx.stroke(path);
    if (w / px < 2) return;
    ctx.save();
    ctx.translate(lx * w * 0.18, ly * w * 0.18);
    ctx.lineWidth = w * 0.45;
    ctx.strokeStyle = css(tint(c, 0.25));
    ctx.stroke(path);
    ctx.translate(lx * w * 0.1, ly * w * 0.1);
    ctx.lineWidth = w * 0.16;
    ctx.strokeStyle = css(tint(c, 0.7), 0.8);
    ctx.stroke(path);
    ctx.restore();
  }
  /** engraved panel line */
  groove(x1, y1, x2, y2, w = 0.04) {
    const { ctx, lx, ly, px } = this;
    const lw = Math.max(w, px * 0.8);
    ctx.lineCap = 'butt';
    ctx.lineWidth = lw;
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath(); ctx.moveTo(x1 - lx * lw, y1 - ly * lw); ctx.lineTo(x2 - lx * lw, y2 - ly * lw); ctx.stroke();
  }
  rivet(x, y, r = 0.035) {
    const { ctx, lx, ly } = this;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath(); ctx.arc(x - lx * r * 0.5, y - ly * r * 0.5, r, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.arc(x + lx * r * 0.3, y + ly * r * 0.3, r * 0.75, 0, TAU); ctx.fill();
  }
  /** diagonal hazard stripes clipped to a path */
  stripes(p, a, b, w = 0.12, x0 = -2, x1 = 2) {
    const { ctx } = this;
    ctx.save();
    ctx.clip(p);
    ctx.fillStyle = css(a);
    ctx.fillRect(-3, -3, 6, 6);
    ctx.fillStyle = css(b);
    for (let x = x0; x < x1; x += w * 2) {
      ctx.beginPath(); ctx.moveTo(x, -3); ctx.lineTo(x + w, -3); ctx.lineTo(x + w + 6, 3); ctx.lineTo(x + 6, 3); ctx.fill();
    }
    ctx.restore();
  }
}

// ------------------------------------------------------------------ shared small sprites
/** soft round glow sprite (cached per colour); draw it with globalAlpha / 'lighter' for pulsing lights */
export function glowSprite(col, size = 64) {
  const key = `glow|${col}|${size}`;
  let v = cache.get(key);
  if (v) return v.c;
  const c = canvas(size, size);
  const g = c.getContext('2d');
  const k = new Kit(g, 0, 1);
  k.glow(size / 2, size / 2, size / 2, col, 1, true);
  v = cache.put(key, c, size / 2, size / 2);
  return c;
}
/** soft dark ellipse for hovering units and floating parts */
export function blobShadow() {
  const key = 'blobshadow';
  let v = cache.get(key);
  if (v) return v.c;
  const c = canvas(64, 64);
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.5)');
  gr.addColorStop(0.55, 'rgba(0,0,0,0.32)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  cache.put(key, c, 32, 32);
  return c;
}

/** silhouette of a canvas in one colour (for drop shadows) */
export function silhouette(src, col = 'rgba(0,0,0,1)') {
  const c = canvas(src.width, src.height);
  const g = c.getContext('2d');
  g.drawImage(src, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = col;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}
