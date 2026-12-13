// Terrain: map themes, chunk images (cached by the renderer), minimap base, animated overlays.
// Client-only art: floats are fine here (nothing feeds back into the simulation). Everything is a pure function of
// the map and world position (hash-based noise, no Math.random), so every player sees the same terrain.
//
// Look: pre-lit top-down ground. Light comes from the top-left. Rock is drawn as raised plateaus: a lit top, a
// shaded cliff wall on south/east faces drawn inside the rock tiles, a rim highlight, ambient occlusion and a cast
// shadow on the ground at the foot. Water has a depth ramp, wet banks and foam; lava has a cooled crust edge and
// glowing seams between crust plates.
// Pipeline per chunk: shapes come from per-map distance fields (terrain-fields.js); slowly varying values (material
// weights, light, edge distances, shadow) are evaluated on a coarse control grid and interpolated; per pixel the
// ground blends four baked seamless materials (terrain-materials.js) and adds cliffs, shores and the world edge.
// The animated overlay (terrain-anim.js) is pre-rendered and only blitted each frame.
import { hash2, FBM, R, samp1, samp3, cell } from './terrain-noise.js';
import { mapFields, field, field0, F } from './terrain-fields.js';
import { materials, pebbles, PB } from './terrain-materials.js';
import { lavaAnim, waterAnim, buildAnim } from './terrain-anim.js';

export { hash2 };
export const CHUNK = 32; // tiles per terrain chunk
export const TS = 24; // terrain cache px per tile

// Palettes. ground/ground2/rock/rockTop/water/water2/lava are the legacy summary colours (others may read them).
export const THEMES = {
  duel: {
    kind: 0, name: 'volcanic',
    ground: [62, 55, 52], ground2: [92, 86, 82], rock: [44, 38, 38], rockTop: [86, 76, 72], water: [255, 112, 32], water2: [255, 196, 64], lava: true,
    g: { base: [60, 54, 52], alt: [84, 80, 78], alt2: [76, 54, 46], alt3: [86, 62, 52] },
    top: [80, 72, 70], top2: [96, 86, 80], wall: [44, 38, 38], wall2: [58, 50, 48], wall3: [34, 30, 31], rim: [150, 132, 120],
    shallow: [255, 120, 30], deep: [255, 214, 110], bank: [40, 28, 25], foam: [255, 170, 60],
    scree: [70, 62, 60],
  },
  crossing: {
    kind: 1, name: 'industrial',
    ground: [80, 80, 77], ground2: [110, 108, 102], rock: [62, 64, 68], rockTop: [108, 108, 104], water: [26, 48, 60], water2: [70, 110, 120],
    g: { base: [84, 84, 80], alt: [70, 68, 64], alt2: [122, 120, 113], alt3: [94, 84, 76] },
    top: [104, 105, 102], top2: [86, 92, 82], wall: [60, 62, 67], wall2: [76, 78, 82], wall3: [48, 50, 55], rim: [170, 172, 168],
    shallow: [48, 74, 80], deep: [14, 28, 38], bank: [54, 52, 48], foam: [150, 160, 158],
    scree: [92, 92, 90],
  },
  winds: {
    kind: 2, name: 'savanna',
    ground: [140, 118, 80], ground2: [122, 114, 66], rock: [140, 88, 62], rockTop: [176, 138, 96], water: [28, 84, 132], water2: [64, 140, 190],
    g: { base: [146, 122, 84], alt: [126, 118, 80], alt2: [138, 110, 86], alt3: [162, 142, 104] },
    top: [172, 134, 94], top2: [188, 152, 108], wall: [172, 108, 72], wall2: [138, 86, 60], wall3: [194, 138, 94], rim: [232, 200, 150],
    shallow: [58, 96, 92], deep: [22, 56, 90], bank: [92, 76, 54], foam: [190, 196, 186],
    scree: [150, 112, 82],
  },
};

// legacy smooth noise (others import it)
export function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s), c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export const rgb = (c, k = 1) => `rgb(${Math.max(0, Math.min(255, c[0] * k)) | 0},${Math.max(0, Math.min(255, c[1] * k)) | 0},${Math.max(0, Math.min(255, c[2] * k)) | 0})`;
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function shade(hex, k) {
  return rgb(hexToRgb(hex), k);
}


