// Terrain materials: per theme, small seamless textures baked once (P x P tiles at the chunk resolution), the way a
// 3D engine paints terrain with tiling materials. Chunks blend the ground materials per pixel (height-based, so
// grass tufts and slabs poke through crisply) and add lighting, cliffs and shores on top (terrain.js).
// Every lookup here is periodic over P tiles: noise tables are sampled at multiples of 16 texels per tile, sines use
// whole cycles per period, scattered stones and tufts stay inside their own cell.
import { hash2, FBM, CELL, CELL2, R, samp1, samp3, cell } from './terrain-noise.js';

export const P = 16; // tiles per texture period

const smooth = (a, b, x) => {
  let t = (x - a) / (b - a);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t * t * (3 - 2 * t);
};
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const TAU = Math.PI * 2;

const C = new Float64Array(3);
const set = (c, k) => { C[0] = c[0] * k; C[1] = c[1] * k; C[2] = c[2] * k; };
const lerpTo = (c, t) => { C[0] += (c[0] - C[0]) * t; C[1] += (c[1] - C[1]) * t; C[2] += (c[2] - C[2]) * t; };
const mul = (k) => { C[0] *= k; C[1] *= k; C[2] *= k; };

// scattered round stones, cs (integer) cells per tile. 1: on a stone (PB[0] = light), 2: in its shadow (PB[1])
export const PB = new Float64Array(3);
export function pebbles(wx, wy, cs, prob, seed) {
  const gx = wx * cs, gy = wy * cs, ci = Math.floor(gx), cj = Math.floor(gy);
  if (hash2(ci, cj, seed) > prob) return 0;
  const r = 0.13 + 0.17 * hash2(ci, cj, seed + 1);
  const m = r + 0.1, span = 1 - 2 * m;
  const dx = gx - (ci + m + span * hash2(ci, cj, seed + 2)), dy = (gy - (cj + m + span * hash2(ci, cj, seed + 3))) * 1.2;
  const d2 = (dx * dx + dy * dy) / (r * r);
  PB[2] = hash2(ci, cj, seed + 4);
  if (d2 < 1) {
    PB[0] = 1 - ((dx + dy) / r) * 0.3 - d2 * 0.2;
    return 1;
  }
  const sx = dx - r * 0.35, sy = dy - r * 0.45, s2 = (sx * sx + sy * sy) / (r * r * 1.15);
  if (s2 < 1) { PB[1] = 1 - s2; return 2; }
  return 0;
}

// dry grass tuft (2 cells per tile); returns blade cover 0..1, PB[1] = shadow
function tuft(wx, wy, prob) {
  const gx = wx * 2, gy = wy * 2, ci = Math.floor(gx), cj = Math.floor(gy);
  PB[1] = 0;
  if (hash2(ci, cj, 41) > prob) return 0;
  const r = 0.2 + 0.14 * hash2(ci, cj, 42), m = r * 1.3;
  const dx = gx - (ci + m + (1 - 2 * m) * hash2(ci, cj, 43)), dy = gy - (cj + m + (1 - 2 * m) * hash2(ci, cj, 44));
  const d = Math.sqrt(dx * dx + dy * dy) / r;
  const sx = dx - r * 0.3, sy = dy - r * 0.35, sd = Math.sqrt(sx * sx + sy * sy) / r;
  if (sd < 1) PB[1] = (1 - sd) * 0.9;
  if (d >= 1) return 0;
  const a = Math.atan2(dy, dx);
  const blades = 0.5 + 0.5 * Math.cos(a * 9 + hash2(ci, cj, 45) * 40 + d * 3);
  return clamp01((1 - d) * 1.8) * (0.3 + 0.7 * blades);
}

// fine relief light from the finest noise (bumps lit from the top-left)
function grit(wx, wy, o, amt) {
  samp3(FBM, wx * 32 + o, wy * 32 + o * 0.7);
  return 1 + (R[1] + R[2]) * amt;
}

// meandering cracks: thin ridges of the noise (0 = none, 1 = in a crack); k a multiple of 16
function crack(wx, wy, k, o, w) {
  const n = samp1(FBM, wx * k + o, wy * k + o * 1.3);
  const r = Math.abs(2 * n - 1);
  return r < w ? 1 - r / w : 0;
}

