// Animated terrain overlay: glints twinkling in travelling bands over deep water, slow heat pulses over lava.
// Everything is pre-rendered; a frame only blits images, additively. No per-frame canvas edits, gradients,
// filters or shadows. Brightness follows a cosine in time whose phase varies smoothly in space, so it reads as
// moving waves and loops seamlessly.
// - water: a few hundred tiny glint sprites (cheap: they cover little screen area, even zoomed in)
// - lava (small areas): per 8x8-tile cell, a loop of NF small frames; the two nearest are cross-faded
import { FBM, hash2, samp1 } from './terrain-noise.js';

const CS = 8; // tiles per anim cell
const MR = 10; // frame px per tile
const NF = 8; // frames per loop
const GLINTS_MAX = 1500; // water glints considered per frame (about 40 % of them are lit at a time)
const LAVA_BUILDS = 2; // lava cells whose frames may be built per drawn frame (about 2-4 ms each in software)

const cache = new WeakMap();

/** per-map animation data, or null when the map has no water; depthAt(wx, wy) = tiles into the water */
export function buildAnim(game, th, depthAt) {
  const m = game.map;
  let a = cache.get(m);
  if (a !== undefined) return a;
  if (!m.tiles.some((t) => t === 2)) { cache.set(m, null); return null; }
  const cells = new Map();
  for (let cy = 0; cy < Math.ceil(m.h / CS); cy++)
    for (let cx = 0; cx < Math.ceil(m.w / CS); cx++) {
      let any = false;
      for (let y = cy * CS; y < Math.min(m.h, cy * CS + CS) && !any; y++)
        for (let x = cx * CS; x < Math.min(m.w, cx * CS + CS); x++) if (m.tiles[y * m.w + x] === 2) { any = true; break; }
      if (any) cells.set(cy * 1000 + cx, { cx, cy, frames: null });
    }
  a = { cells, lava: !!th.lava, heat: th.heat || [255, 150, 60], depthAt, glints: th.lava ? null : glints(m, depthAt), sprite: th.lava ? null : glintSprite() };
  cache.set(m, a);
  return a;
}

/** glints per 8x8 cell: flat arrays [x, y, phase, size] in tiles */
function glints(m, depthAt) {
  const by = new Map();
  for (let ty = 0; ty < m.h; ty++)
    for (let tx = 0; tx < m.w; tx++) {
      if (m.tiles[ty * m.w + tx] !== 2) continue;
      for (let k = 0; k < 2; k++) {
        const x = tx + hash2(tx, ty, 300 + k), y = ty + hash2(tx, ty, 310 + k);
        if (depthAt(x, y) < 0.45) continue;
        const key = Math.floor(y / CS) * 1000 + Math.floor(x / CS);
        let l = by.get(key);
        if (!l) by.set(key, (l = []));
        const phase = samp1(FBM, x * 2.5 + 9, y * 2.5 + 3) * 18 + (x + y) * 0.8 + hash2(tx, ty, 320 + k) * 1.5;
        l.push(x, y, phase, 0.5 + 0.6 * hash2(tx, ty, 330 + k));
      }
    }
  return by;
}

/** a small soft, slightly elongated highlight */
function glintSprite() {
  const W = 24, H = 12, c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d'), img = g.createImageData(W, H), d = img.data;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5 - W / 2) / (W / 2), v = (y + 0.5 - H / 2) / (H / 2);
      const r = Math.sqrt(u * u + v * v);
      const a = r >= 1 ? 0 : (1 - r) * (1 - r) * (0.6 + 0.4 * (1 - Math.abs(v)));
      const o = (y * W + x) * 4;
      d[o] = 225; d[o + 1] = 242; d[o + 2] = 255; d[o + 3] = a * 255;
    }
  g.putImageData(img, 0, 0);
  return c;
}