// ------------------------------------------------------------------ composition helpers
const LX = -0.8, LY = -0.6; // direction towards the light (top-left), screen plane
const VOID = [5, 7, 10];
const INV = 1 / 255;

const smooth = (a, b, x) => {
  let t = (x - a) / (b - a);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
};
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

// current colour (the shaders write here instead of allocating)
const C = new Float64Array(3);
const set = (c, k) => { C[0] = c[0] * k; C[1] = c[1] * k; C[2] = c[2] * k; };
const lerpTo = (c, t) => { C[0] += (c[0] - C[0]) * t; C[1] += (c[1] - C[1]) * t; C[2] += (c[2] - C[2]) * t; };
const lerp3 = (a, b, t, k) => { C[0] = (a[0] + (b[0] - a[0]) * t) * k; C[1] = (a[1] + (b[1] - a[1]) * t) * k; C[2] = (a[2] + (b[2] - a[2]) * t) * k; };
const mul = (k) => { C[0] *= k; C[1] *= k; C[2] *= k; };

// context of the build in progress
let TH = null, FL = null, M = null, MT = null, AA = 1 / TS;

function begin(game, th, ts) {
  TH = th;
  M = game.map;
  FL = mapFields(M);
  MT = materials(th, ts);
  AA = 1 / ts;
}

/** rock outline inset (tiles) inside the rock tiles: keeps walkable tiles clear and makes outlines natural */
function edgeInset(wx, wy) {
  const n = samp1(FBM, wx * 4 + 13, wy * 4 + 71) * 0.8 + samp1(FBM, wx * 13 + 7, wy * 13 + 3) * 0.2;
  const v = (n - 0.4) * 0.8;
  return v < 0.02 ? 0.02 : v > 0.3 ? 0.3 : v;
}
const waterInset = (wx, wy) => 0.02 + 0.1 * samp1(FBM, wx * 6 + 101, wy * 6 + 7);

// ------------------------------------------------------------------ control grid
// Slowly varying values are evaluated Q times per tile and interpolated per pixel:
// material weights w0..w3, light, rock edge distance fe, water edge distance fwe, cast shadow, cliff height,
// smooth rock edge distance (cliff rims).
const Q = 4;
const NCH = 10;
const W4 = new Float64Array(4);
const lerpW = (m, t) => { W4[0] *= 1 - t; W4[1] *= 1 - t; W4[2] *= 1 - t; W4[3] *= 1 - t; W4[m] += t; };