// ------------------------------------------------------------------ ground materials (return height 0..1)
// index 0 base, 1 alt, 2 alt2, 3 alt3 (THEMES[..].g)
function winds(m, g, wx, wy) {
  const M2 = samp1(FBM, wx * 16 + 5 + m * 40, wy * 16 + 9);
  if (m === 0) { // sand with grit and stones
    set(g.base, 0.93 + 0.14 * M2);
    mul(grit(wx, wy, 3, 7));
    const sp = hash2(Math.floor(wx * 20), Math.floor(wy * 20), 61);
    if (sp > 0.95) mul(sp > 0.985 ? 1.18 : 0.84);
    const p = pebbles(wx, wy, 3, 0.2, 51);
    if (p === 1) { set(g.alt3, PB[0] * (0.82 + 0.3 * PB[2])); return 0.85; }
    if (p === 2) mul(1 - 0.32 * PB[1]);
    return 0.3 + 0.4 * M2;
  }
  if (m === 1) { // dry grass: fibres and tufts
    set(g.alt, 0.9 + 0.2 * M2);
    // short dry grass: mottled straw and darker stems at two scales
    const f1 = samp1(FBM, wx * 48 + 30, wy * 48 + 9), f2 = samp1(FBM, wx * 96 + 3, wy * 96 + 50);
    const straw = smooth(0.45, 0.75, f1 * 0.6 + f2 * 0.4);
    lerpTo(g.base, straw * 0.35);
    mul((0.9 + 0.22 * f2) * grit(wx, wy, 11, 5));
    const tc = tuft(wx, wy, 0.32);
    if (PB[1] > 0) mul(1 - PB[1] * 0.35);
    if (tc > 0) { const k = 0.8 + 0.4 * tc; lerpTo([168 * k, 148 * k, 92 * k], tc * 0.8); }
    return 0.4 + 0.25 * straw + 0.4 * tc;
  }
  if (m === 2) { // red dirt, dried into small plates
    set(g.alt2, 0.92 + 0.16 * M2);
    mul(grit(wx, wy, 23, 5));
    const cw = Math.max(crack(wx, wy, 16, 3, 0.05), crack(wx, wy, 32, 71, 0.04) * 0.7) * smooth(0.3, 0.55, M2);
    mul(1 - 0.3 * cw);
    return 0.55 - 0.4 * cw + 0.1 * M2;
  }
  // pale wind-rippled sand
  const warp = samp1(FBM, wx * 16 + 70, wy * 16 + 11);
  const rip = Math.sin(TAU * (wx * 44 + wy * 12) / P + warp * 9);
  set(g.alt3, (0.95 + 0.1 * M2) * (1 + 0.055 * rip));
  mul(grit(wx, wy, 31, 3));
  return 0.45 + 0.12 * rip + 0.1 * M2;
}

function duel(m, g, wx, wy) {
  const M2 = samp1(FBM, wx * 16 + 5 + m * 40, wy * 16 + 9);
  if (m === 0) { // basalt grit
    set(g.base, 0.9 + 0.2 * M2);
    mul(grit(wx, wy, 3, 9));
    const sp = hash2(Math.floor(wx * 22), Math.floor(wy * 22), 61);
    if (sp > 0.93) mul(sp > 0.975 ? 1.35 : 0.75);
    const p = pebbles(wx, wy, 3, 0.14, 52);
    if (p === 1) { set(g.alt3, PB[0] * (0.7 + 0.35 * PB[2])); return 0.85; }
    if (p === 2) mul(1 - 0.38 * PB[1]);
    return 0.35 + 0.3 * M2;
  }
  if (m === 1) { // ash drifts: soft, fills the low spots
    const warp = samp1(FBM, wx * 16 + 61, wy * 16 + 5);
    const rip = Math.sin(TAU * (wx * 30 + wy * 38) / P + warp * 10);
    set(g.alt, (0.93 + 0.14 * M2) * (1 + 0.035 * rip));
    mul(grit(wx, wy, 13, 4));
    const p = pebbles(wx, wy, 4, 0.12, 56); // scattered cinders
    if (p === 1) { set(g.base, PB[0] * (0.6 + 0.3 * PB[2])); return 0.7; }
    if (p === 2) mul(1 - 0.2 * PB[1]);
    return 0.5 + 0.2 * M2;
  }
  if (m === 2) { // ropy cooled lava crust with cracks
    const warp = samp1(FBM, wx * 16 + 21, wy * 16 + 2);
    const rope = Math.sin(TAU * (wx * 12 + wy * 20) / P + warp * 14);
    set(g.alt2, (0.92 + 0.16 * M2) * (1 + 0.12 * rope));
    mul(grit(wx, wy, 7, 5));
    const cw = crack(wx, wy, 16, 11, 0.06) * smooth(0.35, 0.6, M2);
    mul(1 - 0.45 * cw);
    return 0.55 + 0.12 * rope - 0.5 * cw;
  }
  // scoria: rough red-black rubble
  set(g.alt3, 0.85 + 0.3 * M2);
  mul(grit(wx, wy, 17, 10));
  const p = pebbles(wx, wy, 4, 0.22, 54);
  if (p === 1) { set(g.alt2, PB[0] * (0.7 + 0.4 * PB[2])); return 0.8; }
  if (p === 2) mul(1 - 0.4 * PB[1]);
  return 0.4 + 0.2 * M2;
}

