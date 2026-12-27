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
// No repetition: the baked materials repeat every P tiles, so the ground is cut into VS-tile cells with warped edges,
// each reading the textures at its own hashed offset, half of them mirrored on the diagonal (which keeps the top-left
// lighting); along cell edges the textures cross-fade, biased towards the brighter texel so seams follow dark crevices.
// On top come world-space layers that never repeat: concrete slab layouts (slab()) and hash-placed decals (stains,
// craters, tracks, rubble). Speed: values are linear between control points, so each 6 px control interval is
// classified once (one variant cell? open ground? one material?) and most pixels take a short path.
// The animated overlay (terrain-anim.js) is pre-rendered and only blitted each frame.
import { hash2, FBM, R, samp1, samp3, cell } from './terrain-noise.js';
import { mapFields, field, field0, F } from './terrain-fields.js';
import { materials, pebbles, PB, slab, SLC, decalsFor, decalTouches, applyDecal, DS } from './terrain-materials.js';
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
  // The Blind Crown (Chapter 2's `crown` map): the basalt look of `duel` in black glass with a gold rim, and deep flux
  // (glowing green, the flux of every vent and extractor) where the volcanic map has lava. The `lava*`, `ledge`, `*Glow`
  // and `heat` keys recolour the liquid ramp (defaults: the lava of `duel`). C8: the pools and seams were violet, which
  // the play review read as Lumen glass; flux is green everywhere else, so it is green here too.
  crown: {
    kind: 0, name: 'crown',
    ground: [44, 40, 48], ground2: [64, 60, 62], rock: [30, 28, 34], rockTop: [58, 54, 60], water: [61, 187, 90], water2: [200, 255, 176], lava: true,
    g: { base: [42, 40, 46], alt: [60, 57, 63], alt2: [54, 46, 44], alt3: [74, 64, 46] },
    top: [40, 37, 45], top2: [54, 49, 50], wall: [28, 26, 32], wall2: [40, 36, 44], wall3: [22, 20, 26], rim: [204, 168, 90],
    shallow: [61, 187, 90], deep: [200, 255, 176], bank: [16, 26, 20], foam: [150, 240, 150],
    scree: [58, 54, 62],
    lavaRamp: [[14, 28, 20], [26, 104, 52], [70, 200, 96], [210, 255, 190]], ledge: [[30, 38, 34], [46, 58, 50]],
    seamGlow: [150, 245, 160], crackGlow: [32, 100, 54], shoreGlow: [26, 86, 46], heat: [150, 240, 160],
    rimGold: [214, 172, 84], seamGold: [150, 118, 58], // a gold lip on every plateau edge, gold between the columns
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
let TH = null, FL = null, M = null, MT = null, AA = 1 / TS, DEC = null, SLABS = false;
// Decals touching each tile of the region being built (plus a 1-tile margin), all drawn per pixel (soft stains were
// once evaluated on the control grid, which blurred their edges to a quarter tile). Per tile DMAX slots: the count,
// then record offsets. DTI: the current pixel's slot in DT (< 0: none).
let DT = new Int32Array(0), DTI = -1, DX0 = 0, DY0 = 0, DN = 0;
const DMAX = 6;

function begin(game, th, ts) {
  TH = th;
  M = game.map;
  FL = mapFields(M);
  MT = materials(th, ts);
  AA = 1 / ts;
  SLABS = th.kind === 1;
  DEC = decalsFor(M, th.kind, decalOk);
}

/** may a decal of radius r sit at (x, y)? (clear of rock and water) */
function decalOk(x, y, r) {
  if (field0(FL.rock, FL.gw, FL.gh, x, y) > -(r + 0.9)) return false;
  return !FL.water || field0(FL.water, FL.gw, FL.gh, x, y) < -(r + 0.6);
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
// smooth rock edge distance (cliff rims), and the warped coordinates of the texture variant cells (x, y).
const Q = 4;
const NCH = 12;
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
  // mottling at a few tiles (non-commensurate scales, so no period shows)
  light *= 0.935 + 0.09 * samp1(FBM, wx * 5.3 + 61, wy * 5.3 + 7) + 0.04 * samp1(FBM, wx * 11.7 - wy * 3.1 + 9, wy * 11.7 + wx * 3.1 + 151);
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
  out[o + 10] = (wx + (samp1(FBM, wx * 9.3 + 17, wy * 9.3 + 211) - 0.5) * 5) * IVS;
  out[o + 11] = (wy + (samp1(FBM, wx * 9.3 + 133, wy * 9.3 + 59) - 0.5) * 5) * IVS;
}

// ------------------------------------------------------------------ pixel shaders
let RB = new Float32Array(0); // control grid interpolated to the current pixel row
// per-pixel scalars, passed through a typed array (double arguments to non-inlined calls would be boxed)
const PS = new Float64Array(8); // fx, fe, fwe, wx, wy, H, light, fs
const lerpRB = (ib, c, fx) => RB[ib + c] + (RB[ib + c + NCH] - RB[ib + c]) * fx;
// RB holds channels 0..RBC-1 only; the rarely needed others are interpolated from the grid itself (rows CR0, CR1)
const RBC = 7;
let CG = new Float32Array(0), CR0 = 0, CR1 = 0, CFY = 0;
function lerpCG(ib, c, fx) {
  const i = ib + c, j = i + NCH;
  const a = CG[CR0 + i] + (CG[CR1 + i] - CG[CR0 + i]) * CFY, b = CG[CR0 + j] + (CG[CR1 + j] - CG[CR0 + j]) * CFY;
  return a + (b - a) * fx;
}

function ground(ti, ib) {
  const fx = PS[0], fe = PS[1], fwe = PS[2], wx = PS[3], wy = PS[4];
  const G = MT.g;
  const w0 = lerpRB(ib, 0, fx), w1 = lerpRB(ib, 1, fx), w2 = lerpRB(ib, 2, fx), w3 = lerpRB(ib, 3, fx);
  // material 2 colour and height: the baked texel, or on the industrial map the world-space concrete slabs
  let c2r = G[ti + 8], c2g = G[ti + 9], c2b = G[ti + 10], h2 = G[ti + 11] * INV;
  if (SLABS && w2 > 0.01) { slab(wx, wy, G, ti); c2r = SLC[0]; c2g = SLC[1]; c2b = SLC[2]; h2 = SLC[3]; }
  let b2s = 0;
  if (w0 > 0.97) { C[0] = G[ti]; C[1] = G[ti + 1]; C[2] = G[ti + 2]; }
  else if (w1 > 0.97) { C[0] = G[ti + 4]; C[1] = G[ti + 5]; C[2] = G[ti + 6]; }
  else if (w2 > 0.97) { C[0] = c2r; C[1] = c2g; C[2] = c2b; b2s = 1; }
  else if (w3 > 0.97) { C[0] = G[ti + 12]; C[1] = G[ti + 13]; C[2] = G[ti + 14]; }
  else {
  // height-based blend: where two materials meet, the locally higher one shows
  const a0 = w0 > 0.01 ? G[ti + 3] * INV + w0 * 1.4 : -9;
  const a1 = w1 > 0.01 ? G[ti + 7] * INV + w1 * 1.4 : -9;
  const a2 = w2 > 0.01 ? h2 + w2 * 1.4 : -9;
  const a3 = w3 > 0.01 ? G[ti + 15] * INV + w3 * 1.4 : -9;
  const top = Math.max(a0, a1, a2, a3) - 0.16;
  const b0 = a0 > top ? a0 - top : 0, b1 = a1 > top ? a1 - top : 0, b2 = a2 > top ? a2 - top : 0, b3 = a3 > top ? a3 - top : 0;
  const s = 1 / (b0 + b1 + b2 + b3);
  C[0] = (G[ti] * b0 + G[ti + 4] * b1 + c2r * b2 + G[ti + 12] * b3) * s;
  C[1] = (G[ti + 1] * b0 + G[ti + 5] * b1 + c2g * b2 + G[ti + 13] * b3) * s;
  C[2] = (G[ti + 2] * b0 + G[ti + 6] * b1 + c2b * b2 + G[ti + 14] * b3) * s;
  b2s = b2 * s;
  }
  if (DTI >= 0) for (let q = 1, nd = DT[DTI]; q <= nd; q++) applyDecal(DEC, DT[DTI + q], wx, wy, C);
  let k = lerpRB(ib, 4, fx);
  // cooled crust near lava: its cracks glow faintly
  if (TH.lava && fwe > -5 && b2s > 0) {
    const crack = smooth(0.25, 0.05, G[ti + 11] * INV) * b2s * smooth(-5, -1, fwe) * 0.9;
    const cg = TH.crackGlow || CRACK_GLOW;
    C[0] += cg[0] * crack; C[1] += cg[1] * crack; C[2] += cg[2] * crack;
  }
  // cliff foot: scree, occlusion and the plateau's cast shadow
  if (fe > -1.8) {
    if (fe > -0.55) {
      const p = pebbles(wx, wy, 4, 0.5 * smooth(-0.55, -0.05, fe), 57);
      if (p === 1) { const r = C[0], g = C[1], b = C[2]; set(TH.scree, PB[0] * (0.85 + 0.35 * PB[2])); C[0] = (C[0] * 2 + r) / 3; C[1] = (C[1] * 2 + g) / 3; C[2] = (C[2] * 2 + b) / 3; }
      else if (p === 2) mul(1 - 0.3 * PB[1]);
    }
    const ao = smooth(-0.6, 0, fe);
    k *= (1 - 0.45 * ao * ao) * (1 - 0.42 * lerpCG(ib, 7, fx));
  }
  mul(k);
  // shore: wet dark band (water) or scorched, glowing ground (lava)
  if (fwe > -0.6) {
    const t = smooth(-0.45, 0, fwe);
    if (TH.lava) {
      lerpTo(TH.bank, t * 0.8);
      const gl = smooth(-0.6, 0, fwe), hg = TH.shoreGlow || SHORE_GLOW;
      C[0] += hg[0] * gl * gl; C[1] += hg[1] * gl * gl * gl; C[2] += hg[2] * gl;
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
  const T = MT.top, tx = ti >> 2;
  C[0] = T[tx]; C[1] = T[tx + 1]; C[2] = T[tx + 2];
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
  if (TH.rimGold) { const gr = 1 - smooth(0.05, 0.2, tt); if (gr > 0) lerpTo(TH.rimGold, gr * (0.45 + 0.25 * clamp01(lf + 0.5))); } // the Crown's gold rim
  if (tt < AA * 1.6) k *= wt > 0.02 ? 1.22 : 1.12 + 0.2 * clamp01(lf); // crisp rim highlight
  if (wt <= 0.02 && fe < AA * 1.2) k *= 0.62; // contact line on lit edges
  mul(k);
}

function lavaRamp(v) {
  // crust -> deep red -> orange -> yellow (a theme's `lavaRamp` recolours it: the Crown's deep flux)
  const L = TH.lavaRamp || LAVA;
  if (v < 0.35) lerp3(L[0], L[1], v / 0.35, 1);
  else if (v < 0.7) lerp3(L[1], L[2], (v - 0.35) / 0.35, 1);
  else lerp3(L[2], L[3], (v - 0.7) / 0.3, 1);
}
const LAVA = [[46, 24, 20], [150, 34, 10], [250, 110, 24], [255, 222, 120]];
const LEDGE = [[48, 36, 32], [70, 54, 48]];
const SEAM_GLOW = [255, 130, 30], CRACK_GLOW = [150, 40, 8], SHORE_GLOW = [120, 36, 6];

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
      const sg = TH.seamGlow || SEAM_GLOW, LE = TH.ledge || LEDGE;
      if (line > 0) { C[0] += (sg[0] - C[0]) * line * 0.7; C[1] += (sg[1] - C[1]) * line * 0.7; C[2] += (sg[2] - C[2]) * line * 0.5; }
      const ledge = 1 - smooth(0.06, 0.12, d);
      if (ledge > 0) { lerp3(LE[0], LE[1], n, 1 - 0.3 * (1 - ledge)); C[0] += 30 * (1 - ledge); }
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
/** fills DT for tiles [x0 - 1, x0 + n + 1) x [y0 - 1, y0 + n + 1) */
function decalTables(x0, y0, n) {
  DX0 = x0 - 1; DY0 = y0 - 1; DN = n + 2;
  DT = new Int32Array(DN * DN * DMAX);
  const T = DT;
  for (let o = 0; o < DEC.length; o += DS) {
    const reach = DEC[o + 3] * 2.6 + 1.5;
    const tx0 = Math.max(DX0, Math.floor(DEC[o + 1] - reach)), tx1 = Math.min(DX0 + DN - 1, Math.floor(DEC[o + 1] + reach));
    const ty0 = Math.max(DY0, Math.floor(DEC[o + 2] - reach)), ty1 = Math.min(DY0 + DN - 1, Math.floor(DEC[o + 2] + reach));
    for (let ty = ty0; ty <= ty1; ty++)
      for (let tx = tx0; tx <= tx1; tx++) {
        const t = ((ty - DY0) * DN + tx - DX0) * DMAX;
        if (T[t] < DMAX - 1 && decalTouches(DEC, o, tx + 0.5, ty + 0.5)) T[t + ++T[t]] = o;
      }
  }
}
/** byte offset (in MT.g, 16 bytes per texel) of texel (x, y) (wrapped) shifted by (ox, oy); base: 0 or the mirror's */
function texel(base, x, y, ox, oy, tp) {
  let u = x + ox, v = y + oy;
  if (u >= tp) u -= tp;
  if (v >= tp) v -= tp;
  return base + ((v * tp + u) << 4);
}
const VS = 10; // tiles per texture variant cell
const IVS = 1 / VS, VBN = 0.28 / VS; // half width of the seam band between cells (cell units)

/** shade tiles [x0, x0+n) x [y0, y0+n) at ts px per tile into an RGBA byte array (exported for timing in Node) */
export function shadeRegion(game, th, x0, y0, n, ts, data) {
  begin(game, th, ts);
  decalTables(x0, y0, n);
  const nq = n * Q + 2, size = n * ts, tp = MT.tp;
  if (CG.length < nq * nq * NCH) CG = new Float32Array(nq * nq * NCH); // reused: no garbage per chunk
  const cg = CG;
  for (let j = 0; j < nq; j++) for (let i = 0; i < nq; i++) control(x0 + (i - 1) / Q, y0 + (j - 1) / Q, cg, (j * nq + i) * NCH);
  if (RB.length < nq * NCH) RB = new Float32Array(nq * NCH);
  const IX = new Int32Array(size), FX = new Float32Array(size), PXM = new Int32Array(size), PXT = new Int32Array(size), WX = new Float64Array(size);
  for (let p = 0; p < size; p++) {
    const gx = ((p + 0.5) / ts) * Q + 1, i = Math.floor(gx);
    IX[p] = i * NCH; FX[p] = gx - i; PXM[p] = (((x0 * ts + p) % tp) + tp) % tp; PXT[p] = Math.floor(p / ts); WX[p] = x0 + (p + 0.5) / ts;
  }
  // decals touching each tile of the region
  // texture variant cells: hashed texel offset and diagonal mirror per cell (with a margin for the warp)
  const ci0 = Math.floor((x0 - 3) * IVS) - 1, cj0 = Math.floor((y0 - 3) * IVS) - 1;
  const nc = Math.floor((Math.max(x0, y0) + n + 3) * IVS) + 2 - Math.min(ci0, cj0);
  const VOX = new Int32Array(nc * nc), VOY = new Int32Array(nc * nc), VT = new Int32Array(nc * nc);
  for (let j = 0; j < nc; j++)
    for (let i = 0; i < nc; i++) {
      const k = j * nc + i;
      VOX[k] = Math.floor(hash2(ci0 + i, cj0 + j, 701) * tp); VOY[k] = Math.floor(hash2(ci0 + i, cj0 + j, 702) * tp);
      VT[k] = hash2(ci0 + i, cj0 + j, 703) < 0.5 ? tp * tp * 16 : 0;
    }
  const G = MT.g, aa = AA, rb = RB, mw = M.w, lava = !!th.lava, slabs = SLABS;
  const u32 = new Uint32Array(data.buffer, data.byteOffset, size * size);
  let o = 0;
  for (let py = 0; py < size; py++) {
    const gy = ((py + 0.5) / ts) * Q + 1, j = Math.floor(gy), fy = gy - j;
    const r0 = j * nq * NCH, r1 = r0 + nq * NCH;
    for (let b = 0; b < nq * NCH; b += NCH) for (let c = b; c < b + RBC; c++) RB[c] = cg[r0 + c] + (cg[r1 + c] - cg[r0 + c]) * fy;
    CR0 = r0; CR1 = r1; CFY = fy;
    const wy = y0 + (py + 0.5) / ts;
    const rowBase = ((((y0 * ts + py) % tp) + tp) % tp) * tp;
    const edgeY = Math.min(wy, M.h - wy);
    const nearEdgeY = edgeY < 1.1;
    const rowMod = rowBase / tp, dtRow = (Math.floor(py / ts) + 1) * DN + 1;
    // per control interval (6 px): start values and slopes of the main channels, and its classification
    let lastIb = -1, plain = false, open = false, pOx = 0, pRow = 0, turbo = -1, dti = 0;
    let A0 = 0, D0 = 0, A1 = 0, D1 = 0, A2 = 0, D2 = 0, A3 = 0, D3 = 0, AK = 0, DK = 0, AE = 0, DE = 0, AW = 0, DW = 0;
    let UA = 0, DU = 0, VA = 0, DV = 0;
    for (let px = 0; px < size; px++, o += 4) {
      const ib = IX[px], fx = FX[px], pxm = PXM[px];
      if (ib !== lastIb) {
        lastIb = ib;
        const jb = ib + NCH;
        A0 = rb[ib]; D0 = rb[jb] - A0; A1 = rb[ib + 1]; D1 = rb[jb + 1] - A1; A2 = rb[ib + 2]; D2 = rb[jb + 2] - A2;
        A3 = rb[ib + 3]; D3 = rb[jb + 3] - A3; AK = rb[ib + 4]; DK = rb[jb + 4] - AK;
        AE = rb[ib + 5]; DE = rb[jb + 5] - AE; AW = rb[ib + 6]; DW = rb[jb + 6] - AW;
        dti = (dtRow + PXT[px]) * DMAX;
        // open ground: no cliff foot, shore, lava glow, map edge or decal anywhere in the interval (values are linear
        // in between, so checking both ends suffices)
        const xa = x0 + (ib / NCH - 1) / Q;
        open = AE < -1.85 && AE + DE < -1.85 && AW < -0.65 && AW + DW < -0.65 && !(lava && (AW > -5.05 || AW + DW > -5.05))
          && !nearEdgeY && xa > 1.1 && xa + 1 / Q < mw - 1.1 && DT[dti] === 0;
        // texture variant cell: the warped cell coordinates are linear too, so when both ends lie in the same cell,
        // clear of its edge band, so does every pixel in between
        UA = cg[r0 + ib + 10] + (cg[r1 + ib + 10] - cg[r0 + ib + 10]) * fy; VA = cg[r0 + ib + 11] + (cg[r1 + ib + 11] - cg[r0 + ib + 11]) * fy;
        const ub = cg[r0 + jb + 10] + (cg[r1 + jb + 10] - cg[r0 + jb + 10]) * fy, vb = cg[r0 + jb + 11] + (cg[r1 + jb + 11] - cg[r0 + jb + 11]) * fy;
        const ua = UA, va = VA;
        DU = ub - ua; DV = vb - va;
        const ca = Math.floor(ua), ra = Math.floor(va), fa = ua - ca, ga = va - ra, fb = ub - ca, gb = vb - ra;
        plain = fa > VBN && fa < 1 - VBN && fb > VBN && fb < 1 - VBN && ga > VBN && ga < 1 - VBN && gb > VBN && gb < 1 - VBN;
        turbo = -1;
        if (plain) {
          const k = (ra - cj0) * nc + ca - ci0;
          let v = rowMod + VOY[k];
          if (v >= tp) v -= tp;
          pOx = VOX[k]; pRow = VT[k] + ((v * tp) << 4);
          // one material on open ground: each pixel is just a texel times the light
          // (16: all concrete slabs)
          if (open) turbo = A0 > 0.97 && A0 + D0 > 0.97 ? 0 : A1 > 0.97 && A1 + D1 > 0.97 ? 4 : A3 > 0.97 && A3 + D3 > 0.97 ? 12
            : A2 > 0.97 && A2 + D2 > 0.97 ? (slabs ? 16 : 8) : -1;
        }
      }
      if (turbo >= 0) {
        let u = pxm + pOx;
        if (u >= tp) u -= tp;
        const k = AK + DK * fx;
        let r, g, b;
        if (turbo === 16) {
          slab(WX[px], wy, G, pRow + (u << 4));
          r = SLC[0] * k; g = SLC[1] * k; b = SLC[2] * k;
        } else {
          const t = pRow + (u << 4) + turbo;
          r = G[t] * k; g = G[t + 1] * k; b = G[t + 2] * k;
        }
        u32[o >> 2] = 0xff000000 | ((b > 255 ? 255 : b) << 16) | ((g > 255 ? 255 : g) << 8) | (r > 255 ? 255 : r);
        continue;
      }
      const wx = WX[px];
      const w0 = A0 + D0 * fx, w1 = A1 + D1 * fx, w2 = A2 + D2 * fx, w3 = A3 + D3 * fx;
      let ti, tn, tb = 0;
      if (plain) {
        let u = pxm + pOx;
        if (u >= tp) u -= tp;
        ti = tn = pRow + (u << 4);
      } else {
        const uu = UA + DU * fx, vv = VA + DV * fx;
        const cu = Math.floor(uu), cv = Math.floor(vv), fu = uu - cu, fv = vv - cv;
        const kc = (cv - cj0) * nc + cu - ci0;
        ti = tn = texel(VT[kc], pxm, rowMod, VOX[kc], VOY[kc], tp);
        const du = fu < 0.5 ? fu : 1 - fu, dv = fv < 0.5 ? fv : 1 - fv;
        if (du < VBN || dv < VBN) {
          // neighbour weight tb: 0 at the band's inner edge, 0.5 on the cell edge, pushed towards the brighter texel,
          // so the seam runs along dark crevices; single-material pixels cross-fade, others take the larger weight
          const kn = du < dv ? kc + (fu < 0.5 ? -1 : 1) : kc + (fv < 0.5 ? -nc : nc);
          tn = texel(VT[kn], pxm, rowMod, VOX[kn], VOY[kn], tp);
          const wn = 0.5 - (0.5 / VBN) * (du < dv ? du : dv);
          const gm = w0 >= w1 && w0 >= w2 && w0 >= w3 ? 1 : w1 >= w2 && w1 >= w3 ? 5 : w2 >= w3 ? 9 : 13;
          const sc = (G[tn + gm] - G[ti + gm]) * (2 * INV) + 0.9 * (2 * wn - 1);
          tb = sc > 0.2 ? 1 : sc < -0.2 ? 0 : 0.5 + sc * 2.5;
        }
      }
      const tf = tb, t0 = ti;
      if (tb > 0.5) ti = tn;
      const fe = open ? -9 : AE + DE * fx + (G[ti + 3] * INV - 0.5) * 0.03;
      const fwe = open ? -9 : AW + DW * fx;
      if (open || (fe < -0.55 && fwe < -0.6 && !nearEdgeY && wx > 1.1 && wx < mw - 1.1 && !(lava && fwe > -5))) {
        // fast path: open ground away from cliff edges, shores and the map edge (most pixels)
        let k = AK + DK * fx;
        let r, g, b;
        const gs = w0 > 0.97 ? 0 : w1 > 0.97 ? 4 : w3 > 0.97 ? 12 : w2 > 0.97 && !slabs ? 8 : -1;
        if (gs >= 0) {
          const a = t0 + gs;
          r = G[a]; g = G[a + 1]; b = G[a + 2];
          if (tf > 0) { const c = tn + gs; r += (G[c] - r) * tf; g += (G[c + 1] - g) * tf; b += (G[c + 2] - b) * tf; }
        } else {
          let c2r = G[ti + 8], c2g = G[ti + 9], c2b = G[ti + 10], h2 = G[ti + 11] * INV;
          if (slabs && w2 > 0.01) { slab(wx, wy, G, ti); c2r = SLC[0]; c2g = SLC[1]; c2b = SLC[2]; h2 = SLC[3]; }
          if (w2 > 0.97) { r = c2r; g = c2g; b = c2b; }
          else {
            // height-based blend: where materials meet, the locally higher one shows
            const a0 = w0 > 0.01 ? G[ti + 3] * INV + w0 * 1.4 : -9;
            const a1 = w1 > 0.01 ? G[ti + 7] * INV + w1 * 1.4 : -9;
            const a2 = w2 > 0.01 ? h2 + w2 * 1.4 : -9;
            const a3 = w3 > 0.01 ? G[ti + 15] * INV + w3 * 1.4 : -9;
            let top = a0 > a1 ? a0 : a1;
            if (a2 > top) top = a2;
            if (a3 > top) top = a3;
            top -= 0.16;
            const b0 = a0 > top ? a0 - top : 0, b1 = a1 > top ? a1 - top : 0, b2 = a2 > top ? a2 - top : 0, b3 = a3 > top ? a3 - top : 0;
            const sc = 1 / (b0 + b1 + b2 + b3);
            r = (G[ti] * b0 + G[ti + 4] * b1 + c2r * b2 + G[ti + 12] * b3) * sc;
            g = (G[ti + 1] * b0 + G[ti + 5] * b1 + c2g * b2 + G[ti + 13] * b3) * sc;
            b = (G[ti + 2] * b0 + G[ti + 6] * b1 + c2b * b2 + G[ti + 14] * b3) * sc;
          }
        }
        if (DT[dti] !== 0) {
          C[0] = r; C[1] = g; C[2] = b;
          for (let q = 1, nd = DT[dti]; q <= nd; q++) applyDecal(DEC, DT[dti + q], wx, wy, C);
          r = C[0]; g = C[1]; b = C[2];
        }
        if (fe > -1.8) {
          const ao = smooth(-0.6, 0, fe);
          k *= (1 - 0.45 * ao * ao) * (1 - 0.42 * lerpCG(ib, 7, fx));
        }
        r *= k; g *= k; b *= k;
        u32[o >> 2] = 0xff000000 | ((b > 255 ? 255 : b) << 16) | ((g > 255 ? 255 : g) << 8) | (r > 255 ? 255 : r);
        continue;
      }
      PS[0] = fx; PS[1] = fe; PS[2] = fwe; PS[3] = wx; PS[4] = wy;
      DTI = DT[dti] ? dti : -1;
      if (fe > 0) {
        PS[5] = lerpCG(ib, 8, fx); PS[6] = lerpRB(ib, 4, fx); PS[7] = lerpCG(ib, 9, fx);
        rock(ti, fe);
        if (fe < aa) {
          // antialias the outline against the ground
          const r = C[0], g = C[1], b = C[2], t = (fe / aa) * 0.5 + 0.5;
          ground(ti, ib);
          C[0] += (r - C[0]) * t; C[1] += (g - C[1]) * t; C[2] += (b - C[2]) * t;
        }
      } else if (fwe > 0) {
        liquid((rowBase + PXM[px]) << 2);
        if (fwe < aa) {
          const r = C[0], g = C[1], b = C[2], t = (fwe / aa) * 0.5 + 0.5;
          ground(ti, ib);
          C[0] += (r - C[0]) * t; C[1] += (g - C[1]) * t; C[2] += (b - C[2]) * t;
        }
      } else {
        ground(ti, ib);
        if (fe > -aa) {
          const r = C[0], g = C[1], b = C[2], t = 0.5 + (fe / aa) * 0.5;
          PS[5] = lerpCG(ib, 8, fx); PS[6] = lerpRB(ib, 4, fx); PS[7] = Math.max(0.0001, lerpCG(ib, 9, fx));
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

/** idle-time building: one n x n tile piece of chunk (cx, cy) at tile offset (px, py) inside it, drawn into canvas c
 *  (a chunk canvas from newChunkCanvas). Pieces are byte-identical to the same area of a whole-chunk build. */
export function newChunkCanvas() {
  const c = document.createElement('canvas');
  c.width = CHUNK * TS; c.height = CHUNK * TS;
  return c;
}
export function buildChunkPiece(game, th, c, cx, cy, px, py, n) {
  const g = c.getContext('2d');
  const img = g.createImageData(n * TS, n * TS);
  shadeRegion(game, th, cx * CHUNK + px, cy * CHUNK + py, n, TS, img.data);
  g.putImageData(img, px * TS, py * TS);
}

/** a whole chunk at ts px per tile (default TS; the renderer's quick first pass uses fewer) */
export function buildChunk(game, th, cx, cy, ts = TS) {
  const c = document.createElement('canvas');
  c.width = CHUNK * ts; c.height = CHUNK * ts;
  const g = c.getContext('2d');
  const img = g.createImageData(c.width, c.height);
  shadeRegion(game, th, cx * CHUNK, cy * CHUNK, CHUNK, ts, img.data);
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
  const g = [0, 1, 2, 3].map((m) => {
    let r = 0, gg = 0, b = 0;
    for (let i = m * 4; i < mt.g.length; i += 16) { r += mt.g[i]; gg += mt.g[i + 1]; b += mt.g[i + 2]; }
    const n = mt.g.length / 16;
    return [r / n, gg / n, b / n];
  });
  a = { g, top: avg(mt.top) };
  avgCache.set(mt, a);
  return a;
}

/** 1 px per tile minimap background: the same look, simplified (2 x 2 control samples per tile, then the ground
 *  marks as simple shapes) */
export function buildMinimapBase(game, th) {
  const m = game.map;
  begin(game, th, TS);
  DN = 0; // no per-pixel decal tables (the marks are drawn below as simple shapes)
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
  // ground marks, simplified: stains and patches tint, craters darken their bowl (tracks and rubble are too small)
  for (let o = 0; o < DEC.length; o += DS) {
    const type = DEC[o];
    if (type > 1) continue;
    const x0 = DEC[o + 1], y0 = DEC[o + 2], rr = DEC[o + 3], ux = DEC[o + 4], uy = DEC[o + 5], el = DEC[o + 6], st = DEC[o + 11];
    const reach = Math.ceil(rr * Math.sqrt(el) + 1);
    for (let y = Math.max(0, Math.floor(y0) - reach); y <= Math.min(m.h - 1, Math.floor(y0) + reach); y++)
      for (let x = Math.max(0, Math.floor(x0) - reach); x <= Math.min(m.w - 1, Math.floor(x0) + reach); x++) {
        const dx = x + 0.5 - x0, dy = y + 0.5 - y0, s = dx * ux + dy * uy, q = -dx * uy + dy * ux;
        const d = Math.sqrt((s * s) / el + q * q * el) / rr;
        if (d >= 1) continue;
        const i = (y * m.w + x) * 4;
        if (type === 0) {
          const t = smooth(1, 0.6, d) * st * 0.8;
          img.data[i] *= 1 + (DEC[o + 8] - 1) * t; img.data[i + 1] *= 1 + (DEC[o + 9] - 1) * t; img.data[i + 2] *= 1 + (DEC[o + 10] - 1) * t;
        } else {
          const k = 1 - 0.3 * st * smooth(1, 0.4, d);
          img.data[i] *= k; img.data[i + 1] *= k; img.data[i + 2] *= k;
        }
      }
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