function control(wx, wy, out, o) {
  const A = samp1(FBM, wx * 1.3 + 31, wy * 1.3 + 17);
  const B = samp1(FBM, wx * 1.1 - wy * 0.9 + 101, wx * 0.9 + wy * 1.1 + 57);
  const Mv = samp3(FBM, wx * 7 + 5, wy * 7 + 9), mgx = R[1], mgy = R[2];
  const V = samp1(FBM, wx * 0.45 + 200, wy * 0.45 + 300);
  const D2 = samp1(FBM, wx * 12 + 11, wy * 12 + 3);
  W4[0] = 1; W4[1] = 0; W4[2] = 0; W4[3] = 0;
  let light = (1 + (mgx + mgy) * 3) * (0.9 + 0.2 * V);
  const kind = TH.kind;
  if (kind === 2) {
    const wg = smooth(0.43, 0.6, A + (Mv - 0.5) * 0.45 + (D2 - 0.5) * 0.12);
    const wd = smooth(0.57, 0.7, B + (Mv - 0.5) * 0.3) * (1 - wg);
    const wp = smooth(0.5, 0.72, 1 - B) * (1 - wg) * 0.55;
    lerpW(3, wp); lerpW(2, wd * 0.7); lerpW(1, wg);
  } else if (kind === 0) {
    const wa = smooth(0.63, 0.76, A + (D2 - 0.5) * 0.1);
    const wc = smooth(0.54, 0.66, B + (Mv - 0.5) * 0.25) * (1 - wa);
    const sco = smooth(0.45, 0.75, Mv) * (1 - wa) * 0.5;
    lerpW(3, sco); lerpW(2, wc); lerpW(1, wa * 0.85);
  } else {
    const ws = smooth(0.62, 0.66, A + (Mv - 0.5) * 0.1 + (D2 - 0.5) * 0.12);
    const wr = smooth(0.66, 0.8, samp1(FBM, wx * 4.3 + 77, wy * 4.3 + 5)) * 0.6;
    lerpW(1, smooth(0.45, 0.7, B) * 0.8); lerpW(3, wr); lerpW(2, ws);
    const wo = smooth(0.66, 0.74, B + (D2 - 0.5) * 0.1);
    light *= 1 - 0.36 * wo; // oil stains
  }
  const fr = field(FL.rock, FL.gw, FL.gh, wx, wy);
  const H = F[3];
  const ins = fr > -1.7 ? edgeInset(wx, wy) : 0;
  const fe = fr - ins, fs = field0(FL.rockS, FL.gw, FL.gh, wx, wy) - ins;
  let fwe = -9;
  if (FL.water) {
    const fw = field0(FL.water, FL.gw, FL.gh, wx, wy);
    fwe = fw > -1 ? fw - waterInset(wx, wy) : fw;
  }
  let sh = 0;
  if (fe > -1.8) {
    const sx = wx - 0.6 * H, sy = wy - 0.95 * H;
    const fs = field0(FL.rock, FL.gw, FL.gh, sx, sy);
    if (fs > -0.5) sh = smooth(-0.1, 0.15, fs - edgeInset(sx, sy));
  }
  out[o] = W4[0]; out[o + 1] = W4[1]; out[o + 2] = W4[2]; out[o + 3] = W4[3];
  out[o + 4] = light; out[o + 5] = fe; out[o + 6] = fwe; out[o + 7] = sh; out[o + 8] = H; out[o + 9] = fs;
}

// ------------------------------------------------------------------ pixel shaders
let RB = new Float32Array(0); // control grid interpolated to the current pixel row
// per-pixel scalars, passed through a typed array (double arguments to non-inlined calls would be boxed)
const PS = new Float64Array(8); // fx, fe, fwe, wx, wy, H, light, fs
const lerpRB = (ib, c, fx) => RB[ib + c] + (RB[ib + c + NCH] - RB[ib + c]) * fx;