function crossing(m, g, wx, wy) {
  const M2 = samp1(FBM, wx * 16 + 5 + m * 40, wy * 16 + 9);
  if (m === 0) { // ash and grit
    set(g.base, 0.93 + 0.14 * M2);
    mul(grit(wx, wy, 3, 6));
    const p = pebbles(wx, wy, 3, 0.14, 53);
    if (p === 1) { set(g.base, PB[0] * (1 + 0.25 * PB[2])); return 0.85; }
    if (p === 2) mul(1 - 0.3 * PB[1]);
    return 0.35 + 0.3 * M2;
  }
  if (m === 1) { // dark churned soil
    set(g.alt, 0.9 + 0.2 * M2);
    mul(grit(wx, wy, 9, 8));
    const p = pebbles(wx, wy, 4, 0.3, 55);
    if (p === 1) { set(g.alt, PB[0] * 0.85); return 0.7; }
    if (p === 2) mul(1 - 0.3 * PB[1]);
    return 0.4 + 0.2 * M2;
  }
  if (m === 2) { // old concrete pad: 4 x 4 tile slabs, cracked, partly broken out, dusted with ash
    const u = wx / 4, col = Math.floor(u), v = wy / 4 + (col & 1) * 0.5, row = Math.floor(v) % (P / 4);
    const fu = u - col, fv = v - Math.floor(v);
    const e = Math.min(fu, 1 - fu, fv, 1 - fv) * 4; // tiles to the slab edge
    cell(wx * 16 + 41, wy * 16 + 13, CELL2); // 2-tile pieces
    const broken = R[2] < 0.07 && R[1] > 0.03 && M2 > 0.45;
    const cr = Math.max(1 - smooth(0.005, 0.03, R[1]), crack(wx, wy, 32, 9, 0.04) * 0.8);
    if (broken) { // broken-out piece: gravel and ash
      set(g.alt2, 0.74 + 0.12 * M2);
      lerpTo(g.base, 0.5);
      mul(grit(wx, wy, 5, 9));
      return 0.08;
    }
    set(g.alt2, (0.96 + 0.06 * hash2(col, row, 64)) * (0.95 + 0.1 * M2));
    const dust = smooth(0.42, 0.72, samp1(FBM, wx * 32 + 17, wy * 32 + 91));
    lerpTo(g.base, dust * 0.55);
    mul(grit(wx, wy, 19, 3));
    if (e < 0.035) mul(0.72);
    else if (e < 0.08) mul(fu < 0.03 || fv < 0.03 ? 1.05 : 0.93); // lit / shaded slab edges
    mul(1 - 0.3 * cr);
    return e < 0.035 ? 0.3 : 0.78 - 0.3 * dust - 0.3 * cr;
  }
  // rust-stained ground with scattered scrap plates
  set(g.alt3, 0.9 + 0.2 * M2);
  mul(grit(wx, wy, 29, 6));
  const ci = Math.floor(wx), cj = Math.floor(wy);
  if (hash2(ci, cj, 65) < 0.3) {
    const ang = hash2(ci, cj, 66) * 3.14, ca = Math.cos(ang), sa = Math.sin(ang);
    const dx = wx - ci - 0.5, dy = wy - cj - 0.5;
    const lw = 0.14 + 0.14 * hash2(ci, cj, 67), lh = 0.05 + 0.06 * hash2(ci, cj, 68);
    const u = dx * ca + dy * sa, v = -dx * sa + dy * ca;
    const su = (dx - 0.04) * ca + (dy - 0.05) * sa, sv = -(dx - 0.04) * sa + (dy - 0.05) * ca;
    if (Math.abs(u) < lw && Math.abs(v) < lh) {
      const rust = hash2(ci, cj, 69);
      const edge = Math.abs(v) > lh * 0.6 ? (v < 0 ? 1.25 : 0.72) : 1;
      set([112 + (100 - 112) * rust, 114 + (76 - 114) * rust, 118 + (58 - 118) * rust], edge);
      return 0.9;
    }
    if (Math.abs(su) < lw && Math.abs(sv) < lh) mul(0.62);
  }
  return 0.45 + 0.2 * M2;
}