/** lava: the loop of frames for one cell */
function frames(a, c) {
  const S = CS * MR, n = S * S;
  const amp = new Float32Array(n), phase = new Float32Array(n);
  let used = false;
  for (let py = 0; py < S; py++)
    for (let px = 0; px < S; px++) {
      const wx = c.cx * CS + (px + 0.5) / MR, wy = c.cy * CS + (py + 0.5) / MR;
      const d = a.depthAt(wx, wy);
      const i = py * S + px;
      const t = (d - 0.25) / 0.6, mask = t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
      const blob = Math.max(0, Math.min(1, (samp1(FBM, wx * 6, wy * 6 + 40) - 0.4) / 0.3));
      amp[i] = mask * blob;
      phase[i] = samp1(FBM, wx * 1.5 + 9, wy * 1.5 + 3) * 14;
      if (amp[i] > 0.01) used = true;
    }
  if (!used) return [];
  const col = a.heat;
  const out = [];
  for (let f = 0; f < NF; f++) {
    const cv = document.createElement('canvas');
    cv.width = S; cv.height = S;
    const g = cv.getContext('2d');
    const img = g.createImageData(S, S), d = img.data;
    const ph = (f / NF) * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      if (amp[i] <= 0.01) continue;
      const w = 0.5 + 0.5 * Math.cos(ph + phase[i]);
      const v = amp[i] * w * w;
      d[i * 4] = col[0]; d[i * 4 + 1] = col[1]; d[i * 4 + 2] = col[2]; d[i * 4 + 3] = v * 255;
    }
    g.putImageData(img, 0, 0);
    out.push(cv);
  }
  return out;
}

export function lavaAnim(ctx, a, cx, cy, z, W, H, now) {
  const period = 5200, alpha = 0.45;
  const t = (now / period) * NF;
  const f0 = Math.floor(t), mix = t - f0, i0 = ((f0 % NF) + NF) % NF, i1 = (i0 + 1) % NF;
  const size = CS * z + 1;
  const x0 = Math.max(0, Math.floor(cx / CS)), x1 = Math.floor((cx + W / z) / CS);
  const y0 = Math.max(0, Math.floor(cy / CS)), y1 = Math.floor((cy + H / z) / CS);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.imageSmoothingEnabled = true;
  // frames are built the first time a cell comes into view, a few per drawn frame, so a first zoom-out over a big
  // lava field never stalls one frame; a cell not built yet just shows no heat pulse for a few frames
  let builds = LAVA_BUILDS;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const c = a.cells.get(y * 1000 + x);
      if (!c) continue;
      if (!c.frames) {
        if (builds <= 0) continue;
        builds--;
        c.frames = frames(a, c);
      }
      if (!c.frames.length) continue;
      const sx = (x * CS - cx) * z, sy = (y * CS - cy) * z;
      ctx.globalAlpha = alpha * (1 - mix);
      ctx.drawImage(c.frames[i0], sx, sy, size, size);
      ctx.globalAlpha = alpha * mix;
      ctx.drawImage(c.frames[i1], sx, sy, size, size);
    }
  ctx.restore();
}

export function waterAnim(ctx, a, cx, cy, z, W, H, now) {
  const ph = (now / 3200) * Math.PI * 2;
  const x0 = Math.max(0, Math.floor(cx / CS)), x1 = Math.floor((cx + W / z) / CS);
  const y0 = Math.max(0, Math.floor(cy / CS)), y1 = Math.floor((cy + H / z) / CS);
  const sw = Math.max(5, z * 0.42), sh = sw * 0.5, spr = a.sprite;
  // a big lake seen from far holds thousands of glints: draw at most about GLINTS_MAX of them (every n-th one)
  let total = 0;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const l = a.glints.get(y * 1000 + x);
      if (l) total += l.length;
    }
  const stride = 4 * Math.max(1, Math.ceil(total / 4 / GLINTS_MAX));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const l = a.glints.get(y * 1000 + x);
      if (!l) continue;
      for (let i = 0; i < l.length; i += stride) {
        const w = Math.cos(ph + l[i + 2]);
        if (w < 0.35) continue;
        const b = (w - 0.35) / 0.65;
        ctx.globalAlpha = b * b * 0.7;
        const s = l[i + 3];
        ctx.drawImage(spr, (l[i] - cx) * z - sw * s * 0.5, (l[i + 1] - cy) * z - sh * s * 0.5, sw * s, sh * s);
      }
    }
  ctx.restore();
}