function ground(ti, ib) {
  const fx = PS[0], fe = PS[1], fwe = PS[2], wx = PS[3], wy = PS[4];
  const g = MT.g, g0 = g[0], g1 = g[1], g2 = g[2], g3 = g[3];
  const w0 = lerpRB(ib, 0, fx), w1 = lerpRB(ib, 1, fx), w2 = lerpRB(ib, 2, fx), w3 = lerpRB(ib, 3, fx);
  let b2s = 0;
  if (w0 > 0.97) { C[0] = g0[ti]; C[1] = g0[ti + 1]; C[2] = g0[ti + 2]; }
  else if (w1 > 0.97) { C[0] = g1[ti]; C[1] = g1[ti + 1]; C[2] = g1[ti + 2]; }
  else if (w2 > 0.97) { C[0] = g2[ti]; C[1] = g2[ti + 1]; C[2] = g2[ti + 2]; b2s = 1; }
  else if (w3 > 0.97) { C[0] = g3[ti]; C[1] = g3[ti + 1]; C[2] = g3[ti + 2]; }
  else {
  // height-based blend: where two materials meet, the locally higher one shows
  const a0 = w0 > 0.01 ? g0[ti + 3] * INV + w0 * 1.4 : -9;
  const a1 = w1 > 0.01 ? g1[ti + 3] * INV + w1 * 1.4 : -9;
  const a2 = w2 > 0.01 ? g2[ti + 3] * INV + w2 * 1.4 : -9;
  const a3 = w3 > 0.01 ? g3[ti + 3] * INV + w3 * 1.4 : -9;
  const top = Math.max(a0, a1, a2, a3) - 0.16;
  const b0 = a0 > top ? a0 - top : 0, b1 = a1 > top ? a1 - top : 0, b2 = a2 > top ? a2 - top : 0, b3 = a3 > top ? a3 - top : 0;
  const s = 1 / (b0 + b1 + b2 + b3);
  C[0] = (g0[ti] * b0 + g1[ti] * b1 + g2[ti] * b2 + g3[ti] * b3) * s;
  C[1] = (g0[ti + 1] * b0 + g1[ti + 1] * b1 + g2[ti + 1] * b2 + g3[ti + 1] * b3) * s;
  C[2] = (g0[ti + 2] * b0 + g1[ti + 2] * b1 + g2[ti + 2] * b2 + g3[ti + 2] * b3) * s;
  b2s = b2 * s;
  }
  let k = lerpRB(ib, 4, fx);
  // cooled crust near lava: its cracks glow faintly
  if (TH.lava && fwe > -5 && b2s > 0) {
    const crack = smooth(0.25, 0.05, g2[ti + 3] * INV) * b2s * smooth(-5, -1, fwe) * 0.9;
    C[0] += 150 * crack; C[1] += 40 * crack; C[2] += 8 * crack;
  }
  // cliff foot: scree, occlusion and the plateau's cast shadow
  if (fe > -1.8) {
    if (fe > -0.55) {
      const p = pebbles(wx, wy, 4, 0.5 * smooth(-0.55, -0.05, fe), 57);
      if (p === 1) { const r = C[0], g = C[1], b = C[2]; set(TH.scree, PB[0] * (0.85 + 0.35 * PB[2])); C[0] = (C[0] * 2 + r) / 3; C[1] = (C[1] * 2 + g) / 3; C[2] = (C[2] * 2 + b) / 3; }
      else if (p === 2) mul(1 - 0.3 * PB[1]);
    }
    const ao = smooth(-0.6, 0, fe);
    k *= (1 - 0.45 * ao * ao) * (1 - 0.42 * lerpRB(ib, 7, fx));
  }
  mul(k);
  // shore: wet dark band (water) or scorched, glowing ground (lava)
  if (fwe > -0.6) {
    const t = smooth(-0.45, 0, fwe);
    if (TH.lava) {
      lerpTo(TH.bank, t * 0.8);
      const gl = smooth(-0.6, 0, fwe);
      C[0] += 120 * gl * gl; C[1] += 36 * gl * gl * gl; C[2] += 6 * gl;
    } else {
      mul(1 - 0.3 * t);
      lerpTo(TH.bank, t * 0.35);
    }
  }
}

function rock(ti, fe) {
  const H = PS[5], light = PS[6], wx = PS[3], wy = PS[4], fs = PS[7];
  field(FL.rockS, FL.gw, FL.gh, wx, wy);
  const gx = F[1], gy = F[2];
  const gl = Math.sqrt(gx * gx + gy * gy) || 1;
  const nx = -gx / gl, ny = -gy / gl; // outward normal
  const lf = nx * LX + ny * LY; // > 0: edge faces the light
  const wt = Math.max(0, nx * 0.4 * H + ny * 0.85 * H); // visible wall depth (tiles)
  const kind = TH.kind;
  const amb = 0.75 + 0.25 * light;
  if (fs < wt) {
    // cliff wall: t = 0 at the foot, 1 at the top lip (rim from the smooth outline, foot from the exact one)
    const t = fs > 0 ? fs / wt : 0;
    const s = -wx * ny + wy * nx; // coordinate along the wall
    const gul = samp1(FBM, s * (kind === 0 ? 16 : 7) + 9, t * 1.2 + wx * 0.2 + 40);
    const warp = samp1(FBM, s * 1.6 + 3, wy * 0.3 + 90) - 0.5;
    let k = (0.74 + 0.32 * lf) * amb;
    if (kind === 2) {
      // layered sandstone: bands across the wall height
      const b = t * 4.2 + warp * 1.4;
      const bi = Math.floor(b), bf = b - bi, h = hash2(bi, 0, 81);
      set(h < 0.4 ? TH.wall : h < 0.75 ? TH.wall2 : TH.wall3, 1);
      if (bf < 0.12) k *= 0.84; // dark seam between layers
      k *= 0.82 + 0.36 * gul;
    } else if (kind === 0) {
      // basalt: dark vertical columns
      lerp3(TH.wall3, TH.wall2, gul, 1);
      k *= 0.8 + 0.4 * smooth(0.3, 0.7, gul);
    } else {
      lerp3(TH.wall, TH.wall2, 0.5 + 0.5 * Math.sin((t * 3 + warp) * 6.28), 1);
      k *= 0.78 + 0.44 * gul;
    }
    k *= 0.66 + 0.34 * smooth(0, 0.4, t); // occlusion at the foot
    if (t > 0.88) k *= 1.1 + 0.15 * clamp01(lf + 0.7); // the lip catches light
    if (fe < AA * 1.2) k *= 0.6; // crisp contact line
    mul(k);
    return;
  }
  // plateau top
  const tt = fs - wt;
  const T = MT.top;
  C[0] = T[ti]; C[1] = T[ti + 1]; C[2] = T[ti + 2];
  const small = smooth(0.62, 0.45, H); // 1 for boulders/outcrops
  let k = amb;
  if (small > 0) {
    // outcrops: a few domed lumps with dark crevices
    cell(wx * 5.5 + 17, wy * 5.5 + 29);
    const lump = 1.12 - 0.55 * R[0] * R[0], crev = 1 - smooth(0.02, 0.12, R[1]);
    k *= 1 + small * (lump - 1 - 0.35 * crev);
  }
  // rounded rim: the bevel facing the light is bright, the other dark
  const bev = 1 - smooth(0, 0.22 + small * 0.9, tt);
  k *= 1 + 0.38 * lf * bev;
  if (tt < AA * 1.6) k *= wt > 0.02 ? 1.22 : 1.12 + 0.2 * clamp01(lf); // crisp rim highlight
  if (wt <= 0.02 && fe < AA * 1.2) k *= 0.62; // contact line on lit edges
  mul(k);
}