const GROUND = [duel, crossing, winds];

// ------------------------------------------------------------------ plateau tops
function top(th, wx, wy) {
  const M2 = samp1(FBM, wx * 16 + 50, wy * 16 + 20);
  const kind = th.kind;
  if (kind === 2) { // sandstone: cross-bedding, a few long cracks
    set(th.top, 1);
    lerpTo(th.top2, smooth(0.35, 0.7, M2));
    // eroded layers: contour lines of the relief, lit on the upper side
    const hgt = M2 * 6 + samp1(FBM, wx * 32 + 3, wy * 32 + 61) * 0.6;
    const f = hgt - Math.floor(hgt);
    if (f < 0.1) mul(0.8 + 2 * f);
    else if (f < 0.2) mul(1.06);
    mul(grit(wx, wy, 41, 8));
  } else if (kind === 0) { // basalt: tops of hexagonal columns
    cell(wx * 32 + 2, wy * 32 + 7, CELL2);
    const id = R[2], seam = 1 - smooth(0.02, 0.06, R[1] + (M2 - 0.5) * 0.06);
    set(th.top, 0.92 + 0.16 * M2);
    lerpTo(th.top2, id * 0.6);
    const fis = crack(wx, wy, 16, 37, 0.05);
    mul((1 - 0.16 * seam) * (1 - 0.4 * fis) * (1.04 - 0.08 * R[0]) * grit(wx, wy, 43, 10));
  } else { // grey rock with lichen and cracks
    set(th.top, 1);
    lerpTo(th.top2, smooth(0.5, 0.75, M2) * 0.8);
    mul(grit(wx, wy, 47, 9));
    mul(1 - 0.35 * Math.max(crack(wx, wy, 16, 23, 0.05), crack(wx, wy, 32, 5, 0.04) * 0.6));
  }
}

// ------------------------------------------------------------------ liquids: 4 data channels, not colours
function liquid(th, wx, wy, out, o) {
  if (th.lava) {
    cell(wx * 32 + 3, wy * 32 + 8, CELL2); // 1-tile crust plates
    const Dn = samp1(FBM, wx * 32 + 1, wy * 32 + 2);
    const f1 = R[0], seam = R[1] + (Dn - 0.5) * 0.05;
    cell(wx * 16 + 9, wy * 16 + 1); // fine cracks
    const fine = R[1] + (Dn - 0.5) * 0.04;
    out[o] = 255 * (1 - smooth(0, 0.22, seam));
    out[o + 1] = 255 * (1 - smooth(0, 0.08, fine));
    out[o + 2] = 255 * clamp01(f1);
    out[o + 3] = 255 * samp1(FBM, wx * 16 + 7, wy * 16 + 1);
  } else {
    samp3(FBM, wx * 32 + wy * 16, wy * 32 + 50);
    out[o] = 128 + clamp01(0.5 + (R[1] + R[2]) * 9) * 127 - 64; // ripple light
    out[o + 1] = 255 * samp1(FBM, wx * 32 + 33, wy * 32 + 61); // foam breakup
    out[o + 2] = 255 * samp1(FBM, wx * 16 + 9, wy * 16 + 3); // floor
    out[o + 3] = 255;
  }
}

// ------------------------------------------------------------------ bake
const cache = new Map();

/** baked textures for a theme at ts px per tile: { tp, g: [4 x RGBA(height)], top: RGBA, liq: RGBA } */
export function materials(th, ts) {
  const key = th.kind + ':' + ts;
  let mt = cache.get(key);
  if (mt) return mt;
  const tp = P * ts;
  const g = [0, 1, 2, 3].map(() => new Uint8ClampedArray(tp * tp * 4));
  const topT = new Uint8ClampedArray(tp * tp * 4), liq = new Uint8ClampedArray(tp * tp * 4);
  const fn = GROUND[th.kind];
  for (let y = 0; y < tp; y++) {
    const wy = (y + 0.5) / ts;
    for (let x = 0; x < tp; x++) {
      const wx = (x + 0.5) / ts, o = (y * tp + x) * 4;
      for (let m = 0; m < 4; m++) {
        const h = fn(m, th.g, wx, wy);
        const a = g[m];
        a[o] = C[0]; a[o + 1] = C[1]; a[o + 2] = C[2]; a[o + 3] = h * 255;
      }
      top(th, wx, wy);
      topT[o] = C[0]; topT[o + 1] = C[1]; topT[o + 2] = C[2]; topT[o + 3] = 255;
      liquid(th, wx, wy, liq, o);
    }
  }
  mt = { tp, g, top: topT, liq };
  cache.set(key, mt);
  return mt;
}