function lavaRamp(v) {
  // crust -> deep red -> orange -> yellow
  if (v < 0.35) lerp3(LAVA0, LAVA1, v / 0.35, 1);
  else if (v < 0.7) lerp3(LAVA1, LAVA2, (v - 0.35) / 0.35, 1);
  else lerp3(LAVA2, LAVA3, (v - 0.7) / 0.3, 1);
}
const LAVA0 = [46, 24, 20], LAVA1 = [150, 34, 10], LAVA2 = [250, 110, 24], LAVA3 = [255, 222, 120];
const LEDGE0 = [48, 36, 32], LEDGE1 = [70, 54, 48];

function liquid(ti) {
  const d = PS[2];
  const L = MT.liq;
  if (TH.lava) {
    const heat = smooth(0.3, 2.4, d);
    const seam = L[ti] * INV, fine = L[ti + 1] * INV, f1 = L[ti + 2] * INV, n = L[ti + 3] * INV;
    const glow = Math.max(clamp01((seam - (0.8 - 0.6 * heat)) / 0.2), fine * (0.25 + 0.5 * heat));
    let v = Math.max(glow * (0.7 + 0.3 * heat), heat * 0.85 + (n - 0.5) * 0.4);
    if (v < 0.4) v *= 0.75 + 0.5 * f1;
    lavaRamp(clamp01(v));
    // cooled crust ledge at the shore, with a glowing seam just inside it
    if (d < 0.24) {
      const line = 1 - Math.abs(d - 0.13) / 0.06;
      if (line > 0) { C[0] += (255 - C[0]) * line * 0.7; C[1] += (130 - C[1]) * line * 0.7; C[2] += (30 - C[2]) * line * 0.5; }
      const ledge = 1 - smooth(0.06, 0.12, d);
      if (ledge > 0) { lerp3(LEDGE0, LEDGE1, n, 1 - 0.3 * (1 - ledge)); C[0] += 30 * (1 - ledge); }
    }
    return;
  }
  const fl = L[ti + 2] * INV;
  const depth = smooth(0, 1.3, d * (0.6 + 0.8 * fl));
  lerp3(TH.shallow, TH.deep, depth, 1);
  lerpTo(TH.bank, (1 - depth) * 0.3 * (0.5 + fl)); // sandy floor through the shallows
  mul(1 + (L[ti] - 128) * INV * 0.8 * (0.4 + depth)); // ripples
  if (d < 0.1) lerpTo(TH.bank, (1 - d / 0.1) * 0.7); // wet bank
  const fn = L[ti + 1] * INV;
  const band = 1 - Math.abs(d - 0.12) / 0.1;
  if (band > 0) lerpTo(TH.foam, band * (0.05 + 0.5 * smooth(0.45, 0.75, fn)) * 0.6);
  const band2 = 1 - Math.abs(d - 0.36) / 0.08;
  if (band2 > 0) lerpTo(TH.foam, band2 * smooth(0.5, 0.75, fn) * 0.25);
}

// ------------------------------------------------------------------ chunks
/** shade tiles [x0, x0+n) x [y0, y0+n) at ts px per tile into an RGBA byte array (exported for timing in Node) */
export function shadeRegion(game, th, x0, y0, n, ts, data) {
  begin(game, th, ts);
  const nq = n * Q + 2, size = n * ts, tp = MT.tp;
  const cg = new Float32Array(nq * nq * NCH);
  for (let j = 0; j < nq; j++) for (let i = 0; i < nq; i++) control(x0 + (i - 1) / Q, y0 + (j - 1) / Q, cg, (j * nq + i) * NCH);
  if (RB.length < nq * NCH) RB = new Float32Array(nq * NCH);
  const IX = new Int32Array(size), FX = new Float32Array(size), PXM = new Int32Array(size);
  for (let p = 0; p < size; p++) {
    const gx = ((p + 0.5) / ts) * Q + 1, i = Math.floor(gx);
    IX[p] = i * NCH; FX[p] = gx - i; PXM[p] = (((x0 * ts + p) % tp) + tp) % tp;
  }
  const g0 = MT.g[0], g1 = MT.g[1], g2 = MT.g[2], g3 = MT.g[3], aa = AA, rb = RB, mw = M.w, lava = !!th.lava;
  const u32 = new Uint32Array(data.buffer, data.byteOffset, size * size);
  let o = 0;
  for (let py = 0; py < size; py++) {
    const gy = ((py + 0.5) / ts) * Q + 1, j = Math.floor(gy), fy = gy - j;
    const r0 = j * nq * NCH, r1 = r0 + nq * NCH;
    for (let k = 0; k < nq * NCH; k++) RB[k] = cg[r0 + k] + (cg[r1 + k] - cg[r0 + k]) * fy;
    const wy = y0 + (py + 0.5) / ts;
    const rowBase = ((((y0 * ts + py) % tp) + tp) % tp) * tp;
    const edgeY = Math.min(wy, M.h - wy);
    const nearEdgeY = edgeY < 1.1;
    for (let px = 0; px < size; px++, o += 4) {
      const wx = x0 + (px + 0.5) / ts;
      const ib = IX[px], fx = FX[px];
      const ti = (rowBase + PXM[px]) << 2;
      const fe = rb[ib + 5] + (rb[ib + 5 + NCH] - rb[ib + 5]) * fx + (g0[ti + 3] * INV - 0.5) * 0.03;
      const fwe = rb[ib + 6] + (rb[ib + 6 + NCH] - rb[ib + 6]) * fx;
      if (fe < -0.55 && fwe < -0.6 && !nearEdgeY && wx > 1.1 && wx < mw - 1.1 && !(lava && fwe > -5)) {
        // fast path: open ground away from cliff edges, shores and the map edge (most pixels)
        const w0 = rb[ib] + (rb[ib + NCH] - rb[ib]) * fx, w1 = rb[ib + 1] + (rb[ib + 1 + NCH] - rb[ib + 1]) * fx;
        const w2 = rb[ib + 2] + (rb[ib + 2 + NCH] - rb[ib + 2]) * fx, w3 = rb[ib + 3] + (rb[ib + 3 + NCH] - rb[ib + 3]) * fx;
        let k = rb[ib + 4] + (rb[ib + 4 + NCH] - rb[ib + 4]) * fx;
        let r, g, b;
        if (w0 > 0.97) { r = g0[ti]; g = g0[ti + 1]; b = g0[ti + 2]; }
        else if (w1 > 0.97) { r = g1[ti]; g = g1[ti + 1]; b = g1[ti + 2]; }
        else if (w2 > 0.97) { r = g2[ti]; g = g2[ti + 1]; b = g2[ti + 2]; }
        else if (w3 > 0.97) { r = g3[ti]; g = g3[ti + 1]; b = g3[ti + 2]; }
        else {
          // height-based blend: where materials meet, the locally higher one shows
          const a0 = w0 > 0.01 ? g0[ti + 3] * INV + w0 * 1.4 : -9;
          const a1 = w1 > 0.01 ? g1[ti + 3] * INV + w1 * 1.4 : -9;
          const a2 = w2 > 0.01 ? g2[ti + 3] * INV + w2 * 1.4 : -9;
          const a3 = w3 > 0.01 ? g3[ti + 3] * INV + w3 * 1.4 : -9;
          let top = a0 > a1 ? a0 : a1;
          if (a2 > top) top = a2;
          if (a3 > top) top = a3;
          top -= 0.16;
          const b0 = a0 > top ? a0 - top : 0, b1 = a1 > top ? a1 - top : 0, b2 = a2 > top ? a2 - top : 0, b3 = a3 > top ? a3 - top : 0;
          const sc = 1 / (b0 + b1 + b2 + b3);
          r = (g0[ti] * b0 + g1[ti] * b1 + g2[ti] * b2 + g3[ti] * b3) * sc;
          g = (g0[ti + 1] * b0 + g1[ti + 1] * b1 + g2[ti + 1] * b2 + g3[ti + 1] * b3) * sc;
          b = (g0[ti + 2] * b0 + g1[ti + 2] * b1 + g2[ti + 2] * b2 + g3[ti + 2] * b3) * sc;
        }
        if (fe > -1.8) {
          const ao = smooth(-0.6, 0, fe);
          k *= (1 - 0.45 * ao * ao) * (1 - 0.42 * (rb[ib + 7] + (rb[ib + 7 + NCH] - rb[ib + 7]) * fx));
        }
        r *= k; g *= k; b *= k;
        u32[o >> 2] = 0xff000000 | ((b > 255 ? 255 : b) << 16) | ((g > 255 ? 255 : g) << 8) | (r > 255 ? 255 : r);
        continue;
      }
      PS[0] = fx; PS[1] = fe; PS[2] = fwe; PS[3] = wx; PS[4] = wy;
      if (fe > 0) {
        PS[5] = lerpRB(ib, 8, fx); PS[6] = lerpRB(ib, 4, fx); PS[7] = lerpRB(ib, 9, fx);
        rock(ti, fe);
        if (fe < aa) {
          // antialias the outline against the ground
          const r = C[0], g = C[1], b = C[2], t = (fe / aa) * 0.5 + 0.5;
          ground(ti, ib);
          C[0] += (r - C[0]) * t; C[1] += (g - C[1]) * t; C[2] += (b - C[2]) * t;
        }
      } else if (fwe > 0) {
        liquid(ti);
        if (fwe < aa) {
          const r = C[0], g = C[1], b = C[2], t = (fwe / aa) * 0.5 + 0.5;
          ground(ti, ib);
          C[0] += (r - C[0]) * t; C[1] += (g - C[1]) * t; C[2] += (b - C[2]) * t;
        }
      } else {
        ground(ti, ib);
        if (fe > -aa) {
          const r = C[0], g = C[1], b = C[2], t = 0.5 + (fe / aa) * 0.5;
          PS[5] = lerpRB(ib, 8, fx); PS[6] = lerpRB(ib, 4, fx); PS[7] = Math.max(0.0001, lerpRB(ib, 9, fx));
          rock(ti, 0.0001);
          C[0] = r + (C[0] - r) * t; C[1] = g + (C[1] - g) * t; C[2] = b + (C[2] - b) * t;
        }
      }
      // edge of the world: the outer border fades into darkness
      const de = Math.min(wx, M.w - wx, edgeY);
      if (de < 1.1) {
        const t = smooth(0.05, 1.1, de), k = t * t;
        C[0] = VOID[0] + (C[0] - VOID[0]) * k; C[1] = VOID[1] + (C[1] - VOID[1]) * k; C[2] = VOID[2] + (C[2] - VOID[2]) * k;
      }
      data[o] = C[0]; data[o + 1] = C[1]; data[o + 2] = C[2]; data[o + 3] = 255;
    }
  }
}

/** one CHUNK x CHUNK tile image (CHUNK*TS px square) */
export function buildChunk(game, th, cx, cy) {
  const c = document.createElement('canvas');
  c.width = CHUNK * TS; c.height = CHUNK * TS;
  const g = c.getContext('2d');
  const img = g.createImageData(c.width, c.height);
  shadeRegion(game, th, cx * CHUNK, cy * CHUNK, CHUNK, TS, img.data);
  g.putImageData(img, 0, 0);
  return c;
}

// ------------------------------------------------------------------ minimap
const avgCache = new Map();
function averages(mt) {
  let a = avgCache.get(mt);
  if (a) return a;
  const avg = (arr) => {
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < arr.length; i += 4) { r += arr[i]; g += arr[i + 1]; b += arr[i + 2]; }
    const n = arr.length / 4;
    return [r / n, g / n, b / n];
  };
  a = { g: mt.g.map(avg), top: avg(mt.top) };
  avgCache.set(mt, a);
  return a;
}

/** 1 px per tile minimap background: the same look, simplified (2 x 2 control samples per tile) */
export function buildMinimapBase(game, th) {
  const m = game.map;
  begin(game, th, TS);
  const av = averages(MT);
  const c = document.createElement('canvas');
  c.width = m.w; c.height = m.h;
  const g = c.getContext('2d');
  const img = g.createImageData(m.w, m.h);
  const cv = new Float32Array(NCH);
  for (let y = 0; y < m.h; y++)
    for (let x = 0; x < m.w; x++) {
      let r = 0, gg = 0, b = 0;
      for (let s = 0; s < 4; s++) {
        const wx = x + 0.25 + 0.5 * (s & 1), wy = y + 0.25 + 0.5 * (s >> 1);
        control(wx, wy, cv, 0);
        const fe = cv[5], fwe = cv[6];
        if (fe > 0) {
          field(FL.rockS, FL.gw, FL.gh, wx, wy);
          const gl = Math.hypot(F[1], F[2]) || 1, nx = -F[1] / gl, ny = -F[2] / gl;
          const wt = Math.max(0, nx * 0.4 * cv[8] + ny * 0.85 * cv[8]);
          if (cv[9] < wt) set(TH.wall, 0.6 + 0.4 * (nx * LX + ny * LY));
          else set(av.top, 1.1);
        } else if (fwe > 0) {
          if (TH.lava) lavaRamp(clamp01(0.45 + fwe * 0.2));
          else lerp3(TH.shallow, TH.deep, smooth(0.05, 1.8, fwe), 1);
        } else {
          C[0] = C[1] = C[2] = 0;
          for (let k = 0; k < 4; k++) { C[0] += av.g[k][0] * cv[k]; C[1] += av.g[k][1] * cv[k]; C[2] += av.g[k][2] * cv[k]; }
          mul(cv[4] * (1 - 0.3 * cv[7]) * (1 - 0.35 * smooth(-0.6, 0, fe)));
        }
        const de = Math.min(wx, wy, m.w - wx, m.h - wy);
        if (de < 1.1) mul(smooth(0.05, 1.1, de) ** 2);
        r += C[0]; gg += C[1]; b += C[2];
      }
      const o = (y * m.w + x) * 4;
      img.data[o] = r / 4; img.data[o + 1] = gg / 4; img.data[o + 2] = b / 4; img.data[o + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  return c;
}

// ------------------------------------------------------------------ animation
/** animated layer drawn over the chunks every frame (screen space; z = px per tile) */
export function drawTerrainAnim(ctx, game, th, cx, cy, z, W, H, now) {
  const a = buildAnim(game, th, (wx, wy) => {
    if (FL !== mapFields(game.map)) begin(game, th, TS);
    const fw = field0(FL.water, FL.gw, FL.gh, wx, wy);
    return fw > -1 ? fw - waterInset(wx, wy) : fw;
  });
  if (!a) return;
  if (th.lava) lavaAnim(ctx, a, cx, cy, z, W, H, now);
  else waterAnim(ctx, a, cx, cy, z, W, H, now);
}
